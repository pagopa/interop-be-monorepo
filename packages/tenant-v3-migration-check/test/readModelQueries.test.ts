import pg from "pg";
import { describe, expect, it, vi } from "vitest";

import {
  readContactEmails,
  readTable,
  tableExists,
} from "../src/services/readModelQueries.js";

const makeClient = (rows: unknown[] = []) => {
  const query = vi.fn().mockResolvedValue({ rows });
  return { client: { query } as unknown as pg.PoolClient, query };
};

describe("identifier quoting", () => {
  it.each(['bad"schema', "bad schema", "1schema", "a;drop table x", ""])(
    "rejects the schema %j without querying",
    async (schema) => {
      const { client, query } = makeClient();
      await expect(readTable(client, schema, "tenant")).rejects.toThrow(
        "Invalid SQL identifier"
      );
      await expect(tableExists(client, schema, "tenant")).rejects.toThrow(
        "Invalid SQL identifier"
      );
      expect(query).not.toHaveBeenCalled();
    }
  );

  it("quotes schema and table", async () => {
    const { client, query } = makeClient();
    await readTable(client, "readmodel_tenant", "tenant");
    expect(query).toHaveBeenCalledWith(
      'SELECT * FROM "readmodel_tenant"."tenant"'
    );
  });
});

describe("readContactEmails", () => {
  it("does not query when there are no ids", async () => {
    const { client, query } = makeClient();
    expect(await readContactEmails(client, "contact_data", [])).toEqual(
      new Map()
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("looks the ids up in chunks of 1000", async () => {
    const { client, query } = makeClient([{ id: "c1", email: "a@x.it" }]);
    const ids = Array.from({ length: 2500 }, (_, i) => `id-${i}`);
    const result = await readContactEmails(client, "contact_data", ids);
    expect(query).toHaveBeenCalledTimes(3);
    expect(
      query.mock.calls.map(([, params]) => (params as string[][])[0].length)
    ).toEqual([1000, 1000, 500]);
    expect(result.get("c1")).toBe("a@x.it");
  });
});
