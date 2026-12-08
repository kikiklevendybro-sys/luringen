// The common course of an online e2e scenario (test/nett/<id>.mjs) for the card games where
// everyone chooses in secret at the same time and the phones then show the result (Pekefingeren,
// Vinglepetter, Sladrehanken). Three phones.
//
// A's phone has names from the games on one phone and a game saved there; A sets the room up in
// «Gjør klart» (an adult pack: the 18+ question first), types a nickname and makes a room; B and C
// join from the link and see the packs with «(18+)» in the waiting room; a fourth phone is told
// the match has begun. Then the match, every phone doing what its own screen asks – at the same
// time, so the room has to put the choices in order and a choice that came second is sent again by
// the game:
//   - card 1: A chooses alone first. On B and C nothing but the count changes – not the text, not
//     an attribute, not the title – and then they choose at the same time;
//   - B chooses, closes its tab and comes back: the same card, its choice in, nothing to tap;
//   - one card C never answers: the others go on without it («Gå videre uten …»), and C's phone
//     lands on the result too;
//   - a reaction goes across;
//   - with `forlat`: C leaves on purpose and the two others play on to the end; without (a game
//     for three or more): the three play to the end.
// «Kåringen» is the same on every phone; «Ny kamp» starts match 2; one more leaves and the rest
// are told the match is over (too few). Nothing but numbers went out as moves from A's phone, the
// names from A's own games were on no page and in no message, and A's saved game is untouched.
//
// o: {
//   lagret: "pekefingeren.v1",        the game's storage name,
//   offline: async (a) => …           A plays a little on one phone and sets the room up; ends on the home screen,
//   min: 3,                           the fewest seats the game takes,
//   skjermer: ["n-pek", "n-vist"],    the online play screens (not the end screen),
//   slutt: "slutt",                   the end screen,
//   velg: async (p, sp, k) => …       p makes its choice on the choosing screen (mark, then send),
//   valgt: (sp, sete) => bool         that seat's choice is in the room's list,
//   resultat: (sp) => bool            the result of a card is on the table,
//   gjor: async (p, sp) => bool       anything else p's screen asks for (the game's own extra steps), optional,
//   nokkel: (sp) => …                 the part of the state every phone must agree on,
//   forlat: true,                     a play-on game for two or more: C leaves mid-match,
//   sjekk: async (inne, sp) => …      extra checks after every step (optional),
//   kamp2: async (inne) => …          checks on match 2 (optional),
//   maksSteg: 200,
// }
// The pages are driven through hooks all three games share: [data-nett-valg] (the choosing part),
// [data-nett-teller] (the count), [data-nett-sendt] (my choice is in the room's list), .sender (my
// choice is on its way), [data-h="n-lukk"] (go on without the missing ones: after 20 s on the
// card), button[data-h="n-neste"] (the next card: a .knapp for the one who leads; for the others a
// .lenke that appears after 20 s on their screen).
const LOKALE = ["Lokal Alfa", "Lokal Beta", "Lokal Gamma"];

