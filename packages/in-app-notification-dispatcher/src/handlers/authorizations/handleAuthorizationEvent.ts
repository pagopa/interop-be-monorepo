import { Logger } from "pagopa-interop-commons";
import {
  AuthorizationEventEnvelope,
  NewNotification,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import { ReadModelServiceSQL } from "../../services/readModelServiceSQL.js";
import { handleAsyncEserviceWithoutKeychain } from "./handleAsyncEserviceWithoutKeychain.js";
import { handleClientAddedRemovedToProducer } from "./handleClientAddedRemovedToProducer.js";
import { handleClientKeyAddedDeletedToClientUsers } from "./handleClientKeyAddedDeletedToClientUsers.js";
import { handleEserviceStateChangedToConsumer } from "./handleEserviceStateChangedToConsumer.js";
import { handleProducerKeychainKeyAddedDeletedToClientUsers } from "./handleProducerKeychainKeyAddedDeletedToClientUsers.js";
import { handleProducerKeychainNoKeysForAsyncEservice } from "./handleProducerKeychainNoKeysForAsyncEservice.js";

export async function handleAuthorizationEvent(
  decodedMessage: AuthorizationEventEnvelope,
  logger: Logger,
  readModelService: ReadModelServiceSQL
): Promise<NewNotification[]> {
  return match(decodedMessage)
    .with({ event_version: 1 }, () => {
      logger.info(`Skipping V1 event ${decodedMessage.type} message`);
      return [];
    })
    .with(
      {
        type: P.union("ClientPurposeAdded", "ClientPurposeRemoved"),
      },
      ({ data: { purposeId }, type }) =>
        handleClientAddedRemovedToProducer(
          purposeId,
          logger,
          readModelService,
          type
        )
    )
    .with(
      { type: "ProducerKeychainEServiceAdded" },
      ({ data: { eserviceId } }) =>
        handleEserviceStateChangedToConsumer(
          eserviceId,
          logger,
          readModelService
        )
    )
    .with(
      {
        type: P.union(
          "ClientKeyAdded",
          "ClientKeyDeleted",
          "ClientUserDeleted"
        ),
      },
      (msg) =>
        handleClientKeyAddedDeletedToClientUsers(msg, logger, readModelService)
    )
    .with(
      {
        type: P.union(
          "ProducerKeychainKeyAdded",
          "ProducerKeychainUserDeleted"
        ),
      },
      (msg) =>
        handleProducerKeychainKeyAddedDeletedToClientUsers(
          msg,
          logger,
          readModelService
        )
    )
    .with({ type: "ProducerKeychainKeyDeleted" }, async (msg) => {
      const [existingNotifications, newNotifications] = await Promise.all([
        handleProducerKeychainKeyAddedDeletedToClientUsers(
          msg,
          logger,
          readModelService
        ),
        handleProducerKeychainNoKeysForAsyncEservice(
          msg,
          logger,
          readModelService
        ),
      ]);
      return [...existingNotifications, ...newNotifications];
    })
    .with({ type: "ProducerKeychainEServiceRemoved" }, (msg) =>
      handleAsyncEserviceWithoutKeychain(msg, logger, readModelService)
    )
    .with(
      {
        type: P.union(
          "ClientAdded",
          "ClientNameUpdated",
          "ClientDescriptionUpdated",
          "ClientAdminSet",
          "ClientDeleted",
          "ClientUserAdded",
          "ClientAdminRoleRevoked",
          "ClientAdminRemoved",
          "ProducerKeychainAdded",
          "ProducerKeychainNameUpdated",
          "ProducerKeychainDescriptionUpdated",
          "ProducerKeychainDeleted",
          "ProducerKeychainUserAdded",
          "MaintenanceClientRemediated",
          "MaintenanceProducerKeychainRemediated"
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
