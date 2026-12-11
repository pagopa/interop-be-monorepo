import {
  EmailNotificationMessagePayload,
  generateId,
  missingKafkaMessageDataError,
  NotificationType,
  attributeKind,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
} from "pagopa-interop-models";
import {
  eventMailTemplateType,
  retrieveHTMLTemplate,
  getRecipientsForTenants,
  mapRecipientToEmailPayload,
  retrieveAttribute,
  retrieveTenantByCertifierId,
} from "pagopa-interop-notification-commons";

import { config } from "../../config/config.js";
import {
  certifierDatabaseOriginNames,
  SELFCARE_ORIGIN_NAME,
} from "../../config/constants.js";
import { TenantHandlerParams } from "../../models/handlerParams.js";
import { getAttributeSourceName } from "../../services/utils.js";

const notificationType: NotificationType =
  "certifiedVerifiedAttributeAssignedRevokedToAssignee";

export async function handleTenantCertifiedAttributeAssigned(
  data: TenantHandlerParams
): Promise<EmailNotificationMessagePayload[]> {
  const {
    tenant,
    attributeId,
    readModelService,
    logger,
    templateService,
    correlationId,
  } = data;

  if (!tenant) {
    throw missingKafkaMessageDataError(
      "tenant",
      "TenantCertifiedAttributeAssigned"
    );
  }

  const [htmlTemplate, attribute] = await Promise.all([
    retrieveHTMLTemplate(
      eventMailTemplateType.tenantCertifiedAttributeAssignedMailTemplate
    ),
    retrieveAttribute(attributeId, readModelService),
  ]);

  if (!attribute.origin) {
    logger.error(
      `Origin of certified attribute ${attribute.id} cannot be undefined.`
    );
    return [];
  }

  const isIPACertifiedAttribute =
    attribute.kind === attributeKind.certified &&
    attribute.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER;
  const isSelfcareAttribute = attribute.origin === SELFCARE_ORIGIN_NAME;

  const targets = await getRecipientsForTenants({
    tenants: [tenant],
    notificationType,
    readModelService,
    logger,
    includeTenantContactEmails: false,
  });

  if (targets.length === 0) {
    logger.info(
      `No users with email notifications enabled for handleTenantCertifiedAttributeAssigned - entityId: ${tenant.id}, eventType: ${notificationType}`
    );
    return [];
  }

  const certifierName = certifierDatabaseOriginNames.includes(attribute.origin)
    ? attribute.origin
    : (await retrieveTenantByCertifierId(attribute.origin, readModelService))
        .name;

  return targets.map((t) => ({
    correlationId: correlationId ?? generateId(),
    email: {
      subject: `Hai ricevuto un nuovo attributo certificato`,
      body: templateService.compileHtml(htmlTemplate, {
        title: `Hai ricevuto un nuovo attributo certificato`,
        notificationType,
        entityId: tenant.id,
        ...(t.type === "Tenant" ? { recipientName: tenant.name } : {}),
        certifierName: getAttributeSourceName(attribute, certifierName),
        attributeName: attribute.name,
        isIPACertifiedAttribute,
        isSelfcareAttribute,
        selfcareId: t.selfcareId,
        bffUrl: config.bffUrl,
      }),
    },
    tenantId: t.tenantId,
    ...mapRecipientToEmailPayload(t),
  }));
}
