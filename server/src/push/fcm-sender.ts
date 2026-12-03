import fs from "node:fs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { IncomingCallPush, PushResult, PushSender } from "./types.js";

// The fields we need from the service-account JSON downloaded from Firebase
const ServiceAccountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().min(1),
  private_key: z.string().min(1)
});
export type ServiceAccount = z.infer<typeof ServiceAccountSchema>;

// The parts of an FCM v1 error body that tell us whether the token itself is bad
const FcmErrorSchema = z.object({
  error: z.object({
    details: z
      .array(
        z.object({
          errorCode: z.string().optional(),
          fieldViolations: z.array(z.object({ field: z.string().optional() })).optional()
        })
      )
      .default([])
  })
});

/**
 * True only if FCM says this device token is dead: UNREGISTERED, or
 * INVALID_ARGUMENT that names the token field. A bare 404 isn't enough (a wrong
 * project id also gives 404), and neither is INVALID_ARGUMENT on its own (our
 * payload could be wrong).
 */
function isDeadToken(body: string): boolean {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return false;
  }
  const parsed = FcmErrorSchema.safeParse(raw);
  if (!parsed.success) return false;

  const { details } = parsed.data.error;
  const hasCode = (code: string) => details.some((d) => d.errorCode === code);
  const namesToken = details.some((d) => d.fieldViolations?.some((v) => v.field === "message.token"));
  return hasCode("UNREGISTERED") || (hasCode("INVALID_ARGUMENT") && namesToken);
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

/**
 * Sends pushes with the Firebase Cloud Messaging HTTP v1 API.
 *
 * Auth is Google's standard service-account flow: sign a short JWT with the
 * service account's private key, swap it for a 1-hour OAuth access token,
 * then call FCM with that token. No Firebase SDK needed.
 */
export class FcmPushSender implements PushSender {
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;

  constructor(
    private account: ServiceAccount,
    private ringTtlSeconds: number,
    private fetchFn: typeof fetch = fetch,
    private requestTimeoutMs = 10_000
  ) {}

  static fromFile(path: string, ringTtlSeconds: number, requestTimeoutMs?: number): FcmPushSender {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(path, "utf8"));
    } catch {
      throw new Error(`FCM_SERVICE_ACCOUNT_PATH: cannot read JSON file at ${path}`);
    }
    const parsed = ServiceAccountSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("FCM_SERVICE_ACCOUNT_PATH: file is not a Firebase service-account JSON");
    }
    return new FcmPushSender(parsed.data, ringTtlSeconds, fetch, requestTimeoutMs);
  }

  private async getAccessToken(): Promise<string> {
    // Reuse the token until one minute before it expires
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) {
      return this.accessToken;
    }

    const assertion = jwt.sign({ scope: FCM_SCOPE }, this.account.private_key, {
      algorithm: "RS256",
      issuer: this.account.client_email,
      audience: TOKEN_URL,
      expiresIn: "1h"
    });

    const res = await this.fetchFn(TOKEN_URL, {
      method: "POST",
      // A hung request to Google must not hold the call until the ring timeout
      signal: AbortSignal.timeout(this.requestTimeoutMs),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      })
    });
    if (!res.ok) {
      throw new Error(`Google OAuth token request failed with status ${res.status}`);
    }

    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.accessToken = body.access_token;
    this.accessTokenExpiresAt = Date.now() + body.expires_in * 1000;
    return this.accessToken;
  }

  async sendIncomingCall(deviceToken: string, push: IncomingCallPush): Promise<PushResult> {
    try {
      const accessToken = await this.getAccessToken();

      const res = await this.fetchFn(
        `https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`,
        {
          method: "POST",
          signal: AbortSignal.timeout(this.requestTimeoutMs),
          headers: {
            authorization: `Bearer ${accessToken}`,
            "content-type": "application/json"
          },
          body: JSON.stringify({
            message: {
              token: deviceToken,
              // Data-only: the app decides how to show the call
              data: { ...push },
              // High priority wakes the phone; drop the push once the call stops ringing
              android: { priority: "HIGH", ttl: `${this.ringTtlSeconds}s` }
            }
          })
        }
      );

      if (res.ok) return "sent";

      if (isDeadToken(await res.text())) return "unregistered";

      console.error(`[Push] FCM send failed with status ${res.status}`);
      return "failed";
    } catch (err) {
      console.error(`[Push] FCM send error: ${err instanceof Error ? err.message : String(err)}`);
      return "failed";
    }
  }
}
