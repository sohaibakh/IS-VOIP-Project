import { describe, it, expect } from "vitest";
import {
  parseClientMessage,
  safeParseClientMessage,
  parseServerMessage,
  safeParseServerMessage,
  ClientMessageSchema,
  ServerMessageSchema,
  AuthMessageSchema,
  CallRequestMessageSchema,
  CallAcceptMessageSchema,
  CallRejectMessageSchema,
  OfferMessageSchema,
  AnswerMessageSchema,
  IceCandidateMessageSchema,
  HangupMessageSchema,
  AuthOkMessageSchema,
  AuthErrorMessageSchema,
  IncomingCallMessageSchema,
  CallAcceptedMessageSchema,
  CallRejectedMessageSchema,
  ServerOfferMessageSchema,
  ServerAnswerMessageSchema,
  ServerIceCandidateMessageSchema,
  ServerHangupMessageSchema,
  PeerOfflineMessageSchema,
  ErrorMessageSchema
} from "../src/protocol.js";

const TEST_CALL_ID = "d3b07384-d113-494a-b5e8-07e008a0d018";
const TEST_USER_ALICE = "11111111-1111-4111-8111-111111111111";
const TEST_USER_BOB = "22222222-2222-4222-8222-222222222222";

describe("Client Messages", () => {
  describe("auth", () => {
    it("accepts a valid auth message", () => {
      const msg = {
        type: "auth",
        id: "c-auth-1",
        payload: { token: "valid-jwt-token" }
      };
      const parsed = AuthMessageSchema.parse(msg);
      expect(parsed.payload.token).toBe("valid-jwt-token");
      expect(parsed.id).toBe("c-auth-1");
    });

    it("rejects an auth message with empty token", () => {
      const msg = {
        type: "auth",
        id: "c-auth-1",
        payload: { token: "" }
      };
      expect(() => AuthMessageSchema.parse(msg)).toThrow();
    });

    it("rejects an auth message without payload", () => {
      const msg = { type: "auth", id: "c-auth-1" };
      expect(() => AuthMessageSchema.parse(msg)).toThrow();
    });
  });

  describe("call-request", () => {
    it("accepts a valid call-request with UUID calleeId", () => {
      const msg = {
        type: "call-request",
        id: "c-call-req-1",
        payload: {
          callId: TEST_CALL_ID,
          calleeId: TEST_USER_BOB
        }
      };
      const parsed = CallRequestMessageSchema.parse(msg);
      expect(parsed.payload.callId).toBe(TEST_CALL_ID);
      expect(parsed.payload.calleeId).toBe(TEST_USER_BOB);
    });

    it("rejects call-request with non-UUID calleeId", () => {
      const msg = {
        type: "call-request",
        id: "c-call-req-1",
        payload: {
          callId: TEST_CALL_ID,
          calleeId: "bob-username" // non-UUID must be rejected per Decision 2
        }
      };
      expect(() => CallRequestMessageSchema.parse(msg)).toThrow();
    });

    it("rejects call-request with non-UUID callId", () => {
      const msg = {
        type: "call-request",
        id: "c-call-req-1",
        payload: {
          callId: "not-a-uuid",
          calleeId: TEST_USER_BOB
        }
      };
      expect(() => CallRequestMessageSchema.parse(msg)).toThrow();
    });

    it("rejects call-request with missing calleeId", () => {
      const msg = {
        type: "call-request",
        id: "c-call-req-1",
        payload: { callId: TEST_CALL_ID }
      };
      expect(() => CallRequestMessageSchema.parse(msg)).toThrow();
    });
  });

  describe("call-accept", () => {
    it("accepts valid call-accept", () => {
      const msg = {
        type: "call-accept",
        id: "c-call-acc-1",
        payload: { callId: TEST_CALL_ID }
      };
      const parsed = CallAcceptMessageSchema.parse(msg);
      expect(parsed.payload.callId).toBe(TEST_CALL_ID);
    });

    it("rejects call-accept with invalid callId", () => {
      const msg = {
        type: "call-accept",
        id: "c-call-acc-1",
        payload: { callId: "123" }
      };
      expect(() => CallAcceptMessageSchema.parse(msg)).toThrow();
    });
  });

  describe("call-reject", () => {
    it("accepts call-reject with explicit reason", () => {
      const msg = {
        type: "call-reject",
        id: "c-call-rej-1",
        payload: { callId: TEST_CALL_ID, reason: "busy" }
      };
      const parsed = CallRejectMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("busy");
    });

    it("accepts call-reject without reason and defaults to 'declined'", () => {
      const msg = {
        type: "call-reject",
        id: "c-call-rej-1",
        payload: { callId: TEST_CALL_ID }
      };
      const parsed = CallRejectMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("declined");
    });
  });

  describe("offer & answer", () => {
    it("accepts valid offer", () => {
      const msg = {
        type: "offer",
        id: "c-offer-1",
        payload: { callId: TEST_CALL_ID, sdp: "v=0\r\no=alice..." }
      };
      const parsed = OfferMessageSchema.parse(msg);
      expect(parsed.payload.sdp).toBe("v=0\r\no=alice...");
    });

    it("rejects offer with empty sdp", () => {
      const msg = {
        type: "offer",
        id: "c-offer-1",
        payload: { callId: TEST_CALL_ID, sdp: "" }
      };
      expect(() => OfferMessageSchema.parse(msg)).toThrow();
    });

    it("accepts valid answer", () => {
      const msg = {
        type: "answer",
        id: "c-ans-1",
        payload: { callId: TEST_CALL_ID, sdp: "v=0\r\no=bob..." }
      };
      const parsed = AnswerMessageSchema.parse(msg);
      expect(parsed.payload.sdp).toBe("v=0\r\no=bob...");
    });
  });

  describe("ice-candidate", () => {
    it("accepts valid ice-candidate with all fields", () => {
      const msg = {
        type: "ice-candidate",
        id: "c-ice-1",
        payload: {
          callId: TEST_CALL_ID,
          candidate: {
            candidate: "candidate:123 1 udp ...",
            sdpMid: "0",
            sdpMLineIndex: 0,
            usernameFragment: "ufrag1"
          }
        }
      };
      const parsed = IceCandidateMessageSchema.parse(msg);
      expect(parsed.payload.candidate.sdpMid).toBe("0");
    });

    it("accepts valid ice-candidate with null / optional fields", () => {
      const msg = {
        type: "ice-candidate",
        id: "c-ice-2",
        payload: {
          callId: TEST_CALL_ID,
          candidate: {
            candidate: "candidate:123 1 udp ...",
            sdpMid: null,
            sdpMLineIndex: null
          }
        }
      };
      const parsed = IceCandidateMessageSchema.parse(msg);
      expect(parsed.payload.candidate.candidate).toBe("candidate:123 1 udp ...");
    });

    it("rejects ice-candidate missing candidate string", () => {
      const msg = {
        type: "ice-candidate",
        id: "c-ice-3",
        payload: {
          callId: TEST_CALL_ID,
          candidate: { sdpMid: "0" }
        }
      };
      expect(() => IceCandidateMessageSchema.parse(msg)).toThrow();
    });
  });

  describe("hangup", () => {
    it("accepts hangup with custom reason", () => {
      const msg = {
        type: "hangup",
        id: "c-hup-1",
        payload: { callId: TEST_CALL_ID, reason: "call-timeout" }
      };
      const parsed = HangupMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("call-timeout");
    });

    it("accepts hangup without reason and defaults to 'user-ended'", () => {
      const msg = {
        type: "hangup",
        id: "c-hup-2",
        payload: { callId: TEST_CALL_ID }
      };
      const parsed = HangupMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("user-ended");
    });
  });

  describe("ClientMessage union discriminator", () => {
    it("correctly parses any valid client message through parseClientMessage", () => {
      const valid = {
        type: "call-request",
        id: "c-req-1",
        payload: { callId: TEST_CALL_ID, calleeId: TEST_USER_BOB }
      };
      const parsed = parseClientMessage(valid);
      expect(parsed.type).toBe("call-request");
    });

    it("rejects unknown client message type", () => {
      const invalid = {
        type: "unknown-type",
        id: "c-unknown-1",
        payload: {}
      };
      const result = safeParseClientMessage(invalid);
      expect(result.success).toBe(false);
    });
  });
});


