import { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from "axios";
import { bffApi, purposeTemplateApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, clients } from "../../vitest.api.setup.js";

describe("API POST /purposeTemplates/:purposeTemplateId/linkResource", () => {
  const mockPurposeTemplateId = generateId();
  const mockEServiceId = generateId();
  const mockEServiceTemplateId = generateId();

  const mockConcreteLink: purposeTemplateApi.EServiceDescriptorPurposeTemplate =
    {
      purposeTemplateId: mockPurposeTemplateId,
      eserviceId: mockEServiceId,
      descriptorId: generateId(),
      createdAt: new Date().toISOString(),
    };

  const mockTemplateLink: purposeTemplateApi.EServiceTemplateVersionPurposeTemplate =
    {
      purposeTemplateId: mockPurposeTemplateId,
      eserviceTemplateId: mockEServiceTemplateId,
      eserviceTemplateVersionId: generateId(),
      createdAt: new Date().toISOString(),
    };

  beforeEach(() => {
    clients.purposeTemplateProcessClient.linkEServicesToPurposeTemplate = vi
      .fn()
      .mockResolvedValue([mockConcreteLink]);
    clients.purposeTemplateProcessClient.linkEServiceTemplatesToPurposeTemplate =
      vi.fn().mockResolvedValue([mockTemplateLink]);
  });

  const makeRequest = async (
    token: string,
    body: bffApi.LinkableResourceRequest,
    purposeTemplateId: string = mockPurposeTemplateId
  ): Promise<request.Response> =>
    request(api)
      .post(`${appBasePath}/purposeTemplates/${purposeTemplateId}/linkResource`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  it("Should return 200 with ESERVICE resourceKind for concrete link", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, {
      resourceKind: "ESERVICE",
      eserviceId: mockEServiceId,
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ resourceKind: "ESERVICE", ...mockConcreteLink });
    expect(
      clients.purposeTemplateProcessClient.linkEServicesToPurposeTemplate
    ).toHaveBeenCalledTimes(1);
    expect(
      clients.purposeTemplateProcessClient.linkEServicesToPurposeTemplate
    ).toHaveBeenCalledWith(
      { eserviceIds: [mockEServiceId] },
      expect.objectContaining({ params: { id: mockPurposeTemplateId } })
    );
    expect(
      clients.purposeTemplateProcessClient
        .linkEServiceTemplatesToPurposeTemplate
    ).toHaveBeenCalledTimes(0);
  });

  it("Should return 200 with ESERVICE_TEMPLATE resourceKind for template link", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, {
      resourceKind: "ESERVICE_TEMPLATE",
      eserviceTemplateId: mockEServiceTemplateId,
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      resourceKind: "ESERVICE_TEMPLATE",
      ...mockTemplateLink,
    });
    expect(
      clients.purposeTemplateProcessClient
        .linkEServiceTemplatesToPurposeTemplate
    ).toHaveBeenCalledTimes(1);
    expect(
      clients.purposeTemplateProcessClient
        .linkEServiceTemplatesToPurposeTemplate
    ).toHaveBeenCalledWith(
      { eserviceTemplateIds: [mockEServiceTemplateId] },
      expect.objectContaining({ params: { id: mockPurposeTemplateId } })
    );
    expect(
      clients.purposeTemplateProcessClient.linkEServicesToPurposeTemplate
    ).toHaveBeenCalledTimes(0);
  });
  
  it("Should return 400 when the process rejects linking a RECEIVE e-service template", async () => {
    const detail = `E-service template ${mockEServiceTemplateId} is in RECEIVE mode and cannot be linked to a purpose template.`;
    const problem = {
      type: "about:blank",
      title: "Association of e-service templates to purpose template failed",
      status: 400,
      detail,
      correlationId: generateId(),
      errors: [{ code: "015-0029", detail }],
    };
    const upstreamError = new AxiosError(
      undefined,
      undefined,
      undefined,
      undefined,
      {
        status: 400,
        data: problem,
        statusText: "Bad Request",
        config: { headers: new AxiosHeaders() },
        headers: {},
      }
    );
    clients.purposeTemplateProcessClient.linkEServiceTemplatesToPurposeTemplate =
      vi.fn().mockRejectedValue(upstreamError);

    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE), {
      resourceKind: "ESERVICE_TEMPLATE",
      eserviceTemplateId: mockEServiceTemplateId,
    });

    expect(res.status).toBe(400);
    expect(res.body).toEqual(problem);
  });

  it.each([
    { description: "empty body", body: {} },
    {
      description: "missing resourceKind",
      body: { eserviceId: generateId() },
    },
    {
      description: "invalid resourceKind value",
      body: { resourceKind: "UNKNOWN", eserviceId: generateId() },
    },
    {
      description: "ESERVICE without eserviceId",
      body: { resourceKind: "ESERVICE" },
    },
    {
      description: "ESERVICE_TEMPLATE without eserviceTemplateId",
      body: { resourceKind: "ESERVICE_TEMPLATE" },
    },
    {
      description: "ESERVICE with mismatched eserviceTemplateId field",
      body: { resourceKind: "ESERVICE", eserviceTemplateId: generateId() },
    },
    {
      description: "ESERVICE_TEMPLATE with mismatched eserviceId field",
      body: { resourceKind: "ESERVICE_TEMPLATE", eserviceId: generateId() },
    },
    {
      description: "ESERVICE with non-uuid eserviceId",
      body: { resourceKind: "ESERVICE", eserviceId: "invalid" },
    },
    {
      description: "ESERVICE with extra unknown property",
      body: {
        resourceKind: "ESERVICE",
        eserviceId: generateId(),
        extra: "x",
      },
    },
  ])("Should return 400 for $description", async ({ body }) => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(
      token,
      body as unknown as bffApi.LinkableResourceRequest
    );
    expect(res.status).toBe(400);
  });

  it("Should return 400 for invalid purposeTemplateId format", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(
      token,
      { resourceKind: "ESERVICE", eserviceId: mockEServiceId },
      "invalid-uuid"
    );
    expect(res.status).toBe(400);
  });

  it.each([
    { upstreamStatus: 404, description: "purpose template not found" },
    { upstreamStatus: 409, description: "association already exists" },
  ])(
    "Should propagate $upstreamStatus when the process rejects with that status ($description)",
    async ({ upstreamStatus }) => {
      const upstreamError = new AxiosError(
        "upstream error",
        String(upstreamStatus),
        undefined,
        undefined,
        {
          status: upstreamStatus,
          data: {
            type: "about:blank",
            title: "upstream error",
            status: upstreamStatus,
            detail: "upstream error detail",
            correlationId: "test-correlation-id",
            errors: [{ code: "001-9999", detail: "upstream error detail" }],
          },
          statusText: "",
          config: {} as InternalAxiosRequestConfig,
          headers: {},
        }
      );
      clients.purposeTemplateProcessClient.linkEServicesToPurposeTemplate = vi
        .fn()
        .mockRejectedValue(upstreamError);

      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(token, {
        resourceKind: "ESERVICE",
        eserviceId: mockEServiceId,
      });
      expect(res.status).toBe(upstreamStatus);
    }
  );

  it("Should return 500 if the process returns an empty link array (defensive)", async () => {
    clients.purposeTemplateProcessClient.linkEServicesToPurposeTemplate = vi
      .fn()
      .mockResolvedValue([]);

    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, {
      resourceKind: "ESERVICE",
      eserviceId: mockEServiceId,
    });
    expect(res.status).toBe(500);
  });
});
