// Smilefjeset: «Dagens emoji-gåte» – one riddle a day from a frozen table per edition, typed in
// with four tries. The table is data (shuffled once at launch): the first 30 days are locked here,
// so a change that moves a published day fails loudly. Then the judge (forms of the same word and
// small typos count, a missing word does not), the tries and hints, one counted round a day, the
// streak, midnight, and a share with the tries only. The page runs in node:vm (test/spillside.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { side } from "./spillside.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const window = {};
vm.runInNewContext(readFileSync(join(ROT, "rusj/spill/smilefjeset/spill.js"), "utf8"), { window, console });
const M = window.RusjSmilefjes;
const j = (x) => JSON.parse(JSON.stringify(x));
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const les = (mappe, fil) => JSON.parse(readFileSync(join(ROT, "rusj/spill/smilefjeset", mappe, fil), "utf8"));
const MAPPE = { nb: "data", en: "data.en", da: "data.da" };
const nrFor = (dato) => Math.floor(Date.parse(`${dato}T00:00:00Z`) / 86400000);
const dagerFra = (start, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));
// The riddle of a day in an edition, as everyone gets it: its key, emojis and answer.
function dagensGate(sprak, dato) {
  const tabell = les(MAPPE[sprak], "dagens.json").gater;
  const gater = les(MAPPE[sprak], "gater.json");
  const nokkel = M.dagNokkel(nrFor(dato), sprak, tabell);
  const [p, i] = nokkel.split(":");
  const k = gater.pakker.find((x) => x.id === p).kort[Number(i)];
  return { nokkel, e: k.e, s: k.s };
}
function sideMedStat(lager, dag) {
  const stat = [];
  // (The result's and home's inn() start a countdown and the install tip: page things, left out here.)
  const s = side("smilefjeset", lager, { dag, utenInn: ["dagens", "hjem"], vindu: { RusjStat: { hendelse: (n) => stat.push(n), daglig: (antall) => stat.push(`daglig:${antall}`) } } });
  return { ...s, stat, G: s.window.RusjSmilefjes.spill };
}

// ---------- The table ----------

test("dagens emoji-gåte: the table starts on 10 December 2026 and holds every riddle once, in every edition", () => {
  assert.equal(M.DAG_START, nrFor("2026-12-10"));
  for (const sprak of ["nb", "en", "da"]) {
    const t = les(MAPPE[sprak], "dagens.json");
    assert.deepEqual(Object.keys(t), ["start", "gater"], sprak);
    assert.equal(t.start, "2026-12-10", sprak);
    const alle = les(MAPPE[sprak], "gater.json").pakker.flatMap((p) => p.kort.map((_, i) => `${p.id}:${i}`));
    assert.equal(new Set(t.gater).size, t.gater.length, `${sprak}: en gåte står to ganger i tabellen`);
    for (const k of t.gater) assert.ok(alle.includes(k), `${sprak}: «${k}» finnes ikke i gater.json`);
    // At launch the table held every riddle; the days run through that part (frozen in spill.js).
    assert.ok(t.gater.length >= M.DAG_LENGDE[sprak], `${sprak}: tabellen er kortere enn ved lansering`);
    assert.equal(new Set(t.gater.slice(0, M.DAG_LENGDE[sprak])).size, M.DAG_LENGDE[sprak], sprak);
    assert.ok(M.DAG_LENGDE[sprak] >= 300, `${sprak}: bare ${M.DAG_LENGDE[sprak]} dager`);
    // Not the same pack two days in a row.
    for (let i = 1; i < t.gater.length; i++) assert.notEqual(t.gater[i].split(":")[0], t.gater[i - 1].split(":")[0], `${sprak}: samme pakke dag ${i - 1} og ${i}`);
  }
});

