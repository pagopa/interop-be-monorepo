import { getMockEService } from "pagopa-interop-commons-test";
import {
  EService,
  EServiceAddedV2,
  EServiceDeletedV1,
  toEServiceV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { ReadModelLookup } from "../src/verification/readModelLookup.js";
import { verifyAdaptersAgainstReadModel } from "../src/verification/readModelVerification.js";
import {
  insertEvent,
  pool,
  recordingLogger,
  schemas,
  stores,
} from "./integrationUtils.js";

const readModelOf =
  (
    entities: Map<string, { entity: EService; version: number }>
  ): ReadModelLookup =>
  async (kind, id) =>
    kind === "eservice" ? entities.get(id) : undefined;

describe("read model verification", () => {
  it("compares the rebuilt state with the read model, reporting only ids and paths", async () => {
    const matching = getMockEService();
    const differing = getMockEService();
    const deleted = getMockEService();
    const missing = getMockEService();

    await insertEvent(schemas.eservice, {
      streamId: matching.id,
      version: 0,
      type: "EServiceAdded",
      eventVersion: 2,
      messageType: EServiceAddedV2,
      data: { eservice: toEServiceV2(matching) },
    });
    await insertEvent(schemas.eservice, {
      streamId: differing.id,
      version: 0,
      type: "EServiceAdded",
      eventVersion: 2,
      messageType: EServiceAddedV2,
      data: { eservice: toEServiceV2({ ...differing, name: "Secret name" }) },
    });
    await insertEvent(schemas.eservice, {
      streamId: deleted.id,
      version: 0,
      type: "EServiceAdded",
      eventVersion: 2,
      messageType: EServiceAddedV2,
      data: { eservice: toEServiceV2(deleted) },
    });
    await insertEvent(schemas.eservice, {
      streamId: deleted.id,
      version: 1,
      type: "EServiceDeleted",
      eventVersion: 1,
      messageType: EServiceDeletedV1,
      data: { eserviceId: deleted.id },
    });
    await insertEvent(schemas.eservice, {
      streamId: missing.id,
      version: 0,
      type: "EServiceAdded",
      eventVersion: 2,
      messageType: EServiceAddedV2,
      data: { eservice: toEServiceV2(missing) },
    });
    const logger = recordingLogger();

    const summary = await verifyAdaptersAgainstReadModel({
      pool,
      stores,
      lookup: readModelOf(
        new Map([
          [matching.id, { entity: matching, version: 0 }],
          [
            differing.id,
            { entity: { ...differing, name: "Other name" }, version: 0 },
          ],
        ])
      ),
      pageSize: 10,
      logger,
    });

    expect(summary).toMatchObject({
      streamsChecked: 4,
      matching: 1,
      deletedSkipped: 1,
      missingFromReadModel: 1,
      mismatching: 1,
    });
    const logs = logger.messages.join("\n");
    expect(logs).toContain(`eservice ${differing.id}: differs at $.name`);
    expect(logs).not.toContain(`eservice ${matching.id}`);
    expect(logs).toContain(
      `eservice ${missing.id}: missing from the read model`
    );
    expect(logs).not.toContain("Secret name");
    expect(logs).not.toContain("Other name");
  });
});
