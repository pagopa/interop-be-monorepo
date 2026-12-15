/* eslint-disable functional/immutable-data */
/* eslint-disable sonarjs/cognitive-complexity */

import {
  FileManager,
  logger,
  SafeStorageService,
  SignatureServiceBuilder,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  fromPurposeTemplateStateV2,
  generateId,
  missingKafkaMessageDataError,
  PurposeTemplateEventV2,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { PurposeTemplateEventData } from "../models/eventTypes.js";
import { processAndArchiveFiles } from "../utils/fileProcessor.js";

export const handlePurposeTemplateMessageV2 = async (
  eventsWithTimestamp: Array<{
    purposeTemplateV2: PurposeTemplateEventV2;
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
  const allPurposeTemplateDataToStore: PurposeTemplateEventData[] = [];

  for (const { purposeTemplateV2, timestamp } of eventsWithTimestamp) {
    match(purposeTemplateV2)
      .with(
        {
          type: P.union(
            "PurposeTemplateAdded",
            "PurposeTemplateArchived",
            "PurposeTemplatePublished"
          ),
        },
        (event) => {
          if (!event.data.purposeTemplate?.id) {
            throw missingKafkaMessageDataError("id", event.type);
          }
          const eventName = event.type;
          const state = fromPurposeTemplateStateV2(
            event.data.purposeTemplate.state
          );

          allPurposeTemplateDataToStore.push({
            event_name: eventName,
            id: event.data.purposeTemplate.id,
            state,
            eventTimestamp: timestamp,
            correlationId,
          });
        }
      )

      .with(
        {
          type: P.union(
            "PurposeTemplateAnnotationDocumentAdded",
            "PurposeTemplateAnnotationDocumentDeleted",
            "PurposeTemplateAnnotationDocumentUpdated",
            "PurposeTemplateDraftDeleted",
            "PurposeTemplateDraftUpdated",
            "PurposeTemplatePurposeTitleUpdated",
            "PurposeTemplatePurposeDescriptionUpdated",
            "PurposeTemplateTargetDescriptionUpdated",
            "PurposeTemplateEServiceLinked",
            "PurposeTemplateEServiceTemplateLinked",
            "PurposeTemplateEServiceTemplateUnlinked",
            "PurposeTemplateEServiceUnlinked",
            "PurposeTemplateSuspended",
            "PurposeTemplateUnsuspended",
            "RiskAnalysisTemplateDocumentGenerated",
            "RiskAnalysisTemplateSignedDocumentGenerated"
          ),
        },
        (event) => {
          loggerInstance.info(
            `Skipping not relevant event type: ${event.type}`
          );
        }
      )
      .with({ type: "MaintenancePurposeTemplateRemediated" }, (event) => {
        if (!event.data.purposeTemplate?.id) {
          throw missingKafkaMessageDataError("purposeTemplateId", event.type);
        }
        allPurposeTemplateDataToStore.push({
          event_name: event.type,
          id: event.data.purposeTemplate.id,
          eventTimestamp: timestamp,
          correlationId,
        });
      })
      .exhaustive();
  }

  if (allPurposeTemplateDataToStore.length > 0) {
    await processAndArchiveFiles<PurposeTemplateEventData>(
      allPurposeTemplateDataToStore,
      loggerInstance,
      fileManager,
      signatureService,
      safeStorage,
      correlationId
    );
  } else {
    loggerInstance.info("No managed purpose events to store.");
  }
};
