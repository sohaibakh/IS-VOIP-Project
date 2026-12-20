import type { CallManager } from "@securecall/client-core";
import { playSound } from "../sounds.js";
import { closeLayer, find, icons, openLayer } from "./dom.js";

export function openIncomingOverlay(callManager: CallManager): () => void {
  const caller = callManager.getContext()?.peerUsername || "Incoming caller";

  const layer = document.createElement("div");
  layer.className = "layer incoming";
  layer.id = "incoming-call-overlay";
  layer.tabIndex = -1;
  layer.setAttribute("role", "alertdialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "incoming-title incoming-caller");
  layer.innerHTML = `
    <div class="incoming-sheet">
      <p id="incoming-title">Incoming Voice Call</p>
      <div class="incoming-caller">
        <div class="monogram monogram-lg" aria-hidden="true"></div>
        <div>
          <h2 class="title" id="incoming-caller"></h2>
          <p class="call-note">is calling you…</p>
        </div>
      </div>
      <div class="incoming-actions">
        <button type="button" class="btn btn-danger btn-lg" id="btn-reject-call">${icons.hangup}Decline</button>
        <button type="button" class="btn btn-paper btn-lg" id="btn-accept-call">${icons.phone}Accept</button>
      </div>
    </div>
  `;

  find(layer, ".monogram").textContent = caller.charAt(0).toUpperCase();
  find(layer, "#incoming-caller").textContent = `@${caller}`;

  const accept = find<HTMLButtonElement>(layer, "#btn-accept-call");
  accept.addEventListener("click", () => {
    accept.disabled = true; // the microphone prompt can take a while
    playSound(null);
    void callManager.acceptCall();
  });
  find(layer, "#btn-reject-call").addEventListener("click", () => callManager.rejectCall("declined"));

  openLayer(layer);
  return () => closeLayer(layer);
}
