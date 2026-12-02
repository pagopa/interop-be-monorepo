import { isAxiosError } from "axios";
import { catalogApi, m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import { emptyErrorMapper } from "pagopa-interop-models";
import { z } from "zod";

import { makeApiProblem } from "../model/errors.js";
import { toM2MGatewayApiRiskAnalysisForm } from "./riskAnalysisFormApiConverter.js";

/** Validate the Catalog rejection before projecting the public legacy shape. */
const personalDataRejectionProblem = z.object({
  type: z.literal("about:blank"),
  status: z.literal(400),
  title: z.literal("Personal data rejected"),
  detail: z.literal("The description contains personal data"),
  correlationId: z.string().optional(),
  errors: z
    .array(
      z
        .object({
          code: z.literal("001-0079"),
          detail: z.literal("The description contains personal data"),
          fieldId: z.literal("description").optional(),
          detectedCategories: z.array(z.string().min(1)).nonempty().optional(),
        })
        .refine(
          (item) =>
            (item.fieldId === undefined) ===
            (item.detectedCategories === undefined)
        )
    )
    .length(1),
});

export function toM2MPersonalDataRejectionProblem(
  error: unknown,
  ctx: Parameters<typeof makeApiProblem>[2]
): m2mGatewayApiV3.Problem | undefined {
  try {
    if (!isAxiosError(error)) {
      return undefined;
    }
    const response = error.response;
    const data: unknown = response?.data;
    if (typeof data !== "object" || data === null || !("errors" in data)) {
      return undefined;
    }
    const errors = data.errors;
    if (
      !Array.isArray(errors) ||
      !errors.some(
        (item: unknown) =>
          typeof item === "object" &&
          item !== null &&
          "code" in item &&
          item.code === "001-0079"
      )
    ) {
      return undefined;
    }
    const parsed = personalDataRejectionProblem.safeParse(data);
    if (response?.status !== 400 || !parsed.success) {
      throw new Error("Invalid Catalog personal data rejection");
    }
    const problem = parsed.data;
    return m2mGatewayApiV3.Problem.parse({
      type: problem.type,
      status: problem.status,
      title: problem.title,
      detail: problem.detail,
      correlationId: problem.correlationId,
      errors: problem.errors.map(({ code, detail }) => ({ code, detail })),
    });
  } catch {
    // Never pass an unreadable or malformed candidate to the raw-error builder.
    return m2mGatewayApiV3.Problem.parse(
      makeApiProblem(
        new Error("Invalid Catalog personal data rejection"),
        emptyErrorMapper,
        ctx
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
