import rateLimit from "express-rate-limit";
import { GatewayConfig } from "../config";

/**
 * Behind some load balancers req.ip arrives as "ip:port"; the port is removed so
 * every connection from one client shares the same counter.
 */
export function clientKey(ip: string | undefined): string {
  if (!ip) return "unknown";
  const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
  return ipv4WithPort ? ipv4WithPort[1] : ip;
}

export const createRateLimiter = ({ rateLimit: { windowMs, max } }: GatewayConfig) =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => clientKey(req.ip),
  });
