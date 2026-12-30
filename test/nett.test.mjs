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
import { SPILL, FORTSETT, MAKS_BYTES, MAKS_OPPSETT_BYTES } from "../nett/src/oppsett.js";
import { lesMelding } from "../nett/src/protokoll.js";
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

// Games whose page already takes more seats than the rooms give: the page goes out first, the
// rooms follow a week or two later (a phone with the old page in its cache would take a seat it
// cannot play). Empty once the rooms have caught up.
const SIDEN_FORAN = {};

test("the games with \"nett\": true are exactly the rooms' games, with the same seats", () => {
  assert.deepEqual(PAANETT.sort(), Object.keys(SPILL).sort());
  for (const id of PAANETT) {
    const { def } = telefon(id, 0);
    assert.ok(def.nett, `${id} has no nett block`);
    assert.deepEqual([def.nett.min, def.nett.maks], id in SIDEN_FORAN ? [SPILL[id][0], SIDEN_FORAN[id]] : SPILL[id], id);
    for (const f of ["oppsett", "start", "trekk", "skjerm", "tur", "ferdig"]) assert.equal(typeof def.nett[f], "function", `${id}: nett.${f}`);
    // A play-on game (FORTSETT) must know how to take a seat out.
    if (FORTSETT.has(id)) assert.equal(typeof def.nett.borte, "function", `${id}: nett.borte`);
  }
});

// A phone with the whole kit and a fake line (WebSocket): what the room says goes to the kit
// itself, as on a real page. valg.lenke: the address's #nett=…; valg.navigator: more of navigator
// (a service worker); valg.tidtakere: the timers set (otherwise none run).
function medSokkel(id, sprak, valg = {}) {
  const lager = new Map();
  const sokler = [];
  class FalskWs {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sendt = [];
      this.lukket = false;
      sokler.push(this);
    }
    send(m) {
      this.sendt.push(m);
    }
    close() {
      this.lukket = true;
    }
  }
  let lastet = 0;
  const location = { protocol: "https:", origin: "https://rusj.no", pathname: `/${id}/`, hash: valg.lenke || "", search: "", href: `https://rusj.no/${id}/${valg.lenke || ""}`, reload: () => lastet++ };
  const window = { RUSJ_SPILL: { id, navn: id }, RUSJ_DATA: spillData(id), RUSJ_NETT: ADR, ...(sprak ? { RUSJ_SPRAK: sprak, RUSJ_TEKST: JSON.parse(readFileSync(join(ROT, "rusj/kit", `tekst.${sprak}.json`), "utf8")), RUSJ_TEKST_SPILL: JSON.parse(readFileSync(join(ROT, "rusj/spill", id, `tekst.${sprak}.json`), "utf8")) } : {}), RusjGjengen: { svg: () => "<svg></svg>", logo: () => "<svg></svg>", alle: ["luringen"] }, matchMedia: () => ({ matches: false }), addEventListener() {}, location };
  window.self = window;
  window.top = window;
  const kontekst = {
    window,
    localStorage: { getItem: (k) => (lager.has(k) ? lager.get(k) : null), setItem: (k, v) => lager.set(k, String(v)), removeItem: (k) => lager.delete(k) },
    navigator: { onLine: true, ...valg.navigator },
    document: { addEventListener() {}, documentElement: { setAttribute() {}, removeAttribute() {} }, querySelector: () => null, querySelectorAll: () => [] },
    crypto: globalThis.crypto,
    TextEncoder,
    location,
    history: { pushState() {}, replaceState() {}, state: null },
    console,
    setTimeout: valg.tidtakere ? (fn, ms) => valg.tidtakere.push({ fn, ms }) : () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    performance,
    WebSocket: FalskWs,
    fetch: async () => ({ ok: true, json: async () => ({ kode: "ABC234" }) }),
  };
  vm.createContext(kontekst);
  vm.runInContext(readFileSync(join(ROT, "rusj/kit/rusj.js"), "utf8"), kontekst);
  const R = window.Rusj;
  let def = null;
  R.start = (d) => (def = d);
  R._nettBytt = () => R.S;
  R.paNett = () => true;
  vm.runInContext(readFileSync(join(ROT, "rusj/kit/nett.js"), "utf8"), kontekst);
  Object.assign(R, { gaTil: (s) => (R.S.skjerm = s), vis() {}, ark() {}, lukkArk() {}, toast() {}, si() {}, vibrer() {}, statistikk() {} });
  R.S = { skjerm: "hjem" };
  if (spillJson(id).nettsvar) vm.runInContext(readFileSync(join(ROT, "rusj/kit/nettsvar.js"), "utf8"), kontekst);
  vm.runInContext(readFileSync(join(ROT, "rusj/spill", id, "spill.js"), "utf8"), kontekst);
  R.S = Object.assign({ skjerm: "hjem" }, def.tilstand());
  return { R, def, sokler, lastet: () => lastet, lager };
}

test("a page older than its room (more seats than it knows) does not play: «This room is newer than the page on your phone», and a button that reloads", async () => {
  // A room as the rooms give it, with maks seats, this phone in seat `du`.
  const rom = (id, maks, du, startet) => ({ h: "rom", spill: id, oppsett: {}, fro: 7, kamp: 1, min: 2, maks, startet, ferdig: false, seter: Array.from({ length: du + 1 }, (_, i) => ({ navn: "Testspiller " + "ABCDEFGH"[i] })), logg: [], du, token: "plass" + du });
  const inn = async (id, maks, du, startet = false, sprak) => {
    const t = medSokkel(id, sprak);
    await t.def.handlinger["nett-apne"]();
    await t.def.handlinger["nett-lag"]();
    const ws = t.sokler[0];
    ws.onopen();
    ws.onmessage({ data: JSON.stringify(rom(id, maks, du, startet)) });
    return { ...t, ws, html: () => t.def.skjermer.nett.vis(t.R.S) };
  };
  // Golfballen's page takes eight: a room of nine is too new for it – in the waiting room and in a
  // started match alike.
  for (const startet of [false, true]) {
    const t = await inn("golfballen", 9, 4, startet);
    assert.equal(t.R.S.skjerm, "nett");
    assert.match(t.html(), /Siden er for gammel[\s\S]*Rommet er nyere enn siden på mobilen din\. Last inn siden på nytt\./);
    assert.match(t.html(), /data-h="nett-last"/);
    assert.doesNotMatch(t.html(), /data-h="nett-igjen"/);
    assert.ok(t.ws.lukket, "the line is closed");
    assert.equal(t.R.S.spill && t.R.S.spill.modus === "nett" ? "spilte" : "nei", "nei", "the old page dealt a match");
    // The session stays: the reload comes back into the same seat.
    assert.match([...t.lager.values()].join(" "), /plass4/);
    await t.def.handlinger["nett-last"]();
    assert.equal(t.lastet(), 1, "no service worker: loaded at once");
  }
  // In the other editions too.
  assert.match((await inn("golfballen", 9, 1, false, "en")).html(), /This room is newer than the page on your phone\. Reload the page\.[\s\S]*Reload/);
  assert.match((await inn("golfballen", 9, 1, false, "da")).html(), /Rummet er nyere end siden på din mobil\. Genindlæs siden\.[\s\S]*Genindlæs/);
  // A room with as many seats as the page takes, or fewer (the rooms not caught up yet): no guard.
  for (const maks of [8, 4]) {
    const t = await inn("golfballen", maks, 1);
    assert.doesNotMatch(t.html(), /for gammel|nyere enn siden|nett-last/);
    assert.ok(!t.ws.lukket);
  }
  const s = await inn("golfballen", 8, 1, true);
  assert.equal(s.R.S.skjerm, "spill");
  assert.equal(s.R.S.spill.n, 2);
  // Another game: a two-seat room for chess is fine, a three-seat one is not.
  assert.doesNotMatch((await inn("sjakkhesten", 2, 1)).html(), /for gammel/);
  assert.match((await inn("sjakkhesten", 3, 1)).html(), /for gammel/);
});

test("«Last inn på nytt» asks the service worker for the new page and reloads once it has taken over (at most about 5 s), so the first tap brings the new page", async () => {
  // A service worker as the browser has it: update() finds a new worker (or not); the new one takes
  // over (controllerchange) when the test says so.
  const medSw = (nyFinnes) => {
    const lyttere = [];
    const reg = { installing: null, waiting: null, oppdatert: 0, update: async () => (reg.oppdatert++, nyFinnes && (reg.installing = {}), reg) };
    const tidtakere = [];
    const t = medSokkel("golfballen", undefined, { tidtakere, navigator: { serviceWorker: { getRegistration: async () => reg, addEventListener: (h, fn) => h === "controllerchange" && lyttere.push(fn) } } });
    return { t, reg, tidtakere, overtatt: () => lyttere.splice(0).forEach((fn) => fn()) };
  };
  const vent = () => new Promise((ok) => setImmediate(ok));
  // A new worker: no reload until it has taken over.
  const a = medSw(true);
  const ferdigA = a.t.def.handlinger["nett-last"]();
  await vent();
  assert.equal(a.reg.oppdatert, 1, "the worker was asked to look for a new page");
  assert.equal(a.t.lastet(), 0, "reloaded before the new worker took over");
  assert.ok(a.tidtakere.some((x) => x.ms === 5000), "no limit on the wait");
  a.overtatt();
  await ferdigA;
  assert.equal(a.t.lastet(), 1);
  // Nothing new to fetch: at once, without waiting.
  const b = medSw(false);
  await b.t.def.handlinger["nett-last"]();
  assert.equal(b.t.lastet(), 1);
  // A new worker that never takes over: after the time limit.
  const c = medSw(true);
  const ferdigC = c.t.def.handlinger["nett-last"]();
  await vent();
  assert.equal(c.t.lastet(), 0);
  c.tidtakere.find((x) => x.ms === 5000).fn();
  await ferdigC;
  assert.equal(c.t.lastet(), 1);
});

test("the kit tells the room the most seats its page can play (maks) in «lag» and «bli»; today's rooms read the message as before, well under the size limit", async () => {
  for (const [id, maks] of [["golfballen", 8], ["sjakkhesten", 2], ["pekefingeren", 20]]) {
    // The host makes the room.
    const v = medSokkel(id);
    await v.def.handlinger["nett-apne"]();
    await v.def.handlinger["nett-lag"]();
    v.sokler[0].onopen();
    const lag = JSON.parse(v.sokler[0].sendt[0]);
    assert.equal(lag.h, "lag");
    assert.equal(lag.maks, maks, id);
    // A friend joins from the link.
    const b = medSokkel(id, undefined, { lenke: "#nett=ABC234" });
    b.def.handlinger["nett-bli"]();
    b.sokler[0].onopen();
    const bli = JSON.parse(b.sokler[0].sendt[0]);
    assert.deepEqual([bli.h, bli.maks], ["bli", maks], id);
    for (const m of [lag, bli]) assert.deepEqual(lesMelding(JSON.stringify(m)).m, m);
  }
  // The biggest «lag» and «bli» a page can send – a setup at its limit, a nickname of 16 four-byte
  // signs, a token, the longest game name and the most seats – stay under the room's limit.
  const id = Object.keys(SPILL).sort((a, b) => b.length - a.length)[0];
  const oppsett = { x: "y".repeat(MAKS_OPPSETT_BYTES - 8) };
  const navn = "🦊".repeat(16);
  const storst = [
    { h: "lag", spill: id, oppsett, fro: 4294967295, navn, maks: 20 },
    { h: "bli", navn, token: "A".repeat(22), maks: 20 },
  ];
  for (const m of storst) {
    const tekst = JSON.stringify(m);
    assert.ok(new TextEncoder().encode(tekst).length < MAKS_BYTES, `${m.h}: ${tekst.length}`);
    assert.ok(lesMelding(tekst).m, m.h);
  }
});

test("every game's page takes at least the seats its rooms give, so the kit's «page too old» guard never stops a sound game", () => {
  for (const id of Object.keys(SPILL)) {
    const { def } = telefon(id, 0);
    assert.ok(Number.isInteger(def.nett.maks), `${id}: nett.maks`);
    assert.ok(def.nett.maks >= SPILL[id][1], `${id}: the page takes ${def.nett.maks}, the rooms give ${SPILL[id][1]}`);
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
const STEMMER = new Set(["pekefingeren", "vinglepetter", "sladrehanken", "lognhalsen"]);
// (Kunstneren's phones keep clocks too – the drawer's pace, waits, resends: never on the real one.)
const EGEN_KLOKKE = new Set([...STEMMER, "kunstneren", "bableren", "smilefjeset", "sfinksen", "globetrotteren"]);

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
  const klokke = valg.klokke || (EGEN_KLOKKE.has(id) ? new Klokke() : null);
  const location = { protocol: "https:", origin: "https://rusj.no", pathname: `/${id}/`, hash: "", search: "" };
  const window = {
    RUSJ_SPILL: { id, navn: id },
    RUSJ_DATA: spillData(id),
    ...(existsSync(join(ROT, "rusj/spill", id, "spill.json")) && spillJson(id).ordbank ? { RUSJ_ORD: ordbank() } : {}),
    RUSJ_NETT: valg.adresse === undefined ? ADR : valg.adresse,
    // Another edition (valg.sprak: "en" | "da"): the kit's R.sprak, and the game's own table.
    ...(valg.sprak ? { RUSJ_SPRAK: valg.sprak, RUSJ_TEKST_SPILL: JSON.parse(readFileSync(join(ROT, "rusj/spill", id, `tekst.${valg.sprak}.json`), "utf8")) } : {}),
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
  if (spillJson(id).nettsvar && R.nett) vm.runInContext(readFileSync(join(ROT, "rusj/kit/nettsvar.js"), "utf8"), kontekst);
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
// valg.sprak: the edition of the phones – one for all, or a list with one per seat (undefined: nb).
function rom(id, antall, oppsett, fro = 20261115, kamp = 1, valg = {}) {
  const for_ = (i) => ({ ...valg, sprak: Array.isArray(valg.sprak) ? valg.sprak[i] : valg.sprak, antall });
  const tlf = Array.from({ length: antall }, (_, i) => telefon(id, i, for_(i)));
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
      const p = telefon(id, meg, for_(meg));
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

// Locked before two decks came in: a room of two to four phones deals exactly as before from the
// room's seed, and the same list of moves plays the same match (a phone with the old code and one
// with the new agree).
test("Golfballen: two to four phones deal and play exactly as with one deck before", async () => {
  const { createHash } = await import("node:crypto");
  const avtrykk = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
  const { Mobil } = regler("golfballen", "Golfballen");
  const LAST = {};
  for (const n of [2, 3, 4])
    for (const v of ["seks", "fire"]) {
      const r = rom("golfballen", n, { var: v, hull: 5, toer: true, snu: v === "seks" });
      const a = r.tlf[0];
      const sp = () => a.S.spill;
      const delt = [somJson(sp().r)];
      let rnd = 5 + n;
      const tilf = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let steg = 0; steg < 6000 && !a.def.nett.ferdig(a.S); steg++) {
        const tur = a.def.nett.tur(a.S);
        if (tur == null) {
          r.trekk(0, { hull: sp().hullNr + 1 });
          delt.push(somJson(sp().r.rutenett));
          continue;
        }
        r.trekk(tur, golfTrekk(Mobil, sp(), tilf));
      }
      LAST[n + v] = [avtrykk(delt), avtrykk([sp().poeng, r.logg.length])];
    }
  assert.deepEqual(LAST, {
    "2seks": ["3381e2c7c068e4ed", "15f78764a326fc1e"],
    "2fire": ["926a3a3d7b49f0c8", "f45458156d217899"],
    "3seks": ["1036e22ccedb973c", "207990ceaa71f361"],
    "3fire": ["2811d6d7465d9cf8", "c616d497e1e61b26"],
    "4seks": ["7c2cb1108a79e2b1", "4dccd9b3b135c521"],
    "4fire": ["647489ca4706c6c6", "8eec92bc489afdaf"],
  });
});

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

test("Golfballen: eight phones – two decks, the same deal everywhere, whole holes played alike; one leaves and seven play on", () => {
  const { Mobil } = regler("golfballen", "Golfballen");
  for (const v of ["seks", "fire"]) {
    const r = rom("golfballen", 8, { var: v, hull: 5, toer: true, snu: v === "seks" });
    const a = r.tlf[0];
    const sp = () => a.S.spill;
    assert.equal(sp().n, 8);
    // 104 cards, every id once, the same deal on all eight phones.
    const alle = (x) => [].concat(...x.rutenett.map((g) => g.map((c) => c.k)), x.stokk, x.kast);
    assert.deepEqual(somJson(alle(sp().r)).sort((x, y) => x - y), Array.from({ length: 104 }, (_, i) => i));
    for (const p of r.tlf) assert.deepEqual(somJson(p.S.spill.r.rutenett), somJson(sp().r.rutenett));
    assert.equal(sp().r.stokk.length, 104 - 8 * (v === "fire" ? 4 : 6) - 1);
    let rnd = 3;
    const tilf = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    let hull = 1;
    let borte = false;
    for (let steg = 0; steg < 20000 && !a.def.nett.ferdig(a.S); steg++) {
      const tur = a.def.nett.tur(a.S);
      if (tur == null) {
        // Every hole: the eight phones agree, also a late one that replays the list.
        for (const p of r.tlf.slice(1)) likt(a, p);
        assert.ok(sp().r.resultat.length === 8 && sp().poeng.every((x) => x.length === hull));
        r.trekk(borte ? 0 : 7, { hull: ++hull });
        assert.equal(sp().r.stokk.length + sp().r.kast.length, 104 - 8 * (v === "fire" ? 4 : 6), "a new hole with two decks");
        continue;
      }
      if (borte) assert.notEqual(tur, 5, "the seat that left got a turn");
      if (!borte && hull === 2 && tur === 5) {
        r.borte(5);
        borte = true;
        continue;
      }
      const t = golfTrekk(Mobil, sp(), tilf);
      assert.ok(JSON.stringify(t).length <= 1024);
      const for_ = JSON.stringify(sp().r);
      r.trekk(tur, t);
      assert.notEqual(JSON.stringify(sp().r), for_, `the move ${JSON.stringify(t)} was refused`);
    }
    assert.ok(a.def.nett.ferdig(a.S), `${v}: the match did not end`);
    assert.ok(borte);
    assert.ok(sp().poeng.every((x) => x.length === 5));
    for (const p of r.tlf.slice(1)) likt(a, p);
    likt(a, r.sen(3));
    likt(a, r.sen(5));
    // Every move a turn-based one from the seat whose turn it is: never more than one at a time
    // from a phone, so eight phones keep far under the room's 20 messages per 10 s each.
    const perSete = Array(8).fill(0);
    for (const [s] of r.logg) perSete[s]++;
    assert.ok(perSete.every((x, s) => s === 5 || x > 0), "every seat played");
  }
});

test("Golfballen: eight phones – a draw pile that runs out is made from the discards alike on every phone (the room's seed)", () => {
  const r = rom("golfballen", 8, { var: "seks", hull: 1, toer: true, snu: false });
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  // Each turns two on the first turn, then everyone draws and throws: nothing leaves the
  // discards, and the pile runs dry.
  const pile = sp().r.stokk.length;
  assert.equal(pile, 55);
  let toppen = null;
  let stokket = false;
  for (let i = 0; i < pile + 8 && !stokket; i++) {
    const tur = sp().r.tur;
    if (sp().r.startSnudd[tur] < 2) r.trekk(tur, { start: [0, 1] });
    if (!sp().r.stokk.length) toppen = sp().r.kast.at(-1);
    r.trekk(tur, { trekk: 1 });
    if (toppen != null) {
      stokket = true;
      assert.ok(sp().r.logg.some((h) => h.type === "stokket"), "no reshuffle");
      assert.deepEqual(somJson(sp().r.kast), [toppen], "the top discard stays");
      assert.equal(sp().r.stokk.length, 104 - 48 - 1 - 1, "the rest of the discards are the new pile, less the card drawn");
    }
    r.trekk(tur, { kast: 1 });
  }
  assert.ok(stokket, "the pile never ran out");
  for (const p of r.tlf.slice(1)) likt(a, p);
  likt(a, r.sen(6));
  // A second match from another seed shuffles the discards differently.
  const r2 = rom("golfballen", 8, { var: "seks", hull: 1 }, 777);
  for (let i = 0; i < 60; i++) {
    const tur = r2.tlf[0].S.spill.r.tur;
    if (r2.tlf[0].S.spill.r.startSnudd[tur] < 2) r2.trekk(tur, { start: [0, 1] });
    r2.trekk(tur, { trekk: 1 });
    r2.trekk(tur, { kast: 1 });
  }
  assert.notDeepEqual(somJson(r2.tlf[0].S.spill.r.stokk), somJson(sp().r.stokk));
});

test("Golfballen: with five or more, a match that nears the room's 2000 moves goes to «Kåringen» at the next hole (from 1700); two to four play on as before", () => {
  const { Mobil } = regler("golfballen", "Golfballen");
  // One hole played, then the room's list filled with moves the game ignores (the hole is over)
  // until «Neste hull» comes as move number `nr`.
  const tilHull2 = (n, nr, sprak) => {
    const r = rom("golfballen", n, { var: "fire", hull: 9, toer: true }, 20261115, 1, sprak ? { sprak } : {});
    const a = r.tlf[0];
    const sp = () => a.S.spill;
    let rnd = 9;
    const tilf = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let steg = 0; steg < 5000 && sp().r.fase !== "ferdig"; steg++) r.trekk(sp().r.tur, golfTrekk(Mobil, sp(), tilf));
    assert.equal(sp().r.fase, "ferdig");
    assert.ok(r.logg.length < nr, `${r.logg.length} moves in the first hole`);
    while (r.logg.length < nr) r.trekk(r.logg.length % n, { x: 1 });
    r.trekk(1, { hull: 2 });
    return { r, a, sp };
  };
  for (const n of [5, 8]) {
    // Move 1700: the match is over after hole 1, on every phone and on a late one.
    const { r, a, sp } = tilHull2(n, 1700);
    assert.ok(sp().ferdig && sp().forLang === "etter", `${n}: the match went on`);
    assert.equal(sp().hullNr, 1);
    assert.ok(a.def.nett.ferdig(a.S));
    assert.equal(a.def.nett.skjerm(a.S), "slutt");
    assert.equal(a.def.nett.tur(a.S), null);
    for (const p of r.tlf.slice(1)) likt(a, p);
    likt(a, r.sen(n - 1));
    const html = a.def.skjermer.slutt.vis(a.S);
    assert.match(html, /Kampen ble for lang til å spilles på nett, så den sluttet etter dette hullet\./);
    assert.equal((html.match(/<li /g) || []).length, n, "everyone in the result");
    // Moves after that change nothing.
    const for_ = JSON.stringify(sp());
    r.trekk(2, { hull: 2 });
    r.trekk(sp().r.tur, { trekk: 1 });
    assert.equal(JSON.stringify(sp()), for_);
    // Move 1699: hole 2 is dealt as always.
    const f = tilHull2(n, 1699);
    assert.ok(!f.sp().ferdig && !f.sp().forLang && f.sp().hullNr === 2 && f.sp().r.fase !== "ferdig");
  }
  // Two to four: never stopped early (the same as phones with the old page).
  for (const n of [2, 4]) {
    const { sp } = tilHull2(n, 1900);
    assert.ok(!sp().ferdig && !sp().forLang && sp().hullNr === 2, `${n}: stopped`);
  }
  // The line in the other editions.
  assert.match(tilHull2(6, 1750, "en").a.def.skjermer.slutt.vis(tilHull2(6, 1750, "en").a.S), /The match got too long to play online, so it ended after this hole\./);
  assert.match(tilHull2(6, 1750, "da").a.def.skjermer.slutt.vis(tilHull2(6, 1750, "da").a.S), /Kampen blev for lang til at spille online, så den sluttede efter dette hul\./);
});

test("Golfballen: with five or more, from move 1990 the match stops at once – in the middle of a hole too, and that hole does not count – alike on every phone; two to four play on", () => {
  const { Mobil } = regler("golfballen", "Golfballen");
  // Hole 1 played, «Neste hull» as move 1600, a few moves of hole 2, then moves the game ignores
  // (from a seat not on turn) until move number `nr` – and then a legal move from the seat on turn.
  const midtI = (n, nr, sprak) => {
    const r = rom("golfballen", n, { var: "seks", hull: 9, toer: true, snu: false }, 20261115, 1, sprak ? { sprak } : {});
    const a = r.tlf[0];
    const sp = () => a.S.spill;
    let rnd = 11;
    const tilf = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let steg = 0; steg < 5000 && sp().r.fase !== "ferdig"; steg++) r.trekk(sp().r.tur, golfTrekk(Mobil, sp(), tilf));
    while (r.logg.length < 1600) r.trekk(r.logg.length % n, { x: 1 });
    r.trekk(0, { hull: 2 });
    for (let i = 0; i < 2 * n; i++) r.trekk(sp().r.tur, golfTrekk(Mobil, sp(), tilf));
    assert.ok(sp().hullNr === 2 && sp().r.fase === "spill");
    while (r.logg.length < nr) r.trekk((sp().r.tur + 1) % n, { trekk: 1 });
    const for_ = JSON.stringify(sp().r);
    r.trekk(sp().r.tur, golfTrekk(Mobil, sp(), tilf));
    return { r, a, sp, spilt: JSON.stringify(sp().r) !== for_ };
  };
  for (const n of [5, 8]) {
    // Move 1990, in the middle of hole 2: over, the hole does not count, the same everywhere.
    const { r, a, sp, spilt } = midtI(n, 1990);
    assert.ok(!spilt, `${n}: move 1990 was played`);
    assert.ok(sp().ferdig && sp().forLang === "midt", `${n}: not stopped`);
    assert.equal(sp().r.fase, "spill", "the hole was not played out");
    assert.ok(sp().poeng.every((x) => x.length === 1), "only hole 1 counts");
    assert.equal(a.def.nett.skjerm(a.S), "slutt");
    assert.equal(a.def.nett.tur(a.S), null);
    assert.ok(a.def.nett.ferdig(a.S));
    for (const p of r.tlf.slice(1)) likt(a, p);
    likt(a, r.sen(n - 1));
    likt(a, r.sen(2));
    const html = a.def.skjermer.slutt.vis(a.S);
    assert.match(html, /Kampen ble for lang til å spilles på nett, så den stoppet midt i et hull\. Det hullet teller ikke\./);
    assert.doesNotMatch(html, /sluttet etter dette hullet/);
    // Nothing after it changes anything.
    const ferdig = JSON.stringify(sp());
    r.trekk(sp().r.tur, { kast: 1 });
    r.trekk(1, { hull: 3 });
    assert.equal(JSON.stringify(sp()), ferdig);
    // Move 1989: played as always.
    const f = midtI(n, 1989);
    assert.ok(f.spilt && !f.sp().ferdig && !f.sp().forLang, `${n}: move 1989 was not played`);
  }
  // A seat leaving as move 1990 stops the match the same way.
  const b = midtI(6, 1989);
  b.r.borte(3);
  assert.ok(b.sp().ferdig && b.sp().forLang === "midt");
  likt(b.a, b.r.sen(0));
  // Two to four: on as before, also at move 1995.
  for (const n of [2, 4]) {
    const { sp, spilt } = midtI(n, 1995);
    assert.ok(spilt && !sp().ferdig && !sp().forLang, `${n}: stopped`);
  }
  // The line in the other editions.
  for (const [sprak, linje] of [["en", /The match got too long to play online, so it stopped in the middle of a hole\. That hole doesn(?:'|&#39;)t count\./], ["da", /Kampen blev for lang til at spille online, så den stoppede midt i et hul\. Det hul tæller ikke\./]]) {
    const x = midtI(5, 1990, sprak);
    assert.match(x.a.def.skjermer.slutt.vis(x.a.S), linje);
  }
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

// ---------- Hjerteknuseren (hearts for four: people first, the phone plays the other seats) ----------

// What every phone must agree on in Hjerteknuseren (what a phone has picked to pass is its own).
const hjFelt = (sp) => [sp.modus, sp.niva, sp.mal, sp.n, sp.borte, sp.runde, sp.poeng, sp.r, sp.lagt];
// The cards a page shows face up in the hand, and on the table.
const hjHand = (p) => [...p.def.skjermer.spill.vis(p.S).matchAll(/data-h="kort" data-v="(\d+)"/g)].map((m) => Number(m[1])).sort((x, y) => x - y);
const tallSortert = (a) => [...a].sort((x, y) => x - y);

test("Hjerteknuseren: a whole match to 50 on three phones and one seat played by the phone – the same deal, the pass when all three have chosen, each page only its own hand; out-of-turn, illegal and stale moves ignored", () => {
  const { Hjerter, Mobil } = regler("hjerteknuseren", "Hjerteknuseren");
  const r = rom("hjerteknuseren", 3, { mal: "50", niva: 2 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().n, 3);
  assert.equal(sp().mal, "50");
  assert.equal(g().fase, "gi");
  assert.ok(Hjerter.hel(g()));
  assert.ok(g().gitt[3] && !g().gitt[0] && !g().gitt[1] && !g().gitt[2], "the phone's seat has chosen at the deal, the people have not");
  for (const p of r.tlf) {
    assert.equal(p.def.nett.tur(p.S), p.meg, "while passing every person is busy at once");
    // Only this phone's own thirteen cards are on its page – no other hand, and not what the phone's seat passes.
    assert.deepEqual(hjHand(p), tallSortert(g().hender[p.meg]), `the hand on seat ${p.meg}`);
  }
  likt(a, b, hjFelt);
  // Passing: three different cards of one's own, once, and only from a person's seat.
  const tre = (s) => somJson(g().hender[s].slice(0, 3));
  r.trekk(0, { g: g().hender[0].slice(0, 2), r: 1 });
  r.trekk(0, { g: [g().hender[1][0], g().hender[0][1], g().hender[0][2]], r: 1 });
  r.trekk(0, { g: [g().hender[0][0], g().hender[0][0], g().hender[0][1]], r: 1 });
  r.trekk(0, { g: tre(0), r: 2 }); // another round's number
  r.trekk(0, { g: "123", r: 1 });
  r.trekk(3, { g: tre(3), r: 1 }); // the phone's seat is nobody's
  r.trekk(0, { k: g().hender[0][0], r: 1, s: 0 }); // no card before the pass
  assert.equal(g().gitt[0], null);
  const gitt0 = tre(0);
  r.trekk(0, { g: gitt0, r: 1 });
  assert.deepEqual(somJson(g().gitt[0]), gitt0);
  r.trekk(0, { g: somJson(g().hender[0].slice(3, 6)), r: 1 }); // once
  assert.deepEqual(somJson(g().gitt[0]), gitt0);
  assert.equal(g().hender[0].length, 13, "the cards stay until everyone has chosen");
  assert.equal(a.def.nett.tur(a.S), 1, "the host waits for the first person who has not chosen");
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.match(b.def.skjermer.spill.vis(b.S), /Har valgt/, "B sees that somebody has chosen …");
  assert.deepEqual(hjHand(b), tallSortert(g().hender[1]), "… and still only its own cards");
  r.trekk(1, { g: tre(1), r: 1 });
  assert.equal(g().fase, "gi");
  const hadde = somJson(g().hender);
  r.trekk(2, { g: tre(2), r: 1 });
  assert.equal(g().fase, "spill", "the pass happens when all three have chosen");
  assert.ok(gitt0.every((k) => g().hender[1].includes(k)), "round 1 passes to the left");
  assert.ok(hadde[3].filter((k) => !g().hender[3].includes(k) && !g().stikk.some((x) => x.k === k)).length <= 3);
  assert.ok(Hjerter.hel(g()));
  likt(a, b, hjFelt);
  likt(a, c, hjFelt);

  const runder = new Set();
  let trekk = 0;
  for (let steg = 0; steg < 3000 && !a.def.nett.ferdig(a.S); steg++) {
    if (g().fase === "ferdig") {
      // The round is counted once; the next deal is a move that names it, from a person, once.
      assert.ok(sp().lagt);
      assert.ok([26, 78].includes(g().resultat.poeng.reduce((x, y) => x + y, 0)));
      const nr = sp().runde;
      r.trekk(0, { n: nr });
      r.trekk(0, { n: nr + 2 });
      r.trekk(3, { n: nr + 1 });
      assert.equal(sp().runde, nr);
      r.trekk(steg % 3, { n: nr + 1 });
      assert.equal(sp().runde, nr + 1);
      const kort = somJson(g().hender);
      r.trekk((steg + 1) % 3, { n: nr + 1 }); // the second tap: the round is dealt already
      assert.equal(sp().runde, nr + 1);
      if (g().fase === "gi") assert.deepEqual(somJson(g().hender), kort);
      continue;
    }
    if (g().fase === "gi") {
      for (const s of [2, 0, 1]) r.trekk(s, { g: somJson(Mobil.velgGi(somJson(g()), s, 2, () => 0)), r: sp().runde });
      assert.equal(g().fase, "spill");
      continue;
    }
    runder.add(g().retning);
    const tur = g().tur;
    assert.ok(tur >= 0 && tur < 3, "it is always a person's turn: the phone's seat has played");
    for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), tur);
    const k = Mobil.velgKort(somJson(g()), tur, 2, () => 0);
    const for_ = JSON.stringify(hjFelt(sp()));
    const feil = g().hender[tur].find((x) => !Hjerter.lovlige(g(), tur).includes(x));
    r.trekk((tur + 1) % 3, { k, r: sp().runde, s: g().stikkNr }); // not your turn
    r.trekk(3, { k: g().hender[3][0] ?? 0, r: sp().runde, s: g().stikkNr }); // the phone's seat
    r.trekk(tur, { k: g().hender[(tur + 1) % 4][0] ?? 99, r: sp().runde, s: g().stikkNr }); // not your card
    if (feil != null) r.trekk(tur, { k: feil, r: sp().runde, s: g().stikkNr }); // must follow suit
    r.trekk(tur, { k, r: sp().runde, s: g().stikkNr + 1 }); // another trick's number
    r.trekk(tur, { k, r: sp().runde - 1, s: g().stikkNr }); // another round's number
    r.trekk(tur, { k: String(k), r: sp().runde, s: g().stikkNr });
    r.trekk(tur, [k]);
    assert.equal(JSON.stringify(hjFelt(sp())), for_, "an illegal move was played");
    r.trekk(tur, { k, r: sp().runde, s: g().stikkNr });
    assert.notEqual(JSON.stringify(hjFelt(sp())), for_, "the legal card was not played");
    assert.ok(Hjerter.hel(g()));
    trekk++;
    if (trekk % 29 === 0) {
      for (const p of r.tlf) assert.deepEqual(hjHand(p), tallSortert(p.S.spill.r.hender[p.meg]), `the hand on seat ${p.meg} mid-round`);
      likt(a, b, hjFelt);
      likt(a, c, hjFelt);
    }
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(sp().poeng.some((x) => x >= 50));
  assert.ok(runder.has(0) && runder.has(1), "at least two rounds: to the left, to the right");
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(0, { n: sp().runde + 1 }); // after the match: no more deals
  assert.equal(g().fase, "ferdig");
  likt(a, b, hjFelt);
  likt(a, c, hjFelt);
  const sen = r.sen(1);
  likt(a, sen, hjFelt);
  assert.equal(sen.S.spill.ferdig, true, "a finished match, replayed: straight to the result");
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  assert.equal(typeof sen.def.skjermer.slutt.vis(sen.S), "string");
  // The phone's moves are the same in every room with this seed: a second room replays to the same match.
  const r2 = rom("hjerteknuseren", 3, { mal: "50", niva: 2 });
  for (const [s, t] of r.logg) r2.trekk(s, t);
  likt(a, r2.tlf[2], hjFelt);
  // Another seed: another deal.
  const r3 = rom("hjerteknuseren", 3, { mal: "50", niva: 2 }, 777);
  assert.notDeepEqual(somJson(r3.tlf[0].S.spill.r.hender), somJson(rom("hjerteknuseren", 3, { mal: "50", niva: 2 }).tlf[0].S.spill.r.hender));
  // A setup the game does not offer: the usual one.
  const r4 = rom("hjerteknuseren", 2, { mal: "7", niva: 9 });
  assert.equal(r4.tlf[0].S.spill.mal, "100");
  assert.equal(r4.tlf[0].S.spill.niva, 2);
  assert.equal(r4.tlf[0].S.spill.n, 2);
});

// A live page for a card game: seat `meg` of a room plays its moves live (the other phones replay),
// with the test's own clock and timers, sounds switched off and every redraw counted.
function livePage(r, meg, fro = 20261115, oppsett = {}, antall = r.tlf.length) {
  const c = r.tlf[meg];
  c.S.skjerm = c.def.nett.skjerm(c.S); // (where the kit has the page during a match)
  const koe = [];
  let sist = 0;
  let tid = 1000;
  const verden = c.R.rolig.constructor("return globalThis")(); // (the page's own global object)
  verden.performance = { now: () => tid };
  verden.setTimeout = (f, ms = 0) => {
    koe.push({ id: ++sist, f, nar: tid + ms });
    return sist;
  };
  verden.clearTimeout = (id) => {
    const i = koe.findIndex((e) => e.id === id);
    if (i >= 0) koe.splice(i, 1);
  };
  const hendt = { tegnet: 0 };
  for (const k of Object.keys(c.R.lyd)) if (typeof c.R.lyd[k] === "function") c.R.lyd[k] = () => {};
  Object.assign(c.R, { vis: () => void (hendt.tegnet += 1), si() {}, toast() {}, skjulToast() {}, vibrer() {}, konfetti() {}, rolig: () => false, vakt: () => () => true });
  const okt = (n) => ({ n, gjenspill: false, meg, kamp: 1, fro, oppsett, antall, ute: [...c.ute], rng: c.R.nett.tilfeldig(fro, n) });
  // The room's trekk() plays the move on every phone as a replay; this page is put back first and
  // plays it live instead.
  const spill = (sete, t) => {
    const n = r.logg.length;
    const for_ = JSON.stringify(c.S.spill);
    const ute = [...c.ute];
    r.trekk(sete, t);
    c.S.spill = Object.assign(c.S.spill, JSON.parse(for_));
    c.ute.clear();
    for (const u of ute) c.ute.add(u);
    if (t.$ === "borte") {
      c.ute.add(sete);
      c.def.nett.borte(c.S, sete, okt(n));
    } else c.def.nett.trekk(c.S, somJson(t), sete, okt(n));
  };
  // The next timer that is due (the clock jumps to it). false: nothing waits.
  const neste = () => {
    if (!koe.length) return false;
    koe.sort((x, y) => x.nar - y.nar || x.id - y.id);
    const e = koe.shift();
    tid = Math.max(tid, e.nar);
    e.f();
    return true;
  };
  const kjor = (maks = 500) => {
    for (let n = 0; n < maks && neste(); n++);
    return koe.length === 0;
  };
  return { c, spill, neste, kjor, hendt, koe, na: () => tid };
}

test("Hjerteknuseren: a seat that is left is played on by the phone, so the round and the match are finished – while passing, in its turn and between rounds; it cannot win", () => {
  const { Hjerter, Mobil } = regler("hjerteknuseren", "Hjerteknuseren");
  const pass = (r, seter) => {
    const sp = r.tlf[0].S.spill;
    for (const s of seter) r.trekk(s, { g: somJson(Mobil.velgGi(somJson(sp.r), s, 2, () => 0)), r: sp.runde });
  };
  const kort = (r) => {
    const sp = r.tlf[0].S.spill;
    const tur = sp.r.tur;
    r.trekk(tur, { k: Mobil.velgKort(somJson(sp.r), tur, 2, () => 0), r: sp.runde, s: sp.r.stikkNr });
  };
  // 1 In its own turn, mid-round.
  const r = rom("hjerteknuseren", 3, { mal: "50", niva: 2 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  pass(r, [0, 1, 2]);
  for (let steg = 0; steg < 60 && !(g().tur === 2 && g().stikkNr >= 3); steg++) kort(r);
  assert.equal(g().tur, 2);
  const spilt = 52 - g().hender.reduce((n, h) => n + h.length, 0);
  r.borte(2);
  assert.deepEqual(somJson(sp().borte), [2]);
  assert.ok(g().tur !== 2 && g().tur !== 3, "the phone played the seat's card, and its own seat's if that came next");
  assert.ok(52 - g().hender.reduce((n, h) => n + h.length, 0) > spilt);
  assert.ok(Hjerter.hel(g()), "every card still once: nothing is taken out of the round");
  r.borte(2); // twice: nothing more
  assert.deepEqual(somJson(sp().borte), [2]);
  likt(a, b, hjFelt);
  likt(a, c, hjFelt);
  for (const p of [a, b]) assert.match(p.def.skjermer.spill.vis(p.S), /Mobilen spiller/, "the seat says who plays it now");
  for (let steg = 0; steg < 3000 && !a.def.nett.ferdig(a.S); steg++) {
    if (g().fase === "ferdig") {
      r.trekk(2, { n: sp().runde + 1 }); // the seat that left deals nothing
      assert.equal(g().fase, "ferdig");
      r.trekk(steg % 2, { n: sp().runde + 1 });
    } else if (g().fase === "gi") {
      assert.ok(g().gitt[2] && g().gitt[3], "the phone has passed for both its seats at the deal");
      r.trekk(2, { g: somJson(g().hender[2].slice(0, 3)), r: sp().runde });
      pass(r, [1, 0]);
      assert.equal(g().fase, "spill");
    } else {
      const tur = g().tur;
      assert.ok(tur === 0 || tur === 1, "the seat that left never has the turn");
      const for_ = JSON.stringify(hjFelt(sp()));
      r.trekk(2, { k: g().hender[2][0] ?? 0, r: sp().runde, s: g().stikkNr }); // the seat that left: ignored
      assert.equal(JSON.stringify(hjFelt(sp())), for_);
      kort(r);
    }
  }
  assert.ok(a.def.nett.ferdig(a.S), "the two who stayed finished the match");
  assert.ok(sp().runde >= 2);
  assert.ok(sp().poeng.reduce((x, y) => x + y, 0) % 26 === 0, "every round was whole");
  likt(a, b, hjFelt);
  likt(a, r.sen(0), hjFelt);
  // The seat that left cannot win, whatever its points: the result names a seat that stayed (or the phone's own).
  const kopi = somJson(sp());
  kopi.poeng = [30, 40, 0, 55];
  a.S.spill = Object.assign(a.S.spill, { poeng: kopi.poeng, ferdig: true });
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /Du vinner!/);
  assert.match(slutt, /Forlot kampen/);

  // 2 While the cards are passed, before it has chosen: the phone chooses for it, and the pass
  // happens when the people who are left have chosen.
  const r2 = rom("hjerteknuseren", 3, { mal: "50", niva: 2 });
  const g2 = () => r2.tlf[0].S.spill.r;
  pass(r2, [0]);
  r2.borte(1);
  assert.ok(g2().gitt[1], "the phone has chosen for the seat");
  assert.equal(g2().fase, "gi");
  assert.equal(r2.tlf[0].def.nett.tur(r2.tlf[0].S), 2);
  pass(r2, [2]);
  assert.equal(g2().fase, "spill");
  assert.ok(g2().tur === 0 || g2().tur === 2);
  likt(r2.tlf[0], r2.tlf[2], hjFelt);
  likt(r2.tlf[0], r2.sen(2), hjFelt);
  // … and when it was the last one everybody waited for, the pass happens at once.
  const r3 = rom("hjerteknuseren", 3, { mal: "50", niva: 2 });
  pass(r3, [0, 2]);
  assert.equal(r3.tlf[0].S.spill.r.fase, "gi");
  r3.borte(1);
  assert.equal(r3.tlf[0].S.spill.r.fase, "spill");
  assert.ok(Hjerter.hel(r3.tlf[0].S.spill.r));
  likt(r3.tlf[0], r3.tlf[2], hjFelt);

  // 3 Between two rounds: the next deal is whole, and the phone plays the seat from its first card.
  const r4 = rom("hjerteknuseren", 4, { mal: "100", niva: 3 });
  const s4 = () => r4.tlf[0].S.spill;
  assert.equal(s4().niva, 3, "the host's level");
  assert.ok(s4().r.gitt.every((x) => x == null), "four people: nobody is played by the phone");
  pass(r4, [0, 1, 2, 3]);
  for (let steg = 0; steg < 60 && s4().r.fase === "spill"; steg++) kort(r4);
  assert.equal(s4().r.fase, "ferdig");
  r4.borte(3);
  r4.trekk(0, { n: 2 });
  assert.equal(s4().runde, 2);
  assert.ok(s4().r.gitt[3] && !s4().r.gitt[0]);
  pass(r4, [0, 1, 2]);
  for (let steg = 0; steg < 60 && s4().r.fase === "spill"; steg++) {
    assert.notEqual(s4().r.tur, 3);
    kort(r4);
  }
  assert.equal(s4().r.fase, "ferdig");
  likt(r4.tlf[0], r4.tlf[1], hjFelt);
});

test("Hjerteknuseren: on a live page the cards of the phone's seats land one at a time – the state is whole at once, the screen follows, and a card cannot be played before it has", () => {
  const { Mobil } = regler("hjerteknuseren", "Hjerteknuseren");
  const r = rom("hjerteknuseren", 2, { mal: "50", niva: 2 });
  const { c, spill, neste, kjor, hendt } = livePage(r, 0, 20261115, { mal: "50", niva: 2 });
  const b = r.tlf[1];
  const sp = () => c.S.spill;
  const g = () => sp().r;
  const paBordet = () => (c.def.skjermer.spill.vis(c.S).match(/class="hj-lagt /g) || []).length;
  for (const s of [0, 1]) spill(s, { g: somJson(Mobil.velgGi(somJson(g()), s, 2, () => 0)), r: 1 });
  assert.equal(g().fase, "spill");
  likt(c, b, hjFelt);
  // Whatever the phone's seats played to open the round is in the state already; the screen takes its time.
  kjor();
  let sett = 0;
  for (let steg = 0; steg < 40 && g().fase === "spill" && sett < 3; steg++) {
    const tur = g().tur;
    assert.ok(tur === 0 || tur === 1);
    const forKort = g().stikk.length + 4 * g().spilt.length;
    const tegnet = hendt.tegnet;
    spill(tur, { k: Mobil.velgKort(somJson(g()), tur, 2, () => 0), r: 1, s: g().stikkNr });
    likt(c, b, hjFelt); // the live page and the replaying phone: the same state, at once
    const lagt = g().stikk.length + 4 * g().spilt.length - forKort; // this card and the phone's after it
    assert.ok(hendt.tegnet > tegnet, "the person's card is drawn at once");
    if (lagt >= 3 && g().fase === "spill") {
      // Two or more cards of the phone's seats are waiting: the page shows the person's card only …
      sett++;
      const html = c.def.skjermer.spill.vis(c.S);
      const vist = paBordet();
      assert.ok(vist < 4 || lagt > 4, "not everything at once");
      assert.doesNotMatch(html, /min-tur/, "the hand is not open while the phone's cards are landing");
      // … a tap on a card is refused meanwhile (nothing is sent) …
      let sendt = 0;
      c.R.nett.send = () => void sendt++;
      const egen = g().hender[0][0];
      if (egen != null) c.def.handlinger.kort({ dataset: { v: String(egen) }, classList: { add() {}, remove() {} } }, null, c.S);
      assert.equal(sendt, 0);
      // … and then they land one by one, a redraw for each.
      let steg2 = 0;
      const tegnetFor = hendt.tegnet;
      while (neste() && steg2 < 50) steg2++;
      assert.ok(hendt.tegnet - tegnetFor >= lagt - 1, "one redraw per card of the phone's seats");
      likt(c, b, hjFelt); // showing changed nothing in the state
      if (g().tur === 0 && g().fase === "spill") {
        assert.match(c.def.skjermer.spill.vis(c.S), /min-tur/, "caught up: the hand is open again");
        c.def.handlinger.kort({ dataset: { v: String(Mobil.velgKort(somJson(g()), 0, 2, () => 0)) }, classList: { add() {}, remove() {} } }, null, c.S);
        assert.equal(sendt, 1, "now the card is sent");
      }
    } else kjor();
  }
  assert.ok(sett >= 1, "the queue was never seen");
  assert.ok(kjor(), "no timer is left ticking");
});

// ---------- Makkeren (Amerikaner for four: people first, the phone plays the other seats) ----------

// What every phone must agree on in Makkeren (what a phone has picked as trump is its own until it is sent).
const maFelt = (sp) => [sp.modus, sp.niva, sp.mal, sp.n, sp.borte, sp.runde, sp.omgjort, sp.giver, sp.poeng, sp.r, sp.lagt];
const maHand = (p) => [...p.def.skjermer.spill.vis(p.S).matchAll(/data-h="kort" data-v="(\d+)"/g)].map((m) => Number(m[1])).sort((x, y) => x - y);
// The move a careful player would make now from the seat whose turn it is (the game's own Middels
// player decides), as the page would send it. null: nobody's turn.
function maTrekk(sp, Mobil) {
  const r = sp.r;
  const d = sp.runde + sp.omgjort;
  if (r.fase === "melding") return [r.tur, { b: Mobil.velgBud(somJson(r), r.tur, 2, () => 0), d, i: r.meldinger.length }];
  if (r.fase === "velg") {
    const v = Mobil.velgTrumfOgKort(somJson(r), r.spillforer);
    return [r.spillforer, { f: v.trumf, q: v.spurt, d }];
  }
  if (r.fase === "spill") return [r.tur, { k: Mobil.velgKort(somJson(r), r.tur, 2, () => 0), d, s: r.stikkNr }];
  return null;
}
// Who the makker is, is on no page but the makker's own before the card asked for is played.
function maHemmelig(tlf, hva) {
  const r = tlf[0].S.spill.r;
  for (const p of tlf) {
    const html = p.def.skjermer.spill.vis(p.S);
    assert.deepEqual(maHand(p), tallSortert(r.hender[p.meg]), `the hand on seat ${p.meg} (${hva})`);
    if (r.fase !== "spill" || r.bud === 14) continue;
    if (r.avslort) {
      assert.match(html, r.makker === p.meg ? /Du er makker\./ : /Makker: /, `after the card everyone is told (${hva})`);
      continue;
    }
    if (r.makker === p.meg) {
      assert.match(html, /du er makker! Det vet ingen ennå\./, `the makker's own page says so (${hva})`);
      assert.match(html, /class="ma-hk[^"]* spurt/, "… and marks the card in its hand");
    } else {
      assert.doesNotMatch(html, /er makker|Makker:|ma-rolle mk|spurt/, `seat ${p.meg} is told who the makker is before the card is played (${hva})`);
      assert.match(html, /Spør etter /, "… only which card is asked for");
    }
  }
}

test("Makkeren: a whole match to 26 on three phones and one seat played by the phone – the same deals, bids, trump and cards are moves, each page only its own hand, and the makker is on no other page before the card is played; out-of-turn, illegal and stale moves ignored", () => {
  const { Amerikaner: A, Mobil } = regler("makkeren", "Makkeren");
  const r = rom("makkeren", 3, { mal: "26", niva: 2 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  const d = () => sp().runde + sp().omgjort;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().n, 3);
  assert.equal(sp().mal, "26");
  assert.equal(sp().runde, 1);
  assert.ok(A.hel(g()));
  likt(a, b, maFelt);
  likt(a, c, maFelt);
  maHemmelig(r.tlf, "the deal");
  let spilt = 0;
  let avslort = 0;
  let skjult = 0;
  const faser = new Set();
  for (let steg = 0; steg < 4000 && !a.def.nett.ferdig(a.S); steg++) {
    if (g().fase === "ferdig") {
      assert.ok(sp().lagt);
      const nr = sp().runde;
      r.trekk(0, { n: nr });
      r.trekk(1, { n: nr + 2 });
      r.trekk(3, { n: nr + 1 }); // the phone's seat is nobody's
      assert.equal(sp().runde, nr);
      r.trekk(steg % 3, { n: nr + 1 });
      assert.equal(sp().runde, nr + 1);
      const kort = somJson(g().hender);
      const bud = g().meldinger.length;
      r.trekk((steg + 1) % 3, { n: nr + 1 }); // the second tap: the round is dealt already
      assert.equal(sp().runde, nr + 1);
      assert.equal(g().meldinger.length, bud);
      if (!bud) assert.deepEqual(somJson(g().hender), kort);
      likt(a, b, maFelt);
      continue;
    }
    const [tur, t] = maTrekk(sp(), Mobil);
    assert.ok(tur >= 0 && tur < 3, "it is always a person's turn: the phone's seat has bid and played");
    for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), tur);
    faser.add(g().fase);
    const for_ = JSON.stringify(maFelt(sp()));
    const annen = (tur + 1) % 3;
    // Never: another seat's move, the phone's seat, a stale deal, a move that is not this phase's.
    r.trekk(annen, t);
    r.trekk(3, t);
    r.trekk(tur, { ...t, d: d() - 1 });
    r.trekk(tur, { ...t, d: d() + 1 });
    r.trekk(tur, [t]);
    r.trekk(tur, "pass");
    if (g().fase === "melding") {
      // The bidding buttons are live on that phone only; a bid under the highest, a bid numbered
      // as an earlier one, a card and a trump are not for now.
      for (const p of r.tlf) assert.equal(/data-h="meld" data-v="0">/.test(p.def.skjermer.spill.vis(p.S)), p.meg === tur, `«Pass» on seat ${p.meg}`);
      if (g().hoyest) r.trekk(tur, { b: g().hoyest.bud, d: d(), i: g().meldinger.length });
      r.trekk(tur, { b: 6, d: d(), i: g().meldinger.length });
      r.trekk(tur, { b: 15, d: d(), i: g().meldinger.length });
      r.trekk(tur, { b: 7.5, d: d(), i: g().meldinger.length });
      r.trekk(tur, { b: t.b, d: d(), i: g().meldinger.length + 1 });
      r.trekk(tur, { b: t.b, d: d() });
      r.trekk(tur, { k: g().hender[tur][0], d: d(), s: 0 });
      r.trekk(tur, { f: 0, q: 0, d: d() });
    } else if (g().fase === "velg") {
      // The panel is on the spillfører's page only; a suit one does not hold, a card one holds and
      // a card of another suit cannot be named.
      for (const p of r.tlf) assert.equal(/data-h="trumf"/.test(p.def.skjermer.spill.vis(p.S)), p.meg === tur, `the trump panel on seat ${p.meg}`);
      const egen = g().hender[tur].find((k) => A.sortAv(k) === t.f);
      r.trekk(tur, { f: t.f, q: egen, d: d() });
      r.trekk(tur, { f: t.f, q: ((t.f + 1) % 4) * 13, d: d() });
      r.trekk(tur, { f: t.f, d: d() });
      r.trekk(tur, { f: 4, q: t.q, d: d() });
      const tom = [0, 1, 2, 3].find((s) => !g().hender[tur].some((k) => A.sortAv(k) === s));
      if (tom != null) r.trekk(tur, { f: tom, q: tom * 13, d: d() });
      r.trekk(tur, { b: 0, d: d(), i: g().meldinger.length });
      r.trekk(tur, { k: g().hender[tur][0], d: d(), s: 0 });
    } else {
      const feil = g().hender[tur].find((x) => !A.lovlige(g(), tur).includes(x));
      if (feil != null) r.trekk(tur, { k: feil, d: d(), s: g().stikkNr });
      r.trekk(tur, { k: g().hender[(tur + 1) % 4][0] ?? 99, d: d(), s: g().stikkNr });
      r.trekk(tur, { k: t.k, d: d(), s: g().stikkNr + 1 });
      r.trekk(tur, { k: t.k, d: d() });
      r.trekk(tur, { k: String(t.k), d: d(), s: g().stikkNr });
      r.trekk(tur, { b: 0, d: d(), i: g().meldinger.length });
    }
    assert.equal(JSON.stringify(maFelt(sp())), for_, `an illegal move was made (${g().fase})`);
    r.trekk(tur, t);
    assert.notEqual(JSON.stringify(maFelt(sp())), for_, `the legal move was not made (${JSON.stringify(t)})`);
    assert.ok(A.hel(g()));
    spilt++;
    if (g().fase === "spill" && g().bud !== 14) g().avslort ? avslort++ : skjult++;
    if (g().fase !== "ferdig" && (spilt % 7 === 0 || g().stikkNr === 0)) {
      maHemmelig(r.tlf, `step ${steg}`);
      likt(a, b, maFelt);
      likt(a, c, maFelt);
    }
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(sp().poeng.some((x) => x >= 26));
  assert.ok(faser.has("melding") && faser.has("spill"), "people bid and played");
  assert.ok(skjult >= 1 && avslort >= 10, `the makker was hidden and then shown (${skjult}, ${avslort})`);
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(0, { n: sp().runde + 1 }); // after the match: no more deals
  assert.equal(g().fase, "ferdig");
  likt(a, b, maFelt);
  likt(a, c, maFelt);
  for (const p of r.tlf) assert.equal(typeof p.def.skjermer.runde.vis(p.S), "string");
  const sen = r.sen(1);
  likt(a, sen, maFelt);
  assert.equal(sen.S.spill.ferdig, true, "a finished match, replayed: straight to the result");
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  assert.match(sen.def.skjermer.slutt.vis(sen.S), /vinner|Ingen vinner/);
  // The phone's bids and cards are the same in every room with this seed.
  const r2 = rom("makkeren", 3, { mal: "26", niva: 2 });
  for (const [s, t] of r.logg) r2.trekk(s, t);
  likt(a, r2.tlf[2], maFelt);
  assert.notDeepEqual(somJson(rom("makkeren", 3, { mal: "26", niva: 2 }, 777).tlf[0].S.spill.r.hender), somJson(rom("makkeren", 3, { mal: "26", niva: 2 }).tlf[0].S.spill.r.hender));
  // A setup the game does not offer: the usual one.
  const r4 = rom("makkeren", 2, { mal: "7", niva: 9 });
  assert.equal(r4.tlf[0].S.spill.mal, "52");
  assert.equal(r4.tlf[0].S.spill.niva, 2);
  assert.equal(r4.tlf[0].S.spill.n, 2);
});

test("Makkeren: four people who all pass get new cards from the next dealer, the same on every phone; a person who names the trump is the only one who knows the makker until the card falls", () => {
  const { Amerikaner: A, Mobil } = regler("makkeren", "Makkeren");
  const r = rom("makkeren", 4, { mal: "52", niva: 3 });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  assert.equal(sp().niva, 3);
  assert.equal(g().meldinger.length, 0, "four people: the phone bids for nobody");
  const giver = g().giver;
  const kort = somJson(g().hender);
  for (let i = 0; i < 4; i++) {
    assert.equal(g().tur, (giver + 1 + i) % 4);
    r.trekk(g().tur, { b: 0, d: 1, i });
  }
  assert.equal(sp().omgjort, 1, "everybody passed: a new deal");
  assert.equal(sp().runde, 1, "… of the same round");
  assert.equal(g().giver, (giver + 1) % 4);
  assert.equal(g().fase, "melding");
  assert.notDeepEqual(somJson(g().hender), kort);
  assert.ok(A.hel(g()));
  for (const p of r.tlf) likt(a, p, maFelt);
  likt(a, r.sen(3), maFelt);
  // A tap from the deal before (d: 1) is nothing in the new one.
  const tur = g().tur;
  r.trekk(tur, { b: 8, d: 1, i: 0 });
  assert.equal(g().meldinger.length, 0);
  // The first seat bids 8, the others pass: it names a trump it holds and asks for a card it does not.
  r.trekk(tur, { b: 8, d: 2, i: 0 });
  for (let i = 1; i < 4; i++) r.trekk(g().tur, { b: 0, d: 2, i });
  assert.equal(g().fase, "velg");
  assert.equal(g().spillforer, tur);
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), tur, "everyone waits for the spillfører");
  const v = Mobil.velgTrumfOgKort(somJson(g()), tur);
  r.trekk((tur + 1) % 4, { f: v.trumf, q: v.spurt, d: 2 });
  assert.equal(g().fase, "velg");
  r.trekk(tur, { f: v.trumf, q: v.spurt, d: 2 });
  assert.equal(g().fase, "spill");
  assert.equal(g().trumf, v.trumf);
  const makker = g().makker;
  assert.ok(makker !== tur && g().hender[makker].includes(v.spurt));
  maHemmelig(r.tlf, "the trump is named");
  // The first trick: until the makker has laid the card nobody else's page knows; then all do.
  for (let n = 0; n < 4; n++) {
    const hadde = g().avslort;
    const [s, t] = maTrekk(sp(), Mobil);
    if (s === makker) assert.deepEqual(somJson(A.lovlige(g(), s)), [v.spurt], "the makker must lay the card asked for");
    r.trekk(s, t);
    if (!hadde) maHemmelig(r.tlf, `card ${n + 1} of the first trick`);
  }
  assert.equal(g().avslort, true);
  assert.equal(g().stikkNr, 1);
  maHemmelig(r.tlf, "after the first trick");
  for (const p of r.tlf) likt(a, p, maFelt);
  likt(a, b, maFelt);
});

test("Makkeren: a seat that is left is played on by the phone, so the round and the match are finished – while bidding, as spillfører before the trump, in its turn and between rounds; it cannot win", () => {
  const { Amerikaner: A, Mobil } = regler("makkeren", "Makkeren");
  const neste = (r) => {
    const sp = r.tlf[0].S.spill;
    const [s, t] = maTrekk(sp, Mobil);
    r.trekk(s, t);
  };
  // 1 The seat whose turn it is to bid leaves: the phone bids for it, and for its own seat after it.
  const r = rom("makkeren", 3, { mal: "26", niva: 2 });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  for (let n = 0; n < 6 && g().fase === "melding" && g().tur !== 2; n++) neste(r);
  if (g().fase === "melding") {
    assert.equal(g().tur, 2);
    const bud = g().meldinger.length;
    r.borte(2);
    assert.ok(g().meldinger.length > bud || g().fase !== "melding", "the phone bid for the seat");
    assert.ok(g().meldinger.slice(bud).some((m) => m.p === 2) || sp().omgjort > 0);
  } else r.borte(2);
  assert.deepEqual(somJson(sp().borte), [2]);
  r.borte(2); // twice: nothing more
  assert.deepEqual(somJson(sp().borte), [2]);
  likt(a, b, maFelt);
  likt(a, c, maFelt);
  for (const p of [a, b]) assert.match(p.def.skjermer.spill.vis(p.S), /Mobilen spiller/, "the seat says who plays it now");
  for (let steg = 0; steg < 4000 && !a.def.nett.ferdig(a.S); steg++) {
    if (g().fase === "ferdig") {
      r.trekk(2, { n: sp().runde + 1 }); // the seat that left deals nothing
      assert.equal(g().fase, "ferdig");
      r.trekk(steg % 2, { n: sp().runde + 1 });
      continue;
    }
    const [tur, t] = maTrekk(sp(), Mobil);
    assert.ok(tur === 0 || tur === 1, "the seat that left never has the turn");
    for (const p of [a, b]) assert.equal(p.def.nett.tur(p.S), tur);
    const for_ = JSON.stringify(maFelt(sp()));
    r.trekk(2, t); // the seat that left: ignored
    assert.equal(JSON.stringify(maFelt(sp())), for_);
    r.trekk(tur, t);
    assert.ok(A.hel(g()));
  }
  assert.ok(a.def.nett.ferdig(a.S), "the two who stayed finished the match");
  likt(a, b, maFelt);
  likt(a, r.sen(0), maFelt);
  // The seat that left cannot win, whatever its points.
  a.S.spill = Object.assign(a.S.spill, { poeng: [20, 10, 40, 5], ferdig: true });
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /Du vinner!/);
  assert.match(slutt, /Forlot kampen/);

  // 2 The spillfører leaves before it has named the trump: the phone names it and leads.
  let funnet = false;
  for (let fro = 1; fro < 60 && !funnet; fro++) {
    const r2 = rom("makkeren", 3, { mal: "52", niva: 2 }, fro);
    const s2 = () => r2.tlf[0].S.spill;
    for (let n = 0; n < 12 && s2().r.fase === "melding"; n++) neste(r2);
    if (s2().r.fase !== "velg") continue;
    funnet = true;
    const sf = s2().r.spillforer;
    assert.ok(sf < 3, "a person is waited for");
    r2.borte(sf);
    assert.equal(s2().r.fase, "spill", "the phone named the trump for the seat");
    assert.ok(s2().r.trumf != null && s2().r.spurt != null);
    assert.ok(s2().r.stikk.some((x) => x.p === sf) || s2().r.spilt.length > 0, "… and led the first trick");
    assert.notEqual(s2().r.tur, sf);
    const igjen = r2.tlf.filter((p) => p.meg !== sf);
    maHemmelig(igjen, "the spillfører left");
    likt(igjen[0], igjen[1], maFelt);
    likt(igjen[0], r2.sen(igjen[1].meg), maFelt);
  }
  assert.ok(funnet, "no seed gave a person the highest bid");

  // 3 In its own turn in the middle of a round, and between two rounds.
  const r3 = rom("makkeren", 4, { mal: "52", niva: 2 });
  const s3 = () => r3.tlf[0].S.spill;
  for (let n = 0; n < 200 && !(s3().r.fase === "spill" && s3().r.stikkNr >= 3 && s3().r.tur === 1); n++) {
    if (s3().r.fase === "ferdig") r3.trekk(0, { n: s3().runde + 1 });
    else neste(r3);
  }
  assert.equal(s3().r.tur, 1);
  const igjen = s3().r.hender.reduce((n, h) => n + h.length, 0);
  r3.borte(1);
  assert.equal(s3().r.hender.reduce((n, h) => n + h.length, 0), igjen - 1, "the phone played the seat's card – only that, the next seat is a person");
  assert.notEqual(s3().r.tur, 1);
  assert.ok(A.hel(s3().r), "every card still once: nothing is taken out of the round");
  for (let n = 0; n < 60 && s3().r.fase !== "ferdig"; n++) {
    assert.notEqual(s3().r.tur, 1);
    neste(r3);
  }
  assert.equal(s3().r.fase, "ferdig");
  assert.equal(s3().r.tatt.reduce((x, y) => x + y, 0), 13);
  const runde = s3().runde;
  r3.borte(3);
  r3.trekk(3, { n: runde + 1 });
  assert.equal(s3().runde, runde);
  r3.trekk(2, { n: runde + 1 });
  assert.equal(s3().runde, runde + 1);
  assert.deepEqual(somJson(s3().borte), [1, 3]);
  for (let n = 0; n < 80 && s3().r.fase !== "ferdig"; n++) {
    const p = s3().r.fase === "velg" ? s3().r.spillforer : s3().r.tur;
    assert.ok(p === 0 || p === 2, "only the two who stayed are waited for");
    neste(r3);
  }
  assert.equal(s3().r.fase, "ferdig");
  likt(r3.tlf[0], r3.tlf[2], maFelt);
  likt(r3.tlf[0], r3.sen(2), maFelt);
});

test("Makkeren: on a live page the bids and cards of the phone's seats come one at a time – the state is whole at once, the screen follows, nothing can be tapped before it has, and the next round brings a phone back from the round's points", () => {
  const { Amerikaner: A, Mobil } = regler("makkeren", "Makkeren");
  const OPPSETT = { mal: "26", niva: 2 };
  const r = rom("makkeren", 2, OPPSETT);
  const { c, spill, neste, kjor, hendt } = livePage(r, 0, 20261115, OPPSETT);
  const b = r.tlf[1];
  const sp = () => c.S.spill;
  const g = () => sp().r;
  let sendt = [];
  c.R.nett.send = (t) => (sendt.push(t), true);
  const byttet = [];
  c.R.gaTil = (navn) => {
    byttet.push(navn);
    c.S.skjerm = navn;
  };
  const html = () => c.def.skjermer.spill.vis(c.S);
  const el = (v) => ({ dataset: { v: String(v) }, classList: { add() {}, remove() {} } });
  const H = c.def.handlinger;
  let koer = 0;
  let runder = 0;
  let egne = 0;
  for (let steg = 0; steg < 800 && runder < 2; steg++) {
    if (g().fase === "ferdig") {
      // The live phone is reading the round's points when the other one deals: back to the table,
      // and what the phone's seats bid in the new round comes one step at a time there.
      assert.ok(kjor());
      H.poeng(el(""), null, c.S);
      assert.deepEqual(byttet.splice(0), ["runde"]);
      assert.match(c.def.skjermer.runde.vis(c.S), /Poeng etter runden/);
      spill(1, { n: sp().runde + 1 });
      assert.deepEqual(byttet.splice(0), ["spill"]);
      likt(c, b, maFelt);
      runder++;
      kjor();
      continue;
    }
    const [tur, t] = maTrekk(sp(), Mobil);
    // What the table is right after the person's move, before the phone's seats go on.
    const klone = somJson(g());
    if (t.b != null) A.meld(klone, tur, t.b);
    else if (t.f != null) A.velg(klone, tur, t.f, t.q);
    else A.legg(klone, tur, t.k);
    const tegnet = hendt.tegnet;
    spill(tur, t);
    likt(c, b, maFelt); // the live page and the replaying phone: the same state, at once
    assert.ok(hendt.tegnet > tegnet, "the person's move is drawn at once");
    const mobilen = klone.fase === "omgjort" ? g().meldinger.length > 0 : JSON.stringify(klone) !== JSON.stringify(somJson(g()));
    if (mobilen) {
      // The phone's seats have bid or played in the state; the page has not shown it yet …
      koer++;
      const for_ = html();
      if (!g().avslort) assert.doesNotMatch(for_, g().makker === 0 ? /Makker:|ma-rolle mk/ : /er makker|Makker:|ma-rolle mk|spurt/, "the makker is not on the page before the card is shown");
      // … and nothing can be tapped meanwhile: no bid, no card, no trump, no look at the points.
      H.meld(el(0), null, c.S);
      H.meld(el(13), null, c.S);
      if (g().hender[0].length) H.kort(el(g().hender[0][0]), null, c.S);
      H.poeng(el(""), null, c.S);
      assert.deepEqual(sendt, []);
      assert.deepEqual(byttet, []);
      const tegnetFor = hendt.tegnet;
      let n = 0;
      while (neste() && n < 80) n++;
      assert.ok(hendt.tegnet > tegnetFor, "the steps of the phone's seats are drawn");
      assert.notEqual(html(), for_, "the page caught up");
      likt(c, b, maFelt); // showing changed nothing in the state
    } else assert.ok(kjor());
    // Caught up: when it is this phone's turn, its tap is sent – once, as a move with the deal's number.
    if (c.def.nett.tur(c.S) === 0 && egne < 12 && g().fase !== "ferdig") {
      const d = sp().runde + sp().omgjort;
      if (g().fase === "melding") {
        H.meld(el(0), null, c.S);
        assert.deepEqual(somJson(sendt.splice(0)), [{ b: 0, d, i: g().meldinger.length }]);
      } else if (g().fase === "velg") {
        H.bekreft(el(""), null, c.S); // nothing chosen: nothing sent
        assert.deepEqual(sendt, []);
        const v = Mobil.velgTrumfOgKort(somJson(g()), 0);
        H.trumf(el(v.trumf), null, c.S);
        assert.match(html(), /data-h="spor"/, "the cards that can be asked for");
        H.spor(el(v.spurt), null, c.S);
        H.bekreft(el(""), null, c.S);
        assert.deepEqual(somJson(sendt.splice(0)), [{ f: v.trumf, q: v.spurt, d }]);
      } else {
        const k = A.lovlige(g(), 0)[0];
        H.kort(el(k), null, c.S);
        assert.deepEqual(somJson(sendt.splice(0)), [{ k, d, s: g().stikkNr }]);
      }
      egne++;
    }
  }
  assert.ok(runder >= 2, "two rounds were played");
  assert.ok(koer >= 5, `the queue was seen (${koer})`);
  assert.ok(egne >= 5, "the live phone's own taps were sent");
  assert.ok(kjor(), "no timer is left ticking");
});

// ---------- Fiskeren (kasino for two to four: the table is as big as the room) ----------

// What every phone must agree on in Fiskeren (what a phone has picked for its move is its own).
const fiFelt = (sp) => [sp.modus, sp.niva, sp.mal, sp.antall, sp.borte, sp.runde, sp.giver, sp.poeng, sp.r, sp.lagt, sp.sett];
const fiHand = (p) => [...p.def.skjermer.spill.vis(p.S).matchAll(/data-h="kort" data-v="(\d+)"/g)].map((m) => Number(m[1])).sort((x, y) => x - y);
// The number of the next move in the round: the cards played so far.
const fiNr = (r) => r.deling * 4 * r.antall - r.hender.reduce((n, h) => n + h.length, 0);
// The move a careful player would make now from the seat whose turn it is (the game's own Middels
// player decides), as the page would send it.
function fiTrekk(sp, Mobil) {
  const r = sp.r;
  const t = Mobil.velgTrekk(somJson(r), r.tur, 2, () => 0, somJson(sp.sett));
  return [r.tur, { ...somJson(t), r: sp.runde, i: fiNr(r) }];
}
// Every page shows its own hand face up and the table – every other hand as backs.
function fiSkjult(tlf, hva) {
  const r = tlf[0].S.spill.r;
  const bord = r.bord.reduce((n, x) => n + (x.t === "b" ? x.kort.length : 1), 0);
  for (const p of tlf) {
    const html = p.def.skjermer.spill.vis(p.S);
    assert.deepEqual(fiHand(p), tallSortert(r.hender[p.meg]), `the hand on seat ${p.meg} (${hva})`);
    assert.equal((html.match(/sk-opp/g) || []).length, r.hender[p.meg].length + bord, `only its own hand and the table are face up on seat ${p.meg} (${hva})`);
  }
}

test("Fiskeren: a whole match to 11 on three phones – the table is as big as the room and nobody is played by the phone; the same deals, takes, builds and cards laid out are moves, each page only its own hand; out-of-turn, illegal, stale and doubled moves ignored", () => {
  const { Kasino: K, Mobil } = regler("fiskeren", "Fiskeren");
  const r = rom("fiskeren", 3, { mal: "11" });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  assert.equal(sp().modus, "nett");
  assert.equal(sp().antall, 3);
  assert.equal(sp().mal, "11");
  assert.equal(g().antall, 3, "three at the table: three hands, no seat for the phone");
  assert.equal(g().hender.length, 3);
  assert.ok(g().hender.every((h) => h.length === 4) && g().bord.length === 4 && g().bunke.length === 36);
  assert.ok(K.hel(g()));
  for (const p of r.tlf) {
    const html = p.def.skjermer.spill.vis(p.S);
    assert.equal((html.match(/class="ka-sete[ "]/g) || []).length, 2, "the two others are seated");
    assert.doesNotMatch(html, /Mobil \d/, "nobody at the table is a phone player");
  }
  likt(a, b, fiFelt);
  likt(a, c, fiFelt);
  fiSkjult(r.tlf, "the deal");
  const typer = new Set();
  let trekk = 0;
  for (let steg = 0; steg < 3000 && !a.def.nett.ferdig(a.S); steg++) {
    if (g().fase === "ferdig") {
      // The round is counted once (ten points and the tabber); the next deal is a move that names it.
      assert.ok(sp().lagt);
      assert.equal(g().resultat.poeng.reduce((x, y) => x + y, 0) - g().tabber.reduce((x, y) => x + y, 0) + (g().resultat.flestKort < 0 ? 1 : 0) + (g().resultat.flestSpar < 0 ? 2 : 0), 10);
      assert.equal(g().tatt.flat().length, 52, "every card was taken");
      const nr = sp().runde;
      r.trekk(0, { n: nr });
      r.trekk(1, { n: nr + 2 });
      r.trekk(3, { n: nr + 1 }); // a seat that is not in the room
      assert.equal(sp().runde, nr);
      r.trekk(steg % 3, { n: nr + 1 });
      assert.equal(sp().runde, nr + 1);
      const kort = somJson(g().hender);
      r.trekk((steg + 1) % 3, { n: nr + 1 }); // the second tap: the round is dealt already
      assert.equal(sp().runde, nr + 1);
      assert.deepEqual(somJson(g().hender), kort);
      assert.equal(g().giver, (sp().giver + nr) % 3, "the next dealer");
      likt(a, b, fiFelt);
      fiSkjult(r.tlf, "a new round");
      continue;
    }
    const [tur, t] = fiTrekk(sp(), Mobil);
    for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), tur);
    const for_ = JSON.stringify(fiFelt(sp()));
    const annen = (tur + 1) % 3;
    const egen = g().hender[tur][0];
    // Never: another seat's move, a seat outside the room, another round's or another move's number,
    // a card that is not in the hand, table items that are not there or cannot be taken, a build
    // without its value, anything that is not a move.
    r.trekk(annen, t);
    r.trekk(3, t);
    r.trekk(tur, { ...t, r: sp().runde + 1 });
    r.trekk(tur, { ...t, i: t.i + 1 });
    r.trekk(tur, { ...t, i: t.i - 1 });
    r.trekk(tur, { type: t.type, k: t.k, valgt: t.valgt, verdi: t.verdi, dobbel: t.dobbel });
    r.trekk(tur, { type: "legg", k: g().hender[annen][0], r: sp().runde, i: t.i });
    r.trekk(tur, { type: "ta", k: egen, valgt: [99], r: sp().runde, i: t.i });
    r.trekk(tur, { type: "ta", k: egen, valgt: [], r: sp().runde, i: t.i });
    r.trekk(tur, { type: "ta", k: egen, valgt: "0", r: sp().runde, i: t.i });
    r.trekk(tur, { type: "ta", k: egen, r: sp().runde, i: t.i });
    r.trekk(tur, { type: "ta", k: egen, valgt: [0, 0], r: sp().runde, i: t.i });
    r.trekk(tur, { type: "bygg", k: egen, valgt: [0], r: sp().runde, i: t.i });
    r.trekk(tur, { type: "bygg", k: egen, valgt: [0], verdi: 17, r: sp().runde, i: t.i });
    r.trekk(tur, { type: "stjel", k: egen, valgt: [0], r: sp().runde, i: t.i });
    r.trekk(tur, { type: "legg", k: String(egen), r: sp().runde, i: t.i });
    r.trekk(tur, [t]);
    r.trekk(tur, "ta");
    const ulovlig = g().bord.findIndex((x, i) => !K.kanTa(g(), tur, egen, [i]));
    if (ulovlig >= 0) r.trekk(tur, { type: "ta", k: egen, valgt: [ulovlig], r: sp().runde, i: t.i });
    if (K.eierBygg(g(), tur) >= 0) r.trekk(tur, { type: "legg", k: egen, r: sp().runde, i: t.i }); // not while one owns a build
    assert.equal(JSON.stringify(fiFelt(sp())), for_, "an illegal move was made");
    r.trekk(tur, t);
    assert.notEqual(JSON.stringify(fiFelt(sp())), for_, `the legal move was not made (${JSON.stringify(t)})`);
    const etter = JSON.stringify(fiFelt(sp()));
    r.trekk(tur, t); // the same move once more (a double tap, a slow line)
    assert.equal(JSON.stringify(fiFelt(sp())), etter, "a doubled move was made twice");
    assert.ok(K.hel(g()));
    typer.add(t.type);
    trekk++;
    if (trekk % 11 === 0 && g().fase === "spill") {
      fiSkjult(r.tlf, `move ${trekk}`);
      likt(a, b, fiFelt);
      likt(a, c, fiFelt);
    }
  }
  assert.ok(a.def.nett.ferdig(a.S), "the match did not end");
  assert.ok(sp().poeng.some((x) => x >= 11));
  assert.ok(typer.has("ta") && typer.has("legg"), "cards were taken and laid out");
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(0, { n: sp().runde + 1 }); // after the match: no more deals
  assert.equal(g().fase, "ferdig");
  likt(a, b, fiFelt);
  likt(a, c, fiFelt);
  for (const p of r.tlf) assert.match(p.def.skjermer.runde.vis(p.S), /ka-tabell/);
  const sen = r.sen(1);
  likt(a, sen, fiFelt);
  assert.equal(sen.S.spill.ferdig, true, "a finished match, replayed: straight to the result");
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
  assert.match(sen.def.skjermer.slutt.vis(sen.S), /vinner/);
  // The same seed and the same moves: the same match in another room. Another seed: another deal.
  const r2 = rom("fiskeren", 3, { mal: "11" });
  for (const [s, t] of r.logg) r2.trekk(s, t);
  likt(a, r2.tlf[2], fiFelt);
  assert.notDeepEqual(somJson(rom("fiskeren", 3, { mal: "11" }, 777).tlf[0].S.spill.r.bunke), somJson(rom("fiskeren", 3, { mal: "11" }).tlf[0].S.spill.r.bunke));
  // Two and four at the table; a setup the game does not offer: the usual one.
  const to = rom("fiskeren", 2, { mal: "7" });
  assert.equal(to.tlf[0].S.spill.mal, "21");
  assert.equal(to.tlf[0].S.spill.r.hender.length, 2);
  assert.equal(to.tlf[0].S.spill.r.bunke.length, 40);
  assert.equal((to.tlf[1].def.skjermer.spill.vis(to.tlf[1].S).match(/class="ka-sete[ "]/g) || []).length, 1);
  const fire = rom("fiskeren", 4, { mal: "21" });
  assert.equal(fire.tlf[0].S.spill.r.hender.length, 4);
  assert.equal(fire.tlf[0].S.spill.r.bunke.length, 32);
  fiSkjult(fire.tlf, "four at the table");
  // A build is a move too: a deal where seat 0 can build seven with a two on a five (and holds a seven).
  const bygg = rom("fiskeren", 2, { mal: "21" });
  for (const p of bygg.tlf) {
    const x = p.S.spill.r;
    const K0 = (s, v) => s * 13 + v - 1;
    const hender = [[K0(1, 2), K0(1, 7), K0(3, 12), K0(3, 13)], [K0(2, 3), K0(2, 4), K0(2, 12), K0(2, 13)]];
    const bord = [K0(0, 5), K0(0, 9), K0(0, 11), K0(1, 11)];
    const brukt = new Set([...hender.flat(), ...bord]);
    Object.assign(x, { giver: 1, tur: 0, hender, bord: bord.map((k) => ({ t: "k", k })), bunke: Array.from({ length: 52 }, (_, k) => k).filter((k) => !brukt.has(k)) });
  }
  const sb = () => bygg.tlf[0].S.spill;
  bygg.trekk(0, { type: "bygg", k: 14, valgt: [0], verdi: 8, dobbel: false, r: 1, i: 0 }); // not the sum
  assert.equal(sb().r.bord.length, 4);
  bygg.trekk(0, { type: "bygg", k: 14, valgt: [0], verdi: 7, dobbel: false, r: 1, i: 0 });
  assert.deepEqual(somJson(sb().r.bord[0]), { t: "b", kort: [4, 14], verdi: 7, eier: 0, dobbel: false });
  assert.equal(sb().r.tur, 1);
  for (const p of bygg.tlf) assert.match(p.def.skjermer.spill.vis(p.S), p.meg === 0 ? /Bygg 7<small>ditt<\/small>/ : /Bygg 7<small>[^<]+<\/small>/, "the build says whose it is");
  likt(bygg.tlf[0], bygg.tlf[1], fiFelt);
});

test("Fiskeren: a seat that is left is played on by the phone, so every deal stays four cards to each and the round and the match are finished – in its turn, out of its turn and between rounds; it cannot win", () => {
  const { Kasino: K, Mobil } = regler("fiskeren", "Fiskeren");
  const neste = (r) => {
    const [s, t] = fiTrekk(r.tlf[0].S.spill, Mobil);
    r.trekk(s, t);
  };
  // 1 In its own turn.
  const r = rom("fiskeren", 3, { mal: "21" });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const g = () => sp().r;
  for (let n = 0; n < 12 && !(g().tur === 1 && fiNr(g()) >= 3); n++) neste(r);
  assert.equal(g().tur, 1);
  const nr = fiNr(g());
  const hand = g().hender[1].length;
  r.borte(1);
  assert.deepEqual(somJson(sp().borte), [1]);
  assert.equal(fiNr(g()), nr + 1, "the phone made the seat's move – only that, the next seat is a person");
  assert.ok(g().hender[1].length === hand - 1 || g().deling > 1);
  assert.equal(g().tur, 2);
  assert.ok(K.hel(g()), "every card still once: nothing is taken out of the round");
  r.borte(1); // twice: nothing more
  assert.deepEqual(somJson(sp().borte), [1]);
  likt(a, b, fiFelt);
  likt(a, c, fiFelt);
  for (const p of [a, c]) assert.match(p.def.skjermer.spill.vis(p.S), /Mobilen spiller/, "the seat says who plays it now");
  for (let steg = 0; steg < 3000 && !a.def.nett.ferdig(a.S); steg++) {
    if (g().fase === "ferdig") {
      assert.equal(g().tatt.flat().length, 52);
      r.trekk(1, { n: sp().runde + 1 }); // the seat that left deals nothing
      assert.equal(g().fase, "ferdig");
      r.trekk(steg % 2 ? 0 : 2, { n: sp().runde + 1 });
      assert.ok(g().hender.every((h) => h.length === 4) || g().tur !== 1, "the seat is dealt in as before");
      continue;
    }
    const [tur, t] = fiTrekk(sp(), Mobil);
    assert.ok(tur === 0 || tur === 2, "the seat that left never has the turn");
    for (const p of [a, c]) assert.equal(p.def.nett.tur(p.S), tur);
    const for_ = JSON.stringify(fiFelt(sp()));
    r.trekk(1, { ...t }); // the seat that left: ignored
    assert.equal(JSON.stringify(fiFelt(sp())), for_);
    r.trekk(tur, t);
    assert.ok(K.hel(g()));
  }
  assert.ok(a.def.nett.ferdig(a.S), "the two who stayed finished the match");
  assert.ok(sp().runde >= 2);
  likt(a, c, fiFelt);
  likt(a, r.sen(2), fiFelt);
  // The seat that left cannot win, whatever its points.
  a.S.spill = Object.assign(a.S.spill, { poeng: [19, 24, 15], ferdig: true });
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /Du vinner!/);
  assert.match(slutt, /Forlot kampen/);

  // 2 Out of its turn: nothing happens until the turn comes to it – then the phone plays at once.
  const r2 = rom("fiskeren", 4, { mal: "21" });
  const s2 = () => r2.tlf[0].S.spill;
  const forste = s2().r.tur;
  const gar = (forste + 2) % 4;
  const for2 = JSON.stringify(s2().r);
  r2.borte(gar);
  assert.equal(JSON.stringify(s2().r), for2, "not its turn: the table is as it was");
  neste(r2);
  assert.equal(s2().r.tur, (forste + 1) % 4);
  neste(r2);
  assert.equal(s2().r.tur, (forste + 3) % 4, "the phone played for the seat and the turn went on");
  assert.equal(fiNr(s2().r), 3);
  // Two of four leave, one after the other: the two who stay play every round to its end.
  r2.borte((forste + 3) % 4);
  assert.equal(s2().r.tur, forste);
  for (let n = 0; n < 200 && s2().r.fase !== "ferdig"; n++) {
    assert.ok(s2().r.tur === forste || s2().r.tur === (forste + 1) % 4);
    neste(r2);
  }
  assert.equal(s2().r.fase, "ferdig");
  assert.equal(s2().r.tatt.flat().length, 52);
  assert.equal(s2().r.deling, 3, "three deals of four cards to each of the four seats");
  // 3 Between two rounds: the next round deals the seat in, and the phone plays it from its first card.
  r2.trekk(forste, { n: 2 });
  assert.equal(s2().runde, 2);
  assert.equal(s2().r.hender.length, 4);
  for (let n = 0; n < 200 && s2().r.fase !== "ferdig"; n++) neste(r2);
  assert.equal(s2().r.tatt.flat().length, 52);
  const igjen = r2.tlf.filter((p) => p.meg === forste || p.meg === (forste + 1) % 4);
  likt(igjen[0], igjen[1], fiFelt);
  likt(igjen[0], r2.sen(igjen[1].meg), fiFelt);
});

test("Fiskeren: on a live page another player's move is shown first – the card and what it goes for – and then made; the state is whole at once, nothing can be tapped meanwhile, one's own move is drawn at once, and the next round brings a phone back from the round's points", () => {
  const { Kasino: K, Mobil } = regler("fiskeren", "Fiskeren");
  const OPPSETT = { mal: "21" };
  const r = rom("fiskeren", 3, OPPSETT);
  const { c, spill, neste, kjor, hendt, koe } = livePage(r, 0, 20261115, OPPSETT);
  const b = r.tlf[1];
  const sp = () => c.S.spill;
  const g = () => sp().r;
  const sendt = [];
  c.R.nett.send = (t) => (sendt.push(t), true);
  c.R.arkApent = () => false;
  const byttet = [];
  c.R.gaTil = (navn) => {
    byttet.push(navn);
    c.S.skjerm = navn;
  };
  const html = () => c.def.skjermer.spill.vis(c.S);
  const el = (v) => ({ dataset: { v: String(v) }, classList: { add() {}, remove() {} } });
  const H = c.def.handlinger;
  let andres = 0;
  let egne = 0;
  let mobilens = 0;
  let runder = 0;
  let borte = false;
  for (let steg = 0; steg < 400 && runder < 1; steg++) {
    if (g().fase === "ferdig") {
      // The live phone is reading the round's points when another one deals: back to the table.
      while (neste());
      H.poeng(el(""), null, c.S);
      assert.deepEqual(byttet.splice(0), ["runde"]);
      assert.match(c.def.skjermer.runde.vis(c.S), /ka-tabell/);
      spill(2, { n: sp().runde + 1 });
      assert.deepEqual(byttet.splice(0), ["spill"]);
      likt(c, b, fiFelt);
      runder++;
      continue;
    }
    if (!borte && fiNr(g()) >= 9 && g().tur === 0) {
      // Seat 1 leaves while it is the live phone's turn: nothing to show yet; after the live
      // phone's own move the phone thinks for the seat, shows its card and plays it.
      borte = true;
      spill(1, { $: "borte" });
      likt(c, b, fiFelt);
      assert.equal(koe.length, 0, "nothing is waiting: it was not the seat's turn");
      assert.match(html(), /Mobilen spiller/);
    }
    const [tur, t] = fiTrekk(sp(), Mobil);
    const forBord = JSON.stringify(g().bord);
    const forNr = fiNr(g());
    const tegnet = hendt.tegnet;
    if (tur === 0) {
      // The live phone's own move: sent from its buttons, drawn at once when the room sends it back.
      if (egne < 6) {
        H.kort(el(t.k), null, c.S);
        if (t.type === "legg") H.legg(el(""), null, c.S);
        else if (t.type === "ta") {
          for (const i of t.valgt) H.bord(el(i), null, c.S);
          H.ta(el(""), null, c.S);
        }
        if (t.type !== "bygg") assert.deepEqual(somJson(sendt.splice(0)), [somJson(t)], "the tap sends the move with the round's and the move's number");
        sendt.length = 0;
      }
      spill(0, t);
      egne++;
      likt(c, b, fiFelt);
      assert.ok(hendt.tegnet > tegnet);
      const etter = html();
      assert.doesNotMatch(etter, /class="ka-vist"/, "one's own move is not shown first");
      if (fiNr(g()) > forNr + 1) {
        // The phone played for the seat that left right after: that move waits for the screen.
        mobilens++;
        assert.match(etter, /ka-hand"/, "the hand is closed while the phone's move is on its way");
        assert.ok(neste(), "the phone thinks first");
        assert.match(html(), /class="ka-vist"/, "… then shows its card");
        while (neste());
        assert.doesNotMatch(html(), /class="ka-vist"/);
      }
      while (neste());
      continue;
    }
    spill(tur, t);
    andres++;
    likt(c, b, fiFelt); // the live page and the replaying phone: the same state, at once
    // The page shows the table as it was, with the card that is being played and what it goes for …
    const vist = html();
    assert.match(vist, /class="ka-vist"/, "the other player's card is shown first");
    assert.equal((vist.match(/data-h="bord"/g) || []).length, JSON.parse(forBord).length, "the table is still as it was");
    if (t.valgt) assert.equal((vist.match(/class="ka-ting[^"]* mal/g) || []).length, t.valgt.length, "what the card goes for is marked");
    assert.doesNotMatch(vist, /ka-hand min-tur/);
    // … nothing can be tapped meanwhile …
    if (g().hender[0].length) H.kort(el(g().hender[0][0]), null, c.S);
    H.bord(el(0), null, c.S);
    H.ta(el(""), null, c.S);
    H.legg(el(""), null, c.S);
    H.poeng(el(""), null, c.S);
    assert.deepEqual(sendt, []);
    assert.deepEqual(byttet, []);
    assert.equal(sp().valgt, null, "no card was picked while the other's move was shown");
    // … and then it happens on the screen too.
    const tegnetFor = hendt.tegnet;
    while (neste());
    assert.ok(hendt.tegnet > tegnetFor);
    assert.doesNotMatch(html(), /class="ka-vist"/);
    likt(c, b, fiFelt); // showing changed nothing in the state
    if (g().fase === "spill" && g().tur === 0) assert.match(html(), /ka-hand min-tur/, "caught up: the hand is open");
  }
  assert.ok(runder >= 1 && andres >= 8 && egne >= 6, `a round was played (${andres}, ${egne})`);
  assert.ok(borte && mobilens >= 1, "the phone's move for the seat that left was shown");
  assert.ok(kjor(), "no timer is left ticking");
});

// ---------- Hjerteknuseren, Makkeren and Fiskeren: what the review of the three found ----------

// The rows of «Kåringen» on the net, as a page shows them.
const kaaringRader = (html) =>
  [...html.matchAll(/<li class="([^"]*)">([\s\S]*?)<\/li>/g)].map(([, kl, inn]) => ({
    leder: /\bleder\b/.test(kl),
    forlot: /Forlot kampen/.test(inn),
    plass: (inn.match(/class="plass-nr">([^<]*)</) || [])[1],
    sum: Number((inn.match(/class="sum">(-?\d+)</) || [])[1]),
  }));
// A match in which the seat that left (seat 1, at once) is the one that reaches the target, and no
// seat still there has: the first seed that gives one. spillUt(r) plays the room's match to its end.
function forlattNarMalet(id, oppsett, spillUt, mal) {
  for (let fro = 1; fro <= 80; fro++) {
    const r = rom(id, 3, oppsett, 20261200 + fro);
    r.borte(1);
    spillUt(r);
    const sp = r.tlf[0].S.spill;
    if (r.tlf[0].def.nett.ferdig(r.tlf[0].S) && sp.poeng[1] >= mal && sp.poeng.every((x, p) => p === 1 || x < mal)) return r;
  }
  return assert.fail(`${id}: no match in which the seat that left reaches the target alone`);
}
// The match is over on every phone – also one that comes late – and «Kåringen» names the best of
// those still there: best(points of the seats still there) is the winning number of points.
function forlattVinnerIkke(r, felt, beste) {
  const [a, , c] = r.tlf;
  const sen = r.sen(0);
  const poeng = somJson(a.S.spill.poeng);
  const igjen = poeng.map((x, p) => p).filter((p) => p !== 1);
  const best = beste(igjen.map((p) => poeng[p]));
  const vinnere = igjen.filter((p) => poeng[p] === best);
  for (const p of [a, c, sen]) {
    assert.equal(p.def.nett.ferdig(p.S), true, "the match is over");
    likt(a, p, felt);
    const html = p.def.skjermer.slutt.vis(p.S);
    const rader = kaaringRader(html);
    assert.equal(rader.length, poeng.length);
    const forlot = rader.filter((x) => x.forlot);
    assert.equal(forlot.length, 1, "the seat that left is marked");
    assert.equal(forlot[0].sum, poeng[1]);
    assert.equal(forlot[0].leder, false, "it reached the target, and it does not win");
    assert.equal(forlot[0].plass, "–");
    assert.deepEqual(rader.filter((x) => x.leder).map((x) => x.sum), vinnere.map(() => best), "the best of those still there wins");
    assert.match(html, vinnere.includes(p.meg) ? /<h1[^>]*>Du (vinner!|og )/ : /<h1[^>]*>(?!Du )[^<]* vinner!/, `the title on seat ${p.meg}`);
  }
  assert.equal(sen.def.nett.skjerm(sen.S), "slutt");
}

test("Hjerteknuseren: two passes sent at the same moment – the one the room drops is sent again by itself, the cards are on their way meanwhile (the button is not live twice), and a pass that arrived is never sent twice", () => {
  const { Mobil } = regler("hjerteknuseren", "Hjerteknuseren");
  const OPPSETT = { mal: "50", niva: 2 };
  const el = (v) => ({ dataset: { v: String(v) }, classList: { add() {}, remove() {} } });
  // The live phone on seat 1, with a line as the kit has it: one move on its way at a time, and it
  // asks for the next place in the room's list.
  const medLinje = () => {
    const r = rom("hjerteknuseren", 3, OPPSETT);
    const { c, spill } = livePage(r, 1, 20261115, OPPSETT);
    const linje = { paVei: null, sendt: [] };
    c.R.nett.venter = () => linje.paVei != null;
    c.R.nett.send = (t) => {
      if (linje.paVei != null) return false;
      linje.paVei = r.logg.length;
      linje.sendt.push([linje.paVei, somJson(t)]);
      return true;
    };
    const okt = { n: null, gjenspill: false, meg: 1, kamp: 1, fro: 20261115, oppsett: OPPSETT, antall: 3, ute: [], rng: null };
    const etter = () => void (c.def.nett.etter && c.def.nett.etter(c.S, okt));
    return {
      r,
      c,
      linje,
      etter,
      // A move from the room, as the kit plays it: a move of ours that asked for this place is not
      // on its way any more; then the game's trekk and etter.
      fraRommet(sete, t) {
        if (linje.paVei != null && linje.paVei <= r.logg.length) linje.paVei = null;
        spill(sete, t);
        etter();
      },
      // The room's «utdatert» for a move that came too late: nothing is on its way, the screen, etter.
      utdatert() {
        linje.paVei = null;
        c.R.vis();
        etter();
      },
      // The room's «fort» (or a line that swallowed it): nothing is on its way, the screen.
      mistet() {
        linje.paVei = null;
        c.R.vis();
      },
      html: () => c.def.skjermer.spill.vis(c.S),
    };
  };
  const knappAv = (html) => /<button[^>]*data-h="gi"[^>]* disabled/.test(html);
  const loftet = (html) => (html.match(/class="hj-hk[^"]* valgt/g) || []).length;
  const handApen = (html) => /class="hj-hand[^"]* gir/.test(html);

  const { r, c, linje, etter, fraRommet, utdatert, html } = medLinje();
  const g = () => c.S.spill.r;
  const H = c.def.handlinger;
  const mine = somJson(Mobil.velgGi(somJson(g()), 1, 2, () => 0));
  for (const k of mine) H.kort(el(k), null, c.S);
  assert.ok(handApen(html()) && !knappAv(html()) && loftet(html()) === 3, "three chosen: the button is live");
  H.gi(el(""), null, c.S);
  assert.deepEqual(linje.sendt, [[0, { g: mine, r: 1 }]]);
  // On their way: the button is off, the hand is closed, the three cards stay lifted, and neither
  // another tap on the button nor one on a card does anything.
  assert.ok(knappAv(html()), "the button is off while the cards are on their way");
  assert.ok(!handApen(html()));
  assert.equal(loftet(html()), 3);
  assert.match(html(), /Venter på de andre/);
  H.gi(el(""), null, c.S);
  H.kort(el(mine[0]), null, c.S);
  assert.equal(linje.sendt.length, 1);
  assert.deepEqual(somJson(c.S.spill.valgt), mine);
  etter();
  assert.equal(linje.sendt.length, 1, "nothing came in between: nothing goes again");
  // Seat 0 tapped at the same moment and got the place: the room plays its pass and drops ours.
  fraRommet(0, { g: somJson(Mobil.velgGi(somJson(g()), 0, 2, () => 0)), r: 1 });
  assert.equal(g().gitt[1], null, "our pass has not arrived");
  assert.deepEqual(linje.sendt, [[0, { g: mine, r: 1 }], [1, { g: mine, r: 1 }]], "it is sent again by itself, for the next place");
  assert.ok(knappAv(html()) && !handApen(html()) && loftet(html()) === 3, "still on their way");
  // The room's «utdatert» for the first one comes after: nothing more goes, and the button stays off.
  utdatert();
  assert.equal(linje.sendt.length, 2);
  assert.ok(knappAv(html()), "the button is not live a second time");
  H.gi(el(""), null, c.S);
  etter();
  etter();
  assert.equal(linje.sendt.length, 2, "once per move that came in between – never in a loop");
  // Seat 2 gets in before us once more: again.
  fraRommet(2, { g: somJson(Mobil.velgGi(somJson(g()), 2, 2, () => 0)), r: 1 });
  assert.equal(g().fase, "gi");
  assert.deepEqual(linje.sendt[2], [2, { g: mine, r: 1 }]);
  utdatert();
  assert.equal(linje.sendt.length, 3);
  // Now it arrives: the cards change hands, and it is never sent again.
  fraRommet(1, { g: mine, r: 1 });
  assert.equal(linje.paVei, null);
  assert.equal(g().fase, "spill", "everyone has passed");
  assert.ok(mine.every((k) => !g().hender[1].includes(k)));
  etter();
  utdatert();
  assert.equal(linje.sendt.length, 3, "a pass that arrived is never sent twice");
  likt(c, r.tlf[0], hjFelt);

  // A pass the room dropped for another reason (too fast, a lost line): nobody took its place, so
  // nothing goes by itself – the button is live again, with the three cards still chosen.
  const to = medLinje();
  const g2 = () => to.c.S.spill.r;
  const mine2 = somJson(Mobil.velgGi(somJson(g2()), 1, 2, () => 0));
  for (const k of mine2) to.c.def.handlinger.kort(el(k), null, to.c.S);
  to.c.def.handlinger.gi(el(""), null, to.c.S);
  assert.ok(knappAv(to.html()));
  to.mistet();
  assert.equal(to.linje.sendt.length, 1);
  assert.ok(!knappAv(to.html()) && handApen(to.html()) && loftet(to.html()) === 3, "the button is back");
  to.c.def.handlinger.gi(el(""), null, to.c.S);
  assert.equal(to.linje.sendt.length, 2);
  to.fraRommet(1, { g: mine2, r: 1 });
  assert.deepEqual(somJson(g2().gitt[1]), mine2);
  assert.match(to.html(), /Venter på de andre/);
  // A new match in the room («Ny kamp», or the list read again): nothing from before is owed.
  const tre = medLinje();
  for (const k of somJson(Mobil.velgGi(somJson(tre.c.S.spill.r), 1, 2, () => 0))) tre.c.def.handlinger.kort(el(k), null, tre.c.S);
  tre.c.def.handlinger.gi(el(""), null, tre.c.S);
  tre.linje.paVei = null;
  tre.c.def.nett.start(tre.c.S, { n: null, gjenspill: true, meg: 1, kamp: 2, fro: 777, oppsett: OPPSETT, antall: 3, ute: [], rng: null });
  tre.etter();
  assert.equal(tre.linje.sendt.length, 1, "the old pass is not sent into the new match");
});

test("Hjerteknuseren: a seat that was left can end the match by reaching the limit – the match is over, and the best of those still there wins, the same on every phone", () => {
  const { Mobil } = regler("hjerteknuseren", "Hjerteknuseren");
  const spillUt = (r) => {
    const a = r.tlf[0];
    for (let steg = 0; steg < 6000 && !a.def.nett.ferdig(a.S); steg++) {
      const sp = a.S.spill;
      const g = sp.r;
      if (g.fase === "ferdig") r.trekk(steg % 2 ? 0 : 2, { n: sp.runde + 1 });
      else if (g.fase === "gi") {
        for (const s of [0, 2]) if (!g.gitt[s]) r.trekk(s, { g: somJson(Mobil.velgGi(somJson(g), s, 2, () => 0)), r: sp.runde });
      } else r.trekk(g.tur, { k: Mobil.velgKort(somJson(g), g.tur, 2, () => 0), r: sp.runde, s: g.stikkNr });
    }
  };
  const r = forlattNarMalet("hjerteknuseren", { mal: "50", niva: 2 }, spillUt, 50);
  // Fewest points win in hearts: the seat that left is last here whatever happens – what is pinned
  // is that its points end the match.
  forlattVinnerIkke(r, hjFelt, (poeng) => Math.min(...poeng));
});

test("Makkeren: a seat that was left can end the match by reaching the target – the match is over, and the best of those still there wins, the same on every phone", () => {
  const { Mobil } = regler("makkeren", "Makkeren");
  const spillUt = (r) => {
    const a = r.tlf[0];
    for (let steg = 0; steg < 6000 && !a.def.nett.ferdig(a.S); steg++) {
      const sp = a.S.spill;
      if (sp.r.fase === "ferdig") r.trekk(steg % 2 ? 0 : 2, { n: sp.runde + 1 });
      else r.trekk(...maTrekk(sp, Mobil));
    }
  };
  const r = forlattNarMalet("makkeren", { mal: "26", niva: 2 }, spillUt, 26);
  const sp = r.tlf[0].S.spill;
  assert.equal(Math.max(...sp.poeng), sp.poeng[1], "the seat that left has the most points");
  forlattVinnerIkke(r, maFelt, (poeng) => Math.max(...poeng));
});

test("Fiskeren: a seat that was left can end the match by reaching the target – the match is over, and the best of those still there wins, the same on every phone", () => {
  const { Mobil } = regler("fiskeren", "Fiskeren");
  const spillUt = (r) => {
    const a = r.tlf[0];
    for (let steg = 0; steg < 6000 && !a.def.nett.ferdig(a.S); steg++) {
      const sp = a.S.spill;
      if (sp.r.fase === "ferdig") r.trekk(steg % 2 ? 0 : 2, { n: sp.runde + 1 });
      else r.trekk(...fiTrekk(sp, Mobil));
    }
  };
  const r = forlattNarMalet("fiskeren", { mal: "11" }, spillUt, 11);
  const sp = r.tlf[0].S.spill;
  assert.equal(Math.max(...sp.poeng), sp.poeng[1], "the seat that left has the most points");
  forlattVinnerIkke(r, fiFelt, (poeng) => Math.max(...poeng));
});

test("Fiskeren: a phone that gets the next move while one is still being shown drops the old picture – the table on the screen is never older than the last move from the room", () => {
  const OPPSETT = { mal: "21" };
  const r = rom("fiskeren", 4, OPPSETT);
  // The live phone is the seat that plays last in the first lap: three moves reach it before its own.
  const forste = r.tlf[0].S.spill.r.tur;
  const jeg = (forste + 3) % 4;
  const { c, spill, neste, kjor } = livePage(r, jeg, 20261115, OPPSETT, 4);
  c.R.arkApent = () => false;
  const b = r.tlf[forste];
  const sp = () => c.S.spill;
  const html = () => c.def.skjermer.spill.vis(c.S);
  // What lies on the table on a page (b replays every move: its page is the match as it is).
  const bord = (h) => [...h.matchAll(/class="ka-ting[^"]*" data-h="bord" data-v="\d+" aria-label="([^"]*)"/g)].map((m) => m[1]);
  const iKampen = () => bord(b.def.skjermer.spill.vis(b.S));
  const vistAv = (h) => (h.match(/class="ka-vist" aria-hidden="true"><span>([^<]*)</) || [])[1];
  // The seat whose turn it is lays out its first card; the timers of the live page are left alone.
  const legg = () => {
    const g = sp().r;
    const s = g.tur;
    spill(s, { type: "legg", k: g.hender[s][0], r: sp().runde, i: fiNr(g) });
    return c.R.navn(s);
  };
  const bord0 = iKampen();
  assert.equal(bord0.length, 4);
  const n1 = legg();
  const bord1 = iKampen();
  assert.equal(bord1.length, 5);
  assert.deepEqual(bord(html()), bord0, "the first move is shown before it happens");
  assert.equal(vistAv(html()), n1);
  // The second move comes while the first is still being shown: the first is on the table at
  // once, and the second is the one being shown.
  const n2 = legg();
  const bord2 = iKampen();
  assert.deepEqual(bord(html()), bord1, "the table on the screen is the one the last move was made on");
  assert.equal(vistAv(html()), n2);
  assert.notEqual(n1, n2);
  // And a third.
  const n3 = legg();
  const bord3 = iKampen();
  assert.deepEqual(bord(html()), bord2);
  assert.equal(vistAv(html()), n3);
  assert.doesNotMatch(html(), /ka-hand min-tur/, "nothing can be played while it is shown");
  // It happens: one step, and the screen is the match – nothing of the older moves is played out.
  assert.ok(neste());
  assert.deepEqual(bord(html()), bord3);
  assert.equal(vistAv(html()), undefined);
  assert.equal(sp().r.tur, jeg);
  assert.match(html(), /ka-hand min-tur/, "caught up: the hand is open");
  assert.ok(kjor(), "no timer is left ticking");
  likt(c, b, fiFelt);
  // A seat that leaves while a move is being shown: the picture is dropped too (the table as it is).
  const mitt = sp().r.hender[jeg][0];
  spill(jeg, { type: "legg", k: mitt, r: sp().runde, i: fiNr(sp().r) });
  kjor();
  const n5 = legg();
  assert.equal(vistAv(html()), n5);
  const neste2 = sp().r.tur;
  spill(neste2 === jeg ? (jeg + 2) % 4 : (neste2 + 1) % 4 === jeg ? (neste2 + 2) % 4 : (neste2 + 1) % 4, { $: "borte" });
  assert.equal(vistAv(html()), undefined, "the move that was being shown is on the table");
  assert.deepEqual(bord(html()), iKampen());
  assert.ok(kjor());
  likt(c, b, fiFelt);
});

test("Hjerteknuseren, Makkeren and Fiskeren: the rules say when the phone takes over a seat – only while at least two people are left – in nb, en and da", () => {
  for (const id of ["hjerteknuseren", "makkeren", "fiskeren"]) {
    const tips = Array.from(telefon(id, 0, { antall: 2 }).def.regler.tips, String);
    const nett = tips.filter((x) => /^På nett /.test(x));
    assert.equal(nett.length, 1, `${id}: one tip about playing on the net`);
    assert.match(nett[0], /så lenge minst to av dere er igjen/, `${id}: «${nett[0]}»`);
    for (const [sprak, vilkar] of [["en", /as long as at least two of you are still in/], ["da", /så længe mindst to af jer er tilbage/]]) {
      const tabell = JSON.parse(readFileSync(join(ROT, "rusj/spill", id, `tekst.${sprak}.json`), "utf8"));
      assert.match(tabell[nett[0]] || "", vilkar, `${id} (${sprak}): «${tabell[nett[0]]}»`);
    }
  }
});

// ---------- Bedreviteren ----------

// Every question as the game lists them (files in name order), and the right option's place on the screen.
function bwAlle(p) {
  const D = p.window.RUSJ_DATA;
  const alle = [];
  Object.keys(D)
    .filter((n) => n.startsWith("sporsmal-"))
    .sort()
    .forEach((n) => D[n].forEach((q) => alle.push(q)));
  return alle;
}

test("Bedreviteren: three phones – the room's questions, one secret answer each, the reveal when all are in, points by stars, a shared lead gets a tie-break; illegal moves ignored", () => {
  const oppsett = { kategorier: ["norge", "natur"], niva: "blandet", lengde: 10, klokke: false };
  const r = rom("bedreviteren", 3, oppsett);
  const [a, b, c] = r.tlf;
  const alle = bwAlle(a);
  const sp = () => a.S.spill;
  const q = () => alle[sp().liste[sp().nr]];
  const riktig = () => sp().rekke[sp().nr].indexOf(q().r);
  const feil = () => (riktig() + 1) % 4;
  assert.equal(sp().nett, true);
  assert.equal(sp().liste.length, 10);
  assert.deepEqual(somJson(sp().liste.map((i) => alle[i].n)), [1, 1, 1, 2, 2, 2, 2, 3, 3, 3], "from easy to hard");
  assert.ok(sp().liste.every((i) => oppsett.kategorier.includes(alle[i].k)), "the host's categories");
  assert.equal(new Set(sp().liste).size, 10);
  assert.equal(sp().reserve.length, 3);
  likt(a, b);
  likt(a, c);
  assert.notDeepEqual(somJson(rom("bedreviteren", 3, oppsett, 7).tlf[0].S.spill.liste), somJson(sp().liste), "another room, other questions");
  assert.deepEqual(somJson(rom("bedreviteren", 2, { kategorier: ["finnes-ikke"], niva: "9", lengde: 3 }).tlf[0].S.spill.liste.length), 10, "a setup the game cannot read: the standard one");
  assert.match(a.def.nett.oppsettTekst(oppsett), /2 kategorier · Blandet · 10 spørsmål$/);
  assert.match(a.def.nett.oppsettTekst({ ...oppsett, klokke: true }), /Klokke på 20 s$/);

  // Question 1: A right, B wrong, C «vet ikke». Nothing is shown before all three are in.
  assert.equal(a.def.nett.tur(a.S), 0, "my turn while I have not answered");
  r.trekk(0, { svar: riktig(), q: 0 });
  r.trekk(0, { svar: feil(), q: 0 }); // one answer per question
  r.trekk(1, { svar: 4, q: 0 }); // no such option
  r.trekk(1, { svar: "0", q: 0 });
  r.trekk(1, { svar: riktig(), q: 1 }); // another question
  r.trekk(1, { neste: 0 }); // not now
  assert.deepEqual(somJson(sp().inn), [riktig(), null, null]);
  assert.equal(sp().fase, "sporsmal");
  assert.equal(a.def.nett.tur(a.S), 1, "then the first one still to answer");
  r.trekk(1, { svar: feil(), q: 0 });
  r.trekk(2, { svar: -1, q: 0 });
  assert.equal(sp().fase, "svar");
  assert.deepEqual(somJson(sp().riktige), [0]);
  assert.deepEqual(somJson(sp().poeng), [1, 0, 0]);
  assert.equal(b.def.nett.tur(b.S), 0, "the host goes on");
  r.trekk(1, { neste: 0 }); // not the leader
  r.trekk(0, { neste: 3 }); // not this step
  assert.equal(sp().nr, 0);
  r.trekk(0, { neste: 0 });
  r.trekk(0, { neste: 0 }); // a double tap
  assert.equal(sp().nr, 1);
  assert.deepEqual(somJson(sp().inn), [null, null, null]);

  // Question 2: the leader shows the answer without C – only after its own answer, and after the first one in.
  r.trekk(0, { vis: 1 });
  r.trekk(1, { svar: riktig(), q: 1 });
  r.trekk(1, { vis: 1 }); // not the leader
  r.trekk(0, { vis: 1 }); // has not answered itself
  assert.equal(sp().fase, "sporsmal");
  r.trekk(0, { svar: riktig(), q: 1 });
  r.trekk(0, { vis: 1 });
  assert.equal(sp().fase, "svar");
  assert.deepEqual(somJson(sp().poeng), [2, 1, 0]);
  r.trekk(2, { svar: riktig(), q: 1 }); // too late
  assert.deepEqual(somJson(sp().poeng), [2, 1, 0]);
  r.trekk(0, { neste: sp().steg });

  // Question 3: only B is right – A and B share the lead from here; both get the rest right.
  for (let nr = 2; nr < 10; nr++) {
    assert.equal(sp().nr, nr);
    r.trekk(0, { svar: nr === 2 ? feil() : riktig(), q: nr });
    r.trekk(2, { svar: feil(), q: nr });
    r.trekk(1, { svar: riktig(), q: nr });
    assert.equal(sp().fase, "svar");
    r.trekk(0, { neste: sp().steg });
  }
  assert.equal(sp().poeng[0], sp().poeng[1]);
  assert.equal(sp().poeng[0], 2 + 4 * 2 + 3 * 3);
  // A tie-break question: only the two who share the lead answer it.
  assert.equal(sp().ferdig, false);
  assert.equal(sp().liste.length, 11);
  assert.deepEqual(somJson(sp().utslag), [0, 1]);
  assert.equal(c.def.nett.tur(c.S), 0, "C is not asked");
  r.trekk(2, { svar: riktig(), q: 10 });
  assert.equal(sp().inn[2], null);
  r.trekk(0, { svar: riktig(), q: 10 });
  r.trekk(1, { svar: -1, q: 10 });
  assert.equal(sp().fase, "svar");
  assert.deepEqual(somJson(sp().riktige), [0]);
  r.trekk(0, { neste: sp().steg });
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(sp().poeng[0], sp().poeng[1] + q().n);
  assert.equal(sp().logg.length, 11);
  r.trekk(0, { neste: sp().steg }); // over
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
});

test("Bedreviteren: a seat that leaves is never waited for and is not ranked, the next seat leads; a tie-break is settled when one of the two leaves", () => {
  const r = rom("bedreviteren", 4, { lengde: 10 });
  const [a, b] = r.tlf;
  const alle = bwAlle(a);
  const sp = () => b.S.spill;
  const riktig = () => sp().rekke[sp().nr].indexOf(alle[sp().liste[sp().nr]].r);
  r.trekk(0, { svar: riktig(), q: 0 });
  r.trekk(1, { svar: riktig(), q: 0 });
  r.trekk(2, { svar: -1, q: 0 });
  assert.equal(sp().fase, "sporsmal", "D has not answered");
  r.borte(3);
  assert.equal(sp().fase, "svar", "D is not waited for");
  assert.deepEqual(somJson(sp().ute), [3]);
  r.trekk(3, { neste: sp().steg }); // gone
  // The host leaves: the next seat leads.
  r.borte(0);
  assert.equal(b.def.nett.tur(b.S), 1);
  r.trekk(1, { neste: sp().steg });
  assert.equal(sp().nr, 1);
  r.trekk(0, { svar: riktig(), q: 1 }); // gone
  r.trekk(1, { svar: riktig(), q: 1 });
  assert.equal(sp().fase, "sporsmal");
  r.trekk(2, { svar: riktig(), q: 1 });
  assert.equal(sp().fase, "svar");
  assert.deepEqual(somJson(sp().riktige), [1, 2]);
  likt(a, b);
  likt(b, r.sen(2));
  // The seat that left keeps its points but is not ranked: B leads alone among those still in.
  assert.equal(sp().poeng[0], 1);
  r.borte(2);
  assert.ok(b.def.nett.ferdig(b.S), "under two: the match is over");

  // A and B share the lead after the last question; B leaves the tie-break: A has won.
  const r2 = rom("bedreviteren", 3, { lengde: 10 });
  const s2 = () => r2.tlf[2].S.spill;
  const riktig2 = () => s2().rekke[s2().nr].indexOf(alle[s2().liste[s2().nr]].r);
  for (let nr = 0; nr < 10; nr++) {
    r2.trekk(0, { svar: riktig2(), q: nr });
    r2.trekk(1, { svar: riktig2(), q: nr });
    r2.trekk(2, { svar: -1, q: nr });
    r2.trekk(0, { neste: s2().steg });
  }
  assert.deepEqual(somJson(s2().utslag), [0, 1]);
  assert.equal(s2().fase, "sporsmal");
  r2.trekk(0, { svar: -1, q: 10 });
  r2.borte(1);
  assert.ok(r2.tlf[2].def.nett.ferdig(r2.tlf[2].S));
  assert.deepEqual(somJson(s2().ute), [1]);
  likt(r2.tlf[0], r2.tlf[2]);
  likt(r2.tlf[0], r2.sen(0));
});

// ---------- Edderkoppen ----------

test("Edderkoppen: three phones – the room's grid, one move per player with the places of its words, the comparison when all are in; anything but a place in the grid's answers is dropped", () => {
  const r = rom("edderkoppen", 3, { stryk: true });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const M = a.def._motor;
  const svar = a.def._svar(sp().r);
  assert.equal(a.S.modus, "nett");
  assert.equal(Array.from(sp().r).length, 16);
  assert.ok(a.window.RUSJ_DATA.rutenett.fri.includes(sp().r), "a grid of the free pool");
  assert.ok(svar.length >= 30);
  likt(a, b);
  const andre = new Set([1, 2, 3, 4, 5, 6].map((fro) => rom("edderkoppen", 2, {}, fro).tlf[0].S.spill.r));
  assert.ok(andre.size > 3, "other rooms, other grids");
  assert.equal(sp().stryk, true);
  assert.equal(rom("edderkoppen", 2, { stryk: false }).tlf[0].S.spill.stryk, false);
  assert.equal(rom("edderkoppen", 2, { stryk: "nei" }).tlf[0].S.spill.stryk, true, "a setup the game cannot read: the standard one");
  assert.equal(a.def.nett.oppsettTekst({ stryk: false }), "Alle ord teller");
  assert.equal(a.def.nett.oppsettTekst({}), "Like ord strykes");

  assert.equal(a.def.nett.tur(a.S), 0, "my turn while my words are not in");
  assert.equal(a.def.nett.skjerm(a.S), "brett");
  // A's words: only whole numbers inside the answer list count, each once – never a text.
  r.trekk(0, { ord: [2, 0, 1, 2, -1, 99999, "3", 1.5, null, "<b>x</b>"] });
  assert.deepEqual(somJson(sp().inn), [[0, 1, 2], null, null]);
  r.trekk(0, { ord: [5] }); // one move per player
  r.trekk(1, { ord: "0,1" }); // not a list
  r.trekk(1, { lukk: 1 }); // has not delivered
  r.trekk(0, { lukk: 2 });
  assert.deepEqual(somJson(sp().inn), [[0, 1, 2], null, null]);
  assert.equal(sp().ferdig, false);
  assert.equal(a.def.nett.skjerm(a.S), "n-venter");
  assert.equal(a.def.nett.tur(a.S), 1, "then the first one still to deliver");
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(b.def.nett.skjerm(b.S), "brett");
  r.trekk(1, { ord: [3, 2] });
  assert.equal(sp().ferdig, false);
  r.trekk(2, { ord: [] });
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(c.def.nett.skjerm(c.S), "kaaring");
  r.trekk(2, { ord: [7] }); // over
  assert.deepEqual(somJson(sp().inn), [[0, 1, 2], [2, 3], []]);
  // «Kåringen» as «Sammen» has it: the word both found is struck out.
  const lister = sp().inn.map((l) => l.map((k) => svar[k]));
  assert.deepEqual(somJson(M.gruppePoeng(lister, sp().stryk)), [M.poeng(svar[0]) + M.poeng(svar[1]), M.poeng(svar[3]), 0]);
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(1));

  // Every answer of the fullest grid fits one move (the room takes 1 KB).
  const flest = Math.max(...a.window.RUSJ_DATA.rutenett.fri.map((g) => a.def._svar(g).length));
  assert.ok(JSON.stringify({ ord: Array.from({ length: flest }, (_, k) => k) }).length < 1000, `${flest} answers`);

  // Two of three have delivered: one of them may show «Kåringen» without the third (it has no words).
  const r2 = rom("edderkoppen", 3, {});
  const s2 = () => r2.tlf[2].S.spill;
  r2.trekk(0, { ord: [4] });
  r2.trekk(1, { ord: [4, 6] });
  r2.trekk(2, { lukk: 1 }); // has not delivered itself
  assert.equal(s2().ferdig, false);
  r2.trekk(1, { lukk: 1 });
  assert.ok(s2().ferdig);
  assert.deepEqual(somJson(s2().inn), [[4], [4, 6], []]);
  likt(r2.tlf[0], r2.sen(2));
  // Two phones: the one who has delivered is enough.
  const r3 = rom("edderkoppen", 2, {});
  r3.trekk(1, { ord: [1] });
  r3.trekk(1, { lukk: 1 });
  assert.ok(r3.tlf[0].def.nett.ferdig(r3.tlf[0].S));
});

test("Edderkoppen: a seat that leaves is never waited for, its words no longer count and strike nobody's", () => {
  const r = rom("edderkoppen", 4, {});
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  r.trekk(0, { ord: [0, 1] });
  r.trekk(3, { ord: [1, 2] });
  r.trekk(1, { ord: [1, 4] });
  r.borte(3);
  assert.deepEqual(somJson(sp().ute), [3]);
  assert.equal(sp().inn[3], null, "its words are gone");
  assert.equal(sp().ferdig, false, "C is still hunting");
  assert.equal(a.def.nett.tur(a.S), 2);
  r.trekk(3, { ord: [7] }); // gone
  r.borte(2); // never delivered: not waited for
  assert.ok(a.def.nett.ferdig(a.S));
  assert.deepEqual(somJson(sp().inn), [[0, 1], [1, 4], null, null]);
  assert.deepEqual(somJson(sp().ute), [3, 2]);
  likt(a, b);
  likt(a, r.sen(1));
  // Nobody has delivered when a seat leaves: the others hunt on.
  const r2 = rom("edderkoppen", 3, {});
  r2.borte(0);
  assert.equal(r2.tlf[1].S.spill.ferdig, false);
  assert.equal(r2.tlf[1].def.nett.tur(r2.tlf[1].S), 1);
  r2.trekk(1, { ord: [0] });
  r2.trekk(1, { lukk: 1 }); // two seats in: the one is enough
  assert.ok(r2.tlf[2].def.nett.ferdig(r2.tlf[2].S));
  // Under two the match is over (the room ends it too).
  const r3 = rom("edderkoppen", 2, {});
  r3.borte(1);
  assert.ok(r3.tlf[0].def.nett.ferdig(r3.tlf[0].S));
});

// ---------- Skjæra ----------

// What the magpie took from the board on the table, and options it did not take.
const skjTatt = (p) => p.S.spill.b.stjalet.map((x) => p.S.spill.b.brett[x]);
const skjBom = (p) => p.S.spill.b.valg.filter((x) => !skjTatt(p).includes(x));

test("Skjæra: three phones – the same board from the room's seed, one move per player with its guesses, points when all are in, harder boards, and tie-break boards for a shared lead", () => {
  const r = rom("skjaera", 3, { niva: "lett", runder: 3, jul: false });
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const tatt = () => somJson(skjTatt(a));
  const bom = () => somJson(skjBom(a));
  assert.equal(sp().modus, "nett");
  assert.equal(sp().b.niva, 0);
  assert.equal(sp().b.brett.length, 4);
  assert.equal(tatt().length, 1);
  likt(a, b);
  likt(a, c);
  const andre = new Set([1, 2, 3, 4, 5, 6].map((fro) => JSON.stringify(rom("skjaera", 2, {}, fro).tlf[0].S.spill.b.brett)));
  assert.ok(andre.size > 3, "other rooms, other boards");
  // The host's setup: how hard, how many boards, the Christmas set. Anything else: the standard.
  const s2 = rom("skjaera", 2, { niva: "vanskelig", runder: 5, jul: true }).tlf[0].S.spill;
  assert.deepEqual([s2.start, s2.runder, s2.jul, s2.b.niva], [6, 5, true, 6]);
  const vanlige = a.window.RUSJ_DATA.ting.temaer.reduce((n, t) => n + t.ting.length, 0); // (the Christmas things come after these)
  assert.ok(s2.b.brett.every((x) => x >= vanlige), "a board of Christmas things");
  assert.ok(sp().b.brett.every((x) => x < vanlige));
  const s3 = rom("skjaera", 2, { niva: "constructor", runder: 4, jul: "ja" }).tlf[0].S.spill;
  assert.deepEqual([s3.start, s3.runder, s3.jul], [0, 3, false]);
  assert.equal(a.def.nett.oppsettTekst({ niva: "middels", runder: 5 }), "Middels · 5 runder");
  assert.equal(a.def.nett.oppsettTekst({ jul: true }), "Lett · 3 runder · 🎄 Julebrett");
  assert.equal(a.def.nett.oppsettTekst(null), "Lett · 3 runder");

  assert.equal(a.def.nett.tur(a.S), 0, "my turn while my guesses are not in");
  assert.equal(b.def.nett.tur(b.S), 1);
  assert.equal(a.def.nett.skjerm(a.S), "brett");
  r.trekk(0, { gjett: tatt(), b: 5 }); // another board
  r.trekk(0, { gjett: String(tatt()[0]), b: 0 }); // not a list
  r.trekk(1, { vis: 0 }); // not the leader
  r.trekk(0, { vis: 0 }); // the leader has not guessed
  r.trekk(0, { neste: 0 }); // no answer to go on from
  assert.deepEqual(somJson(sp().inn), [null, null, null]);
  // A's guess: only things among the options count, each once, as many as were taken – never a text.
  r.trekk(0, { gjett: [tatt()[0], tatt()[0], 99999, "1", -1, null, bom()[0]], b: 0 });
  assert.deepEqual(somJson(sp().inn), [tatt(), null, null]);
  r.trekk(0, { gjett: [bom()[0]], b: 0 }); // one move per player
  assert.deepEqual(somJson(sp().inn), [tatt(), null, null]);
  assert.equal(sp().fase, "brett");
  assert.deepEqual(somJson(sp().poeng), [0, 0, 0], "no points before the answer");
  assert.equal(a.def.nett.tur(a.S), 1, "then the first one still to guess");
  r.trekk(1, { gjett: [bom()[0]], b: 0 });
  r.trekk(2, { gjett: tatt(), b: 0 });
  assert.equal(sp().fase, "svar");
  assert.deepEqual(somJson(sp().poeng), [1, 0, 1]);
  assert.deepEqual(somJson(sp().rundePoeng), [1, 0, 1]);
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 0, "the leader goes on");
  r.trekk(2, { neste: 0 }); // not the leader
  r.trekk(0, { neste: 5 }); // not this step
  r.trekk(1, { gjett: tatt(), b: 0 }); // the answer is out
  assert.equal(sp().nr, 0);
  r.trekk(0, { neste: 0 });
  assert.deepEqual([sp().nr, sp().runde, sp().fase, sp().b.niva], [1, 1, "brett", 1]);
  assert.deepEqual(somJson(sp().inn), [null, null, null]);
  likt(a, b);
  likt(a, r.sen(1));

  // Board 2: the leader shows the answer without waiting for C – after its own guess.
  r.trekk(1, { gjett: tatt(), b: 1 });
  r.trekk(0, { vis: 1 }); // the leader has not guessed
  assert.equal(sp().fase, "brett");
  r.trekk(0, { gjett: tatt(), b: 1 });
  r.trekk(0, { vis: 0 }); // not this board
  r.trekk(0, { vis: 1 });
  assert.equal(sp().fase, "svar");
  assert.equal(sp().inn[2], null);
  assert.deepEqual(somJson(sp().poeng), [2, 1, 1]);
  r.trekk(2, { gjett: tatt(), b: 1 }); // too late
  assert.deepEqual(somJson(sp().poeng), [2, 1, 1]);
  r.trekk(0, { neste: 1 });

  // The last board ends 2–2–2: a tie-break board, two levels harder, for everyone who shares the lead.
  assert.equal(sp().b.niva, 2);
  r.trekk(0, { gjett: [bom()[0]], b: 2 });
  r.trekk(1, { gjett: tatt(), b: 2 });
  r.trekk(2, { gjett: tatt(), b: 2 });
  assert.deepEqual(somJson(sp().poeng), [2, 2, 2]);
  assert.equal(sp().ferdig, false);
  r.trekk(0, { neste: 2 });
  assert.deepEqual([sp().omkamp, sp().b.niva, tatt().length, sp().ferdig], [1, 4, 2, false]);
  assert.deepEqual(somJson(sp().ko), [0, 1, 2]);
  r.trekk(0, { gjett: tatt(), b: 3 });
  r.trekk(1, { gjett: tatt(), b: 3 });
  r.trekk(2, { gjett: [tatt()[0], bom()[0]], b: 3 });
  assert.deepEqual(somJson(sp().poeng), [4, 4, 3]);
  r.trekk(0, { neste: 3 });
  // The next one is between A and B: C watches, is not waited for, and its guesses do not count.
  assert.deepEqual([sp().omkamp, sp().b.niva], [2, 6]);
  assert.deepEqual(somJson(sp().ko), [0, 1]);
  r.trekk(2, { gjett: tatt(), b: 4 });
  assert.equal(sp().inn[2], null);
  assert.equal(c.def.nett.tur(c.S), 0);
  r.trekk(0, { gjett: tatt(), b: 4 });
  assert.equal(c.def.nett.tur(c.S), 1);
  r.trekk(1, { gjett: [tatt()[0], bom()[0]], b: 4 });
  assert.deepEqual(somJson(sp().poeng), [6, 5, 3]);
  assert.equal(sp().ferdig, false);
  r.trekk(0, { neste: 4 });
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(c.def.nett.skjerm(c.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  r.trekk(0, { neste: 5 }); // over
  likt(a, b);
  likt(a, c);
  likt(a, r.sen(2));
});

test("Skjæra: a seat that leaves is never waited for and the next seat leads; alone at the top of a tie-break it is settled; three tie-break boards at the most", () => {
  const r = rom("skjaera", 4, { niva: "middels", runder: 3 });
  const [a, b] = r.tlf;
  const sp = () => b.S.spill;
  const alle = (hvem, nr) => hvem.forEach((s) => r.trekk(s, { gjett: skjTatt(b), b: nr }));
  assert.equal(sp().b.niva, 3);
  alle([0, 1, 3], 0);
  assert.equal(sp().fase, "brett", "C is still guessing");
  assert.equal(a.def.nett.tur(a.S), 2);
  r.borte(2);
  assert.equal(sp().fase, "svar", "not waited for");
  assert.deepEqual(somJson(sp().poeng), [1, 1, 0, 1]);
  r.trekk(2, { gjett: skjTatt(b), b: 0 }); // gone
  // The host leaves: the next seat leads.
  r.trekk(1, { neste: 0 }); // not yet the leader
  r.borte(0);
  assert.equal(sp().ferdig, false);
  assert.equal(b.def.nett.tur(b.S), 1);
  r.trekk(3, { neste: 0 });
  assert.equal(sp().nr, 0);
  r.trekk(1, { neste: 0 });
  assert.equal(sp().nr, 1);
  alle([1], 1);
  r.trekk(3, { gjett: [skjBom(b)[0]], b: 1 });
  r.trekk(1, { neste: 1 });
  alle([1, 3], 2);
  assert.deepEqual(somJson(sp().poeng), [1, 4, 0, 2]); // (the middle board had two things to find)
  r.trekk(1, { neste: 2 });
  assert.ok(b.def.nett.ferdig(b.S), "B leads alone among those still in");
  assert.deepEqual(somJson(sp().ute), [2, 0]);
  likt(b, r.tlf[3]);
  likt(b, r.sen(3));

  // A and B share the lead, C is last: B leaves on the tie-break board, and it is settled.
  const r2 = rom("skjaera", 3, { runder: 3 });
  const s2 = () => r2.tlf[0].S.spill;
  for (let nr = 0; nr < 3; nr++) {
    [0, 1].forEach((s) => r2.trekk(s, { gjett: skjTatt(r2.tlf[0]), b: nr }));
    r2.trekk(2, { gjett: [skjBom(r2.tlf[0])[0]], b: nr });
    r2.trekk(0, { neste: nr });
  }
  assert.deepEqual([s2().omkamp, s2().ferdig], [1, false]);
  assert.deepEqual(somJson(s2().ko), [0, 1]);
  r2.trekk(0, { gjett: skjTatt(r2.tlf[0]), b: 3 });
  r2.borte(1);
  assert.ok(s2().ferdig);
  assert.deepEqual(somJson(s2().poeng), [3, 3, 0], "no points for a board that was never answered");
  likt(r2.tlf[0], r2.tlf[2]);
  likt(r2.tlf[0], r2.sen(2));
  // A seat that leaves a board the others have answered: the answer comes.
  const r4 = rom("skjaera", 3, {});
  [0, 1].forEach((s) => r4.trekk(s, { gjett: skjTatt(r4.tlf[0]), b: 0 }));
  r4.borte(2);
  assert.equal(r4.tlf[0].S.spill.fase, "svar");
  // Under two the match is over (the room ends it too).
  r4.borte(1);
  assert.ok(r4.tlf[0].def.nett.ferdig(r4.tlf[0].S));

  // Two who find everything: three rounds, three tie-break boards (the hardest level at the most), a shared win.
  const r3 = rom("skjaera", 2, { niva: "vanskelig", runder: 3 });
  const s3 = () => r3.tlf[1].S.spill;
  const nivaer = [];
  for (let nr = 0; nr < 6; nr++) {
    nivaer.push(s3().b.niva);
    assert.equal(s3().ferdig, false);
    [1, 0].forEach((s) => r3.trekk(s, { gjett: skjTatt(r3.tlf[1]), b: nr }));
    r3.trekk(0, { neste: nr });
  }
  assert.deepEqual(nivaer, [6, 7, 8, 10, 11, 11]);
  assert.ok(s3().ferdig);
  assert.equal(s3().omkamp, 3);
  assert.equal(s3().poeng[0], s3().poeng[1]);
  likt(r3.tlf[0], r3.tlf[1]);
});

// Bingoballen: the seats still in whose card has the goal with the balls drawn so far.
const bbHar = (p, maal) => {
  const sp = p.S.spill;
  const k = p.def.kjerne;
  return Array.from({ length: sp.antall }, (_, i) => i).filter((i) => !sp.ute.includes(i) && k.oppfyller(k.sjekkBrett(sp.fro, i, sp.rekke.slice(0, sp.trukket)), maal));
};
// The caller draws until a seat has the goal; that seat's number.
const bbTrekkTil = (r, p, maal, leder) => {
  for (;;) {
    const har = bbHar(p, maal);
    if (har.length) return har[0];
    assert.ok(p.S.spill.trukket < 75, "the drum is empty and nobody has " + maal);
    r.trekk(leder, { ball: p.S.spill.trukket });
  }
};

test("Bingoballen: three phones – the room calls the balls, a wrong «Bingo!» is told and the game goes on, a right one wins the goal", () => {
  const r = rom("bingoballen", 3, {});
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const k = a.def.kjerne;
  assert.equal(a.def.nett.min, 3);
  assert.equal(a.def.nett.maks, 20);
  assert.deepEqual(somJson(a.def.nett.oppsett(a.S)), {}, "nothing of the host's own setup goes to the room");
  // The same 75 balls in the same order on every phone, and a card of its own for every seat.
  assert.deepEqual([...sp().rekke].sort((x, y) => x - y), Array.from({ length: 75 }, (_, i) => i + 1));
  likt(a, b);
  const brett = [0, 1, 2].map((i) => somJson(k.tallbrett(sp().fro, i)));
  assert.equal(new Set(brett.map((x) => x.join())).size, 3);
  assert.equal(rom("bingoballen", 3, {}, 7).tlf[0].S.spill.rekke.join() === sp().rekke.join(), false, "another room, another order");
  assert.equal(a.def.nett.tur(a.S), 0);

  // Only the caller draws, one ball per move (a double tap counts once).
  r.trekk(1, { ball: 0 });
  r.trekk(0, { ball: 1 });
  r.trekk(0, { ball: "0" });
  r.trekk(0, {});
  r.trekk(0, null);
  assert.equal(sp().trukket, 0);
  r.trekk(0, { ball: 0 });
  r.trekk(0, { ball: 0 });
  assert.equal(sp().trukket, 1);

  // A shout too early: every phone knows it is wrong and how much is missing – and the game goes on.
  r.trekk(1, { bingo: 0, maal: "rekke", ved: 1 });
  assert.deepEqual([sp().rop.sete, sp().rop.ok, sp().fase, sp().ropt[1]], [1, false, "trekk", 1]);
  assert.ok(sp().rop.mangler >= 3 && sp().rop.mangler <= 4, "the centre is free: three or four numbers short of a line");
  r.trekk(1, { bingo: 1, maal: "rekke", ved: 1 }); // one shout per ball
  r.trekk(1, { bingo: 0, maal: "rekke", ved: 1 }); // the double tap
  r.trekk(2, { bingo: 0 }); // no goal and no ball count
  r.trekk(2, { bingo: 0, steg: 0 });
  r.trekk(2, { bingo: 0, maal: "to", ved: 1 }); // a goal that is not reached
  r.trekk(2, { bingo: 0, maal: "rekke", ved: 2 }); // a ball that is not drawn
  assert.deepEqual(somJson(sp().ropt), [0, 1, 0]);
  assert.equal(sp().vinnere.length, 0);
  r.trekk(0, { ball: 1 });
  assert.equal(sp().rop, null, "the wrong shout is told until the next ball");
  r.trekk(1, { bingo: 1, maal: "rekke", ved: 2 });
  assert.deepEqual([sp().rop.ok, sp().ropt[1], sp().trukket], [false, 2, 2]);

  // The caller draws until a card has a line: that seat's shout wins the goal, and the draw waits.
  const v1 = bbTrekkTil(r, a, "rekke", 0);
  const baller1 = sp().trukket;
  r.trekk(0, { videre: 0 }); // nobody has shouted yet
  r.trekk(0, { slutt: 0 });
  assert.deepEqual([sp().fase, sp().ferdig], ["trekk", false]);
  r.trekk(v1, { bingo: sp().ropt[v1], maal: "rekke", ved: baller1 });
  assert.deepEqual(somJson(sp().vinnere), [{ sete: v1, maal: "rekke", ball: baller1 }]);
  assert.deepEqual([sp().fase, sp().rop.ok, sp().rop.sete], ["bingo", true, v1]);
  r.trekk(v1, { bingo: sp().ropt[v1], maal: "rekke", ved: baller1 }); // it has the goal already
  r.trekk(0, { ball: baller1 }); // not before the caller has decided
  r.trekk(1, { videre: 0 }); // not the caller
  assert.deepEqual([sp().trukket, sp().maal, sp().vinnere.length], [baller1, "rekke", 1]);

  // On for two lines and a full house. A shout that was meant for the goal before is checked for
  // that goal, with the balls it names: a card without the line then is told so, as any wrong shout.
  r.trekk(0, { videre: 0 });
  assert.deepEqual([sp().maal, sp().fase, sp().steg, sp().rop], ["to", "trekk", 1, null]);
  assert.deepEqual(somJson(sp().lukket), [baller1]);
  const annen = [0, 1, 2].find((i) => i !== v1 && !bbHar(a, "rekke").includes(i));
  if (annen != null) {
    const ropt = sp().ropt[annen];
    r.trekk(annen, { bingo: ropt, maal: "rekke", ved: baller1 });
    assert.deepEqual([sp().rop.sete, sp().rop.ok, sp().rop.maal, sp().ropt[annen]], [annen, false, "rekke", ropt + 1]);
    assert.deepEqual([sp().maal, sp().fase, sp().vinnere.length], ["to", "trekk", 1]);
  }
  const v2 = bbTrekkTil(r, a, "to", 0);
  r.trekk(v2, { bingo: sp().ropt[v2], maal: "to", ved: sp().trukket });
  assert.deepEqual([sp().fase, sp().vinnere.length, sp().vinnere[1].sete, sp().vinnere[1].maal], ["bingo", 2, v2, "to"]);
  r.trekk(0, { videre: 1 });
  const v3 = bbTrekkTil(r, a, "full", 0);
  assert.ok(sp().trukket >= 24);
  r.trekk(v3, { bingo: sp().ropt[v3], maal: "full", ved: sp().trukket });
  assert.deepEqual([sp().fase, sp().vinnere[2].sete, sp().vinnere[2].maal, sp().vinnere[2].ball], ["bingo", v3, "full", sp().trukket]);
  r.trekk(0, { videre: 2 }); // nothing after a full house
  assert.deepEqual([sp().maal, sp().ferdig, a.def.nett.skjerm(a.S)], ["full", false, "n-spill"]);
  r.trekk(2, { slutt: 2 });
  assert.equal(sp().ferdig, false);
  r.trekk(0, { slutt: 2 });
  assert.ok(a.def.nett.ferdig(a.S));
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  const ferdig = JSON.stringify(sp());
  r.trekk(0, { ball: sp().trukket });
  r.trekk(1, { bingo: sp().ropt[1], maal: "full", ved: sp().trukket });
  assert.equal(JSON.stringify(sp()), ferdig, "nothing is played after the end");
  likt(a, b);
  likt(a, r.tlf[2]);
  likt(a, r.sen(1));
  assert.ok(r.logg.length < 2000, "well inside what a room keeps");
});

test("Bingoballen: a seat that leaves – the next seat calls, the drum can run empty, and under three the match is over", () => {
  const r = rom("bingoballen", 5, {});
  const b = r.tlf[1];
  const sp = () => b.S.spill;
  r.trekk(0, { ball: 0 });
  r.borte(0);
  assert.deepEqual(somJson(sp().ute), [0]);
  assert.equal(b.def.nett.tur(b.S), 1, "the first seat still in calls");
  r.trekk(0, { ball: 1 }); // gone
  r.trekk(2, { ball: 1 });
  assert.equal(sp().trukket, 1);
  r.trekk(0, { bingo: 0, maal: "rekke", ved: 1 });
  assert.equal(sp().rop, null);
  // The winner of the line leaves: the others play on for two lines with the next caller.
  const v1 = bbTrekkTil(r, b, "rekke", 1);
  r.trekk(v1, { bingo: 0, maal: "rekke", ved: sp().trukket });
  assert.equal(sp().fase, "bingo");
  r.borte(v1);
  assert.deepEqual([sp().ferdig, sp().ute.length, sp().vinnere[0].sete], [false, 2, v1]);
  const leder = b.def.nett.tur(b.S);
  assert.equal(leder, v1 === 1 ? 2 : 1);
  r.trekk(leder, { videre: 0 });
  assert.equal(sp().maal, "to");
  // Nobody shouts: the drum runs empty, and the caller can end it there – not before.
  r.trekk(leder, { slutt: 1 });
  assert.equal(sp().ferdig, false);
  while (sp().trukket < 75) r.trekk(leder, { ball: sp().trukket });
  r.trekk(leder, { ball: 75 });
  assert.deepEqual([sp().trukket, sp().fase, sp().ferdig], [75, "trekk", false]);
  // A shout is still checked against all the balls.
  const sist = [1, 2, 3, 4].find((i) => !sp().ute.includes(i) && i !== leder);
  r.trekk(sist, { bingo: 0, maal: "to", ved: 75 });
  assert.deepEqual([sp().rop.ok, sp().vinnere[1].sete, sp().vinnere[1].maal], [true, sist, "to"]);
  r.trekk(leder, { videre: 1 }); // no balls left to play on with
  assert.equal(sp().maal, "to");
  r.trekk(leder, { slutt: 1 });
  assert.ok(sp().ferdig);
  likt(b, r.tlf[4]);
  likt(b, r.sen(3));

  // Three phones, and one goes: the match is over (the room ends it too).
  const r2 = rom("bingoballen", 3, {});
  r2.trekk(0, { ball: 0 });
  r2.borte(2);
  assert.ok(r2.tlf[0].def.nett.ferdig(r2.tlf[0].S));
  assert.equal(r2.tlf[0].def.nett.skjerm(r2.tlf[0].S), "slutt");
  likt(r2.tlf[0], r2.tlf[1]);
});

// ---------- Bedreviteren, Edderkoppen, Skjæra and Bingoballen: what the review found ----------

// A phone with a line of its own (as in Flinkisen's «what a phone owes»): what it sends, whether
// something is on its way, whether the line is up – and the phone's own store for the match.
function medLinje(p) {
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
}
// What the kit calls after a live move, after a replay and when the line is back.
const etterPa = (p, antall = 3) => p.def.nett.etter(p.S, { n: null, gjenspill: false, meg: p.meg, kamp: 1, fro: 20261115, oppsett: {}, antall, ute: [...p.ute], rng: null });
// The page of seat `sete` is loaded anew: a fresh phone that replays the room's list and has the
// same store.
function lastPaNytt(r, sete, lager) {
  const p = r.sen(sete);
  const linje = medLinje(p);
  linje.lager = lager;
  r.tlf[sete] = p;
  return [p, linje];
}
// The rule tip about «Vis svaret nå» never says «the host»: the link is the leader's (the first
// seat still in), who is someone else when the host has left. In all three languages.
function utenVert(id, tips, start) {
  const tip = tips.find((x) => x.includes(start));
  assert.ok(tip, "the tip is there");
  assert.doesNotMatch(tip, /verten/i);
  for (const [sprak, ord] of [["en", /\bhost\b/i], ["da", /værten/i]]) {
    const tekst = JSON.parse(readFileSync(join(ROT, "rusj/spill", id, `tekst.${sprak}.json`), "utf8"))[tip];
    assert.ok(tekst, `the tip is translated (${sprak})`);
    assert.doesNotMatch(tekst, ord, sprak);
  }
}
// The kit's question in a sheet: the test answers it, and keeps what was asked.
function medSporsmal(p, svar) {
  const spurt = [];
  p.R.bekreft = async (tittel, tekst, ja, nei) => {
    spurt.push({ tittel, tekst, ja, nei });
    return typeof svar === "function" ? svar() : svar;
  };
  return spurt;
}

test("Edderkoppen: «Vis kåringen uten å vente» says who has not delivered and asks once more, the results say who closed, and one phone that has delivered can always get there", async () => {
  const r = rom("edderkoppen", 3, {});
  const a = r.tlf[0];
  const la = medLinje(a);
  const sp = () => a.S.spill;
  // A's three minutes were out a while ago (the end time is the phone's own), and its words are in.
  la.lager = { n: `ord:${sp().fro}`, f: [0, 1], slutt: Date.now() - 60000, s: 0 };
  r.trekk(0, { ord: [0, 1] });
  const venter = () => a.def.skjermer["n-venter"].vis(a.S);
  // B and C closed their tabs without leaving: A is the only one in the room's list – and is not stuck.
  assert.match(venter(), /data-h="n-lukk"/, "the last player can always get to the results");
  // The button asks once more, and says who has not delivered – all the phone knows: they may be
  // done, with their words on the way.
  let ja = false;
  const spurt = medSporsmal(a, () => ja);
  await a.def.handlinger["n-lukk"](null, null, a.S);
  assert.equal(spurt.length, 1);
  assert.equal(spurt[0].tekst, "Spiller 2 og Spiller 3 har ikke levert ennå og får ingen poeng hvis du ikke venter.");
  assert.doesNotMatch(`${spurt[0].tittel} ${spurt[0].tekst}`, /leter fortsatt/);
  assert.deepEqual(la.sendt, [], "«Vent»: nothing is sent");
  ja = true;
  await a.def.handlinger["n-lukk"](null, null, a.S);
  assert.equal(spurt.length, 2);
  assert.deepEqual(la.sendt, [{ lukk: 1 }]);
  r.trekk(0, { lukk: 1 });
  assert.ok(sp().ferdig);
  assert.deepEqual(somJson(sp().inn), [[0, 1], [], []]);
  assert.deepEqual(somJson(sp().lukket), { av: 0, uten: [1, 2] });
  // The results say it on every phone – also on the ones that were still hunting.
  for (const p of [a, r.tlf[1], r.sen(2)]) assert.match(p.def.skjermer.kaaring.vis(p.S), /Spiller 1 viste kåringen før Spiller 2 og Spiller 3 hadde levert/);
  likt(a, r.tlf[1]);
  likt(a, r.sen(2));
  // Everyone delivered: no such line.
  const r2 = rom("edderkoppen", 2, {});
  r2.trekk(0, { ord: [0] });
  r2.trekk(1, { ord: [1] });
  assert.equal(r2.tlf[0].S.spill.lukket, null);
  assert.doesNotMatch(r2.tlf[0].def.skjermer.kaaring.vis(r2.tlf[0].S), /viste kåringen før/);
  // The rules tell the truth about when the words are compared.
  assert.match(a.def.regler.tips.join(" "), /når alle har levert, eller når en av dere viser kåringen uten å vente/);
});

// A test phone that «shows» Bedreviteren's question screen: there is no page here, so the game
// finds a clock on it, and what the kit would draw, say or keep awake is left out.
function bwSkjerm(p) {
  p.S.skjerm = "sporsmal";
  p.R.$ = (sel) => (sel === "#skjerm" || sel === "#bw-klokke" ? {} : null);
  p.R.vis = () => {};
  p.R.toast = () => {};
  p.R.holdVaken = () => {};
  p.R.Timer.prototype.tegn = () => {};
  return p;
}
const bwSkjermHtml = (p) => p.def.skjermer.sporsmal.vis(p.S);
const bwSvar = (p, v) => p.def.handlinger["n-svar"]({ dataset: { v: String(v) } }, null, p.S);

test("Bedreviteren: the question clock starts after a replay too – a phone that slept through «Neste spørsmål» gets its twenty seconds, and answers «vet ikke» once when they are out", () => {
  const r = rom("bedreviteren", 2, { klokke: true, lengde: 5 });
  const b = bwSkjerm(r.tlf[1]);
  const lb = medLinje(b);
  const sp = () => b.S.spill;
  const klokke = () => b.R.timer("bw-klokke");
  try {
    // The first question comes up as a new screen: its clock starts there.
    b.def.skjermer.sporsmal.inn(b.S);
    assert.ok(klokke() && klokke().kjorer, "the clock runs on the first question");
    assert.equal(lb.lager.n, `svar:${sp().fro}:0`);
    bwSvar(b, 1);
    assert.equal(klokke(), null, "answered: no clock");
    assert.deepEqual(lb.sendt, [{ svar: 1, q: 0 }]);
    lb.paVei = false;
    r.trekk(1, lb.sendt[0]);
    etterPa(b, 2);
    // B's phone sleeps through A's answer, the reveal and «Neste spørsmål». Back on the line the
    // kit replays those moves (the game draws nothing for a replay), redraws the screen that is
    // there – the question screen, as before – and calls etter().
    r.trekk(0, { svar: 0, q: 0 });
    r.trekk(0, { neste: 0 });
    assert.equal(sp().nr, 1);
    assert.match(bwSkjermHtml(b), /id="bw-klokke"/);
    etterPa(b, 2);
    assert.ok(klokke() && klokke().kjorer, "the new question's clock runs after a replay");
    assert.ok(klokke().igjen > 19 && klokke().igjen <= 20);
    assert.equal(lb.lager.n, `svar:${sp().fro}:1`, "its end time is kept on the phone");
    // Nothing new (the line was down for a moment): the same clock goes on, no new twenty seconds.
    const forste = klokke();
    const slutt = lb.lager.slutt;
    etterPa(b, 2);
    etterPa(b, 2);
    assert.equal(klokke(), forste);
    assert.equal(lb.lager.slutt, slutt);
    // Time is out on this phone: «vet ikke» – once.
    forste.vedSlutt();
    forste.vedSlutt();
    assert.deepEqual(lb.sendt, [{ svar: 1, q: 0 }, { svar: -1, q: 1 }]);
    assert.equal(klokke(), null);
    etterPa(b, 2);
    assert.equal(klokke(), null, "no clock for a question that is answered");
  } finally {
    b.R.stoppTimere();
  }
});

test("Bedreviteren: an answer that has not reached the room is kept on the phone – after a reload it is that answer that goes, not «vet ikke» from a clock that ran out", () => {
  const r = rom("bedreviteren", 3, { klokke: true, lengde: 5 });
  let b = bwSkjerm(r.tlf[1]);
  let lb = medLinje(b);
  const sp = () => r.tlf[0].S.spill;
  try {
    b.def.skjermer.sporsmal.inn(b.S);
    // The line is down when B taps its answer.
    lb.oppe = false;
    bwSvar(b, 2);
    assert.deepEqual(lb.sendt, []);
    assert.equal(lb.lager.v, 2, "the owed answer is on the phone");
    assert.equal(lb.lager.n, `svar:${sp().fro}:0`);
    assert.ok(Number.isFinite(lb.lager.slutt), "with the end of its clock");
    b.R.stoppTimere();
    // B reloads when its twenty seconds are long out, and the line is back. The kit draws the
    // screen (and enters it) before it calls etter().
    [b, lb] = lastPaNytt(r, 1, { ...lb.lager, slutt: Date.now() - 5000 });
    bwSkjerm(b);
    assert.match(bwSkjermHtml(b), /Svaret ditt er låst/);
    assert.doesNotMatch(bwSkjermHtml(b), /id="bw-klokke"/);
    b.def.skjermer.sporsmal.inn(b.S);
    assert.equal(b.R.timer("bw-klokke"), null, "no clock for a question this phone has answered");
    etterPa(b);
    assert.deepEqual(lb.sendt, [{ svar: 2, q: 0 }], "the answer goes – not «vet ikke»");
    etterPa(b);
    assert.equal(lb.sendt.length, 1, "once: it is on its way");
    // Another phone's answer takes its place: it goes again, and then it is in the room's list.
    r.trekk(0, { svar: 0, q: 0 });
    lb.paVei = false;
    etterPa(b);
    assert.equal(lb.sendt.length, 2);
    lb.paVei = false;
    r.trekk(1, lb.sendt[1]);
    etterPa(b);
    assert.equal(sp().inn[1], 2);
    assert.equal(lb.sendt.length, 2);
    // A reload now owes nothing (the room has it), and a stale answer never goes to another question.
    [b, lb] = lastPaNytt(r, 1, lb.lager);
    bwSkjerm(b);
    etterPa(b);
    assert.deepEqual(lb.sendt, []);
    r.trekk(2, { svar: 3, q: 0 });
    r.trekk(0, { neste: 0 });
    [b, lb] = lastPaNytt(r, 1, { n: `svar:${sp().fro}:0`, v: 2, slutt: Date.now() + 9000 });
    bwSkjerm(b);
    assert.match(bwSkjermHtml(b), /id="bw-klokke"/, "the new question is open, with its own clock");
    etterPa(b);
    assert.deepEqual(lb.sendt, []);
    // Without a clock the owed answer is kept the same way.
    const r2 = rom("bedreviteren", 2, { lengde: 5 });
    let c = bwSkjerm(r2.tlf[1]);
    let lc = medLinje(c);
    lc.oppe = false;
    bwSvar(c, 0);
    [c, lc] = lastPaNytt(r2, 1, lc.lager);
    bwSkjerm(c);
    etterPa(c, 2);
    assert.deepEqual(lc.sendt, [{ svar: 0, q: 0 }]);
  } finally {
    b.R.stoppTimere();
  }
});

test("Bedreviteren: «Vis svaret nå» while an answer is on its way – the texts say that the leader can show the answer, and the phone whose answer came too late is told so", () => {
  const r = rom("bedreviteren", 4, { lengde: 5 });
  const [a, b] = r.tlf;
  const c = bwSkjerm(r.tlf[2]);
  const lc = medLinje(c);
  const d = r.tlf[3];
  // The hint on the first question, and the rules.
  assert.match(bwSkjermHtml(c), /Fasiten kommer når alle har svart, eller når Spiller 1 viser den\./);
  assert.match(bwSkjermHtml(a), /Fasiten kommer når alle har svart, eller når du viser den\./);
  // (The leader is the first seat still in – not always the host: the rules name the role by
  // what it does, as the line under the answer does.)
  assert.match(a.def.regler.tips.join(" "), /Fasiten kommer når alle har svart, eller når den som går videre til neste spørsmål, velger «Vis svaret nå»\./);
  utenVert("bedreviteren", a.def.regler.tips, "Fasiten kommer når alle har svart");
  // A and B have answered; C taps its answer while its line is down; D sleeps. A shows the answer.
  r.trekk(0, { svar: 0, q: 0 });
  r.trekk(1, { svar: 1, q: 0 });
  lc.oppe = false;
  bwSvar(c, 3);
  assert.equal(lc.lager.v, 3);
  r.trekk(0, { vis: 0 });
  lc.oppe = true;
  etterPa(c, 4);
  assert.deepEqual(lc.sendt, [], "too late: the answer is not sent to a question that is closed");
  assert.equal(c.S.spill.inn[2], null);
  assert.match(bwSkjermHtml(c), /Svaret ditt kom for sent/);
  assert.match(bwSkjermHtml(c), /Spiller 1 viste fasiten før det kom fram\./);
  assert.doesNotMatch(bwSkjermHtml(c), /Ingen poeng denne gangen/);
  // … and after a reload.
  const c2 = r.sen(2);
  medLinje(c2).lager = somJson(lc.lager);
  assert.match(bwSkjermHtml(c2), /Svaret ditt kom for sent/);
  // The one who never answered is not told that: nothing came from it.
  assert.match(bwSkjermHtml(d), /Ingen poeng denne gangen/);
  assert.doesNotMatch(bwSkjermHtml(d), /kom for sent/);
  assert.doesNotMatch(bwSkjermHtml(b), /kom for sent/);
  // A «vet ikke» that came too late changes nothing for the player: the plain line.
  r.trekk(0, { neste: 0 });
  r.trekk(0, { svar: 0, q: 1 });
  lc.oppe = false;
  bwSvar(c, -1);
  r.trekk(0, { vis: 1 });
  lc.oppe = true;
  etterPa(c, 4);
  assert.match(bwSkjermHtml(c), /Ingen poeng denne gangen/);
  assert.doesNotMatch(bwSkjermHtml(c), /kom for sent/);
});

test("Skjæra: «Vis svaret nå» while guesses are on their way – the rules say that the leader can show the answer, and the phone whose guesses came too late is told so", () => {
  const r = rom("skjaera", 4, { niva: "lett", runder: 3, jul: false });
  const [a, b] = r.tlf;
  const sp = () => a.S.spill;
  const brett = (p) => p.def.skjermer.brett.vis(p.S);
  assert.match(a.def.regler.tips.join(" "), /Svaret kommer når alle har gjettet, eller når den som går videre til neste brett, velger «Vis svaret nå»\./);
  utenVert("skjaera", a.def.regler.tips, "Svaret kommer når alle har gjettet");
  const tatt = somJson(skjTatt(a));
  const bom = somJson(skjBom(a)).slice(0, tatt.length);
  // A and B have guessed. C has used its last guess while its line was down (what the phone keeps
  // then – here it is a page loaded again, so the guesses are owed from the first moment). D sleeps.
  r.trekk(0, { gjett: tatt, b: 0 });
  r.trekk(1, { gjett: bom, b: 0 });
  const [c, lc] = lastPaNytt(r, 2, { n: `brett:${sp().fro}:0`, g: tatt, f: "levert", slutt: 0 });
  lc.oppe = false;
  assert.match(brett(c), /Venter på de andre/);
  etterPa(c, 4);
  assert.deepEqual(lc.sendt, [], "no line: nothing is sent");
  r.trekk(0, { vis: 0 });
  assert.equal(sp().fase, "svar");
  lc.oppe = true;
  etterPa(c, 4);
  assert.deepEqual(lc.sendt, [], "too late: the guesses are not sent to a board that is closed");
  assert.equal(c.S.spill.inn[2], null);
  assert.match(brett(c), /Svaret ditt kom for sent/);
  // … and after one more reload.
  const c2 = r.sen(2);
  medLinje(c2).lager = somJson(lc.lager);
  assert.match(brett(c2), /Svaret ditt kom for sent/);
  // Those whose guesses are in, and the one who never guessed, are not told that.
  assert.match(brett(a), /\+1 poeng/);
  assert.match(brett(b), /0 poeng/);
  for (const p of [a, b, r.tlf[3]]) assert.doesNotMatch(brett(p), /kom for sent/);
  // The next board: nothing of it is left.
  r.trekk(0, { neste: sp().steg });
  etterPa(c, 4);
  assert.doesNotMatch(brett(c), /kom for sent/);
});

// Bingoballen: the screen of a test phone, and a player who marks every number that is drawn.
const bbSkjerm = (p) => p.def.skjermer["n-spill"].vis(p.S);
function bbMerkAlt(p) {
  const sp = p.S.spill;
  p.R.vis = () => {};
  bbSkjerm(p); // (the phone's card is made when the screen is drawn)
  p.S.gjest.merket = [...p.def.kjerne.sjekkBrett(sp.fro, p.meg, sp.rekke.slice(0, sp.trukket)).merket];
}
// The caller of a match: the first seat still in.
const bbLeder = (sp) => Array.from({ length: sp.antall }, (_, i) => i).find((i) => !sp.ute.includes(i));
// The caller draws until two cards have a line, and nobody shouts meanwhile: those two seats.
test("Bingoballen: a wrong «Bingo!» that the next ball crossed never costs the line that ball gives – she heard a number before her phone had it, tapped, and the ball that came made it true", () => {
  for (const sene of [false, true]) {
    const r = rom("bingoballen", 4, {});
    const a = r.tlf[0];
    const sp = () => a.S.spill;
    // Draw until a seat other than the caller has its first line; that ball is the one before it.
    let s;
    for (;;) {
      const har = bbHar(a, "rekke").filter((i) => i !== 0);
      if (har.length) { s = har[0]; break; }
      r.trekk(0, { ball: sp().trukket });
    }
    const k = sp().trukket; // the line came with ball k …
    // … and S tapped at k − 1 balls (one number short), but ball k reached the room first.
    r.trekk(s, { bingo: 0, maal: "rekke", ved: k - 1 });
    assert.deepEqual([sp().rop.sete, sp().rop.ok, sp().rop.mangler], [s, false, 1], "judged against the balls it names");
    // Her own phone: «BINGO!» can be tapped again at once, for the ball that gave the line.
    const ps = sene ? r.sen(s) : r.tlf[s]; // (… also on a phone that comes back and replays the list)
    bbMerkAlt(ps);
    ps.S.gjest.merket = Array.from({ length: 25 }, (_, i) => i);
    {
      assert.doesNotMatch(bbSkjerm(ps), /<button[^>]*id="bb-bingo"[^>]* disabled|<button[^>]* disabled[^>]*id="bb-bingo"/);
    }
    r.trekk(s, { bingo: 1, maal: "rekke", ved: k });
    assert.deepEqual(somJson(sp().vinnere.map((v) => [v.sete, v.maal, v.ball])), [[s, "rekke", k]], "the line counts");
    for (const p of r.tlf) likt(a, p);
  }
});

function bbToMedRekke(r) {
  const a = r.tlf[0];
  while (bbHar(a, "rekke").length < 2) r.trekk(0, { ball: a.S.spill.trukket });
  return bbHar(a, "rekke").slice(0, 2);
}

test("Bingoballen: a «Bingo!» names its goal and its ball – one that crosses «Spill videre» still counts for the goal it was made for (a shared winner), and the phone says that it is being sent", () => {
  const r = rom("bingoballen", 5, {});
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  const [x, y] = bbToMedRekke(r);
  const m = sp().trukket;
  // Y marks its numbers and taps «BINGO!» – its line is slow.
  const py = r.tlf[y];
  const ly = medLinje(py);
  bbMerkAlt(py);
  assert.match(bbSkjerm(py), /Du har én rekke! Trykk BINGO!/);
  py.def.handlinger.bingo(null, null, py.S);
  assert.deepEqual(ly.sendt, [{ bingo: 0, maal: "rekke", ved: m }], "the shout names the goal and the ball count it was made at");
  assert.match(bbSkjerm(py), /Sender ropet ditt …/);
  assert.match(bbSkjerm(py), /<button[^>]*id="bb-bingo"[^>]* disabled|<button[^>]* disabled[^>]*id="bb-bingo"/);
  // X's shout gets there first (it took the place of Y's in the room's list): Y's goes again.
  r.trekk(x, { bingo: 0, maal: "rekke", ved: m });
  ly.paVei = false;
  etterPa(py, 5);
  assert.equal(ly.sendt.length, 2);
  // … and the caller plays on for two lines before it lands. It is still owed, and goes once more.
  r.trekk(bbLeder(sp()), { videre: 0 });
  assert.deepEqual([sp().maal, sp().fase, sp().steg], ["to", "trekk", 1]);
  ly.paVei = false;
  etterPa(py, 5);
  assert.equal(ly.sendt.length, 3, "a shout that crossed «Spill videre» is not dropped");
  assert.deepEqual(ly.sendt[2], { bingo: 0, maal: "rekke", ved: m });
  assert.match(bbSkjerm(py), /Sender ropet ditt …/);
  // In the room's list: every phone checks Y's card against the balls drawn up to then, for that goal.
  r.trekk(y, ly.sendt[2]);
  ly.paVei = false;
  etterPa(py, 5);
  assert.deepEqual(somJson(sp().vinnere), [
    { sete: x, maal: "rekke", ball: m },
    { sete: y, maal: "rekke", ball: m },
  ]);
  assert.deepEqual([sp().maal, sp().fase, sp().steg, sp().trukket], ["to", "trekk", 1, m], "the game goes on for two lines");
  assert.deepEqual(somJson(sp().rop), { sete: y, ok: true, mangler: 0, maal: "rekke" });
  assert.equal(ly.sendt.length, 3, "nothing more is owed");
  assert.match(bbSkjerm(py), /Ropet ditt telte: Du hadde også én rekke!/);
  assert.doesNotMatch(bbSkjerm(py), /Sender ropet ditt/);
  assert.match(bbSkjerm(a.meg === y ? r.tlf[x] : a), new RegExp(`Spiller ${y + 1} hadde også én rekke!`));
  for (const p of r.tlf) likt(a, p);
  likt(a, r.sen(y));
  // The next ball: the notice is gone, and «Kåringen» lists both for the line.
  r.trekk(bbLeder(sp()), { ball: m });
  assert.equal(sp().rop, null);
  const v2 = bbTrekkTil(r, a, "to", bbLeder(sp()));
  r.trekk(v2, { bingo: sp().ropt[v2], maal: "to", ved: sp().trukket });
  r.trekk(bbLeder(sp()), { slutt: 1 });
  assert.ok(sp().ferdig);
  assert.match(a.def.skjermer.slutt.vis(a.S), new RegExp(`Spiller ${x + 1} og Spiller ${y + 1}`));
});

test("Bingoballen: a late «Bingo!» is checked against the balls it names – a ball drawn meanwhile does not help it, one made for a closed goal needs the balls of that goal, and one that crosses «Se kåringen» is told plainly", () => {
  // The caller's next ball crosses the shout: it counts with the balls it was made at.
  const r = rom("bingoballen", 5, {});
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  const [x, y] = bbToMedRekke(r);
  const m = sp().trukket;
  const py = r.tlf[y];
  const ly = medLinje(py);
  bbMerkAlt(py);
  py.def.handlinger.bingo(null, null, py.S);
  r.trekk(0, { ball: m });
  ly.paVei = false;
  etterPa(py, 5);
  assert.deepEqual(ly.sendt, [
    { bingo: 0, maal: "rekke", ved: m },
    { bingo: 0, maal: "rekke", ved: m },
  ]);
  r.trekk(y, ly.sendt[1]);
  assert.deepEqual(somJson(sp().vinnere), [{ sete: y, maal: "rekke", ball: m }]);
  assert.deepEqual([sp().fase, sp().trukket], ["bingo", m + 1]);
  // Nobody can claim balls that were not drawn, a goal that is not reached, or go back in time.
  const z = [0, 1, 2, 3, 4].find((i) => i !== x && i !== y);
  r.trekk(z, { bingo: 0, maal: "rekke", ved: m + 2 });
  r.trekk(z, { bingo: 0, maal: "to", ved: m });
  r.trekk(z, { bingo: 0, maal: "constructor", ved: m });
  r.trekk(z, { bingo: 0, maal: "rekke", ved: -1 });
  r.trekk(z, { bingo: 0, maal: "rekke", ved: 1.5 });
  r.trekk(z, { bingo: 0, maal: "rekke" });
  r.trekk(z, { bingo: 0, maal: "rekke", ball: m });
  r.trekk(z, { bingo: 0, steg: 0 });
  assert.equal(sp().ropt[z], 0);
  // The caller plays on. X had its line too, but shouts for it with a ball that came after the
  // goal was closed: that is not a shout for the line any more.
  r.trekk(0, { videre: 0 });
  r.trekk(0, { ball: m + 1 });
  r.trekk(x, { bingo: 0, maal: "rekke", ved: m + 2 });
  assert.deepEqual([sp().ropt[x], sp().vinnere.length], [0, 1]);
  // With the balls of the goal it counts – and a seat without the line then is told so, as ever.
  r.trekk(x, { bingo: 0, maal: "rekke", ved: m + 1 });
  assert.deepEqual(somJson(sp().vinnere[1]), { sete: x, maal: "rekke", ball: m + 1 });
  assert.deepEqual([sp().fase, sp().maal], ["trekk", "to"]);
  const uten = [0, 1, 2, 3, 4].find((i) => !a.def.kjerne.oppfyller(a.def.kjerne.sjekkBrett(sp().fro, i, sp().rekke.slice(0, m + 1)), "rekke"));
  if (uten != null) {
    r.trekk(uten, { bingo: 0, maal: "rekke", ved: m + 1 });
    assert.deepEqual([sp().rop.sete, sp().rop.ok, sp().rop.maal, sp().vinnere.length], [uten, false, "rekke", 2]);
    assert.ok(sp().rop.mangler >= 1);
  }
  r.trekk(x, { bingo: 1, maal: "rekke", ved: m }); // not backwards, and not twice for a goal it has
  assert.equal(sp().ropt[x], 1);
  for (const p of r.tlf) likt(a, p);
  likt(a, r.sen(2));

  // «Se kåringen» crosses the shout: the room is closed, and the phone it came from says so.
  const r2 = rom("bingoballen", 5, {});
  const a2 = r2.tlf[0];
  const s2 = () => a2.S.spill;
  const [x2, y2] = bbToMedRekke(r2);
  const p2 = r2.tlf[y2];
  const l2 = medLinje(p2);
  bbMerkAlt(p2);
  p2.def.handlinger.bingo(null, null, p2.S);
  assert.equal(l2.sendt.length, 1);
  r2.trekk(x2, { bingo: 0, maal: "rekke", ved: s2().trukket });
  r2.trekk(0, { slutt: 0 });
  assert.ok(s2().ferdig);
  l2.paVei = false;
  etterPa(p2, 5);
  assert.equal(l2.sendt.length, 1, "nothing is sent to a game that is over");
  assert.match(p2.def.skjermer.slutt.vis(p2.S), /Ropet ditt kom for sent – spillet var alt avsluttet\./);
  for (const p of r2.tlf) if (p !== p2) assert.doesNotMatch(p.def.skjermer.slutt.vis(p.S), /kom for sent/);

  // A shout made with the line down is kept on the phone: after a reload it is that shout that goes.
  const r3 = rom("bingoballen", 5, {});
  const y3 = bbToMedRekke(r3)[1];
  const m3 = r3.tlf[0].S.spill.trukket;
  let p3 = r3.tlf[y3];
  let l3 = medLinje(p3);
  bbMerkAlt(p3);
  l3.oppe = false;
  p3.def.handlinger.bingo(null, null, p3.S);
  assert.deepEqual(l3.sendt, []);
  assert.match(bbSkjerm(p3), /Ropet ditt går så snart mobilen er på nett igjen\./);
  assert.deepEqual(l3.lager.r, { bingo: 0, maal: "rekke", ved: m3 });
  r3.trekk(0, { ball: m3 });
  [p3, l3] = lastPaNytt(r3, y3, l3.lager);
  p3.R.vis = () => {};
  assert.match(bbSkjerm(p3), /Sender ropet ditt …/);
  etterPa(p3, 5);
  assert.deepEqual(l3.sendt, [{ bingo: 0, maal: "rekke", ved: m3 }]);
  r3.trekk(y3, l3.sendt[0]);
  l3.paVei = false;
  etterPa(p3, 5);
  assert.equal(l3.lager.r, undefined, "in the room's list: nothing is owed");
  assert.deepEqual(somJson(r3.tlf[0].S.spill.vinnere), [{ sete: y3, maal: "rekke", ball: m3 }]);
  assert.equal(l3.sendt.length, 1);
});

test("Bingoballen: the card is named after its player on the net – never «Bingobrett 0»", () => {
  const r = rom("bingoballen", 3, {});
  assert.match(bbSkjerm(r.tlf[0]), /aria-label="Bingobrettet til Spiller 1"/);
  assert.match(bbSkjerm(r.tlf[2]), /aria-label="Bingobrettet til Spiller 3"/);
  for (const p of r.tlf) assert.doesNotMatch(bbSkjerm(p), /Bingobrett \d/);
});

// ---------- Ballongen: «Eget ord» with a phone each ----------
// In the order of the seats each player makes a secret word on their own phone; the others guess
// it together (anyone who is not the writer may tap a letter). The word is a move from the writer.

const BALL = { ballonger: 6, egne: 1 };
// What every phone must agree on (utkast and ekat are the writer's own draft, on that phone only).
const ballFelt = (sp) => ({ ...sp, utkast: "", ekat: "" });
// The page this phone would draw now.
const ballHtml = (p) => p.def.skjermer[p.def.nett.skjerm(p.S)].vis(p.S);
const ballRuter = (html) => [...html.matchAll(/<span class="bl-rute([^"]*)">([^<]*)<\/span>/g)].map((m) => [m[1].trim(), m[2]]);
const ballEtikett = (html) => (/class="bl-ord"[^>]*aria-label="([^"]*)"/.exec(html) || [])[1];
const ballMerket = (html) => [...html.matchAll(/class="bl-tast (riktig|feil|hint|sendt)" data-h="bokstav" data-v="(.)"/g)].map((m) => m[2]).sort();
// Nothing of a word that is not found yet is on a guesser's page: not in a tile, in the label that
// is read aloud, in a title or as a mark on a key. funnet: the letters that are found.
function ballSkjult(p, ord, funnet, provd) {
  const html = ballHtml(p);
  const bokstaver = ord.replace(/ /g, "").split("");
  assert.deepEqual(ballRuter(html).map((x) => x[1]), bokstaver.map((b) => (funnet.includes(b) ? b : "")), "the tiles");
  assert.equal(ballEtikett(html), `Ordet har ${bokstaver.length} bokstaver: ${bokstaver.map((b) => (funnet.includes(b) ? b : "tom")).join(", ")}`);
  const titler = Object.values(p.def.skjermer).map((sk) => (typeof sk.tittel === "function" ? String(sk.tittel(p.S)) : ""));
  for (const del of [ord, ...ord.split(" ")]) for (const tekst of [html, ...titler]) assert.ok(!tekst.includes(del), `«${del}» is on the page of seat ${p.meg}`);
  assert.deepEqual(ballMerket(html), [...provd].sort(), "only letters that are tried are marked on the keys");
  assert.ok(!/bl-rute (egen|mistet)/.test(html));
}

test("Ballongen: a whole match on three phones – each makes a secret word on their own phone, the others guess it together; hints, a basket saved and one that lands, the next in the ring goes on; every phone ends in the same state", () => {
  const r = rom("ballongen", 3, BALL);
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const alle = () => {
    likt(a, b, ballFelt);
    likt(a, c, ballFelt);
  };
  assert.ok(sp().nett === true && sp().modus === "eget");
  assert.deepEqual(somJson(sp().plan), [0, 1, 2]);
  assert.deepEqual([sp().runder, sp().ballonger, sp().nr], [3, 6, 0]);
  // The writer has the writing screen, the others wait; it is the writer's turn on every phone.
  assert.deepEqual(r.tlf.map((p) => p.def.nett.skjerm(p.S)), ["skriv", "gi", "gi"]);
  assert.deepEqual(r.tlf.map((p) => p.def.nett.tur(p.S)), [0, 0, 0]);
  assert.match(ballHtml(b), /lager et ord/);
  assert.match(ballHtml(a), /Lag et hemmelig ord/);
  r.trekk(1, { b: "A", nr: 0 }); // no word yet
  r.trekk(1, { neste: 0 });
  assert.equal(sp().r, null);
  r.trekk(0, { ord: "RAR BIL", k: "ting", nr: 0 });
  assert.deepEqual([sp().r.o, sp().r.k, sp().r.skriver, sp().r.egen], ["RAR BIL", "ting", 0, true]);
  assert.deepEqual(r.tlf.map((p) => p.def.nett.skjerm(p.S)), ["gjett", "gjett", "gjett"]);
  // Every guesser's turn at once; the writer watches (no turn: the title is the word's number).
  assert.deepEqual(r.tlf.map((p) => p.def.nett.tur(p.S)), [null, 1, 2]);
  assert.equal(a.S.spill.r.pass, b.S.spill.r.pass, "the passenger comes from the room's chance");
  r.trekk(0, { b: "R", nr: 0 }); // the writer cannot guess
  r.trekk(0, { hint: 0, nr: 0 });
  assert.deepEqual(somJson(sp().r.gjettet), []);
  assert.equal(sp().r.hint, 0);
  r.trekk(1, { b: "R", nr: 0 }); // twice in the word
  r.trekk(2, { b: "X", nr: 0 }); // a balloon pops
  assert.deepEqual(somJson([sp().r.gjettet, sp().r.hvem]), [["R", "X"], [1, 2]]);
  // The hints: the writer's own, then a letter – which one, by the move's own chance.
  r.trekk(2, { hint: 0, nr: 0 });
  r.trekk(1, { hint: 0, nr: 0 }); // that hint is given: a second request for it is nothing
  assert.equal(sp().r.hint, 1);
  assert.match(ballHtml(b), /class="bl-hintbrikke"[\s\S]*?En ting/);
  r.trekk(1, { hint: 1, nr: 0 });
  assert.equal(sp().r.hint, 2);
  assert.ok(["A", "B", "I", "L"].includes(sp().r.hintB), `the hint shows ${sp().r.hintB}`);
  r.trekk(2, { hint: 2, nr: 0 }); // no hints left
  assert.equal(sp().r.hint, 2);
  alle();
  likt(a, r.sen(2), ballFelt);
  const hintet = sp().r.hintB;
  r.trekk(2, { b: hintet, nr: 0 }); // shown by the hint: not a guess
  assert.equal(sp().r.gjettet.length, 2);
  for (const [n, x] of ["A", "B", "I", "L"].filter((x) => x !== hintet).entries()) {
    assert.equal(sp().r.utfall, null);
    r.trekk(1 + (n % 2), { b: x, nr: 0 });
  }
  assert.equal(sp().r.utfall, "reddet");
  r.trekk(1, { b: "E", nr: 0 }); // the word is done
  assert.equal(sp().r.gjettet.length, 5);
  // The next in the ring after the writer goes on – nobody else – and makes the next word.
  assert.deepEqual(r.tlf.map((p) => p.def.nett.tur(p.S)), [1, 1, 1]);
  assert.match(ballHtml(b), /data-h="neste"[^>]*>[\s\S]*?Lag neste ord/);
  assert.ok(!/data-h="neste"/.test(ballHtml(a)) && !/data-h="neste"/.test(ballHtml(c)));
  assert.match(ballHtml(c), /lager neste ord\./);
  r.trekk(0, { neste: 0 });
  r.trekk(2, { neste: 0 });
  r.trekk(1, { neste: 1 });
  assert.ok(sp().r && sp().nr === 0);
  r.trekk(1, { neste: 0 });
  assert.deepEqual([sp().nr, sp().r, sp().logg.length], [1, null, 1]);
  assert.deepEqual(r.tlf.map((p) => p.def.nett.skjerm(p.S)), ["gi", "skriv", "gi"]);
  alle();
  // Word 2, from seat 1, without a hint of its own: six wrong letters and the basket lands.
  r.trekk(0, { ord: "KATT", k: "", nr: 1 }); // not the writer
  r.trekk(1, { ord: "ZEBRA", k: "", nr: 0 }); // the number of the word before
  assert.equal(sp().r, null);
  r.trekk(1, { ord: "ZEBRA", k: "", nr: 1 });
  r.trekk(1, { ord: "KATT", k: "", nr: 1 }); // one word per turn
  assert.deepEqual([sp().r.o, sp().r.k, sp().r.skriver], ["ZEBRA", null, 1]);
  r.trekk(0, { hint: 0, nr: 1 }); // no category: the first hint is a letter
  assert.ok("ZEBRA".includes(sp().r.hintB));
  for (const [n, x] of ["Q", "W", "X", "Y", "K", "M"].entries()) {
    assert.equal(sp().r.utfall, null);
    r.trekk(n % 2 ? 0 : 2, { b: x, nr: 1 });
  }
  assert.equal(sp().r.utfall, "landet");
  r.trekk(0, { b: "Z", nr: 1 });
  assert.equal(sp().r.gjettet.length, 6);
  assert.deepEqual(r.tlf.map((p) => p.def.nett.tur(p.S)), [2, 2, 2]);
  r.trekk(2, { neste: 1 });
  // Word 3, the last one, from seat 2: found without a balloon lost.
  r.trekk(2, { ord: "KO", k: "dyr", nr: 2 });
  r.trekk(0, { b: "K", nr: 2 });
  r.trekk(1, { b: "O", nr: 2 });
  assert.equal(sp().r.utfall, "reddet");
  assert.match(ballHtml(a), /data-h="neste"[^>]*>[\s\S]*?Se resultatet/);
  assert.match(ballHtml(b), /går videre til resultatet\./);
  assert.ok(!a.def.nett.ferdig(a.S));
  r.trekk(0, { neste: 2 });
  assert.ok(r.tlf.every((p) => p.def.nett.ferdig(p.S) && p.def.nett.skjerm(p.S) === "slutt" && p.def.nett.tur(p.S) === null));
  assert.deepEqual(somJson(sp().logg.map((l) => [l.o, l.skriver, l.utfall, l.igjen, l.egen])), [["RAR BIL", 0, "reddet", 5, true], ["ZEBRA", 1, "landet", 0, true], ["KO", 2, "reddet", 6, true]]);
  alle();
  likt(a, r.sen(1), ballFelt);
  // «Kåringen» as on one phone – the baskets saved, no points – with «Ny kamp» instead of «Spill igjen».
  const slutt = ballHtml(c);
  assert.match(slutt, /2 av 3 kurver reddet/);
  assert.match(slutt, /Rar bil[\s\S]*Zebra[\s\S]*Ko/);
  assert.ok(/data-h="nett-ny"/.test(slutt) && !/data-h="igjen"/.test(slutt) && !/poengliste/.test(slutt));
  // The match is over: nothing more is played.
  const for_ = JSON.stringify(sp());
  r.trekk(0, { ord: "KATT", k: "", nr: 2 });
  r.trekk(1, { b: "A", nr: 2 });
  r.trekk(0, { neste: 2 });
  assert.equal(JSON.stringify(sp()), for_);
  // Only the seed and the moves decide: the same list in another room gives the same match.
  const r2 = rom("ballongen", 3, BALL);
  for (const [s, t] of r.logg) r2.trekk(s, t);
  likt(a, r2.tlf[2], ballFelt);
});

test("Ballongen: the secret word is on no guesser's page before it is found or the basket has landed – not in a tile, a label, a title or a mark on a key; the writer's own page has it", () => {
  const r = rom("ballongen", 3, BALL);
  const [a, b, c] = r.tlf;
  const ORD = "RAR BIL";
  r.trekk(0, { ord: ORD, k: "ting", nr: 0 });
  // (Friends level: the word is a move in the room's list, so it is in every phone's state.)
  assert.ok(r.tlf.every((p) => p.S.spill.r.o === ORD));
  for (const p of [b, c]) ballSkjult(p, ORD, [], []);
  // The writer's page: every letter, the ones not found yet muted; the keys cannot be tapped.
  const egen = () => ballHtml(a);
  assert.deepEqual(ballRuter(egen()), [["egen", "R"], ["egen", "A"], ["egen", "R"], ["egen", "B"], ["egen", "I"], ["egen", "L"]]);
  assert.match(ballEtikett(egen()), /^Ordet har 6 bokstaver: R, ikke funnet, A, ikke funnet, /);
  assert.match(egen(), /De andre gjetter ordet ditt/);
  assert.match(egen(), /class="bl-tastatur les"/);
  assert.equal((egen().match(/data-h="bokstav"/g) || []).length, (egen().match(/data-h="bokstav"[^>]*aria-disabled="true"/g) || []).length, "every key is off on the writer's phone");
  assert.match(egen(), /data-h="hint" aria-disabled="true"/);
  // A guesser's keys are live, and there is no «Angre» on the net.
  assert.match(ballHtml(b), /class="bl-tastatur" /);
  assert.match(ballHtml(b), /class="bl-tast " data-h="bokstav" data-v="R" data-stille>R</);
  r.trekk(1, { b: "R", nr: 0 });
  r.trekk(2, { b: "X", nr: 0 });
  for (const p of [b, c]) ballSkjult(p, ORD, ["R"], ["R", "X"]);
  assert.ok(!/data-h="angre"/.test(ballHtml(b)) && !/data-h="angre"/.test(ballHtml(c)));
  assert.deepEqual(ballRuter(egen()).map((x) => x[0]), ["vist", "egen", "vist", "egen", "egen", "egen"]);
  // A hint that shows a letter shows that letter and no other.
  r.trekk(1, { hint: 0, nr: 0 });
  r.trekk(1, { hint: 1, nr: 0 });
  const h = a.S.spill.r.hintB;
  for (const p of [b, c]) ballSkjult(p, ORD, ["R", h], ["R", "X", h]);
  // Found: now the whole word is on every page.
  for (const x of ["A", "B", "I", "L"].filter((x) => x !== h)) r.trekk(2, { b: x, nr: 0 });
  assert.equal(a.S.spill.r.utfall, "reddet");
  for (const p of r.tlf) assert.deepEqual(ballRuter(ballHtml(p)).map((x) => x[1]).join(""), "RARBIL");
  r.trekk(1, { neste: 0 });
  // Word 2: the same while it lands – and the letters nobody found are shown when it has.
  r.trekk(1, { ord: "ZEBRA", k: "", nr: 1 });
  for (const p of [a, c]) ballSkjult(p, "ZEBRA", [], []);
  for (const x of ["Q", "W", "X", "Y", "K"]) r.trekk(0, { b: x, nr: 1 });
  r.trekk(2, { b: "E", nr: 1 });
  for (const p of [a, c]) ballSkjult(p, "ZEBRA", ["E"], ["Q", "W", "X", "Y", "K", "E"]);
  r.trekk(2, { b: "M", nr: 1 });
  assert.equal(a.S.spill.r.utfall, "landet");
  for (const p of r.tlf) assert.deepEqual(ballRuter(ballHtml(p)), [["mistet", "Z"], ["vist", "E"], ["mistet", "B"], ["mistet", "R"], ["mistet", "A"]]);
  // While the next word is made, nothing of it is anywhere but on the writer's phone (it is typed
  // there and not sent before «Ferdig»).
  r.trekk(2, { neste: 1 });
  c.S.spill.utkast = "HEMMELIG";
  assert.ok(!JSON.stringify([a.S.spill, b.S.spill]).includes("HEMMELIG"));
  assert.ok(!ballHtml(a).includes("HEMMELIG") && !ballHtml(c).includes("HEMMELIG"), "the draft is dots on the writer's own page too");
});

test("Ballongen: a typed word is cleaned when it is played – too long, too short, odd characters and HTML are no word, on every phone and in every edition alike", () => {
  const r = rom("ballongen", 3, BALL);
  const [a, b, c] = r.tlf;
  const sp = () => a.S.spill;
  const tom = () => assert.ok(r.tlf.every((p) => p.S.spill.r === null && p.def.nett.skjerm(p.S) === (p.meg === 0 ? "skriv" : "gi")));
  const UGYLDIGE = [
    "", " ", "   ", "A", "A ", "ABCDEFGHIJKLMNO", "ABCDEFGHIJKLMN", "AB CD EF GH", "ABCDEFGH IJKLMNOP", "A".repeat(61), "KATT ".repeat(20), "A".repeat(2000),
    "katt", "Katt", "KATT1", "KA-TT", "KATT!", "KA.TT", "K_ATT", "ÉCLAIR", "KÄTT", "STRAẞE", "КОТ", "KATT🎈", "🎈🎈", SKRIPT, BILDE, "<b>KATT</b>", "KATT<", "&amp;", "K&T",
    42, null, undefined, true, ["KATT"], { o: "KATT" },
  ];
  for (const ord of UGYLDIGE) {
    assert.doesNotThrow(() => r.trekk(0, { ord, k: "", nr: 0 }), String(ord));
    tom();
  }
  assert.doesNotThrow(() => r.trekk(0, { ord: { toString: () => "KATT" }, nr: 0 }));
  tom();
  alleLike();
  function alleLike() {
    likt(a, b, ballFelt);
    likt(a, c, ballFelt);
  }
  // What R.nett.tekst tidies is tidied the same way on every phone: blanks around and between the
  // parts, signs one cannot see. Then it is a word.
  r.trekk(0, { ord: "  RAR \t  BIL​‮ ", k: "ikke-en-kategori", nr: 0 });
  assert.deepEqual(r.tlf.map((p) => [p.S.spill.r.o, p.S.spill.r.k]), [["RAR BIL", null], ["RAR BIL", null], ["RAR BIL", null]]);
  alleLike();
  // Æ, Ø and Å are letters in Norwegian (and Danish): a word and a guess.
  const no = rom("ballongen", 2, BALL);
  no.trekk(0, { ord: "BLÅBÆR ØL", k: "mat", nr: 0 });
  assert.equal(no.tlf[1].S.spill.r.o, "BLÅBÆR ØL");
  no.trekk(1, { b: "Å", nr: 0 });
  assert.deepEqual(somJson(no.tlf[0].S.spill.r.gjettet), ["Å"]);
  const da = rom("ballongen", 2, BALL, 20261115, 1, { sprak: "da" });
  da.trekk(0, { ord: "RØDGRØD", k: "", nr: 0 });
  assert.equal(da.tlf[1].S.spill.r.o, "RØDGRØD");
  // The rules are the same in the English edition (a phone on another edition may be in the room
  // – see the tests below): the same junk is no word there, and the same letters are.
  const en = rom("ballongen", 2, BALL, 20261115, 1, { sprak: "en" });
  assert.equal(en.tlf[0].R.sprak, "en");
  for (const ord of ["blueberry", "BLUEBERRY1", "ÉCLAIR", "KÄTT", "A", "ABCDEFGHIJKLMNO", SKRIPT]) en.trekk(0, { ord, k: "", nr: 0 });
  assert.ok(en.tlf.every((p) => p.S.spill.r === null));
  en.trekk(0, { ord: "BLUEBERRY", k: "", nr: 0 });
  assert.equal(en.tlf[1].S.spill.r.o, "BLUEBERRY");
  for (const x of ["é", "Ä", "1", "b", "BB"]) en.trekk(1, { b: x, nr: 0 });
  assert.deepEqual(somJson(en.tlf[0].S.spill.r.gjettet), []);
  // On the net the guessers' keys are all 29 in the English edition too – also in a room where
  // every phone is English and no word will ever have Æ, Ø or Å (three keys nobody needs).
  assert.equal((ballHtml(en.tlf[1]).match(/data-h="bokstav"/g) || []).length, 29);
  for (const x of ["Æ", "Ø", "Å"]) assert.deepEqual(ballTast(ballHtml(en.tlf[1]), x), ["", ""], x);
  likt(en.tlf[0], en.tlf[1], ballFelt);
  likt(en.tlf[0], en.sen(1), ballFelt);
});

test("Ballongen: phones on different editions in one room stay in step – the rules know A–Z and Æ Ø Å everywhere, on the net every phone has all 29 keys whatever its edition, and a letter typed in two pieces (A + a ring) is one Å on every phone", () => {
  // Seat 0 on the Norwegian edition, seat 1 on the English one, seat 2 on the Danish one (the
  // address decides the edition; the room code is the same).
  const SPRAK = [undefined, "en", "da"];
  const r = rom("ballongen", 3, BALL, 20261115, 1, { sprak: SPRAK });
  const [nb, en, da] = r.tlf;
  assert.deepEqual(r.tlf.map((p) => p.R.sprak), ["nb", "en", "da"]);
  const alle = () => {
    likt(nb, en, ballFelt);
    likt(nb, da, ballFelt);
  };
  const taster = (p) => (ballHtml(p).match(/data-h="bokstav"/g) || []).length;
  // The Norwegian phone makes a word with all three in it: a word on the English phone too.
  r.trekk(0, { ord: "BLÅBÆR ØL", k: "mat", nr: 0 });
  for (const p of r.tlf) assert.equal(p.S.spill.r.o, "BLÅBÆR ØL", `seat ${p.meg}`);
  alle();
  // The English phone: eight empty tiles – and all 29 keys, so the word can be found from it (as
  // for every word on the net: see the next test).
  assert.deepEqual(ballRuter(ballHtml(en)).map((x) => x[1]), ["", "", "", "", "", "", "", ""]);
  assert.equal(taster(en), 29);
  for (const x of ["Æ", "Ø", "Å"]) assert.deepEqual(ballTast(ballHtml(en), x), ["", ""], `${x} is a live key`);
  assert.match(ballHtml(en), /class="bl-tast vid3 bl-hintknapp"/, "the hint key is as narrow as on the Norwegian keys");
  assert.ok(!ballHtml(en).includes("BLÅBÆR") && !ballHtml(en).includes("ØL"));
  // It guesses Å, the Danish one Ø: letters on every phone.
  r.trekk(1, { b: "Å", nr: 0 });
  r.trekk(2, { b: "Ø", nr: 0 });
  assert.deepEqual(somJson([nb.S.spill.r.gjettet, nb.S.spill.r.hvem]), [["Å", "Ø"], [1, 2]]);
  alle();
  assert.deepEqual(ballRuter(ballHtml(en)).map((x) => x[1]), ["", "", "Å", "", "", "", "Ø", ""]);
  assert.deepEqual(ballTast(ballHtml(en), "Å"), ["riktig", ' aria-disabled="true"']);
  // A hint that shows a letter is the same letter everywhere (here it may well be one of the three).
  r.trekk(1, { hint: 0, nr: 0 });
  r.trekk(1, { hint: 1, nr: 0 });
  assert.ok(nb.S.spill.r.hintB && r.tlf.every((p) => p.S.spill.r.hintB === nb.S.spill.r.hintB));
  for (const x of ["B", "L", "Æ", "R"].filter((x) => x !== nb.S.spill.r.hintB)) r.trekk(1 + (x === "L" ? 1 : 0), { b: x, nr: 0 });
  assert.ok(r.tlf.every((p) => p.S.spill.r.utfall === "reddet"), "found on every phone");
  alle();
  // The English phone is the next in the ring: it goes on, and the match with it.
  assert.deepEqual(r.tlf.map((p) => p.def.nett.tur(p.S)), [1, 1, 1]);
  assert.match(ballHtml(en), /data-h="neste"/);
  r.trekk(1, { neste: 0 });
  assert.ok(r.tlf.every((p) => p.S.spill.nr === 1 && p.S.spill.r === null));
  // Its own word is typed on its own keys – A–Z (see the end of this test); the keys the others
  // guess on, and the ones its own page shows them trying, are the same 29 …
  r.trekk(1, { ord: "BLUEBERRY", k: "", nr: 1 });
  assert.deepEqual([taster(en), taster(nb), taster(da)], [29, 29, 29]);
  assert.match(ballHtml(en), /class="bl-tast vid3 bl-hintknapp"/);
  // … and a Norwegian guesser may try Å: a wrong letter on every phone, a balloon gone – and on
  // the English phone the key is there to show it.
  r.trekk(0, { b: "Å", nr: 1 });
  assert.ok(r.tlf.every((p) => JSON.stringify(p.S.spill.r.gjettet) === '["Å"]'));
  assert.equal(taster(en), 29);
  assert.deepEqual(ballTast(ballHtml(en), "Å"), ["feil", ' aria-disabled="true"']);
  assert.deepEqual(ballTast(ballHtml(da), "Å"), ["feil", ' aria-disabled="true"']);
  alle();
  for (const meg of [0, 1, 2]) likt(nb, r.sen(meg), ballFelt);

  // A + a combining ring (two signs, as some keyboards send Å) is the one letter Å on every
  // phone; so with the two dots that make no letter here. A guess is one sign, never two.
  const nfd = rom("ballongen", 3, BALL, 20261115, 1, { sprak: SPRAK });
  assert.equal("BLA\u030ABÆR".length, 7);
  nfd.trekk(0, { ord: "BLA\u030ABÆR", k: "", nr: 0 });
  for (const p of nfd.tlf) assert.deepEqual([p.S.spill.r.o, p.S.spill.r.o.length], ["BLÅBÆR", 6], `seat ${p.meg}`);
  nfd.trekk(1, { b: "A\u030A", nr: 0 });
  nfd.trekk(2, { b: "\u030A", nr: 0 });
  assert.ok(nfd.tlf.every((p) => p.S.spill.r.gjettet.length === 0));
  nfd.trekk(1, { b: "Å", nr: 0 });
  assert.deepEqual(ballRuter(ballHtml(nfd.tlf[2])).map((x) => x[1]), ["", "", "Å", "", "", ""]);
  likt(nfd.tlf[0], nfd.tlf[1], ballFelt);
  likt(nfd.tlf[0], nfd.tlf[2], ballFelt);
  const tom = rom("ballongen", 2, BALL, 20261115, 1, { sprak: [undefined, "en"] });
  tom.trekk(0, { ord: "KA\u0308TT", k: "", nr: 0 }); // (Ä: a letter in neither alphabet)
  assert.ok(tom.tlf.every((p) => p.S.spill.r === null));

  // A live English page in a room with a Norwegian writer: a tap on Å is sent; its own typing
  // keys are still A–Z.
  const s = ballSide(2, 1, BALL, 20261115, { sprak: [undefined, "en"] });
  assert.equal(s.c.R.sprak, "en");
  s.fraRommet(0, { ord: "BLÅBÆR", k: "", nr: 0 });
  s.H("bokstav", "Å");
  assert.deepEqual(s.linje.sendt, [[1, { b: "Å", nr: 0 }]]);
  s.fraRommet(1, { b: "Å", nr: 0 });
  for (const [n, x] of ["B", "L", "Æ", "R"].entries()) {
    s.H("bokstav", x);
    assert.deepEqual(s.linje.sendt.at(-1), [2 + n, { b: x, nr: 0 }]);
    s.fraRommet(1, { b: x, nr: 0 });
  }
  assert.equal(s.c.S.spill.r.utfall, "reddet");
  s.H("neste");
  s.fraRommet(1, { neste: 0 });
  assert.equal(s.c.S.skjerm, "skriv");
  assert.ok(!/data-h="skriv" data-v="[ÆØÅ]"/.test(s.html()), "the English phone types on A–Z");
  for (const v of ["Å", "Æ", "O", "X"]) s.H("skriv", v);
  assert.equal(s.c.S.spill.utkast, "OX");
});

// A live page of Ballongen on one seat, with a line as the kit has it: one move on its way at a
// time, asking for the next place in the room's list. A move from the room is played live on this
// page and as a replay on the room's other phones. What the page did is kept in `hendt`. The clock
// and the timers are the test's own (fram: time passes and what is due runs; klokke: time passes
// and nothing runs, as in a tab that sleeps). valg.sprak: as for rom().
function ballSide(antall, meg, oppsett = BALL, fro = 20261115, valg = {}) {
  const r = rom("ballongen", antall, oppsett, fro, 1, valg);
  const c = r.tlf[meg];
  const hendt = { tegnet: 0, lyd: [], sagt: [], konfetti: 0, statistikk: [], kveld: 0, gatt: [] };
  const verden = c.R.esc.constructor("return globalThis")(); // (the page's own global object)
  const koe = [];
  let sistTimer = 0;
  let tid = 1000;
  verden.performance = { now: () => tid };
  verden.setTimeout = (f, ms = 0) => {
    koe.push({ id: ++sistTimer, f, nar: tid + ms });
    return sistTimer;
  };
  verden.clearTimeout = (id) => {
    const i = koe.findIndex((e) => e.id === id);
    if (i >= 0) koe.splice(i, 1);
  };
  for (const k of Object.keys(c.R.lyd)) if (typeof c.R.lyd[k] === "function") c.R.lyd[k] = () => void hendt.lyd.push(k);
  const html = () => c.def.skjermer[c.S.skjerm].vis(c.S);
  Object.assign(c.R, {
    // (A draw reads the state, as in the browser.)
    vis: () => {
      hendt.tegnet += 1;
      html();
    },
    gaTil: (navn) => {
      c.S.skjerm = navn;
      hendt.gatt.push(navn);
      if (c.def.skjermer[navn].inn) c.def.skjermer[navn].inn(c.S);
    },
    si: (x) => void hendt.sagt.push(String(x)),
    statistikk: (x) => void hendt.statistikk.push(x),
    konfetti: () => void (hendt.konfetti += 1),
    toast() {},
    vibrer() {},
    stoppKonfetti() {},
    holdVaken() {},
    slippVaken() {},
    lagre() {},
    rolig: () => false,
    vakt: () => () => true,
  });
  c.R.kveld.registrer = () => void (hendt.kveld += 1);
  c.S.skjerm = c.def.nett.skjerm(c.S);
  const linje = { paVei: null, sendt: [], tilkoblet: true };
  c.R.nett.venter = () => linje.paVei != null;
  c.R.nett.tilkoblet = () => linje.tilkoblet;
  c.R.nett.send = (t) => {
    if (!linje.tilkoblet || linje.paVei != null) return false;
    linje.paVei = r.logg.length;
    linje.sendt.push([linje.paVei, somJson(t)]);
    return true;
  };
  const okt = (p, n, gjenspill) => ({ n, gjenspill, meg: p.meg, kamp: 1, fro, oppsett, antall, ute: [...p.ute], rng: n == null ? null : p.R.nett.tilfeldig(fro, n) });
  const etter = () => void c.def.nett.etter(c.S, okt(c, null, false));
  const el = (v) => ({ dataset: { v: String(v) }, classList: { add() {}, remove() {} } });
  return {
    r,
    c,
    linje,
    hendt,
    html,
    etter,
    H: (h, v = "") => c.def.handlinger[h](el(v), null, c.S),
    // A move from the room, as the kit plays it: a move of ours that asked for this place is not on
    // its way any more; then the game's trekk (or borte) and etter.
    fraRommet(sete, t) {
      const n = r.logg.length;
      r.logg.push([sete, t]);
      if (linje.paVei != null && linje.paVei <= n) linje.paVei = null;
      for (const p of r.tlf) {
        if (t.$ === "borte") {
          p.ute.add(sete);
          p.def.nett.borte(p.S, sete, okt(p, n, p !== c));
        } else p.def.nett.trekk(p.S, somJson(t), sete, okt(p, n, p !== c));
      }
      etter();
    },
    // The room's «utdatert» for a move that came too late: nothing is on its way, a draw, etter.
    utdatert() {
      linje.paVei = null;
      c.R.vis();
      etter();
    },
    // The room's «fort» (its brake on fast messages), as the kit takes it: a move it holds to be on
    // its way is not any more, and a draw. When it holds none (the «utdatert» for a move that was
    // sent again has cleared the mark), it does nothing but tell the player to slow down.
    fort() {
      if (linje.paVei == null) return;
      linje.paVei = null;
      c.R.vis();
    },
    klokke: (ms) => void (tid += ms),
    fram(ms) {
      tid += ms;
      for (let i = koe.findIndex((e) => e.nar <= tid); i >= 0; i = koe.findIndex((e) => e.nar <= tid)) koe.splice(i, 1)[0].f();
    },
  };
}
const ballTast = (html, b) => (new RegExp(`<button class="bl-tast ([a-z]*)" data-h="bokstav" data-v="${b}" data-stille( aria-disabled="true")?`).exec(html) || []).slice(1, 3).map((x) => x || "");

test("Ballongen: the keys give nothing away – an English phone on the net has the same 29 keys and the same narrow hint key before and after a word with Å is set, whatever the word and whoever is in the room", () => {
  // Every key of the guessing keyboard as it is drawn: its classes, its letter and whether it is live.
  const tastene = (p) => [...ballHtml(p).matchAll(/<button class="(bl-tast[^"]*)" data-h="(bokstav|hint)"(?: data-v="([^"]*)")?[^>]*?( aria-disabled="true")?[ >]/g)].map((m) => m.slice(1, 5).map((x) => x || ""));
  const ALLE = "ABCDEFGHIJKLMNOPQRSTUVWXYZÆØÅ".split("");
  const los = (r, nr) => {
    const { o, skriver } = r.tlf[0].S.spill.r;
    const gjetter = r.tlf.findIndex((p) => p.meg !== skriver);
    for (const b of new Set(o.replace(/ /g, ""))) r.trekk(gjetter, { b, nr });
    assert.ok(r.tlf.every((p) => p.S.spill.r.utfall === "reddet"));
    r.trekk(r.tlf[0].def.nett.tur(r.tlf[0].S), { neste: nr });
  };
  // One match: Norwegian, English, Norwegian. The English phone guesses word 0 (no Æ, Ø or Å in
  // it), makes word 1 itself, and guesses word 2 – which has an Å.
  const r = rom("ballongen", 3, BALL, 20261115, 1, { sprak: [undefined, "en", undefined] });
  const en = r.tlf[1];
  assert.equal(en.R.sprak, "en");
  r.trekk(0, { ord: "BLUEBERRY", k: "", nr: 0 });
  const for_ = tastene(en);
  assert.deepEqual(for_.filter((x) => x[1] === "bokstav").map((x) => x[2]), ALLE, "all 29 keys, in the order of the Norwegian keys");
  assert.ok(for_.every((x) => x[3] === ""), "every key is live");
  assert.deepEqual(for_.at(-1).slice(0, 2), ["bl-tast vid3 bl-hintknapp", "hint"], "the hint key is the narrow one");
  los(r, 0);
  r.trekk(1, { ord: "PIE", k: "", nr: 1 });
  los(r, 1);
  r.trekk(2, { ord: "BLÅBÆR", k: "", nr: 2 });
  assert.equal(en.S.spill.r.o, "BLÅBÆR");
  assert.deepEqual(tastene(en), for_, "the same keys, key for key, now that the word has an Å");
  const helSide = ballHtml(en);
  // The same on a word with all three, in a room of its own, in a room with only English phones,
  // and – letter for letter – on a Norwegian and a Danish guesser's phone.
  for (const [sprak, ord] of [
    [[undefined, "en"], "ØL"],
    [[undefined, "en"], "BLÅBÆR ØL"],
    [[undefined, "en"], "PIE"],
    [["en", "en"], "PIE"],
    [["da", "en"], "ÆBLE"],
  ]) {
    const x = rom("ballongen", 2, BALL, 20261115, 1, { sprak });
    x.trekk(0, { ord, k: "", nr: 0 });
    assert.deepEqual(tastene(x.tlf[1]), for_, `${sprak.map((z) => z || "nb")}: ${ord}`);
  }
  for (const sprak of [undefined, "da"]) {
    const x = rom("ballongen", 2, BALL, 20261115, 1, { sprak: ["en", sprak] });
    x.trekk(0, { ord: "PIE", k: "", nr: 0 });
    assert.deepEqual(tastene(x.tlf[1]), for_, `a ${sprak || "nb"} guesser`);
  }
  // Nothing else on the guesser's page tells either: the whole page for a six-letter word with Æ
  // and Å is, sign for sign, the page for a six-letter word without (same match, same seats).
  const y = rom("ballongen", 3, BALL, 20261115, 1, { sprak: [undefined, "en", undefined] });
  y.trekk(0, { ord: "BLUEBERRY", k: "", nr: 0 });
  los(y, 0);
  y.trekk(1, { ord: "PIE", k: "", nr: 1 });
  los(y, 1);
  y.trekk(2, { ord: "BANANA", k: "", nr: 2 });
  assert.equal(y.tlf[1].S.spill.r.o, "BANANA");
  assert.ok(ballHtml(y.tlf[1]) === helSide, "the guesser's page is the same for BANANA and BLÅBÆR");
});

test("Ballongen: two guesses sent at the same moment for the same place – the one the room drops is sent again by itself while the word still asks for it, the key shows it is on its way, and no letter is ever counted twice", () => {
  // Seat 1 is the live phone; seat 0 has made the word (place 0 in the room's list).
  const medOrd = (ord = "RAR BIL") => {
    const s = ballSide(3, 1);
    s.fraRommet(0, { ord, k: "", nr: 0 });
    assert.equal(s.c.S.skjerm, "gjett");
    return s;
  };
  const { r, c, linje, hendt, html, etter, H, fraRommet, utdatert } = medOrd();
  const g = () => c.S.spill.r;
  assert.deepEqual(ballTast(html(), "A"), ["", ""], "live");
  H("bokstav", "A");
  assert.deepEqual(linje.sendt, [[1, { b: "A", nr: 0 }]]);
  // On its way: the key says so, no key can be tapped, and the letter is not played yet.
  assert.deepEqual(ballTast(html(), "A"), ["sendt", ' aria-disabled="true"']);
  assert.deepEqual(ballTast(html(), "E"), ["", ' aria-disabled="true"']);
  assert.match(html(), /class="bl-tastatur venter"/);
  assert.match(html(), /aria-label="A, sendes …"/);
  assert.deepEqual(somJson(g().gjettet), []);
  H("bokstav", "A");
  H("bokstav", "E");
  H("hint");
  etter();
  assert.equal(linje.sendt.length, 1, "nothing came in between: nothing goes again");
  // Seat 2 tapped X at the same moment and got place 1: the room plays that and drops ours.
  fraRommet(2, { b: "X", nr: 0 });
  assert.deepEqual(somJson(g().gjettet), ["X"]);
  assert.deepEqual(linje.sendt, [[1, { b: "A", nr: 0 }], [2, { b: "A", nr: 0 }]], "sent again by itself, for the next place");
  assert.deepEqual(ballTast(html(), "A"), ["sendt", ' aria-disabled="true"'], "still on its way");
  assert.deepEqual(ballTast(html(), "X"), ["feil", ' aria-disabled="true"']);
  // The room's «utdatert» for the first one comes after: nothing more goes, and the key is not live.
  utdatert();
  assert.equal(linje.sendt.length, 2);
  assert.deepEqual(ballTast(html(), "A"), ["sendt", ' aria-disabled="true"'], "not live a second time");
  H("bokstav", "A");
  H("bokstav", "E");
  etter();
  etter();
  assert.equal(linje.sendt.length, 2, "once per move that came in between – never in a loop");
  // Seat 2 gets in first once more – with a hint this time: again.
  fraRommet(2, { hint: 0, nr: 0 });
  assert.deepEqual(linje.sendt[2], [3, { b: "A", nr: 0 }]);
  utdatert();
  assert.equal(linje.sendt.length, 3);
  // Now it arrives: played once, and never sent again.
  fraRommet(1, { b: "A", nr: 0 });
  assert.equal(linje.paVei, null);
  assert.deepEqual(somJson([g().gjettet, g().hvem]), [["X", "A"], [2, 1]]);
  assert.deepEqual(ballTast(html(), "A"), ["riktig", ' aria-disabled="true"']);
  assert.deepEqual(ballTast(html(), "E"), ["", ""], "the keys are live again");
  etter();
  utdatert();
  assert.equal(linje.sendt.length, 3, "a guess that arrived is never sent twice");
  for (const p of r.tlf) likt(c, p, ballFelt);
  assert.deepEqual(hendt.lyd.filter((x) => x === "riktig").length, 1);

  // Both tap the SAME letter at the same moment: the room plays the other one's. Ours is dropped –
  // not sent again – and the key shows why: the letter is tried. Were ours played too, it would
  // count for nothing.
  const lik = medOrd();
  lik.H("bokstav", "X");
  assert.deepEqual(ballTast(lik.html(), "X"), ["sendt", ' aria-disabled="true"']);
  lik.fraRommet(2, { b: "X", nr: 0 });
  assert.equal(lik.linje.sendt.length, 1, "not sent again: the letter is tried");
  assert.deepEqual(ballTast(lik.html(), "X"), ["feil", ' aria-disabled="true"'], "the key shows the letter is used");
  assert.deepEqual(ballTast(lik.html(), "E"), ["", ""], "and the others are live");
  lik.utdatert();
  lik.etter();
  assert.equal(lik.linje.sendt.length, 1);
  lik.fraRommet(1, { b: "X", nr: 0 });
  lik.fraRommet(2, { b: "X", nr: 0 });
  assert.deepEqual(somJson(lik.c.S.spill.r.gjettet), ["X"], "one balloon, not two or three");
  assert.match(lik.html(), /5 ballonger igjen/);
  for (const p of lik.r.tlf) likt(lik.c, p, ballFelt);

  // The other one's letter finishes the word: ours is dropped, and the answer is on the screen.
  const ferdig = medOrd("KO");
  ferdig.fraRommet(2, { b: "K", nr: 0 });
  ferdig.H("bokstav", "E");
  ferdig.fraRommet(2, { b: "O", nr: 0 });
  assert.equal(ferdig.c.S.spill.r.utfall, "reddet");
  assert.equal(ferdig.linje.sendt.length, 1, "nothing is sent into a word that is done");
  assert.match(ferdig.html(), /class="bl-svar"/);
  ferdig.utdatert();
  // … and the move that goes on is this phone's (the next in the ring): sent once, back once.
  ferdig.H("neste");
  ferdig.H("neste");
  assert.deepEqual(ferdig.linje.sendt[1], [3, { neste: 0 }]);
  assert.equal(ferdig.linje.sendt.length, 2);
  assert.match(ferdig.html(), /data-h="neste"[^>]* disabled/);
  ferdig.fraRommet(1, { neste: 0 });
  assert.deepEqual([ferdig.c.S.spill.nr, ferdig.c.S.skjerm], [1, "skriv"]);

  // Two hints asked for at the same moment are one hint; ours is dropped, and the hint is there.
  const hint = medOrd();
  hint.fraRommet(2, { b: "R", nr: 0 });
  hint.H("hint");
  assert.deepEqual(hint.linje.sendt, [[2, { hint: 0, nr: 0 }]]);
  assert.match(hint.html(), /data-h="hint" aria-disabled="true"/);
  hint.fraRommet(2, { hint: 0, nr: 0 });
  assert.equal(hint.linje.sendt.length, 1);
  assert.equal(hint.c.S.spill.r.hint, 1);
  hint.fraRommet(1, { hint: 0, nr: 0 });
  assert.equal(hint.c.S.spill.r.hint, 1, "counted once");

  // Dropped for another reason («fort»): nobody took its place, so nothing goes by itself – not
  // now, and not when the next move comes. The key is live again, and a new tap sends.
  const fort = medOrd();
  fort.H("bokstav", "A");
  fort.fort();
  assert.deepEqual(ballTast(fort.html(), "A"), ["", ""], "the key is back");
  fort.fraRommet(2, { b: "X", nr: 0 });
  assert.equal(fort.linje.sendt.length, 1, "a guess the phone was told did not go never goes later by itself");
  fort.H("bokstav", "E");
  assert.deepEqual(fort.linje.sendt[1], [2, { b: "E", nr: 0 }]);
  // The line died with a guess on its way and came back with nothing new: the same.
  const dod = medOrd();
  dod.H("bokstav", "A");
  dod.linje.tilkoblet = false;
  dod.H("bokstav", "E");
  dod.linje.tilkoblet = true;
  dod.linje.paVei = null;
  const tegnet = dod.hendt.tegnet;
  dod.etter();
  assert.equal(dod.linje.sendt.length, 1);
  assert.ok(dod.hendt.tegnet > tegnet, "the keys are drawn again");
  assert.deepEqual(ballTast(dod.html(), "A"), ["", ""]);
  // A new match in the room: nothing from the one before is owed.
  const ny = medOrd();
  ny.H("bokstav", "A");
  ny.linje.paVei = null;
  ny.c.def.nett.start(ny.c.S, { n: null, gjenspill: true, meg: 1, kamp: 2, fro: 777, oppsett: BALL, antall: 3, ute: [], rng: null });
  ny.etter();
  assert.equal(ny.linje.sendt.length, 1, "the old guess is not sent into the new match");
});

test("Ballongen: a move that went again by itself and was then stopped by the room's brake is never a dead end – after a short while the keys, «Ferdig» and the button that goes on are live again and a tap sends again; nothing is ever played twice", () => {
  const medOrd = (ord = "RAR BIL") => {
    const s = ballSide(3, 1);
    s.fraRommet(0, { ord, k: "", nr: 0 });
    return s;
  };
  // Seat 1 and seat 2 guess at the same moment: seat 2's letter gets the place, ours goes again by
  // itself – and that one the room stops («fort»). The kit took nothing to be on its way after
  // the «utdatert» for the first, so it does not even draw.
  const s = medOrd();
  s.H("bokstav", "A");
  s.fraRommet(2, { b: "X", nr: 0 });
  s.utdatert();
  s.fort();
  assert.deepEqual(s.linje.sendt.map((x) => x[0]), [1, 2]);
  assert.deepEqual(ballTast(s.html(), "A"), ["sendt", ' aria-disabled="true"']);
  // Right away the answer may still come: a tap sends nothing, and nothing is let go of.
  s.H("bokstav", "A");
  s.H("bokstav", "E");
  s.fram(1000);
  s.H("bokstav", "A");
  s.etter();
  assert.equal(s.linje.sendt.length, 2);
  assert.deepEqual(ballTast(s.html(), "A"), ["sendt", ' aria-disabled="true"']);
  // After the short while the phone lets go by itself: drawn again, every key live.
  const tegnet = s.hendt.tegnet;
  s.fram(700);
  assert.ok(s.hendt.tegnet > tegnet, "drawn again when the while is over");
  assert.deepEqual(ballTast(s.html(), "A"), ["", ""], "the key is live again");
  assert.deepEqual(ballTast(s.html(), "E"), ["", ""]);
  assert.ok(!/bl-tastatur venter/.test(s.html()));
  s.etter();
  assert.equal(s.linje.sendt.length, 2, "nothing goes by itself");
  // A tap sends again, for the place that is next now; it is played once.
  s.H("bokstav", "A");
  assert.deepEqual(s.linje.sendt[2], [2, { b: "A", nr: 0 }]);
  s.fraRommet(1, { b: "A", nr: 0 });
  assert.deepEqual(somJson([s.c.S.spill.r.gjettet, s.c.S.spill.r.hvem]), [["X", "A"], [2, 1]]);
  s.fram(10000);
  s.etter();
  assert.equal(s.linje.sendt.length, 3);
  for (const p of s.r.tlf) likt(s.c, p, ballFelt);

  // A tab that sleeps runs no timer: the keys still look dead, but a tap after the while sends.
  const sover = medOrd();
  sover.H("bokstav", "A");
  sover.fraRommet(2, { b: "X", nr: 0 });
  sover.utdatert();
  sover.fort();
  sover.klokke(1499);
  sover.H("bokstav", "E");
  assert.equal(sover.linje.sendt.length, 2);
  sover.klokke(2);
  sover.H("bokstav", "E");
  assert.deepEqual(sover.linje.sendt[2], [2, { b: "E", nr: 0 }]);

  // The one who goes on taps «Lag neste ord» at the moment another seat leaves: the seat's leaving
  // takes the place, ours goes again by itself and is stopped. Nothing more comes from the room –
  // and still it is no dead end.
  const n = medOrd("KO");
  n.fraRommet(2, { b: "K", nr: 0 });
  n.fraRommet(2, { b: "O", nr: 0 });
  assert.match(n.html(), /data-h="neste"/);
  n.H("neste");
  n.fraRommet(2, { $: "borte" });
  assert.deepEqual(n.linje.sendt, [[3, { neste: 0 }], [4, { neste: 0 }]]);
  n.utdatert();
  n.fort();
  assert.match(n.html(), /data-h="neste"[^>]* disabled/);
  n.H("neste");
  assert.equal(n.linje.sendt.length, 2);
  n.fram(1700);
  assert.ok(/data-h="neste"/.test(n.html()) && !/data-h="neste"[^>]* disabled/.test(n.html()), "the button is live again");
  n.H("neste");
  assert.deepEqual(n.linje.sendt[2], [4, { neste: 0 }]);
  n.fraRommet(1, { neste: 0 });
  assert.deepEqual([n.c.S.spill.nr, n.c.S.skjerm], [1, "skriv"]);
  n.fram(10000);
  assert.equal(n.linje.sendt.length, 3);

  // The writer's word, the same way: the draft is kept, and «Ferdig» sends it again.
  const w = ballSide(3, 0);
  for (const v of ["K", "O"]) w.H("skriv", v);
  w.H("ferdig");
  w.fraRommet(2, { $: "borte" });
  assert.deepEqual(w.linje.sendt, [[0, { ord: "KO", k: "", nr: 0 }], [1, { ord: "KO", k: "", nr: 0 }]]);
  w.utdatert();
  w.fort();
  assert.match(w.html(), /data-h="ferdig"[^>]* disabled/);
  w.fram(1700);
  assert.ok(!/data-h="ferdig"[^>]* disabled/.test(w.html()), "«Ferdig» is live again");
  assert.match(w.html(), /data-h="skriv" data-v="A">/, "and so are the keys");
  assert.equal(w.c.S.spill.utkast, "KO");
  w.H("ferdig");
  assert.deepEqual(w.linje.sendt[2], [1, { ord: "KO", k: "", nr: 0 }]);
  w.fraRommet(0, { ord: "KO", k: "", nr: 0 });
  assert.deepEqual([w.c.S.skjerm, w.c.S.spill.r.o], ["gjett", "KO"]);

  // The line was only slow: the letter that went again arrives after the phone let go of it. It
  // is played once – and a letter tapped in the meantime is played too, after it.
  const treg = medOrd();
  treg.H("bokstav", "A");
  treg.fraRommet(2, { b: "X", nr: 0 });
  treg.utdatert();
  treg.fram(1700);
  treg.H("bokstav", "B");
  assert.deepEqual(treg.linje.sendt[2], [2, { b: "B", nr: 0 }]);
  treg.fraRommet(1, { b: "A", nr: 0 }); // the slow one: it has the place B asked for
  assert.deepEqual(treg.linje.sendt[3], [3, { b: "B", nr: 0 }], "B goes again by itself");
  treg.utdatert(); // (the room's answer to the B that asked for A's place)
  assert.deepEqual(ballTast(treg.html(), "B"), ["sendt", ' aria-disabled="true"']);
  treg.fraRommet(1, { b: "B", nr: 0 });
  assert.deepEqual(somJson([treg.c.S.spill.r.gjettet, treg.c.S.spill.r.hvem]), [["X", "A", "B"], [2, 1, 1]]);
  assert.equal(treg.linje.sendt.length, 4);
  for (const p of treg.r.tlf) likt(treg.c, p, ballFelt);
});

test("Ballongen: a slow copy of a guess that went again by itself arrives after the player has tapped the same letter again – the letter is played once on every phone: one balloon for a wrong one, one tile and nothing more for a right one", () => {
  // Seat 1's page, three phones, the word «RAR BIL» from seat 0. X is not in the word, A is.
  for (const [b, klasse, gjettet, igjen, tilSlutt, ruter] of [
    ["X", "feil", ["Q", "X"], /4 ballonger igjen/, /3 ballonger igjen/, ["", "", "", "", "", ""]],
    ["A", "riktig", ["Q", "A"], /5 ballonger igjen/, /4 ballonger igjen/, ["", "A", "", "", "", ""]],
  ]) {
    const s = ballSide(3, 1);
    s.fraRommet(0, { ord: "RAR BIL", k: "", nr: 0 });
    // The tap; seat 2's Q takes the place in the room's list, ours goes again by itself (the
    // second copy – on a slow line), and the room's «utdatert» for the first comes.
    s.H("bokstav", b);
    s.fraRommet(2, { b: "Q", nr: 0 });
    s.utdatert();
    assert.deepEqual(s.linje.sendt, [[1, { b, nr: 0 }], [2, { b, nr: 0 }]]);
    assert.deepEqual(ballTast(s.html(), b), ["sendt", ' aria-disabled="true"']);
    // Nothing comes back within the short while: the key is live again, and the player taps the
    // same letter once more. A third copy goes, for the same place as the second.
    s.fram(1700);
    assert.deepEqual(ballTast(s.html(), b), ["", ""]);
    s.H("bokstav", b);
    assert.deepEqual(s.linje.sendt[2], [2, { b, nr: 0 }]);
    assert.equal(s.linje.sendt.length, 3);
    // Now the slow copy arrives: the room gave it the place, and every phone plays it.
    s.fraRommet(1, { b, nr: 0 });
    assert.deepEqual(somJson([s.c.S.spill.r.gjettet, s.c.S.spill.r.hvem]), [gjettet, [2, 1]]);
    assert.deepEqual(ballTast(s.html(), b), [klasse, ' aria-disabled="true"']);
    assert.match(s.html(), igjen);
    // The room refuses the third copy (its place is taken): it is not sent again – not now, not
    // by a timer, not when other moves come.
    s.utdatert();
    s.etter();
    s.fram(10000);
    s.fraRommet(2, { b: "Z", nr: 0 });
    assert.equal(s.linje.sendt.length, 3, "the copy the room refused is forgotten");
    // And were a copy to be played all the same (a room gone wrong), the rules count it for
    // nothing, on every phone.
    s.fraRommet(1, { b, nr: 0 });
    assert.deepEqual(somJson([s.c.S.spill.r.gjettet, s.c.S.spill.r.hvem]), [[...gjettet, "Z"], [2, 1, 2]], "once");
    assert.equal(s.c.S.spill.r.gjettet.filter((x) => x === b).length, 1);
    assert.deepEqual(ballRuter(s.html()).map((x) => x[1]), ruter);
    assert.match(s.html(), tilSlutt, "Q, the letter and Z: no balloon more than that");
    for (const p of s.r.tlf) {
      likt(s.c, p, ballFelt);
      assert.equal(p.S.spill.r.gjettet.filter((x) => x === b).length, 1, `seat ${p.meg}`);
    }
    for (const meg of [0, 1, 2]) likt(s.c, s.r.sen(meg), ballFelt);
  }
});

test("Ballongen: the writer's phone – the word is typed on the game's own keys, cleaned before it is sent, sent once, and the screen waits for the room; the draft never leaves the phone before «Ferdig»", () => {
  const s = ballSide(3, 0);
  const { c, linje, html, H, fraRommet } = s;
  assert.equal(c.S.skjerm, "skriv");
  for (const v of ["R", "A", "R", "mellomrom", "mellomrom", "B", "I", "L", "1", "<", "é", "mellomrom"]) H("skriv", v);
  assert.equal(c.S.spill.utkast, "RAR BIL ");
  assert.ok(!html().includes("RAR") && !html().includes("BIL"), "dots, until the eye is held");
  assert.deepEqual(linje.sendt, [], "typing sends nothing");
  c.S.spill.ekat = "ting";
  H("ferdig");
  assert.deepEqual(linje.sendt, [[0, { ord: "RAR BIL", k: "ting", nr: 0 }]]);
  // On its way: «Ferdig» and the keys are off, and another tap sends nothing.
  assert.match(html(), /data-h="ferdig"[^>]* disabled/);
  assert.ok(!/data-h="skriv" data-v="[A-Z]">/.test(html()), "every key is off");
  H("ferdig");
  H("skriv", "X");
  H("skriv", "slett");
  assert.equal(linje.sendt.length, 1);
  assert.equal(c.S.spill.utkast, "RAR BIL ");
  // A seat leaving took its place in the room's list: the word goes again by itself.
  fraRommet(2, { $: "borte" });
  assert.deepEqual(linje.sendt[1], [1, { ord: "RAR BIL", k: "ting", nr: 0 }]);
  fraRommet(0, { ord: "RAR BIL", k: "ting", nr: 0 });
  assert.deepEqual([c.S.skjerm, c.S.spill.r.o, c.S.spill.utkast, c.S.spill.ekat], ["gjett", "RAR BIL", "", ""]);
  assert.equal(linje.sendt.length, 2);
  assert.ok(s.hendt.sagt.includes("Ordet er klart. Nå gjetter de andre!"));
  // The writer cannot guess: a tap, a key on a real keyboard, the hint – nothing is sent.
  H("bokstav", "R");
  H("hint");
  H("angre");
  assert.equal(linje.sendt.length, 2);
  // A draft that is no word (it cannot come from the keys) is not sent.
  const t = ballSide(2, 0);
  for (const utkast of ["<b>KATT</b>", "katt", "KATT1", "ABCDEFGHIJKLMNOP", "A B C D", "K"]) {
    t.c.S.spill.utkast = utkast;
    t.H("ferdig");
    assert.deepEqual(t.linje.sendt, [], utkast);
  }
  // Not the writer's phone: nothing to type on, and «Ferdig» sends nothing.
  const andre = ballSide(2, 1);
  assert.equal(andre.c.S.skjerm, "gi");
  andre.c.S.spill.utkast = "KATT";
  andre.c.S.skjerm = "skriv";
  andre.H("ferdig");
  assert.deepEqual(andre.linje.sendt, []);
});

test("Ballongen: moves that are invalid, late, doubled, from another seat or in the wrong phase are ignored on every phone alike, and never throw", () => {
  const r = rom("ballongen", 3, BALL);
  const [a, b, c] = r.tlf;
  const stilling = () => JSON.stringify(r.tlf.map((p) => ballFelt(somJson(p.S.spill))));
  const SKROT = [null, 0, 7, "x", "", true, [], [1, 2], {}, { x: 1 }, { $: "x" }, { b: "A" }, { b: "A", nr: "0" }, { b: "A", nr: 5 }, { b: "A", nr: -1 }, { b: "A", nr: 0.5 }, { b: "AA", nr: 0 }, { b: "", nr: 0 }, { b: " ", nr: 0 }, { b: "a", nr: 0 }, { b: "1", nr: 0 }, { b: "É", nr: 0 }, { b: 1, nr: 0 }, { b: null, nr: 0 }, { b: ["A"], nr: 0 }, { b: "<", nr: 0 }, { hint: "0", nr: 0 }, { hint: 0 }, { hint: -1, nr: 0 }, { hint: 5, nr: 0 }, { hint: 0.5, nr: 0 }, { neste: "0" }, { neste: 1 }, { neste: -1 }, { neste: null }, { ord: "KATT" }, { ord: "KATT", nr: 3 }, { ord: "KATT", k: 5, nr: "0" }];
  // In every phase: while the word is made, while it is guessed, when it is done, when the match is over.
  const faser = [
    () => {},
    () => r.trekk(0, { ord: "RAR BIL", k: "", nr: 0 }),
    () => {
      for (const x of ["R", "A", "B", "I", "L"]) r.trekk(1, { b: x, nr: 0 });
    },
    () => {
      r.trekk(1, { neste: 0 });
      r.trekk(1, { ord: "KO", k: "", nr: 1 });
      for (const x of ["K", "O"]) r.trekk(2, { b: x, nr: 1 });
      r.trekk(2, { neste: 1 });
      r.trekk(2, { ord: "KU", k: "", nr: 2 });
      for (const x of ["K", "U"]) r.trekk(0, { b: x, nr: 2 });
      r.trekk(0, { neste: 2 });
    },
  ];
  for (const [f, fase] of faser.entries()) {
    fase();
    const for_ = stilling();
    for (const t of SKROT) {
      for (const sete of [0, 1, 2, -1, 3, 99, 1.5, "1", null, undefined]) {
        // (Seat 1 may guess a letter in the second phase: that move is tried further down.)
        assert.doesNotThrow(() => r.trekk(sete, t), `phase ${f}: ${JSON.stringify(t)} from ${sete}`);
        assert.equal(stilling(), for_, `phase ${f}: ${JSON.stringify(t)} from seat ${sete} changed something`);
      }
    }
    // Real moves – from a seat that is not in the room, and each one out of its phase or turn.
    const ekte = [{ ord: "KATT", k: "", nr: a.S.spill.nr }, { b: "E", nr: a.S.spill.nr }, { hint: a.S.spill.r ? a.S.spill.r.hint : 0, nr: a.S.spill.nr }, { neste: a.S.spill.nr }];
    for (const t of ekte) for (const sete of [-1, 3, 7]) r.trekk(sete, t);
    assert.equal(stilling(), for_, `phase ${f}: a seat outside the room`);
    const lov = [
      [[0, 0], [], [], []],
      [[], [1, 2], [1, 2], []],
      [[], [], [], [1]],
      [[], [], [], []],
    ][f];
    ekte.forEach((t, hva) => {
      for (const sete of [0, 1, 2]) {
        if (lov[hva].includes(sete)) continue;
        r.trekk(sete, t);
        assert.equal(stilling(), for_, `phase ${f}: ${JSON.stringify(t)} from seat ${sete}`);
      }
    });
    likt(a, b, ballFelt);
    likt(a, c, ballFelt);
  }
  assert.ok(a.def.nett.ferdig(a.S));
  // A guess that comes late: for the word before, into the next one.
  const sen = rom("ballongen", 2, BALL);
  sen.trekk(0, { ord: "KO", k: "", nr: 0 });
  sen.trekk(1, { b: "K", nr: 0 });
  sen.trekk(1, { b: "K", nr: 0 }); // doubled
  sen.trekk(1, { b: "O", nr: 0 });
  sen.trekk(1, { neste: 0 });
  sen.trekk(1, { neste: 0 }); // doubled
  assert.equal(sen.tlf[0].S.spill.nr, 1);
  sen.trekk(1, { ord: "KATT", k: "", nr: 1 });
  sen.trekk(0, { b: "X", nr: 0 }); // late: it was meant for «KO»
  sen.trekk(0, { hint: 0, nr: 0 });
  assert.deepEqual(somJson([sen.tlf[1].S.spill.r.gjettet, sen.tlf[1].S.spill.r.hint]), [[], 0]);
  // A wrong letter tried twice pops one balloon.
  sen.trekk(0, { b: "X", nr: 1 });
  sen.trekk(0, { b: "X", nr: 1 });
  assert.deepEqual(somJson(sen.tlf[1].S.spill.r.gjettet), ["X"]);
  likt(sen.tlf[0], sen.tlf[1], ballFelt);
});

test("Ballongen: the writer leaves – before the word is given the next in the ring makes theirs; after, the word is guessed to the end; the words the seat had left to make are gone", () => {
  // Two words each for four: 0 1 2 3 0 1 2 3.
  const r = rom("ballongen", 4, { ballonger: 8, egne: 2 });
  const [a, b, c, d] = r.tlf;
  const sp = () => b.S.spill;
  const alle = () => {
    for (const p of [a, c, d]) likt(b, p, ballFelt);
  };
  assert.deepEqual(somJson(sp().plan), [0, 1, 2, 3, 0, 1, 2, 3]);
  // Seat 0 leaves while everyone waits for its word: seat 1 makes the first word instead.
  r.borte(0);
  assert.deepEqual(somJson([sp().plan, sp().runder, sp().nr, sp().ute]), [[1, 2, 3, 1, 2, 3], 6, 0, [0]]);
  assert.deepEqual([b, c, d].map((p) => p.def.nett.skjerm(p.S)), ["skriv", "gi", "gi"]);
  assert.deepEqual([b, c, d].map((p) => p.def.nett.tur(p.S)), [1, 1, 1]);
  assert.match(ballHtml(c), /lager et ord/);
  r.trekk(0, { ord: "KATT", k: "", nr: 0 }); // it is gone
  assert.equal(sp().r, null);
  r.borte(0); // (said twice: once)
  assert.equal(sp().ute.length, 1);
  r.trekk(1, { ord: "KATT", k: "dyr", nr: 0 });
  r.trekk(2, { b: "K", nr: 0 });
  // Seat 1 leaves with its word half guessed: the others go on with it, and its second word is gone.
  r.borte(1);
  assert.deepEqual(somJson([sp().plan, sp().runder, sp().r.o, sp().r.skriver, sp().r.gjettet]), [[1, 2, 3, 2, 3], 5, "KATT", 1, ["K"]]);
  assert.deepEqual([c, d].map((p) => p.def.nett.skjerm(p.S)), ["gjett", "gjett"]);
  assert.deepEqual([c, d].map((p) => p.def.nett.tur(p.S)), [2, 3]);
  r.trekk(1, { b: "A", nr: 0 }); // it is gone
  r.trekk(3, { b: "A", nr: 0 });
  r.trekk(2, { b: "T", nr: 0 });
  assert.equal(sp().r.utfall, "reddet");
  assert.match(ballHtml(d), /class="bl-svar-kat"[\s\S]*?fra /);
  // The next one still in after the writer goes on, and makes the next word.
  assert.deepEqual([c, d].map((p) => p.def.nett.tur(p.S)), [2, 2]);
  r.trekk(1, { neste: 0 });
  r.trekk(3, { neste: 0 });
  assert.ok(sp().r);
  r.trekk(2, { neste: 0 });
  assert.deepEqual([sp().nr, c.def.nett.skjerm(c.S), d.def.nett.skjerm(d.S)], [1, "skriv", "gi"]);
  alle();
  likt(b, r.sen(3), ballFelt);
  // Two left: they make their words for each other to the end.
  const ord = ["SOL", "BIL", "HUS", "KO"];
  for (let n = 1; n < 5; n++) {
    const g = sp().plan[n];
    const andre = g === 2 ? 3 : 2;
    r.trekk(g, { ord: ord[n - 1], k: "", nr: n });
    for (const x of new Set(ord[n - 1])) r.trekk(andre, { b: x, nr: n });
    assert.equal(sp().r.utfall, "reddet");
    assert.equal(c.def.nett.tur(c.S), andre);
    r.trekk(andre, { neste: n });
  }
  assert.ok(c.def.nett.ferdig(c.S) && d.def.nett.ferdig(d.S));
  assert.deepEqual(somJson(sp().logg.map((l) => [l.o, l.skriver])), [["KATT", 1], ["SOL", 2], ["BIL", 3], ["HUS", 2], ["KO", 3]]);
  alle();
  likt(b, r.sen(2), ballFelt);

  // The last writer leaves before the word is given: there is no word left to make – «Kåringen».
  const siste = rom("ballongen", 3, BALL);
  siste.trekk(0, { ord: "KO", k: "", nr: 0 });
  for (const x of ["K", "O"]) siste.trekk(1, { b: x, nr: 0 });
  siste.trekk(1, { neste: 0 });
  siste.trekk(1, { ord: "KU", k: "", nr: 1 });
  for (const x of ["K", "U"]) siste.trekk(2, { b: x, nr: 1 });
  siste.trekk(2, { neste: 1 });
  assert.equal(siste.tlf[0].def.nett.tur(siste.tlf[0].S), 2);
  siste.borte(2);
  for (const p of siste.tlf.slice(0, 2)) assert.ok(p.def.nett.ferdig(p.S) && p.def.nett.skjerm(p.S) === "slutt" && p.S.spill.logg.length === 2);
  assert.match(ballHtml(siste.tlf[0]), /2 av 2 kurver reddet/);
  likt(siste.tlf[0], siste.tlf[1], ballFelt);
  likt(siste.tlf[0], siste.sen(1), ballFelt);
});

test("Ballongen: a guesser leaves – nobody waits for it, the others go on guessing; when it was the one to go on, the next in the ring is; a live page follows without a dead end", () => {
  const r = rom("ballongen", 4, BALL);
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  r.trekk(0, { ord: "RAR BIL", k: "", nr: 0 });
  r.trekk(1, { b: "R", nr: 0 });
  r.borte(1);
  assert.deepEqual(somJson([sp().plan, sp().ute, sp().r.gjettet]), [[0, 2, 3], [1], ["R"]]);
  assert.deepEqual([a, c, d].map((p) => p.def.nett.tur(p.S)), [null, 2, 3]);
  r.trekk(1, { b: "A", nr: 0 }); // gone
  assert.equal(sp().r.gjettet.length, 1);
  for (const x of ["A", "B", "I", "L"]) r.trekk(3, { b: x, nr: 0 });
  assert.equal(sp().r.utfall, "reddet");
  // Seat 1 would have gone on; seat 2 does. It leaves as well, at that very moment: seat 3 does.
  assert.deepEqual([a, c, d].map((p) => p.def.nett.tur(p.S)), [2, 2, 2]);
  r.borte(2);
  assert.deepEqual([a, d].map((p) => p.def.nett.tur(p.S)), [3, 3]);
  assert.match(ballHtml(d), /data-h="neste"/);
  r.trekk(2, { neste: 0 });
  assert.ok(sp().r);
  r.trekk(3, { neste: 0 });
  assert.deepEqual(somJson([sp().plan, sp().nr, sp().r]), [[0, 3], 1, null]);
  assert.deepEqual([a, d].map((p) => p.def.nett.skjerm(p.S)), ["gi", "skriv"]);
  likt(a, d, ballFelt);
  likt(a, r.sen(3), ballFelt);
  // Under two left the room ends the match for both (it sends no «borte» then); were it sent, the
  // match would be over on every phone, never a word nobody can guess.
  r.trekk(3, { ord: "KO", k: "", nr: 1 });
  r.borte(0);
  assert.ok(d.def.nett.ferdig(d.S) && d.def.nett.skjerm(d.S) === "slutt");
  assert.equal(d.S.spill.logg.length, 1);

  // A live page: the screen follows when the writer leaves (the next one's phone gets the keys to
  // write with), and a guesser's phone that becomes the one to go on gets the button.
  const s = ballSide(3, 1);
  assert.equal(s.c.S.skjerm, "gi");
  s.fraRommet(0, { $: "borte" });
  assert.equal(s.c.S.skjerm, "skriv", "this phone makes the word now");
  assert.equal(s.c.def.nett.tur(s.c.S), 1);
  const t = ballSide(4, 2);
  t.fraRommet(0, { ord: "KO", k: "", nr: 0 });
  for (const x of ["K", "O"]) t.fraRommet(3, { b: x, nr: 0 });
  assert.ok(!/data-h="neste"/.test(t.html()));
  t.fraRommet(1, { $: "borte" });
  assert.match(t.html(), /data-h="neste"/);
  t.H("neste");
  assert.deepEqual(t.linje.sendt, [[4, { neste: 0 }]]);
});

test("Ballongen: a phone that reloads, or comes into the list late, gets the same match and the right screen for its seat – silently: no sound, no confetti, nothing counted again", () => {
  const r = rom("ballongen", 3, { ballonger: 6, egne: 2 });
  const [a] = r.tlf;
  const steg = [
    [0, { ord: "RAR BIL", k: "ting", nr: 0 }],
    [1, { b: "R", nr: 0 }],
    [2, { b: "X", nr: 0 }],
    [2, { hint: 0, nr: 0 }],
    [1, { hint: 1, nr: 0 }],
    [1, { b: "A", nr: 0 }],
    [1, { b: "B", nr: 0 }],
    [2, { b: "I", nr: 0 }],
    [2, { b: "L", nr: 0 }],
    [1, { neste: 0 }],
    [1, { ord: "ZEBRA", k: "", nr: 1 }],
    ...["Q", "W", "X", "Y", "K", "M"].map((x) => [0, { b: x, nr: 1 }]),
    [2, { neste: 1 }],
    [2, { $: "borte" }],
    [0, { ord: "KO", k: "", nr: 2 }],
    [1, { b: "K", nr: 2 }],
    [1, { b: "O", nr: 2 }],
    [1, { neste: 2 }],
    [1, { ord: "KU", k: "", nr: 3 }],
    [0, { b: "K", nr: 3 }],
    [0, { b: "U", nr: 3 }],
    [0, { neste: 3 }],
  ];
  const skjermer = [];
  for (const [s, t] of steg) {
    r.trekk(s, t);
    // After every move: a late phone on each seat is where the others are, on its seat's screen.
    for (const meg of [0, 1, 2]) {
      const sen = r.sen(meg);
      likt(a, sen, ballFelt);
      assert.equal(sen.def.nett.skjerm(sen.S), r.tlf[meg].def.nett.skjerm(r.tlf[meg].S));
      assert.equal(ballHtml(sen), ballHtml(r.tlf[meg]), `the page of seat ${meg} after ${JSON.stringify(t)}`);
    }
    skjermer.push(r.tlf[1].def.nett.skjerm(r.tlf[1].S));
  }
  assert.ok(a.def.nett.ferdig(a.S));
  assert.deepEqual([...new Set(skjermer)].sort(), ["gi", "gjett", "skriv", "slutt"]);
  assert.deepEqual(somJson(a.S.spill.logg.map((l) => [l.o, l.utfall])), [["RAR BIL", "reddet"], ["ZEBRA", "landet"], ["KO", "reddet"], ["KU", "reddet"]]);

  // The same list on a live page: the sounds of the game. Then a reload of that page: none.
  const live = ballSide(3, 1, { ballonger: 6, egne: 2 });
  for (const [s, t] of steg) live.fraRommet(s, t);
  assert.equal(live.c.S.skjerm, "slutt");
  assert.ok(live.hendt.lyd.includes("riktig") && live.hendt.lyd.includes("fanfare") && live.hendt.lyd.includes("pop"), live.hendt.lyd.join());
  assert.ok(live.hendt.konfetti >= 3, "a basket saved, and the end");
  assert.ok(live.hendt.sagt.length > 10);
  // (The kit counts a match on the net – start and end – once; the game itself counts nothing there.)
  assert.deepEqual([live.hendt.statistikk, live.hendt.kveld], [[], 0]);
  const fanfarer = live.hendt.lyd.filter((x) => x === "fanfare").length;
  live.c.def.skjermer.slutt.inn(live.c.S);
  assert.equal(live.hendt.lyd.filter((x) => x === "fanfare").length, fanfarer, "«Kåringen» is not celebrated twice");
  const om = ballSide(3, 1, { ballonger: 6, egne: 2 });
  const okt = (n) => ({ n, gjenspill: true, meg: 1, kamp: 1, fro: 20261115, oppsett: { ballonger: 6, egne: 2 }, antall: 3, ute: [...om.c.ute], rng: n == null ? null : om.c.R.nett.tilfeldig(20261115, n) });
  om.c.def.nett.start(om.c.S, okt(null));
  steg.forEach(([s, t], n) => {
    if (t.$ === "borte") {
      om.c.ute.add(s);
      om.c.def.nett.borte(om.c.S, s, okt(n));
    } else om.c.def.nett.trekk(om.c.S, somJson(t), s, okt(n));
  });
  om.c.R.gaTil(om.c.def.nett.skjerm(om.c.S));
  om.etter();
  assert.equal(om.c.S.skjerm, "slutt");
  assert.deepEqual([om.hendt.lyd, om.hendt.sagt, om.hendt.konfetti, om.hendt.statistikk, om.hendt.kveld, om.linje.sendt], [[], [], 0, [], 0, []]);
  likt(om.c, live.c, ballFelt);
  assert.equal(om.html(), live.html());
});

test("Ballongen: «Ny kamp» – the next seat makes the first word, the seats are the room's new ones, and the setup is the host's (balloons, words each); the tips say what happens when someone leaves and that the word goes through the room, in nb, en and da", () => {
  // Match 2 of the same room: one seat on.
  const r2 = rom("ballongen", 3, { ballonger: 10, egne: 2 }, 4711, 2);
  const sp = r2.tlf[0].S.spill;
  assert.deepEqual(somJson([sp.plan, sp.ballonger, sp.runder, sp.logg, sp.r, sp.ute]), [[1, 2, 0, 1, 2, 0], 10, 6, [], null, []]);
  assert.deepEqual(r2.tlf.map((p) => p.def.nett.skjerm(p.S)), ["gi", "skriv", "gi"]);
  const r3 = rom("ballongen", 2, { ballonger: 6, egne: 1 }, 4711, 3);
  assert.deepEqual(somJson(r3.tlf[0].S.spill.plan), [0, 1]);
  r3.trekk(0, { ord: "KO", k: "", nr: 0 });
  assert.equal(r3.tlf[1].S.spill.r.o, "KO");
  // A new match on a phone that has played one: a fresh state, nothing left of the old.
  const s = ballSide(3, 1);
  s.fraRommet(0, { ord: "KO", k: "", nr: 0 });
  s.fraRommet(1, { b: "K", nr: 0 });
  s.c.def.nett.start(s.c.S, { n: null, gjenspill: true, meg: 1, kamp: 2, fro: 99, oppsett: BALL, antall: 2, ute: [], rng: null });
  assert.deepEqual(somJson([s.c.S.spill.plan, s.c.S.spill.r, s.c.S.spill.logg, s.c.S.spill.antall]), [[1, 0], null, [], 2]);
  assert.equal(s.c.def.nett.skjerm(s.c.S), "skriv");
  // The setup travels with the room: the host's own settings, and only what the rules know.
  const vert = telefon("ballongen", 0, { antall: 2 });
  vert.S.oppsett.ballonger = 10;
  vert.S.oppsett.egne = 2;
  vert.S.oppsett.modus = "tur";
  assert.deepEqual(somJson(vert.def.nett.oppsett(vert.S)), { ballonger: 10, egne: 2 });
  assert.equal(vert.def.nett.oppsettTekst({ ballonger: 10, egne: 2 }), "10 ballonger · 2 ord hver");
  assert.equal(vert.def.nett.oppsettTekst({}), "8 ballonger · 1 ord hver");
  for (const skrot of [undefined, null, {}, { ballonger: 7, egne: 9 }, { ballonger: "10", egne: "2" }]) {
    const x = rom("ballongen", 2, skrot);
    assert.deepEqual([x.tlf[0].S.spill.ballonger, x.tlf[0].S.spill.runder], [8, 2], JSON.stringify(skrot));
  }
  assert.deepEqual([vert.def.nett.min, vert.def.nett.maks], [2, 6]);
  // The game on the phone is as before: its own state has no trace of the net.
  assert.deepEqual(Object.keys(somJson(vert.def.tilstand())).sort(), ["antall", "oppsett", "spill"]);
  // The tips in a match on the net.
  const tips = Array.from(vert.def.regler.tips, String);
  const finn = (re) => {
    const t = tips.filter((x) => re.test(x));
    assert.equal(t.length, 1, String(re));
    return t[0];
  };
  const gar = finn(/^Går noen midt i kampen/);
  assert.match(gar, /så lenge minst to er igjen\. Er dere bare to, er kampen over for begge\./);
  const rommet = finn(/gjennom rommet til de andre mobilene/);
  assert.match(rommet, /ordet du lager/);
  finn(/alle kan trykke på bokstavene/);
  assert.ok(!tips.some((x) => /«Angre» under tastaturet/.test(x)), "no «Angre» on the net, and the tips don't promise one");
  for (const [sprak, vilkar, rom_] of [
    ["en", /as long as at least two are left\. If there are only two of you, the match is over for both\./, /goes through the room to the other phones/],
    ["da", /så længe mindst to er tilbage\. Er I kun to, er kampen slut for begge\./, /gennem rummet til de andre mobiler/],
  ]) {
    const tabell = JSON.parse(readFileSync(join(ROT, "rusj/spill/ballongen", `tekst.${sprak}.json`), "utf8"));
    assert.match(tabell[gar] || "", vilkar, sprak);
    assert.match(tabell[rommet] || "", rom_, sprak);
  }
  // The rule about hints is true for a word a player made (always, on the net): the writer's own
  // hint if one was chosen, then a letter – no clue from the word bank.
  const hintRegel = () => String(vert.def.regler.steg[1][1]);
  const EGET = "Står dere fast? Har den som laget ordet, valgt et hint, viser hint-knappen det først. Så viser den en bokstav.";
  const VANLIG = "Står dere fast? Hint-knappen viser kategorien, et tips og til slutt en bokstav.";
  assert.equal(hintRegel(), EGET);
  const rr = rom("ballongen", 2, BALL);
  rr.trekk(0, { ord: "KATT", k: "dyr", nr: 0 });
  for (const n of [0, 1, 2]) rr.trekk(1, { hint: n, nr: 0 });
  assert.deepEqual([rr.tlf[0].S.spill.r.hint, typeof rr.tlf[0].S.spill.r.hintB], [2, "string"], "with the writer's hint: that, then a letter, and no more");
  const utenHint = rom("ballongen", 2, BALL);
  utenHint.trekk(0, { ord: "KATT", k: "", nr: 0 });
  for (const n of [0, 1]) utenHint.trekk(1, { hint: n, nr: 0 });
  assert.deepEqual([utenHint.tlf[0].S.spill.r.hint, typeof utenHint.tlf[0].S.spill.r.hintB], [1, "string"], "without: a letter only");
  for (const [sprak, re] of [
    ["en", /^Stuck\? If the one who made the word chose a hint, the hint button shows that first\. Then it shows a letter\.$/],
    ["da", /^Sidder I fast\? Har den, der lavede ordet, valgt et hint, viser hint-knappen det først\. Derefter viser den et bogstav\.$/],
  ]) {
    const tabell = JSON.parse(readFileSync(join(ROT, "rusj/spill/ballongen", `tekst.${sprak}.json`), "utf8"));
    assert.match(tabell[EGET] || "", re, sprak);
    assert.ok(tabell[VANLIG], `${sprak}: the rule for words from the word bank`);
  }
  // On one phone the tips are the game's own – with one line about the net when the page has it.
  vert.R.paNett = () => false;
  const egne = Array.from(vert.def.regler.tips, String);
  assert.ok(egne.some((x) => /«Angre» under tastaturet/.test(x)) && egne.some((x) => /De andre ser bort så lenge/.test(x)));
  assert.ok(!egne.some((x) => /gjennom rommet/.test(x)));
  assert.equal(egne.filter((x) => /^På nett /.test(x)).length, 1);
  // … and the hint rule is the word bank's (category, clue, letter) – except while «Eget ord» is
  // played, where the words are the players' own.
  assert.equal(hintRegel(), VANLIG);
  for (const [modus, skjerm, venta] of [
    ["eget", "gi", EGET],
    ["eget", "skriv", EGET],
    ["eget", "gjett", EGET],
    ["eget", "slutt", EGET],
    ["eget", "hjem", VANLIG],
    ["eget", "oppsett", VANLIG],
    ["sammen", "gjett", VANLIG],
    ["tur", "gjett", VANLIG],
  ]) {
    vert.S.spill = { modus };
    vert.S.skjerm = skjerm;
    assert.equal(hintRegel(), venta, `${modus} on «${skjerm}»`);
  }
});

test("the tips that say typed text goes through the room (Ballongen, Brevduen, Flinkisen, Løgnhalsen, Kunstneren) say when the room is deleted as the privacy page and the kit do – at the latest a day after the last activity, not after the last move – in nb, en and da", () => {
  // (nett/src/rom.js: every save moves the 24 hours on, also when a phone comes back in; and a
  // finished match that everyone has left is deleted at once – so «senest».)
  const NAR = "Rommet slettes senest et døgn etter siste aktivitet.";
  assert.match(readFileSync(join(ROT, "rusj/kit/nett.js"), "utf8"), /et rom slettes et døgn etter siste aktivitet/);
  assert.match(readFileSync(join(ROT, "scripts/rusj.mjs"), "utf8"), /alt i rommet slettes 24 timer etter siste aktivitet/);
  for (const [id, forst] of [
    ["ballongen", "På nett går ordet du lager, gjennom rommet til de andre mobilene."],
    ["bableren", "På nett går svarene gjennom rommet til de andre mobilene."],
    ["smilefjeset", "På nett går svarene gjennom rommet til de andre mobilene."],
    ["sfinksen", "På nett går svarene gjennom rommet til de andre mobilene."],
    ["globetrotteren", "På nett går svarene gjennom rommet til de andre mobilene."],
    ["brevduen", "På nett går svarene gjennom rommet til de andre mobilene."],
    ["flinkisen", "På nett går svarene gjennom rommet til de andre mobilene."],
    ["lognhalsen", "På nett går påstandene gjennom rommet til de andre mobilene."],
    ["kunstneren", "På nett går tegningene og det dere skriver, gjennom rommet til de andre mobilene."],
  ]) {
    const tips = `${forst} ${NAR}`;
    const kilde = readFileSync(join(ROT, "rusj/spill", id, "spill.js"), "utf8");
    assert.ok(kilde.includes(`R.t("${tips}")`), `${id}: the tip`);
    assert.doesNotMatch(kilde, /døgn etter siste trekk|etter at noen sist var i det/, id);
    for (const [sprak, ny, gammel] of [
      ["en", /The room is deleted no later than a day after the last activity\.$/, /last move|someone was last in it/],
      ["da", /Rummet slettes senest et døgn efter sidste aktivitet\.$/, /sidste træk|nogen sidst var i det/],
    ]) {
      const tabell = JSON.parse(readFileSync(join(ROT, "rusj/spill", id, `tekst.${sprak}.json`), "utf8"));
      assert.match(tabell[tips] || "", ny, `${id} (${sprak})`);
      for (const [k, v] of Object.entries(tabell)) if (/Rommet slettes/.test(k)) assert.doesNotMatch(String(v), gammel, `${id} (${sprak}): ${k}`);
    }
  }
  // No other game promises it differently.
  for (const id of readdirSync(join(ROT, "rusj/spill"))) {
    const fil = join(ROT, "rusj/spill", id, "spill.js");
    if (existsSync(fil)) assert.doesNotMatch(readFileSync(fil, "utf8"), /døgn etter siste trekk|etter at noen sist var i det/, id);
  }
});

// ---------- The same four games: what the second review found ----------

test("Edderkoppen: the close in the rules – a seat that has not delivered cannot close, a delivery after the close is ignored on every phone, and the results name who closed and who did not make it, also after a replay", () => {
  const r = rom("edderkoppen", 4, {});
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  // Nobody has delivered: there is nothing to show, and nobody can close.
  r.trekk(0, { lukk: 1 });
  assert.deepEqual([sp().ferdig, sp().lukket], [false, null]);
  r.trekk(0, { ord: [0, 1] });
  r.trekk(2, { ord: [1, 2] });
  // B and D have not delivered: their close is ignored – only a seat that has delivered can close.
  r.trekk(1, { lukk: 1 });
  r.trekk(3, { lukk: 1 });
  // … and so is anything that is not the move, and a close from a seat that has left.
  r.trekk(0, { lukk: 2 });
  r.trekk(0, { lukk: true });
  r.trekk(0, { lukk: "1" });
  r.borte(3);
  r.trekk(3, { lukk: 1 });
  assert.deepEqual([sp().ferdig, sp().lukket], [false, null]);
  assert.deepEqual(somJson(sp().inn), [[0, 1], null, [1, 2], null]);
  // C closes: B is the one that did not make it (D left, and is not waited for or named).
  r.trekk(2, { lukk: 1 });
  assert.ok(sp().ferdig);
  assert.deepEqual(somJson(sp().lukket), { av: 2, uten: [1] });
  assert.deepEqual(somJson(sp().inn), [[0, 1], [], [1, 2], null]);
  // B's words were on their way: they get to a match that is over, and are ignored the same on
  // every phone – so is a second close.
  const lukket = JSON.stringify(sp());
  r.trekk(1, { ord: [3, 4, 5] });
  r.trekk(0, { lukk: 1 });
  assert.equal(JSON.stringify(sp()), lukket, "nothing is played after the close");
  for (const p of r.tlf.slice(0, 3)) likt(a, p);
  // The results say who closed and who did not make it – on the live phones, and on phones that
  // replay the room's list (a reload, a phone that was away): B itself too.
  const sene = [r.sen(0), r.sen(1), r.sen(2)];
  for (const p of sene) likt(a, p);
  for (const p of [a, r.tlf[1], r.tlf[2], ...sene]) {
    const html = p.def.skjermer.kaaring.vis(p.S);
    assert.match(html, /Spiller 3 viste kåringen før Spiller 2 hadde levert\./);
    assert.doesNotMatch(html, /Spiller 4 hadde levert/);
  }
});

test("Bingoballen: the match is won by whoever took the highest goal – a late «Bingo!» for a closed goal that lands last in the list does not take the headline, on a live phone or on one that replays the list", () => {
  const r = rom("bingoballen", 5, {});
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  // X and Y both have a line. X shouts and takes it; Y taps «BINGO!» on the same ball, but its
  // line is down: the shout is owed.
  const [x, y] = bbToMedRekke(r);
  const m = sp().trukket;
  const py = r.tlf[y];
  const ly = medLinje(py);
  bbMerkAlt(py);
  ly.oppe = false;
  py.def.handlinger.bingo(null, null, py.S);
  assert.deepEqual(ly.sendt, []);
  r.trekk(x, { bingo: 0, maal: "rekke", ved: m });
  // The caller plays on, and Z takes two lines.
  r.trekk(bbLeder(sp()), { videre: 0 });
  const harTo = () => bbHar(a, "to").find((i) => i !== x && i !== y);
  while (harTo() == null) r.trekk(bbLeder(sp()), { ball: sp().trukket });
  const z = harTo();
  r.trekk(z, { bingo: sp().ropt[z], maal: "to", ved: sp().trukket });
  assert.deepEqual([sp().fase, sp().maal], ["bingo", "to"]);
  // Y is back: the shout it owes goes, and counts for the line – last in the room's list.
  ly.oppe = true;
  etterPa(py, 5);
  assert.deepEqual(ly.sendt, [{ bingo: 0, maal: "rekke", ved: m }]);
  r.trekk(y, ly.sendt[0]);
  ly.paVei = false;
  etterPa(py, 5);
  assert.deepEqual(
    somJson(sp().vinnere).map((v) => `${v.sete}:${v.maal}`),
    [`${x}:rekke`, `${z}:to`, `${y}:rekke`],
  );
  // It is still Z's bingo that the game waits on, and Y is told that its shout counted.
  assert.deepEqual([sp().fase, sp().maal], ["bingo", "to"]);
  assert.match(bbSkjerm(a), new RegExp(`Spiller ${z + 1} har to rekker!`));
  assert.match(bbSkjerm(py), /Ropet ditt telte: Du hadde også én rekke!/);
  // «Se kåringen»: Z won the match – not the two with a line, whatever order the list is in.
  r.trekk(bbLeder(sp()), { slutt: 1 });
  assert.ok(sp().ferdig);
  const sene = [r.sen(x), r.sen(z), r.sen((z + 1) % 5)];
  for (const p of [...r.tlf, ...sene]) {
    likt(a, p);
    const html = p.def.skjermer.slutt.vis(p.S);
    assert.match(html, new RegExp(`<h1[^>]*>Spiller ${z + 1} vinner!</h1>`), "the headline names the winner of the highest goal");
    const rad = (navn) => html.match(new RegExp(`<li><span class="bb-premie">${navn}</span><span class="bb-vinner">([^<]*)</span>`));
    assert.equal(rad("Én rekke")[1], `Spiller ${x + 1} og Spiller ${y + 1}`);
    assert.equal(rad("To rekker")[1], `Spiller ${z + 1}`);
  }
  // The winner of the highest goal leaves before the end: then the ones with the goal below won.
  const r2 = rom("bingoballen", 5, {});
  const a2 = r2.tlf[0];
  const s2 = () => a2.S.spill;
  const [x2, y2] = bbToMedRekke(r2);
  const m2 = s2().trukket;
  r2.trekk(x2, { bingo: 0, maal: "rekke", ved: m2 });
  r2.trekk(bbLeder(s2()), { videre: 0 });
  const z2 = (() => {
    for (;;) {
      const i = bbHar(a2, "to").find((k) => k !== x2 && k !== y2);
      if (i != null) return i;
      r2.trekk(bbLeder(s2()), { ball: s2().trukket });
    }
  })();
  r2.trekk(z2, { bingo: s2().ropt[z2], maal: "to", ved: s2().trukket });
  r2.trekk(y2, { bingo: 0, maal: "rekke", ved: m2 });
  r2.borte(z2);
  r2.trekk(bbLeder(s2()), { slutt: 1 });
  assert.ok(s2().ferdig);
  const p2 = r2.tlf[x2];
  assert.match(p2.def.skjermer.slutt.vis(p2.S), new RegExp(`<h1[^>]*>Spiller ${x2 + 1} og Spiller ${y2 + 1} vinner!</h1>`));
  likt(p2, r2.sen(y2));
});

test("Bingoballen: however many shouts a phone sends, at most two are judged per seat per ball for the goal played for, and two per seat for a closed goal – a burst with rising ball counts is two wrong shouts, not sixty; a real shout that crossed several balls still counts", () => {
  const r = rom("bingoballen", 5, {});
  const a = r.tlf[0];
  const sp = () => a.S.spill;
  // Before the first ball: a shout for no balls is a wrong shout like any other – one of them.
  r.trekk(1, { bingo: 0, maal: "rekke", ved: 0 });
  assert.deepEqual([sp().rop.sete, sp().rop.ok, sp().rop.mangler, sp().ropt[1]], [1, false, 4, 1]);
  r.trekk(1, { bingo: 1, maal: "rekke", ved: 0 });
  assert.equal(sp().ropt[1], 1);
  for (let i = 0; i < 10; i++) r.trekk(0, { ball: i });
  const uten = [2, 3, 4].filter((i) => !bbHar(a, "rekke").includes(i));
  assert.ok(uten.length >= 2, "two cards without a line after ten balls");
  const [s, s2] = uten;
  // A modified phone sends ved = 0, 1, 2 … one after another: the first is judged (against the
  // balls it names: none), then only one for the ball drawn now – two, not eleven.
  for (let ved = 0; ved <= 10; ved++) r.trekk(s, { bingo: sp().ropt[s], maal: "rekke", ved });
  assert.equal(sp().ropt[s], 2, "a burst with rising ball counts is at most two judged shouts per ball");
  assert.deepEqual([sp().rop.sete, sp().rop.ok], [s, false]);
  for (let ved = 0; ved <= 10; ved++) r.trekk(s, { bingo: sp().ropt[s], maal: "rekke", ved });
  assert.equal(sp().ropt[s], 2, "and no more for this ball, however many follow");
  // A shout that the last ball crossed, then one for that ball: both judged (the honest case).
  r.trekk(s2, { bingo: 0, maal: "rekke", ved: 9 });
  r.trekk(s2, { bingo: 1, maal: "rekke", ved: 10 });
  r.trekk(s2, { bingo: 2, maal: "rekke", ved: 10 });
  assert.equal(sp().ropt[s2], 2);
  // The next ball: one more each – for that ball, not an earlier one.
  r.trekk(0, { ball: 10 });
  r.trekk(s, { bingo: 2, maal: "rekke", ved: 10 });
  assert.equal(sp().ropt[s], 2);
  r.trekk(s, { bingo: 2, maal: "rekke", ved: 11 });
  r.trekk(s, { bingo: 3, maal: "rekke", ved: 11 });
  assert.equal(sp().ropt[s], 3);
  assert.equal(sp().vinnere.length, 0);
  for (const p of r.tlf) likt(a, p);
  likt(a, r.sen(s));
  // The phone's own button follows the same rule: its shout for this ball is used.
  const ps = r.tlf[s];
  bbMerkAlt(ps);
  ps.S.gjest.merket = Array.from({ length: 25 }, (_, i) => i); // (the marks are the player's own: a full card)
  assert.match(bbSkjerm(ps), /<button[^>]*id="bb-bingo"[^>]* disabled|<button[^>]* disabled[^>]*id="bb-bingo"/);
  r.trekk(0, { ball: 11 });
  assert.doesNotMatch(bbSkjerm(ps), /<button[^>]*id="bb-bingo"[^>]* disabled|<button[^>]* disabled[^>]*id="bb-bingo"/);

  // ved = 0 in the middle of the game: judged against no balls – wrong, whatever the card has
  // now – and it is that seat's shout for this ball. After the next ball its real one counts.
  const r2 = rom("bingoballen", 5, {});
  const a2 = r2.tlf[0];
  const t2 = () => a2.S.spill;
  const x = bbToMedRekke(r2)[0];
  const m = t2().trukket;
  // (A shout the rules do not take does not use up the seat's shout for the ball: a ball count
  // that is negative, not a whole number, a string, or more balls than are drawn – or a goal that
  // is not reached.)
  for (const ved of [-1, 1.5, String(m), null, m + 1, 1e9]) r2.trekk(x, { bingo: 0, maal: "rekke", ved });
  r2.trekk(x, { bingo: 0, maal: "to", ved: m });
  r2.trekk(x, { bingo: 0, maal: "full", ved: m });
  assert.deepEqual([t2().ropt[x], t2().sistRop[x], t2().rop], [0, -1, null]);
  r2.trekk(x, { bingo: 0, maal: "rekke", ved: 0 });
  assert.deepEqual([t2().rop.ok, t2().rop.mangler, t2().vinnere.length, t2().fase], [false, 4, 0, "trekk"]);
  // Its real shout for the ball drawn now counts at once: a wrong one that named fewer balls
  // never takes its place.
  r2.trekk(x, { bingo: 1, maal: "rekke", ved: m });
  assert.deepEqual([t2().ropt[x], somJson(t2().vinnere)], [2, [{ sete: x, maal: "rekke", ball: m }]]);

  // A closed goal: at most two judged shouts per seat, whatever ball counts it tries – one with
  // fewer balls, and one with all the balls drawn while it was open.
  const r3 = rom("bingoballen", 5, {});
  const a3 = r3.tlf[0];
  const t3 = () => a3.S.spill;
  const [x3, y3] = bbToMedRekke(r3);
  const m3 = t3().trukket;
  r3.trekk(x3, { bingo: 0, maal: "rekke", ved: m3 });
  r3.trekk(0, { videre: 0 });
  const u3 = [0, 1, 2, 3, 4].find((i) => i !== x3 && i !== y3);
  for (let ved = 0; ved <= m3; ved++) r3.trekk(u3, { bingo: t3().ropt[u3], maal: "rekke", ved });
  assert.equal(t3().ropt[u3], 2, "a burst for the closed goal is at most two judged shouts");
  for (let ved = 0; ved <= m3; ved++) r3.trekk(u3, { bingo: t3().ropt[u3], maal: "rekke", ved });
  assert.equal(t3().ropt[u3], 2, "and no more");
  // Y has the line: a shout with a ball count without it does not cost the one with it.
  r3.trekk(y3, { bingo: 0, maal: "rekke", ved: 0 });
  r3.trekk(y3, { bingo: 1, maal: "rekke", ved: m3 });
  assert.deepEqual([t3().ropt[y3], somJson(t3().vinnere.map((v) => v.sete)).sort()], [2, [x3, y3].sort()]);
  // Both can still shout for the goal that is played for – with balls from after it opened.
  r3.trekk(u3, { bingo: 2, maal: "to", ved: m3 - 1 });
  assert.equal(t3().ropt[u3], 2, "«two lines» was not the goal at that ball count");
  r3.trekk(u3, { bingo: 2, maal: "to", ved: m3 });
  assert.deepEqual([t3().ropt[u3], t3().rop.sete, t3().rop.maal], [3, u3, "to"]);
  for (const p of r3.tlf) likt(a3, p);
  likt(a3, r3.sen(u3));

  // A real shout from a phone that was off the line over several balls is not caught by the
  // limit: it is the one that phone owes, and it counts with the balls it names.
  const r4 = rom("bingoballen", 5, {});
  const a4 = r4.tlf[0];
  const t4 = () => a4.S.spill;
  const y4 = bbToMedRekke(r4)[1];
  const m4 = t4().trukket;
  const p4 = r4.tlf[y4];
  const l4 = medLinje(p4);
  bbMerkAlt(p4);
  l4.oppe = false;
  p4.def.handlinger.bingo(null, null, p4.S);
  for (let i = 0; i < 4; i++) r4.trekk(0, { ball: m4 + i });
  l4.oppe = true;
  etterPa(p4, 5);
  assert.deepEqual(l4.sendt, [{ bingo: 0, maal: "rekke", ved: m4 }]);
  r4.trekk(y4, l4.sendt[0]);
  assert.deepEqual(somJson(t4().vinnere), [{ sete: y4, maal: "rekke", ball: m4 }]);
  assert.deepEqual([t4().fase, t4().trukket], ["bingo", m4 + 4]);
});

test("Bingoballen: a shout that is owed does not follow the phone into a new match", () => {
  const r = rom("bingoballen", 5, {});
  const y = bbToMedRekke(r)[1];
  const m = r.tlf[0].S.spill.trukket;
  const p = r.tlf[y];
  const l = medLinje(p);
  bbMerkAlt(p);
  l.oppe = false;
  p.def.handlinger.bingo(null, null, p.S);
  assert.deepEqual(l.lager.r, { bingo: 0, maal: "rekke", ved: m }, "owed, and kept on the phone");
  // «Ny kamp» while the phone is away: the kit starts the next match on it (the room's new seed).
  // The old match's store is still on the phone here – the kit would not even hand it out.
  const okt2 = { n: null, gjenspill: false, meg: y, kamp: 2, fro: 20261116, oppsett: {}, antall: 5, ute: [], rng: null };
  p.def.nett.start(p.S, okt2);
  l.oppe = true;
  p.def.nett.etter(p.S, okt2);
  assert.deepEqual(l.sendt, [], "nothing of the old match is sent into the new one");
  assert.doesNotMatch(bbSkjerm(p), /Sender ropet ditt|Ropet ditt går/);
  // … and the same on a page that is loaded anew in the new match, with the old store.
  const q = telefon("bingoballen", y, { antall: 5 });
  const lq = medLinje(q);
  lq.lager = { n: `brett:20261115`, m: [12], f: 0, r: { bingo: 0, maal: "rekke", ved: m } };
  q.R.vis = () => {};
  q.def.nett.start(q.S, okt2);
  q.def.nett.etter(q.S, okt2);
  assert.doesNotMatch(bbSkjerm(q), /Sender ropet ditt|Ropet ditt går/);
  q.def.nett.etter(q.S, okt2);
  assert.deepEqual(lq.sendt, []);
  // A stored shout that the rules would not take (a goal that is not reached) is not owed either.
  const q2 = telefon("bingoballen", y, { antall: 5 });
  const lq2 = medLinje(q2);
  lq2.lager = { n: `brett:20261116`, m: [12], f: 0, r: { bingo: 0, maal: "to", ved: 0 } };
  q2.R.vis = () => {};
  q2.def.nett.start(q2.S, okt2);
  q2.def.nett.etter(q2.S, okt2);
  assert.doesNotMatch(bbSkjerm(q2), /Sender ropet ditt|Ropet ditt går/);
  assert.deepEqual(lq2.sendt, []);
});


// ---------- Pekefingeren, Vinglepetter, Sladrehanken: everyone chooses in secret, then the reveal ----------

// A phone that follows the room live, as the kit drives it: the whole list silently when it comes
// in (a reload, a late phone), then every move followed by etter(). It has a line of its own –
// what it sends, whether something is on its way, whether the line is up – and counts what only
// a live move may do: sounds, speech, confetti, new screens. The last screen drawn is p.html.
// hemmelig: { v } – what R.nett.hemmelig keeps on this phone (give a reload the same object).
function stemTelefon(id, r, meg, { antall, oppsett = {}, fro = 20261115, kamp = 1, klokke, hemmelig } = {}) {
  const p = telefon(id, meg, { antall, klokke });
  if (hemmelig) p.R.nett.hemmelig = (v) => (v === undefined ? hemmelig.v : void (hemmelig.v = somJson(v)));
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

// ---------- Løgnhalsen: two truths and a lie, a phone each ----------

const LH = ["Jeg har sovet i en hengekøye", "Jeg har spist sneglesuppe", "Jeg har vunnet en sykkel"];
// The theme pack of every card, by the card's index (as the game builds ALLE).
const lhPakke = (p) => p.window.RUSJ_DATA.temaer.temaer.flatMap((t) => t.kort.map(() => t.id));
// The teller types into the three fields (the lie is the third).
const lhSkriv = (p, tekster) => tekster.forEach((value, i) => p.def.felt["n-utkast"](p.S, { value, dataset: { i: String(i) } }));
const lhSide = (p) => {
  const navn = p.def.nett.skjerm(p.S);
  const skjerm = p.def.skjermer[navn];
  return [skjerm.vis(p.S), p.def.nett.tur(p.S), typeof skjerm.tittel === "function" ? skjerm.tittel(p.S) : skjerm.tittel];
};

test("Løgnhalsen: a whole match for four phones – the teller writes, the others vote in secret, the lie and who believed what come when all have voted, the points as on one phone; invalid, late, doubled and foreign moves ignored", () => {
  const r = medSkjerm(rom("lognhalsen", 4, { runder: 1, temaer: ["mat", "reise"] }));
  const [a, b, c, d] = r.tlf;
  const sp = () => a.S.spill;
  const pakke = lhPakke(a);
  assert.equal(sp().nett, true);
  assert.deepEqual([sp().antall, sp().runder, sp().fase, sp().teller, sp().leder, sp().k], [4, 1, "skriv", 0, 0, 0], "match 1: the host tells first");
  assert.deepEqual(somJson(sp().temaer), ["mat", "reise"]);
  assert.equal(sp().stokk.length, pakke.filter((x) => x === "mat" || x === "reise").length);
  assert.ok(sp().stokk.every((k) => ["mat", "reise"].includes(pakke[k])) && new Set(sp().stokk).size === sp().stokk.length, "the host's themes, each card once");
  assert.ok(["mat", "reise"].includes(pakke[sp().tema]));
  for (const p of r.tlf) {
    assert.equal(p.def.nett.skjerm(p.S), "n-skriv");
    assert.equal(p.def.nett.tur(p.S), 0, "the teller's turn");
    assert.equal(p.def.skjermer["n-skriv"].tittel(p.S), "Runde 1 av 1");
  }
  // Only the teller's phone has the fields; the others see the theme and who writes.
  assert.match(a.def.skjermer["n-skriv"].vis(a.S), /data-felt="n-utkast"[^>]*maxlength="120"/);
  const vent = b.def.skjermer["n-skriv"].vis(b.S);
  assert.doesNotMatch(vent, /data-felt|data-h="n-fortell"|data-h="n-tema"/);
  assert.match(vent, /Spiller 1 skriver …/);

  // Another theme: only the teller, for this step. The turn stays the same.
  const t0 = sp().tema;
  const s0 = sp().steg;
  r.trekk(1, { tema: s0 });
  r.trekk(0, { tema: s0 + 1 });
  r.trekk(0, { tema: "x" });
  assert.equal(sp().tema, t0);
  r.trekk(0, { tema: s0 });
  assert.notEqual(sp().tema, t0);
  assert.deepEqual([sp().steg, sp().fase, sp().k], [s0 + 1, "skriv", 0]);

  // Moves the rules do not allow now: ignored on every phone, and nothing throws.
  const s = sp().steg;
  const for_ = somJson(sp());
  for (const [sete, t] of [
    [1, { fortell: s, logn: 0, kort: LH }], // not the teller
    [0, { fortell: s0, logn: 0, kort: LH }], // for the theme that was swapped away
    [0, { fortell: s, logn: 3, kort: LH }],
    [0, { fortell: s, logn: -1, kort: LH }],
    [0, { fortell: s, logn: 1.5, kort: LH }],
    [0, { fortell: s, logn: "1", kort: LH }],
    [0, { fortell: s, kort: LH }],
    [0, { fortell: s, logn: 0, kort: LH.slice(0, 2) }],
    [0, { fortell: s, logn: 0, kort: [...LH, "fire"] }],
    [0, { fortell: s, logn: 0, kort: [LH[0], LH[1], 7] }],
    [0, { fortell: s, logn: 0, kort: [LH[0], LH[1], null] }],
    [0, { fortell: s, logn: 0, kort: [LH[0], LH[1], "   "] }], // empty once cleaned
    [0, { fortell: s, logn: 0, kort: [LH[0], LH[1], "​⁦\u0007"] }],
    [0, { fortell: s, logn: 0, kort: [LH[0], ` ${LH[0]} `, LH[1]] }], // two alike
    [0, { fortell: s, logn: 0, kort: "abc" }],
    [0, { fortell: s, logn: 0, kort: { 0: "a", 1: "b", 2: "c", length: 3 } }],
    [0, { fortell: s, logn: 0, kort: LH, hoyt: true }], // both
    [0, { fortell: s, logn: 0, hoyt: 1 }],
    [0, { fortell: s, logn: 0 }],
    [0, { fortell: String(s), logn: 0, kort: LH }],
    [0, { stem: 1, s }], // nothing to vote on yet
    [1, { stem: 1, s }],
    [1, { lukk: s }],
    [0, { lukk: s }],
    [0, { neste: s }],
    [0, { slutt: s }],
    [0, { hopp: s + 1 }],
    [7, { fortell: s, logn: 0, kort: LH }], // no such seat
    [-1, { tema: s }],
    [1.5, { tema: s }],
    [0, null],
    [0, "fortell"],
    [0, 7],
    [0, []],
    [0, {}],
    [0, { tekst: "hei" }],
  ])
    r.trekk(sete, t);
  assert.deepEqual(somJson(sp()), for_);

  // The claims as the teller's phone sent them, the lie at place 1. Every phone cleans the text and
  // cuts it at 60 signs – also when a modified phone sends more.
  const lang = "Jeg har " + "veldig ".repeat(12) + "lang hale";
  r.trekk(0, { fortell: s, logn: 1, kort: [LH[0], `  ${LH[1]}\u0007\n`, lang] });
  assert.deepEqual([sp().fase, sp().hoyt, sp().logn], ["stem", false, 1]);
  assert.deepEqual(somJson(sp().kort), [LH[0], LH[1], [...lang].slice(0, 60).join("").trim()]);
  for (const p of r.tlf) assert.equal(p.def.nett.skjerm(p.S), "n-stem");
  assert.equal(b.def.nett.tur(b.S), 1, "every voter's turn is their own while they have not voted");
  assert.equal(c.def.nett.tur(c.S), 2);
  assert.equal(a.def.nett.tur(a.S), 1, "the teller waits for the first voter missing");
  const v = sp().steg;
  r.trekk(0, { fortell: s, logn: 0, kort: LH }); // only once
  r.trekk(0, { fortell: v, logn: 0, kort: LH });
  r.trekk(0, { stem: 1, s: v }); // the teller does not vote
  r.trekk(1, { stem: 3, s: v });
  r.trekk(1, { stem: -1, s: v });
  r.trekk(1, { stem: "1", s: v });
  r.trekk(1, { stem: 0.5, s: v });
  r.trekk(1, { stem: 1, s: v + 1 });
  r.trekk(1, { stem: 1, s });
  r.trekk(1, { stem: 1 });
  r.trekk(1, { tema: v });
  r.trekk(1, { stem: 1, s: v }); // right
  r.trekk(1, { stem: 0, s: v }); // twice: the first one stands
  r.trekk(2, { stem: 2, s: v }); // fooled
  assert.deepEqual(somJson(sp().stem), [null, 1, 2, null]);
  assert.equal(sp().fase, "stem", "nothing is shown before everyone has voted");
  assert.equal(sp().siste, null);
  assert.deepEqual(somJson(sp().poeng), [0, 0, 0, 0]);
  assert.equal(a.def.nett.tur(a.S), 3);
  // A phone that comes in now (late, or after a reload) is on the same step, on the same screen.
  const sen = r.sen(3);
  likt(a, sen);
  assert.equal(sen.def.nett.skjerm(sen.S), "n-stem");
  assert.equal(sen.def.skjermer["n-stem"].vis(sen.S), d.def.skjermer["n-stem"].vis(d.S).replace(/^<i class="nett-rolig" hidden><\/i>/, ""), "(only the marker of a redraw differs)");
  r.trekk(3, { stem: 0, s: v }); // fooled
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().poeng), [2, 1, 0, 0], "a right vote 1 point, the teller 1 for each one fooled");
  assert.deepEqual(somJson([sp().lurt, sp().treff, sp().fortalt]), [[2, 0, 0, 0], [0, 1, 0, 0], [1, 0, 0, 0]]);
  const x = somJson(sp().siste);
  assert.deepEqual([x.teller, x.logn, x.lurt, x.av, x.pluss, x.riktige, x.stem, x.med], [0, 1, 2, 3, 2, [1], [null, 1, 2, 0], [1, 2, 3]]);
  assert.ok([0, 2].includes(x.sann), "the story line asks for a true claim");
  assert.equal(a.def.nett.skjerm(a.S), "n-vist");
  for (const p of r.tlf) assert.equal(p.def.nett.tur(p.S), 0, "the teller leads on");
  // The result shows the lie and who believed what – the same list on every phone.
  const vist = c.def.skjermer["n-vist"].vis(c.S);
  assert.match(vist, /Lurte 2 av 3!/);
  assert.match(vist, /Hvem trodde hva\?/);
  assert.match(vist, /Nummer 2, løgnen: <\/span>Jeg har spist sneglesuppe/);
  assert.match(vist, /Nummer 2: <\/span><b>Spiller 2<\/b><small>Fant løgnen<\/small>/);
  assert.match(vist, /Nummer 1: <\/span><b>Spiller 4<\/b><small>Ble lurt<\/small>/);
  assert.match(vist, /Nummer 3: <\/span><b>Spiller 3<\/b><small>Ble lurt<\/small>/);
  assert.equal(vist, b.def.skjermer["n-vist"].vis(b.S).replace(/data-h="n-neste"/g, "x"), "(B and C see the same)");
  assert.match(a.def.skjermer["n-vist"].vis(a.S), /class="knapp [^"]*" data-h="n-neste">Neste: Spiller 2</, "the leader has the button");
  assert.doesNotMatch(vist, /data-h="n-neste"/, "the others wait for the leader: no way on at once");
  assert.match(vist, /Spiller 1 går videre når dere er klare\./);

  // After the result: a late vote, an old step, and ending early from someone who does not lead.
  const s1 = sp().steg;
  r.trekk(1, { stem: 1, s: v });
  r.trekk(1, { neste: v });
  r.trekk(1, { slutt: s1 });
  r.trekk(0, { lukk: s1 });
  r.trekk(0, { hopp: s1 });
  assert.deepEqual([sp().fase, sp().steg, sp().k], ["vist", s1, 0]);
  r.trekk(2, { neste: s1 }); // any seat still in may go on, so a leader who is away stops nobody
  r.trekk(0, { neste: s1 }); // … once
  assert.deepEqual([sp().fase, sp().k, sp().teller, sp().leder], ["skriv", 1, 1, 1]);
  assert.deepEqual(somJson(sp().stem), [null, null, null, null]);

  // Said out loud: only the lie's number goes; the others vote on 1, 2 and 3.
  const s2 = sp().steg;
  r.trekk(1, { fortell: s2, logn: 2, hoyt: true });
  assert.deepEqual([sp().fase, sp().hoyt, sp().kort, sp().logn], ["stem", true, null, 2]);
  const v2 = sp().steg;
  assert.match(c.def.skjermer["n-stem"].vis(c.S), /data-h="n-merk" data-v="2" aria-pressed="false" aria-label="Nummer 3"/);
  [0, 2, 3].forEach((i) => r.trekk(i, { stem: 2, s: v2 }));
  assert.deepEqual([somJson(sp().siste.riktige), sp().siste.lurt], [[0, 2, 3], 0]);
  assert.match(b.def.skjermer["n-vist"].vis(b.S), /Avslørt!/);
  assert.deepEqual(somJson(sp().poeng), [3, 1, 1, 1]);

  // The rest of the round: each seat tells once, then «Kåringen» comes by itself.
  for (let n = 0; n < 50 && !sp().ferdig; n++) {
    const y = sp();
    if (y.fase === "vist") r.trekk(y.leder, { neste: y.steg });
    else if (y.fase === "skriv") r.trekk(y.teller, { fortell: y.steg, logn: 0, kort: LH });
    else for (const i of [0, 1, 2, 3]) if (i !== y.teller) r.trekk(i, { stem: (i + y.k) % 3, s: y.steg });
  }
  assert.ok(sp().ferdig && a.def.nett.ferdig(a.S));
  assert.equal(sp().k, 4, "one round: four turns");
  assert.deepEqual(somJson(sp().fortalt), [1, 1, 1, 1]);
  assert.equal(a.def.nett.skjerm(a.S), "slutt");
  assert.equal(a.def.nett.tur(a.S), null);
  const etter = somJson(sp());
  r.trekk(0, { neste: sp().steg }); // after the end
  r.trekk(2, { fortell: sp().steg, logn: 0, kort: LH });
  r.trekk(2, { tema: sp().steg });
  assert.deepEqual(somJson(sp()), etter);
  const slutt = a.def.skjermer.slutt.vis(a.S);
  assert.match(slutt, /data-h="nett-ny"/, "«Ny kamp» from the kit");
  assert.doesNotMatch(slutt, /data-h="igjen"|flere-spill|data-h="del"|data-h="endre"/, "not the one-phone end: no «Spill igjen», no other games, no sharing of the others' nicknames");
  assert.match(slutt, /Mesterløgner/);
  likt(a, b);
  likt(a, c);
  likt(a, d);
  likt(a, r.sen(2));

  // «Ny kamp»: the next seat tells first. A room without a setup plays the rounds by the number of
  // seats (as on one phone) and the themes of the year; nonsense in the setup is not trusted.
  assert.equal(rom("lognhalsen", 4, {}, 20261115, 2).tlf[0].S.spill.teller, 1);
  assert.equal(rom("lognhalsen", 4, {}, 20261115, 6).tlf[0].S.spill.teller, 1);
  const std = rom("lognhalsen", 6, {}).tlf[0].S.spill;
  assert.deepEqual([std.runder, std.temaer.length, std.temaer.includes("jul")], [1, 15, false]);
  assert.equal(rom("lognhalsen", 5, {}).tlf[0].S.spill.runder, 2);
  const rart = rom("lognhalsen", 3, { runder: 9, temaer: ["finnes-ikke", 7, null] }).tlf[0].S.spill;
  assert.deepEqual([rart.runder, rart.temaer.length], [2, 15]);
  assert.equal(rom("lognhalsen", 3, { runder: "3", temaer: "mat" }).tlf[0].S.spill.temaer.length, 15);
  assert.equal(rom("lognhalsen", 3, null).tlf[0].S.spill.runder, 2);
  const tre = rom("lognhalsen", 3, {}).tlf;
  assert.deepEqual(somJson(tre[1].S.spill.stokk), somJson(tre[0].S.spill.stokk), "the same seed: the same themes in the same order");
  assert.notDeepEqual(somJson(rom("lognhalsen", 3, {}, 7).tlf[0].S.spill.stokk), somJson(tre[0].S.spill.stokk));
});

test("Løgnhalsen: the page of every phone is the same wherever the lie is – no lie on screen, in the markup, in a label or in the title before the result; typed or said out loud", () => {
  for (const hoyt of [false, true]) {
    const hva = hoyt ? "out loud" : "typed";
    // Two rooms with the same seed: the lie is claim 1 in one and claim 3 in the other.
    const rom1 = rom("lognhalsen", 4, { runder: 1 });
    const rom2 = rom("lognhalsen", 4, { runder: 1 });
    const s = rom1.tlf[0].S.spill.steg;
    const t = (logn) => (hoyt ? { fortell: s, logn, hoyt: true } : { fortell: s, logn, kort: LH });
    rom1.trekk(0, t(0));
    rom2.trekk(0, t(2));
    for (const i of [0, 1, 2, 3]) assert.deepEqual(lhSide(rom1.tlf[i]), lhSide(rom2.tlf[i]), `seat ${i} while the others vote (${hva})`);
    const v = rom1.tlf[0].S.spill.steg;
    for (const x of [rom1, rom2]) x.trekk(1, { stem: 1, s: v });
    for (const i of [0, 1, 2, 3]) assert.deepEqual(lhSide(rom1.tlf[i]), lhSide(rom2.tlf[i]), `seat ${i} when B has voted (${hva})`);
    const venter = lhSide(rom1.tlf[1])[0];
    assert.match(venter, /<li class="med">[^]*?Spiller 2<\/b><span>har stemt<\/span>/);
    assert.match(venter, /<li class="av">[^]*?Spiller 3<\/b><span>tenker …<\/span>/);
    assert.match(venter, /1 av 3 har stemt/);
    assert.doesNotMatch(venter, /data-h="n-merk"/, "B has voted: nothing to tap");
    assert.match(venter, /Du tror løgnen er nummer 2\./, "B's own vote, on B's own phone");
    for (const p of rom1.tlf) assert.doesNotMatch(lhSide(p)[0], /lh-stempel|Løgn!|class="lh-pastand logn|Fant løgnen/, `seat ${p.meg} (${hva})`);
    // Out loud the teller holds a card to see the number: its back is filled on the teller's phone
    // only, and only while it is held.
    if (hoyt) {
      assert.match(lhSide(rom1.tlf[0])[0], /data-mappe="n-logn"/);
      assert.match(rom1.tlf[0].def.hemmelig.innhold(rom1.tlf[0].S, "n-logn").si, /nummer 1\./);
      assert.match(rom2.tlf[0].def.hemmelig.innhold(rom2.tlf[0].S, "n-logn").si, /nummer 3\./);
      for (const i of [1, 2, 3]) assert.deepEqual(somJson(rom1.tlf[i].def.hemmelig.innhold(rom1.tlf[i].S, "n-logn")), { html: "" });
    }
    // When everyone has voted the two rooms differ, as they should.
    for (const x of [rom1, rom2]) for (const i of [2, 3]) x.trekk(i, { stem: 0, s: v });
    assert.notDeepEqual(lhSide(rom1.tlf[1]), lhSide(rom2.tlf[1]));
    assert.match(lhSide(rom1.tlf[1])[0], /Løgn!/);
  }
});

test("Løgnhalsen: nobody is waited for for ever – a teller who leaves before sending passes the turn on, after sending the vote goes on without them (and no points for them); a voter who leaves is not waited for; with two left the match is over for all", () => {
  const r = medSkjerm(rom("lognhalsen", 6, { runder: 1 }));
  const sp = () => r.tlf[5].S.spill;
  const vis = (i) => r.tlf[i].def.skjermer[r.tlf[i].def.nett.skjerm(r.tlf[i].S)].vis(r.tlf[i].S);
  // Turn 1: seat 0 tells, and leaves before sending: the turn goes on to seat 1.
  r.borte(0);
  assert.deepEqual([sp().fase, sp().k, sp().teller, sp().leder, sp().ferdig], ["skriv", 1, 1, 1, false]);
  r.trekk(0, { fortell: sp().steg, logn: 0, kort: LH }); // from a seat that left: ignored
  r.trekk(0, { tema: sp().steg });
  assert.equal(sp().fase, "skriv");
  // Turn 2: seat 1 sends, two vote – and seat 1 leaves. The lie is known, so the vote goes on.
  let s = sp().steg;
  r.trekk(1, { fortell: s, logn: 2, kort: LH });
  let v = sp().steg;
  r.trekk(2, { stem: 2, s: v });
  r.trekk(3, { stem: 0, s: v });
  r.borte(1);
  assert.deepEqual([sp().fase, sp().leder, sp().teller], ["stem", 2, 1], "the next seat leads the turn");
  assert.match(vis(4), /data-h="n-merk"/, "the ones still to vote can");
  r.trekk(4, { stem: 1, s: v });
  r.trekk(5, { stem: 1, s: v });
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().poeng), [0, 0, 1, 0, 0, 0], "the teller who left gets nothing for the three fooled");
  assert.deepEqual([sp().siste.lurt, sp().siste.pluss, sp().siste.sann, sp().fortalt[1]], [3, 0, null, 0]);
  assert.match(vis(3), /Spiller 2 har forlatt kampen og får ingen poeng\./);
  assert.doesNotMatch(vis(3), /fortell historien bak/, "no story to ask a teller who left for");
  assert.doesNotMatch(vis(3).split(">Poeng</h2>")[1], /Spiller 1\b|Spiller 2\b/, "seats that left are not in the points");
  assert.match(vis(2), /data-h="n-neste">Neste: Spiller 3</, "the new leader goes on – to the next seat still in");
  r.trekk(2, { neste: sp().steg });
  // Turn 3: seat 2 tells. Seat 3 and 4 vote, seat 5 leaves without voting: not waited for.
  assert.deepEqual([sp().k, sp().teller], [2, 2]);
  s = sp().steg;
  r.trekk(2, { fortell: s, logn: 0, kort: LH });
  v = sp().steg;
  r.trekk(3, { stem: 0, s: v });
  r.trekk(4, { stem: 1, s: v });
  assert.equal(sp().fase, "stem");
  r.borte(5);
  assert.equal(sp().fase, "vist", "everyone still in has voted: the lie is shown");
  assert.deepEqual(somJson(sp().siste.med), [3, 4]);
  // A seat that left is not ranked, and leaves nobody waiting.
  assert.doesNotMatch(vis(3), /Spiller 6/);
  // The leader leaves on the result: two are left – the match is over for all (as the room says).
  r.borte(2);
  assert.ok(sp().ferdig);
  for (const p of r.tlf) assert.equal(p.def.nett.skjerm(p.S), "slutt");
  const slutt = vis(3);
  assert.doesNotMatch(slutt, /Spiller 1\b|Spiller 2\b|Spiller 3\b|Spiller 6\b/, "only the seats still in are ranked");
  for (const p of r.tlf) likt(p, r.tlf[5]);
  likt(r.sen(4), r.tlf[5]);
});

test("Løgnhalsen: the claims and the votes are owed until they are in the room's list – the screen says «sender» and offers nothing to tap, a copy the room turned down goes again by itself and counts once; nothing goes before «Bland og send»; a reload replays without sounds; «Kåringen» once", async () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 3, O);
  const sp = () => r.tlf[2].S.spill;
  const a = stemTelefon("lognhalsen", r, 0, { antall: 3, oppsett: O });
  const b = stemTelefon("lognhalsen", r, 1, { antall: 3, oppsett: O });
  const c = stemTelefon("lognhalsen", r, 2, { antall: 3, oppsett: O });
  assert.equal(a.S.skjerm, "n-skriv");
  assert.match(a.html, /id="lh-n-send" disabled>Bland og send</);
  // Typing sends nothing, and a field takes 60 signs (the counter says so).
  lhSkriv(a, [LH[0], "x".repeat(80), ""]);
  a.R.vis();
  assert.match(a.html, /id="lh-n-tegn-1" aria-hidden="true">60\/60</);
  assert.match(a.html, new RegExp(`>${"x".repeat(60)}</textarea>`));
  assert.match(a.html, /id="lh-n-send" disabled>/, "three claims first");
  a.trykk("n-fortell");
  // Two alike (also when only the case differs): nothing goes.
  lhSkriv(a, [LH[0], LH[0].toUpperCase(), LH[2]]);
  a.trykk("n-fortell");
  assert.equal(a.linje.sendt.length, 0);
  lhSkriv(a, LH);
  // The others see who writes and the theme – never a word of the draft.
  for (const p of [b, c]) {
    p.R.vis();
    assert.doesNotMatch(p.html, /hengekøye|sneglesuppe|sykkel/);
    assert.match(p.html, /Spiller 1 skriver …/);
  }
  a.trykk("n-fortell");
  assert.equal(a.linje.sendt.length, 1);
  const t = a.linje.sendt[0];
  assert.deepEqual([t.fortell, Object.keys(t).sort().join()], [sp().steg, "fortell,kort,logn"]);
  assert.deepEqual([...t.kort].sort(), [...LH].sort());
  assert.equal(t.kort[t.logn], LH[2], "the lie is the one typed third, wherever the shuffle put it");
  assert.match(a.html, /Sender påstandene dine …/);
  assert.doesNotMatch(a.html, /data-felt="n-utkast"|data-h="n-fortell"|data-h="n-tema"/);
  a.trykk("n-fortell"); // again while it is on its way
  a.trykk("n-tema");
  assert.equal(a.linje.sendt.length, 1);
  r.trekk(0, t);
  for (const p of [a, b, c]) {
    assert.equal(p.S.skjerm, "n-stem");
    assert.equal(p.hendt.gaTil.at(-1), "n-stem", "the vote is a new screen");
  }
  for (const tekst of LH) assert.ok(b.html.includes(tekst));
  assert.match(a.html, /De andre stemmer/);
  assert.doesNotMatch(a.html, /data-h="n-merk"/, "the teller does not vote");

  // A tap on a claim marks it on this phone and sends nothing; the button then names the number.
  const v = sp().steg;
  const riktig = t.logn;
  const feil = (t.logn + 1) % 3;
  assert.match(b.html, /id="lh-n-stem" disabled>Trykk på løgnen</);
  b.trykk("n-merk", riktig);
  assert.match(b.html, new RegExp(`data-h="n-merk" data-v="${riktig}" aria-pressed="true"`));
  assert.match(b.html, new RegExp(`id="lh-n-stem">Løgnen er nr\\. ${riktig + 1}<`));
  assert.equal(b.linje.sendt.length, 0);
  b.trykk("n-merk", 7); // no such claim
  b.trykk("n-stem");
  c.trykk("n-merk", feil);
  c.trykk("n-stem");
  assert.deepEqual(b.linje.sendt, [{ stem: riktig, s: v }]);
  assert.deepEqual(c.linje.sendt, [{ stem: feil, s: v }]);
  for (const p of [b, c]) {
    assert.match(p.html, /Sender stemmen din …/, "on its way: the phone says so");
    assert.doesNotMatch(p.html, /data-h="n-merk"|id="lh-n-stem"|Du har stemt\./, "nothing that looks untouched, and not «stemt» yet");
  }
  b.trykk("n-stem"); // a second tap while it is on its way
  b.trykk("n-merk", feil);
  assert.equal(b.linje.sendt.length, 1);
  // The room takes B's and turns C's down: C's goes again by itself, once.
  r.trekk(1, b.linje.sendt[0]);
  assert.match(b.html, /✓ Du har stemt\./);
  assert.deepEqual(c.linje.sendt, [{ stem: feil, s: v }, { stem: feil, s: v }]);
  // (the room's «utdatert» for C's first one: nothing more goes, since no move has been played since)
  c.linje.paVei = false;
  c.R.vis();
  c.etter();
  c.etter();
  assert.equal(c.linje.sendt.length, 2);
  assert.match(c.html, /Sender stemmen din …/);
  assert.doesNotMatch(c.html, /data-h="n-stem"|data-h="n-merk"/);
  c.linje.paVei = true;
  const lyd = a.hendt.lyd;
  r.trekk(2, c.linje.sendt[1]);
  r.trekk(2, c.linje.sendt[0]); // had the room taken both, the copy counts for nothing
  assert.equal(sp().fase, "vist");
  assert.deepEqual(somJson(sp().siste.stem), [null, riktig, feil]);
  assert.deepEqual(somJson(sp().poeng), [1, 1, 0]);
  for (const p of [a, b, c]) {
    assert.equal(p.S.skjerm, "n-vist");
    assert.equal(p.hendt.gaTil.at(-1), "n-vist", "the result is a new screen");
    likt(p, r.tlf[2]);
  }
  assert.ok(a.hendt.lyd > lyd && a.hendt.si > 0, "the result has its sound, and is read out");
  c.etter();
  c.klokke.tick(60000);
  assert.equal(c.linje.sendt.length, 2, "the step is over: nothing is owed, now or later");

  // A reload in the middle of it all: the same screen and state, and nothing a live move does.
  const a2 = stemTelefon("lognhalsen", r, 0, { antall: 3, oppsett: O });
  assert.equal(a2.S.skjerm, "n-vist");
  assert.equal(a2.html, a.html.replace(/^<i class="nett-rolig" hidden><\/i>/, ""));
  likt(a2, a);
  assert.deepEqual([a2.hendt.lyd, a2.hendt.si, a2.hendt.konfetti, a2.hendt.gaTil.length, a2.linje.sendt.length], [0, 0, 0, 0, 0]);

  // To «Kåringen»: the leader asks first, then every phone goes there – with the fanfare once.
  await b.trykk("n-slutt"); // not the leader: nothing
  assert.equal(b.linje.sendt.length, 1);
  await a.trykk("n-slutt");
  assert.deepEqual(a.linje.sendt.at(-1), { slutt: sp().steg });
  const konfetti = c.hendt.konfetti;
  r.trekk(0, a.linje.sendt.at(-1));
  for (const p of [a, b, c, a2]) assert.equal(p.S.skjerm, "slutt");
  assert.equal(c.hendt.konfetti, konfetti + 1);
  c.R.gaTil("slutt"); // back on the screen
  assert.equal(c.hendt.konfetti, konfetti + 1, "the party is held once");
  const c2 = stemTelefon("lognhalsen", r, 2, { antall: 3, oppsett: O });
  assert.equal(c2.S.skjerm, "slutt");
  assert.deepEqual([c2.hendt.lyd, c2.hendt.konfetti, c2.hendt.si], [0, 0, 0], "a reload on «Kåringen» is quiet");
  for (const p of [a, b, c, a2, c2]) assert.deepEqual(p.hendt.statistikk, [], "the game counts nothing itself on the net (the kit counts the match)");
  for (const p of [a, b, c]) assert.equal(p.lager.size === 0 || ![...p.lager.keys()].some((k) => /lognhalsen/.test(k) && /hengekøye/.test(p.lager.get(k))), true, "no claim is stored on a phone");
});

test("Løgnhalsen: said out loud on the net – the teller picks only the lie's number, sees it again by holding a card, and only that number goes to the room", () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 3, O);
  const a = stemTelefon("lognhalsen", r, 0, { antall: 3, oppsett: O });
  const b = stemTelefon("lognhalsen", r, 1, { antall: 3, oppsett: O });
  lhSkriv(a, [LH[0], "", ""]);
  a.trykk("n-modus");
  assert.match(a.html, /Hvilket nummer blir løgnen\?/);
  assert.match(a.html, /id="lh-n-send" disabled>Velg et nummer</);
  a.trykk("n-logn", 5);
  a.trykk("n-fortell");
  assert.equal(a.linje.sendt.length, 0);
  a.trykk("n-logn", 1);
  assert.match(a.html, /data-h="n-logn" data-v="1" aria-pressed="true"/);
  assert.match(a.html, /id="lh-n-send">Klar – løgnen er nr\. 2</);
  // The others see nothing of it.
  b.R.vis();
  assert.doesNotMatch(b.html, /n-logn|nr\. 2/);
  a.trykk("n-fortell");
  assert.deepEqual(a.linje.sendt, [{ fortell: a.S.spill.steg, logn: 1, hoyt: true }], "only the number – the typed draft stays on the phone");
  r.trekk(0, a.linje.sendt[0]);
  assert.match(a.html, /Si dem høyt nå!/);
  assert.match(a.html, /data-mappe="n-logn"/);
  assert.doesNotMatch(a.html, /Løgnen din er nummer|nr\. 2/, "the number is behind the card");
  assert.match(a.def.hemmelig.innhold(a.S, "n-logn").html, /<span class="lh-siffer">2<\/span>/);
  assert.match(b.html, /Hør på Spiller 1: tre påstander som nummer 1, 2 og 3\./);
  assert.match(b.html, /data-h="n-merk" data-v="0" aria-pressed="false" aria-label="Nummer 1"/);
  b.trykk("n-merk", 1);
  b.trykk("n-stem");
  assert.deepEqual(b.linje.sendt, [{ stem: 1, s: a.S.spill.steg }]);
});

test("Løgnhalsen: a teller who does not write stops nobody – «Stå over» from the teller at once, «Hopp over …» from the others only after 90 s on their own screen (a new theme does not start that wait again)", async () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 3, O);
  const a = stemTelefon("lognhalsen", r, 0, { antall: 3, oppsett: O });
  const b = stemTelefon("lognhalsen", r, 1, { antall: 3, oppsett: O });
  const sp = () => a.S.spill;
  assert.doesNotMatch(b.html, /data-h="n-hopp"/);
  await b.trykk("n-hopp");
  assert.equal(b.linje.sendt.length, 0, "not before the wait");
  b.klokke.tick(60000);
  a.trykk("n-tema");
  assert.deepEqual(a.linje.sendt, [{ tema: sp().steg }]);
  const tema = sp().tema;
  r.trekk(0, a.linje.sendt[0]);
  assert.notEqual(sp().tema, tema);
  assert.equal(b.hendt.gaTil.length, 0, "a new theme is the same screen, drawn again");
  assert.match(b.html, /^<i class="nett-rolig" hidden><\/i>/);
  b.klokke.tick(29999);
  assert.doesNotMatch(b.html, /data-h="n-hopp"/);
  b.klokke.tick(1);
  assert.match(b.html, /class="lenke" data-h="n-hopp">Hopp over Spiller 1</, "the screen is drawn again when the wait is over");
  assert.doesNotMatch(a.html, /Hopp over/);
  await b.trykk("n-hopp");
  assert.deepEqual(b.linje.sendt, [{ hopp: sp().steg }]);
  r.trekk(1, b.linje.sendt[0]);
  assert.deepEqual([sp().k, sp().teller, sp().fase, sp().fortalt[0], sp().poeng[0]], [1, 1, "skriv", 0, 0], "on to the next teller; nothing counted for the one skipped");
  // The teller passes: at once (after the question).
  assert.match(b.html, /class="lenke" data-h="n-hopp">Stå over</);
  await b.trykk("n-hopp");
  assert.deepEqual(b.linje.sendt.at(-1), { hopp: sp().steg });
  r.trekk(1, b.linje.sendt.at(-1));
  assert.deepEqual([sp().k, sp().teller], [2, 2]);
});

test("Løgnhalsen: three claims of 60 signs fit in one move even as emoji, quotes and backslashes; a lone half of an emoji never goes; what a phone sends is cleaned as the rules clean it", () => {
  const r = rom("lognhalsen", 3, {});
  const a = stemTelefon("lognhalsen", r, 0, { antall: 3, oppsett: {} });
  const halv = "\ud83d";
  lhSkriv(a, ["😀".repeat(70), '"\\'.repeat(40), halv + "🙈".repeat(58) + halv + "x"]);
  a.trykk("n-fortell");
  const t = a.linje.sendt[0];
  assert.ok(t, "it went");
  const bytes = new TextEncoder().encode(JSON.stringify(t)).length;
  assert.ok(bytes <= 1024, `${bytes} bytes`);
  for (const x of t.kort) {
    assert.ok([...x].length <= 60);
    assert.doesNotMatch(x, /\p{Cs}/u, "no lone surrogate");
  }
  // The worst case there is: 60 signs of four bytes each in every claim.
  const verst = { fortell: 999, logn: 2, kort: ["\u{1F600}".repeat(60), "\u{1F601}".repeat(60), "\u{1F602}".repeat(60)] };
  assert.ok(new TextEncoder().encode(JSON.stringify(verst)).length <= 1024);
  // What the rules make of a sent claim is what the phone sent.
  r.trekk(0, t);
  assert.deepEqual(somJson(r.tlf[1].S.spill.kort), t.kort);

  // Lone halves go wherever they stand – first, last, two highs, two lows – and whole pairs stay.
  const b = stemTelefon("lognhalsen", rom("lognhalsen", 3, {}), 0, { antall: 3, oppsett: {} });
  lhSkriv(b, ["a\ud83db\ud83d", "\ude00c😀\ude00", "\ud83d\ud83d\ude00d\ud83d\ude00\ude00"]);
  b.trykk("n-fortell");
  assert.deepEqual([...b.linje.sendt[0].kort].sort(), ["ab", "c😀", "😀d😀"].sort());

  // The field and its counter agree: both count signs, so 60 emoji fit and the counter says 60/60
  // (maxlength counts the halves of an emoji: it must leave room for 60 of them).
  const c = stemTelefon("lognhalsen", rom("lognhalsen", 3, {}), 0, { antall: 3, oppsett: {} });
  lhSkriv(c, ["😀".repeat(30), "😀".repeat(70), ""]);
  c.R.vis();
  assert.match(c.html, /id="lh-n-tegn-0" aria-hidden="true">30\/60</);
  assert.match(c.html, /id="lh-n-tegn-1" aria-hidden="true">60\/60</);
  assert.ok(c.html.includes(`>${"😀".repeat(60)}</textarea>`));
  const maks = [...c.html.matchAll(/data-felt="n-utkast"[^>]*maxlength="(\d+)"/g)].map((x) => Number(x[1]));
  assert.equal(maks.length, 3);
  assert.ok(maks.every((x) => x >= "😀".repeat(60).length), `maxlength ${maks}`);
});

test("Løgnhalsen: a claim is text, never markup – on the vote, in the voter's own vote, on the teller's screen, on the result and in the story line", () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 3, O);
  const [a, b, c] = [0, 1, 2].map((i) => stemTelefon("lognhalsen", r, i, { antall: 3, oppsett: O }));
  const ond = ['<img src=x onerror="alert(1)">', "<b>fet</b> & <i>", "</textarea><script>x()</script>"];
  r.trekk(0, { fortell: a.S.spill.steg, logn: 2, kort: ond });
  const v = a.S.spill.steg;
  const ren = (html, hva) => {
    assert.doesNotMatch(html, /<img|<b>fet|<script|<i>|<\/b> &/, `${hva}: markup from a claim`);
    assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;") || html.includes("&lt;img src=x onerror=\"alert(1)\"&gt;"), `${hva}: the claim is not shown as text`);
  };
  ren(b.html, "the vote");
  ren(a.html, "the teller's screen");
  assert.match(b.html, /Ingen ser hva du stemmer før fasiten vises\./);
  b.trykk("n-merk", 0);
  b.trykk("n-stem");
  r.trekk(1, b.linje.sendt[0]);
  ren(b.html, "my own vote");
  c.trykk("n-merk", 2);
  c.trykk("n-stem");
  r.trekk(2, c.linje.sendt[0]);
  for (const p of [a, b, c]) {
    assert.equal(p.S.skjerm, "n-vist");
    ren(p.html, `the result on seat ${p.meg}`);
    assert.match(p.html, /&lt;b&gt;fet&lt;\/b&gt; &amp; &lt;i&gt;|&lt;\/textarea&gt;&lt;script&gt;x\(\)&lt;\/script&gt;/, "the story line (one of the true claims)");
  }
  assert.equal(v + 1, a.S.spill.steg);
});

test("Løgnhalsen: votes lost with a line stop nobody – with four phones and one vote in, the teller (and the one who voted) may go on after 90 s on their own screen, not before; by the rules a close needs one vote, from the teller or a seat that voted", () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 4, O);
  const tlf = [0, 1, 2, 3].map((i) => stemTelefon("lognhalsen", r, i, { antall: 4, oppsett: O }));
  const [a, b, c, d] = tlf;
  const sp = () => a.S.spill;
  lhSkriv(a, LH);
  a.trykk("n-fortell");
  r.trekk(0, a.linje.sendt[0]);
  const s = sp().steg;
  r.trekk(0, { lukk: s }); // nobody has voted
  assert.equal(sp().fase, "stem");
  b.trykk("n-merk", 0);
  b.trykk("n-stem");
  r.trekk(1, b.linje.sendt[0]);
  // C and D lost their line before voting: one of three votes is in.
  r.trekk(2, { lukk: s }); // has not voted
  r.trekk(3, { lukk: s });
  assert.equal(sp().fase, "stem");
  // At 20 s: one vote is not enough for the early way (two of three).
  for (const p of tlf) p.klokke.tick(20000);
  for (const p of tlf) assert.doesNotMatch(p.html, /data-h="n-lukk"/, `seat ${p.meg} at 20 s`);
  a.trykk("n-lukk");
  b.trykk("n-lukk");
  assert.deepEqual([a.linje.sendt.length, b.linje.sendt.length], [1, 1], "a tap sends nothing");
  for (const p of tlf) p.klokke.tick(69999);
  for (const p of tlf) assert.doesNotMatch(p.html, /data-h="n-lukk"/, `seat ${p.meg}: not before 90 s`);
  for (const p of tlf) p.klokke.tick(1);
  assert.match(a.html, /data-h="n-lukk">Gå videre uten de som mangler</, "the teller");
  assert.match(b.html, /data-h="n-lukk">Gå videre uten de som mangler</, "the one who voted");
  for (const p of [c, d]) assert.doesNotMatch(p.html, /data-h="n-lukk"/, "not from a phone that has not voted");
  a.trykk("n-lukk");
  assert.deepEqual(a.linje.sendt.at(-1), { lukk: s });
  r.trekk(0, a.linje.sendt.at(-1));
  for (const p of tlf) assert.equal(p.S.skjerm, "n-vist");
  assert.deepEqual(somJson(sp().siste.stem), [null, 0, null, null]);
  assert.deepEqual(somJson(sp().poeng), sp().logn === 0 ? [0, 1, 0, 0] : [1, 0, 0, 0], "B's vote counts; nobody else's");
  for (const p of tlf) likt(p, a);
});

test("Løgnhalsen: a vote on its way when the line goes is sent again as soon as the line is back – at once, without waiting for the room to turn it down – and counts once", () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 3, O);
  const [a, b, c] = [0, 1, 2].map((i) => stemTelefon("lognhalsen", r, i, { antall: 3, oppsett: O }));
  lhSkriv(a, LH);
  a.trykk("n-fortell");
  r.trekk(0, a.linje.sendt[0]);
  const s = a.S.spill.steg;
  b.trykk("n-merk", 1);
  b.trykk("n-stem");
  assert.deepEqual(b.linje.sendt, [{ stem: 1, s }]);
  // The line goes before the room has the vote; the kit notices (it asks whose turn it is).
  b.linje.oppe = false;
  b.def.nett.tur(b.S);
  b.klokke.tick(1000);
  assert.equal(b.linje.sendt.length, 1, "nothing goes without a line");
  // Back, and the room's list has nothing new: ours is not on its way any more (the kit), then etter.
  b.linje.paVei = false;
  b.linje.oppe = true;
  b.etter();
  assert.deepEqual(b.linje.sendt, [{ stem: 1, s }, { stem: 1, s }], "it goes again at once");
  r.trekk(1, b.linje.sendt[1]);
  r.trekk(1, b.linje.sendt[0]); // had the room taken both, the copy counts for nothing
  assert.match(b.html, /✓ Du har stemt\./);
  c.trykk("n-merk", 2);
  c.trykk("n-stem");
  r.trekk(2, c.linje.sendt[0]);
  assert.equal(a.S.spill.fase, "vist");
  assert.deepEqual(somJson(a.S.spill.siste.stem), [null, 1, 2]);
  b.klokke.tick(60000);
  assert.equal(b.linje.sendt.length, 2, "nothing is owed any more");
  for (const p of [b, c]) likt(p, a);
});

test("Løgnhalsen: the leader leaves on the result while three are still in – the next seat still in leads and gets the button, the others keep waiting for it (or go on after 20 s), and the next turn goes to the next seat", () => {
  const O = { runder: 1 };
  const r = rom("lognhalsen", 4, O);
  const tlf = [0, 1, 2, 3].map((i) => stemTelefon("lognhalsen", r, i, { antall: 4, oppsett: O }));
  const [a, b, c, d] = tlf;
  const sp = () => d.S.spill;
  lhSkriv(a, LH);
  a.trykk("n-fortell");
  r.trekk(0, a.linje.sendt[0]);
  const v = sp().steg;
  [1, 2, 3].forEach((i) => r.trekk(i, { stem: i - 1, s: v }));
  assert.deepEqual([sp().fase, sp().leder], ["vist", 0]);
  assert.match(a.html, /data-h="n-neste">Neste: Spiller 2</);
  assert.doesNotMatch(b.html, /data-h="n-neste"/);
  c.klokke.tick(15000);
  r.borte(0);
  assert.deepEqual([sp().fase, sp().leder, sp().ferdig], ["vist", 1, false], "three are in: on we go, led by the next seat");
  assert.match(b.html, /class="knapp [^"]*" data-h="n-neste">Neste: Spiller 2</, "the new leader has the button at once");
  for (const p of [c, d]) {
    assert.match(p.html, /Spiller 2 går videre når dere er klare\./);
    assert.doesNotMatch(p.html, /data-h="n-neste"/);
  }
  assert.doesNotMatch(c.html.split(">Poeng</h2>")[1], /Spiller 1\b/, "a seat that left is not ranked");
  // A new leader: the others' wait starts again (C had waited 15 s for A).
  c.klokke.tick(19999);
  assert.doesNotMatch(c.html, /data-h="n-neste"/);
  c.klokke.tick(1);
  assert.match(c.html, /class="lenke" data-h="n-neste">Gå videre uten Spiller 2</);
  b.trykk("n-neste");
  assert.deepEqual(b.linje.sendt.at(-1), { neste: v + 1 });
  r.trekk(1, b.linje.sendt.at(-1));
  assert.deepEqual([sp().fase, sp().k, sp().teller, sp().leder], ["skriv", 1, 1, 1]);
  for (const p of [b, c, d]) assert.equal(p.S.skjerm, "n-skriv");
  for (const p of [b, c]) likt(p, d);
  likt(r.sen(2), d);
});

test("Løgnhalsen: a whole match always fits in the room – the host's rounds are cut with many seats (and the setup says so), every turn is played even with ten extra moves in each; a match that still runs out of room ends with a line that says why", () => {
  const sum = (xs) => xs.reduce((a, x) => a + x, 0);
  const p = telefon("lognhalsen", 0, { antall: 3 });
  assert.equal(p.def.nett.oppsettTekst({ runder: 5, temaer: ["mat"] }), "5 runder (færre fra 15 spillere) · 🍕 Mat");
  assert.equal(p.def.nett.oppsettTekst({ runder: 4, temaer: ["mat"] }), "4 runder (færre fra 17 spillere) · 🍕 Mat");
  assert.equal(p.def.nett.oppsettTekst({ runder: 2, temaer: ["mat"] }), "2 runder · 🍕 Mat");
  // One phone is enough: every phone plays the same list the same way.
  const kamp = (antall, oppsett, ekstra) => {
    const q = telefon("lognhalsen", 0, { antall });
    let n = 0;
    const okt = (gjenspill = true) => ({ n, gjenspill, meg: 0, kamp: 1, fro: 20261115, oppsett, antall, ute: [], rng: q.R.nett.tilfeldig(20261115, n) });
    const spill = (s, t) => {
      q.def.nett.trekk(q.S, somJson(t), s, okt());
      n += 1;
    };
    q.def.nett.start(q.S, { ...okt(), n: null, rng: null });
    const sp = () => q.S.spill;
    while (!sp().ferdig) {
      const t = sp().teller;
      for (let i = 0; i < ekstra - 4; i++) spill(t, { tema: sp().steg }); // new themes
      spill(t, { fortell: sp().steg, logn: 0, kort: LH });
      const v = sp().steg;
      for (let i = 0; i < antall; i++) if (i !== t) spill(i, { stem: i % 3, s: v });
      spill(t, { stem: 0, s: v }); // late and foreign moves: in the list all the same
      spill((t + 1) % antall, { lukk: v });
      spill((t + 1) % antall, { stem: 1, s: v });
      spill(t, { neste: sp().steg });
    }
    return [q, sp(), n];
  };
  for (let antall = 3; antall <= 20; antall++) {
    const [, sp, n] = kamp(antall, { runder: 5 }, 10);
    const runder = antall <= 14 ? 5 : antall <= 16 ? 4 : antall <= 19 ? 3 : 2;
    assert.equal(sp.runder, runder, `${antall} seats`);
    assert.ok(sp.ferdig && !sp.tak && sum(sp.fortalt) === runder * antall, `${antall} seats: every turn played (${sum(sp.fortalt)} of ${runder * antall}, ${n} moves)`);
    assert.ok(n < 1700, `${antall} seats: ${n} moves`);
  }
  assert.equal(kamp(20, { runder: 0 }, 10)[1].runder, 1, "by the seats, as on one phone");
  assert.equal(kamp(14, { runder: 3 }, 10)[1].runder, 3);
  // A teller who takes a new theme hundreds of times: the match ends early – and says why.
  const [q, sp] = kamp(3, { runder: 5 }, 600);
  assert.ok(sp.ferdig && sp.tak && sum(sp.fortalt) < 15);
  assert.match(q.def.skjermer.slutt.vis(q.S), /Kampen ble for lang for rommet, så den sluttet før alle rundene var spilt\./);
  const [q2] = kamp(3, { runder: 1 }, 10);
  assert.doesNotMatch(q2.def.skjermer.slutt.vis(q2.S), /for lang for rommet/);
  // A teller who never stops asking for a new theme: the match ends near the cap, well before the
  // room's list is full (and would turn down every move after it).
  {
    const q3 = telefon("lognhalsen", 0, { antall: 3 });
    let n = 0;
    const okt = () => ({ n, gjenspill: true, meg: 0, kamp: 1, fro: 20261115, oppsett: { runder: 5 }, antall: 3, ute: [], rng: q3.R.nett.tilfeldig(20261115, n) });
    q3.def.nett.start(q3.S, { ...okt(), n: null, rng: null });
    while (!q3.S.spill.ferdig && n < 2000) {
      q3.def.nett.trekk(q3.S, somJson({ tema: q3.S.spill.steg }), q3.S.spill.teller, okt());
      n += 1;
    }
    assert.ok(q3.S.spill.ferdig && q3.S.spill.tak, `${n} moves`);
    assert.equal(n, 1701);
  }
  for (const sprak of ["en", "da"]) {
    const tabell = JSON.parse(readFileSync(join(ROT, "rusj/spill/lognhalsen", `tekst.${sprak}.json`), "utf8"));
    for (const x of ["færre fra {n} spillere", "Kampen ble for lang for rommet, så den sluttet før alle rundene var spilt."]) assert.ok(tabell[x], `${sprak}: «${x}»`);
  }
});

test("Løgnhalsen: twenty phones – the claims, then nineteen votes at the same moment against a model of the room's rate limit: every vote lands once, no phone comes near 20 messages in 10 s, and a copy the room dropped still lands", () => {
  const N = 20;
  const opp = Array.from({ length: N }, (_, i) => 25 + ((i * 37) % 140));
  const ned = Array.from({ length: N }, (_, i) => 25 + ((i * 53) % 140));
  const kjor = (m, tekst, nar) => {
    lhSkriv(m.tlf[0], LH);
    m.tlf[0].trykk("n-fortell");
    m.klokke.tick(5000);
    assert.equal(m.tlf[0].S.spill.fase, "stem", `${tekst}: the claims are in`);
    m.tlf.forEach((p, i) => i && m.klokke.setTimeout(() => (p.trykk("n-merk", i % 3), p.trykk("n-stem")), nar(i)));
    m.klokke.tick(120000);
    const sp = m.tlf[0].S.spill;
    assert.equal(sp.fase, "vist", `${tekst}: the lie is shown`);
    assert.deepEqual(somJson(sp.siste.stem), Array.from({ length: N }, (_, i) => (i ? i % 3 : null)), `${tekst}: every vote is counted`);
    for (let i = 1; i < N; i++) assert.equal(m.logg.filter(([s, x]) => s === i && x && "stem" in x).length, 1, `${tekst}: seat ${i} is in the list once`);
    for (const p of m.tlf) likt(p, m.tlf[0]);
    assert.ok(m.flest() <= 10, `${tekst}: at most ${m.flest()} messages from one phone in 10 s`);
    return m;
  };
  // All nineteen tap at once.
  const m = kjor(fartRom("lognhalsen", N, { runder: 1 }, { opp, ned }), "at once", () => 0);
  assert.equal(m.hendt.fort, 0, "the room never had to drop anything");
  const kopier = Math.max(...m.sendt.map((x) => x.length));
  assert.ok(kopier <= 6, `at most ${kopier} copies from one phone`);
  assert.ok(m.sendt.reduce((a, x) => a + x.length, 0) <= 3 * N, "far fewer copies in all than one per move for each phone still missing");
  // The room drops the 3rd and the 10th message it gets («fort»), and taps come in over a second.
  let nr = 0;
  const m2 = kjor(fartRom("lognhalsen", N, { runder: 1 }, { opp, ned, slipp: () => ![3, 10].includes(++nr) }), "with two dropped", (i) => (i * 53) % 1000);
  assert.equal(m2.hendt.fort, 2);
});

test("Løgnhalsen: with twenty phones the vote cannot be closed before it has been on the teller's screen for 20 s – every vote held back in its turn (or dropped by the room) has landed by then; the others who voted get the way on only after 90 s, so a teller who has gone quiet stops nobody", () => {
  const N = 20;
  const MANGLER = 19; // the seat just before the teller: last in every queue
  const opp = Array.from({ length: N }, (_, i) => 25 + ((i * 37) % 140));
  const ned = Array.from({ length: N }, (_, i) => 25 + ((i * 53) % 140));
  for (const hvem of ["teller", "velger"]) {
    let nr = 0;
    const m = fartRom("lognhalsen", N, { runder: 1 }, { opp, ned, slipp: () => ![5, 12, 30].includes(++nr) });
    lhSkriv(m.tlf[0], LH);
    m.tlf[0].trykk("n-fortell");
    m.klokke.tick(1000);
    const start = m.klokke.naa;
    m.tlf.forEach((p, i) => i && i !== MANGLER && (p.trykk("n-merk", i % 3), p.trykk("n-stem")));
    const sendt = () => m.sendt.reduce((a, x) => a + x.length, 0);
    // Until 20 s: no phone shows the button, and a tap sends nothing.
    for (const til of [5000, 10000, 18999]) {
      m.klokke.tick(start + til - m.klokke.naa);
      for (const p of m.tlf) assert.doesNotMatch(p.html, /data-h="n-lukk"/, `${til} ms`);
      const for_ = sendt();
      for (const p of m.tlf) p.trykk("n-lukk");
      assert.equal(sendt(), for_, `a tap at ${til} ms sends nothing`);
    }
    const sp = m.tlf[0].S.spill;
    assert.equal(sp.fase, "stem", "the vote is still open");
    assert.equal(m.hendt.fort, 3);
    for (let i = 1; i < N; i++) assert.equal(sp.stem[i] != null, i !== MANGLER, `seat ${i}: every vote made is in (also the ones the room dropped)`);
    // At 20 s (on the teller's own clock: the vote came at about 1 s) the teller may go on without the one missing.
    m.klokke.tick(start + 20000 - m.klokke.naa);
    assert.match(m.tlf[0].html, /data-h="n-lukk">Gå videre uten Spiller 20</);
    assert.doesNotMatch(m.tlf[1].html, /data-h="n-lukk"/, "a voter waits longer");
    let lukker = 0;
    if (hvem === "velger") {
      m.klokke.tick(start + 89000 - m.klokke.naa);
      assert.doesNotMatch(m.tlf[1].html, /data-h="n-lukk"/);
      m.klokke.tick(start + 91000 - m.klokke.naa);
      assert.match(m.tlf[1].html, /data-h="n-lukk">Gå videre uten Spiller 20</);
      assert.doesNotMatch(m.tlf[MANGLER].html, /data-h="n-lukk"/, "not from the one who has not voted");
      lukker = 1;
    }
    m.tlf[lukker].trykk("n-lukk");
    assert.deepEqual(m.sendt[lukker].at(-1).t, { lukk: sp.steg });
    m.klokke.tick(5000);
    const etter = m.tlf[0].S.spill;
    assert.equal(etter.fase, "vist");
    assert.deepEqual(somJson(etter.siste.stem).map((x) => x != null), Array.from({ length: N }, (_, i) => i > 0 && i !== MANGLER), "counted: every voter but the one who never voted");
    for (const p of m.tlf) likt(p, m.tlf[0]);
  }
});

test("Løgnhalsen: the rules on the net say how it goes with a phone each – the claims go through the room and are deleted with it, at most 60 signs, play on while at least three are in – in nb, en and da; the rules on one phone only mention the net; the host's themes and rounds go to the room", () => {
  const p = telefon("lognhalsen", 0, { antall: 3 });
  const nett = p.def.regler;
  const tekster = [nett.intro, ...nett.steg.flat(), ...nett.tips].map(String);
  assert.match(tekster.join(" "), /Skriv to sanne ting og en løgn på mobilen din/);
  assert.ok(nett.tips.includes("Forlater noen kampen, spiller dere andre videre så lenge dere er minst tre. Blir dere færre, er kampen over for alle."));
  assert.ok(nett.tips.includes("Hver påstand kan være opptil 60 tegn. Mobilen blander rekkefølgen før de sendes."));
  assert.ok(nett.tips.some((x) => /minst to har stemt – én hvis dere er tre – .*etter 20 sekunder .*\. Etter halvannet minutt .*én stemme/.test(x)), "the tip says when the way on comes");
  assert.match(nett.steg[1][1], /før fasiten vises\.$/, "not «før alle har stemt»: the teller may show it before");
  assert.doesNotMatch(tekster.join(" "), /3 · 2 · 1|fingrer|Stor gjeng|Lag en utfordring/, "nothing from the game on one phone");
  for (const sprak of ["en", "da"]) {
    const tabell = JSON.parse(readFileSync(join(ROT, "rusj/spill/lognhalsen", `tekst.${sprak}.json`), "utf8"));
    for (const x of tekster) assert.ok(tabell[x], `${sprak}: «${x}»`);
  }
  const en = JSON.parse(readFileSync(join(ROT, "rusj/spill/lognhalsen/tekst.en.json"), "utf8"));
  const da = JSON.parse(readFileSync(join(ROT, "rusj/spill/lognhalsen/tekst.da.json"), "utf8"));
  const minst = "Forlater noen kampen, spiller dere andre videre så lenge dere er minst tre. Blir dere færre, er kampen over for alle.";
  assert.match(en[minst], /as long as there are at least three of you/);
  assert.match(da[minst], /så længe I er mindst tre/);
  p.R.paNett = () => false;
  const en1 = p.def.regler;
  assert.match(en1.steg[2][1], /trykker fortelleren inn fasiten/);
  assert.ok(en1.tips.includes("På nett har alle sin egen mobil: fortelleren skriver påstandene på sin, og de andre stemmer i hemmelighet på sin."));
  assert.ok(en["På nett har alle sin egen mobil: fortelleren skriver påstandene på sin, og de andre stemmer i hemmelighet på sin."] && da["På nett har alle sin egen mobil: fortelleren skriver påstandene på sin, og de andre stemmer i hemmelighet på sin."]);
  const uten = telefon("lognhalsen", 0, { antall: 3, adresse: "" });
  uten.R.paNett = () => false;
  assert.ok(!uten.def.regler.tips.some((x) => /På nett/.test(x)), "without rooms: no word of them");

  // The host's setup: the themes, and the rounds only when the host chose them.
  const S = p.S;
  S.oppsett.temaer = ["mat", "jul"];
  S.oppsett.runderValgt = false;
  assert.deepEqual(somJson(p.def.nett.oppsett(S)), { runder: 0, temaer: ["mat", "jul"] });
  S.oppsett.runderValgt = true;
  S.oppsett.runder = 3;
  assert.deepEqual(somJson(p.def.nett.oppsett(S)), { runder: 3, temaer: ["mat", "jul"] });
  assert.equal(p.def.nett.oppsettTekst({ runder: 3, temaer: ["mat"] }), "3 runder (færre fra 20 spillere) · 🍕 Mat");
  assert.equal(p.def.nett.oppsettTekst({ runder: 0, temaer: [] }), "Runder etter antall spillere · 🎲 Alle unntatt Jul");
  assert.equal(p.def.nett.oppsettTekst(null), "Runder etter antall spillere · 🎲 Alle unntatt Jul");
  S.oppsett.temaer = p.window.RUSJ_DATA.temaer.temaer.map((t) => t.id);
  assert.ok(new TextEncoder().encode(JSON.stringify(p.def.nett.oppsett(S))).length < 512, "every theme still fits in a setup");
  const r = rom("lognhalsen", 3, { runder: 3, temaer: ["mat", "jul"] });
  assert.deepEqual([r.tlf[0].S.spill.runder, somJson(r.tlf[0].S.spill.temaer)], [3, ["mat", "jul"]]);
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

// ---------- Kunstneren: the drawer draws on their own phone, the others type; and Hviskeleken ----------

// The setup the host's phone gives the room (NETT.oppsett).
const KUNST = { modus: "tegn", niva: 0, kategorier: null, tid: 60, runder: 1, krav: false, lag: 0, htid: 30, lengde: 1, egen: false, sprak: "nb" };
const HVISK = { ...KUNST, modus: "hvisk" };
function kunstTelefon(r, meg, o) {
  const p = stemTelefon("kunstneren", r, meg, o);
  p.R.nedtelling = async () => true;
  p.window.scrollTo = () => {};
  p.K = p.window.KunstnerenNett;
  // A form sent with one field in it, as the page has it.
  p.skriv = (navn, tekst) => p.def.skjema[navn](p.S, { querySelector: () => ({ value: tekst, focus() {}, blur() {} }) });
  // A stroke with the finger: logical points (0–900 × 0–1200).
  p.strek = (pkt) => {
    p.K.ned(p.S, pkt[0], pkt[1]);
    p.K.flytt(p.S, pkt.slice(2));
    p.K.opp(p.S);
  };
  return p;
}
// A room of phones that follow it live on one clock (and the room's own plain copies).
function kunstRom(antall, oppsett = KUNST, { kamp = 1, hemmelig = [] } = {}) {
  const klokke = new Klokke();
  const r = rom("kunstneren", antall, oppsett, 20261115, kamp, { klokke });
  const tlf = Array.from({ length: antall }, (_, i) => kunstTelefon(r, i, { antall, oppsett, kamp, klokke, hemmelig: hemmelig[i] }));
  return { r, klokke, tlf, ny: (i, h) => kunstTelefon(r, i, { antall, oppsett, kamp, klokke, hemmelig: h }) };
}
// What the room has from a phone: the last move it sent, into the list.
const inn = (r, p) => r.trekk(p.meg, p.linje.sendt.at(-1));
const kortOrd = (p) => (p.def.hemmelig.innhold(p.S).html.match(/class="kort-ord[^"]*">([^<]+)</) || [])[1];

test("Kunstneren: a whole match of Tegn og gjett on three phones – the word only on the drawer's card, the strokes come to the others in bits while they are drawn, a wrong guess stays on the phone, the first right one in the room's list scores for both, a drawing ends by the drawer's clock or, when that phone went quiet, by another seat; every phone ends in the same state", async () => {
  const { r, klokke, tlf } = kunstRom(3);
  const [a, b, c] = tlf;
  const sp = () => somJson(r.tlf[0].S.spill);
  assert.deepEqual(sp().rekke, [0, 1, 2]);
  for (const p of tlf) assert.equal(p.S.skjerm, "n-klar");
  assert.match(a.html, /Din tur å tegne!/);
  assert.match(b.html, /Spiller 1 tegner snart/);
  assert.equal(b.def.hemmelig.innhold(b.S).html, "", "only the drawer has a card");
  // «Start» waits until the card has been looked at; then the start move carries the word.
  assert.match(a.html, /data-h="n-start" disabled/);
  await a.trykk("n-start");
  assert.equal(a.linje.sendt.length, 0);
  const ord = kortOrd(a);
  assert.ok(ord);
  a.def.hemmelig.sett(a.S);
  assert.doesNotMatch(a.html, /data-h="n-start" disabled/);
  await a.trykk("n-start");
  const start = a.linje.sendt[0];
  assert.equal(start.start, 0);
  assert.equal(a.R.normaliser(start.o), a.R.normaliser(ord));
  assert.equal(start.l, "nb");
  for (const p of [b, c]) assert.ok(!p.html.toLowerCase().includes(start.o.toLowerCase()), "no guesser's page has the word");
  inn(r, a);
  for (const p of tlf) assert.equal(p.S.skjerm, "n-tegn");
  assert.match(a.html, /class="kunst-ark levende"[^]*data-h="n-farge"[^]*data-h="n-opp"/);
  assert.match(b.html, /class="kunst-ark skue"[^]*data-skjema="n-gjett"[^]*data-felt="n-gjett"/);
  for (const p of [b, c]) assert.ok(!p.html.toLowerCase().includes(start.o.toLowerCase()), "nor while it is drawn");

  // A stroke: the first point goes at once, then a bit at a time (the drawer's pace), then «done».
  a.K.ned(a.S, 300, 300);
  assert.deepEqual(a.linje.sendt[1], { d: 0, i: 0, o: [a.K.kodStrek(0, 0, [100, 100])], a: 1 });
  a.K.flytt(a.S, [330, 330, 360, 360, 390, 420]);
  assert.equal(a.linje.sendt.length, 2, "one move on its way at a time");
  inn(r, a);
  assert.deepEqual(somJson(b.S.spill.apen), { f: 0, s: 0, qp: [100, 100] });
  assert.equal(a.linje.sendt.length, 2, "the drawer rests between two bits");
  klokke.tick(700);
  assert.equal(a.linje.sendt.length, 3);
  const bit = a.linje.sendt[2];
  assert.equal(bit.i, 1);
  assert.equal(bit.a, 1);
  assert.match(bit.o[0], /^\+/);
  inn(r, a);
  a.K.opp(a.S);
  klokke.tick(700);
  assert.deepEqual(a.linje.sendt[3], { d: 0, i: 2, o: ["."] });
  inn(r, a);
  assert.equal(b.S.spill.apen, null);
  assert.equal(b.S.spill.strek.length, 1);
  const s = a.K.lesStrek(b.S.spill.strek[0]);
  assert.deepEqual(somJson([s.p.slice(0, 2), s.p.slice(-2)]), [[300, 300], [390, 420]]);
  assert.deepEqual(somJson(a.K.lokalTegning(a.S).strek), somJson(b.S.spill.strek));
  // A second stroke drawn and finished between two bits goes whole.
  a.strek([600, 600, 630, 600, 660, 600]);
  klokke.tick(700);
  inn(r, a);
  assert.equal(b.S.spill.strek.length, 2);
  assert.deepEqual(somJson(a.K.lokalTegning(a.S).strek), somJson(b.S.spill.strek));
  const sendtA = a.linje.sendt.length;

  // A wrong guess stays on the guesser's phone; two right ones go, the first in the list counts.
  b.skriv("n-gjett", "noe helt feil");
  assert.equal(b.linje.sendt.length, 0);
  b.R.vis();
  assert.match(b.html, /«noe helt feil» var ikke riktig – prøv igjen!/);
  b.skriv("n-gjett", `  ${start.o.toUpperCase()} `);
  c.skriv("n-gjett", start.o);
  assert.deepEqual(b.linje.sendt, [{ g: 0, t: start.o.toUpperCase() }]);
  assert.equal(c.linje.sendt.length, 1);
  const lyd = c.hendt.lyd;
  inn(r, b);
  assert.deepEqual(sp().poeng, [1, 1, 0]);
  assert.deepEqual([sp().tur, sp().fase, sp().historikk[0].ok, sp().historikk[0].g], [1, "klar", true, 1]);
  assert.ok(c.hendt.lyd > lyd);
  for (const p of tlf) assert.equal(p.S.skjerm, "n-klar");
  assert.match(c.html, /Ordet var[^]*Spiller 2 gjettet den: \+1 til Spiller 2 og Spiller 1\./);
  klokke.tick(10000);
  assert.equal(c.linje.sendt.length, 1, "C's guess is not owed any more: never sent again");
  assert.equal(a.linje.sendt.length, sendtA);

  // Drawing 2: B draws nothing, and B's own clock ends it.
  b.def.hemmelig.sett(b.S);
  await b.trykk("n-start");
  inn(r, b);
  klokke.tick(59000);
  assert.equal(b.linje.sendt.length, 2);
  assert.doesNotMatch(c.html, /data-h="n-ute"/);
  klokke.tick(1000);
  assert.deepEqual(b.linje.sendt.at(-1), { ute: 1 });
  inn(r, b);
  assert.deepEqual([sp().tur, sp().historikk[1].ok], [2, false]);
  assert.match(a.html, /Ingen gjettet den\./);

  // Drawing 3: C's line goes after the start. Twenty seconds after the clock, another seat may end it.
  c.def.hemmelig.sett(c.S);
  await c.trykk("n-start");
  inn(r, c);
  c.linje.oppe = false;
  klokke.tick(60000);
  assert.doesNotMatch(a.html, /data-h="n-ute"/);
  a.trykk("n-ute");
  assert.equal(a.linje.sendt.length, sendtA, "no link, no move");
  klokke.tick(20000);
  assert.match(a.html, /data-h="n-ute"/);
  a.trykk("n-ute");
  assert.deepEqual(a.linje.sendt.at(-1), { ute: 2 });
  const konfetti = tlf.map((p) => p.hendt.konfetti);
  inn(r, a);
  assert.ok(sp().ferdig);
  for (const p of tlf) assert.equal(p.S.skjerm, "n-slutt");
  assert.deepEqual(tlf.map((p) => p.hendt.konfetti), konfetti.map((k) => k + 1), "the party once on every live phone");
  assert.match(a.html, /Delt seier[^]*Spiller 1 og Spiller 2 vinner!/);
  assert.match(a.html, /data-h="nett-ny"/);
  for (const p of [b, c]) likt(a, p);
  for (const p of r.tlf) likt(a, p);
  // A reload on «Kåringen»: the same state, quiet.
  const a2 = kunstTelefon(r, 0, { antall: 3, oppsett: KUNST, klokke });
  likt(a2, a);
  assert.equal(a2.S.skjerm, "n-slutt");
  assert.deepEqual([a2.hendt.lyd, a2.hendt.si, a2.hendt.konfetti, a2.linje.sendt.length], [0, 0, 0, 0]);
  for (const p of [...tlf, a2]) assert.deepEqual(p.hendt.statistikk, [], "the game counts nothing itself on the net");
});

test("Kunstneren: Hviskeleken on four phones – everyone draws and guesses at once, each finished drawing goes through the room in bits, the chains move on a step when everyone still in has delivered; one who leaves mid-chain stops nothing; at the end every phone has every chain, link by link, and plays the drawings stroke by stroke", async () => {
  const { r, tlf } = kunstRom(4, HVISK);
  const sp = () => somJson(r.tlf[0].S.spill);
  assert.deepEqual([sp().modus, sp().L, sp().k], ["hvisk", 4, 0]);
  for (const p of tlf) assert.equal(p.S.skjerm, "n-htegn");
  // Step 0: every seat draws its own chain's word and sends it on.
  const ord = tlf.map((p) => (p.html.match(/<h1 id="skjerm-tittel"[^>]*>([^<]+)</) || [])[1]);
  assert.equal(new Set(ord).size, 4, "four chains, four words");
  for (const p of tlf) {
    p.strek([100 + 30 * p.meg, 200, 400, 500, 700, 200]);
    await p.trykk("n-hferdig");
    assert.equal(p.S.skjerm, "n-hvent");
    const t = p.linje.sendt[0];
    assert.deepEqual([t.k, t.j, t.f, typeof t.m.o, t.o.length], [0, 0, 1, "string", 1]);
    assert.equal(p.R.normaliser(t.m.o), p.R.normaliser(ord[p.meg]));
  }
  for (const p of tlf.slice(0, 3)) inn(r, p);
  assert.equal(sp().k, 0);
  assert.match(tlf[0].html, /Venter på Spiller 4 …/);
  inn(r, tlf[3]);
  assert.equal(sp().k, 1);
  // Step 1: each guesses the drawing of the chain before theirs.
  for (const p of tlf) assert.equal(p.S.skjerm, "n-hgjett");
  assert.match(tlf[1].html, /Spiller 1 tegnet[^]*data-ark="k0-0"/);
  for (const p of tlf) {
    p.skriv("n-gjett", `gjetning ${p.meg}`);
    assert.deepEqual(p.linje.sendt.at(-1), { k: 1, g: `gjetning ${p.meg}` });
    inn(r, p);
  }
  assert.equal(sp().k, 2);
  // Step 2: D leaves after A has delivered; the step ends without D.
  for (const p of tlf) assert.equal(p.S.skjerm, "n-htegn");
  assert.match(tlf[2].html, /gjetning 1/, "C draws B's guess");
  const [a, b, c] = tlf;
  a.strek([300, 300, 330, 600]);
  await a.trykk("n-hferdig");
  inn(r, a);
  r.borte(3);
  assert.equal(sp().k, 2);
  for (const p of [b, c]) {
    p.strek([200, 200, 600, 900]);
    await p.trykk("n-hferdig");
    inn(r, p);
  }
  assert.equal(sp().k, 3);
  // Step 3: the chain D held at step 2 sat still – it ends on a guess, so A draws it; B and C guess.
  assert.deepEqual([a.S.skjerm, b.S.skjerm, c.S.skjerm], ["n-htegn", "n-hgjett", "n-hgjett"]);
  a.strek([450, 450, 480, 480]);
  await a.trykk("n-hferdig");
  inn(r, a);
  for (const p of [b, c]) {
    p.skriv("n-gjett", "<b>siste</b>");
    inn(r, p);
  }
  assert.ok(sp().ferdig);
  for (const p of [a, b, c]) assert.equal(p.S.skjerm, "n-kjede");
  const lengder = sp().kjeder.map((kj) => kj.ledd.length);
  assert.deepEqual(lengder.slice().sort(), [3, 3, 4, 4]);
  for (const kj of sp().kjeder) kj.ledd.forEach((x, i) => assert.equal(Array.isArray(x.s), i % 2 === 0, "drawing, guess, drawing, …"));
  // The end on A: A's own chain first; «Vis neste» shows one link at a time, each drawing plays.
  assert.match(a.html, /Kjede 1 av 4/);
  assert.doesNotMatch(a.html, /data-ark="k0-0"/);
  a.trykk("n-vis-neste");
  assert.match(a.html, /data-ark="k0-0"/);
  for (let x = 0; x < 3; x++) a.trykk("n-vis-neste");
  assert.match(a.html, /data-ark="k0-2"[^]*Ble til slutt[^]*«gjetning 1»/);
  assert.doesNotMatch(a.html, /Vis neste/);
  a.trykk("n-kjede", 1);
  a.trykk("n-kjede", 1);
  assert.match(a.html, /Kjede 3 av 4/);
  for (let x = 0; x < 4; x++) a.trykk("n-vis-neste");
  assert.match(a.html, /«&lt;b&gt;siste&lt;\/b&gt;»/, "typed text is text, never HTML");
  a.trykk("n-kjede", -1);
  assert.match(a.html, /Kjede 2 av 4/);
  for (const p of [b, c]) likt(a, p);
  for (const p of r.tlf) likt(a, p);
  // A late phone (or a reload) at the end: the same chains, without a sound.
  const a2 = kunstTelefon(r, 0, { antall: 4, oppsett: HVISK, klokke: tlf[0].klokke });
  likt(a2, a);
  assert.equal(a2.S.skjerm, "n-kjede");
  assert.deepEqual([a2.hendt.lyd, a2.hendt.si, a2.hendt.konfetti, a2.linje.sendt.length], [0, 0, 0, 0]);
  for (const p of [...tlf, a2]) assert.deepEqual(p.hendt.statistikk, []);
});

test("Kunstneren: two players play together, as on one phone – a right guess is one more drawing guessed together, nobody gets points; giving up ends the drawing", async () => {
  const { r, tlf } = kunstRom(2);
  const [a, b] = tlf;
  const sp = () => somJson(r.tlf[0].S.spill);
  assert.equal(sp().samarbeid, true);
  a.def.hemmelig.sett(a.S);
  await a.trykk("n-start");
  inn(r, a);
  b.skriv("n-gjett", a.linje.sendt[0].o);
  inn(r, b);
  assert.deepEqual(sp().poeng, [0, 0]);
  assert.match(a.html, /Dere har klart 1 av 1 sammen/);
  b.def.hemmelig.sett(b.S);
  await b.trykk("n-start");
  inn(r, b);
  await b.trykk("n-opp");
  assert.deepEqual(b.linje.sendt.at(-1), { ute: 1 });
  inn(r, b);
  for (const p of tlf) assert.equal(p.S.skjerm, "n-slutt");
  assert.match(a.html, /Dere klarte 1 av 2/);
  likt(a, b);
});

test("Kunstneren: a reload in the middle of a drawing replays silently – the drawer is back on the board with the same clock, a guesser on the sheet with every stroke so far; a late phone sees the drawing as it is", async () => {
  const hemmelig = [{}, {}, {}];
  const { r, klokke, tlf, ny } = kunstRom(3, KUNST, { hemmelig });
  const [a, b] = tlf;
  a.def.hemmelig.sett(a.S);
  await a.trykk("n-start");
  inn(r, a);
  a.strek([300, 300, 360, 360, 420, 300]);
  inn(r, a);
  klokke.tick(700);
  if (a.linje.sendt.length > 2) inn(r, a);
  const slutt = a.K.lokal().slutt;
  klokke.tick(5000);
  const a2 = ny(0, hemmelig[0]);
  assert.equal(a2.S.skjerm, "n-tegn");
  assert.match(a2.html, /class="kunst-ark levende"/);
  assert.equal(a2.K.lokal().slutt, slutt, "the drawer's clock goes on where it was");
  const c2 = ny(2, hemmelig[2]);
  assert.equal(c2.S.skjerm, "n-tegn");
  assert.match(c2.html, /class="kunst-ark skue"/);
  assert.deepEqual(somJson(c2.S.spill.strek), somJson(b.S.spill.strek));
  assert.ok(c2.S.spill.strek.length > 0);
  for (const p of [a2, c2]) assert.deepEqual([p.hendt.lyd, p.hendt.si, p.hendt.konfetti, p.hendt.gaTil.length, p.linje.sendt.length], [0, 0, 0, 0, 0]);
  likt(a2, b);
  likt(c2, b);
  // The word card of a drawer who reloads before starting is the same word.
  const { r: r2, tlf: t2, ny: ny2 } = kunstRom(3, KUNST, { hemmelig: [{}, {}, {}] });
  const h = {};
  const d = ny2(0, h);
  d.trykk("n-bytt");
  const ord = kortOrd(d);
  assert.notEqual(ord, kortOrd(t2[0]), "«Bytt ord» gives another word");
  assert.equal(kortOrd(ny2(0, h)), ord, "and a reload keeps it");
  assert.equal(r2.logg.length, 0, "«Bytt ord» sends nothing");
});

test("Kunstneren: moves from a modified phone – any JSON, from any seat, in any phase – are ignored the same way on every phone and never throw; a move with one bad op is ignored whole", async () => {
  const { r, tlf } = kunstRom(3);
  const [a] = tlf;
  const K = a.K;
  const alle = () => [...tlf, ...r.tlf];
  const prov = (liste, hvem = [0, 1, 2, 7, -1]) => {
    const for_ = alle().map((p) => JSON.stringify(p.S.spill));
    for (const t of liste) for (const s of hvem) assert.doesNotThrow(() => r.trekk(s, t), JSON.stringify(t).slice(0, 80));
    alle().forEach((p, i) => assert.equal(JSON.stringify(p.S.spill), for_[i], `phone ${i}`));
  };
  const proto = JSON.parse('{"__proto__": {"start": 0, "o": "katt", "k": "dyr", "n": 1}}');
  const felles = [null, 0, "x", [], [1], {}, proto, { k: 0, j: 0, u: "abc", o: [K.kodStrek(0, 0, [1, 1])], m: { o: "katt", k: "dyr", n: 1 }, f: 1 }, { videre: 0 }, { g: 0 }, { $: "noe" }];
  // Getting ready: only the drawer's start, with a word that reads.
  prov([
    ...felles,
    { start: 0, o: {}, k: "dyr", n: 1 },
    { start: 0, o: "katt", k: "constructor", n: 1 },
    { start: 0, o: "katt", k: "dyr", n: 4 },
    { start: 0, o: "katt", k: "dyr", n: 1, l: "__proto__" },
    { start: 0, o: " \u0000 ", k: "", n: 1 },
    { start: 1, o: "katt", k: "dyr", n: 1 },
    { d: 0, i: 0, o: ["00AA"] },
    { g: 0, t: "katt" },
    { ute: 0 },
    { forbi: 1 },
  ]);
  prov([{ start: 0, o: "katt", k: "dyr", n: 1 }], [1, 2, 7]);
  prov([{ forbi: 0 }], [0]);
  r.trekk(0, { start: 0, o: "Katt", k: "dyr", n: 1, l: "nb" });
  r.trekk(0, { d: 0, i: 0, o: [K.kodStrek(0, 0, [10, 10, 20, 20])], a: 1 });
  const n = r.tlf[0].S.spill.nops;
  const bra = K.kodStrek(1, 1, [50, 50, 60, 70]);
  // Drawing: ops that do not read, points off the grid, the wrong place in the list – and a good op with a bad one.
  prov([
    ...felles,
    { d: 0, i: n + 1, o: ["."] },
    { d: 0, i: n - 1, o: ["."] },
    { d: 0, i: String(n), o: ["."] },
    { d: 0, i: n, o: [] },
    { d: 0, i: n, o: "." },
    { d: 0, i: n, o: [5] },
    { d: 0, i: n, o: ["+"] },
    { d: 0, i: n, o: ["00"] },
    { d: 0, i: n, o: ["00!!"] },
    { d: 0, i: n, o: ["90AA"] },
    { d: 0, i: n, o: [K.kodStrek(0, 0, [301, 10])] },
    { d: 0, i: n, o: [K.kodStrek(0, 0, [10, 401])] },
    { d: 0, i: n, o: [K.kodStrek(0, 0, [-1, 10])] },
    { d: 0, i: n, o: ["+" + K.kodStrek(0, 0, [400, 0]).slice(2)] },
    { d: 0, i: n, o: [bra, "nope"] },
    { d: 0, i: n, o: [bra, "+zz!"] },
    { d: 0, i: n, o: Array(301).fill(".") },
    { d: 0, i: n, o: ["0" + "0".repeat(801)] },
    { d: 0, i: n, o: [bra], a: 2 },
    { d: 1, i: n, o: [bra] },
    { g: 0, t: "hund" },
    { g: 0, t: 7 },
    { g: 1, t: "katt" },
    { ute: 1 },
    { ute: "0" },
    { start: 0, o: "katt", k: "dyr", n: 1 },
    { forbi: 0 },
  ]);
  prov([{ d: 0, i: n, o: [bra] }], [1, 2, 7]);
  prov([{ g: 0, t: "katt" }], [0, 7]);
  // A right guess, typed with control and direction signs: cleaned, then it counts.
  r.trekk(2, { g: 0, t: "‮ en KATT\u0000 " });
  assert.deepEqual(somJson(r.tlf[0].S.spill.poeng), [1, 0, 1]);

  // Hviskeleken: a part without its first, a mark that is not one, a start without a word, guesses before a drawing.
  const h = kunstRom(4, HVISK);
  const hp = h.tlf[0];
  const ok = hp.K.kodStrek(0, 0, [10, 10, 30, 40]);
  const proveH = (liste, hvem = [0, 1, 2, 3, 9]) => {
    const for_ = h.r.tlf.map((p) => JSON.stringify(p.S.spill));
    for (const t of liste) for (const s of hvem) assert.doesNotThrow(() => h.r.trekk(s, t));
    h.r.tlf.forEach((p, i) => assert.equal(JSON.stringify(p.S.spill), for_[i], `phone ${i}: ${JSON.stringify(liste).slice(0, 60)}`));
  };
  const m = { o: "katt", k: "dyr", n: 1 };
  proveH([
    null,
    { k: 0, j: 1, u: "abc", o: [ok] },
    { k: 0, j: 0, u: "ABC", o: [ok], m },
    { k: 0, j: 0, u: "abc", o: [ok] },
    { k: 0, j: 0, u: "abc", o: [ok], m: { o: "katt", e: 1 } },
    { k: 0, j: 0, u: "abc", o: [ok], m: { o: "katt", k: "zzz", n: 1 } },
    { k: 0, j: 0, u: "abc", o: [ok], m: { o: 5 } },
    { k: 0, j: 5, u: "abc", o: [ok], m },
    { k: 1, j: 0, u: "abc", o: [ok], m },
    { k: 0, j: 0, u: "abc", o: [ok], m, f: 2 },
    { k: 0, j: 0, u: "abc", o: ["+" + ok.slice(2)], m },
    { k: 0, j: 0, u: "abc", o: ["U"], m },
    { k: 0, j: 0, u: "abc", o: Array(11).fill(hp.K.kodStrek(0, 0, Array.from({ length: 400 }, (_, i) => (i * 7) % 290))), m },
    { k: 0, g: "katt" },
    { videre: 1 },
  ]);
  // A first part in; then parts that skip, or carry another mark, are ignored.
  h.r.trekk(0, { k: 0, j: 0, u: "abc", o: [ok], m });
  proveH([{ k: 0, j: 2, u: "abc", o: [ok] }, { k: 0, j: 1, u: "abd", o: [ok] }, { k: 0, j: 1, u: "abc", o: [ok], m }], [0]);
  h.r.trekk(0, { k: 0, j: 1, u: "abc", o: [ok], f: 1 });
  assert.equal(h.r.tlf[1].S.spill.kjeder[0].ledd[0].s.length, 2);
  proveH([{ k: 0, j: 0, u: "abe", o: [ok], m }], [0]);
});

test("Kunstneren: what the players type is cleaned when it is played, the same on every phone – a guess of at most 40 signs, in Hviskeleken 60 in a chain that starts from a sentence of one's own, which the setup allows", async () => {
  const O = { ...HVISK, egen: true };
  const { r, tlf } = kunstRom(4, O);
  const [a, b] = tlf;
  assert.equal(a.S.skjerm, "n-hskriv");
  a.skriv("n-setning", "  En elg\u0000 på‮ skøyter  ");
  assert.equal(a.S.skjerm, "n-htegn");
  assert.match(a.html, /En elg på skøyter/);
  // «Gi meg et ord i stedet»: a word card after all.
  b.trykk("n-hord");
  assert.equal(b.S.skjerm, "n-htegn");
  for (const p of tlf.slice(2)) p.skriv("n-setning", "x".repeat(80));
  for (const p of tlf) {
    p.strek([300, 300, 600, 600]);
    await p.trykk("n-hferdig");
    inn(r, p);
  }
  const kj = somJson(r.tlf[0].S.spill.kjeder);
  assert.deepEqual(kj[0].m, { o: "En elg på skøyter", egen: true });
  assert.equal(kj[1].m.egen, undefined);
  assert.equal(kj[2].m.o, "x".repeat(60));
  // B guesses A's chain (60 signs there), C guesses B's (a word card: 40).
  const lang = "y".repeat(90);
  b.skriv("n-gjett", lang);
  tlf[2].skriv("n-gjett", lang);
  inn(r, b);
  inn(r, tlf[2]);
  const etter = somJson(r.tlf[0].S.spill.kjeder);
  assert.equal(etter[0].ledd[1].g, "y".repeat(60));
  assert.equal(etter[1].ledd[1].g, "y".repeat(40));
  // And from a modified phone: cleaned when played, whatever was sent.
  r.trekk(3, { k: 1, g: "\u0000z".repeat(70) });
  assert.equal(somJson(r.tlf[0].S.spill.kjeder)[2].ledd[1].g, "z ".repeat(30).trim());
});

test("Kunstneren: the stroke format on the net – a long stroke is cut into ops of at most 800 signs that join where they were cut, more points on an open stroke go as «+» ops, and a finished Hviskeleken drawing of the most ink a phone allows fits in five moves under the room's 1 KB, also with a sentence of 60 emoji", () => {
  const { r, tlf } = kunstRom(4, { ...HVISK, egen: true });
  const K = tlf[0].K;
  const { STREK_MAKS, TREKK_MAKS, HMAKS, HBITER } = K.konst;
  let fro = 7;
  const tilf = () => ((fro = (fro * 1103515245 + 12345) % 2147483648) / 2147483648);
  const vandring = (n) => {
    const p = [150, 200];
    for (let i = 1; i < n; i++) p.push(Math.max(0, Math.min(300, p[2 * i - 2] + Math.round(tilf() * 40 - 20))), Math.max(0, Math.min(400, p[2 * i - 1] + Math.round(tilf() * 40 - 20))));
    return p;
  };
  const p = vandring(1500);
  const ops = K.delOpp(2, 1, p, STREK_MAKS);
  assert.ok(ops.length > 3);
  const deler = ops.map((op) => (assert.ok(op.length <= STREK_MAKS), K.lesStrek(op)));
  deler.slice(1).forEach((d, i) => assert.deepEqual(somJson(d.p.slice(0, 2)), somJson(deler[i].p.slice(-2)), "each piece starts where the last ended"));
  assert.deepEqual(somJson(deler.flatMap((d, i) => (i ? d.p.slice(2) : d.p))), p);
  // «+»: from the last point sent.
  const mer = K.fortsettOps([150, 200], p.slice(2));
  assert.ok(mer.every((op) => op[0] === "+" && op.length <= STREK_MAKS + 1) && mer.length > 1);
  const d = { strek: [], angret: [], apen: null };
  assert.ok(K.brukOps(d, [K.kodStrek(2, 1, [150, 200]), ...mer], 1));
  assert.deepEqual(somJson(K.lesStrek(d.strek[0]).p.map((v) => v / 3)), p, "(the boards draw in logical units: three to a grid step)");
  assert.equal(d.apen && d.apen.qp.length, p.length);
  // The most ink: strokes until the next would not fit.
  const tegning = [];
  let bytes = 0;
  for (;;) {
    const op = K.delOpp(0, 0, vandring(8 + Math.floor(tilf() * 30)), STREK_MAKS)[0];
    if (bytes + K.opBytes(op) > HMAKS) break;
    tegning.push(op);
    bytes += K.opBytes(op);
  }
  assert.ok(bytes > HMAKS - 100);
  const sp = r.tlf[0].S.spill;
  sp.k = 39; // (the longest step number there is)
  const { trekk } = K.lagOpplasting(sp, tegning, { o: "😀".repeat(60), e: 1 });
  sp.k = 0;
  assert.ok(trekk.length <= HBITER, `${trekk.length} moves`);
  for (const t of trekk) assert.ok(new TextEncoder().encode(JSON.stringify(t)).length <= TREKK_MAKS);
  // Played on every phone: the same segments as drawn (a cut adds none and loses none).
  const { trekk: ekte } = K.lagOpplasting(sp, tegning, { o: "En elg på ski", e: 1 });
  for (const t of ekte) r.trekk(0, t);
  const fikk = somJson(r.tlf[1].S.spill.kjeder[0].ledd[0].s);
  const segmenter = (liste) =>
    liste
      .flatMap((t) => {
        const s = K.lesStrek(t);
        const ut = [];
        for (let i = 2; i < s.p.length; i += 2) ut.push(`${s.f}${s.s}:${s.p[i - 2]},${s.p[i - 1]}-${s.p[i]},${s.p[i + 1]}`);
        return ut;
      })
      .sort();
  assert.deepEqual(segmenter(fikk.map((t) => K.kodStrek(...(({ f, s, p }) => [f, s, p.map((v) => v / 3)])(K.lesStrek(t))))), segmenter(tegning));
  assert.equal(somJson(r.tlf[1].S.spill.kjeder[0].m).o, "En elg på ski");
});

test("Kunstneren: the longest match fits the room's list of 2000 moves – by calculation for every number of players and setting, and played out with 20 phones in both ways of playing; a list that nears the end anyway ends the match gracefully", () => {
  const { MAKS_TEGNINGER, NETT_TAK, HBITER } = kunstRom(2).tlf[0].K.konst;
  assert.ok(NETT_TAK <= 1990);
  // Tegn og gjett: D drawings of at most K moves of strokes, a start and an end each; seats that leave.
  let verst = 0;
  for (let antall = 2; antall <= 20; antall++) {
    for (const runder of [1, 2, 3]) {
      const D = Math.min(runder, Math.max(1, Math.floor(MAKS_TEGNINGER / antall))) * antall;
      const K = Math.min(130, Math.floor(1880 / D) - 2);
      verst = Math.max(verst, D * (K + 2) + (antall - 1));
    }
  }
  assert.ok(verst < NETT_TAK, `Tegn og gjett: ${verst}`);
  // Hviskeleken: each chain alternates drawing and guess, so at most half its links (rounded up)
  // are drawings of HBITER moves; one «videre» per step; seats that leave.
  let vHvisk = 0;
  for (let N = 4; N <= 20; N++) {
    for (const lengde of [1, 2]) {
      const L = (N > 10 ? 1 : lengde) * N - (((N > 10 ? 1 : lengde) * N) % 2);
      vHvisk = Math.max(vHvisk, N * Math.ceil(L / 2) * HBITER + N * Math.floor(L / 2) + L + (N - 1));
    }
  }
  assert.ok(vHvisk < NETT_TAK, `Hviskeleken: ${vHvisk}`);
  assert.deepEqual([verst, vHvisk], [1899, 1239]);

  // Played: 20 phones, three rounds asked for, every drawing to its last allowed move.
  const r = rom("kunstneren", 20, { ...KUNST, runder: 3 });
  const sp = () => r.tlf[19].S.spill;
  assert.equal(sp().rekke.length, 20);
  const K = sp().K;
  for (let tur = 0; tur < 20; tur++) {
    const t = sp().rekke[tur];
    r.trekk(t, { start: tur, o: "katt", k: "dyr", n: 1 });
    for (let i = 0; i <= K; i++) r.trekk(t, { d: tur, i, o: [r.tlf[0].window.KunstnerenNett.kodStrek(0, 0, [i, i])] });
    assert.equal(sp().biter, K, "never more than K");
    if (tur === 19) for (let s = 0; s < 18; s++) r.borte(s);
    r.trekk(tur === 19 ? 18 : (t + 1) % 20, { g: tur, t: "katt" });
  }
  assert.ok(sp().ferdig && !sp().kuttet);
  assert.equal(r.logg.length - 20, 1898, "(the 20 moves over K are in the list too: the room logs what the rules ignore)");

  // Hviskeleken: 20 phones, every drawing as big as a phone allows.
  const h = rom("kunstneren", 20, HVISK);
  const hs = () => h.tlf[0].S.spill;
  const HK = h.tlf[0].window.KunstnerenNett;
  const stor = [];
  for (let i = 0, b = 0; ; i++) {
    const op = HK.delOpp(0, 0, Array.from({ length: 20 }, (_, k) => (k * 13 + i * 7) % 290), 800)[0];
    if ((b += HK.opBytes(op)) > HK.konst.HMAKS) break;
    stor.push(op);
  }
  let flest = 0;
  while (!hs().ferdig) {
    const k = hs().k;
    for (let s = 0; s < 20; s++) {
      const kj = hs().kjeder[(((s - k) % 20) + 20) % 20];
      const sist = kj.ledd[kj.ledd.length - 1];
      if (!sist || typeof sist.g === "string") {
        const { trekk } = HK.lagOpplasting(hs(), stor, kj.ledd.length ? null : { o: "katt", k: "dyr", n: 1 });
        flest = Math.max(flest, trekk.length);
        for (const t of trekk) h.trekk(s, t);
      } else h.trekk(s, { k, g: "en katt" });
    }
    if (k === 19) break;
  }
  assert.ok(hs().ferdig);
  assert.ok(flest > 3 && flest <= HBITER, `${flest}`);
  assert.ok(h.logg.length <= vHvisk, `${h.logg.length}`);

  // Near the end of the list (only a phone sending far too much gets there): the match ends.
  const q = kunstRom(3);
  for (let i = 0; i < NETT_TAK; i++) q.r.trekk(1, { junk: i });
  for (const p of q.tlf) assert.equal(p.S.skjerm, "n-klar");
  q.r.trekk(0, { start: 0, o: "katt", k: "dyr", n: 1 });
  for (const p of q.tlf) {
    assert.ok(p.S.spill.ferdig && p.S.spill.kuttet);
    assert.equal(p.S.skjerm, "n-slutt");
    assert.match(p.html, /Kampen ble for lang til å spilles videre på nett\./);
  }
});

// Kunstneren on the modelled network: the helpers kunstTelefon adds, for fartRom's phones.
function kunstFart(N, oppsett, slipp) {
  const opp = Array.from({ length: N }, (_, i) => 25 + ((i * 37) % 140));
  const ned = Array.from({ length: N }, (_, i) => 25 + ((i * 53) % 140));
  const f = fartRom("kunstneren", N, oppsett, { opp, ned, slipp });
  for (const p of f.tlf) {
    p.R.nedtelling = async () => true;
    p.K = p.window.KunstnerenNett;
    p.skriv = (navn, tekst) => p.def.skjema[navn](p.S, { querySelector: () => ({ value: tekst, focus() {}, blur() {} }) });
  }
  return f;
}
// The ink of a drawing: its segments (and dots), whatever strokes they were cut into.
function kunstBlekk(K, strek) {
  return strek
    .flatMap((t) => {
      const s = K.lesStrek(t);
      if (!s || s.tom) return ["C"];
      if (s.p.length === 2) return [`${s.f}${s.s}:${s.p[0]},${s.p[1]}`];
      const ut = [];
      for (let i = 2; i < s.p.length; i += 2) ut.push(`${s.f}${s.s}:${s.p[i - 2]},${s.p[i - 1]}-${s.p[i]},${s.p[i + 1]}`);
      return ut;
    })
    .sort();
}

test("Kunstneren: twenty phones finish a Hviskeleken drawing at the same moment, against a model of the room's rate limit – every part of every drawing lands once, no phone comes near 20 messages in 10 s, and a part the room dropped still lands", async () => {
  const N = 20;
  let slapp = 0;
  const f = kunstFart(N, HVISK, (i, m) => {
    if (i !== 7 || !m.t || m.t.j !== 1 || slapp) return true;
    slapp = 1;
    return false;
  });
  let fro = 3;
  const tilf = () => ((fro = (fro * 1103515245 + 12345) % 2147483648) / 2147483648);
  const tegnet = [];
  for (const p of f.tlf) {
    for (let s = 0; s < 40; s++) {
      const pkt = [];
      let x = 100 + tilf() * 700;
      let y = 100 + tilf() * 1000;
      for (let k = 0; k < 30; k++) pkt.push(Math.round((x += tilf() * 90 - 45)), Math.round((y += tilf() * 90 - 45)));
      p.K.ned(p.S, Math.max(0, Math.min(900, pkt[0])), Math.max(0, Math.min(1200, pkt[1])));
      p.K.flytt(p.S, pkt.slice(2).map((v, k) => Math.max(0, Math.min(k % 2 ? 1200 : 900, v))));
      p.K.opp(p.S);
    }
    tegnet.push(somJson(p.K.lokal().h.strek));
  }
  for (const p of f.tlf) await p.trykk("n-hferdig");
  for (let t = 0; t < 120000 && f.tlf.some((p) => p.S.spill.k === 0); t += 100) f.klokke.tick(100);
  for (const p of f.tlf) assert.equal(p.S.spill.k, 1, `seat ${p.meg}`);
  assert.equal(slapp, 1, "the room dropped one part …");
  const sp = somJson(f.tlf[0].S.spill);
  for (let j = 0; j < N; j++) {
    assert.deepEqual(kunstBlekk(f.tlf[0].K, sp.kjeder[j].ledd[0].s), kunstBlekk(f.tlf[0].K, tegnet[j]), `chain ${j}: … and every part landed, once`);
    assert.equal(f.logg.filter(([s, t]) => s === j && t.f === 1).length, 1);
  }
  assert.ok(f.logg.length <= N * 5);
  assert.ok(f.flest() <= 14, `${f.flest()} messages in 10 s`);
  for (const p of f.tlf) likt(p, f.tlf[0]);
});

test("Kunstneren: a drawer who draws without a pause, against the room's rate limit – the bits come at the drawer's pace and never above 14 in 10 s, every stroke lands; nineteen right guesses at the same moment: one counts, nobody sends again", async () => {
  const N = 20;
  const f = kunstFart(N, KUNST);
  const [a] = f.tlf;
  a.def.hemmelig.sett(a.S);
  await a.trykk("n-start");
  f.klokke.tick(1000);
  for (const p of f.tlf) assert.equal(p.S.skjerm, "n-tegn");
  const ord = f.sendt[0][0].t.o;
  // 30 s of drawing: a point every 50 ms, a new stroke every 2 s.
  let x = 100;
  let y = 100;
  for (let t = 0; t < 30000; t += 50) {
    if (t % 2000 === 0) {
      if (t) a.K.opp(a.S);
      x = 100 + ((t / 2000) * 53) % 700;
      y = 100 + ((t / 2000) * 97) % 1000;
      a.K.ned(a.S, x, y);
    } else a.K.flytt(a.S, [(x = (x + 7) % 900), (y = (y + 5) % 1200)]);
    f.klokke.tick(50);
  }
  a.K.opp(a.S);
  f.klokke.tick(5000);
  const tegning = somJson(f.tlf[9].S.spill.strek);
  assert.ok(tegning.length >= 15);
  assert.deepEqual(somJson(a.K.lokalTegning(a.S).strek), tegning, "everything drawn is on the others' sheets");
  assert.equal(f.tlf[9].S.spill.apen, null);
  const bits = f.sendt[0].filter((m) => m.t.d === 0);
  assert.ok(bits.length > 20 && bits.length < f.tlf[0].S.spill.K, `${bits.length} bits`);
  for (const m of bits) assert.ok(new TextEncoder().encode(JSON.stringify(m.t)).length <= 1000);
  assert.ok(f.flest() <= 14, `${f.flest()} messages in 10 s`);
  // Everyone else gets it at once.
  for (const p of f.tlf.slice(1)) p.skriv("n-gjett", ord);
  f.klokke.tick(20000);
  assert.equal(f.logg.filter(([, t]) => "g" in t).length, 1);
  for (const p of f.tlf.slice(1)) assert.equal(f.sendt[p.meg].filter((m) => "g" in m.t).length, 1, `seat ${p.meg}`);
  const sp = somJson(f.tlf[0].S.spill);
  assert.equal(sp.tur, 1);
  assert.equal(sp.poeng.reduce((x, y) => x + y), 2);
  for (const p of f.tlf) likt(p, f.tlf[0]);
});

test("Kunstneren: the categories have the same ids in nb, en and da – a phone checks a drawer's start move against its own list, so a room with mixed editions must agree", () => {
  const ider = (mappe) => JSON.parse(readFileSync(join(ROT, "rusj/spill/kunstneren", mappe, "ord.json"), "utf8")).kategorier.map((k) => k.id);
  const nb = ider("data");
  assert.ok(nb.length >= 5);
  assert.deepEqual(ider("data.en"), nb);
  assert.deepEqual(ider("data.da"), nb);
});

test("Kunstneren: nobody waits for ever – a drawer who never starts can be skipped after 45 s, a Hviskeleken drawing goes by itself when its time is up, and those who have delivered can go on without one who never does; that phone's late part is ignored and it joins the next step", async () => {
  const { r, klokke, tlf } = kunstRom(3);
  const [a, b] = tlf;
  klokke.tick(44000);
  assert.doesNotMatch(b.html, /data-h="n-forbi"/);
  b.trykk("n-forbi");
  assert.equal(b.linje.sendt.length, 0);
  klokke.tick(1000);
  assert.match(b.html, /Hopp over Spiller 1/);
  b.trykk("n-forbi");
  assert.deepEqual(b.linje.sendt, [{ forbi: 0 }]);
  inn(r, b);
  const sp = somJson(r.tlf[0].S.spill);
  assert.deepEqual([sp.tur, sp.historikk.length], [1, 0]);
  assert.match(b.html, /Din tur å tegne!/);
  assert.equal(a.def.hemmelig.innhold(a.S).html, "");

  const h = kunstRom(4, HVISK);
  const [p0, p1, p2, p3] = h.tlf;
  // The clock starts at the first stroke; 30 s later the drawing goes by itself.
  p0.strek([200, 200, 300, 300]);
  h.klokke.tick(29000);
  assert.equal(p0.linje.sendt.length, 0);
  h.klokke.tick(1000);
  assert.equal(p0.linje.sendt.length, 1);
  inn(h.r, p0);
  for (const p of [p2, p3]) {
    await p.trykk("n-hferdig"); // (an empty sheet, after «Send tomt»)
    inn(h.r, p);
  }
  assert.equal(h.r.tlf[0].S.spill.k, 0);
  assert.match(p2.html, /Venter på Spiller 2 …/);
  assert.doesNotMatch(p2.html, /data-h="n-videre"/);
  h.klokke.tick(59000);
  assert.doesNotMatch(p2.html, /data-h="n-videre"/, "(not before a minute: the drawing time and 30 s more)");
  h.klokke.tick(1000);
  assert.match(p2.html, /Gå videre uten Spiller 2/);
  p2.trykk("n-videre");
  assert.deepEqual(p2.linje.sendt.at(-1), { videre: 0 });
  inn(h.r, p2);
  assert.equal(h.r.tlf[0].S.spill.k, 1);
  // B was still drawing: B's part for step 0 is ignored, and B is on step 1 with the others.
  p1.strek([100, 100, 200, 200]);
  await p1.trykk("n-hferdig");
  assert.equal(p1.linje.sendt.length, 0, "nothing owed for a step that is over");
  h.r.trekk(1, { k: 0, j: 0, u: "late", o: [p1.K.kodStrek(0, 0, [1, 1])], m: { o: "katt", k: "dyr", n: 1 }, f: 1 });
  for (const p of [p0, p1, p2, p3]) likt(p, h.tlf[0]);
  assert.deepEqual(somJson(h.r.tlf[0].S.spill.kjeder.map((k) => k.ledd.length)), [1, 0, 1, 1]);
  assert.equal(p1.S.skjerm, "n-hgjett", "B guesses A's drawing …");
  assert.equal(p2.S.skjerm, "n-htegn", "… and C starts B's chain, which is still empty");
});

test("Kunstneren: Kunstnerkrav on the net – drawn from the match's seed, the same on every phone, never the first drawing and never two in a row; the drawer and the others see it", async () => {
  const { r, tlf } = kunstRom(6, { ...KUNST, krav: true, runder: 2 });
  const krav = somJson(r.tlf[0].S.spill.krav);
  for (const p of tlf) assert.deepEqual(somJson(p.S.spill.krav), krav);
  assert.equal(krav.length, 12);
  assert.equal(krav[0], -1);
  assert.ok(krav.some((k) => k >= 0));
  krav.forEach((k, i) => i && assert.ok(!(k >= 0 && krav[i - 1] >= 0)));
  const r2 = kunstRom(6, { ...KUNST, krav: true, runder: 2 }, { kamp: 2 });
  assert.notDeepEqual(somJson(r2.r.tlf[0].S.spill.rekke), somJson(r.tlf[0].S.spill.rekke), "the next match starts with the next seat");
  const tur = krav.findIndex((k) => k >= 0);
  // Play on to that drawing.
  for (let t = 0; t < tur; t++) r.trekk(1, { forbi: t });
  const tegner = tlf[r.tlf[0].S.spill.rekke[tur]];
  assert.match(tegner.html, /Kunstnerkrav/);
  assert.match(tlf[(tegner.meg + 1) % 6].html, /Kunstnerkrav/);
});

// ---------- «Førstemann til svaret» (rusj/kit/nettsvar.js): Bableren ----------

const BAB = { runder: 1, tid: 60, niva: "stigende", pakker: ["ord", "mat"] };
const KORT = (n) => ({ p: "ord", b: `Hell i kopp ter ${n}`, s: `Helikopter ${"abcdefghij"[n]}${"abcdefghij"[n]}${"abcdefghij"[n]}${"abcdefghij"[n]}`, h: "Flyr", n: 1 });
const RETT = (n) => KORT(n).s.toLowerCase();

test("Bableren online: a whole match – the first right answer gets 5, then 4, 3 and 2; wrong, late, doubled and foreign moves are ignored; everyone ready after the last card ends it", () => {
  const r = medSkjerm(rom("bableren", 5, BAB));
  const sp = () => r.tlf[0].S.spill;
  assert.deepEqual([sp().kort, sp().tid, sp().fase, sp().nr], [5, 45, "klar", -1]);
  r.trekk(0, { g: -1, t: "x" });
  r.trekk(0, { k: 1, c: KORT(1) }); // not the next card
  r.trekk(0, { k: 0, c: { b: 7 } }); // no card
  r.trekk(0, { k: 0, c: null });
  assert.equal(sp().fase, "klar");
  for (let n = 0; n < 5; n++) {
    r.trekk(n % 5, { k: n, c: KORT(n) });
    assert.deepEqual([sp().fase, sp().nr, sp().k.s], ["gjett", n, KORT(n).s]);
    r.trekk(1, { k: n + 1, c: KORT(n + 1) }); // the card is not over
    r.trekk(1, { g: n, t: "noe helt annet" });
    r.trekk(1, { g: n, t: KORT(n).b }); // the card typed off
    r.trekk(1, { g: n + 1, t: RETT(n) });
    r.trekk(1, { g: n, t: { a: 1 } });
    r.trekk(1, { klar: n });
    r.trekk(9, { g: n, t: RETT(n) }); // no such seat
    assert.deepEqual(somJson(sp().svar), {});
    for (const i of [2, 0, 4, 1]) r.trekk(i, { g: n, t: RETT(n) });
    r.trekk(2, { g: n, t: RETT(n) }); // twice
    r.trekk(2, { gi: n }); // has answered
    assert.equal(sp().fase, "gjett", "one is still thinking");
    r.trekk(3, { gi: n });
    assert.equal(sp().fase, "fasit");
    assert.equal(sp().logg.length, n + 1);
    assert.equal(sp().logg[n].forst, 2);
    r.trekk(3, { g: n, t: RETT(n) }); // too late
    r.trekk(3, { slutt: n }); // only after the last card
    for (const i of [0, 1, 2, 3]) r.trekk(i, { klar: n });
    if (n === 4) r.trekk(4, { klar: n });
  }
  assert.equal(sp().ferdig, true);
  assert.deepEqual(somJson(sp().poeng), [20, 10, 25, 0, 15]);
  assert.equal(r.tlf[0].def.nett.skjerm(r.tlf[0].S), "ns-slutt");
  for (const p of r.tlf) likt(r.tlf[0], p);
  likt(r.tlf[0], r.sen(3));
});

test("Bableren online: the answer is on no screen before that phone is done with the card, and what comes from another phone is text", () => {
  const r = rom("bableren", 3, BAB);
  const html = (i) => r.tlf[i].def.skjermer[r.tlf[i].def.nett.skjerm(r.tlf[i].S)].vis(r.tlf[i].S);
  r.trekk(0, { k: 0, c: { ...KORT(0), h: "<img src=x onerror=1>", b: "<script> x </script>" } });
  for (const i of [0, 1, 2]) assert.doesNotMatch(html(i), /Helikopter/i);
  r.trekk(1, { g: 0, t: RETT(0) });
  assert.match(html(1), /Helikopter/);
  assert.match(html(1), /Du var først!/);
  for (const i of [0, 2]) assert.doesNotMatch(html(i), /Helikopter/i);
  r.trekk(0, { gi: 0 });
  r.trekk(2, { ut: 0 });
  for (const i of [0, 1, 2]) {
    assert.match(html(i), /Helikopter/);
    assert.doesNotMatch(html(i), /<script>|<img src/);
  }
});

test("Bableren online: a seat that leaves is never waited for – while thinking and on the answer; with one left the match is over", () => {
  const r = medSkjerm(rom("bableren", 4, BAB));
  const sp = () => r.tlf[0].S.spill;
  r.trekk(0, { k: 0, c: KORT(0) });
  r.trekk(0, { g: 0, t: RETT(0) });
  r.trekk(1, { gi: 0 });
  r.trekk(2, { gi: 0 });
  assert.equal(sp().fase, "gjett");
  r.borte(3);
  assert.equal(sp().fase, "fasit");
  r.trekk(3, { klar: 0 });
  assert.deepEqual(somJson(sp().klare), [], "a seat that left plays no more");
  r.borte(2);
  assert.equal(sp().ferdig, false);
  r.borte(1);
  assert.equal(sp().ferdig, true);
  for (const p of r.tlf) likt(r.tlf[0], p);
});

test("Bableren online: the setup from the room is checked, the adult pack never comes in, and the cards rise from easy to very hard with none twice", () => {
  const vert = telefon("bableren", 0, { antall: 2 });
  vert.S.oppsett.pakker = ["ord", "voksen"];
  const o = somJson(vert.def.nett.oppsett(vert.S));
  assert.deepEqual(o.pakker, ["ord"]);
  assert.equal(o.sprak, "nb");
  assert.match(vert.def.nett.oppsettTekst(o), /^10 kort · 60 s per kort · Stigende · uten 18\+-pakken$/);
  assert.ok(JSON.stringify(vert.def.nett.oppsett(Object.assign(vert.S, { oppsett: vert.def.tilstand().oppsett }))).length < 400);
  for (const rart of [null, {}, { runder: 99, tid: "x", niva: 4, pakker: "ord" }, { pakker: ["voksen", 7, null] }]) {
    const sp = rom("bableren", 2, rart).tlf[0].S.spill;
    assert.ok(sp.kort >= 5 && sp.kort <= 25 && [45, 60, 90].includes(sp.tid) && sp.pakker.length === 8 && !sp.pakker.includes("voksen"), JSON.stringify(sp));
  }
  // The phones pick the cards themselves: a whole match played by its timers.
  const alt = { runder: 5, tid: 60, niva: "stigende", pakker: ["ord", "mat", "uttrykk", "voksen"] };
  const r = rom("bableren", 2, alt);
  const a = stemTelefon("bableren", r, 0, { antall: 2, oppsett: alt });
  const nivaer = [];
  const svar = new Set();
  for (let n = 0; n < 25; n++) {
    a.klokke.tick(20000);
    const t = a.linje.sendt.at(-1);
    assert.equal(t.k, n, `card ${n}: ${JSON.stringify(t)}`);
    assert.ok(["ord", "mat", "uttrykk"].includes(t.c.p), t.c.p);
    r.trekk(0, t);
    nivaer.push(t.c.n);
    svar.add(t.c.s);
    r.trekk(1, { gi: n });
    a.trykk("ns-gi");
    assert.deepEqual(a.linje.sendt.at(-1), { gi: n });
    r.trekk(0, { gi: n });
    assert.equal(a.S.skjerm, "ns-fasit");
  }
  assert.equal(svar.size, 25);
  assert.deepEqual(nivaer, nivaer.slice().sort());
  assert.deepEqual([nivaer[0], nivaer[24]], [1, 4]);
  a.klokke.tick(20000);
  assert.deepEqual(a.linje.sendt.at(-1), { slutt: 24 });
  r.trekk(0, { slutt: 24 });
  assert.equal(a.S.skjerm, "ns-slutt");
});

test("Bableren online: a right answer is owed until it is in the list – beaten to its place, a dead line, a reload; a wrong one never leaves the phone; the time out is sent by the first seat, and by the next one when that phone sleeps", () => {
  const O = { antall: 3, oppsett: BAB };
  const r = rom("bableren", 3, BAB);
  const lager = { v: undefined };
  const a = stemTelefon("bableren", r, 0, O);
  const b = stemTelefon("bableren", r, 1, { ...O, hemmelig: lager });
  r.trekk(2, { k: 0, c: KORT(0) });
  assert.equal(b.S.skjerm, "ns-kort");
  const skriv = (p, tekst) => {
    const for_ = p.R.$;
    p.R.$ = (s) => (s === "#ns-felt" ? { value: tekst, focus() {}, select() {} } : null);
    p.def.felt["ns-felt"](p.S, { value: tekst });
    p.def.skjema["ns-svar"](p.S);
    p.R.$ = for_;
  };
  const sendt = b.linje.sendt.length;
  skriv(b, "en potet");
  skriv(b, KORT(0).b);
  assert.equal(b.linje.sendt.length, sendt, "a wrong answer went to the room");
  // The line is down when B has it: owed, and sent when it is back.
  b.linje.oppe = false;
  skriv(b, RETT(0));
  assert.equal(b.linje.sendt.length, sendt);
  assert.match(b.html, /Sender svaret ditt/);
  b.linje.oppe = true;
  b.etter();
  assert.deepEqual(b.linje.sendt.at(-1), { g: 0, t: RETT(0) });
  // C was first in the list: B's move is turned down and goes again.
  r.trekk(2, { g: 0, t: RETT(0) });
  assert.equal(b.linje.sendt.length, sendt + 2);
  // … and after a reload before it got through (the phone's own store) too.
  const b2 = stemTelefon("bableren", r, 1, { ...O, hemmelig: lager });
  assert.deepEqual(b2.linje.sendt.at(-1), { g: 0, t: RETT(0) });
  r.trekk(1, { g: 0, t: RETT(0) });
  assert.deepEqual(somJson(a.S.spill.poeng), [0, 4, 5]);
  assert.equal(a.S.skjerm, "ns-kort", "A is still thinking");
  // A does nothing: its own clock ends the card, a little after the 45 s, not before.
  const for_ = a.linje.sendt.length;
  a.klokke.tick(45500);
  assert.equal(a.linje.sendt.length, for_);
  assert.match(a.html, /Tiden er ute!/);
  a.klokke.tick(1500);
  assert.deepEqual(a.linje.sendt.at(-1), { ut: 0 });
  // A's phone sleeps (nothing comes): B's sends the same a little later.
  b2.klokke.tick(47000);
  assert.notDeepEqual(b2.linje.sendt.at(-1), { ut: 0 });
  b2.klokke.tick(2000);
  assert.deepEqual(b2.linje.sendt.at(-1), { ut: 0 });
  r.trekk(1, { ut: 0 });
  r.trekk(0, { ut: 0 }); // and A's copy changes nothing
  assert.equal(a.S.spill.fase, "fasit");
  // All ready: the next card comes at once, from the first seat.
  a.trykk("ns-klar");
  assert.deepEqual(a.linje.sendt.at(-1), { klar: 0 });
  for (const i of [0, 1, 2]) r.trekk(i, { klar: 0 });
  a.klokke.tick(50);
  assert.equal(a.linje.sendt.at(-1).k, 1);
});

test("the answer checker: small slips are fine, the card typed off is not, and every card in nb, en and da can be answered", () => {
  const { R } = telefon("bableren", 0, { antall: 2 });
  const { sjekk } = R.nettSvar;
  for (const [g, s, l, ut] of [
    ["et helikoptr", "Helikopter", "nb", "riktig"],
    ["HELI KOPTER!", "Helikopter", "nb", "riktig"],
    ["kua staar i fjoset", "Kua står i fjøset", "nb", "riktig"],
    ["hund", "Hånd", "nb", "nesten"],
    ["potet", "Helikopter", "nb", "feil"],
    ["shes in charge", "She's in charge", "en", "riktig"],
    ["   ", "Pil", "nb", "feil"],
    ["🦊", "Pil", "nb", "feil"],
  ])
    assert.equal(sjekk(g, s, l), ut, `«${g}» for «${s}»`);
  for (const [l, mappe] of [["nb", "data"], ["en", "data.en"], ["da", "data.da"]])
    for (const p of JSON.parse(readFileSync(join(ROT, "rusj/spill/bableren", mappe, "kort.json"), "utf8")).pakker)
      for (const k of p.kort) {
        assert.equal(sjekk(k.s, k.s, l, { kort: k.b }), "riktig", k.s);
        assert.equal(sjekk(k.b, k.s, l, { kort: k.b }), "kortet", k.b);
        const uten = k.s.slice(0, 3) + k.s.slice(4);
        const bare = (x) => R.nettSvar.normaliser(x).replace(/ /g, "");
        if (bare(k.s).length > 5 && bare(uten) !== bare(k.b)) assert.equal(sjekk(uten, k.s, l, { kort: k.b }), "riktig", `«${uten}» for «${k.s}»`);
      }
});

test("Smilefjeset, Sfinksen and Globetrotteren online: every card a phone can deal is read the same by the others, can be answered, never shows its answer early, and fits in a move", () => {
  for (const [id, oppsett] of [["smilefjeset", {}], ["sfinksen", {}], ["globetrotteren", { modus: "flagg" }], ["globetrotteren", {}]])
    for (const sprak of [undefined, "en", "da"]) {
      const valg = { antall: 2, sprak };
      const p = telefon(id, 0, valg);
      const r = rom(id, 2, { ...oppsett, sprak: sprak || "nb" }, 7, 1, { sprak });
      const [a, b] = r.tlf;
      // The game's own deal, through the phone that sends it.
      const O = { antall: 2, oppsett: { ...oppsett, sprak: "nb" } };
      if (!sprak) {
        const q = rom(id, 2, O.oppsett);
        const x = stemTelefon(id, q, 0, O);
        const y = stemTelefon(id, q, 1, O);
        const sett = new Set();
        for (let n = 0; n < x.S.spill.kort; n++) {
          x.klokke.tick(20000);
          const t = x.linje.sendt.at(-1);
          assert.equal(t.k, n, `${id} card ${n}`);
          assert.ok(new TextEncoder().encode(JSON.stringify(t)).length < 1024, `${id}: too big for a move`);
          q.trekk(0, t);
          const k = y.S.spill.k;
          assert.ok(k && k.s, `${id}: ${JSON.stringify(t)} was not read`);
          assert.deepEqual(somJson(k), somJson(t.c), `${id}: changed on the way`);
          sett.add(k.s);
          const uten = (html) => html.replace(/<(form|ul)[\s\S]*$/, "");
          if (id !== "sfinksen") assert.ok(!uten(y.html).includes(k.s), `${id}: «${k.s}» shows early`);
          q.trekk(1, { g: n, t: k.s.toUpperCase() });
          assert.equal(x.S.spill.svar[1].p, 5, `${id}: «${k.s}» was not accepted`);
          q.trekk(0, { gi: n });
        }
        assert.equal(sett.size, x.S.spill.kort, `${id}: a card came twice`);
      }
      likt(a, b);
      assert.ok(p.def.nett.oppsettTekst(p.def.nett.oppsett(p.S)).length > 5);
    }
});

test("Sfinksen online: only riddles whose answer can be typed; a number is a number («tolv» is 12, 35 is never nearly 36), and yes or no is never asked for", () => {
  const { R, window } = telefon("sfinksen", 0, { antall: 2 });
  const { kanSkrives } = window.RusjSfinks;
  for (const s of ["Et grantre", "9", "Tolv", "20 kilometer", "En hard nøtt", "Dag 29"]) assert.ok(kanSkrives(s), s);
  for (const s of ["Ja", "Nei", "S", "Slipp ut litt luft av dekkene", "Det går ikke", "No"]) assert.ok(!kanSkrives(s), s);
  const tall = (g, s, l = "nb") => R.nettSvar.sjekk(g, s, l, { tall: true });
  assert.deepEqual([tall("12", "Tolv"), tall("tolv", "12"), tall("20 km", "20 kilometer"), tall("35", "36"), tall("80 grader", "90 grader"), tall("twelve", "Twelve", "en"), tall("grantrær", "Et grantre"), tall("3", "Et tre")], ["riktig", "riktig", "riktig", "feil", "feil", "riktig", "nesten", "feil"]);
  for (const mappe of ["data", "data.en", "data.da"]) {
    const alle = JSON.parse(readFileSync(join(ROT, "rusj/spill/sfinksen", mappe, "gater.json"), "utf8")).pakker.map((p) => p.kort.filter((k) => kanSkrives(k.a)).length);
    assert.ok(alle.every((n) => n >= 25), `${mappe}: ${alle}`);
    // Other answers that count ("x"): texts that would fit in a move, never the answer once more.
    const l = { data: "nb", "data.en": "en", "data.da": "da" }[mappe];
    for (const p of JSON.parse(readFileSync(join(ROT, "rusj/spill/sfinksen", mappe, "gater.json"), "utf8")).pakker)
      for (const k of p.kort)
        if (k.x) {
          assert.ok(kanSkrives(k.a), `${k.a}: has other answers, but is never asked online`);
          assert.ok(k.x.length <= 14 && k.x.every((x) => x === x.trim() && x && x.length <= 40), JSON.stringify(k));
          assert.ok(new TextEncoder().encode(JSON.stringify({ k: 9, c: { p: p.id, q: k.s, s: k.a, f: k.f || "", x: k.x } })).length < 1024, `${k.s}: too big`);
          for (const x of k.x) assert.equal(R.nettSvar.sjekk(x, x, l, { tall: true }), "riktig", x);
        }
  }
});

test("Smilefjeset online: the other phones read every riddle in nb, en and da, joined emojis and all", () => {
  const { def } = telefon("smilefjeset", 0, { antall: 2 });
  for (const mappe of ["data", "data.en", "data.da"])
    for (const p of JSON.parse(readFileSync(join(ROT, "rusj/spill/smilefjeset", mappe, "gater.json"), "utf8")).pakker)
      for (const k of p.kort) {
        const S = {};
        def.nett.start(S, { oppsett: {}, antall: 2 });
        def.nett.trekk(S, { k: 0, c: { p: p.id, e: k.e, s: k.s } }, 0, { n: 0, gjenspill: true });
        assert.deepEqual(somJson(S.spill.k), { p: p.id, e: k.e, s: k.s });
      }
});

test("Globetrotteren online: a page without a country (an older copy) still follows the match", () => {
  const r = medSkjerm(rom("globetrotteren", 2, { modus: "flagg" }));
  r.trekk(0, { k: 0, c: { id: "QQQ", m: "flagg", s: "Nyland", x: [] } });
  assert.equal(r.tlf[1].S.spill.nr, 0);
  r.trekk(1, { g: 0, t: "nyland" });
  r.trekk(0, { gi: 0 });
  assert.equal(r.tlf[1].S.spill.fase, "fasit");
});

test("Globetrotteren online: two flags nobody can tell apart – the other country counts too, for flags only, and the answer says so", () => {
  for (const [mappe, sprak] of [["data", undefined], ["data.en", "en"], ["data.da", "da"]]) {
    const land = JSON.parse(readFileSync(join(ROT, "rusj/spill/globetrotteren", mappe, "land.json"), "utf8")).land;
    for (const [id, annet] of [["TCD", "ROU"], ["IDN", "MCO"], ["NLD", "LUX"]]) {
      const O = { antall: 2, sprak, oppsett: { modus: "flagg" } };
      const { def } = telefon("globetrotteren", 0, O);
      const les = (c) => {
        const S = {};
        def.nett.start(S, { oppsett: O.oppsett, antall: 2 });
        def.nett.trekk(S, { k: 0, c }, 0, { n: 0, gjenspill: true });
        def.nett.trekk(S, { g: 0, t: land[annet][0] }, 1, { n: 1, gjenspill: true });
        return !!S.spill.svar[1];
      };
      assert.ok(les({ id, m: "flagg", s: land[id][0], x: land[annet].slice(0, 1) }), `${mappe}: ${annet} for ${id}`);
      assert.ok(!les({ id, m: "flagg", s: land[id][0], x: [] }), "the names travel with the card");
    }
  }
  // The deal itself: every twin flag carries the other one's name, an outline never does.
  const TV = { TCD: "Romania", ROU: "Tsjad", IDN: "Monaco", MCO: "Indonesia", NLD: "Luxembourg", LUX: "Nederland" };
  const sett = new Set();
  for (const modus of ["flagg", "omriss"])
    for (let runde = 0; runde < 60; runde++) {
      const O = { antall: 2, oppsett: { modus, sprak: "nb" } };
      const q = rom("globetrotteren", 2, O.oppsett);
      const x = stemTelefon("globetrotteren", q, 0, O);
      for (let n = 0; n < x.S.spill.kort; n++) {
        x.klokke.tick(20000);
        const { k, c } = x.linje.sendt.at(-1);
        assert.equal(k, n);
        assert.ok(c.x.length <= 4);
        if (TV[c.id]) assert.equal(c.x.includes(TV[c.id]), modus === "flagg", `${c.id} (${modus})`);
        if (TV[c.id] && modus === "flagg") sett.add(c.id);
        q.trekk(0, x.linje.sendt.at(-1));
        q.trekk(0, { gi: n });
        q.trekk(1, { gi: n });
      }
    }
  assert.ok(sett.size >= 3, `twins dealt: ${[...sett]}`);
});

test("«first to the answer»: another card's answer is never taken for a slip – «Gambia» for «Zambia» stays on the phone", () => {
  const O = { antall: 2, oppsett: { modus: "flagg" } };
  const r = rom("globetrotteren", 2, O.oppsett);
  const a = stemTelefon("globetrotteren", r, 0, O);
  r.trekk(1, { k: 0, c: { id: "ZMB", m: "flagg", s: "Zambia", x: [] } });
  const skriv = (tekst) => {
    const for_ = a.R.$;
    a.R.$ = (s) => (s === "#ns-felt" ? { value: tekst, focus() {}, select() {} } : null);
    a.def.skjema["ns-svar"](a.S);
    a.R.$ = for_;
  };
  const n = a.linje.sendt.length;
  skriv("Gambia");
  assert.equal(a.linje.sendt.length, n);
  skriv("Sambia");
  assert.deepEqual(a.linje.sendt.at(-1), { g: 0, t: "Sambia" });
});

test("«first to the answer»: twelve phones answer at the same moment on every card and tap «Neste kort» at once, against a model of the room's rate limit – every answer lands once, the match is played to the end, and no phone comes near 20 messages in 10 s", () => {
  const N = 12;
  const opp = Array.from({ length: N }, (_, i) => 25 + ((i * 37) % 140));
  const ned = Array.from({ length: N }, (_, i) => 25 + ((i * 53) % 140));
  for (const slippes of [[], [3, 17, 40]]) {
    let nr = 0;
    const m = fartRom("bableren", N, BAB, { opp, ned, slipp: () => !slippes.includes(++nr) });
    const sp = () => m.tlf[0].S.spill;
    const vent = (ok, hva) => {
      for (let i = 0; i < 600 && !ok(); i++) m.klokke.tick(50);
      assert.ok(ok(), `${hva}: card ${sp().nr}, ${sp().fase}`);
    };
    for (let n = 0; n < 5; n++) {
      vent(() => m.tlf.every((p) => p.S.spill.nr === n && p.S.skjerm === "ns-kort"), "the card comes");
      m.klokke.tick(2500); // (nobody answers or reads faster than this)
      for (const p of m.tlf) {
        const for_ = p.R.$;
        p.R.$ = (s) => (s === "#ns-felt" ? { value: p.S.spill.k.s, focus() {}, select() {} } : null);
        p.def.skjema["ns-svar"](p.S);
        p.R.$ = for_;
      }
      vent(() => m.tlf.every((p) => p.S.skjerm === "ns-fasit" || p.S.skjerm === "ns-slutt"), "everyone's answer is in");
      assert.equal(sp().logg[n].riktige, N);
      m.klokke.tick(2500);
      for (const p of m.tlf) if (p.S.skjerm === "ns-fasit") p.trykk("ns-klar");
    }
    vent(() => m.tlf.every((p) => p.S.skjerm === "ns-slutt"), "the results");
    assert.equal(sp().poeng.reduce((a, x) => a + x, 0), 5 * (5 + 4 + 3 + 2 * (N - 3)));
    for (const p of m.tlf) likt(p, m.tlf[0]);
    assert.equal(m.hendt.fort, slippes.length);
    assert.ok(m.flest() <= 15, `${m.flest()} messages from one phone in 10 s`);
  }
});
