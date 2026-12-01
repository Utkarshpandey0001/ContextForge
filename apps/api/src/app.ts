import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import Fastify, { type FastifyInstance } from "fastify";
import { handleError } from "./errors";
import { registerAuthRoutes } from "./routes/auth";
import { registerWorkspaceRoutes } from "./routes/workspaces";

export interface AppOptions {
  webUrl: string;
  jwtSecret: string;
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
  await app.register(jwt, { secret: options.jwtSecret });

  app.setErrorHandler(handleError);
  app.get("/health", async () => ({ status: "ok" }));
  await app.register(registerAuthRoutes);
  await app.register(registerWorkspaceRoutes);

  return app;
}
