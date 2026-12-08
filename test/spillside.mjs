// A game on a page in node:vm, for unit tests of what a game does around its rounds: the kit
// (rusj/kit/rusj.js) and the game's own script, with a stand-in for the page. Not a browser: drawing,
// sheets and sounds are stood in for, and the test drives the game through what it gave Rusj.start.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const les = (sti) => readFileSync(join(ROT, sti), "utf8");
const KIT = les("rusj/kit/rusj.js");

// A clock the test moves by hand: setTimeout/clearTimeout and performance.now() for the page.
export function klokke() {
  let na = 1000;
  let neste = 1;
  let ventende = [];
  return {
    performance: { now: () => na },
    setTimeout: (fn, ms) => (ventende.push({ id: neste, fn, ved: na + (Number(ms) || 0) }), neste++),
    clearTimeout: (id) => void (ventende = ventende.filter((t) => t.id !== id)),
    // Moves the clock forward and runs what falls due, in order; promises get to run in between.
    async fram(ms) {
      const mal = na + ms;
      for (;;) {
        await pust();
        const t = ventende.filter((x) => x.ved <= mal).sort((a, b) => a.ved - b.ved)[0];
        if (!t) break;
        ventende = ventende.filter((x) => x !== t);
        na = Math.max(na, t.ved);
        t.fn();
      }
      na = mal;
      await pust();
    },
  };
}

// Lets the promises of an action (a confirmation, a permission) run.
export const pust = () => new Promise((r) => setImmediate(r));

// side(id, lager, valg) → { R, def, S, sendt, lager, window, lyttere, sagt }
//   lager    the phone's storage: pass the same Map again to load the page anew («reload»)
//   def      what the game gave Rusj.start (skjermer, handlinger, lastet …)
//   sendt    every event name the game handed to the sender on the page (window.RusjStat)
//   lyttere  the listeners the page put on window, by event type (to send it sensor events)
//   sagt     what the game said through R.si and R.toast
// valg: kaffe (the coffee link on <html>), vindu (more on window: DeviceOrientationEvent,
//   AudioContext …), navigator (more on navigator), klokke (a klokke() above instead of real
//   time), utenInn (screens whose inn() is not run when the game goes there: ["runde"]),
//   dag ("2026-12-08": the day R.dag() gives without a date, for daily games)
export function side(id, lager = new Map(), { kaffe = "", vindu = {}, navigator = {}, klokke: tid = null, utenInn = [], dag = null } = {}) {
  const spill = JSON.parse(les(`rusj/spill/${id}/spill.json`));
  const data = {};
  if (existsSync(join(ROT, `rusj/spill/${id}/data`))) for (const fil of readdirSync(join(ROT, `rusj/spill/${id}/data`))) if (fil.endsWith(".json")) data[fil.replace(/\.json$/, "")] = JSON.parse(les(`rusj/spill/${id}/data/${fil}`));
  const sendt = [];
  const sagt = [];
  const lyttere = {};
  const location = { protocol: "https:", origin: "https://rusj.no", pathname: `/${id}/`, hash: "", search: "" };
  const klasser = { add() {}, remove() {}, toggle() {}, contains: () => false };
  const window = {
    RUSJ_SPILL: { id, navn: spill.navn },
    RUSJ_DATA: data,
    RusjGjengen: { svg: () => "<svg></svg>", logo: () => "<svg></svg>", alle: [id] },
    RusjStat: { hendelse: (navn) => sendt.push(navn) },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: (type, f) => (lyttere[type] ||= []).push(f),
    removeEventListener: (type, f) => void (lyttere[type] = (lyttere[type] || []).filter((x) => x !== f)),
    isSecureContext: true,
    location,
    ...vindu,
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
    getElementById: () => null,
    hidden: false,
  };
  const kontekst = {
    window,
    document,
    localStorage: { getItem: (k) => (lager.has(k) ? lager.get(k) : null), setItem: (k, v) => lager.set(k, String(v)), removeItem: (k) => lager.delete(k) },
    navigator: { onLine: true, userAgent: "", ...navigator },
    screen: {},
    crypto: globalThis.crypto,
    TextEncoder,
    location,
    history: { pushState() {}, replaceState() {}, state: null },
    console,
    setTimeout: tid ? tid.setTimeout : setTimeout,
    clearTimeout: tid ? tid.clearTimeout : clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    performance: tid ? tid.performance : performance,
  };
  vm.createContext(kontekst);
  vm.runInContext(KIT, kontekst, { filename: "rusj.js" });
  const R = window.Rusj;
  if (dag) {
    const ekte = R.dag;
    R.dag = (dato) => ekte(dato || new Date(`${dag}T12:00:00Z`));
  }
  let def = null;
  R.start = (d) => (def = d);
  // (Drawing, moving between screens, sheets and sounds are the page's: stood in for here. A move
  // to a new screen runs the screen's ut() and inn() and saves the game, as in the kit.)
  const NOKKEL = `rusj.${id}.v1`;
  const lagre = () => lager.set(NOKKEL, JSON.stringify(R.S));
  const stille = new Proxy({}, { get: () => () => {} });
  let forlat = [];
  let skjermNr = 0;
  Object.assign(R, {
    vis: lagre,
    lagre,
    gaTil(navn) {
      const fra = def.skjermer[R.S.skjerm];
      if (fra && fra.ut) fra.ut(R.S);
      for (const f of forlat.splice(0)) f();
      skjermNr++;
      R.S.skjerm = navn;
      const sk = def.skjermer[navn];
      if (sk && sk.inn && !utenInn.includes(navn)) sk.inn(R.S);
      lagre();
    },
    vakt() {
      const nr = skjermNr;
      return () => nr === skjermNr;
    },
    vedForlat: (f) => void forlat.push(f),
    toast: (tekst) => void sagt.push(tekst),
    si: (tekst) => void sagt.push(tekst),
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
  return { R, def, S, sendt, lager, window, lyttere, sagt };
}
