import { embedQuery, streamGroundedAnswer } from "@rag/ai";
import { getConfig } from "@rag/config";
import {
  buildContext,
  denseSearch,
  lexicalSearch,
  reciprocalRankFusion,
} from "@rag/rag";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate, requireWorkspaceMembership } from "../auth";

const chatSchema = z.object({
  workspaceId: z.string().uuid(),
  message: z.string().trim().min(1).max(8_000),
});

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function registerChatRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/chat/stream", { preHandler: authenticate }, async (request, reply) => {
    const input = chatSchema.parse(request.body);
    await requireWorkspaceMembership(request.user.sub, input.workspaceId);
    const config = getConfig();

    const [queryEmbedding, lexical] = await Promise.all([
      embedQuery(input.message),
      lexicalSearch({
        workspaceId: input.workspaceId,
        query: input.message,
        topK: config.LEXICAL_TOP_K,
      }),
    ]);
    const dense = await denseSearch({
      workspaceId: input.workspaceId,
      queryEmbedding,
      topK: config.DENSE_TOP_K,
    });
    const fused = reciprocalRankFusion([dense, lexical], config.RRF_K);
    const context = buildContext(fused, {
      maxChunks: config.FINAL_CONTEXT_K,
      maxTokens: Math.min(12_000, config.CHUNK_SIZE_TOKENS * config.FINAL_CONTEXT_K),
    });

    reply.hijack();
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) reply.raw.setHeader(name, value);
    }
    reply.raw.writeHead(200, {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    });

    let disconnected = false;
    reply.raw.on("close", () => {
      disconnected = true;
    });

    reply.raw.write(sseEvent("citations", context.citations));
    try {
      for await (const text of streamGroundedAnswer({
        question: input.message,
        context: context.text,
      })) {
        if (disconnected) break;
        reply.raw.write(sseEvent("delta", { text }));
      }
      if (!disconnected) reply.raw.write(sseEvent("done", {}));
    } catch {
      if (!disconnected) {
        reply.raw.write(sseEvent("error", {
          code: "CHAT_STREAM_FAILED",
          message: "The answer stream could not be completed",
          requestId: request.id,
        }));
      }
    } finally {
      reply.raw.end();
    }

    return reply;
  });
}
