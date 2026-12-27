/* Smilefjeset — emoji riddles.
   A card shows a few emojis; together they make a saying, a thing, a place, an animal, a job or a
   well-known traditional song. Two ways to play:
   - «Gjengen»: one shows the phone, everyone shouts. Tap who got it first (+1), or «Ingen».
   - «Alene»: guess, look at the answer, and say honestly whether you had it. A record per length.
   Hints never cost anything: first the word and letter count as boxes, then the first letters.
   Every point can be taken back («Angre») until the next card is answered.

   The rules are pure functions on window.RusjSmilefjes (test/smilefjeset.test.mjs). */
(function () {
  "use strict";

  // ---------- Rules (no kit, no DOM) ----------

  const LENGDER = [10, 20, 0]; // cards in a game; 0 = «Fritt» (until «Avslutt»)
  const MODUSER = ["gjengen", "alene"];
  const BOKSTAV = /[\p{L}\p{N}]/u;

  const M = {
    LENGDER,
    MODUSER,
    // The answer as boxes: [[{ b: "B", vis: false }, …], [", "] …]. niva 1: the boxes, niva 2: the
    // first letter of every word filled in. Anything that is not a letter or digit shows as itself.
    monster(svar, niva) {
      return String(svar)
        .split(/\s+/)
        .filter(Boolean)
        .map((ord) => {
          let forste = true;
          return Array.from(ord).map((c) => {
            if (!BOKSTAV.test(c)) return { b: c, tegn: true };
            const vis = niva >= 2 && forste;
            forste = false;
            return { b: c, vis };
          });
        });
    },
    // { ord, bokstaver } for the hint line.
    telling(svar) {
      const ord = M.monster(svar, 1);
      return { ord: ord.length, bokstaver: ord.reduce((n, o) => n + o.filter((x) => !x.tegn).length, 0) };
    },
    forbokstaver: (svar) => M.monster(svar, 2).map((o) => (o.find((x) => !x.tegn) || { b: "" }).b).filter(Boolean),
    nyttSpill(o, antall, kort) {
      const modus = MODUSER.includes(o.modus) ? o.modus : "gjengen";
      return {
        modus,
        antall: modus === "alene" ? 1 : antall,
        pakker: o.pakker.slice(),
        lengde: LENGDER.includes(o.lengde) ? o.lengde : 10,
        nr: 1, // the card on the table (a swapped card keeps its number)
        kort,
        fase: "gjett", // gjett → svar
        hint: 0,
        poeng: Array(modus === "alene" ? 1 : antall).fill(0),
        riktig: 0, // alone: cards you had
        spilt: 0, // cards answered
        angre: null,
        ferdig: false,
      };
    },
    sisteKort: (sp) => sp.lengde > 0 && sp.nr >= sp.lengde,
    // More help on the card on the table (at most two steps).
    merHint(sp) {
      if (sp.fase !== "gjett" || sp.hint >= 2) return false;
      sp.hint += 1;
      return true;
    },
    vis(sp) {
      if (sp.fase !== "gjett") return false;
      sp.fase = "svar";
      return true;
    },
    // The card is answered. hvem: a player (gjengen), true/false (alene) or -1 (nobody).
    // Returns "neste" or "ferdig". `nyttKort`: the next card.
    gjettet(sp, hvem, nyttKort) {
      if (sp.fase !== "svar") return null;
      const fikk = sp.modus === "alene" ? (hvem === true ? 0 : -1) : Number.isInteger(hvem) && hvem >= 0 && hvem < sp.antall ? hvem : -1;
      sp.angre = { kort: sp.kort, nr: sp.nr, hint: sp.hint, fikk };
      if (fikk >= 0) sp.poeng[fikk] += 1;
      if (sp.modus === "alene" && fikk === 0) sp.riktig += 1;
      sp.spilt += 1;
      if (M.sisteKort(sp)) {
        sp.ferdig = true;
        return "ferdig";
      }
      sp.nr += 1;
      sp.kort = nyttKort;
      sp.fase = "gjett";
      sp.hint = 0;
      return "neste";
    },
    // Take the last answer back: the card returns to its reveal, the point goes away.
    angre(sp) {
      const a = sp.angre;
      if (!a) return false;
      if (a.fikk >= 0) sp.poeng[a.fikk] = Math.max(0, sp.poeng[a.fikk] - 1);
      if (sp.modus === "alene" && a.fikk === 0) sp.riktig = Math.max(0, sp.riktig - 1);
      sp.spilt = Math.max(0, sp.spilt - 1);
      sp.kort = a.kort;
      sp.nr = a.nr;
      sp.hint = a.hint;
      sp.fase = "svar";
      sp.ferdig = false;
      sp.angre = null;
      return true;
    },
    rader: (sp) => sp.poeng.map((poeng, i) => ({ i, poeng })),
    vinnere(sp) {
      const topp = Math.max(0, ...sp.poeng);
      return topp > 0 ? sp.poeng.map((p, i) => (p === topp ? i : -1)).filter((i) => i >= 0) : [];
    },
  };

  // ---------- «Dagens emoji-gåte»: the day's riddle and the judge ----------
  // One riddle a day, the same for everyone in the edition, typed in with four tries. A wrong guess
  // or «Hint» uses a try and shows the next hint: the pack, then the boxes, then the first letters.

  const DAG_FORSOK = 4;
  const DAG_START = 20797; // 10 December 2026 (days since 1970): the first day of the table
  M.DAG_FORSOK = DAG_FORSOK;
  M.DAG_START = DAG_START;
  // The day's place in the edition's table (data/dagens.json: "<pack id>:<index in the pack>"). The
  // table was shuffled ONCE at launch from every riddle that existed then and is plain data now: a
  // fix to a riddle is made in place and the table is never shuffled again. The days run through
  // the table as it was at launch (DAG_LENGDE, frozen here) and then start over from its top; a day
  // before the start takes from the end. So appending to the table moves no day, ever: a riddle
  // added later is only used once a later change maps it in explicitly, for days still to come.
  const DAG_LENGDE = { nb: 309, en: 310, da: 306 };
  M.DAG_LENGDE = DAG_LENGDE;
  M.dagIndeks = (nr, lengde) => (((nr - DAG_START) % lengde) + lengde) % lengde;
  // The part of a table the days run through (a new edition gets its count above at launch).
  M.dagLengde = (sprak, tabell) => Math.min(DAG_LENGDE[sprak] || tabell.length, tabell.length);
  // The day's key in a table, or null.
  M.dagNokkel = (nr, sprak, tabell) => {
    const n = M.dagLengde(sprak, tabell);
    return n ? tabell[M.dagIndeks(nr, n)] || null : null;
  };

  // As the kit's R.normaliser (this part runs without the kit): lower case, no accents (æ, ø, å
  // kept), punctuation as spaces, single spaces.
  M.normaliser = (tekst) =>
    String(tekst || "")
      .toLocaleLowerCase("nb")
      .replace(/[æøå]/g, (c) => ({ æ: "\u0001", ø: "\u0002", å: "\u0003" })[c])
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[\u0001-\u0003]/g, (c) => ({ "\u0001": "æ", "\u0002": "ø", "\u0003": "å" })[c])
      .replace(/[^a-z0-9æøå ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  // Same word, give or take an article or an ending (as in Kunstneren): «snømann» and «snømannen»,
  // «katta» and «katten». Each edition has its own articles and endings.
  const BOYNING = {
    nb: [/^(en|ei|et|ett) /, /(ene|ane|en|et|er|ar|a|e)$/],
    en: [/^(a|an|the) /, /(es|s)$/],
    da: [/^(en|et|den|det) /, /(erne|ene|en|et|er|e)$/],
  };
  const rot = (t, sprak) => {
    const b = BOYNING[sprak] || BOYNING.nb;
    return t
      .replace(b[0], "")
      .split(" ")
      .map((o) => (o.length > 4 ? o.replace(b[1], "") : o))
      .join(" ");
  };
  function levenshtein(a, b) {
    const x = Array.from(a);
    const y = Array.from(b);
    let forrige = Array.from({ length: y.length + 1 }, (_, j) => j);
    for (let i = 1; i <= x.length; i++) {
      const rad = [i];
      for (let j = 1; j <= y.length; j++) rad[j] = Math.min(forrige[j] + 1, rad[j - 1] + 1, forrige[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      forrige = rad;
    }
    return forrige[y.length];
  }
  M.levenshtein = levenshtein;
  // Typos allowed, by the length of the answer (letters, no spaces).
  M.toleranse = (n) => (n <= 4 ? 0 : n <= 8 ? 1 : n < 18 ? 2 : 3);
  const tett = (t) => t.replace(/ /g, "");
  // nb and da: æ, ø and å typed as aa, ae and oe, or as plain letters (a keyboard without them).
  // Both sides are folded the same way: «maanen», «manen» and «månen» all become «manen».
  const BRETT = { nb: true, da: true };
  const bretta = (t) => t.replace(/æ/g, "a").replace(/ø/g, "o").replace(/å/g, "a").replace(/aa/g, "a").replace(/ae/g, "a").replace(/oe/g, "o");
  // The forms of a normalised text that are compared, pair by pair: as written, without article and
  // endings, and (nb, da) the same two folded.
  function former(t, sprak) {
    const r = rot(t, sprak);
    return BRETT[sprak] ? [t, r, bretta(t), bretta(r)] : [t, r];
  }
  // The fewest typos between two texts' forms (without spaces), or Infinity if more than `grense`.
  function naermest(fa, fb, grense = Infinity) {
    let d = Infinity;
    for (let i = 0; i < fa.length && d > 0; i++) if (Math.abs(fa[i].length - fb[i].length) <= Math.min(d - 1, grense)) d = Math.min(d, levenshtein(fa[i], fb[i]));
    return d <= grense ? d : Infinity;
  }
  // The other answers' forms, made once per list and edition.
  const ANDRE = new WeakMap();
  function andreFormer(andre, sprak) {
    const lager = ANDRE.get(andre) || {};
    ANDRE.set(andre, lager);
    if (!lager[sprak])
      lager[sprak] = andre
        .map((o) => M.normaliser(o))
        .filter(Boolean)
        .map((c) => ({ t: tett(c), f: former(c, sprak).map(tett) }));
    return lager[sprak];
  }
  // Is the typed guess the answer? Equal when normalised (also without spaces: «snø mann»), the same
  // words give or take an article or an ending, æ/ø/å written another way (nb, da), or a small typo.
  // A typo may not swallow a word: with another number of words only one letter may differ.
  // `andre`: every answer of the edition. The guess must also be strictly nearer this answer than
  // any other one – so «Ireland» is never «Iceland», nor «snøhule» «snøkule» (equally near: the
  // typos as written decide, then no).
  M.likSvar = function (gjett, svar, sprak, andre) {
    const a = M.normaliser(gjett);
    const b = M.normaliser(svar);
    if (!a || !b) return false;
    const fa = former(a, sprak);
    const fb = former(b, sprak);
    const tol = M.toleranse(tett(b).length);
    let ok = false;
    for (let i = 0; i < fa.length && !ok; i++) {
      const x = tett(fa[i]);
      const y = tett(fb[i]);
      if (Math.abs(x.length - y.length) > tol) continue; // more typos than allowed, for sure
      const d = levenshtein(x, y);
      ok = d === 0 || d <= Math.min(1, tol) || (d <= tol && fa[i].split(" ").length === fb[i].split(" ").length);
    }
    if (!ok || !andre) return ok;
    const ta = fa.map(tett);
    const e = naermest(ta, fb.map(tett));
    const t = levenshtein(tett(a), tett(b));
    for (const o of andreFormer(andre, sprak)) {
      if (o.t === tett(b)) continue; // the same answer (another riddle may share it)
      const eo = naermest(ta, o.f, e);
      if (eo < e || (eo === e && levenshtein(ta[0], o.t) <= t)) return false;
    }
    return true;
  };

  // The day's round: { dato, nr, nokkel, forsok: ["feil" | "hint" | "riktig" …], ferdig, lost }.
  M.nyDag = (dato, nr, nokkel) => ({ dato, nr, nokkel, forsok: [], ferdig: false, lost: false });
  // Hints showing: 0 none, 1 the pack, 2 the boxes, 3 the first letters (one per try used).
  M.dagHint = (d) => Math.min(3, d.forsok.length);
  // A typed guess, right or wrong → "riktig", "feil" (tries left) or "slutt" (the last try missed).
  M.dagGjett = function (d, riktig) {
    if (d.ferdig || d.forsok.length >= DAG_FORSOK) return null;
    d.forsok.push(riktig ? "riktig" : "feil");
    if (riktig) {
      d.ferdig = true;
      d.lost = true;
      return "riktig";
    }
    if (d.forsok.length >= DAG_FORSOK) {
      d.ferdig = true;
      return "slutt";
    }
    return "feil";
  };
  // «Hint» uses a try – never the last one, so there is always a guess left.
  M.dagHintTa = function (d) {
    if (d.ferdig || d.forsok.length >= DAG_FORSOK - 1) return false;
    d.forsok.push("hint");
    return true;
  };
  M.dagGiOpp = function (d) {
    if (d.ferdig) return false;
    d.ferdig = true;
    d.lost = false;
    return true;
  };
  // «2/4» when solved on the second try, «X/4» when not.
  M.dagRes = (d) => `${d.lost ? d.forsok.length : "X"}/${DAG_FORSOK}`;
  // The tries as a row for the share: ❌ a wrong guess, 💡 a hint, ✅ the right one.
  M.dagRad = (d) => d.forsok.map((f) => (f === "riktig" ? "✅" : f === "hint" ? "💡" : "❌")).join("");
  M.tomLogg = () => ({ dager: {}, rekke: 0, sistNr: 0, beste: 0 });
  // A finished round into the log: { dager: { "2026-12-10": { lost, n, f: "fhr" } }, rekke (days in a
  // row SOLVED), sistNr (the last solved day), beste }. Only the first round of a day counts.
  M.loggDag = function (logg, d) {
    if (!d.ferdig || logg.dager[d.dato]) return false;
    if (d.lost) {
      logg.rekke = logg.sistNr === d.nr - 1 ? logg.rekke + 1 : logg.sistNr === d.nr ? logg.rekke : 1;
      logg.sistNr = Math.max(logg.sistNr || 0, d.nr);
      logg.beste = Math.max(logg.beste || 0, logg.rekke);
    } else logg.rekke = 0;
    logg.dager[d.dato] = { lost: d.lost, n: d.forsok.length, f: d.forsok.map((f) => f.charAt(0)).join("") };
    const dager = Object.keys(logg.dager).sort();
    for (const k of dager.slice(0, Math.max(0, dager.length - 400))) delete logg.dager[k];
    return true;
  };
  // The streak to show on day nr: it lives until a whole day is missed.
  M.rekkeNa = (logg, nr) => (logg.sistNr >= nr - 1 ? logg.rekke || 0 : 0);

  window.RusjSmilefjes = M;

  const R = window.Rusj;
  if (!R) return; // loaded by the unit tests

  // ---------- The game ----------

  const D = window.RUSJ_DATA.gater;
  const esc = R.esc;
  const ALLE = [];
  D.pakker.forEach((p) => p.kort.forEach((k) => ALLE.push({ p: p.id, e: k.e, s: k.s })));
  const pakke = (id) => D.pakker.find((p) => p.id === id);
  const STANDARD = D.pakker.map((p) => p.id);
  const OPPSETT = () => ({ modus: "gjengen", pakker: STANDARD.slice(), lengde: 10 });
  const stokken = R.kortstokk("gater", ALLE.length);
  const pagar = (S) => !!(S.spill && !S.spill.ferdig);
  const lagretAntall = () => R.felles.navn.filter((n) => String(n || "").trim()).length;
  const navneliste = (indekser) => R.ramsOpp(indekser.map((i) => R.navn(i)));
  const vinnerTekst = (v) => (v.length > 3 ? R.t("{n} spillere vinner!", { n: v.length }) : R.t("{navn} vinner!|{navn} vinner!", { navn: navneliste(v), n: v.length }));
  const alene = (sp) => sp.modus === "alene";
  let H;
  let feire = false;

  function trekk(pakker) {
    const valgt = new Set(pakker);
    let i = stokken.neste((n) => valgt.has(ALLE[n].p));
    if (i < 0) i = stokken.neste();
    return i;
  }

  const tittel = (S) => {
    const sp = S.spill;
    if (!sp) return null;
    return sp.lengde ? R.t("Gåte {n} av {av}", { n: sp.nr, av: sp.lengde }) : R.t("Gåte {n}", { n: sp.nr });
  };

  // What a screen reader hears for the emojis: the browser reads each emoji's own name.
  const siKort = (S) => R.si(`${tittel(S)}. ${ALLE[S.spill.kort].e}`);

  function hintHtml(k, niva) {
    if (!niva) return "";
    const t = M.telling(k.s);
    const ord = M.monster(k.s, niva)
      .map((o) => `<span class="sf-ord">${o.map((x) => (x.tegn ? `<span class="sf-tegn">${esc(x.b)}</span>` : `<i class="sf-boks${x.vis ? " vis" : ""}">${x.vis ? esc(x.b) : ""}</i>`)).join("")}</span>`)
      .join("");
    const linje = niva >= 2 ? R.t("Begynner med {bokstaver}", { bokstaver: M.forbokstaver(k.s).join(" ") }) : R.t("{ord} · {bokstaver}", { ord: R.flertall(t.ord, "ord", "ord"), bokstaver: R.flertall(t.bokstaver, "bokstav", "bokstaver") });
    return `<span class="sf-hint"><span class="sf-monster" aria-hidden="true">${ord}</span><span class="sf-hintlinje">${esc(linje)}</span></span>`;
  }

  function kortet(S, kompakt) {
    const sp = S.spill;
    const k = ALLE[sp.kort];
    const p = pakke(k.p);
    const svar = sp.fase === "svar";
    return R.ui.storkort({
      etikett: `${p.ikon} ${p.navn}`,
      nr: sp.lengde ? R.t("{n} av {av}", { n: sp.nr, av: sp.lengde }) : `#${sp.nr}`,
      tekstHtml: `<span class="sf-emoji" role="img" aria-label="${esc(R.t("Emojiene: {emoji}", { emoji: k.e }))}">${esc(k.e)}</span>${
        svar ? `<span class="sf-svar"><span class="vh">${esc(R.t("Svaret:"))} </span>${esc(k.s)}</span>` : hintHtml(k, sp.hint)
      }`,
      lengde: 20,
      klasse: "sf-kort" + (svar ? " sf-vist" : ""),
      sveip: svar ? null : "bytt",
      kompakt,
      fot: !svar && M.sisteKort(sp) ? R.t("Siste gåte!") : null,
    });
  }

  function tilSlutt(S, tidlig) {
    const sp = S.spill;
    sp.ferdig = true;
    feire = true;
    if (alene(sp)) {
      S.sist = { modus: "alene", riktig: sp.riktig, av: sp.spilt };
      if (sp.lengde && !tidlig) {
        const f = S.rekord[sp.lengde];
        sp.nyRekord = f == null || sp.riktig > f;
        if (sp.nyRekord) S.rekord[sp.lengde] = sp.riktig;
        if (sp.riktig === sp.lengde) R.merke("smilefjeset-alle");
      }
    } else {
      S.sist = { modus: "gjengen", av: sp.spilt, spillere: sp.antall };
      R.kveld.registrer(M.rader(sp));
    }
    R.statistikk("ferdig", { modus: sp.modus, spilt: sp.spilt, riktig: alene(sp) ? sp.riktig : 0, lengde: sp.lengde, spillere: sp.antall, tidlig: !!tidlig });
    R.slippVaken();
    R.gaTil("slutt");
  }

  // ---------- «Dagens emoji-gåte» ----------

  // "<pack id>:<index in the pack>" → the riddle's place in ALLE (appending to a pack moves nothing).
  const NOKKEL = new Map();
  {
    let n = 0;
    D.pakker.forEach((p) => p.kort.forEach((_, i) => NOKKEL.set(`${p.id}:${i}`, n++)));
  }
  // The table as it is (never filtered: a day's place must not depend on the other keys).
  const DAGTABELL = (window.RUSJ_DATA.dagens || {}).gater || [];
  const dagensNokkel = (nr) => {
    const k = M.dagNokkel(nr, R.sprak, DAGTABELL);
    return k && NOKKEL.has(k) ? k : null;
  };
  const SVARENE = ALLE.map((k) => k.s); // every answer of the edition, for the judge
  const dagGate = (d) => ALLE[NOKKEL.get(d.nokkel)];
  const FORSOK = M.DAG_FORSOK;
  let utkast = ""; // what is typed in the field right now (never saved)
  let melding = ""; // the line under the field: what the last try did
  let feireDag = false; // the day's round was just finished: celebrate when the result shows

  // This edition's address (rusj.no/smilefjeset/, rusj.no/en/chuffed/ …)
  const ADRESSE = (document.querySelector('link[rel="canonical"]') || { href: "https://rusj.no/smilefjeset/" }).href;
  const spillNavn = () => (R.app && R.app.navn) || (window.RUSJ_SPILL && window.RUSJ_SPILL.navn) || "Smilefjeset";
  // Dates in the edition's own words, from the date text alone (word lists, not Intl: browsers
  // and Node versions write the same date differently).
  const UKEDAG = [R.t("søndag"), R.t("mandag"), R.t("tirsdag"), R.t("onsdag"), R.t("torsdag"), R.t("fredag"), R.t("lørdag")];
  const MANED = [R.t("januar"), R.t("februar"), R.t("mars"), R.t("april"), R.t("mai"), R.t("juni"), R.t("juli"), R.t("august"), R.t("september"), R.t("oktober"), R.t("november"), R.t("desember")];
  const maned = (tekst) => MANED[Number(tekst.slice(5, 7)) - 1];
  const ukedagNavn = (tekst) => UKEDAG[new Date(Date.UTC(Number(tekst.slice(0, 4)), Number(tekst.slice(5, 7)) - 1, Number(tekst.slice(8, 10)))).getUTCDay()];
  const langDato = (tekst) => `${ukedagNavn(tekst)} ${R.t("{dag}. {maned}", { dag: Number(tekst.slice(8, 10)), maned: maned(tekst) })}`; // «torsdag 10. desember»
  const ukedag = (tekst) => {
    const d = ukedagNavn(tekst);
    return d.charAt(0).toLocaleUpperCase(R.lokale) + d.slice(1);
  };
  const kortDato = (tekst) => R.t("{dag}.{mnd}", { dag: Number(tekst.slice(8, 10)), mnd: Number(tekst.slice(5, 7)) });
  const kalender = (d) => `<span class="sf-kal" aria-hidden="true"><small>${esc(maned(d.tekst).slice(0, 3))}</small><b>${Number(d.tekst.slice(8, 10))}</b></span>`;

  // Seconds to the next riddle (midnight in the edition's time zone; 23 or 25 hours twice a year).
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
  const nedtellingHtml = () => `<p class="sf-nedtelling">${esc(R.t("Ny gåte om"))} <b>${klokkeTekst(sekunderTilNy())}</b></p>`;
  let nedtellingId = null;
  function startNedtelling() {
    clearInterval(nedtellingId);
    const dag = R.dag().nr;
    nedtellingId = setInterval(() => {
      const el = R.$(".sf-nedtelling b");
      if (!el) return clearInterval(nedtellingId);
      if (R.dag().nr !== dag) {
        clearInterval(nedtellingId);
        return R.S && R.S.skjerm === "dagens" ? R.gaTil("hjem") : R.vis(); // a new riddle is ready
      }
      el.textContent = klokkeTekst(sekunderTilNy());
    }, 1000);
    R.vedForlat(() => clearInterval(nedtellingId));
  }

  // Today's round in progress (null when there is none, or it belongs to another day).
  const dagIGang = (S) => (S.dag && !S.dag.ferdig && S.dag.dato === R.dag().tekst ? S.dag : null);
  const rekkeNa = (S) => M.rekkeNa(S.daglig, R.dag().nr);
  const resTekst = (e) => `${e.lost ? e.n : "X"}/${FORSOK}`; // a log entry as «2/4» or «X/4»
  // The round for today, made from the date at the moment it is asked for: an unfinished round from
  // yesterday is never carried into today.
  function sikreDag(S) {
    const d = R.dag();
    if (S.dag && S.dag.dato === d.tekst) return S.dag;
    const nokkel = dagensNokkel(d.nr);
    if (!nokkel) return null;
    S.dag = M.nyDag(d.tekst, d.nr, nokkel);
    utkast = "";
    melding = "";
    return S.dag;
  }
  // Where #dagens and the home button go: today's round, or its result.
  function apneDag(S) {
    const idag = R.dag().tekst;
    if (S.daglig.dager[idag]) return S.dag && S.dag.dato === idag && S.dag.ferdig ? "dagens" : "hjem";
    const d = sikreDag(S);
    if (!d) return "hjem";
    return d.ferdig ? "dagens" : "dag";
  }
  // The front page hears how far today's round has come (rusj/DAGLIG.md).
  function meldDag(S) {
    const d = S.dag;
    if (!d || d.dato !== R.dag().tekst) return;
    const e = S.daglig.dager[d.dato];
    if (e) R.dagligFerdig({ vunnet: e.lost, rekke: e.lost ? rekkeNa(S) : 0, res: resTekst(e) });
    else if (d.forsok.length) R.dagligIGang({ tekst: `${d.forsok.length}/${FORSOK}` });
  }
  // The round is over: into the log (the first time only), the front page, the result.
  function dagFerdig(S) {
    const d = S.dag;
    utkast = "";
    melding = "";
    if (M.loggDag(S.daglig, d)) {
      R.statistikk("ferdig", { modus: "dagens", lost: d.lost, forsok: d.forsok.length });
      meldDag(S);
      feireDag = true;
    }
    R.gaTil("dagens");
  }
  const hintMelding = (d) => {
    const k = dagGate(d);
    const n = M.dagHint(d);
    if (n === 1) return R.t("Hint: pakken er {pakke}.", { pakke: pakke(k.p).navn });
    if (n === 2) {
      const t = M.telling(k.s);
      return R.t("Hint: {ord} · {bokstaver}.", { ord: R.flertall(t.ord, "ord", "ord"), bokstaver: R.flertall(t.bokstaver, "bokstav", "bokstaver") });
    }
    return R.t("Hint: begynner med {bokstaver}.", { bokstaver: M.forbokstaver(k.s).join(" ") });
  };
  function dagGjett(S, tekst) {
    const d = S.dag;
    if (!d || d.ferdig || S.skjerm !== "dag") return false;
    const gjett = R.kutt(String(tekst || "").trim(), 60);
    if (!gjett) return false;
    if (!d.forsok.length) R.statistikk("start", { modus: "dagens" });
    const svar = M.dagGjett(d, M.likSvar(gjett, dagGate(d).s, R.sprak, SVARENE));
    if (!svar) return false;
    if (svar === "riktig") {
      R.lyd.riktig();
      R.vibrer([20, 30, 60]);
      dagFerdig(S);
      return true;
    }
    R.lyd.feil();
    R.vibrer(120);
    if (svar === "slutt") {
      dagFerdig(S);
      return true;
    }
    utkast = "";
    melding = `${R.t("Ikke helt!")} ${hintMelding(d)}`;
    meldDag(S);
    R.vis();
    const kort = R.$("#skjerm .storkort");
    if (kort && !R.rolig()) {
      kort.classList.remove("risting");
      void kort.offsetWidth;
      kort.classList.add("risting");
    }
    R.si(melding);
    return true;
  }

  // The share: the date, the tries and the streak – never the emojis, the answer or a guess.
  function dagDeling(S) {
    const d = S.dag;
    if (!d || !d.ferdig) return null;
    const rekke = d.lost && d.dato === R.dag().tekst ? rekkeNa(S) : 0;
    const res = M.dagRes(d);
    const rad = M.dagRad(d);
    const dager = rekke > 1 ? R.t("{n} dager på rad", { n: rekke }) : "";
    const tekst = `😄 ${spillNavn()} · ${R.t("Dagens emoji-gåte")} ${kortDato(d.dato)} · ${res} ${rad}${dager ? ` · 🔥 ${dager}` : ""}. ${R.t("Klarer du dagens emoji-gåte?")}`;
    const linjer = [res, rad];
    if (dager) linjer.push(`🔥 ${dager}`);
    return { tittel: R.t("{spill} – dagens emoji-gåte", { spill: spillNavn() }), tekst, url: ADRESSE + "#utfordring", kort: { tittel: R.t("Dagens emoji-gåte {dato}", { dato: kortDato(d.dato) }), linjer } };
  }

  // The tries as a row of four: ✅ ❌ 💡 and the ones left.
  function forsokRad(d, klasse) {
    const navn = { riktig: R.t("riktig"), feil: R.t("feil svar"), hint: R.t("hint") };
    const celler = Array.from({ length: FORSOK }, (_, i) => {
      const f = d.forsok[i];
      const ikon = f === "riktig" ? "✅" : f === "hint" ? "💡" : f === "feil" ? "❌" : "";
      return `<li class="${f || "tom"}"><span aria-hidden="true">${ikon}</span><span class="vh">${esc(R.t("Forsøk {n}: {hva}", { n: i + 1, hva: f ? navn[f] : R.t("ikke brukt") }))}</span></li>`;
    }).join("");
    return `<ol class="sf-forsok${klasse ? " " + klasse : ""}" aria-label="${esc(R.t("Forsøkene dine"))}">${celler}</ol>`;
  }

  function dagKort(S) {
    const d = S.dag;
    const k = dagGate(d);
    const p = pakke(k.p);
    const hint = M.dagHint(d);
    return R.ui.storkort({
      etikett: hint >= 1 ? `${p.ikon} ${p.navn}` : `❓ ${R.t("Ukjent pakke")}`,
      nr: R.t("Forsøk {n} av {av}", { n: Math.min(d.forsok.length + 1, FORSOK), av: FORSOK }),
      tekstHtml: `<span class="sf-emoji" role="img" aria-label="${esc(R.t("Emojiene: {emoji}", { emoji: k.e }))}">${esc(k.e)}</span>${hint >= 2 ? hintHtml(k, hint - 1) : ""}`,
      lengde: 20,
      klasse: "sf-kort sf-dagkort",
      fot: d.forsok.length === FORSOK - 1 ? R.t("Siste forsøk!") : null,
    });
  }

  // ---------- On the net (R.nettSvar, rusj/kit/nettsvar.js) ----------
  // Everyone has the same riddle on their own phone and types the answer; the first gets the most.

  const NETT_TID = 45; // seconds per riddle
  const nettKort = (lengde) => (LENGDER.includes(lengde) && lengde ? lengde : 10); // («Fritt» has no end: ten)
  const nettLinje = (lengde) => R.t("{gater} · {n} s per gåte", { gater: R.flertall(nettKort(lengde), "gåte", "gåter"), n: NETT_TID });
  const nettKortet = (k, { vist, hint }) => {
    const p = pakke(k.p);
    return R.ui.storkort({
      etikett: `${p.ikon} ${p.navn}`,
      tekstHtml: `<span class="sf-emoji" role="img" aria-label="${esc(R.t("Emojiene: {emoji}", { emoji: k.e }))}">${esc(k.e)}</span>${vist ? `<span class="sf-svar"><span class="vh">${esc(R.t("Svaret:"))} </span>${esc(k.s)}</span>` : hintHtml(k, hint ? 2 : 0)}`,
      lengde: 20,
      klasse: "sf-kort" + (vist ? " sf-vist" : ""),
    });
  };
  const NS =
    R.nett && R.nettSvar
      ? R.nettSvar({
          id: "smilefjeset",
          oppsett: ({ oppsett: o }) => ({ pakker: o.pakker, lengde: o.lengde }),
          oppsettTekst(o) {
            const x = NS.les(o);
            return [nettLinje(o.lengde), x.pakker.length === STANDARD.length ? "" : x.pakker.map((id) => pakke(id).navn).join(", ")].filter(Boolean).join(" · ");
          },
          les: (o) => NS.les(o),
          trekk(sp, nr, { brukt, sett }) {
            const mulige = ALLE.filter((k) => sp.pakker.includes(k.p) && !brukt(k.s));
            const nye = mulige.filter((k) => !sett(k.s));
            const liste = nye.length ? nye : mulige;
            return liste.length ? liste[Math.floor(Math.random() * liste.length)] : null;
          },
          // (From another phone, maybe with other riddles: only the shape is checked.)
          kort(c) {
            const s = R.nett.tekst(typeof c.s === "string" ? c.s : "", 60);
            const e = typeof c.e === "string" ? c.e.trim() : "";
            // (Emojis only: joined ones need signs that R.nett.tekst takes out.)
            if (!s || !e || e.length > 80 || /[A-Za-z\u00c0-\u024f<>&"\p{Cc}]/u.test(e)) return null;
            return { p: STANDARD.includes(c.p) ? c.p : STANDARD[0], e, s };
          },
          svar: (tekst, k, l) => R.nettSvar.sjekk(tekst, k.s, l),
          andre: () => SVARENE,
          kortHtml: (k, o) => nettKortet(k, o),
          kortTekst: (k) => k.e,
          hint: (k) => R.t("Begynner med {bokstaver}", { bokstaver: M.forbokstaver(k.s).join(" ") }),
          klar: [R.t("Alle får de samme emojiene på sin egen mobil."), R.t("Hva betyr de? Pakken står øverst på kortet."), R.t("Skriv svaret. Raskest riktig svar gir flest poeng!")],
          felt: R.t("Skriv svaret"),
          plass: R.t("Skriv svaret"),
          ingen: R.t("Ingen klarte den!"),
        })
      : null;
  if (NS)
    // The room's setup as every phone reads it (it came from the host's phone: anything may be in it).
    NS.les = (o) => {
      const pakker = Array.isArray(o.pakker) ? STANDARD.filter((id) => o.pakker.includes(id)) : [];
      return { kort: nettKort(o.lengde), tid: NETT_TID, pakker: pakker.length ? pakker : STANDARD.slice() };
    };

  // For the unit tests (test/smilefjeset-dagens.test.mjs).
  M.spill = { sikreDag, apneDag, dagGjett, dagDeling, dagensNokkel, dagGate };

  // ---------- Start ----------

  R.start({
    id: "smilefjeset",
    versjon: 1,
    pagar,

    tilstand: () => ({
      antall: R.klamp(lagretAntall() || 4, 2, 20),
      oppsett: OPPSETT(),
      spill: null,
      sist: null,
      rekord: {},
      dag: null, // today's emoji riddle: { dato, nr, nokkel, forsok, ferdig, lost } (see M.nyDag)
      daglig: M.tomLogg(), // the days played: { dager: { "2026-12-10": { lost, n, f } }, rekke, sistNr, beste }
    }),

    lastet(S) {
      const o = (S.oppsett = Object.assign(OPPSETT(), S.oppsett));
      o.pakker = (Array.isArray(o.pakker) ? o.pakker : []).filter((id) => pakke(id));
      if (!o.pakker.length) o.pakker = STANDARD.slice();
      if (!LENGDER.includes(o.lengde)) o.lengde = 10;
      if (!MODUSER.includes(o.modus)) o.modus = "gjengen";
      if (!S.rekord || typeof S.rekord !== "object") S.rekord = {};
      for (const k of Object.keys(S.rekord)) if (!Number.isInteger(S.rekord[k])) delete S.rekord[k];
      const sp = S.spill;
      const ok =
        !!sp &&
        MODUSER.includes(sp.modus) &&
        Number.isInteger(sp.antall) &&
        sp.antall >= 1 &&
        sp.antall <= 20 &&
        !!ALLE[sp.kort] &&
        LENGDER.includes(sp.lengde) &&
        Number.isInteger(sp.nr) &&
        sp.nr >= 1 &&
        (!sp.lengde || sp.nr <= sp.lengde) &&
        ["gjett", "svar"].includes(sp.fase) &&
        Array.isArray(sp.poeng) &&
        sp.poeng.length === sp.antall &&
        sp.poeng.every((n) => Number.isInteger(n) && n >= 0) &&
        Array.isArray(sp.pakker);
      if (!ok) S.spill = null;
      else {
        sp.hint = R.klamp(Number(sp.hint) || 0, 0, 2);
        for (const f of ["riktig", "spilt"]) if (!Number.isInteger(sp[f]) || sp[f] < 0) sp[f] = 0;
        if (sp.angre && !(ALLE[sp.angre.kort] && Number.isInteger(sp.angre.fikk) && sp.angre.fikk < sp.antall)) sp.angre = null;
      }
      if (!(S.sist && MODUSER.includes(S.sist.modus) && Number.isInteger(S.sist.av))) S.sist = null;
      if (!S.spill && ["kort", "slutt"].includes(S.skjerm)) S.skjerm = "hjem";
      // The daily: the log, then the round (yesterday's unfinished round is gone after midnight).
      const DATO = /^\d{4}-\d{2}-\d{2}$/;
      const l = S.daglig;
      if (!l || typeof l !== "object" || !l.dager || typeof l.dager !== "object" || Array.isArray(l.dager)) S.daglig = M.tomLogg();
      else {
        for (const f of ["rekke", "sistNr", "beste"]) if (!Number.isInteger(l[f]) || l[f] < 0) l[f] = 0;
        for (const k of Object.keys(l.dager)) {
          const e = l.dager[k];
          if (!DATO.test(k) || !e || typeof e !== "object" || typeof e.lost !== "boolean" || !(Number.isInteger(e.n) && e.n >= 0 && e.n <= FORSOK)) delete l.dager[k];
        }
      }
      const d = S.dag;
      const dagOk =
        !!d &&
        typeof d === "object" &&
        typeof d.dato === "string" &&
        DATO.test(d.dato) &&
        Number.isInteger(d.nr) &&
        NOKKEL.has(d.nokkel) &&
        Array.isArray(d.forsok) &&
        d.forsok.length <= FORSOK &&
        d.forsok.every((f, i) => f === "feil" || f === "hint" || (f === "riktig" && i === d.forsok.length - 1)) &&
        typeof d.ferdig === "boolean" &&
        typeof d.lost === "boolean" &&
        d.lost === (d.forsok[d.forsok.length - 1] === "riktig") &&
        (d.ferdig || (!d.lost && d.forsok.length < FORSOK));
      if (!dagOk || (!d.ferdig && d.dato !== R.dag().tekst)) S.dag = null;
      if (S.skjerm === "dag" && !(S.dag && !S.dag.ferdig)) S.skjerm = S.dag && S.dag.ferdig ? "dagens" : "hjem";
      if (S.skjerm === "dagens" && !(S.dag && S.dag.ferdig)) S.skjerm = "hjem";
      // The front page hears it again on every load (the kit keeps it idempotent).
      meldDag(S);
    },

    // rusj.no/smilefjeset/#dagens (the front page's «Dagens»): today's riddle, or its result.
    vedHash(S, hash) {
      if (hash !== "dagens") return null;
      return apneDag(S);
    },

    // The answer field of today's riddle: the draft stays on this page only (never saved).
    felt: {
      ...(NS ? NS.felt : {}),
      "dag-gjett"(S, el) {
        utkast = R.kutt(el.value, 60);
        const knapp = R.$("#sf-send");
        if (knapp) knapp.disabled = !el.value.trim();
      },
    },
    skjema: {
      ...(NS ? NS.skjema : {}),
      "dag-gjett"(S, form) {
        const felt = form.querySelector("#sf-felt");
        if (!dagGjett(S, felt ? felt.value : utkast) && felt) felt.focus();
      },
    },

    nett: NS ? NS.nett : undefined,

    regler: {
      intro: R.t("Noen få emojier skjuler et ordtak, en ting, et sted, et dyr, et yrke eller en kjent sang. Hva står det?"),
      steg: [
        [R.t("Se på emojiene"), R.t("Én holder mobilen så alle ser kortet. Les emojiene som en rebus – ofte er det to ord satt sammen.")],
        [R.t("Rop det ut"), R.t("Den første som sier riktig svar, får poenget. Står dere fast? Trykk «Hint» – først kommer antall bokstaver, så forbokstavene.")],
        [R.t("Vis svaret"), R.t("Trykk «Vis svaret» og så på den som gjettet først. Etter 10 eller 20 gåter kommer kåringen.")],
      ],
      tips: [
        R.t("Alene? Velg «Alene» og si ærlig om du klarte det. Mobilen husker rekorden din."),
        R.t("Hint koster ingenting. Bruk dem når de minste er med."),
        R.t("Ord som ligner, teller: «snømann» og «snømannen» er like bra."),
        R.t("Trykket feil? «Angre» tar poenget tilbake."),
        R.t("Sveip kortet til siden for å bytte gåte."),
        R.t("Dagens emoji-gåte: én ny gåte hver dag, den samme for alle. Du skriver svaret og har fire forsøk – et feil svar eller et hint gir neste hint. Når du deler, røper du ikke svaret."),
        ...(NS
          ? [
              R.t("På nett får alle samme emojier på hver sin mobil og skriver svaret. Den første med riktig svar får 5 poeng, de neste 4, 3 og 2. Små skrivefeil gjør ingenting."),
              R.t("På nett går svarene gjennom rommet til de andre mobilene. Rommet slettes senest et døgn etter siste aktivitet."),
            ]
          : []),
      ],
    },

    skjermer: {
      ...(NS ? NS.skjermer : {}),

      hjem: {
        tilbake: "portal",
        vis(S) {
          const s = S.sist;
          const sist = s ? (s.modus === "alene" ? R.t("Sist: {riktig} av {av} alene", { riktig: s.riktig, av: s.av }) : R.t("Sist: {gater} med gjengen", { gater: R.flertall(s.av, "gåte", "gåter") })) : "";
          const rekord = [10, 20].filter((n) => S.rekord[n] != null).map((n) => R.t("{riktig} av {av}", { riktig: S.rekord[n], av: n }));
          const linjer = [sist, rekord.length ? R.t("Rekord alene: {rekorder}", { rekorder: rekord.join(" · ") }) : ""].filter(Boolean);
          const sistHtml = linjer.length ? `<p class="sf-sist">${linjer.map((l) => esc(l)).join("<br>")}</p>` : "";
          const regler = R.ui.lenke(R.t("Slik spiller du"), "regler");
          const nett = R.nett ? R.nett.knapp() : "";
          const fortsettTekst = pagar(S) ? R.t("Fortsett · {kort}", { kort: tittel(S).toLocaleLowerCase(R.lokale) }) : "";
          // Today's riddle is the big main button until it is done (a game in progress keeps
          // «Fortsett» on top); then its result, the streak and the time to the next one.
          const d = R.dag();
          const idag = S.daglig.dager[d.tekst];
          const r = rekkeNa(S);
          let knapper;
          if (idag) {
            knapper = R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst,
              ekstraHtml:
                nett +
                `<p class="sf-daglinje">✓ ${esc(R.t("Dagens emoji-gåte: {res}", { res: resTekst(idag) }))}${r > 1 ? ` · 🔥 ${esc(R.t("{n} dager på rad", { n: r }))}` : ""}</p>` +
                R.ui.lenkerad(R.ui.lenke(R.t("Se resultatet"), "dagens"), S.dag && S.dag.dato === d.tekst && S.dag.ferdig ? R.ui.lenke(R.t("Del"), "dag-del") : "", regler) +
                nedtellingHtml() +
                sistHtml,
            });
          } else if (DAGTABELL.length) {
            const dag = dagIGang(S);
            const pa = !!(dag && dag.forsok.length);
            const under = pa
              ? R.t("{n} av {av} forsøk brukt", { n: dag.forsok.length, av: FORSOK })
              : `${ukedag(d.tekst)} · ${r > 0 ? `🔥 ${R.t("{dager} på rad", { dager: R.flertall(r, "dag", "dager") })}` : R.t("{n} forsøk", { n: FORSOK })}`;
            const navn = pa ? R.t("Fortsett dagens emoji-gåte") : R.t("Dagens emoji-gåte");
            const knapp = `${kalender(d)}<span class="sf-dagknapp"><b>${esc(navn)}</b><small>${esc(under)}</small></span>`;
            knapper = pagar(S)
              ? R.ui.startKnapper({ pagar: true, fortsettTekst, ekstraHtml: R.ui.knapp2("", "dagens", { tekstHtml: knapp }) + nett + regler + sistHtml })
              : R.ui.knapp("", "dagens", { variant: "stor", tekstHtml: knapp }) + R.ui.knapp2(R.t("Start spill"), "nytt") + nett + regler + sistHtml;
          } else knapper = R.ui.startKnapper({ pagar: pagar(S), fortsettTekst, ekstraHtml: nett + regler + sistHtml });
          return R.ui.spillhjem({
            slagordHtml: `${esc(R.t("Se emojiene."))}<br><em>${esc(R.t("Gjett hva de betyr."))}</em>`,
            knapperHtml: knapper,
            merker: [
              ["1–20", R.t("spillere")],
              [String(ALLE.length), R.t("gåter")],
              ["0", R.t("reklame")],
            ],
          });
        },
        inn(S) {
          R.slippVaken();
          if (S.daglig.dager[R.dag().tekst]) startNedtelling();
        },
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const o = S.oppsett;
          const lengdeHjelp = !o.lengde ? R.t("Dere spiller til noen trykker «Avslutt».") : o.modus === "alene" ? R.t("Etter {n} gåter ser du hvor mange du klarte.", { n: o.lengde }) : R.t("Etter {n} gåter kommer kåringen av seg selv.", { n: o.lengde });
          return `
          <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
          <section class="seksjon">
            <h2>${esc(R.t("Hvordan vil dere spille?"))}</h2>
            ${R.ui.fliser(
              "modus",
              [
                { v: "gjengen", tittel: R.t("Gjengen"), tekst: R.t("Alle gjetter – først riktig får poenget"), ikon: "🎉" },
                { v: "alene", tittel: R.t("Alene"), tekst: R.t("Gjett selv og slå rekorden din"), ikon: "🧠" },
              ],
              o.modus,
            )}
          </section>
          <section class="seksjon">
            <div class="seksjon-hode"><h2>${esc(R.t("Velg pakker"))}</h2><span class="tall">${esc(R.t("{n} valgt", { n: o.pakker.length }))}</span></div>
            ${R.ui.fliser(
              "pakke",
              D.pakker.map((p) => ({ v: p.id, tittel: p.navn, tekst: `${p.tekst} · ${p.kort.length}`, ikon: p.ikon })),
              o.pakker,
            )}
          </section>
          <section class="seksjon">
            <h2>${esc(R.t("Hvor mange gåter?"))}</h2>
            ${R.ui.seg("lengde", LENGDER.map((n) => [String(n), n ? String(n) : R.t("Fritt")]), String(o.lengde), { etikett: R.t("Hvor mange gåter?") })}
            <p class="hjelp">${esc(lengdeHjelp)}</p>
          </section>
          ${NS ? `<p class="hjelp">${esc(R.t("🌐 På nett: {oppsett}, alle mot alle.", { oppsett: nettLinje(o.lengde) }))}</p>` : ""}
          ${o.modus === "gjengen" ? R.ui.spillere({ min: 2, max: 20 }) : ""}
          ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start", { av: !o.pakker.length }))}`;
        },
      },

      kort: {
        tittel,
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const angre = sp.angre ? R.ui.lenke(R.t("↶ Angre"), "angre", { id: "angre" }) : "";
          if (sp.fase === "gjett") {
            return `
              <h1 class="vh" id="skjerm-tittel">${esc(tittel(S))}</h1>
              ${kortet(S, false)}
              ${R.ui.dokk(
                `<div class="knapprad sf-knapper">${R.ui.knapp2(sp.hint === 1 ? R.t("Mer hint") : R.t("Hint"), "hint", { ikon: "💡", av: sp.hint >= 2 })}${R.ui.knapp(R.t("Vis svaret"), "vis")}</div>`,
                R.ui.lenkerad(angre, R.ui.lenke(R.t("Bytt gåte"), "bytt"), R.ui.lenke(R.t("Avslutt"), "avslutt")),
              )}`;
          }
          if (alene(sp)) {
            return `
              <h1 class="vh" id="skjerm-tittel">${esc(R.t("{kort}: klarte du den?", { kort: tittel(S) }))}</h1>
              ${kortet(S, false)}
              ${R.ui.dokk(
                `<div class="knapprad sf-knapper">${R.ui.knapp2(R.t("Ikke denne"), "bom")}${R.ui.knapp(R.t("Jeg klarte det!"), "klarte")}</div>`,
                R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")),
              )}`;
          }
          return `
            <h1 class="vh">${esc(R.t("{kort}: hvem gjettet først?", { kort: tittel(S) }))}</h1>
            ${kortet(S, true)}
            <section class="seksjon sf-hvem">
              <h2 id="skjerm-tittel">${esc(R.t("Hvem gjettet først?"))}</h2>
              ${R.ui.velgere("fikk", Array.from({ length: sp.antall }, (_, i) => i), null)}
            </section>
            ${R.ui.dokk(R.ui.knapp2(R.t("Ingen klarte det"), "ingen"), R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
        },
        inn() {
          R.holdVaken();
        },
      },

      // Today's riddle: the card, the tries, and the field to type the answer in.
      dag: {
        tittel: R.t("Dagens emoji-gåte"),
        tilbake: "hjem",
        vis(S) {
          const d = S.dag;
          const brukt = d.forsok.length;
          const kanHint = brukt < FORSOK - 1;
          const linje = melding || (brukt ? R.t("{n} forsøk igjen.", { n: FORSOK - brukt }) : R.t("Fire forsøk. Et feil svar eller et hint gir neste hint."));
          return `
            <h1 class="vh" id="skjerm-tittel">${esc(R.t("Dagens emoji-gåte, forsøk {n} av {av}", { n: brukt + 1, av: FORSOK }))}</h1>
            ${dagKort(S)}
            ${forsokRad(d)}
            ${R.ui.dokk(`<form class="sf-gjett" data-skjema="dag-gjett" autocomplete="off">
              <label class="vh" for="sf-felt">${esc(R.t("Hva betyr emojiene?"))}</label>
              <div class="sf-gjettrad">
                <input class="tekstfelt" id="sf-felt" data-felt="dag-gjett" maxlength="60" enterkeyhint="send" autocapitalize="sentences" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${esc(R.t("Skriv svaret …"))}" value="${esc(utkast)}">
                <button class="knapp" type="submit" id="sf-send"${utkast.trim() ? "" : " disabled"}>${esc(R.t("Gjett"))}</button>
              </div>
              <p class="hjelp sf-dagmelding" id="sf-melding" aria-live="polite">${esc(linje)}</p>
              ${R.ui.lenkerad(kanHint ? R.ui.lenke(R.t("💡 Hint (bruker et forsøk)"), "dag-hint") : "", R.ui.lenke(R.t("Gi opp"), "dag-giopp"))}
            </form>`)}`;
        },
      },

      // The day's result: the emojis and the answer, the tries, the streak, the next one.
      dagens: {
        tittel: R.t("Dagens emoji-gåte"),
        tilbake: "hjem",
        vis(S) {
          const d = S.dag;
          const k = dagGate(d);
          const n = d.forsok.length;
          const idag = d.dato === R.dag().tekst;
          const rekke = d.lost && idag ? rekkeNa(S) : 0;
          const tittel = d.lost ? (n === 1 ? R.t("Første forsøk!") : R.t("Løst på {n}. forsøk!", { n })) : R.t("Denne satt langt inne!");
          const tekst = d.lost
            ? n === 1
              ? R.t("Rett i blinken – uten ett eneste hint.")
              : d.forsok.includes("hint")
                ? R.t("Godt jobba! Hintene hjalp deg i mål.")
                : R.t("Godt jobba! Du leser emojier som en bok.")
            : R.t("Her er svaret. I morgen kommer en ny gåte.");
          const alle = `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`;
          return `
            ${R.ui.banner({ klasse: "aksent", etikett: `${R.t("Dagens emoji-gåte")} · ${langDato(d.dato)}`, tittel, tekst, stemning: d.lost ? (n <= 2 ? "jubel" : "") : "" })}
            ${R.ui.storkort({
              etikett: `${pakke(k.p).ikon} ${pakke(k.p).navn}`,
              tekstHtml: `<span class="sf-emoji" role="img" aria-label="${esc(R.t("Emojiene: {emoji}", { emoji: k.e }))}">${esc(k.e)}</span><span class="sf-svar"><span class="vh">${esc(R.t("Svaret:"))} </span>${esc(k.s)}</span>`,
              lengde: 20,
              klasse: "sf-kort sf-vist",
              kompakt: true,
            })}
            ${forsokRad(d, "sf-forsok-slutt")}
            <div class="sf-dagboks">
              ${rekke ? `<p class="sf-dagrekke"><span aria-hidden="true">🔥</span> ${esc(R.t("{dager} på rad", { dager: R.flertall(rekke, "dag", "dager") }))}</p>` : ""}
              ${idag ? nedtellingHtml() : ""}
            </div>
            ${R.ui.flereSpill({ antall: 1 })}
            ${R.ui.dokk(R.ui.knapp(R.t("Del resultatet"), "dag-del", { ikon: "📣" }), R.ui.lenkerad(R.ui.lenke(R.t("Til Smilefjeset"), "tilbake"), alle))}`;
        },
        inn(S) {
          if (S.dag && S.dag.dato === R.dag().tekst) startNedtelling();
          if (!feireDag) return;
          feireDag = false;
          const d = S.dag;
          if (d && d.lost && d.forsok.length <= 2) {
            R.lyd.fanfare();
            R.konfetti();
            const fortsatt = R.vakt();
            setTimeout(() => fortsatt() && R.visInstallTips(), 2400);
          } else if (d && d.lost) R.lyd.riktig();
          else R.lyd.pling();
        },
      },

      slutt: {
        tittel: (S) => (S.spill && !alene(S.spill) ? R.t("Kåringen") : null),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis(S) {
          const sp = S.spill;
          const dokk = R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`));
          if (alene(sp)) {
            const andel = sp.spilt ? sp.riktig / sp.spilt : 0;
            const bra = sp.spilt > 0 && andel >= 0.7;
            return `
              ${R.ui.banner({
                klasse: "aksent",
                etikett: sp.nyRekord ? R.t("Ny rekord!") : R.t("Alene"),
                tittel: R.t("{riktig} av {av}", { riktig: sp.riktig, av: sp.spilt }),
                tekst: !sp.spilt ? R.t("Ingen gåter denne gangen.") : sp.riktig === sp.spilt ? R.t("Alle sammen! Du er et ekte smilefjes.") : bra ? R.t("Godt jobba! Du leser emojier som en bok.") : R.t("Noen satt langt inne. Prøv igjen – de blir lettere når du kjenner knepene."),
                stemning: bra ? "jubel" : "",
              })}
              ${sp.spilt ? `<div class="sf-del">${R.ui.knapp2(R.t("Del resultatet"), "del", { ikon: "📣" })}</div>` : ""}
              ${R.ui.flereSpill({ antall: 1 })}
              ${dokk}`;
          }
          const rader = M.rader(sp);
          const v = M.vinnere(sp);
          return `
            ${R.ui.banner({
              klasse: "aksent",
              etikett: R.flertall(sp.spilt, "gåte", "gåter"),
              tittel: v.length ? vinnerTekst(v) : R.t("Ingen poeng denne gangen"),
              tekst: v.length ? R.t("Godt jobba! Raskest til å lese emojiene.") : R.t("Emojiene vant denne gangen. Prøv med hint!"),
              stemning: v.length ? "jubel" : "",
            })}
            ${v.length ? R.ui.pall(rader) : ""}
            ${R.ui.poengliste(rader)}
            ${v.length ? `<div class="sf-del">${R.ui.knapp2(R.t("Del resultatet"), "del", { ikon: "📣" })}</div>` : ""}
            ${R.ui.flereSpill({ antall: sp.antall })}
            ${dokk}`;
        },
        inn(S) {
          if (!feire) return;
          feire = false;
          const sp = S.spill;
          const godt = alene(sp) ? sp.spilt > 0 && sp.riktig / sp.spilt >= 0.7 : M.vinnere(sp).length > 0;
          if (godt) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
        },
      },
    },

    handlinger: (H = {
      ...(NS ? NS.handlinger : {}),
      async nytt(el, e, S) {
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S), pagar(S) && alene(S.spill))) || !fortsatt()) return;
        if (pagar(S)) {
          S.spill = null;
          R.slippVaken();
        }
        R.gaTil("oppsett");
      },
      fortsett(el, e, S) {
        if (!pagar(S)) return R.gaTil("oppsett");
        R.gaTil("kort");
      },
      modus(el, e, S) {
        if (!MODUSER.includes(el.dataset.v)) return;
        S.oppsett.modus = el.dataset.v;
        R.vis();
      },
      pakke(el, e, S) {
        const id = el.dataset.v;
        if (!pakke(id)) return;
        const valgt = S.oppsett.pakker;
        S.oppsett.pakker = valgt.includes(id) ? valgt.filter((x) => x !== id) : [...valgt, id];
        R.vis();
      },
      lengde(el, e, S) {
        const n = Number(el.dataset.v);
        S.oppsett.lengde = LENGDER.includes(n) ? n : 10;
        R.vis();
      },
      start(el, e, S) {
        const o = S.oppsett;
        if (!o.pakker.length) return;
        const antall = R.klamp(S.antall || 4, 2, 20);
        S.spill = M.nyttSpill(o, antall, trekk(o.pakker));
        feire = false;
        R.statistikk("start", { modus: S.spill.modus, spillere: S.spill.antall, lengde: S.spill.lengde, pakker: o.pakker.length });
        R.gaTil("kort");
        siKort(S);
      },
      hint(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || !M.merHint(sp)) return;
        const k = ALLE[sp.kort];
        R.lyd.pop();
        R.vis();
        const t = M.telling(k.s);
        R.si(sp.hint >= 2 ? R.t("Begynner med {bokstaver}", { bokstaver: M.forbokstaver(k.s).join(" ") }) : R.t("{ord} · {bokstaver}", { ord: R.flertall(t.ord, "ord", "ord"), bokstaver: R.flertall(t.bokstaver, "bokstav", "bokstaver") }));
      },
      vis(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || !M.vis(sp)) return;
        sp.angre = null;
        R.lyd.snu();
        R.vibrer(30);
        R.vis();
        R.si(R.t("Svaret: {svar}", { svar: ALLE[sp.kort].s }));
        if (!alene(sp)) {
          const h = R.$("#skjerm-tittel");
          if (h) h.scrollIntoView({ behavior: R.rolig() ? "auto" : "smooth", block: "center" });
        }
      },
      async bytt(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || sp.fase !== "gjett") return;
        sp.angre = null;
        const fortsatt = R.vakt();
        if (!(el && el.classList && el.classList.contains("storkort"))) await R.kastKort(-1);
        if (!fortsatt()) return;
        sp.kort = trekk(sp.pakker);
        sp.hint = 0;
        R.vis();
        siKort(S);
      },
      fikk(el, e, S) {
        const i = Number(el.dataset.v);
        if (!pagar(S) || alene(S.spill) || !(i >= 0 && i < S.spill.antall)) return;
        H._svar(S, i);
      },
      ingen(el, e, S) {
        if (pagar(S) && !alene(S.spill)) H._svar(S, -1);
      },
      klarte(el, e, S) {
        if (pagar(S) && alene(S.spill)) H._svar(S, true);
      },
      bom(el, e, S) {
        if (pagar(S) && alene(S.spill)) H._svar(S, false);
      },
      _svar(S, hvem) {
        const sp = S.spill;
        const svar = M.gjettet(sp, hvem, trekk(sp.pakker));
        if (!svar) return;
        const fikk = sp.angre.fikk;
        if (fikk >= 0) {
          R.lyd.riktig();
          R.vibrer([20, 30, 60]);
        } else R.lyd.klikk();
        if (svar === "ferdig") return tilSlutt(S);
        R.vis();
        window.scrollTo(0, 0);
        if (!alene(sp) && fikk >= 0) R.toast(R.t("+1 til {navn}", { navn: R.navn(fikk) }));
        siKort(S);
      },
      angre(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || !sp.angre) return;
        const fikk = sp.angre.fikk;
        if (!M.angre(sp)) return;
        R.lyd.snu();
        R.vis();
        R.toast(alene(sp) ? R.t("Angret") : fikk >= 0 ? R.t("Angret +1 til {navn}", { navn: R.navn(fikk) }) : R.t("Angret «ingen»"));
      },
      async avslutt(el, e, S) {
        const fortsatt = R.vakt();
        const sp = S.spill;
        const ja = await R.bekreft(R.t("Avslutte spillet?"), alene(sp) ? R.t("Du ser hvor mange du klarte så langt.") : R.t("Dere går rett til kåringen."), R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || !pagar(S)) return;
        tilSlutt(S, true);
      },
      del(el, e, S) {
        const sp = S.spill;
        if (!sp) return;
        const adresse = location.origin + R.forside + ((R.sprak !== "nb" && window.RUSJ_SPILL && window.RUSJ_SPILL.slug) || "smilefjeset") + "/";
        if (alene(sp)) {
          const linjer = [`${sp.riktig}/${sp.spilt}`, R.t("emoji-gåter alene"), ...(sp.nyRekord ? [R.t("Ny rekord!")] : [])];
          R.del(R.app.navn, R.t("Jeg klarte {riktig} av {av} emoji-gåter i {spill}. Slår du meg? 😄", { riktig: sp.riktig, av: sp.spilt, spill: R.app.navn }), adresse, { kort: { tittel: R.app.navn, linjer } });
          return;
        }
        const v = M.vinnere(sp);
        if (!v.length) return;
        const topp = M.rader(sp)
          .filter((r) => r.poeng > 0)
          .sort((a, b) => b.poeng - a.poeng)
          .slice(0, 4)
          .map((r) => `${R.navn(r.i)}: ${R.flertall(r.poeng, "poeng", "poeng")}`);
        const linjer = [vinnerTekst(v), ...topp];
        R.del(R.app.navn, [R.t("{spill} – emoji-gåter med gjengen 😄", { spill: R.app.navn }), ...linjer].join("\n"), adresse, { kort: { tittel: R.app.navn, linjer } });
      },
      // Today's riddle (made from the date right now), or its result.
      dagens(el, e, S) {
        const skjerm = apneDag(S);
        if (skjerm === "hjem") return R.vis();
        R.gaTil(skjerm);
      },
      "dag-hint"(el, e, S) {
        const d = S.dag;
        if (!d || d.ferdig || S.skjerm !== "dag") return;
        if (!d.forsok.length) R.statistikk("start", { modus: "dagens" });
        if (!M.dagHintTa(d)) return;
        melding = hintMelding(d);
        R.lyd.pop();
        meldDag(S);
        R.vis();
        R.si(melding);
      },
      async "dag-giopp"(el, e, S) {
        const d = S.dag;
        if (!d || d.ferdig) return;
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Gi opp dagens gåte?"), R.t("Du får se svaret, og dagens gåte teller som ikke løst."), R.t("Gi opp"), R.t("Prøv videre"));
        if (!ja || !fortsatt() || S.dag !== d || !M.dagGiOpp(d)) return;
        if (!d.forsok.length) R.statistikk("start", { modus: "dagens" });
        dagFerdig(S);
      },
      "dag-del"(el, e, S) {
        const x = dagDeling(S);
        if (x) R.del(x.tittel, x.tekst, x.url, { kort: x.kort });
      },
      igjen(el, e, S) {
        S.spill = null;
        H.start(el, e, S);
      },
    }),
  });
})();
