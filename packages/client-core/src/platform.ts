// What a platform (web, React Native) must provide. These are small structural
// types, so real browser objects and their React Native versions both fit.

/** Makes a UUIDv4, e.g. `() => crypto.randomUUID()` in browsers. */
export type GenerateId = () => string;

// ---------- REST ----------

export interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface FetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
}

export type FetchFn = (url: string, init: FetchInit) => Promise<FetchResponse>;

/** Where the session is kept. May throw: errors are ignored. */
export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// ---------- WebSocket ----------

/** Event types are `any` because browsers and React Native type them differently. */
export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: any) => void) | null;
  onmessage: ((event: any) => void) | null;
  onclose: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  send(data: string): void;
  close(): void;
}

export type WebSocketConstructor = new (url: string) => WebSocketLike;

// ---------- WebRTC ----------

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface MediaTrackLike {
  enabled: boolean;
  stop(): void;
}

export interface MediaStreamLike {
  getTracks(): MediaTrackLike[];
  getAudioTracks(): MediaTrackLike[];
}

export interface SessionDescriptionLike {
  type: any;
  sdp?: string;
}

export interface PeerConnectionLike {
  readonly connectionState: string;
  readonly iceConnectionState: string;
  readonly remoteDescription: { readonly type: string | null } | null;
  onicecandidate: ((event: any) => void) | null;
  ontrack: ((event: any) => void) | null;
  onconnectionstatechange: ((event: any) => void) | null;
  oniceconnectionstatechange: ((event: any) => void) | null;
  addTrack(track: any, stream: any): unknown;
  createOffer(): Promise<SessionDescriptionLike>;
  createAnswer(): Promise<SessionDescriptionLike>;
  setLocalDescription(description: any): Promise<void>;
  setRemoteDescription(description: any): Promise<void>;
  addIceCandidate(candidate: any): Promise<void>;
  close(): void;
}

export type GetUserMedia = (constraints: { audio: boolean; video: boolean }) => Promise<MediaStreamLike>;

/** `certificates` is only set when the platform gives CallManager a long-lived DTLS certificate. */
export type CreatePeerConnection = (config: { iceServers: IceServerConfig[]; certificates?: unknown[] }) => PeerConnectionLike;

/** Plays the other person's audio. React Native plays it by itself, so it can be left out there. */
export interface RemoteAudioOutput {
  attach(stream: any): void;
  detach(): void;
}
