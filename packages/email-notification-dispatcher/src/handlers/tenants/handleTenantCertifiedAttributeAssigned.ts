import {
  EmailNotificationMessagePayload,
  generateId,
  missingKafkaMessageDataError,
  NotificationType,
  fromTenantV2,
  tenantUnitType,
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
import { certifierDatabaseOriginNames } from "../../config/constants.js";
import { TenantHandlerParams } from "../../models/handlerParams.js";

const notificationType: NotificationType =
  "certifiedVerifiedAttributeAssignedRevokedToAssignee";

export async function handleTenantCertifiedAttributeAssigned(
  data: TenantHandlerParams
): Promise<EmailNotificationMessagePayload[]> {
  const {
    tenantV2Msg,
    attributeId,
    readModelService,
    logger,
    templateService,
    correlationId,
  } = data;

  if (!tenantV2Msg) {
    throw missingKafkaMessageDataError(
      "tenant",
      "TenantCertifiedAttributeAssigned"
    );
  }

  const tenant = fromTenantV2(tenantV2Msg);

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

  const isSubUnit =
    tenant.subUnitType === tenantUnitType.AOO ||
    tenant.subUnitType === tenantUnitType.UO;

  const isIPACertifiedAttribute =
    attribute.kind === attributeKind.certified &&
    attribute.origin === PUBLIC_ADMINISTRATIONS_IDENTIFIER;

  const isIPAAttributePropagatedFromParentTenant =
    isSubUnit &&
    isIPACertifiedAttribute &&
    attribute.subunitPropagationEnabled === true;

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
        certifierName,
        attributeName: attribute.name,
        isIPAAttributePropagatedFromParentTenant,
        selfcareId: t.selfcareId,
        bffUrl: config.bffUrl,
      }),
    },
    tenantId: t.tenantId,
    ...mapRecipientToEmailPayload(t),
  }));
}
