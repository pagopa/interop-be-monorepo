import { attributeRegistryApi } from "pagopa-interop-api-clients";
import {
  AppContext,
  DB,
  WithLogger,
  eventRepository,
  UIAuthData,
  M2MAuthData,
  InternalAuthData,
  M2MAdminAuthData,
  retrieveOriginFromAuthData,
  validateNoHyperlinksSafe,
  isFeatureFlagEnabled,
} from "pagopa-interop-commons";
import {
  Attribute,
  WithMetadata,
  attributeEventToBinaryData,
  attributeKind,
  generateId,
  TenantId,
  AttributeId,
  AttributeKind,
  ListResult,
  TenantFeatureCertifier,
  Tenant,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
} from "pagopa-interop-models";

import { config } from "../config/config.js";
import {
  tenantIsNotACertifier,
  attributeDuplicateByName,
  attributeNotFound,
  originNotCompliant,
  tenantNotFound,
  attributeDuplicateByCodeOriginOrName,
  invalidSubunitPropagationRequest,
  attributeCannotBePropagatedToSubunits,
  manualSubunitPropagationUpdateDisabled,
} from "../model/domain/errors.js";
import {
  toCreateEventAttributeAdded,
  toCreateEventAttributeSubunitPropagationUpdated,
} from "../model/domain/toEvent.js";
import { ReadModelServiceSQL } from "./readModelServiceSQL.js";

const retrieveTenant = async (
  tenantId: TenantId,
  readModelService: Pick<ReadModelServiceSQL, "getTenantById">
): Promise<Tenant> => {
  const tenant = await readModelService.getTenantById(tenantId);
  if (tenant === undefined) {
    throw tenantNotFound(tenantId);
  }
  return tenant;
};

