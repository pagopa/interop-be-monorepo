import { authorizationApi, m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import { retry, WithLogger } from "pagopa-interop-commons";
import { ClientId, UserId, unsafeBrandId } from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  toGetClientsApiQueryParams,
  toM2MGatewayApiConsumerClient,
} from "../api/clientApiConverter.js";
import { toM2MJWK, toM2MKey } from "../api/keysApiConverter.js";
import {
  toGetPurposesApiQueryParamsForClient,
  toM2MGatewayApiPurpose,
} from "../api/purposeApiConverter.js";
import { PagoPAInteropBeClients } from "../clients/clientsProvider.js";
import { WithMaybeMetadata } from "../clients/zodiosWithMetadataPatch.js";
import { config } from "../config/config.js";
import { clientAdminIdNotFound } from "../model/errors.js";
import { M2MGatewayAppContext } from "../utils/context.js";
import {
  isPolledVersionAtLeastResponseVersion,
  pollResourceUntilDeletion,
  pollResourceWithMetadata,
} from "../utils/polling.js";
import {
  assertClientIsConsumer,
  assertClientVisibilityIsFull,
} from "../utils/validators/clientValidators.js";
import { assertTenantHasSelfcareId } from "../utils/validators/tenantValidators.js";
import { getSelfcareUserById } from "./userService.js";

