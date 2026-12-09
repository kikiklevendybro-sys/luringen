// The arcade games' daily rounds and shares: Slangen's «Dagens bane», Bobla's «Dagens brett», and
// «Del rekorden» in Planeten and Maneten. The daily levels come from the date alone (each game's own
// generator, never Math.random), so the first days are locked here by hash: a change to a generator
// that moves them fails this test. The game pages run in node:vm (test/spillside.mjs) with a fixed
// date.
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
// Numbers over 999 have a narrow space in them (R.tall): written as a plain space here.
const mellom = (x) => JSON.parse(JSON.stringify(x).replace(/[\u00a0\u202f]/g, " "));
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

test("Slangen: past midnight, practice never starts the new day's counted go – not by a swipe, not by a button, not by «Start på nytt»", () => {
  const { S, window, def, R } = side("slangen", new Map(), { dag: "2026-12-08" });
  const G = window.Slangen.spill;
  G.nyDag(S);
  S.spill.poeng = 4;
  G.ferdigstill(S);
  // Practice, crash, swipe: the next practice run is on its way at once.
  R.gaTil("spill");
  G.nyDag(S);
  G.ferdigstill(S);
  S.spill.status = "over";
  G.nyRunde(S, "hoyre");
  assert.equal(S.spill.ovelse, true);
  assert.equal(S.spill.status, "spiller");
  // Midnight strikes during the next practice run; it crashes, a swipe follows.
  G.ferdigstill(S);
  S.spill.status = "over";
  const ekte = R.dag;
  R.dag = (dato) => ekte(dato || new Date("2026-12-09T12:00:00Z"));
  const ovelse = S.spill;
  G.nyRunde(S, "hoyre");
  assert.equal(S.skjerm, "hjem", "sveipet etter midnatt gikk ikke hjem");
  assert.equal(S.spill, ovelse, "sveipet etter midnatt startet en ny runde");
  assert.equal(S.daglig.dager["2026-12-09"], undefined);
  // The buttons from before midnight too: «Øv igjen» and «Øv på banen» go home.
  R.gaTil("slutt");
  def.handlinger.igjen(null, null, S);
  assert.equal(S.skjerm, "hjem");
  assert.equal(S.spill, ovelse);
  R.gaTil("dagens");
  def.handlinger.ov(null, null, S);
  assert.equal(S.skjerm, "hjem");
  assert.equal(S.spill, ovelse);
  // «Start på nytt» on the pause card of a practice run paused over midnight: home as well.
  R.gaTil("spill");
  S.spill.status = "pause";
  def.handlinger.ny(null, null, S);
  assert.equal(S.skjerm, "hjem");
  assert.equal(S.spill, ovelse);
  // From home, today's new level: the first go, waiting for its first swipe.
  def.handlinger.dagens(null, null, S);
  assert.equal(S.spill.dagens, "2026-12-09");
  assert.equal(S.spill.ovelse, false);
  assert.equal(S.spill.status, "klar");
});

