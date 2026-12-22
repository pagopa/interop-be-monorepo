/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable functional/immutable-data */
/* eslint-disable sonarjs/cognitive-complexity */
import { EserviceTemplateItemsSchema } from "pagopa-interop-kpi-models";
import {
  EServiceTemplateEventEnvelope,
  fromEServiceTemplateV2,
  genericInternalError,
} from "pagopa-interop-models";
import { splitEServiceTemplateIntoObjectsSQL } from "pagopa-interop-readmodel";
import { match, P } from "ts-pattern";
import { z } from "zod";

import { DBContext } from "../../db/db.js";
import { EserviceTemplateDeletingSchema } from "../../model/eserviceTemplate/eserviceTemplate.js";
import { eserviceTemplateServiceBuilder } from "../../service/eserviceTemplateService.js";
import { markItemsAsDeleted } from "../../utils/remediationHelper.js";
import { distinctByKeys } from "../../utils/sqlQueryHelper.js";

export async function handleEserviceTemplateMessageV2(
  messages: EServiceTemplateEventEnvelope[],
  dbContext: DBContext
): Promise<void> {
  const templateService = eserviceTemplateServiceBuilder(dbContext);

  const upsertEserviceTemplateBatch: EserviceTemplateItemsSchema[] = [];
  const deleteEserviceTemplateBatch: EserviceTemplateDeletingSchema[] = [];

  for (const message of messages) {
    match(message)
      .with(
        {
          type: P.union(
            "EServiceTemplateAdded",
            "EServiceTemplateVersionAdded",
            "EServiceTemplateIntendedTargetUpdated",
            "EServiceTemplateDescriptionUpdated",
            "EServiceTemplateDraftUpdated",
            "EServiceTemplateDraftVersionUpdated",
            "EServiceTemplateNameUpdated",
            "EServiceTemplateVersionPublished",
            "EServiceTemplateVersionSuspended",
            "EServiceTemplateVersionQuotasUpdated",
            "EServiceTemplateVersionAttributesUpdated",
            "EServiceTemplateVersionDocumentAdded",
            "EServiceTemplateVersionDocumentUpdated",
            "EServiceTemplateVersionInterfaceAdded",
            "EServiceTemplateVersionAsyncExchangeCallbackInterfaceAdded",
            "EServiceTemplateVersionAsyncExchangeCallbackInterfaceDeleted",
            "EServiceTemplateRiskAnalysisAdded",
            "EServiceTemplateRiskAnalysisUpdated",
            "MaintenanceEServiceTemplateRiskAnalysisSetTenantKind",
            "EServiceTemplateVersionActivated",
            "EServiceTemplateDraftVersionDeleted",
            "EServiceTemplateVersionInterfaceDeleted",
            "EServiceTemplateVersionDocumentDeleted",
            "EServiceTemplateRiskAnalysisDeleted",
            "EServiceTemplatePersonalDataFlagUpdatedAfterPublication",
            "MaintenanceEServiceTemplateRemediated"
          ),
        },
        (msg) => {
          if (!msg.data.eserviceTemplate) {
            throw genericInternalError(
              "eserviceTemplate can't be missing in the event message"
            );
          }
          const splitResult = splitEServiceTemplateIntoObjectsSQL(
            fromEServiceTemplateV2(msg.data.eserviceTemplate),
            msg.version
          );

          upsertEserviceTemplateBatch.push(
            markItemsAsDeleted(
              EserviceTemplateItemsSchema.parse({
                eserviceTemplateSQL: splitResult.eserviceTemplateSQL,
                versionsSQL: splitResult.versionsSQL,
                interfacesSQL: splitResult.interfacesSQL,
                documentsSQL: splitResult.documentsSQL,
                attributesSQL: splitResult.attributesSQL,
                riskAnalysesSQL: splitResult.riskAnalysesSQL,
                riskAnalysisAnswersSQL: splitResult.riskAnalysisAnswersSQL,
                asyncExchangePropertiesSQL:
                  splitResult.asyncExchangePropertiesSQL,
              } satisfies z.input<typeof EserviceTemplateItemsSchema>),
              msg.type === "MaintenanceEServiceTemplateRemediated" &&
                msg.data.deleted
            )
          );
        }
      )
      .with({ type: "EServiceTemplateDeleted" }, (msg) => {
        if (!msg.data.eserviceTemplate) {
          throw genericInternalError(
            "eserviceTemplate can't be missing in the event message"
          );
        }
        deleteEserviceTemplateBatch.push(
          EserviceTemplateDeletingSchema.parse({
            id: msg.data.eserviceTemplate.id,
            deleted: true,
          } satisfies z.input<typeof EserviceTemplateDeletingSchema>)
        );
      })
      .exhaustive();
  }

  if (upsertEserviceTemplateBatch.length > 0) {
    await templateService.upsertBatchEserviceTemplate(
      dbContext,
      upsertEserviceTemplateBatch
    );
  }

  if (deleteEserviceTemplateBatch.length > 0) {
    const distinctBatch = distinctByKeys(
      deleteEserviceTemplateBatch,
      EserviceTemplateDeletingSchema,
      ["id"]
    );
    await templateService.deleteBatchEserviceTemplate(dbContext, distinctBatch);
  }
}