test("dagens emoji-gåte: the first 30 days are locked (a published day never changes)", () => {
  const FORSTE = { nb: ["dyr:45", "ting:21", "sanger:19"], en: ["ting:53", "sanger:14", "yrker:10"], da: ["steder:41", "yrker:30", "steder:28"] };
  const LAST = { nb: "5e237554c54071bd", en: "1796d99392be34e0", da: "c741d0671ba056f1" };
  const dager = dagerFra("2026-12-10", 30);
  for (const sprak of ["nb", "en", "da"]) {
    assert.deepEqual(dager.slice(0, 3).map((d) => dagensGate(sprak, d).nokkel), FORSTE[sprak], sprak);
    assert.equal(hash(dager.map((d) => dagensGate(sprak, d))), LAST[sprak], `${sprak}: en av de første 30 dagene er endret`);
    assert.equal(new Set(dager.map((d) => dagensGate(sprak, d).nokkel)).size, 30, `${sprak}: samme gåte to ganger på 30 dager`);
  }
  // Before the start (the day the round is built and tested) the table is read from its end; after
  // the end it starts over.
  const L = M.DAG_LENGDE.nb;
  assert.equal(M.dagIndeks(M.DAG_START - 1, L), L - 1);
  assert.equal(M.dagIndeks(M.DAG_START + L, L), 0);
  // The page picks the same riddle as the table.
  const { S, G } = sideMedStat(new Map(), "2026-12-11");
  assert.equal(G.sikreDag(S).nokkel, dagensGate("nb", "2026-12-11").nokkel);
});

test("dagens emoji-gåte: riddles appended to the table never move a day (the first 1000 days, every edition)", () => {
  for (const sprak of ["nb", "en", "da"]) {
    const tabell = les(MAPPE[sprak], "dagens.json").gater;
    assert.equal(tabell.length, M.DAG_LENGDE[sprak], `${sprak}: tabellen har fått flere gåter – sjekk at dagene står (og oppdater denne testen)`);
    const lengre = tabell.concat(Array.from({ length: 50 }, (_, i) => `ny:${i}`));
    for (let nr = M.DAG_START - 2; nr < M.DAG_START + 1000; nr++) {
      const k = M.dagNokkel(nr, sprak, tabell);
      assert.ok(k, `${sprak}: dag ${nr - M.DAG_START} har ingen gåte`);
      assert.equal(M.dagNokkel(nr, sprak, lengre), k, `${sprak}: dag ${nr - M.DAG_START} flyttet seg da tabellen ble lengre`);
    }
  }
  // An edition without a frozen count uses its table as it is.
  assert.equal(M.dagNokkel(M.DAG_START + 1, "xx", ["a:0", "b:1"]), "b:1");
  assert.equal(M.dagNokkel(M.DAG_START, "nb", []), null);
});

// ---------- The judge ----------

