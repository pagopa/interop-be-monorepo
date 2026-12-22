/* eslint-disable functional/immutable-data */
import { DelegationItemsSchema } from "pagopa-interop-kpi-models";
import {
  DelegationEventEnvelopeV2,
  fromDelegationV2,
  genericInternalError,
} from "pagopa-interop-models";
import { splitDelegationIntoObjectsSQL } from "pagopa-interop-readmodel";
import { match, P } from "ts-pattern";
import { z } from "zod";

import { DBContext } from "../../db/db.js";
import { delegationServiceBuilder } from "../../service/delegationService.js";
import { markItemsAsDeleted } from "../../utils/remediationHelper.js";

export async function handleDelegationMessageV2(
  messages: DelegationEventEnvelopeV2[],
  dbContext: DBContext
): Promise<void> {
  const delegationService = delegationServiceBuilder(dbContext);

  const upsertDelegationBatch: DelegationItemsSchema[] = [];

  for (const message of messages) {
    await match(message)
      .with(
        {
          type: P.union(
            "ProducerDelegationApproved",
            "ProducerDelegationRejected",
            "ProducerDelegationRevoked",
            "ProducerDelegationSubmitted",
            "ConsumerDelegationSubmitted",
            "ConsumerDelegationApproved",
            "ConsumerDelegationRejected",
            "ConsumerDelegationRevoked",
            "DelegationContractGenerated",
            "DelegationSignedContractGenerated",
            "MaintenanceDelegationRemediated"
          ),
        },
        async (msg) => {
          if (!msg.data.delegation) {
            throw genericInternalError(
              "Delegation can't be missing in event message"
            );
          }

          const splitResult = splitDelegationIntoObjectsSQL(
            fromDelegationV2(msg.data.delegation),
            msg.version
          );

          upsertDelegationBatch.push(
            markItemsAsDeleted(
              DelegationItemsSchema.parse({
                delegationSQL: splitResult.delegationSQL,
                stampsSQL: splitResult.stampsSQL,
                contractDocumentsSQL: splitResult.contractDocumentsSQL,
                contractSignedDocumentsSQL:
                  splitResult.contractSignedDocumentsSQL,
              } as z.input<typeof DelegationItemsSchema>),
              msg.type === "MaintenanceDelegationRemediated" && msg.data.deleted
            )
          );
        }
      )
      .exhaustive();
  }

  if (upsertDelegationBatch.length > 0) {
    await delegationService.upsertBatchDelegation(
      dbContext,
      upsertDelegationBatch
    );
  }
}
