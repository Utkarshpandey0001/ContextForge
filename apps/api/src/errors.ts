import type { FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function handleError(error: Error, request: FastifyRequest, reply: FastifyReply): void {
  const appError = error instanceof AppError ? error : undefined;
  const validationError = error instanceof ZodError;
  const httpError = error as Error & { statusCode?: number; code?: string };
  const clientStatus = httpError.statusCode && httpError.statusCode >= 400 && httpError.statusCode < 500
    ? httpError.statusCode
    : undefined;

  if (!appError && !validationError && !clientStatus) {
    request.log.error({ err: error }, "Unhandled request error");
  }

  reply.status(appError?.statusCode ?? (validationError ? 400 : clientStatus ?? 500)).send({
    error: {
      code: appError?.code ?? (validationError ? "VALIDATION_ERROR" : clientStatus ? httpError.code ?? "BAD_REQUEST" : "INTERNAL_SERVER_ERROR"),
      message: appError?.message ?? (validationError ? "Request validation failed" : clientStatus ? error.message : "An unexpected error occurred"),
      requestId: request.id,
    },
  });
}
