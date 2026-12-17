import { Difference } from "./services/readModelCheckService.js";

export const MAX_LOGGED_DIFFERENCES_PER_CHECK = 1000;

/** Only logs what is safe to log: our own messages and SQLSTATE codes. */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string"
      ? `${error.name} (code ${code})`
      : `${error.name}: ${error.message}`;
  }
  return "unknown error";
}

export function logDifferences(
  log: { warn: (message: string) => void },
  differences: Difference[]
): void {
  const byCheck = new Map<string, Difference[]>();
  for (const difference of differences) {
    byCheck.set(difference.check, [
      ...(byCheck.get(difference.check) ?? []),
      difference,
    ]);
  }
  for (const [check, items] of byCheck) {
    log.warn(`[${check}] ${items.length} difference(s)`);
    for (const { key, columns } of items.slice(
      0,
      MAX_LOGGED_DIFFERENCES_PER_CHECK
    )) {
      log.warn(
        `[${check}] ${key}${columns ? ` columns=${columns.join(",")}` : ""}`
      );
    }
    if (items.length > MAX_LOGGED_DIFFERENCES_PER_CHECK) {
      log.warn(
        `[${check}] ${items.length - MAX_LOGGED_DIFFERENCES_PER_CHECK} more not shown`
      );
    }
  }
}
