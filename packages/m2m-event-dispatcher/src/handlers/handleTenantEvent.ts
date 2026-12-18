import { Logger } from "pagopa-interop-commons";
import {
  fromTenantV2,
  fromTenantV3,
  missingKafkaMessageDataError,
  TenantEventEnvelope,
  TenantEventEnvelopeV2,
  TenantEventEnvelopeV3,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { toTenantM2MEventSQL } from "../models/tenantM2MEventAdapterSQL.js";
import { createTenantM2MEvent } from "../services/event-builders/tenantM2MEventBuilder.js";
import { M2MEventWriterServiceSQL } from "../services/m2mEventWriterServiceSQL.js";

export async function handleTenantEvent(
  tenantEvent: TenantEventEnvelope,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL
): Promise<void> {
  await match(tenantEvent)
    .with({ event_version: 1 }, () => Promise.resolve())
    .with({ event_version: 2 }, (msg) =>
      handleTenantEventV2(msg, eventTimestamp, logger, m2mEventWriterService)
    )
    .with({ event_version: 3 }, (msg) =>
      handleTenantEventV3(msg, eventTimestamp, logger, m2mEventWriterService)
    )
    .exhaustive();
}

async function handleTenantEventV2(
  decodedMessage: TenantEventEnvelopeV2,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL
): Promise<void> {
  return match(decodedMessage)
    .with(
      {
        type: P.union(
          "TenantOnboarded",
          "TenantOnboardDetailsUpdated",
          "TenantCertifiedAttributeAssigned",
          "TenantCertifiedAttributeRevoked",
          "TenantCertifiedDiscreteAttributeAssigned",
          "TenantCertifiedDiscreteAttributeRevoked",
          "TenantCertifiedDiscreteAttributeUpdated",
          "TenantDeclaredAttributeAssigned",
          "TenantDeclaredAttributeRevoked",
          "TenantVerifiedAttributeAssigned",
          "TenantVerifiedAttributeRevoked",
          "TenantVerifiedAttributeExpirationUpdated",
          "MaintenanceTenantDeleted",
          "TenantMailAdded",
          "TenantVerifiedAttributeExtensionUpdated",
          "MaintenanceTenantPromotedToCertifier",
          "TenantMailDeleted",
          "TenantKindUpdated",
          "TenantDelegatedProducerFeatureAdded",
          "TenantDelegatedProducerFeatureRemoved",
          "MaintenanceTenantUpdated",
          "TenantDelegatedConsumerFeatureAdded",
          "TenantDelegatedConsumerFeatureRemoved",
          "TenantRemoteIdAssigned",
          "TenantParentUpdated"
        ),
      },
      async (event) => {
        if (!event.data.tenant) {
          throw missingKafkaMessageDataError("tenant", event.type);
        }
        const tenant = fromTenantV2(event.data.tenant);

        logger.info(
          `Creating Tenant M2M Event - type ${event.type}, tenantId ${tenant.id}`
        );

        const m2mEvent = createTenantM2MEvent(
          tenant,
          event.version,
          event.type,
          eventTimestamp
        );

        await m2mEventWriterService.insertTenantM2MEvent(
          toTenantM2MEventSQL(m2mEvent)
        );
      }
    )
    .with({ type: "MaintenanceTenantRemoteIdDeleted" }, () => Promise.resolve())
    .exhaustive();
}

async function handleTenantEventV3(
  decodedMessage: TenantEventEnvelopeV3,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL
): Promise<void> {
  return match(decodedMessage)
    .with(
      {
        type: P.union(
          "TenantOnboarded",
          "TenantOnboardDetailsUpdated",
          "TenantCertifiedAttributeAssigned",
          "TenantCertifiedAttributeRevoked",
          "TenantCertifiedDiscreteAttributeAssigned",
          "TenantCertifiedDiscreteAttributeRevoked",
          "TenantCertifiedDiscreteAttributeUpdated",
          "TenantDeclaredAttributeAssigned",
          "TenantDeclaredAttributeRevoked",
          "TenantVerifiedAttributeAssigned",
          "TenantVerifiedAttributeRevoked",
          "TenantVerifiedAttributeExpirationUpdated",
          "MaintenanceTenantDeleted",
          "TenantVerifiedAttributeExtensionUpdated",
          "MaintenanceTenantPromotedToCertifier",
          "TenantKindUpdated",
          "TenantDelegatedProducerFeatureAdded",
          "TenantDelegatedProducerFeatureRemoved",
          "MaintenanceTenantUpdated",
          "TenantDelegatedConsumerFeatureAdded",
          "TenantDelegatedConsumerFeatureRemoved",
          "TenantRemoteIdAssigned",
          "TenantParentUpdated"
        ),
      },
      async (event) => {
        if (!event.data.tenant) {
          throw missingKafkaMessageDataError("tenant", event.type);
        }
        const tenant = fromTenantV3(event.data.tenant);

        logger.info(
          `Creating Tenant M2M Event - type ${event.type}, tenantId ${tenant.id}`
        );

        const m2mEvent = createTenantM2MEvent(
          tenant,
          event.version,
          event.type,
          eventTimestamp
        );

        await m2mEventWriterService.insertTenantM2MEvent(
          toTenantM2MEventSQL(m2mEvent)
        );
      }
    )
    .with(
      {
        type: P.union(
          "MaintenanceTenantRemoteIdDeleted",
          "TenantContactAdded",
          "TenantContactDeleted",
          // The migrated V1/V2 history: already handled when it happened.
          "LegacyTenantCreated",
          "LegacyTenantUpdated",
          "LegacyTenantDeleted",
          "LegacyTenantSelfcareMappingCreated",
          "LegacyTenantSelfcareMappingDeleted",
          "LegacyTenantMailAdded",
          "LegacyTenantMailDeleted"
        ),
      },
      () => Promise.resolve()
    )
    .exhaustive();
}
