import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import useUser from "@/hooks/useUser";
import { Training } from "@/types/Training";
import getPerformance from "@/utils/getPerformance";
import {
  isReadableHistory,
  mergeHistoryImport,
  sameSession,
} from "@/utils/historyImport";

const HISTORY_STORAGE_KEY = "training-tracker-history";

type Snapshot =
  | { kind: "ready"; history: Training[] }
  | { kind: "corrupt"; raw: string }
  | { kind: "unavailable" };

const emptyHistory: Snapshot = { kind: "ready", history: [] };
const readSnapshot = (): Snapshot => {
  let raw: string | null;
  try {
    raw = localStorage.getItem(HISTORY_STORAGE_KEY);
  } catch {
    return { kind: "unavailable" };
  }
  if (raw === null) return emptyHistory;
  try {
    const data: unknown = JSON.parse(raw);
    if (isReadableHistory(data)) return { kind: "ready", history: data };
  } catch {
    // Preserve the original text so the user can download it before clearing.
  }
  return { kind: "corrupt", raw };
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
  const [snapshot, setSnapshot] = useState<Snapshot>(readSnapshot);

  const readPersistedHistory = () => {
    const current = readSnapshot();
    if (current.kind === "ready") return current.history;
    setSnapshot(current);
    throw new Error("Stored history cannot be read.");
  };

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (
        event.storageArea !== localStorage ||
        (event.key !== null && event.key !== HISTORY_STORAGE_KEY)
      ) {
        return;
      }
      setSnapshot(readSnapshot());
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
    setSnapshot({ kind: "ready", history: newHistory });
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
    withHistoryLock(() => {
      const current = readPersistedHistory();
      const finished = { ...training, performance: getPerformance(training) };
      const matches = current.filter(
        (saved) => saved.startTime === training.startTime,
      );
      if (matches.length > 0) {
        return matches.every((saved) => sameSession(saved, finished))
          ? ("equivalent" as const)
          : ("conflict" as const);
      }
      persistHistory(mergeHistoryImport(current, [finished]).history);
      return "added" as const;
    });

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
      const current = readSnapshot();
      if (
        current.kind === "unavailable" ||
        current.kind !== snapshot.kind ||
        (current.kind === "corrupt" &&
          snapshot.kind === "corrupt" &&
          current.raw !== snapshot.raw)
      ) {
        setSnapshot(current);
        throw new Error("History changed. Review it before clearing.");
      }
      localStorage.removeItem(HISTORY_STORAGE_KEY);
      setSnapshot(emptyHistory);
    });

  return {
    snapshot,
    isLoading: isUserLoading,

    addTraining,
    importHistory,
    deleteTraining,
    clearHistory,
  };
};

export default useHistory;
