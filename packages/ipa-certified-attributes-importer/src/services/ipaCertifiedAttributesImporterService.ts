import { isAxiosError } from "axios";
import { createHash } from "crypto";
import {
  attributeRegistryApi,
  createZodiosClientEnhancedWithMetadata,
  tenantApi,
  ZodiosClientWithMetadata,
} from "pagopa-interop-api-clients";
import {
  InteropHeaders,
  Logger,
  waitForReadModelMetadataVersion,
  delay,
  isFeatureFlagEnabled,
} from "pagopa-interop-commons";
import {
  ApiError,
  attributeKind,
  Tenant,
  TenantId,
  Attribute,
  tenantAttributeType,
  tenantUnitType,
  ProblemSchema,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  PUBLIC_SERVICES_MANAGERS,
  ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import {
  config,
  IPACertifiedAttributesImporterConfig,
} from "../config/config.js";
import {
  toAttributeKey,
  toTenantKey,
} from "../utils/tenantAndAttributeKeySerialization.js";
import { getAooUoAttributes } from "./aooUoAttributeService.js";
import { Institution } from "./openDataExtractor.js";
import {
  RegistryData,
  InternalCertifiedAttribute,
  shouldKindBeIncluded,
} from "./openDataService.js";
import { ReadModelServiceSQL } from "./readModelServiceSQL.js";

const AGENCY_CLASSIFICATION = "Agency";
const MUNICIPALITY_CODE = "L6";
// Tipologia Gestori di Pubblici Servizi
export const PUBLIC_SERVICES_MANAGERS_TYPOLOGY = "Gestori di Pubblici Servizi";

// Tipologia Società in Conto Economico Consolidato
export const ECONOMIC_ACCOUNT_COMPANIES_TYPOLOGY =
  "Societa' in Conto Economico Consolidato";

type TenantProcessClient = ZodiosClientWithMetadata<
  ReturnType<typeof tenantApi.createInternalApiClient>
>;

type PollingConfig = {
  defaultPollingMaxRetries: number;
  defaultPollingRetryDelay: number;
};

export function createTenantProcessClient(
  tenantProcessUrl: string
): TenantProcessClient {
  return createZodiosClientEnhancedWithMetadata(
    tenantApi.createInternalApiClient,
    tenantProcessUrl
  );
}

export type TenantSeed = {
  origin: string;
  originId: string;
  description: string;
  attributes: Array<{ origin: string; code: string }>;
  istatCode?: string;
};

export function buildTenantsIndex(tenants: Tenant[]): Map<string, Tenant> {
  return new Map(tenants.map((t) => [toTenantKey(t.externalId), t]));
}

function describeHttpError(error: unknown): string {
  if (!isAxiosError(error) || !error.response) {
    return String(error);
  }

  const problem = ProblemSchema.safeParse(error.response.data);

  return problem.success
    ? `status ${problem.data.status}, code ${
        problem.data.errors?.[0]?.code ?? "unknown"
      }, detail ${problem.data.detail ?? "unknown"}`
    : `status ${error.response.status}`;
}

function isPollingTimeout(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === "pollingMaxRetriesExceeded"
  );
}

async function runTenantOperation(params: {
  description: string;
  startMessage: string;
  command: () => Promise<{ metadata?: { version: number } | undefined }>;
  pollReadModel: (version: number) => Promise<void>;
  loggerInstance: Logger;
}): Promise<boolean> {
  const { description, startMessage, command, pollReadModel, loggerInstance } =
    params;

  loggerInstance.info(startMessage);

  try {
    const { metadata } = await command();

    if (!metadata) {
      loggerInstance.warn(
        `Missing metadata version after ${description}. Skipping polling`
      );
      return true;
    }

    await pollReadModel(metadata.version);
  } catch (error: unknown) {
    if (isPollingTimeout(error)) {
      loggerInstance.warn(
        `Read model not aligned after ${description}. Continuing`
      );
      return true;
    }

    loggerInstance.error(`Failed ${description}. ${describeHttpError(error)}`);
    return false;
  }

  return true;
}

