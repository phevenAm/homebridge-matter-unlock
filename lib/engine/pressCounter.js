'use strict';

/** If a remote goes quiet this long, whatever comes next is a new turn. */
const QUIET_MS = 3000;

/**
 * Counts clicks of a scroll wheel.
 *
 * Matter has no "wheel", so each click is sent as a button press, with running totals:
 *
 *   initialPress            first click
 *   multiPressOngoing (4)   four clicks so far
 *   multiPressComplete (6)  finished, six in total
 *
 * Apple Home only understands one or two presses, which is why the wheel does nothing there.
 * This returns only the clicks that are new each time, so nothing is counted twice, and
 * catches up if a message goes missing.
 */
class PressCounter {
  constructor(now = Date.now) {
    this.now = now;
    this.counted = 0;
    this.lastEventAt = 0;
  }

  /** @returns {number} new clicks since the last message */
  add(eventName, data) {
    const now = this.now();
    if (now - this.lastEventAt > QUIET_MS) {
      this.counted = 0;
    }
    this.lastEventAt = now;

    switch (eventName) {
      case 'initialPress': // sent for every click, but only the first tells us anything new
        return this.counted === 0 ? this.#countUpTo(1) : 0;
      case 'multiPressOngoing':
        return this.#countUpTo(data.currentNumberOfPressesCounted ?? 0);
      case 'multiPressComplete': {
        const fresh = this.#countUpTo(data.totalNumberOfPressesCounted ?? 0, true);
        this.counted = 0;
        return fresh;
      }
      default:
        return 0;
    }
  }

  #countUpTo(total, finished = false) {
    // A lower running total means a new turn started and we missed the end of the last one.
    const restarted = !finished && total < this.counted;
    const fresh = Math.max(0, restarted ? total : total - this.counted);
    this.counted = total;
    return fresh;
  }
}

module.exports = { PressCounter, QUIET_MS };
