import { AxiosError, AxiosHeaders } from "axios";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import {
  getMockedApiEservice,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  pollingMaxRetriesExceeded,
  unsafeBrandId,
} from "pagopa-interop-models";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { PagoPAInteropBeClients } from "../../../src/clients/clientsProvider.js";
import { config } from "../../../src/config/config.js";
import { missingMetadata } from "../../../src/model/errors.js";
import {
  expectApiClientGetToHaveBeenCalledWith,
  expectApiClientGetToHaveBeenNthCalledWith,
  expectApiClientPostToHaveBeenCalledWith,
  mockInteropBeClients,
  mockPollingResponse,
  eserviceService,
} from "../../integrationUtils.js";
import {
  getMockM2MAdminAppContext,
  testToM2mGatewayApiEService,
} from "../../mockUtils.js";

describe("updatePublishedEServiceDescription", () => {
  const mockEService = getMockedApiEservice();
  const mockEServiceProcessGetResponse = getMockWithMetadata(mockEService);

  const mockSeed: m2mGatewayApiV3.EServiceDescriptionUpdateSeed = {
    description: "updated description",
  };

  const mockUpdateEServiceDescription = vi
    .fn()
    .mockResolvedValue(mockEServiceProcessGetResponse);
  const mockGetEService = vi.fn(
    mockPollingResponse(mockEServiceProcessGetResponse, 2)
  );

  mockInteropBeClients.catalogProcessClient = {
    getEServiceById: mockGetEService,
    updateEServiceDescription: mockUpdateEServiceDescription,
  } as unknown as PagoPAInteropBeClients["catalogProcessClient"];

  beforeEach(() => {
    mockUpdateEServiceDescription.mockClear();
    mockGetEService.mockClear();
  });

  it.each([400, 500])(
    "does not poll after Catalog prevention failure %s",
    async (status) => {
      const config = { headers: new AxiosHeaders() };
      const detail =
        status === 400
          ? "The description contains personal data"
          : "Personal data prevention is unavailable";
      const problem = {
        type: "about:blank",
        status,
        title: "Prevention failure",
        detail,
        errors: [{ code: status === 400 ? "001-0079" : "001-0079", detail }],
      };
      const error = new AxiosError(
        "Catalog request failed",
        undefined,
        config,
        undefined,
        { data: problem, status, statusText: "Failure", headers: {}, config }
      );
      mockUpdateEServiceDescription.mockRejectedValueOnce(error);
      await expect(
        eserviceService.updatePublishedEServiceDescription(
          unsafeBrandId(mockEService.id),
          mockSeed,
          getMockM2MAdminAppContext()
        )
      ).rejects.toBe(error);
      expect(mockUpdateEServiceDescription).toHaveBeenCalledOnce();
      expect(mockGetEService).not.toHaveBeenCalled();
    }
  );

  it("preserves structured Catalog rejection and never starts polling", async () => {
    const detail = "The description contains personal data";
    const problem = {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail,
      errors: [
        {
          code: "001-0079",
          detail,
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
        },
      ],
    };
    const original = structuredClone(problem);
    const config = { headers: new AxiosHeaders() };
    const error = new AxiosError(
      "Catalog request failed",
      undefined,
      config,
      undefined,
      { data: problem, status: 400, statusText: "Failure", headers: {}, config }
    );
    mockUpdateEServiceDescription.mockRejectedValueOnce(error);
    await expect(
      eserviceService.updatePublishedEServiceDescription(
        unsafeBrandId(mockEService.id),
        mockSeed,
        getMockM2MAdminAppContext()
      )
    ).rejects.toBe(error);
    expect(mockUpdateEServiceDescription).toHaveBeenCalledOnce();
    expect(mockGetEService).not.toHaveBeenCalled();
    expect(problem).toEqual(original);
    expect(problem.errors).toEqual([
      {
        code: "001-0079",
        detail: "The description contains personal data",
        fieldId: "description",
        detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
      },
    ]);
  });

  it("Should succeed and perform service calls", async () => {
    const result = await eserviceService.updatePublishedEServiceDescription(
      unsafeBrandId(mockEService.id),
      mockSeed,
      getMockM2MAdminAppContext()
    );

    const expectedM2MEService: m2mGatewayApiV3.EService =
      testToM2mGatewayApiEService(mockEService);

    expect(result).toStrictEqual(expectedM2MEService);
    expectApiClientPostToHaveBeenCalledWith({
      mockPost:
        mockInteropBeClients.catalogProcessClient.updateEServiceDescription,
      params: {
        eServiceId: mockEService.id,
      },
      body: mockSeed,
    });
    expectApiClientGetToHaveBeenCalledWith({
      mockGet: mockInteropBeClients.catalogProcessClient.getEServiceById,
      params: { eServiceId: expectedM2MEService.id },
    });
    expectApiClientGetToHaveBeenNthCalledWith({
      nthCall: 2,
      mockGet: mockInteropBeClients.catalogProcessClient.getEServiceById,
      params: { eServiceId: expectedM2MEService.id },
    });
    expect(
      mockInteropBeClients.catalogProcessClient.getEServiceById
    ).toHaveBeenCalledTimes(2);
  });

  it("Should throw missingMetadata in case the eservice returned by the PATCH call has no metadata", async () => {
    mockUpdateEServiceDescription.mockResolvedValueOnce({
      ...mockEServiceProcessGetResponse,
      metadata: undefined,
    });

    await expect(
      eserviceService.updatePublishedEServiceDescription(
        unsafeBrandId(mockEService.id),
        mockSeed,
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(missingMetadata());
  });

  it("Should throw missingMetadata in case the eservice returned by the polling GET call has no metadata", async () => {
    mockGetEService.mockResolvedValueOnce({
      ...mockEServiceProcessGetResponse,
      metadata: undefined,
    });

    await expect(
      eserviceService.updatePublishedEServiceDescription(
        unsafeBrandId(mockEService.id),
        mockSeed,
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(missingMetadata());
  });

  it("Should throw pollingMaxRetriesExceeded in case of polling max attempts", async () => {
    mockGetEService.mockImplementation(
      mockPollingResponse(
        mockEServiceProcessGetResponse,
        config.defaultPollingMaxRetries + 1
      )
    );

    await expect(
      eserviceService.updatePublishedEServiceDescription(
        unsafeBrandId(mockEService.id),
        mockSeed,
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(
      pollingMaxRetriesExceeded(
        config.defaultPollingMaxRetries,
        config.defaultPollingRetryDelay
      )
    );
    expect(mockGetEService).toHaveBeenCalledTimes(
      config.defaultPollingMaxRetries
    );
  });
});
