// Fiskeren (kasino) on the net: A has a game against the phone saved (to 11) and makes a room; B
// and C join from the link and A starts with the three of them – the table is as big as the room,
// nobody is played by the phone. A fourth phone is told the match has begun.
// Every take, build and card laid out is a move from the phone whose turn it is, tapped on its own
// hand and the table; the other phones first see the card and what it goes for, then it happens –
// the same table on every phone, each showing only its own hand – through a whole match to 11: a
// move sent out of turn, a card from another hand and a stale tap change nothing; B closes its tab
// in the middle of a hand and comes back to the same hand; a reaction goes across; each reads the
// round's points and the first tap deals the next round for all; all go to «Kåringen».
// «Ny kamp»: C leaves in the middle of a hand, the phone plays on for it (so the next four cards
// are dealt to every seat as before), and A and B play on. A leaves; B is told; A's saved game is
// untouched.
import { readFileSync } from "node:fs";
import vm from "node:vm";

// The game's own rules and phone players, loaded without the kit (to choose legal moves).
const { Kasino: K, Mobil } = (() => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../../rusj/spill/fiskeren/spill.js", import.meta.url), "utf8"), { window, console });
  return window.Fiskeren;
})();

const nokkel = (sp) => [sp.modus, sp.mal, sp.niva, sp.antall, sp.borte, sp.runde, sp.giver, sp.poeng, sp.r, sp.lagt, sp.sett];
const tekst = (x) => JSON.stringify(x);
// The number of the next move in the round: the cards played so far.
const trekkNr = (r) => r.deling * 4 * r.antall - r.hender.reduce((n, h) => n + h.length, 0);
const paBordet = (r) => r.bord.reduce((n, x) => n + (x.t === "b" ? x.kort.length : 1), 0);
// The test's players: one who plays to win (the game's own Middels player chooses), and one who
// lays out its first card whenever the rules let it – that makes the match short.
function velg(sp, meg, legger) {
  const r = sp.r;
  if (legger && K.kanLeggeUt(r, meg, r.hender[meg][0])) return { type: "legg", k: r.hender[meg][0] };
  const x = Mobil.velgTrekk(r, meg, 2, () => 0, sp.sett);
  return K.erLovlig(r, meg, x) ? x : Mobil.trekkListe(r, meg).find((y) => K.erLovlig(r, meg, y));
}

