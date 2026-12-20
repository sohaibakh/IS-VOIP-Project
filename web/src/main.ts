import "./style.css";
import { createCallManager, createSignalingClient, createVerifiedKeyStore } from "@securecall/client-core";
import { api } from "./api.js";
import * as platform from "./platform.js";
import { renderAuthView } from "./ui/auth.js";
import { renderContactsView } from "./ui/contacts.js";
import { renderCallView } from "./ui/call-view.js";
import { renderIncomingOverlay } from "./ui/incoming-overlay.js";

const appContainer = document.getElementById("app") as HTMLElement;
const remoteAudio = document.getElementById("remote-audio") as HTMLAudioElement | null;

// Initialize Signaling Client
const signaling = createSignalingClient({
  url: platform.signalingUrl(),
  WebSocket,
  generateId: platform.generateId,
  decodeText: platform.decodeText,
  getToken: () => api.getToken()
});

// Contacts this user verified by comparing the safety code (this browser only)
const verifiedKeys = createVerifiedKeyStore(platform.persistentStorage, () => api.getCurrentUser()?.userId);

// Initialize WebRTC Call Manager
const callManager = createCallManager({
  signaling,
  iceServers: platform.resolveIceServers(),
  getUserMedia: platform.createGetUserMedia(),
  createPeerConnection: platform.createPeerConnection,
  generateId: platform.generateId,
  sha256: platform.sha256,
  verifiedKeys,
  getCertificates: () => platform.loadCertificates(api.getCurrentUser()?.userId),
  remoteAudio: remoteAudio ? platform.createAudioOutput(remoteAudio) : undefined,
  iceTransportPolicy: platform.resolveIceTransportPolicy()
});

/** Connect signaling and use the server's STUN/TURN list; keep the local defaults if it can't be fetched. */
function connectSession(): void {
  signaling.connect();
  api.getIceConfig().then(
    (servers) => callManager.setIceServers(servers),
    () => console.warn("Could not load /api/ice-config, using the default ICE servers")
  );
}

let currentCleanups: (() => void)[] = [];
let incomingOverlayCleanup: (() => void) | null = null;
let currentStatusText = "";
let currentStatusIsError = false;
/** Shown on the contacts screen after a call was blocked for a changed key, until dismissed. */
let securityNotice = "";

function clearCurrentView() {
  for (const cleanup of currentCleanups) {
    try {
      cleanup();
    } catch {
      // Ignore cleanup error
    }
  }
  currentCleanups = [];
  appContainer.innerHTML = "";
}

function updateAppView() {
  const isAuth = api.isAuthenticated();
  const callState = callManager.getState();

  // If not authenticated, always show auth screen
  if (!isAuth) {
    clearCurrentView();
    renderAuthView(appContainer, {
      onSuccess: () => {
        connectSession();
        updateAppView();
      }
    });
    return;
  }

  // Handle incoming call overlay independently
  if (callState === "ringing") {
    if (!incomingOverlayCleanup) {
      incomingOverlayCleanup = renderIncomingOverlay(document.body, callManager);
    }
  } else {
    if (incomingOverlayCleanup) {
      incomingOverlayCleanup();
      incomingOverlayCleanup = null;
    }
  }

  // Render main screen according to call state
  if (callState === "calling" || callState === "connecting" || callState === "in-call" || callState === "ended") {
    clearCurrentView();
    const cleanupCall = renderCallView(appContainer, callManager, currentStatusText, currentStatusIsError);
    currentCleanups.push(cleanupCall);
  } else if (callState === "idle" || callState === "ringing") {
    // Only re-render contacts view if we are not already showing it
    if (!appContainer.querySelector(".contacts-header")) {
      clearCurrentView();
      renderContactsView(appContainer, {
        verifiedKeys,
        securityNotice,
        onDismissSecurityNotice: () => {
          securityNotice = "";
        },
        onCallContact: (userId, username) => {
          currentStatusText = "";
          currentStatusIsError = false;
          securityNotice = "";
          callManager.startCall(userId, username);
        },
        onLogout: () => {
          callManager.hangup();
          signaling.close();
          api.clearSession();
          updateAppView();
        }
      });
    }
  }
}

// Subscribe to Call Manager events
callManager.onStateChange((state, context) => {
  if (state === "ended" && context?.securityBlocked && context.endedReason) {
    securityNotice = context.endedReason;
  }
  if (state === "idle") {
    currentStatusText = "";
    currentStatusIsError = false;
  }
  updateAppView();
});

callManager.onStatusMessage((text, isError) => {
  currentStatusText = text;
  currentStatusIsError = Boolean(isError);
  const callState = callManager.getState();
  if (callState === "calling" || callState === "connecting" || callState === "in-call" || callState === "ended") {
    clearCurrentView();
    const cleanupCall = renderCallView(appContainer, callManager, currentStatusText, currentStatusIsError);
    currentCleanups.push(cleanupCall);
  }
});

// If session exists from previous visit, connect signaling
if (api.isAuthenticated()) {
  connectSession();
}

// Initial render
updateAppView();
