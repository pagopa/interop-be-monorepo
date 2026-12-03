/* eslint-disable functional/immutable-data */
/* eslint-disable sonarjs/no-identical-functions */
import { authRole } from "pagopa-interop-commons";
import {
  getMockAttribute,
  getMockContext,
  getMockTenant,
  getMockTenantMail,
} from "pagopa-interop-commons-test";
import {
  Attribute,
  AttributeId,
  CorrelationId,
  generateId,
  missingKafkaMessageDataError,
  NotificationType,
  Tenant,
  TenantId,
  TenantNotificationConfigId,
  toTenantV2,
  unsafeBrandId,
  tenantUnitType,
} from "pagopa-interop-models";
import { attributeNotFound } from "pagopa-interop-notification-commons";
import { match } from "ts-pattern";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { handleTenantCertifiedAttributeAssigned } from "../src/handlers/tenants/handleTenantCertifiedAttributeAssigned.js";
import {
  addOneAttribute,
  addOneTenant,
  getMockUser,
  readModelService,
  templateService,
} from "./utils.js";

describe("handleTenantCertifiedAttributeAssigned", async () => {
  const targetTenantId = generateId<TenantId>();
  const certifierTenantId = generateId<TenantId>();
  const certifierId = generateId();
  const attributeId = generateId<AttributeId>();

  const attribute: Attribute = {
    ...getMockAttribute("Certified", attributeId),
    origin: certifierId,
  };

  const certifiedAttributeANAC: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified ANAC Attribute",
    origin: "ANAC",
  };
  const certifiedAttributeIPA: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified IPA Attribute",
    origin: "IPA",
  };
  const certifiedAttributeIVASS: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified IVASS Attribute",
    origin: "IVASS",
  };
  const certifiedAttributeISTAT: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified ISTAT Attribute",
    origin: "ISTAT",
  };

  const targetTenant: Tenant = {
    ...getMockTenant(targetTenantId),
    name: "Target Tenant",
    mails: [getMockTenantMail()],
  };
  const certifierTenant: Tenant = {
    ...getMockTenant(certifierTenantId),
    name: "Certifier Tenant",
    features: [
      {
        type: "PersistentCertifier",
        certifierId,
      },
    ],
  };
  const users = [getMockUser(targetTenantId), getMockUser(targetTenantId)];

  const { logger } = getMockContext({});

  beforeEach(async () => {
    await addOneTenant(targetTenant);
    await addOneTenant(certifierTenant);
    await addOneAttribute(attribute);
    await addOneAttribute(certifiedAttributeANAC);
    await addOneAttribute(certifiedAttributeIPA);
    await addOneAttribute(certifiedAttributeIVASS);
    await addOneAttribute(certifiedAttributeISTAT);
    readModelService.getTenantNotificationConfigByTenantId = vi
      .fn()
      .mockResolvedValue({
        id: generateId<TenantNotificationConfigId>(),
        tenantId: targetTenantId,
        enabled: true,
        createAt: new Date(),
      });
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

  it("should throw missingKafkaMessageDataError when tenant is undefined", async () => {
    await expect(() =>
      handleTenantCertifiedAttributeAssigned({
        tenantV2Msg: undefined,
        attributeId: generateId(),
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(
      missingKafkaMessageDataError("tenant", "TenantCertifiedAttributeAssigned")
    );
  });

  it("should throw attributeNotFound when attribute is not found", async () => {
    const unknownAttributeId = generateId<AttributeId>();

    await expect(() =>
      handleTenantCertifiedAttributeAssigned({
        tenantV2Msg: toTenantV2(targetTenant),
        attributeId: unknownAttributeId,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(attributeNotFound(unknownAttributeId));
  });

  it("should generate no messages when attribute has no origin", async () => {
    const attributeWithNoOrigin: Attribute = {
      ...getMockAttribute("Certified"),
      origin: undefined,
      code: undefined,
    };
    await addOneAttribute(attributeWithNoOrigin);

    const messages = await handleTenantCertifiedAttributeAssigned({
      tenantV2Msg: toTenantV2(targetTenant),
      attributeId: attributeWithNoOrigin.id,
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages.length).toEqual(0);
  });

  it("should generate one message per user of the tenant that is assigned the attribute", async () => {
    const messages = await handleTenantCertifiedAttributeAssigned({
      tenantV2Msg: toTenantV2(targetTenant),
      attributeId,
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

    const messages = await handleTenantCertifiedAttributeAssigned({
      tenantV2Msg: toTenantV2(targetTenant),
      attributeId,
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
    const messages = await handleTenantCertifiedAttributeAssigned({
      tenantV2Msg: toTenantV2(targetTenant),
      attributeId,
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages.length).toBe(2);
    messages.forEach((message) => {
      expect(message.email.body).toContain("<!-- Footer -->");
      expect(message.email.body).toContain("<!-- Title & Main Message -->");
      expect(message.email.body).toContain(
        `Hai ricevuto un nuovo attributo certificato`
      );
      match(message.type)
        .with("User", () => {
          expect(message.email.body).toContain("{{ recipientName }}");
        })
        .with("Tenant", () => {
          expect(message.email.body).toContain(targetTenant.name);
        })
        .exhaustive();
      expect(message.email.body).toContain(attribute.name);
    });
  });

  it.each<{
    certifiedAttribute: Attribute;
  }>([
    {
      certifiedAttribute: certifiedAttributeANAC,
    },
    {
      certifiedAttribute: certifiedAttributeIVASS,
    },
    {
      certifiedAttribute: certifiedAttributeIPA,
    },
    {
      certifiedAttribute: certifiedAttributeISTAT,
    },
  ])(
    "should generate a complete and correct message for certified origin $certifiedAttribute.origin",
    async ({ certifiedAttribute }) => {
      const messages = await handleTenantCertifiedAttributeAssigned({
        tenantV2Msg: toTenantV2(targetTenant),
        attributeId: certifiedAttribute.id,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      });

      expect(messages.length).toBe(2);
      messages.forEach((message) => {
        expect(message.email.body).toContain("<!-- Footer -->");
        expect(message.email.body).toContain("<!-- Title & Main Message -->");
        expect(message.email.body).toContain(
          `Hai ricevuto un nuovo attributo certificato`
        );
        match(message.type)
          .with("User", () => {
            expect(message.email.body).toContain("{{ recipientName }}");
          })
          .with("Tenant", () => {
            expect(message.email.body).toContain(targetTenant.name);
          })
          .exhaustive();
        expect(message.email.body).toContain(certifiedAttribute.name);
      });
    }
  );

  it.each([tenantUnitType.AOO, tenantUnitType.UO])(
    "should use the propagation message for an IPA attribute assigned to %s",
    async (subUnitType) => {
      const propagatedAttribute: Attribute = {
        ...certifiedAttributeIPA,
        subunitPropagationEnabled: true,
      };
      await addOneAttribute(propagatedAttribute);

      const messages = await handleTenantCertifiedAttributeAssigned({
        tenantV2Msg: toTenantV2({ ...targetTenant, subUnitType }),
        attributeId: propagatedAttribute.id,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      });

      expect(messages).toHaveLength(users.length);
      for (const message of messages) {
        const body = message.email.body.replace(/\s+/g, " ");
        expect(body).toContain(
          `Al tuo ente è stato conferito l’attributo certificato "${propagatedAttribute.name}". Puoi ora utilizzarlo nelle richieste di fruizione.`
        );
        expect(body).not.toContain("ente certificatore");
      }
    }
  );

  it.each([
    {
      description: "the main tenant",
      tenant: targetTenant,
      attribute: {
        ...certifiedAttributeIPA,
        subunitPropagationEnabled: true,
      },
      certifierName: "IPA",
    },
    {
      description: "an AOO when propagation is disabled",
      tenant: { ...targetTenant, subUnitType: tenantUnitType.AOO },
      attribute: {
        ...certifiedAttributeIPA,
        subunitPropagationEnabled: false,
      },
      certifierName: "IPA",
    },
    {
      description: "a UO when the propagation flag is absent",
      tenant: { ...targetTenant, subUnitType: tenantUnitType.UO },
      attribute: certifiedAttributeIPA,
      certifierName: "IPA",
    },
    {
      description: "an AOO assigned a non-IPA attribute",
      tenant: { ...targetTenant, subUnitType: tenantUnitType.AOO },
      attribute: {
        ...certifiedAttributeANAC,
        subunitPropagationEnabled: true,
      },
      certifierName: "ANAC",
    },
  ])(
    "should keep the standard message for $description",
    async ({ tenant, attribute, certifierName }) => {
      await addOneAttribute(attribute);

      const messages = await handleTenantCertifiedAttributeAssigned({
        tenantV2Msg: toTenantV2(tenant),
        attributeId: attribute.id,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      });

      expect(messages).toHaveLength(users.length);
      for (const message of messages) {
        const body = message.email.body.replace(/\s+/g, " ");
        expect(body).toContain(
          `L'ente certificatore ${certifierName} ha conferito al tuo ente l'attributo certificato "${attribute.name}". Puoi ora utilizzarlo nelle richieste di fruizione.`
        );
      }
    }
  );

  it("should include the certifier hierarchy in the email body", async () => {
    const rootTenant: Tenant = { ...getMockTenant(), name: "Comune di Roma" };
    const updatedCertifierTenant: Tenant = {
      ...certifierTenant,
      name: "AOO Protocollo",
      subUnitType: tenantUnitType.AOO,
      parentTenantId: rootTenant.id,
      rootTenantId: rootTenant.id,
    };
    await addOneTenant(rootTenant);
    await addOneTenant(updatedCertifierTenant);

    const messages = await handleTenantCertifiedAttributeAssigned({
      tenantV2Msg: toTenantV2(targetTenant),
      attributeId,
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages).toHaveLength(users.length);
    for (const message of messages) {
      expect(message.email.body).toContain("AOO Protocollo - Comune di Roma");
    }
  });
});
