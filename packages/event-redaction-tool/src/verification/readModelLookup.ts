import {
  Agreement,
  Attribute,
  Client,
  Delegation,
  EService,
  EServiceTemplate,
  ProducerKeychain,
  Purpose,
  PurposeTemplate,
  unsafeBrandId,
} from "pagopa-interop-models";
import {
  agreementReadModelServiceBuilder,
  attributeReadModelServiceBuilder,
  catalogReadModelServiceBuilder,
  clientReadModelServiceBuilder,
  delegationReadModelServiceBuilder,
  eserviceTemplateReadModelServiceBuilder,
  makeDrizzleConnection,
  producerKeychainReadModelServiceBuilder,
  purposeReadModelServiceBuilder,
  purposeTemplateReadModelServiceBuilder,
} from "pagopa-interop-readmodel";
import { z } from "zod";

import { EntityKind } from "../domains.js";

type ReadModelEntry = { entity: unknown; version: number };

/** Reads an entity from its read model, through the existing aggregators. */
export type ReadModelLookup = (
  kind: EntityKind,
  id: string
) => Promise<ReadModelEntry | undefined>;

/**
 * The domain schemas, to drop from the reconstructed entities the extra
 * properties some V1 converters copy from the protobuf messages.
 */
export const entitySchemas: Record<EntityKind, z.ZodTypeAny> = {
  eservice: EService,
  agreement: Agreement,
  purpose: Purpose,
  attribute: Attribute,
  client: Client,
  producerKeychain: ProducerKeychain,
  delegation: Delegation,
  eserviceTemplate: EServiceTemplate,
  purposeTemplate: PurposeTemplate,
};

type WithMetadata = { data: unknown; metadata: { version: number } };

export function readModelLookup(
  db: ReturnType<typeof makeDrizzleConnection>
): ReadModelLookup {
  const catalog = catalogReadModelServiceBuilder(db);
  const agreements = agreementReadModelServiceBuilder(db);
  const purposes = purposeReadModelServiceBuilder(db);
  const attributes = attributeReadModelServiceBuilder(db);
  const clients = clientReadModelServiceBuilder(db);
  const producerKeychains = producerKeychainReadModelServiceBuilder(db);
  const delegations = delegationReadModelServiceBuilder(db);
  const eserviceTemplates = eserviceTemplateReadModelServiceBuilder(db);
  const purposeTemplates = purposeTemplateReadModelServiceBuilder(db);

  const getters: Record<
    EntityKind,
    (id: string) => Promise<WithMetadata | undefined>
  > = {
    eservice: (id) => catalog.getEServiceById(unsafeBrandId(id)),
    agreement: (id) => agreements.getAgreementById(unsafeBrandId(id)),
    purpose: (id) => purposes.getPurposeById(unsafeBrandId(id)),
    attribute: (id) => attributes.getAttributeById(unsafeBrandId(id)),
    client: (id) => clients.getClientById(unsafeBrandId(id)),
    producerKeychain: (id) =>
      producerKeychains.getProducerKeychainById(unsafeBrandId(id)),
    delegation: (id) => delegations.getDelegationById(unsafeBrandId(id)),
    eserviceTemplate: (id) =>
      eserviceTemplates.getEServiceTemplateById(unsafeBrandId(id)),
    purposeTemplate: (id) =>
      purposeTemplates.getPurposeTemplateById(unsafeBrandId(id)),
  };

  return async (kind, id) => {
    const result = await getters[kind](id);
    return result === undefined
      ? undefined
      : { entity: result.data, version: result.metadata.version };
  };
}