test("Slangen and Bobla: the day's date in the game's own words, the same on every browser (no Intl)", () => {
  for (const [id, G] of [["slangen", "Slangen"], ["bobla", "Bobla"]]) {
    const { S, window, def } = side(id, new Map(), { dag: "2026-12-09" });
    const spill = window[G].spill;
    assert.match(def.skjermer.hjem.vis(S), /<small>des<\/small><b>9<\/b>.*Onsdag ·/s, id);
    spill.nyDag(S);
    if (id === "bobla") Object.assign(S.spill, { slutt: "vunnet", poeng: 900, skudd: 12 });
    spill.ferdigstill(S);
    assert.match(def.skjermer.dagens.vis(S), /onsdag 9\. desember/, id);
  }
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

// ---------- Bobla ----------

const BobleA = ren("bobla", "Bobla").Boble;
const BobleB = ren("bobla", "Bobla").Boble;
// A daily board as everyone gets it: the board and the first 20 bubbles (all kinds still there).
function bobleBrett(Boble, dato) {
  const b = Boble.dagBrett(dato);
  const f = Boble.farger(b);
  return { rader: b.rader, kuler: Array.from({ length: 20 }, (_, i) => Boble.dagKule(dato, i, f)) };
}
// A simple player: aim at the landing cell that pops the most; else the shot that lands highest.
function spillUt(Boble, sp, maks = 200) {
  let i = 0;
  while (!sp.slutt && i++ < maks) {
    let best = null;
    for (let v = -1.36; v <= 1.36; v += 0.04) {
      const ba = Boble.bane(sp.brett, v);
      const kopi = Boble.kopi(sp.brett);
      kopi.rader[ba.r][ba.c] = sp.kule;
      const kl = Boble.klynge(kopi, ba.r, ba.c).length;
      const verdi = (kl >= 3 ? 100 + kl : kl) - ba.r * 0.01;
      if (!best || verdi > best.verdi) best = { v, verdi };
    }
    Boble.skyt(sp, best.v);
  }
  return sp;
}

test("Bobla, dagens brett: the same board and bubble order for a date on every run – and a new one each day", () => {
  for (const d of ["2026-12-09", "2027-02-28", "2030-07-01"]) assert.deepEqual(j(bobleBrett(BobleA, d)), j(bobleBrett(BobleB, d)), d);
  const sett = new Set(dagerFra("2026-12-09", 120).map((d) => hash(bobleBrett(BobleA, d))));
  assert.equal(sett.size, 120);
  // A whole game with the same shots ends the same way on two phones.
  const a = spillUt(BobleA, BobleA.dagSpill("2026-12-09"));
  const b = spillUt(BobleB, BobleB.dagSpill("2026-12-09"));
  assert.deepEqual(j(a), j(b));
});

test("Bobla, dagens brett: the first days are locked (a published board never changes)", () => {
  const LAST = [
    ["2026-12-09", "92e8e7b162eeb316"],
    ["2026-12-10", "b131bd621cec738f"],
    ["2026-12-11", "7f2452cf82834421"],
    ["2026-12-12", "a80f42d2a41925c4"],
    ["2026-12-13", "5962a81f08be881d"],
    ["2026-12-14", "27d268de1c92d41b"],
    ["2026-12-15", "1b39755f9f1788fb"],
    ["2027-01-01", "1abccdb86f82fe48"],
    ["2027-06-15", "aea108a5669e77df"],
  ];
  for (const [d, h] of LAST) assert.equal(hash(bobleBrett(BobleA, d)), h, `brettet for ${d} er endret`);
});

test("Bobla, dagens brett: whole games are locked too – the spare colour when one is gone, and the order in a shot", () => {
  // Played to the end by the simple player. These days use both spare paths: a drawn colour no
  // longer on the board (dagKule picks among those left), and the bubble in hand swapped out
  // (two draws in one shot). A change to skyt or dagKule shows up here.
  const LAST = [
    ["2026-12-09", "6841b9d5ad64a2df"],
    ["2026-12-10", "8af2907273d96518"],
    ["2026-12-14", "672022eee0d3867c"],
  ];
  for (const [d, h] of LAST) {
    const sp = BobleA.dagSpill(d);
    let reserve = 0;
    let bytte = 0;
    let i = 0;
    while (!sp.slutt && i++ < 200) {
      const n0 = sp.kuleNr;
      spillUt(BobleA, sp, 1); // one shot
      if (sp.slutt) break;
      if (sp.neste !== BobleA.dagKule(d, n0)) reserve++;
      if (sp.kuleNr - n0 === 2) bytte++;
    }
    assert.ok(reserve > 0 && bytte > 0, `${d} bruker ikke begge reserveveiene`);
    assert.equal(hash(sp), h, `hele dagsspillet for ${d} er endret`);
  }
});

test("Bobla, dagens brett: every board of three years is fair, and the shots never use Math.random", () => {
  for (const d of dagerFra("2026-12-01", 3 * 365)) {
    const b = BobleA.dagBrett(d);
    assert.ok(BobleA.gyldigBrett(b), `${d}: ugyldig brett`);
    const f = BobleA.farger(b);
    assert.ok(f.length >= 3 && f.length <= BobleA.DAG_FARGER, `${d}: ${f.length} sorter`);
    assert.ok(BobleA.antall(b) >= 20, `${d}: bare ${BobleA.antall(b)} bobler`);
    assert.ok(BobleA.nederst(b) < BobleA.LINJE - 3, `${d}: starter for nær streken`);
    assert.ok(b.rader[0].filter(Boolean).length >= 4, `${d}: henger i for få bobler`);
    // The first two bubbles are kinds on the board.
    const sp = BobleA.dagSpill(d);
    assert.ok(f.includes(sp.kule) && f.includes(sp.neste), `${d}: første boble finnes ikke på brettet`);
  }
  // Played to the end with Math.random switched off: the daily order alone hands out the bubbles.
  const k = { window: {}, console };
  vm.createContext(k);
  vm.runInContext(readFileSync(join(ROT, "rusj/spill/bobla/spill.js"), "utf8"), k);
  vm.runInContext("Math.random = () => { throw new Error('Math.random'); }", k);
  const Boble = k.window.Bobla.Boble;
  let vunnet = 0;
  for (const d of dagerFra("2026-12-09", 40)) {
    const sp = spillUt(Boble, Boble.dagSpill(d));
    assert.ok(sp.slutt, `${d}: ble aldri ferdig`);
    if (sp.slutt === "vunnet") vunnet++;
  }
  assert.ok(vunnet >= 36, `bare ${vunnet} av 40 dagens brett klart av den enkle spilleren`);
});

test("Bobla: the first run of the day counts, the rest is practice; levels, stars and the endless record untouched", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, window, stat, def, R } = sideMedStat("bobla", lager, "2026-12-09");
  const G = window.Bobla.spill;
  const Boble = window.Bobla.Boble;
  Object.assign(S, { niva: 4, stjerner: { 1: 3, 2: 2, 3: 1 }, rekord: 2500, sist: { modus: "uendelig", poeng: 2500 } });
  G.nyttSpill(S, "brett", 4);
  S.spill.skudd = 2;
  S.spill.poeng = 60;
  // Today's board: the level waits beside it.
  assert.equal(def.vedHash(S, "dagens"), "spill");
  assert.equal(S.spill.modus, "dag");
  assert.equal(S.spill.ovelse, false);
  assert.equal(S.parkert.niva, 4);
  assert.equal(def.pagar(S), true);
  S.spill.brett = Boble.tomt();
  Object.assign(S.spill, { slutt: "vunnet", poeng: 1230, skudd: 14 });
  G.ferdigstill(S);
  assert.deepEqual(j(S.daglig.dager), { "2026-12-09": { vunnet: true, stjerner: 3, poeng: 1230, skudd: 14, falt: 0, igjen: 0 } });
  assert.equal(S.daglig.rekke, 1);
  assert.equal(S.daglig.rekord, 1230);
  assert.equal(S.spill.resultat.teller, true);
  assert.deepEqual(j({ niva: S.niva, stjerner: S.stjerner, rekord: S.rekord, sist: S.sist }), { niva: 4, stjerner: { 1: 3, 2: 2, 3: 1 }, rekord: 2500, sist: { modus: "uendelig", poeng: 2500 } });
  const forside = JSON.parse(lager.get("rusj.daglig")).bobla;
  assert.deepEqual(mellom({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }), { nr: R.dag().nr, vunnet: true, rekke: 1, res: "★★★ 1 230" });
  // Practice: a better run changes nothing but today's practice best.
  def.handlinger.ov(null, null, S);
  assert.equal(S.spill.ovelse, true);
  Object.assign(S.spill, { slutt: "vunnet", poeng: 4000, skudd: 9 });
  G.ferdigstill(S);
  assert.equal(S.daglig.dager["2026-12-09"].poeng, 1230);
  assert.equal(S.daglig.dager["2026-12-09"].ovelse, 4000);
  assert.equal(S.daglig.rekord, 1230);
  assert.equal(S.spill.resultat.teller, false);
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  // The level is still there to continue.
  def.handlinger.fortsett(null, null, S);
  assert.equal(S.spill.niva, 4);
  assert.equal(S.spill.poeng, 60);
  assert.deepEqual(stat, ["start", "start", "daglig:1", "ferdig", "start", "ferdig"]);
});

