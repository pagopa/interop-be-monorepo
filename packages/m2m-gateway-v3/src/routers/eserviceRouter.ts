import { KMSClient } from "@aws-sdk/client-kms";
import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter } from "@zodios/express";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import {
  ZodiosContext,
  ExpressContext,
  zodiosValidationErrorToApiProblem,
  validateAuthorization,
  authRole,
  catalogErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import {
  emptyErrorMapper,
  serviceName,
  unsafeBrandId,
} from "pagopa-interop-models";

import {
  riskAnalysisAnswerFields,
  toM2MPersonalDataRejectionProblem,
} from "../api/personalDataRejectionApiConverter.js";
import { makeApiProblem } from "../model/errors.js";
import { EserviceService } from "../services/eserviceService.js";
import { fromM2MGatewayAppContext } from "../utils/context.js";
import {
  getEserviceDescriptorErrorMapper,
  downloadEServiceDescriptorInterfaceErrorMapper,
  downloadEServiceDescriptorAsyncExchangeCallbackInterfaceErrorMapper,
  uploadEServiceDescriptorInterfaceErrorMapper,
  uploadEServiceDescriptorAsyncExchangeCallbackInterfaceErrorMapper,
  deleteEServiceDescriptorInterfaceErrorMapper,
  deleteEServiceDescriptorAsyncExchangeCallbackInterfaceErrorMapper,
  deleteDraftEServiceDescriptorErrorMapper,
  getEServiceRiskAnalysisErrorMapper,
  getEServiceDescriptorAttributesErrorMapper,
  createEServiceDescriptorAttributeGroupsErrorMapper,
  deleteEServiceDescriptorAttributeFromGroupErrorMapper,
  updateEServiceDescriptorAttributeInGroupErrorMapper,
  assignEServiceDescriptorAttributesErrorMapper,
} from "../utils/errorMappers.js";
import { sendDownloadedDocumentAsFormData } from "../utils/fileDownload.js";

const { M2M_ADMIN_ROLE, M2M_ROLE } = authRole;

const catalogPersonalDataRejectedCode = personalDataRejectedCode(
  serviceName.CATALOG_PROCESS,
  catalogErrorCodes
);
// The process checks the name of the uploaded file as "fileName".
const documentPublicFields = new Map([
  ["prettyName", "prettyName"],
  ["fileName", "file"],
]);

const eserviceRouter = (
  ctx: ZodiosContext,
  eserviceService: EserviceService,
  kmsClient: KMSClient
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
  const eserviceRouter = ctx.router(m2mGatewayApiV3.eservicesApi.api, {
    validationErrorHandler: zodiosValidationErrorToApiProblem,
  });

  eserviceRouter
    .get("/eservices", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const eservices = await eserviceService.getEServices(req.query, ctx);

        return res.status(200).send(m2mGatewayApiV3.EServices.parse(eservices));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving eservices`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/eservices", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.createEService(req.body, ctx);

        return res.status(201).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const logMessage = "Error creating eservice";
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([
              ["name", "name"],
              ["description", "description"],
              ["descriptor.description", "descriptor.description"],
            ]),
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
    .get("/eservices/:eserviceId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.getEService(
          unsafeBrandId(req.params.eserviceId),
          ctx
        );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving eservice with id ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .patch("/eservices/:eserviceId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.updateDraftEService(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const logMessage = `Error updating eservice with id ${req.params.eserviceId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([
              ["name", "name"],
              ["description", "description"],
            ]),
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
    .delete("/eservices/:eserviceId", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        await eserviceService.deleteEService(
          unsafeBrandId(req.params.eserviceId),
          ctx
        );
        return res.status(200).send({});
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error deleting eservice with id ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/eservices/:eserviceId/scheduleArchive", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.scheduleArchiveEService(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const logMessage = `Error scheduling archiving for eservice with id ${req.params.eserviceId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([["archivingReason", "archivingReason"]]),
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
    .post(
      "/eservices/:eserviceId/approveDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eservice =
            await eserviceService.approveDelegatedEServiceArchiving(
              unsafeBrandId(req.params.eserviceId),
              ctx
            );
          return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error approving delegated archiving request for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/rejectDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eservice =
            await eserviceService.rejectDelegatedEServiceArchiving(
              unsafeBrandId(req.params.eserviceId),
              req.body,
              ctx
            );
          return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
        } catch (error) {
          const logMessage = `Error rejecting delegated archiving request for eservice with id ${req.params.eserviceId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: new Map([["rejectionReason", "rejectionReason"]]),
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
      }
    )
    .post(
      "/eservices/:eserviceId/submitDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eservice =
            await eserviceService.submitDelegatedEServiceArchiving(
              unsafeBrandId(req.params.eserviceId),
              req.body,
              ctx
            );
          return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
        } catch (error) {
          const logMessage = `Error submitting delegated archiving for eservice with id ${req.params.eserviceId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: new Map([["archivingReason", "archivingReason"]]),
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
      }
    )
    .delete(
      "/eservices/:eserviceId/submitDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const eservice =
            await eserviceService.cancelDelegatedEServiceArchiving(
              unsafeBrandId(req.params.eserviceId),
              ctx
            );
          return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error deleting delegated archiving for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/submitDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const descriptor =
            await eserviceService.submitDelegatedDescriptorArchiving(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(descriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error submitting delegated archiving for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/submitDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const descriptor =
            await eserviceService.cancelDelegatedDescriptorArchiving(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(descriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error deleting delegated archiving for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/approveDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const descriptor =
            await eserviceService.approveDelegatedDescriptorArchiving(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(descriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error approving delegated archiving request for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/rejectDelegatedArchiving",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const descriptor =
            await eserviceService.rejectDelegatedDescriptorArchiving(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(descriptor));
        } catch (error) {
          const logMessage = `Error rejecting delegated archiving request for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: new Map([["rejectionReason", "rejectionReason"]]),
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
      }
    )
    .patch("/eservices/:eserviceId/delegation", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice =
          await eserviceService.updatePublishedEServiceDelegation(
            unsafeBrandId(req.params.eserviceId),
            req.body,
            ctx
          );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error updating delegation configurations of eservice with id ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .patch("/eservices/:eserviceId/description", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice =
          await eserviceService.updatePublishedEServiceDescription(
            unsafeBrandId(req.params.eserviceId),
            req.body,
            ctx
          );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const logMessage = `Error updating description of eservice with id ${req.params.eserviceId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([["description", "description"]]),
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
    .patch("/eservices/:eserviceId/name", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.updatePublishedEServiceName(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const logMessage = `Error updating name of eservice with id ${req.params.eserviceId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([["name", "name"]]),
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
    .patch("/eservices/:eserviceId/signalHub", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.updatePublishedEServiceSignalHub(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error updating Signal Hub flag for eservice with id ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/eservices/:eserviceId/personalDataFlag", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.updateEServicePersonalDataFlag(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );

        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error updating personalData flag for eservice with id ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get("/eservices/:eserviceId/descriptors", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const descriptors = await eserviceService.getEServiceDescriptors(
          unsafeBrandId(req.params.eserviceId),
          req.query,
          ctx
        );

        return res
          .status(200)
          .send(m2mGatewayApiV3.EServiceDescriptors.parse(descriptors));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving eservice ${req.params.eserviceId} descriptors`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/eservices/:eserviceId/descriptors", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const descriptor = await eserviceService.createDescriptor(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );

        return res
          .status(201)
          .send(m2mGatewayApiV3.EServiceDescriptor.parse(descriptor));
      } catch (error) {
        const logMessage = `Error creating descriptor for eservice with id ${req.params.eserviceId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([["description", "description"]]),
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
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

          const descriptor = await eserviceService.getEServiceDescriptor(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );

          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(descriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            getEserviceDescriptorErrorMapper,
            ctx,
            `Error retrieving eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .patch(
      "/eservices/:eserviceId/descriptors/:descriptorId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eservice = await eserviceService.updateDraftEServiceDescriptor(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.body,
            ctx
          );

          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eservice));
        } catch (error) {
          const logMessage = `Error updating eservice descriptor with id ${req.params.descriptorId} for eservice ${req.params.eserviceId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: new Map([["description", "description"]]),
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
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          await eserviceService.deleteDraftEServiceDescriptor(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteDraftEServiceDescriptorErrorMapper,
            ctx,
            `Error deleting descriptor with id ${req.params.descriptorId} for eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .patch(
      "/eservices/:eserviceId/descriptors/:descriptorId/quotas",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eservice =
            await eserviceService.updatePublishedEServiceDescriptorQuotas(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );

          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eservice));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error updating quotas for eservice descriptor with id ${req.params.descriptorId} for eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/documents",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const document =
            await eserviceService.uploadEServiceDescriptorDocument(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );

          return res.status(201).send(m2mGatewayApiV3.Document.parse(document));
        } catch (error) {
          const logMessage = `Error uploading document for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: documentPublicFields,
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
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/documents",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

          const documents =
            await eserviceService.getEServiceDescriptorDocuments(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.query,
              ctx
            );

          return res
            .status(200)
            .send(m2mGatewayApiV3.Documents.parse(documents));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error retrieving documents for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/documents/:documentId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const file = await eserviceService.downloadEServiceDescriptorDocument(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            unsafeBrandId(req.params.documentId),
            ctx
          );

          return sendDownloadedDocumentAsFormData(
            file,
            res,
            ctx.authData.clientId,
            kmsClient
          );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error retrieving document with id ${req.params.documentId} for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/documents/:documentId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          await eserviceService.deleteEServiceDescriptorDocument(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            unsafeBrandId(req.params.documentId),
            ctx
          );

          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error deleting document with id ${req.params.documentId} for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/interface",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const file =
            await eserviceService.downloadEServiceDescriptorInterface(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              ctx
            );
          return sendDownloadedDocumentAsFormData(
            file,
            res,
            ctx.authData.clientId,
            kmsClient
          );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            downloadEServiceDescriptorInterfaceErrorMapper,
            ctx,
            `Error retrieving interface for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/asyncExchangeCallbackInterface",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const file =
            await eserviceService.downloadEServiceDescriptorAsyncExchangeCallbackInterface(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              ctx
            );
          return sendDownloadedDocumentAsFormData(
            file,
            res,
            ctx.authData.clientId,
            kmsClient
          );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            downloadEServiceDescriptorAsyncExchangeCallbackInterfaceErrorMapper,
            ctx,
            `Error retrieving async exchange callback interface for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/asyncExchangeCallbackInterface",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const document =
            await eserviceService.uploadEServiceDescriptorAsyncExchangeCallbackInterface(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );

          return res.status(201).send(m2mGatewayApiV3.Document.parse(document));
        } catch (error) {
          const logMessage = `Error uploading async exchange callback interface for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: documentPublicFields,
            }
          );
          if (projectedProblem) {
            return res.status(projectedProblem.status).send(projectedProblem);
          }
          const errorRes = makeApiProblem(
            error,
            uploadEServiceDescriptorAsyncExchangeCallbackInterfaceErrorMapper,
            ctx,
            logMessage
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/asyncExchangeCallbackInterface",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          await eserviceService.deleteEServiceDescriptorAsyncExchangeCallbackInterface(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );

          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteEServiceDescriptorAsyncExchangeCallbackInterfaceErrorMapper,
            ctx,
            `Error deleting async exchange callback interface for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/interface",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const document =
            await eserviceService.uploadEServiceDescriptorInterface(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );

          return res.status(201).send(m2mGatewayApiV3.Document.parse(document));
        } catch (error) {
          const logMessage = `Error uploading interface for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: documentPublicFields,
            }
          );
          if (projectedProblem) {
            return res.status(projectedProblem.status).send(projectedProblem);
          }
          const errorRes = makeApiProblem(
            error,
            uploadEServiceDescriptorInterfaceErrorMapper,
            ctx,
            logMessage
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/interface",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          await eserviceService.deleteEServiceDescriptorInterface(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );

          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteEServiceDescriptorInterfaceErrorMapper,
            ctx,
            `Error deleting interface for eservice ${req.params.eserviceId} descriptor with id ${req.params.descriptorId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/suspend",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const eserviceDescriptor = await eserviceService.suspendDescriptor(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error suspending descriptor with ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/unsuspend",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const eserviceDescriptor = await eserviceService.unsuspendDescriptor(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );

          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error unsuspending descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/publish",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eserviceDescriptor = await eserviceService.publishDescriptor(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            ctx
          );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error publishing descriptor with ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/approve",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eserviceDescriptor =
            await eserviceService.approveDelegatedEServiceDescriptor(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error approving descriptor with ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/reject",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eserviceDescriptor =
            await eserviceService.rejectDelegatedEServiceDescriptor(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const logMessage = `Error rejecting descriptor ${req.params.descriptorId} for delegated eservice ${req.params.eserviceId}`;
          const projectedProblem = toM2MPersonalDataRejectionProblem(
            error,
            ctx,
            logMessage,
            {
              rejectionCode: catalogPersonalDataRejectedCode,
              publicFields: new Map([["rejectionReason", "rejectionReason"]]),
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
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/scheduleArchive",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eserviceDescriptor =
            await eserviceService.scheduleArchiveEserviceDescriptor(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error archiving descriptor ${req.params.descriptorId} for eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/scheduleArchive",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          const eserviceDescriptor =
            await eserviceService.cancelEServiceDescriptorArchiving(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              ctx
            );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceDescriptor.parse(eserviceDescriptor));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error canceling archiving for descriptor ${req.params.descriptorId} for eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete("/eservices/:eserviceId/scheduleArchive", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const eservice = await eserviceService.cancelEServiceArchiving(
          unsafeBrandId(req.params.eserviceId),
          ctx
        );
        return res.status(200).send(m2mGatewayApiV3.EService.parse(eservice));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error canceling archiving for eservice ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .post("/eservices/:eserviceId/riskAnalyses", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

        const riskAnalysis = await eserviceService.createEServiceRiskAnalysis(
          unsafeBrandId(req.params.eserviceId),
          req.body,
          ctx
        );
        return res
          .status(201)
          .send(m2mGatewayApiV3.EServiceRiskAnalysis.parse(riskAnalysis));
      } catch (error) {
        const logMessage = `Error creating risk analysis for eservice with id ${req.params.eserviceId}`;
        const projectedProblem = toM2MPersonalDataRejectionProblem(
          error,
          ctx,
          logMessage,
          {
            rejectionCode: catalogPersonalDataRejectedCode,
            publicFields: new Map([
              ["name", "name"],
              ...riskAnalysisAnswerFields(req.body.riskAnalysisForm.answers),
            ]),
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
    .get("/eservices/:eserviceId/riskAnalyses", async (req, res) => {
      const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

      try {
        validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

        const riskAnalysis = await eserviceService.getEServiceRiskAnalyses(
          unsafeBrandId(req.params.eserviceId),
          req.query,
          ctx
        );
        return res
          .status(200)
          .send(m2mGatewayApiV3.EServiceRiskAnalyses.parse(riskAnalysis));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving risk analyses for eservice with id ${req.params.eserviceId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    })
    .get(
      "/eservices/:eserviceId/riskAnalyses/:riskAnalysisId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);

          const riskAnalysis = await eserviceService.getEServiceRiskAnalysis(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.riskAnalysisId),
            ctx
          );
          return res
            .status(200)
            .send(m2mGatewayApiV3.EServiceRiskAnalysis.parse(riskAnalysis));
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            getEServiceRiskAnalysisErrorMapper,
            ctx,
            `Error retrieving risk analysis ${req.params.riskAnalysisId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/riskAnalyses/:riskAnalysisId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);

        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          await eserviceService.deleteEServiceRiskAnalysis(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.riskAnalysisId),
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            emptyErrorMapper,
            ctx,
            `Error deleting risk analysis ${req.params.riskAnalysisId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedAttributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const attributes =
            await eserviceService.getEserviceDescriptorCertifiedAttributes(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              { limit: req.query.limit, offset: req.query.offset },
              ctx
            );
          return res
            .status(200)
            .send(
              m2mGatewayApiV3.EServiceDescriptorCertifiedAttributes.parse(
                attributes
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            getEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error retrieving certified attributes for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedDiscreteAttributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const attributes =
            await eserviceService.getEserviceDescriptorCertifiedDiscreteAttributes(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              { limit: req.query.limit, offset: req.query.offset },
              ctx
            );
          return res
            .status(200)
            .send(
              m2mGatewayApiV3.EServiceDescriptorCertifiedDiscreteAttributes.parse(
                attributes
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            getEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error retrieving certified discrete attributes for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/declaredAttributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const attributes =
            await eserviceService.getEserviceDescriptorDeclaredAttributes(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              { limit: req.query.limit, offset: req.query.offset },
              ctx
            );
          return res
            .status(200)
            .send(
              m2mGatewayApiV3.EServiceDescriptorDeclaredAttributes.parse(
                attributes
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            getEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error retrieving declared attributes for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .get(
      "/eservices/:eserviceId/descriptors/:descriptorId/verifiedAttributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ROLE, M2M_ADMIN_ROLE]);
          const attributes =
            await eserviceService.getEserviceDescriptorVerifiedAttributes(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              { limit: req.query.limit, offset: req.query.offset },
              ctx
            );
          return res
            .status(200)
            .send(
              m2mGatewayApiV3.EServiceDescriptorVerifiedAttributes.parse(
                attributes
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            getEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error retrieving verified attributes for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedAttributes/groups",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const attributesGroup =
            await eserviceService.createEServiceDescriptorCertifiedAttributesGroup(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(201)
            .send(
              m2mGatewayApiV3.EServiceDescriptorCertifiedAttributesGroup.parse(
                attributesGroup
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            createEServiceDescriptorAttributeGroupsErrorMapper,
            ctx,
            `Error creating certified attributes group for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedDiscreteAttributes/groups",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const attributesGroup =
            await eserviceService.createEServiceDescriptorCertifiedDiscreteAttributesGroup(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(201)
            .send(
              m2mGatewayApiV3.EServiceDescriptorCertifiedDiscreteAttributesGroup.parse(
                attributesGroup
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            createEServiceDescriptorAttributeGroupsErrorMapper,
            ctx,
            `Error creating certified discrete attributes group for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .patch(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedAttributes/groups/:groupIndex/attributes/:attributeId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.updateEServiceDescriptorCertifiedAttributeInGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            unsafeBrandId(req.params.attributeId),
            req.body,
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            updateEServiceDescriptorAttributeInGroupErrorMapper,
            ctx,
            `Error updating certified attribute ${req.params.attributeId} in group ${req.params.groupIndex} for descriptor ${req.params.descriptorId} of eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedAttributes/groups/:groupIndex/attributes/:attributeId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.deleteEServiceDescriptorCertifiedAttributeFromGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            unsafeBrandId(req.params.attributeId),
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteEServiceDescriptorAttributeFromGroupErrorMapper,
            ctx,
            `Error deleting certified attribute ${req.params.attributeId} from group ${req.params.groupIndex} for descriptor ${req.params.descriptorId} of eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedDiscreteAttributes/groups/:groupIndex/attributes/:attributeId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.deleteEServiceDescriptorCertifiedDiscreteAttributeFromGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            unsafeBrandId(req.params.attributeId),
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteEServiceDescriptorAttributeFromGroupErrorMapper,
            ctx,
            `Error deleting certified discrete attribute ${req.params.attributeId} from group ${req.params.groupIndex} for descriptor ${req.params.descriptorId} of eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/declaredAttributes/groups",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const attributesGroup =
            await eserviceService.createEServiceDescriptorDeclaredAttributesGroup(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(201)
            .send(
              m2mGatewayApiV3.EServiceDescriptorDeclaredAttributesGroup.parse(
                attributesGroup
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            createEServiceDescriptorAttributeGroupsErrorMapper,
            ctx,
            `Error creating declared attributes group for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/verifiedAttributes/groups/:groupIndex/attributes/:attributeId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.deleteEServiceDescriptorVerifiedAttributeFromGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            unsafeBrandId(req.params.attributeId),
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteEServiceDescriptorAttributeFromGroupErrorMapper,
            ctx,
            `Error deleting verified attribute ${req.params.attributeId} from group ${req.params.groupIndex} for descriptor ${req.params.descriptorId} of eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/verifiedAttributes/groups",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          const attributesGroup =
            await eserviceService.createEServiceDescriptorVerifiedAttributesGroup(
              unsafeBrandId(req.params.eserviceId),
              unsafeBrandId(req.params.descriptorId),
              req.body,
              ctx
            );
          return res
            .status(201)
            .send(
              m2mGatewayApiV3.EServiceDescriptorVerifiedAttributesGroup.parse(
                attributesGroup
              )
            );
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            createEServiceDescriptorAttributeGroupsErrorMapper,
            ctx,
            `Error creating verified attributes group for descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .delete(
      "/eservices/:eserviceId/descriptors/:descriptorId/declaredAttributes/groups/:groupIndex/attributes/:attributeId",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.deleteEServiceDescriptorDeclaredAttributeFromGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            unsafeBrandId(req.params.attributeId),
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            deleteEServiceDescriptorAttributeFromGroupErrorMapper,
            ctx,
            `Error deleting declared attribute ${req.params.attributeId} from group ${req.params.groupIndex} for descriptor ${req.params.descriptorId} of eservice ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedAttributes/groups/:groupIndex/attributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.assignEServiceDescriptorCertifiedAttributesToGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            req.body,
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            assignEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error assigning certified attributes to descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/certifiedDiscreteAttributes/groups/:groupIndex/attributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.assignEServiceDescriptorCertifiedDiscreteAttributesToGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            req.body,
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            assignEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error assigning certified discrete attributes to descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/declaredAttributes/groups/:groupIndex/attributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);
          await eserviceService.assignEServiceDescriptorDeclaredAttributesToGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            req.body,
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            assignEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error assigning declared attributes to descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    )
    .post(
      "/eservices/:eserviceId/descriptors/:descriptorId/verifiedAttributes/groups/:groupIndex/attributes",
      async (req, res) => {
        const ctx = fromM2MGatewayAppContext(req.ctx, req.headers);
        try {
          validateAuthorization(ctx, [M2M_ADMIN_ROLE]);

          await eserviceService.assignEServiceDescriptorVerifiedAttributesToGroup(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.params.groupIndex,
            req.body,
            ctx
          );
          return res.status(200).send({});
        } catch (error) {
          const errorRes = makeApiProblem(
            error,
            assignEServiceDescriptorAttributesErrorMapper,
            ctx,
            `Error assigning verified attributes to descriptor with id ${req.params.descriptorId} for eservice with id ${req.params.eserviceId}`
          );
          return res.status(errorRes.status).send(errorRes);
        }
      }
    );

  return eserviceRouter;
};

export default eserviceRouter;
