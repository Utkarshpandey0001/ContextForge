import { getDatabase } from "@rag/database";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { authenticate } from "../auth";
import { AppError } from "../errors";

const credentialsSchema = z.object({
  email: z.string().email().max(320).transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(128),
});

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie("rag_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/auth/register", async (request, reply) => {
    const sql = getDatabase();
    const input = credentialsSchema.parse(request.body);
    const passwordHash = await Bun.password.hash(input.password, { algorithm: "argon2id" });

    try {
      const result = await sql.begin(async (transaction) => {
        const users = await transaction<UserRow[]>`
          INSERT INTO users (email, password_hash)
          VALUES (${input.email}, ${passwordHash})
          RETURNING id, email, password_hash
        `;
        const user = users[0];
        if (!user) throw new Error("User insert returned no row");

        const workspaces = await transaction<{ id: string; name: string }[]>`
          INSERT INTO workspaces (name, created_by)
          VALUES ('My Workspace', ${user.id})
          RETURNING id, name
        `;
        const workspace = workspaces[0];
        if (!workspace) throw new Error("Workspace insert returned no row");

        await transaction`
          INSERT INTO workspace_members (workspace_id, user_id, role)
          VALUES (${workspace.id}, ${user.id}, 'owner')
        `;
        return { user, workspace };
      });

      const token = await reply.jwtSign(
        { sub: result.user.id, email: result.user.email },
        { expiresIn: "1h" },
      );
      setSessionCookie(reply, token);
      return reply.status(201).send({
        user: { id: result.user.id, email: result.user.email },
        workspace: result.workspace,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError("EMAIL_ALREADY_REGISTERED", "An account already exists for this email", 409);
      }
      throw error;
    }
  });

  app.post("/v1/auth/login", async (request, reply) => {
    const sql = getDatabase();
    const input = credentialsSchema.parse(request.body);
    const users = await sql<UserRow[]>`
      SELECT id, email, password_hash FROM users WHERE email = ${input.email}
    `;
    const user = users[0];
    const validPassword = user
      ? await Bun.password.verify(input.password, user.password_hash)
      : false;

    if (!user || !validPassword) {
      throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect", 401);
    }

    const token = await reply.jwtSign(
      { sub: user.id, email: user.email },
      { expiresIn: "1h" },
    );
    setSessionCookie(reply, token);
    return { user: { id: user.id, email: user.email } };
  });

  app.get("/v1/auth/me", { preHandler: authenticate }, async (request) => ({
    user: { id: request.user.sub, email: request.user.email },
  }));
}
