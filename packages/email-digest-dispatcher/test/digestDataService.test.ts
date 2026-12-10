import { logger } from "pagopa-interop-commons";
import { getMockDelegation } from "pagopa-interop-commons-test";
import {
  TenantId,
  CorrelationId,
  generateId,
  unsafeBrandId,
  delegationKind,
  delegationState,
  purposeVersionState,
} from "pagopa-interop-models";
import { upsertDelegation } from "pagopa-interop-readmodel/testUtils";
import { describe, test, expect } from "vitest";

import { digestDataServiceBuilder } from "../src/services/digestDataService.js";
import {
  readModelService,
  addOneTenant,
  addOneEService,
  addOneAgreement,
  addOnePurpose,
  createMockTenant,
  createMockAgreement,
  createRecentPublishedEService,
  createPurposeWithVersion,
  daysAgo,
  readModelDB,
  TEST_TIME_WINDOWS,
  createVerifiedAttributeScenario,
  createRevokedAttributeScenario,
  createCertifiedAssignedAttributeScenario,
  createCertifiedRevokedAttributeScenario,
  createCertifiedDiscreteAttributeScenario,
} from "./integrationUtils.js";

const KNOWN_PRIORITY_PRODUCER_ID = unsafeBrandId<TenantId>(
  "bce8d16d-d26f-4c35-a835-35cca48ff8a5"
);

describe("digestDataService - priority producers", () => {
  test("should prioritize new e-services from priority producers over regular producers with more agreements", async () => {
    const log = logger({
      serviceName: "email-notification-digest-test",
      correlationId: generateId<CorrelationId>(),
    });
    const digestDataService = digestDataServiceBuilder(readModelService, log, [
      KNOWN_PRIORITY_PRODUCER_ID,
    ]);

    // Create the consumer tenant (the one receiving the digest)
    const consumer = createMockTenant({ selfcareId: "test-selfcare-id" });
    await addOneTenant(consumer);

    // Create a priority producer using one of the hardcoded IDs
    const priorityProducer = createMockTenant({
      id: KNOWN_PRIORITY_PRODUCER_ID,
    });
    await addOneTenant(priorityProducer);

    // Create a regular (non-priority) producer
    const regularProducer = createMockTenant();
    await addOneTenant(regularProducer);

    // Create e-services from both producers
    const { eservice: priorityEservice } = createRecentPublishedEService(
      priorityProducer.id,
      1,
      0
    );
    const { eservice: regularEservice } = createRecentPublishedEService(
      regularProducer.id,
      1,
      0
    );
    await addOneEService(priorityEservice);
    await addOneEService(regularEservice);

    // Add more agreements to the regular producer's e-service
    // so that without priority, it would be ranked first
    const agreementConsumers = Array.from({ length: 10 }, () =>
      createMockTenant()
    );
    for (const agConsumer of agreementConsumers) {
      await addOneTenant(agConsumer);
      const agreement = createMockAgreement(regularEservice.id, agConsumer.id, {
        descriptorId: regularEservice.descriptors[0].id,
        producerId: regularProducer.id,
      });
      await addOneAgreement(agreement);
    }

    const digestData = await digestDataService.getDigestDataForTenant(
      consumer.id
    );

    // The priority producer's e-service should appear before the regular one
    expect(digestData.newEservices).toBeDefined();
    expect(digestData.newEservices?.items.length).toBeGreaterThanOrEqual(2);
    expect(digestData.newEservices?.items[0].producerName).toBe(
      priorityProducer.name
    );
  });
});

