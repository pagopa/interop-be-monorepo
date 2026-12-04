/* eslint-disable functional/immutable-data */
import { beforeEach, describe, expect, it, vi } from "vitest";

const enableSubunitPropagationOnMainEntityAttributesMock = vi.fn();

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
      info: vi.fn(),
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
  getTenantUpsertData: vi.fn(() => []),
  getNewAttributes: vi.fn(() => ({ attributes: [], nameConflicts: [] })),
  createNewAttributes: vi.fn(async () => []),
  excludeFailedAttributesFromSeeds: vi.fn((seeds) => seeds),
  getAttributesToAssign: vi.fn(async () => []),
  assignNewAttributes: vi.fn(async () => 0),
  getAttributesToRevoke: vi.fn(async () => []),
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
  });

  it("should set the exit code to 1 when a propagation update fails", async () => {
    enableSubunitPropagationOnMainEntityAttributesMock.mockResolvedValue({
      attributes: [],
      attributeIdsExcludedFromAssignmentAndRevocation: new Set([
        "attribute-id",
      ]),
      failures: 1,
    });

    await runImporter(true);

    expect(process.exitCode).toBe(1);
  });
});
