import { getDatabase } from "@rag/database";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate } from "../auth";

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

export async function registerWorkspaceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/workspaces", { preHandler: authenticate }, async (request) => {
    const sql = getDatabase();
    const workspaces = await sql<{ id: string; name: string; role: string }[]>`
      SELECT w.id, w.name, wm.role
      FROM workspaces w
      JOIN workspace_members wm ON wm.workspace_id = w.id
      WHERE wm.user_id = ${request.user.sub}
      ORDER BY w.created_at
    `;
    return { workspaces };
  });

  app.post("/v1/workspaces", { preHandler: authenticate }, async (request, reply) => {
    const sql = getDatabase();
    const input = createWorkspaceSchema.parse(request.body);
    const workspace = await sql.begin(async (transaction) => {
      const rows = await transaction<{ id: string; name: string }[]>`
        INSERT INTO workspaces (name, created_by)
        VALUES (${input.name}, ${request.user.sub})
        RETURNING id, name
      `;
      const created = rows[0];
      if (!created) throw new Error("Workspace insert returned no row");
      await transaction`
        INSERT INTO workspace_members (workspace_id, user_id, role)
        VALUES (${created.id}, ${request.user.sub}, 'owner')
      `;
      return created;
    });
    return reply.status(201).send({ workspace });
  });
}
