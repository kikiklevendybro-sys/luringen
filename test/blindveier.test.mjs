// Dead ends on the way through a first round: a phone that says no to tilting (Panna) or to the
// microphone (Kassetten), one that never answers at all, and a sound engine that will not wake up.
// Every time the player must be told plainly what to do, and the button must work on the next tap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { side, pust, klokke } from "./spillside.mjs";

// A promise nobody caught would be counted as «feil.<spill>» on the real page: none may come.
const uhandtert = [];
process.on("unhandledRejection", (e) => uhandtert.push(e));

// ---------- Panna: the motion sensor ----------

// An iPhone: the motion sensor needs permission, asked for in a tap. svar() is what the phone says.
function iphone(svar) {
  const D = { spurt: 0 };
  D.requestPermission = () => {
    D.spurt++;
    return svar();
  };
  return D;
}
function panna(svar) {
  const D = iphone(svar);
  const tid = klokke();
  const p = side("panna", new Map(), { vindu: { DeviceOrientationEvent: D }, klokke: tid, utenInn: ["runde"] });
  p.S.antall = 2;
  p.def.handlinger.start(null, null, p.S);
  assert.equal(p.S.skjerm, "klar");
  return { ...p, D, tid, klar: () => p.def.skjermer.klar.vis(p.S), kjor: () => p.def.handlinger.kjor(null, null, p.S) };
}
const VIPP = /Vipp ned/;
const TRYKK = /En av de andre trykker/;

test("panna: an iPhone that says no does not start the round with the wrong instructions", async () => {
  const p = panna(() => Promise.resolve("denied"));
  assert.match(p.klar(), VIPP, "before the question, the ready screen explains tilting");
  assert.match(p.klar(), /trykk «Tillat»/);
  p.kjor();
  await pust();
  assert.equal(p.D.spurt, 1);
  assert.equal(p.S.skjerm, "klar", "the round has not started");
  assert.equal(p.S.spill.runde, null);
  assert.match(p.klar(), TRYKK, "the ready screen now says who taps, and where");
  assert.match(p.klar(), /Høyre side er riktig, venstre er pass/);
  assert.match(p.klar(), /data-h="tillat"/, "«Prøv igjen» is offered");
  assert.doesNotMatch(p.klar(), VIPP);
  assert.ok(p.sagt.some((t) => /Vipping ble ikke tillatt/.test(t)), "and it is said aloud for the one who listens");
  // The next tap starts the round, with taps instead of tilting – and without asking again.
  p.kjor();
  await pust();
  assert.equal(p.S.skjerm, "runde");
  assert.equal(p.S.spill.runde.fase, "plasser");
  assert.equal(p.D.spurt, 1);
});

test("panna: an iPhone that says yes starts the round at once", async () => {
  const p = panna(() => Promise.resolve("granted"));
  p.kjor();
  await pust();
  assert.equal(p.S.skjerm, "runde");
  assert.equal(p.S.spill.runde.fase, "plasser");
});

test("panna: a phone that never answers the question does not leave «Start runden» dead", async () => {
  const p = panna(() => new Promise(() => {}));
  p.kjor();
  await pust();
  assert.equal(p.S.skjerm, "klar");
  assert.ok(p.S.spill.runde, "the round waits for the answer");
  // A double tap is not «the phone never answered».
  p.kjor();
  await pust();
  assert.ok(p.S.spill.runde);
  assert.match(p.klar(), VIPP);
  // A tap later, with no prompt on the screen: tilting is given up and the screen says who taps.
  await p.tid.fram(1000);
  p.kjor();
  await pust();
  assert.equal(p.S.spill.runde, null);
  assert.equal(p.S.skjerm, "klar");
  assert.match(p.klar(), TRYKK);
  assert.ok(p.sagt.some((t) => /Vipping ble ikke tillatt/.test(t)));
  // The next tap plays, and the question that hangs is not asked a second time by itself …
  p.kjor();
  await pust();
  assert.equal(p.S.skjerm, "runde");
  assert.equal(p.D.spurt, 1);
  // … but «Prøv igjen» on the ready screen asks anew.
  p.def.handlinger["avslutt-runde"](null, null, p.S);
  assert.equal(p.S.skjerm, "klar");
  p.def.handlinger.tillat(null, null, p.S);
  assert.equal(p.D.spurt, 2);
});

test("panna: a late yes after the player gave up switches tilting on and breaks nothing", async () => {
  let ja;
  const p = panna(() => new Promise((r) => (ja = r)));
  p.kjor();
  await p.tid.fram(1000);
  p.kjor(); // gives up
  p.kjor(); // plays with taps
  await pust();
  assert.equal(p.S.skjerm, "runde");
  const r = p.S.spill.runde;
  ja("granted");
  await pust();
  assert.equal(p.S.skjerm, "runde");
  assert.equal(p.S.spill.runde, r, "the round that is being played is left alone");
  assert.equal((p.lyttere.deviceorientation || []).length, 1, "the sensor is listened to from now on");
});

