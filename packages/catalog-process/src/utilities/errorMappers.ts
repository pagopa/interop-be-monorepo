/* eslint-disable sonarjs/no-identical-functions */
import { constants } from "http2";
import { ApiError, CommonErrorCodes } from "pagopa-interop-models";
import { match } from "ts-pattern";

import { ErrorCodes as LocalErrorCodes } from "../model/domain/errors.js";

type ErrorCodes = LocalErrorCodes | CommonErrorCodes;

const {
  HTTP_STATUS_INTERNAL_SERVER_ERROR,
  HTTP_STATUS_BAD_REQUEST,
  HTTP_STATUS_FORBIDDEN,
  HTTP_STATUS_NOT_FOUND,
  HTTP_STATUS_CONFLICT,
  HTTP_STATUS_NOT_IMPLEMENTED,
} = constants;

export const getEServiceErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createEServiceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("originNotCompliant", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "invalidDelegationFlags",
      "asyncExchangeNotAllowedForReceiveMode",
      "inconsistentDailyCalls",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "eServiceNameDuplicateForProducer",
      "eserviceTemplateNameConflict",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createEServiceInstanceFromTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceTemplateNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "notValidDescriptor",
      "inconsistentDailyCalls",
      "eServiceTemplateWithoutPublishedVersion",
      "templateMissingRequiredRiskAnalysis",
      "eServiceTemplateWithoutPersonalDataFlag",
      "templateVersionMissingAsyncExchangeProperties",
      "invalidDelegationFlags",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "interfaceAlreadyExists",
      "documentPrettyNameDuplicate",
      "eServiceNameDuplicateForProducer",
      () => HTTP_STATUS_CONFLICT
    )
    .with("originNotCompliant", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "tenantNotFound",
      "tenantKindNotFound",
      () => HTTP_STATUS_INTERNAL_SERVER_ERROR
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "eServiceNameDuplicateForProducer",
      "eserviceTemplateNameConflict",
      () => HTTP_STATUS_CONFLICT
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "eserviceNotInDraftState",
      "invalidDelegationFlags",
      "templateInstanceNotAllowed",
      "asyncExchangeNotAllowedForReceiveMode",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

/** @alias */
export const patchUpdateEServiceErrorMapper = updateEServiceErrorMapper;

export const updateEServiceTemplateInstanceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("eServiceNameDuplicateForProducer", () => HTTP_STATUS_CONFLICT)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "eserviceNotInDraftState",
      "invalidDelegationFlags",
      "eServiceNotAnInstance",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const deleteEServiceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("eserviceNotInDraftState", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const documentCreateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "notValidDescriptor",
      "documentPrettyNameDuplicate",
      "interfaceAlreadyExists",
      "asyncExchangeCallbackInterfaceAlreadyExists",
      "checksumDuplicate",
      () => HTTP_STATUS_CONFLICT
    )
    .with(
      "eServiceAsyncExchangeNotEnabled",
      "asyncExchangeBulkNotAllowedForSoap",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const documentGetErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "eServiceDocumentNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const documentListErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const documentDeleteErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "eServiceDocumentNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const documentUpdateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "eServiceDocumentNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "notValidDescriptor",
      "interfaceDocumentNotUpdatable",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("documentPrettyNameDuplicate", () => HTTP_STATUS_CONFLICT)
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "draftDescriptorAlreadyExists",
      "attributeNotFound",
      "inconsistentDailyCalls",
      "attributeDuplicatedInGroup",
      "attributeDailyCallsNotAllowed",
      "attributeDiscreteConfigNotAllowed",
      "templateInstanceNotAllowed",
      "asyncExchangeBulkNotAllowedForSoap",
      "eserviceInArchivingOrArchivedState",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const deleteDraftDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateDraftDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "attributeNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "notValidDescriptor",
      "inconsistentDailyCalls",
      "templateInstanceNotAllowed",
      "attributeDuplicatedInGroup",
      "attributeDailyCallsNotAllowed",
      "asyncExchangeBulkNotAllowedForSoap",
      "attributeDiscreteConfigNotAllowed",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateDraftDescriptorTemplateInstanceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "notValidDescriptor",
      "inconsistentDailyCalls",
      "attributeNotFound",
      "eServiceNotAnInstance",
      "attributeDiscreteConfigNotAllowed",
      "templateInstanceAttributesCannotBeChanged",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "notValidDescriptor",
      "inconsistentDailyCalls",
      "attributeDailyCallsNotAllowed",
      "templateInstanceNotAllowed",
      "attributeDiscreteConfigNotAllowed",
      "certifiedDiscreteAttributeConfigCannotBeChanged",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateAgreementApprovalPolicyErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const publishDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eServiceDescriptorWithoutInterface",
      "eServiceRiskAnalysisIsRequired",
      "riskAnalysisNotValid",
      "riskAnalysisTenantKindMismatch",
      "notValidDescriptor",
      "audienceCannotBeEmpty",
      "missingPersonalDataFlag",
      "missingAsyncExchangeProperties",
      "missingAsyncExchangeCallbackInterface",
      "asyncExchangeBulkNotAllowedForSoap",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const suspendDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const activateDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("notValidDescriptor", () => HTTP_STATUS_CONFLICT)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const cloneEServiceByDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eServiceNameDuplicateForProducer",
      "eserviceTemplateNameConflict",
      () => HTTP_STATUS_CONFLICT
    )
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const archiveDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("descriptorAlreadyArchived", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "eserviceNotInDraftState",
      "eserviceNotInReceiveMode",
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("riskAnalysisDuplicated", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceRiskAnalysisNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eserviceNotInDraftState",
      "eserviceNotInReceiveMode",
      "riskAnalysisValidationFailed",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("riskAnalysisDuplicated", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const deleteRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceRiskAnalysisNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eserviceNotInDraftState",
      "eserviceNotInReceiveMode",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const maintenanceFixRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceRiskAnalysisNotFound",
      "tenantKindNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceDescriptionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "templateInstanceNotAllowed",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "eserviceWithoutValidDescriptors",
      "eServiceUpdateSameDescriptionConflict",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceFlagsErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("eserviceWithoutValidDescriptors", () => HTTP_STATUS_CONFLICT)
    .with("invalidDelegationFlags", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceNameErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "templateInstanceNotAllowed",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "eserviceWithoutValidDescriptors",
      "eServiceNameDuplicateForProducer",
      "eserviceTemplateNameConflict",
      "eServiceUpdateSameNameConflict",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceSignalhubFlagErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("eserviceWithoutValidDescriptors", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateDescriptorAttributesErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "attributeNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "inconsistentAttributesSeedGroupsCount",
      "descriptorAttributeGroupSupersetMissingInAttributesSeed",
      "attributeDuplicatedInGroup",
      "notValidDescriptor",
      "attributeDailyCallsNotAllowed",
      "attributeDiscreteConfigNotAllowed",
      "certifiedDiscreteAttributeConfigCannotBeChanged",
      "templateInstanceNotAllowed",
      "inconsistentDailyCalls",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("unchangedAttributes", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateDescriptorCertifiedAttributeErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "attributeNotFound",
      "certifiedAttributeGroupNotFoundInSeed",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "notValidDescriptor",
      "templateInstanceNotAllowed",
      "inconsistentDailyCalls",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("unchangedAttributes", () => HTTP_STATUS_CONFLICT)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const approveDelegatedEServiceDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "missingPersonalDataFlag",
      "missingAsyncExchangeProperties",
      "missingAsyncExchangeCallbackInterface",
      "asyncExchangeBulkNotAllowedForSoap",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const rejectDelegatedEServiceDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("personalDataRejected", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const upgradeEServiceInstanceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eServiceNotAnInstance",
      "eServiceAlreadyUpgraded",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("eServiceTemplateNotFound", () => HTTP_STATUS_INTERNAL_SERVER_ERROR)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstanceNameErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstanceDescriptionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstancePersonalDataErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstanceDescriptorVoucherLifespanErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstanceDescriptorAttributesErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "attributeNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "inconsistentAttributesSeedGroupsCount",
      "descriptorAttributeGroupSupersetMissingInAttributesSeed",
      "attributeDuplicatedInGroup",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createTemplateInstanceDescriptorDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const deleteTemplateInstanceDescriptorDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstanceDescriptorDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "eServiceDocumentNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const addEServiceTemplateInstanceInterfaceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eserviceTemplateInterfaceDataNotValid",
      "invalidContentTypeDetected",
      "documentPrettyNameDuplicate",
      "notValidDescriptor",
      "openapiVersionNotRecognized",
      "invalidEserviceInterfaceData",
      "invalidServerUrl",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "eServiceNotAnInstance",
      "eServiceTemplateWithoutPublishedVersion",
      "invalidEserviceInterfaceFileDetected",
      "interfaceAlreadyExists",
      "eserviceTemplateInterfaceTechnologyMismatch",
      () => HTTP_STATUS_CONFLICT
    )
    .with(
      "eserviceTemplateInterfaceNotFound",
      "interfaceExtractingInfoError",
      "operationForbidden",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "eServiceTemplateNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createTemplateInstanceDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("eserviceWithoutValidDescriptors", () => HTTP_STATUS_CONFLICT)
    .with(
      "draftDescriptorAlreadyExists",
      "inconsistentDailyCalls",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateTemplateInstanceDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "eServiceNotAnInstance",
      "operationForbidden",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "notValidDescriptor",
      "inconsistentDailyCalls",
      "attributeDailyCallsNotAllowed",
      "attributeDiscreteConfigNotAllowed",
      "templateInstanceAttributesCannotBeChanged",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServicePersonalDataFlagErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("templateInstanceNotAllowed", () => HTTP_STATUS_BAD_REQUEST)
    .with(
      "eserviceWithoutValidDescriptors",
      "eservicePersonalDataFlagCanOnlyBeSetOnce",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceInstanceLabelErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceTemplateNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "operationForbidden",
      "eServiceNotAnInstance",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "eserviceWithoutValidDescriptors",
      "eServiceNameDuplicateForProducer",
      () => HTTP_STATUS_CONFLICT
    )
    .with("personalDataRejected", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEserviceDescriptorArchivingStatusErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eserviceDescriptorWithActiveOrPendingDelegation",
      () => HTTP_STATUS_CONFLICT
    )
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "operationForbidden",
      "descriptorArchivingNotCancelableByScope",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .with("eserviceWithoutValidDescriptors", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updateEServiceArchivingStatusErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eserviceArchivingWithActiveOrPendingDelegation",
      () => HTTP_STATUS_CONFLICT
    )
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "eserviceWithoutValidDescriptors",
      "notValidEServiceState",
      "gracePeriodDaysLowerThanDescriptor",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const cancelEServiceArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("eserviceNotInArchiving", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const maintenanceResetEServicePersonalDataFlagErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("eserviceInDraftState", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const archiveEServiceErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("eserviceWithoutValidDescriptors", () => HTTP_STATUS_BAD_REQUEST)
    .with("eServiceAlreadyArchived", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const unarchiveDescriptorErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "notValidDescriptor",
      "eserviceWithoutValidDescriptors",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerEServiceMonitoringArchivingAgreementsErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("notValidDescriptor", () => HTTP_STATUS_BAD_REQUEST)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const submitDelegatedArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "noDelegationForArchivingRequest",
      "notValidEServiceState", // EService only
      "notValidDescriptor", // Descriptor only
      "eserviceWithoutValidDescriptors",
      "gracePeriodDaysLowerThanDescriptor",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "delegatedArchivingRequestAlreadyInProgress",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);
export const approveDelegatedEServiceArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound", // Descriptor only
      "noActiveDelegationFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "operationForbidden",
      "delegatedArchiveRequestForIncorrectDelegateProducer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "noDelegatedArchivingRequestFound",
      "notValidEServiceState", // EService only
      "notValidDescriptor", // Descriptor only
      "eserviceWithoutValidDescriptors",
      "gracePeriodDaysLowerThanDescriptor",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("delegatedArchivingRequestNotActive", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const rejectDelegatedEServiceArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound", // Descriptor only
      "noActiveDelegationFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "operationForbidden",
      "delegatedArchiveRequestForIncorrectDelegateProducer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "noDelegatedArchivingRequestFound",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("delegatedArchivingRequestNotActive", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const rejectDelegatedDescriptorArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "noActiveDelegationFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "operationForbidden",
      "delegatedArchiveRequestForIncorrectDelegateProducer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "noDelegatedArchivingRequestFound",
      "personalDataRejected",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("delegatedArchivingRequestNotActive", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const internalDeleteDelegatedArchivingRequestErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const approveDelegatedDescriptorArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "noActiveDelegationFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "operationForbidden",
      "delegatedArchiveRequestForIncorrectDelegateProducer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "noDelegatedArchivingRequestFound",
      "notValidDescriptor",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("delegatedArchivingRequestNotActive", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const cancelDelegatedEServiceArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      "noActiveDelegationFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "noDelegationForArchivingRequest",
      "noDelegatedArchivingRequestFound",
      "delegatedArchivingRequestNotActive",
      "delegatedArchiveRequestForIncorrectDelegateProducer",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const internalRestoreDraftDescriptorAfterDelegationRevokeErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eServiceNotFound",
      "eServiceDescriptorNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerEServiceMonitoringAgreementsErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerEServiceMonitoringArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eServiceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("operationForbidden", () => HTTP_STATUS_FORBIDDEN)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerDashboardConsumerErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerDashboardArchivingErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);
