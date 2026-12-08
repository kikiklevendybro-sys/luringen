// Ballongen on the net: «Eget ord» with a phone each, three phones. A has a game saved on the phone
// and makes a room with a nickname (six balloons, one word each: the host's own settings); B and C
// join and A starts; a fourth phone is told the match has begun. A types the first word on its own
// phone – nothing of it is on the others' pages before they have found it – and B and C guess
// together: a right letter, a wrong one, two at the very same moment, a hint, a letter on a slow
// line, the tips, a reaction; B and then A close the tab and come back mid-word. The next in the ring (B) goes on and makes word 2; C
// leaves while it is guessed and A plays on alone until the basket lands; C's word is gone, so the
// result is next. «Ny kamp» with the two left: the next seat writes first; B leaves, and with only
// two the match is over for A too. A's saved game is untouched.
// In the Norwegian run C is on the ENGLISH edition of the game (the address decides the edition, the
// room code is the same): on the net its keys are all 29, as on every phone – the same for a word
// with Ø in it and for one without, so the keys give nothing away – it guesses Ø, and the phones
// stay in step.
const nokkel = (sp) => [sp.nr, sp.runder, sp.plan, sp.ute, sp.ferdig, sp.logg, sp.r && [sp.r.o, sp.r.k, sp.r.skriver, sp.r.gjettet, sp.r.hvem, sp.r.hint, sp.r.hintB || null, sp.r.utfall, sp.r.pass]];
const tast = (b) => `.bl-tast[data-h="bokstav"][data-v="${b}"]`;

