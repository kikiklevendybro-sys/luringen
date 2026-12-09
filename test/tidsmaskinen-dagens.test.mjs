// Tidsmaskinen's «Dagens tidslinje»: the day's seven cards come from the date alone (the game's own
// generator over a frozen pool, window.Tidsmaskinen.Dag), so the first 30 days of every edition are
// locked here by hash: an edit that moves a published day fails this test. Then the round on a page
// in node:vm (test/spillside.mjs, a fixed date): one counted go a day, a reload keeps it, midnight
// never gives the new day the old day's cards, the streak, the share (results only) and the data
// growing under a saved round.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { side } from "./spillside.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SPILL = join(ROT, "rusj/spill/tidsmaskinen");
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 10);
const j = (x) => JSON.parse(JSON.stringify(x)); // values from the page's own realm (node:vm)
const k = { window: {}, console };
vm.createContext(k);
vm.runInContext(readFileSync(join(SPILL, "spill.js"), "utf8"), k);
const Dag = k.window.Tidsmaskinen.Dag;
const UTGAVER = [
  ["nb", "data"],
  ["en", "data.en"],
  ["da", "data.da"],
];
const filerFor = (mappe) => Object.fromEntries(Dag.KATER.map((kat) => [kat, JSON.parse(readFileSync(join(SPILL, mappe, `hendelser-${kat}.json`), "utf8"))]));
const hendelse = (filer, nokkel) => {
  const [kat, i] = nokkel.split(":");
  return filer[kat][Number(i)];
};

// The first 30 days from 10 December 2026 (day 0), as published. Never change these: a failure
// means an edit moved a day people may have played (append new events at the end of a file instead;
// fix a text in place). Day 0 written out: nb sport:12 (start), sport:107, oppfinnelser:89 …
const LAST = {
  nb: ["9310a2af3e", "46088e55d1", "06adfae161", "1b8765f8ee", "c1ad0b19aa", "768aae7ba6", "0ee1ce6acd", "679219d6bc", "d7ca9d1046", "49559e1993", "123ce922fd", "e3297c038c", "9c69bbe468", "50d985a552", "967134c3e6", "06a995a8cd", "1bf6cacc6b", "646a0fbb64", "3ca6bb710c", "512eb184bc", "a145c7612e", "4c7c65eeec", "4461d9be5c", "4692888990", "23f9884c14", "5e13462b5b", "70e751861e", "c16a583da5", "d693f7f48d", "ff01c1b627"],
  en: ["fe872ad292", "afc1f15680", "3fd795db26", "851ffd0431", "a0f1c3ab10", "ee7ee1effd", "37ad12f364", "576dfe8abc", "24226ee4bb", "5346cd3c56", "b9a38e0346", "ee03e84968", "d6a4a1bcb2", "32422422c6", "cb43da9024", "24bc665fc4", "b1f6fe0d67", "4157cf4ae7", "b5da585fd0", "394a214b6c", "ff9f033b64", "a34977f419", "4b1eba6f9b", "eb1fa05019", "06e9c8b6f5", "7f11d602f7", "baf9c039ec", "02c844609a", "711bde6c9c", "cc691d73ef"],
  da: ["1472146bdb", "d61a818296", "69b0aa9997", "69ebfcd249", "dc164815b0", "25ca08b6e7", "07ced44362", "5a8b592e92", "6a8fec5733", "7298cc6d45", "5b1faf2ea9", "1979941a86", "196ee7820e", "f43b66f92c", "e244146fc5", "a6bdf24a0f", "0f34337bee", "e4355d3c06", "24fe73a49a", "0c875b2eb2", "c62164d5ed", "36bee549aa", "1a7970a75c", "e54e75453f", "2b611786b3", "2dc1e5f9a3", "a7f87ac105", "ac55402d75", "0347f0b762", "88d488a3cd"],
};