test("dagens emoji-gåte: the judge takes forms of the same word and small typos – not a missing word", () => {
  const ja = [
    ["snømann", "Snømann", "nb"],
    ["Snømannen", "Snømann", "nb"],
    ["snomann", "Snømann", "nb"],
    ["snø mann", "Snømann", "nb"],
    ["  SNØMANN!! ", "Snømann", "nb"],
    ["Kjøpe katten i sekken", "Kjøpe katta i sekken", "nb"],
    ["ut på tur aldri sur", "Ut på tur, aldri sur", "nb"],
    ["det regner trolkjerringer", "Det regner trollkjerringer", "nb"],
    ["Bæ bæ lille lam", "Bæ, bæ, lille lam", "nb"],
    ["its raining cats and dogs", "It's raining cats and dogs", "en"],
    ["the snowman", "Snowman", "en"],
    ["a piece of cak", "A piece of cake", "en"],
    ["kobe katten i sækken", "Købe katten i sækken", "da"],
    ["tårn", "Tårnet", "da"],
  ];
  const nei = [
    ["", "Snømann", "nb"],
    ["   ", "Snømann", "nb"],
    ["isbjørn", "Snømann", "nb"],
    ["ut på tur", "Ut på tur, aldri sur", "nb"],
    ["regner trollkjerringer", "Det regner trollkjerringer", "nb"],
    ["Politimann", "Politi", "nb"],
    ["raining cats and dogs", "It's raining cats and dogs", "en"],
    ["cat", "Bat", "en"],
    ["katten i sækken", "Købe katten i sækken", "da"],
  ];
  const svarene = (l) => les(MAPPE[l], "gater.json").pakker.flatMap((p) => p.kort.map((k) => k.s));
  for (const [g, s, l] of ja) {
    assert.equal(M.likSvar(g, s, l), true, `«${g}» skulle telt for «${s}» (${l})`);
    assert.equal(M.likSvar(g, s, l, svarene(l)), true, `«${g}» skulle telt for «${s}» (${l}, med alle svarene)`);
  }
  for (const [g, s, l] of nei) assert.equal(M.likSvar(g, s, l, svarene(l)), false, `«${g}» skulle ikke telt for «${s}» (${l})`);
  // Every answer of every edition is right as written, lower case and without punctuation.
  for (const sprak of ["nb", "en", "da"])
    for (const p of les(MAPPE[sprak], "gater.json").pakker)
      for (const k of p.kort) {
        assert.ok(M.likSvar(k.s, k.s, sprak), `${sprak}: «${k.s}»`);
        assert.ok(M.likSvar(k.s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ""), k.s, sprak), `${sprak}: «${k.s}» uten tegn`);
      }
});

test("dagens emoji-gåte: another riddle's answer is never right – also when it looks like today's", () => {
  // Pairs from the tables that a typo allowance alone would let through.
  const nei = [
    ["Ireland", "Iceland", "en"],
    ["Iceland", "Ireland", "en"],
    ["The South Pole", "The North Pole", "en"],
    ["The North Pole", "The South Pole", "en"],
    ["Housefly", "Horsefly", "en"],
    ["Horsefly", "Housefly", "en"],
    ["School bus", "School bag", "en"],
    ["School bag", "School bus", "en"],
    ["Snøhule", "Snøkule", "nb"],
    ["Snøkule", "Snøhule", "nb"],
    ["Sneugle", "Snekugle", "da"],
    ["Snekugle", "Sneugle", "da"],
    ["Vandkande", "Landmand", "da"],
    ["Landmand", "Vandkande", "da"],
    ["Brandmand", "Landmand", "da"],
    ["Landmand", "Brandmand", "da"],
  ];
  const svarene = {};
  for (const sprak of ["nb", "en", "da"]) svarene[sprak] = les(MAPPE[sprak], "gater.json").pakker.flatMap((p) => p.kort.map((k) => k.s));
  for (const [g, s, l] of nei) assert.equal(M.likSvar(g, s, l, svarene[l]), false, `«${g}» skulle ikke telt for «${s}» (${l})`);
  // A typo still counts when it is nearest today's answer.
  for (const [g, s, l] of [
    ["Icelnd", "Iceland", "en"],
    ["Snøkulle", "Snøkule", "nb"],
    ["Snekuggle", "Snekugle", "da"],
  ])
    assert.equal(M.likSvar(g, s, l, svarene[l]), true, `«${g}» skulle telt for «${s}» (${l})`);
  // Every answer against every other answer of the edition: never accepted for another riddle;
  // always accepted for its own.
  const norm = (t) => M.normaliser(t).replace(/ /g, "");
  for (const sprak of ["nb", "en", "da"]) {
    const alle = svarene[sprak];
    for (const s of alle) {
      assert.ok(M.likSvar(s, s, sprak, alle), `${sprak}: «${s}» telte ikke for seg selv`);
      for (const g of alle) if (norm(g) !== norm(s)) assert.equal(M.likSvar(g, s, sprak, alle), false, `${sprak}: «${g}» telte for «${s}»`);
    }
  }
});

