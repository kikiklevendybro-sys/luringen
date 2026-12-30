/* Tidsmaskinen — «Tidslinja» on one phone.
   Every player (or team) builds a timeline of real events. Draw an event – its year is hidden –
   and put it where it belongs: drag the card into the timeline or tap a gap. «Sjekk året» rolls
   the year in like an old odometer: right, and the card stays; wrong, and it is thrown away (and
   you see where it belonged). First to the target wins – the round is played to the end, so
   everyone gets as many turns. Rekordjakt: one timeline, how many in a row before the first miss?
   «Dagens tidslinje»: the same seven cards for everyone today (one start card and six to place),
   alone, one counted go a day. */
(function () {
  "use strict";

  // ---------- «Dagens tidslinje»: the day's cards from the date alone (no kit, no DOM) ----------
  // Day k (0 = 10 December 2026) of an edition: a well-known start card with its year showing, then
  // six cards to place – one from each category, the first two well-known, all years at least ten
  // apart where the pool allows it (never two in the same year). Picked with an own seeded
  // generator (never the kit's, which may change) from a FROZEN pool: the first N events of each
  // file as they were at launch. Events appended to a file later never enter it, and a key is
  // «category:index in its file», so a day never changes when content is added. A year or a
  // difficulty changed in place can move a day that held that event: test/tidsmaskinen-dagens.test.mjs
  // locks the first 30 days of every edition, so such an edit fails loudly.
  const Dag = (() => {
    const START = 20797; // R.dag().nr of 2026-12-10
    const ANTALL = 6;
    const KATER = ["kultur", "natur", "norge", "oppfinnelser", "sport", "verden"];
    const FROSSET = {
      nb: { kultur: 132, natur: 111, norge: 112, oppfinnelser: 95, sport: 131, verden: 126 },
      en: { kultur: 89, natur: 109, norge: 78, oppfinnelser: 99, sport: 119, verden: 121 },
      da: { kultur: 91, natur: 107, norge: 72, oppfinnelser: 102, sport: 115, verden: 137 },
    };
    function fnv(tekst) {
      let h = 0x811c9dc5;
      for (let i = 0; i < tekst.length; i++) {
        h ^= tekst.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h >>> 0;
    }
    function rng(fro) {
      let a = fro >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    // filer: { kultur: [events of hendelser-kultur.json] … } of one edition; sprak: "nb" | "en" | "da".
    // → { anker: "norge:12", kort: ["sport:3", …] } (the cards in the order they are drawn), or null.
    function velg(filer, sprak, k) {
      const r = rng(fnv(`tidsmaskinen:dagens:${sprak}:${k}`));
      const tall = (n) => Math.floor(r() * n);
      const fros = FROSSET[sprak] || {};
      const antall = (kat) => Math.min(Number.isInteger(fros[kat]) ? fros[kat] : Infinity, (filer[kat] || []).length);
      const valgt = [];
      const aar = [];
      const ledig = (kat, i, gap) => !valgt.includes(kat + ":" + i) && aar.every((a) => Math.abs(a - filer[kat][i].a) >= gap);
      function ta(kat, krav) {
        const m = antall(kat);
        let i = -1;
        for (const gap of [10, 4, 1]) {
          for (let f = 0; f < 80 && i < 0 && m > 0; f++) {
            const x = tall(m);
            if (krav(filer[kat][x]) && ledig(kat, x, gap)) i = x;
          }
          if (i >= 0) break;
        }
        for (let x = 0; x < m && i < 0; x++) if (ledig(kat, x, 1)) i = x;
        if (i < 0) return null;
        valgt.push(kat + ":" + i);
        aar.push(filer[kat][i].a);
        return kat + ":" + i;
      }
      const anker = ta(KATER[tall(KATER.length)], (h) => h.n <= 2 && h.a >= 1800 && h.a <= 1980);
      const rekke = KATER.slice();
      for (let i = rekke.length - 1; i > 0; i--) {
        const j = tall(i + 1);
        [rekke[i], rekke[j]] = [rekke[j], rekke[i]];
      }
      const kort = rekke.map((kat, j) => ta(kat, (h) => j >= 2 || h.n <= 2));
      return anker && kort.every(Boolean) ? { anker, kort } : null;
    }
    return { START, ANTALL, KATER, FROSSET, velg };
  })();
  window.Tidsmaskinen = { Dag };

  const R = window.Rusj;
  if (!R) return; // loaded by the unit tests
  const D = window.RUSJ_DATA;
  const esc = R.esc;

  const KATEGORIER = D.kategorier;
  const KAT = Object.fromEntries(KATEGORIER.map((k) => [k.id, k]));
  // Every event in one list (files in name order), so the deck can remember what was drawn.
  const ALLE = [];
  const FRA = {}; // category id → where its file starts in ALLE (for the daily keys «kultur:12»)
  Object.keys(D)
    .filter((n) => n.startsWith("hendelser-"))
    .sort()
    .forEach((n) => {
      FRA[n.slice("hendelser-".length)] = ALLE.length;
      D[n].forEach((h) => ALLE.push(h));
    });
  const stokk = R.kortstokk("hendelser", ALLE.length);

  const MODUSER = ["spillere", "lag", "rekord"];
  const NIVAER = ["lett", "blandet", "vanskelig"];
  const MAL = [5, 7, 10];
  const ALLE_KAT = KATEGORIER.map((k) => k.id);
  const NIVANAVN = { lett: R.t("Lett"), blandet: R.t("Blandet"), vanskelig: R.t("Vanskelig") };
  const standardOppsett = () => ({ modus: "spillere", lag: 2, kategorier: ALLE_KAT.slice(), niva: "blandet", mal: 10, mer: false });
  // A phone on its side: the card and the buttons to the left, the timeline to the right.
  const LIGGENDE = window.matchMedia("(orientation: landscape) and (max-height: 600px) and (min-width: 560px)");
  // The reel behind each digit of the year: a question mark, then 0–9 three times.
  const STRIMMEL = "<i>?</i>" + "012345678901234567890123456789".replace(/\d/g, (d) => `<i>${d}</i>`);
  const SKJULT = '<span class="tm-skjult" aria-hidden="true"><i>?</i><i>?</i><i>?</i><i>?</i></span>';
  const GREP = '<svg class="tm-grep-ikon" viewBox="0 0 12 18" aria-hidden="true" focusable="false"><circle cx="3" cy="3" r="1.7"/><circle cx="9" cy="3" r="1.7"/><circle cx="3" cy="9" r="1.7"/><circle cx="9" cy="9" r="1.7"/><circle cx="3" cy="15" r="1.7"/><circle cx="9" cy="15" r="1.7"/></svg>';

  let H; // the actions, so one action can call another
  let opptatt = false; // the year is rolling in
  let sluppet = 0; // when a drag ended: a click right after it must not count as a tap on a gap

  const pagar = (S) => !!(S.spill && !S.spill.ferdig);
  const erRekord = (sp) => sp.modus === "rekord";
  // Today's round lives in S.dag (never in S.spill), and is played on the screen «dag».
  const erDag = (sp) => !!sp && sp.modus === "dagens";
  const paTur = (S) => !!S && (S.skjerm === "tur" || S.skjerm === "dag");
  const spNa = (S) => (S && S.skjerm === "dag" ? S.dag : S && S.spill); // the timeline on screen
  const lagNavn = (i) => R.lagNavn(i);
  const deltaker = (sp, i) => (sp.modus === "lag" ? lagNavn(i) : R.navn(i));
  // A team is the mascot on a disc in the team colour (as in Mimen and Nynneren).
  const lagFigur = (i, klasse) => `<span class="tm-lagfigur${klasse ? " " + klasse : ""}" style="--lf: ${R.LAG[i % R.LAG.length].farge}" aria-hidden="true">${R.figur()}</span>`;
  const aarTekst = (a) => (a < 0 ? R.t("{n} f.Kr.", { n: -a }) : String(a));
  const kortTekst = (n) => R.flertall(n, "kort", "kort");
  // «2 spillere» / «2 lag» when too many share a line to name them all.
  const flereTekst = (sp, n) => (sp.modus === "lag" ? R.flertall(n, "lag", "lag") : R.flertall(n, "spiller", "spillere"));
  // Where a gap is: «før 1905», «etter 1905» or «mellom 1905 og 1969».
  const hvorTekst = (f, e) => (f == null ? R.t("før {aar}", { aar: e }) : e == null ? R.t("etter {aar}", { aar: f }) : R.t("mellom {fra} og {til}", { fra: f, til: e }));
  const rader = (sp) => sp.linjer.map((l, i) => (sp.modus === "lag" ? { lag: i, poeng: l.length } : { i, poeng: l.length })).filter((r) => !forlot(sp, r.i));
  const rekorder = () => R.les("tidsmaskinen.rekord", {}) || {};
  const rekordFor = (niva) => Number(rekorder()[niva]) || 0;
  // On the net (R.nett, rusj/kit/nett.js): seat i is player i on its own phone, each with a
  // timeline of its own («Hver for seg»). Where the card lies is this phone's own until «Sjekk året»:
  // that is the move (with the gap), and «Neste» another. The deck is shuffled from the room's seed,
  // so every phone draws the same cards. A seat that left is skipped and is not ranked.
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const erJeg = (sp, i) => paNett(sp) && R.nett.erMeg(i);
  const andres = (sp) => paNett(sp) && !R.nett.erMeg(sp.tur); // another phone has the turn
  const kanSpille = (sp) => !paNett(sp) || (R.nett.erMeg(sp.tur) && !R.nett.venter());
  const forlot = (sp, i) => paNett(sp) && sp.ute.includes(i);
  // A seat's place in the round (on the net another seat may begin; on one phone it is the seat).
  const plass = (sp, i) => (i - (sp.forste || 0) + sp.deltakere) % sp.deltakere;

  function passer(o, h) {
    if (!o.kategorier.includes(h.k)) return false;
    if (o.niva === "lett") return h.n <= 2; // well-known events
    if (o.niva === "vanskelig") return h.n === 3;
    return true;
  }
  const antallI = (o) => ALLE.reduce((s, h) => s + (passer(o, h) ? 1 : 0), 0);

  // Draw a card that hasn't been used in this game (the deck also avoids repeats between games).
  function trekk(sp) {
    const brukt = new Set(sp.brukt);
    if (paNett(sp) || erDag(sp)) {
      // On the net: the next card of the room's deck (shuffled from its seed) that is not used.
      // Today's round: the next of the day's six.
      const k = sp.bunke.find((x) => !brukt.has(x));
      if (k == null) return -1;
      sp.brukt.push(k);
      return k;
    }
    // «Blandet»: every other card or so is well known, though two of three in the deck are hard.
    // (Online the deck is shuffled whole: phones with an older page must draw the same cards.)
    const kjent = R.heltall(0, 1) === 1;
    let i = sp.filter.niva === "blandet" ? stokk.neste((x) => !brukt.has(x) && passer(sp.filter, ALLE[x]) && ALLE[x].n <= 2 === kjent) : -1;
    if (i < 0 || brukt.has(i)) i = stokk.neste((x) => !brukt.has(x) && passer(sp.filter, ALLE[x]));
    if (i < 0 || brukt.has(i)) i = stokk.neste((x) => !brukt.has(x) && sp.filter.kategorier.includes(ALLE[x].k));
    if (i < 0 || brukt.has(i)) return -1;
    sp.brukt.push(i);
    return i;
  }

  // The gaps where a card from year a fits: every g with lo ≤ g ≤ hi (equal years fit on both sides).
  function luker(linje, a) {
    let lo = 0;
    while (lo < linje.length && ALLE[linje[lo]].a < a) lo++;
    let hi = lo;
    while (hi < linje.length && ALLE[linje[hi]].a <= a) hi++;
    return [lo, hi];
  }

  function nyttSpill(S) {
    const o = S.oppsett;
    const deltakere = o.modus === "spillere" ? R.klamp(S.antall || 2, 2, 10) : o.modus === "lag" ? o.lag : 1;
    const sp = {
      modus: o.modus,
      deltakere,
      mal: o.modus === "rekord" ? 0 : o.mal,
      filter: { kategorier: o.kategorier.slice(), niva: o.niva },
      linjer: [],
      tur: 0,
      runde: 1,
      kort: -1,
      plass: null,
      fase: "plasser", // plasser → svar → (next turn) plasser …
      svar: null,
      brukt: [],
      treff: Array(deltakere).fill(0),
      forsok: Array(deltakere).fill(0),
      rekke: 0,
      ferdig: false,
      slutt: null,
      vinnere: [],
      rekord: null,
    };
    for (let i = 0; i < deltakere; i++) {
      const k = trekk(sp);
      if (k < 0) return false;
      sp.linjer.push([k]); // everyone starts with one card, year showing
    }
    sp.kort = trekk(sp);
    if (sp.kort < 0) return false;
    S.spill = sp;
    return true;
  }

  // Who plays next, or -1 when the game is over. Once someone has reached the target, the round
  // is played to the end – but only by those who can still reach it this round.
  // (On the net the round begins with sp.forste, and a seat that left is skipped.)
  function hvemNeste(sp) {
    if (erRekord(sp)) return sp.svar && sp.svar.riktig ? 0 : -1;
    if (erDag(sp)) return sp.res.length < sp.bunke.length ? 0 : -1;
    const n = sp.deltakere;
    if (sp.linjer.some((l) => l.length >= sp.mal)) {
      for (let p = plass(sp, sp.tur) + 1; p < n; p++) {
        const k = (p + (sp.forste || 0)) % n;
        if (sp.linjer[k].length >= sp.mal - 1 && !forlot(sp, k)) return k;
      }
      return -1;
    }
    if (!paNett(sp)) return (sp.tur + 1) % n;
    for (let d = 1; d <= n; d++) if (!forlot(sp, (sp.tur + d) % n)) return (sp.tur + d) % n;
    return -1;
  }

  const siKort = (sp) => R.si(R.t("{hvem}: {kort}. Hvor i tidslinja hører det hjemme?", { hvem: erRekord(sp) || erDag(sp) ? R.t("Nytt kort") : deltaker(sp, sp.tur), kort: ALLE[sp.kort].t }));

  // ---------- Pieces of the turn screen ----------

  function hodeHtml(sp) {
    if (erDag(sp)) return dagHodeHtml(sp);
    if (erRekord(sp)) {
      const best = rekordFor(sp.filter.niva);
      return `<div class="tm-hode tm-hode-rekord">
        <span class="tm-flamme" aria-hidden="true">🔥</span>
        <div class="tm-hvem"><p class="etikett">${esc(R.t("Rekka di"))}</p><h1 id="skjerm-tittel">${esc(R.t("{n} på rad", { n: sp.rekke }))}</h1></div>
        <p class="tm-best"><span>${esc(R.t("Rekord"))}</span><b>${best || "–"}</b></p>
      </div>`;
    }
    const i = sp.tur;
    const antall = sp.linjer[i].length;
    const merke = sp.modus === "lag" ? lagFigur(i) : R.avatar(i, "mid");
    const pips = Array.from({ length: sp.mal }, (_, n) => `<i class="${n < antall ? "fylt" : ""}"></i>`).join("");
    return `<div class="tm-hode">
      ${merke}
      <div class="tm-hvem"><p class="etikett">${esc(sp.modus === "lag" ? R.t("Lagets tur") : andres(sp) ? R.t("På tur") : R.t("Din tur"))}</p><h1 id="skjerm-tittel">${esc(deltaker(sp, i))}</h1></div>
      <div class="tm-mal" role="img" aria-label="${esc(R.t("{n} av {av} kort", { n: antall, av: sp.mal }))}"><span class="tm-pips" aria-hidden="true">${pips}</span><span class="tm-mal-tall" aria-hidden="true">${antall}<small>/${sp.mal}</small></span></div>
    </div>`;
  }

  // o.bareVis: on the net, the card on the phones that watch (it cannot be dragged there).
  function handKortHtml(k, o = {}) {
    const h = ALLE[k];
    const kat = KAT[h.k];
    return `<article class="tm-kort" id="tm-hand"${o.bareVis ? "" : ' data-dra="hand"'} style="--kf: ${kat.farge}" aria-label="${esc(R.t("Kortet: {kort}. Året er skjult.", { kort: h.t }))}">
      <div class="tm-kort-topp"><span class="tm-kat"><span aria-hidden="true">${kat.ikon}</span> ${esc(kat.kort)}</span>${o.bareVis ? "" : `<span class="tm-grep" aria-hidden="true">${GREP}<span class="tm-grep-tekst">${esc(R.t("Dra meg"))}</span></span>`}</div>
      <p class="tm-kort-tekst">${esc(h.t)}</p>
      <div class="tm-kort-fot">${SKJULT}<span class="tm-kort-hint">${esc(R.t("Når skjedde det?"))}</span></div>
    </article>`;
  }

  function handHtml(sp) {
    // On the net, on the phones that watch: the card, and who is finding its place.
    // (While the year rolls in, the card lies in the timeline.)
    if (andres(sp)) {
      const hvem = deltaker(sp, sp.tur);
      const kort = sp.plass == null ? handKortHtml(sp.kort, { bareVis: true }) : "";
      return `<section class="tm-hand${kort ? "" : " tm-hand-tom"}" aria-label="${esc(R.t("Kortet til {navn}", { navn: hvem }))}">${kort}<p class="tm-hjelp">${esc(R.t("Venter på {navn} …", { navn: hvem }))}</p></section>`;
    }
    if (sp.plass == null) {
      // The how-to line is for a player's first card; after that the timeline gets the room.
      const hjelp = sp.forsok[sp.tur]
        ? ""
        : `<p class="tm-hjelp">${esc(R.t("Dra kortet inn i tidslinja – eller trykk på {pluss} der det skal ligge.")).replace("{pluss}", '<b aria-hidden="true">+</b>')}</p>`;
      return `<section class="tm-hand" aria-label="${esc(R.t("Kortet du trakk"))}">${handKortHtml(sp.kort)}${hjelp}</section>`;
    }
    return `<section class="tm-hand tm-hand-tom" aria-label="${esc(R.t("Kortet du trakk"))}"><p class="tm-hjelp"><span aria-hidden="true">↓</span> ${esc(R.t("Kortet ligger i tidslinja. Flytt det – eller sjekk året!"))}</p></section>`;
  }

  function domHtml(sp) {
    const s = sp.svar;
    const h = ALLE[s.kort];
    const hendelse = `${esc(h.t)}: <b class="tm-dom-aar">${esc(aarTekst(h.a))}</b>`;
    let ord;
    let tekst;
    if (s.riktig) {
      const mal = !erRekord(sp) && !erDag(sp) && sp.linjer[sp.tur].length >= sp.mal;
      ord = mal ? R.t("Mål!") : R.t("Riktig!");
      if (mal) tekst = esc(R.t("{navn} har {kort}!", { navn: deltaker(sp, sp.tur), kort: kortTekst(sp.mal) }) + (hvemNeste(sp) >= 0 ? " " + R.t("Runden spilles ferdig, så alle får like mange forsøk.") : ""));
      else tekst = `${hendelse}. ${esc(erRekord(sp) ? (sp.rekke % 5 === 0 ? R.t("{n} på rad – rekka vokser!", { n: sp.rekke }) : R.t("Rekka vokser!")) : R.t("Kortet blir liggende."))}`;
    } else {
      ord = R.t("Nesten!"); // one word for every miss, in every mode
      tekst = `${hendelse}. ${esc(R.t("Kortet kastes."))}`;
    }
    return `<div class="tm-dom ${s.riktig ? "riktig" : "feil"}" role="status"><span class="tm-dom-ord">${esc(ord)}</span><span class="tm-dom-tekst">${tekst}</span></div>`;
  }

  const aarKlasse = (a) => (aarTekst(a).length > 4 ? " lang" : "");

  function radHtml(k, klasse) {
    const h = ALLE[k];
    const merke = klasse === "tm-fersk" ? '<span class="tm-merke" aria-hidden="true">✓</span><span class="vh"> – ' + esc(R.t("nytt kort")) + "</span>" : "";
    return `<li class="tm-rad${klasse ? " " + klasse : ""}" style="--kf: ${KAT[h.k].farge}"><span class="tm-aar${aarKlasse(h.a)}">${esc(aarTekst(h.a))}</span><span class="tm-rad-tekst">${esc(h.t)}</span>${merke}</li>`;
  }

  // The drawn card lying in the timeline (or flying under the finger).
  function nyKortHtml(k, o = {}) {
    const h = ALLE[k];
    const aar = o.aar ? `<span class="tm-aar tm-vindu${aarKlasse(h.a)}">${esc(aarTekst(h.a))}</span>` : `<span class="tm-aar tm-vindu">${SKJULT}<span class="vh">${esc(R.t("Året er skjult"))}</span></span>`;
    const slutt = o.feil ? '<span class="tm-merke feil" aria-hidden="true">✗</span><span class="vh"> – ' + esc(R.t("feil plass")) + "</span>" : o.dra ? `<span class="tm-grep" aria-hidden="true">${GREP}</span>` : "";
    return `<div class="tm-rad tm-ny-kort${o.feil ? " tm-feil" : ""}"${o.dra ? ' data-dra="linje"' : ""} style="--kf: ${KAT[h.k].farge}">${aar}<span class="tm-rad-tekst">${esc(h.t)}</span>${slutt}</div>`;
  }

  function lukeHtml(sp, linje, g) {
    const f = g > 0 ? aarTekst(ALLE[linje[g - 1]].a) : null;
    const e = g < linje.length ? aarTekst(ALLE[linje[g]].a) : null;
    const hvor = hvorTekst(f, e);
    const synlig = f == null ? R.t("Før {aar}", { aar: e }) : e == null ? R.t("Etter {aar}", { aar: f }) : "";
    const her = sp.plass === g;
    return `<li class="tm-luke${her ? " tm-her" : ""}" data-luke="${g}">
      <button class="tm-gap" data-h="plasser" data-v="${g}" aria-label="${esc(R.t("Legg kortet {hvor}", { hvor }))}"${andres(sp) ? " disabled" : ""}><span class="tm-pluss" aria-hidden="true">+</span>${synlig ? `<span class="tm-gap-tekst" aria-hidden="true">${esc(synlig)}</span>` : ""}</button>
      ${her ? nyKortHtml(sp.kort, { dra: true }) : ""}
    </li>`;
  }

  function linjeHtml(sp) {
    const linje = sp.linjer[sp.tur];
    const s = sp.fase === "svar" ? sp.svar : null;
    const deler = [];
    if (!s) {
      for (let g = 0; g <= linje.length; g++) {
        deler.push(lukeHtml(sp, linje, g));
        if (g < linje.length) deler.push(radHtml(linje[g]));
      }
    } else if (s.riktig) {
      linje.forEach((k, n) => deler.push(radHtml(k, n === s.plass ? "tm-fersk" : "")));
    } else {
      // The card where it was put (wrong) and a ghost where it belonged.
      const fasit = s.plass < s.lo ? s.lo : s.hi;
      const h = ALLE[s.kort];
      for (let g = 0; g <= linje.length; g++) {
        if (g === s.plass) deler.push(`<li class="tm-ny tm-kastet">${nyKortHtml(s.kort, { aar: true, feil: true })}</li>`);
        if (g === fasit)
          deler.push(`<li class="tm-spokelse"><span class="tm-aar${aarKlasse(h.a)}">${esc(aarTekst(h.a))}</span><span class="tm-rad-tekst">${esc(R.t("Her hørte det hjemme"))}</span></li>`);
        if (g < linje.length) deler.push(radHtml(linje[g]));
      }
    }
    const antall = linje.length;
    return `<section class="tm-linje-boks" aria-labelledby="tm-linje-tittel">
      <div class="tm-linje-hode"><h2 id="tm-linje-tittel">${esc(R.t("Tidslinja"))}</h2><span class="tall">${kortTekst(antall)}</span></div>
      <ol class="tm-linje${s ? " tm-ferdig" : ""}">${deler.join("")}</ol>
    </section>`;
  }

  function dokkHtml(sp) {
    // Today's round has no «Avslutt»: back home keeps it as it is, and it waits there.
    if (erDag(sp)) {
      if (sp.fase === "plasser") return R.ui.dokk(R.ui.knapp(R.t("Sjekk året!"), "sjekk", { variant: "stor", id: "tm-sjekk", av: sp.plass == null }));
      return R.ui.dokk(R.ui.knapp(hvemNeste(sp) >= 0 ? R.t("Neste kort") : R.t("Se resultatet"), "neste", { id: "tm-neste" }));
    }
    const lenker = R.ui.lenkerad(erRekord(sp) ? "" : R.ui.lenke(R.t("Stillingen"), "stilling"), R.ui.lenke(R.t("Avslutt"), "avslutt"));
    // On the net, on the phones that watch: the one whose turn it is checks the year and goes on.
    if (andres(sp) && !sp.ferdig) return R.ui.dokk(R.ui.knapp(R.t("Venter på {navn} …", { navn: deltaker(sp, sp.tur) }), sp.fase === "plasser" ? "sjekk" : "neste", { variant: sp.fase === "plasser" ? "stor" : "", id: sp.fase === "plasser" ? "tm-sjekk" : "tm-neste", av: true }), lenker);
    if (sp.fase === "plasser") return R.ui.dokk(R.ui.knapp(R.t("Sjekk året!"), "sjekk", { variant: "stor", id: "tm-sjekk", av: sp.plass == null }), lenker);
    const neste = hvemNeste(sp);
    let tekst = R.t("Til kåringen");
    if (erRekord(sp)) tekst = sp.svar.riktig ? R.t("Trekk neste kort") : R.t("Se resultatet");
    else if (neste >= 0) tekst = R.t("Neste: {navn}", { navn: deltaker(sp, neste) });
    return R.ui.dokk(R.ui.knapp(tekst, "neste", { id: "tm-neste" }), lenker);
  }

  const turSkjerm = (S) => {
    const sp = spNa(S);
    const topp = `${hodeHtml(sp)}${sp.fase === "svar" ? domHtml(sp) : handHtml(sp)}`;
    // On its side, the card and the buttons are one column that follows the scrolling, next to
    // the timeline. Upright, the buttons come last (and stick to the bottom).
    return LIGGENDE.matches ? `<div class="tm-venstre">${topp}${dokkHtml(sp)}</div>${linjeHtml(sp)}` : `${topp}${linjeHtml(sp)}${dokkHtml(sp)}`;
  };

  // Scroll so the element is in view: under the top bar and above what the dock covers.
  function iSikte(el) {
    if (!el) return;
    const b = el.getBoundingClientRect();
    const dokk = R.$("#skjerm .dokk");
    const fast = dokk && getComputedStyle(dokk).position === "sticky";
    const bunn = fast ? dokk.getBoundingClientRect().top : window.innerHeight;
    if (b.top < 70 || b.bottom > bunn - 8) el.scrollIntoView({ block: "center", behavior: R.rolig() ? "auto" : "smooth" });
  }

  // ---------- Moving the card: FLIP from where it was to where it lands ----------

  function flyFra(el, fra) {
    if (!el || !fra || R.rolig() || !el.animate) return;
    const til = el.getBoundingClientRect();
    if (!til.width) return;
    const dx = fra.left - til.left;
    const dy = fra.top - til.top;
    const s = Math.max(0.6, Math.min(1.6, fra.width / til.width));
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${s})`, transformOrigin: "0 0", opacity: 0.75 },
        { transform: "none", transformOrigin: "0 0", opacity: 1 },
      ],
      { duration: 340, easing: "cubic-bezier(0.2, 0.9, 0.3, 1.1)" },
    );
  }

  function plasser(sp, g, fra) {
    sp.plass = g;
    R.skjulToast(); // «Dra kortet inn i tidslinja!» has done its job
    R.vis();
    const ny = R.$("#skjerm .tm-ny-kort");
    iSikte(ny); // «Sjekk året!» has come into the dock: the card must not end up behind it
    flyFra(ny, fra);
    R.lyd.pop();
    R.vibrer(12);
    const linje = sp.linjer[sp.tur];
    const f = g > 0 ? aarTekst(ALLE[linje[g - 1]].a) : null;
    const e = g < linje.length ? aarTekst(ALLE[linje[g]].a) : null;
    R.si(R.t("Kortet ligger {hvor}. Trykk «Sjekk året» når dere er sikre.", { hvor: hvorTekst(f, e) }));
  }

  // ---------- Drag & drop ----------
  // The card (in the hand or already in the timeline) follows the finger as a compact copy; the
  // timeline opens a slot where it would land. Which slot is decided from the middle of every row
  // measured once at the start, so the opening slot never makes the target jump back and forth.

  let dra = null;
  const lukeEl = (g) => R.$(`#skjerm .tm-luke[data-luke="${g}"]`);

  function draStart(e) {
    if (dra || opptatt || (e.button != null && e.button > 0)) return;
    const el = e.target.closest && e.target.closest("[data-dra]");
    const S = R.S;
    const sp = spNa(S);
    if (!el || !paTur(S) || !sp || sp.fase !== "plasser" || R.arkApent() || !kanSpille(sp)) return;
    const b = el.getBoundingClientRect();
    dra = { id: e.pointerId, el, kilde: el.dataset.dra, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, ox: e.clientX - b.left, aktiv: false, mal: null };
    try {
      el.setPointerCapture(e.pointerId);
    } catch (feil) {
      /* not every pointer can be captured */
    }
    if (e.pointerType === "mouse") e.preventDefault(); // no text selection
  }

  function loft() {
    const sp = spNa(R.S);
    const liste = R.$("#skjerm .tm-linje");
    if (!liste) return false;
    dra.aktiv = true;
    if (dra.kilde === "linje") dra.el.closest(".tm-luke").classList.add("tm-loftet");
    else dra.el.classList.add("tm-loftet");
    document.documentElement.classList.add("tm-drar");
    const lb = liste.getBoundingClientRect();
    const klon = document.createElement("div");
    klon.className = "tm-flyt";
    klon.setAttribute("aria-hidden", "true");
    klon.innerHTML = nyKortHtml(sp.kort);
    klon.style.width = Math.round(lb.width) + "px";
    document.body.appendChild(klon);
    dra.klon = klon;
    dra.kh = klon.offsetHeight;
    dra.kb = klon.offsetWidth;
    dra.ox = R.klamp(dra.ox, 30, dra.kb - 30);
    dra.venstre = lb.left;
    // Measure the timeline once, without the card in it.
    const sy = window.scrollY;
    dra.topp = lb.top + sy;
    dra.midt = R.$$("#skjerm .tm-linje > .tm-rad").map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + sy + b.height / 2;
    });
    const enLuke = R.$("#skjerm .tm-linje > .tm-luke .tm-gap");
    dra.lukeH = enLuke ? enLuke.getBoundingClientRect().height : 44;
    dra.slot = Math.max(dra.kh + 12, dra.lukeH);
    liste.style.setProperty("--tm-slot", dra.slot + "px");
    // Where holding the card scrolls the page: near the top, and near the dock when it sticks to
    // the bottom (on its side it lies beside the timeline, so the edge of the screen counts).
    const dokk = R.$("#skjerm .dokk");
    const fast = dokk && getComputedStyle(dokk).position === "sticky";
    dra.bunnSone = fast ? dokk.getBoundingClientRect().top + 10 : window.innerHeight;
    dra.toppSone = Math.min(120, Math.round(window.innerHeight * 0.22));
    // On its side the card comes from the column beside the timeline, so the copy follows the finger.
    dra.fri = LIGGENDE.matches;
    R.lyd.pop();
    R.vibrer(12);
    dra.raf = requestAnimationFrame(autoRull);
    return true;
  }

  // Which gap the card's middle (in page coordinates) points at, or null above (or beside) the timeline.
  function malFor(y) {
    if (y < dra.topp - 24 || (dra.fri && dra.x < dra.venstre - 30)) return null;
    const ekstra = dra.slot - dra.lukeH;
    let g = 0;
    dra.midt.forEach((m, k) => {
      if (m + (dra.mal != null && k >= dra.mal ? ekstra : 0) < y) g = k + 1;
    });
    return g;
  }

  function settMal(g) {
    if (g === dra.mal) return;
    const gammel = dra.mal != null && lukeEl(dra.mal);
    if (gammel) gammel.classList.remove("tm-mal");
    dra.mal = g;
    const ny = g != null && lukeEl(g);
    if (ny) ny.classList.add("tm-mal");
    R.vibrer(6);
  }

  function flyttKlon() {
    const x = dra.fri ? R.klamp(dra.x - dra.ox, 4, Math.max(4, window.innerWidth - dra.kb - 4)) : dra.venstre + (dra.x - dra.x0) * 0.25;
    const y = dra.y - dra.kh / 2;
    dra.klon.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) rotate(-1.5deg)`; // sprak-ok
    settMal(malFor(dra.y + window.scrollY));
  }

  // Near the top or the action area: scroll the page while the card is held there.
  function autoRull() {
    if (!dra || !dra.aktiv) return;
    let v = 0;
    if (dra.y > dra.bunnSone - 40) v = Math.min(18, (dra.y - (dra.bunnSone - 40)) / 3 + 2);
    else if (dra.y < dra.toppSone) v = -Math.min(18, (dra.toppSone - dra.y) / 3 + 2);
    if (v) {
      const for0 = window.scrollY;
      window.scrollBy(0, v);
      if (window.scrollY !== for0) flyttKlon();
    }
    dra.raf = requestAnimationFrame(autoRull);
  }

  function draFlytt(e) {
    if (!dra || e.pointerId !== dra.id) return;
    dra.x = e.clientX;
    dra.y = e.clientY;
    if (!dra.aktiv) {
      if (Math.hypot(dra.x - dra.x0, dra.y - dra.y0) < 8) return;
      if (!loft()) {
        dra = null;
        return;
      }
    }
    if (e.cancelable) e.preventDefault();
    flyttKlon();
  }

  function rydd(d) {
    cancelAnimationFrame(d.raf);
    document.documentElement.classList.remove("tm-drar");
    if (d.klon && d.klon.parentNode) d.klon.remove();
  }

  function draSlutt(e) {
    if (!dra || e.pointerId !== dra.id) return;
    const d = dra;
    dra = null;
    if (!d.aktiv) {
      if (e.type === "pointerup" && d.kilde === "hand") {
        // A tap instead of a drag: the card wiggles and the how-to line under it lights up –
        // or comes as a toast at the top when the line isn't there any more.
        const hjelp = R.$("#skjerm .tm-hand .tm-hjelp");
        if (hjelp) {
          hjelp.classList.remove("tm-blunk");
          void hjelp.offsetWidth;
          hjelp.classList.add("tm-blunk");
        } else R.toast(R.t("Dra kortet inn i tidslinja!"), { topp: true });
        d.el.classList.remove("tm-vrikk");
        void d.el.offsetWidth;
        d.el.classList.add("tm-vrikk");
      }
      return;
    }
    cancelAnimationFrame(d.raf);
    sluppet = performance.now();
    const S = R.S;
    const sp = spNa(S);
    const mal = e.type === "pointercancel" ? (d.kilde === "linje" ? sp && sp.plass : null) : d.mal;
    // Wait for the click that follows the release, so it lands on the old screen.
    setTimeout(() => slipp(d, mal), 0);
  }

  function slipp(d, mal) {
    const S = R.S;
    const sp = spNa(S);
    if (!sp || !paTur(S) || sp.fase !== "plasser") return rydd(d);
    const fra = d.klon.getBoundingClientRect();
    rydd(d);
    if (mal == null) {
      const varLagt = sp.plass != null;
      sp.plass = null;
      R.vis();
      if (varLagt) R.lyd.sveip();
      return;
    }
    plasser(sp, mal, fra);
  }

  function avbrytDra() {
    if (!dra) return;
    const d = dra;
    dra = null;
    rydd(d);
  }

  document.addEventListener("pointerdown", draStart);
  document.addEventListener("pointermove", draFlytt, { passive: false });
  document.addEventListener("pointerup", draSlutt);
  document.addEventListener("pointercancel", draSlutt);
  document.addEventListener("contextmenu", (e) => {
    if (e.target.closest && e.target.closest("[data-dra]")) e.preventDefault();
  });

  // The phone is turned: draw the turn again with the layout that fits (not while the year rolls –
  // the screen is drawn anew right after that anyway).
  function snudd() {
    const S = R.S;
    if (!paTur(S) || !spNa(S) || opptatt) return;
    avbrytDra();
    R.vis();
  }
  if (LIGGENDE.addEventListener) LIGGENDE.addEventListener("change", snudd);
  else if (LIGGENDE.addListener) LIGGENDE.addListener(snudd);

  // ---------- The reveal: the year rolls in, digit by digit ----------

  function rullInn(a, riktig) {
    return new Promise((ferdig) => {
      const kort = R.$("#skjerm .tm-ny-kort");
      const vindu = kort && kort.querySelector(".tm-vindu");
      if (!kort || !vindu) return ferdig();
      const knapp = R.$("#tm-sjekk");
      if (knapp) knapp.classList.add("tm-venter");
      iSikte(kort);
      const siffer = String(Math.abs(a)).split("").map(Number);
      vindu.className = "tm-aar tm-vindu" + aarKlasse(a);
      vindu.innerHTML = `<span class="tm-rull" aria-hidden="true">${siffer.map(() => `<span class="tm-hjul"><span class="tm-strimmel">${STRIMMEL}</span></span>`).join("")}${a < 0 ? `<span class="tm-fkr">${esc(R.t("f.Kr."))}</span>` : ""}</span>`;
      kort.classList.add("tm-ruller");
      const strimler = R.$$(".tm-strimmel", vindu);
      const dom = () => {
        kort.classList.remove("tm-ruller");
        kort.classList.add(riktig ? "tm-riktig" : "tm-feil");
        if (riktig) {
          R.lyd.riktig();
          R.vibrer([30, 40, 70]);
        } else {
          R.lyd.feil();
          R.vibrer(140);
        }
        setTimeout(ferdig, R.rolig() ? 350 : 850);
      };
      if (R.rolig()) {
        strimler.forEach((s, j) => (s.style.transform = `translateY(${-(21 + siffer[j]) * 1.1}em)`));
        return setTimeout(dom, 250);
      }
      void vindu.offsetWidth;
      const varighet = (j) => 950 + j * 300;
      const total = varighet(strimler.length - 1);
      R.lyd.trommevirvel(total / 1000);
      strimler.forEach((s, j) => {
        s.style.transitionDuration = varighet(j) + "ms";
        s.style.transform = `translateY(${-(21 + siffer[j]) * 1.1}em)`;
        if (j < strimler.length - 1)
          setTimeout(() => {
            R.lyd.tikk();
            R.vibrer(8);
          }, varighet(j));
      });
      setTimeout(dom, total + 60);
    });
  }

  // ---------- End ----------

  function avslutt(S, grunn) {
    const sp = S.spill;
    sp.ferdig = true;
    sp.slutt = grunn;
    if (erRekord(sp)) {
      const alle = rekorder();
      const forrige = Number(alle[sp.filter.niva]) || 0;
      sp.rekord = { forrige, ny: sp.rekke > forrige };
      if (sp.rekord.ny) R.skriv("tidsmaskinen.rekord", Object.assign({}, alle, { [sp.filter.niva]: sp.rekke }));
    } else {
      const topp = Math.max(...sp.linjer.map((l) => l.length));
      sp.vinnere = sp.linjer.map((l, i) => (l.length === topp ? i : -1)).filter((i) => i >= 0);
      R.kveld.registrer(rader(sp));
    }
    R.statistikk("ferdig", { modus: sp.modus, runder: sp.runde, kort: sp.treff.reduce((s, n) => s + n, 0), rekke: sp.rekke, grunn });
    R.gaTil("slutt");
  }

  function vurdering(n) {
    if (n >= 15) return R.t("Utrolig! Du reiser gjennom historien som en ekte tidsreisende.");
    if (n >= 10) return R.t("Fantastisk! Du har tidslinja i blodet.");
    if (n >= 6) return R.t("Imponerende! Du vet når ting skjedde.");
    if (n >= 3) return R.t("Godt jobba! Neste gang blir rekka enda lengre.");
    if (n >= 1) return R.t("En fin start – tidsmaskinen er klar for en ny tur.");
    return R.t("Det kan skje den beste. Prøv igjen!");
  }

  const miniHtml = (linje, fersk) =>
    `<ol class="tm-mini">${linje.map((k) => `<li${k === fersk ? ' class="tm-fersk"' : ""}><b>${esc(aarTekst(ALLE[k].a))}</b><span>${esc(ALLE[k].t)}</span></li>`).join("")}</ol>`;

  function tidslinjerHtml(sp) {
    const rekke = sp.linjer
      .map((l, i) => ({ l, i }))
      .sort((x, y) => y.l.length - x.l.length)
      .map(({ l, i }) => {
        const merke = sp.modus === "lag" ? lagFigur(i, "mini") : R.avatar(i);
        return `<section class="tm-tavle"><h3>${merke}<span class="tm-tavle-navn">${esc(deltaker(sp, i))}</span><span class="tall">${kortTekst(l.length)}</span></h3>${miniHtml(l)}</section>`;
      })
      .join("");
    return `<h2 id="ark-tittel">${esc(R.t("Tidslinjene"))}</h2>${rekke}<button class="knapp" data-h="lukk-ark">${esc(R.t("Lukk"))}</button>`;
  }

  function rekordSlutt(sp) {
    const n = sp.rekke;
    const rek = sp.rekord || { forrige: 0, ny: false };
    const stempel = rek.ny && rek.forrige > 0 ? `<div class="stempel-sted"><span class="stempel mynte">${esc(R.t("Ny rekord!"))}</span></div>` : "";
    const om = rek.ny
      ? rek.forrige > 0
        ? R.t("Forrige rekord var {n} på rad.", { n: rek.forrige })
        : R.t("Det er rekorden din – klarer du å slå den?")
      : rek.forrige > 0
        ? R.t("Rekorden din er {n} på rad.", { n: rek.forrige })
        : "";
    const s = sp.svar;
    const glapp =
      sp.slutt === "feil" && s && !s.riktig
        ? `<div class="tm-glapp"><p class="etikett">${esc(R.t("Her glapp det"))}</p><p><b>${esc(aarTekst(ALLE[s.kort].a))}</b> ${esc(ALLE[s.kort].t)}</p></div>`
        : "";
    const linje = sp.linjer[0];
    return `
      <div class="banner aksent">${R.figur()}<p class="etikett">${esc(R.t("Rekka di"))}</p><h1 id="skjerm-tittel">${esc(n === 0 ? R.t("Første kort glapp!") : R.t("{n} på rad!", { n }))}</h1><p class="ingress">${esc(vurdering(n))}</p></div>
      ${stempel}
      ${om ? `<p class="hjelp">${esc(om)}</p>` : ""}
      ${glapp}
      <section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Tidslinja di"))}</h2><span class="tall">${kortTekst(linje.length)}</span></div>${miniHtml(linje)}</section>
      ${R.ui.flereSpill({})}
      ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "endre"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
  }

  // An award next to the winner: the longest journey through time in one timeline.
  function prisHtml(sp) {
    const spenn = sp.linjer.map((l) => {
      const fra = ALLE[l[0]].a;
      const til = ALLE[l[l.length - 1]].a;
      return til - fra - (fra < 0 && til > 0 ? 1 : 0); // there was no year 0
    });
    const lengst = Math.max(...spenn);
    if (lengst <= 0) return "";
    const hvem = spenn.map((s, i) => (s === lengst ? i : -1)).filter((i) => i >= 0);
    const navn = hvem.length > 3 ? flereTekst(sp, hvem.length) : R.ramsOpp(hvem.map((i) => deltaker(sp, i)));
    const l = sp.linjer[hvem[0]];
    const tekst =
      hvem.length === 1
        ? R.t("Fra {fra} til {til} – {aar} år.", { fra: aarTekst(ALLE[l[0]].a), til: aarTekst(ALLE[l[l.length - 1]].a), aar: R.tall(lengst), n: lengst })
        : R.t("{aar} år fra første til siste kort.", { aar: R.tall(lengst), n: lengst });
    return `<div class="papirboks tm-pris">
      <span class="tm-pris-ikon" aria-hidden="true">⏳</span>
      <div><p class="etikett">${esc(R.t("Lengste tidsreise"))}</p><p class="tm-pris-navn">${esc(navn)}</p><p>${esc(tekst)}</p></div>
    </div>`;
  }

  function sluttSkjerm(S) {
    const sp = S.spill;
    if (erRekord(sp)) return rekordSlutt(sp);
    const v = sp.vinnere;
    const topp = sp.linjer[v[0]].length;
    const navn = v.length > 3 ? flereTekst(sp, v.length) : R.ramsOpp(v.map((i) => deltaker(sp, i)));
    const etikett = sp.slutt === "tom" ? R.t("Kortstokken er tom") : v.length > 1 ? R.t("Delt seier!") : sp.modus === "lag" ? R.t("Vinnerlaget") : R.t("Tidsreisens mester");
    const ingress =
      sp.slutt === "mal"
        ? R.t("Først til {kort} – etter {runder}.", { kort: kortTekst(sp.mal), runder: R.flertall(sp.runde, "runde", "runder") })
        : v.length > 1
          ? R.t("Like mange kort i tidslinja: {n}.", { n: topp })
          : R.t("Flest kort i tidslinja: {n}.", { n: topp });
    return `
      <div class="banner aksent">${R.figur()}<p class="etikett">${esc(etikett)}</p><h1 id="skjerm-tittel">${esc(R.t("{navn} vinner!|{navn} vinner!", { navn, n: v.length }))}</h1><p class="ingress">${esc(ingress)}</p></div>
      ${R.ui.pall(rader(sp))}
      ${R.ui.poengliste(rader(sp))}
      ${prisHtml(sp)}
      <div class="stabel">${R.ui.knapp2(R.t("Se tidslinjene"), "tidslinjer", { ikon: "🗂️" })}</div>
      ${
        paNett(sp)
          ? R.nett.sluttDokk()
          : `${R.ui.flereSpill(sp.modus === "spillere" ? { antall: sp.deltakere } : {})}
      ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "endre"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`
      }`;
  }

  // Celebrate in proportion: fanfare and confetti for a win or a strong streak (on the net: on the
  // winner's phone).
  function feir(sp) {
    const sterk = erRekord(sp) ? (sp.rekord && sp.rekord.ny && sp.rekord.forrige > 0) || sp.rekke >= 8 : !paNett(sp) || sp.vinnere.some((i) => erJeg(sp, i));
    if (sterk) {
      R.lyd.fanfare();
      R.konfetti();
    } else R.lyd.pling();
  }

  // ---------- «Dagens tidslinje»: one round a day, alone ----------
  // S.dag is today's round, in the shape of a game (modus "dagens", one timeline, the day's six
  // cards in sp.bunke, sp.res = right or wrong per card). It is made from the date the first time
  // it is opened and never again that day: a check is saved before the year rolls in, and the last
  // one settles the day at once. It belongs to the date it was made for – finished after midnight,
  // it still counts for that date (the front page hears of it only on its own day); the button on
  // home always opens the day it is when tapped. S.daglig is the log:
  // { dager: { "2026-12-10": { n: right cards, rad: "110101" } }, rekke, beste, sistNr }.
  // There is no practice round of the day's cards: after the round every year is known.

  const FILER = Object.fromEntries(Dag.KATER.map((k) => [k, D["hendelser-" + k] || []]));
  const tilIndeks = (nokkel) => {
    const [k, i] = String(nokkel).split(":");
    const n = Number(i);
    return Number.isInteger(FRA[k]) && FILER[k] && Number.isInteger(n) && n >= 0 && n < FILER[k].length ? FRA[k] + n : -1;
  };
  const datoNr = (tekst) => Math.floor(Date.UTC(Number(tekst.slice(0, 4)), Number(tekst.slice(5, 7)) - 1, Number(tekst.slice(8, 10))) / 86400000);
  const dagCache = new Map();
  // The day's seven cards as indices in ALLE: [the start card, the six to place in order], or null.
  function dagKort(dato) {
    if (!dagCache.has(dato)) {
      const v = Dag.velg(FILER, R.sprak, datoNr(dato) - Dag.START);
      const k = v ? [v.anker, ...v.kort].map(tilIndeks) : [];
      dagCache.set(dato, k.length === Dag.ANTALL + 1 && k.every((i) => i >= 0) ? k : null);
    }
    return dagCache.get(dato);
  }

  const tomLogg = () => ({ dager: {}, rekke: 0, beste: 0, sistNr: 0 });
  // Days in a row with the day's round played; the streak lives until a whole day is skipped.
  const dagRekke = (S) => (S.daglig.sistNr >= R.dag().nr - 1 ? S.daglig.rekke || 0 : 0);
  const iDag = (S) => (S.dag && S.dag.dato === R.dag().tekst ? S.dag : null);
  const riktige = (res) => res.filter(Boolean).length;
  const resTekst = (n) => `${n}/${Dag.ANTALL}`; // «4/6» – also on the front page (at most 14 characters)
  const radTekst = (rad) => Array.from(rad, (r) => (r === "1" || r === true ? "✓" : "✗")).join("");
  let nyttDagsresultat = false; // the day's result was just made: celebrate when it shows

  function nyDag(S) {
    const d = R.dag();
    const k = dagKort(d.tekst);
    if (!k) return false;
    const sp = { modus: "dagens", dato: d.tekst, nr: d.nr, deltakere: 1, anker: k[0], linjer: [[k[0]]], tur: 0, runde: 1, bunke: k.slice(1), brukt: [], kort: -1, plass: null, fase: "plasser", svar: null, treff: [0], forsok: [0], rekke: 0, res: [], ferdig: false };
    sp.kort = trekk(sp);
    S.dag = sp;
    R.statistikk("start", { modus: "dagens" });
    return true;
  }

  // Today's round, or its result: the screen to show (null when the day has no cards).
  function apneDagens(S) {
    const d = R.dag();
    if (S.daglig.dager[d.tekst]) return "dagslutt";
    const sp = iDag(S);
    if (sp && !sp.ferdig) return "dag";
    return nyDag(S) ? "dag" : null;
  }

  // A card of the day is checked (the state is saved right after, before the year rolls in).
  function dagSjekket(S, sp, riktig) {
    sp.res.push(riktig);
    if (sp.res.length >= sp.bunke.length) ferdigDag(S, sp);
    else if (sp.dato === R.dag().tekst) R.dagligIGang({ tekst: `${sp.res.length}/${Dag.ANTALL}` });
  }

  function ferdigDag(S, sp) {
    if (sp.ferdig) return;
    sp.ferdig = true;
    const d = S.daglig;
    const n = riktige(sp.res);
    if (!d.dager[sp.dato]) {
      if (d.sistNr === sp.nr - 1) d.rekke += 1;
      else if (d.sistNr !== sp.nr) d.rekke = 1;
      d.sistNr = Math.max(d.sistNr || 0, sp.nr);
      d.beste = Math.max(d.beste || 0, d.rekke);
      d.dager[sp.dato] = { n, rad: sp.res.map((r) => (r ? "1" : "0")).join("") };
      const dager = Object.keys(d.dager).sort();
      for (const k of dager.slice(0, Math.max(0, dager.length - 400))) delete d.dager[k];
      // Every finished day counts for the streak (showing up is what counts), so it is «won».
      if (sp.dato === R.dag().tekst) R.dagligFerdig({ vunnet: true, rekke: d.rekke, res: resTekst(n) });
      nyttDagsresultat = true;
    }
    R.statistikk("ferdig", { modus: "dagens", kort: n });
  }

  // «Neste kort» / «Se resultatet» on the day's round.
  function dagNeste(S, sp) {
    if (sp.ferdig) return R.gaTil("dagslutt");
    const kort = trekk(sp);
    if (kort < 0) return R.gaTil("hjem");
    sp.kort = kort;
    sp.plass = null;
    sp.fase = "plasser";
    sp.svar = null;
    R.lyd.snu();
    R.gaTil("dag");
    siKort(sp);
  }

  // A saved round: today's, the right shape, and the day's own cards. The data may have grown
  // since it was saved (a new version of the page): the same cards then have new places in ALLE.
  function gyldigDag(sp) {
    if (!sp || typeof sp !== "object" || sp.modus !== "dagens" || sp.dato !== R.dag().tekst) return null;
    const fasit = dagKort(sp.dato);
    const gml = [sp.anker].concat(Array.isArray(sp.bunke) ? sp.bunke : []);
    if (!fasit || gml.length !== fasit.length || !gml.every(Number.isInteger) || new Set(gml).size !== gml.length) return null;
    const flytt = new Map(gml.map((k, j) => [k, fasit[j]]));
    const ny = (k) => (flytt.has(k) ? flytt.get(k) : -1);
    const linje = Array.isArray(sp.linjer) && Array.isArray(sp.linjer[0]) ? sp.linjer[0].map(ny) : [];
    const brukt = Array.isArray(sp.brukt) ? sp.brukt.map(ny) : [-1];
    const res = Array.isArray(sp.res) && sp.res.every((x) => typeof x === "boolean") ? sp.res.slice(0, Dag.ANTALL) : null;
    const kort = ny(sp.kort);
    if (!linje.length || linje.some((k) => k < 0) || brukt.some((k) => k < 0) || !res || kort < 0 || !["plasser", "svar"].includes(sp.fase)) return null;
    const svar = sp.svar && typeof sp.svar === "object" && flytt.has(sp.svar.kort) ? Object.assign({}, sp.svar, { kort: ny(sp.svar.kort) }) : null;
    if (sp.fase === "svar" && !svar) return null;
    const plass = Number.isInteger(sp.plass) && sp.plass >= 0 && sp.plass <= linje.length ? sp.plass : null;
    return Object.assign(sp, { deltakere: 1, tur: 0, anker: fasit[0], bunke: fasit.slice(1), linjer: [linje], brukt, kort, svar, plass, res, treff: [riktige(res)], forsok: [res.length], ferdig: res.length >= Dag.ANTALL });
  }

  // Dates in the edition's own words, from the date text alone. Word lists, not Intl: browsers and
  // Node versions write the same date differently («9. desember» or «9 desember»).
  const UKEDAG = [R.t("søndag"), R.t("mandag"), R.t("tirsdag"), R.t("onsdag"), R.t("torsdag"), R.t("fredag"), R.t("lørdag")];
  const MANED = [R.t("januar"), R.t("februar"), R.t("mars"), R.t("april"), R.t("mai"), R.t("juni"), R.t("juli"), R.t("august"), R.t("september"), R.t("oktober"), R.t("november"), R.t("desember")];
  const maned = (tekst) => MANED[Number(tekst.slice(5, 7)) - 1];
  const ukedagNavn = (tekst) => UKEDAG[new Date(datoNr(tekst) * 86400000).getUTCDay()];
  const storForbokstav = (t) => t.charAt(0).toLocaleUpperCase(R.lokale) + t.slice(1);
  const langDato = (tekst) => storForbokstav(`${ukedagNavn(tekst)} ${R.t("{dag}. {maned}", { dag: Number(tekst.slice(8, 10)), maned: maned(tekst) })}`); // «Torsdag 10. desember»
  const kortDato = (tekst) => R.t("{dag}.{mnd}", { dag: Number(tekst.slice(8, 10)), mnd: Number(tekst.slice(5, 7)) });
  // The date as a little calendar page (the button on home and the head of the round).
  const kalender = (tekst) => `<span class="tm-kal" aria-hidden="true"><small>${esc(maned(tekst).slice(0, 3))}</small><b>${Number(tekst.slice(8, 10))}</b></span>`;

  // Seconds to the next day's cards (midnight in the edition's time zone; 23 or 25 hours twice a year).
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
  const nedtellingHtml = () => `<p class="tm-nedtelling">${esc(R.t("Ny tidslinje om"))} <b>${klokkeTekst(sekunderTilNy())}</b></p>`;
  let nedtellingId = null;
  function startNedtelling() {
    clearInterval(nedtellingId);
    const dag = R.dag().nr;
    nedtellingId = setInterval(() => {
      const el = R.$(".tm-nedtelling b");
      if (!el) return clearInterval(nedtellingId);
      if (R.dag().nr !== dag) {
        clearInterval(nedtellingId);
        return R.S.skjerm === "dagslutt" ? R.gaTil("hjem") : R.vis(); // a new day's cards are ready
      }
      el.textContent = klokkeTekst(sekunderTilNy());
    }, 1000);
    R.vedForlat(() => clearInterval(nedtellingId));
  }

  // The head of the round: the date, which card of six, and a pip per card (green right, red wrong).
  function dagHodeHtml(sp) {
    const na = Math.min(sp.res.length + (sp.fase === "svar" ? 0 : 1), Dag.ANTALL);
    const n = riktige(sp.res);
    const pips = Array.from({ length: Dag.ANTALL }, (_, j) => `<i class="${j < sp.res.length ? (sp.res[j] ? "ja" : "nei") : j === sp.res.length && sp.fase === "plasser" ? "na" : ""}"></i>`).join("");
    return `<div class="tm-hode tm-hode-dag">
      ${kalender(sp.dato)}
      <div class="tm-hvem"><p class="etikett">${esc(langDato(sp.dato))}</p><h1 id="skjerm-tittel">${esc(R.t("Kort {n} av {av}", { n: na, av: Dag.ANTALL }))}</h1></div>
      <div class="tm-mal" role="img" aria-label="${esc(sp.res.length ? R.t("{n} av {av} riktige så langt", { n, av: sp.res.length }) : R.t("Ingen kort sjekket ennå"))}"><span class="tm-pips tm-dagpips" aria-hidden="true">${pips}</span><span class="tm-mal-tall" aria-hidden="true">${n}<small>/${Dag.ANTALL}</small></span></div>
    </div>`;
  }

  // The share: the date, the score and a ✓/✗ per card – never a card, a year or a name.
  const ADRESSE = (document.querySelector('link[rel="canonical"]') || { href: "https://rusj.no/tidsmaskinen/" }).href;
  const spillNavn = () => (R.app && R.app.navn) || (window.RUSJ_SPILL || {}).navn; // in this edition
  function dagDeling(S, dato) {
    const lost = S.daglig.dager[dato];
    if (!lost) return null;
    const rekke = dato === R.dag().tekst ? dagRekke(S) : 0;
    const dager = rekke > 1 ? R.t("{n} dager på rad", { n: rekke }) : "";
    const rad = radTekst(lost.rad);
    const tekst = `⏳ ${spillNavn()} · ${R.t("Dagens tidslinje")} ${kortDato(dato)} · ${resTekst(lost.n)} ${rad}${dager ? ` · 🔥 ${dager}` : ""}. ${R.t("Klarer du flere?")}`;
    const linjer = [resTekst(lost.n), rad];
    if (dager) linjer.push(`🔥 ${dager}`);
    return { tittel: R.t("{spill} – dagens tidslinje", { spill: spillNavn() }), tekst, url: ADRESSE + "#utfordring", kort: { tittel: R.t("Dagens tidslinje {dato}", { dato: kortDato(dato) }), linjer } };
  }

  function dagSluttSkjerm(S) {
    const d = R.dag();
    const sp = S.dag && S.dag.ferdig ? S.dag : null;
    const dato = sp ? sp.dato : d.tekst;
    const lost = S.daglig.dager[dato];
    const alle = `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`;
    const til = R.ui.lenke(R.t("Til {spill}", { spill: spillNavn() }), "tilbake");
    if (!lost)
      return `
        <h1 id="skjerm-tittel">${esc(R.t("Dagens tidslinje"))}</h1>
        <p class="ingress">${esc(R.t("Dagens kort er klare!"))}</p>
        ${R.ui.dokk(R.ui.knapp(R.t("Dagens tidslinje"), "dagens"), R.ui.lenkerad(til, alle))}`;
    const n = lost.n;
    const idag = dato === d.tekst;
    const rekke = idag ? dagRekke(S) : 0;
    const tittel = n === Dag.ANTALL ? R.t("Alle seks på riktig plass!") : n >= 4 ? R.t("Godt jobba!") : n >= 2 ? R.t("Godt forsøk!") : R.t("Historien var vrien i dag!");
    const rad = Array.from(lost.rad)
      .map((r, j) => `<li class="${r === "1" ? "ja" : "nei"}" style="animation-delay: ${j * 90}ms"><span aria-hidden="true">${r === "1" ? "✓" : "✗"}</span><span class="vh">${esc(r === "1" ? R.t("Kort {n}: riktig", { n: j + 1 }) : R.t("Kort {n}: feil", { n: j + 1 }))}</span></li>`)
      .join("");
    // All seven cards in the order of time: the start card, then ✓ or ✗ for each card placed.
    const kort = sp
      ? [sp.anker, ...sp.bunke]
          .map((k, j) => ({ k, j }))
          .sort((x, y) => ALLE[x.k].a - ALLE[y.k].a)
          .map(({ k, j }) => {
            const merke = j === 0 ? `<em>${esc(R.t("Start"))}</em>` : sp.res[j - 1] ? '<i class="ja" aria-hidden="true">✓</i>' : '<i class="nei" aria-hidden="true">✗</i>';
            const vh = j === 0 ? R.t("startkortet") : sp.res[j - 1] ? R.t("riktig") : R.t("feil");
            return `<li style="--kf: ${KAT[ALLE[k].k].farge}"><b>${esc(aarTekst(ALLE[k].a))}</b><span>${esc(ALLE[k].t)}<span class="vh"> – ${esc(vh)}</span></span>${merke}</li>`;
          })
          .join("")
      : "";
    return `
      ${R.ui.banner({ klasse: "aksent", etikett: `${R.t("Dagens tidslinje")} · ${langDato(dato)}`, tittel, tekst: R.t("{n} av {av} kort på riktig plass.", { n, av: Dag.ANTALL }), stemning: n >= 5 ? "jubel" : n <= 1 ? "lei" : "" })}
      <ol class="tm-dagrad" aria-label="${esc(R.t("Kortene dine"))}">${rad}</ol>
      <div class="tm-dagboks">
        ${rekke ? `<p class="tm-dagrekke"><span aria-hidden="true">🔥</span> ${esc(R.t("{dager} på rad", { dager: R.flertall(rekke, "dag", "dager") }))}</p>` : ""}
        ${idag ? nedtellingHtml() : ""}
      </div>
      ${kort ? `<section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Dagens kort"))}</h2></div><ol class="tm-mini tm-dagkort">${kort}</ol><p class="hjelp">${esc(R.t("Alle i hele landet har de samme kortene i dag."))}</p></section>` : ""}
      ${R.ui.flereSpill({ antall: 1 })}
      ${R.ui.dokk(R.ui.knapp(R.t("Del resultatet"), "del-dag", { ikon: "📤" }), R.ui.lenkerad(til, alle))}`;
  }

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // Moves from the seat whose turn it is: { sjekk: g } puts the card in gap g of its timeline and
  // checks the year; { neste: 1 } after that passes the turn (the next card is drawn) or ends the
  // match. Anything else, or anything the rules don't allow now, is ignored on every phone. The
  // categories, the difficulty and the target are the host's.

  // «Sjekk året» (the state only): the card in gap g, right or wrong.
  function sjekkTilstand(sp, g) {
    const linje = sp.linjer[sp.tur];
    const h = ALLE[sp.kort];
    const [lo, hi] = luker(linje, h.a);
    const riktig = g >= lo && g <= hi;
    sp.plass = g;
    sp.svar = { kort: sp.kort, plass: g, lo, hi, riktig };
    sp.forsok[sp.tur] += 1;
    if (riktig) {
      linje.splice(g, 0, sp.kort);
      sp.treff[sp.tur] += 1;
    }
    sp.fase = "svar";
    return riktig;
  }
  // The match is over: the most cards wins (among the seats still in).
  function sluttNett(sp, grunn) {
    sp.ferdig = true;
    sp.slutt = grunn;
    const med = sp.linjer.map((_, i) => i).filter((i) => !forlot(sp, i));
    const topp = Math.max(...med.map((i) => sp.linjer[i].length));
    sp.vinnere = med.filter((i) => sp.linjer[i].length === topp);
  }
  // «Neste» (the state only): the next seat draws a card, or the match is over.
  function nesteNett(sp) {
    const k = hvemNeste(sp);
    if (k < 0) return sluttNett(sp, "mal");
    if (plass(sp, k) <= plass(sp, sp.tur)) sp.runde += 1;
    sp.tur = k;
    const kort = trekk(sp);
    if (kort < 0) return sluttNett(sp, "tom");
    sp.kort = kort;
    sp.plass = null;
    sp.fase = "plasser";
    sp.svar = null;
  }
  // After «Neste» or a seat leaving, on the screen.
  function visNeste(sp) {
    if (sp.ferdig) return R.gaTil("slutt");
    R.lyd.snu();
    R.gaTil("tur");
    siKort(sp);
  }

  const NETT = {
    min: 2,
    maks: 10,
    oppsett: (S) => ({ kategorier: S.oppsett.kategorier.slice(), niva: S.oppsett.niva, mal: S.oppsett.mal }),
    oppsettTekst: (o) => {
      const x = o || {};
      const antall = (Array.isArray(x.kategorier) ? x.kategorier : []).filter((id) => KAT[id]).length;
      return [antall && antall < ALLE_KAT.length ? R.flertall(antall, "kategori", "kategorier") : R.t("Alle kategorier"), NIVANAVN[x.niva] || NIVANAVN.blandet, R.t("Først til {n}", { n: MAL.includes(x.mal) ? x.mal : 10 })].join(" · ");
    },
    start(S, okt) {
      const o = okt.oppsett || {};
      const kategorier = (Array.isArray(o.kategorier) ? o.kategorier : []).filter((id) => KAT[id]);
      const filter = { kategorier: kategorier.length ? kategorier : ALLE_KAT.slice(), niva: NIVAER.includes(o.niva) ? o.niva : "blandet" };
      const deltakere = R.klamp(okt.antall || 2, 2, 10);
      // The deck: the cards that fit the setup in the room's order, then the rest of those categories
      // (as on one phone), and if that is still too few for everyone, every card.
      const rng = R.nett.tilfeldig(okt.fro, "kort");
      const alle = ALLE.map((_, i) => i);
      let bunke = R.stokk(alle.filter((i) => passer(filter, ALLE[i])), rng).concat(R.stokk(alle.filter((i) => !passer(filter, ALLE[i]) && filter.kategorier.includes(ALLE[i].k)), rng));
      if (bunke.length < deltakere * 3) bunke = bunke.concat(R.stokk(alle.filter((i) => !bunke.includes(i)), rng));
      const forste = (okt.kamp - 1) % deltakere; // who begins moves on one seat per match
      const sp = {
        modus: "spillere",
        nett: true,
        deltakere,
        mal: MAL.includes(o.mal) ? o.mal : 10,
        filter,
        linjer: [],
        tur: forste,
        forste,
        runde: 1,
        kort: -1,
        plass: null,
        fase: "plasser",
        svar: null,
        brukt: [],
        bunke,
        treff: Array(deltakere).fill(0),
        forsok: Array(deltakere).fill(0),
        rekke: 0,
        ferdig: false,
        slutt: null,
        vinnere: [],
        rekord: null,
        ute: [], // seats that left the match
      };
      for (let i = 0; i < deltakere; i++) sp.linjer.push([trekk(sp)]); // everyone starts with one card, year showing
      sp.kort = trekk(sp);
      S.spill = sp;
      opptatt = false;
      avbrytDra();
    },
    trekk(S, t, sete, okt) {
      const sp = S.spill;
      if (!paNett(sp) || sp.ferdig || !t || typeof t !== "object" || sete !== sp.tur) return;
      const live = !okt.gjenspill && S.skjerm === "tur" && !opptatt;
      if (sp.fase === "plasser" && Number.isInteger(t.sjekk) && t.sjekk >= 0 && t.sjekk <= sp.linjer[sp.tur].length) {
        if (!live) return void sjekkTilstand(sp, t.sjekk);
        // The card lies where it was put (on every phone), then the year rolls in.
        avbrytDra();
        sp.plass = t.sjekk;
        R.vis();
        const h = ALLE[sp.kort];
        const linje = sp.linjer[sp.tur];
        const riktig = sjekkTilstand(sp, t.sjekk);
        opptatt = true;
        const fortsatt = R.vakt();
        rullInn(h.a, riktig)
          .catch((feil) => console.error(feil))
          .then(() => {
            opptatt = false;
            if (!fortsatt() || R.S.spill !== sp) return;
            if (sp.ferdig) return R.gaTil("slutt");
            R.vis();
            if (riktig && linje.length >= sp.mal) R.lyd.fanfare();
            iSikte(R.$("#skjerm .tm-fersk, #skjerm .tm-spokelse"));
            R.si(`${riktig ? R.t("Riktig!") : R.t("Feil plass.")} ${h.t}: ${aarTekst(h.a)}.`);
          });
        return;
      }
      if (sp.fase === "svar" && t.neste === 1) {
        nesteNett(sp);
        if (live) visNeste(sp);
      }
    },
    // The seat left: it is skipped from now on (a card it held is put aside) and is not ranked.
    borte(S, sete, okt) {
      const sp = S.spill;
      if (!paNett(sp) || sp.ferdig || !(sete >= 0 && sete < sp.deltakere) || forlot(sp, sete)) return;
      sp.ute.push(sete);
      const igjen = sp.linjer.filter((_, i) => !forlot(sp, i)).length;
      const hans = sp.tur === sete;
      if (igjen < 2) sluttNett(sp, "borte");
      else if (hans) nesteNett(sp);
      if (okt.gjenspill || S.skjerm !== "tur" || opptatt) return;
      if (sp.ferdig || hans) visNeste(sp);
      else R.vis();
    },
    skjerm: (S) => (S.spill && S.spill.ferdig ? "slutt" : "tur"),
    tur: (S) => (S.spill && !S.spill.ferdig ? S.spill.tur : null),
    ferdig: (S) => !!S.spill && S.spill.ferdig,
  };

  // ---------- The game ----------

  R.start({
    id: "tidsmaskinen",
    versjon: 1,
    pagar,
    nett: NETT,

    tilstand: () => ({ antall: 3, oppsett: standardOppsett(), spill: null, dag: null, daglig: tomLogg() }),

    // Repair saved settings and drop a saved game that no longer fits the cards.
    lastet(S) {
      const o = (S.oppsett = Object.assign(standardOppsett(), S.oppsett || {}));
      if (!MODUSER.includes(o.modus)) o.modus = "spillere";
      o.lag = R.klamp(Number(o.lag) || 2, 2, 4);
      o.kategorier = (Array.isArray(o.kategorier) ? o.kategorier : []).filter((id) => KAT[id]);
      if (!NIVAER.includes(o.niva)) o.niva = "blandet";
      o.mal = MAL.includes(Number(o.mal)) ? Number(o.mal) : 10;
      o.mer = !!o.mer;
      const sp = S.spill;
      const kort = (k) => Number.isInteger(k) && k >= 0 && k < ALLE.length;
      const ok =
        sp &&
        MODUSER.includes(sp.modus) &&
        Number.isInteger(sp.deltakere) &&
        sp.deltakere >= 1 &&
        sp.deltakere <= 10 &&
        Array.isArray(sp.linjer) &&
        sp.linjer.length === sp.deltakere &&
        sp.linjer.every((l) => Array.isArray(l) && l.length && l.every(kort)) &&
        Number.isInteger(sp.tur) &&
        sp.tur >= 0 &&
        sp.tur < sp.deltakere &&
        ["plasser", "svar"].includes(sp.fase) &&
        kort(sp.kort) &&
        (sp.plass == null || (Number.isInteger(sp.plass) && sp.plass >= 0 && sp.plass <= sp.linjer[sp.tur].length)) &&
        (sp.fase !== "svar" || (sp.svar && kort(sp.svar.kort))) &&
        sp.filter &&
        Array.isArray(sp.filter.kategorier) &&
        Array.isArray(sp.brukt) &&
        Array.isArray(sp.treff) &&
        sp.treff.length === sp.deltakere &&
        Array.isArray(sp.forsok) &&
        (!sp.ferdig || (erRekord(sp) ? true : Array.isArray(sp.vinnere) && sp.vinnere.length > 0));
      if (!ok) S.spill = null;

      // Today's round and the log of the days played (a round from another day is gone).
      const d = S.daglig;
      if (!d || typeof d !== "object" || !d.dager || typeof d.dager !== "object" || Array.isArray(d.dager)) S.daglig = tomLogg();
      else {
        for (const f of ["rekke", "beste", "sistNr"]) if (!Number.isInteger(d[f]) || d[f] < 0) d[f] = 0;
        for (const k of Object.keys(d.dager)) {
          const e = d.dager[k];
          if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !e || typeof e !== "object" || !Number.isInteger(e.n) || typeof e.rad !== "string" || !/^[01]{6}$/.test(e.rad) || e.n !== riktige(Array.from(e.rad, (x) => x === "1"))) delete d.dager[k];
        }
      }
      S.dag = gyldigDag(S.dag);
      const idag = R.dag().tekst;
      const lost = S.daglig.dager[idag];
      if (S.skjerm === "dag" && !(S.dag && !S.dag.ferdig)) S.skjerm = lost ? "dagslutt" : "hjem";
      if (S.skjerm === "dagslutt" && !lost) S.skjerm = "hjem";
      // The front page hears again on every load (the kit keeps it idempotent).
      if (lost) R.dagligFerdig({ vunnet: true, rekke: S.daglig.rekke, res: resTekst(lost.n) });
      else if (S.dag && S.dag.res.length) R.dagligIGang({ tekst: `${S.dag.res.length}/${Dag.ANTALL}` });
    },

    // rusj.no/tidsmaskinen/#dagens (the front page's «Dagens»): today's round, or its result.
    vedHash(S, hash) {
      if (hash !== "dagens") return null;
      return apneDagens(S);
    },

    regler: {
      intro: R.t("Når skjedde det? Alle bygger sin egen tidslinje – men året på kortet er skjult."),
      steg: [
        [R.t("Trekk et kort"), R.t("Du ser hendelsen, men ikke året. Alle starter med ett kort der året vises.")],
        [R.t("Legg det i tidslinja"), R.t("Dra kortet dit du tror det hører hjemme – før, etter eller mellom kortene du har. Eller trykk på +.")],
        [R.t("Sjekk året"), R.t("Riktig plass? Da får du beholde kortet. Feil? Da kastes det. Først til 10 kort vinner.")],
      ],
      tips: [
        R.t("Når noen når målet, spilles runden ferdig – så alle får like mange forsøk."),
        R.t("Skjedde to ting samme år? Da er begge plassene riktige."),
        R.t("Rekordjakt: én tidslinje – hvor mange klarer du på rad før første feil?"),
        R.t("Lag mot lag: snakk sammen og bli enige før dere sjekker året."),
        R.t("Det er lov å flytte kortet så mye dere vil før dere trykker «Sjekk året»."),
        R.t("Dagens tidslinje: sju kort, de samme for alle i hele landet i dag. Du har ett forsøk – og når du deler resultatet, røper du ikke kortene."),
      ],
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis: (S) => {
          const sp = S.spill;
          const fortsettTekst = sp ? (erRekord(sp) ? R.t("Fortsett · {n} på rad", { n: sp.rekke }) : R.t("Fortsett · runde {n}", { n: sp.runde })) : "";
          const ekstra = (sp && sp.ferdig ? R.ui.knapp2(erRekord(sp) ? R.t("Se resultatet") : R.t("Til kåringen"), "resultat") : "") + (R.nett ? R.nett.knapp() : "");
          const regler = R.ui.lenke(R.t("Slik spiller du"), "regler");
          // «Dagens tidslinje» is the big button until today's round is done (a game in progress
          // keeps «Fortsett» on top); then the day's score, the streak and the time to the next.
          const d = R.dag();
          const lost = S.daglig.dager[d.tekst];
          const r = dagRekke(S);
          let knapper;
          if (!lost) {
            const dag = iDag(S);
            const pa = !!(dag && dag.res.length);
            const under = pa
              ? R.t("{n} av {av} kort · ett forsøk", { n: dag.res.length, av: Dag.ANTALL })
              : `${storForbokstav(ukedagNavn(d.tekst))} · ${r > 0 ? `🔥 ${R.t("{dager} på rad", { dager: R.flertall(r, "dag", "dager") })}` : R.t("ett forsøk")}`;
            const forst = !pagar(S);
            const dagKnapp = (forst ? R.ui.knapp : R.ui.knapp2)("", "dagens", {
              variant: forst ? "stor" : "",
              tekstHtml: `${kalender(d.tekst)}<span class="tm-dagknapp"><b>${esc(pa ? R.t("Fortsett dagens tidslinje") : R.t("Dagens tidslinje"))}</b><small>${esc(under)}</small></span>`,
            });
            knapper = forst ? dagKnapp + R.ui.knapp2(R.t("Start spill"), "nytt") + ekstra + regler : R.ui.startKnapper({ pagar: true, fortsettTekst, ekstraHtml: dagKnapp + ekstra + regler });
          } else {
            knapper = R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst,
              ekstraHtml:
                ekstra +
                `<div class="tm-dagferdig"><p class="tm-daglinje">✓ ${esc(R.t("Dagens tidslinje: {res}", { res: resTekst(lost.n) }))}${r > 1 ? ` · 🔥 ${esc(R.t("{n} dager på rad", { n: r }))}` : ""}</p>` +
                R.ui.lenkerad(R.ui.lenke(R.t("Dagens resultat"), "dagens"), R.ui.lenke(R.t("Del resultatet"), "del-dag")) +
                nedtellingHtml() +
                "</div>" +
                regler,
            });
          }
          return R.ui.spillhjem({
            // Non-breaking spaces keep the last three words together, so «tidslinja.» never stands alone.
            slagordHtml: `${esc(R.t("Når skjedde det?"))}<br><em>${esc(R.t("Legg hendelsen på riktig plass i tidslinja.")).replace(/ (\S+) (\S+)$/, "&nbsp;$1&nbsp;$2")}</em>`,
            knapperHtml: knapper,
            merker: [
              ["1–10", R.t("spillere")],
              [String(ALLE.length), R.t("hendelser")],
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
          const rekord = o.modus === "rekord";
          // Under the three tiles: who plays, and what the chosen way of playing means.
          let hvem = "";
          if (o.modus === "spillere") hvem = R.ui.spillere({ min: 2, max: 10, hjelp: R.t("Alle bygger hver sin tidslinje. Send mobilen videre etter hver tur.") });
          else if (o.modus === "lag")
            hvem = `<section class="seksjon">
              <div class="seksjon-hode"><h2>${esc(R.t("Hvor mange lag?"))}</h2></div>
              ${R.ui.teller("lag", o.lag, 2, 4, { enhet: R.t("lag"), minus: R.t("Færre lag"), pluss: R.t("Flere lag") })}
              <div class="tm-lagrad">${Array.from({ length: o.lag }, (_, i) => R.ui.lagmerke(i)).join("")}</div>
              <p class="hjelp">${esc(R.t("Hvert lag bygger sin egen tidslinje. Snakk sammen før dere sjekker året."))}</p>
            </section>`;
          else {
            const best = rekordFor(o.niva);
            hvem = `<section class="seksjon tm-rekordvalg">
              <p class="hjelp">${esc(R.t("Én tidslinje – hvor mange klarer du på rad? Spill alene eller hjelp hverandre. Første feil avslutter rekka."))}</p>
              ${best ? `<p class="tm-rekordlinje"><span>${esc(R.t("Rekord · {niva}", { niva: NIVANAVN[o.niva] }))}</span><b>${esc(R.t("{n} på rad", { n: best }))}</b></p>` : ""}
            </section>`;
          }
          const antall = o.kategorier.length;
          const sammendrag = [antall === ALLE_KAT.length ? R.t("Alle kategorier") : antall ? R.flertall(antall, "kategori", "kategorier") : R.t("Ingen kategorier"), NIVANAVN[o.niva]];
          if (!rekord) sammendrag.push(R.t("Først til {n}", { n: o.mal }));
          // How to play and who plays come first; the rest has good defaults and folds into one row.
          return `
            <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
            <section class="seksjon">
              <div class="seksjon-hode"><h2>${esc(R.t("Hvordan spiller dere?"))}</h2></div>
              ${R.ui.fliser(
                "modus",
                [
                  { v: "spillere", ikon: "🙋", tittel: R.t("Hver for seg") },
                  { v: "lag", ikon: "👥", tittel: R.t("Lag mot lag") },
                  { v: "rekord", ikon: "🔥", tittel: R.t("Rekord­jakt") }, // may break at the soft hyphen on a narrow phone
                ],
                o.modus,
              )}
            </section>
            ${hvem}
            <section class="tm-mer${o.mer ? " apen" : ""}">
              <button type="button" class="tm-mer-knapp" data-h="mer" aria-expanded="${o.mer}"><span><b>${esc(R.t("Flere valg"))}</b><small>${esc(sammendrag.join(" · "))}</small></span><i aria-hidden="true"></i></button>
              ${
                o.mer
                  ? `<div class="tm-mer-innhold">
                <section class="seksjon">
                  <div class="seksjon-hode"><h3>${esc(R.t("Kategorier"))}</h3><span class="tall">${kortTekst(antallI(o))}</span></div>
                  ${R.ui.brikker("kategori", KATEGORIER.map((k) => ({ v: k.id, tekst: k.navn, ikon: k.ikon })), o.kategorier, { alle: true, etikett: R.t("Kategorier") })}
                </section>
                <section class="seksjon">
                  <h3>${esc(R.t("Vanskelighet"))}</h3>
                  ${R.ui.seg("niva", NIVAER.map((n) => [n, NIVANAVN[n]]), o.niva, { etikett: R.t("Vanskelighet") })}
                </section>
                ${
                  rekord
                    ? ""
                    : `<section class="seksjon">
                  <h3>${esc(R.t("Først til"))}</h3>
                  ${R.ui.seg("mal", MAL.map((n) => [n, kortTekst(n)]), o.mal, { etikett: R.t("Først til") })}
                </section>`
                }
              </div>`
                  : ""
              }
            </section>
            ${R.ui.dokk(antall ? "" : `<p class="hjelp">${esc(R.t("Velg minst én kategori under «Flere valg»."))}</p>`, R.ui.knapp(R.t("Start"), "start", { av: !antall }))}`;
        },
      },

      tur: {
        tittel: (S) => (erRekord(S.spill) ? R.t("Rekordjakt") : R.t("Runde {n}", { n: S.spill.runde })),
        tilbake: "hjem",
        vis: turSkjerm,
        inn() {
          R.holdVaken();
          R.vedForlat(avbrytDra);
        },
        ut: () => avbrytDra(),
      },

      // Today's round: the turn screen with the day's timeline (S.dag).
      dag: {
        tittel: R.t("Dagens tidslinje"),
        tilbake: "hjem",
        vis: (S) =>
          S.dag
            ? turSkjerm(S)
            : `<h1 id="skjerm-tittel">${esc(R.t("Dagens tidslinje"))}</h1>${R.ui.dokk(R.ui.knapp(R.t("Dagens tidslinje"), "dagens"))}`,
        inn() {
          R.holdVaken();
          R.vedForlat(avbrytDra);
        },
        ut: () => avbrytDra(),
      },

      // The day's result: from the log (and the day's cards while the round is kept), so it shows
      // the same after a reload or #dagens.
      dagslutt: {
        tittel: R.t("Dagens tidslinje"),
        tilbake: "hjem",
        vis: dagSluttSkjerm,
        inn(S) {
          R.slippVaken();
          startNedtelling();
          if (!nyttDagsresultat) return;
          nyttDagsresultat = false;
          const lost = S.dag && S.daglig.dager[S.dag.dato];
          if (lost && lost.n >= 5) {
            R.lyd.fanfare();
            R.konfetti();
            const fortsatt = R.vakt();
            setTimeout(() => fortsatt() && R.visInstallTips(), 2400);
          } else if (lost && lost.n >= 3) R.lyd.riktig();
          else R.lyd.pling();
        },
      },

      slutt: {
        // «Kåringen» only when someone is ranked; a record hunt alone is named after the mode.
        tittel: (S) => (S.spill && erRekord(S.spill) ? R.t("Rekordjakt") : R.t("Kåringen")),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis: sluttSkjerm,
        inn(S) {
          R.slippVaken();
          feir(S.spill);
        },
      },
    },

    handlinger: (H = {
      // «Dagens tidslinje» (home, #dagens): the day it is when tapped – never yesterday's cards.
      dagens(el, e, S) {
        const skjerm = apneDagens(S);
        if (!skjerm) return R.toast(R.t("Fant ikke dagens kort"));
        R.lyd.pop();
        R.gaTil(skjerm);
        if (skjerm === "dag" && S.dag.fase === "plasser") siKort(S.dag);
      },
      "del-dag"(el, e, S) {
        const dato = S.skjerm === "dagslutt" && S.dag && S.dag.ferdig ? S.dag.dato : R.dag().tekst;
        const d = dagDeling(S, dato);
        if (d) R.del(d.tittel, d.tekst, d.url, { kort: d.kort });
      },
      async nytt(el, e, S) {
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        S.spill = null;
        R.gaTil("oppsett");
      },
      endre: () => R.gaTil("oppsett"),
      fortsett: (el, e, S) => {
        if (pagar(S)) R.gaTil("tur");
      },
      resultat: (el, e, S) => {
        if (S.spill && S.spill.ferdig) R.gaTil("slutt");
      },
      modus(el, e, S) {
        if (!MODUSER.includes(el.dataset.v)) return;
        S.oppsett.modus = el.dataset.v;
        R.vis();
      },
      lag(el, e, S) {
        S.oppsett.lag = R.klamp(S.oppsett.lag + Number(el.dataset.v), 2, 4);
        R.vis();
      },
      kategori(el, e, S) {
        const id = el.dataset.v;
        const valgt = S.oppsett.kategorier;
        if (id === "*") S.oppsett.kategorier = valgt.length === ALLE_KAT.length ? [] : ALLE_KAT.slice();
        else S.oppsett.kategorier = valgt.includes(id) ? valgt.filter((x) => x !== id) : ALLE_KAT.filter((x) => x === id || valgt.includes(x));
        R.vis();
      },
      niva(el, e, S) {
        if (NIVAER.includes(el.dataset.v)) S.oppsett.niva = el.dataset.v;
        R.vis();
      },
      mal(el, e, S) {
        const n = Number(el.dataset.v);
        if (MAL.includes(n)) S.oppsett.mal = n;
        R.vis();
      },
      mer(el, e, S) {
        S.oppsett.mer = !S.oppsett.mer;
        R.vis();
      },
      start(el, e, S) {
        const o = S.oppsett;
        if (!o.kategorier.length) return;
        if (!nyttSpill(S)) {
          R.toast(R.t("Fant ikke nok kort – velg flere kategorier"));
          return;
        }
        R.statistikk("start", { modus: o.modus, deltakere: S.spill.deltakere, mal: S.spill.mal, niva: o.niva });
        R.lyd.pop();
        R.gaTil("tur");
        siKort(S.spill);
      },

      // Tap a gap: the card flies there. It can be moved until «Sjekk året».
      plasser(el, e, S) {
        const sp = spNa(S);
        if (!sp || sp.fase !== "plasser" || opptatt || dra || performance.now() - sluppet < 400 || !kanSpille(sp)) return;
        const g = Number(el.dataset.v);
        if (!Number.isInteger(g) || g < 0 || g > sp.linjer[sp.tur].length || g === sp.plass) return;
        const kilde = R.$("#tm-hand") || R.$("#skjerm .tm-ny-kort");
        plasser(sp, g, kilde && kilde.getBoundingClientRect());
        if (e && e.detail === 0) {
          const knapp = R.$("#tm-sjekk");
          if (knapp) knapp.focus(); // keyboard: straight on to «Sjekk året»
        }
      },

      async sjekk(el, e, S) {
        const sp = spNa(S);
        if (!sp || sp.fase !== "plasser" || sp.plass == null || opptatt || dra || sp.ferdig) return;
        // On the net the check goes to the room with the gap; the year rolls in when it comes back.
        if (paNett(sp)) return void (kanSpille(sp) && R.nett.send({ sjekk: sp.plass }));
        const t = sp.tur;
        const linje = sp.linjer[t];
        const h = ALLE[sp.kort];
        const [lo, hi] = luker(linje, h.a);
        const riktig = sp.plass >= lo && sp.plass <= hi;
        // Settle the result before the show, so a reload during it can't give a second try.
        sp.svar = { kort: sp.kort, plass: sp.plass, lo, hi, riktig };
        sp.forsok[t] += 1;
        if (riktig) {
          linje.splice(sp.plass, 0, sp.kort);
          sp.treff[t] += 1;
          if (erRekord(sp)) sp.rekke += 1;
        }
        sp.fase = "svar";
        if (erDag(sp)) dagSjekket(S, sp, riktig);
        R.lagre();
        opptatt = true;
        const fortsatt = R.vakt();
        try {
          await rullInn(h.a, riktig);
        } finally {
          opptatt = false;
        }
        if (!fortsatt() || spNa(R.S) !== sp) return;
        R.vis();
        const mal = riktig && !erRekord(sp) && !erDag(sp) && linje.length >= sp.mal;
        if (mal) R.lyd.fanfare();
        iSikte(R.$("#skjerm .tm-fersk, #skjerm .tm-spokelse"));
        R.si(`${riktig ? R.t("Riktig!") : R.t("Feil plass.")} ${h.t}: ${aarTekst(h.a)}.`);
      },

      neste(el, e, S) {
        const sp = spNa(S);
        if (!sp || sp.fase !== "svar" || opptatt) return;
        if (erDag(sp)) return dagNeste(S, sp);
        if (paNett(sp)) {
          if (sp.ferdig) return R.gaTil("slutt");
          return void (kanSpille(sp) && R.nett.send({ neste: 1 }));
        }
        const k = hvemNeste(sp);
        if (k < 0) return avslutt(S, erRekord(sp) ? "feil" : "mal");
        if (!erRekord(sp)) {
          if (k <= sp.tur) sp.runde += 1;
          sp.tur = k;
        }
        const kort = trekk(sp);
        if (kort < 0) return avslutt(S, "tom");
        sp.kort = kort;
        sp.plass = null;
        sp.fase = "plasser";
        sp.svar = null;
        R.lyd.snu();
        R.gaTil("tur");
        siKort(sp);
      },

      stilling(el, e, S) {
        const sp = S.spill;
        if (!sp || erRekord(sp)) return;
        R.ark(
          `<h2 id="ark-tittel">${esc(R.t("Stillingen"))}</h2><p class="ingress">${esc(R.t("Runde {n} · først til {kort}", { n: sp.runde, kort: kortTekst(sp.mal) }))}</p>${R.ui.poengliste(rader(sp))}<button class="knapp" data-h="lukk-ark">${esc(R.t("Tilbake til spillet"))}</button>`,
        );
      },

      tidslinjer(el, e, S) {
        if (S.spill && !erRekord(S.spill)) R.ark(tidslinjerHtml(S.spill));
      },

      async avslutt(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.ferdig) return;
        const fortsatt = R.vakt();
        const rekord = erRekord(sp);
        const harKort = sp.treff.some((n) => n > 0);
        const tekst = rekord
          ? R.t("Rekka di stopper på {n}.", { n: sp.rekke })
          : harKort
            ? R.t("Dere går rett til kåringen. Den med flest kort i tidslinja vinner.")
            : R.t("Ingen har fått kort ennå, så spillet avsluttes uten kåring.");
        const ja = await R.bekreft(rekord ? R.t("Avslutte rekordjakten?") : R.t("Avslutte spillet?"), tekst, R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || R.S.spill !== sp || sp.ferdig || opptatt) return;
        avbrytDra();
        if (rekord || harKort) return avslutt(S, "avsluttet");
        S.spill = null;
        R.gaTil("hjem");
      },

      igjen(el, e, S) {
        S.spill = null;
        H.start(el, e, S);
      },
    }),
  });
})();
