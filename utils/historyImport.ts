import type { Training } from "@/types/Training";

export const MAX_HISTORY_IMPORT_BYTES = 10 * 1024 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isTimestamp = (value: unknown): value is number =>
  isPositiveInteger(value) && Number.isFinite(new Date(value).getTime());

const isLevel = (value: unknown) =>
  isRecord(value) &&
  isPositiveInteger(value.id) &&
  ["level", "time", "Performance", "P1", "P2", "P3", "P4"].every(
    (key) => typeof value[key] === "string" && /^\d+$/.test(value[key]),
  );

const isProblem = (value: unknown, startTime: number) => {
  if (!isRecord(value)) return false;
  const {
    contestId,
    index,
    name,
    type,
    rating,
    tags,
    problemsetName,
    points,
    url,
    solvedTime,
  } = value;

  return (
    isPositiveInteger(contestId) &&
    typeof index === "string" &&
    /^[a-zA-Z0-9]+$/.test(index) &&
    typeof name === "string" &&
    (type === "PROGRAMMING" || type === "QUESTION") &&
    isPositiveInteger(rating) &&
    Array.isArray(tags) &&
    tags.every((tag: unknown) => typeof tag === "string") &&
    (problemsetName === undefined || typeof problemsetName === "string") &&
    (points === undefined ||
      (typeof points === "number" && Number.isFinite(points))) &&
    url === `https://codeforces.com/contest/${contestId}/problem/${index}` &&
    (solvedTime === null ||
      (isTimestamp(solvedTime) && solvedTime >= startTime))
  );
};

const isTraining = (value: unknown): value is Training => {
  if (!isRecord(value)) return false;
  const { startTime } = value;
  return (
    isTimestamp(startTime) &&
    isTimestamp(value.endTime) &&
    value.endTime > startTime &&
    isLevel(value.level) &&
    typeof value.performance === "number" &&
    Number.isSafeInteger(value.performance) &&
    Array.isArray(value.problems) &&
    value.problems.length === 4 &&
    value.problems.every((problem) => isProblem(problem, startTime))
  );
};

// Keep field order stable for comparing a finished training with a saved session.
const projectSession = ({
  startTime,
  endTime,
  level,
  performance,
  problems,
}: Training): Training => ({
  startTime,
  endTime,
  level: {
    id: level.id,
    level: level.level,
    time: level.time,
    Performance: level.Performance,
    P1: level.P1,
    P2: level.P2,
    P3: level.P3,
    P4: level.P4,
  },
  performance,
  problems: problems.map(
    ({
      contestId,
      index,
      name,
      type,
      rating,
      tags,
      problemsetName,
      points,
      url,
      solvedTime,
    }) => ({
      contestId,
      index,
      name,
      type,
      rating,
      tags,
      ...(problemsetName !== undefined && { problemsetName }),
      ...(points !== undefined && { points }),
      url,
      solvedTime,
    }),
  ),
});

export const sameSession = (left: Training, right: Training) =>
  JSON.stringify(projectSession(left)) ===
  JSON.stringify(projectSession(right));

// Existing browser data predates the file format checks. Only require the
// fields used to render, sort and delete records; retain the original values.
export const isReadableHistory = (data: unknown): data is Training[] =>
  Array.isArray(data) &&
  data.every(
    (entry: unknown) =>
      isRecord(entry) &&
      typeof entry.startTime === "number" &&
      Number.isFinite(new Date(entry.startTime).getTime()) &&
      typeof entry.performance === "number" &&
      Number.isFinite(entry.performance) &&
      isRecord(entry.level) &&
      (typeof entry.level.level === "string" ||
        typeof entry.level.level === "number") &&
      Array.isArray(entry.problems) &&
      entry.problems.every(
        (problem: unknown) =>
          isRecord(problem) &&
          typeof problem.contestId === "number" &&
          typeof problem.index === "string" &&
          typeof problem.url === "string" &&
          (problem.solvedTime == null ||
            typeof problem.solvedTime === "number"),
      ),
  );

export const parseHistoryImport = (text: string): Training[] => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }

  if (!Array.isArray(data)) {
    throw new Error(
      "Choose a history JSON file exported from Training Tracker.",
    );
  }

  return data.map((session: unknown, index) => {
    if (!isTraining(session)) {
      throw new Error(`Session ${index + 1} is not a valid training record.`);
    }
    return projectSession(session);
  });
};

export const mergeHistoryImport = (
  current: Training[],
  incoming: Training[],
) => {
  const seen = new Set(current.map(({ startTime }) => startTime));
  const added = incoming.filter(({ startTime }) => {
    if (seen.has(startTime)) return false;
    seen.add(startTime);
    return true;
  });

  return {
    history:
      added.length > 0
        ? [...current, ...added].sort((a, b) => a.startTime - b.startTime)
        : current,
    added: added.length,
    skipped: incoming.length - added.length,
  };
};
