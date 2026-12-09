/* Slangen — Snake.
   A classic snake on a canvas: steer with swipes, the big arrow cross under the thumb or the
   keyboard. Three speeds, walls on or off (off: out one side, in the other). The game ticks at a
   fixed pace; between ticks the head and the tail glide, so the snake moves smoothly at any frame
   rate. Up to three turns are queued, so quick double turns are never lost. The game pauses when
   the tab is hidden and is saved on every bite and every pause.
   «Dagens bane» (today's level): stones on the board and a fruit sequence made from the date alone
   (Bane below), the same for everyone today. The first run of the day is the day's result (front
   page, streak, share); runs after it are practice and count for nothing. The ordinary game and
   today's level wait side by side (S.spill is the one on screen, S.parkert the other). */
(function () {
  "use strict";

  // ---------- «Dagens bane»: the day's level from the date alone ----------
  // Pure functions of the date text ("2026-12-08") and nothing else – no Math.random, no kit – so a
  // day is the same level on every phone, in every edition, for ever. test/arkade-dagens.test.mjs
  // locks the first days by a hash: never change what a past day was (a new idea needs a new seed
  // text from a given date on). test files load this script without the kit and get window.Slangen.
  const Bane = (() => {
    const B = 15;
    const H = 17;
    const MIDT = 8; // the start row: the snake lies at x 4–6, head at 6, going right
    const N4 = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    function fnv(tekst) {
      let h = 0x811c9dc5;
      for (let i = 0; i < tekst.length; i++) {
        h ^= tekst.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      return h >>> 0;
    }
    function rng(fro) {
      let a = fro >>> 0;
      return function () {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    const heltall = (tilf, n) => Math.min(n - 1, Math.floor(tilf() * n));
    // Stones never lie on the outer ring, so there is always a way round the edge.
    const inne = (x, y) => x >= 1 && x <= B - 2 && y >= 1 && y <= H - 2;
    // The start row and three steps every way the first press may send the snake stay open (mirrored).
    const apentStart = (x, y) => y === MIDT || (y >= MIDT - 3 && y <= MIDT + 3 && ((x >= 4 && x <= 6) || (x >= 8 && x <= 10)));
    // A cell and its copies: 0 = mirrored both ways, 1 = mirrored left–right, 2 = turned half round.
    function kopier(x, y, sym) {
      const mx = B - 1 - x;
      const my = H - 1 - y;
      if (sym === 0)
        return [
          [x, y],
          [mx, y],
          [x, my],
          [mx, my],
        ];
      return sym === 1
        ? [
            [x, y],
            [mx, y],
          ]
        : [
            [x, y],
            [mx, my],
          ];
    }
    // Every stone group (side by side) is a straight line, and two groups never touch, not even
    // corner to corner. Then the open cells hang together and none of them is a dead end.
    function rette(sett) {
      const gruppe = new Map();
      let n = 0;
      for (const k of sett) {
        if (gruppe.has(k)) continue;
        const ko = [k];
        gruppe.set(k, n);
        for (let i = 0; i < ko.length; i++) {
          const x = ko[i] % B;
          const y = Math.floor(ko[i] / B);
          for (const [dx, dy] of N4) {
            const kk = (y + dy) * B + x + dx;
            if (sett.has(kk) && !gruppe.has(kk)) {
              gruppe.set(kk, n);
              ko.push(kk);
            }
          }
        }
        if (new Set(ko.map((c) => c % B)).size > 1 && new Set(ko.map((c) => Math.floor(c / B))).size > 1) return false;
        n++;
      }
      for (const k of sett) {
        const x = k % B;
        const y = Math.floor(k / B);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const kk = (y + dy) * B + x + dx;
            if (sett.has(kk) && gruppe.get(kk) !== gruppe.get(k)) return false;
          }
      }
      return true;
    }
    // The open cells: one connected area, and every cell has at least two open neighbours.
    function apen(sett) {
      let start = -1;
      let antall = 0;
      for (let k = 0; k < B * H; k++)
        if (!sett.has(k)) {
          antall++;
          if (start < 0) start = k;
        }
      const sett2 = new Set([start]);
      const ko = [start];
      for (let i = 0; i < ko.length; i++) {
        const x = ko[i] % B;
        const y = Math.floor(ko[i] / B);
        let nb = 0;
        for (const [dx, dy] of N4) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= B || yy >= H || sett.has(yy * B + xx)) continue;
          nb++;
          if (!sett2.has(yy * B + xx)) {
            sett2.add(yy * B + xx);
            ko.push(yy * B + xx);
          }
        }
        if (nb < 2) return false;
      }
      return ko.length === antall;
    }
    // The day's stones: [[x, y] …] in reading order. Short straight walls (2–4 stones), placed with
    // a symmetry the date picks; a wall that breaks a rule above is simply not placed.
    function hinder(dato) {
      const tilf = rng(fnv(`slangen:dag:${dato}`));
      const sym = heltall(tilf, 3);
      const mal = sym === 0 ? 2 + heltall(tilf, 3) : 3 + heltall(tilf, 4);
      const sett = new Set();
      let lagt = 0;
      for (let forsok = 0; forsok < 150 && lagt < mal; forsok++) {
        const lengde = 2 + heltall(tilf, 3);
        const loddrett = tilf() < 0.5;
        const x0 = 1 + heltall(tilf, B - 2);
        const y0 = 1 + heltall(tilf, H - 2);
        const nye = [];
        let ok = true;
        for (let i = 0; i < lengde && ok; i++)
          for (const [x, y] of kopier(loddrett ? x0 : x0 + i, loddrett ? y0 + i : y0, sym)) {
            if (!inne(x, y) || apentStart(x, y)) {
              ok = false;
              break;
            }
            nye.push(y * B + x);
          }
        if (!ok) continue;
        const prove = new Set([...sett, ...nye]);
        if (prove.size === sett.size || !rette(prove) || !apen(prove)) continue;
        for (const k of nye) sett.add(k);
        lagt++;
      }
      return [...sett].sort((a, b) => a - b).map((k) => [k % B, Math.floor(k / B)]);
    }
    // Fruit nr n of the day (0, 1, 2 …): the same spot for everyone – unless the snake lies there,
    // then the next spot of the same fixed sequence. fri(x, y): no snake and no stone there.
    // forste: the first fruit is above the «Klar?» card (rows 0–6). → { x, y, t } or null (full).
    function mat(dato, nr, fri, forste) {
      const tilf = rng(fnv(`slangen:mat:${dato}:${nr}`));
      const t = heltall(tilf, 4);
      const hoyde = forste ? 7 : H;
      for (let i = 0; i < 64; i++) {
        const x = heltall(tilf, B);
        const y = heltall(tilf, hoyde);
        if (fri(x, y)) return { x, y, t };
      }
      const start = heltall(tilf, B * H);
      for (let i = 0; i < B * H; i++) {
        const k = (start + i) % (B * H);
        if (fri(k % B, Math.floor(k / B))) return { x: k % B, y: Math.floor(k / B), t };
      }
      return null;
    }
    return { B, H, MIDT, fnv, rng, hinder, mat, rette, apen, apentStart };
  })();

  const R = window.Rusj;
  window.Slangen = { Bane };
  if (!R) return;
  const esc = R.esc;

  const B = 15; // columns
  const H_ = 17; // rows
  // Tables without a prototype, so a saved or typed value like "__proto__" is simply not an option.
  const tabell = (o) => Object.assign(Object.create(null), o);
  const FARTER = tabell({
    // Every text goes through R.t (rusj/SPRAK.md): the key is the Norwegian text.
    rolig: { navn: R.t("Rolig"), ms: 165, ikon: "🐢", tekst: R.t("God tid") },
    normal: { navn: R.t("Normal"), ms: 120, ikon: "🐍", tekst: R.t("Klassisk") },
    rask: { navn: R.t("Rask"), ms: 82, ikon: "⚡", tekst: R.t("Kjappe fingrer") },
  });
  const FART_ID = ["rolig", "normal", "rask"];
  const RETNING = tabell({ opp: [0, -1], ned: [0, 1], venstre: [-1, 0], hoyre: [1, 0] });
  const MOTSATT = tabell({ opp: "ned", ned: "opp", venstre: "hoyre", hoyre: "venstre" });
  // Warm colours only: they stand out on the purple field (a purple plum did not).
  const FRUKT = [
    { farge: "#ff5a4e", blad: "#3de3b0" },
    { farge: "#ff8a3d", blad: "#3de3b0" },
    { farge: "#ffd23f", blad: "#3de3b0" },
    { farge: "#ff4f8b", blad: "#9be15d" },
  ];
  const SVEIP = 22;

  let H; // actions
  let motor = null; // the running loop of the play screen

  // ---------- The game ----------

  const nokkel = (sp) => `${sp.fart}-${sp.vegger ? "vegg" : "fri"}`;
  // The record to beat on the board: the setup's own record, or the best day's result on today's
  // level (the daily keeps its own best, apart from the ordinary records); in practice, today's result.
  const beste = (S, sp) => (sp.dagens ? (sp.ovelse ? (S.daglig.dager[sp.dagens] || {}).poeng || 0 : S.daglig.rekord || 0) : S.rekorder[nokkel(sp)] || 0);

  // ---------- Today's level and the ordinary game side by side ----------

  const DAG_FART = "normal"; // today's level: the classic speed, with walls
  const erDag = (sp) => !!(sp && sp.dagens);
  const iGang = (sp) => !!(sp && !sp.ferdig);
  // The two slots: { fri: the ordinary game, dag: today's level (a try or practice) }.
  function deler(S) {
    let fri = null;
    let dag = null;
    for (const sp of [S.spill, S.parkert])
      if (sp) {
        if (erDag(sp)) dag = dag || sp;
        else fri = fri || sp;
      }
    return { fri, dag };
  }
  // Puts the ordinary game (dag false) or today's (dag true) on screen; the other one waits.
  function bytt(S, dag) {
    const d = deler(S);
    S.spill = dag ? d.dag : d.fri;
    S.parkert = dag ? d.fri : d.dag;
  }
  const dagensSpill = (S) => {
    const sp = deler(S).dag;
    return sp && sp.dagens === R.dag().tekst ? sp : null;
  };
  // Days in a row with the day's run done; it lives until a whole day is skipped.
  const dagRekke = (S) => (S.daglig.sistNr >= R.dag().nr - 1 ? S.daglig.rekke || 0 : 0);
  const tomLogg = () => ({ dager: {}, rekke: 0, beste: 0, sistNr: 0, rekord: 0 });
  // The stones of a day, once per day: { liste: [[x, y] …], sett: Set of y * B + x }.
  const baner = new Map();
  function bane(dato) {
    if (!baner.has(dato)) {
      const liste = Bane.hinder(dato);
      baner.set(dato, { liste, sett: new Set(liste.map(([x, y]) => y * B + x)) });
    }
    return baner.get(dato);
  }

  function lagSlange(fart, vegger) {
    const y = (H_ / 2) | 0;
    return {
      fart,
      vegger,
      kropp: [
        [6, y],
        [5, y],
        [4, y],
      ],
      retning: "hoyre",
      ko: [],
      mat: null,
      poeng: 0,
      fro: 0,
      status: "klar", // klar → spiller ⇄ pause → over
      tid: 0,
      ferdig: false,
      resultat: null,
    };
  }

  function nyttSpill(S) {
    bytt(S, false);
    const sp = lagSlange(FARTER[S.oppsett.fart] ? S.oppsett.fart : "normal", !!S.oppsett.vegger);
    sp.fro = R.nyttFro();
    nyMat(sp, true);
    S.spill = sp;
    omstartKlar = false;
    R.statistikk("start", { fart: sp.fart, vegger: sp.vegger });
  }

  // Today's level: the day's run when today has no result yet, else a practice run.
  function nyDag(S) {
    const d = R.dag();
    bytt(S, true);
    const sp = lagSlange(DAG_FART, true);
    sp.dagens = d.tekst;
    sp.dagNr = d.nr;
    sp.ovelse = !!S.daglig.dager[d.tekst];
    sp.matNr = 0;
    nyMat(sp, true);
    S.spill = sp;
    omstartKlar = false;
    R.statistikk("start", { fart: sp.fart, vegger: true, dagens: true, ovelse: sp.ovelse });
  }

  function nyMat(sp, forste) {
    if (sp.dagens) {
      const stein = bane(sp.dagens).sett;
      const slange = new Set(sp.kropp.map(([x, y]) => y * B + x));
      sp.mat = Bane.mat(sp.dagens, sp.matNr || 0, (x, y) => !slange.has(y * B + x) && !stein.has(y * B + x), forste);
      sp.matNr = (sp.matNr || 0) + 1;
      return !!sp.mat;
    }
    const opptatt = new Set(sp.kropp.map(([x, y]) => x + "," + y));
    const ledige = [];
    for (let y = 0; y < (forste ? 7 : H_); y++) for (let x = 0; x < B; x++) if (!opptatt.has(x + "," + y)) ledige.push([x, y]);
    if (!ledige.length) {
      sp.mat = null;
      return false;
    }
    const tilf = R.rng(sp.fro);
    const [x, y] = ledige[Math.floor(tilf() * ledige.length)];
    sp.mat = { x, y, t: Math.floor(tilf() * FRUKT.length) };
    sp.fro = Math.floor(tilf() * 4294967296) >>> 0;
    return true;
  }

  // A turn goes into the queue unless it is the same way or straight back.
  function svingInn(sp, r) {
    const siste = sp.ko.length ? sp.ko[sp.ko.length - 1] : sp.retning;
    if (r === siste || r === MOTSATT[siste] || sp.ko.length >= 3) return false;
    sp.ko.push(r);
    return true;
  }

  // One step. Returns "spiste", "krasj" or "".
  function steg(sp) {
    if (sp.ko.length) sp.retning = sp.ko.shift();
    const [dx, dy] = RETNING[sp.retning];
    let [x, y] = sp.kropp[0];
    x += dx;
    y += dy;
    if (!sp.vegger) {
      x = (x + B) % B;
      y = (y + H_) % H_;
    } else if (x < 0 || x >= B || y < 0 || y >= H_) {
      sp.krasj = [x, y];
      return "krasj";
    }
    if (sp.dagens && bane(sp.dagens).sett.has(y * B + x)) {
      sp.krasj = [x, y];
      return "krasj";
    }
    const spiser = sp.mat && sp.mat.x === x && sp.mat.y === y;
    // The tail moves away this step, so its cell is free – unless the snake grows.
    const kropp = spiser ? sp.kropp : sp.kropp.slice(0, -1);
    if (kropp.some(([kx, ky]) => kx === x && ky === y)) {
      sp.krasj = [x, y];
      return "krasj";
    }
    sp.kropp.unshift([x, y]);
    if (spiser) {
      sp.poeng += 1;
      return "spiste";
    }
    sp.forrigeHale = sp.kropp.pop();
    return "";
  }

  // ---------- Drawing ----------

  // The step from cell a to its neighbour b – through the wall it is one step the other way.
  function steg1(a, b) {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    if (dx > 1) dx = -1;
    else if (dx < -1) dx = 1;
    if (dy > 1) dy = -1;
    else if (dy < -1) dy = 1;
    return [dx, dy];
  }

  // A stone of today's level: a rounded block with a light top edge and an ink outline.
  function tegnStein(g, x, y, c) {
    const p = Math.max(1, c * 0.06);
    const r = c * 0.22;
    const rute = (x0, y0, b, h) => {
      g.beginPath();
      if (g.roundRect) g.roundRect(x0, y0, b, h, r);
      else g.rect(x0, y0, b, h);
    };
    g.fillStyle = "#170e2b";
    rute(x * c + p * 0.5, y * c + p * 0.5, c - p, c - p);
    g.fill();
    g.fillStyle = "#6a5a96";
    rute(x * c + p * 1.5, y * c + p * 1.5, c - p * 3, c - p * 3);
    g.fill();
    g.fillStyle = "#8d7dbb";
    rute(x * c + p * 1.5, y * c + p * 1.5, c - p * 3, (c - p * 3) * 0.45);
    g.fill();
    g.fillStyle = "rgba(255,241,221,0.35)";
    g.beginPath();
    g.arc(x * c + c * 0.32, y * c + c * 0.3, c * 0.08, 0, Math.PI * 2);
    g.fill();
  }

  class Motor {
    constructor(S, rot) {
      this.S = S;
      this.flate = R.$(".sl-flate", rot);
      this.lerret = R.$(".sl-lerret", rot);
      this.ctx = this.lerret.getContext("2d");
      this.c = 20;
      this.akk = 0;
      this.sist = performance.now();
      this.fra = null; // where the head and tail glide from this step
      this.partikler = [];
      this.tekster = [];
      this.matInn = performance.now();
      this.dod = null;
      this.tunge = 0;
      this.levende = true;
      this.bakgrunn = null;
      this.tilpass();
      this.ramme = this.ramme.bind(this);
      this.id = requestAnimationFrame(this.ramme);
      this.obs = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.tilpass()) : null;
      if (this.obs) this.obs.observe(this.flate);
    }
    stopp() {
      this.levende = false;
      cancelAnimationFrame(this.id);
      if (this.obs) this.obs.disconnect();
    }
    // Start the loop again after a pause (it sleeps when nothing moves).
    vekk() {
      if (!this.levende || this.id) return;
      this.sist = performance.now();
      this.id = requestAnimationFrame(this.ramme);
    }
    tilpass() {
      const w = this.flate.clientWidth;
      const h = this.flate.clientHeight;
      if (!w || !h) return;
      const c = Math.max(8, Math.floor(Math.min((w - 8) / B, (h - 8) / H_)));
      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      this.c = c;
      this.flate.style.setProperty("--celle", c + "px"); // the «Ready?» strip on today's level is one row high
      this.lerret.style.width = c * B + "px";
      this.lerret.style.height = c * H_ + "px";
      this.lerret.width = Math.round(c * B * dpr);
      this.lerret.height = Math.round(c * H_ * dpr);
      this.dpr = dpr;
      this.bakgrunn = null;
      this.tegn(this.sistT == null ? 1 : this.sistT);
    }
    // The checkered field, drawn once per size.
    lagBakgrunn() {
      const k = document.createElement("canvas");
      k.width = this.lerret.width;
      k.height = this.lerret.height;
      const g = k.getContext("2d");
      g.scale(this.dpr, this.dpr);
      const c = this.c;
      for (let y = 0; y < H_; y++)
        for (let x = 0; x < B; x++) {
          g.fillStyle = (x + y) % 2 ? "#21143d" : "#261848";
          g.fillRect(x * c, y * c, c, c);
        }
      const sp = this.S.spill;
      if (sp && sp.dagens) for (const [x, y] of bane(sp.dagens).liste) tegnStein(g, x, y, c);
      this.bakgrunn = k;
      this.bakgrunnFor = sp && sp.dagens;
    }
    ramme(na) {
      if (!this.levende) return;
      this.id = 0;
      const S = this.S;
      const sp = S.spill;
      const dt = Math.min(250, na - this.sist);
      this.sist = na;
      // A sheet over the board (the rules, a question) pauses the game.
      if (sp && sp.status === "spiller" && R.arkApent()) pause(S, true);
      if (sp && sp.status === "spiller" && !this.dod) {
        const ms = FARTER[sp.fart].ms;
        sp.tid += dt;
        this.akk += dt;
        while (this.akk >= ms && sp.status === "spiller") {
          this.akk -= ms;
          const hale = sp.kropp[sp.kropp.length - 1].slice();
          const hode = sp.kropp[0].slice();
          sp.forrigeHale = null;
          const svar = steg(sp);
          this.fra = { hode, hale: sp.forrigeHale ? hale : null };
          if (svar === "krasj") {
            this.akk = 0;
            this.fra = null;
            krasj(S, this);
            break;
          }
          if (svar === "spiste") spiste(S, this);
        }
      }
      this.tegn(sp && sp.status === "spiller" && !this.dod ? this.akk / FARTER[sp.fart].ms : 1, na);
      // The screen stays awake only while the snake moves.
      const vaken = !!(sp && sp.status === "spiller");
      if (vaken !== this.vaken) {
        this.vaken = vaken;
        if (vaken) R.holdVaken();
        else R.slippVaken();
      }
      // Sleep when nothing moves (pause, the end): no drawing 60 times a second for nothing.
      const liv = sp && (sp.status === "spiller" || sp.status === "klar" || (this.dod && na - this.dod.tid < 1500) || this.partikler.length || this.tekster.length);
      if (liv) this.id = requestAnimationFrame(this.ramme);
    }
    // Centre of a cell in pixels
    px(x, y) {
      return [(x + 0.5) * this.c, (y + 0.5) * this.c];
    }
    tegn(t, na) {
      this.sistT = t;
      const S = this.S;
      const sp = S.spill;
      const ctx = this.ctx;
      const c = this.c;
      na = na || performance.now();
      if (!sp) return;
      if (!this.bakgrunn || this.bakgrunnFor !== sp.dagens) this.lagBakgrunn();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.lerret.width, this.lerret.height);
      ctx.drawImage(this.bakgrunn, 0, 0);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, B * c, H_ * c);
      ctx.clip();
      this.tegnMat(na);
      this.tegnSlange(t, na);
      this.tegnPartikler(na);
      ctx.restore();
    }
    tegnMat(na) {
      const sp = this.S.spill;
      if (!sp.mat) return;
      const ctx = this.ctx;
      const c = this.c;
      const f = FRUKT[sp.mat.t] || FRUKT[0];
      const [x, y] = this.px(sp.mat.x, sp.mat.y);
      // Pops in with a little overshoot, then bobs.
      const inn = Math.min(1, (na - this.matInn) / 320);
      const pop = R.rolig() ? 1 : inn < 1 ? 1 - Math.pow(1 - inn, 3) * Math.cos(inn * 9) : 1;
      const bob = R.rolig() ? 0 : Math.sin(na / 260) * 0.05;
      const r = c * 0.42 * Math.max(0.05, pop) * (1 + bob);
      ctx.save();
      ctx.translate(x, y + (R.rolig() ? 0 : Math.sin(na / 380) * c * 0.04));
      ctx.fillStyle = "rgba(6,2,14,0.35)";
      ctx.beginPath();
      ctx.ellipse(0, c * 0.36, r * 0.8, r * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, c * 0.08);
      ctx.strokeStyle = "#170e2b";
      ctx.fillStyle = f.farge;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.beginPath();
      ctx.arc(-r * 0.35, -r * 0.35, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = f.blad;
      ctx.beginPath();
      ctx.ellipse(r * 0.35, -r * 1.05, r * 0.42, r * 0.2, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // The body as one continuous line through the cell centres, in "unwrapped" coordinates (it
    // may run past the edge when there are no walls); the head and the tail glide between cells.
    punkter(t) {
      const k = this.S.spill.kropp;
      const pts = [];
      let cur;
      if (this.fra && t < 1 && k.length > 1) {
        const prev = this.fra.hode; // the cell the head is coming from (k[1])
        const r = steg1(prev, k[0]);
        pts.push([prev[0] + r[0] * t, prev[1] + r[1] * t]);
        cur = [prev[0], prev[1]];
        pts.push(cur);
        for (let i = 2; i < k.length; i++) {
          const d = steg1(k[i - 1], k[i]);
          cur = [cur[0] + d[0], cur[1] + d[1]];
          pts.push(cur);
        }
        if (this.fra.hale) {
          const d = steg1(k[k.length - 1], this.fra.hale);
          pts.push([cur[0] + d[0] * (1 - t), cur[1] + d[1] * (1 - t)]);
        }
      } else {
        cur = [k[0][0], k[0][1]];
        pts.push(cur);
        for (let i = 1; i < k.length; i++) {
          const d = steg1(k[i - 1], k[i]);
          cur = [cur[0] + d[0], cur[1] + d[1]];
          pts.push(cur);
        }
      }
      return pts;
    }
    tegnSlange(t, na) {
      const ctx = this.ctx;
      const c = this.c;
      const sp = this.S.spill;
      const pts = this.punkter(t);
      // Without walls the line may run past an edge: draw it again shifted by a whole board, so
      // the part that went out on one side comes in on the other (the canvas clips the rest).
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const forskyv = [];
      for (const ox of [0, Math.min(...xs) < 0.5 ? B : 0, Math.max(...xs) > B - 1.5 ? -B : 0])
        for (const oy of [0, Math.min(...ys) < 0.5 ? H_ : 0, Math.max(...ys) > H_ - 1.5 ? -H_ : 0]) if (!forskyv.some(([a, b]) => a === ox && b === oy)) forskyv.push([ox, oy]);
      const dod = this.dod;
      const blink = dod && Math.floor((na - dod.tid) / 110) % 2 === 0;
      const kropp = blink ? "#ff5a4e" : "#6fe07a";
      const lys = blink ? "#ffb0a8" : "#b5f5ba";
      const strek = (farge, bredde) => {
        ctx.strokeStyle = farge;
        ctx.lineWidth = bredde;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const [ox, oy] of forskyv) {
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i ? ctx.lineTo((x + ox + 0.5) * c, (y + oy + 0.5) * c) : ctx.moveTo((x + ox + 0.5) * c, (y + oy + 0.5) * c)));
          if (pts.length === 1) ctx.lineTo((pts[0][0] + ox + 0.5) * c + 0.01, (pts[0][1] + oy + 0.5) * c);
          ctx.stroke();
        }
      };
      ctx.save();
      if (dod && !R.rolig()) {
        const s = Math.max(0, 1 - (na - dod.tid) / 500) * c * 0.15;
        ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      }
      strek("#170e2b", c * 0.78 + Math.max(3, c * 0.16));
      strek(kropp, c * 0.78);
      strek(lys, c * 0.22);
      for (const [ox, oy] of forskyv) this.tegnHode(pts[0][0] + ox, pts[0][1] + oy, kropp, na);
      ctx.restore();
    }
    // The head: eyes that look where it goes, and now and then a tongue.
    tegnHode(hx, hy, kropp, na) {
      const ctx = this.ctx;
      const c = this.c;
      const sp = this.S.spill;
      const dod = this.dod;
      const x = (hx + 0.5) * c;
      const y = (hy + 0.5) * c;
      const [rx, ry] = RETNING[sp.retning];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(ry, rx));
      if (!dod && !R.rolig() && na % 2600 < 220 && sp.status === "spiller") {
        ctx.strokeStyle = "#ff4f8b";
        ctx.lineWidth = Math.max(1.5, c * 0.07);
        ctx.beginPath();
        ctx.moveTo(c * 0.35, 0);
        ctx.lineTo(c * 0.62, 0);
        ctx.lineTo(c * 0.72, -c * 0.08);
        ctx.moveTo(c * 0.62, 0);
        ctx.lineTo(c * 0.72, c * 0.08);
        ctx.stroke();
      }
      ctx.fillStyle = kropp;
      ctx.strokeStyle = "#170e2b";
      ctx.lineWidth = Math.max(3, c * 0.16) / 2;
      ctx.beginPath();
      ctx.ellipse(c * 0.05, 0, c * 0.47, c * 0.43, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.fillStyle = "#fff1dd";
        ctx.beginPath();
        ctx.arc(c * 0.12, s * c * 0.2, c * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#170e2b";
        ctx.beginPath();
        if (dod) {
          ctx.lineWidth = Math.max(1.5, c * 0.06);
          ctx.moveTo(c * 0.05, s * c * 0.2 - c * 0.07);
          ctx.lineTo(c * 0.19, s * c * 0.2 + c * 0.07);
          ctx.moveTo(c * 0.19, s * c * 0.2 - c * 0.07);
          ctx.lineTo(c * 0.05, s * c * 0.2 + c * 0.07);
          ctx.stroke();
        } else {
          ctx.arc(c * 0.17, s * c * 0.2, c * 0.075, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    tegnPartikler(na) {
      const ctx = this.ctx;
      this.partikler = this.partikler.filter((p) => na - p.start < p.liv);
      for (const p of this.partikler) {
        const a = (na - p.start) / p.liv;
        ctx.globalAlpha = 1 - a;
        ctx.fillStyle = p.farge;
        ctx.beginPath();
        ctx.arc(p.x + p.vx * a * 40, p.y + p.vy * a * 40, p.r * (1 - a * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      this.tekster = this.tekster.filter((p) => na - p.start < 900);
      for (const p of this.tekster) {
        const a = (na - p.start) / 900;
        ctx.globalAlpha = a < 0.75 ? 1 : (1 - a) / 0.25;
        ctx.font = `900 ${Math.round(this.c * 0.95)}px ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(2.5, this.c * 0.15);
        ctx.strokeStyle = "#170e2b";
        ctx.strokeText(p.tekst, p.x, p.y - a * this.c * 1.4);
        ctx.fillStyle = "#6fe07a";
        ctx.fillText(p.tekst, p.x, p.y - a * this.c * 1.4);
      }
      ctx.globalAlpha = 1;
    }
    sprut(x, y, farge) {
      if (R.rolig()) return;
      const [px, py] = this.px(x, y);
      const na = performance.now();
      for (let i = 0; i < 12; i++) {
        const v = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
        const f = 0.4 + Math.random() * 0.7;
        this.partikler.push({ x: px, y: py, vx: Math.cos(v) * f, vy: Math.sin(v) * f, r: this.c * (0.08 + Math.random() * 0.07), farge: i % 3 ? farge : "#fff1dd", start: na, liv: 450 + Math.random() * 200 });
      }
      this.tekster.push({ x: px, y: py - this.c * 0.3, tekst: "+1", start: na });
    }
  }

  function spiste(S, m) {
    const sp = S.spill;
    const f = FRUKT[sp.mat.t] || FRUKT[0];
    m.sprut(sp.mat.x, sp.mat.y, f.farge);
    R.lyd.tone(520 + Math.min(sp.poeng, 30) * 14, 0, 0.09, "sine", 0.2, 980 + Math.min(sp.poeng, 30) * 20);
    R.vibrer(12);
    if (!nyMat(sp)) return fylt(S);
    m.matInn = performance.now();
    oppdaterHud(S);
    R.lagre();
  }

  // The whole board is snake: that is a win.
  function fylt(S) {
    const sp = S.spill;
    sp.status = "over";
    sp.fylt = true;
    avslutt(S);
  }

  // After a crash the board stays, and a small card comes up on it. From then on the next swipe
  // or arrow starts a new run at once (for an arcade game the way back in is the game).
  let omstartKlar = false;

  function krasj(S, m) {
    const sp = S.spill;
    sp.status = "over";
    m.dod = { tid: performance.now() };
    R.lyd.feil();
    R.lyd.stoy(0, 0.3, 0.3, 500, "lowpass");
    R.vibrer([90, 50, 160]);
    const ramme = R.$(".sl-ramme");
    if (ramme && !R.rolig()) ramme.classList.add("risting");
    // Saved as finished at once: «tilbake» or a reload during the crash never leaves a dead snake.
    ferdigstill(S);
    R.lagre();
    const fortsatt = R.vakt();
    const r = sp.resultat;
    // The day's run on today's level always ends on the day's result; a new record gets the whole
    // result screen too, with the fanfare.
    if (tellerIDag(sp)) {
      nyttDagsresultat = true;
      R.si(R.t("Krasj! Dagens bane: {poeng}.", { poeng: R.flertall(r.poeng, "poeng", "poeng") }));
      setTimeout(() => fortsatt() && R.gaTil("dagens"), R.rolig() ? 700 : 1100);
      return;
    }
    if (r.nyRekord) {
      R.si(R.t("Krasj! {poeng} – ny rekord.", { poeng: R.flertall(r.poeng, "poeng", "poeng") }));
      setTimeout(() => fortsatt() && R.gaTil("slutt"), R.rolig() ? 700 : 1100);
      return;
    }
    // Otherwise: a short breath (so the swipe that caused the crash never starts a new run by
    // itself), then the card.
    omstartKlar = false;
    setTimeout(
      () => {
        if (!fortsatt() || S.spill !== sp) return;
        omstartKlar = true;
        visStatus(S);
        R.si(R.t("Krasj! {poeng}. Sveip eller trykk på en pil for å prøve igjen.", { poeng: R.flertall(r.poeng, "poeng", "poeng") }));
      },
      R.rolig() ? 400 : 600,
    );
  }

  // Past midnight, practice on yesterday's level must never open the new day's one counted go (by a
  // swipe or a button meant for practice): home instead, where the new level waits behind its button.
  const gammelDag = (sp) => !!(sp && sp.dagens && sp.dagens !== R.dag().tekst);

  // One swipe or arrow after a crash: a fresh snake with the same setup (on today's level: another
  // practice run), already on its way.
  function nyRunde(S, r) {
    const gml = S.spill;
    if (gammelDag(gml)) return R.gaTil("hjem");
    if (gml && gml.dagens) nyDag(S);
    else {
      if (gml) S.oppsett = { fart: gml.fart, vegger: gml.vegger };
      nyttSpill(S);
    }
    if (motor) {
      motor.dod = null;
      motor.partikler = [];
      motor.tekster = [];
      motor.fra = null;
      motor.akk = 0;
      motor.matInn = performance.now();
      motor.vekk();
    }
    const ramme = R.$(".sl-ramme");
    if (ramme) ramme.classList.remove("risting");
    oppdaterHud(S);
    visStatus(S);
    styr(S, r);
  }

  // The run that counts as today's result (not practice, not another day).
  const tellerIDag = (sp) => !!(sp && sp.dagens && sp.resultat && sp.resultat.teller);
  let nyttDagsresultat = false; // the day's result was just made: celebrate when it shows

  // The result and the record (also used when a reload lands in the middle of the crash).
  function ferdigstill(S, sp = S.spill) {
    if (sp.ferdig) return;
    sp.ferdig = true;
    if (sp.dagens) return ferdigDag(S, sp);
    const gml = S.rekorder[nokkel(sp)] || 0;
    sp.resultat = { poeng: sp.poeng, lengde: sp.kropp.length, sek: Math.round(sp.tid / 1000), gml, nyRekord: sp.poeng > gml && gml > 0, forste: !gml && sp.poeng > 0 };
    if (sp.poeng > gml) S.rekorder[nokkel(sp)] = sp.poeng;
    R.statistikk("ferdig", { fart: sp.fart, vegger: sp.vegger, poeng: sp.poeng, sek: sp.resultat.sek });
  }

  // Today's level: the first run of the day is the result (the log, the streak, the daily best and
  // the front page); a run after it is practice and changes nothing but today's practice best.
  function ferdigDag(S, sp) {
    const d = S.daglig;
    const res = { poeng: sp.poeng, lengde: sp.kropp.length, sek: Math.round(sp.tid / 1000) };
    const lost = d.dager[sp.dagens];
    if (!lost && !sp.ovelse) {
      if (d.sistNr === sp.dagNr - 1) d.rekke += 1;
      else if (d.sistNr !== sp.dagNr) d.rekke = 1;
      d.sistNr = Math.max(d.sistNr || 0, sp.dagNr);
      d.beste = Math.max(d.beste || 0, d.rekke);
      const gml = d.rekord || 0;
      d.dager[sp.dagens] = { poeng: sp.poeng, lengde: res.lengde };
      d.rekord = Math.max(gml, sp.poeng);
      const dager = Object.keys(d.dager).sort();
      for (const k of dager.slice(0, Math.max(0, dager.length - 400))) delete d.dager[k];
      // The board as it ended, for the day's result screen (practice runs take the slot after it).
      S.dagSlutt = { dagens: sp.dagens, kropp: sp.kropp.map((p) => p.slice()), mat: sp.mat ? { x: sp.mat.x, y: sp.mat.y, t: sp.mat.t } : null, krasj: Array.isArray(sp.krasj) ? sp.krasj.slice() : null, fylt: !!sp.fylt };
      Object.assign(res, { teller: true, rekke: d.rekke, gml, nyRekord: sp.poeng > gml && gml > 0 });
      if (sp.dagens === R.dag().tekst) R.dagligFerdig({ vunnet: true, rekke: d.rekke, res: resTekst(sp.poeng) });
    } else {
      sp.ovelse = true;
      if (lost) lost.ovelse = Math.max(lost.ovelse || 0, sp.poeng);
      Object.assign(res, { teller: false, dagens: lost ? lost.poeng : null });
    }
    sp.resultat = res;
    R.statistikk("ferdig", { fart: sp.fart, vegger: true, poeng: sp.poeng, sek: res.sek, dagens: true, ovelse: !res.teller });
  }
  function avslutt(S) {
    ferdigstill(S);
    if (tellerIDag(S.spill)) nyttDagsresultat = true;
    R.gaTil(tellerIDag(S.spill) ? "dagens" : "slutt");
  }

  // ---------- Steering ----------

  function styr(S, r) {
    const sp = S.spill;
    if (!sp || !RETNING[r]) return;
    if (sp.ferdig || sp.status === "over") {
      if (omstartKlar && S.skjerm === "spill") nyRunde(S, r);
      return;
    }
    if (sp.status === "pause") return;
    if (sp.status === "klar") {
      // The first press decides the way – also backwards: the snake simply turns around.
      if (r === MOTSATT[sp.retning]) sp.kropp.reverse();
      sp.retning = r;
      sp.ko = [];
      sp.status = "spiller";
      if (motor) {
        motor.akk = FARTER[sp.fart].ms * 0.6; // the first step comes quickly
        motor.fra = null;
      }
      visStatus(S);
      R.lyd.tone(660, 0, 0.08, "triangle", 0.1, 880);
      R.lagre();
      return;
    }
    if (svingInn(sp, r)) R.lyd.tone(r === "opp" || r === "venstre" ? 760 : 700, 0, 0.03, "triangle", 0.05);
  }

  function pause(S, pa) {
    const sp = S.spill;
    if (!sp || sp.ferdig || sp.status === "over") return;
    if (pa && sp.status === "spiller") {
      sp.status = "pause";
      R.lagre();
      visStatus(S);
    } else if (!pa && sp.status === "pause") gjenoppta(S);
  }
  let gjenopptar = false; // a «3, 2, 1» before the snake moves again is running
  let borteUnderveis = false; // the tab was hidden or the window lost focus during it

  async function gjenoppta(S) {
    if (gjenopptar) return; // P or space during the countdown: no second countdown on top
    gjenopptar = true;
    borteUnderveis = false;
    const sp = S.spill;
    const fortsatt = R.vakt();
    visStatus(S, true);
    const ok = await R.nedtelling(["3", "2", "1"], 420);
    gjenopptar = false;
    if (!ok || !fortsatt() || sp !== S.spill || sp.status !== "pause") return;
    // The tab was hidden (or the window lost focus) during the countdown: stay in pause.
    if (document.hidden || borteUnderveis) return visStatus(S);
    sp.status = "spiller";
    if (motor) {
      motor.akk = 0;
      motor.vekk();
    }
    visStatus(S);
  }

  function oppdaterHud(S) {
    const sp = S.spill;
    const p = R.$("#sl-poeng");
    if (p) p.textContent = String(sp.poeng);
    const b = R.$("#sl-beste");
    if (b) b.textContent = String(sp.dagens && sp.ovelse ? beste(S, sp) : Math.max(beste(S, sp), sp.poeng));
  }

  // The message on the board: ready, paused (or nothing while playing).
  function visStatus(S, skjul) {
    const sp = S.spill;
    const el = R.$(".sl-status");
    if (!el || !sp) return;
    const knapp = R.$('[data-h="pause"]');
    if (knapp) {
      knapp.setAttribute("aria-label", sp.status === "pause" ? R.t("Fortsett") : R.t("Pause"));
      knapp.classList.toggle("pauset", sp.status === "pause");
    }
    if (sp.status === "over" && omstartKlar && !skjul) {
      // The crash card: the score, the record to beat and how to go again. It sits low on the
      // board and lets swipes through.
      const r = sp.resultat || { poeng: sp.poeng };
      el.hidden = false;
      el.classList.remove("klar", "stripe");
      el.classList.add("over");
      // Away from the head: at the top when the snake crashed in the lower half.
      el.classList.toggle("oppe", sp.kropp[0][1] > H_ / 2);
      el.innerHTML = `<div class="sl-statuskort over">
        <p class="sl-stor">${esc(R.flertall(r.poeng, "poeng", "poeng"))}</p>
        <p>${esc(sp.dagens ? R.t("Øving – dagens resultat: {n}.", { n: beste(S, sp) }) : r.forste ? R.t("Din første rekord!") : R.t("Rekord {n}.", { n: Math.max(beste(S, sp), r.poeng) }))} <span class="sl-finger">${esc(R.t("Sveip for å prøve igjen."))}</span><span class="sl-tast">${esc(R.t("Trykk på en piltast for å prøve igjen."))}</span></p>
        ${R.ui.lenke(R.t("Se resultatet"), "resultat")}
      </div>`;
      return;
    }
    el.classList.remove("over", "oppe");
    if (skjul || sp.status === "spiller" || sp.status === "over") {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.classList.toggle("klar", sp.status === "klar");
    // Today's level: only the first go counts, so the whole level must show before it starts.
    // «Ready?» shrinks to a strip over the bottom row (never stones there; the first fruit sits in
    // the top rows) with one line on what counts. The day's run can't be started again from the pause.
    const stripe = sp.status === "klar" && !!sp.dagens;
    el.classList.toggle("stripe", stripe);
    const linje = sp.vegger ? "" : R.t("Uten vegger: Ut på én side, inn på den andre.");
    el.innerHTML = stripe
      ? `<div class="sl-statuskort klar stripe"><p><b>${esc(R.t("Klar?"))}</b> ${esc(sp.ovelse ? R.t("Øving – den teller ikke.") : R.t("Bare første forsøk teller."))}<span class="vh"> ${esc(R.t("Sveip eller trykk på en pil for å starte."))}</span></p></div>`
      : sp.status === "klar"
        ? `<div class="sl-statuskort klar"><p class="sl-stor">${esc(R.t("Klar?"))}</p><p>${esc(R.t("Sveip eller trykk på en pil for å starte."))}</p>${linje ? `<p class="sl-fri">${esc(linje)}</p>` : ""}</div>`
        : `<div class="sl-statuskort"><p class="etikett">${esc(R.t("Pause"))}</p><p class="sl-stor">${esc(R.t("Slangen venter"))}</p>${R.ui.knapp(R.t("Fortsett"), "fortsett-spill")}${sp.dagens && !sp.ovelse ? "" : R.ui.lenke(R.t("Start på nytt"), "ny")}</div>`;
  }

  function bindKontroll(S, rot) {
    const flate = R.$(".sl-spill", rot);
    if (!flate) return;
    let start = null;
    const ned = (e) => {
      const pil = e.target.closest("[data-retning]");
      if (pil) {
        // The arrows react on touch-down: no waiting for the finger to lift.
        e.preventDefault();
        pil.classList.add("trykket");
        setTimeout(() => pil.classList.remove("trykket"), 140);
        R.lyd.lasOpp();
        styr(R.S, pil.dataset.retning);
        return;
      }
      if (e.target.closest("button, a") || (e.pointerType === "mouse" && e.button !== 0)) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, brukt: false };
    };
    const flytt = (e) => {
      if (!start || e.pointerId !== start.id || start.brukt) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      // A long swipe may turn twice (right, then down): re-anchor after each turn, and ask for a
      // longer stretch before the next one, so a sloppy swipe never turns twice by accident.
      if (Math.max(Math.abs(dx), Math.abs(dy)) < (start.svinger ? SVEIP * 2 : SVEIP)) return;
      styr(R.S, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "hoyre" : "venstre") : dy > 0 ? "ned" : "opp");
      start.svinger = (start.svinger || 0) + 1;
      start.x = e.clientX;
      start.y = e.clientY;
    };
    const opp = (e) => {
      if (start && e.pointerId === start.id) start = null;
    };
    // Enter/Space on a focused arrow (keyboard) still steers.
    const klikk = (e) => {
      const pil = e.target.closest("[data-retning]");
      if (pil && e.detail === 0) styr(R.S, pil.dataset.retning);
    };
    const nei = (e) => {
      if (e.cancelable) e.preventDefault();
    };
    flate.addEventListener("pointerdown", ned);
    window.addEventListener("pointermove", flytt);
    window.addEventListener("pointerup", opp);
    window.addEventListener("pointercancel", opp);
    flate.addEventListener("click", klikk);
    flate.addEventListener("touchmove", nei, { passive: false });
    flate.addEventListener("gesturestart", nei);
    flate.addEventListener("contextmenu", nei);
    R.vedForlat(() => {
      flate.removeEventListener("pointerdown", ned);
      window.removeEventListener("pointermove", flytt);
      window.removeEventListener("pointerup", opp);
      window.removeEventListener("pointercancel", opp);
      flate.removeEventListener("click", klikk);
      flate.removeEventListener("touchmove", nei, { passive: false });
      flate.removeEventListener("gesturestart", nei);
      flate.removeEventListener("contextmenu", nei);
    });
  }

  const TASTER = tabell({ ArrowUp: "opp", ArrowDown: "ned", ArrowLeft: "venstre", ArrowRight: "hoyre", w: "opp", s: "ned", a: "venstre", d: "hoyre" });
  document.addEventListener("keydown", (e) => {
    const S = R.S;
    if (!S || !S.spill || R.arkApent() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.skjerm === "slutt" && (e.key === "Enter" || e.key === " ") && e.target === document.body) {
      e.preventDefault();
      return H.igjen(null, e, S);
    }
    if (S.skjerm !== "spill") return;
    // The letter keys (W, A, S, D and P) only work with nothing focused or from the board, so
    // they never get in the way of a button, a link or speech control. The arrow keys always work.
    const m = e.target;
    const fritt = m === document.body || m === document.documentElement || !!(m && m.closest && m.closest(".sl-flate"));
    if (e.key.length === 1 && e.key !== " " && !fritt) return;
    const r = TASTER[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (r) {
      e.preventDefault();
      if (!e.repeat) styr(S, r);
    } else if (e.key === " " || e.key === "p" || e.key === "P" || e.key === "Escape") {
      if (e.target.closest && e.target.closest("button") && e.key === " ") return;
      e.preventDefault();
      pause(S, S.spill.status !== "pause");
    }
  });

  // Hidden tab, locked phone or another app: pause at once.
  document.addEventListener("visibilitychange", () => {
    const S = R.S;
    if (document.hidden && gjenopptar) borteUnderveis = true;
    if (document.hidden && S && S.skjerm === "spill") pause(S, true);
  });
  window.addEventListener("blur", () => {
    const S = R.S;
    if (gjenopptar) borteUnderveis = true;
    if (S && S.skjerm === "spill") pause(S, true);
  });

  const fastSide = (pa) => document.documentElement.classList.toggle("sl-fast", !!pa);

  const PIL = {
    opp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>',
    ned: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>',
    venstre: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    hoyre: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  };
  const PILNAVN = { opp: R.t("Opp"), ned: R.t("Ned"), venstre: R.t("Til venstre"), hoyre: R.t("Til høyre") };
  const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="pa" d="M7 5h3v14H7zM14 5h3v14h-3z"/><path class="av" d="M8 4.5v15l12-7.5z"/></svg>';

  // The board as it ended, in miniature: the snake, the fruit it never got, and a ✕ where it crashed.
  function miniBrett(sp) {
    if (!Array.isArray(sp.kropp) || !sp.kropp.length) return "";
    const pts = [];
    let cur = [sp.kropp[0][0], sp.kropp[0][1]];
    pts.push(cur);
    for (let i = 1; i < sp.kropp.length; i++) {
      const d = steg1(sp.kropp[i - 1], sp.kropp[i]);
      cur = [cur[0] + d[0], cur[1] + d[1]];
      pts.push(cur);
    }
    const linje = pts.map(([x, y], i) => `${i ? "L" : "M"}${x + 0.5} ${y + 0.5}`).join("") + (pts.length === 1 ? "h0.01" : "");
    // Without walls the line may run past an edge: shifted copies bring it in on the other side.
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const forskyv = [];
    for (const ox of [0, Math.min(...xs) < 0 ? B : 0, Math.max(...xs) > B - 1 ? -B : 0])
      for (const oy of [0, Math.min(...ys) < 0 ? H_ : 0, Math.max(...ys) > H_ - 1 ? -H_ : 0]) if (!forskyv.some(([a, b]) => a === ox && b === oy)) forskyv.push([ox, oy]);
    const slange = forskyv
      .map(([ox, oy]) => `<g transform="translate(${ox} ${oy})"><path class="sl-mini-kant" d="${linje}"/><path class="sl-mini-kropp" d="${linje}"/><circle class="sl-mini-hode" cx="${pts[0][0] + 0.5}" cy="${pts[0][1] + 0.5}" r="0.46"/></g>`)
      .join("");
    const stein = sp.dagens ? bane(sp.dagens).liste.map(([x, y]) => `<rect x="${x + 0.08}" y="${y + 0.08}" width="0.84" height="0.84" rx="0.2" fill="#6a5a96" stroke="#170e2b" stroke-width="0.14"/>`).join("") : "";
    const f = sp.mat ? FRUKT[sp.mat.t] || FRUKT[0] : null;
    const mat = f ? `<circle cx="${sp.mat.x + 0.5}" cy="${sp.mat.y + 0.5}" r="0.36" fill="${f.farge}" stroke="#170e2b" stroke-width="0.12"/>` : "";
    let kryss = "";
    if (Array.isArray(sp.krasj) && !sp.fylt) {
      // A crash into a wall is marked on the edge it hit.
      const kx = R.klamp(sp.krasj[0] + 0.5, 0.45, B - 0.45);
      const ky = R.klamp(sp.krasj[1] + 0.5, 0.45, H_ - 0.45);
      const d = `M${kx - 0.42} ${ky - 0.42}l0.84 0.84M${kx + 0.42} ${ky - 0.42}l-0.84 0.84`;
      kryss = `<path d="${d}" stroke="#170e2b" stroke-width="0.5" stroke-linecap="round"/><path d="${d}" stroke="#ff5a4e" stroke-width="0.28" stroke-linecap="round"/>`;
    }
    return `<svg class="sl-mini" viewBox="0 0 ${B} ${H_}" role="img" aria-label="${esc(R.t("Brettet da spillet var slutt"))}">
      <defs><pattern id="sl-ruter" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="#21143d"/><rect width="1" height="1" fill="#261848"/><rect x="1" y="1" width="1" height="1" fill="#261848"/></pattern></defs>
      <rect width="${B}" height="${H_}" fill="url(#sl-ruter)"/>${stein}${mat}${slange}${kryss}
    </svg>`;
  }

  const oppsettTekst = (sp) => `${FARTER[sp.fart].navn} · ${sp.vegger ? R.t("med vegger") : R.t("uten vegger")}`;

  // ---------- Today's level: dates, the countdown, sharing ----------

  // This edition's address (rusj.no/slangen/, rusj.no/en/hissy/ …)
  const ADRESSE = (document.querySelector('link[rel="canonical"]') || { href: "https://rusj.no/slangen/" }).href;
  const resTekst = (p) => R.flertall(p, "poeng", "poeng"); // on the front page (at most 14 characters)
  // Dates in the edition's own words, from the date text alone. Word lists, not Intl: browsers and
  // Node versions write the same date differently («9. desember» or «9 desember»).
  const UKEDAG = [R.t("søndag"), R.t("mandag"), R.t("tirsdag"), R.t("onsdag"), R.t("torsdag"), R.t("fredag"), R.t("lørdag")];
  const MANED = [R.t("januar"), R.t("februar"), R.t("mars"), R.t("april"), R.t("mai"), R.t("juni"), R.t("juli"), R.t("august"), R.t("september"), R.t("oktober"), R.t("november"), R.t("desember")];
  const maned = (tekst) => MANED[Number(tekst.slice(5, 7)) - 1];
  const ukedagNavn = (tekst) => UKEDAG[new Date(Date.UTC(Number(tekst.slice(0, 4)), Number(tekst.slice(5, 7)) - 1, Number(tekst.slice(8, 10)))).getUTCDay()];
  const langDato = (tekst) => `${ukedagNavn(tekst)} ${R.t("{dag}. {maned}", { dag: Number(tekst.slice(8, 10)), maned: maned(tekst) })}`; // «onsdag 9. desember»
  const ukedag = (tekst) => {
    const d = ukedagNavn(tekst);
    return d.charAt(0).toLocaleUpperCase(R.lokale) + d.slice(1);
  };
  const kortDato = (tekst) => R.t("{dag}.{mnd}", { dag: Number(tekst.slice(8, 10)), mnd: Number(tekst.slice(5, 7)) });
  // Today's date as a little calendar page (the main button on home).
  const kalender = (d) => `<span class="sl-kal" aria-hidden="true"><small>${esc(maned(d.tekst).slice(0, 3))}</small><b>${Number(d.tekst.slice(8, 10))}</b></span>`;

  // Seconds to the next level (midnight in the edition's time zone; 23 or 25 hours twice a year).
  function sekunderTilNy() {
    const na = Date.now();
    const deler = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: R.tidssone, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(na))
      .forEach((p) => (deler[p.type] = Number(p.value)));
    let igjen = 86400 - ((deler.hour % 24) * 3600 + deler.minute * 60 + deler.second);
    const dag = R.dag(new Date(na)).nr;
    if (R.dag(new Date(na + igjen * 1000)).nr === dag) igjen += 3600;
    else if (igjen > 3600 && R.dag(new Date(na + (igjen - 3600) * 1000)).nr !== dag) igjen -= 3600;
    return Math.max(1, igjen);
  }
  const klokkeTekst = (s) => `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const nedtellingHtml = () => `<p class="sl-nedtelling">${esc(R.t("Ny bane om"))} <b>${klokkeTekst(sekunderTilNy())}</b></p>`;
  let nedtellingId = null;
  function startNedtelling() {
    clearInterval(nedtellingId);
    const dag = R.dag().nr;
    nedtellingId = setInterval(() => {
      const el = R.$(".sl-nedtelling b");
      if (!el) return clearInterval(nedtellingId);
      if (R.dag().nr !== dag) {
        clearInterval(nedtellingId);
        return R.vis();
      }
      el.textContent = klokkeTekst(sekunderTilNy());
    }, 1000);
    R.vedForlat(() => clearInterval(nedtellingId));
  }

  // The front page shows how far today's run has come until it is done (rusj/DAGLIG.md).
  function meldIGang(S) {
    const sp = dagensSpill(S);
    if (!sp || sp.ovelse || sp.ferdig || sp.status === "klar" || S.daglig.dager[sp.dagens]) return;
    R.dagligIGang({ tekst: resTekst(sp.poeng) });
  }

  // The share: the date, the score and the length – nothing else (no name, no board).
  function dagDeling(S, dato) {
    const lost = S.daglig.dager[dato];
    if (!lost) return null;
    const rekke = dato === R.dag().tekst ? dagRekke(S) : 0;
    const poeng = R.flertall(lost.poeng, "poeng", "poeng");
    const lengde = R.t("{n} ledd lang|{n} ledd lang", { n: lost.lengde });
    const dager = rekke > 1 ? R.t("{n} dager på rad", { n: rekke }) : "";
    const tekst = `🐍 ${R.t("Slangen")} · ${R.t("Dagens bane")} ${kortDato(dato)} · ${poeng} · ${lengde}${dager ? ` · 🔥 ${dager}` : ""}. ${R.t("Klarer du flere på dagens bane?")}`;
    const linjer = [poeng, lengde];
    if (dager) linjer.push(`🔥 ${dager}`);
    return { tittel: R.t("Slangen – dagens bane"), tekst, url: ADRESSE + "#utfordring", kort: { tittel: R.t("Dagens bane {dato}", { dato: kortDato(dato) }), linjer } };
  }
  // An ordinary run: «Del rekorden» when this run is the record for its setup, else the run itself.
  function rundeDeling(S, sp) {
    const r = sp && sp.resultat;
    if (!r || sp.dagens) return null;
    const rekord = r.nyRekord || r.forste;
    const poeng = R.flertall(r.poeng, "poeng", "poeng");
    const oppsett = oppsettTekst(sp);
    const best = Math.max(r.gml || 0, r.poeng);
    const tekst = rekord
      ? `🐍 ${R.t("Slangen")} · ${R.t("Ny rekord: {poeng}", { poeng })} (${oppsett.toLowerCase()}). ${R.t("Klarer du flere?")}`
      : `🐍 ${R.t("Slangen")} · ${poeng} (${oppsett.toLowerCase()}). ${R.t("Klarer du flere?")}`;
    const linjer = rekord ? [poeng, R.t("Ny rekord!"), oppsett] : [poeng, oppsett, R.t("Rekord {n}", { n: best })];
    return { rekord, tittel: R.t("Slangen"), tekst, url: ADRESSE, kort: { tittel: rekord ? R.t("Min rekord") : R.t("Slangen"), linjer } };
  }

  // ---------- Start ----------

  // A saved snake: the right shape, on the board and (on today's level) off the stones.
  function gyldig(sp) {
    if (!sp || typeof sp !== "object" || !FARTER[sp.fart] || !RETNING[sp.retning]) return false;
    if (!Array.isArray(sp.kropp) || sp.kropp.length < 1 || !sp.kropp.every((p) => Array.isArray(p) && p[0] >= 0 && p[0] < B && p[1] >= 0 && p[1] < H_)) return false;
    if (!(sp.mat === null || (sp.mat && sp.mat.x >= 0 && sp.mat.x < B && sp.mat.y >= 0 && sp.mat.y < H_))) return false;
    if (sp.dagens != null) {
      if (typeof sp.dagens !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(sp.dagens) || !Number.isInteger(sp.dagNr)) return false;
      if (sp.fart !== DAG_FART || !sp.vegger) return false;
      const stein = bane(sp.dagens).sett;
      if (sp.kropp.some(([x, y]) => stein.has(y * B + x))) return false;
      sp.matNr = Math.max(0, Math.floor(Number(sp.matNr) || 0));
      sp.ovelse = !!sp.ovelse;
    }
    return true;
  }

  R.start({
    id: "slangen",
    versjon: 1,
    pagar: (S) => iGang(deler(S).fri) || iGang(dagensSpill(S)),

    tilstand: () => ({
      oppsett: { fart: "rolig", vegger: true },
      rekorder: {},
      spill: null,
      parkert: null, // the other game while one is on screen (ordinary or today's level)
      daglig: tomLogg(), // today's level: { dager: { "2026-12-08": { poeng, lengde, ovelse } }, rekke, beste, sistNr, rekord }
      dagSlutt: null, // the board as the day's run ended (today only)
    }),

    lastet(S) {
      if (!S.oppsett || !FARTER[S.oppsett.fart]) S.oppsett = { fart: "rolig", vegger: true };
      S.oppsett.vegger = S.oppsett.vegger !== false;
      if (!S.rekorder || typeof S.rekorder !== "object") S.rekorder = {};
      // The log of today's levels (a save from before it has none).
      const d = S.daglig;
      if (!d || typeof d !== "object" || !d.dager || typeof d.dager !== "object" || Array.isArray(d.dager)) S.daglig = tomLogg();
      else {
        const tall = (v) => Math.max(0, Math.floor(Number(v) || 0));
        let best = 0;
        for (const k of Object.keys(d.dager)) {
          const e = d.dager[k];
          if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !e || typeof e !== "object" || !(Number.isInteger(e.poeng) && e.poeng >= 0)) delete d.dager[k];
          else {
            e.lengde = Math.max(1, tall(e.lengde));
            if (e.ovelse != null) e.ovelse = tall(e.ovelse);
            best = Math.max(best, e.poeng);
          }
        }
        d.rekke = tall(d.rekke);
        d.beste = Math.max(d.rekke, tall(d.beste));
        d.sistNr = tall(d.sistNr);
        d.rekord = Math.max(best, tall(d.rekord));
      }
      const idag = R.dag().tekst;
      if (!S.dagSlutt || S.dagSlutt.dagens !== idag || !Array.isArray(S.dagSlutt.kropp) || !S.dagSlutt.kropp.every((p) => Array.isArray(p) && p[0] >= 0 && p[0] < B && p[1] >= 0 && p[1] < H_)) S.dagSlutt = null;
      for (const k of ["spill", "parkert"]) {
        const sp = S[k];
        if (!gyldig(sp)) {
          S[k] = null;
          continue;
        }
        sp.ko = [];
        sp.tid = Number(sp.tid) || 0;
        // Back after a reload: a game in motion waits in pause.
        if (sp.status === "spiller") sp.status = "pause";
        if (sp.status === "over" && !sp.ferdig) ferdigstill(S, sp);
        // Only today's level is kept (an earlier day's result is in the log already).
        if (sp.dagens && sp.dagens !== idag) S[k] = null;
      }
      // At most one game of each kind; the one on screen first.
      const { fri, dag } = deler(S);
      if (S.spill && S.parkert && erDag(S.spill) === erDag(S.parkert)) S.parkert = null;
      if (!S.spill) bytt(S, !fri && !!dag);
      const sp = S.spill;
      const tellerSp = tellerIDag(sp);
      if (S.skjerm === "slutt" && (!sp || !sp.ferdig || tellerSp)) S.skjerm = tellerSp ? "dagens" : "hjem";
      if (S.skjerm === "spill" && (!sp || sp.ferdig)) S.skjerm = !sp ? "hjem" : tellerSp ? "dagens" : "slutt";
      if (S.skjerm === "dagens" && !S.daglig.dager[idag]) S.skjerm = "hjem";
      // The front page reads the daily from the kit's own key: say it again on every load.
      const lost = S.daglig.dager[idag];
      if (lost) R.dagligFerdig({ vunnet: true, rekke: S.daglig.rekke, res: resTekst(lost.poeng) });
    },

    // rusj.no/slangen/#dagens (the front page's «Dagens») opens today's level – or its result.
    vedHash(S, hash) {
      if (hash !== "dagens") return null;
      return apneDagens(S);
    },

    regler: {
      intro: R.t("Styr slangen til maten. Hver bit gjør den lengre – og da blir det trangere om plassen."),
      steg: [
        [R.t("Styr"), R.t("Sveip på brettet eller trykk på pilene. Med tastatur: piltastene eller WASD.")],
        [R.t("Spis"), R.t("Hver frukt gir ett poeng og gjør slangen ett ledd lengre.")],
        [R.t("Ikke krasj"), R.t("Treffer slangen seg selv, er det slutt. Med vegger er kanten farlig også – uten vegger kommer slangen ut på den andre siden.")],
      ],
      tips: [
        R.t("Sving i god tid. Du kan trykke to svinger raskt etter hverandre, så husker slangen begge."),
        R.t("Hold deg langs kantene når slangen blir lang, så får du plass i midten."),
        R.t("Dagens bane har steiner på brettet, og frukten dukker opp på de samme stedene for alle i hele landet. Første forsøk er dagens resultat – etterpå kan du øve så mye du vil."),
        R.t("Spillet tar pause av seg selv hvis du bytter app. Mellomrom eller P gir pause med tastatur."),
        R.t("Krasjet du? Sveip en gang til, så er en ny slange i gang med det samme. Slår du rekorden, får du se hele resultatet."),
        R.t("Slangen går i sanntid og kan dessverre ikke spilles med skjermleser."),
      ],
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis(S) {
          const { fri } = deler(S);
          const aktiv = iGang(fri);
          const d = R.dag();
          const dag = dagensSpill(S);
          const lost = S.daglig.dager[d.tekst];
          const r = dagRekke(S);
          const rek = [];
          for (const f of FART_ID)
            for (const v of [true, false]) {
              const p = S.rekorder[`${f}-${v ? "vegg" : "fri"}`];
              if (p) rek.push(`<li><b>${esc(FARTER[f].navn)}${v ? "" : ", " + esc(R.t("uten vegger"))}</b> ${p}</li>`);
            }
          if (S.daglig.rekord) rek.push(`<li><b>${esc(R.t("Dagens bane"))}</b> ${S.daglig.rekord}</li>`);
          const regler = R.ui.lenke(R.t("Slik spiller du"), "regler");
          const byttNiva = R.ui.lenke(R.t("Bytt nivå"), "bytt");
          // Starts at once with the last setup («Rolig» the first time); «Bytt nivå» opens it.
          const startTekst = R.t("Start spill · {oppsett}", { oppsett: FARTER[S.oppsett.fart].navn.toLowerCase() + (S.oppsett.vegger ? "" : ", " + R.t("uten vegger")) });
          const fortsettTekst = aktiv ? R.t("Fortsett · {stilling}", { stilling: R.flertall(fri.poeng, "poeng", "poeng") }) : "";
          let knapper;
          if (!lost) {
            // Today's level is the big button until the day's run is done; the ordinary game is one tap away.
            const pa = iGang(dag) && dag.status !== "klar";
            const under = pa ? R.t("{poeng} så langt · ett forsøk", { poeng: R.flertall(dag.poeng, "poeng", "poeng") }) : `${ukedag(d.tekst)} · ${r > 0 ? `🔥 ${R.t("{dager} på rad", { dager: R.flertall(r, "dag", "dager") })}` : R.t("ett forsøk")}`;
            knapper =
              R.ui.knapp("", "dagens", {
                variant: "stor",
                tekstHtml: `${kalender(d)}<span class="sl-dagknapp"><b>${esc(pa ? R.t("Fortsett dagens bane") : R.t("Dagens bane"))}</b><small>${esc(under)}</small></span>`,
              }) +
              (aktiv ? R.ui.knapp2(fortsettTekst, "fortsett") + R.ui.lenkerad(R.ui.lenke(R.t("Nytt spill"), "nytt"), byttNiva, regler) : R.ui.knapp2(startTekst, "nytt") + R.ui.lenkerad(byttNiva, regler));
          } else {
            knapper = R.ui.startKnapper({
              pagar: aktiv,
              fortsettTekst,
              startTekst,
              ekstraHtml:
                `<p class="sl-daglinje">✓ ${esc(R.t("Dagens bane: {poeng}", { poeng: R.flertall(lost.poeng, "poeng", "poeng") }))}${r > 1 ? ` · 🔥 ${esc(R.t("{n} dager på rad", { n: r }))}` : ""}</p>` +
                R.ui.lenkerad(R.ui.lenke(R.t("Se resultatet"), "dagens"), byttNiva, regler) +
                nedtellingHtml(),
            });
          }
          return (
            R.ui.spillhjem({
              slagordHtml: `${esc(R.t("Spis, voks og sving."))}<br><em>${esc(R.t("Bare ikke bit deg selv i halen!"))}</em>`,
              knapperHtml: knapper,
              merker: [
                ["3", R.t("hastigheter")],
                ["1", R.t("ny hver dag")],
                ["0", R.t("reklame")],
              ],
            }) + (rek.length ? `<section class="sl-rekorder" aria-label="${esc(R.t("Dine rekorder"))}"><p class="etikett">${esc(R.t("Dine rekorder"))}</p><ul>${rek.join("")}</ul></section>` : "")
          );
        },
        inn(S) {
          if (S.daglig.dager[R.dag().tekst]) startNedtelling();
        },
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const vegger = S.oppsett.vegger;
          return `
            <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
            <section class="seksjon">
              <div class="seksjon-hode"><h2>${esc(R.t("Hvor fort?"))}</h2></div>
              <div class="sl-tre">${R.ui.fliser(
                "fart",
                FART_ID.map((f) => {
                  const p = S.rekorder[`${f}-${vegger ? "vegg" : "fri"}`];
                  return { v: f, tittel: FARTER[f].navn, tekst: p ? R.t("Rekord {n}", { n: p }) : FARTER[f].tekst, ikon: FARTER[f].ikon };
                }),
                S.oppsett.fart,
              )}</div>
            </section>
            <section class="seksjon">
              ${R.ui.bryter("vegger", vegger, R.t("Vegger rundt brettet"), vegger ? R.t("Treffer slangen kanten, er det slutt.") : R.t("Slangen kommer ut på den andre siden."))}
            </section>
            ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start", { variant: "stor" }))}`;
        },
      },

      spill: {
        tittel: (S) => (S.spill && S.spill.dagens ? (S.spill.ovelse ? R.t("Øving · dagens bane") : R.t("Dagens bane")) : FARTER[S.spill.fart].navn),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          return `
            <h1 class="vh" id="skjerm-tittel">${esc(sp.dagens ? (sp.ovelse ? R.t("Slangen, øving på dagens bane") : R.t("Slangen, dagens bane")) : R.t("Slangen"))}</h1>
            <div class="sl-spill${sp.dagens ? " dag" : ""}">
              <div class="sl-hud">
                <span class="sl-stat"><small>${esc(R.t("Poeng"))}</small><b id="sl-poeng">${sp.poeng}</b></span>
                <span class="sl-stat"><small>${esc(sp.dagens && sp.ovelse ? R.t("I dag") : R.t("Rekord"))}</small><b id="sl-beste">${sp.dagens && sp.ovelse ? beste(S, sp) : Math.max(beste(S, sp), sp.poeng)}</b></span>
                <button class="sl-pause${sp.status === "pause" ? " pauset" : ""}" data-h="pause" aria-label="${esc(sp.status === "pause" ? R.t("Fortsett") : R.t("Pause"))}">${PAUSE}</button>
              </div>
              <div class="sl-flate">
                <div class="sl-ramme${sp.vegger ? " vegger" : " fri"}">
                  <canvas class="sl-lerret" role="img" aria-label="${esc(sp.dagens ? R.t("Brettet med slangen, steinene og maten") : R.t("Brettet med slangen og maten"))}"></canvas>
                  <div class="sl-status" hidden></div>
                </div>
              </div>
              ${R.ui.dokk(`<p class="sl-tastatur">${esc(R.t("Piltaster eller WASD styrer · mellomrom = pause"))}</p><div class="sl-kryss" role="group" aria-label="${esc(R.t("Styr slangen"))}">
                ${["opp", "venstre", "ned", "hoyre"].map((r) => `<button class="sl-pil ${r}" data-retning="${r}" aria-label="${esc(PILNAVN[r])}">${PIL[r]}</button>`).join("")}
              </div>`)}
            </div>`;
        },
        etter(S, rot) {
          if (motor) motor.stopp();
          motor = new Motor(S, rot);
          bindKontroll(S, rot);
          visStatus(S);
          R.vedForlat(() => {
            if (motor) motor.stopp();
            motor = null;
          });
        },
        inn(S) {
          if (!S.spill || S.spill.ferdig) return R.gaTil(!S.spill ? "hjem" : tellerIDag(S.spill) ? "dagens" : "slutt");
          fastSide(true);
          if (motor) motor.tilpass();
          R.holdVaken();
        },
        ut(S) {
          const sp = S.spill;
          omstartKlar = false;
          if (sp && sp.status === "spiller") sp.status = "pause";
          meldIGang(S);
          fastSide(false);
          R.slippVaken();
        },
      },

      slutt: {
        // A solo result: the top bar says what was played ("Kåringen" is for ranked players).
        tittel: (S) => (S.spill && S.spill.dagens ? R.t("Øving · dagens bane") : S.spill && FARTER[S.spill.fart] ? FARTER[S.spill.fart].navn : "Snake"),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis(S) {
          const sp = S.spill;
          const r = sp.resultat || { poeng: sp.poeng, lengde: sp.kropp.length, sek: 0 };
          const alle = `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`;
          const tall = `<div class="sl-resultat">
              <div class="sl-tall${r.nyRekord ? " ny" : ""}"><b>${r.poeng}</b><span>${esc(R.t("poeng|poeng", { n: r.poeng }))}</span>${r.nyRekord ? `<i class="sl-ny">${esc(R.t("Rekord!"))}</i>` : ""}</div>
              <div class="sl-tall"><b>${r.lengde}</b><span>${esc(R.t("ledd lang|ledd lang", { n: r.lengde }))}</span></div>
            </div>`;
          if (sp.dagens) {
            // A practice run on today's level: it counts for nothing, and says so.
            const lost = S.daglig.dager[sp.dagens];
            const tittel = sp.fylt ? R.t("Hele brettet!") : r.poeng >= 15 ? R.t("Godt jobba!") : R.t("Godt forsøk!");
            const linje = lost
              ? `${R.t("Øvingsrunder teller ikke. Dagens resultat: {poeng}.", { poeng: R.flertall(lost.poeng, "poeng", "poeng") })}${lost.ovelse ? " " + R.t("Beste øving i dag: {n}.", { n: lost.ovelse }) : ""}`
              : R.t("Øvingsrunder teller ikke.");
            return `
            <div class="banner aksent">
              ${R.figur()}
              <p class="etikett">${esc(R.t("Øving · dagens bane"))}</p>
              <h1 id="skjerm-tittel">${esc(tittel)}</h1>
            </div>
            ${tall}
            <p class="hjelp">${esc(linje)}</p>
            ${miniBrett(sp)}
            ${R.ui.flereSpill({ antall: 1 })}
            ${R.ui.dokk(R.ui.knapp(R.t("Øv igjen"), "igjen"), R.ui.lenkerad(lost && sp.dagens === R.dag().tekst ? R.ui.lenke(R.t("Dagens resultat"), "dagens") : "", R.ui.lenke(R.t("Til Slangen"), "tilbake"), alle))}`;
          }
          const tittel = sp.fylt ? R.t("Hele brettet!") : r.nyRekord ? R.t("Ny rekord!") : r.poeng >= 15 ? R.t("Godt jobba!") : R.t("Godt forsøk!");
          const linje = r.nyRekord
            ? R.t("Ny personlig rekord! Forrige: {n}.", { n: r.gml })
            : r.forste
              ? R.t("Første runde med dette oppsettet – nå har du en rekord å slå!")
              : r.gml
                ? R.t("Rekorden din ({oppsett}): {n}.", { oppsett: oppsettTekst(sp).toLowerCase(), n: Math.max(r.gml, r.poeng) })
                : R.t("Prøv igjen – slangen blir sulten på nytt!");
          const deling = rundeDeling(S, sp);
          return `
            <div class="banner aksent">
              ${R.figur()}
              <p class="etikett">${esc(oppsettTekst(sp))}</p>
              <h1 id="skjerm-tittel">${esc(tittel)}</h1>
            </div>
            ${tall}
            <p class="hjelp">${esc(linje)}</p>
            ${miniBrett(sp)}
            ${deling && r.poeng > 0 ? `<div class="sl-del">${R.ui.knapp2(deling.rekord ? R.t("Del rekorden") : R.t("Del resultatet"), "del")}</div>` : ""}
            ${R.ui.flereSpill({ antall: 1 })}
            ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "bytt"), alle))}`;
        },
        inn(S) {
          const sp = S.spill;
          if (!sp) return;
          const r = sp.resultat || {};
          if (!sp.dagens && (r.nyRekord || sp.fylt || r.poeng >= 25)) {
            R.lyd.fanfare();
            R.konfetti();
            const fortsatt = R.vakt();
            setTimeout(() => fortsatt() && R.visInstallTips(), 2400);
          } else {
            R.lyd.riktig();
            setTimeout(() => R.lyd.pling(), 260);
          }
        },
      },

      // The day's result: from the log (and the board as the run ended), so it shows the same after
      // practice runs, a reload or #dagens.
      dagens: {
        tittel: R.t("Dagens bane"),
        tilbake: "hjem",
        vis(S) {
          const d = R.dag();
          const lost = S.daglig.dager[d.tekst];
          const alle = `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`;
          if (!lost)
            return `
            <h1 id="skjerm-tittel">${esc(R.t("Dagens bane"))}</h1>
            <p class="ingress">${esc(R.t("En ny bane er klar!"))}</p>
            ${R.ui.dokk(R.ui.knapp(R.t("Dagens bane"), "dagens"), R.ui.lenkerad(R.ui.lenke(R.t("Til Slangen"), "tilbake"), alle))}`;
          const sp = S.spill;
          const res = sp && sp.dagens === d.tekst && tellerIDag(sp) ? sp.resultat : null;
          const rekke = dagRekke(S);
          const nyRekord = !!(res && res.nyRekord);
          const ov = iGang(dagensSpill(S));
          const brett = S.dagSlutt && S.dagSlutt.dagens === d.tekst ? S.dagSlutt : null;
          const tittel = brett && brett.fylt ? R.t("Hele brettet!") : nyRekord ? R.t("Ny rekord på dagens bane!") : lost.poeng >= 15 ? R.t("Godt jobba!") : R.t("Godt forsøk!");
          const linjer = [R.t("Alle i hele landet har den samme banen i dag.")];
          if (nyRekord) linjer.push(R.t("Forrige rekord på dagens bane: {n}.", { n: res.gml }));
          else if (S.daglig.rekord > lost.poeng) linjer.push(R.t("Din rekord på dagens bane: {n}.", { n: S.daglig.rekord }));
          if (lost.ovelse) linjer.push(R.t("Beste øving i dag: {n}.", { n: lost.ovelse }));
          return `
            <div class="banner aksent">
              ${R.figur()}
              <p class="etikett">${esc(R.t("Dagens bane"))} · ${esc(langDato(d.tekst))}</p>
              <h1 id="skjerm-tittel">${esc(tittel)}</h1>
            </div>
            <div class="sl-resultat">
              <div class="sl-tall${nyRekord ? " ny" : ""}"><b>${lost.poeng}</b><span>${esc(R.t("poeng|poeng", { n: lost.poeng }))}</span>${nyRekord ? `<i class="sl-ny">${esc(R.t("Rekord!"))}</i>` : ""}</div>
              <div class="sl-tall"><b>${lost.lengde}</b><span>${esc(R.t("ledd lang|ledd lang", { n: lost.lengde }))}</span></div>
            </div>
            <p class="hjelp">${esc(linjer.join(" "))}</p>
            ${brett ? miniBrett(brett) : ""}
            <div class="sl-dagboks">
              ${rekke ? `<p class="sl-dagrekke"><span aria-hidden="true">🔥</span> ${esc(R.t("{dager} på rad", { dager: R.flertall(rekke, "dag", "dager") }))}</p>` : ""}
              ${nedtellingHtml()}
            </div>
            ${R.ui.flereSpill({ antall: 1 })}
            ${R.ui.dokk(R.ui.knapp(R.t("Del resultatet"), "del-dag"), R.ui.lenkerad(R.ui.lenke(ov ? R.t("Fortsett øvingen") : R.t("Øv på banen"), "ov"), R.ui.lenke(R.t("Til Slangen"), "tilbake"), alle))}`;
        },
        inn(S) {
          startNedtelling();
          if (!nyttDagsresultat) return;
          nyttDagsresultat = false;
          const lost = S.daglig.dager[R.dag().tekst];
          const sp = S.spill;
          const r = sp && sp.resultat;
          if (lost && ((r && r.nyRekord) || lost.poeng >= 20 || (S.dagSlutt && S.dagSlutt.fylt))) {
            R.lyd.fanfare();
            R.konfetti();
            const fortsatt = R.vakt();
            setTimeout(() => fortsatt() && R.visInstallTips(), 2400);
          } else {
            R.lyd.riktig();
            setTimeout(() => R.lyd.pling(), 260);
          }
        },
      },
    },

    handlinger: (H = {
      // «Start spill» / «Nytt spill»: a new snake at once, with the last setup.
      async nytt(el, e, S) {
        const fri = deler(S).fri;
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(!!(fri && !fri.ferdig && fri.poeng > 0))) || !fortsatt()) return;
        nyttSpill(S);
        R.gaTil("spill");
      },
      bytt: () => R.gaTil("oppsett"),
      // The rules over a moving snake: pause first.
      regler(el, e, S) {
        if (S.skjerm === "spill") pause(S, true);
        R.visRegler();
      },
      fortsett(el, e, S) {
        bytt(S, false);
        R.gaTil(S.spill && !S.spill.ferdig ? "spill" : "hjem");
      },
      fart(el, e, S) {
        S.oppsett.fart = FARTER[el.dataset.v] ? el.dataset.v : "rolig";
        R.vis();
      },
      vegger(el, e, S) {
        S.oppsett.vegger = !S.oppsett.vegger;
        R.vis();
      },
      async start(el, e, S) {
        const fri = deler(S).fri;
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(!!(fri && !fri.ferdig && fri.poeng > 0))) || !fortsatt()) return;
        nyttSpill(S);
        R.gaTil("spill");
      },
      igjen(el, e, S) {
        if (S.spill && S.spill.dagens) {
          // Practice again on today's level (after midnight: home, see gammelDag).
          if (gammelDag(S.spill)) return R.gaTil("hjem");
          nyDag(S);
          return R.gaTil("spill");
        }
        if (S.spill) S.oppsett = { fart: S.spill.fart, vegger: S.spill.vegger };
        nyttSpill(S);
        R.gaTil("spill");
      },
      // From the crash card: the whole result screen after all.
      resultat(el, e, S) {
        if (S.spill && S.spill.ferdig) R.gaTil(tellerIDag(S.spill) ? "dagens" : "slutt");
      },
      pause: (el, e, S) => pause(S, S.spill.status !== "pause"),
      "fortsett-spill": (el, e, S) => pause(S, false),
      // From the pause card: a fresh snake at once (on today's level only in practice).
      ny(el, e, S) {
        const sp = S.spill;
        if (sp && sp.dagens && !sp.ovelse) return;
        // A practice run paused over midnight: home, never the new day's counted go (see gammelDag).
        if (gammelDag(sp)) return R.gaTil("hjem");
        if (sp && sp.dagens) nyDag(S);
        else nyttSpill(S);
        R.gaTil("spill");
      },
      // Today's level: the run under way, a new run, or the day's result.
      dagens: (el, e, S) => R.gaTil(apneDagens(S)),
      // Practice on today's level once the day's run is done.
      ov(el, e, S) {
        if (!S.daglig.dager[R.dag().tekst]) return R.gaTil("hjem"); // the screen is from before midnight
        const sp = dagensSpill(S);
        bytt(S, true);
        if (!sp || sp.ferdig) nyDag(S);
        R.gaTil("spill");
      },
      "del-dag"(el, e, S) {
        const d = dagDeling(S, R.dag().tekst);
        if (d) R.del(d.tittel, d.tekst, d.url, { kort: d.kort });
      },
      del(el, e, S) {
        const d = rundeDeling(S, S.spill);
        if (d) R.del(d.tittel, d.tekst, d.url, { kort: d.kort });
      },
    }),
  });

  // Today's level: the run under way (or a new one) – or the day's result once it is done.
  function apneDagens(S) {
    const d = R.dag();
    if (S.daglig.dager[d.tekst]) return "dagens";
    const sp = dagensSpill(S);
    bytt(S, true);
    if (!sp || sp.ferdig) nyDag(S);
    return "spill";
  }

  // For the tests (node:vm): the pure parts and the share texts.
  window.Slangen.spill = { deler, bytt, nyDag, nyttSpill, nyRunde, dagDeling, rundeDeling, ferdigstill };
})();