test("Dagens tidslinje: the first 30 days of every edition are locked (a published day never changes)", () => {
  assert.equal(Dag.START, Math.floor(Date.UTC(2026, 11, 10) / 86400000), "dag 0 er ikke 10. desember 2026");
  assert.deepEqual(j(Dag.velg(filerFor("data"), "nb", 0)), { anker: "sport:12", kort: ["sport:107", "oppfinnelser:89", "verden:67", "norge:72", "natur:21", "kultur:59"] });
  for (const [sprak, mappe] of UTGAVER) {
    const filer = filerFor(mappe);
    for (let d = 0; d < 30; d++) assert.equal(hash(Dag.velg(filer, sprak, d)), LAST[sprak][d], `${sprak}: dag ${d} er endret`);
  }
});

test("Dagens tidslinje: the pool is frozen – events appended to the files never move a day", () => {
  for (const [sprak, mappe] of UTGAVER) {
    const filer = filerFor(mappe);
    // The frozen counts are what the files held at launch (a file may grow, never shrink).
    for (const kat of Dag.KATER) assert.ok(filer[kat].length >= Dag.FROSSET[sprak][kat], `${sprak}: ${kat} har færre hendelser enn ved lansering`);
    const flere = Object.fromEntries(Dag.KATER.map((kat) => [kat, filer[kat].concat(Array.from({ length: 40 }, (_, i) => ({ k: kat, n: 1, a: 1800 + i * 4, t: `Ny hendelse ${i}` })))]));
    for (let d = -3; d < 120; d++) assert.deepEqual(j(Dag.velg(flere, sprak, d)), j(Dag.velg(filer, sprak, d)), `${sprak}: dag ${d} flyttet seg da det kom nye hendelser`);
  }
});

test("Dagens tidslinje: three years of days are fair – six categories, a well-known start, no two years alike", () => {
  for (const [sprak, mappe] of UTGAVER) {
    const filer = filerFor(mappe);
    const brukt = new Map();
    for (let d = -1; d < 3 * 365; d++) {
      const v = Dag.velg(filer, sprak, d);
      assert.ok(v, `${sprak}: dag ${d} fikk ingen kort`);
      const alle = [v.anker, ...v.kort];
      assert.equal(v.kort.length, Dag.ANTALL);
      assert.equal(new Set(alle).size, alle.length, `${sprak}: dag ${d} har samme kort to ganger`);
      for (const n of alle) {
        const [kat, i] = n.split(":");
        assert.ok(Number(i) < Dag.FROSSET[sprak][kat], `${sprak}: dag ${d} bruker ${n} utenfor den frosne delen`);
        brukt.set(n, (brukt.get(n) || 0) + 1);
      }
      assert.deepEqual(j(v.kort.map((n) => n.split(":")[0]).sort()), j(Dag.KATER.slice().sort()), `${sprak}: dag ${d} har ikke én fra hver kategori`);
      const a = hendelse(filer, v.anker);
      assert.ok(a.n <= 2 && a.a >= 1800 && a.a <= 1980, `${sprak}: startkortet dag ${d} er ikke kjent nok eller ligger i utkanten (${a.a})`);
      assert.ok(v.kort.slice(0, 2).every((n) => hendelse(filer, n).n <= 2), `${sprak}: de to første kortene dag ${d} er ikke kjente`);
      const aar = alle.map((n) => hendelse(filer, n).a).sort((x, y) => x - y);
      for (let i = 1; i < aar.length; i++) assert.ok(aar[i] - aar[i - 1] >= 4, `${sprak}: dag ${d} har to år for tett (${aar.join(", ")})`);
    }
    // Varied: most of the pool turns up in three years.
    assert.ok(brukt.size >= 0.8 * Object.values(Dag.FROSSET[sprak]).reduce((s, n) => s + n, 0), `${sprak}: bare ${brukt.size} ulike hendelser på tre år`);
  }
});

// ---------- The round on the page ----------

const ALLE = (() => {
  const D = filerFor("data");
  return Dag.KATER.flatMap((kat) => D[kat]); // the files in name order, as the game reads them
})();
// The gap where the drawn card belongs (or a wrong one), on the day's timeline.
function luke(sp, riktig) {
  const a = ALLE[sp.kort].a;
  const l = sp.linjer[0];
  let lo = 0;
  while (lo < l.length && ALLE[l[lo]].a < a) lo++;
  return riktig ? lo : lo === 0 ? l.length : 0;
}
// Place the drawn card (right or wrong), check the year and go on.
async function spillKort(def, S, riktig) {
  S.dag.plass = luke(S.dag, riktig);
  await def.handlinger.sjekk(null, null, S);
  def.handlinger.neste(null, null, S);
}

