import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import { handleError } from "./errors";

export interface AppOptions {
  webUrl: string;
  logger?: boolean;
}

export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    requestIdHeader: "x-request-id",
  });

  await app.register(cors, {
    origin: options.webUrl,
    credentials: true,
  });

  app.setErrorHandler(handleError);
  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
