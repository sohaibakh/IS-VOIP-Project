import type { CallManager } from "@securecall/client-core";
import { icons } from "./icons.js";

export function renderIncomingOverlay(container: HTMLElement, callManager: CallManager): () => void {
  const context = callManager.getContext();
  const callerName = context?.peerUsername || "Incoming Caller";

  const overlayEl = document.createElement("div");
  overlayEl.className = "overlay";
  overlayEl.id = "incoming-call-overlay";

  overlayEl.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="incoming-title">
      <span class="e2e-badge">${icons.lock(12)} End-to-end encrypted</span>
      <div class="avatar-stage is-pulsing">
        <span class="ring"></span><span class="ring"></span><span class="ring"></span>
        <div class="call-avatar">${callerName.charAt(0).toUpperCase()}</div>
      </div>
      <h3 class="modal-title" id="incoming-title">@${callerName}</h3>
      <p class="modal-subtitle">Incoming Voice Call</p>

      <div class="call-controls">
        <div class="round-control">
          <button type="button" class="btn btn-danger btn-round" id="btn-reject-call" aria-label="Decline call">
            ${icons.x(28)}
          </button>
          <span>Decline</span>
        </div>
        <div class="round-control">
          <button type="button" class="btn btn-success btn-round" id="btn-accept-call" aria-label="Accept call">
            ${icons.phone(26)}
          </button>
          <span>Accept</span>
        </div>
      </div>
    </div>
  `;

  container.appendChild(overlayEl);

  const acceptBtn = overlayEl.querySelector("#btn-accept-call") as HTMLButtonElement | null;
  acceptBtn?.addEventListener("click", () => {
    callManager.acceptCall();
  });

  const rejectBtn = overlayEl.querySelector("#btn-reject-call") as HTMLButtonElement | null;
  rejectBtn?.addEventListener("click", () => {
    callManager.rejectCall("declined");
  });

  return () => {
    if (overlayEl.parentNode) {
      overlayEl.parentNode.removeChild(overlayEl);
    }
  };
}
