import {
  getMockAgreement,
  getMockAuthData,
  getMockContext,
  getMockDelegation,
  getMockDescriptor,
  getMockEService,
  getMockPurpose,
  getMockPurposeVersion,
  getMockTenant,
} from "pagopa-interop-commons-test";
import {
  AgreementState,
  DelegationState,
  EService,
  EServiceId,
  PurposeVersionState,
  Tenant,
  TenantId,
  TenantKind,
  agreementState,
  delegationKind,
  delegationState,
  descriptorState,
  featureFlagNotEnabled,
  generateId,
  purposeVersionState,
  tenantKind,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneAgreement,
  addOneDelegation,
  addOneEService,
  addOnePurpose,
  addOneTenant,
  purposeService,
} from "../integrationUtils.js";

describe("getProducerDashboardConsumers", () => {
  const producerId: TenantId = generateId();
  const ctx = getMockContext({ authData: getMockAuthData(producerId) });
  const defaultQuery = {
    q: undefined,
    sortBy: "NAME_ASC" as const,
    offset: 0,
    limit: 50,
  };

  const addEService = async (
    name: string,
    producer: TenantId = producerId
  ): Promise<EService> => {
    const eservice: EService = {
      ...getMockEService(generateId<EServiceId>(), producer, [
        getMockDescriptor(descriptorState.published),
      ]),
      name,
    };
    await addOneEService(eservice);
    return eservice;
  };

  const addConsumer = async (
    name: string,
    kind: TenantKind | undefined = tenantKind.PA
  ): Promise<TenantId> => {
    const tenant: Tenant = { ...getMockTenant(), name, kind };
    await addOneTenant(tenant);
    return tenant.id;
  };

  const addAgreement = async (
    eservice: EService,
    consumerId: TenantId,
    state: AgreementState = agreementState.active
  ): Promise<void> => {
    await addOneAgreement({
      ...getMockAgreement(eservice.id, consumerId, state),
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      descriptorId: eservice.descriptors[0]!.id,
      producerId: eservice.producerId,
    });
  };

  const addPurpose = async (
    eservice: EService,
    consumerId: TenantId,
    versionStates: PurposeVersionState[]
  ): Promise<void> => {
    await addOnePurpose({
      ...getMockPurpose(
        versionStates.map((state) => getMockPurposeVersion(state))
      ),
      eserviceId: eservice.id,
      consumerId,
    });
  };

  const addDelegation = async (
    eservice: EService,
    delegateId: TenantId,
    state: DelegationState = delegationState.active
  ): Promise<void> => {
    await addOneDelegation(
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        state,
        eserviceId: eservice.id,
        delegatorId: eservice.producerId,
        delegateId,
      })
    );
  };

  beforeEach(() => {
    config.featureFlagProducerDashboard = true;
  });

  afterEach(() => {
    config.featureFlagProducerDashboard = false;
  });

  it("should count distinct consumers, their e-services and their active purposes", async () => {
    const anagrafe = await addEService("Anagrafe");
    const tributi = await addEService("Tributi");
    const roma = await addConsumer("Comune di Roma");
    const milano = await addConsumer("Comune di Milano", tenantKind.GSP);

    await addAgreement(anagrafe, roma);
    await addAgreement(tributi, roma, agreementState.suspended);
    await addPurpose(anagrafe, roma, [purposeVersionState.active]);
    await addPurpose(anagrafe, roma, [
      purposeVersionState.archived,
      purposeVersionState.active,
    ]);
    await addPurpose(tributi, roma, [purposeVersionState.active]);
    await addPurpose(anagrafe, roma, [purposeVersionState.waitingForApproval]);
    // Counted once although it has both an Active and a WaitingForApproval version
    await addPurpose(anagrafe, roma, [
      purposeVersionState.active,
      purposeVersionState.waitingForApproval,
    ]);
    // Purposes neither Active nor WaitingForApproval
    await addPurpose(anagrafe, roma, [purposeVersionState.suspended]);
    await addPurpose(anagrafe, roma, [purposeVersionState.draft]);
    await addPurpose(anagrafe, roma, [purposeVersionState.archived]);

    // Consumer without active purposes
    await addAgreement(anagrafe, milano);
    await addPurpose(anagrafe, milano, [purposeVersionState.suspended]);

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result).toEqual({
      totalConsumers: 2,
      results: [
        {
          consumer: { id: milano, name: "Comune di Milano", kind: "GSP" },
          eservicesCount: 1,
          activePurposesCount: 0,
        },
        {
          consumer: { id: roma, name: "Comune di Roma", kind: "PA" },
          eservicesCount: 2,
          activePurposesCount: 5,
        },
      ],
      pagination: { offset: 0, limit: 50, totalCount: 2 },
    });
  });

  it("should only consider consumers with an Active or Suspended agreement", async () => {
    const eservice = await addEService("Anagrafe");
    const included = await addConsumer("Included");
    await addAgreement(eservice, included, agreementState.suspended);

    for (const state of [
      agreementState.draft,
      agreementState.pending,
      agreementState.archived,
      agreementState.rejected,
      agreementState.missingCertifiedAttributes,
    ]) {
      const excluded = await addConsumer(`Excluded ${state}`);
      await addAgreement(eservice, excluded, state);
      await addPurpose(eservice, excluded, [purposeVersionState.active]);
    }

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result.totalConsumers).toBe(1);
    expect(result.results.map((r) => r.consumer.id)).toEqual([included]);
  });

  it("should count the e-services once per consumer, ignoring agreements not Active or Suspended", async () => {
    const anagrafe = await addEService("Anagrafe");
    const tributi = await addEService("Tributi");
    const consumer = await addConsumer("Comune di Roma");
    await addAgreement(anagrafe, consumer, agreementState.archived);
    await addAgreement(anagrafe, consumer);
    await addAgreement(tributi, consumer, agreementState.archived);

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result.results).toEqual([
      expect.objectContaining({ eservicesCount: 1 }),
    ]);
  });

  it("should count the active purposes on every e-service in scope, regardless of the agreement", async () => {
    const anagrafe = await addEService("Anagrafe");
    const tributi = await addEService("Tributi");
    const consumer = await addConsumer("Comune di Roma");
    await addAgreement(anagrafe, consumer);
    await addAgreement(tributi, consumer, agreementState.archived);
    await addPurpose(anagrafe, consumer, [purposeVersionState.active]);
    await addPurpose(tributi, consumer, [purposeVersionState.active]);

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result.results).toEqual([
      expect.objectContaining({ eservicesCount: 1, activePurposesCount: 2 }),
    ]);
  });

  it("should only consider the e-services of the requester as producer", async () => {
    const mine = await addEService("Mine");
    const other = await addEService("Other", generateId<TenantId>());
    const shared = await addConsumer("Shared");
    const otherOnly = await addConsumer("Other only");
    await addAgreement(mine, shared);
    await addAgreement(other, shared);
    await addAgreement(other, otherOnly);
    await addPurpose(other, shared, [purposeVersionState.active]);

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result.totalConsumers).toBe(1);
    expect(result.results).toEqual([
      {
        consumer: { id: shared, name: "Shared", kind: "PA" },
        eservicesCount: 1,
        activePurposesCount: 0,
      },
    ]);
  });

  it("should show the consumers of delegated e-services only to the delegate", async () => {
    const delegateId: TenantId = generateId();
    const own = await addEService("Own");
    const delegated = await addEService("Delegated");
    await addDelegation(delegated, delegateId);
    const ownConsumer = await addConsumer("Own consumer");
    const delegatedConsumer = await addConsumer("Delegated consumer");
    await addAgreement(own, ownConsumer);
    await addAgreement(delegated, delegatedConsumer);
    await addPurpose(delegated, delegatedConsumer, [
      purposeVersionState.active,
    ]);

    const asDelegator = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );
    expect(asDelegator.totalConsumers).toBe(1);
    expect(asDelegator.results.map((r) => r.consumer.name)).toEqual([
      "Own consumer",
    ]);

    const asDelegate = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      getMockContext({ authData: getMockAuthData(delegateId) })
    );
    expect(asDelegate.totalConsumers).toBe(1);
    expect(asDelegate.results).toEqual([
      {
        consumer: {
          id: delegatedConsumer,
          name: "Delegated consumer",
          kind: "PA",
        },
        eservicesCount: 1,
        activePurposesCount: 1,
      },
    ]);
  });

  it("should ignore producer delegations that are not active", async () => {
    const delegateId: TenantId = generateId();
    const eservice = await addEService("Anagrafe");
    await addDelegation(eservice, delegateId, delegationState.revoked);
    await addAgreement(eservice, await addConsumer("Comune di Roma"));

    const asDelegate = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      getMockContext({ authData: getMockAuthData(delegateId) })
    );

    expect(asDelegate.totalConsumers).toBe(0);
    expect(asDelegate.results).toEqual([]);

    const asProducer = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(asProducer.totalConsumers).toBe(1);
    expect(asProducer.results.map((r) => r.consumer.name)).toEqual([
      "Comune di Roma",
    ]);
  });

  it("should count only the own non-delegated e-services of a consumer for the delegator", async () => {
    const delegateId: TenantId = generateId();
    const own = await addEService("Own");
    const delegated = await addEService("Delegated");
    await addDelegation(delegated, delegateId);
    const consumerId = await addConsumer("Comune di Roma");
    await addAgreement(own, consumerId);
    await addAgreement(delegated, consumerId);
    await addPurpose(own, consumerId, [purposeVersionState.active]);
    await addPurpose(delegated, consumerId, [purposeVersionState.active]);

    const asDelegator = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );
    const asDelegate = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      getMockContext({ authData: getMockAuthData(delegateId) })
    );

    const expectedConsumer = {
      consumer: { id: consumerId, name: "Comune di Roma", kind: "PA" },
      eservicesCount: 1,
      activePurposesCount: 1,
    };
    expect(asDelegator.results).toEqual([expectedConsumer]);
    expect(asDelegate.results).toEqual([expectedConsumer]);
  });

  it("should filter by consumer name, keeping the total of all consumers", async () => {
    const eservice = await addEService("Anagrafe");
    for (const name of [
      "Comune di Roma",
      "Comune di Milano",
      "Regione Lazio",
    ]) {
      await addAgreement(eservice, await addConsumer(name));
    }

    const result = await purposeService.getProducerDashboardConsumers(
      { ...defaultQuery, q: "comune" },
      ctx
    );

    expect(result.totalConsumers).toBe(3);
    expect(result.pagination.totalCount).toBe(2);
    expect(result.results.map((r) => r.consumer.name)).toEqual([
      "Comune di Milano",
      "Comune di Roma",
    ]);
  });

  it("should treat LIKE wildcards in the query as literal characters", async () => {
    const eservice = await addEService("Anagrafe");
    for (const name of ["Ente 100%", "Ente 1000", "Ente_A", "EnteXA"]) {
      await addAgreement(eservice, await addConsumer(name));
    }

    const percent = await purposeService.getProducerDashboardConsumers(
      { ...defaultQuery, q: "100%" },
      ctx
    );
    expect(percent.results.map((r) => r.consumer.name)).toEqual(["Ente 100%"]);

    const underscore = await purposeService.getProducerDashboardConsumers(
      { ...defaultQuery, q: "_A" },
      ctx
    );
    expect(underscore.results.map((r) => r.consumer.name)).toEqual(["Ente_A"]);
  });

  it("should sort by name and by number of e-services, with stable tie-breakers", async () => {
    const eservices = await Promise.all(
      ["E1", "E2", "E3"].map((name) => addEService(name))
    );
    const addWithEServices = async (
      name: string,
      count: number
    ): Promise<void> => {
      const consumerId = await addConsumer(name);
      for (const eservice of eservices.slice(0, count)) {
        await addAgreement(eservice, consumerId);
      }
    };
    await addWithEServices("beta", 1);
    await addWithEServices("Alfa", 3);
    await addWithEServices("Gamma", 1);
    await addWithEServices("delta", 2);

    const sortedNames = async (
      sortBy:
        | "NAME_ASC"
        | "NAME_DESC"
        | "ESERVICES_COUNT_DESC"
        | "ESERVICES_COUNT_ASC"
    ): Promise<string[]> =>
      (
        await purposeService.getProducerDashboardConsumers(
          { ...defaultQuery, sortBy },
          ctx
        )
      ).results.map((r) => r.consumer.name);

    expect(await sortedNames("NAME_ASC")).toEqual([
      "Alfa",
      "beta",
      "delta",
      "Gamma",
    ]);
    expect(await sortedNames("NAME_DESC")).toEqual([
      "Gamma",
      "delta",
      "beta",
      "Alfa",
    ]);
    expect(await sortedNames("ESERVICES_COUNT_DESC")).toEqual([
      "Alfa",
      "delta",
      "beta",
      "Gamma",
    ]);
    expect(await sortedNames("ESERVICES_COUNT_ASC")).toEqual([
      "beta",
      "Gamma",
      "delta",
      "Alfa",
    ]);
  });

  it("should use the consumer id as last tie-breaker", async () => {
    const eservice = await addEService("Anagrafe");
    const ids = [
      await addConsumer("Comune"),
      await addConsumer("Comune"),
      await addConsumer("Comune"),
    ];
    for (const id of ids) {
      await addAgreement(eservice, id);
    }

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result.results.map((r) => r.consumer.id)).toEqual([...ids].sort());
  });

  it("should paginate and keep the counters past the last page", async () => {
    const eservice = await addEService("Anagrafe");
    for (const name of ["A", "B", "C"]) {
      await addAgreement(eservice, await addConsumer(name));
    }

    const page = await purposeService.getProducerDashboardConsumers(
      { ...defaultQuery, offset: 1, limit: 1 },
      ctx
    );
    expect(page.results.map((r) => r.consumer.name)).toEqual(["B"]);
    expect(page.totalConsumers).toBe(3);
    expect(page.pagination).toEqual({ offset: 1, limit: 1, totalCount: 3 });

    const pastLastPage = await purposeService.getProducerDashboardConsumers(
      { ...defaultQuery, q: "a", offset: 10, limit: 10 },
      ctx
    );
    expect(pastLastPage).toEqual({
      totalConsumers: 3,
      results: [],
      pagination: { offset: 10, limit: 10, totalCount: 1 },
    });
  });

  it("should omit the kind of consumers without it", async () => {
    const eservice = await addEService("Anagrafe");
    // addConsumer would apply its default kind when passed undefined
    const tenant: Tenant = { ...getMockTenant(), name: "Ente senza tipologia" };
    await addOneTenant(tenant);
    const consumer = tenant.id;
    await addAgreement(eservice, consumer);

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result.results).toEqual([
      {
        consumer: { id: consumer, name: "Ente senza tipologia" },
        eservicesCount: 1,
        activePurposesCount: 0,
      },
    ]);
  });

  it("should return no consumers for a producer without consumers", async () => {
    await addEService("Anagrafe");

    const result = await purposeService.getProducerDashboardConsumers(
      defaultQuery,
      ctx
    );

    expect(result).toEqual({
      totalConsumers: 0,
      results: [],
      pagination: { offset: 0, limit: 50, totalCount: 0 },
    });
  });

  it("should throw featureFlagNotEnabled if the feature flag is disabled", async () => {
    config.featureFlagProducerDashboard = false;
    await expect(
      purposeService.getProducerDashboardConsumers(defaultQuery, ctx)
    ).rejects.toThrowError(
      featureFlagNotEnabled("featureFlagProducerDashboard")
    );
  });
});
