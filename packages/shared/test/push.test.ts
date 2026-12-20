import { describe, it, expect } from "vitest";
import { IncomingCallPushSchema } from "../src/index.js";

const validPush = {
  type: "incoming_call",
  callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
  fromUserId: "11111111-1111-4111-8111-111111111111",
  fromName: "alice",
  sentAt: "2026-11-19T12:00:00.000Z"
};

describe("IncomingCallPushSchema", () => {
  it("accepts the payload documented in docs/push.md", () => {
    expect(IncomingCallPushSchema.parse(validPush)).toEqual(validPush);
  });

  it("rejects other push types", () => {
    expect(IncomingCallPushSchema.safeParse({ ...validPush, type: "message" }).success).toBe(false);
  });

  it("rejects a callId that is not a UUID", () => {
    expect(IncomingCallPushSchema.safeParse({ ...validPush, callId: "abc" }).success).toBe(false);
  });

  it("rejects an empty caller name", () => {
    expect(IncomingCallPushSchema.safeParse({ ...validPush, fromName: "" }).success).toBe(false);
  });

  it("rejects a sentAt that is not ISO 8601", () => {
    expect(IncomingCallPushSchema.safeParse({ ...validPush, sentAt: "yesterday" }).success).toBe(false);
  });

  it("rejects a payload with missing fields", () => {
    const { fromUserId: _omitted, ...rest } = validPush;
    expect(IncomingCallPushSchema.safeParse(rest).success).toBe(false);
  });
});
