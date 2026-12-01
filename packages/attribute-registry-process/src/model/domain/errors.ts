import { attributeRegistryErrorCodes } from "pagopa-interop-commons";
import {
  ApiError,
  AttributeId,
  TenantId,
  makeApiProblemBuilder,
} from "pagopa-interop-models";

export type ErrorCodes = keyof typeof attributeRegistryErrorCodes;

export const makeApiProblem = makeApiProblemBuilder(
  attributeRegistryErrorCodes
);

export function attributeNotFound(identifier: string): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Attribute ${identifier} not found`,
    code: "attributeNotFound",
    title: "Attribute not found",
  });
}

export function attributeDuplicateByName(
  attributeName: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `An attribute with name ${attributeName} already exists`,
    code: "attributeDuplicate",
    title: "Duplicate attribute name",
  });
}

export function attributeDuplicateByCodeOriginOrName(
  attributeName: string,
  attributeCode: string,
  attributeOrigin: string
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `An attribute with name ${attributeName} or code ${attributeCode} and origin ${attributeOrigin} already exists`,
    code: "attributeDuplicate",
    title: "Duplicate attribute name or code",
  });
}

export function originNotCompliant(origin: string): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Requester origin ${origin} is not allowed`,
    code: "originNotCompliant",
    title: "Origin is not compliant",
  });
}

export function tenantNotFound(tenantId: TenantId): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} not found`,
    code: "tenantNotFound",
    title: "Tenant not found",
  });
}

export function tenantIsNotACertifier(
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Tenant ${tenantId} is not a Certifier`,
    code: "tenantIsNotACertifier",
    title: "Tenant is not a certifier",
  });
}

export function invalidSubunitPropagationRequest(): ApiError<ErrorCodes> {
  return new ApiError({
    detail:
      "At most one attribute ID can be provided because only the certified IPA attribute identifying the tenant's main entity can be selected for subunit propagation",
    code: "invalidSubunitPropagationRequest",
    title: "Invalid subunit propagation request",
  });
}

export function manualSubunitPropagationUpdateDisabled(): ApiError<ErrorCodes> {
  return new ApiError({
    detail:
      "Manual update of subunit propagation is disabled because propagation to subunits is forced regardless of the attribute's propagation flag",
    code: "manualSubunitPropagationUpdateDisabled",
    title: "Manual subunit propagation update disabled",
  });
}

export function attributeCannotBePropagatedToSubunits(
  attributeId: AttributeId,
  tenantId: TenantId
): ApiError<ErrorCodes> {
  return new ApiError({
    detail: `Attribute ${attributeId} cannot be propagated to the subunits of tenant ${tenantId}`,
    code: "attributeCannotBePropagatedToSubunits",
    title: "Attribute cannot be propagated to subunits",
  });
}
