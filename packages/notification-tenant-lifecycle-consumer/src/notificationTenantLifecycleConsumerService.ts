import { isAxiosError } from "axios";
import {
  Logger,
  RefreshableInteropToken,
  getInteropHeaders,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  TenantEventEnvelopeV1,
  TenantEventEnvelopeV2,
  TenantEventEnvelopeV3,
  TenantId,
  fromTenantV1,
  fromTenantV2,
  fromTenantV3,
  genericInternalError,
  missingKafkaMessageDataError,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import { PagoPAInteropBeClients } from "./clients/clientsProvider.js";

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function notificationTenantLifecycleConsumerServiceBuilder(
  refreshableToken: RefreshableInteropToken,
  { notificationConfigProcess }: PagoPAInteropBeClients
) {
  const createTenantDefaultNotificationConfig = async (
    tenantId: TenantId,
    correlationId: CorrelationId,
    logger: Logger
  ): Promise<void> => {
    const token = (await refreshableToken.get()).serialized;
    const headers = getInteropHeaders({ token, correlationId });
    logger.info(`Creating default notification config for tenant ${tenantId}`);
    try {
      await notificationConfigProcess.client.createTenantDefaultNotificationConfig(
        { tenantId },
        {
          headers,
        }
      );
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409) {
        logger.info(
          `Notification config for tenant ${tenantId} already exists, skipping creation`
        );
      } else {
        throw genericInternalError(
          `Error creating default notification config for tenant ${tenantId}. Reason: ${error}`
        );
      }
    }
  };

  const deleteTenantNotificationConfig = async (
    tenantId: TenantId,
    correlationId: CorrelationId,
    logger: Logger
  ): Promise<void> => {
    const token = (await refreshableToken.get()).serialized;
    const headers = getInteropHeaders({ token, correlationId });
    logger.info(`Deleting notification config for tenant ${tenantId}`);
    try {
      await notificationConfigProcess.client.deleteTenantNotificationConfig(
        undefined,
        {
          params: { tenantId },
          headers,
        }
      );
    } catch (error) {
      throw genericInternalError(
        `Error deleting default notification config for tenant ${tenantId}. Reason: ${error}`
      );
    }
  };

  return {
    async handleMessageV1(
      message: TenantEventEnvelopeV1,
      correlationId: CorrelationId,
      logger: Logger
    ): Promise<void> {
      await match(message)
        .with({ type: "TenantCreated" }, async (message) => {
          if (!message.data.tenant) {
            throw missingKafkaMessageDataError("tenant", "TenantOnboarded");
          }
          await createTenantDefaultNotificationConfig(
            fromTenantV1(message.data.tenant).id,
            correlationId,
            logger
          );
        })
        .with({ type: "TenantDeleted" }, async (message) => {
          await deleteTenantNotificationConfig(
            unsafeBrandId(message.data.tenantId),
            correlationId,
            logger
          );
        })
        .with(
          {
            type: P.union(
              "TenantUpdated",
              "SelfcareMappingCreated",
              "SelfcareMappingDeleted",
              "TenantMailAdded",
              "TenantMailDeleted"
            ),
          },
          async (message) => {
            logger.info(`Ignoring ${message.type} message`);
          }
        )
        .exhaustive();
    },

    async handleMessageV2(
      message: TenantEventEnvelopeV2,
      correlationId: CorrelationId,
      logger: Logger
    ): Promise<void> {
      await match(message)
        .with({ type: "TenantOnboarded" }, async (message) => {
          if (!message.data.tenant) {
            throw missingKafkaMessageDataError("tenant", "TenantOnboarded");
          }
          await createTenantDefaultNotificationConfig(
            fromTenantV2(message.data.tenant).id,
            correlationId,
            logger
          );
        })
        // eslint-disable-next-line sonarjs/no-identical-functions
        .with({ type: "MaintenanceTenantDeleted" }, async (message) => {
          await deleteTenantNotificationConfig(
            unsafeBrandId(message.data.tenantId),
            correlationId,
            logger
          );
        })
        .with(
          {
            type: P.union(
              "MaintenanceTenantPromotedToCertifier",
              "MaintenanceTenantUpdated",
              "TenantCertifiedAttributeAssigned",
              "TenantCertifiedAttributeRevoked",
              "TenantCertifiedDiscreteAttributeAssigned",
              "TenantCertifiedDiscreteAttributeRevoked",
              "TenantCertifiedDiscreteAttributeUpdated",
              "TenantDeclaredAttributeAssigned",
              "TenantDeclaredAttributeRevoked",
              "TenantDelegatedConsumerFeatureAdded",
              "TenantDelegatedConsumerFeatureRemoved",
              "TenantDelegatedProducerFeatureAdded",
              "TenantDelegatedProducerFeatureRemoved",
              "TenantKindUpdated",
              "TenantMailAdded",
              "TenantMailDeleted",
              "TenantOnboardDetailsUpdated",
              "TenantRemoteIdAssigned",
              "MaintenanceTenantRemoteIdDeleted",
              "TenantVerifiedAttributeAssigned",
              "TenantVerifiedAttributeExpirationUpdated",
              "TenantVerifiedAttributeExtensionUpdated",
              "TenantVerifiedAttributeRevoked",
              "TenantParentUpdated"
            ),
          },
          async (message) => {
            logger.info(`Ignoring ${message.type} message`);
          }
        )
        .exhaustive();
    },

    async handleMessageV3(
      message: TenantEventEnvelopeV3,
      correlationId: CorrelationId,
      logger: Logger
    ): Promise<void> {
      await match(message)
        .with({ type: "TenantOnboarded" }, async (message) => {
          if (!message.data.tenant) {
            throw missingKafkaMessageDataError("tenant", "TenantOnboarded");
          }
          await createTenantDefaultNotificationConfig(
            fromTenantV3(message.data.tenant).id,
            correlationId,
            logger
          );
        })
        // eslint-disable-next-line sonarjs/no-identical-functions
        .with({ type: "MaintenanceTenantDeleted" }, async (message) => {
          await deleteTenantNotificationConfig(
            unsafeBrandId(message.data.tenantId),
            correlationId,
            logger
          );
        })
        .with(
          {
            type: P.union(
              "MaintenanceTenantPromotedToCertifier",
              "MaintenanceTenantUpdated",
              "TenantCertifiedAttributeAssigned",
              "TenantCertifiedAttributeRevoked",
              "TenantCertifiedDiscreteAttributeAssigned",
              "TenantCertifiedDiscreteAttributeRevoked",
              "TenantCertifiedDiscreteAttributeUpdated",
              "TenantContactAdded",
              "TenantContactDeleted",
              "TenantDeclaredAttributeAssigned",
              "TenantDeclaredAttributeRevoked",
              "TenantDelegatedConsumerFeatureAdded",
              "TenantDelegatedConsumerFeatureRemoved",
              "TenantDelegatedProducerFeatureAdded",
              "TenantDelegatedProducerFeatureRemoved",
              "TenantKindUpdated",
              "TenantOnboardDetailsUpdated",
              "TenantRemoteIdAssigned",
              "MaintenanceTenantRemoteIdDeleted",
              "TenantParentUpdated",
              "TenantVerifiedAttributeAssigned",
              "TenantVerifiedAttributeExpirationUpdated",
              "TenantVerifiedAttributeExtensionUpdated",
              "TenantVerifiedAttributeRevoked",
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
          async (message) => {
            logger.info(`Ignoring ${message.type} message`);
          }
        )
        .exhaustive();
    },
  };
}
