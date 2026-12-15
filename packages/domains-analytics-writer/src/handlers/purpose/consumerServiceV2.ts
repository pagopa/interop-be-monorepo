/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable functional/immutable-data */
import { PurposeItemsSchema } from "pagopa-interop-kpi-models";
import {
  PurposeEventEnvelopeV2,
  fromPurposeV2,
  genericInternalError,
} from "pagopa-interop-models";
import { splitPurposeIntoObjectsSQL } from "pagopa-interop-readmodel";
import { match, P } from "ts-pattern";
import { z } from "zod";

import { DBContext } from "../../db/db.js";
import { PurposeDeletingSchema } from "../../model/purpose/purpose.js";
import { purposeServiceBuilder } from "../../service/purposeService.js";
import { markItemsAsDeleted } from "../../utils/remediationHelper.js";
import { distinctByKeys } from "../../utils/sqlQueryHelper.js";

export async function handlePurposeMessageV2(
  messages: PurposeEventEnvelopeV2[],
  dbContext: DBContext
): Promise<void> {
  const purposeService = purposeServiceBuilder(dbContext);

  const upsertPurposeBatch: PurposeItemsSchema[] = [];
  const deletePurposeBatch: PurposeDeletingSchema[] = [];

  for (const msg of messages) {
    match(msg)
      .with(
        {
          type: P.union(
            "PurposeAdded",
            "DraftPurposeUpdated",
            "PurposeTitleUpdated",
            "PurposeDescriptionUpdated",
            "PurposeWaitingForApproval",
            "PurposeActivated",
            "PurposeArchived",
            "NewPurposeVersionActivated",
            "NewPurposeVersionWaitingForApproval",
            "PurposeVersionActivated",
            "PurposeVersionUnsuspendedByProducer",
            "PurposeVersionUnsuspendedByConsumer",
            "PurposeVersionSuspendedByProducer",
            "PurposeVersionSuspendedByConsumer",
            "PurposeVersionOverQuotaUnsuspended",
            "PurposeVersionRejected",
            "PurposeCloned",
            "PurposeVersionArchivedByRevokedDelegation",
            "WaitingForApprovalPurposeVersionDeleted",
            "RiskAnalysisDocumentGenerated",
            "RiskAnalysisSignedDocumentGenerated",
            "PurposeRiskAnalysisWorkflowCreated",
            "PurposeRiskAnalysisAssigned",
            "PurposeRiskAnalysisSelfAssigned",
            "PurposeRiskAnalysisSubmitted",
            "PurposeRiskAnalysisSigned",
            "PurposeRiskAnalysisRejected",
            "PurposeRiskAnalysisFormEdited",
            "MaintenancePurposeRiskAnalysisFixReviewerWorkflow",
            "MaintenancePurposeRemediated"
          ),
        },
        (msg) => {
          if (!msg.data.purpose) {
            throw genericInternalError(
              `Purpose can't be missing in the event message`
            );
          }
          const splitResult = splitPurposeIntoObjectsSQL(
            fromPurposeV2(msg.data.purpose),
            msg.version
          );

          upsertPurposeBatch.push(
            markItemsAsDeleted(
              PurposeItemsSchema.parse({
                purposeSQL: splitResult.purposeSQL,
                riskAnalysisFormSQL: splitResult.riskAnalysisFormSQL,
                riskAnalysisAnswersSQL: splitResult.riskAnalysisAnswersSQL,
                versionsSQL: splitResult.versionsSQL,
                versionDocumentsSQL: splitResult.versionDocumentsSQL,
                versionStampsSQL: splitResult.versionStampsSQL,
                versionSignedDocumentsSQL:
                  splitResult.versionSignedDocumentsSQL,
                reviewersSQL: splitResult.reviewersSQL,
              } satisfies z.input<typeof PurposeItemsSchema>),
              msg.type === "MaintenancePurposeRemediated" && msg.data.deleted
            )
          );
        }
      )
      .with(
        {
          type: P.union(
            "DraftPurposeDeleted",
            "WaitingForApprovalPurposeDeleted",
            "PurposeDeletedByRevokedDelegation"
          ),
        },
        (msg) => {
          if (!msg.data.purpose) {
            throw genericInternalError(
              `Purpose can't be missing in the event message`
            );
          }
          deletePurposeBatch.push(
            PurposeDeletingSchema.parse({
              id: msg.data.purpose.id,
              deleted: true,
            } satisfies z.input<typeof PurposeDeletingSchema>)
          );
        }
      );
  }

  if (upsertPurposeBatch.length > 0) {
    await purposeService.upsertBatchPurpose(dbContext, upsertPurposeBatch);
  }

  if (deletePurposeBatch.length > 0) {
    const distinctBatch = distinctByKeys(
      deletePurposeBatch,
      PurposeDeletingSchema,
      ["id"]
    );
    await purposeService.deleteBatchPurpose(dbContext, distinctBatch);
  }
}
