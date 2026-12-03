import {
  attributeRegistryApi,
  bffApi,
  tenantApi,
} from "pagopa-interop-api-clients";
import { isDefined } from "pagopa-interop-commons";
import {
  CertifiedTenantAttribute,
  CertifiedDiscreteTenantAttribute,
  DeclaredTenantAttribute,
  DelegationId,
  Tenant,
  TenantAttribute,
  TenantMail,
  VerifiedTenantAttribute,
  tenantAttributeType,
  unsafeBrandId,
} from "pagopa-interop-models";

import { getLatestTenantContactEmail } from "../model/modelMappingUtils.js";

export const tenantAttributeKind = {
  certified: "CERTIFIED",
  certifiedDiscrete: "CERTIFIED_DISCRETE",
  declared: "DECLARED",
  verified: "VERIFIED",
} as const satisfies Record<string, bffApi.AttributeKind>;

function toTenantAttribute(att: tenantApi.TenantAttribute): TenantAttribute[] {
  const certified: CertifiedTenantAttribute | undefined = att.certified && {
    id: unsafeBrandId(att.certified.id),
    type: tenantAttributeType.CERTIFIED,
    revocationTimestamp: att.certified.revocationTimestamp
      ? new Date(att.certified.revocationTimestamp)
      : undefined,
    assignmentTimestamp: new Date(att.certified.assignmentTimestamp),
  };

  const verified: VerifiedTenantAttribute | undefined = att.verified && {
    id: unsafeBrandId(att.verified.id),
    type: tenantAttributeType.VERIFIED,
    assignmentTimestamp: new Date(att.verified.assignmentTimestamp),
    verifiedBy: att.verified.verifiedBy.map((v) => ({
      id: unsafeBrandId(v.id),
      verificationDate: new Date(v.verificationDate),
      expirationDate: v.expirationDate ? new Date(v.expirationDate) : undefined,
      extensionDate: v.extensionDate ? new Date(v.extensionDate) : undefined,
      delegationId: v.delegationId
        ? unsafeBrandId<DelegationId>(v.delegationId)
        : undefined,
    })),
    revokedBy: att.verified.revokedBy.map((r) => ({
      id: unsafeBrandId(r.id),
      verificationDate: new Date(r.verificationDate),
      revocationDate: new Date(r.revocationDate),
      expirationDate: r.expirationDate ? new Date(r.expirationDate) : undefined,
      extensionDate: r.extensionDate ? new Date(r.extensionDate) : undefined,
      delegationId: r.delegationId
        ? unsafeBrandId<DelegationId>(r.delegationId)
        : undefined,
    })),
  };

  const declared: DeclaredTenantAttribute | undefined = att.declared && {
    id: unsafeBrandId(att.declared.id),
    type: tenantAttributeType.DECLARED,
    assignmentTimestamp: new Date(att.declared.assignmentTimestamp),
    revocationTimestamp: att.declared.revocationTimestamp
      ? new Date(att.declared.revocationTimestamp)
      : undefined,
    delegationId: att.declared.delegationId
      ? unsafeBrandId<DelegationId>(att.declared.delegationId)
      : undefined,
  };

  const certifiedDiscrete: CertifiedDiscreteTenantAttribute | undefined =
    att.certifiedDiscrete && {
      id: unsafeBrandId(att.certifiedDiscrete.id),
      type: tenantAttributeType.CERTIFIED_DISCRETE,
      assignmentTimestamp: new Date(att.certifiedDiscrete.assignmentTimestamp),
      revocationTimestamp: att.certifiedDiscrete.revocationTimestamp
        ? new Date(att.certifiedDiscrete.revocationTimestamp)
        : undefined,
      discreteValue: att.certifiedDiscrete.discreteValue,
    };

  return [certified, verified, declared, certifiedDiscrete].filter(
    (a): a is TenantAttribute => !!a
  );
}

export function tenantAttributesFromApi(
  tenantApiAttributes: tenantApi.Tenant["attributes"]
): Tenant["attributes"] {
  return tenantApiAttributes.map(toTenantAttribute).flat();
}

export const toBffApiRequesterCertifiedAttributes = (
  input: tenantApi.CertifiedAttribute
): bffApi.RequesterCertifiedAttribute => ({
  tenantId: input.id,
  tenantName: input.name,
  attributeId: input.attributeId,
  attributeName: input.attributeName,
  kind: input.kind,
  discreteValue: input.discreteValue,
  ...(input.subUnitType ? { tenantSubUnitType: input.subUnitType } : {}),
  ...(input.parentTenants
    ? { parentTenants: toBffApiParentTenants(input.parentTenants) }
    : {}),
});

