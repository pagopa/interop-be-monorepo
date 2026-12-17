import { AxiosError, isAxiosError } from "axios";
import { catalogApi, piiValidatorApi } from "pagopa-interop-api-clients";
import { emptyErrorMapper, genericError } from "pagopa-interop-models";
import { z } from "zod";

import {
  applyPlaceholderToError,
  placeholderMapperGenerator,
} from "../model/applyError.js";
import { makeApiProblem } from "../model/errors.js";
import { UserFacingProblem } from "../model/types.js";
import {
  PersonalDataFieldLabels,
  PersonalDataRejectionRegistry,
  personalDataRejectionRegistry,
} from "./personalDataRejectionRegistry.js";

// Category labels live here; field labels in the registry; endpoint message
// templates in the CSV.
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
  },
} satisfies Record<"it" | "en", Record<piiValidatorApi.PiiCategory, string>>;

function joinList(items: readonly string[], conjunction: string): string {
  return items.length > 1
    ? `${items.slice(0, -1).join(", ")} ${conjunction} ${items.at(-1)}`
    : items[0];
}

function formatCategories(
  categories: readonly piiValidatorApi.PiiCategory[],
  labelsByCategory: Record<piiValidatorApi.PiiCategory, string>,
  conjunction: string,
  fallback: string
): string {
  if (categories.length === 0) {
    return fallback;
  }
  return joinList(
    categories.map((category) => labelsByCategory[category]),
    conjunction
  );
}

const fieldCopy = {
  it: {
    conjunction: "e",
    fallback: "dati personali",
    single: (data: string, field: string) => `${data} nel campo “${field}”`,
    many: (data: string, fields: string) => `${data} nei campi ${fields}`,
  },
  en: {
    conjunction: "and",
    fallback: "personal data",
    single: (data: string, field: string) => `${data} in the “${field}” field`,
    many: (data: string, fields: string) => `${data} in the ${fields} fields`,
  },
};

