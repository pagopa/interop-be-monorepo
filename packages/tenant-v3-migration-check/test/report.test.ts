import { describe, expect, it, vi } from "vitest";

import {
  MAX_LOGGED_DIFFERENCES_PER_CHECK,
  describeError,
  logDifferences,
} from "../src/report.js";

describe("describeError", () => {
  it("logs only the SQLSTATE code of database errors", () => {
    const error = Object.assign(new Error("secret@example.it in message"), {
      code: "42P01",
    });
    expect(describeError(error)).toBe("Error (code 42P01)");
  });

  it("logs name and message of our own errors", () => {
    expect(describeError(new Error("Tables missing in schema x: tenant"))).toBe(
      "Error: Tables missing in schema x: tenant"
    );
  });

  it("does not describe non-errors", () => {
    expect(describeError("boom")).toBe("unknown error");
  });
});

describe("logDifferences", () => {
  it("groups by check and shows keys and changed columns only", () => {
    const warn = vi.fn();
    logDifferences({ warn }, [
      { check: "tenant:missing_in_v3", key: "t1" },
      { check: "tenant:changed", key: "t2", columns: ["name", "kind"] },
      { check: "tenant:missing_in_v3", key: "t3" },
    ]);
    expect(warn.mock.calls.map(([m]) => m)).toEqual([
      "[tenant:missing_in_v3] 2 difference(s)",
      "[tenant:missing_in_v3] t1",
      "[tenant:missing_in_v3] t3",
      "[tenant:changed] 1 difference(s)",
      "[tenant:changed] t2 columns=name,kind",
    ]);
  });

  it("caps the logged differences per check and reports the rest", () => {
    const warn = vi.fn();
    const total = MAX_LOGGED_DIFFERENCES_PER_CHECK + 5;
    logDifferences(
      { warn },
      Array.from({ length: total }, (_, i) => ({
        check: "tenant:missing_in_v3" as const,
        key: `t${i}`,
      }))
    );
    // summary + capped lines + "more not shown"
    expect(warn).toHaveBeenCalledTimes(MAX_LOGGED_DIFFERENCES_PER_CHECK + 2);
    expect(warn).toHaveBeenLastCalledWith(
      "[tenant:missing_in_v3] 5 more not shown"
    );
  });
});
