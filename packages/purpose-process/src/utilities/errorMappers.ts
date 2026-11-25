/* eslint-disable sonarjs/no-identical-functions */
import { constants } from "http2";
import { ApiError, CommonErrorCodes } from "pagopa-interop-models";
import { match } from "ts-pattern";

import { ErrorCodes as LocalErrorCodes } from "../model/domain/errors.js";

type ErrorCodes = LocalErrorCodes | CommonErrorCodes;

const {
  HTTP_STATUS_INTERNAL_SERVER_ERROR,
  HTTP_STATUS_NOT_FOUND,
  HTTP_STATUS_NOT_IMPLEMENTED,
  HTTP_STATUS_FORBIDDEN,
  HTTP_STATUS_CONFLICT,
  HTTP_STATUS_BAD_REQUEST,
} = constants;

export const getPurposeErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("tenantNotAllowed", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getPurposesErrorMapper = (): number =>
  HTTP_STATUS_INTERNAL_SERVER_ERROR;

export const getRiskAnalysisDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "purposeVersionNotFound",
      "purposeVersionDocumentNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("tenantNotAllowed", () => HTTP_STATUS_FORBIDDEN)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const deletePurposeVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "purposeVersionNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("purposeVersionCannotBeDeleted", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const rejectPurposeVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "purposeVersionNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "tenantIsNotTheProducer",
      "tenantIsNotTheDelegatedProducer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("notValidVersionState", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updatePurposeErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "eServiceModeNotAllowed",
      "invalidFreeOfChargeReason",
      "missingFreeOfChargeReason",
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      "purposeNotInDraftState",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "duplicatedPurposeTitle",
      "purposeFromTemplateCannotBeModified",
      "riskAnalysisFormCannotBeUpdated",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

/** @alias */
export const updateReversePurposeErrorMapper = updatePurposeErrorMapper;

export const patchUpdatePurposeErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotInDraftState", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => updatePurposeErrorMapper(error));

/** @alias */
export const patchUpdateReversePurposeErrorMapper =
  patchUpdatePurposeErrorMapper;

export const maintenanceFixRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "eserviceNotFound",
      "tenantKindNotFound",
      "unableToDetermineTenantKind",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const maintenanceFixReviewerWorkflowErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "riskAnalysisReviewModeNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const deletePurposeErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("purposeCannotBeDeleted", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const archivePurposeVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "purposeVersionNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("notValidVersionState", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const suspendPurposeVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "purposeVersionNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "tenantNotAllowed",
      "tenantIsNotTheDelegatedProducer",
      "tenantIsNotTheDelegate",

      () => HTTP_STATUS_FORBIDDEN
    )
    .with("notValidVersionState", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createPurposeVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("unchangedDailyCalls", () => HTTP_STATUS_BAD_REQUEST)
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("purposeVersionStateConflict", () => HTTP_STATUS_CONFLICT)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createPurposeErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "invalidFreeOfChargeReason",
      "missingFreeOfChargeReason",
      "agreementNotFound",
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("eserviceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("duplicatedPurposeTitle", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createReversePurposeErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "eserviceNotFound",
      "eServiceModeNotAllowed",
      "eserviceRiskAnalysisNotFound",
      "invalidFreeOfChargeReason",
      "missingFreeOfChargeReason",
      "agreementNotFound",
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("duplicatedPurposeTitle", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const createPurposeFromTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("purposeTemplateNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "tenantNotFound",
      "tenantKindNotFound",
      "agreementNotFound",
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      "invalidPurposeTenantKind",
      "riskAnalysisMissingExpectedFieldError",
      "riskAnalysisContainsNotEditableAnswers",
      "riskAnalysisAnswerNotInSuggestValues",
      "riskAnalysisVersionMismatch",
      "eServiceModeNotAllowed",
      "invalidPersonalData",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("duplicatedPurposeTitle", () => HTTP_STATUS_CONFLICT)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const clonePurposeErrorMapper = (error: ApiError<ErrorCodes>): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "duplicatedPurposeTitle",
      "purposeCannotBeCloned",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const retrieveRiskAnalysisConfigurationByVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "eserviceNotFound",
      "riskAnalysisConfigVersionNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const retrieveLatestRiskAnalysisConfigurationErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "tenantNotFound",
      "tenantKindNotFound",
      "riskAnalysisConfigLatestVersionNotFound",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const activatePurposeVersionErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "missingRiskAnalysis",
      "agreementNotFound",
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      "reviewerWorkflowNotInSignedState",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheProducer",
      "tenantNotAllowed",
      "tenantIsNotTheDelegatedConsumer",
      "tenantIsNotTheDelegate",

      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "purposeNotFound",
      "purposeVersionNotFound",
      "purposeTemplateNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const generateRiskAnalysisDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const generateRiskAnalysisSignedDocumentErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const updatePurposeByTemplateErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "riskAnalysisValidationFailed",
      "riskAnalysisTenantKindMismatch",
      "tenantKindNotFound",
      "riskAnalysisVersionMismatch",
      "riskAnalysisMissingExpectedFieldError",
      "riskAnalysisContainsNotEditableAnswers",
      "riskAnalysisAnswerNotInSuggestValues",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "purposeTemplateNotFound",
      "purposeNotFound",
      "eserviceNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with(
      "purposeDraftVersionNotFound",
      "duplicatedPurposeTitle",
      () => HTTP_STATUS_CONFLICT
    )
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getRemainingDailyCallsErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", "eserviceNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("agreementNotFound", () => HTTP_STATUS_BAD_REQUEST)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const getProducerDashboardSaturationErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

/** @alias */
export const getProducerDashboardConsumersErrorMapper =
  getProducerDashboardSaturationErrorMapper;

export const getProducerEServiceMonitoringPurposesErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("eserviceNotFound", "descriptorNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "tenantIsNotTheProducer",
      "tenantIsNotTheDelegatedProducer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

/** @alias */
export const getProducerEServiceMonitoringSaturationErrorMapper =
  getProducerEServiceMonitoringPurposesErrorMapper;

/** @alias */
export const getProducerEServiceMonitoringConsumerPurposesErrorMapper =
  getProducerEServiceMonitoringPurposesErrorMapper;

export const assignRiskAnalysisReviewerErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("tenantIsNotTheConsumer", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "reviewerWorkflowConflict",
      "purposeNotInDraftState",
      () => HTTP_STATUS_CONFLICT
    )
    .with(
      "userNotFoundOrWithoutReviewerPrivileges",
      "duplicatedReviewersInSeed",
      "purposeFromTemplateCannotBeModified",
      "reviewerWorkflowNotAllowedForDelegatedPurpose",
      "reviewerWorkflowNotAllowedForReceiveMode",
      "missingReviewers",
      "reviewersNotAllowedForReviewMode",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const submitRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with(
      "purposeNotFound",
      "reviewerWorkflowNotFound",
      () => HTTP_STATUS_NOT_FOUND
    )
    .with("tenantIsNotTheConsumer", () => HTTP_STATUS_FORBIDDEN)
    .with(
      "reviewerWorkflowNotSubmittable",
      "submitNotAllowedForReviewMode",
      () => HTTP_STATUS_CONFLICT
    )
    .with(
      "riskAnalysisValidationFailed",
      "missingRiskAnalysis",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const signRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("reviewerWorkflowNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "riskAnalysisValidationFailed",
      "missingRiskAnalysis",
      () => HTTP_STATUS_BAD_REQUEST
    )
    .with(
      "requesterIsNotDesignatedReviewer",
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "reviewerWorkflowNotInSignableState",
      "purposeMetadataVersionMismatch",
      "riskAnalysisAlreadyApproved",
      "riskAnalysisAlreadyRejected",
      () => HTTP_STATUS_CONFLICT
    )
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const rejectRiskAnalysisErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("reviewerWorkflowNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "requesterIsNotDesignatedReviewer",
      "tenantIsNotTheConsumer",
      "tenantIsNotTheDelegatedConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "reviewerWorkflowNotInSubmittedState",
      "riskAnalysisAlreadyApproved",
      "riskAnalysisAlreadyRejected",
      () => HTTP_STATUS_CONFLICT
    )
    .with("rejectNotAllowedInCurrentMode", () => HTTP_STATUS_CONFLICT)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

export const editRiskAnalysisFormErrorMapper = (
  error: ApiError<ErrorCodes>
): number =>
  match(error.code)
    .with("purposeNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with("reviewerWorkflowNotFound", () => HTTP_STATUS_NOT_FOUND)
    .with(
      "requesterIsNotDesignatedReviewer",
      "tenantIsNotTheConsumer",
      () => HTTP_STATUS_FORBIDDEN
    )
    .with(
      "editNotAllowedForReviewMode",
      "reviewerWorkflowNotEditable",
      "riskAnalysisAlreadyApproved",
      "riskAnalysisAlreadyRejected",
      () => HTTP_STATUS_CONFLICT
    )
    .with("riskAnalysisValidationFailed", () => HTTP_STATUS_BAD_REQUEST)
    .with("featureFlagNotEnabled", () => HTTP_STATUS_NOT_IMPLEMENTED)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);