test("Dagens tidslinje: one counted go – the log, the front page, the statistics; the ordinary game waits", async () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, def, R, sendt } = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-10" });
  // An ordinary game in progress first.
  S.oppsett.modus = "rekord";
  def.handlinger.start(null, null, S);
  const vanlig = S.spill;
  assert.equal(def.pagar(S), true);
  assert.match(def.skjermer.hjem.vis(S), /class="knapp " data-h="fortsett".*data-h="dagens"/s, "«Fortsett» er ikke hovedknappen mens et spill pågår");
  def.handlinger.dagens(null, null, S);
  assert.equal(S.skjerm, "dag");
  assert.equal(S.dag.dato, "2026-12-10");
  assert.equal(S.spill, vanlig, "dagens tidslinje rørte det vanlige spillet");
  assert.equal(S.dag.linjer[0].length, 1, "startkortet ligger ikke i tidslinja");
  for (const r of [true, false, true, true, false, true]) await spillKort(def, S, r);
  assert.equal(S.skjerm, "dagslutt");
  assert.deepEqual(j(S.daglig), { dager: { "2026-12-10": { n: 4, rad: "101101" } }, rekke: 1, beste: 1, sistNr: R.dag().nr });
  assert.equal(S.dag.linjer[0].length, 5, "de riktige kortene ble ikke liggende");
  const forside = JSON.parse(lager.get("rusj.daglig")).tidsmaskinen;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }, { nr: R.dag().nr, vunnet: true, rekke: 1, res: "4/6" });
  assert.deepEqual(sendt.filter((h) => h !== "visning"), ["start", "start", "ferdig"]);
  // No second go: the button and #dagens open the result, and the round is the same.
  const ferdig = JSON.stringify(S.dag);
  def.handlinger.dagens(null, null, S);
  assert.equal(S.skjerm, "dagslutt");
  assert.equal(def.vedHash(S, "dagens"), "dagslutt");
  assert.equal(JSON.stringify(S.dag), ferdig);
  assert.equal(S.spill, vanlig);
  // Home: the day's score and «Del», never a new go.
  const hjem = def.skjermer.hjem.vis(S);
  assert.match(hjem, /✓ Dagens tidslinje: 4\/6/);
  assert.match(hjem, /data-h="del-dag"/);
  assert.doesNotMatch(hjem, /Fortsett dagens tidslinje|class="knapp stor" data-h="dagens"/);
  // A reload: the same result, the front page told again (unchanged).
  lager.set("rusj.tidsmaskinen.v1", JSON.stringify(S));
  const ny = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-10" });
  assert.equal(ny.S.dag.ferdig, true);
  assert.equal(ny.def.vedHash(ny.S, "dagens"), "dagslutt");
  assert.equal(JSON.parse(lager.get("rusj.daglig")).tidsmaskinen.res, "4/6");
});

test("Dagens tidslinje: a reload mid-round keeps the cards and the checks (no fresh start)", async () => {
  const lager = new Map();
  const a = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-11" });
  a.def.handlinger.dagens(null, null, a.S);
  await spillKort(a.def, a.S, false);
  await spillKort(a.def, a.S, true);
  a.S.dag.plass = luke(a.S.dag, true);
  await a.def.handlinger.sjekk(null, null, a.S); // checked, and the page is gone before «Neste kort»
  const for0 = JSON.parse(JSON.stringify(a.S.dag));
  assert.equal(JSON.parse(lager.get("rusj.daglig")).tidsmaskinen.pagar.tekst, "3/6");
  lager.set("rusj.tidsmaskinen.v1", JSON.stringify(a.S));
  const b = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-11" });
  assert.equal(b.S.skjerm, "dag");
  assert.deepEqual(j(b.S.dag), for0);
  assert.equal(b.def.vedHash(b.S, "dagens"), "dag");
  assert.deepEqual(j(b.S.dag.res), [false, true, true]);
  b.def.handlinger.neste(null, null, b.S);
  for (const r of [true, true, true]) await spillKort(b.def, b.S, r);
  assert.equal(b.S.daglig.dager["2026-12-11"].n, 5);
});

