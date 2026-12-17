/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { getMockBffApiRejectDelegationPayload } from "../../mockUtils.js";
import { api, services } from "../../vitest.api.setup.js";

// Real routers with a mocked service: both delegation rejections must go
// through the personal data rejection converter.
const routes = [
  {
    path: "/producers/delegations",
    service: "rejectProducerDelegation",
  },
  {
    path: "/consumers/delegations",
    service: "rejectConsumerDelegation",
  },
] as const;

describe.each(routes)(
  "PII presentation POST $path/:delegationId/reject",
  ({ path, service }) => {
    it("localizes the rejected rejection reason", async () => {
      const detail = "The field contains personal data";
      const problem = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail,
        correlationId: "delegation-correlation",
        errors: [
          {
            code: "010-0017",
            detail,
            fieldId: "rejectionReason",
            detectedCategories: ["EMAIL_ADDRESS"],
          },
        ],
      };
      const config = { headers: new AxiosHeaders() };
      services.delegationService[service] = vi.fn().mockRejectedValue(
        new AxiosError("Bad request", undefined, config, undefined, {
          data: problem,
          status: 400,
          statusText: "Bad Request",
          headers: {},
          config,
        })
      );

      const res = await request(api)
        .post(`${appBasePath}${path}/${generateId()}/reject`)
        .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
        .set("X-Correlation-Id", generateId())
        .set("Accept-Language", "it")
        .send(getMockBffApiRejectDelegationPayload());

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        type: problem.type,
        status: 400,
        title: problem.title,
        detail,
        correlationId: "delegation-correlation",
        errors: [{ code: "010-0017", detail }],
        userMessage:
          "Non puoi inserire un indirizzo email nel campo “Motivazione del rifiuto”. Modifica il testo e riprova.",
      });
    });
  }
);