test("panna: a question that fails in any way, and a sensor without values, never throw", async () => {
  for (const svar of [() => Promise.reject(new Error("NotAllowedError")), () => { throw new Error("no user gesture"); }, () => Promise.resolve(undefined), () => "denied"]) {
    const p = panna(svar);
    p.kjor();
    await pust();
    assert.equal(p.S.skjerm, "klar");
    assert.equal(p.S.spill.runde, null);
    assert.match(p.klar(), TRYKK);
    p.kjor();
    await pust();
    assert.equal(p.S.skjerm, "runde");
  }
  // Allowed, but the sensor sends events without values (a laptop): they are ignored, and the
  // ready screen ends up with taps instead.
  const p = panna(() => Promise.resolve("granted"));
  p.kjor();
  await pust();
  const [vedOrientering] = p.lyttere.deviceorientation;
  for (const e of [{ beta: null, gamma: null }, { beta: 10, gamma: null }, { beta: undefined, gamma: undefined }, {}]) vedOrientering(e);
  p.def.handlinger["avslutt-runde"](null, null, p.S);
  await p.tid.fram(2000);
  assert.match(p.klar(), /Fant ingen bevegelsessensor/);
  assert.match(p.klar(), TRYKK);
  // Real values: tilting is on.
  vedOrientering({ beta: 80, gamma: 5 });
  assert.match(p.klar(), /Vipping er på/);
  assert.match(p.klar(), VIPP);
  await pust();
  assert.deepEqual(uhandtert, []);
});

// ---------- Kassetten: the microphone ----------

// The phone's sound engine. AC.tilstand is the state a new engine starts in; AC.vekk(engine) is
// what resume() answers.
function lydmotor() {
  class AC {
    constructor() {
      AC.laget.push(this);
      this.state = AC.tilstand;
      this.sampleRate = 48000;
      this.destination = {};
    }
    resume() {
      return AC.vekk(this);
    }
    close() {
      this.state = "closed";
      return Promise.resolve();
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    createScriptProcessor() {
      return (AC.opptak = { connect() {}, disconnect() {}, onaudioprocess: null });
    }
    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }
    createBuffer(kanaler, n, sr) {
      const d = new Float32Array(n);
      return { length: n, sampleRate: sr, getChannelData: () => d };
    }
  }
  AC.laget = [];
  AC.tilstand = "running";
  AC.vekk = (m) => ((m.state = "running"), Promise.resolve());
  AC.opptak = null;
  return AC;
}
// A microphone: getUserMedia answers with svar(); every stream it gave is in `strommer`.
function mikrofon(svar) {
  const m = { spurt: 0, strommer: [] };
  m.strom = () => {
    const s = { stoppet: false, getTracks: () => [{ stop: () => void (s.stoppet = true) }] };
    m.strommer.push(s);
    return s;
  };
  m.mediaDevices = {
    getUserMedia: () => {
      m.spurt++;
      return svar(m);
    },
  };
  return m;
}
const nei = () => Promise.reject(Object.assign(new Error("nei"), { name: "NotAllowedError" }));
// A game at «Si ordet», ready for the first recording.
async function kassetten(svar, { userAgent = "", utenMikrofon = false } = {}) {
  const AC = lydmotor();
  const mik = mikrofon(svar);
  const tid = klokke();
  const k = side("kassetten", new Map(), { vindu: { AudioContext: AC }, navigator: utenMikrofon ? { userAgent } : { userAgent, mediaDevices: mik.mediaDevices }, klokke: tid });
  k.S.antall = 2;
  await k.def.handlinger.start(null, null, k.S);
  k.def.handlinger["se-ord"](null, null, k.S);
  assert.equal(k.S.skjerm, "si");
  return { ...k, AC, mik, tid, si: () => k.def.skjermer.si.vis(k.S), taOpp: () => k.def.handlinger["ta-a"](null, null, k.S) };
}
const TILLAT = /Mikrofonen ble ikke tillatt\. Trykk «Tillat» når mobilen spør/;
const I_APP = /Mikrofonen virker ikke inne i denne appen\. Åpne rusj\.no i Safari eller Chrome\./;
const INGEN_TILGANG = /Denne nettleseren gir ikke tilgang til mikrofonen\. Prøv Safari eller Chrome\./;

test("kassetten: a refused microphone gives a message, and the next tap asks again without a reload", async () => {
  let svar = nei;
  const k = await kassetten((m) => svar(m));
  assert.doesNotMatch(k.si(), /ka-varsel/);
  k.taOpp();
  await pust();
  assert.match(k.si(), TILLAT);
  assert.match(k.si(), /data-h="ta-a"/, "the record button is still there");
  // The player allows it (in the prompt, or in the settings): the same button records.
  svar = (m) => Promise.resolve(m.strom());
  k.taOpp();
  await pust();
  assert.equal(k.mik.spurt, 2);
  assert.ok(k.AC.opptak && k.AC.opptak.onaudioprocess, "the recording runs");
  assert.doesNotMatch(k.si(), /ka-varsel/);
  assert.equal(k.mik.strommer[0].stoppet, false);
});

