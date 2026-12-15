import {
  AgreementEvent,
  EmailNotificationMessagePayload,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import { HandlerParams } from "../../models/handlerParams.js";
import { handleAgreementActivatedToConsumer } from "./handleAgreementActivatedToConsumer.js";
import { handleAgreementActivatedToProducer } from "./handleAgreementActivatedToProducer.js";
import { handleAgreementArchivedByConsumer } from "./handleAgreementArchivedByConsumer.js";
import { handleAgreementRejected } from "./handleAgreementRejected.js";
import { handleAgreementSubmitted } from "./handleAgreementSubmitted.js";
import { handleAgreementSuspendedByConsumer } from "./handleAgreementSuspendedByConsumer.js";
import { handleAgreementSuspendedByPlatformToConsumer } from "./handleAgreementSuspendedByPlatformToConsumer.js";
import { handleAgreementSuspendedByPlatformToProducer } from "./handleAgreementSuspendedByPlatformToProducer.js";
import { handleAgreementSuspendedByProducer } from "./handleAgreementSuspendedByProducer.js";
import { handleAgreementUnsuspendedByConsumer } from "./handleAgreementUnsuspendedByConsumer.js";
import { handleAgreementUnsuspendedByPlatformToConsumer } from "./handleAgreementUnsuspendedByPlatformToConsumer.js";
import { handleAgreementUnsuspendedByPlatformToProducer } from "./handleAgreementUnsuspendedByPlatformToProducer.js";
import { handleAgreementUnsuspendedByProducer } from "./handleAgreementUnsuspendedByProducer.js";
import { handleAgreementUpgraded } from "./handleAgreementUpgraded.js";

export async function handleAgreementEvent(
  params: HandlerParams<typeof AgreementEvent>
): Promise<EmailNotificationMessagePayload[]> {
  const {
    decodedMessage,
    logger,
    readModelService,
    templateService,
    correlationId,
  } = params;
  return match(params.decodedMessage)
    .with({ event_version: 1 }, () => {
      logger.info(`Skipping V1 event ${decodedMessage.type} message`);
      return [];
    })
    .with({ type: "AgreementActivated" }, async ({ data: { agreement } }) => [
      ...(await handleAgreementActivatedToProducer({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })),
      ...(await handleAgreementActivatedToConsumer({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })),
    ])
    .with({ type: "AgreementRejected" }, ({ data: { agreement } }) =>
      handleAgreementRejected({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with({ type: "AgreementSubmitted" }, ({ data: { agreement } }) =>
      handleAgreementSubmitted({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with({ type: "AgreementUpgraded" }, ({ data: { agreement } }) =>
      handleAgreementUpgraded({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with({ type: "AgreementSuspendedByConsumer" }, ({ data: { agreement } }) =>
      handleAgreementSuspendedByConsumer({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with({ type: "AgreementSuspendedByProducer" }, ({ data: { agreement } }) =>
      handleAgreementSuspendedByProducer({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with(
      { type: "AgreementSuspendedByPlatform" },
      async ({ data: { agreement } }) => [
        ...(await handleAgreementSuspendedByPlatformToConsumer({
          agreementV2Msg: agreement,
          logger,
          readModelService,
          templateService,
          correlationId,
        })),
        ...(await handleAgreementSuspendedByPlatformToProducer({
          agreementV2Msg: agreement,
          logger,
          readModelService,
          templateService,
          correlationId,
        })),
      ]
    )
    .with(
      { type: "AgreementUnsuspendedByConsumer" },
      ({ data: { agreement } }) =>
        handleAgreementUnsuspendedByConsumer({
          agreementV2Msg: agreement,
          logger,
          readModelService,
          templateService,
          correlationId,
        })
    )
    .with(
      { type: "AgreementUnsuspendedByProducer" },
      ({ data: { agreement } }) =>
        handleAgreementUnsuspendedByProducer({
          agreementV2Msg: agreement,
          logger,
          readModelService,
          templateService,
          correlationId,
        })
    )
    .with({ type: "AgreementArchivedByConsumer" }, ({ data: { agreement } }) =>
      handleAgreementArchivedByConsumer({
        agreementV2Msg: agreement,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with(
      { type: "AgreementUnsuspendedByPlatform" },
      async ({ data: { agreement } }) => [
        ...(await handleAgreementUnsuspendedByPlatformToProducer({
          agreementV2Msg: agreement,
          logger,
          readModelService,
          templateService,
          correlationId,
        })),
        ...(await handleAgreementUnsuspendedByPlatformToConsumer({
          agreementV2Msg: agreement,
          logger,
          readModelService,
          templateService,
          correlationId,
        })),
      ]
    )
    .with(
      {
        type: P.union(
          "AgreementAdded",
          "AgreementDeleted",
          "DraftAgreementUpdated",
          "AgreementArchivedByUpgrade",
          "AgreementConsumerDocumentAdded",
          "AgreementConsumerDocumentRemoved",
          "AgreementSetDraftByPlatform",
          "AgreementSetMissingCertifiedAttributesByPlatform",
          "AgreementDeletedByRevokedDelegation",
          "AgreementArchivedByRevokedDelegation",
          "AgreementContractGenerated",
          "AgreementSignedContractGenerated",
          "MaintenanceAgreementRemediated"
        ),
      },
      () => {
        logger.info(
          `Skipping email notification for event ${decodedMessage.type}`
        );
        return [];
      }
    )
    .exhaustive();
}
