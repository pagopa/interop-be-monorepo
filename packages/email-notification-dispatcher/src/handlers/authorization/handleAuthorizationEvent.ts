import {
  AuthorizationEvent,
  EmailNotificationMessagePayload,
  EServiceId,
  PurposeId,
  unsafeBrandId,
  UserId,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import { HandlerParams } from "../../models/handlerParams.js";
import { handleAsyncEserviceWithoutKeychain } from "./handleAsyncEserviceWithoutKeychain.js";
import { handleClientKeyAdded } from "./handleClientKeyAdded.js";
import { handleClientKeyDeleted } from "./handleClientKeyDeleted.js";
import { handleClientPurposeAdded } from "./handleClientPurposeAddedEvent.js";
import { handleClientPurposeRemoved } from "./handleClientPurposeRemovedEvent.js";
import { handleClientUserDeleted } from "./handleClientUserDeleted.js";
import { handleProducerKeychainEserviceAdded } from "./handleProducerKeychainEserviceAdded.js";
import { handleProducerKeychainKeyAdded } from "./handleProducerKeychainKeyAdded.js";
import { handleProducerKeychainKeyDeleted } from "./handleProducerKeychainKeyDeleted.js";
import { handleProducerKeychainNoKeysForAsyncEservice } from "./handleProducerKeychainNoKeysForAsyncEservice.js";
import { handleProducerKeychainUserDeleted } from "./handleProducerKeychainUserDeleted.js";

export async function handleAuthorizationEvent(
  params: HandlerParams<typeof AuthorizationEvent>
): Promise<EmailNotificationMessagePayload[]> {
  const {
    decodedMessage,
    logger,
    readModelService,
    templateService,
    correlationId,
  } = params;
  return match(decodedMessage)
    .with({ event_version: 1 }, () => {
      logger.info(`Skipping V1 event ${decodedMessage.type} message`);
      return [];
    })
    .with(
      { type: "ProducerKeychainEServiceAdded" },
      ({ data: { eserviceId } }) =>
        handleProducerKeychainEserviceAdded({
          eserviceId: unsafeBrandId<EServiceId>(eserviceId),
          logger,
          readModelService,
          templateService,
          correlationId,
        })
    )
    .with(
      { type: "ProducerKeychainKeyDeleted" },
      async ({ data: { producerKeychain, kid } }) => {
        const handlerParams = {
          producerKeychainV2Msg: producerKeychain,
          kid,
          logger,
          readModelService,
          templateService,
          correlationId,
        };
        const [existingNotifications, newNotifications] = await Promise.all([
          handleProducerKeychainKeyDeleted(handlerParams),
          handleProducerKeychainNoKeysForAsyncEservice(handlerParams),
        ]);
        return [...existingNotifications, ...newNotifications];
      }
    )
    .with({ type: "ClientKeyDeleted" }, ({ data: { client, kid } }) =>
      handleClientKeyDeleted({
        clientV2Msg: client,
        kid,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with(
      { type: "ProducerKeychainUserDeleted" },
      ({ data: { producerKeychain, userId } }) =>
        handleProducerKeychainUserDeleted({
          producerKeychainV2Msg: producerKeychain,
          userId: unsafeBrandId<UserId>(userId),
          logger,
          readModelService,
          templateService,
          correlationId,
        })
    )
    .with({ type: "ClientUserDeleted" }, ({ data: { client, userId } }) =>
      handleClientUserDeleted({
        clientV2Msg: client,
        userId: unsafeBrandId<UserId>(userId),
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with(
      { type: "ProducerKeychainKeyAdded" },
      ({ data: { producerKeychain, kid } }) =>
        handleProducerKeychainKeyAdded({
          producerKeychainV2Msg: producerKeychain,
          kid,
          logger,
          readModelService,
          templateService,
          correlationId,
        })
    )
    .with({ type: "ClientKeyAdded" }, ({ data: { client, kid } }) =>
      handleClientKeyAdded({
        clientV2Msg: client,
        kid,
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with({ type: "ClientPurposeAdded" }, ({ data: { purposeId } }) =>
      handleClientPurposeAdded({
        purposeId: unsafeBrandId<PurposeId>(purposeId),
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with({ type: "ClientPurposeRemoved" }, ({ data: { purposeId } }) =>
      handleClientPurposeRemoved({
        purposeId: unsafeBrandId<PurposeId>(purposeId),
        logger,
        readModelService,
        templateService,
        correlationId,
      })
    )
    .with(
      { type: "ProducerKeychainEServiceRemoved" },
      ({ data: { eserviceId, producerKeychain } }) =>
        handleAsyncEserviceWithoutKeychain({
          eserviceId: unsafeBrandId<EServiceId>(eserviceId),
          producerKeychainV2Msg: producerKeychain,
          logger,
          readModelService,
          templateService,
          correlationId,
        })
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
          `Skipping email notification for event ${decodedMessage.type}`
        );
        return [];
      }
    )
    .exhaustive();
}
