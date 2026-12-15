/* Sladrehanken — «Jeg har aldri …»
   A card says "Jeg har aldri …" (I have never …). Everyone who HAS done it is exposed.
   Two modes: "Fem liv" (everyone starts with five lives; on «AVSLØR!» those who have done it raise
   a hand and lose a life) and "Bare kort" (read, laugh, swipe). Not a drinking game.
   "Fem liv" ends when the first player runs out of lives (nobody sits and watches) or, if the
   group chooses, when one player is left. A player who is alone in having done something gets the
   spotlight: tell the story, and the table may give the life back. About every sixth card the
   reader makes up the statement, and the phone goes round: a new reader for every card.
   On the net («Fem liv» with a phone each): everyone answers «har» or «har aldri» in secret, and
   when all have answered every phone shows who has done it. */
(function () {
  "use strict";

  const R = window.Rusj;
  const D = window.RUSJ_DATA.kort;
  const esc = R.esc;
  const LIV = 5;

  // All cards in one list so the deck can remember what has been shown across sessions. The order
  // follows the data file (new packs are added last there), so the remembered numbers stay valid.
  const ALLE = [];
  D.pakker.forEach((p) => p.kort.forEach((t) => ALLE.push({ p: p.id, t })));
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
  // The teen pack («Ungdom», 13–16, last in the data) is chosen on purpose, so the default packs
  // and what they draw stay as before.
  const STANDARD = D.pakker.filter((p) => !p.voksen && p.id !== "jul" && p.id !== "ungdom").map((p) => p.id);
  const stokk = R.kortstokk("kort", ALLE.length);
  let H; // the actions, so one action can reuse another
  let knekker = null; // players whose heart is breaking right now (animation only, never saved)
  let opptatt = false; // an animation is running: ignore double taps (ghost taps: the kit)

  const HJERTE =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21.3C6.2 17.5 1.8 13.6 1.8 8.8 1.8 5.8 4.1 3.6 7 3.6c2 0 3.7 1 5 2.9 1.3-1.9 3-2.9 5-2.9 2.9 0 5.2 2.2 5.2 5.2 0 4.8-4.4 8.7-10.2 12.5z"/></svg>';

  const setning = (t) => (/[.!?…]$/.test(t) ? t : t + ".");
  const storrelse = (t) => (t.length > 62 ? "sladre-lang" : t.length > 34 ? "sladre-mid" : "sladre-kort");
  // (On the net: a seat that left the room is not in the game any more – not asked, not ranked.)
  const borte = (sp, i) => Array.isArray(sp.borte) && sp.borte.includes(i);
  const alle = (sp) => Array.from({ length: sp.antall }, (_, i) => i).filter((i) => !borte(sp, i));
  const inne = (sp, i) => sp.liv[i] > 0;
  const levende = (sp) => alle(sp).filter((i) => inne(sp, i));
  const pagar = (S) => !!(S.spill && S.spill.fase !== "ferdig");
  const ganger = (n) => (n === 1 ? R.t("én gang") : R.t("{n} ganger", { n }));
  const navneliste = (liste) => R.ramsOpp(liste.map((i) => R.navn(i))); // «A, B og C»
  const iSpill = (sp, i) => Number.isInteger(i) && i >= 0 && i < sp.antall;

  // «Spillet varer til …»: the first player is out ("forste") or one player is left ("siste").
  // Until the group chooses, big groups end at the first knock-out (otherwise the ones with the
  // best stories sit and watch for half the game) and small groups play it out as before.
  const REGLER = ["forste", "siste"];
  const regelFor = (o, antall) => (REGLER.includes(o.regel) ? o.regel : antall >= 5 ? "forste" : "siste");

  // Five hearts. `truet` marks the one that will be lost, `knekk` breaks it (animation).
  function hjerter(liv, o = {}) {
    let html = "";
    for (let n = 0; n < LIV; n++) {
      const siste = n === liv - 1;
      const klasse = n >= liv ? "tomt" : siste && o.knekk ? "knekk" : siste && o.truet ? "truet" : "fullt";
      html += `<i class="${klasse}">${HJERTE}</i>`;
    }
    return `<span class="sladre-hjerter" role="img" aria-label="${esc(R.t("{liv} av {maks} liv", { liv, maks: LIV }))}">${html}</span>`;
  }

  // A new card. `bytte`: the card on the table was skipped, so the same reader gets another one.
  // About every sixth card that is played, the reader makes up the statement (cards 4, 10, 16 …).
  function nyttKort(S, bytte) {
    const sp = S.spill;
    const harSpillere = sp.modus === "liv";
    if (!bytte && sp.nr > 0) {
      if (harSpillere) sp.leser = (sp.leser + 1) % sp.antall;
      sp.sidenEgen = sp.egen ? 0 : sp.sidenEgen + 1;
    } else if (bytte && sp.egen) sp.sidenEgen = 0;
    sp.nr += 1;
    sp.fase = "les";
    sp.valgt = [];
    sp.historie = null;
    if (!bytte && sp.sidenEgen >= 5) {
      sp.egen = true;
      sp.kort = null;
      return;
    }
    const valgt = new Set(sp.pakker);
    let i = stokk.neste((n) => valgt.has(ALLE[n].p));
    if (i < 0) i = stokk.neste();
    sp.egen = false;
    sp.kort = i;
  }

  // Who makes up the statement on a «Finn på et selv» card.
  const finnerPa = (sp) => (sp.modus === "liv" ? R.navn(sp.leser) : R.t("Den som leser"));
  // The card as one sentence (for the hidden heading and screen readers).
  const kortSetning = (sp) => (sp.egen ? `${R.t("{navn} finner på resten:", { navn: finnerPa(sp) })} ${D.prefiks}` : `${D.prefiks} ${setning(ALLE[sp.kort].t)}`);

  // Screen readers don't announce a card that is redrawn in place, so say it.
  const siKort = (S) => {
    const sp = S.spill;
    R.si(`${R.t("Kort {nr}.", { nr: sp.nr })} ${sp.modus === "liv" && !sp.egen ? `${R.t("{navn} leser.", { navn: R.navn(sp.leser) })} ` : ""}${kortSetning(sp).replace(" …", "")}`);
  };

  function nyttSpill(S) {
    const o = S.oppsett;
    const antall = R.klamp(S.antall || 4, 2, 20);
    S.spill = {
      modus: o.modus,
      regel: regelFor(o, antall),
      pakker: o.pakker.slice(),
      antall,
      liv: Array(antall).fill(LIV),
      avslort: Array(antall).fill(0), // cards each player has done (and confessed)
      uteNr: Array(antall).fill(0), // the card a player went out on (0 = still in)
      historier: Array(antall).fill(0), // good stories (each gave a life back)
      erfarne: [], // the first one(s) out
      sisteUte: [], // knocked out by the last card
      spilt: 0, // cards that counted
      topp: null, // { k, egen, n, av }: the card that exposed the most players
      slutt: false, // the game is over after the knock-out screen
      angre: null, // what the last lost lives changed, so it can be undone until the next action
      nr: 0,
      kort: null,
      egen: false, // the card on the table is a «Finn på et selv» card (then kort is null)
      sidenEgen: 2, // cards played since the last such card (the first one is card 4)
      leser: (S.lesere || 0) % antall, // who reads the card on the table; a new reader for every card
      historie: null, // { i }: the player in the spotlight, while the table decides about the story
      fase: "les", // les → velg → (historie) → (ute) → ferdig
      valgt: [],
    };
    S.lesere = ((S.lesere || 0) + 1) % 1000; // the next game starts with the next reader
    nyttKort(S);
  }

  // Best first: still in, then out later, more lives left, fewer confessions.
  function rangering(sp) {
    return alle(sp).sort(
      (a, b) =>
        (inne(sp, a) ? 0 : 1) - (inne(sp, b) ? 0 : 1) ||
        sp.uteNr[b] - sp.uteNr[a] ||
        sp.liv[b] - sp.liv[a] ||
        sp.avslort[a] - sp.avslort[b] ||
        a - b,
    );
  }
  const likt = (sp, a, b) => sp.uteNr[a] === sp.uteNr[b] && sp.liv[a] === sp.liv[b] && sp.avslort[a] === sp.avslort[b];
  // The place of everyone in `rang` (equal results share a place: 1, 1, 3).
  function plasser(sp, rang) {
    const ut = {};
    let plass = 0;
    rang.forEach((i, n) => {
      if (n === 0 || !likt(sp, i, rang[n - 1])) plass = n + 1;
      ut[i] = plass;
    });
    return ut;
  }
  function kaaring(sp) {
    const rang = rangering(sp);
    const vinnere = rang.filter((i) => likt(sp, i, rang[0]));
    let erfarne = sp.erfarne.length ? sp.erfarne.slice() : rang.filter((i) => likt(sp, i, rang[rang.length - 1]));
    if (erfarne.some((i) => vinnere.includes(i))) erfarne = [];
    // (Among those still in the room – on the net one who left is not ranked or crowned.)
    const flest = Math.max(0, ...alle(sp).map((i) => sp.historier[i]));
    const fortellere = flest > 0 ? alle(sp).filter((i) => sp.historier[i] === flest) : [];
    return { rang, vinnere, erfarne, fortellere, flest };
  }
  // The card that exposed the most players, as text.
  const toppTekst = (sp) => (sp.topp.egen ? R.t("Et kort dere fant på selv.") : `${D.prefiks} ${setning(ALLE[sp.topp.k].t)}`);
  const harTopp = (sp) => !!(sp.topp && sp.topp.n > 1 && (sp.topp.egen || ALLE[sp.topp.k]));

  // The game is over: titles for the most innocent and the most experienced, and the evening's table.
  function tilSlutt(S, tidlig) {
    const sp = S.spill;
    sp.fase = "ferdig";
    sp.angre = null;
    sp.historie = null;
    const rang = rangering(sp);
    const plass = plasser(sp, rang);
    R.statistikk("ferdig", { modus: "liv", regel: sp.regel, spillere: sp.antall, kort: sp.spilt, historier: sp.historier.reduce((a, b) => a + b, 0), tidlig: !!tidlig });
    // The ranking of the result list, as points for «Kveldens gjeng» (best = most).
    R.kveld.registrer(rang.map((i) => ({ i, poeng: sp.antall + 1 - plass[i] })));
    R.slippVaken();
    R.gaTil("slutt");
  }

  // After a card has taken its lives: someone is out (the knock-out screen), or on to the next card.
  function etterKort(S, blirUte, melding) {
    const sp = S.spill;
    sp.historie = null;
    if (blirUte.length) {
      if (!sp.erfarne.length) sp.erfarne = blirUte.slice();
      sp.sisteUte = blirUte.slice();
      sp.slutt = sp.regel === "forste" || levende(sp).length <= 1;
      sp.fase = "ute";
      R.gaTil("ute");
      return;
    }
    nyttKort(S);
    R.gaTil("kort");
    if (melding) R.toast(melding);
    siKort(S);
  }

  function kortet(S, kompakt) {
    const sp = S.spill;
    if (sp.egen) {
      return R.ui.storkort({
        etikett: R.t("✍️ Finn på et selv"),
        nr: `#${sp.nr}`,
        tekstHtml: `<span class="prefiks">${esc(R.t("{navn} finner på resten:", { navn: finnerPa(sp) }))}</span>${esc(D.prefiks)}`,
        klasse: `sladre sladre-kort sladre-egen${kompakt ? " aksent" : ""}`,
        sveip: kompakt ? null : "neste",
        fot: kompakt ? null : R.t("Noe du tror noen her har gjort?"),
        kompakt,
      });
    }
    const k = ALLE[sp.kort];
    const p = pakke(k.p);
    return R.ui.storkort({
      etikett: `${p.ikon} ${p.navn}`,
      nr: `#${sp.nr}`,
      tekstHtml: `<span class="prefiks">${esc(D.prefiks)}</span>${esc(setning(k.t))}`,
      klasse: `sladre ${storrelse(k.t)}${kompakt ? " aksent" : ""}`,
      sveip: kompakt || sp.nett ? null : "neste", // (on the net a card is never swiped away)
      kompakt,
    });
  }

  // The players still in, as big toggles: tap everyone who has done it.
  function velgere(sp) {
    const igjen = levende(sp);
    return `<div class="sladre-spillere${igjen.length <= 5 ? " bred" : ""}">${igjen
      .map((i) => {
        const pa = sp.valgt.includes(i);
        const knekk = !!(knekker && knekker.has(i));
        return `<button class="sladre-spiller" data-h="avslor" data-v="${i}" data-stille aria-pressed="${pa}"${opptatt ? " disabled" : ""}>
          ${R.avatar(i, "mid")}<span class="sladre-spiller-navn">${esc(R.navn(i))}</span>${hjerter(sp.liv[i], { truet: pa, knekk })}
        </button>`;
      })
      .join("")}</div>`;
  }

  function uteRad(sp) {
    const ute = alle(sp).filter((i) => !inne(sp, i));
    if (!ute.length) return "";
    return `<p class="sladre-ute-rad"><span class="etikett">${esc(R.t("Ute"))}</span>${ute
      .map((i) => `<span class="sladre-ute-navn">${R.avatar(i)}${esc(R.navn(i))}</span>`)
      .join("")}</p>`;
  }

  // Everyone still in, small: avatar + hearts (shown between cards).
  function stilling(sp) {
    return `<ul class="sladre-stilling" aria-label="${esc(R.t("Stillingen"))}">${rangering(sp)
      .filter((i) => inne(sp, i))
      .map((i) => `<li>${R.avatar(i)}<span class="sladre-stilling-navn">${esc(R.navn(i))}</span>${hjerter(sp.liv[i])}</li>`)
      .join("")}</ul>`;
  }

  // «↶ Angre» until the next action, after lives were lost (or given back) by mistake.
  // (Short on purpose: with a name in it the links wrap and the big button jumps.)
  const angreLenke = (sp) => (sp.angre ? R.ui.lenke(R.t("↶ Angre"), "angre", { id: "angre" }) : "");

  function knappTekst(sp) {
    const n = sp.valgt.length;
    if (!n) return R.t("Ingen har gjort det");
    if (n === 1) return R.t("{navn} mister et liv", { navn: R.navn(sp.valgt[0]) });
    return R.t("{n} mister et liv", { n });
  }

  // Alone in having done it: the story gets the spotlight, and the table may give the life back.
  // (dokk: the buttons on the net, where one of the others decides.)
  function historien(S, dokk) {
    const sp = S.spill;
    const i = sp.historie.i;
    const tom = sp.liv[i] === 0;
    return `
      <div class="sladre-historie-kort">${kortet(S, true)}</div>
      <div class="banner sladre-historie">
        <span class="sladre-historie-figur">${R.avatar(i, "gigant")}<span class="sladre-mikrofon" aria-hidden="true">🎤</span></span>
        <p class="etikett">${esc(tom ? R.t("Alene om det – og tom for liv!") : R.t("Alene om det!"))}</p>
        <h1 id="skjerm-tittel">${esc(R.t("{navn} – fortell!", { navn: R.navn(i) }))}</h1>
        ${hjerter(sp.liv[i])}
        <p class="ingress">${esc(tom ? R.t("En god historie redder deg.") : R.t("Kortversjonen holder, og en god historie gir livet tilbake."))} ${esc(R.t("Det er lov å si pass."))}</p>
      </div>
      ${
        dokk ||
        R.ui.dokk(
          `<div class="knapprad">${R.ui.knapp2(R.t("Videre"), "historie-videre")}${R.ui.knapp(R.t("God historie! +1 liv"), "historie-god", { variant: "mynte" })}</div>`,
          R.ui.lenkerad(angreLenke(sp), R.ui.lenke(R.t("Avslutt"), "avslutt")),
        )
      }`;
  }

  // ---------- On the net: a phone each ----------
  // «Fem liv» with a phone each: the card is on every phone, everyone with lives left answers
  // «har» or «har aldri» in secret at the same time, and when all have answered every phone shows
  // who has done it – they lose a life, as on one phone. Alone in having done it: the story, and
  // one of the others decides whether it gives the life back. The cards always come from the
  // packs («Finn på et selv» would need the made-up text to travel, and no text does).
  // The moves are numbers only:
  //   { har: 0 | 1, s }  my answer for step s (1: I have done it, 0: never);
  //   { lukk: s }        show the answers without those who have not answered: from a seat that
  //                      has, when two have (two seats with lives: one) – the leader, or anyone
  //                      when the leader is one of the missing;
  //   { bytt: s }        the leader takes another card, before anyone has answered;
  //   { god: 0 | 1, s }  the story, from the seat that decides (the leader, or the next seat when
  //                      the leader tells the story): 1 gives the life back, 0 («Videre») does not.
  //                      0 also from the storyteller («Pass»). The decision is owed like an answer
  //                      (sent again until it lands), and it still counts after { uten } went
  //                      first, while that card's result is on the table – a skip never overrides
  //                      a decision that was on its way;
  //   { uten: s }        go on from the story without the one who decides, when that phone is
  //                      away: from any other seat in the room, never the one who decides or the
  //                      storyteller; the life is not given back (unless the decision comes after
  //                      all). The others only get the link after a while (VENT_MS on their own
  //                      clock);
  //   { neste: s }       on from the result: the next card, or «Kåringen» when the game is over.
  //                      The leader has the button; the others get a link after a while (VENT_MS),
  //                      so a leader who is away stops nobody – and nobody can hurry the result
  //                      away from the others;
  //   { slutt: s }       the leader goes to «Kåringen» from a result before the game is over.
  // sp.steg goes up with every card, swap, story and result, and every move names the step it was
  // made for: a late, doubled or stale move – or one from the wrong seat or in the wrong phase – is
  // ignored the same way on every phone. The cards come from the room's seed (the host's packs);
  // the leader goes round among those with lives left, one seat per card (and per match). A seat
  // that left the room is never waited for, its answer is not counted, and it is not ranked.
  // Nothing in the rules reads a clock, a random number or a setting of the phone (the clock only
  // decides when this phone sends and when a link appears).
  // Friends level: an answer is a move from its seat in the room's list, so every phone holds the
  // answers in memory. The screens show who has answered – never what – until the result, but a
  // modified phone could read the list.
  const MIN = 2;
  const MAKS = 20;
  // The room's list holds 2000 moves: well before that, the next «Neste kort» goes to «Kåringen».
  const NETT_TAK = 1700;
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const meg = () => (R.nett ? R.nett.meg() : -1);
  // The first seat from seat s on that `ok` takes (s itself when none does).
  function forste(sp, s, ok) {
    for (let k = 0; k < sp.antall; k++) {
      const i = (((s + k) % sp.antall) + sp.antall) % sp.antall;
      if (ok(i)) return i;
    }
    return s;
  }
  // Those who answer a card: in the room, with lives left (levende). The others in the room watch.
  const harSvart = (sp) => levende(sp).filter((i) => sp.svar[i] != null);
  const alleSvart = (sp) => levende(sp).every((i) => sp.svar[i] != null);
  // The answers may be shown without the missing ones when two have answered (two with lives: one).
  const kanLukke = (svart, antall) => svart >= Math.min(2, antall - 1);
  // … and this seat may do it: it has answered itself, and it leads the card – or the leader is
  // one of those the others are waiting for.
  const kanLukkeFra = (sp, sete) => sp.fase === "svar" && sp.svar[sete] != null && kanLukke(harSvart(sp).length, levende(sp).length) && (sete === sp.leder || sp.svar[sp.leder] == null);
  const kanBytte = (sp) => sp.fase === "svar" && meg() === sp.leder && !sp.svar.some((x) => x != null);
  // Who decides about the story: the leader – or, when the leader tells it, the next seat in the room.
  const avgjor = (sp) => forste(sp, sp.leder, (i) => !borte(sp, i) && i !== sp.historie.i);
  // The game is over after this card: someone is out and that ends it, or one player has lives left.
  const erOver = (sp) => sp.slutt || levende(sp).length <= 1;

  // The answer (or, for the one who decides, the decision about a story) this phone OWES the room:
  // { nokkel, t }, from the tap until it is in the room's list. Until then the screen says «sender»,
  // and there is nothing to tap. It goes again only when the room has really turned it down –
  // another move took the place it was sent for (a move has been played since: sendtVed) – or the
  // line has been down since (linjeBrutt). With many answering at once, the phones that lost the
  // race do not all go again at once: each waits for its turn among the seats still missing, from
  // the card's leader on (KO_MS apart; the first goes at once), so a copy mostly lands at the first
  // try and no phone comes near the room's limit of 20 messages per 10 s. A copy the room dropped
  // with nothing in its place («fort») goes again after a quiet while (STILLE_MS), and never more
  // than TAK copies go in 10 s. The clock only decides WHEN this phone sends – never anything in
  // the game.
  const KO_MS = 200;
  const STILLE_MS = 4000;
  const TAK = 8;
  // «Gå videre uten …» on a story or a result appears for the others after this long on their
  // own screen.
  const VENT_MS = 20000;
  let skylder = null;
  let sendtVed = -1; // the moves played on this phone when the answer was last sent
  let linjeBrutt = false; // the line has been down since then
  let koId = null; // a copy waiting for its turn
  let stilleId = null; // the look after a copy went: was it dropped with nothing in its place?
  let sendt10 = 0; // copies sent in the last 10 s
  let vent = { nokkel: "", klar: false, id: null }; // the wait before «Gå videre uten …»
  let antallTrekk = 0; // moves played on this phone in this match
  let merket = { nokkel: "", v: -1 }; // the answer I have tapped, not sent yet (this phone only)
  let tegnes = false; // a live move changed the state: etter() draws
  let vistFase = ""; // the step this phone's screen shows (a new one is drawn as a new screen)
  let feire = false; // «Kåringen» was just reached (not a reload)

  function nettNyttKort(sp, bytte) {
    sp.kort = sp.stokk[sp.pos % sp.stokk.length];
    sp.pos += 1;
    if (!bytte) {
      sp.nr += 1;
      sp.leder = forste(sp, (sp.forste + sp.nr - 1) % sp.antall, (i) => !borte(sp, i) && inne(sp, i));
    }
    Object.assign(sp, { fase: "svar", svar: Array(sp.antall).fill(null), historie: null, sisteUte: [] });
    sp.steg += 1;
  }
  // After a card has taken its lives (and the story is over): who is out, and is the game over.
  function nettEtterKort(sp, blirUte) {
    sp.historie = null;
    if (blirUte.length) {
      if (!sp.erfarne.length) sp.erfarne = blirUte.slice();
      sp.sisteUte = blirUte.slice();
      sp.siste.ute = blirUte.slice();
      sp.slutt = sp.regel === "forste" || levende(sp).length <= 1;
    }
    sp.fase = "vist";
    sp.steg += 1;
  }
  // The answers are counted, as «Ferdig» does on one phone: those who have done it lose a life.
  function nettAvslor(sp) {
    const med = levende(sp);
    const har = med.filter((i) => sp.svar[i] === 1);
    sp.siste = { kort: sp.kort, svar: sp.svar.slice(), med, har, teller: true, tilbake: -1, ute: [] };
    const blirUte = har.filter((i) => sp.liv[i] === 1);
    if (har.length && blirUte.length === med.length) {
      // Everyone left would be out at once: this card doesn't count.
      sp.siste.teller = false;
      sp.fase = "vist";
      sp.steg += 1;
      return;
    }
    sp.spilt += 1;
    for (const i of har) {
      sp.liv[i] -= 1;
      sp.avslort[i] += 1;
      if (sp.liv[i] === 0) sp.uteNr[i] = sp.nr;
    }
    if (har.length && (!sp.topp || har.length > sp.topp.n)) sp.topp = { k: sp.kort, egen: false, n: har.length, av: med.length };
    if (har.length === 1) {
      // Alone in having done it: the story first. A good one gives the life back — also the last one.
      sp.fase = "fortell";
      sp.historie = { i: har[0] };
      sp.steg += 1;
      return;
    }
    nettEtterKort(sp, blirUte);
  }
  // The story was good: the life comes back (and a player on zero is in again).
  function livTilbake(sp, i) {
    sp.liv[i] = Math.min(LIV, sp.liv[i] + 1);
    sp.uteNr[i] = 0;
    sp.historier[i] += 1;
    sp.siste.tilbake = i;
  }
  function nettFerdig(sp) {
    sp.ferdig = true;
    sp.fase = "ferdig";
    sp.historie = null;
  }

  // What this phone is to do now ("" = nothing): my answer for this step.
  function minOppgave(sp) {
    const i = meg();
    if (!paNett(sp) || sp.ferdig || i < 0 || borte(sp, i) || !inne(sp, i) || sp.fase !== "svar" || sp.svar[i] != null) return "";
    return `svar:${sp.steg}`;
  }
  // The decision about the story this phone may still send ("" = none): the one who decides, while
  // the story is on the table – and after the others went on without it, while that card's result
  // is (the rules still take it then; see { uten }).
  function minAvgjorelse(sp) {
    const jeg = meg();
    if (!paNett(sp) || sp.ferdig || jeg < 0 || borte(sp, jeg)) return "";
    if (sp.fase === "fortell") return jeg === avgjor(sp) ? `god:${sp.steg}` : "";
    const u = sp.fase === "vist" && sp.siste && sp.siste.uten;
    return u && u.sete === jeg && !borte(sp, u.i) ? `god:${u.s}` : "";
  }
  const skyldig = (sp) => !!skylder && (skylder.nokkel === minOppgave(sp) || skylder.nokkel === minAvgjorelse(sp));
  // The result of a story the others went on without: the decision may still be on its way, so
  // the leader's way on (and «Til kåringen») waits as long as the others' link does – or, on the
  // phone that decides, until its own decision is in the list.
  // (Not when the one who decides or the storyteller has left: then no decision can count.)
  function ventAvgjor(sp) {
    const u = sp.fase === "vist" && sp.siste && sp.siste.uten;
    if (!u || borte(sp, u.sete) || borte(sp, u.i)) return false;
    return meg() === u.sete ? skyldig(sp) : !lenge(sp);
  }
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
  // My turn among the seats still missing an answer, from the card's leader on: 0 goes at once.
  // (A decision about a story races nobody's: it goes at once.)
  function ko(sp) {
    if (sp.fase !== "svar") return 0;
    const rekke = [];
    for (let k = 0; k < sp.antall; k++) {
      const i = (sp.leder + k) % sp.antall;
      if (!borte(sp, i) && inne(sp, i) && sp.svar[i] == null) rekke.push(i);
    }
    return Math.max(0, rekke.indexOf(meg()));
  }
  // The owed answer or decision: drop it when it can no longer count, and send it again when the
  // room turned it down (now, or when it is this phone's turn) or the line has been down. `taust`:
  // nothing came back for a while, so the room dropped it. true: it went now.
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
    const ms = sendt10 >= TAK ? 1000 : linjeBrutt ? 0 : ko(sp) * KO_MS;
    if (ms > 0) {
      koId = setTimeout(igjen, ms);
      return false;
    }
    return sendNa();
  }
  // The owed move's turn has come (a local timer): it goes, unless something changed meanwhile.
  function igjen() {
    koId = null;
    const sp = R.S && R.S.spill;
    if (!paNett(sp) || !skylder) return;
    if (!skyldig(sp)) glemSkyld();
    else if (!R.nett.tilkoblet()) linjeBrutt = true;
    else if (R.nett.venter()) return; // an answer is coming: etter() looks again then
    else if (sendt10 >= TAK) koId = setTimeout(igjen, 1000);
    else sendNa();
  }
  // A while after a copy went: still owed, and nothing of ours on its way – the room dropped it.
  function stille() {
    stilleId = null;
    const sp = R.S && R.S.spill;
    if (!paNett(sp) || !skylder) return;
    if (R.nett.venter()) stilleId = setTimeout(stille, STILLE_MS);
    else planlegg(sp, true);
  }
  // Has this phone shown the step for VENT_MS? Then the others may go on without the one they wait
  // for from a story or a result, and close a round without those still answering (a copy held
  // back in its turn has landed by then). The key is the step – on a story also the one who decides,
  // on a result the leader, so a new one in that place gets the whole wait. The first call for a key
  // starts the clock; when it runs out the screen is drawn again (a local clock: it decides when a
  // button or a link appears, never anything in the game).
  const ventNokkel = (sp) => (sp.fase === "vist" ? `${fasenokkel(sp)}:${sp.leder}` : sp.fase === "fortell" ? `${fasenokkel(sp)}:${avgjor(sp)}` : fasenokkel(sp));
  // The screen is drawn again once the wait is over (the way on appeared): a marker for the CSS, so
  // the stamp, the figures and the hearts do not land a second time.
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
  const tellerTekst = (sp) => R.t("{n} av {m} har svart", { n: harSvart(sp).length, m: levende(sp).length });
  const fasenokkel = (sp) => (sp.ferdig ? "slutt" : `${sp.fase}:${sp.steg}`);
  // What the answering screen shows besides the count: while none of it changes, a live move only
  // writes the count, and the buttons under the thumb stay as they are.
  const valgNokkel = (sp) => `${minOppgave(sp)}|${kanBytte(sp) ? 1 : 0}`;
  const svarTekst = (v) => (v === 1 ? R.t("Jeg har") : R.t("Jeg har aldri"));
  // What the card came to, in one line (the heading of the result).
  function utfall(sp) {
    const s = sp.siste;
    if (!s.teller) return ["🙈", R.t("Alle ville røket ut samtidig – kortet teller ikke!")];
    if (!s.har.length) return ["😇", R.t("Uskyldige, alle sammen!")];
    if (s.tilbake >= 0) return ["🎤", R.t("{navn} fikk livet tilbake", { navn: R.navn(s.tilbake) })];
    if (s.har.length === 1) return ["💔", R.t("{navn} mistet et liv", { navn: R.navn(s.har[0]) })];
    return ["💔", R.t("{n} mistet et liv", { n: s.har.length })];
  }
  // After a live move: a new step is a new screen (with its sound); else the same one again – or,
  // while this phone is answering, only the count.
  function nettTegn(S) {
    const sp = S.spill;
    if (R.S !== S || !S.skjerm || S.skjerm === "nett" || !paNett(sp)) return;
    const mal = NETT.skjerm(S);
    if (S.skjerm !== mal || fasenokkel(sp) !== vistFase) {
      const s = sp.siste;
      if (sp.ferdig) feire = true;
      else if (sp.fase === "svar") R.lyd.snu();
      else if (sp.fase === "fortell") R.lyd.pling();
      else if (s.ute.length) {
        // A drum roll for the one who is out — never a boo: the player was honest.
        R.lyd.trommevirvel(0.4);
        R.vibrer([80, 60, 180]);
      } else if (!s.teller) R.lyd.snu();
      else if (!s.har.length || s.tilbake >= 0) R.lyd.riktig();
      else {
        R.lyd.tone(520, 0, 0.12, "triangle", 0.16, 300);
        R.lyd.tone(300, 0.12, 0.22, "triangle", 0.14, 160);
        R.vibrer([40, 30, 60]);
      }
      R.gaTil(mal);
      if (sp.ferdig) return;
      if (sp.fase === "svar") R.si(`${R.t("Kort {nr}.", { nr: sp.nr })} ${kortSetning(sp).replace(" …", "")}`);
      else if (sp.fase === "fortell") R.si(R.t("{navn} er alene om det og mistet et liv. Fortell! En god historie gir livet tilbake.", { navn: R.navn(sp.historie.i) }));
      else R.si(`${utfall(sp)[1]}${s.ute.length ? ` ${R.t("Ute!")} ${navneliste(s.ute)}.` : ""}`);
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

  // Who has answered: one row per seat with lives left – never what.
  const klarListe = (sp) =>
    `<ul class="nett-seter sladre-klare">${levende(sp)
      .map((i) => {
        const har = sp.svar[i] != null;
        return `<li class="${har ? "med" : "av"}">${R.avatar(i)}<b>${esc(R.navn(i))}</b><span>${esc(har ? R.t("har svart") : R.t("svarer …"))}</span></li>`;
      })
      .join("")}</ul>`;

  // The card, and my answer: answering, on its way, or in – then who the room is waiting for.
  function nettSvar(S) {
    const sp = S.spill;
    const jeg = meg();
    const oppgave = minOppgave(sp);
    const klar = lenge(sp); // (the wait before the round can be closed starts with the step)
    const avslutt = R.ui.lenke(R.t("Avslutt"), "avslutt");
    const vh = (medId) => `<h1 class="vh"${medId ? ' id="skjerm-tittel"' : ""}>${esc(R.t("Kort {nr}: {kort}", { nr: sp.nr, kort: kortSetning(sp) }))}</h1>`;
    if (oppgave && !skyldig(sp)) {
      const v = merket.nokkel === oppgave ? merket.v : -1;
      const knapp = (verdi, ikon) =>
        `<button class="sladre-svarknapp" data-h="n-merk" data-v="${verdi}" aria-pressed="${v === verdi}"><span aria-hidden="true">${ikon}</span> ${esc(svarTekst(verdi))}</button>`;
      return `
        ${vh(true)}
        ${kortet(S, false)}
        <div class="sladre-nett-svar" data-hemmelig data-nett-valg="${esc(valgNokkel(sp))}">
          <div class="sladre-svarknapper" role="group" aria-label="${esc(R.t("Har du gjort det?"))}">${knapp(1, "✋")}${knapp(0, "😇")}</div>
          <p class="sladre-hint">${esc(R.t("Ingen ser svaret ditt før alle har svart."))} <span class="sladre-nett-teller" data-nett-teller>${esc(tellerTekst(sp))}</span></p>
        </div>
        ${R.ui.dokk(
          R.ui.knapp(v < 0 ? R.t("Velg et svar") : R.t("Send svaret"), "n-send", { id: "sladre-send", av: v < 0 }),
          R.ui.lenkerad(kanBytte(sp) ? R.ui.lenke(R.t("Bytt kort"), "n-bytt") : "", avslutt),
        )}`;
    }
    // (My own answer, on my own phone.)
    const mitt = oppgave ? skylder.t.har : jeg >= 0 ? sp.svar[jeg] : null;
    const mangler = levende(sp).filter((i) => sp.svar[i] == null);
    const status =
      mitt == null
        ? esc(R.t("Du er tom for liv. Følg med videre!"))
        : !oppgave
          ? `✓ ${esc(R.t("Du har svart:"))} <b>${esc(svarTekst(mitt))}</b>`
          : `${esc(R.nett.tilkoblet() ? R.t("Sender svaret ditt …") : R.t("Svaret ditt sendes så snart mobilen er på nett igjen."))} <b>${esc(svarTekst(mitt))}</b>`;
    return `${rolig(sp)}
      ${vh(false)}
      ${kortet(S, true)}
      ${jeg >= 0 && !borte(sp, jeg) ? `<p class="sladre-mitt${oppgave ? " sender" : ""}" role="status"${mitt == null ? "" : " data-hemmelig"}${mitt == null || oppgave ? "" : " data-nett-sendt"}>${status}</p>` : ""}
      <section class="seksjon">
        <div class="seksjon-hode"><h2 id="skjerm-tittel">${esc(R.t("Venter på de andre …"))}</h2><span class="tall">${esc(tellerTekst(sp))}</span></div>
        ${klarListe(sp)}
        ${uteRad(sp)}
      </section>
      ${R.ui.dokk(
        !oppgave && jeg >= 0 && klar && kanLukkeFra(sp, jeg) ? R.ui.knapp2(mangler.length === 1 ? R.t("Gå videre uten {navn}", { navn: R.navn(mangler[0]) }) : R.t("Gå videre uten de som mangler"), "n-lukk") : "",
        R.ui.lenkerad(avslutt),
      )}`;
  }

  // My decision about the story, not in the room's list yet.
  const minAvgjorelseSendes = () =>
    `<p class="nett-vent sender" role="status">${esc(R.nett.tilkoblet() ? R.t("Sender avgjørelsen din …") : R.t("Avgjørelsen din sendes så snart mobilen er på nett igjen."))}</p>`;
  // The story: the one who decides has the two buttons (still while the decision is on its way);
  // the storyteller may pass; the others wait – and, once the story has been on their screen for
  // a while, may go on without the one who decides (a phone that is away stops nobody).
  function nettFortell(S) {
    const sp = S.spill;
    const jeg = meg();
    const hvem = avgjor(sp);
    const avslutt = R.ui.lenke(R.t("Avslutt"), "avslutt");
    const med = jeg >= 0 && !borte(sp, jeg);
    const sender = skyldig(sp);
    const dokk = R.nett.erMeg(hvem)
      ? R.ui.dokk(
          sender ? minAvgjorelseSendes() : "",
          `<div class="knapprad">${R.ui.knapp2(R.t("Videre"), "n-god", { v: 0, av: sender })}${R.ui.knapp(R.t("God historie! +1 liv"), "n-god", { v: 1, variant: "mynte", av: sender })}</div>`,
          R.ui.lenkerad(avslutt),
        )
      : R.ui.dokk(
          `<p class="nett-vent">${esc(R.t("{navn} avgjør om historien gir livet tilbake.", { navn: R.navn(hvem) }))}</p>`,
          R.ui.lenkerad(!med ? "" : jeg === sp.historie.i ? R.ui.lenke(R.t("Pass"), "n-god", { v: 0 }) : lenge(sp) ? R.ui.lenke(R.t("Gå videre uten {navn}", { navn: R.navn(hvem) }), "n-uten") : "", avslutt),
        );
    return rolig(sp) + historien(S, dokk);
  }

  // The result on every phone: who has done it (they lost a life), who has not, and who is out.
  function nettVist(S) {
    const sp = S.spill;
    const s = sp.siste;
    const jeg = meg();
    const over = erOver(sp);
    const igjen = levende(sp);
    const [ikon, tekst] = utfall(sp);
    const avslutt = R.ui.lenke(R.t("Avslutt"), "avslutt");
    const mange = s.ute.length > 1;
    const forsteUte = sp.regel === "forste";
    const rekke = (v) => s.med.filter((i) => (v == null ? s.svar[i] == null : s.svar[i] === v));
    const rad = (i) => {
      const v = s.svar[i];
      return `<li class="${v === 1 ? "har" : v === 0 ? "aldri" : "uten"}">${R.avatar(i)}<span class="sladre-svar-hvem"><b>${esc(R.navn(i))}</b><small>${esc(v === 1 ? R.t("Har gjort det") : v === 0 ? R.t("Har aldri") : R.t("Svarte ikke"))}</small></span>${hjerter(sp.liv[i])}</li>`;
    };
    const venter = ventAvgjor(sp);
    // (On the phone that decides: its own decision is on its way.)
    const avgjores = () => (jeg === s.uten.sete ? minAvgjorelseSendes() : `<p class="nett-vent">${esc(R.t("{navn} avgjør om historien gir livet tilbake.", { navn: R.navn(s.uten.sete) }))}</p>`);
    const dokk = R.nett.erMeg(sp.leder)
      ? venter
        ? R.ui.dokk(avgjores(), R.ui.lenkerad(avslutt))
        : R.ui.dokk(R.ui.knapp(over ? R.t("Til kåringen") : R.t("Neste kort"), "n-neste"), R.ui.lenkerad(over ? "" : R.ui.lenke(R.t("Til kåringen"), "n-slutt"), avslutt))
      : R.ui.dokk(
          venter ? avgjores() : `<p class="nett-vent">${esc(R.t("{navn} går videre når dere er klare.", { navn: R.navn(sp.leder) }))}</p>`,
          R.ui.lenkerad(jeg >= 0 && !borte(sp, jeg) && lenge(sp) ? R.ui.lenke(R.t("Gå videre uten {navn}", { navn: R.navn(sp.leder) }), "n-neste") : "", avslutt),
        );
    return `${rolig(sp)}
      ${kortet(S, true)}
      ${
        s.ute.length
          ? `<div class="banner rosa sladre-ute nett">
              <div class="sladre-ute-figurer">${s.ute.map((i) => R.avatar(i, "stor")).join("")}</div>
              <p class="etikett">${esc(forsteUte ? (mange ? R.t("Tomme for liv – samtidig") : R.t("Første tom for liv")) : mange ? R.t("Avslørt og ute – alle sammen") : R.t("Avslørt og ute"))}</p>
              <p class="sladre-ute-hvem">${s.ute.length > 3 ? esc(R.t("{n} på én gang", { n: s.ute.length })) : esc(navneliste(s.ute))}</p>
              <div class="stempel-sted"><span class="stempel">${esc(R.t("Ute!"))}</span></div>
            </div>`
          : ""
      }
      <section class="seksjon sladre-utfall" aria-labelledby="skjerm-tittel">
        <h1 id="skjerm-tittel"><span aria-hidden="true">${ikon}</span> ${esc(tekst)}</h1>
        <ul class="sladre-svarliste">${[...rekke(1), ...rekke(0), ...rekke(null)].map(rad).join("")}</ul>
        ${over ? `<p class="ingress midt">${esc(igjen.length > 1 ? R.t("Dermed er spillet over. Hvem er uskyldigst?") : R.t("Bare én er igjen …"))}</p>` : ""}
        ${alle(sp).some((i) => !inne(sp, i) && !s.ute.includes(i)) ? uteRad(sp) : ""}
      </section>
      ${dokk}`;
  }

  const NETT = {
    min: MIN,
    maks: MAKS,
    // The newest wave of cards this page has, and the rooms Worker turns away pages without it
    // (nett/src/oppsett.js, KORT_BOLGE). 1: the page from 10 Dec 2026, which said 1 but still had the
    // old cards. 2: wave 5, flat cards replaced in place (December 2026).
    bolge: 2,
    // The host's packs and «Spillet varer til …» as «Gjør klart» shows them. An adult pack only
    // from a phone that has answered yes to the 18+ question.
    oppsett: (S) => ({ pakker: S.oppsett.pakker.filter((id) => pakke(id) && (!voksen(id) || R.felles.over18 === true)), regel: regelFor(S.oppsett, R.klamp(S.antall || 4, 2, 20)) }),
    // The packs (an adult one says 18+) and how long the game lasts, for the waiting room.
    oppsettTekst: (o) => {
      const x = o || {};
      const valgt = (Array.isArray(x.pakker) ? x.pakker : []).filter((id) => pakke(id));
      const navn = (valgt.length ? valgt : STANDARD).map((id) => (voksen(id) ? R.t("{pakke} (18+)", { pakke: pakke(id).navn }) : pakke(id).navn));
      const regel = x.regel === "forste" ? R.t("Varer til første er ute") : x.regel === "siste" ? R.t("Varer til én står igjen") : "";
      return [...navn, ...(regel ? [regel] : [])].join(" · ");
    },
    start(S, okt) {
      const o = okt.oppsett || {};
      const valgt = (Array.isArray(o.pakker) ? o.pakker : []).filter((id) => pakke(id));
      const pakker = valgt.length ? D.pakker.map((p) => p.id).filter((id) => valgt.includes(id)) : STANDARD.slice();
      const antall = R.klamp(okt.antall || MIN, MIN, MAKS);
      const sp = {
        nett: true,
        modus: "nett", // (neither of the modes on one phone: their buttons do nothing here)
        regel: regelFor({ regel: o.regel }, antall),
        pakker,
        antall,
        liv: Array(antall).fill(LIV),
        avslort: Array(antall).fill(0),
        uteNr: Array(antall).fill(0),
        historier: Array(antall).fill(0),
        erfarne: [],
        sisteUte: [],
        spilt: 0,
        topp: null,
        slutt: false, // the game is over after the result on the table
        nr: 0,
        kort: null,
        egen: false,
        historie: null, // { i }: the player in the spotlight, while one of the others decides
        fase: "svar", // svar → (fortell) → vist → … → ferdig
        svar: [], // by seat: 1 (har), 0 (har aldri) or null (not yet)
        siste: null, // the result on the table: { kort, svar, med, har, teller, tilbake, ute }
        borte: [], // seats that left the room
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
      if (!paNett(sp) || sp.ferdig || !t || typeof t !== "object" || !Number.isInteger(sete) || sete < 0 || sete >= sp.antall || borte(sp, sete)) return;
      if (sp.fase === "svar" && Number.isInteger(t.har)) {
        if (t.s !== sp.steg || !inne(sp, sete) || sp.svar[sete] != null || (t.har !== 0 && t.har !== 1)) return;
        sp.svar[sete] = t.har;
        if (alleSvart(sp)) nettAvslor(sp);
      } else if (sp.fase === "svar" && Number.isInteger(t.lukk)) {
        if (t.lukk !== sp.steg || !kanLukkeFra(sp, sete)) return;
        nettAvslor(sp);
      } else if (sp.fase === "svar" && Number.isInteger(t.bytt)) {
        if (t.bytt !== sp.steg || sete !== sp.leder || sp.svar.some((x) => x != null)) return;
        nettNyttKort(sp, true);
      } else if (sp.fase === "fortell" && Number.isInteger(t.god)) {
        // The one who decides: «God historie!» or «Videre». The storyteller: «Pass» – which, like
        // «Videre», ends the story: a decision still on its way when it lands is too late. (On
        // purpose, as before: the storyteller may always pass.)
        const i = sp.historie.i;
        if (t.s !== sp.steg || (t.god !== 0 && t.god !== 1) || (sete !== avgjor(sp) && !(t.god === 0 && sete === i))) return;
        if (t.god === 1) livTilbake(sp, i);
        nettEtterKort(sp, sp.liv[i] === 0 ? [i] : []);
      } else if (sp.fase === "fortell" && Number.isInteger(t.uten)) {
        // On without the one who decides (that phone is away): the life is not given back – unless
        // the decision was on its way and comes after all (below).
        const i = sp.historie.i;
        const hvem = avgjor(sp);
        if (t.uten !== sp.steg || sete === hvem || sete === i) return;
        const uten = { sete: hvem, s: sp.steg, i, erfarne: sp.erfarne.slice(), sisteUte: sp.sisteUte.slice(), slutt: sp.slutt };
        nettEtterKort(sp, sp.liv[i] === 0 ? [i] : []);
        sp.siste.uten = uten;
      } else if (sp.fase === "vist" && Number.isInteger(t.god)) {
        // The decision that was on its way when the others went on without it: it still counts
        // while the card's result is on the table. A good story gives the life back, and whoever
        // it made «Ute!» is in again.
        const u = sp.siste.uten;
        if (!u || t.s !== u.s || sete !== u.sete || (t.god !== 0 && t.god !== 1)) return;
        sp.siste.uten = null;
        if (t.god === 1 && !borte(sp, u.i)) {
          livTilbake(sp, u.i);
          if (sp.siste.ute.includes(u.i)) {
            sp.siste.ute = [];
            sp.sisteUte = u.sisteUte.filter((x) => !borte(sp, x));
            sp.erfarne = u.erfarne.filter((x) => !borte(sp, x));
            sp.slutt = u.slutt || levende(sp).length <= 1;
          }
        }
      } else if (sp.fase === "vist" && Number.isInteger(t.neste)) {
        if (t.neste !== sp.steg) return;
        if (erOver(sp) || (Number.isInteger(okt.n) && okt.n >= NETT_TAK)) nettFerdig(sp);
        else nettNyttKort(sp, false);
      } else if (sp.fase === "vist" && Number.isInteger(t.slutt)) {
        if (t.slutt !== sp.steg || sete !== sp.leder) return;
        nettFerdig(sp);
      } else return;
      if (!okt.gjenspill) tegnes = true;
    },
    // The seat left the room: never waited for again, not ranked, and its answer for this card is
    // not counted. A result already on the table stands. The next seat leads if it led. With one
    // player left with lives the game is over.
    borte(S, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !Number.isInteger(sete) || sete < 0 || sete >= sp.antall || borte(sp, sete)) return;
      sp.borte.push(sete);
      sp.erfarne = sp.erfarne.filter((i) => i !== sete);
      sp.sisteUte = sp.sisteUte.filter((i) => i !== sete);
      if (alle(sp).length < MIN) nettFerdig(sp); // (the room ends the match before this happens)
      else {
        if (sp.leder === sete) sp.leder = forste(sp, sete, (i) => !borte(sp, i) && (sp.fase !== "svar" || inne(sp, i)));
        if (sp.fase === "svar") {
          sp.svar[sete] = null;
          if (levende(sp).length <= 1) nettFerdig(sp);
          else if (alleSvart(sp)) nettAvslor(sp);
        } else if (sp.fase === "fortell" && sp.historie.i === sete) nettEtterKort(sp, []); // nobody to tell the story
        if (!sp.ferdig && sp.fase === "vist" && levende(sp).length <= 1) sp.slutt = true;
      }
      if (!okt.gjenspill) tegnes = true;
    },
    skjerm(S) {
      const sp = S.spill;
      if (!sp || sp.ferdig) return "slutt";
      return sp.fase === "vist" ? "n-vist" : sp.fase === "fortell" ? "n-fortell" : "n-svar";
    },
    // Answering: my turn while I have not, else the first one still to; the one who decides about
    // a story; the leader after a result.
    tur(S) {
      const sp = S.spill;
      // (The kit asks whose turn it is also when the line goes: that is where this phone notices
      // that whatever it had on its way is gone.)
      if (!R.nett.tilkoblet()) linjeBrutt = true;
      if (!paNett(sp) || sp.ferdig) return null;
      if (sp.fase === "vist") return sp.leder;
      if (sp.fase === "fortell") return avgjor(sp);
      if (minOppgave(sp)) return meg();
      for (let k = 0; k < sp.antall; k++) {
        const i = (sp.leder + k) % sp.antall;
        if (!borte(sp, i) && inne(sp, i) && sp.svar[i] == null) return i;
      }
      return null;
    },
    ferdig: (S) => !!S.spill && !!S.spill.ferdig,
    // After every live move, a replay, a move the room dropped, and when the line is back with
    // nothing new: the answer or decision this phone owes (planlegg – dropped when it can no longer
    // count, sent again when the room turned it down or the line was down). Then the screen.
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
    id: "sladrehanken",
    versjon: 1,
    pagar,
    nett: NETT,

    tilstand: () => ({
      antall: R.klamp(R.felles.navn.filter((n) => String(n || "").trim()).length || 4, 2, 20),
      oppsett: { modus: "liv", regel: "auto", pakker: STANDARD.slice() },
      lesere: 0,
      spill: null,
    }),

    // Drop saved settings or games that no longer fit the content, and give games saved by an
    // earlier version what they lack.
    lastet(S) {
      const o = (S.oppsett = Object.assign({ modus: "liv", regel: "auto", pakker: [] }, S.oppsett));
      if (o.modus !== "liv" && o.modus !== "kort") o.modus = "liv";
      if (!REGLER.includes(o.regel)) o.regel = "auto";
      o.pakker = (Array.isArray(o.pakker) ? o.pakker : []).filter((id) => pakke(id) && (!voksen(id) || R.felles.over18));
      if (!o.pakker.length) o.pakker = STANDARD.slice();
      const sp = S.spill;
      const ok =
        sp &&
        (sp.egen === true || ALLE[sp.kort]) &&
        Array.isArray(sp.pakker) &&
        Array.isArray(sp.liv) &&
        sp.liv.length === sp.antall &&
        Array.isArray(sp.valgt) &&
        Array.isArray(sp.uteNr) &&
        Array.isArray(sp.avslort);
      if (!ok) S.spill = null;
      else {
        if (!REGLER.includes(sp.regel)) sp.regel = "siste"; // a game from before the choice existed
        sp.egen = sp.egen === true;
        if (!Number.isInteger(sp.sidenEgen)) sp.sidenEgen = 0;
        if (!iSpill(sp, sp.leser)) sp.leser = 0;
        if (!Array.isArray(sp.historier) || sp.historier.length !== sp.antall) sp.historier = Array(sp.antall).fill(0);
        if (!Array.isArray(sp.erfarne)) sp.erfarne = [];
        if (!Array.isArray(sp.sisteUte)) sp.sisteUte = [];
        if (sp.topp && !(sp.topp.egen || ALLE[sp.topp.k])) sp.topp = null;
        if (sp.angre && !(Array.isArray(sp.angre.liv) && (sp.angre.egen === true || ALLE[sp.angre.kort]))) sp.angre = null;
        if (!["les", "velg", "historie", "ute", "ferdig"].includes(sp.fase)) sp.fase = "les";
        if (sp.fase === "historie" && !(sp.historie && iSpill(sp, sp.historie.i))) sp.fase = "les";
        if (sp.fase !== "historie") sp.historie = null;
      }
      if (!S.spill && ["kort", "ute", "slutt"].includes(S.skjerm)) S.skjerm = "hjem";
    },

    // rusj.no/sladrehanken/#jul opens «Gjør klart» with only the Christmas pack chosen.
    vedHash(S, hash) {
      if (String(hash).trim().toLowerCase() !== "jul" || !pakke("jul") || pagar(S)) return null;
      S.oppsett.pakker = ["jul"];
      return "oppsett";
    },

    // (a getter: in a match on the net the rules are the ones for a phone each)
    get regler() {
      if (R.paNett && R.paNett() === true) {
        const siste = !!R.S && paNett(R.S.spill) && R.S.spill.regel === "siste";
        return {
          intro: R.t("Hvert kort begynner med «Jeg har aldri …». Alle svarer i hemmelighet på sin egen mobil. Har du gjort det likevel, er du avslørt."),
          steg: [
            [R.t("Svar i hemmelighet"), R.t("Les kortet og trykk «Jeg har» eller «Jeg har aldri», og så «Send svaret». Ingen ser svaret ditt før alle har svart.")],
            [R.t("Se hvem som er avslørt"), R.t("Når alle har svart, viser mobilene hvem som har gjort det. De mister et liv.")],
            [
              R.t("Neste kort"),
              siste
                ? R.t("Den som har turen, trykker «Neste kort». Den som går tom for liv, er ute og følger med videre. Den siste med liv igjen vinner.")
                : R.t("Den som har turen, trykker «Neste kort». Når den første går tom for liv, er spillet over – og den med flest liv igjen er uskyldigst."),
            ],
          ],
          tips: [
            R.t("Er du alene om det, må historien fram – fortell der dere prater sammen. En av de andre avgjør om den gir livet tilbake."),
            R.t("Ingen trenger å fortelle mer enn de vil. Det er lov å si pass."),
            R.t("Venter dere på noen? Når minst to har svart, kan dere gå videre uten dem som mangler. Er dere bare to, kan den som har svart, gå videre alene. De som ikke svarte, mister ikke liv."),
            R.t("Forlater noen kampen, spiller dere andre videre så lenge dere er minst to. Er dere bare to, er kampen over for begge."),
            R.t("På nett spiller dere «Fem liv», og kortene kommer alltid fra pakkene."),
            R.t("Pakkene og hvor lenge spillet varer, velger den som lager rommet. Pakkene merket 18+ er bare for voksne."),
            R.t("På nett går svarene gjennom rommet til de andre mobilene, og alle i rommet ser hva du svarte. Rommet slettes senest et døgn etter siste aktivitet."),
          ],
        };
      }
      return {
        intro: R.t("Hvert kort begynner med «Jeg har aldri …». Har du gjort det likevel, er du avslørt – og historien må gjerne fram."),
        steg: [
          [R.t("Les kortet høyt"), R.t("Den som har mobilen, leser hele kortet: «Jeg har aldri …» Så går mobilen videre til nestemann.")],
          [R.t("Avslør dere"), R.t("Trykk på knappen. På «AVSLØR!» rekker alle som HAR gjort det, opp hånda – samtidig.")],
          [R.t("Mist et liv"), R.t("Trykk på alle som rakte opp hånda. De mister et liv. Når den første går tom, er spillet over – og den med flest liv igjen er uskyldigst.")],
        ],
        tips: [
          R.t("Er du alene om det, må historien fram. Er den god, gir gjengen deg livet tilbake."),
          R.t("Ingen trenger å fortelle mer enn de vil. Det er lov å si pass."),
          R.t("Av og til finner dere på resten av setningen selv. Sikt gjerne på noen rundt bordet!"),
          R.t("Vil dere spille til bare én står igjen? Velg det under «Spillet varer til …»."),
          R.t("Velg «Bare kort» hvis dere vil lese og prate uten å telle liv."),
          R.t("Pakkene merket 18+ er bare for voksne. Mobilen spør om alder før dere kan velge dem."),
          ...(R.nett ? [R.t("På nett har alle sin egen mobil: dere svarer i hemmelighet, og mobilene viser hvem som har gjort det.")] : []),
        ],
      };
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis: (S) =>
          R.ui.spillhjem({
            slagordHtml: `${esc(R.t("Les kortet høyt."))}<br><em>${esc(R.t("Har du gjort det, er du avslørt!"))}</em>`,
            knapperHtml: R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst: pagar(S) ? R.t("Fortsett · kort {nr}", { nr: S.spill.nr }) : "",
              ekstraHtml: (R.nett ? R.nett.knapp() : "") + R.ui.lenke(R.t("Slik spiller du"), "regler"),
            }),
            merker: [
              ["2–20", R.t("spillere")],
              [String(ALLE.length), R.t("kort")],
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
          const antallKort = D.pakker.filter((p) => o.pakker.includes(p.id)).reduce((s, p) => s + p.kort.length, 0);
          const regel = regelFor(o, R.klamp(S.antall || 4, 2, 20));
          return `
          <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
          <section class="seksjon">
            <h2>${esc(R.t("Hvordan vil dere spille?"))}</h2>
            ${R.ui.fliser(
              "modus",
              [
                { v: "liv", tittel: R.t("Fem liv"), tekst: R.t("Mist et liv hver gang du er avslørt. Flest liv til slutt vinner."), ikon: "❤️" },
                { v: "kort", tittel: R.t("Bare kort"), tekst: R.t("Les, le og sveip videre. Ingen poeng."), ikon: "🃏" },
              ],
              o.modus,
            )}
          </section>
          ${
            o.modus === "liv"
              ? `<section class="seksjon">
                  <h2>${esc(R.t("Spillet varer til …"))}</h2>
                  ${R.ui.seg("regel", [["forste", R.t("Første er ute")], ["siste", R.t("Én står igjen")]], regel, { etikett: R.t("Spillet varer til") })}
                  <p class="hjelp">${esc(
                    regel === "forste"
                      ? R.t("Ingen blir sittende og se på: Når den første går tom for liv, er det kåring.")
                      : R.t("Den som går tom for liv, er ute. Den siste med liv igjen vinner."),
                  )}</p>
                </section>`
              : ""
          }
          <section class="seksjon">
            <div class="seksjon-hode"><h2>${esc(R.t("Velg pakker"))}</h2><span class="tall">${esc(R.t("{n} kort", { n: antallKort }))}</span></div>
            ${R.ui.fliser(
              "pakke",
              PAKKER.map((p) => ({ v: p.id, tittel: p.navn, tekst: `${p.tekst} · ${p.kort.length}`, ikon: p.ikon })),
              o.pakker,
            )}
          </section>
          ${o.modus === "liv" ? R.ui.spillere({ min: 2, max: 20, hjelp: R.t("Alle starter med fem liv.") }) : ""}
          ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start", { av: !o.pakker.length }))}`;
        },
      },

      kort: {
        tittel: (S) => R.t("Kort {nr}", { nr: S.spill.nr }),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          if (sp.fase === "historie") return historien(S);
          const tittel = `<h1 class="vh" id="skjerm-tittel">${esc(R.t("Kort {nr}: {kort}", { nr: sp.nr, kort: kortSetning(sp) }))}</h1>`;
          if (sp.modus === "kort") {
            return `
              ${tittel}
              ${kortet(S, false)}
              <p class="sladre-hint"><span aria-hidden="true">✋</span> ${esc(R.t("Har du gjort det? Rekk opp hånda!"))}</p>
              ${R.ui.dokk(R.ui.knapp(R.t("Neste kort"), "neste", { variant: "stor" }), R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
          }
          if (sp.fase !== "velg") {
            return `
              ${tittel}
              ${kortet(S, false)}
              <div class="sladre-under">
                <p class="sladre-leser">${R.avatar(sp.leser)}<span>${esc(R.t("Leser:"))} <b>${esc(R.navn(sp.leser))}</b></span></p>
                <p class="sladre-hint"><span aria-hidden="true">✋</span> ${esc(R.t("Har du gjort det? Rekk opp hånda på «AVSLØR!»"))}</p>
              </div>
              ${R.ui.dokk(
                R.ui.knapp(R.t("3 · 2 · 1 – Avslør!"), "avslor-na", { variant: "stor", ikon: "✋" }),
                R.ui.lenkerad(angreLenke(sp), R.ui.lenke(R.t("Hopp over kortet"), "neste"), R.ui.lenke(R.t("Avslutt"), "avslutt")),
              )}`;
          }
          return `
            <h1 class="vh">${esc(R.t("Kort {nr}: hvem har gjort det?", { nr: sp.nr }))}</h1>
            ${kortet(S, true)}
            <section class="seksjon sladre-velg">
              <div class="seksjon-hode"><h2 id="skjerm-tittel">${esc(R.t("Hvem har gjort det?"))}</h2><span class="tall">${esc(R.t("{n} avslørt", { n: sp.valgt.length }))}</span></div>
              <p class="sladre-hjelp">${esc(R.t("Trykk på alle som rakte opp hånda."))}</p>
              ${velgere(sp)}
              ${sp.valgt.length > 1 ? `<p class="sladre-prat"><span aria-hidden="true">💬</span> ${esc(R.t("Hvem har den beste historien?"))}</p>` : ""}
              ${uteRad(sp)}
            </section>
            ${R.ui.dokk(R.ui.knapp(knappTekst(sp), "ferdig", { variant: sp.valgt.length ? "" : "mynte", av: opptatt }), R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
        },
        inn() {
          R.holdVaken();
        },
      },

      // On the net: the card, and my answer on my own phone. Nobody else's answer is on the page.
      "n-svar": {
        tittel: (S) => R.t("Kort {nr}", { nr: S.spill.nr }),
        tilbake: "hjem",
        vis(S) {
          vistFase = fasenokkel(S.spill);
          return nettSvar(S);
        },
        inn: () => R.holdVaken(),
      },

      // On the net: one player alone in having done it – the story, and one of the others decides.
      "n-fortell": {
        tittel: (S) => R.t("Kort {nr}", { nr: S.spill.nr }),
        tilbake: "hjem",
        vis(S) {
          vistFase = fasenokkel(S.spill);
          return nettFortell(S);
        },
        inn: () => R.holdVaken(),
      },

      // On the net: who has done it, and what the card cost.
      "n-vist": {
        tittel: (S) => R.t("Kort {nr}", { nr: S.spill.nr }),
        tilbake: "hjem",
        vis(S) {
          vistFase = fasenokkel(S.spill);
          return nettVist(S);
        },
        inn: () => R.holdVaken(),
      },

      ute: {
        tittel: R.t("Avslørt!"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const ute = sp.sisteUte.length ? sp.sisteUte : rangering(sp).slice(-1);
          const forst = sp.erfarne.length && sp.erfarne.every((i) => ute.includes(i)) && ute.every((i) => sp.erfarne.includes(i));
          const mange = ute.length > 1;
          const igjen = levende(sp);
          const over = sp.slutt || igjen.length <= 1; // the crowning is next
          const forsteUte = sp.regel === "forste";
          return `
            <div class="banner rosa sladre-ute">
              <div class="sladre-ute-figurer">${ute.map((i) => R.avatar(i, mange ? "stor" : "gigant")).join("")}</div>
              <p class="etikett">${esc(forsteUte ? (mange ? R.t("Tomme for liv – samtidig") : R.t("Første tom for liv")) : mange ? R.t("Avslørt og ute – alle sammen") : R.t("Avslørt og ute"))}</p>
              <h1 id="skjerm-tittel">${ute.length > 3 ? esc(R.t("{n} på én gang", { n: ute.length })) : esc(navneliste(ute))}</h1>
              <div class="stempel-sted"><span class="stempel">${esc(R.t("Ute!"))}</span></div>
              <p class="ingress">${esc(
                ute.length > 3
                  ? R.t("{navn} gikk tom for liv på samme kort.", { navn: navneliste(ute) })
                  : mange
                    ? R.t("Tomt for liv på samme kort. Det er mye å fortelle!")
                    : R.t("Har gjort {n} av {alle} ting. Det er mye å fortelle!", { n: sp.avslort[ute[0]], alle: sp.spilt }),
              )}</p>
            </div>
            ${
              forst
                ? `<div class="papirboks sladre-tittel">
                    <span class="sladre-tittel-ikon" aria-hidden="true">😎</span>
                    <div><p class="etikett">${esc(R.t("Ny tittel"))}</p><p class="sladre-tittel-navn">${esc(R.t("Mest erfaren"))}</p><p>${esc(mange ? R.t("Først ute – de har levd et spennende liv.") : R.t("Først ute – har levd et spennende liv."))}</p></div>
                  </div>`
                : ""
            }
            ${
              !over
                ? `<section class="seksjon"><div class="seksjon-hode"><h2>${esc(R.t("Fortsatt med"))}</h2><span class="tall">${esc(R.t("{n} igjen", { n: igjen.length }))}</span></div>${stilling(sp)}</section>`
                : `<p class="ingress midt">${esc(forsteUte && igjen.length > 1 ? R.t("Dermed er spillet over. Hvem er uskyldigst?") : R.t("Bare én er igjen …"))}</p>`
            }
            ${R.ui.dokk(R.ui.knapp(over ? R.t("Til kåringen") : R.t("Neste kort"), "videre"), R.ui.lenkerad(angreLenke(sp), over ? "" : R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
        },
        inn() {
          // A drum roll for the title «Mest erfaren» — never a boo: the player was honest.
          R.lyd.trommevirvel(0.4);
          R.vibrer([80, 60, 180]);
        },
      },

      slutt: {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis(S) {
          const sp = S.spill;
          // (On the net: «Ny kamp» and «Forlat» from the kit, no sharing – the result carries the
          // others' nicknames – and no other games to go to.)
          const nett = paNett(sp);
          if (nett) vistFase = fasenokkel(sp);
          const { rang, vinnere, erfarne, fortellere, flest } = kaaring(sp);
          const v = vinnere[0];
          const delt = vinnere.length > 1;
          const x = sp.avslort[v];
          const linje = delt
            ? R.t("Like mange liv igjen. Like uskyldige – eller like flinke til å lyve?")
            : x === 0
              ? R.t("Ikke avslørt én eneste gang på {n} kort. Engel – eller bare flink til å lyve?", { n: sp.spilt })
              : R.t("Avslørt bare {ganger} på {n} kort. Mistenkelig uskyldig!", { ganger: ganger(x), n: sp.spilt });
          const plass = plasser(sp, rang);
          const rader = rang
            .map((i) => {
              const hoyre = inne(sp, i) ? hjerter(sp.liv[i]) : `<span class="sladre-ute-merke">${esc(sp.regel === "forste" ? R.t("Tom for liv") : R.t("Ute på kort {nr}", { nr: sp.uteNr[i] }))}</span>`;
              return `<li class="${plass[i] === 1 ? "leder" : ""}"><span class="plass-nr">${plass[i]}</span>${R.avatar(i)}<span class="navn">${esc(R.navn(i))}</span>${hoyre}</li>`;
            })
            .join("");
          const tittelboks = (ikon, etikett, hvem, tekst) => `<div class="papirboks sladre-tittel">
              <span class="sladre-tittel-ikon" aria-hidden="true">${ikon}</span>
              <div><p class="etikett">${esc(etikett)}</p><p class="sladre-tittel-navn">${hvem.length > 3 ? esc(R.t("{n} spillere", { n: hvem.length })) : esc(navneliste(hvem))}</p><p>${esc(tekst)}</p></div>
            </div>`;
          return `
            ${R.ui.banner({
              klasse: `aksent${delt ? " sladre-delt" : ""}`,
              etikett: delt ? R.t("Delt seier – uskyldigst") : R.t("Uskyldigst 😇"),
              tittel: vinnere.length > 3 ? R.t("{n} spillere vinner!", { n: vinnere.length }) : R.t("{navn} vinner!|{navn} vinner!", { navn: navneliste(vinnere), n: vinnere.length }),
              tekst: linje,
            })}
            ${erfarne.length ? tittelboks("😎", R.t("Mest erfaren"), erfarne, sp.erfarne.length ? R.t("Først ute. Her er det mange historier å hente!") : R.t("Avslørt flest ganger. Her er det mange historier å hente!")) : ""}
            ${fortellere.length ? tittelboks("🎤", R.t("Beste forteller"), fortellere, flest === 1 ? R.t("Fikk livet tilbake for en god historie.") : R.t("Fikk livet tilbake for {n} gode historier.", { n: flest })) : ""}
            ${
              harTopp(sp)
                ? `<div class="papirboks sladre-topp">
                    <p class="etikett">${esc(R.t("Kortet som avslørte flest"))}</p>
                    <p class="sladre-topp-tekst">${esc(toppTekst(sp))}</p>
                    <p>${esc(R.t("{n} av {alle} hadde gjort det.", { n: sp.topp.n, alle: sp.topp.av }))}</p>
                  </div>`
                : ""
            }
            <section class="seksjon">
              <h2>${esc(R.t("Resultatliste"))}</h2>
              <ol class="poengliste sladre-rang">${rader}</ol>
              ${nett ? "" : R.ui.knapp2(R.t("Del kåringen"), "del")}
            </section>
            ${nett ? "" : R.ui.flereSpill({ antall: sp.antall })}
            ${nett ? R.nett.sluttDokk() : R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
        },
        inn(S) {
          if (paNett(S.spill)) {
            R.slippVaken();
            if (!feire) return; // back on the screen, or after a reload: the party was held already
            feire = false;
          }
          R.lyd.fanfare();
          R.konfetti();
        },
      },
    },

    handlinger: (H = {
      // ----- On the net -----
      // Tap an answer: marked on this phone only. Nothing is sent before «Send svaret».
      "n-merk"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        const v = el.dataset.v === "1" ? 1 : el.dataset.v === "0" ? 0 : -1;
        if (!oppgave || skyldig(sp) || v < 0) return;
        merket = { nokkel: oppgave, v: merket.nokkel === oppgave && merket.v === v ? -1 : v };
        R.vis();
      },
      // «Send svaret»: from now on this phone owes the room that answer, and sends it again by itself
      // until it is in the list (planlegg). There is nothing to tap meanwhile.
      "n-send"(el, e, S) {
        const sp = S.spill;
        const oppgave = minOppgave(sp);
        if (!oppgave || skyldig(sp) || merket.nokkel !== oppgave || merket.v < 0) return;
        glemSkyld();
        skylder = { nokkel: oppgave, t: { har: merket.v, s: sp.steg } };
        sendtVed = -1;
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
      // The story: «God historie! +1 liv» or «Videre» from the one who decides – owed until it is in
      // the list –, «Pass» from the storyteller.
      "n-god"(el, e, S) {
        const sp = S.spill;
        const god = el.dataset.v === "1" ? 1 : 0;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "fortell" || !alle(sp).includes(meg())) return;
        const oppgave = minAvgjorelse(sp);
        if (oppgave) {
          if (skyldig(sp)) return;
          glemSkyld();
          skylder = { nokkel: oppgave, t: { god, s: sp.steg } };
          sendtVed = -1;
          sendNa();
          R.vis();
        } else if (god === 0 && meg() === sp.historie.i && !R.nett.venter()) R.nett.send({ god, s: sp.steg });
      },
      // «Gå videre uten …» from the story: the others, once it has appeared (the one who decides is away).
      "n-uten"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "fortell" || !alle(sp).includes(meg()) || R.nett.venter()) return;
        if (meg() === avgjor(sp) || meg() === sp.historie.i || !lenge(sp)) return;
        R.nett.send({ uten: sp.steg });
      },
      // «Neste kort» from the leader – or «Gå videre uten …» from the others, once it has appeared.
      "n-neste"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "vist" || !alle(sp).includes(meg()) || R.nett.venter()) return;
        if (meg() === sp.leder ? !ventAvgjor(sp) : lenge(sp)) R.nett.send({ neste: sp.steg });
      },
      // The leader ends the match before anyone is out: straight to «Kåringen» on every phone.
      async "n-slutt"(el, e, S) {
        const sp = S.spill;
        if (!paNett(sp) || sp.ferdig || sp.fase !== "vist" || meg() !== sp.leder || ventAvgjor(sp)) return;
        const steg = sp.steg;
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere går rett til kåringen. Den med flest liv igjen er uskyldigst."), R.t("Til kåringen"), R.t("Spill videre"));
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
        if (!pagar(S)) return;
        R.holdVaken();
        R.gaTil(S.spill.fase === "ute" ? "ute" : "kort");
      },
      modus(el, e, S) {
        S.oppsett.modus = el.dataset.v === "kort" ? "kort" : "liv";
        R.vis();
      },
      regel(el, e, S) {
        S.oppsett.regel = el.dataset.v === "siste" ? "siste" : "forste";
        R.vis();
      },
      async pakke(el, e, S) {
        const id = el.dataset.v;
        if (!pakke(id)) return;
        const liste = S.oppsett.pakker;
        if (liste.includes(id)) {
          S.oppsett.pakker = liste.filter((x) => x !== id);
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
      start(el, e, S) {
        const o = S.oppsett;
        if (!o.pakker.length) return;
        nyttSpill(S);
        const sp = S.spill;
        R.statistikk("start", { modus: sp.modus, regel: sp.modus === "liv" ? sp.regel : "", spillere: sp.modus === "liv" ? sp.antall : 0, pakker: o.pakker.length, jul: o.pakker.includes("jul") });
        R.holdVaken();
        R.gaTil("kort");
      },
      // Next card ("Bare kort") or skip this one ("Fem liv"). Also called by swiping the card.
      async neste(el, e, S) {
        if (opptatt || !pagar(S) || S.spill.fase !== "les") return;
        S.spill.angre = null;
        const fortsatt = R.vakt();
        if (!(el && el.classList && el.classList.contains("storkort"))) await R.kastKort(-1);
        if (!fortsatt()) return;
        nyttKort(S, S.spill.modus === "liv");
        R.vis();
        window.scrollTo(0, 0);
        siKort(S);
      },
      async "avslor-na"(el, e, S) {
        if (opptatt || !pagar(S) || S.spill.modus !== "liv" || S.spill.fase !== "les") return;
        S.spill.angre = null;
        opptatt = true;
        let ferdigTelt = false;
        try {
          ferdigTelt = await R.nedtelling(["3", "2", "1", R.t("AVSLØR!")], 650);
        } finally {
          opptatt = false;
        }
        if (!ferdigTelt) return;
        R.lyd.pek();
        R.vibrer([60, 40, 120]);
        S.spill.fase = "velg";
        S.spill.valgt = [];
        R.vis();
        R.si(R.t("Hvem har gjort det? Trykk på alle som rakte opp hånda."));
        const h = R.$("#skjerm-tittel");
        if (h) h.scrollIntoView({ behavior: R.rolig() ? "auto" : "smooth", block: "start" });
      },
      avslor(el, e, S) {
        if (opptatt) return;
        const sp = S.spill;
        if (!sp || sp.fase !== "velg") return;
        const i = Number(el.dataset.v);
        if (!iSpill(sp, i) || !inne(sp, i)) return;
        const pa = sp.valgt.includes(i);
        sp.valgt = pa ? sp.valgt.filter((x) => x !== i) : [...sp.valgt, i];
        if (pa) R.lyd.klikk();
        else {
          R.lyd.pop();
          R.vibrer(15);
        }
        R.vis();
      },
      async ferdig(el, e, S) {
        if (opptatt) return;
        const sp = S.spill;
        if (!sp || sp.fase !== "velg") return;
        const valgt = sp.valgt.filter((i) => inne(sp, i));
        const igjenFor = levende(sp);
        if (!valgt.length) {
          sp.spilt += 1;
          R.lyd.riktig();
          R.toast(R.t("Uskyldige, alle sammen!"));
          nyttKort(S);
          R.vis();
          window.scrollTo(0, 0);
          siKort(S);
          return;
        }
        const blirUte = valgt.filter((i) => sp.liv[i] === 1);
        // Show the hearts breaking before anything is saved (a reload now just shows the choice again).
        const fortsatt = R.vakt();
        opptatt = true;
        knekker = new Set(valgt);
        R.vis();
        R.lyd.tone(520, 0, 0.12, "triangle", 0.16, 300);
        R.lyd.tone(300, 0.12, 0.22, "triangle", 0.14, 160);
        R.vibrer([40, 30, 60]);
        await R.vent(R.rolig() ? 150 : 820);
        knekker = null;
        opptatt = false;
        // Left the screen meanwhile (back button): nothing is changed, the choice is still there.
        if (!fortsatt()) return;
        if (blirUte.length === igjenFor.length) {
          // Everyone left would be out at once: this card doesn't count.
          R.toast(R.t("Alle ville røket ut samtidig – kortet teller ikke!"));
          nyttKort(S, true);
          R.vis();
          window.scrollTo(0, 0);
          siKort(S);
          return;
        }
        sp.angre = {
          kort: sp.kort,
          egen: sp.egen,
          nr: sp.nr,
          leser: sp.leser,
          sidenEgen: sp.sidenEgen,
          valgt: valgt.slice(),
          liv: sp.liv.slice(),
          avslort: sp.avslort.slice(),
          uteNr: sp.uteNr.slice(),
          historier: sp.historier.slice(),
          erfarne: sp.erfarne.slice(),
          spilt: sp.spilt,
          topp: sp.topp,
        };
        sp.spilt += 1;
        valgt.forEach((i) => {
          sp.liv[i] -= 1;
          sp.avslort[i] += 1;
          if (sp.liv[i] === 0) sp.uteNr[i] = sp.nr;
        });
        if (!sp.topp || valgt.length > sp.topp.n) sp.topp = { k: sp.egen ? -1 : sp.kort, egen: sp.egen, n: valgt.length, av: igjenFor.length };
        if (valgt.length === 1) {
          // Alone in having done it: the story first. A good one gives the life back — also the last one.
          sp.fase = "historie";
          sp.historie = { i: valgt[0] };
          R.gaTil("kort");
          R.lyd.pling();
          R.si(R.t("{navn} er alene om det og mistet et liv. Fortell! En god historie gir livet tilbake.", { navn: R.navn(valgt[0]) }));
          return;
        }
        etterKort(S, blirUte, R.t("{n} mistet et liv", { n: valgt.length }));
      },
      // The table liked the story: the life comes back (and a player on zero is in again).
      "historie-god"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "historie" || !sp.historie) return;
        const i = sp.historie.i;
        sp.liv[i] = Math.min(LIV, sp.liv[i] + 1);
        sp.uteNr[i] = 0;
        sp.historier[i] += 1;
        R.lyd.riktig();
        R.vibrer(30);
        etterKort(S, [], R.t("{navn} fikk livet tilbake", { navn: R.navn(i) }));
      },
      // No story (or not this time): on to the next card — or out, if that was the last life.
      "historie-videre"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "historie" || !sp.historie) return;
        const i = sp.historie.i;
        etterKort(S, sp.liv[i] === 0 ? [i] : []);
      },
      // Take back the last card: lives, stories and titles are as before, and the card comes back
      // to «Hvem har gjort det?» with the same choice.
      angre(el, e, S) {
        const sp = S.spill;
        const a = sp && sp.angre;
        if (!a || opptatt || !pagar(S)) return;
        Object.assign(sp, {
          kort: a.kort,
          egen: a.egen === true,
          nr: a.nr,
          valgt: a.valgt,
          liv: a.liv,
          avslort: a.avslort,
          uteNr: a.uteNr,
          erfarne: a.erfarne,
          spilt: a.spilt,
          topp: a.topp,
        });
        if (iSpill(sp, a.leser)) sp.leser = a.leser;
        if (Number.isInteger(a.sidenEgen)) sp.sidenEgen = a.sidenEgen;
        if (Array.isArray(a.historier) && a.historier.length === sp.antall) sp.historier = a.historier;
        sp.sisteUte = [];
        sp.slutt = false;
        sp.historie = null;
        sp.fase = "velg";
        sp.angre = null;
        R.lyd.snu();
        R.gaTil("kort");
        R.toast(R.t("Angret – velg på nytt"));
      },
      // From the knock-out screen: the next card, or the crowning when the game is over.
      videre(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.fase !== "ute") return;
        if (sp.slutt || levende(sp).length <= 1) return tilSlutt(S);
        sp.sisteUte = [];
        sp.angre = null;
        nyttKort(S);
        R.gaTil("kort");
        siKort(S);
      },
      // «Avslutt»: with lives at stake straight to the crowning (the sheet says so), otherwise home.
      async avslutt(el, e, S) {
        const sp = S.spill;
        if (!pagar(S)) return;
        const fortsatt = R.vakt();
        const medKaaring = sp.modus === "liv" && sp.spilt > 0;
        const ja = await R.bekreft(R.t("Avslutte spillet?"), medKaaring ? R.t("Dere går rett til kåringen. Den med flest liv igjen er uskyldigst.") : R.t("Dere kan alltid starte et nytt."), R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || !pagar(S)) return;
        if (medKaaring) {
          // A player in the spotlight on zero lives never got the story: out, as «Videre» would say.
          if (sp.fase === "historie" && sp.historie && sp.liv[sp.historie.i] === 0 && !sp.erfarne.length) sp.erfarne = [sp.historie.i];
          return tilSlutt(S, true);
        }
        R.statistikk("ferdig", { modus: sp.modus, regel: "", spillere: 0, kort: Math.max(0, sp.nr - 1), historier: 0, tidlig: true });
        S.spill = null;
        R.slippVaken();
        R.gaTil("hjem");
      },
      // The crowning as text, for the group chat.
      del(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.modus !== "liv" || sp.fase !== "ferdig") return;
        const { vinnere, erfarne, fortellere } = kaaring(sp);
        const navn = (liste) => (liste.length > 3 ? R.t("{n} spillere", { n: liste.length }) : navneliste(liste));
        const deler = [R.t("{navn} er uskyldigst 😇|{navn} er uskyldigst 😇", { navn: navn(vinnere), n: vinnere.length })];
        if (erfarne.length) deler.push(R.t("{navn} er mest erfaren 😎|{navn} er mest erfaren 😎", { navn: navn(erfarne), n: erfarne.length }));
        if (fortellere.length) deler.push(R.t("{navn} er beste forteller 🎤|{navn} er beste forteller 🎤", { navn: navn(fortellere), n: fortellere.length }));
        let tekst = R.t("Kåringen i {spill}: {deler}.", { spill: R.app.navn, deler: R.ramsOpp(deler) });
        if (harTopp(sp)) tekst += " " + (sp.topp.egen ? R.t("Kortet som avslørte flest, fant vi på selv.") : R.t("Kortet som avslørte flest: «{kort}».", { kort: `${D.prefiks.replace(" …", "")} ${setning(ALLE[sp.topp.k].t).replace(/[.]$/, "")}` }));
        R.del(R.app.navn, tekst, location.origin + R.forside + ((R.sprak !== "nb" && window.RUSJ_SPILL && window.RUSJ_SPILL.slug) || "sladrehanken") + "/");
      },
      // Play again with the same mode as the game that just ended.
      igjen(el, e, S) {
        if (S.spill) S.oppsett.modus = S.spill.modus;
        H.start(el, e, S);
      },
    }),
  });
})();
