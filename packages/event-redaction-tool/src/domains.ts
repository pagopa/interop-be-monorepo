import { IMessageType } from "@protobuf-ts/runtime";
import * as models from "pagopa-interop-models";
import {
  AgreementEventV1,
  AgreementEventV2,
  AttributeEvent,
  AuthorizationEvent,
  AuthorizationEventV1,
  AuthorizationEventV2,
  DelegationEventV2,
  EServiceEventV1,
  EServiceEventV2,
  EServiceTemplateEventV2,
  MaintenanceAgreementRemediatedV2,
  MaintenanceAttributeRemediatedV1,
  MaintenanceClientRemediatedV2,
  MaintenanceDelegationRemediatedV2,
  MaintenanceEServiceRemediatedV2,
  MaintenanceEServiceTemplateRemediatedV2,
  MaintenanceProducerKeychainRemediatedV2,
  MaintenancePurposeRemediatedV2,
  MaintenancePurposeTemplateRemediatedV2,
  PurposeEventV1,
  PurposeEventV2,
  PurposeTemplateEventV2,
  toAgreementV2,
  toAttributeV1,
  toClientV2,
  toDelegationV2,
  toEServiceTemplateV2,
  toEServiceV2,
  toProducerKeychainV2,
  toPurposeTemplateV2,
  toPurposeV2,
} from "pagopa-interop-models";
import { z } from "zod";

import { applyAgreementEvent } from "./adapters/agreementAdapter.js";
import { applyAttributeEvent } from "./adapters/attributeAdapter.js";
import {
  applyAuthorizationEvent,
  authorizationEntity,
  AuthorizationState,
  emptyAuthorizationState,
} from "./adapters/authorizationAdapter.js";
import { applyDelegationEvent } from "./adapters/delegationAdapter.js";
import { applyEServiceEvent } from "./adapters/eserviceAdapter.js";
import { applyEServiceTemplateEvent } from "./adapters/eserviceTemplateAdapter.js";
import { applyPurposeEvent } from "./adapters/purposeAdapter.js";
import { applyPurposeTemplateEvent } from "./adapters/purposeTemplateAdapter.js";
import {
  emptyState,
  EntityState,
  StateAdapterError,
} from "./adapters/state.js";
import { EventStoreSchemasConfig } from "./config/config.js";

type DomainName = keyof EventStoreSchemasConfig;

export type EntityKind =
  | "eservice"
  | "agreement"
  | "purpose"
  | "attribute"
  | "client"
  | "producerKeychain"
  | "delegation"
  | "eserviceTemplate"
  | "purposeTemplate";

/** An event decoded with its codec, as stored at a version of a stream. */
export type DecodedEvent = {
  version: number;
  type: string;
  eventVersion: number;
  messageType: IMessageType<object>;
  data: object;
};

/** An event ready to be stored: type, event version and payload. */
export type EncodableEvent = {
  type: string;
  eventVersion: number;
  messageType: IMessageType<object>;
  data: object;
};

/** The state of an entity at the head of its stream. */
type Reconstruction = {
  entityKind: EntityKind;
  entityId: string;
  /** The domain model of the entity, as the read models store it. */
  entity: unknown;
  deleted: boolean;
  toMaintenance: (remediationId: string) => EncodableEvent;
};

export type Domain = {
  name: DomainName;
  /** Event types and versions in the domain union, with their codec. */
  codecs: ReadonlyMap<string, IMessageType<object>>;
  /** The maintenance event types, to recognize them in the streams. */
  maintenanceTypes: ReadonlySet<string>;
  /** The state at the last event; throws StateAdapterError on bad streams. */
  reconstruct: (events: readonly DecodedEvent[]) => Reconstruction;
};

export const codecKey = (eventVersion: number, type: string): string =>
  `${eventVersion}:${type}`;

type EventUnion = z.ZodDiscriminatedUnion<
  "type",
  Array<z.ZodObject<{ type: z.ZodLiteral<string> } & z.ZodRawShape>>
>;

/**
 * Builds the codecs of a domain from its zod unions: the generated message
 * of event `<type>` at version `<n>` is named `<type>V<n>` by convention.
 * The packages expected for the domain guard against homonyms.
 */
function buildCodecs(
  unions: Array<{ eventVersion: number; union: EventUnion }>,
  packages: readonly string[],
  aliases: Record<string, string> = {}
): Map<string, IMessageType<object>> {
  const generated = models as unknown as Record<string, unknown>;
  return new Map(
    unions.flatMap(({ eventVersion, union }) =>
      union.options.map((option) => {
        const type = option.shape.type.value;
        const messageName =
          aliases[codecKey(eventVersion, type)] ?? `${type}V${eventVersion}`;
        const messageType = generated[messageName] as
          | IMessageType<object>
          | undefined;
        const typePackage = messageType?.typeName.substring(
          0,
          messageType.typeName.lastIndexOf(".")
        );
        if (
          messageType === undefined ||
          typePackage === undefined ||
          !packages.includes(typePackage)
        ) {
          throw new Error(`No codec for ${type} v${eventVersion}`);
        }
        return [codecKey(eventVersion, type), messageType] as const;
      })
    )
  );
}

