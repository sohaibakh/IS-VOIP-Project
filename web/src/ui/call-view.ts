import type { CallManager } from "@securecall/client-core";

/** Shown during "in-call" only. Never says "verified": only the two people can confirm a match. */
function renderSafetyCode(code: string | undefined, unavailable: boolean | undefined): string {
  if (code && /^[0-9 ]+$/.test(code)) {
    return `
      <div class="safety-code" id="safety-code">
        <div class="safety-code-label">Safety code</div>
        <div class="safety-code-digits">${code}</div>
        <div class="safety-code-hint">Read this code aloud. If it doesn't match, hang up.</div>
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

    container.innerHTML = `
      <div class="card call-card">
        <div class="call-avatar">${peerName.charAt(0).toUpperCase()}</div>
        <h2 class="call-peer-name">@${peerName}</h2>
        <span class="call-state-badge call-state-${state}">${stateLabel}</span>

        ${
          state === "in-call"
            ? `<div class="call-duration" id="call-timer">${formatDuration(durationSecs)}</div>`
            : `<div class="call-duration" id="call-timer" style="color: var(--text-muted); font-size: 14px;">Voice Call</div>`
        }

        ${state === "in-call" ? renderSafetyCode(context?.safetyCode, context?.safetyCodeUnavailable) : ""}

        ${
          statusText
            ? `
          <div class="alert ${isStatusError ? "alert-error" : "alert-info"}" style="margin: 0 auto 20px; max-width: 400px; text-align: center;">
            ${statusText}
          </div>
        `
            : ""
        }

        <div class="call-controls">
          ${
            state === "in-call" || state === "connecting"
              ? `
            <button type="button" class="btn ${isMuted ? "btn-danger" : "btn-secondary"}" id="btn-toggle-mute">
              ${isMuted ? "🔇 Unmute Mic" : "🎙️ Mute Mic"}
            </button>
          `
              : ""
          }

          <button type="button" class="btn btn-danger" id="btn-hangup">
            🛑 Hang Up
          </button>
        </div>
      </div>
    `;

    const muteBtn = container.querySelector("#btn-toggle-mute") as HTMLButtonElement | null;
    muteBtn?.addEventListener("click", () => {
      callManager.toggleMute();
      render();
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
