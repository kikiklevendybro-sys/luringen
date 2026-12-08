// Hjerteknuseren (hearts) on the net: A has a game against the phone saved (to 50) and makes a
// room; B and C join from the link and A starts with three of the four seats – the fourth is
// played by the phone, the same way on every phone. A fourth phone is told the match has begun.
// Each chooses three cards on its own phone; they change hands when all three have chosen. Then
// every card is a move – the same table on every phone, each showing only its own hand – through a
// whole match to 50: a move sent out of turn and a stale one change nothing; B closes its tab in
// the middle of a hand and comes back to the same hand; a reaction goes across; the next round is
// dealt by whoever taps first; all go to «Kåringen». «Ny kamp»: C leaves in the middle of a hand,
// the phone plays on for it, and A and B finish the hand. A leaves; B is told; A's saved game is
// untouched.
import { readFileSync } from "node:fs";
import vm from "node:vm";

// The game's own rules, loaded without the kit (to choose a legal card).
const { Hjerter } = (() => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../../rusj/spill/hjerteknuseren/spill.js", import.meta.url), "utf8"), { window, console });
  return window.Hjerteknuseren;
})();

const nokkel = (sp) => [sp.modus, sp.mal, sp.niva, sp.n, sp.borte, sp.runde, sp.poeng, sp.r, sp.lagt];
const tekst = (x) => JSON.stringify(x);
const { rang, sortAv, lovlige, SPAR_DAME, HJERTER } = Hjerter;
const hoyest = (l) => l.reduce((a, b) => (rang(b) > rang(a) ? b : a));
const lavest = (l) => l.reduce((a, b) => (rang(b) < rang(a) ? b : a));
// The test's players: seat 0 takes every trick it can, the others duck and throw their points on
// it – so somebody is past 50 after two or three rounds.
function velg(r, meg) {
  const lov = lovlige(r, meg);
  if (meg === 0) return hoyest(lov);
  if (r.stikk.length && sortAv(lov[0]) !== sortAv(r.stikk[0].k)) {
    if (lov.includes(SPAR_DAME)) return SPAR_DAME;
    const hj = lov.filter((k) => sortAv(k) === HJERTER);
    return hoyest(hj.length ? hj : lov);
  }
  return lavest(lov);
}

