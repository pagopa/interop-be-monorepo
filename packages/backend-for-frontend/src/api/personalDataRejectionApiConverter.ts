import { isAxiosError } from "axios";
import { catalogApi, piiValidatorApi } from "pagopa-interop-api-clients";
import { emptyErrorMapper, genericError, Problem } from "pagopa-interop-models";
import { z } from "zod";

import { makeApiProblem, personalDataRejected } from "../model/errors.js";

const categoryLabels = {
  EMAIL_ADDRESS: "un indirizzo email",
  IT_FISCAL_CODE: "un codice fiscale",
  IT_VAT_CODE: "una partita IVA",
  IT_IBAN_CODE: "un codice IBAN",
  CREDIT_CARD: "un numero di carta di credito",
  IT_PHONE_NUMBER: "un numero di telefono",
  IT_CIE: "un numero di carta d’identità elettronica",
  IT_DRIVER_LICENSE: "un numero di patente di guida",
} satisfies Record<piiValidatorApi.PiiCategory, string>;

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

export function toPersonalDataRejectionProblem(
  error: unknown,
  ctx: Parameters<typeof makeApiProblem>[2]
): Problem | undefined {
  const invalidProblem = (): Problem =>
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
    if (!hasMetadata) {
      return {
        type: body.type,
        status: body.status,
        title: body.title,
        detail: body.detail,
        correlationId: body.correlationId,
        errors: body.errors.map(({ code, detail }) => ({ code, detail })),
      };
    }
    if (
      body.errors.length !== 1 ||
      body.errors[0].fieldId !== "description" ||
      body.errors[0].detectedCategories === undefined
    ) {
      return invalidProblem();
    }
  } catch {
    return invalidProblem();
  }
  const categories = [...new Set(body.errors[0].detectedCategories)];
  const labels = categories.map((category) => {
    const parsed = piiValidatorApi.PiiCategory.safeParse(category);
    return parsed.success ? categoryLabels[parsed.data] : undefined;
  });
  const list =
    labels.length > 1
      ? `${labels.slice(0, -1).join(", ")} o ${labels.at(-1)}`
      : labels[0];
  // Log only a fresh technical error, before composing the public copy.
  const problem = makeApiProblem(personalDataRejected(), () => 400, ctx);
  const detail = labels.some((label) => label === undefined)
    ? "Non puoi inserire dati personali nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova."
    : `Non puoi inserire ${list} nel campo “Descrizione dell’e-service”. Rimuovi ${labels.length === 1 ? "questa informazione" : "queste informazioni"} e riprova.`;
  return {
    ...problem,
    detail,
    errors: problem.errors?.map(({ code }) => ({ code, detail })),
  };
}
