import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter } from "@zodios/express";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import {
  ZodiosContext,
  ExpressContext,
  zodiosValidationErrorToApiProblem,
  authRole,
  validateAuthorization,
  attributeRegistryErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import { emptyErrorMapper, serviceName } from "pagopa-interop-models";

import { toM2MPersonalDataRejectionProblem } from "../api/personalDataRejectionApiConverter.js";
import { makeApiProblem } from "../model/errors.js";
import { AttributeService } from "../services/attributeService.js";
import { fromM2MGatewayAppContext } from "../utils/context.js";
import { getAttributeErrorMapper } from "../utils/errorMappers.js";

const { M2M_ADMIN_ROLE, M2M_ROLE } = authRole;

const attributePersonalDataRejection = {
  rejectionCode: personalDataRejectedCode(
    serviceName.ATTRIBUTE_REGISTRY_PROCESS,
    attributeRegistryErrorCodes
  ),
  publicFields: new Map([
    ["name", "name"],
    ["description", "description"],
  ]),
};

const attributeRouter = (
  ctx: ZodiosContext,
  attributeService: AttributeService
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
  const attributeRouter = ctx.router(m2mGatewayApiV3.attributesApi.api, {
    validationErrorHandler: zodiosValidationErrorToApiProblem,
  });

  attributeRouter
    .get("/certifiedAttributes/:attributeId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attribute = await attributeService.getCertifiedAttribute(
          req.params.attributeId,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.CertifiedAttribute.parse(attribute));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getAttributeErrorMapper,
          ctx,
          `Error retrieving certified attribute with id ${req.params.attributeId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/certifiedDiscreteAttributes/:attributeId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attribute = await attributeService.getCertifiedDiscreteAttribute(
          req.params.attributeId,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.CertifiedDiscreteAttribute.parse(attribute));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getAttributeErrorMapper,
          ctx,
          `Error retrieving certified discrete attribute with id ${req.params.attributeId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/declaredAttributes/:attributeId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attribute = await attributeService.getDeclaredAttribute(
          req.params.attributeId,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.DeclaredAttribute.parse(attribute));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getAttributeErrorMapper,
          ctx,
          `Error retrieving declared attribute with id ${req.params.attributeId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/verifiedAttributes/:attributeId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attribute = await attributeService.getVerifiedAttribute(
          req.params.attributeId,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.VerifiedAttribute.parse(attribute));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getAttributeErrorMapper,
          ctx,
          `Error retrieving verified attribute with id ${req.params.attributeId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/certifiedAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const attribute = await attributeService.createCertifiedAttribute(
          req.body,
          ctx
        );
        return res
          .status(201)
          .send(m2mGatewayApiV3.CertifiedAttribute.parse(attribute));
      } catch (error) {
        const logMessage = "Error creating certified attribute";
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          attributePersonalDataRejection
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
    .get("/certifiedAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attributes = await attributeService.getCertifiedAttributes(
          req.query,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.CertifiedAttributes.parse(attributes));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          "Error retrieving certified attributes"
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/certifiedDiscreteAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const attribute =
          await attributeService.createCertifiedDiscreteAttribute(
            req.body,
            ctx
          );
        return res
          .status(201)
          .send(m2mGatewayApiV3.CertifiedDiscreteAttribute.parse(attribute));
      } catch (error) {
        const logMessage = "Error creating certified discrete attribute";
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          attributePersonalDataRejection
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
    .get("/certifiedDiscreteAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attributes =
          await attributeService.getCertifiedDiscreteAttributes(req.query, ctx);

        return res
          .status(200)
          .send(m2mGatewayApiV3.CertifiedDiscreteAttributes.parse(attributes));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          "Error retrieving certified discrete attributes"
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/declaredAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attributes = await attributeService.getDeclaredAttributes(
          req.query,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.DeclaredAttributes.parse(attributes));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          "Error retrieving declared attributes"
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/verifiedAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const attributes = await attributeService.getVerifiedAttributes(
          req.query,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.VerifiedAttributes.parse(attributes));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          "Error retrieving verified attributes"
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/verifiedAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const attribute = await attributeService.createVerifiedAttribute(
          req.body,
          ctx
        );
        return res
          .status(201)
          .send(m2mGatewayApiV3.VerifiedAttribute.parse(attribute));
      } catch (error) {
        const logMessage = "Error creating verified attribute";
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          attributePersonalDataRejection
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
    .post("/declaredAttributes", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const attribute = await attributeService.createDeclaredAttribute(
          req.body,
          ctx
        );
        return res
          .status(201)
          .send(m2mGatewayApiV3.DeclaredAttribute.parse(attribute));
      } catch (error) {
        const logMessage = "Error creating declared attribute";
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          attributePersonalDataRejection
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
    });

  return attributeRouter;
};

export default attributeRouter;
