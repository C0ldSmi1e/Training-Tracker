"""Run against a local dev server with Python Playwright and Chromium installed.

Start: npm run dev -- --hostname 127.0.0.1 --port 3019
Run:   python tests/history_ui.py
Set CHROMIUM_PATH to select an existing Chromium executable.
"""
import json
import os
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ORIGIN = "http://127.0.0.1:3019"
LEVEL = json.loads((Path(__file__).resolve().parents[1] / "public/data/level.json").read_text())[1]
PROFILE = {"codeforcesHandle": "historytester", "avatar": "", "rating": 800, "level": LEVEL}
HISTORY = "training-tracker-history"
ACTIVE = "training-tracker-training"
USER = "training-tracker-user"
QUEUE = "training-tracker-upsolved-problems"


def session(start, score=750):
    return {
        "startTime": start, "endTime": start + 7200000, "level": LEVEL,
        "performance": score,
        "problems": [
            {"contestId": 1900 + i, "index": letter, "name": "Practice", "type": "PROGRAMMING",
             "rating": 800, "tags": [], "url": f"https://codeforces.com/contest/{1900+i}/problem/{letter}",
             "solvedTime": None}
            for i, letter in enumerate("ABCD")
        ],
    }


@contextmanager
def context(browser, initial, fallback=False):
    ctx = browser.new_context(service_workers="block")
    try:
        def route(request):
            url = urlsplit(request.request.url)
            if url.hostname == "127.0.0.1":
                request.continue_()
            elif url.hostname == "codeforces.com" and url.path.startswith("/api/"):
                values = []
                if url.path.endswith("user.info"):
                    values = [{"handle": PROFILE["codeforcesHandle"], "avatar": "", "rating": 800}]
                elif url.path.endswith("problemset.problems"):
                    values = {"problems": []}
                request.fulfill(json={"status": "OK", "result": values})
            else:
                request.abort()
        ctx.route("**/*", route)
        values = {USER: json.dumps(PROFILE), **initial}
        ctx.add_init_script("""
          if (!localStorage.getItem("training-tracker-user")) {
            for (const [k, v] of Object.entries(%s)) localStorage.setItem(k, v);
          }
        """ % json.dumps(values))
        if fallback:
            ctx.add_init_script("Object.defineProperty(navigator, 'locks', {value: undefined})")
        yield ctx
    finally:
        ctx.close()


def open_page(ctx, path):
    page = ctx.new_page()
    page.goto(ORIGIN + path)
    return page


def upload(page, records):
    page.locator('input[type="file"]').set_input_files({
        "name": "history.json", "mimeType": "application/json",
        "buffer": json.dumps(records).encode(),
    })


def read(page, key):
    return page.evaluate("k => JSON.parse(localStorage.getItem(k))", key)


def click_confirmed(page, label):
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name=label, exact=True).click()


def finish(browser, equivalent):
    start = int(time.time() * 1000) - 60000
    active = session(start, 0)
    active["localNote"] = "ordinary extra metadata"
    queue = [session(start)["problems"][0] | {"contestId": 1800}]
    with context(browser, {ACTIVE: json.dumps(active), QUEUE: json.dumps(queue)}) as ctx:
        stats = open_page(ctx, "/statistics")
        training = open_page(ctx, "/training")
        incoming = session(start, 750 if equivalent else 875)
        upload(stats, [incoming])
        expect(stats.get_by_role("status")).to_contain_text("Imported 1 session")
        click_confirmed(training, "Finish session")
        if equivalent:
            training.wait_for_url("**/statistics")
            assert read(training, USER) == PROFILE and read(training, QUEUE) == queue
            assert read(training, ACTIVE) is None
            assert read(training, HISTORY) == [incoming]
            return

        expect(training.get_by_role("alert").filter(has_text="different session")).to_be_visible()
        assert read(training, ACTIVE) == active and read(training, HISTORY) == [incoming]
        assert read(training, USER) == PROFILE and read(training, QUEUE) == queue
        click_confirmed(stats, "Delete this record")
        click_confirmed(training, "Finish session")
        training.wait_for_url("**/statistics")
        assert read(training, ACTIVE) is None
        restored = read(training, HISTORY)
        assert len(restored) == 1 and restored[0]["performance"] == 750
        assert read(training, USER)["level"]["level"] != LEVEL["level"]
        assert len(read(training, QUEUE)) == len(queue) + 4