describe("digestDataService - delegated received purposes", () => {
  const log = logger({
    serviceName: "email-notification-digest-test",
    correlationId: generateId<CorrelationId>(),
  });
  const digestDataService = digestDataServiceBuilder(readModelService, log, []);

  test("should include a pending purpose in the producer digest when no delegation exists", async () => {
    const producer = createMockTenant();
    const consumer = createMockTenant();
    await addOneTenant(producer);
    await addOneTenant(consumer);

    const { eservice } = createRecentPublishedEService(producer.id);
    await addOneEService(eservice);

    const purpose = createPurposeWithVersion(
      consumer.id,
      eservice.id,
      purposeVersionState.waitingForApproval,
      new Date(),
      { title: "Pending purpose without delegation" }
    );
    await addOnePurpose(purpose);

    const digestData = await digestDataService.getDigestDataForTenant(
      producer.id
    );

    expect(digestData.waitingForApprovalReceivedPurposes?.items).toContainEqual(
      expect.objectContaining({ name: "Pending purpose without delegation" })
    );
  });

  test("should include a delegated pending purpose only in the delegate digest", async () => {
    const producer = createMockTenant();
    const delegate = createMockTenant();
    const consumer = createMockTenant();
    await addOneTenant(producer);
    await addOneTenant(delegate);
    await addOneTenant(consumer);

    const { eservice } = createRecentPublishedEService(producer.id);
    await addOneEService(eservice);
    await upsertDelegation(
      readModelDB,
      getMockDelegation({
        kind: delegationKind.delegatedProducer,
        eserviceId: eservice.id,
        delegatorId: producer.id,
        delegateId: delegate.id,
        state: delegationState.active,
      }),
      0
    );

    const pendingPurpose = createPurposeWithVersion(
      consumer.id,
      eservice.id,
      purposeVersionState.waitingForApproval,
      new Date(),
      { title: "Pending delegated purpose" }
    );
    const activePurpose = createPurposeWithVersion(
      consumer.id,
      eservice.id,
      purposeVersionState.active,
      daysAgo(TEST_TIME_WINDOWS.WITHIN_RANGE),
      { title: "Active purpose remains with producer" }
    );
    await addOnePurpose(pendingPurpose);
    await addOnePurpose(activePurpose);

    const [producerDigest, delegateDigest] = await Promise.all([
      digestDataService.getDigestDataForTenant(producer.id),
      digestDataService.getDigestDataForTenant(delegate.id),
    ]);

    expect(
      producerDigest.waitingForApprovalReceivedPurposes?.items
    ).not.toContainEqual(
      expect.objectContaining({ name: "Pending delegated purpose" })
    );
    expect(
      delegateDigest.waitingForApprovalReceivedPurposes?.items
    ).toContainEqual(
      expect.objectContaining({ name: "Pending delegated purpose" })
    );
    expect(producerDigest.publishedReceivedPurposes?.items).toContainEqual(
      expect.objectContaining({ name: "Active purpose remains with producer" })
    );
    expect(delegateDigest.publishedReceivedPurposes?.items).not.toContainEqual(
      expect.objectContaining({ name: "Active purpose remains with producer" })
    );
  });
});

describe("digestDataService - attribute ordering", () => {
  test("should order verified and certified attributes together by action date descending", async () => {
    const log = logger({
      serviceName: "email-notification-digest-test",
      correlationId: generateId<CorrelationId>(),
    });
    const digestDataService = digestDataServiceBuilder(
      readModelService,
      log,
      []
    );
    const tenantId = generateId<TenantId>();

    const { tenant: verifiedAssignedTenant } =
      await createVerifiedAttributeScenario({
        tenantId,
        verifierId: generateId<TenantId>(),
        attributeName: "Verified assigned mid",
        verificationDaysAgo: 3,
      });
    const { tenant: certifiedAssignedTenant } =
      await createCertifiedAssignedAttributeScenario({
        tenantId,
        attributeName: "Certified assigned old",
        assignmentDaysAgo: 5,
      });
    const { tenant: discreteAssignedTenant } =
      await createCertifiedDiscreteAttributeScenario({
        tenantId,
        attributeName: "Certified assigned new",
        assignmentDaysAgo: 1,
      });

    const { tenant: verifiedRevokedTenant } =
      await createRevokedAttributeScenario({
        tenantId,
        revokerId: generateId<TenantId>(),
        attributeName: "Verified revoked mid",
        verificationDaysAgo: 5,
        revocationDaysAgo: 3,
      });
    const { tenant: certifiedRevokedTenant } =
      await createCertifiedRevokedAttributeScenario({
        tenantId,
        attributeName: "Certified revoked old",
        assignmentDaysAgo: 10,
        revocationDaysAgo: 5,
      });
    const { tenant: discreteRevokedTenant } =
      await createCertifiedDiscreteAttributeScenario({
        tenantId,
        attributeName: "Certified revoked new",
        assignmentDaysAgo: 10,
        revocationDaysAgo: 1,
      });

    await addOneTenant({
      ...verifiedAssignedTenant,
      attributes: [
        ...verifiedAssignedTenant.attributes,
        ...certifiedAssignedTenant.attributes,
        ...discreteAssignedTenant.attributes,
        ...verifiedRevokedTenant.attributes,
        ...certifiedRevokedTenant.attributes,
        ...discreteRevokedTenant.attributes,
      ],
    });

    const digestData = await digestDataService.getDigestDataForTenant(tenantId);

    expect(
      digestData.receivedAttributes?.items.map(({ name }) => name)
    ).toEqual([
      "Certified assigned new",
      "Verified assigned mid",
      "Certified assigned old",
    ]);
    expect(digestData.revokedAttributes?.items.map(({ name }) => name)).toEqual(
      ["Certified revoked new", "Verified revoked mid", "Certified revoked old"]
    );
  });
});