test("dagens emoji-gåte: æ, ø and å typed as aa, ae, oe or plain letters count in nb and da", () => {
  const alle = (l) => les(MAPPE[l], "gater.json").pakker.flatMap((p) => p.kort.map((k) => k.s));
  const ja = [
    ["Maanen", "Månen", "nb"],
    ["manen", "Månen", "nb"],
    ["Blaahval", "Blåhval", "nb"],
    ["Jordbaer", "Jordbær", "nb"],
    ["Jordbar", "Jordbær", "nb"],
    ["Sjopolse", "Sjøpølse", "nb"],
    ["Sjoepoelse", "Sjøpølse", "nb"],
    ["Sterk som en bjorn", "Sterk som en bjørn", "nb"],
    ["Maanen", "Månen", "da"],
    ["Blaahval", "Blåhval", "da"],
    ["Jordbaer", "Jordbær", "da"],
    ["Faeroerne", "Færøerne", "da"],
    ["Faeroeerne", "Færøerne", "da"],
    ["Faroerne", "Færøerne", "da"],
    ["Staerk som en bjorn", "Stærk som en bjørn", "da"],
    ["Stark som en bjoern", "Stærk som en bjørn", "da"],
  ];
  for (const [g, s, l] of ja) assert.equal(M.likSvar(g, s, l, alle(l)), true, `«${g}» skulle telt for «${s}» (${l})`);
  // Still not another riddle's answer, and English is left as it is.
  assert.equal(M.likSvar("Isbjorn", "Bjørnen sover", "nb", alle("nb")), false);
  assert.equal(M.likSvar("Isbjoern", "Isbjørn", "nb", alle("nb")), true);
  assert.equal(M.likSvar("Snoehule", "Snøkule", "nb", alle("nb")), false);
});

// ---------- Tries and hints ----------

test("dagens emoji-gåte: four tries – a wrong guess or a hint shows the next hint, never past the last try", () => {
  const d = M.nyDag("2026-12-10", M.DAG_START, "ting:0");
  assert.equal(M.dagHint(d), 0);
  assert.equal(M.dagGjett(d, false), "feil");
  assert.equal(M.dagHint(d), 1, "pakken etter første forsøk");
  assert.equal(M.dagHintTa(d), true);
  assert.equal(M.dagHint(d), 2, "boksene");
  assert.equal(M.dagGjett(d, false), "feil");
  assert.equal(M.dagHint(d), 3, "forbokstavene");
  assert.equal(M.dagHintTa(d), false, "hint kan ikke ta siste forsøk");
  assert.equal(M.dagGjett(d, true), "riktig");
  assert.deepEqual(j(d), { dato: "2026-12-10", nr: M.DAG_START, nokkel: "ting:0", forsok: ["feil", "hint", "feil", "riktig"], ferdig: true, lost: true });
  assert.equal(M.dagGjett(d, true), null, "ferdig er ferdig");
  assert.equal(M.dagRes(d), "4/4");
  assert.equal(M.dagRad(d), "❌💡❌✅");
  const tapt = M.nyDag("2026-12-10", M.DAG_START, "ting:0");
  for (let i = 0; i < 3; i++) M.dagGjett(tapt, false);
  assert.equal(M.dagGjett(tapt, false), "slutt");
  assert.deepEqual([tapt.ferdig, tapt.lost, M.dagRes(tapt), M.dagRad(tapt)], [true, false, "X/4", "❌❌❌❌"]);
  const opp = M.nyDag("2026-12-10", M.DAG_START, "ting:0");
  M.dagHintTa(opp);
  assert.equal(M.dagGiOpp(opp), true);
  assert.deepEqual([opp.ferdig, opp.lost, M.dagRes(opp), M.dagRad(opp)], [true, false, "X/4", "💡"]);
  assert.equal(M.dagGiOpp(opp), false);
});

// ---------- On the page ----------

