import crypto from "node:crypto";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import {
  DeviceIdParamsSchema,
  RegisterDeviceRequestSchema,
  RegisterDeviceResponseSchema
} from "@securecall/shared";
import type { Repository } from "../db/repository.js";
import type { Config } from "../config.js";

export function devicesRoutes(repo: Repository, config: Config): FastifyPluginAsync {
  return async (app: FastifyInstance) => {
    app.addHook("preHandler", app.authenticate);

    // Same limits as /api/auth/*: stops one client flooding the devices table
    const rateLimitConfig = {
      rateLimit: {
        max: config.RATE_LIMIT_MAX_AUTH,
        timeWindow: config.RATE_LIMIT_WINDOW_AUTH
      }
    };

    app.post("/", { config: rateLimitConfig }, async (request, reply) => {
      const parsedBody = RegisterDeviceRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        const message = parsedBody.error.issues.map((i) => i.message).join(", ");
        return reply.status(400).send({
          error: "Bad Request",
          message
        });
      }

      const device = repo.registerDevice({
        id: crypto.randomUUID(),
        userId: request.user.userId,
        platform: parsedBody.data.platform,
        token: parsedBody.data.token
      });

      const validated = RegisterDeviceResponseSchema.parse({ id: device.id });
      return reply.status(201).send(validated);
    });

    app.delete("/:id", async (request, reply) => {
      const parsedParams = DeviceIdParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        const message = parsedParams.error.issues.map((i) => i.message).join(", ");
        return reply.status(400).send({
          error: "Bad Request",
          message
        });
      }

      // Same 404 whether the device doesn't exist or belongs to someone else,
      // so users can't probe for other users' device ids.
      const deleted = repo.deleteDeviceForUser(parsedParams.data.id, request.user.userId);
      if (!deleted) {
        return reply.status(404).send({
          error: "Not Found",
          message: "Device not found"
        });
      }

      return reply.status(204).send();
    });
  };
}
