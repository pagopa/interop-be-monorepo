import { authorizationApi, m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import {
  retry,
  WithLogger,
  CORRELATION_ID_HEADER,
} from "pagopa-interop-commons";
import {
  EServiceId,
  ProducerKeychainId,
  unsafeBrandId,
} from "pagopa-interop-models";

import { toM2MGatewayApiEService } from "../api/eserviceApiConverter.js";
import { toM2MJWK, toM2MProducerKey } from "../api/keysApiConverter.js";
import {
  toGetProducerKeychainsApiQueryParams,
  toM2MGatewayApiProducerKeychain,
} from "../api/producerKeychainApiConverter.js";
import { PagoPAInteropBeClients } from "../clients/clientsProvider.js";
import { WithMaybeMetadata } from "../clients/zodiosWithMetadataPatch.js";
import { config } from "../config/config.js";
import { M2MGatewayAppContext } from "../utils/context.js";
import {
  isPolledVersionAtLeastResponseVersion,
  pollResourceUntilDeletion,
  pollResourceWithMetadata,
} from "../utils/polling.js";
import { assertProducerKeychainVisibilityIsFull } from "../utils/validators/keychainValidators.js";
import { assertTenantHasSelfcareId } from "../utils/validators/tenantValidators.js";
import { getSelfcareUserById, getInstitutionUser } from "./userService.js";

export type ProducerKeychainService = ReturnType<
  typeof producerKeychainServiceBuilder
>;

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function producerKeychainServiceBuilder(
  clients: PagoPAInteropBeClients
) {
  const retrieveProducerKeychainById = (
    keychainId: ProducerKeychainId,
    headers: M2MGatewayAppContext["headers"]
  ): Promise<WithMaybeMetadata<authorizationApi.ProducerKeychain>> =>
    clients.authorizationClient.producerKeychain.getProducerKeychain({
      params: { producerKeychainId: unsafeBrandId(keychainId) },
      headers,
    });

  const pollProducerKeychain = (
    response: WithMaybeMetadata<authorizationApi.ProducerKeychain>,
    headers: M2MGatewayAppContext["headers"]
  ): Promise<WithMaybeMetadata<authorizationApi.ProducerKeychain>> =>
    pollResourceWithMetadata(() =>
      retrieveProducerKeychainById(unsafeBrandId(response.data.id), headers)
    )({
      condition: isPolledVersionAtLeastResponseVersion(response),
    });

  const pollProducerKeychainUntilDeletion = (
    keychainId: ProducerKeychainId,
    headers: M2MGatewayAppContext["headers"]
  ): Promise<void> =>
    pollResourceUntilDeletion(() =>
      retrieveProducerKeychainById(keychainId, headers)
    )({});

  return {
    async getProducerKeychain(
      keychainId: ProducerKeychainId,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.ProducerKeychain> {
      logger.info(`Retrieving producer keychain with id ${keychainId}`);

      const keychain = await retrieveProducerKeychainById(keychainId, headers);

      return toM2MGatewayApiProducerKeychain(keychain.data);
    },
    async updateProducerKeychain(
      keychainId: ProducerKeychainId,
      seed: m2mGatewayApiV3.PatchUpdateProducerKeychainSeed,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.ProducerKeychain> {
      logger.info(`Updating producer keychain with id ${keychainId}`);

      const response =
        await clients.authorizationClient.producerKeychain.updateProducerKeychain(
          seed,
          { params: { producerKeychainId: keychainId }, headers }
        );

      const producerKeychain = await pollProducerKeychain(response, headers);
      return toM2MGatewayApiProducerKeychain(producerKeychain.data);
    },
    async getProducerKeychains(
      params: m2mGatewayApiV3.GetProducerKeychainsQueryParams,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.ProducerKeychains> {
      const { limit, offset, name, producerId } = params;
      logger.info(
        `Retrieving producer keychains with name ${name}, producerId ${producerId}, offset ${offset}, limit ${limit}`
      );

      const {
        data: { results, totalCount },
      } =
        await clients.authorizationClient.producerKeychain.getProducerKeychains(
          {
            queries: toGetProducerKeychainsApiQueryParams(params),
            headers,
          }
        );

      return {
        results: results.map(toM2MGatewayApiProducerKeychain),
        pagination: {
          limit,
          offset,
          totalCount,
        },
      };
    },
    async getProducerKeychainEServices(
      keychainId: ProducerKeychainId,
      {
        limit,
        offset,
      }: m2mGatewayApiV3.GetProducerKeychainEServicesQueryParams,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.EServices> {
      logger.info(
        `Retrieving e-services for producer keychain with id ${keychainId}`
      );

      const { data: keychain } = await retrieveProducerKeychainById(
        keychainId,
        headers
      );

      assertProducerKeychainVisibilityIsFull(keychain);

      const paginatedEServiceIds = keychain.eservices.slice(
        offset,
        offset + limit
      );

      const paginatedEServices = await clients.catalogProcessClient
        .getEServices({
          queries: { eservicesIds: paginatedEServiceIds, offset: 0, limit },
          headers,
        })
        .then(({ data: eService }) => eService.results);

      return {
        pagination: {
          limit,
          offset,
          totalCount: keychain.eservices.length,
        },
        results: paginatedEServices.map(toM2MGatewayApiEService),
      };
    },
    async getProducerKeychainKeys(
      keychainId: ProducerKeychainId,
      { limit, offset }: m2mGatewayApiV3.GetProducerKeychainKeysQueryParams,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.JWKs> {
      logger.info(
        `Retrieving keys for producer keychain with id ${keychainId}`
      );

      const {
        data: { keys, totalCount },
      } = await clients.authorizationClient.producerKeychain.getProducerKeys({
        params: { producerKeychainId: keychainId },
        queries: { limit, offset },
        headers,
      });

      const jwks = await Promise.all(
        keys.map((key) =>
          clients.authorizationClient.key
            .getProducerJWKByKid({
              params: { kid: key.kid },
              headers,
            })
            .then(({ data: jwk }) => jwk.jwk)
        )
      );

      return {
        pagination: {
          limit,
          offset,
          totalCount,
        },
        results: jwks.map(toM2MJWK),
      };
    },
    async createProducerKeychainKey(
      keychainId: ProducerKeychainId,
      seed: m2mGatewayApiV3.KeySeed,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.ProducerKey> {
      logger.info(
        `Create a new key for producer keychain with id ${keychainId}`
      );

      const { data: producerKeychain } = await retrieveProducerKeychainById(
        keychainId,
        headers
      );

      const { data: key, metadata } =
        await clients.authorizationClient.producerKeychain.createProducerKey(
          seed,
          { params: { producerKeychainId: keychainId }, headers }
        );

      await pollProducerKeychain({ data: producerKeychain, metadata }, headers);

      const { data: jwkData } = await retry(
        () =>
          clients.authorizationClient.key.getProducerJWKByKid({
            params: { kid: key.kid },
            headers,
          }),
        {
          retries: config.defaultPollingMaxRetries,
          delay: config.defaultPollingRetryDelay,
        }
      );

      return toM2MProducerKey({
        jwk: jwkData.jwk,
        producerKeychainId: unsafeBrandId(keychainId),
      });
    },
    async addProducerKeychainEService(
      producerKeychainId: ProducerKeychainId,
      seed: m2mGatewayApiV3.ProducerKeychainAddEService,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Adding e-service ${seed.eserviceId} to producer keychain with id ${producerKeychainId}`
      );

      const response =
        await clients.authorizationClient.producerKeychain.addProducerKeychainEService(
          seed,
          {
            params: {
              producerKeychainId,
            },
            headers,
          }
        );

      await pollProducerKeychain(response, headers);
    },
    async removeProducerKeychainEService(
      producerKeychainId: ProducerKeychainId,
      eserviceId: EServiceId,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Removing e-service ${eserviceId} from producer keychain with id ${producerKeychainId}`
      );

      const response =
        await clients.authorizationClient.producerKeychain.removeProducerKeychainEService(
          undefined,
          {
            params: { producerKeychainId, eserviceId },
            headers,
          }
        );

      await pollProducerKeychain(response, headers);
    },
    async deleteProducerKeychainKey(
      keychainId: ProducerKeychainId,
      keyId: string,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Deleting key for producer keychain with id ${keychainId} and its keyId ${keyId}`
      );

      const { data, metadata } =
        await clients.authorizationClient.producerKeychain.deleteProducerKeyById(
          undefined,
          {
            params: { producerKeychainId: keychainId, keyId },
            headers,
          }
        );

      await pollProducerKeychain({ data, metadata }, headers);
    },
    async getProducerKeychainUsers(
      producerKeychainId: string,
      ctx: WithLogger<M2MGatewayAppContext>,
      { limit, offset }: m2mGatewayApiV3.GetProducerKeychainUsersQueryParams
    ): Promise<m2mGatewayApiV3.Users> {
      ctx.logger.info(
        `Retrieving users for producer keychain ${producerKeychainId}`
      );

      const { data: tenant } =
        await clients.tenantProcessClient.tenant.getTenant({
          params: { id: ctx.authData.organizationId },
          headers: ctx.headers,
        });

      assertTenantHasSelfcareId(tenant);

      const producerKeychainUsers =
        await clients.authorizationClient.producerKeychain.getProducerKeychainUsers(
          {
            params: { producerKeychainId },
            headers: ctx.headers,
          }
        );

      const users = await Promise.all(
        producerKeychainUsers.data.map(async (id) =>
          getSelfcareUserById(
            clients,
            id,
            tenant.selfcareId,
            ctx.headers[CORRELATION_ID_HEADER]
          )
        )
      );

      const results: m2mGatewayApiV3.User[] = users.slice(
        offset,
        offset + limit
      );

      return {
        results,
        pagination: {
          limit,
          offset,
          totalCount: users.length,
        },
      };
    },
    async addProducerKeychainUsers(
      producerKeychainId: ProducerKeychainId,
      userId: string,
      { headers, logger, authData }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Adding user ${userId} to producer keychain with id ${producerKeychainId}`
      );

      const { data: tenant } =
        await clients.tenantProcessClient.tenant.getTenant({
          params: { id: authData.organizationId },
          headers,
        });

      assertTenantHasSelfcareId(tenant);

      await getInstitutionUser(
        clients,
        unsafeBrandId(userId),
        tenant.selfcareId,
        unsafeBrandId(tenant.id),
        headers
      );

      const response =
        await clients.authorizationClient.producerKeychain.addProducerKeychainUsers(
          { userIds: [userId] },
          {
            params: { producerKeychainId },
            headers,
          }
        );

      await pollProducerKeychain(response, headers);
    },
    async removeProducerKeychainUser(
      producerKeychainId: ProducerKeychainId,
      userId: string,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Removing user ${userId} from producer keychain ${producerKeychainId}`
      );

      const response =
        await clients.authorizationClient.producerKeychain.removeProducerKeychainUser(
          undefined,
          {
            params: { producerKeychainId, userId },
            headers,
          }
        );

      await pollProducerKeychain(response, headers);
    },
    async createProducerKeychain(
      seed: m2mGatewayApiV3.ProducerKeychainSeed,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.ProducerKeychain> {
      logger.info(`Creating producer keychain with name ${seed.name}`);

      const result =
        await clients.authorizationClient.producerKeychain.createProducerKeychain(
          seed,
          {
            headers,
          }
        );

      await pollProducerKeychain(result, headers);

      return toM2MGatewayApiProducerKeychain(result.data);
    },

    async deleteProducerKeychain(
      keychainId: ProducerKeychainId,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(`Deleting producer keychain with id ${keychainId}`);

      await clients.authorizationClient.producerKeychain.deleteProducerKeychain(
        undefined,
        {
          params: { producerKeychainId: keychainId },
          headers,
        }
      );

      await pollProducerKeychainUntilDeletion(keychainId, headers);
    },
  };
}
