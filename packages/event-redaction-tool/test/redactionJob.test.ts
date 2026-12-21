import {
  getMockAttribute,
  getMockClient,
  getMockDescriptor,
  getMockEService,
} from "pagopa-interop-commons-test";
import {
  AttributeAddedV1,
  ClientAddedV1,
  EServiceAddedV2,
  EServiceDescriptionUpdatedV2,
  generateId,
  MaintenanceAttributeRemediatedV1,
  MaintenanceClientRemediatedV2,
  MaintenanceEServiceRemediatedV2,
  toAttributeV1,
  toClientV1,
  toEServiceV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { RemediationMode } from "../src/config/config.js";
import { runRedactionJob, RedactionJobParams } from "../src/redactionJob.js";
import {
  insertEvent,
  pool,
  readEvents,
  recordingLogger,
  schemas,
  stores,
} from "./integrationUtils.js";

const PII = "Mario Rossi";
const input = {
  remediationId: "REM-2026-001",
  rules: [{ searchText: PII, replacementText: "[REDACTED]" }],
};

const run = (
  mode: RemediationMode,
  overrides: Partial<RedactionJobParams> = {}
): ReturnType<typeof runRedactionJob> =>
  runRedactionJob({
    pool,
    stores,
    input,
    mode,
    maxAttemptsPerStream: 3,
    scanPageSize: 2,
    correlationId: generateId(),
    logger: recordingLogger(),
    ...overrides,
  });

async function seedEServiceWithSearchedTextOnlyInHistory(): Promise<string> {
  const eservice = getMockEService();
  await insertEvent(schemas.eservice, {
    streamId: eservice.id,
    version: 0,
    type: "EServiceAdded",
    eventVersion: 2,
    messageType: EServiceAddedV2,
    data: {
      eservice: toEServiceV2({ ...eservice, description: `Contact ${PII}` }),
    },
  });
  await insertEvent(schemas.eservice, {
    streamId: eservice.id,
    version: 1,
    type: "EServiceDescriptionUpdated",
    eventVersion: 2,
    messageType: EServiceDescriptionUpdatedV2,
    data: { eservice: toEServiceV2({ ...eservice, description: "Clean" }) },
  });
  return eservice.id;
}

async function seedCleanEService(): Promise<string> {
  const eservice = getMockEService();
  await insertEvent(schemas.eservice, {
    streamId: eservice.id,
    version: 0,
    type: "EServiceAdded",
    eventVersion: 2,
    messageType: EServiceAddedV2,
    data: { eservice: toEServiceV2(eservice) },
  });
  return eservice.id;
}

async function seedAttribute(): Promise<string> {
  const attribute = { ...getMockAttribute(), description: `Owner ${PII}` };
  await insertEvent(schemas.attribute, {
    streamId: attribute.id,
    version: 0,
    type: "AttributeAdded",
    eventVersion: 1,
    messageType: AttributeAddedV1,
    data: { attribute: toAttributeV1(attribute) },
  });
  return attribute.id;
}

async function seedClient(): Promise<string> {
  const client = { ...getMockClient(), name: `Client of ${PII}` };
  await insertEvent(schemas.authorization, {
    streamId: client.id,
    version: 0,
    type: "ClientAdded",
    eventVersion: 1,
    messageType: ClientAddedV1,
    data: { client: toClientV1(client) },
  });
  return client.id;
}

const snapshot = async (): Promise<unknown> =>
  (
    await pool.query(
      `SELECT 'catalog' AS s, sequence_num, stream_id, version, type, data, log_date FROM catalog.events
       UNION ALL SELECT 'attribute', sequence_num, stream_id, version, type, data, log_date FROM attribute.events
       UNION ALL SELECT 'authorization', sequence_num, stream_id, version, type, data, log_date FROM "authorization".events
       ORDER BY 1, 2`
    )
  ).rows;

describe("event redaction job", () => {
  it("in dry run scans and simulates without writing", async () => {
    await seedEServiceWithSearchedTextOnlyInHistory();
    await seedCleanEService();
    await seedAttribute();
    await seedClient();
    const before = await snapshot();

    const summary = await run("dry-run");

    expect(summary).toMatchObject({
      streamsScanned: 4,
      eventsScanned: 5,
      streamsToRemediate: 3,
      streamsRemediated: 0,
      maintenanceEventsInserted: 0,
    });
    expect(await snapshot()).toEqual(before);
  });

  it("rewrites the history and appends a maintenance in one transaction per stream", async () => {
    const eserviceId = await seedEServiceWithSearchedTextOnlyInHistory();
    const cleanId = await seedCleanEService();
    const attributeId = await seedAttribute();
    const clientId = await seedClient();
    const correlationId = generateId();
    const [original] = await readEvents(schemas.eservice, eserviceId);
    const untouched = (await readEvents(schemas.eservice, eserviceId))[1];

    const summary = await run("apply", { correlationId });

    expect(summary).toMatchObject({
      streamsToRemediate: 3,
      streamsRemediated: 3,
      payloadsUpdated: 3,
      maintenanceEventsInserted: 3,
    });

    const events = await readEvents(schemas.eservice, eserviceId);
    expect(events.map(({ version, type }) => [version, type])).toEqual([
      [0, "EServiceAdded"],
      [1, "EServiceDescriptionUpdated"],
      [2, "MaintenanceEServiceRemediated"],
    ]);
    expect(events[0]).toMatchObject({
      sequenceNum: original.sequenceNum,
      correlationId: "test",
      type: "EServiceAdded",
      eventVersion: 2,
    });
    expect(
      EServiceAddedV2.fromBinary(events[0].data).eservice?.description
    ).toBe("Contact [REDACTED]");
    expect(events[1].data).toEqual(untouched.data);
    expect(events[2]).toMatchObject({ eventVersion: 2, correlationId });
    expect(
      MaintenanceEServiceRemediatedV2.fromBinary(events[2].data)
    ).toMatchObject({
      remediationId: input.remediationId,
      deleted: false,
      eservice: { id: eserviceId, description: "Clean" },
    });

    expect(await readEvents(schemas.eservice, cleanId)).toHaveLength(1);

    const [, attributeMaintenance] = await readEvents(
      schemas.attribute,
      attributeId
    );
    expect(attributeMaintenance).toMatchObject({
      type: "MaintenanceAttributeRemediated",
      eventVersion: 1,
    });
    expect(
      MaintenanceAttributeRemediatedV1.fromBinary(attributeMaintenance.data)
        .attribute?.description
    ).toBe("Owner [REDACTED]");

    const [, clientMaintenance] = await readEvents(
      schemas.authorization,
      clientId
    );
    expect(clientMaintenance).toMatchObject({
      type: "MaintenanceClientRemediated",
      eventVersion: 2,
    });
    expect(
      MaintenanceClientRemediatedV2.fromBinary(clientMaintenance.data).client
        ?.name
    ).toBe("Client of [REDACTED]");
  });

  it("on a rerun appends nothing to the streams already remediated", async () => {
    await seedEServiceWithSearchedTextOnlyInHistory();
    await seedAttribute();
    await run("apply");
    const before = await snapshot();

    const summary = await run("apply");

    expect(summary).toMatchObject({
      streamsToRemediate: 0,
      maintenanceEventsInserted: 0,
      streamsAlreadyRemediated: 2,
    });
    expect(await snapshot()).toEqual(before);
  });

  it("on a rerun remediates the occurrences written after the maintenance", async () => {
    const eserviceId = await seedEServiceWithSearchedTextOnlyInHistory();
    await run("apply");
    const eservice = getMockEService();
    await insertEvent(schemas.eservice, {
      streamId: eserviceId,
      version: 3,
      type: "EServiceDescriptionUpdated",
      eventVersion: 2,
      messageType: EServiceDescriptionUpdatedV2,
      data: {
        eservice: toEServiceV2({
          ...eservice,
          id: eserviceId as never,
          description: `Again ${PII}`,
        }),
      },
    });
    const logger = recordingLogger();

    const summary = await run("apply", { logger });

    expect(summary.maintenanceEventsInserted).toBe(1);
    expect(summary.headPayloadChanges).toBe(1);
    const events = await readEvents(schemas.eservice, eserviceId);
    expect(events.map(({ type }) => type)).toEqual([
      "EServiceAdded",
      "EServiceDescriptionUpdated",
      "MaintenanceEServiceRemediated",
      "EServiceDescriptionUpdated",
      "MaintenanceEServiceRemediated",
    ]);
    expect(
      MaintenanceEServiceRemediatedV2.fromBinary(events[4].data).eservice
        ?.description
    ).toBe("Again [REDACTED]");
    expect(logger.messages.join("\n")).toContain(
      `The payload at the head version changes too: domain eservice, stream ${eserviceId}, version 3`
    );
  });

  it("on a version conflict reads the stream again and retries", async () => {
    const eserviceId = await seedEServiceWithSearchedTextOnlyInHistory();
    let concurrentWrites = 0;

    const summary = await run("apply", {
      beforeAppendingMaintenanceInTransaction: async (_, streamId) => {
        if (concurrentWrites === 0) {
          concurrentWrites++;
          await insertEvent(schemas.eservice, {
            streamId,
            version: 2,
            type: "EServiceDescriptionUpdated",
            eventVersion: 2,
            messageType: EServiceDescriptionUpdatedV2,
            data: {
              eservice: toEServiceV2({
                ...getMockEService(),
                id: streamId as never,
                description: "Concurrent",
              }),
            },
          });
        }
      },
    });

    expect(summary).toMatchObject({
      versionConflicts: 1,
      maintenanceEventsInserted: 1,
    });
    const events = await readEvents(schemas.eservice, eserviceId);
    expect(events.map(({ version, type }) => [version, type])).toEqual([
      [0, "EServiceAdded"],
      [1, "EServiceDescriptionUpdated"],
      [2, "EServiceDescriptionUpdated"],
      [3, "MaintenanceEServiceRemediated"],
    ]);
    expect(
      MaintenanceEServiceRemediatedV2.fromBinary(events[3].data).eservice
        ?.description
    ).toBe("Concurrent");
  });

  it("stops when a stream exhausts its attempts, rolling back the stream", async () => {
    const eserviceId = await seedEServiceWithSearchedTextOnlyInHistory();
    const attributeId = await seedAttribute();
    const original = await readEvents(schemas.eservice, eserviceId);
    let version = 1;

    await expect(
      run("apply", {
        beforeAppendingMaintenanceInTransaction: async (store, streamId) => {
          if (store.domain.name === "eservice") {
            version++;
            await insertEvent(schemas.eservice, {
              streamId,
              version,
              type: "EServiceDescriptionUpdated",
              eventVersion: 2,
              messageType: EServiceDescriptionUpdatedV2,
              data: {
                eservice: toEServiceV2({
                  ...getMockEService(),
                  id: streamId as never,
                }),
              },
            });
          }
        },
      })
    ).rejects.toThrowError(/not remediated after 3 attempts/);

    const events = await readEvents(schemas.eservice, eserviceId);
    expect(events[0].data).toEqual(original[0].data);
    expect(events.map(({ type }) => type)).not.toContain(
      "MaintenanceEServiceRemediated"
    );
    const attributeStoreNeverProcessed =
      (await readEvents(schemas.attribute, attributeId)).length === 1;
    expect(attributeStoreNeverProcessed).toBe(true);
  });

  it("stops at the first non-retryable error", async () => {
    const attributeId = await seedAttribute();
    await pool.query(
      `INSERT INTO catalog.events (stream_id, version, type, event_version, data)
       VALUES ($1, 0, 'NotAnEvent', 2, '\\x00')`,
      [generateId()]
    );

    await expect(run("apply")).rejects.toThrowError(
      /No codec for event NotAnEvent v2/
    );
    expect(await readEvents(schemas.attribute, attributeId)).toHaveLength(1);
  });

  it("never logs the searched texts, and warns about fields outside the allowlist", async () => {
    const eservice = getMockEService();
    await insertEvent(schemas.eservice, {
      streamId: eservice.id,
      version: 0,
      type: "EServiceAdded",
      eventVersion: 2,
      messageType: EServiceAddedV2,
      data: {
        eservice: toEServiceV2({
          ...eservice,
          name: PII,
          descriptors: [{ ...getMockDescriptor(), audience: [PII] }],
        }),
      },
    });
    await seedAttribute();
    const logger = recordingLogger();

    await run("dry-run", { logger });
    await run("apply", { logger });

    const logs = logger.messages.join("\n");
    expect(logs).not.toContain(PII);
    expect(logs).not.toContain("[REDACTED]");
    expect(logs).toContain("field eservice.v2.EServiceDescriptorV2.audience");
  });
});
