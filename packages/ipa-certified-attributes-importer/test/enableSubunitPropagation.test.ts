import { Logger, InteropHeaders } from "pagopa-interop-commons";
import { getMockAttribute, getMockTenant } from "pagopa-interop-commons-test";
import {
  Attribute,
  ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  Tenant,
  attributeKind,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config } from "../src/config/config.js";
import { Institution } from "../src/services/openDataExtractor.js";
import { RegistryData } from "../src/services/openDataService.js";
import { agency, aoo } from "./expectation.js";

const internalUpdateAttributeSubunitPropagationFlagMock = vi.fn();
const createInternalCertifiedAttributeMock = vi.fn();

vi.mock("pagopa-interop-api-clients", async () => {
  const actual = await vi.importActual<
    typeof import("pagopa-interop-api-clients")
  >("pagopa-interop-api-clients");

  return {
    ...actual,
    attributeRegistryApi: {
      ...actual.attributeRegistryApi,
      createAttributeApiClient: vi.fn(() => ({
        internalUpdateAttributeSubunitPropagationFlag:
          internalUpdateAttributeSubunitPropagationFlagMock,
        createInternalCertifiedAttribute: createInternalCertifiedAttributeMock,
      })),
    },
  };
});

const {
  createMainEntityAttributesForSubunits,
  enableSubunitPropagationOnMainEntityAttributes,
  getTenantUpsertData,
} = await import("../src/services/ipaCertifiedAttributesImporterService.js");