test("kassetten: inside an app's browser a «no» without a question says how to get out, not «Trykk Tillat»", async () => {
  const k = await kassetten(nei, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0" });
  assert.match(k.def.skjermer.hjem.vis(k.S), /Mikrofonen virker sjelden inne i apper/, "said on the home screen already");
  k.taOpp();
  await pust();
  assert.match(k.si(), I_APP);
  assert.doesNotMatch(k.si(), TILLAT);
});

test("kassetten: a browser without a microphone says so on the home screen, before anyone sets up a game", async () => {
  const k = await kassetten(nei, { utenMikrofon: true });
  assert.match(k.def.skjermer.hjem.vis(k.S), INGEN_TILGANG);
  k.taOpp();
  await pust();
  assert.match(k.si(), INGEN_TILGANG);
  // … and a browser that has one is not warned.
  const ok = await kassetten(nei);
  assert.doesNotMatch(ok.def.skjermer.hjem.vis(ok.S), /ka-varsel/);
});

test("kassetten: a sound engine that will not wake up is not waited for: a message, and a fresh engine on the next tap", async () => {
  const k = await kassetten((m) => Promise.resolve(m.strom()));
  k.AC.tilstand = "suspended";
  k.AC.vekk = () => new Promise(() => {}); // resume() never answers
  k.taOpp();
  await k.tid.fram(1000);
  assert.doesNotMatch(k.si(), /ka-varsel/, "it gets a moment first");
  await k.tid.fram(600);
  assert.match(k.si(), /Lyden på mobilen kom ikke i gang\. Trykk en gang til for å ta opp\./);
  assert.equal(k.mik.strommer[0].stoppet, true, "the microphone is let go");
  assert.equal(k.AC.laget.length, 1);
  assert.equal(k.AC.laget[0].state, "closed");
  assert.equal(k.AC.opptak, null, "nothing was recorded into a sleeping engine");
  // The next tap gets a new engine (made inside the tap, where the phone lets it start).
  k.AC.tilstand = "running";
  k.taOpp();
  await pust();
  assert.equal(k.AC.laget.length, 2);
  assert.ok(k.AC.opptak && k.AC.opptak.onaudioprocess, "the recording runs");
  assert.doesNotMatch(k.si(), /ka-varsel/);
  // An engine whose resume() fails is treated the same way.
  const f = await kassetten((m) => Promise.resolve(m.strom()));
  f.AC.tilstand = "interrupted";
  f.AC.vekk = () => Promise.reject(new Error("InvalidStateError"));
  f.taOpp();
  await pust();
  assert.match(f.si(), /Lyden på mobilen kom ikke i gang/);
  // And one that wakes up when asked records as always.
  const v = await kassetten((m) => Promise.resolve(m.strom()));
  v.AC.tilstand = "suspended";
  v.taOpp();
  await pust();
  assert.ok(v.AC.opptak && v.AC.opptak.onaudioprocess);
});

test("kassetten: taps while the phone asks never start two recordings, and a question that hangs can be tried again", async () => {
  const svar = [];
  const k = await kassetten(() => new Promise((r) => svar.push(r)));
  k.taOpp();
  k.taOpp(); // a double tap
  await pust();
  assert.equal(k.mik.spurt, 1);
  // Later, still no answer: the tap starts over.
  await k.tid.fram(2000);
  k.taOpp();
  await pust();
  assert.equal(k.mik.spurt, 2);
  // The first question is answered after all: its microphone is let go, nothing records.
  svar[0](k.mik.strom());
  await pust();
  assert.equal(k.mik.strommer[0].stoppet, true);
  assert.equal(k.AC.opptak, null);
  // The second one records.
  svar[1](k.mik.strom());
  await pust();
  assert.equal(k.mik.strommer[1].stoppet, false);
  assert.ok(k.AC.opptak && k.AC.opptak.onaudioprocess);
});

test("kassetten: a browser that cannot wire the microphone to the recorder lets go of it and says so", async () => {
  const k = await kassetten((m) => Promise.resolve(m.strom()));
  k.AC.prototype.createScriptProcessor = () => {
    throw new Error("NotSupportedError");
  };
  k.taOpp();
  await pust();
  assert.equal(k.mik.strommer.length, 1);
  assert.equal(k.mik.strommer[0].stoppet, true, "the microphone is never left on");
  assert.match(k.si(), INGEN_TILGANG);
  assert.match(k.si(), /data-h="ta-a"/, "the record button is still there");
  // The button is not dead: the next tap asks again.
  k.taOpp();
  await pust();
  assert.equal(k.mik.spurt, 2);
});

test("kassetten: a microphone that answers after the screen is left does not record", async () => {
  let ja;
  const k = await kassetten(() => new Promise((r) => (ja = r)));
  k.taOpp();
  await pust();
  k.R.gaTil("gi"); // back to «Gi mobilen til …»
  ja(k.mik.strom());
  await pust();
  assert.equal(k.mik.strommer[0].stoppet, true);
  assert.equal(k.AC.opptak, null);
  // Back on the screen, the button records at once.
  k.def.handlinger["se-ord"](null, null, k.S);
  k.taOpp();
  await pust();
  assert.equal(k.mik.spurt, 2);
  await pust();
  assert.deepEqual(uhandtert, []);
});
