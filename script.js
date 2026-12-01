/* =========================================================
   ARSALAN VISUALZ — script.js  (v3)
   Hero: the name is made of ~6k particles that gather out of
   drifting embers, scatter around the cursor and glitch now and then.
   Vanilla JS + GSAP + Lenis (CDN). Degrades without them.
   ========================================================= */
(() => {
  'use strict';

  /* ---------- helpers ---------- */
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const rng = (seed) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const debounce = (fn, ms = 150) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };
  const sectionProgress = (el) => {
    const r = el.getBoundingClientRect();
    const range = r.height - window.innerHeight;
    return range > 0 ? clamp(-r.top / range) : clamp(-r.top / window.innerHeight);
  };

  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MOBILE = () => matchMedia('(max-width: 767px)').matches;
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const HAS_GSAP = typeof window.gsap !== 'undefined';
  const HAS_LENIS = typeof window.Lenis !== 'undefined';

  const html = document.documentElement;
  html.classList.add('js');
  html.classList.add(FINE ? 'has-cursor' : 'no-cursor');


  /* =========================================================
     HERO — particle name
     ========================================================= */
  // touchId: the finger that started on the hero name (only that finger plays with the particles)
  const pointer = { x: -9999, y: -9999, active: false, touchId: null };
  let releaseT = 0;
  const track = (e) => {
    if (e.pointerType !== 'mouse' && e.pointerId !== pointer.touchId) return; // a finger scrolling the page
    clearTimeout(releaseT);
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true;
  };
  window.addEventListener('pointermove', track, { passive: true });
  window.addEventListener('pointerdown', track, { passive: true });
  const release = () => { pointer.active = false; pointer.x = pointer.y = -9999; };
  document.addEventListener('pointerleave', release);
  // on touch screens the "cursor" only exists while that finger is down
  const touchRelease = (e) => {
    if (e.pointerType === 'mouse' || e.pointerId !== pointer.touchId) return;
    pointer.touchId = null;
    clearTimeout(releaseT); releaseT = setTimeout(release, 250);
  };
  window.addEventListener('pointerup', touchRelease, { passive: true });
  window.addEventListener('pointercancel', touchRelease, { passive: true });

  class ParticleName {
    constructor(hero) {
      this.hero = hero;
      this.canvas = $('.hero__canvas', hero);
      this.ctx = this.canvas.getContext('2d');
      this.space = $('.hero__space', hero);
      this.parts = [];
      this.embers = [];
      this.r = rng(4242);
      this.t0 = null;
      this.visible = true;
      this.glitch = { until: 0, next: 3.2, bands: [] };
      this.ready = false;    // set once the font + logo have loaded
      this.pending = false;  // a build was asked for while the box had no size yet
      this.boxW = 0;
      new IntersectionObserver(([en]) => { this.visible = en.isIntersecting; }).observe(hero);

      // the particles trace the logo artwork (falls back to the name in Anton if it can't load)
      this.logo = new Image();
      this.logo.decoding = 'async';
      this.logo.src = 'assets/brand/logo.png';
      this.logoReady = (this.logo.decode ? this.logo.decode() : Promise.resolve()).then(() => true, () => false);

      // rebuild when the logo box gets its real size (it can be 0×0 while the page is still laying out)
      if ('ResizeObserver' in window) {
        const rebuild = debounce(() => this.build(), 120);
        new ResizeObserver(([en]) => {
          const w = en.contentRect.width;
          if (!this.ready || w < 4) return;
          if (this.pending || Math.abs(w - this.boxW) > 1) rebuild();
        }).observe(this.space);
      }

      // touch zone over the name: a finger that lands here plays with the particles instead of
      // scrolling the page (touch-action: none). Fingers anywhere else scroll as normal.
      this.hit = document.createElement('span');
      this.hit.className = 'hero__hit';
      this.hit.setAttribute('aria-hidden', 'true');
      this.space.appendChild(this.hit);
      // capture phase: mark the finger before the window listener reads it
      this.hit.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') pointer.touchId = e.pointerId; }, { capture: true });

      // click / tap: a shockwave blows the logo apart, then it pulls itself back together
      // (mouse: anywhere in the hero; touch: only on the name, so scrolling never sets it off)
      hero.addEventListener('pointerdown', (e) => {
        if (REDUCED || !this.parts.length || e.target.closest('a, button')) return;
        if (e.pointerType !== 'mouse' && e.target !== this.hit) return;
        const cr = this.canvas.getBoundingClientRect();
        this.blast(e.clientX - cr.left, e.clientY - cr.top);
      });
    }

    blast(x, y) {
      const R = MOBILE() ? 200 : 320;
      for (const p of this.parts) {
        const dx = p.x - x, dy = p.y - y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d > R) continue;
        const f = (1 - d / R) * (14 + p.s * 10);
        p.vx += (dx / d) * f + (this.r() - 0.5) * 3;
        p.vy += (dy / d) * f + (this.r() - 0.5) * 3;
      }
    }

    build() {
      const hr = this.hero.getBoundingClientRect();
      const sr = this.space.getBoundingClientRect();
      // not laid out yet: wait for the ResizeObserver to call again with a real size
      if (sr.width < 4 || sr.height < 4 || hr.width < 4) { this.pending = true; return; }
      this.pending = false;
      this.boxW = sr.width;
      const mobile = MOBILE();
      this.dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
      this.w = hr.width; this.h = hr.height;
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // text box inside the hero
      const box = { x: sr.left - hr.left, y: sr.top - hr.top, w: sr.width, h: sr.height };
      const off = document.createElement('canvas');
      off.width = Math.ceil(box.w); off.height = Math.ceil(box.h);
      const oc = off.getContext('2d', { willReadFrequently: true });
      let fs; // rough letter height, sets the sampling grid
      const img = this.logo;
      if (img.complete && img.naturalWidth) {
        // fit the logo inside the box, centred, smoothly upscaled so the edges stay clean
        const s = Math.min(box.w / img.naturalWidth, box.h / img.naturalHeight);
        const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
        oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = 'high';
        oc.drawImage(img, (box.w - dw) / 2, (box.h - dh) / 2, dw, dh);
        fs = dh / 2.2;
        // the touch zone hugs the drawn logo, plus a little room around it for a fingertip
        this.hit.style.width = `${Math.min(box.w + 24, dw + 32)}px`;
        this.hit.style.height = `${dh + 32}px`;
      } else {
        const lines = box.w / box.h > 3.4 ? ['ARSALAN VISUALZ'] : ['ARSALAN', 'VISUALZ'];
        oc.font = '400 100px Anton';
        const widest = Math.max(...lines.map((l) => oc.measureText(l).width));
        const lh = 0.9;
        fs = Math.min((box.w * 0.96) / (widest / 100), box.h / (lines.length * lh));
        oc.font = `400 ${fs}px Anton`;
        oc.fillStyle = '#fff'; oc.textAlign = 'center'; oc.textBaseline = 'middle';
        lines.forEach((l, i) => oc.fillText(l, box.w / 2, box.h / 2 + (i - (lines.length - 1) / 2) * fs * lh + fs * 0.04));
        this.hit.style.width = `${Math.min(box.w + 24, (widest / 100) * fs + 32)}px`;
        this.hit.style.height = `${box.h + 24}px`;
      }

      const data = oc.getImageData(0, 0, off.width, off.height).data;
      const max = mobile ? 3800 : 10000;
      let step = Math.max(2, Math.round(fs / 52));
      let targets;
      for (;;) {
        targets = [];
        for (let y = 0; y < off.height; y += step) {
          for (let x = 0; x < off.width; x += step) {
            if (data[(y * off.width + x) * 4 + 3] > 128) targets.push([box.x + x, box.y + y]);
          }
        }
        if (targets.length <= max || step > 12) break;
        step++;
      }
      this.size = Math.max(1, step * 0.6);
      // shuffle so particles fly to random letters
      for (let i = targets.length - 1; i > 0; i--) { const j = (this.r() * (i + 1)) | 0; [targets[i], targets[j]] = [targets[j], targets[i]]; }

      const r = this.r;
      const fresh = !this.parts.length;
      const next = [];
      targets.forEach(([tx, ty], i) => {
        const p = this.parts[i] || {
          x: r() * this.w, y: r() * this.h, vx: 0, vy: 0,
          red: r() < 0.06, s: 0.75 + r() * 0.5, ph: r() * 6.28, a: 0,
        };
        p.tx = tx; p.ty = ty;
        next.push(p);
      });
      this.parts = next;
      this.box = box;

      if (!this.embers.length) {
        this.embers = Array.from({ length: mobile ? 50 : 110 }, () => ({ x: r(), y: r(), z: r(), v: 0.006 + r() * 0.02, ph: r() * 6.28 }));
      }
      if (fresh) this.t0 = null;
    }

    frame(t) {
      if (!this.visible || !this.parts.length) return;
      if (this.t0 === null) { this.t0 = t; this.lastT = t; }
      const life = t - this.t0;
      // run physics at a steady 60 steps/sec whatever the screen's frame rate (30/60/120Hz)
      this.acc = Math.min((this.acc || 0) + (t - this.lastT), 0.1);
      this.lastT = t;
      const steps = Math.max(1, Math.min(6, Math.floor(this.acc * 60)));
      this.acc = Math.max(0, this.acc - steps / 60);
      const c = this.ctx, w = this.w, h = this.h;
      c.clearRect(0, 0, w, h);

      const form = REDUCED ? 1 : smooth(0.1, 2.2, life);          // 0 → scattered, 1 → formed
      const k = 0.008 + 0.05 * form;
      const scroll = clamp(-this.hero.getBoundingClientRect().top / (h * 0.8));
      const fade = 1 - smooth(0.05, 0.9, scroll);

      // pointer in canvas space
      const cr = this.canvas.getBoundingClientRect();
      const mx = pointer.x - cr.left, my = pointer.y - cr.top;
      const R = MOBILE() ? 70 : 110, R2 = R * R;

      // glitch scheduler
      const g = this.glitch;
      if (!REDUCED && life > 2.4 && life > g.next) {
        g.until = life + 0.16 + this.r() * 0.12;
        g.next = life + 3 + this.r() * 3.5;
        const by = this.box.y, bh = this.box.h;
        g.bands = Array.from({ length: 2 + ((this.r() * 3) | 0) }, () => {
          const y0 = by + this.r() * bh, hh = 4 + this.r() * bh * 0.14;
          return [y0, y0 + hh, (this.r() < 0.5 ? -1 : 1) * (8 + this.r() * 26)];
        });
      }
      const glitching = life < g.until;

      // embers (ambient, behind the name)
      for (const e of this.embers) {
        const x = (((e.x + Math.sin(t * 0.2 + e.ph) * 0.01) % 1) + 1) % 1 * w;
        const y = (((e.y - t * e.v) % 1) + 1) % 1 * h;
        const a = (0.15 + 0.5 * e.z) * (0.6 + 0.4 * Math.sin(t * 2 + e.ph)) * (0.4 + 0.6 * fade);
        c.fillStyle = `rgba(255,${(70 + e.z * 90) | 0},${(50 + e.z * 30) | 0},${a})`;
        const s = 0.8 + e.z * 1.6;
        c.fillRect(x, y, s, s);
      }

      const bone = [], red = [], cyan = [], warm = [], hot = [];
      for (const p of this.parts) {
        for (let s = 0; s < steps; s++) {
          let ax = (p.tx - p.x) * k, ay = (p.ty - p.y) * k;
          // swirl while forming
          if (form < 1) {
            const sw = (1 - form) * 0.9;
            ax += Math.sin(p.y * 0.012 + t * 1.3 + p.ph) * sw;
            ay += Math.cos(p.x * 0.012 + t * 1.1 + p.ph) * sw;
          }
          // cursor / touch pushes particles away
          if (pointer.active) {
            const dx = p.x - mx, dy = p.y - my, d2 = dx * dx + dy * dy;
            if (d2 < R2 && d2 > 0.01) {
              const d = Math.sqrt(d2), f = (1 - d / R) * 3.2;
              ax += (dx / d) * f; ay += (dy / d) * f;
            }
          }
          // scroll: the name dissolves upward
          if (scroll > 0) { ay -= scroll * (0.4 + p.s) * 1.2; ax += Math.sin(p.ph) * scroll * 0.6; }
          p.vx = (p.vx + ax) * 0.84; p.vy = (p.vy + ay) * 0.84;
          p.x += p.vx; p.y += p.vy;
        }

        // particles knocked loose by the cursor or a click glow hot while they fly
        const sp = p.vx * p.vx + p.vy * p.vy;
        let dxo = 0, bucket = p.red ? red : sp > 9 ? hot : sp > 2.5 ? warm : bone;
        if (glitching) {
          for (const [y0, y1, off] of g.bands) if (p.ty >= y0 && p.ty <= y1) { dxo = off; bucket = off < 0 ? cyan : red; break; }
        }
        bucket.push(p.x + dxo, p.y, p.s);
      }

      const alpha = fade;
      const draw = (arr, color) => {
        c.fillStyle = color;
        const base = this.size;
        for (let i = 0; i < arr.length; i += 3) { const s = base * arr[i + 2]; c.fillRect(arr[i], arr[i + 1], s, s); }
      };
      c.globalAlpha = alpha * Math.min(1, life * 1.2);
      draw(bone, '#efeae4');
      draw(warm, '#ffb39a');
      draw(hot, '#ff4a3a');
      draw(red, '#ff1e2d');
      draw(cyan, '#19e6ff');
      c.globalAlpha = 1;
    }
  }

  /* =========================================================
     CONTACT SCENE — wireframe city renders as you scroll
     ========================================================= */
  const RED = (a) => `rgba(255,30,45,${a})`;
  const paintRender = {
    init(r) {
      const b = []; let x = -0.05;
      while (x < 1.05) {
        const bw = 0.025 + r() * 0.06, bh = 0.08 + Math.pow(r(), 1.6) * 0.38;
        b.push({ x, w: bw, h: bh, wins: Array.from({ length: 6 + ((r() * 10) | 0) }, () => [r(), r(), r()]) });
        x += bw + r() * 0.012;
      }
      return { b };
    },
    draw(c, w, h, p, t, s) {
      const e = easeIO(clamp(p));
      const wire = 1 - smooth(0.25, 0.45, p);
      const clay = smooth(0.2, 0.38, p) * (1 - smooth(0.45, 0.62, p));
      const fin = smooth(0.45, 0.64, p);
      const scale = 1.3 - 0.3 * e, camY = (1 - e) * h * 0.07, hy = h * 0.72;
      c.fillStyle = '#070404'; c.fillRect(0, 0, w, h);
      if (fin > 0) {
        c.globalAlpha = fin;
        let sk = c.createLinearGradient(0, 0, 0, hy);
        sk.addColorStop(0, '#070404'); sk.addColorStop(0.6, '#2a0407'); sk.addColorStop(1, '#8a0a12');
        c.fillStyle = sk; c.fillRect(0, 0, w, hy + 2);
        const mx = w * 0.74, my = h * 0.26;
        let mg = c.createRadialGradient(mx, my, 0, mx, my, h * 0.32);
        mg.addColorStop(0, 'rgba(255,215,200,.9)'); mg.addColorStop(0.12, 'rgba(255,110,80,.55)'); mg.addColorStop(0.4, RED(0.16)); mg.addColorStop(1, RED(0));
        c.fillStyle = mg; c.fillRect(0, 0, w, h);
        c.globalAlpha = 1;
      }
      c.save(); c.translate(w / 2, hy); c.scale(scale, scale); c.translate(-w / 2, -hy + camY);
      if (wire > 0) {
        c.lineWidth = 1;
        for (let i = -20; i <= 20; i++) { c.strokeStyle = RED(0.35 * wire * (1 - Math.abs(i) / 22)); c.beginPath(); c.moveTo(w / 2 + i * w * 0.02, hy); c.lineTo(w / 2 + i * w * 0.16, h * 1.2); c.stroke(); }
        for (let j = 1; j < 12; j++) { const y = hy + Math.pow(j / 11, 2) * (h * 1.2 - hy); c.strokeStyle = RED(0.25 * wire); c.beginPath(); c.moveTo(-w, y); c.lineTo(w * 2, y); c.stroke(); }
      }
      if (fin > 0) { let gg = c.createLinearGradient(0, hy, 0, h * 1.2); gg.addColorStop(0, `rgba(90,8,14,${0.9 * fin})`); gg.addColorStop(1, `rgba(7,4,4,${fin})`); c.fillStyle = gg; c.fillRect(-w, hy, w * 3, h); }
      for (const B of s.b) {
        const bx = B.x * w, bw = B.w * w, bh = B.h * h, by = hy - bh;
        if (clay > 0) { c.fillStyle = `rgba(55,55,60,${clay})`; c.fillRect(bx, by, bw, bh); }
        if (fin > 0) {
          c.fillStyle = `rgba(8,2,3,${fin})`; c.fillRect(bx, by, bw, bh);
          c.fillStyle = RED(0.55 * fin); c.fillRect(bx, by, 1.5, bh);
          for (const [wx, wy, ph] of B.wins) { const on = 0.5 + 0.5 * Math.sin(t * (0.5 + ph) + ph * 10); c.fillStyle = ph > 0.7 ? `rgba(255,170,120,${fin * on * 0.9})` : RED(fin * on * 0.85); c.fillRect(bx + 3 + wx * (bw - 8), by + 6 + wy * (bh - 12), 2.5, 3.5); }
        }
        if (wire > 0) {
          c.strokeStyle = RED(0.85 * wire); c.lineWidth = 1; c.strokeRect(bx, by, bw, bh);
          c.strokeStyle = RED(0.3 * wire);
          for (let k = 1; k < 5; k++) { c.beginPath(); c.moveTo(bx, by + (bh * k) / 5); c.lineTo(bx + bw, by + (bh * k) / 5); c.stroke(); }
        }
      }
      c.restore();
      const sw = smooth(0.42, 0.7, p) * (1 - smooth(0.7, 0.82, p));
      if (sw > 0) {
        const sx = lerp(-0.2, 1.2, smooth(0.42, 0.78, p)) * w;
        let sg = c.createLinearGradient(sx - w * 0.15, 0, sx + w * 0.15, 0);
        sg.addColorStop(0, RED(0)); sg.addColorStop(0.45, RED(0.22 * sw)); sg.addColorStop(0.5, `rgba(255,230,220,${0.5 * sw})`); sg.addColorStop(0.55, RED(0.22 * sw)); sg.addColorStop(1, RED(0));
        c.fillStyle = sg; c.fillRect(0, 0, w, h);
      }
    },
  };

  class CityScene {
    constructor(el) {
      this.el = el; this.section = el.closest('section');
      this.canvas = $('canvas', el); this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.state = paintRender.init(rng(3 * 7919));
      this.p = 0; this.visible = false;
      this.resize();
      new IntersectionObserver(([en]) => { this.visible = en.isIntersecting; }, { rootMargin: '100px' }).observe(el);
    }
    resize() {
      const r = this.el.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, MOBILE() ? 1 : 1.5);
      this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
      this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    frame(t) {
      if (!this.visible) return;
      const target = REDUCED ? 1 : sectionProgress(this.section);
      this.p += (target - this.p) * 0.12;
      paintRender.draw(this.ctx, this.w, this.h, this.p, REDUCED ? 0 : t, this.state);
    }
  }

  /* =========================================================
     BOOT
     ========================================================= */
  const hero = $('.hero');
  let particles = null;
  if (!REDUCED && hero.querySelector('.hero__canvas').getContext) {
    html.classList.add('has-particles');
    particles = new ParticleName(hero);
  }
  const city = $('.scene[data-scene="3"]') ? new CityScene($('.scene[data-scene="3"]')) : null;

  /* ---------- Lenis ---------- */
  let lenis = null;
  if (HAS_LENIS && !REDUCED) lenis = new Lenis({ lerp: 0.12, smoothWheel: true });

  const scrollToTarget = (target) => {
    if (lenis) lenis.scrollTo(target, { duration: 1.2 });
    else if (typeof target === 'number') window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
    else target.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' });
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    if (id.length < 2) return;
    const target = id === '#top' ? 0 : $(id);
    if (target === null) return;
    e.preventDefault();
    closeMenu();
    scrollToTarget(target);
  });

  /* ---------- Mobile menu ---------- */
  const burger = $('.nav__burger'), menu = $('.menu');
  function closeMenu() { document.body.classList.remove('menu-open'); burger.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-hidden', 'true'); if (lenis) lenis.start(); }
  burger.addEventListener('click', () => {
    const open = !document.body.classList.contains('menu-open');
    document.body.classList.toggle('menu-open', open);
    burger.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-hidden', String(!open));
    if (lenis) open ? lenis.stop() : lenis.start();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  /* ---------- Frame loop ---------- */
  const nav = $('.nav'), bar = $('.progress span'), mCta = $('.m-cta'), cta = $('.cta');
  const fills = $$('.cta__fill');
  const glow = $('.glow'), ambient = REDUCED ? null : $('.ambient');
  let lastSy = -1;
  const lastClip = ['', ''];
  let lastY = window.scrollY, gx = innerWidth / 2, gy = innerHeight / 2;

  function frame(t) {
    if (lenis) lenis.raf(t * 1000);
    const y = window.scrollY, dy = y - lastY; lastY = y;
    const vh = window.innerHeight;
    if (particles) particles.frame(t);
    if (city) city.frame(t);
    timelineFrame(t);
    shortFrame();
    vfxFrame(t);

    const max = Math.max(1, document.documentElement.scrollHeight - vh);
    bar.style.transform = `scaleX(${clamp(y / max)})`;
    if (ambient && Math.abs(y - lastSy) > 1) { ambient.style.setProperty('--sy', clamp(y / max).toFixed(4)); lastSy = y; }
    nav.classList.toggle('is-scrolled', y > 30);
    if (Math.abs(dy) > 2 && !document.body.classList.contains('menu-open')) nav.classList.toggle('is-hidden', dy > 0 && y > vh * 0.6);
    if (mCta) mCta.classList.toggle('is-visible', y > vh * 0.7 && y < cta.offsetTop - vh * 0.3);

    if (!REDUCED) {
      const p = sectionProgress(cta);
      const f1 = smooth(0.15, 0.5, p), f2 = smooth(0.3, 0.65, p);
      // only touch the styles when the value actually changes (no style work every frame)
      const c1 = `inset(0 ${(100 - f1 * 100).toFixed(2)}% 0 0)`, c2 = `inset(0 ${(100 - f2 * 100).toFixed(2)}% 0 0)`;
      if (fills[0] && c1 !== lastClip[0]) { fills[0].style.clipPath = c1; lastClip[0] = c1; }
      if (fills[1] && c2 !== lastClip[1]) { fills[1].style.clipPath = c2; lastClip[1] = c2; }
    }
    if (FINE && pointer.active) {
      gx = lerp(gx, pointer.x, 0.08); gy = lerp(gy, pointer.y, 0.08);
      glow.style.transform = `translate3d(${gx}px,${gy}px,0)`;
    }
  }
  if (HAS_GSAP) { gsap.ticker.add((t) => frame(t)); gsap.ticker.lagSmoothing(0); }
  else { const loop = (ms) => { frame(ms / 1000); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }

  /* ---------- Glitch burst ---------- */
  const burst = (el, ms = 650) => { el.classList.add('is-glitching'); setTimeout(() => el.classList.remove('is-glitching'), ms); };

  /* ---------- Reveal on scroll ---------- */
  (function initReveals() {
    const els = $$('[data-reveal]');
    if (REDUCED || !('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('is-in')); return; }
    els.forEach((el) => {
      const sibs = Array.from(el.parentElement.children).filter((c) => c.hasAttribute('data-reveal'));
      el.style.transitionDelay = `${Math.min(sibs.indexOf(el), 5) * 90}ms`;
    });
    // once an element has faded in, drop the reveal styles so its own hover transitions run instantly
    const settle = (el) => {
      const delay = parseFloat(el.style.transitionDelay) || 0;
      setTimeout(() => { el.removeAttribute('data-reveal'); el.style.transitionDelay = ''; el.classList.remove('is-in'); }, 1100 + delay);
    };
    const show = (el) => {
      el.classList.add('is-in');
      const g = el.querySelector('.glitch');
      if (g) setTimeout(() => burst(g), 300);
      settle(el);
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        // a sideways-scrolling row (the shorts) reveals all its cards together, not one per swipe
        if (en.target.classList.contains('shorts')) $$('[data-reveal]', en.target).forEach(show);
        else show(en.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.1 });
    els.forEach((el) => { if (!el.closest('.shorts')) io.observe(el); });
    $$('.shorts').forEach((row) => io.observe(row));
  })();

  /* ---------- Hero entrance ---------- */
  (function heroIn() {
    const bits = [$('.hero__one'), $('.hero__tag'), $('.hero__ctas'), nav];
    if (REDUCED || !HAS_GSAP) return;
    gsap.set(bits, { opacity: 0, y: 18 });
    gsap.to(bits, { opacity: 1, y: 0, duration: 1.1, ease: 'expo.out', stagger: 0.09, delay: particles ? 1.5 : 0.2 });
  })();

  /* ---------- Cursor ---------- */
  (function initCursor() {
    if (!FINE) return;
    const cur = $('.cursor'), dot = $('.cursor__dot'), ring = $('.cursor__ring'), label = $('.cursor__label');
    let rx = -100, ry = -100;
    document.addEventListener('pointerleave', () => cur.classList.add('is-hidden'));
    window.addEventListener('pointermove', () => cur.classList.remove('is-hidden'), { passive: true });
    const loop = () => {
      rx = lerp(rx, pointer.x, 0.2); ry = lerp(ry, pointer.y, 0.2);
      dot.style.transform = `translate3d(${pointer.x}px,${pointer.y}px,0)`;
      ring.style.transform = `translate3d(${rx}px,${ry}px,0)`;
      requestAnimationFrame(loop);
    };
    loop();
    document.addEventListener('pointerover', (e) => {
      const lab = e.target.closest('[data-cursor]');
      const link = e.target.closest('a, button, [role="slider"]');
      cur.classList.toggle('is-label', !!lab);
      cur.classList.toggle('is-link', !lab && !!link);
      if (lab) label.textContent = lab.dataset.cursor;
    });
  })();

  /* ---------- Magnetic ---------- */
  if (FINE && HAS_GSAP && !REDUCED) {
    $$('.magnetic').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        gsap.to(el, { x: (e.clientX - (r.left + r.width / 2)) * 0.3, y: (e.clientY - (r.top + r.height / 2)) * 0.3, duration: 0.4, ease: 'power3.out' });
      });
      el.addEventListener('pointerleave', () => gsap.to(el, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, 0.4)' }));
    });
  }

  /* ---------- Service tiles: light follows the cursor ---------- */
  if (FINE) {
    $$('.svc').forEach((c) => c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', `${e.clientX - r.left}px`);
      c.style.setProperty('--my', `${e.clientY - r.top}px`);
    }));
  }

  /* ---------- Service screens ---------- */
  (function initServiceScreens() {
    // only animate the little screens (and play their videos) while they are on screen
    const cards = $$('.svc');
    const setLive = (card, on) => {
      card.classList.toggle('is-live', on);
      $$('.svc-video', card).forEach((v) => {
        if (REDUCED) return; // reduced motion: the poster frame stays
        if (on) { const p = v.play(); if (p) p.catch(() => {}); } else v.pause();
      });
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((ens) => ens.forEach((en) => setLive(en.target, en.isIntersecting)), { threshold: 0.1 });
      cards.forEach((c) => io.observe(c));
    } else cards.forEach((c) => setLive(c, true));
  })();

  /* ---- service screens, per frame: timeline playhead, phone story bars, VFX shot cycle ---- */
  const pad = (n) => String(n).padStart(2, '0');
  const svcLive = (el) => el && el.classList.contains('is-live');

  // YouTube & long-form: the real timeline scrolls under a running playhead (like Premiere's auto-scroll)
  const tl = (() => {
    const card = $('.svc--long'), view = $('.tlx'), strip = $('.tlx__strip'), tc = $('.tl__tc'), cut = $('.tlx__cut');
    if (!card || !view) return null;
    const IMG_RATIO = 795 / 205;
    const s = { card, view, strip, tc, cut, vw: 0, sw: 0, last: '', lastP: 0, cutT: 0 };
    const measure = () => {
      const vw = view.clientWidth, vh = view.clientHeight;
      s.vw = vw;
      s.sw = Math.max(vw, (vh - 14) * IMG_RATIO); // the strip keeps the screenshot's proportions
      strip.style.setProperty('--sw', `${s.sw.toFixed(1)}px`);
    };
    measure();
    if ('ResizeObserver' in window) new ResizeObserver(measure).observe(view);
    return s;
  })();
  const CUTS = [0.12, 0.31, 0.47, 0.66, 0.83];
  function timelineFrame(t) {
    if (!tl || REDUCED || !svcLive(tl.card)) return;
    const LOOP = 16, p = (t % LOOP) / LOOP;
    const hx = p * tl.sw, sx = -(tl.sw - tl.vw) * p;
    tl.strip.style.setProperty('--hx', `${hx.toFixed(1)}px`);
    tl.strip.style.setProperty('--sx', `${sx.toFixed(1)}px`);
    // a "cut" pops each time the playhead crosses an edit point
    if (p < tl.lastP) tl.lastP = 0; // looped
    if (CUTS.some((c) => tl.lastP < c && p >= c)) {
      tl.cut.style.setProperty('--cx', `${(hx + sx).toFixed(1)}px`);
      tl.cut.classList.add('is-on');
      clearTimeout(tl.cutT); tl.cutT = setTimeout(() => tl.cut.classList.remove('is-on'), 650);
    }
    tl.lastP = p;
    const secs = p * 1122; // an 18:42 cut
    const tc = `00:${pad(Math.floor(secs / 60))}:${pad(Math.floor(secs) % 60)}:${pad(Math.floor((secs % 1) * 24))}`;
    if (tc !== tl.last) { tl.tc.textContent = tc; tl.last = tc; }
  }

  // Short-form: plays like stories — one clip per bar, a quick cut to the next when it ends
  const story = (() => {
    const card = $('.svc--short'), phone = $('.phone'), vids = $$('.phone__video'), bars = $$('.phone__bars i');
    if (!card || !vids.length) return null;
    const s = { card, phone, vids, bars, i: 0, playing: false, cutT: 0 };
    const warm = (v) => { if (v.preload !== 'auto') { v.preload = 'auto'; v.load(); } };
    s.play = () => { const v = vids[s.i]; const p = v.play(); if (p) p.catch(() => {}); warm(vids[(s.i + 1) % vids.length]); };
    s.go = (i) => {
      const prev = vids[s.i];
      prev.pause(); prev.classList.remove('is-on');
      s.i = i;
      const v = vids[i];
      try { v.currentTime = 0; } catch (e) { /* not loaded yet */ }
      v.classList.add('is-on');
      phone.classList.remove('is-cut'); void phone.offsetWidth; phone.classList.add('is-cut');
      clearTimeout(s.cutT); s.cutT = setTimeout(() => phone.classList.remove('is-cut'), 320);
      if (s.playing) s.play();
    };
    vids.forEach((v, k) => v.addEventListener('ended', () => { if (k === s.i) s.go((s.i + 1) % vids.length); }));
    return s;
  })();
  function shortFrame() {
    if (!story || REDUCED) return;
    const live = svcLive(story.card);
    if (live !== story.playing) { story.playing = live; if (live) story.play(); else story.vids[story.i].pause(); }
    if (!live) return;
    const v = story.vids[story.i], f = v.duration ? clamp(v.currentTime / v.duration) : 0;
    story.bars.forEach((b, k) => b.style.setProperty('--b', k < story.i ? '1' : k === story.i ? f.toFixed(3) : '0'));
  }

  // VFX: cycle the shots with a glitch cut; the tracker + light lock onto each shot's effect
  const vfx = (() => {
    const vis = $('.vis-vfx');
    if (!vis) return null;
    const s = { vis, card: vis.closest('.svc'), shots: $$('.shot', vis), dots: $$('.vfx__dots i', vis), id: $('.vfx__id', vis), i: 0, next: 0, glitchT: 0 };
    // map a point in the 16:9 image to the card (the image is cropped with object-fit: cover)
    s.focus = () => {
      const sh = s.shots[s.i], w = vis.clientWidth, h = vis.clientHeight;
      if (!w || !h) return;
      const sc = Math.max(w / 1280, h / 720), dw = 1280 * sc, dh = 720 * sc;
      const px = ((+sh.dataset.fx / 100) * dw - (dw - w) / 2) / w * 100;
      const py = ((+sh.dataset.fy / 100) * dh - (dh - h) / 2) / h * 100;
      vis.style.setProperty('--px', `${clamp(px, 8, 92).toFixed(2)}%`);
      vis.style.setProperty('--py', `${clamp(py, 12, 88).toFixed(2)}%`);
      vis.style.setProperty('--glow', sh.dataset.glow || '120, 200, 255');
      sh.style.setProperty('--ox', `${px.toFixed(2)}%`);
      sh.style.setProperty('--oy', `${py.toFixed(2)}%`);
    };
    s.show = (i) => {
      // the outgoing shot keeps its push-in going while it fades (no jump back)
      const out = s.shots[s.i];
      out.classList.add('is-out'); out.classList.remove('is-on');
      setTimeout(() => out.classList.remove('is-out'), 650);
      s.i = i;
      s.shots[i].classList.add('is-on');
      s.dots.forEach((d, k) => d.classList.toggle('is-on', k === i));
      if (s.id) s.id.textContent = `SH0${i + 1}0`;
      s.focus();
      vis.classList.remove('is-glitch'); void vis.offsetWidth; vis.classList.add('is-glitch');
      clearTimeout(s.glitchT); s.glitchT = setTimeout(() => vis.classList.remove('is-glitch'), 720);
    };
    s.focus();
    if ('ResizeObserver' in window) new ResizeObserver(() => s.focus()).observe(vis);
    return s;
  })();
  function vfxFrame(t) {
    if (!vfx || REDUCED || !svcLive(vfx.card)) return;
    const HOLD = 2.2; // seconds on each shot
    if (!vfx.next) vfx.next = t + HOLD;
    if (t >= vfx.next) { vfx.next = t + HOLD; vfx.show((vfx.i + 1) % vfx.shots.length); }
  }

  /* =========================================================
     WORK — hover previews + a player that grows out of the card
     ========================================================= */
  (function initWork() {
    const items = $$('.reel .item');
    if (!items.length) return;

    /* spring curves as CSS linear() easings (Apple-style motion), cubic fallback */
    const spring = (zeta, response, dur) => {
      const w = (2 * Math.PI) / response, wd = w * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta)), n = 50, pts = [];
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * dur;
        const x = zeta < 1
          ? 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + ((zeta * w) / wd) * Math.sin(wd * t))
          : 1 - Math.exp(-w * t) * (1 + w * t);
        pts.push(i === n ? 1 : +x.toFixed(4));
      }
      return `linear(${pts.join(', ')})`;
    };
    const HAS_LINEAR = !!(window.CSS && CSS.supports && CSS.supports('transition-timing-function', 'linear(0, 1)'));
    const OPEN = { duration: 780, easing: HAS_LINEAR ? spring(0.86, 0.52, 0.78) : 'cubic-bezier(.32, .72, 0, 1)' };
    const CLOSE = { duration: 620, easing: HAS_LINEAR ? spring(1, 0.44, 0.62) : 'cubic-bezier(.32, .72, 0, 1)' };

    /* ---- hover / in-view previews ---- */
    const state = new WeakMap();
    const ensure = (item) => {
      let s = state.get(item);
      if (s) return s;
      s = { v: null, want: false, t: 0 };
      state.set(item, s);
      if (REDUCED || !item.dataset.video) return s;
      const v = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = FINE ? 'auto' : 'metadata';
      ['muted', 'playsinline', 'disablepictureinpicture'].forEach((a) => v.setAttribute(a, ''));
      v.setAttribute('aria-hidden', 'true'); v.tabIndex = -1;
      v.src = item.dataset.video;
      // only reveal the video once frames are actually moving, so the poster never flashes black
      v.addEventListener('playing', () => { if (s.want) item.classList.add('is-playing'); });
      $('.item__media', item).appendChild(v);
      s.v = v;
      return s;
    };
    const play = (item) => {
      const s = ensure(item);
      if (!s.v) return;
      s.want = true; clearTimeout(s.t);
      const p = s.v.play(); if (p) p.catch(() => {});
      if (!s.v.paused && s.v.readyState > 2) item.classList.add('is-playing');
    };
    const stop = (item) => {
      const s = state.get(item);
      if (!s || !s.v) return;
      s.want = false; item.classList.remove('is-playing');
      clearTimeout(s.t); s.t = setTimeout(() => { if (!s.want) s.v.pause(); }, 850); // keep moving while it fades out
    };

    if ('IntersectionObserver' in window) {
      // warm up the clips shortly before they scroll into view, so hover starts instantly
      const near = new IntersectionObserver((ens) => ens.forEach((en) => { if (en.isIntersecting) { ensure(en.target); near.unobserve(en.target); } }), { rootMargin: '400px 200px' });
      items.forEach((it) => near.observe(it));
      if (!FINE && !REDUCED) {
        const seen = new IntersectionObserver((ens) => ens.forEach((en) => (en.isIntersecting ? play(en.target) : stop(en.target))), { threshold: 0.6 });
        items.forEach((it) => seen.observe(it));
      }
    }
    if (FINE) items.forEach((it) => { it.addEventListener('pointerenter', () => play(it)); it.addEventListener('pointerleave', () => stop(it)); });

    /* ---- lightbox ---- */
    let lb, stage, loader, cap, closeBtn, cur = null, busy = false, lastFocus = null, pv = null, frame = null;
    const ratioOf = (item) => (item.classList.contains('item--wide') ? 16 / 9 : 9 / 16);
    const radiusOf = (el) => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 18;
    const finalRadius = () => (innerWidth < 768 ? 16 : 22);

    const target = (ratio) => {
      const vw = innerWidth, vh = innerHeight, small = vw < 768;
      const side = small ? 16 : 48, top = small ? 76 : 32, bottom = small ? 84 : 96;
      const maxW = Math.min(vw - side * 2, 1280), maxH = vh - top - bottom;
      let w = maxW, h = w / ratio;
      if (h > maxH) { h = maxH; w = h * ratio; }
      return { x: (vw - w) / 2, y: top + (maxH - h) / 2, w, h };
    };
    const place = () => {
      frame = target(ratioOf(cur));
      Object.assign(stage.style, { left: `${frame.x}px`, top: `${frame.y}px`, width: `${frame.w}px`, height: `${frame.h}px`, borderRadius: `${finalRadius()}px` });
      cap.style.top = `${frame.y + frame.h + 18}px`;
    };
    const fromRect = (r) => ({
      transform: `translate(${r.left - frame.x}px, ${r.top - frame.y}px) scale(${r.width / frame.w}, ${r.height / frame.h})`,
      borderRadius: `${radiusOf($('.item__media', cur)) / (r.width / frame.w)}px / ${radiusOf($('.item__media', cur)) / (r.height / frame.h)}px`,
    });

    const build = () => {
      lb = document.createElement('div');
      lb.className = 'lb';
      lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-hidden', 'true');
      lb.innerHTML = '<div class="lb__veil"></div><div class="lb__stage" style="visibility:hidden"><span class="lb__load" aria-hidden="true"></span></div>'
        + '<button class="lb__close" type="button" aria-label="Close video"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'
        + '<div class="lb__cap"><h3></h3><p></p></div>';
      document.body.appendChild(lb);
      stage = $('.lb__stage', lb); loader = $('.lb__load', lb); cap = $('.lb__cap', lb); closeBtn = $('.lb__close', lb);
      $('.lb__veil', lb).addEventListener('click', close);
      closeBtn.addEventListener('click', close);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur) close(); });
      // the page underneath must not scroll while the player is up
      ['wheel', 'touchmove'].forEach((t) => lb.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
      window.addEventListener('resize', debounce(() => { if (cur && !busy) place(); }, 80));
    };

    const loadPlayer = () => {
      if (!cur) return;
      const id = cur.dataset.yt;
      if (!id) return;
      stage.classList.add('is-loading');
      const ifr = document.createElement('iframe');
      ifr.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&color=white`;
      ifr.title = $('h3', cur).textContent;
      ifr.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      ifr.allowFullscreen = true;
      ifr.referrerPolicy = 'strict-origin-when-cross-origin';
      ifr.addEventListener('load', () => setTimeout(() => {
        if (!ifr.isConnected) return;
        stage.classList.add('is-ready');
        setTimeout(() => { if (pv && stage.classList.contains('is-ready')) pv.pause(); }, 900);
      }, 380));
      stage.insertBefore(ifr, loader);
    };

    function open(item) {
      if (busy || cur) return;
      if (!lb) build();
      busy = true; cur = item; lastFocus = document.activeElement;
      const s = ensure(item), media = $('.item__media', item);
      const r = media.getBoundingClientRect();
      place();

      // poster + the same preview, continuing from the frame the card was on
      const img = $('img', media).cloneNode();
      img.removeAttribute('loading'); img.alt = '';
      stage.insertBefore(img, loader);
      pv = null;
      if (s.v && !REDUCED) {
        pv = document.createElement('video');
        pv.muted = true; pv.loop = true; pv.playsInline = true;
        ['muted', 'playsinline'].forEach((a) => pv.setAttribute(a, ''));
        pv.style.opacity = '0'; pv.style.transition = 'opacity .35s';
        pv.addEventListener('playing', () => { pv.style.opacity = '1'; });
        pv.src = `${s.v.currentSrc || s.v.src}#t=${(s.v.currentTime || 0).toFixed(2)}`;
        stage.insertBefore(pv, loader);
        const p = pv.play(); if (p) p.catch(() => {});
      }

      // caption: title, label and a link out to YouTube
      $('h3', cap).textContent = $('h3', item).textContent;
      const p = $('p', cap); p.textContent = `${$('.item__meta span', item).textContent} · `;
      const a = document.createElement('a');
      a.href = `https://youtu.be/${encodeURIComponent(item.dataset.yt)}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Watch on YouTube ↗';
      p.appendChild(a);

      html.classList.add('lb-open');
      if (lenis) lenis.stop();
      lb.setAttribute('aria-hidden', 'false');

      // wait (briefly) for the poster to be decoded so the first frame is never an empty black box
      const decoded = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
      Promise.race([decoded, new Promise((res) => setTimeout(res, 150))]).then(() => {
        item.classList.add('is-open'); stop(item);
        stage.style.visibility = 'visible';
        lb.classList.add('is-open');
        const anim = REDUCED
          ? stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' })
          : stage.animate([fromRect(r), { transform: 'none', borderRadius: `${finalRadius()}px` }], OPEN);
        anim.onfinish = () => { busy = false; closeBtn.focus({ preventScroll: true }); loadPlayer(); };
      });
    }

    function close() {
      if (!cur || busy) return;
      busy = true;
      const item = cur, s = state.get(item);
      const ifr = $('iframe', stage);
      if (pv) { const p = pv.play(); if (p) p.catch(() => {}); }
      if (ifr) { ifr.style.transition = 'opacity .16s'; ifr.style.opacity = '0'; }
      lb.classList.remove('is-open');
      lb.setAttribute('aria-hidden', 'true');

      setTimeout(() => {
        if (ifr) ifr.remove(); // stops the sound right away
        stage.classList.remove('is-ready', 'is-loading');
        const r = $('.item__media', item).getBoundingClientRect();
        // hand the card back the moving preview, synced to where the big one is
        if (s && s.v && pv) { try { s.v.currentTime = pv.currentTime; } catch (e) { /* not seekable yet */ } play(item); }
        const anim = REDUCED
          ? stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' })
          : stage.animate([{ transform: 'none', borderRadius: `${finalRadius()}px` }, fromRect(r)], { ...CLOSE, fill: 'forwards' });
        anim.onfinish = () => {
          item.classList.remove('is-open');
          stage.style.visibility = 'hidden';
          anim.cancel();
          $$('img, video', stage).forEach((el) => el.remove());
          pv = null;
          html.classList.remove('lb-open');
          if (lenis) lenis.start();
          if (!(FINE && item.matches(':hover'))) stop(item);
          cur = null; busy = false;
          if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
        };
      }, ifr ? 120 : 0);
    }

    items.forEach((it) => {
      it.addEventListener('click', () => open(it));
      it.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(it); } });
    });
  })();

  /* ---------- Instagram: every IG link lands straight on the profile ----------
     - Android: an intent link opens the profile in the Instagram app (falls back to the web profile)
     - Instagram / Facebook in-app browsers: same-tab link (new-tab links often do nothing in there)
     - everywhere else: the normal profile link in a new tab (iOS hands it to the app when installed) */
  (function initInstagram() {
    const USER = 'arsalan_visualz';
    const PROFILE = `https://www.instagram.com/${USER}/`;
    const ua = navigator.userAgent || '';
    const inApp = /Instagram|FBAN|FBAV|FB_IAB|FBIOS/i.test(ua);
    const android = /Android/i.test(ua);
    $$('a[href*="instagram.com/"]').forEach((a) => {
      a.href = PROFILE;
      if (inApp) { a.removeAttribute('target'); return; }
      if (android) {
        a.href = `intent://www.instagram.com/_u/${USER}/#Intent;package=com.instagram.android;scheme=https;S.browser_fallback_url=${encodeURIComponent(PROFILE)};end`;
        a.removeAttribute('target');
      }
    });
  })();

  /* ---------- Email: hover shows "Click to copy", click copies it and says "Copied!" ---------- */
  const copyText = async (text) => {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  };
  const live = document.createElement('span');
  live.className = 'sr-only'; live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
  document.body.appendChild(live);
  $$('[data-copy]').forEach((el) => {
    let t = 0;
    el.addEventListener('click', async (e) => {
      e.preventDefault();
      const ok = await copyText(el.dataset.copy);
      if (!ok) { window.location.href = el.href; return; } // no clipboard: open the mail app instead
      el.classList.add('is-copied');
      live.textContent = 'Email address copied';
      clearTimeout(t); t = setTimeout(() => { el.classList.remove('is-copied'); live.textContent = ''; }, 1800);
    });
  });

  /* ---------- Build particles once the logo (and fallback font) are ready ---------- */
  if (particles) {
    const fontReady = document.fonts && document.fonts.load ? document.fonts.load('400 100px Anton') : Promise.resolve();
    Promise.race([Promise.all([fontReady, particles.logoReady]), new Promise((r) => setTimeout(r, 2500))])
      .then(() => { particles.ready = true; particles.build(); });
  }
  let lastW = innerWidth, lastH = innerHeight;
  window.addEventListener('resize', debounce(() => {
    // ignore the mobile URL-bar height wobble
    const changed = innerWidth !== lastW || Math.abs(innerHeight - lastH) > 120;
    lastW = innerWidth; lastH = innerHeight;
    if (particles && particles.ready && changed) particles.build();
    if (city) city.resize();
  }, 200));
})();
