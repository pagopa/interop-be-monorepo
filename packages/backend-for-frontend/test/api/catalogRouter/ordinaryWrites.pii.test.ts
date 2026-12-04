/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import {
  getMockBffApiEServiceSeed,
  getMockBffApiUpdateEServiceSeed,
  getMockBffApiEServiceNameUpdateSeed,
  getMockBffApiFileResource,
} from "../../mockUtils.js";
import { api, services } from "../../vitest.api.setup.js";

const eserviceId = generateId();
const routes = [
  {
    method: "post",
    path: "/eservices",
    service: "createEService",
    body: getMockBffApiEServiceSeed(),
  },
  {
    method: "put",
    path: `/eservices/${eserviceId}`,
    service: "updateEServiceById",
    body: getMockBffApiUpdateEServiceSeed(),
  },
  {
    method: "post",
    path: `/eservices/${eserviceId}/name/update`,
    service: "updateEServiceName",
    body: getMockBffApiEServiceNameUpdateSeed(),
  },
  {
    method: "post",
    path: "/import/eservices",
    service: "importEService",
    body: getMockBffApiFileResource(),
  },
] as const;

describe.each(routes)(
  "PII presentation $method $path",
  ({ method, path, service, body }) => {
    it.each(["it", "en"] as const)(
      "composes localized name copy in %s and projects upstream extras",
      async (locale) => {
        const detail = "The name contains personal data";
        const problem = {
          type: "about:blank",
          status: 400,
          title: "Personal data rejected",
          detail,
          correlationId: "catalog-correlation",
          rawInput: "RAW_INPUT_SENTINEL",
          errors: [
            {
              code: "001-0079",
              detail,
              fieldId: "name",
              detectedCategories: ["EMAIL_ADDRESS"],
              private: "RAW_EXTRA_SENTINEL",
            },
          ],
        };
        const before = JSON.stringify(problem);
        const config = { headers: new AxiosHeaders() };
        services.catalogService[service] = vi.fn().mockRejectedValue(
          new AxiosError("RAW_CAUSE_SENTINEL", undefined, config, undefined, {
            data: problem,
            status: 400,
            statusText: "Failure",
            headers: {},
            config,
          })
        );
        const res = await request(api)
          [method](`${appBasePath}${path}`)
          .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
          .set("X-Correlation-Id", generateId())
          .set("Accept-Language", locale)
          .send(body);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          type: problem.type,
          status: 400,
          title: problem.title,
          detail,
          correlationId: "catalog-correlation",
          errors: [{ code: "001-0079", detail }],
          userMessage:
            locale === "it"
              ? "Non puoi inserire un indirizzo email nel campo “Nome dell’e-service”. Rimuovi queste informazioni e riprova."
              : "You can't enter an email address in the “E-service name” field. Remove this information and try again.",
        });
        expect(JSON.stringify(res.body)).not.toMatch(
          /RAW_|EMAIL_ADDRESS|fieldId|detectedCategories|stack/
        );
        expect(JSON.stringify(problem)).toBe(before);
      }
    );
  }
);
