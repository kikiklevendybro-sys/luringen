// Makkeren (Amerikaner) on the net: A has a game against the phone saved (to 26) and makes a room;
// B and C join from the link and A starts with three of the four seats – the fourth is played by
// the phone, the same way on every phone. A fourth phone is told the match has begun.
// Every bid is a move from the phone whose turn it is (the buttons are live on that phone only);
// the one who gets the bid names the trump and asks for a card on its own phone – one move. Until
// that card is played, who the makker is stands in no other phone's page: the same words on every
// phone but the makker's own. Then every card is a move – the same table on every phone, each
// showing only its own hand – through a whole match to 26: a move sent out of turn and a stale one
// change nothing; B closes its tab in the middle of a hand and comes back to the same hand; a
// reaction goes across; each reads the round's points and the first tap deals the next round for
// all; all go to «Kåringen». «Ny kamp»: C leaves in the middle of a hand, the phone plays on for
// it, and A and B finish the hand. A leaves; B is told; A's saved game is untouched.
import { readFileSync } from "node:fs";
import vm from "node:vm";

// The game's own rules and phone players, loaded without the kit (to choose legal bids and cards).
const { Amerikaner: A, Mobil } = (() => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../../rusj/spill/makkeren/spill.js", import.meta.url), "utf8"), { window, console });
  return window.Makkeren;
})();

const nokkel = (sp) => [sp.modus, sp.mal, sp.niva, sp.n, sp.borte, sp.runde, sp.omgjort, sp.giver, sp.poeng, sp.r, sp.lagt];
const tekst = (x) => JSON.stringify(x);
const lavest = (l) => l.reduce((a, b) => (A.rang(b) < A.rang(a) ? b : a));
const delNr = (sp) => sp.runde + sp.omgjort;
// The test's players make the match short: seat 0 bids nine whenever it can and the others pass; the
// side that bid plays to win (the game's own Middels player chooses), and a person on the other
// side gives its tricks away.
const velgBud = (r, meg) => (meg === 0 && A.lovligeBud(r, meg).includes(9) ? 9 : 0);
function velgKort(r, meg) {
  const lov = A.lovlige(r, meg);
  if (A.angripere(r).includes(meg)) return Mobil.velgKort(r, meg, 2, () => 0);
  const utenTrumf = lov.filter((k) => A.sortAv(k) !== r.trumf);
  return lavest(utenTrumf.length ? utenTrumf : lov);
}