test("dagens emoji-gåte: one counted round a day – the log, the front page, statistics, and no second go", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const { S, def, R, G, stat } = sideMedStat(lager, "2026-12-10");
  const fasit = dagensGate("nb", "2026-12-10");
  assert.equal(def.vedHash(S, "dagens"), "dag");
  R.gaTil("dag");
  assert.equal(S.dag.nokkel, fasit.nokkel);
  assert.equal(G.dagGjett(S, "   "), false, "et tomt svar bruker ikke et forsøk");
  assert.equal(G.dagGjett(S, "helt feil svar her"), true);
  def.handlinger["dag-hint"](null, null, S);
  assert.deepEqual(j(S.dag.forsok), ["feil", "hint"]);
  // The front page sees it in progress (no answer, just the tries).
  assert.deepEqual(JSON.parse(lager.get("rusj.daglig")).smilefjeset.pagar, { nr: M.DAG_START, tekst: "2/4" });
  // The home screen offers to go on with it.
  assert.match(def.skjermer.hjem.vis(S), /Fortsett dagens emoji-gåte/);
  assert.equal(G.dagGjett(S, fasit.s.toUpperCase()), true);
  assert.equal(S.skjerm, "dagens");
  assert.deepEqual(j(S.daglig), { dager: { "2026-12-10": { lost: true, n: 3, f: "fhr" } }, rekke: 1, sistNr: M.DAG_START, beste: 1 });
  const forside = JSON.parse(lager.get("rusj.daglig")).smilefjeset;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res, pagar: forside.pagar }, { nr: M.DAG_START, vunnet: true, rekke: 1, res: "3/4", pagar: undefined });
  assert.deepEqual(stat, ["start", "ferdig", "daglig:1"]);
  // No second go: guesses do nothing, the button and #dagens open the result.
  assert.equal(G.dagGjett(S, fasit.s), false);
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  assert.equal(G.apneDag(S), "dagens");
  const hjem = def.skjermer.hjem.vis(S);
  assert.match(hjem, /✓ Dagens emoji-gåte: 3\/4/);
  assert.match(hjem, /data-h="dag-del"/);
  assert.match(hjem, /Ny gåte om/);
  assert.doesNotMatch(hjem, /Fortsett dagens/);
  // The result screen shows the answer (the round is over).
  assert.ok(def.skjermer.dagens.vis(S).includes(fasit.s));
  // A reload: the same state, the front page told again (unchanged), nothing counted twice.
  const igjen = sideMedStat(lager, "2026-12-10");
  assert.equal(igjen.S.skjerm, "dagens");
  assert.equal(igjen.def.vedHash(igjen.S, "dagens"), "dagens");
  assert.deepEqual(JSON.parse(lager.get("rusj.daglig")).smilefjeset, forside);
  assert.deepEqual(igjen.stat, []);
  // The ordinary packs are untouched: a solo game still starts as before.
  igjen.def.handlinger.start(null, null, igjen.S);
  assert.equal(igjen.S.spill.modus, "gjengen");
  assert.equal(igjen.S.daglig.dager["2026-12-10"].n, 3);
});

