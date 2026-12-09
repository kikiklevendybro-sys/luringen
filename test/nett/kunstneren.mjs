// Kunstneren on the net, a phone each. A has a game of its own saved on the phone, with one round
// of 45 s set up, and makes a room; B and C join (in the Norwegian run C is on the ENGLISH edition:
// a word is checked by the drawer's edition). Tegn og gjett, three drawings: A draws slowly and the
// others see the stroke arrive while it is drawn; B guesses wrong (nothing is sent) and then right;
// B and then A close the tab mid-drawing and come back to the same drawing. B draws and C guesses
// it; C draws and leaves in the middle – the drawing ends without points, and the match is over.
// Then Hviskeleken on four phones, from B's setup: everyone draws and guesses at once, D leaves in
// the middle of a step and the chains go on without D; at the end every phone has every chain and
// plays the drawings stroke by stroke. A's own game is untouched.
const nokkel = (sp) =>
  sp && (sp.modus === "hvisk" ? [sp.k, sp.lev, sp.kjeder.map((k) => k.ledd.length), sp.ute, sp.ferdig] : [sp.tur, sp.fase, sp.nops, sp.biter, sp.strek.length, sp.poeng, sp.historikk.length, sp.ute, sp.ferdig]);

// Points as fractions of the sheet (0–1).
const linje = (x0, y0, x1, y1, n = 10) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
const sirkel = (cx, cy, r, n = 28) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)]);

