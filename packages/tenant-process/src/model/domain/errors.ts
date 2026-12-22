import { tenantErrorCodes } from "pagopa-interop-commons";
import {
  ApiError,
  AttributeId,
  DelegationId,
  EServiceId,
  TenantId,
  makeApiProblemBuilder,
} from "pagopa-interop-models";

export type ErrorCodes = keyof typeof tenantErrorCodes;

export const makeApiProblem = makeApiProblemBuilder(tenantErrorCodes);

export function verifiedAttributeSelfVerificationNotAllowed(): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenants are not allowed to verify own attributes`,
    code: "verifiedAttributeSelfVerificationNotAllowed",
    title: "Verified attribute self verification not allowed",
  });
}

export function verifiedAttributeSelfRevocationNotAllowed(): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenants are not allowed to revoke own attributes`,
    code: "verifiedAttributeSelfRevocationNotAllowed",
    title: "Verified attribute self revocation not allowed",
  });
}

export function attributeNotFound(identifier: string): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Attribute ${identifier} not found`,
    code: "attributeNotFound",
    title: "Attribute not found",
  });
}

export function tenantNotFound(tenantId: TenantId): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} not found`,
    code: "tenantNotFound",
    title: "Tenant not found",
  });
}

export function tenantNotAllowedForDelegation(
  tenantId: TenantId,
  origin: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} with external origin ${origin} is not allowed for delegation`,
    code: "tenantNotAllowedForDelegation",
    title: "Tenant not allowed for delegation",
  });
}

export function tenantNotFoundByExternalId(
  origin: string,
  code: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant with externalId ${origin}/${code} not found`,
    code: "tenantNotFoundByExternalId",
    title: "Tenant not found by externalId",
  });
}

export function tenantNotFoundByRemoteId(
  origin: string,
  remoteId: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant with remoteId ${origin}/${remoteId} not found`,
    code: "tenantNotFoundByRemoteId",
    title: "Tenant not found by remoteId",
  });
}

export function eServiceNotFound(eserviceId: EServiceId): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `EService ${eserviceId} not found`,
    code: "eServiceNotFound",
    title: "EService not found",
  });
}

export function verifiedAttributeNotFoundInTenant(
  tenantId: TenantId,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Verified attribute ${attributeId} not found in tenant ${tenantId}`,
    code: "verifiedAttributeNotFoundInTenant",
    title: "Verified attribute not found in tenant",
  });
}

export function expirationDateCannotBeInThePast(
  date: Date
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Expiration date ${date} cannot be in the past`,
    code: "expirationDateCannotBeInThePast",
    title: "Expiration date cannot be in the past",
  });
}

export function attributeVerificationNotAllowed(
  consumerId: string,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant is not allowed to verify attribute ${attributeId} for tenant ${consumerId}`,
    code: "attributeVerificationNotAllowed",
    title: "Attribute verification is not allowed",
  });
}

export function attributeRevocationNotAllowed(
  consumerId: string,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant is not allowed to revoke attribute ${attributeId} for tenant ${consumerId}`,
    code: "attributeRevocationNotAllowed",
    title: "Attribute revocation is not allowed",
  });
}

export function tenantNotFoundInVerifiers(
  requesterId: string,
  tenantId: TenantId,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${requesterId} not found in verifier for Tenant ${tenantId} and attribute ${attributeId}`,
    code: "tenantNotFoundInVerifiers",
    title: "Tenant not found in verifiers",
  });
}

export function tenantNotFoundBySelfcareId(
  selfcareId: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant with selfcareId ${selfcareId} not found`,
    code: "tenantNotFoundBySelfcareId",
    title: "Tenant not found by selfcareId",
  });
}

export function expirationDateNotFoundInVerifier(
  verifierId: string,
  attributeId: string,
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `ExpirationDate not found in verifier ${verifierId} for Tenant ${tenantId} and attribute ${attributeId}`,
    code: "expirationDateNotFoundInVerifier",
    title: "ExpirationDate not found in verifier",
  });
}
export function selfcareIdConflict({
  tenantId,
  existingSelfcareId,
  newSelfcareId,
}: {
  tenantId: TenantId;
  existingSelfcareId: string;
  newSelfcareId: string;
}): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Conflict on Tenant SelfCareId update for tenant ${tenantId}: old value ${existingSelfcareId} - new value ${newSelfcareId}`,
    code: "selfcareIdConflict",
    title: "Selfcare id conflict",
  });
}

export function tenantIsNotACertifier(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} not allowed to assign attributes`,
    code: "tenantIsNotACertifier",
    title: "Tenant is not a certifier",
  });
}

export function attributeDoesNotBelongToCertifier(
  attributeId: AttributeId,
  certifierId: TenantId,
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${certifierId} not allowed to assign certified attribute ${attributeId} to tenant ${tenantId}`,
    code: "attributeDoesNotBelongToCertifier",
    title: "Attribute does not belong to certifier",
  });
}

export function certifiedAttributeAlreadyAssigned(
  attributeId: AttributeId,
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Certified Attribute ${attributeId} already assigned to tenant ${tenantId}`,
    code: "certifiedAttributeAlreadyAssigned",
    title: "Certified attribute already assigned",
  });
}

export function certifiedDiscreteAttributeAlreadyAssigned(
  attributeId: AttributeId,
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Certified Discrete Attribute ${attributeId} already assigned to tenant ${tenantId}`,
    code: "certifiedDiscreteAttributeAlreadyAssigned",
    title: "Certified discrete attribute already assigned",
  });
}