test("dagens emoji-gåte: the share holds the date and the tries – never the emojis, the answer, a guess or a name", () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  let dag = "2026-12-10";
  const spill = (svar) => {
    const s = sideMedStat(lager, dag);
    s.def.handlinger.dagens(null, null, s.S);
    for (const g of svar) if (g === "hint") s.def.handlinger["dag-hint"](null, null, s.S);
    else s.G.dagGjett(s.S, g === "riktig" ? dagensGate("nb", dag).s : g);
    lager.set("rusj.smilefjeset.v1", JSON.stringify(s.S));
    return s;
  };
  spill(["riktig"]);
  dag = "2026-12-11";
  const { S, G } = spill(["hint", "kanskje en snømann", "riktig"]);
  const d = G.dagDeling(S);
  assert.equal(d.tekst, "😄 Smilefjeset · Dagens emoji-gåte 11.12 · 3/4 💡❌✅ · 🔥 2 dager på rad. Klarer du dagens emoji-gåte?");
  assert.equal(d.url, "https://rusj.no/smilefjeset/#utfordring");
  assert.deepEqual(j(d.kort), { tittel: "Dagens emoji-gåte 11.12", linjer: ["3/4", "💡❌✅", "🔥 2 dager på rad"] });
  const k = dagensGate("nb", "2026-12-11");
  const alt = JSON.stringify(d);
  for (const ord of [k.s, k.e, "snømann", "Testnavn"]) assert.ok(!alt.toLowerCase().includes(ord.toLowerCase()), `delingen inneholder «${ord}»`);
  for (const emoji of Array.from(k.e).filter((c) => /\p{Extended_Pictographic}/u.test(c))) assert.ok(!alt.includes(emoji), `delingen inneholder emojien ${emoji}`);
  // Not solved: X/4 and no streak.
  dag = "2026-12-12";
  const tapt = spill(["a", "b", "c", "d"]);
  const t = tapt.G.dagDeling(tapt.S);
  assert.deepEqual(j(t.kort), { tittel: "Dagens emoji-gåte 12.12", linjer: ["X/4", "❌❌❌❌"] });
  assert.equal(JSON.parse(lager.get("rusj.daglig")).smilefjeset.vunnet, false);
  assert.equal(JSON.parse(lager.get("rusj.daglig")).smilefjeset.rekke, 0);
});

