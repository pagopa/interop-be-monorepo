/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { bffApi } from "pagopa-interop-api-clients";
import { errorMessages } from "pagopa-interop-error-messages";
import { CorrelationId, generateId } from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import {
  makePersonalDataRejectionConverter,
  prefixPersonalDataFieldIds,
  toPersonalDataRejectionProblem,
} from "../src/api/personalDataRejectionApiConverter.js";
import {
  PersonalDataRejectionRegistry,
  personalDataRejectionRegistry,
} from "../src/api/personalDataRejectionRegistry.js";

// Endpoints whose CSV copy uses {personalDataFieldsIt/En}.
const fieldsEndpoint = "PATCH /eservices/:eServiceId";
const otherFieldsEndpoint = "PUT /eservices/:eServiceId";
// A code no real process maps to personalDataRejected yet.
const syntheticCode = "999-0001";

const syntheticRegistry: PersonalDataRejectionRegistry = {
  "001-0079": {
    [fieldsEndpoint]: {
      title: { it: "Titolo", en: "Title" },
      summary: { it: "Sintesi", en: "Summary" },
      body: { it: "Testo", en: "Body" },
    },
  },
  // Another process that labels "description" on another endpoint.
  [syntheticCode]: {
    [otherFieldsEndpoint]: {
      description: { it: "Descrizione", en: "Description" },
    },
  },
};
const convert = makePersonalDataRejectionConverter(syntheticRegistry);

const problem = <T>(errors: T[]) => ({
  type: "about:blank",
  status: 400,
  title: "Personal data rejected",
  detail: "The submitted text contains personal data",
  correlationId: "upstream-correlation",
  errors,
});
const item = (code: string, metadata?: object) => ({
  code,
  detail: "The submitted text contains personal data",
  ...metadata,
});
const axiosError = (body: unknown, status = 400) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("RAW_CAUSE_SENTINEL", undefined, config, undefined, {
    data: body,
    status,
    statusText: "Failure",
    headers: {},
    config,
  });
};
const context = (locale?: "it" | "en") => ({
  correlationId: generateId<CorrelationId>(),
  serviceName: "backend-for-frontend",
  endpoint: fieldsEndpoint,
  logger: { warn: vi.fn(), error: vi.fn() },
  ...(locale && { locale }),
});

