class ShogiAudioEngine {
  private ctx: AudioContext | null = null;
  private dryClickBuffer: AudioBuffer | null = null;
  private satCurve: Float32Array<ArrayBuffer> | null = null;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.dryClickBuffer) {
      this.dryClickBuffer = this.buildWoodImpulseBuffer(this.ctx);
    }
    if (this.ctx && !this.satCurve) {
      const samples = 256;
      const ab = new ArrayBuffer(samples * 4);
      const curve = new Float32Array(ab);
      for (let i = 0; i < samples; i++) {
        const x = (i * 2) / samples - 1;
        curve[i] = ((3 + 12) * x * 20 * (Math.PI / 180)) / (Math.PI + 12 * Math.abs(x));
      }
      this.satCurve = curve;
    }
    return this.ctx;
  }

  private buildWoodImpulseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.032);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      // Ultra-sharp initial impulse + fast woody exponential tail
      const t = i / ctx.sampleRate;
      const env = Math.exp(-t / 0.0028);
      const micro = Math.sin(t * 2 * Math.PI * 3400) * 0.35;
      ch[i] = ((Math.random() * 2 - 1) * 0.85 + micro) * env;
    }
    return buf;
  }

  private fireTransientCrack(
    ctx: AudioContext,
    when: number,
    gainAmt: number,
    pitchScale: number,
  ) {
    if (!this.dryClickBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.dryClickBuffer;
    src.playbackRate.setValueAtTime(pitchScale, when);

    // Three wood formant resonators for crisp Mikurajima Tsuge strike
    const formants = [
      { freq: 2350 * pitchScale, q: 3.4, gain: 0.72 },
      { freq: 3750 * pitchScale, q: 4.1, gain: 0.58 },
      { freq: 5400 * pitchScale, q: 2.8, gain: 0.34 },
    ];

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(gainAmt, when);
    masterGain.gain.exponentialRampToValueAtTime(0.001, when + 0.035);

    const shaper = ctx.createWaveShaper();
    if (this.satCurve) shaper.curve = this.satCurve;

    shaper.connect(masterGain);
    masterGain.connect(ctx.destination);

    for (const f of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f.freq, when);
      bp.Q.setValueAtTime(f.q, when);

      const fg = ctx.createGain();
      fg.gain.setValueAtTime(f.gain, when);

      src.connect(bp);
      bp.connect(fg);
      fg.connect(shaper);
    }

    src.start(when);
  }

  /**
   * Multi-layered physical "Pachi!" (パチッ！) sound:
   * 1. Heel-strike dry wood transient
   * 2. ~9ms tip slap micro-bounce (authentic pro snap double-transient)
   * 3. Kaya wood slab modal rings
   * 4. Underside Heso cavity acoustic bloom
   */
  playKomaSnap(heavy = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;
    const pitchScale = (heavy ? 0.9 : 1.04) * jitter;

    // 1. Heel contact transient
    this.fireTransientCrack(ctx, now, heavy ? 0.95 : 0.78, pitchScale);

    // 2. Crisp tip-slap micro-rebound (~9ms later -> signature "Pa-CHI!" snap)
    const bounceDelay = 0.0085 + Math.random() * 0.0035;
    this.fireTransientCrack(ctx, now + bounceDelay, heavy ? 0.56 : 0.44, pitchScale * 1.14);

    // 3. Kaya slab modal plate resonances
    const modes = [
      { f0: 475 * pitchScale, f1: 310 * pitchScale, dur: 0.042, amp: heavy ? 0.24 : 0.18 },
      { f0: 885 * pitchScale, f1: 620 * pitchScale, dur: 0.028, amp: heavy ? 0.17 : 0.14 },
      { f0: 1460 * pitchScale, f1: 1120 * pitchScale, dur: 0.018, amp: 0.1 },
    ];
    for (const m of modes) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(m.f0, now);
      osc.frequency.exponentialRampToValueAtTime(m.f1, now + m.dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(m.amp, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + m.dur);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + m.dur + 0.006);
    }

    // 4. Heso (underside pyramid cavity) warm low resonance
    const hesoLP = ctx.createBiquadFilter();
    hesoLP.type = 'lowpass';
    hesoLP.frequency.setValueAtTime(380, now);

    const hesoOsc = ctx.createOscillator();
    hesoOsc.type = 'sine';
    hesoOsc.frequency.setValueAtTime(heavy ? 136 : 152, now);
    hesoOsc.frequency.exponentialRampToValueAtTime(heavy ? 82 : 94, now + 0.095);

    const hesoGain = ctx.createGain();
    hesoGain.gain.setValueAtTime(heavy ? 0.36 : 0.25, now);
    hesoGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.115);

    hesoOsc.connect(hesoLP);
    hesoLP.connect(hesoGain);
    hesoGain.connect(ctx.destination);
    hesoOsc.start(now);
    hesoOsc.stop(now + 0.125);
  }

  /** Subtle wood pick-up tap when selecting a piece */
  playSelectTap() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.fireTransientCrack(ctx, now, 0.2, 1.25);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(490, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.024);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  /** Soft wooden clack when captured piece lands on Komadai */
  playKomadaiPlace() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + 0.04;
    this.fireTransientCrack(ctx, now, 0.32, 0.92);
  }

  /** Dignified resonant chime when delivering Check (王手) */
  playCheckWarning() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + 0.09;
    const freqs = [587.33, 880];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.045);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.085, now + idx * 0.045);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.45 + idx * 0.05);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + 0.55);
    });
  }

  /** Ceremonial Japanese harmonic chord on Victory / Checkmate */
  playEndgameChord() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + 0.14;
    const notes = [293.66, 440.0, 523.25, 659.25];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.075, now + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 1.2 + i * 0.1);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + 1.4);
    });
  }
}

export const shogiAudio = new ShogiAudioEngine();
