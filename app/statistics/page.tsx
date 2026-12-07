"use client";

import { type ChangeEvent, useRef, useState } from "react";
import type { Training } from "@/types/Training";
import useHistory from "@/hooks/useHistory";
import Loader from "@/components/Loader";
import History from "@/components/History";
import ProgressChart from "@/components/ProgressChart";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import {
  MAX_HISTORY_IMPORT_BYTES,
  parseHistoryImport,
} from "@/utils/historyImport";

const downloadJson = (json: string, filename: string) => {
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

const Statistics = () => {
  const { snapshot, isLoading, deleteTraining, clearHistory, importHistory } =
    useHistory();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [historyResult, setHistoryResult] = useState<{
    message: string;
    error: boolean;
  } | null>(null);

  if (isLoading) {
    return <Loader />;
  }

  const onClearHistory = async () => {
    if (
      confirm(
        "Are you sure to clear the history? This action cannot be undone.",
      )
    ) {
      try {
        await clearHistory();
        setHistoryResult(null);
      } catch {
        setHistoryResult({ message: "Could not clear history.", error: true });
      }
    }
  };

  const onDeleteTraining = async (training: Training) => {
    try {
      await deleteTraining(training);
      setHistoryResult(null);
    } catch {
      setHistoryResult({
        message: "Could not delete the session.",
        error: true,
      });
    }
  };

  if (snapshot.kind === "unavailable") {
    return (
      <Card className="p-6" role="alert">
        Browser storage is unavailable. Allow access and reload Statistics.
      </Card>
    );
  }

  if (snapshot.kind === "corrupt") {
    return (
      <Card className="space-y-3 p-6">
        <h1 className="text-xl font-semibold">Recover training history</h1>
        <p role="alert">
          The saved history could not be read. Download the original data before
          clearing history or restoring a backup.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => downloadJson(snapshot.raw, "history-recovery.json")}
          >
            Download original data
          </Button>
          <Button variant="destructive" onClick={onClearHistory}>
            Clear history
          </Button>
        </div>
        {historyResult && <p role="status">{historyResult.message}</p>}
      </Card>
    );
  }
  const history = snapshot.history;
  const onExportJson = () =>
    downloadJson(JSON.stringify(history, null, 2), "history.json");

  const onImportJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setHistoryResult(null);
    if (file.size > MAX_HISTORY_IMPORT_BYTES) {
      setHistoryResult({
        message: "Choose a JSON file up to 10 MiB.",
        error: true,
      });
      return;
    }

    setIsImporting(true);
    try {
      let text: string;
      try {
        text = await file.text();
      } catch {
        throw new Error("Could not read the selected file.");
      }
      const sessions = parseHistoryImport(text);
      let result: Awaited<ReturnType<typeof importHistory>>;
      try {
        result = await importHistory(sessions);
      } catch {
        throw new Error("Could not save the imported history in this browser.");
      }
      setHistoryResult({
        message: `Imported ${result.added} ${result.added === 1 ? "session" : "sessions"}. Skipped ${result.skipped} ${result.skipped === 1 ? "duplicate" : "duplicates"}.`,
        error: false,
      });
    } catch (error) {
      setHistoryResult({
        message:
          error instanceof Error ? error.message : "Could not import history.",
        error: true,
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight">
          Statistics
        </h1>
        <div className="flex flex-wrap gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={onImportJson}
            hidden
          />
          <Button
            variant="outline"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
          >
            {isImporting ? "Importing…" : "Import JSON"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="pl-[18px] pr-3.5">
                Export
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={!history || history.length === 0}
                onClick={onExportJson}
                className="cursor-pointer"
              >
                JSON
              </DropdownMenuItem>
              <DropdownMenuItem disabled>CSV</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="destructive"
            disabled={isImporting}
            onClick={onClearHistory}
          >
            Clear
          </Button>
        </div>
      </div>
      <div role="status" className={historyResult ? "text-sm" : "sr-only"}>
        {historyResult && (
          <span
            className={
              historyResult.error ? "text-destructive" : "text-muted-foreground"
            }
          >
            {historyResult.message}
          </span>
        )}
      </div>
      {history && history.length > 0 ? (
        <>
          <ProgressChart history={history} />
          <History history={history} deleteTraining={onDeleteTraining} />
        </>
      ) : (
        <Card className="px-6 py-12 text-center text-muted-foreground">
          No training history
        </Card>
      )}
    </div>
  );
};

export default Statistics;
