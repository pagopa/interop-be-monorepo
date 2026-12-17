import {
  InteropTokenGenerator,
  RefreshableInteropToken,
  getInteropHeaders,
  isFeatureFlagEnabled,
  logger,
} from "pagopa-interop-commons";
import {
  CorrelationId,
  generateId,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
} from "pagopa-interop-models";
import {
  attributeReadModelServiceBuilder,
  makeDrizzleConnectionWithCleanup,
  tenantReadModelServiceBuilder,
} from "pagopa-interop-readmodel";

import { config } from "./config/config.js";
import {
  assignNewAttributes,
  buildTenantsIndex,
  createTenantProcessClient,
  createNewAttributes,
  createMainEntityAttributesForSubunits,
  enableSubunitPropagationOnMainEntityAttributes,
  excludeFailedAttributesFromSeeds,
  getAttributesToAssign,
  getAttributesToRevoke,
  getNewAttributes,
  getTenantParentUpdates,
  updateTenantsParent,
  getTenantUpsertData,
  revokeAttributes,
} from "./services/ipaCertifiedAttributesImporterService.js";
import { getRegistryData } from "./services/openDataService.js";
import { readModelServiceBuilderSQL } from "./services/readModelServiceSQL.js";
import { toAttributeKey } from "./utils/tenantAndAttributeKeySerialization.js";

const correlationId = generateId<CorrelationId>();
const loggerInstance = logger({
  serviceName: "ipa-certified-attributes-importer",
  correlationId,
});

loggerInstance.info("Starting ipa-certified-attributes-importer");

const { db: readModelDB, cleanup } = makeDrizzleConnectionWithCleanup(config);