describe("Enable subunit propagation", () => {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;
  const headers = {} as InteropHeaders;
  const pollingConfig = {
    defaultPollingMaxRetries: 2,
    defaultPollingRetryDelay: 0,
  };

  const aooInstitution: Institution = aoo[0];
  const entityCode = aooInstitution.subUnit?.entityIpaCode ?? "";
  const registryData = { institutions: [aooInstitution], attributes: [] };
  const aooTenant: Tenant = {
    ...getMockTenant(),
    externalId: {
      origin: aooInstitution.origin,
      value: aooInstitution.originId,
    },
  };

  const getEntityAttribute = (
    subunitPropagationEnabled?: boolean
  ): Attribute => ({
    ...getMockAttribute(attributeKind.certified),
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    code: entityCode,
    subunitPropagationEnabled,
  });
  const mainEntity: Institution = {
    ...agency[0],
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    originId: entityCode,
  };
  const registryWithMainEntity: RegistryData = {
    institutions: [mainEntity, aooInstitution],
    attributes: [],
  };

  afterEach(() => {
    config.featureFlagAooUoAttributes = false;
  });

  const run = (
    platformAttributes: Attribute[],
    readModelAttributes: Attribute[],
    institutions: RegistryData = registryData
  ): ReturnType<typeof enableSubunitPropagationOnMainEntityAttributes> =>
    enableSubunitPropagationOnMainEntityAttributes(
      institutions,
      [aooTenant],
      platformAttributes,
      { getAttributes: vi.fn(async () => readModelAttributes) } as never,
      headers,
      logger,
      "http://attribute-registry",
      pollingConfig
    );

  beforeEach(() => {
    vi.clearAllMocks();
    createInternalCertifiedAttributeMock.mockResolvedValue(undefined);
    internalUpdateAttributeSubunitPropagationFlagMock.mockResolvedValue(
      undefined
    );
  });

  it.each([false, undefined])(
    "should enable the subunit propagation flag when its value is %s and use the confirmed attributes",
    async (initialValue) => {
      const attribute = getEntityAttribute(initialValue);

      const result = await run(
        [attribute],
        [{ ...attribute, subunitPropagationEnabled: true }]
      );

      expect(
        internalUpdateAttributeSubunitPropagationFlagMock
      ).toHaveBeenCalledWith(
        { subunitPropagationEnabled: true },
        { params: { attributeId: attribute.id }, headers }
      );
      expect(result.attributeIdsExcludedFromAssignmentAndRevocation.size).toBe(
        0
      );
      expect(result.failures).toBe(0);
      expect(result.attributes[0].subunitPropagationEnabled).toBe(true);
    }
  );

  it("should not call the process when the subunit propagation flag is already enabled", async () => {
    const attribute = getEntityAttribute(true);

    const result = await run([attribute], [attribute]);

    expect(
      internalUpdateAttributeSubunitPropagationFlagMock
    ).not.toHaveBeenCalled();
    expect(result.failures).toBe(0);
  });

  it("should not enable the subunit propagation flag for an entity having only SCEC subunits", async () => {
    const attribute = getEntityAttribute(false);
    const scecAoo: Institution = {
      ...aooInstitution,
      category: ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
    };

    await run([attribute], [attribute], {
      institutions: [scecAoo],
      attributes: [],
    });

    expect(
      internalUpdateAttributeSubunitPropagationFlagMock
    ).not.toHaveBeenCalled();
  });

  it("should suspend the attribute when the update fails", async () => {
    const attribute = getEntityAttribute(false);
    internalUpdateAttributeSubunitPropagationFlagMock.mockRejectedValueOnce(
      new Error("update failed")
    );

    const result = await run([attribute], [attribute]);

    expect(result.attributeIdsExcludedFromAssignmentAndRevocation).toEqual(
      new Set([attribute.id])
    );
    expect(result.failures).toBe(1);
  });

  it("should suspend the attribute when the read model does not confirm the update", async () => {
    const attribute = getEntityAttribute(false);

    const result = await run([attribute], [attribute]);

    expect(result.attributeIdsExcludedFromAssignmentAndRevocation).toEqual(
      new Set([attribute.id])
    );
    expect(result.failures).toBe(1);
  });

  it("should create a missing main entity attribute before enabling propagation for an onboarded subunit", async () => {
    const attribute = getEntityAttribute(false);
    const enabledAttribute: Attribute = {
      ...attribute,
      subunitPropagationEnabled: true,
    };
    const getAttributes = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([attribute])
      .mockResolvedValueOnce([attribute])
      .mockResolvedValueOnce([enabledAttribute]);
    const readModel = { getAttributes } as never;

    const creation = await createMainEntityAttributesForSubunits(
      registryWithMainEntity,
      [aooTenant],
      [],
      readModel,
      headers,
      logger,
      "http://attribute-registry",
      0,
      2
    );
    expect(createInternalCertifiedAttributeMock).toHaveBeenCalledWith(
      {
        origin: mainEntity.origin,
        code: entityCode,
        name: mainEntity.description,
        description: mainEntity.description,
      },
      { headers }
    );
    expect(creation.failedMainEntityAttributeCodes.size).toBe(0);
    const result = await enableSubunitPropagationOnMainEntityAttributes(
      registryWithMainEntity,
      [aooTenant],
      creation.attributes,
      readModel,
      headers,
      logger,
      "http://attribute-registry",
      pollingConfig
    );
    expect(
      createInternalCertifiedAttributeMock.mock.invocationCallOrder[0]
    ).toBeLessThan(
      internalUpdateAttributeSubunitPropagationFlagMock.mock
        .invocationCallOrder[0]
    );
    config.featureFlagAooUoAttributes = true;
    expect(
      getTenantUpsertData(
        registryWithMainEntity,
        [aooTenant],
        [],
        result.attributes
      )[0].attributes
    ).toContainEqual({
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      code: entityCode,
    });
  });

  it.each(["creation", "polling"])(
    "should report a main entity attribute failure during %s and retry in the next run",
    async (failure) => {
      const attribute = getEntityAttribute(false);
      if (failure === "creation") {
        createInternalCertifiedAttributeMock.mockRejectedValueOnce(
          new Error("creation failed")
        );
      }
      const getAttributes = vi.fn(async (): Promise<Attribute[]> => []);
      const readModel = { getAttributes } as never;
      const result = await createMainEntityAttributesForSubunits(
        registryWithMainEntity,
        [aooTenant],
        [],
        readModel,
        headers,
        logger,
        "http://attribute-registry",
        0,
        1
      );
      expect(result.failedMainEntityAttributeCodes).toEqual(
        new Set([entityCode])
      );
      expect(logger.error).toHaveBeenCalled();
      expect(
        internalUpdateAttributeSubunitPropagationFlagMock
      ).not.toHaveBeenCalled();

      getAttributes.mockResolvedValue([attribute]);
      const retry = await createMainEntityAttributesForSubunits(
        registryWithMainEntity,
        [aooTenant],
        [],
        readModel,
        headers,
        logger,
        "http://attribute-registry",
        0,
        1
      );
      expect(retry.failedMainEntityAttributeCodes.size).toBe(0);
      expect(retry.attributes).toEqual([attribute]);
      expect(createInternalCertifiedAttributeMock).toHaveBeenCalledTimes(2);
    }
  );

  it("should not create existing attributes or attributes for non-onboarded or SCEC subunits", async () => {
    const attribute = getEntityAttribute(false);
    const scecAoo: Institution = {
      ...aooInstitution,
      category: ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
    };
    for (const [data, tenants, attributes] of [
      [registryWithMainEntity, [aooTenant], [attribute]],
      [registryWithMainEntity, [], []],
      [
        { institutions: [mainEntity, scecAoo], attributes: [] },
        [aooTenant],
        [],
      ],
    ] satisfies Array<[RegistryData, Tenant[], Attribute[]]>) {
      await createMainEntityAttributesForSubunits(
        data,
        tenants,
        attributes,
        { getAttributes: vi.fn() } as never,
        headers,
        logger,
        "http://attribute-registry",
        0,
        1
      );
    }
    expect(createInternalCertifiedAttributeMock).not.toHaveBeenCalled();
  });

  it("should report a missing main entity in IPA data without attempting creation", async () => {
    const result = await createMainEntityAttributesForSubunits(
      registryData,
      [aooTenant],
      [],
      { getAttributes: vi.fn() } as never,
      headers,
      logger,
      "http://attribute-registry",
      0,
      1
    );
    expect(result.failedMainEntityAttributeCodes).toEqual(
      new Set([entityCode])
    );
    expect(logger.error).toHaveBeenCalledWith(
      `Cannot create IPA attribute for main entity ${entityCode}: institution not found in IPA data`
    );
    expect(createInternalCertifiedAttributeMock).not.toHaveBeenCalled();
  });

  it("should create a shared main entity attribute only once and continue after another creation fails", async () => {
    if (!aooInstitution.subUnit) {
      throw new Error("Missing subunit in test fixture");
    }
    const secondEntity: Institution = {
      ...mainEntity,
      originId: "c_f205",
      description: "Comune di Milano",
    };
    const sharedSubunit: Institution = {
      ...aooInstitution,
      originId: "SHARED",
    };
    const otherSubunit: Institution = {
      ...aooInstitution,
      originId: "OTHER-SUBUNIT",
      subUnit: {
        ...aooInstitution.subUnit,
        entityIpaCode: secondEntity.originId,
      },
    };
    const tenants: Tenant[] = [aooInstitution, sharedSubunit, otherSubunit].map(
      (institution) => ({
        ...getMockTenant(),
        externalId: { origin: institution.origin, value: institution.originId },
      })
    );
    const attribute = getEntityAttribute(false);
    createInternalCertifiedAttributeMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("creation failed"));
    const result = await createMainEntityAttributesForSubunits(
      {
        institutions: [
          mainEntity,
          secondEntity,
          aooInstitution,
          sharedSubunit,
          otherSubunit,
        ],
        attributes: [],
      },
      tenants,
      [],
      { getAttributes: vi.fn(async () => [attribute]) } as never,
      headers,
      logger,
      "http://attribute-registry",
      0,
      1
    );

    expect(createInternalCertifiedAttributeMock).toHaveBeenCalledTimes(2);
    expect(result.attributes).toEqual([attribute]);
    expect(result.failedMainEntityAttributeCodes).toEqual(
      new Set([secondEntity.originId])
    );
  });
});
