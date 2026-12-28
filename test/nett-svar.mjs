// The common course of an online browser test for the games with «førstemann til svaret»
// (rusj/kit/nettsvar.js): A has a game on its phone, makes a room; B, C and D join. Everyone sees the
// same card. A wrong answer stays on the phone; B is first and gets 5, A 4; the answer is on no other
// screen before that phone is done. C types while the others answer: its field, its text and its
// cursor are left alone. D says «Vet ikke». Card 2: B closes its tab while typing and comes back to the
// same card with its text; one phone never taps «Neste kort», and the next card comes anyway. Card 3:
// D leaves and is not waited for. Card 4: the hint, then the time runs out by itself on every phone; a
// right answer in the field counts. The rest, «Kåringen», «Ny kamp»; A's own game is untouched.
//
// o: { id, offline: async (a) => … (a game on A's phone; ends on the home screen), venterom: /…/ (the
//      setup line in the waiting room, Norwegian), hint: ".css-of-the-hint",
//      start: (sp) => … and avskrift: (kort) => "the text on the card" (optional) }
export async function forstTilSvaret(t, o) {
  const a = await t.telefon("A");
  const b = await t.telefon("B", { rolig: true });
  const c = await t.telefon("C", { rolig: true });
  const d = await t.telefon("D", { rolig: true });
  const LAGRET = t.nokkel(`${o.id}.v1`);
  const nokkel = (sp) => [sp.nr, sp.fase, sp.k && sp.k.s, sp.svar, sp.ga, sp.poeng, sp.ute, sp.ferdig];
  const likt = async (inne, hva) => {
    for (let forsok = 0; forsok < 50; forsok++) {
      const alle = await Promise.all(inne.map(async (p) => JSON.stringify(nokkel(await p.spill()))));
      if (alle.every((x) => x === alle[0])) return;
      await t.sov(200);
    }
    t.feil(`Mobilene er uenige etter ${hva}`);
  };
  const kort = (p, nr, ms = 20000) => p.vent(`Rusj.S.skjerm === "ns-kort" && Rusj.S.spill.nr === ${nr} && !!document.querySelector("#ns-felt")`, ms);
  const fasit = (p, nr, ms = 15000) => p.vent(`Rusj.S.skjerm === "ns-fasit" && Rusj.S.spill.nr === ${nr}`, ms);
  const svar = async (p, tekst) => {
    await p.skrivInn("#ns-felt", tekst);
    await p.klikk("#ns-send", 80);
  };
  const riktig = async (p) => (await p.spill()).k.s;
  // Does the page show the answer (as text, or in an attribute that is read or could be looked up)?
  // A trick riddle may have its answer in the question itself: that proves nothing.
  const viser = async (p, tekst) => !String((await p.spill()).k.q || "").toLowerCase().includes(tekst.toLowerCase()) && p.js(`(() => { const s = document.querySelector("#skjerm"); return (s.textContent + " " + Array.from(s.querySelectorAll("*")).flatMap((el) => Array.from(el.attributes).filter((x) => /^(aria-|data-|title|alt|value|placeholder)/.test(x.name)).map((x) => x.value)).join(" ")).toLowerCase().includes(${JSON.stringify(tekst.toLowerCase())}); })()`);
  const klare = async (inne) => {
    for (const p of inne) await p.klikk('[data-h="ns-klar"]', 60);
  };
  // The card, the field and the button must fit above a phone's keyboard (about 300 px of a small phone).
  const plass = async (p, hva) => {
    const bunn = await p.js(`(() => { window.scrollTo(0, 0); return Math.round(document.querySelector("#ns-send").getBoundingClientRect().bottom); })()`);
    const hoyde = await p.js("innerHeight");
    if (hoyde > 600) t.sjekk(bunn <= hoyde * 0.62, `${p.navn}: «Svar» ligger ${bunn} px ned av ${hoyde} (${hva}): under tastaturet`);
  };

  // ---------- A's own game, then the room ----------
  await a.apne();
  await o.offline(a);
  await a.ventSkjerm("hjem");
  const lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(!!lagret, "Spillet ble ikke lagret før nettkampen");
  await a.bilde("hjem");
  const lenke = await t.lagRom(a);
  await t.bliMed(b, lenke, "Testspiller B");
  await t.bliMed(c, lenke, "Testspiller C");
  await t.bliMed(d, lenke, "Testspiller D");
  await a.vent(`document.querySelectorAll(".nett-seter li:not(.ledig)").length === 4`, 10000);
  await a.bilde("venterom");
  if (t.norsk) t.sjekk(o.venterom.test(await a.tekst("#skjerm")), "Venterommet viser ikke oppsettet");
  await a.klikk('[data-h="nett-start"]');
  for (const p of [a, b, c, d]) await p.ventSkjerm("ns-klar");
  await a.bilde("klar");
  if (o.start) o.start(await a.spill());

  // ---------- Card 1 ----------
  for (const p of [a, b, c, d]) await kort(p, 0);
  await likt([a, b, c, d], "første kort");
  await a.bilde("kort-1");
  await plass(a, "kort 1");
  await t.fullt(lenke);
  let s = await riktig(a);
  for (const p of [a, b, c, d]) t.sjekk(!(await viser(p, s)), `${p.navn} viser svaret for tidlig`);
  await svar(b, "zzz qqq");
  await b.vent(`document.querySelector("[data-ns-linje]").classList.contains("feil")`, 3000).catch(() => t.feil("B får ikke vite at svaret var feil"));
  await b.bilde("feil-svar");
  if (o.avskrift) {
    await svar(b, o.avskrift((await b.spill()).k));
    await b.vent(`document.querySelector("[data-ns-linje]").classList.contains("kortet")`, 3000).catch(() => t.feil("Å skrive av kortet blir ikke stoppet"));
  }
  t.sjekk(!(await a.js(`JSON.stringify(Rusj.S.spill).includes("zzz")`)), "Et feil svar gikk til rommet");
  // C types slowly while the others answer.
  await c.skrivInn("#ns-felt", "halvfer");
  await c.js(`(() => { const f = document.querySelector("#ns-felt"); f.focus(); f.setSelectionRange(3, 3); window.__felt = f; })()`);
  await svar(b, s.toLowerCase());
  await b.vent(`!!document.querySelector(".ns-ferdig.ok")`, 8000).catch(() => t.feil("B fikk ikke riktig"));
  await c.vent(`document.querySelectorAll(".ns-hvem li.ok").length === 1`, 8000).catch(() => t.feil("C ser ikke at B har det"));
  t.sjekk(await c.js(`window.__felt === document.querySelector("#ns-felt") && document.activeElement === window.__felt && window.__felt.value === "halvfer" && window.__felt.selectionStart === 3`), "Feltet til C ble rørt da B svarte");
  t.sjekk(!(await viser(c, s)) && !(await viser(a, s)), "Svaret vises hos dem som fortsatt tenker");
  await b.bilde("riktig");
  await c.bilde("andre-har-det");
  await svar(a, s);
  await c.vent(`document.querySelectorAll(".ns-hvem li.ok").length === 2`, 8000);
  await d.klikk('[data-h="ns-gi"]');
  await d.bilde("vet-ikke");
  await svar(c, s);
  for (const p of [a, b, c, d]) await fasit(p, 0);
  await likt([a, b, c, d], "kort 1");
  t.sjekk((await a.spill()).poeng.join() === "4,5,3,0", `Poengene er ${(await a.spill()).poeng.join()}`);
  await a.bilde("fasit");
  await klare([a, b, c, d]);

  // ---------- Card 2: B closes the tab ----------
  for (const p of [a, b, c, d]) await kort(p, 1, 12000);
  await b.skrivInn("#ns-felt", "nesten der");
  await t.gjenoppkoble(b, null, (sp) => [sp.nr, sp.k.s, sp.poeng]);
  t.sjekk((await b.js(`document.querySelector("#ns-felt").value`)) === "nesten der", "Det B hadde skrevet ble borte");
  s = await riktig(b);
  await svar(b, s);
  await a.klikk('[data-h="ns-gi"]');
  await c.klikk('[data-h="ns-gi"]');
  await svar(d, s);
  for (const p of [a, b, c, d]) await fasit(p, 1);
  await likt([a, b, c, d], "kort 2");
  // Only three are ready: the next card comes by itself.
  await klare([a, b, c]);

  // ---------- Card 3: D leaves ----------
  for (const p of [a, b, c, d]) await kort(p, 2, 20000);
  s = await riktig(a);
  await svar(a, s);
  await b.klikk('[data-h="ns-gi"]');
  await c.klikk('[data-h="ns-gi"]');
  await t.sov(500);
  t.sjekk((await a.skjerm()) === "ns-kort", "Kortet ble ferdig før D hadde svart");
  await t.forlat(d);
  for (const p of [a, b, c]) await fasit(p, 2);
  await likt([a, b, c], "at D gikk");
  await klare([a, b, c]);

  // ---------- Card 4: nobody answers ----------
  for (const p of [a, b, c]) await kort(p, 3);
  await b.vent(`!!document.querySelector(${JSON.stringify(o.hint)})`, 45000).catch(() => t.feil("Hintet kom ikke"));
  await b.bilde("hint");
  // (Right in the field when the time runs out, but never sent: it counts.)
  await c.skrivInn("#ns-felt", await riktig(c));
  for (const p of [a, b, c]) await fasit(p, 3, 50000).catch(() => t.feil(`${p.navn}: tiden gikk ikke ut av seg selv`));
  await likt([a, b, c], "at tiden gikk ut");
  t.sjekk((await a.spill()).svar[2], "Riktig svar i feltet da tiden gikk ut, talte ikke");
  await klare([a, b, c]);

  // ---------- The last card and «Kåringen» ----------
  const antall = (await a.spill()).kort;
  for (let nr = 4; nr < antall - 1; nr++) {
    for (const p of [a, b, c]) await kort(p, nr);
    if (nr === 5) await a.bilde("kort-6");
    for (const p of [a, b, c]) await p.klikk('[data-h="ns-gi"]', 60);
    for (const p of [a, b, c]) await fasit(p, nr);
    await klare([a, b, c]);
  }
  for (const p of [a, b, c]) await kort(p, antall - 1);
  await a.bilde("siste-kort");
  await plass(a, "siste kort");
  for (const p of [a, b, c]) await p.klikk('[data-h="ns-gi"]');
  for (const p of [a, b, c]) await fasit(p, antall - 1);
  await a.bilde("ingen-hadde-den");
  await klare([a, b, c]);
  for (const p of [a, b, c]) await p.ventSkjerm("ns-slutt");
  await likt([a, b, c], "siste kort");
  t.sjekk((await a.antall(".ns-logg li")) === antall, "Kåringen viser ikke alle kortene");
  await a.bilde("kaaring");
  const brukt = (await a.spill()).logg.map((x) => x.k.s);
  await b.vent(`document.querySelector('[data-h="nett-ny"]')`, 8000);
  // The line goes just as «Ny kamp» is tapped, and the message with it: the phone sends it again. In
  // Bableren the line dies without a word (no close event), in the others it breaks (1006).
  await b.js(`(() => { const send = WebSocket.prototype.send; WebSocket.prototype.send = function (x) { if (!String(x).includes('"ny"')) return send.call(this, x); WebSocket.prototype.send = send; window.__mistet = true; if (${o.id !== "bableren"}) this.onclose(new CloseEvent("close", { code: 1006 })); }; })()`);
  await b.klikk('[data-h="nett-ny"]');
  t.sjekk(await b.js("window.__mistet === true"), "«Ny kamp» ble aldri sendt");
  for (const p of [a, b, c]) await p.ventSkjerm("ns-klar");
  for (const p of [a, b, c]) await kort(p, 0);
  t.sjekk(!brukt.includes(await riktig(a)), "Ny kamp begynte med et kort fra den forrige");
  await t.forlat(a);
  // (_tid is when it was last saved: coming home saves it again.)
  const uten = (x) => JSON.stringify({ ...JSON.parse(x), _tid: 0 });
  t.sjekk(uten(await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`)) === uten(lagret), "Spillet på mobilen ble endret av nettkampen");
}