describe("personal data rejection registry", () => {
  it("has a localized message for every registered endpoint and code", () => {
    for (const [code, fieldsByEndpoint] of Object.entries(
      personalDataRejectionRegistry
    )) {
      for (const endpoint of Object.keys(fieldsByEndpoint)) {
        const message = errorMessages.find(
          (entry) => entry.errorCode === code && entry.bffEndpoint === endpoint
        );
        expect(message, `${code} ${endpoint}`).toBeDefined();
        expect(message?.copy.it.trim()).not.toBe("");
        expect(message?.copy.en.trim()).not.toBe("");
      }
    }
  });

  it("recognizes only the codes of its registry", async () => {
    const error = axiosError(problem([item(syntheticCode)]));
    expect(
      await toPersonalDataRejectionProblem(error, context())
    ).toBeUndefined();
    const result = await convert(error, context());
    expect(bffApi.Problem.parse(result)).toMatchObject({
      status: 400,
      errors: [{ code: syntheticCode }],
    });
  });

  it("does not use the labels that another code registers for the endpoint", async () => {
    const result = await convert(
      axiosError(
        problem([
          item("001-0079", {
            fieldId: "description",
            detectedCategories: ["EMAIL_ADDRESS"],
          }),
        ])
      ),
      { ...context("en"), endpoint: otherFieldsEndpoint }
    );
    expect(result?.userMessage).toBe(
      "You can't enter personal data. Edit the text and try again."
    );
  });

  it.each([
    [
      "it",
      "Non puoi inserire dati personali nei campi “Titolo”, “Sintesi” e “Testo”. Modifica il testo e riprova.",
    ],
    [
      "en",
      "You can't enter personal data in the “Title”, “Summary” and “Body” fields. Edit the text and try again.",
    ],
  ] as const)(
    "lists every registered field in %s when metadata is missing",
    async (locale, userMessage) => {
      const result = await convert(
        axiosError(problem([item("001-0079")])),
        context(locale)
      );
      expect(result?.userMessage).toBe(userMessage);
    }
  );

  it("formats one clause per rejected field in upstream order", async () => {
    const body = problem([
      item("001-0079", {
        fieldId: "body",
        detectedCategories: ["IT_FISCAL_CODE"],
      }),
      item("001-0079", {
        fieldId: "title",
        detectedCategories: ["EMAIL_ADDRESS", "IT_PHONE_NUMBER"],
      }),
      item("001-0079", {
        fieldId: "summary",
        detectedCategories: ["IT_IBAN_CODE"],
      }),
    ]);
    const ctx = context("en");
    const result = await convert(axiosError(body), ctx);
    expect(result).toEqual({
      ...body,
      errors: body.errors.map(({ code, detail }) => ({ code, detail })),
      userMessage:
        "You can't enter a tax code in the “Body” field; an email address and a phone number in the “Title” field; an IBAN in the “Summary” field. Edit the text and try again.",
    });
    expect(
      JSON.stringify([ctx.logger.warn.mock.calls, ctx.logger.error.mock.calls])
    ).not.toMatch(/RAW_|EMAIL_ADDRESS|fieldId|detectedCategories/);
  });

  it("falls back to the full field list when a field is not registered for the endpoint", async () => {
    const result = await convert(
      axiosError(
        problem([
          item("001-0079", {
            fieldId: "title",
            detectedCategories: ["EMAIL_ADDRESS"],
          }),
          item("001-0079", {
            fieldId: "attachmentName",
            detectedCategories: ["IT_FISCAL_CODE"],
          }),
        ])
      ),
      context("en")
    );
    expect(result?.userMessage).toBe(
      "You can't enter personal data in the “Title”, “Summary” and “Body” fields. Edit the text and try again."
    );
  });

  describe("wildcard fields", () => {
    const convertAnswers = makePersonalDataRejectionConverter({
      "001-0079": {
        [fieldsEndpoint]: {
          name: { it: "Nome", en: "Name" },
          "answers.*": { it: "Risposte", en: "Answers" },
        },
      },
    });

    it("groups the fieldIds matched by a wildcard under one label", async () => {
      const result = await convertAnswers(
        axiosError(
          problem([
            item("001-0079", {
              fieldId: "answers.first",
              detectedCategories: ["EMAIL_ADDRESS"],
            }),
            item("001-0079", {
              fieldId: "name",
              detectedCategories: ["IT_PHONE_NUMBER"],
            }),
            item("001-0079", {
              fieldId: "answers.second",
              detectedCategories: ["IT_FISCAL_CODE", "EMAIL_ADDRESS"],
            }),
          ])
        ),
        context("en")
      );
      expect(result?.userMessage).toBe(
        "You can't enter an email address and a tax code in the “Answers” field; a phone number in the “Name” field. Edit the text and try again."
      );
    });

    it("does not match a fieldId that only shares the text before the dot", async () => {
      const result = await convertAnswers(
        axiosError(
          problem([
            item("001-0079", {
              fieldId: "answersExtra",
              detectedCategories: ["EMAIL_ADDRESS"],
            }),
          ])
        ),
        context("en")
      );
      expect(result?.userMessage).toBe(
        "You can't enter personal data in the “Name” and “Answers” fields. Edit the text and try again."
      );
    });

    it("labels risk analysis answers in the catalog registry", async () => {
      const result = await toPersonalDataRejectionProblem(
        axiosError(
          problem([
            item("001-0079", {
              fieldId: "riskAnalysisForm.answers.institutionalPurpose",
              detectedCategories: ["EMAIL_ADDRESS"],
            }),
          ])
        ),
        {
          ...context("it"),
          endpoint: "POST /eservices/:eServiceId/riskAnalysis",
        }
      );
      expect(result?.userMessage).toBe(
        "Non puoi inserire un indirizzo email nel campo “Risposte dell’analisi del rischio”. Modifica il testo e riprova."
      );
    });
  });

  describe("e-service import", () => {
    const importContext = {
      ...context("it"),
      endpoint: "POST /import/eservices",
    };
    const rejected = (fieldId: string) =>
      axiosError(
        problem([
          item("001-0079", {
            fieldId,
            detectedCategories: ["EMAIL_ADDRESS"],
          }),
        ])
      );

    it("labels the version description of the created e-service", async () => {
      const result = await toPersonalDataRejectionProblem(
        rejected("descriptor.description"),
        importContext
      );
      expect(result?.userMessage).toBe(
        "Non puoi inserire un indirizzo email nel campo “Descrizione della versione”. Modifica il testo e riprova."
      );
    });

    it("labels the description as the e-service description", async () => {
      const result = await toPersonalDataRejectionProblem(
        rejected("description"),
        importContext
      );
      expect(result?.userMessage).toBe(
        "Non puoi inserire un indirizzo email nel campo “Descrizione dell’e-service”. Modifica il testo e riprova."
      );
    });

    it("labels a prefixed risk analysis name", async () => {
      const result = await toPersonalDataRejectionProblem(
        prefixPersonalDataFieldIds(rejected("name"), "riskAnalysis"),
        importContext
      );
      expect(result?.userMessage).toBe(
        "Non puoi inserire un indirizzo email nel campo “Nome dell’analisi del rischio”. Modifica il testo e riprova."
      );
    });

    it("labels an unprefixed name as the e-service name", async () => {
      const result = await toPersonalDataRejectionProblem(
        rejected("name"),
        importContext
      );
      expect(result?.userMessage).toBe(
        "Non puoi inserire un indirizzo email nel campo “Nome dell’e-service”. Modifica il testo e riprova."
      );
    });

    it("prefixes only the fieldIds and keeps the rest of the response", () => {
      const error = rejected("name");
      const prefixed = prefixPersonalDataFieldIds(error, "riskAnalysis");
      expect(prefixed).toBeInstanceOf(AxiosError);
      expect((prefixed as AxiosError).response).toMatchObject({
        status: 400,
        data: {
          ...problem([]),
          errors: [
            item("001-0079", {
              fieldId: "riskAnalysis.name",
              detectedCategories: ["EMAIL_ADDRESS"],
            }),
          ],
        },
      });
      expect(error.response?.data).toMatchObject({
        errors: [{ fieldId: "name" }],
      });
      expect((prefixed as AxiosError).stack).toBe(error.stack);
    });

    it("returns other errors unchanged", () => {
      const error = new Error("synthetic failure");
      expect(prefixPersonalDataFieldIds(error, "riskAnalysis")).toBe(error);
    });

    it("returns a process error with no fieldId unchanged", () => {
      const error = axiosError(problem([item("001-0019")]));
      expect(prefixPersonalDataFieldIds(error, "riskAnalysis")).toBe(error);
    });
  });
});
