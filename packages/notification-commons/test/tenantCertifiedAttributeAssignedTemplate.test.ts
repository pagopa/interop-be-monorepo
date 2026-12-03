import { buildHTMLTemplateService } from "pagopa-interop-commons";
import { describe, expect, it } from "vitest";

import {
  eventMailTemplateType,
  registerEmailTemplatePartials,
  retrieveHTMLTemplate,
} from "../src/templates/email/templates.js";

describe("tenantCertifiedAttributeAssigned email template", () => {
  it("renders the propagation message without naming a certifier", async () => {
    const templateService = buildHTMLTemplateService();
    registerEmailTemplatePartials(templateService);
    const template = await retrieveHTMLTemplate(
      eventMailTemplateType.tenantCertifiedAttributeAssignedMailTemplate
    );

    const body = templateService.compileHtml(template, {
      title: "Hai ricevuto un nuovo attributo certificato",
      recipientName: "Ente destinatario",
      attributeName: "Attributo IPA",
      isIPAAttributePropagatedFromParentTenant: true,
      certifierName: "IPA",
      notificationType: "certifiedVerifiedAttributeAssignedRevokedToAssignee",
      entityId: "tenant-id",
      selfcareId: "selfcare-id",
      bffUrl: "https://example.com",
    });

    expect(body.replace(/\s+/g, " ")).toContain(
      'Al tuo ente è stato conferito l’attributo certificato "Attributo IPA". Puoi ora utilizzarlo nelle richieste di fruizione.'
    );
    expect(body).not.toContain("ente certificatore");
  });

  it("keeps the standard certifier message for other assignments", async () => {
    const templateService = buildHTMLTemplateService();
    registerEmailTemplatePartials(templateService);
    const template = await retrieveHTMLTemplate(
      eventMailTemplateType.tenantCertifiedAttributeAssignedMailTemplate
    );

    const body = templateService.compileHtml(template, {
      title: "Hai ricevuto un nuovo attributo certificato",
      recipientName: "Ente destinatario",
      attributeName: "Attributo",
      isIPAAttributePropagatedFromParentTenant: false,
      certifierName: "Certificatore",
      notificationType: "certifiedVerifiedAttributeAssignedRevokedToAssignee",
      entityId: "tenant-id",
      selfcareId: "selfcare-id",
      bffUrl: "https://example.com",
    });

    expect(body.replace(/\s+/g, " ")).toContain(
      `L'ente certificatore Certificatore ha conferito al tuo ente l'attributo certificato "Attributo". Puoi ora utilizzarlo nelle richieste di fruizione.`
    );
  });
});