export default async function (t) {
  const a = await t.telefon("A");
  const b = await t.telefon("B", { rolig: true });
  const c = await t.telefon("C");
  const LAGRET = t.nokkel("makkeren.v1");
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
  // What a page holds: this phone's own hand, what lies on the table, and (while it names the
  // trump) the cards it may ask for – no other card face anywhere in the document.
  const dom = (p) =>
    p.js(`({
      hand: Array.from(document.querySelectorAll("#skjerm .ma-hk")).map((x) => Number(x.dataset.v)).sort((x, y) => x - y),
      opp: document.querySelectorAll(".sk-opp").length,
      bord: document.querySelectorAll("#skjerm .ma-lagt").length,
      spor: document.querySelectorAll("#skjerm .ma-sporkort").length,
      andre: Array.from(document.querySelectorAll("[data-v]")).filter((x) => x.dataset.h === "kort" && !x.closest(".ma-hand")).length,
      rolle: document.querySelectorAll(".ma-rolle.mk").length,
      spurt: document.querySelectorAll(".spurt").length,
      spurtHand: document.querySelectorAll("#skjerm .ma-hand .spurt").length,
      makker: (document.querySelector("#skjerm .ma-kontrakt span:nth-child(2)") || {}).textContent || "",
      alt: document.body.innerText,
    })`);
  const skjult = async (p, hva) => {
    const sp = await p.spill();
    const jeg = await p.nettMeg();
    const d = await dom(p);
    t.sjekk(tekst(d.hand) === tekst([...sp.r.hender[jeg]].sort((x, y) => x - y)), `${p.navn}: hånda på skjermen er ikke mobilens egen (${hva})`);
    t.sjekk(d.opp === d.hand.length + d.bord + d.spor && d.andre === 0, `${p.navn}: ${d.opp} kort med forsiden opp, men ${d.hand.length} på hånda, ${d.bord} på bordet og ${d.spor} å spørre etter (${hva})`);
    t.sjekk(d.bord <= 4, `${p.navn}: ${d.bord} kort på bordet (${hva})`);
    return d;
  };
  // Before the card asked for is played: the makker is in its own phone's page only.
  const makkerSkjult = async (hva) => {
    const sp = await med[0].spill();
    const r = sp.r;
    if (r.fase !== "spill" || r.bud === A.AMERIKANER || r.avslort) return false;
    const sider = [];
    for (const p of med) sider.push([p, await p.nettMeg(), await skjult(p, hva)]);
    const andre = sider.filter(([, jeg]) => jeg !== r.makker);
    for (const [p, , d] of andre) {
      t.sjekk(d.rolle === 0 && d.spurt === 0, `${p.navn}: siden peker ut makkeren før kortet er spilt (${hva})`);
      t.sjekk(d.makker === andre[0][2].makker && d.makker.length > 3, `${p.navn}: linja om makkeren er ikke den samme som hos de andre («${d.makker}», ${hva})`);
      if (t.norsk) t.sjekk(!/er makker|Makker:/.test(d.alt) && /Spør etter /.test(d.makker), `${p.navn}: teksten røper makkeren («${d.makker}», ${hva})`);
    }
    const egen = sider.find(([, jeg]) => jeg === r.makker);
    if (egen) {
      const [p, , d] = egen;
      t.sjekk(d.rolle === 0 && d.spurt === 1 && d.spurtHand === 1 && d.makker !== andre[0][2].makker, `${p.navn}: makkeren får ikke vite det på sin egen mobil (${hva})`);
      if (t.norsk) t.sjekk(/du er makker! Det vet ingen ennå\./.test(d.makker), `${p.navn}: «${d.makker}»`);
    }
    return true;
  };
  // The pages have shown everything the phone's seats did (their bids and cards come one at a
  // time): nothing on the screen has changed for a while.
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
  // The phone whose turn it is bids, names the trump or plays a card – tapped in the game, once
  // the page has shown what the phone's seats did.
  const trekk = async (p) => {
    const jeg = await p.nettMeg();
    let sp = await p.spill();
    const fase = sp.r.fase;
    if (fase === "melding") {
      await p.vent(`document.querySelector('#skjerm .ma-bud [data-h="meld"][data-v="0"]:not([disabled])') && !Rusj.nett.venter()`, 20000);
      sp = await p.spill();
      const bud = velgBud(sp.r, jeg);
      const n = sp.r.meldinger.length;
      await pust(p);
      await p.trekk(`#skjerm .ma-bud [data-h="meld"][data-v="${bud}"]`, `Rusj.S.spill.r.meldinger.length > ${n} || Rusj.S.spill.r.fase !== "melding" || Rusj.S.spill.omgjort !== ${sp.omgjort}`);
      return { bud };
    }
    if (fase === "velg") {
      await p.vent(`document.querySelector('#skjerm .ma-velg [data-h="trumf"]') && !Rusj.nett.venter()`, 20000);
      sp = await p.spill();
      const v = Mobil.velgTrumfOgKort(sp.r, jeg);
      t.sjekk(await p.finnes('#skjerm .dokk [data-h="bekreft"][disabled]'), `${p.navn}: kan spørre etter et kort før trumf er valgt`);
      await p.klikk(`#skjerm [data-h="trumf"][data-v="${v.trumf}"]`);
      await p.klikk(`#skjerm [data-h="spor"][data-v="${v.spurt}"]`);
      await skjult(p, "velger trumf");
      await p.bilde("velger-trumf");
      await pust(p);
      await p.trekk('#skjerm .dokk [data-h="bekreft"]', `Rusj.S.spill.r.fase === "spill"`);
      return { velg: v };
    }
    await p.vent(`document.querySelector("#skjerm .ma-hand.min-tur") && !Rusj.nett.venter()`, 20000);
    sp = await p.spill();
    const k = velgKort(sp.r, jeg);
    await pust(p);
    await p.trekk(`#skjerm .ma-hk[data-v="${k}"]`, `!Rusj.S.spill.r.hender[${jeg}].includes(${k})`);
    return { k };
  };
  const turHos = async () => {
    for (const p of med) if (await p.minTur()) return p;
    return null;
  };

  // ---------- A's own game against the phone, saved ----------
  await a.apne();
  await a.klikk('[data-h="nytt"]');
  await a.ventSkjerm("oppsett");
  await a.klikk('[data-h="mal"][data-v="26"]');
  await a.klikk('[data-h="start"]');
  await a.ventSkjerm("spill");
  await a.klikk("#tilbake");
  await a.ventSkjerm("hjem");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret && JSON.parse(lagret).spill && JSON.parse(lagret).oppsett.mal === "26", "Spillet mot mobilen ble ikke lagret før nettkampen");
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");

  // ---------- The room: three people, the fourth seat is the phone's ----------
  const lenke = await t.lagRom(a);
  await a.ventSkjerm("nett");
  await t.bliMed(b, lenke, "Testspiller B");
  await t.bliMed(c, lenke, "Testspiller C");
  await a.vent(`Rusj.nett.antall() === 3 && document.querySelector('[data-h="nett-start"]')`, 10000);
  const linje = await a.js(`(document.querySelector("#skjerm .nett-seter ~ .hjelp") || {}).textContent || ""`);
  if (t.norsk) t.sjekk(/Til 26/.test(linje) && /Ledige plasser spilles av mobilen \(middels\)/.test(linje), `Venterommet sier ikke hva som spilles: «${linje}»`);
  await a.bilde("venterom-tre");
  await a.klikk('[data-h="nett-start"]');
  for (const p of med) await p.ventSkjerm("spill");
  t.sjekk((await a.nettMeg()) === 0 && (await b.nettMeg()) === 1 && (await c.nettMeg()) === 2, "Plassene er ikke 0, 1 og 2");
  await t.fullt(lenke);
  let sp = await a.spill();
  t.sjekk(sp.modus === "nett" && sp.n === 3 && sp.mal === "26" && sp.niva === 2 && sp.runde === 1, "Rommet fikk ikke vertens oppsett (til 26, middels) og tre personer");
  await likt("utdelingen");
  for (const p of med) await skjult(p, "utdelingen");
  if (t.norsk) {
    t.sjekk(/Testspiller B/.test(await a.tekst(".ma-bord")) && /Testspiller C/.test(await a.tekst(".ma-bord")) && /Mobil 1/.test(await a.tekst(".ma-bord")), `A ser ikke B, C og mobilens plass rundt bordet: «${await a.tekst(".ma-bord")}»`);
    t.sjekk(/Spiller 1/.test(await c.tekst(".ma-bord")) && /Mobil 1/.test(await c.tekst(".ma-bord")), `C ser ikke verten og mobilens plass: «${await c.tekst(".ma-bord")}»`);
  }
  await a.bilde("melding-start");

  // ---------- The whole match ----------
  let tilbake = false;
  let reaksjon = false;
  let utenTur = false;
  let gammelt = false;
  let hemmelig = 0;
  let avslort = false;
  let budUtenTur = false;
  let runder = 0;
  let midtBilde = false;
  let for_;
  for (let steg = 0; steg < 900; steg++) {
    sp = await a.spill();
    if (sp.lagt && sp.poeng.some((x) => x >= 26)) break;
    const r = sp.r;
    if (r.fase === "ferdig") {
      // The round is over on every phone: each reads the points on its own screen, and the first
      // tap on «Ny runde» deals for all three – the others are brought back to the table.
      runder++;
      for (const p of med) {
        await p.vent(`document.querySelector('#skjerm .dokk [data-h="poeng"]')`, 20000);
        if (p !== med[(runder + 1) % 3]) {
          await p.klikk('#skjerm .dokk [data-h="poeng"]');
          await p.ventSkjerm("runde");
        }
      }
      const p = med[runder % 3];
      if (runder === 1) {
        await p.bilde("rundens-poeng");
        if (t.norsk) t.sjekk(/klarte|gikk bet/.test(await p.tekst("#skjerm h1")) && (await p.antall(".ma-resultat li")) === 4, `${p.navn}: rundens poeng sier «${await p.tekst("#skjerm h1")}»`);
      }
      await pust(p);
      await p.trekk('#skjerm .dokk [data-h="ny-runde"]', `Rusj.S.spill.runde === ${sp.runde + 1}`);
      for (const q of med) await q.vent(`Rusj.S.spill.runde === ${sp.runde + 1} && Rusj.S.skjerm === "spill"`, 10000);
      await likt("ny runde");
      for (const q of med) await skjult(q, "ny runde");
      continue;
    }
    if (!tilbake && r.fase === "spill" && r.stikkNr >= 4) {
      // B closes its tab in the middle of the hand and comes back: the same hand, replayed from the room.
      tilbake = true;
      await t.gjenoppkoble(b, a, nokkel);
      await skjult(b, "tilbake i kampen");
      await likt("at B kom tilbake");
      continue;
    }
    if (!reaksjon && r.fase === "spill" && r.stikkNr >= 1) {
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
    if (!budUtenTur && r.fase === "melding") {
      // A bid from a phone that does not have the turn, straight to the room: every phone ignores it.
      budUtenTur = true;
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(!(await ikke.finnes('#skjerm .ma-bud [data-h="meld"]:not([disabled])')), `${ikke.navn}: meldeknappene er åpne utenom tur`);
      t.sjekk(await ikke.js(`Rusj.nett.send({ b: 13, d: ${delNr(sp)}, i: Rusj.S.spill.r.meldinger.length })`), "Meldingen utenom tur ble ikke sendt");
      await ikke.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: en melding utenom tur ble tatt imot`);
    }
    if (!utenTur && r.fase === "spill" && r.stikkNr >= 2) {
      // A card from a phone that does not have the turn: nothing happens.
      utenTur = true;
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(await ikke.js(`Rusj.nett.send({ k: Rusj.S.spill.r.hender[Rusj.nett.meg()][0], d: ${delNr(sp)}, s: Rusj.S.spill.r.stikkNr })`), "Trekket utenom tur ble ikke sendt");
      await ikke.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: et kort utenom tur ble spilt`);
    }
    const forNr = r.stikkNr;
    const forFase = r.fase;
    const gjort = await trekk(p);
    await likt(`steg ${steg}`);
    if (!gammelt && gjort.k != null && forNr >= 3) {
      // The same tap once more (a double tap, a slow line): the trick it names is old or the turn has passed.
      gammelt = true;
      await p.vent("!Rusj.nett.venter()", 8000);
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(await p.js(`Rusj.nett.send({ k: ${gjort.k}, d: ${delNr(sp)}, s: ${forNr} })`), "Det doble trekket ble ikke sendt");
      await p.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: et dobbelt trykk ble spilt`);
    }
    // From the trump to the card asked for: the makker is on its own phone only – checked after
    // every move of the first trick, when the pages have shown what the phone's seats did.
    const na = await a.spill();
    if (hemmelig < 6 && na.r.fase === "spill" && na.r.bud !== A.AMERIKANER && na.r.stikkNr === 0 && !na.r.avslort) {
      t.sjekk((await rolig(med)).every(Boolean), "Sidene falt aldri til ro");
      if (await makkerSkjult(`runde ${na.runde}, etter ${forFase}`)) {
        if (!hemmelig) {
          await a.bilde("makker-hemmelig");
          await b.bilde("makker-hemmelig");
          await c.bilde("makker-hemmelig");
        }
        hemmelig++;
      }
    }
    if (!avslort && na.r.fase === "spill" && na.r.avslort && na.r.stikkNr <= 1) {
      // The card has been played: now every phone names the makker.
      avslort = true;
      t.sjekk((await rolig(med)).every(Boolean), "Sidene falt aldri til ro");
      for (const q of med) {
        const d = await skjult(q, "makkeren er kjent");
        if (t.norsk) t.sjekk((await q.nettMeg()) === na.r.makker ? /Du er makker\./.test(d.makker) : /^Makker: /.test(d.makker), `${q.navn}: etter kortet sier siden «${d.makker}»`);
      }
      await a.bilde("makker-kjent");
    }
    if (steg % 9 === 4) for (const q of med) await skjult(q, `steg ${steg}`);
    if (!midtBilde && na.r.fase === "spill" && na.r.stikkNr >= 5) {
      midtBilde = true;
      await a.bilde("midt-i-runden");
      await c.bilde("midt-i-runden");
    }
  }
  t.sjekk(tilbake && reaksjon && utenTur && gammelt && budUtenTur && avslort, `Kampen ble for kort til å teste alt (${[tilbake, reaksjon, utenTur, gammelt, budUtenTur, avslort]})`);
  t.sjekk(hemmelig >= 1, "Makkeren var aldri hemmelig mens noen så på");
  sp = await a.spill();
  t.sjekk(sp.lagt && sp.poeng.some((x) => x >= 26), `Kampen til 26 ble ikke ferdig: ${sp.poeng}`);
  t.sjekk(runder >= 1, "Kampen hadde ikke mer enn én runde");
  await likt("slutten");
  for (const p of med) {
    await p.vent(`document.querySelector('#skjerm .dokk [data-h="poeng"]')`, 20000);
    await p.klikk('#skjerm .dokk [data-h="poeng"]');
    await p.ventSkjerm("runde");
    if (p === a) await a.bilde("kampen-er-ferdig");
    t.sjekk(!(await p.finnes('#skjerm [data-h="ny-runde"]')), `${p.navn}: «Ny runde» etter at kampen er ferdig`);
    await p.klikk('#skjerm .dokk [data-h="kaaring"]');
    await p.ventSkjerm("slutt");
  }
  const hoy = Math.max(...sp.poeng);
  if (t.norsk) for (const p of med) t.sjekk((sp.poeng[await p.nettMeg()] === hoy ? /^Du( vinner!$| og |, )/ : /^(?!Du[ ,]).* vinner!$/).test(await p.tekst("#skjerm h1")), `${p.navn}: kåringen sier «${await p.tekst("#skjerm h1")}»`);
  t.sjekk(await a.finnes('[data-h="nett-ny"]'), "Ingen «Ny kamp» på kåringen");
  await a.bilde("kaaring");
  await c.bilde("kaaring");

  // ---------- «Ny kamp»; C leaves in the middle of a hand and the phone plays on for it ----------
  await a.klikk('[data-h="nett-ny"]');
  for (const p of med) await p.vent(`Rusj.nett.kamp() === 2 && Rusj.S.skjerm === "spill"`, 10000);
  await likt("ny kamp");
  sp = await a.spill();
  t.sjekk(sp.runde === 1 && sp.poeng.every((x) => x === 0) && sp.n === 3 && sp.borte.length === 0, "Kamp 2 begynner ikke med blanke ark og tre personer");
  for (const p of med) await skjult(p, "kamp 2");
  let borte = false;
  for (let steg = 0; steg < 300; steg++) {
    sp = await a.spill();
    if (sp.r.fase === "ferdig") break;
    if (!borte && sp.r.fase === "spill" && sp.r.stikkNr >= 2 && sp.r.tur === 2) {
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
      t.sjekk(etter.r.hender.reduce((n, h) => n + h.length, 0) < sp.r.hender.reduce((n, h) => n + h.length, 0), "Mobilen spilte ikke kortet til C");
      t.sjekk(etter.r.hender[2].length >= 1, "Kortene til C ble tatt ut av runden");
      await t.sov(2500);
      if (t.norsk) t.sjekk(/Mobilen spiller/.test(await a.tekst(".ma-bord")), `A ser ikke at mobilen spiller for C: «${await a.tekst(".ma-bord")}»`);
      await skjult(a, "C har gått");
      await skjult(b, "C har gått");
      await a.bilde("c-forlot");
      await likt("at C forlot kampen");
      continue;
    }
    const p = await turHos();
    if (!p) {
      await t.sov(200);
      continue;
    }
    await trekk(p);
    await likt(`kamp 2, steg ${steg}`);
  }
  t.sjekk(borte, "C fikk aldri forlatt kampen midt i en hånd");
  sp = await a.spill();
  t.sjekk(sp.r.fase === "ferdig" && sp.lagt, "A og B fikk ikke spilt hånden ferdig etter at C gikk");
  t.sjekk(sp.r.tatt.reduce((x, y) => x + y, 0) === 13 && sp.r.spilt.length === 13, "Runden ble ikke hel etter at C gikk");
  await likt("runden etter at C gikk");
  await a.vent(`document.querySelector('#skjerm .dokk [data-h="poeng"]')`, 20000);
  await a.klikk('#skjerm .dokk [data-h="poeng"]');
  await a.ventSkjerm("runde");
  if (t.norsk) t.sjekk(/Mobilen spiller/.test(await a.tekst(".ma-resultat")), "Rundens poeng sier ikke at mobilen spiller for C");
  await a.bilde("runde-uten-c");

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
  if (t.norsk) t.sjekk(/Mobil 1/.test(await a.tekst(".ma-bord")) && /Mobil 3/.test(await a.tekst(".ma-bord")), "Spillet mot mobilen har ikke de tre mobilene sine");
  await a.bilde("fortsett-mot-mobilen");
}
