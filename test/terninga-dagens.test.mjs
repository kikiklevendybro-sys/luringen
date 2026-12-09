// Terninga's «Dagens Yatzy»: one player, ordinary Yatzy, and every throw of the day from the date
// alone (dagKast: date + turn + throw + the die's place), so a die thrown again in place i of turn t,
// throw r shows the same number whatever was held. The first 30 days are locked by hash: a change
// to the generator that moves a day fails here. Then the game around it in node:vm
// (test/spillside.mjs) with a fixed date: the ordinary game waits beside it, one counted game a
// day, the log and streak, the front page, midnight, old saves and the share.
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
const dagerFra = (start, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));
// The pure part of the script, loaded without the kit (a fresh context each time).
function ren() {
  const k = { window: {}, console };
  vm.createContext(k);
  vm.runInContext(readFileSync(join(ROT, "rusj/spill/terninga/spill.js"), "utf8"), k);
  return k.window.RusjTerninga;
}
const A = ren();
const B = ren();
// A whole day: the three throws of all 15 turns.
const heleDagen = (Y, dato) => Array.from({ length: 15 }, (_, t) => [1, 2, 3].map((k) => Y.dagKast(dato, t, k)));

test("Dagens Yatzy: the same dice for a date on every run – and new ones each day", () => {
  for (const d of ["2026-12-10", "2027-02-28", "2030-07-01"]) assert.deepEqual(j(heleDagen(A, d)), j(heleDagen(B, d)), d);
  const dager = dagerFra("2026-12-10", 365);
  assert.equal(new Set(dager.map((d) => hash(heleDagen(A, d)))).size, 365);
  // Every throw is five dice 1–6; throws of a day differ from each other and from the next day.
  for (const d of dager.slice(0, 40)) for (const tur of heleDagen(A, d)) for (const kast of tur) assert.ok(kast.length === 5 && kast.every((v) => Number.isInteger(v) && v >= 1 && v <= 6), `${d}: ${kast}`);
  assert.notDeepEqual(j(A.dagKast("2026-12-10", 0, 1)), j(A.dagKast("2026-12-10", 0, 2)));
  assert.notDeepEqual(j(A.dagKast("2026-12-10", 0, 1)), j(A.dagKast("2026-12-11", 0, 1)));
  // Fair dice: over three years every face and every place is close to 1/6.
  const tell = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0, 0, 0]);
  let n = 0;
  for (const d of dagerFra("2026-12-10", 3 * 365))
    for (const tur of heleDagen(A, d))
      for (const kast of tur) {
        kast.forEach((v, i) => tell[i][v]++);
        n++;
      }
  for (const plass of tell) for (let f = 1; f <= 6; f++) assert.ok(Math.abs(plass[f] / n - 1 / 6) < 0.01, `flate ${f}: ${plass[f] / n}`);
});

test("Dagens Yatzy: the first 30 days are locked (a day that was played never changes)", () => {
  const LAST = [
    ["2026-12-10", "a52cc264c6bf88e9"],
    ["2026-12-11", "ce59a62624d3affe"],
    ["2026-12-12", "c88102ead64151c3"],
    ["2026-12-13", "1f043b308958a2c0"],
    ["2026-12-14", "9459efaab27d549c"],
    ["2026-12-15", "0d862936ade8f5e5"],
    ["2026-12-16", "d86a12870bbc5087"],
    ["2026-12-17", "7b75c9f1531b73b3"],
    ["2026-12-18", "ef554172364026c6"],
    ["2026-12-19", "dca247c90963fa02"],
    ["2026-12-20", "8aaaf45d0359a7cf"],
    ["2026-12-21", "e7d2caf935199757"],
    ["2026-12-22", "195c1cacb2e30b26"],
    ["2026-12-23", "8f1a2893dfa71f48"],
    ["2026-12-24", "f680930ae29cc27c"],
    ["2026-12-25", "624e71ef7ae690e7"],
    ["2026-12-26", "b3aacebedda9528e"],
    ["2026-12-27", "560ca15a0f4cfc75"],
    ["2026-12-28", "2bd9e550a69d581d"],
    ["2026-12-29", "0ea426fd735be6f4"],
    ["2026-12-30", "f764b6f8110fe256"],
    ["2026-12-31", "97ec05daeb8a3bb3"],
    ["2027-01-01", "53d498209f5e9852"],
    ["2027-01-02", "55cd7717aebeba3b"],
    ["2027-01-03", "9bcb82ff64758a89"],
    ["2027-01-04", "827df0d92d5edb80"],
    ["2027-01-05", "67746b97fc7f287c"],
    ["2027-01-06", "c3a09c75fb5b16d3"],
    ["2027-01-07", "00e84bb9ec1c743b"],
    ["2027-01-08", "447349d7ec97c5fb"],
  ];
  for (const [d, h] of LAST) assert.equal(hash(heleDagen(A, d)), h, `terningene for ${d} er endret`);
  // And two throws in plain numbers, so a change shows what moved.
  assert.deepEqual(j(A.dagKast("2026-12-10", 0, 1)), [1, 6, 6, 4, 1]);
  assert.deepEqual(j(A.dagKast("2026-12-10", 14, 3)), [2, 5, 3, 1, 3]);
  assert.equal(A.DAG_VARIANT, "vanlig");
});

