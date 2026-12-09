// Låsesmeden's «Dagens kode»: the same code for everyone on a date, on middels (level 2). The level's
// codes without the six of one colour, shuffled once with a fixed seed; a date takes its place in that
// list counted from 2026-12-10. The first 30 days are locked by hash (not as plain codes): a change
// that moves a day fails here. Then the game around it in node:vm (test/spillside.mjs) with a fixed
// date: the ordinary game waits beside it, one counted game a day (cracked or not), the log and
// streak, the front page, midnight, old and tampered saves, and a share without the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { side, klokke } from "./spillside.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const M = createRequire(import.meta.url)(join(ROT, "rusj/spill/lasesmeden/spill.js"));
const j = (x) => JSON.parse(JSON.stringify(x));
const hash = (x) => createHash("sha256").update(x).digest("hex").slice(0, 16);
const dagerFra = (start, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));
const NOKKEL = "rusj.lasesmeden.v1";
// No inn() for the screens that start the countdown (a real interval would outlive the test).
const UTEN = ["dagens", "hjem"];

test("Dagens kode: a code that keeps middels' rules, the same for a date every time, never one colour", () => {
  assert.equal(M.DAG_NIVA, 2);
  const dager = dagerFra("2026-12-10", 1290);
  const koder = dager.map((d) => M.dagKode(d));
  for (const k of koder) assert.ok(M.gyldig(2, k) && new Set(k).size > 1, String(k));
  // Every code of the list once before any comes again (3.5 years).
  assert.equal(new Set(koder.map((k) => k.join())).size, 1290);
  assert.deepEqual(M.dagKode(dagerFra("2026-12-10", 1291)[1290]), koder[0]);
  // The same on every call, and a copy (a game can't change the list).
  const a = M.dagKode("2027-03-01");
  a[0] = 99;
  assert.notEqual(M.dagKode("2027-03-01")[0], 99);
  // A phone with its clock before the start still gets a code.
  assert.ok(M.gyldig(2, M.dagKode("2026-01-01")));
});

test("Dagens kode: the first 30 days are locked (a day that was played never changes)", () => {
  const LAST = [
    ["2026-12-10", "9bb37c82aea3eb46"],
    ["2026-12-11", "67f2cea1322244f0"],
    ["2026-12-12", "5cc7b37e480f4986"],
    ["2026-12-13", "5c63e5a29f2a76d8"],
    ["2026-12-14", "fd634147026d5894"],
    ["2026-12-15", "23c8e5c8862ccfd6"],
    ["2026-12-16", "e9ecb855361116cf"],
    ["2026-12-17", "9f2597354c8f0468"],
    ["2026-12-18", "26ae2ec8abaf95f0"],
    ["2026-12-19", "f5c876a09a0f066a"],
    ["2026-12-20", "1abaae978d2af3bf"],
    ["2026-12-21", "98e10e22ed075f72"],
    ["2026-12-22", "01ca385256e82630"],
    ["2026-12-23", "f10bf4d6cbf0ccb4"],
    ["2026-12-24", "aa87f613bccfe759"],
    ["2026-12-25", "60f22c17fbe9fa79"],
    ["2026-12-26", "f45a27d42a1b5162"],
    ["2026-12-27", "affaecc6dbf3583c"],
    ["2026-12-28", "77821226414ecea8"],
    ["2026-12-29", "fea6dcdc273f7b68"],
    ["2026-12-30", "1045c25d763e51d7"],
    ["2026-12-31", "fa0104fa3062a64e"],
    ["2027-01-01", "b12aa71d7b2ab4a8"],
    ["2027-01-02", "f42fbb3674331126"],
    ["2027-01-03", "06c592e267c7b6a3"],
    ["2027-01-04", "fc19ead1c7d3ce0d"],
    ["2027-01-05", "986b6956d4076b89"],
    ["2027-01-06", "48062b21e0ad99ff"],
    ["2027-01-07", "df0d3306a46b3ada"],
    ["2027-01-08", "6281077a157e3254"],
  ];
  for (const [d, h] of LAST) assert.equal(hash(`${d}:${M.dagKode(d).join("")}`), h, `koden for ${d} er endret`);
  // And the whole first year in one go.
  assert.equal(hash(JSON.stringify(dagerFra("2026-12-10", 365).map((d) => M.dagKode(d)))), "dae31442ec7019d8");
});

