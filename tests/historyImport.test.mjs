import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import getPerformance from "../utils/getPerformance.ts";
import {
  mergeHistoryImport,
  parseHistoryImport,
} from "../utils/historyImport.ts";

const level = JSON.parse(
  readFileSync(new URL("../public/data/level.json", import.meta.url), "utf8"),
)[0];

const session = (startTime = 1_725_000_000_000) => ({
  startTime,
  endTime: startTime + 120 * 60_000,
  level,
  performance: 890,
  problems: ["A", "B", "C", "D"].map((index, position) => ({
    contestId: 1900 + position,
    index,
    name: "Example problem",
    type: "PROGRAMMING",
    rating: 800,
    tags: ["implementation"],
    url: `https://codeforces.com/contest/${1900 + position}/problem/${index}`,
    solvedTime: position === 0 ? startTime + 60_000 : null,
  })),
});

test("round-trips the unwrapped export without changing recorded scores or solve times", () => {
  const training = session();
  // Old builds could detect an AC after the configured end of a session.
  training.problems[0].solvedTime = training.endTime + 1000;
  assert.deepEqual(parseHistoryImport(JSON.stringify([training], null, 2)), [
    training,
  ]);
  assert.deepEqual(parseHistoryImport("[]"), []);
});

test("restores the actual score of a session finished after a late AC", () => {
  const training = session();
  training.problems[3].solvedTime = training.startTime + 22 * 24 * 60 * 60_000;
  training.performance = getPerformance(training);
  assert.equal(training.performance, -104400);
  assert.deepEqual(parseHistoryImport(JSON.stringify([training])), [training]);
});

test("rejects malformed JSON, unsupported formats and partially invalid imports", () => {
  assert.throws(() => parseHistoryImport("["), /not valid JSON/);
  assert.throws(() => parseHistoryImport('{"history":[]}'), /exported from/);
  const broken = session();
  broken.problems.pop();
  assert.throws(
    () => parseHistoryImport(JSON.stringify([session(), broken])),
    /Session 2/,
  );
});

test("rejects records with bad timestamps, scores or problem links", () => {
  const training = session();
  for (const changed of [
    { ...training, startTime: "1725000000000" },
    { ...training, performance: 1e50 },
    { ...training, endTime: training.startTime },
    {
      ...training,
      problems: [
        { ...training.problems[0], url: "https://example.com/problem" },
        ...training.problems.slice(1),
      ],
    },
  ]) {
    assert.throws(
      () => parseHistoryImport(JSON.stringify([changed])),
      /Session 1/,
    );
  }
});

test("merges chronologically, keeps the local record and skips repeated imports", () => {
  const earlier = session(1_724_900_000_000);
  const saved = session();
  const later = session(1_725_100_000_000);
  const current = [saved];
  const incoming = [
    later,
    earlier,
    { ...saved, performance: saved.performance + 100 },
    earlier,
  ];

  const result = mergeHistoryImport(current, incoming);

  assert.deepEqual(result, {
    history: [earlier, saved, later],
    added: 2,
    skipped: 2,
  });
  assert.deepEqual(current, [saved]);
  const repeated = mergeHistoryImport(result.history, incoming);
  assert.strictEqual(repeated.history, result.history);
  assert.equal(repeated.added, 0);
  assert.equal(repeated.skipped, 4);
});
