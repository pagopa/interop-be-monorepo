import { getMockEServiceTemplate } from "pagopa-interop-commons-test";
import {
  EServiceTemplateEventEnvelope,
  generateId,
  toEServiceTemplateV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/consumerServiceV2.js";
import {
  eserviceTemplateReadModelService,
  eserviceTemplateWriterService,
} from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenanceEServiceTemplateRemediated event", () => {
  const buildMessage = (
    eserviceTemplate: ReturnType<typeof toEServiceTemplateV2>,
    version: number,
    deleted: boolean
  ): EServiceTemplateEventEnvelope => ({
    sequence_num: 1,
    stream_id: eserviceTemplate.id,
    version,
    event_version: 2,
    type: "MaintenanceEServiceTemplateRemediated",
    data: {
      remediationId: generateId(),
      eserviceTemplate,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const eserviceTemplate = {
      ...getMockEServiceTemplate(),
      description: PERSONAL_DATA,
    };
    await eserviceTemplateWriterService.upsertEServiceTemplate(
      eserviceTemplate,
      1
    );

    const remediated = { ...eserviceTemplate, description: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toEServiceTemplateV2(remediated), 2, false),
      eserviceTemplateWriterService
    );

    const result =
      await eserviceTemplateReadModelService.getEServiceTemplateById(
        eserviceTemplate.id
      );
    expect(result?.data.description).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const eserviceTemplate = {
      ...getMockEServiceTemplate(),
      description: PERSONAL_DATA,
    };
    await eserviceTemplateWriterService.upsertEServiceTemplate(
      eserviceTemplate,
      5
    );

    const remediated = { ...eserviceTemplate, description: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toEServiceTemplateV2(remediated), 3, false),
      eserviceTemplateWriterService
    );

    const result =
      await eserviceTemplateReadModelService.getEServiceTemplateById(
        eserviceTemplate.id
      );
    expect(result?.data.description).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const eserviceTemplate = {
      ...getMockEServiceTemplate(),
      description: REMEDIATED_TEXT,
    };

    await handleMessageV2(
      buildMessage(toEServiceTemplateV2(eserviceTemplate), 4, true),
      eserviceTemplateWriterService
    );

    const result =
      await eserviceTemplateReadModelService.getEServiceTemplateById(
        eserviceTemplate.id
      );
    expect(result).toBeUndefined();
  });
});
