import { describe, expect, it } from "vitest";

import { diffPaths } from "../src/verification/diff.js";

describe("diffPaths", () => {
  it("reports only the paths that differ", () => {
    expect(
      diffPaths(
        { id: "1", name: "a", nested: { x: 1, y: 2 } },
        { id: "1", name: "b", nested: { x: 1, y: 3 } }
      )
    ).toEqual(["$.name", "$.nested.y"]);
  });

  it("treats missing and undefined as equal and compares dates by instant", () => {
    expect(
      diffPaths(
        { a: undefined, at: new Date("2024-01-01T00:00:00Z") },
        { at: new Date("2024-01-01T00:00:00.000Z") }
      )
    ).toEqual([]);
  });

  it("matches identified items by id or kid, regardless of order", () => {
    expect(
      diffPaths(
        {
          docs: [
            { id: "a", v: 1 },
            { id: "b", v: 2 },
          ],
          keys: [{ kid: "k", n: "x" }],
        },
        {
          docs: [
            { id: "b", v: 2 },
            { id: "a", v: 9 },
          ],
          keys: [{ kid: "k", n: "x" }],
        }
      )
    ).toEqual(["$.docs[a].v"]);
    expect(diffPaths({ docs: [{ id: "a" }] }, { docs: [] })).toEqual([
      "$.docs[a]",
    ]);
  });

  it("compares arrays of primitives as sets", () => {
    expect(diffPaths({ users: ["a", "b"] }, { users: ["b", "a"] })).toEqual([]);
    expect(diffPaths({ users: ["a"] }, { users: ["b"] })).toEqual(["$.users"]);
  });

  it("never includes values", () => {
    expect(
      diffPaths({ name: "Mario Rossi" }, { name: "Luigi" }).join()
    ).not.toContain("Mario");
  });
});
