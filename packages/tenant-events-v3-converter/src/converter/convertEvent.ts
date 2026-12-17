import {
  ContactId,
  Tenant,
  TenantEventV1,
  TenantEventV2,
  TenantEventV3,
  TenantMail,
  TenantMigrationSourceMailKindV3,
  TenantMigrationSourceV3,
  TenantV1,
  TenantV2,
  TenantV3,
  fromTenantKindV2,
  fromTenantV1,
  fromTenantV2,
  tenantEventToBinaryDataV3,
  tenantMailKind,
  toTenantKindV3,
  toTenantV3,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  ConversionErrorCode,
  TenantEventsV3ConverterError,
  conversionBlocked,
  conversionErrorCode,
} from "../model/errors.js";
import { SourceEvent, StreamState, TargetEvent } from "../model/events.js";

type ConversionDeps = {
  /** Stores the address in the contact DB and returns the new reference. */
  createContact: (email: string) => Promise<ContactId>;
  /** The V3 already persisted for this source event, if any. */
  existing: TargetEvent | undefined;
};

type ConversionResult = {
  event: TargetEvent;
  state: StreamState;
  contactCreated: boolean;
  reused: boolean;
};

type DecodedSource =
  | { version: 1; event: TenantEventV1 }
  | { version: 2; event: TenantEventV2 };

type AppliedSource = {
  snapshot: Tenant;
  deleted: boolean;
  removedSelfcareId?: string;
};

type ContactTransition = "none" | "unchanged" | "set" | "removed";

type BuiltEvent = { type: string; data: Uint8Array };

export async function convertEvent(
  prev: StreamState | undefined,
  source: SourceEvent,
  deps: ConversionDeps
): Promise<ConversionResult> {
  const fail = (
    code: ConversionErrorCode,
    detail: string
  ): TenantEventsV3ConverterError =>
    conversionBlocked(code, source.sequenceNum, source.streamId, detail);

  checkContinuity(prev, source, fail);

  const decoded = decodeSource(source, fail);
  const applied = applySource(prev?.tenant, decoded, source, fail);

  const prevContact = prev?.contact;
  const nextMail = currentContactMail(applied.snapshot, fail);
  const existingContactId = deps.existing
    ? targetContactId(deps.existing, fail)
    : undefined;

  // The contact is unchanged only if both its createdAt and its address
  // match: an update can replace the address keeping the createdAt (e.g.
  // MaintenanceTenantUpdated, whose mails come from the request).
  const prevMail = prev?.tenant
    ? currentContactMail(prev.tenant, fail)
    : undefined;
  const transition: ContactTransition = !nextMail
    ? prevContact
      ? "removed"
      : "none"
    : prevContact &&
        prevContact.createdAt === nextMail.createdAt.getTime() &&
        prevMail?.address === nextMail.address
      ? "unchanged"
      : "set";

  // eslint-disable-next-line functional/no-let
  let contactCreated = false;
  const contactId = await match(transition)
    .with("none", "removed", () => Promise.resolve(undefined))
    .with("unchanged", () => Promise.resolve(prevContact?.id))
    .with("set", async () => {
      if (deps.existing) {
        // The V3 was already persisted: reuse its reference, never create a
        // second contact for the same source event.
        if (!existingContactId) {
          throw fail(
            conversionErrorCode.missingTargetContactId,
            "the persisted V3 has no contactId where one is expected"
          );
        }
        return existingContactId;
      }
      contactCreated = true;
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      return deps.createContact(nextMail!.address);
    })
    .exhaustive();

  const tenantV3 = toMigratedTenantV3(applied.snapshot, contactId);
  const built = buildTargetEvent(
    decoded,
    source,
    applied,
    tenantV3,
    transition,
    prevContact?.id
  );

  const event: TargetEvent = {
    sequenceNum: source.sequenceNum,
    streamId: source.streamId,
    version: source.version,
    correlationId: source.correlationId,
    logDate: source.logDate,
    eventVersion: 3,
    type: built.type,
    data: built.data,
  };

  if (deps.existing) {
    checkSameTarget(deps.existing, event, fail);
  }

  const state: StreamState = applied.deleted
    ? { lastVersion: source.version, tenant: undefined, contact: undefined }
    : {
        lastVersion: source.version,
        tenant: applied.snapshot,
        contact:
          nextMail && contactId
            ? { id: contactId, createdAt: nextMail.createdAt.getTime() }
            : undefined,
      };

  return { event, state, contactCreated, reused: deps.existing !== undefined };
}

