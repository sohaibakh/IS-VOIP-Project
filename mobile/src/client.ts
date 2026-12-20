import {
  createApiClient,
  createCallManager,
  createSignalingClient,
  type ApiClient,
  type CallManager,
  type SessionStorageLike,
  type SignalingClient
} from "@securecall/client-core";
import * as platform from "./platform";

export interface Clients {
  api: ApiClient;
  signaling: SignalingClient;
  calls: CallManager;
}

export function createApi(serverUrl: string, storage: SessionStorageLike): ApiClient {
  return createApiClient({ baseUrl: serverUrl, fetch: (url, init) => fetch(url, init), storage });
}

/** Needs a logged-in api: the TURN list comes from /api/ice-config and is fixed per call manager. */
export async function connectClients(serverUrl: string, api: ApiClient): Promise<Clients> {
  const iceServers = await api.getIceConfig();

  const signaling = createSignalingClient({
    url: platform.toSignalingUrl(serverUrl),
    WebSocket,
    generateId: platform.generateId,
    getToken: () => api.getToken()
  });

  const calls = createCallManager({
    signaling,
    iceServers,
    getUserMedia: platform.getUserMedia,
    createPeerConnection: platform.createPeerConnection,
    generateId: platform.generateId,
    iceTransportPolicy: platform.iceTransportPolicy
    // remoteAudio: not needed, react-native-webrtc plays remote audio itself
  });

  signaling.connect();
  return { api, signaling, calls };
}

export function disconnectClients({ signaling, calls }: Clients): void {
  calls.hangup();
  calls.destroy();
  signaling.close();
}
