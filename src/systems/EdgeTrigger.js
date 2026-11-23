// src/systems/EdgeTrigger.js
// Turns a "held" signal into a one-shot press: fires once when the signal goes false → true.

/**
 * A press detector for inputs that read as "held" every frame (a keyboard key, a stick pushed past
 * its threshold). Menus that act on "held" repeat the action for as long as it stays held, so a stuck
 * key or a stick that doesn't rest at centre fires forever.
 */
export class EdgeTrigger {
    /** @param {boolean} [startHeld=true]  Treat the input as already held, so it must be released before it can fire. */
    constructor(startHeld = true) { this.held = startHeld; }

    /**
     * Call once per frame.
     * @param {boolean} held  Whether the input is held this frame.
     * @returns {boolean} True only on the frame it went from released to held.
     */
    update(held) {
        const fired = !!held && !this.held;
        this.held = !!held;
        return fired;
    }

    /** @param {boolean} [startHeld=true] */
    reset(startHeld = true) { this.held = startHeld; }
}
