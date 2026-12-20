import { describe, it, expect } from "vitest";
import { parseIncomingCallPush, PUSH_MAX_AGE_MS } from "../src/index.js";

const sentAt = "2026-11-19T12:00:00.000Z";
const sentAtMs = Date.parse(sentAt);

const push = {
  type: "incoming_call",
  callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
  fromUserId: "11111111-1111-4111-8111-111111111111",
  fromName: "alice",
  sentAt
};

describe("parseIncomingCallPush", () => {
  it("accepts a fresh push delivered as plain data keys", () => {
    expect(parseIncomingCallPush(push, sentAtMs + 1000)).toEqual(push);
  });

  it("accepts a fresh push delivered as a JSON dataString", () => {
    expect(parseIncomingCallPush({ dataString: JSON.stringify(push) }, sentAtMs + 1000)).toEqual(push);
  });

  it("ignores a push older than the ring timeout", () => {
    expect(parseIncomingCallPush(push, sentAtMs + PUSH_MAX_AGE_MS + 1)).toBeNull();
  });

  it("accepts a push exactly at the ring timeout", () => {
    expect(parseIncomingCallPush(push, sentAtMs + PUSH_MAX_AGE_MS)).toEqual(push);
  });

  it("ignores payloads that fail the shared schema", () => {
    expect(parseIncomingCallPush({ ...push, callId: "not-a-uuid" }, sentAtMs)).toBeNull();
    expect(parseIncomingCallPush({ ...push, type: "something_else" }, sentAtMs)).toBeNull();
  });

  it("ignores a dataString that is not JSON", () => {
    expect(parseIncomingCallPush({ dataString: "{not json" }, sentAtMs)).toBeNull();
  });

  it("ignores missing data", () => {
    expect(parseIncomingCallPush(undefined)).toBeNull();
    expect(parseIncomingCallPush(null)).toBeNull();
    expect(parseIncomingCallPush({})).toBeNull();
  });
});
