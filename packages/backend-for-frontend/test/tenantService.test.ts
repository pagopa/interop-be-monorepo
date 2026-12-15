import {
  attributeRegistryApi,
  bffApi,
  tenantApi,
} from "pagopa-interop-api-clients";
import { genericLogger, WithLogger } from "pagopa-interop-commons";
import {
  getMockedApiAttribute,
  getMockedApiTenant,
} from "pagopa-interop-commons-test";
import {
  AttributeId,
  TenantId,
  generateId,
  tenantUnitType,
} from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import {
  tenantAttributeKind,
  toBffApiRequesterCertifiedAttributes,
} from "../src/api/tenantApiConverter.js";
import { tenantServiceBuilder } from "../src/services/tenantService.js";
import { BffAppContext } from "../src/utilities/context.js";

describe("tenantServiceBuilder.getTenant", () => {
  it("should merge certified and certified discrete attributes into the certified attributes", async () => {
    const tenantId = generateId<TenantId>();
    const certifiedAttributeId = generateId<AttributeId>();
    const certifiedAttributeWithFlagDisabledId = generateId<AttributeId>();
    const certifiedDiscreteAttributeId = generateId<AttributeId>();
    const certifiedAttributeWithoutFlagId = generateId<AttributeId>();
    const parentTenantId = generateId<TenantId>();
    const rootTenantId = generateId<TenantId>();
    const assignmentTimestamp = new Date().toISOString();

    const tenant: tenantApi.Tenant = {
      ...getMockedApiTenant({
        attributes: [
          {
            certified: {
              id: certifiedAttributeId,
              assignmentTimestamp,
            },
          },
          {
            certified: {
              id: certifiedAttributeWithFlagDisabledId,
              assignmentTimestamp,
            },
          },
          {
            certifiedDiscrete: {
              id: certifiedDiscreteAttributeId,
              assignmentTimestamp,
              discreteValue: 42,
            },
          },
          {
            certified: {
              id: certifiedAttributeWithoutFlagId,
              assignmentTimestamp,
            },
          },
        ],
      }),
      id: tenantId,
      mails: [],
      features: [],
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        {
          id: rootTenantId,
          name: "Tenant root",
        },
      ],
    };

    const registryCertifiedAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
        name: "tenant certified",
        description: "tenant certified description",
      }),
      subunitPropagationEnabled: true,
      id: certifiedAttributeId,
    };
    const registryCertifiedDiscreteAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED_DISCRETE,
        name: "tenant certified discrete",
        description: "tenant certified discrete description",
      }),
      id: certifiedDiscreteAttributeId,
    };
    const registryCertifiedAttributeWithFlagDisabled: attributeRegistryApi.Attribute =
      {
        ...getMockedApiAttribute({
          kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
          name: "tenant certified with propagation disabled",
          description: "tenant certified description",
        }),
        subunitPropagationEnabled: false,
        id: certifiedAttributeWithFlagDisabledId,
      };
    const registryCertifiedAttributeWithoutFlag: attributeRegistryApi.Attribute =
      {
        ...getMockedApiAttribute({
          kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
          name: "tenant certified without propagation flag",
          description: "tenant certified description",
        }),
        id: certifiedAttributeWithoutFlagId,
      };

    const tenantProcessClient = {
      tenant: {
        getTenantContact: vi
          .fn()
          .mockRejectedValue({ isAxiosError: true, response: { status: 404 } }),
        getTenant: vi.fn().mockResolvedValue(tenant),
      },
    };

    const attributeProcessClient = {
      getBulkedAttributes: vi.fn((attributeIds: string[]) =>
        Promise.resolve({
          results: [
            registryCertifiedAttribute,
            registryCertifiedAttributeWithFlagDisabled,
            registryCertifiedDiscreteAttribute,
            registryCertifiedAttributeWithoutFlag,
          ].filter((attribute) => attributeIds.includes(attribute.id)),
          totalCount: 4,
        })
      ),
    };

    const service = tenantServiceBuilder(
      tenantProcessClient as never,
      attributeProcessClient as never,
      {} as never,
      {} as never
    );

    const ctx = {
      authData: { organizationId: tenantId },
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await service.getTenant(tenantId, ctx);

    expect(result.parentTenants).toEqual([
      {
        id: parentTenantId,
        name: "Tenant AOO",
        subUnitType: tenantUnitType.AOO,
      },
      { id: rootTenantId, name: "Tenant root" },
    ]);
    expect(result.attributes.certified).toStrictEqual([
      {
        kind: tenantAttributeKind.certified,
        id: certifiedAttributeId,
        name: registryCertifiedAttribute.name,
        description: registryCertifiedAttribute.description,
        assignmentTimestamp,
        revocationTimestamp: undefined,
        subunitPropagationEnabled: true,
      },
      {
        kind: tenantAttributeKind.certified,
        id: certifiedAttributeWithFlagDisabledId,
        name: registryCertifiedAttributeWithFlagDisabled.name,
        description: registryCertifiedAttributeWithFlagDisabled.description,
        assignmentTimestamp,
        revocationTimestamp: undefined,
        subunitPropagationEnabled: false,
      },
      {
        kind: tenantAttributeKind.certified,
        id: certifiedAttributeWithoutFlagId,
        name: registryCertifiedAttributeWithoutFlag.name,
        description: registryCertifiedAttributeWithoutFlag.description,
        assignmentTimestamp,
        revocationTimestamp: undefined,
        subunitPropagationEnabled: undefined,
      },
      {
        kind: tenantAttributeKind.certifiedDiscrete,
        id: certifiedDiscreteAttributeId,
        name: registryCertifiedDiscreteAttribute.name,
        description: registryCertifiedDiscreteAttribute.description,
        assignmentTimestamp,
        revocationTimestamp: undefined,
        discreteValue: 42,
        subunitPropagationEnabled: undefined,
      },
    ]);
    bffApi.Tenant.parse(result);
    expect(result.attributes).not.toHaveProperty("certifiedDiscrete");
  });

  it("should set the DECLARED kind discriminator on declared attributes", async () => {
    const tenantId = generateId<TenantId>();
    const declaredAttributeId = generateId<AttributeId>();
    const assignmentTimestamp = new Date().toISOString();

    const tenant: tenantApi.Tenant = {
      ...getMockedApiTenant({
        attributes: [
          {
            declared: {
              id: declaredAttributeId,
              assignmentTimestamp,
            },
          },
        ],
      }),
      id: tenantId,
      mails: [],
      features: [],
    };

    const registryDeclaredAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.DECLARED,
        name: "tenant declared",
        description: "tenant declared description",
      }),
      id: declaredAttributeId,
    };

    const tenantProcessClient = {
      tenant: {
        getTenantContact: vi
          .fn()
          .mockRejectedValue({ isAxiosError: true, response: { status: 404 } }),
        getTenant: vi.fn().mockResolvedValue(tenant),
      },
    };

    const attributeProcessClient = {
      getBulkedAttributes: vi.fn((attributeIds: string[]) =>
        Promise.resolve({
          results: [registryDeclaredAttribute].filter((attribute) =>
            attributeIds.includes(attribute.id)
          ),
          totalCount: attributeIds.length,
        })
      ),
    };

    const service = tenantServiceBuilder(
      tenantProcessClient as never,
      attributeProcessClient as never,
      {} as never,
      {} as never
    );

    const ctx = {
      authData: { organizationId: tenantId },
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await service.getTenant(tenantId, ctx);

    expect(result.attributes.declared).toStrictEqual([
      {
        kind: tenantAttributeKind.declared,
        id: declaredAttributeId,
        name: registryDeclaredAttribute.name,
        description: registryDeclaredAttribute.description,
        assignmentTimestamp,
        revocationTimestamp: undefined,
        delegationId: undefined,
      },
    ]);
  });

  it("should set the VERIFIED kind discriminator on verified attributes", async () => {
    const tenantId = generateId<TenantId>();
    const verifiedAttributeId = generateId<AttributeId>();
    const assignmentTimestamp = new Date().toISOString();

    const tenant: tenantApi.Tenant = {
      ...getMockedApiTenant({
        attributes: [
          {
            verified: {
              id: verifiedAttributeId,
              assignmentTimestamp,
              verifiedBy: [],
              revokedBy: [],
            },
          },
        ],
      }),
      id: tenantId,
      mails: [],
      features: [],
    };

    const registryVerifiedAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.VERIFIED,
        name: "tenant verified",
        description: "tenant verified description",
      }),
      id: verifiedAttributeId,
    };

    const tenantProcessClient = {
      tenant: {
        getTenantContact: vi
          .fn()
          .mockRejectedValue({ isAxiosError: true, response: { status: 404 } }),
        getTenant: vi.fn().mockResolvedValue(tenant),
      },
    };

    const attributeProcessClient = {
      getBulkedAttributes: vi.fn((attributeIds: string[]) =>
        Promise.resolve({
          results: [registryVerifiedAttribute].filter((attribute) =>
            attributeIds.includes(attribute.id)
          ),
          totalCount: attributeIds.length,
        })
      ),
    };

    const service = tenantServiceBuilder(
      tenantProcessClient as never,
      attributeProcessClient as never,
      {} as never,
      {} as never
    );

    const ctx = {
      authData: { organizationId: tenantId },
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await service.getTenant(tenantId, ctx);

    expect(result.attributes.verified).toStrictEqual([
      {
        kind: tenantAttributeKind.verified,
        id: verifiedAttributeId,
        name: registryVerifiedAttribute.name,
        description: registryVerifiedAttribute.description,
        assignmentTimestamp,
        verifiedBy: [],
        revokedBy: [],
      },
    ]);
  });
});

