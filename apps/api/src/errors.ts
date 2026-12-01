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

  if (!appError && !validationError) {
    request.log.error({ err: error }, "Unhandled request error");
  }

  reply.status(appError?.statusCode ?? (validationError ? 400 : 500)).send({
    error: {
      code: appError?.code ?? (validationError ? "VALIDATION_ERROR" : "INTERNAL_SERVER_ERROR"),
      message: appError?.message ?? (validationError ? "Request validation failed" : "An unexpected error occurred"),
      requestId: request.id,
    },
  });
}
