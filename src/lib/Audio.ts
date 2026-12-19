class AudioManager {
  private ctx: AudioContext | null = null;
  private enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playAsync(fn: (ctx: AudioContext) => void) {
    if (!this.enabled || typeof window === 'undefined') return;
    window.setTimeout(() => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      try {
        fn(ctx);
      } catch {}
    }, 0);
  }

  init(enabled: boolean) {
    this.enabled = enabled;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (enabled) {
      this.playAsync(() => {});
    }
  }

  unlock() {
    if (!this.enabled) return;
    this.ensureContext();
  }

  // Soft crisp UI click (never blocks screen transitions)
  playTap() {
    this.playAsync((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(560, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.035);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.046);
    });
  }

  // Tactile pop + smooth ascending whoosh synced to the snake arrow straightening out & escaping
  playPop() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;

      // Crisp release pop
      const pop = ctx.createOscillator();
      const popGain = ctx.createGain();
      pop.type = 'triangle';
      pop.frequency.setValueAtTime(340, now);
      pop.frequency.exponentialRampToValueAtTime(720, now + 0.075);
      popGain.gain.setValueAtTime(0.001, now);
      popGain.gain.linearRampToValueAtTime(0.18, now + 0.012);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      pop.connect(popGain);
      popGain.connect(ctx.destination);
      pop.start(now);
      pop.stop(now + 0.1);

      // Soft airy glide matching the arrow straightening out and exiting
      const glide = ctx.createOscillator();
      const glideGain = ctx.createGain();
      glide.type = 'sine';
      glide.frequency.setValueAtTime(480, now + 0.03);
      glide.frequency.exponentialRampToValueAtTime(1060, now + 0.36);
      glideGain.gain.setValueAtTime(0.001, now + 0.03);
      glideGain.gain.linearRampToValueAtTime(0.095, now + 0.09);
      glideGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      glide.connect(glideGain);
      glideGain.connect(ctx.destination);
      glide.start(now + 0.03);
      glide.stop(now + 0.4);
    } catch {}
  }

  // Clean wooden peg click synced directly to the wheel slice dividers (never blocks RAF)
  playTick() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.022);
      gain.gain.setValueAtTime(0.095, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.032);
    } catch {}
  }

  // Double soft thud matching the blocked arrow horizontal shake (0.24s)
  playError() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [0, 0.085].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + offset;
        osc.frequency.setValueAtTime(idx === 0 ? 190 : 155, t);
        osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 125 : 95, t + 0.075);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.09);
      });
    } catch {}
  }

  // Sparkling gold chime for coins, rewards & purchases
  playCoin() {
    this.playAsync((ctx) => {
      const now = ctx.currentTime;
      const notes = [987.77, 1318.51, 1567.98]; // B5, E6, G6
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.13, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.25);
      });
    });
  }

  // Joyful ascending chord fanfare for level clear
  playWin() {
    this.playAsync((ctx) => {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.085;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18, t + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.44);
      });
    });
  }
}

export const audio = new AudioManager();
