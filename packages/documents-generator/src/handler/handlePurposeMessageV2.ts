import { purposeApi } from "pagopa-interop-api-clients";
import {
  getInteropHeaders,
  Logger,
  RefreshableInteropToken,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  eserviceMode,
  fromPurposeV2,
  generateId,
  missingKafkaMessageDataError,
  PurposeEventEnvelopeV2,
  Tenant,
  TenantKind,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { PagoPAInteropBeClients } from "../clients/clientProvider.js";
import { tenantKindNotFound } from "../model/errors.js";
import { PurposeDocumentEServiceInfo } from "../model/purposeModels.js";
import { getIpaCode } from "../pdf-generator/pdfGenerator.js";
import { RiskAnalysisDocumentBuilder } from "../service/purpose/purposeContractBuilder.js";
import {
  retrieveEService,
  retrievePurposeDelegation,
  retrieveTenant,
} from "../service/purpose/purposeService.js";
import { ReadModelServiceSQL } from "../service/readModelSql.js";

// eslint-disable-next-line max-params
export async function handlePurposeMessageV2(
  decodedMessage: PurposeEventEnvelopeV2,
  readModelService: ReadModelServiceSQL,
  refreshableToken: RefreshableInteropToken,
  riskAnalysisDocumentBuilder: RiskAnalysisDocumentBuilder,
  clients: PagoPAInteropBeClients,
  logger: Logger
): Promise<void> {
  await match(decodedMessage)
    .with(
      {
        type: P.union(
          "PurposeActivated",
          "NewPurposeVersionActivated",
          "PurposeVersionActivated"
        ),
      },
      async (msg): Promise<void> => {
        if (!msg.data.purpose) {
          throw missingKafkaMessageDataError("purpose", msg.type);
        }

        const correlationId = msg.correlation_id
          ? unsafeBrandId<CorrelationId>(msg.correlation_id)
          : generateId<CorrelationId>();

        const purpose = fromPurposeV2(msg.data.purpose);
        const purposeVersion = purpose.versions[purpose.versions.length - 1];

        const eservice = await retrieveEService(
          purpose.eserviceId,
          readModelService
        );

        const [producer, consumer, producerDelegation, consumerDelegation] =
          await Promise.all([
            retrieveTenant(eservice.data.producerId, readModelService),
            retrieveTenant(purpose.consumerId, readModelService),
            readModelService.getActiveProducerDelegationByEserviceId(
              purpose.eserviceId
            ),
            retrievePurposeDelegation(purpose, readModelService),
          ]);

        const [producerDelegate, consumerDelegate] = await Promise.all([
          producerDelegation &&
            retrieveTenant(producerDelegation.delegateId, readModelService),
          consumerDelegation &&
            retrieveTenant(consumerDelegation.delegateId, readModelService),
        ]);

        const eserviceInfo: PurposeDocumentEServiceInfo = {
          name: eservice.data.name,
          mode: eservice.data.mode,
          producerName: producer.name,
          producerIpaCode: getIpaCode(producer),
          consumerName: consumer.name,
          consumerIpaCode: getIpaCode(consumer),
          producerDelegationId: producerDelegation?.id,
          producerDelegateName: producerDelegate?.name,
          producerDelegateIpaCode:
            producerDelegate && getIpaCode(producerDelegate),
          consumerDelegationId: consumerDelegation?.id,
          consumerDelegateName: consumerDelegate?.name,
          consumerDelegateIpaCode:
            consumerDelegate && getIpaCode(consumerDelegate),
        };

        function getTenantKind(tenant: Tenant): TenantKind {
          if (!tenant.kind) {
            throw tenantKindNotFound(tenant.id);
          }
          return tenant.kind;
        }

        const tenantKind = match(eservice.data.mode)
          .with(eserviceMode.deliver, () => getTenantKind(consumer))
          .with(eserviceMode.receive, () => getTenantKind(producer))
          .exhaustive();

        const messageTimestamp = msg.log_date;

        const contract =
          await riskAnalysisDocumentBuilder.createRiskAnalysisDocument(
            purpose,
            purposeVersion.dailyCalls,
            eserviceInfo,
            purposeVersion.stamps?.creation.who,
            tenantKind,
            "it",
            messageTimestamp
          );
        const contractWithIsoString: purposeApi.PurposeVersionDocument = {
          ...contract,
          createdAt: contract.createdAt.toISOString(),
        };

        logger.info(
          `purpose version document generated with id ${contractWithIsoString.id}`
        );

        const token = (await refreshableToken.get()).serialized;
        await clients.purposeProcessClient.addUnsignedRiskAnalysisDocumentMetadata(
          contractWithIsoString,
          {
            params: { purposeId: purpose.id, versionId: purposeVersion.id },
            headers: getInteropHeaders({
              token,
              correlationId,
            }),
          }
        );
      }
    )
    .with(
      {
        type: P.union(
          "PurposeAdded",
          "DraftPurposeUpdated",
          "PurposeTitleUpdated",
          "PurposeDescriptionUpdated",
          "WaitingForApprovalPurposeVersionDeleted",
          "NewPurposeVersionWaitingForApproval",
          "PurposeCloned",
          "PurposeVersionRejected",
          "PurposeWaitingForApproval",
          "DraftPurposeDeleted",
          "WaitingForApprovalPurposeDeleted",
          "PurposeDeletedByRevokedDelegation",
          "PurposeVersionSuspendedByConsumer",
          "PurposeVersionSuspendedByProducer",
          "PurposeVersionUnsuspendedByConsumer",
          "PurposeVersionUnsuspendedByProducer",
          "PurposeVersionOverQuotaUnsuspended",
          "PurposeArchived",
          "PurposeVersionArchivedByRevokedDelegation",
          "RiskAnalysisDocumentGenerated",
          "RiskAnalysisSignedDocumentGenerated",
          "MaintenancePurposeRiskAnalysisSetTenantKind",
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
      () => Promise.resolve()
    )
    .exhaustive();
}
