import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import useUser from "@/hooks/useUser";
import useProblems from "@/hooks/useProblems";
import { TrainingProblem } from "@/types/TrainingProblem";
import { Training } from "@/types/Training";
import { ProblemTag } from "@/types/Codeforces";
import useHistory from "@/hooks/useHistory";
import useUpsolvedProblems from "@/hooks/useUpsolvedProblems";
import {
  getProblemId,
  toSolvedAtMap,
  SolvedProblem,
} from "@/utils/codeforces/getSolvedProblems";

const TRAINING_STORAGE_KEY = "training-tracker-training";
const TRAINING_START_DELAY_MS = 30_000;

const useTraining = () => {
  const router = useRouter();
  const { user, isLoading: isUserLoading, updateUserLevel } = useUser();
  const {
    solvedProblems,
    solvedAtByProblemId,
    isLoading: isProblemsLoading,
    refreshSolvedProblems,
    getRandomProblems,
  } = useProblems(user);
  const { addTraining } = useHistory();
  const { addUpsolvedProblems } = useUpsolvedProblems();

  const [problems, setProblems] = useState<TrainingProblem[]>([]);
  const [training, setTraining] = useState<Training | null>(() => {
    try {
      const stored = localStorage.getItem(TRAINING_STORAGE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [finishError, setFinishError] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);

  // A manual finish can coincide with the timer before React updates the UI.
  const isFinishingRef = useRef(false);

  // Stamp problems with the real solve time (earliest accepted submission).
  // A pre-training AC (stale solved cache, or a problem drawn from the
  // solved pool) is clamped to the training start so elapsed times and
  // performance never go negative.
  const applySolvedTimes = useCallback(
    (
      problems: TrainingProblem[],
      solvedAtMap: Map<string, number>,
      startTime: number,
    ) =>
      problems.map((problem) => {
        const solvedAt = solvedAtMap.get(getProblemId(problem));
        return {
          ...problem,
          solvedTime:
            solvedAt !== undefined
              ? (problem.solvedTime ?? Math.max(solvedAt, startTime))
              : problem.solvedTime,
        };
      }),
    [],
  );

  const updateProblemStatus = useCallback(
    (solvedAtMap: Map<string, number> = solvedAtByProblemId) => {
      setTraining((prev) => {
        if (!prev) {
          return null;
        }

        const updatedProblems = applySolvedTimes(
          prev.problems,
          solvedAtMap,
          prev.startTime,
        );

        // Only update if there are changes
        if (JSON.stringify(prev.problems) === JSON.stringify(updatedProblems)) {
          return prev;
        }

        const updatedTraining = {
          ...prev,
          problems: updatedProblems,
        };

        localStorage.setItem(
          TRAINING_STORAGE_KEY,
          JSON.stringify(updatedTraining),
        );
        return updatedTraining;
      });
    },
    [solvedAtByProblemId, applySolvedTimes],
  );

  const refreshProblemStatus = useCallback(async () => {
    // Pass the fresh solved data in explicitly — the updateProblemStatus
    // closure would otherwise still see the pre-refresh solved list
    let latestSolvedProblems: SolvedProblem[] | undefined;
    try {
      latestSolvedProblems = await refreshSolvedProblems();
    } catch (error) {
      // Fall back to the last known solved data
      console.error("Failed to refresh solved problems:", error);
    }
    updateProblemStatus(
      latestSolvedProblems ? toSolvedAtMap(latestSolvedProblems) : undefined,
    );
  }, [refreshSolvedProblems, updateProblemStatus]);

  const finishTraining = useCallback(async () => {
    if (!training || isFinishingRef.current) return;
    isFinishingRef.current = true;
    setIsFinishing(true);

    try {
      if (training.problems.length > 0) {
        let solvedAtMap = solvedAtByProblemId;
        try {
          const latest = await refreshSolvedProblems();
          if (latest) solvedAtMap = toSolvedAtMap(latest);
        } catch {
          // A failed refresh can still finish using the last known solve times.
        }
        const problems = applySolvedTimes(
          training.problems,
          solvedAtMap,
          training.startTime,
        );
        const result = await addTraining({ ...training, problems });
        if (result === "conflict") {
          setFinishError(
            "A different session with this start time is already in history. Your active session was kept. Review the saved session in Statistics, then retry.",
          );
          return;
        }

        if (result === "added") {
          const delta = problems.every((p) => p.solvedTime) ? 1 : -1;
          await updateUserLevel({ delta });
          await addUpsolvedProblems(problems.filter((p) => !p.solvedTime));
        }
      }

      // Another tab may already have finished this session and started a new one.
      const stored = localStorage.getItem(TRAINING_STORAGE_KEY);
      if (
        stored !== null &&
        JSON.parse(stored)?.startTime === training.startTime
      ) {
        localStorage.removeItem(TRAINING_STORAGE_KEY);
      }
      setFinishError(null);
      setTraining(null);
      setProblems([]);
      if (training.problems.length > 0) router.push("/statistics");
    } catch {
      setFinishError(
        "Could not finish this session. Your active session was kept. Check browser storage and retry.",
      );
    } finally {
      isFinishingRef.current = false;
      setIsFinishing(false);
    }
  }, [
    training,
    solvedAtByProblemId,
    applySolvedTimes,
    addTraining,
    router,
    refreshSolvedProblems,
    updateUserLevel,
    addUpsolvedProblems,
  ]);

  // Redirect if no user
  useEffect(() => {
    if (!isUserLoading && !user) {
      router.push("/");
    }
  }, [user, isUserLoading, router]);

  // A failed automatic finish stays pending for an explicit retry.
  useEffect(() => {
    if (!training || finishError || isFinishing) return;
    const delay =
      training.problems.length > 0 &&
      training.problems.every((p) => p.solvedTime)
        ? 0
        : Math.max(0, training.endTime - Date.now());
    const timer = setTimeout(finishTraining, delay);
    return () => clearTimeout(timer);
  }, [training, finishTraining, finishError, isFinishing]);

  useEffect(() => {
    if (!training || isFinishing || finishError || !solvedProblems) return;
    updateProblemStatus();
  }, [training, isFinishing, finishError, solvedProblems, updateProblemStatus]);

  const startTraining = () => {
    if (!user) {
      router.push("/");
      return;
    }

    const startTime = new Date().getTime() + TRAINING_START_DELAY_MS;

    const endTime = startTime + parseInt(user.level.time) * 60000;

    const session = {
      startTime,
      endTime,
      level: user.level,
      problems,
      performance: 0,
    };
    localStorage.setItem(TRAINING_STORAGE_KEY, JSON.stringify(session));
    setFinishError(null);
    setTraining(session);
  };

  const stopTraining = () => {
    setFinishError(null);
    setTraining(null);
    localStorage.removeItem(TRAINING_STORAGE_KEY);
  };

  const generateProblems = (tags: ProblemTag[], lb: number, ub: number) => {
    const newProblems = getRandomProblems(tags, lb, ub);
    if (newProblems) {
      setProblems(newProblems);
    } else if (newProblems === null) {
      // null means a slot could not be filled from the unsolved problems
      // (undefined just means data hasn't loaded yet). Clear any previous
      // list so the user can't start a training that ignores their filters.
      setProblems([]);
      alert(
        "No problems match these filters — try widening tags or the contest range.",
      );
    }
  };

  return {
    problems,
    isLoading: isUserLoading || isProblemsLoading || isFinishing,

    training,
    isTraining: training !== null,
    finishError,
    generateProblems,
    startTraining,
    stopTraining,
    refreshProblemStatus,
    finishTraining,
  };
};

export default useTraining;
