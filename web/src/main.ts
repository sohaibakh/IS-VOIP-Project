import "./style.css";
import { createCallManager, createSignalingClient, createVerifiedKeyStore } from "@securecall/client-core";
import { api } from "./api.js";
import * as platform from "./platform.js";
import { playSound, unlockSounds } from "./sounds.js";
import { renderAuthView } from "./ui/auth.js";
import { renderContactsView, type ContactsView } from "./ui/contacts.js";
import { openCallView, type CallView } from "./ui/call-view.js";
import { openIncomingOverlay } from "./ui/incoming-overlay.js";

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

// The page (login or contacts) stays mounted; the incoming call and the call screen are layers above it.
let page: "auth" | "contacts" | null = null;
let contactsView: ContactsView | null = null;
let callView: CallView | null = null;
let closeIncoming: (() => void) | null = null;
let focusBeforeLayer: HTMLElement | null = null;
let isStartingCall = false;
let currentStatusText = "";
let currentStatusIsError = false;

async function startCall(userId: string, username: string): Promise<void> {
  if (isStartingCall || callManager.getState() !== "idle") return;
  isStartingCall = true;
  contactsView?.showNotice("");
  try {
    await callManager.startCall(userId, username);
  } finally {
    isStartingCall = false;
  }
}

function showPage() {
  if (!api.isAuthenticated()) {
    if (page === "auth") return;
    page = "auth";
    contactsView = null;
    renderAuthView(appContainer, {
      onSuccess: () => {
        connectSession();
        updateAppView();
      }
    });
    return;
  }

  if (page === "contacts") return;
  page = "contacts";
  contactsView = renderContactsView(appContainer, {
    verifiedKeys,
    onCallContact: (userId, username) => void startCall(userId, username),
    onLogout: () => {
      callManager.hangup();
      signaling.close();
      api.clearSession();
      updateAppView();
    }
  });
}

function updateAppView() {
  showPage();

  const callState = api.isAuthenticated() ? callManager.getState() : "idle";
  const isRinging = callState === "ringing";
  const isCall = callState !== "idle" && !isRinging;
  const hasLayer = isRinging || isCall;

  // While a layer is open the page behind it can't be used; focus comes back afterwards
  if (hasLayer && !appContainer.inert) {
    focusBeforeLayer = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  const isReturning = !hasLayer && appContainer.inert;
  appContainer.inert = hasLayer;

  if (isRinging) {
    closeIncoming ??= openIncomingOverlay(callManager);
  } else {
    closeIncoming?.();
    closeIncoming = null;
  }

  if (isCall) {
    callView ??= openCallView(callManager);
    callView.update(currentStatusText, currentStatusIsError);
  } else {
    callView?.close();
    callView = null;
  }

  if (isReturning) {
    focusBeforeLayer?.focus({ preventScroll: true });
    contactsView?.refreshVerified(); // a contact can be verified during a call
  }
}

// Subscribe to Call Manager events
callManager.onStateChange((state, context) => {
  playSound(state === "ringing" ? "ringtone" : state === "calling" ? "ringback" : null);
  // Stays on the contacts page after the call screen closes
  if (state === "ended" && context?.securityBlocked && context.endedReason) {
    contactsView?.showNotice(context.endedReason, true);
  }
  if (state === "idle" || state === "calling") {
    currentStatusText = "";
    currentStatusIsError = false;
  }
  updateAppView();
});

callManager.onStatusMessage((text, isError) => {
  currentStatusText = text;
  currentStatusIsError = Boolean(isError);
  callView?.update(currentStatusText, currentStatusIsError);
  // A call that never starts (e.g. microphone blocked) has no call screen to show the reason on
  if (isError && isStartingCall && callManager.getState() === "idle") {
    contactsView?.showNotice(text, true);
  }
});

// If session exists from previous visit, connect signaling
if (api.isAuthenticated()) {
  connectSession();
}

unlockSounds();

// Initial render
updateAppView();