describe("tenantServiceBuilder.getCertifiedAttributes", () => {
  it("should return certified and certified discrete attributes with their kind discriminator", async () => {
    const tenantId = generateId<TenantId>();
    const certifiedAttributeId = generateId<AttributeId>();
    const certifiedAttributeWithFlagDisabledId = generateId<AttributeId>();
    const certifiedDiscreteAttributeId = generateId<AttributeId>();
    const certifiedAttributeWithoutFlagId = generateId<AttributeId>();
    const assignmentTimestamp = new Date().toISOString();

    const tenant: tenantApi.Tenant = {
      ...getMockedApiTenant({
        attributes: [
          {
            certified: {
              id: certifiedAttributeId,
              assignmentTimestamp,
            },
          },
          {
            certified: {
              id: certifiedAttributeWithFlagDisabledId,
              assignmentTimestamp,
            },
          },
          {
            certifiedDiscrete: {
              id: certifiedDiscreteAttributeId,
              assignmentTimestamp,
              discreteValue: 42,
            },
          },
          {
            certified: {
              id: certifiedAttributeWithoutFlagId,
              assignmentTimestamp,
            },
          },
        ],
      }),
      id: tenantId,
      mails: [],
      features: [],
    };

    const registryCertifiedAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
      }),
      subunitPropagationEnabled: true,
      id: certifiedAttributeId,
    };
    const registryCertifiedDiscreteAttribute: attributeRegistryApi.Attribute = {
      ...getMockedApiAttribute({
        kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED_DISCRETE,
      }),
      id: certifiedDiscreteAttributeId,
    };
    const registryCertifiedAttributeWithFlagDisabled: attributeRegistryApi.Attribute =
      {
        ...getMockedApiAttribute({
          kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
        }),
        subunitPropagationEnabled: false,
        id: certifiedAttributeWithFlagDisabledId,
      };
    const registryCertifiedAttributeWithoutFlag: attributeRegistryApi.Attribute =
      {
        ...getMockedApiAttribute({
          kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
        }),
        id: certifiedAttributeWithoutFlagId,
      };

    const service = tenantServiceBuilder(
      {
        tenant: {
          getTenantContact: vi.fn().mockRejectedValue({
            isAxiosError: true,
            response: { status: 404 },
          }),
          getTenant: vi.fn().mockResolvedValue(tenant),
        },
      } as never,
      {
        getBulkedAttributes: vi.fn().mockResolvedValue({
          results: [
            registryCertifiedAttribute,
            registryCertifiedAttributeWithFlagDisabled,
            registryCertifiedDiscreteAttribute,
            registryCertifiedAttributeWithoutFlag,
          ],
          totalCount: 4,
        }),
      } as never,
      {} as never,
      {} as never
    );

    const ctx = {
      authData: { organizationId: tenantId },
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await service.getCertifiedAttributes(tenantId, ctx);
    bffApi.CertifiedAttributesResponse.parse(result);

    expect(result.attributes).toStrictEqual([
      expect.objectContaining({
        id: certifiedAttributeId,
        kind: tenantAttributeKind.certified,
        subunitPropagationEnabled: true,
      }),
      expect.objectContaining({
        id: certifiedAttributeWithFlagDisabledId,
        kind: tenantAttributeKind.certified,
        subunitPropagationEnabled: false,
      }),
      expect.objectContaining({
        id: certifiedAttributeWithoutFlagId,
        kind: tenantAttributeKind.certified,
        subunitPropagationEnabled: undefined,
      }),
      expect.objectContaining({
        id: certifiedDiscreteAttributeId,
        kind: tenantAttributeKind.certifiedDiscrete,
        discreteValue: 42,
        subunitPropagationEnabled: undefined,
      }),
    ]);
  });
});

