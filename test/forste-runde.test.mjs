// «ferdig» in the anonymous numbers means: the first round of a started game was played to its end.
// Panna, Spionen and Kassetten count it once per started game – when the first round has its
// result, never after a later round, never on the final screen and never after a reload – and the
// kit keeps what belongs to the real end of a match (the coffee sheet's counter) at the real end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { nettleser } from "../statistikk/test/falsk-nettleser.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const les = (sti) => readFileSync(join(ROT, sti), "utf8");
const KIT = les("rusj/kit/rusj.js");

// A game on a page in node:vm: the kit and the game's own script, with a stand-in for the page.
// `lager` is the phone's storage: pass the same Map again to load the page anew («reload»).
// Returns { R, def, S, sendt } – def is what the game gave Rusj.start, sendt every event name the
// game handed to the sender on the page (window.RusjStat, rusj/kit/stat.js).
function side(id, lager = new Map(), { kaffe = "" } = {}) {
  const spill = JSON.parse(les(`rusj/spill/${id}/spill.json`));
  const data = {};
  for (const fil of readdirSync(join(ROT, `rusj/spill/${id}/data`))) if (fil.endsWith(".json")) data[fil.replace(/\.json$/, "")] = JSON.parse(les(`rusj/spill/${id}/data/${fil}`));
  const sendt = [];
  const location = { protocol: "https:", origin: "https://rusj.no", pathname: `/${id}/`, hash: "", search: "" };
  const klasser = { add() {}, remove() {}, toggle() {}, contains: () => false };
  const window = {
    RUSJ_SPILL: { id, navn: spill.navn },
    RUSJ_DATA: data,
    RusjGjengen: { svg: () => "<svg></svg>", logo: () => "<svg></svg>", alle: [id] },
    RusjStat: { hendelse: (navn) => sendt.push(navn) },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    location,
  };
  window.self = window;
  window.top = window;
  const document = {
    addEventListener() {},
    removeEventListener() {},
    documentElement: { setAttribute() {}, removeAttribute() {}, classList: klasser, dataset: kaffe ? { kaffe } : {}, style: { setProperty() {} } },
    body: { classList: klasser },
    querySelector: () => null,
    querySelectorAll: () => [],
    hidden: false,
  };
  const kontekst = {
    window,
    document,
    localStorage: { getItem: (k) => (lager.has(k) ? lager.get(k) : null), setItem: (k, v) => lager.set(k, String(v)), removeItem: (k) => lager.delete(k) },
    navigator: { onLine: true, userAgent: "" },
    screen: {},
    crypto: globalThis.crypto,
    TextEncoder,
    location,
    history: { pushState() {}, replaceState() {}, state: null },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    performance,
  };
  vm.createContext(kontekst);
  vm.runInContext(KIT, kontekst, { filename: "rusj.js" });
  const R = window.Rusj;
  let def = null;
  R.start = (d) => (def = d);
  // (Drawing, moving between screens, sheets and sounds are the page's: stood in for here. A move
  // to a new screen saves the game, as in the kit.)
  const NOKKEL = `rusj.${id}.v1`;
  const lagre = () => lager.set(NOKKEL, JSON.stringify(R.S));
  const stille = new Proxy({}, { get: () => () => {} });
  Object.assign(R, {
    vis: lagre,
    lagre,
    gaTil(navn) {
      R.S.skjerm = navn;
      const sk = def.skjermer[navn];
      if (sk && sk.inn) sk.inn(R.S);
      lagre();
    },
    toast() {},
    si() {},
    ark() {},
    lukkArk() {},
    konfetti() {},
    vibrer() {},
    holdVaken() {},
    slippVaken() {},
    lyd: stille,
    bekreft: async () => true,
    bekreftNytt: async () => true,
    kveld: { registrer() {}, les: () => null },
  });
  vm.runInContext(les(`rusj/spill/${id}/spill.js`), kontekst, { filename: `${id}/spill.js` });
  const lagret = lager.has(NOKKEL) ? JSON.parse(lager.get(NOKKEL)) : null;
  const S = Object.assign({ skjerm: "hjem" }, def.tilstand(), lagret || {});
  def.lastet(S);
  R.S = S;
  R.app = def;
  return { R, def, S, sendt, lager };
}
const ferdig = (sendt) => sendt.filter((n) => n === "ferdig").length;
// Lets the promises of an action (a confirmation, a permission) run.
const pust = () => new Promise((r) => setTimeout(r, 0));

// ---------- The kit ----------

