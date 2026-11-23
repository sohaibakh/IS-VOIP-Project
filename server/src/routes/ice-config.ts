import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { IceConfigResponseSchema, type IceServer } from "@securecall/shared";
import type { Config } from "../config.js";

/**
 * Builds the STUN/TURN list from config. TURN is only included when it is
 * fully configured (URLs + username + credential).
 */
export function buildIceServers(config: Config): IceServer[] {
  const iceServers: IceServer[] = [];

  if (config.STUN_URLS.length > 0) {
    iceServers.push({ urls: config.STUN_URLS });
  }

  if (config.TURN_URLS.length > 0 && config.TURN_USERNAME && config.TURN_CREDENTIAL) {
    iceServers.push({
      urls: config.TURN_URLS,
      username: config.TURN_USERNAME,
      credential: config.TURN_CREDENTIAL
    });
  }

  return iceServers;
}

export function iceConfigRoutes(config: Config): FastifyPluginAsync {
  return async (app: FastifyInstance) => {
    // TURN credentials are only for logged-in users
    app.addHook("preHandler", app.authenticate);

    app.get("/", async (_request, reply) => {
      const validated = IceConfigResponseSchema.parse({ iceServers: buildIceServers(config) });
      return reply.status(200).send(validated);
    });
  };
}
