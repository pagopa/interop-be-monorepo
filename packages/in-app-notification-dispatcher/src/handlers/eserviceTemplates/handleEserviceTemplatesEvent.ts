import { Logger } from "pagopa-interop-commons";
import {
  EServiceTemplateEventEnvelopeV2,
  NewNotification,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import { ReadModelServiceSQL } from "../../services/readModelServiceSQL.js";
import { handleEserviceTemplateStatusChangedToInstantiator } from "./handleEserviceTemplateStatusChangedToInstantiator.js";
import { handleNewEserviceTemplateVersionToInstantiator } from "./handleNewEserviceTemplateVersionToInstantiator.js";
import { handleTemplateActivatedToProducer } from "./handleTemplateActivatedToProducer.js";
import { handleTemplateStatusChangedToProducer } from "./handleTemplateStatusChangedToProducer.js";

export async function handleEServiceTemplateEvent(
  decodedMessage: EServiceTemplateEventEnvelopeV2,
  logger: Logger,
  readModelService: ReadModelServiceSQL
): Promise<NewNotification[]> {
  return match(decodedMessage)
    .with(
      {
        type: "EServiceTemplateVersionSuspended",
      },
      async ({ data: { eserviceTemplate, eserviceTemplateVersionId } }) => [
        // Producer == creator of the template
        ...(await handleTemplateStatusChangedToProducer(
          eserviceTemplate,
          eserviceTemplateVersionId,
          logger,
          readModelService
        )),
        // Instantiators == tenants that have instantiated an e-service from the template
        ...(await handleEserviceTemplateStatusChangedToInstantiator(
          eserviceTemplate,
          eserviceTemplateVersionId,
          logger,
          readModelService
        )),
      ]
    )
    .with(
      {
        type: "EServiceTemplateVersionPublished",
      },
      ({ data: { eserviceTemplate, eserviceTemplateVersionId } }) =>
        handleNewEserviceTemplateVersionToInstantiator(
          eserviceTemplate,
          eserviceTemplateVersionId,
          logger,
          readModelService
        )
    )
    .with(
      {
        type: "EServiceTemplateVersionActivated",
      },
      // Producer == creator of the template
      ({ data: { eserviceTemplate, eserviceTemplateVersionId } }) =>
        handleTemplateActivatedToProducer(
          eserviceTemplate,
          eserviceTemplateVersionId,
          logger,
          readModelService
        )
    )
    .with(
      {
        type: P.union(
          "EServiceTemplateAdded",
          /**
           * The instantiators are notified of the rename on the eservice event
           * `EServiceNameUpdatedByTemplateUpdate`, which carries the actual old
           * and new names of each instance.
           */
          "EServiceTemplateNameUpdated",
          "EServiceTemplateRiskAnalysisAdded",
          "EServiceTemplateRiskAnalysisDeleted",
          "EServiceTemplateRiskAnalysisUpdated",
          "MaintenanceEServiceTemplateRiskAnalysisSetTenantKind",
          "EServiceTemplateDraftVersionUpdated",
          "EServiceTemplateDraftUpdated",
          "EServiceTemplateDraftVersionDeleted",
          "EServiceTemplateDeleted",
          "EServiceTemplateVersionInterfaceAdded",
          "EServiceTemplateVersionDocumentAdded",
          "EServiceTemplateVersionInterfaceDeleted",
          "EServiceTemplateVersionDocumentDeleted",
          "EServiceTemplateVersionDocumentUpdated",
          "EServiceTemplateIntendedTargetUpdated",
          "EServiceTemplateDescriptionUpdated",
          "EServiceTemplateVersionQuotasUpdated",
          "EServiceTemplateVersionAdded",
          "EServiceTemplateVersionAttributesUpdated",
          "EServiceTemplatePersonalDataFlagUpdatedAfterPublication",
          "EServiceTemplateVersionAsyncExchangeCallbackInterfaceAdded",
          "EServiceTemplateVersionAsyncExchangeCallbackInterfaceDeleted"
        ),
      },
      () => {
        logger.info(
          `Skipping in-app notification for event ${decodedMessage.type}`
        );
        return [];
      }
    )
    .exhaustive();
}
