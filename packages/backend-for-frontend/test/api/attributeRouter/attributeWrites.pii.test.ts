/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { getMockBffApiAttributeSeed } from "../../mockUtils.js";
import { api, services } from "../../vitest.api.setup.js";

// Real routers with a mocked service: the attribute creations must go through
// the personal data rejection converter.
const routes = [
  { path: "certifiedAttributes", service: "createCertifiedAttribute" },
  {
    path: "certifiedDiscreteAttributes",
    service: "createCertifiedDiscreteAttribute",
  },
  { path: "declaredAttributes", service: "createDeclaredAttribute" },
  { path: "verifiedAttributes", service: "createVerifiedAttribute" },
] as const;

describe.each(routes)("PII presentation POST /$path", ({ path, service }) => {
  it.each([
    { fieldId: "name", label: "Nome dell’attributo" },
    { fieldId: "description", label: "Descrizione dell’attributo" },
  ])("localizes the rejected $fieldId", async ({ fieldId, label }) => {
    const detail = "The field contains personal data";
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail,
      correlationId: "attribute-correlation",
      errors: [
        {
          code: "003-0006",
          detail,
          fieldId,
          detectedCategories: ["EMAIL_ADDRESS"],
        },
      ],
    };
    const config = { headers: new AxiosHeaders() };
    services.attributeService[service] = vi.fn().mockRejectedValue(
      new AxiosError("Bad request", undefined, config, undefined, {
        data: problem,
        status: 400,
        statusText: "Bad Request",
        headers: {},
        config,
      })
    );

    const res = await request(api)
      .post(`${appBasePath}/${path}`)
      .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
      .set("X-Correlation-Id", generateId())
      .set("Accept-Language", "it")
      .send(getMockBffApiAttributeSeed());

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: problem.type,
      status: 400,
      title: problem.title,
      detail,
      correlationId: "attribute-correlation",
      errors: [{ code: "003-0006", detail }],
      userMessage: `Non puoi inserire un indirizzo email nel campo “${label}”. Modifica il testo e riprova.`,
    });
  });
});
