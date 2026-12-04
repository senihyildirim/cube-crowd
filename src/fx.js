// 2D overlay effects drawn above the 3D canvas: the sparkle when a bus drives
// off, and win confetti.

import { COLORS } from './config.js';

export class Fx {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 360;
    this.height = 640;
    this.dpr = 1;
    this.sparks = [];
    this.confettiBits = [];
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  local(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  // A ring of sparks in the bus colour.
  burst(clientX, clientY, css) {
    const { x, y } = this.local(clientX, clientY);
    const unit = this.width / 36;
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
      const speed = unit * (7 + Math.random() * 8);
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: unit * (0.3 + Math.random() * 0.35),
        css: i % 3 === 0 ? '#ffffff' : css,
        life: 0,
        ttl: 0.4 + Math.random() * 0.25,
      });
    }
  }

  confetti() {
    const palette = Object.values(COLORS);
    const unit = this.width / 36;
    for (let i = 0; i < 150; i++) {
      this.confettiBits.push({
        x: this.width * (0.1 + Math.random() * 0.8),
        y: -Math.random() * this.height * 0.25,
        vx: (Math.random() - 0.5) * unit * 14,
        vy: unit * (8 + Math.random() * 18),
        w: unit * (0.6 + Math.random() * 0.7),
        h: unit * (0.35 + Math.random() * 0.4),
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 12,
        sway: Math.random() * Math.PI * 2,
        css: palette[i % palette.length],
        life: 0,
        ttl: 2.6 + Math.random() * 1.2,
      });
    }
  }

  clear() {
    this.sparks = [];
    this.confettiBits = [];
  }

  update(dt) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const unit = this.width / 36;

    if (this.sparks.length) {
      this.sparks = this.sparks.filter((s) => (s.life += dt) < s.ttl);
      for (const s of this.sparks) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.9;
        s.vy *= 0.9;
        const k = s.life / s.ttl;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = s.css;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * (1 - k * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (this.confettiBits.length) {
      this.confettiBits = this.confettiBits.filter((c) => (c.life += dt) < c.ttl && c.y < this.height + 40);
      for (const c of this.confettiBits) {
        c.sway += dt * 4;
        c.x += (c.vx + Math.sin(c.sway) * unit * 3) * dt;
        c.y += c.vy * dt;
        c.vx *= 0.985;
        c.rot += c.spin * dt;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (c.ttl - c.life) * 2);
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.scale(1, Math.cos(c.sway * 1.3));
        ctx.fillStyle = c.css;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.restore();
      }
    }
  }
}
