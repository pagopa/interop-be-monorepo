import {
  agreementApi,
  attributeRegistryApi,
  catalogApi,
  delegationApi,
  tenantApi,
} from "pagopa-interop-api-clients";
import { genericLogger, WithLogger } from "pagopa-interop-commons";
import {
  getMockedApiAgreement,
  getMockedApiAttribute,
  getMockedApiTenant,
} from "pagopa-interop-commons-test";
import {
  AttributeId,
  CorrelationId,
  generateId,
  TenantId,
  tenantUnitType,
} from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { toBffCompactOrganization } from "../src/api/agreementApiConverter.js";
import { tenantAttributeKind } from "../src/api/tenantApiConverter.js";
import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import {
  agreementServiceBuilder,
  enrichAgreement,
} from "../src/services/agreementService.js";
import { BffAppContext } from "../src/utilities/context.js";
import {
  getMockCatalogApiEService,
  getMockCatalogApiEServiceDescriptor,
  getMockDelegationApiDelegation,
} from "./mockUtils.js";
import { fileManager } from "./utils.js";

describe("enrichAgreement", () => {
  it("should enrich agreement and merge tenant certified and certified discrete attributes", async () => {
    const agreementCertifiedDiscreteAttributeId = generateId<AttributeId>();
    const tenantCertifiedAttributeId = generateId<AttributeId>();
    const tenantCertifiedDiscreteAttributeId = generateId<AttributeId>();
    const eserviceId = generateId();
    const descriptorId = generateId();
    const producerId = generateId();
    const consumerId = generateId();
    const parentTenantId = generateId<TenantId>();
    const rootTenantId = generateId<TenantId>();
    const parentTenants: tenantApi.ParentTenant[] = [
      {
        id: parentTenantId,
        name: "Tenant AOO",
        subUnitType: tenantUnitType.AOO,
      },
      { id: rootTenantId, name: "Tenant root" },
    ];

    const agreementCertifiedDiscreteRegistryAttribute: attributeRegistryApi.Attribute =
      {
        ...getMockedApiAttribute({
          kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED_DISCRETE,
          name: "agreement certified discrete",
          description: "agreement certified discrete description",
        }),
        id: agreementCertifiedDiscreteAttributeId,
      };
    const tenantCertifiedRegistryAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
        name: "tenant certified",
        description: "tenant certified description",
      }),
      id: tenantCertifiedAttributeId,
      origin: "IPA",
      code: "ipa-code",
      subunitPropagationEnabled: true,
    };
    const tenantCertifiedDiscreteRegistryAttribute: attributeRegistryApi.Attribute =
      {
        ...getMockedApiAttribute({
          kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED_DISCRETE,
          name: "tenant certified discrete",
          description: "tenant certified discrete description",
        }),
        id: tenantCertifiedDiscreteAttributeId,
      };
    const registryAttributes = [
      agreementCertifiedDiscreteRegistryAttribute,
      tenantCertifiedRegistryAttribute,
      tenantCertifiedDiscreteRegistryAttribute,
    ];

    const agreement: agreementApi.Agreement = {
      ...getMockedApiAgreement({
        eserviceId,
        descriptorId,
        consumerId,
        consumerDocuments: [],
        stamps: {},
      }),
      producerId,
      verifiedAttributes: [],
      certifiedAttributes: [],
      certifiedDiscreteAttributes: [
        { id: agreementCertifiedDiscreteAttributeId },
      ],
      declaredAttributes: [],
    };

    const certifiedAssignmentTimestamp = new Date().toISOString();
    const certifiedDiscreteAssignmentTimestamp = new Date().toISOString();
    const consumer: tenantApi.Tenant = {
      ...getMockedApiTenant({
        attributes: [
          {
            certified: {
              id: tenantCertifiedAttributeId,
              assignmentTimestamp: certifiedAssignmentTimestamp,
            },
          },
          {
            certifiedDiscrete: {
              id: tenantCertifiedDiscreteAttributeId,
              assignmentTimestamp: certifiedDiscreteAssignmentTimestamp,
              discreteValue: 42,
            },
          },
        ],
      }),
      id: consumerId,
      externalId: { origin: "IPA", value: "ipa-code" },
      contactId: generateId(),
      mails: [],
      features: [],
      subUnitType: tenantUnitType.UO,
      parentTenants,
    };
    const producer: tenantApi.Tenant = {
      ...getMockedApiTenant({ attributes: [] }),
      id: producerId,
      contactId: generateId(),
      mails: [],
      features: [],
      subUnitType: tenantUnitType.UO,
      parentTenants,
    };
    const delegate: tenantApi.Tenant = {
      ...getMockedApiTenant({ attributes: [] }),
      subUnitType: tenantUnitType.UO,
      parentTenants,
    };
    const delegation: delegationApi.Delegation = {
      ...getMockDelegationApiDelegation(),
      delegateId: delegate.id,
      delegatorId: consumerId,
      eserviceId,
      state: delegationApi.DelegationState.Values.ACTIVE,
      kind: delegationApi.DelegationKind.Values.DELEGATED_CONSUMER,
    };
    const descriptor: catalogApi.EServiceDescriptor = {
      ...getMockCatalogApiEServiceDescriptor(),
      id: descriptorId,
      state: catalogApi.EServiceDescriptorState.Values.PUBLISHED,
      attributes: {
        certified: [
          [
            {
              id: agreementCertifiedDiscreteAttributeId,
              explicitAttributeVerification: false,
              discreteConfig: {
                threshold: 1,
                comparator: "GTE",
              },
            },
          ],
        ],
        declared: [],
        verified: [],
      },
    };
    const eservice: catalogApi.EService = {
      ...getMockCatalogApiEService(),
      id: eserviceId,
      producerId,
      descriptors: [descriptor],
    };

    const getTenantContact = vi.fn(
      async ({ params }: { params: { tenantId: string } }) => ({
        address:
          params.tenantId === consumerId
            ? "consumer@example.org"
            : params.tenantId === delegate.id
              ? "delegate@example.org"
              : "producer@example.org",
      })
    );
    const clients = {
      tenantProcessClient: {
        tenant: {
          getTenantContact,
          getTenant: vi.fn(({ params }: { params: { id: string } }) =>
            params.id === consumerId
              ? Promise.resolve(consumer)
              : Promise.resolve(params.id === delegate.id ? delegate : producer)
          ),
        },
      },
      catalogProcessClient: {
        getEServiceById: vi.fn().mockResolvedValue(eservice),
      },
      delegationProcessClient: {
        delegation: {
          getDelegations: vi
            .fn()
            .mockResolvedValue({ results: [delegation], totalCount: 1 }),
        },
      },
      attributeProcessClient: {
        getBulkedAttributes: vi.fn((attributeIds: string[]) =>
          Promise.resolve({
            results: registryAttributes.filter((attribute) =>
              attributeIds.includes(attribute.id)
            ),
          })
        ),
      },
    } as unknown as PagoPAInteropBeClients;

    const correlationId = generateId<CorrelationId>();
    const ctx: WithLogger<BffAppContext> = {
      correlationId,
      authData: { organizationId: consumerId },
      headers: {
        "X-Correlation-Id": correlationId,
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const actualAgreement = await enrichAgreement(agreement, clients, ctx);

    expect(getTenantContact).toHaveBeenCalledTimes(3);
    expect(getTenantContact).toHaveBeenCalledWith({
      params: { tenantId: producerId },
      headers: ctx.headers,
    });
    expect(getTenantContact).toHaveBeenCalledWith({
      params: { tenantId: consumerId },
      headers: ctx.headers,
    });
    expect(getTenantContact).toHaveBeenCalledWith({
      params: { tenantId: delegate.id },
      headers: ctx.headers,
    });
    expect(actualAgreement.producer.contactMail).toEqual({
      address: "producer@example.org",
    });
    expect(actualAgreement.consumer.contactMail).toEqual({
      address: "consumer@example.org",
    });
    expect(actualAgreement.delegation?.delegate.contactMail).toEqual({
      address: "delegate@example.org",
    });
    expect(actualAgreement.certifiedDiscreteAttributes).toStrictEqual([
      {
        id: agreementCertifiedDiscreteAttributeId,
        name: agreementCertifiedDiscreteRegistryAttribute.name,
        description: agreementCertifiedDiscreteRegistryAttribute.description,
        creationTime: agreementCertifiedDiscreteRegistryAttribute.creationTime,
      },
    ]);
    expect(actualAgreement.consumer.attributes.certified).toStrictEqual([
      {
        kind: tenantAttributeKind.certified,
        id: tenantCertifiedAttributeId,
        name: tenantCertifiedRegistryAttribute.name,
        description: tenantCertifiedRegistryAttribute.description,
        assignmentTimestamp: certifiedAssignmentTimestamp,
        revocationTimestamp: undefined,
        subunitPropagationEnabled: true,
      },
      {
        kind: tenantAttributeKind.certifiedDiscrete,
        id: tenantCertifiedDiscreteAttributeId,
        name: tenantCertifiedDiscreteRegistryAttribute.name,
        description: tenantCertifiedDiscreteRegistryAttribute.description,
        assignmentTimestamp: certifiedDiscreteAssignmentTimestamp,
        revocationTimestamp: undefined,
        subunitPropagationEnabled: undefined,
        discreteValue: 42,
      },
    ]);
    expect(actualAgreement.consumer.attributes).not.toHaveProperty(
      "certifiedDiscrete"
    );
    expect(
      clients.attributeProcessClient.getBulkedAttributes
    ).toHaveBeenCalledWith(
      expect.arrayContaining([
        agreementCertifiedDiscreteAttributeId,
        tenantCertifiedAttributeId,
        tenantCertifiedDiscreteAttributeId,
      ]),
      expect.any(Object)
    );
    expect(actualAgreement.producer).toMatchObject({
      id: producerId,
      subUnitType: tenantUnitType.UO,
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ],
    });
    expect(actualAgreement.consumer).toMatchObject({
      id: consumerId,
      subUnitType: tenantUnitType.UO,
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ],
    });
    expect(actualAgreement.delegation?.delegate).toMatchObject({
      id: delegate.id,
      subUnitType: tenantUnitType.UO,
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ],
    });
  });

  describe("toBffCompactOrganization", () => {
    it("should preserve organization information without hierarchy", () => {
      const organization = { id: generateId(), name: "Tenant root" };

      expect(toBffCompactOrganization(organization, true)).toEqual({
        ...organization,
        hasUnreadNotifications: true,
        subUnitType: undefined,
        parentTenants: undefined,
      });
    });

    it("should preserve selfcareId while returning parent and root tenants", () => {
      const organizationId = generateId<TenantId>();
      const parentTenantId = generateId<TenantId>();
      const rootTenantId = generateId<TenantId>();
      const selfcareId = generateId();
      const organization: agreementApi.CompactOrganization = {
        id: organizationId,
        name: "Tenant UO",
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: parentTenantId,
            name: "Tenant AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
        selfcareId,
      };

      expect(toBffCompactOrganization(organization)).toEqual({
        id: organizationId,
        name: "Tenant UO",
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: parentTenantId,
            name: "Tenant AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
        hasUnreadNotifications: false,
        selfcareId,
      });
    });
  });

  describe("agreement tenant hierarchy", () => {
    const parentTenantId = generateId<TenantId>();
    const rootTenantId = generateId<TenantId>();
    const parentTenants: tenantApi.ParentTenant[] = [
      {
        id: parentTenantId,
        name: "Tenant AOO",
        subUnitType: tenantUnitType.AOO,
      },
      { id: rootTenantId, name: "Tenant root" },
    ];
    const consumer: tenantApi.Tenant = {
      ...getMockedApiTenant({ attributes: [] }),
      subUnitType: tenantUnitType.UO,
      parentTenants,
    };
    const producer: tenantApi.Tenant = {
      ...getMockedApiTenant({ attributes: [] }),
      subUnitType: tenantUnitType.UO,
      parentTenants,
    };
    const delegate: tenantApi.Tenant = {
      ...getMockedApiTenant({ attributes: [] }),
      subUnitType: tenantUnitType.UO,
      parentTenants,
    };
    const descriptor: catalogApi.EServiceDescriptor = {
      ...getMockCatalogApiEServiceDescriptor(),
      attributes: { certified: [], declared: [], verified: [] },
    };
    const eservice: catalogApi.EService = {
      ...getMockCatalogApiEService(),
      producerId: producer.id,
      descriptors: [descriptor],
    };
    const agreement: agreementApi.Agreement = {
      ...getMockedApiAgreement({
        eserviceId: eservice.id,
        descriptorId: descriptor.id,
        consumerId: consumer.id,
        consumerDocuments: [],
        stamps: {},
      }),
      producerId: producer.id,
      certifiedAttributes: [],
      certifiedDiscreteAttributes: [],
      verifiedAttributes: [],
      declaredAttributes: [],
    };
    const delegation: delegationApi.Delegation = {
      ...getMockDelegationApiDelegation(),
      delegateId: delegate.id,
      delegatorId: consumer.id,
      eserviceId: eservice.id,
      state: delegationApi.DelegationState.Values.ACTIVE,
      kind: delegationApi.DelegationKind.Values.DELEGATED_CONSUMER,
    };
    const clients = {
      agreementProcessClient: {
        getAgreements: vi
          .fn()
          .mockResolvedValue({ results: [agreement], totalCount: 1 }),
      },
      inAppNotificationManagerClient: {
        filterUnreadNotifications: vi.fn().mockResolvedValue([]),
      },
      tenantProcessClient: {
        tenant: {
          getTenantContact: vi
            .fn()
            .mockResolvedValue({ address: "tenant@example.org" }),
          getTenant: vi.fn(({ params }: { params: { id: string } }) =>
            Promise.resolve(
              params.id === consumer.id
                ? consumer
                : params.id === delegate.id
                  ? delegate
                  : producer
            )
          ),
        },
      },
      catalogProcessClient: {
        getEServiceById: vi.fn().mockResolvedValue(eservice),
      },
      delegationProcessClient: {
        delegation: {
          getDelegations: vi
            .fn()
            .mockResolvedValue({ results: [delegation], totalCount: 1 }),
          getDelegation: vi.fn().mockResolvedValue(delegation),
        },
      },
      attributeProcessClient: {
        getBulkedAttributes: vi.fn().mockResolvedValue({ results: [] }),
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = {
      authData: { organizationId: consumer.id },
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const service = agreementServiceBuilder(clients, fileManager);
    const filters = {
      offset: 0,
      limit: 10,
      eservicesIds: [],
      consumersIds: [],
      producersIds: [],
      states: [],
    };

    it("should return producer, consumer and delegate hierarchy in consumer agreements", async () => {
      const result = await service.getConsumerAgreements(filters, ctx);
      expect(result.results[0].eservice.producer).toMatchObject({
        id: producer.id,
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: parentTenantId,
            name: "Tenant AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
      });
      expect(result.results[0].consumer).toMatchObject({
        id: consumer.id,
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: parentTenantId,
            name: "Tenant AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
      });
      expect(result.results[0].delegation?.delegate).toMatchObject({
        id: delegate.id,
        subUnitType: tenantUnitType.UO,
        parentTenants: [
          {
            id: parentTenantId,
            name: "Tenant AOO",
            subUnitType: tenantUnitType.AOO,
          },
          { id: rootTenantId, name: "Tenant root" },
        ],
      });
    });
  });
});
