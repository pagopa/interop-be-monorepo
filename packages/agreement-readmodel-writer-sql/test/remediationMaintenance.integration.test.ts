import { getMockAgreement } from "pagopa-interop-commons-test";
import {
  AgreementEventEnvelopeV2,
  generateId,
  toAgreementV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/consumerServiceV2.js";
import { agreementReadModelService, agreementWriterService } from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenanceAgreementRemediated event", () => {
  const buildMessage = (
    agreement: ReturnType<typeof toAgreementV2>,
    version: number,
    deleted: boolean
  ): AgreementEventEnvelopeV2 => ({
    sequence_num: 1,
    stream_id: agreement.id,
    version,
    event_version: 2,
    type: "MaintenanceAgreementRemediated",
    data: {
      remediationId: generateId(),
      agreement,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const agreement = { ...getMockAgreement(), consumerNotes: PERSONAL_DATA };
    await agreementWriterService.upsertAgreement(agreement, 1);

    const remediated = { ...agreement, consumerNotes: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toAgreementV2(remediated), 2, false),
      agreementWriterService
    );

    const result = await agreementReadModelService.getAgreementById(
      agreement.id
    );
    expect(result?.data.consumerNotes).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const agreement = { ...getMockAgreement(), consumerNotes: PERSONAL_DATA };
    await agreementWriterService.upsertAgreement(agreement, 5);

    const remediated = { ...agreement, consumerNotes: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toAgreementV2(remediated), 3, false),
      agreementWriterService
    );

    const result = await agreementReadModelService.getAgreementById(
      agreement.id
    );
    expect(result?.data.consumerNotes).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const agreement = { ...getMockAgreement(), consumerNotes: REMEDIATED_TEXT };

    await handleMessageV2(
      buildMessage(toAgreementV2(agreement), 4, true),
      agreementWriterService
    );

    const result = await agreementReadModelService.getAgreementById(
      agreement.id
    );
    expect(result).toBeUndefined();
  });
});