test("Dagens tidslinje: past midnight, the old round counts for its own day – and the button opens the new day's cards", async () => {
  const lager = new Map();
  const { S, def, R } = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-12" });
  def.handlinger.dagens(null, null, S);
  const gamle = S.dag.bunke.slice();
  for (const r of [true, true, true, true, true]) await spillKort(def, S, r);
  // Midnight strikes on the turn screen; the last card is placed after it.
  const ekte = R.dag;
  R.dag = (dato) => ekte(dato || new Date("2026-12-13T12:00:00Z"));
  await spillKort(def, S, false);
  assert.deepEqual(j(S.daglig.dager["2026-12-12"]), { n: 5, rad: "111110" });
  assert.equal(S.daglig.dager["2026-12-13"], undefined);
  const forside = JSON.parse(lager.get("rusj.daglig") || "{}").tidsmaskinen || {};
  assert.notEqual(forside.nr, R.dag().nr, "gårsdagens runde ble meldt som i dag");
  // Home offers the new day; the button opens new cards, never yesterday's.
  assert.match(def.skjermer.hjem.vis(S), /class="knapp stor" data-h="dagens"/);
  def.handlinger.dagens(null, null, S);
  assert.equal(S.skjerm, "dag");
  assert.equal(S.dag.dato, "2026-12-13");
  assert.deepEqual(j(S.dag.res), []);
  assert.notDeepEqual(j(S.dag.bunke), j(gamle));
  // An unfinished round from yesterday is gone on the next load, and home takes its place.
  await spillKort(def, S, true);
  R.gaTil("dag");
  lager.set("rusj.tidsmaskinen.v1", JSON.stringify(S));
  const neste = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-14" });
  assert.equal(neste.S.dag, null);
  assert.equal(neste.S.skjerm, "hjem");
  assert.equal(neste.def.vedHash(neste.S, "dagens"), "dag");
  assert.equal(neste.S.dag.dato, "2026-12-14");
});

test("Dagens tidslinje: the streak grows day by day and starts over after a skipped day", async () => {
  const lager = new Map();
  const spill = async (dag, riktige) => {
    const { S, def } = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag });
    def.handlinger.dagens(null, null, S);
    for (let i = 0; i < 6; i++) await spillKort(def, S, i < riktige);
    lager.set("rusj.tidsmaskinen.v1", JSON.stringify(S));
    return { S, def };
  };
  assert.equal((await spill("2026-12-10", 2)).S.daglig.rekke, 1);
  assert.equal((await spill("2026-12-11", 0)).S.daglig.rekke, 2, "en dag med 0 riktige teller også");
  let { S, def } = await spill("2026-12-12", 6);
  assert.equal(S.daglig.rekke, 3);
  assert.match(def.skjermer.dagslutt.vis(S), /Alle seks på riktig plass!.*3 dager på rad/s);
  ({ S } = await spill("2026-12-14", 3));
  assert.equal(S.daglig.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(S.daglig.beste, 3);
  assert.deepEqual(j(Object.keys(S.daglig.dager)), ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-14"]);
});

