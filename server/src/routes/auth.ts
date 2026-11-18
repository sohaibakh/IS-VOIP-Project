import crypto from "node:crypto";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import {
  RegisterRequestSchema,
  LoginRequestSchema,
  AuthResponseSchema
} from "@securecall/shared";
import type { Repository } from "../db/repository.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import type { Config } from "../config.js";

export function authRoutes(repo: Repository, config: Config): FastifyPluginAsync {
  return async (app: FastifyInstance) => {
    const rateLimitConfig = {
      rateLimit: {
        max: config.RATE_LIMIT_MAX_AUTH,
        timeWindow: config.RATE_LIMIT_WINDOW_AUTH
      }
    };

    app.post("/register", { config: rateLimitConfig }, async (request, reply) => {
      const parsedBody = RegisterRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        const message = parsedBody.error.issues.map((i) => i.message).join(", ");
        return reply.status(400).send({
          error: "Bad Request",
          message
        });
      }

      const { username, password, inviteCode } = parsedBody.data;

      // Check invite code
      const invite = repo.findInviteCode(inviteCode);
      if (!invite || invite.used_by !== null) {
        return reply.status(400).send({
          error: "Bad Request",
          message: "Invalid or already used invite code"
        });
      }

      // Check if username taken
      const existing = repo.findUserByUsername(username);
      if (existing) {
        return reply.status(400).send({
          error: "Bad Request",
          message: "Username is already taken"
        });
      }

      const passwordHash = await hashPassword(password);
      const userId = crypto.randomUUID();

      try {
        const user = repo.registerUserWithInvite({
          userId,
          username,
          passwordHash,
          inviteCode
        });

        const token = app.jwt.sign({
          userId: user.id,
          username: user.username
        });

        const responsePayload = {
          token,
          user: {
            userId: user.id,
            username: user.username
          }
        };

        const validatedResponse = AuthResponseSchema.parse(responsePayload);
        return reply.status(201).send(validatedResponse);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Registration failed";
        if (message === "INVITE_ALREADY_USED" || message === "INVITE_NOT_FOUND") {
          return reply.status(400).send({
            error: "Bad Request",
            message: "Invalid or already used invite code"
          });
        }
        if (message === "USERNAME_TAKEN") {
          return reply.status(400).send({
            error: "Bad Request",
            message: "Username is already taken"
          });
        }
        return reply.status(500).send({
          error: "Internal Server Error",
          message: "Could not register user"
        });
      }
    });

    app.post("/login", { config: rateLimitConfig }, async (request, reply) => {
      const parsedBody = LoginRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        const message = parsedBody.error.issues.map((i) => i.message).join(", ");
        return reply.status(400).send({
          error: "Bad Request",
          message
        });
      }

      const { username, password } = parsedBody.data;

      const user = repo.findUserByUsername(username);
      if (!user) {
        return reply.status(401).send({
          error: "Unauthorized",
          message: "Invalid username or password"
        });
      }

      const validPassword = await verifyPassword(user.password_hash, password);
      if (!validPassword) {
        return reply.status(401).send({
          error: "Unauthorized",
          message: "Invalid username or password"
        });
      }

      const token = app.jwt.sign({
        userId: user.id,
        username: user.username
      });

      const responsePayload = {
        token,
        user: {
          userId: user.id,
          username: user.username
        }
      };

      const validatedResponse = AuthResponseSchema.parse(responsePayload);
      return reply.status(200).send(validatedResponse);
    });
  };
}
