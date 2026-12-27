/* Bableren — nonsense that turns into sense when you say it out loud.
   One phone. The reader reads the babble aloud, again and faster, until someone hears what it
   really says. «Vis svaret» stops the clock and shows the answer; the group says whether they had
   it. Two ways to play: teams against each other, or everybody together against the clock.
   On the net everyone has the same card on their own phone and types what they hear; the first one
   right gets the most points (R.nettSvar, rusj/kit/nettsvar.js). The adult pack is never in a room.

   The rules are pure functions on window.RusjBableren, so test/bableren.test.mjs can load this
   file in node:vm without the kit. */
(function () {
  "use strict";

  // ---------- Rules (no kit, no DOM) ----------

  const TIDER = [60, 90, 120];
  const LAG = [2, 3, 4];
  const RUNDER = [1, 5]; // min, max rounds
  const NIVA = ["lett", "stigende", "vanskelig"];

  const M = {
    TIDER,
    LAG,
    RUNDER,
    NIVA,
    // The levels (1 easy … 4 very hard) the next card may have. «Stigende» starts every turn easy and
    // gets harder for each card on the turn's list, the same for every team.
    nivaer(niva, n) {
      if (niva === "lett") return [1, 2];
      if (niva === "vanskelig") return [3, 4];
      return [Math.min(4, 1 + Math.floor(n / 2))];
    },
    // A new game from the setup. Together is one «team» against the clock.
    nyttSpill(o) {
      const lag = o.modus === "lag" ? o.lag : 1;
      return {
        modus: o.modus === "lag" ? "lag" : "sammen",
        pakker: o.pakker.slice(),
        runder: o.runder,
        tid: o.tid,
        niva: NIVA.includes(o.niva) ? o.niva : "stigende",
        turNr: 0, // the turn being played (0, 1, 2 …); the team is turNr % poeng.length
        poeng: Array(lag).fill(0),
        beste: 0, // most cards in one turn this game
        tur: null, // the turn on the clock (startTur), or null between turns
        telt: false, // «ferdig» has been counted (after the first round)
        ferdig: false,
      };
    },
    lag: (sp) => sp.turNr % sp.poeng.length,
    runde: (sp) => Math.floor(sp.turNr / sp.poeng.length) + 1,
    // kort: the first card's number.
    startTur(sp, kort) {
      sp.tur = { igjen: sp.tid, kort, vist: false, hint: false, pause: false, slutt: false, logg: [] };
    },
    // The card on the table is done: ok (they had it) or not. `kort`: the next one.
    svar(sp, ok, kort) {
      const t = sp.tur;
      if (!t || t.slutt) return false;
      t.logg.push({ k: t.kort, ok: !!ok });
      Object.assign(t, { kort, vist: false, hint: false });
      return true;
    },
    // The clock ran out: the card on the table goes in the list, not solved.
    tidUte(sp) {
      const t = sp.tur;
      if (!t || t.slutt) return false;
      t.logg.push({ k: t.kort, ok: false });
      Object.assign(t, { kort: null, igjen: 0, vist: false, hint: false, pause: false, slutt: true });
      return true;
    },
    // A wrong tap is put right in the list after the turn.
    rett(sp, n) {
      const t = sp.tur;
      if (!t || !t.slutt || !t.logg[n]) return false;
      t.logg[n].ok = !t.logg[n].ok;
      return true;
    },
    turPoeng: (sp) => (sp.tur ? sp.tur.logg.filter((x) => x.ok).length : 0),
    erSiste: (sp) => sp.turNr + 1 >= sp.poeng.length * sp.runder,
    // The turn's points count, and the turn goes on. Returns true when the game is over.
    ferdigTur(sp) {
      const n = M.turPoeng(sp);
      sp.poeng[M.lag(sp)] += n;
      sp.beste = Math.max(sp.beste, n);
      const siste = M.erSiste(sp);
      sp.tur = null;
      if (siste) sp.ferdig = true;
      else sp.turNr += 1;
      return siste;
    },
    vinnere(sp) {
      const topp = Math.max(0, ...sp.poeng);
      return topp > 0 ? sp.poeng.map((p, i) => (p === topp ? i : -1)).filter((i) => i >= 0) : [];
    },
    // On the net: how many cards and how long each, from the same setup (rounds and time per turn).
    nettKort: (runder) => 5 * runder,
    nettTid: (tid) => ({ 60: 45, 90: 60, 120: 90 })[tid] || 60,
    // … and the levels card number nr (0, 1 …) of `antall` may have: «Stigende» rises over the match.
    nettNivaer: (niva, nr, antall) => (niva === "stigende" ? [Math.min(4, 1 + Math.floor((4 * nr) / antall))] : M.nivaer(niva, nr)),
  };
  window.RusjBableren = M;

  const R = window.Rusj;
  if (!R) return; // loaded by the unit tests

  // ---------- The game ----------

  const D = window.RUSJ_DATA.kort;
  const esc = R.esc;
  // All cards in one list, so the deck remembers what has been shown.
  const ALLE = [];
  D.pakker.forEach((p) => p.kort.forEach((k) => ALLE.push({ p: p.id, b: k.b, s: k.s, h: k.h, n: k.n })));
  const pakke = (id) => D.pakker.find((p) => p.id === id);
  // The adult pack sits behind the same 18+ question as the drinking games (R.felles.over18) and is
  // never chosen from the start.
  const voksen = (id) => !!(pakke(id) && pakke(id).voksen);
  const OPPSETT = () => ({ modus: "lag", lag: 2, runder: 2, tid: 90, niva: "stigende", pakker: D.pakker.filter((p) => !p.voksen).map((p) => p.id) });
  const stokk = R.kortstokk("kort", ALLE.length);
  const pagar = (S) => !!(S.spill && !S.spill.ferdig);
  const paNett = (S) => !!S.spill && S.spill.modus === "nettsvar"; // (a match in a room: its own screens)
  const KLOKKE = "bab-tid";
  const ADRESSE = location.origin + R.forside + ((R.sprak !== "nb" && window.RUSJ_SPILL && window.RUSJ_SPILL.slug) || "bableren") + "/";
  let opptatt = false; // a card is flying, or the countdown runs
  let fersk = false; // the turn starts now (not a turn we come back to)
  let H;

  const lagNavn = (l) => R.t("Lag {farge}", { farge: R.LAG[l].navn });
  const hvem = (sp) => (sp.modus === "lag" ? lagNavn(M.lag(sp)) : R.t("Alle sammen"));
  const rundeTekst = (sp) => R.t("Runde {n} av {av}", { n: M.runde(sp), av: sp.runder });
  const NIVANAVN = [R.t("Lett"), R.t("Middels"), R.t("Vanskelig"), R.t("Svært vanskelig")];
  const kortOrd = (n) => R.flertall(n, "kort", "kort");

  // ---------- Record (this phone): most cards in one turn, per turn length ----------

  const rekordNokkel = (tid) => "bableren.rekord." + tid;
  const lesRekord = (tid) => {
    const n = Number(R.les(rekordNokkel(tid), 0));
    return Number.isInteger(n) && n > 0 ? n : 0;
  };

  // The next card from the chosen packs at the right level, never one already on this turn's list.
  function trekk(sp) {
    const valgt = new Set(sp.pakker);
    const brukt = new Set(sp.tur ? [sp.tur.kort, ...sp.tur.logg.map((x) => x.k)] : []);
    const niva = M.nivaer(sp.niva, sp.tur ? sp.tur.logg.length + 1 : 0);
    // A pack may have no card left at the level: then the nearest level that has one.
    const avstand = (n) => Math.min(...niva.map((x) => Math.abs(x - ALLE[n].n)));
    let i = -1;
    for (let d = 0; d < 4 && i < 0; d++) i = stokk.neste((n) => valgt.has(ALLE[n].p) && avstand(n) === d && !brukt.has(n));
    if (i < 0) i = stokk.neste((n) => valgt.has(ALLE[n].p));
    return i;
  }

  // ---------- The clock ----------

  const klokke = () => R.timer(KLOKKE);
  function startKlokke(S) {
    const sp = S.spill;
    const t = sp.tur;
    const gml = klokke();
    if (gml) gml.stopp();
    const k = new R.Timer({
      id: KLOKKE,
      sekunder: Math.max(1, t.igjen),
      visning: "sek",
      vedTikk: (sek) => {
        if (S.spill === sp && sp.tur === t && !t.slutt) {
          t.igjen = sek;
          R.lagre();
        }
      },
      vedSlutt: () => {
        if (S.spill !== sp || sp.tur !== t || !M.tidUte(sp)) return;
        R.gaTil("tur");
        R.si(R.t("Tiden er ute!"));
      },
    });
    k.total = sp.tid; // the ring shows the whole turn, also after a stop
    k.start();
  }
  function stoppKlokke(S) {
    const k = klokke();
    const t = S.spill && S.spill.tur;
    if (!k) return;
    if (t && !t.slutt) t.igjen = Math.max(1, Math.ceil(k.igjen));
    k.stopp();
  }
  function pause(S) {
    const t = S.spill && S.spill.tur;
    if (paNett(S) || S.skjerm !== "tur" || !t || t.slutt || t.vist || t.pause) return;
    stoppKlokke(S);
    t.pause = true;
    R.vis();
  }
  // A phone that is locked or switches app in the middle of a turn pauses it.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && R.S) pause(R.S);
  });

  // ---------- Pieces ----------

  function stilling(sp) {
    if (sp.modus !== "lag") return "";
    return `<ul class="bab-stilling" aria-label="${esc(R.t("Poeng"))}">${sp.poeng
      .map((p, l) => `<li class="${l === M.lag(sp) ? "na" : ""}" style="--lf: ${R.LAG[l].farge}"><b>${p}</b><small>${esc(R.LAG[l].navn)}</small></li>`)
      .join("")}</ul>`;
  }

  function status(sp, t) {
    return `<div class="bab-status">
        ${R.ui.timer({ id: KLOKKE, sekunder: t.igjen, visning: "sek", alene: true })}
        <div class="bab-status-tekst"><p class="etikett">${esc(hvem(sp))}</p><p class="bab-antall"><b>${M.turPoeng(sp)}</b> ${esc(R.t("riktige"))}</p></div>
      </div>`;
  }

  // The card k: the babble, and with t.vist the answer; t.hint shows the hint.
  function kortet(k, t) {
    const p = pakke(k.p);
    const lengste = Math.max(5, ...k.b.split(" ").map((o) => o.length));
    return R.ui.storkort({
      etikett: `${p.ikon} ${p.navn}`,
      nr: NIVANAVN[k.n - 1],
      tekstHtml: t.vist
        ? `<span class="bab-babbel liten">${esc(k.b)}</span><span class="bab-svar">${esc(k.s)}</span>`
        : `<span class="bab-babbel${k.b.length > 24 ? " lang" : ""}" style="--tegn: ${lengste}">${esc(k.b)}</span>`,
      fotHtml: !t.vist && t.hint ? `<span class="bab-hint">💡 ${esc(k.h)}</span>` : "",
      klasse: "bab-kort" + (t.vist ? " vist" : ""),
    });
  }

  function turListe(sp, t) {
    return `<ul class="bab-liste">${t.logg
      .map(
        (x, n) =>
          `<li><button class="bab-rad${x.ok ? " ok" : ""}" data-h="rett" data-v="${n}" aria-pressed="${x.ok}"><span class="bab-merke" aria-hidden="true">${x.ok ? "✓" : "–"}</span><span class="bab-rad-tekst"><b>${esc(ALLE[x.k].s)}</b><small>${esc(ALLE[x.k].b)}</small></span></button></li>`,
      )
      .join("")}</ul>`;
  }

  function turSlutt(sp, t) {
    const n = M.turPoeng(sp);
    return `
      <div class="bab-slutt-hode">
        <p class="etikett">${esc(R.t("Tiden er ute!"))}</p>
        <h1 id="skjerm-tittel">${esc(sp.modus === "lag" ? R.t("+{n} til {lag}", { n, lag: hvem(sp) }) : R.t("Dere klarte {kort}", { kort: kortOrd(n) }))}</h1>
        <p class="hjelp">${esc(R.t("Trykk på et kort for å rette det."))}</p>
      </div>
      ${turListe(sp, t)}
      ${R.ui.dokk(R.ui.knapp(M.erSiste(sp) ? R.t("Til kåringen") : R.t("Neste tur"), "videre"), R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
  }

  // The turn's points count: record, statistics, then the next turn or Kåringen.
  function lukkTur(S, tidlig) {
    const sp = S.spill;
    const n = M.turPoeng(sp);
    if (n > lesRekord(sp.tid)) R.skriv(rekordNokkel(sp.tid), n);
    const siste = M.ferdigTur(sp);
    if (!tidlig && !sp.telt && (siste || M.runde(sp) > 1)) {
      sp.telt = true;
      R.statistikk("ferdig", { modus: sp.modus, lag: sp.poeng.length, tid: sp.tid }, { underveis: true });
    }
    return siste;
  }
  const rader = (sp) => sp.poeng.map((poeng, lag) => ({ lag, poeng }));
  function tilKaringen(S, tidlig) {
    const sp = S.spill;
    sp.ferdig = true;
    sp.tur = null;
    R.stoppTimere();
    R.slippVaken();
    R.statistikk("slutt", { modus: sp.modus, runder: sp.runder, tidlig: !!tidlig });
    if (sp.modus === "lag") R.kveld.registrer(rader(sp));
    R.gaTil("slutt");
  }
  const sum = (sp) => sp.poeng.reduce((a, b) => a + b, 0);
  function tittelSlutt(sp) {
    if (sp.modus !== "lag") return R.t("Dere klarte {kort}", { kort: kortOrd(sum(sp)) });
    const v = M.vinnere(sp);
    return v.length ? R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(v.map(lagNavn)), n: v.length }) : R.t("Ingen poeng denne gangen");
  }

  // ---------- On the net (R.nettSvar, rusj/kit/nettsvar.js) ----------

  const NIVAVALG = { lett: R.t("Lett"), stigende: R.t("Stigende"), vanskelig: R.t("Vanskelig") };
  const FAMILIE = D.pakker.filter((p) => !p.voksen).map((p) => p.id);
  // «10 kort · 60 s per kort»: what the setup gives in a room.
  const nettLinje = (runder, tid) => `${kortOrd(M.nettKort(runder))} · ${R.t("{n} s per kort", { n: M.nettTid(tid) })}`;
  const NS =
    R.nett && R.nettSvar
      ? R.nettSvar({
          id: "bableren",
          oppsett: ({ oppsett: o }) => ({ runder: o.runder, tid: o.tid, niva: o.niva, pakker: o.pakker.filter((id) => !voksen(id)), ...(o.pakker.some(voksen) ? { voksen: 1 } : {}) }),
          oppsettTekst(o) {
            const x = NS.les(o);
            return [nettLinje(x.runder, x.turtid), NIVAVALG[x.niva], o.voksen ? R.t("uten 18+-pakken") : ""].filter(Boolean).join(" · ");
          },
          les: (o) => NS.les(o),
          trekk(sp, nr, { brukt, sett }) {
            const niva = M.nettNivaer(sp.niva, nr, sp.kort);
            const avstand = (k) => Math.min(...niva.map((x) => Math.abs(x - k.n)));
            const mulige = ALLE.filter((k) => sp.pakker.includes(k.p) && !voksen(k.p) && !brukt(k.s));
            const nye = mulige.filter((k) => !sett(k.s));
            // The right level first, then a card nobody here has seen, then the nearest level.
            for (const liste of [nye.filter((k) => !avstand(k)), mulige.filter((k) => !avstand(k)), mulige.slice().sort((a, b) => avstand(a) - avstand(b)).slice(0, 5)])
              if (liste.length) {
                const { p, b, s, h, n } = liste[Math.floor(Math.random() * liste.length)];
                return { p, b, s, h, n };
              }
            return null;
          },
          // (From another phone, maybe with other cards: only the shape is checked, and never the adult pack.)
          kort(c) {
            const [b, s, h] = [c.b, c.s, c.h].map((x) => (typeof x === "string" ? R.nett.tekst(x, 60) : ""));
            if (!b || !s || b.split(" ").some((o) => o.length > 14) || ![1, 2, 3, 4].includes(c.n)) return null;
            return { p: FAMILIE.includes(c.p) ? c.p : FAMILIE[0], b, s, h, n: c.n };
          },
          svar: (tekst, k, l) => R.nettSvar.sjekk(tekst, k.s, l, { kort: k.b }),
          andre: () => ALLE.map((k) => k.s),
          kortHtml: (k, o) => kortet(k, o),
          kortTekst: (k) => k.b,
          hint: (k) => k.h,
          klar: [R.t("Alle får det samme tullkortet på sin egen mobil."), R.t("Les det høyt for deg selv, fort og flytende."), R.t("Skriv hva du hører. Raskest riktig svar gir flest poeng!")],
          felt: R.t("Hva hører du?"),
          plass: R.t("Jeg hører …"),
          ingen: R.t("Ingen hørte den!"),
        })
      : null;
  if (NS)
    // The room's setup as every phone reads it (it came from the host's phone: anything may be in it).
    NS.les = (o) => {
      const runder = R.klamp(Math.round(Number(o.runder)) || 2, RUNDER[0], RUNDER[1]);
      const turtid = TIDER.includes(o.tid) ? o.tid : 90;
      const pakker = Array.isArray(o.pakker) ? FAMILIE.filter((id) => o.pakker.includes(id)) : [];
      return { runder, turtid, kort: M.nettKort(runder), tid: M.nettTid(turtid), niva: NIVA.includes(o.niva) ? o.niva : "stigende", pakker: pakker.length ? pakker : FAMILIE.slice() };
    };

  // ---------- Start ----------

  R.start({
    id: "bableren",
    versjon: 1,
    pagar,

    tilstand: () => ({ oppsett: OPPSETT(), spill: null }),

    lastet(S) {
      const o = (S.oppsett = Object.assign(OPPSETT(), S.oppsett));
      if (!["lag", "sammen"].includes(o.modus)) o.modus = "lag";
      if (!LAG.includes(o.lag)) o.lag = 2;
      if (!TIDER.includes(o.tid)) o.tid = 90;
      if (!NIVA.includes(o.niva)) o.niva = "stigende";
      o.runder = R.klamp(Math.round(Number(o.runder)) || 2, RUNDER[0], RUNDER[1]);
      o.pakker = (Array.isArray(o.pakker) ? o.pakker : []).filter((id) => pakke(id) && (!voksen(id) || R.felles.over18));
      if (!o.pakker.length) o.pakker = OPPSETT().pakker;
      const sp = S.spill;
      const heltall = (n) => Number.isInteger(n) && n >= 0;
      const ok =
        sp &&
        ["lag", "sammen"].includes(sp.modus) &&
        Array.isArray(sp.pakker) &&
        Array.isArray(sp.poeng) &&
        (sp.modus === "lag" ? LAG.includes(sp.poeng.length) : sp.poeng.length === 1) &&
        sp.poeng.every(heltall) &&
        heltall(sp.turNr) &&
        TIDER.includes(sp.tid) &&
        heltall(sp.runder) &&
        sp.runder >= 1;
      if (ok) {
        // A game with the adult pack, opened again after the 18+ answer has run out (a child may have
        // the phone now): the pack and a turn with its cards go; with no other pack the game goes.
        sp.pakker = sp.pakker.filter((id) => pakke(id) && (!voksen(id) || R.felles.over18));
        const lov = (k) => k == null || !ALLE[k] || !voksen(ALLE[k].p) || R.felles.over18;
        if (sp.tur && !(lov(sp.tur.kort) && Array.isArray(sp.tur.logg) && sp.tur.logg.every((x) => x && lov(x.k)))) sp.tur = null;
      }
      if (!ok || !sp.pakker.length) S.spill = null;
      else if (sp.tur) {
        const t = sp.tur;
        const god = Array.isArray(t.logg) && t.logg.every((x) => x && ALLE[x.k]) && (t.slutt || (ALLE[t.kort] && Number(t.igjen) > 0));
        if (!god) sp.tur = null;
        else if (!t.slutt && !t.vist) t.pause = true; // a reload in the middle of a turn: the clock waits
      }
      if (!S.spill && ["gi", "tur", "slutt"].includes(S.skjerm)) S.skjerm = "hjem";
      else if (S.skjerm === "tur" && S.spill && !S.spill.tur) S.skjerm = "gi";
    },

    nett: NS ? NS.nett : undefined,

    regler: {
      intro: R.t("Kortene ser ut som tull. Men leser du dem høyt, dukker det opp noe ekte."),
      steg: [
        [R.t("Les tullet høyt"), R.t("Én leser kortet høyt for laget sitt. Les det igjen, fortere og mer flytende.")],
        [R.t("Hør hva det er"), R.t("«Hell i kopp ter» … helikopter! Alle på laget kan rope, også den som leser.")],
        [R.t("Vis svaret"), R.t("Trykk «Vis svaret». Klokka stopper mens dere sjekker. Hadde dere det, får laget ett poeng.")],
      ],
      tips: [
        R.t("Med «Stigende» starter hver tur lett. For hvert kort blir det vanskeligere."),
        R.t("Pakken merket 18+ er bare for voksne. Mobilen spør om alder før dere kan velge den."),
        R.t("Lytt til lyden og glem skrivemåten. Mellomrommene er satt feil med vilje."),
        R.t("Helt fast? «Hint» sier hva slags ting det er, og «Hopp over» gir et nytt kort."),
        R.t("Kortene er skrevet for vanlig østnorsk uttale. På dialekt blir det enda morsommere."),
        R.t("Trykket feil? Rett det i lista når turen er over."),
        R.t("Spill «Sammen» hvis dere er få: hvor mange kort klarer dere på én tur?"),
        ...(NS
          ? [
              R.t("På nett får alle samme kort på hver sin mobil og skriver det de hører. Den første med riktig svar får 5 poeng, de neste 4, 3 og 2. Små skrivefeil gjør ingenting."),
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
          const rek = Math.max(...TIDER.map(lesRekord));
          return R.ui.spillhjem({
            slagordHtml: `${esc(R.t("«Hell i kopp ter» …"))}<br><em>${esc(R.t("… helikopter!"))}</em>`,
            knapperHtml: R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst: pagar(S) ? R.t("Fortsett · runde {n} av {av}", { n: M.runde(S.spill), av: S.spill.runder }) : "",
              ekstraHtml: (R.nett ? R.nett.knapp() : "") + R.ui.lenke(R.t("Slik spiller du"), "regler"),
            }),
            merker: [["2–20", R.t("spillere")], [String(ALLE.length), R.t("kort")], rek ? [String(rek), R.t("på én tur (rekord)")] : ["0", R.t("reklame")]],
          });
        },
        inn: () => R.slippVaken(),
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const o = S.oppsett;
          const lag = o.modus === "lag";
          return `
          <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
          <section class="seksjon">
            <h2>${esc(R.t("Hvordan vil dere spille?"))}</h2>
            ${R.ui.fliser(
              "modus",
              [
                { v: "lag", tittel: R.t("Lag mot lag"), tekst: R.t("Fra fire spillere"), ikon: "⚔️" },
                { v: "sammen", tittel: R.t("Sammen"), tekst: R.t("Alle mot klokka, fra to"), ikon: "🤝" },
              ],
              o.modus,
            )}
          </section>
          ${lag ? `<section class="seksjon"><h2>${esc(R.t("Antall lag"))}</h2>${R.ui.seg("lag", LAG.map((n) => [String(n), R.t("{n} lag", { n })]), String(o.lag), { etikett: R.t("Antall lag") })}</section>` : ""}
          <section class="seksjon">
            <h2>${esc(R.t("Hvor vanskelig?"))}</h2>
            ${R.ui.seg("niva", [["lett", R.t("Lett")], ["stigende", R.t("Stigende")], ["vanskelig", R.t("Vanskelig")]], o.niva, { etikett: R.t("Hvor vanskelig?") })}
            <p class="hjelp">${esc(o.niva === "lett" ? R.t("Bare lette og middels kort. Fint med barn.") : o.niva === "vanskelig" ? R.t("Bare vanskelige og svært vanskelige kort.") : R.t("Hver tur starter lett og blir svært vanskelig."))}</p>
          </section>
          <section class="seksjon">
            <h2>${esc(R.t("Tid per tur"))}</h2>
            ${R.ui.seg("tid", TIDER.map((n) => [String(n), R.t("{n} s", { n })]), String(o.tid), { etikett: R.t("Tid per tur") })}
          </section>
          <section class="seksjon">
            <h2>${esc(R.t("Runder"))}</h2>
            <div class="bab-teller">${R.ui.teller("runder", o.runder, RUNDER[0], RUNDER[1], { vis: (v) => R.flertall(v, "runde", "runder"), minus: R.t("Færre runder"), pluss: R.t("Flere runder") })}</div>
          </section>
          <section class="seksjon">
            <div class="seksjon-hode"><h2>${esc(R.t("Velg pakker"))}</h2><span class="tall">${esc(R.t("{n} valgt", { n: o.pakker.length }))}</span></div>
            ${R.ui.fliser(
              "pakke",
              D.pakker.map((p) => ({ v: p.id, tittel: p.navn, tekst: `${p.tekst} · ${p.kort.length}`, ikon: p.ikon })),
              o.pakker,
            )}
          </section>
          ${NS ? `<p class="hjelp bab-nett">${esc(R.t("🌐 På nett: {oppsett}, alle mot alle, uten 18+-pakken.", { oppsett: nettLinje(o.runder, o.tid) }))}</p>` : ""}
          ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start", { av: !o.pakker.length }))}`;
        },
      },

      // Between turns: the score, and which team reads next.
      gi: {
        tittel: (S) => (S.spill ? rundeTekst(S.spill) : null),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const lag = sp.modus === "lag";
          return `
            ${stilling(sp)}
            <div class="bab-gi"${lag ? ` style="--lf: ${R.LAG[M.lag(sp)].farge}"` : ""}>
              ${R.figur()}
              <p class="etikett">${esc(lag ? R.t("Gi mobilen til") : R.t("Klare for tull?"))}</p>
              <h1 id="skjerm-tittel">${esc(hvem(sp))}</h1>
              <p class="bab-gi-tekst">${esc(R.t("Én leser høyt. Alle på laget lytter og roper det de hører."))}</p>
            </div>
            ${R.ui.dokk(R.ui.knapp(R.t("Start turen · {n} s", { n: sp.tid }), "start-tur"), R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
        },
        inn: () => R.holdVaken(),
      },

      tur: {
        tittel: (S) => (S.spill ? rundeTekst(S.spill) : null),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const t = sp.tur;
          if (t.slutt) return turSlutt(sp, t);
          if (t.pause)
            return `
              ${status(sp, t)}
              <div class="bab-pause">${R.figur()}<h1 id="skjerm-tittel">${esc(R.t("Pause"))}</h1><p class="hjelp">${esc(R.t("Kortet er skjult til dere fortsetter."))}</p></div>
              ${R.ui.dokk(R.ui.knapp(R.t("Fortsett turen"), "fortsett-tur"), R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
          if (t.vist)
            return `
              ${status(sp, t)}
              <h1 class="vh" id="skjerm-tittel">${esc(R.t("Hadde dere det?"))}</h1>
              ${kortet(ALLE[t.kort], t)}
              <p class="bab-sporsmal" aria-hidden="true">${esc(R.t("Hadde dere det?"))}</p>
              ${R.ui.dokk(`<div class="knapprad bab-janei">${R.ui.knapp(R.t("Nei"), "svar", { v: "nei", variant: "papir", stille: true })}${R.ui.knapp(R.t("Ja!"), "svar", { v: "ja", variant: "mynte", stille: true })}</div>`)}`;
          return `
            ${status(sp, t)}
            <h1 class="vh" id="skjerm-tittel">${esc(R.t("Les høyt"))}</h1>
            ${kortet(ALLE[t.kort], t)}
            ${R.ui.dokk(
              R.ui.knapp(R.t("Vis svaret"), "vis-svar"),
              R.ui.lenkerad(t.hint ? "" : R.ui.lenke(R.t("Hint"), "hint"), R.ui.lenke(R.t("Hopp over"), "hopp"), R.ui.lenke(R.t("Pause"), "pause")),
            )}`;
        },
        inn(S) {
          const t = S.spill.tur;
          if (fersk) startKlokke(S);
          else if (!t.slutt && !t.vist && !t.pause) {
            t.pause = true; // back from another screen: the clock waits
            R.vis();
          }
          fersk = false;
          R.holdVaken();
        },
        etter() {
          const k = klokke();
          if (k) k.tegn();
        },
        ut(S) {
          const t = S.spill && S.spill.tur;
          if (!t || t.slutt || t.vist) return;
          stoppKlokke(S);
          t.pause = true;
        },
      },

      slutt: {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis(S) {
          const sp = S.spill;
          const lag = sp.modus === "lag";
          const bra = sum(sp) > 0;
          return `
            ${R.ui.banner({
              klasse: "aksent",
              etikett: R.flertall(sp.runder, "runde", "runder"),
              tittel: tittelSlutt(sp),
              tekst: bra ? R.t("Beste tur: {kort}.", { kort: kortOrd(sp.beste) }) : R.t("Les litt fortere neste gang, så løsner det!"),
              stemning: bra ? "jubel" : "",
            })}
            ${lag && bra ? R.ui.pall(rader(sp)) : ""}
            ${lag ? R.ui.poengliste(rader(sp)) : ""}
            ${bra ? `<div class="bab-del">${R.ui.knapp2(R.t("Del resultatet"), "del", { ikon: "📣" })}</div>` : ""}
            ${R.ui.flereSpill({ antall: lag ? sp.poeng.length * 2 : 2 })}
            ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
        },
        inn(S) {
          if (sum(S.spill)) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
        },
      },
    },

    felt: NS ? NS.felt : {},
    skjema: NS ? NS.skjema : {},

    handlinger: (H = {
      ...(NS ? NS.handlinger : {}),
      async nytt(el, e, S) {
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        if (pagar(S)) S.spill = null;
        R.gaTil("oppsett");
      },
      fortsett(el, e, S) {
        if (pagar(S)) R.gaTil(S.spill.tur ? "tur" : "gi");
      },
      // The rules sheet in the middle of a turn: the clock waits.
      regler(el, e, S) {
        pause(S);
        R.visRegler();
      },
      modus(el, e, S) {
        S.oppsett.modus = el.dataset.v === "sammen" ? "sammen" : "lag";
        R.vis();
      },
      lag(el, e, S) {
        const n = Number(el.dataset.v);
        if (LAG.includes(n)) S.oppsett.lag = n;
        R.vis();
      },
      tid(el, e, S) {
        const n = Number(el.dataset.v);
        if (TIDER.includes(n)) S.oppsett.tid = n;
        R.vis();
      },
      runder(el, e, S) {
        S.oppsett.runder = R.klamp(S.oppsett.runder + Number(el.dataset.v), RUNDER[0], RUNDER[1]);
        R.vis();
      },
      niva(el, e, S) {
        if (NIVA.includes(el.dataset.v)) S.oppsett.niva = el.dataset.v;
        R.vis();
      },
      async pakke(el, e, S) {
        const id = el.dataset.v;
        const v = S.oppsett.pakker;
        // The adult pack: the same 18+ question as the drinking games, once per phone.
        if (voksen(id) && !R.felles.over18) {
          const fortsatt = R.vakt();
          const ja = await R.bekreft(R.t("Er alle 18 år eller eldre?"), R.t("Denne pakken er bare for voksne. Kortene er frekke og handler om sex og flørting."), R.t("Ja, alle er over 18"), R.t("Nei"));
          if (!ja || !fortsatt()) return;
          R.lagreFelles({ over18: true });
          R.statistikk("alder18");
        }
        S.oppsett.pakker = v.includes(id) ? v.filter((x) => x !== id) : [...v, id];
        R.vis();
      },
      start(el, e, S) {
        const o = S.oppsett;
        if (!o.pakker.length) return;
        S.spill = M.nyttSpill(o);
        R.statistikk("start", { modus: o.modus, lag: S.spill.poeng.length, runder: o.runder, tid: o.tid, niva: o.niva, pakker: o.pakker.length, voksen: o.pakker.some(voksen) });
        R.gaTil("gi");
      },
      async "start-tur"(el, e, S) {
        const sp = S.spill;
        if (opptatt || !pagar(S) || sp.tur) return;
        opptatt = true;
        const fortsatt = R.vakt();
        let klar = false;
        try {
          klar = await R.nedtelling(["3", "2", "1", R.t("LES!")], 700);
        } finally {
          opptatt = false;
        }
        if (!klar || !fortsatt() || S.spill !== sp || sp.tur) return;
        M.startTur(sp, trekk(sp));
        fersk = true;
        R.gaTil("tur");
      },
      "vis-svar"(el, e, S) {
        const t = S.spill && S.spill.tur;
        if (opptatt || !t || t.slutt || t.vist || t.pause) return;
        stoppKlokke(S);
        t.vist = true;
        R.lyd.snu();
        R.vis();
        R.si(ALLE[t.kort].s);
      },
      hint(el, e, S) {
        const t = S.spill && S.spill.tur;
        if (!t || t.slutt || t.vist || t.pause) return;
        t.hint = true;
        R.lyd.pop();
        R.vis();
        R.si(ALLE[t.kort].h);
      },
      svar(el, e, S) {
        const sp = S.spill;
        const t = sp && sp.tur;
        if (opptatt || !t || t.slutt || !t.vist) return;
        const ok = el.dataset.v === "ja";
        if (ok) {
          R.lyd.riktig();
          R.vibrer(25);
        }
        return nesteKort(S, ok);
      },
      hopp(el, e, S) {
        const t = S.spill && S.spill.tur;
        if (opptatt || !t || t.slutt || t.vist || t.pause) return;
        return nesteKort(S, false);
      },
      pause: (el, e, S) => pause(S),
      "fortsett-tur"(el, e, S) {
        const t = S.spill && S.spill.tur;
        if (!t || t.slutt || !t.pause) return;
        t.pause = false;
        R.vis();
        if (!t.vist) startKlokke(S);
      },
      rett(el, e, S) {
        if (!S.spill || !M.rett(S.spill, Number(el.dataset.v))) return;
        R.lyd.klikk();
        R.vis();
      },
      videre(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || !sp.tur || !sp.tur.slutt) return;
        if (lukkTur(S)) tilKaringen(S);
        else R.gaTil("gi");
      },
      async avslutt(el, e, S) {
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere går rett til kåringen med poengene dere har."), R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || !pagar(S)) return;
        if (S.spill.tur) lukkTur(S, true);
        tilKaringen(S, true);
      },
      del(el, e, S) {
        const sp = S.spill;
        if (!sp || !sum(sp)) return;
        const linjer = [tittelSlutt(sp)];
        if (sp.modus === "lag") linjer.push(...rader(sp).sort((a, b) => b.poeng - a.poeng).map((r) => `${lagNavn(r.lag)}: ${R.flertall(r.poeng, "poeng", "poeng")}`));
        linjer.push(R.t("Beste tur: {kort}.", { kort: kortOrd(sp.beste) }));
        R.del(R.app.navn, [R.t("{navn} – les tullet høyt 🗣️", { navn: R.app.navn }), ...linjer].join("\n"), ADRESSE, { kort: { tittel: R.app.navn, linjer } });
      },
      igjen(el, e, S) {
        S.spill = null;
        H.start(el, e, S);
      },
    }),
  });

  // The card flies out, the next one comes in and the clock runs (again).
  async function nesteKort(S, ok) {
    const sp = S.spill;
    const t = sp.tur;
    opptatt = true;
    const fortsatt = R.vakt();
    try {
      await R.kastKort(ok ? 1 : -1);
    } finally {
      opptatt = false;
    }
    if (S.spill !== sp || sp.tur !== t || t.slutt) return; // the time ran out meanwhile
    M.svar(sp, ok, trekk(sp));
    if (!fortsatt()) {
      t.pause = true;
      return R.lagre();
    }
    R.vis();
    if (!t.pause && !klokke()) startKlokke(S); // «Pause» may have been tapped while the card flew
  }
})();
