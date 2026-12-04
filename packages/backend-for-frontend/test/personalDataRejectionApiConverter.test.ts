/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { bffApi } from "pagopa-interop-api-clients";
import {
  CorrelationId,
  emptyErrorMapper,
  generateId,
} from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { toPersonalDataRejectionProblem } from "../src/api/personalDataRejectionApiConverter.js";
import { makeApiProblem } from "../src/model/errors.js";

const legacy = () => ({
  type: "about:blank",
  status: 400,
  title: "Personal data rejected",
  detail: "The description contains personal data",
  correlationId: "upstream-correlation",
  errors: [
    { code: "001-0079", detail: "The description contains personal data" },
  ],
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
const context = () => ({
  correlationId: generateId<CorrelationId>(),
  serviceName: "backend-for-frontend",
  endpoint: "POST /eservices/:eServiceId/description/update",
  logger: { warn: vi.fn(), error: vi.fn() },
});

const structured = () => ({
  ...legacy(),
  errors: [
    {
      ...legacy().errors[0],
      fieldId: "description",
      detectedCategories: ["EMAIL_ADDRESS"],
    },
  ],
});

describe("personal data rejection adapter", () => {
  it.each([
    ["FUTURE_CATEGORY"],
    ["EMAIL_ADDRESS", "FUTURE_CATEGORY"],
    ["toString"],
  ])("uses generic copy for unknown categories: %j", async (...categories) => {
    const body = {
      ...structured(),
      errors: [{ ...structured().errors[0], detectedCategories: categories }],
    };
    const ctx = context();
    const result = await toPersonalDataRejectionProblem(axiosError(body), ctx);
    const detail =
      "Non puoi inserire dati personali nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.";
    expect(result).toMatchObject({
      status: 400,
      detail: legacy().detail,
      userMessage: detail,
      errors: legacy().errors,
    });
    expect(JSON.stringify(ctx.logger.warn.mock.calls)).not.toMatch(
      /FUTURE_CATEGORY|EMAIL_ADDRESS|Non puoi/
    );
  });
  it.each(
    [
      ["EMAIL_ADDRESS", "un indirizzo email", "an email address"],
      ["IT_FISCAL_CODE", "un codice fiscale", "a tax code"],
      ["IT_VAT_CODE", "una partita IVA", "a VAT number"],
      ["IT_IBAN_CODE", "un codice IBAN", "an IBAN"],
      ["CREDIT_CARD", "un numero di carta di credito", "a credit card number"],
      ["IT_PHONE_NUMBER", "un numero di telefono", "a phone number"],
      [
        "IT_CIE",
        "un numero di carta d’identità elettronica",
        "an electronic identity card number",
      ],
      [
        "IT_DRIVER_LICENSE",
        "un numero di patente di guida",
        "a driving licence number",
      ],
    ].flatMap(([category, it, en]) => [
      { category, locale: "it" as const, label: it },
      { category, locale: "en" as const, label: en },
    ])
  )(
    "localizes $category in $locale with singular copy and stable presentation dedup",
    async ({ category, locale, label }) => {
      const body = {
        ...structured(),
        errors: [
          {
            ...structured().errors[0],
            detectedCategories: [category, category],
          },
        ],
      };
      const ctx = context();
      const before = JSON.stringify(body);
      const result = await toPersonalDataRejectionProblem(axiosError(body), {
        ...ctx,
        locale,
      });
      const detail =
        locale === "en"
          ? `You can't enter ${label} in the “E-service description” field. Remove this information and try again.`
          : `Non puoi inserire ${label} nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.`;
      expect(bffApi.Problem.parse(result)).toMatchObject({
        status: 400,
        correlationId: "upstream-correlation",
        detail: legacy().detail,
        userMessage: detail,
        errors: legacy().errors,
      });
      expect(JSON.stringify(ctx.logger.warn.mock.calls)).not.toContain(
        category
      );
      expect(JSON.stringify(ctx.logger.warn.mock.calls)).not.toContain(
        "Non puoi"
      );
      expect(JSON.stringify(body)).toBe(before);
    }
  );
  it.each([
    [
      "it",
      "Non puoi inserire un numero di carta d’identità elettronica, un indirizzo email o un codice fiscale nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.",
    ],
    [
      "en",
      "You can't enter an electronic identity card number, an email address or a tax code in the “E-service description” field. Remove this information and try again.",
    ],
  ] as const)(
    "joins three categories in %s in stable order without mutating upstream",
    async (locale, expected) => {
      const body = {
        ...structured(),
        errors: [
          {
            ...structured().errors[0],
            detectedCategories: [
              "IT_CIE",
              "EMAIL_ADDRESS",
              "IT_CIE",
              "IT_FISCAL_CODE",
            ],
          },
        ],
      };
      const before = JSON.stringify(body);
      expect(
        (
          await toPersonalDataRejectionProblem(axiosError(body), {
            ...context(),
            locale,
          })
        )?.userMessage
      ).toBe(expected);
      expect(JSON.stringify(body)).toBe(before);
    }
  );
  it.each([
    new Error("ordinary"),
    axiosError({
      ...legacy(),
      errors: [{ code: "001-0001", detail: "ordinary" }],
    }),
    axiosError(undefined),
  ])("leaves non-candidates to the existing mapper", async (error) => {
    const ctx = context();
    expect(await toPersonalDataRejectionProblem(error, ctx)).toBeUndefined();
    expect(ctx.logger.warn).not.toHaveBeenCalled();
    expect(ctx.logger.error).not.toHaveBeenCalled();
  });
  it.each([
    ["HTTP status", () => axiosError(structured(), 409)],
    ["body status", () => axiosError({ ...structured(), status: 409 })],
    ["HTTP 500", () => axiosError(structured(), 500)],
    ["consistent 409", () => axiosError({ ...structured(), status: 409 }, 409)],
    ["consistent 500", () => axiosError({ ...structured(), status: 500 }, 500)],
    [
      "mixed codes",
      () =>
        axiosError({
          ...structured(),
          errors: [
            ...structured().errors,
            { code: "001-0001", detail: "RAW_DETAIL_SENTINEL" },
          ],
        }),
    ],
    [
      "PII after other code",
      () =>
        axiosError({
          ...structured(),
          errors: [
            { code: "001-0001", detail: "RAW_DETAIL_SENTINEL" },
            ...structured().errors,
          ],
        }),
    ],
    [
      "partial field",
      () =>
        axiosError({
          ...legacy(),
          errors: [{ ...legacy().errors[0], fieldId: "description" }],
        }),
    ],
    [
      "partial categories",
      () =>
        axiosError({
          ...legacy(),
          errors: [
            { ...legacy().errors[0], detectedCategories: ["EMAIL_ADDRESS"] },
          ],
        }),
    ],
    [
      "empty categories",
      () =>
        axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], detectedCategories: [] }],
        }),
    ],
    [
      "nonstring category",
      () =>
        axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], detectedCategories: [42] }],
        }),
    ],
    [
      "empty category",
      () =>
        axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], detectedCategories: [""] }],
        }),
    ],
    [
      "unexpected field",
      () =>
        axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], fieldId: "name" }],
        }),
    ],
    [
      "duplicate field",
      () =>
        axiosError({
          ...structured(),
          errors: [...structured().errors, ...structured().errors],
        }),
    ],
    [
      "mixed legacy metadata",
      () =>
        axiosError({
          ...structured(),
          errors: [...structured().errors, ...legacy().errors],
        }),
    ],
    ["invalid envelope", () => axiosError({ ...structured(), title: null })],
    [
      "invalid error detail",
      () =>
        axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], detail: null }],
        }),
    ],
    [
      "response getter",
      () =>
        Object.defineProperty(axiosError(structured()), "response", {
          get() {
            throw new Error("RAW_GETTER_SENTINEL");
          },
        }),
    ],
    [
      "data getter",
      () =>
        axiosError(
          Object.defineProperty({}, "errors", {
            get() {
              throw new Error("RAW_GETTER_SENTINEL");
            },
          })
        ),
    ],
    [
      "item getter",
      () =>
        axiosError({
          ...structured(),
          errors: [
            Object.defineProperty({}, "code", {
              get() {
                throw new Error("RAW_GETTER_SENTINEL");
              },
            }),
          ],
        }),
    ],
    [
      "metadata getter",
      () =>
        axiosError({
          ...structured(),
          errors: [
            Object.defineProperty(
              { ...structured().errors[0] },
              "detectedCategories",
              {
                get() {
                  throw new Error("RAW_GETTER_SENTINEL");
                },
              }
            ),
          ],
        }),
    ],
  ] as const)(
    "preserves ordinary builder mapping for invalid metadata/base/status: %s",
    async (_name, makeError) => {
      const ctx = context();
      const error = makeError();
      const result = await toPersonalDataRejectionProblem(error, ctx);
      let baseline;
      try {
        baseline = makeApiProblem(error, emptyErrorMapper, context());
      } catch {
        // Synthetic throwing accessors are not serializable HTTP responses.
        baseline = { status: 500 };
      }
      expect(result?.status).toBe(baseline.status);
      if ("errors" in baseline && baseline.errors?.[0].code !== "008-9991") {
        expect(result).toMatchObject({
          type: baseline.type,
          title: baseline.title,
          detail: baseline.detail,
          correlationId: baseline.correlationId,
          errors: baseline.errors,
        });
        expect(result?.userMessage).not.toMatch(/\{personalDataCategories/);
        expect(result?.userMessage).not.toContain("un indirizzo email");
      }
      expect(bffApi.Problem.safeParse(result).success).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(/detectedCategories|fieldId/);
      expect(
        JSON.stringify([
          ctx.logger.warn.mock.calls,
          ctx.logger.error.mock.calls,
        ])
      ).not.toMatch(
        /RAW_CAUSE|RAW_GETTER|EMAIL_ADDRESS|detectedCategories|fieldId/
      );
    }
  );
  it.each(
    (["it", "en"] as const).flatMap((locale) =>
      [
        "PATCH /eservices/:eServiceId",
        "POST /eservices",
        "PUT /eservices/:eServiceId",
        "POST /import/eservices",
      ].flatMap((endpoint) =>
        (["name", "description", "both"] as const).map((fields) => ({
          locale,
          fields,
          endpoint,
        }))
      )
    )
  )(
    "localizes $endpoint $fields in $locale without exposing metadata",
    async ({ locale, fields, endpoint }) => {
      const items = [
        {
          ...structured().errors[0],
          fieldId: "name",
          detectedCategories: ["EMAIL_ADDRESS", "EMAIL_ADDRESS"],
        },
        {
          ...structured().errors[0],
          fieldId: "description",
          detectedCategories: ["IT_FISCAL_CODE"],
        },
      ].filter((item) => fields === "both" || item.fieldId === fields);
      const body = { ...legacy(), rawInput: "RAW_INPUT_SENTINEL", errors: items };
      const before = JSON.stringify(body);
      const result = await toPersonalDataRejectionProblem(axiosError(body), {
        ...context(),
        endpoint,
        locale,
      });
      const clauses =
        locale === "it"
          ? {
              name: "un indirizzo email nel campo “Nome dell’e-service”",
              description: "un codice fiscale nel campo “Descrizione dell’e-service”",
            }
          : {
              name: "an email address in the “E-service name” field",
              description: "a tax code in the “E-service description” field",
            };
      const joined =
        fields === "both"
          ? `${clauses.name}; ${clauses.description}`
          : clauses[fields];
      expect(result).toEqual({
        ...legacy(),
        errors: items.map(({ code, detail }) => ({ code, detail })),
        userMessage:
          locale === "it"
            ? `Non puoi inserire ${joined}. Rimuovi queste informazioni e riprova.`
            : `You can't enter ${joined}. Remove this information and try again.`,
      });
      expect(JSON.stringify(result?.userMessage)).not.toMatch(
        /RAW_|The description|fieldId|detectedCategories/
      );
      expect(JSON.stringify(body)).toBe(before);
    }
  );

  it("groups repeated PATCH fields and deduplicates categories only within each field", async () => {
    const item = structured().errors[0];
    const body = {
      ...legacy(),
      errors: [
        {
          ...item,
          fieldId: "description",
          detectedCategories: ["IT_FISCAL_CODE", "EMAIL_ADDRESS"],
        },
        { ...item, fieldId: "name", detectedCategories: ["EMAIL_ADDRESS"] },
        {
          ...item,
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS", "IT_CIE"],
        },
      ],
    };
    const result = await toPersonalDataRejectionProblem(axiosError(body), {
      ...context(),
      endpoint: "PATCH /eservices/:eServiceId",
      locale: "en",
    });
    expect(result?.userMessage).toBe(
      "You can't enter a tax code, an email address or an electronic identity card number in the “E-service description” field; an email address in the “E-service name” field. Remove this information and try again."
    );
    expect(result?.errors).toEqual(
      body.errors.map(({ code, detail }) => ({ code, detail }))
    );
  });

  it.each([
    ["legacy", () => axiosError(legacy())],
    [
      "unknown field",
      () => axiosError({
        ...structured(),
        errors: [{ ...structured().errors[0], fieldId: "instanceLabel" }],
      }),
    ],
    [
      "mixed legacy",
      () => axiosError({
        ...structured(),
        errors: [...structured().errors, ...legacy().errors],
      }),
    ],
    [
      "mixed code",
      () => axiosError({
        ...structured(),
        errors: [
          ...structured().errors,
          { code: "001-0001", detail: "RAW_DETAIL_SENTINEL" },
        ],
      }),
    ],
    [
      "unknown category in second field",
      () => axiosError({
        ...structured(),
        errors: [
          ...structured().errors,
          {
            ...structured().errors[0],
            fieldId: "name",
            detectedCategories: ["FUTURE_CATEGORY"],
          },
        ],
      }),
    ],
    [
      "missing categories",
      () => axiosError({
        ...structured(),
        errors: [
          ...structured().errors,
          { ...legacy().errors[0], fieldId: "name" },
        ],
      }),
    ],
    [
      "empty categories",
      () => axiosError({
        ...structured(),
        errors: [{ ...structured().errors[0], detectedCategories: [] }],
      }),
    ],
    [
      "nonstring category",
      () => axiosError({
        ...structured(),
        errors: [{ ...structured().errors[0], detectedCategories: [42] }],
      }),
    ],
    ["HTTP400/body409", () => axiosError({ ...structured(), status: 409 })],
    ["HTTP409/body400", () => axiosError(structured(), 409)],
    [
      "metadata getter",
      () => axiosError({
        ...structured(),
        errors: [
          Object.defineProperty(
            { ...structured().errors[0] },
            "detectedCategories",
            {
              get() {
                throw new Error("RAW_GETTER_SENTINEL");
              },
            }
          ),
        ],
      }),
    ],
  ] as const)(
    "keeps ordinary PATCH mapping without partial enrichment: %s",
    async (_label, makeError) => {
      const ctx = {
        ...context(),
        endpoint: "PATCH /eservices/:eServiceId",
        locale: "en" as const,
      };
      const error = makeError();
      const baseline = makeApiProblem(error, emptyErrorMapper, ctx);
      const result = await toPersonalDataRejectionProblem(error, ctx);
      expect(result).toMatchObject({
        type: baseline.type,
        title: baseline.title,
        status: baseline.status,
        detail: baseline.detail,
        correlationId: baseline.correlationId,
        errors: baseline.errors?.map(({ code, detail }) => ({ code, detail })),
      });
      expect(result?.userMessage).toBe(
        "You can't enter personal data in the “E-service name” and “E-service description” fields. Remove this information and try again."
      );
      expect(JSON.stringify(result)).not.toMatch(/fieldId|detectedCategories/);
      expect(result?.userMessage).not.toMatch(/RAW_|FUTURE_CATEGORY|\{personalData/);
    }
  );

  describe.each([
    "POST /eservices",
    "PUT /eservices/:eServiceId",
    "POST /import/eservices",
    "POST /eservices/:eServiceId/name/update",
  ])("ordinary write %s", (endpoint) => {
    it.each(["it", "en"] as const)(
      "localizes name in %s",
      async (locale) => {
        const body = {
          ...structured(),
          errors: [{ ...structured().errors[0], fieldId: "name" }],
        };
        const result = await toPersonalDataRejectionProblem(axiosError(body), {
          ...context(),
          endpoint,
          locale,
        });
        expect(result?.userMessage).toBe(
          locale === "it"
            ? "Non puoi inserire un indirizzo email nel campo “Nome dell’e-service”. Rimuovi queste informazioni e riprova."
            : "You can't enter an email address in the “E-service name” field. Remove this information and try again."
        );
      }
    );

    it.each([
      ["legacy", () => axiosError(legacy())],
      [
        "mixed legacy",
        () => axiosError({
          ...structured(),
          errors: [...structured().errors, ...legacy().errors],
        }),
      ],
      [
        "mixed code",
        () => axiosError({
          ...structured(),
          errors: [
            ...structured().errors,
            { code: "001-0001", detail: "ordinary" },
          ],
        }),
      ],
      [
        "unknown field",
        () => axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], fieldId: "instanceLabel" }],
        }),
      ],
      [
        "unknown category",
        () => axiosError({
          ...structured(),
          errors: [
            ...structured().errors,
            {
              ...structured().errors[0],
              fieldId: "name",
              detectedCategories: ["FUTURE_CATEGORY"],
            },
          ],
        }),
      ],
      [
        "missing categories",
        () => axiosError({
          ...structured(),
          errors: [
            ...structured().errors,
            { ...legacy().errors[0], fieldId: "name" },
          ],
        }),
      ],
      [
        "empty categories",
        () => axiosError({
          ...structured(),
          errors: [{ ...structured().errors[0], detectedCategories: [] }],
        }),
      ],
      ["HTTP400/body409", () => axiosError({ ...structured(), status: 409 })],
      ["HTTP409/body400", () => axiosError(structured(), 409)],
      [
        "metadata getter",
        () => axiosError({
          ...structured(),
          errors: [
            Object.defineProperty(
              { ...structured().errors[0] },
              "detectedCategories",
              {
                get() {
                  throw new Error("RAW_GETTER_SENTINEL");
                },
              }
            ),
          ],
        }),
      ],
    ] as const)(
      "retains baseline without partial enrichment: %s",
      async (_label, makeError) => {
        const ctx = { ...context(), endpoint, locale: "en" as const };
        const error = makeError();
        const baseline = makeApiProblem(error, emptyErrorMapper, {
          ...ctx,
          logger: context().logger,
        });
        const result = await toPersonalDataRejectionProblem(error, ctx);
        expect(result).toMatchObject({
          type: baseline.type,
          title: baseline.title,
          status: baseline.status,
          detail: baseline.detail,
          correlationId: baseline.correlationId,
          errors: baseline.errors?.map(({ code, detail }) => ({ code, detail })),
        });
        expect(result?.userMessage).toBe(
          endpoint.endsWith("/name/update")
            ? "You can't enter personal data in the “E-service name” field. Remove this information and try again."
            : "You can't enter personal data in the “E-service name” and “E-service description” fields. Remove this information and try again."
        );
        expect(JSON.stringify(result)).not.toMatch(/fieldId|detectedCategories/);
        expect(
          JSON.stringify([
            ctx.logger.warn.mock.calls,
            ctx.logger.error.mock.calls,
          ])
        ).not.toMatch(/RAW_|FUTURE_CATEGORY|EMAIL_ADDRESS/);
      }
    );
  });

  it("rejects the entire dedicated name batch when description metadata is present", async () => {
    const body = {
      ...structured(),
      errors: [
        { ...structured().errors[0], fieldId: "name" },
        ...structured().errors,
      ],
    };
    const result = await toPersonalDataRejectionProblem(axiosError(body), {
      ...context(),
      endpoint: "POST /eservices/:eServiceId/name/update",
      locale: "en",
    });
    expect(result?.userMessage).toBe(
      "You can't enter personal data in the “E-service name” field. Remove this information and try again."
    );
    expect(result?.errors).toEqual(
      body.errors.map(({ code, detail }) => ({ code, detail }))
    );
  });

  it("projects legacy envelopes without leaking extras or logging upstream details", async () => {
    const body = {
      ...legacy(),
      rawInput: "RAW_INPUT_SENTINEL",
      errors: [{ ...legacy().errors[0], private: "RAW_TOKEN_SENTINEL" }],
    };
    const error = axiosError(body);
    const before = JSON.stringify(error);
    const ctx = context();
    const result = await toPersonalDataRejectionProblem(error, ctx);
    expect(bffApi.Problem.parse(result)).toEqual({
      ...legacy(),
      userMessage:
        "Non puoi inserire dati personali nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.",
    });
    expect(JSON.stringify(ctx.logger.warn.mock.calls)).not.toContain("RAW_");
    expect(JSON.stringify(error)).toBe(before);
  });
});
