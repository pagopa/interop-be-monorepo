/* eslint-disable functional/immutable-data */
import {
  ClientItemsSchema,
  ProducerKeychainItemsSchema,
} from "pagopa-interop-kpi-models";
import {
  AuthorizationEventEnvelopeV2,
  fromClientV2,
  fromProducerKeychainV2,
  genericInternalError,
} from "pagopa-interop-models";
import {
  splitClientIntoObjectsSQL,
  splitProducerKeychainIntoObjectsSQL,
} from "pagopa-interop-readmodel";
import { match, P } from "ts-pattern";
import { z } from "zod";

import { DBContext } from "../../db/db.js";
import { ClientDeletingSchema } from "../../model/authorization/client.js";
import { ProducerKeychainDeletingSchema } from "../../model/authorization/producerKeychain.js";
import { authorizationServiceBuilder } from "../../service/authorizationService.js";
import { markItemsAsDeleted } from "../../utils/remediationHelper.js";
import { distinctByKeys } from "../../utils/sqlQueryHelper.js";

export async function handleAuthorizationEventMessageV2(
  messages: AuthorizationEventEnvelopeV2[],
  dbContext: DBContext
): Promise<void> {
  const authorizationService = authorizationServiceBuilder(dbContext);

  const upsertClientBatch: ClientItemsSchema[] = [];
  const deleteClientBatch: ClientDeletingSchema[] = [];
  const upsertProducerKeychainBatch: ProducerKeychainItemsSchema[] = [];
  const deleteProducerKeychainBatch: ProducerKeychainDeletingSchema[] = [];

  for (const message of messages) {
    await match(message)
      .with(
        {
          type: P.union(
            "ClientAdded",
            "ClientNameUpdated",
            "ClientDescriptionUpdated",
            "ClientKeyAdded",
            "ClientAdminSet",
            "ClientKeyDeleted",
            "ClientUserAdded",
            "ClientUserDeleted",
            "ClientAdminRoleRevoked",
            "ClientAdminRemoved",
            "ClientPurposeAdded",
            "ClientPurposeRemoved",
            "MaintenanceClientRemediated"
          ),
        },
        async (msg) => {
          const clientV2 = msg.data.client;
          if (!clientV2) {
            throw genericInternalError(
              "Client can't be missing in event message"
            );
          }

          const splitResult = splitClientIntoObjectsSQL(
            fromClientV2(clientV2),
            msg.version
          );

          upsertClientBatch.push(
            markItemsAsDeleted(
              ClientItemsSchema.parse({
                clientSQL: splitResult.clientSQL,
                usersSQL: splitResult.usersSQL,
                purposesSQL: splitResult.purposesSQL,
                keysSQL: splitResult.keysSQL,
              } satisfies z.input<typeof ClientItemsSchema>),
              msg.type === "MaintenanceClientRemediated" && msg.data.deleted
            )
          );
        }
      )
      .with({ type: "ClientDeleted" }, async (msg) => {
        deleteClientBatch.push(
          ClientDeletingSchema.parse({
            id: msg.data.clientId,
            deleted: true,
          } satisfies z.input<typeof ClientDeletingSchema>)
        );
      })
      .with({ type: "ProducerKeychainDeleted" }, async (msg) => {
        deleteProducerKeychainBatch.push(
          ProducerKeychainDeletingSchema.parse({
            id: msg.data.producerKeychainId,
            deleted: true,
          } satisfies z.input<typeof ProducerKeychainDeletingSchema>)
        );
      })
      .with(
        {
          type: P.union(
            "ProducerKeychainAdded",
            "ProducerKeychainNameUpdated",
            "ProducerKeychainDescriptionUpdated",
            "ProducerKeychainKeyAdded",
            "ProducerKeychainKeyDeleted",
            "ProducerKeychainUserAdded",
            "ProducerKeychainUserDeleted",
            "ProducerKeychainEServiceAdded",
            "ProducerKeychainEServiceRemoved",
            "MaintenanceProducerKeychainRemediated"
          ),
        },
        async (msg) => {
          const producerKeychain = msg.data.producerKeychain;
          if (!producerKeychain) {
            throw genericInternalError(
              "producerKeychain can't be missing in event message"
            );
          }

          const splitResult = splitProducerKeychainIntoObjectsSQL(
            fromProducerKeychainV2(producerKeychain),
            message.version
          );

          upsertProducerKeychainBatch.push(
            markItemsAsDeleted(
              ProducerKeychainItemsSchema.parse({
                producerKeychainSQL: splitResult.producerKeychainSQL,
                usersSQL: splitResult.usersSQL,
                eservicesSQL: splitResult.eservicesSQL,
                keysSQL: splitResult.keysSQL,
              } satisfies z.input<typeof ProducerKeychainItemsSchema>),
              msg.type === "MaintenanceProducerKeychainRemediated" &&
                msg.data.deleted
            )
          );
        }
      )
      .exhaustive();
  }

  if (upsertClientBatch.length > 0) {
    await authorizationService.upsertClientBatch(dbContext, upsertClientBatch);
  }

  if (deleteClientBatch.length > 0) {
    const distinctBatch = distinctByKeys(
      deleteClientBatch,
      ClientDeletingSchema,
      ["id"]
    );
    await authorizationService.deleteClientBatch(dbContext, distinctBatch);
  }

  if (upsertProducerKeychainBatch.length > 0) {
    await authorizationService.upsertProducerKeychainBatch(
      dbContext,
      upsertProducerKeychainBatch
    );
  }

  if (deleteProducerKeychainBatch.length > 0) {
    await authorizationService.deleteProducerKeychainBatch(
      dbContext,
      deleteProducerKeychainBatch
    );
  }
}
