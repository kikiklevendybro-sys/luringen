// Luringen (src/, not on the kit) and the anonymous counting: it hands exactly two words to the
// sender on the page (rusj/kit/stat.js) – «start» and «ferdig» – and the sender makes them
// start.luringen and ferdig.luringen in both editions, or nothing at all with Do Not Track, Global
// Privacy Control or data saving. That the words come at the right moments (a game starts; its
// first round reaches the reveal; never twice) is played through in test/e2e.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nettleser, MIN } from "../statistikk/test/falsk-nettleser.mjs";
import { renNokkel } from "../statistikk/src/nokler.js";

const UI = readFileSync(new URL("../src/ui.js", import.meta.url), "utf8");
const BYGG = readFileSync(new URL("../scripts/bygg.mjs", import.meta.url), "utf8");

// Luringen's page as the build writes it: <html data-spill="luringen"> in every edition.
function side(url, valg = {}) {
  const lyttere = {};
  const document = {
    visibilityState: "visible",
    referrer: "",
    addEventListener: (type, f) => (lyttere[type] ||= []).push(f),
    documentElement: { getAttribute: (a) => (a === "data-spill" ? "luringen" : null) },
  };
  return nettleser({ url, ...valg, ekstra: { document } });
}
const SIDER = ["https://rusj.no/luringen/", "https://rusj.no/da/snyderen/"];

test("Luringen hands the sender two fixed words and nothing else", () => {
  // Every word goes through tell(), which passes on its one argument …
  assert.equal(UI.split("RusjStat").length - 1, 3, "the sender is touched in one place only (the one line in tell)");
  assert.match(UI, /function tell\(hendelse\) \{\s+try \{\s+if \(window\.RusjStat && typeof window\.RusjStat\.hendelse === "function"\) window\.RusjStat\.hendelse\(hendelse\);/);
  // … and tell() is only ever called with these two.
  const kall = [...UI.matchAll(/\btell\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => a !== "hendelse");
  assert.deepEqual(kall.sort(), ['"ferdig"', '"start"']);
  // «start»: a new game, not «Endre oppsett» in the same one. «ferdig»: the reveal, once per game.
  assert.match(UI, /if \(!forrige\) tell\("start"\);/);
  assert.match(UI, /if \(!sp\.talt\) \{\s+sp\.talt = true;\s+tell\("ferdig"\);\s+\}/);
  assert.match(UI, /talt: !!\(forrige && forrige\.talt\),/);
});

test("the build marks Luringen's page with its id in every edition", () => {
  assert.match(BYGG, /htmlAttr: ' data-spill="luringen"',/);
});

test("both editions are counted as «luringen»: the page, a start and a first finished round", () => {
  for (const url of SIDER) {
    const n = side(url);
    n.stat.hendelse("start");
    n.stat.hendelse("ferdig");
    n.fram(1500);
    const nokler = n.nokler();
    for (const k of ["side.luringen", "start.luringen", "ferdig.luringen"]) assert.equal(nokler.filter((x) => x === k).length, 1, `${url}: ${k} i ${nokler.join(", ")}`);
    assert.ok(nokler.includes(url.includes("/da/") ? "utgave.da" : "utgave.nb"), `${url}: ${nokler.join(", ")}`);
    assert.ok(!nokler.some((k) => /annet|snyderen/.test(k)), `${url}: ${nokler.join(", ")}`);
    // The Worker knows every name that was sent (statistikk/src/nokler.js, the game list).
    for (const k of nokler) assert.equal(renNokkel(k), k, k);
    // Nothing but names: no address, no words from the page.
    const kropp = n.sendt.map((s) => s.valg.body).join("\n");
    assert.doesNotMatch(kropp, /https?:|snyderen|rusj\.no/);
  }
});

test("nothing else Luringen might say is passed on", () => {
  const n = side(SIDER[0]);
  for (const h of ["runde", "slutt", "avslor", "kode", "start.luringen", "Testspiller A", "ABCD2345", "", null, undefined, 7, { h: "start" }]) n.stat.hendelse(h);
  n.fram(1500);
  assert.deepEqual(n.nokler().filter((k) => !/^(side\.luringen|besok|utgave\.|type\.|kilde\.|enhet\.|unik\.)/.test(k)), []);
});

test("silent with Do Not Track, Global Privacy Control or data saving – in both editions", () => {
  for (const url of SIDER) {
    for (const nav of [{ doNotTrack: "1" }, { globalPrivacyControl: true }, { connection: { saveData: true } }]) {
      const n = side(url, { nav });
      n.stat.hendelse("start");
      n.stat.hendelse("ferdig");
      n.fram(60 * MIN);
      assert.equal(n.sendt.length, 0, `${url} ${JSON.stringify(nav)}`);
      assert.deepEqual(n.lagerKall, [], `${url} ${JSON.stringify(nav)}`);
    }
  }
});
