/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { isAxiosError } from "axios";
import {
  bffApi,
  selfcareV2ClientApi,
  SelfcareV2UsersClient,
  tenantApi,
} from "pagopa-interop-api-clients";
import { WithLogger } from "pagopa-interop-commons";
import { ApiError, CorrelationId, TenantId } from "pagopa-interop-models";

import {
  toApiSelfcareInstitution,
  toApiSelfcareProduct,
  toApiSelfcareUser,
  toBffApiCompactUser,
} from "../api/selfcareApiConverter.js";
import { toBffApiParentTenants } from "../api/tenantApiConverter.js";
import { PagoPAInteropBeClients } from "../clients/clientsProvider.js";
import { config } from "../config/config.js";
import { missingSelfcareId, userNotFound } from "../model/errors.js";
import { BffAppContext } from "../utilities/context.js";
import { assertRequesterCanRetrieveUsers } from "./validators.js";

const isAxiosNotFoundError = (error: unknown): boolean =>
  isAxiosError(error) && error.response?.status === 404;

export async function getSelfcareCompactUserById(
  selfcareClient: SelfcareV2UsersClient,
  userId: string,
  selfcareId: string,
  correlationId: CorrelationId
): Promise<bffApi.CompactUser> {
  try {
    const user = await selfcareClient.getUserInfoUsingGET({
      params: { id: userId },
      queries: { institutionId: selfcareId },
      headers: { "X-Correlation-Id": correlationId },
    });

    return toBffApiCompactUser(user, userId);
  } catch (error: unknown) {
    /**
     * To avoid breaking the user experience in case of a user that has been removed from selfcare but is still referenced in a client,
     * we return a fallback user instead of throwing an error.
     */
    if (isAxiosNotFoundError(error)) {
      return toBffApiCompactUser(
        {
          id: userId,
          name: "Utente rimosso",
          surname: "",
        },
        userId
      );
    }
    throw error;
  }
}

function toSafeApiSelfcareInstitution(
  institution: selfcareV2ClientApi.UserInstitutionResource,
  userId: string,
  logger: WithLogger<BffAppContext>["logger"]
): bffApi.SelfcareInstitution | undefined {
  try {
    return toApiSelfcareInstitution(institution);
  } catch (error) {
    if (error instanceof ApiError && error.code === "selfcareEntityNotFilled") {
      logger.warn(
        `Skipping incomplete selfcare institution for user ${userId} - ${error.detail}`
      );
      return undefined;
    }

    throw error;
  }
}

