import { getMockDelegation } from "pagopa-interop-commons-test";
import {
  DelegationEventEnvelopeV2,
  delegationKind,
  generateId,
  toDelegationV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { handleMessageV2 } from "../src/delegationConsumerServiceV2.js";
import {
  delegationReadModelService,
  delegationWriterService,
} from "./utils.js";

const PERSONAL_DATA = "Mario Rossi";
const REMEDIATED_TEXT = "[REDACTED]";

describe("MaintenanceDelegationRemediated event", () => {
  const buildMessage = (
    delegation: ReturnType<typeof toDelegationV2>,
    version: number,
    deleted: boolean
  ): DelegationEventEnvelopeV2 => ({
    sequence_num: 1,
    stream_id: delegation.id,
    version,
    event_version: 2,
    type: "MaintenanceDelegationRemediated",
    data: {
      remediationId: generateId(),
      delegation,
      deleted,
    },
    log_date: new Date(),
  });

  it("should upsert the remediated state of the entity", async () => {
    const delegation = {
      ...getMockDelegation({ kind: delegationKind.delegatedProducer }),
      rejectionReason: PERSONAL_DATA,
    };
    await delegationWriterService.upsertDelegation(delegation, 1);

    const remediated = { ...delegation, rejectionReason: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toDelegationV2(remediated), 2, false),
      delegationWriterService
    );

    const result = await delegationReadModelService.getDelegationById(
      delegation.id
    );
    expect(result?.data.rejectionReason).toBe(REMEDIATED_TEXT);
    expect(result?.metadata.version).toBe(2);
  });

  it("should not apply a remediation event older than the read model", async () => {
    const delegation = {
      ...getMockDelegation({ kind: delegationKind.delegatedProducer }),
      rejectionReason: PERSONAL_DATA,
    };
    await delegationWriterService.upsertDelegation(delegation, 5);

    const remediated = { ...delegation, rejectionReason: REMEDIATED_TEXT };
    await handleMessageV2(
      buildMessage(toDelegationV2(remediated), 3, false),
      delegationWriterService
    );

    const result = await delegationReadModelService.getDelegationById(
      delegation.id
    );
    expect(result?.data.rejectionReason).toBe(PERSONAL_DATA);
    expect(result?.metadata.version).toBe(5);
  });

  it("should not recreate a deleted entity", async () => {
    const delegation = {
      ...getMockDelegation({ kind: delegationKind.delegatedProducer }),
      rejectionReason: REMEDIATED_TEXT,
    };

    await handleMessageV2(
      buildMessage(toDelegationV2(delegation), 4, true),
      delegationWriterService
    );

    const result = await delegationReadModelService.getDelegationById(
      delegation.id
    );
    expect(result).toBeUndefined();
  });
});
