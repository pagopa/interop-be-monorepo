import {
  agreementApi,
  catalogApi,
  purposeApi,
} from "pagopa-interop-api-clients";
import {
  getInteropHeaders,
  Logger,
  RefreshableInteropToken,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  DelegationEventEnvelopeV2,
  DelegationId,
  fromDelegationV2,
  missingKafkaMessageDataError,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  processAgreement,
  processEServiceArchivingRequests,
  processEServiceDescriptorAfterRevoke,
  processPurposes,
} from "./delegationItemsArchiverProcessors.js";
import { ReadModelServiceSQL } from "./readModelServiceSQL.js";

export async function handleMessageV2({
  decodedMessage,
  refreshableToken,
  partition,
  offset,
  correlationId,
  logger,
  readModelService,
  agreementProcessClient,
  purposeProcessClient,
  catalogProcessClient,
}: {
  decodedMessage: DelegationEventEnvelopeV2;
  refreshableToken: RefreshableInteropToken;
  partition: number;
  offset: string;
  correlationId: CorrelationId;
  logger: Logger;
  readModelService: ReadModelServiceSQL;
  agreementProcessClient: agreementApi.AgreementProcessClient;
  purposeProcessClient: purposeApi.PurposeProcessClient;
  catalogProcessClient: catalogApi.CatalogProcessClient;
}): Promise<void> {
  await match(decodedMessage)
    .with({ type: "ConsumerDelegationRevoked" }, async (delegationMsg) => {
      logger.info(
        `Processing ${delegationMsg.type} message - Partition number: ${partition} - Offset: ${offset}`
      );

      if (!delegationMsg.data.delegation) {
        throw missingKafkaMessageDataError("delegation", delegationMsg.type);
      }

      const token = (await refreshableToken.get()).serialized;
      const headers = getInteropHeaders({
        token,
        correlationId,
      });

      const delegation = fromDelegationV2(delegationMsg.data.delegation);

      await Promise.all([
        processPurposes({
          readModelService,
          purposeProcessClient,
          headers,
          delegationId: unsafeBrandId<DelegationId>(
            delegationMsg.data.delegation.id
          ),
        }),

        processAgreement({
          agreementProcessClient,
          headers,
          delegation,
          readModelService,
        }),
      ]);
    })
    .with({ type: "ProducerDelegationRevoked" }, async (delegationMsg) => {
      logger.info(
        `Processing ${delegationMsg.type} message - Partition number: ${partition} - Offset: ${offset}`
      );

      if (!delegationMsg.data.delegation) {
        throw missingKafkaMessageDataError("delegation", delegationMsg.type);
      }

      const token = (await refreshableToken.get()).serialized;
      const headers = getInteropHeaders({
        token,
        correlationId,
      });

      await processEServiceDescriptorAfterRevoke({
        readModelService,
        catalogProcessClient,
        headers,
        delegation: fromDelegationV2(delegationMsg.data.delegation),
      });

      await processEServiceArchivingRequests({
        readModelService,
        catalogProcessClient,
        headers,
        delegation: fromDelegationV2(delegationMsg.data.delegation),
      });
    })
    .with(
      { type: "ConsumerDelegationApproved" },
      { type: "ProducerDelegationSubmitted" },
      { type: "ProducerDelegationApproved" },
      { type: "ProducerDelegationRejected" },
      { type: "ConsumerDelegationSubmitted" },
      { type: "ConsumerDelegationRejected" },
      { type: "DelegationContractGenerated" },
      { type: "DelegationSignedContractGenerated" },
      { type: "MaintenanceDelegationRemediated" },
      () => Promise.resolve()
    )
    .exhaustive();
}
