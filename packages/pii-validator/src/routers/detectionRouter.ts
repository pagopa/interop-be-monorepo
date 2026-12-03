import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter } from "@zodios/express";
import { piiValidatorApi } from "pagopa-interop-api-clients";
import {
  AppContext,
  ExpressContext,
  ZodiosContext,
  authRole,
  fromAppContext,
  validateAuthorization,
} from "pagopa-interop-commons";
import { badRequestError, InternalError } from "pagopa-interop-models";

import {
  DetectionRequest,
  parseDetectionResponse,
} from "../model/contracts.js";
import { detectionFailed, makeApiProblem } from "../model/errors.js";
import { DetectionService } from "../services/detectionService.js";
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

const detectionRouter = (
  ctx: ZodiosContext,
  detectionService: DetectionService
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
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
    try {
      const response = parseDetectionResponse(
        parsedRequest.data,
        await detectionService.detect(parsedRequest.data)
      );
      return res.type("application/json").status(200).send(response);
    } catch (error) {
      // Only allowlisted codes are diagnostic data; error details and causes may contain input.
      if (
        error instanceof InternalError &&
        (error.code === "piiRecognitionFailed" ||
          error.code === "piiTokenizationFailed" ||
          error.code === "invalidDetectionResponse")
      ) {
        appContext.logger.warn(`PII detection failed: ${error.code}`);
      }
      const problem = makeApiProblem(
        detectionFailed(),
        detectionErrorMapper,
        appContext
      );
      return res.status(problem.status).send(problem);
    }
  });

  return router;
};

export default detectionRouter;
