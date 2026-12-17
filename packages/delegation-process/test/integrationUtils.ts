/* eslint-disable functional/no-let */
import {
  createPersonalDataPrevention,
  DetectionTransport,
  RefreshableInteropToken,
} from "pagopa-interop-commons";
import {
  ReadEvent,
  readLastEventByStreamId,
  setupTestContainersVitest,
  StoredEvent,
  writeInEventstore,
} from "pagopa-interop-commons-test";
import {
  Agreement,
  Delegation,
  DelegationEvent,
  DelegationId,
  EService,
  Tenant,
  toDelegationV2,
} from "pagopa-interop-models";
import {
  agreementReadModelServiceBuilder,
  catalogReadModelServiceBuilder,
  delegationReadModelServiceBuilder,
  tenantReadModelServiceBuilder,
} from "pagopa-interop-readmodel";
import {
  upsertAgreement,
  upsertDelegation,
  upsertEService,
  upsertTenant,
} from "pagopa-interop-readmodel/testUtils";
import { afterAll, afterEach, beforeEach, inject, vi } from "vitest";

import { delegationServiceBuilder } from "../src/services/delegationService.js";
import { readModelServiceBuilderSQL } from "../src/services/readModelServiceSQL.js";

export const { cleanup, postgresDB, readModelDB } =
  await setupTestContainersVitest(
    inject("eventStoreConfig"),
    inject("fileManagerConfig"),
    undefined,
    undefined,
    undefined,
    inject("readModelSQLConfig")
  );

afterEach(cleanup);

const delegationReadModelServiceSQL =
  delegationReadModelServiceBuilder(readModelDB);
const catalogReadModelServiceSQL = catalogReadModelServiceBuilder(readModelDB);
const tenantReadModelServiceSQL = tenantReadModelServiceBuilder(readModelDB);
const agreementReadModelServiceSQL =
  agreementReadModelServiceBuilder(readModelDB);

const readModelService = readModelServiceBuilderSQL({
  readModelDB,
  delegationReadModelServiceSQL,
  catalogReadModelServiceSQL,
  tenantReadModelServiceSQL,
  agreementReadModelServiceSQL,
});
afterAll(() => {
  vi.useRealTimers();
});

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
  tokenGet.mockReset().mockResolvedValue({ serialized: "delegation-token" });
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

export const delegationService = delegationServiceBuilder(
  postgresDB,
  readModelService,
  prevention
);

const writeSubmitDelegationInEventstore = async (
  delegation: Delegation
): Promise<void> => {
  const createProducerDelegationEvent: DelegationEvent = {
    type: "ProducerDelegationSubmitted",
    event_version: 2,
    data: {
      delegation: toDelegationV2(delegation),
    },
  };

  const eventToWrite: StoredEvent<DelegationEvent> = {
    stream_id: delegation.id,
    version: 0,
    event: createProducerDelegationEvent,
  };

  await writeInEventstore(eventToWrite, "delegation", postgresDB);
};

export const readLastDelegationEvent = async (
  delegationId: DelegationId
): Promise<ReadEvent<DelegationEvent>> =>
  await readLastEventByStreamId(delegationId, "delegation", postgresDB);

export const addOneDelegation = async (
  delegation: Delegation
): Promise<void> => {
  await writeSubmitDelegationInEventstore(delegation);
  await upsertDelegation(readModelDB, delegation, 0);
};

export const addOneTenant = async (tenant: Tenant): Promise<void> => {
  await upsertTenant(readModelDB, tenant, 0);
};
export const addOneEservice = async (eservice: EService): Promise<void> => {
  await upsertEService(readModelDB, eservice, 0);
};

export const addOneAgreement = async (agreement: Agreement): Promise<void> => {
  await upsertAgreement(readModelDB, agreement, 0);
};