function formatFields(
  categoriesByField: ReadonlyMap<string, piiValidatorApi.PiiCategory[]>,
  locale: "it" | "en",
  acceptedFields: PersonalDataFieldLabels | undefined
): string {
  const { conjunction, fallback, single, many } = fieldCopy[locale];
  if (!acceptedFields) {
    return fallback;
  }
  const labels = Object.values(acceptedFields).map((label) => label[locale]);
  if (labels.length === 0) {
    return fallback;
  }

  if (categoriesByField.size === 0) {
    return labels.length === 1
      ? single(fallback, labels[0])
      : many(
          fallback,
          joinList(
            labels.map((label) => `“${label}”`),
            conjunction
          )
        );
  }
  return [...categoriesByField]
    .map(([fieldId, categories]) =>
      single(
        formatCategories(
          categories,
          categoryLabels[locale],
          conjunction,
          fallback
        ),
        acceptedFields[fieldId][locale]
      )
    )
    .join("; ");
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const hasFieldId = (
  item: unknown
): item is Record<string, unknown> & { fieldId: string } =>
  isRecord(item) && typeof item.fieldId === "string";

/**
 * Returns a copy of a process error whose rejected fieldIds start with
 * "<prefix>.". An endpoint that calls several process operations (e.g. the
 * e-service import) uses it to tell apart fields with the same fieldId, such
 * as the e-service name and the risk analysis name.
 * An error with no fieldId to prefix is returned unchanged.
 */
export function prefixPersonalDataFieldIds(
  error: unknown,
  prefix: string
): unknown {
  if (!isAxiosError<unknown>(error) || !error.response) {
    return error;
  }
  const data = error.response.data;
  if (
    !isRecord(data) ||
    !Array.isArray(data.errors) ||
    !data.errors.some(hasFieldId)
  ) {
    return error;
  }
  const errors = data.errors.map((item: unknown) =>
    hasFieldId(item) ? { ...item, fieldId: `${prefix}.${item.fieldId}` } : item
  );
  const prefixed = new AxiosError(
    error.message,
    error.code,
    error.config,
    error.request,
    { ...error.response, data: { ...data, errors } }
  );
  // Keep the stack of the failed request, which is what the logs show.
  prefixed.stack = error.stack;
  return prefixed;
}

// Returns the registry key that accepts a fieldId: the fieldId itself, or a
// key ending in ".*" whose prefix it starts with (e.g. one key for all the
// risk analysis answers, so they are reported under a single label).
function findRegistryField(
  acceptedFields: PersonalDataFieldLabels,
  fieldId: string
): string | undefined {
  if (Object.hasOwn(acceptedFields, fieldId)) {
    return fieldId;
  }
  return Object.keys(acceptedFields).find(
    (key) => key.endsWith(".*") && fieldId.startsWith(key.slice(0, -1))
  );
}

type PersonalDataRejectionConverter = (
  error: unknown,
  ctx: Parameters<typeof makeApiProblem>[2],
  operationalLogMessage?: string
) => Promise<UserFacingProblem | undefined>;

export function makePersonalDataRejectionConverter(
  registry: PersonalDataRejectionRegistry
): PersonalDataRejectionConverter {
  const isRejectionCode = (code: unknown): code is string =>
    typeof code === "string" && Object.hasOwn(registry, code);

  // The Problem schema is the same in every process API.
  // Strip unrelated upstream properties instead of carrying arbitrary error data.
  const rejectionItem = catalogApi.ProblemError.strip().extend({
    code: z.string().refine(isRejectionCode),
    fieldId: z.string(),
    detectedCategories: piiValidatorApi.PiiCategory.array().nonempty(),
  });
  const rejectionProblem = catalogApi.Problem.strip().extend({
    type: z.literal("about:blank"),
    status: z.literal(400),
    detail: z.string(),
    errors: z.array(rejectionItem).nonempty(),
  });

  return async (error, ctx, operationalLogMessage) => {
    const invalidProblem = (): UserFacingProblem =>
      makeApiProblem(
        genericError("Invalid personal data rejection response"),
        emptyErrorMapper,
        ctx,
        operationalLogMessage
      );

    // Status/base Problem mapping stays with the ordinary builder. Metadata only
    // selects presentation copy; invalid metadata must not change that mapping.
    let acceptedFields: PersonalDataFieldLabels | undefined;
    let problem: UserFacingProblem;
    let categories: piiValidatorApi.PiiCategory[] = [];
    const categoriesByField = new Map<string, piiValidatorApi.PiiCategory[]>();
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
      const rejectionCode = codes.find(isRejectionCode);
      if (rejectionCode === undefined) {
        return undefined;
      }
      // The labels registered for the process that rejected the text on this
      // endpoint: another process may send the same fieldId.
      const fieldLabels = ctx.endpoint
        ? registry[rejectionCode][ctx.endpoint]
        : undefined;
      acceptedFields = fieldLabels;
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
        const registryFields =
          parsed.success && fieldLabels
            ? parsed.data.errors.map((item) =>
                item.code === rejectionCode
                  ? findRegistryField(fieldLabels, item.fieldId)
                  : undefined
              )
            : [];
        if (
          response?.status === 400 &&
          parsed.success &&
          registryFields.length > 0 &&
          registryFields.every((field): field is string => field !== undefined)
        ) {
          // Validate the entire batch before composing any field-specific copy.
          // Map insertion order and Set order preserve first upstream occurrence.
          for (const [index, item] of parsed.data.errors.entries()) {
            const field = registryFields[index];
            categoriesByField.set(field, [
              ...new Set([
                ...(categoriesByField.get(field) ?? []),
                ...item.detectedCategories,
              ]),
            ]);
          }
          // Category-only copy is for single-field rejections.
          if (parsed.data.errors.length === 1) {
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
                formatCategories(
                  value,
                  categoryLabels.it,
                  "e",
                  "dati personali"
                )
              )
              .replace("{personalDataCategoriesEn}", () =>
                formatCategories(
                  value,
                  categoryLabels.en,
                  "and",
                  "personal data"
                )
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
  };
}

export const toPersonalDataRejectionProblem: PersonalDataRejectionConverter =
  makePersonalDataRejectionConverter(personalDataRejectionRegistry);