def statistics(browser):
    records = [session(1725000000000 + i * 60000, 800 + i) for i in range(205)]
    with context(browser, {}) as ctx:
        page = open_page(ctx, "/statistics")
        expect(page.get_by_text("No training history")).to_be_visible()
        upload(page, records)
        expect(page.get_by_role("status")).to_contain_text("Imported 205 sessions")
        expect(page.get_by_text("Page 1 of 9")).to_be_visible()
        expect(page.locator("tbody tr")).to_have_count(25)
        expect(page.get_by_text("sampled from 205 sessions")).to_be_visible()
        dots = page.locator(".recharts-line-dot")
        expect(dots.first).to_be_visible()
        assert 2 <= dots.count() <= 200
        for _ in range(8):
            page.get_by_role("button", name="Next", exact=True).click()
        expect(page.locator("tbody tr")).to_have_count(5)
        expect(page.get_by_role("button", name="Next", exact=True)).to_be_disabled()
        page.get_by_role("button", name="Previous").click()
        expect(page.get_by_text("Page 8 of 9")).to_be_visible()
        page.get_by_role("button", name="Export").click()
        with page.expect_download() as download:
            page.get_by_role("menuitem", name="JSON").click()
        backup = json.loads(Path(download.value.path()).read_bytes())
        assert backup == records
        click_confirmed(page, "Clear")
        expect(page.get_by_text("No training history")).to_be_visible()
        upload(page, backup)
        expect(page.get_by_role("status")).to_contain_text("Imported 205 sessions")
        page.reload()
        expect(page.get_by_text("Page 1 of 9")).to_be_visible()
        assert read(page, HISTORY) == records


def recovery(browser):
    raw = '[ { "startTime": 142, "level": null } ]'
    with context(browser, {HISTORY: raw}) as ctx:
        page = open_page(ctx, "/statistics")
        expect(page.get_by_role("heading", name="Recover training history")).to_be_visible()
        with page.expect_download() as download:
            page.get_by_role("button", name="Download original data").click()
        assert Path(download.value.path()).read_text() == raw
        page.once("dialog", lambda dialog: dialog.dismiss())
        page.get_by_role("button", name="Clear history").click()
        assert page.evaluate("k => localStorage.getItem(k)", HISTORY) == raw
        click_confirmed(page, "Clear history")
        expect(page.get_by_text("No training history")).to_be_visible()
        assert read(page, USER) == PROFILE
        upload(page, [session(1725000000000)])
        expect(page.get_by_role("status")).to_contain_text("Imported 1 session")


def quota(browser):
    active = session(int(time.time() * 1000) - 60000, 0)
    history = [session(active["startTime"] - 7200000)]
    with context(browser, {ACTIVE: json.dumps(active), HISTORY: json.dumps(history), QUEUE: "[]"}) as ctx:
        ctx.add_init_script("""
          const write = Storage.prototype.setItem;
          Storage.prototype.setItem = function(k, v) {
            if (k === 'training-tracker-history' && localStorage.getItem(k) !== null) {
              throw new DOMException('Full', 'QuotaExceededError');
            }
            return write.call(this, k, v);
          };
        """)
        stats = open_page(ctx, "/statistics")
        upload(stats, [session(active["startTime"] + 1)])
        expect(stats.get_by_role("status")).to_contain_text("Could not save")
        training = open_page(ctx, "/training")
        click_confirmed(training, "Finish session")
        expect(training.get_by_role("alert").filter(has_text="Could not finish")).to_be_visible()
        assert read(training, ACTIVE) == active and read(training, HISTORY) == history
        assert read(training, USER) == PROFILE and read(training, QUEUE) == []


def two_writers(browser, fallback):
    with context(browser, {}, fallback) as ctx:
        pages = [open_page(ctx, "/statistics") for _ in range(2)]
        records = [session(1725000000000 + i) for i in range(2)]
        for p, record in zip(pages, records):
            p.evaluate("""() => {
                const read = File.prototype.text;
                File.prototype.text = async function() {
                  const data = await read.call(this);
                  await new Promise(resolve => window.releaseRead = resolve);
                  return data;
                };
            }""")
            upload(p, [record])
            p.wait_for_function("typeof window.releaseRead === 'function'")
        at = int(time.time() * 1000) + 500
        for p in pages:
            p.evaluate("at => { setTimeout(window.releaseRead, at - Date.now()); }", at)
        for p in pages:
            expect(p.get_by_role("status")).to_contain_text("Imported 1 session")
            expect(p.locator("tbody tr")).to_have_count(2)
        assert read(pages[0], HISTORY) == records


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        try:
            for check, args in [(finish, (False,)), (finish, (True,)), (statistics, ()),
                                (recovery, ()), (quota, ()), (two_writers, (False,)),
                                (two_writers, (True,))]:
                check(browser, *args)
                print(f"PASS {check.__name__}{args}", flush=True)
        finally:
            browser.close()