export function selfcareServiceBuilder({
  tenantProcessClient,
  selfcareV2InstitutionClient,
  selfcareV2UserClient,
}: PagoPAInteropBeClients) {
  const filterByUserNameOfSurname = (
    users: selfcareV2ClientApi.UserResource[],
    query?: string
  ): selfcareV2ClientApi.UserResource[] =>
    !query
      ? users
      : users.filter(
          (user) =>
            user.name?.toLowerCase().includes(query.toLowerCase()) ||
            user.surname?.toLowerCase().includes(query.toLowerCase())
        );

  async function getTenantsWithHierarchyBySelfcareIds(
    selfcareIds: string[],
    { headers, logger }: WithLogger<BffAppContext>
  ): Promise<tenantApi.SelfcareTenantHierarchy[]> {
    const selfcareHierarchyBatchSize = 100;
    const tenantsWithHierarchy: tenantApi.SelfcareTenantHierarchy[] = [];
    const selfcareIdsToProcess = [...new Set(selfcareIds)];

    while (selfcareIdsToProcess.length > 0) {
      const selfcareIdsBatch = selfcareIdsToProcess.splice(
        0,
        selfcareHierarchyBatchSize
      );
      try {
        const { results } =
          await tenantProcessClient.selfcare.getTenantsWithHierarchyBySelfcareIds(
            { selfcareIds: selfcareIdsBatch },
            { headers }
          );
        tenantsWithHierarchy.push(...results);
      } catch (error: unknown) {
        logger.warn(
          `Failed to retrieve tenant hierarchies for ${selfcareIdsBatch.length} Selfcare institutions: ${String(error)}`
        );
      }
    }

    return tenantsWithHierarchy;
  }

  return {
    async getSelfcareUser(
      userIdQuery: string,
      {
        authData: { selfcareId: institutionId, userId, organizationId },
        logger,
        correlationId,
      }: WithLogger<BffAppContext>
    ): Promise<bffApi.User> {
      logger.info(
        `Retrieving User with institution id ${institutionId}, user ${userId}`
      );

      const users: selfcareV2ClientApi.UserResource[] =
        await selfcareV2InstitutionClient.getInstitutionUsersByProductUsingGET({
          params: { institutionId },
          queries: {
            userId: userIdQuery,
          },
          headers: {
            "X-Correlation-Id": correlationId,
          },
        });

      const user = users.at(0);
      if (!user) {
        throw userNotFound(userIdQuery, institutionId);
      }
      return toApiSelfcareUser(user, organizationId);
    },

    async getSelfcareInstitutionsProducts({
      authData: { selfcareId: institutionId, userId },
      logger,
      correlationId,
    }: WithLogger<BffAppContext>): Promise<bffApi.SelfcareProduct[]> {
      logger.info(
        `Retrieving Products for Institution ${institutionId} and User ${userId}`
      );
      const products =
        await selfcareV2InstitutionClient.getInstitutionProductsUsingGET({
          params: { institutionId },
          queries: { userId },
          headers: {
            "X-Correlation-Id": correlationId,
          },
        });

      return products.map(toApiSelfcareProduct);
    },

    async getSelfcareInstitutions(
      ctx: WithLogger<BffAppContext>
    ): Promise<bffApi.SelfcareInstitution[]> {
      const {
        authData: { userId },
        logger,
        correlationId,
      } = ctx;
      logger.info(`Retrieving Institutions for User ${userId}`);

      const institutions = await selfcareV2UserClient.v2getUserInstitution({
        queries: {
          userId,
          states: "ACTIVE",
          products: config.selfcareProductName,
        },
        headers: {
          "X-Correlation-Id": correlationId,
        },
      });

      const selfcareInstitutions = institutions.flatMap((institution) => {
        const selfcareInstitution = toSafeApiSelfcareInstitution(
          institution,
          userId,
          logger
        );

        return selfcareInstitution ? [selfcareInstitution] : [];
      });

      const tenantsWithHierarchy = await getTenantsWithHierarchyBySelfcareIds(
        selfcareInstitutions.map(({ id }) => id),
        ctx
      );
      return selfcareInstitutions.map((institution) => {
        const tenant = tenantsWithHierarchy.find(
          ({ selfcareId }) => selfcareId === institution.id
        );
        return tenant
          ? {
              ...institution,
              subUnitType: tenant.subUnitType,
              parentTenants: toBffApiParentTenants(tenant.parentTenants),
            }
          : institution;
      });
    },

    async getInstitutionUsers(
      tenantId: TenantId,
      userId: string | undefined,
      roles: string[],
      query: string | undefined,
      { logger, correlationId, headers, authData }: WithLogger<BffAppContext>
    ): Promise<bffApi.Users> {
      logger.info(`Retrieving users for institutions ${tenantId}`);

      assertRequesterCanRetrieveUsers(authData.organizationId, tenantId);

      const tenant = await tenantProcessClient.tenant.getTenant({
        params: { id: tenantId },
        headers,
      });

      if (!tenant.selfcareId) {
        throw missingSelfcareId(tenantId);
      }

      const selfcareId = tenant.selfcareId;
      const users: selfcareV2ClientApi.UserResource[] =
        await selfcareV2InstitutionClient.getInstitutionUsersByProductUsingGET({
          params: { institutionId: selfcareId },
          queries: {
            userId,
            productRoles: roles.join(","),
          },
          headers: {
            "X-Correlation-Id": correlationId,
          },
        });

      return filterByUserNameOfSurname(users, query).map((user) =>
        toApiSelfcareUser(user, tenantId)
      );
    },
  };
}

export type SelfcareService = ReturnType<typeof selfcareServiceBuilder>;
