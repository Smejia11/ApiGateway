import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Request, Response } from "express";
import { loadConfig } from "../src/config";
import { checkRoles } from "../src/middlewares/auth.middleware";
import { rewritePath } from "../src/middlewares/proxy.middleware";
import { clientKey } from "../src/middlewares/rate-limit.middleware";
import { acceptRequestId, requestIdFor } from "../src/middlewares/request-id";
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
    assert.deepEqual(config.body, { maxBytes: 1024 * 1024, contentTypes: ["application/json"] });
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

describe("request id", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  it("accepts UUIDs and trace ids up to 128 characters", () => {
    for (const id of ["trace-123", "0f8fad5b-d9cb-469f-a165-70867728950e", "svc.a:b_c", "x".repeat(128)]) {
      assert.equal(acceptRequestId(id), id);
    }
  });

  it("rejects anything else, so it never reaches the logs or the upstream", () => {
    for (const id of ["", "a b", 'id"<script>', "café", "line\tbreak", "x".repeat(129), ["a"], 42, undefined]) {
      assert.equal(acceptRequestId(id), undefined, JSON.stringify(id));
    }
  });

  it("generates a UUID when the caller's id is rejected", () => {
    assert.equal(requestIdFor("trace-123"), "trace-123");
    assert.match(requestIdFor("a b"), UUID);
    assert.match(requestIdFor(undefined), UUID);
  });
});
