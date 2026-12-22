/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import {
  getMockBffApiEServiceInstanceLabelUpdateSeed,
  getMockBffApiEServiceRiskAnalysisSeed,
  getMockBffApiFileResource,
  getMockBffApiInstanceEServiceSeed,
  getMockBffApiRejectDelegatedDescriptorArchivingSeed,
  getMockBffApiRejectDelegatedEServiceDescriptorSeed,
  getMockBffApiUpdateEServiceDescriptorSeed,
  getMockBffApiUpdateEServiceTemplateInstanceSeed,
} from "../../mockUtils.js";
import { api, services } from "../../vitest.api.setup.js";

const eserviceId = generateId();
const descriptorPath = `/eservices/${eserviceId}/descriptors/${generateId()}`;
const archivingSeed = {
  archivingReason: "Archiving reason",
  gracePeriodDays: 60,
};

// Real router with a mocked service: each catalog route whose fields are in
// the personal data rejection registry must go through the converter.
const routes = [
  {
    method: "post",
    path: `/eservices/${eserviceId}/descriptors`,
    service: "createDescriptor",
    body: undefined,
    fieldId: "description",
    label: "Descrizione della versione",
  },
  {
    method: "put",
    path: descriptorPath,
    service: "updateDraftDescriptor",
    body: getMockBffApiUpdateEServiceDescriptorSeed(),
    fieldId: "description",
    label: "Descrizione della versione",
  },
  {
    method: "post",
    path: `/eservices/${eserviceId}/riskAnalysis`,
    service: "addRiskAnalysisToEService",
    body: getMockBffApiEServiceRiskAnalysisSeed(),
    fieldId: "riskAnalysisForm.answers.purpose",
    label: "Risposte dell’analisi del rischio",
  },
  {
    method: "post",
    path: `/eservices/${eserviceId}/riskAnalysis/${generateId()}`,
    service: "updateEServiceRiskAnalysis",
    body: getMockBffApiEServiceRiskAnalysisSeed(),
    fieldId: "name",
    label: "Nome dell’analisi del rischio",
  },
  {
    method: "post",
    path: `/eservices/${eserviceId}/scheduleArchive`,
    service: "scheduleArchiveEService",
    body: archivingSeed,
    fieldId: "archivingReason",
    label: "Motivazione dell’archiviazione",
  },
  {
    method: "post",
    path: `/eservices/${eserviceId}/submitDelegatedArchiving`,
    service: "submitDelegatedEServiceArchiving",
    body: archivingSeed,
    fieldId: "archivingReason",
    label: "Motivazione dell’archiviazione",
  },
  {
    method: "post",
    path: `/eservices/${eserviceId}/rejectDelegatedArchiving`,
    service: "rejectDelegatedEServiceArchiving",
    body: { rejectionReason: "Rejection reason" },
    fieldId: "rejectionReason",
    label: "Motivazione del rifiuto",
  },
  {
    method: "post",
    path: `${descriptorPath}/rejectDelegatedArchiving`,
    service: "rejectDelegatedDescriptorArchiving",
    body: getMockBffApiRejectDelegatedDescriptorArchivingSeed(),
    fieldId: "rejectionReason",
    label: "Motivazione del rifiuto",
  },
  {
    method: "post",
    path: `${descriptorPath}/reject`,
    service: "rejectDelegatedEServiceDescriptor",
    body: getMockBffApiRejectDelegatedEServiceDescriptorSeed(),
    fieldId: "rejectionReason",
    label: "Motivazione del rifiuto",
  },
  {
    method: "post",
    path: `/templates/${generateId()}/eservices`,
    service: "createEServiceInstanceFromTemplate",
    body: getMockBffApiInstanceEServiceSeed(),
    fieldId: "instanceLabel",
    label: "Etichetta dell’istanza",
  },
  {
    method: "post",
    path: `/templates/eservices/${eserviceId}`,
    service: "updateEServiceTemplateInstanceById",
    body: getMockBffApiUpdateEServiceTemplateInstanceSeed(),
    fieldId: "instanceLabel",
    label: "Etichetta dell’istanza",
  },
  {
    method: "post",
    path: `/templates/eservices/${eserviceId}/instanceLabel/update`,
    service: "updateEServiceInstanceLabel",
    body: getMockBffApiEServiceInstanceLabelUpdateSeed(),
    fieldId: "instanceLabel",
    label: "Etichetta dell’istanza",
  },
  {
    method: "post",
    path: `${descriptorPath}/documents/${generateId()}/update`,
    service: "updateEServiceDocumentById",
    body: { prettyName: "Service manual" },
    fieldId: "prettyName",
    label: "Nome documento",
  },
  {
    method: "post",
    path: "/import/eservices",
    service: "importEService",
    body: getMockBffApiFileResource(),
    fieldId: "fileName",
    label: "Nome del file",
  },
] as const;

const detail = "The field contains personal data";
const problem = (fieldId: string) => ({
  type: "about:blank",
  status: 400,
  title: "Personal data rejected",
  detail,
  correlationId: "catalog-correlation",
  errors: [
    {
      code: "001-0079",
      detail,
      fieldId,
      detectedCategories: ["EMAIL_ADDRESS"],
    },
  ],
});
const personalDataRejection = (fieldId: string) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("Bad request", undefined, config, undefined, {
    data: problem(fieldId),
    status: 400,
    statusText: "Bad Request",
    headers: {},
    config,
  });
};
const expectedBody = (userMessage: string) => ({
  type: "about:blank",
  status: 400,
  title: "Personal data rejected",
  detail,
  correlationId: "catalog-correlation",
  errors: [{ code: "001-0079", detail }],
  userMessage,
});

describe.each(routes)(
  "PII presentation $method $path",
  ({ method, path, service, body, fieldId, label }) => {
    it("localizes the rejected field", async () => {
      services.catalogService[service] = vi
        .fn()
        .mockRejectedValue(personalDataRejection(fieldId));

      const res = await request(api)
        [method](`${appBasePath}${path}`)
        .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
        .set("X-Correlation-Id", generateId())
        .set("Accept-Language", "it")
        .send(body);

      const userMessage = `Non puoi inserire un indirizzo email nel campo “${label}”. Modifica il testo e riprova.`;
      expect(res.status).toBe(400);
      expect(res.body).toEqual(expectedBody(userMessage));
    });
  }
);

describe("PII presentation post /eservices/:eServiceId/descriptors/:descriptorId/documents", () => {
  it.each([
    { fieldId: "prettyName", label: "Nome documento" },
    { fieldId: "fileName", label: "Nome del file" },
  ])("localizes the rejected $fieldId", async ({ fieldId, label }) => {
    services.catalogService.createEServiceDocument = vi
      .fn()
      .mockRejectedValue(personalDataRejection(fieldId));

    const res = await request(api)
      .post(`${appBasePath}${descriptorPath}/documents`)
      .set("Authorization", `Bearer ${generateToken(authRole.ADMIN_ROLE)}`)
      .set("X-Correlation-Id", generateId())
      .set("Accept-Language", "it")
      .field("kind", "DOCUMENT")
      .field("prettyName", "Service manual")
      .attach("doc", Buffer.from("content"), {
        filename: "service-manual.pdf",
      });

    const userMessage = `Non puoi inserire un indirizzo email nel campo “${label}”. Modifica il nome del documento o rinomina il file e riprova.`;
    expect(res.status).toBe(400);
    expect(res.body).toEqual(expectedBody(userMessage));
  });
});
