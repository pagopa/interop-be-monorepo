import fs from "fs/promises";
import { catalogApi } from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import {
  decodeProtobufPayload,
  getMockAuthData,
  getMockContext,
  getMockDelegation,
  getMockDescriptor,
  getMockDocument,
  getMockEService,
  getMockEServiceTemplate,
  getMockEServiceTemplateVersion,
} from "pagopa-interop-commons-test";
import {
  delegationKind,
  delegationState,
  Descriptor,
  DescriptorId,
  descriptorState,
  DescriptorState,
  Document,
  EService,
  EServiceDescriptorInterfaceAddedV2,
  EServiceId,
  EServiceTemplate,
  EServiceTemplateId,
  EServiceTemplateVersion,
  EServiceTemplateVersionId,
  eserviceTemplateVersionState,
  generateId,
  invalidInterfaceData,
  invalidServerUrl,
  operationForbidden,
  Technology,
  TenantId,
} from "pagopa-interop-models";
import path from "path";
import { fileURLToPath } from "url";
import { expect, describe, it, vi, afterAll, beforeAll } from "vitest";

import { config } from "../../src/config/config.js";
import {
  eServiceDescriptorNotFound,
  eserviceInterfaceDataNotValid,
  eServiceNotAnInstance,
  eServiceNotFound,
  eserviceTemplateInterfaceTechnologyMismatch,
  eserviceTemplateInterfaceNotFound,
  eServiceTemplateNotFound,
} from "../../src/model/domain/errors.js";
import {
  catalogService,
  addOneEService,
  addOneEServiceTemplate,
  fileManager,
  addOneDelegation,
  readLastEserviceEvent,
} from "../integrationUtils.js";

const readFileContent = async (fileName: string): Promise<string> => {
  const filename = fileURLToPath(import.meta.url);
  const dirname = path.dirname(filename);
  const filePath = `./../resources/${fileName}`;

  const fileContent = await fs.readFile(`${dirname}/${filePath}`);
  return fileContent.toString();
};

const initEserviceTemplateInstance = async (
  eserviceDescriptorState: DescriptorState,
  technology?: Technology,
  interfaceDoc?: {
    doc: Document;
    content: string;
  }
): Promise<{
  eservice: EService;
  descriptor: Descriptor;
  template: EServiceTemplate;
}> => {
  const interfacePath = interfaceDoc
    ? await fileManager.storeBytes(
        {
          bucket: config.s3Bucket,
          path: interfaceDoc.doc.path,
          resourceId: interfaceDoc.doc.id,
          name: interfaceDoc.doc.name,
          content: Buffer.from(interfaceDoc.content),
        },
        genericLogger
      )
    : undefined;

  const mockEserviceTemplateVersion: EServiceTemplateVersion = {
    ...getMockEServiceTemplateVersion(
      generateId<EServiceTemplateVersionId>(),
      eserviceTemplateVersionState.published
    ),
    interface:
      interfaceDoc?.doc && interfacePath
        ? { ...interfaceDoc.doc, path: interfacePath }
        : undefined,
  };

  const mockEServiceTemplate = {
    ...getMockEServiceTemplate(
      generateId<EServiceTemplateId>(),
      generateId<TenantId>(),
      [mockEserviceTemplateVersion]
    ),
    interface: interfaceDoc,
    technology: technology || "Rest",
  };

  const mockDescriptor = {
    ...getMockDescriptor(eserviceDescriptorState),
    templateVersionRef: {
      id: mockEServiceTemplate.versions[0].id,
    },
  };

  const mockEService: EService = {
    ...getMockEService(),
    descriptors: [mockDescriptor],
    technology: technology || "Rest",
    templateId: mockEServiceTemplate.id,
  };

  await addOneEService(mockEService);
  await addOneEServiceTemplate(mockEServiceTemplate);

  return {
    eservice: mockEService,
    descriptor: mockDescriptor,
    template: mockEServiceTemplate,
  };
};

