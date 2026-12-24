/**
 * Functionality: decides when a frame is drawn, and how fine. However many changes are made, it is drawn once per frame.
 * Parameters: paint({ scale, minPixels }): the share of the full resolution, and the size under which parts are left out.
 * Outputs: { request, now, stop }. request(true) says that the view is moving.
 * Fallback: while the view moves and the machine cannot follow, frames get coarser step by step. At rest they are always fine.
 */

export const AT_REST = Object.freeze({ scale: 1, minPixels: 0.5 });
const MOVING = Object.freeze([{ scale: 1, minPixels: 1 }, { scale: 1, minPixels: 3 }, { scale: 0.75, minPixels: 4 }, { scale: 0.5, minPixels: 6 }]);
const REST_AFTER_MS = 180, SLOW_MS = 28, VERY_SLOW_MS = 70, PAUSE_MS = 1000;

export function createFrameLoop(paint, { schedule = requestAnimationFrame, cancel = cancelAnimationFrame, clock = () => performance.now() } = {}) {
  let id = null, wanted = false, movedAt = -Infinity, step = 0, moving = false, coarse = false, paintedAt = 0;

  function frame(time) {
    id = null;
    const wasMoving = moving;
    moving = clock() - movedAt < REST_AFTER_MS;
    if (moving && !wasMoving) { step = Math.max(0, step - 1); paintedAt = 0; } // Each new move tries one step finer.
    // The time from one drawn frame to the next one is what the machine needs for it.
    if (moving && paintedAt && time - paintedAt < PAUSE_MS) step = Math.min(MOVING.length - 1, step + (time - paintedAt > VERY_SLOW_MS ? 2 : time - paintedAt > SLOW_MS ? 1 : 0));
    paintedAt = 0;
    if (wanted || (coarse && !moving)) {
      wanted = false; coarse = moving; paintedAt = moving ? time : 0;
      paint(moving ? MOVING[step] : AT_REST);
    }
    if (moving) next();
  }
  function next() { id ??= schedule(frame); }

  return {
    request(isMove = false) { wanted = true; if (isMove) movedAt = clock(); next(); },
    // Draws at once, for reading the picture.
    now() { wanted = false; coarse = false; paint(AT_REST); },
    stop() { if (id !== null) cancel(id); id = null; },
    step: () => step,
  };
}