async function checkAttributesPresence(
  readModelService: ReadModelServiceSQL,
  newAttributes: attributeRegistryApi.InternalCertifiedAttributeSeed[]
): Promise<attributeRegistryApi.InternalCertifiedAttributeSeed[]> {
  const attributes = await readModelService.getAttributes();

  const certifiedAttributeIndex = new Map(
    attributes
      .filter((a) => a.kind === attributeKind.certified && a.origin && a.code)
      .map((a) => [toAttributeKey({ origin: a.origin, code: a.code }), a])
  );

  return newAttributes.filter(
    (i) =>
      !certifiedAttributeIndex.get(
        toAttributeKey({ origin: i.origin, code: i.code })
      )
  );
}

function getIpaAooSubunitCodes(registryData: RegistryData): Set<string> {
  return new Set(
    registryData.institutions
      .filter((i) => i.classification === tenantUnitType.AOO && i.subUnit)
      .map((i) => i.originId)
  );
}

function subunitHasNoAooOrReferencesAooInIpa(
  subUnit: NonNullable<Institution["subUnit"]>,
  ipaAooSubunitCodes: Set<string>
): boolean {
  return !subUnit.aooCode || ipaAooSubunitCodes.has(subUnit.aooCode);
}

function getEntityCodesWithOnboardedSubUnits(
  registryData: RegistryData,
  platformTenants: Tenant[]
): Set<string> {
  const platformTenantsIndex = new Set(
    platformTenants.map((t) => toTenantKey(t.externalId))
  );
  const ipaAooSubunitCodes = getIpaAooSubunitCodes(registryData);

  return new Set(
    registryData.institutions.flatMap((institution) => {
      const subunit = institution.subUnit;
      const institutionHasSubunit = !!subunit;
      if (!institutionHasSubunit) {
        return [];
      }

      const institutionIsAooOrUo =
        institution.classification === tenantUnitType.AOO ||
        institution.classification === tenantUnitType.UO;
      const institutionIsNotEconomicAccountCompany =
        institution.category !==
        ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER;
      const institutionHasNoAooCodeOrReferencesAooInIpa =
        subunitHasNoAooOrReferencesAooInIpa(subunit, ipaAooSubunitCodes);
      const subunitIsOnboarded = platformTenantsIndex.has(
        toTenantKey({ origin: institution.origin, value: institution.originId })
      );

      return institutionIsAooOrUo &&
        institutionIsNotEconomicAccountCompany &&
        institutionHasNoAooCodeOrReferencesAooInIpa &&
        subunitIsOnboarded
        ? [subunit.entityIpaCode]
        : [];
    })
  );
}

export async function createMainEntityAttributesForSubunits(
  registryData: RegistryData,
  platformTenants: Tenant[],
  platformAttributes: Attribute[],
  readModelService: ReadModelServiceSQL,
  headers: InteropHeaders,
  loggerInstance: Logger,
  attributeRegistryUrl: string,
  attributeCreationWaitTime: number,
  maxRetries: number
): Promise<{
  attributes: Attribute[];
  failedMainEntityAttributeCodes: Set<string>;
}> {
  const entityCodes = getEntityCodesWithOnboardedSubUnits(
    registryData,
    platformTenants
  );
  const existingCodes = new Set(
    platformAttributes
      .filter(
        (attribute) =>
          attribute.kind === attributeKind.certified &&
          attribute.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER &&
          attribute.code !== undefined
      )
      .map((attribute) => attribute.code)
  );
  const missingCodes = new Set(
    [...entityCodes].filter((code) => !existingCodes.has(code))
  );
  if (missingCodes.size === 0) {
    return {
      attributes: platformAttributes,
      failedMainEntityAttributeCodes: new Set(),
    };
  }

  const mainEntities = registryData.institutions.filter(
    (institution) =>
      institution.classification === AGENCY_CLASSIFICATION &&
      institution.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER &&
      missingCodes.has(institution.originId)
  );
  const mainEntitiesByCode = new Map(
    mainEntities.map((institution) => [institution.originId, institution])
  );
  const failedMainEntityAttributeCodes = new Set<string>();
  const newAttributes: InternalCertifiedAttribute[] = [];

  for (const code of missingCodes) {
    const institution = mainEntitiesByCode.get(code);
    if (!institution) {
      loggerInstance.error(
        `Cannot create IPA attribute for main entity ${code}: institution not found in IPA data`
      );
      failedMainEntityAttributeCodes.add(code);
      continue;
    }

    newAttributes.push({
      origin: institution.origin,
      code: institution.originId,
      name: institution.description,
      description: institution.description,
    });
  }

  const failures = await createNewAttributes(
    newAttributes,
    readModelService,
    headers,
    loggerInstance,
    attributeRegistryUrl,
    attributeCreationWaitTime,
    maxRetries
  );
  failures.forEach((attribute) =>
    failedMainEntityAttributeCodes.add(attribute.code)
  );

  const attributes =
    newAttributes.length > failures.length
      ? await readModelService.getAttributes()
      : platformAttributes;

  return { attributes, failedMainEntityAttributeCodes };
}