describe("tenant certified attribute subunit propagation", () => {
  it.each([
    { value: true, expected: true },
    { value: false, expected: false },
    { value: undefined, expected: undefined },
  ])(
    "returns $expected when the registry flag is $value",
    async ({ value, expected }) => {
      const tenantId = generateId<TenantId>();
      const certifiedId = generateId<AttributeId>();
      const certifiedDiscreteId = generateId<AttributeId>();
      const assignmentTimestamp = new Date().toISOString();
      const tenant: tenantApi.Tenant = {
        ...getMockedApiTenant({
          attributes: [
            { certified: { id: certifiedId, assignmentTimestamp } },
            {
              certifiedDiscrete: {
                id: certifiedDiscreteId,
                assignmentTimestamp,
                discreteValue: 42,
              },
            },
          ],
        }),
        id: tenantId,
        mails: [],
        features: [],
      };
      const registryAttributes: attributeRegistryApi.Attribute[] = [
        {
          ...getMockedApiAttribute({
            kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED,
          }),
          id: certifiedId,
          ...(value !== undefined ? { subunitPropagationEnabled: value } : {}),
        },
        {
          ...getMockedApiAttribute({
            kind: attributeRegistryApi.AttributeKind.Values.CERTIFIED_DISCRETE,
          }),
          id: certifiedDiscreteId,
          ...(value !== undefined ? { subunitPropagationEnabled: value } : {}),
        },
      ];
      const service = tenantServiceBuilder(
        {
          tenant: {
            getTenant: vi.fn().mockResolvedValue(tenant),
            getTenantContact: vi.fn().mockRejectedValue({
              isAxiosError: true,
              response: { status: 404 },
            }),
          },
        } as never,
        {
          getBulkedAttributes: vi.fn().mockResolvedValue({
            results: registryAttributes,
            totalCount: registryAttributes.length,
          }),
        } as never,
        {} as never
      );
      const ctx = {
        authData: { organizationId: tenantId },
        headers: {
          "X-Correlation-Id": generateId(),
          Authorization: "authorization",
          "X-Forwarded-For": "x-forwarded-for",
        },
        logger: genericLogger,
      } as WithLogger<BffAppContext>;

      const tenantResult = await service.getTenant(tenantId, ctx);
      const certifiedResult = await service.getCertifiedAttributes(
        tenantId,
        ctx
      );
      const expectedAttributes = [
        expect.objectContaining({
          id: certifiedId,
          subunitPropagationEnabled: expected,
        }),
        expect.objectContaining({
          id: certifiedDiscreteId,
          subunitPropagationEnabled: expected,
        }),
      ];

      expect(tenantResult.attributes.certified).toEqual(expectedAttributes);
      expect(certifiedResult.attributes).toEqual(expectedAttributes);
      bffApi.Tenant.parse(tenantResult);
      bffApi.CertifiedAttributesResponse.parse(certifiedResult);
      if (value === undefined) {
        for (const attribute of [
          ...tenantResult.attributes.certified,
          ...certifiedResult.attributes,
        ]) {
          expect(JSON.parse(JSON.stringify(attribute))).not.toHaveProperty(
            "subunitPropagationEnabled"
          );
        }
      }
    }
  );
});

