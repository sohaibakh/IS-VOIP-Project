import type { CallManager } from "@securecall/client-core";
import { closeLayer, find, icons, openLayer, waveform } from "./dom.js";

export interface CallView {
  update: (statusText: string, isError: boolean) => void;
  close: () => void;
}

function formatDuration(seconds: number): string {
  const part = (n: number) => n.toString().padStart(2, "0");
  return `${part(Math.floor(seconds / 60))}:${part(seconds % 60)}`;
}

/** The call screen. It stays in place for the whole call and only its contents change. */
export function openCallView(callManager: CallManager): CallView {
  const layer = document.createElement("div");
  layer.className = "layer call";
  layer.tabIndex = -1;
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "call-peer");
  layer.innerHTML = `
    <div class="call-top">
      <p id="call-state" role="status"></p>
      <p id="call-timer" class="call-timer"></p>
    </div>
    <div class="call-main">
      <div class="monogram monogram-lg" aria-hidden="true"></div>
      <h1 class="display-sm" id="call-peer"></h1>
      ${waveform}
      <p class="call-note" id="call-note" role="status"></p>
      <div class="safety" id="safety-code" hidden>
        <p class="safety-label">Safety code</p>
        <p class="safety-digits" id="safety-digits"></p>
        <p class="call-note" id="safety-note"></p>
        <button type="button" class="btn btn-paper" id="btn-mark-verified">Codes match: remember this contact's key</button>
      </div>
    </div>
    <div class="call-controls">
      <button type="button" class="btn btn-ghost btn-lg" id="btn-toggle-mute"></button>
      <button type="button" class="btn btn-danger btn-lg" id="btn-hangup">${icons.hangup}Hang Up</button>
    </div>
  `;

  const stateLabel = find(layer, "#call-state");
  const timer = find(layer, "#call-timer");
  const note = find(layer, "#call-note");
  const mute = find<HTMLButtonElement>(layer, "#btn-toggle-mute");
  const hangup = find<HTMLButtonElement>(layer, "#btn-hangup");

  const safety = find(layer, "#safety-code");
  const safetyLabel = find(layer, ".safety-label");
  const safetyDigits = find(layer, "#safety-digits");
  const safetyNote = find(layer, "#safety-note");
  const markVerified = find<HTMLButtonElement>(layer, "#btn-mark-verified");

  const peer = callManager.getContext()?.peerUsername || "Contact";
  find(layer, ".monogram").textContent = peer.charAt(0).toUpperCase();
  find(layer, "#call-peer").textContent = `@${peer}`;

  function renderTimer() {
    const startedAt = callManager.getContext()?.startedAt;
    // After the call the last time stays on screen
    if (startedAt && callManager.getState() === "in-call") {
      timer.textContent = formatDuration(Math.floor((Date.now() - startedAt) / 1000));
    }
  }

  function renderMute() {
    const isMuted = callManager.isMuted();
    mute.innerHTML = isMuted ? `${icons.micOff}Unmute Mic` : `${icons.mic}Mute Mic`;
    layer.classList.toggle("is-muted", isMuted);
  }

  /**
   * Shown during "in-call" only. "Verified" appears only after the user said the codes
   * matched (now or in an earlier call with the same key); the app never decides it alone.
   */
  function renderSafetyCode() {
    const context = callManager.getContext();
    const code = context?.safetyCode;
    const unavailable = !code && Boolean(context?.safetyCodeUnavailable);
    safety.hidden = callManager.getState() !== "in-call" || (!code && !unavailable);
    safetyLabel.hidden = safetyDigits.hidden = !code;
    safetyDigits.textContent = code ?? "";
    markVerified.hidden = !code || Boolean(context?.peerVerified);
    safetyNote.classList.toggle("is-error", unavailable);
    if (unavailable) safetyNote.textContent = "Safety code unavailable: this call can't be verified.";
    else if (context?.peerVerified) safetyNote.textContent = "✓ Verified by you: same key as when you compared codes.";
    else safetyNote.textContent = "Read this code aloud. If it doesn't match, hang up.";
  }

  function update(statusText: string, isError: boolean) {
    const state = callManager.getState();
    layer.dataset.state = state;

    if (state === "calling") stateLabel.textContent = "Calling…";
    else if (state === "connecting") stateLabel.textContent = "Connecting…";
    else if (state === "in-call") stateLabel.textContent = "Connected";
    else if (state === "ended") stateLabel.textContent = callManager.getContext()?.endedReason || "Call ended";

    // Other states already say the same thing in the label
    note.textContent = isError || state === "in-call" ? statusText : "";
    note.classList.toggle("is-error", isError);

    mute.disabled = state !== "in-call" && state !== "connecting";
    hangup.disabled = state === "ended";
    renderMute();
    renderTimer();
    renderSafetyCode();
  }

  mute.addEventListener("click", () => {
    callManager.toggleMute();
    renderMute();
  });
  markVerified.addEventListener("click", async () => {
    markVerified.disabled = true;
    // On success the state listener updates this view with the verified label
    if (!(await callManager.markPeerVerified())) markVerified.textContent = "Could not save. Try again";
    markVerified.disabled = false;
  });
  hangup.addEventListener("click", () => callManager.hangup());

  const interval = setInterval(renderTimer, 1000);
  openLayer(layer);

  return {
    update,
    close: () => {
      clearInterval(interval);
      closeLayer(layer);
    }
  };
}
