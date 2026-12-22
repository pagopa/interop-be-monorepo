/* eslint-disable functional/immutable-data */
import {
  FileManager,
  logger,
  SafeStorageService,
  SignatureServiceBuilder,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  EServiceEventV2,
  fromEServiceV2,
  generateId,
  missingKafkaMessageDataError,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { CatalogEventData } from "../models/eventTypes.js";
import { processAndArchiveFiles } from "../utils/fileProcessor.js";

export const handleCatalogMessageV2 = async (
  eventsWithTimestamp: Array<{
    eserviceV2: EServiceEventV2;
    timestamp: Date;
  }>,
  fileManager: FileManager,
  signatureService: SignatureServiceBuilder,
  safeStorage: SafeStorageService
): Promise<void> => {
  const correlationId = generateId<CorrelationId>();

  const loggerInstance = logger({
    serviceName: "events-signer",
    correlationId,
  });
  const allCatalogDataToStore: CatalogEventData[] = [];
  for (const { eserviceV2, timestamp } of eventsWithTimestamp) {
    match(eserviceV2)
      .with(
        {
          type: P.union(
            "EServiceDescriptorAdded",
            "EServiceDescriptorActivated",
            "EServiceDescriptorArchived",
            "EServiceDescriptorPublished",
            "EServiceDescriptorSuspended",
            "EServiceDescriptorSubmittedByDelegate",
            "EServiceDescriptorApprovedByDelegator",
            "EServiceDescriptorRejectedByDelegator",
            "EServiceDescriptorArchivingScheduled",
            "EServiceDescriptorArchivingCanceled",
            "EServiceDescriptorArchivingCompleted",
            "EServiceDescriptorArchivingRequestedByDelegate",
            "EServiceDescriptorArchivingRequestRejectedByDelegator",
            "EServiceDescriptorArchivingRequestApprovedByDelegator",
            "EServiceDescriptorArchivingRequestCanceledByDelegate",
            "EServiceDescriptorArchivingRequestCanceledByRevokedDelegation",
            "MaintenanceEServiceDescriptorUnarchived",
            "EServiceDescriptorRestoredToDraftByRevokedDelegation"
          ),
        },
        (event) => {
          if (!event.data.eservice?.id || !event.data.descriptorId) {
            throw missingKafkaMessageDataError("eserviceId", event.type);
          }
          const eservice = fromEServiceV2(event.data.eservice);
          const eventName = event.type;
          const eserviceId = eservice.id;
          const descriptorId = event.data.descriptorId;
          const state = eservice.descriptors.find(
            (descriptor) => descriptor.id === event.data.descriptorId
          )?.state;

          allCatalogDataToStore.push({
            event_name: eventName,
            id: eserviceId,
            descriptor_id: descriptorId,
            state,
            eventTimestamp: timestamp,
            correlationId,
          });
        }
      )
      .with(
        {
          type: P.union(
            "EServiceArchivingScheduled",
            "EServiceArchivingCanceled",
            "EServiceArchivingCompleted",
            "EServiceArchivingRequestedByDelegate",
            "EServiceArchivingRequestRejectedByDelegator",
            "EServiceArchivingRequestApprovedByDelegator",
            "EServiceArchivingRequestCanceledByDelegate",
            "EServiceArchivingRequestCanceledByRevokedDelegation"
          ),
        },
        (event) => {
          if (!event.data.eservice?.id) {
            throw missingKafkaMessageDataError("eserviceId", event.type);
          }
          const eservice = fromEServiceV2(event.data.eservice);
          const eserviceEntries = eservice.descriptors.map((descriptor) => ({
            event_name: event.type,
            id: eservice.id,
            descriptor_id: descriptor.id,
            state: descriptor.state,
            eventTimestamp: timestamp,
            correlationId,
          }));

          allCatalogDataToStore.push(...eserviceEntries);
        }
      )
      .with(
        {
          type: P.union(
            "EServiceAdded",
            "DraftEServiceUpdated",
            "EServiceDeleted",
            "EServiceCloned",
            "EServiceDraftDescriptorUpdated",
            "EServiceDescriptorQuotasUpdated",
            "EServiceDescriptorAgreementApprovalPolicyUpdated",
            "EServiceDraftDescriptorDeleted",
            "EServiceDescriptorInterfaceAdded",
            "EServiceDescriptorDocumentAdded",
            "EServiceDescriptorDocumentUpdated",
            "EServiceDescriptorInterfaceDeleted",
            "EServiceDescriptorDocumentDeleted",
            "EServiceDescriptorAsyncExchangeCallbackInterfaceAdded",
            "EServiceDescriptorAsyncExchangeCallbackInterfaceDeleted",
            "EServiceRiskAnalysisAdded",
            "EServiceRiskAnalysisUpdated",
            "MaintenanceEServiceRiskAnalysisSetTenantKind",
            "EServiceRiskAnalysisDeleted",
            "EServiceDescriptionUpdated",
            "EServiceDescriptorAttributesUpdated",
            "EServiceDescriptorAttributeDailyCallsPerConsumerUpdated",
            "EServiceIsConsumerDelegableEnabled",
            "EServiceIsConsumerDelegableDisabled",
            "EServiceIsClientAccessDelegableEnabled",
            "EServiceIsClientAccessDelegableDisabled",
            "EServiceNameUpdated",
            "EServiceNameUpdatedByTemplateUpdate",
            "EServiceDescriptionUpdatedByTemplateUpdate",
            "EServiceDescriptorQuotasUpdatedByTemplateUpdate",
            "EServiceDescriptorAttributesUpdatedByTemplateUpdate",
            "EServiceDescriptorDocumentAddedByTemplateUpdate",
            "EServiceDescriptorDocumentUpdatedByTemplateUpdate",
            "EServiceDescriptorDocumentDeletedByTemplateUpdate",
            "EServiceSignalHubEnabled",
            "EServiceSignalHubDisabled",
            "EServicePersonalDataFlagUpdatedAfterPublication",
            "EServicePersonalDataFlagUpdatedByTemplateUpdate",
            "EServiceInstanceLabelUpdated",
            "MaintenanceEServicePersonalDataFlagReset"
          ),
        },
        (event) => {
          loggerInstance.info(
            `Skipping not relevant event type: ${event.type}`
          );
        }
      )
      .with({ type: "MaintenanceEServiceRemediated" }, (event) => {
        if (!event.data.eservice?.id) {
          throw missingKafkaMessageDataError("eserviceId", event.type);
        }
        allCatalogDataToStore.push({
          event_name: event.type,
          id: event.data.eservice.id,
          eventTimestamp: timestamp,
          correlationId,
        });
      })
      .exhaustive();
  }

  if (allCatalogDataToStore.length > 0) {
    await processAndArchiveFiles<CatalogEventData>(
      allCatalogDataToStore,
      loggerInstance,
      fileManager,
      signatureService,
      safeStorage,
      correlationId
    );
  } else {
    loggerInstance.info("No managed catalog events to store.");
  }
};
