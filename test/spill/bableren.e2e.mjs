// Bableren: setup (modes, teams, time, rounds, packs), a turn (babble, hint, show the answer with the
// clock stopped, yes, no, skip), pause and a reload in the middle (the card is hidden and the clock
// waits), the time running out by itself, a correction in the list, the next team, Kåringen with
// podium, the evening's scoreboard and sharing. Then «Sammen», ended early without points.
// Runs in every edition: texts are checked in Norwegian only (t.norsk).
const VERSJON = "bableren.v1";

export default async function (t) {
  const pause = () => t.sov(420);
  const tur = async () => (await t.tilstand()).spill.tur;
  const sek = async () => Number(await t.tekst(".bab-status .timer-tid"));
  // Leave few seconds on the clock: change the saved game and load the page again.
  async function kortTid(n) {
    if (await t.finnes('[data-h="pause"]')) await t.klikk('[data-h="pause"]'); // a running clock saves itself over ours
    await t.js(`(() => { const k = ${JSON.stringify(t.nokkel(VERSJON))}; const s = JSON.parse(localStorage.getItem(k)); s.spill.tur.igjen = ${n}; localStorage.setItem(k, JSON.stringify(s)); })()`);
    await t.lastSide(t.side, "document.querySelector('#skjerm h1')");
    await t.vent(`document.querySelector('[data-h="fortsett-tur"]')`);
    await pause();
    await t.klikk('[data-h="fortsett-tur"]');
    await t.vent("document.querySelector('.bab-liste')", 1000 * n + 5000);
  }
  async function startTur() {
    await pause();
    await t.klikk('[data-h="start-tur"]', 50);
    await t.vent("document.querySelector('.bab-babbel')", 8000);
    await pause();
  }
  async function svar(ja) {
    const n = (await tur()).logg.length;
    await t.klikk('[data-h="vis-svar"]');
    await t.vent("document.querySelector('.bab-svar')");
    await pause();
    await t.klikk(`[data-h="svar"][data-v="${ja ? "ja" : "nei"}"]`);
    await t.vent(`document.querySelector('[data-h="vis-svar"]') && !document.querySelector('.storkort.ut')`);
    await t.vent(`JSON.parse(localStorage.getItem(${JSON.stringify(t.nokkel(VERSJON))})).spill.tur.logg.length === ${n + 1}`);
    await pause();
  }

  await t.start({ navn: ["Testspiller A", "Testspiller B"] });
  await t.bilde("hjem");
  await t.klikk('[data-h="nytt"]');
  await t.vent(`document.querySelector('[data-h="start"]')`);
  await t.bilde("oppsett", true);
  let s = await t.tilstand();
  t.sjekk(s.oppsett.modus === "lag" && s.oppsett.lag === 2 && s.oppsett.tid === 90 && s.oppsett.pakker.length === 8 && s.oppsett.niva === "stigende" && !s.oppsett.pakker.includes("voksen"), `Feil standardoppsett: ${JSON.stringify(s.oppsett)}`);
  await t.klikk('[data-h="modus"][data-v="sammen"]');
  t.sjekk(!(await t.finnes('[data-h="lag"]')), "«Sammen» skal ikke spørre om antall lag");
  await pause();
  await t.klikk('[data-h="modus"][data-v="lag"]');
  await t.klikk('[data-h="tid"][data-v="60"]');
  await t.klikk('[data-h="runder"][data-v="-1"]');
  for (const p of ["ord", "hverdag", "mat", "jobb", "fritid", "land", "historier", "uttrykk"]) await t.klikk(`[data-h="pakke"][data-v="${p}"]`);
  t.sjekk(await t.js(`document.querySelector('[data-h="start"]').disabled`), "Uten pakker skal «Start» være stengt");
  // The adult pack asks about age first: no keeps it closed, yes opens it
  await pause();
  await t.klikk('[data-h="pakke"][data-v="voksen"]');
  await t.vent("document.querySelector('#ark [data-h=\"ark-svar\"]')");
  await t.bilde("alder");
  await t.klikk('#ark [data-h="ark-svar"][data-v="nei"]');
  t.sjekk(!(await t.tilstand()).oppsett.pakker.includes("voksen"), "18+-pakken ble valgt etter nei");
  await t.sov(500);
  await t.klikk('[data-h="pakke"][data-v="voksen"]');
  await t.vent("document.querySelector('#ark [data-h=\"ark-svar\"]')");
  await t.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
  await t.sov(500);
  t.sjekk((await t.tilstand()).oppsett.pakker.join() === "voksen", "18+-pakken ble ikke valgt etter ja");
  await t.klikk('[data-h="pakke"][data-v="voksen"]');
  await t.klikk('[data-h="niva"][data-v="vanskelig"]');
  t.sjekk((await t.tilstand()).oppsett.niva === "vanskelig", "Nivået ble ikke lagret");
  await t.klikk('[data-h="niva"][data-v="stigende"]');
  await t.klikk('[data-h="pakke"][data-v="hverdag"]');
  await pause();
  await t.klikk('[data-h="start"]');
  await t.vent(`document.querySelector('[data-h="start-tur"]')`);
  t.sjekk((await t.antall(".bab-stilling li")) === 2, "Stillingen viser ikke to lag");
  await t.bilde("gi");

  // Turn 1
  await startTur();
  t.sjekk(await t.js(`window.RUSJ_DATA.kort.pakker.flatMap((p) => p.kort)[${(await tur()).kort}].n === 1`), "Første kort i en stigende tur skal være lett");
  t.sjekk(!(await t.finnes(".bab-svar")), "Svaret vises før noen har bedt om det");
  t.sjekk(await t.friForDokk(".storkort"), "Kortet havner bak knappene");
  await t.bilde("kort");
  await t.klikk('[data-h="hint"]');
  t.sjekk(await t.finnes(".bab-hint"), "Hintet vises ikke");
  await t.bilde("hint");
  await pause();
  await t.klikk('[data-h="vis-svar"]');
  await t.vent("document.querySelector('.bab-svar')");
  t.sjekk(await t.friForDokk(".storkort"), "Svaret havner bak knappene");
  await t.sov(400);
  await t.bilde("svar");
  const for1 = await sek();
  await t.sov(1500);
  t.sjekk((await sek()) === for1, "Klokka skal stå mens svaret vises");
  await t.klikk('[data-h="svar"][data-v="ja"]');
  await t.vent(`document.querySelector('[data-h="vis-svar"]')`);
  await t.sov(1600);
  t.sjekk((await sek()) < for1, "Klokka skal gå igjen på neste kort");
  t.sjekk((await tur()).logg[0].ok === true && !(await t.finnes(".bab-hint")), "Ja ga ikke et riktig kort, eller hintet ble hengende");
  await svar(false);
  await t.klikk('[data-h="hopp"]');
  await t.sov(900);
  let tt = await tur();
  t.sjekk(tt.logg.length === 3 && !tt.logg[1].ok && !tt.logg[2].ok, `Nei og «Hopp over» skal ikke gi poeng: ${JSON.stringify(tt.logg)}`);
  t.sjekk(new Set([...tt.logg.map((x) => x.k), tt.kort]).size === 4, "Et kort kom to ganger i samme tur");
  await svar(true);

  // Pause tapped while a card flies out: the clock must not run on behind the pause screen
  await t.js(`document.querySelector('[data-h="hopp"]').click(); document.querySelector('[data-h="pause"]').click()`);
  await t.vent("document.querySelector('.bab-pause')");
  await t.sov(700);
  const paused = await sek();
  await t.sov(1600);
  t.sjekk((await sek()) === paused, "Klokka gikk videre bak pauseskjermen");
  await t.klikk('[data-h="fortsett-tur"]');
  await t.vent("document.querySelector('.bab-babbel')");
  await pause();

  // Pause and reload: the card is hidden and the clock waits
  await t.klikk('[data-h="pause"]');
  t.sjekk(!(await t.finnes(".bab-babbel")), "Kortet skal være skjult i pausen");
  await t.bilde("pause");
  await pause();
  await t.klikk('[data-h="fortsett-tur"]');
  await t.vent("document.querySelector('.bab-babbel')");
  await kortTid(2);
  tt = await tur();
  t.sjekk(tt.slutt && tt.logg.length === 6 && !tt.logg[5].ok, "Kortet på bordet skal stå i lista uten poeng når tiden er ute");
  await t.bilde("tur-slutt", true);
  await pause();
  await t.klikk('[data-h="rett"][data-v="5"]');
  t.sjekk((await tur()).logg[5].ok === true && /3/.test(await t.tekst("#skjerm h1")), "Retting i lista endret ikke poengene");
  await pause();
  await t.klikk('[data-h="videre"]');
  await t.vent(`document.querySelector('[data-h="start-tur"]')`);
  s = await t.tilstand();
  t.sjekk(s.spill.poeng.join() === "3,0" && s.spill.turNr === 1, `Poengene ble ikke ført: ${s.spill.poeng}`);

  // Home and back between turns
  await t.klikk("#tilbake");
  t.sjekk(await t.finnes('.hjem-knapper .knapp[data-h="fortsett"]'), "«Fortsett» er ikke hovedknappen mens spillet pågår");
  await pause();
  await t.klikk('[data-h="fortsett"]');
  await t.vent(`document.querySelector('[data-h="start-tur"]')`);

  // Turn 2: the longest card fits with its hint and with its answer; one right, then the results
  await startTur();
  await t.klikk('[data-h="pause"]');
  await t.js(`(() => { const k = ${JSON.stringify(t.nokkel(VERSJON))}; const s = JSON.parse(localStorage.getItem(k)); const alle = window.RUSJ_DATA.kort.pakker.flatMap((p) => p.kort); let n = 0; alle.forEach((x, i) => { if (x.b.length + x.s.length > alle[n].b.length + alle[n].s.length) n = i; }); s.spill.tur.kort = n; s.spill.tur.hint = true; localStorage.setItem(k, JSON.stringify(s)); })()`);
  await t.lastSide(t.side, "document.querySelector('#skjerm h1')");
  await pause();
  await t.klikk('[data-h="fortsett-tur"]');
  await t.vent("document.querySelector('.bab-hint')");
  await t.sov(500);
  t.sjekk(await t.friForDokk(".storkort"), "Det lengste kortet havner bak knappene");
  await t.bilde("lengste");
  await t.klikk('[data-h="vis-svar"]');
  await t.sov(500);
  t.sjekk(await t.friForDokk(".storkort"), "Det lengste svaret havner bak knappene");
  await t.bilde("lengste-svar");
  await t.klikk('[data-h="svar"][data-v="nei"]');
  await t.vent(`document.querySelector('[data-h="vis-svar"]')`);
  await pause();
  await svar(true);
  await kortTid(1);
  await pause();
  await t.klikk('[data-h="videre"]');
  await t.vent("document.querySelector('.pall')");
  t.sjekk(!t.norsk || /Lag Rosa vinner!/.test(await t.tekst("#skjerm h1")), `Feil vinner: ${await t.tekst("#skjerm h1")}`);
  t.sjekk((await t.js(`window.Rusj._statKo.map((x) => x.h).filter((h) => h === "ferdig").length`)) <= 1, "«ferdig» telles mer enn én gang");
  const k = await t.js(`JSON.parse(localStorage.getItem("${t.nokkel("kveld")}") || "null")`);
  t.sjekk(k && k.spill.some((x) => x.id === "bableren"), "Kåringen ble ikke meldt til «Kveldens gjeng»");
  await t.bilde("slutt", true);
  await t.js(`navigator.share = async (d) => { window.__delt = d; }; navigator.canShare = () => false;`);
  await t.klikk('[data-h="del"]');
  await t.sov(300);
  const delt = await t.js("window.__delt || null");
  t.sjekk(delt && delt.url.endsWith(new URL(t.side).pathname), `Delingen er feil: ${JSON.stringify(delt)}`);

  // «Sammen», ended early without points
  await t.klikk("#tilbake");
  t.sjekk(!(await t.finnes('[data-h="fortsett"]')), "Et ferdig spill skal ikke kunne fortsettes");
  await pause();
  await t.klikk('[data-h="nytt"]');
  await t.vent(`document.querySelector('[data-h="start"]')`);
  await t.klikk('[data-h="modus"][data-v="sammen"]');
  await pause();
  await t.klikk('[data-h="start"]');
  await t.vent(`document.querySelector('[data-h="start-tur"]')`);
  t.sjekk(!(await t.finnes(".bab-stilling")), "«Sammen» skal ikke vise lagstilling");
  await pause();
  await t.klikk('[data-h="avslutt"]');
  await t.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
  await t.vent("document.querySelector('.banner')");
  t.sjekk(!(await t.finnes(".pall")), "Uten poeng skal det ikke være noen pall");
  await t.bilde("slutt-sammen");

  // A game with the adult pack, opened again after the 18+ answer has run out: no adult card shows
  await t.klikk('#skjerm [data-h="nytt"]');
  await t.vent(`document.querySelector('[data-h="start"]')`);
  await t.klikk('[data-h="pakke"][data-v="voksen"]');
  t.sjekk((await t.tilstand()).oppsett.pakker.join() === "hverdag,voksen", "18+-svaret skal gjelde hele kvelden");
  await t.klikk('[data-h="pakke"][data-v="hverdag"]');
  await pause();
  await t.klikk('[data-h="start"]');
  await t.vent(`document.querySelector('[data-h="start-tur"]')`);
  await startTur();
  t.sjekk((await t.tilstand()).spill.pakker.join() === "voksen", "Spillet bruker ikke 18+-pakken");
  await t.klikk('[data-h="pause"]');
  await t.js(`(() => { const f = JSON.parse(localStorage.getItem("rusj.felles")); f.over18Tid = Date.now() - 13 * 3600 * 1000; localStorage.setItem("rusj.felles", JSON.stringify(f)); })()`);
  await t.lastSide(t.side, "document.querySelector('#skjerm h1')");
  s = await t.tilstand();
  t.sjekk(!s.spill && !s.oppsett.pakker.includes("voksen") && !(await t.finnes('[data-h="fortsett"], .bab-babbel, [data-h="fortsett-tur"]')), "18+-kortene er fortsatt åpne etter at svaret er gått ut");
}
