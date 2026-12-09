export type Env = Record<string, string | undefined>;

export interface JwtConfig {
  secret: string;
  algorithm: string;
}

export interface GatewayConfig {
  env: string;
  port: number;
  /** Value for Express `trust proxy`: number of proxies in front of the gateway. */
  trustProxy: number;
  corsOrigins: string[];
  upstreams: { core: string };
  /** Milliseconds to wait for an upstream before answering 504. */
  proxyTimeoutMs: number;
  rateLimit: { windowMs: number; max: number };
  /** Request body limits checked before proxying (the body itself is not read). */
  body: { maxBytes: number; contentTypes: string[] };
  tokens: { jwt: JwtConfig; jwtExternal: JwtConfig };
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Environment variable ${name} is missing.`);
  return value;
}

function integer(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0)
    throw new Error(`Environment variable ${name} must be a non-negative integer.`);
  return value;
}

function list(env: Env, name: string, fallback: string[]): string[] {
  const raw = env[name];
  if (!raw) return fallback;
  return raw.split(",").map((item) => item.trim()).filter(Boolean);
}

/** Reads and validates the whole configuration once, at startup: a missing secret fails fast. */
export function loadConfig(env: Env = process.env): GatewayConfig {
  return {
    // Unknown environments are treated as production: stack traces stay hidden.
    env: env.NODE_ENV || "prod",
    port: integer(env, "PORT", 9091),
    trustProxy: integer(env, "TRUST_PROXY", 1),
    corsOrigins: list(env, "CORS_ORIGINS", ["http://localhost:3004"]),
    upstreams: { core: env.UPSTREAM_CORE_URL || "http://localhost:9087" },
    proxyTimeoutMs: integer(env, "PROXY_TIMEOUT_MS", 30_000),
    rateLimit: {
      windowMs: integer(env, "RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
      max: integer(env, "RATE_LIMIT_MAX", 50),
    },
    body: {
      maxBytes: integer(env, "BODY_LIMIT_BYTES", 1024 * 1024),
      contentTypes: list(env, "BODY_CONTENT_TYPES", ["application/json"]),
    },
    tokens: {
      jwt: {
        secret: required(env, "JWT_SECRET"),
        algorithm: env.JWT_ALGORITHM || "HS256",
      },
      jwtExternal: {
        secret: required(env, "JWT_SECRET_SERVICES"),
        algorithm: env.JWT_ALGORITHM_SERVICES || "HS256",
      },
    },
  };
}
