// Bableren: the turn rules (points, skipping, time up, corrections, rounds, winners) as pure
// functions loaded in node:vm without the kit — and the cards in nb, en and da: nine packs with
// the same ids, one of them for adults, four levels, nothing twice, short words that fit the card, and babble that is a puzzle (never
// the answer spelled the same way with the gaps in the same places).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const window = {};
vm.runInNewContext(readFileSync(join(ROT, "rusj/spill/bableren/spill.js"), "utf8"), { window, console });
const M = window.RusjBableren;
const j = (x) => JSON.parse(JSON.stringify(x));
const oppsett = (o = {}) => Object.assign({ modus: "lag", lag: 2, runder: 2, tid: 60, pakker: ["ord"] }, o);

// One turn with these answers; the card on the table when the time runs out is not solved.
function tur(sp, svar) {
  M.startTur(sp, 0);
  svar.forEach((ok, n) => M.svar(sp, ok, n + 1));
  M.tidUte(sp);
}

test("a turn: right cards give points, skipped ones and the last card do not", () => {
  const sp = M.nyttSpill(oppsett());
  tur(sp, [true, false, true]);
  assert.equal(M.turPoeng(sp), 2);
  assert.deepEqual(j(sp.tur.logg), [{ k: 0, ok: true }, { k: 1, ok: false }, { k: 2, ok: true }, { k: 3, ok: false }]);
  assert.equal(M.svar(sp, true, 9), false, "no answers after the time");
  assert.equal(M.tidUte(sp), false, "the time runs out once");
});

test("the list after the turn can be corrected both ways, but not during it", () => {
  const sp = M.nyttSpill(oppsett());
  M.startTur(sp, 0);
  M.svar(sp, true, 1);
  assert.equal(M.rett(sp, 0), false);
  M.tidUte(sp);
  assert.equal(M.rett(sp, 1), true);
  assert.equal(M.turPoeng(sp), 2);
  M.rett(sp, 0);
  assert.equal(M.turPoeng(sp), 1);
  assert.equal(M.rett(sp, 7), false);
});

test("teams take turns, everyone gets the same number of turns, and the most points win", () => {
  const sp = M.nyttSpill(oppsett({ lag: 3 }));
  const sett = [];
  let slutt = false;
  for (let n = 0; n < 6; n++) {
    assert.equal(slutt, false);
    sett.push([M.runde(sp), M.lag(sp)]);
    tur(sp, Array(M.lag(sp) + 1).fill(true));
    slutt = M.ferdigTur(sp);
  }
  assert.equal(slutt, true);
  assert.equal(sp.ferdig, true);
  assert.deepEqual(sett, [[1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]]);
  assert.deepEqual(j([sp.poeng, sp.beste, M.vinnere(sp)]), [[2, 4, 6], 3, [2]]);
});

test("together is one team; a tie shares the win; no points, no winner", () => {
  const sp = M.nyttSpill(oppsett({ modus: "sammen", lag: 4, runder: 1 }));
  assert.equal(sp.poeng.length, 1);
  tur(sp, [true]);
  assert.equal(M.ferdigTur(sp), true);
  const lag = M.nyttSpill(oppsett());
  assert.deepEqual(j(M.vinnere(lag)), []);
  lag.poeng = [3, 3];
  assert.deepEqual(j(M.vinnere(lag)), [0, 1]);
});

test("levels: a rising turn goes from easy to very hard, two cards on each step", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map((n) => j(M.nivaer("stigende", n))[0]), [1, 1, 2, 2, 3, 3, 4, 4]);
  assert.deepEqual(j([M.nivaer("lett", 9), M.nivaer("vanskelig", 0)]), [[1, 2], [3, 4]]);
  assert.equal(M.nyttSpill(oppsett()).niva, "stigende");
});

const flat = (t) => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim();
for (const mappe of ["data", "data.en", "data.da"])
  test(`the cards in ${mappe}`, () => {
    const D = JSON.parse(readFileSync(join(ROT, "rusj/spill/bableren", mappe, "kort.json"), "utf8"));
    assert.deepEqual(D.pakker.map((p) => p.id), ["ord", "hverdag", "mat", "jobb", "fritid", "land", "historier", "uttrykk", "voksen"]);
    assert.deepEqual(D.pakker.filter((p) => p.voksen).map((p) => p.id), ["voksen"]);
    assert.match(D.pakker.find((p) => p.voksen).tekst, /18\+/);
    const alle = D.pakker.flatMap((p) => p.kort);
    assert.ok(alle.length >= (mappe === "data" ? 1000 : 400), `${alle.length} cards`);
    for (const n of [1, 2, 3, 4]) assert.ok(alle.filter((k) => k.n === n).length >= 70, `too few cards at level ${n}`);
    const svar = new Set();
    const babbel = new Set();
    for (const p of D.pakker) {
      assert.ok(p.navn && p.ikon && p.tekst);
      assert.ok(p.kort.length >= 28, `${p.id}: ${p.kort.length} cards`);
      for (const k of p.kort) {
        for (const f of ["b", "s", "h"]) assert.ok(k[f] && k[f] === k[f].trim() && !/ {2}/.test(k[f]), JSON.stringify(k));
        assert.ok([1, 2, 3, 4].includes(k.n), `${k.b}: level ${k.n}`);
        assert.ok(k.b.includes(" "), `${k.b}: no gap`);
        assert.ok(k.b.length <= 48 && k.b.split(" ").every((o) => o.length <= 10), `${k.b}: too long for the card`);
        assert.notEqual(flat(k.b), flat(k.s), `${k.b} is the answer itself`);
        assert.ok(!flat(k.h).split(" ").some((o) => o.length > 3 && flat(k.s).split(" ").includes(o)), `the hint gives «${k.s}» away`);
        assert.ok(!svar.has(flat(k.s)), `${k.s} twice`);
        assert.ok(!babbel.has(flat(k.b)), `${k.b} twice`);
        svar.add(flat(k.s));
        babbel.add(flat(k.b));
      }
    }
  });

// How much of the answer can simply be read off the card: the share of the answer's groups of four
// letters that stand unchanged in the babble when the gaps are ignored. The printed games of this
// kind show about 5 %; moving the gaps alone shows nearly everything, and that is far too easy.
const bokstaver = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
function synlig(k) {
  const b = bokstaver(k.b);
  const s = bokstaver(k.s);
  const n = Math.max(1, s.length - 3);
  let treff = 0;
  for (let i = 0; i < n; i++) if (b.includes(s.slice(i, i + 4))) treff++;
  return treff / n;
}
for (const mappe of ["data", "data.en", "data.da"])
  test(`hard cards are respelled, not just cut in new places: ${mappe}`, () => {
    const D = JSON.parse(readFileSync(join(ROT, "rusj/spill/bableren", mappe, "kort.json"), "utf8"));
    const alle = D.pakker.flatMap((p) => p.kort);
    const snitt = (n) => {
      const v = alle.filter((k) => k.n === n).map(synlig);
      return v.reduce((a, x) => a + x, 0) / v.length;
    };
    for (const [n, maks] of [[1, 0.6], [2, 0.4], [3, 0.2], [4, 0.15]]) assert.ok(snitt(n) <= maks, `level ${n}: ${snitt(n).toFixed(2)} of the answer is visible`);
    for (const k of alle) assert.ok(synlig(k) < 1, `«${k.b}» is «${k.s}» with other gaps`);
    for (const k of alle) if (k.n === 4) assert.ok(synlig(k) <= 0.5, `«${k.b}» shows too much of «${k.s}»`);
  });
