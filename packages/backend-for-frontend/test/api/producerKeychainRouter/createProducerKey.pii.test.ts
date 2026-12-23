/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, services } from "../../vitest.api.setup.js";

// Real router with a mocked service: the key creation must go through the
// personal data rejection converter.
describe("PII presentation POST /producerKeychains/:producerKeychainId/keys", () => {
  it("localizes the rejected key name", async () => {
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
          fieldId: "name",
          detectedCategories: ["EMAIL_ADDRESS"],
        },
      ],
    };
    const config = { headers: new AxiosHeaders() };
    services.producerKeychainService.createProducerKey = vi
      .fn()
      .mockRejectedValue(
        new AxiosError("Bad request", undefined, config, undefined, {
          data: problem,
          status: 400,
          statusText: "Bad Request",
          headers: {},
          config,
        })
      );

    const res = await request(api)
      .post(`${appBasePath}/producerKeychains/${generateId()}/keys`)
      .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
      .set("X-Correlation-Id", generateId())
      .set("Accept-Language", "it")
      .send({ name: "Billing signing key", use: "SIG", key: "key", alg: "" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      type: problem.type,
      status: 400,
      title: problem.title,
      detail,
      correlationId: "authorization-correlation",
      errors: [{ code: "006-0041", detail }],
      userMessage:
        "Non puoi inserire un indirizzo email nel campo “Nome della chiave”. Modifica il testo e riprova.",
    });
  });
});
