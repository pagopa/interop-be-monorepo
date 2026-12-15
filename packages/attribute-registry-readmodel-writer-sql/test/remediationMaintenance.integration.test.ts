import { getMockAttribute } from "pagopa-interop-commons-test";
import {
  AttributeEventEnvelope,
  generateId,
  toAttributeV1,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessage } from "../src/attributeRegistryConsumerService.js";
import { attributeReadModelService, attributeWriterService } from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenanceAttributeRemediated event", () => {
  const buildMessage = (
    attribute: ReturnType<typeof toAttributeV1>,
    version: number,
    deleted: boolean
  ): AttributeEventEnvelope => ({
    sequence_num: 1,
    stream_id: attribute.id,
    version,
    event_version: 1,
    type: "MaintenanceAttributeRemediated",
    data: {
      remediationId: generateId(),
      attribute,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const attribute = { ...getMockAttribute(), description: PERSONAL_DATA };
    await attributeWriterService.upsertAttribute(attribute, 1);

    const remediated = { ...attribute, description: REMEDIATED_TEXT };
    await handleMessage(
      buildMessage(toAttributeV1(remediated), 2, false),
      attributeWriterService
    );

    const result = await attributeReadModelService.getAttributeById(
      attribute.id
    );
    expect(result?.data.description).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const attribute = { ...getMockAttribute(), description: PERSONAL_DATA };
    await attributeWriterService.upsertAttribute(attribute, 5);

    const remediated = { ...attribute, description: REMEDIATED_TEXT };
    await handleMessage(
      buildMessage(toAttributeV1(remediated), 3, false),
      attributeWriterService
    );

    const result = await attributeReadModelService.getAttributeById(
      attribute.id
    );
    expect(result?.data.description).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const attribute = { ...getMockAttribute(), description: REMEDIATED_TEXT };

    await handleMessage(
      buildMessage(toAttributeV1(attribute), 4, true),
      attributeWriterService
    );

    const result = await attributeReadModelService.getAttributeById(
      attribute.id
    );
    expect(result).toBeUndefined();
  });
});