export type RegistryAttributesMap = Map<
  attributeRegistryApi.Attribute["id"],
  attributeRegistryApi.Attribute
>;

export function getSubunitPropagationFlags(
  tenant: tenantApi.Tenant,
  registryAttribute: attributeRegistryApi.Attribute
): Pick<
  bffApi.StandardCertifiedTenantAttribute,
  | "subunitPropagationEnabled"
  | "isPropagationEnabledToSubunits"
  | "isPropagatedFromRootTenant"
> {
  const propagationEnabled =
    registryAttribute.subunitPropagationEnabled === true;
  const isSubunit = tenant.subUnitType !== undefined;

  return {
    subunitPropagationEnabled: registryAttribute.subunitPropagationEnabled,
    isPropagationEnabledToSubunits: propagationEnabled && !isSubunit,
    isPropagatedFromRootTenant: propagationEnabled && isSubunit,
  };
}

const toBffApiCertifiedTenantAttribute = (
  tenantAttribute: tenantApi.CertifiedTenantAttribute,
  registryAttributesMap: RegistryAttributesMap,
  tenant: tenantApi.Tenant
): bffApi.CertifiedTenantAttribute | undefined => {
  const registryAttribute = registryAttributesMap.get(tenantAttribute.id);

  return registryAttribute
    ? {
        kind: tenantAttributeKind.certified,
        id: tenantAttribute.id,
        name: registryAttribute.name,
        description: registryAttribute.description,
        assignmentTimestamp: tenantAttribute.assignmentTimestamp,
        revocationTimestamp: tenantAttribute.revocationTimestamp,
        ...getSubunitPropagationFlags(tenant, registryAttribute),
      }
    : undefined;
};

export const toBffApiCertifiedDiscreteTenantAttribute = (
  tenantAttribute: tenantApi.CertifiedDiscreteTenantAttribute,
  registryAttributesMap: RegistryAttributesMap,
  tenant: tenantApi.Tenant
): bffApi.CertifiedDiscreteTenantAttribute | undefined => {
  const registryAttribute = registryAttributesMap.get(tenantAttribute.id);

  return registryAttribute
    ? {
        kind: tenantAttributeKind.certifiedDiscrete,
        id: tenantAttribute.id,
        name: registryAttribute.name,
        description: registryAttribute.description,
        assignmentTimestamp: tenantAttribute.assignmentTimestamp,
        revocationTimestamp: tenantAttribute.revocationTimestamp,
        discreteValue: tenantAttribute.discreteValue,
        ...getSubunitPropagationFlags(tenant, registryAttribute),
      }
    : undefined;
};

const toBffApiDeclaredTenantAttribute = (
  tenantAttribute: tenantApi.DeclaredTenantAttribute,
  registryAttributesMap: RegistryAttributesMap
  // eslint-disable-next-line sonarjs/no-identical-functions
): bffApi.DeclaredTenantAttribute | undefined => {
  const registryAttribute = registryAttributesMap.get(tenantAttribute.id);

  return registryAttribute
    ? {
        kind: tenantAttributeKind.declared,
        id: tenantAttribute.id,
        name: registryAttribute.name,
        description: registryAttribute.description,
        assignmentTimestamp: tenantAttribute.assignmentTimestamp,
        revocationTimestamp: tenantAttribute.revocationTimestamp,
        delegationId: tenantAttribute.delegationId,
      }
    : undefined;
};

const toBffApiVerifiedTenantAttribute = (
  tenantAttribute: tenantApi.VerifiedTenantAttribute,
  registryAttributesMap: RegistryAttributesMap
): bffApi.VerifiedTenantAttribute | undefined => {
  const registryAttribute = registryAttributesMap.get(tenantAttribute.id);

  return registryAttribute
    ? {
        kind: tenantAttributeKind.verified,
        id: tenantAttribute.id,
        name: registryAttribute.name,
        description: registryAttribute.description,
        assignmentTimestamp: tenantAttribute.assignmentTimestamp,
        verifiedBy: tenantAttribute.verifiedBy,
        revokedBy: tenantAttribute.revokedBy,
      }
    : undefined;
};