// Fills the open box that scores most (or the first open one) – a plain player for the tests.
function fyll(Y, sp) {
  const kort = sp.kort[0];
  const apne = Y.VARIANTER.vanlig.alle.filter((k) => kort[k] == null);
  const kat = apne.reduce((a, b) => (Y.poeng(b, sp.terninger) > Y.poeng(a, sp.terninger) ? b : a), apne[0]);
  kort[kat] = Y.poeng(kat, sp.terninger);
  sp.kast = 0;
  sp.holdt = sp.holdt.map(() => false);
  return kat;
}

test("Dagens Yatzy: a die thrown in place i of a turn's throw shows the day's number, whatever was held", () => {
  const { S, window } = side("terninga", new Map(), { dag: "2026-12-10" });
  const Y = window.RusjTerninga;
  const G = Y.spill;
  G.nyDag(S);
  const sp = S.spill;
  assert.equal(sp.dagens, "2026-12-10");
  assert.equal(sp.variant, "vanlig");
  assert.equal(sp.antall, 1);
  // First throw: all five from throw 1 of turn 0.
  assert.deepEqual(j(G.rull(sp)), [0, 1, 2, 3, 4]);
  assert.deepEqual(j(sp.terninger), j(Y.dagKast("2026-12-10", 0, 1)));
  // Hold places 0 and 3, throw again: the others take throw 2's numbers in their own places.
  sp.holdt = [true, false, false, true, false];
  const for1 = sp.terninger.slice();
  assert.deepEqual(j(G.rull(sp)), [1, 2, 4]);
  const k2 = Y.dagKast("2026-12-10", 0, 2);
  assert.deepEqual(j(sp.terninger), [for1[0], k2[1], k2[2], for1[3], k2[4]]);
  // A second player who held other dice gets the same number in each place that was thrown.
  const { S: S2, window: w2 } = side("terninga", new Map(), { dag: "2026-12-10" });
  w2.RusjTerninga.spill.nyDag(S2);
  const sp2 = S2.spill;
  w2.RusjTerninga.spill.rull(sp2);
  sp2.holdt = [false, true, true, false, false];
  w2.RusjTerninga.spill.rull(sp2);
  assert.deepEqual(j(sp2.terninger), [k2[0], for1[1], for1[2], k2[3], k2[4]]);
  // Throw 3, then a box: the next turn starts from turn 1's throws.
  sp.holdt = [false, false, false, false, false];
  G.rull(sp);
  assert.deepEqual(j(sp.terninger), j(Y.dagKast("2026-12-10", 0, 3)));
  assert.equal(sp.kast, 3);
  fyll(Y, sp);
  G.rull(sp);
  assert.deepEqual(j(sp.terninger), j(Y.dagKast("2026-12-10", 1, 1)));
  // An ordinary game never uses the day's numbers (real random dice).
  const vanlig = Y.dagKast("2026-12-10", 0, 1).join();
  let like = 0;
  for (let i = 0; i < 20; i++) {
    const o = { variant: "vanlig", antall: 1, kort: [{}], spart: [0], tur: 0, terninger: [1, 1, 1, 1, 1], vri: [0, 0, 0, 0, 0], holdt: [false, false, false, false, false], kast: 0 };
    G.rull(o);
    if (o.terninger.join() === vanlig) like++;
  }
  assert.ok(like < 3, "et vanlig spill fikk dagens terninger");
});

