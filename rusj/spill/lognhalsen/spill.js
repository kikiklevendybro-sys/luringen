/* Løgnhalsen — «To sannheter og en løgn».
   The teller gets a theme, thinks of two true things and one lie, and either says them out loud
   or types them in secret (the app shuffles them into numbered cards). 3 · 2 · 1 – everyone
   shows 1, 2 or 3 fingers. The lie gets a big «LØGN!» stamp, everyone who guessed right gets a
   point, and the teller gets a point for each player fooled — and a nose that grows. Then the
   teller is asked for the story behind one of the true claims.
   «Lag en utfordring»: the same three claims packed into a link (…/lognhalsen/#u=…) for a friend
   who is not in the room. Nothing is sent to a server, and a link that comes in is treated as
   hostile text (see «A challenge in a link»).
   On the net (R.nett): every player on their own phone. The teller writes the claims on their own
   phone, the others vote in secret on theirs – see «On the net» below. The game on one phone is
   untouched by it. */
(function () {
  "use strict";

  const R = window.Rusj;
  const D = window.RUSJ_DATA.temaer;
  const esc = R.esc;

  const TEMAER = D.temaer;
  const tema = (id) => TEMAER.find((t) => t.id === id);
  const ALLE = [];
  TEMAER.forEach((t) => t.kort.forEach(([tekst, start]) => ALLE.push({ t: t.id, tekst, start })));
  const STOKK = R.kortstokk("temaer", ALLE.length);
  const MAKS = 100; // characters per typed claim
  const MAKS_NAVN = 16;
  const MANGE = 4; // listeners: from here «Hvem pekte på …?» gets the chips «Alle» / «Ingen» and the switch
  const STOR_FRA = 9; // players: from here the setup offers «Stor gjeng»
  const TIPS_ETTER = 3000; // ms before the coach line fades in
  const JUL = "jul";
  // Which screen shows each phase of a turn. The private typing screen is never resumed
  // directly (after a reload or "Fortsett"): the phone is handed over again first.
  const SKJERM_FOR = { tema: "tur", gi: "gi", skriv: "gi", pek: "pek", velg: "avslor", klar: "avslor", hvem: "avslor", resultat: "resultat" };

  let H; // the actions, so one can call another
  let opptatt = false; // a countdown or reveal is running
  let feire = false; // «Kåringen» is about to be shown for the first time
  let nyssSvart = false; // a challenge was answered just now (sound on the reveal)
  let ugyldigLenke = false; // a challenge link could not be read: say so on the home screen

  // ---------- Helpers ----------

  const erObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const heltall = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const sum = (liste) => liste.reduce((s, v) => s + v, 0);
  const pagar = (S) => !!S.spill && !S.spill.ferdig;
  const tellerAv = (sp) => (sp.start + sp.k) % sp.antall;
  const totalt = (sp) => sp.runder * sp.antall;
  const rundeNr = (sp) => Math.floor(sp.k / sp.antall) + 1;
  const lyttere = (sp) => {
    const t = tellerAv(sp);
    return Array.from({ length: sp.antall }, (_, i) => i).filter((i) => i !== t);
  };
  const navneliste = (indekser) => R.ramsOpp(indekser.map((i) => R.navn(i)));
  const rader = (sp) => Array.from({ length: sp.antall }, (_, i) => ({ i, poeng: sp.poeng[i] }));
  const ferdigSpilt = (sp) => sp.fase === "resultat" && sp.k + 1 >= totalt(sp);
  const tittel = (S) => (S.spill ? R.t("Runde {n} av {av}", { n: rundeNr(S.spill), av: S.spill.runder }) : R.t("Løgnhalsen"));
  // Shared on the end screen and by a challenge: the game's address in this edition.
  const DEL_URL = location.origin + R.forside + ((R.sprak !== "nb" && window.RUSJ_SPILL && window.RUSJ_SPILL.slug) || "lognhalsen") + "/";

  function standardAntall() {
    const lagret = R.felles.navn.filter((n) => String(n || "").trim()).length;
    return R.klamp(lagret || 4, 3, 20);
  }

  // Up to five players tell twice, six or more once — until the stepper is used.
  const standardRunder = (antall) => (antall >= 6 ? 1 : 2);
  const runderFor = (S) => (S.oppsett.runderValgt ? S.oppsett.runder : standardRunder(S.antall));
  // About two minutes a turn: «ca. 25 min», «ca. 1,5 timer».
  function tidTekst(turer) {
    const min = turer * 2;
    if (min < 55) return R.t("ca. {n} min", { n: Math.max(5, Math.round(min / 5) * 5) });
    const timer = Math.round(min / 30) / 2;
    return R.t("ca. {n} time|ca. {n} timer", { n: R.tall(timer) });
  }

  // ---------- Themes and the «Jul» season ----------

  // 1 November – 6 January (the date in Oslo, "YYYY-MM-DD"): the year the season started, else 0.
  function julesesong(dag) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dag || ""));
    if (!m) return 0;
    const ar = Number(m[1]);
    const mnd = Number(m[2]);
    if (mnd >= 11) return ar;
    return mnd === 1 && Number(m[3]) <= 6 ? ar - 1 : 0;
  }
  const sesong = () => julesesong(R.dag().tekst);
  const standardTemaer = () => TEMAER.map((t) => t.id).filter((id) => id !== JUL);
  // The order of the chips: «Jul» first during the season, last the rest of the year.
  function temaRekke() {
    const jul = tema(JUL);
    const andre = TEMAER.filter((t) => t.id !== JUL);
    return !jul ? andre : sesong() ? [jul, ...andre] : [...andre, jul];
  }
  // «Jul» is switched on once when the season starts (whoever switches it off keeps it off) and
  // off again when the season is over (whoever switches it on by hand in June keeps it).
  function julRegel(S) {
    const ar = tema(JUL) ? sesong() : 0;
    if (ar && S.jul !== ar) {
      if (!S.oppsett.temaer.includes(JUL)) S.oppsett.temaer.push(JUL);
      S.jul = ar;
    } else if (!ar && S.jul) {
      S.oppsett.temaer = S.oppsett.temaer.filter((id) => id !== JUL);
      if (!S.oppsett.temaer.length) S.oppsett.temaer = standardTemaer();
      S.jul = 0;
    }
  }

  function trekkTema(sp) {
    const valgt = new Set(sp.temaer);
    sp.tema = STOKK.neste((i) => valgt.has(ALLE[i].t));
  }

  function nyTur(S) {
    const sp = S.spill;
    trekkTema(sp);
    sp.utkast = ["", "", ""];
    sp.kort = null;
    sp.logn = null;
    sp.riktige = [];
    sp.lurtAntall = 0;
    sp.fase = sp.modus === "skriv" ? "gi" : "tema";
    R.gaTil(sp.modus === "skriv" ? "gi" : "tur");
  }

  // Progress dots for this round, in seat order: who has told already, who is telling now.
  function fremdrift(sp) {
    const forste = (rundeNr(sp) - 1) * sp.antall;
    const ferdige = [];
    for (let k = forste; k < sp.k; k++) ferdige.push((sp.start + k) % sp.antall);
    return R.ui.fremdrift(sp.antall, tellerAv(sp), ferdige);
  }

  // The coach line: one tip per turn, in an order that is shuffled once per game. It fades in
  // about three seconds after the teller got the theme, in room that is already there (nothing
  // moves). A redraw of the same screen (a new theme) must not hide it again, so the time is
  // counted from when the screen was entered (tur.ut / skriv.ut reset it).
  let tipsFra = 0;
  function tipsFor(sp) {
    const liste = [...D.tips.felles, ...(D.tips[sp.modus] || [])];
    const rekke = R.stokk(liste.map((_, i) => i), R.rng(sp.tipsFro >>> 0));
    return liste[rekke[sp.k % liste.length]];
  }
  function tipsHtml(sp) {
    if (!tipsFra) tipsFra = performance.now();
    const igjen = Math.round(TIPS_ETTER - (performance.now() - tipsFra));
    return `<span class="lh-tips${igjen <= 0 ? " vist" : ""}"${igjen > 0 ? ` style="animation-delay: ${igjen}ms"` : ""}><b>${esc(R.t("Tips:"))}</b> ${esc(tipsFor(sp))}</span>`;
  }

  function temaKort(sp) {
    const k = ALLE[sp.tema];
    const t = tema(k.t);
    return `<div class="lh-temakort">${R.ui.storkort({
      etikett: `${t.ikon} ${t.navn}`,
      tekst: k.tekst,
      fotHtml: `${esc(R.t("Begynn for eksempel sånn:"))} <b>${esc(R.t("«{tekst}»", { tekst: k.start }))}</b>${tipsHtml(sp)}`,
      klasse: k.tekst.length > 34 ? "lh-tema lh-langt" : "lh-tema",
    })}</div>`;
  }

  // A small version of the theme for the typing screen (room for the keyboard).
  function temaBoks(sp) {
    const k = ALLE[sp.tema];
    const t = tema(k.t);
    return `<div class="lh-temaboks">
      <div class="lh-temaboks-tekst"><span class="etikett">${t.ikon} ${esc(t.navn)}</span><p>${esc(k.tekst)}</p></div>
      <button class="knapp-2 liten" data-h="nytt-tema" aria-label="${esc(R.t("Nytt tema"))}"><span aria-hidden="true">🎲</span> ${esc(R.t("Nytt"))}</button>
      ${tipsHtml(sp)}
    </div>`;
  }

  // The chosen themes in one line (the setup screen, and the waiting room on the net).
  function temaSammendrag(liste) {
    const rekke = temaRekke();
    const valgt = rekke.filter((t) => liste.includes(t.id));
    const uten = rekke.filter((t) => !liste.includes(t.id));
    if (!uten.length) return `🎲 ${R.t("Alle temaer")}`;
    if (uten.length <= 2 && valgt.length > 2) return `🎲 ${R.t("Alle unntatt {liste}", { liste: R.ramsOpp(uten.map((t) => t.navn)) })}`;
    return valgt.map((t) => `${t.ikon} ${t.navn}`).join(" · ");
  }

  function temaArk(S) {
    return `
      <h2 id="ark-tittel">${esc(R.t("Velg temaer"))}</h2>
      <p class="ingress">${esc(R.t("Temaene gir fortelleren noe å snakke om. Velg så mange dere vil."))}</p>
      ${R.ui.brikker("temavalg", temaRekke().map((t) => ({ v: t.id, tekst: t.navn, ikon: t.ikon, antall: t.kort.length })), S.oppsett.temaer, { alle: true, etikett: R.t("Temaer") })}
      <button class="knapp" data-h="lukk-ark">${esc(R.t("Ferdig"))}</button>`;
  }

  // The three typed claims as numbered cards; after the reveal the lie gets the stamp.
  // valgt: the card the receiver of a challenge tapped.
  function pastanderHtml(sp, avslort, valgt) {
    return `<ol class="lh-pastander${avslort ? " avslort" : ""}">${sp.kort
      .map((tekst, i) => {
        const logn = avslort && i === sp.logn;
        const sant = avslort && i !== sp.logn;
        const mitt = valgt === i;
        return `<li class="lh-pastand${logn ? " logn" : ""}${sant ? " sant" : ""}${mitt ? " valgt" : ""}">
          <span class="lh-nr" aria-hidden="true">${i + 1}</span>
          <p><span class="vh">${esc(R.t("Nummer {n}", { n: i + 1 }))}${logn ? ", " + esc(R.t("løgnen")) : sant ? ", " + esc(R.t("sant")) : ""}${mitt ? ", " + esc(R.t("ditt valg")) : ""}: </span>${esc(tekst)}</p>
          ${logn ? `<span class="stempel lh-stempel" aria-hidden="true">${esc(R.t("Løgn!"))}</span>` : ""}${sant ? `<span class="lh-sant" aria-hidden="true">${esc(R.t("Sant"))}</span>` : ""}${mitt ? `<span class="lh-mitt" aria-hidden="true">${esc(R.t("Ditt valg"))}</span>` : ""}
        </li>`;
      })
      .join("")}</ol>`;
  }

  // "Si det høyt": three big numbers; after the reveal the lie gets the stamp.
  function tallHtml(sp) {
    return `<div class="lh-tall-rad avslort">${[0, 1, 2]
      .map((i) => {
        const logn = i === sp.logn;
        return `<div class="lh-tall${logn ? " logn" : " sant"}"><span class="lh-siffer" aria-hidden="true">${i + 1}</span>${
          logn ? `<span class="stempel lh-stempel">${esc(R.t("Løgn!"))}</span>` : `<span class="lh-sant">${esc(R.t("Sant"))}</span>`
        }<span class="vh">${esc(R.t("Nummer {n}", { n: i + 1 }))}: ${logn ? esc(R.t("løgnen")) : esc(R.t("sant"))}</span></div>`;
      })
      .join("")}</div>`;
  }

  // A player with a nose that grows with how many they fooled (andel 0–1).
  function neseHtml(i, andel, storrelse) {
    const lengde = andel > 0 ? 0.3 + andel * 0.7 : 0;
    return `<span class="lh-nesefjes ${storrelse || "gigant"}" style="--lengde: ${lengde.toFixed(2)}">${R.avatar(i, storrelse || "gigant")}${
      lengde ? `<span class="lh-nese" aria-hidden="true">${lengde >= 0.75 ? '<span class="lh-blad"></span>' : ""}</span>` : ""
    }</span>`;
  }

  // ---------- Who was fooled? ----------
  // Three ways to enter the same thing: tap those who guessed right, tap those who were fooled
  // (the switch, remembered in the settings), or — «Stor gjeng» — just count the fooled.
  // sp.riktige always holds the listeners who guessed right.

  const erOmvendt = (S) => !!S.oppsett.lurte && !S.spill.stor && lyttere(S.spill).length >= MANGE;
  const tomtValg = (S) => (erOmvendt(S) ? lyttere(S.spill) : []);
  const antallLurt = (sp) => (sp.stor ? sp.lurtAntall : lyttere(sp).length - sp.riktige.length);

  function ferdigTekst(S) {
    const sp = S.spill;
    const alle = lyttere(sp).length;
    if (sp.stor || erOmvendt(S)) {
      const n = antallLurt(sp);
      return !n ? R.t("Ferdig – ingen ble lurt") : n === alle ? R.t("Ferdig – alle ble lurt") : R.t("Ferdig – {n} ble lurt", { n });
    }
    const n = sp.riktige.length;
    return !n ? R.t("Ferdig – ingen hadde rett") : n === alle ? R.t("Ferdig – alle hadde rett") : R.t("Ferdig – {n} hadde rett", { n });
  }

  const hurtigHtml = (alle, ingen) => `<div class="brikker lh-hurtig" role="group" aria-label="${esc(R.t("Hurtigvalg"))}">
      <button class="brikke" data-h="hurtig" data-v="alle" aria-pressed="${alle}">${esc(R.t("Alle"))}</button>
      <button class="brikke" data-h="hurtig" data-v="ingen" aria-pressed="${ingen}">${esc(R.t("Ingen"))}</button>
    </div>`;

  function hvemHtml(S) {
    const sp = S.spill;
    const alle = lyttere(sp);
    if (sp.stor) {
      const n = sp.lurtAntall;
      return `
        <h1 id="skjerm-tittel">${esc(R.t("Hvor mange ble lurt?"))}</h1>
        <p class="hjelp">${esc(R.t("Alle som pekte på feil nummer, rekker opp hånda. Tell hendene."))}</p>
        ${hurtigHtml(n === alle.length, n === 0)}
        ${R.ui.teller("lurt-antall", n, 0, alle.length, { enhet: R.t("av {n}", { n: alle.length }), minus: R.t("Færre ble lurt"), pluss: R.t("Flere ble lurt") })}`;
    }
    const omvendt = erOmvendt(S);
    const mange = alle.length >= MANGE;
    const trykket = alle.filter((i) => sp.riktige.includes(i) !== omvendt);
    // The switch sits under a short list of names and over a long one: in view either way.
    const bryter = mange ? R.ui.bryter("lurte", omvendt, R.t("Trykk heller på dem som ble lurt")) : "";
    const langListe = alle.length > 8;
    return `
      <h1 id="skjerm-tittel">${esc(omvendt ? R.t("Hvem ble lurt?") : R.t("Hvem pekte på nr. {n}?", { n: sp.logn + 1 }))}</h1>
      <p class="hjelp">${esc(omvendt ? R.t("Trykk på alle som pekte på feil nummer.") : R.t("Trykk på alle som gjettet riktig."))}</p>
      ${langListe ? bryter : ""}
      ${mange ? hurtigHtml(trykket.length === alle.length, !trykket.length) : ""}
      ${R.ui.velgere("riktig", alle, trykket)}
      ${langListe ? "" : bryter}`;
  }

  // Redraw only the question under the reveal (a full redraw would stamp «LØGN!» again on every
  // tap), keep the focus on the control that was tapped, and save.
  function tegnHvem(S, el) {
    const boks = R.$("#lh-hvem");
    if (!boks) return R.vis();
    boks.innerHTML = hvemHtml(S);
    const knapp = R.$("#lh-ferdig-tur");
    if (knapp) knapp.textContent = ferdigTekst(S);
    if (el && el.dataset && el.dataset.h) {
      const igjen = boks.querySelector(`[data-h="${CSS.escape(el.dataset.h)}"]${el.dataset.v != null ? `[data-v="${CSS.escape(el.dataset.v)}"]` : ""}`);
      if (igjen && !igjen.disabled) igjen.focus({ preventScroll: true });
    }
    R.lagre();
  }

  // ---------- «Kåringen» ----------

  function topp(liste, minst) {
    const verdier = liste.filter((v) => v != null);
    if (!verdier.length) return null;
    const mal = minst ? Math.min(...verdier) : Math.max(...verdier);
    if (!minst && mal <= 0) return null;
    const hvem = [];
    liste.forEach((v, i) => {
      if (v === mal) hvem.push(i);
    });
    return { verdi: mal, hvem };
  }

  function prisHtml(ikon, overskrift, vinner, tekst, farge, merke) {
    return `<li class="lh-pris" style="--vf: ${farge}">
      <span class="lh-pris-ikon" aria-hidden="true">${ikon}</span>
      <span class="lh-pris-tekst"><span class="etikett">${esc(overskrift)}</span><b>${esc(vinner)}</b><span>${esc(tekst)}</span></span>
      ${merke ? `<span class="lh-rekord">${esc(merke)}</span>` : ""}
    </li>`;
  }

  // The game is over (played to the end or ended early): from now on it is not «in progress».
  // Runs once per game, before «Kåringen» is shown the first time: statistics, the evening's
  // scoreboard and the record (the most people one player has fooled in one game on this phone).
  function fullfor(S) {
    const sp = S.spill;
    if (!sp || sp.feiret) return;
    sp.ferdig = true;
    sp.feiret = true;
    const turer = sum(sp.fortalt);
    R.statistikk("ferdig", { runder: Math.floor(turer / sp.antall), turer, avbrutt: turer < totalt(sp), modus: sp.modus, spillere: sp.antall, stor: !!sp.stor });
    feire = true;
    if (!turer) return;
    R.kveld.registrer(rader(sp));
    const best = Math.max(...sp.lurt);
    sp.gmlRekord = S.rekord;
    sp.rekord = S.rekord > 0 && best > S.rekord; // the very first game sets the record quietly
    if (best > S.rekord) S.rekord = best;
  }

  // One or two short lines: the winner and the awards. First names only — never a claim.
  function delTekst(sp) {
    const navn = (hvem) => (hvem.length > 3 ? R.t("{navn} og {n} til", { navn: hvem.slice(0, 2).map((i) => R.navn(i)).join(", "), n: hvem.length - 2 }) : navneliste(hvem));
    const vinner = topp(sp.poeng);
    const mester = topp(sp.lurt);
    const detektiv = sp.stor ? null : topp(sp.treff);
    const linjer = [`${R.t("Løgnhalsen")} 🤥 ${vinner ? R.t("{navn} vant med {poeng}.", { navn: navn(vinner.hvem), poeng: R.flertall(vinner.verdi, "poeng", "poeng") }) : R.t("Ingen ble lurt i dag.")}`];
    const priser = [];
    if (mester) priser.push(R.t("Mesterløgner: {navn} – lurte {n}", { navn: navn(mester.hvem), n: mester.verdi }));
    if (detektiv) priser.push(R.t("Løgndetektor: {navn} – avslørte {n}", { navn: navn(detektiv.hvem), n: detektiv.verdi }));
    if (priser.length) linjer.push(priser.join(" · "));
    return linjer.join("\n");
  }

  // ---------- A challenge in a link ----------
  // …/lognhalsen/#u=<base64url>. Bytes: the version, four check bytes, then the body XOR-ed with
  // a stream seeded by the check — so neither the claims nor the lie's place can be read in the
  // address. Body: the lie's place (0–2), then name, claim 1, claim 2 and claim 3 as UTF-8 with a
  // line feed between them. The claims are shuffled when the link is made.
  // FROZEN: links that are already sent must keep working. Never change these helpers or the
  // layout of version 1 — add a version instead.

  const U_VER = 1;
  const U_MAKS = 1900; // characters after «u=» (the kit hands vedHash at most 2 000)
  const U_BYTES = 320; // UTF-8 bytes per claim when a link is made (100 emoji would be 400)
  const U_TEKST = R.t("To sannheter og en løgn om meg 🤥 Finner du løgnen?");

  function uSjekk(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x4c48; // "LH": a check from another game's link never fits
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }
  function uMaske(bytes, fro) {
    let a = fro >>> 0;
    const ut = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      ut[i] = bytes[i] ^ (((t ^ (t >>> 14)) >>> 0) & 255);
    }
    return ut;
  }
  function tilB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fraB64(tekst) {
    try {
      const bin = atob(tekst.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((tekst.length + 3) % 4));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    } catch (e) {
      return null;
    }
  }
  const utf8 = (tekst) => new TextEncoder().encode(tekst);

  // Text that somebody typed — here or in a link from anywhere — before it is packed or shown:
  // no control or invisible formatting characters (line breaks, direction overrides, zero-width
  // and tag characters, private use, blank fillers), no towers of combining marks, single spaces,
  // at most `maks` characters. The joiner inside an emoji (U+200D, as in «woman astronaut») is
  // kept where the browser can tell. The result is still only text: every screen writes it with
  // esc(), never as a link.
  // (None of these characters is written in this file. They are made from their numbers, so an
  // editor can neither hide nor drop them.)
  const LIM = String.fromCodePoint(0x200d); // the zero-width joiner
  const MERKE = String.fromCodePoint(0xe000); // private use: free as a marker once those are removed
  const ALLE_LIM = new RegExp(LIM, "g");
  const ALLE_MERKER = new RegExp(MERKE, "g");
  let USYNLIG;
  let TARN = null;
  let EMOJI_LIM = null;
  let IKKE_NAVN;
  try {
    USYNLIG = new RegExp("(?!\\u200D)[\\p{Cc}\\p{Cf}\\p{Co}\\p{Cs}\\p{Zl}\\p{Zp}\\u115F\\u1160\\u2800\\u3164\\uFFA0\\uFFFC\\uFE00-\\uFE0E\\u{E0100}-\\u{E01EF}]", "gu");
    TARN = new RegExp("(\\p{M}{3})\\p{M}+", "gu");
    EMOJI_LIM = new RegExp("(\\p{Extended_Pictographic}[\\uFE0F\\u{1F3FB}-\\u{1F3FF}]?)\\u200D(?=\\p{Extended_Pictographic})", "gu");
    // A first name: letters, marks, emoji, space, hyphen and apostrophe — no dots, slashes or digits.
    IKKE_NAVN = new RegExp("[^\\p{L}\\p{M}\\p{Extended_Pictographic}\\u200D\\uFE0F\\u{1F3FB}-\\u{1F3FF} '\\u2019-]", "gu");
  } catch (e) {
    // A browser without Unicode properties in regular expressions: the ranges that matter.
    // (The joiner is dealt with in rens(); without EMOJI_LIM every one of them is removed.)
    USYNLIG = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u115f\\u1160\\u180e\\u200b\\u200c\\u200e\\u200f\\u2028-\\u202e\\u2060-\\u206f\\u2800\\u3164\\ue000-\\uf8ff\\ufe00-\\ufe0e\\ufeff\\uffa0\\ufff0-\\ufffc]", "g");
    IKKE_NAVN = new RegExp("[\\u0021-\\u0026\\u0028-\\u002c\\u002e-\\u0040\\u005b-\\u0060\\u007b-\\u00bf\\u2000-\\u2018\\u201a-\\u2bff]", "g");
  }
  function rens(tekst, maks) {
    let t = String(tekst == null ? "" : tekst);
    try {
      t = t.normalize("NFC");
    } catch (e) {
      /* keep it as it is */
    }
    t = t.replace(/\s+/g, " ").replace(USYNLIG, "");
    // What is left of the joiner: keep it inside an emoji, drop it everywhere else.
    if (EMOJI_LIM) t = t.replace(EMOJI_LIM, "$1" + MERKE);
    t = t.replace(ALLE_LIM, "").replace(ALLE_MERKER, LIM);
    if (TARN) t = t.replace(TARN, "$1");
    return R.kutt(t.replace(/ {2,}/g, " ").trim(), maks).trim();
  }
  const rensNavn = (tekst) => R.kutt(rens(tekst, 40).replace(IKKE_NAVN, "").replace(/ {2,}/g, " ").trim(), MAKS_NAVN).trim();
  // Whole characters only, until the text fits in `maks` UTF-8 bytes.
  function kuttBytes(tekst, maks) {
    let t = tekst;
    for (let n = Array.from(t).length; n > 0 && utf8(t).length > maks; n--) t = R.kutt(t, n - 1).trim();
    return t;
  }

  // { navn, kort: [three claims in the order they are shown], logn: 0–2 } → "u=…"
  function lagUtfordring(u) {
    const tekst = utf8([u.navn, ...u.kort].join("\n"));
    const kropp = new Uint8Array(tekst.length + 1);
    kropp[0] = u.logn;
    kropp.set(tekst, 1);
    const medVersjon = new Uint8Array(kropp.length + 1);
    medVersjon[0] = U_VER;
    medVersjon.set(kropp, 1);
    const sjekk = uSjekk(medVersjon);
    const ut = new Uint8Array(kropp.length + 5);
    ut[0] = U_VER;
    ut[1] = sjekk >>> 24;
    ut[2] = (sjekk >>> 16) & 255;
    ut[3] = (sjekk >>> 8) & 255;
    ut[4] = sjekk & 255;
    ut.set(uMaske(kropp, sjekk), 5);
    return "u=" + tilB64(ut);
  }

  // "u=…" → { v (the link's own text), navn, kort, logn }, or null for anything that is not a
  // whole, valid link. Punctuation that a chat app glued to the end is ignored.
  function lesUtfordring(fragment) {
    const m = /^u=([A-Za-z0-9_-]{16,})[\s.,;:!?)\]}>»"']*$/.exec(String(fragment == null ? "" : fragment));
    if (!m || m[1].length > U_MAKS) return null;
    const bytes = fraB64(m[1]);
    if (!bytes || bytes.length < 12 || bytes[0] !== U_VER || tilB64(bytes) !== m[1]) return null;
    const sjekk = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;
    const kropp = uMaske(bytes.subarray(5), sjekk);
    const medVersjon = new Uint8Array(kropp.length + 1);
    medVersjon[0] = U_VER;
    medVersjon.set(kropp, 1);
    if (uSjekk(medVersjon) !== sjekk || kropp[0] > 2) return null;
    let tekst;
    try {
      tekst = new TextDecoder("utf-8", { fatal: true }).decode(kropp.subarray(1));
    } catch (e) {
      return null;
    }
    const deler = tekst.split("\n");
    if (deler.length !== 4) return null;
    const kort = deler.slice(1).map((t) => rens(t, MAKS));
    if (kort.some((t) => !t)) return null;
    return { v: "u=" + m[1], navn: rensNavn(deler[0]), kort, logn: kropp[0] };
  }

  const lenkeTil = (v) => location.origin + location.pathname + "#" + v;
  const delUtfordring = (S) => R.del(R.t("Løgnhalsen"), U_TEKST, lenkeTil(S.utf.lenke));
  // The three claims of the draft as they will be sent, or a message about what is missing.
  function utkastKlart(S) {
    const kort = S.utf.utkast.t.map((t) => kuttBytes(rens(t, MAKS), U_BYTES));
    if (kort.some((t) => !t)) return { feil: R.t("Skriv alle tre påstandene først") };
    if (new Set(kort.map((t) => R.normaliser(t) || t)).size < 3) return { feil: R.t("To av påstandene er like") };
    return { kort };
  }

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // Every player on their own phone, 3–20. In turn, one seat tells: the teller gets a theme (from
  // the room's seed and the host's themes) and writes two truths and a lie on their own phone – or
  // chooses to say them out loud and only picks the number the lie will have. The teller's phone
  // shuffles the typed claims and sends them, with the lie's place, in ONE move. Everyone else
  // votes in secret on their own phone. When all the voters still in have voted – or the turn's
  // leader closes the vote after a while – every phone shows the lie, who voted what, and the
  // points: a right vote gives 1, the teller gets 1 for each one fooled (as on one phone). The moves:
  //   { tema: s }                       the teller takes another theme (before sending);
  //   { fortell: s, logn, kort: [3] }   the claims as shown (shuffled) and the lie's place 0–2;
  //   { fortell: s, logn, hoyt: true }  said out loud: only the lie's number goes;
  //   { stem: 0–2, s }                  my vote for the lie (never from the teller);
  //   { lukk: s }                       show the lie without those who have not voted, once one
  //                                     has: from the teller or anyone who has voted. The turn's
  //                                     leader (the teller; when the teller has left, the next
  //                                     seat) gets the button after VENT_MS on its own screen once
  //                                     two have voted (one, when only two vote); the teller and
  //                                     the others who have voted after HOPP_MS with one vote – so
  //                                     neither a quiet teller nor votes lost with a line stop
  //                                     anybody;
  //   { hopp: s }                       the turn goes on without claims: the teller passes, or the
  //                                     others after a long wait (HOPP_MS on their own clock);
  //   { neste: s }                      on from the result: the next teller, or «Kåringen». The
  //                                     leader has the button; the others a link after VENT_MS;
  //   { slutt: s }                      the leader goes to «Kåringen» from a result.
  // sp.steg goes up with every phase and theme: a move names the step it was made for, so a late,
  // doubled or stale one – or one from the wrong seat or in the wrong phase – is ignored the same
  // way on every phone, and nothing a modified phone sends can throw.
  // Why the lie comes WITH the claims (and not tapped after the votes): the teller is bound to it
  // before anyone votes and cannot change it after seeing the votes, the result comes the moment the
  // last vote is in – also when the teller's phone has gone quiet or the teller has left – and it
  // saves a round trip. The price is the friends level, as the fingers in Pekefingeren: every phone
  // holds the lie in memory from then on; no screen, markup, label or title shows it before the
  // result.
  // The claims are free text through the room: at most 60 characters each (NETT_TEGN, the house
  // rule of R.nett.tekst and what the privacy page promises), cleaned with R.nett.tekst when sent
  // and again when played. Three of them fit in one move (≤ 1 KB) even as emoji. On one phone a
  // claim may still be 100 characters long.
  // A teller who leaves before sending: the turn goes on to the next seat. After sending: the vote
  // goes on (the lie is known), the teller gets no points. A voter who leaves: its vote goes and it
  // is not waited for. Fewer than three left: the match is over (the room ends it; the rules agree).
  // Nothing in the rules reads a clock, a random number or a setting of the phone (the clock only
  // decides when this phone sends and when a link appears; the shuffle is in the teller's move).
  const NETT_MIN = 3;
  const NETT_MAKS = 20;
  const NETT_TEGN = 60;
  // The room's list holds 2000 moves: well before that, the next turn is «Kåringen» (and the
  // results say why).
  const NETT_TAK = 1700;
  // So that a whole match fits: at most this many rounds with this many seats – a turn is a move
  // for each seat (the claims, the votes) and room for ten more (new themes, closing, going on).
  // With 3–14 seats any 1–5 rounds fit; 5 rounds become 4 from 15 seats, 3 from 17, 2 with 20.
  const nettRunder = (antall) => R.klamp(Math.floor(NETT_TAK / (antall * (antall + 10))), 1, 5);
  // The fewest seats for which the host's rounds are cut (0: never, up to NETT_MAKS).
  function nettGrense(runder) {
    for (let n = NETT_MIN; n <= NETT_MAKS; n++) if (nettRunder(n) < runder) return n;
    return 0;
  }
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const ute = (sp, i) => paNett(sp) && sp.ute.includes(i);
  const seter = (sp) => Array.from({ length: sp.antall }, (_, i) => i);
  const inne = (sp) => seter(sp).filter((i) => !ute(sp, i));
  // The voters of this turn: every seat still in but the teller.
  const velgere = (sp) => inne(sp).filter((i) => i !== sp.teller);
  const meg = () => (R.nett ? R.nett.meg() : -1);
  const iSete = (sp, i) => Number.isInteger(i) && i >= 0 && i < sp.antall;
  // The first seat still in from seat s on (s itself when it is in).
  function forsteInne(sp, s) {
    for (let k = 0; k < sp.antall; k++) {
      const i = (s + k) % sp.antall;
      if (!ute(sp, i)) return i;
    }
    return s;
  }
  const harStemt = (sp) => velgere(sp).filter((i) => sp.stem[i] != null);
  const alleStemt = (sp) => velgere(sp).every((i) => sp.stem[i] != null);
  // The lie may be shown without the missing votes once one vote is in – by the teller, or by
  // anyone who has voted. (When the button appears on which phone is the screen's business: the
  // leader after 20 s once two have voted – one, when only two vote – and the teller and the others
  // who have voted after 90 s with one vote, so votes lost with a line stop nobody: see kanLukkeNa.)
  const kanLukke = (sp) => harStemt(sp).length >= Math.max(1, Math.min(2, velgere(sp).length - 1));
  function kanLukkeFra(sp, sete) {
    if (sp.fase !== "stem" || !iSete(sp, sete) || ute(sp, sete) || !harStemt(sp).length) return false;
    return sete === sp.teller || sp.stem[sete] != null;
  }
  const turer = (sp) => sp.runder * sp.antall;

  function nettTema(sp) {
    const k = sp.stokk[sp.pos % sp.stokk.length];
    sp.pos += 1;
    return k;
  }
  // The turn at sp.k – or the first one after it whose teller is still in. None left: the match is over.
  function nettTur(sp) {
    while (sp.k < turer(sp) && ute(sp, (sp.forste + sp.k) % sp.antall)) sp.k += 1;
    sp.siste = null;
    if (sp.k >= turer(sp)) {
      sp.ferdig = true;
      return;
    }
    sp.teller = (sp.forste + sp.k) % sp.antall;
    sp.leder = sp.teller;
    sp.tema = nettTema(sp);
    sp.fase = "skriv";
    sp.kort = null;
    sp.hoyt = false;
    sp.logn = null;
    sp.stem = Array(sp.antall).fill(null);
    sp.steg += 1;
  }
  // On to the next turn – or «Kåringen», when the room's list is nearly full. n: the move's place.
  function nettVidere(sp, n) {
    if (Number.isInteger(n) && n >= NETT_TAK) {
      sp.ferdig = true;
      sp.tak = true;
      return;
    }
    sp.k += 1;
    nettTur(sp);
  }
  // The lie is shown: a right vote gives 1 point, the teller 1 for each voter fooled (not when the
  // teller has left: a seat that left is not ranked). The story line asks for one of the two true
  // claims, picked by the move's own chance (the same on every phone).
  function nettAvslor(sp, rng) {
    const med = velgere(sp);
    const stemt = med.filter((i) => sp.stem[i] != null);
    const riktige = stemt.filter((i) => sp.stem[i] === sp.logn);
    const lurt = stemt.length - riktige.length;
    for (const i of riktige) {
      sp.poeng[i] += 1;
      sp.treff[i] += 1;
    }
    const inneNa = !ute(sp, sp.teller);
    if (inneNa) {
      sp.poeng[sp.teller] += lurt;
      sp.lurt[sp.teller] += lurt;
      sp.fortalt[sp.teller] += 1;
    }
    const sanne = [0, 1, 2].filter((i) => i !== sp.logn);
    const x = typeof rng === "function" ? rng() : 0;
    sp.siste = {
      teller: sp.teller,
      tema: sp.tema,
      kort: sp.kort,
      hoyt: sp.hoyt,
      logn: sp.logn,
      stem: sp.stem.slice(),
      med,
      riktige,
      lurt,
      av: stemt.length,
      pluss: inneNa ? lurt : 0,
      sann: inneNa ? sanne[Math.min(1, Math.floor(x * 2))] : null,
    };
    sp.fase = "vist";
    sp.steg += 1;
  }

  // What this phone is to do now ("" = nothing): the claims (the teller), or my vote.
  function minOppgave(sp) {
    const i = meg();
    if (!paNett(sp) || sp.ferdig || i < 0 || ute(sp, i)) return "";
    if (sp.fase === "skriv" && i === sp.teller) return `fortell:${sp.steg}`;
    if (sp.fase === "stem" && i !== sp.teller && sp.stem[i] == null) return `stem:${sp.steg}`;
    return "";
  }

  // The move this phone OWES the room (the claims, or a vote): { nokkel, t }, from the tap until it
  // is in the room's list. Until then the screen says «sender», and there is nothing to tap. It goes
  // again only when the room has really turned it down – another move took the place it was sent
  // for (a move has been played since: sendtVed) – or the line has been down since (linjeBrutt).
  // With many voting at once, the phones that lost the race do not all go again at once: each waits
  // for its turn among the voters still missing, from the turn's leader on (KO_MS apart; the first
  // goes at once), so a copy mostly lands at the first try and no phone comes near the room's limit
  // of 20 messages per 10 s. A copy the room dropped with nothing in its place («fort») goes again
  // after a quiet while (STILLE_MS), and never more than SEND_TAK copies go in 10 s. The clock only
  // decides WHEN this phone sends – never anything in the game. (As in Pekefingeren.)
  const KO_MS = 200;
  const STILLE_MS = 4000;
  const SEND_TAK = 8;
  // «Gå videre uten …» appears after this long on the phone's own screen: closing the vote (the
  // leader, once enough have voted), going on from a result (the others) …
  const VENT_MS = 20000;
  // … and after this long: «Hopp over …» while the teller writes (writing three claims takes a
  // while), and closing the vote with one vote in (the teller, and the others who have voted).
  const HOPP_MS = 90000;
  let skylder = null;
  let sendtVed = -1; // the moves played on this phone when the owed move was last sent
  let linjeBrutt = false; // the line has been down since then
  let koId = null; // a copy waiting for its turn
  let stilleId = null; // the look after a copy went: was it dropped with nothing in its place?
  let sendt10 = 0; // copies sent in the last 10 s
  let ventPa = { nokkel: "", klar: {}, id: {} }; // the waits before a way on appears (by length)
  let antallTrekk = 0; // moves played on this phone in this match
  let merket = { nokkel: "", v: -1 }; // the claim I have tapped as the lie, not sent yet
  // The teller's draft, on this phone only (never stored, never sent before «Bland og send»).
  let utkast = { nokkel: "", t: ["", "", ""], hoyt: false, logn: -1 };
  let tegnes = false; // a live move changed the state: etter() draws
  let vistFase = ""; // the step this phone's screen shows (a new one is drawn as a new screen)
  let vistTema = -1; // the theme this phone's screen shows
  let nettFeire = false; // «Kåringen» was just reached (not a reload)

  const skyldig = (sp) => !!skylder && skylder.nokkel === minOppgave(sp);
  function glemSkyld() {
    skylder = null;
    clearTimeout(koId);
    clearTimeout(stilleId);
    koId = null;
    stilleId = null;
  }
  // false: it did not go (no line, or a move of mine is on its way).
  function sendNa() {
    if (!skylder) return false;
    if (!R.nett.tilkoblet()) linjeBrutt = true;
    if (!R.nett.send(skylder.t)) return false;
    sendtVed = antallTrekk;
    linjeBrutt = false;
    sendt10 += 1;
    setTimeout(() => (sendt10 -= 1), 10000);
    clearTimeout(stilleId);
    stilleId = setTimeout(stille, STILLE_MS);
    return true;
  }
  // My turn among the voters still missing, from the turn's leader on: 0 goes at once.
  function ko(sp) {
    if (sp.fase !== "stem") return 0;
    const rekke = [];
    for (let k = 0; k < sp.antall; k++) {
      const i = (sp.leder + k) % sp.antall;
      if (!ute(sp, i) && i !== sp.teller && sp.stem[i] == null) rekke.push(i);
    }
    return Math.max(0, rekke.indexOf(meg()));
  }
  // The owed move: drop it when it can no longer count (the step is over), and send it again when
  // the room turned it down (now, or when it is this phone's turn) or the line has been down.
  // `taust`: nothing came back for a while, so the room dropped it. true: it went now.
  function planlegg(sp, taust) {
    if (!skylder) return false;
    if (!skyldig(sp)) {
      glemSkyld();
      return false;
    }
    if (koId) return false; // a copy is waiting for its turn
    if (!R.nett.tilkoblet()) {
      linjeBrutt = true;
      return false;
    }
    if (R.nett.venter()) return false; // ours is on its way: its answer comes first
    if (!linjeBrutt && !taust && antallTrekk <= sendtVed) return false; // not turned down
    const ms = sendt10 >= SEND_TAK ? 1000 : linjeBrutt ? 0 : ko(sp) * KO_MS;
    if (ms > 0) {
      koId = setTimeout(igjen, ms);
      return false;
    }
    return sendNa();
  }
  // The owed move's turn has come (a local timer): it goes, unless something changed meanwhile.
  function igjen() {
    koId = null;
    const S = R.S;
    const sp = S && S.spill;
    if (!paNett(sp) || !skylder) return;
    if (!skyldig(sp)) planlegg(sp, false);
    else if (!R.nett.tilkoblet()) linjeBrutt = true;
    else if (R.nett.venter()) return; // an answer is coming: etter() looks again then
    else if (sendt10 >= SEND_TAK) koId = setTimeout(igjen, 1000);
    else sendNa();
    if (tegnes) {
      tegnes = false;
      nettTegn(S);
    }
  }
  // A while after a copy went: still owed, and nothing of ours on its way – the room dropped it.
  function stille() {
    stilleId = null;
    const S = R.S;
    const sp = S && S.spill;
    if (!paNett(sp) || !skylder) return;
    if (R.nett.venter()) stilleId = setTimeout(stille, STILLE_MS);
    else planlegg(sp, true);
    if (tegnes) {
      tegnes = false;
      nettTegn(S);
    }
  }

  // The step this phone's screen shows. While the teller writes it is the turn (a new theme is the
  // same screen, drawn again); else the phase and its step.
  const fasenokkel = (sp) => (sp.ferdig ? "slutt" : sp.fase === "skriv" ? `skriv:${sp.k}` : `${sp.fase}:${sp.steg}`);
  // Has this phone shown the step long enough? Then a way on appears: closing the vote (the leader
  // after VENT_MS, the teller and anyone who has voted after HOPP_MS: kanLukkeNa), going on from a
  // result (the others, after VENT_MS) or skipping a teller (the others, after HOPP_MS). The key is
  // the step and its leader, so a new leader gets the whole wait. The first call for a key starts
  // the clock; when it runs out the screen is drawn again – never while this phone has something of
  // its own to send (the teller writing, a voter choosing).
  const ventNokkel = (sp) => (sp.fase === "skriv" ? fasenokkel(sp) : `${fasenokkel(sp)}:${sp.leder}`);
  const ventMs = (sp) => (sp.fase === "skriv" ? HOPP_MS : VENT_MS);
  // (ms: a wait of another length for the same step – its clock starts at the first call too.)
  function lenge(sp, ms = ventMs(sp)) {
    const nokkel = ventNokkel(sp);
    if (ventPa.nokkel !== nokkel) {
      Object.values(ventPa.id).forEach(clearTimeout);
      ventPa = { nokkel, klar: {}, id: {} };
    }
    if (!(ms in ventPa.id)) {
      ventPa.id[ms] = setTimeout(() => {
        if (ventPa.nokkel !== nokkel) return;
        ventPa.klar[ms] = true;
        const S = R.S;
        if (S && paNett(S.spill) && ventNokkel(S.spill) === nokkel && S.skjerm === NETT.skjerm(S) && !(minOppgave(S.spill) && !skyldig(S.spill))) R.vis();
      }, ms);
    }
    return !!ventPa.klar[ms];
  }
  // May this phone close the vote now? The leader after VENT_MS once enough have voted; the teller
  // and anyone who has voted after HOPP_MS, with one vote in.
  function kanLukkeNa(sp) {
    const jeg = meg();
    const kort = lenge(sp, VENT_MS);
    const langt = lenge(sp, HOPP_MS);
    if (!kanLukkeFra(sp, jeg)) return false;
    return (jeg === sp.leder && kanLukke(sp) && kort) || langt;
  }
  const tellerTekst = (sp) => R.t("{n} av {m} har stemt", { n: harStemt(sp).length, m: velgere(sp).length });
  // What a choosing screen shows besides the count: while none of it changes, a live move only
  // writes the count (a voter choosing), or nothing at all (the teller writing).
  const valgNokkel = (sp) => `${minOppgave(sp)}|${skyldig(sp) ? 1 : 0}|${sp.tema}|${utkast.hoyt ? 1 : 0}`;
  // The draft belongs to the turn (a new theme keeps it).
  const utkastNokkel = (sp) => `tur:${sp.k}`;
  function mittUtkast(sp) {
    const nokkel = utkastNokkel(sp);
    if (utkast.nokkel !== nokkel) utkast = { nokkel, t: ["", "", ""], hoyt: false, logn: -1 };
    return utkast;
  }
  // The typed claims as they will go: cleaned (R.nett.tekst) and with no lone surrogates. (No
  // lookbehind in a regex: older Safari cannot even load a script that has one.)
  const helTekst = (s) => String(s == null ? "" : s).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : ""));
  const nettTekster = (u) => u.t.map((x) => R.nett.tekst(helTekst(x), NETT_TEGN));
  const utkastKlar = (u) => (u.hoyt ? heltall(u.logn, 0, 2) : nettTekster(u).every(Boolean));

  // Sounds and words for a step that just came (live only: a replay is silent).
  function siSteg(sp) {
    const jeg = meg();
    const navn = R.navn(sp.teller);
    if (sp.fase === "skriv") R.si(jeg === sp.teller ? R.t("Din tur å fortelle: {tema}", { tema: ALLE[sp.tema].tekst }) : R.t("{navn} forteller: {tema}", { navn, tema: ALLE[sp.tema].tekst }));
    else if (sp.fase === "stem") R.si(jeg === sp.teller ? R.t("Påstandene dine er sendt. Nå stemmer de andre.") : R.t("{navn} har sendt påstandene. Hvilken er løgnen?", { navn }));
    else if (sp.fase === "vist") {
      const r = sp.siste;
      R.si(`${r.hoyt ? R.t("Løgnen var nummer {n}.", { n: r.logn + 1 }) : R.t("Løgnen var nummer {n}: {tekst}", { n: r.logn + 1, tekst: r.kort[r.logn] })} ${r.lurt === 0 ? R.t("Avslørt!") : r.lurt === r.av ? R.t("Lurte alle sammen!") : R.t("Lurte {n} av {av}!", { n: r.lurt, av: r.av })}`);
    }
  }
  function lydVist(sp) {
    const r = sp.siste;
    R.vibrer([80, 40, 140]);
    if (r.lurt === 0) R.lyd.latter();
    else if (r.lurt === r.av) {
      R.lyd.fanfare();
      R.konfetti(["--aksent", "--rosa", "--lampe"]);
    } else R.lyd.riktig();
    if (r.lurt) setTimeout(() => R.lyd.tone(260, 0, 0.55, "triangle", 0.12, 780), 300);
  }
  // After a live move: a new step is a new screen (with its sound); else the same one again – or,
  // while this phone is choosing, only the count (and while the teller writes, nothing).
  function nettTegn(S) {
    const sp = S.spill;
    if (R.S !== S || !S.skjerm || S.skjerm === "nett" || !paNett(sp)) return;
    const mal = NETT.skjerm(S);
    if (S.skjerm !== mal || fasenokkel(sp) !== vistFase) {
      if (sp.ferdig) nettFeire = true;
      else if (sp.fase === "vist") lydVist(sp);
      else if (sp.fase === "stem") R.lyd.sveip();
      else R.lyd.snu();
      R.gaTil(mal);
      if (!sp.ferdig) siSteg(sp);
      return;
    }
    if (sp.fase === "skriv" && sp.tema !== vistTema) R.lyd.snu();
    const valg = R.$("#skjerm [data-nett-valg]");
    if (valg && valg.dataset.nettValg === valgNokkel(sp)) {
      const teller = R.$("#skjerm [data-nett-teller]");
      if (teller) teller.textContent = tellerTekst(sp);
      return;
    }
    R.vis();
  }

  // A screen of the net. Drawn again for the step it already shows (a vote came in, the wait is
  // over, a tap): a marker for the CSS, so the cards, the stamp and the nose do not land again.
  function nettVis(S, fn) {
    const nokkel = fasenokkel(S.spill);
    const igjen = vistFase === nokkel;
    vistFase = nokkel;
    return (igjen ? '<i class="nett-rolig" hidden></i>' : "") + fn(S);
  }

  const avsluttLenke = () => R.ui.lenke(R.t("Avslutt"), "avslutt");
  // Who has voted: one row per voter still in – never what.
  const klarListe = (sp) =>
    `<ul class="nett-seter lh-n-klare">${velgere(sp)
      .map((i) => {
        const har = sp.stem[i] != null;
        return `<li class="${har ? "med" : "av"}">${R.avatar(i)}<b>${esc(R.navn(i))}</b><span>${esc(har ? R.t("har stemt") : R.t("tenker …"))}</span></li>`;
      })
      .join("")}</ul>`;
  // Progress dots for this round, in seat order: who has told already, who is telling now.
  function nettFremdrift(sp) {
    const forste = (rundeNr(sp) - 1) * sp.antall;
    const ferdige = [];
    for (let k = forste; k < sp.k; k++) ferdige.push((sp.forste + k) % sp.antall);
    return R.ui.fremdrift(sp.antall, sp.teller, ferdige);
  }
  // The theme for everyone while the teller writes.
  function nettTemaKort(sp, fot) {
    const k = ALLE[sp.tema];
    const t = tema(k.t);
    return `<div class="lh-temakort">${R.ui.storkort({ etikett: `${t.ikon} ${t.navn}`, tekst: k.tekst, fot, klasse: k.tekst.length > 34 ? "lh-tema lh-langt" : "lh-tema" })}</div>`;
  }

  // The teller writes, on the teller's phone only: the theme («Nytt» swaps it for everyone), three
  // fields of at most 60 characters with a counter – or, said out loud, the lie's number.
  function nettSkrivSelv(S) {
    const sp = S.spill;
    const u = mittUtkast(sp);
    const k = ALLE[sp.tema];
    const t = tema(k.t);
    vistTema = sp.tema;
    const topp = `
      <div class="lh-skriv-topp">
        <p class="etikett">🤫 ${esc(R.t("Bare du ser dette"))}</p>
        <h1 id="skjerm-tittel">${esc(u.hoyt ? R.t("Si dem høyt") : R.t("To sannheter og en løgn"))}</h1>
      </div>`;
    if (skyldig(sp)) {
      return `${topp}
        <div class="papirboks lh-n-mitt sender" data-hemmelig>
          <p class="lh-n-mitt-status" role="status">${esc(R.nett.tilkoblet() ? R.t("Sender påstandene dine …") : R.t("Påstandene sendes så snart mobilen er på nett igjen."))}</p>
        </div>
        ${R.ui.dokk(R.ui.lenkerad(avsluttLenke()))}`;
    }
    const boks = `<div class="lh-temaboks">
        <div class="lh-temaboks-tekst"><span class="etikett">${t.ikon} ${esc(t.navn)}</span><p>${esc(k.tekst)}</p></div>
        <button class="knapp-2 liten" data-h="n-tema" aria-label="${esc(R.t("Nytt tema"))}"><span aria-hidden="true">🎲</span> ${esc(R.t("Nytt"))}</button>
        ${tipsHtml({ modus: u.hoyt ? "hoyt" : "skriv", k: sp.k, tipsFro: sp.tipsFro })}
      </div>`;
    const lenker = R.ui.lenkerad(R.ui.lenke(u.hoyt ? R.t("Skriv dem i stedet") : R.t("Si dem høyt i stedet"), "n-modus"), R.ui.lenke(R.t("Stå over"), "n-hopp"), avsluttLenke());
    if (u.hoyt) {
      return `${topp}
        ${boks}
        <section class="seksjon lh-n-hoyt" data-hemmelig data-nett-valg="${esc(valgNokkel(sp))}">
          <h2 id="lh-n-logn-tittel">${esc(R.t("Hvilket nummer blir løgnen?"))}</h2>
          <div class="lh-tall-rad" role="group" aria-labelledby="lh-n-logn-tittel">${[0, 1, 2]
            .map((i) => `<button class="lh-tall" data-h="n-logn" data-v="${i}" aria-pressed="${u.logn === i}" aria-label="${esc(R.t("Løgnen blir nummer {n}", { n: i + 1 }))}"><span class="lh-siffer" aria-hidden="true">${i + 1}</span></button>`)
            .join("")}</div>
          <p class="hjelp">${esc(R.t("Si påstandene høyt som nummer 1, 2 og 3 – med løgnen på nummeret du velger. Bare tallet går til de andre mobilene."))}</p>
        </section>
        ${lenker}
        ${R.ui.dokk(R.ui.knapp(u.logn >= 0 ? R.t("Klar – løgnen er nr. {n}", { n: u.logn + 1 }) : R.t("Velg et nummer"), "n-fortell", { id: "lh-n-send", av: u.logn < 0 }))}`;
    }
    // (The counter counts signs, as the rules do; maxlength counts the halves of an emoji, so it
    // leaves room for 60 of them – the field's own handler cuts at 60 signs.)
    const felt = (i, merke, klasse) => `
      <label class="lh-felt ${klasse}" for="lh-n-felt-${i}">
        <span class="lh-felt-hode"><span class="lh-merke">${merke}</span><span class="lh-tegn" id="lh-n-tegn-${i}" aria-hidden="true">${Array.from(u.t[i]).length}/${NETT_TEGN}</span></span>
        <textarea id="lh-n-felt-${i}" data-felt="n-utkast" data-i="${i}" rows="2" maxlength="${NETT_TEGN * 2}" placeholder="${esc(k.start)}" autocomplete="off" autocapitalize="sentences" enterkeyhint="${i < 2 ? "next" : "done"}">${esc(u.t[i])}</textarea>
      </label>`;
    return `${topp}
      ${boks}
      <div class="lh-felter" data-hemmelig data-nett-valg="${esc(valgNokkel(sp))}">
        ${felt(0, `✅ ${esc(R.t("Sant"))}`, "sant")}
        ${felt(1, `✅ ${esc(R.t("Også sant"))}`, "sant")}
        ${felt(2, `🤥 ${esc(R.t("Løgnen"))}`, "logn")}
      </div>
      <p class="hjelp">${esc(R.t("Mobilen blander rekkefølgen, så ingen ser hvilken som er løgnen. Påstandene går til de andre mobilene."))}</p>
      ${lenker}
      ${R.ui.dokk(R.ui.knapp(R.t("Bland og send"), "n-fortell", { id: "lh-n-send", av: !utkastKlar(u) }))}`;
  }

  // The others while the teller writes: who tells, and the theme.
  function nettSkrivVent(S) {
    const sp = S.spill;
    const t = sp.teller;
    const navn = R.navn(t);
    const klar = lenge(sp);
    vistTema = sp.tema;
    return `
      ${nettFremdrift(sp)}
      <div class="lh-teller">${R.avatar(t, "stor")}<div><p class="etikett">${esc(R.t("Nå forteller"))}</p><h1 id="skjerm-tittel">${esc(navn)}</h1></div></div>
      ${nettTemaKort(sp, R.t("{navn} skriver to sannheter og en løgn om dette.", { navn }))}
      ${R.ui.dokk(
        `<p class="nett-vent lh-n-skriver"><span class="nett-laster${R.rolig() ? " rolig" : ""}" aria-hidden="true"><i></i><i></i><i></i></span> ${esc(R.t("{navn} skriver …", { navn }))}</p>`,
        R.ui.lenkerad(klar ? R.ui.lenke(R.t("Hopp over {navn}", { navn }), "n-hopp") : "", avsluttLenke()),
      )}`;
  }

  // The claims as buttons to vote with (typed), or the three numbers (said out loud).
  function stemValg(sp, v) {
    if (sp.hoyt) {
      return `<div class="lh-tall-rad lh-n-tall" role="group" aria-labelledby="skjerm-tittel">${[0, 1, 2]
        .map((i) => `<button class="lh-tall" data-h="n-merk" data-v="${i}" aria-pressed="${v === i}" aria-label="${esc(R.t("Nummer {n}", { n: i + 1 }))}"><span class="lh-siffer" aria-hidden="true">${i + 1}</span></button>`)
        .join("")}</div>`;
    }
    return `<ol class="lh-pastander lh-valg lh-n-valg">${sp.kort
      .map(
        (tekst, i) =>
          `<li><button class="lh-pastand" data-h="n-merk" data-v="${i}" aria-pressed="${v === i}"><span class="lh-nr" aria-hidden="true">${i + 1}</span><span class="lh-ptekst"><span class="vh">${esc(R.t("Nummer {n}", { n: i + 1 }))}: </span>${esc(tekst)}</span></button></li>`,
      )
      .join("")}</ol>`;
  }

  // The vote: my choice on my phone (choosing, on its way, or in), the teller's view, and who the
  // room is waiting for – never what anyone voted, never which claim is the lie.
  function nettStem(S) {
    const sp = S.spill;
    const jeg = meg();
    const t = sp.teller;
    const oppgave = minOppgave(sp);
    const lukkNa = kanLukkeNa(sp); // (the waits before the vote can be closed start with the step)
    const hode = `<div class="lh-teller liten">${R.avatar(t, "mid")}<div><p class="etikett">${esc(jeg === t ? R.t("Du forteller") : R.t("{navn} forteller", { navn: R.navn(t) }))}</p><p class="lh-tema-linje">${esc(ALLE[sp.tema].tekst)}</p></div></div>`;
    if (oppgave && !skyldig(sp)) {
      const v = merket.nokkel === oppgave && heltall(merket.v, 0, 2) ? merket.v : -1;
      return `
        ${hode}
        <section class="seksjon lh-n-velg" data-hemmelig data-nett-valg="${esc(valgNokkel(sp))}">
          <div class="seksjon-hode"><h1 id="skjerm-tittel">${esc(R.t("Hvilken er løgnen?"))}</h1><span class="tall" data-nett-teller>${esc(tellerTekst(sp))}</span></div>
          ${sp.hoyt ? `<p class="hjelp">${esc(R.t("Hør på {navn}: tre påstander som nummer 1, 2 og 3.", { navn: R.navn(t) }))}</p>` : ""}
          ${stemValg(sp, v)}
          <p class="hjelp">${esc(R.t("Ingen ser hva du stemmer før fasiten vises."))}</p>
        </section>
        ${R.ui.dokk(R.ui.knapp(v >= 0 ? R.t("Løgnen er nr. {n}", { n: v + 1 }) : R.t("Trykk på løgnen"), "n-stem", { id: "lh-n-stem", av: v < 0 }), R.ui.lenkerad(avsluttLenke()))}`;
    }
    const mangler = velgere(sp).filter((i) => sp.stem[i] == null);
    const lukk = !oppgave && jeg >= 0 && lukkNa ? R.ui.knapp2(mangler.length === 1 ? R.t("Gå videre uten {navn}", { navn: R.navn(mangler[0]) }) : R.t("Gå videre uten de som mangler"), "n-lukk") : "";
    const liste = `
      <section class="seksjon">
        <div class="seksjon-hode"><h2>${esc(R.t("Hvem har stemt?"))}</h2><span class="tall">${esc(tellerTekst(sp))}</span></div>
        ${klarListe(sp)}
      </section>`;
    let midt;
    if (jeg === t && !ute(sp, jeg)) {
      // The teller's own phone: the claims as the others see them – or, said out loud, a card that
      // shows the lie's number while it is held.
      midt = sp.hoyt
        ? `<h1 id="skjerm-tittel">${esc(R.t("Si dem høyt nå!"))}</h1>
           <p class="hjelp">${esc(R.t("Si påstandene som nummer 1, 2 og 3. De andre stemmer på mobilen sin."))}</p>
           <div class="lh-n-mappe">${R.ui.mappe({ id: "n-logn", etikett: R.t("Løgnen din") })}</div>`
        : `<h1 id="skjerm-tittel">${esc(R.t("De andre stemmer"))}</h1>${pastanderHtml(sp, false)}`;
    } else {
      // (My own vote, on my own phone.)
      const mitt = oppgave ? skylder.t.stem : sp.stem[jeg];
      const status = !oppgave ? `✓ ${esc(R.t("Du har stemt."))}` : esc(R.nett.tilkoblet() ? R.t("Sender stemmen din …") : R.t("Stemmen din sendes så snart mobilen er på nett igjen."));
      midt = `<h1 id="skjerm-tittel">${esc(R.t("Venter på de andre …"))}</h1>
        ${
          heltall(mitt, 0, 2)
            ? `<div class="papirboks lh-n-mitt${oppgave ? " sender" : ""}" data-hemmelig${oppgave ? "" : " data-nett-sendt"}>
                <p class="lh-n-mitt-status" role="status">${status}</p>
                <p class="lh-n-mitt-valg"><span class="lh-nr" aria-hidden="true">${mitt + 1}</span><span>${sp.hoyt ? esc(R.t("Du tror løgnen er nummer {n}.", { n: mitt + 1 })) : `<span class="vh">${esc(R.t("Du tror løgnen er nummer {n}.", { n: mitt + 1 }))} </span>${esc(sp.kort[mitt])}`}</span></p>
              </div>`
            : ""
        }`;
    }
    return `
      ${hode}
      ${midt}
      ${liste}
      ${R.ui.dokk(lukk, R.ui.lenkerad(avsluttLenke()))}`;
  }

  // The result on every phone: the lie, who believed what, the points and the story line.
  function nettVist(S) {
    const sp = S.spill;
    const r = sp.siste;
    const t = r.teller;
    const navn = R.navn(t);
    const gikk = ute(sp, t);
    const jeg = meg();
    const overskrift = r.lurt === 0 ? R.t("Avslørt!") : r.lurt === r.av ? R.t("Lurte alle sammen!") : R.t("Lurte {n} av {av}!", { n: r.lurt, av: r.av });
    const riktige = r.riktige.filter((i) => !ute(sp, i));
    const deler = [];
    if (r.pluss) deler.push(R.t("{navn} får {n} poeng", { navn, n: r.pluss }));
    if (riktige.length > 3) deler.push(R.t("De {n} som gjettet riktig, får 1 poeng hver", { n: riktige.length }));
    else if (riktige.length) deler.push(riktige.length > 1 ? R.t("{navn} får 1 poeng hver", { navn: navneliste(riktige) }) : R.t("{navn} får 1 poeng", { navn: navneliste(riktige) }));
    const poeng = rader(sp)
      .filter((x) => !ute(sp, x.i))
      .map((x) => ({ ...x, pluss: x.i === t ? r.pluss : riktige.includes(x.i) ? 1 : 0 }));
    // Who believed what: one row per number somebody voted for, the lie first.
    const rekke = [r.logn, ...[0, 1, 2].filter((i) => i !== r.logn)];
    const stemmer = rekke.map((i) => ({ i, hvem: r.med.filter((s) => r.stem[s] === i) })).filter((x) => x.hvem.length);
    const uten = r.med.filter((s) => r.stem[s] == null);
    const bak = r.sann == null || gikk ? "" : r.hoyt ? esc(R.t("nr. {n}", { n: r.sann + 1 })) : `<em>${esc(R.t("«{tekst}»", { tekst: r.kort[r.sann] }))}</em>`;
    const siste = sp.k + 1 >= turer(sp) || !Array.from({ length: turer(sp) - sp.k - 1 }, (_, d) => (sp.forste + sp.k + 1 + d) % sp.antall).some((i) => !ute(sp, i));
    let neste = -1;
    for (let k = sp.k + 1; k < turer(sp) && neste < 0; k++) if (!ute(sp, (sp.forste + k) % sp.antall)) neste = (sp.forste + k) % sp.antall;
    const leder = R.nett.erMeg(sp.leder);
    const dokk = leder
      ? R.ui.dokk(siste ? R.ui.knapp(R.t("Til kåringen"), "n-neste") : R.ui.knapp(R.t("Neste: {navn}", { navn: R.navn(neste) }), "n-neste"), R.ui.lenkerad(siste ? "" : R.ui.lenke(R.t("Til kåringen"), "n-slutt"), avsluttLenke()))
      : R.ui.dokk(
          `<p class="nett-vent">${esc(R.t("{navn} går videre når dere er klare.", { navn: R.navn(sp.leder) }))}</p>`,
          R.ui.lenkerad(jeg >= 0 && !ute(sp, jeg) && lenge(sp) ? R.ui.lenke(R.t("Gå videre uten {navn}", { navn: R.navn(sp.leder) }), "n-neste") : "", avsluttLenke()),
        );
    return `
      <div class="lh-resultat${r.lurt === 0 ? " avslort" : ""}">
        ${neseHtml(t, r.av ? r.lurt / r.av : 0)}
        <p class="etikett">${esc(navn)}</p>
        <h1 id="skjerm-tittel">${esc(overskrift)}</h1>
        <p class="ingress">${esc(deler.length ? deler.join(". ") + "." : R.t("Ingen poeng denne gangen."))}${gikk ? " " + esc(R.t("{navn} har forlatt kampen og får ingen poeng.", { navn })) : ""}</p>
      </div>
      ${r.hoyt ? tallHtml(r) : pastanderHtml(r, true)}
      ${bak ? `<p class="lh-historie"><span class="lh-historie-ikon" aria-hidden="true">🎤</span><span><b>${esc(navn)}:</b> ${esc(R.t("fortell historien bak {bak}!")).replace("{bak}", () => bak)}</span></p>` : ""}
      <section class="seksjon" aria-labelledby="lh-n-stemmer-tittel">
        <h2 id="lh-n-stemmer-tittel">${esc(R.t("Hvem trodde hva?"))}</h2>
        <ul class="lh-stemmer">${stemmer
          .map(
            (x) => `<li class="${x.i === r.logn ? "logn" : "sant"}">
              <span class="lh-nr" aria-hidden="true">${x.i + 1}</span>
              <span class="lh-stemmer-hvem"><span class="vh">${esc(R.t("Nummer {n}", { n: x.i + 1 }))}: </span><b>${esc(navneliste(x.hvem))}</b><small>${esc(x.i === r.logn ? R.t("Fant løgnen") : R.t("Ble lurt"))}</small></span>
              <span class="lh-stemmer-tall">${esc(R.flertall(x.hvem.length, "stemme", "stemmer"))}</span>
            </li>`,
          )
          .join("")}</ul>
        ${uten.length ? `<p class="hjelp">${esc(R.t("Stemte ikke: {navn}", { navn: navneliste(uten) }))}</p>` : ""}
      </section>
      <section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Poeng"))}</h2></div>${R.ui.poengliste(poeng)}</section>
      ${dokk}`;
  }

  const NETT = {
    min: NETT_MIN,
    maks: NETT_MAKS,
    // The host's themes and rounds from «Gjør klart» (the rounds only if the host chose them;
    // otherwise they follow the number of seats, as on one phone).
    oppsett: (S) => ({ runder: S.oppsett.runderValgt ? R.klamp(Math.round(Number(S.oppsett.runder)) || 2, 1, 5) : 0, temaer: S.oppsett.temaer.filter((id) => tema(id)) }),
    oppsettTekst: (o) => {
      const x = erObjekt(o) ? o : {};
      const valgt = Array.isArray(x.temaer) ? x.temaer.filter((id) => typeof id === "string" && tema(id)) : [];
      const grense = heltall(x.runder, 1, 5) ? nettGrense(x.runder) : 0;
      const runder = heltall(x.runder, 1, 5) ? R.flertall(x.runder, "runde", "runder") + (grense ? ` (${R.t("færre fra {n} spillere", { n: grense })})` : "") : R.t("Runder etter antall spillere");
      return [runder, temaSammendrag(valgt.length ? valgt : standardTemaer())].join(" · ");
    },
    start(S, okt) {
      const o = erObjekt(okt.oppsett) ? okt.oppsett : {};
      const antall = R.klamp(Number(okt.antall) || NETT_MIN, NETT_MIN, NETT_MAKS);
      const valgt = Array.isArray(o.temaer) ? o.temaer.filter((id) => typeof id === "string" && tema(id)) : [];
      const temaer = valgt.length ? TEMAER.map((t) => t.id).filter((id) => valgt.includes(id)) : standardTemaer();
      const sp = {
        nett: true,
        antall,
        runder: Math.min(heltall(o.runder, 1, 5) ? o.runder : standardRunder(antall), nettRunder(antall)),
        temaer,
        // The themes of the host's packs in the room's order (no repeats before the deck is through).
        stokk: R.stokk(
          ALLE.map((_, i) => i).filter((i) => temaer.includes(ALLE[i].t)),
          R.nett.tilfeldig(okt.fro, "tema"),
        ),
        pos: 0,
        tipsFro: (okt.fro >>> 0) % 100000,
        forste: ((Number(okt.kamp) || 1) - 1) % antall, // the first teller: one seat on per match
        k: 0, // the turn: seat (forste + k) % antall tells, runder × antall turns in all
        teller: 0,
        leder: 0, // the teller; when the teller has left, the next seat still in
        tema: 0,
        fase: "skriv", // skriv → stem → vist
        steg: 0,
        kort: null, // the claims as shown (typed), null when said out loud
        hoyt: false,
        logn: null, // the lie's place: in every phone's memory, on no screen before the result
        stem: [], // by seat: the number voted for (null: not yet)
        siste: null, // the result on the table
        poeng: Array(antall).fill(0),
        lurt: Array(antall).fill(0),
        treff: Array(antall).fill(0),
        fortalt: Array(antall).fill(0),
        ute: [], // seats that left
        ferdig: false,
        tak: false, // ended because the room's list was nearly full
      };
      nettTur(sp);
      S.spill = sp;
      glemSkyld();
      sendtVed = -1;
      linjeBrutt = false;
      Object.values(ventPa.id).forEach(clearTimeout);
      ventPa = { nokkel: "", klar: {}, id: {} };
      antallTrekk = 0;
      merket = { nokkel: "", v: -1 };
      utkast = { nokkel: "", t: ["", "", ""], hoyt: false, logn: -1 };
      tegnes = false;
      vistFase = "";
      vistTema = -1;
      nettFeire = false;
    },
    trekk(S, t, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !erObjekt(t) || !iSete(sp, sete) || ute(sp, sete)) return;
      const n = okt && Number.isInteger(okt.n) ? okt.n : null;
      const rng = okt && okt.rng;
      if (sp.fase === "skriv" && Number.isInteger(t.tema)) {
        if (t.tema !== sp.steg || sete !== sp.teller) return;
        // A theme asked for when the room's list is nearly full ends the match (else the list could
        // fill up with themes, and the room would turn down even the claims).
        if (n != null && n >= NETT_TAK) {
          sp.ferdig = true;
          sp.tak = true;
          return;
        }
        sp.tema = nettTema(sp);
        sp.steg += 1;
      } else if (sp.fase === "skriv" && Number.isInteger(t.fortell)) {
        if (t.fortell !== sp.steg || sete !== sp.teller || !heltall(t.logn, 0, 2)) return;
        if (t.hoyt === true && t.kort === undefined) {
          sp.hoyt = true;
          sp.kort = null;
        } else if (t.hoyt === undefined && Array.isArray(t.kort) && t.kort.length === 3 && t.kort.every((x) => typeof x === "string")) {
          const kort = t.kort.map((x) => R.nett.tekst(x, NETT_TEGN));
          if (kort.some((x) => !x) || new Set(kort).size < 3) return;
          sp.hoyt = false;
          sp.kort = kort;
        } else return;
        sp.logn = t.logn;
        sp.stem = Array(sp.antall).fill(null);
        sp.fase = "stem";
        sp.steg += 1;
      } else if (sp.fase === "skriv" && Number.isInteger(t.hopp)) {
        if (t.hopp !== sp.steg) return;
        nettVidere(sp, n);
      } else if (sp.fase === "stem" && Number.isInteger(t.stem)) {
        if (t.s !== sp.steg || sete === sp.teller || sp.stem[sete] != null || t.stem < 0 || t.stem > 2) return;
        sp.stem[sete] = t.stem;
        if (alleStemt(sp)) nettAvslor(sp, rng);
      } else if (sp.fase === "stem" && Number.isInteger(t.lukk)) {
        if (t.lukk !== sp.steg || !kanLukkeFra(sp, sete)) return;
        nettAvslor(sp, rng);
      } else if (sp.fase === "vist" && Number.isInteger(t.neste)) {
        if (t.neste !== sp.steg) return;
        nettVidere(sp, n);
      } else if (sp.fase === "vist" && Number.isInteger(t.slutt)) {
        if (t.slutt !== sp.steg || sete !== sp.leder) return;
        sp.ferdig = true;
      } else return;
      if (!okt.gjenspill) tegnes = true;
    },
    // The seat left: never waited for again and not ranked. A teller who had not sent: the turn goes
    // on. A voter: its own vote goes, and if the others have all voted the lie is shown. A result on
    // the table stands. The next seat leads if it led.
    borte(S, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !iSete(sp, sete) || ute(sp, sete)) return;
      sp.ute.push(sete);
      if (inne(sp).length < NETT_MIN) sp.ferdig = true; // (the room ends the match before this happens)
      else {
        if (sp.leder === sete) sp.leder = forsteInne(sp, sete);
        if (sp.fase === "skriv" && sete === sp.teller) nettVidere(sp, okt && okt.n);
        else if (sp.fase === "stem") {
          sp.stem[sete] = null;
          if (harStemt(sp).length && alleStemt(sp)) nettAvslor(sp, okt && okt.rng);
        }
      }
      if (!okt.gjenspill) tegnes = true;
    },
    skjerm(S) {
      const sp = S.spill;
      if (!sp || sp.ferdig) return "slutt";
      return sp.fase === "vist" ? "n-vist" : sp.fase === "stem" ? "n-stem" : "n-skriv";
    },
    // The teller while writing; voting: my turn while I have not, else the first voter still to;
    // the leader after a result.
    tur(S) {
      const sp = S.spill;
      // (The kit asks whose turn it is also when the line goes: that is where this phone notices
      // that whatever it had on its way is gone.)
      if (R.nett && !R.nett.tilkoblet()) linjeBrutt = true;
      if (!paNett(sp) || sp.ferdig) return null;
      if (sp.fase === "skriv") return sp.teller;
      if (sp.fase === "vist") return sp.leder;
      if (minOppgave(sp)) return meg();
      for (let k = 0; k < sp.antall; k++) {
        const i = (sp.leder + k) % sp.antall;
        if (!ute(sp, i) && i !== sp.teller && sp.stem[i] == null) return i;
      }
      return null;
    },
    ferdig: (S) => !!S.spill && !!S.spill.ferdig,
    // After every live move, a replay, a move the room dropped, and when the line is back with
    // nothing new: the move this phone owes (planlegg). Then the screen.
    etter(S) {
      const sp = S.spill;
      if (!paNett(sp)) return;
      if (!R.nett.tilkoblet()) linjeBrutt = true;
      if (planlegg(sp, false)) tegnes = true;
      if (tegnes) {
        tegnes = false;
        nettTegn(S);
      }
    },
  };

  // Enter in a claim field moves on to the next field (the last one closes the keyboard).
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if (e.key !== "Enter" || e.shiftKey || !el || !el.matches || !el.matches(".lh-felt textarea, .lh-felt input")) return;
    e.preventDefault();
    const felter = R.$$(".lh-felt textarea, .lh-felt input");
    const neste = felter[felter.indexOf(el) + 1];
    if (neste) neste.focus();
    else el.blur();
  });

  // The rules on one phone (the rules of a match on the net are in R.start's regler).
  const REGLER_EN = () => ({
    intro: R.t("Fortell tre ting om deg selv. To er sanne, én er løgn. Klarer de andre å avsløre deg?"),
    steg: [
      [R.t("Få et tema"), R.t("Den som forteller, får et tema – for eksempel «Et sted du har sovet». Tenk ut to sanne ting og en løgn.")],
      [R.t("Si det – eller skriv det"), R.t("Si påstandene høyt som nummer 1, 2 og 3. Eller skriv dem i hemmelighet, så blander appen dem.")],
      [R.t("3 · 2 · 1 – pek!"), R.t("Alle unntatt fortelleren viser 1, 2 eller 3 fingrer samtidig. Så trykker fortelleren inn fasiten på mobilen. Riktig svar gir 1 poeng. Fortelleren får 1 poeng for hver som ble lurt.")],
    ],
    tips: [
      R.t("Den beste løgnen er nesten sann. Den beste sannheten høres helt sprø ut."),
      R.t("Etter hver tur ber appen om historien bak en av de sanne påstandene – det er ofte det morsomste."),
      R.t("Liker du ikke temaet? Trykk «Nytt tema»."),
      R.t("Er dere mange? Fra ni spillere kan dere velge «Stor gjeng» og bare telle hvor mange som ble lurt."),
      R.t("Vil du lure noen som ikke er her? Trykk «Lag en utfordring» og send lenken."),
      R.t("Du trenger ikke fortelle noe du ikke vil. Hold det hyggelig."),
      ...(R.nett ? [R.t("På nett har alle sin egen mobil: fortelleren skriver påstandene på sin, og de andre stemmer i hemmelighet på sin.")] : []),
    ],
  });

  // ---------- The game ----------

  R.start({
    id: "lognhalsen",
    versjon: 1,
    liggende: true, // landscape phones: the kit may move every dock to the side column, also those with the game's own buttons in them
    pagar,
    nett: NETT,

    tilstand: () => ({
      antall: standardAntall(),
      oppsett: { modus: "hoyt", runder: 2, runderValgt: false, stor: false, lurte: false, temaer: standardTemaer() },
      jul: 0, // the year of the «Jul» season that has switched the pack on (see julRegel)
      rekord: 0, // the most people one player has fooled in one game on this phone
      // Challenges live apart from the party game: opening or making one never touches S.spill.
      utf: { utkast: { t: ["", "", ""], navn: "" }, lenke: "", mottatt: null },
      spill: null,
    }),

    lastet(S) {
      const o = (S.oppsett = Object.assign({ modus: "hoyt", runder: 2, stor: false, lurte: false, temaer: standardTemaer() }, erObjekt(S.oppsett) ? S.oppsett : {}));
      if (!["hoyt", "skriv"].includes(o.modus)) o.modus = "hoyt";
      o.runder = R.klamp(Math.round(Number(o.runder)) || 2, 1, 5);
      // Saved before the rounds followed the group size: 2 was the default, anything else was chosen.
      if (typeof o.runderValgt !== "boolean") o.runderValgt = o.runder !== 2;
      o.stor = o.stor === true;
      o.lurte = o.lurte === true;
      o.temaer = Array.from(new Set((Array.isArray(o.temaer) ? o.temaer : []).filter((id) => tema(id))));
      if (!o.temaer.length) o.temaer = standardTemaer();
      S.jul = heltall(S.jul, 1, 9999) ? S.jul : 0;
      julRegel(S);
      S.antall = R.klamp(Math.round(Number(S.antall)) || standardAntall(), 3, 20);
      S.rekord = heltall(S.rekord, 1, 999) ? S.rekord : 0;

      // Challenges: the draft is plain text; a link (made or received) is kept as the link's own
      // text and read through lesUtfordring every time, so there is one place that validates it.
      const u = erObjekt(S.utf) ? S.utf : {};
      const utkast = erObjekt(u.utkast) ? u.utkast : {};
      const tekster = Array.isArray(utkast.t) ? utkast.t : [];
      S.utf = {
        utkast: { t: [0, 1, 2].map((i) => R.kutt(typeof tekster[i] === "string" ? tekster[i] : "", MAKS)), navn: R.kutt(typeof utkast.navn === "string" ? utkast.navn : "", MAKS_NAVN) },
        lenke: typeof u.lenke === "string" && lesUtfordring(u.lenke) ? u.lenke : "",
        mottatt: erObjekt(u.mottatt) && typeof u.mottatt.v === "string" && lesUtfordring(u.mottatt.v) ? { v: u.mottatt.v, valgt: heltall(u.mottatt.valgt, 0, 2) ? u.mottatt.valgt : null } : null,
      };

      const sp = S.spill;
      if (sp) {
        const lister = erObjekt(sp) && ["poeng", "lurt", "treff", "fortalt"].every((n) => Array.isArray(sp[n]) && sp[n].length === sp.antall && sp[n].every((v) => heltall(v, 0, 9999)));
        const ok =
          lister && heltall(sp.antall, 3, 20) && ["hoyt", "skriv"].includes(sp.modus) && heltall(sp.runder, 1, 5) && heltall(sp.k, 0, sp.runder * sp.antall - 1) &&
          heltall(sp.start, 0, sp.antall - 1) && !!ALLE[sp.tema] && Array.isArray(sp.temaer) && typeof sp.fase === "string" && !!SKJERM_FOR[sp.fase];
        if (!ok) S.spill = null;
        else {
          sp.temaer = sp.temaer.filter((id) => tema(id));
          if (!sp.temaer.length) sp.temaer = standardTemaer();
          sp.ferdig = sp.ferdig === true;
          sp.feiret = sp.feiret === true;
          sp.stor = sp.stor === true && sp.antall >= STOR_FRA;
          if (!Number.isInteger(sp.tipsFro)) sp.tipsFro = 1;
          const alle = lyttere(sp);
          sp.riktige = Array.from(new Set(Array.isArray(sp.riktige) ? sp.riktige : [])).filter((i) => alle.includes(i));
          sp.lurtAntall = heltall(sp.lurtAntall, 0, alle.length) ? sp.lurtAntall : 0;
          const harLogn = heltall(sp.logn, 0, 2);
          const harKort = harLogn && Array.isArray(sp.kort) && sp.kort.length === 3 && sp.kort.every((t) => typeof t === "string" && !!t);
          if (harKort) sp.kort = sp.kort.map((t) => R.kutt(t, MAKS));
          else sp.kort = null;
          // A phase that does not belong to the mode starts the turn again.
          if (sp.modus === "hoyt" && ["gi", "skriv", "pek", "klar"].includes(sp.fase)) sp.fase = "tema";
          if (sp.modus === "skriv" && ["tema", "velg"].includes(sp.fase)) sp.fase = "gi";
          // A typed round without its cards (or the private typing screen) goes back to the hand-over.
          if (sp.modus === "skriv" && ["pek", "klar", "hvem"].includes(sp.fase) && !harKort) sp.fase = "gi";
          if (sp.modus === "hoyt" && sp.fase === "hvem" && !harLogn) sp.fase = "velg";
          const r = sp.siste;
          const sisteOk = erObjekt(r) && heltall(r.teller, 0, sp.antall - 1) && heltall(r.av, 1, sp.antall - 1) && heltall(r.lurt, 0, r.av) && Array.isArray(r.riktige) && r.riktige.every((i) => heltall(i, 0, sp.antall - 1));
          if (!sisteOk) sp.siste = null;
          // The story line needs a true claim: its number, and in "Skriv inn" the cards too.
          else if (!(heltall(r.sann, 0, 2) && harLogn && r.sann !== sp.logn && (sp.modus === "hoyt" || harKort))) r.sann = null;
          if (sp.fase === "resultat" && !sp.siste) sp.fase = sp.modus === "skriv" ? "gi" : "tema";
          sp.utkast = [0, 1, 2].map((i) => R.kutt(Array.isArray(sp.utkast) && typeof sp.utkast[i] === "string" ? sp.utkast[i] : "", MAKS));
          sp.rekord = sp.rekord === true;
          sp.gmlRekord = heltall(sp.gmlRekord, 0, 999) ? sp.gmlRekord : 0;
        }
      }
      // Keep the saved screen in step with the turn (the private typing screen itself is sent
      // back to the hand-over by its gjenoppta: "gi").
      if (["tur", "gi", "skriv", "pek", "avslor", "resultat"].includes(S.skjerm)) S.skjerm = pagar(S) ? SKJERM_FOR[S.spill.fase] || "hjem" : "hjem";
      if (S.skjerm === "slutt" && !S.spill) S.skjerm = "hjem";
      // Saved on «Kåringen» before a game was marked as finished there: it is finished.
      if (S.skjerm === "slutt" && S.spill && !S.spill.ferdig) S.spill.ferdig = S.spill.feiret = true;
      if (S.skjerm === "sendt" && !S.utf.lenke) S.skjerm = "hjem";
      if (S.skjerm === "svar" && !S.utf.mottatt) S.skjerm = "hjem";
    },

    // (a getter: in a match on the net the rules are the ones for a phone each)
    get regler() {
      if (R.paNett && R.paNett() === true) {
        return {
          intro: R.t("Fortell tre ting om deg selv. To er sanne, én er løgn. Klarer de andre å avsløre deg?"),
          steg: [
            [R.t("Skriv på din mobil"), R.t("Når det er din tur, får du et tema. Skriv to sanne ting og en løgn på mobilen din – eller si dem høyt og velg bare hvilket nummer løgnen har.")],
            [R.t("Stem i hemmelighet"), R.t("De andre trykker på påstanden de tror er løgnen. Ingen ser hva de andre stemmer før fasiten vises.")],
            [R.t("Se fasiten"), R.t("Når alle har stemt, viser mobilene løgnen og hvem som trodde hva. Riktig svar gir 1 poeng. Fortelleren får 1 poeng for hver som ble lurt.")],
          ],
          tips: [
            R.t("Den beste løgnen er nesten sann. Den beste sannheten høres helt sprø ut."),
            R.t("Hver påstand kan være opptil 60 tegn. Mobilen blander rekkefølgen før de sendes."),
            R.t("Venter dere på noen? Når minst to har stemt – én hvis dere er tre – kan fortelleren etter 20 sekunder vise fasiten uten dem som mangler. Etter halvannet minutt kan også de som har stemt, gå videre, og da holder det med én stemme."),
            R.t("Forlater noen kampen, spiller dere andre videre så lenge dere er minst tre. Blir dere færre, er kampen over for alle."),
            R.t("Temaene og antall runder velger den som lager rommet."),
            R.t("På nett går påstandene gjennom rommet til de andre mobilene. Rommet slettes senest et døgn etter siste aktivitet."),
          ],
        };
      }
      return REGLER_EN();
    },

    // On the net, said out loud: the teller holds a card to see the lie's number while the others vote.
    hemmelig: {
      innhold(S, id) {
        const sp = S.spill;
        if (id !== "n-logn" || !paNett(sp) || sp.ferdig || sp.fase !== "stem" || !sp.hoyt || meg() !== sp.teller || !heltall(sp.logn, 0, 2)) return { html: "" };
        const n = sp.logn + 1;
        return {
          html: `<span class="etikett">${esc(R.t("Løgnen din"))}</span><span class="lh-siffer">${n}</span><span class="lh-n-bak-tekst">${esc(R.t("Si løgnen som nummer {n}.", { n }))}</span>`,
          si: R.t("Løgnen din er nummer {n}.", { n }),
          klasse: "lh-n-bak",
        };
      },
    },


    // A challenge link: …/lognhalsen/#u=… (anything else after # is not ours and is left alone).
    vedHash(S, hash) {
      const ra = (location.hash || "").slice(1);
      if (!/^u=/.test(hash) && !/^u(=|%3d)/i.test(ra)) return null;
      const u = lesUtfordring(hash);
      if (!u) {
        ugyldigLenke = true;
        return "hjem";
      }
      // The same link again shows the answer that was given; a new one replaces the old.
      if (!S.utf.mottatt || S.utf.mottatt.v !== u.v) {
        S.utf.mottatt = { v: u.v, valgt: null };
        R.statistikk("utfordring", { steg: "apnet" });
      }
      return "svar";
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis: (S) =>
          R.ui.spillhjem({
            slagordHtml: `${esc(R.t("Si tre ting om deg selv."))}<br>${esc(R.t("To er sanne."))} <em>${esc(R.t("Én er løgn."))}</em>`,
            knapperHtml: R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst: pagar(S) ? R.t("Fortsett · runde {n} av {av}", { n: rundeNr(S.spill), av: S.spill.runder }) : "",
              ekstraHtml: (R.nett ? R.nett.knapp() : "") + R.ui.knapp2(R.t("Lag en utfordring"), "utfordre") + R.ui.lenke(R.t("Slik spiller du"), "regler"),
            }),
            merker: [...(S.rekord ? [[R.t("REKORD"), R.t("lurte {n}", { n: S.rekord })]] : []), ["3–20", R.t("spillere")], [String(ALLE.length), R.t("kort")], ["0", R.t("reklame")]],
          }),
        inn() {
          if (!ugyldigLenke) return;
          ugyldigLenke = false;
          R.toast(R.t("Lenken er ikke gyldig"));
        },
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const runder = runderFor(S);
          const turer = runder * S.antall;
          return `
          <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
          <section class="seksjon">
            <h2>${esc(R.t("Hvordan forteller dere?"))}</h2>
            ${R.ui.fliser(
              "modus",
              [
                { v: "hoyt", tittel: R.t("Si det høyt"), tekst: R.t("Raskest. Fortelleren sier påstandene høyt."), ikon: "🗣️" },
                { v: "skriv", tittel: R.t("Skriv inn"), tekst: R.t("I hemmelighet. Appen blander dem."), ikon: "✍️" },
              ],
              S.oppsett.modus,
            )}
          </section>
          ${R.ui.spillere({ min: 3, max: 20 })}
          ${S.antall >= STOR_FRA ? R.ui.bryter("stor", S.oppsett.stor, R.t("Stor gjeng"), R.t("Tell bare hvor mange som ble lurt – ingen navn å trykke på. Da er det bare fortelleren som får poeng.")) : ""}
          <section class="seksjon">
            <div class="seksjon-hode"><h2>${esc(R.t("Runder"))}</h2><span class="tall" id="lh-lengde">${R.flertall(turer, "tur", "turer")} · ${tidTekst(turer)}</span></div>
            ${R.ui.teller("runder", runder, 1, 5, { enhet: R.t("runde|runder", { n: runder }), minus: R.t("Færre runder"), pluss: R.t("Flere runder") })}
            <p class="hjelp">${esc(R.t("Alle forteller én gang per runde."))}</p>
          </section>
          <section class="seksjon">
            <div class="seksjon-hode"><h2>${esc(R.t("Temaer"))}</h2><span class="tall">${esc(R.t("{n} av {av}", { n: S.oppsett.temaer.length, av: TEMAER.length }))}</span></div>
            <button class="knapp-2 lh-temaknapp" data-h="vis-temaer"><span class="lh-temaknapp-tekst">${esc(temaSammendrag(S.oppsett.temaer))}</span><span class="lh-endre">${esc(R.t("Endre"))}</span></button>
          </section>
          ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start"))}`;
        },
      },

      // "Si det høyt": the teller sees the theme, thinks, says the three claims out loud.
      tur: {
        tittel,
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const t = tellerAv(sp);
          return `
            ${fremdrift(sp)}
            <div class="lh-teller">${R.avatar(t, "stor")}<div><p class="etikett">${esc(R.t("Nå forteller"))}</p><h1 id="skjerm-tittel">${esc(R.navn(t))}</h1></div></div>
            ${temaKort(sp)}
            ${R.ui.lenkerad(R.ui.lenke(`🎲 ${R.t("Nytt tema")}`, "nytt-tema"), R.ui.lenke(R.t("Avslutt"), "avslutt"))}
            <div class="lh-oppskrift" aria-hidden="true"><span>1</span><span>2</span><span>3</span></div>
            ${R.ui.dokk(
              `<p class="hjelp">${esc(R.t("Tenk ut to sanne ting og en løgn. Si dem høyt som nummer 1, 2 og 3."))}</p>`,
              R.ui.knapp(R.t("3 · 2 · 1 – Pek på løgnen!"), "pek", { variant: "stor", id: "lh-pek" }),
            )}`;
        },
        inn(S) {
          S.spill.skjerm = "tur";
        },
        ut() {
          tipsFra = 0;
        },
      },

      // "Skriv inn": hand the phone to the teller.
      gi: {
        tittel,
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const t = tellerAv(sp);
          const html = `${fremdrift(sp)}${R.ui.giTil({ i: t, h: "jeg-er", tekst: R.t("Gi mobilen til"), knapp: R.t("Jeg er {navn}", { navn: R.navn(t) }), advarsel: R.t("De andre ser bort mens du skriver") })}`;
          // «Avslutt» under the kit's own button: the dock is the last thing in the kit's markup.
          const slutt = html.lastIndexOf("</div>");
          return html.slice(0, slutt) + R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")) + html.slice(slutt);
        },
        inn(S) {
          S.spill.skjerm = "gi";
        },
      },

      skriv: {
        tittel: R.t("Hemmelig"),
        gjenoppta: "gi",
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const k = ALLE[sp.tema];
          const felt = (i, merke, klasse) => `
            <label class="lh-felt ${klasse}" for="lh-felt-${i}">
              <span class="lh-merke">${merke}</span>
              <textarea id="lh-felt-${i}" data-felt="utkast" data-i="${i}" rows="2" maxlength="${MAKS}" placeholder="${esc(k.start)}" autocomplete="off" autocapitalize="sentences" enterkeyhint="${i < 2 ? "next" : "done"}">${esc(sp.utkast[i])}</textarea>
            </label>`;
          return `
            <div class="lh-skriv-topp">
              <p class="etikett">🤫 ${esc(R.t("Bare {navn} ser dette", { navn: R.navn(tellerAv(sp)) }))}</p>
              <h1 id="skjerm-tittel">${esc(R.t("To sannheter og en løgn"))}</h1>
            </div>
            ${temaBoks(sp)}
            <div class="lh-felter">
              ${felt(0, `✅ ${esc(R.t("Sant"))}`, "sant")}
              ${felt(1, `✅ ${esc(R.t("Også sant"))}`, "sant")}
              ${felt(2, `🤥 ${esc(R.t("Løgnen"))}`, "logn")}
            </div>
            <p class="hjelp">${esc(R.t("Appen blander rekkefølgen, så ingen ser hvilken som er løgnen."))}</p>
            ${R.ui.dokk(R.ui.knapp(R.t("Ferdig – bland og vis"), "ferdig-skrevet", { id: "lh-ferdig", av: sp.utkast.some((t) => !String(t || "").trim()) }))}`;
        },
        inn(S) {
          S.spill.skjerm = "skriv";
        },
        ut() {
          tipsFra = 0;
        },
      },

      // "Skriv inn": the shuffled claims, for everyone.
      pek: {
        tittel,
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const t = tellerAv(sp);
          return `
            <div class="lh-teller liten">${R.avatar(t, "mid")}<div><p class="etikett">${esc(R.t("{navn} forteller", { navn: R.navn(t) }))}</p><p class="lh-tema-linje">${esc(ALLE[sp.tema].tekst)}</p></div></div>
            <h1 id="skjerm-tittel">${esc(R.t("Hvilken er løgnen?"))}</h1>
            ${pastanderHtml(sp, false)}
            ${R.ui.dokk(
              `<p class="hjelp">${esc(R.t("Les dem høyt. Så teller dere ned, og alle viser 1, 2 eller 3 fingrer."))}</p>`,
              R.ui.knapp(R.t("3 · 2 · 1 – Pek på løgnen!"), "pek", { variant: "stor", id: "lh-pek" }),
            )}`;
        },
        inn(S) {
          S.spill.skjerm = "pek";
        },
      },

      avslor: {
        tittel,
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const t = tellerAv(sp);
          if (sp.fase === "velg") {
            return `
              <p class="lh-fingre"><span aria-hidden="true">✋</span> ${esc(R.t("Alle andre: vis 1, 2 eller 3 fingrer – og hold dem oppe!"))}</p>
              <div class="lh-teller">${R.avatar(t, "stor")}<div><p class="etikett">${esc(R.t("Bare {navn} trykker", { navn: R.navn(t) }))}</p><h1 id="skjerm-tittel">${esc(R.t("Hvilken var løgnen?"))}</h1></div></div>
              <div class="lh-figur">${R.figur()}</div>
              ${R.ui.dokk(
                `<p class="hjelp">${esc(R.t("{navn} trykker inn fasiten. De andre svarer med fingrene.", { navn: R.navn(t) }))}</p>`,
                `<div class="lh-tall-rad">${[0, 1, 2]
                  .map((i) => `<button class="lh-tall" data-h="velg-logn" data-v="${i}" aria-label="${esc(R.t("Løgnen var nummer {n}", { n: i + 1 }))}"><span class="lh-siffer">${i + 1}</span></button>`)
                  .join("")}</div>`,
              )}`;
          }
          if (sp.fase === "klar") {
            return `
              <div class="lh-teller liten">${R.avatar(t, "mid")}<div><p class="etikett">${esc(R.t("{navn} forteller", { navn: R.navn(t) }))}</p><p class="lh-tema-linje">${esc(ALLE[sp.tema].tekst)}</p></div></div>
              <h1 id="skjerm-tittel">${esc(R.t("Fingrene opp!"))}</h1>
              ${pastanderHtml(sp, false)}
              ${R.ui.dokk(R.ui.knapp(R.t("Vis løgnen!"), "vis-logn", { variant: "stor" }))}`;
          }
          return `
            ${sp.modus === "skriv" ? pastanderHtml(sp, true) : tallHtml(sp)}
            <section class="seksjon lh-hvem" id="lh-hvem">${hvemHtml(S)}</section>
            ${R.ui.dokk(
              R.ui.knapp(ferdigTekst(S), "ferdig", { id: "lh-ferdig-tur" }),
              sp.modus === "hoyt" ? R.ui.lenkerad(R.ui.lenke(R.t("Feil nummer? Velg på nytt"), "angre-logn")) : "",
            )}`;
        },
        inn(S) {
          S.spill.skjerm = "avslor";
        },
      },

      resultat: {
        tittel,
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const r = sp.siste;
          const t = r.teller;
          const overskrift = r.lurt === 0 ? R.t("Avslørt!") : r.lurt === r.av ? R.t("Lurte alle sammen!") : R.t("Lurte {n} av {av}!", { n: r.lurt, av: r.av });
          const deler = [];
          if (r.lurt) deler.push(R.t("{navn} får {n} poeng", { navn: R.navn(t), n: r.lurt }));
          if (r.riktige.length > 3) deler.push(R.t("De {n} som gjettet riktig, får 1 poeng hver", { n: r.riktige.length }));
          else if (r.riktige.length) deler.push(r.riktige.length > 1 ? R.t("{navn} får 1 poeng hver", { navn: navneliste(r.riktige) }) : R.t("{navn} får 1 poeng", { navn: navneliste(r.riktige) }));
          const poengliste = rader(sp).map((rad) => ({ i: rad.i, poeng: rad.poeng, pluss: rad.i === t ? r.lurt : r.riktige.includes(rad.i) ? 1 : 0 }));
          const sist = sp.k + 1 >= totalt(sp);
          const neste = (sp.start + sp.k + 1) % sp.antall;
          // The story behind one of the two true claims: the laugh gets its minute.
          const bak = r.sann == null ? "" : sp.modus === "skriv" ? `<em>${esc(R.t("«{tekst}»", { tekst: sp.kort[r.sann] }))}</em>` : esc(R.t("nr. {n}", { n: r.sann + 1 }));
          return `
            <div class="lh-resultat${r.lurt === 0 ? " avslort" : ""}">
              ${neseHtml(t, r.av ? r.lurt / r.av : 0)}
              <p class="etikett">${esc(R.navn(t))}</p>
              <h1 id="skjerm-tittel">${esc(overskrift)}</h1>
              <p class="ingress">${esc(deler.length ? deler.join(". ") + "." : R.t("Ingen poeng denne gangen."))}</p>
            </div>
            ${bak ? `<p class="lh-historie"><span class="lh-historie-ikon" aria-hidden="true">🎤</span><span><b>${esc(R.navn(t))}:</b> ${esc(R.t("fortell historien bak {bak}!")).replace("{bak}", () => bak)}</span></p>` : ""}
            ${R.ui.poengliste(poengliste)}
            ${R.ui.dokk(
              sist ? R.ui.knapp(R.t("Til kåringen"), "slutt") : R.ui.knapp(R.t("Neste: {navn}", { navn: R.navn(neste) }), "neste"),
              R.ui.lenkerad(R.ui.lenke(R.t("Angre"), "angre"), sist ? "" : R.ui.lenke(R.t("Avslutt"), "avslutt")),
            )}`;
        },
        inn(S) {
          const sp = S.spill;
          sp.skjerm = "resultat";
          const r = sp.siste;
          if (r.lurt === 0) R.lyd.latter();
          else if (r.lurt === r.av) {
            R.lyd.fanfare();
            R.konfetti(["--aksent", "--rosa", "--lampe"]);
          } else R.lyd.riktig();
          if (r.lurt) setTimeout(() => R.lyd.tone(260, 0, 0.55, "triangle", 0.12, 780), 300);
        },
      },

      // ---------- On the net ----------

      // The teller writes (or picks the lie's number) on their own phone; the others see the theme.
      "n-skriv": {
        tittel,
        tilbake: "hjem",
        vis: (S) => nettVis(S, (S) => (meg() === S.spill.teller ? nettSkrivSelv(S) : nettSkrivVent(S))),
        inn: () => R.holdVaken(),
        ut() {
          tipsFra = 0;
        },
      },

      // The vote, on every phone: my own choice, or who the room is waiting for.
      "n-stem": {
        tittel,
        tilbake: "hjem",
        vis: (S) => nettVis(S, nettStem),
        inn: () => R.holdVaken(),
      },

      // The lie, who believed what, and the points.
      "n-vist": {
        tittel,
        tilbake: "hjem",
        vis: (S) => nettVis(S, nettVist),
        inn: () => R.holdVaken(),
      },

      slutt: {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const nett = paNett(sp);
          if (nett) vistFase = fasenokkel(sp);
          // (On the net a seat that left is not ranked.)
          const med = (liste) => (nett ? liste.map((v, i) => (ute(sp, i) ? null : v)) : liste);
          const raden = nett ? rader(sp).filter((x) => !ute(sp, x.i)) : rader(sp);
          const turer = sum(sp.fortalt);
          const vinner = topp(med(sp.poeng));
          const mester = topp(med(sp.lurt));
          const detektiv = topp(med(sp.treff));
          // The most honest face: fooled the fewest, and at most half of the listeners.
          const fortalte = med(sp.lurt.map((v, i) => (sp.fortalt[i] && v <= (sp.fortalt[i] * (sp.antall - 1)) / 2 ? v : null)));
          const aerlig = topp(fortalte, true);
          const priser = [];
          if (turer) {
            priser.push(
              mester
                ? prisHtml(
                    "🤥",
                    R.t("Mesterløgner"),
                    navneliste(mester.hvem),
                    sp.rekord
                      ? R.t("Lurte {personer} til sammen. Den forrige rekorden var {rekord}.", { personer: R.flertall(mester.verdi, "person", "personer"), rekord: sp.gmlRekord })
                      : R.t("Lurte {personer} til sammen. Se på den nesen!", { personer: R.flertall(mester.verdi, "person", "personer") }),
                    "var(--aksent)",
                    sp.rekord ? R.t("Ny rekord!") : "",
                  )
                : prisHtml("🤥", R.t("Mesterløgner"), R.t("Ingen!"), R.t("Ingen klarte å lure noen. For en ærlig gjeng!"), "var(--aksent)"),
            );
            // «Stor gjeng» counts only the fooled, so nobody can be the best detector there.
            if (!sp.stor) {
              priser.push(
                detektiv
                  ? prisHtml("🔍", R.t("Løgndetektor"), navneliste(detektiv.hvem), R.t("Avslørte {logner}. Ingenting slipper unna!", { logner: R.flertall(detektiv.verdi, "løgn", "løgner") }), "var(--himmel)")
                  : prisHtml("🔍", R.t("Løgndetektor"), R.t("Ingen!"), R.t("Ingen gjettet riktig. Dere er altfor godtroende!"), "var(--himmel)"),
              );
            }
            if (aerlig && mester && !aerlig.hvem.some((i) => mester.hvem.includes(i))) {
              priser.push(
                prisHtml("😇", R.t("Ærligste fjes"), navneliste(aerlig.hvem), aerlig.verdi ? R.t("Lurte bare {n}. Et ærlig fjes er gull verdt.", { n: aerlig.verdi }) : R.t("Lurte ingen. Et ærlig fjes er gull verdt."), "var(--mynte)"),
              );
            }
          }
          const banner = vinner
            ? R.ui.banner({ tittel: R.t("{navn} vinner!|{navn} vinner!", { navn: navneliste(vinner.hvem), n: vinner.hvem.length }), tekst: R.t("{poeng} etter {turer}", { poeng: R.flertall(vinner.verdi, "poeng", "poeng"), turer: R.flertall(turer, "tur", "turer") }), klasse: "aksent" })
            : turer
              ? R.ui.banner({ tittel: R.t("Ingen ble lurt!"), tekst: R.t("Alle løgnene ble avslørt, så ingen fikk poeng."), klasse: "aksent", stemning: "" })
              : R.ui.banner({ tittel: R.t("Ingen poeng ennå"), tekst: R.t("Ingen rakk å fortelle noe. Spill en runde, så blir det kåring!"), klasse: "aksent", stemning: "" });
          // (On the net: «Ny kamp» and «Forlat» from the kit, no other games to go to, and no
          // sharing – the result carries the others' nicknames.)
          return `
            ${banner}
            ${vinner ? R.ui.pall(raden) : ""}
            ${vinner ? R.ui.poengliste(raden) : ""}
            ${priser.length ? `<ul class="lh-priser">${priser.join("")}</ul>` : ""}
            ${nett && sp.tak ? `<p class="hjelp">${esc(R.t("Kampen ble for lang for rommet, så den sluttet før alle rundene var spilt."))}</p>` : ""}
            ${turer && !nett ? R.ui.knapp2(R.t("Del resultatet"), "del") : ""}
            ${nett ? "" : R.ui.flereSpill({ antall: sp.antall })}
            ${nett ? R.nett.sluttDokk() : R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "endre"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
        },
        inn(S) {
          if (paNett(S.spill)) {
            R.slippVaken();
            if (!nettFeire) return; // back on the screen, or after a reload: the party was held already
            nettFeire = false;
            if (topp(S.spill.poeng.map((v, i) => (ute(S.spill, i) ? null : v)))) {
              R.lyd.fanfare();
              R.konfetti();
            } else R.lyd.pling();
            return;
          }
          S.spill.skjerm = "slutt";
          if (!feire) return; // back on the screen, or after a reload: the party was held already
          feire = false;
          if (topp(S.spill.poeng)) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
        },
      },

      // ---------- «Lag en utfordring» ----------

      // The maker's private form. Never resumed directly: it shows which claim is the lie.
      utfordre: {
        tittel: R.t("Utfordring"),
        gjenoppta: "hjem",
        tilbake: "hjem",
        vis(S) {
          const u = S.utf.utkast;
          const felt = (i, merke, klasse, eksempel) => `
            <label class="lh-felt ${klasse}" for="lh-u-${i}">
              <span class="lh-merke">${merke}</span>
              <textarea id="lh-u-${i}" data-felt="uutkast" data-i="${i}" rows="2" maxlength="${MAKS}" placeholder="${esc(eksempel)}" autocomplete="off" autocapitalize="sentences" enterkeyhint="next">${esc(u.t[i])}</textarea>
            </label>`;
          return `
            <div class="lh-skriv-topp">
              <p class="etikett">🤫 ${esc(R.t("Bare du ser dette"))}</p>
              <h1 id="skjerm-tittel">${esc(R.t("Lag en utfordring"))}</h1>
            </div>
            <p class="ingress">${esc(R.t("Skriv to sanne ting og en løgn om deg selv. Send lenken til en venn, som skal finne løgnen."))}</p>
            <div class="lh-felter">
              ${felt(0, `✅ ${esc(R.t("Sant"))}`, "sant", R.t("Jeg har …"))}
              ${felt(1, `✅ ${esc(R.t("Også sant"))}`, "sant", R.t("Jeg kan …"))}
              ${felt(2, `🤥 ${esc(R.t("Løgnen"))}`, "logn", R.t("Jeg har aldri …"))}
              <label class="lh-felt navn" for="lh-u-navn">
                <span class="lh-merke">${esc(R.t("Fornavnet ditt"))} <small>(${esc(R.t("valgfritt"))})</small></span>
                <input id="lh-u-navn" data-felt="unavn" value="${esc(u.navn)}" maxlength="${MAKS_NAVN}" placeholder="${esc(R.t("Fra en venn"))}" autocomplete="given-name" autocapitalize="words" enterkeyhint="done">
              </label>
            </div>
            <p class="hjelp">${esc(R.t("Påstandene blandes før de vises. Alt ligger i selve lenken – ingenting lagres hos rusj.no."))}</p>
            ${R.ui.dokk(R.ui.knapp(R.t("Del utfordringen"), "utf-del", { id: "lh-u-del", av: !!utkastKlart(S).feil }))}`;
        },
      },

      // The link is made: share it again, copy it, change the claims or start over.
      sendt: {
        tittel: R.t("Utfordring"),
        tilbake: "hjem",
        vis: (S) => `
          ${R.ui.banner({ tittel: R.t("Klar til å sendes!"), tekst: R.t("Send lenken til en venn – eller til hele gruppechatten."), klasse: "aksent", stemning: "" })}
          <div class="papirboks lh-melding">
            <p class="etikett">${esc(R.t("Meldingen"))}</p>
            <p class="lh-melding-tekst">${esc(U_TEKST)}</p>
            <p class="lh-lenke" id="lh-lenke">${esc(lenkeTil(S.utf.lenke))}</p>
          </div>
          <p class="hjelp">${esc(R.t("Den som åpner lenken, ser påstandene i tilfeldig rekkefølge og trykker på løgnen. Be om å få høre hvordan det gikk!"))}</p>
          ${R.ui.dokk(R.ui.knapp(R.t("Del utfordringen"), "utf-del-igjen"), R.ui.knapp2(R.t("Kopier lenken"), "utf-kopier"), R.ui.lenkerad(R.ui.lenke(R.t("Endre"), "utf-endre"), R.ui.lenke(R.t("Lag en ny"), "utf-ny")))}`,
      },

      // A challenge that came in a link. Everything in it was typed by somebody else: it is
      // shown as plain text between «Fra en venn» and «… skrev dette – ikke rusj.no».
      svar: {
        tittel: R.t("Utfordring"),
        tilbake: "hjem",
        vis(S) {
          const m = S.utf.mottatt;
          const u = m && lesUtfordring(m.v);
          if (!u) return `<h1 id="skjerm-tittel">${esc(R.t("Lenken er ikke gyldig"))}</h1>${R.ui.dokk(R.ui.knapp(R.t("Til Løgnhalsen"), "hjem"))}`;
          const svart = m.valgt != null;
          const riktig = svart && m.valgt === u.logn;
          const fjes = R.hash(u.navn || u.kort[0]) % 20;
          const hvem = u.navn ? `<b>${esc(u.navn)}</b>` : esc(R.t("En venn"));
          const skrevet = `<p class="hjelp lh-skrevet">${esc(R.t("{hvem} skrev dette – ikke rusj.no.")).replace("{hvem}", () => u.navn ? esc(R.t("«{tekst}»", { tekst: u.navn })) : esc(R.t("Avsenderen")))}</p>`;
          if (!svart) {
            return `
              <div class="lh-resultat lh-fra">
                ${neseHtml(fjes, 0)}
                <p class="etikett">${esc(R.t("Fra en venn"))}</p>
                <h1 id="skjerm-tittel">${esc(R.t("Hvilken er løgnen?"))}</h1>
                <p class="ingress">${esc(R.t("{hvem} har sendt deg to sannheter og en løgn. Trykk på den du tror er løgn.")).replace("{hvem}", () => hvem)}</p>
              </div>
              <ol class="lh-pastander lh-valg">${u.kort
                .map(
                  (tekst, i) =>
                    `<li><button class="lh-pastand" data-h="svar-velg" data-v="${i}"><span class="lh-nr" aria-hidden="true">${i + 1}</span><span class="lh-ptekst"><span class="vh">${esc(R.t("Nummer {n}", { n: i + 1 }))}: </span>${esc(tekst)}</span></button></li>`,
                )
                .join("")}</ol>
              ${skrevet}`;
          }
          return `
            <div class="lh-resultat lh-fra svart${riktig ? " avslort" : ""}">
              ${neseHtml(fjes, riktig ? 0 : 1)}
              <p class="etikett">${esc(R.t("Fra en venn"))}</p>
              <h1 id="skjerm-tittel">${esc(riktig ? R.t("Avslørt!") : R.t("Lurt!"))}</h1>
              <p class="ingress">${
                riktig
                  ? u.navn
                    ? esc(R.t("Du fant løgnen til {navn}.")).replace("{navn}", () => `<b>${esc(u.navn)}</b>`)
                    : esc(R.t("Du fant løgnen."))
                  : esc(R.t("{hvem} lurte deg. Løgnen var nr. {n}.", { n: u.logn + 1 })).replace("{hvem}", () => hvem)
              }</p>
            </div>
            ${pastanderHtml(u, true, m.valgt)}
            ${skrevet}
            ${R.ui.dokk(R.ui.knapp(R.t("Send en tilbake"), "utfordre"), R.ui.knapp2(R.t("Spill med flere"), "hjem"), R.ui.lenkerad(R.ui.lenke(R.t("Del svaret"), "svar-del")))}`;
        },
        inn(S) {
          if (!nyssSvart) return;
          nyssSvart = false;
          const m = S.utf.mottatt;
          const u = m && lesUtfordring(m.v);
          if (!u) return;
          R.vibrer([80, 40, 140]);
          if (m.valgt === u.logn) R.lyd.riktig();
          else {
            R.lyd.latter();
            setTimeout(() => R.lyd.tone(260, 0, 0.55, "triangle", 0.12, 780), 300);
          }
        },
      },
    },

    felt: {
      // On the net: the teller's draft, in this phone's memory only (sent with «Bland og send»).
      "n-utkast"(S, el) {
        const sp = S.spill;
        if (!paNett(sp) || sp.fase !== "skriv" || meg() !== sp.teller) return;
        const i = R.klamp(Number(el.dataset.i) || 0, 0, 2);
        const u = mittUtkast(sp);
        u.t[i] = Array.from(String(el.value)).slice(0, NETT_TEGN).join("");
        if (u.t[i] !== el.value) el.value = u.t[i]; // (pasted past the limit: the field shows what goes)
        const tegn = R.$(`#lh-n-tegn-${i}`);
        if (tegn) tegn.textContent = `${Array.from(u.t[i]).length}/${NETT_TEGN}`;
        const knapp = R.$("#lh-n-send");
        if (knapp) knapp.disabled = !utkastKlar(u);
      },
      utkast(S, el) {
        const sp = S.spill;
        if (!sp) return;
        sp.utkast[R.klamp(Number(el.dataset.i) || 0, 0, 2)] = R.kutt(el.value, MAKS);
        const knapp = R.$("#lh-ferdig");
        if (knapp) knapp.disabled = sp.utkast.some((t) => !String(t || "").trim());
        R.lagre();
      },
      uutkast(S, el) {
        S.utf.utkast.t[R.klamp(Number(el.dataset.i) || 0, 0, 2)] = R.kutt(el.value, MAKS);
        const knapp = R.$("#lh-u-del");
        if (knapp) knapp.disabled = !!utkastKlart(S).feil;
        R.lagre();
      },
      unavn(S, el) {
        S.utf.utkast.navn = R.kutt(el.value, MAKS_NAVN);
        R.lagre();
      },
    },

    handlinger: (H = {
      // ----- On the net -----
      // The teller takes another theme (for every phone). Not while the claims are on their way.
      "n-tema"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "skriv" || meg() !== sp.teller || skyldig(sp) || R.nett.venter()) return;
        R.nett.send({ tema: sp.steg });
      },
      // Typed or said out loud: this phone only (the draft is kept).
      "n-modus"(el, e, S) {
        const sp = S.spill;
        if (!minOppgave(sp) || sp.fase !== "skriv" || skyldig(sp)) return;
        const u = mittUtkast(sp);
        u.hoyt = !u.hoyt;
        R.vis();
      },
      // Said out loud: the number the lie will have (this phone only, until «Klar»).
      "n-logn"(el, e, S) {
        const sp = S.spill;
        const i = Number(el.dataset.v);
        if (!minOppgave(sp) || sp.fase !== "skriv" || skyldig(sp) || !heltall(i, 0, 2)) return;
        const u = mittUtkast(sp);
        u.logn = u.logn === i ? -1 : i;
        R.vis();
      },
      // «Bland og send» / «Klar»: the phone shuffles the typed claims (the lie was typed third) and
      // from now on owes the room that move, until it is in the list (planlegg).
      "n-fortell"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        if (!oppgave || sp.fase !== "skriv" || skyldig(sp) || R.nett.venter()) return; // (a new theme on its way comes first)
        const u = mittUtkast(sp);
        let t;
        if (u.hoyt) {
          if (!heltall(u.logn, 0, 2)) return;
          t = { fortell: sp.steg, logn: u.logn, hoyt: true };
        } else {
          const tekster = nettTekster(u);
          if (tekster.some((x) => !x)) return R.toast(R.t("Skriv alle tre påstandene først"));
          if (new Set(tekster.map((x) => R.normaliser(x) || x)).size < 3) return R.toast(R.t("To av påstandene er like"));
          const rekke = R.stokk([0, 1, 2], R.rng(R.nyttFro()));
          t = { fortell: sp.steg, logn: rekke.indexOf(2), kort: rekke.map((i) => tekster[i]) };
        }
        glemSkyld();
        skylder = { nokkel: oppgave, t };
        sendtVed = -1;
        sendNa();
        R.lyd.sveip();
        R.vis();
      },
      // Tap a claim (or a number): marked on this phone only. Nothing is sent before «Løgnen er nr. …».
      "n-merk"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        const i = Number(el.dataset.v);
        if (!oppgave || sp.fase !== "stem" || skyldig(sp) || !heltall(i, 0, 2)) return;
        merket = { nokkel: oppgave, v: merket.nokkel === oppgave && merket.v === i ? -1 : i };
        R.vis();
      },
      // My vote: owed to the room until it is in the list (planlegg). There is nothing to tap meanwhile.
      "n-stem"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        if (!oppgave || sp.fase !== "stem" || skyldig(sp) || merket.nokkel !== oppgave || !heltall(merket.v, 0, 2)) return;
        glemSkyld();
        skylder = { nokkel: oppgave, t: { stem: merket.v, s: sp.steg } };
        sendtVed = -1;
        sendNa();
        R.lyd.pek();
        R.vibrer(30);
        R.vis();
      },
      "n-lukk"(el, e, S) {
        const sp = S.spill;
        if (paNett(sp) && !sp.ferdig && kanLukkeNa(sp) && !R.nett.venter()) R.nett.send({ lukk: sp.steg });
      },
      // «Stå over» from the teller – or «Hopp over …» from the others, once it has appeared.
      async "n-hopp"(el, e, S) {
        const sp = S.spill;
        const jeg = meg();
        if (!paNett(sp) || sp.ferdig || sp.fase !== "skriv" || jeg < 0 || ute(sp, jeg) || skyldig(sp)) return;
        if (jeg !== sp.teller && !lenge(sp)) return;
        const steg = sp.steg;
        if (jeg === sp.teller) {
          const fortsatt = R.vakt();
          const ja = await R.bekreft(R.t("Stå over?"), R.t("Turen går videre til neste, og du får ikke fortelle denne gangen."), R.t("Stå over"), R.t("Fortell"));
          if (!ja || !fortsatt() || S.spill !== sp || sp.steg !== steg || sp.ferdig) return;
        }
        if (!R.nett.venter()) R.nett.send({ hopp: steg });
      },
      // «Neste: …» from the leader – or «Gå videre uten …» from the others, once it has appeared.
      "n-neste"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "vist" || !inne(sp).includes(meg()) || R.nett.venter()) return;
        if (meg() === sp.leder || lenge(sp)) R.nett.send({ neste: sp.steg });
      },
      // The leader ends the match before the last turn: straight to «Kåringen» on every phone.
      async "n-slutt"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "vist" || meg() !== sp.leder) return;
        const steg = sp.steg;
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere går rett til kåringen. Den med flest poeng vinner."), R.t("Til kåringen"), R.t("Spill videre"));
        if (!ja || !fortsatt() || S.spill !== sp || sp.ferdig || sp.steg !== steg || R.nett.venter()) return;
        R.nett.send({ slutt: steg });
      },

      // A running game is never thrown away without asking.
      async nytt(el, e, S) {
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        S.spill = null;
        R.gaTil("oppsett");
      },
      endre: () => R.gaTil("oppsett"),
      hjem: () => R.gaTil("hjem"),
      fortsett(el, e, S) {
        R.gaTil(pagar(S) ? SKJERM_FOR[S.spill.fase] || "hjem" : "hjem");
      },
      modus(el, e, S) {
        S.oppsett.modus = el.dataset.v === "skriv" ? "skriv" : "hoyt";
        R.vis();
      },
      runder(el, e, S) {
        S.oppsett.runder = R.klamp(runderFor(S) + (Number(el.dataset.v) || 0), 1, 5);
        S.oppsett.runderValgt = true;
        R.vis();
      },
      stor(el, e, S) {
        S.oppsett.stor = !S.oppsett.stor;
        R.vis();
      },
      "vis-temaer": (el, e, S) => R.ark(temaArk(S)),
      temavalg(el, e, S) {
        const v = el.dataset.v;
        if (v === "*") S.oppsett.temaer = TEMAER.map((t) => t.id);
        else if (S.oppsett.temaer.includes(v)) {
          if (S.oppsett.temaer.length === 1) return R.toast(R.t("Velg minst ett tema"));
          S.oppsett.temaer = S.oppsett.temaer.filter((x) => x !== v);
        } else if (tema(v)) S.oppsett.temaer = [...S.oppsett.temaer, v];
        // Update the open sheet in place (keeping focus on the chip), then the screen behind it.
        const ark = R.$("#ark-innhold");
        if (ark && R.arkApent()) {
          ark.innerHTML = temaArk(S);
          const igjen = R.$(`#ark-innhold [data-h="temavalg"][data-v="${CSS.escape(v)}"]`);
          if (igjen) igjen.focus({ preventScroll: true });
        }
        R.vis();
      },
      start(el, e, S) {
        const n = R.klamp(S.antall, 3, 20);
        S.spill = {
          antall: n,
          modus: S.oppsett.modus,
          runder: runderFor(S),
          stor: S.oppsett.stor && n >= STOR_FRA,
          temaer: S.oppsett.temaer.slice(),
          start: R.heltall(0, n - 1),
          k: 0,
          fase: "tema",
          skjerm: null,
          tema: 0,
          tipsFro: R.nyttFro(),
          utkast: ["", "", ""],
          kort: null,
          logn: null,
          riktige: [],
          lurtAntall: 0,
          siste: null,
          poeng: Array(n).fill(0),
          lurt: Array(n).fill(0),
          treff: Array(n).fill(0),
          fortalt: Array(n).fill(0),
          ferdig: false,
          feiret: false,
          rekord: false,
          gmlRekord: 0,
        };
        R.statistikk("start", { modus: S.spill.modus, spillere: n, runder: S.spill.runder, stor: S.spill.stor });
        nyTur(S);
      },
      "nytt-tema"(el, e, S) {
        trekkTema(S.spill);
        R.lyd.snu();
        R.vis();
      },
      "jeg-er"(el, e, S) {
        S.spill.fase = "skriv";
        R.gaTil("skriv");
      },
      "ferdig-skrevet"(el, e, S) {
        const sp = S.spill;
        const tekster = sp.utkast.map((t) => String(t || "").trim().replace(/\s+/g, " "));
        if (tekster.some((t) => !t)) return R.toast(R.t("Skriv alle tre påstandene først"));
        if (new Set(tekster.map((t) => R.normaliser(t) || t)).size < 3) return R.toast(R.t("To av påstandene er like"));
        const rekkefolge = R.stokk([0, 1, 2], R.rng(R.nyttFro()));
        sp.kort = rekkefolge.map((i) => tekster[i]);
        sp.logn = rekkefolge.indexOf(2);
        sp.utkast = ["", "", ""];
        sp.fase = "pek";
        R.lyd.sveip();
        R.gaTil("pek");
      },
      async pek(el, e, S) {
        if (opptatt) return;
        opptatt = true;
        el.disabled = true;
        const ferdig = await R.nedtelling(["3", "2", "1", R.t("PEK!")], 750);
        opptatt = false;
        if (!ferdig || !S.spill) return;
        R.lyd.pek();
        R.vibrer([60, 40, 120]);
        S.spill.fase = S.spill.modus === "skriv" ? "klar" : "velg";
        R.gaTil("avslor");
      },
      "velg-logn"(el, e, S) {
        const sp = S.spill;
        if (sp.fase !== "velg") return;
        sp.logn = R.klamp(Number(el.dataset.v), 0, 2);
        sp.fase = "hvem";
        sp.riktige = tomtValg(S);
        sp.lurtAntall = 0;
        R.vis();
        R.lyd.bom();
        R.vibrer([80, 40, 140]);
        R.si(R.t("Løgnen var nummer {n}.", { n: sp.logn + 1 }));
        window.scrollTo(0, 0);
      },
      async "vis-logn"(el, e, S) {
        const sp = S.spill;
        if (sp.fase !== "klar" || opptatt) return;
        opptatt = true;
        el.disabled = true;
        R.lyd.trommevirvel(1.3);
        const fortsatt = R.vakt();
        await R.vent(R.rolig() ? 300 : 1300);
        opptatt = false;
        if (!fortsatt()) return;
        sp.fase = "hvem";
        sp.riktige = tomtValg(S);
        sp.lurtAntall = 0;
        R.vis();
        R.vibrer([80, 40, 140]);
        R.si(R.t("Løgnen var nummer {n}: {tekst}", { n: sp.logn + 1, tekst: sp.kort[sp.logn] }));
        window.scrollTo(0, 0);
      },
      "angre-logn"(el, e, S) {
        const sp = S.spill;
        sp.logn = null;
        sp.riktige = [];
        sp.lurtAntall = 0;
        sp.fase = "velg";
        R.vis();
      },
      // A name: tap again to take it back (it means «guessed right», or «was fooled» with the switch on).
      riktig(el, e, S) {
        const sp = S.spill;
        const i = Number(el.dataset.v);
        if (!sp || sp.fase !== "hvem" || sp.stor || !lyttere(sp).includes(i)) return;
        sp.riktige = sp.riktige.includes(i) ? sp.riktige.filter((x) => x !== i) : [...sp.riktige, i];
        tegnHvem(S, el);
      },
      // «Alle» / «Ingen»: every name (or the whole count) in one tap.
      hurtig(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "hvem") return;
        const alle = el.dataset.v === "alle";
        if (sp.stor) sp.lurtAntall = alle ? lyttere(sp).length : 0;
        else sp.riktige = alle !== erOmvendt(S) ? lyttere(sp) : [];
        tegnHvem(S, el);
      },
      // «Trykk heller på dem som ble lurt». With nothing tapped yet the list starts empty the new
      // way; otherwise the answer stays the same and is shown the other way round.
      lurte(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "hvem" || sp.stor) return;
        const forrige = erOmvendt(S);
        const trykket = lyttere(sp).filter((i) => sp.riktige.includes(i) !== forrige).length;
        S.oppsett.lurte = !S.oppsett.lurte;
        if (!trykket) sp.riktige = tomtValg(S);
        tegnHvem(S, el);
      },
      // «Stor gjeng»: how many were fooled.
      "lurt-antall"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "hvem" || !sp.stor) return;
        sp.lurtAntall = R.klamp(sp.lurtAntall + (Number(el.dataset.v) || 0), 0, lyttere(sp).length);
        tegnHvem(S, el);
      },
      ferdig(el, e, S) {
        const sp = S.spill;
        if (sp.fase !== "hvem") return;
        const t = tellerAv(sp);
        const kandidater = lyttere(sp);
        const riktige = sp.stor ? [] : sp.riktige.filter((i) => kandidater.includes(i)).sort((a, b) => a - b);
        riktige.forEach((i) => {
          sp.poeng[i] += 1;
          sp.treff[i] += 1;
        });
        const lurt = sp.stor ? R.klamp(sp.lurtAntall, 0, kandidater.length) : kandidater.length - riktige.length;
        sp.poeng[t] += lurt;
        sp.lurt[t] += lurt;
        sp.fortalt[t] += 1;
        // One of the two true claims, for «fortell historien bak …» (kept, so a reload shows the same).
        const sanne = [0, 1, 2].filter((i) => i !== sp.logn);
        sp.siste = { teller: t, lurt, riktige, av: kandidater.length, sann: sanne[R.heltall(0, sanne.length - 1)] };
        sp.fase = "resultat";
        R.gaTil("resultat");
      },
      // Take back the points of the last turn and go back to «who guessed right?».
      angre(el, e, S) {
        const sp = S.spill;
        const r = sp.siste;
        if (!r || sp.fase !== "resultat") return;
        r.riktige.forEach((i) => {
          sp.poeng[i] -= 1;
          sp.treff[i] -= 1;
        });
        sp.poeng[r.teller] -= r.lurt;
        sp.lurt[r.teller] -= r.lurt;
        sp.fortalt[r.teller] -= 1;
        sp.riktige = r.riktige.slice();
        sp.lurtAntall = r.lurt;
        sp.siste = null;
        sp.fase = "hvem";
        R.toast(R.t("Angret – poengene er tatt bort"));
        R.gaTil("avslor");
      },
      neste(el, e, S) {
        const sp = S.spill;
        if (sp.fase !== "resultat") return;
        if (sp.k + 1 >= totalt(sp)) return H.slutt(el, e, S);
        sp.k += 1;
        sp.siste = null;
        nyTur(S);
      },
      // The last turn is played: on to «Kåringen».
      slutt(el, e, S) {
        if (!S.spill) return;
        fullfor(S);
        R.gaTil("slutt");
      },
      // Ending early also ends in «Kåringen», with the score so far — and the game is finished.
      async avslutt(el, e, S) {
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere får se kåringen med stillingen så langt."), R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || !S.spill) return;
        fullfor(S);
        R.gaTil("slutt");
      },
      igjen(el, e, S) {
        S.spill = null;
        H.start(el, e, S);
      },
      del(el, e, S) {
        if (S.spill) R.del(R.t("Løgnhalsen"), delTekst(S.spill), DEL_URL);
      },

      // ---------- «Lag en utfordring» ----------

      // From the home screen (and «Send en tilbake»). A draft that is not sent yet is kept; one
      // that was sent is not shown again — it says which claim is the lie.
      utfordre(el, e, S) {
        if (S.utf.lenke) {
          S.utf.utkast.t = ["", "", ""];
          S.utf.lenke = "";
        }
        R.gaTil("utfordre");
      },
      "utf-del"(el, e, S) {
        const klart = utkastKlart(S);
        if (klart.feil) return R.toast(klart.feil);
        const rekkefolge = R.stokk([0, 1, 2], R.rng(R.nyttFro()));
        const lenke = lagUtfordring({ navn: kuttBytes(rensNavn(S.utf.utkast.navn), 64), kort: rekkefolge.map((i) => klart.kort[i]), logn: rekkefolge.indexOf(2) });
        if (!lesUtfordring(lenke)) return R.toast(R.t("Det gikk ikke å lage lenken. Prøv med kortere tekst."));
        S.utf.lenke = lenke;
        R.statistikk("utfordring", { steg: "laget" });
        R.gaTil("sendt");
        delUtfordring(S); // in the same tap, or the phone will not open its share sheet
      },
      "utf-del-igjen": (el, e, S) => delUtfordring(S),
      "utf-kopier": (el, e, S) => R.kopier(lenkeTil(S.utf.lenke)),
      "utf-endre": () => R.gaTil("utfordre"),
      "utf-ny"(el, e, S) {
        S.utf.utkast.t = ["", "", ""];
        S.utf.lenke = "";
        R.gaTil("utfordre");
      },
      "svar-velg"(el, e, S) {
        const m = S.utf.mottatt;
        if (!m || m.valgt != null || !lesUtfordring(m.v)) return;
        m.valgt = R.klamp(Number(el.dataset.v) || 0, 0, 2);
        nyssSvart = true;
        R.statistikk("utfordring", { steg: "svart" });
        R.gaTil("svar");
      },
      // Only how it went — never anything from the challenge itself.
      "svar-del"(el, e, S) {
        const m = S.utf.mottatt;
        const u = m && lesUtfordring(m.v);
        if (!u || m.valgt == null) return;
        R.del(R.t("Løgnhalsen"), m.valgt === u.logn ? R.t("Jeg avslørte løgnen din! 🕵️") : R.t("Du lurte meg! 🤥"), DEL_URL);
      },
    }),
  });
})();
