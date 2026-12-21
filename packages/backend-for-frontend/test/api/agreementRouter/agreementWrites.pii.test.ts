/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import {
  getMockBffApiAgreementRejectionPayload,
  getMockBffApiAgreementSubmissionPayload,
  getMockBffApiAgreementUpdatePayload,
} from "../../mockUtils.js";
import { api, services } from "../../vitest.api.setup.js";

// Real routers with a mocked service: the agreement writes that send free text
// must go through the personal data rejection converter.
const routes = [
  {
    action: "submit",
    service: "submitAgreement",
    fieldId: "consumerNotes",
    body: getMockBffApiAgreementSubmissionPayload(),
    label: "Messaggio per l’erogatore",
  },
  {
    action: "update",
    service: "updateAgreement",
    fieldId: "consumerNotes",
    body: getMockBffApiAgreementUpdatePayload(),
    label: "Messaggio per l’erogatore",
  },
  {
    action: "reject",
    service: "rejectAgreement",
    fieldId: "reason",
    body: getMockBffApiAgreementRejectionPayload(),
    label: "Motivazione del rifiuto",
  },
] as const;

describe.each(routes)(
  "PII presentation POST /agreements/:agreementId/$action",
  ({ action, service, fieldId, body, label }) => {
    it(`localizes the rejected ${fieldId}`, async () => {
      const detail = "The field contains personal data";
      const problem = {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail,
        correlationId: "agreement-correlation",
        errors: [
          {
            code: "002-0032",
            detail,
            fieldId,
            detectedCategories: ["EMAIL_ADDRESS"],
          },
        ],
      };
      const config = { headers: new AxiosHeaders() };
      services.agreementService[service] = vi.fn().mockRejectedValue(
        new AxiosError("Bad request", undefined, config, undefined, {
          data: problem,
          status: 400,
          statusText: "Bad Request",
          headers: {},
          config,
        })
      );

      const res = await request(api)
        .post(`${appBasePath}/agreements/${generateId()}/${action}`)
        .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
        .set("X-Correlation-Id", generateId())
        .set("Accept-Language", "it")
        .send(body);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        type: problem.type,
        status: 400,
        title: problem.title,
        detail,
        correlationId: "agreement-correlation",
        errors: [{ code: "002-0032", detail }],
        userMessage: `Non puoi inserire un indirizzo email nel campo “${label}”. Modifica il testo e riprova.`,
      });
    });
  }
);
