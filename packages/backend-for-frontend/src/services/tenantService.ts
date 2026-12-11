import {
  attributeRegistryApi,
  bffApi,
  tenantApi,
  SelfcareV2InstitutionClient,
} from "pagopa-interop-api-clients";
import {
  isDefined,
  isFeatureFlagEnabled,
  Logger,
  WithLogger,
} from "pagopa-interop-commons";
import {
  AgreementId,
  AttributeId,
  CorrelationId,
  DelegationId,
  TenantId,
  unsafeBrandId,
} from "pagopa-interop-models";

import {
  RegistryAttributesMap,
  tenantAttributeKind,
  toBffApiTenant,
  toBffApiCompactTenant,
  toBffApiParentTenants,
  toBffApiRequesterCertifiedAttributes,
  toBffApiCertifiedTenantAttributes,
  toBffApiCertifiedDiscreteTenantAttribute,
  toBffApiDeclaredTenantAttributes,
  toBffApiVerifiedTenantAttributes,
} from "../api/tenantApiConverter.js";
import {
  DelegationProcessClient,
  TenantProcessClient,
} from "../clients/clientsProvider.js";
import { config } from "../config/config.js";
import { BffAppContext } from "../utilities/context.js";
import {
  getOptionalTenantContact,
  tenantContactRequestError,
} from "../utilities/tenantContact.js";
import { getAllBulkAttributes } from "./attributeService.js";