// Plays today's Yatzy to a full pad: throw once, fill the best box, fifteen times.
function spillDagen(Y, S) {
  const sp = S.spill;
  for (let t = 0; t < 15; t++) {
    Y.spill.rull(sp);
    fyll(Y, sp);
  }
  return sp;
}

test("Dagens Yatzy: one counted game a day beside the ordinary game; the log, the front page and the records", async () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const stat = [];
  const { S, window, def, R } = side("terninga", lager, { dag: "2026-12-10", utenInn: ["dagens", "hjem"], vindu: { RusjStat: { hendelse: (n) => stat.push(n), daglig: (antall) => stat.push(`daglig:${antall}`) } } });
  const Y = window.RusjTerninga;
  const H = def.handlinger;
  // An ordinary two-player game, under way.
  S.antall = 2;
  H.start(null, null, S);
  const vanlig = S.spill;
  assert.equal(vanlig.antall, 2);
  Y.spill.rull(vanlig);
  fyll(Y, vanlig);
  assert.equal(def.pagar(S), true);
  // #dagens: today's Yatzy on screen, the ordinary game waits beside it.
  assert.equal(def.vedHash(S, "dagens"), "spill");
  assert.equal(S.spill.dagens, "2026-12-10");
  assert.equal(S.parkert, vanlig);
  // «Fortsett» on home goes back to the ordinary game; «Dagens Yatzy» to today's again.
  H.fortsett(null, null, S);
  assert.equal(S.spill, vanlig);
  H.dagens(null, null, S);
  assert.equal(S.skjerm, "spill");
  assert.ok(S.spill.dagens);
  const sp = spillDagen(Y, S);
  const total = Y.summer("vanlig", sp.kort[0]).total;
  // «Se resultatet» on the full pad: the day's result, the log, the streak.
  H.kaaring(null, null, S);
  assert.equal(S.skjerm, "dagens");
  const e = S.daglig.dager["2026-12-10"];
  assert.equal(e.poeng, total);
  assert.equal(e.full, true);
  assert.equal(e.bonus, Y.summer("vanlig", sp.kort[0]).bonus > 0);
  assert.equal(S.daglig.rekke, 1);
  assert.equal(S.daglig.rekord, total);
  assert.deepEqual(j(S.rekord), {}, "dagens Yatzy rørte rekordene på mobilen");
  // The front page knows (the kit's own key).
  const forside = JSON.parse(lager.get("rusj.daglig")).terninga;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }, { nr: R.dag().nr, vunnet: true, rekke: 1, res: `${total} poeng` });
  // No second try today: #dagens and the button open the result.
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  H.dagens(null, null, S);
  assert.equal(S.skjerm, "dagens");
  assert.equal(S.spill.ferdig, true);
  // The ordinary game is untouched and still waits.
  H.fortsett(null, null, S);
  assert.equal(S.spill, vanlig);
  assert.equal(Object.keys(vanlig.kort[0]).length, 1);
  // Home: the result, «Del» and the countdown instead of a new try.
  const hjem = def.skjermer.hjem.vis(S);
  assert.match(hjem, /data-h="del-dag"/);
  assert.match(hjem, /tg-nedtelling/);
  assert.match(hjem, new RegExp(`Dagens Yatzy: ${total} poeng`));
  assert.ok(!/<button class="knapp stor" data-h="dagens"/.test(hjem), "hjem tilbyr et nytt forsøk");
  // A new ordinary game replaces only the ordinary one.
  await H.nytt(null, null, S);
  assert.equal(S.skjerm, "oppsett");
  H.start(null, null, S);
  assert.notEqual(S.spill, vanlig);
  assert.ok(S.parkert && S.parkert.dagens === "2026-12-10" && S.parkert.ferdig);
  // Statistics: start/ferdig as the game already counts, the daily once.
  assert.deepEqual(stat, ["start", "start", "daglig:1", "ferdig", "start"]);
});