function checkContinuity(
  prev: StreamState | undefined,
  source: SourceEvent,
  fail: (
    code: ConversionErrorCode,
    detail: string
  ) => TenantEventsV3ConverterError
): void {
  const expected = prev ? prev.lastVersion + 1 : 0;
  if (source.version !== expected) {
    throw fail(
      conversionErrorCode.versionGap,
      `expected version ${expected}, found ${source.version}`
    );
  }
}

function decodeSource(
  source: SourceEvent,
  fail: (
    code: ConversionErrorCode,
    detail: string
  ) => TenantEventsV3ConverterError
): DecodedSource {
  const raw = {
    type: source.type,
    event_version: source.eventVersion,
    data: source.data,
  };
  // A truncated protobuf payload makes the decoding throw instead of failing
  // the parse: both become a conversion anomaly.
  try {
    if (source.eventVersion === 1) {
      const parsed = TenantEventV1.safeParse(raw);
      if (parsed.success) {
        return { version: 1, event: parsed.data };
      }
    }
    if (source.eventVersion === 2) {
      const parsed = TenantEventV2.safeParse(raw);
      if (parsed.success) {
        return { version: 2, event: parsed.data };
      }
    }
  } catch {
    // Handled below, without the error message, which could carry the payload.
  }
  throw fail(
    conversionErrorCode.unsupportedEvent,
    `cannot decode ${source.type} v${source.eventVersion}`
  );
}

function applySource(
  prevTenant: Tenant | undefined,
  decoded: DecodedSource,
  source: SourceEvent,
  fail: (
    code: ConversionErrorCode,
    detail: string
  ) => TenantEventsV3ConverterError
): AppliedSource {
  const requirePrev = (): Tenant => {
    if (!prevTenant) {
      throw fail(
        conversionErrorCode.missingState,
        `${source.type} without a previous state of the tenant`
      );
    }
    return prevTenant;
  };
  const checkTenantId = (tenantId: string | undefined): void => {
    if (tenantId !== source.streamId) {
      throw fail(
        conversionErrorCode.tenantIdMismatch,
        `${source.type} refers to a tenant other than the stream`
      );
    }
  };
  const fromV1 = (tenant: TenantV1 | undefined): Tenant => {
    if (!tenant) {
      throw fail(conversionErrorCode.missingTenant, "no tenant in payload");
    }
    const converted = fromTenantV1(tenant);
    checkTenantId(converted.id);
    return converted;
  };
  const fromV2 = (tenant: TenantV2 | undefined): Tenant => {
    if (!tenant) {
      throw fail(conversionErrorCode.missingTenant, "no tenant in payload");
    }
    const converted = fromTenantV2(tenant);
    checkTenantId(converted.id);
    return converted;
  };

  if (decoded.version === 1) {
    return match(decoded.event)
      .with({ type: "TenantCreated" }, ({ data }) => {
        if (prevTenant) {
          throw fail(
            conversionErrorCode.unexpectedCreation,
            "TenantCreated on a tenant that already exists"
          );
        }
        return { snapshot: fromV1(data.tenant), deleted: false };
      })
      .with({ type: "TenantUpdated" }, ({ data }) => {
        requirePrev();
        return { snapshot: fromV1(data.tenant), deleted: false };
      })
      .with({ type: "SelfcareMappingCreated" }, ({ data }) => {
        checkTenantId(data.tenantId);
        return {
          snapshot: { ...requirePrev(), selfcareId: data.selfcareId },
          deleted: false,
        };
      })
      .with({ type: "SelfcareMappingDeleted" }, ({ data }) => ({
        // The V1 payload has only the selfcareId: the event is attributed to
        // the stream tenant, whose state does not change.
        snapshot: requirePrev(),
        deleted: false,
        removedSelfcareId: data.selfcareId,
      }))
      .with(
        { type: "TenantMailAdded" },
        { type: "TenantMailDeleted" },
        ({ data }) => {
          checkTenantId(data.tenantId);
          requirePrev();
          return { snapshot: fromV1(data.tenant), deleted: false };
        }
      )
      .with({ type: "TenantDeleted" }, ({ data }) => {
        checkTenantId(data.tenantId);
        return { snapshot: requirePrev(), deleted: true };
      })
      .exhaustive();
  }

  const event = decoded.event;
  if (event.type === "MaintenanceTenantDeleted") {
    checkTenantId(event.data.tenantId);
  }
  if (event.type === "TenantOnboarded") {
    if (prevTenant) {
      throw fail(
        conversionErrorCode.unexpectedCreation,
        "TenantOnboarded on a tenant that already exists"
      );
    }
  } else {
    requirePrev();
  }
  return {
    snapshot: fromV2(event.data.tenant),
    deleted: event.type === "MaintenanceTenantDeleted",
  };
}

