/* rusj/kit/nettsvar.js — «førstemann til svaret» on the net (R.nettSvar): everyone sees the same
   card on their own phone and types what it is. The first with the right answer gets the most points.

   Loaded (after nett.js, before the game) only on the pages of games with "nettsvar": true in
   spill.json (they also have "nett": true). A game calls it once and spreads what it gets into
   Rusj.start:

     const NS = R.nett && R.nettSvar ? R.nettSvar({
       id: "bableren",                   names this phone's list of seen cards
       oppsett: (S) => ({…}),            the host's setup for the room (≤ 512 bytes)
       oppsettTekst: (o) => "…",         one line in the waiting room
       les: (o) => ({ kort, tid, … }),   the setup as every phone reads it: number of cards, seconds
                                         per card, and what trekk needs. Must take any rubbish.
       trekk: (sp, nr, { brukt, sett }) => {…},  card number nr for the room, from this phone's own
                                         list, or null: { s: the answer, … }. brukt(s): already in
                                         this match; sett(s): seen online on this phone lately
       kort: (c) => {…} | null,          checks and cleans a card from the room (it is data from
                                         another phone): an object with s (and x: other answers that count),
                                         or null
       svar: (tekst, kort, l) => "riktig" | "nesten" | "kortet" | "feil",
       andre: () => ["…"],               every answer in this phone's list (optional): a text that is
                                         exactly another answer is never taken for a slip of this one
                                         («Gambia» for «Zambia»). Checked before sending only
       kortHtml: (kort, { vist, hint }) => html,
       klar: ["…", "…"],                 how to play, two or three short lines
       felt: "…", plass: "…",            the field's label and placeholder
       ingen: "…",                       the heading when nobody had it
       hint: (kort) => "…",              the hint, read aloud when it comes (after half the time)
       kortTekst: (kort) => "…",         the card in one line, in the list at the end
     }) : null;
     R.start({ …, nett: NS && NS.nett, skjermer: { …, ...(NS && NS.skjermer) }, handlinger: …,
               skjema: …, felt: … })

   The card itself travels in the move that puts it on the table, so phones with an older or newer
   card list – or another edition – always show the same card (no «waves» to keep, as in Brevduen).

   Moves:
     { k: nr, c: card }   card number nr is on the table (from anyone, when nr is the next one)
     { g: nr, t }         a right answer, at most 60 signs; every phone checks it again. The order in
                          the room's list is the order of the answers: no clock decides who was first.
                          (A wrong answer never leaves the phone.)
     { gi: nr }           this seat does not know
     { ut: nr }           the time is out. Every phone runs its own clock from the moment the card came
                          in; the clock only decides when a phone SENDS, a move in the list ends the card
     { klar: nr }         this seat has read the answer
     { slutt: nr }        on to the results, after the last card
   A card is over when everyone still in has answered or given up, or with { ut }. The next card comes
   when everyone is ready, or after a short while. Nobody leads: the phones that are awake take it in
   turn by seat, each a little later than the one before, so a phone that went quiet stops nobody.

   Friends level: the answer is in the room's list while the others think, so a modified phone could
   read it. The screens never show it early. */
