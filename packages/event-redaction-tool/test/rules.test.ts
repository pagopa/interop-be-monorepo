import { describe, expect, it } from "vitest";

import {
  applyRules,
  containsSearchedText,
  parseRemediationInput,
} from "../src/rules.js";

describe("parseRemediationInput", () => {
  it("accepts a remediation id and at least one rule", () => {
    expect(
      parseRemediationInput({
        remediationId: "REM-1",
        rules: [{ searchText: "Mario Rossi", replacementText: "[REDACTED]" }],
      })
    ).toEqual({
      remediationId: "REM-1",
      rules: [{ searchText: "Mario Rossi", replacementText: "[REDACTED]" }],
    });
  });

  it.each([
    [
      "no remediation id",
      { rules: [{ searchText: "a", replacementText: "" }] },
    ],
    [
      "a blank remediation id",
      { remediationId: " ", rules: [{ searchText: "a", replacementText: "" }] },
    ],
    ["no rules", { remediationId: "REM-1", rules: [] }],
    [
      "an empty search text",
      {
        remediationId: "REM-1",
        rules: [{ searchText: "", replacementText: "x" }],
      },
    ],
    [
      "unknown properties",
      {
        remediationId: "REM-1",
        rules: [{ searchText: "a", replacementText: "" }],
        domains: ["catalog"],
      },
    ],
  ])("rejects %s", (_, raw) => {
    expect(() => parseRemediationInput(raw)).toThrowError(
      /Invalid remediation input/
    );
  });

  it("rejects a replacement containing a searched text", () => {
    expect(() =>
      parseRemediationInput({
        remediationId: "REM-1",
        rules: [
          { searchText: "Rossi", replacementText: "x" },
          { searchText: "Mario", replacementText: "Mario R." },
        ],
      })
    ).toThrowError(/rules.1.replacementText/);
  });

  it("never reports the values in its errors", () => {
    const error = (() => {
      try {
        parseRemediationInput({
          remediationId: "REM-1",
          rules: [
            { searchText: "Mario Rossi", replacementText: "Mario Rossi Jr" },
          ],
        });
      } catch (e) {
        return e as Error;
      }
      return undefined;
    })();
    expect(error?.message).toMatch(/Invalid remediation input/);
    expect(error?.message).not.toContain("Mario");
  });
});

describe("applyRules", () => {
  const rules = [
    { searchText: "Mario Rossi", replacementText: "[REDACTED]" },
    { searchText: "mario.rossi@example.com", replacementText: "[EMAIL]" },
  ];

  it("replaces every literal occurrence, also inside longer strings", () => {
    expect(
      applyRules(
        "Ref. Mario Rossi (mario.rossi@example.com), Mario Rossi",
        rules
      )
    ).toBe("Ref. [REDACTED] ([EMAIL]), [REDACTED]");
  });

  it("is case-sensitive and does not interpret regular expressions", () => {
    expect(applyRules("mario rossi", rules)).toBe("mario rossi");
    expect(
      applyRules("a.c abc", [{ searchText: "a.c", replacementText: "X" }])
    ).toBe("X abc");
  });

  it("applies the rules in the declared order", () => {
    expect(
      applyRules("Mario Rossi", [
        { searchText: "Mario Rossi", replacementText: "M. R." },
        { searchText: "M. R.", replacementText: "X" },
      ])
    ).toBe("X");
  });

  it("is idempotent on already redacted values", () => {
    const once = applyRules("Mario Rossi", rules);
    expect(applyRules(once, rules)).toBe(once);
  });

  it("fails when the rules would change the result again", () => {
    expect(() =>
      applyRules("aabb", [{ searchText: "ab", replacementText: "a" }])
    ).toThrowError(/not idempotent/);
  });

  it("detects the searched texts", () => {
    expect(containsSearchedText("x Mario Rossi y", rules)).toBe(true);
    expect(containsSearchedText("Mario", rules)).toBe(false);
  });
});
