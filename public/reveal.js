import { street } from "./art.js";

export function beforeAfterStreet(
  final,
  view = "perspective",
  progress = 100,
  { explorable = false, explore = false } = {},
) {
  const passive = (svg) => svg.replaceAll('tabindex="0"', 'tabindex="-1"');
  const exploring = explorable && explore;
  const controls = exploring
    ? `<div class="reveal-control-heading"><span>Drag to orbit · scroll to zoom</span><button type="button" class="quiet" data-outcome-explore="off">← Before/after</button></div><div class="reveal-cameras" role="group" aria-label="Camera views"><button type="button" class="secondary" data-outcome-camera="overview">Overview</button><button type="button" class="secondary" data-outcome-camera="top">From above</button><button type="button" class="secondary" data-outcome-camera="street">Street level</button></div>`
    : `<div class="reveal-control-heading"><label for="street-reveal-range">Explore the change</label><span>${explorable ? '<button type="button" class="quiet" data-outcome-explore="on">Explore in 3D</button>' : ""}<button type="button" class="quiet" data-action="replay-street">↻ Replay</button></span></div><input id="street-reveal-range" type="range" min="0" max="100" value="${Math.round(progress)}" aria-label="Before and after street reveal" aria-valuetext="${Math.round(progress)}% of final design revealed"><div class="reveal-endpoints"><span>Starting street</span><span>Your final design</span></div>`;
  return `<div class="street-reveal ${exploring ? "is-exploring" : ""}" id="street-reveal" style="--reveal:${exploring ? 100 : progress}%"><div class="scene reveal-scene" role="img" aria-label="Before and after: an illustrative starting street changes into your final Option ${final.option} design."><div class="reveal-before" aria-hidden="true">${passive(street("A", [], view, { before: true }))}<span class="reveal-badge reveal-before-badge">Before</span></div><div class="reveal-after" aria-hidden="true">${passive(street(final.option, final.amendments, view))}<span class="reveal-badge reveal-after-badge">Five years later · ${final.option}</span></div><span class="reveal-divider" aria-hidden="true"><span>↔</span></span></div><div class="reveal-controls">${controls}</div></div>`;
}

// Dragging the picture (or its divider) scrubs like the range input below it.
export function dragReveal(scene, controller) {
  const update = (event) => {
    const bounds = scene.getBoundingClientRect();
    controller.set(((event.clientX - bounds.left) / bounds.width) * 100);
  };
  scene.onpointerdown = (event) => {
    if (event.button > 0) return;
    try {
      scene.setPointerCapture(event.pointerId);
    } catch {
      /* Synthetic or already-released pointers can't be captured. */
    }
    update(event);
    scene.onpointermove = update;
  };
  scene.onpointerup = scene.onpointercancel = () => {
    scene.onpointermove = null;
  };
}

// Animation state is independent of DOM nodes so AI responses and view changes
// can re-render the page without restarting the transition or losing the slider.
export function createStreetReveal({
  root = document,
  requestFrame = requestAnimationFrame,
  cancelFrame = cancelAnimationFrame,
  now = () => performance.now(),
  reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches,
} = {}) {
  let progress = 100,
    frame = null;
  const sync = () => {
    root
      .querySelector("#street-reveal")
      ?.style.setProperty("--reveal", `${progress}%`);
    const range = root.querySelector("#street-reveal-range");
    if (range) {
      range.value = String(Math.round(progress));
      range.setAttribute(
        "aria-valuetext",
        `${Math.round(progress)}% of final design revealed`,
      );
    }
  };
  const stop = () => {
    if (frame !== null) cancelFrame(frame);
    frame = null;
  };
  const set = (value) => {
    stop();
    progress = Math.max(0, Math.min(100, Number(value) || 0));
    sync();
  };
  const play = () => {
    stop();
    if (reducedMotion()) {
      progress = 100;
      sync();
      return;
    }
    progress = 0;
    sync();
    const start = now();
    const tick = (time) => {
      const t = Math.max(0, Math.min(1, (time - start) / 2800));
      progress = 100 * (t * t * (3 - 2 * t));
      sync();
      frame = t < 1 ? requestFrame(tick) : null;
    };
    frame = requestFrame(tick);
  };
  return {
    get progress() {
      return progress;
    },
    sync,
    set,
    play,
  };
}
