import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter } from "@zodios/express";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import {
  ZodiosContext,
  ExpressContext,
  zodiosValidationErrorToApiProblem,
  validateAuthorization,
  authRole,
  authorizationErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import {
  emptyErrorMapper,
  serviceName,
  unsafeBrandId,
} from "pagopa-interop-models";

import { toM2MPersonalDataRejectionProblem } from "../api/personalDataRejectionApiConverter.js";
import { makeApiProblem } from "../model/errors.js";
import { ClientService } from "../services/clientService.js";
import { fromM2MGatewayAppContext } from "../utils/context.js";
import {
  getClientErrorMapper,
  updateClientErrorMapper,
} from "../utils/errorMappers.js";

const { M2M_ROLE, M2M_ADMIN_ROLE } = authRole;

const authorizationPersonalDataRejectedCode = personalDataRejectedCode(
  serviceName.AUTHORIZATION_PROCESS,
  authorizationErrorCodes
);
const clientPublicFields = new Map([
  ["name", "name"],
  ["description", "description"],
]);
const keyPublicFields = new Map([["name", "name"]]);

const clientRouter = (
  ctx: ZodiosContext,
  clientService: ClientService
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
  const clientRouter = ctx.router(m2mGatewayApiV3.clientsApi.api, {
    validationErrorHandler: zodiosValidationErrorToApiProblem,
  });

  clientRouter
    .get("/clients", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const clients = await clientService.getClients(req.query, ctx);

        return res.status(200).send(m2mGatewayApiV3.Clients.parse(clients));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          "Error retrieving clients"
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/clients", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
        const client = await clientService.createClient(req.body, ctx);
        return res.status(200).send(m2mGatewayApiV3.Client.parse(client));
      } catch (error) {
        const logMessage = "Error creating client";
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: authorizationPersonalDataRejectedCode,
            publicFields: clientPublicFields,
          }
        );
        if (projectedProblem) {
          return res.status(projectedProblem.status).send(projectedProblem);
        }
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          logMessage
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/clients/:clientId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const client = await clientService.getClient(
          unsafeBrandId(req.params.clientId),
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.Client.parse(client));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getClientErrorMapper,
          ctx,
          `Error retrieving client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .patch("/clients/:clientId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const client = await clientService.updateClient(
          unsafeBrandId(req.params.clientId),
          req.body,
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.Client.parse(client));
      } catch (error) {
        const logMessage = `Error updating client with id ${req.params.clientId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: authorizationPersonalDataRejectedCode,
            publicFields: clientPublicFields,
          }
        );
        if (projectedProblem) {
          return res.status(projectedProblem.status).send(projectedProblem);
        }
        const errorRes = makeApiProblem(
          error,
          updateClientErrorMapper,
          ctx,
          logMessage
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .delete("/clients/:clientId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        await clientService.deleteClient(
          unsafeBrandId(req.params.clientId),
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error deleting client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/clients/:clientId/purposes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const purposes = await clientService.getClientPurposes(
          unsafeBrandId(req.params.clientId),
          req.query,
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.Purposes.parse(purposes));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving purposes for client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/clients/:clientId/purposes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        await clientService.addClientPurpose(
          unsafeBrandId(req.params.clientId),
          req.body,
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error adding purpose to client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .delete("/clients/:clientId/purposes/:purposeId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        await clientService.removeClientPurpose(
          unsafeBrandId(req.params.clientId),
          unsafeBrandId(req.params.purposeId),
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error removing purpose with id ${req.params.purposeId} from client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/clients/:clientId/keys", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const keys = await clientService.getClientKeys(
          unsafeBrandId(req.params.clientId),
          req.query,
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.JWKs.parse(keys));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving keys for client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/clients/:clientId/keys", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
        const key = await clientService.createClientKey(
          unsafeBrandId(req.params.clientId),
          req.body,
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.Key.parse(key));
      } catch (error) {
        const logMessage = `Error creating key for client with id ${req.params.clientId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: authorizationPersonalDataRejectedCode,
            publicFields: keyPublicFields,
          }
        );
        if (projectedProblem) {
          return res.status(projectedProblem.status).send(projectedProblem);
        }
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          logMessage
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .delete("/clients/:clientId/keys/:keyId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
        await clientService.deleteClientKey(
          unsafeBrandId(req.params.clientId),
          req.params.keyId,
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error deleting key with id ${req.params.keyId} for client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/clients/:clientId/users", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
        const users = await clientService.getClientUsers(
          req.params.clientId,
          ctx,
          req.query
        );

        return res.status(200).send(m2mGatewayApiV3.Users.parse(users));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving users of client ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/clients/:clientId/users", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        await clientService.addClientUsers(
          unsafeBrandId(req.params.clientId),
          req.body.userId,
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error adding user to client with id ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .delete("/clients/:clientId/users/:userId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
        await clientService.removeClientUser(
          unsafeBrandId(req.params.clientId),
          req.params.userId,
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error removing user ${req.params.userId} from client ${req.params.clientId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    });
  return clientRouter;
};

export default clientRouter;
