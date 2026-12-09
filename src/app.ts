import boom from "@hapi/boom";
import compression from "compression";
import cors, { CorsOptions } from "cors";
import express from "express";
import helmet from "helmet";
import responseTime from "response-time";
import { createPassport } from "./auth";
import { externalServices } from "./auth/services/externalApi";
import { GatewayConfig } from "./config";
import { AuthMiddleware, helmetOptions, loggerMiddleware, validatePermissionPolicy } from "./middlewares";
import { createBodyGuard } from "./middlewares/body-guard.middleware";
import { createErrorHandler } from "./middlewares/error-handler.middleware";
import { createServiceProxy } from "./middlewares/proxy.middleware";
import { createRateLimiter } from "./middlewares/rate-limit.middleware";

function corsOptions(allowed: string[]): CorsOptions {
  return {
    origin(origin, callback) {
      // Requests without Origin (server to server, curl) are not CORS requests.
      if (!origin || allowed.includes(origin)) callback(null, true);
      else callback(boom.forbidden("Origin not allowed"));
    },
  };
}

/**
 * Builds the gateway without listening, so tests drive it in-process.
 * Request bodies are not parsed: they are streamed untouched to the upstream.
 */
export function createApp(config: GatewayConfig): express.Application {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  app.use(
    loggerMiddleware(),
    responseTime(),
    helmet(helmetOptions),
    validatePermissionPolicy,
    cors(corsOptions(config.corsOrigins)),
    compression({
      threshold: 100 * 1000,
      filter: (req, res) => !req.headers["x-no-compression"] && compression.filter(req, res),
    }),
  );

  // Liveness probe for the orchestrator; it does not call the upstreams.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const passport = createPassport(config);
  const rateLimiter = createRateLimiter(config);
  const bodyGuard = createBodyGuard(config.body);

  for (const service of externalServices(config)) {
    const auth = new AuthMiddleware(service.strategies, passport);
    app.use(
      service.route,
      ...(service.rateLimited ? [rateLimiter] : []),
      auth.authenticate,
      bodyGuard,
      createServiceProxy(service, config.proxyTimeoutMs),
    );
  }

  app.use((_req, _res, next) => next(boom.notFound("Route not found")));
  app.use(createErrorHandler(config));
  return app;
}
