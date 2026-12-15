import { getMockEService } from "pagopa-interop-commons-test";
import {
  EServiceEventEnvelopeV2,
  generateId,
  toEServiceV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/consumerServiceV2.js";
import { catalogReadModelService, catalogWriterService } from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenanceEServiceRemediated event", () => {
  const buildMessage = (
    eservice: ReturnType<typeof toEServiceV2>,
    version: number,
    deleted: boolean
  ): EServiceEventEnvelopeV2 => ({
    sequence_num: 1,
    stream_id: eservice.id,
    version,
    event_version: 2,
    type: "MaintenanceEServiceRemediated",
    data: {
      remediationId: generateId(),
      eservice,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const eservice = { ...getMockEService(), description: PERSONAL_DATA };
    await catalogWriterService.upsertEService(eservice, 1);

    const remediated = { ...eservice, description: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toEServiceV2(remediated), 2, false),
      catalogWriterService
    );

    const result = await catalogReadModelService.getEServiceById(eservice.id);
    expect(result?.data.description).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const eservice = { ...getMockEService(), description: PERSONAL_DATA };
    await catalogWriterService.upsertEService(eservice, 5);

    const remediated = { ...eservice, description: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toEServiceV2(remediated), 3, false),
      catalogWriterService
    );

    const result = await catalogReadModelService.getEServiceById(eservice.id);
    expect(result?.data.description).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const eservice = { ...getMockEService(), description: REMEDIATED_TEXT };

    await handleMessageV2(
      buildMessage(toEServiceV2(eservice), 4, true),
      catalogWriterService
    );

    const result = await catalogReadModelService.getEServiceById(eservice.id);
    expect(result).toBeUndefined();
  });
});