export async function stemRom(t, o) {
  const a = await t.telefon("A");
  const b = await t.telefon("B", { rolig: true });
  const c = await t.telefon("C", { rolig: true });
  const tlf = [a, b, c];
  tlf.forEach((p, i) => (p.sete = i));
  const LAGRET = t.nokkel(o.lagret);
  const SPILLER = JSON.stringify(o.skjermer);
  const nokkel = (sp) => JSON.stringify(o.nokkel(sp));
  const iKamp = `Rusj.nett.aktiv() && ${SPILLER}.includes(Rusj.S.skjerm)`;
  let inne = tlf.slice();
  // Wait until every phone still in has the same state, and no phone has a choice on its way (a
  // copy the room turned down goes again a moment later, in its turn).
  const likt = async (hva) => {
    for (let forsok = 0; forsok < 60; forsok++) {
      const alle = await Promise.all(inne.map(async (p) => nokkel(await p.spill())));
      const sender = await Promise.all(inne.map((p) => p.finnes("#skjerm .sender")));
      if (alle.every((x) => x === alle[0]) && !sender.some(Boolean)) return;
      await t.sov(200);
    }
    t.feil(`Mobilene er uenige etter ${hva}`);
  };
  // (The room takes at most 20 messages per 10 s from one phone: a robot is slowed to a person's pace.)
  const sist = new Map();
  const tempo = async (p) => {
    const vent = (sist.get(p) || 0) + 700 - Date.now();
    if (vent > 0) await t.sov(vent);
    sist.set(p, Date.now());
  };
  const velger = (p) => p.finnes("#skjerm [data-nett-valg]");
  const velg = async (p, k) => {
    await tempo(p);
    await o.velg(p, await p.spill(), k);
    await p.vent(`!document.querySelector("#skjerm [data-nett-valg]")`, 8000).catch(() => t.feil(`${p.navn}: valget ble stående urørt etter trykket`));
  };
  // Everything a page shows or carries, but the count: the text, every attribute, the title.
  const utenTeller = (p) =>
    p.js(`(() => {
      const s = document.querySelector("#skjerm").cloneNode(true);
      for (const el of s.querySelectorAll("[data-nett-teller]")) el.textContent = "";
      return s.innerHTML + " | " + document.querySelector("#topp-tittel").textContent + " | " + document.title;
    })()`);
  // The names from the games on A's own phone are on no page.
  const utenLokale = async (hva) => {
    for (const p of inne) if (await p.js(`document.body.innerText.includes("Lokal ")`)) t.feil(`${p.navn}: et navn fra spillene på A sin mobil står på siden (${hva})`);
  };

  // ---------- On one phone first, then the room ----------
  await a.apne(a.side, LOKALE);
  await o.offline(a);
  await a.ventSkjerm("hjem");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret && JSON.parse(lagret).spill, "Spillet ble ikke lagret før nettkampen");
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");
  // Everything A's phone sends from here on is kept, to be read at the end.
  await a.js(`(() => { const send = WebSocket.prototype.send; window.__sendt = []; WebSocket.prototype.send = function (d) { window.__sendt.push(String(d)); return send.call(this, d); }; })()`);

  const lenke = await t.lagRom(a, null, { kallenavn: "Testspiller A" });
  await t.bliMed(b, lenke, "Testspiller B");
  await a.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 2`, 10000);
  await t.sov(300);
  t.sjekk((await a.finnes('[data-h="nett-start"]')) === (o.min <= 2), o.min <= 2 ? "Verten kan ikke starte med to" : "Verten kan starte med to, men spillet trenger tre");
  await t.bliMed(c, lenke, "Testspiller C");
  await a.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 3 && document.querySelector('[data-h="nett-start"]')`, 10000);
  await b.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 3`, 10000);
  // The waiting room: the nicknames, and the host's packs – the adult one marked.
  const venterom = await b.tekst("#skjerm");
  t.sjekk(["A", "B", "C"].every((x) => venterom.includes(`Testspiller ${x}`)), `Venterommet hos B mangler kallenavn: «${venterom.slice(0, 200)}»`);
  t.sjekk(/\(18\+\)/.test(await b.tekst("#skjerm .seksjon .hjelp")), `Venterommet hos B sier ikke (18+) ved voksenpakken: «${await b.tekst("#skjerm .seksjon .hjelp")}»`);
  await a.bilde("venterom");
  await b.bilde("venterom");
  await a.klikk('[data-h="nett-start"]');
  for (const p of tlf) await p.vent(iKamp, 15000);
  const seter = await Promise.all(tlf.map((p) => p.nettMeg()));
  t.sjekk(seter.join() === "0,1,2", `Plassene er ${seter.join()}`);
  await t.sov(400);
  for (const p of tlf) await p.bilde("kamp-start");
  await t.fullt(lenke);

  // ---------- The match ----------
  let forst = false; // card 1: A alone first, the others' pages checked
  let tilbake = false; // B has closed its tab and come back
  let uten = false; // one card went on without C
  let reaksjon = false;
  let ute = false; // C has left (play-on games)
  let kort = 0; // results seen
  let bilder = 0;
  for (let steg = 0; steg < (o.maksSteg || 200); steg++) {
    const skjermer = await Promise.all(inne.map((p) => p.skjerm()));
    if (skjermer.every((s) => s === o.slutt)) break;
    const sp = await a.spill();
    await utenLokale(`steg ${steg}`);
    const velgere = [];
    for (const p of inne) if (await velger(p)) velgere.push(p);

    if (!forst && velgere.length === 3) {
      // A chooses alone. When the choice has reached B and C, their pages are what they were –
      // but for the count.
      forst = true;
      const for_ = await Promise.all([b, c].map(utenTeller));
      const teller = await b.tekst("#skjerm [data-nett-teller]");
      await velg(a, { steg });
      for (const p of [b, c]) await p.vent(`(${o.valgt})(Rusj.S.spill, 0)`, 10000).catch(() => t.feil(`${p.navn} fikk ikke valget til A`));
      await t.sov(300);
      const etter = await Promise.all([b, c].map(utenTeller));
      [b, c].forEach((p, i) => t.sjekk(for_[i] === etter[i], `${p.navn}: siden endret seg da A valgte – valget kan leses før alle har valgt`));
      t.sjekk((await b.tekst("#skjerm [data-nett-teller]")) !== teller, "Telleren hos B sto stille da A valgte");
      t.sjekk(await a.finnes("#skjerm [data-nett-sendt]"), "A ser ikke at valget er sendt");
      await a.bilde("har-valgt");
      await b.bilde("en-har-valgt");
      await Promise.all([b, c].map((p) => velg(p, { steg })));
    } else if (forst && !tilbake && velgere.length === inne.length && inne.includes(b)) {
      // B chooses, closes its tab and comes back: the same card, its choice in, nothing to tap.
      tilbake = true;
      await velg(b, { steg });
      await a.vent(`(${o.valgt})(Rusj.S.spill, 1)`, 10000).catch(() => t.feil("A fikk ikke valget til B"));
      await t.gjenoppkoble(b, a, o.nokkel);
      t.sjekk(!(await velger(b)) && (await b.finnes("#skjerm [data-nett-sendt]")), "B må velge på nytt etter å ha kommet tilbake");
      await Promise.all(inne.filter((p) => p !== b).map((p) => velg(p, { steg })));
    } else if (tilbake && !uten && velgere.length === inne.length && inne.includes(c)) {
      // C never answers this card. The others choose; one of them goes on without C – once the
      // card has been on its screen for 20 s (a choice held back in its turn has landed by then).
      uten = true;
      const andre = inne.filter((p) => p !== c);
      await Promise.all(andre.map((p) => velg(p, { steg })));
      let lukker = null;
      for (let forsok = 0; forsok < 130 && !lukker; forsok++) {
        for (const p of andre) if (!lukker && (await p.finnes('#skjerm [data-h="n-lukk"]'))) lukker = p;
        if (!lukker) await t.sov(200);
      }
      if (!lukker) t.feil("Ingen kan gå videre uten C – runden står fast");
      else {
        t.sjekk(await velger(c), "C har ikke lenger kortet foran seg");
        await lukker.bilde("venter-paa-c");
        await tempo(lukker);
        await lukker.klikk('#skjerm [data-h="n-lukk"]');
        for (const p of inne) await p.vent(`(${o.resultat})(Rusj.S.spill)`, 10000).catch(() => t.feil(`${p.navn} kom ikke til resultatet uten C`));
        await t.sov(400);
        await c.bilde("resultat-uten-c");
      }
    } else if (velgere.length) {
      await Promise.all(velgere.map((p) => velg(p, { steg })));
    } else {
      // Nobody is choosing: the result (or one of the game's own steps).
      const ferdig = await a.js("Rusj.app.nett.ferdig(Rusj.S)");
      if (!ferdig && (await a.js(`(${o.resultat})(Rusj.S.spill)`))) {
        kort++;
        if (kort === 1) {
          // The one who leads has the button; the others wait – and get a way on after a while on
          // their own screen, so a leader who is away stops nobody (but nobody hurries the result
          // away from the others).
          const knapper = await Promise.all(inne.map((p) => p.finnes('#skjerm .knapp[data-h="n-neste"]')));
          t.sjekk(knapper.filter(Boolean).length === 1, `«Neste kort» er hos ${knapper.filter(Boolean).length} mobiler, ikke én`);
          const venter = inne[knapper.indexOf(false)];
          t.sjekk((await venter.finnes("#skjerm .dokk .nett-vent")) && !(await venter.finnes('#skjerm [data-h="n-neste"]')), `${venter.navn} kan gå videre fra resultatet med en gang`);
          await t.sov(1200); // (the stamp lands with a delay)
          for (const p of inne) await p.bilde("resultat");
          await venter.vent(`document.querySelector('#skjerm .lenke[data-h="n-neste"]')`, 25000).catch(() => t.feil(`${venter.navn} har ingen vei videre fra resultatet etter 20 s`));
          await venter.bilde("resultat-vent");
        }
        if (!reaksjon) {
          reaksjon = true;
          await a.klikk('[data-h="nett-reaksjoner"]');
          await a.klikk('#ark [data-h="nett-reaksjon"][data-v="1"]');
          await b.vent(`document.querySelector("#nett-boble")`, 5000).catch(() => t.feil("B så ikke reaksjonen fra A"));
        }
        if (o.forlat && uten && !ute) {
          // C leaves at a result: the two others play on.
          ute = true;
          await t.forlat(c);
          inne = [a, b];
          for (const p of inne) {
            await p.vent(`Rusj.nett.erUte(2)`, 10000).catch(() => t.feil(`${p.navn}: plassen til C ble ikke tatt ut`));
            await t.sov(300);
            t.sjekk(!(await p.finnes('#ark [data-h="nett-forlat"]')), `${p.navn}: kampen stoppet da C gikk`);
            t.sjekk(await p.js("Rusj.nett.aktiv()"), `${p.navn} er ikke lenger i kampen etter at C gikk`);
          }
          await likt("at C gikk");
          await a.bilde("c-gikk");
          continue;
        }
      }
      let gjort = false;
      for (const p of inne) {
        if (gjort) break;
        if (o.gjor && (await o.gjor(p, await p.spill()))) gjort = true;
        else if (await p.finnes('#skjerm .knapp[data-h="n-neste"]')) {
          await tempo(p);
          await p.klikk('#skjerm .knapp[data-h="n-neste"]');
          gjort = true;
        }
      }
      if (!gjort) {
        await t.sov(250);
        continue;
      }
    }
    await t.sov(300);
    await likt(`steg ${steg}`);
    if (o.sjekk) await o.sjekk(inne, await a.spill());
    if (forst && bilder < 2 && steg % 5 === 4) {
      bilder++;
      await t.sov(1200);
      for (const p of inne.slice(0, 2)) await p.bilde(`steg-${steg}`);
    }
  }

  t.sjekk(forst, "Ingen runde der A valgte først");
  t.sjekk(tilbake, "B lukket aldri fanen midt i kampen");
  t.sjekk(uten, "Ingen runde gikk videre uten C");
  t.sjekk(reaksjon, "Ingen reaksjon ble sendt");
  if (o.forlat) t.sjekk(ute, "C forlot aldri kampen");
  for (const p of inne) await p.ventSkjerm(o.slutt, 15000).catch(() => t.feil(`${p.navn} kom ikke til kåringen`));
  t.sjekk(await a.js("Rusj.app.nett.ferdig(Rusj.S)"), "Kampen ble ikke ferdig");
  const slutt = await Promise.all(inne.map(async (p) => nokkel(await p.spill())));
  t.sjekk(slutt.every((x) => x === slutt[0]), "Sluttstillingen er ulik på mobilene");
  t.sjekk(await a.finnes('[data-h="nett-ny"]'), "Ingen «Ny kamp» på kåringen");
  await utenLokale("kåringen");
  await t.sov(800);
  for (const p of inne) await p.bilde("kaaring");

  // What went out from A's phone: its moves are numbers only, and no message carries a name from
  // the games on the phone.
  const sendt = (await a.js("window.__sendt")).filter((x) => x !== "ping").map((x) => JSON.parse(x));
  const trekk = sendt.filter((m) => m.h === "trekk");
  t.sjekk(trekk.length >= 5, `A sendte bare ${trekk.length} trekk`);
  for (const m of trekk) t.sjekk(m.t && typeof m.t === "object" && Object.values(m.t).every(Number.isInteger), `Et trekk fra A er ikke bare tall: ${JSON.stringify(m.t)}`);
  t.sjekk(!JSON.stringify(sendt).includes("Lokal"), "Et navn fra spillene på A sin mobil ble sendt til rommet");
  t.sjekk(
    sendt.every((m) => ["lag", "bli", "start", "trekk", "ferdig", "reaksjon"].includes(m.h)),
    `A sendte noe annet enn rom, trekk og reaksjon: ${[...new Set(sendt.map((m) => m.h))].join()}`,
  );

  // ---------- «Ny kamp»: match 2 with the phones still in ----------
  await a.klikk('[data-h="nett-ny"]');
  for (const p of inne) await p.vent(`Rusj.nett.kamp() === 2 && ${iKamp}`, 10000);
  t.sjekk((await a.js("Rusj.nett.antall()")) === inne.length, `Kamp 2 har ikke ${inne.length} plasser`);
  if (o.kamp2) await o.kamp2(inne);
  await b.bilde("ny-kamp");

  // One more leaves: too few are left, so the match is over for the rest – and they are told.
  const gar = inne[inne.length - 1];
  const igjen = inne.slice(0, -1);
  await t.forlat(gar);
  for (const p of igjen) {
    await p.vent(`document.querySelector('#ark [data-h="nett-forlat"]')`, 8000).catch(() => t.feil(`${p.navn} fikk ikke beskjed om at ${gar.navn} gikk`));
    if (t.norsk) t.sjekk(/forlot kampen/.test(await p.tekst("#ark h2")), `${p.navn}: «${await p.tekst("#ark h2")}»`);
  }
  await a.bilde("kampen-er-over");
  for (const p of igjen) {
    await p.klikk('#ark [data-h="nett-forlat"]');
    await p.ventSkjerm("hjem");
    t.sjekk(!(await p.js("Rusj.paNett()")), `${p.navn} er fortsatt «på nett» etter «Forlat»`);
  }

  // A's own game: exactly as saved before the match on the net (only `_tid` moves).
  const utenTid = (x) => JSON.stringify({ ...JSON.parse(x), _tid: 0 });
  t.sjekk(utenTid(await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`)) === utenTid(lagret), "Spillet A hadde lagret, ble endret av nettkampen");
  t.sjekk(await a.finnes('[data-h="fortsett"]'), "«Fortsett» mangler etter nettkampen");
  await a.klikk('[data-h="fortsett"]');
  await t.sov(400);
  t.sjekk((await a.spill()).nett !== true, "«Fortsett» ga ikke spillet fra før nettkampen");
  await a.bilde("fortsett-paa-en-mobil");
  return { a, b, c };
}
