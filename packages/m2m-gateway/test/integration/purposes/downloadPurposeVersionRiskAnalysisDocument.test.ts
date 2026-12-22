import { purposeApi } from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import {
  getMockedApiPurpose,
  getMockedApiPurposeVersion,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  generateId,
  PurposeVersionId,
  unsafeBrandId,
} from "pagopa-interop-models";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { PagoPAInteropBeClients } from "../../../src/clients/clientsProvider.js";
import { config } from "../../../src/config/config.js";
import {
  purposeVersionDocumentNotFound,
  purposeVersionDocumentNotReady,
  purposeVersionNotFound,
} from "../../../src/model/errors.js";
import {
  expectApiClientGetToHaveBeenCalledWith,
  fileManager,
  mockInteropBeClients,
  purposeService,
} from "../../integrationUtils.js";
import { getMockM2MAdminAppContext } from "../../mockUtils.js";
import { expectDownloadedDocumentToBeEqual } from "../../multipartTestUtils.js";

describe("downloadPurposeVersionRiskAnalysisDocument", () => {
  const unsignedRiskAnalysisFileContent = `This is a mock unsigned file content for testing purposes.
It simulates the content of an unsigned Purpose version document file.
On multiple lines.`;
  const signedRiskAnalysisFileContent = `This is a mock signed file content for testing purposes.
It simulates the content of a signed Purpose version document file.
On multiple lines.`;

  const mockFileName = "riskAnalysis.txt";
  const mockSignedFileName = "riskAnalysis-signed.txt";

  const mockRiskAnalysisId = generateId();
  const mockSignedRiskAnalysisId = generateId();
  const mockPurposeVersionDocument: purposeApi.PurposeVersionDocument = {
    id: mockRiskAnalysisId,
    contentType: "text/plain",
    path: `${config.riskAnalysisDocumentsPath}/${mockRiskAnalysisId}/${mockFileName}`,
    createdAt: new Date().toISOString(),
  };

  const mockSignedPurposeVersionDocument: purposeApi.PurposeVersionSignedDocument =
    {
      id: mockSignedRiskAnalysisId,
      contentType: "text/plain",
      path: `${config.riskAnalysisDocumentsPath}/${mockSignedRiskAnalysisId}/${mockSignedFileName}`,
      createdAt: new Date().toISOString(),
    };

  const mockApiPurposeVersion: purposeApi.PurposeVersion = {
    ...getMockedApiPurposeVersion({
      riskAnalysis: mockPurposeVersionDocument,
    }),
    signedContract: mockSignedPurposeVersionDocument,
  };

  const mockPurposeProcessResponse = getMockWithMetadata(
    getMockedApiPurpose({
      versions: [mockApiPurposeVersion],
    })
  );
  const mockGetPurpose = vi.fn().mockResolvedValue(mockPurposeProcessResponse);
  const mockGetRiskAnalysisSignedDocument = vi
    .fn()
    .mockResolvedValue(getMockWithMetadata(mockSignedPurposeVersionDocument));

  mockInteropBeClients.purposeProcessClient = {
    getPurpose: mockGetPurpose,
    getRiskAnalysisSignedDocument: mockGetRiskAnalysisSignedDocument,
  } as unknown as PagoPAInteropBeClients["purposeProcessClient"];

  beforeEach(() => {
    // Clear mock counters and call information before each test
    mockGetPurpose.mockClear();
    mockGetRiskAnalysisSignedDocument.mockClear();
  });

  it("Should succeed, perform API clients calls, and retrieve the signed file", async () => {
    await fileManager.storeBytes(
      {
        bucket: config.riskAnalysisDocumentsContainer,
        path: config.riskAnalysisDocumentsPath,
        resourceId: mockRiskAnalysisId,
        name: mockFileName,
        content: Buffer.from(unsignedRiskAnalysisFileContent),
      },
      genericLogger
    );

    await fileManager.storeBytes(
      {
        bucket: config.purposeRiskAnalysisSignedDocumentsContainer,
        path: config.riskAnalysisDocumentsPath,
        resourceId: mockSignedRiskAnalysisId,
        name: mockSignedFileName,
        content: Buffer.from(signedRiskAnalysisFileContent),
      },
      genericLogger
    );

    expect(
      await fileManager.listFiles(
        config.riskAnalysisDocumentsContainer,
        genericLogger
      )
    ).toContain(mockPurposeVersionDocument.path);
    expect(
      await fileManager.listFiles(
        config.purposeRiskAnalysisSignedDocumentsContainer,
        genericLogger
      )
    ).toContain(mockSignedPurposeVersionDocument.path);

    const result =
      await purposeService.downloadPurposeVersionRiskAnalysisDocument(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id),
        getMockM2MAdminAppContext()
      );

    const expectedServiceResponse = {
      id: mockSignedRiskAnalysisId,
      file: new File(
        [Buffer.from(signedRiskAnalysisFileContent)],
        mockSignedFileName,
        {
          type: mockSignedPurposeVersionDocument.contentType,
        }
      ),
      prettyName: undefined,
    };

    await expectDownloadedDocumentToBeEqual(result, expectedServiceResponse);
    expectApiClientGetToHaveBeenCalledWith({
      mockGet: mockInteropBeClients.purposeProcessClient.getPurpose,
      params: { id: mockPurposeProcessResponse.data.id },
    });
    expectApiClientGetToHaveBeenCalledWith({
      mockGet:
        mockInteropBeClients.purposeProcessClient.getRiskAnalysisSignedDocument,
      params: {
        purposeId: mockPurposeProcessResponse.data.id,
        versionId: mockApiPurposeVersion.id,
        documentId: mockSignedPurposeVersionDocument.id,
      },
    });
  });

  it("Should throw purposeVersionNotFound in case the returned purpose has no version with the given id", async () => {
    const nonExistingVersionId = generateId<PurposeVersionId>();
    await expect(
      purposeService.downloadPurposeVersionRiskAnalysisDocument(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        nonExistingVersionId,
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(
      purposeVersionNotFound(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        nonExistingVersionId
      )
    );
  });

  it("Should throw purposeVersionDocumentNotFound in case the returned purpose version has only the unsigned risk analysis and is in DRAFT state", async () => {
    mockGetPurpose.mockResolvedValueOnce({
      ...mockPurposeProcessResponse,
      data: {
        ...mockPurposeProcessResponse.data,
        versions: [
          {
            ...mockApiPurposeVersion,
            state: "DRAFT",
            riskAnalysis: mockPurposeVersionDocument,
            signedContract: undefined,
          },
        ],
      },
    });
    await expect(
      purposeService.downloadPurposeVersionRiskAnalysisDocument(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id),
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(
      purposeVersionDocumentNotFound(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id)
      )
    );
  });

  it("Should throw purposeVersionDocumentNotReady in case the returned purpose version is ACTIVE but has only the unsigned risk analysis", async () => {
    mockGetPurpose.mockResolvedValueOnce({
      ...mockPurposeProcessResponse,
      data: {
        ...mockPurposeProcessResponse.data,
        versions: [
          {
            ...mockApiPurposeVersion,
            state: "ACTIVE",
            riskAnalysis: mockPurposeVersionDocument,
            signedContract: undefined,
          },
        ],
      },
    });
    await expect(
      purposeService.downloadPurposeVersionRiskAnalysisDocument(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id),
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(
      purposeVersionDocumentNotReady(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id)
      )
    );
  });

  it("Should throw purposeVersionDocumentNotReady in case the returned purpose version is SUSPENDED but has only the unsigned risk analysis", async () => {
    mockGetPurpose.mockResolvedValueOnce({
      ...mockPurposeProcessResponse,
      data: {
        ...mockPurposeProcessResponse.data,
        versions: [
          {
            ...mockApiPurposeVersion,
            state: "SUSPENDED",
            riskAnalysis: mockPurposeVersionDocument,
            signedContract: undefined,
          },
        ],
      },
    });
    await expect(
      purposeService.downloadPurposeVersionRiskAnalysisDocument(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id),
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrowError(
      purposeVersionDocumentNotReady(
        unsafeBrandId(mockPurposeProcessResponse.data.id),
        unsafeBrandId(mockApiPurposeVersion.id)
      )
    );
  });
});
