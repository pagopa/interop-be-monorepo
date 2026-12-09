/* eslint-disable functional/immutable-data */
/* eslint-disable sonarjs/no-identical-functions */
import { authRole } from "pagopa-interop-commons";
import {
  getMockAgreement,
  getMockContext,
  getMockDescriptorPublished,
  getMockEService,
  getMockTenant,
  getMockTenantMail,
} from "pagopa-interop-commons-test";
import {
  Agreement,
  CorrelationId,
  EService,
  EServiceId,
  generateId,
  missingKafkaMessageDataError,
  NotificationType,
  Tenant,
  TenantId,
  toAgreementV2,
  unsafeBrandId,
  UserId,
  tenantUnitType,
} from "pagopa-interop-models";
import {
  eserviceNotFound,
  tenantNotFound,
} from "pagopa-interop-notification-commons";
import { match } from "ts-pattern";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { handleAgreementActivatedToProducer } from "../src/handlers/agreements/handleAgreementActivatedToProducer.js";
import {
  addOneAgreement,
  addOneEService,
  addOneTenant,
  getMockUser,
  readModelService,
  templateService,
} from "./utils.js";

describe("handleAgreementActivated", async () => {
  const producerId = generateId<TenantId>();
  const consumerId = generateId<TenantId>();
  const eserviceId = generateId<EServiceId>();

  const descriptor = getMockDescriptorPublished();
  const eservice: EService = {
    ...getMockEService(),
    id: eserviceId,
    producerId,
    descriptors: [descriptor],
  };
  const producerTenant: Tenant = {
    ...getMockTenant(producerId),
    name: "Producer Tenant",
    mails: [getMockTenantMail()],
  };
  const consumerTenant: Tenant = {
    ...getMockTenant(consumerId),
    name: "Consumer Tenant",
    mails: [getMockTenantMail()],
  };
  const users = [
    getMockUser(producerTenant.id),
    getMockUser(producerTenant.id),
    getMockUser(consumerTenant.id),
    getMockUser(consumerTenant.id),
  ];

  const { logger } = getMockContext({});

  beforeEach(async () => {
    await addOneEService(eservice);
    await addOneTenant(producerTenant);
    await addOneTenant(consumerTenant);
    readModelService.getTenantUsersWithNotificationEnabled = vi
      .fn()
      .mockImplementation((tenantIds: TenantId[], _: NotificationType) =>
        users
          .filter((user) =>
            tenantIds.includes(unsafeBrandId<TenantId>(user.tenantId))
          )
          .map((user) => ({
            userId: user.id,
            tenantId: user.tenantId,
            // Only consider ADMIN_ROLE since role restrictions are tested separately in getRecipientsForTenants.test.ts
            userRoles: [authRole.ADMIN_ROLE],
          }))
      );
  });

  it("should throw missingKafkaMessageDataError when agreement is undefined", async () => {
    await expect(() =>
      handleAgreementActivatedToProducer({
        agreementV2Msg: undefined,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(
      missingKafkaMessageDataError("agreement", "AgreementActivated")
    );
  });

  it("should throw tenantNotFound when producer is not found", async () => {
    const unknownProducerId = generateId<TenantId>();

    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: { activation: { when: new Date(), who: generateId<UserId>() } },
      producerId: unknownProducerId,
      descriptorId: descriptor.id,
      eserviceId: eservice.id,
      consumerId: consumerTenant.id,
    };
    await addOneAgreement(agreement);

    await expect(() =>
      handleAgreementActivatedToProducer({
        agreementV2Msg: toAgreementV2(agreement),
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(tenantNotFound(unknownProducerId));
  });

  it("should throw tenantNotFound when consumer is not found", async () => {
    const unknownConsumerId = generateId<TenantId>();

    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: { activation: { when: new Date(), who: generateId<UserId>() } },
      producerId: producerTenant.id,
      descriptorId: descriptor.id,
      eserviceId: eservice.id,
      consumerId: unknownConsumerId,
    };
    await addOneAgreement(agreement);

    await expect(() =>
      handleAgreementActivatedToProducer({
        agreementV2Msg: toAgreementV2(agreement),
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(tenantNotFound(unknownConsumerId));
  });

  it("should throw eserviceNotFound when eservice is not found", async () => {
    const unknownEServiceId = generateId<EServiceId>();
    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: {},
      producerId: producerTenant.id,
      descriptorId: descriptor.id,
      eserviceId: unknownEServiceId,
      consumerId: consumerTenant.id,
    };
    await addOneAgreement(agreement);

    await expect(() =>
      handleAgreementActivatedToProducer({
        agreementV2Msg: toAgreementV2(agreement),
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(eserviceNotFound(unknownEServiceId));
  });

  it("should generate one message per user of the tenant that produced the eservice", async () => {
    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: { activation: { when: new Date(), who: generateId<UserId>() } },
      producerId: producerTenant.id,
      descriptorId: descriptor.id,
      eserviceId: eservice.id,
      consumerId: consumerTenant.id,
    };
    await addOneAgreement(agreement);

    const messages = await handleAgreementActivatedToProducer({
      agreementV2Msg: toAgreementV2(agreement),
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages.length).toEqual(2);
    expect(
      messages.some(
        (message) => message.type === "User" && message.userId === users[0].id
      )
    ).toBe(true);
    expect(
      messages.some(
        (message) => message.type === "User" && message.userId === users[1].id
      )
    ).toBe(true);
  });

  it("should not generate a message if the user disabled this email notification", async () => {
    readModelService.getTenantUsersWithNotificationEnabled = vi
      .fn()
      .mockResolvedValue([
        {
          userId: users[0].id,
          tenantId: users[0].tenantId,
          // Only consider ADMIN_ROLE since role restrictions are tested separately in getRecipientsForTenants.test.ts
          userRoles: [authRole.ADMIN_ROLE],
        },
      ]);

    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: { activation: { when: new Date(), who: generateId<UserId>() } },
      producerId: producerTenant.id,
      descriptorId: descriptor.id,
      eserviceId: eservice.id,
      consumerId: consumerTenant.id,
    };
    await addOneAgreement(agreement);

    const messages = await handleAgreementActivatedToProducer({
      agreementV2Msg: toAgreementV2(agreement),
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages.length).toEqual(1);
    expect(
      messages.some(
        (message) => message.type === "User" && message.userId === users[0].id
      )
    ).toBe(true);
    expect(
      messages.some(
        (message) => message.type === "User" && message.userId === users[1].id
      )
    ).toBe(false);
  });

  it("should generate a complete and correct message", async () => {
    const activationDate = new Date();
    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: {
        activation: { when: activationDate, who: generateId<UserId>() },
      },
      producerId: producerTenant.id,
      descriptorId: descriptor.id,
      eserviceId: eservice.id,
      consumerId: consumerTenant.id,
    };
    await addOneAgreement(agreement);

    const messages = await handleAgreementActivatedToProducer({
      agreementV2Msg: toAgreementV2(agreement),
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages.length).toBe(2);
    messages.forEach((message) => {
      expect(message.email.body).toContain("<!-- Footer -->");
      expect(message.email.body).toContain("<!-- Title & Main Message -->");
      expect(message.email.body).toContain(`Richiesta di fruizione accettata`);
      expect(message.email.body).toContain(
        match(message.type)
          .with("User", () => "{{ recipientName }}")
          .with("Tenant", () => producerTenant.name)
          .exhaustive()
      );
      expect(message.email.body).toContain(consumerTenant.name);
      expect(message.email.body).toContain(eservice.name);
      expect(message.email.body).toContain(`Visualizza richiesta`);
    });
  });

  it("should include the consumer hierarchy without changing recipients", async () => {
    const rootTenant: Tenant = { ...getMockTenant(), name: "Comune di Roma" };
    const aooTenant: Tenant = {
      ...getMockTenant(),
      name: "AOO Protocollo",
      subUnitType: tenantUnitType.AOO,
      parentTenantId: rootTenant.id,
      rootTenantId: rootTenant.id,
    };
    const updatedConsumerTenant: Tenant = {
      ...consumerTenant,
      name: "UO Servizi",
      subUnitType: tenantUnitType.UO,
      parentTenantId: aooTenant.id,
      rootTenantId: rootTenant.id,
    };
    await addOneTenant(rootTenant);
    await addOneTenant(aooTenant);
    await addOneTenant(updatedConsumerTenant);
    const agreement: Agreement = {
      ...getMockAgreement(),
      stamps: { activation: { when: new Date(), who: generateId<UserId>() } },
      producerId,
      descriptorId: descriptor.id,
      eserviceId,
      consumerId,
    };

    const messages = await handleAgreementActivatedToProducer({
      agreementV2Msg: toAgreementV2(agreement),
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages).toHaveLength(2);
    expect(messages).toEqual(
      expect.arrayContaining(
        users.slice(0, 2).map((user) =>
          expect.objectContaining({
            type: "User",
            userId: user.id,
            tenantId: producerId,
            email: expect.objectContaining({
              body: expect.stringContaining(
                "UO Servizi - AOO Protocollo - Comune di Roma"
              ),
            }),
          })
        )
      )
    );
  });
});