/**
 * Enables subunit propagation on the IPA attributes of main entities with
 * onboarded, non-SCEC AOO/UO, provided any referenced AOO exists in IPA.
 * Does not assign or revoke attributes.
 *
 * Returns:
 * - Attributes read from the read model, used to calculate the expected assignments.
 * - IDs of attributes whose update failed or was not confirmed after polling,
 *   excluded from assignments and revocations in the current run.
 * - Failure count, used to mark the job as failed.
 */
export async function enableSubunitPropagationOnMainEntityAttributes(
  registryData: RegistryData,
  platformTenants: Tenant[],
  platformAttributes: Attribute[],
  readModelService: ReadModelServiceSQL,
  headers: InteropHeaders,
  loggerInstance: Logger,
  attributeRegistryUrl: string,
  pollingConfig: PollingConfig
): Promise<{
  attributes: Attribute[];
  attributeIdsExcludedFromAssignmentAndRevocation: Set<string>;
  failures: number;
}> {
  const mainEntityIpaCodesWithOnboardedSubunits =
    getEntityCodesWithOnboardedSubUnits(registryData, platformTenants);

  let currentAttributes = platformAttributes;

  const attributesToEnableSubunitPropagation = currentAttributes.filter(
    (attribute) => {
      const attributeIsCertified = attribute.kind === attributeKind.certified;
      const attributeIsFromIpa =
        attribute.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER;
      const attributeIdentifiesMainEntityWithOnboardedSubunits =
        attribute.code !== undefined &&
        mainEntityIpaCodesWithOnboardedSubunits.has(attribute.code);
      const subunitPropagationFlagIsNotEnabled =
        attribute.subunitPropagationEnabled !== true;

      return (
        attributeIsCertified &&
        attributeIsFromIpa &&
        attributeIdentifiesMainEntityWithOnboardedSubunits &&
        subunitPropagationFlagIsNotEnabled
      );
    }
  );

  if (attributesToEnableSubunitPropagation.length === 0) {
    loggerInstance.info(
      "No main entity IPA attributes require enabling propagation to subunits (AOO/UO)"
    );
    return {
      attributes: currentAttributes,
      attributeIdsExcludedFromAssignmentAndRevocation: new Set(),
      failures: 0,
    };
  }

  const client =
    attributeRegistryApi.createAttributeApiClient(attributeRegistryUrl);

  const attributesWithPropagationEnableRequested: Attribute[] = [];
  const attributeIdsExcludedFromAssignmentAndRevocation = new Set<string>();

  for (const attribute of attributesToEnableSubunitPropagation) {
    loggerInstance.info(
      `Enabling subunit propagation of attribute ${attribute.origin}/${attribute.code}`
    );
    try {
      await client.internalUpdateAttributeSubunitPropagationFlag(
        { subunitPropagationEnabled: true },
        {
          params: { attributeId: attribute.id },
          headers,
        }
      );
      attributesWithPropagationEnableRequested.push(attribute);
    } catch (error: unknown) {
      loggerInstance.error(
        `Failed to enable subunit propagation of attribute ${attribute.origin}/${attribute.code}. Suspending it for this run. ${describeHttpError(error)}`
      );
      attributeIdsExcludedFromAssignmentAndRevocation.add(attribute.id);
    }
  }

  let attributesWithPropagationNotConfirmed =
    attributesWithPropagationEnableRequested;

  for (
    let attempt = 0;
    attributesWithPropagationNotConfirmed.length > 0 &&
    attempt < pollingConfig.defaultPollingMaxRetries;
    attempt++
  ) {
    await delay(pollingConfig.defaultPollingRetryDelay);
    currentAttributes = await readModelService.getAttributes();
    const enabledIds = new Set(
      currentAttributes
        .filter((a) => a.subunitPropagationEnabled === true)
        .map((a) => a.id)
    );
    attributesWithPropagationNotConfirmed =
      attributesWithPropagationNotConfirmed.filter(
        (a) => !enabledIds.has(a.id)
      );
  }

  for (const attribute of attributesWithPropagationNotConfirmed) {
    loggerInstance.error(
      `Subunit propagation enablement for attribute ${attribute.origin}/${attribute.code} was not reflected in the read model after polling. Skipping assignments and revocations for this attribute in the current run`
    );
    attributeIdsExcludedFromAssignmentAndRevocation.add(attribute.id);
  }

  return {
    attributes: currentAttributes,
    attributeIdsExcludedFromAssignmentAndRevocation,
    failures: attributeIdsExcludedFromAssignmentAndRevocation.size,
  };
}