test("Bobla: past midnight, «Øv igjen» and «Øv på brettet» never open the new day's counted go", () => {
  const { S, window, def, R } = side("bobla", new Map(), { dag: "2026-12-09" });
  const G = window.Bobla.spill;
  G.nyDag(S);
  Object.assign(S.spill, { slutt: "tapt", poeng: 300 });
  G.ferdigstill(S);
  def.handlinger.ov(null, null, S);
  assert.equal(S.spill.ovelse, true);
  Object.assign(S.spill, { slutt: "tapt", poeng: 100 });
  G.ferdigstill(S);
  // The same day: «Øv igjen» is another practice run.
  def.handlinger.igjen(null, null, S);
  assert.equal(S.spill.ovelse, true);
  assert.equal(S.skjerm, "spill");
  Object.assign(S.spill, { slutt: "tapt", poeng: 50 });
  G.ferdigstill(S);
  const ovelse = S.spill;
  const ekte = R.dag;
  R.dag = (dato) => ekte(dato || new Date("2026-12-10T12:00:00Z"));
  R.gaTil("slutt");
  def.handlinger.igjen(null, null, S);
  assert.equal(S.skjerm, "hjem", "«Øv igjen» etter midnatt gikk ikke hjem");
  assert.equal(S.spill, ovelse);
  R.gaTil("dagens");
  def.handlinger.ov(null, null, S);
  assert.equal(S.skjerm, "hjem");
  assert.equal(S.spill, ovelse);
  assert.equal(S.daglig.dager["2026-12-10"], undefined);
  def.handlinger.dagens(null, null, S);
  assert.equal(S.spill.dagens, "2026-12-10");
  assert.equal(S.spill.ovelse, false);
});

