import type { AudioCueSpec } from "../contracts/ir";

export class WebAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private active = new Map<string, { gain: GainNode; src: AudioBufferSourceNode }>();
  private lastAlarm = new Map<string, boolean>();

  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;
      this.masterGain.connect(this.ctx.destination);
      if (typeof this.ctx.createMediaStreamDestination === "function") {
        this.mediaDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this.mediaDest);
      }
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** Returns an audio MediaStream suitable for muxing into MediaRecorder, or null if unavailable. */
  getRecordingStream(): MediaStream | null {
    this.unlock();
    return this.mediaDest?.stream ?? null;
  }

  update(cues: AudioCueSpec[], params: Record<string, number>, enabled: boolean): void {
    if (!enabled) {
      this.muteAll();
      return;
    }
    this.unlock();
    const ctx = this.ctx;
    const bus = this.masterGain;
    if (!ctx || !this.noiseBuf || !bus) return;

    for (const cue of cues) {
      const val = params[cue.param_id] ?? 0;
      const norm = Math.max(0, Math.min(1, (val - cue.min_val) / Math.max(cue.max_val - cue.min_val, 1e-6)));

      if (cue.kind === "tone_alarm") {
        const high = norm > 0.05;
        const prev = this.lastAlarm.get(cue.id) ?? false;
        if (high && !prev) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(cue.freq_hz ?? 880, ctx.currentTime);
          g.gain.setValueAtTime(cue.gain, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
          osc.connect(g).connect(bus);
          osc.start();
          osc.stop(ctx.currentTime + 0.46);
        }
        this.lastAlarm.set(cue.id, high);
        continue;
      }

      if (!this.active.has(cue.id)) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = cue.kind === "noise_rumble" ? "lowpass" : "bandpass";
        filter.frequency.value = cue.freq_hz ?? (cue.kind === "noise_rumble" ? 200 : 2200);
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(bus);
        src.start();
        this.active.set(cue.id, { gain, src });
      }
      const node = this.active.get(cue.id)!;
      node.gain.gain.setTargetAtTime(norm * cue.gain, ctx.currentTime, 0.08);
    }
  }

  muteAll(): void {
    if (!this.ctx) return;
    for (const node of this.active.values()) {
      node.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  dispose(): void {
    for (const node of this.active.values()) {
      try { node.src.stop(); } catch { /* noop */ }
    }
    this.active.clear();
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.masterGain = null;
    this.mediaDest = null;
  }
}
