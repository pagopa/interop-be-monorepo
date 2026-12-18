/* eslint-disable functional/no-let */
import { catalogApi } from "pagopa-interop-api-clients";
import {
  getMockAgreement,
  getMockAuthData,
  getMockContext,
  getMockDelegation,
  getMockDescriptor,
  getMockEService,
  getMockTenant,
} from "pagopa-interop-commons-test";
import {
  Agreement,
  AgreementState,
  agreementState,
  ArchivingSchedule,
  archivingScope,
  ArchivingScope,
  delegationKind,
  delegationState,
  Descriptor,
  DescriptorId,
  descriptorState,
  DescriptorState,
  EService,
  EServiceId,
  featureFlagNotEnabled,
  generateId,
  operationForbidden,
  Tenant,
  TenantId,
  TenantKind,
  tenantKind,
  UserId,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  eServiceDescriptorNotFound,
  eServiceNotFound,
  notValidDescriptorState,
} from "../../src/model/domain/errors.js";
import {
  addOneAgreement,
  addOneDelegation,
  addOneEService,
  addOneTenant,
  catalogService,
} from "../integrationUtils.js";

const day = (n: number): Date => new Date(Date.UTC(2025, 0, n));

// Must stay in the future: past schedules are no longer "being archived".
const archivableOn = new Date(
  Date.UTC(new Date().getUTCFullYear() + 1, 10, 30)
);

const getExpiredArchivingSchedule = (): ArchivingSchedule => ({
  ...getMockArchivingSchedule(),
  archivableOn: day(1),
});

const getMockArchivingSchedule = (
  scope: ArchivingScope = archivingScope.descriptor
): ArchivingSchedule => ({
  archivableOn,
  startedAt: day(1),
  scope,
  gracePeriodDays: 30,
});

const getArchivingDescriptor = (
  version: string,
  state: DescriptorState = descriptorState.archiving,
  // null builds a descriptor without archiving schedule.
  archivingSchedule: ArchivingSchedule | null = getMockArchivingSchedule()
): Descriptor => ({
  ...getMockDescriptor(state),
  version,
  archivingSchedule: archivingSchedule ?? undefined,
});

