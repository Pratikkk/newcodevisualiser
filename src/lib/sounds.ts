// Lightweight Web Audio sound engine for execution feedback.
// All sounds are synthesized on the fly (no audio assets), so they are instant
// and work offline. The AudioContext is created lazily on first play, which
// always happens after a user gesture (Visualize / step buttons).

export type SoundName =
  | "tick" // generic step
  | "back" // stepping backwards
  | "decision" // branch evaluated
  | "change" // a variable value changed
  | "break" // jumped out of a loop
  | "continue" // skipped to next iteration
  | "print" // console output produced
  | "call" // entered a function
  | "return" // returned from a function
  | "finish" // program finished successfully
  | "error"; // runtime error

class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private lastAt = new Map<SoundName, number>();

  setEnabled(v: boolean) {
    this.enabled = v;
    if (v) this.ensure();
  }

  get isEnabled() {
    return this.enabled;
  }

  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  play(name: SoundName) {
    if (!this.enabled) return;
    // avoid machine-gun repeats of the same sound at very high playback speeds
    const now = performance.now();
    const last = this.lastAt.get(name) ?? 0;
    if (now - last < 40) return;
    this.lastAt.set(name, now);

    const ctx = this.ensure();
    if (!ctx) return;
    // Note: we schedule even if the context is still "suspended" — resume() is
    // async, so bailing here would silently drop the very first sounds after a
    // user gesture. Scheduled events simply play once the context resumes.
    this.render(ctx, ctx.currentTime, name);
  }

  private tone(
    ctx: AudioContext,
    t0: number,
    opts: {
      freq: number;
      freqEnd?: number;
      dur: number;
      type?: OscillatorType;
      gain?: number;
      delay?: number;
    },
  ) {
    const { freq, freqEnd, dur, type = "sine", gain = 0.06, delay = 0 } = opts;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const start = t0 + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (freqEnd && freqEnd > 0) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, start + dur);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  private render(ctx: AudioContext, t: number, name: SoundName) {
    switch (name) {
      case "tick":
        this.tone(ctx, t, { freq: 660, freqEnd: 540, dur: 0.05, gain: 0.045 });
        break;
      case "back":
        this.tone(ctx, t, { freq: 430, freqEnd: 360, dur: 0.05, gain: 0.04 });
        break;
      case "decision":
        this.tone(ctx, t, { freq: 880, dur: 0.06, type: "triangle", gain: 0.05 });
        break;
      case "change": // rising blip: something got a new value
        this.tone(ctx, t, { freq: 520, freqEnd: 940, dur: 0.11, gain: 0.07 });
        break;
      case "break": // descending zap: jumped out of the loop
        this.tone(ctx, t, { freq: 620, freqEnd: 150, dur: 0.24, type: "sawtooth", gain: 0.08 });
        break;
      case "continue": // quick up-chirp: skipped ahead
        this.tone(ctx, t, { freq: 480, freqEnd: 960, dur: 0.09, type: "triangle", gain: 0.05 });
        break;
      case "print":
        this.tone(ctx, t, { freq: 780, dur: 0.06, type: "triangle", gain: 0.06 });
        this.tone(ctx, t, { freq: 1040, dur: 0.05, gain: 0.04, delay: 0.06 });
        break;
      case "call": // sweep up: descending into a function
        this.tone(ctx, t, { freq: 320, freqEnd: 660, dur: 0.13, gain: 0.06 });
        break;
      case "return": // sweep down: coming back
        this.tone(ctx, t, { freq: 660, freqEnd: 320, dur: 0.13, gain: 0.06 });
        break;
      case "finish": // little major arpeggio: program finished
        this.tone(ctx, t, { freq: 523.25, dur: 0.16, gain: 0.07 });
        this.tone(ctx, t, { freq: 659.25, dur: 0.16, gain: 0.07, delay: 0.09 });
        this.tone(ctx, t, { freq: 783.99, dur: 0.2, gain: 0.07, delay: 0.18 });
        this.tone(ctx, t, { freq: 1046.5, dur: 0.24, gain: 0.05, delay: 0.27 });
        break;
      case "error": // low buzz: runtime error
        this.tone(ctx, t, { freq: 140, dur: 0.28, type: "square", gain: 0.07 });
        this.tone(ctx, t, { freq: 112, dur: 0.22, type: "square", gain: 0.05, delay: 0.1 });
        break;
    }
  }
}

export const sfx = new SoundEngine();

// ---------------------------------------------------------------------------
// Decide which sound a step deserves, based on what changed since the previous
// step. `prev` may be null (e.g. first step / landed via jump).
// ---------------------------------------------------------------------------
export function classifyStepSound(
  prev: { vars: { name: string; value: string; scope: string }[]; stack?: { fn: string; args: string }[] } | null,
  cur: { nodeId: string; desc: string; output?: string; error?: string; vars: { name: string; value: string; scope: string }[]; stack?: { fn: string; args: string }[] },
  nodeKind?: string,
): SoundName {
  if (cur.error) return "error";
  if (cur.nodeId === "__end__") return "finish";

  const desc = cur.desc;
  if (desc === "break out of loop") return "break";
  if (desc === "continue to next iteration") return "continue";
  if (desc.startsWith("return")) return "return";
  if (cur.output != null || desc.startsWith("print")) return "print";

  // entered a deeper stack frame → function call
  if (prev && prev.stack && cur.stack && cur.stack.length > prev.stack.length) return "call";

  // any variable value changed (assignment, compound assign, declare, update)
  if (prev && varsChanged(prev.vars, cur.vars)) return "change";

  if (nodeKind === "decision") return "decision";
  return "tick";
}

function varsChanged(
  a: { name: string; value: string; scope: string }[],
  b: { name: string; value: string; scope: string }[],
): boolean {
  if (a.length !== b.length) return true; // a variable was declared/removed
  for (let i = 0; i < a.length; i++) {
    if (a[i].name !== b[i].name || a[i].value !== b[i].value || a[i].scope !== b[i].scope) return true;
  }
  return false;
}
