"use client";

import { type ChangeEvent, useRef, useState } from "react";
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

const Statistics = () => {
  const { history, isLoading, deleteTraining, clearHistory, importHistory } =
    useHistory();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    message: string;
    error: boolean;
  } | null>(null);

  if (isLoading) {
    return <Loader />;
  }

  const onClearHistory = () => {
    if (
      confirm(
        "Are you sure to clear the history? This action cannot be undone.",
      )
    ) {
      clearHistory();
    }
  };

  const onExportJson = () => {
    const json = JSON.stringify(history, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "history.json";
    a.click();
  };

  const onImportJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setImportResult(null);
    if (file.size > MAX_HISTORY_IMPORT_BYTES) {
      setImportResult({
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
      let result: ReturnType<typeof importHistory>;
      try {
        result = importHistory(sessions);
      } catch {
        throw new Error("Could not save the imported history in this browser.");
      }
      setImportResult({
        message: `Imported ${result.added} ${result.added === 1 ? "session" : "sessions"}. Skipped ${result.skipped} ${result.skipped === 1 ? "duplicate" : "duplicates"}.`,
        error: false,
      });
    } catch (error) {
      setImportResult({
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
      <div role="status" className={importResult ? "text-sm" : "sr-only"}>
        {importResult && (
          <span
            className={
              importResult.error ? "text-destructive" : "text-muted-foreground"
            }
          >
            {importResult.message}
          </span>
        )}
      </div>
      {history && history.length > 0 ? (
        <>
          <ProgressChart history={history} />
          <History history={history} deleteTraining={deleteTraining} />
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
