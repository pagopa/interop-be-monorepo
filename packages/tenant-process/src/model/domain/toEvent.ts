import { CreateEvent, isFeatureFlagEnabled } from "pagopa-interop-commons";
import {
  Tenant,
  TenantEvent,
  AttributeId,
  ContactId,
  toTenantV2,
  toTenantV3,
  TenantKind,
  TenantV2,
  TenantV3,
  toTenantKindV2,
  toTenantKindV3,
  CorrelationId,
} from "pagopa-interop-models";

import { config } from "../../config/config.js";
import {
  tenantContactRequiresEventsV3,
  tenantLegacyMailsNotMigrated,
} from "./errors.js";

/**
 * The tenants read from the readmodel can come from any event version:
 * V1/V2 tenants carry the legacy mails, V3 tenants reference their contact by
 * contactId. The writes are mutually exclusive instead: when the flag is
 * enabled every tenant event is written as V3, otherwise as V2.
 * The mail events are V2 only: the mail operations are not allowed in V3 mode.
 */
const isTenantEventsV3Enabled = (): boolean =>
  isFeatureFlagEnabled(config, "featureFlagTenantEventsV3");

/**
 * V3 events carry no mails: a tenant read from V1/V2 events that still has
 * legacy mails cannot be written as V3 until its mails are migrated to a contact.
 * Raised as a domain error, so the caller gets a conflict instead of the
 * generic error of the toTenantV3 check.
 */
const toTenantV3WithoutLegacyMails = (tenant: Tenant): TenantV3 => {
  if (tenant.mails.length > 0) {
    throw tenantLegacyMailsNotMigrated(tenant.id);
  }
  return toTenantV3(tenant);
};

/**
 * V2 events carry no contact reference: writing a tenant with a contact as V2,
 * e.g. after the flag is turned off again, would silently drop the contact.
 * Used only where the flag selects V2 (and by the V2-only mail events), so it
 * goes away together with the flag.
 */
const toTenantV2WithoutContact = (tenant: Tenant): TenantV2 => {
  if (tenant.contactId !== undefined) {
    throw tenantContactRequiresEventsV3(tenant.id);
  }
  return toTenantV2(tenant);
};

export const toCreateEventTenantOnboarded = (
  tenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: tenant.id,
  version: undefined,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantOnboarded",
        data: { tenant: toTenantV3WithoutLegacyMails(tenant) },
      }
    : {
        event_version: 2,
        type: "TenantOnboarded",
        data: { tenant: toTenantV2WithoutContact(tenant) },
      },
  correlationId,
});

export const toCreateEventTenantOnboardDetailsUpdated = (
  streamId: string,
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantOnboardDetailsUpdated",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantOnboardDetailsUpdated",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantVerifiedAttributeExtensionUpdated = (
  streamId: string,
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantVerifiedAttributeExtensionUpdated",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantVerifiedAttributeExtensionUpdated",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantVerifiedAttributeExpirationUpdated = (
  streamId: string,
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantVerifiedAttributeExpirationUpdated",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantVerifiedAttributeExpirationUpdated",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantCertifiedAttributeAssigned = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantCertifiedAttributeAssigned",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantCertifiedAttributeAssigned",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantKindUpdated = (
  version: number,
  oldKind: TenantKind | undefined,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantKindUpdated",
        data: {
          oldKind: oldKind ? toTenantKindV3(oldKind) : undefined,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantKindUpdated",
        data: {
          oldKind: oldKind ? toTenantKindV2(oldKind) : undefined,
          tenant: toTenantV2WithoutContact(updatedTenant),
        },
      },
  correlationId,
});

export const toCreateEventTenantCertifiedAttributeRevoked = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantCertifiedAttributeRevoked",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantCertifiedAttributeRevoked",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantDeclaredAttributeAssigned = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantDeclaredAttributeAssigned",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantDeclaredAttributeAssigned",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventMaintenanceTenantDeleted = (
  version: number,
  tenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: tenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "MaintenanceTenantDeleted",
        data: {
          tenantId: tenant.id,
          tenant: toTenantV3WithoutLegacyMails(tenant),
        },
      }
    : {
        event_version: 2,
        type: "MaintenanceTenantDeleted",
        data: { tenantId: tenant.id, tenant: toTenantV2WithoutContact(tenant) },
      },
  correlationId,
});

export const toCreateEventMaintenanceTenantUpdated = (
  version: number,
  tenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: tenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "MaintenanceTenantUpdated",
        data: { tenant: toTenantV3WithoutLegacyMails(tenant) },
      }
    : {
        event_version: 2,
        type: "MaintenanceTenantUpdated",
        data: { tenant: toTenantV2WithoutContact(tenant) },
      },
  correlationId,
});

