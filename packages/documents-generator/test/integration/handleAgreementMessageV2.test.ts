/* eslint-disable @typescript-eslint/no-non-null-assertion */
/* eslint-disable functional/no-let */

import { addDays } from "date-fns";
import {
  RefreshableInteropToken,
  dateAtRomeZone,
  genericLogger,
  timeAtRomeZone,
} from "pagopa-interop-commons";
import {
  getMockAgreement,
  getMockAgreementAttribute,
  getMockAttribute,
  getMockCertifiedTenantAttribute,
  getMockDeclaredTenantAttribute,
  getMockDelegation,
  getMockDescriptorPublished,
  getMockEService,
  getMockEServiceAttribute,
  getMockTenant,
  getMockVerifiedTenantAttribute,
} from "pagopa-interop-commons-test";
import {
  AgreementEventEnvelopeV2,
  AgreementId,
  EServiceId,
  TenantId,
  toAgreementV2,
  generateId,
  UserId,
  descriptorState,
  DescriptorId,
  CertifiedTenantAttribute,
  DeclaredTenantAttribute,
  VerifiedTenantAttribute,
  AttributeId,
  Agreement,
  Attribute,
  Descriptor,
  EService,
  Tenant,
  agreementState,
  delegationKind,
  delegationState,
  CorrelationId,
  unsafeBrandId,
  tenantUnitType,
} from "pagopa-interop-models";
import path from "path";
import { fileURLToPath } from "url";
import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
  afterEach,
  beforeAll,
  afterAll,
} from "vitest";

import { getInteropBeClients } from "../../src/clients/clientProvider.js";
import { config } from "../../src/config/config.js";
import { handleAgreementMessageV2 } from "../../src/handler/handleAgreementMessageV2.js";
import { eServiceNotFound, tenantNotFound } from "../../src/model/errors.js";
import {
  ContractBuilder,
  agreementContractBuilder,
} from "../../src/service/agreement/agreementContractBuilder.js";
import {
  cleanup,
  readModelService,
  pdfGenerator,
  fileManager,
  addOneEService,
  addOneTenant,
  addOneAgreement,
  addOneAttribute,
  addOneDelegation,
} from "../integrationUtils.js";

const mockAgreementId = generateId<AgreementId>();
const mockEServiceId = generateId<EServiceId>();
const mockProducerId = generateId<TenantId>();
const mockConsumerId = generateId<TenantId>();
const clients = getInteropBeClients();
const agreementContractInstance: ContractBuilder = agreementContractBuilder(
  readModelService,
  pdfGenerator,
  fileManager,
  config,
  genericLogger
);

export const mockAddUnsignedAgreementContractMetadataFn = vi.fn();
vi.mock("pagopa-interop-api-clients", () => ({
  delegationApi: {
    createDelegationApiClient: vi.fn(),
  },
  agreementApi: {
    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
    createAgreementApiClient: () => ({
      // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
      get addUnsignedAgreementContractMetadata() {
        return mockAddUnsignedAgreementContractMetadataFn;
      },
    }),
  },
  purposeApi: {
    createPurposeApiClient: vi.fn(),
  },
  purposeTemplateApi: {
    createPurposeTemplateApiClient: vi.fn(),
  },
}));

