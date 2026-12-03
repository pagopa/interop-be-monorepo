import { isAxiosError } from "axios";
import { catalogApi, piiValidatorApi } from "pagopa-interop-api-clients";
import { emptyErrorMapper, genericError, Problem } from "pagopa-interop-models";
import { z } from "zod";

import {
  applyPlaceholderToError,
  placeholderMapperGenerator,
} from "../model/applyError.js";
import { makeApiProblem } from "../model/errors.js";
import { UserFacingProblem } from "../model/types.js";

// Only category labels live here; the endpoint's message templates are in the CSV.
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

// Strip unrelated upstream properties instead of carrying arbitrary error data.
const rejectionItem = catalogApi.ProblemError.strip().extend({
  code: z.literal("001-0079"),
  detectedCategories: z.array(z.string().min(1)).nonempty().optional(),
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
  ctx: Parameters<typeof makeApiProblem>[2]
): Promise<UserFacingProblem | undefined> {
  const invalidProblem = (): UserFacingProblem =>
    makeApiProblem(
      genericError("Invalid personal data rejection response"),
      emptyErrorMapper,
      ctx
    );

  // Property access and schema evaluation can throw (e.g. hostile getters).
  // Never send the original error to the passthrough builder after that failure.
  let body: z.infer<typeof rejectionProblem>;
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
    if (!codes.includes("001-0079")) {
      return undefined;
    }
    const parsed = rejectionProblem.safeParse(data);
    if (response?.status !== 400 || !parsed.success) {
      return invalidProblem();
    }
    body = parsed.data;
    const hasMetadata = body.errors.some(
      (item) =>
        item.fieldId !== undefined || item.detectedCategories !== undefined
    );
    if (
      hasMetadata &&
      (body.errors.length !== 1 ||
        body.errors[0].fieldId !== "description" ||
        body.errors[0].detectedCategories === undefined)
    ) {
      return invalidProblem();
    }
  } catch {
    return invalidProblem();
  }
  const publicProblem: Problem = {
    type: body.type,
    status: body.status,
    title: body.title,
    detail: body.detail,
    correlationId: body.correlationId,
    errors: body.errors.map(({ code, detail }) => ({ code, detail })),
  };
  const problem = makeApiProblem(
    { isAxiosError: true, response: { status: 400, data: publicProblem } },
    emptyErrorMapper,
    ctx
  );
  const categories = piiValidatorApi.PiiCategory.array()
    .nonempty()
    .safeParse(body.errors[0].detectedCategories);
  const localizedProblem = await applyPlaceholderToError(
    { ...problem, detail: undefined },
    ["{personalDataCategoriesIt}", "{personalDataCategoriesEn}"],
    () =>
      placeholderMapperGenerator(
        () => (categories.success ? [...new Set(categories.data)] : []),
        (value, message) =>
          message
            .replace("{personalDataCategoriesIt}", () => {
              const labels = value.map(
                (category) => categoryLabels.it[category]
              );
              if (labels.length === 0) {
                return "dati personali";
              }
              return labels.length > 1
                ? `${labels.slice(0, -1).join(", ")} o ${labels.at(-1)}`
                : labels[0];
            })
            .replace("{personalDataCategoriesEn}", () => {
              const labels = value.map(
                (category) => categoryLabels.en[category]
              );
              if (labels.length === 0) {
                return "personal data";
              }
              return labels.length > 1
                ? `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}`
                : labels[0];
            }),
        () => undefined
      )
  );
  // Interpolation belongs only to userMessage; preserve all technical fields.
  return { ...problem, userMessage: localizedProblem.userMessage };
}
