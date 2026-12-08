/* Luringen – user interface.
   Depends on window.LURINGEN_DATA (word list), LuringenKjerne (game core), LuringenQr and
   RusjTekst (rusj/kit/tekst.js). The edition: window.LURINGEN_SPRAK ("nb" when left out) with its
   table window.LURINGEN_TEKST (src/tekst.<lang>.json), both set by scripts/bygg.mjs. Every text is
   t("the Norwegian text"), so Norwegian needs no table; scripts/sprak.mjs checks the keys. */
(function () {
  "use strict";

  const K = window.LuringenKjerne;
  const Q = window.LuringenQr;
  const DATA = window.LURINGEN_DATA;
  const NETTSIDE = !!window.LURINGEN_WEB;
  const SPRAK = window.LURINGEN_SPRAK || "nb";
  const T = window.RusjTekst.lag(SPRAK, () => [window.LURINGEN_TEKST]);
  const t = T.t;

  document.documentElement.lang = SPRAK;

  // ---------- Helpers ----------

  const $ = (sel, rot) => (rot || document).querySelector(sel);
  const $$ = (sel, rot) => Array.from((rot || document).querySelectorAll(sel));
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tall = (n) => T.tall(n);
  const vent = (ms) => new Promise((r) => setTimeout(r, ms));
  const rolig = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const iRamme = (() => {
    try {
      return window.self !== window.top;
    } catch (e) {
      return true;
    }
  })();
  const kanDeleLenke = !iRamme && /^https?:$/.test(location.protocol);
  const KODE_I_ADRESSE = /^#([0-9A-Za-z]{8}|[0-9A-Za-z]{15})$/;

  const DYR = ["🦊", "🐸", "🐼", "🐙", "🦄", "🐯", "🐧", "🦉", "🐢", "🐳"];
  const ANTALL_ORD = DATA.kategorier.reduce((sum, k) => sum + k.ord.length, 0);
  const NIVA_TEKST = [
    { navn: t("Lett"), kort: t("Luringen får kategori og et hint.") },
    { navn: t("Middels"), kort: t("Luringen får bare et hint, ikke kategorien.") },
    { navn: t("Vanskelig"), kort: t("Luringen får ingenting. Vanskeligere ord.") },
    { navn: t("Kaos"), kort: t("Luringen får et nesten-likt ord – og vet ikke at hen er luringen.") },
  ];
  const TIDER = [0, 120, 180, 300];

  // ---------- Storage (this device only) ----------

  // Each edition keeps its own (another word bank: a saved round from one is never resumed in the
  // other). The front page reads the same key to offer «Fortsett» (rusj/portal/portal.js).
  const LAGRING = SPRAK === "nb" ? "luringen.v1" : `luringen.${SPRAK}.v1`;
  function lesLagret() {
    try {
      return JSON.parse(localStorage.getItem(LAGRING) || "{}") || {};
    } catch (e) {
      return {};
    }
  }
  function lagre() {
    try {
      localStorage.setItem(
        LAGRING,
        JSON.stringify({
          navn: S.navn,
          oppsett: S.oppsett,
          lyd: S.lyd,
          nylige: S.nylige.slice(-400),
          spill: S.spill,
          gjest: S.gjest,
          laste: S.laste,
          _tid: Date.now(), // lets the front page drop «Fortsett» for a game left long ago
        }),
      );
    } catch (e) {
      /* storage can be blocked; the game works without it */
    }
  }

  // ---------- State ----------

  const S = {
    skjerm: "hjem",
    navn: new Array(10).fill(""),
    oppsett: { modus: "en", spillere: 5, luringer: 1, niva: 1, kategorier: null, tid: 180 },
    lyd: true,
    nylige: [],
    spill: null,
    gjest: null,
    // Seats a guest has seen a card for, per game code: the seat can't be changed afterwards,
    // also not by leaving and joining again with the same code.
    laste: {},
    reglerFra: "hjem",
    velgKategorier: false,
  };

  function gyldigeKategorier(liste) {
    if (!Array.isArray(liste)) return null;
    const ider = new Set(DATA.kategorier.map((k) => k.id));
    const ok = liste.filter((id) => ider.has(id));
    return ok.length ? ok : null;
  }

  function hentTilstand(lagret) {
    if (!lagret || typeof lagret !== "object") return;
    if (Array.isArray(lagret.navn)) for (let i = 0; i < 10; i++) S.navn[i] = String(lagret.navn[i] || "").slice(0, 16);
    if (lagret.oppsett && typeof lagret.oppsett === "object") {
      const o = lagret.oppsett;
      S.oppsett.modus = o.modus === "hver" ? "hver" : "en";
      S.oppsett.spillere = Math.min(K.MAKS_SPILLERE, Math.max(K.MIN_SPILLERE, Number(o.spillere) || 5));
      S.oppsett.niva = [0, 1, 2, 3].includes(o.niva) ? o.niva : 1;
      S.oppsett.luringer = Math.min(K.maksLuringer(S.oppsett.spillere), Math.max(1, Number(o.luringer) || 1));
      S.oppsett.kategorier = gyldigeKategorier(o.kategorier);
      S.oppsett.tid = TIDER.includes(o.tid) ? o.tid : 180;
    }
    S.lyd = lagret.lyd !== false;
    S.nylige = Array.isArray(lagret.nylige) ? lagret.nylige.slice(-400) : [];
    // A saved game is only restored if it still matches the current word list.
    if (lagret.spill && lagret.spill.datahash === DATA.hash && lagret.spill.r) S.spill = lagret.spill;
    // (A game saved before the counting came, already past its first reveal, is never counted.)
    if (S.spill && !S.spill.talt && (S.spill.runde > 1 || S.spill.utfall)) S.spill.talt = true;
    if (lagret.gjest && lagret.gjest.datahash === DATA.hash) S.gjest = lagret.gjest;
    if (lagret.laste && typeof lagret.laste === "object") {
      for (const [k, v] of Object.entries(lagret.laste).slice(-30)) if (Number.isInteger(v)) S.laste[k] = v;
    }
    if (lagret.skjerm && SKJERMER[lagret.skjerm]) S.skjerm = lagret.skjerm;
  }

  // ---------- Anonymous counting ----------
  // On the website the sender from the kit is on the page (/felles/stat.js, rusj/kit/stat.js). It
  // gets one of two words from here – "start" when a game starts, "ferdig" when the first round of
  // that game reaches its reveal – and nothing else: no names, no words, no codes. The sender adds
  // the game's id (the page's own, «luringen» in every edition) and decides whether anything is
  // sent at all: never with Do Not Track, Global Privacy Control or data saving switched on.
  function tell(hendelse) {
    try {
      if (window.RusjStat && typeof window.RusjStat.hendelse === "function") window.RusjStat.hendelse(hendelse);
    } catch (e) {
      /* counting never breaks the game */
    }
  }

  const navn = (i) => (S.navn[i] || "").trim() || t("Spiller {n}", { n: i + 1 });
  const plassNavn = (i) => t("Plass {n}", { n: i + 1 });

  // ---------- Sound (synthesised, no files) ----------

  const Lyd = (() => {
    let ctx = null;
    let hoved = null;
    function sikre() {
      if (!S.lyd) return null;
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          hoved = ctx.createGain();
          hoved.gain.value = 0.55;
          hoved.connect(ctx.destination);
        }
        if (ctx.state === "suspended") ctx.resume();
        return ctx;
      } catch (e) {
        return null;
      }
    }
    function tone(frekvens, start, varighet, type, styrke, tilFrekvens) {
      const c = sikre();
      if (!c) return;
      const t0 = c.currentTime + start;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(frekvens, t0);
      if (tilFrekvens) o.frequency.exponentialRampToValueAtTime(tilFrekvens, t0 + varighet);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(styrke || 0.2, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + varighet);
      o.connect(g).connect(hoved);
      o.start(t0);
      o.stop(t0 + varighet + 0.05);
    }
    let stoyBuffer = null;
    function stoy(start, varighet, styrke, filterFrekvens) {
      const c = sikre();
      if (!c) return;
      if (!stoyBuffer) {
        stoyBuffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
        const d = stoyBuffer.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const t0 = c.currentTime + start;
      const kilde = c.createBufferSource();
      kilde.buffer = stoyBuffer;
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = filterFrekvens || 1800;
      f.Q.value = 0.8;
      const g = c.createGain();
      g.gain.setValueAtTime(styrke || 0.3, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + varighet);
      kilde.connect(f).connect(g).connect(hoved);
      kilde.start(t0);
      kilde.stop(t0 + varighet + 0.05);
    }
    return {
      lasOpp: sikre,
      klikk: () => tone(720, 0, 0.06, "triangle", 0.12),
      snu: () => {
        tone(300, 0, 0.14, "triangle", 0.16, 620);
        stoy(0, 0.08, 0.08, 3000);
      },
      tikk: () => tone(880, 0, 0.12, "square", 0.09),
      pek: () => {
        tone(196, 0, 0.35, "sawtooth", 0.18, 392);
        stoy(0, 0.25, 0.25, 900);
      },
      trommevirvel: (sekunder) => {
        let t = 0;
        let avstand = 0.07;
        while (t < sekunder) {
          stoy(t, 0.06, 0.12 + (t / sekunder) * 0.22, 1400);
          t += avstand;
          avstand = Math.max(0.035, avstand * 0.97);
        }
        stoy(sekunder, 0.9, 0.35, 5200);
        tone(98, sekunder, 0.5, "sine", 0.4, 60);
      },
      fanfare: () => {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.11, i === 3 ? 0.6 : 0.16, "square", 0.08));
        [523.25, 659.25, 783.99].forEach((f) => tone(f, 0.44, 0.6, "triangle", 0.07));
      },
      buu: () => {
        tone(392, 0, 0.32, "sawtooth", 0.1, 370);
        tone(370, 0.34, 0.32, "sawtooth", 0.1, 349);
        tone(349, 0.68, 0.7, "sawtooth", 0.1, 262);
      },
      latter: () => {
        [0, 0.13, 0.26, 0.39].forEach((t, i) => tone(520 - i * 30, t, 0.1, "square", 0.07, 680 - i * 40));
      },
      alarm: () => {
        [0, 0.22, 0.44].forEach((t) => tone(1046, t, 0.15, "square", 0.1));
      },
    };
  })();

  function vibrer(monster) {
    try {
      if (S.lyd && navigator.vibrate) navigator.vibrate(monster);
    } catch (e) {
      /* not supported */
    }
  }

  // Keep the screen awake while a game is running.
  let vekkLas = null;
  async function holdVaken() {
    try {
      if ("wakeLock" in navigator && !vekkLas && document.visibilityState === "visible") {
        vekkLas = await navigator.wakeLock.request("screen");
        vekkLas.addEventListener("release", () => {
          vekkLas = null;
        });
      }
    } catch (e) {
      vekkLas = null;
    }
  }

  // ---------- Graphics ----------

  // The letters of the game's name, drawn as strokes: [path, width]. Every name the editions use
  // ("LURINGEN", "SNYDEREN") is made from these.
  const BOKSTAVER = {
    L: ["M0 0V56H34", 34],
    U: ["M0 0V37A19 19 0 0 0 38 37V0", 38],
    R: ["M0 56V0H18A14 14 0 0 1 18 28H0M16 28L36 56", 36],
    I: ["M0 0V56", 0],
    N: ["M0 56V0L34 56V0", 34],
    G: ["M34 8A20 28 0 1 0 40 28H22", 40],
    E: ["M34 0H0V56H34M0 28H28", 34],
    S: ["M33 9C29 3 23 0 17 0C8 0 2 5 2 13C2 21 9 24 17 27C26 30 34 34 34 43C34 51 27 56 17 56C9 56 3 52 0 46", 34],
    Y: ["M0 0L18 28L36 0M18 28V56", 36],
    D: ["M0 0V56H12C28 56 36 44 36 28C36 12 28 0 12 0Z", 36],
  };
  function logoSvg() {
    const bokstaver = Array.from(t("Luringen").toLocaleUpperCase(T.lokale), (b) => BOKSTAVER[b]).filter(Boolean);
    let x = 0;
    let stier = "";
    for (const [d, bredde] of bokstaver) {
      stier += `<path transform="translate(${x} 0)" d="${d}"/>`;
      x += bredde + 22;
    }
    const b = x - 22;
    return `<svg class="logo-svg" viewBox="-9 -9 ${b + 24} 82" aria-hidden="true" focusable="false"><g class="logo-bak" transform="translate(5 7)">${stier}</g><g class="logo-for">${stier}</g></svg>`;
  }

  function maskotSvg(type) {
    type = type || "lur";
    const munn =
      type === "glad"
        ? '<path d="M42 95 Q60 116 78 95 Q60 104 42 95Z" class="m-blekk"/>'
        : type === "tatt"
          ? '<ellipse cx="60" cy="101" rx="7" ry="6.5" class="m-blekk"/>'
          : '<path d="M57 99 Q69 104 79 95" class="m-strek" stroke-width="4.5"/>';
    const svette = type === "tatt" ? '<path d="M101 34 q8 12 0 17 q-8 -5 0 -17z" class="m-svette"/>' : "";
    const pupiller =
      type === "tatt"
        ? '<circle cx="40" cy="54" r="4" class="m-blekk"/><circle cx="80" cy="54" r="4" class="m-blekk"/>'
        : '<circle cx="44" cy="56" r="5.5" class="m-blekk"/><circle cx="84" cy="56" r="5.5" class="m-blekk"/>';
    const brynV = type === "tatt" ? "M25 30 Q38 22 53 30" : "M24 32 Q37 18 53 29";
    const brynH = type === "tatt" ? "M67 30 Q82 22 95 30" : "M67 36 Q80 31 96 36";
    return `<svg class="maskot maskot-${type}" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle cx="60" cy="64" r="48" class="m-hode"/>
      <circle cx="40" cy="54" r="12.5" class="m-hvit"/><circle cx="80" cy="54" r="12.5" class="m-hvit"/>
      <g class="m-pupiller">${pupiller}</g>
      <circle cx="40" cy="54" r="15" class="m-strek" stroke-width="6"/><circle cx="80" cy="54" r="15" class="m-strek" stroke-width="6"/>
      <path d="M55 52 Q60 47 65 52" class="m-strek" stroke-width="5"/>
      <path d="${brynV}" class="m-strek" stroke-width="7"/><path d="${brynH}" class="m-strek" stroke-width="7"/>
      <ellipse cx="60" cy="74" rx="11" ry="9" class="m-nese"/>
      <path d="M60 82 C53 78 42 79 36 86 C32 90 26 90 23 86 C25 96 41 99 51 91 C55 88 58 87 60 87 C62 87 65 88 69 91 C79 99 95 96 97 86 C94 90 88 90 84 86 C78 79 67 78 60 82 Z" class="m-blekk"/>
      ${munn}${svette}
    </svg>`;
  }

  const FINGER =
    '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M13 40c-2-4-3-9-3-14 0-8 6-14 14-14s14 6 14 14c0 3-1 5-2 7"/><path d="M18.5 42c-2-5-3-10-3-16 0-4.7 3.8-8.5 8.5-8.5s8.5 3.8 8.5 8.5c0 6-2 11-4.5 15"/><path d="M24 26c0 6-1.2 11.5-4 17"/><path d="M29 28.5c0 5-1 9-3 13"/><path d="M9.5 17.5C12.5 11 17.8 7.5 24 7.5c5 0 9.4 2 12.4 5.4"/><path d="M38.6 17c1 2.5 1.6 5.4 1.6 9"/></svg>';

  const ETT_TELEFON =
    '<svg viewBox="0 0 44 30" aria-hidden="true"><rect x="15" y="2" width="14" height="26" rx="3"/><path d="M4 15h6M34 15h6M7 12l3 3-3 3M37 12l3 3-3 3"/></svg>';
  const MANGE_TELEFONER =
    '<svg viewBox="0 0 44 30" aria-hidden="true"><rect x="2" y="6" width="11" height="20" rx="2.5"/><rect x="16.5" y="2" width="11" height="20" rx="2.5"/><rect x="31" y="6" width="11" height="20" rx="2.5"/></svg>';

  const avatar = (i, storrelse) =>
    `<span class="avatar ${storrelse || ""}" style="--pf: var(--p${i + 1})" aria-hidden="true">${DYR[i]}</span>`;

  function lengdeKlasse(ord) {
    const lengste = Math.max(...String(ord).split(/\s+/).map((d) => d.length));
    if (lengste > 13 || ord.length > 20) return "ekstra-lang";
    if (lengste > 9 || ord.length > 14) return "lang";
    return "";
  }

  // ---------- Navigation ----------

  const TITLER = {
    hjem: "",
    oppsett: t("Nytt spill"),
    del: t("Send mobilen rundt"),
    kode: t("Hver sin mobil"),
    diskusjon: t("Snakk sammen"),
    pek: t("Avstemning"),
    avslor: t("Avsløring"),
    resultat: t("Resultat"),
    "bli-med": t("Bli med"),
    plass: t("Velg plass"),
    gjest: t("Ditt kort"),
    regler: t("Slik spiller du"),
  };
  const SPILLSKJERMER = ["del", "kode", "diskusjon", "pek", "avslor", "resultat"];

  let avslorNummer = 0;

  // The dock floats over the bottom of the page: tell the browser how much it covers
  // (scroll-padding-bottom on <html>, see style.css), so a control that takes focus — Tab, a
  // screen reader, a switch — is scrolled clear of it.
  let dokkVakt = null;
  let sisteDokk = null;
  const synligDokk = () => $(".skjerm:not([hidden]) .dokk");
  function maalDokk() {
    const dokk = synligDokk();
    document.documentElement.style.setProperty("--dokk-h", (dokk && getComputedStyle(dokk).position === "sticky" ? Math.round(dokk.getBoundingClientRect().height) : 0) + "px");
  }
  // The dock of what is showing now: measured, and measured again whenever it changes size.
  function folgDokk() {
    sisteDokk = synligDokk();
    maalDokk();
    if (typeof ResizeObserver === "undefined") return;
    if (!dokkVakt) dokkVakt = new ResizeObserver(maalDokk);
    dokkVakt.disconnect();
    if (sisteDokk) dokkVakt.observe(sisteDokk);
  }
  window.addEventListener("resize", maalDokk);

  function gaTil(navnet) {
    stoppTimer();
    avslorNummer++;
    lukkMappe(true); // a card that is showing goes with its screen
    lukkArk();
    const siEl = $("#si");
    if (siEl) siEl.textContent = ""; // a screen-reader message (maybe a secret) must not outlive its screen
    S.skjerm = navnet;
    if (S.spill && SPILLSKJERMER.includes(navnet)) S.spill.skjerm = navnet;
    // Only the visible screen keeps its markup, so ids are never duplicated in hidden screens.
    $$(".skjerm").forEach((el) => {
      const synlig = el.id === "s-" + navnet;
      el.hidden = !synlig;
      if (!synlig) el.innerHTML = "";
    });
    SKJERMER[navnet]();
    oppdaterTopp();
    folgDokk();
    window.scrollTo(0, 0);
    const h = $(`#s-${navnet} h1`);
    if (h) {
      h.setAttribute("tabindex", "-1");
      try {
        h.focus({ preventScroll: true });
      } catch (e) {
        h.focus();
      }
    }
    lagre();
  }

  function oppdaterTopp() {
    const hjem = S.skjerm === "hjem";
    $("#tilbake").hidden = hjem;
    // On rusj.no the home screen gets the same "‹ rusj" button as every other game.
    const portal = $("#tilportal");
    if (portal) portal.hidden = !(NETTSIDE && hjem);
    $("#topp-tittel").textContent = TITLER[S.skjerm] || "";
    $("#lydknapp").setAttribute("aria-pressed", S.lyd ? "true" : "false");
    $("#lydknapp").setAttribute("aria-label", S.lyd ? t("Skru av lyd") : t("Skru på lyd"));
  }

  function tilbake() {
    const s = S.skjerm;
    if (s === "regler") return gaTil(S.reglerFra && S.reglerFra !== "regler" ? S.reglerFra : "hjem");
    if (s === "plass") return gaTil("bli-med");
    if (s === "gjest") return gaTil(S.gjest && S.gjest.sett ? "hjem" : "plass");
    if (s === "del" || s === "kode" || s === "diskusjon" || s === "pek" || s === "avslor" || s === "resultat") return gaTil("hjem");
    return gaTil("hjem");
  }

  // ---------- Screens ----------

  function visHjem() {
    const pagaende = S.spill
      ? `<button class="knapp-2" data-h="nytt">${t("Nytt spill")}</button>`
      : S.gjest && S.gjest.plass != null
        ? `<button class="knapp-2" data-h="fortsett-gjest">${t("Tilbake til kortet ditt")}</button>`
        : "";
    $("#s-hjem").innerHTML = `
      <div class="hjem-scene">
        <div class="maskot-stor">${maskotSvg()}</div>
        <h1 class="logo" id="t-hjem"><span class="vh">${t("Luringen")}</span>${logoSvg()}</h1>
        <p class="slagord">${t("Alle får det hemmelige ordet.")}<br><em>${t("Nesten alle.")}</em></p>
      </div>
      <div class="hjem-knapper">
        ${S.spill ? `<button class="knapp" data-h="fortsett">${t("Fortsett spillet · runde {n}", { n: S.spill.runde })}</button>` : `<button class="knapp" data-h="nytt">${t("Start spill")}</button>`}
        ${pagaende}
        <button class="knapp-2" data-h="bli-med">${t("Bli med i et spill")}</button>
        <button class="lenke" data-h="regler">${t("Slik spiller du")}</button>
        ${NETTSIDE ? `<a class="lenke" href="${T.forside}">${t("Flere spill på rusj.no")}</a>` : ""}
      </div>
      <ul class="merker" aria-label="${t("Om spillet")}">
        <li><b>3–10</b> ${t("spillere")}</li>
        <li><b>${tall(ANTALL_ORD)}</b> ${t("norske ord")}</li>
        <li><b>${DATA.kategorier.length}</b> ${t("kategorier")}</li>
        <li><b>0</b> ${t("reklame")}</li>
      </ul>`;
  }

  function visOppsett() {
    const o = S.oppsett;
    const maks = K.maksLuringer(o.spillere);
    if (o.luringer > maks) o.luringer = maks;
    const alle = K.erAlleKategorier(DATA, o.kategorier);
    const valgt = new Set(alle ? [] : o.kategorier);
    const antall = K.antallOrd(DATA, o.kategorier, o.niva);
    const velgSelv = S.velgKategorier || !alle;

    const spillere = Array.from({ length: o.spillere }, (_, i) => `
      <label class="spiller">${avatar(i)}<span class="vh">${t("Navn på spiller {n}", { n: i + 1 })}</span>
        <input id="navn-${i}" data-navn="${i}" value="${esc(S.navn[i])}" placeholder="${t("Spiller {n}", { n: i + 1 })}" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="next" spellcheck="false">
      </label>`).join("");

    const nivaer = NIVA_TEKST.map((n, i) => `
      <button class="flis niva-${i}" data-h="niva" data-v="${i}" aria-pressed="${o.niva === i}">
        <span class="pips" aria-hidden="true">${[0, 1, 2, 3].map((p) => `<i class="${p <= i ? "pa" : ""}"></i>`).join("")}</span>
        <b>${n.navn}</b><span>${n.kort}</span>
      </button>`).join("");

    const kategorier = DATA.kategorier.map((k) => `
      <button class="brikke" data-h="kat" data-id="${k.id}" aria-pressed="${valgt.has(k.id)}"><span aria-hidden="true">${k.ikon}</span>${esc(k.navn)}</button>`).join("");

    $("#s-oppsett").innerHTML = `
      <h1>${t("Nytt spill")}</h1>
      <div class="seksjon">
        <h2 class="etikett">${t("Hvordan spiller dere?")}</h2>
        <div class="modusvalg">
          <button class="modus" data-h="modus" data-v="en" aria-pressed="${o.modus === "en"}">${ETT_TELEFON}<b>${t("Én mobil")}</b><span>${t("Send den rundt bordet")}</span></button>
          <button class="modus" data-h="modus" data-v="hver" aria-pressed="${o.modus === "hver"}">${MANGE_TELEFONER}<b>${t("Hver sin mobil")}</b><span>${t("Bli med med en kode")}</span></button>
        </div>
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("Spillere")}</h2>
        <div class="teller">
          <button data-h="spillere" data-d="-1" aria-label="${t("Færre spillere")}" ${o.spillere <= K.MIN_SPILLERE ? "disabled" : ""}>−</button>
          <output aria-live="off">${o.spillere} <small>${t("spillere")}</small></output>
          <button data-h="spillere" data-d="1" aria-label="${t("Flere spillere")}" ${o.spillere >= K.MAKS_SPILLERE ? "disabled" : ""}>+</button>
        </div>
        <div class="spillere">${spillere}</div>
        <p class="hjelp">${t("Skriv navn hvis dere vil – ellers heter dere Spiller 1, 2, 3 …")}</p>
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("Nivå")}</h2>
        <div class="nivaer">${nivaer}</div>
      </div>
      <div class="seksjon">
        <div class="seksjon-hode"><h2 class="etikett">${t("Kategorier")}</h2><span class="tall">${t("{n} ord i potten", { n: tall(antall) })}</span></div>
        <div class="seg" role="group" aria-label="${t("Kategorier")}">
          <button data-h="kat-alle" aria-pressed="${!velgSelv}">${t("Alle {n}", { n: DATA.kategorier.length })}</button>
          <button data-h="kat-velg" aria-pressed="${velgSelv}">${t("Velg selv")}${alle ? "" : ` (${valgt.size})`}</button>
        </div>
        ${velgSelv ? `<div class="kategorier">${kategorier}</div>${alle ? `<p class="hjelp">${t("Trykk på kategoriene dere vil ha med.")}</p>` : ""}` : ""}
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("Antall luringer")}</h2>
        <div class="seg" role="group" aria-label="${t("Antall luringer")}">
          ${[1, 2, 3].map((n) => `<button data-h="luringer" data-v="${n}" aria-pressed="${o.luringer === n}" ${n > maks ? "disabled" : ""}>${n}</button>`).join("")}
        </div>
        ${maks < 3 ? `<p class="hjelp">${maks === 1 ? t("6 spillere eller flere gir mulighet for 2 luringer.") : t("9 spillere eller flere gir mulighet for 3 luringer.")}</p>` : ""}
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("Tid til å diskutere")}</h2>
        <div class="seg" role="group" aria-label="${t("Tid til å diskutere")}">
          ${TIDER.map((s) => `<button data-h="tid" data-v="${s}" aria-pressed="${o.tid === s}">${s === 0 ? t("Av") : t("{n} min", { n: s / 60 })}</button>`).join("")}
        </div>
      </div>
      <div class="dokk">
        <button class="knapp" data-h="start">${o.modus === "hver" ? t("Lag kode og start") : t("Start runde")}</button>
      </div>`;
  }

  function oppfriskOppsett() {
    const y = window.scrollY;
    visOppsett();
    window.scrollTo(0, y);
    lagre();
  }

  const MAPPE_HJELP = "mappe-hjelp mappe-trykk"; // sprak-ok (the ids of the card's help texts)
  function mappeHtml(plass) {
    const sak = String(((S.spill && S.spill.oppsett.seed) || (S.gjest && S.gjest.oppsett.seed) || 0) % 9000 + 1000);
    // A finger holds the card; a keyboard, a screen reader or a switch shows it with one press and
    // hides it with the next (see «Dossier card»). The back is never part of the button for a
    // screen reader: what is on it is read out through #si, only while it shows.
    return `
      <button class="mappe" data-mappe="${plass}" aria-expanded="false" aria-describedby="${MAPPE_HJELP}" aria-label="${t("Sak {n}, hemmelig. Hold inne for å se kortet ditt", { n: sak })}">
        <span class="mappe-indre">
          <span class="mappe-forside" aria-hidden="true">
            <span class="mappe-fane">${t("Sak {n}", { n: sak })}</span>
            <span class="mappe-stempel">${t("Hemmelig")}</span>
            <span class="sladd" style="--b: 74%"></span>
            <span class="sladd" style="--b: 56%"></span>
            <span class="sladd" style="--b: 88%"></span>
            <span class="sladd" style="--b: 40%"></span>
            <span class="mappe-finger">${FINGER}<span>${t("Hold inne")}</span></span>
          </span>
          <span class="mappe-bakside" aria-hidden="true"></span>
        </span>
      </button>`;
  }

  // The card as a screen reader says it (the same facts as kortHtml).
  function kortTekst(kort) {
    if (kort.type === "ord") return t("Det hemmelige ordet er {ord}. Kategori: {kategori}. Ikke si ordet høyt!", { ord: kort.ord, kategori: kort.kategori.navn });
    const deler = [t("Du er luringen.")];
    if (kort.kategori) deler.push(t("Kategori: {kategori}.", { kategori: kort.kategori.navn }));
    if (kort.hint) deler.push(t("Hint: {hint}.", { hint: kort.hint }));
    if (!kort.kategori && !kort.hint) deler.push(t("Ingen hint denne gangen."));
    deler.push(t("Lytt godt, og bløff deg gjennom!"));
    return deler.join(" ");
  }

  function kortHtml(kort) {
    if (kort.type === "ord") {
      return `
        <span class="kort-etikett">${t("Det hemmelige ordet er")}</span>
        <span class="kort-ord ${lengdeKlasse(kort.ord)}" lang="${SPRAK}">${esc(kort.ord)}</span>
        <span class="kort-kat">${kort.kategori.ikon} ${esc(kort.kategori.navn)}</span>
        <span class="kort-fot">${t("Ikke si ordet høyt!")}</span>`;
    }
    const linjer = [];
    if (kort.kategori) linjer.push(`<span class="kort-linje"><b>${t("Kategori")}</b>${kort.kategori.ikon} ${esc(kort.kategori.navn)}</span>`);
    if (kort.hint) linjer.push(`<span class="kort-linje"><b>${t("Hint")}</b>${esc(kort.hint)}</span>`);
    if (!kort.kategori && !kort.hint) linjer.push(`<span class="kort-linje">${t("Ingen hint denne gangen")}</span>`);
    return `
      <span class="kort-etikett">${t("Du er")}</span>
      <span class="kort-luring">${t("Luringen")}</span>
      <span class="kort-maskot">${maskotSvg()}</span>
      <span class="kort-linjer">${linjer.join("")}</span>
      <span class="kort-fot">${t("Lytt godt, og bløff deg gjennom!")}</span>`;
  }

  function kortForPlass(plass) {
    if (S.skjerm === "gjest" && S.gjest) {
      const r = K.lagRunde(DATA, S.gjest.oppsett, S.gjest.runde);
      return K.kortFor(r, S.gjest.oppsett, plass);
    }
    return K.kortFor(S.spill.r, S.spill.oppsett, plass);
  }

  function visDel() {
    const sp = S.spill;
    const i = sp.visning.i;
    const n = sp.oppsett.spillere;
    const siste = i === n - 1;
    const prikker = Array.from(
      { length: n },
      (_, j) => `<span class="prikk ${j < i ? "ferdig" : ""} ${j === i ? "na" : ""}" style="--pf: var(--p${j + 1})"></span>`,
    ).join("");
    $("#s-del").innerHTML = `
      <div class="fremdrift" role="img" aria-label="${t("Spiller {n} av {av}", { n: i + 1, av: n })}">${prikker}</div>
      <div class="gi-til">
        <p class="etikett">${t("Gi mobilen til")}</p>
        <h1 class="spillernavn">${avatar(i, "stor")}<span>${esc(navn(i))}</span></h1>
      </div>
      ${mappeHtml(i)}
      <p class="hjelp" id="mappe-hjelp">${t("Hold inne for å se. Slipp for å skjule. Bare {navn} skal se skjermen.", { navn: esc(navn(i)) })}</p>
      <div class="dokk">
        <button class="knapp" id="neste-spiller" data-h="neste-spiller" ${sp.visning.sett ? "" : "disabled"}>
          ${siste ? t("Alle har sett – start!") : t("Ferdig – gi til {navn}", { navn: esc(navn(i + 1)) })}
        </button>
      </div>`;
  }

  function delLenke(kode) {
    return location.href.split("#")[0] + "#" + kode;
  }

  function visKode() {
    const sp = S.spill;
    const kode = sp.kode;
    const lang = kode.length > 8;
    let qr = "";
    if (kanDeleLenke) {
      try {
        qr = `<div class="qr">${Q.qrSvg(Q.lagQr(delLenke(kode), "M"), { mork: "var(--blekk)", lys: "var(--papir)", etikett: t("QR-kode som åpner spillet med koden") })}</div>`;
      } catch (e) {
        qr = "";
      }
    }
    const plasser = Array.from({ length: sp.oppsett.spillere }, (_, i) => `
      <button class="plass" data-h="vert-plass" data-v="${i}" aria-pressed="${sp.vertPlass === i}" ${sp.vertLaast && sp.vertPlass !== i ? "disabled" : ""}>${avatar(i)}<span>${i + 1} · ${esc(navn(i))}</span></button>`).join("");
    $("#s-kode").innerHTML = `
      <div class="piller"><span class="pille">${t("Runde {n}", { n: sp.runde })}</span><span class="pille">${t("{n} spillere", { n: sp.oppsett.spillere })}</span><span class="pille">${NIVA_TEKST[sp.oppsett.niva].navn}</span></div>
      <h1>${sp.runde === 1 ? t("Del koden med de andre") : t("Runde {n}: alle trykker «Neste runde»", { n: sp.runde })}</h1>
      <div class="kodekort">
        <span class="etikett">${t("Koden til spillet")}</span>
        <span class="kode ${lang ? "lang" : ""}" id="spillkode">${K.formaterKode(kode)}</span>
        ${qr}
        ${kanDeleLenke
          ? `<div class="knapprad"><button class="knapp-2 liten" data-h="kopier-kode">${t("Kopier kode")}</button><button class="knapp-2 liten" data-h="del-lenke">${t("Del lenke")}</button></div>`
          : `<button class="knapp-2 liten" data-h="kopier-kode">${t("Kopier kode")}</button>`}
      </div>
      <div class="seksjon" id="vertsplass">
        <h2 class="etikett">${t("1 · Hvilken plass har du?")}</h2>
        <div class="plasser">${plasser}</div>
      </div>
      ${sp.vertPlass != null
        ? `<div class="seksjon" id="vertskort"><h2 class="etikett">${t("2 · Se ordet ditt")}</h2>${mappeHtml(sp.vertPlass)}<p class="hjelp" id="mappe-hjelp">${t("Hold inne for å se. De andre ser sitt ord på sin egen mobil.")}</p></div>`
        : ""}
      <ol class="steg">
        <li><b>${t("De andre åpner Luringen")}</b><span>${t("og trykker «Bli med i et spill».")}</span></li>
        <li><b>${kanDeleLenke ? t("De skriver koden eller skanner QR-koden") : t("De skriver koden")}</b><span>${t("Alle må bruke samme versjon av siden.")}</span></li>
        <li><b>${t("Alle velger sin plass")}</b><span>${t("Én plass per person – samme nummer som her.")}</span></li>
      </ol>
      <div class="dokk">
        <button class="knapp" id="vert-start" data-h="til-diskusjon" ${sp.visning.sett ? "" : "disabled"}>${vertKnappTekst()}</button>
      </div>`;
  }

  function vertKnappTekst() {
    const sp = S.spill;
    if (sp.vertPlass == null) return t("Velg plassen din først");
    if (!sp.visning.sett) return t("Hold inne på kortet for å se ordet");
    return t("Alle har sett ordet – start");
  }

  // ---------- Discussion and timer ----------

  let timerId = null;
  const RING = 2 * Math.PI * 82;

  function visDiskusjon() {
    const sp = S.spill;
    const s = sp.r.starter;
    const antall = sp.oppsett.luringer;
    if (sp.tid > 0 && !sp.timer) sp.timer = { slutt: Date.now() + sp.tid * 1000, gjenstar: sp.tid * 1000, pauset: false, ferdig: false };
    const timer =
      sp.tid > 0
        ? `<div class="timer" id="timer">
            <div class="timer-ring">
              <svg viewBox="0 0 190 190" aria-hidden="true"><circle class="spor" cx="95" cy="95" r="82"/><circle class="fyll" id="timer-fyll" cx="95" cy="95" r="82" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="0"/></svg>
              <span class="timer-tid" id="timer-tid" role="timer" aria-live="off">0:00</span>
            </div>
            <div class="timer-kontroll">
              <span class="etikett">${t("Tid til å snakke")}</span>
              <button class="knapp-2 liten" data-h="timer-pause" id="timer-pause">${t("Pause")}</button>
              <button class="knapp-2 liten" data-h="timer-pluss">${t("+30 sek")}</button>
            </div>
          </div>`
        : "";
    $("#s-diskusjon").innerHTML = `
      <div class="piller">
        <span class="pille">${t("Runde {n}", { n: sp.runde })}</span>
        <span class="pille rosa">${t("1 luring blant dere|{n} luringer blant dere", { n: antall })}</span>
        <span class="pille">${NIVA_TEKST[sp.oppsett.niva].navn}</span>
      </div>
      <div class="starter">${avatar(s, "stor")}<h1>${t("{navn} starter!", { navn: esc(spillerEllerPlass(s)) })}</h1></div>
      ${timer}
      <ol class="steg">
        <li><b>${t("Si ett ord hver om det hemmelige ordet")}</b><span>${t("Gå med klokka. Ta gjerne to runder.")}</span></li>
        <li><b>${t("Ikke for tydelig, ikke for vagt")}</b><span>${t("For tydelig: luringen skjønner ordet. For vagt: du blir mistenkt.")}</span></li>
        <li><b>${t("Snakk sammen")}</b><span>${t("Hvem virket usikre? Hvem kopierte de andre?")}</span></li>
      </ol>
      ${sp.modus === "en" || sp.vertPlass != null ? `<button class="lenke" data-h="se-igjen">${t("Glemt ordet? Se kortet ditt igjen")}</button>` : ""}
      <div class="dokk">
        <button class="knapp rosa" data-h="til-pek">${t("Klare til å peke")}</button>
      </div>`;
    if (sp.timer) startTimer();
  }

  function spillerEllerPlass(i) {
    return navn(i);
  }

  function formaterTid(ms) {
    const sek = Math.ceil(ms / 1000);
    return `${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, "0")}`;
  }

  function gjenstar() {
    const t = S.spill && S.spill.timer;
    if (!t) return 0;
    return t.pauset ? t.gjenstar : Math.max(0, t.slutt - Date.now());
  }

  function tegnTimer() {
    const sp = S.spill;
    const el = $("#timer");
    if (!sp || !sp.timer || !el) return;
    const igjen = gjenstar();
    const total = Math.max(sp.tid * 1000, igjen);
    $("#timer-tid").textContent = formaterTid(igjen);
    $("#timer-fyll").setAttribute("stroke-dashoffset", (RING * (1 - igjen / total)).toFixed(1));
    el.classList.toggle("lite", igjen <= 30000);
    $("#timer-pause").textContent = sp.timer.pauset ? t("Fortsett") : t("Pause");
    if (igjen <= 0 && !sp.timer.ferdig) {
      sp.timer.ferdig = true;
      el.classList.add("ferdig");
      $("#timer-tid").textContent = t("Tid!");
      Lyd.alarm();
      vibrer([200, 100, 200, 100, 400]);
      visToast(t("Tiden er ute – tell ned og pek!"));
      lagre();
    }
  }

  function startTimer() {
    stoppTimer();
    tegnTimer();
    timerId = setInterval(tegnTimer, 250);
  }

  function stoppTimer() {
    if (timerId) clearInterval(timerId);
    timerId = null;
  }

  // ---------- Vote ----------

  function visPek() {
    const sp = S.spill;
    const n = sp.oppsett.spillere;
    const rekke = Array.from({ length: n }, (_, i) => `
      <button class="mistenkt" data-h="velg-mistenkt" data-v="${i}" aria-pressed="${sp.mistenkt === i}">
        ${avatar(i)}<span class="navn">${esc(navn(i))}</span><span class="skilt">#${String(i + 1).padStart(2, "0")}</span>
      </button>`).join("");
    const valgt = sp.mistenkt != null && sp.mistenkt >= 0;
    $("#s-pek").innerHTML = `
      <h1>${t("Tell ned og pek!")}</h1>
      <p class="ingress">${t("Alle peker samtidig på den de tror er luringen.")}</p>
      <button class="knapp-2" data-h="nedtelling">${t("3 · 2 · 1 · Pek!")}</button>
      <div class="seksjon">
        <h2 class="etikett">${t("Hvem fikk flest pekefingre?")}</h2>
        <div class="rekke">${rekke}</div>
      </div>
      <button class="lenke" data-h="ingen-enighet">${t("Uavgjort eller uenige? Da slipper luringen unna")}</button>
      <div class="dokk">
        <button class="knapp rosa" id="avslor-knapp" data-h="avslor" ${valgt ? "" : "disabled"}>
          ${valgt ? t("Avslør {navn}", { navn: esc(navn(sp.mistenkt)) }) : t("Velg en mistenkt")}
        </button>
      </div>`;
  }

  async function nedtelling() {
    const el = $("#nedtelling");
    const mitt = avslorNummer;
    const fokus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    el.hidden = false;
    $("#app").inert = true; // nothing behind the countdown can be reached, and focus comes back after it
    // (The same pace with «reduce motion»: the numbers are also spoken, and that takes its time.)
    for (const t of ["3", "2", "1"]) {
      el.innerHTML = `<span>${t}</span>`;
      Lyd.tikk();
      vibrer(30);
      await vent(800);
    }
    el.innerHTML = `<span class="pek">${t("PEK!")}</span>`;
    Lyd.pek();
    vibrer([80, 40, 160]);
    await vent(1100);
    el.hidden = true;
    el.innerHTML = "";
    $("#app").inert = !$("#ark").hidden;
    if (fokus && mitt === avslorNummer && (!document.activeElement || document.activeElement === document.body)) fokuser(iBruk(fokus) ? fokus : finnFokus(null));
  }

  // ---------- Reveal ----------

  const erKaos = () => K.NIVAER[S.spill.oppsett.niva].luringFar === "lignende";

  function luringerHtml() {
    const sp = S.spill;
    return `<div class="luringer-rad">${sp.r.luringer.map((i) => `<div>${avatar(i, "stor")}<span>${esc(navn(i))}</span></div>`).join("")}</div>`;
  }

  async function visAvslor() {
    const sp = S.spill;
    // The first round of this game has reached its reveal: counted once (the mark is saved with
    // the game, so a reload or a later round never counts it again).
    if (!sp.talt) {
      sp.talt = true;
      tell("ferdig");
    }
    const el = $("#s-avslor");
    const mitt = avslorNummer;
    const m = sp.mistenkt;
    const flere = sp.r.luringer.length > 1;

    if (m == null || m < 0) {
      el.innerHTML = `
        <div class="spotlys">
          <h1>${t("Ingen ble tatt")}</h1>
          <div class="stempel-sted"><span class="stempel">${t("Slapp unna!")}</span></div>
        </div>
        <div class="avslor-tekst"><p>${flere ? t("Luringene var:") : t("Luringen var:")}</p>${luringerHtml()}</div>
        <div class="dokk"><button class="knapp" data-h="ferdig" data-v="luring">${t("Se resultatet")}</button></div>`;
      Lyd.latter();
      const hvem = sp.r.luringer.map((i) => navn(i)).join(" " + t("og") + " ");
      si(flere ? t("Slapp unna! Luringene var {navn}.", { navn: hvem }) : t("Slapp unna! Luringen var {navn}.", { navn: hvem }));
      return;
    }

    const erLuring = sp.r.luringer.includes(m);
    el.innerHTML = `
      <div class="spotlys">
        ${avatar(m, "gigant skjelv")}
        <h1>${flere ? t("Er {navn} en luring …?", { navn: esc(navn(m)) }) : t("Er {navn} luringen …?", { navn: esc(navn(m)) })}</h1>
        <div class="stempel-sted" id="stempel-sted"></div>
      </div>
      <div class="avslor-tekst" id="avslor-tekst"></div>
      <div class="dokk" id="avslor-dokk"></div>`;
    Lyd.trommevirvel(rolig() ? 0.6 : 2.0);
    await vent(rolig() ? 700 : 2150);
    if (mitt !== avslorNummer) return;

    $(".spotlys .avatar").classList.remove("skjelv");
    const sted = $("#stempel-sted");
    sted.innerHTML = erLuring ? `<span class="stempel">${t("Avslørt!")}</span>` : `<span class="stempel mynte">${t("Uskyldig!")}</span>`;
    el.classList.remove("risting");
    void el.offsetWidth;
    el.classList.add("risting");
    vibrer(erLuring ? [60, 30, 120] : [200]);

    const tekst = $("#avslor-tekst");
    const dokk = $("#avslor-dokk");
    if (erLuring && erKaos()) {
      Lyd.fanfare();
      tekst.innerHTML = `<p>${t("{navn} hadde ordet {ord} og ante ingenting.", { navn: esc(navn(m)), ord: `<b>${t("«{ord}»", { ord: esc(sp.r.lignende) })}</b>` })}</p>`;
      dokk.innerHTML = `<button class="knapp mynte" data-h="ferdig" data-v="gruppa">${t("Se resultatet")}</button>`;
    } else if (erLuring) {
      Lyd.fanfare();
      tekst.innerHTML = `
        <p><b>${t("Men vent …")}</b> ${flere ? t("Luringene kan fortsatt vinne!") : t("Luringen kan fortsatt vinne!")}</p>
        <p>${t("{navn} får ett forsøk på å gjette det hemmelige ordet. Si det høyt – nå.", { navn: esc(navn(m)) })}</p>`;
      dokk.innerHTML = `<button class="knapp" data-h="vis-ordet">${t("Vis det hemmelige ordet")}</button>`;
    } else {
      Lyd.buu();
      tekst.innerHTML = `<p>${flere ? t("{navn} var uskyldig. Luringene var:", { navn: esc(navn(m)) }) : t("{navn} var uskyldig. Luringen var:", { navn: esc(navn(m)) })}</p>${luringerHtml()}`;
      dokk.innerHTML = `<button class="knapp rosa" data-h="ferdig" data-v="luring">${t("Se resultatet")}</button>`;
    }
    // The moment of the round, also for the one who listens to the screen.
    si((erLuring ? t("Avslørt!") : t("Uskyldig!")) + " " + tekst.textContent.replace(/\s+/g, " ").trim());
  }

  function visOrdetForGjetting() {
    const sp = S.spill;
    $("#avslor-tekst").innerHTML = `
      <div class="ordboks">
        <span class="etikett">${t("Det hemmelige ordet var")}</span>
        <span class="kort-ord ${lengdeKlasse(sp.r.ord)}" lang="${SPRAK}">${esc(sp.r.ord)}</span>
      </div>
      <p>${t("Gjettet {navn} riktig?", { navn: esc(navn(sp.mistenkt)) })}</p>`;
    $("#avslor-dokk").innerHTML = `
      <div class="knapprad">
        <button class="knapp rosa" data-h="ferdig" data-v="luring">${t("Ja, riktig")}</button>
        <button class="knapp mynte" data-h="ferdig" data-v="gruppa">${t("Nei, feil")}</button>
      </div>`;
    Lyd.snu();
    si(t("Det hemmelige ordet var {ord}. Gjettet {navn} riktig?", { ord: sp.r.ord, navn: navn(sp.mistenkt) }));
  }

  function ferdigRunde(luringVant) {
    const sp = S.spill;
    const pluss = K.poengForRunde(sp.oppsett.spillere, sp.r.luringer, luringVant);
    sp.poeng = sp.poeng.map((p, i) => p + pluss[i]);
    sp.utfall = { luringVant, pluss };
    gaTil("resultat");
    if (luringVant) {
      Lyd.latter();
      konfetti(["--luring", "--lilla", "--papir"]);
    } else {
      Lyd.fanfare();
      konfetti(["--lampe", "--mynte", "--luring", "--himmel", "--papir"]);
    }
  }

  function visResultat() {
    const sp = S.spill;
    if (!sp.utfall) return gaTil("diskusjon");
    const { luringVant, pluss } = sp.utfall;
    const flere = sp.r.luringer.length > 1;
    const rekkefolge = sp.poeng.map((p, i) => i).sort((a, b) => sp.poeng[b] - sp.poeng[a] || a - b);
    const ekstra = [];
    if (erKaos()) ekstra.push(`<span class="liten">${flere ? t("Luringene hadde ordet «{ord}».", { ord: esc(sp.r.lignende) }) : t("Luringen hadde ordet «{ord}».", { ord: esc(sp.r.lignende) })}</span>`);
    else if (["hint", "bare-hint"].includes(K.NIVAER[sp.oppsett.niva].luringFar)) ekstra.push(`<span class="liten">${t("Hintet var «{hint}».", { hint: esc(sp.r.hint) })}</span>`);
    $("#s-resultat").innerHTML = `
      <div class="banner ${luringVant ? "luringen" : "gruppa"}">
        ${maskotSvg(luringVant ? "glad" : "tatt")}
        <h1>${luringVant ? (flere ? t("Luringene lurte dere!") : t("Luringen lurte dere!")) : flere ? t("Dere tok luringene!") : t("Dere tok luringen!")}</h1>
      </div>
      <div class="fakta">
        <div class="fakta-rad"><span class="etikett">${t("Ordet var")}</span><strong lang="${SPRAK}">${esc(sp.r.ord)}</strong><span class="liten">${sp.r.kategori.ikon} ${esc(sp.r.kategori.navn)}</span></div>
        <div class="fakta-rad"><span class="etikett">${flere ? t("Luringene var") : t("Luringen var")}</span>
          <span class="navnerad">${sp.r.luringer.map((i) => `<span>${avatar(i)}${esc(navn(i))}</span>`).join("")}</span>
          ${ekstra.join("")}
        </div>
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("Poeng etter {n} runde|Poeng etter {n} runder", { n: sp.runde })}</h2>
        <ol class="poengliste">
          ${rekkefolge.map((i) => `<li>${avatar(i)}<span class="navn">${esc(navn(i))}</span>${pluss[i] ? `<span class="pluss ${sp.r.luringer.includes(i) ? "rosa" : ""}">+${pluss[i]}</span>` : ""}<span class="sum">${sp.poeng[i]}</span></li>`).join("")}
        </ol>
        <p class="hjelp">${t("Gruppa vinner: +1 hver. Luringen vinner: +2.")}</p>
      </div>
      <div class="lenkerad">
        <button class="lenke" data-h="endre-oppsett">${t("Endre oppsett")}</button>
        <button class="lenke" data-h="nullstill">${t("Nullstill poengene")}</button>
        <button class="lenke" data-h="avslutt-spill">${t("Avslutt spillet")}</button>
      </div>
      <div class="dokk">
        <button class="knapp" data-h="ny-runde">${t("Ny runde")}</button>
      </div>`;
  }

  // ---------- Join with a code ----------

  const KODEFEIL = {
    tom: t("Skriv inn koden først."),
    kort: t("Koden er for kort. Den har 8 tegn (eller 15 hvis dere har valgt kategorier)."),
    lang: t("Koden er for lang. Den har 8 tegn (eller 15 hvis dere har valgt kategorier)."),
    ugyldig: t("Koden stemmer ikke. Sjekk at den er skrevet riktig."),
    sjekksum: t("Koden stemmer ikke. Sjekk skrivefeil – og at dere bruker samme versjon av siden (last inn på nytt)."),
    versjon: t("Koden er fra en nyere versjon av spillet. Last inn siden på nytt."),
  };

  function visBliMed(forhand) {
    $("#s-bli-med").innerHTML = `
      <h1>${t("Bli med i et spill")}</h1>
      <p class="ingress">${t("Skriv koden fra mobilen til den som startet spillet.")}</p>
      <form id="kodeskjema" class="seksjon" autocomplete="off" novalidate>
        <label class="vh" for="kodefelt">${t("Spillkode")}</label>
        <input class="kodefelt" id="kodefelt" name="kode" inputmode="text" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="22" placeholder="ABCD-1234" value="${esc(forhand || "")}">
        <p class="feil" id="kodefeil" role="alert"></p>
        <div class="dokk"><button class="knapp" type="submit">${t("Bli med")}</button></div>
      </form>`;
  }

  function sendKode() {
    const felt = $("#kodefelt");
    const svar = K.lesKode(felt.value, DATA);
    if (!svar.ok) {
      $("#kodefeil").textContent = KODEFEIL[svar.feil] || KODEFEIL.ugyldig;
      felt.classList.remove("risting");
      void felt.offsetWidth;
      felt.classList.add("risting");
      vibrer(120);
      return;
    }
    const laast = S.laste[svar.kode];
    S.gjest = { kode: svar.kode, oppsett: svar.oppsett, runde: 1, plass: laast != null ? laast : null, sett: laast != null, datahash: DATA.hash };
    holdVaken();
    gaTil(laast != null ? "gjest" : "plass");
  }

  function visPlass() {
    const g = S.gjest;
    if (!g) return gaTil("bli-med");
    if (g.sett && g.plass != null) return gaTil("gjest"); // seat locked once the card was seen
    const o = g.oppsett;
    const kat = o.kategorier ? t("{n} kategori|{n} kategorier", { n: o.kategorier.length }) : t("Alle kategorier");
    $("#s-plass").innerHTML = `
      <h1>${t("Hvilken plass er din?")}</h1>
      <p class="ingress">${t("Velg samme plass som verten har gitt deg. Plassen låses når du har sett kortet ditt.")}</p>
      <div class="piller"><span class="pille">${t("{n} spillere", { n: o.spillere })}</span><span class="pille">${NIVA_TEKST[o.niva].navn}</span><span class="pille">${kat}</span><span class="pille rosa">${t("1 luring|{n} luringer", { n: o.luringer })}</span></div>
      <div class="plasser">${Array.from({ length: o.spillere }, (_, i) => `<button class="plass" data-h="gjest-plass" data-v="${i}" aria-pressed="${g.plass === i}">${avatar(i)}<span>${plassNavn(i)}</span></button>`).join("")}</div>`;
  }

  function visGjest() {
    const g = S.gjest;
    if (!g || g.plass == null) return gaTil("plass");
    const r = K.lagRunde(DATA, g.oppsett, g.runde);
    $("#s-gjest").innerHTML = `
      <div class="piller"><span class="pille">${t("Runde {n}", { n: g.runde })}</span><span class="pille">${NIVA_TEKST[g.oppsett.niva].navn}</span></div>
      <div class="gi-til"><p class="etikett">${t("Du er")}</p><h1 class="spillernavn">${avatar(g.plass, "stor")}<span>${plassNavn(g.plass)}</span></h1></div>
      ${mappeHtml(g.plass)}
      <p class="hjelp" id="mappe-hjelp">${t("Hold inne for å se. {navn} begynner å si ord. Verten styrer pekingen og avsløringen.", { navn: esc(plassNavn(r.starter)) })}</p>
      <div class="rundevelger" aria-label="${t("Velg runde")}">
        <button data-h="gjest-runde" data-d="-1" aria-label="${t("Forrige runde")}" ${g.runde <= 1 ? "disabled" : ""}>−</button>
        <span>${t("Runde {n}", { n: g.runde })}</span>
        <button data-h="gjest-runde" data-d="1" aria-label="${t("Neste runde")}">+</button>
      </div>
      <button class="lenke" data-h="forlat">${t("Forlat spillet")}</button>
      <div class="dokk">
        <button class="knapp" data-h="gjest-runde" data-d="1">${t("Neste runde")}</button>
      </div>`;
  }

  // ---------- Rules ----------

  function visRegler() {
    $("#s-regler").innerHTML = `
      <h1>${t("Slik spiller du")}</h1>
      <ol class="steg">
        <li><b>${t("Alle får samme hemmelige ord")}</b><span>${t("Bortsett fra luringen. Hen må late som hen vet det.")}</span></li>
        <li><b>${t("Si ett ord hver")}</b><span>${t("Vis at du kan ordet uten å avsløre det for luringen.")}</span></li>
        <li><b>${t("Snakk sammen, tell ned og pek")}</b><span>${t("Den som får flest pekefingre, blir avslørt.")}</span></li>
        <li><b>${t("Luringen får en siste sjanse")}</b><span>${t("Blir luringen tatt, kan hen fortsatt vinne ved å gjette ordet.")}</span></li>
      </ol>
      <div class="seksjon">
        <h2 class="etikett">${t("Poeng")}</h2>
        <p class="ingress">${t("Gruppa vinner: +1 til hver. Luringen vinner: +2 til hver luring.")}</p>
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("Nivåene")}</h2>
        <div class="regel-nivaer">
          ${NIVA_TEKST.map((n) => `<div><b>${n.navn}</b><p>${n.kort}</p></div>`).join("")}
        </div>
      </div>
      <div class="seksjon">
        <h2 class="etikett">${t("To måter å spille på")}</h2>
        <div class="regel-nivaer">
          <div><b>${t("Én mobil")}</b><p>${t("Send mobilen rundt. Hver person holder inne for å se sitt kort.")}</p></div>
          <div><b>${t("Hver sin mobil")}</b><p>${t("Én starter spillet og får en kode. De andre trykker «Bli med», skriver koden og velger plass. Det trengs ingen innlogging, og ingenting sendes over nettet – koden inneholder alt.")}</p></div>
        </div>
      </div>
      <p class="personvern">${t("Luringen har ingen reklame og ingen innlogging. Navn og innstillinger lagres bare på denne enheten.")}</p>
      <div class="dokk"><button class="knapp" data-h="nytt">${t("Start et spill")}</button></div>`;
  }

  const SKJERMER = {
    hjem: visHjem,
    oppsett: visOppsett,
    del: visDel,
    kode: visKode,
    diskusjon: visDiskusjon,
    pek: visPek,
    avslor: visAvslor,
    resultat: visResultat,
    "bli-med": () => visBliMed(""),
    plass: visPlass,
    gjest: visGjest,
    regler: visRegler,
  };

  // ---------- Game flow ----------

  function startSpill() {
    const o = S.oppsett;
    // A game already in progress means we came here through «Endre oppsett»: keep the points
    // (new players start at 0). A fresh start goes through «Nytt spill», which asks first.
    const gamle = S.spill && Array.isArray(S.spill.poeng) ? S.spill.poeng : null;
    const forrige = S.spill;
    const oppsett = {
      spillere: o.spillere,
      luringer: Math.min(o.luringer, K.maksLuringer(o.spillere)),
      niva: o.niva,
      kategorier: K.erAlleKategorier(DATA, o.kategorier) ? null : o.kategorier.slice(),
      seed: K.nyttFro(window.crypto),
    };
    S.spill = {
      modus: o.modus,
      oppsett,
      tid: o.tid,
      runde: 0,
      posisjon: -1,
      poeng: Array.from({ length: o.spillere }, (_, i) => (gamle && gamle[i]) || 0),
      vertPlass: null,
      kode: o.modus === "hver" ? K.lagKode(oppsett, DATA) : null,
      datahash: DATA.hash,
      // The first reveal of this game was counted (see tell). «Endre oppsett» is the same game.
      talt: !!(forrige && forrige.talt),
    };
    if (!forrige) tell("start");
    holdVaken();
    nyRunde();
  }

  function nyRunde() {
    const sp = S.spill;
    sp.runde++;
    let r;
    if (sp.modus === "en") {
      r = K.lagRunde(DATA, sp.oppsett, sp.runde, { posisjon: sp.posisjon + 1, unnga: new Set(S.nylige) });
      S.nylige.push(r.nokkel);
      if (S.nylige.length > 400) S.nylige.splice(0, S.nylige.length - 400);
    } else {
      r = K.lagRunde(DATA, sp.oppsett, sp.runde);
    }
    sp.posisjon = r.posisjon;
    sp.r = r;
    sp.visning = { i: 0, sett: false };
    sp.mistenkt = null;
    sp.utfall = null;
    sp.timer = null;
    gaTil(sp.modus === "en" ? "del" : "kode");
  }

  // ---------- Dossier card: hold to reveal ----------
  // A finger holds the card to see its back and lets go to hide it, so the word never stays on the
  // table. Everything that is not a finger — Enter or Space, the press of a screen reader, a
  // switch or voice control — shows the card with one press and hides it with the next: no
  // holding and no timing. A card shown that way is also hidden by Escape, when focus leaves it,
  // and by a press anywhere else.
  // While the back shows, what is on it is a line in #si: the player's own screen reader reads
  // it, and it is taken out the moment the card is hidden. It is never part of the button.
  // (The same behaviour as the hold-to-reveal card in rusj/kit/rusj.js.)

  let apenMappe = null;
  let apnetTid = 0;
  let apenMed = ""; // "hold": a finger is on it · "trykk": shown until the next press
  let hemmeligLinje = null; // the card's text in #si, while it shows
  let mappePeker = null; // the pointer that went down on a card: { id, tid, brukt }
  let mappeSlipp = -1e9; // when it was lifted: the click that follows belongs to it
  let mappeTast = -1e9; // when a key press on a card was handled: likewise
  const SKJUL_HINT = t("Trykk en gang til for å skjule kortet.");

  // A line for the screen reader in #si. varig: it stays until the caller removes it.
  function si(tekst, varig) {
    const el = $("#si");
    if (!el || !tekst) return null;
    const p = document.createElement("p");
    p.textContent = tekst;
    el.appendChild(p);
    while (el.children.length > 8) el.firstElementChild.remove();
    if (!varig) setTimeout(() => p.remove(), Math.min(15000, 4000 + 70 * tekst.length));
    return p;
  }

  function apneMappe(m, med) {
    if (apenMappe) return;
    const plass = Number(m.dataset.mappe);
    const kort = kortForPlass(plass);
    const bak = m.querySelector(".mappe-bakside");
    bak.className = "mappe-bakside" + (kort.type === "luring" ? " luring" : "");
    bak.innerHTML = kortHtml(kort);
    m.classList.add("apen");
    m.setAttribute("aria-expanded", "true");
    apenMappe = m;
    apenMed = med === "trykk" ? "trykk" : "hold";
    hemmeligLinje = si(kortTekst(kort) + (apenMed === "trykk" ? " " + SKJUL_HINT : ""), true);
    // Seeing a card (even a quick peek) locks the seat: no going back to look at other seats.
    if (S.skjerm === "gjest" && S.gjest && S.gjest.plass != null && !S.gjest.sett) {
      S.gjest.sett = true;
      S.laste[S.gjest.kode] = S.gjest.plass;
      lagre();
    }
    if (S.skjerm === "kode" && S.spill && S.spill.vertPlass != null && !S.spill.vertLaast && !m.closest("#ark")) {
      S.spill.vertLaast = true; // the host's seat is fixed for the rest of the game
      lagre();
    }
    // Shown with a press, it counts as seen whenever it is hidden; held, after a moment's look.
    apnetTid = apenMed === "trykk" ? -1e9 : performance.now();
    Lyd.snu();
    vibrer(15);
  }

  // stille: only hide it (the screen or the sheet it is on is going away).
  function lukkMappe(stille) {
    const m = apenMappe;
    if (!m) return;
    apenMappe = null;
    apenMed = "";
    m.classList.remove("apen");
    m.setAttribute("aria-expanded", "false");
    if (hemmeligLinje) hemmeligLinje.remove();
    hemmeligLinje = null;
    const holdt = performance.now() - apnetTid;
    setTimeout(() => {
      if (!m.classList.contains("apen")) {
        const bak = m.querySelector(".mappe-bakside");
        if (bak) {
          bak.innerHTML = "";
          bak.className = "mappe-bakside";
        }
      }
    }, 450);
    if (stille === true) return;
    if (holdt < 350) {
      visToast(t("Hold litt lenger for å lese"));
      return;
    }
    if ((S.skjerm === "del" || S.skjerm === "kode") && S.spill && !S.spill.visning.sett && !m.closest("#ark")) {
      S.spill.visning.sett = true;
      const knapp = $("#neste-spiller") || $("#vert-start");
      if (knapp) {
        if (knapp.id === "vert-start") knapp.textContent = vertKnappTekst();
        knapp.disabled = false;
        knapp.classList.add("pop");
      }
      lagre();
    }
  }

  // One press (a key, or a click that no finger made): show the card, or hide it again.
  function veksleMappe(m) {
    if (apenMappe === m) {
      lukkMappe();
      return;
    }
    if (apenMappe) lukkMappe();
    if (!m.isConnected) return;
    apneMappe(m, "trykk");
    if (apenMappe === m && document.activeElement !== m) m.focus({ preventScroll: true }); // so that leaving it hides it
  }

  // A press from a screen reader comes as pointer events too, but without a finger's size
  // (VoiceOver on iOS: no width or height; on Android a finger's size may itself be reported as
  // nothing, so nothing is concluded there).
  const kunstigPeker = (e) => e.width === 0 && e.height === 0 && !/Android/i.test(navigator.userAgent || "");

  document.addEventListener("pointerdown", (e) => {
    Lyd.lasOpp();
    const m = e.target.closest(".mappe");
    if (!m || kunstigPeker(e)) return; // (a screen reader's press: the click that follows does it)
    e.preventDefault();
    // A card that was shown with a press: a finger on a card hides it, and that is all this touch
    // does (its click must not show the card again).
    const vist = !!apenMappe && apenMed === "trykk";
    if (vist) lukkMappe();
    mappePeker = { id: e.pointerId, tid: e.timeStamp, brukt: vist };
    if (vist || !m.isConnected) return;
    try {
      m.setPointerCapture(e.pointerId);
    } catch (feil) {
      /* not all pointers can be captured */
    }
    apneMappe(m, "hold");
  });
  ["pointerup", "pointercancel"].forEach((t) =>
    document.addEventListener(t, (e) => {
      const p = mappePeker && mappePeker.id === e.pointerId ? mappePeker : null;
      if (p) {
        mappePeker = null;
        mappeSlipp = performance.now();
      }
      // Down and up in the same instant is no finger: assistive technology pressed the card. It
      // stays shown until the next press. Otherwise, as always: letting go hides the card.
      if (p && !p.brukt && t === "pointerup" && apenMappe && apenMed === "hold" && e.timeStamp - p.tid < 3) {
        apenMed = "trykk";
        apnetTid = -1e9;
        si(SKJUL_HINT);
        if (document.activeElement !== apenMappe) apenMappe.focus({ preventScroll: true });
      } else if (apenMed === "hold") lukkMappe();
    }),
  );
  window.addEventListener("blur", () => lukkMappe());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) lukkMappe();
    else if (S.spill || S.gjest) holdVaken();
  });
  document.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".mappe")) e.preventDefault();
  });
  document.addEventListener("keydown", (e) => {
    // Escape hides a card that is showing; otherwise it closes the sheet.
    if (e.key === "Escape" && apenMappe) {
      e.preventDefault();
      lukkMappe();
    } else if (e.key === "Escape" && !$("#ark").hidden) lukkArk();
    // Enter or Space on a card: one press shows it, the next hides it. However long the key is
    // held makes no difference (and the browser's own click for the key is not wanted).
    if ((e.key === " " || e.key === "Enter") && e.target.classList && e.target.classList.contains("mappe")) {
      e.preventDefault();
      mappeTast = performance.now();
      if (!e.repeat) veksleMappe(e.target);
    }
  });
  document.addEventListener("keyup", (e) => {
    if ((e.key === " " || e.key === "Enter") && e.target.classList && e.target.classList.contains("mappe")) {
      e.preventDefault();
      mappeTast = performance.now();
    }
  });
  // A click on a card that no finger made — a screen reader's double tap, a switch, voice control:
  // the same as a key press. (A finger's hold or tap ends in a click too: that one belongs to the
  // pointer and is left alone.) A press anywhere else hides a card that was shown with a press,
  // before the press does its own thing.
  document.addEventListener(
    "click",
    (e) => {
      const m = e.target.closest ? e.target.closest(".mappe") : null;
      if (!m) {
        if (apenMappe && apenMed === "trykk") lukkMappe();
        return;
      }
      const na = performance.now();
      if (mappePeker || na - mappeSlipp < 500 || na - mappeTast < 100) return;
      veksleMappe(m);
    },
    true,
  );
  // Focus left a card that was shown with a press: hide it.
  document.addEventListener("focusout", (e) => {
    const m = apenMappe;
    if (!m || apenMed !== "trykk" || e.target !== m) return;
    setTimeout(() => {
      if (apenMappe === m && apenMed === "trykk" && document.activeElement !== m) lukkMappe();
    }, 0);
  });

  // ---------- Sheet, confirm, toast ----------

  let arkSvar = null;
  let arkFokus = null; // where focus was when the sheet opened: it goes back there

  // The sheet is a modal dialog: focus moves into it (to its heading, so a screen reader reads
  // that first), Tab stays inside, and the page behind is out of reach for everyone while it is
  // open (inert: TalkBack does not stop at aria-modal).
  function apneArk(html) {
    const aktiv = document.activeElement;
    if (aktiv && aktiv !== document.body && !aktiv.closest("#ark")) arkFokus = { el: aktiv, nokkel: fokusNokkel(aktiv) };
    if (apenMappe && apenMappe.closest("#ark")) lukkMappe(true); // a card in the sheet that is being replaced
    $("#ark-innhold").innerHTML = html;
    $("#ark").hidden = false;
    $("#app").inert = true;
    const forste = $("#ark-innhold h2") || $("#ark-innhold button, #ark-innhold input");
    if (forste) {
      if (forste.tagName === "H2") forste.setAttribute("tabindex", "-1");
      forste.focus({ preventScroll: true });
    }
  }

  function lukkArk() {
    const ark = $("#ark");
    if (!ark || ark.hidden) return;
    if (apenMappe && apenMappe.closest("#ark")) lukkMappe(true); // a card in the sheet goes with it
    ark.hidden = true;
    $("#ark-innhold").innerHTML = "";
    $("#app").inert = false;
    const husk = arkFokus;
    arkFokus = null;
    if (husk) fokuser(iBruk(husk.el) ? husk.el : finnFokus(husk.nokkel));
    if (arkSvar) {
      const svar = arkSvar;
      arkSvar = null;
      svar(false);
    }
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || $("#ark").hidden) return;
    const fokuserbare = $$("#ark-innhold button:not([disabled]), #ark-innhold a[href], #ark-innhold input:not([disabled])").filter((el) => el.offsetParent !== null);
    if (!fokuserbare.length) return;
    const forste = fokuserbare[0];
    const siste = fokuserbare[fokuserbare.length - 1];
    if (!$("#ark-innhold").contains(document.activeElement)) {
      e.preventDefault();
      forste.focus();
    } else if (e.shiftKey && (document.activeElement === forste || document.activeElement.tagName === "H2")) {
      e.preventDefault();
      siste.focus();
    } else if (!e.shiftKey && document.activeElement === siste) {
      e.preventDefault();
      forste.focus();
    }
  });

  // ---------- Focus that survives ----------
  // A redraw replaces the control that had focus, and the browser then drops focus to <body>: a
  // screen-reader user is thrown to the top of the page, a keyboard user tabs from the start.
  // Focus is put back: on the same control when it is still there, else on another of its kind
  // (the other half of a stepper), else on the heading of what is showing. Only when focus was in
  // the screen and a change took it away — never when it was put down on purpose.

  let sistFokus = null; // { el, nokkel }: the control that last had focus in a screen or the sheet
  const iBruk = (el) => !!el && el.isConnected && !el.disabled && !el.closest("[inert], [hidden]");
  function fokuser(el) {
    if (!el) return;
    try {
      if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    } catch (e) {
      /* ignore */
    }
  }
  // What finds the same control again after a redraw: [exact selector, the action alone].
  function fokusNokkel(el) {
    if (!el || !el.closest || !el.closest(".skjerm, #ark-innhold")) return null;
    if (el.id) return ["#" + CSS.escape(el.id), ""];
    const d = el.dataset || {};
    if (d.h == null) return [d.mappe != null ? `[data-mappe="${CSS.escape(d.mappe)}"]` : "", ""];
    const h = `[data-h="${CSS.escape(d.h)}"]`;
    return [h + ["v", "id", "d"].filter((k) => d[k] != null).map((k) => `[data-${k}="${CSS.escape(d[k])}"]`).join(""), h];
  }
  function finnFokus(nokkel) {
    const rot = $("#ark").hidden ? $(".skjerm:not([hidden])") : $("#ark-innhold");
    if (!rot || rot.closest("[inert]")) return null;
    let mal = null;
    for (const sel of nokkel || []) if (!mal && sel) mal = $$(sel, rot).find(iBruk) || null;
    return mal || rot.querySelector("h1, h2") || rot;
  }
  function reddFokus() {
    const a = document.activeElement;
    if (a && a !== document.body && iBruk(a)) return;
    const f = sistFokus;
    if (!f || iBruk(f.el) || !$("#nedtelling").hidden) return;
    fokuser(finnFokus(f.nokkel));
  }
  document.addEventListener(
    "focusin",
    (e) => {
      const nokkel = fokusNokkel(e.target);
      sistFokus = nokkel ? { el: e.target, nokkel } : null;
    },
    true,
  );
  document.addEventListener(
    "focusout",
    (e) => {
      // Put down on purpose (blur(), a tap beside the buttons): nothing to give back later. Looked
      // at a moment after, because a control that is being removed loses focus the same way —
      // and that is the loss to mend.
      const el = e.target;
      if (e.relatedTarget) return;
      setTimeout(() => {
        if (sistFokus && sistFokus.el === el && iBruk(el)) sistFokus = null;
      }, 0);
    },
    true,
  );
  if (typeof MutationObserver !== "undefined") {
    // Every change in a screen or the sheet: give focus back if the change took it, and follow
    // the dock if the screen was drawn again.
    const vakt = new MutationObserver(() => {
      reddFokus();
      if (synligDokk() !== sisteDokk) folgDokk();
    });
    for (const rot of [$("#hoved"), $("#ark-innhold")]) if (rot) vakt.observe(rot, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
  }

  function bekreft(tittel, tekst, ja, nei) {
    return new Promise((resolve) => {
      apneArk(`
        <h2 id="ark-tittel">${esc(tittel)}</h2>
        <p class="ingress">${esc(tekst)}</p>
        <div class="knapprad">
          <button class="knapp-2" data-h="ark-svar" data-v="nei">${esc(nei || t("Avbryt"))}</button>
          <button class="knapp rosa" data-h="ark-svar" data-v="ja">${esc(ja || t("Ja"))}</button>
        </div>`);
      arkSvar = resolve;
    });
  }

  function seIgjen() {
    const sp = S.spill;
    if (sp.modus === "hver") {
      apneArk(`<h2 id="ark-tittel">${t("Ditt kort")}</h2>${mappeHtml(sp.vertPlass)}<p class="hjelp" id="mappe-hjelp">${t("Hold inne for å se.")}</p><button class="knapp-2" data-h="lukk-ark">${t("Lukk")}</button>`);
      return;
    }
    apneArk(`
      <h2 id="ark-tittel">${t("Hvem vil se kortet sitt?")}</h2>
      <p class="ingress">${t("Bare den som velges, skal se på skjermen.")}</p>
      <div class="plasser">${Array.from({ length: sp.oppsett.spillere }, (_, i) => `<button class="plass" data-h="se-igjen-velg" data-v="${i}">${avatar(i)}<span>${esc(navn(i))}</span></button>`).join("")}</div>
      <button class="knapp-2" data-h="lukk-ark">${t("Lukk")}</button>`);
  }

  // A toast stays long enough to be read: 2.2 s for a word or two, longer for a sentence (about
  // 70 ms a character), at most 8 s. It is for the eye; a screen reader gets the text through #si.
  let toastId = null;
  function visToast(tekst) {
    const t = $("#toast");
    t.textContent = tekst;
    t.classList.add("vis");
    clearTimeout(toastId);
    toastId = setTimeout(() => t.classList.remove("vis"), Math.min(8000, Math.max(2200, 1500 + 70 * String(tekst).length)));
    si(tekst);
  }

  async function kopier(tekst) {
    try {
      await navigator.clipboard.writeText(tekst);
      visToast(t("Kopiert!"));
    } catch (e) {
      const el = $("#spillkode");
      if (el) {
        const omrade = document.createRange();
        omrade.selectNodeContents(el);
        const valg = window.getSelection();
        valg.removeAllRanges();
        valg.addRange(omrade);
      }
      visToast(t("Marker og kopier koden"));
    }
  }

  // ---------- Confetti ----------

  function konfetti(fargeTokens) {
    if (rolig()) return;
    const lerret = $("#konfetti");
    const ctx = lerret.getContext && lerret.getContext("2d");
    if (!ctx) return;
    const stil = getComputedStyle(document.documentElement);
    const farger = fargeTokens.map((t) => stil.getPropertyValue(t).trim()).filter(Boolean);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const b = window.innerWidth;
    const h = window.innerHeight;
    lerret.width = b * dpr;
    lerret.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const biter = Array.from({ length: 150 }, () => ({
      x: b / 2 + (Math.random() - 0.5) * 80,
      y: h * 0.32,
      vx: (Math.random() - 0.5) * 13,
      vy: -Math.random() * 13 - 5,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
      w: 6 + Math.random() * 7,
      h: 9 + Math.random() * 9,
      f: farger[Math.floor(Math.random() * farger.length)],
    }));
    const start = performance.now();
    function ramme(na) {
      const t = na - start;
      ctx.clearRect(0, 0, b, h);
      for (const p of biter) {
        p.vy += 0.32;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - t / 3200);
        ctx.fillStyle = p.f;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
        ctx.restore();
      }
      if (t < 3200) requestAnimationFrame(ramme);
      else ctx.clearRect(0, 0, b, h);
    }
    requestAnimationFrame(ramme);
  }

  // ---------- Actions ----------

  const H = {
    hjem: () => gaTil("hjem"),
    tilbake: () => tilbake(),
    lyd: () => {
      S.lyd = !S.lyd;
      oppdaterTopp();
      lagre();
      if (S.lyd) Lyd.klikk();
    },
    nytt: async () => {
      if (S.spill) {
        const ok = await bekreft(t("Starte nytt spill?"), t("Poengene i spillet som pågår, slettes. Navn og innstillinger beholdes."), t("Nytt spill"), t("Avbryt"));
        if (!ok) return;
        S.spill = null;
        lagre();
      }
      gaTil("oppsett");
    },
    "bli-med": () => gaTil("bli-med"),
    regler: () => {
      S.reglerFra = S.skjerm;
      gaTil("regler");
    },
    fortsett: () => gaTil(S.spill.skjerm || (S.spill.modus === "en" ? "del" : "kode")),
    "fortsett-gjest": () => gaTil("gjest"),
    modus: (el) => {
      S.oppsett.modus = el.dataset.v === "hver" ? "hver" : "en";
      oppfriskOppsett();
    },
    spillere: (el) => {
      const o = S.oppsett;
      o.spillere = Math.min(K.MAKS_SPILLERE, Math.max(K.MIN_SPILLERE, o.spillere + Number(el.dataset.d)));
      o.luringer = Math.min(o.luringer, K.maksLuringer(o.spillere));
      oppfriskOppsett();
      si(t("{n} spillere", { n: o.spillere })); // (the number on the screen is drawn anew, so it says nothing by itself)
    },
    niva: (el) => {
      S.oppsett.niva = Number(el.dataset.v);
      oppfriskOppsett();
    },
    "kat-alle": () => {
      S.oppsett.kategorier = null;
      S.velgKategorier = false;
      oppfriskOppsett();
    },
    "kat-velg": () => {
      S.velgKategorier = true;
      oppfriskOppsett();
    },
    kat: (el) => {
      const o = S.oppsett;
      const sett = new Set(K.erAlleKategorier(DATA, o.kategorier) ? [] : o.kategorier);
      if (sett.has(el.dataset.id)) sett.delete(el.dataset.id);
      else sett.add(el.dataset.id);
      o.kategorier = sett.size && sett.size < DATA.kategorier.length ? DATA.kategorier.map((k) => k.id).filter((id) => sett.has(id)) : null;
      oppfriskOppsett();
    },
    luringer: (el) => {
      S.oppsett.luringer = Number(el.dataset.v);
      oppfriskOppsett();
    },
    tid: (el) => {
      S.oppsett.tid = Number(el.dataset.v);
      oppfriskOppsett();
    },
    start: () => startSpill(),
    "neste-spiller": () => {
      const sp = S.spill;
      if (!sp.visning.sett) return;
      if (sp.visning.i < sp.oppsett.spillere - 1) {
        sp.visning = { i: sp.visning.i + 1, sett: false };
        gaTil("del");
      } else {
        gaTil("diskusjon");
      }
    },
    "vert-plass": (el) => {
      const ny = Number(el.dataset.v);
      if (S.spill.vertLaast && S.spill.vertPlass !== ny) return visToast(t("Plassen er låst når du har sett kortet"));
      if (S.spill.vertPlass !== ny) S.spill.visning.sett = false;
      S.spill.vertPlass = ny;
      visKode();
      const kort = $("#vertskort");
      if (kort) kort.scrollIntoView({ behavior: rolig() ? "auto" : "smooth", block: "center" });
      lagre();
    },
    "kopier-kode": () => kopier(K.formaterKode(S.spill.kode)),
    "del-lenke": async () => {
      const lenke = delLenke(S.spill.kode);
      if (navigator.share) {
        try {
          await navigator.share({ title: t("Luringen"), text: t("Bli med i Luringen! Koden er {kode}", { kode: K.formaterKode(S.spill.kode) }), url: lenke });
          return;
        } catch (e) {
          if (e && e.name === "AbortError") return;
        }
      }
      kopier(lenke);
    },
    "til-diskusjon": () => gaTil("diskusjon"),
    "timer-pause": () => {
      const t = S.spill.timer;
      if (!t || t.ferdig) return;
      if (t.pauset) {
        t.slutt = Date.now() + t.gjenstar;
        t.pauset = false;
      } else {
        t.gjenstar = Math.max(0, t.slutt - Date.now());
        t.pauset = true;
      }
      tegnTimer();
      lagre();
    },
    "timer-pluss": () => {
      const t = S.spill.timer;
      if (!t) return;
      if (t.ferdig) {
        t.ferdig = false;
        t.slutt = Date.now() + 30000;
        t.pauset = false;
        $("#timer").classList.remove("ferdig");
      } else if (t.pauset) t.gjenstar += 30000;
      else t.slutt += 30000;
      tegnTimer();
      lagre();
    },
    "se-igjen": () => seIgjen(),
    "se-igjen-velg": (el) => {
      const i = Number(el.dataset.v);
      apneArk(`<h2 id="ark-tittel">${esc(navn(i))}</h2>${mappeHtml(i)}<p class="hjelp" id="mappe-hjelp">${t("Hold inne for å se.")}</p><button class="knapp-2" data-h="lukk-ark">${t("Lukk")}</button>`);
    },
    "lukk-ark": () => lukkArk(),
    "ark-svar": (el) => {
      const svar = arkSvar;
      arkSvar = null;
      lukkArk();
      if (svar) svar(el.dataset.v === "ja");
    },
    "til-pek": () => gaTil("pek"),
    nedtelling: () => nedtelling(),
    "velg-mistenkt": (el) => {
      const sp = S.spill;
      const i = Number(el.dataset.v);
      sp.mistenkt = sp.mistenkt === i ? null : i;
      $$(".mistenkt").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === sp.mistenkt)));
      const knapp = $("#avslor-knapp");
      knapp.disabled = sp.mistenkt == null;
      knapp.textContent = sp.mistenkt == null ? t("Velg en mistenkt") : t("Avslør {navn}", { navn: navn(sp.mistenkt) });
      Lyd.klikk();
      lagre();
    },
    avslor: () => {
      if (S.spill.mistenkt == null) return;
      gaTil("avslor");
    },
    "ingen-enighet": async () => {
      const ok = await bekreft(t("Slipper luringen unna?"), t("Hvis dere ikke blir enige, vinner luringen runden."), t("Ja, avslør"), t("Pek en gang til"));
      if (!ok) return;
      S.spill.mistenkt = -1;
      gaTil("avslor");
    },
    "vis-ordet": () => visOrdetForGjetting(),
    ferdig: (el) => ferdigRunde(el.dataset.v === "luring"),
    "ny-runde": () => nyRunde(),
    "endre-oppsett": () => gaTil("oppsett"),
    nullstill: async () => {
      const ok = await bekreft(t("Nullstille poengene?"), t("Alle poeng i dette spillet settes til 0."), t("Nullstill"), t("Avbryt"));
      if (!ok) return;
      S.spill.poeng = S.spill.poeng.map(() => 0);
      gaTil("resultat");
    },
    "avslutt-spill": async () => {
      const ok = await bekreft(t("Avslutte spillet?"), t("Runden og poengene slettes. Navn og innstillinger beholdes."), t("Avslutt"), t("Avbryt"));
      if (!ok) return;
      S.spill = null;
      gaTil("oppsett");
    },
    "gjest-plass": (el) => {
      const g = S.gjest;
      if (g.sett && g.plass != null && g.plass !== Number(el.dataset.v)) return visToast(t("Plassen er låst når du har sett kortet"));
      g.plass = Number(el.dataset.v);
      gaTil("gjest");
    },
    "gjest-runde": (el) => {
      const g = S.gjest;
      g.runde = Math.max(1, g.runde + Number(el.dataset.d));
      gaTil("gjest");
    },
    forlat: async () => {
      const ok = await bekreft(t("Forlate spillet?"), t("Du kan bli med igjen med samme kode."), t("Forlat"), t("Bli"));
      if (!ok) return;
      S.gjest = null;
      gaTil("hjem");
    },
  };

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-h]");
    if (!el || el.disabled) return;
    const handling = H[el.dataset.h];
    if (!handling) return;
    if (el.dataset.h !== "velg-mistenkt") Lyd.klikk();
    handling(el, e);
  });

  document.addEventListener("click", (e) => {
    if (e.target.id === "ark") lukkArk();
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.navn != null) {
      S.navn[Number(el.dataset.navn)] = el.value.slice(0, 16);
      lagre();
    }
    if (el.id === "kodefelt") {
      const for_ = el.value;
      const ren = K.normaliserKode(for_);
      const pen = K.formaterKode(ren);
      if (pen !== for_) {
        el.value = pen;
        el.setSelectionRange(pen.length, pen.length);
      }
      $("#kodefeil").textContent = "";
    }
  });

  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if (e.key === "Enter" && el.dataset && el.dataset.navn != null) {
      e.preventDefault();
      const neste = $(`#navn-${Number(el.dataset.navn) + 1}`);
      if (neste) neste.focus();
      else el.blur();
    }
  });

  document.addEventListener("submit", (e) => {
    if (e.target.id === "kodeskjema") {
      e.preventDefault();
      sendKode();
    }
  });

  // ---------- Start ----------

  function apneFraAdresse() {
    const treff = KODE_I_ADRESSE.exec(location.hash || "");
    if (!treff) return false;
    gaTil("bli-med");
    visBliMed(K.formaterKode(treff[1]));
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {
      /* not allowed in every frame */
    }
    return true;
  }

  function start(varmData) {
    hentTilstand(lesLagret());
    if (varmData && varmData.tilstand) hentTilstand(varmData.tilstand);
    if (apneFraAdresse()) return;
    let skjerm = S.skjerm;
    if (SPILLSKJERMER.includes(skjerm) && !S.spill) skjerm = "hjem";
    if ((skjerm === "gjest" || skjerm === "plass") && !S.gjest) skjerm = "hjem";
    if (skjerm === "avslor") skjerm = "pek";
    gaTil(skjerm);
  }

  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === "function") {
    try {
      hot.snapshot(() => ({ tilstand: { navn: S.navn, oppsett: S.oppsett, lyd: S.lyd, nylige: S.nylige, spill: S.spill, gjest: S.gjest, skjerm: S.skjerm } }));
    } catch (e) {
      /* optional */
    }
  }
  if (hot && typeof hot.ready === "function") hot.ready(start);
  else start((hot && hot.data) || {});

  window.addEventListener("hashchange", apneFraAdresse);

  if (NETTSIDE && "serviceWorker" in navigator && location.protocol === "https:" && !iRamme) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
})();
