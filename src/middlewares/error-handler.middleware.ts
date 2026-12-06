import boom, { Boom } from "@hapi/boom";
import { NextFunction, Request, Response } from "express";
import { GatewayConfig } from "../config";
import logger from "../logger";

export interface JsonError {
  message: string;
  typeError: string;
  statusCode: number;
  idRequest: string | null;
  timestamp: string;
  stack?: string;
}

const ENVS_WITH_STACK = ["dev", "uat"];

export function sendError(req: Request, res: Response, error: Boom, stack?: string): void {
  if (res.headersSent) return void res.end();
  const { statusCode, payload } = error.output;
  const body: JsonError = {
    message: payload.message,
    typeError: payload.error,
    statusCode,
    idRequest: req.id ? String(req.id) : null,
    timestamp: new Date().toISOString(),
    ...(stack ? { stack } : {}),
  };
  res.status(statusCode).json(body);
}

/**
 * Last middleware. Boom errors keep their status; anything else is a 500 whose
 * message is hidden outside dev/uat.
 */
export function createErrorHandler({ env }: GatewayConfig) {
  const showStack = ENVS_WITH_STACK.includes(env);

  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const error = boom.isBoom(err)
      ? err
      : boom.boomify(err instanceof Error ? err : new Error(String(err)), {
          statusCode: 500,
          override: false,
        });
    const level = error.output.statusCode >= 500 ? "error" : "warn";
    logger[level]({ err: error, requestId: req.id }, "request failed");
    if (error.output.statusCode >= 500 && !showStack) error.output.payload.message = "Internal Server Error";
    sendError(req, res, error, showStack ? error.stack : undefined);
  };
}