export default async function (t) {
  const a = await t.telefon("A");
  const b = await t.telefon("B", { rolig: true });
  const c = await t.telefon("C");
  const LAGRET = t.nokkel("fiskeren.v1");
  let med = [a, b, c];

  // Wait until every phone still in has the same match as the first.
  const likt = async (hva) => {
    for (let i = 0; i < 50; i++) {
      const alle = [];
      for (const p of med) alle.push(tekst(nokkel(await p.spill())));
      if (alle.every((x) => x === alle[0])) return;
      await t.sov(200);
    }
    t.feil(`Mobilene er uenige etter ${hva}`);
  };
  // What a page holds: this phone's own hand and what lies on the table (with the card another
  // player is playing right now) – no other card face anywhere in the document.
  const dom = (p) =>
    p.js(`({
      hand: Array.from(document.querySelectorAll("#skjerm .ka-hand .ka-hk")).map((x) => Number(x.dataset.v)).sort((x, y) => x - y),
      opp: document.querySelectorAll(".sk-opp").length,
      iHand: document.querySelectorAll("#skjerm .ka-hand .sk-opp").length,
      bord: document.querySelectorAll("#skjerm .ka-bord .sk-opp").length,
      vist: document.querySelectorAll("#skjerm .ka-bord .ka-vist .sk-opp").length,
      seter: document.querySelectorAll("#skjerm .ka-seter .ka-sete").length,
      andre: Array.from(document.querySelectorAll('[data-h="kort"]')).filter((x) => !x.closest(".ka-hand")).length,
    })`);
  // rolig: the page has shown every move, so the table on the screen is the table in the match.
  // (Until then the hand may still be the empty one from before the next four cards were dealt:
  // they come when the last card of the deal has been shown.)
  const skjult = async (p, hva, rolig = false) => {
    const sp = await p.spill();
    const jeg = await p.nettMeg();
    const d = await dom(p);
    t.sjekk(tekst(d.hand) === tekst([...sp.r.hender[jeg]].sort((x, y) => x - y)) || (!rolig && !d.hand.length && sp.r.deling > 1), `${p.navn}: hånda på skjermen er ikke mobilens egen (${hva})`);
    t.sjekk(d.iHand === d.hand.length && d.opp === d.hand.length + d.bord && d.andre === 0 && d.vist <= 1, `${p.navn}: ${d.opp} kort med forsiden opp, men ${d.hand.length} på hånda og ${d.bord} på bordet (${hva})`);
    t.sjekk(d.seter === sp.antall - 1, `${p.navn}: ${d.seter} andre rundt bordet, ikke ${sp.antall - 1} (${hva})`);
    if (rolig) t.sjekk(d.bord === paBordet(sp.r) && d.vist === 0, `${p.navn}: ${d.bord} kort på bordet på skjermen, ${paBordet(sp.r)} i kampen (${hva})`);
    return d;
  };
  // The pages have shown everything the others did (their moves come one at a time): nothing on
  // the screen has changed for a while.
  const rolig = (sider) =>
    Promise.all(
      sider.map((p) =>
        p.js(`new Promise((ferdig) => {
          const el = () => (document.querySelector("#skjerm") || document.body).innerHTML;
          let sist = el();
          let siden = Date.now();
          const start = Date.now();
          const id = setInterval(() => {
            const na = el();
            if (na !== sist) {
              sist = na;
              siden = Date.now();
            } else if (Date.now() - siden > 1800 || Date.now() - start > 25000) {
              clearInterval(id);
              ferdig(Date.now() - start <= 25000);
            }
          }, 150);
        })`),
      ),
    );
  // (The room takes 20 messages per 10 s from a phone: a robot is slowed to a person's pace.)
  const sist = new Map();
  const pust = async (p) => {
    const vent = (sist.get(p) || 0) + 600 - Date.now();
    if (vent > 0) await t.sov(vent);
    sist.set(p, Date.now());
  };
  // The phone whose turn it is takes, builds or lays out a card – tapped in the game, once its page
  // has shown what the others did: the card in the hand, what it goes for on the table, the button.
  const typer = new Set();
  const trekk = async (p, legger) => {
    const jeg = await p.nettMeg();
    await p.vent(`document.querySelector("#skjerm .ka-hand.min-tur") && !Rusj.nett.venter()`, 25000);
    const sp = await p.spill();
    const r = sp.r;
    const x = velg(sp, jeg, legger);
    const ferdig = `!Rusj.S.spill.r.hender[${jeg}].includes(${x.k}) || Rusj.S.spill.runde !== ${sp.runde}`;
    t.sjekk(await p.finnes('#skjerm .dokk [data-h="ta"][disabled]') && (await p.finnes('#skjerm .dokk [data-h="legg"][disabled]')), `${p.navn}: «Ta» og «Legg ut» er åpne før et kort er valgt`);
    await p.klikk(`#skjerm .ka-hk[data-v="${x.k}"]`);
    if (x.type !== "legg") for (const i of x.valgt) await p.klikk(`#skjerm .ka-bord [data-h="bord"][data-v="${i}"]`);
    await pust(p);
    if (x.type === "legg") await p.trekk('#skjerm .dokk [data-h="legg"]', ferdig);
    else if (x.type === "ta") await p.trekk('#skjerm .dokk [data-h="ta"]', ferdig);
    else {
      // (A card that can build more than one thing asks which.)
      const valg = K.byggValg(r, jeg, x.k, x.valgt);
      if (valg.length > 1) {
        await p.klikk('#skjerm .dokk [data-h="bygg"]');
        await p.klikk(`#ark [data-h="ark-svar"][data-v="${valg.findIndex((v) => v.verdi === x.verdi && v.dobbel === !!x.dobbel)}"]`);
        await p.vent(ferdig, 8000);
      } else await p.trekk('#skjerm .dokk [data-h="bygg"]', ferdig);
    }
    typer.add(x.type);
    return { ...x, r: sp.runde, i: trekkNr(r) };
  };
  const turHos = async () => {
    for (const p of med) if (await p.minTur()) return p;
    return null;
  };

  // ---------- A's own game against the phone, saved ----------
  await a.apne();
  await a.klikk('[data-h="nytt"]');
  await a.ventSkjerm("oppsett");
  await a.klikk('[data-h="mal"][data-v="11"]');
  await a.klikk('[data-h="start"]');
  await a.ventSkjerm("spill");
  await a.klikk("#tilbake");
  await a.ventSkjerm("hjem");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret && JSON.parse(lagret).spill && JSON.parse(lagret).oppsett.mal === "11", "Spillet mot mobilen ble ikke lagret før nettkampen");
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");

  // ---------- The room: three people, three seats ----------
  const lenke = await t.lagRom(a);
  await a.ventSkjerm("nett");
  await t.bliMed(b, lenke, "Testspiller B");
  await t.bliMed(c, lenke, "Testspiller C");
  await a.vent(`Rusj.nett.antall() === 3 && document.querySelector('[data-h="nett-start"]')`, 10000);
  const linje = await a.js(`(document.querySelector("#skjerm .nett-seter ~ .hjelp") || {}).textContent || ""`);
  if (t.norsk) t.sjekk(/Til 11/.test(linje), `Venterommet sier ikke hva som spilles: «${linje}»`);
  await a.bilde("venterom-tre");
  await a.klikk('[data-h="nett-start"]');
  for (const p of med) await p.ventSkjerm("spill");
  t.sjekk((await a.nettMeg()) === 0 && (await b.nettMeg()) === 1 && (await c.nettMeg()) === 2, "Plassene er ikke 0, 1 og 2");
  await t.fullt(lenke);
  let sp = await a.spill();
  t.sjekk(sp.modus === "nett" && sp.antall === 3 && sp.mal === "11" && sp.runde === 1 && sp.r.hender.length === 3, "Rommet fikk ikke vertens oppsett (til 11) og et bord for tre");
  t.sjekk(sp.r.hender.every((h) => h.length === 4) && sp.r.bord.length === 4 && sp.r.bunke.length === 36, "Utdelingen er ikke fire kort til hver og fire på bordet");
  await likt("utdelingen");
  for (const p of med) await skjult(p, "utdelingen", true);
  if (t.norsk) {
    t.sjekk(/Testspiller B/.test(await a.tekst(".ka-seter")) && /Testspiller C/.test(await a.tekst(".ka-seter")) && !/Mobil \d/.test(await a.tekst(".ka-seter")), `A ser ikke B og C rundt bordet: «${await a.tekst(".ka-seter")}»`);
    t.sjekk(/Spiller 1/.test(await c.tekst(".ka-seter")) && /Testspiller B/.test(await c.tekst(".ka-seter")), `C ser ikke verten og B: «${await c.tekst(".ka-seter")}»`);
  }
  await a.bilde("kampen-begynner");

  // ---------- The whole match ----------
  let tilbake = false;
  let reaksjon = false;
  let utenTur = false;
  let gammelt = false;
  let vistForst = false;
  let runder = 0;
  let midtBilde = false;
  let for_;
  for (let steg = 0; steg < 500; steg++) {
    sp = await a.spill();
    if (sp.lagt && sp.poeng.some((x) => x >= 11)) break;
    const r = sp.r;
    if (r.fase === "ferdig") {
      // The round is over on every phone: each reads the points on its own screen, and the first
      // tap on «Ny runde» deals for all three – the others are brought back to the table.
      runder++;
      t.sjekk(r.tatt.reduce((n, x) => n + x.length, 0) === 52, `Runde ${sp.runde}: ikke alle kortene ble tatt`);
      for (const p of med) {
        await p.vent(`document.querySelector('#skjerm .dokk [data-h="poeng"]')`, 25000);
        if (p !== med[(runder + 1) % 3]) {
          await p.klikk('#skjerm .dokk [data-h="poeng"]');
          await p.ventSkjerm("runde");
        }
      }
      const p = med[runder % 3];
      if (runder === 1) {
        await p.bilde("rundens-poeng");
        t.sjekk((await p.antall("#skjerm .ka-tabell thead th")) === 4, `${p.navn}: rundens poeng har ikke én kolonne per spiller`);
        if (t.norsk) t.sjekk(/Du$/.test((await p.tekst("#skjerm .ka-tabell thead th:nth-child(2)")).trim()), `${p.navn}: den første kolonnen er ikke mobilens egen: «${await p.tekst("#skjerm .ka-tabell thead th:nth-child(2)")}»`);
      }
      await pust(p);
      await p.trekk('#skjerm .dokk [data-h="ny-runde"]', `Rusj.S.spill.runde === ${sp.runde + 1}`);
      for (const q of med) await q.vent(`Rusj.S.spill.runde === ${sp.runde + 1} && Rusj.S.skjerm === "spill"`, 10000);
      await likt("ny runde");
      for (const q of med) await skjult(q, "ny runde", true);
      continue;
    }
    const nr = trekkNr(r);
    if (!tilbake && nr >= 6) {
      // B closes its tab in the middle of the hand and comes back: the same hand, replayed from the room.
      tilbake = true;
      await t.gjenoppkoble(b, a, nokkel);
      await skjult(b, "tilbake i kampen", true);
      await likt("at B kom tilbake");
      continue;
    }
    if (!reaksjon && nr >= 2) {
      reaksjon = true;
      await a.klikk('[data-h="nett-reaksjoner"]');
      await a.klikk('#ark [data-h="nett-reaksjon"][data-v="4"]');
      await c.vent(`document.querySelector("#nett-boble")`, 5000);
      await c.bilde("reaksjon");
    }
    const p = await turHos();
    if (!p) {
      await t.sov(200);
      continue;
    }
    const ikke = med[(med.indexOf(p) + 1) % 3];
    if (!utenTur && nr >= 3) {
      // A card from a phone that does not have the turn, and a card from another hand from the one
      // that has it – straight to the room: every phone ignores both.
      utenTur = true;
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(!(await ikke.finnes("#skjerm .ka-hand.min-tur")), `${ikke.navn}: hånda er åpen utenom tur`);
      t.sjekk(await ikke.js(`Rusj.nett.send({ type: "legg", k: Rusj.S.spill.r.hender[Rusj.nett.meg()][0], r: ${sp.runde}, i: ${nr} })`), "Trekket utenom tur ble ikke sendt");
      await ikke.vent("!Rusj.nett.venter()", 8000);
      await p.vent("!Rusj.nett.venter()", 8000);
      t.sjekk(await p.js(`Rusj.nett.send({ type: "legg", k: ${r.hender[await ikke.nettMeg()][0]}, r: ${sp.runde}, i: ${nr} })`), "Trekket med en annens kort ble ikke sendt");
      await p.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: et trekk utenom tur eller med en annens kort ble tatt imot`);
    }
    // Another phone sees the card and what it goes for before it happens.
    const ser = !vistForst && nr >= 4 ? ikke : null;
    if (ser) await ser.js(`(() => { window.__vist = 0; new MutationObserver(() => { if (document.querySelector("#skjerm .ka-bord .ka-vist")) window.__vist++; }).observe(document.body, { childList: true, subtree: true }); })()`);
    // (C gives its cards away, and B too from the second round: the match is over the sooner.)
    const gjort = await trekk(p, p === c || (p === b && sp.runde > 1));
    await likt(`steg ${steg}`);
    if (ser) {
      vistForst = true;
      t.sjekk((await rolig([ser])).every(Boolean), "Siden falt aldri til ro");
      t.sjekk((await ser.js("window.__vist")) > 0, `${ser.navn}: kortet til ${p.navn} ble ikke vist før trekket ble gjort`);
      await skjult(ser, "etter at trekket ble vist", true);
    }
    if (!gammelt && nr >= 5) {
      // The same move once more (a double tap, a slow line): the number it carries is old.
      gammelt = true;
      await p.vent("!Rusj.nett.venter()", 8000);
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(await p.js(`Rusj.nett.send(${tekst(gjort)})`), "Det doble trekket ble ikke sendt");
      await p.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: et dobbelt trykk ble spilt`);
    }
    if (steg % 7 === 3) for (const q of med) await skjult(q, `steg ${steg}`);
    if (!midtBilde && nr >= 17) {
      midtBilde = true;
      t.sjekk((await rolig(med)).every(Boolean), "Sidene falt aldri til ro");
      for (const q of med) await skjult(q, "midt i runden", true);
      await a.bilde("midt-i-runden");
      await c.bilde("midt-i-runden");
    }
  }
  t.sjekk(tilbake && reaksjon && utenTur && gammelt && vistForst && midtBilde, `Kampen ble for kort til å teste alt (${[tilbake, reaksjon, utenTur, gammelt, vistForst, midtBilde]})`);
  t.sjekk(typer.has("ta") && typer.has("legg"), `Det ble ikke både tatt og lagt ut kort (${[...typer]})`);
  sp = await a.spill();
  t.sjekk(sp.lagt && sp.poeng.some((x) => x >= 11), `Kampen til 11 ble ikke ferdig: ${sp.poeng}`);
  t.sjekk(runder >= 1, "Kampen hadde ikke mer enn én runde");
  await likt("slutten");
  for (const p of med) {
    await p.vent(`document.querySelector('#skjerm .dokk [data-h="poeng"]')`, 25000);
    await p.klikk('#skjerm .dokk [data-h="poeng"]');
    await p.ventSkjerm("runde");
    if (p === a) await a.bilde("kampen-er-ferdig");
    t.sjekk(!(await p.finnes('#skjerm [data-h="ny-runde"]')), `${p.navn}: «Ny runde» etter at kampen er ferdig`);
    await p.klikk('#skjerm .dokk [data-h="kaaring"]');
    await p.ventSkjerm("slutt");
  }
  const hoy = Math.max(...sp.poeng);
  if (t.norsk) for (const p of med) t.sjekk((sp.poeng[await p.nettMeg()] === hoy ? /^Du( vinner!$| og |, )/ : /^(?!Du[ ,]).* vinner!$/).test(await p.tekst("#skjerm h1")), `${p.navn}: kåringen sier «${await p.tekst("#skjerm h1")}»`);
  t.sjekk((await a.antall("#skjerm .poengliste li")) === 3, "Kåringen har ikke én linje per spiller");
  t.sjekk(await a.finnes('[data-h="nett-ny"]'), "Ingen «Ny kamp» på kåringen");
  await a.bilde("kaaring");
  await c.bilde("kaaring");

  // ---------- «Ny kamp»; C leaves in the middle of a hand and the phone plays on for it ----------
  await a.klikk('[data-h="nett-ny"]');
  for (const p of med) await p.vent(`Rusj.nett.kamp() === 2 && Rusj.S.skjerm === "spill"`, 10000);
  await likt("ny kamp");
  sp = await a.spill();
  t.sjekk(sp.runde === 1 && sp.poeng.every((x) => x === 0) && sp.antall === 3 && sp.borte.length === 0 && trekkNr(sp.r) === 0, "Kamp 2 begynner ikke med blanke ark og tre personer");
  for (const p of med) await skjult(p, "kamp 2", true);
  let borte = false;
  let delt = false;
  for (let steg = 0; steg < 120; steg++) {
    sp = await a.spill();
    // Until the next four cards have been dealt to all three seats and the phone has played one of them.
    if (borte && sp.r.deling >= 2 && sp.r.hender[2].length < 4) {
      delt = true;
      break;
    }
    if (!borte && trekkNr(sp.r) >= 4 && sp.r.tur === 2) {
      // C leaves in its own turn: the phone plays its card and every card after it.
      borte = true;
      await c.bilde("for-forlat");
      await t.forlat(c);
      med = [a, b];
      for (const p of med) {
        await p.vent(`Rusj.nett.erUte(2) && Rusj.S.spill.borte.includes(2) && Rusj.S.spill.r.tur !== 2`, 10000);
        t.sjekk(await p.js("Rusj.nett.aktiv()"), `${p.navn}: kampen stoppet da C gikk`);
      }
      const etter = await a.spill();
      t.sjekk(trekkNr(etter.r) === trekkNr(sp.r) + 1, "Mobilen spilte ikke kortet til C");
      t.sjekk(etter.r.hender.length === 3 && etter.antall === 3, "Plassen til C ble tatt ut av runden");
      t.sjekk((await rolig(med)).every(Boolean), "Sidene falt aldri til ro");
      if (t.norsk) t.sjekk(/Mobilen spiller/.test(await a.tekst(".ka-seter")), `A ser ikke at mobilen spiller for C: «${await a.tekst(".ka-seter")}»`);
      await skjult(a, "C har gått", true);
      await skjult(b, "C har gått", true);
      await a.bilde("c-forlot");
      await likt("at C forlot kampen");
      continue;
    }
    const p = await turHos();
    if (!p) {
      await t.sov(200);
      continue;
    }
    await trekk(p, false);
    await likt(`kamp 2, steg ${steg}`);
  }
  t.sjekk(borte, "C fikk aldri forlatt kampen midt i en hånd");
  t.sjekk(delt, "A og B fikk ikke spilt videre til neste utdeling etter at C gikk");
  sp = await a.spill();
  t.sjekk(K.hel(sp.r), "Kortene i runden er ikke hele etter at C gikk");
  t.sjekk((await rolig(med)).every(Boolean), "Sidene falt aldri til ro");
  await skjult(a, "etter neste utdeling", true);
  await skjult(b, "etter neste utdeling", true);
  await b.bilde("mobilen-spiller-for-c");

  // ---------- A leaves; B is told; A's own game is as it was ----------
  await a.klikk('#skjerm [data-h="avslutt"]');
  await a.bilde("forlat-sporsmal");
  await a.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
  await a.ventSkjerm("hjem");
  await b.vent(`document.querySelector('#ark [data-h="nett-forlat"]')`, 8000);
  if (t.norsk) t.sjekk(/forlot kampen/.test(await b.tekst("#ark h2")), `B fikk ikke beskjed om at A gikk: «${await b.tekst("#ark h2")}»`);
  await b.bilde("venn-forlot");
  await b.klikk('#ark [data-h="nett-forlat"]');
  await b.ventSkjerm("hjem");
  t.sjekk(!(await b.js("Rusj.paNett()")), "B er fortsatt «på nett» etter «Forlat»");
  const utenTid = (x) => JSON.stringify({ ...JSON.parse(x), _tid: 0 });
  t.sjekk(utenTid(await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`)) === utenTid(lagret), "Spillet A hadde lagret, ble endret av nettkampen");
  t.sjekk(await a.finnes('[data-h="fortsett"]'), "«Fortsett» mangler etter nettkampen");
  await a.klikk('[data-h="fortsett"]');
  await a.ventSkjerm("spill");
  t.sjekk((await a.spill()).modus !== "nett", "«Fortsett» ga ikke spillet fra før nettkampen");
  if (t.norsk) t.sjekk(/Mobil 1/.test(await a.tekst(".ka-seter")), "Spillet mot mobilen har ikke mobilen sin");
  await a.bilde("fortsett-mot-mobilen");
}
