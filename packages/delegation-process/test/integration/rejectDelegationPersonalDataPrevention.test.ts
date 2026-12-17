/* eslint-disable @typescript-eslint/explicit-function-return-type */
import {
  getMockAuthData,
  getMockContext,
  getMockDelegation,
  getMockTenant,
} from "pagopa-interop-commons-test";
import {
  DelegationState,
  delegationKind,
  delegationState,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneDelegation,
  delegationService,
  detectionTransport,
  postgresDB,
  prevention,
} from "../integrationUtils.js";

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM delegation.events"
  );
  return Number(count);
};

describe.each([
  delegationKind.delegatedConsumer,
  delegationKind.delegatedProducer,
])("reject %s delegation personal data prevention", (kind) => {
  const rejectFn =
    kind === delegationKind.delegatedConsumer
      ? delegationService.rejectConsumerDelegation
      : delegationService.rejectProducerDelegation;
  const rejectionReason = "The delegate cannot manage this e-service";

  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
  });

  const addDelegation = async (
    state: DelegationState = delegationState.waitingForApproval
  ) => {
    const delegate = getMockTenant();
    const delegation = getMockDelegation({
      kind,
      state,
      delegateId: delegate.id,
    });
    await addOneDelegation(delegation);
    return {
      delegation,
      ctx: getMockContext({ authData: getMockAuthData(delegate.id) }),
    };
  };

  it("checks the rejection reason before persisting", async () => {
    const { delegation, ctx } = await addDelegation();
    const before = await eventCount();

    await rejectFn(delegation.id, rejectionReason, ctx);

    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      { fields: [{ fieldId: "rejectionReason", text: rejectionReason }] },
      expect.anything()
    );
    expect(await eventCount()).toBeGreaterThan(before);
  });

  it("writes no events when personal data is detected", async () => {
    const { delegation, ctx } = await addDelegation();
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "rejectionReason", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    const before = await eventCount();

    await expect(
      rejectFn(delegation.id, rejectionReason, ctx)
    ).rejects.toMatchObject({ code: "personalDataRejected" });

    expect(await eventCount()).toBe(before);
  });

  it("does not check the rejection reason of a delegation that cannot be rejected", async () => {
    const { delegation, ctx } = await addDelegation(delegationState.active);

    await expect(
      rejectFn(delegation.id, rejectionReason, ctx)
    ).rejects.toMatchObject({ code: "incorrectState" });

    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});
