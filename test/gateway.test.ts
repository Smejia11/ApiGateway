import assert from "node:assert/strict";
import http from "node:http";
import { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import request from "supertest";
import { createApp } from "../src/app";
import { SECRET, SECRET_EXTERNAL, startUpstream, testConfig, token } from "./helpers";

const ROUTE = "/external/generateJsonCore";
const TARGET_PATH = "/api/v1/core/generateJsonCore";

describe("gateway", () => {
  let upstream: Awaited<ReturnType<typeof startUpstream>>;
  let app: ReturnType<typeof createApp>;

  before(async () => {
    upstream = await startUpstream();
    app = createApp(testConfig({ UPSTREAM_CORE_URL: upstream.url }));
  });
  after(() => upstream.close());

  it("answers the health check without a token", async () => {
    await request(app).get("/health").expect(200, { status: "ok" });
  });

  describe("authentication", () => {
    it("rejects a request without a token", async () => {
      const res = await request(app).get(ROUTE).expect(401);
      assert.equal(res.body.typeError, "Unauthorized");
      assert.equal(res.body.idRequest, res.headers["x-request-id"]);
      assert.ok(!Number.isNaN(Date.parse(res.body.timestamp)));
      assert.equal(res.body.stack, undefined, "no stack trace in prod");
    });

    it("rejects a token signed with another secret", async () => {
      await request(app).get(ROUTE).auth(token("wrong-secret"), { type: "bearer" }).expect(401);
    });

    it("rejects an expired token", async () => {
      const expired = jwt.sign({ sub: "u", exp: Math.floor(Date.now() / 1000) - 60 }, SECRET);
      await request(app).get(ROUTE).auth(expired, { type: "bearer" }).expect(401);
    });

    it("rejects a token that uses an algorithm other than the configured one", async () => {
      const hs512 = token(SECRET, { algorithm: "HS512" });
      await request(app).get(ROUTE).auth(hs512, { type: "bearer" }).expect(401);
    });

    it("accepts internal and external tokens", async () => {
      await request(app).get(ROUTE).auth(token(SECRET), { type: "bearer" }).expect(200);
      await request(app).get(ROUTE).auth(token(SECRET_EXTERNAL), { type: "bearer" }).expect(200);
    });
  });

  describe("proxy", () => {
    it("forwards to the upstream path and propagates the request id", async () => {
      const res = await request(app)
        .get(ROUTE)
        .set("X-Request-Id", "trace-123")
        .auth(token(), { type: "bearer" })
        .expect(200);
      const call = upstream.calls.at(-1)!;
      assert.equal(call.url, TARGET_PATH);
      assert.equal(call.headers["x-request-id"], "trace-123");
      assert.equal(res.headers["x-request-id"], "trace-123");
    });

    it("replaces a malformed request id instead of forwarding or logging it", async () => {
      const res = await request(app)
        .get(ROUTE)
        .set("X-Request-Id", 'evil id"<script>')
        .auth(token(), { type: "bearer" })
        .expect(200);
      const id = res.headers["x-request-id"];
      assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      assert.equal(upstream.calls.at(-1)!.headers["x-request-id"], id);
    });

    it("keeps sub-paths and query strings", async () => {
      await request(app).get(`${ROUTE}/42?lang=es`).auth(token(), { type: "bearer" }).expect(200);
      assert.equal(upstream.calls.at(-1)!.url, `${TARGET_PATH}/42?lang=es`);
      await request(app).get(`${ROUTE}?lang=es`).auth(token(), { type: "bearer" }).expect(200);
      assert.equal(upstream.calls.at(-1)!.url, `${TARGET_PATH}?lang=es`);
    });

    it("forwards a JSON body intact", async () => {
      const payload = { policy: "P-1", insured: "José Pérez" };
      await request(app).post(ROUTE).auth(token(), { type: "bearer" }).send(payload).expect(200);
      const call = upstream.calls.at(-1)!;
      assert.equal(call.method, "POST");
      assert.deepEqual(JSON.parse(call.body), payload);
    });

    it("accepts a JSON body with a charset", async () => {
      await request(app)
        .post(ROUTE)
        .auth(token(), { type: "bearer" })
        .set("Content-Type", "application/json; charset=utf-8")
        .send(JSON.stringify({ a: 1 }))
        .expect(200);
    });

    it("answers 404 for routes it does not publish", async () => {
      const res = await request(app).get("/internal/admin").expect(404);
      assert.equal(res.body.message, "Route not found");
    });
  });

  describe("upstream failures", () => {
    it("answers 502 at once when the upstream is down", async () => {
      const down = await startUpstream();
      await down.close();
      const gateway = createApp(testConfig({ UPSTREAM_CORE_URL: down.url }));
      const res = await request(gateway).get(ROUTE).auth(token(), { type: "bearer" }).timeout(5000).expect(502);
      assert.equal(res.body.typeError, "Bad Gateway");
    });

    it("answers 504 when the upstream exceeds the timeout", async () => {
      const slow = await startUpstream(1000);
      const gateway = createApp(testConfig({ UPSTREAM_CORE_URL: slow.url, PROXY_TIMEOUT_MS: "100" }));
      const res = await request(gateway).get(ROUTE).auth(token(), { type: "bearer" }).timeout(5000).expect(504);
      assert.equal(res.body.typeError, "Gateway Time-out");
      await slow.close();
    });
  });

  describe("security", () => {
    it("sends security headers and hides the framework", async () => {
      const res = await request(app).get("/health");
      assert.equal(res.headers["x-powered-by"], undefined);
      assert.equal(res.headers["x-frame-options"], "DENY");
      assert.match(res.headers["content-security-policy"], /script-src 'self'/);
      assert.match(res.headers["permissions-policy"], /camera=\(\)/);
      assert.ok(res.headers["strict-transport-security"]);
    });

    it("allows configured origins and rejects the rest with 403", async () => {
      const ok = await request(app).get("/health").set("Origin", "https://allowed.example").expect(200);
      assert.equal(ok.headers["access-control-allow-origin"], "https://allowed.example");
      await request(app).get("/health").set("Origin", "https://evil.example").expect(403);
    });

    it("limits requests per client with 429", async () => {
      const limited = createApp(testConfig({ UPSTREAM_CORE_URL: upstream.url, RATE_LIMIT_MAX: "2" }));
      const auth = { type: "bearer" } as const;
      await request(limited).get(ROUTE).auth(token(), auth).expect(200);
      await request(limited).get(ROUTE).auth(token(), auth).expect(200);
      const res = await request(limited).get(ROUTE).auth(token(), auth).expect(429);
      assert.ok(res.headers["ratelimit-reset"]);
    });
  });

  describe("request body limits", () => {
    let small: ReturnType<typeof createApp>;
    before(() => {
      small = createApp(testConfig({ UPSTREAM_CORE_URL: upstream.url, BODY_LIMIT_BYTES: "100" }));
    });

    it("rejects a body over the limit with 413 without reaching the upstream", async () => {
      const before = upstream.calls.length;
      const res = await request(small)
        .post(ROUTE)
        .auth(token(), { type: "bearer" })
        .send({ text: "x".repeat(200) })
        .expect(413);
      assert.equal(res.body.typeError, "Request Entity Too Large");
      assert.equal(res.headers.connection, "close");
      assert.equal(upstream.calls.length, before);
    });

    it("rejects a body that is not JSON with 415 without reaching the upstream", async () => {
      const before = upstream.calls.length;
      await request(small)
        .post(ROUTE)
        .auth(token(), { type: "bearer" })
        .set("Content-Type", "text/plain")
        .send("hello")
        .expect(415);
      await request(small)
        .post(ROUTE)
        .auth(token(), { type: "bearer" })
        .set("Content-Type", "application/x-www-form-urlencoded")
        .send("a=1")
        .expect(415);
      assert.equal(upstream.calls.length, before);
    });

    it("rejects a chunked body without Content-Length with 411", async () => {
      const server = small.listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const status = await new Promise<number>((resolve, reject) => {
          const req = http.request(
            {
              host: "127.0.0.1",
              port,
              path: ROUTE,
              method: "POST",
              headers: {
                authorization: `Bearer ${token()}`,
                "content-type": "application/json",
                "transfer-encoding": "chunked",
              },
            },
            (res) => {
              res.resume();
              resolve(res.statusCode ?? 0);
            },
          );
          req.on("error", reject);
          req.write('{"a":');
          req.end("1}");
        });
        assert.equal(status, 411);
      } finally {
        server.closeAllConnections();
        server.close();
      }
    });

    it("does not affect requests without a body", async () => {
      await request(small).get(ROUTE).auth(token(), { type: "bearer" }).expect(200);
      await request(small).post(ROUTE).auth(token(), { type: "bearer" }).set("Content-Length", "0").expect(200);
    });
  });
});
