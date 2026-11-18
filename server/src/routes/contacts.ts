import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import {
  AddContactRequestSchema,
  AddContactResponseSchema,
  ContactsListResponseSchema
} from "@securecall/shared";
import type { Repository } from "../db/repository.js";

export function contactsRoutes(repo: Repository): FastifyPluginAsync {
  return async (app: FastifyInstance) => {
    app.addHook("preHandler", app.authenticate);

    app.get("/", async (request, reply) => {
      const contacts = repo.getContacts(request.user.userId);
      const validated = ContactsListResponseSchema.parse({ contacts });
      return reply.status(200).send(validated);
    });

    app.post("/", async (request, reply) => {
      const parsedBody = AddContactRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        const message = parsedBody.error.issues.map((i) => i.message).join(", ");
        return reply.status(400).send({
          error: "Bad Request",
          message
        });
      }

      const { username } = parsedBody.data;
      const targetUser = repo.findUserByUsername(username);

      if (!targetUser) {
        return reply.status(404).send({
          error: "Not Found",
          message: "User not found"
        });
      }

      if (targetUser.id === request.user.userId) {
        return reply.status(400).send({
          error: "Bad Request",
          message: "Cannot add yourself as a contact"
        });
      }

      repo.addContact(request.user.userId, targetUser.id);

      const responsePayload = {
        userId: targetUser.id,
        username: targetUser.username
      };

      const validated = AddContactResponseSchema.parse(responsePayload);
      return reply.status(200).send(validated);
    });
  };
}
