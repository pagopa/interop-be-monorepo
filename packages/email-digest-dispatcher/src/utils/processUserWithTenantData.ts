import { Logger } from "pagopa-interop-commons";
import { CorrelationId } from "pagopa-interop-models";

import {
  ReviewerDigestData,
  TenantDigestData,
} from "../services/digestDataService.js";
import { DigestTrackingService } from "../services/digestTrackingService.js";
import {
  createDigestEmailPayload,
  EmailProducerService,
} from "../services/emailProducerService.js";
import { DigestUser } from "../services/readModelService.js";
import { ProcessResult } from "./resultsCollector.js";

export const processUserWithTenantData = async (
  user: DigestUser,
  tenantData: TenantDigestData | ReviewerDigestData,
  emailBody: string,
  log: Logger,
  trackingService: DigestTrackingService,
  emailProducerService: EmailProducerService,
  correlationId: CorrelationId,
  digestFrequencyHours: number
  // eslint-disable-next-line max-params
): Promise<ProcessResult> => {
  try {
    log.info(
      `Processing digest for user ${user.userId} of tenant ${user.tenantId}`
    );

    const hasReceivedRecently = await trackingService.hasReceivedDigestRecently(
      user.userId,
      user.tenantId,
      digestFrequencyHours
    );

    if (hasReceivedRecently) {
      log.info(
        `User ${user.userId} already received digest in last ${digestFrequencyHours} hours, skipping`
      );
      return "skipped";
    }

    const payload = createDigestEmailPayload(
      user.userId,
      tenantData.tenantId,
      emailBody,
      correlationId
    );

    await emailProducerService.sendDigestEmail(payload, log);
    await trackingService.recordDigestSent(user.userId, user.tenantId);

    log.info(`Successfully processed digest for user ${user.userId}`);
    return "processed";
  } catch (userError) {
    log.error(
      `Error processing digest for user ${user.userId} of tenant ${user.tenantId}: ${userError}`
    );
    return "error";
  }
};