describe("tenantServiceBuilder.getProducers", () => {
  it("should preserve producer hierarchy and selfcareId from tenant-process", async () => {
    const producerId = generateId<TenantId>();
    const parentTenantId = generateId<TenantId>();
    const rootTenantId = generateId<TenantId>();
    const producer: tenantApi.Tenant = {
      ...getMockedApiTenant(),
      id: producerId,
      name: "Tenant UO",
      selfcareId: generateId(),
      subUnitType: tenantUnitType.UO,
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ],
    };
    const producerWithoutSelfcareId: tenantApi.Tenant = {
      ...getMockedApiTenant(),
      id: generateId<TenantId>(),
      name: "Tenant without selfcareId",
      selfcareId: undefined,
    };
    const service = tenantServiceBuilder(
      {
        tenant: {
          getProducers: vi.fn().mockResolvedValue({
            results: [producer, producerWithoutSelfcareId],
            totalCount: 2,
          }),
        },
      } as never,
      {} as never,
      {} as never
    );
    const ctx = {
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await service.getProducers("Tenant AOO", 0, 10, ctx);
    bffApi.CompactOrganizations.parse(result);

    expect(result.results).toEqual([
      {
        id: producerId,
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
        selfcareId: producer.selfcareId,
      },
      {
        id: producerWithoutSelfcareId.id,
        name: producerWithoutSelfcareId.name,
        subUnitType: undefined,
        parentTenants: undefined,
      },
    ]);
    expect(result.results[1]).not.toHaveProperty("selfcareId");
  });
});

