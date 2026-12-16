import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import { eventStorePool, eventStoreV3Schema } from "./utils.js";

const execFileAsync = promisify(execFile);
const SCRIPT = "../../scripts/import-tenant-v3-events-dump.sh";
const STREAM = "abcdef12-357e-430a-a1b4-b6d18261b88f";

const copyLine = (seq: number, version: number, correlationId = "\\N") =>
  [
    seq,
    STREAM,
    version,
    correlationId,
    "TenantCreated",
    1,
    "\\\\x0a0b",
    "2025-10-19 10:13:34.636+00",
  ].join("\t");

const dump = (lines: string[], header?: string): string =>
  [
    "--",
    "-- PostgreSQL database dump",
    "--",
    "",
    "\\restrict abc",
    "SET statement_timeout = 0;",
    "COPY public.tenant_events (a) FROM stdin;".replace("tenant_", "other_"),
    "\\.",
    "",
    header ??
      "COPY tenant_v3.events (sequence_num, stream_id, version, correlation_id, type, event_version, data, log_date) FROM stdin;",
    ...lines,
    "\\.",
    "",
    "\\unrestrict abc",
  ].join("\n");

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tenant-v3-dump-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const runScript = async (content: string) => {
  const file = join(dir, "dump.sql");
  await writeFile(file, content);
  return execFileAsync("bash", [SCRIPT, file], {
    env: {
      ...process.env,
      EVENT_STORE_CONTAINER: inject("eventStoreContainerId"),
    },
  });
};

const count = async (): Promise<number> =>
  Number(
    (
      await eventStorePool.query<{ count: string }>(
        `SELECT count(*) FROM ${eventStoreV3Schema}.events`
      )
    ).rows[0].count
  );

describe("import-tenant-v3-events-dump.sh", () => {
  it("loads the events block, ignoring the rest of the dump", async () => {
    const { stdout } = await runScript(
      dump([copyLine(712, 0), copyLine(713, 1, "corr-1")])
    );
    expect(stdout).toContain("Done: 2 events");
    expect(await count()).toBe(2);
    const { rows } = await eventStorePool.query(
      `SELECT sequence_num::text, correlation_id, encode(data, 'hex') AS data
       FROM ${eventStoreV3Schema}.events ORDER BY 1`
    );
    expect(rows).toEqual([
      { sequence_num: "712", correlation_id: null, data: "0a0b" },
      { sequence_num: "713", correlation_id: "corr-1", data: "0a0b" },
    ]);
  });

  it("truncates the table before loading", async () => {
    await runScript(dump([copyLine(1, 0), copyLine(2, 1)]));
    await runScript(dump([copyLine(10, 0)]));
    expect(await count()).toBe(1);
  });

  it("rolls back everything when a row is invalid", async () => {
    await runScript(dump([copyLine(1, 0), copyLine(2, 1)]));
    const bad = copyLine(3, 0).replace(STREAM, "not-a-uuid");
    await expect(runScript(dump([bad]))).rejects.toThrow();
    expect(await count()).toBe(2);
  });

  it("fails without touching the table if the events block is missing", async () => {
    await runScript(dump([copyLine(1, 0)]));
    await expect(
      runScript("--\n-- PostgreSQL database dump\n--\nSET x = 1;\n")
    ).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it("does not mistake other tables ending in 'events' for the block", async () => {
    // the dump() helper already contains a COPY of public.other_events
    const { stdout } = await runScript(dump([copyLine(1, 0)]));
    expect(stdout).toContain("Done: 1 events");
  });
});
