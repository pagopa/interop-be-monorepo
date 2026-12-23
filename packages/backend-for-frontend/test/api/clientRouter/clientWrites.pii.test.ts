/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, services } from "../../vitest.api.setup.js";

const seed = {
  name: "Billing integration",
  description: "Client used by the billing service",
};

// Real routers with a mocked service: the client writes must go through the
// personal data rejection converter.
const routes = [
  {
    route: "POST /clientsConsumer",
    send: () => request(api).post(`${appBasePath}/clientsConsumer`),
    service: "createConsumerClient",
    body: { ...seed, members: [] },
  },
  {
    route: "POST /clientsApi",
    send: () => request(api).post(`${appBasePath}/clientsApi`),
    service: "createApiClient",
    body: { ...seed, members: [] },
  },
  {
    route: "PATCH /clients/:clientId",
    send: () => request(api).patch(`${appBasePath}/clients/${generateId()}`),
    service: "updateClient",
    body: seed,
  },
] as const;

describe.each(routes)("PII presentation $route", (route) => {
  it.each([
    { fieldId: "name", label: "Nome del client" },
    { fieldId: "description", label: "Descrizione del client" },
  ])("localizes the rejected $fieldId", async ({ fieldId, label }) => {
    const detail = "The field contains personal data";
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail,
      correlationId: "authorization-correlation",
      errors: [
        {
          code: "006-0041",
          detail,
          fieldId,
          detectedCategories: ["EMAIL_ADDRESS"],
        },
      ],
    };
    const config = { headers: new AxiosHeaders() };
    services.clientService[route.service] = vi.fn().mockRejectedValue(
      new AxiosError("Bad request", undefined, config, undefined, {
        data: problem,
        status: 400,
        statusText: "Bad Request",
        headers: {},
        config,
      })
    );

    const res = await route
      .send()
      .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
      .set("X-Correlation-Id", generateId())
      .set("Accept-Language", "it")
      .send(route.body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: problem.type,
      status: 400,
      title: problem.title,
      detail,
      correlationId: "authorization-correlation",
      errors: [{ code: "006-0041", detail }],
      userMessage: `Non puoi inserire un indirizzo email nel campo “${label}”. Modifica il testo e riprova.`,
    });
  });
});