export function getTenantUpsertData(
  registryData: RegistryData,
  platformTenants: Tenant[],
  economicAccountCompaniesAllowlist: string[],
  platformAttributes: Attribute[] = [],
  attributeIdsExcludedFromAssignmentAndRevocation: Set<string> = new Set()
): TenantSeed[] {
  const aooUoAttributesEnabled = isFeatureFlagEnabled(
    config,
    "featureFlagAooUoAttributes"
  );
  const ipaAooSubunitCodes = getIpaAooSubunitCodes(registryData);

  // Codes of the main entity attributes whose propagation to subunits is enabled
  const mainEntityIpaCodesWithSubunitPropagationEnabled = new Set(
    platformAttributes
      .filter((a) => {
        const isMainEntityAttribute =
          a.kind === attributeKind.certified &&
          a.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER &&
          a.code !== undefined;
        const isPropagationEnabled = a.subunitPropagationEnabled === true;
        const isExcludedFromAssignmentAndRevocation =
          attributeIdsExcludedFromAssignmentAndRevocation.has(a.id);

        return (
          isMainEntityAttribute &&
          isPropagationEnabled &&
          !isExcludedFromAssignmentAndRevocation
        );
      })
      .map((a) => a.code)
  );

  // Create a set of all existing tenant external IDs for quick lookup.
  // This is used to filter out institutions from the registry that don't
  // have a corresponding tenant in the platform.
  const platformTenantsIndex = new Set(
    platformTenants.map((t) => toTenantKey(t.externalId))
  );

  // Filter the full list of institutions from the registry to only include those
  // that are already present as tenants on the platform.
  const institutionsAlreadyPresent = registryData.institutions.filter(
    (i) =>
      i.id.length > 0 &&
      platformTenantsIndex.has(
        toTenantKey({ origin: i.origin, value: i.originId })
      )
  );

  const getSubUnitAttributes = (
    i: Institution
  ): Array<{ origin: string; code: string }> => {
    if (
      !aooUoAttributesEnabled ||
      !i.subUnit ||
      !subunitHasNoAooOrReferencesAooInIpa(i.subUnit, ipaAooSubunitCodes)
    ) {
      return [];
    }

    return [
      ...(mainEntityIpaCodesWithSubunitPropagationEnabled.has(
        i.subUnit.entityIpaCode
      )
        ? [{ origin: i.origin, code: i.subUnit.entityIpaCode }]
        : []),
      { origin: i.origin, code: i.originId },
    ];
  };

  // Map each institution to a "TenantSeed" object, which contains all the attributes
  // that should be assigned to the corresponding tenant in the platform.
  return institutionsAlreadyPresent.map((i) => {
    const attributesWithoutKind = match(i)
      // Agency - SCEC -> Assign institution name attribute only
      .with(
        {
          category: ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
          classification: AGENCY_CLASSIFICATION,
        },
        () => [
          {
            origin: i.origin,
            code: i.originId,
          },
        ]
      )
      // SCEC - AOO/UO -> Assign nothing
      .with(
        {
          category: ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
          classification: P.not(AGENCY_CLASSIFICATION),
        },
        () => []
      )
      // Agency - any -> Assign institution name attribute + category attribute
      .with({ classification: AGENCY_CLASSIFICATION }, () => [
        {
          origin: i.origin,
          code: i.category,
        },
        {
          origin: i.origin,
          code: i.originId,
        },
      ])
      // AOO/UO -> Assign category attribute, plus the subunit attribute and the
      // main entity attribute (if propagated) when the feature flag is enabled
      .otherwise(() => [
        {
          origin: i.origin,
          code: i.category,
        },
        ...getSubUnitAttributes(i),
      ]);

    // This block handles the assignment of the "Gestore di Pubblico Servizio" (GPS) attribute (L37).
    const forcedGPSCategory = match(i)
      .with(
        // 1. If the institution is a traditional Public Services Manager.
        { kind: PUBLIC_SERVICES_MANAGERS_TYPOLOGY },
        // 2. If the institution is a Società in Conto Economico Consolidato (SCEC) from the legacy allowlist (to be removed).
        {
          kind: ECONOMIC_ACCOUNT_COMPANIES_TYPOLOGY,
          originId: P.when((originId) =>
            economicAccountCompaniesAllowlist.includes(originId)
          ),
        },
        // 3. If the institution is a new SCEC with the S01G category from IPA.
        {
          kind: ECONOMIC_ACCOUNT_COMPANIES_TYPOLOGY,
          category: ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
        },
        () => [
          {
            origin: i.origin,
            code: PUBLIC_SERVICES_MANAGERS,
          },
        ]
      )
      .otherwise(() => []);

    const attributes = [
      // Some kinds (Tipologia) are mapped to specific certified attributes
      ...(shouldKindBeIncluded(i)
        ? [
            {
              origin: i.origin,
              code: createHash("sha256").update(i.kind).digest("hex"),
            },
          ]
        : []),
      ...attributesWithoutKind,
      ...forcedGPSCategory,
    ];

    return {
      origin: i.origin,
      originId: i.originId,
      description: i.description,
      attributes,
      istatCode:
        i.category === MUNICIPALITY_CODE &&
        i.classification === AGENCY_CLASSIFICATION
          ? i.istatCode
          : undefined,
    };
  });
}

