import { ZodiosEndpointDefinitions } from "@zodios/core";
import { ZodiosRouter, zodiosRouter } from "@zodios/express";
import { constants } from "http2";
import { CorrelationId, generateId, Problem } from "pagopa-interop-models";
import { z } from "zod";

import { ExpressContext } from "../context/context.js";

type RequiresHealthStatus = [
  {
    method: "get";
    path: "/status";
    response: z.ZodType<Problem>;
  },
];

export const healthRouter = (
  api: ZodiosEndpointDefinitions & RequiresHealthStatus
): ZodiosRouter<ZodiosEndpointDefinitions, ExpressContext> => {
  const healthRouter = zodiosRouter(api);
  healthRouter.get("/status", async (_req, res) => {
    const healthProblem: Problem = {
      type: "about:blank",
      correlationId: generateId<CorrelationId>(),
      status: constants.HTTP_STATUS_OK,
      title: "Service status OK",
    };

    res.type("application/problem+json").status(200).send(healthProblem);
  });

  return healthRouter;
};
