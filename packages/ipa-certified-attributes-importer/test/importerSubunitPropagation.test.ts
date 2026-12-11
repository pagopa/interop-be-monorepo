/* eslint-disable functional/immutable-data */
import type { Attribute } from "pagopa-interop-models";

import { getMockAttribute } from "pagopa-interop-commons-test";
import { PUBLIC_ADMINISTRATIONS_IDENTIFIER } from "pagopa-interop-models";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TenantSeed } from "../src/services/ipaCertifiedAttributesImporterService.js";
import type { InternalCertifiedAttribute } from "../src/services/openDataService.js";

const enableSubunitPropagationOnMainEntityAttributesMock = vi.fn();
const createMainEntityAttributesForSubunitsMock = vi.fn(
  async (): Promise<{
    attributes: Attribute[];
    failedMainEntityAttributeCodes: Set<string>;
  }> => ({
    attributes: [],
    failedMainEntityAttributeCodes: new Set<string>(),
  })
);
const getNewAttributesMock = vi.fn((): InternalCertifiedAttribute[] => []);
const createNewAttributesMock = vi.fn(async () => []);
const getAttributesToRevokeMock = vi.fn(async () => []);
const excludeFailedAttributesFromSeedsMock = vi.fn((seeds) => seeds);
const getTenantUpsertDataMock = vi.fn((): TenantSeed[] => []);
const infoMock = vi.fn();

vi.mock("pagopa-interop-commons", async () => {
  const actual = await vi.importActual<typeof import("pagopa-interop-commons")>(
    "pagopa-interop-commons"
  );

  return {
    ...actual,
    InteropTokenGenerator: vi.fn(function () {
      return {};
    }),
    RefreshableInteropToken: class {
      init = vi.fn();
      get = vi.fn(async () => ({ serialized: "token" }));
    },
    getInteropHeaders: vi.fn(() => ({})),
    logger: vi.fn(() => ({
      info: infoMock,
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    })),
  };
});

vi.mock("pagopa-interop-readmodel", () => ({
  makeDrizzleConnectionWithCleanup: vi.fn(() => ({
    db: {},
    cleanup: vi.fn(),
  })),
  attributeReadModelServiceBuilder: vi.fn(),
  tenantReadModelServiceBuilder: vi.fn(),
}));

vi.mock("../src/services/readModelServiceSQL.js", () => ({
  readModelServiceBuilderSQL: vi.fn(() => ({
    getAttributes: vi.fn(async () => []),
    getIPATenants: vi.fn(async () => []),
  })),
}));

vi.mock("../src/services/openDataService.js", () => ({
  getRegistryData: vi.fn(async () => ({ institutions: [], attributes: [] })),
}));

vi.mock("../src/services/ipaCertifiedAttributesImporterService.js", () => ({
  createTenantProcessClient: vi.fn(),
  buildTenantsIndex: vi.fn(() => ({})),
  getTenantParentUpdates: vi.fn(() => []),
  updateTenantsParent: vi.fn(async () => 0),
  enableSubunitPropagationOnMainEntityAttributes:
    enableSubunitPropagationOnMainEntityAttributesMock,
  createMainEntityAttributesForSubunits:
    createMainEntityAttributesForSubunitsMock,
  getTenantUpsertData: getTenantUpsertDataMock,
  getNewAttributes: getNewAttributesMock,
  createNewAttributes: createNewAttributesMock,
  excludeFailedAttributesFromSeeds: excludeFailedAttributesFromSeedsMock,
  getAttributesToAssign: vi.fn(async () => []),
  assignNewAttributes: vi.fn(async () => 0),
  getAttributesToRevoke: getAttributesToRevokeMock,
  revokeAttributes: vi.fn(async () => 0),
}));