describe("addEServiceTemplateInstanceInterface", () => {
  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date());
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  describe("Invalid data input (Rest/Soap)", () => {
    it("should throw an eserviceTemplateInterfaceTechnologyMismatch when adding a SOAP interface to a REST template instance", async () => {
      const interfaceDocumentFile = {
        ...getMockDocument(),
        name: "test.openapi.3.0.2.yaml",
        contentType: "yaml",
        path: `${config.eserviceDocumentsPath}`,
      };

      const { eservice, descriptor, template } =
        await initEserviceTemplateInstance(descriptorState.draft, "Rest", {
          doc: interfaceDocumentFile,
          content: await readFileContent("test.openapi.3.0.2.yaml"),
        });

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eservice.id,
          descriptor.id,
          "Soap",
          {
            serverUrls: [{ url: "https://soap.server.com" }],
          },
          getMockContext({ authData: getMockAuthData(eservice.producerId) })
        )
      ).rejects.toThrow(
        eserviceTemplateInterfaceTechnologyMismatch(template.id, "Rest", "Soap")
      );
    });

    it("should throw an eserviceTemplateInterfaceTechnologyMismatch when adding a REST interface to a SOAP template instance", async () => {
      const interfaceDocumentFile = {
        ...getMockDocument(),
        name: "interface-test.wsdl",
        contentType: "wsdl",
        path: `${config.eserviceDocumentsPath}`,
      };

      const { eservice, descriptor, template } =
        await initEserviceTemplateInstance(descriptorState.draft, "Soap", {
          doc: interfaceDocumentFile,
          content: await readFileContent("interface-test.wsdl"),
        });

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eservice.id,
          descriptor.id,
          "Rest",
          {
            contactName: "John Doe",
            contactEmail: "john.doe@example.com",
            serverUrls: [{ url: "https://rest.server.com" }],
          },
          getMockContext({ authData: getMockAuthData(eservice.producerId) })
        )
      ).rejects.toThrow(
        eserviceTemplateInterfaceTechnologyMismatch(template.id, "Soap", "Rest")
      );
    });

    it("should throw an eServiceNotFound if the e-service does not exist", async () => {
      const eserviceId = generateId<EServiceId>();
      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          generateId(),
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [{ url: "https://fun.tester.server.com" }],
          },
          getMockContext({ authData: getMockAuthData() })
        )
      ).rejects.toThrow(eServiceNotFound(eserviceId));
    });

    it("should throw an eServiceDescriptorNotFound if descriptor doesn't exist", async () => {
      const mockEserviceTemplateVersion = getMockEServiceTemplateVersion();
      const mockEServiceTemplate = getMockEServiceTemplate(
        generateId<EServiceTemplateId>(),
        generateId<TenantId>(),
        [mockEserviceTemplateVersion]
      );
      const mockEService: EService = getMockEService();
      await addOneEService(mockEService);
      await addOneEServiceTemplate(mockEServiceTemplate);

      const invalidDescriptorId = generateId<DescriptorId>();
      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          mockEService.id,
          invalidDescriptorId,
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [{ url: "https://fun.tester.server.com" }],
          },
          getMockContext({ authData: getMockAuthData() })
        )
      ).rejects.toThrow(
        eServiceDescriptorNotFound(mockEService.id, invalidDescriptorId)
      );
    });

    it("should throw an operationForbidden if exists Producer delegation and requester is not a Delegate", async () => {
      const authData = getMockAuthData();
      const eserviceId = generateId<EServiceId>();

      const interfaceDoc = getMockDocument();
      const interfacePath = await fileManager.storeBytes(
        {
          bucket: config.s3Bucket,
          path: interfaceDoc.path,
          resourceId: interfaceDoc.id,
          name: interfaceDoc.name,
          content: Buffer.from("a fake file content"),
        },
        genericLogger
      );

      const mockEserviceTemplateVersion = {
        ...getMockEServiceTemplateVersion(
          generateId<EServiceTemplateVersionId>(),
          eserviceTemplateVersionState.published
        ),
        interface: { ...interfaceDoc, path: interfacePath },
      };

      const mockEServiceTemplate = {
        ...getMockEServiceTemplate(
          generateId<EServiceTemplateId>(),
          generateId<TenantId>(),
          [mockEserviceTemplateVersion]
        ),
      };
      const mockDescriptor = {
        ...getMockDescriptor(),
        templateVersionRef: {
          id: mockEServiceTemplate.versions[0].id,
        },
      };

      const mockEService: EService = {
        ...getMockEService(eserviceId, authData.organizationId, [
          mockDescriptor,
        ]),
        templateId: mockEServiceTemplate.id,
      };

      const mockDelegation = getMockDelegation({
        eserviceId,
        delegateId: generateId<TenantId>(),
        kind: delegationKind.delegatedProducer,
        state: delegationState.active,
      });

      await addOneEService(mockEService);
      await addOneEServiceTemplate(mockEServiceTemplate);
      await addOneDelegation(mockDelegation);

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          mockDescriptor.id,
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [{ url: "https://fun.tester.server.com" }],
          },
          getMockContext({ authData })
        )
      ).rejects.toThrow(operationForbidden);
    });

    it("should throw an eServiceNotAnInstance if eservice is not a template instance", async () => {
      const authData = getMockAuthData();
      const eserviceId = generateId<EServiceId>();
      const mockDescriptor = getMockDescriptor();

      const mockEService: EService = getMockEService(
        eserviceId,
        authData.organizationId,
        [mockDescriptor]
      );

      await addOneEService(mockEService);

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          mockDescriptor.id,
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [{ url: "https://fun.tester.server.com" }],
          },
          getMockContext({ authData })
        )
      ).rejects.toThrow(eServiceNotAnInstance(mockEService.id));
    });

    it("should throw an eServiceTemplateNotFound if template is not found", async () => {
      const authData = getMockAuthData();
      const eserviceId = generateId<EServiceId>();

      const interfaceDoc = getMockDocument();
      const interfacePath = await fileManager.storeBytes(
        {
          bucket: config.s3Bucket,
          path: interfaceDoc.path,
          resourceId: interfaceDoc.id,
          name: interfaceDoc.name,
          content: Buffer.from("a fake file content"),
        },
        genericLogger
      );

      const mockEserviceTemplateVersion = {
        ...getMockEServiceTemplateVersion(
          generateId<EServiceTemplateVersionId>(),
          eserviceTemplateVersionState.published
        ),
        interface: { ...interfaceDoc, path: interfacePath },
      };

      const mockEServiceTemplate = {
        ...getMockEServiceTemplate(
          generateId<EServiceTemplateId>(),
          generateId<TenantId>(),
          [mockEserviceTemplateVersion]
        ),
      };
      const mockDescriptor = {
        ...getMockDescriptor(),
        templateVersionRef: {
          id: mockEServiceTemplate.versions[0].id,
        },
      };

      const mockEService: EService = {
        ...getMockEService(eserviceId, authData.organizationId, [
          mockDescriptor,
        ]),
        templateId: mockEServiceTemplate.id,
      };

      await addOneEService(mockEService);

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          mockDescriptor.id,
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [{ url: "https://fun.tester.server.com" }],
          },
          getMockContext({ authData })
        )
      ).rejects.toThrow(eServiceTemplateNotFound(mockEServiceTemplate.id));
    });

    it("should throw an eserviceTemplateInterfaceNotFound if missing template interface file", async () => {
      const authData = getMockAuthData();
      const eserviceId = generateId<EServiceId>();

      const mockEserviceTemplateVersion = {
        ...getMockEServiceTemplateVersion(
          generateId<EServiceTemplateVersionId>(),
          eserviceTemplateVersionState.published
        ),
        interface: undefined,
      };

      const mockEServiceTemplate = {
        ...getMockEServiceTemplate(
          generateId<EServiceTemplateId>(),
          generateId<TenantId>(),
          [mockEserviceTemplateVersion]
        ),
      };
      const mockDescriptor = {
        ...getMockDescriptor(),
        templateVersionRef: {
          id: mockEServiceTemplate.versions[0].id,
        },
      };

      const mockEService: EService = {
        ...getMockEService(eserviceId, authData.organizationId, [
          mockDescriptor,
        ]),
        templateId: mockEServiceTemplate.id,
      };

      await addOneEServiceTemplate(mockEServiceTemplate);
      await addOneEService(mockEService);

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          mockDescriptor.id,
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [{ url: "https://fun.tester.server.com" }],
          },
          getMockContext({ authData })
        )
      ).rejects.toThrow(
        eserviceTemplateInterfaceNotFound(
          mockEServiceTemplate.id,
          mockEserviceTemplateVersion.id
        )
      );
    });

    it("should throw an eserviceInterfaceDataNotValid if provided serverUrls is empty array", async () => {
      const authData = getMockAuthData();
      const eserviceId = generateId<EServiceId>();
      const interfaceDoc = getMockDocument();

      const interfacePath = await fileManager.storeBytes(
        {
          bucket: config.s3Bucket,
          path: interfaceDoc.path,
          resourceId: interfaceDoc.id,
          name: interfaceDoc.name,
          content: Buffer.from(
            await readFileContent("test.openapi.3.0.2.yaml")
          ),
        },
        genericLogger
      );
      const mockEserviceTemplateVersion = {
        ...getMockEServiceTemplateVersion(
          generateId<EServiceTemplateVersionId>(),
          eserviceTemplateVersionState.published
        ),
        interface: { ...interfaceDoc, path: interfacePath },
      };

      const mockEServiceTemplate = {
        ...getMockEServiceTemplate(
          generateId<EServiceTemplateId>(),
          generateId<TenantId>(),
          [mockEserviceTemplateVersion]
        ),
      };
      const mockDescriptor = {
        ...getMockDescriptor(),
        templateVersionRef: {
          id: mockEServiceTemplate.versions[0].id,
        },
      };

      const mockEService: EService = {
        ...getMockEService(eserviceId, authData.organizationId, [
          mockDescriptor,
        ]),
        templateId: mockEServiceTemplate.id,
      };

      await addOneEServiceTemplate(mockEServiceTemplate);
      await addOneEService(mockEService);

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          mockDescriptor.id,
          "Rest",
          {
            contactName: "Jhon Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [],
          },
          getMockContext({ authData })
        )
      ).rejects.toThrow(eserviceInterfaceDataNotValid());
    });

    it("should throw invalidInterfaceData if the template interface file has an unrecognized extension", async () => {
      const authData = getMockAuthData();
      const eserviceId = generateId<EServiceId>();
      const interfaceDoc: Document = {
        ...getMockDocument(),
        name: "interface.txt",
      };

      const interfacePath = await fileManager.storeBytes(
        {
          bucket: config.s3Bucket,
          path: interfaceDoc.path,
          resourceId: interfaceDoc.id,
          name: interfaceDoc.name,
          content: Buffer.from(
            await readFileContent("test.openapi.3.0.2.yaml")
          ),
        },
        genericLogger
      );
      const mockEserviceTemplateVersion: EServiceTemplateVersion = {
        ...getMockEServiceTemplateVersion(
          generateId<EServiceTemplateVersionId>(),
          eserviceTemplateVersionState.published
        ),
        interface: { ...interfaceDoc, path: interfacePath },
      };

      const mockEServiceTemplate: EServiceTemplate = {
        ...getMockEServiceTemplate(
          generateId<EServiceTemplateId>(),
          generateId<TenantId>(),
          [mockEserviceTemplateVersion]
        ),
      };
      const mockDescriptor: Descriptor = {
        ...getMockDescriptor(),
        templateVersionRef: {
          id: mockEServiceTemplate.versions[0].id,
        },
      };

      const mockEService: EService = {
        ...getMockEService(eserviceId, authData.organizationId, [
          mockDescriptor,
        ]),
        templateId: mockEServiceTemplate.id,
      };

      await addOneEServiceTemplate(mockEServiceTemplate);
      await addOneEService(mockEService);

      await expect(
        catalogService.addEServiceTemplateInstanceInterface(
          eserviceId,
          mockDescriptor.id,
          "Rest",
          {
            contactName: "John Doe",
            contactUrl: "https://fun.tester.johnny.info",
            contactEmail: "johnnyd@funnytester.com",
            termsAndConditionsUrl: "https://fun.tester.johnny.terms.com",
            serverUrls: [
              {
                url: "https://valid-server.example.com",
                description: "Valid server description",
              },
            ],
          },
          getMockContext({ authData })
        )
      ).rejects.toThrow(
        invalidInterfaceData({
          id: eserviceId,
          isEserviceTemplate: true,
        })
      );
    });
  });
  describe("API REST", () => {
    it("should add interface REST interface to eservice template instance", async () => {
      const interfaceDocumentFile = {
        ...getMockDocument(),
        name: "test.openapi.3.0.2.yaml",
        contentType: "yaml",
        path: `${config.eserviceDocumentsPath}`,
      };

      const { eservice, descriptor, template } =
        await initEserviceTemplateInstance(descriptorState.draft, "Rest", {
          doc: interfaceDocumentFile,
          content: await readFileContent("test.openapi.3.0.2.yaml"),
        });

      const expectedServerUrls = [
        "https://fun.tester.server.com",
        "https://fun.tester.server.it",
        "https://fun.tester.server.io",
      ];
      const contactName = "Jhon Doe";
      const contactUrl = "https://fun.tester.johnny.info";
      const contactEmail = "johnnyd@funnytester.com";
      const termsAndConditionsUrl = "https://fun.tester.johnny.terms.com";
      const expectedServerDescriptionUrls = [
        "Primary production server",
        "Secondary server hosted in Italy",
        "Tertiary server hosted in io",
      ];
      const requestPayload: catalogApi.TemplateInstanceInterfaceRESTSeed = {
        contactName,
        contactUrl,
        contactEmail,
        termsAndConditionsUrl,
        serverUrls: expectedServerUrls.map((url, index) => ({
          url,
          description: expectedServerDescriptionUrls[index],
        })),
      };

      const res = await catalogService.addEServiceTemplateInstanceInterface(
        eservice.id,
        descriptor.id,
        "Rest",
        requestPayload,
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      );

      // Assert descriptor contains template interface metadata
      expect(res.descriptors[0]?.state).toBe(descriptorState.draft);
      expect(res.descriptors[0]?.serverUrls).toStrictEqual(expectedServerUrls);
      expect(res.descriptors[0]?.interface).toMatchObject({
        name: interfaceDocumentFile.name,
        prettyName: interfaceDocumentFile.prettyName,
        contentType: "yaml",
        uploadDate: new Date(),
      });
      expect(res.descriptors[0]).toMatchObject({
        templateVersionRef: {
          id: template.versions[0].id,
          interfaceMetadata: {
            contactEmail,
            contactName,
            contactUrl,
            termsAndConditionsUrl,
          },
        },
      });
      expect(res.descriptors[0]?.serverUrlsDescriptions).toStrictEqual(
        expectedServerDescriptionUrls
      );

      const writtenEvent = await readLastEserviceEvent(eservice.id);
      expect(writtenEvent.stream_id).toBe(eservice.id);
      expect(writtenEvent.version).toBe("1");
      expect(writtenEvent.event_version).toBe(2);
      expect(writtenEvent.type).toBe("EServiceDescriptorInterfaceAdded");
      const writtenPayload = decodeProtobufPayload({
        messageType: EServiceDescriptorInterfaceAddedV2,
        payload: writtenEvent.data,
      });

      expect(writtenPayload).toEqual({
        descriptorId: descriptor.id,
        documentId: expect.any(String),
        eservice: expect.objectContaining({
          descriptors: [
            expect.objectContaining({
              serverUrls: expectedServerUrls,
              interface: expect.objectContaining({
                name: interfaceDocumentFile.name,
                prettyName: interfaceDocumentFile.prettyName,
                contentType: "yaml",
                uploadDate: new Date().toISOString(),
              }),
              templateVersionRef: expect.objectContaining({
                id: template.versions[0].id,
                interfaceMetadata: expect.objectContaining({
                  contactEmail,
                  contactName,
                  contactUrl,
                  termsAndConditionsUrl,
                }),
              }),
            }),
          ],
        }),
      });
    });

    it("should add interface REST interface to eservice template instance without optional params", async () => {
      const interfaceDocumentFile = {
        ...getMockDocument(),
        name: "test.openapi.3.0.2.yaml",
        contentType: "yaml",
        path: `${config.eserviceDocumentsPath}`,
      };

      const { eservice, descriptor, template } =
        await initEserviceTemplateInstance(descriptorState.draft, "Rest", {
          doc: interfaceDocumentFile,
          content: await readFileContent("test.openapi.3.0.2.yaml"),
        });

      const expectedServerUrls = [
        "https://fun.tester.server.com",
        "https://fun.tester.server.it",
        "https://fun.tester.server.io",
      ];
      const contactName = "Jhon Doe";
      const contactEmail = "johnnyd@funnytester.com";
      const requestPayload: catalogApi.TemplateInstanceInterfaceRESTSeed = {
        contactName,
        contactEmail,
        serverUrls: expectedServerUrls.map((url) => ({ url })),
      };

      const res = await catalogService.addEServiceTemplateInstanceInterface(
        eservice.id,
        descriptor.id,
        "Rest",
        requestPayload,
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      );

      // Assert descriptor contains template interface metadata
      expect(res.descriptors[0]?.state).toBe(descriptorState.draft);
      expect(res.descriptors[0]?.serverUrls).toStrictEqual(expectedServerUrls);
      expect(res.descriptors[0]?.interface).toMatchObject({
        name: interfaceDocumentFile.name,
        prettyName: interfaceDocumentFile.prettyName,
        contentType: "yaml",
        uploadDate: new Date(),
      });
      expect(res.descriptors[0]).toMatchObject({
        templateVersionRef: {
          id: template.versions[0].id,
          interfaceMetadata: {
            contactEmail,
            contactName,
          },
        },
      });

      const writtenEvent = await readLastEserviceEvent(eservice.id);
      expect(writtenEvent.stream_id).toBe(eservice.id);
      expect(writtenEvent.version).toBe("1");
      expect(writtenEvent.event_version).toBe(2);
      expect(writtenEvent.type).toBe("EServiceDescriptorInterfaceAdded");
      const writtenPayload = decodeProtobufPayload({
        messageType: EServiceDescriptorInterfaceAddedV2,
        payload: writtenEvent.data,
      });

      expect(writtenPayload).toEqual({
        descriptorId: descriptor.id,
        documentId: expect.any(String),
        eservice: expect.objectContaining({
          descriptors: [
            expect.objectContaining({
              serverUrls: expectedServerUrls,
              interface: expect.objectContaining({
                name: interfaceDocumentFile.name,
                prettyName: interfaceDocumentFile.prettyName,
                contentType: "yaml",
                uploadDate: new Date().toISOString(),
              }),
              templateVersionRef: expect.objectContaining({
                id: template.versions[0].id,
                interfaceMetadata: expect.objectContaining({
                  contactEmail,
                  contactName,
                }),
              }),
            }),
          ],
        }),
      });
      const templateVerRef =
        writtenPayload.eservice?.descriptors[0].templateVersionRef;
      expect(templateVerRef?.interfaceMetadata?.contactUrl).toBeUndefined();
      expect(
        templateVerRef?.interfaceMetadata?.termsAndConditionsUrl
      ).toBeUndefined();
    });
  });

  describe("API SOAP", () => {
    it("should add SOAP interface to eservice template instance", async () => {
      const interfaceDocumentFile = {
        ...getMockDocument(),
        name: "interface-test.wsdl",
        contentType: "wsdl",
        path: `${config.eserviceDocumentsPath}`,
      };

      const { eservice, descriptor, template } =
        await initEserviceTemplateInstance(descriptorState.draft, "Soap", {
          doc: interfaceDocumentFile,
          content: await readFileContent("interface-test.wsdl"),
        });

      const expectedServerUrls = ["https://host.com/TestWS/v1"];
      const requestPayload: catalogApi.TemplateInstanceInterfaceSOAPSeed = {
        serverUrls: expectedServerUrls.map((url) => ({ url })),
      };

      const res = await catalogService.addEServiceTemplateInstanceInterface(
        eservice.id,
        descriptor.id,
        "Soap",
        requestPayload,
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      );

      // Assert descriptor contains template interface metadata
      expect(res.descriptors[0]?.state).toBe(descriptorState.draft);
      expect(res.descriptors[0]?.serverUrls).toStrictEqual(expectedServerUrls);
      expect(res.descriptors[0]?.interface).toMatchObject({
        name: interfaceDocumentFile.name,
        prettyName: interfaceDocumentFile.prettyName,
        contentType: "wsdl",
        uploadDate: new Date(),
      });
      expect(
        res.descriptors[0].templateVersionRef?.interfaceMetadata
      ).toBeUndefined();
      expect(res.descriptors[0]).toMatchObject({
        templateVersionRef: {
          id: template.versions[0].id,
        },
      });

      const writtenEvent = await readLastEserviceEvent(eservice.id);
      expect(writtenEvent.stream_id).toBe(eservice.id);
      expect(writtenEvent.version).toBe("1");
      expect(writtenEvent.event_version).toBe(2);
      expect(writtenEvent.type).toBe("EServiceDescriptorInterfaceAdded");
      const writtenPayload = decodeProtobufPayload({
        messageType: EServiceDescriptorInterfaceAddedV2,
        payload: writtenEvent.data,
      });

      expect(writtenPayload).toEqual({
        descriptorId: descriptor.id,
        documentId: expect.any(String),
        eservice: expect.objectContaining({
          descriptors: [
            expect.objectContaining({
              serverUrls: expectedServerUrls,
              interface: expect.objectContaining({
                name: interfaceDocumentFile.name,
                prettyName: interfaceDocumentFile.prettyName,
                contentType: "wsdl",
                uploadDate: new Date().toISOString(),
              }),
              templateVersionRef: expect.objectContaining({
                id: template.versions[0].id,
              }),
            }),
          ],
        }),
      });
      expect(
        writtenPayload.eservice?.descriptors[0].templateVersionRef
          ?.interfaceMetadata
      ).toBeUndefined();
    });

    it.each([
      "https://erogatore.example/soap<elemento/>",
      'https://erogatore.example/soap"',
      "https://erogatore.example/soap'",
    ])(
      "should throw invalidServerUrl if the server URL contains markup or quotes: %s",
      async (url) => {
        const interfaceDocumentFile = {
          ...getMockDocument(),
          name: "interface-test.wsdl",
          contentType: "wsdl",
          path: `${config.eserviceDocumentsPath}`,
        };

        const { eservice, descriptor } = await initEserviceTemplateInstance(
          descriptorState.draft,
          "Soap",
          {
            doc: interfaceDocumentFile,
            content: await readFileContent("interface-test.wsdl"),
          }
        );

        const requestPayload: catalogApi.TemplateInstanceInterfaceSOAPSeed = {
          serverUrls: [{ url }],
        };

        await expect(
          catalogService.addEServiceTemplateInstanceInterface(
            eservice.id,
            descriptor.id,
            "Soap",
            requestPayload,
            getMockContext({ authData: getMockAuthData(eservice.producerId) })
          )
        ).rejects.toThrowError(
          invalidServerUrl({ id: eservice.id, isEserviceTemplate: true })
        );
      }
    );

    it("should add SOAP interface to eservice template instance persisting server descriptions", async () => {
      const interfaceDocumentFile = {
        ...getMockDocument(),
        name: "interface-test.wsdl",
        contentType: "wsdl",
        path: `${config.eserviceDocumentsPath}`,
      };

      const { eservice, descriptor } = await initEserviceTemplateInstance(
        descriptorState.draft,
        "Soap",
        {
          doc: interfaceDocumentFile,
          content: await readFileContent("interface-test.wsdl"),
        }
      );

      const expectedServerUrls = ["https://host.com/TestWS/v1"];
      const expectedServerDescriptionUrls = ["Primary production server"];
      const requestPayload: catalogApi.TemplateInstanceInterfaceSOAPSeed = {
        serverUrls: expectedServerUrls.map((url, index) => ({
          url,
          description: expectedServerDescriptionUrls[index],
        })),
      };

      const res = await catalogService.addEServiceTemplateInstanceInterface(
        eservice.id,
        descriptor.id,
        "Soap",
        requestPayload,
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      );

      expect(res.descriptors[0]?.state).toBe(descriptorState.draft);
      expect(res.descriptors[0]?.serverUrls).toStrictEqual(expectedServerUrls);
      expect(res.descriptors[0]?.serverUrlsDescriptions).toStrictEqual(
        expectedServerDescriptionUrls
      );

      const writtenEvent = await readLastEserviceEvent(eservice.id);
      expect(writtenEvent.type).toBe("EServiceDescriptorInterfaceAdded");
      const writtenPayload = decodeProtobufPayload({
        messageType: EServiceDescriptorInterfaceAddedV2,
        payload: writtenEvent.data,
      });

      expect(writtenPayload.eservice?.descriptors[0]).toEqual(
        expect.objectContaining({
          serverUrls: expectedServerUrls,
          serverUrlsDescriptions: expectedServerDescriptionUrls,
        })
      );
    });
  });
});