test("kit: «ferdig» mid-game is counted without the end-of-match side effect; «slutt» has only the side effect", () => {
  const { R, sendt, lager } = side("panna", new Map(), { kaffe: "https://eksempel.test/kaffe" });
  const kaffe = () => JSON.parse(lager.get("rusj.kaffe") || "{}").ferdig || 0;
  R.statistikk("ferdig", { runder: 1 }, { underveis: true });
  assert.deepEqual(sendt, ["ferdig"]);
  assert.equal(kaffe(), 0, "the coffee counter is not touched in the middle of a match");
  R.statistikk("slutt", { runder: 3 });
  assert.equal(kaffe(), 1, "the real end of the match counts towards the coffee sheet");
  // A game of one round still says "ferdig" at its end, exactly as before.
  R.statistikk("ferdig", { runder: 1 });
  assert.equal(kaffe(), 2);
  assert.equal(ferdig(sendt), 2);
  // "slutt" is not an event the sender on the page lets through: it never leaves the phone.
  const n = nettleser({ url: "https://rusj.no/panna/" });
  for (const h of ["start", "ferdig", "slutt", "runde"]) n.stat.hendelse(h);
  n.fram(1500);
  assert.deepEqual(n.nokler().filter((k) => /panna/.test(k)), ["side.panna", "start.panna", "ferdig.panna"]);
});

// ---------- Panna ----------

// Plays one turn: «Start runden», one word answered, and the round ended.
async function pannaRunde({ def, S }) {
  def.handlinger.kjor(null, null, S);
  await pust();
  assert.ok(S.spill.runde, "the round has started");
  S.spill.runde.fase = "spill";
  S.spill.runde.ord.push({ n: 0, ok: true });
  def.handlinger["avslutt-runde"](null, null, S);
  assert.equal(S.skjerm, "resultat");
}

test("panna: one «ferdig» when the first round has its result – not after round two, the final screen or a reload", async () => {
  const lager = new Map();
  let p = side("panna", lager);
  p.S.antall = 2;
  p.S.oppsett.vipp = false;
  p.S.oppsett.runder = 1;
  p.def.handlinger.start(null, null, p.S);
  assert.deepEqual(p.sendt, ["start"]);
  await pannaRunde(p);
  assert.equal(ferdig(p.sendt), 1, "the first round is over: counted");
  assert.equal(p.S.spill.talt, true);
  assert.equal(JSON.parse(lager.get("rusj.panna.v1")).spill.talt, true, "the flag is saved with the game");

  // A reload before round two, and «Fortsett»: nothing new.
  p = side("panna", lager);
  assert.equal(p.S.spill.historikk.length, 1);
  p.def.handlinger.neste(null, null, p.S);
  assert.equal(p.S.skjerm, "klar");
  await pannaRunde(p);
  assert.equal(p.S.spill.historikk.length, 2);
  assert.equal(ferdig(p.sendt), 0, "round two is never counted");

  // The final screen (two players × one round): the match ends, «ferdig» is not sent again.
  p.def.handlinger.neste(null, null, p.S);
  assert.equal(p.S.skjerm, "slutt");
  assert.equal(p.S.spill.ferdig, true);
  assert.deepEqual(p.sendt.filter((n) => n === "ferdig" || n === "slutt"), ["slutt"]);
  p = side("panna", lager);
  if (p.def.skjermer.slutt.inn) p.def.skjermer.slutt.inn(p.S);
  assert.deepEqual(p.sendt, [], "the final screen after a reload says nothing");
});

test("panna: a reload while «Tiden er ute» shows counts the first round once, and round two not at all", async () => {
  const lager = new Map();
  let p = side("panna", lager);
  p.S.oppsett.vipp = false;
  p.def.handlinger.start(null, null, p.S);
  p.def.handlinger.kjor(null, null, p.S);
  await pust();
  Object.assign(p.S.spill.runde, { fase: "slutt", ord: [{ n: 0, ok: true }, { n: 1, ok: false }] });
  p.R.lagre();
  p = side("panna", lager); // the page loads again: the round is recorded on the way in
  assert.equal(p.S.spill.historikk.length, 1);
  assert.equal(ferdig(p.sendt), 1);
  p.R.lagre();
  p = side("panna", lager);
  assert.equal(ferdig(p.sendt), 0, "loading the same game again counts nothing");
  // Round two is cut off by a reload in the same way: recorded, not counted.
  p.def.handlinger.neste(null, null, p.S);
  p.def.handlinger.kjor(null, null, p.S);
  await pust();
  Object.assign(p.S.spill.runde, { fase: "slutt", ord: [{ n: 2, ok: true }] });
  p.R.lagre();
  p = side("panna", lager);
  assert.equal(p.S.spill.historikk.length, 2);
  assert.equal(ferdig(p.sendt), 0);
});

test("panna: a game saved before this change, already past its first round, is not counted afterwards", async () => {
  const lager = new Map();
  let p = side("panna", lager);
  p.S.oppsett.vipp = false;
  p.def.handlinger.start(null, null, p.S);
  await pannaRunde(p);
  const gammelt = JSON.parse(lager.get("rusj.panna.v1"));
  delete gammelt.spill.talt;
  lager.set("rusj.panna.v1", JSON.stringify(gammelt));
  p = side("panna", lager);
  p.def.handlinger.neste(null, null, p.S);
  await pannaRunde(p);
  assert.equal(ferdig(p.sendt), 0);
});

// ---------- Kassetten ----------

// One turn up to its verdict (the recordings themselves need a microphone: the steps are set here).
function kassettTur({ def, S }, dom = "likt") {
  const sp = S.spill;
  sp.na.steg = "fasit";
  sp.na.vist = true;
  S.skjerm = "fasit";
  def.handlinger.dom({ dataset: { v: dom } }, null, S);
  assert.equal(S.skjerm, "poeng");
}

