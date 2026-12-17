import { isAxiosError } from "axios";
import { catalogApi, piiValidatorApi } from "pagopa-interop-api-clients";
import { catalogErrorCodes } from "pagopa-interop-commons";
import {
  emptyErrorMapper,
  genericError,
  serviceErrorCode,
  serviceName,
} from "pagopa-interop-models";
import { z } from "zod";

import {
  applyPlaceholderToError,
  placeholderMapperGenerator,
} from "../model/applyError.js";
import { makeApiProblem } from "../model/errors.js";
import { UserFacingProblem } from "../model/types.js";

const personalDataRejectedCode = `${serviceErrorCode[serviceName.CATALOG_PROCESS]}-${catalogErrorCodes.personalDataRejected}`;

// Category and field labels live here; endpoint message templates are in the CSV.
const categoryLabels = {
  it: {
    EMAIL_ADDRESS: "un indirizzo email",
    IT_FISCAL_CODE: "un codice fiscale",
    IT_VAT_CODE: "una partita IVA",
    IT_IBAN_CODE: "un codice IBAN",
    CREDIT_CARD: "un numero di carta di credito",
    IT_PHONE_NUMBER: "un numero di telefono",
    IT_CIE: "un numero di carta d’identità elettronica",
    IT_DRIVER_LICENSE: "un numero di patente di guida",
    PERSON_NAME: "un nome di persona",
  },
  en: {
    EMAIL_ADDRESS: "an email address",
    IT_FISCAL_CODE: "a tax code",
    IT_VAT_CODE: "a VAT number",
    IT_IBAN_CODE: "an IBAN",
    CREDIT_CARD: "a credit card number",
    IT_PHONE_NUMBER: "a phone number",
    IT_CIE: "an electronic identity card number",
    IT_DRIVER_LICENSE: "a driving licence number",
    PERSON_NAME: "a person's name",
  },
} satisfies Record<"it" | "en", Record<piiValidatorApi.PiiCategory, string>>;

function formatCategories(
  categories: readonly piiValidatorApi.PiiCategory[],
  labelsByCategory: Record<piiValidatorApi.PiiCategory, string>,
  conjunction: string,
  fallback: string
): string {
  const labels = categories.map((category) => labelsByCategory[category]);
  if (labels.length === 0) {
    return fallback;
  }
  return labels.length > 1
    ? `${labels.slice(0, -1).join(", ")} ${conjunction} ${labels.at(-1)}`
    : labels[0];
}

const fieldLabels = {
  it: {
    name: "Nome dell’e-service",
    description: "Descrizione dell’e-service",
  },
  en: { name: "E-service name", description: "E-service description" },
};

const fieldCopy = {
  it: {
    conjunction: "e",
    fallback: "dati personali",
    single: (data: string, field: string) => `${data} nel campo “${field}”`,
    both: "dati personali nei campi “Nome dell’e-service” e “Descrizione dell’e-service”",
  },
  en: {
    conjunction: "and",
    fallback: "personal data",
    single: (data: string, field: string) => `${data} in the “${field}” field`,
    both: "personal data in the “E-service name” and “E-service description” fields",
  },
};

type RejectedField = "name" | "description";

// Only ordinary writes share field-aware presentation; template routes are excluded.
const fieldsByEndpoint: Record<string, readonly RejectedField[] | undefined> = {
  "POST /eservices": ["name", "description"],
  "PUT /eservices/:eServiceId": ["name", "description"],
  "PATCH /eservices/:eServiceId": ["name", "description"],
  "POST /import/eservices": ["name", "description"],
  "POST /eservices/:eServiceId/name/update": ["name"],
};

function formatFields(
  fields: ReadonlyMap<RejectedField, piiValidatorApi.PiiCategory[]>,
  locale: "it" | "en",
  acceptedFields: readonly RejectedField[] | undefined
): string {
  const { conjunction, fallback, single, both } = fieldCopy[locale];
  const labels = fieldLabels[locale];

  if (fields.size === 0) {
    return acceptedFields?.length === 1
      ? single(fallback, labels[acceptedFields[0]])
      : both;
  }
  return [...fields]
    .map(([field, categories]) =>
      single(
        formatCategories(
          categories,
          categoryLabels[locale],
          conjunction,
          fallback
        ),
        labels[field]
      )
    )
    .join("; ");
}

