// Løgnhalsen on the net: two truths and a lie with a phone each, three phones. A has a game saved on
// the phone (one round chosen there: the host's setup) and makes a room; B and C join, A starts; a
// fourth phone is told the match has begun. A swaps the theme and types three claims on its own
// phone – nothing of them is on the others' pages before «Bland og send», and after it nothing on
// any other page says which one is the lie – B and C vote in secret (B closes the tab mid-vote and
// comes back), and every phone shows the lie, who believed what and the points. B says its claims
// out loud: only the number goes, B holds the card to see it (and comes back to it after closing
// the tab), A votes and after 20 s B goes on without C. C tells the last turn and takes everyone to «Kåringen». «Ny kamp»: B tells first;
// B leaves, and with two left the match is over. A's saved game is untouched.
// In the Norwegian run C is on the ENGLISH edition of the game (the same themes in the same order:
// the phones stay in step).
const nokkel = (sp) => [sp.k, sp.fase, sp.steg, sp.tema, sp.teller, sp.leder, sp.kort, sp.logn, sp.hoyt, sp.stem, sp.poeng, sp.ute, sp.ferdig];

const PASTANDER = {
  nb: ["Jeg har sovet i en hengekøye", "Jeg har spist sneglesuppe", "Jeg har vunnet en sykkel"],
  en: ["I have slept in a hammock", "I have eaten snail soup", "I once won a bicycle"],
  da: ["Jeg har sovet i en hængekøje", "Jeg har spist sneglesuppe", "Jeg har vundet en cykel"],
};