// Lays a row and checks it (the handlers, as a tap would).
async function gjett(def, S, rad) {
  S.spill.rad = rad.slice();
  await def.handlinger.sjekk(null, null, S);
}
// A guess that is not the code (all four the same colour – never a day's code).
const bom = (kode) => [kode[0], kode[0], kode[0], kode[0]];

test("Dagens kode: one counted game a day beside the ordinary game; the log, the front page and the records", async () => {
  const lager = new Map();
  const stat = [];
  const tid = klokke();
  const { S, def, R } = side("lasesmeden", lager, { dag: "2026-12-10", klokke: tid, utenInn: UTEN, vindu: { RusjStat: { hendelse: (n) => stat.push(n), daglig: (antall) => stat.push(`daglig:${antall}`) } } });
  const H = def.handlinger;
  const merker = [];
  R.merke = (id) => merker.push(id); // (the sticker catalogue is not on this page)
  // An ordinary game against the phone, one guess in.
  await H.start(null, null, S);
  const vanlig = S.spill;
  assert.equal(vanlig.modus, "mobil");
  await gjett(def, S, bom(vanlig.runder[0].kode));
  assert.equal(def.pagar(S), true);
  // #dagens: today's code on screen, the ordinary game waits beside it.
  assert.equal(def.vedHash(S, "dagens"), "spill");
  const sp = S.spill;
  const kode = M.dagKode("2026-12-10");
  assert.deepEqual(j({ modus: sp.modus, niva: sp.niva, dagens: sp.dagens, runder: sp.runder.length, kode: sp.runder[0].kode }), { modus: "dag", niva: 2, dagens: "2026-12-10", runder: 1, kode });
  assert.equal(S.parkert, vanlig);
  // «Fortsett» on home goes back to the ordinary game; «Dagens kode» to today's again.
  H.fortsett(null, null, S);
  assert.equal(S.spill, vanlig);
  H.dagens(null, null, S);
  assert.equal(S.spill, sp);
  // Two misses: the front page hears it is under way.
  await gjett(def, S, [0, 0, 0, 0]);
  await gjett(def, S, [1, 1, 1, 1]);
  assert.deepEqual(j(JSON.parse(lager.get("rusj.daglig")).lasesmeden.pagar), { nr: R.dag().nr, tekst: "2 forsøk" });
  assert.equal(S.daglig.dager["2026-12-10"], undefined);
  // The hint fits what the lock has said, and is the same for everyone with the same guesses.
  await H.hint(null, null, S);
  const hint = S.spill.rad.slice();
  const andre = side("lasesmeden", new Map(), { dag: "2026-12-10", klokke: klokke(), utenInn: UTEN });
  andre.def.handlinger.dagens(null, null, andre.S);
  await gjett(andre.def, andre.S, [0, 0, 0, 0]);
  await gjett(andre.def, andre.S, [1, 1, 1, 1]);
  await andre.def.handlinger.hint(null, null, andre.S);
  assert.deepEqual(j(andre.S.spill.rad), j(hint));
  // Cracked on the third guess: logged at once, the result screen after the lock opens.
  await gjett(def, S, kode);
  const e = S.daglig.dager["2026-12-10"];
  const svar = (g) => M.vurder(kode, g).svart * 10 + M.vurder(kode, g).hvit;
  assert.deepEqual(j(e), { lost: true, forsok: 3, svar: [svar([0, 0, 0, 0]), svar([1, 1, 1, 1]), 40] });
  assert.equal(S.daglig.rekke, 1);
  assert.equal(S.daglig.rekord, 3);
  assert.deepEqual(j(S.rekord), {}, "dagens kode rørte rekordene mot mobilen");
  assert.deepEqual(merker, ["klassiker-lasesmeden"]);
  const forside = JSON.parse(lager.get("rusj.daglig")).lasesmeden;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }, { nr: R.dag().nr, vunnet: true, rekke: 1, res: "3/10" });
  await tid.fram(2000);
  assert.equal(S.skjerm, "dagens");
  // No second try today: #dagens and the button open the result.
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  H.dagens(null, null, S);
  assert.equal(S.skjerm, "dagens");
  // The ordinary game is untouched and still waits.
  H.fortsett(null, null, S);
  assert.equal(S.spill, vanlig);
  assert.equal(vanlig.runder[0].gjett.length, 1);
  // Home: the result, «Del» and the countdown instead of a new try.
  const hjem = def.skjermer.hjem.vis(S);
  assert.match(hjem, /data-h="del-dag"/);
  assert.match(hjem, /ls-nedtelling/);
  assert.match(hjem, /Dagens kode: knekt på 3 forsøk/);
  assert.ok(!/class="knapp[^"]*" data-h="dagens"/.test(hjem) && !/class="knapp-2[^"]*" data-h="dagens"/.test(hjem), "hjem tilbyr et nytt forsøk");
  // The result screen shows the code (to the player, not in the share) and the guesses.
  const vis = def.skjermer.dagens.vis(S);
  assert.match(vis, /torsdag 10\. desember/);
  assert.match(vis, /ls-fasit/);
  assert.match(vis, /ls-historikk/);
  // A new ordinary game replaces only the ordinary one.
  await H.nytt(null, null, S);
  assert.notEqual(S.spill, vanlig);
  assert.ok(S.parkert && S.parkert.dagens === "2026-12-10" && S.parkert.fase === "slutt");
  assert.deepEqual(stat, ["start", "start", "daglig:1", "ferdig", "start"]);
});

