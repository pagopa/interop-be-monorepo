/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { bffApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { bffErrorCodes } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { errorMessages } from "pagopa-interop-error-messages";
import { EServiceId, generateId } from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { makeUserFacingApiProblemBuilder } from "../../../src/model/applyError.js";
import * as errors from "../../../src/model/errors.js";
import {
  getMockBffApiCreatedResource,
  getMockBffApiEServiceDescriptionUpdateSeed,
  getMockCatalogApiEService,
} from "../../mockUtils.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("API POST /eservices/:eServiceId/description/update", () => {
  const mockEServiceDescriptionUpdateSeed =
    getMockBffApiEServiceDescriptionUpdateSeed();
  const mockEService = getMockCatalogApiEService();
  const mockCreatedResource = getMockBffApiCreatedResource(mockEService.id);

  beforeEach(() => {
    clients.catalogProcessClient.updateEServiceDescription = vi
      .fn()
      .mockResolvedValue(mockEService);
  });

  it.each([400, 500])(
    "propagates Catalog prevention Problem %s",
    async (status) => {
      const detail =
        status === 400
          ? "The description contains personal data"
          : "Personal data prevention is unavailable";
      const problem = {
        type: "about:blank",
        status,
        title:
          status === 400
            ? "Personal data rejected"
            : "Personal data prevention unavailable",
        detail,
        correlationId: "catalog-correlation",
        errors: [{ code: status === 400 ? "001-0079" : "001-0079", detail }],
      };
      const config = { headers: new AxiosHeaders() };
      const error = new AxiosError(
        "Catalog request failed",
        undefined,
        config,
        undefined,
        { data: problem, status, statusText: "Failure", headers: {}, config }
      );
      clients.catalogProcessClient.updateEServiceDescription = vi
        .fn()
        .mockRejectedValue(error);
      const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
      expect(res.status).toBe(status);
      if (status === 400) {
        expect(res.body).toEqual({
          ...problem,
          userMessage:
            "Non puoi inserire dati personali nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.",
        });
      } else {
        expect(res.body).toMatchObject({
          type: "about:blank",
          status: 500,
          title: "Unexpected error",
          detail: "Unexpected error",
          errors: [{ code: "008-9991", detail: "Unexpected error" }],
        });
        expect(JSON.stringify(res.body)).not.toContain("001-0079");
      }
    }
  );

  it("localizes PII in English while preserving the Catalog problem", async () => {
    const detail =
      "Technical {personalDataCategoriesIt} {personalDataCategoriesEn}";
    const body = {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail,
      correlationId: "catalog-correlation",
      rawInput: "PRIVATE_EXTRA",
      errors: [
        {
          code: "001-0079",
          detail,
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS"],
          private: "PRIVATE_EXTRA",
        },
      ],
    };
    const before = JSON.stringify(body);
    const config = { headers: new AxiosHeaders() };
    clients.catalogProcessClient.updateEServiceDescription = vi
      .fn()
      .mockRejectedValue(
        new AxiosError("Catalog request failed", undefined, config, undefined, {
          data: body,
          status: 400,
          statusText: "Failure",
          headers: {},
          config,
        })
      );
    const res = await request(api)
      .post(`${appBasePath}/eservices/${mockEService.id}/description/update`)
      .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
      .set("Accept-Language", "en")
      .send(mockEServiceDescriptionUpdateSeed);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail,
      correlationId: "catalog-correlation",
      errors: [{ code: "001-0079", detail }],
      userMessage:
        "You can't enter an email address in the “E-service description” field. Remove this information and try again.",
    });
    expect(JSON.stringify(body)).toBe(before);
  });

  it.each([
    [undefined, ["EMAIL_ADDRESS", "EMAIL_ADDRESS"], "un indirizzo email"],
    [
      "it",
      ["IT_FISCAL_CODE", "IT_VAT_CODE"],
      "un codice fiscale o una partita IVA",
    ],
    [
      "en",
      ["IT_CIE", "EMAIL_ADDRESS", "IT_FISCAL_CODE", "IT_CIE"],
      "an electronic identity card number, an email address or a tax code",
    ],
    ["en", ["IT_VAT_CODE"], "a VAT number"],
    ["en", ["IT_IBAN_CODE"], "an IBAN"],
    ["en", ["CREDIT_CARD"], "a credit card number"],
    ["en", ["IT_PHONE_NUMBER"], "a phone number"],
    ["en", ["IT_DRIVER_LICENSE"], "a driving licence number"],
    ["it", ["IT_CIE"], "un numero di carta d’identità elettronica"],
    ["it", ["IT_IBAN_CODE"], "un codice IBAN"],
    ["it", ["CREDIT_CARD"], "un numero di carta di credito"],
    ["it", ["IT_PHONE_NUMBER"], "un numero di telefono"],
    ["it", ["IT_DRIVER_LICENSE"], "un numero di patente di guida"],
    ["en", ["FUTURE_CATEGORY"], "personal data"],
    ["it", ["EMAIL_ADDRESS", "FUTURE_CATEGORY"], "dati personali"],
    ["en", undefined, "personal data"],
    [undefined, undefined, "dati personali"],
  ] as const)(
    "localizes %s categories %j",
    async (locale, categories, labels) => {
      const detail =
        "Non puoi inserire {personalDataCategoriesIt} nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.";
      const body = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail,
        correlationId: "catalog-correlation",
        errors: [
          {
            code: "001-0079",
            detail,
            ...(categories
              ? {
                  fieldId: "description",
                  detectedCategories: [...categories],
                }
              : {}),
          },
        ],
      };
      const before = JSON.stringify(body);
      const config = { headers: new AxiosHeaders() };
      clients.catalogProcessClient.updateEServiceDescription = vi
        .fn()
        .mockRejectedValue(
          new AxiosError(
            "Catalog request failed",
            undefined,
            config,
            undefined,
            {
              data: body,
              status: 400,
              statusText: "Failure",
              headers: {},
              config,
            }
          )
        );
      const req = request(api)
        .post(`${appBasePath}/eservices/${mockEService.id}/description/update`)
        .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`);
      if (locale) {
        req.set("Accept-Language", locale);
      }
      const res = await req.send(mockEServiceDescriptionUpdateSeed);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        ...body,
        errors: [{ code: "001-0079", detail }],
        userMessage:
          locale === "en"
            ? `You can't enter ${labels} in the “E-service description” field. Remove this information and try again.`
            : `Non puoi inserire ${labels} nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova.`,
      });
      expect(JSON.stringify(body)).toBe(before);
    }
  );

  it("falls back to Italian labels when the English CSV copy is empty", async () => {
    const spy = vi.spyOn(errors, "makeApiProblem").mockImplementation(
      makeUserFacingApiProblemBuilder(
        bffErrorCodes,
        {
          problemErrorsPassthrough: true,
          forceGenericProblemOn500: false,
        },
        errorMessages.map((entry) =>
          entry.error === "personalDataRejected"
            ? { ...entry, copy: { ...entry.copy, en: "" } }
            : entry
        )
      )
    );
    try {
      const config = { headers: new AxiosHeaders() };
      clients.catalogProcessClient.updateEServiceDescription = vi
        .fn()
        .mockRejectedValue(
          new AxiosError(
            "Catalog request failed",
            undefined,
            config,
            undefined,
            {
              data: {
                type: "about:blank",
                status: 400,
                title: "Personal data rejected",
                detail: "Technical",
                errors: [
                  {
                    code: "001-0079",
                    detail: "Technical",
                    fieldId: "description",
                    detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
                  },
                ],
              },
              status: 400,
              statusText: "Failure",
              headers: {},
              config,
            }
          )
        );
      const res = await request(api)
        .post(`${appBasePath}/eservices/${mockEService.id}/description/update`)
        .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
        .set("Accept-Language", "en")
        .send(mockEServiceDescriptionUpdateSeed);
      expect(res.status).toBe(400);
      expect(res.body.userMessage).toBe(
        "Non puoi inserire un indirizzo email o un codice fiscale nel campo “Descrizione dell’e-service”. Rimuovi queste informazioni e riprova."
      );
      expect(res.body.detail).toBe("Technical");
    } finally {
      spy.mockRestore();
    }
  });

  const makeRequest = async (
    token: string,
    eServiceId: EServiceId = mockEService.id,
    body: bffApi.EServiceDescriptionUpdateSeed = mockEServiceDescriptionUpdateSeed
  ) =>
    request(api)
      .post(`${appBasePath}/eservices/${eServiceId}/description/update`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  it("Should return 200 if no error is thrown", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockCreatedResource);
  });

  it.each([
    { eServiceId: "invalid" as EServiceId },
    { body: {} },
    {
      body: {
        ...mockEServiceDescriptionUpdateSeed,
        extraField: 1,
      },
    },
  ])(
    "Should return 400 if passed an invalid parameter",
    async ({ eServiceId, body }) => {
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(
        token,
        eServiceId,
        body as bffApi.EServiceDescriptionUpdateSeed
      );
      expect(res.status).toBe(400);
    }
  );
});