const asUnion = (union: unknown): EventUnion => union as EventUnion;

/** The events of a stream as the domain union, to apply the adapters. */
const asDomainEvent = <T>({ type, eventVersion, data }: DecodedEvent): T =>
  ({ type, event_version: eventVersion, data }) as T;

function lastState<S>(
  events: readonly DecodedEvent[],
  initial: S,
  apply: (state: S, event: DecodedEvent) => S
): S {
  return events.reduce(apply, initial);
}

function requireEntityAtHead<E>(state: EntityState<E>): E {
  if (state.entity === undefined) {
    throw new StateAdapterError("No complete state in the stream");
  }
  return state.entity;
}

function maintenanceTypesOf(codecs: ReadonlyMap<string, unknown>): Set<string> {
  return new Set(
    [...codecs.keys()]
      .map((key) => key.substring(key.indexOf(":") + 1))
      .filter(
        (type) => type.startsWith("Maintenance") && type.endsWith("Remediated")
      )
  );
}

function simpleDomain<E extends { id: string }, D>(params: {
  name: DomainName;
  entityKind: EntityKind;
  codecs: Map<string, IMessageType<object>>;
  apply: (state: EntityState<E>, event: D) => EntityState<E>;
  maintenance: (
    entity: E,
    remediationId: string,
    deleted: boolean
  ) => EncodableEvent;
}): Domain {
  return {
    name: params.name,
    codecs: params.codecs,
    maintenanceTypes: maintenanceTypesOf(params.codecs),
    reconstruct: (events) => {
      const state = lastState(events, emptyState<E>(), (s, event) =>
        params.apply(s, asDomainEvent<D>(event))
      );
      const entity = requireEntityAtHead(state);
      return {
        entityKind: params.entityKind,
        entityId: entity.id,
        entity,
        deleted: state.deleted,
        toMaintenance: (remediationId) =>
          params.maintenance(entity, remediationId, state.deleted),
      };
    },
  };
}

const maintenanceV2 = <T extends object>(
  type: string,
  messageType: IMessageType<T>,
  data: T
): EncodableEvent => ({
  type,
  eventVersion: 2,
  messageType: messageType as IMessageType<object>,
  data,
});

export const eserviceDomain = simpleDomain({
  name: "eservice",
  entityKind: "eservice",
  codecs: buildCodecs(
    [
      { eventVersion: 1, union: asUnion(EServiceEventV1) },
      { eventVersion: 2, union: asUnion(EServiceEventV2) },
    ],
    ["eservice", "eservice.v2"],
    {
      // The only event whose message does not follow the convention.
      [codecKey(2, "EServiceDescriptorRestoredToDraftByRevokedDelegation")]:
        "EServiceDescriptorUpdatedByRevokedDelegationV2",
    }
  ),
  apply: applyEServiceEvent,
  maintenance: (eservice, remediationId, deleted) =>
    maintenanceV2(
      "MaintenanceEServiceRemediated",
      MaintenanceEServiceRemediatedV2,
      { remediationId, eservice: toEServiceV2(eservice), deleted }
    ),
});

export const agreementDomain = simpleDomain({
  name: "agreement",
  entityKind: "agreement",
  codecs: buildCodecs(
    [
      { eventVersion: 1, union: asUnion(AgreementEventV1) },
      { eventVersion: 2, union: asUnion(AgreementEventV2) },
    ],
    ["agreement", "agreement.v2"]
  ),
  apply: applyAgreementEvent,
  maintenance: (agreement, remediationId, deleted) =>
    maintenanceV2(
      "MaintenanceAgreementRemediated",
      MaintenanceAgreementRemediatedV2,
      { remediationId, agreement: toAgreementV2(agreement), deleted }
    ),
});

export const purposeDomain = simpleDomain({
  name: "purpose",
  entityKind: "purpose",
  codecs: buildCodecs(
    [
      { eventVersion: 1, union: asUnion(PurposeEventV1) },
      { eventVersion: 2, union: asUnion(PurposeEventV2) },
    ],
    ["purpose", "purpose.v2"]
  ),
  apply: applyPurposeEvent,
  maintenance: (purpose, remediationId, deleted) =>
    maintenanceV2(
      "MaintenancePurposeRemediated",
      MaintenancePurposeRemediatedV2,
      { remediationId, purpose: toPurposeV2(purpose), deleted }
    ),
});

