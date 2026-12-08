// «Spill med en venn på nett»: the build switch (NETT_ADRESSE, CSP), the contract between the five
// games and the rooms Worker, the kit module (rusj/kit/nett.js) and each game's online rules – two
// «phones» (separate copies of the kit and the game, in node:vm) that replay the same list of moves
// must end in exactly the same state, and moves that break the rules are ignored on both alike.
// The Worker's own tests: nett/test (npm test in nett/); they run here too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { lagCsp, nettOpprinnelse, nettKilder, NETT_ADRESSE, statOpprinnelse } from "../scripts/rusj.mjs";
import { SPILL, FORTSETT } from "../nett/src/oppsett.js";
import "../nett/test/rom.test.mjs";
import "../nett/test/worker.test.mjs";
import "../nett/test/protokoll.test.mjs";
import "../nett/test/personvern.test.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ADR = "https://rusj-nett.eksempel.workers.dev";

// ---------- The switch in the build ----------

test("NETT_ADRESSE: a bare https origin; the CSP gets it as https: and wss:", () => {
  assert.match(NETT_ADRESSE, /^https:\/\/rusj-nett\.[a-z0-9-]+\.workers\.dev$/);
  assert.equal(nettOpprinnelse(""), "");
  assert.equal(nettOpprinnelse(ADR + "/"), ADR);
  assert.deepEqual(nettKilder(ADR), [ADR, "wss://rusj-nett.eksempel.workers.dev"]);
  assert.deepEqual(nettKilder("http://127.0.0.1:8799"), ["http://127.0.0.1:8799", "ws://127.0.0.1:8799"]);
  for (const feil of ["http://rusj-nett.eksempel.workers.dev", ADR + "/rom", ADR + "/?x=1", "wss://rusj-nett.eksempel.workers.dev", "javascript:alert(1)"]) assert.throws(() => nettOpprinnelse(feil), feil);
  const stat = statOpprinnelse("https://rusj-statistikk.eksempel.workers.dev");
  assert.match(lagCsp(stat, ADR), /connect-src 'self' https:\/\/rusj-statistikk\.eksempel\.workers\.dev https:\/\/rusj-nett\.eksempel\.workers\.dev wss:\/\/rusj-nett\.eksempel\.workers\.dev;/);
  // Switched off: the CSP is exactly what it was before online play existed.
  assert.equal(lagCsp(stat, ""), lagCsp(stat, "").replace(/ wss?:\/\/\S+/g, ""));
  assert.match(lagCsp("", ""), /connect-src 'self';/);
  assert.doesNotMatch(lagCsp(stat, ""), /wss:|rusj-nett/);
});

test("a test build can point the rooms elsewhere (RUSJ_NETT_ADRESSE), checked the same way", () => {
  const for_ = process.env.RUSJ_NETT_ADRESSE;
  try {
    process.env.RUSJ_NETT_ADRESSE = "http://127.0.0.1:8799";
    assert.equal(nettOpprinnelse(), "http://127.0.0.1:8799");
    process.env.RUSJ_NETT_ADRESSE = "http://192.168.0.2:8799";
    assert.throws(() => nettOpprinnelse());
  } finally {
    if (for_ === undefined) delete process.env.RUSJ_NETT_ADRESSE;
    else process.env.RUSJ_NETT_ADRESSE = for_;
  }
});

// ---------- The contract: the games on the net and the rooms ----------

const spillJson = (id) => JSON.parse(readFileSync(join(ROT, "rusj/spill", id, "spill.json"), "utf8"));
const PAANETT = readdirSync(join(ROT, "rusj/spill")).filter((id) => existsSync(join(ROT, "rusj/spill", id, "spill.json")) && spillJson(id).nett === true);

test("the games with \"nett\": true are exactly the rooms' games, with the same seats", () => {
  assert.deepEqual(PAANETT.sort(), Object.keys(SPILL).sort());
  for (const id of PAANETT) {
    const { def } = telefon(id, 0);
    assert.ok(def.nett, `${id} has no nett block`);
    assert.deepEqual([def.nett.min, def.nett.maks], SPILL[id], id);
    for (const f of ["oppsett", "start", "trekk", "skjerm", "tur", "ferdig"]) assert.equal(typeof def.nett[f], "function", `${id}: nett.${f}`);
    // A play-on game (FORTSETT) must know how to take a seat out.
    if (FORTSETT.has(id)) assert.equal(typeof def.nett.borte, "function", `${id}: nett.borte`);
  }
});

// ---------- A phone in node:vm ----------

// A clock of the test's own: setTimeout/clearTimeout for the phones, and time moves only when the
// test says so (tick). Timers run in the order they are due, also the ones a timer sets. The party
// games where everyone chooses at once (STEMMER) get one each by default, so a timer of theirs never
// runs on the real clock; phones that should share one (a room on a network) are given the same.
class Klokke {
  constructor() {
    this.naa = 0;
    this.neste = 1;
    this.tidtakere = new Map(); // id → { tid, fn }
  }
  setTimeout = (fn, ms = 0) => {
    const id = this.neste++;
    this.tidtakere.set(id, { tid: this.naa + Math.max(0, Number(ms) || 0), fn });
    return id;
  };
  clearTimeout = (id) => void this.tidtakere.delete(id);
  // The next timer due by `til` (the earliest; the first one set when two are due together).
  forste(til) {
    let best = null;
    for (const [id, x] of this.tidtakere) if (x.tid <= til && (!best || x.tid < best[1].tid)) best = [id, x];
    return best;
  }
  tick(ms) {
    const til = this.naa + ms;
    for (let x = this.forste(til); x; x = this.forste(til)) {
      this.tidtakere.delete(x[0]);
      this.naa = x[1].tid;
      x[1].fn();
    }
    this.naa = til;
  }
}
const STEMMER = new Set(["pekefingeren", "vinglepetter", "sladrehanken"]);

// The game's data/ as the build gives it (window.RUSJ_DATA: one key per file, Norwegian).
function spillData(id) {
  const mappe = join(ROT, "rusj/spill", id, "data");
  const data = {};
  if (existsSync(mappe)) for (const f of readdirSync(mappe).sort()) if (f.endsWith(".json")) data[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(join(mappe, f), "utf8"));
  return data;
}
// The Norwegian word bank for games with "ordbank" (window.RUSJ_ORD, as felles/ord.js has it).
let ORDBANK = null;
function ordbank() {
  if (ORDBANK) return ORDBANK;
  const mappe = join(ROT, "data/kategorier");
  const kategorier = readdirSync(mappe)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(mappe, f), "utf8")))
    .map((k) => ({ id: k.id, navn: k.navn, ikon: k.ikon, ord: k.ord.map((e) => [e.o.trim(), e.n, e.h.trim(), e.l.trim()]) }));
  return (ORDBANK = { hash: 1, kategorier });
}

function telefon(id, meg, valg = {}) {
  const lager = new Map();
  const klokke = valg.klokke || (STEMMER.has(id) ? new Klokke() : null);
  const location = { protocol: "https:", origin: "https://rusj.no", pathname: `/${id}/`, hash: "", search: "" };
  const window = {
    RUSJ_SPILL: { id, navn: id },
    RUSJ_DATA: spillData(id),
    ...(existsSync(join(ROT, "rusj/spill", id, "spill.json")) && spillJson(id).ordbank ? { RUSJ_ORD: ordbank() } : {}),
    RUSJ_NETT: valg.adresse === undefined ? ADR : valg.adresse,
    RusjGjengen: { svg: () => "<svg></svg>", logo: () => "<svg></svg>", alle: ["luringen", "elefanten"] },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    location,
  };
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
    setTimeout: klokke ? klokke.setTimeout : setTimeout,
    clearTimeout: klokke ? klokke.clearTimeout : clearTimeout,
    setInterval,
    clearInterval,
    performance,
  };
  vm.createContext(kontekst);
  vm.runInContext(readFileSync(join(ROT, "rusj/kit/rusj.js"), "utf8"), kontekst);
  const R = window.Rusj;
  let def = null;
  R.start = (d) => (def = d);
  R._nettBytt = () => R.S; // (the state swap needs the whole kit; here the test holds S itself)
  R.paNett = () => true;
  vm.runInContext(readFileSync(join(ROT, "rusj/kit/nett.js"), "utf8"), kontekst);
  if (valg.utenSpill) return { R, window };
  vm.runInContext(readFileSync(join(ROT, "rusj/spill", id, "spill.js"), "utf8"), kontekst);
  const S = Object.assign({ skjerm: "spill" }, def.tilstand());
  def.lastet && def.lastet(S);
  R.S = S;
  // R.nett as the kit has it during a match: this phone's seat, nothing to send.
  // The seats that left a play-on match, as the kit keeps them (from the «borte» moves).
  const ute = new Set();
  if (R.nett) {
    R.nett.meg = () => meg;
    R.nett.erMeg = (i) => i === meg;
    R.nett.aktiv = () => true;
    R.nett.ute = () => [...ute];
    R.nett.erUte = (i) => ute.has(i);
    R.nett.neste = (fra, antall = valg.antall || 2) => {
      for (let k = 1; k <= antall; k++) if (!ute.has((fra + k) % antall)) return (fra + k) % antall;
      return fra;
    };
    R.nett.alleHar = (svar, antall = valg.antall || 2) => !!svar && Array.from({ length: antall }, (_, i) => i).every((i) => ute.has(i) || svar[i] != null);
  }
  return { R, def, S, meg, lager, window, ute, klokke };
}

// The room's part: a list of moves, each played on every phone in the same order.
// A move { $: "borte" } (the room adds it when a seat leaves a play-on match) goes to nett.borte,
// as in the kit.
function rom(id, antall, oppsett, fro = 20261115, kamp = 1) {
  const tlf = Array.from({ length: antall }, (_, i) => telefon(id, i, { antall }));
  const logg = [];
  const okt = (p, n, gjenspill = true) => ({ n, gjenspill, meg: p.meg, kamp, fro, oppsett, antall, ute: [...p.ute], rng: n == null ? null : p.R.nett.tilfeldig(fro, n) });
  const spill = (p, s, t, n) => {
    if (t && t.$ === "borte") {
      if (p.ute.has(s)) return;
      p.ute.add(s);
      if (p.def.nett.borte) p.def.nett.borte(p.S, s, okt(p, n));
      return;
    }
    p.def.nett.trekk(p.S, JSON.parse(JSON.stringify(t)), s, okt(p, n));
  };
  for (const p of tlf) p.def.nett.start(p.S, okt(p, null));
  return {
    tlf,
    logg,
    trekk(sete, t) {
      const n = logg.length;
      logg.push([sete, t]);
      for (const p of tlf) spill(p, sete, t, n);
    },
    // The seat leaves a play-on match (what the room does on «forlat»).
    borte(sete) {
      this.trekk(sete, { $: "borte" });
    },
    // A late phone: a fresh copy that replays the whole list.
    sen(meg) {
      const p = telefon(id, meg, { antall });
      p.def.nett.start(p.S, okt(p, null));
      logg.forEach(([s, t], n) => spill(p, s, t, n));
      return p;
    },
  };
}
// (As JSON: the two phones are two separate worlds, so their objects never share a prototype.)
const somJson = (x) => JSON.parse(JSON.stringify(x));
const likt = (a, b, felt) => assert.deepEqual(somJson(felt ? felt(a.S.spill) : a.S.spill), somJson(felt ? felt(b.S.spill) : b.S.spill));

test("the kit module: only with a valid address; the move chance is the same everywhere and differs per move", () => {
  assert.equal(telefon("fireren", 0, { utenSpill: true, adresse: "" }).R.nett, undefined);
  assert.equal(telefon("fireren", 0, { utenSpill: true, adresse: "https://evil.example/x" }).R.nett, undefined);
  assert.equal(telefon("fireren", 0, { utenSpill: true, adresse: "javascript:alert(1)" }).R.nett, undefined);
  const a = telefon("fireren", 0, { utenSpill: true }).R;
  const b = telefon("fireren", 1, { utenSpill: true }).R;
  assert.equal(typeof a.nett.send, "function");
  const kast = (R, fro, n) => Array.from({ length: 5 }, () => 1 + Math.floor(R.nett.tilfeldig(fro, n)() * 6));
  for (let n = 0; n < 50; n++) assert.deepEqual(kast(a, 7, n), kast(b, 7, n));
  assert.notDeepEqual(kast(a, 7, 1), kast(a, 7, 2));
  assert.notDeepEqual(kast(a, 7, 1), kast(a, 8, 1));
  // Over many moves the dice are fair enough: every face shows up, none more than twice as often as another.
  const tall = [0, 0, 0, 0, 0, 0];
  for (let n = 0; n < 6000; n++) tall[Math.floor(a.nett.tilfeldig(99, n)() * 6)]++;
  assert.ok(Math.max(...tall) < 2 * Math.min(...tall), tall.join());
});

test("Fireren: a match «først til 3» on two phones, out-of-turn and impossible moves ignored", () => {
  const r = rom("fireren", 2, { mal: 3 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  for (let steg = 0; steg < 200 && !sp().ferdig && !(Math.max(...sp().poeng) >= 3); steg++) {
    if (sp().resultat) {
      r.trekk(steg % 2, { runde: 1 });
      continue;
    }
    const tur = a.def.nett.tur(a.S);
    r.trekk(1 - tur, { k: 6 }); // not your turn: nothing happens
    r.trekk(tur, { k: 9 }); // no such column
    r.trekk(tur, { k: sp().starter === tur ? 0 : 1 });
  }
  assert.equal(Math.max(...sp().poeng), 3);
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b);
  likt(a, r.sen(1));
});

test("Sjakkhesten: the quickest mate, the colours swap with «Ny kamp», resigning, illegal moves ignored", () => {
  const r = rom("sjakkhesten", 2, {});
  const [a, b] = r.tlf;
  assert.notEqual(a.S.spill.meg, b.S.spill.meg, "one white, one black");
  const hvit = a.S.spill.hvit;
  r.trekk(1 - hvit, { m: "e7e5" }); // black first: ignored
  r.trekk(hvit, { m: "e2e5" }); // impossible: ignored
  r.trekk(hvit, { m: "f2f3" });
  r.trekk(1 - hvit, { m: "e7e5" });
  r.trekk(hvit, { m: "g2g4" });
  r.trekk(1 - hvit, { m: "d8h4" });
  assert.deepEqual(somJson(a.S.spill.trekk), ["f2f3", "e7e5", "g2g4", "d8h4"]);
  assert.equal(a.S.spill.resultat.grunn, "matt");
  assert.equal(a.S.spill.resultat.vinner, 1, "black wins");
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  const utenFarge = (sp) => ({ ...sp, meg: null }); // (each phone knows its own colour)
  likt(a, b, utenFarge);
  likt(a, r.sen(0), utenFarge);
  const r2 = rom("sjakkhesten", 2, {}, 20261115, 2);
  assert.notEqual(r2.tlf[0].S.spill.hvit, hvit, "match 2: the other seat has white");
  r2.trekk(1 - r2.tlf[0].S.spill.hvit, { gi: 1 });
  assert.deepEqual(somJson(r2.tlf[1].S.spill.resultat), { vinner: 0, grunn: "oppgitt", flagg: null });
});

test("Brikka: a whole game for three on three phones – the same dice, the same board", () => {
  const r = rom("brikka", 3, { seks: true, eksakt: false, kjapt: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const regler = a.window.RusjBrikka; // the pure rules of the game
  for (let steg = 0; steg < 5000 && !sp().ferdig; steg++) {
    const sete = a.def.nett.tur(a.S);
    if (sp().kast == null) {
      r.trekk((sete + 1) % 3, { kast: 1 }); // not your turn
      r.trekk(sete, { kast: 1 });
      continue;
    }
    const liste = regler.trekk(sp().brikker, sp().tur, sp().kast, sp().regler);
    if (liste.length) r.trekk(sete, { flytt: `${liste[0].sete}:${liste[0].brikke}` });
    else r.trekk(sete, { videre: 1 });
  }
  assert.ok(sp().ferdig, "nobody finished");
  assert.ok(sp().stat.kast > 20);
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
});

test("Terninga: a full pad for two – the same throws, held dice keep their numbers", () => {
  const r = rom("terninga", 2, { variant: "vanlig" });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  let holdtSjekk = false;
  for (let steg = 0; steg < 500 && !a.def.nett.ferdig(a.S); steg++) {
    const sete = sp().tur;
    r.trekk(1 - sete, { kast: [0, 0, 0, 0, 0] }); // not your turn
    r.trekk(sete, { kast: [0, 0, 0, 0, 0] });
    if (!holdtSjekk) {
      holdtSjekk = true;
      const for_ = sp().terninger.slice();
      r.trekk(sete, { kast: [1, 1, 0, 0, 0] });
      assert.deepEqual(somJson(sp().terninger.slice(0, 2)), somJson(for_.slice(0, 2)));
      assert.deepEqual(somJson(sp().holdt), [true, true, false, false, false]);
      assert.equal(sp().kast, 2);
    }
    r.trekk(sete, { sett: "tull" }); // no such box
    const apen = a.window.RusjTerninga.VARIANTER.vanlig.alle.find((k) => sp().kort[sete][k] == null);
    r.trekk(sete, { sett: apen });
  }
  assert.ok(a.def.nett.ferdig(a.S));
  assert.ok(sp().kort.every((k) => Object.keys(k).length === 15));
  likt(a, b);
  likt(a, r.sen(0));
});

test("Admiralen: the fleets stay on their phones until the end; shots, answers and the reveal", async () => {
  const r = rom("admiralen", 2, { brett: 8, ekstra: false });
  const [a, b] = r.tlf;
  const K = a.def.kjerne;
  assert.equal(a.S.spill.flate[1], null, "A does not know B's fleet");
  assert.equal(b.S.spill.flate[0], null, "B does not know A's fleet");
  const fl = [a.S.spill.flate[0], b.S.spill.flate[1]];
  // (What «Klar!» keeps on each phone: in the game it comes with the commitment.)
  a.S.spill.salt = "salt";
  b.S.spill.salt = "salt";
  const hash = "a".repeat(64);
  r.trekk(0, { klar: hash });
  r.trekk(1, { klar: "b".repeat(64) });
  r.trekk(0, { klar: "c".repeat(64) }); // only once
  assert.equal(a.S.spill.hash[0], hash);
  assert.equal(a.S.spill.tur, a.S.spill.starter);
  // Play: the seat to move fires at the next cell of the other fleet (A) or at its first free cell (B);
  // the defender's answer is what its own phone computes.
  const n = 8;
  let steg = 0;
  while (a.S.spill.vinner == null && steg++ < 300) {
    const s = a.S.spill.tur;
    const mot = 1 - s;
    const egen = [a, b][mot].S.spill;
    const mal = s === 0 ? fl[1].flatMap((x) => K.celler(x, n)) : Array.from({ length: n * n }, (_, i) => i);
    const i = mal.find((c) => !a.S.spill.skudd[s].includes(c));
    r.trekk(mot, { skudd: i }); // not your turn: ignored
    r.trekk(s, { skudd: i });
    assert.deepEqual(somJson(a.S.spill.venter), { s, i, n: r.logg.length - 1 });
    r.trekk(s, { skudd: i + 1 }); // waiting for the answer: ignored
    const { t, senket, eier } = K.tavle(egen.flate[mot], egen.skudd[s], n);
    const svar = { svar: i, r: t[i] === 3 ? 3 : t[i] === 2 ? 2 : 1 };
    if (svar.r === 3) svar.skip = { id: egen.flate[mot][eier.get(i)].id, c: K.celler(egen.flate[mot][eier.get(i)], n) };
    if (senket.every(Boolean)) svar.alle = 1;
    r.trekk(s, svar); // the shooter cannot answer for the defender
    r.trekk(mot, svar);
    assert.equal(a.S.spill.venter, null);
  }
  assert.equal(a.S.spill.vinner, 0);
  assert.equal(a.S.spill.flate[1], null, "still secret until revealed");
  assert.equal(a.def.nett.ferdig(a.S), false, "not over before both fleets are shown");
  assert.ok(a.def.nett.kanNy(a.S), "«Ny kamp» already allowed");
  r.trekk(1, { avslor: { flate: fl[1], salt: "salt" } });
  r.trekk(0, { avslor: { flate: fl[0], salt: "salt" } });
  r.trekk(0, { avslor: { flate: K.tilfeldigFlate(n), salt: "x" } }); // only once
  assert.deepEqual(somJson(a.S.spill.avslort[1].flate), somJson(fl[1]));
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b, (sp) => [sp.skudd, sp.svar, sp.klar, sp.hash, sp.tur, sp.vinner, sp.avslort]);
  likt(a, r.sen(1), (sp) => [sp.skudd, sp.svar, sp.vinner, sp.avslort]);
});

// Tries every square name in order until the seat's move is played (the rest are ignored alike).
const forsokRuter = (r, sete, navn, lagt) => {
  for (const s of navn) {
    r.trekk(sete, s);
    if (lagt()) return true;
  }
  return false;
};
const RUTENAVN = Array.from({ length: 64 }, (_, s) => "abcdefgh"[s & 7] + ((s >> 3) + 1));

test("Reversi: a whole game on two phones, out-of-turn and illegal discs ignored, black alternates per match", () => {
  const r = rom("reversi", 2, { mal: 1, prikker: true });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().starter, 0, "the host has black in match 1");
  r.trekk(1, { s: "d3" }); // white first: ignored
  r.trekk(0, { s: "a1" }); // flips nothing: ignored
  r.trekk(0, { s: "zz" });
  r.trekk(0, { runde: 1 }); // the game is not over: ignored
  assert.equal(sp().trekk.length, 0);
  for (let steg = 0; steg < 100 && !sp().resultat; steg++) {
    const tur = a.def.nett.tur(a.S);
    const n = sp().trekk.length;
    assert.ok(forsokRuter(r, tur, RUTENAVN.map((s) => ({ s })), () => sp().trekk.length > n), "no legal square");
  }
  assert.ok(sp().resultat, "the game did not end");
  assert.ok(a.def.nett.ferdig(a.S), "«Ett parti»: the match is over");
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(sp().poeng[0] + sp().poeng[1] + sp().uavgjort, 1);
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt", "a finished match, replayed: the result");
  assert.equal(rom("reversi", 2, { mal: 1 }, 20261115, 2).tlf[0].S.spill.starter, 1, "match 2: the guest has black");
  const r3 = rom("reversi", 2, { mal: 3 });
  assert.equal(r3.tlf[0].S.spill.mal, 3);
});

// A game's pure rules, loaded without the kit (the file exports them as window[navn] then).
function regler(id, navn) {
  const window = {};
  const kontekst = { window, performance, setTimeout, clearTimeout, console };
  vm.createContext(kontekst);
  vm.runInContext(readFileSync(join(ROT, "rusj/spill", id, "spill.js"), "utf8"), kontekst);
  return window[navn];
}

test("Bonden: «først til 3» on two phones, taken cells and out-of-turn marks ignored, the opener alternates", () => {
  const r = rom("bonden", 2, { variant: "tre", mal: 3 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().starter, 0);
  for (let steg = 0; steg < 200 && !a.def.nett.ferdig(a.S); steg++) {
    if (sp().resultat) {
      r.trekk(steg % 2, { runde: 1 });
      continue;
    }
    const tur = a.def.nett.tur(a.S);
    const fri = sp().trekk.length ? [0, 1, 2, 3, 4, 5, 6, 7, 8].find((i) => !sp().trekk.includes(i)) : 0;
    r.trekk(1 - tur, { i: fri }); // not your turn
    r.trekk(tur, { i: 9 }); // no such cell
    if (sp().trekk.length) r.trekk(tur, { i: sp().trekk[0] }); // taken
    r.trekk(tur, { i: "1" });
    r.trekk(tur, { i: fri });
  }
  assert.equal(Math.max(...sp().poeng), 3);
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b);
  likt(a, r.sen(1));
  const r2 = rom("bonden", 2, { variant: "stor", mal: 0 }, 20261115, 2);
  assert.equal(r2.tlf[0].S.spill.starter, 1, "match 2: the guest opens");
  assert.equal(r2.tlf[0].S.spill.variant, "stor");
  r2.trekk(1, { i: 224 });
  r2.trekk(0, { i: 225 }); // off the 15 × 15 board
  assert.deepEqual(somJson(r2.tlf[1].S.spill.trekk), [224]);
});

test("Mølla: a whole game on two phones – mills and captures as one move, illegal moves ignored", () => {
  const { Molle } = regler("molla", "Molla");
  const r = rom("molla", 2, { mal: 1 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().mal, 1);
  r.trekk(1, { m: "a1" }); // black first: ignored
  r.trekk(0, { m: "a1-a4" }); // nothing to move yet: ignored
  r.trekk(0, { m: "x9" });
  r.trekk(0, { m: 5 });
  assert.equal(sp().trekk.length, 0);
  let molle = false;
  for (let steg = 0; steg < 600 && !sp().resultat; steg++) {
    const tur = a.def.nett.tur(a.S);
    const lov = Molle.lovlige(Molle.spillUt(sp().trekk));
    const m = lov.find((x) => x[2] >= 0) || lov[0];
    if (m[2] >= 0) {
      molle = true;
      r.trekk(tur, { m: Molle.tekst([m[0], m[1], -1]) }); // a mill must take a piece: ignored
    }
    r.trekk(1 - tur, { m: Molle.tekst(m) }); // not your turn
    const n = sp().trekk.length;
    r.trekk(tur, { m: Molle.tekst(m) });
    assert.equal(sp().trekk.length, n + 1);
  }
  assert.ok(molle, "no mill was made");
  assert.ok(sp().resultat, "the game did not end");
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b);
  likt(a, r.sen(0));
  assert.equal(rom("molla", 2, {}, 20261115, 2).tlf[1].S.spill.starter, 1, "match 2: the guest has white");
});

test("Såmannen: a whole game of kalaha on two phones – extra turns, captures, empty and foreign pits ignored", () => {
  const { Kalaha } = regler("samannen", "Samannen");
  const r = rom("samannen", 2, { kuler: 6 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().kuler, 6);
  let igjen = false;
  for (let steg = 0; steg < 400 && !sp().resultat; steg++) {
    const tur = a.def.nett.tur(a.S);
    const p = Kalaha.spillUt(sp().kuler, sp().trekk);
    const lov = Kalaha.lovlige(p);
    r.trekk(1 - tur, { i: lov[0] }); // not your turn
    r.trekk(tur, { i: lov[0] < 7 ? 8 : 1 }); // the other side's pit
    r.trekk(tur, { i: 6 }); // a store
    const n = sp().trekk.length;
    r.trekk(tur, { i: lov[lov.length - 1] });
    assert.equal(sp().trekk.length, n + 1);
    if (a.def.nett.tur(a.S) === tur && !sp().resultat) igjen = true;
  }
  assert.ok(igjen, "no extra turn");
  assert.ok(sp().resultat && a.def.nett.ferdig(a.S));
  assert.equal(sp().resultat.lager[0] + sp().resultat.lager[1], 72);
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  assert.equal(rom("samannen", 2, {}, 20261115, 2).tlf[0].S.spill.starter, 1, "match 2: the guest opens");
});

test("Snekkeren: a whole 3 × 3 game on two phones – a box gives another line, drawn and foreign lines ignored", () => {
  const { Boks } = regler("snekkeren", "Snekkeren");
  const r = rom("snekkeren", 2, { n: 3 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().n, 3);
  let igjen = false;
  for (let steg = 0; steg < 100 && !sp().resultat; steg++) {
    const tur = a.def.nett.tur(a.S);
    const lov = Boks.lovlige(Boks.spillUt(sp().n, sp().trekk));
    r.trekk(1 - tur, { l: lov[0] }); // not your turn
    if (sp().trekk.length) r.trekk(tur, { l: sp().trekk[0] }); // drawn already
    r.trekk(tur, { l: 24 }); // no such line on 3 × 3
    r.trekk(tur, { l: "0" });
    const n = sp().trekk.length;
    r.trekk(tur, { l: lov[0] });
    assert.equal(sp().trekk.length, n + 1);
    if (a.def.nett.tur(a.S) === tur && !sp().resultat) igjen = true;
  }
  assert.ok(igjen, "no box was closed");
  assert.equal(sp().trekk.length, 24);
  assert.equal(sp().resultat.bokser[0] + sp().resultat.bokser[1], 9);
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b);
  likt(a, r.sen(0));
  assert.equal(rom("snekkeren", 2, { n: 9 }, 20261115, 2).tlf[0].S.spill.n, 4, "an unknown size: 4 × 4");
  assert.equal(rom("snekkeren", 2, {}, 20261115, 2).tlf[1].S.spill.starter, 1, "match 2: the guest opens");
});

test("Dam: a whole game on two phones – forced captures, multi-jumps as one move, illegal moves ignored", () => {
  const { Dam } = regler("dam", "Dam");
  const r = rom("dam", 2, { mal: 1 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().starter, 0, "the host has white in match 1");
  r.trekk(1, { m: "b6-a5" }); // black first: ignored
  r.trekk(0, { m: "a1-b2" }); // occupied: ignored
  r.trekk(0, { m: "c3-c4" }); // not diagonal: ignored
  r.trekk(0, { m: 12 });
  assert.equal(sp().trekk.length, 0);
  let slag = false;
  for (let steg = 0; steg < 400 && !sp().resultat; steg++) {
    const tur = a.def.nett.tur(a.S);
    const p = Dam.lastParti(Dam.START, sp().trekk);
    // The longest capture there is, else the first move (so the game ends in a win, not a draw).
    const m = p.lovlige.slice().sort((x, y) => y.slag.length - x.slag.length)[0];
    if (m.slag.length) {
      slag = true;
      // A capture is mandatory: the same piece stepping to the first square it jumps to is ignored.
      r.trekk(tur, { m: `${Dam.navn(m.fra)}-${Dam.navn(m.sti[0])}` });
    }
    r.trekk(1 - tur, { m: Dam.notasjon(m) }); // not your turn
    const n = sp().trekk.length;
    r.trekk(tur, { m: Dam.notasjon(m) });
    assert.equal(sp().trekk.length, n + 1);
  }
  assert.ok(slag, "no capture");
  assert.ok(sp().resultat, "the game did not end");
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  const r2 = rom("dam", 2, { mal: 3 }, 20261115, 2);
  assert.equal(r2.tlf[0].S.spill.starter, 1, "match 2: the guest has white");
  assert.equal(r2.tlf[0].S.spill.mal, 3);
});

test("Stigespillet: a whole game for three on three phones – the same dice, out-of-turn throws ignored", () => {
  const r = rom("stigespillet", 3, { brett: "jul", seks: true, eksakt: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().seter.length, 3);
  assert.equal(sp().brett, "jul");
  assert.equal(sp().tur, 0, "the host begins match 1");
  let seks = false;
  let stige = false;
  for (let steg = 0; steg < 3000 && !sp().ferdig; steg++) {
    const tur = sp().tur;
    r.trekk((tur + 1) % 3, { kast: 1 }); // not your turn
    r.trekk(tur, { kast: 2 });
    r.trekk(tur, { flytt: 1 });
    const n = sp().stat.kast;
    r.trekk(tur, { kast: 1 });
    assert.equal(sp().stat.kast, n + 1);
    if (sp().terning === 6 && !sp().ferdig) {
      seks = true;
      assert.equal(sp().tur, tur, "a six: the same one again");
    }
    if (sp().siste.via === "stige") stige = true;
  }
  assert.ok(sp().ferdig && sp().pos[sp().vinner] === 100, "nobody reached 100");
  assert.ok(seks && stige);
  assert.ok(a.def.nett.ferdig(a.S));
  r.trekk(sp().tur, { kast: 1 }); // after the end: ignored
  likt(a, b);
  likt(a, c);
  const sen = r.sen(2);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  assert.equal(rom("stigespillet", 3, {}, 20261115, 2).tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
  assert.equal(rom("stigespillet", 2, {}, 20261115, 4).tlf[0].S.spill.tur, 1);
});

test("Lykkegrisen: a whole game to 5000 for three on three phones – every roll, die and «Stopp» a move", () => {
  const L = regler("lykkegrisen", "RusjLykkegrisen");
  const r = rom("lykkegrisen", 3, { mal: 5000, tabell: "faste", inngang: 500, straff: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().antall, 3);
  assert.equal(sp().mal, 5000);
  assert.equal(sp().tur, 0, "the host begins match 1");
  r.trekk(0, { stopp: 1 }); // nothing to write down yet
  r.trekk(1, { kast: 1 }); // not your turn
  assert.equal(sp().terninger.length, 0);
  let tomt = false;
  let inngang = false;
  for (let steg = 0; steg < 20000 && !a.def.nett.ferdig(a.S); steg++) {
    const tur = sp().tur;
    if (sp().status === "kast") {
      r.trekk((tur + 1) % 3, { kast: 1 }); // not your turn
      r.trekk(tur, { kast: 1 });
      continue;
    }
    if (sp().status === "tomt") {
      tomt = true;
      r.trekk(tur, { kast: 1 }); // the turn is lost: no more rolls
      r.trekk(tur, { neste: 1 });
      continue;
    }
    // Choose: first one die by hand (and back), then the best; stop at 600 (or the entry score).
    r.trekk(tur, { velg: 99 });
    r.trekk(tur, { velg: 0 });
    r.trekk(tur, { velg: 0 });
    assert.ok(!sp().valgt[0]);
    r.trekk(tur, { beste: 1 });
    const v = L.verdi(sp().terninger.filter((_, i) => sp().valgt[i]), sp().tabell);
    const poeng = sp().turPoeng + v;
    if (!sp().inne[tur] && poeng < 500) {
      const n = sp().logg[tur].length;
      r.trekk(tur, { stopp: 1 }); // below the entry score: ignored
      assert.equal(sp().logg[tur].length, n);
      inngang = true;
    }
    if (poeng >= 600 && (sp().inne[tur] || poeng >= 500)) r.trekk(tur, { stopp: 1 });
    else r.trekk(tur, { kast: 1 });
  }
  assert.ok(sp().klar, "the last round did not end");
  assert.ok(a.def.nett.ferdig(a.S));
  assert.ok(Math.max(...sp().totaler) >= 5000);
  assert.ok(tomt && inngang);
  likt(a, b);
  likt(a, c);
  const sen = r.sen(1);
  likt(a, sen, (x) => ({ ...x, ferdig: true, resultat: null }));
  assert.ok(sen.S.spill.ferdig && sen.def.nett.skjerm(sen.S) === "slutt", "a finished match, replayed: the result");
  assert.equal(rom("lykkegrisen", 3, {}, 20261115, 2).tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
});

test("Låsesmeden: two secret codes, guesses in turn answered by the owner's phone, the fair rule, the reveal", async () => {
  const { createHash } = await import("node:crypto");
  const hash = (kode, salt) => createHash("sha256").update(JSON.stringify({ kode, salt })).digest("hex");
  const sov = () => new Promise((ok) => setTimeout(ok, 30));
  // The check of a revealed code is a hash made by the browser's crypto, off the main thread: wait
  // for its mark on the end screen (a fixed 30 ms lost the race on a busy build machine).
  const ventPa = async (les, re) => {
    for (let i = 0; i < 100 && !re.test(les()); i++) await sov();
  };
  // One match: each seat guesses by its own plan (from its history); svarFeil: B's lock lies once.
  const kamp = (koder, plan, o = {}) => {
    const r = rom("lasesmeden", 2, { niva: 2 }, 20261115, o.kamp || 1);
    const [a, b] = r.tlf;
    const M = a.window.Lasesmeden;
    // (What «Lås koden» keeps on each phone: the code and its salt.)
    for (const [p, i] of [[a, 0], [b, 1]]) Object.assign(p.S.spill, { egen: koder[i].slice(), salt: "salt" + i });
    assert.equal(a.def.nett.skjerm(a.S), "lag");
    r.trekk(0, { gjett: [0, 0, 0, 0] }); // nobody is ready: ignored
    r.trekk(0, { klar: hash(koder[0], "salt0") });
    r.trekk(0, { klar: "f".repeat(64) }); // only once
    assert.equal(a.S.spill.hash[0], hash(koder[0], "salt0"));
    assert.equal(a.def.nett.skjerm(a.S), "spill");
    assert.equal(b.def.nett.skjerm(b.S), "lag", "B is still making its code");
    assert.equal(a.def.nett.tur(a.S), null);
    r.trekk(1, { klar: hash(koder[1], "salt1") });
    assert.equal(a.def.nett.tur(a.S), a.S.spill.starter);
    for (let steg = 0; steg < 40 && !a.S.spill.resultat; steg++) {
      const s = a.def.nett.tur(a.S);
      const eier = 1 - s;
      const k = a.S.spill.runder[s].gjett.length;
      const g = somJson(plan[s](a.S.spill.runder[s].gjett, M));
      r.trekk(eier, { gjett: g }); // not your turn
      r.trekk(s, { gjett: [9, 0, 0, 0] }); // no such colour
      r.trekk(s, { gjett: g });
      assert.deepEqual(somJson(a.S.spill.venter), { s, k, gjett: g });
      assert.equal(a.def.nett.tur(a.S), null, "nobody's turn while the lock answers");
      r.trekk(s, { gjett: g }); // waiting for the answer
      const v = M.vurder(koder[eier], g);
      const svar = o.svarFeil && eier === 1 && k === 0 ? { svar: k, s: v.svart === 0 ? 1 : 0, h: 0 } : { svar: k, s: v.svart, h: v.hvit };
      r.trekk(s, svar); // the guesser cannot answer for the owner
      r.trekk(eier, { ...svar, svar: k + 1 }); // another guess's number
      r.trekk(eier, { svar: k, s: 3, h: 1 }); // impossible
      assert.equal(a.S.spill.runder[s].gjett.length, k);
      r.trekk(eier, svar);
      assert.equal(a.S.spill.runder[s].gjett.length, k + 1);
    }
    return { r, a, b, M };
  };
  const kodene = [[0, 1, 2, 3], [5, 5, 4, 4]];
  const smart = (hist, M) => M.mulige(2, hist)[0] || [0, 0, 0, 0]; // (after a lie nothing fits)
  const dum = (hist) => [hist.length % 6, 0, 0, 0];
  // A (the host, first) cracks the code; B gets its guess of the same number and misses: A wins.
  const { r, a, b } = kamp(kodene, [smart, dum]);
  const sp = () => a.S.spill;
  assert.equal(sp().resultat.vinner, 0);
  assert.equal(sp().runder[0].gjett.length, sp().runder[1].gjett.length, "the same number of guesses");
  assert.ok(sp().runder[0].lost && !sp().runder[1].lost);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(b.S.spill.egen.join(), "5,5,4,4");
  assert.equal(a.S.spill.avslort[1], null, "A does not know B's code before the reveal");
  assert.ok(!a.def.nett.ferdig(a.S) && a.def.nett.kanNy(a.S));
  r.trekk(1, { avslor: { kode: [5, 5, 4, 4], salt: "salt1" } });
  r.trekk(0, { avslor: { kode: [0, 1, 2, 3], salt: "salt0" } });
  r.trekk(0, { avslor: { kode: [1, 1, 1, 1], salt: "x" } }); // only once
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b, (x) => [x.klar, x.hash, x.runder.map((y) => [y.gjett, y.lost]), x.tur, x.resultat, x.avslort]);
  const sen = r.sen(1);
  likt(a, sen, (x) => [x.klar, x.hash, x.runder.map((y) => y.gjett), x.resultat, x.avslort]);
  assert.ok(sen.S.spill.mistet, "a phone without its code knows it");
  a.def.nett.etter(a.S, {});
  await ventPa(() => a.def.skjermer.slutt.vis(a.S), /✓/);
  assert.match(a.def.skjermer.slutt.vis(a.S), /✓/, "A checks B's code against every answer");
  // B cracks with the same number of guesses: a draw. Only B cracks: B wins (also when B began).
  assert.equal(kamp([[1, 2, 3, 4], [1, 2, 3, 4]], [smart, smart]).a.S.spill.resultat.vinner, null);
  assert.equal(kamp([[0, 0, 0, 0], [5, 4, 3, 2]], [dum, smart]).a.S.spill.resultat.vinner, 1);
  const k2 = kamp(kodene, [dum, smart], { kamp: 2 });
  assert.equal(k2.a.S.spill.starter, 1, "match 2: the guest guesses first");
  assert.equal(k2.a.S.spill.resultat.vinner, 1);
  // Nobody cracks within the ten guesses: a draw.
  const ingen = kamp(kodene, [dum, dum]).a.S.spill;
  assert.ok(ingen.resultat.vinner === null && ingen.runder.every((x) => x.gjett.length === 10 && !x.lost));
  // A lock that lied about one answer is caught at the reveal.
  const l = kamp(kodene, [smart, dum], { svarFeil: true });
  for (const i of [1, 0]) l.r.trekk(i, { avslor: { kode: kodene[i], salt: "salt" + i } });
  l.a.def.nett.etter(l.a.S, {});
  await ventPa(() => l.a.def.skjermer.slutt.vis(l.a.S), /⚠/);
  assert.match(l.a.def.skjermer.slutt.vis(l.a.S), /⚠/);
});

test("Tavla: a match to 3 with the cube on two phones – the same dice, whole turns checked, doubles taken and dropped", () => {
  const T = regler("tavla", "RusjTavla");
  const r = rom("tavla", 2, { mal: 3, kube: true });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().mal, 3);
  assert.ok(sp().apning && sp().kast[0] !== sp().kast[1], "the opening roll: one die each");
  assert.equal(sp().tur, sp().kast[0] > sp().kast[1] ? 0 : 1);
  const rnd = T.rng(7);
  let doblinger = 0;
  let delvis = false;
  for (let steg = 0; steg < 4000 && !a.def.nett.ferdig(a.S); steg++) {
    const s = sp().tur;
    if (sp().resultat) {
      r.trekk(steg % 2, { kast: 1 }); // the game is over: no rolls
      r.trekk(steg % 2, { neste: 1 });
      continue;
    }
    if (sp().tilbud >= 0) {
      const d = sp().tilbud;
      assert.equal(a.def.nett.tur(a.S), 1 - d, "the one who must answer has the turn");
      r.trekk(d, { ta: 1 }); // the one who offered cannot answer
      assert.equal(sp().tilbud, d);
      r.trekk(1 - d, doblinger === 1 ? { ta: 1 } : { slipp: 1 });
      continue;
    }
    if (!sp().kast) {
      r.trekk(1 - s, { kast: 1 }); // not your turn
      r.trekk(s, { spill: [] }); // no dice yet
      const kan = sp().kube && !sp().crawford && (sp().kubeEier === -1 || sp().kubeEier === s);
      if (doblinger < 2 && kan && steg > 20 * (doblinger + 1)) {
        doblinger++;
        r.trekk(s, { doble: 1 });
        assert.equal(sp().tilbud, s);
        continue;
      }
      r.trekk(s, { kast: 1 });
      continue;
    }
    const liste = T.velgTrekk(Int8Array.from(sp().pos), s, sp().rest, 2, rnd).map((m) => [m.f, m.t, m.d]);
    if (liste.length) {
      const n = sp().tur;
      r.trekk(s, { spill: liste.slice(0, -1) }); // not the whole play
      r.trekk(s, { spill: [[25, 1, 1]] }); // nonsense
      r.trekk(1 - s, { spill: liste }); // not your turn
      assert.ok(sp().kast && sp().tur === n);
      delvis = true;
    }
    r.trekk(s, { spill: liste });
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(Math.max(...sp().poeng) >= 3);
  assert.equal(doblinger, 2, "one double taken, one dropped");
  assert.ok(delvis);
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen, (x) => ({ ...x, ferdig: true }));
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt", "a finished match, replayed: the result");
  const r2 = rom("tavla", 2, { mal: 9 }, 20261115, 2);
  assert.equal(r2.tlf[0].S.spill.mal, 1, "an unknown length: one game");
  likt(r2.tlf[0], r2.tlf[1]);
});

// A seeded chance for the phone players the tests let move.
const tilfeldigFra = (fro) => {
  let x = fro;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
};

test("Hopperen: three phones, one leaves – its pegs go, its turns are skipped – the other two play to the end", () => {
  const { Stjerne, Motor } = regler("hopperen", "Hopperen");
  const r = rom("hopperen", 3, {});
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const parti = () => Stjerne.spillUt(sp().plasser, sp().forste, sp().trekk, sp().seter);
  assert.equal(sp().plasser, 3);
  assert.deepEqual(somJson(sp().seter), [0, 2, 4]);
  assert.equal(a.def.nett.tur(a.S), 0, "the host begins match 1");
  const forste = Motor.velg(parti(), { niva: 2, tilfeldig: tilfeldigFra(1) });
  r.trekk(1, { m: forste }); // not your turn (and not your peg)
  r.trekk(0, { m: [forste[0], forste[0]] }); // nowhere
  r.trekk(0, { m: "x" });
  r.trekk(0, { m: [forste[0], 200] });
  assert.equal(sp().trekk.length, 0);
  const rnd = tilfeldigFra(7);
  let ute = false;
  for (let steg = 0; steg < 3000 && !a.def.nett.ferdig(a.S); steg++) {
    const p = parti();
    const s = p.tur;
    if (!ute && sp().trekk.length >= 12 && s === 1) {
      r.trekk(1, { $: "borte" }); // seat 1 leaves in the middle of its turn
      r.trekk(1, { $: "borte" }); // (only once)
      ute = true;
      const q = parti();
      assert.equal(Array.from(q.b).filter((x) => x === 1).length, 0, "its pegs are off the board");
      assert.equal(q.tur, 2, "its turn is skipped");
      assert.equal(a.def.nett.tur(a.S), 2);
      continue;
    }
    const m = Motor.velg(p, { niva: 2, tilfeldig: rnd });
    if (ute) r.trekk(1, { m }); // a seat that left plays no more
    const n = sp().trekk.length;
    r.trekk(s, { m });
    assert.equal(sp().trekk.length, n + 1);
    if (ute) assert.notEqual(parti().tur, 1);
  }
  assert.ok(ute && a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok([0, 2].includes(sp().resultat.vinner));
  assert.equal(sp().resultat.grunn, "mal");
  assert.equal(sp().resultat.plass[2], 1, "the seat that left is last");
  likt(a, b);
  likt(a, c);
  const sen = r.sen(2);
  likt(a, sen, (x) => ({ ...x, ferdig: true }));
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt", "a finished match, replayed: the result");
  // Five players: the top point stays empty. Two of three leave: the last one wins.
  assert.deepEqual(somJson(rom("hopperen", 5, {}).tlf[0].S.spill.seter), [0, 1, 2, 4, 5]);
  const r3 = rom("hopperen", 3, {});
  r3.trekk(2, { $: "borte" });
  r3.trekk(0, { $: "borte" });
  assert.deepEqual(somJson(r3.tlf[1].S.spill.resultat), { vinner: 1, grunn: "borte", plass: [1, 0, 2], iMal: [0, 0, 0] });
  assert.ok(r3.tlf[1].def.nett.ferdig(r3.tlf[1].S));
  assert.equal(rom("hopperen", 3, {}, 20261115, 2).tlf[0].S.spill.forste, 1, "match 2: the next seat begins");
});

test("Dobbelsekseren: draw dominoes to 50 for three phones, one leaves mid-round – its tiles go – the others play on", () => {
  const D = regler("dobbelsekseren", "RusjDobbelsekseren");
  const r = rom("dobbelsekseren", 3, { mal: 50, variant: "trekk" });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().n, 3);
  assert.equal(sp().mal, 50);
  assert.deepEqual(somJson(sp().r.hender.map((h) => h.length)), [5, 5, 5], "draw game for three: five each");
  assert.ok(sp().r.krav, "the first round opens with the highest double");
  // One move by the rules, as a player would: the first tile that fits, else draw, else pass.
  const trekk = () => {
    const x = sp().r;
    const lov = D.trekk(x.hender[x.tur], x.rekke, x.krav);
    if (lov.length) return { legg: somJson(x.hender[x.tur][lov[0].i]), side: lov[0].side };
    return sp().variant === "trekk" && x.bunke.length ? { trekk: 1 } : { pass: 1 };
  };
  const t0 = trekk();
  r.trekk((sp().r.tur + 1) % 3, t0); // not your turn
  r.trekk(sp().r.tur, { legg: [7, 7], side: "s" }); // no such tile
  r.trekk(sp().r.tur, { pass: 1 }); // a tile fits: no passing
  r.trekk(sp().r.tur, { trekk: 1 }); // … and no drawing
  r.trekk(sp().r.tur, { runde: 1 }); // the round is not over
  assert.equal(sp().r.logg.length, 0);
  let ute = false;
  let trukket = false;
  for (let steg = 0; steg < 3000 && !a.def.nett.ferdig(a.S); steg++) {
    if (sp().r.resultat) {
      r.trekk(steg % 3, { runde: 1 });
      continue;
    }
    if (!ute && sp().runde === 1 && sp().r.logg.length >= 4) {
      const s = sp().r.tur;
      const i = sp().r.hender[s].length;
      r.trekk(s, { $: "borte" }); // the seat on turn leaves
      ute = true;
      assert.equal(sp().r.hender[s].length, 0);
      assert.equal(sp().r.vekk.length, i, "its tiles left the game");
      assert.notEqual(sp().r.tur, s, "its turn is skipped");
      continue;
    }
    const t = trekk();
    if (t.trekk) trukket = true;
    r.trekk(sp().r.tur, t);
  }
  assert.ok(ute && trukket);
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(Math.max(...sp().poeng) >= 50);
  likt(a, b);
  likt(a, c);
  const sen = r.sen(1);
  likt(a, sen, (x) => ({ ...x, ferdig: true }));
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt", "a finished match, replayed: the result");
  // Block dominoes to 100 for three: the opener leaves at once (any tile opens then); the next
  // round is dealt to the two left, seven each (one round of two cannot reach 100).
  const r4 = rom("dobbelsekseren", 3, { mal: 100, variant: "blokk" });
  const x4 = () => r4.tlf[0].S.spill;
  const aapner = x4().r.tur;
  r4.trekk(aapner, { $: "borte" });
  assert.equal(x4().r.krav, null);
  for (let steg = 0; steg < 200 && !x4().r.resultat; steg++) {
    const x = x4().r;
    const lov = D.trekk(x.hender[x.tur], x.rekke, x.krav);
    assert.notEqual(x.tur, aapner);
    r4.trekk(x.tur, lov.length ? { legg: somJson(x.hender[x.tur][lov[0].i]), side: lov[0].side } : { pass: 1 });
  }
  assert.ok(x4().r.resultat && x4().r.resultat.vinner !== aapner);
  r4.trekk(aapner, { runde: 1 }); // a seat that left taps nothing
  assert.equal(x4().runde, 1);
  r4.trekk((aapner + 1) % 3, { runde: 1 });
  assert.equal(x4().runde, 2);
  assert.deepEqual(somJson(x4().r.hender.map((h) => h.length)), [0, 1, 2].map((s) => (s === aapner ? 0 : 7)));
  likt(r4.tlf[0], r4.tlf[1]);
  likt(r4.tlf[0], r4.sen(2));
  // Block dominoes for two: seven each; a blocked round goes to the lightest hand.
  const r2 = rom("dobbelsekseren", 2, { mal: "en", variant: "blokk" }, 20261115, 2);
  assert.deepEqual(somJson(r2.tlf[0].S.spill.r.hender.map((h) => h.length)), [7, 7]);
  for (let steg = 0; steg < 200 && !r2.tlf[0].def.nett.ferdig(r2.tlf[0].S); steg++) {
    const x = r2.tlf[0].S.spill.r;
    const lov = D.trekk(x.hender[x.tur], x.rekke, x.krav);
    r2.trekk(x.tur, lov.length ? { legg: somJson(x.hender[x.tur][lov[0].i]), side: lov[0].side } : { pass: 1 });
  }
  assert.ok(r2.tlf[0].def.nett.ferdig(r2.tlf[0].S) && r2.tlf[0].S.spill.r.resultat, "«Én runde»: the match is over");
  likt(r2.tlf[0], r2.tlf[1]);
});

test("Meyer: a whole match for three on three phones – the roll is a move, the claim and the answer too; out-of-turn and impossible moves ignored", () => {
  const M = regler("meyer", "RusjMeyer");
  const r = rom("meyer", 3, { liv: 3, felles: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.deepEqual(somJson(sp().liv), [3, 3, 3]);
  assert.equal(sp().tur, 0, "the host begins match 1");
  r.trekk(1, { rist: 1 }); // not your turn
  r.trekk(0, { meld: "64" }); // nothing rolled yet
  assert.equal(sp().fase, "rist");
  let loftet = 0;
  let trodd = 0;
  for (let steg = 0; steg < 2000 && sp().vinner == null; steg++) {
    const s = sp();
    if (s.fase === "rist") {
      r.trekk(s.tur, { rist: 1 });
      assert.equal(s.fase, "skjult");
      assert.ok(s.kast.every((x) => x >= 1 && x <= 6));
      continue;
    }
    if (s.fase === "skjult") {
      const lov = M.lovlige(s.melding && s.melding.v, s.felles);
      const ekte = M.verdi(s.kast[0], s.kast[1]);
      r.trekk(s.tur, { meld: "99" }); // no such value
      r.trekk((s.tur + 1) % 3, { meld: lov[0] }); // not yours to say
      r.trekk(s.tur, { meld: lov.includes(ekte) ? ekte : lov.filter((v) => v !== M.FELLES).at(-1) || lov[0] });
      assert.equal(s.fase, "svar");
      continue;
    }
    if (s.fase === "svar") {
      const sv = M.svarer(s);
      r.trekk(s.tur, { svar: "loft" }); // the claimer cannot answer
      if (s.melding.v === M.MEYER) r.trekk(sv, { svar: "tro" }); // Meyer cannot be believed
      const valg = s.melding.v === M.MEYER ? "godta" : steg % 3 === 0 ? "tro" : "loft";
      r.trekk(sv, { svar: valg });
      if (valg === "loft") loftet++;
      if (valg === "tro") trodd++;
      continue;
    }
    r.trekk((s.starter + 1) % 3, { runde: 1 }); // only the one who begins
    r.trekk(s.starter, { runde: 1 });
  }
  assert.ok(sp().vinner != null, "nobody won");
  assert.ok(loftet && trodd);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(sp().tur, { rist: 1 }); // after the end: ignored
  likt(a, b, (x) => ({ ...x, valgt: null }));
  likt(a, c, (x) => ({ ...x, valgt: null }));
  const sen = r.sen(1);
  likt(a, sen, (x) => ({ ...x, ferdig: true, valgt: null }));
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt", "a finished match, replayed: the result");
  assert.equal(rom("meyer", 3, {}, 20261115, 2).tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
  assert.equal(rom("meyer", 2, {}).tlf[0].S.spill.maksLiv, 6);
});

test("Meyer: a seat that leaves is out, the next one takes the cup, and the last one standing wins", () => {
  const r = rom("meyer", 3, { liv: 6 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  r.trekk(0, { rist: 1 });
  r.trekk(0, { meld: "41" });
  r.trekk(1, { svar: "tro" });
  r.trekk(1, { rist: 1 });
  assert.equal(sp().tur, 1);
  assert.equal(sp().fase, "skjult");
  r.borte(1); // B leaves with the dice under its cup: C must beat 41 from a fresh roll
  assert.equal(sp().liv[1], 0);
  assert.equal(sp().tur, 2);
  assert.equal(sp().fase, "rist");
  assert.equal(sp().melding.v, "41");
  assert.equal(a.def.nett.tur(a.S), 2);
  r.trekk(1, { rist: 1 }); // gone: ignored
  assert.equal(sp().fase, "rist");
  r.trekk(2, { rist: 1 });
  r.trekk(2, { meld: "21" });
  assert.equal(a.def.nett.tur(a.S), 0, "A answers C, past B");
  likt(a, c, (x) => ({ ...x, valgt: null }));
  r.borte(2); // one left: A wins
  assert.equal(sp().vinner, 0);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.deepEqual(somJson(sp().forlot), [1, 2]);
  const sen = r.sen(0);
  likt(a, sen, (x) => ({ ...x, ferdig: true, valgt: null }));
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
});

// Elefanten's player: turns the first card it has not seen, then its mate – or, every third move, a
// card that is not the mate (a miss). Returns false when nothing was turned.
function elefantTrekk(r, steg, p = r.tlf[0]) {
  const sp = p.S.spill;
  const tur = sp.tur;
  const fri = sp.kort.map((_, i) => i).filter((i) => sp.funnet[i] < 0 && !sp.opp.includes(i));
  if (!sp.opp.length) {
    r.trekk(tur, { snu: fri[0] });
    return true;
  }
  const a = sp.opp[0];
  const make = fri.find((i) => sp.kort[i] === sp.kort[a]);
  const bom = fri.find((i) => sp.kort[i] !== sp.kort[a]);
  r.trekk(tur, { snu: steg % 3 === 0 && bom != null ? bom : make });
  return true;
}

test("Elefanten: a whole board for two on two phones – the same deal, a pair gives another turn, taken and foreign cards ignored", () => {
  const r = rom("elefanten", 2, { tema: "dyr", kort: 12, kikk: false });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().kort.length, 14, "two players: an odd number of pairs (12 → 14 cards)");
  assert.deepEqual(somJson(sp().kort), somJson(b.S.spill.kort), "the same deal on both phones");
  assert.equal(sp().tur, 0);
  r.trekk(1, { snu: 0 }); // not your turn
  r.trekk(0, { snu: 14 }); // no such card
  r.trekk(0, { snu: "1" });
  assert.equal(sp().opp.length, 0);
  let ekstra = false;
  let bom = false;
  for (let steg = 0; steg < 200 && !sp().ferdig; steg++) {
    const tur = sp().tur;
    const par = sp().poeng.reduce((s, p) => s + p, 0);
    if (sp().opp.length) r.trekk(tur, { snu: sp().opp[0] }); // the card already up
    elefantTrekk(r, steg);
    if (sp().poeng.reduce((s, p) => s + p, 0) > par && sp().tur === tur) ekstra = true;
    if (sp().tur !== tur) bom = true;
  }
  assert.ok(sp().ferdig, "the board was not cleared");
  assert.ok(ekstra && bom);
  assert.equal(sp().poeng[0] + sp().poeng[1], 7);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  likt(a, b);
  likt(a, r.sen(1));
  const r2 = rom("elefanten", 2, { tema: "dyr", kort: 12 }, 20261115, 2);
  assert.equal(r2.tlf[0].S.spill.tur, 1, "match 2: the guest begins");
  assert.notDeepEqual(somJson(rom("elefanten", 2, { tema: "dyr", kort: 12 }, 7).tlf[0].S.spill.kort), somJson(sp().kort), "another seed, another deal");
  assert.equal(rom("elefanten", 4, { tema: "mat", kort: 24 }).tlf[0].S.spill.kort.length, 24);
});

test("Elefanten: level at the top – a tie-break board from the room's chance; a seat that leaves is skipped and cannot win", () => {
  const r = rom("elefanten", 3, { tema: "dyr", kort: 12 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().kort.length, 12);
  // A finds three pairs, misses; B finds three pairs: level at 3 – 3 – 0, a tie-break for A and B.
  const finn = (sete) => {
    const s = sp();
    const i = s.kort.findIndex((k, n) => s.funnet[n] < 0);
    const j = s.kort.findIndex((k, n) => n !== i && s.funnet[n] < 0 && k === s.kort[i]);
    r.trekk(sete, { snu: i });
    r.trekk(sete, { snu: j });
  };
  const bom = (sete) => {
    const s = sp();
    const i = s.kort.findIndex((k, n) => s.funnet[n] < 0);
    const j = s.kort.findIndex((k, n) => s.funnet[n] < 0 && k !== s.kort[i]);
    r.trekk(sete, { snu: i });
    r.trekk(sete, { snu: j });
  };
  finn(0);
  finn(0);
  finn(0);
  bom(0);
  assert.equal(sp().tur, 1);
  finn(1);
  finn(1);
  const forBrett = somJson(sp().kort);
  finn(1);
  assert.equal(sp().omkamp, 1, "level at the top: a tie-break");
  assert.deepEqual(somJson(sp().med), [0, 1]);
  assert.equal(sp().kort.length, 6, "two share the lead: three new pairs");
  assert.notDeepEqual(somJson(sp().kort), forBrett);
  assert.equal(a.def.nett.skjerm(a.S), "omkamp");
  likt(a, b);
  likt(a, c);
  r.trekk(2, { snu: 0 }); // C is not in the tie-break
  assert.equal(sp().opp.length, 0);
  r.trekk(0, { snu: 0 });
  assert.equal(a.def.nett.skjerm(a.S), "spill");
  r.borte(0); // A leaves the tie-break: B is the last one in it, and wins
  assert.ok(b.S.spill.ferdig);
  assert.deepEqual(somJson(b.S.spill.ute), [0]);
  likt(b, c);
  likt(b, r.sen(2));

  // Three play on after one leaves: the turn skips the seat.
  const r3 = rom("elefanten", 3, { tema: "dyr", kort: 12 });
  const s3 = () => r3.tlf[1].S.spill; // (B: A leaves)
  r3.trekk(0, { snu: 0 });
  r3.borte(0); // A leaves with a card up: it goes back, B's turn
  assert.equal(s3().tur, 1);
  assert.equal(s3().opp.length, 0);
  assert.ok(!s3().ferdig);
  r3.trekk(0, { snu: 1 }); // gone: ignored
  assert.equal(s3().opp.length, 0);
  for (let steg = 0; steg < 200 && !s3().ferdig; steg++) {
    assert.notEqual(s3().tur, 0, "the seat that left got the turn");
    if (s3().omkamp && s3().med) assert.ok(!s3().med.includes(0));
    elefantTrekk(r3, steg, r3.tlf[1]);
  }
  assert.ok(s3().ferdig);
  likt(r3.tlf[1], r3.tlf[2]);
  likt(r3.tlf[1], r3.sen(2));
});

// Tidsmaskinen's events in the game's order (files in name order), to know where a card belongs.
const HENDELSER = (() => {
  const d = spillData("tidsmaskinen");
  return Object.keys(d)
    .filter((n) => n.startsWith("hendelser-"))
    .sort()
    .flatMap((n) => d[n]);
})();
// The gaps of the timeline where a card fits (as the game's luker).
const riktigeLuker = (linje, kort) => {
  const a = HENDELSER[kort].a;
  const ut = [];
  for (let g = 0; g <= linje.length; g++) if ((g === 0 || HENDELSER[linje[g - 1]].a <= a) && (g === linje.length || HENDELSER[linje[g]].a >= a)) ut.push(g);
  return ut;
};

test("Tidsmaskinen: first to 5 for three on three phones – the same deck, «Sjekk året» and «Neste» are moves, the last round is played out", () => {
  const r = rom("tidsmaskinen", 3, { kategorier: ["sport", "kultur"], niva: "blandet", mal: 5 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().mal, 5);
  assert.deepEqual(somJson(sp().filter.kategorier), ["sport", "kultur"]);
  assert.ok(sp().linjer.every((l) => l.length === 1));
  assert.deepEqual(somJson(sp().linjer), somJson(b.S.spill.linjer), "the same first cards on every phone");
  assert.ok([...sp().brukt].every((k) => ["sport", "kultur"].includes(HENDELSER[k].k)));
  assert.equal(sp().tur, 0);
  r.trekk(1, { sjekk: 0 }); // not your turn
  r.trekk(0, { sjekk: 5 }); // no such gap
  r.trekk(0, { neste: 1 }); // the year is not checked yet
  assert.equal(sp().fase, "plasser");
  let feil = false;
  for (let steg = 0; steg < 400 && !sp().ferdig; steg++) {
    const s = sp();
    const tur = s.tur;
    const lov = riktigeLuker(s.linjer[tur], s.kort);
    const galt = Array.from({ length: s.linjer[tur].length + 1 }, (_, g) => g).find((g) => !lov.includes(g));
    const g = steg % 4 === 3 && galt != null ? galt : lov[0];
    r.trekk(tur, { sjekk: g });
    assert.equal(s.fase, "svar");
    assert.equal(s.svar.riktig, lov.includes(g));
    if (!s.svar.riktig) feil = true;
    r.trekk(tur, { sjekk: g }); // only once
    r.trekk((tur + 1) % 3, { neste: 1 }); // not yours
    r.trekk(tur, { neste: 1 });
  }
  assert.ok(sp().ferdig, "nobody reached 5");
  assert.ok(feil);
  assert.ok(sp().vinnere.length && sp().vinnere.every((i) => sp().linjer[i].length >= 5));
  assert.equal(new Set(sp().forsok).size, 1, "the round was played to the end: everyone had as many tries");
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  likt(a, b, (x) => ({ ...x, plass: null }));
  likt(a, c, (x) => ({ ...x, plass: null }));
  likt(a, r.sen(2), (x) => ({ ...x, plass: null }));
  const r2 = rom("tidsmaskinen", 3, { mal: 7 }, 20261115, 2);
  assert.equal(r2.tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
  assert.equal(r2.tlf[0].S.spill.mal, 7);
  assert.equal(r2.tlf[0].S.spill.filter.kategorier.length, a.S.spill.filter.kategorier.length + 4, "no categories given: all of them");
});

test("Tidsmaskinen: a seat that leaves is skipped (its card is put aside), and is not ranked", () => {
  const r = rom("tidsmaskinen", 4, { mal: 5 });
  const [, b, , d] = r.tlf;
  const sp = () => b.S.spill;
  const riktig = (sete) => r.trekk(sete, { sjekk: riktigeLuker(sp().linjer[sete], sp().kort)[0] });
  riktig(0);
  r.trekk(0, { neste: 1 });
  assert.equal(sp().tur, 1);
  const kort = sp().kort;
  r.borte(0); // A leaves, not on its turn: nothing else changes
  assert.equal(sp().tur, 1);
  assert.equal(sp().kort, kort);
  riktig(1);
  r.trekk(1, { neste: 1 });
  assert.equal(sp().tur, 2);
  const cKort = sp().kort;
  r.borte(2); // C leaves on its turn: its card is put aside, D draws
  assert.equal(sp().tur, 3);
  assert.notEqual(sp().kort, cKort);
  assert.ok(sp().brukt.includes(cKort));
  assert.equal(sp().fase, "plasser");
  riktig(3);
  r.trekk(3, { neste: 1 });
  assert.equal(sp().tur, 1, "past A");
  assert.equal(sp().runde, 2);
  r.trekk(0, { sjekk: 0 }); // gone: ignored
  assert.equal(sp().fase, "plasser");
  likt(b, d, (x) => ({ ...x, plass: null }));
  likt(b, r.sen(3), (x) => ({ ...x, plass: null }));
  r.borte(3); // one left: the match is over, B wins (A and C are not ranked)
  assert.ok(sp().ferdig);
  assert.deepEqual(somJson(sp().vinnere), [1]);
  assert.equal(b.def.nett.ferdig(b.S), true);
});

// Tieren's cards in the game's order, and one player's move: the right answer for the first open
// item – wrong every fifth time, and «Stopp» with two in the pot.
const TIKORT = (() => {
  const d = spillData("tieren");
  return Object.keys(d)
    .filter((n) => n.startsWith("kort-"))
    .sort()
    .flatMap((n) => d[n]);
})();
function tierTrekk(r, steg, p = r.tlf[0]) {
  const sp = p.S.spill;
  const tur = sp.tur;
  if (sp.pott[tur] >= 2) return r.trekk(tur, { stopp: 1 });
  const kort = TIKORT[sp.kort[sp.runde]];
  const pos = sp.apne.findIndex((x) => !x);
  const fasit = String(kort.a[sp.ring[pos]][1]);
  const valg = kort.t === "ja" ? ["true", "false"] : kort.t === "gruppe" ? kort.v : kort.t === "rekke" ? kort.a.map((_, n) => String(n + 1)) : [...new Set(kort.a.map((x) => String(x[1])))];
  const feil = valg.find((v) => v !== fasit);
  r.trekk(tur, { pos, svar: steg % 5 === 4 && feil ? feil : fasit });
}

test("Tieren: three rounds for three on three phones – the same cards and rings, answers and «Stopp» are moves, the last round ends the match", () => {
  const r = rom("tieren", 3, { kategorier: ["mat", "sport"], niva: "blandet", runder: 3 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().runder, 3);
  assert.ok(sp().kort.every((k) => ["mat", "sport"].includes(TIKORT[k].k)));
  assert.deepEqual(somJson(sp().ring), somJson(c.S.spill.ring), "the same ring on every phone");
  assert.equal(sp().tur, 0);
  r.trekk(1, { pos: 0, svar: "true" }); // not your turn
  r.trekk(0, { pos: 10, svar: "true" }); // no such place
  r.trekk(0, { pos: 0, svar: "tull" }); // no such answer
  r.trekk(0, { stopp: 1 }); // nothing in the pot
  assert.ok(sp().apne.every((x) => !x));
  let rok = false;
  let stoppet = false;
  for (let steg = 0; steg < 400 && !a.def.nett.ferdig(a.S); steg++) {
    if (sp().fase === "ferdig") {
      const neste = a.def.nett.tur(a.S);
      assert.equal(neste, (sp().runde + 1) % 3, "the next seat begins the next round");
      r.trekk((neste + 1) % 3, { runde: sp().runde + 1 }); // not the one who begins
      r.trekk(neste, { runde: sp().runde + 5 }); // not the next round
      assert.equal(sp().fase, "ferdig");
      r.trekk(neste, { runde: sp().runde + 1 });
      assert.equal(sp().fase, "velg");
      assert.equal(sp().tur, neste);
      continue;
    }
    const st = sp().status.slice();
    tierTrekk(r, steg);
    if (sp().status.some((s, i) => s === "ute" && st[i] !== "ute")) rok = true;
    if (sp().status.some((s, i) => s === "stopp" && st[i] !== "stopp")) stoppet = true;
  }
  assert.ok(a.def.nett.ferdig(a.S));
  assert.ok(rok && stoppet);
  assert.equal(sp().logg.length, 3);
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "slutt", "(replayed: the result; live, the last answers show first, then «Til kåringen»)");
  likt(a, b, (x) => ({ ...x, valgt: null }));
  likt(a, c, (x) => ({ ...x, valgt: null }));
  const sen = r.sen(1);
  assert.ok(sen.S.spill.ferdig && sen.def.nett.skjerm(sen.S) === "slutt", "a finished match, replayed: the result");
  const topp = Math.max(...sen.S.spill.sum);
  assert.deepEqual(somJson(sen.S.spill.vinnere), somJson(sen.S.spill.sum.map((p, i) => (p === topp ? i : -1)).filter((i) => i >= 0)));
  assert.equal(rom("tieren", 3, {}, 20261115, 2).tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
});

test("Tieren: a seat that leaves loses its pot, is skipped in this round and the next, and is not ranked", () => {
  const r = rom("tieren", 3, { runder: 3 });
  const [a, b, c] = r.tlf;
  const sp = () => b.S.spill;
  tierTrekk(r, 0, b); // A answers right: 1 in the pot, B's turn
  assert.equal(sp().pott[0], 1);
  assert.equal(sp().tur, 1);
  r.borte(0);
  assert.equal(sp().status[0], "borte");
  assert.equal(sp().pott[0], 0);
  tierTrekk(r, 0, b); // B
  assert.equal(sp().tur, 2);
  tierTrekk(r, 0, b); // C
  assert.equal(sp().tur, 1, "past A");
  r.trekk(0, { stopp: 1 }); // gone: ignored
  likt(b, c, (x) => ({ ...x, valgt: null }));
  r.borte(1); // B leaves on its turn: one left, the match is over (C's points count, A's and B's not)
  assert.ok(c.S.spill.ferdig);
  assert.ok(c.S.spill.vinnere.every((i) => i === 2));
  // Four seats: one leaves between rounds, the round after skips it.
  const r4 = rom("tieren", 4, { runder: 3 });
  const s4 = () => r4.tlf[2].S.spill;
  for (let steg = 0; steg < 100 && s4().fase === "velg"; steg++) tierTrekk(r4, steg, r4.tlf[2]);
  assert.equal(s4().fase, "ferdig");
  r4.borte(1); // the one who begins round 2
  assert.equal(r4.tlf[2].def.nett.tur(r4.tlf[2].S), 2, "round 2 begins with the next seat still in");
  r4.trekk(2, { runde: 1 });
  assert.equal(s4().status[1], "borte");
  for (let steg = 0; steg < 400 && !r4.tlf[2].def.nett.ferdig(r4.tlf[2].S); steg++) {
    if (s4().fase === "ferdig") {
      r4.trekk(r4.tlf[2].def.nett.tur(r4.tlf[2].S), { runde: s4().runde + 1 });
      continue;
    }
    assert.notEqual(s4().tur, 1);
    tierTrekk(r4, steg, r4.tlf[2]);
  }
  likt(r4.tlf[0], r4.tlf[2], (x) => ({ ...x, valgt: null }));
  const sen = r4.sen(3);
  assert.ok(sen.S.spill.ferdig);
  assert.ok(!sen.S.spill.vinnere.includes(1), "the seat that left is not ranked");
  assert.ok(sen.S.spill.status.every((s, i) => i !== 1 || s === "borte"));
});

// Grådigper: one step for the seat on turn – stop at 18 points or when two alike is likely, else one
// more card (the first seat is bolder). A move names the round and the step it was made at.
function gradigTrekk(r, G, p = r.tlf[0]) {
  const sp = p.S.spill;
  const tur = sp.tur;
  const stopp = tur === 0 ? G.poeng(sp.rader[tur]) >= 36 || G.risiko(sp, tur) > 0.45 : G.poeng(sp.rader[tur]) >= 18 || G.risiko(sp, tur) > 0.2;
  r.trekk(tur, stopp ? { stopp: 1, r: sp.runde, n: sp.steg } : { til: 1, r: sp.runde, n: sp.steg });
}

test("Grådigper: a match to 100 for three phones – the same cards everywhere; late, double and out-of-turn taps count for nothing", () => {
  const G = regler("gradigper", "RusjGradigper");
  const r = medSkjerm(rom("gradigper", 3, { mal: 100 }));
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().mal, 100);
  assert.equal(sp().tur, 0, "the host begins match 1");
  assert.ok(sp().rader.every((x) => x.length === 1) && sp().bunke.length === 86, "one card each from a fresh pack");
  likt(a, b);
  likt(a, c);
  const steg = sp().steg;
  const for_ = somJson(sp());
  r.trekk(1, { til: 1, r: 0, n: steg }); // not your turn
  r.trekk(0, { til: 1, r: 0, n: steg + 1 }); // a step that has not come yet
  r.trekk(0, { til: 1, r: 0, n: steg - 1 }); // an old step
  r.trekk(0, { til: 1, r: 1, n: steg }); // another round
  r.trekk(0, { til: 1 }); // no round, no step
  r.trekk(0, { til: 2, r: 0, n: steg }); // not a move
  r.trekk(0, { stopp: "1", r: 0, n: steg });
  r.trekk(0, { runde: 1 }); // the round is not over
  r.trekk(0, null);
  r.trekk(0, "til");
  assert.deepEqual(somJson(sp()), for_, "nothing happened");
  // A takes a card; the same tap sent again (a double tap, a slow line) counts once
  const tapp = { til: 1, r: 0, n: steg };
  r.trekk(0, tapp);
  assert.equal(sp().steg, steg + 1);
  assert.equal(sp().bunke.length, 85);
  const etter = somJson(sp());
  r.trekk(0, tapp);
  r.trekk(sp().tur, tapp); // … also from the seat that has the turn now: the step is an old one
  assert.deepEqual(somJson(sp()), etter);
  likt(a, c);
  let stoppet = false;
  let like = false;
  for (let n = 0; n < 5000 && !a.def.nett.ferdig(a.S); n++) {
    if (sp().fase === "ferdig") {
      const neste = a.def.nett.tur(a.S);
      assert.equal(neste, (sp().runde + 1) % 3, "the next seat deals the next round");
      r.trekk((neste + 1) % 3, { runde: sp().runde + 1 }); // not the one who deals
      r.trekk(neste, { runde: sp().runde + 2 }); // not the next round
      r.trekk(neste, { til: 1, r: sp().runde, n: sp().steg }); // no cards between rounds
      assert.equal(sp().fase, "ferdig");
      r.trekk(neste, { runde: sp().runde + 1 });
      assert.deepEqual([sp().fase, sp().tur, sp().bunke.length], ["spill", neste, 86]);
      r.trekk(neste, { runde: sp().runde }); // the same tap again
      assert.equal(sp().bunke.length, 86);
      continue;
    }
    gradigTrekk(r, G);
    if (sp().siste.hva === "stopp") stoppet = true;
    if (sp().siste.hva === "like") like = true;
    for (const rad of sp().rader) assert.equal(new Set(G.tallene(rad)).size, G.tallene(rad).length);
  }
  assert.ok(a.def.nett.ferdig(a.S) && sp().slutt);
  assert.ok(stoppet && like && sp().logg.length >= 2, "too little of the game was played");
  assert.ok(Math.max(...sp().sum) >= 100);
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "slutt", "(replayed: the result; live, the round is shown first, then «Se kåringen»)");
  const topp = Math.max(...sp().sum);
  assert.deepEqual(somJson(sp().vinnere), somJson(sp().sum.map((p, i) => (p === topp ? i : -1)).filter((i) => i >= 0)));
  likt(a, b);
  likt(a, c);
  const slutt = somJson(sp());
  r.trekk(sp().tur, { til: 1, r: sp().runde, n: sp().steg }); // the match is over
  r.trekk(G.nesteStarter(sp()), { runde: sp().runde + 1 });
  assert.deepEqual(somJson(sp()), slutt);
  const sen = r.sen(1);
  likt(a, sen);
  assert.ok(sen.S.spill.ferdig && sen.def.nett.skjerm(sen.S) === "slutt", "a finished match, replayed: the result");
  assert.equal(rom("gradigper", 3, {}, 20261115, 2).tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
  assert.equal(rom("gradigper", 2, {}).tlf[0].S.spill.mal, 200, "the usual target");
  assert.equal(rom("gradigper", 2, { mal: 7 }).tlf[0].S.spill.mal, 200, "a target the game does not have");
  assert.equal(a.def.nett.oppsettTekst({ mal: 100 }), "Først til 100");
  assert.notDeepEqual(somJson(rom("gradigper", 8, {}, 1).tlf[0].S.spill.rader), somJson(rom("gradigper", 8, {}, 2).tlf[0].S.spill.rader), "another room, another deal");
});

test("Grådigper: a seat that leaves loses the round's cards, is skipped – also as the one who deals – and is not ranked; one left ends the match", () => {
  const G = regler("gradigper", "RusjGradigper");
  const r = medSkjerm(rom("gradigper", 4, { mal: 100 }));
  const [, b, c, d] = r.tlf;
  const sp = () => c.S.spill;
  assert.equal(sp().tur, 0);
  r.borte(0); // A leaves on its turn
  assert.deepEqual(somJson([sp().status[0], sp().rader[0], sp().tur, sp().ute]), ["borte", [], 1, [0]]);
  const for_ = somJson(sp());
  r.trekk(0, { til: 1, r: 0, n: sp().steg }); // gone: ignored
  r.trekk(0, { stopp: 1, r: 0, n: sp().steg });
  assert.deepEqual(somJson(sp()), for_);
  likt(b, c);
  likt(c, d);
  r.trekk(1, { stopp: 1, r: 0, n: sp().steg });
  r.trekk(2, { stopp: 1, r: 0, n: sp().steg });
  assert.equal(sp().tur, 3);
  r.trekk(3, { stopp: 1, r: 0, n: sp().steg });
  assert.equal(sp().fase, "ferdig");
  assert.equal(sp().logg[0].pluss[0], 0, "nothing for the seat that left");
  assert.equal(c.def.nett.tur(c.S), 1, "round 2 is dealt by the next seat …");
  r.borte(1); // … which leaves before it deals
  assert.equal(c.def.nett.tur(c.S), 2, "… then by the next one still in");
  r.trekk(1, { runde: 1 }); // gone
  r.trekk(3, { runde: 1 }); // not the one who deals
  assert.equal(sp().fase, "ferdig");
  r.trekk(2, { runde: 1 });
  assert.deepEqual(somJson([sp().fase, sp().runde, sp().tur, sp().status, sp().bunke.length, sp().rader[0], sp().rader[1]]), ["spill", 1, 2, ["borte", "borte", "med", "med"], 87, [], []]);
  likt(c, d);
  // A phone that comes back in the middle of the round (a reload) has the same table
  r.trekk(2, { til: 1, r: 1, n: sp().steg });
  likt(c, r.sen(3));
  // D leaves: one left – the match is over, and only C can have won
  r.borte(3);
  assert.ok(sp().ferdig && sp().slutt && c.def.nett.ferdig(c.S));
  assert.equal(c.def.nett.skjerm(c.S), "slutt");
  assert.equal(c.def.nett.tur(c.S), null);
  assert.deepEqual(somJson(sp().vinnere), [2], "C, the only one left, wins (an empty list would not do)");
  assert.equal(sp().sum[3], d.S.spill.sum[3]);
  likt(c, d);
  likt(c, r.sen(2));
  // Three seats, one leaves at once: the other two play the match out
  const r3 = medSkjerm(rom("gradigper", 3, { mal: 100 }, 5));
  const p = r3.tlf[0];
  r3.borte(2);
  for (let n = 0; n < 5000 && !p.def.nett.ferdig(p.S); n++) {
    if (p.S.spill.fase === "ferdig") {
      assert.notEqual(p.def.nett.tur(p.S), 2, "the empty seat never deals");
      r3.trekk(p.def.nett.tur(p.S), { runde: p.S.spill.runde + 1 });
      continue;
    }
    assert.notEqual(p.S.spill.tur, 2, "the empty seat never has the turn");
    gradigTrekk(r3, G);
  }
  assert.ok(p.S.spill.ferdig && !p.S.spill.vinnere.includes(2) && Math.max(p.S.spill.sum[0], p.S.spill.sum[1]) >= 100);
  assert.ok(p.S.spill.rader[2].length === 0 && p.S.spill.sum[2] === 0);
  likt(p, r3.tlf[1]);
  likt(p, r3.sen(1));
});

// A phone that plays the room's moves LIVE (okt.gjenspill false) – the game's live branch runs, as on
// a phone that is in the match while it happens – next to the room's phones, which replay. The kit's
// drawing is stood in for: R.vis and R.gaTil draw the screen (the game's own vis) after every move,
// sounds, toasts and the like do nothing. Every move given to r.trekk / r.borte reaches it too.
// tegnes: false for a game whose live branch needs a real page (then the screen is left alone, and
// only the state follows the live path).
// (A live phone marks a match it ended with «Se kåringen» as complete; a replaying phone does not.)
const utenKomplett = (x) => ({ ...x, komplett: null });
function levende(id, r, meg, { antall, oppsett = {}, fro = 20261115, kamp = 1, skjerm = "spill", tegnes = true }) {
  const p = telefon(id, meg, { antall });
  p.vist = [];
  const tegn = () => {
    const sk = p.def.skjermer[p.S.skjerm];
    const html = sk.vis(p.S);
    assert.equal(typeof html, "string", `${p.S.skjerm} on the live phone`);
    p.html = html;
  };
  Object.assign(p.R, {
    vis: () => tegnes && tegn(),
    gaTil(navn) {
      p.S.skjerm = navn;
      p.vist.push(navn);
      if (tegnes) tegn();
    },
    si() {},
    toast() {},
    vibrer() {},
    konfetti() {},
    holdVaken() {},
    slippVaken() {},
    rolig: () => true,
  });
  for (const k of Object.keys(p.R.lyd)) if (typeof p.R.lyd[k] === "function") p.R.lyd[k] = () => {};
  p.window.scrollTo = () => {};
  const okt = (n, gjenspill = false) => ({ n, gjenspill, meg, kamp, fro, oppsett, antall, ute: [...p.ute], rng: n == null ? null : p.R.nett.tilfeldig(fro, n) });
  p.def.nett.start(p.S, okt(null, true));
  p.S.skjerm = skjerm;
  if (tegnes) tegn();
  const trekk = r.trekk.bind(r);
  r.trekk = (sete, t) => {
    trekk(sete, t);
    const n = r.logg.length - 1;
    if (t && t.$ === "borte") {
      if (p.ute.has(sete)) return;
      p.ute.add(sete);
      p.def.nett.borte(p.S, sete, okt(n));
    } else p.def.nett.trekk(p.S, somJson(t), sete, okt(n));
    if (tegnes) tegn();
  };
  return p;
}

test("Grådigper: a phone that plays the match live draws every screen and ends where the replaying phones end; no «Angre», no «Kveldens gjeng»", () => {
  const G = regler("gradigper", "RusjGradigper");
  const r = medSkjerm(rom("gradigper", 3, { mal: 100 }, 777));
  const [a, b] = r.tlf;
  const L = levende("gradigper", r, 1, { antall: 3, oppsett: { mal: 100 }, fro: 777 });
  const sp = () => L.S.spill;
  // (Not ferdig, vinnere or komplett: live phones get to «Kåringen» with a tap.)
  const bord = (x) => ({ ...x, ferdig: null, vinnere: null, komplett: null });
  likt(L, a);
  let stopp = 0;
  for (let n = 0; n < 5000 && !sp().slutt; n++) {
    if (sp().fase === "ferdig") {
      const neste = L.def.nett.tur(L.S);
      if (L.R.nett.erMeg(neste)) assert.match(L.html, /id="gp-neste"/, "the one who deals has «Neste runde»");
      else assert.doesNotMatch(L.html, /id="gp-neste"/);
      r.trekk(neste, { runde: sp().runde + 1 });
      assert.equal(sp().fase, "spill", "the live phone dealt the next round");
      continue;
    }
    const tur = sp().tur;
    // The buttons are this phone's only on its own turn
    assert.equal(/id="gp-til"/.test(L.html), tur === 1, `«Ett til» on the live phone, seat ${tur} on turn`);
    gradigTrekk(r, G, L);
    if (sp().siste && sp().siste.hva === "stopp") {
      stopp++;
      // No «Angre» on the net: not on the screen, not in the state.
      assert.equal(sp().angre, null);
      assert.doesNotMatch(L.html, /data-h="angre"/);
    }
    likt(L, a, bord);
  }
  assert.ok(sp().slutt && !sp().ferdig && stopp > 3, "the match did not reach its end");
  assert.match(L.html, /data-h="kaaring"/, "live: «Se kåringen» after the last round");
  assert.ok(a.S.spill.ferdig, "replayed: «Kåringen» at once");
  // The tap on «Se kåringen» on the live phone: the same result as the replaying phones.
  L.def.handlinger.kaaring(null, null, L.S);
  assert.deepEqual(L.vist.slice(-1), ["slutt"]);
  assert.match(L.html, /data-h="nett-ny"/, "«Ny kamp» on the live phone's «Kåringen»");
  likt(L, a, utenKomplett);
  likt(L, b, utenKomplett);
  assert.ok(sp().vinnere.length >= 1);
  // The phone's own «Kveldens gjeng» and saved game are left alone on the net.
  assert.ok(![...L.lager.keys()].some((k) => /kveld|gradigper\.v/.test(k)), [...L.lager.keys()].join());
  // The «Stopp» button on the net sends (nothing to send here) and never leaves an «Angre» behind.
  const r2 = rom("gradigper", 2, {}, 778);
  const M = levende("gradigper", r2, 0, { antall: 2, fro: 778 });
  M.def.handlinger.stopp(null, null, M.S);
  assert.equal(M.S.spill.angre, null);
  assert.equal(M.S.spill.status[0], "med", "the button alone plays nothing: the move comes from the room");
});

test("Grådigper: a seat that leaves as the match is decided – live and replaying phones rank the same seats", () => {
  // The race the room allows: the last «Stopp» reaches the target, the room still adds «borte» for a
  // seat that leaves before it has heard «ferdig». A replaying phone is at «Kåringen» at once; a live
  // phone gets there with «Se kåringen» – after the «borte».
  const G = regler("gradigper", "RusjGradigper");
  for (const fro of [31, 32, 33, 34, 35, 36]) {
    const r = rom("gradigper", 3, { mal: 100 }, fro);
    const L = levende("gradigper", r, 2, { antall: 3, oppsett: { mal: 100 }, fro });
    const a = r.tlf[0];
    for (let n = 0; n < 5000 && !L.S.spill.slutt; n++) {
      if (L.S.spill.fase === "ferdig") r.trekk(L.def.nett.tur(L.S), { runde: L.S.spill.runde + 1 });
      else gradigTrekk(r, G, L);
    }
    assert.ok(L.S.spill.slutt && !L.S.spill.ferdig && a.S.spill.ferdig);
    // The leader leaves (it would have won), then another seat
    const leder = a.S.spill.vinnere[0];
    r.borte(leder);
    r.borte((leder + 1) % 3);
    L.def.handlinger.kaaring(null, null, L.S);
    assert.deepEqual(somJson(L.S.spill.vinnere), somJson(a.S.spill.vinnere), `seed ${fro}: live and replayed winners differ`);
    assert.deepEqual(somJson(L.S.spill.ute), somJson(a.S.spill.ute));
    likt(L, a, utenKomplett);
    likt(L, r.sen(1), utenKomplett);
    assert.ok(a.S.spill.vinnere.includes(leder), "the match was decided before the seat left: it still counts");
  }
});

test("Grådigper: moves that are ignored – from any seat, before a draw – never change the card that comes", () => {
  // Two rooms with the same seed: in one, every draw is preceded by moves the rules ignore (another
  // seat's «Ett til», an old step, a deal out of time, nonsense). The cards must be the same.
  const G = regler("gradigper", "RusjGradigper");
  const ren = rom("gradigper", 3, { mal: 100 }, 4242);
  const rot = rom("gradigper", 3, { mal: 100 }, 4242);
  const a = ren.tlf[0];
  const x = rot.tlf[0];
  const kort = [];
  for (let n = 0; n < 400 && !a.S.spill.slutt; n++) {
    const sp = a.S.spill;
    if (sp.fase === "ferdig") {
      const neste = a.def.nett.tur(a.S);
      const runde = sp.runde + 1;
      for (const s of [0, 1, 2]) if (s !== neste) rot.trekk(s, { runde }); // not the dealer
      ren.trekk(neste, { runde });
      rot.trekk(neste, { runde });
      likt(a, x);
      continue;
    }
    const tur = sp.tur;
    const [r0, n0] = [sp.runde, sp.steg];
    const t = G.poeng(sp.rader[tur]) >= 20 || G.risiko(sp, tur) > 0.3 ? { stopp: 1, r: r0, n: n0 } : { til: 1, r: r0, n: n0 };
    if (t.til) {
      for (const s of [0, 1, 2]) {
        if (s !== tur) rot.trekk(s, { til: 1, r: r0, n: n0 });
        rot.trekk(s, { til: 1, r: r0, n: n0 - 1 });
        rot.trekk(s, { runde: r0 + 1 });
        rot.trekk(s, { tull: s });
      }
    }
    ren.trekk(tur, t);
    rot.trekk(tur, t);
    if (t.til) kort.push(a.S.spill.siste.kort);
    assert.deepEqual(somJson(x.S.spill.siste), somJson(a.S.spill.siste), `move ${n}: another card after ignored moves`);
    likt(a, x);
  }
  assert.ok(rot.logg.length > ren.logg.length * 2 && kort.length > 10);
  likt(a, x);
});

test("Tieren: a seat that leaves as the last round ends – live and replaying phones rank the same seats", () => {
  // As in Grådigper: after the last answer a replaying phone is at «Kåringen» at once, a live phone
  // when it taps «Til kåringen». A «borte» in between must count the same on both. (The live phone's
  // state follows the live path; its screen, which needs a real page, is not drawn.)
  let ulik = 0;
  for (const fro of [41, 42, 43, 44, 45]) {
    const r = rom("tieren", 3, { runder: 3 }, fro);
    const L = levende("tieren", r, 2, { antall: 3, oppsett: { runder: 3 }, fro, skjerm: "x", tegnes: false });
    const a = r.tlf[0];
    for (let steg = 0; steg < 400 && !a.def.nett.ferdig(a.S); steg++) {
      if (a.S.spill.fase === "ferdig") r.trekk(a.def.nett.tur(a.S), { runde: a.S.spill.runde + 1 });
      else tierTrekk(r, steg);
    }
    assert.ok(a.S.spill.ferdig && !L.S.spill.ferdig, "replayed: the result at once; live: not yet");
    const leder = a.S.spill.vinnere[0];
    if (leder == null) continue;
    r.borte(leder);
    L.def.handlinger.nesteRunde(null, null, L.S); // «Til kåringen»
    assert.ok(L.S.spill.ferdig);
    assert.deepEqual(somJson(L.S.spill.vinnere), somJson(a.S.spill.vinnere), `seed ${fro}: live and replayed winners differ`);
    assert.deepEqual(somJson(L.S.spill.ute), somJson(a.S.spill.ute));
    ulik++;
  }
  assert.ok(ulik >= 3, "too few matches with a winner to test");
});

test("Vri åtter: a whole match «først til 3» on two phones, then three where one leaves – the same cards everywhere", () => {
  const { Vri, Mobil } = regler("vriatter", "VriAtter");
  // One move for the seat whose turn it is, as a player would choose it (the phone's own player).
  const steg = (r, sp) => {
    const rr = sp.r;
    const p = rr.venter != null ? rr.venter : rr.tur;
    if (rr.venter != null) return r.trekk(p, { s: 1 });
    const v = Mobil.velg(rr, p, 2, () => 0.5);
    if (v.type === "legg") return r.trekk(p, { k: v.k });
    return r.trekk(p, v.type === "trekk" ? { trekk: 1 } : { pass: 1 });
  };
  const r = rom("vriatter", 2, { mal: "tre", toer: true });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().n, 2);
  assert.equal(sp().toer, true);
  assert.equal(sp().r.tur, 0, "the host begins match 1");
  assert.equal(sp().r.hender[0].length, 7);
  assert.deepEqual(somJson(a.S.spill.r.hender), somJson(b.S.spill.r.hender), "the same deal on both phones");
  const hand = sp().r.hender[0].slice();
  r.trekk(1, { trekk: 1 }); // not your turn
  r.trekk(0, { k: sp().r.hender[1][0] }); // not your card
  r.trekk(0, { k: 52 });
  r.trekk(0, { s: 2 }); // no eight to turn
  r.trekk(0, { runde: 2 }); // the round is not over
  r.trekk(0, "legg");
  assert.deepEqual(sp().r.hender[0], hand);
  assert.equal(sp().r.tur, 0);
  let atter = false;
  let runder = 0;
  for (let i = 0; i < 4000 && !a.def.nett.ferdig(a.S); i++) {
    if (sp().r.vinner != null) {
      runder++;
      r.trekk(1, { runde: sp().runde + 2 }); // the wrong round
      const n = sp().runde;
      r.trekk(1, { runde: n + 1 });
      r.trekk(0, { runde: n + 1 }); // the second one: ignored
      assert.equal(sp().runde, n + 1);
      continue;
    }
    if (sp().r.venter != null) atter = true;
    steg(r, sp());
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(Math.max(...sp().poeng) === 3 && runder >= 2, "first to three rounds");
  assert.ok(atter, "no eight was played");
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen, (x) => ({ ...x, ferdig: false }));
  assert.ok(sen.S.spill.ferdig && sen.def.nett.skjerm(sen.S) === "slutt", "a finished match, replayed: the result");
  r.trekk(0, { runde: sp().runde + 1 }); // after the end: ignored
  assert.equal(sp().runde, sen.S.spill.runde);
  assert.equal(rom("vriatter", 3, {}, 20261115, 2).tlf[0].S.spill.r.tur, 1, "match 2: the next seat begins");

  // Three phones; the second seat leaves mid-round (on its own turn): its cards go under the
  // pile, the turn passes on, it is skipped and dealt no more; the other two play to the end.
  const r3 = rom("vriatter", 3, { mal: "poeng" });
  const [x, y, z] = r3.tlf;
  const sp3 = () => x.S.spill;
  assert.equal(sp3().r.hender[1].length, 5);
  for (let i = 0; i < 200 && sp3().r.tur !== 1; i++) steg(r3, sp3());
  const igjen = sp3().r.hender[1].length;
  const bunke = sp3().r.bunke.length;
  r3.borte(1);
  assert.deepEqual(somJson(sp3().ute), [1]);
  assert.equal(sp3().r.hender[1].length, 0);
  assert.equal(sp3().r.bunke.length, bunke + igjen, "the hand went under the top card");
  assert.notEqual(sp3().r.tur, 1, "the turn passed on");
  r3.trekk(1, { trekk: 1 }); // a seat that left: ignored
  r3.borte(1); // twice: nothing more
  for (let i = 0; i < 8000 && !x.def.nett.ferdig(x.S); i++) {
    if (sp3().r.vinner != null) {
      assert.notEqual(sp3().r.vinner, 1);
      r3.trekk(2, { runde: sp3().runde + 1 });
      assert.equal(sp3().r.hender[1].length, 0, "no cards for a seat that left");
      assert.equal(sp3().r.hender[0].length, 7, "two left: seven each");
      continue;
    }
    assert.notEqual(x.def.nett.tur(x.S), 1, "a seat that left never has the turn");
    steg(r3, sp3());
  }
  assert.ok(x.def.nett.ferdig(x.S) && Math.max(...sp3().poeng) >= 100, "the two did not finish");
  assert.equal(new Set([].concat(...sp3().r.hender, sp3().r.stokk, sp3().r.bunke)).size, 52, "every card still once");
  likt(x, y);
  likt(x, z);
  likt(x, r3.sen(2), (s) => ({ ...s, ferdig: false }));
  assert.ok(typeof Vri.nesteSete === "function");
});

test("Narren: a whole game for two on two phones – swaps, plays, pick-ups and blind cards as moves, the rest ignored", () => {
  const { Idiot, Mobil } = regler("narren", "Narren");
  // The phone player's choice as a move ({ l: cards } | { ned: i } | { ta: 1 }).
  const narrTrekk = (Mobil, r, p) => {
    const v = Mobil.velg(r, p, 2, () => 0);
    return v.type === "legg" ? { l: v.kort } : v.type === "blind" ? { ned: v.i } : { ta: 1 };
  };
  const r = rom("narren", 2, { fire: true, sju: false, atter: true });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  assert.equal(sp().modus, "nett");
  assert.deepEqual(somJson(g().regler), { fire: true, sju: false, atter: true });
  assert.equal(g().giver, 1, "match 1: the guest deals, the host sits first");
  assert.equal(g().fase, "bytte");
  assert.equal(a.def.nett.tur(a.S), 0, "while swapping it is everyone's turn at once");
  assert.equal(b.def.nett.tur(b.S), 1);
  likt(a, b);
  // Swapping: one's own hand and open cards only, and only until done.
  const [h, o] = [g().hender[0][0], g().opp[0][0]];
  r.trekk(0, { b: [g().hender[1][0], o] }); // not on seat 0's hand
  r.trekk(0, { b: [h, g().ned[0][0]] }); // a hidden card
  r.trekk(0, { b: [h] });
  r.trekk(0, { l: [h] }); // no playing before everyone is done
  assert.equal(g().hender[0][0], h);
  r.trekk(0, { b: [h, o] });
  assert.ok(g().opp[0].includes(h) && g().hender[0].includes(o), "the swap");
  r.trekk(0, { klar: 1 });
  r.trekk(0, { b: [o, h] }); // done: no more swaps
  assert.ok(g().opp[0].includes(h));
  assert.equal(a.def.nett.tur(a.S), 1, "the host waits for the guest");
  r.trekk(1, { klar: 1 });
  assert.equal(g().fase, "spill");
  assert.equal(g().tur, Idiot.starter(g()), "the lowest card begins");
  const sett = new Set();
  for (let steg = 0; steg < 600 && g().fase === "spill"; steg++) {
    const tur = g().tur;
    const t = narrTrekk(Mobil, somJson(g()), tur);
    const n = g().trekk;
    r.trekk(1 - tur, t); // not your turn
    r.trekk(tur, { l: [g().hender[1 - tur][0] ?? 99] }); // not your card
    r.trekk(tur, { ned: 3 });
    r.trekk(tur, { l: "7" });
    if (!t.ta) r.trekk(tur, { ta: 1 }); // something fits: no picking up
    assert.equal(g().trekk, n, "an illegal move was played");
    r.trekk(tur, t);
    assert.equal(g().trekk, n + 1);
    for (const x of g().logg) sett.add(x.type);
    if (t.ta) sett.add("ta");
    if (t.ned != null) sett.add("blind");
  }
  assert.equal(g().fase, "slutt", "the game did not end");
  assert.ok(sett.has("ta") && sett.has("blind") && sett.has("brent"), [...sett].join());
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.tur(a.S), null);
  assert.ok(g().narr === 0 || g().narr === 1);
  assert.ok(Idiot.hel(g()));
  r.trekk(g().tur, { ta: 1 }); // after the end: ignored
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  const r2 = rom("narren", 2, {}, 20261115, 2);
  assert.equal(r2.tlf[0].S.spill.r.giver, 0, "match 2: the dealer moves one seat on");
  assert.equal(r2.tlf[0].S.spill.r.regler.fire, true, "four alike burns by default");
  assert.notDeepEqual(somJson(r2.tlf[0].S.spill.r.hender), somJson(rom("narren", 2, {}, 20261116, 2).tlf[0].S.spill.r.hender), "another seed, another deal");
});

test("Narren: three phones – a seat that leaves is skipped and its cards go out of play; the two others play on", () => {
  const { Idiot, Mobil } = regler("narren", "Narren");
  const narrTrekk = (Mobil, r, p) => {
    const v = Mobil.velg(r, p, 2, () => 0);
    return v.type === "legg" ? { l: v.kort } : v.type === "blind" ? { ned: v.i } : { ta: 1 };
  };
  const r = rom("narren", 3, { fire: true, sju: true, atter: false });
  const [a, b, c] = r.tlf;
  const g = () => a.S.spill.r;
  for (const s of [0, 1, 2]) r.trekk(s, { klar: 1 });
  for (let steg = 0; steg < 12; steg++) r.trekk(g().tur, narrTrekk(Mobil, somJson(g()), g().tur));
  assert.equal(g().fase, "spill");
  // The seat whose turn it is leaves: the turn passes on, its cards are out of play.
  const borte = g().tur;
  const hadde = Idiot.antallIgjen(g(), borte);
  const brent = g().brent.length;
  r.borte(borte);
  assert.deepEqual(somJson(g().borte), [borte]);
  assert.notEqual(g().tur, borte);
  assert.equal(Idiot.antallIgjen(g(), borte), 0);
  assert.equal(g().brent.length, brent + hadde);
  assert.ok(Idiot.hel(g()), "every card still once");
  r.borte(borte); // twice: nothing more
  for (let steg = 0; steg < 600 && g().fase === "spill"; steg++) {
    const tur = g().tur;
    assert.notEqual(tur, borte, "the seat that left got a turn");
    const n = g().trekk;
    r.trekk(borte, { ta: 1 }); // the seat that left: ignored
    r.trekk(borte, narrTrekk(Mobil, somJson(g()), tur));
    assert.equal(g().trekk, n);
    r.trekk(tur, narrTrekk(Mobil, somJson(g()), tur));
  }
  assert.equal(g().fase, "slutt");
  assert.ok(!g().ute.includes(borte) && g().narr !== borte, "the seat that left is not placed");
  assert.equal(g().ute.length + 1, 3 - 1);
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(0));

  // Leaving while the others swap: the seat counts as done.
  const r2 = rom("narren", 3, {});
  r2.trekk(0, { klar: 1 });
  r2.borte(1);
  assert.equal(r2.tlf[0].S.spill.r.fase, "bytte");
  r2.trekk(2, { klar: 1 });
  assert.equal(r2.tlf[0].S.spill.r.fase, "spill");
  assert.notEqual(r2.tlf[0].S.spill.r.tur, 1);
  likt(r2.tlf[0], r2.tlf[2]);

  // One is out already and one of the two left leaves: the game is over, nobody is the fool.
  const r3 = rom("narren", 3, {});
  const g3 = () => r3.tlf[0].S.spill.r;
  for (const s of [0, 1, 2]) r3.trekk(s, { klar: 1 });
  for (let steg = 0; steg < 600 && !g3().ute.length; steg++) r3.trekk(g3().tur, narrTrekk(Mobil, somJson(g3()), g3().tur));
  assert.equal(g3().ute.length, 1);
  const igjen = Idiot.levende(g3());
  r3.borte(igjen[0]);
  assert.equal(g3().fase, "slutt");
  assert.equal(g3().narr, null);
  assert.deepEqual(somJson(g3().ute.slice(1)), [igjen[1]]);
  assert.ok(r3.tlf[1].def.nett.ferdig(r3.tlf[1].S));
  likt(r3.tlf[0], r3.tlf[1]);
  likt(r3.tlf[0], r3.sen(2));
});

// Samleren: one whole turn of seat p as moves, chosen by the game's own phone player (Middels) on a
// copy of the round: { trekk } / { ta } / { avsla } / { stopp }, then { ut } / { til, m } / { kast } / { bank }.
function samlerenTur(Mobil, sp, rng) {
  const r = JSON.parse(JSON.stringify(sp.r));
  const p = r.tur;
  if (r.fase !== "spill") {
    const v = Mobil.velgTrekk(r, p, 2, rng);
    if (v.type === "trekk") return [{ trekk: 1 }];
    if (v.type === "ta") return [{ ta: v.i == null ? r.bunke.length - 1 : v.i }];
    return [{ [v.type]: 1 }];
  }
  const logg = r.logg; // the turn's own list (kept even when the round ends on an empty stock)
  const gjort = logg.length; // (what this turn did already)
  assert.ok(Mobil.spillResten(r, p, 2, rng), "the phone player found no way to finish the turn");
  const ut = [];
  for (const h of logg.slice(gjort)) {
    if (h.type === "meld") ut.push({ ut: h.kort });
    else if (h.type === "til") ut.push({ til: h.kort, m: h.mi });
    else if (h.type === "kast") ut.push({ kast: h.k });
    else if (h.type === "bank") ut.push({ bank: h.k });
  }
  return ut;
}
// Plays the match in room r to the end (or until stopp(sp) says so); every move must change the state.
function samlerenKamp(r, Mobil, { stopp, sjekk } = {}) {
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  let x = 1;
  const rng = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let steg = 0; steg < 4000 && !a.def.nett.ferdig(a.S); steg++) {
    if (stopp && stopp(sp())) return;
    if (sp().r.fase === "slutt") {
      r.trekk(0, { runde: sp().runde + 2 }); // not the next round: ignored
      r.trekk(sp().ute.includes(1) ? 2 : 1, { runde: sp().runde + 1 });
      continue;
    }
    const tur = sp().r.tur;
    if (sjekk) sjekk(sp());
    for (const t of samlerenTur(Mobil, somJson(sp()), rng)) {
      const for_ = JSON.stringify(sp());
      r.trekk(tur, t);
      assert.notEqual(JSON.stringify(sp()), for_, `a legal move was ignored: ${JSON.stringify(t)}`);
      if (sp().r.fase === "slutt") break;
    }
  }
}

test("Samleren: classic rummy to 100 for three phones – the same deal everywhere, illegal moves ignored", () => {
  const { Rummy, Mobil } = regler("samleren", "Samleren");
  const r = rom("samleren", 3, { variant: "klassisk", mal: "100" });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().n, 3);
  assert.equal(sp().variant, "klassisk");
  assert.equal(sp().mal, "100");
  assert.equal(sp().r.tur, 0, "the host begins match 1");
  assert.equal(sp().r.hender[0].length, 7);
  assert.ok(Rummy.hel(sp().r));
  likt(a, b);
  const uendret = (sete, t) => {
    const for_ = JSON.stringify(sp());
    r.trekk(sete, t);
    assert.equal(JSON.stringify(sp()), for_, `ignored: ${sete} ${JSON.stringify(t)}`);
  };
  uendret(1, { trekk: 1 }); // not your turn
  uendret(0, { kast: sp().r.hender[0][0] }); // draw first
  uendret(0, { ta: 1 }); // no such card in the pile
  uendret(0, { ta: -1 });
  uendret(0, { runde: 2 }); // the round is not over
  uendret(0, { trekk: "1" });
  uendret(0, [1]);
  uendret(9, { trekk: 1 });
  r.trekk(0, { trekk: 1 });
  const hand = sp().r.hender[0];
  uendret(0, { trekk: 1 }); // drawn already
  uendret(0, { ut: hand.slice(0, 3).concat(99) });
  uendret(0, { kast: sp().r.hender[1][0] }); // not in this hand
  uendret(0, { til: [hand[0]], m: 7 }); // no such meld
  uendret(0, { bank: hand[0] }); // not gin
  let runder = 0;
  samlerenKamp(r, Mobil, { sjekk: (x) => (runder = x.runde) });
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(Math.max(...sp().poeng) >= 100);
  assert.ok(runder >= 2, "only one round");
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(1));
  assert.equal(rom("samleren", 3, {}, 20261115, 2).tlf[0].S.spill.r.tur, 1, "match 2: the next seat begins");
});

test("Samleren: gin rummy for two and 500 – knocks, the deep pile, the same state on a late phone", () => {
  const { Mobil } = regler("samleren", "Samleren");
  const gin = rom("samleren", 2, { variant: "gin", mal: "100" });
  assert.equal(gin.tlf[0].S.spill.variant, "gin");
  assert.equal(gin.tlf[0].S.spill.r.fase, "tilbud");
  samlerenKamp(gin, Mobil);
  const g = gin.tlf[0].S.spill;
  assert.ok(gin.tlf[0].def.nett.ferdig(gin.tlf[0].S));
  assert.ok(Math.max(...g.poeng) >= 100);
  likt(gin.tlf[0], gin.tlf[1]);
  likt(gin.tlf[0], gin.sen(0));
  // Gin is for two: with three it is classic rummy (and the lobby says so).
  const tre = rom("samleren", 3, { variant: "gin", mal: "100" }).tlf[0];
  assert.equal(tre.S.spill.variant, "klassisk");
  assert.equal(tre.S.spill.r.hender[2].length, 7);
  assert.match(tre.def.nett.oppsettTekst({ variant: "gin", mal: "100" }), /Gin rummy · Først til 100 · Med flere enn to/);
  assert.equal(rom("samleren", 2, { variant: "x", mal: "999" }).tlf[0].S.spill.variant, "klassisk", "an unknown variant: classic");
  const fem = rom("samleren", 2, { variant: "500", mal: "250" });
  let dypt = false;
  samlerenKamp(fem, Mobil, { sjekk: (x) => (dypt = dypt || x.r.tatte.some((t) => t.length > 1)) });
  assert.ok(fem.tlf[0].def.nett.ferdig(fem.tlf[0].S));
  assert.ok(Math.max(...fem.tlf[0].S.spill.poeng) >= 250);
  assert.ok(dypt, "nobody took from deep in the pile");
  likt(fem.tlf[0], fem.tlf[1]);
  likt(fem.tlf[0], fem.sen(1));
});

test("Samleren: a phone leaves a match for three mid-turn – its cards go under the stock, the other two finish", () => {
  const { Rummy, Mobil } = regler("samleren", "Samleren");
  const r = rom("samleren", 3, { variant: "klassisk", mal: "100" });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  // Play until seat 1 has drawn in its second turn, then it leaves.
  samlerenKamp(r, Mobil, { stopp: (x) => x.r.turer >= 4 && x.r.tur === 1 });
  r.trekk(1, { trekk: 1 });
  assert.equal(sp().r.fase, "spill");
  const kort = sp().r.hender[1].length;
  const stokk = sp().r.stokk.length;
  const poeng = sp().poeng[1];
  r.borte(1);
  assert.deepEqual(somJson(sp().ute), [1]);
  assert.equal(sp().r.hender[1].length, 0);
  assert.equal(sp().r.stokk.length, stokk + kort, "its hand went under the stock");
  assert.equal(sp().r.tur, 2, "the turn went on");
  assert.equal(sp().r.fase, "trekk");
  assert.ok(Rummy.hel(sp().r), "every card is still there once");
  r.borte(1); // twice: nothing more
  const for_ = JSON.stringify(sp());
  r.trekk(1, { trekk: 1 });
  r.trekk(1, { runde: sp().runde + 1 });
  assert.equal(JSON.stringify(sp()), for_, "a seat that left cannot move");
  samlerenKamp(r, Mobil, { sjekk: (x) => assert.notEqual(x.r.tur, 1, "the seat that left got a turn") });
  assert.ok(a.def.nett.ferdig(a.S), "the two did not finish");
  assert.equal(sp().poeng[1], poeng, "its points stay as they were");
  assert.ok(sp().runde >= 2 && sp().r.hender[1].length === 0, "a new round dealt it no cards");
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
  // Leaving when it is not one's turn: only the hand goes.
  const r2 = rom("samleren", 4, { variant: "500", mal: "500" });
  r2.borte(3);
  assert.equal(r2.tlf[0].S.spill.r.tur, 0);
  assert.equal(r2.tlf[0].S.spill.r.hender[3].length, 0);
  likt(r2.tlf[0], r2.sen(3));
});

// (Pusen: the state each phone keeps, without what only one phone sees: the line about the last
// move is said from each seat, «Du» on its own phone.)
const pusenFelt = (x) => ({ ...x, logg: null, valgt: -1 });
const pusenKort = (sp) => sp.r.hender.flat().length + 2 * sp.r.par.flat().length;

test("Pusen: Svarteper for two and three on as many phones – a card from the next hand is the move, the cat ends it", () => {
  const { KATT, Svarte } = regler("pusen", "Pusen");
  for (const antall of [2, 3]) {
    const r = rom("pusen", antall, { modus: "svarte" });
    const [a, b] = r.tlf;
    const sp = () => a.S.spill;
    assert.equal(sp().modus, "svarte");
    assert.equal(sp().n, antall);
    assert.equal(sp().mot, "nett");
    const kort = pusenKort(sp());
    assert.equal(kort, Svarte.kortstokk(antall).length, "the whole deck is dealt");
    for (let steg = 0; steg < 400 && !sp().ferdig; steg++) {
      const tur = a.def.nett.tur(a.S);
      assert.equal(tur, sp().r.tur);
      const q = Svarte.fra(sp().r, tur);
      const for_ = JSON.stringify(sp().r);
      r.trekk((tur + 1) % antall, { k: 0 }); // not your turn
      r.trekk(tur, { k: sp().r.hender[q].length }); // no such card
      r.trekk(tur, { k: "0" });
      r.trekk(tur, { k: -1 });
      r.trekk(tur, { kort: 0 });
      assert.equal(JSON.stringify(sp().r), for_, "an illegal draw changed the table");
      r.trekk(tur, { k: steg % sp().r.hender[q].length });
      assert.notEqual(JSON.stringify(sp().r), for_);
      assert.equal(pusenKort(sp()), kort, "the cards add up");
    }
    assert.ok(sp().ferdig && a.def.nett.ferdig(a.S), "the game did not end");
    const taper = sp().r.taper;
    assert.deepEqual(somJson(sp().r.hender[taper]), [KATT], "the last one holds the cat");
    assert.equal(sp().resultat.plass.at(-1), taper);
    assert.equal(sp().resultat.plass.length, antall);
    assert.equal(a.def.nett.tur(a.S), null);
    assert.equal(a.def.nett.skjerm(a.S), "slutt");
    r.trekk(taper, { k: 0 }); // after the end: ignored
    for (const p of r.tlf.slice(1)) likt(a, p, pusenFelt);
    const sen = r.sen(1);
    likt(b, sen);
    assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  }
  assert.equal(rom("pusen", 3, { modus: "svarte" }, 20261115, 2).tlf[0].S.spill.r.tur, 1, "match 2: the next seat begins");
});

test("Pusen: Fisk for two and three – asking is the move, the answer follows from the cards; foreign and impossible questions ignored", () => {
  const { art, Fisk } = regler("pusen", "Pusen");
  for (const antall of [2, 3]) {
    const r = rom("pusen", antall, { modus: "fisk" }, 20261116);
    const [a, b] = r.tlf;
    const sp = () => a.S.spill;
    assert.equal(sp().modus, "fisk");
    let fikk = false;
    let fisket = false;
    for (let steg = 0; steg < 600 && !sp().ferdig; steg++) {
      const p = a.def.nett.tur(a.S);
      const rr = sp().r;
      const hand = rr.hender[p];
      const andre = rr.hender.map((h, i) => i).filter((i) => i !== p && rr.hender[i].length);
      // Half the time a question the other one can answer, else the first animal at hand.
      const treff = andre.flatMap((q) => hand.filter((k) => rr.hender[q].some((x) => art(x) === art(k))).map((k) => ({ q, a: art(k) })));
      const v = steg % 2 && treff.length ? treff[0] : { q: andre[0], a: art(hand[0]) };
      const mangler = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((x) => !hand.some((k) => art(k) === x));
      const for_ = JSON.stringify(rr);
      r.trekk(v.q, { q: p, a: v.a }); // not your turn
      r.trekk(p, { q: p, a: v.a }); // yourself
      r.trekk(p, { q: antall, a: v.a }); // no such seat
      if (mangler != null) r.trekk(p, { q: v.q, a: mangler }); // an animal you don't hold
      r.trekk(p, { q: v.q, a: String(v.a) });
      assert.equal(JSON.stringify(sp().r), for_, "an illegal question changed the table");
      r.trekk(p, v);
      assert.notEqual(JSON.stringify(sp().r), for_);
      if (sp().sistSpurt.fikk) fikk = true;
      else fisket = true;
      const alleKort = sp().r.hender.flat().length + sp().r.dam.length + 4 * sp().r.sett.flat().length;
      assert.equal(alleKort, 40, "the cards add up");
    }
    assert.ok(sp().ferdig && a.def.nett.ferdig(a.S), "the game did not end");
    assert.ok(fikk && fisket);
    assert.ok(Fisk.ferdig(sp().r) || Fisk.fast(sp().r));
    assert.deepEqual(somJson(sp().resultat.poeng), somJson(sp().r.sett.map((x) => x.length)));
    for (const p of r.tlf.slice(1)) likt(a, p, pusenFelt);
    likt(b, r.sen(1));
  }
});

test("Pusen: Størst vinner for two – both tap «Snu!», then the cards turn; with three seats it is Svarteper", () => {
  const r = rom("pusen", 2, { modus: "krig", lengde: "lang" });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "krig");
  assert.equal(sp().r.hender[0].length + sp().r.hender[1].length, 40, "«20 kort hver» from the host's settings");
  let like = false;
  for (let steg = 0; steg < 200 && !sp().ferdig; steg++) {
    const for_ = JSON.stringify(sp().r);
    const forste = steg % 2;
    r.trekk(forste, { snu: 1 });
    assert.equal(a.def.nett.tur(a.S), 1 - forste, "the one who has not tapped");
    assert.equal(b.def.nett.tur(b.S), 1 - forste);
    r.trekk(forste, { snu: 1 }); // once is enough
    r.trekk(forste, { snu: 2 });
    assert.equal(JSON.stringify(sp().r), for_, "the cards turned before both had tapped");
    r.trekk(1 - forste, { snu: 1 });
    assert.notEqual(JSON.stringify(sp().r), for_);
    assert.deepEqual(somJson(sp().klar), [false, false]);
    if (sp().r.sist.runder.length > 1) like = true;
    assert.equal(sp().r.hender[0].length + sp().r.hender[1].length + sp().r.vunnet[0] + sp().r.vunnet[1], 40);
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S), "the game did not end");
  assert.ok(like, "never the same size");
  r.trekk(0, { snu: 1 }); // after the end: ignored
  likt(a, b, pusenFelt);
  likt(b, r.sen(1));
  assert.equal(rom("pusen", 2, { modus: "krig" }).tlf[0].S.spill.r.hender[0].length, 10, "«10 kort hver»");
  assert.equal(rom("pusen", 3, { modus: "krig" }).tlf[0].S.spill.modus, "svarte", "Størst vinner is for two");
});

test("Pusen: Snapp is never played on the net – the room plays Svarteper and the lobby says so", () => {
  for (const modus of ["snap", "tull", undefined]) assert.equal(rom("pusen", 2, { modus }).tlf[0].S.spill.modus, "svarte", String(modus));
  const { def, S } = telefon("pusen", 0);
  S.oppsett.modus = "snap";
  assert.deepEqual(somJson(def.nett.oppsett(S)), { modus: "snap", lengde: "kort" });
  assert.match(def.nett.oppsettTekst({ modus: "snap" }), /Svarteper.*Snapp kan ikke spilles på nett/);
  assert.equal(def.nett.oppsettTekst({ modus: "fisk" }), "Fisk");
  assert.match(def.nett.oppsettTekst({ modus: "krig", lengde: "lang" }), /Størst vinner · 20 kort hver/);
  S.oppsett.modus = "fisk";
  assert.deepEqual(somJson(def.nett.oppsett(S)), { modus: "fisk", lengde: "kort" }, "the host's game only – no level, no phone players");
});

test("Pusen: a player leaves Svarteper for three – the cards go to the next one still in, the cat stays, the two finish", () => {
  const { KATT, Svarte } = regler("pusen", "Pusen");
  const r = rom("pusen", 3, { modus: "svarte" }, 20261117);
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const kort = pusenKort(sp());
  for (let i = 0; i < 3; i++) r.trekk(sp().r.tur, { k: 0 });
  // The seat whose turn it is leaves: the turn goes on, its cards to the next one still in.
  const borte = sp().r.tur;
  const hand = sp().r.hender[borte].length;
  assert.ok(hand > 0);
  r.borte(borte);
  assert.deepEqual(somJson(sp().borte), [borte]);
  assert.equal(sp().r.hender[borte].length, 0);
  assert.equal(pusenKort(sp()), kort, "no card is lost");
  assert.ok(sp().r.hender.some((h) => h.includes(KATT)), "the cat is still in the game");
  assert.notEqual(sp().r.tur, borte);
  assert.ok(!sp().ferdig);
  r.borte(borte); // twice: nothing more
  assert.deepEqual(somJson(sp().borte), [borte]);
  for (let steg = 0; steg < 300 && !sp().ferdig; steg++) {
    const tur = sp().r.tur;
    assert.notEqual(tur, borte, "the one who left got a turn");
    const for_ = JSON.stringify(sp().r);
    r.trekk(borte, { k: 0 }); // from the seat that left: ignored
    assert.equal(JSON.stringify(sp().r), for_);
    r.trekk(tur, { k: 0 });
    assert.equal(sp().r.hender[borte].length, 0);
  }
  assert.ok(sp().ferdig, "the two did not finish");
  assert.deepEqual(somJson(sp().resultat.plass).sort(), [0, 1, 2].filter((i) => i !== borte), "the one who left is not ranked");
  assert.ok(sp().r.taper !== borte && sp().r.hender[sp().r.taper].includes(KATT));
  likt(a, b, pusenFelt);
  likt(a, c, pusenFelt);
  likt(b, r.sen(1));

  // One left with cards when another leaves: the match is over, and the one with the cat has it.
  const r2 = rom("pusen", 3, { modus: "svarte" }, 20261118);
  const sp2 = () => r2.tlf[0].S.spill;
  for (let steg = 0; steg < 300 && !sp2().ferdig && Svarte.aktive(sp2().r).length > 2; steg++) r2.trekk(sp2().r.tur, { k: 0 });
  assert.equal(Svarte.aktive(sp2().r).length, 2, "nobody got out");
  const [x, y] = Svarte.aktive(sp2().r);
  r2.borte(x);
  assert.ok(sp2().ferdig, "a game of one went on");
  assert.equal(sp2().r.taper, y);
  assert.deepEqual(somJson(sp2().r.hender[y]), [KATT]);
  assert.ok(!sp2().resultat.plass.includes(x));
  likt(r2.tlf[1], r2.sen(1));
});

test("Pusen: a player leaves Fisk for three – the cards go back into the pond, nobody deals to the empty seat, the two finish", () => {
  const { art } = regler("pusen", "Pusen");
  const r = rom("pusen", 3, { modus: "fisk" }, 20261119);
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const alleKort = () => sp().r.hender.flat().length + sp().r.dam.length + 4 * sp().r.sett.flat().length;
  const spor = () => {
    const rr = sp().r;
    const p = rr.tur;
    const q = rr.hender.map((h, i) => i).find((i) => i !== p && rr.hender[i].length);
    r.trekk(p, { q, a: art(rr.hender[p][0]) });
  };
  for (let i = 0; i < 4; i++) spor();
  const borte = (sp().r.tur + 1) % 3;
  const for_ = sp().r.dam.length + sp().r.hender[borte].length;
  r.borte(borte);
  assert.equal(sp().r.hender[borte].length, 0);
  assert.equal(sp().r.dam.length, for_, "the cards went back into the pond");
  assert.equal(alleKort(), 40);
  for (let steg = 0; steg < 600 && !sp().ferdig; steg++) {
    assert.notEqual(sp().r.tur, borte, "the one who left got a turn");
    const naa = JSON.stringify(sp().r);
    r.trekk(sp().r.tur, { q: borte, a: art(sp().r.hender[sp().r.tur][0]) }); // asking the one who left: ignored
    assert.equal(JSON.stringify(sp().r), naa);
    spor();
    assert.equal(sp().r.hender[borte].length, 0, "the empty seat was dealt a card");
    assert.equal(alleKort(), 40);
  }
  assert.ok(sp().ferdig, "the two did not finish");
  likt(a, b, pusenFelt);
  likt(a, c, pusenFelt);
  likt(a, r.sen(0));
  assert.equal(rom("pusen", 3, { modus: "fisk" }, 20261115, 3).tlf[0].S.spill.r.tur, 2, "match 3: the third seat begins");
});

// Golfballen: the phone player's choice for the seat whose turn it is, as a move on the net.
function golfTrekk(Mobil, sp, rnd) {
  const r = sp.r;
  const v = Mobil.velg(somJson(r), r.tur, 2, rnd);
  if (v.type === "startsnu") return { start: [v.i] };
  if (["bytt", "snu"].includes(v.type)) return { [v.type]: v.i };
  return { [v.type]: 1 };
}

test("Golfballen: five holes of six-card golf on two phones – the same deal, out-of-turn and impossible moves ignored", () => {
  const { Mobil } = regler("golfballen", "Golfballen");
  const r = rom("golfballen", 2, { var: "seks", hull: 5, toer: false, snu: true });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().n, 2);
  assert.equal(sp().hull, 5);
  assert.deepEqual(somJson(sp().regler), { toer: false, snu: true });
  assert.equal(sp().r.tur, 0, "the host begins match 1");
  assert.deepEqual(somJson(a.S.spill.r.rutenett), somJson(b.S.spill.r.rutenett), "the same deal on both phones");
  const uendret = (sete, t, hva) => {
    const for_ = JSON.stringify(sp());
    r.trekk(sete, t);
    assert.equal(JSON.stringify(sp()), for_, hva);
  };
  uendret(0, { trekk: 1 }, "draw before turning two cards");
  uendret(0, { start: [0, 0] }, "the same card twice");
  uendret(0, { start: [0, 1, 2] }, "three cards");
  uendret(1, { start: [0] }, "not your turn");
  uendret(0, { hull: 2 }, "the next hole in the middle of one");
  uendret(0, "trekk", "not an object");
  r.trekk(0, { start: [0, 4] });
  assert.equal(sp().r.startSnudd[0], 2, "two cards turned in one move");
  uendret(0, { start: [1] }, "a third card at the start");
  let rnd = 7;
  const tilf = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
  let hull = 0;
  let snu = false;
  for (let steg = 0; steg < 4000 && !a.def.nett.ferdig(a.S); steg++) {
    const tur = a.def.nett.tur(a.S);
    if (tur == null) {
      // The hole is over: whoever taps first deals the next one; a second tap is ignored.
      hull++;
      r.trekk(1, { hull: sp().hullNr + 1 });
      uendret(0, { hull: sp().hullNr }, "the same hole dealt twice");
      continue;
    }
    uendret(1 - tur, { trekk: 1 }, "not your turn");
    uendret(tur, { bytt: 6 }, "no position 6");
    if (sp().r.hand == null) uendret(tur, { kast: 1 }, "nothing to throw");
    const t = golfTrekk(Mobil, sp(), tilf);
    if (t.snu != null) snu = true;
    const for_ = JSON.stringify(sp().r);
    r.trekk(tur, t);
    assert.notEqual(JSON.stringify(sp().r), for_, `the robot's move ${JSON.stringify(t)} was refused`);
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.equal(hull, 4);
  assert.ok(sp().poeng.every((x) => x.length === 5));
  assert.ok(snu, "the house rule «turn after a throw» was never used");
  uendret(0, { hull: 6 }, "after the last hole");
  likt(a, b);
  const sen = r.sen(1);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  assert.equal(rom("golfballen", 2, {}, 20261115, 2).tlf[0].S.spill.r.tur, 1, "match 2: the guest begins");
  assert.equal(rom("golfballen", 2, { hull: 4 }).tlf[0].S.spill.hull, 9, "an unknown number of holes: nine");
});

test("Golfballen: four-card golf for three phones – one leaves mid-turn, the other two play the match out", () => {
  const { Mobil } = regler("golfballen", "Golfballen");
  const r = rom("golfballen", 3, { var: "fire", hull: 5, toer: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().var, "fire");
  let rnd = 11;
  const tilf = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
  let borte = false;
  for (let steg = 0; steg < 6000 && !a.def.nett.ferdig(a.S); steg++) {
    const tur = a.def.nett.tur(a.S);
    if (tur == null) {
      r.trekk(borte ? 0 : 2, { hull: sp().hullNr + 1 });
      continue;
    }
    if (borte) assert.notEqual(tur, 2, "the seat that left got a turn");
    if (!borte && sp().hullNr === 2 && tur === 2 && sp().r.tittet[2] && sp().r.hand == null) {
      r.trekk(2, { trekk: 1 });
      const kort = sp().r.hand;
      assert.ok(kort != null);
      r.borte(2);
      borte = true;
      assert.deepEqual(somJson(sp().ute), [2]);
      assert.equal(sp().r.hand, null, "the card in hand stays with the seat that left");
      assert.equal(sp().r.kast.at(-1), kort, "the card in hand goes on the discards");
      assert.ok(sp().r.fase === "ferdig" || sp().r.tur === 0, "the turn did not pass on");
      const for_ = JSON.stringify(sp());
      r.trekk(2, { trekk: 1 });
      r.trekk(2, { hull: 3 });
      assert.equal(JSON.stringify(sp()), for_, "a move from the seat that left is ignored");
      continue;
    }
    r.trekk(tur, golfTrekk(Mobil, sp(), tilf));
  }
  assert.ok(borte, "nobody left");
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(sp().poeng.every((x) => x.length === 5));
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(0));

  // Leaving during «one more turn each»: the knock still ends the hole after the turns that are left.
  const r2 = rom("golfballen", 3, { var: "fire", hull: 1 });
  const sp2 = () => r2.tlf[0].S.spill;
  r2.trekk(0, { titt: 1 });
  r2.trekk(0, { bank: 1 });
  assert.equal(sp2().r.tur, 1);
  r2.borte(1);
  assert.equal(sp2().r.tur, 2, "the knock: the seat that left is skipped");
  r2.trekk(2, { titt: 1 });
  r2.trekk(2, { trekk: 1 });
  r2.trekk(2, { kast: 1 });
  assert.equal(sp2().r.fase, "ferdig", "the hole ends after the last one still in");
  assert.ok(r2.tlf[0].def.nett.ferdig(r2.tlf[0].S));
  assert.deepEqual(somJson(sp2().poeng.map((x) => x.length)), [1, 1, 1]);
  likt(r2.tlf[0], r2.tlf[2]);
  likt(r2.tlf[0], r2.sen(2));
  // Fewer than two left (the room ends such a match itself): over on every phone.
  const r3 = rom("golfballen", 3, { var: "seks", hull: 5 });
  r3.borte(2);
  r3.borte(1);
  assert.ok(r3.tlf[0].S.spill.ferdig && r3.tlf[0].def.nett.ferdig(r3.tlf[0].S));
});

// ---------- The free-text games: everyone writes on their own phone ----------

// What R.nett.tekst makes of a long answer with control and direction characters.
const SKITTEN = "Bananer\u0000 i‮ pyjamas\n " + "x".repeat(80);
const REN = "Bananer i pyjamas " + "x".repeat(42);
const SKRIPT = "<script>window.__x=1</script>";
const BILDE = '<img src=x onerror="window.__x=2">';

test("Brevduen: three phones – answers cleaned and hidden until all are in, the room's order, everyone points, the leader goes on; illegal moves ignored", () => {
  const r = rom("brevduen", 3, { runder: 3 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().fase, "skriv");
  assert.equal(sp().r.leder, 0, "the host leads match 1");
  assert.equal(a.def.nett.skjerm(a.S), "n-skriv");
  const k0 = sp().r.k;
  r.trekk(1, { bytt: 1 }); // only the leader takes another question
  assert.equal(sp().r.k, k0);
  r.trekk(0, { bytt: 1 });
  assert.notEqual(sp().r.k, k0);
  const k = sp().r.k;
  r.trekk(0, { svar: SKITTEN, k });
  assert.equal(sp().r.svar[0], REN, "cleaned when it is played");
  r.trekk(0, { svar: "igjen", k }); // twice
  r.trekk(0, { bytt: 1 }); // someone has written: no other question now
  r.trekk(1, { svar: " \u0007 ", k }); // nothing left after cleaning
  r.trekk(1, { svar: "gammelt", k: k0 }); // the question before
  r.trekk(1, { svar: 42, k }); // not text
  r.trekk(7, { svar: "x", k }); // no such seat
  r.trekk(1, { pek: 0, v: 0 }); // not the time for pointing
  assert.equal(sp().r.k, k);
  assert.deepEqual(somJson(sp().r.svar), [REN, null, null]);
  assert.equal(b.def.nett.tur(b.S), 1, "my turn while I haven't written");
  r.trekk(1, { svar: SKRIPT, k });
  assert.equal(sp().fase, "skriv", "not shown before everyone is in");
  r.trekk(2, { svar: BILDE, k });
  assert.equal(sp().fase, "pek");
  assert.deepEqual(somJson(sp().r.svar), [REN, SKRIPT, BILDE], "kept as text: the screens escape it");
  assert.deepEqual(somJson(sp().r.rekke.slice().sort()), [0, 1, 2]);
  let runder = 1;
  let lurt = 0;
  let riktig = 0;
  for (let steg = 0; steg < 200 && !sp().ferdig; steg++) {
    const s = sp();
    if (s.fase === "skriv") {
      if (s.r.svar.every((x) => x == null)) {
        runder++;
        assert.equal(s.r.leder, s.runde % 3, "one seat on per round");
      }
      for (let i = 0; i < 3; i++) r.trekk(i, { svar: `Svar ${s.runde}-${i}`, k: s.r.k });
      continue;
    }
    if (s.fase === "pek") {
      const v = s.r.vis;
      const forfatter = s.r.rekke[v];
      r.trekk(0, { pek: 0, v }); // never myself
      r.trekk(1, { pek: 0, v: v + 1 }); // another answer
      r.trekk(1, { pek: 9, v }); // no such seat
      assert.equal(s.fase, "pek");
      for (let i = 0; i < 3; i++) {
        const andre = [0, 1, 2].filter((x) => x !== i);
        const gjett = i !== forfatter && (steg + i) % 2 === 0 ? forfatter : andre.find((x) => x !== forfatter);
        r.trekk(i, { pek: gjett, v });
        if (i < 2) assert.equal(s.fase, "pek", "the author stays hidden until everyone has pointed");
      }
      assert.equal(s.fase, "fasit");
      assert.equal(s.r.siste.forfatter, forfatter);
      if (s.r.siste.riktige.length) riktig++;
      if (s.r.siste.lurte) lurt++;
      continue;
    }
    const leder = s.r.leder;
    r.trekk((leder + 1) % 3, { neste: s.steg }); // only the leader goes on
    r.trekk(leder, { neste: s.steg + 1 }); // an old tap
    assert.equal(s.fase, "fasit");
    r.trekk(leder, { neste: s.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.equal(runder, 3);
  assert.equal(sp().vist, 9, "every answer of every round was shown");
  assert.ok(riktig && lurt, `riktig ${riktig}, lurt ${lurt}`);
  assert.equal(sp().poeng.reduce((x, y) => x + y, 0), 9 * 2, "each answer gives out one point per other player");
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(0, { svar: "for sent", k: sp().r.k }); // after the end
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
  assert.equal(rom("brevduen", 3, {}, 20261115, 2).tlf[0].S.spill.r.leder, 1, "match 2: the next seat leads");
  assert.equal(rom("brevduen", 3, {}).tlf[0].S.spill.runder, 3);
  const voksen = rom("brevduen", 4, { voksen: true, runder: 5 }).tlf[0].S.spill;
  assert.ok(voksen.stokk.length > rom("brevduen", 4, { runder: 5 }).tlf[0].S.spill.stokk.length, "18+ questions only with the host's setting");
});

test("Brevduen: five phones – a seat that leaves is never waited for, its answers go (also the one being guessed), the next one leads", () => {
  const r = rom("brevduen", 5, { runder: 3 });
  const [a, , , , e] = r.tlf;
  const sp = () => a.S.spill;
  const k = sp().r.k;
  r.trekk(2, { svar: "Seat two", k });
  r.trekk(0, { svar: "Seat zero", k });
  r.borte(2); // wrote, then left: the answer goes
  assert.equal(sp().r.svar[2], null);
  assert.equal(sp().fase, "skriv");
  r.trekk(2, { svar: "back again", k }); // gone: ignored
  r.trekk(1, { svar: "Seat one", k });
  r.trekk(3, { svar: "Seat three", k });
  assert.equal(sp().fase, "skriv");
  r.trekk(4, { svar: "Seat four", k });
  assert.equal(sp().fase, "pek", "the seat that left is not waited for");
  assert.deepEqual(somJson(sp().r.rekke.slice().sort()), [0, 1, 3, 4]);
  // The author of the answer being guessed leaves: that answer goes, the next one comes up.
  const v = sp().r.vis;
  const forfatter = sp().r.rekke[v];
  const andre = [0, 1, 3, 4].filter((i) => i !== forfatter);
  r.trekk(andre[0], { pek: andre[1], v });
  r.borte(forfatter);
  assert.equal(sp().fase, "pek");
  assert.equal(sp().r.rekke.length, 3);
  assert.ok(!sp().r.rekke.includes(forfatter));
  assert.deepEqual(somJson(sp().r.pek), [null, null, null, null, null], "the guesses start again");
  const inne = andre;
  for (let steg = 0; steg < 200 && !sp().ferdig; steg++) {
    const s = sp();
    assert.ok(!s.ute.includes(a.def.nett.tur(a.S)), "never the turn of a seat that left");
    if (s.fase === "skriv") for (const i of inne) r.trekk(i, { svar: `Svar ${i}`, k: s.r.k });
    else if (s.fase === "pek") for (const i of inne) r.trekk(i, { pek: inne.find((x) => x !== i), v: s.r.vis });
    else r.trekk(s.r.leder, { neste: s.steg });
  }
  assert.ok(sp().ferdig);
  assert.equal(sp().ute.length, 2);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  likt(a, e);
  likt(a, r.sen(0));
  // The leader leaves after a reveal: the next seat still in leads.
  const r2 = rom("brevduen", 4, { runder: 3 });
  const s2 = () => r2.tlf[1].S.spill;
  for (let i = 0; i < 4; i++) r2.trekk(i, { svar: `Svar ${i}`, k: s2().r.k });
  for (let i = 0; i < 4; i++) r2.trekk(i, { pek: (i + 1) % 4, v: 0 });
  assert.equal(s2().fase, "fasit");
  r2.borte(0);
  assert.equal(s2().r.leder, 1);
  r2.trekk(1, { neste: s2().steg });
  assert.equal(s2().fase, "pek");
  // Fewer than three left (the room ends such a match itself): over on every phone.
  const r3 = rom("brevduen", 3, {});
  r3.borte(1);
  assert.ok(r3.tlf[0].def.nett.ferdig(r3.tlf[0].S));
});

// Skrønemakeren's cards in the game's order (the same as window.RusjSkrone sees them).
function skroneKort(p) {
  const ut = [];
  p.window.RUSJ_DATA.kort.pakker.forEach((pk) => pk.kort.forEach((k) => ut.push(k)));
  return ut;
}

test("Skrønemakeren: three phones – fakes and votes as moves, the truth gives a bonus, equal fakes merge, the leader reveals; illegal moves ignored", () => {
  const r = rom("skronemakeren", 3, { runder: 3 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const M = a.window.RusjSkrone;
  const KORT = skroneKort(a);
  assert.equal(sp().modus, "nett");
  assert.equal(sp().fase, "skriv");
  assert.equal(sp().r.leder, 0);
  const kort0 = sp().kort;
  r.trekk(2, { bytt: 1 }); // not the leader
  assert.equal(sp().kort, kort0);
  r.trekk(0, { bytt: 1 });
  const kort = sp().kort;
  assert.notEqual(kort, kort0);
  // Seat 1 writes the real answer: the bonus, and another fake to write.
  r.trekk(1, { skrone: KORT[kort].a, kort });
  assert.equal(sp().r.sann[1], true);
  assert.equal(sp().r.skrevet[1], null);
  r.trekk(0, { bytt: 1 }); // someone has written: no other card now
  assert.equal(sp().kort, kort);
  r.trekk(0, { skrone: "En diger fisk", kort });
  r.trekk(0, { skrone: "igjen", kort }); // twice
  r.trekk(2, { skrone: "!!!", kort }); // no letters
  r.trekk(2, { skrone: "x", kort: kort0 }); // the card before
  r.trekk(2, { skrone: "diger fisk", kort }); // the same fake: merged with seat 0's
  assert.equal(sp().fase, "skriv", "not before everyone has written");
  r.trekk(1, { skrone: SKITTEN, kort });
  assert.equal(sp().fase, "stem");
  const r1 = sp().r;
  assert.equal(r1.valg.length, 3, "two fakes (one merged) and the truth");
  const sann = M.sannIndeks(r1.valg);
  const felles = r1.valg.findIndex((v) => v.av.includes(0));
  const ener = r1.valg.findIndex((v) => v.av.includes(1));
  assert.deepEqual(somJson(r1.valg[felles].av), [0, 2]);
  assert.equal(r1.valg[ener].t, REN, "cleaned when it is played");
  assert.deepEqual(somJson(r1.srekke), [0, 2], "the one who wrote the truth sits out the vote");
  r.trekk(1, { stem: sann, rn: 0 }); // sits out
  r.trekk(0, { stem: felles, rn: 0 }); // its own fake
  r.trekk(0, { stem: sann, rn: 1 }); // another round
  r.trekk(0, { stem: 9, rn: 0 }); // no such option
  assert.equal(sp().fase, "stem");
  r.trekk(0, { stem: sann, rn: 0 });
  r.trekk(0, { stem: ener, rn: 0 }); // twice
  r.trekk(2, { stem: ener, rn: 0 });
  assert.equal(sp().fase, "avslor");
  assert.deepEqual(somJson(sp().poeng), [M.SANN, M.BONUS + M.LURT, 0]);
  // The reveal: the leader only, one tap per option, then the points.
  const rekke = M.avslorRekke(sp().r);
  r.trekk(1, { neste: sp().steg });
  assert.equal(sp().r.vist, 0);
  for (let n = 1; n <= rekke.length; n++) {
    r.trekk(0, { neste: sp().steg });
    assert.equal(sp().r.vist, n);
  }
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().fase, "resultat");
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().rn, 1);
  assert.equal(sp().r.leder, 1, "one seat on per round");
  for (let steg = 0; steg < 300 && !sp().ferdig; steg++) {
    const s = sp();
    const r0 = s.r;
    if (s.fase === "skriv") for (let i = 0; i < 3; i++) r.trekk(i, { skrone: `Skrøne ${s.rn} nr ${i}`, kort: s.kort });
    else if (s.fase === "stem") for (const i of r0.srekke) r.trekk(i, { stem: r0.valg.findIndex((v) => !v.av.includes(i)), rn: s.rn });
    else r.trekk(r0.leder, { neste: s.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.equal(sp().spilt, 3);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(1));
  assert.equal(rom("skronemakeren", 3, {}, 20261115, 2).tlf[0].S.spill.r.leder, 1, "match 2: the next seat leads");
});

test("Skrønemakeren: five phones – a seat that leaves is never waited for, its fake goes before the vote, the next one leads", () => {
  const r = rom("skronemakeren", 5, { runder: 3 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const kort = sp().kort;
  r.trekk(3, { skrone: "Noe helt annet", kort });
  r.borte(3); // wrote, then left: the fake goes
  r.trekk(0, { skrone: "Første skrøne", kort });
  r.trekk(1, { skrone: "Andre skrøne", kort });
  r.trekk(2, { skrone: "Tredje skrøne", kort });
  assert.equal(sp().fase, "skriv");
  r.trekk(4, { skrone: "Fjerde skrøne", kort });
  assert.equal(sp().fase, "stem");
  assert.equal(sp().r.valg.length, 5, "four fakes and the truth – not the fake of the seat that left");
  assert.deepEqual(somJson(sp().r.srekke), [0, 1, 2, 4]);
  const sann = sp().r.valg.findIndex((v) => v.sann);
  r.trekk(1, { stem: sann, rn: 0 });
  r.trekk(2, { stem: sann, rn: 0 });
  r.trekk(4, { stem: sann, rn: 0 });
  r.borte(0); // the leader leaves before voting: not waited for, and the next seat leads
  assert.equal(sp().fase, "avslor");
  assert.equal(sp().r.leder, 1);
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.vist, 0, "a seat that left cannot move");
  const inne = [1, 2, 4];
  for (let steg = 0; steg < 300 && !sp().ferdig; steg++) {
    const s = sp();
    assert.ok(!s.ute.includes(a.def.nett.tur(a.S)));
    if (s.fase === "skriv") for (const i of inne) r.trekk(i, { skrone: `Skrøne ${s.rn} ${i}`, kort: s.kort });
    else if (s.fase === "stem") for (const i of s.r.srekke) r.trekk(i, { stem: s.r.valg.findIndex((v) => v.sann), rn: s.rn });
    else r.trekk(s.r.leder, { neste: s.steg });
  }
  assert.ok(sp().ferdig);
  assert.equal(sp().spilt, 3);
  likt(a, b);
  likt(a, r.sen(2));
  // Fewer than three left (the room ends such a match itself): over on every phone.
  const r3 = rom("skronemakeren", 3, {});
  r3.borte(0);
  assert.ok(r3.tlf[1].def.nett.ferdig(r3.tlf[1].S));
});

// Hviskeren's words in the game's order, from the same word bank (for the forbidden hint).
function hviskOrd(p) {
  const ut = [];
  // The forbidden hint: the game's own list (data/forbudt.json), the bank's h when the word is not in it.
  const forbudt = new Map();
  const liste = p.window.RUSJ_DATA.forbudt || {};
  Object.keys(liste).forEach((g) => Object.keys(liste[g]).forEach((o) => forbudt.set(o, liste[g][o])));
  p.window.RUSJ_ORD.kategorier.forEach((k) => k.ord.forEach((e) => !/[,!?]/.test(e[0]) && e[0].trim().split(/\s+/).length <= 2 && ut.push({ o: e[0], h: forbudt.get(e[0]) || e[2] })));
  return ut;
}

test("Hviskeren: three phones – two hints each, twins struck by the rules, the givers strike more, the guesser guesses and judges; illegal moves ignored", () => {
  const r = rom("hviskeren", 3, { runder: 8, forbudt: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const ORD = hviskOrd(a);
  assert.equal(sp().modus, "nett");
  assert.equal(sp().r.gjetter, 0, "the host guesses first in match 1");
  assert.equal(sp().r.per, 2, "three players: two hints each");
  assert.equal(a.def.nett.skjerm(a.S), "n-skriv");
  const ord0 = sp().r.ord;
  r.trekk(2, { bytt: 1 }); // not the first hint giver
  r.trekk(0, { bytt: 1 }); // the guesser
  assert.equal(sp().r.ord, ord0);
  r.trekk(1, { bytt: 1 });
  const ord = sp().r.ord;
  assert.notEqual(ord, ord0);
  const ordet = ORD[ord].o;
  r.trekk(0, { hint: ["Zorbel", "Kviff"], ord }); // the guesser gives no hints
  r.trekk(1, { hint: ["Zorbel"], ord }); // one too few
  r.trekk(1, { hint: ["to ord", "Kviff"], ord }); // one word each
  r.trekk(1, { hint: [ordet, "Kviff"], ord }); // the word itself
  r.trekk(1, { hint: [ORD[ord].h, "Kviff"], ord }); // the forbidden hint
  r.trekk(1, { hint: ["Kviff", "kviff"], ord }); // the same twice
  r.trekk(1, { hint: ["Zorbel", "Kviff"], ord: ord0 }); // another word
  assert.deepEqual(somJson(sp().r.gitt), [null, null, null]);
  assert.equal(b.def.nett.tur(b.S), 1);
  r.trekk(1, { hint: ["Zorbel", "Kviff\u0000"], ord });
  r.trekk(1, { hint: ["Plonk", "Snerk"], ord }); // twice
  assert.equal(sp().r.fase, "skriv");
  r.trekk(2, { hint: ["zorbelen", "Plonk"], ord });
  assert.equal(sp().r.fase, "sjekk");
  assert.deepEqual(
    somJson(sp().r.hint),
    [
      { i: 1, t: "Zorbel", a: true, s: true },
      { i: 1, t: "Kviff", a: false, s: false },
      { i: 2, t: "zorbelen", a: true, s: true },
      { i: 2, t: "Plonk", a: false, s: false },
    ],
    "twins (zorbel / zorbelen) struck the same on every phone",
  );
  r.trekk(0, { stryk: 1 }); // the guesser can't strike
  r.trekk(2, { stryk: 9 }); // no such hint
  r.trekk(2, { stryk: 3 });
  assert.equal(sp().r.hint[3].s, true);
  r.trekk(1, { stryk: 3 });
  assert.equal(sp().r.hint[3].s, false, "and back");
  r.trekk(0, { gjett: "sjekk" }); // not yet
  r.trekk(2, { neste: sp().steg }); // not the first hint giver
  assert.equal(sp().r.fase, "sjekk");
  r.trekk(1, { neste: sp().steg });
  assert.equal(sp().r.fase, "gjett");
  assert.equal(a.def.nett.tur(a.S), 0);
  r.trekk(1, { gjett: "sjekk" }); // only the guesser
  r.trekk(0, { gjett: "sjekk" });
  assert.equal(sp().r.fase, "svar");
  assert.equal(sp().r.utfall, null);
  r.trekk(0, { neste: sp().steg }); // not judged yet
  r.trekk(1, { utfall: "riktig" }); // only the guesser judges
  r.trekk(0, { utfall: "kanskje" });
  assert.equal(sp().r.utfall, null);
  r.trekk(0, { utfall: "riktig" });
  r.trekk(0, { utfall: "feil" }); // judged already
  assert.equal(sp().r.utfall, "riktig");
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().poeng, 1);
  assert.equal(sp().logg.length, 1);
  assert.equal(sp().r.gjetter, 1, "the next seat guesses");
  const utfall = ["feil", "pass", "riktig"];
  let feil = 0;
  for (let steg = 0; steg < 400 && !sp().ferdig; steg++) {
    const s = sp();
    const g = s.r.gjetter;
    const givere = [0, 1, 2].filter((i) => i !== g);
    if (s.r.fase === "skriv") givere.forEach((i, n) => r.trekk(i, { hint: [`Qwx${s.nr}a${n}`, `Vyk${s.nr}b${n}`], ord: s.r.ord }));
    else if (s.r.fase === "sjekk") r.trekk(a.def.nett.tur(a.S), { neste: s.steg });
    else if (s.r.fase === "gjett") r.trekk(g, { gjett: s.logg.length % 3 === 1 ? "pass" : "sjekk" });
    else if (!s.r.utfall) {
      const u = utfall[s.logg.length % 3];
      if (u === "feil") feil++;
      r.trekk(g, { utfall: u });
    } else r.trekk(g, { neste: s.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.ok(feil > 0 && sp().tapt > 0, "a wrong guess costs a card");
  assert.equal(sp().logg.length + sp().tapt, 8);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
  assert.equal(rom("hviskeren", 3, {}, 20261115, 2).tlf[0].S.spill.r.gjetter, 1, "match 2: the next seat guesses first");
  assert.equal(rom("hviskeren", 4, {}).tlf[0].S.spill.r.per, 1, "four players: one hint each");
  assert.equal(rom("hviskeren", 4, {}).tlf[0].S.spill.runder, 13);
});

test("Hviskeren: a seat that leaves is never waited for; if the guesser leaves, the next one guesses a new word and no card is lost", () => {
  const r = rom("hviskeren", 5, { runder: 8 });
  const [a, , , , e] = r.tlf;
  const sp = () => a.S.spill;
  let ord = sp().r.ord;
  r.trekk(2, { hint: ["Zorbel"], ord });
  r.borte(2); // wrote, then left: its hint goes
  r.trekk(1, { hint: ["Kviff"], ord });
  r.trekk(3, { hint: ["Plonk"], ord });
  assert.equal(sp().r.fase, "skriv");
  r.trekk(4, { hint: ["Snerk"], ord });
  assert.equal(sp().r.fase, "sjekk", "the seat that left is not waited for");
  assert.deepEqual(somJson(sp().r.hint.map((h) => h.i)), [1, 3, 4]);
  r.trekk(1, { neste: sp().steg });
  r.trekk(0, { gjett: "sjekk" });
  r.trekk(0, { utfall: "riktig" });
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.gjetter, 1);
  assert.equal(sp().r.per, 1, "four still in: one hint each");
  ord = sp().r.ord;
  for (const i of [0, 3, 4]) r.trekk(i, { hint: [`Hint${i}`], ord });
  r.trekk(3, { neste: sp().steg });
  assert.equal(sp().r.fase, "gjett");
  r.borte(1); // the guesser leaves: a new word for the next seat still in, no card lost
  assert.equal(sp().r.fase, "skriv");
  assert.equal(sp().r.gjetter, 3);
  assert.notEqual(sp().r.ord, ord);
  assert.equal(sp().logg.length, 1);
  assert.equal(sp().r.per, 2, "three still in: two hints each");
  for (let steg = 0; steg < 400 && !sp().ferdig; steg++) {
    const s = sp();
    const g = s.r.gjetter;
    assert.ok(!s.ute.includes(a.def.nett.tur(a.S)));
    const givere = [0, 3, 4].filter((i) => i !== g);
    if (s.r.fase === "skriv") givere.forEach((i, n) => r.trekk(i, { hint: [`Qwx${s.nr}a${n}`, `Vyk${s.nr}b${n}`], ord: s.r.ord }));
    else if (s.r.fase === "sjekk") r.trekk(a.def.nett.tur(a.S), { neste: s.steg });
    else if (s.r.fase === "gjett") r.trekk(g, { gjett: "pass" });
    else r.trekk(g, { neste: s.steg });
  }
  assert.ok(sp().ferdig);
  assert.equal(sp().logg.length, 8);
  likt(a, e);
  likt(a, r.sen(3));
  // The first hint giver leaves while the hints are checked: the next giver sends them on.
  const r2 = rom("hviskeren", 5, {});
  const s2 = () => r2.tlf[0].S.spill;
  for (const i of [1, 2, 3, 4]) r2.trekk(i, { hint: [`Hint${i}`], ord: s2().r.ord });
  assert.equal(s2().r.fase, "sjekk");
  r2.borte(1);
  r2.trekk(2, { neste: s2().steg });
  assert.equal(s2().r.fase, "gjett");
  // The guesser leaves after judging: the round counts.
  r2.trekk(0, { gjett: "sjekk" });
  r2.trekk(0, { utfall: "riktig" });
  r2.borte(0);
  assert.equal(s2().logg.length, 1);
  assert.equal(s2().poeng, 1);
});

test("Sauen: four phones – answers grouped the same on every phone, the leader reveals, merges and splits, the black sheep, the first to the target wins", () => {
  const r = rom("sauen", 4, { mal: 5 });
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().mal, 5);
  assert.equal(sp().sauUte, false);
  assert.equal(sp().r.leder, 0);
  const q0 = sp().r.q;
  r.trekk(3, { bytt: 1 }); // not the leader
  assert.equal(sp().r.q, q0);
  r.trekk(0, { bytt: 1 });
  const q = sp().r.q;
  assert.notEqual(q, q0);
  r.trekk(0, { svar: "Banan", q });
  r.trekk(0, { svar: "Eple", q }); // twice
  r.trekk(0, { bytt: 1 }); // someone has answered
  r.trekk(1, { svar: "...", q }); // no letters
  r.trekk(1, { svar: "bananer", q: q0 }); // the question before
  assert.equal(sp().r.q, q);
  r.trekk(1, { svar: "bananer", q });
  r.trekk(2, { svar: "en banan", q });
  assert.equal(sp().r.fase, "skriv");
  assert.equal(d.def.nett.tur(d.S), 3);
  r.trekk(3, { svar: SKITTEN, q });
  assert.equal(sp().r.fase, "avslor");
  assert.equal(sp().r.inn[3], REN);
  assert.equal(sp().r.grupper.length, 2, "banan, bananer and en banan are one group");
  // The reveal: the leader only.
  r.trekk(1, { neste: sp().steg });
  assert.equal(sp().r.vist, 0);
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.vist, 1);
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.avslort, true);
  // Merge, take back, split, take back – the leader only.
  r.trekk(1, { sla: [0, 1] });
  assert.equal(sp().r.grupper.length, 2);
  r.trekk(0, { sla: [0, 0] }); // the same group
  r.trekk(0, { sla: [0, 5] }); // no such group
  r.trekk(0, { sla: [0, 1] });
  assert.equal(sp().r.grupper.length, 1);
  r.trekk(0, { angre: 1 });
  assert.equal(sp().r.grupper.length, 2);
  const stor = sp().r.grupper.findIndex((g) => g.length > 1);
  r.trekk(0, { delOpp: stor });
  assert.equal(sp().r.grupper.length, 3);
  r.trekk(0, { angre: 1 });
  r.trekk(0, { angre: 1 }); // nothing more to take back
  assert.equal(sp().r.grupper.length, 2);
  r.trekk(0, { neste: sp().steg }); // «Del ut poengene»
  assert.equal(sp().r.fase, "poeng");
  assert.deepEqual(somJson(sp().poeng), [1, 1, 1, 0]);
  assert.equal(sp().sau, 3, "alone: the black sheep");
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.leder, 1, "one seat on per round");
  for (let steg = 0; steg < 400 && !sp().ferdig; steg++) {
    const s = sp();
    if (s.r.fase === "skriv") for (let i = 0; i < 4; i++) r.trekk(i, { svar: "Sol", q: s.r.q });
    else r.trekk(s.r.leder, { neste: s.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.deepEqual(somJson(sp().vinnere), [0, 1, 2], "the black sheep can't win");
  assert.equal(a.def.nett.skjerm(a.S), "vinner");
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(3));
  assert.equal(rom("sauen", 4, {}, 20261115, 2).tlf[0].S.spill.r.leder, 1, "match 2: the next seat leads");
  assert.equal(rom("sauen", 3, {}).tlf[0].S.spill.sauUte, true, "three players: the sheep is at pasture");
  assert.equal(rom("sauen", 8, {}).tlf[0].S.spill.mal, 5, "the target follows the group when the host has not chosen one");
});

test("Sauen: a seat that leaves is never waited for, its answer leaves the reveal, the black sheep goes with it, the next one leads", () => {
  const r = rom("sauen", 5, { mal: 5 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const q = sp().r.q;
  ["Ost", "Ost", "Melk", "Brød"].forEach((t, i) => r.trekk(i, { svar: t, q }));
  r.borte(4); // never answered: not waited for
  assert.equal(sp().r.fase, "avslor");
  assert.equal(sp().r.svar.length, 4);
  r.trekk(0, { neste: sp().steg });
  r.borte(3); // its answer («Brød», alone) leaves the reveal
  assert.equal(sp().r.grupper.length, 2);
  assert.ok(sp().r.rekkefolge.every((g) => g < 2));
  for (let n = 0; n < 5 && !sp().r.avslort; n++) r.trekk(0, { neste: sp().steg });
  r.trekk(0, { neste: sp().steg });
  assert.deepEqual(somJson(sp().poeng), [1, 1, 0, 0, 0]);
  assert.equal(sp().sau, 2, "«Melk» stood alone");
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.leder, 1, "one seat on per round");
  // The holder of the black sheep leaves: the sheep goes with it. (Only two are left: the match is
  // over – the room ends it too.)
  r.trekk(2, { svar: "Te", q: sp().r.q });
  r.borte(2);
  assert.equal(sp().sau, -1);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.deepEqual(somJson(sp().vinnere), [0, 1], "the leaders so far, among those still in");
  likt(a, b);
  likt(a, r.sen(0));
  // A leader that leaves: the next seat still in leads.
  const r2 = rom("sauen", 4, {});
  r2.borte(0);
  assert.equal(r2.tlf[1].S.spill.r.leder, 1);
  for (const i of [1, 2, 3]) r2.trekk(i, { svar: "Hav", q: r2.tlf[1].S.spill.r.q });
  assert.equal(r2.tlf[1].S.spill.r.fase, "avslor");
  r2.trekk(1, { neste: r2.tlf[1].S.spill.steg });
  assert.equal(r2.tlf[1].S.spill.r.avslort, true);
});

// ---------- Nissen, Spionen, Varulven: hidden roles, everyone answers at once ----------

// Every phone draws its screen after every move (a screen that cannot be drawn fails the test).
function medSkjerm(r) {
  const tegn = () => {
    for (const p of r.tlf) {
      const navn = p.def.nett.skjerm(p.S);
      assert.equal(typeof p.def.skjermer[navn].vis(p.S), "string", `${navn} on seat ${p.meg}`);
    }
  };
  const trekk = r.trekk.bind(r);
  r.trekk = (sete, t) => {
    trekk(sete, t);
    tegn();
  };
  tegn();
  return r;
}

test("Nissen: three rounds for three phones – only one's own bowl, the leader moves the round on, everyone points, the points", () => {
  const r = medSkjerm(rom("nissen", 3, { runder: 3 }));
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().runder, 3);
  assert.equal(a.def.nett.skjerm(a.S), "nettspill");
  let sporsmal = 0;
  for (let runde = 0; runde < 3; runde++) {
    const m = sp().mandel;
    const led = runde % 3;
    for (const p of r.tlf) assert.equal(p.S.spill.mandel, m, "the same almond on every phone");
    // Each phone's card shows its own bowl, never another seat's.
    for (const p of r.tlf) assert.equal(/ng-se har/.test(p.def.hemmelig.innhold(p.S, "nett").html), p.meg === m);
    assert.equal(a.def.nett.tur(a.S), 0, "everyone looks at once: A has not");
    r.trekk(led, { nissen: runde }); // before everyone has looked
    r.trekk(1, { sett: runde + 1 }); // another round
    r.trekk(0, { sett: runde });
    r.trekk(0, { sett: runde }); // twice
    assert.equal(sp().fase, "se");
    assert.equal(a.def.nett.tur(a.S), null, "A has looked; two still to look");
    r.trekk(1, { sett: runde });
    assert.equal(a.def.nett.tur(a.S), 2, "one left: waiting for C");
    r.trekk(2, { sett: runde });
    assert.equal(sp().fase, "munn");
    assert.equal(a.def.nett.tur(a.S), led);
    r.trekk((led + 1) % 3, { nissen: runde }); // not the leader
    assert.equal(sp().fase, "munn");
    r.trekk(led, { nissen: runde });
    assert.equal(sp().fase, "prat");
    const forste = sp().spurt;
    r.trekk(led, { sporsmal: runde });
    assert.notEqual(sp().spurt, forste, "the elf never asks the same one twice in a row");
    sporsmal += 2;
    r.trekk((led + 1) % 3, { pek: runde }); // not the leader
    assert.equal(sp().fase, "prat");
    r.trekk(led, { pek: runde });
    assert.equal(sp().fase, "pek");
    const x = (m + 1) % 3;
    const y = (m + 2) % 3;
    r.trekk(x, { stem: x, r: runde }); // not at oneself
    r.trekk(x, { stem: 7, r: runde }); // no such seat
    r.trekk(x, { stem: m, r: runde + 1 }); // another round
    r.trekk(x, { stem: m, r: runde });
    r.trekk(x, { stem: y, r: runde }); // only once
    r.trekk(m, { stem: x, r: runde });
    assert.equal(sp().fase, "pek", "one has not pointed yet");
    r.trekk(y, { stem: x, r: runde });
    assert.equal(sp().fase, "fasit");
    assert.deepEqual(somJson(sp().siste.riktige), [x]);
    assert.equal(sp().siste.lurte, 1);
    assert.deepEqual(somJson(sp().siste.pluss), [0, 1, 2].map((i) => (i === x || i === m ? 1 : 0)));
    if (runde < 2) {
      assert.equal(a.def.nett.tur(a.S), (runde + 1) % 3, "the next round's leader starts it");
      r.trekk((runde + 2) % 3, { runde: runde + 1 }); // not the next leader
      assert.equal(sp().fase, "fasit");
      r.trekk((runde + 1) % 3, { runde: runde + 2 }); // not the next round
      r.trekk((runde + 1) % 3, { runde: runde + 1 });
      assert.equal(sp().fase, "se");
      assert.equal(sp().runde, runde + 1);
    }
  }
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(sp().spilt, 3);
  assert.equal(sp().poeng.reduce((s, p) => s + p, 0), 6, "two points a round");
  assert.equal(new Set(sp().brukt).size, sporsmal, "a new question each time, never twice in a match");
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(1));
  const k2 = rom("nissen", 3, { runder: 9 }, 20261115, 2).tlf[0];
  assert.equal(k2.S.spill.runder, 5, "an unknown number of rounds: five");
  assert.equal(k2.def.nett.tur(k2.S), 0, "everyone looks first");
  assert.equal(k2.S.spill.forste, 1, "match 2: the next seat leads first");
});

test("Nissen: a seat that leaves is skipped – also as the leader; with the almond the round does not count; under three the match is over", () => {
  const r = medSkjerm(rom("nissen", 6, { runder: 5 }));
  const [a] = r.tlf;
  const sp = () => a.S.spill;
  const inne = () => [0, 1, 2, 3, 4, 5].filter((i) => !sp().ute.includes(i));
  const se = (k) => inne().forEach((i) => r.trekk(i, { sett: k }));
  const pek = (k) => {
    const m = sp().mandel;
    inne().forEach((i) => r.trekk(i, { stem: i === m ? inne().find((j) => j !== m) : m, r: k }));
  };
  // Round 0 (A leads): a seat that is neither the leader nor the almond holder leaves while the
  // others look – nobody waits for it.
  const x = [5, 4, 3].find((i) => i !== sp().mandel);
  inne().filter((i) => i !== x).forEach((i) => r.trekk(i, { sett: 0 }));
  assert.equal(sp().fase, "se");
  r.borte(x);
  assert.equal(sp().fase, "munn", "the seat that left is not waited for");
  r.trekk(x, { nissen: 0 }); // gone
  r.trekk(0, { nissen: 0 });
  r.trekk(0, { pek: 0 });
  pek(0);
  assert.equal(sp().fase, "fasit");
  assert.equal(sp().siste.lurte, 0, "the seat that left is neither fooled nor right");
  assert.equal(sp().siste.riktige.length, 4);
  // Round 1: its leader leaves before the elf – the next seat still in leads.
  const l1 = a.def.nett.tur(a.S);
  r.trekk(l1, { runde: 1 });
  assert.notEqual(sp().mandel, x, "the almond never goes to a seat that left");
  se(1);
  if (sp().mandel === l1) {
    r.borte(l1);
    assert.ok(sp().siste.tom, "the leader had the almond: the round does not count");
  } else {
    r.borte(l1);
    const ny = a.def.nett.tur(a.S);
    assert.ok(ny !== l1 && !sp().ute.includes(ny), "a new leader");
    r.trekk(l1, { nissen: 1 });
    assert.equal(sp().fase, "munn");
    r.trekk(ny, { nissen: 1 });
    r.trekk(ny, { pek: 1 });
    pek(1);
    assert.equal(sp().fase, "fasit");
  }
  // Round 2: the almond holder leaves while the elf asks – the round gives nobody anything.
  r.trekk(a.def.nett.tur(a.S), { runde: 2 });
  se(2);
  r.trekk(a.def.nett.tur(a.S), { nissen: 2 });
  const poeng = somJson(sp().poeng);
  const m2 = sp().mandel;
  r.borte(m2);
  assert.equal(sp().fase, "fasit");
  assert.ok(sp().siste.tom);
  assert.deepEqual(somJson(sp().poeng), poeng, "the round that did not count gave nothing");
  assert.equal(sp().spilt, 2);
  assert.ok(!a.def.nett.ferdig(a.S));
  likt(a, r.sen(inne()[0]));
  // Under three left: over on every phone.
  r.borte(inne().find((i) => i !== 0));
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  for (const p of r.tlf) assert.ok(p.def.nett.ferdig(p.S));
});

test("Spionen: three rounds for four phones – own cards, «Klar», stop and vote, the accused spy guesses, a bold spy, the points", () => {
  const r = medSkjerm(rom("spionen", 4, { spioner: 1, tid: 5, runder: 3, pakker: ["hverdag"] }));
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().tid, 5);
  assert.deepEqual(somJson(sp().pakker), ["hverdag"]);
  const alle = [0, 1, 2, 3];
  const klar = (k) => alle.forEach((i) => r.trekk(i, { klar: k }));
  const spion = () => sp().r.spioner[0];
  const STED = (i) => a.window.RUSJ_DATA.steder.pakker.flatMap((p) => p.steder)[i];
  const stedINorsk = (i) => STED(i).navn;
  // Round 1: the same round on every phone; each card shows only its own.
  for (const p of r.tlf) assert.deepEqual(somJson(p.S.spill.r), somJson(sp().r));
  assert.equal(sp().r.spioner.length, 1);
  for (const p of r.tlf) {
    const html = p.def.hemmelig.innhold(p.S, "nett").html;
    if (p.meg === spion()) assert.ok(/Oppdraget ditt/.test(html) && !html.includes(stedINorsk(sp().r.sted)), "the spy's card has no place");
    else assert.ok(html.includes(stedINorsk(sp().r.sted)) && !/Oppdraget ditt/.test(html), "a player's card has the place");
  }
  assert.equal(a.def.nett.skjerm(a.S), "nettkort");
  r.trekk(0, { stopp: 1 }); // before the round has started
  r.trekk(0, { klar: 2 }); // another round
  klar(1);
  assert.equal(sp().fase, "runde");
  assert.equal(a.def.nett.skjerm(a.S), "nettrunde");
  assert.equal(a.def.nett.tur(a.S), null, "while you talk, nobody has the turn");
  const s1 = spion();
  const uskyldig = alle.find((i) => i !== s1);
  r.trekk((s1 + 1) % 4, { gjett: sp().r.sted, r: 1 }); // only a spy can guess
  assert.equal(sp().fase, "runde");
  r.trekk(uskyldig, { stopp: 1 });
  assert.equal(sp().fase, "stem");
  assert.equal(sp().stopper, uskyldig);
  r.trekk(uskyldig, { stopp: 1 }); // already voting
  r.trekk(0, { stem: 0, r: 1 }); // not oneself
  r.trekk(0, { stem: 9, r: 1 }); // no such seat
  alle.forEach((i) => r.trekk(i, { stem: i === uskyldig ? alle.find((j) => j !== i) : uskyldig, r: 1 }));
  assert.equal(sp().anklaget, uskyldig);
  assert.equal(sp().fase, "resultat");
  assert.equal(sp().utfall.grunn, "uskyldig");
  assert.ok(sp().utfall.spionVant);
  assert.equal(sp().poeng[s1], 2, "an innocent was accused: 2 to the spy");
  // Round 2, started by the next seat: the spy stops the clock on its own and names the place.
  assert.equal(a.def.nett.tur(a.S), 1);
  r.trekk(0, { runde: 2 }); // not the leader of round 2
  r.trekk(1, { runde: 3 }); // not the next round
  assert.equal(sp().fase, "resultat");
  r.trekk(1, { runde: 2 });
  assert.equal(sp().runde, 2);
  klar(2);
  const s2 = spion();
  r.trekk(s2, { gjett: 9999, r: 2 }); // no such place
  r.trekk(s2, { gjett: sp().r.sted, r: 2 });
  assert.equal(sp().utfall.grunn, "gjettet");
  assert.ok(sp().utfall.modig);
  assert.equal(sp().utfall.pluss[s2], 3, "a bold spy: 3 points");
  // Round 3: caught – the spy guesses wrong; everyone else gets 1, the one who called stop 1 more.
  r.trekk(2, { runde: 3 });
  klar(3);
  const s3 = spion();
  const stopper = alle.find((i) => i !== s3);
  r.trekk(stopper, { stopp: 3 });
  alle.forEach((i) => r.trekk(i, { stem: i === s3 ? stopper : s3, r: 3 }));
  assert.equal(sp().fase, "gjett");
  assert.equal(a.def.nett.tur(a.S), s3, "the accused spy has the turn");
  assert.equal(a.def.nett.skjerm(a.S), "nettgjett");
  const feil = a.window.RUSJ_DATA.steder.pakker[0].steder.findIndex((_, i) => i !== sp().r.sted);
  r.trekk(stopper, { gjett: feil, r: 3 }); // not the accused
  assert.equal(sp().fase, "gjett");
  r.trekk(s3, { gjett: feil, r: 3 });
  assert.equal(sp().utfall.grunn, "feilgjett");
  assert.equal(sp().utfall.stoppet, stopper);
  assert.deepEqual(somJson(sp().utfall.pluss), alle.map((i) => (i === s3 ? 0 : 1)));
  assert.equal(sp().fangst[stopper], 1);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(sp().spilt, 3);
  assert.equal(sp().logg.length, 3);
  likt(a, b);
  likt(a, c);
  likt(a, d);
  likt(a, r.sen(2));
  // Match 2: the next seat leads; no packs in the setup gives the usual ones.
  const k2 = rom("spionen", 4, { runder: 3 }, 777, 2).tlf[0].S.spill;
  assert.equal(k2.forste, 1);
  assert.ok(k2.pakker.length >= 1 && k2.tid === 5, "four players: five minutes");
});

test("Spionen: a tie goes back to the round, «uenige», «Fri» ends when the leader says so; a spy that leaves voids the round; under three it is over", () => {
  const r = medSkjerm(rom("spionen", 5, { spioner: 1, runder: 0 }));
  const [a] = r.tlf;
  const sp = () => a.S.spill;
  const inne = () => [0, 1, 2, 3, 4].filter((i) => !sp().ute.includes(i));
  const klar = (k) => inne().forEach((i) => r.trekk(i, { klar: k }));
  klar(1);
  // A tie: two names with two votes each – back to the round, nobody accused.
  const [x, y] = inne().filter((i) => i !== sp().r.spioner[0]);
  const resten = inne().filter((i) => i !== x && i !== y);
  r.trekk(x, { stopp: 1 });
  r.trekk(x, { stem: y, r: 1 });
  r.trekk(y, { stem: x, r: 1 });
  r.trekk(resten[0], { stem: x, r: 1 });
  r.trekk(resten[1], { stem: y, r: 1 });
  r.trekk(resten[2], { stem: resten[0], r: 1 });
  assert.equal(sp().fase, "runde", "two with two votes each: back to the round");
  assert.ok(sp().uavgjort);
  assert.equal(sp().anklaget, null);
  assert.equal(sp().stemmer, null);
  assert.equal(sp().stopper, null);
  // Time is up and the group cannot agree: the spy escapes.
  r.trekk(x, { uenige: 1 });
  assert.equal(sp().fase, "resultat");
  assert.equal(sp().utfall.grunn, "uenige");
  assert.equal(sp().poeng[sp().r.spioner[0]], 2);
  // «Fri»: only the leader of the next round can end it, and only on the result.
  const leder = a.def.nett.tur(a.S);
  r.trekk((leder + 1) % 5, { kaaring: 1 });
  assert.ok(!sp().ferdig);
  r.trekk(leder, { runde: 2 });
  klar(2);
  // The spy leaves mid-round: the round does not count.
  const poeng = somJson(sp().poeng);
  const spilt = sp().spilt;
  const s2 = sp().r.spioner[0];
  r.trekk(inne().find((i) => i !== s2), { stopp: 2 });
  r.borte(s2);
  assert.equal(sp().fase, "resultat");
  assert.ok(sp().utfall.tom);
  assert.deepEqual(somJson(sp().poeng), poeng);
  assert.equal(sp().spilt, spilt);
  // Round 3 among four: the spy is never a seat that left; one that votes and then leaves is not waited for.
  r.trekk(a.def.nett.tur(a.S), { runde: 3 });
  assert.ok(!sp().ute.some((i) => sp().r.spioner.includes(i)));
  klar(3);
  const s3 = sp().r.spioner[0];
  const andre = inne().filter((i) => i !== s3);
  r.trekk(andre[0], { stopp: 3 });
  for (const i of andre.slice(0, 2)) r.trekk(i, { stem: s3, r: 3 });
  r.trekk(s3, { stem: andre[0], r: 3 });
  assert.equal(sp().fase, "stem");
  r.borte(andre[2]); // the last one leaves before voting
  assert.equal(sp().fase, "gjett", "nobody waits for the seat that left");
  r.trekk(s3, { gjett: sp().r.sted, r: 3 });
  assert.equal(sp().utfall.grunn, "gjettet");
  assert.ok(!sp().utfall.modig);
  likt(a, r.sen(andre[0]));
  // «Fri»: the leader ends the match.
  const l4 = a.def.nett.tur(a.S);
  r.trekk(l4, { kaaring: 3 });
  assert.ok(a.def.nett.ferdig(a.S));
  // Under three: over.
  const r2 = medSkjerm(rom("spionen", 3, { runder: 5 }));
  r2.borte(r2.tlf[0].S.spill.r.spioner[0] === 1 ? 2 : 1);
  assert.ok(r2.tlf[0].def.nett.ferdig(r2.tlf[0].S));
});

test("Spionen and Varulven: votes for a seat that has since left do not count", () => {
  // Spionen: two vote for an innocent seat that then leaves – it cannot be accused; one each is a tie.
  const r = medSkjerm(rom("spionen", 5, { spioner: 1, runder: 0 }));
  const sp = () => r.tlf[0].S.spill;
  [0, 1, 2, 3, 4].forEach((i) => r.trekk(i, { klar: 1 }));
  const spion = sp().r.spioner[0];
  const [x, n1, n2, n3] = [0, 1, 2, 3, 4].filter((i) => i !== spion);
  r.trekk(n1, { stopp: 1 });
  r.trekk(n1, { stem: x, r: 1 });
  r.trekk(n2, { stem: x, r: 1 });
  r.borte(x);
  r.trekk(n3, { stem: n1, r: 1 });
  r.trekk(spion, { stem: n2, r: 1 });
  assert.equal(sp().anklaget, null, "the seat that left is not accused");
  assert.equal(sp().fase, "runde", "one vote each for those still in: a tie");
  for (const p of r.tlf.slice(1)) if (p.meg !== x) likt(r.tlf[0], p);
  // Varulven «Klassisk»: two vote for the hunter, who then leaves – the village does not wait for its shot.
  const v = medSkjerm(rom("varulven", 6, { modus: "klassisk", ulver: 1, synsk: true, lege: true, jeger: true, tid: 2, fredelig: false }));
  const vs = () => v.tlf[0].S.spill;
  const rolle = (navn) => vs().roller.indexOf(navn);
  const [ulv, synsk, lege, jeger] = ["varulv", "synsk", "lege", "jeger"].map(rolle);
  const [l1, l2] = [0, 1, 2, 3, 4, 5].filter((i) => vs().roller[i] === "landsby");
  [0, 1, 2, 3, 4, 5].forEach((i) => v.trekk(i, { klar: 1 }));
  v.trekk(ulv, { valg: l1, n: 1 });
  v.trekk(synsk, { valg: ulv, n: 1 });
  v.trekk(lege, { valg: lege, n: 1 });
  v.trekk(jeger, { valg: l2, n: 1 });
  v.trekk(l1, { valg: ulv, n: 1 });
  v.trekk(l2, { valg: synsk, n: 1 });
  assert.equal(vs().morgen.offer, l1);
  v.trekk(l1, { stem: 1 });
  assert.equal(vs().fase, "stemme");
  v.trekk(ulv, { mot: jeger, d: 1 });
  v.trekk(synsk, { mot: jeger, d: 1 });
  v.borte(jeger);
  v.trekk(lege, { mot: l2, d: 1 });
  v.trekk(l2, { mot: lege, d: 1 });
  assert.equal(vs().fase, "utkastet");
  assert.equal(vs().utkastet, null, "the hunter had left: one vote each for the others is a tie");
  assert.equal(vs().jeger, null, "nobody waits for a shot");
  v.trekk(l1, { kveld: 2 });
  assert.equal(vs().fase, "natt", "the game goes on");
  for (const p of v.tlf.slice(1)) if (p.meg !== jeger) likt(v.tlf[0], p);
});

test("Varulven: «Klassisk» for six phones – own roles, the night on every phone, the hunter's shot, a tied vote, a saved night, the village wins", () => {
  const r = medSkjerm(rom("varulven", 6, { modus: "klassisk", ulver: 1, synsk: true, lege: true, jeger: true, tid: 2, fredelig: false }));
  const [a] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().type, "klassisk");
  const rolle = (navn) => sp().roller.indexOf(navn);
  const ulv = rolle("varulv");
  const synsk = rolle("synsk");
  const lege = rolle("lege");
  const jeger = rolle("jeger");
  const [l1, l2] = [0, 1, 2, 3, 4, 5].filter((i) => sp().roller[i] === "landsby");
  assert.deepEqual(somJson(sp().roller.slice().sort()), ["jeger", "landsby", "landsby", "lege", "synsk", "varulv"]);
  for (const p of r.tlf) assert.deepEqual(somJson(p.S.spill.roller), somJson(sp().roller), "the same deal on every phone");
  // Each phone's card shows only its own role.
  for (const p of r.tlf) assert.ok(p.def.hemmelig.innhold(p.S, "nett").html.includes(`kort-ord">${{ varulv: "Varulv", synsk: "Synsk", lege: "Lege", jeger: "Jeger", landsby: "Landsbyboer" }[sp().roller[p.meg]]}<`));
  r.trekk(ulv, { valg: l1, n: 1 }); // the night has not fallen
  [0, 1, 2, 3, 4, 5].forEach((i) => r.trekk(i, { klar: 1 }));
  assert.equal(sp().fase, "natt");
  assert.equal(sp().natt, 1);
  // Night 1: the wolf takes the hunter; the doctor guards someone else.
  r.trekk(ulv, { valg: ulv, n: 1 }); // not a wolf
  r.trekk(synsk, { valg: synsk, n: 1 }); // not oneself
  r.trekk(ulv, { valg: jeger, n: 2 }); // another night
  r.trekk(ulv, { valg: jeger, n: 1 });
  r.trekk(ulv, { valg: l1, n: 1 }); // only once
  r.trekk(synsk, { valg: ulv, n: 1 });
  r.trekk(lege, { valg: lege, n: 1 }); // the doctor may guard itself
  r.trekk(jeger, { valg: l1, n: 1 });
  r.trekk(l1, { valg: ulv, n: 1 });
  assert.equal(sp().fase, "natt", "one has not picked");
  assert.equal(a.def.nett.tur(a.S), a.meg === l2 ? l2 : l2, "waiting for the last one");
  r.trekk(l2, { valg: synsk, n: 1 });
  assert.equal(sp().fase, "dag");
  assert.equal(sp().morgen.offer, jeger);
  assert.ok(!sp().levende[jeger]);
  assert.equal(sp().spilleder, jeger, "the first one out leads");
  assert.deepEqual(somJson(sp().hendelser[0].synsk), { av: synsk, sjekket: ulv, ulv: true });
  assert.equal(sp().forrigeBeskyttet, lege);
  // The hunter shoots before the day goes on.
  assert.equal(a.def.nett.tur(a.S), jeger);
  r.trekk(jeger, { stem: 1 }); // the leader, but the hunter has not shot
  assert.equal(sp().fase, "dag");
  r.trekk(l1, { skyt: l2 }); // not the hunter
  r.trekk(jeger, { skyt: jeger }); // not oneself
  r.trekk(jeger, { skyt: l2 });
  assert.ok(!sp().levende[l2]);
  assert.equal(sp().hendelser.at(-1).type, "jeger");
  r.trekk(jeger, { skyt: l1 }); // only one shot
  assert.ok(sp().levende[l1]);
  assert.ok(!a.def.nett.ferdig(a.S), "one wolf, three others: no winner");
  r.trekk(ulv, { stem: 1 }); // not the leader
  r.trekk(jeger, { stem: 1 });
  assert.equal(sp().fase, "stemme");
  // A tied vote: nobody leaves.
  r.trekk(jeger, { mot: ulv, d: 1 }); // the dead don't vote
  r.trekk(ulv, { mot: synsk, d: 1 });
  r.trekk(synsk, { mot: ulv, d: 1 });
  r.trekk(lege, { mot: ulv, d: 1 });
  r.trekk(l1, { mot: l1, d: 1 }); // not oneself
  r.trekk(l1, { mot: jeger, d: 1 }); // not the dead
  r.trekk(l1, { mot: synsk, d: 1 });
  assert.equal(sp().fase, "utkastet");
  assert.equal(sp().utkastet, null, "2–2: nobody");
  assert.ok(sp().ingenUt);
  r.trekk(jeger, { kveld: 3 }); // not the next night
  r.trekk(jeger, { kveld: 2 });
  assert.equal(sp().fase, "natt");
  assert.equal(sp().natt, 2);
  // Night 2: the doctor cannot guard itself two nights running; it guards the seer, whom the wolf takes.
  r.trekk(lege, { valg: lege, n: 2 });
  assert.equal(sp().valg[lege], null);
  r.trekk(lege, { valg: synsk, n: 2 });
  r.trekk(ulv, { valg: synsk, n: 2 });
  r.trekk(synsk, { valg: l1, n: 2 });
  r.trekk(l1, { valg: ulv, n: 2 });
  assert.equal(sp().morgen.offer, null);
  assert.ok(sp().morgen.reddet, "the doctor saved the seer");
  assert.equal(a.def.nett.tur(a.S), null, "the day: you talk");
  r.trekk(jeger, { stem: 2 });
  for (const i of [synsk, lege, l1]) r.trekk(i, { mot: ulv, d: 2 });
  r.trekk(ulv, { mot: l1, d: 2 });
  assert.equal(sp().utkastet, ulv);
  assert.equal(sp().vinner, "landsby");
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(sp().mistanker.length, 4, "the villagers' and the hunter's secret guesses");
  for (const p of r.tlf.slice(1)) likt(a, p);
  likt(a, r.sen(4));
  assert.match(a.def.skjermer.slutt.vis(a.S), /Landsbyen vinner/);
});

test("Varulven: «Klassisk» – a player who leaves is out (its role shown), a hunter who leaves does not shoot, the last wolf leaving gives the village the win", () => {
  const r = medSkjerm(rom("varulven", 7, { modus: "klassisk", ulver: 2, synsk: false, lege: false, jeger: true, fredelig: true }));
  const [a] = r.tlf;
  const sp = () => a.S.spill;
  const alle = [0, 1, 2, 3, 4, 5, 6];
  const ulver = alle.filter((i) => sp().roller[i] === "varulv");
  const jeger = sp().roller.indexOf("jeger");
  const folk = alle.filter((i) => sp().roller[i] === "landsby");
  assert.equal(ulver.length, 2);
  alle.forEach((i) => r.trekk(i, { klar: 1 }));
  // Night 1 is peaceful: everyone picks, nobody is taken. One villager leaves before picking.
  for (const i of alle.filter((x) => x !== folk[0])) r.trekk(i, { valg: sp().roller[i] === "varulv" ? jeger : ulver[0] === i ? jeger : i === jeger ? folk[1] : jeger, n: 1 });
  assert.equal(sp().fase, "natt");
  r.borte(folk[0]);
  assert.equal(sp().fase, "dag", "nobody waits for the one who left");
  assert.equal(sp().morgen.offer, null);
  assert.ok(sp().morgen.fredelig);
  assert.ok(!sp().levende[folk[0]]);
  assert.equal(sp().hendelser.at(-2).type, "borte");
  assert.match(a.def.skjermer.slutt.vis(Object.assign({}, a.S, { spill: Object.assign({}, sp(), { ferdig: true }) })), /Forlot spillet/);
  // The leader: nobody out yet, so the match's first seat (0), past those who left.
  const leder = a.def.nett.tur(a.S) ?? (folk[0] === 0 ? 1 : 0);
  r.trekk(leder, { stem: 1 });
  // The hunter is voted out, and leaves before shooting: no shot, the game goes on.
  const levende = () => alle.filter((i) => sp().levende[i]);
  for (const i of levende()) r.trekk(i, { mot: i === jeger ? ulver[0] : jeger, d: 1 });
  assert.equal(sp().utkastet, jeger);
  assert.equal(a.def.nett.tur(a.S), jeger, "the hunter aims");
  r.borte(jeger);
  assert.equal(sp().jeger, null);
  assert.ok(!sp().hendelser.some((h) => h.type === "jeger"));
  assert.ok(!a.def.nett.ferdig(a.S));
  // Both wolves leave: the village wins.
  r.borte(ulver[0]);
  assert.ok(!a.def.nett.ferdig(a.S));
  r.borte(ulver[1]);
  assert.ok(a.def.nett.ferdig(a.S), "fewer than four, or no wolves: over");
  for (const p of r.tlf) if (!sp().ute.includes(p.meg)) likt(a, p);
  // Wolves as many as the rest after a player leaves: the wolves win.
  const r2 = medSkjerm(rom("varulven", 7, { modus: "klassisk", ulver: 2, synsk: false, lege: false, jeger: false }));
  const s2 = () => r2.tlf[0].S.spill;
  const folk2 = [0, 1, 2, 3, 4, 5, 6].filter((i) => s2().roller[i] !== "varulv");
  [0, 1, 2, 3, 4, 5, 6].forEach((i) => r2.trekk(i, { klar: 1 }));
  r2.borte(folk2[0]);
  r2.borte(folk2[1]);
  assert.ok(!s2().vinner);
  r2.borte(folk2[2]);
  assert.equal(s2().vinner, "ulv", "two wolves, two others: the wolves win");
});

test("Varulven: «Én natt» for six phones – the troublemaker picks two, the swaps at dawn, the vote, the points; a seat that leaves voids the round", () => {
  const r = medSkjerm(rom("varulven", 6, { modus: "en", runder: 3 }));
  const [a] = r.tlf;
  const sp = () => a.S.spill;
  const alle = [0, 1, 2, 3, 4, 5];
  assert.equal(sp().type, "en");
  assert.deepEqual(somJson(sp().roller.slice().sort()), ["brak", "bytter", "landsby", "landsby", "synsk", "varulv"]);
  const natt = () => {
    const rol = sp().roller;
    const med = alle.filter((i) => !sp().ute.includes(i));
    const ulv = rol.indexOf("varulv");
    for (const i of med) {
      const andre = med.filter((j) => j !== i);
      if (rol[i] === "brak") {
        r.trekk(i, { valg: [andre[0]], r: sp().runde }); // two names
        r.trekk(i, { valg: [andre[0], andre[0]], r: sp().runde }); // two different
        r.trekk(i, { valg: [i, andre[0]], r: sp().runde }); // not oneself
        r.trekk(i, { valg: [andre[0], andre[1]], r: sp().runde });
      } else if (rol[i] === "bytter") r.trekk(i, { valg: ulv === i ? andre[0] : ulv, r: sp().runde });
      else r.trekk(i, { valg: andre.find((j) => j !== ulv) ?? andre[0], r: sp().runde });
    }
  };
  natt();
  assert.equal(sp().fase, "dag");
  const slutt = somJson(sp().slutt);
  assert.notDeepEqual(slutt, somJson(sp().roller), "the swaps happened at dawn");
  // The swapper's swap first, then the troublemaker's.
  const forventet = sp().roller.slice();
  const bytter = sp().roller.indexOf("bytter");
  [forventet[bytter], forventet[sp().valg[bytter]]] = [forventet[sp().valg[bytter]], forventet[bytter]];
  const [y, z] = sp().valg[sp().roller.indexOf("brak")];
  [forventet[y], forventet[z]] = [forventet[z], forventet[y]];
  assert.deepEqual(slutt, somJson(forventet));
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(1, { stem: 1 }); // not the leader of round 1
  r.trekk(0, { stem: 1 });
  assert.equal(sp().fase, "stemme");
  // Everyone votes for whoever ended the night as a wolf (that one for someone else): the village wins.
  const ulv = slutt.indexOf("varulv");
  for (const i of alle) r.trekk(i, { mot: i === ulv ? (ulv + 1) % 6 : ulv, d: 1 });
  assert.equal(sp().fase, "avsloring");
  assert.deepEqual(somJson(sp().pekt), [ulv]);
  assert.equal(sp().logg[0].v, "landsby");
  assert.deepEqual(somJson(sp().poeng), alle.map((i) => (slutt[i] === "varulv" ? 0 : 1)));
  // Round 2 (the next seat leads): votes spread – nobody gets two – the wolves win.
  r.trekk(0, { runde: 2 }); // not the leader
  r.trekk(1, { runde: 2 });
  assert.equal(sp().runde, 2);
  natt();
  r.trekk(1, { stem: 2 });
  for (const i of alle) r.trekk(i, { mot: (i + 1) % 6, d: 2 });
  assert.deepEqual(somJson(sp().pekt), []);
  assert.equal(sp().logg[1].v, "ulv");
  // Round 3: a seat leaves at night – the round does not count; fewer than four end the match.
  r.trekk(2, { runde: 3 });
  const poeng = somJson(sp().poeng);
  r.trekk(0, { valg: 1, r: 3 });
  r.borte(5);
  assert.equal(sp().fase, "tom");
  assert.equal(sp().borte, 5);
  assert.deepEqual(somJson(sp().poeng), poeng);
  assert.ok(a.def.nett.ferdig(a.S), "the last round did not count: the match is over");
  assert.equal(sp().spilt, 2);
  for (const p of r.tlf.slice(1, 5)) likt(a, p);
  likt(a, r.sen(3));
  assert.match(a.def.skjermer.slutt.vis(a.S), /poengliste/);
  // The way of playing follows the number of seats.
  assert.equal(rom("varulven", 4, { modus: "klassisk" }).tlf[0].S.spill.type, "en", "fewer than six: «Én natt»");
  assert.equal(rom("varulven", 11, { modus: "en" }).tlf[0].S.spill.type, "klassisk", "more than ten: «Klassisk»");
  const fri = rom("varulven", 4, { modus: "en", runder: 0 });
  const f = () => fri.tlf[0].S.spill;
  fri.borte(3);
  assert.ok(f().ferdig, "three left: over");
});

// ---------- Dommeren ----------

// One round on the net: everyone still in but the judge lays a card (the first in hand), the judge
// crowns option `v`, and the next judge starts the next round (unless the match is won).
function domRunde(r, v = 0) {
  const sp = () => r.tlf[0].S.spill;
  const d = sp().dommer;
  for (let i = 0; i < sp().antall; i++) if (i !== d && !sp().ute.includes(i)) r.trekk(i, { legg: sp().hender[i][0] });
  assert.equal(sp().fase, "dom");
  r.trekk(d, { kar: v % sp().valg.length });
  assert.equal(sp().fase, "resultat");
  if (!r.tlf[0].def.nett.ferdig(r.tlf[0].S)) r.trekk(r.tlf[0].def.nett.tur(r.tlf[0].S), { neste: sp().runde });
}

test("Dommeren: a match to 3 for four phones – everyone lays at once, the options come shuffled without names, illegal moves ignored", () => {
  const r = rom("dommeren", 4, { pakker: ["familie"], maal: 3 });
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().nett, true);
  assert.equal(sp().fase, "velg", "on the net the round starts with everyone choosing");
  assert.equal(sp().dommer, 0, "match 1: the host judges first");
  assert.equal(sp().maal, 3);
  assert.ok(sp().hender.every((h) => h.length === 5));
  likt(a, b);
  // Each phone's turn while everyone chooses is its own (the judge waits for the first one missing).
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(c.def.nett.tur(c.S), 2);
  assert.equal(a.def.nett.tur(a.S), 1);
  // The judge swaps the question before anyone has laid; not after, and nobody else can.
  const q = sp().sporsmal;
  r.trekk(1, { bytt: 1 });
  assert.equal(sp().sporsmal, q, "only the judge swaps the card");
  r.trekk(0, { bytt: 1 });
  assert.notEqual(sp().sporsmal, q);
  // Illegal cards: the judge's, one not in the hand, a card from another hand, twice.
  r.trekk(0, { legg: sp().hender[0][0] });
  r.trekk(1, { legg: 99999 });
  r.trekk(1, { legg: sp().hender[2][0] });
  r.trekk(1, { legg: "1" });
  assert.deepEqual(somJson(sp().lagt), [-1, -1, -1, -1]);
  const kort1 = sp().hender[1][2];
  r.trekk(1, { legg: kort1 });
  assert.equal(sp().lagt[1], kort1);
  assert.equal(sp().hender[1].length, 4);
  r.trekk(1, { legg: sp().hender[1][0] }); // a second card: ignored
  assert.equal(sp().hender[1].length, 4);
  const q2 = sp().sporsmal;
  r.trekk(0, { bytt: 1 }); // a card is laid: no more swapping
  assert.equal(sp().sporsmal, q2);
  // Taking it back while the others choose, and laying another.
  r.trekk(1, { angre: 1 });
  assert.equal(sp().lagt[1], -1);
  assert.equal(sp().hender[1].length, 5);
  r.trekk(1, { legg: sp().hender[1][0] });
  r.trekk(2, { legg: sp().hender[2][0] });
  assert.equal(sp().fase, "velg");
  r.trekk(0, { kar: 0 }); // not yet
  assert.equal(sp().fase, "velg");
  r.trekk(3, { legg: sp().hender[3][0] });
  assert.equal(sp().fase, "dom", "all have laid: the judge's turn");
  assert.deepEqual(somJson([...sp().valg].sort()), [1, 2, 3]);
  r.trekk(2, { angre: 1 }); // too late
  r.trekk(1, { kar: 0 }); // not the judge
  r.trekk(0, { kar: 3 }); // no such option
  assert.equal(sp().fase, "dom");
  const vinner = sp().valg[1];
  r.trekk(0, { kar: 1 });
  assert.equal(sp().vinner, vinner);
  assert.equal(sp().poeng[vinner], 1);
  // The next judge starts the next round, nobody else.
  assert.equal(a.def.nett.tur(a.S), 1);
  r.trekk(2, { neste: 1 });
  r.trekk(1, { neste: 2 });
  assert.equal(sp().fase, "resultat");
  r.trekk(1, { neste: 1 });
  assert.equal(sp().fase, "velg");
  assert.equal(sp().dommer, 1);
  assert.ok(sp().hender.every((h) => h.length === 5), "hands are filled up");
  likt(a, b);
  likt(a, d);
  for (let n = 0; n < 40 && !a.def.nett.ferdig(a.S); n++) domRunde(r, n);
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.equal(Math.max(...sp().poeng), 3);
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  const for_ = JSON.stringify(sp());
  r.trekk(sp().dommer, { neste: sp().runde }); // after the end: ignored
  assert.equal(JSON.stringify(sp()), for_);
  likt(a, c);
  likt(a, r.sen(2));
  // Match 2: another seed deals other cards, and the next seat judges first.
  const r2 = rom("dommeren", 4, { pakker: ["familie"], maal: 3 }, 20261116, 2);
  assert.equal(r2.tlf[0].S.spill.dommer, 1);
  assert.notDeepEqual(somJson(r2.tlf[0].S.spill.hender), somJson(rom("dommeren", 4, { pakker: ["familie"], maal: 3 }).tlf[0].S.spill.hender));
});

test("Dommeren: seats that leave – a player is not waited for, a judge's round starts again, too few ends it", () => {
  const r = rom("dommeren", 6, { pakker: ["familie"], maal: 5 });
  const [a, , , , , f] = r.tlf;
  const sp = () => a.S.spill;
  r.trekk(1, { legg: sp().hender[1][0] });
  r.trekk(2, { legg: sp().hender[2][0] });
  r.trekk(3, { legg: sp().hender[3][0] });
  r.trekk(5, { legg: sp().hender[5][0] });
  // Seat 4 leaves while the others wait for it: the judge gets the four cards at once.
  r.borte(4);
  assert.deepEqual(somJson(sp().ute), [4]);
  assert.deepEqual(somJson(sp().hender[4]), [], "its hand goes to the discards");
  assert.equal(sp().fase, "dom");
  assert.equal(sp().valg.length, 4);
  r.trekk(4, { legg: 0 }); // the seat that left can't play
  // Seat 2 leaves while the judge chooses: its card goes from the options.
  r.borte(2);
  assert.equal(sp().valg.length, 3);
  assert.ok(!sp().valg.includes(2));
  r.trekk(0, { kar: 0 });
  const vant = sp().vinner;
  assert.ok([1, 3, 5].includes(vant));
  r.trekk(1, { neste: 1 });
  assert.equal(sp().dommer, 1);
  assert.ok(sp().hender[2].length === 0 && sp().hender[4].length === 0, "no cards for those who left");
  // The judge leaves while the others choose: the round starts again with the next one.
  r.trekk(0, { legg: sp().hender[0][0] });
  const q = sp().sporsmal;
  r.borte(1);
  assert.equal(sp().dommer, 3, "the next judge still in");
  assert.equal(sp().fase, "velg");
  assert.notEqual(sp().sporsmal, q, "a new card");
  assert.deepEqual(somJson(sp().lagt), [-1, -1, -1, -1, -1, -1], "the cards laid went back");
  assert.equal(sp().hender[0].length, 5);
  assert.equal(a.def.nett.tur(a.S), 0);
  likt(a, f);
  likt(a, r.sen(3));
  // Two left (0 and 5): too few for Dommeren (the room ends it too).
  r.borte(3);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
});

// ---------- Detektiven ----------

test("Detektiven: «20 spørsmål» for three phones – the keeper's phone counts, a double tap counts once, points as on one phone", () => {
  const r = rom("detektiven", 3, { modus: "spm", kategorier: ["dyr", "mat"], nivaa: 2, antallH: 3, hint: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const runde = () => sp().runde;
  assert.equal(sp().nett, true);
  assert.equal(sp().totalt, 3);
  assert.equal(sp().k, 0, "match 1: the host keeps the first secret");
  assert.equal(a.def.nett.skjerm(a.S), "hemmelig", "the keeper's phone has the card");
  assert.equal(b.def.nett.skjerm(b.S), "gi", "the others wait");
  assert.equal(b.def.nett.tur(b.S), 0);
  likt(a, b);
  // Another secret before the questioning starts: the keeper only, and once per secret.
  const h = runde().h;
  r.trekk(1, { ny: h });
  assert.equal(runde().h, h);
  r.trekk(0, { ny: h });
  const h2 = runde().h;
  assert.notEqual(h2, h);
  r.trekk(0, { ny: h }); // (a second tap for the old secret)
  assert.equal(runde().h, h2);
  r.trekk(0, { svar: "j", nr: 0 }); // not started
  assert.equal(runde().spm, 0);
  r.trekk(2, { start: h2 });
  assert.equal(runde().startet, false, "only the keeper starts");
  r.trekk(0, { start: h2 });
  assert.equal(runde().startet, true);
  assert.equal(a.def.nett.skjerm(a.S), "avhor");
  assert.equal(c.def.nett.skjerm(c.S), "avhor");
  r.trekk(0, { ny: h2 }); // started: no new secret
  assert.equal(runde().h, h2);
  // Counting: the keeper only; the question's number must fit; two taps for the same question count once.
  r.trekk(1, { svar: "j", nr: 0 });
  r.trekk(0, { svar: "q", nr: 0 });
  r.trekk(0, { svar: "j", nr: 3 });
  assert.equal(runde().spm, 0);
  r.trekk(0, { svar: "j", nr: 0 });
  r.trekk(0, { svar: "n", nr: 0 });
  assert.deepEqual(somJson(runde().svar), ["j"]);
  r.trekk(0, { angre: 0 }); // the number must fit
  r.trekk(0, { angre: 1 });
  assert.equal(runde().spm, 0);
  for (let n = 0; n < 9; n++) r.trekk(0, { svar: ["j", "n", "k", "x"][n % 4], nr: n });
  r.trekk(2, { hint: 0 }); // too early (9 questions)
  assert.equal(runde().hint, 0);
  r.trekk(0, { svar: "n", nr: 9 });
  r.trekk(2, { hint: 0 }); // anyone may show it once it is due
  r.trekk(1, { hint: 0 }); // (a second tap)
  assert.equal(runde().hint, 1);
  // Who guessed it: a detective still in – not the keeper.
  r.trekk(0, { gjettet: 0 });
  r.trekk(0, { gjettet: 7 });
  r.trekk(1, { gjettet: 1 }); // not the keeper's phone
  assert.ok(runde());
  r.trekk(0, { gjettet: 2 });
  assert.equal(runde(), null);
  assert.deepEqual(somJson(sp().poeng), [0, 0, 2], "11 questions with the guess: 2 to the one who guessed, nothing to the keeper");
  assert.equal(sp().k, 1, "the next secret goes to the next seat");
  assert.equal(a.def.nett.skjerm(a.S), "avsloring");
  assert.equal(a.def.nett.tur(a.S), 1);
  r.trekk(0, { neste: 1 });
  r.trekk(1, { neste: 0 });
  assert.equal(runde(), null);
  r.trekk(1, { neste: 1 });
  assert.ok(runde() && !runde().startet);
  assert.equal(b.def.nett.skjerm(b.S), "hemmelig");
  assert.equal(a.def.nett.skjerm(a.S), "gi");
  // Secret 2: all 20 used, nobody found it – 3 to the keeper.
  r.trekk(1, { start: runde().h });
  r.trekk(1, { ingen: 1 }); // not before 20
  for (let n = 0; n < 21; n++) r.trekk(1, { svar: "n", nr: n });
  assert.equal(runde().spm, 20);
  r.trekk(1, { ingen: 1 });
  assert.deepEqual(somJson(sp().poeng), [0, 3, 2]);
  // Secret 3: a quick solve gives the other detective 1, then the match is over.
  r.trekk(2, { neste: 2 });
  r.trekk(2, { start: runde().h });
  for (let n = 0; n < 4; n++) r.trekk(2, { svar: "j", nr: n });
  r.trekk(2, { gjettet: 0 });
  assert.deepEqual(somJson(sp().poeng), [2, 4, 2]);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "slutt", "a finished match, replayed: the result");
  r.trekk(0, { neste: 3 });
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(1));
  // Match 2: the next seat keeps the first secret; another seed, other secrets.
  const r2 = rom("detektiven", 3, { modus: "spm", kategorier: ["dyr", "mat"], nivaa: 2, antallH: 3, hint: true }, 20261116, 2);
  assert.equal(r2.tlf[0].S.spill.k, 1);
  assert.notDeepEqual(somJson(r2.tlf[0].S.spill.rekke.slice(0, 5)), somJson(sp().rekke.slice(0, 5)));
});

test("Detektiven: «Hvem er jeg?» – every phone but the guesser's has the card and counts; «Alle mot hemmeligheten» has no points", () => {
  const r = rom("detektiven", 3, { modus: "jeg", antallH: 2 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const runde = () => sp().runde;
  assert.equal(sp().k, 0);
  assert.equal(a.def.nett.skjerm(a.S), "gi", "the guesser does not see the card");
  assert.equal(b.def.nett.skjerm(b.S), "hemmelig");
  assert.equal(c.def.nett.skjerm(c.S), "hemmelig");
  r.trekk(0, { start: runde().h }); // the guesser can't start
  assert.equal(runde().startet, false);
  r.trekk(2, { start: runde().h });
  r.trekk(1, { start: runde().h }); // (both did: once)
  assert.equal(runde().startet, true);
  // Two phones answer the same question at once: it counts once.
  r.trekk(1, { svar: "j", nr: 0 });
  r.trekk(2, { svar: "n", nr: 0 });
  r.trekk(0, { svar: "j", nr: 1 }); // not the guesser
  assert.deepEqual(somJson(runde().svar), ["j"]);
  r.trekk(2, { svar: "k", nr: 1 });
  r.trekk(1, { gjettet: 1 }); // in «Hvem er jeg?» only the guesser can have guessed it
  r.trekk(1, { gjettet: 0 });
  assert.deepEqual(somJson(sp().poeng), [3, 0, 0], "solved on 3 questions: 3 points");
  assert.equal(sp().k, 1);
  r.trekk(1, { neste: 1 });
  assert.equal(b.def.nett.skjerm(b.S), "gi");
  assert.equal(a.def.nett.skjerm(a.S), "hemmelig");
  r.trekk(0, { start: runde().h });
  r.trekk(2, { opp: 1 });
  assert.ok(a.def.nett.ferdig(a.S));
  assert.deepEqual(somJson(sp().poeng), [3, 0, 0]);
  likt(a, c);
  likt(a, r.sen(2));

  const s = rom("detektiven", 2, { modus: "sammen", antallH: 1 });
  const sp2 = () => s.tlf[0].S.spill;
  s.trekk(0, { start: sp2().runde.h });
  s.trekk(0, { gjettet: 1 }); // the group guesses: −1
  assert.ok(sp2().runde);
  s.trekk(0, { gjettet: -1 });
  assert.ok(s.tlf[0].def.nett.ferdig(s.tlf[0].S));
  assert.deepEqual(somJson(sp2().poeng), [0, 0]);
  assert.equal(sp2().logg[0].lost, true);
});

test("Detektiven: a seat that leaves – a keeper's secret goes away uncounted and the next seat gets a new one; it is not ranked", () => {
  const r = rom("detektiven", 4, { modus: "spm", antallH: 4 });
  const [a, , , d] = r.tlf;
  const sp = () => a.S.spill;
  const runde = () => sp().runde;
  r.trekk(0, { start: runde().h });
  r.trekk(0, { svar: "j", nr: 0 });
  const h = runde().h;
  // The keeper leaves in the middle of the questions.
  r.borte(0);
  assert.deepEqual(somJson(sp().ute), [0]);
  assert.equal(sp().k, 1);
  assert.ok(runde() && runde().h !== h && runde().spm === 0 && !runde().startet, "a new secret for the next seat");
  assert.equal(sp().logg.length, 0, "the secret that went away does not count");
  r.trekk(0, { start: runde().h }); // the seat that left can't play
  assert.equal(runde().startet, false);
  r.trekk(1, { start: runde().h });
  for (let n = 0; n < 3; n++) r.trekk(1, { svar: "n", nr: n });
  r.trekk(1, { gjettet: 0 }); // the seat that left can't have guessed it
  assert.ok(runde());
  r.trekk(1, { gjettet: 2 });
  assert.deepEqual(somJson(sp().poeng), [0, 0, 2, 1], "the other detective still in gets the point for a quick solve");
  assert.equal(sp().k, 2);
  // The next keeper leaves before starting: the one after takes it.
  r.borte(2);
  assert.equal(sp().k, 3);
  assert.equal(a.def.nett.tur(a.S), 3);
  r.trekk(3, { neste: 1 });
  r.trekk(3, { start: runde().h });
  r.trekk(3, { opp: 1 });
  r.trekk(1, { neste: 2 });
  r.trekk(1, { start: runde().h });
  r.trekk(1, { gjettet: 3 });
  assert.equal(sp().logg.length, 3);
  likt(a, d);
  likt(a, r.sen(1));
  // One left: over.
  r.borte(3);
  assert.ok(a.def.nett.ferdig(a.S));
});

// ---------- Tankeleseren ----------

test("Tankeleseren: «Sammen» for three phones – the giver's target, every guesser's needle, the middle of them scores", () => {
  const r = rom("tankeleseren", 3, { modus: "sammen", pakker: ["mat", "folk"] });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().nett, true);
  assert.equal(sp().modus, "sammen");
  assert.equal(sp().runder, 8);
  assert.equal(sp().giver, 0, "match 1: the host gives the first hint");
  assert.equal(sp().fase, "gi");
  assert.ok(["mat", "folk"].includes(a.window.RUSJ_DATA.spektrum.pakker.find((p) => p.par.some(([v, h]) => v === sp().par[0] && h === sp().par[1])).id));
  assert.equal(a.def.nett.skjerm(a.S), "hint", "the giver's phone has the target");
  assert.equal(b.def.nett.skjerm(b.S), "gi", "the others wait");
  assert.equal(c.def.nett.tur(c.S), 0);
  likt(a, b);
  // The other card: the giver only, before it is ready.
  const kort = sp().kort;
  const mal = sp().mal;
  r.trekk(1, { bytt: 1 });
  assert.equal(sp().kort, kort);
  r.trekk(0, { bytt: 1 });
  assert.notEqual(sp().kort, kort);
  assert.equal(sp().mal, mal, "the target stays where it is");
  r.trekk(1, { las: 50 }); // not ready yet
  r.trekk(1, { klar: 1 }); // not the giver
  assert.equal(sp().fase, "gi");
  r.trekk(0, { klar: 1, hint: "  Bade\u0000vann ‮" + "x".repeat(80) });
  assert.equal(sp().fase, "gjett");
  assert.ok(sp().hint.startsWith("Bade vann") && [...sp().hint].length <= 40, sp().hint);
  assert.equal(b.def.nett.skjerm(b.S), "skive");
  assert.equal(a.def.nett.skjerm(a.S), "hint", "the giver waits with the target");
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(c.def.nett.tur(c.S), 2);
  r.trekk(0, { las: 40 }); // the giver has no needle
  r.trekk(1, { las: 140 });
  r.trekk(1, { las: "50" });
  assert.deepEqual(somJson(sp().laste), {});
  r.trekk(1, { las: sp().mal - 4 });
  r.trekk(1, { las: 0 }); // once
  assert.equal(sp().fase, "gjett");
  r.trekk(2, { las: sp().mal + 4 });
  assert.equal(sp().fase, "fasit");
  assert.equal(sp().viser, Math.round(((sp().mal - 4 + sp().mal + 4) / 2) * 10) / 10);
  assert.equal(sp().logg[0].poeng, 4, "the middle of the two needles is a bullseye");
  assert.equal(sp().logg[0].naler.length, 2);
  // The next giver starts the next round.
  assert.equal(a.def.nett.tur(a.S), 1);
  r.trekk(2, { neste: 1 });
  r.trekk(1, { neste: 2 });
  assert.equal(sp().fase, "fasit");
  r.trekk(1, { neste: 1 });
  assert.equal(sp().runde, 2);
  assert.equal(sp().giver, 1);
  assert.equal(sp().fase, "gi");
  likt(a, c);
  // The rest of the eight rounds: one needle bang on, one far off.
  for (let n = 0; n < 40 && !a.def.nett.ferdig(a.S); n++) {
    const g = sp().giver;
    r.trekk(g, { klar: 1, hint: "" });
    const [x, y] = [0, 1, 2].filter((i) => i !== g);
    r.trekk(x, { las: sp().mal });
    r.trekk(y, { las: n % 2 ? sp().mal : Math.min(100, sp().mal + 20) });
    if (!a.def.nett.ferdig(a.S)) r.trekk(a.def.nett.tur(a.S), { neste: sp().runde });
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.equal(sp().logg.length, 8);
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "slutt", "a finished match, replayed: the result");
  likt(a, b);
  likt(a, r.sen(2), (x) => [x.logg, x.runde, x.giver]);
  // Match 2: the next seat gives the first hint, other targets.
  const r2 = rom("tankeleseren", 3, { modus: "sammen" }, 20261116, 2);
  assert.equal(r2.tlf[0].S.spill.giver, 1);
  assert.notEqual(r2.tlf[0].S.spill.mal, rom("tankeleseren", 3, { modus: "sammen" }).tlf[0].S.spill.mal);
});

test("Tankeleseren: «Lag mot lag» for four phones – the team on turn locks its needles, the other team bets; under four it is «Sammen»", () => {
  assert.equal(rom("tankeleseren", 3, { modus: "lag" }).tlf[0].S.spill.modus, "sammen");
  const r = rom("tankeleseren", 4, { modus: "lag", pakker: ["hverdag"] });
  const [a, b, , d] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "lag");
  assert.deepEqual(somJson(sp().lag), [0, 1, 0, 1]);
  assert.equal(sp().tur, 0);
  assert.equal(sp().giver, 0);
  r.trekk(0, { klar: 1, hint: "Suppe" });
  r.trekk(1, { las: 50 }); // the other team doesn't drag
  assert.deepEqual(somJson(sp().laste), {});
  r.trekk(2, { las: sp().mal + 10 });
  assert.equal(sp().fase, "motlag");
  assert.equal(b.def.nett.tur(b.S), 1, "the other team bets");
  r.trekk(2, { tipp: "v" }); // not the betting team
  assert.equal(sp().fase, "motlag");
  r.trekk(3, { tipp: "v" });
  r.trekk(1, { tipp: "h" }); // (too late: the first one counts)
  assert.equal(sp().fase, "fasit");
  assert.equal(sp().logg[0].tipp, "v");
  assert.equal(sp().logg[0].tippRiktig, true, "the target is left of the needle");
  assert.equal(sp().logg[0].poeng, 2, "ten off: 2 points");
  // Blå's turn: its first member gives the hint.
  assert.equal(a.def.nett.tur(a.S), 1);
  r.trekk(1, { neste: 1 });
  assert.equal(sp().tur, 1);
  assert.equal(sp().giver, 1);
  likt(a, d);
  for (let n = 0; n < 80 && !a.def.nett.ferdig(a.S); n++) {
    const g = sp().giver;
    r.trekk(g, { klar: 1 });
    for (const i of [0, 1, 2, 3]) if (i !== g && sp().lag[i] === sp().tur) r.trekk(i, { las: n % 3 ? sp().mal : Math.max(0, sp().mal - 9) });
    const m = [0, 1, 2, 3].find((i) => sp().lag[i] !== sp().tur);
    r.trekk(m, { tipp: n % 2 ? "-" : "h" });
    if (!a.def.nett.ferdig(a.S)) r.trekk(a.def.nett.tur(a.S), { neste: sp().runde });
  }
  assert.ok(a.def.nett.ferdig(a.S), "no team reached 10");
  assert.ok(sp().vinner === 0 || sp().vinner === 1);
  likt(a, b);
  likt(a, r.sen(3), (x) => [x.logg, x.runde, x.tur, x.vinner]);
});

test("Tankeleseren: seats that leave – a giver before it is ready hands the round on, a needle nobody waits for, a team too small ends it", () => {
  const r = rom("tankeleseren", 4, { modus: "sammen" });
  const [a, , , d] = r.tlf;
  const sp = () => a.S.spill;
  const mal = sp().mal;
  r.borte(0);
  assert.equal(sp().giver, 1, "the next seat gives the hint");
  assert.equal(sp().fase, "gi");
  assert.equal(sp().runde, 1);
  assert.notEqual(sp().mal, mal, "a new target");
  r.trekk(0, { klar: 1 });
  assert.equal(sp().fase, "gi");
  r.trekk(1, { klar: 1 });
  r.trekk(2, { las: sp().mal });
  // The last one still dragging leaves: the round is revealed with the needles there are.
  r.borte(3);
  assert.equal(sp().fase, "fasit");
  assert.equal(sp().logg[0].poeng, 4);
  assert.equal(a.def.nett.tur(a.S), 2);
  likt(a, d, (x) => [x.logg, x.fase, x.giver, x.ute]);
  likt(a, r.sen(1), (x) => [x.logg, x.fase, x.giver, x.ute]);

  // «Lag mot lag» with five: Rosa 0, 2, 4 and Blå 1, 3. Blå loses one: too few to go on.
  const l = rom("tankeleseren", 5, { modus: "lag" });
  const lp = () => l.tlf[0].S.spill;
  l.trekk(0, { klar: 1 });
  l.borte(4);
  assert.ok(!l.tlf[0].def.nett.ferdig(l.tlf[0].S), "Rosa still has two");
  l.trekk(2, { las: lp().mal });
  assert.equal(lp().fase, "motlag");
  l.borte(3);
  assert.ok(l.tlf[0].def.nett.ferdig(l.tlf[0].S), "Blå has one left: the match is over");
  assert.equal(l.tlf[0].def.nett.skjerm(l.tlf[0].S), "slutt");
});

// ---------- Kodeknekkeren ----------

// The first card of a type that is still face down (from the key every phone has).
const kkKort = (sp, type) => sp.nokkel.findIndex((t, i) => t === type && !sp.vist.includes(i));
// A guesser of the team on turn (not its code master, still in).
const kkGjetter = (sp) => Array.from({ length: sp.antall }, (_, i) => i).find((i) => !sp.ute.includes(i) && !sp.mester.includes(i) && (sp.modus === "sammen" || sp.lag[sp.tur].includes(i)));

test("Kodeknekkeren: «Lag mot lag» for four phones – the code masters have the key, a guesser of the team on turn taps; races and strangers ignored", () => {
  const r = rom("kodeknekkeren", 4, { modus: "lag", kamp: "ett", lett: false });
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().nett, true);
  assert.equal(sp().modus, "lag");
  assert.deepEqual(somJson(sp().lag), [[0, 2], [1, 3]], "the seats take turns to be Rosa and Blå");
  assert.deepEqual(somJson(sp().mester), [0, 1], "match 1: the first of each team holds the key");
  assert.equal(sp().start, 0);
  assert.equal(sp().tid, 0, "no turn timer on the net");
  assert.equal(sp().ord.length, 25);
  likt(a, d);
  assert.equal(a.def.nett.tur(a.S), 0, "Rosa's turn on Rosa's phones");
  assert.equal(c.def.nett.tur(c.S), 2);
  assert.equal(b.def.nett.tur(b.S), 0, "Blå waits for Rosa's code master");
  // The hint strip: Rosa's code master only.
  r.trekk(2, { hint: { ord: "Hav", n: 2 }, h: 0 });
  r.trekk(1, { hint: { ord: "Hav", n: 2 }, h: 0 });
  r.trekk(0, { hint: { ord: "Hav", n: 7 }, h: 0 });
  assert.equal(sp().hint, null);
  r.trekk(0, { hint: { ord: " Hav\u0000", n: 2 }, h: 0 });
  assert.deepEqual(somJson(sp().hint), { ord: "Hav", n: 2 });
  assert.equal(sp().hintlogg.length, 1);
  // Cards: not the code master, not Blå, not with an old count of steps.
  const egen = kkKort(sp(), 0);
  r.trekk(0, { kort: egen, h: 1 });
  r.trekk(3, { kort: egen, h: 1 });
  r.trekk(2, { kort: egen, h: 0 });
  r.trekk(2, { kort: 25, h: 1 });
  assert.equal(sp().vist.length, 0);
  r.trekk(2, { kort: egen, h: 1 });
  assert.deepEqual(somJson(sp().vist), [egen]);
  // Two phones tap at the same moment: the second one counted the steps before the first card.
  r.trekk(2, { kort: kkKort(sp(), 0), h: 1 });
  assert.equal(sp().vist.length, 1, "a stale tap is ignored");
  assert.equal(sp().tur, 0);
  // «Lag Rosa er ferdig»: anyone of Rosa, with the steps so far.
  r.trekk(1, { ferdig: sp().hist.length });
  r.trekk(2, { ferdig: 0 });
  assert.equal(sp().tur, 0);
  r.trekk(0, { ferdig: sp().hist.length });
  assert.equal(sp().tur, 1);
  assert.equal(sp().hint, null, "the strip is empty for the next team");
  assert.equal(b.def.nett.tur(b.S), 1);
  // Blå hits a neutral word: the turn goes back to Rosa.
  r.trekk(3, { kort: kkKort(sp(), 2), h: sp().hist.length });
  assert.equal(sp().tur, 0);
  // Rosa finds all its agents: the board is won, and with «Ett brett» the match too.
  for (let n = 0; n < 12 && !a.def.nett.ferdig(a.S); n++) r.trekk(2, { kort: kkKort(sp(), 0), h: sp().hist.length });
  assert.equal(sp().grunn, "alle");
  assert.equal(sp().vinner, 0);
  assert.deepEqual(somJson(sp().stilling), [1, 0]);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "karing", "a finished match, replayed: «Kåringen»");
  r.trekk(1, { neste: 0 });
  likt(a, b);
  likt(a, c, (x) => [x.vist, x.hist, x.stilling, x.mester, x.ferdig]);
  likt(a, r.sen(3), (x) => [x.vist, x.hist, x.stilling, x.mester, x.ferdig, x.beste]);
  // Match 2: the next ones hold the key, Blå begins, another board.
  const r2 = rom("kodeknekkeren", 4, { modus: "lag", kamp: "ett" }, 20261116, 2);
  assert.deepEqual(somJson(r2.tlf[0].S.spill.mester), [2, 3]);
  assert.equal(r2.tlf[0].S.spill.start, 1);
  assert.notDeepEqual(somJson(r2.tlf[0].S.spill.ord), somJson(sp().ord));
});

test("Kodeknekkeren: «Best av 3» – the next board from the one who leads it, the key moves on; «Fri kamp» ends on request", () => {
  const r = rom("kodeknekkeren", 5, { modus: "lag", kamp: "best3" });
  const [a, , , , e] = r.tlf;
  const sp = () => a.S.spill;
  assert.deepEqual(somJson(sp().lag), [[0, 2, 4], [1, 3]]);
  // Rosa turns the trap: Blå takes board 1.
  r.trekk(2, { kort: kkKort(sp(), 3), h: 0 });
  assert.equal(sp().grunn, "fella");
  assert.equal(sp().vinner, 1);
  assert.ok(!a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "resultat");
  // Board 2 starts with Blå, led by Blå's next code master (3); Rosa's key goes to 2.
  assert.equal(a.def.nett.tur(a.S), 3);
  r.trekk(1, { neste: 0 });
  r.trekk(3, { neste: 1 });
  r.trekk(3, { karing: 1 }); // not in «Best av 3»
  assert.equal(sp().brett, 0);
  r.trekk(3, { neste: 0 });
  assert.equal(sp().brett, 1);
  assert.equal(sp().start, 1);
  assert.deepEqual(somJson(sp().mester), [2, 3]);
  assert.deepEqual(somJson(sp().stilling), [0, 1], "the score goes with the match");
  likt(a, e, (x) => [x.brett, x.mester, x.stilling, x.ord]);
  // Blå turns the trap: 1–1, board 3 is led by Rosa's next code master (4).
  r.trekk(1, { kort: kkKort(sp(), 3), h: 0 });
  assert.deepEqual(somJson(sp().stilling), [1, 1]);
  r.trekk(4, { neste: 1 });
  assert.deepEqual(somJson(sp().mester), [4, 1]);
  r.trekk(2, { kort: kkKort(sp(), 3), h: 0 });
  assert.deepEqual(somJson(sp().stilling), [1, 2]);
  assert.ok(a.def.nett.ferdig(a.S), "first to two");

  const f = rom("kodeknekkeren", 4, { modus: "lag", kamp: "fri" });
  const fp = () => f.tlf[0].S.spill;
  f.trekk(2, { kort: kkKort(fp(), 3), h: 0 });
  assert.ok(!f.tlf[0].def.nett.ferdig(f.tlf[0].S), "«Fri kamp» goes on");
  f.trekk(0, { karing: 1 }); // not the one who leads the next board
  assert.ok(!fp().ferdig);
  f.trekk(f.tlf[0].def.nett.tur(f.tlf[0].S), { karing: 1 });
  assert.ok(fp().ferdig && f.tlf[0].def.nett.ferdig(f.tlf[0].S));
  assert.equal(f.tlf[0].def.nett.skjerm(f.tlf[0].S), "karing");
});

test("Kodeknekkeren: «Sammen mot fella» under four (also when the host chose teams) – seven hints, one code master", () => {
  const r = rom("kodeknekkeren", 3, { modus: "lag", kamp: "best3" });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "sammen");
  assert.equal(sp().kamp, "ett");
  assert.deepEqual(somJson(sp().mester), [0]);
  assert.equal(b.def.nett.tur(b.S), 1, "everyone guesses");
  r.trekk(0, { kort: kkKort(sp(), 0), h: 0 }); // the code master doesn't tap
  assert.equal(sp().vist.length, 0);
  r.trekk(1, { kort: kkKort(sp(), 0), h: 0 });
  r.trekk(2, { kort: kkKort(sp(), 2), h: 1 }); // neutral: the hint is used
  assert.equal(hintNrAv(sp()), 2);
  for (let n = 0; n < 6; n++) r.trekk(n % 2 ? 0 : 2, { ferdig: sp().hist.length });
  assert.equal(sp().grunn, "hint", "seven hints used");
  assert.ok(a.def.nett.ferdig(a.S));
  likt(a, b);
  likt(a, r.sen(2), (x) => [x.vist, x.hist, x.grunn, x.ferdig]);
});
function hintNrAv(sp) {
  return sp.hist.filter((h) => h.t !== "hint" && (h.t !== "kort" || sp.nokkel[h.i] !== 0)).length + 1;
}

test("Kodeknekkeren: a code master that leaves hands the key on; a team left with one ends the match", () => {
  const r = rom("kodeknekkeren", 5, { modus: "lag", kamp: "best3" });
  const [a, , , , e] = r.tlf;
  const sp = () => a.S.spill;
  r.trekk(2, { kort: kkKort(sp(), 0), h: 0 });
  r.borte(0);
  assert.deepEqual(somJson(sp().ute), [0]);
  assert.deepEqual(somJson(sp().mester), [2, 1], "Rosa's key goes to the next one on Rosa");
  assert.equal(sp().melding.type, "tur");
  r.trekk(2, { kort: kkKort(sp(), 0), h: sp().hist.length }); // the new code master doesn't tap
  assert.equal(sp().vist.length, 1);
  r.trekk(4, { kort: kkKort(sp(), 0), h: sp().hist.length });
  assert.equal(sp().vist.length, 2);
  r.trekk(0, { ferdig: sp().hist.length }); // the seat that left
  assert.equal(sp().tur, 0);
  likt(a, e);
  likt(a, r.sen(1), (x) => [x.vist, x.mester, x.ute, x.tur]);
  // Blå loses one: one left, too few for a team.
  r.borte(3);
  assert.ok(sp().ferdig && sp().stopp);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "karing");
  // «Sammen»: the code master leaves – the next one still in holds the key.
  const s = rom("kodeknekkeren", 3, { modus: "sammen" });
  s.borte(0);
  assert.deepEqual(somJson(s.tlf[1].S.spill.mester), [1]);
  assert.ok(!s.tlf[1].def.nett.ferdig(s.tlf[1].S));
});

// ---------- Flinkisen: every answer of the round in one move, «Stopp», marks and the majority ----------

test("Flinkisen: three phones – one move per player with all answers, the first one in is the stop, the marks and the majority, 10 / 5 / 0; illegal moves ignored", () => {
  const F = regler("flinkisen", "RusjFlinkisen");
  const r = medSkjerm(rom("flinkisen", 3, { pakke: "klassisk", runder: 3, kat: 5, ekstra: false }));
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().r.leder, 0);
  assert.deepEqual(somJson(sp().r.k), [0, 1, 2, 3, 4], "the classic pack: its first five");
  assert.equal(sp().bokstaver.length, 3);
  assert.ok(sp().bokstaver.every((x) => F.bokstaver("nb", false).includes(x)) && new Set(sp().bokstaver).size === 3);
  likt(a, b);
  const L = sp().r.b;
  // Nothing before the stop, nothing of the wrong shape.
  r.trekk(1, { lukk: 0 });
  r.trekk(1, { svar: L + "ama", r: 0 }); // not a list
  r.trekk(1, { svar: [L + "ama"], r: 1 }); // another round
  r.trekk(1, { merk: [0, 0], pa: 1, r: 0 }); // nothing to judge yet
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.stopp, -1);
  assert.equal(sp().r.fase, "skriv");
  assert.equal(a.def.nett.tur(a.S), 0);
  // B is first: that is the «Stopp». The answers are cleaned and capped when they are played.
  r.trekk(1, { svar: [L.toLowerCase() + "AMA!", "1" + SKITTEN, "", 42, L + "ost", "en sjette"], r: 0 });
  assert.equal(sp().r.stopp, 1);
  assert.deepEqual(somJson(sp().r.svar[1]), [L.toLowerCase() + "AMA!", a.R.nett.tekst("1" + SKITTEN, 30), "", "", L + "ost"]);
  assert.equal(Array.from(sp().r.svar[1][1]).length, 30);
  r.trekk(1, { svar: [L + "x", L + "x", L + "x", L + "x", L + "x"], r: 0 }); // once per round
  assert.equal(sp().r.svar[1][4], L + "ost");
  assert.equal(b.def.nett.tur(b.S), 0, "B has delivered: the first one still to");
  assert.equal(b.def.nett.skjerm(b.S), "n-skriv");
  r.trekk(1, { lukk: 0 }); // the one who said stop cannot close the round alone
  assert.equal(sp().r.fase, "skriv");
  assert.equal(sp().r.velgere, null);
  r.trekk(0, { svar: [L + "ama", L + "ima", L + "and", "", L + "ost"], r: 0 });
  // Only someone who has delivered may close the round without the rest.
  r.trekk(2, { lukk: 0 });
  assert.equal(sp().r.fase, "skriv");
  r.trekk(0, { lukk: 1 }); // the wrong round
  r.trekk(0, { lukk: 0 });
  assert.equal(sp().r.fase, "dom");
  assert.deepEqual(somJson(sp().r.velgere), [0, 1, 2], "the voters of this round's scoring");
  assert.deepEqual(somJson(sp().r.svar[2]), ["", "", "", "", ""], "C never delivered: empty answers");
  r.trekk(2, { svar: [L + "a", L + "b", L + "c", L + "d", L + "e"], r: 0 }); // too late
  assert.deepEqual(somJson(sp().r.svar[2]), ["", "", "", "", ""]);
  assert.equal(a.def.nett.skjerm(a.S), "n-dom");
  assert.equal(c.def.nett.tur(c.S), 0, "the leader moves the scoring on");
  // Marks: never one's own answer, never an answer that counts for nothing, only the category on the screen.
  r.trekk(0, { merk: [0, 0], pa: 1, r: 0 });
  r.trekk(0, { merk: [0, 2], pa: 1, r: 0 }); // C's is empty
  r.trekk(2, { merk: [1, 1], pa: 1, r: 0 }); // not this category (and the wrong letter)
  r.trekk(2, { merk: [0, 1], pa: 2, r: 0 });
  r.trekk(2, { merk: [0, 9], pa: 1, r: 0 });
  r.trekk(2, { merk: [0, 1], pa: 1, r: 1 });
  assert.deepEqual(somJson(sp().r.merk), {});
  r.trekk(2, { merk: [0, 1], pa: 1, r: 0 });
  r.trekk(2, { merk: [0, 1], pa: 1, r: 0 }); // twice counts once
  assert.deepEqual(somJson(sp().r.merk), { "0:1": [2] });
  // One of two others is no majority; two of two is. Then both take their marks back.
  r.trekk(0, { merk: [0, 1], pa: 1, r: 0 });
  assert.deepEqual(somJson(sp().r.merk), { "0:1": [0, 2] });
  r.trekk(0, { merk: [0, 1], pa: 0, r: 0 });
  r.trekk(2, { merk: [0, 1], pa: 0, r: 0 });
  assert.deepEqual(somJson(sp().r.merk), {});
  // The leader goes on, and one back.
  r.trekk(1, { neste: sp().steg });
  assert.equal(sp().r.nr, 0);
  r.trekk(0, { forrige: sp().steg }); // nothing before the first
  r.trekk(0, { neste: sp().steg });
  r.trekk(0, { neste: sp().steg - 1 }); // a double tap
  assert.equal(sp().r.nr, 1);
  r.trekk(0, { forrige: sp().steg });
  assert.equal(sp().r.nr, 0);
  for (let n = 0; n < 4; n++) r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.nr, 4);
  r.trekk(2, { merk: [4, 1], pa: 1, r: 0 }); // one mark of two: «ost» still counts
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.fase, "poeng");
  // «ama» shared 5 + 5; A alone twice; the wrong letter and the empty ones 0; «ost» shared.
  assert.deepEqual(somJson(sp().r.status), [
    ["delt", "delt", "tom"],
    ["alene", "feil", "tom"],
    ["alene", "tom", "tom"],
    ["tom", "tom", "tom"],
    ["delt", "delt", "tom"],
  ]);
  assert.deepEqual(somJson(sp().poeng), [30, 10, 0]);
  assert.deepEqual(somJson(sp().r.pluss), [30, 10, 0]);
  assert.equal(a.def.nett.skjerm(a.S), "n-poeng");
  r.trekk(1, { neste: sp().steg }); // not the leader
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().runde, 1);
  assert.equal(sp().r.leder, 1, "one seat on per round");
  assert.notEqual(sp().r.b, L);
  // Two more rounds: everyone delivers, and the round closes by itself on the last answer.
  for (let steg = 0; steg < 200 && !sp().ferdig; steg++) {
    const s = sp();
    if (s.r.fase === "skriv") {
      for (let i = 0; i < 3; i++) r.trekk(i, { svar: s.r.k.map((_, n) => `${s.r.b}${i}${n}`), r: s.runde });
      assert.equal(sp().r.fase, "dom");
      // Two of two others: C's first answer is struck.
      r.trekk(0, { merk: [0, 2], pa: 1, r: s.runde });
      r.trekk(1, { merk: [0, 2], pa: 1, r: s.runde });
    } else r.trekk(s.r.leder, { neste: s.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.deepEqual(somJson(sp().poeng), [130, 110, 80]);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(0, { neste: sp().steg }); // after the end
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
  assert.equal(rom("flinkisen", 3, {}, 20261115, 2).tlf[0].S.spill.r.leder, 1, "match 2: the next seat leads");
  const std = rom("flinkisen", 2, {}).tlf[0].S.spill;
  assert.deepEqual([std.pakke, std.runder, std.kat, std.ekstra], ["klassisk", 5, 5, false]);
  const jul = rom("flinkisen", 2, { pakke: "jul", runder: 7, kat: 6, ekstra: true }).tlf[1].S.spill;
  assert.equal(jul.r.k.length, 6);
  assert.equal(new Set(jul.r.k).size, 6);
  assert.equal(jul.bokstaver.length, 7);
  // The biggest move there is stays well under the room's 1 KB.
  const storst = { svar: Array(6).fill(a.R.nett.tekst("🍌".repeat(40), 30)), r: 6 };
  assert.ok(new TextEncoder().encode(JSON.stringify(storst)).length < 1024);
});

test("Flinkisen: a seat that leaves is never waited for, its answers and its marks no longer count, the next one leads; under two the match is over", () => {
  const r = medSkjerm(rom("flinkisen", 4, { runder: 3, kat: 5 }));
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const L = sp().r.b;
  const svar = (i, like) => sp().r.k.map((_, n) => (n === 1 && like ? L + "felles" : `${L}${i}${n}`));
  r.trekk(0, { svar: svar(0), r: 0 });
  r.trekk(1, { svar: svar(1, true), r: 0 });
  r.trekk(2, { svar: svar(2, true), r: 0 });
  assert.equal(sp().r.fase, "skriv", "D has not delivered");
  r.borte(3); // never answered: not waited for
  assert.equal(sp().r.fase, "dom");
  assert.deepEqual(somJson(sp().ute), [3]);
  r.trekk(3, { merk: [0, 0], pa: 1, r: 0 }); // gone
  r.trekk(0, { merk: [0, 3], pa: 1, r: 0 }); // a mark on a seat that left
  assert.deepEqual(somJson(sp().r.merk), {});
  // C marks A's first answer (one of two others: it stands) – and leaves: its mark is not counted.
  r.trekk(2, { merk: [0, 0], pa: 1, r: 0 });
  r.borte(2);
  assert.deepEqual(somJson(sp().ute), [3, 2]);
  // B and C shared an answer in the next category; with C gone, B is alone with it.
  for (let n = 0; n < 5; n++) r.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.fase, "poeng");
  assert.equal(sp().r.status[0][0], "alene", "the mark of the seat that left does not count");
  assert.equal(sp().r.status[1][1], "alene", "…and its answer is shared with nobody");
  assert.deepEqual(somJson(sp().r.status[0]), ["alene", "alene", "ute", "ute"]);
  assert.deepEqual(somJson(sp().poeng), [50, 50, 0, 0]);
  likt(a, b);
  likt(a, r.sen(1));
  // The last but one leaves: the match is over (the room ends it too), nobody is waited for.
  r.borte(0);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(b.def.nett.skjerm(b.S), "slutt");
  // A «Stopp» from a seat that then leaves still stands; the next seat leads; the one who has
  // delivered can close the round.
  const r2 = medSkjerm(rom("flinkisen", 3, {}));
  const s2 = () => r2.tlf[1].S.spill;
  r2.trekk(0, { svar: ["a", "b", "c", "d", "e"], r: 0 });
  r2.borte(0);
  assert.equal(s2().r.stopp, 0);
  assert.equal(s2().r.svar[0], null);
  assert.equal(s2().r.leder, 1);
  assert.equal(s2().r.fase, "skriv");
  r2.trekk(2, { lukk: 0 }); // has not delivered
  r2.trekk(1, { svar: ["", "", "", "", ""], r: 0 });
  assert.equal(s2().r.fase, "skriv");
  r2.trekk(1, { lukk: 0 });
  assert.equal(s2().r.fase, "dom");
  assert.equal(r2.tlf[2].def.nett.tur(r2.tlf[2].S), 1);
  // Two phones: the other one alone decides whether an answer counts.
  const r3 = rom("flinkisen", 2, { runder: 3 });
  const s3 = () => r3.tlf[0].S.spill;
  const M = s3().r.b;
  for (const i of [0, 1]) r3.trekk(i, { svar: s3().r.k.map((_, n) => `${M}${i}${n}`), r: 0 });
  r3.trekk(1, { merk: [0, 0], pa: 1, r: 0 });
  for (let n = 0; n < 5; n++) r3.trekk(0, { neste: s3().steg });
  assert.deepEqual(somJson(s3().poeng), [40, 50]);
});

test("Flinkisen: striking an answer never lifts one's own identical answer; the voters are fixed when the round is closed; the leader goes round among the seats still in", () => {
  // Two phones with the same answers: B strikes A's first one – B keeps 5 for its own (not 10).
  const to = rom("flinkisen", 2, { runder: 3 });
  const s2 = () => to.tlf[0].S.spill;
  const M = s2().r.b;
  for (const i of [0, 1]) to.trekk(i, { svar: s2().r.k.map((_, n) => `${M}like${n}`), r: 0 });
  assert.equal(s2().r.fase, "dom");
  to.trekk(1, { merk: [0, 0], pa: 1, r: 0 });
  for (let n = 0; n < 5; n++) to.trekk(0, { neste: s2().steg });
  assert.deepEqual(somJson(s2().r.status[0]), ["strok", "delt"]);
  assert.deepEqual(somJson(s2().poeng), [20, 25], "five shared answers: 25 – and 20 with one struck, never 30 against 20");
  likt(to.tlf[0], to.tlf[1]);

  // Five phones: two of four mark A's answer (it stands); a seat leaves – still two of FOUR.
  const fem = medSkjerm(rom("flinkisen", 5, { runder: 3 }));
  const [a, b] = fem.tlf;
  const sp = () => a.S.spill;
  const L = sp().r.b;
  for (let i = 0; i < 5; i++) fem.trekk(i, { svar: sp().r.k.map((_, n) => `${L}${i}${n}`), r: 0 });
  assert.deepEqual(somJson(sp().r.velgere), [0, 1, 2, 3, 4]);
  fem.trekk(1, { merk: [0, 0], pa: 1, r: 0 });
  fem.trekk(2, { merk: [0, 0], pa: 1, r: 0 });
  assert.equal(a.def.nett.skjerm(a.S), "n-dom");
  fem.borte(4); // not one of the two who marked
  assert.deepEqual(somJson(sp().r.velgere), [0, 1, 2, 3, 4], "the electorate does not shrink");
  // Three of four strike B's answer; one of the three leaves: two of four – it stands again.
  for (const i of [0, 2, 3]) fem.trekk(i, { merk: [0, 1], pa: 1, r: 0 });
  fem.borte(3);
  for (let n = 0; n < 5; n++) fem.trekk(0, { neste: sp().steg });
  assert.equal(sp().r.fase, "poeng");
  assert.deepEqual(somJson(sp().r.status[0]), ["alene", "alene", "alene", "ute", "ute"]);
  assert.deepEqual(somJson(sp().poeng), [50, 50, 50, 0, 0]);
  likt(a, b);
  likt(a, fem.sen(2));

  // The leader: four phones, seat 1 leaves – 0, 2, 3, 0, 2 (nobody leads twice in a row).
  const fire = rom("flinkisen", 4, { runder: 5 });
  const s4 = () => fire.tlf[0].S.spill;
  fire.borte(1);
  const ledere = [];
  for (let steg = 0; steg < 400 && !s4().ferdig; steg++) {
    const x = s4();
    if (x.r.fase === "skriv") {
      ledere.push(x.r.leder);
      for (const i of [0, 2, 3]) fire.trekk(i, { svar: x.r.k.map((_, n) => `${x.r.b}${i}${n}`), r: x.runde });
    } else fire.trekk(x.r.leder, { neste: x.steg });
  }
  assert.deepEqual(ledere, [0, 2, 3, 0, 2]);
  // A leader that leaves mid-round hands the round on; the next round goes to the one after.
  const tre = rom("flinkisen", 4, { runder: 5 });
  const s3 = () => tre.tlf[1].S.spill;
  tre.borte(0);
  assert.equal(s3().r.leder, 1);
  for (const i of [1, 2, 3]) tre.trekk(i, { svar: s3().r.k.map((_, n) => `${s3().r.b}${i}${n}`), r: 0 });
  for (let n = 0; n < 6; n++) tre.trekk(1, { neste: s3().steg });
  assert.equal(s3().runde, 1);
  assert.equal(s3().r.leder, 2);
});

test("Flinkisen: what a phone owes – the draft stays on the phone over a reload, «sendt» only when the answers are in the room's list, and they go again when the line is back or their place was taken", () => {
  const r = rom("flinkisen", 3, { runder: 3 });
  const sp = () => r.tlf[0].S.spill;
  const L = sp().r.b;
  // A phone with a line of its own: what it sends, whether something is on its way, whether it
  // is up – and the phone's own store (what R.nett.hemmelig keeps for the match).
  const medLinje = (p) => {
    const linje = { sendt: [], oppe: true, paVei: false, lager: undefined };
    p.R.nett.hemmelig = (v) => (v === undefined ? linje.lager : void (linje.lager = v === null ? undefined : somJson(v)));
    p.R.nett.tilkoblet = () => linje.oppe;
    p.R.nett.venter = () => linje.paVei;
    p.R.nett.send = (t) => {
      if (!linje.oppe || linje.paVei) return false;
      linje.sendt.push(somJson(t));
      linje.paVei = true;
      return true;
    };
    return linje;
  };
  const okt = (p) => ({ n: null, gjenspill: false, meg: p.meg, kamp: 1, fro: 20261115, oppsett: {}, antall: 3, ute: [], rng: null });
  const etter = (p) => p.def.nett.etter(p.S, okt(p));
  const skjerm = (p) => p.def.skjermer["n-skriv"].vis(p.S);
  const skriv = (p, k, tekst) => p.def.felt["n-utkast"](p.S, { value: tekst, dataset: { k: String(k) }, closest: () => null });
  // The page of seat `sete` is loaded anew (a reload): a fresh phone that replays the room's list
  // and has the same store.
  const lastPaNytt = (sete, lager) => {
    const p = r.sen(sete);
    const linje = medLinje(p);
    linje.lager = lager;
    r.tlf[sete] = p;
    return [p, linje];
  };

  // ----- The draft: on this phone only, and still there after a reload -----
  let b = r.tlf[1];
  let lb = medLinje(b);
  skriv(b, 0, `${L}ever`);
  skriv(b, 2, `${L}akeri `);
  assert.equal(lb.sendt.length, 0, "typing sends nothing");
  assert.deepEqual(somJson(lb.lager.f), [`${L}ever`, "", `${L}akeri `]);
  assert.equal(lb.lager.s, 0);
  [b, lb] = lastPaNytt(1, lb.lager);
  assert.match(skjerm(b), new RegExp(`id="fl-felt-0"[^>]* value="${L}ever"`), "the text is back in the field after a reload");
  assert.match(skjerm(b), new RegExp(`id="fl-felt-2"[^>]* value="${L}akeri "`));
  etter(b);
  assert.equal(lb.sendt.length, 0, "a draft is not owed: nothing goes by itself");

  // ----- B had pressed the button before the reload: it owes its answers -----
  lb.lager.s = 1;
  [b, lb] = lastPaNytt(1, lb.lager);
  etter(b);
  assert.deepEqual(lb.sendt, [{ svar: [`${L}ever`, "", `${L}akeri`, "", ""], r: 0 }]);
  // On its way – the line swallows it. The screen says «sender», never «sendt».
  assert.match(skjerm(b), /Sender svarene dine/);
  assert.doesNotMatch(skjerm(b), /Svarene dine er sendt/);
  etter(b);
  assert.equal(lb.sendt.length, 1, "nothing more while it is on its way");
  // The line goes (the kit: nothing is on its way any more, and it asks whose turn it is).
  lb.oppe = false;
  lb.paVei = false;
  b.def.nett.tur(b.S);
  etter(b);
  assert.equal(lb.sendt.length, 1, "no line: nothing is sent");
  assert.match(skjerm(b), /Svarene går så snart mobilen er på nett igjen/);
  assert.match(skjerm(b), new RegExp(`id="fl-felt-0"[^>]* value="${L}ever"`), "the fields are back, with the text");
  // The line is back and the room's list has nothing new (the kit calls etter): they go again.
  lb.oppe = true;
  etter(b);
  assert.equal(lb.sendt.length, 2, "the owed answers go when the line is back");
  assert.deepEqual(lb.sendt[1], lb.sendt[0]);
  assert.equal(sp().r.svar[1], null, "not in the room's list yet");
  // This time the room gets them.
  lb.paVei = false;
  r.trekk(1, lb.sendt[1]);
  etter(b);
  assert.deepEqual(somJson(sp().r.svar[1]), [`${L}ever`, "", `${L}akeri`, "", ""]);
  assert.equal(lb.sendt.length, 2);
  assert.equal(lb.lager, undefined, "in the room's list: the draft is gone from the phone");
  assert.match(skjerm(b), /Svarene dine er sendt/);
  assert.doesNotMatch(skjerm(b), /Sender svarene dine/);

  // ----- C owes its answers too, and another phone's move takes their place -----
  let [c, lc] = lastPaNytt(2, { n: `skriv:${sp().fro}:0`, f: [`${L}ris`], s: 1 });
  etter(c);
  assert.equal(lc.sendt.length, 1);
  r.trekk(0, { svar: [`${L}a`, `${L}b`, `${L}c`, `${L}d`, `${L}e`], r: 0 }); // A's answers got the place
  lc.paVei = false; // (the kit: the place is taken, ours is not on its way)
  etter(c);
  assert.equal(lc.sendt.length, 2, "sent again, once, for the move that came in between");
  // The room's «utdatert» for the first one comes late: the kit clears «on its way» – the second
  // one is still in flight, and nothing has been played since. Nothing more is sent.
  lc.paVei = false;
  etter(c);
  etter(c);
  assert.equal(lc.sendt.length, 2, "no third send: no move since, and the line was never down");
  r.trekk(2, lc.sendt[1]);
  etter(c);
  assert.equal(sp().r.fase, "dom", "everyone has delivered: the round is closed");
  assert.deepEqual(somJson(sp().r.svar[2]), [`${L}ris`, "", "", "", ""]);
  assert.equal(lc.lager, undefined);
  assert.equal(lc.sendt.length, 2);
  likt(r.tlf[0], c);
  likt(r.tlf[0], b);

  // A stale draft (another round) is not shown, not sent, and is cleared from the phone.
  r.trekk(0, { neste: sp().steg });
  let [d, ld] = lastPaNytt(1, { n: "skriv:1:9", f: ["gammelt"], s: 1 });
  etter(d);
  assert.equal(ld.sendt.length, 0);
  assert.equal(ld.lager, undefined);
});

test("Flinkisen: the party pack is behind the 18+ question – it is never chosen before the yes, on one phone or for a room this phone makes", async () => {
  const p = telefon("flinkisen", 0, { antall: 3 });
  const { R, def, S } = p;
  R.vis = () => {};
  const spurt = [];
  R.bekreft = async (tittel) => {
    spurt.push(tittel);
    return spurt.length > 1; // «Nei» the first time, «Ja» the second
  };
  const velg = (id) => def.handlinger.pakke({ dataset: { v: id } }, null, S);
  assert.ok(!R.felles.over18);
  // A setup saved with the party pack (an old save, or a phone that has not said yes) is not kept,
  // and a room made from it gets the classic pack.
  S.oppsett = { pakke: "fest" };
  def.lastet(S);
  assert.equal(S.oppsett.pakke, "klassisk");
  S.oppsett.pakke = "fest";
  assert.equal(def.nett.oppsett(S).pakke, "klassisk", "no party pack into a room before the yes");
  S.oppsett.pakke = "klassisk";
  // «Nei»: nothing changes, and nothing is remembered.
  await velg("fest");
  assert.deepEqual(spurt, ["Er du 18 år eller eldre?"]);
  assert.equal(S.oppsett.pakke, "klassisk");
  assert.ok(!R.felles.over18);
  assert.equal(def.nett.oppsett(S).pakke, "klassisk");
  // «Ja»: the pack is chosen, the answer is kept for the phone, and the room says 18+.
  await velg("fest");
  assert.equal(spurt.length, 2);
  assert.equal(S.oppsett.pakke, "fest");
  assert.equal(R.felles.over18, true);
  assert.equal(JSON.parse(p.lager.get("rusj.felles")).over18, true);
  assert.equal(def.nett.oppsett(S).pakke, "fest");
  assert.match(def.nett.oppsettTekst(def.nett.oppsett(S)), /\(18\+\)/);
  assert.doesNotMatch(def.nett.oppsettTekst({ pakke: "barn" }), /18\+/);
  // Asked once per phone.
  await velg("barn");
  await velg("fest");
  assert.equal(spurt.length, 2);
  assert.equal(S.oppsett.pakke, "fest");
  // Every other pack is chosen without a question.
  const q = telefon("flinkisen", 0, { antall: 3 });
  q.R.vis = () => {};
  q.R.bekreft = async () => assert.fail("asked about age for a pack for everyone");
  for (const id of ["barn", "jul", "klassisk"]) {
    await q.def.handlinger.pakke({ dataset: { v: id } }, null, q.S);
    assert.equal(q.S.oppsett.pakke, id);
  }
});

// ---------- Lurendreieren: hidden dice from the room's seed, bids and «Løgn!» ----------

// (The bid a phone is building on its own screen is not part of the match.)
const lurFelt = (x) => ({ ...x, valg: null });

test("Lurendreieren: a whole match for three on three phones – the same dice everywhere, each page only its own; bids and «Løgn!» are moves; out-of-turn, lower and stale moves ignored", () => {
  const L = regler("lurendreieren", "RusjLurendreieren");
  const r = medSkjerm(rom("lurendreieren", 3, { terninger: 3, joker: true }));
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().modus, "nett");
  assert.deepEqual(somJson(sp().ant), [3, 3, 3]);
  assert.equal(sp().tur, 0, "the host begins match 1");
  assert.equal(sp().runde, 1);
  assert.ok(sp().kast.every((l) => l.length === 3 && l.every((v) => v >= 1 && v <= 6)));
  likt(a, b, lurFelt);
  likt(a, c, lurFelt);
  // While the bidding goes on, a phone's page has its own dice and nobody else's.
  for (const p of r.tlf) {
    const html = p.def.skjermer.spill.vis(p.S);
    assert.deepEqual([...new Set([...html.matchAll(/data-sete="(\d+)"/g)].map((m) => Number(m[1])))], [p.meg], `seat ${p.meg}`);
  }
  const forste = somJson(sp().kast);
  r.trekk(1, { bud: [1, 2], r: 1, k: 0 }); // not your turn
  r.trekk(0, { lyv: 1, r: 1, k: 0 }); // no bid to call
  r.trekk(0, { bud: [1, 1], r: 1, k: 0 }); // ones are wild: no bid on ones
  r.trekk(0, { bud: [10, 3], r: 1, k: 0 }); // nine dice on the table
  r.trekk(0, { bud: [2, 3], r: 2, k: 0 }); // another round
  r.trekk(0, { bud: [2, 3], r: 1, k: 1 }); // a count of bids that is not this one
  r.trekk(0, { bud: [2, 3, 4], r: 1, k: 0 });
  r.trekk(0, { bud: "2,3", r: 1, k: 0 });
  assert.equal(sp().bud, null);
  r.trekk(0, { bud: [2, 3], r: 1, k: 0 });
  assert.deepEqual(somJson(sp().bud), { n: 2, x: 3, av: 0 });
  assert.equal(sp().tur, 1);
  assert.equal(b.def.nett.tur(b.S), 1);
  r.trekk(0, { bud: [3, 3], r: 1, k: 1 }); // not A's turn any more
  r.trekk(1, { bud: [2, 3], r: 1, k: 1 }); // the same bid
  r.trekk(1, { bud: [2, 2], r: 1, k: 1 }); // as many of a lower face
  r.trekk(1, { bud: [3, 2], r: 1, k: 0 }); // a tap from before A's bid
  assert.equal(sp().kjede.length, 1);
  r.trekk(1, { bud: [2, 4], r: 1, k: 1 }); // as many of a higher face
  assert.deepEqual(somJson(sp().bud), { n: 2, x: 4, av: 1 });
  r.trekk(1, { lyv: 1, r: 1, k: 2 }); // B cannot call its own bid
  r.trekk(2, { neste: 1 }); // nothing is revealed yet
  r.trekk(2, { lyv: 1, r: 1, k: 1 }); // a call on the bid before
  assert.equal(sp().fase, "bud");
  r.trekk(2, { lyv: 1, r: 1, k: 2 });
  assert.equal(sp().fase, "avslort");
  assert.equal(sp().utfall.antall, L.tell(sp().kast, 4, true));
  assert.equal(sp().utfall.holdt, sp().utfall.antall >= 2);
  assert.equal(sp().utfall.taper, sp().utfall.holdt ? 2 : 1);
  assert.equal(sp().ant.reduce((x, y) => x + y, 0), 8);
  // At the reveal every die is on every page.
  for (const p of r.tlf) assert.equal(new Set([...p.def.skjermer.spill.vis(p.S).matchAll(/data-sete="(\d+)"/g)].map((m) => m[1])).size, 3, `the reveal on seat ${p.meg}`);
  r.trekk(2, { lyv: 1, r: 1, k: 2 }); // twice
  const taper = sp().utfall.taper;
  assert.equal(sp().starter, taper);
  assert.equal(a.def.nett.tur(a.S), taper, "the loser begins the next round");
  r.trekk((taper + 1) % 3, { neste: 1 }); // only the one who begins
  r.trekk(taper, { neste: 2 }); // not this round
  assert.equal(sp().runde, 1);
  r.trekk(taper, { neste: 1 });
  assert.equal(sp().runde, 2);
  assert.equal(sp().tur, taper);
  assert.equal(sp().kast[taper].length, 2, "one die less for the loser");
  assert.notDeepEqual(somJson(sp().kast), forste, "new dice every round");
  r.trekk(taper, { neste: 1 }); // a double tap: the round is on
  assert.equal(sp().runde, 2);
  // To the end: the lowest bid, and a call every third move.
  for (let steg = 0; steg < 500 && sp().vinner == null; steg++) {
    const s = sp();
    if (s.fase === "avslort") {
      r.trekk(s.starter, { neste: s.runde });
      continue;
    }
    const lav = L.lavesteBud(s);
    if (s.bud && (steg % 3 === 0 || !lav)) r.trekk(s.tur, { lyv: 1, r: s.runde, k: s.kjede.length });
    else r.trekk(s.tur, { bud: [lav.n, lav.x], r: s.runde, k: s.kjede.length });
  }
  assert.ok(sp().vinner != null, "nobody won");
  assert.deepEqual(somJson(L.igjen(sp())), [sp().vinner]);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.tur(a.S), null);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  r.trekk(sp().starter, { neste: sp().runde }); // after the end: ignored
  likt(a, b, lurFelt);
  likt(a, c, lurFelt);
  const sen = r.sen(1);
  likt(a, sen, lurFelt);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt", "a finished match, replayed: the result");
  assert.equal(rom("lurendreieren", 3, {}, 20261115, 2).tlf[0].S.spill.tur, 1, "match 2: the next seat begins");
  const std = rom("lurendreieren", 2, {}).tlf[0].S.spill;
  assert.deepEqual([std.start, std.joker, std.kast.map((l) => l.length).join()], [5, true, "5,5"]);
  assert.notDeepEqual(somJson(rom("lurendreieren", 2, {}, 7).tlf[0].S.spill.kast), somJson(std.kast), "another seed, other dice");
});

test("Lurendreieren: a seat that leaves – its dice stay in this round's count and are gone from the next, the turn passes, the bid stands; the last one with dice wins", () => {
  const L = regler("lurendreieren", "RusjLurendreieren");
  const r = medSkjerm(rom("lurendreieren", 4, { terninger: 5, joker: false }));
  const [a, , c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().joker, false);
  r.trekk(0, { bud: [2, 1], r: 1, k: 0 }); // without wild ones a one is a face of its own
  assert.equal(sp().tur, 1);
  r.borte(1); // B leaves on its turn: the turn passes, the bid stands
  assert.equal(sp().tur, 2);
  assert.deepEqual(somJson(sp().bud), { n: 2, x: 1, av: 0 });
  assert.equal(sp().ant[1], 0);
  assert.equal(sp().kast[1].length, 5, "its dice are still on the table this round");
  assert.equal(L.total(sp()), 20);
  assert.equal(c.def.nett.tur(c.S), 2);
  r.trekk(1, { lyv: 1, r: 1, k: 1 }); // gone
  assert.equal(sp().fase, "bud");
  r.trekk(2, { lyv: 1, r: 1, k: 1 });
  assert.equal(sp().utfall.antall, sp().kast.flat().filter((v) => v === 1).length, "counted with the dice of the one who left");
  assert.equal(sp().ant.reduce((x, y) => x + y, 0), 14);
  r.trekk(sp().starter, { neste: 1 });
  assert.deepEqual(somJson(sp().kast[1]), [], "no dice for it in the next round");
  assert.equal(L.total(sp()), 14);
  // The bidder leaves; the bid is called and was a bluff: nobody has a die to lose.
  const byr = sp().tur;
  r.trekk(byr, { bud: [14, 6], r: 2, k: 0 });
  const roper = sp().tur;
  r.borte(byr);
  assert.equal(sp().tur, roper, "not its turn: the turn stays");
  assert.equal(sp().bud.av, byr);
  const forKall = sp().ant.reduce((x, y) => x + y, 0);
  r.trekk(roper, { lyv: 1, r: 2, k: 1 });
  assert.deepEqual([sp().utfall.holdt, sp().utfall.taper, sp().utfall.mistet], [false, byr, false]);
  assert.equal(sp().ant.reduce((x, y) => x + y, 0), forKall);
  assert.equal(sp().vinner, null);
  assert.ok(L.inne(sp(), sp().starter), "the one who begins the next round is still in");
  assert.deepEqual(somJson(sp().forlot), [1, byr]);
  likt(a, c, lurFelt);
  // One more leaves: the last one with dice wins, and every phone goes to the result.
  const igjen = L.igjen(sp());
  r.borte(igjen[0]);
  assert.equal(sp().vinner, igjen[1]);
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.tur(a.S), null);
  likt(a, c, lurFelt);
  const sen = r.sen(igjen[1]);
  likt(a, sen, lurFelt);
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  // Two phones: the other one leaves during the bidding – the round ends at once.
  const to = rom("lurendreieren", 2, {});
  to.trekk(0, { bud: [1, 2], r: 1, k: 0 });
  to.borte(1);
  assert.equal(to.tlf[0].S.spill.vinner, 0);
  assert.equal(to.tlf[0].S.spill.utfall.type, "borte");
  assert.equal(typeof to.tlf[0].def.skjermer.slutt.vis(to.tlf[0].S), "string");
});

test("Lurendreieren: the count-up on a live page – it goes on when a seat leaves during the reveal, and it is over when the next round has begun or the others have left (never an outcome that is not there, never an endless tick)", () => {
  const L = regler("lurendreieren", "RusjLurendreieren");
  const FRO = 20261115;
  const OPPSETT = { terninger: 3, joker: true };
  // Seat 2's page is live (the two other phones replay): its timers are the test's own, its
  // ticks are counted, and nothing is drawn.
  const liveRom = () => {
    const r = rom("lurendreieren", 3, OPPSETT, FRO);
    const c = r.tlf.pop();
    c.S.skjerm = c.def.nett.skjerm(c.S); // (where the kit has the page during a match)
    assert.equal(c.S.skjerm, "spill");
    const koe = [];
    let sist = 0;
    const verden = c.R.rolig.constructor("return globalThis")(); // (the page's own global object)
    verden.setTimeout = (f) => {
      koe.push({ id: ++sist, f });
      return sist;
    };
    verden.clearTimeout = (id) => {
      const i = koe.findIndex((e) => e.id === id);
      if (i >= 0) koe.splice(i, 1);
    };
    const hendt = { tikk: 0, tegnet: 0 };
    for (const k of Object.keys(c.R.lyd)) {
      if (typeof c.R.lyd[k] === "function") c.R.lyd[k] = () => void (k === "tone" && (hendt.tikk += 1));
    }
    Object.assign(c.R, { vis: () => void (hendt.tegnet += 1), si() {}, toast() {}, skjulToast() {}, vibrer() {}, rolig: () => false });
    const okt = (n) => ({ n, gjenspill: false, meg: 2, kamp: 1, fro: FRO, oppsett: OPPSETT, antall: 3, ute: [...c.ute], rng: c.R.nett.tilfeldig(FRO, n) });
    const spill = (sete, t) => {
      r.trekk(sete, t);
      const n = r.logg.length - 1;
      if (t.$ === "borte") {
        c.ute.add(sete);
        c.def.nett.borte(c.S, sete, okt(n));
      } else c.def.nett.trekk(c.S, somJson(t), sete, okt(n));
    };
    // Every timer that waits, and the ones they start. true: nothing is left waiting.
    const kjor = (maks = 200) => {
      for (let n = 0; koe.length && n < maks; n++) koe.shift().f();
      return koe.length === 0;
    };
    const sp = () => c.S.spill;
    // Seat 0 says «one of» the face there is most of, and seat 1 calls: C's page starts counting.
    const kall = () => {
      const antallAv = (x) => sp().kast.flat().filter((v) => v === x || v === 1).length;
      const x = [2, 3, 4, 5, 6].sort((p, q) => antallAv(q) - antallAv(p))[0];
      spill(0, { bud: [1, x], r: 1, k: 0 });
      spill(1, { lyv: 1, r: 1, k: 1 });
      assert.ok(L.tellbar(sp()));
      assert.ok(sp().utfall.antall >= 2, "nine dice and wild ones: at least two of some face");
      assert.equal(hendt.tikk, 0);
      assert.ok(koe.length >= 1, "the count is waiting to begin");
    };
    return { r, c, sp, spill, kjor, kall, hendt, koe };
  };

  // The bidder leaves in the middle of the count: the reveal is still on the table, and the count
  // goes on to its end – every matching die once.
  {
    const { r, c, sp, spill, kjor, kall, hendt, koe } = liveRom();
    kall();
    while (hendt.tikk < 1 && koe.length) koe.shift().f();
    assert.equal(hendt.tikk, 1, "the first die is counted");
    spill(0, { $: "borte" });
    assert.ok(L.tellbar(sp()));
    assert.equal(sp().vinner, null);
    const tegnet = hendt.tegnet;
    assert.ok(kjor(), "the count comes to its end");
    assert.equal(hendt.tikk, sp().utfall.antall);
    assert.ok(hendt.tegnet > tegnet, "…and the verdict is drawn");
    likt(c, r.tlf[0], lurFelt);
  }

  // The starter begins the next round at once, then a seat leaves, then the last opponent: the
  // old count is over at the new round – nothing ticks, and nothing reads an outcome that is gone.
  {
    const { sp, spill, kjor, kall, hendt } = liveRom();
    kall();
    spill(sp().starter, { neste: 1 });
    assert.equal(sp().fase, "bud");
    assert.equal(sp().utfall, null);
    spill(0, { $: "borte" });
    assert.equal(sp().vinner, null);
    assert.ok(kjor());
    assert.equal(hendt.tikk, 0);
    spill(1, { $: "borte" });
    assert.equal(sp().utfall.type, "borte");
    assert.equal(sp().vinner, 2);
    assert.ok(kjor(), "no endless tick when the others have left");
    assert.equal(hendt.tikk, 0);
  }

  // The same with a count that is still waiting when the seat leaves (the page was elsewhere when
  // the next round began, so nothing told it): the leaving itself ends the count.
  {
    const { c, sp, spill, kjor, kall, hendt } = liveRom();
    kall();
    c.S.skjerm = "regler";
    spill(sp().starter, { neste: 1 });
    c.S.skjerm = "spill";
    spill(0, { $: "borte" });
    assert.ok(kjor());
    assert.equal(hendt.tikk, 0);
    spill(1, { $: "borte" });
    assert.equal(sp().vinner, 2);
    assert.ok(kjor());
    assert.equal(hendt.tikk, 0);
  }
});

// ---------- Pekefingeren, Vinglepetter, Sladrehanken: everyone chooses in secret, then the reveal ----------

// A phone that follows the room live, as the kit drives it: the whole list silently when it comes
// in (a reload, a late phone), then every move followed by etter(). It has a line of its own –
// what it sends, whether something is on its way, whether the line is up – and counts what only
// a live move may do: sounds, speech, confetti, new screens. The last screen drawn is p.html.
function stemTelefon(id, r, meg, { antall, oppsett = {}, fro = 20261115, kamp = 1, klokke } = {}) {
  const p = telefon(id, meg, { antall, klokke });
  const linje = { sendt: [], oppe: true, paVei: false };
  const hendt = { lyd: 0, si: 0, konfetti: 0, gaTil: [], statistikk: [] };
  const tegn = () => {
    const html = p.def.skjermer[p.S.skjerm].vis(p.S);
    assert.equal(typeof html, "string", `${p.S.skjerm} on seat ${meg}`);
    p.html = html;
  };
  Object.assign(p.R, {
    vis: tegn,
    gaTil(navn) {
      p.S.skjerm = navn;
      hendt.gaTil.push(navn);
      tegn();
      if (p.def.skjermer[navn].inn) p.def.skjermer[navn].inn(p.S);
    },
    si: () => void hendt.si++,
    konfetti: () => void hendt.konfetti++,
    statistikk: (h) => void hendt.statistikk.push(h),
    bekreft: async () => true,
    toast() {},
    vibrer() {},
    holdVaken() {},
    slippVaken() {},
    lukkArk() {},
    rolig: () => true,
  });
  for (const k of Object.keys(p.R.lyd)) if (typeof p.R.lyd[k] === "function") p.R.lyd[k] = () => void hendt.lyd++;
  p.R.kveld.registrer = () => assert.fail("«Kveldens gjeng» is for the game on one phone");
  p.R.nett.tilkoblet = () => linje.oppe;
  p.R.nett.venter = () => linje.paVei;
  p.R.nett.send = (t) => {
    if (!linje.oppe || linje.paVei) return false;
    linje.sendt.push(somJson(t));
    linje.paVei = true;
    return true;
  };
  const okt = (n, gjenspill) => ({ n, gjenspill, meg, kamp, fro, oppsett, antall, ute: [...p.ute], rng: n == null ? null : p.R.nett.tilfeldig(fro, n) });
  const spill = (s, t, n, gjenspill) => {
    if (t && t.$ === "borte") {
      if (p.ute.has(s)) return;
      p.ute.add(s);
      p.def.nett.borte(p.S, s, okt(n, gjenspill));
    } else p.def.nett.trekk(p.S, somJson(t), s, okt(n, gjenspill));
  };
  const etter = () => p.def.nett.etter(p.S, okt(null, false));
  // (the kit's bygg: a fresh match, the list so far, the screen, then etter)
  p.def.nett.start(p.S, okt(null, true));
  r.logg.forEach(([s, t], n) => spill(s, t, n, true));
  p.R.gaTil(p.def.nett.skjerm(p.S));
  hendt.gaTil.length = 0;
  etter();
  const trekk = r.trekk.bind(r);
  r.trekk = (sete, t) => {
    trekk(sete, t);
    // (the kit: a move at my move's place – or later – means mine is not on its way any more)
    linje.paVei = false;
    spill(sete, t, r.logg.length - 1, false);
    etter();
  };
  // A tap on the page: the action, with the button's data-v.
  const trykk = (h, v) => p.def.handlinger[h]({ dataset: v == null ? {} : { v: String(v) } }, null, p.S);
  return Object.assign(p, { linje, hendt, etter, trykk });
}

// A room on a modelled network, for the games where everyone chooses at once: one clock for all
// phones; each phone has its own delay to the room and back (FIFO both ways); the room takes a move
// only for the place it was sent for (else «utdatert»), counts every message per phone and drops
// what is over FART (20 per 10 s: «fort»); the kit's part on each phone is modelled as in
// rusj/kit/nett.js (send: the place = the moves this phone has; a move at that place or later means
// ours is not on its way; «utdatert»: not on its way, draw, etter; «fort»: not on its way, draw).
function fartRom(id, antall, oppsett, { opp, ned, slipp = () => true }) {
  const klokke = new Klokke();
  const logg = [];
  const fart = Array.from({ length: antall }, () => []); // the room: when each phone's messages came
  const sendt = Array.from({ length: antall }, () => []); // what each phone sent, and when
  const hendt = { fort: 0, utdatert: 0 };
  const tlf = [];
  const tilRom = (i, m) => {
    const naa = klokke.naa;
    fart[i] = fart[i].filter((x) => naa - x < 10000);
    fart[i].push(naa);
    if (fart[i].length > 20 || !slipp(i, m)) {
      hendt.fort++;
      return klokke.setTimeout(() => tlf[i].fra({ feil: "fort" }), ned[i]);
    }
    if (m.n !== logg.length) {
      hendt.utdatert++;
      return klokke.setTimeout(() => tlf[i].fra({ feil: "utdatert" }), ned[i]);
    }
    const n = logg.length;
    logg.push([i, m.t]);
    for (let j = 0; j < antall; j++) klokke.setTimeout(() => tlf[j].fra({ s: i, t: m.t, n }), ned[j]);
  };
  for (let i = 0; i < antall; i++) {
    const r = { logg: [], trekk(s, t) { this.logg.push([s, t]); } };
    const p = stemTelefon(id, r, i, { antall, oppsett, klokke });
    const N = { sendt: null };
    p.R.nett.tilkoblet = () => true;
    p.R.nett.venter = () => N.sendt != null;
    p.R.nett.send = (t) => {
      if (N.sendt != null) return false;
      N.sendt = r.logg.length;
      const m = { n: N.sendt, t: somJson(t) };
      sendt[i].push({ naa: klokke.naa, ...m });
      klokke.setTimeout(() => tilRom(i, m), opp[i]);
      return true;
    };
    p.fra = (m) => {
      if (m.feil === "utdatert") {
        N.sendt = null;
        p.R.vis();
        p.etter();
      } else if (m.feil === "fort") {
        if (N.sendt != null) {
          N.sendt = null;
          p.R.vis();
        }
      } else {
        if (N.sendt != null && N.sendt <= m.n) N.sendt = null;
        r.trekk(m.s, m.t);
      }
    };
    tlf.push(p);
  }
  // The most messages one phone had in the room in any 10 s.
  const flest = () => Math.max(...fart.map((_, i) => Math.max(0, ...sendt[i].map((x) => sendt[i].filter((y) => y.naa >= x.naa && y.naa - x.naa < 10000).length))));
  return { klokke, logg, tlf, sendt, hendt, flest };
}

const STEM = {
  pekefingeren: { oppsett: { lengde: 10 }, valg: (p, i, n) => (p.trykk("n-merk", (i + 1) % n), p.trykk("n-pek")), felt: (sp) => sp.siste && sp.siste.pek },
  vinglepetter: { oppsett: { lengde: 10 }, valg: (p, i) => (p.trykk("n-merk", i % 2 ? "a" : "b"), p.trykk("n-velg")), felt: (sp) => sp.siste && sp.siste.valg },
  sladrehanken: { oppsett: { regel: "siste" }, valg: (p, i) => (p.trykk("n-merk", i % 3 ? 0 : 1), p.trykk("n-send")), felt: (sp) => sp.siste && sp.siste.svar },
};
for (const [id, o] of Object.entries(STEM)) {
  const Navn = id[0].toUpperCase() + id.slice(1);
  test(`${Navn}: twenty phones choose at the same moment, against a model of the room's rate limit – every choice lands, no phone comes near 20 messages in 10 s, and a copy the room dropped still lands`, () => {
    const N = 20;
    const opp = Array.from({ length: N }, (_, i) => 25 + ((i * 37) % 140));
    const ned = Array.from({ length: N }, (_, i) => 25 + ((i * 53) % 140));
    const sjekk = (m, tekst) => {
      m.klokke.tick(120000);
      const sp = m.tlf[0].S.spill;
      const valg = o.felt(sp);
      assert.ok(Array.isArray(valg) && valg.length === N && valg.every((x) => x != null), `${tekst}: every choice is counted (${JSON.stringify(valg)})`);
      for (let i = 0; i < N; i++) assert.equal(m.logg.filter(([s, t]) => s === i && t && t.s != null && !("neste" in t)).length, 1, `${tekst}: seat ${i} is in the list once`);
      for (const p of m.tlf) likt(p, m.tlf[0]);
      assert.ok(m.flest() <= 10, `${tekst}: at most ${m.flest()} messages from one phone in 10 s`);
      return m;
    };
    // All twenty tap at once.
    const m = fartRom(id, N, o.oppsett, { opp, ned });
    m.tlf.forEach((p, i) => o.valg(p, i, N));
    sjekk(m, "at once");
    assert.equal(m.hendt.fort, 0, "the room never had to drop anything");
    const kopier = Math.max(...m.sendt.map((x) => x.length));
    assert.ok(kopier <= 6, `at most ${kopier} copies from one phone`);
    assert.ok(m.sendt.reduce((a, x) => a + x.length, 0) <= 3 * N, "far fewer copies in all than one per move for each phone still missing");
    // The room drops the 3rd and the 10th message it gets («fort»), and taps come in over a second.
    let nr = 0;
    const m2 = fartRom(id, N, o.oppsett, { opp, ned, slipp: () => ![3, 10].includes(++nr) });
    m2.tlf.forEach((p, i) => m2.klokke.setTimeout(() => o.valg(p, i, N), (i * 53) % 1000));
    sjekk(m2, "with two dropped");
    assert.equal(m2.hendt.fort, 2);
  });
}

const HAR_VALGT = { pekefingeren: (sp, i) => sp.pek[i] != null, vinglepetter: (sp, i) => sp.valg[i] != null, sladrehanken: (sp, i) => sp.svar[i] != null };
for (const [id, o] of Object.entries(STEM)) {
  const Navn = id[0].toUpperCase() + id.slice(1);
  test(`${Navn}: with twenty phones, the round cannot be closed before the step has been on the screen for 20 s – every copy held back in its turn (or dropped by the room) has landed by then; then the round is closed without the one who never chooses`, () => {
    const N = 20;
    const MANGLER = 19; // the seat just before the leader: last in every queue
    const opp = Array.from({ length: N }, (_, i) => 25 + ((i * 37) % 140));
    const ned = Array.from({ length: N }, (_, i) => 25 + ((i * 53) % 140));
    let nr = 0;
    const m = fartRom(id, N, o.oppsett, { opp, ned, slipp: () => ![5, 12, 30].includes(++nr) });
    const fase = m.tlf[0].S.spill.fase;
    m.tlf.forEach((p, i) => i !== MANGLER && o.valg(p, i, N));
    const sendt = () => m.sendt.reduce((a, x) => a + x.length, 0);
    // Until 20 s: no phone shows the button, and a tap sends nothing.
    for (const ms of [5000, 10000, 19999 - 15000]) {
      m.klokke.tick(ms);
      for (const p of m.tlf) assert.doesNotMatch(p.html, /data-h="n-lukk"/, `${m.klokke.naa} ms`);
      const for_ = sendt();
      for (const p of m.tlf) p.trykk("n-lukk");
      assert.equal(sendt(), for_, `a tap at ${m.klokke.naa} ms sends nothing`);
    }
    assert.equal(m.klokke.naa, 19999);
    const sp = m.tlf[0].S.spill;
    assert.equal(sp.fase, fase, "the round is still open");
    assert.equal(m.hendt.fort, 3);
    for (let i = 0; i < N; i++) assert.equal(HAR_VALGT[id](sp, i), i !== MANGLER, `seat ${i}: every choice made is in (also the ones the room dropped)`);
    // At 20 s the leader may close the round without the one missing: no dead end.
    m.klokke.tick(1);
    const leder = m.tlf[sp.leder];
    assert.match(leder.html, /data-h="n-lukk">Gå videre uten Spiller 20</);
    leder.trykk("n-lukk");
    assert.deepEqual(m.sendt[sp.leder].at(-1).t, { lukk: sp.steg });
    m.klokke.tick(5000);
    const etter = m.tlf[0].S.spill;
    assert.equal(etter.fase === "vist" || etter.fase === "fortell", true);
    const valg = somJson(o.felt(etter));
    assert.deepEqual(valg.map((x) => x != null), Array.from({ length: N }, (_, i) => i !== MANGLER), "counted: everyone but the one who never chose");
    for (const p of m.tlf) likt(p, m.tlf[0]);
  });
}

// The pack of every card in a deck game's data, by the card's index (as the games build ALLE).
const pakkeAv = (p, fil, felt) => p.window.RUSJ_DATA[fil].pakker.flatMap((x) => x[felt].map(() => x.id));

test("Pekefingeren: a whole match for four phones – the fingers stay hidden until all have pointed, most fingers gets the card, a tie shares it; invalid, late, doubled and foreign moves ignored", () => {
  const r = medSkjerm(rom("pekefingeren", 4, { pakker: ["familie"], lengde: 10 }));
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  const pakker = pakkeAv(a, "utsagn", "utsagn");
  assert.equal(sp().nett, true);
  assert.equal(sp().fase, "pek");
  assert.equal(sp().leder, 0, "match 1: the host leads the first card");
  assert.deepEqual([sp().nr, sp().lengde, sp().antall], [1, 10, 4]);
  assert.equal(a.def.nett.skjerm(a.S), "n-pek");
  assert.equal(pakker[sp().kort], "familie", "a card of the host's pack");
  assert.ok(sp().stokk.every((k) => pakker[k] === "familie") && new Set(sp().stokk).size === sp().stokk.length);
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), p.meg, "everyone's turn is their own while they have not pointed");

  // Another card: only the leader, for this step, before anyone has pointed. It keeps its number.
  const k0 = sp().kort;
  const s0 = sp().steg;
  r.trekk(1, { bytt: s0 });
  r.trekk(0, { bytt: s0 + 1 });
  r.trekk(0, { bytt: "x" });
  assert.equal(sp().kort, k0);
  r.trekk(0, { bytt: s0 });
  assert.notEqual(sp().kort, k0);
  assert.deepEqual([sp().nr, sp().steg], [1, s0 + 1]);

  // Moves the rules do not allow now: ignored on every phone, and nothing throws.
  const s = sp().steg;
  const for_ = somJson(sp());
  for (const [sete, t] of [
    [0, { pek: 9, s }], // no such seat
    [0, { pek: -1, s }],
    [0, { pek: 1.5, s }],
    [0, { pek: "1", s }], // not a number
    [0, { pek: 1, s: s0 }], // for the card that was swapped away
    [0, { pek: 1, s: s + 1 }],
    [0, { pek: 1 }], // no step
    [7, { pek: 1, s }], // no such seat
    [-1, { pek: 1, s }],
    [0, null],
    [0, "pek"],
    [0, 7],
    [0, []],
    [0, {}],
    [0, { neste: s }], // nothing to go on from
    [0, { slutt: s }],
    [0, { lukk: s }], // nobody has pointed
    [0, { tekst: "hei" }],
  ])
    r.trekk(sete, t);
  assert.deepEqual(somJson(sp()), for_);

  r.trekk(0, { pek: 1, s });
  r.trekk(0, { pek: 2, s }); // twice: the first one stands
  r.trekk(0, { bytt: s }); // someone has pointed: no other card now
  assert.deepEqual(somJson(sp().pek), [1, null, null, null]);
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(a.def.nett.tur(a.S), 1, "having pointed, A waits for the first one missing");
  r.trekk(1, { pek: 1, s }); // oneself is allowed
  r.trekk(2, { pek: 3, s });
  assert.equal(sp().fase, "pek", "nothing is shown before everyone has pointed");
  assert.equal(sp().siste, null);
  assert.deepEqual(somJson(sp().poeng), {});
  // A phone that comes in now (late, or after a reload) is on the same card, on the same screen.
  const sen = r.sen(3);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "n-pek");
  assert.equal(sen.def.skjermer["n-pek"].vis(sen.S), d.def.skjermer["n-pek"].vis(d.S));
  r.trekk(3, { pek: 1, s });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { vinnere: [1], kort: sp().kort, fingre: [0, 3, 0, 1], pek: [1, 1, 3, 1], med: [0, 1, 2, 3] });
  assert.deepEqual(somJson(sp().poeng), { 1: 1 });
  assert.deepEqual(somJson(sp().vunnet), { 1: [sp().kort] });
  assert.equal(a.def.nett.skjerm(a.S), "n-vist");
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 0, "the leader goes on");
  // The result names who pointed at whom – on every phone the same list.
  const vist = b.def.skjermer["n-vist"].vis(b.S);
  assert.match(vist, /Mest sannsynlig!/);
  assert.match(vist, /Fra Spiller 1, Spiller 2 og Spiller 4/);
  assert.match(vist, /3 fingrer/);
  assert.match(vist, /1 finger</);
  assert.match(a.def.skjermer["n-vist"].vis(a.S), /data-h="n-neste"[^>]*>Neste kort/, "the leader has the button");
  assert.doesNotMatch(vist, /data-h="n-neste"/, "the others wait for the leader: no way on at once");
  // … until the result has been on their own screen for 20 s (their own clock): then a leader who
  // is away stops nobody.
  b.klokke.tick(19999);
  assert.doesNotMatch(b.def.skjermer["n-vist"].vis(b.S), /data-h="n-neste"/);
  b.klokke.tick(1);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /class="lenke" data-h="n-neste">Gå videre uten Spiller 1</);
  assert.doesNotMatch(c.def.skjermer["n-vist"].vis(c.S), /data-h="n-neste"/, "every phone on its own clock");

  // After the result: a late finger, an old step, and ending early from someone who does not lead.
  const s1 = sp().steg;
  r.trekk(0, { pek: 2, s });
  r.trekk(0, { pek: 2, s: s1 });
  r.trekk(1, { neste: s });
  r.trekk(1, { slutt: s1 });
  r.trekk(0, { lukk: s1 });
  assert.deepEqual([sp().fase, sp().steg, sp().nr], ["vist", s1, 1]);
  r.trekk(2, { neste: s1 }); // any seat still in may go on, so a leader who is away stops nobody
  r.trekk(0, { neste: s1 }); // … once
  assert.deepEqual([sp().fase, sp().nr, sp().leder], ["pek", 2, 1]);
  assert.deepEqual(somJson(sp().pek), [null, null, null, null]);

  // A tie: everyone in it gets the card.
  const s2 = sp().steg;
  [1, 0, 3, 2].forEach((mot, i) => r.trekk(i, { pek: mot, s: s2 }));
  assert.deepEqual(somJson(sp().siste.vinnere), [0, 1, 2, 3]);
  assert.deepEqual(somJson(sp().poeng), { 0: 1, 1: 2, 2: 1, 3: 1 });
  assert.match(c.def.skjermer["n-vist"].vis(c.S), /Delt!/);

  // The rest of the ten cards: the leader goes round, no card comes twice.
  const sett = new Set([sp().kort]);
  for (let n = 0; n < 200 && !sp().ferdig; n++) {
    const x = sp();
    if (x.fase === "vist") {
      assert.equal(x.leder, (x.nr - 1) % 4, "one seat on per card");
      r.trekk(x.leder, { neste: x.steg });
      continue;
    }
    assert.ok(!sett.has(x.kort), "a card twice in one match");
    sett.add(x.kort);
    for (let i = 0; i < 4; i++) r.trekk(i, { pek: (i + x.nr) % 3, s: x.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.deepEqual([sp().nr, sp().spilt], [10, 10], "ten cards, then «Kåringen» by itself");
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  const etter = somJson(sp());
  r.trekk(0, { pek: 1, s: sp().steg }); // after the end
  r.trekk(0, { neste: sp().steg });
  assert.deepEqual(somJson(sp()), etter);
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /data-h="nett-ny"/, "«Ny kamp» from the kit");
  assert.doesNotMatch(slutt, /data-h="igjen"|flere-spill|data-h="del"/, "not the one-phone end: no «Spill igjen», no other games, no sharing of the others' nicknames");
  assert.match(slutt, /Diplomer/);
  likt(a, b);
  likt(a, c);
  likt(a, d);
  likt(a, r.sen(2));

  // «Ny kamp»: the next seat leads, another seed gives other cards; a room without a setup plays
  // the default packs and 20 cards; nonsense in the setup is not trusted.
  assert.equal(rom("pekefingeren", 4, {}, 20261115, 2).tlf[0].S.spill.leder, 1);
  const std = rom("pekefingeren", 3, {}).tlf[0].S.spill;
  assert.deepEqual([somJson(std.pakker), std.lengde], [["familie", "venner"], 20]);
  assert.notDeepEqual(somJson(rom("pekefingeren", 3, {}, 7).tlf[0].S.spill.stokk), somJson(std.stokk));
  assert.deepEqual(somJson(rom("pekefingeren", 3, {}).tlf[1].S.spill.stokk), somJson(std.stokk), "the same seed: the same cards in the same order");
  const rart = rom("pekefingeren", 3, { pakker: ["finnes-ikke", 7, null], lengde: 3 }).tlf[0].S.spill;
  assert.deepEqual([somJson(rart.pakker), rart.lengde], [["familie", "venner"], 20]);
  assert.deepEqual(somJson(rom("pekefingeren", 3, { pakker: "fest" }).tlf[0].S.spill.pakker), ["familie", "venner"]);
});

test("Pekefingeren: the page of another phone is the same whoever a player points at – no finger on screen, in the markup or in the title before the result", () => {
  // Two rooms with the same seed: A points at seat 1 in one and at seat 2 in the other.
  const rom1 = rom("pekefingeren", 4, { lengde: 10 });
  const rom2 = rom("pekefingeren", 4, { lengde: 10 });
  const side = (p) => [p.def.skjermer[p.def.nett.skjerm(p.S)].vis(p.S), p.def.nett.tur(p.S), p.def.skjermer["n-pek"].tittel(p.S)];
  const s = rom1.tlf[0].S.spill.steg;
  rom1.trekk(0, { pek: 1, s });
  rom2.trekk(0, { pek: 2, s });
  for (const i of [1, 2, 3]) assert.deepEqual(side(rom1.tlf[i]), side(rom2.tlf[i]), `seat ${i} while it chooses`);
  assert.match(side(rom1.tlf[1])[0], /1 av 4 har pekt/);
  // … and when B has pointed and waits with A: who has pointed, never at whom.
  rom1.trekk(1, { pek: 3, s });
  rom2.trekk(1, { pek: 3, s });
  for (const i of [1, 2, 3]) assert.deepEqual(side(rom1.tlf[i]), side(rom2.tlf[i]), `seat ${i} while B waits`);
  const venter = side(rom1.tlf[1])[0];
  assert.match(venter, /<li class="med">[^]*?Spiller 1<\/b><span>har pekt<\/span>/);
  assert.match(venter, /<li class="av">[^]*?Spiller 3<\/b><span>peker …<\/span>/);
  assert.doesNotMatch(venter, /data-h="n-merk"/, "B has pointed: no list to tap");
  // A's own phone shows A's own finger, and only that one.
  assert.match(side(rom1.tlf[0])[0], /peke-mitt[^]*?Spiller 2<\/b>/);
  assert.match(side(rom2.tlf[0])[0], /peke-mitt[^]*?Spiller 3<\/b>/);
  // When everyone has pointed the two rooms differ, as they should.
  for (const x of [rom1, rom2]) for (const i of [2, 3]) x.trekk(i, { pek: 0, s });
  assert.notDeepEqual(side(rom1.tlf[1]), side(rom2.tlf[1]));
});

test("Pekefingeren: nobody is waited for for ever – the fingers can be counted without those who never point; a seat that leaves is not waited for and not ranked, and a finger at it stays cast (shown at it in the result, counting for nobody)", () => {
  const r = medSkjerm(rom("pekefingeren", 5, { lengde: 0 }));
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().lengde, 0);

  // Card 1, seat 0 leads. Counting without the missing ones: two fingers are needed, from a seat
  // that has pointed – the leader, or anyone when the leader is one of the missing.
  let s = sp().steg;
  r.trekk(0, { pek: 1, s });
  r.trekk(0, { lukk: s }); // one finger is not enough
  assert.doesNotMatch(a.def.skjermer["n-pek"].vis(a.S), /n-lukk/);
  r.trekk(1, { pek: 0, s });
  r.trekk(2, { lukk: s }); // has not pointed itself
  r.trekk(1, { lukk: s }); // the leader has pointed: the leader decides
  r.trekk(0, { lukk: s + 1 }); // another step
  assert.equal(sp().fase, "pek");
  assert.doesNotMatch(a.def.skjermer["n-pek"].vis(a.S), /n-lukk/, "not before the wait");
  a.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(a.def.skjermer["n-pek"].vis(a.S), /data-h="n-lukk">Gå videre uten de som mangler</);
  assert.doesNotMatch(b.def.skjermer["n-pek"].vis(b.S), /n-lukk/);
  r.trekk(0, { lukk: s });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { vinnere: [0, 1], kort: sp().kort, fingre: [1, 1, 0, 0, 0], pek: [1, 0, null, null, null], med: [0, 1, 2, 3, 4] });
  assert.match(c.def.skjermer["n-vist"].vis(c.S), /Pekte ikke: Spiller 3, Spiller 4 og Spiller 5/);
  r.trekk(3, { pek: 0, s }); // too late
  r.trekk(0, { neste: sp().steg });

  // Card 2, seat 1 leads and is away: someone who has pointed goes on without it.
  s = sp().steg;
  assert.equal(sp().leder, 1);
  r.trekk(2, { pek: 3, s });
  r.trekk(3, { pek: 3, s });
  r.trekk(0, { lukk: s }); // has not pointed
  assert.doesNotMatch(c.def.skjermer["n-pek"].vis(c.S), /n-lukk/, "not before the wait");
  c.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(c.def.skjermer["n-pek"].vis(c.S), /data-h="n-lukk"/);
  r.trekk(3, { lukk: s });
  assert.deepEqual([sp().fase, somJson(sp().siste.vinnere)], ["vist", [3]]);
  // … and from the result too: the leader has not come back.
  r.trekk(0, { neste: sp().steg });

  // Card 3, seat 2 leads. Seat 4 leaves while the others point: its own finger goes, but the
  // fingers pointed at it stay where they are – taking them back would show who pointed there.
  s = sp().steg;
  assert.equal(sp().leder, 2);
  r.trekk(4, { pek: 4, s });
  r.trekk(0, { pek: 4, s });
  r.trekk(1, { pek: 4, s });
  r.trekk(2, { pek: 0, s });
  const venter = d.def.skjermer["n-pek"].vis(d.S);
  const cFor = c.def.skjermer["n-pek"].vis(c.S);
  r.borte(4);
  assert.deepEqual(somJson(sp().ute), [4]);
  assert.deepEqual(somJson(sp().pek), [4, 4, 0, null, null]);
  assert.equal(sp().fase, "pek");
  assert.equal("tilbake" in sp(), false, "no finger is taken back");
  for (const p of [a, b, c]) assert.match(p.def.skjermer["n-pek"].vis(p.S), /✓ Du har pekt\./, `seat ${p.meg} has pointed, and stays so`);
  assert.doesNotMatch(a.def.skjermer["n-pek"].vis(a.S), /forlot kampen/);
  // The pages: the seat that left is off the list, everyone else as before – «har pekt» stays, and
  // the count only loses the seat that left (and its own finger).
  const na = d.def.skjermer["n-pek"].vis(d.S);
  const cNa = c.def.skjermer["n-pek"].vis(c.S);
  assert.match(venter, /4 av 5 har pekt/);
  assert.match(na, /3 av 4 har pekt/);
  for (const i of [0, 1, 2]) {
    assert.match(cFor, new RegExp(`Spiller ${i + 1}</b><span>har pekt</span>`));
    assert.match(cNa, new RegExp(`Spiller ${i + 1}</b><span>har pekt</span>`));
  }
  assert.doesNotMatch(cNa, /Spiller 5/);
  assert.doesNotMatch(na, /data-h="n-merk" data-v="4"|Spiller 5/, "the seat that left cannot be pointed at");
  r.borte(4); // twice
  r.trekk(3, { pek: 4, s }); // at the seat that left
  r.trekk(4, { pek: 0, s }); // from the seat that left
  r.trekk(4, { lukk: s });
  assert.deepEqual(somJson(sp().pek), [4, 4, 0, null, null]);
  // The last one missing leaves: the others are not left waiting. The fingers at the seat that
  // left are shown at it, marked, and count for nobody: the card goes to the most fingers among
  // the seats still in.
  r.borte(3);
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { vinnere: [0], kort: sp().kort, fingre: [1, 0, 0, 0, 2], pek: [4, 4, 0, null, null], med: [0, 1, 2] });
  assert.ok(!sp().ferdig, "three are left: the match goes on");
  const fingre = c.def.skjermer["n-vist"].vis(c.S);
  assert.match(fingre, /<li class="flest">[^]*?Spiller 1<\/b><small>Fra Spiller 3<\/small>[^]*?1 finger<[^]*?<li class="gikk">[^]*?Spiller 5<\/b><small>Fra Spiller 1 og Spiller 2<\/small><small class="peke-fingre-gikk">Forlot kampen – teller ikke<\/small>[^]*?2 fingrer</);
  assert.match(fingre, /<h1 id="skjerm-tittel">Spiller 1<\/h1>/, "crowned: the most fingers among those still in");
  const utenDokk = (h) => h.slice(0, h.indexOf('<div class="dokk">'));
  const sen = r.sen(1);
  for (const p of [...r.tlf, sen]) assert.equal(utenDokk(p.def.skjermer["n-vist"].vis(p.S)), utenDokk(fingre), `the same result on seat ${p.meg} (and after a replay)`);

  // A leader that leaves at a result: the result stands, and the next seat still in leads.
  const siste = somJson(sp().siste);
  assert.equal(sp().leder, 2);
  const poeng = somJson(sp().poeng);
  // (seat 3 won card 2 and has left: it is not ranked, its diploma is not shown)
  assert.equal(poeng[3], 1);
  const rader = a.def.skjermer["n-vist"].vis(a.S);
  assert.doesNotMatch(rader.slice(rader.indexOf("poengliste")), /Spiller 4|Spiller 5/);
  r.borte(2);
  // Two are left – fewer than the game needs. (The room ends the match itself before this; the
  // rules agree.)
  assert.ok(sp().ferdig);
  assert.deepEqual(somJson(sp().siste), siste);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.doesNotMatch(slutt, /Spiller 3|Spiller 4|Spiller 5/, "those who left are not ranked");
  for (const p of r.tlf) likt(a, p);
  likt(a, r.sen(1));

  // With four in, a leader that leaves while the others point passes the lead on, and the match
  // goes on with three.
  const r2 = medSkjerm(rom("pekefingeren", 4, {}));
  const sp2 = () => r2.tlf[1].S.spill;
  const t = sp2().steg;
  r2.trekk(1, { pek: 2, s: t });
  r2.trekk(2, { pek: 1, s: t });
  r2.borte(0);
  assert.deepEqual([sp2().leder, sp2().fase, sp2().ferdig], [1, "pek", false]);
  r2.trekk(3, { pek: 1, s: t });
  assert.deepEqual([sp2().fase, somJson(sp2().siste.vinnere)], ["vist", [1]]);
  r2.trekk(1, { slutt: sp2().steg }); // the leader ends the match from a result
  assert.ok(sp2().ferdig);
  likt(r2.tlf[1], r2.sen(3));

  // Every finger at the one who leaves: nobody gets the card, and the result says why.
  const r3 = medSkjerm(rom("pekefingeren", 4, {}));
  const sp3 = () => r3.tlf[0].S.spill;
  const u = sp3().steg;
  for (const i of [0, 1, 2]) r3.trekk(i, { pek: 3, s: u });
  r3.borte(3);
  assert.deepEqual([sp3().fase, somJson(sp3().siste.vinnere), somJson(sp3().siste.fingre), somJson(sp3().poeng)], ["vist", [], [0, 0, 0, 3], {}]);
  const ingen = r3.tlf[1].def.skjermer["n-vist"].vis(r3.tlf[1].S);
  assert.match(ingen, /<h1 id="skjerm-tittel">Ingen poeng<\/h1>[^]*Alle fingrene pekte på noen som forlot kampen\./);
  assert.doesNotMatch(ingen, /Mest sannsynlig!|\+1 til/);
  assert.match(ingen, /<li class="gikk">[^]*?Spiller 4[^]*?3 fingrer/);
});

test("Pekefingeren: two fingers sent on the same move number – the one the room turned down goes again by itself and is counted once, the screen says «sender» until it is in the room's list and offers nothing to tap; a copy the room dropped goes again after a quiet while; a reload replays without sounds", async () => {
  const OPPSETT = { lengde: 10 };
  const r = rom("pekefingeren", 3, OPPSETT);
  const sp = () => r.tlf[2].S.spill;
  const a = stemTelefon("pekefingeren", r, 0, { antall: 3, oppsett: OPPSETT });
  const b = stemTelefon("pekefingeren", r, 1, { antall: 3, oppsett: OPPSETT });
  const c = stemTelefon("pekefingeren", r, 2, { antall: 3, oppsett: OPPSETT });
  const s = sp().steg;
  assert.equal(a.S.skjerm, "n-pek");

  // A tap on a name marks it on this phone and sends nothing; the button then names the seat.
  assert.match(a.html, /id="peke-send"[^>]*disabled/);
  a.trykk("n-merk", 2);
  assert.match(a.html, /data-h="n-merk" data-v="2" aria-pressed="true"/);
  assert.match(a.html, /id="peke-send"[^>]*>.*Pek på Spiller 3/);
  assert.equal(a.linje.sendt.length, 0);
  a.trykk("n-merk", 9); // no such seat
  a.trykk("n-pek");
  b.trykk("n-merk", 2);
  b.trykk("n-pek");
  // Both went with the same place in the room's list.
  assert.deepEqual(a.linje.sendt, [{ pek: 2, s }]);
  assert.deepEqual(b.linje.sendt, [{ pek: 2, s }]);
  for (const p of [a, b]) {
    assert.match(p.html, /Sender valget ditt …/, "on its way: the phone says so");
    assert.doesNotMatch(p.html, /data-h="n-merk"|id="peke-send"|Du har pekt\./, "no list and no button that look untouched, and not «pekt» yet");
  }
  a.trykk("n-pek"); // a second tap while it is on its way
  a.trykk("n-merk", 1);
  assert.equal(a.linje.sendt.length, 1);

  // The room takes A's and turns B's down. A's comes to every phone: B's goes again, once.
  r.trekk(0, a.linje.sendt[0]);
  assert.match(a.html, /✓ Du har pekt\./);
  assert.doesNotMatch(a.html, /Sender valget ditt/);
  assert.deepEqual(b.linje.sendt, [{ pek: 2, s }, { pek: 2, s }]);
  assert.match(b.html, /Sender valget ditt …/);
  // The room's «utdatert» for B's first one comes after that (the kit: nothing is on its way, the
  // screen again, etter): nothing more goes, since no move has been played since – and the screen
  // offers nothing to tap (a «Send på nytt» here would only send a copy too many).
  b.linje.paVei = false;
  b.R.vis();
  b.etter();
  b.etter();
  assert.equal(b.linje.sendt.length, 2);
  assert.match(b.html, /Sender valget ditt …/);
  assert.doesNotMatch(b.html, /Send på nytt|data-h="n-pek"|data-h="n-merk"/);
  b.trykk("n-pek");
  assert.equal(b.linje.sendt.length, 2);
  assert.equal(sp().pek[1], null);
  b.linje.paVei = true; // (the second one is in fact still on its way)
  r.trekk(1, b.linje.sendt[1]);
  assert.match(b.html, /✓ Du har pekt\./);
  // Had the room taken both, the second copy counts for nothing.
  r.trekk(1, b.linje.sendt[0]);
  assert.deepEqual(somJson(sp().pek), [2, 2, null]);
  b.etter();
  assert.equal(b.linje.sendt.length, 2);

  // C has no line when it presses: it owes its finger, says so, and sends it when the line is back.
  c.linje.oppe = false;
  c.trykk("n-merk", 0);
  c.trykk("n-pek");
  assert.equal(c.linje.sendt.length, 0);
  assert.match(c.html, /Valget ditt sendes så snart mobilen er på nett igjen\./);
  assert.doesNotMatch(c.html, /Send på nytt|data-h="n-merk"/);
  c.etter();
  assert.equal(c.linje.sendt.length, 0);
  c.linje.oppe = true;
  c.etter(); // (the kit: the line is back and the room's list has nothing new)
  assert.deepEqual(c.linje.sendt, [{ pek: 0, s }]);
  assert.equal(sp().fase, "pek");
  const lydFor = a.hendt.lyd;
  r.trekk(2, c.linje.sendt[0]);
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste.fingre), [1, 0, 2]);
  for (const p of [a, b, c]) {
    assert.equal(p.S.skjerm, "n-vist");
    assert.equal(p.hendt.gaTil.at(-1), "n-vist", "the result is a new screen");
    likt(p, r.tlf[2]);
  }
  assert.ok(a.hendt.lyd > lydFor && a.hendt.si > 0, "the result has its drum roll, and is read out");

  // The room dropped a message («fort»: the kit says nothing is on its way and draws, no etter):
  // the phone still owes and shows it, and after a quiet while (no move came in its place) the
  // finger goes again by itself – there is nothing to tap.
  r.trekk(0, { neste: sp().steg });
  const s2 = sp().steg;
  b.trykk("n-merk", 0);
  b.trykk("n-pek");
  assert.equal(b.linje.sendt.length, 3);
  b.linje.paVei = false;
  b.R.vis();
  assert.match(b.html, /Sender valget ditt …/);
  assert.doesNotMatch(b.html, /Send på nytt|data-h="n-pek"/);
  b.trykk("n-pek");
  b.klokke.tick(3999);
  assert.equal(b.linje.sendt.length, 3);
  b.klokke.tick(1);
  assert.deepEqual(b.linje.sendt.slice(2), [{ pek: 0, s: s2 }, { pek: 0, s: s2 }]);
  // The others' fingers come in first (each one took the place B's was sent for; B leads the card
  // and is the first one missing, so B's goes again at once), and then the count is closed without
  // B: B's late finger is for a step that is over, and B owes nothing more.
  r.trekk(0, { pek: 1, s: s2 });
  r.trekk(2, { pek: 1, s: s2 });
  assert.equal(b.linje.sendt.length, 6, "once more for each move that took its place");
  assert.equal(sp().leder, 1);
  r.trekk(0, { lukk: s2 }); // the leader is the one missing: A may count
  assert.equal(sp().fase, "vist");
  r.trekk(1, b.linje.sendt[3]);
  assert.deepEqual(somJson(sp().siste.pek), [1, null, 1]);
  const sendt = b.linje.sendt.length;
  b.etter();
  b.klokke.tick(60000);
  assert.equal(b.linje.sendt.length, sendt, "the step is over: nothing is owed, now or later");

  // A reload in the middle of it all: the same screen and state, and nothing a live move does.
  const a2 = stemTelefon("pekefingeren", r, 0, { antall: 3, oppsett: OPPSETT });
  assert.equal(a2.S.skjerm, "n-vist");
  assert.equal(a2.html, a.html);
  likt(a2, a);
  assert.deepEqual([a2.hendt.lyd, a2.hendt.si, a2.hendt.konfetti, a2.hendt.gaTil.length, a2.linje.sendt.length], [0, 0, 0, 0, 0]);

  // To «Kåringen»: the leader asks first, then every phone goes there – with the fanfare once.
  await b.trykk("n-slutt");
  assert.deepEqual(b.linje.sendt.at(-1), { slutt: sp().steg });
  await a.trykk("n-slutt"); // not the leader: nothing
  assert.equal(a.linje.sendt.length, 1);
  const konfetti = c.hendt.konfetti;
  r.trekk(1, b.linje.sendt.at(-1));
  for (const p of [a, b, c, a2]) assert.equal(p.S.skjerm, "slutt");
  assert.equal(c.hendt.konfetti, konfetti + 1);
  c.R.gaTil("slutt"); // back on the screen
  assert.equal(c.hendt.konfetti, konfetti + 1, "the party is held once");
  const c2 = stemTelefon("pekefingeren", r, 2, { antall: 3, oppsett: OPPSETT });
  assert.equal(c2.S.skjerm, "slutt");
  assert.deepEqual([c2.hendt.lyd, c2.hendt.konfetti], [0, 0], "a reload on «Kåringen» is quiet");
  for (const p of [a, b, c, a2, c2]) assert.deepEqual(p.hendt.statistikk, [], "the game counts nothing itself on the net (the kit counts the match)");
});

test("Pekefingeren: a finger at a seat that leaves before it is in the room's list – the phone stops sending it, says why and lets the player point again (no endless loop); also when it was tapped without a line", () => {
  const O = { lengde: 10 };
  // A taps «Pek på Spiller 4» just as D leaves: the room puts D's «borte» first.
  const r = rom("pekefingeren", 4, O);
  const a = stemTelefon("pekefingeren", r, 0, { antall: 4, oppsett: O });
  const s = a.S.spill.steg;
  a.trykk("n-merk", 3);
  a.trykk("n-pek");
  assert.deepEqual(a.linje.sendt, [{ pek: 3, s }]);
  r.borte(3);
  assert.match(a.html, /Spiller 4 forlot kampen\. Pek på en annen\./);
  assert.match(a.html, /data-h="n-merk" data-v="1"/, "the list is back");
  assert.doesNotMatch(a.html, /data-h="n-merk" data-v="3"|Sender valget ditt/);
  assert.match(a.html, /id="peke-send"[^>]*disabled/, "nothing is marked");
  // The room plays A's late copy (every phone's rules refuse it: the seat has left) – again and
  // again: A sends nothing more, now or later.
  for (let i = 0; i < 10; i++) r.trekk(0, { pek: 3, s });
  a.klokke.tick(60000);
  assert.equal(a.linje.sendt.length, 1);
  assert.equal(a.S.spill.pek[0], null);
  // A points again: it goes, and counts.
  a.trykk("n-merk", 1);
  a.trykk("n-pek");
  assert.deepEqual(a.linje.sendt.at(-1), { pek: 1, s });
  r.trekk(0, a.linje.sendt.at(-1));
  assert.equal(a.S.spill.pek[0], 1);
  assert.match(a.html, /✓ Du har pekt\./);
  assert.doesNotMatch(a.html, /forlot kampen/);

  // B taps with no line; D leaves; the line comes back with D's «borte» among the moves it missed
  // (the kit replays them, draws, then etter): nothing goes, and B points again.
  const r2 = rom("pekefingeren", 5, O);
  const b = stemTelefon("pekefingeren", r2, 1, { antall: 5, oppsett: O });
  const t = b.S.spill.steg;
  b.linje.oppe = false;
  b.trykk("n-merk", 3);
  b.trykk("n-pek");
  assert.match(b.html, /Valget ditt sendes så snart mobilen er på nett igjen\./);
  // (the kit, back on the line: the missed move silently, the screen, then etter)
  r2.logg.push([3, { $: "borte" }]);
  b.ute.add(3);
  b.def.nett.borte(b.S, 3, { n: r2.logg.length - 1, gjenspill: true, meg: 1, kamp: 1, fro: 20261115, oppsett: O, antall: 5, ute: [3], rng: null });
  b.R.vis();
  b.linje.oppe = true;
  b.etter();
  assert.equal(b.linje.sendt.length, 0, "a finger at a seat that left never goes");
  assert.match(b.html, /Spiller 4 forlot kampen\. Pek på en annen\./);
  assert.match(b.html, /data-h="n-merk"/);
  b.klokke.tick(60000);
  assert.equal(b.linje.sendt.length, 0);
  b.trykk("n-merk", 0);
  b.trykk("n-pek");
  assert.deepEqual(b.linje.sendt, [{ pek: 0, s: t }]);
});

test("Pekefingeren: when someone leaves, nothing shows who pointed at them before the result – on any phone, live or after a replay", () => {
  const O = { lengde: 10 };
  const side = (p) => [p.def.skjermer[p.def.nett.skjerm(p.S)].vis(p.S), p.def.nett.tur(p.S)];
  // Two rooms with the same seed: in one A points at D, in the other at B. C has pointed and waits.
  const spill = (mal) => {
    const r = rom("pekefingeren", 5, O);
    const s = r.tlf[0].S.spill.steg;
    r.trekk(0, { pek: mal, s });
    r.trekk(2, { pek: 1, s });
    const for_ = r.tlf.map(side);
    r.borte(3);
    return { r, for_, etter: r.tlf.map(side), sen: [0, 1, 2, 4].map((i) => side(r.sen(i))) };
  };
  const x = spill(3);
  const y = spill(1);
  for (const i of [1, 2, 4]) {
    assert.deepEqual(x.for_[i], y.for_[i], `seat ${i} before D leaves`);
    assert.deepEqual(x.etter[i], y.etter[i], `seat ${i} after D left`);
  }
  [1, 2, 4].forEach((i, k) => assert.deepEqual(x.sen[k + 1], y.sen[k + 1], `seat ${i} after a replay`));
  assert.match(x.etter[2][0], /Spiller 1<\/b><span>har pekt<\/span>/, "A has pointed – and still has");
  assert.match(x.etter[2][0], /2 av 4 har pekt/);
  // When the rest have pointed, the result shows A's finger at D, marked – D gets no point.
  const s = x.r.tlf[0].S.spill.steg;
  x.r.trekk(1, { pek: 2, s });
  x.r.trekk(4, { pek: 2, s });
  const sp = x.r.tlf[0].S.spill;
  assert.deepEqual([sp.fase, somJson(sp.siste.vinnere), somJson(sp.poeng)], ["vist", [2], { 2: 1 }]);
  assert.match(x.r.tlf[4].def.skjermer["n-vist"].vis(x.r.tlf[4].S), /<li class="gikk">[^]*?Spiller 4<\/b><small>Fra Spiller 1<\/small>/);
});

test("Pekefingeren: «Gå videre uten …» from a result only after the result has been on the phone's own screen for 20 s – a tap before sends nothing", () => {
  const O = { lengde: 10 };
  const r = rom("pekefingeren", 3, O);
  const a = stemTelefon("pekefingeren", r, 0, { antall: 3, oppsett: O });
  const b = stemTelefon("pekefingeren", r, 1, { antall: 3, oppsett: O });
  const s = a.S.spill.steg;
  for (const i of [0, 1, 2]) r.trekk(i, { pek: 2, s });
  assert.equal(b.S.skjerm, "n-vist");
  assert.match(a.html, /class="knapp[^"]*" data-h="n-neste"/, "the leader goes on at once");
  assert.match(b.html, /Spiller 1 går videre når dere er klare\./);
  assert.doesNotMatch(b.html, /data-h="n-neste"/);
  b.trykk("n-neste");
  assert.equal(b.linje.sendt.length, 0, "not before the wait");
  assert.doesNotMatch(b.html, /nett-rolig/);
  b.klokke.tick(20000);
  assert.match(b.html, /class="lenke" data-h="n-neste">Gå videre uten Spiller 1</, "the screen is drawn again when the wait is over");
  assert.match(b.html, /^<i class="nett-rolig" hidden><\/i>/, "… without landing the stamp a second time (a marker for the CSS)");
  b.trykk("n-neste");
  assert.deepEqual(b.linje.sendt, [{ neste: a.S.spill.steg }]);
  // A new result starts a new wait.
  r.trekk(1, b.linje.sendt[0]);
  const t = a.S.spill.steg;
  for (const i of [0, 1, 2]) r.trekk(i, { pek: 0, s: t });
  assert.equal(a.S.spill.leder, 1);
  assert.doesNotMatch(a.html, /data-h="n-neste"/);
  a.klokke.tick(20000);
  assert.match(a.html, /Gå videre uten Spiller 2/);
});

test("Pekefingeren: the adult packs are behind the 18+ question – never into a room before the yes, and the waiting room says (18+)", async () => {
  const p = telefon("pekefingeren", 0, { antall: 3 });
  const { R, def, S } = p;
  R.vis = () => {};
  R.statistikk = () => {};
  const spurt = [];
  R.bekreft = async (tittel) => {
    spurt.push(tittel);
    return spurt.length > 1; // «Nei» the first time, «Ja» the second
  };
  const velg = (id) => def.handlinger.pakke({ dataset: { v: id } }, null, S);
  assert.ok(!R.felles.over18);
  // A setup saved with adult packs on a phone that has not said yes: not kept, and not into a room.
  S.oppsett.pakker = ["familie", "fest", "russ"];
  assert.deepEqual(somJson(def.nett.oppsett(S)), { pakker: ["familie"], lengde: 20 });
  def.lastet(S);
  assert.deepEqual(somJson(S.oppsett.pakker), ["familie"]);
  await velg("fest"); // «Nei»
  assert.deepEqual(spurt, ["Er du 18 år eller eldre?"]);
  assert.deepEqual(somJson(def.nett.oppsett(S).pakker), ["familie"]);
  assert.ok(!R.felles.over18);
  await velg("fest"); // «Ja»: kept for the phone
  assert.equal(R.felles.over18, true);
  await velg("russ");
  assert.equal(spurt.length, 2, "asked once per phone");
  S.oppsett.lengde = 10;
  const o = def.nett.oppsett(S);
  assert.deepEqual(somJson(o), { pakker: ["familie", "fest", "russ"], lengde: 10 });
  assert.ok(JSON.stringify(o).length < 512, "the setup fits in the room");
  assert.equal(def.nett.oppsettTekst(o), "Familie · Fest (18+) · Russ (18+) · 10 kort");
  assert.equal(def.nett.oppsettTekst({ pakker: ["barn"], lengde: 0 }), "Barn · Fritt antall kort");
  assert.equal(def.nett.oppsettTekst(null), "Familie · Venner · 20 kort");
  assert.doesNotMatch(def.nett.oppsettTekst({ pakker: ["familie", "venner", "jul"] }), /18\+/);
  // The room plays the host's packs – the adult one too, on every phone in it.
  const pakker = pakkeAv(p, "utsagn", "utsagn");
  const fest = rom("pekefingeren", 3, { pakker: ["fest"], lengde: 10 });
  for (const x of fest.tlf) assert.ok(x.S.spill.stokk.length > 50 && x.S.spill.stokk.every((k) => pakker[k] === "fest"));
  // Every pack at once still fits in a setup.
  const alle = { pakker: p.window.RUSJ_DATA.utsagn.pakker.map((x) => x.id), lengde: 20 };
  assert.ok(new TextEncoder().encode(JSON.stringify(alle)).length < 512);
});

test("Vinglepetter: a whole match for four phones – the choices stay hidden until all have chosen, then the split and who chose what; invalid, late, doubled and foreign moves ignored", () => {
  const r = medSkjerm(rom("vinglepetter", 4, { pakker: ["familie"], lengde: 10 }));
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  const pakker = pakkeAv(a, "dilemmaer", "dilemmaer");
  assert.equal(sp().nett, true);
  assert.equal(sp().fase, "valg");
  assert.equal(sp().leder, 0, "match 1: the host leads the first dilemma");
  assert.deepEqual([sp().nr, sp().lengde, sp().antall], [1, 10, 4]);
  assert.equal(a.def.nett.skjerm(a.S), "n-valg");
  assert.equal(pakker[sp().kort], "familie", "a dilemma of the host's pack");
  assert.ok(sp().stokk.every((k) => pakker[k] === "familie") && new Set(sp().stokk).size === sp().stokk.length);
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), p.meg, "everyone's turn is their own while they have not chosen");

  // Another dilemma: only the leader, for this step, before anyone has chosen. It keeps its number.
  const k0 = sp().kort;
  const s0 = sp().steg;
  r.trekk(1, { bytt: s0 });
  r.trekk(0, { bytt: s0 + 1 });
  r.trekk(0, { bytt: "x" });
  assert.equal(sp().kort, k0);
  r.trekk(0, { bytt: s0 });
  assert.notEqual(sp().kort, k0);
  assert.deepEqual([sp().nr, sp().steg], [1, s0 + 1]);

  // Moves the rules do not allow now: ignored on every phone, and nothing throws.
  const s = sp().steg;
  const for_ = somJson(sp());
  for (const [sete, t] of [
    [0, { valg: 2, s }], // no such option
    [0, { valg: -1, s }],
    [0, { valg: 0.5, s }],
    [0, { valg: "0", s }], // not a number
    [0, { valg: true, s }],
    [0, { valg: 1, s: s0 }], // for the dilemma that was swapped away
    [0, { valg: 1, s: s + 1 }],
    [0, { valg: 1 }], // no step
    [7, { valg: 1, s }], // no such seat
    [-1, { valg: 1, s }],
    [0, null],
    [0, "valg"],
    [0, 7],
    [0, []],
    [0, {}],
    [0, { neste: s }], // nothing to go on from
    [0, { slutt: s }],
    [0, { lukk: s }], // nobody has chosen
    [0, { tekst: "hei" }],
  ])
    r.trekk(sete, t);
  assert.deepEqual(somJson(sp()), for_);

  r.trekk(0, { valg: 0, s });
  r.trekk(0, { valg: 1, s }); // twice: the first one stands
  r.trekk(0, { bytt: s }); // someone has chosen: no other dilemma now
  assert.deepEqual(somJson(sp().valg), [0, null, null, null]);
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(a.def.nett.tur(a.S), 1, "having chosen, A waits for the first one missing");
  r.trekk(1, { valg: 0, s });
  r.trekk(2, { valg: 1, s });
  assert.equal(sp().fase, "valg", "nothing is shown before everyone has chosen");
  assert.equal(sp().siste, null);
  assert.deepEqual(somJson(sp().logg), []);
  // A phone that comes in now (late, or after a reload) is on the same dilemma, on the same screen.
  const sen = r.sen(3);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "n-valg");
  assert.equal(sen.def.skjermer["n-valg"].vis(sen.S), d.def.skjermer["n-valg"].vis(d.S));
  r.trekk(3, { valg: 0, s });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { kort: sp().kort, valg: [0, 0, 1, 0], med: [0, 1, 2, 3] });
  assert.deepEqual([sp().a, sp().b], [3, 1]);
  assert.deepEqual(somJson(sp().logg), [{ k: sp().kort, a: 3, b: 1 }]);
  assert.equal(a.def.nett.skjerm(a.S), "n-vist");
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 0, "the leader goes on");
  // The result: the split with its verdict, and who chose what – on every phone the same.
  const vist = b.def.skjermer["n-vist"].vis(b.S);
  assert.match(vist, /Bare én vinglepetter …|Én mot resten – forsvar deg!|En ensom ulv!/);
  assert.match(vist, /☝️ 3 stemmer[^]*1 stemme ✌️/);
  assert.match(vist, /Hvem valgte hva\?[^]*vingle-valgte a[^]*?Spiller 1[^]*?Spiller 2[^]*?Spiller 4[^]*?vingle-valgte b[^]*?Spiller 3/);
  assert.doesNotMatch(vist.slice(vist.indexOf("vingle-valgte b"), vist.indexOf('<div class="dokk">')), /Spiller 1|Spiller 2|Spiller 4/);
  assert.equal(vist, d.def.skjermer["n-vist"].vis(d.S), "the same page for everyone who does not lead");
  assert.match(a.def.skjermer["n-vist"].vis(a.S), /data-h="n-neste"[^>]*>Neste dilemma/, "the leader has the button");
  assert.doesNotMatch(vist, /data-h="n-neste"/, "the others wait for the leader: no way on at once");
  // … until the result has been on their own screen for 20 s: then a leader who is away stops nobody.
  b.klokke.tick(19999);
  assert.doesNotMatch(b.def.skjermer["n-vist"].vis(b.S), /data-h="n-neste"/);
  b.klokke.tick(1);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /class="lenke" data-h="n-neste">Gå videre uten Spiller 1</);
  assert.doesNotMatch(d.def.skjermer["n-vist"].vis(d.S), /data-h="n-neste"/, "every phone on its own clock");

  // After the result: a late choice, an old step, and ending early from someone who does not lead.
  const s1 = sp().steg;
  r.trekk(0, { valg: 1, s });
  r.trekk(0, { valg: 1, s: s1 });
  r.trekk(1, { neste: s });
  r.trekk(1, { slutt: s1 });
  r.trekk(0, { lukk: s1 });
  assert.deepEqual([sp().fase, sp().steg, sp().nr], ["vist", s1, 1]);
  r.trekk(2, { neste: s1 }); // any seat still in may go on, so a leader who is away stops nobody
  r.trekk(0, { neste: s1 }); // … once
  assert.deepEqual([sp().fase, sp().nr, sp().leder], ["valg", 2, 1]);
  assert.deepEqual(somJson(sp().valg), [null, null, null, null]);

  // Two against two, and then everyone the same.
  const s2 = sp().steg;
  [0, 1, 1, 0].forEach((v, i) => r.trekk(i, { valg: v, s: s2 }));
  assert.deepEqual([sp().a, sp().b], [2, 2]);
  assert.match(c.def.skjermer["n-vist"].vis(c.S), /Delt på midten!|Dødt løp!|Helt likt – nå må dere diskutere!/);
  r.trekk(1, { neste: sp().steg });
  const s3 = sp().steg;
  [1, 1, 1, 1].forEach((v, i) => r.trekk(i, { valg: v, s: s3 }));
  assert.deepEqual([sp().a, sp().b], [0, 4]);
  const enig = c.def.skjermer["n-vist"].vis(c.S);
  assert.match(enig, /Enstemmig!|Alle som én!|Full enighet!/);
  assert.match(enig, /vingle-valgte a[^]*?vingle-valgte-ingen">Ingen<[^]*?vingle-valgte b/);

  // The rest of the ten dilemmas: the leader goes round, no dilemma comes twice.
  const sett = new Set(sp().logg.map((l) => l.k));
  for (let n = 0; n < 200 && !sp().ferdig; n++) {
    const x = sp();
    if (x.fase === "vist") {
      assert.equal(x.leder, (x.nr - 1) % 4, "one seat on per dilemma");
      r.trekk(x.leder, { neste: x.steg });
      continue;
    }
    assert.ok(!sett.has(x.kort), "a dilemma twice in one match");
    sett.add(x.kort);
    for (let i = 0; i < 4; i++) r.trekk(i, { valg: (i + x.nr) % 2, s: x.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.deepEqual([sp().nr, sp().logg.length], [10, 10], "ten dilemmas, then the verdict by itself");
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  const etter = somJson(sp());
  r.trekk(0, { valg: 1, s: sp().steg }); // after the end
  r.trekk(0, { neste: sp().steg });
  assert.deepEqual(somJson(sp()), etter);
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /data-h="nett-ny"/, "«Ny kamp» from the kit");
  assert.doesNotMatch(slutt, /data-h="igjen"|flere-spill|data-h="del"/, "not the one-phone end: no «Spill igjen», no other games, no sharing");
  assert.match(slutt, /Dommen over gjengen/);
  assert.match(slutt, /Mest uenige/);
  likt(a, b);
  likt(a, c);
  likt(a, d);
  likt(a, r.sen(2));

  // «Ny kamp»: the next seat leads, another seed gives other dilemmas; a room without a setup
  // plays the default packs and ten dilemmas; nonsense in the setup is not trusted.
  assert.equal(rom("vinglepetter", 4, {}, 20261115, 2).tlf[0].S.spill.leder, 1);
  const STANDARD = a.window.RUSJ_DATA.dilemmaer.pakker.filter((x) => !x.voksen && !x.sesong && x.id !== "ungdom").map((x) => x.id);
  const std = rom("vinglepetter", 2, {}).tlf[0].S.spill;
  assert.deepEqual([somJson(std.pakker), std.lengde, std.antall], [STANDARD, 10, 2]);
  assert.notDeepEqual(somJson(rom("vinglepetter", 2, {}, 7).tlf[0].S.spill.stokk), somJson(std.stokk));
  assert.deepEqual(somJson(rom("vinglepetter", 2, {}).tlf[1].S.spill.stokk), somJson(std.stokk), "the same seed: the same dilemmas in the same order");
  const rart = rom("vinglepetter", 3, { pakker: ["finnes-ikke", 7, null], lengde: 3, modus: "stol" }).tlf[0].S.spill;
  assert.deepEqual([somJson(rart.pakker), rart.lengde, rart.modus], [STANDARD, 10, "nett"]);
  assert.deepEqual(somJson(rom("vinglepetter", 3, { pakker: "fest" }).tlf[0].S.spill.pakker), STANDARD);
});

test("Vinglepetter: the page of another phone is the same whatever a player chooses – no choice on screen, in the markup or in the title before the result", () => {
  // Two rooms with the same seed: A chooses ☝️ in one and ✌️ in the other.
  const rom1 = rom("vinglepetter", 4, { lengde: 10 });
  const rom2 = rom("vinglepetter", 4, { lengde: 10 });
  const side = (p) => [p.def.skjermer[p.def.nett.skjerm(p.S)].vis(p.S), p.def.nett.tur(p.S), p.def.skjermer["n-valg"].tittel(p.S)];
  const s = rom1.tlf[0].S.spill.steg;
  rom1.trekk(0, { valg: 0, s });
  rom2.trekk(0, { valg: 1, s });
  for (const i of [1, 2, 3]) assert.deepEqual(side(rom1.tlf[i]), side(rom2.tlf[i]), `seat ${i} while it chooses`);
  assert.match(side(rom1.tlf[1])[0], /1 av 4 har valgt/);
  assert.doesNotMatch(side(rom1.tlf[1])[0], /aria-pressed="true"|vingle-valgt-merke/, "nothing is marked on a phone that has not tapped");
  // … and when B has chosen and waits with A: who has chosen, never what.
  rom1.trekk(1, { valg: 1, s });
  rom2.trekk(1, { valg: 1, s });
  for (const i of [1, 2, 3]) assert.deepEqual(side(rom1.tlf[i]), side(rom2.tlf[i]), `seat ${i} while B waits`);
  const venter = side(rom1.tlf[1])[0];
  assert.match(venter, /<li class="med">[^]*?Spiller 1<\/b><span>har valgt<\/span>/);
  assert.match(venter, /<li class="av">[^]*?Spiller 3<\/b><span>velger …<\/span>/);
  assert.doesNotMatch(venter, /data-h="n-merk"/, "B has chosen: no halves to tap");
  // A's own phone shows A's own choice, and only that one.
  assert.match(side(rom1.tlf[0])[0], /vingle-halv a valgt[^]*?Ditt valg[^]*?vingle-halv b ikke/);
  assert.match(side(rom2.tlf[0])[0], /vingle-halv a ikke[^]*?vingle-halv b valgt[^]*?Ditt valg/);
  // When everyone has chosen the two rooms differ, as they should.
  for (const x of [rom1, rom2]) for (const i of [2, 3]) x.trekk(i, { valg: 0, s });
  assert.notDeepEqual(side(rom1.tlf[1]), side(rom2.tlf[1]));
});

test("Vinglepetter: nobody is waited for for ever – the split can be shown without those who never choose; a seat that leaves is not waited for or counted, two play on, and the last two end together", () => {
  const r = medSkjerm(rom("vinglepetter", 5, { lengde: 0 }));
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  assert.equal(sp().lengde, 0);

  // Dilemma 1, seat 0 leads. Showing the split without the missing ones: two choices are needed,
  // from a seat that has chosen – the leader, or anyone when the leader is one of the missing.
  let s = sp().steg;
  r.trekk(0, { valg: 0, s });
  r.trekk(0, { lukk: s }); // one choice is not enough
  assert.doesNotMatch(a.def.skjermer["n-valg"].vis(a.S), /n-lukk/);
  r.trekk(1, { valg: 1, s });
  r.trekk(2, { lukk: s }); // has not chosen itself
  r.trekk(1, { lukk: s }); // the leader has chosen: the leader decides
  r.trekk(0, { lukk: s + 1 }); // another step
  assert.equal(sp().fase, "valg");
  assert.doesNotMatch(a.def.skjermer["n-valg"].vis(a.S), /n-lukk/, "not before the wait");
  a.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(a.def.skjermer["n-valg"].vis(a.S), /data-h="n-lukk">Gå videre uten de som mangler</);
  assert.doesNotMatch(b.def.skjermer["n-valg"].vis(b.S), /n-lukk/);
  r.trekk(0, { lukk: s });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { kort: sp().kort, valg: [0, 1, null, null, null], med: [0, 1, 2, 3, 4] });
  assert.deepEqual([sp().a, sp().b], [1, 1]);
  assert.match(c.def.skjermer["n-vist"].vis(c.S), /Valgte ikke: Spiller 3, Spiller 4 og Spiller 5/);
  r.trekk(3, { valg: 0, s }); // too late
  r.trekk(0, { neste: sp().steg });

  // Dilemma 2, seat 1 leads and is away: someone who has chosen goes on without it.
  s = sp().steg;
  assert.equal(sp().leder, 1);
  r.trekk(2, { valg: 1, s });
  r.trekk(3, { valg: 1, s });
  r.trekk(0, { lukk: s }); // has not chosen
  assert.doesNotMatch(c.def.skjermer["n-valg"].vis(c.S), /n-lukk/, "not before the wait");
  c.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(c.def.skjermer["n-valg"].vis(c.S), /data-h="n-lukk"/);
  r.trekk(3, { lukk: s });
  assert.deepEqual([sp().fase, sp().a, sp().b], ["vist", 0, 2]);
  // … and from the result too: the leader has not come back.
  r.trekk(0, { neste: sp().steg });

  // Dilemma 3, seat 2 leads. Seat 4 leaves while the others choose: its choice is not counted.
  s = sp().steg;
  assert.equal(sp().leder, 2);
  r.trekk(4, { valg: 0, s });
  r.trekk(0, { valg: 1, s });
  r.borte(4);
  assert.deepEqual(somJson(sp().ute), [4]);
  assert.deepEqual(somJson(sp().valg), [1, null, null, null, null]);
  assert.equal(sp().fase, "valg");
  assert.match(a.def.skjermer["n-valg"].vis(a.S), /1 av 4 har valgt/);
  assert.doesNotMatch(a.def.skjermer["n-valg"].vis(a.S), /Spiller 5/, "the seat that left is not in the list");
  r.borte(4); // twice
  r.trekk(4, { valg: 0, s }); // from the seat that left
  r.trekk(4, { lukk: s });
  assert.deepEqual(somJson(sp().valg), [1, null, null, null, null]);
  r.trekk(1, { valg: 1, s });
  r.trekk(2, { valg: 0, s });
  assert.equal(sp().fase, "valg");
  // The last one missing leaves: the others are not left waiting.
  r.borte(3);
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { kort: sp().kort, valg: [1, 1, 0, null, null], med: [0, 1, 2] });
  assert.deepEqual([sp().a, sp().b], [1, 2]);
  assert.ok(!sp().ferdig);

  // A leader that leaves at a result: the result stands, the next seat still in leads – and two
  // play on.
  const siste = somJson(sp().siste);
  assert.equal(sp().leder, 2);
  r.borte(2);
  assert.ok(!sp().ferdig, "two are left: the match goes on");
  assert.deepEqual(somJson(sp().siste), siste);
  assert.equal(sp().leder, 0);
  assert.match(a.def.skjermer["n-vist"].vis(a.S), /class="knapp[^"]*" data-h="n-neste"/);
  r.trekk(0, { neste: sp().steg });
  assert.deepEqual([sp().fase, sp().nr, sp().leder], ["valg", 4, 0]);

  // Two in: the one who has chosen may go on alone.
  s = sp().steg;
  r.trekk(1, { lukk: s }); // has not chosen
  r.trekk(0, { valg: 0, s });
  assert.doesNotMatch(a.def.skjermer["n-valg"].vis(a.S), /n-lukk/, "not before the wait");
  a.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(a.def.skjermer["n-valg"].vis(a.S), /data-h="n-lukk">Gå videre uten Spiller 2</);
  r.trekk(0, { lukk: s });
  assert.deepEqual([sp().fase, sp().a, sp().b], ["vist", 1, 0]);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /Én stemme – og den bestemmer!|Bare én har stemt\. Det får holde!/);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /Valgte ikke: Spiller 2/);

  // One of the two leaves: one alone cannot play. (The room ends the match itself before this;
  // the rules agree.)
  r.borte(1);
  assert.ok(sp().ferdig);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  // The verdict counts the dilemmas where at least two chose.
  assert.equal(sp().logg.length, 4);
  assert.match(a.def.skjermer.slutt.vis(a.S), /Dommen over gjengen/);
  for (const p of r.tlf) likt(a, p);
  likt(a, r.sen(1));

  // With three in, a leader that leaves while the others choose passes the lead on, and the
  // leader can end the match from a result.
  const r2 = medSkjerm(rom("vinglepetter", 3, {}));
  const sp2 = () => r2.tlf[1].S.spill;
  const t = sp2().steg;
  r2.trekk(1, { valg: 0, s: t });
  r2.borte(0);
  assert.deepEqual([sp2().leder, sp2().fase, sp2().ferdig], [1, "valg", false]);
  r2.trekk(2, { valg: 0, s: t });
  assert.deepEqual([sp2().fase, sp2().a, sp2().b], ["vist", 2, 0]);
  r2.trekk(2, { slutt: sp2().steg }); // not the leader
  assert.ok(!sp2().ferdig);
  r2.trekk(1, { slutt: sp2().steg });
  assert.ok(sp2().ferdig);
  likt(r2.tlf[1], r2.sen(2));

  // A match without an end stops by itself well before the room's list of 2000 moves is full.
  const r3 = rom("vinglepetter", 2, { lengde: 0 });
  const sp3 = () => r3.tlf[0].S.spill;
  for (let n = 0; n < 2000 && !sp3().ferdig; n++) {
    const x = sp3();
    if (x.fase === "vist") r3.trekk(x.leder, { neste: x.steg });
    else for (const i of [0, 1]) r3.trekk(i, { valg: i, s: x.steg });
  }
  assert.ok(sp3().ferdig);
  assert.ok(r3.logg.length > 1700 && r3.logg.length < 1750, `${r3.logg.length} moves`);
  likt(r3.tlf[0], r3.tlf[1]);
});

test("Vinglepetter: two choices sent on the same move number – the one the room turned down goes again by itself and is counted once, the screen says «sender» until it is in the room's list and offers nothing to tap; a copy the room dropped goes again after a quiet while; a reload replays without sounds", async () => {
  const OPPSETT = { lengde: 10 };
  const r = rom("vinglepetter", 3, OPPSETT);
  const sp = () => r.tlf[2].S.spill;
  const a = stemTelefon("vinglepetter", r, 0, { antall: 3, oppsett: OPPSETT });
  const b = stemTelefon("vinglepetter", r, 1, { antall: 3, oppsett: OPPSETT });
  const c = stemTelefon("vinglepetter", r, 2, { antall: 3, oppsett: OPPSETT });
  const s = sp().steg;
  assert.equal(a.S.skjerm, "n-valg");

  // A tap on a half marks it on this phone and sends nothing; the button then names the option.
  assert.match(a.html, /id="vingle-send"[^>]*disabled/);
  assert.doesNotMatch(a.html, /aria-pressed="true"/);
  a.trykk("n-merk", "b");
  assert.match(a.html, /data-h="n-merk" data-v="b" aria-pressed="true"/);
  assert.match(a.html, /data-h="n-merk" data-v="a" aria-pressed="false"/);
  assert.match(a.html, /id="vingle-send"[^>]*>.*Velg ✌️/);
  assert.equal(a.linje.sendt.length, 0);
  a.trykk("n-merk", "x"); // no such half
  a.trykk("n-velg");
  b.trykk("n-merk", "b");
  b.trykk("n-velg");
  // Both went with the same place in the room's list.
  assert.deepEqual(a.linje.sendt, [{ valg: 1, s }]);
  assert.deepEqual(b.linje.sendt, [{ valg: 1, s }]);
  for (const p of [a, b]) {
    assert.match(p.html, /Sender valget ditt …/, "on its way: the phone says so");
    assert.doesNotMatch(p.html, /data-h="n-merk"|id="vingle-send"|Du har valgt\.|data-nett-sendt/, "no halves and no button that look untouched, and not «valgt» yet");
  }
  a.trykk("n-velg"); // a second tap while it is on its way
  a.trykk("n-merk", "a");
  assert.equal(a.linje.sendt.length, 1);

  // The room takes A's and turns B's down. A's comes to every phone: B's goes again, once.
  r.trekk(0, a.linje.sendt[0]);
  assert.match(a.html, /data-nett-sendt>✓ Du har valgt\./);
  assert.doesNotMatch(a.html, /Sender valget ditt/);
  assert.deepEqual(b.linje.sendt, [{ valg: 1, s }, { valg: 1, s }]);
  assert.match(b.html, /Sender valget ditt …/);
  // The room's «utdatert» for B's first one comes after that (the kit: nothing is on its way, the
  // screen again, etter): nothing more goes, since no move has been played since – and the screen
  // offers nothing to tap (a «Send på nytt» here would only send a copy too many).
  b.linje.paVei = false;
  b.R.vis();
  b.etter();
  b.etter();
  assert.equal(b.linje.sendt.length, 2);
  assert.match(b.html, /Sender valget ditt …/);
  assert.doesNotMatch(b.html, /Send på nytt|data-h="n-velg"|data-h="n-merk"/);
  b.trykk("n-velg");
  assert.equal(b.linje.sendt.length, 2);
  assert.equal(sp().valg[1], null);
  b.linje.paVei = true; // (the second one is in fact still on its way)
  r.trekk(1, b.linje.sendt[1]);
  assert.match(b.html, /✓ Du har valgt\./);
  // Had the room taken both, the second copy counts for nothing.
  r.trekk(1, b.linje.sendt[0]);
  assert.deepEqual(somJson(sp().valg), [1, 1, null]);
  b.etter();
  assert.equal(b.linje.sendt.length, 2);

  // C has no line when it presses: it owes its choice, says so, and sends it when the line is back.
  c.linje.oppe = false;
  c.trykk("n-merk", "a");
  c.trykk("n-velg");
  assert.equal(c.linje.sendt.length, 0);
  assert.match(c.html, /Valget ditt sendes så snart mobilen er på nett igjen\./);
  assert.doesNotMatch(c.html, /Send på nytt|data-h="n-merk"/);
  c.etter();
  assert.equal(c.linje.sendt.length, 0);
  c.linje.oppe = true;
  c.etter(); // (the kit: the line is back and the room's list has nothing new)
  assert.deepEqual(c.linje.sendt, [{ valg: 0, s }]);
  assert.equal(sp().fase, "valg");
  const lydFor = a.hendt.lyd;
  r.trekk(2, c.linje.sendt[0]);
  assert.equal(sp().fase, "vist");
  assert.deepEqual([sp().a, sp().b], [1, 2]);
  for (const p of [a, b, c]) {
    assert.equal(p.S.skjerm, "n-vist");
    assert.equal(p.hendt.gaTil.at(-1), "n-vist", "the result is a new screen");
    likt(p, r.tlf[2]);
  }
  assert.ok(a.hendt.lyd > lydFor && a.hendt.si > 0, "the result has its sound, and is read out");

  // The room dropped a message («fort»: the kit says nothing is on its way and draws, no etter):
  // the phone still owes and shows it, and after a quiet while (no move came in its place) the
  // choice goes again by itself – there is nothing to tap.
  r.trekk(0, { neste: sp().steg });
  const s2 = sp().steg;
  b.trykk("n-merk", "a");
  b.trykk("n-velg");
  assert.equal(b.linje.sendt.length, 3);
  b.linje.paVei = false;
  b.R.vis();
  assert.match(b.html, /Sender valget ditt …/);
  assert.doesNotMatch(b.html, /Send på nytt|data-h="n-velg"/);
  b.trykk("n-velg");
  b.klokke.tick(3999);
  assert.equal(b.linje.sendt.length, 3);
  b.klokke.tick(1);
  assert.deepEqual(b.linje.sendt.slice(2), [{ valg: 0, s: s2 }, { valg: 0, s: s2 }]);
  // The others' choices come in first (each one took the place B's was sent for; B leads the
  // dilemma and is the first one missing, so B's goes again at once), and then the split is shown
  // without B: B's late choice is for a step that is over, and B owes nothing more.
  r.trekk(0, { valg: 1, s: s2 });
  r.trekk(2, { valg: 1, s: s2 });
  assert.equal(b.linje.sendt.length, 6, "once more for each move that took its place");
  assert.equal(sp().leder, 1);
  r.trekk(0, { lukk: s2 }); // the leader is the one missing: A may show the split
  assert.equal(sp().fase, "vist");
  r.trekk(1, b.linje.sendt[3]);
  assert.deepEqual(somJson(sp().siste.valg), [1, null, 1]);
  const sendt = b.linje.sendt.length;
  b.etter();
  b.klokke.tick(60000);
  assert.equal(b.linje.sendt.length, sendt, "the step is over: nothing is owed, now or later");

  // A reload in the middle of it all: the same screen and state, and nothing a live move does.
  const a2 = stemTelefon("vinglepetter", r, 0, { antall: 3, oppsett: OPPSETT });
  assert.equal(a2.S.skjerm, "n-vist");
  assert.equal(a2.html, a.html);
  likt(a2, a);
  assert.deepEqual([a2.hendt.lyd, a2.hendt.si, a2.hendt.konfetti, a2.hendt.gaTil.length, a2.linje.sendt.length], [0, 0, 0, 0, 0]);

  // To the verdict: the leader asks first, then every phone goes there – with the fanfare once.
  await b.trykk("n-slutt");
  assert.deepEqual(b.linje.sendt.at(-1), { slutt: sp().steg });
  await a.trykk("n-slutt"); // not the leader: nothing
  assert.equal(a.linje.sendt.length, 1);
  const konfetti = c.hendt.konfetti;
  r.trekk(1, b.linje.sendt.at(-1));
  for (const p of [a, b, c, a2]) assert.equal(p.S.skjerm, "slutt");
  assert.equal(c.hendt.konfetti, konfetti + 1);
  c.R.gaTil("slutt"); // back on the screen
  assert.equal(c.hendt.konfetti, konfetti + 1, "the party is held once");
  const c2 = stemTelefon("vinglepetter", r, 2, { antall: 3, oppsett: OPPSETT });
  assert.equal(c2.S.skjerm, "slutt");
  assert.deepEqual([c2.hendt.lyd, c2.hendt.konfetti], [0, 0], "a reload on the verdict is quiet");
  for (const p of [a, b, c, a2, c2]) assert.deepEqual(p.hendt.statistikk, [], "the game counts nothing itself on the net (the kit counts the match)");
});

test("Vinglepetter: the adult packs are behind the 18+ question – never into a room before the yes, and the waiting room says (18+); the room plays «Alle velger» whatever the mode on one phone", async () => {
  const p = telefon("vinglepetter", 0, { antall: 3 });
  const { R, def, S } = p;
  R.vis = () => {};
  R.statistikk = () => {};
  const spurt = [];
  R.bekreft = async (tittel) => {
    spurt.push(tittel);
    return spurt.length > 1; // «Nei» the first time, «Ja» the second
  };
  const velg = (id) => def.handlinger.pakke({ dataset: { v: id } }, null, S);
  assert.ok(!R.felles.over18);
  // A setup saved with adult packs on a phone that has not said yes: not kept, and not into a room.
  S.oppsett.pakker = ["familie", "fest", "par"];
  assert.deepEqual(somJson(def.nett.oppsett(S)), { pakker: ["familie"], lengde: 10 });
  def.lastet(S);
  assert.deepEqual(somJson(S.oppsett.pakker), ["familie"]);
  await velg("fest"); // «Nei»
  assert.deepEqual(spurt, ["Er du 18 år eller eldre?"]);
  assert.deepEqual(somJson(def.nett.oppsett(S).pakker), ["familie"]);
  assert.ok(!R.felles.over18);
  await velg("fest"); // «Ja»: kept for the phone
  assert.equal(R.felles.over18, true);
  await velg("par");
  assert.equal(spurt.length, 2, "asked once per phone");
  S.oppsett.lengde = 20;
  S.oppsett.modus = "stol"; // the chair mode is for one phone: the room gets packs and length only
  const o = def.nett.oppsett(S);
  assert.deepEqual(somJson(o), { pakker: ["familie", "fest", "par"], lengde: 20 });
  assert.ok(JSON.stringify(o).length < 512, "the setup fits in the room");
  assert.equal(def.nett.oppsettTekst(o), "Familie · Fest (18+) · Par (18+) · 20 dilemmaer");
  assert.equal(def.nett.oppsettTekst({ pakker: ["barn"], lengde: 0 }), "Barn · Fritt antall dilemmaer");
  assert.match(def.nett.oppsettTekst(null), /^Barn · Familie · .* · 10 dilemmaer$/);
  assert.doesNotMatch(def.nett.oppsettTekst({ pakker: ["familie", "venner", "jul"] }), /18\+/);
  // The room plays the host's packs – the adult one too, on every phone in it.
  const pakker = pakkeAv(p, "dilemmaer", "dilemmaer");
  const fest = rom("vinglepetter", 2, { pakker: ["par"], lengde: 10 });
  for (const x of fest.tlf) assert.ok(x.S.spill.stokk.length >= 40 && x.S.spill.stokk.every((k) => pakker[k] === "par"));
  // Every pack at once still fits in a setup.
  const alle = { pakker: p.window.RUSJ_DATA.dilemmaer.pakker.map((x) => x.id), lengde: 20 };
  assert.ok(new TextEncoder().encode(JSON.stringify(alle)).length < 512);
});

test("Sladrehanken: a whole match for four phones – the answers stay hidden until all have answered, those who have done it lose a life, alone means the story, the first one out ends it; invalid, late, doubled and foreign moves ignored", () => {
  const r = medSkjerm(rom("sladrehanken", 4, { pakker: ["familie"], regel: "forste" }));
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  const pakker = pakkeAv(a, "kort", "kort");
  assert.equal(sp().nett, true);
  assert.equal(sp().fase, "svar");
  assert.equal(sp().leder, 0, "match 1: the host leads the first card");
  assert.deepEqual([sp().nr, sp().regel, sp().antall, somJson(sp().liv)], [1, "forste", 4, [5, 5, 5, 5]]);
  assert.equal(a.def.nett.skjerm(a.S), "n-svar");
  assert.equal(pakker[sp().kort], "familie", "a card of the host's pack");
  assert.ok(sp().stokk.every((k) => pakker[k] === "familie") && new Set(sp().stokk).size === sp().stokk.length);
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), p.meg, "everyone's turn is their own while they have not answered");
  assert.doesNotMatch(a.def.skjermer["n-svar"].vis(a.S), /data-sveip/, "a card on the net is never swiped away");

  // Another card: only the leader, for this step, before anyone has answered. It keeps its number.
  const k0 = sp().kort;
  const s0 = sp().steg;
  r.trekk(1, { bytt: s0 });
  r.trekk(0, { bytt: s0 + 1 });
  r.trekk(0, { bytt: "x" });
  assert.equal(sp().kort, k0);
  r.trekk(0, { bytt: s0 });
  assert.notEqual(sp().kort, k0);
  assert.deepEqual([sp().nr, sp().steg], [1, s0 + 1]);

  // Moves the rules do not allow now: ignored on every phone, and nothing throws.
  const s = sp().steg;
  const for_ = somJson(sp());
  for (const [sete, t] of [
    [0, { har: 2, s }], // no such answer
    [0, { har: -1, s }],
    [0, { har: 0.5, s }],
    [0, { har: "1", s }], // not a number
    [0, { har: true, s }],
    [0, { har: 1, s: s0 }], // for the card that was swapped away
    [0, { har: 1, s: s + 1 }],
    [0, { har: 1 }], // no step
    [7, { har: 1, s }], // no such seat
    [-1, { har: 1, s }],
    [0, null],
    [0, "har"],
    [0, 7],
    [0, []],
    [0, {}],
    [0, { neste: s }], // nothing to go on from
    [0, { slutt: s }],
    [0, { lukk: s }], // nobody has answered
    [0, { god: 1, s }], // no story
    [0, { tekst: "hei" }],
  ])
    r.trekk(sete, t);
  assert.deepEqual(somJson(sp()), for_);

  r.trekk(0, { har: 1, s });
  r.trekk(0, { har: 0, s }); // twice: the first one stands
  r.trekk(0, { bytt: s }); // someone has answered: no other card now
  assert.deepEqual(somJson(sp().svar), [1, null, null, null]);
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(a.def.nett.tur(a.S), 1, "having answered, A waits for the first one missing");
  r.trekk(1, { har: 1, s });
  r.trekk(2, { har: 0, s });
  assert.equal(sp().fase, "svar", "nothing is shown before everyone has answered");
  assert.equal(sp().siste, null);
  assert.deepEqual(somJson(sp().liv), [5, 5, 5, 5]);
  // A phone that comes in now (late, or after a reload) is on the same card, on the same screen.
  const sen = r.sen(3);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "n-svar");
  assert.equal(sen.def.skjermer["n-svar"].vis(sen.S), d.def.skjermer["n-svar"].vis(d.S));
  r.trekk(3, { har: 0, s });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste), { kort: sp().kort, svar: [1, 1, 0, 0], med: [0, 1, 2, 3], har: [0, 1], teller: true, tilbake: -1, ute: [] });
  assert.deepEqual([somJson(sp().liv), somJson(sp().avslort), sp().spilt], [[4, 4, 5, 5], [1, 1, 0, 0], 1]);
  assert.deepEqual(somJson(sp().topp), { k: sp().kort, egen: false, n: 2, av: 4 });
  assert.equal(a.def.nett.skjerm(a.S), "n-vist");
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 0, "the leader goes on");
  // The result: who has done it and who has not – on every phone the same.
  const vist = b.def.skjermer["n-vist"].vis(b.S);
  assert.match(vist, /2 mistet et liv/);
  assert.match(vist, /<li class="har">[^]*?Spiller 1[^]*?Har gjort det[^]*?4 av 5 liv[^]*?<li class="har">[^]*?Spiller 2[^]*?<li class="aldri">[^]*?Spiller 3[^]*?Har aldri[^]*?5 av 5 liv[^]*?<li class="aldri">[^]*?Spiller 4/);
  assert.equal(vist, d.def.skjermer["n-vist"].vis(d.S), "the same page for everyone who does not lead");
  assert.match(a.def.skjermer["n-vist"].vis(a.S), /data-h="n-neste"[^>]*>Neste kort/, "the leader has the button");
  assert.doesNotMatch(vist, /data-h="n-neste"/, "the others wait for the leader: no way on at once");
  // … until the result has been on their own screen for 20 s: then a leader who is away stops nobody.
  b.klokke.tick(19999);
  assert.doesNotMatch(b.def.skjermer["n-vist"].vis(b.S), /data-h="n-neste"/);
  b.klokke.tick(1);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /class="lenke" data-h="n-neste">Gå videre uten Spiller 1</);
  assert.doesNotMatch(d.def.skjermer["n-vist"].vis(d.S), /data-h="n-neste"/, "every phone on its own clock");

  // After the result: a late answer, an old step, and ending early from someone who does not lead.
  const s1 = sp().steg;
  r.trekk(2, { har: 1, s });
  r.trekk(2, { har: 1, s: s1 });
  r.trekk(1, { neste: s });
  r.trekk(1, { slutt: s1 });
  r.trekk(0, { lukk: s1 });
  assert.deepEqual([sp().fase, sp().steg, sp().nr], ["vist", s1, 1]);
  r.trekk(2, { neste: s1 }); // any seat still in may go on, so a leader who is away stops nobody
  r.trekk(0, { neste: s1 }); // … once
  assert.deepEqual([sp().fase, sp().nr, sp().leder], ["svar", 2, 1]);
  assert.deepEqual(somJson(sp().svar), [null, null, null, null]);

  // Nobody has done it: the card counts, and nobody loses anything.
  for (let i = 0; i < 4; i++) r.trekk(i, { har: 0, s: sp().steg });
  assert.deepEqual([sp().fase, sp().spilt, somJson(sp().liv)], ["vist", 2, [4, 4, 5, 5]]);
  assert.match(c.def.skjermer["n-vist"].vis(c.S), /Uskyldige, alle sammen!/);
  r.trekk(1, { neste: sp().steg });

  // Alone in having done it: the life goes, and the story gets the spotlight on every phone. The
  // leader decides; the storyteller may pass; the others wait – and after 20 s may go on without
  // the one who decides (a move of its own, { uten }).
  assert.equal(sp().leder, 2);
  let t = sp().steg;
  [0, 0, 0, 1].forEach((v, i) => r.trekk(i, { har: v, s: t }));
  assert.deepEqual([sp().fase, somJson(sp().historie), sp().liv[3], sp().spilt], ["fortell", { i: 3 }, 4, 3]);
  assert.equal(a.def.nett.skjerm(a.S), "n-fortell");
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 2, "the leader decides about the story");
  const bestemmer = c.def.skjermer["n-fortell"].vis(c.S);
  assert.match(bestemmer, /Spiller 4 – fortell!/);
  assert.match(bestemmer, /data-h="n-god" data-v="0">Videre<[^]*data-h="n-god" data-v="1">God historie! \+1 liv</);
  const forteller = d.def.skjermer["n-fortell"].vis(d.S);
  assert.match(forteller, /Spiller 3 avgjør om historien gir livet tilbake\.[^]*class="lenke" data-h="n-god" data-v="0">Pass</);
  assert.doesNotMatch(forteller, /data-v="1"/, "the storyteller cannot give the life back");
  const annen = a.def.skjermer["n-fortell"].vis(a.S);
  assert.match(annen, /Spiller 3 avgjør om historien gir livet tilbake\./, "«En av de andre avgjør» – and that one is named");
  assert.doesNotMatch(annen, /data-h="n-god"|data-h="n-uten"/, "no way on at once for the others");
  a.klokke.tick(20000);
  assert.match(a.def.skjermer["n-fortell"].vis(a.S), /class="lenke" data-h="n-uten">Gå videre uten Spiller 3</);
  assert.doesNotMatch(a.def.skjermer["n-fortell"].vis(a.S), /data-h="n-god"/);
  d.klokke.tick(20000);
  assert.doesNotMatch(d.def.skjermer["n-fortell"].vis(d.S), /data-h="n-uten"/, "the storyteller passes – it does not skip");
  t = sp().steg;
  const midt = somJson(sp());
  r.trekk(0, { god: 1, s: t }); // not the one who decides
  r.trekk(0, { god: 0, s: t }); // … nor «Videre» from someone else
  r.trekk(3, { god: 1, s: t }); // the storyteller
  r.trekk(2, { uten: t }); // the one who decides cannot skip itself
  r.trekk(3, { uten: t }); // nor can the storyteller
  r.trekk(0, { uten: t - 1 });
  r.trekk(2, { god: 2, s: t });
  r.trekk(2, { god: 1, s: t - 1 });
  r.trekk(2, { god: 1 });
  r.trekk(0, { har: 1, s: t });
  r.trekk(2, { neste: t });
  assert.deepEqual(somJson(sp()), midt);
  r.trekk(2, { god: 1, s: t });
  assert.deepEqual([sp().fase, sp().liv[3], sp().historier[3], sp().siste.tilbake], ["vist", 5, 1, 3]);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /Spiller 4 fikk livet tilbake/);
  r.trekk(2, { god: 1, s: t }); // twice
  assert.equal(sp().liv[3], 5);
  r.trekk(2, { neste: sp().steg });

  // The leader is the one alone: the next seat decides. The storyteller passes.
  assert.equal(sp().leder, 3);
  t = sp().steg;
  [0, 0, 0, 1].forEach((v, i) => r.trekk(i, { har: v, s: t }));
  assert.equal(sp().fase, "fortell");
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 0);
  assert.match(a.def.skjermer["n-fortell"].vis(a.S), /data-h="n-god" data-v="1"/);
  r.trekk(3, { god: 0, s: sp().steg });
  assert.deepEqual([sp().fase, sp().liv[3], sp().siste.tilbake], ["vist", 4, -1]);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /Spiller 4 mistet et liv/);
  r.trekk(3, { neste: sp().steg });

  // On: seat 0 has done everything. Its last life goes on a card it is alone on – the story could
  // still save it, but this one does not. The first one out ends the game.
  for (let n = 0; n < 60 && sp().liv[0] > 0 && !sp().ferdig; n++) {
    const x = sp();
    if (x.fase === "svar") for (let i = 0; i < 4; i++) r.trekk(i, { har: i === 0 ? 1 : 0, s: x.steg });
    else if (x.fase === "fortell" && x.liv[0] > 0) r.trekk(a.def.nett.tur(a.S), { god: 0, s: x.steg });
    else if (x.fase === "vist") r.trekk(x.leder, { neste: x.steg });
    else break;
  }
  assert.deepEqual([sp().fase, sp().liv[0], somJson(sp().historie)], ["fortell", 0, { i: 0 }]);
  assert.match(a.def.skjermer["n-fortell"].vis(a.S), /Alene om det – og tom for liv!/);
  assert.ok(!sp().slutt);
  r.trekk(0, { god: 0, s: sp().steg });
  assert.deepEqual([sp().fase, sp().slutt, somJson(sp().erfarne), somJson(sp().siste.ute), sp().uteNr[0]], ["vist", true, [0], [0], sp().nr]);
  const ute = b.def.skjermer["n-vist"].vis(b.S);
  assert.match(ute, /Første tom for liv[^]*Spiller 1[^]*Ute![^]*Dermed er spillet over\. Hvem er uskyldigst\?/);
  assert.match(r.tlf[sp().leder].def.skjermer["n-vist"].vis(r.tlf[sp().leder].S), /data-h="n-neste"[^>]*>Til kåringen/);
  assert.doesNotMatch(r.tlf[sp().leder].def.skjermer["n-vist"].vis(r.tlf[sp().leder].S), /n-slutt/);
  r.trekk(1, { neste: sp().steg });
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.equal(sp().fase, "ferdig");
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  const etter = somJson(sp());
  r.trekk(1, { har: 1, s: sp().steg }); // after the end
  r.trekk(1, { neste: sp().steg });
  assert.deepEqual(somJson(sp()), etter);
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /data-h="nett-ny"/, "«Ny kamp» from the kit");
  assert.doesNotMatch(slutt, /data-h="igjen"|flere-spill|data-h="del"/, "not the one-phone end: no «Spill igjen», no other games, no sharing of the others' nicknames");
  assert.match(slutt, /Uskyldigst|Delt seier/);
  assert.match(slutt, /Mest erfaren[^]*?Spiller 1/);
  assert.match(slutt, /Beste forteller[^]*?Spiller 4/);
  assert.match(slutt, /Tom for liv/);
  likt(a, b);
  likt(a, c);
  likt(a, d);
  likt(a, r.sen(2));

  // «Ny kamp»: the next seat leads, another seed gives other cards; a room without a setup plays
  // the default packs and the game's own rule for its size; nonsense in the setup is not trusted.
  assert.equal(rom("sladrehanken", 4, {}, 20261115, 2).tlf[0].S.spill.leder, 1);
  const STANDARD = a.window.RUSJ_DATA.kort.pakker.filter((x) => !x.voksen && x.id !== "jul" && x.id !== "ungdom").map((x) => x.id);
  const std = rom("sladrehanken", 2, {}).tlf[0].S.spill;
  assert.deepEqual([somJson(std.pakker), std.regel, std.antall], [STANDARD, "siste", 2]);
  assert.equal(rom("sladrehanken", 5, {}).tlf[0].S.spill.regel, "forste", "five or more: the first one out ends it");
  assert.equal(rom("sladrehanken", 5, { regel: "siste" }).tlf[0].S.spill.regel, "siste");
  assert.notDeepEqual(somJson(rom("sladrehanken", 2, {}, 7).tlf[0].S.spill.stokk), somJson(std.stokk));
  assert.deepEqual(somJson(rom("sladrehanken", 2, {}).tlf[1].S.spill.stokk), somJson(std.stokk), "the same seed: the same cards in the same order");
  const rart = rom("sladrehanken", 3, { pakker: ["finnes-ikke", 7, null], regel: "alltid", modus: "kort" }).tlf[0].S.spill;
  assert.deepEqual([somJson(rart.pakker), rart.regel, rart.modus, rart.egen], [STANDARD, "siste", "nett", false]);
  assert.deepEqual(somJson(rom("sladrehanken", 3, { pakker: "fest" }).tlf[0].S.spill.pakker), STANDARD);
});

test("Sladrehanken: the page of another phone is the same whatever a player answers – no answer on screen, in the markup or in the title before the result", () => {
  // Two rooms with the same seed: A has done it in one and never has in the other.
  const rom1 = rom("sladrehanken", 4, { regel: "forste" });
  const rom2 = rom("sladrehanken", 4, { regel: "forste" });
  const side = (p) => [p.def.skjermer[p.def.nett.skjerm(p.S)].vis(p.S), p.def.nett.tur(p.S), p.def.skjermer["n-svar"].tittel(p.S)];
  const s = rom1.tlf[0].S.spill.steg;
  rom1.trekk(0, { har: 1, s });
  rom2.trekk(0, { har: 0, s });
  for (const i of [1, 2, 3]) assert.deepEqual(side(rom1.tlf[i]), side(rom2.tlf[i]), `seat ${i} while it answers`);
  assert.match(side(rom1.tlf[1])[0], /1 av 4 har svart/);
  assert.doesNotMatch(side(rom1.tlf[1])[0], /aria-pressed="true"/, "nothing is marked on a phone that has not tapped");
  // … and when B has answered and waits with A: who has answered, never what.
  rom1.trekk(1, { har: 1, s });
  rom2.trekk(1, { har: 1, s });
  for (const i of [1, 2, 3]) assert.deepEqual(side(rom1.tlf[i]), side(rom2.tlf[i]), `seat ${i} while B waits`);
  const venter = side(rom1.tlf[1])[0];
  assert.match(venter, /<li class="med">[^]*?Spiller 1<\/b><span>har svart<\/span>/);
  assert.match(venter, /<li class="av">[^]*?Spiller 3<\/b><span>svarer …<\/span>/);
  assert.doesNotMatch(venter, /data-h="n-merk"/, "B has answered: no answers to tap");
  // A's own phone shows A's own answer, and only that one.
  assert.match(side(rom1.tlf[0])[0], /Du har svart:<?[^]*?<b>Jeg har<\/b>/);
  assert.match(side(rom2.tlf[0])[0], /Du har svart:<?[^]*?<b>Jeg har aldri<\/b>/);
  // When everyone has answered the two rooms differ, as they should.
  for (const x of [rom1, rom2]) for (const i of [2, 3]) x.trekk(i, { har: 0, s });
  assert.notDeepEqual(side(rom1.tlf[1]), side(rom2.tlf[1]));
});

test("Sladrehanken: nobody is waited for for ever – the answers can be shown without those who never answer; a seat that leaves is not waited for or ranked; out of lives means watching; a card that would knock everyone out does not count", () => {
  const r = medSkjerm(rom("sladrehanken", 5, { regel: "siste" }));
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;

  // Card 1, seat 0 leads. Showing the answers without the missing ones: two answers are needed,
  // from a seat that has answered – the leader, or anyone when the leader is one of the missing.
  let s = sp().steg;
  r.trekk(0, { har: 1, s });
  r.trekk(0, { lukk: s }); // one answer is not enough
  assert.doesNotMatch(a.def.skjermer["n-svar"].vis(a.S), /n-lukk/);
  r.trekk(1, { har: 1, s });
  r.trekk(2, { lukk: s }); // has not answered itself
  r.trekk(1, { lukk: s }); // the leader has answered: the leader decides
  r.trekk(0, { lukk: s + 1 }); // another step
  assert.equal(sp().fase, "svar");
  assert.doesNotMatch(a.def.skjermer["n-svar"].vis(a.S), /n-lukk/, "not before the wait");
  a.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(a.def.skjermer["n-svar"].vis(a.S), /data-h="n-lukk">Gå videre uten de som mangler</);
  assert.doesNotMatch(b.def.skjermer["n-svar"].vis(b.S), /n-lukk/);
  r.trekk(0, { lukk: s });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste.svar), [1, 1, null, null, null]);
  // Those who did not answer lose nothing.
  assert.deepEqual(somJson(sp().liv), [4, 4, 5, 5, 5]);
  assert.equal((c.def.skjermer["n-vist"].vis(c.S).match(/Svarte ikke/g) || []).length, 3);
  r.trekk(3, { har: 1, s }); // too late
  r.trekk(0, { neste: sp().steg });

  // Card 2, seat 1 leads and is away: someone who has answered goes on without it.
  s = sp().steg;
  assert.equal(sp().leder, 1);
  r.trekk(2, { har: 1, s });
  r.trekk(3, { har: 1, s });
  r.trekk(0, { lukk: s }); // has not answered
  assert.doesNotMatch(c.def.skjermer["n-svar"].vis(c.S), /n-lukk/, "not before the wait");
  c.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(c.def.skjermer["n-svar"].vis(c.S), /data-h="n-lukk"/);
  r.trekk(3, { lukk: s });
  assert.deepEqual([sp().fase, somJson(sp().liv)], ["vist", [4, 4, 4, 4, 5]]);
  // … and from the result too: the leader has not come back.
  r.trekk(0, { neste: sp().steg });

  // Card 3, seat 2 leads. Seat 4 leaves while the others answer: its answer is not counted.
  s = sp().steg;
  assert.equal(sp().leder, 2);
  r.trekk(4, { har: 1, s });
  r.trekk(0, { har: 1, s });
  r.borte(4);
  assert.deepEqual(somJson(sp().borte), [4]);
  assert.deepEqual(somJson(sp().svar), [1, null, null, null, null]);
  assert.equal(sp().fase, "svar");
  assert.match(a.def.skjermer["n-svar"].vis(a.S), /1 av 4 har svart/);
  assert.doesNotMatch(a.def.skjermer["n-svar"].vis(a.S), /Spiller 5/, "the seat that left is not in the list");
  r.borte(4); // twice
  r.trekk(4, { har: 0, s }); // from the seat that left
  r.trekk(4, { lukk: s });
  assert.deepEqual(somJson(sp().svar), [1, null, null, null, null]);
  r.trekk(1, { har: 0, s });
  r.trekk(2, { har: 0, s });
  assert.equal(sp().fase, "svar");
  // The last one missing leaves: the others are not left waiting. Seat 0 is alone: the story.
  r.borte(3);
  assert.deepEqual([sp().fase, somJson(sp().historie), sp().liv[0]], ["fortell", { i: 0 }, 3]);
  assert.equal(a.def.nett.tur(a.S), 2);
  // The one who decides leaves: the next seat in the room decides instead.
  r.borte(2);
  assert.deepEqual([sp().fase, sp().ferdig], ["fortell", false]);
  assert.equal(a.def.nett.tur(a.S), 1);
  assert.match(b.def.skjermer["n-fortell"].vis(b.S), /data-h="n-god" data-v="1"/);
  r.trekk(1, { god: 1, s: sp().steg });
  assert.deepEqual([sp().fase, sp().liv[0], sp().siste.tilbake], ["vist", 4, 0]);
  assert.ok(!sp().slutt, "two with lives are left: the game goes on");
  r.trekk(1, { neste: sp().steg });
  assert.deepEqual([sp().fase, sp().nr, sp().leder], ["svar", 4, 0]);

  // Two in: the one who has answered may go on alone – and, alone in having done it, pass.
  s = sp().steg;
  r.trekk(1, { lukk: s }); // has not answered
  r.trekk(0, { har: 1, s });
  assert.doesNotMatch(a.def.skjermer["n-svar"].vis(a.S), /n-lukk/, "not before the wait");
  a.klokke.tick(20000); // (the round can be closed after 20 s on this phone)
  assert.match(a.def.skjermer["n-svar"].vis(a.S), /data-h="n-lukk">Gå videre uten Spiller 2</);
  r.trekk(0, { lukk: s });
  assert.deepEqual([sp().fase, somJson(sp().historie)], ["fortell", { i: 0 }]);
  assert.equal(a.def.nett.tur(a.S), 1, "the leader tells the story: the other one decides");
  assert.match(a.def.skjermer["n-fortell"].vis(a.S), /data-h="n-god" data-v="0">Pass</);
  r.trekk(0, { god: 0, s: sp().steg });
  assert.deepEqual([sp().fase, sp().liv[0]], ["vist", 3]);

  // One of the two leaves: one alone cannot play. (The room ends the match itself before this;
  // the rules agree.)
  r.borte(1);
  assert.ok(sp().ferdig);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.doesNotMatch(a.def.skjermer.slutt.vis(a.S), /Spiller [2-5]/, "those who left are not ranked");
  for (const p of r.tlf) likt(a, p);
  likt(a, r.sen(1));

  // The storyteller leaves: nobody to tell the story, the result is shown.
  const r1 = medSkjerm(rom("sladrehanken", 3, { regel: "siste" }));
  const sp1 = () => r1.tlf[1].S.spill;
  [1, 0, 0].forEach((v, i) => r1.trekk(i, { har: v, s: sp1().steg }));
  assert.equal(sp1().fase, "fortell");
  r1.borte(0);
  assert.deepEqual([sp1().fase, sp1().leder, sp1().slutt, sp1().ferdig], ["vist", 1, false, false]);
  r1.trekk(1, { neste: sp1().steg });
  assert.deepEqual([sp1().fase, sp1().leder], ["svar", 1]);
  likt(r1.tlf[1], r1.sen(2));

  // «Én står igjen» with four: out of lives means out – that phone watches, is not asked and not
  // waited for, and the game goes on until one has lives left.
  const r2 = medSkjerm(rom("sladrehanken", 4, { regel: "siste" }));
  const [a2, , , d2] = r2.tlf;
  const sp2 = () => d2.S.spill;
  const kort = (svar) => {
    const steg = sp2().steg;
    svar.forEach((v, i) => v != null && r2.trekk(i, { har: v, s: steg }));
  };
  const videre = () => r2.trekk(sp2().leder, { neste: sp2().steg });
  for (let n = 0; n < 4; n++) {
    kort([1, 1, 0, 0]);
    videre();
  }
  assert.deepEqual(somJson(sp2().liv), [1, 1, 5, 5]);
  kort([1, 0, 1, 0]);
  assert.deepEqual([sp2().fase, somJson(sp2().liv), somJson(sp2().siste.ute), sp2().slutt, sp2().uteNr[0]], ["vist", [0, 1, 4, 5], [0], false, 5]);
  const utePa = d2.def.skjermer["n-vist"].vis(d2.S);
  assert.match(utePa, /Avslørt og ute[^]*Spiller 1[^]*Ute!/);
  assert.doesNotMatch(utePa, /Dermed er spillet over|Bare én er igjen/);
  assert.match(a2.def.skjermer["n-vist"].vis(a2.S), /Neste kort|Gå videre uten/);
  r2.trekk(0, { neste: sp2().steg }); // the one who is out may still move the game on
  assert.deepEqual([sp2().fase, sp2().nr, sp2().leder], ["svar", 6, 1]);
  const ser = a2.def.skjermer["n-svar"].vis(a2.S);
  assert.match(ser, /Du er tom for liv\. Følg med videre!/);
  assert.doesNotMatch(ser, /data-h="n-merk"|data-nett-valg|data-nett-sendt/);
  assert.match(ser, /0 av 3 har svart/);
  assert.notEqual(a2.def.nett.tur(a2.S), 0);
  r2.trekk(0, { har: 1, s: sp2().steg }); // not asked
  assert.equal(sp2().svar[0], null);
  // Seat 1 is on its last life and alone: a good story saves it.
  kort([null, 1, 0, 0]);
  assert.deepEqual([sp2().fase, sp2().liv[1]], ["fortell", 0]);
  r2.trekk(d2.def.nett.tur(d2.S), { god: 1, s: sp2().steg });
  assert.deepEqual([sp2().fase, sp2().liv[1], sp2().uteNr[1], somJson(sp2().siste.ute)], ["vist", 1, 0, []]);
  videre();
  // Card 7: the lead never lands on the seat that is out.
  kort([null, 0, 0, 0]);
  videre();
  kort([null, 0, 0, 0]);
  videre();
  assert.deepEqual([sp2().nr, sp2().leder], [9, 1], "seat 0 would lead card 9: the next one with lives does");
  // Two go out on the same card and one is left: the game is over.
  for (let n = 0; n < 3; n++) {
    kort([null, 0, 1, 0]);
    if (sp2().fase === "fortell") r2.trekk(d2.def.nett.tur(d2.S), { god: 0, s: sp2().steg });
    videre();
  }
  assert.deepEqual(somJson(sp2().liv), [0, 1, 1, 5]);
  kort([null, 1, 1, 0]);
  assert.deepEqual([sp2().fase, somJson(sp2().siste.ute), sp2().slutt], ["vist", [1, 2], true]);
  assert.match(d2.def.skjermer["n-vist"].vis(d2.S), /Avslørt og ute – alle sammen[^]*Bare én er igjen …[^]*Til kåringen/);
  videre();
  assert.ok(sp2().ferdig);
  assert.match(d2.def.skjermer.slutt.vis(d2.S), /Spiller 4 vinner!/);
  assert.match(d2.def.skjermer.slutt.vis(d2.S), /Ute på kort 5/);
  for (const p of r2.tlf) likt(d2, p);

  // Everyone left on their last life, and everyone has done it: the card does not count.
  const r3 = medSkjerm(rom("sladrehanken", 2, { regel: "siste" }));
  const sp3 = () => r3.tlf[0].S.spill;
  for (let n = 0; n < 4; n++) {
    for (const i of [0, 1]) r3.trekk(i, { har: 1, s: sp3().steg });
    r3.trekk(sp3().leder, { neste: sp3().steg });
  }
  assert.deepEqual([somJson(sp3().liv), sp3().spilt], [[1, 1], 4]);
  for (const i of [0, 1]) r3.trekk(i, { har: 1, s: sp3().steg });
  assert.deepEqual([sp3().fase, sp3().siste.teller, somJson(sp3().liv), sp3().spilt, sp3().slutt], ["vist", false, [1, 1], 4, false]);
  assert.match(r3.tlf[1].def.skjermer["n-vist"].vis(r3.tlf[1].S), /Alle ville røket ut samtidig – kortet teller ikke!/);
  r3.trekk(sp3().leder, { neste: sp3().steg });
  assert.deepEqual([sp3().fase, sp3().nr], ["svar", 6]);
  // One of them leaves with a third still watching … there is no third here: the match is over.
  r3.borte(0);
  assert.ok(sp3().ferdig);

  // In the room but alone with lives: the game is over although two phones are left.
  const r4 = medSkjerm(rom("sladrehanken", 3, { regel: "siste" }));
  const sp4 = () => r4.tlf[0].S.spill;
  for (let n = 0; n < 5; n++) {
    [1, n < 2 ? 1 : 0, 0].forEach((v, i) => r4.trekk(i, { har: v, s: sp4().steg }));
    if (sp4().fase === "fortell") r4.trekk(r4.tlf[0].def.nett.tur(r4.tlf[0].S), { god: 0, s: sp4().steg });
    r4.trekk(sp4().leder, { neste: sp4().steg });
  }
  assert.deepEqual([somJson(sp4().liv), sp4().fase, sp4().ferdig], [[0, 3, 5], "svar", false]);
  r4.borte(2);
  assert.ok(sp4().ferdig, "seat 1 is the only one with lives: «Kåringen»");
  assert.match(r4.tlf[0].def.skjermer.slutt.vis(r4.tlf[0].S), /Spiller 2 vinner!/);
  likt(r4.tlf[0], r4.tlf[1]);

  // Nobody has ever done anything: the match stops by itself well before the room's list of
  // 2000 moves is full.
  const r5 = medSkjerm(rom("sladrehanken", 2, { regel: "siste" }));
  const sp5 = () => r5.tlf[0].S.spill;
  for (let n = 0; n < 2000 && !sp5().ferdig; n++) {
    const x = sp5();
    if (x.fase === "vist") r5.trekk(x.leder, { neste: x.steg });
    else for (const i of [0, 1]) r5.trekk(i, { har: 0, s: x.steg });
  }
  assert.ok(sp5().ferdig);
  assert.ok(r5.logg.length > 1700 && r5.logg.length < 1750, `${r5.logg.length} moves`);
  assert.deepEqual(somJson(sp5().liv), [5, 5]);
  assert.match(r5.tlf[1].def.skjermer.slutt.vis(r5.tlf[1].S), /data-h="nett-ny"/);
  likt(r5.tlf[0], r5.tlf[1]);
});

test("Sladrehanken: two answers sent on the same move number – the one the room turned down goes again by itself and is counted once, the screen says «sender» until it is in the room's list and offers nothing to tap; a copy the room dropped goes again after a quiet while; a reload replays without sounds", async () => {
  const OPPSETT = { regel: "forste" };
  const r = rom("sladrehanken", 3, OPPSETT);
  const sp = () => r.tlf[2].S.spill;
  const a = stemTelefon("sladrehanken", r, 0, { antall: 3, oppsett: OPPSETT });
  const b = stemTelefon("sladrehanken", r, 1, { antall: 3, oppsett: OPPSETT });
  const c = stemTelefon("sladrehanken", r, 2, { antall: 3, oppsett: OPPSETT });
  const s = sp().steg;
  assert.equal(a.S.skjerm, "n-svar");

  // A tap on an answer marks it on this phone and sends nothing; then the button can be pressed.
  assert.match(a.html, /id="sladre-send"[^>]*disabled/);
  assert.doesNotMatch(a.html, /aria-pressed="true"/);
  a.trykk("n-merk", 1);
  assert.match(a.html, /data-h="n-merk" data-v="1" aria-pressed="true"/);
  assert.match(a.html, /data-h="n-merk" data-v="0" aria-pressed="false"/);
  assert.match(a.html, /id="sladre-send">Send svaret</);
  assert.equal(a.linje.sendt.length, 0);
  a.trykk("n-merk", 7); // no such answer
  a.trykk("n-send");
  b.trykk("n-merk", 1);
  b.trykk("n-send");
  // Both went with the same place in the room's list.
  assert.deepEqual(a.linje.sendt, [{ har: 1, s }]);
  assert.deepEqual(b.linje.sendt, [{ har: 1, s }]);
  for (const p of [a, b]) {
    assert.match(p.html, /Sender svaret ditt …/, "on its way: the phone says so");
    assert.doesNotMatch(p.html, /data-h="n-merk"|id="sladre-send"|Du har svart:|data-nett-sendt/, "no answers and no button that look untouched, and not «svart» yet");
  }
  a.trykk("n-send"); // a second tap while it is on its way
  a.trykk("n-merk", 0);
  assert.equal(a.linje.sendt.length, 1);

  // The room takes A's and turns B's down. A's comes to every phone: B's goes again, once.
  r.trekk(0, a.linje.sendt[0]);
  assert.match(a.html, /data-nett-sendt>✓ Du har svart: <b>Jeg har<\/b>/);
  assert.doesNotMatch(a.html, /Sender svaret ditt/);
  assert.deepEqual(b.linje.sendt, [{ har: 1, s }, { har: 1, s }]);
  assert.match(b.html, /Sender svaret ditt …/);
  // The room's «utdatert» for B's first one comes after that (the kit: nothing is on its way, the
  // screen again, etter): nothing more goes, since no move has been played since – and the screen
  // offers nothing to tap (a «Send på nytt» here would only send a copy too many).
  b.linje.paVei = false;
  b.R.vis();
  b.etter();
  b.etter();
  assert.equal(b.linje.sendt.length, 2);
  assert.match(b.html, /Sender svaret ditt …/);
  assert.doesNotMatch(b.html, /Send på nytt|data-h="n-send"|data-h="n-merk"/);
  b.trykk("n-send");
  assert.equal(b.linje.sendt.length, 2);
  assert.equal(sp().svar[1], null);
  b.linje.paVei = true; // (the second one is in fact still on its way)
  r.trekk(1, b.linje.sendt[1]);
  assert.match(b.html, /✓ Du har svart:/);
  // Had the room taken both, the second copy counts for nothing.
  r.trekk(1, b.linje.sendt[0]);
  assert.deepEqual(somJson(sp().svar), [1, 1, null]);
  b.etter();
  assert.equal(b.linje.sendt.length, 2);

  // C has no line when it presses: it owes its answer, says so, and sends it when the line is back.
  c.linje.oppe = false;
  c.trykk("n-merk", 0);
  c.trykk("n-send");
  assert.equal(c.linje.sendt.length, 0);
  assert.match(c.html, /Svaret ditt sendes så snart mobilen er på nett igjen\./);
  assert.doesNotMatch(c.html, /Send på nytt|data-h="n-merk"/);
  c.etter();
  assert.equal(c.linje.sendt.length, 0);
  c.linje.oppe = true;
  c.etter(); // (the kit: the line is back and the room's list has nothing new)
  assert.deepEqual(c.linje.sendt, [{ har: 0, s }]);
  assert.equal(sp().fase, "svar");
  const lydFor = a.hendt.lyd;
  r.trekk(2, c.linje.sendt[0]);
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().liv), [4, 4, 5], "each life is taken once");
  for (const p of [a, b, c]) {
    assert.equal(p.S.skjerm, "n-vist");
    assert.equal(p.hendt.gaTil.at(-1), "n-vist", "the result is a new screen");
    likt(p, r.tlf[2]);
  }
  assert.ok(a.hendt.lyd > lydFor && a.hendt.si > 0, "the result has its sound, and is read out");

  // The room dropped a message («fort»: the kit says nothing is on its way and draws, no etter):
  // the phone still owes and shows it, and after a quiet while (no move came in its place) the
  // answer goes again by itself – there is nothing to tap.
  r.trekk(0, { neste: sp().steg });
  const s2 = sp().steg;
  b.trykk("n-merk", 0);
  b.trykk("n-send");
  assert.equal(b.linje.sendt.length, 3);
  b.linje.paVei = false;
  b.R.vis();
  assert.match(b.html, /Sender svaret ditt …/);
  assert.doesNotMatch(b.html, /Send på nytt|data-h="n-send"/);
  b.trykk("n-send");
  b.klokke.tick(3999);
  assert.equal(b.linje.sendt.length, 3);
  b.klokke.tick(1);
  assert.deepEqual(b.linje.sendt.slice(2), [{ har: 0, s: s2 }, { har: 0, s: s2 }]);
  // The others' answers come in first (each one took the place B's was sent for; B leads the
  // card and is the first one missing, so B's goes again at once), and then the answers are shown
  // without B: B's late answer is for a step that is over, and B owes nothing more.
  r.trekk(0, { har: 1, s: s2 });
  r.trekk(2, { har: 1, s: s2 });
  assert.equal(b.linje.sendt.length, 6, "once more for each move that took its place");
  assert.equal(sp().leder, 1);
  r.trekk(0, { lukk: s2 }); // the leader is the one missing: A may show the answers
  assert.equal(sp().fase, "vist");
  r.trekk(1, b.linje.sendt[3]);
  assert.deepEqual([somJson(sp().siste.svar), somJson(sp().liv)], [[1, null, 1], [3, 4, 4]]);
  const sendt = b.linje.sendt.length;
  b.etter();
  b.klokke.tick(60000);
  assert.equal(b.linje.sendt.length, sendt, "the step is over: nothing is owed, now or later");

  // A reload in the middle of it all: the same screen and state, and nothing a live move does.
  const a2 = stemTelefon("sladrehanken", r, 0, { antall: 3, oppsett: OPPSETT });
  assert.equal(a2.S.skjerm, "n-vist");
  assert.equal(a2.html, a.html);
  likt(a2, a);
  assert.deepEqual([a2.hendt.lyd, a2.hendt.si, a2.hendt.konfetti, a2.hendt.gaTil.length, a2.linje.sendt.length], [0, 0, 0, 0, 0]);

  // The story on the phones: the one who decides taps, the others cannot give the life back.
  r.trekk(1, { neste: sp().steg });
  assert.equal(sp().leder, 2);
  const s3 = sp().steg;
  r.trekk(0, { har: 1, s: s3 });
  r.trekk(1, { har: 0, s: s3 });
  r.trekk(2, { har: 0, s: s3 });
  for (const p of [a, b, c, a2]) assert.equal(p.S.skjerm, "n-fortell");
  a.trykk("n-god", 1); // the storyteller
  b.trykk("n-god", 1); // not the one who decides
  assert.equal(a.linje.sendt.length + b.linje.sendt.length, 1 + sendt);
  c.trykk("n-god", 1);
  assert.deepEqual(c.linje.sendt.at(-1), { god: 1, s: sp().steg });
  r.trekk(2, c.linje.sendt.at(-1));
  for (const p of [a, b, c, a2]) assert.equal(p.S.skjerm, "n-vist");
  assert.equal(sp().liv[0], 3);
  const a3 = stemTelefon("sladrehanken", r, 0, { antall: 3, oppsett: OPPSETT });
  assert.equal(a3.html, a.html);
  assert.deepEqual([a3.hendt.lyd, a3.hendt.si, a3.hendt.gaTil.length], [0, 0, 0]);

  // To «Kåringen»: the leader asks first, then every phone goes there – with the fanfare once.
  await c.trykk("n-slutt");
  assert.deepEqual(c.linje.sendt.at(-1), { slutt: sp().steg });
  await a.trykk("n-slutt"); // not the leader: nothing
  assert.equal(a.linje.sendt.length, 1);
  const konfetti = b.hendt.konfetti;
  r.trekk(2, c.linje.sendt.at(-1));
  for (const p of [a, b, c, a2]) assert.equal(p.S.skjerm, "slutt");
  assert.equal(b.hendt.konfetti, konfetti + 1);
  b.R.gaTil("slutt"); // back on the screen
  assert.equal(b.hendt.konfetti, konfetti + 1, "the party is held once");
  const c2 = stemTelefon("sladrehanken", r, 2, { antall: 3, oppsett: OPPSETT });
  assert.equal(c2.S.skjerm, "slutt");
  assert.deepEqual([c2.hendt.lyd, c2.hendt.konfetti], [0, 0], "a reload on «Kåringen» is quiet");
  for (const p of [a, b, c, a2, a3, c2]) assert.deepEqual(p.hendt.statistikk, [], "the game counts nothing itself on the net (the kit counts the match)");
});

test("Sladrehanken: going on from a story without the one who decides is a move of its own – the others get the link only after 20 s on their screen, the decider and the storyteller cannot skip, and a decision that was on its way still counts after the skip", () => {
  const O = { regel: "siste" };
  const r = rom("sladrehanken", 4, O);
  const sp = () => r.tlf[2].S.spill;
  const a = stemTelefon("sladrehanken", r, 0, { antall: 4, oppsett: O });
  const b = stemTelefon("sladrehanken", r, 1, { antall: 4, oppsett: O });
  const d = stemTelefon("sladrehanken", r, 3, { antall: 4, oppsett: O });
  let t = sp().steg;
  [0, 0, 0, 1].forEach((v, i) => r.trekk(i, { har: v, s: t }));
  t = sp().steg;
  assert.deepEqual([sp().fase, somJson(sp().historie), sp().liv[3], a.def.nett.tur(a.S)], ["fortell", { i: 3 }, 4, 0], "A leads, so A decides");

  // B waits: «Spiller 1 avgjør …» and nothing to tap; a tap before the wait sends nothing.
  assert.match(b.html, /Spiller 1 avgjør om historien gir livet tilbake\./);
  assert.doesNotMatch(b.html, /data-h="n-uten"|data-h="n-god"/);
  b.trykk("n-uten");
  b.trykk("n-god", 0);
  b.klokke.tick(19999);
  b.trykk("n-uten");
  assert.equal(b.linje.sendt.length, 0, "never within the wait");
  b.klokke.tick(1);
  assert.match(b.html, /class="lenke" data-h="n-uten">Gå videre uten Spiller 1</, "drawn again when the wait is over");
  // The storyteller passes – a skip is not its to make; the one who decides never skips itself.
  d.klokke.tick(20000);
  assert.match(d.html, /data-h="n-god" data-v="0">Pass</);
  assert.doesNotMatch(d.html, /data-h="n-uten"/);
  d.trykk("n-uten");
  a.klokke.tick(20000);
  a.trykk("n-uten");
  assert.deepEqual([a.linje.sendt.length, d.linje.sendt.length], [0, 0]);
  // The rules: only from a third seat, and for this story.
  const midt = somJson(sp());
  r.trekk(0, { uten: t });
  r.trekk(3, { uten: t });
  r.trekk(1, { uten: t - 1 });
  r.trekk(1, { uten: "x" });
  assert.deepEqual(somJson(sp()), midt);

  // A gives the life back – and B skips at the same moment; the room puts B's first.
  a.trykk("n-god", 1);
  assert.deepEqual(a.linje.sendt, [{ god: 1, s: t }]);
  assert.match(a.html, /data-h="n-god" data-v="0" disabled[^]*data-h="n-god" data-v="1" disabled/, "on its way: nothing to tap twice");
  assert.match(a.html, /class="nett-vent sender" role="status">Sender avgjørelsen din …</, "… and the phone says it is on its way");
  a.trykk("n-god", 0);
  assert.equal(a.linje.sendt.length, 1);
  b.trykk("n-uten");
  assert.deepEqual(b.linje.sendt, [{ uten: t }]);
  r.trekk(1, b.linje.sendt[0]);
  assert.deepEqual([sp().fase, sp().liv[3], sp().siste.tilbake, sp().siste.uten.sete], ["vist", 4, -1, 0]);
  // A's decision was turned down (B's took its place): it goes again by itself, at once …
  assert.deepEqual(a.linje.sendt, [{ god: 1, s: t }, { god: 1, s: t }]);
  // … and while it may still come, the result has no way on: not for the leader (whose own
  // decision it is), and for the others only after the wait.
  assert.doesNotMatch(a.html, /data-h="n-neste"|data-h="n-slutt"/);
  assert.match(a.html, /class="nett-vent sender" role="status">Sender avgjørelsen din …</, "A's own phone: its decision is on its way");
  assert.doesNotMatch(a.html, /Spiller 1 avgjør/, "– not «Spiller 1 avgjør …» about itself");
  assert.match(b.html, /Spiller 1 avgjør om historien gir livet tilbake\./);
  assert.doesNotMatch(b.html, /data-h="n-neste"/);
  r.trekk(0, a.linje.sendt[1]);
  assert.deepEqual([sp().liv[3], sp().historier[3], sp().siste.tilbake, sp().siste.uten], [5, 1, 3, null], "the life comes back after all");
  assert.match(b.html, /Spiller 4 fikk livet tilbake/);
  assert.match(a.html, /class="knapp[^"]*" data-h="n-neste"/);
  r.trekk(0, { god: 1, s: t }); // a copy too many
  r.trekk(1, { god: 1, s: t }); // not the one who decides
  assert.deepEqual([sp().liv[3], sp().historier[3]], [5, 1]);
  a.klokke.tick(60000);
  assert.equal(a.linje.sendt.length, 2, "nothing is owed any more");
  for (const p of [a, b, d, r.sen(1)]) likt(p, r.tlf[2]);

  // The next story: the leader tells it, so the next seat decides and the leader's own button
  // waits too. Nothing comes from the one who decides: after the skip the leader goes on after
  // the wait, and a decision that comes after that is too late.
  r.trekk(0, { neste: sp().steg });
  assert.equal(sp().leder, 1);
  t = sp().steg;
  [0, 1, 0, 0].forEach((v, i) => r.trekk(i, { har: v, s: t }));
  t = sp().steg;
  assert.deepEqual([sp().fase, somJson(sp().historie), b.def.nett.tur(b.S)], ["fortell", { i: 1 }, 2]);
  d.klokke.tick(20000);
  d.trykk("n-uten");
  r.trekk(3, d.linje.sendt.at(-1));
  assert.deepEqual([sp().fase, sp().liv[1], sp().siste.uten.sete], ["vist", 4, 2]);
  assert.match(b.html, /Spiller 3 avgjør om historien gir livet tilbake\./);
  assert.doesNotMatch(b.html, /data-h="n-neste"/);
  b.trykk("n-neste");
  assert.equal(b.linje.sendt.length, 1, "the leader's tap before the wait sends nothing");
  b.klokke.tick(20000);
  assert.match(b.html, /class="knapp[^"]*" data-h="n-neste">Neste kort/);
  b.trykk("n-neste");
  assert.deepEqual(b.linje.sendt.at(-1), { neste: sp().steg });
  r.trekk(1, b.linje.sendt.at(-1));
  assert.equal(sp().fase, "svar");
  const naa = somJson(sp());
  r.trekk(2, { god: 1, s: t });
  assert.deepEqual(somJson(sp()), naa, "too late: the card is over");
});

test("Sladrehanken: the wait before skipping starts again for a new one who decides; and a decision that can no longer count is not waited for", () => {
  const O = { regel: "siste" };
  // A leads and decides, D tells the story. C has waited 20 s – then A leaves: B decides now, and
  // C must wait for B as long as it did for A.
  const r = rom("sladrehanken", 4, O);
  const sp = () => r.tlf[1].S.spill;
  const c = stemTelefon("sladrehanken", r, 2, { antall: 4, oppsett: O });
  let t = sp().steg;
  [0, 0, 0, 1].forEach((v, i) => r.trekk(i, { har: v, s: t }));
  assert.equal(r.tlf[1].def.nett.tur(r.tlf[1].S), 0);
  c.klokke.tick(20000);
  assert.match(c.html, /data-h="n-uten">Gå videre uten Spiller 1</);
  r.borte(0);
  assert.deepEqual([sp().fase, r.tlf[1].def.nett.tur(r.tlf[1].S)], ["fortell", 1]);
  assert.match(c.html, /Spiller 2 avgjør om historien gir livet tilbake\./);
  assert.doesNotMatch(c.html, /data-h="n-uten"/, "not at once for the new one");
  c.trykk("n-uten");
  c.klokke.tick(19999);
  assert.doesNotMatch(c.html, /data-h="n-uten"/);
  assert.equal(c.linje.sendt.length, 0);
  c.klokke.tick(1);
  assert.match(c.html, /data-h="n-uten">Gå videre uten Spiller 2</);

  // B leads and tells the story, C decides, D skips C – and then B, the storyteller, leaves: no
  // decision can give the life back any more, so nobody waits for one. C leads now (its own
  // decision would count for nothing) and goes on at once; D sees no «… avgjør».
  const r2 = rom("sladrehanken", 4, O, 20261115, 2);
  const sp2 = () => r2.tlf[0].S.spill;
  const d = stemTelefon("sladrehanken", r2, 3, { antall: 4, oppsett: O, kamp: 2 });
  const c2 = stemTelefon("sladrehanken", r2, 2, { antall: 4, oppsett: O, kamp: 2 });
  assert.equal(sp2().leder, 1);
  t = sp2().steg;
  [0, 1, 0, 0].forEach((v, i) => r2.trekk(i, { har: v, s: t }));
  assert.equal(r2.tlf[0].def.nett.tur(r2.tlf[0].S), 2);
  d.klokke.tick(20000);
  d.trykk("n-uten");
  r2.trekk(3, d.linje.sendt.at(-1));
  assert.equal(sp2().siste.uten.sete, 2);
  assert.match(d.html, /Spiller 3 avgjør om historien gir livet tilbake\./, "while B is there, the decision may still come");
  r2.borte(1);
  assert.deepEqual([sp2().fase, sp2().leder], ["vist", 2]);
  assert.doesNotMatch(d.html, /avgjør om historien/);
  assert.match(d.html, /Spiller 3 går videre når dere er klare\./);
  assert.match(c2.html, /class="knapp[^"]*" data-h="n-neste"/, "the new leader goes on at once");
  r2.trekk(2, { god: 1, s: t }); // (a decision that comes now gives nothing back)
  assert.equal(sp2().historier[1], 0);
});

test("Sladrehanken: a decision that comes after a skip gives the life back to a storyteller it had put out – in again, and the game is not over after all", () => {
  const O = { regel: "forste" };
  const r = rom("sladrehanken", 4, O);
  const sp = () => r.tlf[0].S.spill;
  // Four cards where C and D have done it: one life left each.
  for (let k = 0; k < 4; k++) {
    const s = sp().steg;
    [0, 0, 1, 1].forEach((v, i) => r.trekk(i, { har: v, s }));
    r.trekk(sp().leder, { neste: sp().steg });
  }
  assert.deepEqual(somJson(sp().liv), [5, 5, 1, 1]);
  const s = sp().steg;
  [0, 0, 0, 1].forEach((v, i) => r.trekk(i, { har: v, s }));
  const t = sp().steg;
  const hvem = r.tlf[0].def.nett.tur(r.tlf[0].S);
  assert.deepEqual([sp().fase, sp().liv[3], hvem], ["fortell", 0, 0]);
  r.trekk(1, { uten: t });
  assert.deepEqual([sp().fase, somJson(sp().siste.ute), somJson(sp().erfarne), sp().slutt], ["vist", [3], [3], true]);
  r.trekk(hvem, { god: 1, s: t });
  assert.deepEqual([sp().liv[3], sp().uteNr[3], somJson(sp().siste.ute), somJson(sp().sisteUte), somJson(sp().erfarne), sp().slutt, sp().siste.tilbake], [1, 0, [], [], [], false, 3]);
  const vist = r.tlf[2].def.skjermer["n-vist"].vis(r.tlf[2].S);
  assert.match(vist, /Spiller 4 fikk livet tilbake/);
  assert.doesNotMatch(vist, /Ute!|sladre-ute/);
  r.trekk(sp().leder, { neste: sp().steg });
  assert.deepEqual([sp().fase, sp().ferdig], ["svar", false]);
  likt(r.tlf[1], r.sen(1));
});

test("Sladrehanken: «Beste forteller» on the net is the best storyteller still in the room – it does not vanish when the one with the most stories has left", () => {
  const O = { regel: "siste" };
  const r = rom("sladrehanken", 4, O);
  const sp = () => r.tlf[0].S.spill;
  const historie = (i) => {
    const s = sp().steg;
    for (let k = 0; k < 4; k++) r.trekk(k, { har: k === i ? 1 : 0, s });
    r.trekk(r.tlf[0].def.nett.tur(r.tlf[0].S), { god: 1, s: sp().steg });
    r.trekk(sp().leder, { neste: sp().steg });
  };
  historie(3);
  historie(3);
  historie(1);
  assert.deepEqual(somJson(sp().historier), [0, 1, 0, 2]);
  r.borte(3);
  r.trekk(sp().leder, { har: 0, s: sp().steg });
  for (const i of [0, 1, 2]) if (sp().fase === "svar" && sp().svar[i] == null) r.trekk(i, { har: 0, s: sp().steg });
  assert.equal(sp().fase, "vist");
  r.trekk(sp().leder, { slutt: sp().steg });
  assert.ok(sp().ferdig);
  for (const p of r.tlf.slice(0, 3)) {
    const slutt = p.def.skjermer.slutt.vis(p.S);
    assert.match(slutt, /Beste forteller[^]*?Spiller 2/);
    assert.doesNotMatch(slutt, /Spiller 4/, "one who left is not crowned or ranked");
  }
});

test("Sladrehanken: the adult packs are behind the 18+ question – never into a room before the yes, and the waiting room says (18+); the room plays «Fem liv» with the rule «Gjør klart» shows", async () => {
  const p = telefon("sladrehanken", 0, { antall: 3 });
  const { R, def, S } = p;
  R.vis = () => {};
  R.statistikk = () => {};
  const spurt = [];
  R.bekreft = async (tittel) => {
    spurt.push(tittel);
    return spurt.length > 1; // «Nei» the first time, «Ja» the second
  };
  const velg = (id) => def.handlinger.pakke({ dataset: { v: id } }, null, S);
  assert.ok(!R.felles.over18);
  assert.equal(S.antall, 4);
  // A setup saved with adult packs on a phone that has not said yes: not kept, and not into a room.
  S.oppsett.pakker = ["familie", "fest", "russ"];
  assert.deepEqual(somJson(def.nett.oppsett(S)), { pakker: ["familie"], regel: "siste" });
  def.lastet(S);
  assert.deepEqual(somJson(S.oppsett.pakker), ["familie"]);
  await velg("fest"); // «Nei»
  assert.deepEqual(spurt, ["Er du 18 år eller eldre?"]);
  assert.deepEqual(somJson(def.nett.oppsett(S).pakker), ["familie"]);
  assert.ok(!R.felles.over18);
  await velg("fest"); // «Ja»: kept for the phone
  assert.equal(R.felles.over18, true);
  await velg("russ");
  assert.equal(spurt.length, 2, "asked once per phone");
  // «Spillet varer til …» as the setup screen shows it: the game's own rule for the group's size
  // until the host chooses; «Bare kort» is for one phone.
  S.antall = 6;
  assert.equal(def.nett.oppsett(S).regel, "forste");
  def.handlinger.regel({ dataset: { v: "siste" } }, null, S);
  assert.equal(def.nett.oppsett(S).regel, "siste");
  def.handlinger.regel({ dataset: { v: "forste" } }, null, S);
  S.oppsett.modus = "kort";
  const o = def.nett.oppsett(S);
  assert.deepEqual(somJson(o), { pakker: ["familie", "fest", "russ"], regel: "forste" });
  assert.ok(JSON.stringify(o).length < 512, "the setup fits in the room");
  assert.equal(def.nett.oppsettTekst(o), "Familie · Fest (18+) · Russ og skoletid (18+) · Varer til første er ute");
  assert.equal(def.nett.oppsettTekst({ pakker: ["barn"], regel: "siste" }), "Barn · Varer til én står igjen");
  assert.match(def.nett.oppsettTekst(null), /^Familie · Venner · /);
  assert.doesNotMatch(def.nett.oppsettTekst(null), /Varer til/);
  assert.doesNotMatch(def.nett.oppsettTekst({ pakker: ["familie", "venner", "jul"] }), /18\+/);
  // The room plays the host's packs – the adult one too, on every phone in it.
  const pakker = pakkeAv(p, "kort", "kort");
  const russ = rom("sladrehanken", 2, { pakker: ["russ"], regel: "forste" });
  for (const x of russ.tlf) assert.ok(x.S.spill.stokk.length >= 50 && x.S.spill.stokk.every((k) => pakker[k] === "russ"));
  // Every pack at once still fits in a setup.
  const alle = { pakker: p.window.RUSJ_DATA.kort.pakker.map((x) => x.id), regel: "forste" };
  assert.ok(new TextEncoder().encode(JSON.stringify(alle)).length < 512);
});
