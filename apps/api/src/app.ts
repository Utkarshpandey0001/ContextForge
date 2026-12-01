import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";
import { handleError } from "./errors";
import { registerAuthRoutes } from "./routes/auth";
import { registerChatRoutes } from "./routes/chat";
import { registerDocumentRoutes } from "./routes/documents";
import { registerWorkspaceRoutes } from "./routes/workspaces";

export interface AppOptions {
  webUrl: string;
  jwtSecret: string;
  maxUploadSizeMb: number;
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
  await app.register(multipart, {
    limits: { files: 1, fileSize: options.maxUploadSizeMb * 1024 * 1024 },
  });

  app.setErrorHandler(handleError);
  app.get("/health", async () => ({ status: "ok" }));
  await app.register(registerAuthRoutes);
  await app.register(registerWorkspaceRoutes);
  await app.register(registerDocumentRoutes);
  await app.register(registerChatRoutes);

  return app;
}