test("Dagens kode: out of guesses still counts as done for today – no streak, «X/10»", async () => {
  const lager = new Map();
  const tid = klokke();
  const { S, def, R } = side("lasesmeden", lager, { dag: "2026-12-10", klokke: tid, utenInn: UTEN });
  def.handlinger.dagens(null, null, S);
  const kode = S.spill.runder[0].kode;
  for (let i = 0; i < 10; i++) await gjett(def, S, bom(kode));
  assert.equal(S.spill.fase, "slutt");
  assert.deepEqual(j(S.daglig.dager["2026-12-10"]).forsok, 10);
  assert.equal(S.daglig.dager["2026-12-10"].lost, false);
  assert.equal(S.daglig.rekke, 0);
  assert.equal(S.daglig.rekord, 0);
  const forside = JSON.parse(lager.get("rusj.daglig")).lasesmeden;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }, { nr: R.dag().nr, vunnet: false, rekke: 0, res: "X/10" });
  await tid.fram(2000);
  assert.equal(S.skjerm, "dagens");
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  assert.equal(def.pagar(S), false);
  assert.match(def.skjermer.hjem.vis(S), /Dagens kode: ikke knekt/);
  assert.match(def.skjermer.dagens.vis(S), /Låsen holdt/);
});

test("Dagens kode: past midnight a game keeps its own day's code and is never counted as the new day", async () => {
  const lager = new Map();
  const tid = klokke();
  const { S, def, R } = side("lasesmeden", lager, { dag: "2026-12-10", klokke: tid, utenInn: UTEN });
  def.handlinger.dagens(null, null, S);
  await gjett(def, S, [0, 0, 0, 0]);
  // Midnight strikes during the game.
  const ekte = R.dag;
  R.dag = (dato) => ekte(dato || new Date("2026-12-11T12:00:00Z"));
  const forsideFor = lager.get("rusj.daglig");
  await gjett(def, S, M.dagKode("2026-12-10"));
  assert.ok(S.daglig.dager["2026-12-10"] && S.daglig.dager["2026-12-10"].lost, "gårsdagens spill ble ikke logget på sin dag");
  assert.equal(S.daglig.dager["2026-12-11"], undefined, "gårsdagens spill telte for den nye dagen");
  assert.equal(lager.get("rusj.daglig"), forsideFor, "forsiden fikk gårsdagens spill som dagens");
  // The new day's code is a fresh game with the new code.
  await tid.fram(2000);
  assert.equal(def.handlinger.dagens(null, null, S), undefined);
  assert.equal(S.skjerm, "spill");
  assert.equal(S.spill.dagens, "2026-12-11");
  assert.deepEqual(j(S.spill.runder[0].kode), M.dagKode("2026-12-11"));
  assert.equal(S.spill.runder[0].gjett.length, 0);
  // A reload the day after drops yesterday's unfinished game.
  await gjett(def, S, [2, 2, 2, 2]);
  lager.set(NOKKEL, JSON.stringify(S));
  const neste = side("lasesmeden", lager, { dag: "2026-12-12", klokke: klokke(), utenInn: UTEN });
  assert.equal(neste.S.spill, null);
  assert.equal(neste.S.parkert, null);
  assert.equal(neste.S.skjerm, "hjem");
});

