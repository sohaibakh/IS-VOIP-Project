import type { CallManager } from "@securecall/client-core";

export function renderIncomingOverlay(container: HTMLElement, callManager: CallManager): () => void {
  const context = callManager.getContext();
  const callerName = context?.peerUsername || "Incoming Caller";

  const overlayEl = document.createElement("div");
  overlayEl.className = "overlay";
  overlayEl.id = "incoming-call-overlay";

  overlayEl.innerHTML = `
    <div class="modal">
      <div class="call-avatar" style="margin-bottom: 20px;">🔔</div>
      <h3 style="font-size: 20px; font-weight: 700; margin-bottom: 8px;">Incoming Voice Call</h3>
      <p style="color: var(--text-secondary); margin-bottom: 24px; font-size: 16px;">
        @${callerName} is calling you...
      </p>

      <div style="display: flex; justify-content: center; gap: 16px;">
        <button type="button" class="btn btn-success" id="btn-accept-call" style="padding: 12px 24px; font-size: 15px;">
          📞 Accept
        </button>
        <button type="button" class="btn btn-danger" id="btn-reject-call" style="padding: 12px 24px; font-size: 15px;">
          ✕ Decline
        </button>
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
