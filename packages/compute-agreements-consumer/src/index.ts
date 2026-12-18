import { runConsumer } from "kafka-iam-auth";
import { EachMessagePayload } from "kafkajs";
import { agreementApi } from "pagopa-interop-api-clients";
import {
  decodeKafkaMessage,
  InteropTokenGenerator,
  isFeatureFlagEnabled,
  logger,
  RefreshableInteropToken,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  fromTenantV2,
  fromTenantV3,
  generateId,
  missingKafkaMessageDataError,
  Tenant,
  TenantEvent,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { config } from "./config/config.js";
import { toApiCompactTenant } from "./converters.js";

const agreementProcessClient = agreementApi.createAgreementApiClient(
  config.agreementProcessUrl
);

const refreshableToken = new RefreshableInteropToken(
  new InteropTokenGenerator(config)
);
await refreshableToken.init();

async function processMessage({
  message,
  partition,
}: EachMessagePayload): Promise<void> {
  const decodedMsg = decodeKafkaMessage(message, TenantEvent);
  const correlationId: CorrelationId = decodedMsg.correlation_id
    ? unsafeBrandId(decodedMsg.correlation_id)
    : generateId();

  const loggerInstance = logger({
    serviceName: "compute-agreements-consumer",
    eventType: decodedMsg.type,
    eventVersion: decodedMsg.event_version,
    streamId: decodedMsg.stream_id,
    streamVersion: decodedMsg.version,
    correlationId,
  });

  const computeAgreementsByAttribute = async (
    consumer: Tenant,
    attributeId: string
  ): Promise<void> => {
    loggerInstance.info(
      `Processing ${decodedMsg.type} message - Partition number: ${partition} - Offset: ${message.offset}`
    );
    const token = (await refreshableToken.get()).serialized;

    await agreementProcessClient.internalComputeAgreementsByAttribute(
      {
        attributeId: unsafeBrandId(attributeId),
        consumer: toApiCompactTenant(consumer),
      },
      {
        headers: {
          "X-Correlation-Id": correlationId,
          Authorization: `Bearer ${token}`,
        },
      }
    );
  };

  await match(decodedMsg)
    .with(
      {
        event_version: 2,
        type: P.union(
          "TenantCertifiedDiscreteAttributeAssigned",
          "TenantCertifiedDiscreteAttributeRevoked",
          "TenantCertifiedDiscreteAttributeUpdated"
        ),
      },
      async ({ data: { tenant, attributeId } }) => {
        if (
          !isFeatureFlagEnabled(config, "featureFlagAttributeCertifiedDiscrete")
        ) {
          return;
        }

        if (tenant) {
          await computeAgreementsByAttribute(fromTenantV2(tenant), attributeId);
        } else {
          throw missingKafkaMessageDataError("tenant", decodedMsg.type);
        }
      }
    )
    .with(
      {
        event_version: 2,
        type: P.union(
          "TenantCertifiedAttributeRevoked",
          "TenantCertifiedAttributeAssigned",
          "TenantDeclaredAttributeAssigned",
          "TenantDeclaredAttributeRevoked",
          "TenantVerifiedAttributeAssigned",
          "TenantVerifiedAttributeRevoked"
        ),
      },
      async ({ data: { tenant, attributeId } }) => {
        if (tenant) {
          await computeAgreementsByAttribute(fromTenantV2(tenant), attributeId);
        } else {
          throw missingKafkaMessageDataError("tenant", decodedMsg.type);
        }
      }
    )
    .with(
      {
        event_version: 2,
        type: P.union(
          "TenantOnboarded",
          "TenantOnboardDetailsUpdated",
          "TenantVerifiedAttributeExtensionUpdated",
          "TenantVerifiedAttributeExpirationUpdated",
          "TenantKindUpdated",
          "MaintenanceTenantDeleted",
          "MaintenanceTenantUpdated",
          "TenantMailDeleted",
          "TenantMailAdded",
          "MaintenanceTenantPromotedToCertifier",
          "TenantDelegatedProducerFeatureAdded",
          "TenantDelegatedProducerFeatureRemoved",
          "TenantDelegatedConsumerFeatureAdded",
          "TenantDelegatedConsumerFeatureRemoved",
          "TenantRemoteIdAssigned",
          "MaintenanceTenantRemoteIdDeleted",
          "TenantParentUpdated"
        ),
      },
      () => Promise.resolve()
    )
    .with(
      {
        event_version: 3,
        type: P.union(
          "TenantCertifiedDiscreteAttributeAssigned",
          "TenantCertifiedDiscreteAttributeRevoked",
          "TenantCertifiedDiscreteAttributeUpdated"
        ),
      },
      async ({ data: { tenant, attributeId } }) => {
        if (
          !isFeatureFlagEnabled(config, "featureFlagAttributeCertifiedDiscrete")
        ) {
          return;
        }

        if (tenant) {
          await computeAgreementsByAttribute(fromTenantV3(tenant), attributeId);
        } else {
          throw missingKafkaMessageDataError("tenant", decodedMsg.type);
        }
      }
    )
    .with(
      {
        event_version: 3,
        type: P.union(
          "TenantCertifiedAttributeRevoked",
          "TenantCertifiedAttributeAssigned",
          "TenantDeclaredAttributeAssigned",
          "TenantDeclaredAttributeRevoked",
          "TenantVerifiedAttributeAssigned",
          "TenantVerifiedAttributeRevoked"
        ),
      },
      async ({ data: { tenant, attributeId } }) => {
        if (tenant) {
          await computeAgreementsByAttribute(fromTenantV3(tenant), attributeId);
        } else {
          throw missingKafkaMessageDataError("tenant", decodedMsg.type);
        }
      }
    )
    .with(
      {
        event_version: 3,
        type: P.union(
          "TenantOnboarded",
          "TenantOnboardDetailsUpdated",
          "TenantVerifiedAttributeExtensionUpdated",
          "TenantVerifiedAttributeExpirationUpdated",
          "TenantKindUpdated",
          "MaintenanceTenantDeleted",
          "MaintenanceTenantUpdated",
          "TenantContactAdded",
          "TenantContactDeleted",
          "MaintenanceTenantPromotedToCertifier",
          "TenantDelegatedProducerFeatureAdded",
          "TenantDelegatedProducerFeatureRemoved",
          "TenantDelegatedConsumerFeatureAdded",
          "TenantDelegatedConsumerFeatureRemoved",
          "TenantRemoteIdAssigned",
          "MaintenanceTenantRemoteIdDeleted",
          "TenantParentUpdated",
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
    .with({ event_version: 1 }, () => Promise.resolve())
    .exhaustive();
}

await runConsumer(
  config,
  [config.tenantTopic],
  processMessage,
  "compute-agreements-consumer"
);
