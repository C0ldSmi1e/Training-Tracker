import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import useUser from "@/hooks/useUser";
import { Training } from "@/types/Training";
import getPerformance from "@/utils/getPerformance";
import { mergeHistoryImport } from "@/utils/historyImport";

const HISTORY_STORAGE_KEY = "training-tracker-history";

const readPersistedHistory = (): Training[] => {
  const stored = localStorage.getItem(HISTORY_STORAGE_KEY);
  const current: unknown = stored ? JSON.parse(stored) : [];
  if (!Array.isArray(current)) {
    throw new Error("Stored history is not a list.");
  }
  return current;
};

const useHistory = () => {
  const router = useRouter();
  const { user, isLoading: isUserLoading } = useUser();
  const [history, setHistory] = useState<Training[]>(() => {
    try {
      return readPersistedHistory();
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (
        event.storageArea !== localStorage ||
        (event.key !== null && event.key !== HISTORY_STORAGE_KEY)
      ) {
        return;
      }
      try {
        setHistory(readPersistedHistory());
      } catch {
        // Preserve the current view if the stored data cannot be read.
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Redirect if no user
  useEffect(() => {
    if (!isUserLoading && !user) {
      router.push("/");
    }
  }, [user, isUserLoading, router]);

  const persistHistory = (newHistory: Training[]) => {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(newHistory));
    setHistory(newHistory);
  };

  const addTraining = (training: Training) => {
    const performance = getPerformance(training);

    const newTraining = { ...training, performance };

    persistHistory([...readPersistedHistory(), newTraining]);
  };

  const importHistory = (incoming: Training[]) => {
    // The file is read asynchronously. Use the latest saved history, including
    // sessions another tab may have added while the file was being read.
    const result = mergeHistoryImport(readPersistedHistory(), incoming);
    if (result.added > 0) {
      persistHistory(result.history);
    }
    return { added: result.added, skipped: result.skipped };
  };

  const deleteTraining = (training: Training) => {
    persistHistory(
      readPersistedHistory().filter((t) => t.startTime !== training.startTime),
    );
  };

  const clearHistory = () => {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
    setHistory([]);
  };

  return {
    history,
    isLoading: isUserLoading,

    addTraining,
    importHistory,
    deleteTraining,
    clearHistory,
  };
};

export default useHistory;
