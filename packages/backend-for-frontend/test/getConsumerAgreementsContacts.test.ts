import {
  agreementApi,
  catalogApi,
  delegationApi,
  tenantApi,
} from "pagopa-interop-api-clients";
import { FileManager, genericLogger, WithLogger } from "pagopa-interop-commons";
import {
  getMockedApiAgreement,
  getMockedApiTenant,
} from "pagopa-interop-commons-test";
import { CorrelationId, generateId } from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import { agreementServiceBuilder } from "../src/services/agreementService.js";
import { BffAppContext } from "../src/utilities/context.js";
import {
  getMockCatalogApiEService,
  getMockCatalogApiEServiceDescriptor,
  getMockDelegationApiDelegation,
} from "./mockUtils.js";

describe("getConsumerAgreements contacts", () => {
  it("should look up each tenant contact once per request", async () => {
    const consumerId = generateId();
    const producerId = generateId();
    const delegateId = generateId();
    const descriptorId = generateId();
    const eserviceId = generateId();

    const toTenant = (id: string): tenantApi.Tenant => ({
      ...getMockedApiTenant({ attributes: [] }),
      id,
      contactId: generateId(),
      mails: [],
      features: [],
    });
    const tenants = new Map<string, tenantApi.Tenant>(
      [consumerId, producerId, delegateId].map((id) => [id, toTenant(id)])
    );

    const descriptor: catalogApi.EServiceDescriptor = {
      ...getMockCatalogApiEServiceDescriptor(),
      id: descriptorId,
      state: catalogApi.EServiceDescriptorState.Values.PUBLISHED,
    };
    const eservice: catalogApi.EService = {
      ...getMockCatalogApiEService(),
      id: eserviceId,
      producerId,
      descriptors: [descriptor],
    };
    const delegation: delegationApi.Delegation = {
      ...getMockDelegationApiDelegation(),
      delegatorId: consumerId,
      delegateId,
      eserviceId,
      state: delegationApi.DelegationState.Values.ACTIVE,
      kind: delegationApi.DelegationKind.Values.DELEGATED_CONSUMER,
    };
    const agreements: agreementApi.Agreement[] = [1, 2, 3].map(() => ({
      ...getMockedApiAgreement({
        eserviceId,
        descriptorId,
        consumerId,
        consumerDocuments: [],
        stamps: {},
      }),
      producerId,
    }));

    const getTenantContact = vi.fn(
      async ({ params }: { params: { tenantId: string } }) => ({
        address: `${params.tenantId}@example.org`,
      })
    );
    const clients = {
      agreementProcessClient: {
        getAgreements: vi.fn().mockResolvedValue({
          results: agreements,
          totalCount: agreements.length,
        }),
      },
      tenantProcessClient: {
        tenant: {
          getTenantContact,
          getTenant: vi.fn(({ params }: { params: { id: string } }) =>
            Promise.resolve(tenants.get(params.id))
          ),
        },
      },
      catalogProcessClient: {
        getEServiceById: vi.fn().mockResolvedValue(eservice),
      },
      delegationProcessClient: {
        delegation: {
          getDelegations: vi.fn().mockResolvedValue({ results: [delegation] }),
        },
      },
      inAppNotificationManagerClient: {
        filterUnreadNotifications: vi.fn().mockResolvedValue([]),
      },
    } as unknown as PagoPAInteropBeClients;

    const correlationId = generateId<CorrelationId>();
    const ctx: WithLogger<BffAppContext> = {
      correlationId,
      authData: { organizationId: consumerId },
      headers: {
        "X-Correlation-Id": correlationId,
        Authorization: "authorization",
        "X-Forwarded-For": "x-forwarded-for",
      },
      logger: genericLogger,
    } as WithLogger<BffAppContext>;

    const result = await agreementServiceBuilder(
      clients,
      {} as FileManager
    ).getConsumerAgreements(
      {
        offset: 0,
        limit: 10,
        eservicesIds: [],
        producersIds: [],
        states: [],
      },
      ctx
    );

    expect(getTenantContact).toHaveBeenCalledTimes(2);
    expect(getTenantContact).toHaveBeenCalledWith({
      params: { tenantId: delegateId },
      headers: ctx.headers,
    });
    expect(getTenantContact).toHaveBeenCalledWith({
      params: { tenantId: consumerId },
      headers: ctx.headers,
    });
    expect(result.results).toHaveLength(3);
    for (const entry of result.results) {
      expect(entry.delegation?.delegate.contactMail).toEqual({
        address: `${delegateId}@example.org`,
      });
      expect(entry.delegation?.delegator.contactMail).toEqual({
        address: `${consumerId}@example.org`,
      });
    }
  });
});
