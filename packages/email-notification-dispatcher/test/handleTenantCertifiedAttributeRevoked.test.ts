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
  unsafeBrandId,
} from "pagopa-interop-models";
import {
  attributeNotFound,
  certifierTenantNotFound,
} from "pagopa-interop-notification-commons";
import { match } from "ts-pattern";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import {
  ANAC_ORIGIN_NAME,
  IPA_ORIGIN_NAME,
  ISTAT_ORIGIN_NAME,
  IVASS_ORIGIN_NAME,
  SELFCARE_ORIGIN_NAME,
} from "../src/config/constants.js";
import { handleTenantCertifiedAttributeRevoked } from "../src/handlers/tenants/handleTenantCertifiedAttributeRevoked.js";
import {
  addOneAttribute,
  addOneTenant,
  getMockUser,
  readModelService,
  templateService,
} from "./utils.js";

describe("handleTenantCertifiedAttributeRevoked", async () => {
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
    origin: ANAC_ORIGIN_NAME,
  };
  const certifiedAttributeIPA: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified IPA Attribute",
    origin: IPA_ORIGIN_NAME,
  };
  const certifiedAttributeIVASS: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified IVASS Attribute",
    origin: IVASS_ORIGIN_NAME,
  };
  const certifiedAttributeISTAT: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified ISTAT Attribute",
    origin: ISTAT_ORIGIN_NAME,
  };
  const certifiedAttributeSELFCARE: Attribute = {
    ...getMockAttribute("Certified"),
    name: "Certified SELFCARE Attribute",
    origin: SELFCARE_ORIGIN_NAME,
    code: undefined,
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
    await addOneAttribute(certifiedAttributeSELFCARE);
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
      handleTenantCertifiedAttributeRevoked({
        tenant: undefined,
        attributeId: generateId(),
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(
      missingKafkaMessageDataError("tenant", "TenantCertifiedAttributeRevoked")
    );
  });

  it("should throw attributeNotFound when attribute is not found", async () => {
    const unknownAttributeId = generateId<AttributeId>();

    await expect(() =>
      handleTenantCertifiedAttributeRevoked({
        tenant: targetTenant,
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

    const messages = await handleTenantCertifiedAttributeRevoked({
      tenant: targetTenant,
      attributeId: attributeWithNoOrigin.id,
      logger,
      templateService,
      readModelService,
      correlationId: generateId<CorrelationId>(),
    });

    expect(messages.length).toEqual(0);
  });

  it("should still reject an unknown certifier origin", async () => {
    const unknownCertifierAttribute: Attribute = {
      ...getMockAttribute("Certified"),
      origin: "unknown-certifier",
    };
    await addOneAttribute(unknownCertifierAttribute);

    await expect(
      handleTenantCertifiedAttributeRevoked({
        tenant: targetTenant,
        attributeId: unknownCertifierAttribute.id,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      })
    ).rejects.toThrow(certifierTenantNotFound("unknown-certifier"));
  });

  it("should generate one message per user of the tenant whose attribute has been revoked", async () => {
    const messages = await handleTenantCertifiedAttributeRevoked({
      tenant: targetTenant,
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

    const messages = await handleTenantCertifiedAttributeRevoked({
      tenant: targetTenant,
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
    const messages = await handleTenantCertifiedAttributeRevoked({
      tenant: targetTenant,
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
        `Un tuo attributo certificato è stato revocato`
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
    {
      certifiedAttribute: certifiedAttributeSELFCARE,
    },
  ])(
    "should generate a complete and correct message for certified origin $certifiedAttribute.origin and code $certifiedAttribute.code",
    async ({ certifiedAttribute }) => {
      const expectedSelfcareRevocationText = `Al tuo ente è stato revocato l'attributo certificato "${certifiedAttribute.name}", importato dal Registro Imprese. Tutte le richieste di fruizione con questo attributo`;
      const expectedCertifierRevocationText = `L'ente certificatore ${certifiedAttribute.origin} ha revocato l'attributo certificato "${certifiedAttribute.name}".`;

      await addOneAttribute(certifiedAttribute);
      const certifierLookup = vi.spyOn(
        readModelService,
        "getTenantByCertifierId"
      );
      onTestFinished(() => certifierLookup.mockRestore());

      const messages = await handleTenantCertifiedAttributeRevoked({
        tenant: targetTenant,
        attributeId: certifiedAttribute.id,
        logger,
        templateService,
        readModelService,
        correlationId: generateId<CorrelationId>(),
      });

      expect(messages.length).toBe(2);
      expect(certifierLookup).not.toHaveBeenCalled();
      messages.forEach((message) => {
        expect(message.email.body).toContain("<!-- Footer -->");
        expect(message.email.body).toContain("<!-- Title & Main Message -->");
        expect(message.email.body).toContain(
          `Un tuo attributo certificato è stato revocato`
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
        const body = message.email.body.replace(/\s+/g, " ");
        match(certifiedAttribute.origin)
          .with(SELFCARE_ORIGIN_NAME, () => {
            expect(body).toContain(expectedSelfcareRevocationText);
          })
          .otherwise(() => {
            expect(body).toContain(expectedCertifierRevocationText);
          });
      });
    }
  );
});
