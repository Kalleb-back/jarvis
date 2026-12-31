// audio.js — the microphone in (16 kHz PCM for Gemini) and the voice out (24 kHz PCM).
//
// iPhone notes: the AudioContext must be created from a tap, and Safari picks
// its own sample rate (usually 48 kHz), so both directions are resampled here.

export class Audio {
  constructor() {
    this.ctx = null;
    this.onChunk = null;       // (Int16Array 1600 samples = 100 ms at 16 kHz) => void
    this.micLevel = 0;
    this.outLevel = 0;
    this._acc = [];
    this._accLen = 0;
    this._next = 0;
    this._sources = new Set();
  }

  async start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    await this.ctx.resume();

    this.outGain = this.ctx.createGain();
    this.outAnalyser = this.ctx.createAnalyser();
    this.outAnalyser.fftSize = 512;
    this.outGain.connect(this.outAnalyser);
    this.outAnalyser.connect(this.ctx.destination);
    this._outBuf = new Float32Array(this.outAnalyser.fftSize);

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const src = this.ctx.createMediaStreamSource(this.stream);
    await this.ctx.audioWorklet.addModule("worklet.js");
    const node = new AudioWorkletNode(this.ctx, "capture");
    const silent = this.ctx.createGain();
    silent.gain.value = 0;                      // keep the graph pulling, play nothing
    src.connect(node);
    node.connect(silent);
    silent.connect(this.ctx.destination);
    const ratio = this.ctx.sampleRate / 16000;
    let carry = 0;
    node.port.onmessage = (e) => {
      const x = e.data;
      let peak = 0;
      // average-and-decimate down to 16 kHz
      const out = [];
      let pos = carry;
      while (pos + ratio <= x.length) {
        let s = 0, n = 0;
        for (let i = Math.floor(pos); i < Math.floor(pos + ratio); i++) { s += x[i]; n++; }
        const v = n ? s / n : 0;
        out.push(v);
        const a = Math.abs(v); if (a > peak) peak = a;
        pos += ratio;
      }
      carry = pos - x.length;
      this.micLevel = this.micLevel * 0.8 + Math.min(1, peak * 3) * 0.2;
      for (const v of out) {
        const c = Math.max(-1, Math.min(1, v));
        this._acc.push(c < 0 ? c * 0x8000 : c * 0x7fff);
      }
      while (this._acc.length >= 1600) {
        const chunk = Int16Array.from(this._acc.splice(0, 1600));
        this.onChunk?.(chunk);
      }
    };
  }

  /** Queue a piece of the assistant's voice (Int16, 24 kHz). */
  play(int16) {
    if (!this.ctx) return;
    const f = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) f[i] = int16[i] / 32768;
    const buf = this.ctx.createBuffer(1, f.length, 24000);
    buf.copyToChannel(f, 0);
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.connect(this.outGain);
    const t = Math.max(this.ctx.currentTime + 0.03, this._next);
    s.start(t);
    this._next = t + buf.duration;
    this._sources.add(s);
    s.onended = () => this._sources.delete(s);
  }

  /** True while the voice is still playing (plus a short tail for the room's echo). */
  get speaking() {
    return !!this.ctx && this._next + 0.35 > this.ctx.currentTime;
  }

  stopPlayback() {
    for (const s of this._sources) { try { s.stop(); } catch {} }
    this._sources.clear();
    this._next = 0;
  }

  levels() {
    if (this.outAnalyser) {
      this.outAnalyser.getFloatTimeDomainData(this._outBuf);
      let p = 0;
      for (const v of this._outBuf) { const a = Math.abs(v); if (a > p) p = a; }
      this.outLevel = this.outLevel * 0.7 + Math.min(1, p * 2) * 0.3;
    }
    return { mic: this.micLevel, out: this.outLevel };
  }

  async stop() {
    this.stopPlayback();
    this.stream?.getTracks().forEach((t) => t.stop());
    try { await this.ctx?.close(); } catch {}
    this.ctx = null;
  }
}
