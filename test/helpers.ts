import http from "http";
import { AddressInfo } from "net";
import jwt from "jsonwebtoken";
import { GatewayConfig, loadConfig } from "../src/config";

export const SECRET = "internal-secret";
export const SECRET_EXTERNAL = "external-secret";

export interface UpstreamCall {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Echo server that records what the gateway forwarded. */
export async function startUpstream(delayMs = 0) {
  const calls: UpstreamCall[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      calls.push({ method: req.method, url: req.url, headers: req.headers, body });
      setTimeout(() => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, url: req.url }));
      }, delayMs);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export function testConfig(overrides: Record<string, string> = {}): GatewayConfig {
  return loadConfig({
    NODE_ENV: "prod",
    JWT_SECRET: SECRET,
    JWT_SECRET_SERVICES: SECRET_EXTERNAL,
    CORS_ORIGINS: "https://allowed.example",
    ...overrides,
  });
}

export function token(secret = SECRET, options: jwt.SignOptions = {}) {
  return jwt.sign({ sub: "user-1", role: "agent" }, secret, { expiresIn: "5m", ...options });
}