async function punkter(p, liste) {
  const r = await p.js(`(() => { const b = document.querySelector(".kunst-lerret").getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
  return liste.map(([fx, fy]) => ({ x: r.x + fx * r.w, y: r.y + fy * r.h }));
}
// One stroke with the mouse; ms between two points (slow: the bits go while it is drawn).
// midt: called halfway, with the button still down.
async function strek(p, liste, { ms = 8, midt } = {}) {
  const P = await punkter(p, liste);
  await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: P[0].x, y: P[0].y });
  await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: P[0].x, y: P[0].y, button: "left", buttons: 1, clickCount: 1 });
  for (const [i, q] of P.slice(1).entries()) {
    await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: q.x, y: q.y, button: "left", buttons: 1 });
    await new Promise((r) => setTimeout(r, ms));
    if (midt && i === Math.floor(P.length / 2)) await midt();
  }
  const sist = P[P.length - 1];
  await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sist.x, y: sist.y, button: "left", buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 120));
}
// Type into a field the way a person does (the page hears «input»), then send the form.
async function skriv(p, sel, tekst, send) {
  await p.js(`(() => { const f = document.querySelector(${JSON.stringify(sel)}); f.focus(); f.value = ${JSON.stringify(tekst)}; f.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await p.klikk(send, 60);
}
// The match's own keys on this phone (the one-phone game and its drawings).
const egneNokler = (p, t) =>
  p.js(`(() => { const ut = {}; for (const k of Object.keys(localStorage).sort()) if (k.startsWith(${JSON.stringify(t.nokkel("kunstneren"))})) { const v = JSON.parse(localStorage.getItem(k)); if (v && typeof v === "object") delete v._tid; ut[k] = v; } return JSON.stringify(ut); })()`);
// Ink on a canvas (pixels that are not blank paper).
const blekk = (p, sel) =>
  p.js(`(() => { const c = document.querySelector(${JSON.stringify(sel)}); if (!c || !c.width) return -1; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 32) if (Math.abs(d[i] - 255) + Math.abs(d[i + 1] - 241) + Math.abs(d[i + 2] - 221) > 60) n++; return n; })()`);

export default async function (t) {
  const a = await t.telefon("A");
  const b = await t.telefon("B");
  const c = await t.telefon("C", { rolig: true });
  const alle = [a, b, c];
  const lik = (sp) => JSON.stringify(nokkel(sp));
  const enige = async (p, andre, hva) => {
    const mal = lik(await p.spill());
    for (const q of andre) {
      let ok = false;
      for (let i = 0; i < 50 && !ok; i++) {
        ok = lik(await q.spill()) === mal;
        if (!ok) await t.sov(200);
      }
      if (!ok) t.feil(`${q.navn} er uenig med ${p.navn} etter ${hva}: ${lik(await q.spill())} / ${mal}`);
    }
  };
  // Nothing of the word on this page or in what the phone keeps.
  const skjult = async (p, ord, hva) => {
    const funnet = await p.js(`(() => {
      const side = document.body.cloneNode(true);
      side.querySelectorAll("script, style").forEach((x) => x.remove());
      const o = ${JSON.stringify(ord.toLocaleLowerCase())};
      return [side.innerText, side.outerHTML, document.title, JSON.stringify(localStorage)].some((s) => s.toLocaleLowerCase().includes(o));
    })()`);
    t.sjekk(!funnet, `${p.navn}: ordet «${ord}» står på siden ${hva}`);
  };
  const holdKort = async (p) => {
    await p.vent(`document.querySelector("#skjerm .mappe")`, 10000);
    const slipp = await p.hold("#skjerm .mappe", 700);
    await slipp();
    await p.vent(`document.querySelector('[data-h="n-start"]') && !document.querySelector('[data-h="n-start"]').disabled`, 5000);
  };

  // ---------- A game on the phone first: one round of 45 s; it must be untouched afterwards ----------
  await a.apne();
  await a.klikk('[data-h="nytt"]');
  await a.ventSkjerm("oppsett");
  await a.klikk('[data-h="mer"]');
  await a.klikk('[data-h="tid"][data-v="45"]');
  await a.klikk('[data-h="runder"][data-v="1"]');
  await a.klikk('[data-h="start"]');
  await a.ventSkjerm("ord");
  const slipp = await a.hold("#skjerm .mappe", 700);
  await slipp();
  await a.klikk('[data-h="tegn-start"]', 50);
  await a.vent("document.querySelector('.kunst-lerret') && document.getElementById('nedtelling').hidden", 8000);
  await strek(a, sirkel(0.5, 0.4, 0.2));
  await a.klikk("#tilbake");
  await a.ventSkjerm("hjem");
  const lagret = await egneNokler(a, t);
  t.sjekk(/"strek":\["/.test(lagret), `Spillet på mobilen ble ikke lagret før nettkampen: ${lagret.slice(0, 120)}`);
  t.sjekk(await a.finnes('[data-h="nett-apne"]'), "Ingen «Spill med en venn på nett» på hjemskjermen");

  // ---------- The room ----------
  const lenke = await t.lagRom(a, null, { kallenavn: "Testspiller A" });
  await t.bliMed(b, lenke, "Testspiller B");
  const blandet = t.norsk;
  const lenkeC = blandet ? t.url + new URL(await a.js(`document.querySelector('link[rel="alternate"][hreflang="en"]').href`)).pathname + lenke.slice(lenke.indexOf("#")) : lenke;
  await t.bliMed(c, lenkeC, "Testspiller C");
  if (blandet) t.sjekk((await c.js("Rusj.sprak")) === "en", "C er ikke på den engelske utgaven");
  await a.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 3 && document.querySelector('[data-h="nett-start"]')`, 15000);
  if (t.norsk) t.sjekk(/Tegn og gjett · 45 s per tegning · 1 runde/.test(await b.tekst("#skjerm")), `Oppsettet står ikke i venterommet: «${(await b.tekst("#skjerm")).replace(/\s+/g, " ").slice(0, 200)}»`);
  await b.bilde("venterom");
  await a.klikk('[data-h="nett-start"]');
  for (const p of alle) await p.vent("window.Rusj && Rusj.nett && Rusj.nett.aktiv()", 15000);
  await t.fullt(lenke);

  // ---------- Drawing 1: A draws on A's phone, B and C type ----------
  for (const p of alle) await p.ventSkjerm("n-klar");
  t.sjekk((await a.minTur()) && !(await b.minTur()), "Det er ikke tegnerens tur mens ordet velges");
  t.sjekk(!(await b.finnes("#skjerm .mappe")) && !(await b.finnes('[data-h="n-start"]')), "B har tegnerens kort");
  await a.bilde("tegneren-klar");
  await b.bilde("gjetteren-klar");
  await holdKort(a);
  await a.klikk('[data-h="n-start"]', 50);
  for (const p of alle) await p.ventSkjerm("n-tegn", 15000);
  const ord1 = (await a.spill()).ord.o;
  for (const p of [b, c]) await skjult(p, ord1, "mens det tegnes");
  t.sjekk((await b.minTur()) && (await a.minTur()), "Alle skal ha tur mens det tegnes");
  await a.vent("document.getElementById('nedtelling').hidden", 8000);
  // A slow stroke: halfway, the first bits are on B's sheet while A's button is still down.
  let midtVei = null;
  await strek(a, linje(0.15, 0.2, 0.85, 0.7, 40), {
    ms: 60,
    midt: async () => {
      await b.vent(`Rusj.S.spill.strek.length === 1 && Rusj.S.spill.apen`, 6000).catch(() => {});
      midtVei = await b.spill();
      await b.bilde("strek-kommer");
    },
  });
  t.sjekk(midtVei && midtVei.strek.length === 1 && midtVei.apen, `Streken kom ikke fram mens den ble tegnet (${JSON.stringify(midtVei && [midtVei.strek.length, midtVei.apen])})`);
  await strek(a, sirkel(0.5, 0.5, 0.18), { ms: 20 });
  await a.vent(`Rusj.S.spill.strek.length === 2 && !Rusj.S.spill.apen`, 8000);
  await enige(a, [b, c], "to streker");
  t.sjekk((await blekk(b, ".kunst-ark.skue canvas")) > 50, "Streken synes ikke på arket til B");
  await a.bilde("tegner");
  await b.bilde("ser-tegningen");
  await c.bilde("ser-tegningen");
  // A wrong guess stays on B's phone.
  const for_ = (await b.spill()).historikk.length;
  await skriv(b, "#kunst-ngjett", "qqq zzz", "#kunst-nsend");
  await t.sov(400);
  if (t.norsk) t.sjekk(/«qqq zzz» var ikke riktig/.test(await b.tekst("#kunst-forsok")), `B får ikke vite at gjetningen var feil: «${await b.tekst("#kunst-forsok")}»`);
  t.sjekk((await a.spill()).fase === "tegn" && (await a.spill()).historikk.length === for_, "En feil gjetning ble sendt");
  await b.bilde("feil-gjetning");
  // B closes the tab and comes back: the same drawing, as far as it got.
  await t.gjenoppkoble(b, c, nokkel);
  t.sjekk((await b.skjerm()) === "n-tegn" && (await b.finnes(".kunst-ark.skue")), "B kom ikke tilbake til arket");
  await t.sov(600);
  t.sjekk((await blekk(b, ".kunst-ark.skue canvas")) > 50, "Tegningen er borte hos B etter gjenoppkobling");
  // The drawer closes the tab too: back on the board, with the same clock.
  const klokke = await a.js("Rusj.S.spill && document.querySelector('#kunst-tid .timer-tid').textContent");
  await t.gjenoppkoble(a, c, nokkel);
  t.sjekk((await a.skjerm()) === "n-tegn" && (await a.finnes(".kunst-ark.levende .kunst-lerret")), "A kom ikke tilbake til tegnebrettet");
  const klokke2 = await a.js("document.querySelector('#kunst-tid .timer-tid').textContent");
  const sek = (x) => Number(String(x).split(":").pop());
  t.sjekk(sek(klokke2) <= sek(klokke) && sek(klokke2) > 0, `Klokka til A startet på nytt etter gjenoppkobling (${klokke} → ${klokke2})`);
  await strek(a, linje(0.2, 0.85, 0.8, 0.85, 10), { ms: 15 });
  await a.vent(`Rusj.S.spill.strek.length === 3 && !Rusj.S.spill.apen`, 8000);
  await enige(a, [b, c], "en strek etter gjenoppkobling");
  // The right word (as A's edition has it), typed in capitals with an article.
  await skriv(b, "#kunst-ngjett", ` ${ord1.toUpperCase()} `, "#kunst-nsend");
  for (const p of alle) await p.ventSkjerm("n-klar", 10000);
  await enige(a, [b, c], "riktig gjetning");
  const sp1 = await a.spill();
  t.sjekk(sp1.historikk.length === 1 && sp1.historikk[0].ok && sp1.historikk[0].g === 1 && JSON.stringify(sp1.poeng) === "[1,1,0]", `Riktig gjetning ga feil poeng: ${JSON.stringify([sp1.historikk[0], sp1.poeng])}`);
  // (C is on the English edition in the Norwegian run.)
  if (t.norsk) t.sjekk(/Testspiller B guessed it: \+1 to Testspiller B and Testspiller A\./.test(await c.tekst("#skjerm")), `C ser ikke hvem som gjettet: «${(await c.tekst("#skjerm")).replace(/\s+/g, " ").slice(0, 160)}»`);
  await c.bilde("forrige-tegning");

  // ---------- Drawing 2: B draws, C guesses (on the English edition in the Norwegian run) ----------
  await holdKort(b);
  await b.klikk('[data-h="n-start"]', 50);
  for (const p of alle) await p.ventSkjerm("n-tegn", 15000);
  await b.vent("document.getElementById('nedtelling').hidden", 8000);
  await strek(b, sirkel(0.4, 0.4, 0.25), { ms: 20 });
  await b.vent(`Rusj.S.spill.strek.length === 1 && !Rusj.S.spill.apen`, 8000);
  const ord2 = (await b.spill()).ord;
  t.sjekk(ord2.l === (blandet ? "nb" : t.sprak), `Ordet har ikke tegnerens utgave: ${JSON.stringify(ord2)}`);
  await c.bilde("gjetter-pa-nett");
  await skriv(c, "#kunst-ngjett", ord2.o, "#kunst-nsend");
  for (const p of alle) await p.ventSkjerm("n-klar", 10000);
  await enige(b, [a, c], "C gjettet");
  t.sjekk(JSON.stringify((await a.spill()).poeng) === "[1,2,1]", `Poengene etter tegning 2: ${JSON.stringify((await a.spill()).poeng)}`);

  // ---------- Drawing 3: C draws and leaves in the middle ----------
  await holdKort(c);
  await c.klikk('[data-h="n-start"]', 50);
  for (const p of alle) await p.ventSkjerm("n-tegn", 15000);
  await c.vent("document.getElementById('nedtelling').hidden", 8000);
  await strek(c, linje(0.1, 0.1, 0.9, 0.9, 12), { ms: 15 });
  await c.vent(`Rusj.S.spill.strek.length === 1 && !Rusj.S.spill.apen`, 8000);
  await t.forlat(c);
  for (const p of [a, b]) {
    await p.ventSkjerm("n-slutt", 10000);
    const sp = await p.spill();
    t.sjekk(sp.ferdig && sp.historikk.length === 3 && !sp.historikk[2].ok && sp.ute.includes(2), `${p.navn}: tegningen til C ble ikke avsluttet da C gikk (${JSON.stringify([sp.historikk.length, sp.ute])})`);
  }
  await enige(a, [b], "at C gikk");
  t.sjekk((await a.finnes('[data-h="nett-ny"]')) && (await a.finnes('[data-h="spill-av"]')), "Kåringen mangler «Ny kamp» eller utstillingen");
  await a.bilde("kaaring");
  await b.bilde("kaaring");
  await t.forlat(a);
  await t.forlat(b);
  t.sjekk((await egneNokler(a, t)) === lagret, "Spillet A hadde lagret, ble endret av nettkampen");
  t.sjekk(await a.finnes('[data-h="fortsett"]'), "«Fortsett» mangler etter nettkampen");

  // ---------- Hviskeleken: four phones, from B's setup ----------
  // (…/kunstneren/#hvisk: the setup with Hviskeleken for four, as the front page's card opens it)
  await b.apne(b.side + "#hvisk");
  await b.ventSkjerm("oppsett");
  t.sjekk((await b.js("Rusj.S.oppsett.modus")) === "hvisk", "Hviskeleken er ikke valgt i oppsettet til B");
  await b.klikk("#tilbake");
  await b.ventSkjerm("hjem");
  const d = await t.telefon("D", { rolig: true });
  const hlenke = await t.lagRom(b, null, { kallenavn: "Testspiller B" });
  await t.bliMed(a, hlenke, "Testspiller A");
  await t.bliMed(c, hlenke, "Testspiller C");
  await t.bliMed(d, hlenke, "Testspiller D");
  await b.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 4 && document.querySelector('[data-h="nett-start"]')`, 15000);
  await b.klikk('[data-h="nett-start"]');
  const fire = [b, a, c, d]; // (seats 0–3)
  for (const p of fire) await p.ventSkjerm("n-htegn", 15000);
  const tegnOgSend = async (p, i) => {
    await strek(p, sirkel(0.3 + 0.1 * i, 0.45, 0.2), { ms: 10 });
    await strek(p, linje(0.1, 0.8, 0.9, 0.8 - 0.1 * i, 8), { ms: 10 });
    await p.klikk('[data-h="n-hferdig"]', 60);
  };
  await b.bilde("hvisk-tegn");
  await Promise.all(fire.map((p, i) => tegnOgSend(p, i)));
  for (const p of fire) await p.ventSkjerm("n-hgjett", 20000);
  await enige(b, [a, c, d], "steg 1");
  await a.bilde("hvisk-gjett");
  await Promise.all(fire.map((p, i) => skriv(p, "#kunst-ngjett", `gjetning ${i + 1}`, "#kunst-nsend")));
  for (const p of fire) await p.ventSkjerm("n-htegn", 20000);
  // Step 3: B delivers, D leaves; the step ends when A and C have delivered too.
  await tegnOgSend(b, 0);
  await b.ventSkjerm("n-hvent");
  await b.bilde("hvisk-venter");
  await t.forlat(d);
  await tegnOgSend(a, 1);
  await tegnOgSend(c, 2);
  for (const p of [b, a, c]) await p.vent(`Rusj.S.spill.k === 3`, 15000);
  await enige(b, [a, c], "at D gikk");
  for (const p of [b, a, c]) {
    if ((await p.skjerm()) === "n-htegn") await tegnOgSend(p, 3);
    else await skriv(p, "#kunst-ngjett", `siste ${p.navn}`, "#kunst-nsend");
  }
  for (const p of [b, a, c]) await p.ventSkjerm("n-kjede", 20000);
  await enige(b, [a, c], "kjedene");
  const kj = (await b.spill()).kjeder.map((k) => k.ledd.length);
  t.sjekk(JSON.stringify(kj.slice().sort()) === "[3,3,4,4]", `Kjedene ble ${JSON.stringify(kj)}`);
  // B's own chain, link by link; each drawing plays stroke by stroke.
  for (let i = 0; i < 4; i++) if (await b.finnes('[data-h="n-vis-neste"]')) await b.klikk('[data-h="n-vis-neste"]', 400);
  await t.sov(1500);
  t.sjekk((await blekk(b, '.kunst-ark[data-ark="k0-0"] canvas')) > 30, "Den første tegningen i kjeden synes ikke");
  await b.bilde("kjeden");
  await b.klikk('[data-h="spill-av"][data-v="k0-0"]', 300);
  await b.bilde("kjeden-spilles-av");
  await a.klikk('[data-h="n-kjede"][data-v="1"]', 200);
  for (let i = 0; i < 4; i++) if (await a.finnes('[data-h="n-vis-neste"]')) await a.klikk('[data-h="n-vis-neste"]', 300);
  await a.bilde("en-annen-kjede");
  // A reload at the end: the same chains.
  await t.gjenoppkoble(c, null, nokkel);
  t.sjekk((await c.skjerm()) === "n-kjede", `C kom tilbake på «${await c.skjerm()}»`);
  for (const p of [b, a, c]) await t.forlat(p);
}
