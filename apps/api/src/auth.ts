import { getDatabase } from "@rag/database";
import type { FastifyRequest } from "fastify";
import { AppError } from "./errors";

export async function authenticate(request: FastifyRequest): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    throw new AppError("UNAUTHORIZED", "Authentication is required", 401);
  }
}

export async function requireWorkspaceMembership(
  userId: string,
  workspaceId: string,
): Promise<void> {
  const sql = getDatabase();
  const rows = await sql<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM workspace_members
      WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
    ) AS exists
  `;

  if (!rows[0]?.exists) {
    throw new AppError("WORKSPACE_NOT_FOUND", "Workspace not found", 404);
  }
}