test("kassetten: one «ferdig» at the first verdict – not after «Angre», turn two, the final screen or a reload", async () => {
  const lager = new Map();
  let k = side("kassetten", lager);
  k.S.antall = 2;
  await k.def.handlinger.start(null, null, k.S);
  assert.deepEqual(k.sendt, ["start"]);
  kassettTur(k);
  assert.equal(ferdig(k.sendt), 1, "the first turn has its verdict: counted");
  // A wrong verdict is taken back and given again: still one.
  k.def.handlinger.angre(null, null, k.S);
  assert.equal(k.S.spill.logg.length, 0);
  kassettTur(k, "nesten");
  assert.equal(ferdig(k.sendt), 1);
  assert.equal(JSON.parse(lager.get("rusj.kassetten.v1")).spill.talt, true, "the flag is saved with the game");

  // A reload in turn two.
  k.def.handlinger["neste-tur"](null, null, k.S);
  assert.equal(k.S.spill.tur, 1);
  k = side("kassetten", lager);
  assert.equal(k.S.spill.tur, 1);
  kassettTur(k);
  assert.equal(ferdig(k.sendt), 0, "turn two is never counted");

  // The final screen (two players × one round).
  k.def.handlinger["neste-tur"](null, null, k.S);
  assert.equal(k.S.skjerm, "slutt");
  assert.deepEqual(k.sendt.filter((n) => n === "ferdig" || n === "slutt"), ["slutt"]);
  k.def.skjermer.slutt.inn(k.S);
  assert.deepEqual(k.sendt.filter((n) => n === "ferdig" || n === "slutt"), ["slutt"], "the final screen shown again says nothing");

  // «Spill igjen» is a new started game: its first verdict counts again, once.
  k.def.handlinger.igjen(null, null, k.S);
  await pust();
  assert.equal(k.S.spill.logg.length, 0);
  kassettTur(k);
  kassettTur(k);
  assert.equal(ferdig(k.sendt), 1);
});

// ---------- Spionen ----------

// One round on one phone, from the cards to the result: time is up and the group does not agree.
async function spionRunde({ def, S }, utfall = "uskyldig") {
  S.skjerm = "anklage";
  S.spill.skjerm = "anklage";
  def.handlinger[utfall](null, null, S);
  await pust();
  assert.equal(S.skjerm, "resultat");
  assert.ok(S.spill.utfall, "the round has its result");
}

test("spionen: one «ferdig» when the first round has its result – not after «Angre poengene», round two, the final screen or a reload", async () => {
  const lager = new Map();
  let s = side("spionen", lager);
  s.S.antall = 4;
  await s.def.handlinger.start(null, null, s.S);
  await pust();
  assert.deepEqual(s.sendt, ["start"]);
  assert.equal(s.S.spill.modus, "en");
  await spionRunde(s);
  assert.equal(ferdig(s.sendt), 1, "the first round has its result: counted");
  assert.equal(s.S.spill.spilt, 1);
  assert.equal(JSON.parse(lager.get("rusj.spionen.v1")).spill.talt, true, "the flag is saved with the game");

  // The result is taken back and given again: still one.
  await s.def.handlinger["angre-poeng"](null, null, s.S);
  await pust();
  assert.equal(s.S.spill.spilt, 0);
  assert.equal(s.S.spill.utfall, null);
  await spionRunde(s);
  assert.equal(ferdig(s.sendt), 1);

  // Round two, with a reload in the middle of it.
  await s.def.handlinger["ny-runde"](null, null, s.S);
  await pust();
  assert.equal(s.S.spill.runde, 2);
  s.R.lagre();
  s = side("spionen", lager);
  assert.equal(s.S.spill.runde, 2);
  assert.equal(s.S.spill.talt, true);
  await spionRunde(s);
  assert.equal(s.S.spill.spilt, 2);
  assert.equal(ferdig(s.sendt), 0, "round two is never counted");

  // The final screen.
  s.R.gaTil("slutt");
  assert.equal(s.S.spill.ferdig, true);
  assert.deepEqual(s.sendt.filter((n) => n === "ferdig" || n === "slutt"), ["slutt"]);
  s.R.gaTil("slutt");
  s = side("spionen", lager);
  if (s.S.spill) s.def.skjermer.slutt.inn(s.S);
  assert.equal(ferdig(s.sendt), 0, "the final screen after a reload says nothing");
});

test("spionen: a game saved before this change, already past its first round, is not counted afterwards", async () => {
  const lager = new Map();
  let s = side("spionen", lager);
  s.S.antall = 4;
  await s.def.handlinger.start(null, null, s.S);
  await pust();
  await spionRunde(s);
  await s.def.handlinger["ny-runde"](null, null, s.S);
  await pust();
  s.R.lagre();
  const gammelt = JSON.parse(lager.get("rusj.spionen.v1"));
  delete gammelt.spill.talt;
  lager.set("rusj.spionen.v1", JSON.stringify(gammelt));
  s = side("spionen", lager);
  await spionRunde(s);
  assert.equal(ferdig(s.sendt), 0);
});
