import boom from "@hapi/boom";
import { Request, Response } from "express";
import { ServerResponse } from "http";
import { createProxyMiddleware } from "http-proxy-middleware";
import { IService } from "../auth/interfaces/services.interface";
import logger from "../logger";
import { sendError } from "./error-handler.middleware";

/**
 * Express strips the mount path, so the proxy sees "/" or "/extra?query".
 * Both are appended to the target's path.
 */
export function rewritePath(targetPath: string, path: string): string {
  const base = targetPath.replace(/\/+$/, "");
  if (path === "/" || path === "") return base;
  if (path.startsWith("/?")) return base + path.slice(1);
  return base + path;
}

export function createServiceProxy(service: IService, timeoutMs: number) {
  const target = new URL(service.target);

  return createProxyMiddleware<Request, Response>({
    target: target.origin,
    changeOrigin: true,
    proxyTimeout: timeoutMs,
    pathRewrite: (path) => rewritePath(target.pathname, path),
    on: {
      proxyReq(proxyReq, req) {
        if (req.id) proxyReq.setHeader("X-Request-Id", String(req.id));
      },
      error(err, req, res) {
        const code = (err as NodeJS.ErrnoException).code;
        logger.error({ err, route: service.route, requestId: req.id }, "upstream request failed");
        if (!(res instanceof ServerResponse)) return res.destroy();
        const error =
          code === "ECONNRESET" || code === "ETIMEDOUT"
            ? boom.gatewayTimeout("Upstream did not respond in time")
            : boom.badGateway("Upstream unavailable");
        sendError(req as Request, res as Response, error);
      },
    },
  });
}