export function toBffApiCertifiedTenantAttributes(
  certifiedAttributes: Array<
    | tenantApi.CertifiedTenantAttribute
    | tenantApi.CertifiedDiscreteTenantAttribute
  >,
  registryAttributesMap: RegistryAttributesMap,
  tenant: tenantApi.Tenant
): bffApi.CertifiedAttributesResponse["attributes"] {
  return certifiedAttributes
    .map((tenantAttribute) =>
      "discreteValue" in tenantAttribute
        ? toBffApiCertifiedDiscreteTenantAttribute(
            tenantAttribute,
            registryAttributesMap,
            tenant
          )
        : toBffApiCertifiedTenantAttribute(
            tenantAttribute,
            registryAttributesMap,
            tenant
          )
    )
    .filter(isDefined);
}

export function toBffApiDeclaredTenantAttributes(
  declaredAttributes: tenantApi.DeclaredTenantAttribute[],
  registryAttributesMap: RegistryAttributesMap
): bffApi.DeclaredTenantAttribute[] {
  return declaredAttributes
    .map((tenantAttribute) =>
      toBffApiDeclaredTenantAttribute(tenantAttribute, registryAttributesMap)
    )
    .filter(isDefined);
}

export function toBffApiVerifiedTenantAttributes(
  verifiedAttributes: tenantApi.VerifiedTenantAttribute[],
  registryAttributesMap: RegistryAttributesMap
): bffApi.VerifiedTenantAttribute[] {
  return verifiedAttributes
    .map((tenantAttribute) =>
      toBffApiVerifiedTenantAttribute(tenantAttribute, registryAttributesMap)
    )
    .filter(isDefined);
}

export function toBffApiTenant(
  tenant: tenantApi.Tenant,
  certifiedAttributes: tenantApi.CertifiedTenantAttribute[],
  declaredAttributes: tenantApi.DeclaredTenantAttribute[],
  verifiedAttributes: tenantApi.VerifiedTenantAttribute[],
  registryAttributesMap: RegistryAttributesMap
): bffApi.Tenant {
  const certifiedDiscreteAttributes: tenantApi.CertifiedDiscreteTenantAttribute[] =
    tenant.attributes.flatMap((attribute) =>
      attribute.certifiedDiscrete ? [attribute.certifiedDiscrete] : []
    );

  return {
    id: tenant.id,
    selfcareId: tenant.selfcareId,
    externalId: tenant.externalId,
    kind: tenant.kind,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
    name: tenant.name,
    features: tenant.features,
    onboardedAt: tenant.onboardedAt,
    subUnitType: tenant.subUnitType,
    parentTenants: toBffApiParentTenants(tenant.parentTenants),
    remoteIds: tenant.remoteIds,
    selfcareInstitutionType: tenant.selfcareInstitutionType,
    contactMail: getLatestTenantContactEmail(tenant),
    attributes: {
      certified: toBffApiCertifiedTenantAttributes(
        [...certifiedAttributes, ...certifiedDiscreteAttributes],
        registryAttributesMap,
        tenant
      ),
      declared: toBffApiDeclaredTenantAttributes(
        declaredAttributes,
        registryAttributesMap
      ),
      verified: toBffApiVerifiedTenantAttributes(
        verifiedAttributes,
        registryAttributesMap
      ),
    },
  };
}

export function toBffApiParentTenants(
  parentTenants: tenantApi.ParentTenant[] | undefined
): bffApi.ParentTenant[] | undefined {
  return parentTenants?.map(({ id, name, subUnitType }) => ({
    id,
    name,
    subUnitType,
  }));
}

export async function toBffApiCompactTenant(
  tenant: tenantApi.Tenant,
  getLogoUrl: (
    selfcareId: tenantApi.Tenant["selfcareId"]
  ) => Promise<bffApi.CompactTenant["logoUrl"]>
): Promise<bffApi.CompactTenant> {
  return {
    id: tenant.id,
    name: tenant.name,
    subUnitType: tenant.subUnitType,
    parentTenants: toBffApiParentTenants(tenant.parentTenants),
    selfcareId: tenant.selfcareId,
    logoUrl: await getLogoUrl(tenant.selfcareId),
  };
}

export function fromApiTenantMail(mail: tenantApi.Mail): TenantMail {
  return {
    id: mail.id,
    kind: mail.kind,
    address: mail.address,
    createdAt: new Date(mail.createdAt),
    description: mail.description,
  };
}

export function toBffTenantMail(mail: TenantMail): bffApi.Mail {
  return {
    address: mail.address,
    description: mail.description,
  };
}
