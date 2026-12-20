import type { CallManager } from "@securecall/client-core";
import { icons } from "./icons.js";

/**
 * Shown during "in-call" only. "Verified" appears only after the user said the codes
 * matched (now or in an earlier call with the same key); the app never decides it alone.
 */
function renderSafetyCode(code: string | undefined, unavailable: boolean | undefined, verified: boolean | undefined): string {
  if (code && /^[0-9 ]+$/.test(code)) {
    const footer = verified
      ? `<div class="safety-code-verified" id="safety-code-verified">${icons.shield(14)} Verified by you: same key as when you compared codes.</div>`
      : `<div class="safety-code-hint">Read this code aloud. If it doesn't match, hang up.</div>
         <button type="button" class="btn btn-secondary btn-sm" id="btn-mark-verified">Codes match: remember this contact's key</button>`;
    return `
      <div class="safety-code" id="safety-code">
        <div class="safety-code-label">Safety code</div>
        <div class="safety-code-digits">${code}</div>
        ${footer}
      </div>`;
  }
  if (unavailable) {
    return `
      <div class="safety-code safety-code-unavailable" id="safety-code">
        Safety code unavailable: this call can't be verified.
      </div>`;
  }
  return "";
}

export function renderCallView(
  container: HTMLElement,
  callManager: CallManager,
  statusText: string,
  isStatusError = false
): () => void {
  let timerInterval: ReturnType<typeof setInterval> | null = null;

  function formatDuration(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }

  function getDurationSeconds(): number {
    const context = callManager.getContext();
    if (!context?.startedAt || callManager.getState() !== "in-call") {
      return 0;
    }
    return Math.floor((Date.now() - context.startedAt) / 1000);
  }

  function render() {
    const state = callManager.getState();
    const context = callManager.getContext();
    const isMuted = callManager.isMuted();
    const peerName = context?.peerUsername || "Contact";
    const durationSecs = getDurationSeconds();

    let stateLabel = state as string;
    if (state === "calling") stateLabel = "Calling...";
    else if (state === "connecting") stateLabel = "Connecting...";
    else if (state === "in-call") stateLabel = "Connected (Encrypted Opus)";
    else if (state === "ended") stateLabel = context?.endedReason || "Call Ended";

    const ringMode = state === "calling" || state === "connecting" ? "is-pulsing" : state === "in-call" ? "is-steady" : "";

    container.innerHTML = `
      <div class="card call-card ${state === "ended" ? "call-state-ended-card" : ""}">
        <span class="e2e-badge">${icons.lock(12)} End-to-end encrypted</span>

        <div class="call-peer">
          <div class="avatar-stage ${ringMode}">
            <span class="ring"></span><span class="ring"></span><span class="ring"></span>
            <div class="call-avatar">${peerName.charAt(0).toUpperCase()}</div>
          </div>
          <h2 class="call-peer-name">@${peerName}</h2>
          <span class="call-state-badge call-state-${state}">${stateLabel}</span>

          ${
            state === "in-call"
              ? `<div class="call-duration" id="call-timer">${formatDuration(durationSecs)}</div>`
              : `<div class="call-duration is-idle" id="call-timer">Voice Call</div>`
          }

          ${state === "in-call" ? renderSafetyCode(context?.safetyCode, context?.safetyCodeUnavailable, context?.peerVerified) : ""}

          ${
            statusText
              ? `
            <div class="alert call-status ${isStatusError ? "alert-error" : "alert-info"}">
              ${statusText}
            </div>
          `
              : ""
          }
        </div>

        <div class="call-controls">
          ${
            state === "in-call" || state === "connecting"
              ? `
            <div class="round-control">
              <button type="button" class="btn btn-secondary btn-round ${isMuted ? "is-active" : ""}" id="btn-toggle-mute" aria-pressed="${isMuted}" aria-label="${isMuted ? "Unmute microphone" : "Mute microphone"}">
                ${isMuted ? icons.micOff(26) : icons.mic(26)}
              </button>
              <span>${isMuted ? "Unmute Mic" : "Mute Mic"}</span>
            </div>
          `
              : ""
          }

          <div class="round-control">
            <button type="button" class="btn btn-danger btn-round" id="btn-hangup" aria-label="Hang up">
              ${icons.phoneOff(26)}
            </button>
            <span>Hang Up</span>
          </div>
        </div>
      </div>
    `;

    const muteBtn = container.querySelector("#btn-toggle-mute") as HTMLButtonElement | null;
    muteBtn?.addEventListener("click", () => {
      callManager.toggleMute();
      render();
    });

    const verifyBtn = container.querySelector("#btn-mark-verified") as HTMLButtonElement | null;
    verifyBtn?.addEventListener("click", async () => {
      verifyBtn.disabled = true;
      if (!(await callManager.markPeerVerified())) {
        verifyBtn.disabled = false;
        verifyBtn.textContent = "Could not save. Try again";
      }
      // On success the state listener re-renders with the verified label
    });

    const hangupBtn = container.querySelector("#btn-hangup") as HTMLButtonElement | null;
    hangupBtn?.addEventListener("click", () => {
      callManager.hangup();
    });
  }

  render();

  timerInterval = setInterval(() => {
    if (callManager.getState() === "in-call") {
      const timerEl = container.querySelector("#call-timer");
      if (timerEl) {
        timerEl.textContent = formatDuration(getDurationSeconds());
      }
    }
  }, 1000);

  return () => {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  };
}
