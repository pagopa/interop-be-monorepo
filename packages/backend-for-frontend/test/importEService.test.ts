import AdmZip from "adm-zip";
import { AxiosError, InternalAxiosRequestConfig } from "axios";
import fs from "fs";
import {
  agreementApi,
  attributeRegistryApi,
  bffApi,
  catalogApi,
  eserviceTemplateApi,
  inAppNotificationApi,
} from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import * as apiUtils from "pagopa-interop-commons";
import {
  createDummyStub,
  getMockAuthData,
  getMockContext,
  getMockDocument,
  getMockedPdfBuffer,
} from "pagopa-interop-commons-test";
import { AuthData } from "pagopa-interop-commons/";
import {
  DescriptorId,
  EServiceId,
  generateId,
  TenantId,
} from "pagopa-interop-models";
import path from "path";
import { describe, expect, it, vi } from "vitest";

import type {
  AuthorizationProcessClient,
  DelegationProcessClient,
  TenantProcessClient,
} from "../src/clients/clientsProvider.js";

import { config } from "../src/config/config.js";
import { ASYNC_EXCHANGE_CALLBACK_INTERFACE_FOLDER } from "../src/config/constants.js";
import { invalidZipStructure } from "../src/model/errors.js";
import { catalogServiceBuilder } from "../src/services/catalogService.js";
import { fileManager, getBffMockContext } from "./utils.js";

