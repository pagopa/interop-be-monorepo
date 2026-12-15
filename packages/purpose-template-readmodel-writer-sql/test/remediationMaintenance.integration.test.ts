import { getMockPurposeTemplate } from "pagopa-interop-commons-test";
import {
  generateId,
  PurposeTemplateEventEnvelopeV2,
  toPurposeTemplateV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/consumerServiceV2.js";
import {
  purposeTemplateReadModelService,
  purposeTemplateWriterService,
} from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenancePurposeTemplateRemediated event", () => {
  const buildMessage = (
    purposeTemplate: ReturnType<typeof toPurposeTemplateV2>,
    version: number,
    deleted: boolean
  ): PurposeTemplateEventEnvelopeV2 => ({
    sequence_num: 1,
    stream_id: purposeTemplate.id,
    version,
    event_version: 2,
    type: "MaintenancePurposeTemplateRemediated",
    data: {
      remediationId: generateId(),
      purposeTemplate,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const purposeTemplate = {
      ...getMockPurposeTemplate(),
      targetDescription: PERSONAL_DATA,
    };
    await purposeTemplateWriterService.upsertPurposeTemplate(
      purposeTemplate,
      1
    );

    const remediated = {
      ...purposeTemplate,
      targetDescription: REMEDIATED_TEXT,
    };
    await handleMessageV2(
      buildMessage(toPurposeTemplateV2(remediated), 2, false),
      purposeTemplateWriterService
    );

    const result = await purposeTemplateReadModelService.getPurposeTemplateById(
      purposeTemplate.id
    );
    expect(result?.data.targetDescription).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const purposeTemplate = {
      ...getMockPurposeTemplate(),
      targetDescription: PERSONAL_DATA,
    };
    await purposeTemplateWriterService.upsertPurposeTemplate(
      purposeTemplate,
      5
    );

    const remediated = {
      ...purposeTemplate,
      targetDescription: REMEDIATED_TEXT,
    };
    await handleMessageV2(
      buildMessage(toPurposeTemplateV2(remediated), 3, false),
      purposeTemplateWriterService
    );

    const result = await purposeTemplateReadModelService.getPurposeTemplateById(
      purposeTemplate.id
    );
    expect(result?.data.targetDescription).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const purposeTemplate = {
      ...getMockPurposeTemplate(),
      targetDescription: REMEDIATED_TEXT,
    };

    await handleMessageV2(
      buildMessage(toPurposeTemplateV2(purposeTemplate), 4, true),
      purposeTemplateWriterService
    );

    const result = await purposeTemplateReadModelService.getPurposeTemplateById(
      purposeTemplate.id
    );
    expect(result).toBeUndefined();
  });
});