try {
  const tenantReadModelServiceSQL = tenantReadModelServiceBuilder(readModelDB);
  const attributeReadModelServiceSQL =
    attributeReadModelServiceBuilder(readModelDB);

  const readModelServiceSQL = readModelServiceBuilderSQL({
    readModelDB,
    attributeReadModelServiceSQL,
    tenantReadModelServiceSQL,
  });
  const tokenGenerator = new InteropTokenGenerator(config);
  const refreshableToken = new RefreshableInteropToken(tokenGenerator);
  await refreshableToken.init();

  loggerInstance.info("Getting registry data");

  const registryData = await getRegistryData({
    institutionsUrl: config.institutionsUrl,
    aooUrl: config.aooUrl,
    uoUrl: config.uoUrl,
    institutionsCategoriesUrl: config.institutionsCategoriesUrl,
  });

  loggerInstance.info("Getting Platform data");

  const initialAttributes = await readModelServiceSQL.getAttributes();
  const tenants = await readModelServiceSQL.getIPATenants();

  const token = (await refreshableToken.get()).serialized;
  const headers = getInteropHeaders({ token, correlationId });

  let attributes = initialAttributes;
  let attributeIdsExcludedFromAssignmentAndRevocation = new Set<string>();
  let failedMainEntityAttributePropagationUpdates = 0;
  let failedMainEntityAttributeCodes = new Set<string>();
  let mainEntityAttributesWithFailedPropagationEnablement: Array<{
    origin: string;
    code: string;
  }> = [];

  if (isFeatureFlagEnabled(config, "featureFlagAooUoAttributes")) {
    const mainEntityAttributeCreationResult =
      await createMainEntityAttributesForSubunits(
        registryData,
        tenants,
        initialAttributes,
        readModelServiceSQL,
        headers,
        loggerInstance,
        config.attributeRegistryProcessUrl,
        config.attributeCreationWaitTime,
        config.defaultPollingMaxRetries
      );
    failedMainEntityAttributeCodes =
      mainEntityAttributeCreationResult.failedMainEntityAttributeCodes;
    const failedMainEntityAttributeIds = new Set(
      mainEntityAttributeCreationResult.attributes
        .filter(
          (attribute) =>
            attribute.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER &&
            attribute.code !== undefined &&
            failedMainEntityAttributeCodes.has(attribute.code)
        )
        .map((attribute) => attribute.id)
    );
    const mainEntityAttributeSubunitPropagationEnablementResult =
      await enableSubunitPropagationOnMainEntityAttributes(
        registryData,
        tenants,
        mainEntityAttributeCreationResult.attributes.filter(
          (attribute) => !failedMainEntityAttributeIds.has(attribute.id)
        ),
        readModelServiceSQL,
        headers,
        loggerInstance,
        config.attributeRegistryProcessUrl,
        {
          defaultPollingMaxRetries: config.defaultPollingMaxRetries,
          defaultPollingRetryDelay: config.defaultPollingRetryDelay,
        }
      );
    attributes =
      mainEntityAttributeSubunitPropagationEnablementResult.attributes;
    attributeIdsExcludedFromAssignmentAndRevocation = new Set([
      ...failedMainEntityAttributeIds,
      ...mainEntityAttributeSubunitPropagationEnablementResult.attributeIdsExcludedFromAssignmentAndRevocation,
      ...mainEntityAttributeSubunitPropagationEnablementResult.attributes
        .filter(
          (attribute) =>
            attribute.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER &&
            attribute.code !== undefined &&
            failedMainEntityAttributeCodes.has(attribute.code)
        )
        .map((attribute) => attribute.id),
    ]);
    mainEntityAttributesWithFailedPropagationEnablement =
      mainEntityAttributeCreationResult.attributes.flatMap((attribute) =>
        mainEntityAttributeSubunitPropagationEnablementResult.attributeIdsExcludedFromAssignmentAndRevocation.has(
          attribute.id
        ) &&
        attribute.origin !== undefined &&
        attribute.code !== undefined
          ? [{ origin: attribute.origin, code: attribute.code }]
          : []
      );
    failedMainEntityAttributePropagationUpdates =
      mainEntityAttributeSubunitPropagationEnablementResult.failures;
  }

  const tenantUpsertData = getTenantUpsertData(
    registryData,
    tenants,
    config.economicAccountCompaniesAllowlist,
    attributes,
    attributeIdsExcludedFromAssignmentAndRevocation
  );

  loggerInstance.info("Creating new attributes");

  const newAttributes = getNewAttributes(
    registryData,
    tenantUpsertData,
    attributes,
    loggerInstance
  ).filter(
    (attribute) =>
      attribute.origin !== PUBLIC_ADMINISTRATIONS_IDENTIFIER ||
      !failedMainEntityAttributeCodes.has(attribute.code)
  );
  const tenantProcessClient = createTenantProcessClient(
    config.tenantProcessUrl
  );

  const failedAttributeCreationsForTenantSeeds = await createNewAttributes(
    newAttributes,
    readModelServiceSQL,
    headers,
    loggerInstance,
    config.attributeRegistryProcessUrl,
    config.attributeCreationWaitTime,
    config.defaultPollingMaxRetries
  );
  const failedMainEntityAttributeKeys = [...failedMainEntityAttributeCodes].map(
    (code) =>
      toAttributeKey({ origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER, code })
  );
  const failedAttributeCreationOrRetrievalKeys = new Set([
    ...failedAttributeCreationsForTenantSeeds.map(toAttributeKey),
    ...failedMainEntityAttributeKeys,
  ]);
  const tenantsIndex = buildTenantsIndex(tenants);
  const availableAttributes = await readModelServiceSQL.getAttributes();

  loggerInstance.info("Assigning new attributes");

  const suspendedAttributeKeys = new Set([
    ...mainEntityAttributesWithFailedPropagationEnablement.map(toAttributeKey),
    ...failedMainEntityAttributeKeys,
  ]);
  const assignmentSeeds = tenantUpsertData.map((seed) => ({
    ...seed,
    attributes: seed.attributes.filter(
      (attribute) => !suspendedAttributeKeys.has(toAttributeKey(attribute))
    ),
  }));

  const attributesToAssign = await getAttributesToAssign(
    tenantsIndex,
    attributes,
    excludeFailedAttributesFromSeeds(
      assignmentSeeds,
      availableAttributes,
      failedAttributeCreationsForTenantSeeds,
      loggerInstance
    ),
    config,
    loggerInstance
  );

  const failedTenantUpserts = await assignNewAttributes(
    attributesToAssign,
    tenantProcessClient,
    readModelServiceSQL,
    headers,
    loggerInstance,
    {
      defaultPollingMaxRetries: config.defaultPollingMaxRetries,
      defaultPollingRetryDelay: config.defaultPollingRetryDelay,
    }
  );

  loggerInstance.info("Revoking attributes");

  const attributesToRevoke = await getAttributesToRevoke(
    tenantUpsertData,
    tenants,
    attributes,
    attributeIdsExcludedFromAssignmentAndRevocation
  );

  const failedRevocations = await revokeAttributes(
    attributesToRevoke,
    tenantProcessClient,
    readModelServiceSQL,
    headers,
    loggerInstance,
    {
      defaultPollingMaxRetries: config.defaultPollingMaxRetries,
      defaultPollingRetryDelay: config.defaultPollingRetryDelay,
    }
  );

  loggerInstance.info("Updating tenants parent");

  const failedParentUpdates = await updateTenantsParent(
    getTenantParentUpdates(registryData, tenantsIndex),
    tenantProcessClient,
    readModelServiceSQL,
    headers,
    loggerInstance,
    {
      defaultPollingMaxRetries: config.defaultPollingMaxRetries,
      defaultPollingRetryDelay: config.defaultPollingRetryDelay,
    }
  );

  loggerInstance.info(
    `IPA certified attributes import completed. Failed propagation updates: ${failedMainEntityAttributePropagationUpdates}, failed attribute creations/retrievals: ${failedAttributeCreationOrRetrievalKeys.size}, failed tenant upserts: ${failedTenantUpserts}, failed revocations: ${failedRevocations}, failed parent updates: ${failedParentUpdates}`
  );

  if (
    failedMainEntityAttributePropagationUpdates > 0 ||
    failedAttributeCreationOrRetrievalKeys.size > 0 ||
    failedTenantUpserts > 0 ||
    failedRevocations > 0 ||
    failedParentUpdates > 0
  ) {
    process.exitCode = 1;
  }
} catch (error) {
  loggerInstance.error(error);
  process.exitCode = 1;
} finally {
  await cleanup();
}
