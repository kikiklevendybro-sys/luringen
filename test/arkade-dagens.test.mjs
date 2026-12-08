// The arcade games' daily rounds and shares: Slangen's «Dagens bane». The levels come from the
// date alone (the game's own generator, never Math.random), so the first days are locked here by
// hash: a change to the generator that moves them fails this test. The game pages run in node:vm
// (test/spillside.mjs) with a fixed date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { side } from "./spillside.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const j = (x) => JSON.parse(JSON.stringify(x));
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
// The pure part of a game's script, loaded without the kit (a fresh context each time).
function ren(id, navn) {
  const k = { window: {}, console };
  vm.createContext(k);
  vm.runInContext(readFileSync(join(ROT, `rusj/spill/${id}/spill.js`), "utf8"), k);
  return k.window[navn];
}
const dagerFra = (start, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));
// A page with a statistics sender that writes down what it is handed.
function sideMedStat(id, lager, dag) {
  const stat = [];
  const s = side(id, lager, { dag, vindu: { RusjStat: { hendelse: (n) => stat.push(n), daglig: (antall) => stat.push(`daglig:${antall}`) } } });
  return { ...s, stat };
}

// ---------- Slangen ----------

const BaneA = ren("slangen", "Slangen").Bane;
const BaneB = ren("slangen", "Slangen").Bane;
const START = [[6, 8], [5, 8], [4, 8]];
// A level as the board shows it: the stones and the first 12 fruits (the snake on its start cells).
function slangeBane(Bane, dato) {
  const h = Bane.hinder(dato);
  const s = new Set(h.map(([x, y]) => y * Bane.B + x));
  const start = new Set(START.map(([x, y]) => y * Bane.B + x));
  const mat = [];
  for (let i = 0; i < 12; i++) mat.push(Bane.mat(dato, i, (x, y) => !s.has(y * Bane.B + x) && !start.has(y * Bane.B + x), i === 0));
  return { h, mat };
}

test("Slangen, dagens bane: the same level for a date on every run – and a new one each day", () => {
  for (const d of ["2026-12-08", "2027-02-28", "2030-07-01"]) assert.deepEqual(j(slangeBane(BaneA, d)), j(slangeBane(BaneB, d)), d);
  const sett = new Set(dagerFra("2026-12-08", 120).map((d) => hash(slangeBane(BaneA, d).h)));
  assert.ok(sett.size >= 119, `bare ${sett.size} ulike baner på 120 dager`);
  assert.notDeepEqual(j(slangeBane(BaneA, "2026-12-08")), j(slangeBane(BaneA, "2026-12-09")));
});

test("Slangen, dagens bane: the first days are locked (a published level never changes)", () => {
  const LAST = [
    ["2026-12-08", "b06fde075c6a12a3"],
    ["2026-12-09", "3d02959687fe7eea"],
    ["2026-12-10", "39c74f4c6f4f3b38"],
    ["2026-12-11", "f7c51ee6796703b1"],
    ["2026-12-12", "3085a8d536729e10"],
    ["2026-12-13", "7a421daf9fdb28f3"],
    ["2026-12-14", "1dc4527ad54569e1"],
    ["2027-01-01", "690c512e125f8a26"],
    ["2027-06-15", "a6a30031d615263d"],
  ];
  for (const [d, h] of LAST) assert.equal(hash(slangeBane(BaneA, d)), h, `banen for ${d} er endret`);
});

test("Slangen, dagens bane: every level of three years is fair to play", () => {
  const { B, H } = BaneA;
  for (const d of dagerFra("2026-12-01", 3 * 365)) {
    const h = BaneA.hinder(d);
    const s = new Set(h.map(([x, y]) => y * B + x));
    assert.ok(h.length >= 6 && h.length <= 60, `${d}: ${h.length} steiner`);
    assert.equal(s.size, h.length, `${d}: to steiner på samme rute`);
    for (const [x, y] of h) {
      assert.ok(x >= 1 && x <= B - 2 && y >= 1 && y <= H - 2, `${d}: stein på kanten (${x},${y})`);
      assert.ok(!BaneA.apentStart(x, y), `${d}: stein der slangen starter (${x},${y})`);
    }
    // All free cells hang together (no closed pocket), and fruit never lands on a stone.
    const fri = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) if (!s.has(y * B + x)) fri.push(y * B + x);
    const sett = new Set([fri[0]]);
    const ko = [fri[0]];
    while (ko.length) {
      const c = ko.pop();
      const x = c % B;
      const y = (c - x) / B;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= B || ny >= H || s.has(ny * B + nx) || sett.has(ny * B + nx)) continue;
        sett.add(ny * B + nx);
        ko.push(ny * B + nx);
      }
    }
    assert.equal(sett.size, fri.length, `${d}: en lukket lomme på brettet`);
    const { mat } = slangeBane(BaneA, d);
    assert.ok(mat[0].y < 7, `${d}: den første frukten er ikke i øvre del`);
    for (const m of mat) assert.ok(m && !s.has(m.y * B + m.x) && m.t >= 0 && m.t <= 3, `${d}: frukt på en stein`);
  }
});