describe("Server Messages", () => {
  describe("auth-ok and auth-error", () => {
    it("accepts valid auth-ok with UUID userId", () => {
      const msg = {
        type: "auth-ok",
        id: "c-auth-1", // Echoes client's request id per Decision 1
        payload: { userId: TEST_USER_ALICE, username: "alice" }
      };
      const parsed = AuthOkMessageSchema.parse(msg);
      expect(parsed.payload.userId).toBe(TEST_USER_ALICE);
      expect(parsed.id).toBe("c-auth-1");
    });

    it("rejects auth-ok with non-UUID userId", () => {
      const msg = {
        type: "auth-ok",
        id: "c-auth-1",
        payload: { userId: "not-a-uuid", username: "alice" }
      };
      expect(() => AuthOkMessageSchema.parse(msg)).toThrow();
    });

    it("accepts valid auth-error echoing client request id", () => {
      const msg = {
        type: "auth-error",
        id: "c-auth-1",
        payload: { code: "INVALID_TOKEN", message: "Token expired" }
      };
      const parsed = AuthErrorMessageSchema.parse(msg);
      expect(parsed.payload.code).toBe("INVALID_TOKEN");
      expect(parsed.id).toBe("c-auth-1");
    });
  });

  describe("incoming-call, call-accepted, call-rejected", () => {
    it("accepts valid incoming-call with fresh server id and UUID callerId", () => {
      const msg = {
        type: "incoming-call",
        id: "s-inc-1",
        payload: {
          callId: TEST_CALL_ID,
          callerId: TEST_USER_ALICE,
          callerUsername: "alice"
        }
      };
      const parsed = IncomingCallMessageSchema.parse(msg);
      expect(parsed.payload.callerId).toBe(TEST_USER_ALICE);
      expect(parsed.payload.callerUsername).toBe("alice");
    });

    it("accepts valid call-accepted with UUID calleeId", () => {
      const msg = {
        type: "call-accepted",
        id: "s-acc-1",
        payload: { callId: TEST_CALL_ID, calleeId: TEST_USER_BOB }
      };
      const parsed = CallAcceptedMessageSchema.parse(msg);
      expect(parsed.payload.calleeId).toBe(TEST_USER_BOB);
    });

    it("accepts call-rejected with reason 'busy' echoing client request id", () => {
      const msg = {
        type: "call-rejected",
        id: "c-call-req-1", // Echoes caller's request id per Decision 1
        payload: { callId: TEST_CALL_ID, calleeId: TEST_USER_BOB, reason: "busy" }
      };
      const parsed = CallRejectedMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("busy");
      expect(parsed.id).toBe("c-call-req-1");
    });

    it("accepts call-rejected with reason 'declined'", () => {
      const msg = {
        type: "call-rejected",
        id: "c-call-req-1",
        payload: { callId: TEST_CALL_ID, calleeId: TEST_USER_BOB, reason: "declined" }
      };
      const parsed = CallRejectedMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("declined");
    });
  });

  describe("relayed offer, answer, ice-candidate, hangup", () => {
    it("accepts relayed server offer with UUID callerId", () => {
      const msg = {
        type: "offer",
        id: "s-off-1",
        payload: {
          callId: TEST_CALL_ID,
          callerId: TEST_USER_ALICE,
          sdp: "v=0\r\n..."
        }
      };
      const parsed = ServerOfferMessageSchema.parse(msg);
      expect(parsed.payload.callerId).toBe(TEST_USER_ALICE);
    });

    it("accepts relayed server answer with UUID calleeId", () => {
      const msg = {
        type: "answer",
        id: "s-ans-1",
        payload: {
          callId: TEST_CALL_ID,
          calleeId: TEST_USER_BOB,
          sdp: "v=0\r\n..."
        }
      };
      const parsed = ServerAnswerMessageSchema.parse(msg);
      expect(parsed.payload.calleeId).toBe(TEST_USER_BOB);
    });

    it("accepts relayed server ice-candidate with UUID fromUserId", () => {
      const msg = {
        type: "ice-candidate",
        id: "s-ice-1",
        payload: {
          callId: TEST_CALL_ID,
          fromUserId: TEST_USER_ALICE,
          candidate: {
            candidate: "candidate:123 1 udp ...",
            sdpMid: "0",
            sdpMLineIndex: 0
          }
        }
      };
      const parsed = ServerIceCandidateMessageSchema.parse(msg);
      expect(parsed.payload.fromUserId).toBe(TEST_USER_ALICE);
    });

    it("accepts relayed server hangup", () => {
      const msg = {
        type: "hangup",
        id: "s-hup-1",
        payload: { callId: TEST_CALL_ID, reason: "peer-ended" }
      };
      const parsed = ServerHangupMessageSchema.parse(msg);
      expect(parsed.payload.reason).toBe("peer-ended");
    });
  });

  describe("peer-offline and error", () => {
    it("accepts valid peer-offline with UUID peerId echoing client request id", () => {
      const msg = {
        type: "peer-offline",
        id: "c-call-req-1",
        payload: { callId: TEST_CALL_ID, peerId: TEST_USER_BOB, reason: "callee-offline" }
      };
      const parsed = PeerOfflineMessageSchema.parse(msg);
      expect(parsed.payload.peerId).toBe(TEST_USER_BOB);
      expect(parsed.id).toBe("c-call-req-1");
    });

    it("accepts error echoing client request id", () => {
      const msg = {
        type: "error",
        id: "c-bad-msg-1", // Echoes offending client message id per Decision 1
        payload: {
          code: "CALL_NOT_FOUND",
          message: "No such call",
          callId: TEST_CALL_ID
        }
      };
      const parsed = ErrorMessageSchema.parse(msg);
      expect(parsed.payload.callId).toBe(TEST_CALL_ID);
      expect(parsed.id).toBe("c-bad-msg-1");
    });

    it("accepts error without callId", () => {
      const msg = {
        type: "error",
        id: "c-bad-msg-2",
        payload: {
          code: "BAD_REQUEST",
          message: "Malformed message"
        }
      };
      const parsed = ErrorMessageSchema.parse(msg);
      expect(parsed.payload.code).toBe("BAD_REQUEST");
      expect(parsed.payload.callId).toBeUndefined();
    });
  });

  describe("ServerMessage union discriminator", () => {
    it("correctly parses any valid server message through parseServerMessage", () => {
      const valid = {
        type: "incoming-call",
        id: "s-inc-1",
        payload: {
          callId: TEST_CALL_ID,
          callerId: TEST_USER_ALICE,
          callerUsername: "alice"
        }
      };
      const parsed = parseServerMessage(valid);
      expect(parsed.type).toBe("incoming-call");
    });

    it("rejects unknown server message type", () => {
      const invalid = {
        type: "unknown-server-type",
        id: "s-unknown-1",
        payload: {}
      };
      const result = safeParseServerMessage(invalid);
      expect(result.success).toBe(false);
    });
  });
});


