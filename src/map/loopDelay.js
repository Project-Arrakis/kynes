// loopDelay.js -- the longest delay of the Node event loop since the last reading (#306), for the feed expiry's log line.
// A reading is whole milliseconds and resets the meter, so each line says what happened since the one before.

import { monitorEventLoopDelay } from "node:perf_hooks";

export function createLoopDelay({ resolutionMs = 10 } = {}) {
  const histogram = monitorEventLoopDelay({ resolution: resolutionMs });
  return {
    start() { histogram.enable(); },
    stop() { histogram.disable(); },
    takeMaxMs() {
      const ms = Number.isFinite(histogram.max) ? Math.round(histogram.max / 1e6) : 0;
      histogram.reset();
      return ms;
    }
  };
}