test("Slangen: the first run of the day counts, the rest is practice; its best is apart from the records", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, window, stat, def, R } = sideMedStat("slangen", lager, "2026-12-08");
  const G = window.Slangen.spill;
  // An ordinary game first, with a record of its own.
  S.rekorder["rolig-vegg"] = 12;
  G.nyttSpill(S);
  S.spill.poeng = 3;
  // Today's level: the ordinary game waits beside it.
  G.nyDag(S);
  assert.equal(S.spill.dagens, "2026-12-08");
  assert.equal(S.spill.ovelse, false);
  assert.equal(S.spill.fart, "normal");
  assert.equal(S.parkert.poeng, 3);
  S.spill.poeng = 9;
  S.spill.kropp = [[3, 3], [2, 3], [1, 3]];
  G.ferdigstill(S);
  assert.deepEqual(j(S.daglig.dager), { "2026-12-08": { poeng: 9, lengde: 3 } });
  assert.equal(S.daglig.rekke, 1);
  assert.equal(S.daglig.rekord, 9);
  assert.equal(S.spill.resultat.teller, true);
  assert.deepEqual(j(S.rekorder), { "rolig-vegg": 12 }, "dagens bane rørte de vanlige rekordene");
  // The front page knows (the kit's own key).
  const forside = JSON.parse(lager.get("rusj.daglig")).slangen;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }, { nr: R.dag().nr, vunnet: true, rekke: 1, res: "9 poeng" });
  // Practice: a better run changes nothing but today's practice best.
  G.nyDag(S);
  assert.equal(S.spill.ovelse, true);
  S.spill.poeng = 30;
  G.ferdigstill(S);
  assert.equal(S.daglig.dager["2026-12-08"].poeng, 9);
  assert.equal(S.daglig.dager["2026-12-08"].ovelse, 30);
  assert.equal(S.daglig.rekord, 9, "øvingen ble dagens rekord");
  assert.equal(S.spill.resultat.teller, false);
  // An ordinary run never touches the daily best.
  G.bytt(S, false);
  S.spill.poeng = 15;
  G.ferdigstill(S);
  assert.equal(S.rekorder["rolig-vegg"], 15);
  assert.equal(S.daglig.rekord, 9);
  // Statistics: start and ferdig (no fields leave the phone), and the daily once.
  assert.deepEqual(stat, ["start", "start", "daglig:1", "ferdig", "start", "ferdig", "ferdig"]);
  // #dagens after the day's run: the day's result.
  assert.equal(def.vedHash(S, "dagens"), "dagens");
});