test("Bobla: the streak counts boards cleared day after day; a board not cleared ends it", () => {
  const lager = new Map();
  const spill = (dag, vunnet) => {
    const { S, window } = side("bobla", lager, { dag });
    const G = window.Bobla.spill;
    G.nyDag(S);
    if (vunnet) S.spill.brett = window.Bobla.Boble.tomt();
    Object.assign(S.spill, { slutt: vunnet ? "vunnet" : "tapt", poeng: 300, skudd: 20 });
    G.ferdigstill(S);
    lager.set("rusj.bobla.v1", JSON.stringify(S));
    return S;
  };
  assert.equal(spill("2026-12-09", true).daglig.rekke, 1);
  assert.equal(spill("2026-12-10", true).daglig.rekke, 2);
  let S = spill("2026-12-11", false);
  assert.equal(S.daglig.rekke, 0, "et brett som ikke ble klart, nullstiller rekka");
  assert.ok(S.daglig.dager["2026-12-11"].igjen > 0);
  assert.equal(spill("2026-12-12", true).daglig.rekke, 1);
  S = spill("2026-12-14", true);
  assert.equal(S.daglig.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(S.daglig.beste, 2);
  const forside = JSON.parse(lager.get("rusj.daglig")).bobla;
  assert.equal(forside.rekke, 1);
});

test("Bobla: a save from before today's board loads, its game too; yesterday's board is dropped", () => {
  const Boble = ren("bobla", "Bobla").Boble;
  const lager = new Map();
  const gml = Boble.nyttSpill("brett", 3, 99);
  gml.skudd = 4;
  lager.set("rusj.bobla.v1", JSON.stringify({ skjerm: "spill", niva: 3, stjerner: { 1: 3, 2: 1 }, rekord: 800, sist: null, spill: gml }));
  const { S, def } = side("bobla", lager, { dag: "2026-12-09" });
  assert.equal(S.spill.niva, 3);
  assert.equal(S.spill.skudd, 4);
  assert.equal(S.parkert, null);
  assert.deepEqual(j(S.daglig), { dager: {}, rekke: 0, beste: 0, sistNr: 0, rekord: 0 });
  assert.equal(S.rekord, 800);
  assert.equal(def.pagar(S), true);
  // Yesterday's unfinished board is gone after midnight; the ordinary game is kept.
  const igar = Boble.dagSpill("2026-12-08");
  Object.assign(igar, { dagNr: 20795, ovelse: false, skudd: 3 });
  const lager2 = new Map();
  lager2.set("rusj.bobla.v1", JSON.stringify({ skjerm: "spill", niva: 3, stjerner: {}, rekord: 0, sist: null, spill: igar, parkert: gml, daglig: { dager: { "2026-12-07": { vunnet: true, stjerner: 2, poeng: 500, skudd: 30, igjen: 0 }, x: 1 }, rekke: 1, beste: 1, sistNr: 20794, rekord: 500 } }));
  const ny = side("bobla", lager2, { dag: "2026-12-09" });
  assert.equal(ny.S.spill.modus, "brett");
  assert.equal(ny.S.parkert, null);
  assert.equal(ny.S.skjerm, "spill");
  assert.deepEqual(Object.keys(ny.S.daglig.dager), ["2026-12-07"]);
  assert.equal(ny.def.vedHash(ny.S, "dagens"), "spill");
  assert.equal(ny.S.spill.dagens, "2026-12-09");
  assert.equal(ny.S.parkert.niva, 3);
});

test("Bobla: the daily share holds results only, with the challenge link", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, window } = side("bobla", lager, { dag: "2026-12-09" });
  const G = window.Bobla.spill;
  assert.equal(G.dagDeling(S, "2026-12-09"), null);
  G.nyDag(S);
  S.spill.brett.tak = 2;
  for (const rad of S.spill.brett.rader) rad.fill(0);
  Object.assign(S.spill, { slutt: "vunnet", poeng: 1230, skudd: 14 });
  G.ferdigstill(S);
  let d = mellom(G.dagDeling(S, "2026-12-09"));
  assert.equal(d.tekst, "🫧 Bobla · Dagens brett 9.12 · ★★☆ · 1 230 poeng · 14 skudd. Klarer du det bedre?");
  assert.equal(d.url, "https://rusj.no/bobla/#utfordring");
  assert.deepEqual(j(d.kort), { tittel: "Dagens brett 9.12", linjer: ["★★☆", "1 230 poeng", "14 skudd"] });
  assert.ok(!JSON.stringify(d).includes("Testnavn"));
  // A board not cleared: the points and the bubbles left.
  const tapt = side("bobla", new Map(), { dag: "2026-12-10" });
  tapt.window.Bobla.spill.nyDag(tapt.S);
  Object.assign(tapt.S.spill, { slutt: "tapt", poeng: 340, skudd: 30 });
  tapt.window.Bobla.spill.ferdigstill(tapt.S);
  d = tapt.window.Bobla.spill.dagDeling(tapt.S, "2026-12-10");
  const igjen = tapt.S.daglig.dager["2026-12-10"].igjen;
  assert.equal(d.tekst, `🫧 Bobla · Dagens brett 10.12 · 340 poeng · ${igjen} bobler igjen. Klarer du det bedre?`);
  assert.equal(JSON.parse(tapt.lager.get("rusj.daglig")).bobla.res, "340 poeng");
});

