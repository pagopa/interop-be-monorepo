import { getMockClient } from "pagopa-interop-commons-test";
import {
  AuthorizationEventEnvelopeV2,
  generateId,
  toClientV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/clientConsumerServiceV2.js";
import { clientReadModelService, clientWriterService } from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenanceClientRemediated event", () => {
  const buildMessage = (
    client: ReturnType<typeof toClientV2>,
    version: number,
    deleted: boolean
  ): AuthorizationEventEnvelopeV2 => ({
    sequence_num: 1,
    stream_id: client.id,
    version,
    event_version: 2,
    type: "MaintenanceClientRemediated",
    data: {
      remediationId: generateId(),
      client,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const client = { ...getMockClient(), name: PERSONAL_DATA };
    await clientWriterService.upsertClient(client, 1);

    const remediated = { ...client, name: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toClientV2(remediated), 2, false),
      clientWriterService
    );

    const result = await clientReadModelService.getClientById(client.id);
    expect(result?.data.name).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const client = { ...getMockClient(), name: PERSONAL_DATA };
    await clientWriterService.upsertClient(client, 5);

    const remediated = { ...client, name: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toClientV2(remediated), 3, false),
      clientWriterService
    );

    const result = await clientReadModelService.getClientById(client.id);
    expect(result?.data.name).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const client = { ...getMockClient(), name: REMEDIATED_TEXT };

    await handleMessageV2(
      buildMessage(toClientV2(client), 4, true),
      clientWriterService
    );

    const result = await clientReadModelService.getClientById(client.id);
    expect(result).toBeUndefined();
  });
});