describe("importEService", () => {
  const tenantId: TenantId = generateId<TenantId>();
  const baseEService: catalogApi.EService = {
    id: generateId<EServiceId>(),
    name: "mockEService",
    producerId: tenantId,
    description: "mockDescription",
    technology: "REST",
    descriptors: [
      {
        id: generateId<DescriptorId>(),
        version: "3.0.0",
        audience: [],
        voucherLifespan: 1,
        dailyCallsPerConsumer: 2,
        dailyCallsTotal: 2,
        docs: [],
        state: "PUBLISHED",
        agreementApprovalPolicy: "AUTOMATIC",
        serverUrls: [],
        interface: {
          id: "interface-id",
          name: "interface.yaml",
          path: "path/to/interface.yaml",
          contentType: "mockContentType",
          prettyName: "mockPrettyName",
          checksum: "mockChecksum",
          uploadDate: new Date().toISOString(),
        },
        attributes: {
          certified: [],
          verified: [],
          declared: [],
        },
      },
    ],
    mode: "RECEIVE",
    riskAnalysis: [],
  };

  const mockCatalogProcessClient = {
    createEService: vi.fn().mockResolvedValue(baseEService),
    getEServiceById: vi.fn().mockResolvedValue(baseEService),
    updateDraftDescriptor: vi.fn().mockResolvedValue({ id: generateId() }),
    createEServiceDocument: vi.fn().mockResolvedValue(getMockDocument()),
    createRiskAnalysis: vi.fn().mockResolvedValue(undefined),
    deleteEService: vi.fn().mockResolvedValue(undefined),
  } as unknown as catalogApi.CatalogProcessClient;
  const mockTenantProcessClient = createDummyStub<TenantProcessClient>();
  const mockAgreementProcessClient =
    createDummyStub<agreementApi.AgreementProcessClient>();
  const mockAttributeProcessClient =
    createDummyStub<attributeRegistryApi.AttributeProcessClient>();
  const mockAuthorizationClient = createDummyStub<AuthorizationProcessClient>();
  const mockDelegationProcessClient =
    createDummyStub<DelegationProcessClient>();
  const mockEServiceTemplateProcessClient =
    createDummyStub<eserviceTemplateApi.EServiceTemplateProcessClient>();

  const mockInAppNotificationManagerClient =
    createDummyStub<inAppNotificationApi.InAppNotificationManagerClient>();

  const mockPollingFunction = vi.fn(() => Promise.resolve());
  vi.spyOn(apiUtils, "createPollingByCondition").mockImplementation(
    () => mockPollingFunction
  );

  const catalogService = catalogServiceBuilder(
    mockCatalogProcessClient,
    mockTenantProcessClient,
    mockAgreementProcessClient,
    mockAttributeProcessClient,
    mockAuthorizationClient,
    mockDelegationProcessClient,
    mockEServiceTemplateProcessClient,
    mockInAppNotificationManagerClient,
    fileManager,
    config
  );

  const fileResource: bffApi.FileResource = {
    filename: "test.zip",
    url: "/import/folder",
  };

  const zip = new AdmZip();
  const jsonFilename = "configuration.json";

  const configuration = {
    name: "Test EService",
    description: "Descrizione del test EService",
    technology: "REST",
    openapi: "3.0.0",
    servers: [{ url: "https://example.com" }],
    mode: "RECEIVE",
    descriptor: {
      description: "Descrizione del descriptor",
      audience: ["public"],
      voucherLifespan: 30,
      dailyCallsPerConsumer: 1000,
      dailyCallsTotal: 10000,
      agreementApprovalPolicy: "AUTOMATIC",
      docs: [],
      interface: { ...getMockDocument(), path: jsonFilename },
    },
    riskAnalysis: [],
    isSignalHubEnabled: false,
    isConsumerDelegable: false,
    isClientAccessDelegable: false,
  };
  zip.addFile(jsonFilename, Buffer.from(JSON.stringify(configuration)));

  const authData: AuthData = {
    ...getMockAuthData(),
    organizationId: tenantId,
  };
  const bffMockContext = getBffMockContext(getMockContext({ authData }));

  describe("success case", () => {
    it("should import eService from url", async () => {
      const zipPath = path.join(__dirname, "test.zip");
      zip.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);

      const storedBytes = await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );
      expect(storedBytes).toBe(
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`
      );

      const result = await catalogService.importEService(
        fileResource,
        bffMockContext
      );

      expect(result).toEqual({
        id: baseEService.id,
        descriptorId: baseEService.descriptors[0].id,
      });
      fs.unlinkSync(zipPath);
    });

    it("should import eService when the zip has a root folder whose name differs from the file name", async () => {
      const rootFolderName = "myRoot";
      const docPath = "documents/doc1.pdf";

      const configurationWithDoc = {
        ...configuration,
        descriptor: {
          ...configuration.descriptor,
          docs: [{ path: docPath, prettyName: "doc1 prettyName" }],
        },
      };

      const zipWithRootFolder = new AdmZip();
      zipWithRootFolder.addFile(
        `${rootFolderName}/${jsonFilename}`,
        Buffer.from(JSON.stringify(configurationWithDoc))
      );
      zipWithRootFolder.addFile(
        `${rootFolderName}/${docPath}`,
        getMockedPdfBuffer()
      );

      const renamedFileResource: bffApi.FileResource = {
        filename: "myRoot (1).zip",
        url: "/import/folder",
      };

      const zipPath = path.join(__dirname, "test_root.zip");
      zipWithRootFolder.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);

      await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${renamedFileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );

      const result = await catalogService.importEService(
        renamedFileResource,
        bffMockContext
      );

      expect(result).toEqual({
        id: baseEService.id,
        descriptorId: baseEService.descriptors[0].id,
      });
      fs.unlinkSync(zipPath);
    });

    it("should import async exchange configuration and callback interface", async () => {
      const callbackPath = `${ASYNC_EXCHANGE_CALLBACK_INTERFACE_FOLDER}/callback-interface.yaml`;
      const asyncExchangeProperties = {
        responseTime: 60,
        resourceAvailableTime: 120,
        confirmation: true,
        bulk: false,
        maxResultSet: 100,
      };
      const asyncConfiguration = {
        ...configuration,
        asyncExchange: true,
        descriptor: {
          ...configuration.descriptor,
          asyncExchangeProperties,
          asyncExchangeCallbackInterface: {
            prettyName: "Callback interface",
            path: callbackPath,
          },
        },
      };
      const asyncZip = new AdmZip();
      asyncZip.addFile(
        `${ASYNC_EXCHANGE_CALLBACK_INTERFACE_FOLDER}/`,
        Buffer.alloc(0)
      );
      asyncZip.addFile(
        jsonFilename,
        Buffer.from(JSON.stringify(asyncConfiguration))
      );
      asyncZip.addFile(
        callbackPath,
        Buffer.from(
          "openapi: 3.0.0\nservers:\n  - url: http://example.com/callback"
        )
      );
      const zipPath = path.join(__dirname, "test_async.zip");
      asyncZip.writeZip(zipPath);

      await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: fs.readFileSync(zipPath),
        },
        genericLogger
      );

      await catalogService.importEService(fileResource, bffMockContext);

      expect(mockCatalogProcessClient.createEService).toHaveBeenCalledWith(
        expect.objectContaining({
          asyncExchange: true,
        }),
        expect.anything()
      );
      expect(
        mockCatalogProcessClient.updateDraftDescriptor
      ).toHaveBeenCalledWith(
        expect.objectContaining({ asyncExchangeProperties }),
        expect.anything()
      );
      expect(
        mockCatalogProcessClient.createEServiceDocument
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
          prettyName: "Callback interface",
        }),
        expect.anything()
      );
      fs.unlinkSync(zipPath);
    });
  });
  describe("error case", () => {
    it("should throw invalidZipStructure error when file name is not configuration.json", async () => {
      const zip = new AdmZip();
      const jsonFilename = "invalid_file.json";
      zip.addFile(jsonFilename, Buffer.from(JSON.stringify(configuration)));
      const zipPath = path.join(__dirname, "test.zip");
      zip.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);

      const storedBytes = await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );
      expect(storedBytes).toBe(
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`
      );

      await expect(
        catalogService.importEService(fileResource, bffMockContext)
      ).rejects.toThrowError(
        invalidZipStructure("Error reading configuration.json")
      );
      fs.unlinkSync(zipPath);
    });
    it("should throw invalidZipStructure when configuration.json is malformed", async () => {
      const malformedConfiguration = JSON.stringify({
        name: "Test EService",
      });

      const zip = new AdmZip();
      zip.addFile("configuration.json", Buffer.from(malformedConfiguration));
      const zipPath = path.join(__dirname, "test.zip");
      zip.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);

      const storedBytes = await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );
      expect(storedBytes).toBe(
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`
      );

      await expect(
        catalogService.importEService(fileResource, bffMockContext)
      ).rejects.toThrowError(
        invalidZipStructure("Error decoding configuration.json")
      );
      fs.unlinkSync(zipPath);
    });
    it("should should throw invalidZipStructure when some docs are undefined", async () => {
      const configuration = {
        name: "Test EService",
        description: "Descrizione del test EService",
        technology: "REST",
        openapi: "3.0.0",
        servers: [],
        mode: "RECEIVE",
        descriptor: {
          description: "Descrizione del descriptor",
          audience: ["public"],
          voucherLifespan: 30,
          dailyCallsPerConsumer: 1000,
          dailyCallsTotal: 10000,
          agreementApprovalPolicy: "AUTOMATIC",
          docs: [
            { path: "invalid path", prettyName: "invalid path prettyName" },
          ],
          interface: { ...getMockDocument(), path: jsonFilename },
        },
        riskAnalysis: [],
        isSignalHubEnabled: false,
        isConsumerDelegable: false,
        isClientAccessDelegable: false,
      };
      zip.addFile(jsonFilename, Buffer.from(JSON.stringify(configuration)));

      const zipPath = path.join(__dirname, "test.zip");
      zip.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);
      const storedBytes = await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );
      expect(storedBytes).toBe(
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`
      );

      await expect(
        catalogService.importEService(fileResource, bffMockContext)
      ).rejects.toThrowError(invalidZipStructure("Error reading docs"));
      fs.unlinkSync(zipPath);
    });
    it("should should throw invalidZipStructure when error during interface reading", async () => {
      const configuration = {
        name: "Test EService",
        description: "Descrizione del test EService",
        technology: "REST",
        openapi: "3.0.0",
        servers: [],
        mode: "RECEIVE",
        descriptor: {
          description: "Descrizione del descriptor",
          audience: ["public"],
          voucherLifespan: 30,
          dailyCallsPerConsumer: 1000,
          dailyCallsTotal: 10000,
          agreementApprovalPolicy: "AUTOMATIC",
          docs: [],
          interface: {
            ...getMockDocument(),
            path: "invalid interface path",
          },
        },
        riskAnalysis: [],
        isSignalHubEnabled: false,
        isConsumerDelegable: false,
        isClientAccessDelegable: false,
      };
      zip.addFile(jsonFilename, Buffer.from(JSON.stringify(configuration)));

      const zipPath = path.join(__dirname, "test.zip");
      zip.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);
      const storedBytes = await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );
      expect(storedBytes).toBe(
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`
      );

      await expect(
        catalogService.importEService(fileResource, bffMockContext)
      ).rejects.toThrowError(invalidZipStructure("Error reading interface"));
      fs.unlinkSync(zipPath);
    });
    it("should should throw invalidZipStructure when more than one file in zip is present", async () => {
      const secondFilename = "second file name";
      zip.addFile(jsonFilename, Buffer.from(JSON.stringify(configuration)));
      zip.addFile(secondFilename, Buffer.from("Second file"));

      const zipPath = path.join(__dirname, "test.zip");
      zip.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);
      const storedBytes = await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${fileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );
      expect(storedBytes).toBe(
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`
      );

      await expect(
        catalogService.importEService(fileResource, bffMockContext)
      ).rejects.toThrowError(
        invalidZipStructure(`Not allowed files found: ${secondFilename}`)
      );
      fs.unlinkSync(zipPath);
    });
    it("should delete created eservice and re-throw error when createRiskAnalysis fails", async () => {
      const configurationWithRiskAnalysis = {
        ...configuration,
        riskAnalysis: [
          {
            name: "expired risk analysis",
            riskAnalysisForm: {
              version: "1.0",
              singleAnswers: [
                { key: "purpose", value: "INSTITUTIONAL" },
                {
                  key: "institutionalPurpose",
                  value: "MyPurpose",
                },
                {
                  key: "personalDataTypes",
                  value: "OTHER",
                },
                {
                  key: "otherPersonalDataTypes",
                  value: "MyData",
                },
                { key: "legalBasis", value: "LEGAL_OBLIGATION" },
                {
                  key: "legalObligationReference",
                  value: "MyReference",
                },
                { key: "knowsDataQuantity", value: "NO" },
                {
                  key: "deliveryMethod",
                  value: "CLEARTEXT",
                },
                {
                  key: "doneDpia",
                  value: "NO",
                },
                {
                  key: "ppiIsTenantManager",
                  value: "YES",
                },
                {
                  key: "doesUseThirdPartyData",
                  value: "NO",
                },
                {
                  key: "usesThirdPartyData",
                  value: "NO",
                },
              ],
              multiAnswers: [],
            },
          },
        ],
      };

      const zipWithRa = new AdmZip();
      zipWithRa.addFile(
        jsonFilename,
        Buffer.from(JSON.stringify(configurationWithRiskAnalysis))
      );

      const zipPath = path.join(__dirname, "test_ra.zip");
      zipWithRa.writeZip(zipPath);

      const zipContent = fs.readFileSync(zipPath);

      const raFileResource: bffApi.FileResource = {
        filename: "test_ra.zip",
        url: "/import/folder",
      };

      await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: `${config.importEservicePath}`,
          resourceId: `${tenantId}`,
          name: `${raFileResource.filename}`,
          content: zipContent,
        },
        genericLogger
      );

      const riskAnalysisError = new AxiosError(
        "Risk analysis validation failed",
        "400",
        undefined,
        undefined,
        {
          status: 400,
          data: {
            type: "about:blank",
            title: "Risk analysis validation failed",
            status: 400,
            detail:
              "Risk analysis validation failed. Reasons: [Ruleset version 1.0 for tenant kind GSP has expired]",
            correlationId: "test-correlation-id",
            errors: [
              {
                code: "001-0019",
                detail:
                  "Risk analysis validation failed. Reasons: [Ruleset version 1.0 for tenant kind GSP has expired]",
              },
            ],
          },
          statusText: "Bad Request",
          config: {} as InternalAxiosRequestConfig,
          headers: {},
        }
      );

      const mockCreateRiskAnalysis = vi
        .fn()
        .mockRejectedValue(riskAnalysisError);
      const mockDeleteEService = vi.fn().mockResolvedValue(undefined);

      mockCatalogProcessClient.createRiskAnalysis = mockCreateRiskAnalysis;
      mockCatalogProcessClient.deleteEService = mockDeleteEService;

      await expect(
        catalogService.importEService(raFileResource, bffMockContext)
      ).rejects.toThrowError(riskAnalysisError);

      expect(mockDeleteEService).toHaveBeenCalledWith(undefined, {
        headers: bffMockContext.headers,
        params: {
          eServiceId: baseEService.id,
        },
      });

      fs.unlinkSync(zipPath);
    });
  });
  describe("personal data rejection", () => {
    const storeConfiguration = async (
      filename: string,
      content: unknown
    ): Promise<bffApi.FileResource> => {
      const zip = new AdmZip();
      zip.addFile(jsonFilename, Buffer.from(JSON.stringify(content)));
      await fileManager.storeBytes(
        {
          bucket: config.importEserviceContainer,
          path: config.importEservicePath,
          resourceId: tenantId,
          name: filename,
          content: zip.toBuffer(),
        },
        genericLogger
      );
      return { filename, url: "/import/folder" };
    };

    const personalDataRejection = (fieldId: string): AxiosError =>
      new AxiosError("Personal data rejected", "400", undefined, undefined, {
        status: 400,
        data: {
          type: "about:blank",
          title: "Personal data rejected",
          status: 400,
          detail: "The field contains personal data",
          correlationId: "test-correlation-id",
          errors: [
            {
              code: "001-0079",
              detail: "The field contains personal data",
              fieldId,
              detectedCategories: ["EMAIL_ADDRESS"],
            },
          ],
        },
        statusText: "Bad Request",
        config: {} as InternalAxiosRequestConfig,
        headers: {},
      });

    it("prefixes the fieldIds rejected while creating a risk analysis", async () => {
      const resource = await storeConfiguration("pii_risk_analysis.zip", {
        ...configuration,
        riskAnalysis: [
          {
            name: "Risk analysis",
            riskAnalysisForm: {
              version: "3.0",
              singleAnswers: [],
              multiAnswers: [],
            },
          },
        ],
      });
      mockCatalogProcessClient.createRiskAnalysis = vi
        .fn()
        .mockRejectedValue(personalDataRejection("name"));
      mockCatalogProcessClient.deleteEService = vi
        .fn()
        .mockResolvedValue(undefined);

      await expect(
        catalogService.importEService(resource, bffMockContext)
      ).rejects.toMatchObject({
        response: { data: { errors: [{ fieldId: "riskAnalysis.name" }] } },
      });
      expect(mockCatalogProcessClient.deleteEService).toHaveBeenCalledOnce();
    });
  });
});
