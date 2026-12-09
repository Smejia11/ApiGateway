import boom from "@hapi/boom";
import { NextFunction, Request, Response } from "express";

export interface BodyGuardOptions {
  /** Largest request body accepted, in bytes. */
  maxBytes: number;
  /** Media types accepted for a request body, e.g. ["application/json"]. */
  contentTypes: string[];
}

/**
 * Checks a request body without reading it, so it is still streamed untouched
 * to the upstream:
 * - a body must declare its size (Content-Length); a chunked body without it
 *   gets 411, because its size cannot be known before it is forwarded;
 * - a declared size over `maxBytes` gets 413 and the connection is closed, so
 *   the rest of the body is not read;
 * - a body whose Content-Type is not in `contentTypes` gets 415.
 * Requests without a body (GET, or Content-Length: 0) are not affected.
 */
export function createBodyGuard({ maxBytes, contentTypes }: BodyGuardOptions) {
  return (req: Request, res: Response, next: NextFunction) => {
    const declared = req.headers["content-length"];
    const chunked = req.headers["transfer-encoding"] !== undefined;
    if (declared === undefined && !chunked) return next();
    if (declared === undefined) return next(boom.lengthRequired("Content-Length is required"));

    // Node already rejects a malformed Content-Length; this only reads it.
    const size = Number(declared);
    if (size === 0) return next();
    if (size > maxBytes) {
      res.setHeader("Connection", "close");
      return next(boom.entityTooLarge(`Request body must be at most ${maxBytes} bytes`));
    }
    if (!req.is(contentTypes)) {
      return next(boom.unsupportedMediaType(`Content-Type must be one of: ${contentTypes.join(", ")}`));
    }
    next();
  };
}
