import { generateKeyPairSync } from "node:crypto";
import {
  getMockAgreement,
  getMockAgreementDocument,
  getMockAttribute,
  getMockClient,
  getMockDescriptor,
  getMockDocument,
  getMockEService,
  getMockKey,
  getMockProducerKeychain,
  getMockPurpose,
  getMockPurposeVersion,
  toAgreementDocumentV1,
  toAgreementV1,
  toDescriptorV1,
  toDocumentV1,
  toEServiceV1,
  toPurposeV1,
  toPurposeVersionV1,
} from "pagopa-interop-commons-test";
import {
  AgreementEvent,
  AttributeEvent,
  AuthorizationEvent,
  Client,
  EService,
  EServiceEvent,
  generateId,
  Key,
  PurposeEvent,
  toAgreementV2,
  toAttributeV1,
  toClientV1,
  toClientV2,
  toEServiceV2,
  toKeyV1,
  toProducerKeychainV2,
  toPurposeV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { applyAgreementEvent } from "../src/adapters/agreementAdapter.js";
import { applyAttributeEvent } from "../src/adapters/attributeAdapter.js";
import {
  applyAuthorizationEvent,
  authorizationEntity,
  AuthorizationState,
  emptyAuthorizationState,
  isEcKey,
} from "../src/adapters/authorizationAdapter.js";
import {
  applyEServiceEvent,
  EServiceState,
} from "../src/adapters/eserviceAdapter.js";
import { applyPurposeEvent } from "../src/adapters/purposeAdapter.js";
import { emptyState, StateAdapterError } from "../src/adapters/state.js";

const eserviceV1Event = (
  type: string,
  data: Record<string, unknown>
): EServiceEvent => ({ type, event_version: 1, data }) as EServiceEvent;

const replay = <S, E>(
  apply: (state: S, event: E) => S,
  initial: S,
  events: E[]
): S => events.reduce(apply, initial);

const eserviceWithDescriptor = (): EService => ({
  ...getMockEService(),
  descriptors: [
    { ...getMockDescriptor(), docs: [], interface: undefined, serverUrls: [] },
  ],
});

const afterAdded = (eservice: EService): EServiceState =>
  applyEServiceEvent(
    emptyState(),
    eserviceV1Event("EServiceAdded", { eservice: toEServiceV1(eservice) })
  );

describe("e-service adapter", () => {
  it("V2: takes the complete e-service from every event", () => {
    const eservice = getMockEService();
    const state = applyEServiceEvent(emptyState(), {
      type: "EServiceNameUpdated",
      event_version: 2,
      data: { eservice: toEServiceV2(eservice), oldName: "old" },
    } as EServiceEvent);
    expect(state.deleted).toBe(false);
    expect(state.entity?.id).toBe(eservice.id);
  });

  it("V2: EServiceDeleted keeps the e-service in the event and marks it deleted", () => {
    const eservice = getMockEService();
    const state = applyEServiceEvent(afterAdded(getMockEService()), {
      type: "EServiceDeleted",
      event_version: 2,
      data: { eserviceId: eservice.id, eservice: toEServiceV2(eservice) },
    } as EServiceEvent);
    expect(state).toMatchObject({ deleted: true, entity: { id: eservice.id } });
  });

  it("V1: EServiceDocumentAdded upserts a document", () => {
    const eservice = eserviceWithDescriptor();
    const descriptorId = eservice.descriptors[0].id;
    const document = getMockDocument();
    const added = eserviceV1Event("EServiceDocumentAdded", {
      eserviceId: eservice.id,
      descriptorId,
      document: toDocumentV1(document),
      isInterface: false,
      serverUrls: ["https://ignored.example.com"],
    });
    const state = replay(applyEServiceEvent, afterAdded(eservice), [
      added,
      added,
    ]);
    const [descriptor] = state.entity?.descriptors ?? [];
    expect(descriptor.docs.map(({ id }) => id)).toEqual([document.id]);
    expect(descriptor.interface).toBeUndefined();
    expect(descriptor.serverUrls).toEqual([]);
  });

  it("V1: EServiceDocumentAdded with isInterface sets interface and server URLs", () => {
    const eservice = eserviceWithDescriptor();
    const document = getMockDocument();
    const state = applyEServiceEvent(
      afterAdded(eservice),
      eserviceV1Event("EServiceDocumentAdded", {
        eserviceId: eservice.id,
        descriptorId: eservice.descriptors[0].id,
        document: toDocumentV1(document),
        isInterface: true,
        serverUrls: ["https://api.example.com"],
      })
    );
    const [descriptor] = state.entity?.descriptors ?? [];
    expect(descriptor.interface?.id).toBe(document.id);
    expect(descriptor.serverUrls).toEqual(["https://api.example.com"]);
    expect(descriptor.docs).toEqual([]);
  });

  it("V1: EServiceDocumentUpdated updates the interface with its server URLs, or the document", () => {
    const interfaceDoc = getMockDocument();
    const document = getMockDocument();
    const eservice: EService = {
      ...getMockEService(),
      descriptors: [
        {
          ...getMockDescriptor(),
          interface: interfaceDoc,
          docs: [document],
          serverUrls: ["https://old.example.com"],
        },
      ],
    };
    const descriptorId = eservice.descriptors[0].id;
    const state = replay(applyEServiceEvent, afterAdded(eservice), [
      eserviceV1Event("EServiceDocumentUpdated", {
        eserviceId: eservice.id,
        descriptorId,
        documentId: document.id,
        updatedDocument: toDocumentV1({ ...document, prettyName: "doc v2" }),
        serverUrls: ["https://not-applied.example.com"],
      }),
      eserviceV1Event("EServiceDocumentUpdated", {
        eserviceId: eservice.id,
        descriptorId,
        documentId: interfaceDoc.id,
        updatedDocument: toDocumentV1({
          ...interfaceDoc,
          prettyName: "api v2",
        }),
        serverUrls: ["https://new.example.com"],
      }),
    ]);
    const [descriptor] = state.entity?.descriptors ?? [];
    expect(descriptor.docs[0].prettyName).toBe("doc v2");
    expect(descriptor.interface?.prettyName).toBe("api v2");
    expect(descriptor.serverUrls).toEqual(["https://new.example.com"]);
  });

  it("V1: EServiceDocumentDeleted removes the document or the interface", () => {
    const interfaceDoc = getMockDocument();
    const document = getMockDocument();
    const eservice: EService = {
      ...getMockEService(),
      descriptors: [
        {
          ...getMockDescriptor(),
          interface: interfaceDoc,
          docs: [document],
          serverUrls: ["https://api.example.com"],
        },
      ],
    };
    const descriptorId = eservice.descriptors[0].id;
    const state = replay(applyEServiceEvent, afterAdded(eservice), [
      eserviceV1Event("EServiceDocumentDeleted", {
        eserviceId: eservice.id,
        descriptorId,
        documentId: document.id,
      }),
      eserviceV1Event("EServiceDocumentDeleted", {
        eserviceId: eservice.id,
        descriptorId,
        documentId: interfaceDoc.id,
      }),
    ]);
    const [descriptor] = state.entity?.descriptors ?? [];
    expect(descriptor.docs).toEqual([]);
    expect(descriptor.interface).toBeUndefined();
    expect(descriptor.serverUrls).toEqual([]);
  });

  it("V1: EServiceDescriptorAdded and EServiceDescriptorUpdated upsert the descriptor by id", () => {
    const eservice: EService = { ...getMockEService(), descriptors: [] };
    const descriptor = getMockDescriptor();
    const state = replay(applyEServiceEvent, afterAdded(eservice), [
      eserviceV1Event("EServiceDescriptorAdded", {
        eserviceId: eservice.id,
        eserviceDescriptor: toDescriptorV1(descriptor),
      }),
      eserviceV1Event("EServiceDescriptorUpdated", {
        eserviceId: eservice.id,
        eserviceDescriptor: toDescriptorV1({
          ...descriptor,
          description: "updated",
        }),
      }),
    ]);
    expect(
      state.entity?.descriptors.map(({ id, description }) => ({
        id,
        description,
      }))
    ).toEqual([{ id: descriptor.id, description: "updated" }]);
  });

  it("V1: EServiceWithDescriptorsDeleted removes the descriptor from the e-service in the event", () => {
    const kept = getMockDescriptor();
    const removed = getMockDescriptor();
    const eservice: EService = {
      ...getMockEService(),
      descriptors: [kept, removed],
    };
    const state = applyEServiceEvent(
      afterAdded({ ...eservice, descriptors: [] }),
      eserviceV1Event("EServiceWithDescriptorsDeleted", {
        eservice: toEServiceV1(eservice),
        descriptorId: removed.id,
      })
    );
    expect(state.entity?.descriptors.map(({ id }) => id)).toEqual([kept.id]);
  });

  it("V1: EServiceDeleted marks the entity deleted and keeps the last state", () => {
    const eservice = { ...getMockEService(), name: "last name" };
    const state = applyEServiceEvent(
      afterAdded(eservice),
      eserviceV1Event("EServiceDeleted", { eserviceId: eservice.id })
    );
    expect(state).toMatchObject({
      deleted: true,
      entity: { id: eservice.id, name: "last name" },
    });
  });

  it("V1: a partial event before any complete state fails", () => {
    expect(() =>
      applyEServiceEvent(
        emptyState(),
        eserviceV1Event("EServiceDeleted", { eserviceId: generateId() })
      )
    ).toThrowError(StateAdapterError);
  });

  it("follows the maintenance deletion flag", () => {
    const eservice = getMockEService();
    const state = applyEServiceEvent(emptyState(), {
      type: "MaintenanceEServiceRemediated",
      event_version: 2,
      data: {
        remediationId: "REM-1",
        eservice: toEServiceV2(eservice),
        deleted: true,
      },
    } as EServiceEvent);
    expect(state).toMatchObject({ deleted: true, entity: { id: eservice.id } });
  });
});

const agreementEvent = (
  type: string,
  eventVersion: 1 | 2,
  data: Record<string, unknown>
): AgreementEvent =>
  ({ type, event_version: eventVersion, data }) as AgreementEvent;

describe("agreement adapter", () => {
  const agreement = {
    ...getMockAgreement(),
    consumerDocuments: [],
    contract: undefined,
  };
  const added = agreementEvent("AgreementAdded", 1, {
    agreement: toAgreementV1(agreement),
  });

  it("V1: AgreementConsumerDocumentAdded and Removed upsert and remove the consumer document", () => {
    const kept = getMockAgreementDocument();
    const removed = getMockAgreementDocument();
    const state = replay(applyAgreementEvent, emptyState(), [
      added,
      agreementEvent("AgreementConsumerDocumentAdded", 1, {
        agreementId: agreement.id,
        document: toAgreementDocumentV1(kept),
      }),
      agreementEvent("AgreementConsumerDocumentAdded", 1, {
        agreementId: agreement.id,
        document: toAgreementDocumentV1(removed),
      }),
      agreementEvent("AgreementConsumerDocumentAdded", 1, {
        agreementId: agreement.id,
        document: toAgreementDocumentV1({ ...kept, prettyName: "renamed" }),
      }),
      agreementEvent("AgreementConsumerDocumentRemoved", 1, {
        agreementId: agreement.id,
        documentId: removed.id,
      }),
    ]);
    expect(
      state.entity?.consumerDocuments.map(({ id, prettyName }) => ({
        id,
        prettyName,
      }))
    ).toEqual([{ id: kept.id, prettyName: "renamed" }]);
  });

  it("V1: AgreementContractAdded sets the contract", () => {
    const contract = getMockAgreementDocument();
    const state = replay(applyAgreementEvent, emptyState(), [
      added,
      agreementEvent("AgreementContractAdded", 1, {
        agreementId: agreement.id,
        contract: toAgreementDocumentV1(contract),
      }),
    ]);
    expect(state.entity?.contract?.id).toBe(contract.id);
  });

  it("V1: AgreementDeleted marks the entity deleted", () => {
    const state = replay(applyAgreementEvent, emptyState(), [
      added,
      agreementEvent("AgreementDeleted", 1, { agreementId: agreement.id }),
    ]);
    expect(state).toMatchObject({
      deleted: true,
      entity: { id: agreement.id },
    });
  });

  it("V2: AgreementDeletedByRevokedDelegation marks the entity deleted", () => {
    const state = applyAgreementEvent(
      emptyState(),
      agreementEvent("AgreementDeletedByRevokedDelegation", 2, {
        agreement: toAgreementV2(agreement),
        delegationId: generateId(),
      })
    );
    expect(state).toMatchObject({
      deleted: true,
      entity: { id: agreement.id },
    });
  });
});

const purposeEvent = (
  type: string,
  eventVersion: 1 | 2,
  data: Record<string, unknown>
): PurposeEvent =>
  ({ type, event_version: eventVersion, data }) as PurposeEvent;

describe("purpose adapter", () => {
  const purpose = { ...getMockPurpose(), versions: [] };
  const created = purposeEvent("PurposeCreated", 1, {
    purpose: toPurposeV1(purpose),
  });

  it("V1: PurposeVersionCreated, Updated and Deleted upsert and remove versions by id", () => {
    const kept = getMockPurposeVersion();
    const removed = getMockPurposeVersion();
    const state = replay(applyPurposeEvent, emptyState(), [
      created,
      purposeEvent("PurposeVersionCreated", 1, {
        purposeId: purpose.id,
        version: toPurposeVersionV1(kept),
      }),
      purposeEvent("PurposeVersionCreated", 1, {
        purposeId: purpose.id,
        version: toPurposeVersionV1(removed),
      }),
      purposeEvent("PurposeVersionUpdated", 1, {
        purposeId: purpose.id,
        version: toPurposeVersionV1({ ...kept, dailyCalls: 42 }),
      }),
      purposeEvent("PurposeVersionDeleted", 1, {
        purposeId: purpose.id,
        versionId: removed.id,
      }),
    ]);
    expect(
      state.entity?.versions.map(({ id, dailyCalls }) => ({ id, dailyCalls }))
    ).toEqual([{ id: kept.id, dailyCalls: 42 }]);
  });

  it("V1: PurposeDeleted marks the entity deleted", () => {
    const state = replay(applyPurposeEvent, emptyState(), [
      created,
      purposeEvent("PurposeDeleted", 1, { purposeId: purpose.id }),
    ]);
    expect(state).toMatchObject({ deleted: true, entity: { id: purpose.id } });
  });

  it.each([
    "DraftPurposeDeleted",
    "WaitingForApprovalPurposeDeleted",
    "PurposeDeletedByRevokedDelegation",
  ])("V2: %s marks the entity deleted", (type) => {
    const state = applyPurposeEvent(
      emptyState(),
      purposeEvent(type, 2, {
        purpose: toPurposeV2(purpose),
        delegationId: generateId(),
      })
    );
    expect(state).toMatchObject({ deleted: true, entity: { id: purpose.id } });
  });
});

describe("attribute adapter", () => {
  it("replaces the attribute and follows the maintenance deletion flag", () => {
    const attribute = getMockAttribute();
    const events = [
      {
        type: "AttributeAdded",
        event_version: 1,
        data: { attribute: toAttributeV1(attribute) },
      },
      {
        type: "AttributeSubunitPropagationUpdated",
        event_version: 1,
        data: { attribute: toAttributeV1({ ...attribute, name: "renamed" }) },
      },
    ] as AttributeEvent[];
    expect(replay(applyAttributeEvent, emptyState(), events)).toMatchObject({
      deleted: false,
      entity: { id: attribute.id, name: "renamed" },
    });
  });
});

const authorizationEvent = (
  type: string,
  eventVersion: 1 | 2,
  data: Record<string, unknown>
): AuthorizationEvent =>
  ({ type, event_version: eventVersion, data }) as AuthorizationEvent;

describe("authorization adapter", () => {
  // Test keys: the encoded PEM says the key type.
  const isEc = (encodedPem: string): boolean => encodedPem === "EC";
  const apply = (
    state: AuthorizationState,
    event: AuthorizationEvent
  ): AuthorizationState => applyAuthorizationEvent(state, event, isEc);
  const client: Client = getMockClient();
  const clientAdded = authorizationEvent("ClientAdded", 1, {
    client: toClientV1(client),
  });
  const keysAdded = (...keys: Key[]): AuthorizationEvent =>
    authorizationEvent("KeysAdded", 1, {
      clientId: client.id,
      keys: keys.map((key) => ({ keyId: key.kid, value: toKeyV1(key) })),
    });
  const clientOf = (state: AuthorizationState): Client => {
    const entity = authorizationEntity(state);
    if (entity?.kind !== "client") {
      throw new Error("Not a client");
    }
    return entity.client;
  };

  it("V1: KeysAdded adds the keys except the EC ones, kept apart from the V1 client", () => {
    const rsa = { ...getMockKey(), encodedPem: "RSA" };
    const ec = { ...getMockKey(), encodedPem: "EC" };
    const userId = generateId();
    const state = replay(apply, emptyAuthorizationState(), [
      clientAdded,
      keysAdded(rsa, ec),
      // A V1 event with the complete client does not reset the keys.
      authorizationEvent("UserAdded", 1, {
        client: toClientV1(client),
        userId,
      }),
      authorizationEvent("RelationshipAdded", 1, {
        client: toClientV1(client),
        relationshipId: generateId(),
      }),
    ]);
    expect(clientOf(state).keys.map(({ kid }) => kid)).toEqual([rsa.kid]);
    expect(clientOf(state).users).toEqual([userId]);
  });

  it("V1: the client keys survive a later ClientAdded", () => {
    const rsa = { ...getMockKey(), encodedPem: "RSA" };
    const state = replay(apply, emptyAuthorizationState(), [
      clientAdded,
      keysAdded(rsa),
      clientAdded,
    ]);
    expect(clientOf(state).keys.map(({ kid }) => kid)).toEqual([rsa.kid]);
  });

  it("V1: KeyDeleted removes the key by kid, KeyRelationshipToUserMigrated sets its user", () => {
    const deleted = { ...getMockKey(), encodedPem: "RSA" };
    const migrated = { ...getMockKey(), encodedPem: "RSA" };
    const userId = generateId();
    const state = replay(apply, emptyAuthorizationState(), [
      clientAdded,
      keysAdded(deleted, migrated),
      authorizationEvent("KeyDeleted", 1, {
        clientId: client.id,
        keyId: deleted.kid,
        deactivationTimestamp: new Date().toISOString(),
      }),
      authorizationEvent("KeyRelationshipToUserMigrated", 1, {
        clientId: client.id,
        keyId: migrated.kid,
        userId,
      }),
    ]);
    expect(
      clientOf(state).keys.map(({ kid, userId }) => ({ kid, userId }))
    ).toEqual([{ kid: migrated.kid, userId }]);
  });

  it("V1: ClientPurposeAdded, ClientPurposeRemoved, UserAdded and UserRemoved are incremental", () => {
    const [kept, removed] = [generateId(), generateId()];
    const [keptUser, removedUser] = [generateId(), generateId()];
    const purposeAdded = (purposeId: string): AuthorizationEvent =>
      authorizationEvent("ClientPurposeAdded", 1, {
        clientId: client.id,
        statesChain: { id: generateId(), purpose: { purposeId } },
      });
    const state = replay(apply, emptyAuthorizationState(), [
      clientAdded,
      purposeAdded(kept),
      purposeAdded(removed),
      authorizationEvent("ClientPurposeRemoved", 1, {
        clientId: client.id,
        purposeId: removed,
      }),
      authorizationEvent("UserAdded", 1, {
        client: toClientV1(client),
        userId: keptUser,
      }),
      authorizationEvent("UserAdded", 1, {
        client: toClientV1(client),
        userId: removedUser,
      }),
      authorizationEvent("UserRemoved", 1, {
        client: toClientV1(client),
        userId: removedUser,
      }),
      authorizationEvent("RelationshipRemoved", 1, {
        clientId: client.id,
        relationshipId: generateId(),
      }),
    ]);
    expect(clientOf(state).purposes).toEqual([kept]);
    expect(clientOf(state).users).toEqual([keptUser]);
  });

  it("V1: ClientDeleted marks the entity deleted and keeps the keys", () => {
    const rsa = { ...getMockKey(), encodedPem: "RSA" };
    const state = replay(apply, emptyAuthorizationState(), [
      clientAdded,
      keysAdded(rsa),
      authorizationEvent("ClientDeleted", 1, { clientId: client.id }),
    ]);
    expect(state.deleted).toBe(true);
    expect(clientOf(state).keys.map(({ kid }) => kid)).toEqual([rsa.kid]);
  });

  it("V2: a complete client replaces the keys accumulated from V1", () => {
    const v1Key = { ...getMockKey(), encodedPem: "RSA" };
    const v2Key = getMockKey();
    const state = replay(apply, emptyAuthorizationState(), [
      clientAdded,
      keysAdded(v1Key),
      authorizationEvent("ClientKeyAdded", 2, {
        client: toClientV2({ ...client, keys: [v2Key] }),
        kid: v2Key.kid,
      }),
    ]);
    expect(clientOf(state).keys.map(({ kid }) => kid)).toEqual([v2Key.kid]);
  });

  it("V2: the kind of entity comes from the first event", () => {
    const keychain = getMockProducerKeychain();
    const state = applyAuthorizationEvent(
      emptyAuthorizationState(),
      authorizationEvent("ProducerKeychainAdded", 2, {
        producerKeychain: toProducerKeychainV2(keychain),
      })
    );
    expect(authorizationEntity(state)).toMatchObject({
      kind: "producerKeychain",
      producerKeychain: { id: keychain.id },
    });
    expect(() =>
      applyAuthorizationEvent(
        state,
        authorizationEvent("ClientDeleted", 2, {
          client: toClientV2(client),
          clientId: client.id,
        })
      )
    ).toThrowError(StateAdapterError);
  });

  it("V2: ProducerKeychainDeleted marks the entity deleted", () => {
    const keychain = getMockProducerKeychain();
    const state = applyAuthorizationEvent(
      emptyAuthorizationState(),
      authorizationEvent("ProducerKeychainDeleted", 2, {
        producerKeychain: toProducerKeychainV2(keychain),
        producerKeychainId: keychain.id,
      })
    );
    expect(state.deleted).toBe(true);
  });

  it("recognizes EC keys as the V1 writers do", () => {
    const encode = (type: "ec" | "rsa"): string => {
      const { publicKey } =
        type === "ec"
          ? generateKeyPairSync("ec", { namedCurve: "P-256" })
          : generateKeyPairSync("rsa", { modulusLength: 2048 });
      return Buffer.from(
        publicKey.export({ type: "spki", format: "pem" })
      ).toString("base64");
    };
    expect(isEcKey(encode("ec"))).toBe(true);
    expect(isEcKey(encode("rsa"))).toBe(false);
  });
});
