/* Pekefingeren — "Who is most likely to …?"
   Read the statement, count down, everyone points at once. With scoring: tap who got the most
   fingers (two or more names when the vote is split), the winner gets a spotlight and something to
   answer for, and after 10 or 20 cards the game crowns the group's "most likely" by itself — with
   a diploma for everyone who won a card. Reference game for the rusj kit (see rusj/KIT.md).
   On the net (R.nett): everyone points in secret on their own phone, and the phones count the
   fingers – see «On the net» below. The game on one phone is untouched by it. */
(function () {
  "use strict";

  const R = window.Rusj;
  const D = window.RUSJ_DATA.utsagn;
  const esc = R.esc;

  // All statements in one list so the deck can remember what has been shown. The order follows
  // the data file (new packs are added last there), so the remembered card numbers stay valid.
  const ALLE = [];
  D.pakker.forEach((p) => p.utsagn.forEach((t) => ALLE.push({ p: p.id, t })));
  const pakke = (id) => D.pakker.find((p) => p.id === id);
  // The adult packs («Fest», «Russ»: "voksen" in the data) sit behind the same 18+ question as the
  // drinking games (R.felles.over18), as in Dommeren.
  const voksen = (id) => !!(pakke(id) && pakke(id).voksen);
  // The Christmas pack is listed first while it is the season (1 Nov – 6 Jan), otherwise last.
  const julesesong = (d = new Date()) => d.getMonth() >= 10 || (d.getMonth() === 0 && d.getDate() <= 6);
  const PAKKER = (() => {
    const jul = D.pakker.filter((p) => p.id === "jul");
    const andre = D.pakker.filter((p) => p.id !== "jul");
    return julesesong() ? [...jul, ...andre] : [...andre, ...jul];
  })();
  const STANDARD = ["familie", "venner"];
  const LENGDER = [10, 20, 0]; // cards in a session; 0 = «Fritt» (until someone taps «Avslutt»)
  const stokk = R.kortstokk("utsagn", ALLE.length);
  // A game is running until the crowning (then «Spill igjen» / «Endre oppsett» start a new one).
  const pagar = (S) => !!(S.spill && !S.spill.ferdig);
  const alle = (sp) => Array.from({ length: sp.antall }, (_, i) => i);
  const navneliste = (liste) => R.ramsOpp(liste.map((i) => R.navn(i))); // «A, B og C»
  // The card on the table is the last one of the session.
  const sisteKort = (sp) => sp.lengde > 0 && sp.nr >= sp.lengde;
  const lagretAntall = () => R.felles.navn.filter((n) => String(n || "").trim()).length;
  let H; // the actions, so one action can reuse another

  // One line under the stamp: something for the table to talk about before the next card.
  const LINJER = [
    R.t("Forsvar deg – ti sekunder!"),
    R.t("Når skjedde det sist?"),
    R.t("Du leser neste kort."),
    R.t("Hva sier du til tiltalen?"),
    R.t("Hvem pekte du på selv?"),
    R.t("Ta det som et kompliment!"),
    R.t("Én setning til ditt forsvar!"),
    R.t("Fortell om forrige gang!"),
  ];
  const LINJER_DELT = [
    R.t("Ti sekunder hver til å forsvare dere!"),
    R.t("Avgjør det med stein, saks, papir!"),
    R.t("Dere leser neste kort – i kor."),
    R.t("Pek på hverandre og forklar!"),
  ];

  // A new card. `bytte`: the card on the table is swapped (skipped), so its number stays.
  function nyttKort(S, bytte) {
    const sp = S.spill;
    const valgt = new Set(sp.pakker);
    let i = stokk.neste((n) => valgt.has(ALLE[n].p));
    if (i < 0) i = stokk.neste();
    sp.kort = i;
    if (!bytte) sp.nr += 1;
    sp.fase = "les";
    sp.valgt = [];
    sp.delt = false;
  }

  // Screen readers don't announce a card that is redrawn in place, so say it.
  const siKort = (S) => R.si(`${R.t("Kort {nr}.", { nr: S.spill.nr })} ${D.prefiks.replace(" …", "")} ${ALLE[S.spill.kort].t}?`);

  // (On the net a seat that left the match is not ranked.)
  function poengRader(S) {
    return alle(S.spill)
      .filter((i) => !ute(S.spill, i))
      .map((i) => ({ i, poeng: S.spill.poeng[i] || 0 }));
  }

  // Remember the vote that was just given, so it can be undone until the next action.
  function huskAngre(S, vinnere) {
    S.spill.angre = { vinnere: vinnere.slice(), kort: S.spill.kort, nr: S.spill.nr };
  }

  // «+1 til Kari» / «+1 til begge» / «+1 til alle tre»
  function plussTekst(vinnere) {
    if (vinnere.length === 1) return R.t("+1 til {navn}", { navn: R.navn(vinnere[0]) });
    if (vinnere.length === 2) return R.t("+1 til begge");
    return R.t("+1 til alle {n}", { n: vinnere.length });
  }

  // The latest statements a player won (at most three), for the banner and the diploma.
  const vunnetAv = (sp, i, n = 3) => (sp.vunnet[i] || []).filter((k) => ALLE[k]).slice(-n);
  // Everyone with at least one card, best first.
  const diplomer = (S) =>
    poengRader(S)
      .filter((r) => r.poeng > 0 && vunnetAv(S.spill, r.i).length)
      .sort((a, b) => b.poeng - a.poeng || a.i - b.i);

  // The game is over: straight to the crowning (or, without points, a calm end screen).
  function tilSlutt(S, tidlig) {
    const sp = S.spill;
    sp.angre = null;
    sp.ferdig = true;
    R.statistikk("ferdig", { kort: sp.spilt, spillere: sp.poeng ? sp.antall : 0, poeng: !!sp.poeng, lengde: sp.lengde, tidlig: !!tidlig });
    if (sp.poeng) R.kveld.registrer(poengRader(S));
    R.slippVaken();
    R.gaTil("slutt");
  }

  // One or more players got the card: points, then the spotlight.
  function giPoeng(S, vinnere) {
    const sp = S.spill;
    huskAngre(S, vinnere);
    vinnere.forEach((i) => {
      sp.poeng[i] = (sp.poeng[i] || 0) + 1;
      (sp.vunnet[i] = sp.vunnet[i] || []).push(sp.kort);
    });
    sp.spilt += 1;
    sp.siste = { vinnere: vinnere.slice(), kort: sp.kort };
    sp.fase = "kaaret";
    sp.valgt = [];
    sp.delt = false;
    R.gaTil("kort");
    R.lyd.trommevirvel(0.45);
    R.vibrer([30, 40, 30, 40, 120]);
    const hvem = navneliste(vinnere);
    R.si(`${vinnere.length > 1 ? R.t("{navn} deler kortet: til å {utsagn}.", { navn: hvem, utsagn: ALLE[sp.kort].t }) : R.t("{navn} er mest sannsynlig: til å {utsagn}.", { navn: hvem, utsagn: ALLE[sp.kort].t })} ${plussTekst(vinnere)}.`);
  }

  function kortet(S, kompakt) {
    const sp = S.spill;
    const k = ALLE[sp.kort];
    const p = pakke(k.p);
    return R.ui.storkort({
      etikett: `${p.ikon} ${p.navn}`,
      nr: sp.lengde ? R.t("{n} av {alle}", { n: sp.nr, alle: sp.lengde }) : `#${sp.nr}`,
      tekstHtml: `<span class="prefiks">${esc(D.prefiks)}</span>${esc(k.t)}?`,
      klasse: kompakt ? "aksent" : "",
      sveip: kompakt ? null : "neste",
      fot: !kompakt && sisteKort(sp) ? (sp.poeng ? R.t("Siste kort – så er det kåring.") : R.t("Siste kort!")) : null,
      kompakt,
    });
  }

  // The spotlight after a vote: who got the card, the stamp and one line to talk about.
  function kaaret(S) {
    const sp = S.spill;
    const v = sp.siste.vinnere;
    const k = ALLE[sp.siste.kort];
    const siste = sisteKort(sp);
    const angre = sp.angre ? R.ui.lenke(R.t("↶ Angre"), "angre", { id: "angre" }) : "";
    const dokk = R.ui.dokk(R.ui.knapp(siste ? R.t("Til kåringen") : R.t("Neste kort"), "videre"), R.ui.lenkerad(angre, siste ? "" : R.ui.lenke(R.t("Avslutt"), "slutt")));
    if (!v.length) {
      // «Ingen poeng» on the last card: one calm stop before the crowning, so it can still be undone.
      return `
        <div class="banner peke-kaaret">
          <p class="etikett">${esc(R.t("Kort {nr} av {alle}", { nr: sp.nr, alle: sp.lengde }))}</p>
          <h1 id="skjerm-tittel">${esc(R.t("Ingen poeng"))}</h1>
          <p class="peke-kaaret-til">${esc(R.t("Det var siste kort. Nå er det kåring!"))}</p>
        </div>
        ${dokk}`;
    }
    const delt = v.length > 1;
    const linjer = delt ? LINJER_DELT : LINJER;
    return `
      <div class="banner aksent peke-kaaret${delt ? " delt" : ""}">
        <div class="peke-kaaret-figurer">${v.map((i) => R.avatar(i, delt ? "stor" : "gigant")).join("")}</div>
        <h1 id="skjerm-tittel">${v.length > 3 ? esc(R.t("{n} spillere", { n: v.length })) : esc(navneliste(v))}</h1>
        <div class="stempel-sted"><span class="stempel aksent">${esc(delt ? R.t("Delt!") : R.t("Mest sannsynlig!"))}</span></div>
        <p class="peke-kaaret-til">${esc(R.t("… til å {utsagn}", { utsagn: k.t }))}</p>
        <p class="peke-kaaret-linje"><b>${esc(plussTekst(v))}</b><span>${esc(linjer[(sp.fro + sp.nr) % linjer.length])}</span></p>
      </div>
      ${dokk}`;
  }

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // Every player on their own phone, 3–20. The statement is on every phone and everyone points in
  // secret, at any seat still in (oneself too). When all have pointed, every phone shows who got
  // how many fingers and from whom (round a table the fingers are in plain sight as well). Most
  // fingers gives a point; a tie gives one each. The moves – numbers only, never text:
  //   { pek: sete, s }   my finger for the card at step s;
  //   { lukk: s }        count the fingers without the seats that have not pointed – from a seat
  //                      that has, when two have (with two seats in: one), and from the card's
  //                      leader unless the leader is among the missing;
  //   { bytt: s }        the leader takes another card, before anyone has pointed;
  //   { neste: s }       on from the result: the next card, or «Kåringen» after the last one. The
  //                      leader has the button; the others get a link after a while (VENT_MS on
  //                      their own clock), so a leader who is away stops nobody – and nobody can
  //                      hurry the result away from the others;
  //   { slutt: s }       the leader goes to «Kåringen» from a result before the last card.
  // sp.steg goes up with every card, swap and result, and every move names the step it was made
  // for: a late, doubled or stale move – or one from the wrong seat or in the wrong phase – is
  // ignored the same way on every phone. The cards come from the room's seed (the host's packs and
  // length); the leader goes round, one seat per card (and per match). A seat that left is never
  // waited for and is not ranked. A finger that was pointed at it stays where it is (taking it back
  // would show who pointed there): the result shows that seat with its fingers, marked as gone,
  // and the card goes to the most fingers among the seats still in. Only a finger that is not in
  // the room's list yet – and so seen by nobody – is pointed again. Nothing in the rules reads a
  // clock, a random number or a setting of the phone (the clock only decides when this phone sends
  // and when a link appears).
  // Friends level: a finger is a move from its seat in the room's list, so every phone holds the
  // fingers in memory. The screens show who has pointed – never at whom – until the result, but a
  // modified phone could read the list.
  const MIN = 3;
  const MAKS = 20;
  // The room's list holds 2000 moves: well before that, the next «Neste kort» goes to «Kåringen».
  const NETT_TAK = 1700;
  // The lines under the stamp that fit when nobody reads the card aloud and the fingers are shown.
  const NETT_LINJER = LINJER.filter((l, i) => i !== 2 && i !== 4);
  const NETT_LINJER_DELT = LINJER_DELT.filter((l, i) => i !== 2);
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const ute = (sp, i) => paNett(sp) && sp.ute.includes(i);
  const inne = (sp) => alle(sp).filter((i) => !ute(sp, i));
  const meg = () => (R.nett ? R.nett.meg() : -1);
  // The first seat still in from seat s on (s itself when it is in).
  function forsteInne(sp, s) {
    for (let k = 0; k < sp.antall; k++) {
      const i = (s + k) % sp.antall;
      if (!ute(sp, i)) return i;
    }
    return s;
  }
  const harPekt = (sp) => inne(sp).filter((i) => sp.pek[i] != null);
  const allePekt = (sp) => inne(sp).every((i) => sp.pek[i] != null);
  // The fingers may be counted without the missing ones when two have pointed (two seats in: one).
  const kanLukke = (pekt, antallInne) => pekt >= Math.min(2, antallInne - 1);
  // … and this seat may do it: it has pointed itself, and it leads the card – or the leader is
  // one of those the others are waiting for.
  const kanLukkeFra = (sp, sete) => sp.fase === "pek" && sp.pek[sete] != null && kanLukke(harPekt(sp).length, inne(sp).length) && (sete === sp.leder || sp.pek[sp.leder] == null);
  const kanBytte = (sp) => sp.fase === "pek" && meg() === sp.leder && !sp.pek.some((x) => x != null);

  // The finger this phone OWES the room: { nokkel, t }, from the tap on «Pek» until it is in the
  // room's list. Until then the screen says «sender», and there is nothing to tap. It goes again
  // only when the room has really turned it down – another move took the place it was sent for (a
  // move has been played since: sendtVed) – or the line has been down since (linjeBrutt). With many
  // pointing at once, the phones that lost the race do not all go again at once: each waits for its
  // turn among the seats still missing, from the card's leader on (KO_MS apart; the first goes at
  // once), so a copy mostly lands at the first try and no phone comes near the room's limit of 20
  // messages per 10 s. A copy the room dropped with nothing in its place («fort») goes again after a
  // quiet while (STILLE_MS), and never more than TAK copies go in 10 s. The clock only decides WHEN
  // this phone sends – never anything in the game.
  const KO_MS = 200;
  const STILLE_MS = 4000;
  const TAK = 8;
  // «Gå videre uten …» on a result appears for the others after this long on their own screen.
  const VENT_MS = 20000;
  let skylder = null;
  let sendtVed = -1; // the moves played on this phone when the finger was last sent
  let linjeBrutt = false; // the line has been down since then
  let koId = null; // a copy waiting for its turn
  let stilleId = null; // the look after a copy went: was it dropped with nothing in its place?
  let sendt10 = 0; // copies sent in the last 10 s
  let forlot = { nokkel: "", v: -1 }; // my owed finger was at a seat that left: I point again
  let vent = { nokkel: "", klar: false, id: null }; // the wait before «Gå videre uten …»
  let antallTrekk = 0; // moves played on this phone in this match
  let merket = { nokkel: "", v: -1 }; // the seat I have tapped, not sent yet (this phone only)
  let tegnes = false; // a live move changed the state: etter() draws
  let vistFase = ""; // the step this phone's screen shows (a new one is drawn as a new screen)
  let feire = false; // «Kåringen» was just reached (not a reload)

  function nettNyttKort(sp, bytte) {
    sp.kort = sp.stokk[sp.pos % sp.stokk.length];
    sp.pos += 1;
    if (!bytte) {
      sp.nr += 1;
      sp.leder = forsteInne(sp, (sp.forste + sp.nr - 1) % sp.antall);
    }
    sp.fase = "pek";
    sp.pek = Array(sp.antall).fill(null);
    sp.steg += 1;
  }
  // The fingers are counted: most fingers gets the card (a tie: everyone in it), among the seats
  // still in. Fingers at a seat that left are counted for it (the result shows them), but it never
  // gets the card – when all the fingers are at seats that left, nobody does.
  function nettAvslor(sp) {
    const med = inne(sp);
    const fingre = Array(sp.antall).fill(0);
    for (const i of med) if (sp.pek[i] != null) fingre[sp.pek[i]] += 1;
    const flest = Math.max(0, ...med.map((i) => fingre[i]));
    const vinnere = flest > 0 ? med.filter((i) => fingre[i] === flest) : [];
    for (const i of vinnere) {
      sp.poeng[i] = (sp.poeng[i] || 0) + 1;
      (sp.vunnet[i] = sp.vunnet[i] || []).push(sp.kort);
    }
    sp.spilt += 1;
    sp.siste = { vinnere, kort: sp.kort, fingre, pek: sp.pek.slice(), med };
    sp.fase = "vist";
    sp.steg += 1;
  }

  // What this phone is to do now ("" = nothing): my finger for this step.
  function minOppgave(sp) {
    const i = meg();
    if (!paNett(sp) || sp.ferdig || i < 0 || ute(sp, i) || sp.fase !== "pek" || sp.pek[i] != null) return "";
    return `pek:${sp.steg}`;
  }
  // The owed finger still counts when it lands: the step is mine to point in, and the seat it
  // points at is still in (one that left since the tap can never get it).
  const skyldig = (sp) => !!skylder && skylder.nokkel === minOppgave(sp) && !ute(sp, skylder.t.pek);
  // My owed finger was at a seat that has left: I point again (the screen says why).
  const minBorte = (sp) => {
    const oppgave = minOppgave(sp);
    if (!oppgave) return -1;
    if (forlot.nokkel === oppgave) return forlot.v;
    return skylder && skylder.nokkel === oppgave && ute(sp, skylder.t.pek) ? skylder.t.pek : -1;
  };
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
  // My turn among the seats still missing, from the card's leader on: 0 goes at once.
  function ko(sp) {
    const rekke = [];
    for (let k = 0; k < sp.antall; k++) {
      const i = (sp.leder + k) % sp.antall;
      if (!ute(sp, i) && sp.pek[i] == null) rekke.push(i);
    }
    return Math.max(0, rekke.indexOf(meg()));
  }
  // The owed finger: drop it when it can no longer count (the step is over, or its seat has left –
  // then I point again), and send it again when the room turned it down (now, or when it is this
  // phone's turn) or the line has been down. `taust`: nothing came back for a while, so the room
  // dropped it. true: it went now.
  function planlegg(sp, taust) {
    if (!skylder) return false;
    if (!skyldig(sp)) {
      const borte = minBorte(sp);
      if (borte >= 0) {
        forlot = { nokkel: skylder.nokkel, v: borte };
        merket = { nokkel: "", v: -1 };
        tegnes = true;
      }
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
    const ms = sendt10 >= TAK ? 1000 : linjeBrutt ? 0 : ko(sp) * KO_MS;
    if (ms > 0) {
      koId = setTimeout(igjen, ms);
      return false;
    }
    return sendNa();
  }
  // The owed finger's turn has come (a local timer): it goes, unless something changed meanwhile.
  function igjen() {
    koId = null;
    const S = R.S;
    const sp = S && S.spill;
    if (!paNett(sp) || !skylder) return;
    if (!skyldig(sp)) planlegg(sp, false);
    else if (!R.nett.tilkoblet()) linjeBrutt = true;
    else if (R.nett.venter()) return; // an answer is coming: etter() looks again then
    else if (sendt10 >= TAK) koId = setTimeout(igjen, 1000);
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
  // Has this phone shown the step for VENT_MS? Then the others may go on without the leader from a
  // result, and close a round without those still pointing (a copy held back in its turn has landed
  // by then). The key is the step – on a result also the leader, so a new leader gets the whole wait.
  // The first call for a key starts the clock; when it runs out the screen is drawn again (a local
  // clock: it decides when a button or a link appears, never anything in the game).
  const ventNokkel = (sp) => (sp.fase === "vist" ? `${fasenokkel(sp)}:${sp.leder}` : fasenokkel(sp));
  // The screen is drawn again once the wait is over (the way on appeared): a marker for the CSS, so
  // the stamp and the figures do not land a second time.
  const rolig = (sp) => (vent.klar && vent.nokkel === ventNokkel(sp) ? '<i class="nett-rolig" hidden></i>' : "");
  function lenge(sp) {
    const nokkel = ventNokkel(sp);
    if (vent.nokkel === nokkel) return vent.klar;
    clearTimeout(vent.id);
    vent = { nokkel, klar: false, id: null };
    vent.id = setTimeout(() => {
      if (vent.nokkel !== nokkel) return;
      vent.klar = true;
      const S = R.S;
      // (A phone still choosing has nothing new to show: it is not drawn again.)
      if (S && paNett(S.spill) && ventNokkel(S.spill) === nokkel && S.skjerm === NETT.skjerm(S) && !(minOppgave(S.spill) && !skyldig(S.spill))) R.vis();
    }, VENT_MS);
    return false;
  }
  const tellerTekst = (sp) => R.t("{n} av {m} har pekt", { n: harPekt(sp).length, m: inne(sp).length });
  const fasenokkel = (sp) => (sp.ferdig ? "slutt" : `${sp.fase}:${sp.steg}`);
  // What the choosing screen shows besides the count: while none of it changes, a live move only
  // writes the count, and the list under the thumb stays as it is.
  const valgNokkel = (sp) => `${minOppgave(sp)}|${inne(sp).join(",")}|${kanBytte(sp) ? 1 : 0}|${minBorte(sp)}`;
  const siResultat = (sp) => {
    const v = sp.siste.vinnere;
    const hvem = navneliste(v);
    if (!v.length) return R.si(`${R.t("Ingen poeng")}. ${R.t("Alle fingrene pekte på noen som forlot kampen.")}`);
    R.si(`${v.length > 1 ? R.t("{navn} deler kortet: til å {utsagn}.", { navn: hvem, utsagn: ALLE[sp.siste.kort].t }) : R.t("{navn} er mest sannsynlig: til å {utsagn}.", { navn: hvem, utsagn: ALLE[sp.siste.kort].t })} ${plussTekst(v)}.`);
  };
  // After a live move: a new step is a new screen (with its sound); else the same one again – or,
  // while this phone is choosing, only the count.
  function nettTegn(S) {
    const sp = S.spill;
    if (R.S !== S || !S.skjerm || S.skjerm === "nett" || !paNett(sp)) return;
    const mal = NETT.skjerm(S);
    if (S.skjerm !== mal || fasenokkel(sp) !== vistFase) {
      if (sp.ferdig) feire = true;
      else if (sp.fase === "vist") {
        R.lyd.trommevirvel(0.45);
        R.vibrer([30, 40, 30, 40, 120]);
      } else R.lyd.snu();
      R.gaTil(mal);
      if (sp.ferdig) return;
      if (sp.fase === "vist") siResultat(sp);
      else siKort(S);
      return;
    }
    const valg = R.$("#skjerm [data-nett-valg]");
    const teller = R.$("#skjerm [data-nett-teller]");
    if (valg && teller && valg.dataset.nettValg === valgNokkel(sp)) {
      teller.textContent = tellerTekst(sp);
      return;
    }
    R.vis();
  }

  // Who has pointed: one row per seat still in – never at whom.
  const klarListe = (sp) =>
    `<ul class="nett-seter peke-klare">${inne(sp)
      .map((i) => {
        const har = sp.pek[i] != null;
        return `<li class="${har ? "med" : "av"}">${R.avatar(i)}<b>${esc(R.navn(i))}</b><span>${esc(har ? R.t("har pekt") : R.t("peker …"))}</span></li>`;
      })
      .join("")}</ul>`;

  // The card, and my finger: choosing, on its way, or in – then who the room is waiting for.
  function nettPek(S) {
    const sp = S.spill;
    const jeg = meg();
    const oppgave = minOppgave(sp);
    const klar = lenge(sp); // (the wait before the round can be closed starts with the step)
    const avslutt = R.ui.lenke(R.t("Avslutt"), "avslutt");
    const hode = `<h1 class="vh">${esc(R.t("Kort {nr}: hvem peker du på?", { nr: sp.nr }))}</h1>${kortet(S, true)}`;
    if (oppgave && !skyldig(sp)) {
      const med = inne(sp);
      const v = merket.nokkel === oppgave && med.includes(merket.v) ? merket.v : -1;
      const bort = minBorte(sp);
      return `
        ${hode}
        <section class="seksjon" data-hemmelig data-nett-valg="${esc(valgNokkel(sp))}">
          <div class="seksjon-hode"><h2 id="skjerm-tittel">${esc(R.t("Hvem peker du på?"))}</h2><span class="tall" data-nett-teller>${esc(tellerTekst(sp))}</span></div>
          <p class="peke-hjelp">${esc(bort >= 0 ? R.t("{navn} forlot kampen. Pek på en annen.", { navn: R.navn(bort) }) : R.t("Ingen ser hvem du peker på før alle har pekt."))}</p>
          ${R.ui.velgere("n-merk", med, v)}
        </section>
        ${R.ui.dokk(
          R.ui.knapp(v >= 0 ? R.t("Pek på {navn}", { navn: R.navn(v) }) : R.t("Velg en spiller"), "n-pek", { id: "peke-send", av: v < 0, ikon: "👉" }),
          R.ui.lenkerad(kanBytte(sp) ? R.ui.lenke(R.t("Bytt kort"), "n-bytt") : "", avslutt),
        )}`;
    }
    // (My own finger, on my own phone.)
    const mitt = oppgave ? skylder.t.pek : sp.pek[jeg];
    const mangler = inne(sp).filter((i) => sp.pek[i] == null);
    const status = !oppgave ? `✓ ${esc(R.t("Du har pekt."))}` : esc(R.nett.tilkoblet() ? R.t("Sender valget ditt …") : R.t("Valget ditt sendes så snart mobilen er på nett igjen."));
    return `${rolig(sp)}
      ${hode}
      ${
        mitt != null
          ? `<div class="papirboks peke-mitt${oppgave ? " sender" : ""}" data-hemmelig${oppgave ? "" : " data-nett-sendt"}>
              <p class="peke-mitt-status" role="status">${status}</p>
              <p class="peke-mitt-hvem">${R.avatar(mitt)}<b>${esc(R.navn(mitt))}</b></p>
            </div>`
          : ""
      }
      <section class="seksjon">
        <div class="seksjon-hode"><h2 id="skjerm-tittel">${esc(R.t("Venter på de andre …"))}</h2><span class="tall">${esc(tellerTekst(sp))}</span></div>
        ${klarListe(sp)}
      </section>
      ${R.ui.dokk(
        !oppgave && jeg >= 0 && klar && kanLukkeFra(sp, jeg) ? R.ui.knapp2(mangler.length === 1 ? R.t("Gå videre uten {navn}", { navn: R.navn(mangler[0]) }) : R.t("Gå videre uten de som mangler"), "n-lukk") : "",
        R.ui.lenkerad(avslutt),
      )}`;
  }

  // The result on every phone: who got the card, the fingers and from whom, the points. A seat
  // that left keeps the fingers pointed at it, marked as gone – it never gets the card.
  function nettVist(S) {
    const sp = S.spill;
    const s = sp.siste;
    const v = s.vinnere;
    const delt = v.length > 1;
    const linjer = delt ? NETT_LINJER_DELT : NETT_LINJER;
    const siste = sisteKort(sp);
    const jeg = meg();
    const gikk = (i) => !s.med.includes(i);
    const fikk = alle(sp)
      .filter((i) => s.fingre[i] > 0)
      .sort((a, b) => gikk(a) - gikk(b) || s.fingre[b] - s.fingre[a] || a - b);
    const uten = s.med.filter((i) => s.pek[i] == null);
    const avslutt = R.ui.lenke(R.t("Avslutt"), "avslutt");
    const dokk = R.nett.erMeg(sp.leder)
      ? R.ui.dokk(R.ui.knapp(siste ? R.t("Til kåringen") : R.t("Neste kort"), "n-neste"), R.ui.lenkerad(siste ? "" : R.ui.lenke(R.t("Til kåringen"), "n-slutt"), avslutt))
      : R.ui.dokk(
          `<p class="nett-vent">${esc(R.t("{navn} går videre når dere er klare.", { navn: R.navn(sp.leder) }))}</p>`,
          R.ui.lenkerad(jeg >= 0 && !ute(sp, jeg) && lenge(sp) ? R.ui.lenke(R.t("Gå videre uten {navn}", { navn: R.navn(sp.leder) }), "n-neste") : "", avslutt),
        );
    const banner = v.length
      ? `<div class="banner aksent peke-kaaret nett${delt ? " delt" : ""}">
          <div class="peke-kaaret-figurer">${v.map((i) => R.avatar(i, delt ? "stor" : "gigant")).join("")}</div>
          <h1 id="skjerm-tittel">${v.length > 3 ? esc(R.t("{n} spillere", { n: v.length })) : esc(navneliste(v))}</h1>
          <div class="stempel-sted"><span class="stempel aksent">${esc(delt ? R.t("Delt!") : R.t("Mest sannsynlig!"))}</span></div>
          <p class="peke-kaaret-til">${esc(R.t("… til å {utsagn}", { utsagn: ALLE[s.kort].t }))}</p>
          <p class="peke-kaaret-linje"><b>${esc(plussTekst(v))}</b><span>${esc(linjer[(sp.fro + sp.nr) % linjer.length])}</span></p>
        </div>`
      : `<div class="banner peke-kaaret nett">
          <h1 id="skjerm-tittel">${esc(R.t("Ingen poeng"))}</h1>
          <p class="peke-kaaret-til">${esc(R.t("… til å {utsagn}", { utsagn: ALLE[s.kort].t }))}</p>
          <p class="peke-kaaret-linje"><span>${esc(R.t("Alle fingrene pekte på noen som forlot kampen."))}</span></p>
        </div>`;
    return `${rolig(sp)}
      ${banner}
      <section class="seksjon" aria-labelledby="peke-fingre-tittel">
        <h2 id="peke-fingre-tittel">${esc(R.t("Hvem pekte på hvem?"))}</h2>
        <ul class="peke-fingre">${fikk
          .map(
            (i) => `<li${v.includes(i) ? ' class="flest"' : gikk(i) ? ' class="gikk"' : ""}>
              ${R.avatar(i)}
              <span class="peke-fingre-hvem"><b>${esc(R.navn(i))}</b><small>${esc(R.t("Fra {navn}", { navn: navneliste(s.med.filter((x) => s.pek[x] === i)) }))}</small>${gikk(i) ? `<small class="peke-fingre-gikk">${esc(R.t("Forlot kampen – teller ikke"))}</small>` : ""}</span>
              <span class="peke-fingre-tall">${esc(R.flertall(s.fingre[i], "finger", "fingrer"))}</span>
            </li>`,
          )
          .join("")}</ul>
        ${uten.length ? `<p class="hjelp">${esc(R.t("Pekte ikke: {navn}", { navn: navneliste(uten) }))}</p>` : ""}
      </section>
      <section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Poeng"))}</h2></div>${R.ui.poengliste(poengRader(S).map((r) => ({ ...r, pluss: v.includes(r.i) ? 1 : 0 })))}</section>
      ${dokk}`;
  }

  const NETT = {
    min: MIN,
    maks: MAKS,
    // The newest wave of cards this page has, and the rooms Worker turns away pages without it
    // (nett/src/oppsett.js, KORT_BOLGE). 1: the page from 10 Dec 2026, which said 1 but still had the
    // old cards. 2: wave 5, flat cards replaced in place (December 2026).
    bolge: 2,
    // The host's packs and length from «Gjør klart». An adult pack only from a phone that has
    // answered yes to the 18+ question.
    oppsett: (S) => ({ pakker: S.oppsett.pakker.filter((id) => pakke(id) && (!voksen(id) || R.felles.over18 === true)), lengde: S.oppsett.lengde }),
    // The packs (an adult one says 18+) and the length, for the waiting room.
    oppsettTekst: (o) => {
      const x = o || {};
      const valgt = (Array.isArray(x.pakker) ? x.pakker : []).filter((id) => pakke(id));
      const navn = (valgt.length ? valgt : STANDARD).map((id) => (voksen(id) ? R.t("{pakke} (18+)", { pakke: pakke(id).navn }) : pakke(id).navn));
      const lengde = LENGDER.includes(x.lengde) ? x.lengde : 20;
      return [...navn, lengde ? R.flertall(lengde, "kort", "kort") : R.t("Fritt antall kort")].join(" · ");
    },
    start(S, okt) {
      const o = okt.oppsett || {};
      const valgt = (Array.isArray(o.pakker) ? o.pakker : []).filter((id) => pakke(id));
      const pakker = valgt.length ? D.pakker.map((p) => p.id).filter((id) => valgt.includes(id)) : STANDARD.slice();
      const antall = R.klamp(okt.antall || MIN, MIN, MAKS);
      const sp = {
        nett: true,
        antall,
        pakker,
        lengde: LENGDER.includes(o.lengde) ? o.lengde : 20,
        poeng: {},
        vunnet: {},
        nr: 0,
        spilt: 0,
        kort: null,
        fase: "pek", // pek → vist
        pek: [], // by seat: the seat it points at (null: not yet)
        siste: null, // the result on the table: { vinnere, kort, fingre, pek, med }
        fro: (okt.fro >>> 0) % 1000, // where this match starts in the lines under the stamp
        ute: [], // seats that left
        forste: ((Number(okt.kamp) || 1) - 1) % antall, // the first card's leader: one seat on per match
        leder: 0,
        steg: 0,
        // The cards of the host's packs in the room's order (no repeats before the deck is through).
        stokk: R.stokk(
          ALLE.map((_, i) => i).filter((i) => pakker.includes(ALLE[i].p)),
          R.nett.tilfeldig(okt.fro, "kort"),
        ),
        pos: 0,
        ferdig: false,
      };
      nettNyttKort(sp, false);
      S.spill = sp;
      glemSkyld();
      sendtVed = -1;
      linjeBrutt = false;
      forlot = { nokkel: "", v: -1 };
      clearTimeout(vent.id);
      vent = { nokkel: "", klar: false, id: null };
      antallTrekk = 0;
      merket = { nokkel: "", v: -1 };
      tegnes = false;
      vistFase = "";
      feire = false;
    },
    trekk(S, t, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !t || typeof t !== "object" || !Number.isInteger(sete) || sete < 0 || sete >= sp.antall || ute(sp, sete)) return;
      if (sp.fase === "pek" && Number.isInteger(t.pek)) {
        if (t.s !== sp.steg || sp.pek[sete] != null || t.pek < 0 || t.pek >= sp.antall || ute(sp, t.pek)) return;
        sp.pek[sete] = t.pek;
        if (allePekt(sp)) nettAvslor(sp);
      } else if (sp.fase === "pek" && Number.isInteger(t.lukk)) {
        if (t.lukk !== sp.steg || !kanLukkeFra(sp, sete)) return;
        nettAvslor(sp);
      } else if (sp.fase === "pek" && Number.isInteger(t.bytt)) {
        if (t.bytt !== sp.steg || sete !== sp.leder || sp.pek.some((x) => x != null)) return;
        nettNyttKort(sp, true);
      } else if (sp.fase === "vist" && Number.isInteger(t.neste)) {
        if (t.neste !== sp.steg) return;
        if (sisteKort(sp) || (Number.isInteger(okt.n) && okt.n >= NETT_TAK)) sp.ferdig = true;
        else nettNyttKort(sp, false);
      } else if (sp.fase === "vist" && Number.isInteger(t.slutt)) {
        if (t.slutt !== sp.steg || sete !== sp.leder) return;
        sp.ferdig = true;
      } else return;
      if (!okt.gjenspill) tegnes = true;
    },
    // The seat left: never waited for again and not ranked. Its own finger goes. A finger pointed
    // at it stays where it is – taking it back would show who pointed there – and counts for
    // nobody: the result shows it at the seat that left. (A finger at it that is not in the list
    // yet is refused when it comes, and that phone points again: see planlegg.) A result already
    // on the table stands. The next seat leads if it led.
    borte(S, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !Number.isInteger(sete) || sete < 0 || sete >= sp.antall || ute(sp, sete)) return;
      sp.ute.push(sete);
      if (inne(sp).length < MIN) sp.ferdig = true; // (the room ends the match before this happens)
      else {
        if (sp.leder === sete) sp.leder = forsteInne(sp, sete);
        if (sp.fase === "pek") {
          sp.pek[sete] = null;
          if (sp.pek.some((x) => x != null) && allePekt(sp)) nettAvslor(sp);
        }
      }
      if (!okt.gjenspill) tegnes = true;
    },
    skjerm(S) {
      const sp = S.spill;
      if (!sp || sp.ferdig) return "slutt";
      return sp.fase === "vist" ? "n-vist" : "n-pek";
    },
    // Pointing: my turn while I have not, else the first one still to; the leader after a result.
    tur(S) {
      const sp = S.spill;
      // (The kit asks whose turn it is also when the line goes: that is where this phone notices
      // that whatever it had on its way is gone.)
      if (!R.nett.tilkoblet()) linjeBrutt = true;
      if (!paNett(sp) || sp.ferdig) return null;
      if (sp.fase === "vist") return sp.leder;
      if (minOppgave(sp)) return meg();
      for (let k = 0; k < sp.antall; k++) {
        const i = (sp.leder + k) % sp.antall;
        if (!ute(sp, i) && sp.pek[i] == null) return i;
      }
      return null;
    },
    ferdig: (S) => !!S.spill && !!S.spill.ferdig,
    // After every live move, a replay, a move the room dropped, and when the line is back with
    // nothing new: the finger this phone owes (planlegg – dropped when it can no longer count, sent
    // again when the room turned it down or the line was down). Then the screen.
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

  R.start({
    id: "pekefingeren",
    versjon: 1,
    pagar,
    nett: NETT,

    tilstand: () => ({
      antall: R.klamp(lagretAntall() || 4, 3, 20),
      oppsett: { pakker: STANDARD.slice(), poeng: true, lengde: 20 },
      spill: null,
    }),

    // Drop saved settings that no longer match the content (e.g. a removed pack), and give games
    // saved by an earlier version what they lack.
    lastet(S) {
      const o = (S.oppsett = Object.assign({ pakker: STANDARD.slice(), poeng: true, lengde: 20 }, S.oppsett));
      o.pakker = (Array.isArray(o.pakker) ? o.pakker : []).filter((id) => pakke(id) && (!voksen(id) || R.felles.over18));
      if (!o.pakker.length) o.pakker = STANDARD.slice();
      if (!LENGDER.includes(o.lengde)) o.lengde = 20;
      o.poeng = !!o.poeng;
      const sp = S.spill;
      if (sp && !(ALLE[sp.kort] && Number.isInteger(sp.nr) && sp.nr >= 1 && (sp.poeng == null || typeof sp.poeng === "object"))) S.spill = null;
      if (S.spill) {
        sp.antall = R.klamp(Number(sp.antall) || 3, 3, 20);
        if (!Array.isArray(sp.pakker) || !sp.pakker.some((id) => pakke(id))) sp.pakker = o.pakker.slice();
        if (!LENGDER.includes(sp.lengde)) sp.lengde = 0; // a game from before sessions had a length
        if (!Number.isInteger(sp.spilt)) sp.spilt = Math.max(0, sp.nr - 1);
        if (!Number.isInteger(sp.fro)) sp.fro = 0;
        if (!sp.vunnet || typeof sp.vunnet !== "object") sp.vunnet = {};
        const iSpill = (i) => Number.isInteger(i) && i >= 0 && i < sp.antall;
        sp.valgt = (Array.isArray(sp.valgt) ? sp.valgt : []).filter(iSpill);
        sp.delt = !!sp.delt;
        if (sp.angre && !(Array.isArray(sp.angre.vinnere) && sp.angre.vinnere.every(iSpill) && ALLE[sp.angre.kort])) sp.angre = null;
        const sisteOk = sp.siste && Array.isArray(sp.siste.vinnere) && sp.siste.vinnere.every(iSpill) && ALLE[sp.siste.kort];
        if (!["les", "velg", "kaaret"].includes(sp.fase) || (sp.fase !== "les" && !sp.poeng) || (sp.fase === "kaaret" && !sisteOk)) sp.fase = "les";
      }
      if (!S.spill && ["kort", "slutt"].includes(S.skjerm)) S.skjerm = "hjem";
    },

    // rusj.no/pekefingeren/#jul opens «Gjør klart» with only the Christmas pack chosen.
    vedHash(S, hash) {
      if (String(hash).trim().toLowerCase() !== "jul" || !pakke("jul") || pagar(S)) return null;
      S.oppsett.pakker = ["jul"];
      return "oppsett";
    },

    // (a getter: in a match on the net the rules are the ones for a phone each)
    get regler() {
      if (R.paNett && R.paNett() === true) {
        return {
          intro: R.t("Et utsagn dukker opp på alle mobilene. Alle peker i hemmelighet på den i gjengen som passer best."),
          steg: [
            [R.t("Pek i hemmelighet"), R.t("Trykk på den du mener passer best, og så på «Pek». Ingen ser hvem du peker på før alle har pekt.")],
            [R.t("Se fingrene"), R.t("Når alle har pekt, viser mobilene hvem som fikk flest fingrer – og hvem som pekte på hvem. Flest fingrer gir ett poeng. Like mange? Da får alle sammen ett poeng hver.")],
            [R.t("Neste kort"), R.t("Den som har turen, trykker «Neste kort». Turen går på rundgang. Etter siste kort kommer kåringen – med diplom til alle som vant et kort.")],
          ],
          tips: [
            R.t("Den som får kortet, får også noe å svare for. Lov å forsvare seg – men bare i ti sekunder."),
            R.t("Venter dere på noen? Når minst to har pekt, kan dere gå videre uten dem som mangler."),
            R.t("Forlater noen kampen, spiller dere andre videre så lenge dere er minst tre. Blir dere færre, er kampen over for alle."),
            R.t("Pakkene og antall kort velger den som lager rommet. Pakkene merket 18+ er bare for voksne."),
            R.t("På nett går valgene gjennom rommet til de andre mobilene. Rommet slettes senest et døgn etter siste aktivitet."),
          ],
        };
      }
      return {
        intro: R.t("Et utsagn dukker opp. Alle peker samtidig på den i gjengen som passer best."),
        steg: [
          [R.t("Les høyt"), R.t("Én leser utsagnet: «Hvem er mest sannsynlig til å …»")],
          [R.t("Tell ned"), R.t("Trykk på knappen. Når mobilen sier PEK, peker alle på én person – samtidig.")],
          [R.t("Kår vinneren"), R.t("Trykk på den som fikk flest fingrer. Like mange? Velg «Delt mellom flere», så får alle sammen ett poeng hver.")],
        ],
        tips: [
          R.t("Den som får kortet, får også noe å svare for. Lov å forsvare seg – men bare i ti sekunder."),
          R.t("Etter 10 eller 20 kort kommer kåringen av seg selv – med diplom til alle som vant et kort."),
          R.t("Trykket feil? «Angre» tar poenget tilbake."),
          R.t("Sveip kortet til siden for å bytte det ut."),
          R.t("Skru av poeng hvis dere bare vil prate."),
          R.t("Pakkene merket 18+ er bare for voksne. Mobilen spør om alder før dere kan velge dem."),
          ...(R.nett ? [R.t("På nett har alle sin egen mobil: dere peker i hemmelighet, og mobilene teller fingrene.")] : []),
        ],
      };
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis: (S) =>
          R.ui.spillhjem({
            slagordHtml: `${esc(R.t("Les utsagnet. Tell ned."))}<br><em>${esc(R.t("Alle peker samtidig."))}</em>`,
            knapperHtml: R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst: pagar(S) ? (S.spill.lengde ? R.t("Fortsett · kort {nr} av {alle}", { nr: S.spill.nr, alle: S.spill.lengde }) : R.t("Fortsett · kort {nr}", { nr: S.spill.nr })) : "",
              ekstraHtml: (R.nett ? R.nett.knapp() : "") + R.ui.lenke(R.t("Slik spiller du"), "regler"),
            }),
            merker: [
              ["3–20", R.t("spillere")],
              [String(ALLE.length), R.t("utsagn")],
              ["0", R.t("reklame")],
            ],
          }),
        inn: () => R.slippVaken(),
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const o = S.oppsett;
          const lengdeHjelp = !o.lengde
            ? R.t("Dere spiller til noen trykker «Avslutt».")
            : o.poeng
              ? R.t("Etter {n} kort kommer kåringen av seg selv.", { n: o.lengde })
              : R.t("Etter {n} kort er runden ferdig.", { n: o.lengde });
          return `
          <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
          <section class="seksjon">
            <div class="seksjon-hode"><h2>${esc(R.t("Velg pakker"))}</h2><span class="tall">${esc(R.t("{n} valgt", { n: o.pakker.length }))}</span></div>
            ${R.ui.fliser(
              "pakke",
              PAKKER.map((p) => ({ v: p.id, tittel: p.navn, tekst: `${p.tekst} · ${p.utsagn.length}`, ikon: p.ikon })),
              o.pakker,
            )}
          </section>
          <section class="seksjon">
            <h2 id="lengde-tittel">${esc(R.t("Hvor mange kort?"))}</h2>
            ${R.ui.seg("lengde", LENGDER.map((n) => [String(n), n ? String(n) : R.t("Fritt")]), String(o.lengde), { etikett: R.t("Hvor mange kort?") })}
            <p class="hjelp">${esc(lengdeHjelp)}</p>
          </section>
          ${R.ui.bryter("poeng", o.poeng, R.t("Tell poeng"), R.t("Trykk på den som fikk flest fingrer – og se hvem som vinner til slutt."))}
          ${o.poeng ? R.ui.spillere({ min: 3, max: 20 }) : ""}
          ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start", { av: !o.pakker.length }))}`;
        },
      },

      kort: {
        tittel: (S) => (S.spill.lengde ? R.t("Kort {nr} av {alle}", { nr: S.spill.nr, alle: S.spill.lengde }) : R.t("Kort {nr}", { nr: S.spill.nr })),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          if (sp.fase === "kaaret") return kaaret(S);
          if (sp.fase !== "velg") {
            // (Short on purpose: with a name in it the links wrap and the big button jumps.)
            const angre = sp.angre ? R.ui.lenke(R.t("↶ Angre"), "angre", { id: "angre" }) : "";
            return `
              <h1 class="vh" id="skjerm-tittel">${esc(R.t("Kort {nr}", { nr: sp.nr }))}</h1>
              ${kortet(S, false)}
              <p class="sveip-hint" aria-hidden="true">${esc(R.t("← Sveip for å bytte kort →"))}</p>
              ${R.ui.dokk(
                R.ui.knapp(R.t("3 · 2 · 1 – PEK!"), "pek", { variant: "stor", ikon: "👉" }),
                R.ui.lenkerad(angre, R.ui.lenke(R.t("Bytt kort"), "neste"), sp.poeng ? R.ui.lenke(R.t("Avslutt"), "slutt") : R.ui.lenke(R.t("Avslutt"), "avslutt")),
              )}`;
          }
          if (sp.delt) {
            const n = sp.valgt.length;
            return `
              <h1 class="vh">${esc(R.t("Kort {nr}: hvem fikk like mange fingrer?", { nr: sp.nr }))}</h1>
              ${kortet(S, true)}
              <section class="seksjon">
                <div class="seksjon-hode"><h2 id="skjerm-tittel">${esc(R.t("Hvem delte førsteplassen?"))}</h2><span class="tall">${esc(R.t("{n} valgt", { n }))}</span></div>
                <p class="peke-hjelp">${esc(R.t("Trykk på alle som fikk flest fingrer."))}</p>
                ${R.ui.velgere("velg", alle(sp), sp.valgt)}
              </section>
              ${R.ui.dokk(
                R.ui.knapp(n < 2 ? R.t("Velg minst to") : R.t("Delt! {pluss}", { pluss: plussTekst(sp.valgt) }), "delt-ferdig", { av: n < 2 }),
                R.ui.lenkerad(R.ui.lenke(R.t("Bare én fikk flest"), "delt"), R.ui.lenke(R.t("Avslutt"), "slutt")),
              )}`;
          }
          return `
            <h1 class="vh">${esc(R.t("Kort {nr}: hvem fikk flest fingrer?", { nr: sp.nr }))}</h1>
            ${kortet(S, true)}
            <section class="seksjon">
              <h2 id="skjerm-tittel">${esc(R.t("Hvem fikk flest fingrer?"))}</h2>
              ${R.ui.velgere("vinner", alle(sp), null)}
            </section>
            ${R.ui.dokk(R.ui.knapp2(R.t("Delt mellom flere"), "delt"), R.ui.lenkerad(R.ui.lenke(R.t("Ingen poeng"), "uavgjort"), R.ui.lenke(R.t("Avslutt"), "slutt")))}`;
        },
        inn() {
          R.holdVaken();
        },
      },

      // On the net: the card, and my finger on my own phone. Nobody else's finger is on the page.
      "n-pek": {
        tittel: (S) => (S.spill.lengde ? R.t("Kort {nr} av {alle}", { nr: S.spill.nr, alle: S.spill.lengde }) : R.t("Kort {nr}", { nr: S.spill.nr })),
        tilbake: "hjem",
        vis(S) {
          vistFase = fasenokkel(S.spill);
          return nettPek(S);
        },
        inn: () => R.holdVaken(),
      },

      // On the net: the fingers are counted.
      "n-vist": {
        tittel: (S) => (S.spill.lengde ? R.t("Kort {nr} av {alle}", { nr: S.spill.nr, alle: S.spill.lengde }) : R.t("Kort {nr}", { nr: S.spill.nr })),
        tilbake: "hjem",
        vis(S) {
          vistFase = fasenokkel(S.spill);
          return nettVist(S);
        },
        inn: () => R.holdVaken(),
      },

      slutt: {
        // «Kåringen» only when players are ranked; without points the top bar shows the game's name.
        tittel: (S) => (S.spill && S.spill.poeng ? R.t("Kåringen") : null),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis(S) {
          const sp = S.spill;
          const nett = paNett(sp);
          if (nett) vistFase = fasenokkel(sp);
          // (On the net: «Ny kamp» and «Forlat» from the kit, no other games to go to, and no sharing –
          // the diplomas carry the others' nicknames.)
          const dokk = nett ? R.nett.sluttDokk() : R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`));
          if (!sp.poeng) {
            return `
              ${R.ui.banner({
                etikett: R.t("Uten poeng"),
                tittel: sp.spilt === 1 ? R.t("Ett kort – ferdig!") : R.t("{n} kort – ferdig!", { n: sp.spilt }),
                tekst: R.t("Ingen kåring denne gangen. Skru på «Tell poeng» for å se hvem gjengen peker ut til slutt."),
                stemning: "",
              })}
              ${R.ui.flereSpill()}
              ${dokk}`;
          }
          const rader = poengRader(S);
          const best = rader.slice().sort((a, b) => b.poeng - a.poeng)[0];
          const harPoeng = best && best.poeng > 0;
          const vinnere = harPoeng ? rader.filter((r) => r.poeng === best.poeng).map((r) => r.i) : [];
          // «Blant annet til å …»: three statements for a single winner, one each when the win is shared.
          let blantAnnet = "";
          if (vinnere.length === 1) blantAnnet = R.t("Blant annet til å {utsagn}.", { utsagn: R.ramsOpp(vunnetAv(sp, vinnere[0]).map((k) => ALLE[k].t)) });
          else if (vinnere.length > 1 && vinnere.length <= 3) blantAnnet = R.t("Blant annet: {liste}.", { liste: R.ramsOpp(vinnere.map((i) => R.t("{navn} til å {utsagn}", { navn: R.navn(i), utsagn: ALLE[vunnetAv(sp, i, 1)[0]].t }))) });
          const dipl = diplomer(S);
          return `
            ${R.ui.banner({
              klasse: "aksent",
              etikett: !harPoeng ? R.t("Ingen poeng") : vinnere.length > 1 ? R.t("Like sannsynlige til alt") : R.t("Mest sannsynlig til alt"),
              tittel: !harPoeng ? R.t("Ingen vinner denne gangen") : vinnere.length > 3 ? R.t("{n} spillere vinner!", { n: vinnere.length }) : R.t("{navn} vinner!|{navn} vinner!", { navn: navneliste(vinnere), n: vinnere.length }),
              tekst: harPoeng ? blantAnnet : nett ? "" : R.t("Ingen fikk poeng. Neste gang: trykk på den som fikk flest fingrer."),
              stemning: harPoeng ? "jubel" : "",
            })}
            ${harPoeng ? R.ui.pall(rader) : ""}
            ${R.ui.poengliste(rader)}
            ${
              dipl.length
                ? `<section class="seksjon peke-diplomer" aria-labelledby="diplom-tittel">
                    <h2 id="diplom-tittel">${esc(R.t("Diplomer"))}</h2>
                    <ul class="peke-diplomliste">${dipl
                      .map(
                        (r) => `<li class="peke-diplom">
                          <p class="peke-diplom-hode">${R.avatar(r.i)}<b>${esc(R.navn(r.i))}</b></p>
                          <p class="etikett">${esc(R.t("Mest sannsynlig til å"))}</p>
                          <p class="peke-diplom-tekst">${esc(R.ramsOpp(vunnetAv(sp, r.i).map((k) => ALLE[k].t)))}.</p>
                        </li>`,
                      )
                      .join("")}</ul>
                    ${nett ? "" : R.ui.knapp2(dipl.length === 1 ? R.t("Del diplomet") : R.t("Del diplomene"), "del")}
                  </section>`
                : ""
            }
            ${nett ? "" : R.ui.flereSpill({ antall: sp.antall })}
            ${dokk}`;
        },
        inn(S) {
          if (paNett(S.spill)) {
            R.slippVaken();
            if (!feire) return; // back on the screen, or after a reload: the party was held already
            feire = false;
          }
          if (S.spill.poeng && poengRader(S).some((r) => r.poeng > 0)) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
        },
      },
    },

    handlinger: (H = {
      // ----- On the net -----
      // Tap a seat: marked on this phone only. Nothing is sent before «Pek».
      "n-merk"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        const i = Number(el.dataset.v);
        if (!oppgave || skyldig(sp) || !Number.isInteger(i) || !inne(sp).includes(i)) return;
        merket = { nokkel: oppgave, v: merket.nokkel === oppgave && merket.v === i ? -1 : i };
        R.vis();
      },
      // «Pek på …»: from now on this phone owes the room that finger, and sends it again by itself
      // until it is in the list (planlegg). There is nothing to tap meanwhile.
      "n-pek"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        if (!oppgave || skyldig(sp) || merket.nokkel !== oppgave || !inne(sp).includes(merket.v)) return;
        glemSkyld();
        skylder = { nokkel: oppgave, t: { pek: merket.v, s: sp.steg } };
        sendtVed = -1;
        forlot = { nokkel: "", v: -1 };
        sendNa();
        R.lyd.pek();
        R.vis();
      },
      "n-lukk"(el, e, S) {
        const sp = S.spill;
        if (paNett(sp) && !sp.ferdig && kanLukkeFra(sp, meg()) && lenge(sp) && !R.nett.venter()) R.nett.send({ lukk: sp.steg });
      },
      "n-bytt"(el, e, S) {
        const sp = S.spill;
        if (paNett(sp) && !sp.ferdig && kanBytte(sp) && !R.nett.venter()) R.nett.send({ bytt: sp.steg });
      },
      // «Neste kort» from the leader – or «Gå videre uten …» from the others, once it has appeared.
      "n-neste"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "vist" || !inne(sp).includes(meg()) || R.nett.venter()) return;
        if (meg() === sp.leder || lenge(sp)) R.nett.send({ neste: sp.steg });
      },
      // The leader ends the match before the last card: straight to «Kåringen» on every phone.
      async "n-slutt"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "vist" || meg() !== sp.leder) return;
        const steg = sp.steg;
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere går rett til kåringen. Den med flest poeng vinner."), R.t("Til kåringen"), R.t("Spill videre"));
        if (!ja || !fortsatt() || S.spill !== sp || sp.ferdig || sp.steg !== steg || R.nett.venter()) return;
        R.nett.send({ slutt: steg });
      },

      async nytt(el, e, S) {
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        if (pagar(S)) S.spill = null;
        R.gaTil("oppsett");
      },
      fortsett(el, e, S) {
        if (pagar(S)) R.gaTil("kort");
      },
      async pakke(el, e, S) {
        const id = el.dataset.v;
        if (!pakke(id)) return;
        const valgt = S.oppsett.pakker;
        if (valgt.includes(id)) {
          S.oppsett.pakker = valgt.filter((x) => x !== id);
          return R.vis();
        }
        // An adult pack: the same 18+ question as the drinking games, once per phone.
        if (voksen(id) && !R.felles.over18) {
          const fortsatt = R.vakt();
          const ja = await R.bekreft(R.t("Er du 18 år eller eldre?"), R.t("«{pakke}» er bare for voksne.", { pakke: pakke(id).navn }), R.t("Ja, jeg er 18 eller eldre"), R.t("Nei"));
          if (!ja || !fortsatt()) return;
          R.lagreFelles({ over18: true });
          R.statistikk("alder18");
        }
        S.oppsett.pakker = [...S.oppsett.pakker.filter((x) => x !== id), id];
        R.vis();
      },
      lengde(el, e, S) {
        const n = Number(el.dataset.v);
        S.oppsett.lengde = LENGDER.includes(n) ? n : 20;
        R.vis();
      },
      poeng(el, e, S) {
        S.oppsett.poeng = !S.oppsett.poeng;
        R.vis();
      },
      start(el, e, S) {
        const o = S.oppsett;
        if (!o.pakker.length) return;
        const antall = R.klamp(S.antall || 4, 3, 20);
        S.spill = {
          antall,
          pakker: o.pakker.slice(),
          lengde: o.lengde,
          poeng: o.poeng ? {} : null,
          vunnet: {},
          nr: 0, // the card on the table (1, 2, 3 …); a swapped card keeps its number
          spilt: 0, // cards that were pointed at
          kort: null,
          fase: "les", // les → velg → kaaret (the last two only with points)
          valgt: [], // the names tapped while a split vote is being picked
          delt: false,
          siste: null, // the vote the spotlight is showing: { vinnere, kort }
          fro: R.heltall(0, 999), // where this game starts in the lines under the stamp
          angre: null,
          ferdig: false,
        };
        nyttKort(S);
        R.statistikk("start", { poeng: !!o.poeng, spillere: o.poeng ? antall : 0, lengde: o.lengde, pakker: o.pakker.length, jul: o.pakker.includes("jul") });
        R.gaTil("kort");
      },
      async pek(el, e, S) {
        if (!pagar(S) || S.spill.fase !== "les") return;
        const sp = S.spill;
        sp.angre = null;
        if (!(await R.nedtelling(["3", "2", "1", R.t("PEK!")], 700))) return;
        R.lyd.pek();
        R.vibrer([60, 40, 120]);
        if (sp.poeng) {
          sp.fase = "velg";
          sp.valgt = [];
          sp.delt = false;
          R.vis();
          R.si(R.t("Hvem fikk flest fingrer?"));
          const h = R.$("#skjerm-tittel");
          if (h) h.scrollIntoView({ behavior: R.rolig() ? "auto" : "smooth", block: "center" });
          return;
        }
        // Without points: the card is done, on to the next one (or the session is over).
        sp.spilt += 1;
        if (sisteKort(sp)) return tilSlutt(S);
        const fortsatt = R.vakt();
        await R.kastKort(-1);
        if (!fortsatt()) return;
        nyttKort(S);
        R.vis();
        siKort(S);
      },
      // Swap the card on the table for another one (the link, or a swipe). It keeps its number.
      async neste(el, e, S) {
        if (!pagar(S) || S.spill.fase !== "les") return;
        S.spill.angre = null;
        const fortsatt = R.vakt();
        if (!(el && el.classList && el.classList.contains("storkort"))) await R.kastKort(-1);
        if (!fortsatt()) return;
        nyttKort(S, true);
        R.vis();
        siKort(S);
      },
      vinner(el, e, S) {
        if (!pagar(S) || S.spill.fase !== "velg" || S.spill.delt) return;
        const i = Number(el.dataset.v);
        if (!(i >= 0 && i < S.spill.antall)) return;
        giPoeng(S, [i]);
      },
      // The vote was split: pick everyone who shared first place (and back again).
      delt(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || sp.fase !== "velg") return;
        sp.delt = !sp.delt;
        sp.valgt = [];
        R.vis();
        R.si(sp.delt ? R.t("Trykk på alle som fikk flest fingrer.") : R.t("Hvem fikk flest fingrer?"));
      },
      velg(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || sp.fase !== "velg" || !sp.delt) return;
        const i = Number(el.dataset.v);
        if (!(i >= 0 && i < sp.antall)) return;
        sp.valgt = sp.valgt.includes(i) ? sp.valgt.filter((x) => x !== i) : [...sp.valgt, i].sort((a, b) => a - b);
        R.vis();
      },
      "delt-ferdig"(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || sp.fase !== "velg" || !sp.delt || sp.valgt.length < 2) return;
        giPoeng(S, sp.valgt);
      },
      // Nobody gets the card. On the last card there is one stop before the crowning (for «Angre»).
      uavgjort(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || sp.fase !== "velg") return;
        huskAngre(S, []);
        sp.spilt += 1;
        if (sisteKort(sp)) {
          sp.siste = { vinnere: [], kort: sp.kort };
          sp.fase = "kaaret";
          R.gaTil("kort");
          return;
        }
        nyttKort(S);
        R.vis();
        window.scrollTo(0, 0);
        siKort(S);
      },
      // From the spotlight: the next card, or the crowning after the last one.
      videre(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || sp.fase !== "kaaret") return;
        if (sisteKort(sp)) return tilSlutt(S);
        nyttKort(S);
        R.gaTil("kort");
        siKort(S);
      },
      // Take back the last vote: the points go away and the card comes back to the vote.
      angre(el, e, S) {
        const sp = S.spill;
        const a = sp && sp.angre;
        if (!a || !pagar(S)) return;
        a.vinnere.forEach((i) => {
          sp.poeng[i] = Math.max(0, (sp.poeng[i] || 0) - 1);
          const v = sp.vunnet[i] || [];
          const n = v.lastIndexOf(a.kort);
          if (n >= 0) v.splice(n, 1);
        });
        sp.kort = a.kort;
        sp.nr = a.nr;
        sp.spilt = Math.max(0, sp.spilt - 1);
        sp.fase = "velg";
        sp.valgt = [];
        sp.delt = false;
        sp.siste = null;
        sp.angre = null;
        R.lyd.snu();
        R.gaTil("kort");
        R.toast(a.vinnere.length === 1 ? R.t("Angret +1 til {navn}", { navn: R.navn(a.vinnere[0]) }) : a.vinnere.length ? R.t("Angret delt poeng") : R.t("Angret «ingen poeng»"));
        const h = R.$("#skjerm-tittel");
        if (h) h.scrollIntoView({ behavior: "auto", block: "center" });
      },
      // «Avslutt» with points: straight to the crowning (the sheet says so).
      async slutt(el, e, S) {
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere går rett til kåringen. Den med flest poeng vinner."), R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || !pagar(S)) return;
        tilSlutt(S, true);
      },
      async avslutt(el, e, S) {
        const fortsatt = R.vakt();
        if ((await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere kan alltid starte et nytt."), R.t("Avslutt"), R.t("Spill videre"))) && fortsatt()) {
          if (S.spill) R.statistikk("ferdig", { kort: S.spill.spilt, spillere: 0, poeng: false, lengde: S.spill.lengde, tidlig: true });
          S.spill = null;
          R.gaTil("hjem");
        }
      },
      // The diplomas as text, for the group chat.
      del(el, e, S) {
        if (!S.spill || !S.spill.poeng || paNett(S.spill)) return;
        const linjer = diplomer(S).map((r) => R.t("{navn} – mest sannsynlig til å {utsagn}.", { navn: R.navn(r.i), utsagn: R.ramsOpp(vunnetAv(S.spill, r.i).map((k) => ALLE[k].t)) }));
        if (!linjer.length) return;
        R.del(R.app.navn, [linjer.length === 1 ? R.t("Diplom fra {spill} 👉", { spill: R.app.navn }) : R.t("Diplomer fra {spill} 👉", { spill: R.app.navn }), ...linjer].join("\n"), location.origin + R.forside + ((R.sprak !== "nb" && window.RUSJ_SPILL && window.RUSJ_SPILL.slug) || "pekefingeren") + "/");
      },
      igjen(el, e, S) {
        S.spill = null;
        H.start(el, e, S);
      },
    }),
  });
})();