// ---------- Planeten and Maneten: «Del rekorden» ----------

test("Planeten: «Del rekorden» shares the best score with a card – no name, nothing in the address", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  // A save from before the share (the state is unchanged) loads as it was.
  lager.set("rusj.planeten.v1", JSON.stringify({ skjerm: "hjem", rekord: 12340, storst: 8, sist: { poeng: 900, storst: 5 }, spilt: 7, spill: null }));
  const { S, def, window } = side("planeten", lager);
  const { Fys } = window.Planeten;
  const G = window.Planeten.spill;
  assert.deepEqual([S.rekord, S.storst, S.spilt], [12340, 8, 7]);
  const d = mellom(G.rekordDeling(S));
  assert.equal(d.tekst, `🪐 Planeten · Min rekord: 12 340 poeng · Største planet hittil: ${Fys.NAVN[8]}. Klarer du å slå den?`);
  assert.equal(d.url, "https://rusj.no/planeten/");
  assert.deepEqual(d.kort, { tittel: "Min rekord", linjer: ["12 340 poeng", `Største planet hittil: ${Fys.NAVN[8]}`] });
  assert.ok(!JSON.stringify(d).includes("Testnavn"));
  // Home: the link only when there is a record.
  assert.match(def.skjermer.hjem.vis(S), /data-h="del-rekord"/);
  assert.doesNotMatch(def.skjermer.hjem.vis({ ...S, rekord: 0, spilt: 0, sist: null }), /data-h="del-rekord"/);
  // The result screen: a new record shares as «Del rekorden» (its own largest planet); another run
  // as «Del resultatet», with the record one tap away.
  const ny = { poeng: 15000, storst: 9, slatt: 3, soler: 0, gml: 12340, nyRekord: true, forste: false, nyPlanet: true };
  S.rekord = 15000;
  S.spill = { st: { poeng: 15000, storst: 9 }, ferdig: true, status: "over", resultat: ny };
  assert.match(def.skjermer.slutt.vis(S), /data-h="del"[^>]*>Del rekorden</);
  assert.equal(mellom(G.rundeDeling(S, ny)).tekst, `🪐 Planeten · Min rekord: 15 000 poeng · Største planet: ${Fys.NAVN[9]}. Klarer du å slå den?`);
  const vanlig = { poeng: 800, storst: 4, gml: 15000, nyRekord: false, forste: false };
  S.spill = { st: { poeng: 800, storst: 4 }, ferdig: true, status: "over", resultat: vanlig };
  const html = def.skjermer.slutt.vis(S);
  assert.match(html, /data-h="del"[^>]*>Del resultatet</);
  assert.match(html, /data-h="del-rekord"/);
  assert.equal(G.rundeDeling(S, vanlig).tekst, `🪐 Planeten · 800 poeng · Største planet: ${Fys.NAVN[4]}. Klarer du å lage sola?`);
});