test("Slangen: the streak grows day by day and starts over after a skipped day", () => {
  const lager = new Map();
  const spill = (dag, poeng) => {
    const { S, window } = side("slangen", lager, { dag });
    const G = window.Slangen.spill;
    G.nyDag(S);
    S.spill.poeng = poeng;
    G.ferdigstill(S);
    lager.set("rusj.slangen.v1", JSON.stringify(S));
    return S;
  };
  assert.equal(spill("2026-12-08", 4).daglig.rekke, 1);
  assert.equal(spill("2026-12-09", 2).daglig.rekke, 2);
  let S = spill("2026-12-10", 11);
  assert.equal(S.daglig.rekke, 3);
  assert.equal(S.daglig.rekord, 11);
  S = spill("2026-12-12", 5);
  assert.equal(S.daglig.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(S.daglig.beste, 3);
  assert.equal(S.daglig.rekord, 11);
  assert.deepEqual(Object.keys(S.daglig.dager), ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-12"]);
  // The next morning: yesterday's run is in the log, the screen offers today's new level.
  const neste = side("slangen", lager, { dag: "2026-12-13" });
  assert.equal(neste.def.vedHash(neste.S, "dagens"), "spill");
  assert.equal(neste.S.spill.dagens, "2026-12-13");
  assert.equal(neste.S.spill.ovelse, false);
});

test("Slangen: a save from before today's level loads, its game and records too", () => {
  const lager = new Map();
  lager.set(
    "rusj.slangen.v1",
    JSON.stringify({ skjerm: "spill", oppsett: { fart: "rask", vegger: false }, rekorder: { "rask-fri": 9, "rolig-vegg": 4 }, spill: { fart: "rask", vegger: false, kropp: [[6, 8], [5, 8], [4, 8]], retning: "hoyre", ko: [], mat: { x: 2, y: 2, t: 0 }, poeng: 4, fro: 7, status: "spiller", tid: 5000, ferdig: false, resultat: null } }),
  );
  const { S, def } = side("slangen", lager, { dag: "2026-12-08" });
  assert.equal(S.spill.poeng, 4);
  assert.equal(S.spill.status, "pause");
  assert.equal(S.parkert, null);
  assert.deepEqual(j(S.rekorder), { "rask-fri": 9, "rolig-vegg": 4 });
  assert.deepEqual(j(S.daglig), { dager: {}, rekke: 0, beste: 0, sistNr: 0, rekord: 0 });
  assert.equal(def.pagar(S), true);
  // Yesterday's unfinished level is gone after midnight; the ordinary game is kept.
  const gml = new Map();
  gml.set(
    "rusj.slangen.v1",
    JSON.stringify({
      skjerm: "spill",
      oppsett: { fart: "rolig", vegger: true },
      rekorder: {},
      spill: { fart: "normal", vegger: true, kropp: [[6, 8], [5, 8], [4, 8]], retning: "hoyre", ko: [], mat: null, poeng: 2, fro: 0, status: "pause", tid: 0, ferdig: false, resultat: null, dagens: "2026-12-07", dagNr: 20429, matNr: 3, ovelse: false },
      parkert: { fart: "rolig", vegger: true, kropp: [[6, 8], [5, 8], [4, 8]], retning: "hoyre", ko: [], mat: null, poeng: 6, fro: 0, status: "pause", tid: 0, ferdig: false, resultat: null },
      daglig: { dager: { "2026-12-06": { poeng: 3, lengde: 6 }, tull: 1, "2026-12-05": { poeng: "x" } }, rekke: 1, beste: 1, sistNr: 20428, rekord: 3 },
    }),
  );
  const ny = side("slangen", gml, { dag: "2026-12-08" });
  assert.equal(ny.S.spill.poeng, 6);
  assert.equal(ny.S.spill.dagens, undefined);
  assert.equal(ny.S.parkert, null);
  assert.equal(ny.S.skjerm, "spill");
  assert.deepEqual(Object.keys(ny.S.daglig.dager), ["2026-12-06"]);
});

test("Slangen: the shares hold results only – no name, no board; the challenge link on the daily only", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, window } = side("slangen", lager, { dag: "2026-12-08" });
  const G = window.Slangen.spill;
  assert.equal(G.dagDeling(S, "2026-12-08"), null, "deling før dagens bane er spilt");
  G.nyDag(S);
  S.spill.poeng = 7;
  S.spill.kropp = Array.from({ length: 10 }, (_, i) => [10 - i, 2]);
  G.ferdigstill(S);
  const d = G.dagDeling(S, "2026-12-08");
  assert.equal(d.tekst, "🐍 Slangen · Dagens bane 8.12 · 7 poeng · 10 ledd lang. Klarer du flere på dagens bane?");
  assert.equal(d.url, "https://rusj.no/slangen/#utfordring");
  assert.deepEqual(j(d.kort), { tittel: "Dagens bane 8.12", linjer: ["7 poeng", "10 ledd lang"] });
  // An ordinary record: «Del rekorden», the game's address with nothing after it.
  S.rekorder["rolig-vegg"] = 5;
  G.nyttSpill(S);
  S.spill.poeng = 8;
  G.ferdigstill(S);
  const r = G.rundeDeling(S, S.spill);
  assert.equal(r.rekord, true);
  assert.equal(r.tekst, "🐍 Slangen · Ny rekord: 8 poeng (rolig · med vegger). Klarer du flere?");
  assert.equal(r.url, "https://rusj.no/slangen/");
  assert.deepEqual(j(r.kort), { tittel: "Min rekord", linjer: ["8 poeng", "Ny rekord!", "Rolig · med vegger"] });
  for (const x of [d, r]) assert.ok(!JSON.stringify(x).includes("Testnavn"));
  // A practice run on today's level has no share of its own.
  G.nyDag(S);
  S.spill.poeng = 3;
  G.ferdigstill(S);
  assert.equal(G.rundeDeling(S, S.spill), null);
});
