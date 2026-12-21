import { createJWK } from "pagopa-interop-commons";
import {
  AuthorizationEvent,
  AuthorizationEventV1,
  AuthorizationEventV2,
  Client,
  ClientV2,
  fromClientV1,
  fromClientV2,
  fromKeyV1,
  fromProducerKeychainV2,
  Key,
  ProducerKeychain,
  ProducerKeychainV2,
  unsafeBrandId,
  UserId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  addIfMissing,
  EntityState,
  replaced,
  requireEntity,
  requirePresent,
  StateAdapterError,
  upsertBy,
} from "./state.js";

type AuthorizationEntity =
  | { kind: "client"; client: Client }
  | { kind: "producerKeychain"; producerKeychain: ProducerKeychain };

export type AuthorizationState = EntityState<AuthorizationEntity> & {
  clientKeysMissingFromClientV1: Key[];
};

export const emptyAuthorizationState = (): AuthorizationState => ({
  entity: undefined,
  deleted: false,
  clientKeysMissingFromClientV1: [],
});

export const isEcKey = (encodedPem: string): boolean =>
  createJWK({ pemKeyBase64: encodedPem, strictCheck: false }).kty === "EC";

export function entityWithClientKeys(
  state: AuthorizationState
): AuthorizationEntity | undefined {
  return state.entity?.kind === "client"
    ? {
        kind: "client",
        client: {
          ...state.entity.client,
          keys: state.clientKeysMissingFromClientV1,
        },
      }
    : state.entity;
}

export function applyAuthorizationEvent(
  state: AuthorizationState,
  event: AuthorizationEvent,
  isEc: (encodedPem: string) => boolean = isEcKey
): AuthorizationState {
  return match(event)
    .with({ event_version: 1 }, (e) =>
      applyAuthorizationEventV1(state, e, isEc)
    )
    .with({ event_version: 2 }, (e) => applyAuthorizationEventV2(state, e))
    .exhaustive();
}

const isProducerKeychainEvent = (type: string): boolean =>
  type.startsWith("ProducerKeychain") ||
  type === "MaintenanceProducerKeychainRemediated";

const isEntityDeletion = (type: string): boolean =>
  type === "ClientDeleted" || type === "ProducerKeychainDeleted";

function applyAuthorizationEventV2(
  state: AuthorizationState,
  event: AuthorizationEventV2
): AuthorizationState {
  const deleted =
    event.type === "MaintenanceClientRemediated" ||
    event.type === "MaintenanceProducerKeychainRemediated"
      ? event.data.deleted
      : isEntityDeletion(event.type);

  if (isProducerKeychainEvent(event.type)) {
    requireKind(state, "producerKeychain", event.type);
    const { producerKeychain } = event.data as {
      producerKeychain?: ProducerKeychainV2;
    };
    return {
      entity: {
        kind: "producerKeychain",
        producerKeychain: fromProducerKeychainV2(
          requirePresent(producerKeychain, "producerKeychain", event.type)
        ),
      },
      deleted,
      clientKeysMissingFromClientV1: [],
    };
  }

  requireKind(state, "client", event.type);
  const { client: clientV2 } = event.data as { client?: ClientV2 };
  const client = fromClientV2(requirePresent(clientV2, "client", event.type));
  return {
    entity: { kind: "client", client },
    deleted,
    clientKeysMissingFromClientV1: client.keys,
  };
}

function applyAuthorizationEventV1(
  state: AuthorizationState,
  event: AuthorizationEventV1,
  isEc: (encodedPem: string) => boolean
): AuthorizationState {
  requireKind(state, "client", event.type);
  return match(event)
    .with({ type: "ClientAdded" }, ({ type, data }) => ({
      ...replaced<AuthorizationEntity>({
        kind: "client",
        client: fromClientV1(requirePresent(data.client, "client", type)),
      }),
      clientKeysMissingFromClientV1: state.clientKeysMissingFromClientV1,
    }))
    .with({ type: "UserAdded" }, ({ type, data }) =>
      updateClient(state, type, (client) => ({
        ...client,
        users: addIfMissing(client.users, unsafeBrandId(data.userId)),
      }))
    )
    .with({ type: "UserRemoved" }, ({ type, data }) =>
      updateClient(state, type, (client) => ({
        ...client,
        users: client.users.filter((userId) => userId !== data.userId),
      }))
    )
    .with({ type: "ClientPurposeAdded" }, ({ type, data }) => {
      const purposeId = requirePresent(
        data.statesChain?.purpose?.purposeId,
        "purposeId",
        type
      );
      return updateClient(state, type, (client) => ({
        ...client,
        purposes: addIfMissing(client.purposes, unsafeBrandId(purposeId)),
      }));
    })
    .with({ type: "ClientPurposeRemoved" }, ({ type, data }) =>
      updateClient(state, type, (client) => ({
        ...client,
        purposes: client.purposes.filter(
          (purposeId) => purposeId !== data.purposeId
        ),
      }))
    )
    .with({ type: "KeysAdded" }, ({ type, data }) => {
      requireEntity(state, type);
      const addedKeysWithoutEcLikeV1Writers = data.keys
        .flatMap(({ value }) => (value ? [fromKeyV1(value)] : []))
        .filter(({ encodedPem }) => !isEc(encodedPem));
      return {
        ...state,
        clientKeysMissingFromClientV1: addedKeysWithoutEcLikeV1Writers.reduce(
          (keys, key) => upsertBy(keys, key, ({ kid }) => kid),
          state.clientKeysMissingFromClientV1
        ),
      };
    })
    .with({ type: "KeyDeleted" }, ({ type, data }) => {
      requireEntity(state, type);
      return {
        ...state,
        clientKeysMissingFromClientV1:
          state.clientKeysMissingFromClientV1.filter(
            ({ kid }) => kid !== data.keyId
          ),
      };
    })
    .with({ type: "KeyRelationshipToUserMigrated" }, ({ type, data }) => {
      requireEntity(state, type);
      return {
        ...state,
        clientKeysMissingFromClientV1: state.clientKeysMissingFromClientV1.map(
          (key) =>
            key.kid === data.keyId
              ? { ...key, userId: unsafeBrandId<UserId>(data.userId) }
              : key
        ),
      };
    })
    .with(
      { type: "RelationshipAdded" },
      { type: "RelationshipRemoved" },
      () => ({
        ...state,
      })
    )
    .with({ type: "ClientDeleted" }, ({ type }) => ({
      entity: requireEntity(state, type),
      deleted: true,
      clientKeysMissingFromClientV1: state.clientKeysMissingFromClientV1,
    }))
    .exhaustive();
}

function requireKind(
  state: AuthorizationState,
  kind: AuthorizationEntity["kind"],
  eventType: string
): void {
  if (state.entity !== undefined && state.entity.kind !== kind) {
    throw new StateAdapterError(
      `${eventType} applied to a ${state.entity.kind} stream`
    );
  }
}

function updateClient(
  state: AuthorizationState,
  eventType: string,
  update: (client: Client) => Client
): AuthorizationState {
  const entity = requireEntity(state, eventType);
  if (entity.kind !== "client") {
    throw new StateAdapterError(
      `${eventType} applied to a ${entity.kind} stream`
    );
  }
  return {
    ...state,
    entity: { kind: "client", client: update(entity.client) },
  };
}
