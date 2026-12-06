import { createApp } from "./app";
import { loadConfig } from "./config";
import logger from "./logger";

const config = loadConfig();
const server = createApp(config).listen(config.port, () => {
  logger.info(`api gateway (${config.env}) listening on port ${config.port}`);
});

/** Stops accepting connections, lets in-flight requests finish, then exits. */
function shutdown(code: number) {
  server.close(() => process.exit(code));
  setTimeout(() => process.exit(code), 10_000).unref();
}

process.on("SIGTERM", () => {
  logger.info("SIGTERM received, shutting down");
  shutdown(0);
});
process.on("SIGINT", () => shutdown(0));
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "uncaught exception, shutting down");
  shutdown(1);
});
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled rejection, shutting down");
  shutdown(1);
});