/**
 * The current contact is the CONTACT_EMAIL with the latest createdAt. Two
 * different addresses with the same createdAt cannot be ordered: the stream
 * is blocked instead of picking one.
 */
function currentContactMail(
  tenant: Tenant,
  fail: (
    code: ConversionErrorCode,
    detail: string
  ) => TenantEventsV3ConverterError
): TenantMail | undefined {
  const contacts = tenant.mails.filter(
    (mail) => mail.kind === tenantMailKind.ContactEmail
  );
  if (contacts.length === 0) {
    return undefined;
  }
  const latest = contacts.reduce((a, b) =>
    b.createdAt.getTime() > a.createdAt.getTime() ? b : a
  );
  const tied = contacts.filter(
    (mail) => mail.createdAt.getTime() === latest.createdAt.getTime()
  );
  if (new Set(tied.map((mail) => mail.address)).size > 1) {
    throw fail(
      conversionErrorCode.contactTie,
      "two contact emails share the latest createdAt"
    );
  }
  return latest;
}

function toMigratedTenantV3(
  tenant: Tenant,
  contactId: ContactId | undefined
): TenantV3 {
  // Absent fields are omitted: in proto3 they travel as default values.
  return toTenantV3({
    ...tenant,
    mails: [],
    contactId,
    selfcareId: tenant.selfcareId ?? "",
    onboardedAt: tenant.onboardedAt ?? new Date(0),
  });
}

function toMigrationSource(
  source: SourceEvent,
  applied: AppliedSource
): TenantMigrationSourceV3 {
  return {
    eventType: source.type,
    eventVersion: source.eventVersion,
    mails: applied.snapshot.mails.map((mail) => ({
      kind:
        mail.kind === tenantMailKind.ContactEmail
          ? TenantMigrationSourceMailKindV3.CONTACT_EMAIL
          : TenantMigrationSourceMailKindV3.DIGITAL_ADDRESS,
      createdAt: BigInt(mail.createdAt.getTime()),
    })),
    removedSelfcareId: applied.removedSelfcareId,
  };
}

function v3(event: TenantEventV3): BuiltEvent {
  return { type: event.type, data: tenantEventToBinaryDataV3(event) };
}