export async function createNewAttributes(
  newAttributes: InternalCertifiedAttribute[],
  readModelService: ReadModelServiceSQL,
  headers: InteropHeaders,
  loggerInstance: Logger,
  attributeRegistryUrl: string,
  attributeCreationWaitTime: number,
  maxRetries: number
): Promise<InternalCertifiedAttribute[]> {
  if (newAttributes.length === 0) {
    loggerInstance.info("No new attributes to create");
    return [];
  }

  const client =
    attributeRegistryApi.createAttributeApiClient(attributeRegistryUrl);

  const createdAttributes: InternalCertifiedAttribute[] = [];
  const failures: InternalCertifiedAttribute[] = [];

  for (const attribute of newAttributes) {
    loggerInstance.info(
      `Creating attribute ${attribute.origin}/${attribute.code}`
    );
    try {
      await client.createInternalCertifiedAttribute(attribute, {
        headers,
      });
      createdAttributes.push(attribute);
    } catch (error: unknown) {
      loggerInstance.error(
        `Failed creation of attribute ${attribute.origin}/${attribute.code} with name "${attribute.name}". ${describeHttpError(error)}`
      );
      failures.push(attribute);
    }
  }

  if (createdAttributes.length === 0) {
    return failures;
  }

  // wait until every event reaches the read model store
  let missingAttributes = createdAttributes;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    loggerInstance.info("Waiting for attributes to be created");
    await delay(attributeCreationWaitTime);

    missingAttributes = await checkAttributesPresence(
      readModelService,
      createdAttributes
    );

    if (missingAttributes.length === 0) {
      return failures;
    }
  }

  for (const attribute of missingAttributes) {
    loggerInstance.error(
      `Failed retrieval of attribute ${attribute.origin}/${attribute.code} with name "${attribute.name}". Attribute not found in the read model after ${maxRetries} attempts`
    );
    failures.push(attribute);
  }

  return failures;
}