export default async function (t) {
  const EN = t.sprak === "en";
  // (Æ, Ø and Å go through the room in the Norwegian and Danish editions; the English keys are A–Z.)
  const ORD1 = EN ? "RED CAR" : "RØD BIL";
  const ORD2 = EN ? "SUN" : "SOL";
  const FEIL = ["X", "Q", "Z", "W", "J", "V", "M"]; // in none of the words
  const bokstaver = (ord) => [...new Set(ord.replace(/ /g, ""))];

  const a = await t.telefon("A");
  const b = await t.telefon("B", { rolig: true });
  const c = await t.telefon("C", { rolig: true });
  const alle = [a, b, c];
  const lik = (sp) => JSON.stringify(nokkel(sp));
  // Wait until the phones agree with p.
  const enige = async (p, andre, hva) => {
    const mal = lik(await p.spill());
    for (const q of andre) {
      let ok = false;
      for (let i = 0; i < 40 && !ok; i++) {
        ok = lik(await q.spill()) === mal;
        if (!ok) await t.sov(200);
      }
      if (!ok) t.feil(`${q.navn} er uenig med ${p.navn} etter ${hva}`);
    }
  };
  // At most one move per phone per 600 ms (the room takes 20 messages in 10 s).
  const sist = new Map();
  const klar = async (p) => {
    const vent = (sist.get(p) || 0) + 600 - Date.now();
    if (vent > 0) await t.sov(vent);
    sist.set(p, Date.now());
  };
  const gjett = async (p, x, andre) => {
    await klar(p);
    await p.klikk(tast(x), 40);
    await p.vent(`Rusj.S.spill.r && Rusj.S.spill.r.gjettet.includes(${JSON.stringify(x)})`, 10000).catch(() => t.feil(`${p.navn}: ${x} ble aldri spilt`));
    await enige(p, andre, `${x} fra ${p.navn}`);
  };
  const skrivOrd = async (p, ord) => {
    for (const x of ord) await p.klikk(`.bl-tast[data-h="skriv"][data-v="${x === " " ? "mellomrom" : x}"]`, 40);
    t.sjekk((await p.spill()).utkast === ord, `${p.navn}: utkastet ble «${(await p.spill()).utkast}», ikke «${ord}»`);
  };
  // Nothing of the word is on this page: not in the document (tiles, labels, titles – scripts and
  // embedded files aside), not in what the phone keeps. funnet: the letters that are found; only
  // their tiles show a letter.
  const skjult = async (p, ord, funnet, hva) => {
    const deler = [ord, ...ord.split(" ")];
    const sett = await p.js(`(() => {
      const deler = ${JSON.stringify(deler)};
      const side = document.body.cloneNode(true);
      side.querySelectorAll("script, style").forEach((x) => x.remove());
      const steder = [side.outerHTML.replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, ""), document.title, JSON.stringify(localStorage)];
      return deler.filter((d) => steder.some((s) => s.includes(d)));
    })()`);
    t.sjekk(!sett.length, `${p.navn}: det hemmelige ordet står på siden ${hva} (${sett.join(", ")})`);
    const ruter = await p.js(`Array.from(document.querySelectorAll(".bl-ord .bl-rute")).map((x) => x.textContent.trim())`);
    const venta = ord.replace(/ /g, "").split("").map((x) => (funnet.includes(x) ? x : ""));
    t.sjekk(JSON.stringify(ruter) === JSON.stringify(venta), `${p.navn}: rutene ${hva}: ${JSON.stringify(ruter)}`);
    t.sjekk(!(await p.finnes(".bl-rute.egen")) && !(await p.finnes(".bl-tastatur.les")), `${p.navn} har skriverens side ${hva}`);
  };

  // ---------- A game on the phone first: it must be untouched afterwards ----------
  await a.apne();
  await a.klikk('[data-h="nytt"]');
  await a.ventSkjerm("oppsett");
  await a.klikk('[data-h="modus"][data-v="eget"]');
  await a.klikk('[data-h="ballonger"][data-v="6"]');
  await a.klikk('[data-h="start"]');
  await a.ventSkjerm("gi");
  await a.klikk('[data-h="lag-ord"]');
  await a.ventSkjerm("skriv");
  await skrivOrd(a, "KO");
  await a.klikk('[data-h="ferdig"]');
  await a.ventSkjerm("gjett");
  await a.klikk(tast("K"), 40);
  await a.klikk("#tilbake");
  await a.ventSkjerm("hjem");
  const LAGRET = t.nokkel("ballongen.v1");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret && JSON.parse(lagret).spill && JSON.parse(lagret).spill.r.gjettet.length === 1, "Spillet på mobilen ble ikke lagret før nettkampen");
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");

  // ---------- The room ----------
  const lenke = await t.lagRom(a, null, { kallenavn: "Testspiller A" });
  await t.bliMed(b, lenke, "Testspiller B");
  // (Norwegian run: C opens the same room from the English edition's page.)
  const blandet = t.norsk;
  const lenkeC = blandet ? t.url + new URL(await a.js(`document.querySelector('link[rel="alternate"][hreflang="en"]').href`)).pathname + lenke.slice(lenke.indexOf("#")) : lenke;
  await t.bliMed(c, lenkeC, "Testspiller C");
  if (blandet) t.sjekk((await c.js("document.documentElement.lang")) === "en" && (await c.js("Rusj.sprak")) === "en", "C er ikke på den engelske utgaven");
  const taster = (p) => p.antall('.bl-tast[data-h="bokstav"]');
  await a.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 3 && document.querySelector('[data-h="nett-start"]')`, 15000);
  await c.vent(`document.querySelectorAll(".nett-seter li.med").length === 3`, 8000);
  const seter = await c.js(`[...document.querySelectorAll(".nett-seter li b")].map((x) => x.textContent).join("|")`);
  t.sjekk(seter.startsWith("Testspiller A|Testspiller B|Testspiller C"), `Navnene i venterommet hos C: ${seter}`);
  if (t.norsk) t.sjekk(/6 ballonger · 1 ord hver/.test(await b.tekst("#skjerm")), `Oppsettet står ikke i venterommet: «${(await b.tekst("#skjerm")).replace(/\s+/g, " ").slice(0, 200)}»`);
  await a.bilde("venterom");
  await c.bilde("venterom");
  await a.klikk('[data-h="nett-start"]');
  for (const p of alle) await p.vent("window.Rusj && Rusj.nett && Rusj.nett.aktiv()", 15000);
  for (const [i, p] of alle.entries()) t.sjekk((await p.nettMeg()) === i, `${p.navn} har ikke plass ${i + 1}`);
  await t.fullt(lenke);

  // ---------- Word 1: A makes it, on A's phone only ----------
  await a.ventSkjerm("skriv");
  for (const p of [b, c]) {
    await p.ventSkjerm("gi");
    t.sjekk(!(await p.finnes('[data-h="skriv"]')) && !(await p.finnes('[data-h="ferdig"]')) && !(await p.finnes('[data-h="lag-ord"]')), `${p.navn} kan skrive ordet til A`);
    t.sjekk(/Testspiller A/.test(await p.tekst("#skjerm h1")), `${p.navn} ser ikke hvem som lager ordet: «${await p.tekst("#skjerm h1")}»`);
  }
  t.sjekk((await a.minTur()) && !(await b.minTur()), "Det er ikke skriverens tur mens ordet lages");
  if (t.norsk) t.sjekk(/Venter på Testspiller A/.test(await b.tittel()), `Tittelen hos B mens A skriver: «${await b.tittel()}»`);
  const sp0 = await a.spill();
  t.sjekk(sp0.ballonger === 6 && sp0.runder === 3 && JSON.stringify(sp0.plan) === "[0,1,2]" && sp0.modus === "eget", `Kampen fulgte ikke vertens oppsett: ${JSON.stringify([sp0.ballonger, sp0.runder, sp0.plan])}`);
  t.sjekk(await a.finnes('[data-h="ferdig"]:disabled'), "«Ferdig» skal være av før ordet har to bokstaver");
  await skrivOrd(a, ORD1);
  await a.klikk('[data-h="velg-hint"]');
  await a.vent(`document.querySelector('#ark:not([hidden]) [data-h="ark-svar"]')`);
  await a.klikk('#ark [data-h="ark-svar"][data-v="2"]');
  t.sjekk((await a.spill()).ekat === "ting", "Hintet fra den som skriver ble ikke valgt");
  t.sjekk(!(await a.tekst(".bl-utkast")).includes(ORD1.split(" ")[0]), "Utkastet vises uten at man holder på øyet");
  await a.bilde("skriver-ordet");
  await b.bilde("venter-pa-ordet");
  // The draft stays on the writer's phone until «Ferdig».
  for (const p of [b, c]) {
    const sp = await p.spill();
    t.sjekk(sp.r === null && !sp.utkast && !JSON.stringify(sp).includes(ORD1.split(" ")[0]), `${p.navn} har utkastet til A før «Ferdig»`);
  }
  await klar(a);
  await a.klikk('[data-h="ferdig"]');
  for (const p of alle) await p.ventSkjerm("gjett");
  await enige(a, [b, c], "at ordet ble sendt");
  t.sjekk((await b.spill()).r.o === ORD1 && (await b.spill()).r.k === "ting" && (await b.spill()).r.skriver === 0, "Ordet kom ikke likt fram");
  for (const p of [b, c]) await skjult(p, ORD1, [], "før noen har gjettet");
  // On the net every phone has all 29 keys, whatever its edition (C is on the English one in the
  // Norwegian run; all three are in the English run) – and they fit: four rows of the same width
  // inside the screen, the hint key with room for its text.
  const tastene = (p) =>
    p.js(`(() => {
      const r = (e) => e.getBoundingClientRect();
      const rader = Array.from(document.querySelectorAll(".bl-tastatur .bl-rad"));
      const hint = document.querySelector(".bl-hintknapp");
      const alle = Array.from(document.querySelectorAll(".bl-tastatur .bl-tast"));
      return {
        bokstaver: Array.from(document.querySelectorAll('.bl-tast[data-h="bokstav"]')).map((e) => e.dataset.v).join(""),
        hint: hint.className,
        rader: rader.map((e) => { const k = Array.from(e.children); return [k.length, Math.round(r(k[0]).left), Math.round(r(k[k.length - 1]).right)]; }),
        inne: alle.every((e) => r(e).left >= 0 && r(e).right <= innerWidth + 0.5 && r(e).bottom <= innerHeight + 0.5),
        minst: Math.round(Math.min(...alle.map((e) => Math.min(r(e).width, r(e).height)))),
        hintPlass: hint.scrollWidth <= hint.clientWidth + 1,
      };
    })()`);
  const ALLE29 = "ABCDEFGHIJKLMNOPQRSTUVWXYZÆØÅ"; // sprak-ok
  const tasterOk = (k) => k.bokstaver === ALLE29 && /\bvid3\b/.test(k.hint) && k.rader.length === 4 && k.rader.map((x) => x[0]).join() === "8,8,8,6" && k.rader.every((x) => Math.abs(x[1] - k.rader[0][1]) <= 1 && Math.abs(x[2] - k.rader[0][2]) <= 1) && k.inne && k.hintPlass && k.minst >= 24;
  const ord1Taster = { b: await tastene(b), c: await tastene(c) };
  for (const [navn, k] of Object.entries(ord1Taster)) t.sjekk(tasterOk(k), `Tastaturet på nett (${navn}) har ikke 29 taster som får plass: ${JSON.stringify(k)}`);
  t.sjekk(JSON.stringify(ord1Taster.c.rader) === JSON.stringify(ord1Taster.b.rader), `Tastene ligger ulikt på de to mobilene som gjetter: ${JSON.stringify([ord1Taster.b.rader, ord1Taster.c.rader])}`);
  await c.bilde("gjett-start");
  // The writer sees the word and watches; the keys are the guessers'.
  t.sjekk((await a.antall(".bl-ord .bl-rute.egen")) === 6 && (await a.finnes(".bl-tastatur.les")), "Skriveren ser ikke sitt eget ord, eller har et levende tastatur");
  t.sjekk((await b.minTur()) && (await c.minTur()) && !(await a.minTur()), "Det skal være begge gjetternes tur, ikke skriverens");
  await a.bilde("skriveren-ser-pa");
  await b.bilde("gjett-start");
  await a.klikk(tast(FEIL[0]), 40);
  await a.klikk('[data-h="hint"]', 40);
  await t.sov(700);
  t.sjekk((await b.spill()).r.gjettet.length === 0 && (await b.spill()).r.hint === 0, "Skriveren fikk gjette på sitt eget ord");
  t.sjekk(!(await b.finnes('[data-h="angre"]')), "«Angre» finnes på nett");

  const [r1, ...resten1] = bokstaver(ORD1);
  await gjett(b, r1, [a, c]); // right
  for (const p of [b, c]) await skjult(p, ORD1, [r1], "etter én riktig bokstav");
  await gjett(c, FEIL[0], [a, b]); // wrong: a balloon pops
  t.sjekk((await a.js(`Rusj.S.spill.r.gjettet.length`)) === 2, "Bokstavene ble ikke spilt én gang hver");
  // Both guessers tap at the very same moment: both letters are played, once each.
  await klar(b);
  await klar(c);
  await Promise.all([c.klikk(tast(resten1[0]), 40), b.klikk(tast(FEIL[1]), 40)]); // (C's is Ø in the Norwegian run)
  for (const p of alle) await p.vent(`Rusj.S.spill.r.gjettet.length === 4 && !Rusj.nett.venter()`, 12000).catch(async () => t.feil(`${p.navn}: to bokstaver samtidig ble ikke begge spilt (${JSON.stringify((await p.spill()).r.gjettet)})`));
  await enige(a, [b, c], "to bokstaver samtidig");
  const g4 = (await a.spill()).r.gjettet;
  t.sjekk(new Set(g4).size === 4 && g4.includes(resten1[0]) && g4.includes(FEIL[1]), `To bokstaver samtidig: ${JSON.stringify(g4)}`);
  for (const p of [b, c]) t.sjekk(!(await p.finnes(".bl-tast.sendt")) && !(await p.finnes(".bl-tastatur.venter")), `${p.navn}: tastene står fortsatt som «sendes»`);
  // The hint is the writer's own category – asked for by a guesser, shown to all.
  await klar(c);
  await c.klikk('[data-h="hint"]');
  for (const p of alle) await p.vent(`Rusj.S.spill.r.hint === 1`, 8000);
  t.sjekk((t.norsk ? /En ting/ : /\S/).test(await b.tekst(".bl-hintrad")), "Hintet fra den som skrev, vises ikke hos B");
  await enige(a, [b, c], "hintet");
  await b.bilde("midt-i-ordet");
  await c.bilde("midt-i-ordet");
  // A slow line (held here: the move is taken and kept, as while the room has not answered): C's
  // letter shows as on its way, no key can be tapped, and a second tap sends nothing. The line
  // gives up without the letter having gone: the key is live again, and nothing was played.
  const treg = resten1[1];
  await c.js(`(() => { const n = Rusj.nett; const ekte = { send: n.send, venter: n.venter }; window.__holdt = []; n.send = (t) => (window.__holdt.push(t), true); n.venter = () => true; window.__slipp = () => { n.send = ekte.send; n.venter = ekte.venter; Rusj.vis(); }; })()`);
  await c.klikk(tast(treg), 40);
  t.sjekk((await c.finnes(`${tast(treg)}.sendt[aria-disabled="true"]`)) && (await c.finnes(".bl-tastatur.venter")), "Bokstaven som er på vei, vises ikke som «sendes»");
  t.sjekk((await c.antall('.bl-tast[data-h="bokstav"]:not([aria-disabled="true"])')) === 0 && (await c.finnes('[data-h="hint"][aria-disabled="true"]')), "Tastene er levende mens en bokstav er på vei");
  await c.klikk(tast(treg), 40);
  await c.klikk(tast(FEIL[2]), 40);
  await c.klikk('[data-h="hint"]', 40);
  t.sjekk((await c.js("window.__holdt.length")) === 1, "En bokstav på vei ble sendt flere ganger, eller en ny gikk mens den ventet");
  await t.sov(700);
  await c.bilde("bokstav-pa-vei");
  await c.js("window.__slipp()");
  t.sjekk(!(await c.finnes(".bl-tast.sendt")) && !(await c.finnes(".bl-tastatur.venter")) && (await c.finnes(`${tast(treg)}:not([aria-disabled="true"])`)), "Tasten ble ikke levende igjen da bokstaven ikke gikk");
  t.sjekk((await a.spill()).r.gjettet.length === 4 && (await c.spill()).r.gjettet.length === 4, "En bokstav som aldri gikk, ble spilt");
  // The tips in a match on the net: what happens when someone leaves, and that the word a player
  // makes goes through the room.
  await b.klikk("#reglerknapp");
  await b.vent(`document.querySelector("#ark:not([hidden]) .tips li")`, 5000);
  const tips = await b.js(`Array.from(document.querySelectorAll("#ark .tips li")).map((x) => x.textContent)`);
  t.sjekk(tips.length === 5, `Tipsene på nett: ${tips.length} stk`);
  if (t.norsk) {
    t.sjekk(tips.some((x) => /så lenge minst to er igjen\. Er dere bare to, er kampen over for begge\./.test(x)), "Tipsene sier ikke hva som skjer når noen går");
    t.sjekk(tips.some((x) => /ordet du lager, gjennom rommet til de andre mobilene\. Rommet slettes senest et døgn etter siste aktivitet\./.test(x)), "Tipsene sier ikke at ordet går gjennom rommet, og når rommet slettes");
    // The rule about hints is the one for a word a player made: no clue from the word bank.
    const hintRegel = await b.js(`document.querySelectorAll("#ark .steg li")[1].textContent`);
    t.sjekk(/Har den som laget ordet, valgt et hint, viser hint-knappen det først\. Så viser den en bokstav\./.test(hintRegel) && !/et tips/.test(hintRegel), `Regelen om hint på nett: «${hintRegel}»`);
    t.sjekk(!tips.some((x) => /Angre/.test(x) && !/ikke angres/.test(x)), "Tipsene lover «Angre» på nett");
  }
  await b.bilde("tips-pa-nett");
  await b.klikk('#ark [data-h="lukk-ark"]');
  // One reaction goes across.
  await a.klikk('[data-h="nett-reaksjoner"]');
  await a.klikk('#ark [data-h="nett-reaksjon"][data-v="1"]');
  await b.vent(`document.querySelector("#nett-boble")`, 5000).catch(() => t.feil("B så ikke reaksjonen fra A"));
  // A guesser closes the tab and comes back: the same word, as far as it was found – and no more.
  await t.gjenoppkoble(b, c, nokkel);
  t.sjekk((await b.skjerm()) === "gjett", `B kom tilbake på «${await b.skjerm()}»`);
  await skjult(b, ORD1, [r1, resten1[0]], "etter gjenoppkobling");
  // The writer comes back too: to the watching page, with the word.
  await t.gjenoppkoble(a, c, nokkel);
  t.sjekk((await a.skjerm()) === "gjett" && (await a.finnes(".bl-rute.egen")) && (await a.finnes(".bl-tastatur.les")), "Skriveren kom ikke tilbake til sin egen side");
  for (const p of [b, c]) await skjult(p, ORD1, [r1, resten1[0]], "etter at skriveren kom tilbake");
  // The rest of the letters, in turn.
  for (const [n, x] of resten1.slice(1).entries()) await gjett(n % 2 ? b : c, x, alle);
  for (const p of alle) {
    await p.vent(`document.querySelector(".bl-svar")`, 8000);
    t.sjekk((await p.spill()).r.utfall === "reddet", `${p.navn}: ordet ble ikke funnet`);
    t.sjekk((await p.js(`Array.from(document.querySelectorAll(".bl-ord .bl-rute")).map((x) => x.textContent.trim()).join("")`)) === ORD1.replace(/ /g, ""), `${p.navn} ser ikke hele ordet når det er funnet`);
  }
  // The next in the ring goes on, and nobody else.
  t.sjekk((await b.finnes('[data-h="neste"]')) && !(await a.finnes('[data-h="neste"]')) && !(await c.finnes('[data-h="neste"]')), "«Lag neste ord» skal bare være hos B");
  t.sjekk((await a.finnes(".bl-vent-linje")) && /Testspiller B/.test(await a.tekst(".bl-vent-linje")), "A ser ikke hvem som går videre");
  t.sjekk((await b.minTur()) && !(await a.minTur()) && !(await c.minTur()), "Det er ikke Bs tur til å gå videre");
  await t.sov(900);
  await a.bilde("ordet-funnet");
  await b.bilde("ordet-funnet");
  await klar(b);
  await b.klikk('[data-h="neste"]');

  // ---------- Word 2: B makes it; C leaves while it is guessed ----------
  await b.ventSkjerm("skriv");
  for (const p of [a, c]) await p.ventSkjerm("gi");
  t.sjekk((await a.spill()).nr === 1 && (await a.spill()).logg.length === 1, "Kampen gikk ikke videre til ord 2");
  t.sjekk((await b.spill()).utkast === "", "Utkastet til B er ikke tomt");
  await skrivOrd(b, ORD2);
  await klar(b);
  await b.klikk('[data-h="ferdig"]');
  for (const p of alle) await p.ventSkjerm("gjett");
  await enige(b, [a, c], "ord 2");
  for (const p of [a, c]) await skjult(p, ORD2, [], "på ord 2");
  // The keys are the same as for word 1 (which had an Ø in the Norwegian run; this one has none):
  // nothing about them tells what the word holds.
  const ord2Taster = await tastene(c);
  t.sjekk(tasterOk(ord2Taster) && JSON.stringify(ord2Taster) === JSON.stringify(ord1Taster.c) && (await taster(a)) === 29, `Tastaturet endret seg fra ord 1 til ord 2: ${JSON.stringify([ord1Taster.c, ord2Taster])}`);
  await gjett(a, FEIL[0], [b, c]);
  await gjett(c, FEIL[1], [a, b]);
  await c.bilde("for-c-gaar");
  await t.forlat(c);
  for (const p of [a, b]) {
    await p.vent(`Rusj.nett.erUte(2) && Rusj.S.spill.ute.includes(2)`, 10000).catch(() => t.feil(`${p.navn}: plassen til C ble ikke tatt ut`));
    await t.sov(300);
    t.sjekk(!(await p.finnes('#ark [data-h="nett-forlat"]')), `${p.navn}: kampen stoppet da C gikk`);
    t.sjekk(await p.js("Rusj.nett.aktiv()"), `${p.navn} er ikke lenger i kampen etter at C gikk`);
    // The word C was going to make is gone: this is the last one.
    t.sjekk((await p.spill()).runder === 2 && JSON.stringify((await p.spill()).plan) === "[0,1]", `${p.navn}: ordet til C står fortsatt i planen`);
  }
  await enige(a, [b], "at C gikk");
  await a.bilde("c-gikk");
  // A guesses on alone until the basket lands.
  for (const x of FEIL.slice(2, 6)) await gjett(a, x, [b]);
  for (const p of [a, b]) {
    await p.vent(`document.querySelector(".bl-svar")`, 8000);
    t.sjekk((await p.spill()).r.utfall === "landet", `${p.navn}: kurven landet ikke`);
    t.sjekk((await p.antall(".bl-ord .bl-rute.mistet")) === ORD2.length, `${p.navn} ser ikke ordet etter landingen`);
  }
  // C is out, so A is the next in the ring – to the result.
  t.sjekk((await a.finnes('[data-h="neste"]')) && !(await b.finnes('[data-h="neste"]')), "«Se resultatet» skal være hos A");
  await t.sov(900);
  await a.bilde("landet");
  await b.bilde("landet");
  await klar(a);
  await a.klikk('[data-h="neste"]');
  for (const p of [a, b]) await p.ventSkjerm("slutt");
  t.sjekk(lik(await a.spill()) === lik(await b.spill()), "Sluttstillingen er ulik hos A og B");
  t.sjekk(/1 \S+ 2/.test(await a.tekst(".banner")), `Kåringen viser ikke 1 av 2: «${await a.tekst(".banner")}»`);
  t.sjekk(/Testspiller A/.test(await b.tekst(".bl-logg")) && /Testspiller B/.test(await b.tekst(".bl-logg")), "Ordlista viser ikke hvem som laget ordene");
  t.sjekk((await a.finnes('[data-h="nett-ny"]')) && !(await a.finnes('[data-h="igjen"]')), "Ingen «Ny kamp» på kåringen");
  t.sjekk(!(await c.js("Rusj.paNett()")), "C er fortsatt «på nett»");
  await a.bilde("kaaring");
  await b.bilde("kaaring");

  // ---------- «Ny kamp» with the two left: B writes first; B leaves, and the match is over ----------
  await a.klikk('[data-h="nett-ny"]');
  for (const p of [a, b]) await p.vent(`Rusj.nett.kamp() === 2 && Rusj.nett.aktiv() && Rusj.S.skjerm !== "slutt"`, 10000);
  await b.ventSkjerm("skriv");
  await a.ventSkjerm("gi");
  const sp2 = await a.spill();
  t.sjekk(sp2.antall === 2 && JSON.stringify(sp2.plan) === "[1,0]" && !sp2.logg.length && !sp2.ute.length, `Kamp 2 startet ikke riktig: ${JSON.stringify([sp2.antall, sp2.plan, sp2.logg.length, sp2.ute])}`);
  await b.bilde("ny-kamp");
  await skrivOrd(b, ORD2);
  await klar(b);
  await b.klikk('[data-h="ferdig"]');
  for (const p of [a, b]) await p.ventSkjerm("gjett");
  await gjett(a, bokstaver(ORD2)[0], [b]);
  await t.forlat(b);
  await a.vent(`document.querySelector('#ark [data-h="nett-forlat"]')`, 10000).catch(() => t.feil("A fikk ikke vite at kampen er over da B gikk"));
  await a.bilde("to-igjen-en-gikk");
  await a.klikk('#ark [data-h="nett-forlat"]');
  await a.ventSkjerm("hjem");
  t.sjekk(!(await a.js("Rusj.paNett()")), "A er fortsatt «på nett»");

  // A's own game: exactly as saved before the matches on the net (only `_tid` moves).
  const utenTid = (x) => JSON.stringify({ ...JSON.parse(x), _tid: 0 });
  t.sjekk(utenTid(await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`)) === utenTid(lagret), "Spillet A hadde lagret, ble endret av nettkampen");
  t.sjekk(await a.finnes('[data-h="fortsett"]'), "«Fortsett» mangler etter nettkampen");
  await a.bilde("hjem-etterpa");
}
