/* Kunstneren — "Tegn og gjett" (draw and guess) on one phone.
   Two modes:
   - Tegn og gjett: three screens per turn. The drawer gets the phone and holds the card to see a
     secret word, draws it against the clock while the others shout their guesses, and "Gjettet!"
     shows the answer, where the table taps who guessed: +1 guesser, +1 drawer (or +1 team).
     Two players play together instead: how many drawings can they get, and can they beat their record?
   - Hviskeleken (four or more): telephone with pictures. Word → drawing → guess → drawing … passed
     around, each player seeing only the step before, everyone exactly once. With an odd number of
     players the chain ends on a drawing, and the whole table guesses that one together. At the end
     a gallery replays every drawing stroke by stroke next to the guesses. With «Skriv startsetningen
     selv» the first player types a secret sentence of their own instead of drawing a word card.
   The address …/kunstneren/#hvisk (the Hviskeleken card on the front page hands over here) opens
   the setup with Hviskeleken chosen.
   Drawings are kept as compact stroke strings (normalised, delta-encoded points), never as
   images, so a game survives a reload and the saved state stays small. A finished drawing is
   written once to its own storage key and left out of the save that happens on every stroke. */
(function () {
  "use strict";

  const R = window.Rusj;
  const D = window.RUSJ_DATA.ord;
  const esc = R.esc;
  let H; // the actions, so one action can reuse another

  // ---------- Words ----------

  const NIVAFELT = [null, "lett", "middels", "vanskelig"];
  const NIVANAVN = [R.t("Blandet"), R.t("Lett"), R.t("Middels"), R.t("Vanskelig")];
  const KATEGORIER = D.kategorier;
  const ALLE = [];
  KATEGORIER.forEach((k) => [1, 2, 3].forEach((n) => (k[NIVAFELT[n]] || []).forEach((o) => ALLE.push({ o, n, k: k.id }))));
  const kategori = (id) => KATEGORIER.find((k) => k.id === id);
  const ALLE_KAT = KATEGORIER.map((k) => k.id);
  const stokk = R.kortstokk("ord", ALLE.length);
  const stor = (t) => {
    t = String(t || "");
    return t.charAt(0).toLocaleUpperCase(R.lokale) + t.slice(1);
  };

  // ---------- Strokes as text ----------
  // Logical drawing surface: 900 × 1200 units (3:4), the same on every screen.
  // A stroke is one string: tool ("0"–"5" = colour, "x" = eraser), size ("0" thin, "1" thick),
  // then x0, y0 and the deltas to each next point as zigzag varints in base 32 (5 bits per
  // character, the 6th bit means "more"). "C" alone means "the sheet was cleared" (undoable).

  const B = 900;
  const HOY = 1200;
  const FORHOLD = B / HOY;
  const PAPIR = "#fff1dd";
  const FARGER = [
    [R.t("Svart"), "#21173a"],
    [R.t("Rød"), "#e5383b"],
    [R.t("Blå"), "#2b6fd6"],
    [R.t("Grønn"), "#2a9d55"],
    [R.t("Gul"), "#f7b801"],
    [R.t("Brun"), "#8a5530"],
  ];
  const PENN = [10, 27]; // line widths in logical units: thin, thick
  const VISK = [42, 90]; // eraser widths
  const MIN_AVSTAND = 4; // points closer than this are skipped while drawing
  const FORENKLING = 1.2; // tolerance when a finished stroke is simplified
  const MAKS_SPRANG = 26; // …but never more than this between two saved points
  const MAKS_PUNKTER = 1500; // per stroke (a longer one is split)
  const MAKS_TEGN = 40000; // characters of stroke data per drawing
  const MAKS_TOTALT = 1500000; // …and in the whole game: localStorage is small and shared by all games
  const MAKS_GJETT = 40; // characters in a guess
  const MAKS_SETNING = 60; // …in a starting sentence of one's own (and in the guesses of that chain)
  const TOM = "C";

  const ALFABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const VERDI = {};
  for (let i = 0; i < ALFABET.length; i++) VERDI[ALFABET[i]] = i;

  function skrivTall(ut, v) {
    let z = v < 0 ? -2 * v - 1 : 2 * v;
    while (z >= 32) {
      ut.push(ALFABET[32 + (z % 32)]);
      z = Math.floor(z / 32);
    }
    ut.push(ALFABET[z]);
  }

  function kodStrek(f, s, p) {
    const ut = [f < 0 ? "x" : String(f), String(s)];
    let fx = 0;
    let fy = 0;
    for (let i = 0; i + 1 < p.length; i += 2) {
      skrivTall(ut, p[i] - fx);
      skrivTall(ut, p[i + 1] - fy);
      fx = p[i];
      fy = p[i + 1];
    }
    return ut.join("");
  }

  // Returns { f, s, p: [x0, y0, x1, y1, …] }, { tom: true } for a clear, or null if broken.
  function lesStrek(tekst) {
    if (tekst === TOM) return { tom: true };
    if (typeof tekst !== "string" || tekst.length < 4) return null;
    const f = tekst[0] === "x" ? -1 : Number(tekst[0]);
    const s = Number(tekst[1]);
    if (!(f === -1 || (f >= 0 && f < FARGER.length)) || !(s === 0 || s === 1)) return null;
    const p = [];
    let i = 2;
    let fx = 0;
    let fy = 0;
    while (i < tekst.length) {
      let z = 0;
      let gang = 1;
      let c;
      do {
        c = VERDI[tekst[i++]];
        if (c === undefined) return null;
        z += (c % 32) * gang;
        gang *= 32;
      } while (c >= 32 && i < tekst.length);
      const d = z % 2 ? -(z + 1) / 2 : z / 2;
      if (p.length % 2 === 0) p.push((fx += d));
      else p.push((fy += d));
    }
    if (p.length % 2) p.pop();
    return p.length ? { f, s, p } : null;
  }

  // Decoded strokes are cached: the same strings are drawn again and again.
  const lest = new Map();
  function les(tekst) {
    if (lest.has(tekst)) return lest.get(tekst);
    if (lest.size > 6000) lest.clear();
    const s = lesStrek(tekst);
    lest.set(tekst, s);
    return s;
  }

  // Ramer–Douglas–Peucker without recursion drops points that add nothing to the line. Two more
  // rules keep the saved stroke looking exactly like the one you drew: the smoothing rounds a
  // corner by up to half a segment, so straight runs keep a point every MAKS_SPRANG units, and
  // sharp turns keep their neighbours.
  function forenkle(p, eps) {
    const n = p.length / 2;
    if (n < 3) return p.slice();
    const behold = new Uint8Array(n);
    behold[0] = 1;
    behold[n - 1] = 1;
    const stabel = [0, n - 1];
    const e2 = eps * eps;
    while (stabel.length) {
      const b = stabel.pop();
      const a = stabel.pop();
      const ax = p[2 * a];
      const ay = p[2 * a + 1];
      const dx = p[2 * b] - ax;
      const dy = p[2 * b + 1] - ay;
      const l2 = dx * dx + dy * dy;
      let maks = -1;
      let hvor = -1;
      for (let i = a + 1; i < b; i++) {
        let t = l2 ? ((p[2 * i] - ax) * dx + (p[2 * i + 1] - ay) * dy) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = p[2 * i] - ax - t * dx;
        const ey = p[2 * i + 1] - ay - t * dy;
        const d = ex * ex + ey * ey;
        if (d > maks) {
          maks = d;
          hvor = i;
        }
      }
      if (maks > e2) {
        behold[hvor] = 1;
        stabel.push(a, hvor, hvor, b);
      }
    }
    for (let i = 1; i < n - 1; i++) {
      if (behold[i] !== 1) continue;
      const ax = p[2 * i] - p[2 * i - 2];
      const ay = p[2 * i + 1] - p[2 * i - 1];
      const bx = p[2 * i + 2] - p[2 * i];
      const by = p[2 * i + 3] - p[2 * i + 1];
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      if (la && lb && (ax * bx + ay * by) / (la * lb) < 0.64) {
        behold[i - 1] = behold[i - 1] || 2;
        behold[i + 1] = behold[i + 1] || 2;
      }
    }
    for (let i = 1, sist = 0; i < n - 1; i++) {
      if (behold[i]) {
        sist = i;
        continue;
      }
      const dx = p[2 * i + 2] - p[2 * sist];
      const dy = p[2 * i + 3] - p[2 * sist + 1];
      if (dx * dx + dy * dy > MAKS_SPRANG * MAKS_SPRANG) {
        behold[i] = 3;
        sist = i;
      }
    }
    const ut = [];
    for (let i = 0; i < n; i++) if (behold[i]) ut.push(p[2 * i], p[2 * i + 1]);
    return ut;
  }

  // Strokes after the last clear are the ones you can see.
  const synlige = (strek) => strek.length - 1 - strek.lastIndexOf(TOM);
  const harTegnet = (strek) => synlige(strek) > 0;
  const datamengde = (strek) => strek.reduce((s, t) => s + t.length, 0);
  // All stroke data a game keeps: finished drawings plus the one in progress.
  const spilldata = (sp) =>
    (sp.historikk || []).reduce((s, t) => s + datamengde(t.s || []), 0) +
    (sp.steg || []).reduce((s, t) => s + (t.s ? datamengde(t.s) : 0), 0) +
    datamengde(sp.strek || []);
  const plassTil = (sp, mer) => datamengde(sp.strek) + mer <= MAKS_TEGN && spilldata(sp) + mer <= MAKS_TOTALT;
  const FULLT = R.t("Nå er det fullt i skisseboka – denne tegningen er ferdig!");

  // ---------- Drawing on a canvas ----------
  // Smoothing: a straight line to the midpoint of the first two points, then quadratic curves
  // from midpoint to midpoint with each point as control, and a straight line to the end.
  // The live board draws the same curve piece by piece (segment + avslutt), so a stroke looks
  // the same while drawn, after an undo, after a reload and in a replay.

  function stil(ctx, s) {
    const farge = s.f < 0 ? PAPIR : (FARGER[s.f] || FARGER[0])[1];
    ctx.strokeStyle = farge;
    ctx.fillStyle = farge;
    ctx.lineWidth = s.f < 0 ? VISK[s.s] || VISK[0] : PENN[s.s] || PENN[0];
  }

  function blankt(ctx) {
    ctx.fillStyle = PAPIR;
    ctx.fillRect(0, 0, B, HOY);
  }

  function prikk(ctx, p) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // The piece of the curve that is final once point k is known (k ≥ 1).
  function segment(ctx, p, k) {
    const x0 = p[2 * k - 2];
    const y0 = p[2 * k - 1];
    const x1 = p[2 * k];
    const y1 = p[2 * k + 1];
    ctx.beginPath();
    if (k === 1) {
      ctx.moveTo(x0, y0);
      ctx.lineTo((x0 + x1) / 2, (y0 + y1) / 2);
    } else {
      ctx.moveTo((p[2 * k - 4] + x0) / 2, (p[2 * k - 3] + y0) / 2);
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    }
    ctx.stroke();
  }

  function avslutt(ctx, p) {
    const n = p.length / 2;
    if (n < 2) return;
    ctx.beginPath();
    ctx.moveTo((p[2 * n - 4] + p[2 * n - 2]) / 2, (p[2 * n - 3] + p[2 * n - 1]) / 2);
    ctx.lineTo(p[2 * n - 2], p[2 * n - 1]);
    ctx.stroke();
  }

  function helStrek(ctx, s) {
    if (!s) return;
    if (s.tom) return blankt(ctx);
    stil(ctx, s);
    const p = s.p;
    const n = p.length / 2;
    if (n === 1) return prikk(ctx, p);
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo((p[0] + p[2]) / 2, (p[1] + p[3]) / 2);
    for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(p[2 * i], p[2 * i + 1], (p[2 * i] + p[2 * i + 2]) / 2, (p[2 * i + 1] + p[2 * i + 3]) / 2);
    ctx.lineTo(p[2 * n - 2], p[2 * n - 1]);
    ctx.stroke();
  }

  function tegnAlle(ctx, strek) {
    blankt(ctx);
    for (const t of strek) helStrek(ctx, les(t));
  }

  // Backing store in device pixels (crisp on retina); drawing happens in logical units.
  function klargjor(lerret, bredde, hoyde, maksDpr) {
    const dpr = Math.min(maksDpr || 3, Math.max(1, window.devicePixelRatio || 1));
    const w = Math.max(1, Math.round(bredde * dpr));
    const h = Math.max(1, Math.round(hoyde * dpr));
    if (lerret.width !== w || lerret.height !== h) {
      lerret.width = w;
      lerret.height = h;
    }
    const ctx = lerret.getContext("2d");
    ctx.setTransform(w / B, 0, 0, h / HOY, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    return ctx;
  }

  // Everything bound to the canvases of the current render; stopped before the next render.
  let aktive = [];
  function ryddLerreter() {
    const liste = aktive;
    aktive = [];
    for (const a of liste) a.stopp();
  }

  // ---------- The live drawing board ----------
  // o: { strek() → string[], verktoy() → { f, s }, kan() → bool, vedStrek(tekst), vedStart(), vedLast() }

  class Brett {
    constructor(ark, o) {
      this.ark = ark;
      this.flate = ark.parentElement;
      this.lerret = ark.querySelector(".kunst-lerret");
      this.hale = ark.querySelector(".kunst-hale");
      this.o = o;
      this.ctx = null;
      this.hctx = null;
      this.peker = null;
      this.na = null;
      this.w = 0;
      this.h = 0;
      this.lyttere = [];
      const l = this.lerret;
      this.lytt(l, "pointerdown", (e) => this.ned(e));
      this.lytt(l, "pointermove", (e) => this.flytt(e));
      this.lytt(l, "pointerup", (e) => this.opp(e));
      this.lytt(l, "pointercancel", (e) => this.opp(e));
      this.lytt(l, "lostpointercapture", (e) => this.opp(e));
      // No scrolling, rubber-banding, double-tap zoom or callouts from touches on the canvas
      // (touch-action: none handles modern browsers; this covers older iOS).
      const nei = (e) => {
        if (e.cancelable) e.preventDefault();
      };
      this.lytt(l, "touchstart", nei, { passive: false });
      this.lytt(l, "touchmove", nei, { passive: false });
      this.lytt(l, "contextmenu", nei);
      this.obs = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.tilpass()) : null;
      if (this.obs) this.obs.observe(this.flate);
      else this.lytt(window, "resize", () => this.tilpass());
      this.tilpass();
    }
    lytt(el, type, fn, valg) {
      el.addEventListener(type, fn, valg);
      this.lyttere.push([el, type, fn, valg]);
    }
    // The biggest 3:4 sheet that fits the free space, on whole pixels (no blurry canvas).
    tilpass() {
      const fw = this.flate.clientWidth;
      const fh = this.flate.clientHeight;
      if (!fw || !fh) return;
      let w = Math.min(fw, Math.floor(fh * FORHOLD));
      let h = Math.round(w / FORHOLD);
      if (h > fh) {
        h = fh;
        w = Math.floor(h * FORHOLD);
      }
      if (w === this.w && h === this.h) return;
      this.w = w;
      this.h = h;
      this.ark.style.width = w + "px";
      this.ark.style.height = h + "px";
      this.ark.style.left = Math.round((fw - w) / 2) + "px";
      this.ark.style.top = Math.round((fh - h) / 2) + "px";
      this.ctx = klargjor(this.lerret, w, h, 3);
      this.hctx = klargjor(this.hale, w, h, 3);
      if (this.na) this.r = this.lerret.getBoundingClientRect();
      this.tegnAlt();
    }
    tegnAlt() {
      if (!this.ctx) return;
      tegnAlle(this.ctx, this.o.strek());
      if (this.na) helStrek(this.ctx, this.na);
    }
    punkt(e) {
      const r = this.r;
      return [R.klamp(Math.round(((e.clientX - r.left) / r.width) * B), 0, B), R.klamp(Math.round(((e.clientY - r.top) / r.height) * HOY), 0, HOY)];
    }
    ned(e) {
      if (!this.ctx) return;
      if (this.peker != null) {
        // A pen arriving while a finger "draws" means the finger was a resting palm: drop it.
        if (e.pointerType === "pen" && this.type === "touch") this.forkast();
        else return;
      }
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (!this.o.kan()) {
        if (this.o.vedLast) this.o.vedLast();
        return;
      }
      e.preventDefault();
      try {
        this.lerret.setPointerCapture(e.pointerId);
      } catch (feil) {
        /* not every pointer can be captured */
      }
      this.peker = e.pointerId;
      this.type = e.pointerType;
      this.r = this.lerret.getBoundingClientRect();
      const v = this.o.verktoy();
      this.na = { f: v.f, s: v.s, p: [] };
      if (this.o.vedStart) this.o.vedStart();
      this.leggTil(this.punkt(e));
    }
    leggTil(pkt) {
      const s = this.na;
      const p = s.p;
      const n = p.length / 2;
      if (n) {
        const dx = pkt[0] - p[p.length - 2];
        const dy = pkt[1] - p[p.length - 1];
        if (dx * dx + dy * dy < MIN_AVSTAND * MIN_AVSTAND) return;
      }
      p.push(pkt[0], pkt[1]);
      stil(this.ctx, s);
      if (n === 0) prikk(this.ctx, p);
      else segment(this.ctx, p, n);
      if (n + 1 >= MAKS_PUNKTER) this.del();
    }
    // A very long stroke is saved in parts so no single stroke grows without limit.
    del() {
      const s = this.na;
      const id = this.peker;
      const sist = s.p.slice(-2);
      this.fullfor();
      this.peker = id;
      this.na = { f: s.f, s: s.s, p: [] };
      this.leggTil(sist);
    }
    flytt(e) {
      if (e.pointerId !== this.peker || !this.na) return;
      // Read the sheet's position again: it may move under the finger (an animation ending, a
      // browser bar sliding away), and a stale position would bend the line.
      this.r = this.lerret.getBoundingClientRect();
      const liste = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
      for (const ev of liste && liste.length ? liste : [e]) this.leggTil(this.punkt(ev));
      this.tegnHale(this.punkt(e));
      if (this.o.vedFlytt) this.o.vedFlytt();
    }
    // The page was drawn again in the middle of a stroke (on the net a move can make the kit draw
    // it): this board goes on with the stroke the finger is drawing on the old one.
    arv(a) {
      this.na = a.na;
      this.peker = a.peker;
      this.type = a.type;
      this.r = this.lerret.getBoundingClientRect();
      this.tegnAlt();
      try {
        this.lerret.setPointerCapture(a.peker);
      } catch (feil) {
        this.fullfor(); // the finger is gone already: the stroke is done
      }
    }
    // The last half segment up to the finger goes on a see-through canvas on top, so the line
    // follows the finger at once instead of waiting for the next point.
    tegnHale(fingr) {
      const c = this.hctx;
      const s = this.na;
      if (!c || !s || !s.p.length) return;
      c.clearRect(0, 0, B, HOY);
      const p = s.p;
      const n = p.length / 2;
      stil(c, s);
      c.beginPath();
      if (n >= 2) c.moveTo((p[2 * n - 4] + p[2 * n - 2]) / 2, (p[2 * n - 3] + p[2 * n - 1]) / 2);
      else c.moveTo(p[0], p[1]);
      c.lineTo(p[2 * n - 2], p[2 * n - 1]);
      c.lineTo(fingr[0], fingr[1]);
      c.stroke();
    }
    opp(e) {
      if (e.pointerId !== this.peker) return;
      if (e.type === "pointerup" && this.na) this.leggTil(this.punkt(e));
      this.fullfor();
    }
    forkast() {
      this.peker = null;
      this.na = null;
      if (this.hctx) this.hctx.clearRect(0, 0, B, HOY);
      this.tegnAlt();
    }
    fullfor() {
      const s = this.na;
      this.peker = null;
      this.na = null;
      if (this.hctx) this.hctx.clearRect(0, 0, B, HOY);
      if (!s || !s.p.length) return;
      stil(this.ctx, s);
      avslutt(this.ctx, s.p);
      this.o.vedStrek(kodStrek(s.f, s.s, forenkle(s.p, FORENKLING)));
    }
    stopp() {
      if (this.na) this.fullfor();
      if (this.obs) this.obs.disconnect();
      for (const [el, type, fn, valg] of this.lyttere) el.removeEventListener(type, fn, valg);
      this.lyttere = [];
      // Give the pixels back at once (phones, iOS in particular, have little canvas memory).
      for (const c of [this.lerret, this.hale]) c.width = c.height = 0;
    }
  }

  // ---------- Showing and replaying a finished drawing ----------
  // The sheet (.kunst-ark) gets its size from CSS (width + aspect-ratio); the canvas follows.

  class Visning {
    constructor(ark, strek, spillAv) {
      this.ark = ark;
      this.lerret = ark.querySelector("canvas");
      this.strek = strek;
      this.ctx = null;
      this.ramme = 0;
      this.w = 0;
      this.obs = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.tilpass()) : null;
      if (this.obs) this.obs.observe(ark);
      this.tilpass();
      if (spillAv) this.spillAv();
      else this.tegnFerdig();
    }
    tilpass() {
      const w = this.ark.clientWidth;
      if (!w || w === this.w) return;
      this.w = w;
      this.ctx = klargjor(this.lerret, w, w / FORHOLD, 2);
      // A resize mid-replay just shows the finished drawing.
      this.stoppAvspilling();
      this.tegnFerdig();
    }
    tegnFerdig() {
      if (this.ctx) tegnAlle(this.ctx, this.strek);
    }
    stoppAvspilling() {
      if (this.ramme) cancelAnimationFrame(this.ramme);
      this.ramme = 0;
      this.ark.classList.remove("spiller");
    }
    // Stroke by stroke, point by point, with a short breath between strokes (as when the pen
    // is lifted): 1.6–6 seconds per drawing.
    spillAv() {
      this.stoppAvspilling();
      if (!this.ctx) return;
      const liste = this.strek.map(les).filter(Boolean);
      const PUST = 9;
      const total = liste.reduce((sum, s) => sum + PUST + (s.tom ? 1 : s.p.length / 2), 0);
      if (!liste.length || R.rolig()) return this.tegnFerdig();
      const ctx = this.ctx;
      const varighet = R.klamp(total * 9, 1600, 6000);
      let si = 0;
      let pi = 0;
      let gjort = 0;
      let start = 0;
      let vent = PUST;
      blankt(ctx);
      this.ark.classList.add("spiller");
      const steg = () => {
        gjort++;
        if (vent > 0) {
          vent--;
          return;
        }
        const s = liste[si];
        if (s.tom) {
          blankt(ctx);
          si++;
          vent = PUST;
          return;
        }
        const n = s.p.length / 2;
        stil(ctx, s);
        if (pi === 0) prikk(ctx, s.p);
        else segment(ctx, s.p, pi);
        if (pi >= n - 1) {
          avslutt(ctx, s.p);
          si++;
          pi = 0;
          vent = PUST;
        } else pi++;
      };
      const ramme = (na) => {
        if (!start) start = na;
        const mal = Math.min(total, Math.ceil(((na - start) / varighet) * total));
        while (gjort < mal && si < liste.length) steg();
        if (si < liste.length) this.ramme = requestAnimationFrame(ramme);
        else {
          this.ramme = 0;
          this.ark.classList.remove("spiller");
        }
      };
      this.ramme = requestAnimationFrame(ramme);
    }
    stopp() {
      this.stoppAvspilling();
      if (this.obs) this.obs.disconnect();
      this.lerret.width = this.lerret.height = 0; // free the canvas memory right away
    }
  }

  // Markup for a sheet: the live board (two canvases) or a finished drawing.
  const levendeArk = (slorHtml) =>
    `<div class="kunst-flate"><div class="kunst-ark levende"><canvas class="kunst-lerret" role="img" aria-label="${esc(R.t("Tegneark – tegn med fingeren eller musa"))}"></canvas><canvas class="kunst-hale" aria-hidden="true"></canvas><p class="kunst-tegnher" aria-hidden="true" hidden>${esc(R.t("Tegn her"))} ✏️</p>${slorHtml || ""}</div></div>`;
  const visArk = (nokkel, tekst, klasse) =>
    `<span class="kunst-ark ${klasse || ""}" data-ark="${esc(nokkel)}"><canvas role="img" aria-label="${esc(tekst || R.t("Tegning"))}"></canvas></span>`;

  // ---------- Icons ----------

  const svg = (d, klasse) => `<svg class="${klasse || ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const IKON = {
    angre: svg('<path d="M8.5 4 3.5 9l5 5"/><path d="M3.5 9H15a5.5 5.5 0 0 1 0 11h-3.5"/>'),
    gjenta: svg('<path d="m15.5 4 5 5-5 5"/><path d="M20.5 9H9a5.5 5.5 0 0 0 0 11h3.5"/>'),
    tom: svg('<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.2 7l1.1 13h9.4l1.1-13"/><path d="M10 11v5.5M14 11v5.5"/>'),
    visk: svg('<path d="M14.5 3.5 21 10l-9 9H7.5L3 14.5z"/><path d="m8.5 9.5 6.5 6.5"/><path d="M13 21h8"/>'),
    oye: svg('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3.2"/>'),
    pause: svg('<path d="M9 5.5v13M15 5.5v13"/>'),
    spill: svg('<path class="fylt" d="M8 5.5v13l10.5-6.5z"/>'),
    bytt: svg('<path d="M3 7h3.6c2 0 3.2.9 4.2 2.6l2.4 4.8c1 1.7 2.2 2.6 4.2 2.6H21"/><path d="m18 14 3 3-3 3"/><path d="M3 17h3.6c1.1 0 2-.3 2.7-.9"/><path d="M14.7 7.9c.7-.6 1.6-.9 2.7-.9H21"/><path d="m18 4 3 3-3 3"/>'),
  };

  // ---------- Game state ----------

  const lagFor = (sp, i) => i % sp.lag;
  function lagMedlemmer(antall, lag) {
    const ut = Array.from({ length: lag }, () => []);
    for (let i = 0; i < antall; i++) ut[i % lag].push(i);
    return ut;
  }
  // Who draws when: everyone in seat order from the starting seat, or the teams taking turns
  // (each team equally often), beginning with the starter and the starter's team.
  function tegneRekke(antall, lag, runder, start) {
    const forst = (start || 0) % antall;
    const rekke = [];
    if (!lag) {
      for (let r = 0; r < runder; r++) for (let i = 0; i < antall; i++) rekke.push((forst + i) % antall);
      return rekke;
    }
    const grupper = lagMedlemmer(antall, lag);
    const perLag = runder * Math.max(...grupper.map((g) => g.length));
    const hopp = Math.floor(forst / lag); // the starter's place within the team
    for (let k = 0; k < perLag; k++) {
      for (let l = 0; l < lag; l++) {
        const g = grupper[(forst + l) % lag];
        rekke.push(g[(k + hopp) % g.length]);
      }
    }
    return rekke;
  }
  const lagLov = (antall, lag) => !lag || antall >= lag * 2;

  // The first drawer rotates from game to game (the first game starts with player 1), so the
  // same person doesn't open every game all evening.
  function nesteStarter(S) {
    const forst = (Math.max(0, Math.floor(Number(S.nesteStart) || 0))) % S.antall;
    S.nesteStart = forst + 1;
    return forst;
  }

  // Rounds that give a game of ten minutes or so: two players need more drawings to have a game,
  // a big group gets one round. A choice made under «Flere valg» always wins.
  const standardRunder = (antall) => (antall <= 2 ? 3 : antall <= 5 ? 2 : 1);
  const runderFor = (S) => (S.oppsett.runderValgt ? S.oppsett.runder : standardRunder(S.antall));

  // «Kunstnerkrav» (a switch on the setup screen): now and then a drawing comes with a twist that
  // the whole table can see. Nothing is enforced — the table is the judge, and the fun is in trying.
  const KRAV = [
    { ikon: "✋", kort: R.t("Feil hånd"), tekst: R.t("Tegn med feil hånd") },
    { ikon: "🙈", kort: R.t("Lukkede øyne"), tekst: R.t("Tegn med lukkede øyne") },
    { ikon: "☝️", kort: R.t("Én strek"), tekst: R.t("Tegn uten å løfte fingeren") },
    { ikon: "📏", kort: R.t("Rette streker"), tekst: R.t("Bruk bare rette streker") },
    { ikon: "⚪", kort: R.t("Bare rundinger"), tekst: R.t("Bruk bare rundinger og prikker") },
    { ikon: "🙃", kort: R.t("Opp ned"), tekst: R.t("Tegn motivet opp ned") },
  ];
  const kravFor = (n) => (Number.isInteger(n) && KRAV[n]) || null;
  // About every third drawing, never the first one of a game and never two in a row.
  function trekkKrav(S) {
    const sp = S.spill;
    if (!S.oppsett.krav || sp.tur === 0) return -1;
    const forrige = sisteTur(sp);
    if ((forrige && kravFor(forrige.krav)) || Math.random() >= 0.4) return -1;
    return R.heltall(0, KRAV.length - 1);
  }

  // Hviskeleken needs four: with fewer, someone would be shown a drawing of their own guess.
  const MIN_HVISK = 4;
  const hviskLov = (antall) => antall >= MIN_HVISK;
  const modusFor = (S) => (S.oppsett.modus === "hvisk" && hviskLov(S.antall) ? "hvisk" : "tegn");

  // ---------- Records (this phone) ----------
  // { raskest: { sek, ord }, duo: { "6-60": 5 } }: the fastest guess ever, and for two players
  // (who play together) the most drawings guessed per game length and drawing time.
  const REKORD = "kunstneren.rekord";
  function rekorder() {
    const r = R.les(REKORD, null);
    const ut = { raskest: null, duo: {} };
    if (!r || typeof r !== "object") return ut;
    if (r.raskest && Number.isFinite(r.raskest.sek) && r.raskest.sek >= 1) ut.raskest = { sek: Math.round(r.raskest.sek), ord: String(r.raskest.ord || "").slice(0, 60) };
    if (r.duo && typeof r.duo === "object") {
      for (const k of Object.keys(r.duo)) if (/^\d{1,2}-\d{2}$/.test(k) && Number.isInteger(r.duo[k]) && r.duo[k] >= 0) ut.duo[k] = r.duo[k];
    }
    return ut;
  }
  const duoNokkel = (sp) => `${sp.rekke.length}-${sp.tid}`;

  // ---------- Finished drawings in their own storage keys ----------
  // The kit saves the game on every stroke and every few seconds. A finished drawing never
  // changes, so it is written once to its own key («kunstneren.tegn.3»: turn or chain step 3)
  // and left out of that save (see `lagre` in R.start): the save per stroke then only holds the
  // drawing in progress. In memory nothing differs: turns and steps keep their strokes in `s`.
  const TEGNENOKKEL = "kunstneren.tegn.";
  const MAKS_PLASSER = 64; // more turns or steps than any game has (20 players × 3 rounds = 60)
  const utskilt = new Set(); // the places that are safely in their own key, for the game in memory
  const nyId = () => Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

  function lagreTegning(sp, plass, strek) {
    utskilt.delete(plass);
    if (!sp || !sp.id || !(plass >= 0 && plass < MAKS_PLASSER)) return;
    R.skriv(TEGNENOKKEL + plass, { id: sp.id, s: strek });
    // The kit's write is silent when storage is full or blocked: only trust what can be read back.
    const lest = R.les(TEGNENOKKEL + plass, null);
    if (lest && lest.id === sp.id && Array.isArray(lest.s) && lest.s.length === strek.length) utskilt.add(plass);
  }
  function hentTegning(sp, plass) {
    const lest = R.les(TEGNENOKKEL + plass, null);
    if (!lest || lest.id !== sp.id || !Array.isArray(lest.s) || !lest.s.every((t) => typeof t === "string")) return null;
    utskilt.add(plass);
    return lest.s;
  }
  // A game is replaced or thrown away: its drawings go too.
  function ryddTegninger() {
    utskilt.clear();
    for (let n = 0; n < MAKS_PLASSER; n++) R.fjern(TEGNENOKKEL + n);
  }
  function kastSpill(S) {
    S.spill = null;
    ryddTegninger();
  }

  // A word that matches the chosen categories and level, not used before in this game.
  function trekkOrd(S, unntak) {
    const o = S.oppsett;
    const kat = new Set(o.kategorier.length ? o.kategorier : ALLE_KAT);
    const brukt = new Set((S.spill && S.spill.brukt) || []);
    const passer = (i) => kat.has(ALLE[i].k) && (!o.niva || ALLE[i].n === o.niva) && ALLE[i].o !== unntak;
    let i = stokk.neste((n) => passer(n) && !brukt.has(ALLE[n].o));
    if (i < 0) i = stokk.neste(passer);
    if (i < 0) i = stokk.neste();
    const w = ALLE[i];
    if (S.spill && S.spill.brukt) S.spill.brukt.push(w.o);
    return { o: w.o, n: w.n, k: w.k };
  }
  const ordTekst = (ord) => stor(ord.o);
  // Same word, give or take an article or an ending (bil, en bil, bilen, biler …; a car, cars;
  // en bil, bilen, bilerne). Each edition has its own articles and endings.
  const BOYNING = {
    nb: [/^(en|ei|et|ett) /, /(ene|ane|en|et|er|ar|a|e)$/],
    en: [/^(a|an|the) /, /(es|s)$/],
    da: [/^(en|et|den|det) /, /(erne|ene|en|et|er|e)$/],
  }[R.sprak] || [/^(en|ei|et|ett) /, /(ene|ane|en|et|er|ar|a|e)$/];
  const rot = (t) =>
    R.normaliser(t)
      .replace(BOYNING[0], "")
      .split(" ")
      .map((o) => (o.length > 4 ? o.replace(BOYNING[1], "") : o))
      .join(" ");
  const likOrd = (a, b) => R.normaliser(a) === R.normaliser(b) || rot(a) === rot(b);
  const ordPille = (ord) => {
    if (ord.egen) return `✍️ ${esc(Number.isInteger(ord.i) && ord.i >= 0 ? R.t("Skrevet av {navn}", { navn: R.navn(ord.i) }) : R.t("Egen startsetning"))}`;
    const k = kategori(ord.k);
    return `${k ? `${esc(k.ikon)} ${esc(k.navn)} · ` : ""}${esc(NIVANAVN[ord.n] || "")}`;
  };

  // A game is in progress until it reaches Kåringen (the home screen, the front page and the
  // kit's wake lock all ask this).
  const iGang = (S) => !!(S.spill && !S.spill.ferdig);

  // --- Tegn og gjett ---

  function startTegn(S) {
    const o = S.oppsett;
    const antall = S.antall;
    const lag = lagLov(antall, o.lag) ? o.lag : 0;
    ryddTegninger();
    S.spill = {
      modus: "tegn",
      id: nyId(),
      antall,
      lag,
      // Two players would both get a point for every guess and always share the win: they play
      // together instead, and count how many drawings they get.
      samarbeid: antall === 2,
      tid: o.tid,
      rekke: tegneRekke(antall, lag, runderFor(S), nesteStarter(S)),
      tur: 0,
      poeng: Array(lag || antall).fill(0),
      historikk: [],
      brukt: [],
      her: "ord",
    };
    nyTur(S);
    R.statistikk("start", { modus: S.spill.samarbeid ? "duo" : lag ? "lag" : "tegn", spillere: antall, lag, tid: o.tid, tegninger: S.spill.rekke.length, krav: !!o.krav });
  }

  function nyTur(S) {
    const sp = S.spill;
    sp.tegner = sp.rekke[sp.tur];
    Object.assign(sp, { ord: trekkOrd(S), krav: trekkKrav(S), sett: false, byttet: 0, strek: [], angret: [], verktoy: { f: 0, s: 0 }, igjen: sp.tid, pause: false, fase: "ord" });
  }

  // ok: guessed or not. Teams: the drawer's team gets the point. Two players: no points, they
  // count the drawings together. Everyone against everyone: the drawer gets a point at once, the
  // guesser when the table has said who it was (the chips on the answer screen, see H.gjetter).
  // The turn remembers where the decision was made, so «Angre» on the answer can take it back.
  function avsluttTur(S, ok) {
    const sp = S.spill;
    const angre = { fase: sp.fase === "ute" ? "ute" : "tegn", igjen: sp.igjen };
    const pluss = {};
    if (ok && !sp.samarbeid) {
      pluss[sp.lag ? lagFor(sp, sp.tegner) : sp.tegner] = 1;
      for (const k of Object.keys(pluss)) sp.poeng[k] += 1;
    }
    sp.historikk.push({ t: sp.tegner, o: sp.ord, s: sp.strek, ok: !!ok, g: -1, sek: Math.max(1, Math.round(sp.tid - sp.igjen)), pluss, angre, krav: kravFor(sp.krav) ? sp.krav : -1 });
    lagreTegning(sp, sp.historikk.length - 1, sp.strek);
    sp.strek = [];
    sp.angret = [];
    sp.fase = "resultat";
  }
  const sisteTur = (sp) => sp.historikk[sp.historikk.length - 1] || null;
  // Everyone against everyone: a guessed drawing waits for the table to say who guessed it.
  const velgerGjetter = (sp) => !sp.lag && !sp.samarbeid;
  const venterGjetter = (sp) => {
    const tur = sisteTur(sp);
    return !!(tur && tur.ok && velgerGjetter(sp) && !(tur.g >= 0));
  };

  function rader(sp, pluss) {
    return sp.poeng.map((p, n) => Object.assign(sp.lag ? { lag: n } : { i: n }, { poeng: p, pluss: pluss && pluss[n] ? pluss[n] : 0 }));
  }

  // The game is over (the last drawing, or «Avslutt» with drawings played): records, statistics
  // and the evening's scoreboard, exactly once, and on to Kåringen.
  function ferdigTegn(S) {
    const sp = S.spill;
    if (!sp.ferdig) {
      sp.ferdig = true;
      const ok = sp.historikk.filter((t) => t.ok);
      const hele = sp.historikk.length >= sp.rekke.length;
      const rek = rekorder();
      const ny = { raskest: false, duo: false, gmlDuo: null };
      // (A «guess» of an empty sheet is a slip of the finger, not a record.)
      const raskest = ok.filter((t) => harTegnet(t.s)).sort((a, b) => a.sek - b.sek)[0];
      if (raskest && (!rek.raskest || raskest.sek < rek.raskest.sek)) {
        ny.raskest = !!rek.raskest; // the first one just sets the mark
        rek.raskest = { sek: raskest.sek, ord: ordTekst(raskest.o) };
      }
      if (sp.samarbeid) {
        const gml = rek.duo[duoNokkel(sp)];
        ny.gmlDuo = gml == null ? null : gml;
        // Only a whole game counts: a game cut short has fewer drawings to get.
        if (hele && (gml == null || ok.length > gml)) {
          ny.duo = gml != null;
          rek.duo[duoNokkel(sp)] = ok.length;
        }
      }
      R.skriv(REKORD, rek);
      sp.rekord = ny;
      R.statistikk("ferdig", { modus: sp.samarbeid ? "duo" : sp.lag ? "lag" : "tegn", tegninger: sp.historikk.length, gjettet: ok.length, hele, rekord: ny.raskest || ny.duo });
      if (!sp.samarbeid) R.kveld.registrer(rader(sp).map((r) => (r.lag != null ? { lag: r.lag, poeng: r.poeng } : { i: r.i, poeng: r.poeng })));
    }
    R.gaTil("slutt");
  }

  // --- Hviskeleken ---

  // Who plays each step of a chain: everyone exactly once in seat order (twice with two rounds),
  // drawing and guessing in turn, and nobody sits out. The chain always ends on a guess, so with
  // an odd number of steps the last drawing goes to the whole table (BORD), who guess it together
  // before the chain is shown. Four players or more: with fewer, a guesser would be handed a
  // drawing of their own guess. Nobody who saw the secret word ever makes the last guess.
  const BORD = -1;
  function kjedeRekke(antall, start, runder) {
    const rekke = Array.from({ length: antall * (runder === 2 ? 2 : 1) }, (_, k) => (start + k) % antall);
    if (rekke.length % 2) rekke.push(BORD);
    return rekke;
  }
  const hNavn = (i) => (i === BORD ? R.t("Hele bordet") : R.navn(i));
  const hAvatar = (i, storrelse) => (i === BORD ? `<span class="avatar ${storrelse || ""} kunst-bord" aria-hidden="true">👀</span>` : R.avatar(i, storrelse));

  function startHvisk(S) {
    const o = S.oppsett;
    const antall = S.antall;
    const forste = nesteStarter(S);
    ryddTegninger();
    S.spill = {
      modus: "hvisk",
      id: nyId(),
      antall,
      tid: o.htid,
      start: forste,
      rekke: kjedeRekke(antall, forste, o.lengde),
      steg: [],
      na: 0,
      vist: 1,
      brukt: [],
      strek: [],
      angret: [],
      verktoy: { f: 0, s: 0 },
      igjen: o.htid,
      ute: false,
      utkast: "",
      her: "hgi",
    };
    // «Skriv startsetningen selv»: the first player types it on a screen of its own (hskriv).
    S.spill.ord = o.egen ? { o: "", egen: true, i: S.spill.rekke[0] } : trekkOrd(S);
    R.statistikk("start", { modus: "hvisk", spillere: antall, steg: S.spill.rekke.length, tid: o.htid, egen: !!o.egen });
  }
  const hTegner = (k) => k % 2 === 0;
  // How the guesses of a finished chain went: the number that hit, and whether the word made it.
  function kjedeFasit(sp) {
    const L = sp.rekke.length;
    let traff = 0;
    for (let k = 1; k < L; k += 2) if (likOrd(sp.steg[k].g, hMotiv(sp, k - 1))) traff += 1;
    return { traff, gjetninger: L / 2, sist: sp.steg[L - 1].g, hele: likOrd(sp.steg[L - 1].g, sp.ord.o) };
  }
  // What a drawing step has to draw: the word (first step) or the guess before it.
  const hMotiv = (sp, k) => (k === 0 ? ordTekst(sp.ord) : sp.steg[k - 1].g);
  // A chain that starts from a sentence of one's own gets room for sentences in its guesses too.
  const gjettMaks = (sp) => (sp && sp.ord && sp.ord.egen ? MAKS_SETNING : MAKS_GJETT);
  const startTittel = (sp) => (sp.ord.egen ? R.t("Startsetningen") : R.t("Startordet"));

  function nyttHSteg(S) {
    const sp = S.spill;
    Object.assign(sp, { strek: [], angret: [], verktoy: { f: 0, s: 0 }, igjen: sp.tid, ute: false, utkast: "" });
  }

  // Stroke list behind a data-ark key: "na" (the drawing in progress), "t3" (turn 3), "h2" (chain step 2).
  function strekFor(S, nokkel) {
    const sp = S.spill;
    if (!sp) return null;
    if (nokkel === "na") return sp.strek || null;
    const n = Number(nokkel.slice(1));
    if (nokkel[0] === "t" && sp.historikk && sp.historikk[n]) return sp.historikk[n].s;
    if (nokkel[0] === "h" && sp.steg && sp.steg[n]) return sp.steg[n].s;
    if (nokkel[0] === "k" && sp.kjeder) {
      const [c, x] = nokkel.slice(1).split("-").map(Number);
      const ledd = sp.kjeder[c] && sp.kjeder[c].ledd[x];
      return ledd && Array.isArray(ledd.s) ? ledd.s : null;
    }
    return null;
  }

  // ---------- Timer ----------

  function lagKlokke(S, autostart) {
    const sp = S.spill;
    if (!sp.tid) return null;
    const t = new R.Timer({
      id: "kunst-tid",
      sekunder: Math.max(0.2, sp.igjen),
      vedTikk: (sek) => {
        sp.igjen = t.igjen;
        if (sek % 5 === 0) R.lagre(); // often enough for a reload, rarely enough to stay smooth
      },
      vedSlutt: () => {
        t.igjenMs = 0; // a finished kit timer would otherwise show its start time again
        tidUte(S);
      },
    });
    t.total = sp.tid;
    if (autostart) t.start();
    else t.tegn();
    return t;
  }

  // Draws the ring for the current state, also when no timer is running (after time is up).
  function tegnKlokke(S) {
    const t = R.timer("kunst-tid");
    if (t) return t.tegn();
    const el = document.getElementById("kunst-tid");
    if (!el || !S.spill || !S.spill.tid) return;
    const fyll = el.querySelector(".fyll");
    const omkrets = 2 * Math.PI * 54;
    if (fyll) {
      fyll.style.strokeDasharray = String(omkrets);
      fyll.style.strokeDashoffset = String(omkrets * (1 - Math.max(0, S.spill.igjen) / S.spill.tid));
    }
    el.classList.toggle("ferdig", S.spill.igjen <= 0);
    el.classList.toggle("pause", S.spill.igjen > 0);
  }

  function stoppKlokke(S) {
    const t = R.timer("kunst-tid");
    if (!t) return;
    if (S.spill && !t.ferdig) S.spill.igjen = t.igjen;
    t.stopp();
  }

  function tidUte(S) {
    const sp = S.spill;
    if (!sp) return;
    sp.igjen = 0;
    if (sp.modus === "tegn") {
      if (sp.fase !== "tegn") return;
      sp.fase = "ute";
    } else sp.ute = true;
    R.vis();
  }

  // ---------- Binding canvases and tools after each render ----------

  let brett = null; // the live board on screen, if any
  const visninger = new Map(); // data-ark key → Visning
  let spillAvNeste = null; // key of a drawing that should replay as soon as it is shown

  function kanTegne(S) {
    const sp = S.spill;
    if (!sp) return false;
    if (sp.modus === "tegn") return sp.fase === "tegn" && !sp.pause;
    return !sp.ute;
  }

  function nyStrek(S, tekst) {
    const sp = S.spill;
    if (!plassTil(sp, tekst.length)) {
      R.toast(FULLT);
      if (brett) brett.tegnAlt();
      return;
    }
    sp.strek.push(tekst);
    sp.angret = [];
    R.lagre();
    oppdaterVerktoy(S);
    // The word is settled once the drawing has begun (the button keeps its space, so nothing moves).
    const bytt = R.$('#skjerm [data-h="hbytt"]');
    if (bytt) {
      bytt.disabled = true;
      bytt.style.visibility = "hidden";
    }
  }

  // A finger on the sheet: hide the "Tegn her" hint, and in a chain drawing start the clock
  // ("time runs while you draw").
  function vedStrekStart(S) {
    const sp = S.spill;
    const tips = R.$("#skjerm .kunst-tegnher");
    if (tips) tips.hidden = true;
    if (sp.modus !== "hvisk") return;
    const t = R.timer("kunst-tid");
    if (t && !t.kjorer && !t.ferdig) {
      t.start();
      // Keep the hint's space: the sheet must not move under the finger mid-stroke.
      const hint = R.$("#kunst-tidhint");
      if (hint) hint.style.visibility = "hidden";
    }
  }

  function oppdaterVerktoy(S) {
    const sp = S.spill;
    const rot = R.$("#skjerm");
    if (!sp || !rot) return;
    const nett = paNett(sp);
    const d = nett ? nettVerktoyData(S) : sp; // (on the net: the drawing this phone makes)
    if (!d || !d.verktoy) return;
    const pre = nett ? "n-" : "";
    const v = d.verktoy;
    R.$$(`[data-h="${pre}farge"]`, rot).forEach((b) => b.setAttribute("aria-pressed", String(v.f === Number(b.dataset.v))));
    R.$$(`[data-h="${pre}visk"]`, rot).forEach((b) => b.setAttribute("aria-pressed", String(v.f < 0)));
    R.$$(`[data-h="${pre}storrelse"]`, rot).forEach((b) => b.setAttribute("aria-pressed", String(v.s === Number(b.dataset.v))));
    const boks = R.$(".kunst-verktoy", rot);
    if (boks) boks.style.setProperty("--kunst-farge", v.f < 0 ? PAPIR : FARGER[v.f][1]);
    const sett = (h, av) => {
      const b = R.$(`[data-h="${pre}${h}"]`, rot);
      if (b) b.disabled = av;
    };
    sett("angre", !d.strek.length);
    sett("gjenta", !d.angret.length);
    sett("tom", !harTegnet(d.strek));
    const tips = R.$(".kunst-tegnher", rot);
    if (tips) tips.hidden = harTegnet(d.strek) || !(nett ? kanTegneNett(S) : kanTegne(S));
  }

  // Peek at the word while drawing (Tegn og gjett). A finger holds the eye and the word shows for
  // as long as it stays there. A keyboard or a screen reader can't hold: Enter, space or an
  // activation without a pointer switches the word on, and the same again (or Escape, or moving
  // on) switches it off. The button says which state it is in; the word itself is never
  // announced by itself, since the others in the room must not hear it.
  function bindTitt(S, rot) {
    const knapp = R.$("#kunst-titt", rot);
    const boble = R.$("#kunst-titt-boble", rot);
    if (!knapp || !boble) return;
    let apen = false;
    let holder = false; // a finger (or the mouse) is down on the eye
    let slapp = -1e9; // when it last let go: the click that follows a hold is not a switch
    // Small and right by the button (under the drawer's thumb), never big on the sheet the others watch.
    const vis = (pa, si) => {
      pa = !!pa;
      if (pa === apen) return;
      apen = pa;
      boble.innerHTML = pa && S.spill && S.spill.ord ? `<small>${esc(R.t("Snu mobilen før du titter"))}</small><b>${esc(ordTekst(S.spill.ord))}</b>` : "";
      boble.hidden = !pa;
      knapp.setAttribute("aria-pressed", String(pa));
      if (si) R.si(pa ? R.t("Ordet vises ved siden av knappen. Trykk en gang til for å skjule det.") : R.t("Ordet er skjult."));
    };
    const slipp = () => {
      if (holder) slapp = performance.now();
      holder = false;
      vis(false);
    };
    const lyttere = [
      ["pointerdown", (e) => {
        e.preventDefault();
        holder = true;
        try {
          knapp.setPointerCapture(e.pointerId);
        } catch (feil) {
          /* ignore */
        }
        vis(true);
      }],
      ["pointerup", slipp],
      ["pointercancel", slipp],
      ["lostpointercapture", slipp],
      ["keydown", (e) => {
        if (e.key === "Escape" && apen) {
          e.stopPropagation();
          vis(false, true);
        }
      }],
      // Enter, space and a screen reader's activation arrive as a click with no finger before it.
      ["click", () => {
        if (holder || performance.now() - slapp < 500) return;
        vis(!apen, true);
      }],
      ["blur", () => vis(false)],
      ["contextmenu", (e) => e.preventDefault()],
    ];
    lyttere.forEach(([t, fn]) => knapp.addEventListener(t, fn));
    aktive.push({ stopp: () => lyttere.forEach(([t, fn]) => knapp.removeEventListener(t, fn)) });
  }

  function bindLerreter(S, rot) {
    // On the net the kit may draw the page again while a finger is drawing: the new board takes the stroke over.
    const arv = brett && brett.na && brett.peker != null && paNett(S.spill) ? { na: brett.na, peker: brett.peker, type: brett.type } : null;
    if (arv) brett.na = null;
    ryddLerreter();
    visninger.clear();
    brett = null;
    skue = null;
    const levende = R.$(".kunst-ark.levende", rot);
    if (levende && paNett(S.spill)) {
      brett = nettBrett(S, levende);
      if (arv) brett.arv(arv);
      aktive.push(brett);
      oppdaterVerktoy(S);
    } else if (levende && S.spill) {
      const sp = S.spill;
      brett = new Brett(levende, {
        strek: () => sp.strek,
        verktoy: () => sp.verktoy,
        kan: () => kanTegne(S) && plassTil(sp, 8),
        vedStrek: (t) => nyStrek(S, t),
        vedStart: () => vedStrekStart(S),
        vedLast: () => {
          if (sp.modus === "tegn" && sp.pause) R.toast(R.t("Trykk «Fortsett» for å tegne videre"));
          else if (!plassTil(sp, 8)) R.toast(FULLT);
          else R.toast(R.t("Tiden er ute!"));
        },
      });
      aktive.push(brett);
      oppdaterVerktoy(S);
    }
    R.$$(".kunst-ark[data-ark]", rot).forEach((ark) => {
      const strek = strekFor(S, ark.dataset.ark);
      if (!strek) return;
      const v = new Visning(ark, strek, ark.dataset.ark === spillAvNeste);
      visninger.set(ark.dataset.ark, v);
      aktive.push(v);
    });
    spillAvNeste = null;
    const skueArk = R.$(".kunst-ark.skue", rot);
    if (skueArk && paNett(S.spill)) {
      skue = new Skue(skueArk, () => S.spill);
      aktive.push(skue);
    }
    bindTitt(S, rot);
    if (paNett(S.spill)) nettUr(S);
    else tegnKlokke(S);
    // No pinch-zoom, scrolling or iOS page gestures anywhere on a drawing screen.
    const fast = R.$(".kunst-fast", rot);
    if (fast) {
      const nei = (e) => {
        if (e.cancelable) e.preventDefault();
      };
      const flyttNei = (e) => {
        if (e.touches && e.touches.length > 1) nei(e);
      };
      fast.addEventListener("touchmove", flyttNei, { passive: false });
      fast.addEventListener("gesturestart", nei);
      aktive.push({
        stopp() {
          fast.removeEventListener("touchmove", flyttNei, { passive: false });
          fast.removeEventListener("gesturestart", nei);
        },
      });
    }
  }

  // Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Ctrl+Y) while drawing with a keyboard.
  document.addEventListener("keydown", (e) => {
    if (!brett || !(e.ctrlKey || e.metaKey) || R.arkApent()) return;
    const el = e.target;
    if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "z" || k === "y") {
      e.preventDefault();
      const pre = paNett(R.S && R.S.spill) ? "n-" : "";
      if (k === "y" || e.shiftKey) H[pre + "gjenta"](null, e, R.S);
      else H[pre + "angre"](null, e, R.S);
    }
  });

  // A hidden tab (phone locked, app switch) pauses the clock, so nobody loses time. (Not on the
  // net: the others go on.)
  document.addEventListener("visibilitychange", () => {
    const S = R.S;
    const sp = S && S.spill;
    if (!sp || paNett(sp)) return;
    const t = R.timer("kunst-tid");
    if (document.hidden) {
      if (t && t.kjorer) {
        t.pause();
        sp.igjen = t.igjen;
        if (sp.modus === "tegn") sp.pause = true;
        R.lagre();
      }
    } else if (sp.modus === "tegn" && sp.pause && S.skjerm === "tegn") R.vis();
  });

  // Drawing screens fill the screen exactly: no page scroll, no pull-to-refresh, no zoom.
  const fastSide = (pa) => document.documentElement.classList.toggle("kunst-lerretside", !!pa);

  // ---------- A picture to share: the chain or the exhibition on one canvas ----------

  const BILDEFONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif';
  const BILDE_B = 960;
  const KANT = 56;

  function brytLinjer(ctx, tekst, maks) {
    const ut = [];
    let linje = "";
    // Words too long for a line are split into pieces that fit.
    const ordene = [];
    for (const o of String(tekst).split(/\s+/).filter(Boolean)) {
      if (ctx.measureText(o).width <= maks) {
        ordene.push(o);
        continue;
      }
      let bit = "";
      for (const tegn of o) {
        if (bit && ctx.measureText(bit + tegn).width > maks) {
          ordene.push(bit);
          bit = "";
        }
        bit += tegn;
      }
      if (bit) ordene.push(bit);
    }
    for (const o of ordene) {
      const prov = linje ? linje + " " + o : o;
      if (!linje || ctx.measureText(prov).width <= maks) linje = prov;
      else {
        ut.push(linje);
        linje = o;
      }
    }
    if (linje) ut.push(linje);
    return ut.length ? ut : [""];
  }

  function rundRekt(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  function bildeTegning(ctx, strek, x, y, w) {
    const h = w / FORHOLD;
    ctx.save();
    ctx.fillStyle = "#f1dcc0";
    rundRekt(ctx, x, y + 8, w, h, 22);
    ctx.fill();
    rundRekt(ctx, x, y, w, h, 22);
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(w / B, h / HOY);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    tegnAlle(ctx, strek);
    ctx.restore();
    return h + 8;
  }

  function bildeTekst(ctx, tekst, x, y, maks, storrelse, farge, vekt, midt) {
    ctx.font = `${vekt || 900} ${storrelse}px ${BILDEFONT}`;
    ctx.fillStyle = farge;
    ctx.textAlign = midt ? "center" : "left";
    ctx.textBaseline = "top";
    const linjer = brytLinjer(ctx, tekst, maks);
    linjer.forEach((l, i) => ctx.fillText(l, midt ? x + maks / 2 : x, y + i * storrelse * 1.18));
    return linjer.length * storrelse * 1.18;
  }

  // Lays out the picture. Called twice: first only measuring (tegn = false) to know the height,
  // then drawing on a canvas of exactly that height.
  function bildeOppsett(S, ctx, tegn) {
    const sp = S.spill;
    const bredde = BILDE_B - 2 * KANT;
    // Draws (or only measures) wrapped text with its top at ty; returns its height.
    const skriv = (t, x, ty, maks, str, farge, vekt, midt) => {
      if (tegn) return bildeTekst(ctx, t, x, ty, maks, str, farge, vekt, midt);
      ctx.font = `${vekt || 900} ${str}px ${BILDEFONT}`;
      return brytLinjer(ctx, t, maks).length * str * 1.18;
    };
    let y = KANT;
    if (sp.modus === "hvisk") {
      const L = sp.rekke.length;
      const sist = sp.steg[L - 1] ? sp.steg[L - 1].g : "";
      y += skriv(`${R.app.navn} · ${R.t("Hviskeleken")}`.toLocaleUpperCase(R.lokale), KANT, y, bredde, 26, "#a08cc8", 800, true) + 14;
      y += skriv(R.t("Fra «{fra}» til «{til}»", { fra: ordTekst(sp.ord), til: sist }), KANT, y, bredde, 52, "#fff1dd", 900, true) + 44;
      const venstre = 430;
      const hx = KANT + venstre + 48;
      const hb = BILDE_B - KANT - hx;
      for (let k = 0; k < L; k += 2) {
        const tegning = sp.steg[k];
        const gjett = sp.steg[k + 1];
        const motiv = hMotiv(sp, k);
        // Left: who drew what, and the drawing. Right: the guess that came of it.
        let vy = y + skriv(R.t("{navn} tegnet «{motiv}»", { navn: hNavn(tegning.i), motiv }), KANT, y, venstre, 28, "#cdbce9", 800) + 12;
        vy += tegn ? bildeTegning(ctx, tegning.s, KANT, vy, venstre) : venstre / FORHOLD + 8;
        let hy = y + 96;
        if (gjett) {
          if (tegn) {
            ctx.strokeStyle = "#6a4fa0";
            ctx.lineWidth = 6;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.moveTo(hx - 40, hy + 120);
            ctx.lineTo(hx - 12, hy + 120);
            ctx.moveTo(hx - 22, hy + 108);
            ctx.lineTo(hx - 10, hy + 120);
            ctx.lineTo(hx - 22, hy + 132);
            ctx.stroke();
          }
          hy += skriv(R.t("{navn} gjettet", { navn: hNavn(gjett.i) }), hx, hy, hb, 28, "#cdbce9", 800) + 12;
          ctx.font = `900 44px ${BILDEFONT}`;
          const linjer = brytLinjer(ctx, R.t("«{tekst}»", { tekst: gjett.g }), hb - 48);
          const bobleH = linjer.length * 52 + 40;
          if (tegn) {
            ctx.fillStyle = likOrd(gjett.g, motiv) ? "#3de3b0" : "#f7a6ff";
            rundRekt(ctx, hx, hy, hb, bobleH, 28);
            ctx.fill();
            ctx.fillStyle = "#170e2b";
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            linjer.forEach((l, i) => ctx.fillText(l, hx + 24, hy + 22 + i * 52));
          }
          hy += bobleH;
        }
        y = Math.max(vy, hy) + 52;
      }
    } else {
      const r = rader(sp);
      const topp = Math.max(0, ...r.map((x) => x.poeng));
      const vinnere = topp > 0 ? r.filter((x) => x.poeng === topp).map((x) => (x.lag != null ? lagNavn(x.lag) : R.navn(x.i))) : [];
      y += skriv(`${R.app.navn} · ${R.t("Tegn og gjett")}`.toLocaleUpperCase(R.lokale), KANT, y, bredde, 26, "#a08cc8", 800, true) + 14;
      y += skriv(R.t("Kveldens utstilling"), KANT, y, bredde, 56, "#fff1dd", 900, true) + 10;
      if (sp.samarbeid) y += skriv(R.t("Vi klarte {n} av {av} sammen", { n: sp.historikk.filter((t) => t.ok).length, av: sp.historikk.length }), KANT, y, bredde, 32, "#f7a6ff", 800, true) + 10;
      else if (vinnere.length) y += skriv(`${R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(vinnere), n: vinnere.length })} · ${R.flertall(topp, "poeng", "poeng")}`, KANT, y, bredde, 32, "#f7a6ff", 800, true) + 10;
      y += 30;
      const kol = sp.historikk.length > 12 ? 3 : 2;
      const mellom = 28;
      const w = (bredde - (kol - 1) * mellom) / kol;
      for (let n = 0; n < sp.historikk.length; n += kol) {
        let radH = 0;
        for (let c = 0; c < kol && n + c < sp.historikk.length; c++) {
          const tur = sp.historikk[n + c];
          const x = KANT + c * (w + mellom);
          let h = (tegn ? bildeTegning(ctx, tur.s, x, y, w) : w / FORHOLD + 8) + 12;
          h += skriv(ordTekst(tur.o), x, y + h, w, kol === 3 ? 30 : 36, "#fff1dd", 900);
          h += skriv(`${R.navn(tur.t)} ${tur.ok ? "✓" : "✗"}${kravFor(tur.krav) ? ` · ${kravFor(tur.krav).kort.toLocaleLowerCase(R.lokale)}` : ""}`, x, y + h, w, kol === 3 ? 22 : 26, "#a08cc8", 700);
          radH = Math.max(radH, h);
        }
        y += radH + 36;
      }
    }
    y += skriv(R.t("Tegnet på rusj.no"), KANT, y, bredde, 28, "#a08cc8", 800, true) + KANT;
    return Math.ceil(y);
  }

  let delbilde = null;
  async function lagDelbilde(S) {
    const lerret = document.createElement("canvas");
    lerret.width = BILDE_B;
    lerret.height = 10;
    const hoyde = bildeOppsett(S, lerret.getContext("2d"), false);
    lerret.height = Math.min(hoyde, 16000);
    const ctx = lerret.getContext("2d");
    ctx.fillStyle = "#150c28";
    ctx.fillRect(0, 0, lerret.width, lerret.height);
    bildeOppsett(S, ctx, true);
    const blob = await new Promise((ok) => lerret.toBlob(ok, "image/png"));
    if (!blob) throw new Error("Kunne ikke lage bildet");
    if (delbilde) URL.revokeObjectURL(delbilde.url);
    const navn = S.spill.modus === "hvisk" ? "kunstneren-hviskeleken.png" : "kunstneren-utstilling.png";
    delbilde = { blob, url: URL.createObjectURL(blob), navn, fil: typeof File === "function" ? new File([blob], navn, { type: "image/png" }) : null };
    return delbilde;
  }

  const kanDeleFil = () => {
    try {
      return !!(delbilde && delbilde.fil && navigator.canShare && navigator.canShare({ files: [delbilde.fil] }));
    } catch (e) {
      return false;
    }
  };

  // ---------- Markup ----------

  // sp: { verktoy, strek, angret }; pre: put in front of the actions (the net: "n-").
  function verktoyHtml(sp, last, pre = "") {
    const v = sp.verktoy;
    const farger = FARGER.map(
      ([navn, hex], i) => `<button type="button" class="kunst-farge" data-h="${pre}farge" data-v="${i}" data-stille style="--f: ${hex}" aria-pressed="${v.f === i}" aria-label="${navn}"></button>`,
    ).join("");
    return `<fieldset class="kunst-verktoy"${last ? " disabled" : ""} style="--kunst-farge: ${v.f < 0 ? PAPIR : FARGER[v.f][1]}">
      <legend class="vh">${esc(R.t("Tegneverktøy"))}</legend>
      <div class="kunst-palett">${farger}<button type="button" class="kunst-visk" data-h="${pre}visk" data-stille aria-pressed="${v.f < 0}" aria-label="${esc(R.t("Viskelær"))}">${IKON.visk}</button></div>
      <div class="kunst-rad">
        <button type="button" class="kunst-str" data-h="${pre}storrelse" data-v="0" data-stille aria-pressed="${v.s === 0}" aria-label="${esc(R.t("Tynn strek"))}"><i></i></button>
        <button type="button" class="kunst-str tykk" data-h="${pre}storrelse" data-v="1" data-stille aria-pressed="${v.s === 1}" aria-label="${esc(R.t("Tykk strek"))}"><i></i></button>
        <span class="kunst-luft"></span>
        <button type="button" class="kunst-handling" data-h="${pre + "angre"}" aria-label="${esc(R.t("Angre"))}"${sp.strek.length ? "" : " disabled"}>${IKON.angre}<span>${esc(R.t("Angre"))}</span></button>
        <button type="button" class="kunst-handling" data-h="${pre}gjenta" aria-label="${esc(R.t("Gjør om"))}"${sp.angret.length ? "" : " disabled"}>${IKON.gjenta}</button>
        <button type="button" class="kunst-handling" data-h="${pre}tom" aria-label="${esc(R.t("Tøm arket"))}"${harTegnet(sp.strek) ? "" : " disabled"}>${IKON.tom}<span>${esc(R.t("Tøm"))}</span></button>
      </div>
    </fieldset>`;
  }

  // Progress dots in the colour of the player who has (or had) each step.
  const kjedePrikker = (sp) =>
    `<div class="fremdrift" aria-hidden="true">${sp.rekke
      .map((i, k) => `<span class="prikk ${k === sp.na ? "na" : k < sp.na ? "ferdig" : ""}" style="--pf: ${i === BORD ? "var(--papir)" : `var(--p${(i % 20) + 1})`}"></span>`)
      .join("")}</div>`;

  // One link of the chain in the gallery: k = -1 is the starting word, then step k.
  function leddHtml(sp, k, ny) {
    const klasse = ny ? " ny" : "";
    if (k < 0) {
      return `<li class="kunst-ledd start${klasse}"><p class="etikett">${esc(startTittel(sp))}</p><p class="kunst-ordet">${esc(ordTekst(sp.ord))}</p><p class="kort-pille">${ordPille(sp.ord)}</p></li>`;
    }
    const st = sp.steg[k];
    const navn = hNavn(st.i);
    const hvem = `<p class="kunst-hvem-liten">${hAvatar(st.i)}<span>${esc(hTegner(k) ? R.t("{navn} tegnet", { navn: "{navn}" }) : R.t("{navn} gjettet", { navn: "{navn}" })).replace("{navn}", () => `<b>${esc(navn)}</b>`)}</span></p>`;
    if (hTegner(k)) {
      return `<li class="kunst-ledd tegning${klasse}">${hvem}<button type="button" class="kunst-spillknapp" data-h="spill-av" data-v="h${k}" aria-label="${esc(R.t("Spill av tegningen til {navn}", { navn }))}">${visArk("h" + k, R.t("Tegningen til {navn}", { navn }))}<span class="kunst-spill-ikon">${IKON.spill}</span></button></li>`;
    }
    const treff = likOrd(st.g, hMotiv(sp, k - 1));
    return `<li class="kunst-ledd gjett${klasse}">${hvem}<p class="kunst-boble${treff ? " treff" : ""}">${esc(R.t("«{tekst}»", { tekst: st.g }))}${
      treff ? `<span class="kunst-blink" aria-hidden="true">🎯</span><span class="vh"> – ${esc(R.t("traff blink"))}</span>` : ""
    }</p></li>`;
  }

  // The gallery's dock: one link at a time, then on to the finale.
  const galleriDokk = (sp) => {
    const igjen = sp.rekke.length + 1 - Math.min(sp.vist, sp.rekke.length + 1);
    return R.ui.dokk(igjen ? R.ui.knapp(R.t("Vis neste · {n} igjen", { n: igjen }), "vis-neste") : R.ui.knapp(R.t("Til kåringen"), "hkaring"));
  };

  const lagNavn = (l) => R.lagNavn(l);
  const turTittel = (S) => R.t("Tegning {n}/{av}", { n: S.spill.tur + 1, av: S.spill.rekke.length });
  const stegTittel = (S) => R.t("Steg {n}/{av}", { n: Math.min(S.spill.na + 1, S.spill.rekke.length), av: S.spill.rekke.length });

  function estimat(S) {
    const o = S.oppsett;
    if (modusFor(S) === "tegn") {
      const lag = lagLov(S.antall, o.lag) ? o.lag : 0;
      const turer = tegneRekke(S.antall, lag, runderFor(S), 0).length;
      return R.t("{tegninger} · ca. {n} min", { tegninger: R.flertall(turer, "tegning", "tegninger"), n: Math.max(2, Math.round((turer * (o.tid + 30)) / 60)) });
    }
    const steg = kjedeRekke(S.antall, 0, o.lengde).length;
    return R.t("{tegninger} og {gjetninger} · ca. {n} min", { tegninger: R.flertall(steg / 2, "tegning", "tegninger"), gjetninger: R.flertall(steg / 2, "gjetning", "gjetninger"), n: Math.max(3, Math.round(((steg / 2) * ((o.htid || 70) + 15) + (steg / 2) * 25) / 60 + 2)) });
  }

  // Two players, on the answer screen and at the end: the drawings so far as marks in a row.
  function duoStatus(sp) {
    const klart = sp.historikk.filter((t) => t.ok).length;
    const rek = rekorder().duo[duoNokkel(sp)];
    const merker = sp.rekke.map((_, k) => {
      const tur = sp.historikk[k];
      return `<i class="${tur ? (tur.ok ? "ok" : "bom") : ""}"></i>`;
    });
    return `<div class="kunst-duo">
      <p class="kunst-duo-tall"><b>${klart}</b><span>${esc(R.t("av {n}", { n: sp.historikk.length }))}</span></p>
      <div class="kunst-duo-tekst">
        <p>${esc(klart === 1 ? R.t("tegning gjettet så langt") : R.t("tegninger gjettet så langt"))}</p>
        <p class="kunst-duo-merker" aria-hidden="true">${merker.join("")}</p>
        ${rek != null ? `<p class="kunst-duo-rekord">${esc(R.t("Rekorden deres: {n} av {av}", { n: rek, av: sp.rekke.length }))}</p>` : ""}
      </div>
    </div>`;
  }

  function oppsettHtml(S) {
    const o = S.oppsett;
    const tegn = modusFor(S) === "tegn";
    const antall = S.antall;
    const valgte = new Set(o.kategorier);
    const ordAntall = ALLE.filter((w) => valgte.has(w.k) && (!o.niva || w.n === o.niva)).length;
    const lag = lagLov(antall, o.lag) ? o.lag : 0;
    const runder = runderFor(S);
    const egen = !tegn && o.egen; // the first player writes the sentence: no word card, no categories
    const sammendrag = [
      egen ? R.t("Egen startsetning") : o.kategorier.length === ALLE_KAT.length ? R.t("Alle kategorier") : R.flertall(o.kategorier.length, "kategori", "kategorier"),
      tegn ? R.t("{n} s", { n: o.tid }) : o.htid ? R.t("{n} s", { n: o.htid }) : R.t("Fri tid"),
      tegn ? R.flertall(runder, "runde", "runder") : o.lengde === 1 ? R.t("Én runde") : R.t("To runder"),
      tegn ? (lag ? R.t("{n} lag", { n: lag }) : antall === 2 ? R.t("Sammen") : R.t("Alle mot alle")) : "",
    ].filter(Boolean);
    const lagliste = lag
      ? `<div class="kunst-lagliste">${lagMedlemmer(antall, lag)
          .map((g, l) => `<p>${R.ui.lagmerke(l)}<span>${g.map((i) => esc(R.navn(i))).join(", ")}</span></p>`)
          .join("")}</div><p class="hjelp">${esc(R.t("Lagene fordeles annenhver etter lista. Laget til tegneren gjetter."))}</p>`
      : "";
    return `
      <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
      ${R.ui.fliser(
        "modus",
        [
          { v: "tegn", tittel: R.t("Tegn og gjett"), tekst: antall === 2 ? R.t("Én tegner, den andre gjetter") : R.t("Én tegner, resten gjetter i kor"), ikon: "🎨" },
          { v: "hvisk", tittel: R.t("Hviskeleken"), tekst: hviskLov(antall) ? R.t("Tegning blir gjetning blir tegning …") : R.t("Trenger fire eller flere"), ikon: "🔁", av: !hviskLov(antall) },
        ],
        tegn ? "tegn" : "hvisk",
      )}
      ${R.ui.spillere({
        min: 2,
        max: 20,
        hjelp: !tegn
          ? antall % 2
            ? R.t("Mobilen går rundt i denne rekkefølgen. Den siste tegningen gjetter hele bordet sammen.")
            : R.t("Mobilen går rundt i denne rekkefølgen.")
          : antall === 2
            ? R.t("Dere to spiller sammen: hvor mange tegninger klarer dere?")
            : R.t("Alle tegner etter tur, i denne rekkefølgen."),
      })}
      ${egen ? "" : `<section class="seksjon">
        <div class="seksjon-hode"><h2>${esc(R.t("Ordene"))}</h2><span class="tall">${esc(R.t("{n} ord", { n: ordAntall }))}</span></div>
        ${R.ui.seg("niva", [["1", NIVANAVN[1]], ["2", NIVANAVN[2]], ["3", NIVANAVN[3]], ["0", NIVANAVN[0]]], o.niva, { etikett: R.t("Vanskelighetsgrad") })}
      </section>`}
      ${
        tegn
          ? R.ui.bryter("krav", o.krav, R.t("Kunstnerkrav"), R.t("Noen tegninger får en vri: feil hånd, lukkede øyne, bare rette streker …"))
          : R.ui.bryter("egen", o.egen, R.t("Skriv startsetningen selv"), R.t("Den første finner på en hemmelig setning i stedet for å få et ord."))
      }
      <section class="kunst-mer${o.mer ? " apen" : ""}">
        <button type="button" class="kunst-mer-knapp" data-h="mer" aria-expanded="${o.mer}"><span><b>${esc(R.t("Flere valg"))}</b><small>${esc(sammendrag.join(" · "))}</small></span><i aria-hidden="true"></i></button>
        ${o.mer ? `<div class="kunst-mer-innhold">
          ${egen ? "" : `<section class="seksjon">
            <div class="seksjon-hode"><h3>${esc(R.t("Kategorier"))}</h3><span class="tall">${esc(R.t("{n} av {av}", { n: o.kategorier.length, av: ALLE_KAT.length }))}</span></div>
            ${R.ui.brikker(
              "kategori",
              KATEGORIER.map((k) => ({ v: k.id, tekst: k.navn, ikon: k.ikon })),
              o.kategorier,
              { alle: true, etikett: R.t("Kategorier") },
            )}
          </section>`}
          ${
            tegn
              ? `<section class="seksjon"><h3>${esc(R.t("Tid per tegning"))}</h3>${R.ui.seg("tid", [45, 60, 90].map((x) => [String(x), R.t("{n} s", { n: x })]), o.tid, { etikett: R.t("Tid per tegning") })}</section>
                 <section class="seksjon"><h3>${esc(R.t("Runder"))}</h3>${R.ui.seg("runder", [1, 2, 3].map((x) => [String(x), R.flertall(x, "runde", "runder")]), runder, { etikett: R.t("Antall runder") })}<p class="hjelp">${esc(R.t("Alle tegner én gang per runde."))}</p></section>
                 <section class="seksjon"><h3>${esc(R.t("Lag"))}</h3>${R.ui.seg("lag", [["0", antall === 2 ? R.t("Sammen") : R.t("Alle mot alle")], ...[2, 3, 4].map((x) => [String(x), R.t("{n} lag", { n: x })])], lag, {
                   etikett: R.t("Lag"),
                   av: (v) => !lagLov(antall, Number(v)),
                 })}${lagliste}${R.nett && lag ? `<p class="hjelp">${esc(R.t("Lag er for én mobil: på nett spiller alle mot alle."))}</p>` : ""}</section>`
              : `<section class="seksjon"><h3>${esc(R.t("Tid per tegning"))}</h3>${R.ui.seg("htid", [["0", R.t("Fri")], ...[30, 45, 60].map((x) => [String(x), R.t("{n} s", { n: x })])], o.htid, { etikett: R.t("Tid per tegning") })}<p class="hjelp">${esc(R.t("Klokka starter når tegneren setter første strek. Kort tid gir de morsomste kjedene."))}</p></section>
                 <section class="seksjon"><h3>${esc(R.t("Lengde"))}</h3>${R.ui.seg("lengde", [["1", R.t("Én runde")], ["2", R.t("To runder")]], o.lengde, { etikett: R.t("Lengde") })}<p class="hjelp">${esc(R.t("Én runde: alle tegner eller gjetter én gang."))}</p></section>`
          }
        </div>` : ""}
      </section>
      ${R.ui.dokk(
        `<p class="hjelp kunst-estimat">${esc(o.kategorier.length || egen ? estimat(S) : R.t("Velg minst én kategori under «Flere valg»"))}</p>`,
        R.ui.knapp(R.t("Start"), "start", { av: !o.kategorier.length && !egen }),
      )}`;
  }

  // runder is only used once it has been chosen (runderValgt); until then the group's size decides.
  const standardOppsett = () => ({ modus: "tegn", niva: 0, kategorier: ALLE_KAT.slice(), tid: 60, runder: 2, runderValgt: false, lag: 0, krav: false, htid: 30, lengde: 1, egen: false, mer: false });

  // A saved game must fit what the screens expect; anything odd starts fresh.
  function gyldigSpill(sp) {
    if (!sp || typeof sp !== "object") return false;
    const heltall = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
    const strekliste = (l) => Array.isArray(l) && l.every((t) => typeof t === "string");
    if (!heltall(sp.antall, 2, R.MAKS_SPILLERE)) return false;
    // A seat — or, as the very last step of a chain, the whole table guessing together.
    const sete = (i, k) => heltall(i, 0, sp.antall - 1) || (sp.modus === "hvisk" && i === BORD && k === sp.rekke.length - 1 && k % 2 === 1);
    if (!Array.isArray(sp.rekke) || !sp.rekke.length || !sp.rekke.every(sete)) return false;
    if (!sp.ord || typeof sp.ord.o !== "string") return false;
    if (!strekliste(sp.strek) || !strekliste(sp.angret) || !sp.verktoy || !Array.isArray(sp.brukt)) return false;
    if (!heltall(sp.tid, 0, 90) || typeof sp.igjen !== "number") return false;
    if (sp.modus === "tegn") {
      return (
        heltall(sp.tur, 0, sp.rekke.length - 1) &&
        ["ord", "tegn", "ute", "resultat"].includes(sp.fase) &&
        Array.isArray(sp.poeng) &&
        sp.poeng.length === (sp.lag || sp.antall) &&
        Array.isArray(sp.historikk) &&
        sp.historikk.every((t) => t && t.o && strekliste(t.s)) &&
        (sp.fase !== "resultat" || sp.historikk.length > 0)
      );
    }
    if (sp.modus === "hvisk") {
      return (
        sp.rekke.length % 2 === 0 &&
        // A chain from before the four-player rule can be looked at, but not played on.
        (hviskLov(sp.antall) || sp.na >= sp.rekke.length) &&
        heltall(sp.na, 0, sp.rekke.length) &&
        Array.isArray(sp.steg) &&
        sp.steg.length === sp.na &&
        sp.steg.every((s, k) => s && (hTegner(k) ? strekliste(s.s) : typeof s.g === "string")) &&
        // A sentence of one's own is typed before the first drawing: after that it can't be empty.
        sp.ord.o.length <= MAKS_SETNING &&
        (!sp.ord.egen || sp.na === 0 || !!sp.ord.o.trim()) &&
        heltall(sp.vist, 1, sp.rekke.length + 1)
      );
    }
    return false;
  }

  const SPILLSKJERMER = { tegn: ["ord", "tegn", "resultat"], hvisk: ["hgi", "hskriv", "htegn", "hgjett", "hklar", "galleri", "hkaring"] };

  function fullforStrek() {
    if (brett && brett.na) brett.fullfor();
  }

  function fullforTur(S, ok) {
    fullforStrek();
    stoppKlokke(S);
    avsluttTur(S, ok);
    if (ok) {
      R.lyd.riktig();
      R.vibrer([30, 40, 70]);
    } else R.lyd.snu(); // a miss or a skip is fine: a soft sound, never a boo
    R.gaTil("resultat");
  }

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // Both ways of playing with a phone each, 2–20 seats. Hviskeleken needs four: with fewer the
  // room plays Tegn og gjett, and the first screen says so. Teams are for one phone: on the net
  // it is everyone against everyone (two players: together, as on one phone).
  //
  // Strokes travel as «ops» in the stroke format above, on a grid of 300 × 400 (a third of the
  // drawing surface – about what a phone shows anyway):
  //   "<f><s><x0><y0><dx><dy>…"  a stroke, at most STREK_MAKS signs (a longer one is split);
  //   "+<dx><dy>…"               more points on the stroke still being drawn (from its last point);
  //   "."  that stroke is done · "U" undo · "R" redo · "C" clear the sheet (undoable).
  // Every phone checks every op (the format, the grid) before it turns it into the stroke strings
  // the boards draw. A move with one op that does not fit is ignored whole – the same everywhere,
  // and never with an exception.
  //
  // Tegn og gjett. The drawer draws on their own phone, and the others see the lines come in bits
  // (a move every 0.7 s or so, less often in a long match: each drawing has K moves at most, see
  // tempo). The guessers type: a wrong guess stays on the guesser's phone; a right one is a move,
  // and every phone checks it again. The first right guess in the room's list ends the drawing: +1
  // to the guesser and +1 to the drawer (two players: one more drawing guessed together). That works
  // the same in one room and apart, and nobody has to judge who shouted first. The moves:
  //   { start: tur, o, k, n }     the drawer starts drawing number tur, of the word o (category k,
  //                               level n). The word is picked on the drawer's phone from the
  //                               match's own shuffled deck, so «Bytt ord» needs no move;
  //   { d: tur, i, o: [ops], a }  ops number i, i + 1, … of the drawing (a: 1 = its last stroke goes on);
  //   { g: tur, t }               a right guess (cleaned with R.nett.tekst, at most 40 signs);
  //   { ute: tur }                the drawing is over: the drawer's clock ran out or they gave up –
  //                               or, 20 s after their own clock, another seat ends it (a drawer
  //                               whose phone went quiet);
  //   { forbi: tur }              another seat skips a drawer who has not started after 45 s.
  // The clock: every phone runs its own from the moment the start comes in, and shows it; it only
  // decides when this phone sends (the drawer's «ute») or shows something. Only a move in the list
  // ends a drawing, so it ends at the same place on every phone: a guess typed just before the
  // drawer's «ute» counts if it reached the room first. The next drawing begins with the next
  // drawer's start; after the last one the match is over. Kunstnerkrav as on one phone, drawn
  // from the match's seed.
  //
  // Hviskeleken. Every seat starts a chain, and at every step everyone works at once on their own
  // phone: at step k seat j holds chain (j − k) mod N. A chain that is empty or ends on a guess is
  // drawn, one that ends on a drawing is guessed. A finished drawing goes to the room in at most
  // HBITER moves { k, j, u, o: [ops], m, f } (j: the part, u: this upload's own mark, m: the word
  // or sentence a chain starts from – only its first drawing has one, f: 1 on the last part); a
  // guess is { k, g }. The step is over when everyone still in has delivered – or with
  // { videre: k }: someone who has delivered goes on without the ones still missing, after a wait.
  // A seat that leaves is never waited for: its chain sits still that step, and the next holder
  // gets what the chain ends on. At the end every phone shows every chain link by link and plays
  // each drawing stroke by stroke.
  //
  // Friends level: the word is in the room's list from the start of a drawing, so a modified phone
  // could read it; the guessers' screens never show it before the drawing is over. Nothing of the
  // match is saved on the phone (the kit keeps the online state apart), and it gives no records,
  // no statistics of its own and no «Kveldens gjeng»: the kit counts the match.
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const meg = () => (R.nett ? R.nett.meg() : -1);
  const Q = 3; // logical units per grid step
  const QB = B / Q; // 300
  const QH = HOY / Q; // 400
  const STREK_MAKS = 800; // signs in one op
  const TREKK_MAKS = 1000; // bytes in one move as JSON (the room takes 1024)
  const TMAKS = 12000; // op bytes in one drawing of Tegn og gjett …
  const HMAKS = 3800; // … and in one of Hviskeleken, which then always fits in HBITER moves (see pakk)
  const HTAK = 4200; // what the rules take in one Hviskeleken drawing (a split adds a few signs)
  const HBITER = 5;
  const MAKS_TEGNINGER = 30; // drawings in a match of Tegn og gjett on the net: fewer rounds for many players
  const NETT_TAK = 1990; // a move at this place in the list or later ends the match (the room stops at 2000)
  const opBytes = (op) => op.length + 3; // an op in a move: its signs, two quotes and a comma
  const jsonBytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
  const UTKAST_MAKS = 60; // a Hviskeleken guess or sentence (40 for a word, as on one phone)

  const iRute = (p) => {
    for (let i = 0; i < p.length; i += 2) if (!(p[i] >= 0 && p[i] <= QB && p[i + 1] >= 0 && p[i + 1] <= QH)) return false;
    return true;
  };
  // Logical points → grid points (rounded, kept on the grid, a point equal to the one before dropped).
  function tilRute(p) {
    const ut = [];
    for (let i = 0; i + 1 < p.length; i += 2) {
      const x = R.klamp(Math.round(p[i] / Q), 0, QB);
      const y = R.klamp(Math.round(p[i + 1] / Q), 0, QH);
      if (ut.length && ut[ut.length - 2] === x && ut[ut.length - 1] === y) continue;
      ut.push(x, y);
    }
    return ut;
  }
  // Grid points → the stroke string the boards draw (logical units).
  const logisk = (f, s, qp) => kodStrek(f, s, qp.map((v) => v * Q));
  // … and back: the op of a stroke string made from grid points.
  function tilOp(tekst) {
    const s = les(tekst);
    if (!s || s.tom) return null;
    return kodStrek(s.f, s.s, s.p.map((v) => Math.round(v / Q)));
  }
  function tallLengde(v) {
    let z = v < 0 ? -2 * v - 1 : 2 * v;
    let n = 1;
    while (z >= 32) {
      z = Math.floor(z / 32);
      n++;
    }
    return n;
  }
  // The longest start of a stroke (grid points) whose op has at most `maks` signs: [op, the rest
  // from its last point on as one op]. null when it fits whole, or not even two points fit.
  function kuttOp(f, s, qp, maks) {
    const n = qp.length / 2;
    let len = 2 + tallLengde(qp[0]) + tallLengde(qp[1]);
    let til = 1;
    while (til < n) {
      const l = tallLengde(qp[2 * til] - qp[2 * til - 2]) + tallLengde(qp[2 * til + 1] - qp[2 * til - 1]);
      if (len + l > maks) break;
      len += l;
      til++;
    }
    if (til >= n || til < 2) return null;
    return [kodStrek(f, s, qp.slice(0, 2 * til)), qp.slice(2 * til - 2)];
  }
  // A stroke as ops of at most `maks` signs: a long one is cut in pieces, each starting where the last ended.
  function delOpp(f, s, qp, maks) {
    const ut = [];
    let rest = qp;
    for (let kutt = kuttOp(f, s, rest, maks); kutt; kutt = kuttOp(f, s, rest, maks)) {
      ut.push(kutt[0]);
      rest = kutt[1];
    }
    ut.push(kodStrek(f, s, rest));
    return ut;
  }
  // More points on the open stroke as "+" ops (deltas from its last point `fra`), cut at maks signs.
  function fortsettOps(fra, qp) {
    const ut = [];
    let del = ["+"];
    let fx = fra[0];
    let fy = fra[1];
    for (let i = 0; i + 1 < qp.length; i += 2) {
      const ny = [];
      skrivTall(ny, qp[i] - fx);
      skrivTall(ny, qp[i + 1] - fy);
      if (del.length > 1 && del.join("").length + ny.length > STREK_MAKS) {
        ut.push(del.join(""));
        del = ["+"];
      }
      del.push(...ny);
      fx = qp[i];
      fy = qp[i + 1];
    }
    if (del.length > 1) ut.push(del.join(""));
    return ut;
  }
  // A stroke op from the net: the stroke on the grid, or null.
  function lesOp(op) {
    if (typeof op !== "string" || op.length < 4 || op.length > STREK_MAKS || op[0] === "+") return null;
    const s = lesStrek(op);
    return s && !s.tom && iRute(s.p) ? s : null;
  }
  // Ops into moves: the first has room for `forst` bytes of ops, the others for `plass`. An op that
  // does not fit in what is left of a move is cut there, so every move but the last is (nearly) full.
  function pakk(ops, forst, plass) {
    const biter = [[]];
    let fri = forst;
    for (const op0 of ops) {
      let op = op0;
      while (op) {
        if (opBytes(op) <= fri) {
          biter[biter.length - 1].push(op);
          fri -= opBytes(op);
          op = null;
          continue;
        }
        const s = fri >= 24 ? lesStrek(op) : null;
        const kutt = s && !s.tom ? kuttOp(s.f, s.s, s.p, fri - 3) : null;
        if (kutt) {
          biter[biter.length - 1].push(kutt[0]);
          op = kodStrek(s.f, s.s, kutt[1]);
        }
        biter.push([]);
        fri = plass;
      }
    }
    return biter;
  }

  // ---------- The drawing on the net: { strek, angret, apen } ----------
  // strek and angret as on one phone (stroke strings, TOM for a clear); apen: the last stroke while
  // it is still being drawn ({ f, s, qp }), or null.
  function brukOp(d, op) {
    if (typeof op !== "string" || !op.length || op.length > STREK_MAKS) return false;
    if (op === ".") {
      d.apen = null;
      return true;
    }
    if (op === "U" || op === "R" || op === "C") {
      d.apen = null;
      if (op === "U" && d.strek.length) d.angret.push(d.strek.pop());
      else if (op === "R" && d.angret.length) d.strek.push(d.angret.pop());
      else if (op === "C" && harTegnet(d.strek)) {
        d.strek.push(TOM);
        d.angret = [];
      }
      return true;
    }
    if (op[0] === "+") {
      const a = d.apen;
      if (!a || op.length < 3) return false;
      const s = lesStrek("00" + op.slice(1));
      if (!s || s.tom) return false;
      const ax = a.qp[a.qp.length - 2];
      const ay = a.qp[a.qp.length - 1];
      const ny = s.p.map((v, i) => v + (i % 2 ? ay : ax));
      if (!iRute(ny)) return false;
      a.qp = a.qp.concat(ny);
      d.strek[d.strek.length - 1] = logisk(a.f, a.s, a.qp);
      return true;
    }
    const s = lesOp(op);
    if (!s) return false;
    d.strek.push(logisk(s.f, s.s, s.p));
    d.angret = [];
    d.apen = { f: s.f, s: s.s, qp: s.p };
    return true;
  }
  const kopiTegning = (d) => ({ strek: d.strek.slice(), angret: d.angret.slice(), apen: d.apen ? { f: d.apen.f, s: d.apen.s, qp: d.apen.qp } : null });
  // The ops of one move, all or nothing. a !== 1: the last stroke is done.
  function brukOps(d, ops, a) {
    const x = kopiTegning(d);
    for (const op of ops) if (!brukOp(x, op)) return false;
    if (a !== 1) x.apen = null;
    d.strek = x.strek;
    d.angret = x.angret;
    d.apen = x.apen;
    return true;
  }

  // ---------- The rules on the net ----------
  // Same word, by the edition of the host (the setup): every phone checks a guess the same way.
  const SPRAK = ["nb", "en", "da"];
  const BOYNINGER = {
    nb: [/^(en|ei|et|ett) /, /(ene|ane|en|et|er|ar|a|e)$/],
    en: [/^(a|an|the) /, /(es|s)$/],
    da: [/^(en|et|den|det) /, /(erne|ene|en|et|er|e)$/],
  };
  const rotL = (l, t) => {
    const b = SPRAK.includes(l) ? BOYNINGER[l] : BOYNINGER.nb;
    return R.normaliser(t)
      .replace(b[0], "")
      .split(" ")
      .map((o) => (o.length > 4 ? o.replace(b[1], "") : o))
      .join(" ");
  };
  const likOrdL = (l, a, b) => !!R.normaliser(a) && (R.normaliser(a) === R.normaliser(b) || rotL(l, a) === rotL(l, b));

  const tegnerNa = (sp) => sp.rekke[sp.tur];
  const inne = (sp, i) => Number.isInteger(i) && i >= 0 && i < sp.antall && !sp.ute.includes(i);
  // Hviskeleken: the chain seat j holds at this step, and what it does with it.
  const kjedeFor = (sp, j) => (((j - sp.k) % sp.antall) + sp.antall) % sp.antall;
  function oppgave(sp, j) {
    if (sp.modus !== "hvisk" || sp.ferdig || !inne(sp, j)) return "";
    const ledd = sp.kjeder[kjedeFor(sp, j)].ledd;
    const sist = ledd[ledd.length - 1];
    return !sist || typeof sist.g === "string" ? "tegn" : "gjett";
  }
  // The text a drawing in a chain was made from: the chain's start, or the guess before it.
  const motivTekst = (kj, i) => (i === 0 ? (kj.m ? (kj.m.egen ? kj.m.o : stor(kj.m.o)) : "") : kj.ledd[i - 1].g);
  const kjedeMaks = (kj) => (kj.m && kj.m.egen ? MAKS_SETNING : MAKS_GJETT);

  // Kunstnerkrav for every drawing of the match, from its seed: about every third, never the first
  // and never two in a row (as on one phone).
  function kravListe(pa, antall, rng) {
    const ut = [];
    for (let t = 0; t < antall; t++) ut.push(pa && t > 0 && ut[t - 1] < 0 && rng() < 0.4 ? Math.floor(rng() * KRAV.length) : -1);
    return ut;
  }
  // The start of a chain, as a move carries it: a word card { o, k, n } or a sentence of one's own { o, e: 1 }.
  function lesMotiv(sp, m) {
    if (!m || typeof m !== "object" || typeof m.o !== "string") return null;
    const o = R.nett.tekst(m.o, MAKS_SETNING);
    if (!o) return null;
    if (m.e === 1) return sp.egen ? { o, egen: true } : null;
    if (o.length > MAKS_GJETT || (m.k !== undefined && !ALLE_KAT.includes(m.k)) || (m.n !== undefined && ![1, 2, 3].includes(m.n))) return null;
    return { o, k: m.k || "", n: m.n || 0 };
  }

  // What a move from this seat is right now, by the rules – null when they don't allow it. The one
  // place that decides, on every phone.
  function nettLes(sp, t, sete) {
    if (!paNett(sp) || sp.ferdig || !t || typeof t !== "object" || Array.isArray(t) || !inne(sp, sete)) return null;
    if (sp.modus === "tegn") {
      const tegner = tegnerNa(sp);
      if ("start" in t) {
        if (t.start !== sp.tur || sp.fase !== "klar" || sete !== tegner || typeof t.o !== "string") return null;
        const o = R.nett.tekst(t.o, MAKS_GJETT);
        if (!o || (t.k !== "" && !ALLE_KAT.includes(t.k)) || ![1, 2, 3].includes(t.n) || (t.l !== undefined && !SPRAK.includes(t.l))) return null;
        // (l: the drawer's edition – the word is from its list, so a guess is checked by its rules)
        return { type: "start", ord: { o, k: t.k, n: t.n, l: t.l || sp.l } };
      }
      if ("d" in t) {
        if (t.d !== sp.tur || sp.fase !== "tegn" || sete !== tegner || t.i !== sp.nops || sp.biter >= sp.K) return null;
        if (!Array.isArray(t.o) || !t.o.length || t.o.length > 300 || (t.a !== undefined && t.a !== 1)) return null;
        let bytes = 0;
        for (const op of t.o) {
          if (typeof op !== "string") return null;
          bytes += opBytes(op);
        }
        if (sp.data + bytes > TMAKS) return null;
        const d = kopiTegning(sp);
        if (!brukOps(d, t.o, t.a)) return null;
        return { type: "d", d, bytes };
      }
      if ("g" in t) {
        if (t.g !== sp.tur || sp.fase !== "tegn" || sete === tegner || typeof t.t !== "string") return null;
        const g = R.nett.tekst(t.t, MAKS_GJETT);
        return g && likOrdL(sp.ord.l, g, sp.ord.o) ? { type: "g", g } : null;
      }
      if ("ute" in t) return t.ute === sp.tur && sp.fase === "tegn" ? { type: "ute" } : null;
      if ("forbi" in t) return t.forbi === sp.tur && sp.fase === "klar" && sete !== tegner ? { type: "forbi" } : null;
      return null;
    }
    if ("videre" in t) return t.videre === sp.k ? { type: "videre" } : null;
    if (!Number.isInteger(t.k) || t.k !== sp.k || sp.lev[sete]) return null;
    const kj = sp.kjeder[kjedeFor(sp, sete)];
    if ("g" in t) {
      if (oppgave(sp, sete) !== "gjett" || typeof t.g !== "string") return null;
      const g = R.nett.tekst(t.g, kjedeMaks(kj));
      return g ? { type: "hg", g } : null;
    }
    if (!Array.isArray(t.o) || oppgave(sp, sete) !== "tegn") return null;
    if (!Number.isInteger(t.j) || t.j < 0 || t.j >= HBITER || typeof t.u !== "string" || !/^[a-z0-9]{1,8}$/.test(t.u) || (t.f !== undefined && t.f !== 1) || t.o.length > 300) return null;
    const x = sp.del[sete];
    if (t.j > 0 && (!x || x.u !== t.u || x.j !== t.j)) return null;
    let bytes = 0;
    const strek = [];
    for (const op of t.o) {
      const s = lesOp(op);
      if (!s) return null;
      bytes += opBytes(op);
      strek.push(logisk(s.f, s.s, s.p));
    }
    if ((t.j > 0 ? x.data : 0) + bytes > HTAK) return null;
    const forst = t.j === 0 && !kj.ledd.length;
    if (!forst && t.m !== undefined) return null;
    const motiv = forst ? lesMotiv(sp, t.m) : null;
    if (forst && !motiv) return null;
    return { type: "hd", strek, bytes, motiv };
  }

  // Tegn og gjett: the drawing is over (guessed by seat g, or not): it goes to the exhibition, and the
  // next drawer in the list who is still in gets ready.
  function avsluttNettTur(sp, ok, g) {
    const t = tegnerNa(sp);
    const pluss = {};
    if (ok && !sp.samarbeid) {
      pluss[t] = 1;
      pluss[g] = 1;
      sp.poeng[t] += 1;
      sp.poeng[g] += 1;
    }
    sp.historikk.push({ t, o: sp.ord, s: sp.strek, ok: !!ok, g: ok ? g : -1, pluss, krav: sp.krav[sp.tur] });
    nesteNettTur(sp);
  }
  function nesteNettTur(sp) {
    Object.assign(sp, { fase: "klar", ord: null, strek: [], angret: [], apen: null, nops: 0, biter: 0, data: 0 });
    for (let tur = sp.tur + 1; tur < sp.rekke.length; tur++) {
      if (!sp.ute.includes(sp.rekke[tur])) {
        sp.tur = tur;
        return;
      }
    }
    sp.ferdig = true;
  }
  // Hviskeleken: the step is over when everyone still in has delivered.
  function sjekkSteg(sp) {
    for (let j = 0; j < sp.antall; j++) if (inne(sp, j) && !sp.lev[j]) return;
    nyttSteg(sp);
  }
  function nyttSteg(sp) {
    sp.k += 1;
    sp.lev = Array(sp.antall).fill(false);
    sp.del = Array(sp.antall).fill(null);
    if (sp.k >= sp.L) sp.ferdig = true;
  }

  // ---------- This phone on the net ----------
  // NL: what only this phone knows – the word it picked, its own clock, the ops it has not got into
  // the room yet, what it has typed. Kept for a reload in R.nett.hemmelig (never sent).
  const nyLokal = () => ({
    tur: -1,
    fase: "",
    s: 0, // «Bytt ord» presses for this drawing
    sett: false,
    startet: -1, // the drawing whose start this phone owes (after the countdown)
    slutt: 0, // this phone's clock for the drawing: when it ends (Date.now)
    ferdigTegnet: false, // the drawer's time is up, or they gave up
    full: false,
    ko: [], // the drawer's ops not yet in the room: { op, videre }
    base: 0, // sp.nops when ko[0] was the next op
    levende: null, // the stroke under the finger: { na, f, s, brukt, sist, item }
    verktoy: { f: 0, s: 0 },
    gjett: null, // a right guess on its way: { tur, t }
    feil: "", // the last wrong guess (shown on this phone only)
    utkast: "",
    forbi: -1,
    uteAndre: -1,
    klarFra: 0, // when this phone saw the drawer get ready
    vent: "", // the wait that is over: a link may show
    h: nyH(-1),
    kjede: -1, // the chain shown at the end
    vist: {}, // links shown per chain
    // The sender (see pump)
    sist: null, // { nokkel, ved }: the move last sent, and the moves played on this phone then
    brutt: false,
    minTur: false,
    hvile: false,
    sendt10: 0,
    koId: null,
    hvileId: null,
    stilleId: null,
    takId: null,
    tidId: null,
    ventId: null,
  });
  const nyH = (k) => ({ k, strek: [], angret: [], verktoy: { f: 0, s: 0 }, setning: "", ord: false, s: 0, t0: 0, start: 0, ute: false, levert: null, levertTid: 0, videre: -1, utkast: "" });
  let NL = nyLokal();
  let antallTrekk = 0; // moves played on this phone in this match
  let tegnes = false; // a live move changed what this phone shows: etter() draws
  let tavle = false; // … only the drawing coming in: the guessers' sheet takes it
  let feire = false; // the match ended on this phone just now (a reload is silent)
  let skue = null; // the guessers' sheet on screen
  let STOKK = null; // the match's shuffled deck on this phone: { nokkel, liste }
  function stoppLokal() {
    for (const k of ["koId", "hvileId", "stilleId", "takId", "tidId", "ventId"]) clearTimeout(NL[k]);
  }

  // The words: the match's deck, from its seed, in this phone's edition (only the drawer's phone
  // picks; the start move carries the word to the others).
  function nettStokk(sp) {
    const nokkel = `${sp.fro}:${sp.kat.join(",")}:${sp.niva}`;
    if (STOKK && STOKK.nokkel === nokkel) return STOKK.liste;
    const kat = new Set(sp.kat);
    let liste = ALLE.map((w, i) => i).filter((i) => kat.has(ALLE[i].k) && (!sp.niva || ALLE[i].n === sp.niva));
    if (!liste.length) liste = ALLE.map((w, i) => i);
    liste = R.stokk(liste, R.nett.tilfeldig(sp.fro, "ord"));
    STOKK = { nokkel, liste };
    return liste;
  }
  // Candidate number s for place p (p apart from every other place's candidates).
  function ordFra(sp, p, steg, s, unntak) {
    const liste = nettStokk(sp);
    const brukt = new Set(unntak);
    for (let x = 0; x < liste.length; x++) {
      const w = ALLE[liste[(p + steg * (s + x)) % liste.length]];
      if (!brukt.has(w.o)) return { o: w.o, k: w.k, n: w.n };
    }
    const w = ALLE[liste[p % liste.length]];
    return { o: w.o, k: w.k, n: w.n };
  }
  const tegneOrd = (sp) => ordFra(sp, sp.tur, sp.rekke.length, NL.s, sp.historikk.map((h) => h.o.o));
  const kjedeOrd = (sp, c) => ordFra(sp, c, sp.antall, NL.h.s, []);
  // What the empty chain this phone draws starts from: a sentence of one's own, or a word card.
  const egenStart = (sp) => sp.egen && !NL.h.ord;
  const startMotiv = (sp, c) => (egenStart(sp) ? { o: NL.h.setning, e: 1 } : (({ o, k, n }) => ({ o, k, n }))(kjedeOrd(sp, c)));

  function lagreHemmelig() {
    if (!R.nett || !R.nett.hemmelig) return;
    const h = NL.h;
    try {
      R.nett.hemmelig({
        t: { tur: NL.tur, s: NL.s, sett: NL.sett, slutt: NL.slutt, v: NL.verktoy },
        h: { k: h.k, s: h.s, setning: h.setning, ord: h.ord, t0: h.t0, start: h.start, ops: synligeOps(h.strek), levert: h.levert, tid: h.levertTid, v: h.verktoy },
      });
    } catch (e) {
      /* a phone without storage: only a reload loses it */
    }
  }
  const hentHemmelig = () => {
    try {
      const x = R.nett && R.nett.hemmelig ? R.nett.hemmelig() : null;
      return x && typeof x === "object" ? x : {};
    } catch (e) {
      return {};
    }
  };
  const synligeOps = (strek) => strek.slice(strek.lastIndexOf(TOM) + 1).map(tilOp).filter(Boolean);
  const opsBytes = (ops) => ops.reduce((a, op) => a + opBytes(op), 0);
  const gyldigVerktoy = (v) => (v && Number.isInteger(v.f) && v.f >= -1 && v.f < FARGER.length && (v.s === 0 || v.s === 1) ? { f: v.f, s: v.s } : { f: 0, s: 0 });

  // The local part follows the match: a new drawing or step starts it afresh (or as this phone left
  // it before a reload), and the drawer's ops that are in the room leave the queue.
  function synk(S) {
    const sp = S.spill;
    if (sp.modus === "tegn") {
      if (NL.tur !== sp.tur || NL.fase !== sp.fase) {
        const hem = hentHemmelig().t || {};
        const samme = hem.tur === sp.tur;
        if (NL.tur !== sp.tur) {
          Object.assign(NL, { s: samme && Number.isInteger(hem.s) ? hem.s : 0, sett: samme && hem.sett === true, startet: -1, slutt: 0, ferdigTegnet: false, full: false, ko: [], levende: null, gjett: null, feil: "", utkast: "", forbi: -1, uteAndre: -1, klarFra: Date.now(), vent: "" });
          NL.verktoy = gyldigVerktoy(hem.v);
        }
        NL.tur = sp.tur;
        NL.fase = sp.fase;
        if (sp.fase === "tegn") {
          NL.slutt = samme && hem.slutt > 0 && hem.slutt - Date.now() < sp.tid * 1000 + 5000 ? hem.slutt : Date.now() + sp.tid * 1000;
          NL.ko = [];
          NL.base = sp.nops;
        }
        if (!sp.ferdig) lagreHemmelig();
        planleggTid(S);
      }
      if (NL.base !== sp.nops) {
        const n = Math.max(0, sp.nops - NL.base);
        const sist = NL.ko[n - 1];
        NL.ko.splice(0, n);
        NL.base = sp.nops;
        // That stroke was sent as still going on, and it ended with nothing more to send: say it is done.
        if (sp.apen && sist && !sist.videre && !NL.ko.length && !NL.levende) NL.ko.push({ op: ".", videre: false });
      }
      return;
    }
    if (NL.h.k !== sp.k) {
      const hem = hentHemmelig().h || {};
      const h = nyH(sp.k);
      if (hem.k === sp.k) {
        h.s = Number.isInteger(hem.s) ? hem.s : 0;
        h.setning = typeof hem.setning === "string" ? R.kutt(hem.setning, MAKS_SETNING) : "";
        h.ord = hem.ord === true;
        h.t0 = hem.t0 > 0 ? hem.t0 : 0;
        h.start = hem.start > 0 ? hem.start : Date.now();
        h.verktoy = gyldigVerktoy(hem.v);
        if (Array.isArray(hem.ops)) for (const op of hem.ops) {
          const s = lesOp(op);
          if (s) h.strek.push(logisk(s.f, s.s, s.p));
        }
        const lev = hem.levert;
        if (lev && lev.k === sp.k && typeof lev.u === "string" && Array.isArray(lev.trekk) && lev.trekk.length) {
          h.levert = lev;
          h.levertTid = hem.tid > 0 ? hem.tid : Date.now();
        }
      } else h.start = Date.now();
      NL.h = h;
      if (!sp.ferdig) lagreHemmelig();
      planleggTid(S);
    }
  }

  // The local clocks: when this phone sends («ute», a drawing whose time is up) or shows a link
  // («Hopp over …», «Gå videre uten …»). Never anything in the match by themselves.
  const VENT_UTE = 20000; // after the drawer's time: another seat may end the drawing
  const VENT_KLAR = 45000; // a drawer who does not start may be skipped
  const VENT_GJETT = 45000; // a guessing step: those who have delivered may go on without the rest …
  const VENT_TEGN = 30000; // … a drawing step: after the drawing time and this
  const VENT_ETTER = 20000; // … and never sooner than this after one's own delivery
  function planleggTid(S) {
    clearTimeout(NL.tidId);
    clearTimeout(NL.ventId);
    NL.tidId = NL.ventId = null;
    const sp = S.spill;
    if (!paNett(sp) || sp.ferdig) return;
    const i = meg();
    const om = (ms, fn) => setTimeout(fn, Math.max(0, ms - Date.now()));
    const vis = (nokkel, skjerm) => {
      NL.vent = nokkel;
      if (R.S === S && S.skjerm === skjerm) R.vis();
    };
    if (sp.modus === "tegn") {
      const tur = sp.tur;
      if (sp.fase === "tegn" && i === tegnerNa(sp)) {
        NL.tidId = om(NL.slutt, () => {
          if (R.S !== S || S.spill !== sp || sp.tur !== tur || sp.fase !== "tegn" || NL.ferdigTegnet) return;
          NL.ferdigTegnet = true;
          fullforStrek();
          if (S.skjerm === "n-tegn") R.vis();
          R.lyd.alarm();
          pump(S);
        });
      } else if (sp.fase === "tegn") NL.ventId = om(NL.slutt + VENT_UTE, () => vis(`ute:${tur}`, "n-tegn"));
      else if (i !== tegnerNa(sp)) NL.ventId = om(NL.klarFra + VENT_KLAR, () => vis(`klar:${tur}`, "n-klar"));
      return;
    }
    const k = sp.k;
    const h = NL.h;
    if (sp.tid && h.t0 && !h.levert && oppgave(sp, i) === "tegn") {
      NL.tidId = om(h.t0 + sp.tid * 1000, () => {
        if (R.S !== S || S.spill !== sp || sp.k !== k || NL.h !== h || h.levert) return;
        h.ute = true;
        fullforStrek();
        R.lyd.alarm();
        leverTegning(S);
      });
    }
    if (h.levert || sp.lev[i]) {
      const steg = oppgave(sp, i) === "gjett" || (h.levert && h.levert.trekk[0].g !== undefined) ? VENT_GJETT : ((sp.tid || 60) * 1000 + VENT_TEGN);
      NL.ventId = om(Math.max(h.start + steg, (h.levertTid || Date.now()) + VENT_ETTER), () => vis(`h:${k}`, "n-hvent"));
    }
  }

  // ---------- Sending ----------
  // What this phone owes the room now, from the match and what it knows itself: { t, type, nokkel }
  // – type «bit» (the drawer's ops, paced), «h» (a Hviskeleken delivery: phones take turns after
  // a collision) or «en» (anything else) – or null.
  function skyld(S) {
    const sp = S.spill;
    const i = meg();
    if (!paNett(sp) || sp.ferdig || !inne(sp, i)) return null;
    if (sp.modus === "tegn") {
      const tegner = tegnerNa(sp);
      if (sp.fase === "klar") {
        if (i === tegner && NL.startet === sp.tur) {
          const w = tegneOrd(sp);
          const t = { start: sp.tur, o: w.o, k: w.k, n: w.n };
          if (SPRAK.includes(R.sprak)) t.l = R.sprak;
          return { t, type: "en", nokkel: `s:${sp.tur}` };
        }
        if (i !== tegner && NL.forbi === sp.tur) return { t: { forbi: sp.tur }, type: "en", nokkel: `f:${sp.tur}` };
        return null;
      }
      if (i === tegner) {
        const bit = nesteBit(S);
        if (bit) return bit;
        if (NL.ferdigTegnet && !NL.levende) return { t: { ute: sp.tur }, type: "en", nokkel: `u:${sp.tur}` };
        return null;
      }
      if (NL.gjett && NL.gjett.tur === sp.tur) return { t: { g: sp.tur, t: NL.gjett.t }, type: "en", nokkel: `g:${sp.tur}` };
      if (NL.uteAndre === sp.tur) return { t: { ute: sp.tur }, type: "en", nokkel: `u:${sp.tur}` };
      return null;
    }
    const lev = NL.h.levert;
    if (lev && lev.k === sp.k && !sp.lev[i]) {
      const x = sp.del[i];
      const j = lev.trekk[0].g === undefined && x && x.u === lev.u ? x.j : 0;
      const t = lev.trekk[j];
      if (t) return { t, type: "h", nokkel: `h:${sp.k}:${lev.u}:${j}` };
    }
    if (NL.h.videre === sp.k) return { t: { videre: sp.k }, type: "en", nokkel: `v:${sp.k}` };
    return null;
  }
  // The drawer's next move of ops: what is in the queue, as much as fits in one move.
  function nesteBit(S) {
    const sp = S.spill;
    if (sp.biter >= sp.K) return null;
    hentLevende(false);
    if (!NL.ko.length) return null;
    const o = [];
    let plass = TREKK_MAKS - 60;
    for (const x of NL.ko) {
      if (o.length && opBytes(x.op) > plass) break;
      o.push(x.op);
      plass -= opBytes(x.op);
    }
    const t = { d: sp.tur, i: sp.nops, o };
    if (NL.ko[o.length - 1].videre) t.a = 1;
    return { t, type: "bit", nokkel: `d:${sp.tur}:${sp.nops}` };
  }
  // Time between two moves of ops: K moves must last the drawing (0.7–3 s).
  function tempo(sp) {
    const igjen = Math.max(1, sp.K - sp.biter - 1);
    return R.klamp(Math.round(Math.max(0, NL.slutt - Date.now()) / igjen), 700, 3000);
  }
  // Hviskeleken: after a collision the seats still owing take turns, from the step's own seat on:
  // the first goes at once, the next after KO_MS, and so on – planned again each time a move lands.
  const KO_MS = 400;
  const STILLE_MS = 4000;
  const TAK = 14; // moves this phone sends in 10 s at most (the room takes 20 messages)
  function rang(sp) {
    const rekke = [];
    for (let x = 0; x < sp.antall; x++) {
      const j = (sp.k + x) % sp.antall;
      if (inne(sp, j) && !sp.lev[j]) rekke.push(j);
    }
    return Math.max(0, rekke.indexOf(meg()));
  }
  // Sends what this phone owes, when it may: one move on its way at a time (the kit's rule); the
  // drawer's ops at the pace above; a move the room turned down again – at once, or (Hviskeleken)
  // in turn; one it dropped with nothing in its place after a quiet while; never more than TAK in
  // 10 s. Clocks only decide WHEN this phone sends.
  function pump(S) {
    if (!S || !R.nett || R.S !== S) return;
    const sp = S.spill;
    if (!paNett(sp) || sp.ferdig || R.nett.venter() || NL.koId) return;
    if (!R.nett.tilkoblet()) {
      NL.brutt = true;
      return;
    }
    // The drawer between two moves of ops: nothing to work out yet.
    if (NL.hvile && sp.modus === "tegn" && sp.fase === "tegn" && tegnerNa(sp) === meg()) return;
    if (sp.modus === "tegn" && brett && brett.na && brett.peker != null && tegnerNa(sp) === meg() && (!NL.levende || NL.levende.na !== brett.na)) nyLevende(brett.na);
    const x = skyld(S);
    if (!x) return;
    if (NL.sendt10 >= TAK) {
      if (!NL.takId) NL.takId = setTimeout(() => ((NL.takId = null), pump(R.S)), 1000);
      return;
    }
    if (NL.sist && NL.sist.nokkel === x.nokkel && !NL.brutt) {
      // Sent before and not on its way: was it turned down (a move came in since), or dropped?
      if (antallTrekk <= NL.sist.ved) return; // dropped: the quiet check sends it again
      if (x.type === "h" && !NL.minTur) {
        const r = rang(sp);
        if (r > 0) {
          NL.koId = setTimeout(() => {
            NL.koId = null;
            NL.minTur = true;
            pump(R.S);
          }, r * KO_MS);
          return;
        }
      }
    }
    if (!R.nett.send(x.t)) return;
    const naL = NL;
    NL.sist = { nokkel: x.nokkel, ved: antallTrekk };
    NL.brutt = false;
    NL.minTur = false;
    NL.sendt10 += 1;
    setTimeout(() => (naL.sendt10 -= 1), 10000);
    clearTimeout(NL.stilleId);
    NL.stilleId = setTimeout(stille, STILLE_MS);
    if (x.type === "bit") {
      NL.hvile = true;
      clearTimeout(NL.hvileId);
      NL.hvileId = setTimeout(() => {
        naL.hvile = false;
        if (NL === naL) pump(R.S);
      }, tempo(sp));
    }
  }
  // A while after a move went: still owed, not on its way, and nothing came in – the room dropped it.
  function stille() {
    NL.stilleId = null;
    const S = R.S;
    if (!S || !paNett(S.spill)) return;
    if (R.nett.venter()) {
      NL.stilleId = setTimeout(stille, STILLE_MS);
      return;
    }
    const x = skyld(S);
    if (x && NL.sist && x.nokkel === NL.sist.nokkel && antallTrekk <= NL.sist.ved) NL.brutt = true;
    pump(S);
  }

  // ---------- The drawer's strokes (Tegn og gjett) ----------
  // The stroke under the finger goes in bits: the new points since the last bit are simplified
  // (from the last point sent), put on the grid and queued as ops.
  function nyLevende(na) {
    if (NL.levende) hentLevende(true);
    NL.levende = { na, f: na.f, s: na.s, brukt: 0, sist: null, item: null };
  }
  function hentLevende(slutt) {
    const lv = NL.levende;
    if (!lv) return;
    const p = lv.na.p;
    const n = p.length / 2;
    if (n > lv.brukt && !NL.full) {
      const fra = Math.max(0, lv.brukt - 1);
      const stykke = p.slice(2 * fra);
      let qp = tilRute(stykke.length >= 6 ? forenkle(stykke, FORENKLING) : stykke);
      if (lv.sist) qp = qp.slice(2);
      if (qp.length) {
        const ops = lv.sist ? fortsettOps(lv.sist, qp) : delOpp(lv.f, lv.s, qp, STREK_MAKS);
        const sp = R.S && R.S.spill;
        if (sp && sp.data + opsBytes(NL.ko.map((x) => x.op)) + opsBytes(ops) > TMAKS - 20) {
          NL.full = true;
          R.toast(FULLT);
        } else {
          if (lv.item) lv.item.videre = true;
          ops.forEach((op, k) => {
            const item = { op, videre: k < ops.length - 1 || !slutt };
            NL.ko.push(item);
            lv.item = item;
          });
          lv.sist = qp.slice(-2);
        }
      }
      lv.brukt = n;
    }
    if (slutt) {
      if (lv.item && NL.ko.includes(lv.item)) lv.item.videre = false;
      else if (lv.sist) NL.ko.push({ op: ".", videre: false });
      NL.levende = null;
    }
  }
  function nettStrekStart(S) {
    const tips = R.$("#skjerm .kunst-tegnher");
    if (tips) tips.hidden = true;
    if (brett && brett.na) nyLevende(brett.na);
    pump(S);
  }
  // t: the finished stroke. One that was never seen while it was drawn (it began and ended while
  // the sender rested, after a long stroke was split) goes whole.
  function nettStrekSlutt(S, t) {
    if (NL.levende) hentLevende(true);
    else {
      const s = lesStrek(t);
      const qp = s && !s.tom ? tilRute(s.p) : [];
      const ops = qp.length ? delOpp(s.f, s.s, qp, STREK_MAKS) : [];
      if (ops.length && S.spill.data + opsBytes(NL.ko.map((x) => x.op)) + opsBytes(ops) <= TMAKS - 20) for (const op of ops) NL.ko.push({ op, videre: false });
    }
    oppdaterVerktoy(S);
    pump(S);
  }
  // The drawing as this phone shows it: what is in the room, and the queue on top.
  function lokalTegning(S) {
    const d = kopiTegning(S.spill);
    for (const x of NL.ko) brukOp(d, x.op);
    return d;
  }
  const erTegner = (S) => !!S.spill && S.spill.modus === "tegn" && S.spill.fase === "tegn" && tegnerNa(S.spill) === meg();
  function kanTegneNett(S) {
    const sp = S.spill;
    if (!paNett(sp)) return false;
    if (sp.modus === "tegn") return erTegner(S) && !NL.ferdigTegnet && !NL.full && sp.biter < sp.K && sp.data + opsBytes(NL.ko.map((x) => x.op)) < TMAKS - 300;
    return oppgave(sp, meg()) === "tegn" && !NL.h.levert && !NL.h.ute && opsBytes(synligeOps(NL.h.strek)) < HMAKS - 40;
  }
  function nettVerktoyData(S) {
    const sp = S.spill;
    if (sp.modus === "tegn") {
      const d = lokalTegning(S);
      return { verktoy: NL.verktoy, strek: d.strek, angret: d.angret };
    }
    return NL.h;
  }

  // ---------- Hviskeleken: this phone's drawing and what it delivers ----------
  function hviskStart(S) {
    const sp = S.spill;
    const tips = R.$("#skjerm .kunst-tegnher");
    if (tips) tips.hidden = true;
    if (sp.tid && !NL.h.t0) {
      NL.h.t0 = Date.now();
      lagreHemmelig();
      planleggTid(S);
      const hint = R.$("#kunst-tidhint");
      if (hint) hint.style.visibility = "hidden";
    }
  }
  function hviskStrek(S, tekst) {
    const s = lesStrek(tekst);
    if (!s || s.tom || !kanTegneNett(S)) return;
    const qp = tilRute(s.p);
    if (!qp.length) return;
    const ops = delOpp(s.f, s.s, qp, STREK_MAKS);
    if (opsBytes(synligeOps(NL.h.strek)) + opsBytes(ops) > HMAKS) {
      R.toast(FULLT);
      if (brett) brett.tegnAlt();
      return;
    }
    for (const op of ops) {
      const x = lesStrek(op);
      NL.h.strek.push(logisk(x.f, x.s, x.p));
    }
    NL.h.angret = [];
    lagreHemmelig();
    oppdaterVerktoy(S);
    const bytt = R.$('#skjerm [data-h="n-hbytt"]');
    if (bytt) {
      bytt.disabled = true;
      bytt.style.visibility = "hidden";
    }
  }
  const nyU = () => (R.nyttFro() % 2176782336).toString(36) || "u";
  // A finished drawing as its moves: ops packed so each move stays under the room's size.
  function lagOpplasting(sp, ops, m) {
    const u = nyU();
    const hode = (j, mm) => jsonBytes({ k: sp.k, j, u, o: [], ...(mm ? { m: mm } : {}), f: 1 });
    const biter = pakk(ops, TREKK_MAKS - hode(0, m) - 4, TREKK_MAKS - hode(HBITER - 1) - 4);
    return { u, trekk: biter.map((o, j) => ({ k: sp.k, j, u, o, ...(j === 0 && m ? { m } : {}), ...(j === biter.length - 1 ? { f: 1 } : {}) })) };
  }
  function leverTegning(S) {
    const sp = S.spill;
    const i = meg();
    if (!paNett(sp) || oppgave(sp, i) !== "tegn" || NL.h.levert) return;
    const c = kjedeFor(sp, i);
    const m = sp.kjeder[c].ledd.length ? null : startMotiv(sp, c);
    const { u, trekk } = lagOpplasting(sp, synligeOps(NL.h.strek), m);
    NL.h.levert = { k: sp.k, u, trekk };
    NL.h.levertTid = Date.now();
    lagreHemmelig();
    planleggTid(S);
    pump(S);
    R.lyd.sveip();
    nettTegn(S);
  }
  function leverGjett(S, tekst) {
    const sp = S.spill;
    if (!paNett(sp) || oppgave(sp, meg()) !== "gjett" || NL.h.levert) return;
    NL.h.levert = { k: sp.k, u: "g", trekk: [{ k: sp.k, g: tekst }] };
    NL.h.levertTid = Date.now();
    NL.h.utkast = "";
    lagreHemmelig();
    planleggTid(S);
    pump(S);
    R.lyd.pop();
    nettTegn(S);
  }

  // After a live move: the screen the state asks for – a new one, or the same one again.
  function nettTegn(S) {
    if (R.S !== S || !S.skjerm || S.skjerm === "nett" || !paNett(S.spill)) return;
    const mal = NETT.skjerm(S);
    if (S.skjerm !== mal) return R.gaTil(mal);
    R.vis();
  }

  const NETT = {
    min: 2,
    maks: 20,
    oppsett: (S) => {
      const o = S.oppsett;
      return {
        modus: o.modus === "hvisk" ? "hvisk" : "tegn",
        niva: o.niva,
        kategorier: o.kategorier.length === ALLE_KAT.length ? null : o.kategorier.slice(),
        tid: o.tid,
        runder: o.runderValgt ? o.runder : null,
        krav: !!o.krav,
        lag: o.lag || 0,
        htid: o.htid,
        lengde: o.lengde,
        egen: !!o.egen,
        sprak: R.sprak,
      };
    },
    oppsettTekst(o) {
      const x = o || {};
      if (x.modus === "hvisk") {
        return [R.t("Hviskeleken – fra fire spillere"), x.htid ? R.t("{n} s per tegning", { n: x.htid }) : R.t("fri tid"), x.lengde === 2 ? R.t("to runder") : "", x.egen ? R.t("egne startsetninger") : ""].filter(Boolean).join(" · ");
      }
      return [R.t("Tegn og gjett"), R.t("{n} s per tegning", { n: [45, 60, 90].includes(x.tid) ? x.tid : 60 }), [1, 2, 3].includes(x.runder) ? R.flertall(x.runder, "runde", "runder") : "", x.krav ? R.t("Kunstnerkrav") : "", x.lag ? R.t("alle mot alle på nett") : ""].filter(Boolean).join(" · ");
    },
    start(S, okt) {
      const o = okt.oppsett || {};
      const antall = R.klamp(Number(okt.antall) || 2, 2, 20);
      const l = SPRAK.includes(o.sprak) ? o.sprak : "nb";
      let kat = Array.isArray(o.kategorier) ? ALLE_KAT.filter((id) => o.kategorier.includes(id)) : ALLE_KAT.slice();
      if (!kat.length) kat = ALLE_KAT.slice();
      const niva = [0, 1, 2, 3].includes(o.niva) ? o.niva : 0;
      const fro = (Number(okt.fro) || 0) >>> 0;
      const kamp = Math.max(1, Number(okt.kamp) || 1);
      stoppLokal();
      NL = nyLokal();
      antallTrekk = 0;
      tegnes = tavle = feire = false;
      const felles = { nett: true, antall, l, kat, niva, fro, ute: [], ferdig: false };
      if (o.modus === "hvisk" && antall >= MIN_HVISK) {
        const lengde = antall > 10 || o.lengde !== 2 ? 1 : 2;
        const L = lengde * antall - ((lengde * antall) % 2);
        S.spill = Object.assign(felles, {
          modus: "hvisk",
          tid: [0, 30, 45, 60].includes(o.htid) ? o.htid : 30,
          egen: o.egen === true,
          L,
          k: 0,
          kjeder: Array.from({ length: antall }, () => ({ m: null, ledd: [] })),
          lev: Array(antall).fill(false),
          del: Array(antall).fill(null),
        });
        return;
      }
      const valgt = [1, 2, 3].includes(o.runder) ? o.runder : standardRunder(antall);
      const runder = Math.min(valgt, Math.max(1, Math.floor(MAKS_TEGNINGER / antall)));
      const rekke = tegneRekke(antall, 0, runder, (kamp - 1) % antall); // one seat on per match
      S.spill = Object.assign(felles, {
        modus: "tegn",
        hvisk: o.modus === "hvisk", // the host chose Hviskeleken, but there are fewer than four
        tid: [45, 60, 90].includes(o.tid) ? o.tid : 60,
        rekke,
        tur: 0,
        fase: "klar",
        krav: kravListe(o.krav === true, rekke.length, R.nett.tilfeldig(fro, "krav")),
        poeng: Array(antall).fill(0),
        historikk: [],
        samarbeid: antall === 2,
        lag: 0,
        ord: null,
        strek: [],
        angret: [],
        apen: null,
        nops: 0,
        biter: 0,
        data: 0,
        // Moves of ops per drawing: all the drawings' moves (and their starts and ends) stay under 1880.
        K: Math.min(130, Math.floor(1880 / rekke.length) - 2),
      });
    },
    trekk(S, t, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      // A move came in: the phones that wait for their turn plan again.
      clearTimeout(NL.koId);
      NL.koId = null;
      NL.minTur = false;
      if (!paNett(sp) || sp.ferdig) return;
      const live = !okt.gjenspill;
      if (Number.isInteger(okt.n) && okt.n >= NETT_TAK) {
        // The room's list is nearly full (only a phone sending far too much gets here): the match ends.
        if (sp.modus === "tegn" && sp.fase === "tegn") avsluttNettTur(sp, false, -1);
        sp.ferdig = true;
        sp.kuttet = true;
        if (live) tegnes = feire = true;
        return;
      }
      const m = nettLes(sp, t, sete);
      if (!m) return;
      const i = meg();
      if (m.type === "start") {
        sp.ord = m.ord;
        sp.fase = "tegn";
        if (live) {
          R.lyd.pop();
          if (sete !== i) R.si(R.t("{navn} tegner nå. Skriv hva du tror det er!", { navn: R.navn(sete) }));
          tegnes = true;
        }
      } else if (m.type === "d") {
        Object.assign(sp, { strek: m.d.strek, angret: m.d.angret, apen: m.d.apen });
        sp.nops += t.o.length;
        sp.biter += 1;
        sp.data += m.bytes;
        if (live) tavle = true;
      } else if (m.type === "g" || m.type === "ute") {
        const ord = ordTekst(sp.ord);
        const tegner = tegnerNa(sp);
        avsluttNettTur(sp, m.type === "g", sete);
        if (live) {
          if (m.type === "g") {
            R.lyd.riktig();
            if (sete === i || tegner === i) R.vibrer([30, 40, 70]);
            R.si(R.t("{navn} gjettet det: {ord}!", { navn: sete === i ? R.t("Du") : R.navn(sete), ord }));
          } else {
            R.lyd.snu();
            R.si(R.t("Ordet var {ord}.", { ord }));
          }
          if (sp.ferdig) feire = true;
          tegnes = true;
        }
      } else if (m.type === "forbi") {
        nesteNettTur(sp);
        if (live) {
          if (sp.ferdig) feire = true;
          tegnes = true;
        }
      } else if (m.type === "hd") {
        if (t.j === 0) sp.del[sete] = { u: t.u, j: 0, s: [], data: 0, m: m.motiv };
        const x = sp.del[sete];
        x.s.push(...m.strek);
        x.data += m.bytes;
        x.j += 1;
        if (t.f === 1) {
          const kj = sp.kjeder[kjedeFor(sp, sete)];
          if (!kj.ledd.length) kj.m = x.m;
          kj.ledd.push({ i: sete, s: x.s });
          sp.lev[sete] = true;
          sp.del[sete] = null;
          hviskFerdigSteg(S, sp, live);
        }
      } else if (m.type === "hg") {
        sp.kjeder[kjedeFor(sp, sete)].ledd.push({ i: sete, g: m.g });
        sp.lev[sete] = true;
        hviskFerdigSteg(S, sp, live);
      } else if (m.type === "videre") {
        nyttSteg(sp);
        if (live) hviskNyttSteg(S, sp);
      }
    },
    // The seat left: never waited for again. A drawer who was getting ready or drawing: that drawing
    // is over (what was drawn goes to the exhibition, unsolved), and the next one gets ready.
    borte(S, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      clearTimeout(NL.koId);
      NL.koId = null;
      if (!paNett(sp) || sp.ferdig || !inne(sp, sete)) return;
      const live = !okt.gjenspill;
      sp.ute.push(sete);
      if (sp.modus === "tegn") {
        if (sete === tegnerNa(sp)) {
          if (sp.fase === "tegn") avsluttNettTur(sp, false, -1);
          else nesteNettTur(sp);
        }
        if (sp.antall - sp.ute.length < 2) sp.ferdig = true;
        if (live) {
          if (sp.ferdig) feire = true;
          tegnes = true;
        }
        return;
      }
      sp.del[sete] = null;
      const for_ = sp.k;
      sjekkSteg(sp);
      if (live) {
        if (sp.k !== for_) hviskNyttSteg(S, sp);
        else if (S.skjerm === "n-hvent") tegnes = true;
      }
    },
    skjerm(S) {
      const sp = S.spill;
      if (!sp) return "n-klar";
      if (sp.modus === "tegn") return sp.ferdig ? "n-slutt" : sp.fase === "tegn" ? "n-tegn" : "n-klar";
      if (sp.ferdig) return "n-kjede";
      const i = meg();
      const o = oppgave(sp, i);
      if (!o || sp.lev[i] || (NL.h.levert && NL.h.levert.k === sp.k)) return "n-hvent";
      if (o === "gjett") return "n-hgjett";
      const tom = !sp.kjeder[kjedeFor(sp, i)].ledd.length;
      return tom && egenStart(sp) && !NL.h.setning ? "n-hskriv" : "n-htegn";
    },
    // Tegn og gjett: the drawer while getting ready; everyone in while it is drawn (draw, or guess).
    // Hviskeleken: this phone while it has something to deliver; else the first still missing.
    tur(S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.ferdig) return null;
      const i = meg();
      if (sp.modus === "tegn") {
        if (sp.fase === "klar") return tegnerNa(sp);
        return inne(sp, i) ? i : null;
      }
      if (inne(sp, i) && !sp.lev[i] && !(NL.h.levert && NL.h.levert.k === sp.k)) return i;
      // (Waiting for several: the title names the first after me, as the list below reads.)
      for (let x = 1; x <= sp.antall; x++) {
        const j = (i + x) % sp.antall;
        if (inne(sp, j) && !sp.lev[j]) return j;
      }
      return null;
    },
    ferdig: (S) => !!S.spill && !!S.spill.ferdig,
    // After every live move, a replay, a move the room dropped, or the line coming back: the local
    // part follows the match, what is owed is sent, then the screen.
    etter(S) {
      const sp = S.spill;
      if (!paNett(sp)) return;
      synk(S);
      pump(S);
      if (tegnes) {
        tegnes = tavle = false;
        nettTegn(S);
      } else if (tavle) {
        tavle = false;
        if (skue) skue.oppdater();
      }
    },
  };
  // Hviskeleken: an item came in. Its sender, or everyone when the step is over, sees something new.
  function hviskFerdigSteg(S, sp, live) {
    const for_ = sp.k;
    sjekkSteg(sp);
    if (!live) return;
    if (sp.k !== for_) hviskNyttSteg(S, sp);
    else if (S.skjerm === "n-hvent") tegnes = true;
  }
  function hviskNyttSteg(S, sp) {
    tegnes = true;
    // This phone was still drawing or guessing: the others went on without it.
    if (S.skjerm === "n-htegn" || S.skjerm === "n-hgjett" || S.skjerm === "n-hskriv") R.toast(R.t("De andre gikk videre uten deg denne gangen"));
    if (sp.ferdig) feire = true;
    else R.lyd.pop();
  }

  // ---------- The guessers' sheet: the drawing as it comes in ----------
  // New points are drawn bit by bit over about half a second (as if the pen moved), so the lines
  // flow in rather than jump. The stroke still being drawn gets its end once it is done. Anything
  // that is not more of the same (an undo, a clear) draws the whole sheet again.
  class Skue {
    constructor(ark, kilde) {
      this.ark = ark;
      this.flate = ark.parentElement;
      this.lerret = ark.querySelector("canvas");
      this.kilde = kilde;
      this.ctx = null;
      this.w = 0;
      this.h = 0;
      this.vist = [];
      this.hale = true;
      this.ko = [];
      this.ramme = 0;
      this.obs = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.tilpass()) : null;
      if (this.obs) this.obs.observe(this.flate);
      this.tilpass();
    }
    tilpass() {
      const fw = this.flate.clientWidth;
      const fh = this.flate.clientHeight;
      if (!fw || !fh) return;
      let w = Math.min(fw, Math.floor(fh * FORHOLD));
      let h = Math.round(w / FORHOLD);
      if (h > fh) {
        h = fh;
        w = Math.floor(h * FORHOLD);
      }
      if (w === this.w && h === this.h) return;
      this.w = w;
      this.h = h;
      Object.assign(this.ark.style, { width: w + "px", height: h + "px", left: Math.round((fw - w) / 2) + "px", top: Math.round((fh - h) / 2) + "px" });
      this.ctx = klargjor(this.lerret, w, h, 2);
      this.tegnAlt();
    }
    steg([s, k]) {
      const ctx = this.ctx;
      if (!s) return blankt(ctx);
      stil(ctx, s);
      if (k < 0) avslutt(ctx, s.p);
      else if (k === 0) prikk(ctx, s.p);
      else segment(ctx, s.p, k);
    }
    stoppAnimasjon() {
      if (this.ramme) cancelAnimationFrame(this.ramme);
      this.ramme = 0;
      while (this.ko.length) this.steg(this.ko.shift());
    }
    tegnAlt() {
      if (!this.ctx) return;
      if (this.ramme) cancelAnimationFrame(this.ramme);
      this.ramme = 0;
      this.ko = [];
      const d = this.kilde();
      const strek = d ? d.strek : [];
      const apen = !!(d && d.apen);
      blankt(this.ctx);
      strek.forEach((t, i) => {
        const s = les(t);
        if (!s) return;
        if (s.tom || i < strek.length - 1 || !apen) return helStrek(this.ctx, s);
        for (let k = 0; k < s.p.length / 2; k++) this.steg([s, k]);
      });
      this.vist = strek.slice();
      this.hale = !apen;
    }
    oppdater() {
      if (!this.ctx) return;
      const d = this.kilde();
      if (!d) return;
      const ny = d.strek;
      const gml = this.vist;
      const n0 = gml.length;
      let ok = ny.length >= n0;
      for (let i = 0; ok && i < n0 - 1; i++) ok = ny[i] === gml[i];
      let fra = 0;
      if (ok && n0) {
        const a = les(gml[n0 - 1]);
        const b = les(ny[n0 - 1]);
        if (gml[n0 - 1] === ny[n0 - 1]) fra = a && !a.tom ? a.p.length / 2 : 0;
        else if (a && b && !a.tom && !b.tom && !this.hale && a.f === b.f && a.s === b.s && b.p.length > a.p.length && a.p.every((v, k) => v === b.p[k])) fra = a.p.length / 2;
        else ok = false;
      }
      if (!ok) return this.tegnAlt();
      this.stoppAnimasjon();
      const steg = [];
      const apen = !!d.apen;
      if (n0) {
        const s = les(ny[n0 - 1]);
        if (s && !s.tom) {
          for (let k = fra; k < s.p.length / 2; k++) steg.push([s, k]);
          if (!this.hale && (n0 < ny.length || !apen)) steg.push([s, -1]);
        }
      }
      for (let i = n0; i < ny.length; i++) {
        const s = les(ny[i]);
        if (!s) continue;
        if (s.tom) {
          steg.push([null, 0]);
          continue;
        }
        for (let k = 0; k < s.p.length / 2; k++) steg.push([s, k]);
        if (i < ny.length - 1 || !apen) steg.push([s, -1]);
      }
      this.vist = ny.slice();
      this.hale = !ny.length || !apen || (ny.length === n0 && this.hale);
      if (!steg.length) return;
      if (R.rolig()) {
        for (const x of steg) this.steg(x);
        return;
      }
      this.ko = steg;
      const total = steg.length;
      const varighet = R.klamp(total * 14, 120, 600);
      let start = 0;
      let gjort = 0;
      const ramme = (na) => {
        if (!start) start = na;
        const mal = Math.min(total, Math.ceil(((na - start) / varighet) * total));
        while (gjort < mal && this.ko.length) {
          this.steg(this.ko.shift());
          gjort++;
        }
        this.ramme = this.ko.length ? requestAnimationFrame(ramme) : 0;
      };
      this.ramme = requestAnimationFrame(ramme);
    }
    stopp() {
      if (this.ramme) cancelAnimationFrame(this.ramme);
      this.ramme = 0;
      if (this.obs) this.obs.disconnect();
      this.lerret.width = this.lerret.height = 0;
    }
  }

  // The board this phone draws on, on the net: the drawer's (its ops go to the room while it draws)
  // or a Hviskeleken drawing (delivered whole).
  function nettBrett(S, ark) {
    const tegn = S.spill.modus === "tegn";
    return new Brett(ark, {
      strek: () => (tegn ? lokalTegning(S).strek : NL.h.strek),
      verktoy: () => (tegn ? NL.verktoy : NL.h.verktoy),
      kan: () => kanTegneNett(S),
      vedStrek: (t) => (tegn ? nettStrekSlutt(S, t) : hviskStrek(S, t)),
      vedStart: () => (tegn ? nettStrekStart(S) : hviskStart(S)),
      vedFlytt: tegn ? () => pump(S) : null,
      vedLast: () => R.toast(NL.full || (!tegn && !NL.h.ute && !NL.h.levert) ? FULLT : R.t("Tiden er ute!")),
    });
  }

  // The clock on a drawing screen on the net: shown only (see planleggTid for what it may do).
  const nettKlokke = (sek) =>
    `<div class="timer kunst-klokke" id="kunst-tid" role="timer" aria-live="off"><span class="timer-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="spor" cx="60" cy="60" r="54"/><circle class="fyll" cx="60" cy="60" r="54"/></svg><span class="timer-tid">${R.formaterTid(Math.ceil(sek))}</span></span></div>`;
  function nettSlutt(S) {
    const sp = S.spill;
    if (sp.modus === "tegn") return sp.fase === "tegn" ? NL.slutt : 0;
    return NL.h.t0 ? NL.h.t0 + sp.tid * 1000 : 0;
  }
  const nettIgjen = (S) => {
    const slutt = nettSlutt(S);
    return slutt ? Math.max(0, slutt - Date.now()) / 1000 : S.spill.tid;
  };
  function nettUr(S) {
    const el = document.getElementById("kunst-tid");
    const sp = S.spill;
    if (!el || !sp.tid) return;
    const fyll = el.querySelector(".fyll");
    const tid = el.querySelector(".timer-tid");
    const omkrets = 2 * Math.PI * 54;
    const tikk = () => {
      const igjen = nettIgjen(S);
      if (fyll) {
        fyll.style.strokeDasharray = String(omkrets);
        fyll.style.strokeDashoffset = String(omkrets * (1 - igjen / sp.tid));
      }
      if (tid) tid.textContent = R.formaterTid(Math.ceil(igjen));
      el.classList.toggle("lite", igjen <= 10 && igjen > 0);
      el.classList.toggle("ferdig", igjen <= 0);
    };
    tikk();
    const id = setInterval(tikk, 250);
    aktive.push({ stopp: () => clearInterval(id) });
  }

  // ---------- Screens on the net ----------
  const kravLinje = (krav) => (krav ? `<p class="kunst-krav"><span class="kunst-krav-ikon" aria-hidden="true">${krav.ikon}</span><span><small>${esc(R.t("Kunstnerkrav"))}</small><b>${esc(krav.tekst)}</b></span></p>` : "");
  // The drawing just finished, on the screen where the next one gets ready.
  function forrigeHtml(sp) {
    const n = sp.historikk.length - 1;
    const h = sp.historikk[n];
    if (!h) return "";
    const ord = ordTekst(h.o);
    const tekst = !h.ok
      ? R.t("Ingen gjettet den.")
      : sp.samarbeid
        ? R.t("{navn} gjettet den!", { navn: R.navn(h.g) })
        : R.t("{navn} gjettet den: +1 til {begge}.", { navn: R.navn(h.g), begge: R.ramsOpp([R.navn(h.g), R.navn(h.t)]) });
    return `<section class="kunst-forrige${h.ok ? " ok" : ""}">
      <button type="button" class="kunst-forrige-ark" data-h="spill-av" data-v="t${n}" aria-label="${esc(R.t("Spill av tegningen av {ord}", { ord }))}">${visArk("t" + n, R.t("Tegning av {ord}", { ord }), "mini")}</button>
      <div class="kunst-forrige-tekst"><p class="etikett">${esc(R.t("Ordet var"))}</p><p class="kunst-forrige-ord">${esc(ord)}</p><p>${esc(tekst)}</p></div>
    </section>`;
  }
  function duoTallNett(sp) {
    const ok = sp.historikk.filter((t) => t.ok).length;
    return `<p class="kunst-duo-linje">${esc(R.t("Dere har klart {n} av {av} sammen", { n: ok, av: sp.historikk.length }))}</p>`;
  }
  const hviskSteg = (S) => R.t("Steg {n}/{av}", { n: Math.min(S.spill.k + 1, S.spill.L), av: S.spill.L });

  const NETT_SKJERMER = {
    // Tegn og gjett: the drawer holds the card and starts; the others get ready (and see the last drawing).
    "n-klar": {
      tittel: turTittel,
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const t = tegnerNa(sp);
        const jeg = t === meg();
        const krav = kravFor(sp.krav[sp.tur]);
        const merknad = sp.hvisk && !sp.historikk.length ? `<p class="hjelp kunst-merknad">${esc(R.t("Hviskeleken trenger fire spillere – med færre blir det Tegn og gjett."))}</p>` : "";
        const topp = `${forrigeHtml(sp)}${merknad}
          <div class="kunst-gi">${R.avatar(t, "stor")}<div><p class="etikett">${esc(turTittel(S))}</p><h1 id="skjerm-tittel">${esc(jeg ? R.t("Din tur å tegne!") : R.t("{navn} tegner snart", { navn: R.navn(t) }))}</h1></div></div>
          ${kravLinje(krav)}`;
        if (jeg) {
          const sender = NL.startet === sp.tur;
          return `${topp}
            ${R.ui.mappe({ id: "ord", etikett: R.t("Hemmelig ord"), tekst: R.t("Hold fingeren på kortet for å se"), etikettAria: R.t("Hold fingeren på kortet for å se det hemmelige ordet") })}
            ${R.ui.dokk(
              R.ui.knapp(sender ? R.t("Starter …") : NL.sett ? R.t("Start – {n} s", { n: sp.tid }) : R.t("Se ordet først"), "n-start", { av: !NL.sett || sender }),
              R.ui.lenkerad(sender ? "" : R.ui.lenke(R.t("Bytt ord"), "n-bytt"), R.ui.lenke(R.t("Avslutt"), "avslutt")),
            )}`;
        }
        return `${topp}
          <p class="ingress">${esc(sp.samarbeid ? R.t("Gjør deg klar: skriv hva du tror tegningen er.") : R.t("Gjør deg klar: den som skriver riktig ord først, får poenget."))}</p>
          ${sp.samarbeid ? duoTallNett(sp) : R.ui.poengliste(rader(sp))}
          ${R.ui.dokk(R.ui.lenkerad(NL.vent === `klar:${sp.tur}` ? R.ui.lenke(R.t("Hopp over {navn}", { navn: R.navn(t) }), "n-forbi") : "", R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
      },
      inn: () => R.holdVaken(),
    },

    // Tegn og gjett while it is drawn: the board for the drawer, the sheet and the answer field for the others.
    "n-tegn": {
      tittel: turTittel,
      tilbake: "hjem",
      fast: true,
      vis(S) {
        const sp = S.spill;
        const t = tegnerNa(sp);
        const navn = R.navn(t);
        const krav = kravFor(sp.krav[sp.tur]);
        const hvem = (liten) =>
          `<p class="kunst-hvem">${R.avatar(t)}<span>${
            krav ? `<small class="krav"><span aria-hidden="true">${krav.ikon} </span><span class="vh">${esc(R.t("Kunstnerkrav:"))} </span>${esc(krav.kort)}</small>` : `<small>${esc(liten)}</small>`
          }<b>${esc(navn)}</b></span></p>`;
        if (t === meg()) {
          const ute = NL.ferdigTegnet;
          const d = lokalTegning(S);
          return `<div class="kunst-fast">
            <h1 class="vh" id="skjerm-tittel">${esc(R.t("Du tegner"))}</h1>
            <div class="kunst-topp">
              ${nettKlokke(nettIgjen(S))}
              ${hvem(R.t("Du tegner"))}
              <button type="button" class="kunst-titt" id="kunst-titt" aria-pressed="false" aria-label="${esc(R.t("Vis ordet – hold fingeren her"))}">${IKON.oye}<span>${esc(R.t("Ordet"))}</span></button>
              <p class="kunst-titt-boble" id="kunst-titt-boble" hidden></p>
            </div>
            ${levendeArk(ute ? `<div class="kunst-slor ute"><span class="stempel">${esc(R.t("Tiden er ute!"))}</span></div>` : "")}
            ${verktoyHtml({ verktoy: NL.verktoy, strek: d.strek, angret: d.angret }, ute, "n-")}
            ${R.ui.dokk(R.ui.knapp2(R.t("Gi opp"), "n-opp", { av: ute }))}
          </div>`;
        }
        const sender = !!(NL.gjett && NL.gjett.tur === sp.tur);
        const linje = sender
          ? R.t("Riktig! Sender svaret ditt …")
          : NL.feil
            ? R.t("«{tekst}» var ikke riktig – prøv igjen!", { tekst: NL.feil })
            : sp.samarbeid
              ? R.t("Skriv hva du tror det er.")
              : R.t("Den som skriver riktig først, får poenget.");
        return `<div class="kunst-fast kunst-fast-gjett">
          <div class="kunst-topp">
            ${nettKlokke(nettIgjen(S))}
            ${hvem(R.t("Tegner"))}
          </div>
          <h1 class="vh" id="skjerm-tittel">${esc(R.t("{navn} tegner", { navn }))}</h1>
          <div class="kunst-flate"><div class="kunst-ark skue"><canvas role="img" aria-label="${esc(R.t("Tegningen til {navn}", { navn }))}"></canvas></div></div>
          ${R.ui.dokk(`<form class="kunst-nettgjett" data-skjema="n-gjett" autocomplete="off">
            <label class="vh" for="kunst-ngjett">${esc(R.t("Hva tror du tegningen er?"))}</label>
            <div class="kunst-gjettrad">
              <input class="tekstfelt" id="kunst-ngjett" data-felt="n-gjett" maxlength="${MAKS_GJETT}" enterkeyhint="send" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="${esc(R.t("Jeg tror det er …"))}" value="${esc(NL.utkast)}"${sender ? " disabled" : ""}>
              <button class="knapp" type="submit" id="kunst-nsend"${sender || !NL.utkast.trim() ? " disabled" : ""}>${esc(R.t("Gjett"))}</button>
            </div>
            <p class="hjelp kunst-forsok" id="kunst-forsok" aria-live="polite">${esc(linje)}</p>
            ${NL.vent === `ute:${sp.tur}` ? R.ui.lenkerad(R.ui.lenke(R.t("Avslutt tegningen"), "n-ute")) : ""}
          </form>`)}
        </div>`;
      },
      inn: () => R.holdVaken(),
    },

    "n-slutt": {
      tittel: R.t("Kåringen"),
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const r = rader(sp);
        const topp = Math.max(0, ...r.map((x) => x.poeng));
        const vinnere = topp > 0 ? r.filter((x) => x.poeng === topp) : [];
        const ok = sp.historikk.filter((t) => t.ok);
        const alle = sp.historikk.length;
        const banner = sp.samarbeid
          ? R.ui.banner({ klasse: "aksent", etikett: R.t("Dere to sammen"), tittel: R.t("Dere klarte {n} av {av}", { n: ok.length, av: alle }), tekst: alle && ok.length === alle ? R.t("Full pott – alle tegningene ble gjettet!") : "", stemning: alle && ok.length * 2 >= alle ? "jubel" : ok.length ? "" : "lei" })
          : R.ui.banner({
              klasse: "aksent",
              etikett: !vinnere.length ? R.t("Kunstutstillingen") : vinnere.length > 1 ? R.t("Delt seier") : R.t("Kveldens kunstner"),
              tittel: !vinnere.length ? R.t("Ingen poeng denne gangen") : R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(vinnere.map((x) => R.navn(x.i))), n: vinnere.length }),
              stemning: vinnere.length ? "jubel" : "",
            });
        const fakta = [];
        const uloste = sp.historikk.filter((t) => !t.ok);
        if (uloste.length) fakta.push(`🕵️ ${R.t("Uløst mysterium: «{ord}».", { ord: ordTekst(uloste[uloste.length - 1].o) })}`);
        if (alle && !sp.samarbeid) fakta.push(`🖼️ ${R.t("{n} av {tegninger} ble gjettet.", { n: ok.length, tegninger: R.flertall(alle, "tegning", "tegninger") })}`);
        if (sp.kuttet) fakta.push(`⏹️ ${R.t("Kampen ble for lang til å spilles videre på nett.")}`);
        const galleri = sp.historikk
          .map((t, n) => {
            const ord = ordTekst(t.o);
            const krav = kravFor(t.krav);
            return `<li><button type="button" class="kunst-flis" data-h="spill-av" data-v="t${n}" aria-label="${esc(R.t("Spill av tegningen av {ord}", { ord }))}">${visArk("t" + n, R.t("Tegning av {ord}", { ord }))}<span class="kunst-flis-tekst"><b>${esc(ord)}</b><small>${esc(R.navn(t.t))} ${t.ok ? "✓" : "✗"}</small>${
              krav ? `<small class="kunst-flis-krav"><span aria-hidden="true">${krav.ikon}</span> ${esc(krav.kort)}</small>` : ""
            }</span></button></li>`;
          })
          .join("");
        return `
          ${banner}
          ${sp.samarbeid ? "" : (vinnere.length ? R.ui.pall(r) : "") + R.ui.poengliste(r)}
          ${fakta.length ? `<ul class="kunst-fakta">${fakta.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
          ${alle ? R.ui.knapp2(R.t("Del utstillingen som bilde"), "lag-bilde") : ""}
          ${galleri ? `<section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Utstillingen"))}</h2><span class="tall">${esc(R.t("Trykk for å spille av"))}</span></div><ol class="kunst-galleri">${galleri}</ol></section>` : ""}
          ${R.nett.sluttDokk()}`;
      },
      inn(S) {
        R.slippVaken();
        if (!feire) return;
        feire = false;
        const sp = S.spill;
        const ok = sp.historikk.filter((t) => t.ok).length;
        if (sp.samarbeid ? ok > 0 && ok * 2 >= sp.historikk.length : sp.poeng.some((p) => p > 0)) {
          R.lyd.fanfare();
          R.konfetti();
        } else R.lyd.pling();
      },
    },

    // Hviskeleken: «Skriv startsetningen selv» – a sentence of one's own before the first drawing of a chain.
    "n-hskriv": {
      tittel: hviskSteg,
      tilbake: "hjem",
      vis(S) {
        const utkast = NL.h.utkast || "";
        return `
          <div class="kunst-gjett-topp">
            <p class="etikett">${esc(R.t("Du starter en kjede"))}</p>
            <h1 id="skjerm-tittel">${esc(R.t("Skriv startsetningen"))}</h1>
          </div>
          <form class="kunst-gjettskjema kunst-setningskjema" data-skjema="n-setning" autocomplete="off">
            <label class="vh" for="kunst-nsetning">${esc(R.t("Startsetningen"))}</label>
            <input class="tekstfelt" id="kunst-nsetning" data-felt="n-setning" maxlength="${MAKS_SETNING}" enterkeyhint="next" autocapitalize="sentences" autocomplete="off" spellcheck="false" placeholder="${esc(R.t("For eksempel: En elg på skøyter"))}" value="${esc(utkast)}">
            <p class="hjelp">${esc(R.t("Hold den hemmelig: etterpå tegner du den selv, og de andre ser bare tegningen."))}</p>
            ${R.ui.dokk(
              `<button class="knapp" type="submit" id="kunst-nsetning-send"${utkast.trim() ? "" : " disabled"}>${esc(R.t("Tegn den"))}</button>`,
              R.ui.lenkerad(R.ui.lenke(R.t("Gi meg et ord i stedet"), "n-hord")),
            )}
          </form>`;
      },
    },

    "n-htegn": {
      tittel: hviskSteg,
      tilbake: "hjem",
      fast: true,
      vis(S) {
        const sp = S.spill;
        const c = kjedeFor(sp, meg());
        const kj = sp.kjeder[c];
        const tom = !kj.ledd.length;
        const motiv = tom ? (egenStart(sp) ? NL.h.setning : ordTekst(kjedeOrd(sp, c))) : kj.ledd[kj.ledd.length - 1].g;
        const ute = NL.h.ute;
        const urort = sp.tid && !NL.h.t0;
        return `<div class="kunst-fast">
          <div class="kunst-topp">
            ${sp.tid ? nettKlokke(nettIgjen(S)) : ""}
            <div class="kunst-oppgave">
              <p class="etikett">${esc(tom ? (egenStart(sp) ? R.t("Tegn setningen din") : R.t("Tegn dette ordet")) : R.t("Tegn dette"))}</p>
              <h1 id="skjerm-tittel" class="${R.lengdeKlasse(motiv)}">${esc(motiv)}</h1>
              ${urort ? `<p class="kunst-tidhint" id="kunst-tidhint">${esc(R.t("Klokka starter når du tegner"))}</p>` : ""}
            </div>
            ${tom && !egenStart(sp) && !NL.h.strek.length ? `<button type="button" class="kunst-bytt" data-h="n-hbytt" aria-label="${esc(R.t("Bytt ord"))}">${IKON.bytt}<span>${esc(R.t("Bytt"))}</span></button>` : ""}
          </div>
          ${levendeArk(ute ? `<div class="kunst-slor ute"><span class="stempel">${esc(R.t("Tiden er ute!"))}</span></div>` : "")}
          ${verktoyHtml(NL.h, ute, "n-")}
          ${R.ui.dokk(R.ui.knapp(R.t("Ferdig – send videre"), "n-hferdig"))}
        </div>`;
      },
      inn: () => R.holdVaken(),
    },

    "n-hgjett": {
      tittel: hviskSteg,
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const c = kjedeFor(sp, meg());
        const kj = sp.kjeder[c];
        const n = kj.ledd.length - 1;
        const navn = R.navn(kj.ledd[n].i);
        return `
          <div class="kunst-gjett-topp">
            <p class="etikett">${esc(R.t("{navn} tegnet", { navn }))}</p>
            <h1 id="skjerm-tittel">${esc(R.t("Hva er dette?"))}</h1>
          </div>
          <div class="kunst-innramming kunst-gjettbilde">
            ${visArk(`k${c}-${n}`, R.t("Tegningen du skal gjette"))}
            <button type="button" class="kunst-spillav" data-h="spill-av" data-v="k${c}-${n}">${IKON.spill}<span>${esc(R.t("Se den bli tegnet"))}</span></button>
          </div>
          <form class="kunst-gjettskjema" data-skjema="n-gjett" autocomplete="off">
            <label class="vh" for="kunst-ngjett">${esc(R.t("Hva tror du tegningen er?"))}</label>
            <input class="tekstfelt" id="kunst-ngjett" data-felt="n-gjett" maxlength="${kjedeMaks(kj)}" enterkeyhint="send" autocapitalize="sentences" autocomplete="off" spellcheck="false" placeholder="${esc(R.t("Jeg tror det er …"))}" value="${esc(NL.h.utkast || "")}">
            ${R.ui.dokk(`<button class="knapp" type="submit" id="kunst-nsend"${(NL.h.utkast || "").trim() ? "" : " disabled"}>${esc(R.t("Send videre"))}</button>`)}
          </form>`;
      },
    },

    // Delivered (or nothing to do this step): who is still missing.
    "n-hvent": {
      tittel: hviskSteg,
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const i = meg();
        const sender = !!(NL.h.levert && NL.h.levert.k === sp.k && !sp.lev[i]);
        const mangler = [];
        for (let j = 0; j < sp.antall; j++) if (inne(sp, j) && !sp.lev[j] && !(j === i && sender)) mangler.push(j);
        const rader_ = Array.from({ length: sp.antall }, (_, j) => j)
          .filter((j) => inne(sp, j))
          .map((j) => {
            const klar = sp.lev[j] || (j === i && sender);
            return `<li class="${klar ? "klar" : ""}">${R.avatar(j)}<b>${esc(R.navn(j))}</b><span>${esc(klar ? (j === i && sender ? R.t("sender …") : R.t("ferdig")) : oppgave(sp, j) === "gjett" ? R.t("gjetter …") : R.t("tegner …"))}</span></li>`;
          })
          .join("");
        const videre = NL.vent === `h:${sp.k}` && mangler.length && !sender && sp.lev[i] && NL.h.videre !== sp.k;
        return `
          <div class="kunst-hvent">
            ${R.figur()}
            <p class="etikett">${esc(hviskSteg(S))}</p>
            <h1 id="skjerm-tittel">${esc(sender ? R.t("Sender …") : mangler.length ? R.t("Venter på {navn} …", { navn: R.ramsOpp(mangler.map((j) => R.navn(j))) }) : R.t("Alle er ferdige!"))}</h1>
            <p class="ingress">${esc(sp.k + 1 >= sp.L ? R.t("Etter dette steget får dere se alle kjedene.") : R.t("Når alle er ferdige, får du neste oppgave."))}</p>
          </div>
          <ul class="kunst-klarliste">${rader_}</ul>
          ${R.ui.dokk(videre ? R.ui.knapp2(R.t("Gå videre uten {navn}", { navn: R.ramsOpp(mangler.map((j) => R.navn(j))) }), "n-videre") : "", R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
      },
    },

    // The end: every chain, link by link, each drawing played stroke by stroke (on this phone only).
    "n-kjede": {
      tittel: R.t("Kjedene"),
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const c = valgtKjede(sp);
        const kj = sp.kjeder[c];
        const vist = Math.min(NL.vist[c] || 1, kj.ledd.length + 1);
        const ledd = [];
        for (let x = -1; x < vist - 1; x++) ledd.push(nettLedd(sp, c, x, x === vist - 2));
        const igjen = kj.ledd.length + 1 - vist;
        const starter = kj.ledd.length ? kj.ledd[0].i : c;
        const fra = kj.m ? (kj.m.egen ? kj.m.o : stor(kj.m.o)) : "";
        const sisteGjett = kj.ledd.filter((x) => typeof x.g === "string").pop();
        const hele = !!(sisteGjett && kj.m && likOrdL(sp.l, sisteGjett.g, kj.m.o));
        let traff = 0;
        let gjetninger = 0;
        kj.ledd.forEach((x, k) => {
          if (typeof x.g !== "string") return;
          gjetninger += 1;
          if (likOrdL(sp.l, x.g, motivTekst(kj, k - 1))) traff += 1;
        });
        const finale = !igjen && kj.ledd.length
          ? `<div class="kunst-finale">
              <span class="stempel ${hele ? "mynte" : ""}">${esc(hele ? R.t("Hele veien!") : R.t("På jordet!"))}</span>
              ${sisteGjett ? `<p class="kunst-finale-par"><span class="kunst-finale-kort"><small>${esc(kj.m && kj.m.egen ? R.t("Startsetningen") : R.t("Startordet"))}</small><b>${esc(fra)}</b></span><span class="kunst-finale-pil" aria-hidden="true">↓</span><span class="kunst-finale-kort sist"><small>${esc(R.t("Ble til slutt"))}</small><b>${esc(R.t("«{tekst}»", { tekst: sisteGjett.g }))}</b></span></p>` : ""}
              <p class="kunst-dom">${esc(!gjetninger ? R.t("Ingen rakk å gjette denne.") : !traff ? R.t("Ingen gjetninger traff blink. Herlig kaos!") : traff === gjetninger ? R.t("Alle gjetningene traff blink. Er dere tankelesere?") : R.t("{n} av {gjetninger} traff blink.", { n: traff, gjetninger: R.flertall(gjetninger, "gjetning", "gjetninger") }))}</p>
            </div>`
          : "";
        return `
          <div class="kunst-kjedevalg">
            <button type="button" class="ikonknapp" data-h="n-kjede" data-v="-1" aria-label="${esc(R.t("Forrige kjede"))}"${sp.antall > 1 ? "" : " disabled"}><span aria-hidden="true">‹</span></button>
            <p><b>${esc(R.t("Kjede {n} av {av}", { n: c + 1, av: sp.antall }))}</b><small>${esc(R.t("{navn} startet", { navn: R.navn(starter) }))}</small></p>
            <button type="button" class="ikonknapp" data-h="n-kjede" data-v="1" aria-label="${esc(R.t("Neste kjede"))}"${sp.antall > 1 ? "" : " disabled"}><span aria-hidden="true">›</span></button>
          </div>
          <h1 id="skjerm-tittel" class="kunst-galleri-tittel">${esc(R.t("Hva ble det til?"))}</h1>
          ${sp.kuttet ? `<p class="hjelp">${esc(R.t("Kampen ble for lang til å spilles videre på nett."))}</p>` : ""}
          <ol class="kunst-kjede">${ledd.join("")}</ol>
          ${igjen ? `<div class="stabel kunst-kjede-neste">${R.ui.knapp(R.t("Vis neste · {n} igjen", { n: igjen }), "n-vis-neste")}</div>` : ""}
          ${finale}
          ${!igjen ? `<div class="stabel">${kj.ledd.length > 1 ? R.ui.knapp2(R.t("Del kjeden som bilde"), "lag-bilde") : ""}${R.ui.knapp2(R.t("Se kjeden på nytt"), "n-se-igjen")}${sp.antall > 1 ? R.ui.knapp2(R.t("Neste kjede"), "n-kjede", { v: 1 }) : ""}</div>` : ""}
          ${R.nett.sluttDokk()}`;
      },
      inn(S) {
        R.slippVaken();
        if (!feire) return;
        feire = false;
        R.lyd.fanfare();
      },
    },
  };
  // The chain shown at the end: this phone's own to begin with.
  function valgtKjede(sp) {
    if (!(NL.kjede >= 0 && NL.kjede < sp.antall)) NL.kjede = R.klamp(meg(), 0, sp.antall - 1);
    return NL.kjede;
  }
  // One link of chain c at the end: x = −1 is its start, then the drawings and guesses.
  function nettLedd(sp, c, x, ny) {
    const kj = sp.kjeder[c];
    const klasse = ny ? " ny" : "";
    if (x < 0) {
      const m = kj.m;
      const pille = !m ? "" : m.egen ? `✍️ ${esc(R.t("Egen startsetning"))}` : ordPille({ o: m.o, k: m.k, n: m.n });
      return `<li class="kunst-ledd start${klasse}"><p class="etikett">${esc(m && m.egen ? R.t("Startsetningen") : R.t("Startordet"))}</p><p class="kunst-ordet">${esc(m ? (m.egen ? m.o : stor(m.o)) : "?")}</p>${pille ? `<p class="kort-pille">${pille}</p>` : ""}</li>`;
    }
    const st = kj.ledd[x];
    const navn = R.navn(st.i);
    const tegning = Array.isArray(st.s);
    const hvem = `<p class="kunst-hvem-liten">${R.avatar(st.i)}<span>${esc(tegning ? R.t("{navn} tegnet", { navn: "{navn}" }) : R.t("{navn} gjettet", { navn: "{navn}" })).replace("{navn}", () => `<b>${esc(navn)}</b>`)}</span></p>`;
    if (tegning) {
      return `<li class="kunst-ledd tegning${klasse}">${hvem}<button type="button" class="kunst-spillknapp" data-h="spill-av" data-v="k${c}-${x}" aria-label="${esc(R.t("Spill av tegningen til {navn}", { navn }))}">${visArk(`k${c}-${x}`, R.t("Tegningen til {navn}", { navn }))}<span class="kunst-spill-ikon">${IKON.spill}</span></button></li>`;
    }
    const treff = x > 0 && likOrdL(sp.l, st.g, motivTekst(kj, x - 1));
    return `<li class="kunst-ledd gjett${klasse}">${hvem}<p class="kunst-boble${treff ? " treff" : ""}">${esc(R.t("«{tekst}»", { tekst: st.g }))}${
      treff ? `<span class="kunst-blink" aria-hidden="true">🎯</span><span class="vh"> – ${esc(R.t("traff blink"))}</span>` : ""
    }</p></li>`;
  }
  // A chain as the one-phone game keeps one, for the picture to share (whole pairs: it ends on a guess).
  function kjedeSomSpill(sp, c) {
    const kj = sp.kjeder[c];
    const ledd = kj.ledd.slice(0, kj.ledd.length - (kj.ledd.length % 2));
    return { modus: "hvisk", rekke: ledd.map((x) => x.i), steg: ledd, ord: kj.m ? { o: kj.m.o, k: kj.m.k, n: kj.m.n, egen: !!kj.m.egen } : { o: "?" } };
  }

  // ---------- Actions on the net ----------
  const NETT_HANDLINGER = {
    "n-bytt"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.fase !== "klar" || tegnerNa(sp) !== meg() || NL.startet === sp.tur) return;
      const gml = tegneOrd(sp).o;
      for (let x = 0; x < 50 && tegneOrd(sp).o === gml; x++) NL.s += 1;
      NL.sett = false;
      lagreHemmelig();
      R.vis();
      R.lyd.sveip();
      R.toast(R.t("Nytt ord! Hold fingeren på kortet for å se det."));
    },
    async "n-start"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.fase !== "klar" || tegnerNa(sp) !== meg() || !NL.sett || opptatt || NL.startet === sp.tur) return;
      const tur = sp.tur;
      opptatt = true;
      let ok = false;
      try {
        ok = await R.nedtelling(["3", "2", "1", R.t("TEGN!")], 600);
      } finally {
        opptatt = false;
      }
      if (!ok || R.S !== S || S.spill !== sp || sp.tur !== tur || sp.fase !== "klar") return;
      NL.startet = tur;
      pump(S);
      R.vis();
    },
    "n-forbi"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.fase !== "klar" || NL.vent !== `klar:${sp.tur}`) return;
      NL.forbi = sp.tur;
      pump(S);
    },
    async "n-opp"(el, e, S) {
      const sp = S.spill;
      if (!erTegner(S) || NL.ferdigTegnet) return;
      const tur = sp.tur;
      const fortsatt = R.vakt();
      const ja = await R.bekreft(R.t("Gi opp denne tegningen?"), R.t("Ordet blir vist, og ingen får poeng for den."), R.t("Gi opp"), R.t("Tegn videre"));
      if (!ja || !fortsatt() || S.spill !== sp || sp.tur !== tur || sp.fase !== "tegn") return;
      NL.ferdigTegnet = true;
      fullforStrek();
      R.vis();
      pump(S);
    },
    "n-ute"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.fase !== "tegn" || NL.vent !== `ute:${sp.tur}`) return;
      NL.uteAndre = sp.tur;
      pump(S);
    },
    // The tools: the same as on one phone, for the drawing this phone makes.
    "n-farge"(el, e, S) {
      if (!paNett(S.spill)) return;
      nettVerktoyData(S).verktoy.f = R.klamp(Number(el.dataset.v) || 0, 0, FARGER.length - 1);
      oppdaterVerktoy(S);
    },
    "n-visk"(el, e, S) {
      if (!paNett(S.spill)) return;
      nettVerktoyData(S).verktoy.f = -1;
      oppdaterVerktoy(S);
    },
    "n-storrelse"(el, e, S) {
      if (!paNett(S.spill)) return;
      nettVerktoyData(S).verktoy.s = Number(el.dataset.v) === 1 ? 1 : 0;
      oppdaterVerktoy(S);
    },
    "n-angre"(el, e, S) {
      nettVerktoyOp(S, "U");
    },
    "n-gjenta"(el, e, S) {
      nettVerktoyOp(S, "R");
    },
    "n-tom"(el, e, S) {
      if (nettVerktoyOp(S, "C")) {
        R.lyd.sveip();
        R.toast(R.t("Tømt! «Angre» henter tegningen tilbake."));
      }
    },
    // --- Hviskeleken ---
    "n-hbytt"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || oppgave(sp, meg()) !== "tegn" || NL.h.strek.length || sp.kjeder[kjedeFor(sp, meg())].ledd.length) return;
      const c = kjedeFor(sp, meg());
      const gml = kjedeOrd(sp, c).o;
      for (let x = 0; x < 50 && kjedeOrd(sp, c).o === gml; x++) NL.h.s += 1;
      lagreHemmelig();
      R.vis();
      R.lyd.sveip();
    },
    "n-hord"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || !egenStart(sp)) return;
      NL.h.ord = true;
      lagreHemmelig();
      R.lyd.sveip();
      nettTegn(S);
    },
    async "n-hferdig"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || oppgave(sp, meg()) !== "tegn" || NL.h.levert) return;
      fullforStrek();
      const k = sp.k;
      if (!harTegnet(NL.h.strek) && !NL.h.ute) {
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Sende et tomt ark?"), R.t("Den neste må gjette hva ingenting er …"), R.t("Send tomt"), R.t("Tegn litt"));
        if (!ja || !fortsatt() || S.spill !== sp || sp.k !== k) return;
      }
      leverTegning(S);
    },
    "n-videre"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.modus !== "hvisk" || NL.vent !== `h:${sp.k}`) return;
      NL.h.videre = sp.k;
      pump(S);
      R.vis();
    },
    "n-kjede"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.modus !== "hvisk" || !sp.ferdig) return;
      const d = Number(el.dataset.v) < 0 ? -1 : 1;
      NL.kjede = (valgtKjede(sp) + d + sp.antall) % sp.antall;
      R.vis();
      window.scrollTo(0, 0);
    },
    "n-vis-neste"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.modus !== "hvisk" || !sp.ferdig) return;
      const c = valgtKjede(sp);
      const kj = sp.kjeder[c];
      const vist = Math.min(NL.vist[c] || 1, kj.ledd.length + 1);
      if (vist > kj.ledd.length) return;
      NL.vist[c] = vist + 1;
      const x = vist - 1;
      if (Array.isArray(kj.ledd[x].s)) {
        spillAvNeste = `k${c}-${x}`;
        R.lyd.sveip();
      } else R.lyd.pop();
      R.vis();
      const siste = R.$$("#skjerm .kunst-ledd");
      const ny = siste[siste.length - 1];
      if (ny && ny.scrollIntoView) ny.scrollIntoView({ behavior: R.rolig() ? "auto" : "smooth", block: "center" });
    },
    "n-se-igjen"(el, e, S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.modus !== "hvisk") return;
      NL.vist[valgtKjede(sp)] = 1;
      R.vis();
      window.scrollTo(0, 0);
    },
  };
  // For the tests (node:vm has no canvas): the pure parts, and a finger on this phone's board.
  window.KunstnerenNett = {
    konst: { Q, STREK_MAKS, TREKK_MAKS, TMAKS, HMAKS, HTAK, HBITER, MAKS_TEGNINGER, NETT_TAK, TAK, KO_MS, STILLE_MS, VENT_UTE, VENT_KLAR },
    kodStrek,
    lesStrek,
    tilRute,
    delOpp,
    fortsettOps,
    pakk,
    lagOpplasting,
    brukOps,
    opBytes,
    nettLes,
    likOrdL,
    lokal: () => NL,
    lokalTegning,
    // A finger on the drawer's board: down, moves (logical points), up.
    ned(S, x, y) {
      const v = nettVerktoyData(S).verktoy;
      brett = { na: { f: v.f, s: v.s, p: [x, y] }, peker: 1, tegnAlt() {}, fullfor() {} };
      if (S.spill.modus === "tegn") nettStrekStart(S);
      else hviskStart(S);
    },
    flytt(S, p) {
      brett.na.p.push(...p);
      pump(S);
    },
    opp(S) {
      const na = brett.na;
      brett.na = null;
      brett.peker = null;
      const t = kodStrek(na.f, na.s, forenkle(na.p, FORENKLING));
      if (S.spill.modus === "tegn") nettStrekSlutt(S, t);
      else hviskStrek(S, t);
    },
  };

  // Undo, redo or clear on the net: one op for the drawer (Tegn og gjett), or on this phone's own
  // drawing (Hviskeleken). true when something changed.
  function nettVerktoyOp(S, op) {
    const sp = S.spill;
    if (!paNett(sp) || !brett || !kanTegneNett(S)) return false;
    fullforStrek();
    const d = nettVerktoyData(S);
    if (op === "U" ? !d.strek.length : op === "R" ? !d.angret.length : !harTegnet(d.strek)) return false;
    if (sp.modus === "tegn") {
      NL.ko.push({ op, videre: false });
      pump(S);
    } else {
      brukOp(NL.h, op);
      lagreHemmelig();
    }
    brett.tegnAlt();
    oppdaterVerktoy(S);
    R.vibrer(8);
    return true;
  }

  // ---------- Screens ----------

  const SKJERMER = {
    hjem: {
      tilbake: "portal",
      vis(S) {
        const sp = S.spill;
        const pagar = iGang(S);
        const status = !pagar
          ? ""
          : sp.modus === "tegn"
            ? R.t("tegning {n} av {av}", { n: sp.tur + 1, av: sp.rekke.length })
            : sp.na >= sp.rekke.length
              ? R.t("se kjeden")
              : R.t("steg {n} av {av}", { n: sp.na + 1, av: sp.rekke.length });
        // Something to beat: the fastest guess on this phone takes the place of the third fact.
        const raskest = rekorder().raskest;
        return R.ui.spillhjem({
          slagordHtml: `${esc(R.t("Tegn med fingeren."))}<br><em>${esc(R.t("De andre gjetter i vilt kor."))}</em>`,
          knapperHtml: R.ui.startKnapper({ pagar, fortsettTekst: R.t("Fortsett · {status}", { status }), ekstraHtml: (R.nett ? R.nett.knapp() : "") + R.ui.lenke(R.t("Slik spiller du"), "regler") }),
          merker: [
            ["2–20", R.t("spillere")],
            [String(ALLE.length), R.t("ord å tegne")],
            raskest ? [R.t("{n} s", { n: raskest.sek }), R.t("rekord")] : ["2", R.t("spillmåter")],
          ],
        });
      },
    },

    oppsett: {
      tittel: R.t("Nytt spill"),
      tilbake: "hjem",
      vis: oppsettHtml,
    },

    // Tegn og gjett: give the phone to the drawer, who holds the card to see the word.
    ord: {
      tittel: turTittel,
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const krav = kravFor(sp.krav);
        return `
          <div class="kunst-gi">
            ${R.avatar(sp.tegner, "stor")}
            <div>
              <p class="etikett">${esc(R.t("Gi mobilen til"))}</p>
              <h1 id="skjerm-tittel">${esc(R.navn(sp.tegner))}</h1>
              ${sp.lag ? R.ui.lagmerke(lagFor(sp, sp.tegner)) : ""}
            </div>
          </div>
          ${krav ? `<p class="kunst-krav"><span class="kunst-krav-ikon" aria-hidden="true">${krav.ikon}</span><span><small>${esc(R.t("Kunstnerkrav"))}</small><b>${esc(krav.tekst)}</b></span></p>` : ""}
          ${R.ui.mappe({ id: "ord", etikett: R.t("Hemmelig ord"), tekst: R.t("Hold fingeren på kortet for å se"), etikettAria: R.t("Hold fingeren på kortet for å se det hemmelige ordet") })}
          ${R.ui.dokk(
            R.ui.knapp(sp.sett ? R.t("Start – {n} s", { n: sp.tid }) : R.t("Se ordet først"), "tegn-start", { av: !sp.sett }),
            R.ui.lenkerad(R.ui.lenke(R.t("Bytt ord"), "bytt-ord"), R.ui.lenke(R.t("Avslutt"), "avslutt")),
          )}`;
      },
      inn(S) {
        S.spill.her = "ord";
      },
    },

    tegn: {
      tittel: turTittel,
      tilbake: "hjem",
      fast: true,
      vis(S) {
        const sp = S.spill;
        const ute = sp.fase === "ute";
        const navn = R.navn(sp.tegner);
        const slor = ute
          ? `<div class="kunst-slor ute"><span class="stempel">${esc(R.t("Tiden er ute!"))}</span><p>${esc(R.t("Ropte noen riktig i siste liten?"))}</p></div>`
          : sp.pause
            ? `<div class="kunst-slor"><p class="etikett">${esc(R.t("Pause"))}</p>${R.ui.knapp(R.t("Fortsett"), "fortsett-tegning", { ikon: "▶" })}</div>`
            : "";
        return `<div class="kunst-fast">
          <h1 class="vh" id="skjerm-tittel">${esc(R.t("{navn} tegner", { navn }))}</h1>
          <div class="kunst-topp">
            <button type="button" class="timer kunst-klokke" id="kunst-tid" data-h="pause" aria-label="${esc(R.t("Pause"))}"${ute || sp.pause ? " disabled" : ""}><span class="timer-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="spor" cx="60" cy="60" r="54"/><circle class="fyll" cx="60" cy="60" r="54"/></svg><span class="timer-tid">${R.formaterTid(sp.igjen)}</span></span><span class="kunst-klokke-merke" aria-hidden="true">${IKON.pause}</span></button>
            <p class="kunst-hvem">${R.avatar(sp.tegner)}<span>${
              kravFor(sp.krav)
                ? `<small class="krav"><span aria-hidden="true">${kravFor(sp.krav).ikon} </span><span class="vh">${esc(R.t("Kunstnerkrav:"))} </span>${esc(kravFor(sp.krav).kort)}</small>`
                : `<small>${esc(sp.lag ? lagNavn(lagFor(sp, sp.tegner)) : R.t("Tegner"))}</small>`
            }<b>${esc(navn)}</b></span></p>
            <button type="button" class="kunst-titt" id="kunst-titt" aria-pressed="false" aria-label="${esc(R.t("Vis ordet – hold fingeren her"))}">${IKON.oye}<span>${esc(R.t("Ordet"))}</span></button>
            <p class="kunst-titt-boble" id="kunst-titt-boble" hidden></p>
          </div>
          ${levendeArk(slor)}
          ${verktoyHtml(sp, ute || sp.pause)}
          ${R.ui.dokk(
            `<div class="knapprad kunst-dokkrad${ute ? " lik" : ""}">${
              ute
                ? R.ui.knapp2(R.t("Ingen gjettet"), "ingen") + R.ui.knapp(R.t("Noen gjettet!"), "gjettet", { variant: "mynte" })
                : R.ui.knapp2(R.t("Hopp over"), "ingen") + R.ui.knapp(R.t("Gjettet!"), "gjettet", { variant: "mynte" })
            }</div>`,
          )}
        </div>`;
      },
      inn(S) {
        const sp = S.spill;
        sp.her = "tegn";
        R.holdVaken();
        if (sp.fase === "tegn") lagKlokke(S, !sp.pause);
      },
      ut(S) {
        const sp = S.spill;
        fullforStrek();
        const t = R.timer("kunst-tid");
        if (sp && t && sp.fase === "tegn" && t.kjorer) sp.pause = true;
        stoppKlokke(S);
      },
    },

    // The answer: the drawing with its stamp, the word, and — everyone against everyone — the
    // chips where the table says who guessed it. «Neste» opens up once that is done.
    resultat: {
      tittel: turTittel,
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const n = sp.historikk.length - 1;
        const tur = sp.historikk[n];
        const siste = sp.tur + 1 >= sp.rekke.length;
        const ord = ordTekst(tur.o);
        const venter = venterGjetter(sp);
        const tid = R.flertall(tur.sek, "sekund", "sekunder");
        let tekst;
        if (!tur.ok) tekst = [R.t("Ingen poeng denne gangen."), R.t("Den var visst vrien!"), R.t("Noen ord er rett og slett vriene."), R.t("Neste gang sitter den!")][n % 4];
        else if (sp.samarbeid) tekst = R.t("Godt jobba! Gjettet på {tid}.", { tid });
        else if (sp.lag) tekst = R.t("Godt jobba! +1 til {navn} – gjettet på {tid}.", { navn: lagNavn(lagFor(sp, tur.t)), tid });
        else if (venter) tekst = R.t("Gjettet på {tid}! +1 til {navn} for tegningen.", { tid, navn: R.navn(tur.t) });
        else tekst = R.t("Godt jobba! +1 til {navn} – gjettet på {tid}.", { navn: R.ramsOpp([R.navn(tur.g), R.navn(tur.t)]), tid });
        const andre = Array.from({ length: sp.antall }, (_, i) => i).filter((i) => i !== tur.t);
        const hvem =
          tur.ok && velgerGjetter(sp)
            ? `<section class="seksjon kunst-hvem-valg"><h2>${esc(R.t("Hvem gjettet det?"))}</h2>${R.ui.velgere("gjetter", andre, tur.g >= 0 ? tur.g : null)}</section>`
            : "";
        const videre = venter
          ? R.ui.knapp(R.t("Velg hvem som gjettet"), "neste", { av: true })
          : siste
            ? R.ui.knapp(R.t("Til kåringen"), "slutt")
            : R.ui.knapp(R.t("Neste: {navn}", { navn: R.navn(sp.rekke[sp.tur + 1]) }), "neste");
        return `
          <div class="kunst-resultat${hvem ? " med-valg" : ""}">
            <div class="kunst-innramming">${visArk("t" + n, R.t("Tegning av {ord}", { ord }))}<span class="stempel ${tur.ok ? "mynte" : ""}">${esc(tur.ok ? R.t("Riktig!") : R.t("Uløst"))}</span></div>
            <div class="kunst-resultat-tekst">
              <p class="etikett">${esc(R.t("Ordet var"))}</p>
              <h1 id="skjerm-tittel" class="kunst-ordet ${R.lengdeKlasse(ord)}">${esc(ord)}</h1>
              <p class="kunst-pluss">${esc(tekst)}</p>
              ${kravFor(tur.krav) ? `<p class="kunst-kravlinje"><span aria-hidden="true">${kravFor(tur.krav).ikon}</span> ${esc(R.t("Kunstnerkrav:"))} ${esc(kravFor(tur.krav).kort.toLocaleLowerCase(R.lokale))}</p>` : ""}
            </div>
          </div>
          ${hvem}
          ${sp.samarbeid ? duoStatus(sp) : R.ui.poengliste(rader(sp, tur.pluss))}
          ${R.ui.dokk(videre, R.ui.lenkerad(R.ui.lenke(R.t("Angre"), "angre-poeng"), siste ? "" : R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
      },
      inn(S) {
        S.spill.her = "resultat";
      },
    },

    slutt: {
      tittel: R.t("Kåringen"),
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const r = rader(sp);
        const topp = Math.max(0, ...r.map((x) => x.poeng));
        const vinnere = topp > 0 ? r.filter((x) => x.poeng === topp) : [];
        const navn = (x) => (x.lag != null ? lagNavn(x.lag) : R.navn(x.i));
        const ny = sp.rekord || {};
        const ok = sp.historikk.filter((t) => t.ok);
        const alle = sp.historikk.length;
        let banner;
        if (sp.samarbeid) {
          // Two players have no winner: what they got together, and the record to beat.
          const hele = alle >= sp.rekke.length;
          const rek = rekorder().duo[duoNokkel(sp)];
          let tekst;
          if (!hele) tekst = rek != null ? R.t("Rekorden deres på {tegninger} er {n}.", { tegninger: R.flertall(sp.rekke.length, "tegning", "tegninger"), n: rek }) : "";
          else if (alle && ok.length === alle) tekst = R.t("Full pott – alle tegningene ble gjettet!");
          else if (ny.duo) tekst = R.t("Den gamle rekorden var {n}.", { n: ny.gmlDuo });
          else if (ny.gmlDuo == null) tekst = R.t("Nå har dere en rekord å slå neste gang.");
          else if (ok.length === ny.gmlDuo) tekst = R.t("Akkurat like bra som rekorden deres.");
          else tekst = R.t("Rekorden deres er {n} av {av}.", { n: ny.gmlDuo, av: alle });
          banner = R.ui.banner({
            klasse: "aksent",
            etikett: ny.duo ? R.t("Ny rekord!") : R.t("Dere to sammen"),
            tittel: R.t("Dere klarte {n} av {av}", { n: ok.length, av: alle }),
            tekst,
            stemning: ny.duo || (alle && ok.length * 2 >= alle) ? "jubel" : ok.length ? "" : "lei",
          });
        } else {
          banner = R.ui.banner({
            klasse: "aksent",
            etikett: !vinnere.length ? R.t("Kunstutstillingen") : vinnere.length > 1 ? R.t("Delt seier") : sp.lag ? R.t("Vinnerlaget") : R.t("Kveldens kunstner"),
            tittel: !vinnere.length ? R.t("Ingen poeng denne gangen") : R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(vinnere.map(navn)), n: vinnere.length }),
            stemning: vinnere.length ? "jubel" : "",
          });
        }
        const fakta = [];
        if (ok.length) {
          // The same drawing as the record looks at: one with something on the sheet, if there is one.
          const tegnet = ok.filter((t) => harTegnet(t.s));
          const raskest = (tegnet.length ? tegnet : ok).slice().sort((a, b) => a.sek - b.sek)[0];
          fakta.push(`⚡ ${R.t("Raskest: «{ord}» ble gjettet på {tid}.", { ord: ordTekst(raskest.o), tid: R.flertall(raskest.sek, "sekund", "sekunder") })}${ny.raskest && tegnet.length ? ` ${R.t("Ny rekord!")}` : ""}`);
        }
        const uloste = sp.historikk.filter((t) => !t.ok);
        if (uloste.length) fakta.push(`🕵️ ${R.t("Uløst mysterium: «{ord}».", { ord: ordTekst(uloste[uloste.length - 1].o) })}`);
        if (alle && !sp.samarbeid) fakta.push(`🖼️ ${R.t("{n} av {tegninger} ble gjettet.", { n: ok.length, tegninger: R.flertall(alle, "tegning", "tegninger") })}`);
        const galleri = sp.historikk
          .map((t, n) => {
            const ord = ordTekst(t.o);
            const krav = kravFor(t.krav);
            return `<li><button type="button" class="kunst-flis" data-h="spill-av" data-v="t${n}" aria-label="${esc(R.t("Spill av tegningen av {ord}", { ord }))}">${visArk("t" + n, R.t("Tegning av {ord}", { ord }))}<span class="kunst-flis-tekst"><b>${esc(ord)}</b><small>${esc(R.navn(t.t))} ${t.ok ? "✓" : "✗"}</small>${
              krav ? `<small class="kunst-flis-krav"><span aria-hidden="true">${krav.ikon}</span> ${esc(krav.kort)}</small>` : ""
            }</span></button></li>`;
          })
          .join("");
        return `
          ${banner}
          ${sp.samarbeid ? "" : (vinnere.length ? R.ui.pall(r) : "") + R.ui.poengliste(r)}
          ${fakta.length ? `<ul class="kunst-fakta">${fakta.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
          ${alle ? R.ui.knapp2(R.t("Del utstillingen som bilde"), "lag-bilde") : ""}
          ${
            galleri
              ? `<section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Utstillingen"))}</h2><span class="tall">${esc(R.t("Trykk for å spille av"))}</span></div><ol class="kunst-galleri">${galleri}</ol></section>`
              : ""
          }
          ${R.ui.flereSpill({ antall: sp.antall })}
          ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
      },
      inn(S) {
        const sp = S.spill;
        R.slippVaken();
        if (sp.feiret) return;
        sp.feiret = true;
        // In proportion: a winner, a new record or (for two) at least half of the drawings.
        const ok = sp.historikk.filter((t) => t.ok).length;
        const ny = sp.rekord || {};
        if (sp.samarbeid ? ny.duo || (ok > 0 && ok * 2 >= sp.historikk.length) : sp.poeng.some((p) => p > 0)) {
          R.lyd.fanfare();
          R.konfetti();
        } else R.lyd.pling();
      },
    },

    // ---------- Hviskeleken ----------

    hgi: {
      tittel: stegTittel,
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const k = sp.na;
        const i = sp.rekke[k];
        // «Avslutt» at every hand-over, not only the first: nobody is locked into a long chain.
        const avslutt = R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt"));
        if (i === BORD) {
          // An odd number of players: the last drawing is for everyone. Nothing here is secret.
          return `
            ${kjedePrikker(sp)}
            <div class="gi-til">
              ${hAvatar(BORD, "gigant")}
              <p class="etikett">${esc(R.t("Siste tegning"))}</p>
              <h1 id="skjerm-tittel">${esc(R.t("Samle gjengen!"))}</h1>
              <p class="kunst-oppdrag">🤔 ${esc(R.t("Hele bordet gjetter den siste tegningen sammen"))}</p>
              <p class="hjelp">${esc(R.t("Legg mobilen slik at alle ser."))}</p>
            </div>
            ${R.ui.dokk(R.ui.knapp(R.t("Vis tegningen"), "hjeg"), avslutt)}`;
        }
        const oppdrag = k === 0 ? (sp.ord.egen && !sp.ord.o ? R.t("Du skal finne på en hemmelig setning og tegne den") : R.t("Du skal tegne et hemmelig ord")) : hTegner(k) ? R.t("Du skal tegne det forrige svaret") : R.t("Du skal gjette hva tegningen er");
        return `
          ${kjedePrikker(sp)}
          <div class="gi-til">
            ${R.avatar(i, "gigant")}
            <p class="etikett">${esc(R.t("Gi mobilen til"))}</p>
            <h1 id="skjerm-tittel">${esc(R.navn(i))}</h1>
            <p class="kunst-oppdrag">${hTegner(k) ? "✏️" : "🤔"} ${esc(oppdrag)}</p>
            <p class="ikke-se">🙈 ${esc(R.t("Ikke vis skjermen til de andre"))}</p>
          </div>
          ${R.ui.dokk(R.ui.knapp(R.t("Jeg er {navn}", { navn: R.navn(i) }), "hjeg"), avslutt)}`;
      },
      inn(S) {
        S.spill.her = "hgi";
      },
    },

    // «Skriv startsetningen selv»: the first player types a secret sentence, then draws it.
    // The sentence is secret too, so a reload goes through the hand-over again.
    hskriv: {
      tittel: stegTittel,
      tilbake: "hjem",
      gjenoppta: "hgi",
      vis(S) {
        const sp = S.spill;
        const utkast = sp.utkast || "";
        return `
          <div class="kunst-gjett-topp" data-hemmelig>
            <p class="etikett">${esc(R.t("{navn} starter kjeden", { navn: R.navn(sp.rekke[0]) }))}</p>
            <h1 id="skjerm-tittel">${esc(R.t("Skriv startsetningen"))}</h1>
          </div>
          <form class="kunst-gjettskjema kunst-setningskjema" data-skjema="setning" autocomplete="off">
            <label class="vh" for="kunst-setning">${esc(R.t("Startsetningen"))}</label>
            <input class="tekstfelt" id="kunst-setning" data-felt="setning" maxlength="${MAKS_SETNING}" enterkeyhint="next" autocapitalize="sentences" autocomplete="off" spellcheck="false" placeholder="${esc(R.t("For eksempel: En elg på skøyter"))}" value="${esc(utkast)}">
            <p class="hjelp">${esc(R.t("Hold den hemmelig: etterpå tegner du den selv, og de andre ser bare tegningen."))}</p>
            ${R.ui.dokk(
              `<button class="knapp" type="submit" id="kunst-setning-send"${utkast.trim() ? "" : " disabled"}>${esc(R.t("Tegn den"))}</button>`,
              R.ui.lenkerad(R.ui.lenke(R.t("Gi meg et ord i stedet"), "hord")),
            )}
          </form>`;
      },
      inn(S) {
        S.spill.her = "hskriv";
      },
    },

    // Shows the secret to draw, so a reload (or "Fortsett") goes through the hand-over again.
    htegn: {
      tittel: stegTittel,
      tilbake: "hjem",
      gjenoppta: "hgi",
      fast: true,
      vis(S) {
        const sp = S.spill;
        const motiv = hMotiv(sp, sp.na);
        const urort = sp.tid && sp.igjen >= sp.tid && !sp.ute;
        return `<div class="kunst-fast">
          <div class="kunst-topp">
            ${sp.tid ? R.ui.timer({ id: "kunst-tid", sekunder: Math.ceil(sp.igjen) }) : ""}
            <div class="kunst-oppgave">
              <p class="etikett">${esc(sp.na === 0 ? (sp.ord.egen ? R.t("Tegn setningen din") : R.t("Tegn dette ordet")) : R.t("Tegn dette"))}</p>
              <h1 id="skjerm-tittel" class="${R.lengdeKlasse(motiv)}">${esc(motiv)}</h1>
              ${urort ? `<p class="kunst-tidhint" id="kunst-tidhint">${esc(R.t("Klokka starter når du tegner"))}</p>` : ""}
            </div>
            ${sp.na === 0 && !sp.ord.egen && !sp.strek.length ? `<button type="button" class="kunst-bytt" data-h="hbytt" aria-label="${esc(R.t("Bytt ord"))}">${IKON.bytt}<span>${esc(R.t("Bytt"))}</span></button>` : ""}
          </div>
          ${levendeArk(sp.ute ? `<div class="kunst-slor ute"><span class="stempel">${esc(R.t("Tiden er ute!"))}</span><p>${esc(R.t("Send tegningen videre."))}</p></div>` : "")}
          ${verktoyHtml(sp, sp.ute)}
          ${R.ui.dokk(R.ui.knapp(sp.ute ? R.t("Send videre") : R.t("Ferdig – send videre"), "hferdig"))}
        </div>`;
      },
      inn(S) {
        const sp = S.spill;
        sp.her = "htegn";
        R.holdVaken();
        if (sp.tid && !sp.ute) lagKlokke(S, false);
      },
      ut(S) {
        fullforStrek();
        stoppKlokke(S);
      },
    },

    // Shows the drawing only this player may see: resumes through the hand-over too.
    hgjett: {
      tittel: stegTittel,
      tilbake: "hjem",
      gjenoppta: "hgi",
      vis(S) {
        const sp = S.spill;
        const k = sp.na;
        // The last drawing of an odd chain: the whole table guesses, and one of them writes it down.
        const bord = sp.rekke[k] === BORD;
        const vet = bord ? [sp.rekke[k - 1], sp.rekke[k - 2]].filter((i) => i >= 0).map((i) => R.navn(i)) : [];
        return `
          <div class="kunst-gjett-topp">
            <p class="etikett">${esc(bord ? R.t("Hele bordet gjetter") : R.t("{navn} gjetter", { navn: R.navn(sp.rekke[k]) }))}</p>
            <h1 id="skjerm-tittel">${esc(bord ? R.t("Hva tror dere dette er?") : R.t("Hva er dette?"))}</h1>
          </div>
          <div class="kunst-innramming kunst-gjettbilde">
            ${visArk("h" + (k - 1), bord ? R.t("Tegningen dere skal gjette") : R.t("Tegningen du skal gjette"))}
            <button type="button" class="kunst-spillav" data-h="spill-av" data-v="h${k - 1}">${IKON.spill}<span>${esc(R.t("Se den bli tegnet"))}</span></button>
          </div>
          <form class="kunst-gjettskjema" data-skjema="gjett" autocomplete="off">
            ${vet.length ? `<p class="hjelp kunst-vet">${esc(R.t("{navn} vet svaret og holder tett.", { navn: R.ramsOpp(vet) }))}</p>` : ""}
            <label class="vh" for="kunst-gjett">${esc(bord ? R.t("Hva tror dere tegningen er?") : R.t("Hva tror du tegningen er?"))}</label>
            <input class="tekstfelt" id="kunst-gjett" data-felt="gjett" maxlength="${gjettMaks(sp)}" enterkeyhint="send" autocapitalize="sentences" autocomplete="off" spellcheck="false" placeholder="${esc(bord ? R.t("Vi tror det er …") : R.t("Jeg tror det er …"))}" value="${esc(sp.utkast || "")}">
            ${R.ui.dokk(`<button class="knapp" type="submit" id="kunst-send"${(sp.utkast || "").trim() ? "" : " disabled"}>${esc(bord ? R.t("Vis kjeden") : R.t("Send videre"))}</button>`)}
          </form>`;
      },
      inn(S) {
        S.spill.her = "hgjett";
      },
    },

    hklar: {
      tittel: R.t("Kjeden er ferdig"),
      tilbake: "hjem",
      vis: () => `
        <div class="banner aksent kunst-klar">
          ${R.figur()}
          <p class="etikett">${esc(R.t("Alle har tegnet og gjettet"))}</p>
          <h1 id="skjerm-tittel">${esc(R.t("Samle gjengen!"))}</h1>
          <p class="ingress">${esc(R.t("Nå får dere se hva ordet ble til på veien rundt bordet."))}</p>
        </div>
        ${R.ui.dokk(R.ui.knapp(R.t("Vis kjeden"), "vis-kjede", { variant: "stor" }))}`,
      inn(S) {
        S.spill.her = "hklar";
        R.lyd.pling();
      },
    },

    galleri: {
      tittel: R.t("Kjeden"),
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const vist = Math.min(sp.vist, sp.rekke.length + 1);
        const ledd = [];
        for (let k = -1; k < vist - 1; k++) ledd.push(leddHtml(sp, k, k === vist - 2));
        return `
          <h1 id="skjerm-tittel" class="kunst-galleri-tittel">${esc(R.t("Hva ble det til?"))}</h1>
          <ol class="kunst-kjede">${ledd.join("")}</ol>
          ${galleriDokk(sp)}`;
      },
      inn(S) {
        S.spill.her = "galleri";
      },
    },

    // The end of a chain: its own moment, centred on the screen.
    hkaring: {
      tittel: R.t("Kåringen"),
      tilbake: "hjem",
      vis(S) {
        const sp = S.spill;
        const { traff, gjetninger, sist, hele: treff } = kjedeFasit(sp);
        const dom = !traff
          ? R.t("Ingen gjetninger traff blink. Herlig kaos!")
          : traff === gjetninger
            ? R.t("Alle gjetningene traff blink. Er dere tankelesere?")
            : R.t("{n} av {gjetninger} traff blink.", { n: traff, gjetninger: R.flertall(gjetninger, "gjetning", "gjetninger") });
        return `
          <div class="kunst-finale">
            <p class="etikett">${esc(sp.kuttet ? R.t("Så langt kom kjeden") : R.t("Kjeden er ferdig"))}</p>
            <span class="stempel ${treff ? "mynte" : ""}">${esc(treff ? R.t("Hele veien!") : R.t("På jordet!"))}</span>
            <div class="kunst-finale-par">
              <p class="kunst-finale-kort"><small>${esc(startTittel(sp))}</small><b>${esc(ordTekst(sp.ord))}</b></p>
              <span class="kunst-finale-pil" aria-hidden="true">↓</span>
              <p class="kunst-finale-kort sist"><small>${esc(R.t("Ble til slutt"))}</small><b>${esc(R.t("«{tekst}»", { tekst: sist }))}</b></p>
            </div>
            <h1 id="skjerm-tittel" class="vh">${esc(R.t("Fra «{fra}» til «{til}»", { fra: ordTekst(sp.ord), til: sist }))}</h1>
            <p class="kunst-dom">${esc(dom)}</p>
          </div>
          <div class="stabel">
            ${R.ui.knapp2(R.t("Del kjeden som bilde"), "lag-bilde")}
            ${R.ui.knapp2(R.t("Se kjeden på nytt"), "se-igjen")}
          </div>
          ${R.ui.flereSpill({ antall: sp.antall })}
          ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "hny"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
      },
      inn(S) {
        const sp = S.spill;
        sp.her = "hkaring";
        sp.ferdig = true; // (also set by the action that leads here; this covers older saved games)
        R.slippVaken();
        if (sp.feiret) return;
        sp.feiret = true;
        // In proportion: the word made it all the way → fanfare; otherwise the laugh it deserves.
        if (kjedeFasit(sp).hele) {
          R.lyd.fanfare();
          R.konfetti();
        } else R.lyd.latter();
      },
    },
  };

  Object.assign(SKJERMER, NETT_SKJERMER);

  // Every screen binds its canvases after a render and lets go of them when it is left.
  for (const sk of Object.values(SKJERMER)) {
    // Drawing screens fill the phone and have their own landscape layout (sheet left, tools right):
    // the kit's landscape layout stays off there.
    if (sk.fast && sk.liggende === undefined) sk.liggende = false;
    const egenEtter = sk.etter;
    const egenUt = sk.ut;
    sk.etter = (S, rot) => {
      fastSide(sk.fast);
      bindLerreter(S, rot);
      if (egenEtter) egenEtter(S, rot);
    };
    sk.ut = (S) => {
      if (egenUt) egenUt(S);
      ryddLerreter();
      brett = null;
      skue = null;
      fastSide(false);
    };
  }

  let opptatt = false; // a countdown is running
  let sisteAvsloring = -1e9; // when the gallery last revealed a link

  R.start({
    id: "kunstneren",
    versjon: 1,

    // The gang's names are shared between the games: start with as many players as they typed.
    tilstand: () => ({
      antall: R.klamp(R.felles.navn.filter((n) => String(n || "").trim()).length || 4, 2, R.MAKS_SPILLERE),
      oppsett: standardOppsett(),
      spill: null,
      nesteStart: 0,
    }),

    pagar: iGang,

    // What the kit writes on every save: the game without the finished drawings that are safely
    // in their own keys (their `s` is saved as null and read back in `lastet`).
    lagre(S) {
      const sp = S.spill;
      if (!sp || !utskilt.size) return S;
      const uten = (liste) => (liste || []).map((t, n) => (t && Array.isArray(t.s) && utskilt.has(n) ? Object.assign({}, t, { s: null }) : t));
      const kopi = Object.assign({}, sp);
      if (sp.modus === "hvisk") kopi.steg = uten(sp.steg);
      else kopi.historikk = uten(sp.historikk);
      return Object.assign({}, S, { spill: kopi });
    },

    lastet(S) {
      S.oppsett = Object.assign(standardOppsett(), S.oppsett || {});
      const o = S.oppsett;
      if (!["tegn", "hvisk"].includes(o.modus)) o.modus = "tegn";
      if (![0, 1, 2, 3].includes(o.niva)) o.niva = 0;
      o.kategorier = ALLE_KAT.filter((id) => (Array.isArray(o.kategorier) ? o.kategorier : ALLE_KAT).includes(id));
      if (![45, 60, 90].includes(o.tid)) o.tid = 60;
      if (![1, 2, 3].includes(o.runder)) o.runder = 2;
      o.runderValgt = o.runderValgt === true;
      if (![0, 2, 3, 4].includes(o.lag)) o.lag = 0;
      o.krav = o.krav === true;
      o.egen = o.egen === true;
      if (![0, 30, 45, 60].includes(o.htid)) o.htid = o.htid === 90 ? 60 : 30;
      if (![1, 2].includes(o.lengde)) o.lengde = 1;
      o.mer = !!o.mer;
      S.antall = R.klamp(Number(S.antall) || 4, 2, R.MAKS_SPILLERE);
      S.nesteStart = Math.max(0, Math.floor(Number(S.nesteStart) || 0)) % R.MAKS_SPILLERE;
      if (!hviskLov(S.antall)) o.modus = "tegn";
      // Finished drawings live in their own keys: put them back before the game is checked.
      utskilt.clear();
      const lagret = S.spill;
      if (lagret && typeof lagret === "object") {
        const liste = lagret.modus === "hvisk" ? lagret.steg : lagret.historikk;
        if (Array.isArray(liste)) {
          liste.forEach((t, n) => {
            if (t && t.s === null) t.s = (typeof lagret.id === "string" && hentTegning(lagret, n)) || [];
          });
        }
      }
      if (!gyldigSpill(S.spill)) S.spill = null;
      else {
        const sp = S.spill;
        if (typeof sp.id !== "string" || !sp.id) sp.id = nyId(); // a game from before drawings had their own keys
        if (sp.modus === "tegn") {
          sp.samarbeid = sp.antall === 2;
          if (!SPILLSKJERMER.tegn.includes(sp.her)) sp.her = "tegn"; // the old «Hvem gjettet?» screen
          // Back after a reload in the middle of a drawing: the clock waits until they are ready.
          if (sp.fase === "tegn") sp.pause = true;
        }
      }
    },

    // (a getter: on the net the guessing is typed, and the tips say what goes through the room)
    get regler() {
      const naa = !!R.paNett && R.paNett() === true;
      const personvern = R.t("På nett går tegningene og det dere skriver, gjennom rommet til de andre mobilene. Rommet slettes senest et døgn etter siste aktivitet.");
      return {
        intro: R.t("Ett spill, to måter: tegn og gjett i kor – eller send tegningene rundt bordet i Hviskeleken."),
        steg: [
          [R.t("Se ordet i smug"), naa ? R.t("Tegneren holder fingeren på kortet på sin mobil og ser det hemmelige ordet.") : R.t("Tegneren holder fingeren på kortet og ser det hemmelige ordet. De andre ser bort.")],
          [R.t("Tegn mot klokka"), R.t("Tegn før tiden renner ut. Ingen bokstaver, tall eller lyder – bare streker!")],
          naa
            ? [R.t("Skriv svaret"), R.t("De andre ser strekene komme og skriver hva de tror det er. Den som skriver riktig først, får 1 poeng – og tegneren får 1.")]
            : [R.t("Rop ut svaret"), R.t("Trykk «Gjettet!» og så på den som gjettet først. Gjetteren får 1 poeng – og tegneren får 1.")],
        ],
        tips: [
          ...(R.nett
            ? [
                R.t("På nett har alle hver sin mobil, fra to til tjue spillere. Tegneren tegner på sin, og de andre ser strekene komme mens det tegnes. Lag er for én mobil: på nett spiller alle mot alle."),
                R.t("Går noen midt i kampen, spiller dere andre videre så lenge minst to er igjen."),
                personvern,
              ]
            : []),
          R.t("Start med store, enkle former. Detaljer kan komme etterpå."),
          R.t("«Angre» tar bort én strek om gangen – og selv «Tøm» kan angres."),
          R.t("Glemt ordet midt i tegningen? Snu mobilen og hold fingeren på øyet øverst."),
          R.t("Er dere to? Da spiller dere sammen: hvor mange tegninger klarer dere – og slår dere rekorden?"),
          R.t("Slå på «Kunstnerkrav» for tegninger med en vri: feil hånd, lukkede øyne og mer."),
          R.t("I Hviskeleken kan den første finne på sin egen hemmelige startsetning: slå på «Skriv startsetningen selv»."),
        ],
        ekstraHtml: `<h3>${esc(R.t("Hviskeleken"))}</h3>
          <ol class="steg">
            <li><b>${esc(R.t("Tegn ordet"))}</b><span>${esc(R.t("Den første får et hemmelig ord og tegner det."))}</span></li>
            <li><b>${esc(R.t("Gjett tegningen"))}</b><span>${esc(R.t("Neste ser bare tegningen og skriver hva den forestiller."))}</span></li>
            <li><b>${esc(R.t("Tegn svaret"))}</b><span>${esc(R.t("Neste ser bare svaret og tegner det – og slik går mobilen rundt."))}</span></li>
          </ol>
          <p class="ingress">${esc(R.t("Hviskeleken er for fire eller flere, og alle er med én gang. Er dere et oddetall, gjetter hele bordet den siste tegningen sammen. Til slutt spilles hele kjeden av, strek for strek. Hvor langt fra startordet havnet dere?"))}</p>${
            R.nett
              ? `<p class="hjelp">${esc(R.t("På nett tegner og gjetter alle samtidig, hver på sin mobil, og kjedene går videre steg for steg. Til slutt kan alle se alle kjedene."))}</p><p class="hjelp">${esc(personvern)}</p>`
              : ""
          }`,
      };
    },

    hemmelig: {
      innhold(S) {
        const sp = S.spill;
        const nett = paNett(sp);
        if (nett && (sp.modus !== "tegn" || sp.fase !== "klar" || tegnerNa(sp) !== meg())) return { html: "" };
        const ord = nett ? tegneOrd(sp) : sp && sp.ord;
        if (!ord) return { html: "" };
        const t = ordTekst(ord);
        return {
          klasse: "aksent",
          html: `<span class="kort-etikett">${esc(R.t("Tegn dette"))}</span><span class="kort-ord ${R.lengdeKlasse(t)}">${esc(t)}</span><span class="kort-pille">${ordPille(ord)}</span><span class="kort-fot">${esc(R.t("Ingen bokstaver, tall eller lyder!"))}</span>`,
        };
      },
      sett(S) {
        if (paNett(S.spill)) {
          if (!NL.sett) {
            NL.sett = true;
            lagreHemmelig();
            R.vis();
            R.lyd.pop();
          }
          return;
        }
        if (S.spill && !S.spill.sett) {
          S.spill.sett = true;
          R.vis();
          R.lyd.pop();
        }
      },
    },

    // …/kunstneren/#hvisk (the Hviskeleken card on the front page): the setup with Hviskeleken chosen,
    // for at least four players. A link never throws a game in progress away: then it is the start
    // screen («Fortsett», or «Nytt spill», which then opens in Hviskeleken).
    vedHash(S, hash) {
      if (hash !== "hvisk") return null;
      if (!hviskLov(S.antall)) S.antall = MIN_HVISK;
      S.oppsett.modus = "hvisk";
      return iGang(S) ? "hjem" : "oppsett";
    },

    vedSpillere(S) {
      if (!lagLov(S.antall, S.oppsett.lag)) S.oppsett.lag = 0;
      if (S.oppsett.modus === "hvisk" && !hviskLov(S.antall)) {
        // The tiles are at the top of the screen, the list of players further down: say it.
        S.oppsett.modus = "tegn";
        R.toast(R.t("Hviskeleken trenger fire spillere – nå blir det Tegn og gjett"));
      }
    },

    felt: {
      // On the net: typed on this phone only (a right guess is the only one that is sent).
      "n-gjett"(S, el) {
        const sp = S.spill;
        if (!paNett(sp)) return;
        const t = R.kutt(el.value, sp.modus === "hvisk" ? UTKAST_MAKS : MAKS_GJETT);
        if (sp.modus === "hvisk") NL.h.utkast = t;
        else NL.utkast = t;
        const knapp = R.$("#kunst-nsend");
        if (knapp) knapp.disabled = !el.value.trim() || !!(NL.gjett && NL.gjett.tur === sp.tur && sp.modus === "tegn");
      },
      "n-setning"(S, el) {
        if (!paNett(S.spill)) return;
        NL.h.utkast = R.kutt(el.value, MAKS_SETNING);
        const knapp = R.$("#kunst-nsetning-send");
        if (knapp) knapp.disabled = !el.value.trim();
      },
      gjett(S, el) {
        if (!S.spill) return;
        S.spill.utkast = el.value.slice(0, gjettMaks(S.spill));
        const knapp = R.$("#kunst-send");
        if (knapp) knapp.disabled = !el.value.trim();
        R.lagre();
      },
      setning(S, el) {
        if (!S.spill) return;
        S.spill.utkast = R.kutt(el.value, MAKS_SETNING);
        const knapp = R.$("#kunst-setning-send");
        if (knapp) knapp.disabled = !el.value.trim();
        R.lagre();
      },
    },

    skjema: {
      // Tegn og gjett on the net: a wrong guess stays here; a right one goes to the room. Hviskeleken:
      // the guess is this phone's item for the step.
      "n-gjett"(S, form) {
        const sp = S.spill;
        if (!paNett(sp)) return;
        const felt = form.querySelector("#kunst-ngjett");
        if (sp.modus === "hvisk") {
          if (oppgave(sp, meg()) !== "gjett" || NL.h.levert) return;
          const kj = sp.kjeder[kjedeFor(sp, meg())];
          const tekst = R.nett.tekst(felt ? felt.value : "", kjedeMaks(kj));
          if (!tekst) {
            if (felt) felt.focus();
            R.toast(R.t("Skriv hva du tror tegningen er"));
            return;
          }
          if (felt) felt.blur();
          return leverGjett(S, tekst);
        }
        if (sp.fase !== "tegn" || tegnerNa(sp) === meg() || !inne(sp, meg()) || (NL.gjett && NL.gjett.tur === sp.tur)) return;
        const tekst = R.nett.tekst(felt ? felt.value : "", MAKS_GJETT);
        if (!tekst) {
          if (felt) felt.focus();
          return;
        }
        if (likOrdL(sp.ord.l, tekst, sp.ord.o)) {
          NL.gjett = { tur: sp.tur, t: tekst };
          NL.feil = "";
          R.lyd.pop();
          pump(S);
          if (felt) felt.blur();
        } else {
          NL.feil = tekst;
          NL.utkast = "";
          R.lyd.feil();
          R.vibrer(20);
          if (felt) {
            felt.value = "";
            felt.focus();
          }
        }
        const linje = R.$("#kunst-forsok");
        if (linje) {
          linje.textContent = NL.gjett ? R.t("Riktig! Sender svaret ditt …") : R.t("«{tekst}» var ikke riktig – prøv igjen!", { tekst: NL.feil });
        }
        const knapp = R.$("#kunst-nsend");
        if (knapp) knapp.disabled = true;
        if (NL.gjett && felt) felt.disabled = true;
      },
      "n-setning"(S, form) {
        const sp = S.spill;
        if (!paNett(sp) || !egenStart(sp) || oppgave(sp, meg()) !== "tegn") return;
        const felt = form.querySelector("#kunst-nsetning");
        const tekst = R.nett.tekst(felt ? felt.value : "", MAKS_SETNING);
        if (!tekst) {
          if (felt) felt.focus();
          R.toast(R.t("Skriv en setning først"));
          return;
        }
        if (felt) felt.blur();
        NL.h.setning = tekst;
        NL.h.utkast = "";
        lagreHemmelig();
        R.lyd.pop();
        nettTegn(S);
      },
      setning(S, form) {
        const sp = S.spill;
        if (!sp || sp.modus !== "hvisk" || sp.na !== 0 || !sp.ord.egen) return;
        const felt = form.querySelector("#kunst-setning");
        const tekst = R.kutt(String(felt ? felt.value : "").replace(/\s+/g, " ").trim(), MAKS_SETNING).trim();
        if (!tekst) {
          if (felt) felt.focus();
          R.toast(R.t("Skriv en setning først"));
          return;
        }
        if (felt) felt.blur();
        sp.ord.o = tekst;
        sp.utkast = "";
        R.lyd.pop();
        R.gaTil("htegn");
      },
      gjett(S, form) {
        const sp = S.spill;
        if (!sp || sp.modus !== "hvisk" || hTegner(sp.na)) return;
        const felt = form.querySelector("#kunst-gjett");
        const tekst = String(felt ? felt.value : "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, gjettMaks(sp));
        if (!tekst) {
          if (felt) felt.focus();
          R.toast(R.t("Skriv hva du tror tegningen er"));
          return;
        }
        if (felt) felt.blur();
        const bord = sp.rekke[sp.na] === BORD;
        sp.steg[sp.na] = { i: sp.rekke[sp.na], g: tekst };
        sp.na += 1;
        nyttHSteg(S);
        R.lyd.pop();
        // After the table's guess everyone is gathered already: straight to the chain.
        if (bord) {
          sp.vist = 1;
          return R.gaTil("galleri");
        }
        R.gaTil(sp.na >= sp.rekke.length ? "hklar" : "hgi");
      },
    },

    skjermer: SKJERMER,

    nett: NETT,

    handlinger: (H = {
      ...NETT_HANDLINGER,
      async nytt(el, e, S) {
        const pagar = iGang(S);
        if (pagar) {
          const fortsatt = R.vakt();
          if (!(await R.bekreftNytt(pagar)) || !fortsatt()) return;
          kastSpill(S);
          R.slippVaken();
        }
        R.gaTil("oppsett");
      },
      hjem: () => R.gaTil("hjem"),
      fortsett(el, e, S) {
        const sp = S.spill;
        if (!sp || !iGang(S)) return R.gaTil("hjem");
        R.holdVaken();
        let mal;
        if (sp.modus === "tegn") mal = sp.fase === "ord" ? "ord" : sp.fase === "resultat" ? "resultat" : "tegn";
        else {
          const lov = SPILLSKJERMER.hvisk;
          mal = lov.includes(sp.her) ? sp.her : lov[0];
          if (mal === "htegn" || mal === "hgjett" || mal === "hskriv") mal = "hgi"; // secrets only after "Jeg er …"
        }
        R.gaTil(mal);
      },

      // --- Setup ---
      mer(el, e, S) {
        S.oppsett.mer = !S.oppsett.mer;
        R.vis();
      },
      modus(el, e, S) {
        S.oppsett.modus = el.dataset.v === "hvisk" && hviskLov(S.antall) ? "hvisk" : "tegn";
        R.vis();
      },
      niva(el, e, S) {
        S.oppsett.niva = Number(el.dataset.v) || 0;
        R.vis();
      },
      kategori(el, e, S) {
        const o = S.oppsett;
        const v = el.dataset.v;
        if (v === "*") o.kategorier = o.kategorier.length === ALLE_KAT.length ? [] : ALLE_KAT.slice();
        else o.kategorier = o.kategorier.includes(v) ? o.kategorier.filter((x) => x !== v) : [...o.kategorier, v];
        o.kategorier = ALLE_KAT.filter((id) => o.kategorier.includes(id));
        R.vis();
      },
      tid(el, e, S) {
        S.oppsett.tid = Number(el.dataset.v) || 60;
        R.vis();
      },
      runder(el, e, S) {
        S.oppsett.runder = R.klamp(Number(el.dataset.v) || 2, 1, 3);
        S.oppsett.runderValgt = true; // from now on the choice counts, not the size of the group
        R.vis();
      },
      lag(el, e, S) {
        const lag = Number(el.dataset.v) || 0;
        if (lagLov(S.antall, lag)) S.oppsett.lag = lag;
        R.vis();
      },
      krav(el, e, S) {
        S.oppsett.krav = !S.oppsett.krav;
        R.vis();
      },
      egen(el, e, S) {
        S.oppsett.egen = !S.oppsett.egen;
        R.vis();
      },
      htid(el, e, S) {
        S.oppsett.htid = Number(el.dataset.v) || 0;
        R.vis();
      },
      lengde(el, e, S) {
        S.oppsett.lengde = Number(el.dataset.v) === 2 ? 2 : 1;
        R.vis();
      },
      start(el, e, S) {
        if (!S.oppsett.kategorier.length && !(modusFor(S) === "hvisk" && S.oppsett.egen)) return;
        R.holdVaken();
        if (modusFor(S) === "hvisk") {
          startHvisk(S);
          R.gaTil("hgi");
        } else {
          startTegn(S);
          R.gaTil("ord");
        }
      },
      // «Avslutt»: with drawings played it ends in Kåringen, a chain that has got somewhere is
      // shown as far as it came, and otherwise it is back to the start screen.
      async avslutt(el, e, S) {
        const sp = S.spill;
        if (!sp) return R.gaTil("hjem");
        const fortsatt = R.vakt();
        const kare = sp.modus === "tegn" && sp.historikk.length > 0;
        const kjede = sp.modus === "hvisk" && sp.na >= 2 && sp.na < sp.rekke.length;
        const tekst = kare
          ? R.t("Dere går rett til kåringen, og resten av tegningene hoppes over.")
          : kjede
            ? R.t("Dere får se kjeden så langt den kom.")
            : R.t("Dere kan alltid starte et nytt.");
        const ok = await R.bekreft(R.t("Avslutte spillet?"), tekst, R.t("Avslutt"), R.t("Spill videre"));
        if (!ok || !fortsatt() || S.spill !== sp) return;
        if (kare) return ferdigTegn(S);
        if (kjede) {
          // Keep whole pairs (a drawing and the guess of it), so the chain still ends on a guess.
          const n = sp.na - (sp.na % 2);
          sp.rekke = sp.rekke.slice(0, n);
          sp.steg = sp.steg.slice(0, n);
          sp.na = n;
          sp.kuttet = true;
          sp.vist = 1;
          nyttHSteg(S);
          return R.gaTil("galleri");
        }
        kastSpill(S);
        R.slippVaken();
        R.gaTil("hjem");
      },

      // --- Tegn og gjett ---
      "bytt-ord"(el, e, S) {
        const sp = S.spill;
        sp.ord = trekkOrd(S, sp.ord.o);
        sp.sett = false;
        sp.byttet += 1;
        R.vis();
        R.lyd.sveip();
        R.toast(R.t("Nytt ord! Hold fingeren på kortet for å se det."));
      },
      async "tegn-start"(el, e, S) {
        const sp = S.spill;
        if (!sp || !sp.sett || opptatt) return;
        opptatt = true;
        const fortsatt = R.vakt();
        let ferdigTalt = false;
        try {
          ferdigTalt = await R.nedtelling(["3", "2", "1", R.t("TEGN!")], 700);
        } finally {
          opptatt = false;
        }
        if (!ferdigTalt || !fortsatt() || S.spill !== sp) return;
        Object.assign(sp, { fase: "tegn", pause: false, igjen: sp.tid });
        R.gaTil("tegn");
      },
      pause(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "tegn") return;
        fullforStrek();
        const t = R.timer("kunst-tid");
        if (t) {
          t.pause();
          sp.igjen = t.igjen;
        }
        sp.pause = true;
        R.vis();
      },
      "fortsett-tegning"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "tegn") return;
        sp.pause = false;
        R.vis();
        const t = R.timer("kunst-tid");
        if (t) t.start();
        else lagKlokke(S, true);
      },
      // Straight to the answer; who guessed is chosen there (see «gjetter»).
      gjettet(el, e, S) {
        const sp = S.spill;
        if (!sp || !["tegn", "ute"].includes(sp.fase)) return;
        fullforTur(S, true);
      },
      // A chip on the answer screen: this player guessed it. Another tap moves the point, so a
      // wrong name is put right on the spot.
      gjetter(el, e, S) {
        const sp = S.spill;
        const i = Number(el.dataset.v);
        if (!sp || sp.modus !== "tegn" || sp.fase !== "resultat" || !velgerGjetter(sp)) return;
        const tur = sisteTur(sp);
        if (!tur || !tur.ok || !Number.isInteger(i) || i < 0 || i >= sp.antall || i === tur.t || i === tur.g) return;
        if (tur.g >= 0) {
          sp.poeng[tur.g] -= 1;
          delete tur.pluss[tur.g];
        }
        tur.g = i;
        tur.pluss[i] = 1;
        sp.poeng[i] += 1;
        R.lyd.pop();
        R.vis();
        R.si(R.t("+1 til {navn}.", { navn: R.ramsOpp([R.navn(i), R.navn(tur.t)]) }));
      },
      // Takes back the last scoring decision (a mis-tap on «Gjettet!») until the next action.
      "angre-poeng"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.modus !== "tegn" || sp.fase !== "resultat" || !sp.historikk.length) return;
        const tur = sp.historikk.pop();
        utskilt.delete(sp.historikk.length); // its place is written again when the turn ends anew
        for (const [k, v] of Object.entries(tur.pluss || {})) sp.poeng[k] -= v;
        const a = tur.angre || { fase: "ute", igjen: 0 };
        Object.assign(sp, { tegner: tur.t, ord: tur.o, krav: kravFor(tur.krav) ? tur.krav : -1, strek: tur.s, angret: [], fase: a.fase === "tegn" ? "tegn" : "ute", igjen: a.igjen, pause: a.fase === "tegn" });
        R.gaTil("tegn");
        R.toast(tur.ok && !sp.samarbeid ? R.t("Angret – poengene er tatt tilbake") : R.t("Angret"), { topp: true });
      },
      async ingen(el, e, S) {
        const sp = S.spill;
        if (!sp) return;
        if (sp.fase === "tegn") {
          const t = R.timer("kunst-tid");
          const gikk = !!(t && t.kjorer);
          if (gikk) t.pause();
          const fortsatt = R.vakt();
          const ok = await R.bekreft(R.t("Hoppe over dette ordet?"), R.t("Helt greit! Ingen får poeng, og ordet blir vist."), R.t("Hopp over"), R.t("Tegn videre"));
          if (!fortsatt()) return;
          if (!ok) {
            if (gikk && R.timer("kunst-tid") === t) t.start();
            return;
          }
        }
        if (!["tegn", "ute"].includes(sp.fase)) return;
        fullforTur(S, false);
      },
      neste(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.modus !== "tegn" || sp.fase !== "resultat" || venterGjetter(sp)) return;
        if (sp.tur + 1 >= sp.rekke.length) return H.slutt(el, e, S);
        sp.tur += 1;
        nyTur(S);
        R.gaTil("ord");
      },
      slutt(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.modus !== "tegn") return R.gaTil("hjem");
        if (!sp.ferdig && (sp.fase !== "resultat" || venterGjetter(sp))) return;
        ferdigTegn(S);
      },
      // «Spill igjen» on the Tegn og gjett end screen: same setup, same mode.
      igjen(el, e, S) {
        S.oppsett.modus = "tegn";
        H.start(el, e, S);
      },

      // --- Drawing tools ---
      farge(el, e, S) {
        if (!S.spill || !S.spill.verktoy) return;
        S.spill.verktoy.f = R.klamp(Number(el.dataset.v) || 0, 0, FARGER.length - 1);
        oppdaterVerktoy(S);
        R.lagre();
      },
      visk(el, e, S) {
        if (!S.spill || !S.spill.verktoy) return;
        S.spill.verktoy.f = -1;
        oppdaterVerktoy(S);
        R.lagre();
      },
      storrelse(el, e, S) {
        if (!S.spill || !S.spill.verktoy) return;
        S.spill.verktoy.s = Number(el.dataset.v) === 1 ? 1 : 0;
        oppdaterVerktoy(S);
        R.lagre();
      },
      angre(el, e, S) {
        const sp = S.spill;
        if (!sp || !brett || !kanTegne(S)) return;
        fullforStrek();
        if (!sp.strek.length) return;
        sp.angret.push(sp.strek.pop());
        brett.tegnAlt();
        oppdaterVerktoy(S);
        R.lagre();
        R.vibrer(8);
      },
      gjenta(el, e, S) {
        const sp = S.spill;
        if (!sp || !brett || !kanTegne(S) || !sp.angret.length) return;
        sp.strek.push(sp.angret.pop());
        brett.tegnAlt();
        oppdaterVerktoy(S);
        R.lagre();
        R.vibrer(8);
      },
      tom(el, e, S) {
        const sp = S.spill;
        if (!sp || !brett || !kanTegne(S)) return;
        fullforStrek();
        if (!harTegnet(sp.strek)) return;
        sp.strek.push(TOM);
        sp.angret = [];
        brett.tegnAlt();
        oppdaterVerktoy(S);
        R.lagre();
        R.lyd.sveip();
        R.toast(R.t("Tømt! «Angre» henter tegningen tilbake."));
      },
      async "lag-bilde"(el, e, S) {
        if (!S.spill || opptatt) return;
        opptatt = true;
        const fortsatt = R.vakt();
        try {
          const sp = S.spill;
          const bilde = await lagDelbilde(paNett(sp) && sp.modus === "hvisk" ? { spill: kjedeSomSpill(sp, valgtKjede(sp)) } : S);
          if (!fortsatt()) return;
          R.ark(`
            <h2 id="ark-tittel">${esc(S.spill.modus === "hvisk" ? R.t("Kjeden som bilde") : R.t("Utstillingen som bilde"))}</h2>
            <img class="kunst-delbilde" src="${bilde.url}" alt="${esc(S.spill.modus === "hvisk" ? R.t("Hele kjeden med tegninger og gjetninger") : R.t("Alle tegningene fra spillet"))}">
            <div class="${kanDeleFil() ? "knapprad" : "stabel"}">
              ${R.ui.knapp2(R.t("Last ned"), "last-ned", { ikon: "⬇️" })}
              ${kanDeleFil() ? R.ui.knapp(R.t("Del"), "del-bilde", { ikon: "📤" }) : ""}
            </div>
            <p class="hjelp">${esc(R.t("Bildet lages her på mobilen og sendes ingen steder før du deler det selv."))}</p>
            <button class="lenke" data-h="lukk-ark">${esc(R.t("Lukk"))}</button>`);
        } catch (feil) {
          R.toast(R.t("Klarte ikke å lage bildet"));
        } finally {
          opptatt = false;
        }
      },
      "last-ned"() {
        if (!delbilde) return;
        const a = document.createElement("a");
        a.href = delbilde.url;
        a.download = delbilde.navn;
        document.body.appendChild(a);
        a.click();
        a.remove();
        R.toast(R.t("Bildet er lastet ned"));
      },
      async "del-bilde"() {
        if (!kanDeleFil()) return H["last-ned"]();
        const fortsatt = R.vakt();
        try {
          await navigator.share({ files: [delbilde.fil], title: R.app.navn, text: R.t("Se hva tegningene våre ble til! 🎨") });
        } catch (feil) {
          if (fortsatt() && (!feil || feil.name !== "AbortError")) H["last-ned"]();
        }
      },
      "spill-av"(el) {
        const v = visninger.get(el.dataset.v);
        if (v) v.spillAv();
      },

      // --- Hviskeleken ---
      hjeg(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.na >= sp.rekke.length) return;
        if (sp.na === 0 && sp.ord.egen && !sp.ord.o) return R.gaTil("hskriv");
        R.gaTil(hTegner(sp.na) ? "htegn" : "hgjett");
      },
      // No idea for a sentence: a word card after all (this chain only; the setting stays).
      hord(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.na !== 0 || !sp.ord.egen || sp.ord.o) return;
        sp.ord = trekkOrd(S);
        sp.utkast = "";
        R.lyd.sveip();
        R.gaTil("htegn");
      },
      hbytt(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.na !== 0 || sp.strek.length) return;
        sp.ord = trekkOrd(S, sp.ord.o);
        R.vis();
        R.lyd.sveip();
      },
      async hferdig(el, e, S) {
        const sp = S.spill;
        if (!sp || !hTegner(sp.na)) return;
        fullforStrek();
        const fortsatt = R.vakt();
        if (!harTegnet(sp.strek) && !(await R.bekreft(R.t("Sende et tomt ark?"), R.t("Den neste må gjette hva ingenting er …"), R.t("Send tomt"), R.t("Tegn litt")))) return;
        if (!fortsatt() || S.spill !== sp) return;
        stoppKlokke(S);
        sp.steg[sp.na] = { i: sp.rekke[sp.na], s: sp.strek };
        lagreTegning(sp, sp.na, sp.strek);
        sp.na += 1;
        nyttHSteg(S);
        R.lyd.sveip();
        R.gaTil(sp.na >= sp.rekke.length ? "hklar" : "hgi");
      },
      "vis-kjede"(el, e, S) {
        S.spill.vist = 1;
        R.gaTil("galleri");
      },
      // Reveals the next link. Only the new link is added to the page: the drawings already shown
      // keep their canvases (a full redraw per tap used hundreds of canvases in a long chain).
      "vis-neste"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.vist > sp.rekke.length) return;
        sp.vist += 1;
        const k = sp.vist - 2;
        if (hTegner(k)) R.lyd.sveip();
        else R.lyd.pop();
        const liste = R.$("#skjerm .kunst-kjede");
        const dokk = R.$("#skjerm .dokk");
        if (!liste || !dokk) {
          if (hTegner(k)) spillAvNeste = "h" + k;
          return R.vis();
        }
        R.$$(".kunst-ledd.ny", liste).forEach((li) => li.classList.remove("ny"));
        liste.insertAdjacentHTML("beforeend", leddHtml(sp, k, true));
        const ny = liste.lastElementChild;
        const ark = R.$(".kunst-ark[data-ark]", ny);
        if (ark) {
          const v = new Visning(ark, strekFor(S, ark.dataset.ark), true);
          visninger.set(ark.dataset.ark, v);
          aktive.push(v);
        }
        dokk.outerHTML = galleriDokk(sp);
        const knapp = R.$("#skjerm .dokk .knapp");
        if (knapp) knapp.focus({ preventScroll: true });
        R.lagre();
        sisteAvsloring = performance.now();
        ny.scrollIntoView({ behavior: R.rolig() ? "auto" : "smooth", block: "center" });
      },
      // The button that replaced «Vis neste» must not be hit by the same double tap.
      // The chain is over here: statistics once (a chain has no ranking for the evening's scoreboard).
      hkaring(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.modus !== "hvisk" || sp.na < sp.rekke.length) return;
        if (performance.now() - sisteAvsloring < 700) return;
        if (!sp.ferdig) {
          sp.ferdig = true;
          const fasit = kjedeFasit(sp);
          R.statistikk("ferdig", { modus: "hvisk", steg: sp.rekke.length, traff: fasit.traff, hele: fasit.hele, kuttet: !!sp.kuttet });
        }
        R.gaTil("hkaring");
      },
      "se-igjen"(el, e, S) {
        S.spill.vist = 1;
        if (S.skjerm !== "galleri") return R.gaTil("galleri");
        R.vis();
        window.scrollTo({ top: 0, behavior: R.rolig() ? "auto" : "smooth" });
      },
      // «Spill igjen» after a chain: the same setup, and the next player starts.
      hny(el, e, S) {
        if (!hviskLov(S.antall)) return R.gaTil("oppsett");
        startHvisk(S);
        R.holdVaken();
        R.gaTil("hgi");
      },
    }),
  });
})();
