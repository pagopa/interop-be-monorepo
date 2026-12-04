/* eslint-disable sonarjs/no-identical-functions */
import { constants } from "http2";
import { ApiError, CommonErrorCodes } from "pagopa-interop-models";
import { match } from "ts-pattern";

import { ErrorCodes as BFFErrorCodes } from "../model/errors.js";

type ErrorCodes = BFFErrorCodes | CommonErrorCodes;

const {
  HTTP_STATUS_INTERNAL_SERVER_ERROR,
  HTTP_STATUS_NOT_FOUND,
  HTTP_STATUS_NOT_IMPLEMENTED,
  HTTP_STATUS_FORBIDDEN,
  HTTP_STATUS_BAD_REQUEST,
  HTTP_STATUS_CONFLICT,
  HTTP_STATUS_SERVICE_UNAVAILABLE,
  HTTP_STATUS_TOO_MANY_REQUESTS,
  HTTP_STATUS_UNAUTHORIZED,
} = constants;

export const bffGetCatalogErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "eserviceRiskNotFound",
      "eserviceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("invalidEserviceRequester", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const reversePurposeUpdateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getPurposesErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "tenantNotFound",
      "eServiceNotFound",
      "agreementNotFound",
      "eserviceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getRiskAnalysisAssignmentsErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "tenantNotFound",
      "eServiceNotFound",
      "agreementNotFound",
      "eserviceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getPurposeErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "tenantNotFound",
      "eServiceNotFound",
      "agreementNotFound",
      "eserviceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getSelfcareErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("selfcareEntityNotFilled", () => HTTP_STATUS_INTERNAL_SERVER_ERROR)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getSelfcareUserErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("selfcareEntityNotFilled", () => HTTP_STATUS_INTERNAL_SERVER_ERROR)
    .with("userNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getSessionTokenErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("tokenVerificationFailed", () => HTTP_STATUS_UNAUTHORIZED)
    .with(
      "tenantBySelfcareIdNotFound",
      "tenantLoginNotAllowed",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("tooManyRequestsError", () => HTTP_STATUS_TOO_MANY_REQUESTS)
    .with(
      "missingUserRolesInIdentityToken",
      () => HTTP_STATUS_INTERNAL_SERVER_ERROR
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getAgreementsErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "agreementDescriptorNotFound",
      () => HTTP_STATUS_INTERNAL_SERVER_ERROR
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getAgreementByIdErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "agreementDescriptorNotFound",
      () => HTTP_STATUS_INTERNAL_SERVER_ERROR
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getAgreementContractErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("contractException", () => HTTP_STATUS_SERVICE_UNAVAILABLE)
    .with("contractNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getAgreementSignedContractErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("contractException", () => HTTP_STATUS_SERVICE_UNAVAILABLE)
    .with("contractNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const approveAgreementErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("agreementDescriptorNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const unsuspendAgreementErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("agreementDescriptorNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getClientUsersErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("userNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getClientErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("clientNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getPrivacyNoticeErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("privacyNoticeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("privacyNoticeNotFoundInConfiguration", () => HTTP_STATUS_NOT_FOUND)
    .with("dynamoReadingError", () => HTTP_STATUS_INTERNAL_SERVER_ERROR)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerKeychainByIdErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerKeychainUsersErrorMapper = (
  error: ApiError<ErrorCodes>
  // eslint-disable-next-line sonarjs/no-identical-functions
): number =>
  match(error.code)
    .with("userNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const toolsErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("tenantNotAllowed", () => HTTP_STATUS_FORBIDDEN)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createEServiceDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eserviceDescriptorNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "invalidContentTypeDetected",
      "invalidEserviceInterfaceFileDetected",
      "interfaceExtractingSoapFieldValueError",
      "interfaceExtractingInfoError",
      "soapFileParsingError",
      "invalidServerUrl",
      "openapiVersionNotRecognized",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createEServiceTemplateDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eserviceTemplateVersionNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "invalidContentTypeDetected",
      "invalidEserviceInterfaceFileDetected",
      "interfaceExtractingSoapFieldValueError",
      "interfaceExtractingInfoError",
      "soapFileParsingError",
      "invalidServerUrl",
      "openapiVersionNotRecognized",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const importEServiceErrorMapper = (
  error: ApiError<ErrorCodes>
): number => {
  // since verifyAndCreateEServiceDocument is shared, they throw the same errors
  const baseMapperResult = createEServiceDocumentErrorMapper(error);

  if (baseMapperResult === HTTP_STATUS_INTERNAL_SERVER_ERROR) {
    return match(error.code)
      .with(
        "notValidDescriptor",
        "invalidZipStructure",
        () => HTTP_STATUS_BAD_REQUEST
      )
      .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);
  }

  return baseMapperResult;
};

export const exportEServiceDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eserviceDescriptorNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .with("invalidEserviceRequester", () => HTTP_STATUS_FORBIDDEN)
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

const delegationNotFoundErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("delegationNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getDelegationByIdErrorMapper = delegationNotFoundErrorMapper;
export const getDelegationsErrorMapper = delegationNotFoundErrorMapper;

export const bffGetEServiceTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eserviceTemplateVersionNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const bffGetCatalogEServiceTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "catalogEServiceTemplatePublishedVersionNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const addEServiceInterfaceByTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eserviceTemplateIsNotPublished",
      "eserviceIsNotDraft",
      "interfaceExtractingInfoError",
      "eserviceTemplateNotFound",
      "invalidEserviceInterfaceFileDetected",
      "eserviceTemplateInterfaceNotFound",
      "invalidContentTypeDetected",
      "eserviceTemplateInterfaceDataNotValid",
      "invalidEserviceInterfaceData",
      "invalidServerUrl",
      "soapFileParsingError",
      "interfaceExtractingSoapFieldValueError",
      "invalidInterfaceFile",
      "openapiVersionNotRecognized",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("invalidEserviceRequester", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "eServiceNotFound",
      "eserviceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eserviceTemplateVersionNotFound",
      () => HTTP_STATUS_INTERNAL_SERVER_ERROR
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getEServiceTemplateInstancesErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eserviceTemplateNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getPurposeTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("tenantNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getPurposeTemplateLinkableResourcesErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eserviceDescriptorNotFound",
      "eserviceTemplateNotFound",
      "eserviceTemplateVersionNotFound",
      "tenantNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const addPurposeTemplateAnnotationDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("invalidContentTypeDetected", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerDashboardArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerEServiceMonitoringArchivingAgreementsErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerDashboardSaturationErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerEServiceMonitoringArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerDashboardConsumerErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerEServiceMonitoringErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);