// eslint-disable-next-line max-params
function buildTargetEvent(
  decoded: DecodedSource,
  source: SourceEvent,
  applied: AppliedSource,
  tenant: TenantV3,
  transition: ContactTransition,
  removedContactId: ContactId | undefined
): BuiltEvent {
  const migrationSource = toMigrationSource(source, applied);

  if (decoded.version === 1) {
    return match(decoded.event)
      .with({ type: "TenantCreated" }, () =>
        v3({
          event_version: 3,
          type: "LegacyTenantCreated",
          data: { tenant, migrationSource },
        })
      )
      .with({ type: "TenantUpdated" }, () =>
        v3({
          event_version: 3,
          type: "LegacyTenantUpdated",
          data: { tenant, migrationSource },
        })
      )
      .with({ type: "TenantDeleted" }, ({ data }) =>
        v3({
          event_version: 3,
          type: "LegacyTenantDeleted",
          data: { tenantId: data.tenantId, tenant, migrationSource },
        })
      )
      .with({ type: "SelfcareMappingCreated" }, ({ data }) =>
        v3({
          event_version: 3,
          type: "LegacyTenantSelfcareMappingCreated",
          data: { selfcareId: data.selfcareId, tenant, migrationSource },
        })
      )
      .with({ type: "SelfcareMappingDeleted" }, () =>
        v3({
          event_version: 3,
          type: "LegacyTenantSelfcareMappingDeleted",
          data: { tenant, migrationSource },
        })
      )
      .with({ type: "TenantMailAdded" }, () =>
        v3({
          event_version: 3,
          type: "LegacyTenantMailAdded",
          data: { tenant, migrationSource },
        })
      )
      .with({ type: "TenantMailDeleted" }, () =>
        v3({
          event_version: 3,
          type: "LegacyTenantMailDeleted",
          data: { tenant, migrationSource },
        })
      )
      .exhaustive();
  }

  return match(decoded.event)
    .with({ type: "TenantMailAdded" }, () =>
      transition === "set"
        ? v3({
            event_version: 3,
            type: "TenantContactAdded",
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            data: { contactId: tenant.contactId!, tenant },
          })
        : v3({
            event_version: 3,
            type: "LegacyTenantMailAdded",
            data: { tenant, migrationSource },
          })
    )
    .with({ type: "TenantMailDeleted" }, () =>
      transition === "removed" && removedContactId
        ? v3({
            event_version: 3,
            type: "TenantContactDeleted",
            data: { contactId: removedContactId, tenant },
          })
        : v3({
            event_version: 3,
            type: "LegacyTenantMailDeleted",
            data: { tenant, migrationSource },
          })
    )
    .with({ type: "TenantOnboarded" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantOnboardDetailsUpdated" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "MaintenanceTenantUpdated" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "MaintenanceTenantPromotedToCertifier" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantDelegatedProducerFeatureAdded" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantDelegatedProducerFeatureRemoved" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantDelegatedConsumerFeatureAdded" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantDelegatedConsumerFeatureRemoved" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantRemoteIdAssigned" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "MaintenanceTenantRemoteIdDeleted" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantCertifiedAttributeAssigned" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "TenantCertifiedAttributeRevoked" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with(
      { type: "TenantCertifiedDiscreteAttributeAssigned" },
      ({ type, data }) =>
        v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with(
      { type: "TenantCertifiedDiscreteAttributeRevoked" },
      ({ type, data }) =>
        v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with(
      { type: "TenantCertifiedDiscreteAttributeUpdated" },
      ({ type, data }) =>
        v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "TenantDeclaredAttributeAssigned" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "TenantDeclaredAttributeRevoked" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "TenantVerifiedAttributeAssigned" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "TenantVerifiedAttributeRevoked" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with(
      { type: "TenantVerifiedAttributeExpirationUpdated" },
      ({ type, data }) =>
        v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with(
      { type: "TenantVerifiedAttributeExtensionUpdated" },
      ({ type, data }) =>
        v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "MaintenanceTenantDeleted" }, ({ type, data }) =>
      v3({ event_version: 3, type, data: { ...data, tenant } })
    )
    .with({ type: "TenantParentUpdated" }, ({ type }) =>
      v3({ event_version: 3, type, data: { tenant } })
    )
    .with({ type: "TenantKindUpdated" }, ({ type, data }) =>
      v3({
        event_version: 3,
        type,
        data: {
          oldKind:
            data.oldKind !== undefined
              ? toTenantKindV3(fromTenantKindV2(data.oldKind))
              : undefined,
          tenant,
        },
      })
    )
    .exhaustive();
}

function safeDecodeTarget(
  raw: unknown
): ReturnType<typeof TenantEventV3.safeParse> | undefined {
  // A truncated protobuf payload makes the decoding throw.
  try {
    return TenantEventV3.safeParse(raw);
  } catch {
    return undefined;
  }
}

function targetContactId(
  existing: TargetEvent,
  fail: (
    code: ConversionErrorCode,
    detail: string
  ) => TenantEventsV3ConverterError
): ContactId | undefined {
  const raw = { type: existing.type, event_version: 3, data: existing.data };
  const decoded = safeDecodeTarget(raw);
  if (!decoded?.success) {
    throw fail(
      conversionErrorCode.targetConflict,
      `the persisted V3 ${existing.type} cannot be decoded`
    );
  }
  const contactId = decoded.data.data.tenant?.contactId;
  return contactId ? unsafeBrandId<ContactId>(contactId) : undefined;
}

function checkSameTarget(
  existing: TargetEvent,
  converted: TargetEvent,
  fail: (
    code: ConversionErrorCode,
    detail: string
  ) => TenantEventsV3ConverterError
): void {
  const sameMetadata =
    existing.streamId === converted.streamId &&
    existing.version === converted.version &&
    existing.correlationId === converted.correlationId &&
    existing.logDate === converted.logDate;
  const samePayload =
    existing.type === converted.type &&
    Buffer.compare(Buffer.from(existing.data), Buffer.from(converted.data)) ===
      0;
  if (!sameMetadata || !samePayload) {
    throw fail(
      conversionErrorCode.targetConflict,
      `the persisted V3 differs from the conversion (${
        sameMetadata ? "payload" : "metadata"
      })`
    );
  }
}
