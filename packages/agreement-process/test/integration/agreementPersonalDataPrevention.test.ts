import {
  getMockAuthData,
  getMockContext,
  getMockEServiceAttribute,
} from "pagopa-interop-commons-test";
import { agreementState } from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addAgreementBetweenNewTenants,
  agreementService,
  detectionTransport,
  postgresDB,
  prevention,
} from "../integrationUtils.js";

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM agreement.events"
  );
  return Number(count);
};

const detectEmailIn = (fieldId: string): void => {
  detectionTransport.mockResolvedValueOnce({
    results: [{ fieldId, detectedCategories: ["EMAIL_ADDRESS"] }],
  });
};

const consumerNotes = "Access needed for the yearly reporting";
const rejectionReason = "The consumer does not meet the requirements";

describe("agreement personal data prevention", () => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
  });

  describe("submitAgreement", () => {
    it("checks the consumer notes before persisting", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft
      );
      const before = await eventCount();

      await agreementService.submitAgreement(
        agreement.id,
        { consumerNotes },
        getMockContext({ authData: getMockAuthData(consumer.id) })
      );

      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        { fields: [{ fieldId: "consumerNotes", text: consumerNotes }] },
        expect.anything()
      );
      expect(await eventCount()).toBeGreaterThan(before);
    });

    it("writes no events when personal data is detected", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft
      );
      detectEmailIn("consumerNotes");
      const before = await eventCount();

      await expect(
        agreementService.submitAgreement(
          agreement.id,
          { consumerNotes },
          getMockContext({ authData: getMockAuthData(consumer.id) })
        )
      ).rejects.toMatchObject({ code: "personalDataRejected" });

      expect(await eventCount()).toBe(before);
    });

    it("does not check omitted consumer notes", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft
      );

      await agreementService.submitAgreement(
        agreement.id,
        {},
        getMockContext({ authData: getMockAuthData(consumer.id) })
      );

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });

    it("does not check consumer notes already stored in the draft", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft,
        { consumerNotes }
      );
      const before = await eventCount();

      await agreementService.submitAgreement(
        agreement.id,
        { consumerNotes },
        getMockContext({ authData: getMockAuthData(consumer.id) })
      );

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
      expect(await eventCount()).toBeGreaterThan(before);
    });

    it("does not check the consumer notes when certified attributes are missing", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft,
        { certifiedAttributes: [[getMockEServiceAttribute()]] }
      );

      await expect(
        agreementService.submitAgreement(
          agreement.id,
          { consumerNotes },
          getMockContext({ authData: getMockAuthData(consumer.id) })
        )
      ).rejects.toMatchObject({ code: "agreementSubmissionFailed" });

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });
  });

  describe("updateAgreement", () => {
    it("checks the consumer notes before persisting", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft
      );
      const before = await eventCount();

      await agreementService.updateAgreement(
        agreement.id,
        { consumerNotes },
        getMockContext({ authData: getMockAuthData(consumer.id) })
      );

      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        { fields: [{ fieldId: "consumerNotes", text: consumerNotes }] },
        expect.anything()
      );
      expect(await eventCount()).toBeGreaterThan(before);
    });

    it("writes no events when personal data is detected", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft
      );
      detectEmailIn("consumerNotes");
      const before = await eventCount();

      await expect(
        agreementService.updateAgreement(
          agreement.id,
          { consumerNotes },
          getMockContext({ authData: getMockAuthData(consumer.id) })
        )
      ).rejects.toMatchObject({ code: "personalDataRejected" });

      expect(await eventCount()).toBe(before);
    });

    it("does not check consumer notes already stored in the draft", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.draft,
        { consumerNotes }
      );
      const before = await eventCount();

      await agreementService.updateAgreement(
        agreement.id,
        { consumerNotes },
        getMockContext({ authData: getMockAuthData(consumer.id) })
      );

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
      expect(await eventCount()).toBeGreaterThan(before);
    });

    it("does not check the consumer notes of an agreement that cannot be updated", async () => {
      const { agreement, consumer } = await addAgreementBetweenNewTenants(
        agreementState.pending
      );

      await expect(
        agreementService.updateAgreement(
          agreement.id,
          { consumerNotes },
          getMockContext({ authData: getMockAuthData(consumer.id) })
        )
      ).rejects.toMatchObject({ code: "agreementNotInExpectedState" });

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });
  });

  describe("rejectAgreement", () => {
    it("checks the rejection reason before persisting", async () => {
      const { agreement, producer } = await addAgreementBetweenNewTenants(
        agreementState.pending
      );
      const before = await eventCount();

      await agreementService.rejectAgreement(
        agreement.id,
        rejectionReason,
        getMockContext({ authData: getMockAuthData(producer.id) })
      );

      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        { fields: [{ fieldId: "reason", text: rejectionReason }] },
        expect.anything()
      );
      expect(await eventCount()).toBeGreaterThan(before);
    });

    it("writes no events when personal data is detected", async () => {
      const { agreement, producer } = await addAgreementBetweenNewTenants(
        agreementState.pending
      );
      detectEmailIn("reason");
      const before = await eventCount();

      await expect(
        agreementService.rejectAgreement(
          agreement.id,
          rejectionReason,
          getMockContext({ authData: getMockAuthData(producer.id) })
        )
      ).rejects.toMatchObject({ code: "personalDataRejected" });

      expect(await eventCount()).toBe(before);
    });

    it("does not check the rejection reason of an agreement that cannot be rejected", async () => {
      const { agreement, producer } = await addAgreementBetweenNewTenants(
        agreementState.draft
      );

      await expect(
        agreementService.rejectAgreement(
          agreement.id,
          rejectionReason,
          getMockContext({ authData: getMockAuthData(producer.id) })
        )
      ).rejects.toMatchObject({ code: "agreementNotInExpectedState" });

      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });
  });
});
