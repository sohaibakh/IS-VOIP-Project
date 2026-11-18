import crypto from "node:crypto";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { CreateInviteResponseSchema } from "@securecall/shared";
import type { Repository } from "../db/repository.js";

export function invitesRoutes(repo: Repository): FastifyPluginAsync {
  return async (app: FastifyInstance) => {
    app.addHook("preHandler", app.authenticate);

    app.post("/", async (request, reply) => {
      const unusedCount = repo.countUnusedInvitesByUserId(request.user.userId);
      if (unusedCount >= 5) {
        return reply.status(400).send({
          error: "Bad Request",
          message: "Maximum limit of 5 unused invite codes reached"
        });
      }

      const code = `sc_inv_${crypto.randomBytes(12).toString("hex")}`;
      repo.createInviteCode(code, request.user.userId);

      const responsePayload = { code };
      const validated = CreateInviteResponseSchema.parse(responsePayload);
      return reply.status(201).send(validated);
    });
  };
}
