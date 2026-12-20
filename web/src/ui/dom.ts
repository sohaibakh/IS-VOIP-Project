/** Small helpers shared by the views. Markup here is static; user data goes in through textContent only. */

const svg = (body: string, extra = "") =>
  `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const PHONE =
  '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>';
const MIC = '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>';

export const icons = {
  phone: svg(PHONE),
  hangup: svg(PHONE, "icon-hangup"),
  mic: svg(MIC),
  micOff: svg(MIC + '<path d="M3 3l18 18"/>')
};

/** The striped triangle from the project deck. */
export const logo = `<svg class="logo" viewBox="0 0 84 76" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6, 7, 8]
  .map((i) => {
    const half = 4.7 * (i + 1);
    const y = 6.4 + i * 8.45;
    return `<path d="M${42 - half} ${y}H${42 + half}" stroke="currentColor" stroke-width="3"/>`;
  })
  .join("")}<path d="M42 27 67 76H17Z" fill="currentColor"/></svg>`;

const BARS = [20, 34, 22, 56, 30, 74, 46, 92, 60, 100, 52, 84, 40, 66, 28, 48, 24, 36, 18];

/** Decorative bars. They show the state of the call, not the real sound level. */
export const waveform = `<div class="waveform" aria-hidden="true">${BARS.map(
  (h, i) => `<i style="--h:${h}%;--t:${900 + ((i * 370) % 700)}ms;--d:${-((i * 230) % 1300)}ms"></i>`
).join("")}</div>`;

export function find<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/** Show a full-screen layer. CSS transitions run from its current position, so it can be reversed midway. */
export function openLayer(layer: HTMLElement): void {
  document.body.appendChild(layer);
  void layer.offsetWidth; // commit the closed styles before transitioning
  layer.classList.add("is-open");
  layer.focus({ preventScroll: true });
}

/** Play the same path backwards, then remove the layer. */
export function closeLayer(layer: HTMLElement): void {
  layer.inert = true;
  layer.classList.remove("is-open");
  setTimeout(() => layer.remove(), 600);
}