describe("tenantServiceBuilder.getConsumers", () => {
  it("should preserve consumer hierarchy and selfcareId from tenant-process", async () => {
    const consumerId = generateId<TenantId>();
    const parentTenantId = generateId<TenantId>();
    const rootTenantId = generateId<TenantId>();
    const consumer: tenantApi.Tenant = {
      ...getMockedApiTenant(),
      id: consumerId,
      name: "Tenant UO",
      selfcareId: generateId(),
      subUnitType: tenantUnitType.UO,
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ],
    };
    const consumerWithoutSelfcareId: tenantApi.Tenant = {
      ...getMockedApiTenant(),
      id: generateId<TenantId>(),
      name: "Tenant without selfcareId",
      selfcareId: undefined,
    };
    const getConsumers = vi.fn().mockResolvedValue({
      results: [consumer, consumerWithoutSelfcareId],
      totalCount: 2,
    });
    const service = tenantServiceBuilder(
      {
        tenant: { getConsumers },
      } as never,
      {} as never,
      {} as never
    );
    const ctx = {
      headers: {
        "X-Correlation-Id": generateId(),
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await service.getConsumers("Tenant AOO", 0, 10, ctx);
    bffApi.CompactOrganizations.parse(result);

    expect(getConsumers).toHaveBeenCalledWith(
      expect.objectContaining({
        queries: { name: "Tenant AOO", offset: 0, limit: 10 },
      })
    );
    expect(result.results).toEqual([
      {
        id: consumerId,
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
        selfcareId: consumer.selfcareId,
      },
      {
        id: consumerWithoutSelfcareId.id,
        name: consumerWithoutSelfcareId.name,
        subUnitType: undefined,
        parentTenants: undefined,
      },
    ]);
    expect(result.results[1]).not.toHaveProperty("selfcareId");
  });
});

describe("toBffApiRequesterCertifiedAttributes", () => {
  const testCases: Array<{
    inputKind: tenantApi.CertifiedAttributeKind;
    expectedKind: bffApi.RequesterCertifiedAttribute["kind"];
  }> = [
    {
      inputKind: "CERTIFIED",
      expectedKind: tenantAttributeKind.certified,
    },
    {
      inputKind: "CERTIFIED_DISCRETE",
      expectedKind: tenantAttributeKind.certifiedDiscrete,
    },
  ];

  it.each(testCases)(
    "should preserve the $inputKind discriminator",
    ({ inputKind, expectedKind }) => {
      const input: tenantApi.CertifiedAttribute = {
        id: generateId(),
        name: "tenant",
        attributeId: generateId(),
        attributeName: "attribute",
        kind: inputKind,
      };

      const result: bffApi.RequesterCertifiedAttribute =
        toBffApiRequesterCertifiedAttributes(input);
      bffApi.RequesterCertifiedAttribute.parse(result);

      expect(result).toStrictEqual({
        tenantId: input.id,
        tenantName: input.name,
        attributeId: input.attributeId,
        attributeName: input.attributeName,
        kind: expectedKind,
        discreteValue: undefined,
      });
    }
  );

  it("should preserve the discreteValue of a discrete assignment", () => {
    const input: tenantApi.CertifiedAttribute = {
      id: generateId(),
      name: "tenant",
      attributeId: generateId(),
      attributeName: "attribute",
      kind: "CERTIFIED_DISCRETE",
      discreteValue: 42,
    };

    const result: bffApi.RequesterCertifiedAttribute =
      toBffApiRequesterCertifiedAttributes(input);
    bffApi.RequesterCertifiedAttribute.parse(result);

    expect(result.discreteValue).toBe(input.discreteValue);
  });

  it("should propagate the assigned tenant hierarchy", () => {
    const parentTenantId = generateId<TenantId>();
    const rootTenantId = generateId<TenantId>();
    const input: tenantApi.CertifiedAttribute = {
      id: generateId(),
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
      attributeId: generateId(),
      attributeName: "attribute",
      kind: "CERTIFIED",
    };

    const result = toBffApiRequesterCertifiedAttributes(input);

    expect(result).toMatchObject({
      tenantSubUnitType: tenantUnitType.UO,
      parentTenants: [
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ],
    });
    bffApi.RequesterCertifiedAttribute.parse(result);
  });
});
