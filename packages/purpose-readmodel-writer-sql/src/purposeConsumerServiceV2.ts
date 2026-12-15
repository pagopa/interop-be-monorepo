import {
  PurposeEventEnvelopeV2,
  fromPurposeV2,
  missingKafkaMessageDataError,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import { PurposeWriterService } from "./purposeWriterService.js";

export async function handleMessageV2(
  message: PurposeEventEnvelopeV2,
  purposeWriterService: PurposeWriterService
): Promise<void> {
  const purposeV2 = message.data.purpose;
  if (!purposeV2) {
    throw missingKafkaMessageDataError("purpose", message.type);
  }
  const purpose = fromPurposeV2(purposeV2);

  await match(message)
    .with(
      { type: "DraftPurposeDeleted" },
      { type: "WaitingForApprovalPurposeDeleted" },
      { type: "PurposeDeletedByRevokedDelegation" },
      async (message) => {
        await purposeWriterService.deletePurposeById(
          unsafeBrandId(message.stream_id),
          message.version
        );
      }
    )
    .with(
      { type: "PurposeAdded" },
      { type: "DraftPurposeUpdated" },
      { type: "PurposeTitleUpdated" },
      { type: "PurposeDescriptionUpdated" },
      { type: "NewPurposeVersionActivated" },
      { type: "NewPurposeVersionWaitingForApproval" },
      { type: "PurposeActivated" },
      { type: "PurposeArchived" },
      { type: "PurposeVersionOverQuotaUnsuspended" },
      { type: "PurposeVersionRejected" },
      { type: "PurposeVersionSuspendedByConsumer" },
      { type: "PurposeVersionSuspendedByProducer" },
      { type: "PurposeVersionUnsuspendedByConsumer" },
      { type: "PurposeVersionUnsuspendedByProducer" },
      { type: "PurposeWaitingForApproval" },
      { type: "WaitingForApprovalPurposeVersionDeleted" },
      { type: "PurposeVersionActivated" },
      { type: "PurposeCloned" },
      { type: "PurposeVersionArchivedByRevokedDelegation" },
      { type: "RiskAnalysisDocumentGenerated" },
      { type: "RiskAnalysisSignedDocumentGenerated" },
      { type: "MaintenancePurposeRiskAnalysisSetTenantKind" },
      { type: "PurposeRiskAnalysisWorkflowCreated" },
      { type: "PurposeRiskAnalysisAssigned" },
      { type: "PurposeRiskAnalysisSelfAssigned" },
      { type: "PurposeRiskAnalysisSubmitted" },
      { type: "PurposeRiskAnalysisSigned" },
      { type: "PurposeRiskAnalysisRejected" },
      { type: "PurposeRiskAnalysisFormEdited" },
      { type: "MaintenancePurposeRiskAnalysisFixReviewerWorkflow" },
      async (message) => {
        await purposeWriterService.upsertPurpose(purpose, message.version);
      }
    )
    .with({ type: "MaintenancePurposeRemediated" }, async (message) => {
      if (message.data.deleted) {
        return;
      }
      await purposeWriterService.upsertPurpose(purpose, message.version);
    })
    .exhaustive();
}
