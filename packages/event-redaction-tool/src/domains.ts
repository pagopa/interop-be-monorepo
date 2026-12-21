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
  entityWithClientKeys,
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

export type DecodedEvent = {
  version: number;
  type: string;
  eventVersion: number;
  messageType: IMessageType<object>;
  data: object;
};

export type EncodableEvent = {
  type: string;
  eventVersion: number;
  messageType: IMessageType<object>;
  data: object;
};

type StateAtHead = {
  entityKind: EntityKind;
  entityId: string;
  entity: unknown;
  deleted: boolean;
  toMaintenance: (remediationId: string) => EncodableEvent;
};

type CodecsByVersionAndType = ReadonlyMap<string, IMessageType<object>>;

export type Domain = {
  name: DomainName;
  codecs: CodecsByVersionAndType;
  maintenanceEventTypes: ReadonlySet<string>;
  reconstructStateAtHead: (events: readonly DecodedEvent[]) => StateAtHead;
};

export const codecKey = (eventVersion: number, type: string): string =>
  `${eventVersion}:${type}`;

type EventUnion = z.ZodDiscriminatedUnion<
  "type",
  Array<z.ZodObject<{ type: z.ZodLiteral<string> } & z.ZodRawShape>>
>;

const conventionalMessageName = (type: string, eventVersion: number): string =>
  `${type}V${eventVersion}`;

function buildCodecs(
  unions: Array<{ eventVersion: number; union: EventUnion }>,
  expectedProtoPackages: readonly string[],
  messageNamesOutsideConvention: Record<string, string> = {}
): Map<string, IMessageType<object>> {
  const generated = models as unknown as Record<string, unknown>;
  return new Map(
    unions.flatMap(({ eventVersion, union }) =>
      union.options.map((option) => {
        const type = option.shape.type.value;
        const messageName =
          messageNamesOutsideConvention[codecKey(eventVersion, type)] ??
          conventionalMessageName(type, eventVersion);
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
          !expectedProtoPackages.includes(typePackage)
        ) {
          throw new Error(`No codec for ${type} v${eventVersion}`);
        }
        return [codecKey(eventVersion, type), messageType] as const;
      })
    )
  );
}

const asUnion = (union: unknown): EventUnion => union as EventUnion;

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
    maintenanceEventTypes: maintenanceTypesOf(params.codecs),
    reconstructStateAtHead: (events) => {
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

const maintenanceV1 = <T extends object>(
  type: string,
  messageType: IMessageType<T>,
  data: T
): EncodableEvent => ({
  type,
  eventVersion: 1,
  messageType: messageType as IMessageType<object>,
  data,
});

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
  maintenance: (attribute, remediationId, deleted) =>
    maintenanceV1(
      "MaintenanceAttributeRemediated",
      MaintenanceAttributeRemediatedV1,
      { remediationId, attribute: toAttributeV1(attribute), deleted }
    ),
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
  maintenanceEventTypes: maintenanceTypesOf(authorizationCodecs),
  reconstructStateAtHead: (events) => {
    const state = lastState<AuthorizationState>(
      events,
      emptyAuthorizationState(),
      (s, event) =>
        applyAuthorizationEvent(s, asDomainEvent<AuthorizationEvent>(event))
    );
    const entity = entityWithClientKeys(state);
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
