import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import useUser from "@/hooks/useUser";
import { Training } from "@/types/Training";
import getPerformance from "@/utils/getPerformance";
import { mergeHistoryImport } from "@/utils/historyImport";

const HISTORY_STORAGE_KEY = "training-tracker-history";

const readPersistedHistory = (): Training[] => {
  const stored = localStorage.getItem(HISTORY_STORAGE_KEY);
  const current: unknown = stored === null ? [] : JSON.parse(stored);
  if (!Array.isArray(current)) {
    throw new Error("Stored history is not a list.");
  }
  return current;
};

const withHistoryLock = <T>(edit: () => T): Promise<T> => {
  if (navigator.locks) {
    return navigator.locks.request(HISTORY_STORAGE_KEY, edit);
  }

  // Web Locks require a secure context. On HTTP, a readwrite transaction on
  // one empty store also serializes writers across tabs. Records stay in localStorage.
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("training-tracker-history-lock", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("writers");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const transaction = db.transaction("writers", "readwrite");
        transaction.onabort = () => reject(transaction.error);
        const request = transaction.objectStore("writers").getKey(0);
        request.onsuccess = () => {
          try {
            resolve(edit());
          } catch (error) {
            reject(error);
          }
        };
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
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

  const importHistory = (incoming: Training[]) =>
    withHistoryLock(() => {
      const result = mergeHistoryImport(readPersistedHistory(), incoming);
      if (result.added > 0) {
        persistHistory(result.history);
      }
      return { added: result.added, skipped: result.skipped };
    });

  const addTraining = (training: Training) =>
    importHistory([{ ...training, performance: getPerformance(training) }]);

  const deleteTraining = (training: Training) =>
    withHistoryLock(() =>
      persistHistory(
        readPersistedHistory().filter(
          (t) => t.startTime !== training.startTime,
        ),
      ),
    );

  const clearHistory = () =>
    withHistoryLock(() => {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
      setHistory([]);
    });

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