export default async function (t) {
  const P = PASTANDER[t.sprak];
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
  // Nothing of the draft on this page or in this phone's memory (before «Bland og send»).
  const utenUtkast = async (p, tekster, hva) => {
    const sett = await p.js(`(() => {
      const deler = ${JSON.stringify(tekster)};
      const side = document.body.cloneNode(true);
      side.querySelectorAll("script, style").forEach((x) => x.remove());
      const steder = [side.outerHTML, document.title, JSON.stringify(Rusj.S.spill), JSON.stringify(localStorage)];
      return deler.filter((d) => steder.some((s) => s.includes(d)));
    })()`);
    t.sjekk(!sett.length, `${p.navn}: utkastet står på siden ${hva} (${sett.join(", ")})`);
  };
  // Nothing on this page says which claim is the lie: no stamp or mark, and the three buttons are
  // the same apart from their number and text.
  const ingenFasit = async (p, hva) => {
    const x = await p.js(`(() => {
      const knapper = Array.from(document.querySelectorAll('#skjerm [data-h="n-merk"]'));
      const form = knapper.map((k) => k.outerHTML.replace(/data-v="\\d"/, "").replace(/aria-label="[^"]*"/, "").replace(/<span class="lh-ptekst">[\\s\\S]*$/, "").replace(/>\\d</g, "><"));
      return { n: knapper.length, former: new Set(form).size, merket: !!document.querySelector("#skjerm .lh-stempel, #skjerm .logn, #skjerm .sant, #skjerm .lh-sant, #skjerm .mappe.apen") };
    })()`);
    t.sjekk(x.n === 3 && x.former === 1 && !x.merket, `${p.navn}: siden sier noe om hvilken som er løgnen ${hva}: ${JSON.stringify(x)}`);
  };
  const stem = async (p, v) => {
    await p.klikk(`#skjerm [data-h="n-merk"][data-v="${v}"]`);
    t.sjekk(await p.finnes(`#skjerm [data-h="n-merk"][data-v="${v}"][aria-pressed="true"]`), `${p.navn}: valget ble ikke merket`);
    await klar(p);
    await p.klikk("#lh-n-stem");
    await p.vent(`Rusj.S.spill.stem[Rusj.nett.meg()] === ${v} || Rusj.S.spill.fase === "vist"`, 10000).catch(() => t.feil(`${p.navn}: stemmen kom aldri fram`));
  };

  // ---------- A game on the phone first (one round chosen): it must be untouched afterwards ----------
  await a.apne();
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");
  await a.klikk('[data-h="nytt"]');
  await a.ventSkjerm("oppsett");
  await a.klikk('[data-h="runder"][data-v="-1"]');
  await a.klikk('[data-h="start"]');
  await a.ventSkjerm("tur");
  await a.klikk("#tilbake");
  await a.ventSkjerm("hjem");
  const LAGRET = t.nokkel("lognhalsen.v1");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret && JSON.parse(lagret).spill && JSON.parse(lagret).oppsett.runder === 1, "Spillet på mobilen ble ikke lagret før nettkampen");

  // ---------- The room ----------
  const lenke = await t.lagRom(a, null, { kallenavn: "Testspiller A" });
  await t.bliMed(b, lenke, "Testspiller B");
  const blandet = t.norsk;
  const lenkeC = blandet ? t.url + new URL(await a.js(`document.querySelector('link[rel="alternate"][hreflang="en"]').href`)).pathname + lenke.slice(lenke.indexOf("#")) : lenke;
  await t.bliMed(c, lenkeC, "Testspiller C");
  if (blandet) t.sjekk((await c.js("document.documentElement.lang")) === "en" && (await c.js("Rusj.sprak")) === "en", "C er ikke på den engelske utgaven");
  await a.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 3 && document.querySelector('[data-h="nett-start"]')`, 15000);
  if (t.norsk) t.sjekk(/1 runde · /.test(await b.tekst("#skjerm")), `Oppsettet står ikke i venterommet: «${(await b.tekst("#skjerm")).replace(/\s+/g, " ").slice(0, 200)}»`);
  await b.bilde("venterom");
  await a.klikk('[data-h="nett-start"]');
  for (const p of alle) await p.vent("window.Rusj && Rusj.nett && Rusj.nett.aktiv()", 15000);
  for (const [i, p] of alle.entries()) t.sjekk((await p.nettMeg()) === i, `${p.navn} har ikke plass ${i + 1}`);
  await t.fullt(lenke);

  // ---------- Turn 1: A writes on A's phone, B and C vote ----------
  for (const p of alle) await p.ventSkjerm("n-skriv");
  const sp0 = await a.spill();
  t.sjekk(sp0.runder === 1 && sp0.teller === 0 && sp0.antall === 3, `Kampen fulgte ikke vertens oppsett: ${JSON.stringify([sp0.runder, sp0.teller, sp0.antall])}`);
  t.sjekk(await a.finnes('#skjerm textarea[data-felt="n-utkast"][maxlength="120"]'), "A har ikke feltene for påstandene");
  for (const p of [b, c]) t.sjekk(!(await p.finnes("#skjerm textarea")) && !(await p.finnes('[data-h="n-fortell"]')) && !(await p.finnes('[data-h="n-tema"]')), `${p.navn} kan skrive påstandene til A`);
  if (t.norsk) t.sjekk(/Testspiller A skriver …/.test(await b.tekst("#skjerm")), "B ser ikke hvem som skriver");
  t.sjekk((await a.minTur()) && !(await b.minTur()), "Det er ikke fortellerens tur mens påstandene skrives");
  t.sjekk(await a.finnes("#lh-n-send:disabled"), "«Bland og send» skal være av før tre påstander er skrevet");
  // A new theme: for every phone.
  await klar(a);
  await a.klikk('[data-h="n-tema"]');
  await a.vent(`Rusj.S.spill.tema !== ${sp0.tema}`, 8000).catch(() => t.feil("Nytt tema kom ikke"));
  await enige(a, [b, c], "nytt tema");
  for (const [i, tekst] of P.entries()) await a.skrivInn(`#lh-n-felt-${i}`, tekst);
  await a.skrivInn("#lh-n-felt-0", P[0] + " " + "x".repeat(80)); // more than 60 signs: cut
  const forste = await a.js(`document.querySelector("#lh-n-felt-0").value`);
  t.sjekk([...forste].length === 60, `Feltet tok ${[...forste].length} tegn`);
  t.sjekk((await a.tekst("#lh-n-tegn-0")) === "60/60", `Telleren: «${await a.tekst("#lh-n-tegn-0")}»`);
  // Emoji: the field and the counter agree (30 of them is 30/60, and 60 fit).
  await a.skrivInn("#lh-n-felt-0", "😀".repeat(30));
  t.sjekk((await a.tekst("#lh-n-tegn-0")) === "30/60", `Telleren med 30 emoji: «${await a.tekst("#lh-n-tegn-0")}»`);
  await a.skrivInn("#lh-n-felt-0", "😀".repeat(61));
  const emoji = await a.js(`document.querySelector("#lh-n-felt-0").value`);
  t.sjekk([...emoji].length === 60 && (await a.tekst("#lh-n-tegn-0")) === "60/60", `Feltet tok ${[...emoji].length} emoji, telleren sier «${await a.tekst("#lh-n-tegn-0")}»`);
  t.sjekk(await a.js(`document.querySelector("#lh-n-felt-0").maxLength >= ${JSON.stringify("😀".repeat(60))}.length`), "Feltets maxlength stopper før 60 emoji");
  await a.skrivInn("#lh-n-felt-0", P[0]);
  t.sjekk(await a.finnes("#lh-n-send:not(:disabled)"), "«Bland og send» er av med tre påstander");
  await a.bilde("skriver");
  await b.bilde("venter-pa-pastander");
  for (const p of [b, c]) await utenUtkast(p, P, "før «Bland og send»");
  await klar(a);
  await a.klikk("#lh-n-send");
  for (const p of alle) await p.ventSkjerm("n-stem");
  await enige(a, [b, c], "at påstandene ble sendt");
  const sp1 = await b.spill();
  t.sjekk(JSON.stringify([...sp1.kort].sort()) === JSON.stringify([...P].sort()) && sp1.kort[sp1.logn] === P[2], `Påstandene kom ikke likt fram: ${JSON.stringify([sp1.kort, sp1.logn])}`);
  for (const p of [b, c]) await ingenFasit(p, "mens de stemmer");
  t.sjekk(!(await a.finnes('#skjerm [data-h="n-merk"]')), "Fortelleren kan stemme");
  t.sjekk((await b.minTur()) && (await c.minTur()) && !(await a.minTur()), "Det skal være de andres tur, ikke fortellerens");
  await b.bilde("stemmer");
  await a.bilde("fortelleren-venter");
  // The rules on the net.
  await b.klikk("#reglerknapp");
  await b.vent(`document.querySelector("#ark:not([hidden]) .tips li")`, 5000);
  const tips = await b.js(`Array.from(document.querySelectorAll("#ark .tips li")).map((x) => x.textContent)`);
  t.sjekk(tips.length === 6, `Tipsene på nett: ${tips.length} stk`);
  if (t.norsk) {
    t.sjekk(tips.some((x) => /så lenge dere er minst tre\. Blir dere færre, er kampen over for alle\./.test(x)), "Tipsene sier ikke hva som skjer når noen går");
    t.sjekk(tips.some((x) => /påstandene gjennom rommet til de andre mobilene\. Rommet slettes senest et døgn etter siste aktivitet\./.test(x)), "Tipsene sier ikke at påstandene går gjennom rommet, og når rommet slettes");
  }
  await b.bilde("tips-pa-nett");
  await b.klikk('#ark [data-h="lukk-ark"]');
  // B closes the tab mid-vote and comes back to its own ballot.
  await t.gjenoppkoble(b, a, nokkel);
  t.sjekk((await b.skjerm()) === "n-stem" && (await b.finnes('#skjerm [data-h="n-merk"]')), "B kom ikke tilbake til stemmeseddelen");
  await ingenFasit(b, "etter gjenoppkobling");
  await stem(b, sp1.logn); // right
  await ingenFasit(c, "etter at B har stemt");
  t.sjekk(!(await b.finnes('#skjerm [data-h="n-merk"]')), "B kan stemme to ganger");
  await b.bilde("har-stemt");
  await stem(c, (sp1.logn + 1) % 3); // fooled
  for (const p of alle) await p.ventSkjerm("n-vist");
  await enige(a, [b, c], "fasiten");
  const r1 = await a.spill();
  t.sjekk(JSON.stringify(r1.poeng) === "[1,1,0]", `Poengene etter tur 1: ${JSON.stringify(r1.poeng)}`);
  for (const p of alle) {
    t.sjekk((await p.antall("#skjerm .lh-pastand.logn .lh-stempel")) === 1 && (await p.antall("#skjerm .lh-stemmer li")) === 2, `${p.navn}: fasiten viser ikke løgnen og hvem som trodde hva`);
  }
  t.sjekk((await a.finnes('#skjerm .dokk [data-h="n-neste"]')) && !(await b.finnes('#skjerm [data-h="n-neste"]')), "«Neste» skal være hos fortelleren");
  await t.sov(900);
  await a.bilde("fasit");
  await b.bilde("fasit");
  await c.bilde("fasit");
  await klar(a);
  await a.klikk('#skjerm [data-h="n-neste"]');

  // ---------- Turn 2: B says them out loud; only the number goes ----------
  for (const p of alle) await p.ventSkjerm("n-skriv");
  t.sjekk((await b.finnes("#skjerm textarea")) && !(await a.finnes("#skjerm textarea")), "B har ikke feltene");
  await b.klikk('[data-h="n-modus"]');
  await b.klikk('[data-h="n-logn"][data-v="1"]');
  await b.bilde("si-dem-hoyt");
  await klar(b);
  await b.klikk("#lh-n-send");
  for (const p of alle) await p.ventSkjerm("n-stem");
  await enige(b, [a, c], "tallet");
  const sp2 = await a.spill();
  t.sjekk(sp2.hoyt === true && sp2.kort === null && sp2.logn === 1, `Si det høyt: ${JSON.stringify([sp2.hoyt, sp2.kort, sp2.logn])}`);
  for (const p of [a, c]) await ingenFasit(p, "når det sies høyt");
  // B holds the card to see the number; it is gone again when B lets go.
  t.sjekk(!/\b2\b/.test(await b.tekst("#skjerm .mappe")), "Tallet står på kortet før B holder på det");
  const slipp = await b.hold('#skjerm [data-mappe="n-logn"]');
  t.sjekk((await b.finnes("#skjerm .mappe.apen")) && /2/.test(await b.tekst("#skjerm .mappe-bakside")), "Kortet viser ikke tallet når B holder på det");
  await b.bilde("holder-kortet");
  await slipp();
  t.sjekk(!(await b.finnes("#skjerm .mappe.apen")), "Kortet ble ikke lukket");
  await t.gjenoppkoble(b, c, nokkel);
  t.sjekk((await b.finnes('#skjerm [data-mappe="n-logn"]')) && !(await b.finnes('#skjerm [data-h="n-merk"]')), "B kom ikke tilbake til fortellerens side");
  await stem(a, 1);
  t.sjekk(!(await b.finnes('#skjerm [data-h="n-lukk"]')), "B kan gå videre før det har gått 20 sekunder");
  await b.vent(`document.querySelector('#skjerm [data-h="n-lukk"]')`, 26000).catch(() => t.feil("B fikk aldri gå videre uten C"));
  if (t.norsk) t.sjekk(/Gå videre uten Testspiller C/.test(await b.tekst('#skjerm [data-h="n-lukk"]')), `Knappen: «${await b.tekst('#skjerm [data-h="n-lukk"]')}»`);
  await b.bilde("ga-videre-uten");
  await klar(b);
  await b.klikk('#skjerm [data-h="n-lukk"]');
  for (const p of alle) await p.ventSkjerm("n-vist");
  await enige(b, [a, c], "fasiten uten C");
  const r2 = await a.spill();
  t.sjekk(JSON.stringify(r2.poeng) === "[2,1,0]" && r2.siste.av === 1, `Poengene etter tur 2: ${JSON.stringify([r2.poeng, r2.siste.av])}`);
  t.sjekk((await a.antall("#skjerm .lh-tall.logn .lh-stempel")) === 1, "Fasiten viser ikke nummeret som var løgnen");
  if (t.norsk) t.sjekk(/Stemte ikke: Testspiller C/.test(await a.tekst("#skjerm")), "Fasiten sier ikke hvem som ikke stemte");
  await t.sov(900);
  await c.bilde("fasit-hoyt");
  await klar(b);
  await b.klikk('#skjerm [data-h="n-neste"]');

  // ---------- Turn 3: C tells the last turn, then «Kåringen» ----------
  for (const p of alle) await p.ventSkjerm("n-skriv");
  for (const [i, tekst] of P.entries()) await c.skrivInn(`#lh-n-felt-${i}`, tekst);
  await c.bilde("skriver");
  await klar(c);
  await c.klikk("#lh-n-send");
  for (const p of alle) await p.ventSkjerm("n-stem");
  const sp3 = await a.spill();
  await stem(a, (sp3.logn + 1) % 3);
  await stem(b, (sp3.logn + 2) % 3);
  for (const p of alle) await p.ventSkjerm("n-vist");
  await enige(c, [a, b], "tur 3");
  t.sjekk((await c.spill()).siste.lurt === 2, "C lurte ikke begge");
  t.sjekk(await c.finnes('#skjerm .dokk .knapp[data-h="n-neste"]'), "C har ikke «Til kåringen»");
  await t.sov(900);
  await c.bilde("lurte-alle");
  await klar(c);
  await c.klikk('#skjerm .dokk .knapp[data-h="n-neste"]');
  for (const p of alle) await p.ventSkjerm("slutt");
  await enige(a, [b, c], "kåringen");
  t.sjekk(JSON.stringify((await a.spill()).poeng) === "[2,1,2]", `Sluttstillingen: ${JSON.stringify((await a.spill()).poeng)}`);
  t.sjekk((await a.finnes('[data-h="nett-ny"]')) && !(await a.finnes('[data-h="igjen"]')) && !(await a.finnes('[data-h="del"]')) && !(await a.finnes(".flere-spill")), "Kåringen på nett har ikke «Ny kamp», eller har ting fra spillet på én mobil");
  t.sjekk(await a.finnes(".lh-priser .lh-pris"), "Kåringen har ingen priser");
  await a.bilde("kaaring");
  await c.bilde("kaaring");

  // ---------- «Ny kamp»: B tells first; B leaves and the match is over ----------
  await a.klikk('[data-h="nett-ny"]');
  for (const p of alle) await p.vent(`Rusj.nett.kamp() === 2 && Rusj.nett.aktiv() && Rusj.S.skjerm === "n-skriv"`, 10000);
  const k2 = await a.spill();
  t.sjekk(k2.teller === 1 && k2.k === 0 && JSON.stringify(k2.poeng) === "[0,0,0]", `Kamp 2 startet ikke riktig: ${JSON.stringify([k2.teller, k2.k, k2.poeng])}`);
  t.sjekk(await b.finnes("#skjerm textarea"), "B skriver ikke først i kamp 2");
  await b.bilde("ny-kamp");
  await t.forlat(b);
  for (const p of [a, c]) await p.vent(`document.querySelector('#ark [data-h="nett-forlat"]')`, 10000).catch(() => t.feil(`${p.navn} fikk ikke vite at kampen er over da B gikk`));
  await a.bilde("to-igjen");
  await a.klikk('#ark [data-h="nett-forlat"]');
  await a.ventSkjerm("hjem");
  t.sjekk(!(await a.js("Rusj.paNett()")), "A er fortsatt «på nett»");

  const utenTid = (x) => JSON.stringify({ ...JSON.parse(x), _tid: 0 });
  t.sjekk(utenTid(await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`)) === utenTid(lagret), "Spillet A hadde lagret, ble endret av nettkampen");
  t.sjekk(await a.finnes('[data-h="fortsett"]'), "«Fortsett» mangler etter nettkampen");
  const lagring = await a.js("JSON.stringify(localStorage)");
  t.sjekk(!P.some((x) => lagring.includes(x)), "En påstand fra nettkampen er lagret på mobilen");
  await a.bilde("hjem-etterpa");
}
