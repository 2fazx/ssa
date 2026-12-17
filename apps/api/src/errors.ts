import type { FastifyError, FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { isProduction } from "./env";

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = "request_error", details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const fail = {
  badRequest: (message: string, code = "bad_request", details?: unknown) => new HttpError(400, message, code, details),
  unauthorized: (message = "Sign in to continue", code = "unauthorized") => new HttpError(401, message, code),
  forbidden: (message = "You do not have access to this resource", code = "forbidden") => new HttpError(403, message, code),
  notFound: (message = "Not found", code = "not_found") => new HttpError(404, message, code),
  conflict: (message: string, code = "conflict", details?: unknown) => new HttpError(409, message, code, details),
  tooMany: (message = "Too many requests", code = "rate_limited") => new HttpError(429, message, code),
  unavailable: (message: string, code = "unavailable") => new HttpError(503, message, code)
};

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | HttpError | ZodError, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "validation_error",
          message: "Some fields need attention",
          details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
        }
      });
    }
    if (error instanceof HttpError) {
      return reply.status(error.status).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {})
        }
      });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return reply.status(409).send({ error: { code: "conflict", message: "That value is already taken" } });
      }
      if (error.code === "P2025") {
        return reply.status(404).send({ error: { code: "not_found", message: "Resource not found" } });
      }
      if (error.code === "P2003") {
        return reply.status(409).send({ error: { code: "conflict", message: "Related resource is still in use" } });
      }
    }
    const fastifyError = error as FastifyError;
    const status = typeof fastifyError.statusCode === "number" ? fastifyError.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, "request failed");
      return reply.status(500).send({
        error: {
          code: "internal_error",
          message: isProduction ? "Something went wrong on our side" : error.message
        }
      });
    }
    if (status === 413) {
      return reply.status(413).send({ error: { code: "payload_too_large", message: "Request body is too large" } });
    }
    if (status === 429) {
      return reply.status(429).send({ error: { code: "rate_limited", message: "Too many requests. Try again shortly." } });
    }
    // Never reflect raw parser/validation internals (or user-supplied URL text)
    // back to the client in production.
    return reply.status(status >= 400 && status < 500 ? status : 400).send({
      error: {
        code: "request_error",
        message: isProduction ? "The request could not be processed" : error.message
      }
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ error: { code: "not_found", message: "Not found" } });
  });
}