async function getRegistryAttributesMap(
  tenantAttributesIds: string[],
  attributeRegistryProcessClient: attributeRegistryApi.AttributeProcessClient,
  headers: WithLogger<BffAppContext>["headers"]
): Promise<RegistryAttributesMap> {
  const registryAttributes = await getAllBulkAttributes(
    attributeRegistryProcessClient,
    headers,
    tenantAttributesIds
  );

  return new Map(registryAttributes.map((a) => [a.id, a]));
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function tenantServiceBuilder(
  tenantProcessClient: TenantProcessClient,
  attributeRegistryProcessClient: attributeRegistryApi.AttributeProcessClient,
  selfcareV2InstitutionClient: SelfcareV2InstitutionClient,
  delegationProcessClient: DelegationProcessClient
) {
  async function getLogoUrl(
    selfcareId: tenantApi.Tenant["selfcareId"],
    correlationId: CorrelationId,
    logger: Logger
  ): Promise<bffApi.CompactTenant["logoUrl"]> {
    if (!selfcareId) {
      return undefined;
    }

    try {
      const institution =
        await selfcareV2InstitutionClient.retrieveInstitutionByIdUsingGET({
          params: {
            id: selfcareId,
          },
          headers: {
            "X-Correlation-Id": correlationId,
          },
        });

      return institution.logo;
    } catch (error) {
      logger.warn(
        `Error retrieving logo for tenant ${selfcareId} from selfcare - ${error}`
      );
      return undefined;
    }
  }

  return {
    async getTenant(
      tenantId: TenantId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.Tenant> {
      logger.info(`Getting tenant with id ${tenantId}`);
      const tenant = await tenantProcessClient.tenant.getTenant({
        params: { id: tenantId },
        headers,
      });

      const certifiedAttributes = tenant.attributes
        .map((v) => v.certified)
        .filter(isDefined);

      const declaredAttributes = tenant.attributes
        .map((v) => v.declared)
        .filter(isDefined);

      const verifiedAttributes = tenant.attributes
        .map((v) => v.verified)
        .filter(isDefined);

      const certifiedDiscreteAttributes = tenant.attributes
        .map((v) => v.certifiedDiscrete)
        .filter(isDefined);

      const allAttributeIds = [
        ...certifiedAttributes,
        ...certifiedDiscreteAttributes,
        ...declaredAttributes,
        ...verifiedAttributes,
      ].map((v) => v.id);

      const registryAttributesMap = await getRegistryAttributesMap(
        allAttributeIds,
        attributeRegistryProcessClient,
        headers
      );

      const tenantContactMail = await getOptionalTenantContact(
        tenantProcessClient,
        tenant.id,
        { headers, logger }
      );
      return toBffApiTenant(
        tenant,
        certifiedAttributes,
        declaredAttributes,
        verifiedAttributes,
        registryAttributesMap,
        tenantContactMail
      );
    },
    async getTenants(
      name: string | undefined,
      features: tenantApi.TenantFeatureType[] | undefined,
      limit: number,
      { logger, headers, correlationId }: WithLogger<BffAppContext>
    ): Promise<bffApi.Tenants> {
      logger.info(`Getting tenants with name ${name}, limit ${limit}`);
      const offset = 0; // This BFF query gets only the limit as parameter, offset is always 0
      const pagedResults = await tenantProcessClient.tenant.getTenants({
        queries: {
          name,
          features,
          limit,
          offset,
        },
        headers,
      });

      const results = await Promise.all(
        pagedResults.results.map((tenant) =>
          toBffApiCompactTenant(tenant, (selfcareId) =>
            getLogoUrl(selfcareId, correlationId, logger)
          )
        )
      );
      return {
        results,
        pagination: {
          offset,
          limit,
          totalCount: pagedResults.totalCount,
        },
      };
    },
    async getConsumers(
      name: string | undefined,
      offset: number,
      limit: number,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CompactOrganizations> {
      logger.info(
        `Getting consumers with name ${name}, limit ${limit}, offset ${offset}`
      );
      const { results, totalCount } =
        await tenantProcessClient.tenant.getConsumers({
          queries: {
            name,
            offset,
            limit,
          },
          headers,
        });

      return {
        results: results.map((t) => ({
          id: t.id,
          name: t.name,
          subUnitType: t.subUnitType,
          parentTenants: toBffApiParentTenants(t.parentTenants),
          ...(t.selfcareId !== undefined ? { selfcareId: t.selfcareId } : {}),
        })),
        pagination: {
          offset,
          limit,
          totalCount,
        },
      };
    },
    async getProducers(
      name: string | undefined,
      offset: number,
      limit: number,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CompactOrganizations> {
      logger.info(
        `Getting producers with name ${name}, limit ${limit}, offset ${offset}`
      );
      const { results, totalCount } =
        await tenantProcessClient.tenant.getProducers({
          queries: {
            name,
            offset,
            limit,
          },
          headers,
        });

      return {
        results: results.map((t) => ({
          id: t.id,
          name: t.name,
          subUnitType: t.subUnitType,
          parentTenants: toBffApiParentTenants(t.parentTenants),
          ...(t.selfcareId !== undefined ? { selfcareId: t.selfcareId } : {}),
        })),
        pagination: {
          offset,
          limit,
          totalCount,
        },
      };
    },
    async getRequesterCertifiedAttributes(
      offset: number,
      limit: number,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.RequesterCertifiedAttributes> {
      logger.info(
        `Getting requester certified attributes with limit ${limit}, offset ${offset}`
      );
      const { results, totalCount } =
        await tenantProcessClient.tenant.getCertifiedAttributesByCertifier({
          queries: {
            offset,
            limit,
          },
          headers,
        });

      return {
        results: results.map(toBffApiRequesterCertifiedAttributes),
        pagination: {
          offset,
          limit,
          totalCount,
        },
      };
    },
    async getCertifiedAttributes(
      tenantId: TenantId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CertifiedAttributesResponse> {
      logger.info(`Getting certified attributes for tenant ${tenantId}`);
      const tenant = await tenantProcessClient.tenant.getTenant({
        params: { id: tenantId },
        headers,
      });

      const certifiedAttributes = tenant.attributes
        .map((v) => v.certified)
        .filter(isDefined);
      const certifiedDiscreteAttributes = tenant.attributes
        .map((v) => v.certifiedDiscrete)
        .filter(isDefined);

      const registryAttributesMap = await getRegistryAttributesMap(
        [...certifiedAttributes, ...certifiedDiscreteAttributes].map(
          (v) => v.id
        ),
        attributeRegistryProcessClient,
        headers
      );

      const attributes = toBffApiCertifiedTenantAttributes(
        [...certifiedAttributes, ...certifiedDiscreteAttributes],
        registryAttributesMap
      );

      return { attributes };
    },
    async getDeclaredAttributes(
      tenantId: TenantId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.DeclaredAttributesResponse> {
      logger.info(`Getting declared attributes for tenant ${tenantId}`);
      const tenant = await tenantProcessClient.tenant.getTenant({
        params: { id: tenantId },
        headers,
      });

      const declaredAttributes = tenant.attributes
        .map((v) => v.declared)
        .filter(isDefined);

      const registryAttributesMap = await getRegistryAttributesMap(
        declaredAttributes.map((v) => v.id),
        attributeRegistryProcessClient,
        headers
      );

      const attributes = toBffApiDeclaredTenantAttributes(
        declaredAttributes,
        registryAttributesMap
      );

      return { attributes };
    },
    async getVerifiedAttributes(
      tenantId: TenantId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.VerifiedAttributesResponse> {
      logger.info(`Getting verified attributes for tenant ${tenantId}`);
      const tenant = await tenantProcessClient.tenant.getTenant({
        params: { id: tenantId },
        headers,
      });

      const verifiedAttributes = tenant.attributes
        .map((v) => v.verified)
        .filter(isDefined);

      const registryAttributesMap = await getRegistryAttributesMap(
        verifiedAttributes.map((v) => v.id),
        attributeRegistryProcessClient,
        headers
      );

      const attributes = toBffApiVerifiedTenantAttributes(
        verifiedAttributes,
        registryAttributesMap
      );

      return { attributes };
    },
    async addCertifiedAttribute(
      tenantId: TenantId,
      seed: bffApi.CertifiedTenantAttributeSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Adding certified attribute ${seed.id} to tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.addCertifiedAttribute(seed, {
        params: { tenantId },
        headers,
      });
    },
    async addCertifiedDiscreteAttribute(
      tenantId: TenantId,
      seed: bffApi.CertifiedDiscreteTenantAttributeSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Adding certified discrete attribute ${seed.id} to tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.addCertifiedDiscreteAttribute(
        seed,
        {
          params: { tenantId },
          headers,
        }
      );
    },
    async addDeclaredAttribute(
      seed: bffApi.DeclaredTenantAttributeSeed,
      { authData, logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(`Adding declared attribute ${seed.id} to requester Tenant`);

      const targetTenantId: TenantId = seed.delegationId
        ? unsafeBrandId(
            (
              await delegationProcessClient.delegation.getDelegation({
                params: { delegationId: seed.delegationId },
                headers,
              })
            ).delegatorId
          )
        : authData.organizationId;

      await tenantProcessClient.tenantAttribute.addDeclaredAttribute(seed, {
        params: { tenantId: targetTenantId },
        headers,
      });
    },
    async verifyVerifiedAttribute(
      tenantId: TenantId,
      seed: bffApi.VerifiedTenantAttributeSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Verifying verified attribute ${seed.id} for tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.verifyVerifiedAttribute(seed, {
        params: { tenantId },
        headers,
      });
    },
    async updateVerifiedAttribute(
      tenantId: TenantId,
      attributeId: AttributeId,
      seed: bffApi.UpdateVerifiedTenantAttributeSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Updating verified attribute ${attributeId} for tenant ${tenantId}`
      );
      await tenantProcessClient.tenant.updateVerifiedAttribute(seed, {
        params: { tenantId, attributeId },
        headers,
      });
    },
    async revokeDeclaredAttribute(
      attributeId: AttributeId,
      { authData, logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Revoking declared attribute ${attributeId} for requester Tenant`
      );
      await tenantProcessClient.tenantAttribute.revokeDeclaredAttribute(
        undefined,
        {
          params: { tenantId: authData.organizationId, attributeId },
          headers,
        }
      );
    },
    async revokeCertifiedAttribute(
      tenantId: TenantId,
      attributeId: AttributeId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Revoking certified attribute ${attributeId} for tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.revokeCertifiedAttributeById(
        undefined,
        {
          params: { tenantId, attributeId },
          headers,
        }
      );
    },
    async revokeCertifiedDiscreteAttribute(
      tenantId: TenantId,
      attributeId: AttributeId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Revoking certified discrete attribute ${attributeId} for tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.revokeCertifiedDiscreteAttributeById(
        undefined,
        {
          params: { tenantId, attributeId },
          headers,
        }
      );
    },
    async updateCertifiedDiscreteAttribute(
      tenantId: TenantId,
      attributeId: AttributeId,
      seed: bffApi.UpdateCertifiedDiscreteTenantAttributeSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Updating certified discrete attribute ${attributeId} for tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.updateCertifiedDiscreteAttributeById(
        seed,
        {
          params: { tenantId, attributeId },
          headers,
        }
      );
    },
    async revokeVerifiedAttribute(
      tenantId: TenantId,
      attributeId: AttributeId,
      agreementId: AgreementId,
      delegationId: DelegationId | undefined,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Revoking verified attribute ${attributeId} for tenant ${tenantId}`
      );
      await tenantProcessClient.tenantAttribute.revokeVerifiedAttribute(
        undefined,
        {
          params: { tenantId, attributeId },
          queries: { agreementId, delegationId },
          headers,
        }
      );
    },
    async addTenantMail(
      tenantId: TenantId,
      seed: bffApi.MailSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(`Adding mail of kind ${seed.kind} to tenant ${tenantId}`);
      await tenantProcessClient.tenant.addTenantMail(seed, {
        params: { tenantId },
        headers,
      });
    },
    async deleteTenantMail(
      tenantId: TenantId,
      mailId: string,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(`Deleting mail from tenant ${tenantId}`);
      await tenantProcessClient.tenant.deleteTenantMail(undefined, {
        params: { tenantId, mailId },
        headers,
      });
    },
    async setTenantContact(
      tenantId: TenantId,
      { address }: bffApi.TenantContactSeed,
      ctx: WithLogger<BffAppContext>
    ): Promise<void> {
      await tenantProcessClient.tenant
        .addTenantContact(
          { address },
          {
            params: { tenantId },
            headers: ctx.headers,
          }
        )
        .catch((error: unknown) => {
          throw tenantContactRequestError(error);
        });
    },
    async deleteTenantContact(
      tenantId: TenantId,
      { headers }: WithLogger<BffAppContext>
    ): Promise<void> {
      await tenantProcessClient.tenant.deleteTenantContact(undefined, {
        params: { tenantId },
        headers,
      });
    },
    async updateTenantDelegatedFeatures(
      delegatedFeatures: bffApi.TenantDelegatedFeaturesFlagsUpdateSeed,
      { logger, headers, authData }: WithLogger<BffAppContext>
    ): Promise<void> {
      logger.info(
        `Assigning delegated producer feature to tenant ${authData.organizationId}`
      );
      await tenantProcessClient.tenant.updateTenantDelegatedFeatures(
        delegatedFeatures,
        { headers }
      );
    },
    async isTenantAllowedToDelegation(
      tenantId: TenantId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.IsTenantAllowedToDelegation> {
      logger.info(
        `Checking if tenant ${tenantId} is allowed to use delegations`
      );

      if (isFeatureFlagEnabled(config, "featureFlagDelegationConstraintSkip")) {
        return { isAllowed: true };
      }

      const tenant = await tenantProcessClient.tenant.getTenant({
        params: { id: tenantId },
        headers,
      });

      const isAllowed = (tenant.attributes ?? []).some(
        (attr) =>
          attr.certified &&
          attr.certified.id === config.delegationsAllowedAttributeId &&
          !attr.certified.revocationTimestamp
      );

      return { isAllowed };
    },
  };
}

export function enhanceTenantAttributes(
  tenantAttributes: tenantApi.TenantAttribute[],
  registryAttributes: attributeRegistryApi.Attribute[]
): bffApi.TenantAttributes {
  const registryAttributesMap: Map<string, bffApi.Attribute> = new Map(
    registryAttributes.map((attribute) => [attribute.id, attribute])
  );

  const declared = tenantAttributes
    .map((attr) => getDeclaredTenantAttribute(attr, registryAttributesMap))
    .filter(isDefined);

  const certifiedAttributes = tenantAttributes
    .map((attr) => getCertifiedTenantAttribute(attr, registryAttributesMap))
    .filter(isDefined);
  const certifiedDiscreteAttributes = tenantAttributes
    .map((attr) =>
      getCertifiedDiscreteTenantAttribute(attr, registryAttributesMap)
    )
    .filter(isDefined);

  const verified = tenantAttributes
    .map((attr) => toApiVerifiedTenantAttribute(attr, registryAttributesMap))
    .filter(isDefined);

  return {
    certified: [...certifiedAttributes, ...certifiedDiscreteAttributes],
    declared,
    verified,
  };
}

function getDeclaredTenantAttribute(
  attribute: tenantApi.TenantAttribute,
  registryAttributeMap: Map<string, attributeRegistryApi.Attribute>
): bffApi.DeclaredTenantAttribute | undefined {
  if (!attribute.declared) {
    return undefined;
  }
  const registryAttribute = registryAttributeMap.get(attribute.declared.id);
  if (!registryAttribute) {
    return undefined;
  }

  return {
    kind: tenantAttributeKind.declared,
    id: attribute.declared.id,
    name: registryAttribute.name,
    description: registryAttribute.description,
    assignmentTimestamp: attribute.declared.assignmentTimestamp,
    revocationTimestamp: attribute.declared.revocationTimestamp,
    delegationId: attribute.declared.delegationId,
  };
}

function getCertifiedTenantAttribute(
  attribute: tenantApi.TenantAttribute,
  registryAttributeMap: Map<string, attributeRegistryApi.Attribute>
): bffApi.CertifiedTenantAttribute | undefined {
  if (!attribute.certified) {
    return undefined;
  }
  const registryAttribute = registryAttributeMap.get(attribute.certified.id);
  if (!registryAttribute) {
    return undefined;
  }

  return {
    kind: tenantAttributeKind.certified,
    id: attribute.certified.id,
    name: registryAttribute.name,
    description: registryAttribute.description,
    assignmentTimestamp: attribute.certified.assignmentTimestamp,
    revocationTimestamp: attribute.certified.revocationTimestamp,
    subunitPropagationEnabled: registryAttribute.subunitPropagationEnabled,
  };
}

function getCertifiedDiscreteTenantAttribute(
  attribute: tenantApi.TenantAttribute,
  registryAttributeMap: Map<string, attributeRegistryApi.Attribute>
): bffApi.CertifiedDiscreteTenantAttribute | undefined {
  return attribute.certifiedDiscrete
    ? toBffApiCertifiedDiscreteTenantAttribute(
        attribute.certifiedDiscrete,
        registryAttributeMap
      )
    : undefined;
}

function toApiVerifiedTenantAttribute(
  attribute: tenantApi.TenantAttribute,
  registryAttributeMap: Map<string, attributeRegistryApi.Attribute>
): bffApi.VerifiedTenantAttribute | undefined {
  if (!attribute.verified) {
    return undefined;
  }
  const registryAttribute = registryAttributeMap.get(attribute.verified.id);
  if (!registryAttribute) {
    return undefined;
  }

  return {
    kind: tenantAttributeKind.verified,
    id: attribute.verified.id,
    name: registryAttribute.name,
    description: registryAttribute.description,
    assignmentTimestamp: attribute.verified.assignmentTimestamp,
    verifiedBy: attribute.verified.verifiedBy,
    revokedBy: attribute.verified.revokedBy,
  };
}

export type TenantService = ReturnType<typeof tenantServiceBuilder>;
