import {
  RefreshableInteropToken,
  createPersonalDataPrevention,
  DetectionTransport,
} from "pagopa-interop-commons";
import {
  ReadEvent,
  StoredEvent,
  readLastEventByStreamId,
  setupTestContainersVitest,
  writeInEventstore,
} from "pagopa-interop-commons-test";
import {
  EService,
  EServiceEvent,
  toEServiceV2,
  EServiceTemplate,
  EServiceTemplateEvent,
  toEServiceTemplateV2,
  Attribute,
  Tenant,
  Agreement,
  Delegation,
  EServiceDescriptorPurposeTemplate,
  EServiceTemplateVersionPurposeTemplate,
  EServiceId,
  PurposeTemplate,
  TenantId,
  TenantKind,
} from "pagopa-interop-models";
import {
  catalogReadModelServiceBuilder,
  eserviceTemplateReadModelServiceBuilder,
  tenantReadModelServiceBuilder,
} from "pagopa-interop-readmodel";
import {
  upsertAgreement,
  upsertAttribute,
  upsertDelegation,
  upsertEService,
  upsertEServiceTemplate,
  upsertPurposeTemplate,
  upsertPurposeTemplateEServiceDescriptor,
  upsertEServiceTemplateVersionPurposeTemplate,
  upsertTenant,
} from "pagopa-interop-readmodel/testUtils";
import { tenantKindHistory } from "pagopa-interop-tenant-kind-history-db-models";
import { inject, afterEach, beforeEach, vi } from "vitest";

import { catalogServiceBuilder } from "../src/services/catalogService.js";
import { readModelServiceBuilderSQL } from "../src/services/readModelServiceSQL.js";

export const {
  cleanup,
  postgresDB,
  fileManager,
  readModelDB,
  tenantKindHistoryDB,
} = await setupTestContainersVitest(
  inject("eventStoreConfig"),
  inject("fileManagerConfig"),
  undefined,
  undefined,
  undefined,
  inject("readModelSQLConfig"),
  undefined,
  undefined,
  undefined,
  inject("tenantKindHistoryDBConfig")
);

afterEach(cleanup);

const catalogReadModelServiceSQL = catalogReadModelServiceBuilder(readModelDB);
const tenantReadModelServiceSQL = tenantReadModelServiceBuilder(readModelDB);
const eserviceTemplateReadModelServiceSQL =
  eserviceTemplateReadModelServiceBuilder(readModelDB);

export const readModelService = readModelServiceBuilderSQL(
  readModelDB,
  catalogReadModelServiceSQL,
  tenantReadModelServiceSQL,
  eserviceTemplateReadModelServiceSQL,
  tenantKindHistoryDB
);

export const tokenGet = vi.fn();
export const detectionTransport = vi.fn<DetectionTransport>();
const realPrevention = createPersonalDataPrevention({
  transport: detectionTransport,
  interopToken: { get: tokenGet } as unknown as RefreshableInteropToken,
});
export const prevention = {
  assertAllowed: vi.fn(realPrevention.assertAllowed),
};
beforeEach(() => {
  tokenGet.mockReset().mockResolvedValue({ serialized: "catalog-test-token" });
  detectionTransport.mockReset().mockImplementation(async (request) => ({
    results: request.fields.map(({ fieldId }) => ({
      fieldId,
      detectedCategories: [],
    })),
  }));
  vi.mocked(prevention.assertAllowed)
    .mockReset()
    .mockImplementation(realPrevention.assertAllowed);
});

export const catalogService = catalogServiceBuilder(
  postgresDB,
  readModelService,
  fileManager,
  prevention
);
const writeEServiceInEventstore = async (eservice: EService): Promise<void> => {
  const eserviceEvent: EServiceEvent = {
    type: "EServiceAdded",
    event_version: 2,
    data: { eservice: toEServiceV2(eservice) },
  };
  const eventToWrite: StoredEvent<EServiceEvent> = {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    stream_id: eserviceEvent.data.eservice!.id,
    version: 0,
    event: eserviceEvent,
  };

  await writeInEventstore(eventToWrite, "catalog", postgresDB);
};

const writeEServiceTemplateInEventstore = async (
  eserviceTemplate: EServiceTemplate
): Promise<void> => {
  const eserviceTemplateEvent: EServiceTemplateEvent = {
    type: "EServiceTemplateAdded",
    event_version: 2,
    data: { eserviceTemplate: toEServiceTemplateV2(eserviceTemplate) },
  };
  const eventToWrite: StoredEvent<EServiceTemplateEvent> = {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    stream_id: eserviceTemplateEvent.data.eserviceTemplate!.id,
    version: 0,
    event: eserviceTemplateEvent,
  };

  await writeInEventstore(eventToWrite, "eservice_template", postgresDB);
};

export const addOneEService = async (eservice: EService): Promise<void> => {
  await writeEServiceInEventstore(eservice);
  await upsertEService(readModelDB, eservice, 0);
};

export const addOneAttribute = async (attribute: Attribute): Promise<void> => {
  await upsertAttribute(readModelDB, attribute, 0);
};

export const addOneTenant = async (tenant: Tenant): Promise<void> => {
  await upsertTenant(readModelDB, tenant, 0);
};

export const addOneAgreement = async (agreement: Agreement): Promise<void> => {
  await upsertAgreement(readModelDB, agreement, 0);
};

export const addOneDelegation = async (
  delegation: Delegation
): Promise<void> => {
  await upsertDelegation(readModelDB, delegation, 0);
};

export const countEserviceEvents = async (
  eserviceId: EServiceId
): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM catalog.events WHERE stream_id = $1",
    [eserviceId]
  );
  return Number(count);
};

export const readLastEserviceEvent = async (
  eserviceId: EServiceId
): Promise<ReadEvent<EServiceEvent>> =>
  await readLastEventByStreamId(eserviceId, "catalog", postgresDB);

export const addOneEServiceTemplate = async (
  eServiceTemplate: EServiceTemplate
): Promise<void> => {
  await writeEServiceTemplateInEventstore(eServiceTemplate);
  await upsertEServiceTemplate(readModelDB, eServiceTemplate, 0);
};

export const addOnePurposeTemplate = async (
  purposeTemplate: PurposeTemplate
): Promise<void> => {
  await upsertPurposeTemplate(readModelDB, purposeTemplate, 0);
};

export const addOnePurposeTemplateEServiceDescriptor = async (
  link: EServiceDescriptorPurposeTemplate
): Promise<void> => {
  await upsertPurposeTemplateEServiceDescriptor(readModelDB, link, 0);
};

export const addOneEServiceTemplateVersionPurposeTemplate = async (
  link: EServiceTemplateVersionPurposeTemplate
): Promise<void> => {
  await upsertEServiceTemplateVersionPurposeTemplate(readModelDB, link, 0);
};

export const addOneTenantKindHistory = async ({
  tenantId,
  metadataVersion,
  kind,
  modifiedAt,
}: {
  tenantId: TenantId;
  metadataVersion: number;
  kind: TenantKind;
  modifiedAt: Date;
}): Promise<void> => {
  await tenantKindHistoryDB.insert(tenantKindHistory).values({
    tenantId,
    metadataVersion,
    kind,
    modifiedAt: modifiedAt.toISOString(),
  });
};
