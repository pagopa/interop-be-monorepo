import { getMockPurpose } from "pagopa-interop-commons-test";
import {
  generateId,
  PurposeEventEnvelopeV2,
  toPurposeV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/purposeConsumerServiceV2.js";
import { purposeReadModelService, purposeWriterService } from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenancePurposeRemediated event", () => {
  const buildMessage = (
    purpose: ReturnType<typeof toPurposeV2>,
    version: number,
    deleted: boolean
  ): PurposeEventEnvelopeV2 => ({
    sequence_num: 1,
    stream_id: purpose.id,
    version,
    event_version: 2,
    type: "MaintenancePurposeRemediated",
    data: {
      remediationId: generateId(),
      purpose,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const purpose = { ...getMockPurpose(), description: PERSONAL_DATA };
    await purposeWriterService.upsertPurpose(purpose, 1);

    const remediated = { ...purpose, description: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toPurposeV2(remediated), 2, false),
      purposeWriterService
    );

    const result = await purposeReadModelService.getPurposeById(purpose.id);
    expect(result?.data.description).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const purpose = { ...getMockPurpose(), description: PERSONAL_DATA };
    await purposeWriterService.upsertPurpose(purpose, 5);

    const remediated = { ...purpose, description: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toPurposeV2(remediated), 3, false),
      purposeWriterService
    );

    const result = await purposeReadModelService.getPurposeById(purpose.id);
    expect(result?.data.description).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const purpose = { ...getMockPurpose(), description: REMEDIATED_TEXT };

    await handleMessageV2(
      buildMessage(toPurposeV2(purpose), 4, true),
      purposeWriterService
    );

    const result = await purposeReadModelService.getPurposeById(purpose.id);
    expect(result).toBeUndefined();
  });
});