export function excludeFailedAttributesFromSeeds(
  tenantSeeds: TenantSeed[],
  availableAttributes: Attribute[],
  failedAttributes: InternalCertifiedAttribute[],
  loggerInstance: Logger
): TenantSeed[] {
  const failedAttributeKeys = new Set(failedAttributes.map(toAttributeKey));
  const availableAttributeKeys = new Set(
    availableAttributes
      .filter((a) => a.kind === attributeKind.certified && a.origin && a.code)
      .map((a) => toAttributeKey({ origin: a.origin, code: a.code }))
  );
  const reportedMissingKeys = new Set<string>();

  return tenantSeeds.map((seed) => ({
    ...seed,
    attributes: seed.attributes.filter((attribute) => {
      const key = toAttributeKey(attribute);
      if (failedAttributeKeys.has(key)) return false;
      if (availableAttributeKeys.has(key)) return true;
      if (!reportedMissingKeys.has(key)) {
        loggerInstance.warn(
          `Attribute ${attribute.origin}/${attribute.code} is not available in the read model. Skipping assignment`
        );
        reportedMissingKeys.add(key);
      }
      return false;
    }),
  }));
}

export function getNewAttributes(
  registryData: RegistryData,
  tenantUpsertData: TenantSeed[],
  attributes: Attribute[],
  loggerInstance: Logger
): InternalCertifiedAttribute[] {
  // get a set with all the certified attributes in the platform
  const platformAttributesIndex = new Set(
    attributes
      .filter((a) => a.kind === attributeKind.certified && a.origin && a.code)
      .map((a) => toAttributeKey({ origin: a.origin, code: a.code }))
  );

  const attributeKeysFromTenantsToUpsert = new Set(
    tenantUpsertData.flatMap((tenant) => tenant.attributes.map(toAttributeKey))
  );

  const newRegistryAttributes = registryData.attributes.filter((attribute) => {
    const key = toAttributeKey(attribute);

    return (
      attributeKeysFromTenantsToUpsert.has(key) &&
      !platformAttributesIndex.has(key)
    );
  });

  if (isFeatureFlagEnabled(config, "featureFlagAooUoAttributes")) {
    const aooUoAttributes = getAooUoAttributes(
      registryData,
      tenantUpsertData,
      attributes,
      newRegistryAttributes,
      loggerInstance
    );

    newRegistryAttributes.push(...aooUoAttributes);
  }

  return newRegistryAttributes;
}

export async function getAttributesToAssign(
  tenantsIndex: Map<string, Tenant>,
  platformAttributes: Attribute[],
  tenantSeeds: TenantSeed[],
  config: IPACertifiedAttributesImporterConfig,
  loggerInstance: Logger
): Promise<tenantApi.InternalTenantSeed[]> {
  const certifiedAttributes = new Map(
    platformAttributes
      .filter((a) => a.kind === attributeKind.certified && a.origin && a.code)
      .map((a) => [a.id, a])
  );

  return tenantSeeds
    .map((seed): tenantApi.InternalTenantSeed | undefined => {
      const externalId = { origin: seed.origin, value: seed.originId };

      const tenant = tenantsIndex.get(toTenantKey(externalId));

      if (!tenant) {
        loggerInstance.error(`Tenant ${externalId} not found in the platform`);
        return undefined;
      }

      const remoteIds: tenantApi.TenantRemoteId[] = [];

      if (
        isFeatureFlagEnabled(config, "featureFlagAttributeCertifiedDiscrete") &&
        seed.istatCode
      ) {
        const hasIstat = tenant.remoteIds?.some(
          (r) => r.origin === "ISTAT" && r.value === seed.istatCode
        );
        if (!hasIstat) {
          remoteIds.push({
            origin: "ISTAT",
            value: seed.istatCode,
            assignmentTimestamp: new Date().toISOString(),
          });
        }
      }

      const tenantCurrentAttributes = new Map(
        tenant.attributes
          .filter(
            (attribute) =>
              attribute.type === tenantAttributeType.CERTIFIED &&
              !attribute.revocationTimestamp
          )
          .map((attribute) => certifiedAttributes.get(attribute.id))
          .filter((a): a is NonNullable<typeof a> => a !== undefined)
          .map((a) => [toAttributeKey({ origin: a.origin, code: a.code }), a])
      );

      return {
        externalId,
        name: tenant.name,
        certifiedAttributes: seed.attributes
          .filter(
            (a) =>
              !tenantCurrentAttributes.get(
                toAttributeKey({
                  origin: a.origin,
                  code: a.code,
                })
              )
          )
          .map((a) => ({
            origin: a.origin,
            code: a.code,
          })),
        remoteIds: remoteIds.length > 0 ? remoteIds : undefined,
      };
    })
    .filter(
      (t): t is tenantApi.InternalTenantSeed =>
        t !== undefined &&
        (t.certifiedAttributes.length > 0 ||
          (t.remoteIds !== undefined && t.remoteIds.length > 0))
    );
}

