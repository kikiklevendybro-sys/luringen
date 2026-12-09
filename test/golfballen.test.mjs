// Golfballen (card golf): points (pairs in a column count 0, the two house rule), six cards (turn two
// first, draw or take, swap or throw, the last card face up gives the others one more turn), four
// cards (look at the bottom two, new cards face down, knocking), the house rule «turn after a
// throw», and the phone players (always legal over many seeded holes, every hole ends, Vanskelig
// beats Lett). Loads rusj/spill/golfballen/spill.js without the kit (node:vm).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const kontekst = { window: {}, console };
vm.createContext(kontekst);
vm.runInContext(readFileSync(join(ROT, "rusj/spill/golfballen/spill.js"), "utf8"), kontekst);
const { Golf, Mobil } = kontekst.window.Golfballen;

function rng(fro) {
  return () => {
    fro = (fro + 0x6d2b79f5) | 0;
    let t = Math.imul(fro ^ (fro >>> 15), 1 | fro);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Card number: suit 0 spar, 1 hjerter, 2 ruter, 3 kløver; value 1 (ess) … 13 (konge).
const K = (s, v) => s * 13 + v - 1;
// A hole as the code before two decks saved it (three players, 52 cards, player 1 with a card in hand).
const GAMMELT_HULL = '{"n":3,"var":"seks","regler":{"toer":true,"snu":false},"giver":2,"tur":1,"rutenett":[[{"k":35,"opp":false},{"k":30,"opp":true},{"k":25,"opp":true},{"k":9,"opp":false},{"k":26,"opp":false},{"k":11,"opp":false}],[{"k":39,"opp":false},{"k":4,"opp":true},{"k":20,"opp":false},{"k":32,"opp":false},{"k":0,"opp":false},{"k":41,"opp":true}],[{"k":10,"opp":false},{"k":27,"opp":true},{"k":23,"opp":true},{"k":48,"opp":false},{"k":17,"opp":false},{"k":49,"opp":true}]],"kjent":[[false,true,true,false,false,false],[false,true,false,false,false,true],[false,true,true,false,false,true]],"offentlig":[[false,false,true,false,false,false],[false,false,false,false,false,false],[false,false,true,false,false,false]],"stokk":[42,46,40,2,15,14,37,29,22,45,19,16,36,34,13,43,44,47,21,31,28,18,1,5,24,12,3,7,6,51],"kast":[33,50,8],"hand":38,"fra":"stokk","maaSnu":false,"startSnudd":[2,2,2],"tittet":[false,false,false],"slutt":null,"igjen":0,"turer":[2,1,1],"fase":"spill","resultat":null,"logg":[{"type":"trekk","p":1}]}';
// A hole laid out by hand: grids (card numbers; face up where `opp` says so), the discards (top last)
// and the next cards of the draw pile (first = drawn first).
function hull({ var: v = "seks", nett, opp, kast = [], stokk = [], tur = 0, regler = {}, klar = true }) {
  const n = nett.length;
  const brukt = new Set([].concat(...nett, kast, stokk));
  const rest = [];
  for (let k = 0; k < 52; k++) if (!brukt.has(k)) rest.push(k);
  const r = Golf.nyRunde({ n, var: v, regler, giver: n - 1 }, rng(1));
  Object.assign(r, {
    rutenett: nett.map((g, p) => g.map((k, i) => ({ k, opp: !!(opp && opp[p] && opp[p][i]) }))),
    stokk: rest.concat(stokk.slice().reverse()),
    kast: kast.slice(),
    tur,
    startSnudd: Array(n).fill(klar ? 2 : 0),
    tittet: Array(n).fill(klar),
  });
  r.kjent = r.rutenett.map((g) => g.map((c) => c.opp));
  assert.ok(Golf.hel(r), "the laid-out hole is whole");
  return r;
}

test("points: ace 1, two −2 (or 2), jack and queen 10, king 0; a pair in a column counts 0", () => {
  const R0 = { toer: true };
  assert.equal(Golf.verdi(K(0, 1), R0), 1);
  assert.equal(Golf.verdi(K(1, 2), R0), -2);
  assert.equal(Golf.verdi(K(1, 2), { toer: false }), 2);
  assert.equal(Golf.verdi(K(2, 7), R0), 7);
  assert.equal(Golf.verdi(K(2, 11), R0), 10);
  assert.equal(Golf.verdi(K(2, 12), R0), 10);
  assert.equal(Golf.verdi(K(3, 13), R0), 0);
  // Columns: (0,3) (1,4) (2,5). A pair of sevens and a pair of twos count 0.
  const g = [K(0, 7), K(0, 2), K(0, 12), K(1, 7), K(1, 2), K(1, 1)].map((k) => ({ k, opp: true }));
  assert.equal(Golf.poengFor(g, 3, R0, true), 0 + 0 + 10 + 1);
  // Face up only: a hidden card doesn't count, and a pair needs both face up
  const g2 = g.map((c, i) => ({ k: c.k, opp: i !== 3 }));
  assert.equal(Golf.poengFor(g2, 3, R0, false), 7 + 0 + 11);
  // Four cards: columns (0,2) (1,3)
  const g4 = [K(0, 13), K(0, 5), K(1, 13), K(1, 9)].map((k) => ({ k, opp: true }));
  assert.equal(Golf.poengFor(g4, 2, R0, true), 0 + 14);
});

test("dealing: six or four cards each, all face down, one card on the discards", () => {
  for (let fro = 0; fro < 120; fro++) {
    const n = 2 + (fro % 3);
    const v = fro % 2 ? "fire" : "seks";
    const r = Golf.nyRunde({ n, var: v, giver: fro % n }, rng(fro));
    assert.ok(Golf.hel(r));
    assert.ok(r.rutenett.every((g) => g.length === (v === "fire" ? 4 : 6) && g.every((c) => !c.opp)));
    assert.equal(r.kast.length, 1);
    assert.equal(r.tur, ((fro % n) + 1) % n);
    assert.deepEqual({ ...r.regler }, { toer: true, snu: false }, "two −2 by default, no turning");
  }
  const r = Golf.nyRunde({ n: 2, var: "fire", regler: { snu: true } }, rng(1));
  assert.equal(r.regler.snu, false, "turning after a throw is a six-card rule");
});

// Locked before two decks came in: two to four players deal exactly as before from the same seed
// (one deck, the same shuffle), and whole holes between phone players end exactly as before.
const fingeravtrykk = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
test("two to four players: the same deals and the same holes from the same seed as with one deck before", () => {
  const STOKKET = { "2seks": "da22dbf7888aa109", "2fire": "6516d916b9d86ef6", "3seks": "f6bcf62403ca2ddb", "3fire": "265b7babb454def0", "4seks": "65cf493606247afe", "4fire": "04c8bcf7773efeb7" };
  const SPILT = { "2seks": "68884bb057d02e29", "2fire": "01b98f0d0c483664", "3seks": "7270a5eb9f2f0ba5", "3fire": "d478c7076665243f", "4seks": "756c6dea4399385d", "4fire": "dac36ef927610f4c" };
  for (const n of [2, 3, 4])
    for (const v of ["seks", "fire"]) {
      const delt = [1, 7, 42, 2026, 99991].map((fro) => {
        const r = Golf.nyRunde({ n, var: v, regler: {}, giver: fro % n }, rng(fro));
        return [r.rutenett, r.stokk, r.kast, r.tur];
      });
      assert.equal(fingeravtrykk(delt), STOKKET[n + v], `${n} players, ${v}: the deal changed`);
      const spilt = [3, 11, 500].map((fro) => {
        const R = rng(fro);
        const r = Golf.nyRunde({ n, var: v, regler: { snu: fro % 2 === 1 }, giver: fro % n }, R);
        for (let s = 0; s < 6000 && r.fase === "spill"; s++) {
          const p = r.tur;
          Mobil.utfor(r, p, Mobil.velg(r, p, 1 + ((fro + p) % 3), R), R);
        }
        return [r.resultat, r.rutenett, r.kast, r.stokk, r.turer];
      });
      assert.equal(fingeravtrykk(spilt), SPILT[n + v], `${n} players, ${v}: a hole between phone players changed`);
    }
});

test("six cards: turn two first; draw, swap face up, the old card on the discards", () => {
  const r = Golf.nyRunde({ n: 2, var: "seks", giver: 1 }, rng(7));
  assert.ok(!Golf.trekk(r, 0, rng(1)), "no drawing before two are turned");
  assert.ok(!Golf.startSnu(r, 1, 0), "only in your turn");
  assert.ok(Golf.startSnu(r, 0, 0));
  assert.ok(!Golf.startSnu(r, 0, 0), "not the same card twice");
  assert.ok(Golf.startSnu(r, 0, 4));
  assert.ok(!Golf.startSnu(r, 0, 1), "only two");
  assert.ok(Golf.startKlar(r, 0));
  const topp = r.stokk[r.stokk.length - 1];
  assert.ok(Golf.trekk(r, 0, rng(1)));
  assert.equal(r.hand, topp);
  assert.ok(!Golf.trekk(r, 0, rng(1)), "one card at a time");
  assert.ok(!Golf.ta(r, 0), "no taking with a card in hand");
  const gammel = r.rutenett[0][2].k;
  assert.ok(Golf.bytt(r, 0, 2));
  assert.equal(r.rutenett[0][2].k, topp);
  assert.ok(r.rutenett[0][2].opp, "the new card lies face up");
  assert.equal(r.kast[r.kast.length - 1], gammel);
  assert.equal(r.tur, 1);
  assert.equal(r.hand, null);
});

test("taking a discard means swapping; a drawn card may be thrown away", () => {
  const r = hull({ nett: [[K(0, 1), K(0, 2), K(0, 3), K(0, 4), K(0, 5), K(0, 6)], [K(1, 1), K(1, 2), K(1, 3), K(1, 4), K(1, 5), K(1, 6)]], kast: [K(2, 9)], stokk: [K(2, 13)] });
  assert.ok(Golf.ta(r, 0));
  assert.equal(r.fra, "kast");
  assert.ok(!Golf.kast(r, 0), "a discard can't go straight back");
  assert.ok(Golf.bytt(r, 0, 0));
  assert.equal(r.kast[r.kast.length - 1], K(0, 1));
  assert.ok(Golf.trekk(r, 1, rng(1)));
  assert.equal(r.hand, K(2, 13));
  assert.ok(Golf.kast(r, 1));
  assert.equal(r.kast[r.kast.length - 1], K(2, 13));
  assert.equal(r.tur, 0);
  assert.ok(r.rutenett[1].every((c) => !c.opp), "nothing turned without the house rule");
});

test("house rule: after throwing a drawn card away, turn one of your hidden cards", () => {
  const r = hull({ nett: [[K(0, 1), K(0, 2), K(0, 3), K(0, 4), K(0, 5), K(0, 6)], [K(1, 1), K(1, 2), K(1, 3), K(1, 4), K(1, 5), K(1, 6)]], kast: [K(2, 9)], stokk: [K(2, 13)], regler: { snu: true } });
  assert.ok(Golf.trekk(r, 0, rng(1)));
  assert.ok(Golf.kast(r, 0));
  assert.ok(r.maaSnu);
  assert.equal(r.tur, 0, "the turn waits for the turned card");
  assert.ok(!Golf.trekk(r, 0, rng(1)), "no drawing while a card must be turned");
  assert.ok(Golf.snu(r, 0, 3));
  assert.ok(r.rutenett[0][3].opp && !r.maaSnu);
  assert.equal(r.tur, 1);
});

test("six cards: the last card face up gives everyone else one more turn, then the hole is counted", () => {
  const nett = [
    [K(0, 5), K(0, 13), K(0, 4), K(1, 5), K(1, 13), K(0, 9)],
    [K(2, 1), K(2, 2), K(2, 3), K(2, 4), K(2, 6), K(2, 7)],
    [K(3, 1), K(3, 2), K(3, 3), K(3, 4), K(3, 6), K(3, 7)],
  ];
  const opp = [[true, true, true, true, true, false], [true, true, false, false, false, false], [true, true, false, false, false, false]];
  const r = hull({ nett, opp, kast: [K(1, 10)], stokk: [K(1, 4), K(2, 13), K(3, 13)] });
  assert.ok(Golf.trekk(r, 0, rng(1)));
  assert.ok(Golf.bytt(r, 0, 5), "the four of hearts on the last hidden card: a pair of fours");
  assert.equal(r.slutt, 0);
  assert.equal(r.igjen, 2);
  assert.ok(r.logg.some((h) => h.type === "alleopp"));
  assert.equal(r.fase, "spill");
  assert.ok(Golf.trekk(r, 1, rng(1)));
  assert.ok(Golf.kast(r, 1));
  assert.equal(r.fase, "spill");
  assert.ok(Golf.trekk(r, 2, rng(1)));
  assert.ok(Golf.bytt(r, 2, 5));
  assert.equal(r.fase, "ferdig", "after the last of the others");
  assert.ok(r.rutenett.every((g) => g.every((c) => c.opp)), "everything is turned at the end");
  assert.equal(r.resultat[0], 0 + 0 + 0, "pairs of fives, kings and fours");
  assert.equal(r.resultat[1], 1 + 4 + -2 + 6 + 3 + 7);
  assert.equal(r.resultat[2], 1 + 4 + -2 + 6 + 3 + 0);
});

test("four cards: look at the bottom two once; new cards face down; knock to end", () => {
  const r = Golf.nyRunde({ n: 2, var: "fire", giver: 1 }, rng(3));
  assert.ok(!Golf.trekk(r, 0, rng(1)), "look first");
  assert.ok(!Golf.bank(r, 0), "and no knocking before that");
  assert.ok(Golf.titt(r, 0));
  assert.deepEqual([...r.kjent[0]], [false, false, true, true]);
  assert.ok(!Golf.titt(r, 0), "only once");
  assert.ok(Golf.trekk(r, 0, rng(1)));
  const k = r.hand;
  assert.ok(Golf.bytt(r, 0, 1));
  assert.equal(r.rutenett[0][1].k, k);
  assert.equal(r.rutenett[0][1].opp, false, "the new card goes face down");
  assert.ok(r.kjent[0][1], "but you know it");
  assert.ok(!r.offentlig[0][1], "the others don't");
  assert.ok(Golf.titt(r, 1));
  assert.ok(Golf.ta(r, 1));
  assert.ok(Golf.bytt(r, 1, 0));
  assert.ok(r.offentlig[1][0], "a card from the discards is known to all");
  assert.ok(Golf.bank(r, 0));
  assert.equal(r.slutt, 0);
  assert.equal(r.tur, 1);
  assert.ok(!Golf.bank(r, 1), "only one knock");
  assert.ok(Golf.trekk(r, 1, rng(1)));
  assert.ok(Golf.kast(r, 1));
  assert.equal(r.fase, "ferdig");
  assert.equal(r.resultat.length, 2);
  assert.equal(r.resultat[0], Golf.poeng(r, 0, true));
});

test("an empty draw pile is made from the discards; a hole nobody ends stops by itself", () => {
  const r = hull({ nett: [[K(0, 1), K(0, 2), K(0, 3), K(0, 4), K(0, 5), K(0, 6)], [K(1, 1), K(1, 2), K(1, 3), K(1, 4), K(1, 5), K(1, 6)]], kast: [K(2, 9)] });
  // Everything else to the discards
  r.kast = r.stokk.concat(r.kast);
  r.stokk = [];
  assert.ok(Golf.hel(r));
  const topp = r.kast[r.kast.length - 1];
  assert.ok(Golf.trekk(r, 0, rng(2)));
  assert.equal(r.kast.length, 1);
  assert.equal(r.kast[0], topp, "the top discard stays");
  assert.ok(r.logg.some((h) => h.type === "stokket"));
  assert.ok(Golf.kast(r, 0));
  // Throwing forever: the hole stops after MAKS_TURER turns each
  for (let n = 0; n < 400 && r.fase === "spill"; n++) {
    const p = r.tur;
    assert.ok(Golf.trekk(r, p, rng(n)));
    assert.ok(Golf.kast(r, p));
  }
  assert.equal(r.fase, "ferdig");
  assert.ok(r.turer.every((t) => t >= Golf.MAKS_TURER));
});

test("hel() refuses a broken hole", () => {
  const r = Golf.nyRunde({ n: 3, var: "seks" }, rng(9));
  assert.ok(Golf.hel(r));
  const kopi = JSON.parse(JSON.stringify(r));
  kopi.kast.push(kopi.stokk[0]);
  assert.ok(!Golf.hel(kopi));
  assert.ok(!Golf.hel(Object.assign(JSON.parse(JSON.stringify(r)), { var: "sju" })));
  assert.ok(!Golf.hel(null));
});

// ---------- Two decks from five players ----------

test("five to eight players: two decks (104 cards, ids 0–103), every card exactly once, every face twice", () => {
  for (let n = 2; n <= 8; n++)
    for (const v of ["seks", "fire"])
      for (const fro of [1, 2, 3, 77]) {
        const r = Golf.nyRunde({ n, var: v, giver: fro % n }, rng(fro));
        const N = n > 4 ? 104 : 52;
        const alle = [].concat(...r.rutenett.map((g) => g.map((c) => c.k)), r.stokk, r.kast);
        assert.equal(alle.length, N, `${n} players: ${alle.length} cards`);
        assert.deepEqual(alle.slice().sort((a, b) => a - b), Array.from({ length: N }, (_, i) => i), `${n} players: not every id once`);
        // Each face (value and suit) as often as there are decks.
        const flate = new Map();
        for (const k of alle) flate.set(k % 52, (flate.get(k % 52) || 0) + 1);
        assert.ok(flate.size === 52 && [...flate.values()].every((x) => x === N / 52), `${n} players: faces`);
        assert.equal(Golf.antallKort(n), N);
        assert.ok(Golf.hel(r));
        // Enough left to draw: eight with six cards leave 104 − 48 − 1 = 55.
        assert.equal(r.stokk.length, N - n * (v === "fire" ? 4 : 6) - 1);
      }
  const r8 = Golf.nyRunde({ n: 8, var: "seks" }, rng(4));
  assert.equal(r8.stokk.length, 55);
  // A card of the second deck scores and pairs as its twin of the first.
  assert.equal(Golf.verdi(52 + K(1, 2), {}), -2);
  assert.equal(Golf.verdi(52 + K(3, 13), {}), 0);
  assert.equal(Golf.verdi(52 + K(0, 11), {}), 10);
  const g = [K(0, 7), K(0, 5), K(0, 12), 52 + K(0, 7), 52 + K(2, 5), K(1, 1)].map((k) => ({ k, opp: true }));
  assert.equal(Golf.poengFor(g, 3, {}, true), 0 + 0 + 11, "the two sevens of spades are a pair, and so are the fives");
});

test("hel(): 52 cards up to four players, 104 from five; duplicates, missing and out-of-range ids are refused", () => {
  const brutt = (r, endre) => {
    const kopi = JSON.parse(JSON.stringify(r));
    endre(kopi);
    return Golf.hel(kopi);
  };
  for (const n of [3, 6, 8]) {
    const r = Golf.nyRunde({ n, var: "seks" }, rng(n));
    assert.ok(Golf.hel(r), `${n} players`);
    const N = n > 4 ? 104 : 52;
    assert.ok(!brutt(r, (x) => x.kast.push(x.stokk[0])), `${n}: one card twice (one too many)`);
    assert.ok(!brutt(r, (x) => (x.kast[0] = x.stokk[0])), `${n}: one card twice (one missing)`);
    assert.ok(!brutt(r, (x) => x.stokk.pop()), `${n}: one card missing`);
    assert.ok(!brutt(r, (x) => (x.kast[0] = N)), `${n}: id ${N} is out of range`);
    assert.ok(!brutt(r, (x) => (x.kast[0] = -1)), `${n}: a negative id`);
    assert.ok(!brutt(r, (x) => (x.kast[0] = 1.5)), `${n}: not a whole number`);
  }
  // A one-deck hole for five or more, or a two-deck hole for four or fewer, is broken.
  const fem = Golf.nyRunde({ n: 5, var: "fire" }, rng(5));
  assert.ok(!brutt(fem, (x) => (x.stokk = x.stokk.filter((k) => k < 52 || x.rutenett.flat().some((c) => c.k === k)))), "five players with too few cards");
  const fire = Golf.nyRunde({ n: 4, var: "seks" }, rng(5));
  assert.ok(!brutt(fire, (x) => x.stokk.push(...Array.from({ length: 52 }, (_, i) => 52 + i))), "four players with two decks");
  // Nine players is more than the game has.
  assert.ok(!brutt(Golf.nyRunde({ n: 8, var: "fire" }, rng(1)), (x) => (x.n = 9)));
  // A hole saved by the code before two decks (three players, 52 cards, a card in hand) still loads
  // and plays to the end.
  const gammel = JSON.parse(GAMMELT_HULL);
  assert.ok(Golf.hel(gammel), "an old saved hole is whole");
  const R = rng(12);
  for (let s = 0; s < 6000 && gammel.fase === "spill"; s++) {
    const p = gammel.tur;
    assert.ok(Mobil.utfor(gammel, p, Mobil.velg(gammel, p, 2, R), R));
    assert.ok(Golf.hel(gammel));
  }
  assert.equal(gammel.fase, "ferdig");
});

// The game on a page in node:vm (the kit and the game, a stand-in for the page): what Rusj.start got.
function side() {
  const lager = new Map();
  const location = { protocol: "https:", origin: "https://rusj.no", pathname: "/golfballen/", hash: "", search: "" };
  const window = { RUSJ_SPILL: { id: "golfballen", navn: "Golfballen" }, RUSJ_DATA: {}, RusjGjengen: { svg: () => "<svg></svg>", logo: () => "<svg></svg>", alle: ["golfballen"] }, matchMedia: () => ({ matches: false }), addEventListener() {}, location };
  window.self = window;
  window.top = window;
  const kontekst = {
    window,
    localStorage: { getItem: (k) => (lager.has(k) ? lager.get(k) : null), setItem: (k, v) => lager.set(k, String(v)), removeItem: (k) => lager.delete(k) },
    navigator: { onLine: true },
    document: { addEventListener() {}, documentElement: { setAttribute() {}, removeAttribute() {} }, querySelector: () => null, querySelectorAll: () => [] },
    crypto: globalThis.crypto,
    TextEncoder,
    location,
    history: { pushState() {}, replaceState() {}, state: null },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance,
  };
  vm.createContext(kontekst);
  vm.runInContext(readFileSync(join(ROT, "rusj/kit/rusj.js"), "utf8"), kontekst);
  const R = kontekst.window.Rusj;
  let def = null;
  R.start = (d) => (def = d);
  const stat = [];
  Object.assign(R, { vis() {}, gaTil: (navn) => void (R.S.skjerm = navn), toast() {}, si() {}, statistikk: (h, d) => stat.push([h, d]) });
  vm.runInContext(readFileSync(join(ROT, "rusj/spill/golfballen/spill.js"), "utf8"), kontekst);
  const S = Object.assign({ skjerm: "hjem" }, def.tilstand());
  R.S = S;
  return { R, def, S, stat };
}

test("a game saved before two decks (three on one phone, 52 cards) loads and plays on; eight on one phone get two decks", () => {
  const { def, S, stat } = side();
  // As the old code saved it: three people on one phone, mid-hole, player 1 with a card in hand.
  Object.assign(S, {
    skjerm: "spill",
    antall: 3,
    oppsett: { modus: "flere", mobiler: 1, niva: 2, var: "seks", hull: 9, toer: true, snu: false },
    spill: { id: 4711, modus: "flere", niva: 2, n: 3, var: "seks", regler: { toer: true, snu: false }, hull: 9, hullNr: 1, giver: 2, poeng: [[], [], []], r: JSON.parse(GAMMELT_HULL), port: false, viser: null, telt: false, ferdig: false, registrert: false },
  });
  def.lastet(S);
  assert.ok(S.spill, "the old saved game was thrown away");
  assert.equal(S.skjerm, "spill");
  assert.equal(S.spill.r.hand, 38);
  // It plays on through the page's own actions: the card in hand into the grid, then the next turn.
  def.handlinger.bytt({ dataset: { v: "0" } }, null, S);
  assert.equal(S.spill.r.rutenett[1][0].k, 38);
  assert.equal(S.spill.r.tur, 2);
  def.handlinger.trekk({ dataset: {} }, null, S);
  assert.ok(S.spill.r.hand != null && S.spill.r.hand < 52, "a card of the one deck");
  assert.ok(Golf.hel(S.spill.r));

  // Eight on one phone: two decks; the setup keeps eight (it was capped at four before).
  S.antall = 8;
  def.lastet(S);
  assert.equal(S.antall, 8);
  S.antall = 12;
  def.lastet(S);
  assert.equal(S.antall, 8, "never more than eight");
  def.handlinger.start(null, null, S);
  assert.equal(S.spill.n, 8);
  assert.equal(S.spill.r.rutenett.length, 8);
  assert.equal(S.spill.r.stokk.length, 55);
  assert.ok(Golf.hel(S.spill.r));
  assert.ok(Math.max(...S.spill.r.stokk) >= 52, "the second deck is in the pile");
  // The statistics as before: the count of players goes with "start", nothing new.
  const [hendelse, data] = stat.at(-1);
  assert.equal(hendelse, "start");
  assert.equal(data.spillere, 8);
  assert.deepEqual(Object.keys(data).sort(), ["hull", "kort", "modus", "niva", "snu", "spillere", "toer"]);
  // Saved and loaded again: still whole.
  const lagret = JSON.parse(JSON.stringify(S));
  def.lastet(lagret);
  assert.ok(lagret.spill && lagret.spill.n === 8);
  // Against the phone stays you and one to three.
  S.oppsett.modus = "mobil";
  S.oppsett.mobiler = 3;
  def.handlinger.start(null, null, S);
  assert.equal(S.spill.n, 4);
  assert.equal(S.spill.r.stokk.length + S.spill.r.kast.length + 4 * 6, 52, "one deck for four");
  // Online: up to eight seats.
  assert.deepEqual([def.nett.min, def.nett.maks], [2, 8]);
});

test("eight players: a draw pile that runs out is made from the discards (all but the top card), from the seed", () => {
  for (const v of ["seks", "fire"]) {
    const spill = (fro) => {
      const r = Golf.nyRunde({ n: 8, var: v, giver: 7 }, rng(fro));
      const R = rng(fro + 1);
      for (let p = 0; p < 8; p++) {
        if (v === "seks") {
          Golf.startSnu(r, r.tur, 0);
          Golf.startSnu(r, r.tur, 1);
        } else Golf.titt(r, r.tur);
        // Everyone draws and throws: nothing leaves the grids, the pile runs dry.
        assert.ok(Golf.trekk(r, r.tur, R) && Golf.kast(r, r.tur));
      }
      const start = r.stokk.length;
      let stokket = 0;
      let toppen = null;
      for (let i = 0; i < start + 20 && r.fase === "spill"; i++) {
        const tom = r.stokk.length === 0;
        if (tom) toppen = r.kast[r.kast.length - 1];
        const kast = r.kast.length;
        assert.ok(Golf.trekk(r, r.tur, R), `drawing with an empty pile (${v})`);
        if (tom) {
          stokket++;
          assert.ok(r.logg.some((h) => h.type === "stokket"));
          assert.deepEqual([...r.kast], [toppen], "the top discard stays where it was");
          assert.equal(r.stokk.length, kast - 2, "the rest of the discards are the new pile, less the card drawn");
        }
        assert.ok(Golf.kast(r, r.tur));
        assert.ok(Golf.hel(r));
      }
      assert.ok(stokket >= 1, `the pile never ran out (${v})`);
      return JSON.stringify([r.stokk, r.kast]);
    };
    assert.equal(spill(31), spill(31), "the same seed gives the same reshuffle");
    assert.notEqual(spill(31), spill(32));
  }
});

// A whole hole between phone players, every move checked by the rules.
function simuler(n, nivaer, fro, v, regler) {
  const R = rng(fro);
  const r = Golf.nyRunde({ n, var: v, regler, giver: fro % n }, R);
  for (let steg = 0; steg < 6000 && r.fase === "spill"; steg++) {
    const p = r.tur;
    const valg = Mobil.velg(r, p, nivaer[p], R);
    assert.ok(Mobil.utfor(r, p, valg, R), `level ${nivaer[p]} made an illegal move: ${JSON.stringify(valg)} (hand ${r.hand}, maaSnu ${r.maaSnu})`);
    assert.ok(Golf.hel(r));
  }
  return r;
}

test("the phone players only make legal moves, and every hole ends", () => {
  let stopp = 0;
  let antall = 0;
  for (let fro = 1; fro <= 300; fro++) {
    const n = 2 + (fro % 3);
    const v = fro % 2 ? "fire" : "seks";
    const nivaer = Array.from({ length: n }, (_, p) => 1 + ((fro + p) % 3));
    const regler = { toer: fro % 4 !== 0, snu: fro % 3 === 0 };
    const r = simuler(n, nivaer, fro, v, regler);
    assert.equal(r.fase, "ferdig", `hole ${fro} did not end`);
    assert.equal(r.resultat.length, n);
    if (r.logg.some((h) => h.type === "stopp") || r.turer.some((t) => t >= Golf.MAKS_TURER)) stopp++;
    antall++;
  }
  assert.ok(stopp <= antall * 0.05, `too many holes stopped by the safety net: ${stopp}`);
});

test("five to eight players with two decks: the phone players only make legal moves, and every hole ends", () => {
  let stopp = 0;
  let antall = 0;
  for (let fro = 1; fro <= 160; fro++) {
    const n = 5 + (fro % 4);
    const v = fro % 2 ? "fire" : "seks";
    const nivaer = Array.from({ length: n }, (_, p) => 1 + ((fro + p) % 3));
    const r = simuler(n, nivaer, 9000 + fro, v, { toer: fro % 4 !== 0, snu: fro % 3 === 0 });
    assert.equal(r.fase, "ferdig", `hole ${fro} (${n} players) did not end`);
    assert.equal(r.resultat.length, n);
    if (r.turer.some((t) => t >= Golf.MAKS_TURER)) stopp++;
    antall++;
    if (r.stokk.length + r.kast.length !== 104 - n * (v === "fire" ? 4 : 6)) assert.fail("cards went missing");
  }
  assert.ok(stopp <= antall * 0.05, `too many holes stopped by the safety net: ${stopp}`);
});

test("Vanskelig beats Lett, and Middels beats Lett, over nine holes", () => {
  const vinn = (a, b, v) => {
    let seire = 0;
    const N = 60;
    for (let kamp = 0; kamp < N; kamp++) {
      const nivaer = kamp % 2 ? [a, b] : [b, a];
      const sum = [0, 0];
      for (let h = 0; h < 9; h++) {
        const r = simuler(2, nivaer, 5000 + kamp * 9 + h, v, {});
        sum[0] += r.resultat[0];
        sum[1] += r.resultat[1];
      }
      const meg = nivaer[0] === a ? 0 : 1;
      if (sum[meg] < sum[1 - meg]) seire++;
    }
    return seire / N;
  };
  for (const v of ["seks", "fire"]) {
    const vl = vinn(3, 1, v);
    const ml = vinn(2, 1, v);
    assert.ok(vl > 0.65, `${v}: Vanskelig won only ${Math.round(vl * 100)} % against Lett`);
    assert.ok(ml > 0.6, `${v}: Middels won only ${Math.round(ml * 100)} % against Lett`);
  }
  // Six cards: Vanskelig also beats Middels (four cards is mostly memory, where both are perfect).
  const vm6 = vinn(3, 2, "seks");
  assert.ok(vm6 > 0.55, `Vanskelig won only ${Math.round(vm6 * 100)} % against Middels with six cards`);
});
