import type { Training } from "@/types/Training";

export const MAX_HISTORY_IMPORT_BYTES = 10 * 1024 * 1024;

// Far beyond genuine scores, but bounded because the chart builds one tick
// per 200 points between the minimum and maximum.
const MAX_ABS_PERFORMANCE = 100_000;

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

const isProblem = (value: unknown) => {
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
    (solvedTime === null || isTimestamp(solvedTime))
  );
};

const isTraining = (value: unknown): value is Training =>
  isRecord(value) &&
  isTimestamp(value.startTime) &&
  isTimestamp(value.endTime) &&
  value.endTime > value.startTime &&
  isLevel(value.level) &&
  typeof value.performance === "number" &&
  Number.isSafeInteger(value.performance) &&
  Math.abs(value.performance) <= MAX_ABS_PERFORMANCE &&
  Array.isArray(value.problems) &&
  value.problems.length === 4 &&
  value.problems.every(isProblem);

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
    return session;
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