export type ClientService = ReturnType<typeof clientServiceBuilder>;

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function clientServiceBuilder(clients: PagoPAInteropBeClients) {
  const retrieveClientById = (
    clientId: ClientId,
    headers: M2MGatewayAppContext["headers"]
  ): Promise<WithMaybeMetadata<authorizationApi.Client>> =>
    clients.authorizationClient.client.getClient({
      params: { clientId },
      headers,
    });

  const pollClient = (
    response: WithMaybeMetadata<authorizationApi.Client>,
    headers: M2MGatewayAppContext["headers"]
  ): Promise<WithMaybeMetadata<authorizationApi.Client>> =>
    pollResourceWithMetadata(() =>
      retrieveClientById(unsafeBrandId(response.data.id), headers)
    )({
      condition: isPolledVersionAtLeastResponseVersion(response),
    });

  const pollClientUntilDeletion = (
    clientId: ClientId,
    headers: M2MGatewayAppContext["headers"]
  ): Promise<void> =>
    pollResourceUntilDeletion(() => retrieveClientById(clientId, headers))({});

  return {
    async getClientAdminId(
      clientId: ClientId,
      {
        headers,
        logger,
      }: Pick<WithLogger<M2MGatewayAppContext>, "headers" | "logger">
    ): Promise<UserId> {
      logger.info(`Retrieving client with id ${clientId} to get its adminId`);

      const { data: client } = await retrieveClientById(clientId, headers);

      const adminId = match(client)
        .with(
          { visibility: authorizationApi.Visibility.Enum.FULL },
          (c) => c.adminId
        )
        .with(
          { visibility: authorizationApi.Visibility.Enum.PARTIAL },
          () => undefined
        )
        .exhaustive();

      if (adminId === undefined) {
        throw clientAdminIdNotFound(client);
      }

      return unsafeBrandId<UserId>(adminId);
    },
    async getClient(
      clientId: ClientId,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.Client> {
      logger.info(`Retrieving client with id ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);
      return toM2MGatewayApiConsumerClient(client);
    },
    async getClients(
      params: m2mGatewayApiV3.GetClientsQueryParams,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.Clients> {
      const { limit, offset, name, consumerId } = params;
      logger.info(
        `Retrieving clients with name ${name}, consumerId ${consumerId}, offset ${offset}, limit ${limit}`
      );

      const {
        data: { results, totalCount },
      } = await clients.authorizationClient.client.getClients({
        queries: toGetClientsApiQueryParams(params),
        headers,
      });

      return {
        results: results.map(toM2MGatewayApiConsumerClient),
        pagination: {
          limit,
          offset,
          totalCount,
        },
      };
    },
    async addClientPurpose(
      clientId: ClientId,
      seed: m2mGatewayApiV3.ClientAddPurpose,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Adding purpose ${seed.purposeId} to client with id ${clientId}`
      );

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const response =
        await clients.authorizationClient.client.addClientPurpose(seed, {
          params: { clientId },
          headers,
        });

      await pollClient(response, headers);
    },
    async getClientPurposes(
      clientId: ClientId,
      {
        limit,
        offset,
        eserviceIds,
        states,
      }: m2mGatewayApiV3.GetClientPurposesQueryParams,
      { headers, logger, authData }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.Purposes> {
      logger.info(`Retrieving purposes for client with id ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      assertClientVisibilityIsFull(client);

      const clientPurposesIds = client.purposes;

      if (clientPurposesIds.length === 0) {
        return {
          results: [],
          pagination: {
            limit,
            offset,
            totalCount: 0,
          },
        };
      }

      const queries = toGetPurposesApiQueryParamsForClient({
        limit,
        offset,
        eserviceIds,
        states,
        clientId,
      });

      const { data } = await clients.purposeProcessClient.getPurposes({
        queries,
        headers,
      });

      const { results: paginatedPurposes, totalCount } = data;

      return {
        pagination: {
          limit,
          offset,
          totalCount,
        },
        results: paginatedPurposes.map((purpose) =>
          toM2MGatewayApiPurpose(purpose, authData.organizationId)
        ),
      };
    },
    async removeClientPurpose(
      clientId: ClientId,
      purposeId: string,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Removing purpose ${purposeId} from client with id ${clientId}`
      );

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const response =
        await clients.authorizationClient.client.removeClientPurpose(
          undefined,
          {
            params: { clientId, purposeId },
            headers,
          }
        );

      await pollClient(response, headers);
    },
    async getClientKeys(
      clientId: ClientId,
      { limit, offset }: m2mGatewayApiV3.GetClientKeysQueryParams,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.JWKs> {
      logger.info(`Retrieving keys for client with id ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const {
        data: { keys, totalCount },
      } = await clients.authorizationClient.client.getClientKeys({
        params: { clientId },
        queries: { limit, offset },
        headers,
      });

      const jwks = await Promise.all(
        keys.map((key) =>
          clients.authorizationClient.key
            .getJWKByKid({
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
    async createClientKey(
      clientId: ClientId,
      seed: m2mGatewayApiV3.KeySeed,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.Key> {
      logger.info(`Create a new key for client with id ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const { data: key, metadata } =
        await clients.authorizationClient.client.createKey(seed, {
          params: { clientId },
          headers,
        });

      await pollClient({ data: client, metadata }, headers);

      const { data: jwkData } = await retry(
        () =>
          clients.authorizationClient.key.getJWKByKid({
            params: { kid: key.kid },
            headers,
          }),
        {
          retries: config.defaultPollingMaxRetries,
          delay: config.defaultPollingRetryDelay,
        }
      );

      return toM2MKey({ jwk: jwkData.jwk, clientId });
    },
    async deleteClientKey(
      clientId: ClientId,
      keyId: string,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(
        `Deleting key for client with id ${clientId} and its keyId ${keyId}`
      );

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const { data, metadata } =
        await clients.authorizationClient.client.deleteClientKeyById(
          undefined,
          {
            params: { clientId, keyId },
            headers,
          }
        );

      await pollClient({ data, metadata }, headers);
    },
    async getClientUsers(
      clientId: string,
      ctx: WithLogger<M2MGatewayAppContext>,
      { limit, offset }: m2mGatewayApiV3.GetClientUsersQueryParams
    ): Promise<m2mGatewayApiV3.Users> {
      ctx.logger.info(`Retrieving users for client ${clientId}`);

      const { data: client } = await retrieveClientById(
        unsafeBrandId(clientId),
        ctx.headers
      );
      assertClientIsConsumer(client);

      const { data: tenant } =
        await clients.tenantProcessClient.tenant.getTenant({
          params: { id: ctx.authData.organizationId },
          headers: ctx.headers,
        });

      assertTenantHasSelfcareId(tenant);

      const clientUsers =
        await clients.authorizationClient.client.getClientUsers({
          params: { clientId },
          headers: ctx.headers,
        });

      const users = await Promise.all(
        clientUsers.data.map(async (id) =>
          getSelfcareUserById(
            clients,
            id,
            tenant.selfcareId,
            ctx.headers["X-Correlation-Id"]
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

    async addClientUsers(
      clientId: ClientId,
      userId: string,
      { headers, logger }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(`Adding user ${userId} to client with id ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const response = await clients.authorizationClient.client.addUsers(
        { userIds: [userId] },
        {
          params: { clientId },
          headers,
        }
      );

      await pollClient(response, headers);
    },
    async removeClientUser(
      clientId: ClientId,
      userId: string,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(`Removing user ${userId} from client ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      const response = await clients.authorizationClient.client.removeUser(
        undefined,
        {
          params: { clientId, userId },
          headers,
        }
      );

      await pollClient(response, headers);
    },

    async createClient(
      seed: authorizationApi.ClientSeed,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.Client> {
      logger.info(`Creating client with name ${seed.name}`);

      const client =
        await clients.authorizationClient.client.createConsumerClient(seed, {
          headers,
        });

      await pollClient(client, headers);

      return toM2MGatewayApiConsumerClient(client.data);
    },

    async updateClient(
      clientId: ClientId,
      seed: m2mGatewayApiV3.PatchUpdateClientSeed,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<m2mGatewayApiV3.Client> {
      logger.info(`Updating client with id ${clientId}`);

      const { data: currentClient } = await retrieveClientById(
        clientId,
        headers
      );
      assertClientIsConsumer(currentClient);

      const response = await clients.authorizationClient.client.updateClient(
        seed,
        { params: { clientId }, headers }
      );

      const client = await pollClient(response, headers);
      return toM2MGatewayApiConsumerClient(client.data);
    },

    async deleteClient(
      clientId: ClientId,
      { logger, headers }: WithLogger<M2MGatewayAppContext>
    ): Promise<void> {
      logger.info(`Deleting client with id ${clientId}`);

      const { data: client } = await retrieveClientById(clientId, headers);
      assertClientIsConsumer(client);

      await clients.authorizationClient.client.deleteClient(undefined, {
        params: { clientId },
        headers,
      });

      await pollClientUntilDeletion(clientId, headers);
    },
  };
}