export async function assignNewAttributes(
  attributesToAssign: tenantApi.InternalTenantSeed[],
  tenantClient: TenantProcessClient,
  readModelServiceSQL: ReadModelServiceSQL,
  headers: InteropHeaders,
  loggerInstance: Logger,
  pollingConfig: PollingConfig
): Promise<number> {
  let failures = 0;

  for (const attributeToAssign of attributesToAssign) {
    const attributeCodes = attributeToAssign.certifiedAttributes
      .map((a) => a.code)
      .join(", ");

    const succeeded = await runTenantOperation({
      description: `upsert of tenant ${attributeToAssign.externalId.value} with attributes [${attributeCodes}]`,
      startMessage: `Updating tenant ${attributeToAssign.externalId.value}. Adding attributes [${attributeCodes}]`,
      command: () =>
        tenantClient.internalUpsertTenant(attributeToAssign, {
          headers,
        }),
      pollReadModel: (version) =>
        waitForReadModelMetadataVersion(
          () =>
            readModelServiceSQL.getTenantByExternalIdWithMetadata(
              attributeToAssign.externalId
            ),
          version,
          pollingConfig
        ),
      loggerInstance,
    });

    if (!succeeded) {
      failures += 1;
    }
  }

  return failures;
}

export async function getAttributesToRevoke(
  tenantSeeds: TenantSeed[],
  platformTenants: Tenant[],
  platformAttributes: Attribute[],
  attributeIdsExcludedFromAssignmentAndRevocation: Set<string> = new Set()
): Promise<
  Array<{
    tOrigin: string;
    tExternalId: string;
    aOrigin: string;
    aCode: string;
  }>
> {
  const tenantSeedsIndex = new Map(
    tenantSeeds.map((t) => [
      toTenantKey({ origin: t.origin, value: t.originId }),
      new Set(
        t.attributes.map((a) =>
          toAttributeKey({ origin: a.origin, code: a.code })
        )
      ),
    ])
  );

  const certifiedAttributes = new Map(
    platformAttributes
      .filter((a) => a.kind === attributeKind.certified && a.origin && a.code)
      .map((a) => [a.id, a])
  );

  const canBeRevoked = (
    attribute: {
      origin: string;
      code: string;
    },
    tenantExternalId: { origin: string; value: string }
  ): boolean => {
    if (attribute.origin !== PUBLIC_ADMINISTRATIONS_IDENTIFIER) {
      return false;
    }

    const registryAttributes = tenantSeedsIndex.get(
      toTenantKey(tenantExternalId)
    );
    if (!registryAttributes) {
      return true;
    }

    return !registryAttributes.has(
      toAttributeKey({ origin: attribute.origin, code: attribute.code })
    );
  };

  return platformTenants.flatMap((t) =>
    t.attributes
      .filter(
        (attribute) =>
          attribute.type === tenantAttributeType.CERTIFIED &&
          !attribute.revocationTimestamp
      )
      .map((attribute) => certifiedAttributes.get(attribute.id))
      .filter(
        (a): a is NonNullable<typeof a & { origin: string; code: string }> =>
          a?.origin !== undefined && a?.code !== undefined
      )
      .filter((a) => !attributeIdsExcludedFromAssignmentAndRevocation.has(a.id))
      .filter((a) =>
        canBeRevoked(
          {
            origin: a.origin,
            code: a.code,
          },
          t.externalId
        )
      )
      .map((a) => ({
        tOrigin: t.externalId.origin,
        tExternalId: t.externalId.value,
        aOrigin: a.origin,
        aCode: a.code,
      }))
  );
}