describe("getProducerEServiceMonitoringArchivingAgreements", () => {
  const defaultQueries = { offset: 0, limit: 50 };

  let producerId: TenantId;
  let descriptor: Descriptor;
  let eservice: EService;

  beforeEach(() => {
    config.featureFlagProducerDashboard = true;
    producerId = generateId<TenantId>();
    descriptor = getArchivingDescriptor("2");
    eservice = {
      ...getMockEService(generateId<EServiceId>(), producerId),
      name: "Anagrafe",
      descriptors: [descriptor],
    };
  });

  afterEach(() => {
    config.featureFlagProducerDashboard = false;
  });

  const addConsumer = async (
    name: string,
    // null builds a tenant without kind.
    kind: TenantKind | null = tenantKind.PA
  ): Promise<Tenant> => {
    const tenant: Tenant = {
      ...getMockTenant(),
      name,
      kind: kind ?? undefined,
    };
    await addOneTenant(tenant);
    return tenant;
  };

  const addAgreement = async ({
    consumer,
    state = agreementState.active,
    descriptorId = descriptor.id,
    submittedAt,
    createdAt = day(1),
  }: {
    consumer: Tenant;
    state?: AgreementState;
    descriptorId?: DescriptorId;
    submittedAt?: Date;
    createdAt?: Date;
  }): Promise<Agreement> => {
    const agreement: Agreement = {
      ...getMockAgreement(eservice.id, consumer.id, state),
      producerId,
      descriptorId,
      createdAt,
      stamps: submittedAt
        ? { submission: { who: generateId<UserId>(), when: submittedAt } }
        : {},
    };
    await addOneAgreement(agreement);
    return agreement;
  };

  const toResult = (
    agreement: Agreement,
    consumer: Tenant,
    submittedAt: Date
  ): catalogApi.ProducerEServiceMonitoringArchivingAgreementsItem => ({
    agreement: {
      id: agreement.id,
      state: agreement.state === agreementState.active ? "ACTIVE" : "SUSPENDED",
    },
    consumer: { id: consumer.id, name: consumer.name, kind: consumer.kind },
    submittedAt: submittedAt.toJSON(),
  });

  const getArchivingAgreements = (
    queries: {
      offset: number;
      limit: number;
      q?: string;
      sortBy?: catalogApi.DateNameSortBy;
    } = defaultQueries,
    requesterId: TenantId = producerId,
    descriptorId: DescriptorId = descriptor.id,
    eserviceId: EServiceId = eservice.id
  ): Promise<catalogApi.ProducerEServiceMonitoringArchivingAgreements> =>
    catalogService.getProducerEServiceMonitoringArchivingAgreements(
      eserviceId,
      descriptorId,
      queries,
      getMockContext({ authData: getMockAuthData(requesterId) })
    );

  it("should return the header and the active and suspended agreements of the descriptor", async () => {
    await addOneEService(eservice);
    const romaConsumer = await addConsumer("Comune di Roma");
    const milanoConsumer = await addConsumer("Comune di Milano", null);
    const otherConsumer = await addConsumer("Comune di Torino");

    const activeAgreement = await addAgreement({
      consumer: romaConsumer,
      submittedAt: day(10),
    });
    const suspendedAgreement = await addAgreement({
      consumer: milanoConsumer,
      state: agreementState.suspended,
      submittedAt: day(5),
    });
    await Promise.all(
      [
        agreementState.draft,
        agreementState.pending,
        agreementState.archived,
        agreementState.rejected,
        agreementState.missingCertifiedAttributes,
      ].map((state) =>
        addAgreement({ consumer: otherConsumer, state, submittedAt: day(20) })
      )
    );

    const result = await getArchivingAgreements();

    expect(result).toEqual({
      eservice: { id: eservice.id, name: "Anagrafe" },
      version: "2",
      otherVersions: [],
      archivableOn: archivableOn.toJSON(),
      results: [
        toResult(activeAgreement, romaConsumer, day(10)),
        toResult(suspendedAgreement, milanoConsumer, day(5)),
      ],
      pagination: { offset: 0, limit: 50, totalCount: 2 },
    });
    expect(result.results[1].consumer.kind).toBeUndefined();
  });

  it("should exclude the agreements on other descriptors", async () => {
    const otherDescriptor = getArchivingDescriptor("1");
    eservice = { ...eservice, descriptors: [otherDescriptor, descriptor] };
    await addOneEService(eservice);
    const consumer = await addConsumer("Comune di Roma");
    const agreement = await addAgreement({ consumer, submittedAt: day(3) });
    await addAgreement({ consumer, descriptorId: otherDescriptor.id });
    await addAgreement({
      consumer,
      descriptorId: generateId<DescriptorId>(),
    });

    const result = await getArchivingAgreements();

    expect(result.results).toEqual([toResult(agreement, consumer, day(3))]);
    expect(result.pagination.totalCount).toBe(1);
  });

  it("should use the submission stamp as submittedAt, falling back to createdAt", async () => {
    await addOneEService(eservice);
    const stampConsumer = await addConsumer("Stamp");
    const fallbackConsumer = await addConsumer("Fallback");
    const withStamp = await addAgreement({
      consumer: stampConsumer,
      submittedAt: day(4),
      createdAt: day(2),
    });
    const withoutStamp = await addAgreement({
      consumer: fallbackConsumer,
      createdAt: day(3),
    });

    const result = await getArchivingAgreements();

    expect(result.results).toEqual([
      toResult(withStamp, stampConsumer, day(4)),
      toResult(withoutStamp, fallbackConsumer, day(3)),
    ]);
  });

  it("should list in otherVersions only the other versions being archived, ordered by version", async () => {
    const version1 = getArchivingDescriptor(
      "1",
      descriptorState.archivingSuspended
    );
    const version10 = getArchivingDescriptor("10");
    eservice = {
      ...eservice,
      descriptors: [
        version10,
        descriptor,
        getArchivingDescriptor("3", descriptorState.published, null),
        getArchivingDescriptor("4", descriptorState.archived),
        getArchivingDescriptor("5", descriptorState.archiving, null),
        getArchivingDescriptor(
          "6",
          descriptorState.archiving,
          getExpiredArchivingSchedule()
        ),
        version1,
      ],
    };
    await addOneEService(eservice);

    const result = await getArchivingAgreements();

    expect(result.otherVersions).toEqual([
      { descriptorId: version1.id, version: "1" },
      { descriptorId: version10.id, version: "10" },
    ]);
  });

  it("should list every version when the whole e-service is being archived", async () => {
    const eserviceSchedule = getMockArchivingSchedule(archivingScope.eservice);
    const version1 = getArchivingDescriptor(
      "1",
      descriptorState.archiving,
      eserviceSchedule
    );
    const version3 = getArchivingDescriptor(
      "3",
      descriptorState.archivingSuspended,
      eserviceSchedule
    );
    descriptor = getArchivingDescriptor(
      "2",
      descriptorState.archiving,
      eserviceSchedule
    );
    eservice = { ...eservice, descriptors: [version3, descriptor, version1] };
    await addOneEService(eservice);
    const consumer = await addConsumer("Comune di Roma");
    const agreement = await addAgreement({ consumer, submittedAt: day(6) });

    const result = await getArchivingAgreements();

    expect(result.version).toBe("2");
    expect(result.archivableOn).toBe(archivableOn.toJSON());
    expect(result.otherVersions).toEqual([
      { descriptorId: version1.id, version: "1" },
      { descriptorId: version3.id, version: "3" },
    ]);
    expect(result.results).toEqual([toResult(agreement, consumer, day(6))]);
  });

  it("should accept a descriptor in ArchivingSuspended", async () => {
    descriptor = getArchivingDescriptor(
      "2",
      descriptorState.archivingSuspended
    );
    eservice = { ...eservice, descriptors: [descriptor] };
    await addOneEService(eservice);

    const result = await getArchivingAgreements();

    expect(result.version).toBe("2");
    expect(result.archivableOn).toBe(archivableOn.toJSON());
  });

  it.each([
    descriptorState.draft,
    descriptorState.waitingForApproval,
    descriptorState.published,
    descriptorState.deprecated,
    descriptorState.suspended,
    descriptorState.archived,
  ])(
    "should throw notValidDescriptorState if the descriptor is in state %s",
    async (state) => {
      descriptor = getArchivingDescriptor("2", state);
      eservice = { ...eservice, descriptors: [descriptor] };
      await addOneEService(eservice);

      await expect(getArchivingAgreements()).rejects.toThrowError(
        notValidDescriptorState(descriptor.id, state)
      );
    }
  );

  it("should throw notValidDescriptorState if the descriptor has no archiving schedule", async () => {
    descriptor = getArchivingDescriptor("2", descriptorState.archiving, null);
    eservice = { ...eservice, descriptors: [descriptor] };
    await addOneEService(eservice);

    await expect(getArchivingAgreements()).rejects.toThrowError(
      notValidDescriptorState(descriptor.id, descriptorState.archiving)
    );
  });

  it("should throw notValidDescriptorState if the archiving schedule is already expired", async () => {
    descriptor = getArchivingDescriptor(
      "2",
      descriptorState.archiving,
      getExpiredArchivingSchedule()
    );
    eservice = { ...eservice, descriptors: [descriptor] };
    await addOneEService(eservice);

    await expect(getArchivingAgreements()).rejects.toThrowError(
      notValidDescriptorState(descriptor.id, descriptorState.archiving)
    );
  });

  it("should throw featureFlagNotEnabled when the feature flag is disabled", async () => {
    config.featureFlagProducerDashboard = false;
    await addOneEService(eservice);

    await expect(getArchivingAgreements()).rejects.toThrowError(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );
  });

  it("should throw eServiceNotFound if the e-service does not exist", async () => {
    await expect(getArchivingAgreements()).rejects.toThrowError(
      eServiceNotFound(eservice.id)
    );
  });

  it("should throw eServiceDescriptorNotFound if the descriptor does not exist", async () => {
    await addOneEService(eservice);
    const missingDescriptorId = generateId<DescriptorId>();

    await expect(
      getArchivingAgreements(defaultQueries, producerId, missingDescriptorId)
    ).rejects.toThrowError(
      eServiceDescriptorNotFound(eservice.id, missingDescriptorId)
    );
  });

  it("should throw operationForbidden if the requester is neither the producer nor a delegate", async () => {
    await addOneEService(eservice);

    await expect(
      getArchivingAgreements(defaultQueries, generateId<TenantId>())
    ).rejects.toThrowError(operationForbidden);
  });

  it("should throw operationForbidden if the requester has a non active delegation", async () => {
    await addOneEService(eservice);
    const delegateId = generateId<TenantId>();
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        delegatorId: producerId,
        delegateId,
        eserviceId: eservice.id,
        state: delegationState.revoked,
      })
    );

    await expect(
      getArchivingAgreements(defaultQueries, delegateId)
    ).rejects.toThrowError(operationForbidden);
  });

  it("should allow the delegate producer", async () => {
    await addOneEService(eservice);
    const delegateId = generateId<TenantId>();
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        delegatorId: producerId,
        delegateId,
        eserviceId: eservice.id,
        state: delegationState.active,
      })
    );
    const consumer = await addConsumer("Comune di Roma");
    const agreement = await addAgreement({ consumer, submittedAt: day(7) });

    const result = await getArchivingAgreements(defaultQueries, delegateId);

    expect(result.results).toEqual([toResult(agreement, consumer, day(7))]);
  });

  it("should filter by consumer name, case insensitive, escaping LIKE special characters", async () => {
    await addOneEService(eservice);
    const percentConsumer = await addConsumer("Comune 100% digitale");
    const underscoreConsumer = await addConsumer("Comune_Roma");
    const plainConsumer = await addConsumer("ComuneXRoma 100");
    const percentAgreement = await addAgreement({
      consumer: percentConsumer,
      submittedAt: day(3),
    });
    const underscoreAgreement = await addAgreement({
      consumer: underscoreConsumer,
      submittedAt: day(2),
    });
    const plainAgreement = await addAgreement({
      consumer: plainConsumer,
      submittedAt: day(1),
    });

    const percent = await getArchivingAgreements({ ...defaultQueries, q: "%" });
    expect(percent.results).toEqual([
      toResult(percentAgreement, percentConsumer, day(3)),
    ]);
    expect(percent.pagination.totalCount).toBe(1);

    const underscore = await getArchivingAgreements({
      ...defaultQueries,
      q: "_",
    });
    expect(underscore.results).toEqual([
      toResult(underscoreAgreement, underscoreConsumer, day(2)),
    ]);
    expect(underscore.pagination.totalCount).toBe(1);

    const caseInsensitive = await getArchivingAgreements({
      ...defaultQueries,
      q: "comune",
    });
    expect(caseInsensitive.results).toEqual([
      toResult(percentAgreement, percentConsumer, day(3)),
      toResult(underscoreAgreement, underscoreConsumer, day(2)),
      toResult(plainAgreement, plainConsumer, day(1)),
    ]);
    expect(caseInsensitive.pagination.totalCount).toBe(3);

    const none = await getArchivingAgreements({
      ...defaultQueries,
      q: "Milano",
    });
    expect(none.results).toEqual([]);
    expect(none.pagination.totalCount).toBe(0);
  });

  describe("sorting", () => {
    let alpha: { agreement: Agreement; consumer: Tenant };
    let beta: { agreement: Agreement; consumer: Tenant };
    let gamma: { agreement: Agreement; consumer: Tenant };

    beforeEach(async () => {
      await addOneEService(eservice);
      const add = async (
        name: string,
        submittedAt: Date
      ): Promise<{ agreement: Agreement; consumer: Tenant }> => {
        const consumer = await addConsumer(name);
        const agreement = await addAgreement({ consumer, submittedAt });
        return { agreement, consumer };
      };
      // Names and dates are ordered in opposite directions.
      alpha = await add("alpha", day(3));
      beta = await add("Beta", day(2));
      gamma = await add("gamma", day(1));
    });

    const ids = (
      result: catalogApi.ProducerEServiceMonitoringArchivingAgreements
    ): string[] => result.results.map((r) => r.agreement.id);

    it("should sort by submittedAt descending by default", async () => {
      expect(ids(await getArchivingAgreements())).toEqual([
        alpha.agreement.id,
        beta.agreement.id,
        gamma.agreement.id,
      ]);
    });

    it.each<[catalogApi.DateNameSortBy, () => string[]]>([
      [
        "DATE_DESC",
        () => [alpha.agreement.id, beta.agreement.id, gamma.agreement.id],
      ],
      [
        "DATE_ASC",
        () => [gamma.agreement.id, beta.agreement.id, alpha.agreement.id],
      ],
      [
        "NAME_ASC",
        () => [alpha.agreement.id, beta.agreement.id, gamma.agreement.id],
      ],
      [
        "NAME_DESC",
        () => [gamma.agreement.id, beta.agreement.id, alpha.agreement.id],
      ],
    ])("should sort by %s", async (sortBy, expected) => {
      expect(
        ids(await getArchivingAgreements({ ...defaultQueries, sortBy }))
      ).toEqual(expected());
    });

    it("should break ties by agreement id", async () => {
      const consumer = await addConsumer("delta");
      const sameDate = await Promise.all([
        addAgreement({ consumer, submittedAt: day(9) }),
        addAgreement({ consumer, submittedAt: day(9) }),
        addAgreement({ consumer, submittedAt: day(9) }),
      ]);

      const result = await getArchivingAgreements({
        ...defaultQueries,
        q: "delta",
      });

      expect(ids(result)).toEqual(sameDate.map((a) => a.id).sort());
    });

    it("should paginate the sorted results", async () => {
      const firstPage = await getArchivingAgreements({
        offset: 0,
        limit: 2,
        sortBy: "NAME_ASC",
      });
      const secondPage = await getArchivingAgreements({
        offset: 2,
        limit: 2,
        sortBy: "NAME_ASC",
      });

      expect(ids(firstPage)).toEqual([alpha.agreement.id, beta.agreement.id]);
      expect(firstPage.pagination).toEqual({
        offset: 0,
        limit: 2,
        totalCount: 3,
      });
      expect(ids(secondPage)).toEqual([gamma.agreement.id]);
      expect(secondPage.pagination).toEqual({
        offset: 2,
        limit: 2,
        totalCount: 3,
      });
    });
  });

  it("should return an empty list if the descriptor has no consumers", async () => {
    await addOneEService(eservice);

    const result = await getArchivingAgreements();

    expect(result).toEqual({
      eservice: { id: eservice.id, name: "Anagrafe" },
      version: "2",
      otherVersions: [],
      archivableOn: archivableOn.toJSON(),
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });
  });
});