export function attributeAlreadyRevoked(
  tenantId: TenantId,
  revokerId: TenantId,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Attribute ${attributeId} has been already revoked for ${tenantId} by ${revokerId}`,
    code: "attributeAlreadyRevoked",
    title: "Attribute is already revoked",
  });
}

export function attributeAlreadyVerified(
  tenantId: TenantId,
  verifierId: TenantId,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Attribute ${attributeId} has been already verified for ${tenantId} by ${verifierId}`,
    code: "attributeAlreadyVerified",
    title: "Attribute is already verified",
  });
}

export function certifiedDiscreteAttributeRevoked(
  tenantId: TenantId,
  attributeId: AttributeId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Certified Discrete Attribute ${attributeId} is revoked for tenant ${tenantId} and cannot be updated`,
    code: "certifiedDiscreteAttributeRevoked",
    title: "Certified discrete attribute revoked",
  });
}
export function mailNotFound(mailId: string): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Mail ${mailId} not found`,
    code: "mailNotFound",
    title: "Mail not found",
  });
}

export function mailAlreadyExists(): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Mail already exists`,
    code: "mailAlreadyExists",
    title: "Mail already exists",
  });
}

export function tenantIsAlreadyACertifier(
  tenantId: TenantId,
  certifierId: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} is already a certifier with certifierId ${certifierId}`,
    code: "tenantIsAlreadyACertifier",
    title: "Tenant is already a certifier",
  });
}

export function certifierWithExistingAttributes(
  tenantId: TenantId,
  certifierId: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} with certifierId ${certifierId} has already created attributes`,
    code: "certifierWithExistingAttributes",
    title: "Certifier with existing attributes",
  });
}

export function attributeNotFoundInTenant(
  attributeId: AttributeId,
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Attribute ${attributeId} not found in tenant ${tenantId}`,
    code: "attributeNotFoundInTenant",
    title: "Attribute not found in tenant",
  });
}

export function agreementNotFound(agreementId: string): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Agreement ${agreementId} not found`,
    code: "agreementNotFound",
    title: "Agreement not found",
  });
}

export function descriptorNotFoundInEservice(
  descriptorId: string,
  eserviceId: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Descriptor ${descriptorId} not found in EService ${eserviceId}`,
    code: "descriptorNotFoundInEservice",
    title: "Descriptor not found in EService",
  });
}

export function notValidMailAddress(): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Mail address not valid`,
    code: "notValidMailAddress",
    title: "Not valid mail address",
  });
}

export function delegationNotFound(
  delegationId: DelegationId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Delegation ${delegationId} not found`,
    code: "delegationNotFound",
    title: "Delegation not found",
  });
}

export function operationRestrictedToDelegate(): ApiError<ErrorCodes> {
  return new ApiError({
    detail: "Not allowed to add declared attribute",
    code: "operationRestrictedToDelegate",
    title: "Not allowed to add declared attribute",
  });
}

export function invalidTenantFeature(): ApiError<ErrorCodes> {
  return new ApiError({
    detail: "Tenant feature variant could not be determined",
    code: "invalidTenantFeature",
    title: "Invalid tenant feature",
  });
}

export function tenantUpdateVersionMismatch(
  tenantId: TenantId,
  expectedVersion: number,
  providedVersion: number
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} current version is ${expectedVersion}, but ${providedVersion} was provided`,
    code: "tenantUpdateVersionMismatch",
    title: "Tenant update version mismatch",
  });
}

export function tenantIsNotAooOrUo(tenantId: TenantId): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Only AOO/UO tenants can have parent/root references: ${tenantId}`,
    code: "tenantIsNotAooOrUo",
    title: "Tenant is not an AOO or UO",
  });
}

export function tenantParentRootReferencesMustBeBothSetOrNull(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Parent and root tenant references must both be set or both be null for tenant ${tenantId}`,
    code: "tenantParentRootReferencesMustBeBothSetOrNull",
    title: "Parent and root references must be set together",
  });
}

export function tenantCannotBeItsOwnParent(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} cannot be its own parent`,
    code: "tenantCannotBeItsOwnParent",
    title: "Tenant cannot be its own parent",
  });
}

export function tenantRootMustBeMainInstitution(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Root tenant reference must identify a main institution for tenant ${tenantId}`,
    code: "tenantRootMustBeMainInstitution",
    title: "Root tenant must be a main institution",
  });
}

export function aooTenantParentMustBeRootTenant(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `The parent of AOO tenant ${tenantId} must be the tenant representing the root institution`,
    code: "aooTenantParentMustBeRootTenant",
    title: "AOO tenant parent must be the root institution tenant",
  });
}

export function uoTenantParentMustBeRootTenantOrAooTenant(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `The parent of UO tenant ${tenantId} must be either the root tenant or an AOO tenant`,
    code: "uoTenantParentMustBeRootTenantOrAooTenant",
    title: "UO tenant parent must be the root tenant or an AOO",
  });
}

export function tenantContactNotFound(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `No contact found for tenant ${tenantId}`,
    code: "tenantContactNotFound",
    title: "Tenant contact not found",
  });
}

export function tenantMailsNotAllowed(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Mails are not allowed for tenant ${tenantId}: the tenant contact is managed by contactId`,
    code: "tenantMailsNotAllowed",
    title: "Tenant mails not allowed",
  });
}

export function tenantContactRequiresEventsV3(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} has a contact, which V2 events cannot carry: tenant events V3 must be enabled`,
    code: "tenantContactRequiresEventsV3",
    title: "Tenant contact requires tenant events V3",
  });
}

export function tenantLegacyMailsNotMigrated(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} still has legacy mails, which V3 events cannot carry: its legacy mails must be migrated to a contact before the tenant can be modified`,
    code: "tenantLegacyMailsNotMigrated",
    title: "Tenant legacy mails not migrated",
  });
}
