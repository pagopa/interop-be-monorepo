import {
  getMockAgreement,
  getMockAuthData,
  getMockContext,
  getMockDelegation,
  getMockDescriptor,
  getMockEService,
} from "pagopa-interop-commons-test";
import {
  AgreementState,
  agreementState,
  ArchivingScope,
  archivingScope,
  delegationKind,
  delegationState,
  Descriptor,
  DescriptorState,
  descriptorState,
  EService,
  featureFlagNotEnabled,
  generateId,
  TenantId,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import { ArchivingRow } from "../../src/model/domain/models.js";
import {
  addOneAgreement,
  addOneDelegation,
  addOneEService,
  catalogService,
} from "../integrationUtils.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number): Date => new Date(Date.now() + days * DAY_MS);

describe("getProducerDashboardArchiving", () => {
  const producerId: TenantId = generateId();
  const context = getMockContext({ authData: getMockAuthData(producerId) });
  const pagination = { offset: 0, limit: 50 };

  beforeEach(() => {
    config.featureFlagProducerDashboard = true;
  });

  afterEach(() => {
    config.featureFlagProducerDashboard = false;
  });

  const scheduledDescriptor = (
    version: string,
    scope: ArchivingScope,
    archivableOn: Date,
    state: DescriptorState = descriptorState.archiving
  ): Descriptor => ({
    ...getMockDescriptor(),
    version,
    state,
    archivingSchedule: {
      archivableOn,
      startedAt: new Date(),
      scope,
      gracePeriodDays: 30,
    },
  });

  const addEService = async (
    descriptors: Descriptor[],
    {
      name,
      eserviceProducerId = producerId,
    }: { name?: string; eserviceProducerId?: TenantId } = {}
  ): Promise<EService> => {
    const mock = getMockEService();
    const eservice: EService = {
      ...mock,
      name: name ?? mock.name,
      producerId: eserviceProducerId,
      descriptors,
    };
    await addOneEService(eservice);
    return eservice;
  };

  const addAgreement = async (
    eservice: EService,
    descriptor: Descriptor,
    state: AgreementState,
    consumerId: TenantId = generateId()
  ): Promise<void> =>
    addOneAgreement({
      ...getMockAgreement(eservice.id, consumerId, state),
      producerId: eservice.producerId,
      descriptorId: descriptor.id,
    });

  const descriptorRow = (
    eservice: EService,
    descriptor: Descriptor,
    consumersCount: number
  ): ArchivingRow => ({
    eserviceId: eservice.id,
    eserviceName: eservice.name,
    descriptorId: descriptor.id,
    version: descriptor.version,
    consumersCount,
    archivableOn: descriptor.archivingSchedule!.archivableOn,
  });

  const eserviceRow = (
    eservice: EService,
    archivableOn: Date,
    consumersCount: number
  ): ArchivingRow => ({
    eserviceId: eservice.id,
    eserviceName: eservice.name,
    descriptorId: undefined,
    version: undefined,
    consumersCount,
    archivableOn,
  });

  const getResults = async (): Promise<ArchivingRow[]> =>
    (await catalogService.getProducerDashboardArchiving(pagination, context))
      .results;

  it("should return no rows for an empty perimeter", async () => {
    expect(
      await catalogService.getProducerDashboardArchiving(pagination, context)
    ).toEqual({ results: [], totalCount: 0 });
  });

  it("should return one row per descriptor with a descriptor scoped schedule", async () => {
    const v1 = scheduledDescriptor("1", archivingScope.descriptor, inDays(5));
    const v2 = scheduledDescriptor(
      "2",
      archivingScope.descriptor,
      inDays(10),
      descriptorState.archivingSuspended
    );
    const eservice = await addEService([v1, v2]);

    expect(await getResults()).toEqual([
      descriptorRow(eservice, v1, 0),
      descriptorRow(eservice, v2, 0),
    ]);
  });

  it("should collapse the descriptors of an e-service archived as a whole into one row without descriptorId and version", async () => {
    const archivableOn = inDays(30);
    const v1 = scheduledDescriptor(
      "1",
      archivingScope.eservice,
      archivableOn,
      descriptorState.archivingSuspended
    );
    const v2 = scheduledDescriptor("2", archivingScope.eservice, archivableOn);
    const eservice = await addEService([v1, v2]);

    expect(await getResults()).toStrictEqual([
      eserviceRow(eservice, archivableOn, 0),
    ]);
  });

  it("should merge a descriptor scoped schedule into the row of an e-service archived as a whole, with the e-service date", async () => {
    const eserviceArchivableOn = inDays(30);
    const v1 = scheduledDescriptor("1", archivingScope.descriptor, inDays(3));
    const v2 = scheduledDescriptor(
      "2",
      archivingScope.eservice,
      eserviceArchivableOn
    );
    const v3 = scheduledDescriptor(
      "3",
      archivingScope.eservice,
      eserviceArchivableOn
    );
    const eservice = await addEService([v1, v2, v3]);
    await addAgreement(eservice, v1, agreementState.active);
    await addAgreement(eservice, v3, agreementState.active);

    expect(await getResults()).toStrictEqual([
      eserviceRow(eservice, eserviceArchivableOn, 2),
    ]);
  });

  it("should use the e-service date even when a descriptor scoped schedule is later", async () => {
    const eserviceArchivableOn = inDays(3);
    const eservice = await addEService([
      scheduledDescriptor("1", archivingScope.descriptor, inDays(30)),
      scheduledDescriptor("2", archivingScope.eservice, eserviceArchivableOn),
    ]);

    expect(await getResults()).toStrictEqual([
      eserviceRow(eservice, eserviceArchivableOn, 0),
    ]);
  });

  it("should exclude descriptors whose archivableOn is in the past", async () => {
    const past = scheduledDescriptor(
      "1",
      archivingScope.descriptor,
      inDays(-1)
    );
    const future = scheduledDescriptor(
      "2",
      archivingScope.descriptor,
      inDays(1)
    );
    const eservice = await addEService([past, future]);

    expect(await getResults()).toEqual([descriptorRow(eservice, future, 0)]);
  });

  it("should exclude archived and non archiving descriptors", async () => {
    const archiving = scheduledDescriptor(
      "3",
      archivingScope.descriptor,
      inDays(5)
    );
    const eservice = await addEService([
      // An archived descriptor can still carry its old schedule.
      scheduledDescriptor(
        "1",
        archivingScope.descriptor,
        inDays(5),
        descriptorState.archived
      ),
      {
        ...getMockDescriptor(),
        version: "2",
        state: descriptorState.published,
      },
      archiving,
      {
        ...getMockDescriptor(),
        version: "4",
        state: descriptorState.suspended,
      },
      {
        ...getMockDescriptor(),
        version: "5",
        state: descriptorState.deprecated,
      },
    ]);

    expect(await getResults()).toEqual([descriptorRow(eservice, archiving, 0)]);
  });

  it("should count distinct consumers across the descriptors of a collapsed row", async () => {
    const archivableOn = inDays(30);
    const v1 = scheduledDescriptor("1", archivingScope.eservice, archivableOn);
    const v2 = scheduledDescriptor("2", archivingScope.eservice, archivableOn);
    const eservice = await addEService([v1, v2]);
    const sharedConsumer = generateId<TenantId>();
    await addAgreement(eservice, v1, agreementState.active, sharedConsumer);
    await addAgreement(eservice, v2, agreementState.suspended, sharedConsumer);
    await addAgreement(eservice, v2, agreementState.active);

    expect(await getResults()).toEqual([
      eserviceRow(eservice, archivableOn, 2),
    ]);
  });

  it("should count Active and Suspended agreements only", async () => {
    const descriptor = scheduledDescriptor(
      "1",
      archivingScope.descriptor,
      inDays(5)
    );
    const eservice = await addEService([descriptor]);
    await addAgreement(eservice, descriptor, agreementState.active);
    await addAgreement(eservice, descriptor, agreementState.suspended);
    for (const state of [
      agreementState.pending,
      agreementState.archived,
      agreementState.draft,
      agreementState.rejected,
      agreementState.missingCertifiedAttributes,
    ]) {
      await addAgreement(eservice, descriptor, state);
    }

    expect(await getResults()).toEqual([
      descriptorRow(eservice, descriptor, 2),
    ]);
  });

  it("should exclude e-services of other producers and revoked delegations", async () => {
    const own = scheduledDescriptor("1", archivingScope.descriptor, inDays(5));
    const ownEService = await addEService([own]);

    await addEService(
      [scheduledDescriptor("1", archivingScope.descriptor, inDays(1))],
      { eserviceProducerId: generateId<TenantId>() }
    );
    const revokedDelegatorId = generateId<TenantId>();
    const revoked = await addEService(
      [scheduledDescriptor("1", archivingScope.descriptor, inDays(1))],
      { eserviceProducerId: revokedDelegatorId }
    );
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        eserviceId: revoked.id,
        delegatorId: revokedDelegatorId,
        delegateId: producerId,
        state: delegationState.revoked,
      })
    );

    expect(await getResults()).toEqual([descriptorRow(ownEService, own, 0)]);
  });

  it("should include e-services delegated to the requester", async () => {
    const delegatorId = generateId<TenantId>();
    const archivableOn = inDays(5);
    const eservice = await addEService(
      [
        scheduledDescriptor("1", archivingScope.eservice, archivableOn),
        scheduledDescriptor("2", archivingScope.eservice, archivableOn),
      ],
      { eserviceProducerId: delegatorId }
    );
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        eserviceId: eservice.id,
        delegatorId,
        delegateId: producerId,
        state: delegationState.active,
      })
    );

    expect(await getResults()).toEqual([
      eserviceRow(eservice, archivableOn, 0),
    ]);
  });

  it("should order by archivableOn, e-service name and version, and paginate", async () => {
    const tie = inDays(10);
    const a2 = scheduledDescriptor("2", archivingScope.descriptor, tie);
    const a10 = scheduledDescriptor("10", archivingScope.descriptor, tie);
    const a1 = scheduledDescriptor("1", archivingScope.descriptor, inDays(20));
    const eserviceA = await addEService([a1, a10, a2], { name: "A e-service" });
    const eserviceB = await addEService(
      [
        scheduledDescriptor("1", archivingScope.eservice, tie),
        scheduledDescriptor("2", archivingScope.eservice, tie),
      ],
      { name: "B e-service" }
    );
    const c1 = scheduledDescriptor("1", archivingScope.descriptor, inDays(2));
    const eserviceC = await addEService([c1], { name: "C e-service" });

    expect(await getResults()).toEqual([
      descriptorRow(eserviceC, c1, 0),
      descriptorRow(eserviceA, a2, 0),
      descriptorRow(eserviceA, a10, 0),
      eserviceRow(eserviceB, tie, 0),
      descriptorRow(eserviceA, a1, 0),
    ]);

    expect(
      await catalogService.getProducerDashboardArchiving(
        { offset: 1, limit: 2 },
        context
      )
    ).toEqual({
      results: [
        descriptorRow(eserviceA, a2, 0),
        descriptorRow(eserviceA, a10, 0),
      ],
      totalCount: 5,
    });
  });

  it("should return an empty page with the total count when the offset exceeds the results", async () => {
    await addEService([
      scheduledDescriptor("1", archivingScope.descriptor, inDays(5)),
      scheduledDescriptor("2", archivingScope.descriptor, inDays(6)),
    ]);
    await addEService([
      scheduledDescriptor("1", archivingScope.eservice, inDays(7)),
      scheduledDescriptor("2", archivingScope.eservice, inDays(7)),
    ]);

    expect(
      await catalogService.getProducerDashboardArchiving(
        { offset: 10, limit: 2 },
        context
      )
    ).toEqual({ results: [], totalCount: 3 });
  });

  it("should exclude own e-services delegated to another producer", async () => {
    const delegated = await addEService([
      scheduledDescriptor("1", archivingScope.descriptor, inDays(5)),
    ]);
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        eserviceId: delegated.id,
        delegatorId: producerId,
        delegateId: generateId<TenantId>(),
        state: delegationState.active,
      })
    );

    expect(await getResults()).toEqual([]);
  });

  it("should throw featureFlagNotEnabled when the feature flag is disabled", async () => {
    config.featureFlagProducerDashboard = false;

    await expect(
      catalogService.getProducerDashboardArchiving(pagination, context)
    ).rejects.toThrowError(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );
  });
});
