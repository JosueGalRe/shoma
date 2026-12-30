import { Context, Effect, Layer } from "effect";
import pino from "pino";

import { env } from "../config/env-config";

type LogLevel = "info" | "warn" | "error" | "debug";

type LogContext = Record<string, unknown>;

export interface LoggerServiceShape {
  readonly info: (event: string, context?: Record<string, unknown>) => Effect.Effect<void>;
  readonly warn: (event: string, context?: Record<string, unknown>) => Effect.Effect<void>;
  readonly error: (event: string, context?: Record<string, unknown>) => Effect.Effect<void>;
  readonly debug: (event: string, context?: Record<string, unknown>) => Effect.Effect<void>;
  readonly child: (bindings: LogContext) => LoggerServiceShape;
}

export class LoggerService extends Context.Service<LoggerService, LoggerServiceShape>()(
  "relay/Log",
) {}

// Keep makeShape independent of Pino's generics, including child loggers.
interface PinoLike {
  debug(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  child(bindings: Record<string, unknown>): PinoLike;
}

// Railway filters top-level JSON fields and requires a message and string level.
const isProduction = Bun.env.RAILWAY_ENVIRONMENT !== undefined || Bun.env.NODE_ENV === "production";

const deploymentContext: Record<string, string> = {
  ...(Bun.env.RAILWAY_ENVIRONMENT === undefined ? {} : { env: Bun.env.RAILWAY_ENVIRONMENT }),
  ...(Bun.env.RAILWAY_GIT_COMMIT_SHA === undefined
    ? {}
    : { commit: Bun.env.RAILWAY_GIT_COMMIT_SHA.slice(0, 7) }),
  ...(Bun.env.RAILWAY_REPLICA_ID === undefined ? {} : { replica: Bun.env.RAILWAY_REPLICA_ID }),
};

const pinoLogger = pino({
  base: { scope: "relay", service: "leyline", ...deploymentContext },
  enabled: !env.LOG_SILENT_IN_TESTS,
  formatters: {
    level: (label) => ({ level: label }),
  },
  level: env.LOG_LEVEL,
  messageKey: "message",
  redact: ["req.headers.authorization"],
  ...(env.LOG_SILENT_IN_TESTS || isProduction
    ? {}
    : {
        transport: {
          options: {
            colorize: true,
            ignore: "hostname,pid",
            translateTime: "HH:MM:ss.l",
          },
          target: "pino-pretty",
        },
      }),
});

function makeShape(instance: PinoLike): LoggerServiceShape {
  const emit = Effect.fn("Logger.emit")(
    (level: LogLevel, event: string, context: LogContext = {}) =>
      Effect.sync(() => {
        instance[level]({ event, ...context }, event);
      }),
  );

  return {
    child: (bindings) => makeShape(instance.child(bindings)),
    debug: (event, context) => emit("debug", event, context),
    error: (event, context) => emit("error", event, context),
    info: (event, context) => emit("info", event, context),
    warn: (event, context) => emit("warn", event, context),
  };
}

const rootLogger = makeShape(pinoLogger);

export const LoggerLive = Layer.succeed(LoggerService, rootLogger);

/**
 * @deprecated Legacy sync compatibility facade.
 * Prefer `LoggerService` and `LoggerLive` with Effect-based logging.
 */
export const logger = {
  debug(event: string, context?: LogContext) {
    return Effect.runSync(rootLogger.debug(event, context));
  },
  error(event: string, context?: LogContext) {
    return Effect.runSync(rootLogger.error(event, context));
  },
  info(event: string, context?: LogContext) {
    return Effect.runSync(rootLogger.info(event, context));
  },
  warn(event: string, context?: LogContext) {
    return Effect.runSync(rootLogger.warn(event, context));
  },
};