describe("protocol.md Concrete Examples Validation", () => {
  it("validates all 8 client JSON examples from protocol.md", () => {
    const examples = [
      {
        type: "auth",
        id: "c_auth_01",
        payload: {
          token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMTExMTExMS0xMTExLTQxMTEtODExMS0xMTExMTExMTExMTEiLCJ1c2VybmFtZSI6ImFsaWNlIn0.signature"
        }
      },
      {
        type: "call-request",
        id: "c_call_req_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          calleeId: "22222222-2222-4222-8222-222222222222"
        }
      },
      {
        type: "call-accept",
        id: "c_call_acc_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018"
        }
      },
      {
        type: "call-reject",
        id: "c_call_rej_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          reason: "busy"
        }
      },
      {
        type: "offer",
        id: "c_offer_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          sdp: "v=0\r\no=- 42183818 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nc=IN IP4 0.0.0.0\r\na=rtpmap:111 opus/48000/2\r\n"
        }
      },
      {
        type: "answer",
        id: "c_ans_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          sdp: "v=0\r\no=- 89123182 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nc=IN IP4 0.0.0.0\r\na=rtpmap:111 opus/48000/2\r\n"
        }
      },
      {
        type: "ice-candidate",
        id: "c_ice_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          candidate: {
            candidate: "candidate:842163049 1 udp 1677729535 192.168.1.100 54123 typ srflx raddr 192.168.1.100 rport 54123",
            sdpMid: "0",
            sdpMLineIndex: 0,
            usernameFragment: "x8eF"
          }
        }
      },
      {
        type: "hangup",
        id: "c_hup_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          reason: "user-ended"
        }
      }
    ];

    for (const example of examples) {
      const parsed = parseClientMessage(example);
      expect(parsed.type).toBe(example.type);
    }
  });

  it("validates all 11 server JSON examples from protocol.md", () => {
    const examples = [
      {
        type: "auth-ok",
        id: "c_auth_01",
        payload: {
          userId: "11111111-1111-4111-8111-111111111111",
          username: "alice"
        }
      },
      {
        type: "auth-error",
        id: "c_auth_01",
        payload: {
          code: "INVALID_TOKEN",
          message: "The provided authentication token is invalid or expired."
        }
      },
      {
        type: "incoming-call",
        id: "s_inc_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          callerId: "11111111-1111-4111-8111-111111111111",
          callerUsername: "alice"
        }
      },
      {
        type: "call-accepted",
        id: "s_acc_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          calleeId: "22222222-2222-4222-8222-222222222222"
        }
      },
      {
        type: "call-rejected",
        id: "c_call_req_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          calleeId: "22222222-2222-4222-8222-222222222222",
          reason: "busy"
        }
      },
      {
        type: "offer",
        id: "s_off_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          callerId: "11111111-1111-4111-8111-111111111111",
          sdp: "v=0\r\no=- 42183818 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nc=IN IP4 0.0.0.0\r\na=rtpmap:111 opus/48000/2\r\n"
        }
      },
      {
        type: "answer",
        id: "s_ans_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          calleeId: "22222222-2222-4222-8222-222222222222",
          sdp: "v=0\r\no=- 89123182 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nc=IN IP4 0.0.0.0\r\na=rtpmap:111 opus/48000/2\r\n"
        }
      },
      {
        type: "ice-candidate",
        id: "s_ice_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          fromUserId: "11111111-1111-4111-8111-111111111111",
          candidate: {
            candidate: "candidate:842163049 1 udp 1677729535 192.168.1.100 54123 typ srflx raddr 192.168.1.100 rport 54123",
            sdpMid: "0",
            sdpMLineIndex: 0,
            usernameFragment: "x8eF"
          }
        }
      },
      {
        type: "hangup",
        id: "s_hup_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          reason: "user-ended"
        }
      },
      {
        type: "peer-offline",
        id: "c_call_req_01",
        payload: {
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018",
          peerId: "22222222-2222-4222-8222-222222222222",
          reason: "callee-offline"
        }
      },
      {
        type: "error",
        id: "c_bad_msg_01",
        payload: {
          code: "CALL_NOT_FOUND",
          message: "Call session d3b07384-d113-494a-b5e8-07e008a0d018 does not exist or has expired.",
          callId: "d3b07384-d113-494a-b5e8-07e008a0d018"
        }
      }
    ];

    for (const example of examples) {
      const parsed = parseServerMessage(example);
      expect(parsed.type).toBe(example.type);
    }
  });
});
