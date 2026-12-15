import { Logger } from "pagopa-interop-commons";
import {
  EServiceEventEnvelope,
  EServiceEventEnvelopeV2,
  fromEServiceV2,
  unsafeBrandId,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import { toEServiceM2MEventSQL } from "../models/eserviceM2MEventAdapterSQL.js";
import {
  createEServiceDescriptorM2MEvent,
  createEServiceM2MEvent,
} from "../services/event-builders/eserviceM2MEventBuilder.js";
import { M2MEventWriterServiceSQL } from "../services/m2mEventWriterServiceSQL.js";
import { ReadModelServiceSQL } from "../services/readModelServiceSQL.js";
import { assertEServiceExistsInEvent } from "../services/validators.js";

export async function handleEServiceEvent(
  eserviceEvent: EServiceEventEnvelope,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL,
  readModelService: ReadModelServiceSQL
): Promise<void> {
  await match(eserviceEvent)
    .with({ event_version: 1 }, () => Promise.resolve())
    .with({ event_version: 2 }, (msg) =>
      handleEServiceEventV2(
        msg,
        eventTimestamp,
        logger,
        m2mEventWriterService,
        readModelService
      )
    )
    .exhaustive();
}

async function handleEServiceEventV2(
  decodedMessage: EServiceEventEnvelopeV2,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL,
  readModelService: ReadModelServiceSQL
): Promise<void> {
  assertEServiceExistsInEvent(decodedMessage);
  const eservice = fromEServiceV2(decodedMessage.data.eservice);

  return (
    match(decodedMessage)
      /**
       * Handling events related to the main E-Service resource (no descriptorId).
       */
      .with(
        {
          type: P.union(
            "EServiceAdded",
            "DraftEServiceUpdated",
            "EServiceCloned",
            "EServiceDeleted",
            "EServiceNameUpdated",
            "EServiceDescriptionUpdated",
            "EServiceIsConsumerDelegableEnabled",
            "EServiceIsConsumerDelegableDisabled",
            "EServiceIsClientAccessDelegableEnabled",
            "EServiceIsClientAccessDelegableDisabled",
            "EServiceNameUpdatedByTemplateUpdate",
            "EServiceDescriptionUpdatedByTemplateUpdate",
            "EServiceSignalHubEnabled",
            "EServiceSignalHubDisabled",
            "EServiceRiskAnalysisAdded",
            "EServiceRiskAnalysisUpdated",
            "EServiceRiskAnalysisDeleted",
            "EServicePersonalDataFlagUpdatedAfterPublication",
            "EServicePersonalDataFlagUpdatedByTemplateUpdate",
            "EServiceInstanceLabelUpdated",
            "EServiceArchivingScheduled",
            "EServiceArchivingCanceled",
            "EServiceArchivingCompleted",
            "EServiceArchivingRequestedByDelegate",
            "EServiceArchivingRequestRejectedByDelegator",
            "EServiceArchivingRequestApprovedByDelegator",
            "EServiceArchivingRequestCanceledByDelegate",
            "EServiceArchivingRequestCanceledByRevokedDelegation",
            "MaintenanceEServicePersonalDataFlagReset"
          ),
        },
        async (event) => {
          logger.info(
            `Creating E-Service M2M Event - type ${event.type}, eserviceId ${eservice.id}`
          );
          const m2mEvent = await createEServiceM2MEvent(
            eservice,
            event.version,
            event.type,
            eventTimestamp,
            await readModelService.getActiveProducerDelegationForEService(
              eservice
            )
          );

          await m2mEventWriterService.insertEServiceM2MEvent(
            toEServiceM2MEventSQL(m2mEvent)
          );
        }
      )
      /**
       * Handling events related to the E-Service Descriptors (with descriptorId).
       */
      .with(
        {
          type: P.union(
            "EServiceDescriptorPublished",
            "EServiceDescriptorActivated",
            "EServiceDescriptorApprovedByDelegator",
            "EServiceDescriptorSuspended",
            "EServiceDescriptorArchived",
            "EServiceDescriptorQuotasUpdated",
            "EServiceDescriptorAgreementApprovalPolicyUpdated",
            "EServiceDescriptorAdded",
            "EServiceDraftDescriptorDeleted",
            "EServiceDraftDescriptorUpdated",
            "EServiceDescriptorAttributesUpdated",
            "EServiceDescriptorAttributeDailyCallsPerConsumerUpdated",
            "EServiceDescriptorSubmittedByDelegate",
            "EServiceDescriptorRejectedByDelegator",
            "EServiceDescriptorAttributesUpdatedByTemplateUpdate",
            "EServiceDescriptorQuotasUpdatedByTemplateUpdate",
            "EServiceDescriptorDocumentAdded",
            "EServiceDescriptorDocumentUpdated",
            "EServiceDescriptorDocumentDeleted",
            "EServiceDescriptorDocumentAddedByTemplateUpdate",
            "EServiceDescriptorDocumentDeletedByTemplateUpdate",
            "EServiceDescriptorDocumentUpdatedByTemplateUpdate",
            "EServiceDescriptorInterfaceAdded",
            "EServiceDescriptorInterfaceDeleted",
            "EServiceDescriptorArchivingScheduled",
            "EServiceDescriptorArchivingCanceled",
            "EServiceDescriptorArchivingCompleted",
            "EServiceDescriptorArchivingRequestedByDelegate",
            "EServiceDescriptorArchivingRequestRejectedByDelegator",
            "EServiceDescriptorArchivingRequestApprovedByDelegator",
            "EServiceDescriptorArchivingRequestCanceledByDelegate",
            "EServiceDescriptorArchivingRequestCanceledByRevokedDelegation",
            "EServiceDescriptorAsyncExchangeCallbackInterfaceAdded",
            "EServiceDescriptorAsyncExchangeCallbackInterfaceDeleted",
            "MaintenanceEServiceDescriptorUnarchived",
            "EServiceDescriptorRestoredToDraftByRevokedDelegation"
          ),
        },
        async (event) => {
          logger.info(
            `Creating EService M2M Event - type ${event.type}, eserviceId ${eservice.id}, descriptorId ${event.data.descriptorId}`
          );
          const m2mEvent = await createEServiceDescriptorM2MEvent(
            eservice,
            unsafeBrandId(event.data.descriptorId),
            event.version,
            event.type,
            eventTimestamp,
            await readModelService.getActiveProducerDelegationForEService(
              eservice
            )
          );

          await m2mEventWriterService.insertEServiceM2MEvent(
            toEServiceM2MEventSQL(m2mEvent)
          );
        }
      )
      .with(
        { type: "MaintenanceEServiceRiskAnalysisSetTenantKind" },
        { type: "MaintenanceEServiceRemediated" },
        () => {
          logger.info(
            `Skipping M2M event creation for ${decodedMessage.type} message`
          );
        }
      )
      .exhaustive()
  );
}