describe("IPA importer subunit propagation", () => {
  const runImporter = async (aooUoAttributes: boolean): Promise<void> => {
    vi.resetModules();
    const { config } = await import("../src/config/config.js");
    config.featureFlagAooUoAttributes = aooUoAttributes;

    await import("../src/index.js");
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    enableSubunitPropagationOnMainEntityAttributesMock.mockResolvedValue({
      attributes: [],
      attributeIdsExcludedFromAssignmentAndRevocation: new Set(),
      failures: 0,
    });
  });

  it("should enable the subunit propagation when the AOO/UO attributes feature flag is enabled", async () => {
    await runImporter(true);

    expect(
      enableSubunitPropagationOnMainEntityAttributesMock
    ).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBeUndefined();
  });

  it("should not enable the subunit propagation when the AOO/UO attributes feature flag is disabled", async () => {
    await runImporter(false);

    expect(
      enableSubunitPropagationOnMainEntityAttributesMock
    ).not.toHaveBeenCalled();
    expect(createMainEntityAttributesForSubunitsMock).not.toHaveBeenCalled();
  });

  it("should set the exit code to 1 when a propagation update fails", async () => {
    const mainEntityIpaCode = "c_h501";
    const attribute: Attribute = {
      ...getMockAttribute(),
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      code: mainEntityIpaCode,
    };
    createMainEntityAttributesForSubunitsMock.mockResolvedValueOnce({
      attributes: [attribute],
      failedMainEntityAttributeCodes: new Set(),
    });
    enableSubunitPropagationOnMainEntityAttributesMock.mockResolvedValue({
      attributes: [attribute],
      attributeIdsExcludedFromAssignmentAndRevocation: new Set([attribute.id]),
      failures: 1,
    });
    const seed: TenantSeed = {
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      originId: mainEntityIpaCode,
      description: "Roma Capitale",
      attributes: [
        { origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER, code: mainEntityIpaCode },
        { origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER, code: "L6" },
      ],
    };
    getTenantUpsertDataMock.mockReturnValueOnce([seed]);

    await runImporter(true);

    expect(process.exitCode).toBe(1);
    expect(infoMock).toHaveBeenCalledWith(
      expect.stringContaining("Failed propagation updates: 1")
    );
    expect(excludeFailedAttributesFromSeedsMock).toHaveBeenCalledWith(
      [{ ...seed, attributes: [seed.attributes[1]] }],
      expect.anything(),
      [],
      expect.anything()
    );
    expect(getAttributesToRevokeMock).toHaveBeenCalledWith(
      [seed],
      expect.anything(),
      expect.anything(),
      new Set([attribute.id])
    );
  });

  it("should not retry failed main entity creation in the same run and should report failure", async () => {
    const mainEntityIpaCode = "c_h501";
    const failedMainEntityAttribute: InternalCertifiedAttribute = {
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      code: mainEntityIpaCode,
      name: "Roma Capitale",
      description: "Roma Capitale",
    };
    const categoryAttributeToCreate: InternalCertifiedAttribute = {
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      code: "L6",
      name: "Comuni",
      description: "Comuni",
    };
    createMainEntityAttributesForSubunitsMock.mockResolvedValueOnce({
      attributes: [],
      failedMainEntityAttributeCodes: new Set([mainEntityIpaCode]),
    });
    const seed: TenantSeed = {
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      originId: mainEntityIpaCode,
      description: "Roma Capitale",
      attributes: [
        { origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER, code: mainEntityIpaCode },
        { origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER, code: "L6" },
        { origin: "OTHER", code: mainEntityIpaCode },
      ],
    };
    getTenantUpsertDataMock.mockReturnValueOnce([seed]);
    getNewAttributesMock.mockReturnValueOnce([
      failedMainEntityAttribute,
      categoryAttributeToCreate,
    ]);

    await runImporter(true);

    expect(createNewAttributesMock).toHaveBeenCalledWith(
      [categoryAttributeToCreate],
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything()
    );
    expect(getAttributesToRevokeMock).toHaveBeenCalled();
    expect(excludeFailedAttributesFromSeedsMock).toHaveBeenCalledWith(
      [{ ...seed, attributes: [seed.attributes[1], seed.attributes[2]] }],
      expect.anything(),
      [],
      expect.anything()
    );
    expect(process.exitCode).toBe(1);
  });

  it("should suspend a failed main entity attribute that appears after polling", async () => {
    const mainEntityIpaCode = "c_h501";
    const attribute: Attribute = {
      ...getMockAttribute(),
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      code: mainEntityIpaCode,
    };
    createMainEntityAttributesForSubunitsMock.mockResolvedValueOnce({
      attributes: [attribute],
      failedMainEntityAttributeCodes: new Set([mainEntityIpaCode]),
    });

    await runImporter(true);

    expect(
      enableSubunitPropagationOnMainEntityAttributesMock
    ).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      [],
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything()
    );
    expect(getAttributesToRevokeMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      new Set([attribute.id])
    );
    expect(process.exitCode).toBe(1);
  });

  it("should suspend a failed main entity attribute appearing during propagation polling", async () => {
    const mainEntityIpaCode = "c_h501";
    const attribute: Attribute = {
      ...getMockAttribute(),
      origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
      code: mainEntityIpaCode,
      subunitPropagationEnabled: true,
    };
    createMainEntityAttributesForSubunitsMock.mockResolvedValueOnce({
      attributes: [],
      failedMainEntityAttributeCodes: new Set([mainEntityIpaCode]),
    });
    enableSubunitPropagationOnMainEntityAttributesMock.mockResolvedValueOnce({
      attributes: [attribute],
      attributeIdsExcludedFromAssignmentAndRevocation: new Set(),
      failures: 0,
    });

    await runImporter(true);

    expect(getTenantUpsertDataMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      [attribute],
      new Set([attribute.id])
    );
    expect(getAttributesToRevokeMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      new Set([attribute.id])
    );
    expect(process.exitCode).toBe(1);
  });
});