test("Dagens tidslinje: the share holds the score and a ✓/✗ per card – no event, no year, no name", async () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, def, R } = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-10" });
  let delt = null;
  R.del = (...x) => (delt = x);
  def.handlinger["del-dag"](null, null, S);
  assert.equal(delt, null, "deling før dagens tidslinje er spilt");
  def.handlinger.dagens(null, null, S);
  for (const r of [true, false, false, true, true, true]) await spillKort(def, S, r);
  def.handlinger["del-dag"](null, null, S);
  const [tittel, tekst, url, valg] = delt;
  assert.equal(tittel, "Tidsmaskinen – dagens tidslinje");
  assert.equal(tekst, "⏳ Tidsmaskinen · Dagens tidslinje 10.12 · 4/6 ✓✗✗✓✓✓. Klarer du flere?");
  assert.equal(url, "https://rusj.no/tidsmaskinen/#utfordring");
  assert.deepEqual(j(valg), { kort: { tittel: "Dagens tidslinje 10.12", linjer: ["4/6", "✓✗✗✓✓✓"] } });
  const alt = JSON.stringify(delt);
  assert.ok(!alt.includes("Testnavn"), "navnet er med i delingen");
  for (const i of [S.dag.anker, ...S.dag.bunke]) {
    assert.ok(!alt.includes(ALLE[i].t), `delingen røper kortet «${ALLE[i].t}»`);
    assert.ok(!new RegExp(`(^|\\D)${Math.abs(ALLE[i].a)}(\\D|$)`).test(alt), `delingen røper årstallet ${ALLE[i].a}`);
  }
});

test("Dagens tidslinje: a saved round survives new events in the data (the same cards, new places)", async () => {
  const lager = new Map();
  const a = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-15" });
  a.def.handlinger.dagens(null, null, a.S);
  await spillKort(a.def, a.S, true);
  const tekster = (S, D) => ({ anker: D[S.dag.anker].t, bunke: S.dag.bunke.map((i) => D[i].t), linje: S.dag.linjer[0].map((i) => D[i].t), kort: D[S.dag.kort].t });
  const for0 = tekster(a.S, ALLE);
  lager.set("rusj.tidsmaskinen.v1", JSON.stringify(a.S));
  // A new version of the page: ten events appended to the first file move every later index.
  const data = Object.fromEntries(Dag.KATER.map((kat) => [`hendelser-${kat}`, filerFor("data")[kat]]));
  data.kategorier = JSON.parse(readFileSync(join(SPILL, "data/kategorier.json"), "utf8"));
  data["hendelser-kultur"] = data["hendelser-kultur"].concat(Array.from({ length: 10 }, (_, i) => ({ k: "kultur", n: 3, a: 1700 + i, t: `Ny kulturhendelse ${i}` })));
  const alleNy = Dag.KATER.flatMap((kat) => data[`hendelser-${kat}`]);
  const b = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-15", vindu: { RUSJ_DATA: data } });
  assert.ok(b.S.dag, "runden ble kastet");
  assert.deepEqual(j(tekster(b.S, alleNy)), j(for0));
  assert.deepEqual(j(b.S.dag.res), [true]);
});

test("Dagens tidslinje: a broken save loads without the round, and the ordinary game is untouched", () => {
  const lager = new Map();
  lager.set(
    "rusj.tidsmaskinen.v1",
    JSON.stringify({ skjerm: "dag", antall: 3, oppsett: {}, spill: null, dag: { modus: "dagens", dato: "2026-12-10", anker: "x" }, daglig: { dager: { "2026-12-09": { n: 2, rad: "110000" }, tull: 1, "2026-12-08": { n: 9, rad: "111" } }, rekke: -1, beste: 2, sistNr: 20796 } }),
  );
  const { S } = side("tidsmaskinen", lager, { utenInn: ["dagslutt"], dag: "2026-12-10" });
  assert.equal(S.dag, null);
  assert.equal(S.skjerm, "hjem");
  assert.deepEqual(j(S.daglig), { dager: { "2026-12-09": { n: 2, rad: "110000" } }, rekke: 0, beste: 2, sistNr: 20796 });
  // A save from before the daily round existed.
  const gml = new Map();
  gml.set("rusj.tidsmaskinen.v1", JSON.stringify({ skjerm: "hjem", antall: 3, oppsett: { modus: "lag", lag: 3 }, spill: null }));
  const ny = side("tidsmaskinen", gml, { utenInn: ["dagslutt"], dag: "2026-12-10" });
  assert.equal(ny.S.oppsett.lag, 3);
  assert.equal(ny.S.dag, null);
  assert.deepEqual(j(ny.S.daglig), { dager: {}, rekke: 0, beste: 0, sistNr: 0 });
});