test("Dagens Yatzy: «Avslutt» with points makes them the day's result; with none the game just waits", async () => {
  const { S, window, def } = side("terninga", new Map(), { dag: "2026-12-10", utenInn: ["dagens", "hjem"] });
  const Y = window.RusjTerninga;
  const H = def.handlinger;
  H.dagens(null, null, S);
  Y.spill.rull(S.spill);
  const forst = S.spill;
  await H.avslutt(null, null, S);
  assert.equal(S.skjerm, "hjem");
  assert.equal(S.daglig.dager["2026-12-10"], undefined);
  assert.equal(def.pagar(S), true, "et påbegynt dagens Yatzy teller som pågående");
  H.dagens(null, null, S);
  assert.equal(S.spill, forst, "det samme spillet kommer tilbake");
  fyll(Y, S.spill);
  const poeng = Y.summer("vanlig", S.spill.kort[0]).total;
  await H.avslutt(null, null, S);
  assert.equal(S.skjerm, "dagens");
  assert.deepEqual(j(S.daglig.dager["2026-12-10"]), { poeng, bonus: false, yatzy: false, full: false });
  assert.equal(S.daglig.rekke, 0, "en blokk som ikke ble full, gir ingen rekke");
  assert.equal(S.daglig.rekord, 0);
  assert.equal(def.pagar(S), false);
});

test("Dagens Yatzy: past midnight a game keeps its own day's dice and is never counted as the new day", () => {
  const lager = new Map();
  const { S, window, def, R } = side("terninga", lager, { dag: "2026-12-10", utenInn: ["dagens", "hjem"] });
  const Y = window.RusjTerninga;
  def.handlinger.dagens(null, null, S);
  const sp = S.spill;
  Y.spill.rull(sp);
  fyll(Y, sp);
  // Midnight strikes during the game.
  const ekte = R.dag;
  R.dag = (dato) => ekte(dato || new Date("2026-12-11T12:00:00Z"));
  Y.spill.rull(sp);
  assert.deepEqual(j(sp.terninger), j(Y.dagKast("2026-12-10", 1, 1)), "spillet byttet til den nye dagens terninger");
  for (let t = 1; t < 15; t++) {
    if (t > 1) Y.spill.rull(sp);
    fyll(Y, sp);
  }
  def.handlinger.kaaring(null, null, S);
  assert.ok(S.daglig.dager["2026-12-10"], "gårsdagens spill ble ikke logget på sin dag");
  assert.equal(S.daglig.dager["2026-12-11"], undefined, "gårsdagens spill telte for den nye dagen");
  assert.equal(lager.get("rusj.daglig"), undefined, "forsiden fikk gårsdagens spill som dagens");
  // The new day's Yatzy is a fresh game with the new dice.
  assert.equal(def.handlinger.dagens(null, null, S), undefined);
  assert.equal(S.skjerm, "spill");
  assert.equal(S.spill.dagens, "2026-12-11");
  Y.spill.rull(S.spill);
  assert.deepEqual(j(S.spill.terninger), j(Y.dagKast("2026-12-11", 0, 1)));
  // A reload the day after drops yesterday's unfinished game.
  lager.set("rusj.terninga.v1", JSON.stringify(S));
  const neste = side("terninga", lager, { dag: "2026-12-12" });
  assert.equal(neste.S.spill, null);
  assert.equal(neste.S.parkert, null);
  assert.equal(neste.S.skjerm, "hjem");
});

