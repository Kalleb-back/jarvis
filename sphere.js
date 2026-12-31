// sphere.js — the circuit sphere from the desktop JARVIS, drawn on a canvas.
//
// Same idea as gui/circuit_sphere.py: circuit traces that turn at right angles
// wrapped round a globe, faint orbit rings, a few long chords, and a bright
// core inside three spinning orbits. The spin follows the state; the core and
// the signals on the traces follow the voice.

function rng(seed) {                    // small seeded generator: same sphere every time
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
const sph = (lat, lon, rad = 1) => [rad * Math.cos(lat) * Math.cos(lon), rad * Math.sin(lat), rad * Math.cos(lat) * Math.sin(lon)];

const TILT = (16 * Math.PI) / 180;
const CAM = 4.5;
const LEVELS = 4;

export class Sphere {
  constructor(canvas) {
    this.cv = canvas;
    this.g = canvas.getContext("2d");
    const r = rng(57);
    this.pts = []; this.segs = []; this.nodes = []; this.traces = [];
    for (let c = 0; c < 26; c++) {
      const cLat = Math.asin(r() * 1.84 - 0.92), cLon = r() * 2 * Math.PI;
      const n = 3 + Math.floor(r() * 4);
      for (let k = 0; k < n; k++) {
        let lat = Math.max(-1.3, Math.min(1.3, cLat + gauss(r) * 0.16));
        let lon = cLon + gauss(r) * 0.22;
        const rad = 0.95 + r() * 0.05;
        let alongLon = r() < 0.5, sign = r() < 0.5 ? 1 : -1;
        const first = this.pts.length;
        this.pts.push(sph(lat, lon, rad)); this.nodes.push(first);
        const steps = 3 + Math.floor(r() * 5);
        for (let s = 0; s < steps; s++) {
          const len = 0.035 + r() * 0.075;
          if (alongLon) lon += (sign * len) / Math.max(0.3, Math.cos(lat));
          else lat = Math.max(-1.35, Math.min(1.35, lat + sign * len));
          this.segs.push(this.pts.length - 1);
          this.pts.push(sph(lat, lon, rad));
          if (r() < 0.7) {
            alongLon = !alongLon; sign = r() < 0.5 ? 1 : -1;
            if (r() < 0.35) this.nodes.push(this.pts.length - 1);
          }
        }
        this.nodes.push(this.pts.length - 1);
        this.traces.push([first, this.pts.length - 1]);
      }
    }
    this.chords = [];
    for (let i = 0; i < 7; i++) {
      this.chords.push([sph(Math.asin(r() * 2 - 1), r() * 2 * Math.PI, 1.02),
                        sph(Math.asin(r() * 2 - 1), r() * 2 * Math.PI, 1.02)]);
    }
    this.ring = [];
    for (let i = 0; i < 96; i++) { const t = (i / 96) * 2 * Math.PI; this.ring.push([Math.cos(t), 0, Math.sin(t)]); }
    // radius, tilt X, tilt Z, spin factor, alpha
    this.orbits = [[1, 0, 0, 0, 0.1], [1, 1.1, 0.25, 1, 0.09], [0.99, -0.75, 1.05, -0.6, 0.08],
                   [0.78, 0.35, -0.55, 0.8, 0.07], [1.1, 1.45, 0.6, -0.35, 0.1]];
    this.signals = Array.from({ length: 14 }, () => [Math.floor(r() * this.traces.length), r(), 0.25 + r() * 0.35]);
    this.r = r;
    this.spin = 0; this.atom = 0; this.activity = 0;
    this.state = "idle";       // idle | listening | thinking | speaking | off
    this.level = 0;
    this.color = [0, 212, 255];
    this.accent = [255, 107, 0];
  }

  step(dt) {
    dt = Math.min(0.1, Math.max(0, dt));
    const s = this.state;
    const off = s === "off", think = s === "thinking", speak = s === "speaking";
    this.spin += dt * (off ? 0.05 : 0.12 + (think ? 0.3 : 0) + (speak ? 0.14 : 0));
    this.atom += dt * (off ? 0.4 : 1.2 + (think ? 1.6 : 0) + (speak ? 0.8 : 0));
    const target = off ? 0 : speak || think ? 1 : 0.35;
    this.activity += (target - this.activity) * Math.min(1, dt * 3);
    for (const sg of this.signals) {
      sg[1] += dt * sg[2] * (0.4 + 1.6 * this.activity);
      if (sg[1] >= 1) { sg[0] = Math.floor(this.r() * this.traces.length); sg[1] = 0; }
    }
  }

  draw(cx, cy, R, name) {
    const g = this.g, W = this.cv.width, H = this.cv.height;
    g.clearRect(0, 0, W, H);
    const amp = Math.max(0, Math.min(1, this.level)), act = this.activity;
    const [mr, mg, mb] = this.color;
    const line = [Math.round(mr + (216 - mr) * 0.55), Math.round(mg + (248 - mg) * 0.55), Math.round(mb + (255 - mb) * 0.55)];
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    const glow = 0.85 + 0.35 * amp;

    // rotation: Y by spin, then the camera tilt about X
    const cs = Math.cos(this.spin), sn = Math.sin(this.spin), ct = Math.cos(TILT), st = Math.sin(TILT);
    const view = (p) => {
      const x = p[0] * cs + p[2] * sn, z0 = -p[0] * sn + p[2] * cs;
      const y = p[1] * ct - z0 * st, z = p[1] * st + z0 * ct;
      return [x, y, z];
    };
    const proj = (v) => { const s = CAM / (CAM - v[2]); return [cx + v[0] * s * R, cy - v[1] * s * R, v[2]]; };
    const depth = (z, front, back) => { const k = Math.max(0, Math.min(1, (z + 1) / 2)); return back + (front - back) * k ** 1.4; };

    const bucketed = (segs, col, width, minA = 0) => {
      let top = 0;
      for (const s of segs) if (s[4] > top) top = s[4];
      if (top < 0.003) return;
      const b = Array.from({ length: LEVELS }, () => []);
      for (const s of segs) if (s[4] >= minA) b[Math.min(LEVELS - 1, Math.floor((s[4] / top) * LEVELS))].push(s);
      g.lineWidth = width; g.lineCap = "round";
      b.forEach((list, k) => {
        if (!list.length) return;
        g.strokeStyle = rgba(col, (top * (k + 1)) / LEVELS);
        g.beginPath();
        for (const s of list) { g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); }
        g.stroke();
      });
    };

    // halo
    const halo = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.25);
    halo.addColorStop(0, rgba(this.color, 0.1 + 0.06 * amp));
    halo.addColorStop(0.6, rgba(this.color, 0.035));
    halo.addColorStop(1, rgba(this.color, 0));
    g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, R * 1.25, 0, 7); g.fill();

    // orbit rings
    const rot = (p, tx, tz, a) => {          // Ry(a) then Rx(tx) then Rz(tz)
      let [x, y, z] = p;
      [x, z] = [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
      [y, z] = [y * Math.cos(tx) - z * Math.sin(tx), y * Math.sin(tx) + z * Math.cos(tx)];
      [x, y] = [x * Math.cos(tz) - y * Math.sin(tz), x * Math.sin(tz) + y * Math.cos(tz)];
      return [x, y, z];
    };
    for (const [rad, tx, tz, sp, a] of this.orbits) {
      const P = this.ring.map((p) => proj(view(rot([p[0] * rad, 0, p[2] * rad], tx, tz, this.spin * 3 * sp))));
      const segs = P.map((p, i) => { const q = P[(i + 1) % P.length]; return [p[0], p[1], q[0], q[1], depth((p[2] + q[2]) / 2, a * glow * 2.2, a * glow * 0.66)]; });
      bucketed(segs, line, 1);
    }

    // chords
    bucketed(this.chords.map(([A, B]) => { const p = proj(view(A)), q = proj(view(B)); return [p[0], p[1], q[0], q[1], depth((p[2] + q[2]) / 2, 0.22, 0.08) * glow]; }), line, 0.9);

    // traces
    const P = this.pts.map((p) => proj(view(p)));
    bucketed(this.segs.map((i) => { const p = P[i], q = P[i + 1]; return [p[0], p[1], q[0], q[1], depth((p[2] + q[2]) / 2, 0.62, 0.08) * glow]; }), line, 1.1, 0.11);

    // junction dots
    const dot = Math.max(1, R * 0.0065);
    for (const i of this.nodes) {
      const p = P[i], a = depth(p[2], 0.85, 0.05) * glow;
      if (a <= 0.12) continue;
      g.fillStyle = `rgba(216,248,255,${a.toFixed(3)})`;
      g.fillRect(p[0] - dot, p[1] - dot, dot * 2, dot * 2);
    }

    // signals along the traces
    const live = this.state === "speaking";
    const sig = live ? this.accent : line;
    const nOn = Math.floor(4 + 10 * act);
    for (const [idx, prog] of this.signals.slice(0, nOn)) {
      const [first, last] = this.traces[idx];
      const n = last - first, f = prog * n, i = first + Math.min(n - 1, Math.floor(f)), t = f - Math.floor(f);
      const p = P[i], q = P[i + 1];
      if (p[2] < -0.2) continue;
      const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t;
      const a = (0.35 + 0.65 * Math.max(0, p[2])) * (0.5 + 0.5 * act), rr = R * (0.022 + 0.012 * amp);
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.35, rgba(sig, a * 0.7)); gr.addColorStop(1, rgba(sig, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
    }

    // the core
    const cr = R * (0.16 + 0.05 * amp);
    const heart = g.createRadialGradient(cx, cy, 0, cx, cy, cr * 1.9);
    heart.addColorStop(0, "rgba(255,255,255,0.95)");
    heart.addColorStop(0.18, rgba([Math.round(mr * 0.4 + 153), Math.round(mg * 0.4 + 153), Math.round(mb * 0.4 + 153)], 0.75));
    heart.addColorStop(0.5, rgba(this.color, 0.22 + 0.2 * amp));
    heart.addColorStop(1, rgba(this.color, 0));
    g.fillStyle = heart; g.beginPath(); g.arc(cx, cy, cr * 1.9, 0, 7); g.fill();

    const atomCol = live ? [Math.round(this.accent[0] * 0.5 + 108), Math.round(this.accent[1] * 0.5 + 124), Math.round(this.accent[2] * 0.5 + 127)] : line;
    const tiltOnly = (p) => { const y = p[1] * ct - p[2] * st, z = p[1] * st + p[2] * ct; return [p[0], y, z]; };
    [[0.22, 0], [0.22, 1.05], [0.22, 2.09]].forEach(([tx, tz], k) => {
      const rad = 0.24 + 0.02 * k;
      const Q = this.ring.map((p) => proj(tiltOnly(rot([p[0] * rad, 0, p[2] * rad], tx, tz, this.atom * (1 + 0.25 * k)))));
      const segs = Q.map((p, i) => { const q = Q[(i + 1) % Q.length]; return [p[0], p[1], q[0], q[1], depth((p[2] + q[2]) / 2, 0.55 + 0.3 * amp, 0.17 + 0.09 * amp)]; });
      bucketed(segs, atomCol, 1.2);
      const e = Q[0], er = R * 0.012 * (1.2 + 0.5 * e[2]);
      g.fillStyle = `rgba(255,255,255,${0.6 + 0.35 * Math.max(0, e[2])})`;
      g.beginPath(); g.arc(e[0], e[1], Math.max(1, er), 0, 7); g.fill();
    });

    if (name) {
      const px = Math.max(11, Math.round(R * 0.11));
      g.font = `300 ${px}px "Segoe UI", system-ui, -apple-system, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "top";
      if ("letterSpacing" in g) g.letterSpacing = `${Math.max(2, Math.round(R * 0.035))}px`;
      g.fillStyle = `rgba(216,248,255,${0.78 + 0.2 * Math.min(1, amp * 2)})`;
      g.fillText(name, cx, cy + R * 1.15);
    }
  }
}