test("dagens emoji-gåte: the streak counts solved days in a row; a lost or skipped day starts it over", () => {
  const lager = new Map();
  const spill = (dag, lost) => {
    const { S, G, def } = sideMedStat(lager, dag);
    def.handlinger.dagens(null, null, S);
    if (lost) G.dagGjett(S, dagensGate("nb", dag).s);
    else for (let i = 0; i < 4; i++) G.dagGjett(S, "feil svar " + i);
    lager.set("rusj.smilefjeset.v1", JSON.stringify(S));
    return { S, def };
  };
  assert.equal(spill("2026-12-10", true).S.daglig.rekke, 1);
  assert.equal(spill("2026-12-11", true).S.daglig.rekke, 2);
  assert.equal(spill("2026-12-12", false).S.daglig.rekke, 0);
  assert.equal(spill("2026-12-13", true).S.daglig.rekke, 1);
  const { S } = spill("2026-12-15", true);
  assert.equal(S.daglig.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(S.daglig.beste, 2);
  assert.deepEqual(Object.keys(S.daglig.dager), ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-15"]);
  // Two days later, the streak shown on home is gone (a whole day missed), the log keeps it.
  const senere = sideMedStat(lager, "2026-12-17");
  assert.doesNotMatch(senere.def.skjermer.hjem.vis(senere.S), /på rad/);
  assert.equal(senere.def.vedHash(senere.S, "dagens"), "dag");
  assert.equal(senere.S.dag.dato, "2026-12-17");
});

test("dagens emoji-gåte: past midnight a round counts for its own day, and the new day gets its own riddle", () => {
  const lager = new Map();
  const { S, R, G, def } = sideMedStat(lager, "2026-12-10");
  def.handlinger.dagens(null, null, S);
  assert.equal(S.skjerm, "dag");
  G.dagGjett(S, "feil svar");
  // Midnight strikes while the round is on screen: it can be finished, and counts for the 10th.
  const ekte = R.dag;
  R.dag = (dato) => ekte(dato || new Date("2026-12-11T12:00:00Z"));
  G.dagGjett(S, dagensGate("nb", "2026-12-10").s);
  assert.deepEqual(j(S.daglig.dager), { "2026-12-10": { lost: true, n: 2, f: "fr" } });
  assert.equal(lager.has("rusj.daglig") && JSON.parse(lager.get("rusj.daglig")).smilefjeset && JSON.parse(lager.get("rusj.daglig")).smilefjeset.nr, undefined, "forsiden fikk gårsdagens gåte som dagens");
  // From home: the 11th's own riddle, a fresh round.
  def.handlinger.dagens(null, null, S);
  assert.equal(S.skjerm, "dag");
  assert.deepEqual([S.dag.dato, S.dag.nokkel, S.dag.forsok.length], ["2026-12-11", dagensGate("nb", "2026-12-11").nokkel, 0]);
  assert.notEqual(S.dag.nokkel, dagensGate("nb", "2026-12-10").nokkel);

  // A round started before midnight and left unfinished: after midnight the button never carries it
  // into the new day (it is dropped, and never counted).
  const l2 = new Map();
  const a = sideMedStat(l2, "2026-12-10");
  a.def.handlinger.dagens(null, null, a.S);
  a.G.dagGjett(a.S, "feil svar");
  a.G.dagGjett(a.S, "feil igjen");
  const ekte2 = a.R.dag;
  a.R.dag = (dato) => ekte2(dato || new Date("2026-12-11T12:00:00Z"));
  a.R.gaTil("hjem");
  a.def.handlinger.dagens(null, null, a.S);
  assert.deepEqual([a.S.dag.dato, a.S.dag.forsok.length], ["2026-12-11", 0]);
  assert.deepEqual(j(a.S.daglig.dager), {});
  // And a reload after midnight drops it as well.
  const l3 = new Map();
  const b = sideMedStat(l3, "2026-12-10");
  b.def.handlinger.dagens(null, null, b.S);
  b.G.dagGjett(b.S, "feil svar");
  l3.set("rusj.smilefjeset.v1", JSON.stringify(b.S));
  const c = sideMedStat(l3, "2026-12-11");
  assert.equal(c.S.dag, null);
  assert.equal(c.S.skjerm, "hjem");
  assert.match(c.def.skjermer.hjem.vis(c.S), /Dagens emoji-gåte/);
});

test("dagens emoji-gåte: an old save loads; a broken round or log is dropped", () => {
  const lager = new Map();
  lager.set("rusj.smilefjeset.v1", JSON.stringify({ skjerm: "kort", antall: 3, oppsett: { modus: "alene", pakker: ["dyr"], lengde: 10 }, spill: null, sist: { modus: "alene", riktig: 4, av: 10 }, rekord: { 10: 4 } }));
  const { S } = sideMedStat(lager, "2026-12-10");
  assert.deepEqual(j([S.dag, S.daglig, S.skjerm, S.rekord]), [null, { dager: {}, rekke: 0, sistNr: 0, beste: 0 }, "hjem", { 10: 4 }]);
  const brutt = new Map();
  brutt.set(
    "rusj.smilefjeset.v1",
    JSON.stringify({
      skjerm: "dag",
      dag: { dato: "2026-12-10", nr: M.DAG_START, nokkel: "finnes:999", forsok: [], ferdig: false, lost: false },
      daglig: { dager: { "2026-12-09": { lost: true, n: 2, f: "fr" }, tull: 1, "2026-12-08": { lost: "ja" } }, rekke: 1, sistNr: M.DAG_START - 1, beste: "x" },
    }),
  );
  const b = sideMedStat(brutt, "2026-12-10");
  assert.equal(b.S.dag, null);
  assert.equal(b.S.skjerm, "hjem");
  assert.deepEqual(j(b.S.daglig), { dager: { "2026-12-09": { lost: true, n: 2, f: "fr" } }, rekke: 1, sistNr: M.DAG_START - 1, beste: 0 });
  // A cheat in the save (solved without a right guess) is dropped too.
  const juks = new Map();
  juks.set("rusj.smilefjeset.v1", JSON.stringify({ skjerm: "dagens", dag: { dato: "2026-12-10", nr: M.DAG_START, nokkel: "ting:0", forsok: ["feil"], ferdig: true, lost: true } }));
  assert.equal(sideMedStat(juks, "2026-12-10").S.dag, null);
});
