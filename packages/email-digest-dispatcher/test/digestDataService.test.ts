import { logger } from "pagopa-interop-commons";
import {
  TenantId,
  CorrelationId,
  generateId,
  unsafeBrandId,
} from "pagopa-interop-models";
import { describe, test, expect } from "vitest";

import { digestDataServiceBuilder } from "../src/services/digestDataService.js";
import {
  readModelService,
  addOneTenant,
  addOneEService,
  addOneAgreement,
  createMockTenant,
  createMockAgreement,
  createRecentPublishedEService,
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
