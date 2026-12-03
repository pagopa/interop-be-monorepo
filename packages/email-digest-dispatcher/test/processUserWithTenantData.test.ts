import { logger, Logger, userRole } from "pagopa-interop-commons";
import { CorrelationId, generateId, UserId } from "pagopa-interop-models";
import { expect, Mock, test, vi } from "vitest";

import { TenantDigestData } from "../src/services/digestDataService.js";
import { DigestTrackingService } from "../src/services/digestTrackingService.js";
import { EmailProducerService } from "../src/services/emailProducerService.js";
import { DigestUser } from "../src/services/readModelService.js";
import { processUserWithTenantData } from "../src/utils/processUserWithTenantData.js";
import { ProcessResult } from "../src/utils/resultsCollector.js";
import { getMockPartialDigestData } from "./mockUtils.js";

test("should retry the digest when the previous Kafka publish failed", async () => {
  const tenantData: TenantDigestData = getMockPartialDigestData();
  const user: DigestUser = {
    userId: generateId<UserId>(),
    tenantId: tenantData.tenantId,
    userRoles: [userRole.ADMIN_ROLE],
  };
  const correlationId: CorrelationId = generateId<CorrelationId>();
  const log: Logger = logger({
    serviceName: "email-notification-digest-test",
    correlationId,
  });
  const recordDigestSent: Mock<DigestTrackingService["recordDigestSent"]> = vi
    .fn<DigestTrackingService["recordDigestSent"]>()
    .mockResolvedValue(undefined);
  const trackingService: DigestTrackingService = {
    recordDigestSent,
    hasReceivedDigestRecently: (userId, tenantId) =>
      Promise.resolve(
        recordDigestSent.mock.calls.some(
          ([recordedUserId, recordedTenantId]) =>
            recordedUserId === userId && recordedTenantId === tenantId
        )
      ),
  };
  const sendDigestEmail: Mock<EmailProducerService["sendDigestEmail"]> = vi
    .fn<EmailProducerService["sendDigestEmail"]>()
    .mockResolvedValue(undefined)
    .mockRejectedValueOnce(new Error("Kafka publish failed"));
  const emailProducerService: EmailProducerService = {
    sendDigestEmail,
    disconnect: vi.fn().mockResolvedValue(undefined),
  };
  const processDigest = (): Promise<ProcessResult> =>
    processUserWithTenantData(
      user,
      tenantData,
      "<p>Digest</p>",
      log,
      trackingService,
      emailProducerService,
      correlationId,
      1
    );

  await expect(processDigest()).resolves.toBe("error");
  expect(sendDigestEmail).toHaveBeenCalledTimes(1);

  await expect(processDigest()).resolves.toBe("processed");
  expect(sendDigestEmail).toHaveBeenCalledTimes(2);
});
