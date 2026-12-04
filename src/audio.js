// Tiny synthesized sound effects (WebAudio). No audio files.

const POP_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26];

export class Sfx {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.lastPop = 0;
  }

  // Browsers only allow audio after a user gesture; call this from one.
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  ready() {
    return this.enabled && this.ctx && this.ctx.state === 'running';
  }

  tone({ freq, to = freq, dur = 0.12, type = 'sine', gain = 0.2, delay = 0 }) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noiseBuffer() {
    if (!this.noise) {
      const length = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  // One person lands in a seat; the pitch climbs as the bus fills. Landings
  // closer together than a few hundredths of a second share one pop.
  pop(index) {
    if (!this.ready() || this.ctx.currentTime - this.lastPop < 0.035) return;
    this.lastPop = this.ctx.currentTime;
    const semis = POP_SCALE[Math.min(index, POP_SCALE.length - 1)];
    const freq = 523.25 * 2 ** (semis / 12);
    this.tone({ freq, to: freq * 1.25, dur: 0.09, type: 'triangle', gain: 0.2 });
  }

  thud() {
    this.tone({ freq: 150, to: 85, dur: 0.12, type: 'sine', gain: 0.24 });
  }

  // A block lets go and its crowd pours out.
  whoosh() {
    if (!this.ready()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(600, t);
    filter.frequency.exponentialRampToValueAtTime(2600, t + 0.26);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.22, t + 0.06);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    src.connect(filter).connect(amp).connect(this.master);
    src.start(t);
    src.stop(t + 0.34);
    this.tone({ freq: 392, to: 587, dur: 0.1, type: 'triangle', gain: 0.16 });
  }

  // A full bus toots and drives off.
  horn() {
    for (const delay of [0, 0.14]) {
      this.tone({ freq: 440, dur: 0.1, type: 'square', gain: 0.07, delay });
      this.tone({ freq: 554.37, dur: 0.1, type: 'square', gain: 0.07, delay });
    }
    this.tone({ freq: 1318.5, dur: 0.2, type: 'sine', gain: 0.14, delay: 0.3 });
    this.tone({ freq: 1975.5, dur: 0.26, type: 'sine', gain: 0.09, delay: 0.33 });
  }

  // The waiting area is getting full.
  warn() {
    this.tone({ freq: 880, to: 660, dur: 0.14, type: 'triangle', gain: 0.16 });
  }

  click() {
    this.tone({ freq: 660, to: 880, dur: 0.07, type: 'triangle', gain: 0.18 });
  }

  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
      this.tone({ freq, dur: 0.28, type: 'triangle', gain: 0.24, delay: i * 0.09 });
    });
  }

  lose() {
    [392, 330, 262, 196].forEach((freq, i) => {
      this.tone({ freq, to: freq * 0.94, dur: 0.3, type: 'sine', gain: 0.24, delay: i * 0.14 });
    });
  }
}
