/* Bingoballen — "Festbingo". Two kinds of bingo, every player with a card on their own phone:
   - Tallbingo (75 balls): the host phone draws the balls; each phone gets its own 5×5 card made
     from the join code and a random four-digit card number, and the host checks a «BINGO!» by
     typing that number (the host's phone can rebuild any card from the code).
   - Festbingo: 4×4 cards of party moments for a theme (julebord, bryllup, 17. mai …); mark what
     happens, and the first full row wins.
   A card is fixed to the phone as soon as it is shown – also after leaving and joining again with
   the same code – so nobody can shop around for a better card. Nothing is sent anywhere.
   On the net (the NETT block below) number bingo has the room as its caller: the balls and every
   phone's card come from the room's seed, and a «BINGO!» is checked by every phone. */
(function () {
  "use strict";

  const R = window.Rusj;
  const D = window.RUSJ_DATA;
  const esc = R.esc;
  let H; // the actions, so one action can reuse another

  // The "install as an app" tip at a calm moment – only if the player is still on this screen.
  // (The kit shows it after R.kveld.registrer; games without an evening score call it here.)
  function visTipsSnart() {
    const fortsatt = R.vakt();
    setTimeout(() => fortsatt() && R.visInstallTips(), 2500);
  }

  const TEMAER = D.temaer;
  const tema = (id) => TEMAER.find((t) => t.id === id) || TEMAER[0];
  const BOKSTAVER = ["B", "I", "N", "G", "O"];
  const BALLER = 75;
  const AUTO_SEK = 10;
  const range = (n) => Array.from({ length: n }, (_, i) => i);
  const bokstav = (x) => BOKSTAVER[Math.floor((x - 1) / 15)];
  // Every text goes through R.t (rusj/SPRAK.md): the key is the Norwegian text.
  const MAAL = {
    rekke: { navn: R.t("Én rekke"), kort: R.t("én rekke") },
    to: { navn: R.t("To rekker"), kort: R.t("to rekker") },
    full: { navn: R.t("Fullt brett"), kort: R.t("fullt brett") },
  };
  const NESTE_MAAL = { rekke: "to", to: "full", full: null };

  // ---------- Cards ----------

  // A 75-ball card: column B has 1–15, I 16–30, N 31–45, G 46–60, O 61–75, sorted top to bottom;
  // the centre is free (0). Cells row by row.
  function tallbrett(fro, nr) {
    const t = R.rng(R.hash("tall:" + fro + ":" + nr));
    const kolonner = BOKSTAVER.map((_, k) =>
      R.stokk(
        range(15).map((i) => k * 15 + i + 1),
        t,
      )
        .slice(0, 5)
        .sort((a, b) => a - b),
    );
    const celler = [];
    for (let r = 0; r < 5; r++) for (let k = 0; k < 5; k++) celler.push(r === 2 && k === 2 ? 0 : kolonner[k][r]);
    return celler;
  }

  // A party card: 16 different moments of the theme.
  function festbrett(fro, temaId, nr) {
    const t = R.rng(R.hash("fest:" + fro + ":" + temaId + ":" + nr));
    return R.stokk(range(tema(temaId).oyeblikk.length), t).slice(0, 16);
  }

  function lagLinjer(n) {
    const l = [];
    for (let r = 0; r < n; r++) l.push(range(n).map((k) => r * n + k));
    for (let k = 0; k < n; k++) l.push(range(n).map((r) => r * n + k));
    l.push(range(n).map((i) => i * n + i));
    l.push(range(n).map((i) => i * n + (n - 1 - i)));
    return l;
  }
  const LINJER = { 4: lagLinjer(4), 5: lagLinjer(5) };
  const hele = (merket, n) => LINJER[n].filter((l) => l.every((i) => merket.has(i)));

  // The host's check of a number card against the balls drawn so far.
  function sjekkBrett(fro, nr, trukket) {
    const celler = tallbrett(fro, nr);
    const sett = new Set(trukket);
    const merket = new Set();
    celler.forEach((x, i) => {
      if (x === 0 || sett.has(x)) merket.add(i);
    });
    const linjer = hele(merket, 5);
    return { celler, merket, linjer, full: merket.size === 25 };
  }
  const oppfyller = (res, maal) => (maal === "full" ? res.full : res.linjer.length >= (maal === "to" ? 2 : 1));

  // ---------- Join codes ----------
  // kind (1 bit) | theme (3) | seed (24), plus two check symbols → 8 characters.
  // Party bingo is salted with the moments, so a phone with other content rejects the code instead
  // of showing other cards. Number bingo has its own salt: its cards never depend on the themes,
  // so a corrected moment must not break a number game between two versions of the site.
  const BREDDER = [1, 3, 24];
  const SJEKK = 2;
  const SALT_TALL = "bingoballen:tall:1";
  const SALT_FEST = "bingoballen:fest:1:" + R.hash(JSON.stringify(TEMAER));
  const KODELENGDE = R.kode.lengde(BREDDER, SJEKK);

  const lagKode = (o) =>
    o.modus === "fest"
      ? R.kode.lag([1, Math.max(0, TEMAER.findIndex((t) => t.id === o.tema)), o.fro], BREDDER, SALT_FEST, SJEKK)
      : R.kode.lag([0, 0, o.fro], BREDDER, SALT_TALL, SJEKK);
  function lesKode(tekst) {
    const tall = R.kode.les(tekst, BREDDER, SALT_TALL, SJEKK);
    if (tall && tall[0] === 0) return { kode: R.kode.normaliser(tekst), modus: "tall", tema: TEMAER[0].id, fro: tall[2] };
    const fest = R.kode.les(tekst, BREDDER, SALT_FEST, SJEKK);
    if (fest && fest[0] === 1 && fest[1] < TEMAER.length) return { kode: R.kode.normaliser(tekst), modus: "fest", tema: TEMAER[fest[1]].id, fro: fest[2] };
    return null;
  }

  function kodeFeil(tekst) {
    const kode = R.kode.normaliser(tekst);
    if (!kode) return R.t("Skriv inn koden først.");
    if (kode.length !== KODELENGDE) return R.t("Koden har {n} tegn – du har skrevet {antall}.", { n: KODELENGDE, antall: kode.length });
    return R.t("Koden stemmer ikke. Sjekk at den er skrevet riktig.");
  }

  // Six digits: with 40 players the chance of two equal cards is about 1 in 1100.
  const NR_MIN = 100000;
  const NR_MAKS = 999999;
  const nyttNr = () => NR_MIN + (R.nyttFro() % (NR_MAKS - NR_MIN + 1));
  const laastNr = (S, kode) => (S.laste && Number.isInteger(S.laste[kode]) ? S.laste[kode] : null);

  // A card for this phone. The number is locked to the code at once: the card is shown right away.
  function nyGjest(S, o) {
    const gammel = S.gjest && S.gjest.kode === o.kode ? S.gjest : null;
    const nr = laastNr(S, o.kode) != null ? laastNr(S, o.kode) : gammel ? gammel.nr : nyttNr();
    S.laste = S.laste || {};
    S.laste[o.kode] = nr;
    const keys = Object.keys(S.laste);
    if (keys.length > 30) delete S.laste[keys[0]];
    return {
      kode: o.kode,
      modus: o.modus,
      tema: o.tema,
      fro: o.fro,
      nr,
      merket: gammel && gammel.nr === nr ? gammel.merket : o.modus === "tall" ? [12] : [],
      feiret: gammel && gammel.nr === nr ? gammel.feiret : 0,
    };
  }

  // ---------- Small building blocks ----------

  function ballHtml(x, klasse) {
    const b = bokstav(x);
    return `<span class="bb-ball b-${b} ${klasse || ""}" aria-hidden="true"><span class="bb-ball-indre"><small>${b}</small><b>${x}</b></span></span>`;
  }

  function piller(liste) {
    return `<div class="bb-piller">${liste.filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join("")}</div>`;
  }

  const typeTekst = (o) => (o.modus === "tall" ? `🎱 ${R.t("Tallbingo")}` : `${tema(o.tema).ikon} ${tema(o.tema).navn}`);

  const trukketListe = (sp) => sp.rekke.slice(0, sp.trukket);

  function tavla(sp, o = {}) {
    const sett = new Set(trukketListe(sp));
    const siste = sp.trukket ? sp.rekke[sp.trukket - 1] : null;
    return `<div class="bb-tavla" role="img" aria-label="${esc(R.t("{n} av {alle} baller er trukket", { n: sp.trukket, alle: BALLER }))}">${BOKSTAVER.map(
      (b, k) =>
        `<span class="bb-tavla-b b-${b}">${b}</span>${range(15)
          .map((i) => {
            const x = k * 15 + i + 1;
            return `<span class="bb-t${sett.has(x) ? " pa" : ""}${x === siste && !o.utenSiste ? " ny" : ""}">${x}</span>`;
          })
          .join("")}`,
    ).join("")}</div>`;
  }

  // One card as a grid. o: { celler | oyeblikk, merket: Set, linjer, knapper, sjekk (host view) }
  function brettHtml(g, o = {}) {
    const merket = o.merket || new Set(g.merket);
    const n = g.modus === "tall" ? 5 : 4;
    const iLinje = new Set((o.linjer || hele(merket, n)).flat());
    if (g.modus === "tall") {
      const celler = o.celler || tallbrett(g.fro, g.nr);
      const rader = celler
        .map((x, i) => {
          const pa = merket.has(i);
          const klasse = `bb-rute${pa ? " merket" : ""}${iLinje.has(i) ? " linje" : ""}${o.sist === i ? " ny" : ""}`;
          if (x === 0) return `<span class="${klasse} fri" aria-label="${esc(R.t("Fri rute"))}">★</span>`;
          if (!o.knapper) return `<span class="${klasse}" aria-label="${bokstav(x)} ${x}${pa ? ", " + esc(R.t("trukket")) : ""}">${x}</span>`;
          return `<button class="${klasse}" data-h="merk" data-v="${i}" aria-pressed="${pa}" aria-label="${bokstav(x)} ${x}">${x}</button>`;
        })
        .join("");
      return `<div class="bb-brett fem${o.liten ? " liten" : ""}" role="group" aria-label="${esc(g.nett ? R.t("Bingobrettet til {navn}", { navn: R.navn(g.nr) }) : R.t("Bingobrett {nr}", { nr: g.nr }))}">${BOKSTAVER.map((b) => `<span class="bb-hode b-${b}" aria-hidden="true">${b}</span>`).join("")}${rader}</div>`;
    }
    const T = tema(g.tema);
    const celler = festbrett(g.fro, g.tema, g.nr);
    const ruter = celler
      .map((m, i) => {
        const [ikon, tekst] = T.oyeblikk[m];
        const pa = merket.has(i);
        const klasse = `bb-rute fest${pa ? " merket" : ""}${iLinje.has(i) ? " linje" : ""}${o.sist === i ? " ny" : ""}`;
        return `<button class="${klasse}" data-h="merk" data-v="${i}" aria-pressed="${pa}"><span class="bb-ikon" aria-hidden="true">${esc(ikon)}</span><span class="bb-tekst">${esc(tekst)}</span></button>`;
      })
      .join("");
    return `<div class="bb-brett fire" role="group" aria-label="${esc(R.t("Festbingo: {tema}, brett {nr}", { tema: T.navn, nr: g.nr }))}">${ruter}</div>`;
  }

  const gjestLinjer = (g) => hele(new Set(g.merket), g.modus === "tall" ? 5 : 4);

  // ---------- The draw (host, number bingo) ----------

  let autoTimer = null;
  const stoppAuto = () => {
    clearTimeout(autoTimer);
    autoTimer = null;
  };

  function planleggAuto(S) {
    stoppAuto();
    const sp = S.spill;
    if (!sp || !sp.auto || S.skjerm !== "trekk" || sp.trukket >= BALLER) return;
    const fortsatt = R.vakt();
    const bar = R.$(".bb-auto-bar i");
    if (bar && !R.rolig()) {
      bar.style.transition = "none";
      bar.style.transform = "scaleX(0)";
      void bar.offsetWidth;
      bar.style.transition = `transform ${AUTO_SEK}s linear`;
      bar.style.transform = "scaleX(1)";
    }
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (fortsatt() && S.spill === sp && sp.auto) trekkBall(S);
    }, AUTO_SEK * 1000);
  }

  function rulleLyd() {
    const L = R.lyd;
    [0, 0.07, 0.15, 0.24, 0.34].forEach((t, i) => L.stoy(t, 0.06, 0.08 + i * 0.02, 900 + i * 200));
    L.tone(523.25, 0.42, 0.12, "triangle", 0.12);
    L.tone(1046.5, 0.5, 0.35, "sine", 0.14);
  }

  // ---------- Reading the numbers aloud ----------
  // With the phone's own voice in the edition's language (Norwegian, English – British first – or
  // Danish), so the host doesn't have to shout. Only voices on the phone itself: an online voice
  // would send the numbers away. Follows the sound switch at the top.
  const STEMMESPRAK = { en: /^en([-_]|$)/i, da: /^da([-_]|$)/i }[R.sprak] || /^(nb|no|nn)([-_]|$)/i;
  let stemme = null;
  function finnStemme() {
    try {
      const stemmer = (window.speechSynthesis ? speechSynthesis.getVoices() || [] : []).filter((v) => STEMMESPRAK.test(v.lang) && v.localService);
      stemme = (R.sprak === "en" && stemmer.find((v) => /^en[-_]GB$/i.test(v.lang))) || stemmer[0] || null;
    } catch (e) {
      stemme = null;
    }
  }
  try {
    if (window.speechSynthesis) {
      finnStemme();
      const nyeStemmer = () => {
        const hadde = !!stemme;
        finnStemme();
        if (!hadde && stemme && R.S && R.S.skjerm === "trekk") R.vis();
      };
      if (speechSynthesis.addEventListener) speechSynthesis.addEventListener("voiceschanged", nyeStemmer);
      else speechSynthesis.onvoiceschanged = nyeStemmer;
    }
  } catch (e) {
    stemme = null;
  }
  const stille = () => {
    try {
      if (window.speechSynthesis) speechSynthesis.cancel();
    } catch (e) {
      /* ignore */
    }
  };
  function lesOpp(S, x) {
    if (!stemme || !R.felles.lyd || !S.oppsett.les) return;
    try {
      stille();
      const u = new SpeechSynthesisUtterance(`${bokstav(x)}, ${x}`);
      u.voice = stemme;
      u.lang = stemme.lang;
      u.rate = 0.9;
      const fortsatt = R.vakt();
      setTimeout(() => fortsatt() && speechSynthesis.speak(u), R.rolig() ? 100 : 650); // after the roll
    } catch (e) {
      /* no voice after all: the screen still shows the ball */
    }
  }

  function trekkBall(S) {
    const sp = S.spill;
    if (!sp || sp.trukket >= BALLER) return;
    sp.trukket += 1;
    sp.nyBall = true;
    if (sp.trukket >= BALLER) sp.auto = false;
    const x = sp.rekke[sp.trukket - 1];
    R.vis();
    sp.nyBall = false;
    rulleLyd();
    R.vibrer(20);
    R.si(`${bokstav(x)} ${x}`);
    lesOpp(S, x);
    if (sp.trukket === 1) R.statistikk("start", { modus: "tall", auto: !!sp.auto });
    planleggAuto(S);
  }
  // A quick double tap must not draw two balls (the first would only flash by).
  let sisteTrekk = -1e9;

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // Number bingo with the room as the caller, 3–20 phones. The order of the 75 balls comes from the
  // room's seed, and so does every seat's card (tallbrett(seed, seat)): nothing is typed, and no
  // card numbers are needed. The moves:
  //   { ball: n }       the caller draws the next ball (n balls are drawn already) – one move per
  //                     ball, from a tap, never on a timer;
  //   { bingo: k, maal, ved }
  //                     a seat shouts «Bingo!» for the k-th time (so a double tap counts once). The
  //                     shout names what the phone saw when the button was tapped: the goal, and how
  //                     many balls were drawn (ved). Every phone checks that seat's card against exactly
  //                     those balls, for that goal. Right: it wins the goal, and the draw waits for
  //                     the caller. Wrong: every phone says so, and the game goes on – that seat can
  //                     shout again after the next ball. A shout that the caller's next ball crossed
  //                     counts as it was made. So does one that crossed «play on»: the seat is a
  //                     winner of the goal it shouted for (shared with the others), and the game
  //                     goes on as it is. No clock is needed: a shout can name a goal that is closed
  //                     only with balls drawn while it was open (sp.lukket), never a goal that is not
  //                     reached or balls that are not drawn. And a seat's shout must be made after
  //                     its last one was judged (sp.sistRop keeps the goal and the ball count that
  //                     its next shout must pass): however many shouts a phone sends, the rules
  //                     judge at most two per seat per ball drawn – one that an earlier ball count
  //                     named, and one for the ball drawn now – and at most two for a goal that is
  //                     closed. (Not «only the last ball or the one before»: a phone that was off
  //                     the line over several balls still owes the shout it made, and that one
  //                     counts with the balls it names.) A wrong shout that a ball crossed never
  //                     blocks the shout that ball makes true: the player heard a number before her
  //                     phone had it, tapped, and the ball that came gave her the line – she may
  //                     shout again at once. After a wrong shout for the ball drawn now, she waits
  //                     for the next one;
  //   { videre: steg }  the caller plays on for the next goal (two lines, a full house);
  //   { slutt: steg }   the caller ends the game: «Kåringen».
  // Anything else, or anything the rules don't allow now, is ignored on every phone. The caller is
  // the host – or, when the host has left, the first seat still in. A seat that left is not
  // listed among the winners. The match is won by whoever took the highest goal that was taken:
  // sp.vinnere stands in the order the shouts came in, and a late one for a closed goal can come
  // after the winners of the goals that followed (toppMaal). Every phone marks its own card by
  // hand; the marks stay on the phone
  // (R.nett.hemmelig) and only open the «BINGO!» button – what counts is the room's balls. A
  // phone that has shouted OWES that shout until it is in the room's list: etter() sends it again
  // when another move (a ball, another shout, «play on») took its place, and when the line is
  // back; meanwhile the phone says that the shout is being sent. Only «Kåringen» can cross a shout
  // for good – the room takes no moves after the end – and then the phone it came from says so.
  // The caller's own tap for a ball is not owed: if another move took its place the caller taps
  // again (after a right shout there is no ball to draw anyway).
  // Festbingo is not played on the net: its moments happen in the room, so there is nothing a
  // phone could check a «Bingo!» against.
  // Friends level: the moves are counts (kept in the room, deleted with it, at the latest after
  // 24 hours). The screens show no other card than the phone's own, but every card and the order
  // of the balls follow from the seed on every phone.
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const meg = () => (R.nett ? R.nett.meg() : -1);
  const inne = (sp) => range(sp.antall).filter((i) => !sp.ute.includes(i));
  const leder = (sp) => inne(sp)[0];
  const styrer = (sp) => paNett(sp) && R.nett.erMeg(leder(sp));
  // The goals in the order they are played for, and a shout's place in a match: later goal, or
  // the same goal and more balls, is a higher number (a seat's shouts only go forward).
  const MAALREKKE = ["rekke", "to", "full"];
  const ropRang = (maal, ball) => MAALREKKE.indexOf(maal) * 100 + ball;
  const harMaal = (sp, sete, maal) => sp.vinnere.some((v) => v.sete === sete && v.maal === maal);
  // The winners of a goal that are still in.
  const vinnereAv = (sp, maal) => sp.vinnere.filter((v) => v.maal === maal && !sp.ute.includes(v.sete));
  // The highest goal that one of these winners took (null: none) – whoever took it won the match.
  const toppMaal = (v) => MAALREKKE.reduce((topp, m) => (v.some((x) => x.maal === m) ? m : topp), null);
  // The rules take this shout from this seat now: the ball count it is judged at, or -1. It is the
  // seat's next shout; its goal is the one played for or one that is closed (a goal that is not
  // reached has no ball count to be open at); the balls it names were drawn while that goal was
  // open; the seat does not have the goal; and it was made after the seat's last shout was judged.
  function ropTil(sp, sete, t) {
    const nr = MAALREKKE.indexOf(t.maal);
    if (t.bingo !== sp.ropt[sete] || nr < 0 || !Number.isInteger(t.ved)) return -1;
    const fra = nr ? sp.lukket[nr - 1] : 0; // the goal opened at this ball count …
    const til = t.maal === sp.maal ? sp.trukket : sp.lukket[nr]; // … and this is the last one it is, or was, open at
    return t.ved >= fra && t.ved <= til && ropRang(t.maal, t.ved) > sp.sistRop[sete] && !harMaal(sp, sete, t.maal) ? til : -1;
  }
  let skylder = null; // the shout this phone owes: { oppgave, t }
  let sendtVed = -1; // the moves played on this phone when it was last sent
  let linjeBrutt = false; // the line has been down since then
  let antallTrekk = 0; // moves played on this phone in this match
  let vist = null; // what this phone's screen has shown of the match: { fro, trukket, ropt, maal }
  let nyBall = false; // the ball on the screen has just been drawn (it rolls in once)
  let feireNett = false; // the match ended on this phone just now (not a replay)
  let mine = null; // this phone's marks in this match: { n, m: cells, f: lines celebrated }
  let sistMelding = ""; // the notice over the buttons as it was last drawn (a new one pops once)
  let forSent = 0; // the seed of the match that ended while this phone's shout was on its way

  const mineNokkel = (sp) => `brett:${sp.fro}`;
  function lagreMine(S) {
    const g = S.gjest;
    if (!g || !g.nett) return;
    mine = { n: g.nett, m: g.merket.slice(), f: g.feiret || 0 };
    if (skylder) mine.r = skylder.t; // (a shout that is on its way: owed after a reload too)
    try {
      R.nett.hemmelig(mine);
    } catch (e) {
      /* nowhere to keep them: they last as long as the page */
    }
  }
  // This phone's card in the match, as S.gjest (what the card screen and «merk» work on): its
  // number is the seat, and its marks are picked up from the phone's own store after a reload.
  function nettGjest(S) {
    const sp = S.spill;
    const n = mineNokkel(sp);
    if (S.gjest && S.gjest.nett === n) return S.gjest;
    let x = mine && mine.n === n ? mine : null;
    if (!x) {
      try {
        x = R.nett.hemmelig();
      } catch (e) {
        x = null;
      }
    }
    if (!x || x.n !== n) x = null;
    const merket = x && Array.isArray(x.m) ? [...new Set(x.m.filter((i) => Number.isInteger(i) && i >= 0 && i < 25))] : [];
    if (!merket.includes(12)) merket.push(12);
    S.gjest = { nett: n, modus: "tall", fro: sp.fro, nr: meg(), merket, feiret: x && Number.isInteger(x.f) ? x.f : 0 };
    // A shout that had not got to the room when the page was loaded again is owed still.
    const r = x && x.r;
    if (!skylder && r && typeof r === "object" && minOppgave(sp) && ropTil(sp, meg(), r) >= 0) {
      skylder = { oppgave: minOppgave(sp), t: { bingo: r.bingo, maal: r.maal, ved: r.ved } };
      linjeBrutt = true; // (whatever the page before this one sent is not on its way any more)
    }
    return S.gjest;
  }
  // The marks on the card make up the goal (whether the numbers are drawn is for the room to say).
  function merketHar(g, maal) {
    const sett = new Set(g.merket);
    return maal === "full" ? sett.size === 25 : hele(sett, 5).length >= (maal === "to" ? 2 : 1);
  }
  // The next shout from this phone ("" = it has none to make: out, or the game is over). A shout
  // that is made is owed until the room's list has it – whatever the caller does meanwhile.
  function minOppgave(sp) {
    const i = meg();
    if (!paNett(sp) || sp.ferdig || i < 0 || sp.ute.includes(i)) return "";
    return `rop:${sp.fro}:${sp.ropt[i]}`;
  }
  // «BINGO!» can be tapped: the marks make up the goal, no shout of its own is on its way, and the
  // rules would take one now (this seat does not have the goal, and a ball has come since its
  // last shout was judged).
  const kanRope = (sp, g) => !!g && !!minOppgave(sp) && !skylder && ropTil(sp, meg(), { bingo: sp.ropt[meg()], maal: sp.maal, ved: sp.trukket }) >= 0 && merketHar(g, sp.maal);
  // What the phone owes goes to the room. false: it did not go (no line, or a move of mine is on its way).
  function sendNa() {
    if (!skylder) return false;
    if (!R.nett.tilkoblet()) linjeBrutt = true;
    if (!R.nett.send(skylder.t)) return false;
    sendtVed = antallTrekk;
    linjeBrutt = false;
    return true;
  }
  function nettRop(S) {
    const sp = S.spill;
    if (!kanRope(sp, S.gjest)) return;
    skylder = { oppgave: minOppgave(sp), t: { bingo: sp.ropt[meg()], maal: sp.maal, ved: sp.trukket } };
    lagreMine(S);
    sendNa();
    R.vis();
  }

  // The goal and the count, and under them the last balls – or who has bingo.
  function nettToppHtml(sp) {
    const n = sp.trukket;
    const status = `<div class="bb-status"><span class="bb-maal">${esc(R.t("Spiller om"))} <b>${esc(MAAL[sp.maal].kort)}</b></span><span class="bb-teller"><b>${n}</b> / ${BALLER}</span></div>`;
    if (sp.fase === "bingo") {
      const v = vinnereAv(sp, sp.maal);
      return `<div id="bb-nett-topp">${status}<div class="bb-nett-bingo"><span class="stempel lampe">${esc(R.t("Bingo!"))}</span>${
        v.length ? `<p>${esc(R.t("{navn} har {maal}!|{navn} har {maal}!", { navn: R.ramsOpp(v.map((x) => R.navn(x.sete))), maal: MAAL[sp.maal].kort, n: v.length }))}</p>` : ""
      }</div></div>`;
    }
    const siste = n ? sp.rekke[n - 1] : null;
    const forrige = sp.rekke.slice(Math.max(0, n - 6), Math.max(0, n - 1)).reverse();
    return `<div id="bb-nett-topp">${status}<div class="bb-nett-baller">
        ${siste ? ballHtml(siste, `mellom${nyBall ? " inn" : ""}`) : `<span class="bb-trommel mellom" aria-hidden="true">🎱</span>`}
        ${forrige.map((x) => ballHtml(x, "liten")).join("")}
        <p class="vh">${esc(siste ? R.t("Siste ball: {ball}", { ball: `${bokstav(siste)} ${siste}` }) : R.t("Ingen baller er trukket ennå"))}</p>
      </div></div>`;
  }
  // What a shout that was wrong says – on the phone that shouted, and on the others.
  function feilRopTekst(sp) {
    const antall = R.flertall(sp.rop.mangler, "tall", "tall");
    return sp.rop.sete === meg() ? R.t("Ikke bingo ennå – du mangler {antall}. Sjekk tavla.", { antall }) : R.t("{navn} ropte bingo, men mangler {antall}. Spillet går videre.", { navn: R.navn(sp.rop.sete), antall });
  }
  // A right shout that got to the room after the caller had played on: it counted for its goal.
  const sentRop = (sp) => !!sp.rop && sp.rop.ok && sp.rop.maal !== sp.maal;
  function sentRopTekst(sp) {
    const maal = MAAL[sp.rop.maal].kort;
    return sp.rop.sete === meg() ? R.t("Ropet ditt telte: Du hadde også {maal}!", { maal }) : R.t("{navn} hadde også {maal}!", { navn: R.navn(sp.rop.sete), maal });
  }
  // The notice over the buttons: this phone's shout on its way, a shout that was wrong, one that
  // counted late, a card that is ready, who decides, a new goal – or nothing. (Over the buttons,
  // where it is seen on the smallest phone too, and not in a toast: a toast would lie over the
  // balls.)
  function nettMeldingHtml(S) {
    const sp = S.spill;
    let tekst = "";
    if (skylder && skylder.oppgave === minOppgave(sp)) tekst = R.nett.tilkoblet() ? R.t("Sender ropet ditt …") : R.t("Ropet ditt går så snart mobilen er på nett igjen.");
    else if (sp.rop && !sp.rop.ok) tekst = feilRopTekst(sp);
    else if (sentRop(sp)) tekst = sentRopTekst(sp);
    else if (kanRope(sp, S.gjest)) tekst = R.t("Du har {maal}! Trykk BINGO!", { maal: MAAL[sp.maal].kort });
    else if (sp.fase === "bingo") tekst = styrer(sp) ? "" : R.t("{navn} bestemmer om dere spiller videre.", { navn: R.navn(leder(sp)) });
    else if (sp.steg && sp.lukket[sp.steg - 1] === sp.trukket) tekst = R.t("Nå spiller dere om {maal}", { maal: MAAL[sp.maal].kort });
    const ny = !!tekst && tekst !== sistMelding;
    sistMelding = tekst;
    return `<p class="bb-nett-melding${ny ? " ny" : ""}" id="bb-nett-melding" role="status">${esc(tekst)}</p>`;
  }
  // Under the thumb: «BINGO!» – and on the caller's phone the draw, or the way on after a bingo.
  function nettDokk(S) {
    const sp = S.spill;
    const bingo = R.ui.knapp(R.t("BINGO!"), "bingo", { av: !kanRope(sp, S.gjest), variant: "rosa", id: "bb-bingo" });
    const melding = nettMeldingHtml(S);
    if (!styrer(sp)) return R.ui.dokk(melding, bingo);
    const slutt = R.ui.knapp(R.t("Se kåringen"), "n-slutt", { ikon: "🏆" });
    if (sp.fase === "bingo") {
      const neste = sp.trukket < BALLER ? NESTE_MAAL[sp.maal] : null;
      return R.ui.dokk(
        melding,
        neste ? R.ui.knapp(R.t("Spill videre om {maal}", { maal: MAAL[neste].kort }), "n-videre") : slutt,
        kanRope(sp, S.gjest) ? bingo : "",
        neste ? R.ui.lenkerad(R.ui.lenke(R.t("Se kåringen"), "n-slutt")) : "",
      );
    }
    return R.ui.dokk(melding, `<div class="knapprad">${sp.trukket >= BALLER ? R.ui.knapp(R.t("Se kåringen"), "n-slutt") : R.ui.knapp(R.t("Trekk ball"), "n-trekk")}${bingo}</div>`);
  }
  function tavleArk(sp) {
    return `<h2 id="ark-tittel">${esc(R.t("Tavla"))}</h2>${tavla(sp)}<button class="knapp" data-h="lukk-ark">${esc(R.t("Tilbake til brettet"))}</button>`;
  }
  // A ball has come: the roll, and the number for those who don't look. (No voice on the net:
  // every phone shows the ball itself.)
  function ballKom(S) {
    const sp = S.spill;
    const x = sp.rekke[sp.trukket - 1];
    rulleLyd();
    R.vibrer(20);
    R.si(`${bokstav(x)} ${x}`);
  }
  // «Kåringen» on the net: who took each goal (seats still in), and the board.
  function nettSluttHtml(S) {
    const sp = S.spill;
    const v = sp.vinnere.filter((x) => !sp.ute.includes(x.sete));
    // (Not the goal of the last entry: a late shout for a closed goal can stand last in the list.)
    const topp = toppMaal(v);
    const toppen = v.filter((x) => x.maal === topp).map((x) => R.navn(x.sete));
    const rader = MAALREKKE.filter((m) => v.some((x) => x.maal === m))
      .map(
        (m) =>
          `<li><span class="bb-premie">${esc(MAAL[m].navn)}</span><span class="bb-vinner">${esc(R.ramsOpp(v.filter((x) => x.maal === m).map((x) => R.navn(x.sete))))}</span><small>${esc(R.t("ball {n}", { n: Math.min(...v.filter((x) => x.maal === m).map((x) => x.ball)) }))}</small></li>`,
      )
      .join("");
    return `
      <div class="banner ${v.length ? "aksent" : ""}">
        ${R.figur()}
        <p class="etikett">${esc(R.t("Tallbingo"))} · ${esc(R.flertall(sp.trukket, "ball", "baller"))}</p>
        <h1 id="skjerm-tittel">${esc(v.length ? R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(toppen), n: toppen.length }) : R.t("Ingen bingo denne gangen"))}</h1>
      </div>
      ${rader ? `<ul class="bb-premier">${rader}</ul>` : `<p class="ingress midt">${esc(R.t("Kanskje neste gang? Det er lov å prøve igjen."))}</p>`}
      ${forSent === sp.fro ? `<p class="hjelp bb-for-sent" role="status">${esc(R.t("Ropet ditt kom for sent – spillet var alt avsluttet."))}</p>` : ""}
      <section class="seksjon">
        <div class="seksjon-hode"><h2>${esc(R.t("Tavla"))}</h2><span class="tall">${esc(R.flertall(sp.trukket, "ball", "baller"))}</span></div>
        ${tavla(sp, { utenSiste: true })}
      </section>
      ${R.nett.sluttDokk()}`;
  }
  // What the screen should show now. Safe to call at any time. A new ball only touches the top of
  // the screen, the notice over the buttons and the «BINGO!» button – the card stays as it is under
  // the player's finger; anything else is a redraw.
  function nettTegn(S) {
    const sp = S.spill;
    if (R.S !== S || !S.skjerm || S.skjerm === "nett" || !paNett(sp) || !R.$("#skjerm")) return;
    const mal = NETT.skjerm(S);
    const for_ = vist && vist.fro === sp.fro ? vist : null;
    vist = { fro: sp.fro, trukket: sp.trukket, ropt: sp.ropt.reduce((a, b) => a + b, 0), maal: sp.maal };
    if (S.skjerm !== mal) {
      feireNett = sp.ferdig && !!for_; // (not after a reload: the party was held already)
      return R.gaTil(mal);
    }
    if (sp.ferdig || !for_) return R.vis();
    const ball = sp.trukket > for_.trukket;
    const ark = R.$("#ark .bb-tavla");
    if (ark) ark.outerHTML = tavla(sp);
    if (ball && sp.fase === "trekk" && sp.trukket < BALLER && vist.ropt === for_.ropt && R.$("#bb-nett-topp")) {
      nyBall = true;
      R.$("#bb-nett-topp").outerHTML = nettToppHtml(sp);
      nyBall = false;
      const melding = R.$("#bb-nett-melding");
      if (melding) melding.outerHTML = nettMeldingHtml(S);
      const knapp = R.$("#bb-bingo");
      if (knapp) knapp.disabled = !kanRope(sp, S.gjest);
      const h1 = R.$("#skjerm-tittel");
      if (h1) h1.textContent = R.t("Tallbingo: {n} av {alle} baller", { n: sp.trukket, alle: BALLER });
      return ballKom(S);
    }
    nyBall = ball;
    R.vis();
    nyBall = false;
    if (ball) ballKom(S);
    if (vist.ropt > for_.ropt && sp.rop) {
      const jeg = sp.rop.sete === meg();
      if (sp.rop.ok) {
        R.si(sentRop(sp) ? sentRopTekst(sp) : R.t("{navn} har {maal}!|{navn} har {maal}!", { navn: R.navn(sp.rop.sete), maal: MAAL[sp.maal].kort, n: 1 }));
        if (jeg) {
          R.lyd.fanfare();
          R.vibrer([60, 30, 120]);
          R.konfetti();
        } else R.lyd.riktig();
      } else {
        R.si(feilRopTekst(sp));
        if (jeg) {
          R.lyd.feil();
          R.vibrer(120);
          const knapp = R.$("#bb-bingo");
          if (knapp) knapp.classList.add("risting");
        } else R.lyd.takk();
      }
    } else if (sp.maal !== for_.maal) R.si(R.t("Nå spiller dere om {maal}", { maal: MAAL[sp.maal].kort }));
  }

  const NETT = {
    min: 3,
    maks: 20,
    // The room plays number bingo (see above); nothing of the host's own setup is needed.
    oppsett: () => ({}),
    oppsettTekst: () => `${R.t("Tallbingo")} · ${R.t("75 baller")}`,
    start(S, okt) {
      const n = R.klamp(okt.antall || 3, 3, 20);
      const fro = okt.fro >>> 0;
      S.spill = {
        nett: true,
        versjon: 2,
        modus: "tall",
        fro,
        antall: n,
        rekke: R.stokk(
          range(BALLER).map((i) => i + 1),
          R.nett.tilfeldig(fro, "baller"),
        ),
        trukket: 0,
        maal: "rekke",
        fase: "trekk", // "trekk": the caller draws · "bingo": someone has the goal, the caller decides
        vinnere: [], // { sete, maal, ball }
        rop: null, // the last shout: { sete, ok, mangler, maal } (told until the next ball)
        ropt: range(n).map(() => 0), // shouts per seat
        sistRop: range(n).map(() => -1), // the rank (ropRang) each seat's next shout must pass
        lukket: [], // the ball count at which each goal was closed («play on»), in the order of the goals
        ute: [],
        steg: 0,
        ferdig: false,
      };
      S.gjest = null; // (this phone's card is made when the screen is drawn: nettGjest)
      skylder = null;
      sendtVed = -1;
      linjeBrutt = false;
      antallTrekk = 0;
      vist = null;
      nyBall = false;
      feireNett = false;
      sistMelding = "";
      forSent = 0;
    },
    trekk(S, t, sete) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !t || typeof t !== "object" || !(sete >= 0 && sete < sp.antall) || sp.ute.includes(sete)) return;
      if (Number.isInteger(t.ball)) {
        if (sp.fase !== "trekk" || t.ball !== sp.trukket || sete !== leder(sp) || sp.trukket >= BALLER) return;
        sp.trukket += 1;
        sp.rop = null;
      } else if (Number.isInteger(t.bingo)) {
        // The shout names its goal and its ball count (see ropTil for what the rules take). It is
        // judged now: the seat's next shout must name more balls than this one did, and at least
        // the ball count it was judged at (til: the balls drawn now, or a closed goal's last) – so
        // a burst of shouts is at most two judged ones per ball, and a shout that a ball crossed
        // never takes the place of the one that ball makes true.
        const til = ropTil(sp, sete, t);
        if (til < 0) return;
        const apent = t.maal === sp.maal;
        sp.ropt[sete] += 1;
        sp.sistRop[sete] = ropRang(t.maal, Math.max(t.ved, til - 1));
        const res = sjekkBrett(sp.fro, sete, sp.rekke.slice(0, t.ved));
        if (oppfyller(res, t.maal)) {
          sp.vinnere.push({ sete, maal: t.maal, ball: t.ved });
          if (apent) sp.fase = "bingo"; // (for a closed goal the game goes on as it is)
          sp.rop = { sete, ok: true, mangler: 0, maal: t.maal };
        } else sp.rop = { sete, ok: false, mangler: manglerTil(res, t.maal), maal: t.maal };
      } else if (Number.isInteger(t.videre)) {
        if (sp.fase !== "bingo" || t.videre !== sp.steg || sete !== leder(sp) || !NESTE_MAAL[sp.maal] || sp.trukket >= BALLER) return;
        sp.lukket.push(sp.trukket);
        sp.steg += 1;
        sp.maal = NESTE_MAAL[sp.maal];
        sp.fase = "trekk";
        sp.rop = null;
      } else if (Number.isInteger(t.slutt)) {
        // After a bingo – or when the drum is empty.
        if (t.slutt !== sp.steg || sete !== leder(sp) || !(sp.fase === "bingo" || sp.trukket >= BALLER)) return;
        sp.steg += 1;
        sp.ferdig = true;
      }
    },
    // The seat left: the next seat draws if it was the caller, and it is not listed as a winner.
    borte(S, sete) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !(sete >= 0 && sete < sp.antall) || sp.ute.includes(sete)) return;
      sp.ute.push(sete);
      if (inne(sp).length < 3) sp.ferdig = true; // (the room ends the match before this happens)
    },
    skjerm: (S) => (!S.spill || S.spill.ferdig ? "slutt" : "n-spill"),
    // The caller's turn all along: to draw, or to decide after a bingo.
    tur(S) {
      const sp = S.spill;
      // (The kit asks whose turn it is also when the line goes: that is where this phone notices
      // that whatever it had on its way is gone.)
      if (!R.nett.tilkoblet()) linjeBrutt = true;
      return !paNett(sp) || sp.ferdig ? null : leder(sp);
    },
    ferdig: (S) => !!S.spill && !!S.spill.ferdig,
    // After every live move, a replay, a move the room dropped, and when the line is back with
    // nothing new: the shout this phone owes goes again – once per call, never on a timer – when
    // it is not in the room's list, nothing of ours is on its way, the line is up, and either a
    // move has been played since it was last sent (it took its place) or the line has been down
    // since. Then the screen is brought up to date.
    etter(S) {
      const sp = S.spill;
      if (!paNett(sp)) return;
      if (!R.nett.tilkoblet()) linjeBrutt = true;
      if (!sp.ferdig && meg() >= 0) nettGjest(S); // (after a reload: the card, and a shout that is owed)
      if (skylder && skylder.oppgave !== minOppgave(sp)) {
        // In the room's list (every phone has checked it) – or the game ended before it got
        // there: the room takes no more moves, so this phone says that it came too late.
        if (sp.ferdig && !sp.ute.includes(meg()) && sp.ropt[meg()] === skylder.t.bingo) forSent = sp.fro;
        skylder = null;
        lagreMine(S);
      }
      if (skylder && R.nett.tilkoblet() && !R.nett.venter() && (antallTrekk > sendtVed || linjeBrutt)) sendNa();
      nettTegn(S);
    },
  };

  // ---------- The app ----------

  const SPILLSKJERMER = ["kode", "trekk", "sjekk", "slutt"];
  const pagar = (S) => !!(S.spill && !S.spill.ferdig);

  const DEF = {
    id: "bingoballen",
    versjon: 1,
    pagar: (S) => pagar(S) || !!S.gjest,
    nett: NETT,

    tilstand: () => ({
      oppsett: { modus: "tall", tema: TEMAER[0].id, auto: false, les: true },
      spill: null,
      // Card numbers this phone has been given, per code: the same card every time.
      laste: {},
      gjest: null,
      kodeUtkast: "",
      kodeFeil: "",
      sjekkUtkast: "",
    }),

    lastet(S) {
      const o = (S.oppsett = Object.assign({ modus: "tall", tema: TEMAER[0].id, auto: false, les: true }, S.oppsett));
      if (!["tall", "fest"].includes(o.modus)) o.modus = "tall";
      if (!TEMAER.some((t) => t.id === o.tema)) o.tema = TEMAER[0].id;
      o.auto = !!o.auto;
      o.les = o.les !== false;
      const laste = {};
      if (S.laste && typeof S.laste === "object") {
        for (const [k, v] of Object.entries(S.laste).slice(-30)) if (/^[0-9A-Z]{8}$/.test(k) && Number.isInteger(v) && v >= NR_MIN && v <= NR_MAKS) laste[k] = v;
      }
      S.laste = laste;
      const sp = S.spill;
      const okRekke = (r) => Array.isArray(r) && r.length === BALLER && new Set(r).size === BALLER && r.every((x) => Number.isInteger(x) && x >= 1 && x <= BALLER);
      if (sp && (sp.versjon !== 2 || !lesKode(sp.kode) || (sp.modus === "tall" && (!okRekke(sp.rekke) || !(sp.trukket >= 0 && sp.trukket <= BALLER) || !Array.isArray(sp.vinnere))))) S.spill = null;
      if (S.spill) {
        S.spill.auto = false; // after a reload the draw waits for a tap
        S.spill.nyBall = false;
        if (!MAAL[S.spill.maal]) S.spill.maal = "rekke";
      }
      const g = S.gjest;
      if (g && (!lesKode(g.kode) || laastNr(S, g.kode) !== g.nr || !Array.isArray(g.merket))) S.gjest = null;
      if (S.gjest) S.gjest.merket = S.gjest.merket.filter((i) => Number.isInteger(i) && i >= 0 && i < (S.gjest.modus === "tall" ? 25 : 16));
      if (!S.spill && SPILLSKJERMER.includes(S.skjerm)) S.skjerm = "hjem";
      if (S.spill && S.spill.modus === "fest" && ["trekk", "sjekk", "slutt"].includes(S.skjerm)) S.skjerm = "kode";
      if (!S.gjest && ["brett", "bingo"].includes(S.skjerm)) S.skjerm = "hjem";
      S.sjekkUtkast = "";
    },

    regler: {
      intro: R.t("Bingo der alle har brettet på sin egen mobil. Velg tallbingo med 75 baller, eller festbingo med øyeblikk som skjer på festen."),
      steg: [
        [R.t("Del koden"), R.t("Den som starter, viser QR-koden. Alle skanner den og får et eget brett med et fast nummer.")],
        [R.t("Merk det som skjer"), R.t("Tallbingo: verten trekker baller, og du trykker på tallene du har. Festbingo: trykk på øyeblikkene når de skjer.")],
        [R.t("Rop BINGO!"), R.t("Første hele rekke vinner – vannrett, loddrett eller på skrå. I tallbingo sjekker verten brettet ditt med brettnummeret.")],
      ],
      tips: [
        R.t("I tallbingo kan dere spille videre om to rekker og fullt brett etter første bingo."),
        R.t("Brettet låses til mobilen. Går du ut og inn igjen med samme kode, får du det samme brettet."),
        R.t("Midtruta i tallbingo er fri – den teller alltid som merket."),
        R.t("Festbingo passer til julebord, julaften, nyttårsaften, bryllup, 17. mai, hyttetur, bursdag og konfirmasjon."),
        R.t("Verten kan slå på automatisk trekning og spille selv med «Mitt brett»."),
        R.t("På nett: Tallbingo der verten trekker ballene, og alle ser dem på sin egen mobil. Trykker du BINGO!, sjekker spillet brettet ditt med en gang."),
      ],
    },

    // Join links: …/bingoballen/#CODE
    vedHash(S, hash) {
      const o = lesKode(hash);
      if (!o) {
        S.kodeUtkast = R.kode.formater(R.kode.normaliser(hash).slice(0, KODELENGDE));
        S.kodeFeil = R.t("Lenken inneholder ingen gyldig kode.") + " " + kodeFeil(hash);
        return "bli-med";
      }
      S.gjest = nyGjest(S, o);
      S.kodeFeil = "";
      S.kodeUtkast = "";
      return "brett";
    },

    felt: {
      kode(S, el) {
        S.kodeUtkast = el.value;
      },
      sjekknr(S, el) {
        const ren = el.value.replace(/\D/g, "").slice(0, 6);
        if (ren !== el.value) el.value = ren;
        S.sjekkUtkast = ren;
      },
    },

    skjema: {
      kode(S, form) {
        const felt = form.querySelector("#kodefelt");
        const o = lesKode(felt.value);
        if (!o) {
          S.kodeUtkast = felt.value;
          S.kodeFeil = kodeFeil(felt.value);
          R.vis();
          const nytt = R.$("#kodefelt");
          if (nytt) {
            nytt.classList.add("risting");
            nytt.focus();
          }
          R.lyd.feil();
          R.vibrer(120);
          return;
        }
        S.kodeUtkast = "";
        S.kodeFeil = "";
        S.gjest = nyGjest(S, o);
        R.lyd.riktig();
        R.gaTil("brett");
      },
      sjekk(S, form) {
        const felt = form.querySelector("#bb-sjekknr");
        const nr = Number(String(felt.value).replace(/\D/g, ""));
        const sp = S.spill;
        if (!(nr >= NR_MIN && nr <= NR_MAKS)) {
          sp.sjekk = null;
          S.sjekkUtkast = felt.value;
          R.vis();
          const f = R.$("#bb-sjekknr");
          if (f) {
            f.classList.add("risting");
            f.focus();
          }
          const feil = R.$("#bb-sjekkfeil");
          if (feil) feil.textContent = R.t("Brettnummeret har seks sifre. Det står øverst på brettet.");
          R.lyd.feil();
          return;
        }
        const res = sjekkBrett(sp.fro, nr, trukketListe(sp));
        sp.sjekk = { nr, ok: oppfyller(res, sp.maal), godkjent: false };
        S.sjekkUtkast = "";
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        R.vis();
        if (sp.sjekk.ok) {
          R.lyd.fanfare();
          R.vibrer([60, 30, 120]);
          R.konfetti();
        } else {
          R.lyd.feil();
          R.vibrer(120);
        }
      },
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis: (S) =>
          R.ui.spillhjem({
            slagordHtml: `${esc(R.t("Alle har brettet på mobilen."))}<br><em>${esc(R.t("Første hele rekke vinner!"))}</em>`,
            knapperHtml: R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst: S.spill && S.spill.modus === "tall" ? R.t("Fortsett · {n} av {alle} baller", { n: S.spill.trukket, alle: BALLER }) : R.t("Fortsett · vis koden"),
                            ekstraHtml:
                (S.gjest ? R.ui.knapp2(R.t("Til brettet ditt · nr. {nr}", { nr: S.gjest.nr }), "til-brett", { ikon: "🎟️" }) : "") +
                R.ui.knapp2(R.t("Bli med i et spill"), "bli-med", { ikon: "📲" }) +
                (R.nett ? R.nett.knapp() : "") +
                R.ui.lenke(R.t("Slik spiller du"), "regler"),
            }),
            merker: [
              ["3–40", R.t("spillere")],
              ["75", R.t("baller")],
              [String(TEMAER.reduce((s, t) => s + t.oyeblikk.length, 0)), R.t("festøyeblikk")],
            ],
          }),
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const o = S.oppsett;
          return `
            <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
            <section class="seksjon">
              <h2>${esc(R.t("Hva slags bingo?"))}</h2>
              ${R.ui.fliser(
                "modus",
                [
                  { v: "tall", tittel: R.t("Tallbingo"), tekst: R.t("75 baller – denne mobilen trekker"), ikon: "🎱" },
                  { v: "fest", tittel: R.t("Festbingo"), tekst: R.t("Merk det som skjer på festen"), ikon: "🎉" },
                ],
                o.modus,
              )}
            </section>
            ${
              o.modus === "fest"
                ? `<section class="seksjon">
                    <h2>${esc(R.t("Hvor er festen?"))}</h2>
                    ${R.ui.fliser(
                      "tema",
                      TEMAER.map((t) => ({ v: t.id, tittel: t.navn, tekst: t.tekst, ikon: t.ikon })),
                      o.tema,
                    )}
                  </section>`
                : `<section class="seksjon">
                    <h2>${esc(R.t("Trekningen"))}</h2>
                    ${R.ui.seg(
                      "auto",
                      [
                        ["nei", R.t("Jeg trykker selv")],
                        ["ja", R.t("Automatisk ({n} s)", { n: AUTO_SEK })],
                      ],
                      o.auto ? "ja" : "nei",
                      { etikett: R.t("Trekningen") },
                    )}
                    <p class="hjelp">${esc(R.t("Med automatisk trekning kan du spille selv med et eget brett."))}</p>
                  </section>`
            }
            <p class="bb-info">📲 ${esc(R.t("Alle får et eget brett på sin mobil – med QR-kode eller kode. Ingen app, ingen konto."))}</p>
            ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start"))}`;
        },
      },

      // Share the code; every phone that joins gets its own card.
      kode: {
        tittel: (S) => (S.spill.modus === "tall" ? R.t("Tallbingo") : tema(S.spill.tema).navn),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const lenke = R.kode.lenke(sp.kode);
          const qr = /^https?:$/.test(location.protocol) ? R.kode.qr(lenke) : "";
          const tall = sp.modus === "tall";
          const startet = tall && sp.trukket > 0;
          return `
            ${piller([typeTekst(sp), tall ? R.t("75 baller") : R.t("4 × 4 øyeblikk")])}
            <h1 id="skjerm-tittel">${esc(R.t("Del brettene"))}</h1>
            <div class="kodekort bb-kodekort">
              <span class="etikett">${esc(R.t("Skann for å få et brett"))}</span>
              ${qr ? `<div class="qr">${qr}</div>` : ""}
              <span class="kode" id="bb-kode">${esc(R.kode.formater(sp.kode))}</span>
              <div class="knapprad">${R.ui.knapp2(R.t("Kopier lenke"), "kopier", { variant: "liten" })}${R.ui.knapp2(R.t("Del lenke"), "del", { variant: "liten" })}</div>
            </div>
            <ol class="steg bb-slik">
              <li><b>${esc(R.t("Skann QR-koden"))}</b><span>${esc(R.t("Eller åpne Bingoballen, trykk «Bli med i et spill» og skriv koden."))}</span></li>
              <li><b>${esc(R.t("Hver mobil får sitt eget brett"))}</b><span>${esc(tall ? R.t("Brettnummeret står øverst. Vis det til verten når du roper BINGO!") : R.t("Trykk på øyeblikkene når de skjer. Første hele rekke vinner."))}</span></li>
            </ol>
            ${R.ui.dokk(
              tall ? R.ui.knapp(startet ? R.t("Tilbake til trekningen") : R.t("Start trekningen"), "til-trekk", { ikon: "🎱" }) : R.ui.knapp(R.t("Hent ditt eget brett"), "eget-brett", { ikon: "🎟️" }),
              R.ui.lenkerad(tall ? R.ui.lenke(R.t("Mitt brett"), "eget-brett") : "", R.ui.lenke(R.t("Avslutt"), "avslutt")),
            )}`;
        },
      },

      trekk: {
        tittel: R.t("Tallbingo"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const n = sp.trukket;
          const siste = n ? sp.rekke[n - 1] : null;
          const forrige = sp.rekke.slice(Math.max(0, n - 6), Math.max(0, n - 1)).reverse();
          const tomt = n >= BALLER;
          return `
            <h1 class="vh" id="skjerm-tittel">${esc(R.t("Tallbingo: {n} av {alle} baller", { n, alle: BALLER }))}</h1>
            <div class="bb-status">
              <span class="bb-maal">${esc(R.t("Spiller om"))} <b>${esc(MAAL[sp.maal].kort)}</b></span>
              <span class="bb-teller"><b>${n}</b> / ${BALLER}</span>
            </div>
            <div class="bb-scene" aria-live="polite">
              ${siste ? ballHtml(siste, `stor${sp.nyBall ? " inn" : ""}`) : `<span class="bb-trommel" aria-hidden="true">🎱</span>`}
              <p class="vh">${esc(siste ? R.t("Siste ball: {ball}", { ball: `${bokstav(siste)} ${siste}` }) : R.t("Ingen baller er trukket ennå"))}</p>
            </div>
            ${siste ? "" : `<p class="hjelp bb-forste">${esc(R.t("Trykk «Trekk ball» når alle har brettet sitt."))}</p>`}
            ${forrige.length ? `<div class="bb-forrige" aria-label="${esc(R.t("Forrige baller"))}">${forrige.map((x) => ballHtml(x, "liten")).join("")}</div>` : ""}
            ${sp.auto ? `<div class="bb-auto-bar" aria-hidden="true"><i></i></div>` : ""}
            ${stemme ? R.ui.bryter("les", S.oppsett.les, R.t("Les opp tallene"), R.t("Med mobilens norske stemme")) : ""}
            <section class="seksjon">
              <div class="seksjon-hode"><h2>${esc(R.t("Tavla"))}</h2><span class="tall">${esc(R.t("{n} igjen", { n: BALLER - n }))}</span></div>
              ${tavla(sp)}
            </section>
            ${R.ui.lenkerad(R.ui.lenke(R.t("Vis koden igjen"), "vis-kode"), R.ui.lenke(R.t("Mitt brett"), "eget-brett"))}
            ${R.ui.dokk(
              R.ui.knapp(tomt ? R.t("Alle ballene er trukket") : R.t("Trekk ball"), "trekk", { av: tomt, ikon: "🎱" }),
              `<div class="knapprad">${R.ui.knapp2(R.t("Sjekk bingo"), "til-sjekk")}${R.ui.knapp2(sp.auto ? R.t("Pause") : R.t("Auto"), "auto-veksle", { ikon: sp.auto ? "⏸" : "▶" })}</div>`,
              R.ui.lenkerad(`<button class="lenke" data-h="angre"${n ? "" : " disabled"}>↶ ${esc(R.t("Angre ball"))}</button>`, R.ui.lenke(R.t("Avslutt"), "avslutt")),
            )}`;
        },
        inn: (S) => planleggAuto(S),
        ut() {
          stoppAuto();
          stille();
        },
      },

      sjekk: {
        tittel: R.t("Sjekk bingo"),
        tilbake: "trekk",
        vis(S) {
          const sp = S.spill;
          const s = sp.sjekk;
          const maal = MAAL[sp.maal];
          let resultat = "";
          if (s) {
            const res = sjekkBrett(sp.fro, s.nr, trukketListe(sp));
            const mangler = s.ok ? 0 : manglerTil(res, sp.maal);
            resultat = `
              <div class="bb-svar ${s.ok ? "ok" : "nei"}" role="status">
                <div class="stempel-sted">${s.ok ? `<span class="stempel ${s.godkjent ? "mynte" : "lampe"}">${esc(s.godkjent ? R.t("Vinner!") : R.t("Bingo!"))}</span>` : `<span class="stempel">${esc(R.t("Ikke ennå"))}</span>`}</div>
                <p class="bb-svar-tekst">${
                  s.ok
                    ? esc(res.linjer.length > 1 && sp.maal === "rekke" ? R.t("Brett {nr} har {maal} – faktisk {n} rekker.", { nr: s.nr, maal: maal.kort, n: res.linjer.length }) : R.t("Brett {nr} har {maal}.", { nr: s.nr, maal: maal.kort }))
                    : esc(R.t("Brett {nr} mangler {antall} for å få {maal}.", { nr: s.nr, antall: R.flertall(mangler, "tall", "tall"), maal: maal.kort }))
                }</p>
              </div>
              <div class="bb-kort-ramme"><p class="etikett">${esc(R.t("Brett {nr}", { nr: s.nr }))}</p>${brettHtml({ modus: "tall", fro: sp.fro, nr: s.nr }, { celler: res.celler, merket: res.merket, linjer: res.linjer, liten: true })}</div>`;
          }
          const dokk = !s
            ? R.ui.dokk(R.ui.lenkerad(R.ui.lenke(R.t("Tilbake til trekningen"), "til-trekk")))
            : !s.ok
              ? R.ui.dokk(R.ui.knapp(R.t("Spill videre"), "til-trekk"), R.ui.lenkerad(R.ui.lenke(R.t("Sjekk et annet brett"), "ny-sjekk")))
              : !s.godkjent
                ? R.ui.dokk(R.ui.knapp(R.t("Godkjenn brett {nr}", { nr: s.nr }), "godkjenn", { variant: "mynte", ikon: "🏆" }), R.ui.lenkerad(R.ui.lenke(R.t("Ikke godkjenn"), "ny-sjekk")))
                : R.ui.dokk(
                    NESTE_MAAL[sp.maal] && sp.trukket < BALLER ? R.ui.knapp(R.t("Spill videre om {maal}", { maal: MAAL[NESTE_MAAL[sp.maal]].kort }), "neste-maal") : R.ui.knapp(R.t("Se kåringen"), "til-slutt", { ikon: "🏆" }),
                    R.ui.lenkerad(R.ui.lenke(R.t("Flere med bingo? Sjekk et brett til"), "ny-sjekk"), R.ui.lenke(R.t("Angre"), "angre-godkjenn"), NESTE_MAAL[sp.maal] ? R.ui.lenke(R.t("Avslutt"), "avslutt") : ""),
                  );
          return `
            <h1 id="skjerm-tittel" class="bb-sjekk-tittel">${esc(!s ? R.t("Hvem har bingo?") : !s.ok ? R.t("Ikke bingo ennå") : s.godkjent ? R.t("Brett {nr} vinner!", { nr: s.nr }) : R.t("Brett {nr} har bingo!", { nr: s.nr }))}</h1>
            ${
              s
                ? ""
                : `<p class="ingress">${esc(R.t("Skriv nummeret som står øverst på brettet. Dere spiller om"))} <b>${esc(maal.kort)}</b>.</p>
                   <form class="bb-sjekkskjema" data-skjema="sjekk" autocomplete="off" novalidate>
                     <label class="vh" for="bb-sjekknr">${esc(R.t("Brettnummer"))}</label>
                     <input class="kodefelt" id="bb-sjekknr" data-felt="sjekknr" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="123456" value="${esc(S.sjekkUtkast || "")}">
                     <p class="feil" id="bb-sjekkfeil" role="alert"></p>
                     <button class="knapp" type="submit"><span class="ikon" aria-hidden="true">🔍</span>${esc(R.t("Sjekk brettet"))}</button>
                   </form>`
            }
            ${resultat}
            ${dokk}`;
        },
      },

      slutt: {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          if (paNett(sp)) return nettSluttHtml(S);
          const v = sp.vinnere;
          const sisteMaal = v.length ? v[v.length - 1].maal : null;
          const toppen = v.filter((x) => x.maal === sisteMaal).map((x) => x.nr);
          const rader = ["rekke", "to", "full"]
            .filter((m) => v.some((x) => x.maal === m))
            .map(
              (m) => `<li><span class="bb-premie">${esc(MAAL[m].navn)}</span><span class="bb-vinner">${esc(R.ramsOpp(v.filter((x) => x.maal === m).map((x) => R.t("Brett {nr}", { nr: x.nr }))))}</span><small>${esc(R.t("ball {n}", { n: v.find((x) => x.maal === m).ball }))}</small></li>`,
            )
            .join("");
          return `
            <div class="banner ${v.length ? "aksent" : ""}">
              ${R.figur()}
              <p class="etikett">${esc(R.t("Tallbingo"))} · ${esc(R.flertall(sp.trukket, "ball", "baller"))}</p>
              <h1 id="skjerm-tittel">${esc(v.length ? (toppen.length > 1 ? R.t("Brett {nr} vinner!|Brett {nr} vinner!", { nr: R.ramsOpp(toppen.map(String)), n: toppen.length }) : R.t("Brett {nr} vinner!", { nr: toppen[0] })) : R.t("Ingen bingo denne gangen"))}</h1>
            </div>
            ${rader ? `<ul class="bb-premier">${rader}</ul>` : `<p class="ingress midt">${esc(R.t("Kanskje neste gang? Det er lov å prøve igjen."))}</p>`}
            <section class="seksjon">
              <div class="seksjon-hode"><h2>${esc(R.t("Tavla"))}</h2><span class="tall">${esc(R.flertall(sp.trukket, "ball", "baller"))}</span></div>
              ${tavla(sp, { utenSiste: true })}
            </section>
            ${R.ui.flereSpill()}
            ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
        },
        inn(S) {
          const sp = S.spill;
          if (paNett(sp)) {
            // (The kit keeps the statistics of a match on the net.) The party is held once.
            if (!feireNett) return;
            feireNett = false;
            R.slippVaken();
            if (sp.vinnere.some((x) => !sp.ute.includes(x.sete))) {
              R.lyd.fanfare();
              R.konfetti();
            } else R.lyd.pling();
            return;
          }
          if (sp.ferdig) return;
          sp.ferdig = true;
          R.lagre();
          R.slippVaken();
          R.statistikk("ferdig", { modus: "tall", baller: sp.trukket, vinnere: sp.vinnere.length });
          if (sp.vinnere.length) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
          visTipsSnart();
        },
      },

      // ----- On the net: the balls, this phone's own card and «BINGO!» on one screen -----

      "n-spill": {
        tittel: R.t("Tallbingo"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const g = nettGjest(S);
          return `
            <h1 class="vh" id="skjerm-tittel">${esc(R.t("Tallbingo: {n} av {alle} baller", { n: sp.trukket, alle: BALLER }))}</h1>
            ${nettToppHtml(sp)}
            ${brettHtml(g, { knapper: true, sist: sistMerket })}
            <p class="hjelp bb-brett-hjelp">${esc(R.t("Trykk på tallene du har når de blir ropt opp."))}</p>
            ${R.ui.lenkerad(R.ui.lenke(R.t("Se tavla"), "n-tavla"))}
            ${nettDokk(S)}`;
        },
        etter() {
          sistMerket = null;
        },
      },

      // ----- Players -----

      "bli-med": {
        tittel: R.t("Bli med"),
        tilbake: "hjem",
        vis: (S) => `
          <h1 id="skjerm-tittel">${esc(R.t("Bli med i et spill"))}</h1>
          <p class="ingress">${esc(R.t("Skann QR-koden med kameraet – eller skriv koden fra mobilen til den som startet."))}</p>
          <form class="seksjon bb-kodeskjema" data-skjema="kode" autocomplete="off" novalidate>
            <label class="vh" for="kodefelt">${esc(R.t("Spillkode"))}</label>
            <input class="kodefelt" id="kodefelt" data-felt="kode" name="kode" inputmode="text" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="20" placeholder="ABCD EFGH" value="${esc(S.kodeUtkast || "")}">
            <p class="feil" id="kodefeil" role="alert">${esc(S.kodeFeil || "")}</p>
            ${R.ui.dokk(`<button class="knapp" type="submit">${esc(R.t("Hent brettet mitt"))}</button>`)}
          </form>`,
        ut(S) {
          S.kodeFeil = "";
          S.kodeUtkast = "";
        },
      },

      brett: {
        tittel: (S) => (S.gjest.modus === "tall" ? R.t("Tallbingo") : tema(S.gjest.tema).navn),
        tilbake: "hjem",
        vis(S) {
          const g = S.gjest;
          const linjer = gjestLinjer(g);
          const vert = S.spill && S.spill.kode === g.kode;
          return `
            <div class="bb-topp">
              <h1 id="skjerm-tittel" class="bb-nr"><small>${esc(R.t("Brett"))}</small> ${g.nr}</h1>
              <span class="bb-type">${esc(typeTekst(g))}</span>
            </div>
            ${brettHtml(g, { knapper: true, sist: sistMerket })}
            <p class="hjelp bb-brett-hjelp">${
              g.modus === "tall"
                ? linjer.length
                  ? esc(R.t("Hel rekke! Rop BINGO og vis brettnummeret til verten."))
                  : esc(R.t("Trykk på tallene du har når de blir ropt opp."))
                : linjer.length
                  ? esc(R.t("Hel rekke! Rop BINGO så alle hører det."))
                  : esc(R.t("Trykk på et øyeblikk når det skjer. Hel rekke vinner."))
            }</p>
            ${R.ui.lenkerad(vert ? R.ui.lenke(g.modus === "tall" ? R.t("Til trekningen") : R.t("Vis koden"), g.modus === "tall" ? "til-trekk" : "vis-kode") : "", R.ui.lenke(R.t("Forlat spillet"), "forlat"))}
            ${R.ui.dokk(R.ui.knapp(R.t("BINGO!"), "bingo", { av: !linjer.length, variant: "rosa", id: "bb-bingo" }))}`;
        },
        etter() {
          sistMerket = null;
        },
      },

      // Festbingo: the full row, big, to show the others.
      bingo: {
        tittel: R.t("Kåringen"),
        tilbake: "brett",
        vis(S) {
          const g = S.gjest;
          const T = tema(g.tema);
          const celler = festbrett(g.fro, g.tema, g.nr);
          const merket = new Set(g.merket);
          const linjer = hele(merket, 4);
          const full = merket.size === 16;
          const vis = full ? range(16) : (linjer[0] || []);
          return `
            <div class="banner aksent">
              ${R.figur()}
              <p class="etikett">${esc(T.navn)} · ${esc(R.t("brett {nr}", { nr: g.nr }))}</p>
              <h1 id="skjerm-tittel">${esc(full ? R.t("Fullt brett!") : R.t("Bingo!"))}</h1>
              <p class="ingress">${esc(full ? R.t("Alt skjedde. For en fest!") : R.t("Du har en hel rekke. Vis de andre hva som skjedde:"))}</p>
            </div>
            <ul class="bb-bevis">${vis
              .map((i) => {
                const [ikon, tekst] = T.oyeblikk[celler[i]];
                return `<li><span aria-hidden="true">${esc(ikon)}</span>${esc(tekst)}</li>`;
              })
              .join("")}</ul>
            ${R.ui.flereSpill()}
            ${R.ui.dokk(
              full ? R.ui.knapp(R.t("Spill igjen"), "nytt") : R.ui.knapp(R.t("Spill videre mot fullt brett"), "til-brett"),
              R.ui.lenkerad(full ? R.ui.lenke(R.t("Til brettet"), "til-brett") : "", `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`),
            )}`;
        },
        inn(S) {
          // Celebrate a new bingo once (not again after a reload).
          const g = S.gjest;
          const jubel = g.merket.length === 16 ? "full" : "rekke";
          if (g.jubel === jubel) return;
          g.jubel = jubel;
          R.lagre();
          R.lyd.fanfare();
          R.vibrer([60, 30, 120]);
          R.konfetti();
          R.statistikk("ferdig", { modus: "fest", tema: g.tema, full: jubel === "full" });
        },
      },
    },

    handlinger: (H = {
      async nytt(el, e, S) {
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        stoppAuto();
        S.spill = null;
        R.slippVaken();
        R.gaTil("oppsett");
      },
      fortsett(el, e, S) {
        const sp = S.spill;
        if (!sp) return;
        R.gaTil(sp.modus === "fest" ? "kode" : SPILLSKJERMER.includes(sp.skjerm) && sp.skjerm !== "slutt" ? sp.skjerm : sp.trukket ? "trekk" : "kode");
      },
      "til-brett": (el, e, S) => (S.gjest ? R.gaTil("brett") : null),
      "bli-med"(el, e, S) {
        S.kodeFeil = "";
        R.gaTil("bli-med");
        const felt = R.$("#kodefelt");
        if (felt) felt.focus();
      },

      // Setup
      modus(el, e, S) {
        S.oppsett.modus = el.dataset.v === "fest" ? "fest" : "tall";
        R.vis();
      },
      tema(el, e, S) {
        S.oppsett.tema = tema(el.dataset.v).id;
        R.vis();
      },
      auto(el, e, S) {
        S.oppsett.auto = el.dataset.v === "ja";
        R.vis();
      },
      start(el, e, S) {
        stoppAuto();
        const o = S.oppsett;
        const sp = {
          versjon: 2,
          modus: o.modus,
          tema: o.tema,
          fro: R.nyttFro() % 2 ** 24,
          rekke: R.stokk(
            range(BALLER).map((i) => i + 1),
            R.rng(R.nyttFro()),
          ),
          trukket: 0,
          maal: "rekke",
          vinnere: [],
          sjekk: null,
          auto: o.modus === "tall" && o.auto,
          ferdig: false,
          skjerm: null,
        };
        sp.kode = lagKode(sp);
        S.spill = sp;
        if (o.modus === "fest") R.statistikk("start", { modus: "fest", tema: o.tema });
        R.gaTil("kode");
      },
      igjen: (el, e, S) => H.start(el, e, S),

      // Host
      kopier: (el, e, S) => R.kopier(R.kode.lenke(S.spill.kode)),
      del: (el, e, S) =>
        R.del(R.t("Bingoballen"), R.t("Bli med på bingo! Trykk på lenken for å få ditt eget brett – eller skriv koden {kode}.", { kode: R.kode.formater(S.spill.kode) }), R.kode.lenke(S.spill.kode)),
      "vis-kode": () => R.gaTil("kode"),
      "til-trekk": (el, e, S) => (S.spill && S.spill.modus === "tall" ? R.gaTil("trekk") : null),
      "eget-brett"(el, e, S) {
        const sp = S.spill;
        S.gjest = nyGjest(S, { kode: sp.kode, modus: sp.modus, tema: sp.tema, fro: sp.fro });
        R.gaTil("brett");
      },
      trekk(el, e, S) {
        if (performance.now() - sisteTrekk < 800) return;
        sisteTrekk = performance.now();
        trekkBall(S);
      },
      les(el, e, S) {
        S.oppsett.les = !S.oppsett.les;
        R.vis();
        if (!S.oppsett.les) stille();
      },
      angre(el, e, S) {
        const sp = S.spill;
        if (!sp || !sp.trukket) return;
        const x = sp.rekke[sp.trukket - 1];
        sp.trukket -= 1;
        R.vis();
        R.toast(R.t("{ball} er lagt tilbake", { ball: `${bokstav(x)} ${x}` }));
        planleggAuto(S);
      },
      "auto-veksle"(el, e, S) {
        const sp = S.spill;
        sp.auto = !sp.auto && sp.trukket < BALLER;
        S.oppsett.auto = sp.auto;
        R.vis();
        if (sp.auto) planleggAuto(S);
        else stoppAuto();
      },
      "til-sjekk"(el, e, S) {
        stoppAuto();
        S.spill.sjekk = null;
        S.sjekkUtkast = "";
        R.gaTil("sjekk");
        const felt = R.$("#bb-sjekknr");
        if (felt) felt.focus();
      },
      "ny-sjekk"(el, e, S) {
        S.spill.sjekk = null;
        R.vis();
        window.scrollTo(0, 0);
        const felt = R.$("#bb-sjekknr");
        if (felt) felt.focus();
      },
      godkjenn(el, e, S) {
        const sp = S.spill;
        const s = sp.sjekk;
        if (!s || !s.ok || s.godkjent) return;
        s.godkjent = true;
        if (!sp.vinnere.some((v) => v.nr === s.nr && v.maal === sp.maal)) sp.vinnere.push({ nr: s.nr, maal: sp.maal, ball: sp.trukket });
        R.vis();
        R.lyd.riktig();
        R.konfetti(["--aksent", "--mynte", "--papir"]);
      },
      "angre-godkjenn"(el, e, S) {
        const sp = S.spill;
        const s = sp.sjekk;
        if (!s || !s.godkjent) return;
        s.godkjent = false;
        sp.vinnere = sp.vinnere.filter((v) => !(v.nr === s.nr && v.maal === sp.maal));
        R.vis();
        R.toast(R.t("Godkjenningen er angret"));
      },
      "neste-maal"(el, e, S) {
        const sp = S.spill;
        const neste = NESTE_MAAL[sp.maal];
        if (!neste) return R.gaTil("slutt");
        sp.maal = neste;
        sp.sjekk = null;
        R.gaTil("trekk");
        R.toast(R.t("Nå spiller dere om {maal}", { maal: MAAL[neste].kort }));
      },
      "til-slutt": (el, e, S) => R.gaTil("slutt"),
      async avslutt(el, e, S) {
        const fortsatt = R.vakt();
        const tall = S.spill.modus === "tall";
        const ja = await R.bekreft(
          tall ? R.t("Avslutte bingoen?") : R.t("Avslutte spillet?"),
          tall ? R.t("Dere går til kåringen med vinnerne så langt.") : R.t("Koden slutter å vises her. Brettene på mobilene virker fortsatt."),
          R.t("Avslutt"),
          R.t("Spill videre"),
        );
        if (!ja || !fortsatt()) return;
        stoppAuto();
        if (tall) R.gaTil("slutt");
        else {
          S.spill = null;
          R.slippVaken();
          R.gaTil("hjem");
        }
      },

      // Players
      merk(el, e, S) {
        const g = S.gjest;
        const i = Number(el.dataset.v);
        const maks = g.modus === "tall" ? 25 : 16;
        if (!(i >= 0 && i < maks) || (g.modus === "tall" && i === 12)) return;
        const nett = paNett(S.spill);
        const kunne = nett && kanRope(S.spill, g);
        const for_ = gjestLinjer(g).length;
        const pa = !g.merket.includes(i);
        g.merket = pa ? [...g.merket, i] : g.merket.filter((x) => x !== i);
        sistMerket = pa ? i : null;
        const etter = gjestLinjer(g).length;
        R.vis();
        if (pa) R.lyd.pop();
        else R.lyd.takk();
        R.vibrer(pa ? 12 : 6);
        if (nett) {
          // On the net the marks stay on this phone, and the card is ready when they make up the goal.
          lagreMine(S);
          if (kunne || !kanRope(S.spill, g)) return;
          R.lyd.riktig();
          R.vibrer([40, 40, 80]);
          const knapp = R.$("#bb-bingo");
          if (knapp) knapp.classList.add("pop");
          return R.si(R.t("Du har {maal}! Trykk BINGO!", { maal: MAAL[S.spill.maal].kort }));
        }
        if (etter > for_ && etter > g.feiret) {
          g.feiret = etter;
          R.lagre();
          R.lyd.riktig();
          R.vibrer([40, 40, 80]);
          const knapp = R.$("#bb-bingo");
          if (knapp) knapp.classList.add("pop");
          R.si(R.t("Hel rekke! Rop BINGO!"));
        }
        if (g.modus === "fest" && pa && g.merket.length === 16) R.gaTil("bingo");
      },
      bingo(el, e, S) {
        if (paNett(S.spill)) return nettRop(S);
        const g = S.gjest;
        if (!gjestLinjer(g).length) return;
        if (g.modus === "fest") return R.gaTil("bingo");
        R.lyd.fanfare();
        R.vibrer([60, 30, 120]);
        R.konfetti();
        R.ark(`
          <h2 id="ark-tittel" class="bb-rop">${esc(R.t("BINGO!"))}</h2>
          <p class="ingress">${esc(R.t("Rop det høyt – og vis brettet ditt til verten."))}</p>
          <p class="bb-ark-nr"><small>${esc(R.t("Brettnummer"))}</small><b>${g.nr}</b></p>
          <p class="hjelp">${esc(R.t("Verten skriver nummeret og sjekker tallene dine."))}</p>
          <button class="knapp" data-h="lukk-ark">${esc(R.t("Tilbake til brettet"))}</button>`);
      },
      async forlat(el, e, S) {
        const fortsatt = R.vakt();
        if ((await R.bekreft(R.t("Forlate spillet?"), R.t("Brettet ditt er låst til denne mobilen. Blir du med igjen med samme kode, får du det samme brettet."), R.t("Forlat"), R.t("Bli"))) && fortsatt()) {
          S.gjest = null;
          R.slippVaken();
          R.gaTil("hjem");
        }
      },

      // On the net
      "n-trekk"(el, e, S) {
        const sp = S.spill;
        if (!styrer(sp) || sp.fase !== "trekk" || performance.now() - sisteTrekk < 800) return;
        if (R.nett.send({ ball: sp.trukket })) sisteTrekk = performance.now();
      },
      "n-videre"(el, e, S) {
        const sp = S.spill;
        if (styrer(sp) && sp.fase === "bingo") R.nett.send({ videre: sp.steg });
      },
      "n-slutt"(el, e, S) {
        const sp = S.spill;
        if (styrer(sp) && (sp.fase === "bingo" || sp.trukket >= BALLER)) R.nett.send({ slutt: sp.steg });
      },
      "n-tavla": (el, e, S) => (paNett(S.spill) ? R.ark(tavleArk(S.spill)) : null),
    }),

    // The pure parts, for the unit tests (test/bingoballen.test.mjs).
    kjerne: { tallbrett, festbrett, hele, LINJER, sjekkBrett, oppfyller, lagKode, lesKode, nyttNr, KODELENGDE, TEMAER, BOKSTAVER },
  };

  // The cell that was just marked gets a little stamp animation (once).
  let sistMerket = null;

  // How many numbers a card lacks for the current goal (best line, best two lines, or the whole card).
  function manglerTil(res, maal) {
    if (maal === "full") return 25 - res.merket.size;
    const mangel = LINJER[5].map((l) => l.filter((i) => !res.merket.has(i)).length).sort((a, b) => a - b);
    return maal === "to" ? mangel[0] + mangel[1] : mangel[0];
  }

  // Remember which game screen was open, so «Fortsett» on the home screen returns to it.
  SPILLSKJERMER.forEach((navn) => {
    const sk = DEF.skjermer[navn];
    const inn = sk.inn;
    sk.inn = (S) => {
      if (S.spill && !S.spill.nett) S.spill.skjerm = navn; // (a match on the net is not «continued»)
      if (inn) inn(S);
    };
  });

  R.start(DEF);
})();
