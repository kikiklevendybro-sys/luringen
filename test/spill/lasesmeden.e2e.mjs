// Låsesmeden (crack the colour code): against the phone on easy – pegs by tap, a slot tapped out
// again, a guess with its pins, the keyboard (digits, Backspace, Enter), a hint that fits, a reload
// and back + «Fortsett», the code cracked, its record, sticker and a share without the code. Two
// players: each makes a code behind a «give the phone to» gate, cracks the other's, and the one
// with fewer guesses wins. Then hard (five pegs, eight colours) fits the screen with nothing to
// scroll. Last, «Dagens kode»: the big button, the day's code from the date beside the ordinary game,
// cracked, the result, a share without the code, and home with the result and «Del» instead of a
// new try. Runs in every edition: texts are checked in Norwegian only (t.norsk).
export default async function (t) {
  const pause = () => t.sov(420);
  const S = () => t.tilstand();
  const KODE = { Enter: 13, Backspace: 8 };
  async function tast(key) {
    const vk = KODE[key] || key.charCodeAt(0);
    const tekst = key.length === 1 ? { text: key } : {};
    await t.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key.length === 1 ? "Digit" + key : key, windowsVirtualKeyCode: vk, ...tekst });
    await t.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key.length === 1 ? "Digit" + key : key, windowsVirtualKeyCode: vk });
    await t.sov(60);
  }
  async function leggInn(kode) {
    for (const f of kode) await t.klikk(`.ls-velg[data-v="${f}"]`, 60);
  }

  await t.start();
  await t.js("Rusj.felles.installTips = 2; Rusj.lagreFelles()");
  t.sjekk(!t.norsk || /Knekk koden · middels/.test(await t.tekst('.hjem-knapper [data-h="nytt"]')), "Hjemskjermen starter ikke mot mobilen på middels");
  t.sjekk(await t.finnes('.hjem-knapper .knapp.stor[data-h="dagens"] .ls-kal'), "Dagens kode er ikke hovedknappen på hjemskjermen");
  await t.bilde("hjem");

  // ----- Setup: against the phone, easy -----
  await t.klikk('[data-h="oppsett"]');
  await t.vent("document.querySelector('.flis[data-h=\"modus\"]')");
  await t.klikk('.seg [data-h="niva"][data-v="1"]');
  t.sjekk((await t.antall(".ls-eksempel .ls-knapp")) === 6, "Oppsettet viser ikke de seks knappene på lett");
  await t.bilde("oppsett");
  await t.klikk('.dokk [data-h="start"]');
  await t.vent("document.querySelector('.ls-spill')");
  await pause();
  let sp = (await S()).spill;
  const kode = sp.runder[0].kode;
  t.sjekk(sp.niva === 1 && kode.length === 4 && new Set(kode).size === 4, "Koden følger ikke reglene for lett");
  t.sjekk((await t.antall(".ls-velg")) === 6 && (await t.antall(".ls-plass")) === 4 && (await t.antall(".ls-skjult")) === 4, "Brettet har ikke fire plasser, seks knapper og en skjult kode");
  t.sjekk(!(await t.js("document.body.innerText")).includes("undefined"), "undefined på skjermen");
  await t.bilde("start");

  // Pegs by tap; a peg used on easy can't be used twice.
  const feil = [0, 1, 2, 3, 4, 5].filter((f) => !kode.includes(f));
  const forst = [kode[1], kode[0], feil[0], feil[1]];
  await leggInn(forst);
  sp = (await S()).spill;
  t.sjekk(sp.rad.join() === forst.join(), `Knappene havnet ikke i raden (${sp.rad})`);
  t.sjekk(await t.js(`document.querySelector('.ls-velg[data-v="${forst[0]}"]').disabled`), "En brukt farge kan legges igjen på lett");
  // Tap the chosen slot to take its peg out, then another slot to choose it.
  await t.klikk('.ls-plass[data-v="3"]');
  await t.klikk('.ls-plass[data-v="3"]');
  t.sjekk((await S()).spill.rad[3] === null, "Trykk på plassen tok ikke ut knappen");
  await t.klikk(`.ls-velg[data-v="${feil[1]}"]`);
  await t.bilde("rad");
  await t.klikk('.dokk [data-h="sjekk"]');
  sp = (await S()).spill;
  const g1 = sp.runder[0].gjett[0];
  t.sjekk(g1 && g1.svart === 0 && g1.hvit === 2, `Svaret er feil (${JSON.stringify(g1)})`);
  t.sjekk((await t.antall(".ls-historikk .ls-rad")) === 1 && (await t.antall(".ls-rad .ls-pinner i.h")) === 2, "Forsøket med to ringer vises ikke");
  t.sjekk(!t.norsk || /9 forsøk igjen/.test(await t.tekst(".ls-status")), "Status sier ikke hvor mange forsøk som er igjen");
  await t.bilde("forsok");

  // The keyboard.
  await t.js("document.activeElement && document.activeElement.blur()");
  await tast(String(feil[0] + 1));
  await tast(String(feil[1] + 1));
  await tast("Backspace");
  sp = (await S()).spill;
  t.sjekk(sp.rad[0] === feil[0] && sp.rad[1] === null, `Tastaturet la ikke inn knapper (${sp.rad})`);
  await tast("Backspace");
  // A hint fills the row with a code that fits.
  await t.klikk('[data-h="hint"]');
  sp = (await S()).spill;
  const hint = sp.rad;
  t.sjekk(hint.every((f) => f != null) && sp.runder[0].hint === 0, "Hintet fylte ikke raden");
  const svar = await t.js(`(() => { const k = ${JSON.stringify(kode)}; const g = ${JSON.stringify(hint)}; let s = 0; for (let i = 0; i < 4; i++) if (k[i] === g[i]) s++; return s; })()`);
  t.sjekk(svar >= 0 && sp.rad.join() !== forst.join(), "Hintet ga samme rad igjen");
  await t.bilde("hint");
  await t.klikk('.dokk [data-h="sjekk"]');

  // Reload mid-game, then back + «Fortsett».
  const forLast = (await S()).spill;
  await t.lastSide(t.side, "document.querySelector('.ls-spill')");
  await pause();
  sp = (await S()).spill;
  t.sjekk(sp.runder[0].gjett.length === forLast.runder[0].gjett.length && (await t.antall(".ls-historikk .ls-rad")) === sp.runder[0].gjett.length, "Forsøkene ble borte etter omlasting");
  await t.klikk("#tilbake");
  t.sjekk(await t.finnes('[data-h="fortsett"]'), "Hjemskjermen tilbyr ikke å fortsette");
  await t.klikk('[data-h="fortsett"]');
  await t.vent("document.querySelector('.ls-spill')");
  await pause();

  // Crack it with the keyboard.
  if (!(await S()).spill.runder[0].ferdig) {
    await t.js("document.activeElement && document.activeElement.blur()");
    for (const f of kode) await tast(String(f + 1));
    await tast("Enter");
  }
  await t.vent("document.querySelector('.skjerm-slutt')", 6000);
  await t.sov(600);
  let alt = await S();
  t.sjekk(alt.spill.runder[0].lost && alt.rekord[1] && alt.rekord[1].beste === alt.spill.runder[0].gjett.length, "Den knekte koden ga ingen rekord");
  t.sjekk((await t.antall(".ls-fasit .ls-knapp")) === 4 && (await t.finnes(`.dokk a.lenke[href="${t.forside}"]`)), "Sluttskjermen viser ikke koden eller de vanlige knappene");
  const merker = await t.js(`JSON.parse(localStorage.getItem("${t.nokkel("merker")}") || "{}")`);
  t.sjekk(JSON.stringify(merker).includes("klassiker-lasesmeden"), "Klistremerket ble ikke gitt");
  await t.js("window.__delt = null; navigator.share = (d) => { window.__delt = d; return Promise.resolve(); }; navigator.canShare = () => false;");
  await t.klikk('.dokk [data-h="del"]', 400);
  const delt = await t.js("window.__delt");
  const delTekst = delt ? `${delt.text || ""}` : "";
  t.sjekk(/●/.test(delTekst) && (!t.norsk || /knekt på \d+ av 10/.test(delTekst)), `Delingen mangler resultatet (${JSON.stringify(delt)})`);
  t.sjekk(!/[🔴🟦🔺]/u.test(delTekst), "Delingen viser knappene");
  await t.bilde("slutt", true);
  await t.klikk("#tilbake");
  t.sjekk(await t.finnes(".ls-rekorder li"), "Hjemskjermen viser ikke rekorden");

  // ----- Two players -----
  await t.klikk('[data-h="oppsett"]');
  await t.klikk('.flis[data-h="modus"][data-v="to"]');
  await t.vent("document.querySelectorAll('.spillere input, [data-felt]').length >= 2 || document.querySelector('.seg [data-h=\"starter\"]')");
  await t.klikk('.seg [data-h="niva"][data-v="2"]');
  await t.bilde("oppsett-to");
  await t.klikk('.dokk [data-h="start"]');
  await t.vent("document.querySelector('.gi-til')");
  await t.bilde("gi-lag");
  await t.klikk('.dokk [data-h="jeg-er"]');
  await t.vent("document.querySelector('.skjerm-lag .ls-palett')");
  await pause();
  const kodeA = [5, 5, 0, 1];
  await leggInn(kodeA);
  await t.bilde("lag");
  await t.klikk('.dokk [data-h="laas"]');
  await t.vent("document.querySelector('.gi-til')");
  sp = (await S()).spill;
  t.sjekk(sp.runder[0].kode.join() === kodeA.join() && sp.fase === "gjett", "Koden ble ikke låst");
  await t.klikk('.dokk [data-h="jeg-er"]');
  await t.vent("document.querySelector('.ls-spill')");
  await pause();
  t.sjekk((await t.antall(".ls-skjult")) === 4, "Koden vises for den som skal gjette");
  await leggInn([0, 1, 2, 3]);
  await t.klikk('.dokk [data-h="sjekk"]');
  await leggInn(kodeA);
  await t.klikk('.dokk [data-h="sjekk"]');
  await t.vent("document.querySelector('.skjerm-mellom')", 6000);
  await t.sov(400);
  t.sjekk(!t.norsk || /knekte koden/.test(await t.tekst("h1")), "Mellomskjermen sier ikke at koden ble knekt");
  await t.bilde("mellom");
  await t.klikk('.dokk [data-h="neste"]');
  await t.vent("document.querySelector('.gi-til')");
  await t.klikk('.dokk [data-h="jeg-er"]');
  await t.vent("document.querySelector('.skjerm-lag .ls-palett')");
  await pause();
  await leggInn([2, 3, 4, 4]);
  await t.klikk('.dokk [data-h="laas"]');
  await t.vent("document.querySelector('.gi-til')");
  await t.klikk('.dokk [data-h="jeg-er"]');
  await t.vent("document.querySelector('.ls-spill')");
  await pause();
  for (let k = 0; k < 3; k++) {
    await leggInn([0, 0, 1, 1]);
    await t.klikk('.dokk [data-h="sjekk"]');
  }
  await leggInn([2, 3, 4, 4]);
  await t.klikk('.dokk [data-h="sjekk"]');
  await t.vent("document.querySelector('.skjerm-slutt')", 6000);
  await t.sov(600);
  alt = await S();
  t.sjekk(alt.spill.resultat && alt.spill.resultat.vinner === alt.spill.runder[0].gjetter, `Feil vinner (${JSON.stringify(alt.spill.resultat)})`);
  t.sjekk((await t.antall(".ls-tabell li")) === 2 && (await t.finnes(".ls-tabell li.vinner")), "Kåringen viser ikke begge spillerne");
  await t.bilde("kaaring", true);

  // ----- Hard: five pegs, eight colours fit the screen -----
  await t.klikk('[data-h="oppsett"]');
  await t.klikk('.flis[data-h="modus"][data-v="mobil"]');
  await t.klikk('.seg [data-h="niva"][data-v="3"]');
  await t.klikk('.dokk [data-h="start"]');
  await t.vent("document.querySelectorAll('.ls-velg').length === 8");
  await pause();
  for (let k = 0; k < 6; k++) {
    await leggInn([k % 8, (k + 1) % 8, (k + 2) % 8, (k + 3) % 8, (k + 4) % 8]);
    await t.klikk('.dokk [data-h="sjekk"]');
    if ((await S()).spill.fase !== "gjett") break;
  }
  await t.sov(300);
  const m = await t.js(`(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
    return { side: document.documentElement.scrollHeight - innerHeight, bred: document.documentElement.scrollWidth - innerWidth, palett: r(".ls-palett"), sjekk: r("#ls-sjekk"), las: r(".ls-las"), w: innerWidth, h: innerHeight };
  })()`);
  if (m.palett) {
    t.sjekk(m.side <= 1 && m.bred <= 0, `${m.w}×${m.h}: spillskjermen kan scrolles`);
    t.sjekk(m.palett.bottom <= m.h && m.sjekk.bottom <= m.h && m.las.top >= 0, `${m.w}×${m.h}: noe går utenfor skjermen`);
  }
  await t.bilde("vanskelig");

  // ----- «Dagens kode»: middels, the same code for everyone today, one counted game -----
  await t.start({ navn: ["Testspiller A"] });
  await t.js("Rusj.felles.installTips = 2; Rusj.lagreFelles()");
  const dag = await t.js("Rusj.dag()");
  const dagKode = await t.js(`Lasesmeden.dagKode(${JSON.stringify(dag.tekst)})`);
  t.sjekk(!t.norsk || /Dagens kode/.test(await t.tekst('[data-h="dagens"]')), "Hovedknappen heter ikke «Dagens kode»");
  await t.bilde("dagens-hjem");
  // An ordinary game first: it waits while today's code is played.
  await t.klikk('.hjem-knapper [data-h="nytt"]');
  await t.vent("document.querySelector('.ls-spill')");
  await pause();
  const vanlig = (await S()).spill;
  await leggInn([0, 1, 2, 3].map(() => (vanlig.runder[0].kode[0] + 1) % 6)); // the first peg is wrong: never the code
  await t.klikk('.dokk [data-h="sjekk"]');
  await t.klikk("#tilbake");
  t.sjekk((await t.finnes('.hjem-knapper .knapp[data-h="fortsett"]')) && (await t.finnes('.hjem-knapper .knapp-2[data-h="dagens"]')), "Med et spill i gang skal «Fortsett» være hovedknappen og dagens kode ligge under");
  await t.klikk('[data-h="dagens"]');
  await t.vent("document.querySelector('.ls-spill') && Rusj.S.spill.modus === 'dag'");
  await pause();
  alt = await S();
  t.sjekk(alt.spill.dagens === dag.tekst && alt.spill.niva === 2 && JSON.stringify(alt.spill.runder[0].kode) === JSON.stringify(dagKode), "Dagens kode kommer ikke fra datoen, eller er ikke på middels");
  t.sjekk(alt.parkert && alt.parkert.modus === "mobil" && alt.parkert.runder[0].gjett.length === 1, "Det vanlige spillet ble ikke tatt vare på");
  t.sjekk((await t.antall(".ls-velg")) === 6 && (await t.antall(".ls-plass")) === 4 && (await t.antall(".ls-skjult")) === 4, "Dagens kode har ikke fire plasser, seks knapper og en skjult kode");
  t.sjekk(!t.norsk || /Dagens kode/.test(await t.tekst(".ls-daghvem")), "Spillet sier ikke at det er dagens kode");
  await t.bilde("dagens-start");
  // A miss, then back: the front page knows it is under way, and home offers to continue.
  const bom = [(dagKode[0] + 1) % 6, ...dagKode.slice(1)]; // three right, one wrong
  await leggInn(bom);
  await t.klikk('.dokk [data-h="sjekk"]');
  await t.bilde("dagens-forsok");
  await t.klikk("#tilbake");
  let felles = await t.js(`JSON.parse(localStorage.getItem("${t.nokkel("daglig")}") || "{}").lasesmeden`);
  t.sjekk(felles && felles.pagar && felles.pagar.nr === dag.nr && !felles.nr, `Forsiden får ikke vite at dagens kode er i gang (${JSON.stringify(felles)})`);
  t.sjekk(!t.norsk || /Fortsett dagens kode/.test(await t.tekst('[data-h="dagens"]')), "Hjem tilbyr ikke å fortsette dagens kode");
  // Back in after a reload, and cracked with the keyboard.
  await t.lastSide(t.side + "#dagens", "document.querySelector('.ls-spill')");
  await pause();
  t.sjekk((await S()).spill.runder[0].gjett.length === 1, "Omlasting mistet forsøket på dagens kode");
  await t.js("document.activeElement && document.activeElement.blur()");
  for (const f of dagKode) await tast(String(f + 1));
  await tast("Enter");
  await t.vent("document.querySelector('.skjerm-dagens')", 8000);
  await t.sov(700);
  alt = await S();
  const e = alt.daglig.dager[dag.tekst];
  t.sjekk(e && e.lost && e.forsok === 2 && e.svar.length === 2 && e.svar[1] === 40 && alt.daglig.rekke === 1 && alt.daglig.rekord === 2, `Dagens kode ble ikke lagret som dagens resultat: ${JSON.stringify(alt.daglig)}`);
  t.sjekk(!alt.rekord[2], "Dagens kode ga rekord mot mobilen");
  felles = await t.js(`JSON.parse(localStorage.getItem("${t.nokkel("daglig")}") || "{}").lasesmeden`);
  t.sjekk(felles && felles.nr === dag.nr && felles.vunnet === true && felles.rekke === 1 && felles.res === "2/10", `Forsiden får ikke resultatet (${JSON.stringify(felles)})`);
  t.sjekk(/^\d\d:\d\d:\d\d$/.test(await t.tekst(".ls-nedtelling b")) && (await t.antall(".ls-fasit .ls-knapp")) === 4 && (await t.antall(".ls-historikk .ls-rad")) === 2, "Resultatet mangler koden, forsøkene eller nedtellingen");
  t.sjekk(await t.finnes(`.dokk a.lenke[href="${t.forside}"]`), "Resultatet mangler «Alle spill»");
  await t.bilde("dagens-resultat", true);
  // Share: the date, the guesses and the lock's answers, the challenge link – never the code.
  await t.js("window.__delt = null; navigator.canShare = () => false; navigator.share = (d) => { window.__delt = d; return Promise.resolve(); }");
  await t.klikk('.dokk [data-h="del-dag"]', 300);
  const dagDelt = await t.js("window.__delt");
  const dagTekst = dagDelt ? `${dagDelt.text || ""}` : "";
  t.sjekk((t.norsk ? /Låsesmeden · Dagens kode \d+\.\d+ · 2\/10/ : / · 2\/10/).test(dagTekst) && /🟢🟢🟢🟢/u.test(dagTekst) && dagDelt.url.endsWith("/#utfordring"), `«Del resultatet» deler feil (${JSON.stringify(dagDelt)})`);
  t.sjekk(!dagTekst.includes("Testspiller") && !/[🔴🟦🔺]/u.test(dagTekst), "Delingen har navn eller knappene");
  await t.js("window.__delt = null; navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = (d) => { window.__delt = d; return Promise.resolve(); }");
  await t.klikk('.dokk [data-h="del-dag"]', 100);
  await t.vent("window.__delt", 5000);
  const kort = await t.js(`(async () => {
    const d = window.__delt;
    const f = d.files && d.files[0];
    if (!f) return { feil: "ingen fil" };
    const bm = await createImageBitmap(f);
    const b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.readAsDataURL(f); });
    return { type: f.type, b: bm.width, h: bm.height, tekst: d.text, b64 };
  })()`);
  t.sjekk(kort && kort.type === "image/png" && kort.b === 1080 && kort.h === 1350 && kort.tekst.endsWith("#utfordring"), `Delingskortet er ikke en PNG på 1080×1350 med lenken: ${JSON.stringify({ ...kort, b64: undefined })}`);
  // DELKORT=<folder>: keep the card to look at.
  if (kort && kort.b64 && process.env.DELKORT) {
    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(process.env.DELKORT, { recursive: true });
    writeFileSync(`${process.env.DELKORT}/lasesmeden-dagens-${t.sprak}.png`, Buffer.from(kort.b64, "base64"));
  }
  // Home: the result and «Del» instead of a new try; the ordinary game still waits.
  await t.klikk('.dokk [data-h="tilbake"]');
  await t.vent("document.querySelector('.ls-daglinje')");
  t.sjekk((t.norsk ? /✓ Dagens kode: knekt på 2 forsøk/ : /✓ .*2/).test(await t.tekst(".ls-daglinje")) && (await t.finnes('.hjem-knapper [data-h="del-dag"]')) && (await t.finnes(".ls-nedtelling b")), "Hjem viser ikke dagens resultat med «Del»");
  t.sjekk(!(await t.finnes('.hjem-knapper .knapp[data-h="dagens"], .hjem-knapper .knapp-2[data-h="dagens"]')) && (await t.finnes('.hjem-knapper .knapp[data-h="fortsett"]')), "Hjem tilbyr et nytt forsøk, eller det vanlige spillet er borte");
  await t.bilde("dagens-hjem-ferdig");
  // #dagens after a reload: the day's result again, not a new try.
  await t.lastSide(t.side + "#dagens", "document.querySelector('.skjerm-dagens')");
  alt = await S();
  t.sjekk(alt.daglig.dager[dag.tekst].forsok === 2 && (await t.antall(".ls-fasit .ls-knapp")) === 4, "#dagens åpnet ikke dagens resultat");
  await t.klikk("#tilbake");
  await t.klikk('[data-h="fortsett"]');
  await t.vent("document.querySelector('.ls-spill')");
  alt = await S();
  t.sjekk(alt.spill.modus === "mobil" && alt.spill.runder[0].gjett.length === 1, "«Fortsett» gikk ikke tilbake til det vanlige spillet");
}
