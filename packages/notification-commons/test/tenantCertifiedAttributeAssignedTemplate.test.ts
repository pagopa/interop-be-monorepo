import { buildHTMLTemplateService } from "pagopa-interop-commons";
import { describe, expect, it } from "vitest";

import {
  eventMailTemplateType,
  registerEmailTemplatePartials,
  retrieveHTMLTemplate,
} from "../src/templates/email/templates.js";

describe("tenantCertifiedAttributeAssigned email template", () => {
  it.each([
    {
      isIPACertifiedAttribute: true,
      expected: `Al tuo ente è stato conferito l'attributo certificato "Attributo". Puoi ora utilizzarlo nelle richieste di fruizione.`,
    },
    {
      isIPACertifiedAttribute: false,
      expected: `L'ente certificatore IPA ha conferito al tuo ente l'attributo certificato "Attributo". Puoi ora utilizzarlo nelle richieste di fruizione.`,
    },
  ])(
    "renders the message when the IPA flag is $isIPACertifiedAttribute",
    async ({ isIPACertifiedAttribute, expected }) => {
      const templateService = buildHTMLTemplateService();
      registerEmailTemplatePartials(templateService);
      const template = await retrieveHTMLTemplate(
        eventMailTemplateType.tenantCertifiedAttributeAssignedMailTemplate
      );

      const body = templateService.compileHtml(template, {
        title: "Hai ricevuto un nuovo attributo certificato",
        recipientName: "Ente destinatario",
        attributeName: "Attributo",
        isIPACertifiedAttribute,
        certifierName: "IPA",
        notificationType: "certifiedVerifiedAttributeAssignedRevokedToAssignee",
        entityId: "tenant-id",
        selfcareId: "selfcare-id",
        bffUrl: "https://example.com",
      });

      expect(body.replace(/\s+/g, " ")).toContain(expected);
    }
  );
});
