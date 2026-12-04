import { agreementApi } from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import {
  getMockWithMetadata,
  getMockedApiAgreement,
} from "pagopa-interop-commons-test";
import { AgreementId, generateId, unsafeBrandId } from "pagopa-interop-models";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { PagoPAInteropBeClients } from "../../../src/clients/clientsProvider.js";
import { config } from "../../../src/config/config.js";
import {
  agreementContractNotFound,
  agreementContractNotReady,
} from "../../../src/model/errors.js";
import { DownloadedDocument } from "../../../src/utils/fileDownload.js";
import {
  agreementService,
  expectApiClientGetToHaveBeenCalledWith,
  fileManager,
  mockInteropBeClients,
} from "../../integrationUtils.js";
import { getMockM2MAdminAppContext } from "../../mockUtils.js";
import { expectDownloadedDocumentToBeEqual } from "../../multipartTestUtils.js";

describe("downloadAgreementConsumerContract", () => {
  const unsignedContractFileContent =
    "This is a mock unsigned contract file content.";
  const signedContractFileContent =
    "This is a mock signed contract file content.";

  const mockUnsignedContractId = generateId();
  const mockSignedContractId = generateId();
  const mockUnsignedContractName = "contract.pdf";
  const mockSignedContractName = "contract-signed.pdf";

  const mockUnsignedContract: agreementApi.Document = {
    id: mockUnsignedContractId,
    name: mockUnsignedContractName,
    path: `${config.agreementConsumerContractsPath}/${mockUnsignedContractId}/${mockUnsignedContractName}`,
    contentType: "application/pdf",
    prettyName: "Contratto",
    createdAt: new Date().toISOString(),
  };

  const mockSignedContract: agreementApi.SignedDocument = {
    id: mockSignedContractId,
    name: mockSignedContractName,
    path: `${config.agreementConsumerContractsPath}/${mockSignedContractId}/${mockSignedContractName}`,
    contentType: "application/pdf",
    prettyName: "Contratto firmato",
    createdAt: new Date().toISOString(),
  };

  const mockAgreement: agreementApi.Agreement = {
    ...getMockedApiAgreement({ contract: mockUnsignedContract }),
    signedContract: mockSignedContract,
  };
  const mockAgreementId = unsafeBrandId<AgreementId>(mockAgreement.id);

  const mockAgreementProcessResponse = getMockWithMetadata(mockAgreement);
  const mockGetAgreementById = vi
    .fn()
    .mockResolvedValue(mockAgreementProcessResponse);

  mockInteropBeClients.agreementProcessClient = {
    getAgreementById: mockGetAgreementById,
  } as unknown as PagoPAInteropBeClients["agreementProcessClient"];

  beforeEach(() => {
    mockGetAgreementById.mockClear();
  });

  it("Should succeed, perform API clients calls, and retrieve the signed contract file", async () => {
    await fileManager.storeBytes(
      {
        bucket: config.agreementConsumerDocumentsContainer,
        path: config.agreementConsumerContractsPath,
        resourceId: mockUnsignedContract.id,
        name: mockUnsignedContract.name,
        content: Buffer.from(unsignedContractFileContent),
      },
      genericLogger
    );

    await fileManager.storeBytes(
      {
        bucket: config.agreementConsumerSignedDocumentsContainer,
        path: config.agreementConsumerContractsPath,
        resourceId: mockSignedContract.id,
        name: mockSignedContract.name,
        content: Buffer.from(signedContractFileContent),
      },
      genericLogger
    );

    expect(
      await fileManager.listFiles(
        config.agreementConsumerDocumentsContainer,
        genericLogger
      )
    ).toContain(mockUnsignedContract.path);
    expect(
      await fileManager.listFiles(
        config.agreementConsumerSignedDocumentsContainer,
        genericLogger
      )
    ).toContain(mockSignedContract.path);

    const result = await agreementService.downloadAgreementConsumerContract(
      mockAgreementId,
      getMockM2MAdminAppContext()
    );

    const expectedServiceResponse: DownloadedDocument = {
      id: mockSignedContract.id,
      file: new File(
        [Buffer.from(signedContractFileContent)],
        mockSignedContract.name,
        {
          type: mockSignedContract.contentType,
        }
      ),
      prettyName: mockSignedContract.prettyName,
    };
    await expectDownloadedDocumentToBeEqual(result, expectedServiceResponse);
    expectApiClientGetToHaveBeenCalledWith({
      mockGet: mockInteropBeClients.agreementProcessClient.getAgreementById,
      params: { agreementId: mockAgreementId },
    });
  });

  it("should throw agreementContractNotFound error if only the unsigned contract is available and the agreement is not active", async () => {
    mockGetAgreementById.mockResolvedValueOnce(
      getMockWithMetadata({
        ...mockAgreement,
        state: agreementApi.AgreementState.Values.DRAFT,
        signedContract: undefined,
      })
    );

    await expect(
      agreementService.downloadAgreementConsumerContract(
        mockAgreementId,
        getMockM2MAdminAppContext()
      )
    ).rejects.toThrow(agreementContractNotFound(mockAgreementId));
  });

  it.each([
    agreementApi.AgreementState.Values.ACTIVE,
    agreementApi.AgreementState.Values.SUSPENDED,
    agreementApi.AgreementState.Values.ARCHIVED,
  ])(
    "should throw agreementContractNotReady error if the agreement is %s and only the unsigned contract is available",
    async (state) => {
      mockGetAgreementById.mockResolvedValueOnce(
        getMockWithMetadata({
          ...mockAgreement,
          state,
          signedContract: undefined,
        })
      );

      await expect(
        agreementService.downloadAgreementConsumerContract(
          mockAgreementId,
          getMockM2MAdminAppContext()
        )
      ).rejects.toThrow(agreementContractNotReady(mockAgreementId));
    }
  );
});