test("Dagens kode: the streak grows day by day, and a skipped day or a code that held starts it over", async () => {
  const lager = new Map();
  const spill = async (dag, knekk = true) => {
    const { S, def } = side("lasesmeden", lager, { dag, klokke: klokke(), utenInn: UTEN });
    def.handlinger.dagens(null, null, S);
    const kode = S.spill.runder[0].kode;
    if (knekk) await gjett(def, S, kode);
    else for (let i = 0; i < 10; i++) await gjett(def, S, bom(kode));
    lager.set(NOKKEL, JSON.stringify(S));
    return S;
  };
  assert.equal((await spill("2026-12-10")).daglig.rekke, 1);
  assert.equal((await spill("2026-12-11")).daglig.rekke, 2);
  let S = await spill("2026-12-13");
  assert.equal(S.daglig.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(S.daglig.beste, 2);
  S = await spill("2026-12-14", false);
  assert.equal(S.daglig.rekke, 0, "en kode som holdt, nullstiller rekka");
  assert.equal((await spill("2026-12-15")).daglig.rekke, 1);
  assert.deepEqual(Object.keys(S.daglig.dager), ["2026-12-10", "2026-12-11", "2026-12-13", "2026-12-14"]);
  // The next morning: the button offers the new day's code.
  const neste = side("lasesmeden", lager, { dag: "2026-12-16", klokke: klokke(), utenInn: UTEN });
  assert.equal(neste.def.vedHash(neste.S, "dagens"), "spill");
  assert.equal(neste.S.spill.dagens, "2026-12-16");
});

test("Låsesmeden: a save from before «Dagens kode» loads; a tampered daily gets its code from the date", () => {
  const lager = new Map();
  lager.set(
    NOKKEL,
    JSON.stringify({
      skjerm: "spill",
      oppsett: { modus: "mobil", niva: 1, starter: 0 },
      rekord: { 1: { beste: 5, antall: 1, spilt: 2, sist: 5 } },
      spill: { modus: "mobil", niva: 1, fro: 7, runder: [{ lager: 1, gjetter: 0, kode: [0, 1, 2, 3], gjett: [{ gjett: [0, 1, 3, 2], svart: 2, hvit: 2 }], hint: 1, ferdig: false, lost: false }], runde: 0, rad: [null, null, null, null], valgt: 0, fase: "gjett" },
    }),
  );
  const { S, def } = side("lasesmeden", lager, { dag: "2026-12-10", utenInn: UTEN });
  assert.equal(S.skjerm, "spill");
  assert.equal(S.spill.runder[0].gjett.length, 1);
  assert.equal(S.parkert, null);
  assert.deepEqual(j(S.daglig), { dager: {}, rekke: 0, beste: 0, sistNr: 0, rekord: 0 });
  assert.equal(S.rekord[1].beste, 5);
  assert.equal(def.pagar(S), true);
  // A daily with another code in the save: the code (and the lock's answers) come from the date.
  const kode = M.dagKode("2026-12-10");
  lager.set(
    NOKKEL,
    JSON.stringify({
      skjerm: "spill",
      spill: { modus: "dag", niva: 2, fro: 1, dagens: "2026-12-10", dagNr: 20797, runder: [{ lager: 0, gjetter: 1, kode: [5, 5, 5, 5], gjett: [{ gjett: [5, 5, 5, 5], svart: 4, hvit: 0 }], hint: 1, ferdig: false, lost: false }], runde: 0, rad: [null, null, null, null], valgt: 0, fase: "gjett" },
      daglig: { dager: { "2026-12-09": { lost: true, forsok: 4, svar: [10, 21, 40] }, tull: 1, "2026-12-08": { lost: true, forsok: "x" } }, rekke: 1, beste: 1, sistNr: 20796, rekord: 4 },
    }),
  );
  const ny = side("lasesmeden", lager, { dag: "2026-12-10", utenInn: UTEN });
  const r = ny.S.spill.runder[0];
  assert.deepEqual(j(r.kode), kode);
  assert.deepEqual([r.lager, r.gjetter], [1, 0]);
  const v = M.vurder(kode, [5, 5, 5, 5]);
  assert.deepEqual([r.gjett[0].svart, r.gjett[0].hvit], [v.svart, v.hvit]);
  assert.equal(ny.S.skjerm, "spill");
  assert.deepEqual(Object.keys(ny.S.daglig.dager), ["2026-12-09"]);
  assert.equal(ny.S.daglig.rekke, 1);
  // A daily on another level is not one.
  lager.set(NOKKEL, JSON.stringify({ skjerm: "spill", spill: { modus: "dag", niva: 1, dagens: "2026-12-10", dagNr: 20797, runder: [{ gjett: [] }], runde: 0, fase: "gjett" } }));
  assert.equal(side("lasesmeden", lager, { dag: "2026-12-10", utenInn: UTEN }).S.spill, null);
});

test("Dagens kode: the share holds the lock's answers only – no code, no peg – and the challenge link", async () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, def, R } = side("lasesmeden", lager, { dag: "2026-12-10", klokke: klokke(), utenInn: UTEN });
  let delt = null;
  R.del = (tittel, tekst, url, valg) => (delt = { tittel, tekst, url, kort: valg && valg.kort });
  def.handlinger["del-dag"](null, null, S);
  assert.equal(delt, null, "deling før dagens kode er spilt");
  def.handlinger.dagens(null, null, S);
  const kode = S.spill.runder[0].kode;
  // Nine misses and the code on the tenth: ten rows, paired two to a line on the card.
  const byttet = [kode[1], kode[0], kode[2], kode[3]];
  for (let i = 0; i < 9; i++) await gjett(def, S, i % 2 ? bom(kode) : byttet);
  await gjett(def, S, kode);
  assert.equal(S.daglig.dager["2026-12-10"].forsok, 10);
  def.handlinger["del-dag"](null, null, S);
  assert.ok(delt, "ingenting ble delt");
  assert.equal(delt.url, "https://rusj.no/lasesmeden/#utfordring");
  const rader = delt.tekst.split("\n").filter((l) => /^[🟢🟡⚫]+$/u.test(l));
  assert.equal(rader.length, 10);
  assert.equal(rader[9], "🟢🟢🟢🟢");
  assert.match(delt.tekst, /^🔐 Låsesmeden · Dagens kode 10\.12 · 10\/10\n/);
  assert.match(delt.tekst, /Klarer du å knekke dagens kode på færre forsøk\?$/);
  assert.equal(delt.kort.tittel, "Dagens kode 10.12");
  assert.deepEqual(j(delt.kort.linjer).slice(0, 1), ["10/10"]);
  assert.equal(delt.kort.linjer.length, 6, "ti rader blir fem linjer to og to");
  assert.match(delt.kort.linjer[5], /🟢🟢🟢🟢$/);
  // Nothing of the code: no peg names, no colour numbers, no name.
  const alt = JSON.stringify(delt);
  assert.ok(!alt.includes("Testnavn"));
  assert.ok(!/sirkel|firkant|trekant|rombe|stjerne|hjerte|sekskant/.test(alt));
  assert.ok(!alt.includes(kode.join("")) && !alt.includes(kode.join(",")));
  // A short game: one row per line, and the streak on the card from the second day on.
  const kort = side("lasesmeden", new Map(), { dag: "2026-12-10", klokke: klokke(), utenInn: UTEN });
  let d2 = null;
  kort.R.del = (tittel, tekst, url, valg) => (d2 = { tekst, kort: valg.kort });
  kort.def.handlinger.dagens(null, null, kort.S);
  await gjett(kort.def, kort.S, bom(kort.S.spill.runder[0].kode));
  await gjett(kort.def, kort.S, kort.S.spill.runder[0].kode);
  kort.def.handlinger["del-dag"](null, null, kort.S);
  assert.deepEqual(j(d2.kort.linjer).slice(0, 1), ["2/10"]);
  assert.equal(d2.kort.linjer.length, 3);
});
