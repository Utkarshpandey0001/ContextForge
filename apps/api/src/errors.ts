import type { FastifyReply, FastifyRequest } from "fastify";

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

  if (!appError) {
    request.log.error({ err: error }, "Unhandled request error");
  }

  reply.status(appError?.statusCode ?? 500).send({
    error: {
      code: appError?.code ?? "INTERNAL_SERVER_ERROR",
      message: appError?.message ?? "An unexpected error occurred",
      requestId: request.id,
    },
  });
}
