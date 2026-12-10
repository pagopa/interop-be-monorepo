import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter } from "@zodios/express";
import { create as createContentDisposition } from "content-disposition";
import { bffApi } from "pagopa-interop-api-clients";
import {
  ExpressContext,
  ZodiosContext,
  zodiosValidationErrorToApiProblem,
} from "pagopa-interop-commons";
import {
  badRequestError,
  emptyErrorMapper,
  unsafeBrandId,
} from "pagopa-interop-models";
import { z } from "zod";

import { makeApiProblem } from "../model/errors.js";
import { ProducerDashboardService } from "../services/producerDashboardService.js";
import { fromBffAppContext } from "../utilities/context.js";
import {
  getProducerDashboardArchivingErrorMapper,
  getProducerDashboardConsumerErrorMapper,
  getProducerDashboardSaturationErrorMapper,
  getProducerEServiceMonitoringArchivingErrorMapper,
  getProducerEServiceMonitoringArchivingAgreementsErrorMapper,
  getProducerEServiceMonitoringErrorMapper,
} from "../utilities/errorMappers.js";

const producerDashboardRouter = (
  ctx: ZodiosContext,
  producerDashboardService: ProducerDashboardService
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
  const producerDashboardRouter = ctx.router(bffApi.producersDashboardApi.api, {
    validationErrorHandler: zodiosValidationErrorToApiProblem,
  });

  const uuidSchema = z.string().uuid();
  const validateUuid = (value: string, fieldName: string): void => {
    if (!uuidSchema.safeParse(value).success) {
      throw badRequestError(`Invalid ${fieldName}: ${value}`);
    }
  };
  const validateOptionalSort = (
    value: unknown,
    schema:
      | typeof bffApi.SaturationSortBy
      | typeof bffApi.ProducerConsumersSortBy
      | typeof bffApi.ConsumerEServicesSortBy
      | typeof bffApi.DateNameSortBy,
    fieldName: string
  ): void => {
    if (value !== undefined && !schema.safeParse(value).success) {
      throw badRequestError(`Invalid ${fieldName}: ${String(value)}`);
    }
  };

  producerDashboardRouter.get("/producers/dashboard", async (req, res) => {
    const ctx = fromBffAppContext(req.ctx, req.headers);

    try {
      const result = await producerDashboardService.getProducerDashboard(ctx);

      return res.status(200).send(bffApi.ProducerDashboard.parse(result));
    } catch (error) {
      const errorRes = makeApiProblem(
        error,
        emptyErrorMapper,
        ctx,
        "Error retrieving producer dashboard"
      );
      return res.status(errorRes.status).send(errorRes);
    }
  });

  producerDashboardRouter.get(
    "/producers/dashboard/archiving",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerDashboardArchiving(
            req.query,
            ctx
          );

        return res.status(200).send(bffApi.MonitoringArchiving.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerDashboardArchivingErrorMapper,
          ctx,
          `Error retrieving producer dashboard archiving, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring/archivingAgreements",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerEServiceMonitoringArchivingAgreements(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.query,
            ctx
          );

        return res
          .status(200)
          .send(
            bffApi.ProducerEServiceMonitoringArchivingAgreements.parse(result)
          );
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerEServiceMonitoringArchivingAgreementsErrorMapper,
          ctx,
          `Error retrieving archiving agreements for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}, q ${req.query.q}, sortBy ${req.query.sortBy}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring/archivingAgreements/export",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        validateUuid(req.params.eserviceId, "eserviceId");
        validateUuid(req.params.descriptorId, "descriptorId");
        validateOptionalSort(
          req.query.sortBy,
          bffApi.DateNameSortBy,
          "sortBy"
        );
        const result =
          await producerDashboardService.exportProducerEServiceMonitoringArchivingAgreements(
            unsafeBrandId(req.params.eserviceId),
            unsafeBrandId(req.params.descriptorId),
            req.query,
            ctx
          );

        return res
          .status(200)
          .header(
            "Content-Disposition",
            createContentDisposition(result.filename)
          )
          .header("Content-Type", "text/csv; charset=utf-8")
          .send(result.file);
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerEServiceMonitoringArchivingAgreementsErrorMapper,
          ctx,
          `Error exporting archiving agreements for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}, sortBy ${req.query.sortBy}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );
    "/producers/dashboard/saturation",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerDashboardSaturation(
            req.query,
            ctx
          );

        return res
          .status(200)
          .send(bffApi.ProducerDashboardSaturation.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerDashboardSaturationErrorMapper,
          ctx,
          `Error retrieving producer dashboard saturation for q ${req.query.q}, sortBy ${req.query.sortBy}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/dashboard/saturation/export",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        validateOptionalSort(
          req.query.sortBy,
          bffApi.SaturationSortBy,
          "sortBy"
        );
        const result =
          await producerDashboardService.exportProducerDashboardSaturation(
            req.query,
            ctx
          );

        return res
          .status(200)
          .header(
            "Content-Disposition",
            createContentDisposition(result.filename)
          )
          .header("Content-Type", "text/csv; charset=utf-8")
          .send(result.file);
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerDashboardSaturationErrorMapper,
          ctx,
          `Error exporting producer dashboard saturation, sortBy ${req.query.sortBy}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );
    "/producers/eservices/:eserviceId/monitoring/archiving",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerEServiceMonitoringArchiving(
            unsafeBrandId(req.params.eserviceId),
            req.query,
            ctx
          );

        return res.status(200).send(bffApi.MonitoringArchiving.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerEServiceMonitoringArchivingErrorMapper,
          ctx,
          `Error retrieving archiving monitoring for e-service ${req.params.eserviceId}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/dashboard/consumers",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerDashboardConsumers(
            req.query,
            ctx
          );

        return res
          .status(200)
          .send(bffApi.ProducerDashboardConsumers.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving producer dashboard consumers for q ${req.query.q}, sortBy ${req.query.sortBy}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/dashboard/consumers/export",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        validateOptionalSort(
          req.query.sortBy,
          bffApi.ProducerConsumersSortBy,
          "sortBy"
        );
        const result =
          await producerDashboardService.exportProducerDashboardConsumers(
            req.query,
            ctx
          );

        return res
          .status(200)
          .header(
            "Content-Disposition",
            createContentDisposition(result.filename)
          )
          .header("Content-Type", "text/csv; charset=utf-8")
          .send(result.file);
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error exporting producer dashboard consumers, sortBy ${req.query.sortBy}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring/saturation",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerEServiceMonitoringSaturation(
            req.params.eserviceId,
            req.params.descriptorId,
            req.query,
            ctx
          );

        return res
          .status(200)
          .send(bffApi.ProducerEServiceMonitoringSaturation.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving e-service monitoring saturation for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}, q ${req.query.q}, sortBy ${req.query.sortBy}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring/saturation/export",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        validateUuid(req.params.eserviceId, "eserviceId");
        validateUuid(req.params.descriptorId, "descriptorId");
        validateOptionalSort(
          req.query.sortBy,
          bffApi.SaturationSortBy,
          "sortBy"
        );
        const result =
          await producerDashboardService.exportProducerEServiceMonitoringSaturation(
            req.params.eserviceId,
            req.params.descriptorId,
            req.query,
            ctx
          );

        return res
          .status(200)
          .header(
            "Content-Disposition",
            createContentDisposition(result.filename)
          )
          .header("Content-Type", "text/csv; charset=utf-8")
          .send(result.file);
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error exporting e-service monitoring saturation for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}, sortBy ${req.query.sortBy}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );
    "/producers/dashboard/consumers/:consumerId",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerDashboardConsumer(
            req.params.consumerId,
            req.query,
            ctx
          );

        return res
          .status(200)
          .send(bffApi.ProducerDashboardConsumer.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerDashboardConsumerErrorMapper,
          ctx,
          `Error retrieving producer dashboard consumer ${req.params.consumerId} for q ${req.query.q}, sortBy ${req.query.sortBy}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/dashboard/consumers/:consumerId/export",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        validateUuid(req.params.consumerId, "consumerId");
        validateOptionalSort(
          req.query.sortBy,
          bffApi.ConsumerEServicesSortBy,
          "sortBy"
        );
        const result =
          await producerDashboardService.exportProducerDashboardConsumer(
            req.params.consumerId,
            req.query,
            ctx
          );

        return res
          .status(200)
          .header(
            "Content-Disposition",
            createContentDisposition(result.filename)
          )
          .header("Content-Type", "text/csv; charset=utf-8")
          .send(result.file);
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerDashboardConsumerErrorMapper,
          ctx,
          `Error exporting producer dashboard consumer ${req.params.consumerId}, sortBy ${req.query.sortBy}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring/consumers/:consumerId/purposes",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerEServiceMonitoringConsumerPurposes(
            req.params.eserviceId,
            req.params.descriptorId,
            req.params.consumerId,
            req.query,
            ctx
          );

        return res
          .status(200)
          .send(
            bffApi.ProducerEServiceMonitoringConsumerPurposes.parse(result)
          );
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error retrieving purposes of consumer ${req.params.consumerId} for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}, q ${req.query.q}, sortBy ${req.query.sortBy}, states ${req.query.states}, includeArchived ${req.query.includeArchived}, offset ${req.query.offset}, limit ${req.query.limit}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  producerDashboardRouter.get(
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring/consumers/:consumerId/purposes/export",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        validateUuid(req.params.eserviceId, "eserviceId");
        validateUuid(req.params.descriptorId, "descriptorId");
        validateUuid(req.params.consumerId, "consumerId");
        validateOptionalSort(
          req.query.sortBy,
          bffApi.DateNameSortBy,
          "sortBy"
        );
        const result =
          await producerDashboardService.exportProducerEServiceMonitoringConsumerPurposes(
            req.params.eserviceId,
            req.params.descriptorId,
            req.params.consumerId,
            req.query,
            ctx
          );

        return res
          .status(200)
          .header(
            "Content-Disposition",
            createContentDisposition(result.filename)
          )
          .header("Content-Type", "text/csv; charset=utf-8")
          .send(result.file);
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          emptyErrorMapper,
          ctx,
          `Error exporting purposes of consumer ${req.params.consumerId} for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}, sortBy ${req.query.sortBy}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );
    "/producers/eservices/:eserviceId/descriptors/:descriptorId/monitoring",
    async (req, res) => {
      const ctx = fromBffAppContext(req.ctx, req.headers);

      try {
        const result =
          await producerDashboardService.getProducerEServiceMonitoring(
            req.params.eserviceId,
            req.params.descriptorId,
            ctx
          );

        return res
          .status(200)
          .send(bffApi.ProducerEServiceMonitoring.parse(result));
      } catch (error) {
        const errorRes = makeApiProblem(
          error,
          getProducerEServiceMonitoringErrorMapper,
          ctx,
          `Error retrieving e-service monitoring for e-service ${req.params.eserviceId}, descriptor ${req.params.descriptorId}`
        );
        return res.status(errorRes.status).send(errorRes);
      }
    }
  );

  return producerDashboardRouter;
};

export default producerDashboardRouter;