// Strip unrelated upstream properties instead of carrying arbitrary error data.
const rejectionItem = catalogApi.ProblemError.strip().extend({
  code: z.literal(personalDataRejectedCode),
  fieldId: z.enum(["name", "description"]),
  detectedCategories: piiValidatorApi.PiiCategory.array().nonempty(),
});
const rejectionProblem = catalogApi.Problem.strip().extend({
  type: z.literal("about:blank"),
  status: z.literal(400),
  detail: z.string(),
  errors: z.array(rejectionItem).nonempty(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export async function toPersonalDataRejectionProblem(
  error: unknown,
  ctx: Parameters<typeof makeApiProblem>[2],
  operationalLogMessage?: string
): Promise<UserFacingProblem | undefined> {
  const invalidProblem = (): UserFacingProblem =>
    makeApiProblem(
      genericError("Invalid personal data rejection response"),
      emptyErrorMapper,
      ctx,
      operationalLogMessage
    );

  // Status/base Problem mapping stays with the ordinary builder. Metadata only
  // selects presentation copy; invalid metadata must not change that mapping.
  const acceptedFields = ctx.endpoint
    ? fieldsByEndpoint[ctx.endpoint]
    : undefined;
  let problem: UserFacingProblem;
  let categories: piiValidatorApi.PiiCategory[] = [];
  const categoriesByField = new Map<
    z.infer<typeof rejectionItem>["fieldId"],
    piiValidatorApi.PiiCategory[]
  >();
  try {
    if (!isAxiosError<unknown>(error)) {
      return undefined;
    }
    const response = error.response;
    const data = response?.data;
    if (!isRecord(data) || !Array.isArray(data.errors)) {
      return undefined;
    }
    const codes = data.errors.map((item: unknown) =>
      isRecord(item) ? item.code : undefined
    );
    if (!codes.includes(personalDataRejectedCode)) {
      return undefined;
    }
    // Explicit projection avoids reading/logging unrelated upstream properties.
    // The builder, not the optional DPIA schema, validates the base envelope.
    problem = makeApiProblem(
      {
        isAxiosError: true,
        response: {
          status: response?.status,
          data: {
            type: data.type,
            status: data.status,
            title: data.title,
            detail: data.detail,
            correlationId: data.correlationId,
            errors: data.errors.map((item: unknown) =>
              isRecord(item) ? { code: item.code, detail: item.detail } : item
            ),
          },
        },
      },
      emptyErrorMapper,
      ctx,
      operationalLogMessage
    );
    try {
      const parsed = rejectionProblem.safeParse(data);
      if (response?.status === 400 && parsed.success) {
        if (
          acceptedFields &&
          parsed.data.errors.every((item) =>
            acceptedFields.includes(item.fieldId)
          )
        ) {
          // Validate the entire batch before composing any field-specific copy.
          // Map insertion order and Set order preserve first upstream occurrence.
          for (const item of parsed.data.errors) {
            categoriesByField.set(item.fieldId, [
              ...new Set([
                ...(categoriesByField.get(item.fieldId) ?? []),
                ...item.detectedCategories,
              ]),
            ]);
          }
        } else if (
          ctx.endpoint === "POST /eservices/:eServiceId/description/update" &&
          parsed.data.errors.length === 1 &&
          parsed.data.errors[0].fieldId === "description"
        ) {
          // Preserve the legacy description POST presentation contract.
          categories = [...new Set(parsed.data.errors[0].detectedCategories)];
        }
      }
    } catch {
      // A synthetic throwing metadata getter also falls back to generic copy.
    }
  } catch {
    // Non-serializable base-property access failures cannot be forwarded safely.
    return invalidProblem();
  }
  const localizedProblem = await applyPlaceholderToError(
    { ...problem, detail: undefined },
    [
      "{personalDataCategoriesIt}",
      "{personalDataCategoriesEn}",
      "{personalDataFieldsIt}",
      "{personalDataFieldsEn}",
    ],
    () =>
      placeholderMapperGenerator(
        () => categories,
        (value, message) =>
          message
            .replace("{personalDataCategoriesIt}", () =>
              formatCategories(value, categoryLabels.it, "e", "dati personali")
            )
            .replace("{personalDataCategoriesEn}", () =>
              formatCategories(value, categoryLabels.en, "and", "personal data")
            )
            .replace("{personalDataFieldsIt}", () =>
              formatFields(categoriesByField, "it", acceptedFields)
            )
            .replace("{personalDataFieldsEn}", () =>
              formatFields(categoriesByField, "en", acceptedFields)
            ),
        () => undefined
      )
  );
  // Interpolation belongs only to userMessage; preserve all technical fields.
  return { ...problem, userMessage: localizedProblem.userMessage };
}