export const attributeDomain = simpleDomain({
  name: "attribute",
  entityKind: "attribute",
  codecs: buildCodecs(
    [{ eventVersion: 1, union: asUnion(AttributeEvent) }],
    ["attribute"]
  ),
  apply: applyAttributeEvent,
  // Attribute has only V1 events: its maintenance is V1 too.
  maintenance: (attribute, remediationId, deleted) => ({
    type: "MaintenanceAttributeRemediated",
    eventVersion: 1,
    messageType: MaintenanceAttributeRemediatedV1 as IMessageType<object>,
    data: { remediationId, attribute: toAttributeV1(attribute), deleted },
  }),
});

export const delegationDomain = simpleDomain({
  name: "delegation",
  entityKind: "delegation",
  codecs: buildCodecs(
    [{ eventVersion: 2, union: asUnion(DelegationEventV2) }],
    ["delegation.v2"]
  ),
  apply: applyDelegationEvent,
  maintenance: (delegation, remediationId, deleted) =>
    maintenanceV2(
      "MaintenanceDelegationRemediated",
      MaintenanceDelegationRemediatedV2,
      { remediationId, delegation: toDelegationV2(delegation), deleted }
    ),
});

export const eserviceTemplateDomain = simpleDomain({
  name: "eserviceTemplate",
  entityKind: "eserviceTemplate",
  codecs: buildCodecs(
    [{ eventVersion: 2, union: asUnion(EServiceTemplateEventV2) }],
    ["eservice.template.v2"]
  ),
  apply: applyEServiceTemplateEvent,
  maintenance: (eserviceTemplate, remediationId, deleted) =>
    maintenanceV2(
      "MaintenanceEServiceTemplateRemediated",
      MaintenanceEServiceTemplateRemediatedV2,
      {
        remediationId,
        eserviceTemplate: toEServiceTemplateV2(eserviceTemplate),
        deleted,
      }
    ),
});

export const purposeTemplateDomain = simpleDomain({
  name: "purposeTemplate",
  entityKind: "purposeTemplate",
  codecs: buildCodecs(
    [{ eventVersion: 2, union: asUnion(PurposeTemplateEventV2) }],
    ["purpose.template.v2"]
  ),
  apply: applyPurposeTemplateEvent,
  maintenance: (purposeTemplate, remediationId, deleted) =>
    maintenanceV2(
      "MaintenancePurposeTemplateRemediated",
      MaintenancePurposeTemplateRemediatedV2,
      {
        remediationId,
        purposeTemplate: toPurposeTemplateV2(purposeTemplate),
        deleted,
      }
    ),
});

const authorizationCodecs = buildCodecs(
  [
    { eventVersion: 1, union: asUnion(AuthorizationEventV1) },
    { eventVersion: 2, union: asUnion(AuthorizationEventV2) },
  ],
  ["authorization", "authorization.v2"]
);

export const authorizationDomain: Domain = {
  name: "authorization",
  codecs: authorizationCodecs,
  maintenanceTypes: maintenanceTypesOf(authorizationCodecs),
  reconstruct: (events) => {
    const state = lastState<AuthorizationState>(
      events,
      emptyAuthorizationState(),
      (s, event) =>
        applyAuthorizationEvent(s, asDomainEvent<AuthorizationEvent>(event))
    );
    const entity = authorizationEntity(state);
    if (entity === undefined) {
      throw new StateAdapterError("No complete state in the stream");
    }
    const { deleted } = state;
    return entity.kind === "client"
      ? {
          entityKind: "client",
          entityId: entity.client.id,
          entity: entity.client,
          deleted,
          toMaintenance: (remediationId) =>
            maintenanceV2(
              "MaintenanceClientRemediated",
              MaintenanceClientRemediatedV2,
              { remediationId, client: toClientV2(entity.client), deleted }
            ),
        }
      : {
          entityKind: "producerKeychain",
          entityId: entity.producerKeychain.id,
          entity: entity.producerKeychain,
          deleted,
          toMaintenance: (remediationId) =>
            maintenanceV2(
              "MaintenanceProducerKeychainRemediated",
              MaintenanceProducerKeychainRemediatedV2,
              {
                remediationId,
                producerKeychain: toProducerKeychainV2(entity.producerKeychain),
                deleted,
              }
            ),
        };
  },
};

export const allDomains: readonly Domain[] = [
  eserviceDomain,
  agreementDomain,
  purposeDomain,
  attributeDomain,
  authorizationDomain,
  delegationDomain,
  eserviceTemplateDomain,
  purposeTemplateDomain,
];
