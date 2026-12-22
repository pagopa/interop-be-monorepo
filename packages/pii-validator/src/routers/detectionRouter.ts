import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter } from "@zodios/express";
import { piiValidatorApi } from "pagopa-interop-api-clients";
import {
  AppContext,
  ExpressContext,
  ZodiosContext,
  authRole,
  fromAppContext,
  logger,
  validateAuthorization,
} from "pagopa-interop-commons";
import {
  ApiError,
  badRequestError,
  CorrelationId,
  InternalError,
  serviceName as modelsServiceName,
} from "pagopa-interop-models";

import {
  DetectionRequest,
  parseDetectionResponse,
} from "../model/contracts.js";
import {
  bardsAiUnavailable,
  detectionFailed,
  makeApiProblem,
} from "../model/errors.js";
import { DetectionService } from "../services/detectionService.js";
import { makePiiSuspects } from "../services/piiSuspects.js";
import { PiiSuspectsStore } from "../services/piiSuspectsStore.js";
import { detectionErrorMapper } from "../utilities/errorMappers.js";

function invalidRequestProblem(
  context: AppContext
): ReturnType<typeof makeApiProblem> {
  return makeApiProblem(
    badRequestError("Invalid detection request"),
    () => 400,
    fromAppContext(context)
  );
}

function logDetectionEvent(correlationId: CorrelationId, code: string): void {
  logger({
    serviceName: modelsServiceName.PII_VALIDATOR,
    correlationId,
  }).warn({ code });
}

const detectionRouter = (
  ctx: ZodiosContext,
  detectionService: DetectionService,
  piiSuspectsStore: PiiSuspectsStore,
  emitEvent: (
    correlationId: CorrelationId,
    code: string
  ) => void = logDetectionEvent
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
  const safeEmitEvent = (correlationId: CorrelationId, code: string): void => {
    try {
      emitEvent(correlationId, code);
    } catch {
      // Diagnostics must not interrupt an already finished HTTP response.
      return;
    }
  };
  const router = ctx.router(piiValidatorApi.detectionApi.api, {
    validationErrorHandler: (_error, req, res, _next) =>
      res.status(400).send(invalidRequestProblem(req.ctx)),
  });

  router.post("/detect", async (req, res) => {
    const appContext = fromAppContext(req.ctx);

    try {
      validateAuthorization(appContext, [authRole.INTERNAL_ROLE]);
    } catch (error) {
      const problem = makeApiProblem(error, detectionErrorMapper, appContext);
      return res.status(problem.status).send(problem);
    }

    const parsedRequest = DetectionRequest.safeParse(req.body);
    if (!parsedRequest.success) {
      return res.status(400).send(invalidRequestProblem(req.ctx));
    }
    const caller = new AbortController();
    res.once("close", () => {
      if (!res.writableFinished) caller.abort();
    });
    let response;
    try {
      response = parseDetectionResponse(
        parsedRequest.data,
        await detectionService.detect(parsedRequest.data, caller.signal)
      );
    } catch (error) {
      if (caller.signal.aborted || res.destroyed) return;
      if (error instanceof ApiError && error.code === "bardsAiUnavailable") {
        safeEmitEvent(appContext.correlationId, "NLP_UNAVAILABLE");
        const problem = makeApiProblem(
          bardsAiUnavailable(),
          detectionErrorMapper,
          appContext
        );
        return res.status(problem.status).send(problem);
      }
      // Only allowlisted codes are diagnostic data; error details and causes may contain input.
      if (
        error instanceof InternalError &&
        (error.code === "piiRecognitionFailed" ||
          error.code === "piiTokenizationFailed" ||
          error.code === "invalidDetectionResponse")
      ) {
        appContext.logger.warn(`PII detection failed: ${error.code}`);
      }
      safeEmitEvent(appContext.correlationId, "DETECTION_FAILED");
      const problem = makeApiProblem(
        detectionFailed(),
        detectionErrorMapper,
        appContext
      );
      return res.status(problem.status).send(problem);
    }

    if (caller.signal.aborted || res.destroyed) return;
    const piiSuspects = makePiiSuspects(
      parsedRequest.data,
      response,
      appContext.correlationId
    );
    if (piiSuspects) {
      res.once("finish", () => {
        if (caller.signal.aborted) return;
        void Promise.resolve()
          .then(() => piiSuspectsStore.save(piiSuspects))
          .catch(() => {
            safeEmitEvent(appContext.correlationId, "STORAGE_FAILED");
          });
      });
    }
    return res.type("application/json").status(200).send(response);
  });

  return router;
};

export default detectionRouter;