export async function revokeAttributes(
  attributesToRevoke: Array<{
    tOrigin: string;
    tExternalId: string;
    aOrigin: string;
    aCode: string;
  }>,
  tenantClient: TenantProcessClient,
  readModelServiceSQL: ReadModelServiceSQL,
  headers: InteropHeaders,
  loggerInstance: Logger,
  pollingConfig: PollingConfig
): Promise<number> {
  let failures = 0;

  for (const a of attributesToRevoke) {
    const succeeded = await runTenantOperation({
      description: `revoke of attribute ${a.aCode} from tenant ${a.tExternalId}`,
      startMessage: `Updating tenant ${a.tExternalId}. Revoking attribute ${a.aCode}`,
      command: () =>
        tenantClient.internalRevokeCertifiedAttribute(undefined, {
          params: {
            tOrigin: a.tOrigin,
            tExternalId: a.tExternalId,
            aOrigin: a.aOrigin,
            aExternalId: a.aCode,
          },
          headers,
        }),
      pollReadModel: (version) =>
        waitForReadModelMetadataVersion(
          () =>
            readModelServiceSQL.getTenantByExternalIdWithMetadata({
              origin: a.tOrigin,
              value: a.tExternalId,
            }),
          version,
          pollingConfig
        ),
      loggerInstance,
    });

    if (!succeeded) {
      failures += 1;
    }
  }

  return failures;
}

export type TenantParentUpdate = {
  tenant: Tenant;
  parentTenantId: TenantId | null;
  rootTenantId: TenantId | null;
};

export function getTenantParentUpdates(
  registryData: RegistryData,
  tenantsIndex: Map<string, Tenant>
): TenantParentUpdate[] {
  const updates: TenantParentUpdate[] = [];

  for (const institution of registryData.institutions) {
    if (institution.classification === AGENCY_CLASSIFICATION) {
      continue;
    }

    const tenant = tenantsIndex.get(
      toTenantKey({ origin: institution.origin, value: institution.originId })
    );
    if (!tenant) {
      continue;
    }

    const parent = tenantsIndex.get(
      toTenantKey({
        origin: institution.origin,
        value: institution.parentOriginId,
      })
    );
    const root = tenantsIndex.get(
      toTenantKey({
        origin: institution.origin,
        value: institution.rootOriginId,
      })
    );

    updates.push({
      tenant,
      parentTenantId: parent && root ? parent.id : null,
      rootTenantId: parent && root ? root.id : null,
    });
  }

  return updates;
}

export async function updateTenantsParent(
  updates: TenantParentUpdate[],
  tenantClient: TenantProcessClient,
  readModelServiceSQL: ReadModelServiceSQL,
  headers: InteropHeaders,
  loggerInstance: Logger,
  pollingConfig: PollingConfig
): Promise<number> {
  let failures = 0;

  for (const { tenant, parentTenantId, rootTenantId } of updates) {
    const { origin: tOrigin, value: tExternalId } = tenant.externalId;
    const details = `tenant ${tOrigin}/${tExternalId} with parentTenantId ${parentTenantId}, rootTenantId ${rootTenantId}`;

    const succeeded = await runTenantOperation({
      description: `parent update of ${details}`,
      startMessage: `Updating parent of ${details}`,
      command: () =>
        tenantClient.internalUpdateTenantParent(
          { parentTenantId, rootTenantId },
          { params: { tOrigin, tExternalId }, headers }
        ),
      pollReadModel: (version) =>
        waitForReadModelMetadataVersion(
          () =>
            readModelServiceSQL.getTenantByExternalIdWithMetadata(
              tenant.externalId
            ),
          version,
          pollingConfig
        ),
      loggerInstance,
    });

    if (!succeeded) {
      failures++;
    }
  }

  return failures;
}
