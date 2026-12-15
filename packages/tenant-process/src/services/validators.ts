import {
  isFeatureFlagEnabled,
  M2MAdminAuthData,
  M2MAuthData,
  UIAuthData,
} from "pagopa-interop-commons";
import {
  Attribute,
  AttributeId,
  CertifiedTenantAttribute,
  CONTRACT_AUTHORITY_PUBLIC_SERVICES_MANAGERS,
  ExternalId,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  PUBLIC_SERVICES_MANAGERS,
  Tenant,
  TenantAttribute,
  TenantFeatureCertifier,
  TenantId,
  TenantKind,
  TenantVerifier,
  VerifiedTenantAttribute,
  WithMetadata,
  operationForbidden,
  tenantAttributeType,
  tenantKind,
  TenantFeature,
  Agreement,
  Delegation,
  DelegationId,
  SCP,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import { config } from "../config/config.js";
import {
  expirationDateCannotBeInThePast,
  tenantNotFoundInVerifiers,
  verifiedAttributeNotFoundInTenant,
  selfcareIdConflict,
  expirationDateNotFoundInVerifier,
  tenantIsNotACertifier,
  attributeNotFound,
  eServiceNotFound,
  descriptorNotFoundInEservice,
  operationRestrictedToDelegate,
  tenantNotAllowedForDelegation,
  tenantMailsNotAllowed,
} from "../model/domain/errors.js";
import { ReadModelServiceSQL } from "./readModelServiceSQL.js";

export function assertVerifiedAttributeExistsInTenant(
  attributeId: AttributeId,
  attribute: TenantAttribute | undefined,
  tenant: WithMetadata<Tenant>
): asserts attribute is NonNullable<VerifiedTenantAttribute> {
  if (!attribute || attribute.type !== tenantAttributeType.VERIFIED) {
    throw verifiedAttributeNotFoundInTenant(tenant.data.id, attributeId);
  }
}

export async function assertVerifiedAttributeOperationAllowed({
  requesterId,
  producerDelegation,
  delegationId,
  attributeId,
  agreement,
  readModelService,
  error,
}: {
  requesterId: TenantId;
  producerDelegation: Delegation | undefined;
  delegationId: DelegationId | undefined;
  attributeId: AttributeId;
  agreement: Agreement;
  readModelService: ReadModelServiceSQL;
  error: Error;
}): Promise<void> {
  if (
    producerDelegation &&
    (producerDelegation.delegateId !== requesterId ||
      producerDelegation.id !== delegationId)
  ) {
    throw error;
  }

  if (
    !producerDelegation &&
    (requesterId !== agreement.producerId || delegationId !== undefined)
  ) {
    throw error;
  }

  const descriptorId = agreement.descriptorId;

  const eservice = await readModelService.getEServiceById(agreement.eserviceId);

  if (!eservice) {
    throw eServiceNotFound(agreement.eserviceId);
  }

  const descriptor = eservice.descriptors.find(
    (descriptor) => descriptor.id === descriptorId
  );

  if (!descriptor) {
    throw descriptorNotFoundInEservice(eservice.id, descriptorId);
  }

  const attributeIds = new Set(
    descriptor.attributes.verified.flatMap((attribute) =>
      attribute.map((a) => a.id)
    )
  );

  // Check if attribute is allowed
  if (!attributeIds.has(attributeId)) {
    throw error;
  }
}

export function assertOrganizationVerifierExist(
  verifierId: string,
  tenantId: TenantId,
  attributeId: AttributeId,
  tenantVerifier: TenantVerifier | undefined
): asserts tenantVerifier is NonNullable<TenantVerifier> {
  if (tenantVerifier === undefined) {
    throw tenantNotFoundInVerifiers(verifierId, tenantId, attributeId);
  }
}

export function assertExpirationDateExist(
  tenantId: TenantId,
  attributeId: string,
  verifierId: string,
  expirationDate: Date | undefined
): asserts expirationDate is Date {
  if (expirationDate === undefined) {
    throw expirationDateNotFoundInVerifier(verifierId, attributeId, tenantId);
  }
}

export function getTenantKind(
  attributes: ExternalId[],
  externalId: ExternalId,
  selfcareInstitutionType: string | undefined
): TenantKind {
  if (selfcareInstitutionType === SCP) {
    return tenantKind.SCP;
  }

  return match(externalId.origin)
    .with(PUBLIC_ADMINISTRATIONS_IDENTIFIER, () => {
      const isGSP = attributes.some(
        (attr) =>
          attr.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER &&
          (attr.value === PUBLIC_SERVICES_MANAGERS ||
            attr.value === CONTRACT_AUTHORITY_PUBLIC_SERVICES_MANAGERS)
      );
      return isGSP ? tenantKind.GSP : tenantKind.PA;
    })
    .otherwise(() => tenantKind.PRIVATE);
}

export async function assertRequesterAllowed(
  tenantId: TenantId,
  authData: UIAuthData | M2MAuthData | M2MAdminAuthData
): Promise<void> {
  if (tenantId !== authData.organizationId) {
    throw operationForbidden;
  }
}

export function assertRequesterCanManageDeclaredAttribute(
  targetTenantId: TenantId,
  requesterId: TenantId,
  delegation: Delegation | undefined
): void {
  if (delegation === undefined) {
    if (targetTenantId !== requesterId) {
      throw operationForbidden;
    }
    return;
  }

  if (delegation.delegateId !== requesterId) {
    throw operationRestrictedToDelegate();
  }

  if (delegation.delegatorId !== targetTenantId) {
    throw operationForbidden;
  }
}

export function assertTenantMailsAllowed(tenantId: TenantId): void {
  if (isFeatureFlagEnabled(config, "featureFlagTenantEventsV3")) {
    throw tenantMailsNotAllowed(tenantId);
  }
}

export function assertTenantAllowedForDelegation(tenant: Tenant): void {
  if (isFeatureFlagEnabled(config, "featureFlagDelegationConstraintSkip")) {
    return;
  }

  const hasAttribute = tenant.attributes.some(
    (attr): attr is CertifiedTenantAttribute =>
      attr.type === tenantAttributeType.CERTIFIED &&
      attr.id === config.delegationsAllowedAttributeId &&
      !attr.revocationTimestamp
  );

  if (!hasAttribute) {
    throw tenantNotAllowedForDelegation(tenant.id, tenant.externalId.origin);
  }
}

export async function getTenantKindLoadingCertifiedAttributes(
  readModelService: ReadModelServiceSQL,
  attributes: TenantAttribute[],
  externalId: ExternalId,
  selfcareInstitutionType: string | undefined
): Promise<TenantKind> {
  function getCertifiedAttributesIds(
    attributes: TenantAttribute[]
  ): AttributeId[] {
    return attributes.flatMap((attr) =>
      attr.type === tenantAttributeType.CERTIFIED ? attr.id : []
    );
  }

  const convertAttributes = (attributes: Attribute[]): ExternalId[] =>
    attributes.flatMap((attr) => {
      const origin = attr.origin;
      const code = attr.code;

      if (origin !== undefined && code !== undefined) {
        return { origin, value: code } as ExternalId;
      } else {
        return [];
      }
    });

  const tenantAttributesIds = getCertifiedAttributesIds(attributes);
  const retrievedAttributes =
    await readModelService.getAttributesById(tenantAttributesIds);
  tenantAttributesIds.forEach((attributeId) => {
    if (!retrievedAttributes.some((attr) => attr.id === attributeId)) {
      throw attributeNotFound(attributeId);
    }
  });
  const extIds = convertAttributes(retrievedAttributes);
  return getTenantKind(extIds, externalId, selfcareInstitutionType);
}

export function assertValidExpirationDate(
  expirationDate: Date | undefined
): void {
  if (expirationDate && expirationDate < new Date()) {
    throw expirationDateCannotBeInThePast(expirationDate);
  }
}

export function assertOrganizationIsInAttributeVerifiers(
  verifierId: string,
  tenantId: TenantId,
  attribute: VerifiedTenantAttribute
): void {
  if (!attribute.verifiedBy.some((v) => v.id === verifierId)) {
    throw tenantNotFoundInVerifiers(verifierId, tenantId, attribute.id);
  }
}

export function evaluateNewSelfcareId({
  tenant,
  newSelfcareId,
}: {
  tenant: Tenant;
  newSelfcareId: string;
}): void {
  if (tenant.selfcareId && tenant.selfcareId !== newSelfcareId) {
    throw selfcareIdConflict({
      tenantId: tenant.id,
      existingSelfcareId: tenant.selfcareId,
      newSelfcareId,
    });
  }
}

export function retrieveCertifierId(tenant: Tenant): string {
  const certifierFeature = tenant.features.find(
    (f): f is TenantFeatureCertifier => f.type === "PersistentCertifier"
  )?.certifierId;

  if (!certifierFeature) {
    throw tenantIsNotACertifier(tenant.id);
  }
  return certifierFeature;
}

export function isFeatureAssigned(
  tenant: Tenant,
  featureType: TenantFeature["type"]
): boolean {
  return tenant.features.some((f) => f.type === featureType);
}