const validateAttributeSeedFields = ({
  name,
  description,
  code,
}: {
  name: string;
  description: string;
  code?: string;
}): void => {
  validateNoHyperlinksSafe(name);
  validateNoHyperlinksSafe(description);
  validateNoHyperlinksSafe(code);
};

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function attributeRegistryServiceBuilder(
  dbInstance: DB,
  readModelService: ReadModelServiceSQL
) {
  const repository = eventRepository(dbInstance, attributeEventToBinaryData);

  return {
    async getAttributesByKindsNameOrigin(
      {
        kinds,
        name,
        origin,
        offset,
        limit,
      }: {
        kinds: AttributeKind[];
        name: string | undefined;
        origin: string | undefined;
        offset: number;
        limit: number;
      },
      { logger }: WithLogger<AppContext>
    ): Promise<ListResult<Attribute>> {
      logger.info(
        `Getting attributes with name = ${name}, limit = ${limit}, offset = ${offset}, kinds = ${kinds}`
      );
      return await readModelService.getAttributesByKindsNameOrigin({
        kinds,
        name,
        origin,
        offset,
        limit,
      });
    },

    async getAttributeByName(
      name: string,
      { logger }: WithLogger<AppContext>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(`Retrieving attribute with name ${name}`);
      const attribute = await readModelService.getAttributeByName(name);
      if (attribute === undefined) {
        throw attributeNotFound(name);
      }
      return attribute;
    },

    async getAttributeByOriginAndCode(
      {
        origin,
        code,
      }: {
        origin: string;
        code: string;
      },
      { logger }: WithLogger<AppContext>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(`Retrieving attribute ${origin}/${code}`);
      const attribute = await readModelService.getAttributeByOriginAndCode({
        origin,
        code,
      });
      if (attribute === undefined) {
        throw attributeNotFound(`${origin}/${code}`);
      }
      return attribute;
    },

    async getAttributeById(
      id: AttributeId,
      { logger }: WithLogger<AppContext>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(`Retrieving attribute with ID ${id}`);
      const attribute = await readModelService.getAttributeById(id);
      if (attribute === undefined) {
        throw attributeNotFound(id);
      }
      return attribute;
    },

    async getAttributesByIds(
      {
        ids,
        offset,
        limit,
      }: {
        ids: AttributeId[];
        offset: number;
        limit: number;
      },
      { logger }: WithLogger<AppContext>
    ): Promise<ListResult<Attribute>> {
      logger.info(`Retrieving attributes in bulk by id in [${ids}]`);
      return await readModelService.getAttributesByIds({ ids, offset, limit });
    },

    async createDeclaredAttribute(
      apiDeclaredAttributeSeed: attributeRegistryApi.AttributeSeed,
      {
        authData,
        logger,
        correlationId,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(
        `Creating declared attribute with name ${apiDeclaredAttributeSeed.name}}`
      );

      validateAttributeSeedFields(apiDeclaredAttributeSeed);

      const origin = await retrieveOriginFromAuthData(
        authData,
        readModelService,
        retrieveTenant
      );
      if (!config.producerAllowedOrigins.includes(origin)) {
        throw originNotCompliant(origin);
      }

      const attributeWithSameName = await readModelService.getAttributeByName(
        apiDeclaredAttributeSeed.name
      );
      if (attributeWithSameName) {
        throw attributeDuplicateByName(apiDeclaredAttributeSeed.name);
      }

      const newDeclaredAttribute: Attribute = {
        id: generateId(),
        kind: attributeKind.declared,
        name: apiDeclaredAttributeSeed.name,
        description: apiDeclaredAttributeSeed.description,
        creationTime: new Date(),
        code: undefined,
        origin: undefined,
      };

      logger.info(
        `Declared attribute created with id ${newDeclaredAttribute.id}`
      );

      const event = toCreateEventAttributeAdded(
        newDeclaredAttribute,
        correlationId
      );
      const createdEvent = await repository.createEvent(event);

      return {
        data: newDeclaredAttribute,
        metadata: { version: createdEvent.newVersion },
      };
    },

    async createVerifiedAttribute(
      apiVerifiedAttributeSeed: attributeRegistryApi.AttributeSeed,
      {
        authData,
        logger,
        correlationId,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(
        `Creating verified attribute with name ${apiVerifiedAttributeSeed.name}`
      );

      validateAttributeSeedFields(apiVerifiedAttributeSeed);

      const origin = await retrieveOriginFromAuthData(
        authData,
        readModelService,
        retrieveTenant
      );
      if (!config.producerAllowedOrigins.includes(origin)) {
        throw originNotCompliant(origin);
      }

      const attributeWithSameName = await readModelService.getAttributeByName(
        apiVerifiedAttributeSeed.name
      );
      if (attributeWithSameName) {
        throw attributeDuplicateByName(apiVerifiedAttributeSeed.name);
      }

      const newVerifiedAttribute: Attribute = {
        id: generateId(),
        kind: attributeKind.verified,
        name: apiVerifiedAttributeSeed.name,
        description: apiVerifiedAttributeSeed.description,
        creationTime: new Date(),
        code: undefined,
        origin: undefined,
      };

      logger.info(
        `Verified attribute created with id ${newVerifiedAttribute.id}`
      );

      const event = toCreateEventAttributeAdded(
        newVerifiedAttribute,
        correlationId
      );
      const createdEvent = await repository.createEvent(event);

      return {
        data: newVerifiedAttribute,
        metadata: { version: createdEvent.newVersion },
      };
    },

    async createCertifiedAttribute(
      apiCertifiedAttributeSeed: attributeRegistryApi.CertifiedAttributeSeed,
      {
        authData,
        logger,
        correlationId,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(
        `Creating certified attribute with code ${apiCertifiedAttributeSeed.code}`
      );

      validateAttributeSeedFields(apiCertifiedAttributeSeed);

      const certifierId = await getCertifierId(
        authData.organizationId,
        readModelService
      );
      const duplicatedAttribute =
        await readModelService.getAttributeByCodeOriginOrName(
          apiCertifiedAttributeSeed.code,
          apiCertifiedAttributeSeed.name,
          certifierId
        );

      if (duplicatedAttribute) {
        throw attributeDuplicateByCodeOriginOrName(
          apiCertifiedAttributeSeed.name,
          apiCertifiedAttributeSeed.code,
          certifierId
        );
      }

      const newCertifiedAttribute: Attribute = {
        id: generateId(),
        kind: attributeKind.certified,
        name: apiCertifiedAttributeSeed.name,
        description: apiCertifiedAttributeSeed.description,
        creationTime: new Date(),
        code: apiCertifiedAttributeSeed.code,
        origin: certifierId,
      };

      logger.info(
        `Certified attribute created with id ${newCertifiedAttribute.id}`
      );

      const event = await repository.createEvent(
        toCreateEventAttributeAdded(newCertifiedAttribute, correlationId)
      );

      return {
        data: newCertifiedAttribute,
        metadata: {
          version: event.newVersion,
        },
      };
    },

    async createCertifiedDiscreteAttribute(
      apiCertifiedDiscreteAttributeSeed: attributeRegistryApi.CertifiedAttributeSeed,
      {
        authData,
        logger,
        correlationId,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Attribute>> {
      logger.info(
        `Creating certified discrete attribute with code ${apiCertifiedDiscreteAttributeSeed.code}`
      );
      validateAttributeSeedFields(apiCertifiedDiscreteAttributeSeed);

      const certifierId = await getCertifierId(
        authData.organizationId,
        readModelService
      );
      const duplicatedAttribute =
        await readModelService.getAttributeByCodeOriginOrName(
          apiCertifiedDiscreteAttributeSeed.code,
          apiCertifiedDiscreteAttributeSeed.name,
          certifierId
        );

      if (duplicatedAttribute) {
        throw attributeDuplicateByCodeOriginOrName(
          apiCertifiedDiscreteAttributeSeed.name,
          apiCertifiedDiscreteAttributeSeed.code,
          certifierId
        );
      }

      const newCertifiedDiscreteAttribute: Attribute = {
        id: generateId(),
        kind: attributeKind.certifiedDiscrete,
        name: apiCertifiedDiscreteAttributeSeed.name,
        description: apiCertifiedDiscreteAttributeSeed.description,
        creationTime: new Date(),
        code: apiCertifiedDiscreteAttributeSeed.code,
        origin: certifierId,
      };

      logger.info(
        `Certified discrete attribute created with id ${newCertifiedDiscreteAttribute.id}`
      );

      const event = await repository.createEvent(
        toCreateEventAttributeAdded(
          newCertifiedDiscreteAttribute,
          correlationId
        )
      );

      return {
        data: newCertifiedDiscreteAttribute,
        metadata: {
          version: event.newVersion,
        },
      };
    },

    async internalCreateCertifiedAttribute(
      apiInternalCertifiedAttributeSeed: attributeRegistryApi.InternalCertifiedAttributeSeed,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<Attribute> {
      logger.info(
        `Creating certified attribute with origin ${apiInternalCertifiedAttributeSeed.origin} and code ${apiInternalCertifiedAttributeSeed.code} - Internal Request`
      );

      validateAttributeSeedFields(apiInternalCertifiedAttributeSeed);

      const duplicatedAttribute =
        await readModelService.getAttributeByCodeOriginOrName(
          apiInternalCertifiedAttributeSeed.code,
          apiInternalCertifiedAttributeSeed.name,
          apiInternalCertifiedAttributeSeed.origin
        );
      if (duplicatedAttribute) {
        throw attributeDuplicateByCodeOriginOrName(
          apiInternalCertifiedAttributeSeed.name,
          apiInternalCertifiedAttributeSeed.code,
          apiInternalCertifiedAttributeSeed.origin
        );
      }

      const newInternalCertifiedAttribute: Attribute = {
        id: generateId(),
        kind: attributeKind.certified,
        name: apiInternalCertifiedAttributeSeed.name,
        description: apiInternalCertifiedAttributeSeed.description,
        creationTime: new Date(),
        code: apiInternalCertifiedAttributeSeed.code,
        origin: apiInternalCertifiedAttributeSeed.origin,
      };

      logger.info(
        `Certified attribute created with id ${newInternalCertifiedAttribute.id} - Internal Request`
      );

      const event = toCreateEventAttributeAdded(
        newInternalCertifiedAttribute,
        correlationId
      );
      await repository.createEvent(event);

      return newInternalCertifiedAttribute;
    },

    async internalCreateCertifiedDiscreteAttribute(
      apiInternalCertifiedDiscreteAttributeSeed: attributeRegistryApi.InternalCertifiedDiscreteAttributeSeed,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<Attribute> {
      logger.info(
        `Creating certified discrete attribute with origin ${apiInternalCertifiedDiscreteAttributeSeed.origin} and code ${apiInternalCertifiedDiscreteAttributeSeed.code} - Internal Request`
      );

      const duplicatedAttribute =
        await readModelService.getAttributeByCodeOriginOrName(
          apiInternalCertifiedDiscreteAttributeSeed.code,
          apiInternalCertifiedDiscreteAttributeSeed.name,
          apiInternalCertifiedDiscreteAttributeSeed.origin
        );

      if (duplicatedAttribute) {
        throw attributeDuplicateByCodeOriginOrName(
          apiInternalCertifiedDiscreteAttributeSeed.name,
          apiInternalCertifiedDiscreteAttributeSeed.code,
          apiInternalCertifiedDiscreteAttributeSeed.origin
        );
      }

      const newInternalCertifiedDiscreteAttribute: Attribute = {
        id: generateId(),
        kind: attributeKind.certifiedDiscrete,
        name: apiInternalCertifiedDiscreteAttributeSeed.name,
        description: apiInternalCertifiedDiscreteAttributeSeed.description,
        creationTime: new Date(),
        code: apiInternalCertifiedDiscreteAttributeSeed.code,
        origin: apiInternalCertifiedDiscreteAttributeSeed.origin,
      };

      logger.info(
        `Certified discrete attribute created with id ${newInternalCertifiedDiscreteAttribute.id} - Internal Request`
      );

      const event = toCreateEventAttributeAdded(
        newInternalCertifiedDiscreteAttribute,
        correlationId
      );
      await repository.createEvent(event);

      return newInternalCertifiedDiscreteAttribute;
    },

    async updateAttributesSubunitPropagationFlag(
      { attributeIds }: { attributeIds: AttributeId[] },
      {
        authData,
        logger,
        correlationId,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<void> {
      logger.info(
        `Updating subunit propagation of certified attributes of tenant ${authData.organizationId}, selected attributes: ${attributeIds}`
      );

      if (
        isFeatureFlagEnabled(
          config,
          "featureFlagAooUoAttributesForcedPropagation"
        )
      ) {
        throw manualSubunitPropagationUpdateDisabled();
      }

      if (attributeIds.length > 1) {
        throw invalidSubunitPropagationRequest();
      }

      const tenant = await retrieveTenant(
        authData.organizationId,
        readModelService
      );
      const attributesPropagatableToSubunits =
        await retrieveAttributesPropagatableToSubunits(
          tenant,
          readModelService
        );

      const attributeIdsPropagatableToSubunits =
        attributesPropagatableToSubunits.map(({ data }) => data.id);
      const attributeIdNotPropagatableToSubunits = attributeIds.find(
        (id) => !attributeIdsPropagatableToSubunits.includes(id)
      );
      if (attributeIdNotPropagatableToSubunits) {
        throw attributeCannotBePropagatedToSubunits(
          attributeIdNotPropagatableToSubunits,
          tenant.id
        );
      }

      const hasAttributeSubunitPropagationFlagChanged = (
        attribute: Attribute
      ): boolean => {
        const isCurrentlyEnabled = attribute.subunitPropagationEnabled ?? false;
        const isSelected = attributeIds.includes(attribute.id);
        return isCurrentlyEnabled !== isSelected;
      };

      const events = attributesPropagatableToSubunits
        .filter(({ data }) => hasAttributeSubunitPropagationFlagChanged(data))
        .map(({ data, metadata }) =>
          toCreateEventAttributeSubunitPropagationUpdated(
            {
              ...data,
              subunitPropagationEnabled: attributeIds.includes(data.id),
            },
            metadata.version,
            correlationId
          )
        );

      if (events.length > 0) {
        await repository.createEvents(events);
      }
    },
  };
}

// Retrieves the certified IPA attribute identifying the tenant's main entity,
// regardless of whether propagation is enabled. The tenant must be a main entity
// with an IPA external identifier, and the attribute's code must match that
// identifier. Returns the attribute with its metadata, or an empty array if
// these conditions are not met or no matching attribute exists.
async function retrieveAttributesPropagatableToSubunits(
  tenant: Tenant,
  readModelService: ReadModelServiceSQL
): Promise<Array<WithMetadata<Attribute>>> {
  if (
    tenant.externalId.origin !== PUBLIC_ADMINISTRATIONS_IDENTIFIER ||
    tenant.subUnitType !== undefined
  ) {
    return [];
  }

  const attribute = await readModelService.getAttributeByOriginAndCode({
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    code: tenant.externalId.value,
  });

  return attribute?.data.kind === attributeKind.certified ? [attribute] : [];
}

async function getCertifierId(
  tenantId: TenantId,
  readModelService: ReadModelServiceSQL
): Promise<string> {
  const tenant = await readModelService.getTenantById(tenantId);
  if (!tenant) {
    throw tenantNotFound(tenantId);
  }

  const certifier = tenant.features
    .filter(
      (feature): feature is TenantFeatureCertifier =>
        feature.type === "PersistentCertifier"
    )
    .find(({ certifierId }) => certifierId.trim().length > 0);

  if (certifier) {
    return certifier.certifierId;
  }
  throw tenantIsNotACertifier(tenantId);
}

export type AttributeRegistryService = ReturnType<
  typeof attributeRegistryServiceBuilder
>;
