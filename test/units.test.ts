import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Request, Response } from "express";
import { loadConfig } from "../src/config";
import { checkRoles } from "../src/middlewares/auth.middleware";
import { rewritePath } from "../src/middlewares/proxy.middleware";
import { clientKey } from "../src/middlewares/rate-limit.middleware";
import { TargetRouter } from "../src/auth/services";

describe("loadConfig", () => {
  const secrets = { JWT_SECRET: "a", JWT_SECRET_SERVICES: "b" };

  it("fails fast when a secret is missing", () => {
    assert.throws(() => loadConfig({ JWT_SECRET: "a" }), /JWT_SECRET_SERVICES/);
  });

  it("applies safe defaults", () => {
    const config = loadConfig(secrets);
    assert.equal(config.env, "prod");
    assert.equal(config.port, 9091);
    assert.equal(config.tokens.jwt.algorithm, "HS256");
  });

  it("parses lists and rejects invalid numbers", () => {
    assert.deepEqual(loadConfig({ ...secrets, CORS_ORIGINS: "https://a, https://b" }).corsOrigins, [
      "https://a",
      "https://b",
    ]);
    assert.throws(() => loadConfig({ ...secrets, PORT: "abc" }), /PORT/);
  });
});

describe("rewritePath", () => {
  it("maps the mount root, sub-paths and query strings", () => {
    assert.equal(rewritePath("/api/v1/x", "/"), "/api/v1/x");
    assert.equal(rewritePath("/api/v1/x", "/?a=1"), "/api/v1/x?a=1");
    assert.equal(rewritePath("/api/v1/x/", "/1"), "/api/v1/x/1");
  });
});

describe("clientKey", () => {
  it("removes the port from IPv4 addresses only", () => {
    assert.equal(clientKey("10.0.0.1:52344"), "10.0.0.1");
    assert.equal(clientKey("10.0.0.1"), "10.0.0.1");
    assert.equal(clientKey("2001:db8::1"), "2001:db8::1");
    assert.equal(clientKey(undefined), "unknown");
  });
});

describe("TargetRouter", () => {
  it("joins the URL parts and rejects invalid URLs", () => {
    assert.equal(new TargetRouter("http://core:9087/", "api", "v1", "a").targetRouter, "http://core:9087/api/v1/a");
    assert.throws(() => new TargetRouter("not a url", "api", "v1", "a"), /Invalid target router/);
  });
});

describe("checkRoles", () => {
  const run = (user: unknown, headers: Record<string, string> = {}) => {
    let result: unknown = "not called";
    checkRoles(["admin"])({ user, headers } as unknown as Request, {} as Response, (err?: unknown) => {
      result = err;
    });
    return result as { output?: { statusCode: number } } | undefined;
  };

  it("lets an allowed role through", () => {
    assert.equal(run({ role: "admin" }), undefined);
  });

  it("answers 403 to other roles and ignores a forged header", () => {
    assert.equal(run({ role: "agent" })?.output?.statusCode, 403);
    assert.equal(run(undefined, { user: "admin" })?.output?.statusCode, 403);
  });
});