export const toCreateEventTenantVerifiedAttributeAssigned = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantVerifiedAttributeAssigned",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantVerifiedAttributeAssigned",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantVerifiedAttributeRevoked = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantVerifiedAttributeRevoked",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantVerifiedAttributeRevoked",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantDeclaredAttributeRevoked = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantDeclaredAttributeRevoked",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantDeclaredAttributeRevoked",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantMailDeleted = (
  version: number,
  updatedTenant: Tenant,
  mailId: string,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: {
    event_version: 2,
    type: "TenantMailDeleted",
    data: {
      mailId,
      tenant: toTenantV2WithoutContact(updatedTenant),
    },
  },
  correlationId,
});

export const toCreateEventTenantMailAdded = (
  version: number,
  updatedTenant: Tenant,
  mailId: string,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: {
    event_version: 2,
    type: "TenantMailAdded",
    data: {
      mailId,
      tenant: toTenantV2WithoutContact(updatedTenant),
    },
  },
  correlationId,
});

export const toCreateEventTenantContactAdded = (
  version: number,
  updatedTenant: Tenant,
  contactId: ContactId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: {
    event_version: 3,
    type: "TenantContactAdded",
    data: {
      contactId,
      tenant: toTenantV3WithoutLegacyMails(updatedTenant),
    },
  },
  correlationId,
});

export const toCreateEventTenantContactDeleted = (
  version: number,
  updatedTenant: Tenant,
  contactId: ContactId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: {
    event_version: 3,
    type: "TenantContactDeleted",
    data: {
      contactId,
      tenant: toTenantV3WithoutLegacyMails(updatedTenant),
    },
  },
  correlationId,
});

export const toCreateEventMaintenanceTenantPromotedToCertifier = (
  version: number,
  tenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: tenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "MaintenanceTenantPromotedToCertifier",
        data: { tenant: toTenantV3WithoutLegacyMails(tenant) },
      }
    : {
        event_version: 2,
        type: "MaintenanceTenantPromotedToCertifier",
        data: { tenant: toTenantV2WithoutContact(tenant) },
      },
  correlationId,
});

export const toCreateEventTenantDelegatedProducerFeatureAdded = (
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantDelegatedProducerFeatureAdded",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantDelegatedProducerFeatureAdded",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantDelegatedProducerFeatureRemoved = (
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantDelegatedProducerFeatureRemoved",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantDelegatedProducerFeatureRemoved",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantDelegatedConsumerFeatureAdded = (
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantDelegatedConsumerFeatureAdded",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantDelegatedConsumerFeatureAdded",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantDelegatedConsumerFeatureRemoved = (
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantDelegatedConsumerFeatureRemoved",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantDelegatedConsumerFeatureRemoved",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantRemoteIdAssigned = (
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantRemoteIdAssigned",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantRemoteIdAssigned",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantCertifiedDiscreteAttributeAssigned = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantCertifiedDiscreteAttributeAssigned",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantCertifiedDiscreteAttributeAssigned",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantCertifiedDiscreteAttributeRevoked = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantCertifiedDiscreteAttributeRevoked",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
        },
      }
    : {
        event_version: 2,
        type: "TenantCertifiedDiscreteAttributeRevoked",
        data: { attributeId, tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});

export const toCreateEventTenantCertifiedDiscreteAttributeUpdated = (
  version: number,
  updatedTenant: Tenant,
  attributeId: AttributeId,
  previousValue: number,
  newValue: number,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantCertifiedDiscreteAttributeUpdated",
        data: {
          attributeId,
          tenant: toTenantV3WithoutLegacyMails(updatedTenant),
          previousValue,
          newValue,
        },
      }
    : {
        event_version: 2,
        type: "TenantCertifiedDiscreteAttributeUpdated",
        data: {
          attributeId,
          tenant: toTenantV2WithoutContact(updatedTenant),
          previousValue,
          newValue,
        },
      },
  correlationId,
});

export function toCreateEventMaintenanceTenantRemoteIdDeleted(
  version: number,
  tenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> {
  return {
    streamId: tenant.id,
    version,
    event: isTenantEventsV3Enabled()
      ? {
          event_version: 3,
          type: "MaintenanceTenantRemoteIdDeleted",
          data: { tenant: toTenantV3WithoutLegacyMails(tenant) },
        }
      : {
          event_version: 2,
          type: "MaintenanceTenantRemoteIdDeleted",
          data: { tenant: toTenantV2WithoutContact(tenant) },
        },
    correlationId,
  };
}

export const toCreateEventTenantParentUpdated = (
  version: number,
  updatedTenant: Tenant,
  correlationId: CorrelationId
): CreateEvent<TenantEvent> => ({
  streamId: updatedTenant.id,
  version,
  event: isTenantEventsV3Enabled()
    ? {
        event_version: 3,
        type: "TenantParentUpdated",
        data: { tenant: toTenantV3WithoutLegacyMails(updatedTenant) },
      }
    : {
        event_version: 2,
        type: "TenantParentUpdated",
        data: { tenant: toTenantV2WithoutContact(updatedTenant) },
      },
  correlationId,
});