export default async function (t) {
  const a = await t.telefon("A");
  const b = await t.telefon("B", { rolig: true });
  const c = await t.telefon("C");
  const LAGRET = t.nokkel("hjerteknuseren.v1");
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
  // A hand is a secret: the page holds this phone's own cards and what lies on the table – no
  // other card face anywhere in the document.
  const skjult = async (p, hva) => {
    const sp = await p.spill();
    const jeg = await p.nettMeg();
    const dom = await p.js(`({
      hand: Array.from(document.querySelectorAll("#skjerm .hj-hk")).map((x) => Number(x.dataset.v)).sort((x, y) => x - y),
      opp: document.querySelectorAll(".sk-opp").length,
      bord: document.querySelectorAll("#skjerm .hj-lagt").length,
      andre: Array.from(document.querySelectorAll("[data-v]")).filter((x) => x.dataset.h === "kort" && !x.closest(".hj-hand")).length,
    })`);
    t.sjekk(tekst(dom.hand) === tekst([...sp.r.hender[jeg]].sort((x, y) => x - y)), `${p.navn}: hånda på skjermen er ikke mobilens egen (${hva})`);
    t.sjekk(dom.opp === dom.hand.length + dom.bord && dom.andre === 0, `${p.navn}: ${dom.opp} kort med forsiden opp, men ${dom.hand.length} på hånda og ${dom.bord} på bordet (${hva})`);
    t.sjekk(dom.bord <= 4, `${p.navn}: ${dom.bord} kort på bordet (${hva})`);
  };
  // Choose three cards, tapped in the hand: the button is live then.
  const velgTre = async (p) => {
    const jeg = await p.nettMeg();
    const sp = await p.spill();
    const hand = [...sp.r.hender[jeg]].sort((x, y) => rang(x) - rang(y));
    for (const k of jeg === 0 ? hand.slice(0, 3) : hand.slice(-3)) await p.klikk(`#skjerm .hj-hk[data-v="${k}"]`);
    await p.vent(`document.querySelector('#skjerm .dokk [data-h="gi"]:not([disabled])')`, 5000);
    return jeg;
  };
  // Choose three cards and pass them, tapped in the game. (The button is off while the cards are
  // on their way, so it is tapped again only if it is live and nothing happened.)
  const gi = async (p) => {
    const jeg = await velgTre(p);
    for (let forsok = 0; forsok < 4; forsok++) {
      await p.js(`(() => { const el = document.querySelector('#skjerm .dokk [data-h="gi"]:not([disabled])'); if (el) el.click(); })()`);
      try {
        await p.vent(`!!Rusj.S.spill.r.gitt[${jeg}] || Rusj.S.spill.r.fase !== "gi"`, forsok < 3 ? 1500 : 8000);
        return;
      } catch (e) {
        if (forsok === 3) throw e;
      }
    }
  };
  // The cards are on their way on this phone: the button is off, and the three stay lifted.
  const paVei = (p) => p.js(`!!document.querySelector('#skjerm .dokk [data-h="gi"][disabled]') && document.querySelectorAll("#skjerm .hj-hk.valgt").length === 3 && !document.querySelector("#skjerm .hj-hand.gir")`);
  // The phone whose turn it is plays one card, tapped in its hand once the hand is open (the cards
  // of the phone's seats have landed).
  const sist = new Map();
  const kort = async (p) => {
    const jeg = await p.nettMeg();
    await p.vent(`document.querySelector("#skjerm .hj-hand.min-tur") && !Rusj.nett.venter()`, 15000);
    const sp = await p.spill();
    const k = velg(sp.r, jeg);
    // (The room takes 20 messages per 10 s from a phone: a robot is slowed to a person's pace.)
    const vent = (sist.get(p) || 0) + 600 - Date.now();
    if (vent > 0) await t.sov(vent);
    sist.set(p, Date.now());
    await p.trekk(`#skjerm .hj-hk[data-v="${k}"]`, `!Rusj.S.spill.r.hender[${jeg}].includes(${k})`);
    return k;
  };
  const turHos = async () => {
    for (const p of med) if (await p.minTur()) return p;
    return null;
  };

  // ---------- A's own game against the phone, saved ----------
  await a.apne();
  await a.klikk('[data-h="nytt"]');
  await a.ventSkjerm("oppsett");
  await a.klikk('[data-h="mal"][data-v="50"]');
  await a.klikk('[data-h="start"]');
  await a.ventSkjerm("spill");
  await a.klikk("#tilbake");
  await a.ventSkjerm("hjem");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret && JSON.parse(lagret).spill && JSON.parse(lagret).oppsett.mal === "50", "Spillet mot mobilen ble ikke lagret før nettkampen");
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");

  // ---------- The room: three people, the fourth seat is the phone's ----------
  const lenke = await t.lagRom(a);
  await a.ventSkjerm("nett");
  await t.bliMed(b, lenke, "Testspiller B");
  await t.bliMed(c, lenke, "Testspiller C");
  await a.vent(`Rusj.nett.antall() === 3 && document.querySelector('[data-h="nett-start"]')`, 10000);
  const linje = await a.js(`(document.querySelector("#skjerm .nett-seter ~ .hjelp") || {}).textContent || ""`);
  if (t.norsk) t.sjekk(/Til 50/.test(linje) && /Ledige plasser spilles av mobilen \(middels\)/.test(linje), `Venterommet sier ikke hva som spilles: «${linje}»`);
  await a.bilde("venterom-tre");
  await a.klikk('[data-h="nett-start"]');
  for (const p of med) await p.ventSkjerm("spill");
  t.sjekk((await a.nettMeg()) === 0 && (await b.nettMeg()) === 1 && (await c.nettMeg()) === 2, "Plassene er ikke 0, 1 og 2");
  await t.fullt(lenke);
  let sp = await a.spill();
  t.sjekk(sp.modus === "nett" && sp.n === 3 && sp.mal === "50" && sp.niva === 2, "Rommet fikk ikke vertens oppsett (til 50, middels) og tre personer");
  t.sjekk(sp.r.fase === "gi" && !!sp.r.gitt[3] && !sp.r.gitt[0], "Mobilens plass har ikke valgt kort ved utdelingen");
  await likt("utdelingen");
  for (const p of med) await skjult(p, "utdelingen");
  if (t.norsk) {
    t.sjekk(/Testspiller B/.test(await a.tekst(".hj-bord")) && /Testspiller C/.test(await a.tekst(".hj-bord")) && /Mobil 1/.test(await a.tekst(".hj-bord")), `A ser ikke B, C og mobilens plass rundt bordet: «${await a.tekst(".hj-bord")}»`);
    t.sjekk(/Spiller 1/.test(await c.tekst(".hj-bord")) && /Mobil 1/.test(await c.tekst(".hj-bord")), `C ser ikke verten og mobilens plass: «${await c.tekst(".hj-bord")}»`);
  }
  await a.bilde("gi-start");

  // ---------- Passing: each on its own phone, the cards move when all three have chosen ----------
  // A card sent before the pass, straight to the room: every phone ignores it.
  let for_ = tekst(nokkel(await a.spill()));
  t.sjekk(await b.js(`Rusj.nett.send({ k: Rusj.S.spill.r.hender[1][0], r: 1, s: 0 })`), "Trekket før byttet ble ikke sendt");
  await b.vent("!Rusj.nett.venter()", 8000);
  await t.sov(300);
  for (const p of med) t.sjekk(tekst(nokkel(await p.spill())) === for_, `${p.navn}: et kort ble spilt før kortene var gitt`);
  await gi(a);
  await likt("at A har valgt");
  sp = await a.spill();
  t.sjekk(sp.r.fase === "gi" && sp.r.hender[0].length === 13 && sp.r.hender[1].length === 13, "Kortene skiftet hender før alle hadde valgt");
  if (t.norsk) {
    t.sjekk(/Venter på de andre/.test(await a.tekst(".hj-melding")), `A venter ikke: «${await a.tekst(".hj-melding")}»`);
    t.sjekk(/Har valgt/.test(await b.tekst(".hj-bord")), "B ser ikke at A har valgt");
  }
  t.sjekk((await a.js(`document.querySelectorAll("#skjerm .hj-hk.valgt").length`)) === 3, "A ser ikke de tre kortene den gir bort");
  // What A passes is in no other phone's page before it changes hands.
  await skjult(b, "A har valgt");
  await skjult(c, "A har valgt");
  await a.bilde("har-valgt");
  await b.bilde("ser-har-valgt");
  await gi(c);
  await gi(b);
  for (const p of med) await p.vent(`Rusj.S.spill.r.fase === "spill"`, 10000);
  await likt("byttet");
  sp = await a.spill();
  t.sjekk(sp.r.hender.every((h, i) => h.length === 13 - (sp.r.stikk.some((x) => x.p === i) ? 1 : 0)), "Alle har ikke 13 kort etter byttet");
  if (t.norsk) t.sjekk(/Du fikk .* fra /.test(await b.tekst(".hj-melding")) || sp.r.stikk.length > 0, `B får ikke vite hva den fikk: «${await b.tekst(".hj-melding")}»`);
  await b.bilde("fikk");

  // ---------- The whole match ----------
  let tilbake = false;
  let reaksjon = false;
  let utenTur = false;
  let gammelt = false;
  let runder = 0;
  let mobilKort = false;
  let kollisjon = false;
  for (let steg = 0; steg < 400; steg++) {
    sp = await a.spill();
    if (sp.lagt && sp.poeng.some((x) => x >= 50)) break;
    if (sp.r.fase === "ferdig") {
      // The round is over on every phone; the first tap deals the next for all three.
      runder++;
      const p = med[runder % 3];
      await p.vent(`document.querySelector('#skjerm .dokk [data-h="runde"]')`, 15000);
      if (runder === 1) {
        await a.vent(`document.querySelector("#skjerm .hj-resultat")`, 15000);
        await a.bilde("runde-ferdig");
      }
      await p.trekk('#skjerm .dokk [data-h="runde"]', `Rusj.S.spill.runde === ${sp.runde + 1}`);
      for (const q of med) await q.vent(`Rusj.S.spill.runde === ${sp.runde + 1}`, 10000);
      await likt("ny runde");
      continue;
    }
    if (sp.r.fase === "gi" && !kollisjon) {
      // Two passes for the same place in the room's list. B's line holds what B sends, so its
      // pass is on its way when A's gets the place: B sends its three cards again by itself, the
      // room drops the first («utdatert») and plays the second – and B tapped once.
      kollisjon = true;
      const jeg = await velgTre(b);
      await b.js(`(() => {
        const ekte = WebSocket.prototype.send;
        window.__holdt = [];
        window.__sendt = [];
        window.__hold = true;
        window.__slipp = () => { window.__hold = false; for (const [ws, m] of window.__holdt) ekte.call(ws, m); };
        WebSocket.prototype.send = function (m) {
          if (m === "ping") return ekte.call(this, m);
          window.__sendt.push(m);
          if (window.__hold) window.__holdt.push([this, m]);
          else ekte.call(this, m);
        };
      })()`);
      await b.klikk('#skjerm .dokk [data-h="gi"]');
      await b.vent(`window.__sendt.length === 1`, 5000).catch(() => t.feil("B sendte ikke kortene"));
      t.sjekk(await paVei(b), "B: knappen er ikke av (eller kortene ikke løftet) mens kortene er på vei");
      if (t.norsk) t.sjekk(/Venter på de andre/.test(await b.tekst(".hj-melding")), `B med kortene på vei: «${await b.tekst(".hj-melding")}»`);
      await b.bilde("kortene-pa-vei");
      // A tap more, on the button and on a card: nothing.
      await b.js(`document.querySelector('#skjerm .dokk [data-h="gi"]').click()`);
      await b.js(`document.querySelector("#skjerm .hj-hk.valgt").click()`);
      await t.sov(300);
      t.sjekk((await b.js("window.__sendt.length")) === 1 && (await paVei(b)), "B: et trykk til mens kortene var på vei gjorde noe");
      await gi(a);
      await b.vent(`window.__sendt.length === 2`, 8000).catch(() => t.feil("B sendte ikke kortene på nytt da A sitt trekk kom først"));
      const sendt = (await b.js("window.__sendt")).map((m) => JSON.parse(m));
      t.sjekk(sendt.length === 2 && sendt.every((m) => m.h === "trekk") && sendt[1].n === sendt[0].n + 1 && tekst(sendt[0].t) === tekst(sendt[1].t), `B sendte ikke det samme trekket for neste plass: ${tekst(sendt)}`);
      sp = await b.spill();
      t.sjekk(sp.r.fase === "gi" && !!sp.r.gitt[0] && !sp.r.gitt[jeg], "B sine kort kom fram selv om linja holdt dem");
      t.sjekk(await paVei(b), "B: knappen er på igjen mens kortene er sendt på nytt");
      await b.js("window.__slipp()");
      for (const p of med) await p.vent(`!!Rusj.S.spill.r.gitt[${jeg}]`, 10000).catch(() => t.feil(`${p.navn}: B sine kort kom ikke fram uten et nytt trykk`));
      await t.sov(600);
      t.sjekk((await b.js("window.__sendt.length")) === 2, `B sendte kortene ${await b.js("window.__sendt.length")} ganger (to: det som ble forkastet, og det som kom fram)`);
      sp = await a.spill();
      t.sjekk(tekst([...sp.r.gitt[jeg]].sort()) === tekst([...sendt[0].t.g].sort()), "Det som kom fram, er ikke de tre kortene B valgte");
      await likt("at B sine kort kom fram på andre forsøk");
      await gi(c);
      for (const p of med) await p.vent(`Rusj.S.spill.r.fase === "spill"`, 10000);
      await likt("byttet etter kollisjonen");
      continue;
    }
    if (sp.r.fase === "gi") {
      // All three tap «Gi kortene» at the same moment, once each: whoever the room drops sends
      // again by itself, and the cards change hands.
      for (const p of med) await velgTre(p);
      await Promise.all(med.map((p) => p.js(`document.querySelector('#skjerm .dokk [data-h="gi"]').click()`)));
      for (const p of med) await p.vent(`Rusj.S.spill.r.fase === "spill"`, 10000).catch(() => t.feil(`${p.navn}: kortene skiftet ikke hender da alle ga samtidig`));
      await likt("byttet");
      continue;
    }
    if (!tilbake && sp.r.stikkNr >= 4) {
      // B closes its tab in the middle of the hand and comes back: the same hand, replayed from the room.
      tilbake = true;
      await t.gjenoppkoble(b, a, nokkel);
      await skjult(b, "tilbake i kampen");
      await likt("at B kom tilbake");
      continue;
    }
    if (!reaksjon && sp.r.stikkNr >= 1) {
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
    if (!utenTur && sp.r.stikkNr >= 2) {
      // A card from a phone that does not have the turn, and a card for the phone's seat: nothing happens.
      utenTur = true;
      const ikke = med[(med.indexOf(p) + 1) % 3];
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(await ikke.js(`Rusj.nett.send({ k: Rusj.S.spill.r.hender[Rusj.nett.meg()][0], r: Rusj.S.spill.runde, s: Rusj.S.spill.r.stikkNr })`), "Trekket utenom tur ble ikke sendt");
      await ikke.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: et kort utenom tur ble spilt`);
    }
    const forNr = sp.r.stikkNr;
    const k = await kort(p);
    if (!gammelt && forNr >= 3) {
      // The same tap once more (a double tap, a slow line): the trick it names is old or the turn has passed.
      gammelt = true;
      await p.vent("!Rusj.nett.venter()", 8000);
      await likt("kortet");
      for_ = tekst(nokkel(await a.spill()));
      t.sjekk(await p.js(`Rusj.nett.send({ k: ${k}, r: ${sp.runde}, s: ${forNr} })`), "Det doble trekket ble ikke sendt");
      await p.vent("!Rusj.nett.venter()", 8000);
      await t.sov(300);
      for (const q of med) t.sjekk(tekst(nokkel(await q.spill())) === for_, `${q.navn}: et dobbelt trykk ble spilt`);
    }
    await likt(`steg ${steg}`);
    if (!mobilKort) {
      // The phone's seat has played in this trick or the one before: its card is on every table.
      const na = await a.spill();
      if ([...na.r.spilt.flatMap((x) => x.kort), ...na.r.stikk].some((x) => x.p === 3)) {
        mobilKort = true;
        await t.sov(1200);
        for (const q of med) await skjult(q, "mobilens plass har spilt");
        await p.bilde("mobilen-har-spilt");
      }
    }
    if (steg % 9 === 4) for (const q of med) await skjult(q, `steg ${steg}`);
    if (steg === 8) {
      await a.bilde("midt-i-kampen");
      await b.bilde("midt-i-kampen");
      await c.bilde("midt-i-kampen");
    }
  }
  t.sjekk(tilbake && reaksjon && utenTur && gammelt && mobilKort, `Kampen ble for kort til å teste alt (${[tilbake, reaksjon, utenTur, gammelt, mobilKort]})`);
  sp = await a.spill();
  t.sjekk(sp.lagt && sp.poeng.some((x) => x >= 50), `Kampen til 50 ble ikke ferdig: ${sp.poeng}`);
  t.sjekk(runder >= 1, "Kampen hadde ikke mer enn én runde");
  await likt("slutten");
  for (const p of med) {
    await p.vent(`document.querySelector('#skjerm .dokk [data-h="kaaring"]')`, 15000);
    if (p === a) await a.bilde("kampen-er-ferdig");
    await p.klikk('#skjerm .dokk [data-h="kaaring"]');
    await p.ventSkjerm("slutt");
  }
  const lav = Math.min(...sp.poeng);
  if (t.norsk) for (const p of med) t.sjekk((sp.poeng[await p.nettMeg()] === lav ? /^Du( vinner!$| og |, )/ : /^(?!Du[ ,]).* vinner!$/).test(await p.tekst("#skjerm h1")), `${p.navn}: kåringen sier «${await p.tekst("#skjerm h1")}»`);
  t.sjekk(await a.finnes('[data-h="nett-ny"]'), "Ingen «Ny kamp» på kåringen");
  await a.bilde("kaaring");
  await c.bilde("kaaring");

  // ---------- «Ny kamp»; C leaves in the middle of a hand and the phone plays on for it ----------
  await a.klikk('[data-h="nett-ny"]');
  for (const p of med) await p.vent(`Rusj.nett.kamp() === 2 && Rusj.S.skjerm === "spill"`, 10000);
  await likt("ny kamp");
  sp = await a.spill();
  t.sjekk(sp.runde === 1 && sp.poeng.every((x) => x === 0) && sp.r.fase === "gi" && sp.n === 3, "Kamp 2 begynner ikke med blanke ark og tre personer");
  for (const p of med) await skjult(p, "kamp 2");
  for (const p of [c, b, a]) await gi(p);
  for (const p of med) await p.vent(`Rusj.S.spill.r.fase === "spill"`, 10000);
  let borte = false;
  for (let steg = 0; steg < 200; steg++) {
    sp = await a.spill();
    if (sp.r.fase === "ferdig") break;
    if (!borte && sp.r.stikkNr >= 2 && sp.r.tur === 2) {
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
      if (t.norsk) t.sjekk(/Mobilen spiller/.test(await a.tekst(".hj-bord")), `A ser ikke at mobilen spiller for C: «${await a.tekst(".hj-bord")}»`);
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
    await kort(p);
    await likt(`kamp 2, steg ${steg}`);
  }
  t.sjekk(borte, "C fikk aldri forlatt kampen midt i en hånd");
  sp = await a.spill();
  t.sjekk(sp.r.fase === "ferdig" && sp.lagt, "A og B fikk ikke spilt hånden ferdig etter at C gikk");
  t.sjekk([26, 78].includes(sp.r.resultat.poeng.reduce((x, y) => x + y, 0)) && sp.r.tatt.flat().length === 52, "Runden ble ikke hel etter at C gikk");
  await likt("runden etter at C gikk");
  await a.vent(`document.querySelector("#skjerm .hj-resultat")`, 15000);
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
  if (t.norsk) t.sjekk(/Mobil 1/.test(await a.tekst(".hj-bord")) && /Mobil 3/.test(await a.tekst(".hj-bord")), "Spillet mot mobilen har ikke de tre mobilene sine");
  await a.bilde("fortsett-mot-mobilen");
}
