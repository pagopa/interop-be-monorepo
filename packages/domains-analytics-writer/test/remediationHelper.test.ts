import { describe, expect, it } from "vitest";

import {
  markItemsAsDeleted,
  markRowAsDeleted,
} from "../src/utils/remediationHelper.js";

describe("remediationHelper", () => {
  it("markRowAsDeleted sets deleted only when requested", () => {
    const row = { id: "1", name: "name" };
    expect(markRowAsDeleted(row, false)).toBe(row);
    expect(markRowAsDeleted(row, true)).toStrictEqual({
      id: "1",
      name: "name",
      deleted: true,
    });
  });

  it("markItemsAsDeleted marks every row of the items object", () => {
    const items = {
      entitySQL: { id: "1" },
      childrenSQL: [{ id: "2" }, { id: "3" }],
      optionalSQL: undefined,
    };
    expect(markItemsAsDeleted(items, false)).toBe(items);
    expect(markItemsAsDeleted(items, true)).toStrictEqual({
      entitySQL: { id: "1", deleted: true },
      childrenSQL: [
        { id: "2", deleted: true },
        { id: "3", deleted: true },
      ],
      optionalSQL: undefined,
    });
  });
});
