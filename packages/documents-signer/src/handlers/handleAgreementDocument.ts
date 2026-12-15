import {
  FileManager,
  Logger,
  SignatureServiceBuilder,
  SafeStorageService,
  FileCreationRequest,
} from "pagopa-interop-commons";
import {
  AgreementEventEnvelopeV2,
  missingKafkaMessageDataError,
} from "pagopa-interop-models";
import path from "path";
import { match, P } from "ts-pattern";

import { config } from "../config/config.js";
import { calculateSha256Base64 } from "../utils/checksum.js";

export async function handleAgreementDocument(
  decodedMessage: AgreementEventEnvelopeV2,
  signatureService: SignatureServiceBuilder,
  safeStorageService: SafeStorageService,
  fileManager: FileManager,
  logger: Logger
): Promise<void> {
  await match(decodedMessage)
    .with({ type: "AgreementContractGenerated" }, async (msg) => {
      if (!msg.data.agreement) {
        throw missingKafkaMessageDataError("agreement", msg.type);
      }
      if (msg.data.agreement.contract) {
        const s3Key = msg.data.agreement.contract.path;

        logger.info(`Processing and signing agreement file with key: ${s3Key}`);

        const file: Uint8Array = await fileManager.get(
          config.s3Bucket,
          s3Key,
          logger
        );

        const fileBuffer = Buffer.from(file);
        const fileName = path.basename(s3Key);
        const checksum = await calculateSha256Base64(fileBuffer);
        const contentType = "application/pdf";

        const safeStorageRequest: FileCreationRequest = {
          contentType,
          documentType: config.safeStorageDocType,
          status: config.safeStorageDocStatus,
          checksumValue: checksum,
        };

        const { uploadUrl, secret, key } = await safeStorageService.createFile(
          safeStorageRequest,
          logger
        );

        logger.info(
          `Created file ${s3Key} on safe storage with key: ${key} and checksum: ${checksum} having length: ${fileBuffer.length} bytes`
        );

        await safeStorageService.uploadFileContent(
          uploadUrl,
          fileBuffer,
          contentType,
          secret,
          checksum,
          logger
        );

        logger.info(
          `Uploaded file ${s3Key} on safe storage with key: ${key} and checksum: ${checksum} having length: ${fileBuffer.length} bytes`
        );

        await signatureService.saveDocumentSignatureReference(
          {
            safeStorageId: key,
            fileKind: "AGREEMENT_CONTRACT",
            streamId: msg.data.agreement.id,
            subObjectId: "",
            contentType,
            path: msg.data.agreement.contract.path,
            prettyname: msg.data.agreement.contract.prettyName,
            fileName,
            version: msg.event_version,
            correlationId: msg.correlation_id ?? "",
            createdAt: msg.data.agreement.createdAt,
          },
          logger
        );

        logger.info(
          `Processed agreement document with key: ${key} and file: ${s3Key}`
        );
      }
    })
    .with(
      {
        type: P.union(
          "AgreementAdded",
          "AgreementDeleted",
          "AgreementActivated",
          "AgreementUpgraded",
          "DraftAgreementUpdated",
          "AgreementArchivedByUpgrade",
          "AgreementConsumerDocumentAdded",
          "AgreementConsumerDocumentRemoved",
          "AgreementSetDraftByPlatform",
          "AgreementSetMissingCertifiedAttributesByPlatform",
          "AgreementDeletedByRevokedDelegation",
          "AgreementArchivedByRevokedDelegation",
          "AgreementSubmitted",
          "AgreementUnsuspendedByProducer",
          "AgreementUnsuspendedByConsumer",
          "AgreementUnsuspendedByPlatform",
          "AgreementArchivedByConsumer",
          "AgreementSuspendedByProducer",
          "AgreementSuspendedByConsumer",
          "AgreementSuspendedByPlatform",
          "AgreementRejected",
          "AgreementSignedContractGenerated",
          "MaintenanceAgreementRemediated"
        ),
      },
      () => Promise.resolve()
    )
    .exhaustive();
}
