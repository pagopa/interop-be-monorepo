import { Logger } from "pagopa-interop-commons";
import {
  AgreementEventEnvelope,
  AgreementEventEnvelopeV2,
  fromAgreementV2,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { toAgreementM2MEventSQL } from "../models/agreementM2MEventAdapterSQL.js";
import { createAgreementM2MEvent } from "../services/event-builders/agreementM2MEventBuilder.js";
import { M2MEventWriterServiceSQL } from "../services/m2mEventWriterServiceSQL.js";
import { ReadModelServiceSQL } from "../services/readModelServiceSQL.js";
import { assertAgreementExistsInEvent } from "../services/validators.js";

export async function handleAgreementEvent(
  agreementEvent: AgreementEventEnvelope,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL,
  readModelService: ReadModelServiceSQL
): Promise<void> {
  await match(agreementEvent)
    .with({ event_version: 1 }, () => Promise.resolve())
    .with({ event_version: 2 }, (msg) =>
      handleAgreementEventV2(
        msg,
        eventTimestamp,
        logger,
        m2mEventWriterService,
        readModelService
      )
    )
    .exhaustive();
}

async function handleAgreementEventV2(
  decodedMessage: AgreementEventEnvelopeV2,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL,
  readModelService: ReadModelServiceSQL
): Promise<void> {
  assertAgreementExistsInEvent(decodedMessage);
  const agreement = fromAgreementV2(decodedMessage.data.agreement);

  return match(decodedMessage)
    .with(
      {
        type: P.union(
          "AgreementSuspendedByConsumer",
          "AgreementUnsuspendedByConsumer",
          "AgreementSuspendedByProducer",
          "AgreementUnsuspendedByProducer",
          "AgreementSuspendedByPlatform",
          "AgreementUnsuspendedByPlatform",
          "AgreementArchivedByConsumer",
          "AgreementSubmitted",
          "AgreementUpgraded",
          "AgreementActivated",
          "AgreementRejected",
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
          "AgreementSignedContractGenerated"
        ),
      },
      async (event) => {
        logger.info(
          `Creating Agreement M2M Event - type ${event.type}, agreementId ${agreement.id}`
        );
        const m2mEvent = await createAgreementM2MEvent(
          agreement,
          event.version,
          event.type,
          eventTimestamp,
          await readModelService.getActiveDelegationsForAgreementOrPurpose(
            agreement
          )
        );

        await m2mEventWriterService.insertAgreementM2MEvent(
          toAgreementM2MEventSQL(m2mEvent)
        );
      }
    )
    .with(
      {
        /**
         * We avoid exposing the unsigned document generation.
         * The user will only be able to see only the signed one.
         */
        type: P.union(
          "AgreementContractGenerated",
          "MaintenanceAgreementRemediated"
        ),
      },
      () => Promise.resolve(void 0)
    )
    .exhaustive();
}
