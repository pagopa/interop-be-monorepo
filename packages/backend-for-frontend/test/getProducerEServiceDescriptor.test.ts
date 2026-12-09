import {
  attributeRegistryApi,
  bffApi,
  catalogApi,
  agreementApi,
  eserviceTemplateApi,
  inAppNotificationApi,
  delegationApi,
} from "pagopa-interop-api-clients";
import { AuthData } from "pagopa-interop-commons";
import { getMockAuthData, getMockContext } from "pagopa-interop-commons-test";
import {
  DescriptorId,
  EServiceId,
  TenantId,
  generateId,
  tenantUnitType,
} from "pagopa-interop-models";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AuthorizationProcessClient,
  DelegationProcessClient,
  TenantProcessClient,
} from "../src/clients/clientsProvider.js";

import { config } from "../src/config/config.js";
import { catalogServiceBuilder } from "../src/services/catalogService.js";
import {
  getMockCatalogApiEServiceDoc,
  getMockDelegationApiDelegation,
  toApiEServiceDoc,
} from "./mockUtils.js";
import { fileManager, getBffMockContext } from "./utils.js";

describe("getProducerEServiceDescriptor", () => {
  const tenantId: TenantId = generateId<TenantId>();
  const delegateId: TenantId = generateId<TenantId>();
  const eServiceId: EServiceId = generateId<EServiceId>();
  const descriptorId: DescriptorId = generateId<DescriptorId>();

  const authData: AuthData = {
    ...getMockAuthData(),
    organizationId: tenantId,
  };
  const bffMockContext = getBffMockContext(getMockContext({ authData }));
  const delegateAuthData: AuthData = {
    ...getMockAuthData(),
    organizationId: delegateId,
  };
  const delegateBffMockContext = getBffMockContext(
    getMockContext({ authData: delegateAuthData })
  );

  const descriptor: catalogApi.EServiceDescriptor = {
    id: descriptorId,
    state: catalogApi.EServiceDescriptorState.Values.PUBLISHED,
    attributes: {
      declared: [],
      certified: [],
      verified: [],
    },
    version: "1",
    serverUrls: [],
    audience: [],
    voucherLifespan: 60,
    dailyCallsPerConsumer: 1,
    dailyCallsTotal: 1,
    docs: [],
    agreementApprovalPolicy:
      catalogApi.AgreementApprovalPolicy.Values.AUTOMATIC,
  };

  const eService: catalogApi.EService = {
    id: eServiceId,
    name: "mockEService",
    producerId: tenantId,
    description: "mockDescription",
    technology: catalogApi.EServiceTechnology.Values.REST,
    descriptors: [descriptor],
    mode: catalogApi.EServiceMode.Values.RECEIVE,
    riskAnalysis: [],
  };

  const mockCatalogProcessClient = {
    getEServiceById: vi.fn().mockResolvedValue(eService),
  } as unknown as catalogApi.CatalogProcessClient;

  const parentTenantId = generateId<TenantId>();
  const delegateParentTenantId = generateId<TenantId>();
  const rootTenantId = generateId<TenantId>();
  const parentTenants = [
    { id: parentTenantId, name: "Tenant AOO", subUnitType: tenantUnitType.AOO },
    { id: rootTenantId, name: "Tenant root" },
  ];
  const delegateParentTenants = [
    {
      id: delegateParentTenantId,
      name: "Delegate AOO",
      subUnitType: tenantUnitType.AOO,
    },
    { id: rootTenantId, name: "Tenant root" },
  ];
  const mockTenantProcessClient = {
    tenant: {
      getTenantContact: vi
        .fn()
        .mockRejectedValue({ isAxiosError: true, response: { status: 404 } }),
      getTenant: vi.fn(({ params: { id } }) => ({
        id,
        name: id === delegateId ? "mockDelegate" : "mockTenant",
        attributes: [],
        mails: [],
        subUnitType: tenantUnitType.UO,
        parentTenants:
          id === delegateId ? delegateParentTenants : parentTenants,
      })),
    },
  } as unknown as TenantProcessClient;

  const mockAgreementProcessClient =
    {} as unknown as agreementApi.AgreementProcessClient;

  const mockAttributeProcessClient = {
    getBulkedAttributes: vi.fn().mockResolvedValue({
      results: [],
      totalCount: 0,
    }),
  } as unknown as attributeRegistryApi.AttributeProcessClient;

  const mockProducerKeychainEServiceFlags = vi.fn();
  const mockGetDelegations = vi.fn();

  const mockAuthorizationClient = {
    producerKeychain: {
      getProducerKeychainEServiceFlags: mockProducerKeychainEServiceFlags,
    },
  } as unknown as AuthorizationProcessClient;

  const mockDelegationProcessClient = {
    delegation: {
      getDelegations: mockGetDelegations,
    },
  } as unknown as DelegationProcessClient;

  const mockEServiceTemplateProcessClient =
    {} as unknown as eserviceTemplateApi.EServiceTemplateProcessClient;
  const mockInAppNotificationManagerClient =
    {} as unknown as inAppNotificationApi.InAppNotificationManagerClient;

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

  const mockProducerKeychainEServiceFlagsResponse = (
    hasProducerKeychain: boolean,
    hasProducerKeychainKeys: boolean
  ): void => {
    mockProducerKeychainEServiceFlags.mockResolvedValueOnce({
      hasProducerKeychain,
      hasProducerKeychainKeys,
    });
  };

  const mockActiveProducerDelegation: delegationApi.Delegation = {
    ...getMockDelegationApiDelegation(),
    delegatorId: tenantId,
    delegateId,
    eserviceId: eServiceId,
    state: delegationApi.DelegationState.Values.ACTIVE,
    kind: delegationApi.DelegationKind.Values.DELEGATED_PRODUCER,
  };

  beforeEach(() => {
    mockProducerKeychainEServiceFlags.mockReset();
    mockGetDelegations.mockReset();
    mockGetDelegations.mockResolvedValue({
      results: [],
      totalCount: 0,
    });
  });

  it("should return false fields when the descriptor eservice has no producer keychain", async () => {
    mockProducerKeychainEServiceFlagsResponse(false, false);

    const result = await catalogService.getProducerEServiceDescriptor(
      eServiceId,
      descriptorId,
      bffMockContext
    );

    expect(result.eservice.hasProducerKeychain).toBe(false);
    expect(result.eservice.hasProducerKeychainKeys).toBe(false);
  });

  it("should convert the async exchange callback interface to the BFF document shape", async () => {
    const asyncExchangeCallbackInterface = getMockCatalogApiEServiceDoc();
    vi.spyOn(mockCatalogProcessClient, "getEServiceById").mockResolvedValueOnce(
      {
        ...eService,
        descriptors: [
          {
            ...descriptor,
            asyncExchangeCallbackInterface,
          },
        ],
      }
    );
    mockProducerKeychainEServiceFlagsResponse(false, false);

    const result = await catalogService.getProducerEServiceDescriptor(
      eServiceId,
      descriptorId,
      bffMockContext
    );

    expect(result.asyncExchangeCallbackInterface).toEqual(
      toApiEServiceDoc(asyncExchangeCallbackInterface)
    );
    expect(() => bffApi.ProducerEServiceDescriptor.parse(result)).not.toThrow();
  });

  it("should distinguish a producer keychain without keys", async () => {
    mockProducerKeychainEServiceFlagsResponse(true, false);

    const result = await catalogService.getProducerEServiceDescriptor(
      eServiceId,
      descriptorId,
      bffMockContext
    );

    expect(result.eservice.hasProducerKeychain).toBe(true);
    expect(result.eservice.hasProducerKeychainKeys).toBe(false);
  });

  it("should return true fields when the producer keychain has keys", async () => {
    mockProducerKeychainEServiceFlagsResponse(true, true);

    const result = await catalogService.getProducerEServiceDescriptor(
      eServiceId,
      descriptorId,
      bffMockContext
    );

    expect(result.eservice.hasProducerKeychain).toBe(true);
    expect(result.eservice.hasProducerKeychainKeys).toBe(true);
    expect(mockProducerKeychainEServiceFlags).toHaveBeenCalledWith({
      headers: bffMockContext.headers,
      params: {
        eserviceId: eServiceId,
      },
      queries: {
        producerId: tenantId,
      },
    });
  });

  it("should check producer keychains owned by the delegated producer requester", async () => {
    mockGetDelegations.mockResolvedValue({
      results: [mockActiveProducerDelegation],
      totalCount: 1,
    });
    mockProducerKeychainEServiceFlagsResponse(true, true);

    const result = await catalogService.getProducerEServiceDescriptor(
      eServiceId,
      descriptorId,
      delegateBffMockContext
    );

    expect(result.eservice.hasProducerKeychain).toBe(true);
    expect(result.eservice.hasProducerKeychainKeys).toBe(true);
    expect(result.delegation).toMatchObject({
      delegator: {
        id: tenantId,
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: parentTenantId,
            name: "Tenant AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
      },
      delegate: {
        id: delegateId,
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: delegateParentTenantId,
            name: "Delegate AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
      },
    });
    expect(mockProducerKeychainEServiceFlags).toHaveBeenCalledWith({
      headers: delegateBffMockContext.headers,
      params: {
        eserviceId: eServiceId,
      },
      queries: {
        producerId: delegateId,
      },
    });
  });
});