test("Maneten: «Del rekorden» shares the longest swim with a card – no name, nothing in the address", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  lager.set("rusj.maneten.v1", JSON.stringify({ skjerm: "hjem", rekord: 1412, perler: 80, sist: { meter: 300, perler: 4 }, spilt: 9, spill: null }));
  const { S, def, window } = side("maneten", lager);
  const G = window.Maneten.spill;
  assert.deepEqual([S.rekord, S.perler, S.spilt], [1412, 80, 9]);
  const d = mellom(G.rekordDeling(S));
  assert.equal(d.tekst, "🪼 Maneten · Min rekord: 1 412 m. Hvor langt kommer du?");
  assert.equal(d.url, "https://rusj.no/maneten/");
  assert.deepEqual(d.kort, { tittel: "Min rekord", linjer: ["1 412 m"] });
  assert.ok(!JSON.stringify(d).includes("Testnavn"));
  assert.match(def.skjermer.hjem.vis(S), /data-h="del-rekord"/);
  assert.doesNotMatch(def.skjermer.hjem.vis({ ...S, rekord: 0, spilt: 0, sist: null, perler: 0 }), /data-h="del-rekord"/);
  const ny = { meter: 1500, perler: 12, hva: "stein", gml: 1412, nyRekord: true, forste: false };
  S.rekord = 1500;
  S.spill = { st: { d: 0, perler: 12 }, ferdig: true, status: "over", resultat: ny };
  assert.match(def.skjermer.slutt.vis(S), /data-h="del"[^>]*>Del rekorden</);
  assert.deepEqual(mellom(G.rundeDeling(S, ny)), { tittel: "Maneten", tekst: "🪼 Maneten · Min rekord: 1 500 m · 12 perler. Hvor langt kommer du?", url: "https://rusj.no/maneten/", kort: { tittel: "Min rekord", linjer: ["1 500 m", "12 perler"] } });
  const vanlig = { meter: 200, perler: 3, hva: "vegg", gml: 1500, nyRekord: false, forste: false };
  S.spill = { st: { d: 0, perler: 3 }, ferdig: true, status: "over", resultat: vanlig };
  const html = def.skjermer.slutt.vis(S);
  assert.match(html, /data-h="del"[^>]*>Del resultatet</);
  assert.match(html, /data-h="del-rekord"/);
});