describe("handleAgreementMessageV2", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date());
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  const testToken = "mockToken";

  const testHeaders = {
    "X-Correlation-Id": generateId(),
    Authorization: `Bearer ${testToken}`,
  };

  let mockRefreshableToken: RefreshableInteropToken;

  beforeAll(() => {
    mockRefreshableToken = {
      get: () => Promise.resolve({ serialized: testToken }),
    } as unknown as RefreshableInteropToken;
  });

  afterEach(cleanup);

  it("should generate and store a contract for an 'AgreementActivated' event", async () => {
    const mockDescriptorId = generateId<DescriptorId>();
    const mockAgreement = {
      ...getMockAgreement(mockEServiceId, mockConsumerId, "Active"),
      producerId: mockProducerId,
      id: mockAgreementId,
      descriptorId: mockDescriptorId,
      stamps: {
        submission: {
          who: generateId<UserId>(),
          when: new Date(),
        },
        activation: {
          who: generateId<UserId>(),
          when: new Date(),
        },
      },
    };
    const descriptor = {
      ...getMockDescriptorPublished(),
      id: mockDescriptorId,
      state: descriptorState.suspended,
      publishedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    };
    const mockEService = {
      ...getMockEService(mockEServiceId, mockProducerId, [descriptor]),
    };
    const mockConsumer = {
      ...getMockTenant(mockConsumerId),
    };
    const mockProducer = {
      ...getMockTenant(mockProducerId),
    };
    await addOneAgreement(mockAgreement);
    await addOneEService(mockEService);
    await addOneTenant(mockConsumer);
    await addOneTenant(mockProducer);

    const mockEvent: AgreementEventEnvelopeV2 = {
      sequence_num: 1,
      stream_id: mockAgreementId,
      version: 1,
      event_version: 2,
      type: "AgreementActivated",
      data: { agreement: toAgreementV2(mockAgreement) },
      log_date: new Date(),
    };

    vi.spyOn(pdfGenerator, "generate").mockResolvedValue(
      Buffer.from("mock pdf content")
    );
    vi.spyOn(fileManager, "resumeOrStoreBytes").mockResolvedValue(
      `${config.s3Bucket}/${config.agreementContractsPath}/${mockAgreementId}/mock-file.pdf`
    );

    await handleAgreementMessageV2(
      mockEvent,
      readModelService,
      mockRefreshableToken,
      agreementContractInstance,
      clients,
      genericLogger
    );

    expect(pdfGenerator.generate).toHaveBeenCalledOnce();
    expect(fileManager.resumeOrStoreBytes).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: config.s3Bucket,
        path: `${config.agreementContractsPath}/${mockAgreement.id}`,
      }),
      genericLogger
    );
  });

  it("should generate and store a contract for an 'AgreementActivated' event with detailed payload check and call agreement process", async () => {
    const mockAttributeIdCertified = generateId<AttributeId>();
    const mockAttributeIdDeclared = generateId<AttributeId>();
    const mockAttributeIdVerified = generateId<AttributeId>();
    const mockActivatorId = generateId<UserId>();

    const mockProducer: Tenant = getMockTenant();
    const consumerId: TenantId = generateId();

    const certifiedAttribute: Attribute = {
      ...getMockAttribute("Certified", mockAttributeIdCertified),
      kind: "Certified",
    };

    const declaredAttribute: Attribute = {
      ...getMockAttribute("Declared", mockAttributeIdDeclared),
      kind: "Declared",
    };

    const verifiedAttribute: Attribute = {
      ...getMockAttribute("Verified", mockAttributeIdVerified),
      kind: "Verified",
    };

    const mockCertifiedAttribute: CertifiedTenantAttribute = {
      ...getMockCertifiedTenantAttribute(certifiedAttribute.id),
      revocationTimestamp: undefined,
    };

    const mockTenantDeclaredAttribute: DeclaredTenantAttribute = {
      ...getMockDeclaredTenantAttribute(declaredAttribute.id),
      revocationTimestamp: undefined,
    };

    const mockTenantVerifiedAttribute: VerifiedTenantAttribute = {
      ...getMockVerifiedTenantAttribute(verifiedAttribute.id),
      verifiedBy: [
        {
          id: mockProducer.id,
          verificationDate: new Date(),
          expirationDate: addDays(new Date(), 40),
          extensionDate: addDays(new Date(), 30),
        },
      ],
      revokedBy: [],
    };

    const descriptor: Descriptor = {
      ...getMockDescriptorPublished(),
      state: "Published",
      attributes: {
        certified: [[getMockEServiceAttribute(mockCertifiedAttribute.id)]],
        declared: [[getMockEServiceAttribute(mockTenantDeclaredAttribute.id)]],
        verified: [[getMockEServiceAttribute(mockTenantVerifiedAttribute.id)]],
      },
    };

    const mockEService: EService = {
      ...getMockEService(),
      producerId: mockProducer.id,
      descriptors: [descriptor],
    };

    const mockAgreement: Agreement = {
      ...getMockAgreement(),
      state: agreementState.pending,
      eserviceId: mockEService.id,
      descriptorId: descriptor.id,
      producerId: mockProducer.id,
      consumerId,
      suspendedByConsumer: false,
      suspendedByProducer: false,
      stamps: {
        submission: {
          who: generateId(),
          when: new Date(),
        },
        activation: {
          who: mockActivatorId,
          when: new Date(),
        },
      },

      certifiedAttributes: [getMockAgreementAttribute(certifiedAttribute.id)],
      declaredAttributes: [getMockAgreementAttribute(declaredAttribute.id)],
      verifiedAttributes: [getMockAgreementAttribute(verifiedAttribute.id)],
    };

    const delegateConsumer = getMockTenant();
    const consumerDelegation = delegateConsumer
      ? getMockDelegation({
          kind: delegationKind.delegatedConsumer,
          delegatorId: mockAgreement.consumerId,
          delegateId: delegateConsumer.id,
          state: delegationState.active,
          eserviceId: mockAgreement.eserviceId,
        })
      : undefined;

    const validTenantCertifiedAttribute: CertifiedTenantAttribute = {
      ...getMockCertifiedTenantAttribute(mockCertifiedAttribute.id),
      revocationTimestamp: undefined,
    };

    const validTenantDeclaredAttribute: DeclaredTenantAttribute = {
      ...getMockDeclaredTenantAttribute(mockTenantDeclaredAttribute.id),
      revocationTimestamp: undefined,
      delegationId: consumerDelegation?.id,
    };

    const validTenantVerifiedAttribute: VerifiedTenantAttribute = {
      ...getMockVerifiedTenantAttribute(mockTenantVerifiedAttribute.id),
      verifiedBy: [
        {
          id: mockProducer.id,
          verificationDate: new Date(),
          expirationDate: new Date(),
        },
      ],
      revokedBy: [],
    };

    const mockConsumer: Tenant = {
      ...getMockTenant(consumerId),
      selfcareId: generateId(),
      attributes: [
        validTenantCertifiedAttribute,
        validTenantDeclaredAttribute,
        validTenantVerifiedAttribute,
      ],
    };

    await addOneAgreement(mockAgreement);
    await addOneTenant(mockProducer);
    await addOneTenant(mockConsumer);
    await addOneEService(mockEService);
    await addOneAttribute(certifiedAttribute);
    await addOneAttribute(declaredAttribute);
    await addOneAttribute(verifiedAttribute);
    vi.spyOn(pdfGenerator, "generate").mockResolvedValue(
      Buffer.from("mock pdf content")
    );
    vi.spyOn(fileManager, "resumeOrStoreBytes").mockResolvedValue(`mock/path`);

    const mockEvent: AgreementEventEnvelopeV2 = {
      sequence_num: 1,
      stream_id: mockAgreementId,
      version: 1,
      event_version: 2,
      type: "AgreementActivated",
      data: { agreement: toAgreementV2(mockAgreement) },
      log_date: new Date(),
      correlation_id: generateId(),
    };

    testHeaders["X-Correlation-Id"] = unsafeBrandId<CorrelationId>(
      mockEvent.correlation_id!
    );

    await handleAgreementMessageV2(
      mockEvent,
      readModelService,
      mockRefreshableToken,
      agreementContractInstance,
      clients,
      genericLogger
    );
    const expectedPayload = {
      todayDate: dateAtRomeZone(mockEvent.log_date),
      todayTime: timeAtRomeZone(mockEvent.log_date),
      agreementId: mockAgreement.id,
      submitterId: mockAgreement.stamps.submission!.who,
      submissionDate: dateAtRomeZone(mockAgreement.stamps.submission!.when),
      submissionTime: timeAtRomeZone(mockAgreement.stamps.submission!.when),
      activatorId: mockActivatorId,
      activationDate: dateAtRomeZone(mockAgreement.stamps.activation!.when),
      activationTime: timeAtRomeZone(mockAgreement.stamps.activation!.when),
      eserviceId: mockEService.id,
      eserviceName: mockEService.name,
      descriptorId: mockEService.descriptors[0].id,
      descriptorVersion: descriptor.version,
      producerName: mockProducer.name,
      producerIpaCode: mockProducer.externalId.value,
      consumerName: mockConsumer.name,
      consumerIpaCode: mockConsumer.externalId.value,

      certifiedAttributes: [
        {
          assignmentDate: dateAtRomeZone(
            validTenantCertifiedAttribute.assignmentTimestamp
          ),
          assignmentTime: timeAtRomeZone(
            validTenantCertifiedAttribute.assignmentTimestamp
          ),
          attributeName: certifiedAttribute.name,
          attributeId: mockCertifiedAttribute.id,
        },
      ],
      declaredAttributes: [
        {
          assignmentDate: dateAtRomeZone(
            validTenantDeclaredAttribute.assignmentTimestamp
          ),
          assignmentTime: timeAtRomeZone(
            validTenantDeclaredAttribute.assignmentTimestamp
          ),
          attributeName: declaredAttribute.name,
          attributeId: mockTenantDeclaredAttribute.id,
          delegationId: validTenantDeclaredAttribute.delegationId,
        },
      ],
      verifiedAttributes: [
        {
          assignmentDate: dateAtRomeZone(
            validTenantVerifiedAttribute.assignmentTimestamp
          ),
          assignmentTime: timeAtRomeZone(
            validTenantVerifiedAttribute.assignmentTimestamp
          ),
          attributeName: verifiedAttribute.name,
          attributeId: verifiedAttribute.id,
          expirationDate: dateAtRomeZone(
            validTenantVerifiedAttribute.verifiedBy[0].expirationDate!
          ),
          delegationId: undefined,
        },
      ],
      producerDelegationId: undefined,
      producerDelegateName: undefined,
      producerDelegateIpaCode: undefined,
      consumerDelegationId: undefined,
      consumerDelegateName: undefined,
      consumerDelegateIpaCode: undefined,
    };

    expect(pdfGenerator.generate).toHaveBeenCalledWith(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../src/",
        "resources/agreement/",
        "agreementContractTemplate.html"
      ),
      expectedPayload
    );

    expect(mockAddUnsignedAgreementContractMetadataFn).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: "application/pdf",
        createdAt: expect.any(String),
        id: expect.any(String),
        name: expect.any(String),
        path: expect.any(String),
        prettyName: expect.any(String),
      }),

      expect.objectContaining({
        params: {
          agreementId: mockAgreement.id,
        },
        headers: testHeaders,
      })
    );
  });
  it("should compose AOO/UO names with their parent and root tenants in the contract payload", async () => {
    const descriptor = getMockDescriptorPublished();
    const rootTenant: Tenant = { ...getMockTenant(), name: "Comune di Roma" };
    const mockProducer: Tenant = {
      ...getMockTenant(mockProducerId),
      name: "AOO Protocollo",
      subUnitType: tenantUnitType.AOO,
      parentTenantId: rootTenant.id,
      rootTenantId: rootTenant.id,
    };
    const mockConsumer: Tenant = {
      ...getMockTenant(mockConsumerId),
      name: "UO Servizi",
      subUnitType: tenantUnitType.UO,
      parentTenantId: mockProducer.id,
      rootTenantId: rootTenant.id,
    };
    const mockConsumerDelegate: Tenant = {
      ...getMockTenant(),
      name: "AOO Delegata",
      subUnitType: tenantUnitType.AOO,
      parentTenantId: rootTenant.id,
      rootTenantId: rootTenant.id,
    };
    const mockAgreement: Agreement = {
      ...getMockAgreement(mockEServiceId, mockConsumerId, "Active"),
      producerId: mockProducerId,
      id: mockAgreementId,
      descriptorId: descriptor.id,
      stamps: {
        submission: { who: generateId<UserId>(), when: new Date() },
        activation: { who: generateId<UserId>(), when: new Date() },
      },
    };
    await addOneAgreement(mockAgreement);
    await addOneEService(
      getMockEService(mockEServiceId, mockProducerId, [descriptor])
    );
    await addOneTenant(rootTenant);
    await addOneTenant(mockProducer);
    await addOneTenant(mockConsumer);
    await addOneTenant(mockConsumerDelegate);
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedConsumer,
        delegatorId: mockConsumerId,
        delegateId: mockConsumerDelegate.id,
        state: delegationState.active,
        eserviceId: mockEServiceId,
      })
    );

    vi.spyOn(pdfGenerator, "generate").mockResolvedValue(
      Buffer.from("mock pdf content")
    );

    await handleAgreementMessageV2(
      {
        sequence_num: 1,
        stream_id: mockAgreementId,
        version: 1,
        event_version: 2,
        type: "AgreementActivated",
        data: { agreement: toAgreementV2(mockAgreement) },
        log_date: new Date(),
      },
      readModelService,
      mockRefreshableToken,
      agreementContractInstance,
      clients,
      genericLogger
    );

    expect(pdfGenerator.generate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        producerName: "AOO Protocollo - Comune di Roma",
        consumerName: "UO Servizi - AOO Protocollo - Comune di Roma",
        consumerDelegateName: "AOO Delegata - Comune di Roma",
      })
    );
  });

  it("should not process an 'AgreementAdded' event and only log an info message", async () => {
    const mockAgreement = getMockAgreement(mockEServiceId, mockConsumerId);

    const mockEvent: AgreementEventEnvelopeV2 = {
      sequence_num: 1,
      stream_id: mockAgreementId,
      version: 1,
      event_version: 2,
      type: "AgreementAdded",
      data: { agreement: toAgreementV2(mockAgreement) },
      log_date: new Date(),
    };

    const pdfGeneratorSpy = vi.spyOn(pdfGenerator, "generate");
    const fileManagerSpy = vi.spyOn(fileManager, "storeBytes");

    await expect(
      handleAgreementMessageV2(
        mockEvent,
        readModelService,
        mockRefreshableToken,
        agreementContractInstance,
        clients,
        genericLogger
      )
    ).resolves.toBeUndefined();
    expect(pdfGeneratorSpy).not.toHaveBeenCalled();
    expect(fileManagerSpy).not.toHaveBeenCalled();
  });
  it("should throw eServiceNotFound error if EService is missing for an 'AgreementActivated' event", async () => {
    const mockAgreement = {
      ...getMockAgreement(mockEServiceId, mockConsumerId, "Active"),
      producerId: mockProducerId,
      id: mockAgreementId,
      stamps: {
        submission: { who: generateId<UserId>(), when: new Date() },
        activation: { who: generateId<UserId>(), when: new Date() },
      },
    };

    const mockEvent: AgreementEventEnvelopeV2 = {
      sequence_num: 1,
      stream_id: mockAgreementId,
      version: 1,
      event_version: 2,
      type: "AgreementActivated",
      data: { agreement: toAgreementV2(mockAgreement) },
      log_date: new Date(),
    };

    await expect(
      handleAgreementMessageV2(
        mockEvent,
        readModelService,
        mockRefreshableToken,
        agreementContractInstance,
        clients,
        genericLogger
      )
    ).rejects.toThrow(eServiceNotFound(mockEServiceId).message);

    expect(pdfGenerator.generate).not.toHaveBeenCalled();
  });

  it("should throw tenantNotFound error if Consumer Tenant is missing for an 'AgreementActivated' event", async () => {
    const mockAgreement = {
      ...getMockAgreement(mockEServiceId, mockConsumerId, "Active"),
      producerId: mockProducerId,
      id: mockAgreementId,
      stamps: {
        submission: { who: generateId<UserId>(), when: new Date() },
        activation: { who: generateId<UserId>(), when: new Date() },
      },
    };

    const mockEvent: AgreementEventEnvelopeV2 = {
      sequence_num: 1,
      stream_id: mockAgreementId,
      version: 1,
      event_version: 2,
      type: "AgreementActivated",
      data: { agreement: toAgreementV2(mockAgreement) },
      log_date: new Date(),
    };

    const mockDescriptorId = generateId<DescriptorId>();

    const newDescriptor = {
      ...getMockDescriptorPublished(),
      id: mockDescriptorId,
      state: descriptorState.suspended,
      publishedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    };
    const newMockEService = {
      ...getMockEService(mockEServiceId, mockProducerId, [newDescriptor]),
    };
    await addOneEService(newMockEService);

    await expect(
      handleAgreementMessageV2(
        mockEvent,
        readModelService,
        mockRefreshableToken,
        agreementContractInstance,
        clients,
        genericLogger
      )
    ).rejects.toThrow(tenantNotFound(mockConsumerId).message);

    expect(pdfGenerator.generate).not.toHaveBeenCalled();
  });
});
