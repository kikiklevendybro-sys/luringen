// Slangen (snake): the setup (speed, walls), the first arrow starts the snake, it eats (food put in
// its way), it turns with a real swipe, the arrow cross (on touch-down) and the keyboard; a hidden
// tab pauses it; a reload mid-game waits in pause and «Fortsett» counts down; back + continue; with
// walls it crashes into the edge: the board stays with a small card, and one swipe starts the next
// run at once («Se resultatet» opens the result; a new record goes there by itself); without walls
// it comes out on the other side; the board and the cross fit at 320×568 and 375×560.
// «Del rekorden» on a new record (the text and the link; no #utfordring). «Dagens bane»: the big
// button, the stones and the first fruit from the date, a run into a stone ends on the day's result
// (log, front page, streak, countdown), the share (text and the 1080×1350 card: date, score and
// length, the challenge link), practice runs that count for nothing, #dagens, the ordinary game and
// its records untouched, and a save from before the daily still loads.
// Runs in every edition (node test/rusj-e2e.mjs --sprak en slangen): the texts are checked in
// Norwegian only (t.norsk); elsewhere the numbers, the state and the links (t.forside).
export default async function (t) {
  const live = () => t.js("JSON.parse(JSON.stringify(Rusj.S.spill))");
  const sett = (kode) => t.js(`(() => { const sp = Rusj.S.spill; ${kode}; })()`);
  async function sveip(dx, dy) {
    const p = await t.js(`(() => { const b = document.querySelector(".sl-lerret").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
    await t.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
    for (let i = 1; i <= 5; i++) {
      await t.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: p.x + (dx * i) / 5, y: p.y + (dy * i) / 5 }] });
      await t.sov(16);
    }
    await t.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  async function tast(key) {
    await t.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key });
    await t.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key });
  }

  await t.start();
  // The install tip (shown at most twice per phone after a good result) would cover the screenshots.
  await t.js("Rusj.felles.installTips = 2; Rusj.lagreFelles()");
  // The main button starts at once («Rolig» with walls the first time); «Bytt nivå» opens the setup.
  t.sjekk(!t.norsk || /Start spill · rolig/.test(await t.tekst('[data-h="nytt"]')), "Hovedknappen starter ikke på «Rolig» første gang");
  await t.klikk('[data-h="bytt"]');
  t.sjekk(!t.norsk || (await t.tekst("#skjerm h1")) === "Gjør klart", "Oppsettet heter ikke «Gjør klart»");
  t.sjekk(await t.finnes('[data-h="fart"][data-v="rolig"][aria-pressed="true"]'), "«Rolig» er ikke valgt første gang");
  t.sjekk(await t.finnes('[data-h="vegger"][aria-pressed="true"]'), "Vegger skal være på som standard");
  t.sjekk(await t.js("new Set(Array.from(document.querySelectorAll('[data-h=\"fart\"]')).map((el) => Math.round(el.getBoundingClientRect().top))).size === 1"), "De tre hastighetene står ikke på én rad");
  await t.bilde("oppsett");
  await t.klikk('[data-h="start"]');
  await t.vent("document.querySelector('.sl-lerret')");
  await t.sov(400);
  t.sjekk((await live()).status === "klar" && (await t.finnes(".sl-status:not([hidden])")), "Slangen venter ikke på første trykk");
  // The «Klar?» card sits low on the board; the first fruit is always above it.
  t.sjekk(
    await t.js(`(() => {
      const sp = Rusj.S.spill;
      const l = document.querySelector(".sl-lerret").getBoundingClientRect();
      const kort = document.querySelector(".sl-statuskort").getBoundingClientRect();
      return sp.mat.y < 7 && l.top + ((sp.mat.y + 1) / 17) * l.height <= kort.top;
    })()`),
    "«Klar?»-kortet skjuler den første frukten",
  );
  await t.bilde("klar");

  // The first arrow (touch-down on the cross) starts it; food right ahead is eaten.
  await sett("sp.mat = { x: 9, y: sp.kropp[0][1], t: 0 }");
  await t.trykk(".sl-pil.hoyre", 40);
  await t.vent("Rusj.S.spill.poeng === 1", 3000);
  // The next fruit is placed at random: park it in a far corner, so the turns below never eat it.
  await sett("sp.mat = { x: 0, y: 16, t: 1 }");
  let s = await live();
  t.sjekk(s.status === "spiller" && s.kropp.length === 4, "Slangen vokste ikke da den spiste");
  t.sjekk((await t.tekst("#sl-poeng")) === "1", "Poenget vises ikke");
  await t.sov(250);
  await t.bilde("spiser");

  // A real swipe up, then the left arrow key: both turns are taken.
  await sveip(0, -120);
  await t.vent("Rusj.S.spill.retning === 'opp'", 2000);
  await tast("ArrowLeft");
  await t.vent("Rusj.S.spill.retning === 'venstre'", 2000);
  // Two quick turns are both remembered (down, then right).
  await t.trykk(".sl-pil.ned", 30);
  await t.trykk(".sl-pil.hoyre", 30);
  await t.vent("Rusj.S.spill.retning === 'hoyre'", 2500);
  t.sjekk((await live()).status === "spiller", "Slangen krasjet under svingene");

  // A hidden tab (app switch, locked phone) pauses at once.
  await t.js(`Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange"))`);
  s = await live();
  t.sjekk(s.status === "pause" && (await t.finnes(".sl-status:not([hidden]) [data-h='fortsett-spill']")), "Slangen tok ikke pause da fanen ble skjult");
  await t.js(`delete document.hidden`);
  const lengde = s.kropp.length;
  await t.sov(500);
  t.sjekk((await live()).kropp.join() === s.kropp.join(), "Slangen beveget seg under pausen");
  await t.bilde("pause");

  // Reload mid-game: it waits in pause; «Fortsett» counts down and it moves again.
  await t.lastSide(t.side, "document.querySelector('.sl-lerret')");
  s = await live();
  t.sjekk(s.status === "pause" && s.poeng === 1 && s.kropp.length === lengde, "Spillet ble ikke som før etter omlasting");
  await t.klikk('[data-h="fortsett-spill"]');
  t.sjekk(await t.js("!document.querySelector('#nedtelling').hidden"), "Ingen nedtelling før slangen går igjen");
  await t.vent("Rusj.S.spill.status === 'spiller'", 4000);

  // The rules over a moving snake: it pauses first, and waits after the sheet is closed.
  await t.klikk("#reglerknapp", 300);
  t.sjekk((await live()).status === "pause", "Slangen tok ikke pause da reglene ble åpnet");
  await t.klikk('#ark [data-h="lukk-ark"]', 300);
  t.sjekk((await live()).status === "pause", "Slangen startet av seg selv etter reglene");

  // A tab hidden during «3, 2, 1» stays in pause.
  await t.klikk('[data-h="fortsett-spill"]', 200);
  await t.js(`Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange"))`);
  await t.sov(1700);
  t.sjekk((await live()).status === "pause", "Slangen startet selv om fanen ble skjult under nedtellingen");
  await t.js(`delete document.hidden`);
  await t.klikk('[data-h="fortsett-spill"]');
  await t.vent("Rusj.S.spill.status === 'spiller'", 4000);

  // Back + continue
  await t.klikk("#tilbake");
  t.sjekk((await live()).status === "pause", "Slangen gikk videre etter «tilbake»");
  t.sjekk(await t.finnes('[data-h="fortsett"]'), "Mangler «Fortsett» etter å ha gått tilbake");
  await t.bilde("hjem-fortsett");
  await t.klikk('[data-h="fortsett"]');
  await t.vent("document.querySelector('.sl-lerret')");
  await t.klikk('[data-h="fortsett-spill"]');
  await t.vent("Rusj.S.spill.status === 'spiller'", 4000);

  // Straight into the top wall: crash. The board stays, and a small card comes up low on it.
  await sett("sp.kropp = [[7, 0], [7, 1], [7, 2], [7, 3]]; sp.retning = 'opp'; sp.ko = []; sp.mat = { x: 1, y: 14, t: 1 }");
  await t.vent("Rusj.S.spill.status === 'over'", 3000);
  t.sjekk((await t.tilstand()).spill.ferdig === true, "Krasjet ble ikke lagret som ferdig med en gang");
  await t.vent("document.querySelector('.sl-status.over:not([hidden]) .sl-statuskort.over')", 3000);
  await t.sov(450);
  t.sjekk(!(await t.finnes(".skjerm-slutt")) && (t.norsk ? /1 poeng/ : /\b1\b/).test(await t.tekst(".sl-statuskort.over")), "Etter krasjet står ikke brettet igjen med poengene");
  t.sjekk(
    await t.js(`(() => {
      const kort = document.querySelector(".sl-statuskort.over").getBoundingClientRect();
      const l = document.querySelector(".sl-lerret").getBoundingClientRect();
      return kort.top > l.top + l.height * 0.45 && kort.bottom <= l.bottom + 1;
    })()`),
    "Kortet etter krasjet dekker stedet der slangen krasjet",
  );
  t.sjekk((t.norsk ? /Krasj! 1 poeng\. Sveip/ : /\b1\b/).test(await t.js("document.querySelector('#si').textContent")), "Krasjet ble ikke lest opp for skjermleser");
  await t.bilde("krasj");
  // One swipe: a new snake with the same setup, already on its way that way.
  await sveip(0, 120);
  await t.vent("Rusj.S.spill.status === 'spiller' && Rusj.S.spill.poeng === 0", 2000);
  s = await live();
  t.sjekk(s.retning === "ned" && !s.ferdig && s.fart === "rolig" && s.vegger && s.kropp.length === 3, "Ett sveip etter krasjet startet ikke en ny runde");
  t.sjekk((await t.finnes(".sl-status[hidden]")) && (await t.tekst("#sl-poeng")) === "0" && (await t.tekst("#sl-beste")) === "1", "Brettet ble ikke nullstilt for den nye runden");
  t.sjekk((await t.tilstand()).rekorder["rolig-vegg"] === 1, "Rekorden fra runden før ble ikke lagret");
  // Crash again without a point: the card, and «Se resultatet» opens the result screen.
  await sett("sp.kropp = [[7, 0], [7, 1], [7, 2]]; sp.retning = 'opp'; sp.ko = []; sp.mat = { x: 1, y: 14, t: 1 }");
  await t.vent("document.querySelector('.sl-status.over:not([hidden]) [data-h=\"resultat\"]')", 4000);
  t.sjekk((t.norsk ? /Rekord 1/ : /\b1\b/).test(await t.tekst(".sl-statuskort.over")), "Kortet etter krasjet viser ikke rekorden");
  await t.klikk('[data-h="resultat"]');
  await t.vent("document.querySelector('.skjerm-slutt')", 5000);
  await t.sov(900);
  await t.bilde("slutt", true);
  s = await t.tilstand();
  t.sjekk(s.spill.ferdig && s.rekorder["rolig-vegg"] === 1, "Rekorden ble ikke lagret");
  t.sjekk(await t.finnes(".sl-mini path[stroke='#ff5a4e']"), "Resultatet viser ikke brettet med kryss der slangen krasjet");
  t.sjekk(!/kåringen/i.test(await t.tekst("#topp-tittel")), "Topplinja sier «Kåringen» på et soloresultat");
  t.sjekk(await t.finnes(`.dokk a.lenke[href="${t.forside}"]`), "Sluttskjermen mangler «Alle spill»");

  // «Spill igjen» at once, the same setup.
  await t.klikk('[data-h="igjen"]');
  await t.vent("document.querySelector('.sl-lerret')");
  s = await live();
  t.sjekk(s.status === "klar" && s.fart === "rolig" && s.vegger && s.poeng === 0, "«Spill igjen» ga ikke en ny slange med samme oppsett");
  // A new record goes to the result screen by itself.
  await t.trykk(".sl-pil.hoyre", 40);
  await t.vent("Rusj.S.spill.status === 'spiller'", 2000);
  await sett("sp.poeng = 5; sp.kropp = [[7, 0], [7, 1], [7, 2], [7, 3]]; sp.retning = 'opp'; sp.ko = []; sp.mat = { x: 1, y: 14, t: 1 }");
  await t.vent("document.querySelector('.skjerm-slutt')", 6000);
  await t.sov(500);
  t.sjekk((!t.norsk || /Ny rekord/.test(await t.tekst("#skjerm h1"))) && (await t.tilstand()).rekorder["rolig-vegg"] === 5, "En ny rekord gikk ikke til resultatskjermen");
  // «Del rekorden»: the score and the setup, the game's address – no challenge link, no name.
  t.sjekk(!t.norsk || (await t.tekst('.sl-del [data-h="del"]')) === "Del rekorden", "Ny rekord uten «Del rekorden»");
  await t.js("window.__delt = null; navigator.canShare = () => false; navigator.share = (d) => { window.__delt = d; return Promise.resolve(); }");
  await t.klikk('.sl-del [data-h="del"]', 300);
  let delt = await t.js("window.__delt");
  t.sjekk(delt && (t.norsk ? /Slangen · Ny rekord: 5 poeng \(rolig · med vegger\)/ : /\b5\b/).test(delt.text) && /^https:\/\/rusj\.no\/[^#]*\/$/.test(delt.url), `«Del rekorden» deler feil: ${JSON.stringify(delt)}`);
  await t.klikk('[data-h="igjen"]');
  await t.vent("document.querySelector('.sl-lerret')");

  // Without walls: out at the left edge, in at the right.
  await t.klikk("#tilbake");
  await t.klikk('[data-h="bytt"]');
  await t.klikk('[data-h="vegger"]');
  t.sjekk(await t.finnes('[data-h="vegger"][aria-pressed="false"]'), "Vegger lot seg ikke slå av");
  await t.klikk('[data-h="fart"][data-v="normal"]');
  await t.klikk('[data-h="start"]');
  await t.vent("document.querySelector('.sl-ramme.fri')");
  await sett("sp.kropp = [[1, 5], [2, 5], [3, 5], [4, 5]]; sp.retning = 'venstre'; sp.mat = { x: 7, y: 12, t: 2 }");
  await t.trykk(".sl-pil.venstre", 30);
  await t.vent("Rusj.S.spill.kropp[0][0] === 13", 3000);
  s = await live();
  t.sjekk(s.status === "spiller" && s.kropp[0][1] === 5, "Slangen kom ikke ut på andre siden uten vegger");
  await t.bilde("uten-vegger");
  await t.klikk('[data-h="pause"]');

  // The smallest phones: board and arrow cross fit, the page never scrolls.
  const [bredde0, hoyde0] = await t.js("[window.innerWidth, window.innerHeight]");
  for (const [w, h] of [
    [320, 568],
    [375, 560],
  ].filter(([w]) => w <= bredde0)) {
    await t.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    await t.sov(700);
    const m = await t.js(`(() => {
      const l = document.querySelector(".sl-lerret").getBoundingClientRect();
      const k = document.querySelector(".sl-kryss").getBoundingClientRect();
      return { side: document.documentElement.scrollHeight - innerHeight, bred: document.documentElement.scrollWidth - innerWidth, lerret: l.width, lerretBunn: l.bottom, kryssTopp: k.top, kryssBunn: k.bottom, h: innerHeight };
    })()`);
    t.sjekk(m.side <= 1 && m.bred <= 0, `${w}×${h}: siden kan scrolles`);
    t.sjekk(m.lerret >= 200 && m.lerretBunn <= m.kryssTopp && m.kryssBunn <= m.h, `${w}×${h}: brettet eller pilene får ikke plass`);
    await t.bilde(`${w}x${h}`);
  }
  await t.send("Emulation.setDeviceMetricsOverride", { width: bredde0, height: hoyde0, deviceScaleFactor: 2, mobile: true });
  await t.sov(300);

  // A tampered speed in the saved state ("__proto__") is not a speed: back to the default.
  await t.js(`Rusj.S.oppsett = JSON.parse('{"fart":"__proto__","vegger":true}'); Rusj.S.spill = null; Rusj.lagre()`);
  await t.lastSide(t.side, "document.querySelector('#skjerm h1')");
  t.sjekk(!t.norsk || /Start spill · rolig/.test(await t.tekst('[data-h="nytt"]')), "En ugyldig hastighet i lagret tilstand ga ikke standardvalget");

  // ---------- «Dagens bane» ----------
  await t.start();
  await t.js("Rusj.felles.installTips = 2; Rusj.lagreFelles()");
  const dag = await t.js("Rusj.dag()");
  t.sjekk(await t.finnes('.hjem-knapper .knapp[data-h="dagens"] .sl-kal'), "Dagens bane er ikke hovedknappen på hjemskjermen");
  t.sjekk(!t.norsk || /Dagens bane/.test(await t.tekst('[data-h="dagens"]')), "Hovedknappen heter ikke «Dagens bane»");
  await t.bilde("dagens-hjem");
  // An ordinary game first: it waits while today's level is played.
  await t.klikk('[data-h="nytt"]');
  await t.vent("document.querySelector('.sl-lerret')");
  await t.trykk(".sl-pil.opp", 40);
  await t.vent("Rusj.S.spill.status === 'spiller'", 2000);
  await sett("sp.poeng = 3; sp.status = 'pause'");
  await t.klikk("#tilbake");
  await t.klikk('[data-h="dagens"]');
  await t.vent("document.querySelector('.sl-lerret') && Rusj.S.spill.dagens");
  await t.sov(300);
  const fasit = await t.js(`(() => {
    const B = window.Slangen.Bane;
    const h = B.hinder(${JSON.stringify(dag.tekst)});
    const s = new Set(h.map(([x, y]) => y * 15 + x));
    const k = new Set([[6, 8], [5, 8], [4, 8]].map(([x, y]) => y * 15 + x));
    return { hinder: h, mat: B.mat(${JSON.stringify(dag.tekst)}, 0, (x, y) => !s.has(y * 15 + x) && !k.has(y * 15 + x), true) };
  })()`);
  s = await live();
  t.sjekk(s.dagens === dag.tekst && !s.ovelse && s.fart === "normal" && s.vegger && s.status === "klar", `Dagens bane startet ikke riktig: ${JSON.stringify({ dagens: s.dagens, ovelse: s.ovelse, fart: s.fart })}`);
  t.sjekk(fasit.hinder.length >= 6 && s.mat.x === fasit.mat.x && s.mat.y === fasit.mat.y && s.mat.t === fasit.mat.t, `Steinene eller den første frukten kommer ikke fra datoen (${JSON.stringify(s.mat)} / ${JSON.stringify(fasit.mat)})`);
  t.sjekk((await t.tilstand()).parkert && (await t.tilstand()).parkert.poeng === 3, "Det vanlige spillet ble ikke tatt vare på da dagens bane startet");
  // The stones are drawn: the canvas has the stone colour in the middle of the first stone.
  const stein = await t.js(`(() => {
    const l = document.querySelector(".sl-lerret");
    const [x, y] = ${JSON.stringify(fasit.hinder[0])};
    const c = l.width / 15;
    const p = l.getContext("2d").getImageData(Math.round((x + 0.5) * c), Math.round((y + 0.75) * c), 1, 1).data;
    return [p[0], p[1], p[2]];
  })()`);
  t.sjekk(Math.abs(stein[0] - 106) < 12 && Math.abs(stein[1] - 90) < 12 && Math.abs(stein[2] - 150) < 12, `Steinen er ikke tegnet på brettet (${stein})`);
  t.sjekk(!t.norsk || ((await t.tekst("#topp-tittel")).trim().toLowerCase() === "dagens bane" && /Bare første forsøk teller/.test(await t.tekst(".sl-statuskort"))), "Dagens bane sier ikke hva som teller");
  // Only the first go counts, so the whole level shows before it: «Ready?» is a strip over the
  // bottom row (no stones there, the first fruit is in the top rows), its line not cut off.
  const stripe = await t.js(`(() => {
    const l = document.querySelector(".sl-lerret").getBoundingClientRect();
    const k = document.querySelector(".sl-status.stripe .sl-statuskort");
    const p = k && k.querySelector("p");
    if (!k) return null;
    const r = k.getBoundingClientRect();
    return { over: Math.round(l.bottom - l.height / 17 - r.top), helt: p.scrollWidth <= p.clientWidth + 1, inni: r.left >= l.left - 1 && r.right <= l.right + 1 };
  })()`);
  t.sjekk(stripe && stripe.over <= 1 && stripe.helt && stripe.inni, `«Klar?» på dagens bane dekker mer enn nederste rad, eller teksten er kuttet: ${JSON.stringify(stripe)}`);
  await t.bilde("dagens-klar");
  // Go, eat once, then straight into a stone: the day's result.
  await sett("sp.mat = { x: 9, y: 8, t: 0 }");
  await t.trykk(".sl-pil.hoyre", 40);
  await t.vent("Rusj.S.spill.poeng === 1", 3000);
  s = await live();
  t.sjekk(s.matNr === 2 && s.mat && !fasit.hinder.some(([x, y]) => x === s.mat.x && y === s.mat.y), "Den neste frukten kom ikke fra dagens rekke, eller havnet på en stein");
  // Front page: today's level is under way.
  await t.klikk('[data-h="pause"]');
  await t.klikk("#tilbake");
  let felles = await t.js(`JSON.parse(localStorage.getItem("${t.nokkel("daglig")}") || "{}").slangen`);
  t.sjekk(felles && felles.pagar && felles.pagar.nr === dag.nr && !felles.nr, `Forsiden får ikke vite at dagens bane er i gang (${JSON.stringify(felles)})`);
  t.sjekk(!t.norsk || /Fortsett dagens bane/.test(await t.tekst('[data-h="dagens"]')), "Hjem tilbyr ikke å fortsette dagens bane");
  await t.klikk('[data-h="dagens"]');
  await t.vent("document.querySelector('.sl-lerret') && Rusj.S.spill.dagens");
  await t.klikk('[data-h="fortsett-spill"]');
  await t.vent("Rusj.S.spill.status === 'spiller'", 4000);
  const mot = await t.js(`(() => {
    const s = new Set(${JSON.stringify(fasit.hinder)}.map(([x, y]) => y * 15 + x));
    for (const [x, y] of ${JSON.stringify(fasit.hinder)}) if (x >= 3 && [1, 2, 3].every((i) => !s.has(y * 15 + x - i))) return [x, y];
    return null;
  })()`);
  await sett(`sp.kropp = [[${mot[0] - 1}, ${mot[1]}], [${mot[0] - 2}, ${mot[1]}], [${mot[0] - 3}, ${mot[1]}]]; sp.retning = 'hoyre'; sp.ko = []; sp.mat = { x: 0, y: 16, t: 1 }`);
  await t.vent("document.querySelector('.skjerm-dagens')", 6000);
  await t.sov(700);
  let alt = await t.tilstand();
  const res = alt.daglig.dager[dag.tekst];
  t.sjekk(res && res.poeng === 1 && alt.daglig.rekke === 1 && alt.daglig.rekord === 1 && alt.daglig.sistNr === dag.nr, `Dagens bane ble ikke lagret som dagens resultat: ${JSON.stringify(alt.daglig)}`);
  t.sjekk(Object.keys(alt.rekorder).length === 0, `Dagens bane rørte de vanlige rekordene: ${JSON.stringify(alt.rekorder)}`);
  felles = await t.js(`JSON.parse(localStorage.getItem("${t.nokkel("daglig")}") || "{}").slangen`);
  t.sjekk(felles && felles.nr === dag.nr && felles.vunnet === true && felles.rekke === 1 && (t.norsk ? felles.res === "1 poeng" : /^1 \S+$/.test(felles.res)), `Forsiden får ikke resultatet (${JSON.stringify(felles)})`);
  t.sjekk(/^\d\d:\d\d:\d\d$/.test(await t.tekst(".sl-nedtelling b")) && (t.norsk ? /1 dag på rad/ : /1/).test(await t.tekst(".sl-dagrekke")) && (await t.finnes(".sl-mini rect[rx]")), "Resultatet mangler nedtelling, rekke eller brettet med steinene");
  await t.bilde("dagens-resultat", true);
  // Share: the date, the score and the length, the challenge link – no name, no board.
  await t.js("window.__delt = null; navigator.canShare = () => false; navigator.share = (d) => { window.__delt = d; return Promise.resolve(); }");
  await t.klikk('.dokk [data-h="del-dag"]', 300);
  delt = await t.js("window.__delt");
  const delTekst = delt ? `${delt.text || ""} ${delt.url || ""}` : "";
  t.sjekk((t.norsk ? /Slangen · Dagens bane \d+\.\d+ · 1 poeng · 3 ledd lang/ : /\d+\/\d+ · 1 \S+ · 3 /).test(delTekst) && delt.url.endsWith("/#utfordring"), `«Del resultatet» deler feil (${JSON.stringify(delt)})`);
  t.sjekk(!/Testspiller|[■□#]{3,}|🟩|⬛/.test(delTekst.replace("#utfordring", "")), "Delingen inneholder et navn eller brettet");
  // A phone that shares files: a 1080×1350 PNG card with the text and the link.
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
    writeFileSync(`${process.env.DELKORT}/slangen-dagens-${t.sprak}.png`, Buffer.from(kort.b64, "base64"));
  }
  // Practice: as often as you like, and it counts for nothing.
  await t.klikk('[data-h="ov"]');
  await t.vent("document.querySelector('.sl-lerret') && Rusj.S.spill.ovelse");
  t.sjekk(!t.norsk || ((await t.tekst("#topp-tittel")).trim().toLowerCase() === "øving · dagens bane" && /Øving/.test(await t.tekst(".sl-statuskort")) && /i dag/i.test(await t.tekst(".sl-hud"))), "Øvingen er ikke merket som øving");
  await t.bilde("dagens-ovelse");
  await t.trykk(".sl-pil.hoyre", 40);
  await t.vent("Rusj.S.spill.status === 'spiller'", 2000);
  await sett(`sp.poeng = 7; sp.kropp = [[${mot[0] - 1}, ${mot[1]}], [${mot[0] - 2}, ${mot[1]}], [${mot[0] - 3}, ${mot[1]}]]; sp.retning = 'hoyre'; sp.ko = []; sp.mat = { x: 0, y: 16, t: 1 }`);
  await t.vent("document.querySelector('.sl-status.over:not([hidden]) [data-h=\"resultat\"]')", 4000);
  t.sjekk((t.norsk ? /Øving – dagens resultat: 1/ : /\b1\b/).test(await t.tekst(".sl-statuskort.over")), "Kortet etter et øvingskrasj sier ikke at det var øving");
  alt = await t.tilstand();
  t.sjekk(alt.daglig.dager[dag.tekst].poeng === 1 && alt.daglig.dager[dag.tekst].ovelse === 7 && alt.daglig.rekord === 1 && alt.daglig.rekke === 1, `Øvingen endret dagens resultat: ${JSON.stringify(alt.daglig)}`);
  await t.klikk('[data-h="resultat"]');
  await t.vent("document.querySelector('.skjerm-slutt')", 4000);
  t.sjekk(!t.norsk || /Øvingsrunder teller ikke\. Dagens resultat: 1 poeng\. Beste øving i dag: 7\./.test(await t.tekst(".hjelp")), "Resultatet av øvingen sier ikke at den ikke teller");
  await t.bilde("dagens-ovelse-slutt", true);
  // #dagens: the day's result, also after practice and a reload.
  await t.lastSide(t.side + "#dagens", "document.querySelector('.skjerm-dagens')");
  t.sjekk((await t.tekst(".sl-tall b")) === "1", "#dagens åpnet ikke dagens resultat");
  // Home: the ordinary game is the main button again and still where it was; the day's line.
  await t.klikk("#tilbake");
  t.sjekk((t.norsk ? /✓ Dagens bane: 1 poeng/ : /✓ .*1/).test(await t.tekst(".sl-daglinje")) && (await t.finnes(".sl-nedtelling b")), "Hjem viser ikke at dagens bane er tatt");
  t.sjekk(!t.norsk || /Fortsett · 3 poeng/.test(await t.tekst('.hjem-knapper .knapp[data-h="fortsett"]')), "Det vanlige spillet venter ikke på hjemskjermen");
  await t.bilde("dagens-hjem-ferdig");
  await t.klikk('.hjem-knapper [data-h="fortsett"]');
  await t.vent("document.querySelector('.sl-lerret')");
  s = await live();
  t.sjekk(!s.dagens && s.poeng === 3 && s.fart === "rolig", "«Fortsett» ga ikke det vanlige spillet tilbake");

  // A save from before today's level (no log, no second slot) still loads, the game in it too.
  await t.js(`localStorage.setItem("${t.nokkel("slangen.v1")}", JSON.stringify({ skjerm: "hjem", oppsett: { fart: "rask", vegger: false }, rekorder: { "rask-fri": 9 }, spill: { fart: "rask", vegger: false, kropp: [[6, 8], [5, 8], [4, 8]], retning: "hoyre", ko: [], mat: { x: 2, y: 2, t: 0 }, poeng: 4, fro: 7, status: "pause", tid: 5000, ferdig: false, resultat: null } }))`);
  await t.lastSide(t.side, "document.querySelector('#skjerm h1')");
  alt = await t.tilstand();
  t.sjekk(alt.spill && alt.spill.poeng === 4 && alt.rekorder["rask-fri"] === 9 && alt.daglig && alt.daglig.rekke === 0 && Object.keys(alt.daglig.dager).length === 0, `Et gammelt lagret spill lastet ikke: ${JSON.stringify(alt)}`);
  t.sjekk(!t.norsk || /Fortsett · 4 poeng/.test(await t.tekst('[data-h="fortsett"]')), "Det gamle spillet kan ikke fortsettes");
}
