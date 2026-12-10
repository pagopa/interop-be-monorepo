import {
  catalogApi,
  m2mGatewayApiV3,
  toCatalogPersonalDataRejectionProblem,
} from "pagopa-interop-api-clients";
import { catalogErrorCodes } from "pagopa-interop-commons";
import {
  emptyErrorMapper,
  serviceErrorCode,
  serviceName,
} from "pagopa-interop-models";

import { makeApiProblem } from "../model/errors.js";
import { toM2MGatewayApiRiskAnalysisForm } from "./riskAnalysisFormApiConverter.js";

const descriptionPublicFields = new Map([["description", "description"]]);
const personalDataRejectedCode = `${serviceErrorCode[serviceName.CATALOG_PROCESS]}-${catalogErrorCodes.personalDataRejected}`;

export function toM2MPersonalDataRejectionProblem(
  error: unknown,
  ctx: Parameters<typeof makeApiProblem>[2],
  operationalLogMessage: string,
  publicFields: ReadonlyMap<string, string> = descriptionPublicFields
): m2mGatewayApiV3.Problem | undefined {
  try {
    const rejection = toCatalogPersonalDataRejectionProblem(
      error,
      publicFields,
      personalDataRejectedCode
    );
    if (rejection === undefined) {
      return undefined;
    }
    const problem = makeApiProblem(rejection.error, emptyErrorMapper, ctx);
    const errors = rejection.errors?.map(({ code, detail }) => ({
      code,
      detail,
    }));
    const projectedProblem = m2mGatewayApiV3.Problem.parse(
      errors ? { ...problem, errors } : problem
    );
    ctx.logger.warn(operationalLogMessage);
    return projectedProblem;
  } catch {
    return m2mGatewayApiV3.Problem.parse(
      makeApiProblem(
        new Error("Invalid Catalog personal data rejection"),
        emptyErrorMapper,
        ctx,
        operationalLogMessage
      )
    );
  }
}

export function toGetEServicesQueryParams(
  params: m2mGatewayApiV3.GetEServicesQueryParams
): catalogApi.GetEServicesQueryParams {
  return {
    producersIds: params.producerIds,
    templatesIds: params.templateIds,
    name: params.name,
    technology: params.technology,
    eservicesIds: [],
    consumersIds: [],
    attributesIds: [],
    states: [],
    agreementStates: [],
    mode: params.mode,
    isSignalHubEnabled: params.isSignalHubEnabled,
    isConsumerDelegable: params.isConsumerDelegable,
    isClientAccessDelegable: params.isClientAccessDelegable,
    delegated: undefined,
    offset: params.offset,
    limit: params.limit,
  };
}

export function toM2MGatewayApiEService(
  eservice: catalogApi.EService
): m2mGatewayApiV3.EService {
  return {
    id: eservice.id,
    producerId: eservice.producerId,
    name: eservice.name,
    description: eservice.description,
    technology: eservice.technology,
    mode: eservice.mode,
    isSignalHubEnabled: eservice.isSignalHubEnabled,
    isConsumerDelegable: eservice.isConsumerDelegable,
    isClientAccessDelegable: eservice.isClientAccessDelegable,
    templateId: eservice.templateId,
    personalData: eservice.personalData,
    archivingReason: eservice.archivingReason,
    asyncExchange: eservice.asyncExchange,
    delegatedArchivingRequest: eservice.delegatedArchivingRequest,
  };
}

export function toM2MGatewayApiEServiceDescriptor(
  descriptor: catalogApi.EServiceDescriptor
): m2mGatewayApiV3.EServiceDescriptor {
  return {
    id: descriptor.id,
    version: descriptor.version,
    description: descriptor.description,
    audience: descriptor.audience,
    voucherLifespan: descriptor.voucherLifespan,
    dailyCallsPerConsumer: descriptor.dailyCallsPerConsumer,
    dailyCallsTotal: descriptor.dailyCallsTotal,
    state: descriptor.state,
    agreementApprovalPolicy: descriptor.agreementApprovalPolicy,
    serverUrls: descriptor.serverUrls,
    publishedAt: descriptor.publishedAt,
    suspendedAt: descriptor.suspendedAt,
    deprecatedAt: descriptor.deprecatedAt,
    archivedAt: descriptor.archivedAt,
    templateVersionId: descriptor.templateVersionRef?.id,
    archivingSchedule: descriptor.archivingSchedule
      ? {
          archivableOn: descriptor.archivingSchedule.archivableOn,
          startedAt: descriptor.archivingSchedule.startedAt,
          scope: descriptor.archivingSchedule.scope,
          gracePeriodDays: descriptor.archivingSchedule.gracePeriodDays,
        }
      : undefined,
    asyncExchangeProperties: descriptor.asyncExchangeProperties,
    delegatedArchivingRequest: descriptor.delegatedArchivingRequest,
  };
}

export function toCatalogApiEServiceDescriptorSeed(
  descriptor: m2mGatewayApiV3.EServiceDescriptorSeed
): catalogApi.EServiceDescriptorSeed {
  return {
    description: descriptor.description,
    audience: descriptor.audience,
    voucherLifespan: descriptor.voucherLifespan,
    dailyCallsPerConsumer: descriptor.dailyCallsPerConsumer,
    dailyCallsTotal: descriptor.dailyCallsTotal,
    agreementApprovalPolicy: descriptor.agreementApprovalPolicy,
    attributes: {
      declared: [],
      verified: [],
      certified: [],
    },
    docs: [],
    asyncExchangeProperties: descriptor.asyncExchangeProperties,
  };
}

export function toCatalogApiPatchUpdateEServiceDescriptorSeed(
  descriptor: m2mGatewayApiV3.EServiceDescriptorDraftUpdateSeed
): catalogApi.PatchUpdateEServiceDescriptorSeed {
  return {
    description: descriptor.description,
    audience: descriptor.audience,
    voucherLifespan: descriptor.voucherLifespan,
    dailyCallsPerConsumer: descriptor.dailyCallsPerConsumer,
    dailyCallsTotal: descriptor.dailyCallsTotal,
    agreementApprovalPolicy: descriptor.agreementApprovalPolicy,
    attributes: undefined, // Attributes are updated with dedicated API calls
    asyncExchangeProperties: descriptor.asyncExchangeProperties,
  };
}

export function toM2MGatewayApiEServiceRiskAnalysis(
  riskAnalysis: catalogApi.EServiceRiskAnalysis
): m2mGatewayApiV3.EServiceRiskAnalysis {
  return {
    id: riskAnalysis.id,
    name: riskAnalysis.name,
    createdAt: riskAnalysis.createdAt,
    riskAnalysisForm: toM2MGatewayApiRiskAnalysisForm(
      riskAnalysis.riskAnalysisForm
    ),
  };
}

export function toM2MGatewayApiDocument(
  document: catalogApi.EServiceDoc
): m2mGatewayApiV3.Document {
  return {
    id: document.id,
    name: document.name,
    prettyName: document.prettyName,
    createdAt: document.uploadDate,
    contentType: document.contentType,
  };
}