test("Dagens Yatzy: the streak grows day by day and starts over after a skipped day", () => {
  const lager = new Map();
  const spill = (dag) => {
    const { S, window, def } = side("terninga", lager, { dag, utenInn: ["dagens", "hjem"] });
    def.handlinger.dagens(null, null, S);
    spillDagen(window.RusjTerninga, S);
    def.handlinger.kaaring(null, null, S);
    lager.set("rusj.terninga.v1", JSON.stringify(S));
    return S;
  };
  assert.equal(spill("2026-12-10").daglig.rekke, 1);
  assert.equal(spill("2026-12-11").daglig.rekke, 2);
  const S = spill("2026-12-13");
  assert.equal(S.daglig.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(S.daglig.beste, 2);
  assert.deepEqual(Object.keys(S.daglig.dager), ["2026-12-10", "2026-12-11", "2026-12-13"]);
  // The next morning: the button offers the new day's game.
  const neste = side("terninga", lager, { dag: "2026-12-14" });
  assert.equal(neste.def.vedHash(neste.S, "dagens"), "spill");
  assert.equal(neste.S.spill.dagens, "2026-12-14");
});

test("Terninga: a save from before «Dagens Yatzy» loads with its game and records", () => {
  const lager = new Map();
  lager.set(
    "rusj.terninga.v1",
    JSON.stringify({
      skjerm: "spill",
      antall: 2,
      oppsett: { variant: "vanlig", roboter: 0, nivaa: "middels" },
      rekord: { vanlig: { poeng: 260, navn: "Testspiller A" } },
      spill: { variant: "vanlig", antall: 2, mennesker: 2, nivaa: "middels", kort: [{ hus: 19 }, {}], spart: [0, 0], tur: 1, terninger: [2, 2, 5, 5, 5], vri: [0, 0, 0, 0, 0], holdt: [false, false, false, false, false], kast: 0, angre: null, ferdig: false, yatzyer: 0 },
    }),
  );
  const { S, def } = side("terninga", lager, { dag: "2026-12-10" });
  assert.equal(S.skjerm, "spill");
  assert.equal(S.spill.kort[0].hus, 19);
  assert.equal(S.parkert, null);
  assert.deepEqual(j(S.daglig), { dager: {}, rekke: 0, beste: 0, sistNr: 0, rekord: 0 });
  assert.equal(S.rekord.vanlig.poeng, 260);
  assert.equal(def.pagar(S), true);
  // Junk in the log and the slots is dropped, not trusted.
  lager.set(
    "rusj.terninga.v1",
    JSON.stringify({
      skjerm: "dagens",
      spill: { variant: "vanlig", antall: 1, mennesker: 1, kort: [{}], spart: [0], tur: 0, terninger: [1, 2, 3, 4, 5], holdt: [false, false, false, false, false], kast: 0, dagens: "i dag", dagNr: 1 },
      daglig: { dager: { "2026-12-09": { poeng: 211, bonus: true, yatzy: false, full: true }, tull: 1, "2026-12-08": { poeng: "x" } }, rekke: 1, beste: 1, sistNr: 20796, rekord: 211 },
    }),
  );
  const ny = side("terninga", lager, { dag: "2026-12-10" });
  assert.equal(ny.S.spill, null);
  assert.equal(ny.S.skjerm, "hjem");
  assert.deepEqual(Object.keys(ny.S.daglig.dager), ["2026-12-09"]);
  assert.equal(ny.S.daglig.rekke, 1);
});

test("Dagens Yatzy: the share holds the result only – no dice, no name – and the challenge link", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, window, def } = side("terninga", lager, { dag: "2026-12-10", utenInn: ["dagens", "hjem"] });
  const Y = window.RusjTerninga;
  assert.equal(Y.spill.dagDeling(S, "2026-12-10"), null, "deling før dagens Yatzy er spilt");
  def.handlinger.dagens(null, null, S);
  const sp = S.spill;
  // A pad of our own: the bonus and a Yatzy.
  Object.assign(sp.kort[0], { enere: 3, toere: 6, treere: 9, firere: 12, femmere: 15, seksere: 18, par1: 12, par2: 22, like3: 18, like4: 24, liten: 15, stor: 20, hus: 28, sjanse: 30, yatzy: 50 });
  sp.kast = 1;
  def.handlinger.kaaring(null, null, S);
  const d = Y.spill.dagDeling(S, "2026-12-10");
  assert.equal(d.tekst, "🎲 Terninga · Dagens Yatzy 10.12 · 332 poeng · +50 i bonus · Yatzy! Klarer du flere poeng med de samme terningene?");
  assert.equal(d.url, "https://rusj.no/terninga/#utfordring");
  assert.deepEqual(j(d.kort), { tittel: "Dagens Yatzy 10.12", linjer: ["332 poeng", "+50 i bonus", "Yatzy!"] });
  assert.ok(!JSON.stringify(d).includes("Testnavn"));
  // The result screen says it in words and shows the pad.
  const vis = def.skjermer.dagens.vis(S);
  assert.match(vis, /torsdag 10\. desember/);
  assert.match(vis, /332/);
  assert.match(vis, /data-h="del-dag"/);
});