(function () {
  "use strict";
  const R = window.Rusj;
  if (!R) return;
  const esc = R.esc;

  const MAKS_TEGN = 60;
  const POENG = [5, 4, 3]; // the first three; everyone after them gets the last number below
  const POENG_RESTEN = 2;
  const KLAR_MS = 6000; // before the first card: time to read how it is played
  const FASIT_MS = 12000; // the answer stays this long when not everyone taps «Neste kort»
  const SLINGRING_MS = 1500; // after the time is out: an answer on its way still gets in
  const TUR_MS = 1200; // between the phones that could send the same move
  const IGJEN_MS = 4000; // still owed this long after it was sent: again
  const TAK = 1960; // the room takes 2000 moves; only a phone gone wrong gets here
  const HUSK = 600; // answers this phone remembers from the net, so a new match has new cards

  // ---------- Is it the right answer? (pure; the same on every phone) ----------

  const normaliser = (tekst) =>
    String(tekst || "")
      .toLocaleLowerCase("nb")
      .replace(/['’`´]/g, "")
      .replace(/[æøå]/g, (c) => ({ æ: "\u0001", ø: "\u0002", å: "\u0003" })[c])
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[\u0001-\u0003]/g, (c) => ({ "\u0001": "æ", "\u0002": "ø", "\u0003": "å" })[c])
      .replace(/[^a-z0-9æøå ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const tett = (t) => t.replace(/ /g, "");
  // æ, ø and å written another way (aa, ae, oe, or plain letters): both sides are folded the same.
  const bretta = (t) => t.replace(/[æå]/g, "a").replace(/ø/g, "o").replace(/aa|ae/g, "a").replace(/oe/g, "o");
  const ARTIKKEL = { nb: /^(en|ei|et|ett|den|det|de) /, en: /^(a|an|the) /, da: /^(en|et|den|det|de) / };
  // The same word with another ending («katta» and «katten»): only when the rest is exactly alike.
  const ENDELSE = { nb: /(ene|ane|en|et|er|ar|a|e)$/, en: /(es|s)$/, da: /(erne|ene|en|et|er|e)$/ };
  const rot = (tekst, l) =>
    normaliser(tekst)
      .replace(ARTIKKEL[l] || ARTIKKEL.nb, "")
      .split(" ")
      .map((o) => (o.length > 4 ? o.replace(ENDELSE[l] || ENDELSE.nb, "") : o))
      .join("");
  // Numbers as words, for answers that are a number (valg.tall): «tolv» is «12», «20 km» «20 kilometer».
  const TALL = {
    nb: { null: 0, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, sju: 7, syv: 7, åtte: 8, ni: 9, ti: 10, elleve: 11, tolv: 12 },
    en: { zero: 0, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 },
    da: { nul: 0, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9, ti: 10, elleve: 11, tolv: 12 },
  };
  function tallet(tekst, l) {
    const ord = normaliser(tekst).split(" ");
    const t = TALL[l] || TALL.nb;
    if ((ARTIKKEL[l] || ARTIKKEL.nb).test(normaliser(tekst)) && !/\d/.test(tekst)) return null; // («et tre» is no number)
    const n = ord.map((o) => (/^\d+$/.test(o) ? Number(o) : Object.prototype.hasOwnProperty.call(t, o) ? t[o] : null)).filter((x) => x != null);
    return ord.length <= 3 && n.length === 1 ? n[0] : null;
  }
  function avstand(a, b) {
    let forrige = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const rad = [i];
      for (let j = 1; j <= b.length; j++) rad[j] = Math.min(forrige[j] + 1, rad[j - 1] + 1, forrige[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      forrige = rad;
    }
    return forrige[b.length];
  }
  function former(tekst, l) {
    const t = normaliser(tekst);
    const u = t.replace(ARTIKKEL[l] || ARTIKKEL.nb, "");
    const f = [tett(t), tett(u)];
    return l === "en" ? f : [...f, bretta(tett(t)), bretta(tett(u))];
  }
  // Compared form by form (as written, without the article, and the two folded).
  const naermest = (a, b) => a.reduce((d, x, i) => Math.min(d, avstand(x, b[i])), Infinity);
  // Typing errors let through, by the length of the answer: none in a short word, one in five letters
  // in a long one.
  const slingring = (n) => (n <= 4 ? 0 : n <= 9 ? 1 : Math.min(6, Math.floor(n / 5)));
  // valg.tall: a short answer with a number in it is about the number, and a number is never «nearly».
  // valg.kort: the text on the card, when it looks like the answer: typing it off is no answer.
  function sjekk(gjett, svar, l, valg = {}) {
    const a = former(gjett, l);
    const b = former(svar, l);
    if (!a[0] || !b[0]) return "feil";
    if (a[0] === b[0]) return "riktig";
    if (valg.tall && tallet(svar, l) != null) return tallet(gjett, l) === tallet(svar, l) ? "riktig" : "feil";
    const d = naermest(a, b);
    if (valg.kort) {
      const k = former(valg.kort, l);
      const dk = naermest(a, k);
      // (One letter from the answer is a slip; far from both is just wrong.)
      if (a[0] === k[0] || (d > 1 && dk < d && dk <= k[0].length / 3)) return "kortet";
    }
    const n = b[0].length;
    const tol = slingring(n);
    if (d <= tol || (n > 4 && rot(gjett, l) === rot(svar, l))) return "riktig";
    return d <= tol + Math.max(1, Math.floor(n / 5)) ? "nesten" : "feil";
  }

  // ---------- The rules (pure: start, one move, a seat that leaves) ----------

  const inne = (sp) => Array.from({ length: sp.antall }, (_, i) => i).filter((i) => !sp.ute.includes(i));
  const erInne = (sp, i) => Number.isInteger(i) && i >= 0 && i < sp.antall && !sp.ute.includes(i);
  const harSvart = (sp, i) => !!sp.svar[i] || sp.ga.includes(i);
  const poengFor = (plass) => (plass < POENG.length ? POENG[plass] : POENG_RESTEN);
  const siste = (sp) => sp.nr + 1 >= sp.kort;

  function lukkKort(sp) {
    sp.fase = "fasit";
    sp.klare = [];
    const rekke = Object.keys(sp.svar)
      .map(Number)
      .sort((a, b) => sp.svar[a].plass - sp.svar[b].plass);
    sp.logg.push({ k: sp.k, forst: rekke.length ? rekke[0] : -1, riktige: rekke.length });
  }
  function sjekkFerdig(sp) {
    if (sp.ferdig) return;
    const med = inne(sp);
    if (med.length < 2) {
      sp.ferdig = true;
      return;
    }
    if (sp.fase === "gjett" && med.every((i) => harSvart(sp, i))) lukkKort(sp);
    else if (sp.fase === "fasit" && siste(sp) && med.every((i) => sp.klare.includes(i))) sp.ferdig = true;
  }
  const alleKlare = (sp) => sp.fase === "fasit" && inne(sp).every((i) => sp.klare.includes(i));

  // Plays one move. Returns what happened, or null when the move does not fit (the same everywhere).
  function spillTrekk(g, sp, t, sete, n) {
    if (sp.ferdig || !t || typeof t !== "object" || Array.isArray(t) || !erInne(sp, sete)) return null;
    if (Number.isInteger(n) && n >= TAK) {
      sp.ferdig = true;
      sp.kuttet = true;
      return "slutt";
    }
    if ("k" in t) {
      if (sp.fase === "gjett" || t.k !== sp.nr + 1 || t.k >= sp.kort) return null;
      let k = null;
      try {
        k = t.c && typeof t.c === "object" ? g.kort(t.c) : null;
      } catch (e) {
        k = null;
      }
      if (!k || !k.s) return null;
      Object.assign(sp, { nr: t.k, fase: "gjett", k, svar: {}, ga: [], klare: [] });
      return "kort";
    }
    if ("g" in t) {
      if (t.g !== sp.nr || sp.fase !== "gjett" || harSvart(sp, sete) || typeof t.t !== "string") return null;
      if (g.svar(R.nett.tekst(t.t, MAKS_TEGN), sp.k, sp.l) !== "riktig") return null;
      const plass = Object.keys(sp.svar).length;
      sp.svar[sete] = { plass, p: poengFor(plass) };
      sp.poeng[sete] += poengFor(plass);
      sjekkFerdig(sp);
      return "riktig";
    }
    if ("gi" in t) {
      if (t.gi !== sp.nr || sp.fase !== "gjett" || harSvart(sp, sete)) return null;
      sp.ga.push(sete);
      sjekkFerdig(sp);
      return "ga";
    }
    if ("ut" in t) {
      if (t.ut !== sp.nr || sp.fase !== "gjett") return null;
      lukkKort(sp);
      return "ut";
    }
    if ("klar" in t) {
      if (t.klar !== sp.nr || sp.fase !== "fasit" || sp.klare.includes(sete)) return null;
      sp.klare.push(sete);
      sjekkFerdig(sp);
      return "klar";
    }
    if ("slutt" in t) {
      if (t.slutt !== sp.nr || sp.fase !== "fasit" || !siste(sp)) return null;
      sp.ferdig = true;
      return "slutt";
    }
    return null;
  }

  // ---------- One game's online play ----------

  function nettSvar(g) {
    const settNokkel = () => g.id + ".nettsett";
    const paNett = (sp) => !!sp && sp.modus === "nettsvar" && !!R.nett;
    const meg = () => R.nett.meg();
    const med = (sp) => erInne(sp, meg());

    // This phone's own part of the match. Kept through a reload in R.nett.hemmelig (never sent).
    let L = null;
    const nyL = () => ({ nokkel: "", t0: 0, utkast: "", linje: null, gjett: null, gi: false, klar: false, ute: false, videre: false, hint: false, neste: null, tid: [], urId: 0, igjenId: 0, hvileId: 0, sist: "", ganger: 0, uthvilt: false, feire: false });
    const nokkelFor = (sp) => `${sp.nr}:${sp.fase}`;
    const lengde = (sp) => (sp.fase === "gjett" ? sp.tid * 1000 : sp.fase === "fasit" ? FASIT_MS : KLAR_MS);
    const igjenMs = (sp) => Math.max(0, L.t0 + lengde(sp) - Date.now());

    function husk() {
      try {
        R.nett.hemmelig({ n: L.nokkel, t: L.t0, u: L.utkast, g: L.gjett, i: L.gi, k: L.klar });
      } catch (e) {
        /* a phone without storage: only a reload loses it */
      }
    }
    function hentHusket(nokkel) {
      try {
        const x = R.nett.hemmelig();
        return x && x.n === nokkel ? x : null;
      } catch (e) {
        return null;
      }
    }
    function stopp() {
      if (!L) return;
      L.tid.forEach(clearTimeout);
      L.tid = [];
      clearTimeout(L.urId);
      clearTimeout(L.igjenId);
      clearTimeout(L.hvileId);
      L.urId = L.igjenId = L.hvileId = 0;
    }
    // Is this still the match and the card a timer was set for?
    const gjelder = (naL, nokkel) => L === naL && R.S && paNett(R.S.spill) && !R.S.spill.ferdig && L.nokkel === nokkel && nokkelFor(R.S.spill) === nokkel && !(R.nett.aktiv && !R.nett.aktiv());

    // The match has moved on (a new card, the answer, a reload): the local part follows.
    function synk(S) {
      const sp = S.spill;
      if (!L || !paNett(sp)) return;
      if (sp.ferdig) return stopp();
      const nokkel = nokkelFor(sp);
      if (L.nokkel === nokkel) return;
      stopp();
      const x = hentHusket(nokkel);
      const feire = L.feire;
      L = Object.assign(nyL(), { nokkel, feire, t0: Date.now() });
      if (x) {
        if (Number.isFinite(x.t) && x.t <= L.t0) L.t0 = x.t;
        L.utkast = typeof x.u === "string" ? x.u.slice(0, MAKS_TEGN) : "";
        L.gjett = typeof x.g === "string" ? x.g : null;
        L.gi = x.i === true;
        L.klar = x.k === true;
      }
      husk();
      if (sp.fase === "gjett") huskKort(sp.k.s);
      planlegg(S);
    }

    // What this phone does by itself, and when. The first seat still in goes first.
    function planlegg(S) {
      const sp = S.spill;
      const naL = L;
      const nokkel = L.nokkel;
      L.tid.forEach(clearTimeout);
      L.tid = [];
      const om = (ms, fn) => L.tid.push(setTimeout(() => gjelder(naL, nokkel) && fn(R.S), Math.max(0, ms)));
      const rang = Math.max(0, inne(sp).indexOf(meg()));
      const igjen = igjenMs(sp);
      if (sp.fase === "gjett") {
        const tilHint = igjen - lengde(sp) / 2;
        if (tilHint <= 0) L.hint = true;
        else
          om(tilHint, (S2) => {
            L.hint = true;
            if (skriver(S2.spill)) R.si(R.t("Hint: {tekst}", { tekst: g.hint ? g.hint(S2.spill.k) : "" }));
            tegnKort(S2);
          });
        om(igjen, (S2) => {
          // Right in the field, but not sent: it counts.
          if (skriver(S2.spill)) prov(S2, L.utkast, true);
          L.ute = true;
          R.lyd.snu();
          if (S2.skjerm === "ns-kort") R.vis();
        });
        om(igjen + SLINGRING_MS + rang * TUR_MS, (S2) => {
          L.ute = L.videre = true;
          pump(S2);
        });
      } else {
        const ventet = alleKlare(sp) ? 0 : igjen;
        om(ventet + rang * TUR_MS, (S2) => {
          L.videre = true;
          pump(S2);
        });
      }
      clearTimeout(L.urId);
      ur(naL, nokkel);
    }
    function ur(naL, nokkel) {
      if (!gjelder(naL, nokkel)) return;
      tegnUr(R.S.spill);
      L.urId = setTimeout(() => ur(naL, nokkel), 250);
    }

    // The move this phone owes the room, or null.
    function skylder(sp) {
      if (!paNett(sp) || sp.ferdig || !med(sp)) return null;
      const i = meg();
      if (sp.fase === "gjett") {
        if (!harSvart(sp, i)) {
          if (L.gjett != null) return { g: sp.nr, t: L.gjett };
          if (L.gi) return { gi: sp.nr };
        }
        return L.videre ? { ut: sp.nr } : null;
      }
      if (L.videre) {
        if (sp.fase === "fasit" && siste(sp)) return { slutt: sp.nr };
        // (A phone in another edition than the room's has the wrong cards: the next seat does it.)
        if (R.sprak === sp.l) {
          if (!L.neste) L.neste = nesteKort(sp);
          if (L.neste) return { k: sp.nr + 1, c: L.neste };
        }
      }
      return sp.fase === "fasit" && L.klar && !sp.klare.includes(i) ? { klar: sp.nr } : null;
    }
    // Sends it when it can go; looks again a little later as long as something is owed (a move that
    // another one beat to its place, or that the room or the line dropped).
    function pump(S) {
      if (!L || !S || R.S !== S || !paNett(S.spill)) return;
      clearTimeout(L.igjenId);
      L.igjenId = 0;
      const t = skylder(S.spill);
      if (!t) return;
      const naL = L;
      // Twelve phones may answer at the same moment, and the room takes one move for each place: the
      // others are turned down. The second try goes at once, later ones after a pause that grows, so
      // no phone comes near the room's limit (20 messages in 10 s).
      const nokkel = JSON.stringify(t);
      if (L.sist !== nokkel) Object.assign(L, { sist: nokkel, ganger: 0 });
      if (L.hvileId) return;
      if (L.ganger >= 2 && !L.uthvilt) {
        L.hvileId = setTimeout(() => {
          if (L !== naL) return;
          L.hvileId = 0;
          L.uthvilt = true;
          pump(R.S);
        }, 120 + Math.random() * 350 * L.ganger);
        return;
      }
      const sendt = R.nett.tilkoblet() && !R.nett.venter() && R.nett.send(t);
      if (sendt) {
        L.ganger += 1;
        L.uthvilt = false;
      }
      L.igjenId = setTimeout(() => L === naL && pump(R.S), sendt ? IGJEN_MS : 1500);
    }

    // ---------- The cards this phone has seen online ----------
    const lesSett = () => {
      const x = R.les(settNokkel(), []);
      return Array.isArray(x) ? x : [];
    };
    function huskKort(s) {
      const h = R.hash(s);
      const x = lesSett().filter((y) => y !== h);
      x.push(h);
      R.skriv(settNokkel(), x.slice(-HUSK));
    }
    function nesteKort(sp) {
      const sett = new Set(lesSett());
      const brukt = new Set(sp.logg.map((x) => x.k.s));
      return g.trekk(sp, sp.nr + 1, { brukt: (s) => brukt.has(s), sett: (s) => sett.has(R.hash(s)) });
    }

    // ---------- Answering ----------
    const skriver = (sp) => sp.fase === "gjett" && med(sp) && !harSvart(sp, meg()) && L.gjett == null && !L.gi && !L.ute;
    let andre = null;
    function annet(t, k, l) {
      if (!g.andre) return false;
      const bar = (x) => tett(normaliser(x).replace(ARTIKKEL[l] || ARTIKKEL.nb, ""));
      if (!andre) andre = new Set(g.andre().map(bar));
      return ![k.s, ...(k.x || [])].map(bar).includes(bar(t)) && andre.has(bar(t));
    }
    const LINJER = {
      nesten: () => R.t("Nesten! Du er veldig nær."),
      kortet: () => R.t("Det er det som står på kortet. Hva hører du?"),
      feil: (t) => R.t("«{tekst}» var ikke riktig. Prøv igjen!", { tekst: t }),
    };
    // A try. Wrong ones stay here; a right one is owed to the room. stille: nothing said when wrong.
    function prov(S, tekst, stille) {
      const sp = S.spill;
      const t = R.nett.tekst(tekst, MAKS_TEGN);
      if (!t || !skriver(sp)) return;
      let svar = g.svar(t, sp.k, sp.l);
      if (svar === "riktig" && annet(t, sp.k, sp.l)) svar = "nesten";
      if (svar === "riktig") {
        L.gjett = t;
        husk();
        R.lyd.riktig();
        R.vibrer([30, 40, 70]);
        pump(S);
        R.vis();
        return;
      }
      if (stille) return;
      L.linje = { type: svar, tekst: (LINJER[svar] || LINJER.feil)(t) };
      R.lyd.feil();
      tegnLinje();
      // Ready for the next try: what was typed is marked, so typing replaces it.
      const felt = R.$("#ns-felt");
      if (felt) {
        felt.focus();
        if (svar !== "nesten") felt.select();
      }
    }

    // ---------- Drawing in place (the field and the keyboard are left alone) ----------
    const KLOKKER = { klar: (s) => R.t("Første kort om {n}", { n: s }), gjett: (s) => String(s), fasit: (s) => String(s) };
    function tegnUr(sp) {
      const ms = igjenMs(sp);
      const s = Math.ceil(ms / 1000);
      const el = R.$("#skjerm [data-ns-ur]");
      if (el) {
        const tekst = KLOKKER[sp.fase](s);
        if (el.textContent !== tekst) el.textContent = tekst;
        el.classList.toggle("lite", sp.fase === "gjett" && s <= 10);
      }
      const strek = R.$("#skjerm [data-ns-strek]");
      if (strek) strek.style.transform = `scaleX(${(ms / lengde(sp)).toFixed(3)})`;
    }
    function tegnLinje() {
      const el = R.$("#skjerm [data-ns-linje]");
      if (!el) return;
      el.textContent = L.linje ? L.linje.tekst : "";
      el.className = "ns-linje" + (L.linje ? " " + L.linje.type : "");
    }
    function tegnKort(S) {
      const el = R.$("#skjerm [data-ns-kort]");
      if (el && S.skjerm === "ns-kort") el.innerHTML = kortHtml(S.spill);
    }
    function tegnHvem(sp) {
      const el = R.$("#skjerm [data-ns-hvem]");
      if (el) el.innerHTML = hvemHtml(sp);
      const kl = R.$("#skjerm [data-ns-klare]");
      if (kl) kl.textContent = klareTekst(sp);
    }
    const vises = (S) => R.S === S && S.skjerm && S.skjerm !== "nett";

    // ---------- Pieces ----------
    const vistKort = (sp) => sp.fase === "fasit" || (med(sp) && (harSvart(sp, meg()) || L.gjett != null || L.gi)) || !med(sp);
    const kortHtml = (sp) => g.kortHtml(sp.k, { vist: vistKort(sp), hint: L.hint });
    // Who is done, without what they answered: a tick for right, a line for «vet ikke».
    function hvemHtml(sp) {
      return inne(sp)
        .map((i) => {
          const s = sp.svar[i];
          const tekst = s ? R.t("{navn} har det", { navn: R.navn(i) }) : sp.ga.includes(i) ? R.t("{navn} står over", { navn: R.navn(i) }) : R.t("{navn} tenker", { navn: R.navn(i) });
          return `<li class="${s ? "ok" : sp.ga.includes(i) ? "ga" : ""}"><span class="vh">${esc(tekst)}</span>${R.avatar(i)}<span class="ns-merke" aria-hidden="true">${s ? "+" + s.p : sp.ga.includes(i) ? "–" : "…"}</span></li>`;
        })
        .join("");
    }
    const klareTekst = (sp) => {
      const alle = inne(sp);
      return R.t("{n} av {av} er klare", { n: alle.filter((i) => sp.klare.includes(i)).length, av: alle.length });
    };
    const topp = (sp) =>
      `<div class="ns-topp"><div class="ns-strek" aria-hidden="true"><i data-ns-strek></i></div><p class="ns-ur" data-ns-ur role="timer" aria-live="off">${esc(KLOKKER[sp.fase](Math.ceil(igjenMs(sp) / 1000)))}</p></div>`;
    const kortTittel = (sp) => R.t("Kort {n} av {av}", { n: sp.nr + 1, av: sp.kort });
    const tittel = (S) => (S.spill && S.spill.nr >= 0 ? kortTittel(S.spill) : null);
    const rader = (sp) => inne(sp).map((i) => ({ i, poeng: sp.poeng[i], pluss: sp.fase === "fasit" && sp.svar[i] ? sp.svar[i].p : 0 }));
    const vinnere = (sp) => {
      const r = rader(sp);
      const best = Math.max(0, ...r.map((x) => x.poeng));
      return best > 0 ? r.filter((x) => x.poeng === best).map((x) => x.i) : [];
    };
    const avslutt = () => R.ui.lenke(R.t("Avslutt"), "avslutt");
    const plassTekst = (p) => (p === 0 ? R.t("Du var først!") : R.t("Riktig!"));

    const skjermer = {
      // Before the first card.
      "ns-klar": {
        tilbake: "hjem",
        vis(S) {
          synk(S);
          const sp = S.spill;
          return `
            <div class="ns-klar">
              ${R.figur()}
              <h1 id="skjerm-tittel">${esc(R.t("Gjør dere klare!"))}</h1>
              <ol class="ns-slik">${g.klar.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
              <p class="ns-start" data-ns-ur role="timer" aria-live="off">${esc(KLOKKER.klar(Math.ceil(igjenMs(sp) / 1000)))}</p>
            </div>
            ${R.ui.dokk(R.ui.lenkerad(avslutt()))}`;
        },
        inn: () => R.holdVaken(),
      },

      // A card on the table: the field while I think, then the answer while the others do.
      "ns-kort": {
        tittel,
        tilbake: "hjem",
        vis(S) {
          synk(S);
          const sp = S.spill;
          const mitt = sp.svar[meg()];
          let under;
          if (skriver(sp)) {
            under = `
              <form class="ns-skjema" data-skjema="ns-svar" autocomplete="off" novalidate>
                <label class="vh" for="ns-felt">${esc(g.felt)}</label>
                <input class="tekstfelt" id="ns-felt" data-felt="ns-felt" maxlength="${MAKS_TEGN}" enterkeyhint="send" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${esc(g.plass)}" value="${esc(L.utkast)}">
                <button class="knapp" type="submit" id="ns-send">${esc(R.t("Svar"))}</button>
              </form>
              <p class="ns-linje${L.linje ? " " + L.linje.type : ""}" data-ns-linje aria-live="polite">${L.linje ? esc(L.linje.tekst) : ""}</p>`;
          } else {
            const [h, p] = mitt
              ? [plassTekst(mitt.plass), "+" + R.flertall(mitt.p, "poeng", "poeng")]
              : L.gjett != null
                ? [R.t("Riktig!"), R.t("Sender svaret ditt …")]
                : L.gi || sp.ga.includes(meg())
                  ? [R.t("Du står over"), R.t("Nytt kort snart")]
                  : [R.t("Tiden er ute!"), ""];
            under = `<div class="ns-ferdig${mitt || L.gjett != null ? " ok" : ""}" role="status"><b>${esc(h)}</b>${p ? `<span>${esc(p)}</span>` : ""}</div>`;
          }
          return `
            ${topp(sp)}
            <h1 class="vh" id="skjerm-tittel">${esc(g.felt)}</h1>
            <div data-ns-kort>${kortHtml(sp)}</div>
            ${under}
            <ul class="ns-hvem" data-ns-hvem aria-label="${esc(R.t("Hvem er ferdige?"))}">${hvemHtml(sp)}</ul>
            ${R.ui.lenkerad(skriver(sp) ? R.ui.lenke(R.t("Vet ikke"), "ns-gi") : "", avslutt())}`;
        },
        inn(S) {
          R.holdVaken();
          // (A keyboard on the table: straight into the field. On a phone the player taps it.)
          const felt = R.$("#ns-felt");
          if (felt && window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) felt.focus();
          tegnUr(S.spill);
        },
        etter: (S) => S.spill && paNett(S.spill) && L && tegnUr(S.spill),
      },

      // The answer, who had it, and the score.
      "ns-fasit": {
        tittel,
        tilbake: "hjem",
        vis(S) {
          synk(S);
          const sp = S.spill;
          const forst = sp.logg.length ? sp.logg[sp.logg.length - 1].forst : -1;
          const klar = L.klar || sp.klare.includes(meg());
          return `
            ${topp(sp)}
            <h1 class="ns-forst" id="skjerm-tittel">${esc(forst < 0 ? g.ingen : forst === meg() ? R.t("Du var først!") : R.t("{navn} var først!", { navn: R.navn(forst) }))}</h1>
            <div data-ns-kort>${kortHtml(sp)}</div>
            <section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Stillingen"))}</h2><span class="tall" data-ns-klare>${esc(klareTekst(sp))}</span></div>${R.ui.poengliste(rader(sp))}</section>
            ${R.ui.dokk(med(sp) ? R.ui.knapp(klar ? R.t("Venter på de andre …") : siste(sp) ? R.t("Til kåringen") : R.t("Neste kort"), "ns-klar", { av: klar }) : "", R.ui.lenkerad(avslutt()))}`;
        },
        etter: (S) => S.spill && paNett(S.spill) && L && tegnUr(S.spill),
      },

      "ns-slutt": {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const v = vinnere(sp);
          return `
            ${R.ui.banner({
              klasse: "aksent",
              etikett: R.flertall(sp.logg.length, "kort", "kort"),
              tittel: v.length ? R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(v.map(R.navn)), n: v.length }) : R.t("Ingen poeng denne gangen"),
              tekst: sp.kuttet ? R.t("Kampen har blitt for lang til å spilles videre på nett.") : v.length ? R.flertall(sp.poeng[v[0]], "poeng", "poeng") : "",
              stemning: v.length ? "jubel" : "",
            })}
            ${v.length ? R.ui.pall(rader(sp)) : ""}
            ${R.ui.poengliste(rader(sp).map((r) => ({ i: r.i, poeng: r.poeng })))}
            ${
              sp.logg.length
                ? `<section class="seksjon"><h2>${esc(R.t("Kortene"))}</h2><ul class="ns-logg">${sp.logg
                    .map((x) => `<li><b>${esc(x.k.s)}</b><small>${esc(g.kortTekst(x.k))}</small><span>${esc(x.forst < 0 ? R.t("Ingen") : R.navn(x.forst))}</span></li>`)
                    .join("")}</ul></section>`
                : ""
            }
            ${R.nett.sluttDokk()}`;
        },
        inn(S) {
          R.slippVaken();
          if (!L || !L.feire) return; // after a reload: the party was held already
          L.feire = false;
          if (vinnere(S.spill).length) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
        },
      },
    };

    const skjerm = (S) => {
      const sp = S.spill;
      return sp.ferdig ? "ns-slutt" : sp.fase === "gjett" ? "ns-kort" : sp.fase === "fasit" ? "ns-fasit" : "ns-klar";
    };

    let hendt = null; // what the last live move did, for etter()
    const nett = {
      min: 2,
      maks: g.maks || 12,
      oppsett: (S) => ({ ...g.oppsett(S), sprak: R.sprak }),
      oppsettTekst: (o) => g.oppsettTekst(o || {}),
      start(S, okt) {
        stopp();
        L = nyL();
        hendt = null;
        const o = okt.oppsett && typeof okt.oppsett === "object" ? okt.oppsett : {};
        const antall = R.klamp(Number(okt.antall) || 2, 2, nett.maks);
        S.spill = {
          ...g.les(o),
          modus: "nettsvar",
          l: ["nb", "en", "da"].includes(o.sprak) ? o.sprak : "nb",
          antall,
          nr: -1,
          fase: "klar",
          k: null,
          svar: {}, // seat → { plass, p }
          ga: [],
          klare: [],
          poeng: Array(antall).fill(0),
          logg: [],
          ute: [],
          ferdig: false,
        };
      },
      trekk(S, t, sete, okt) {
        const sp = S.spill;
        if (!paNett(sp)) return;
        const for_ = sp.ferdig;
        const h = spillTrekk(g, sp, t, sete, okt.n);
        if (!h || okt.gjenspill) return;
        hendt = { h, sete };
        if (sp.ferdig && !for_) L.feire = true;
      },
      // A seat that left is never waited for; its points go with it.
      borte(S, sete, okt) {
        const sp = S.spill;
        if (!paNett(sp) || !erInne(sp, sete)) return;
        sp.ute.push(sete);
        const for_ = sp.ferdig;
        sjekkFerdig(sp);
        if (okt.gjenspill) return;
        hendt = { h: "borte", sete };
        if (sp.ferdig && !for_) L.feire = true;
      },
      skjerm,
      tur: () => null, // everyone plays at once: the title says which card
      ferdig: (S) => !!S.spill && !!S.spill.ferdig,
      // After every live move, a replay, a move the room dropped, or the line coming back.
      etter(S) {
        const sp = S.spill;
        if (!paNett(sp) || !L) return;
        const h = hendt;
        hendt = null;
        const nytt = L.nokkel !== nokkelFor(sp);
        synk(S);
        if (h && !nytt && !sp.ferdig && (h.h === "klar" || h.h === "borte")) planlegg(S); // all ready, or another first seat
        pump(S);
        if (!vises(S)) return;
        if (S.skjerm !== skjerm(S)) {
          if (h && h.h === "kort") R.lyd.pop();
          else if (h && sp.fase === "fasit") R.lyd.snu();
          R.gaTil(skjerm(S));
          if (sp.fase === "fasit" && !sp.ferdig) R.si(R.t("Svaret var {svar}.", { svar: sp.k.s }));
          return;
        }
        if (!h) return;
        // My own answer landed: the page changes. Somebody else's: only the row of players.
        if (h.sete === meg() && (h.h === "riktig" || h.h === "ga")) return R.vis();
        if (h.h === "riktig") {
          R.lyd.pling();
          R.si(R.t("{navn} har det", { navn: R.navn(h.sete) }));
        }
        if (h.h === "borte" && S.skjerm !== "ns-kort") return R.vis();
        tegnHvem(sp);
      },
    };

    // A phone that slept: the timers stood still, the clock did not.
    if (typeof document !== "undefined" && document.addEventListener)
      document.addEventListener("visibilitychange", () => {
        const S = R.S;
        if (document.hidden || !S || !L || !paNett(S.spill) || S.spill.ferdig || !R.nett.aktiv()) return;
        if (L.nokkel !== nokkelFor(S.spill)) return;
        planlegg(S);
        pump(S);
      });

    return {
      nett,
      skjermer,
      paNett,
      felt: {
        "ns-felt"(S, el) {
          if (!L || !paNett(S.spill)) return;
          L.utkast = el.value;
          husk();
        },
      },
      skjema: {
        "ns-svar"(S) {
          const el = R.$("#ns-felt");
          if (el && L && paNett(S.spill)) prov(S, el.value);
        },
      },
      handlinger: {
        "ns-gi"(el, e, S) {
          if (!L || !paNett(S.spill) || !skriver(S.spill)) return;
          L.gi = true;
          husk();
          pump(S);
          R.vis();
        },
        "ns-klar"(el, e, S) {
          if (!L || !paNett(S.spill) || S.spill.fase !== "fasit" || L.klar) return;
          L.klar = true;
          husk();
          pump(S);
          R.vis();
        },
      },
    };
  }

  R.nettSvar = nettSvar;
  R.nettSvar.sjekk = sjekk;
  R.nettSvar.normaliser = normaliser;
})();
