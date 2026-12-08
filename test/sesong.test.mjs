// The season row at the top of the front page («Jul på rusj»): rusj/sesonger.json (the table),
// rusj/portal/sesong.js (when a row and its cards show – pure functions, and the step that shows
// them in the page) and the build's reading of the table (scripts/rusj.mjs: lesSesonger, sesongRad).
// No build and no browser here: test/bygg.test.mjs reads the built pages, test/rusj-e2e.mjs
// (--dato) looks at the row on a phone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { lesSesonger, sesongRad, SESONG_TITTEL_MAKS } from "../scripts/rusj.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const S = createRequire(import.meta.url)(join(ROT, "rusj/portal/sesong.js"));
const TABELL = join(ROT, "rusj/sesonger.json");
// Every game with what the table is checked against (Luringen is not in rusj/spill).
const SPILL = [{ id: "luringen" }];
for (const id of readdirSync(join(ROT, "rusj/spill"))) {
  const fil = join(ROT, "rusj/spill", id, "spill.json");
  if (existsSync(fil)) SPILL.push({ id, alder18: !!JSON.parse(readFileSync(fil, "utf8")).alder18 });
}
const JUL = { fra: "11-15", til: "01-06", spill: [{ id: "julekalenderen", til: "12-24" }, { id: "pakketyven" }, { id: "nissen" }, { id: "nissetrekning" }] };

test("a window: both ends included, the days outside it are outside", () => {
  assert.equal(S.iVindu("03-20", "03-20", "04-10"), true, "the first day");
  assert.equal(S.iVindu("04-01", "03-20", "04-10"), true);
  assert.equal(S.iVindu("04-10", "03-20", "04-10"), true, "the last day");
  assert.equal(S.iVindu("03-19", "03-20", "04-10"), false);
  assert.equal(S.iVindu("04-11", "03-20", "04-10"), false);
  assert.equal(S.iVindu("12-24", "03-20", "04-10"), false);
  assert.equal(S.iVindu("05-17", "05-17", "05-17"), true, "a season of one day");
  assert.equal(S.iVindu("05-18", "05-17", "05-17"), false);
});

test("a window across New Year: 15 November to 6 January", () => {
  for (const dag of ["11-15", "11-30", "12-01", "12-08", "12-24", "12-31", "01-01", "01-06"]) assert.equal(S.iVindu(dag, "11-15", "01-06"), true, dag);
  for (const dag of ["11-14", "01-07", "02-10", "06-23", "10-31"]) assert.equal(S.iVindu(dag, "11-15", "01-06"), false, dag);
});

test("the day is the device's own calendar day; anything that is no day is in no window", () => {
  assert.equal(S.dagTall("11-15"), 1115);
  assert.equal(S.dagTall("01-06"), 106);
  assert.equal(S.dagTall(new Date(2026, 11, 8, 0, 0, 1)), 1208, "just after midnight on the phone");
  assert.equal(S.dagTall(new Date(2027, 0, 6, 23, 59, 59)), 106, "just before midnight on the phone");
  for (const galt of ["13-01", "00-10", "12-32", "1-6", "2026-12-08", "jul", "", null, undefined, 1208, {}]) assert.ok(Number.isNaN(S.dagTall(galt)), `«${galt}»`);
  assert.equal(S.iVindu(new Date(2026, 11, 8), "11-15", "01-06"), true);
  assert.equal(S.iVindu(new Date(2027, 1, 10), "11-15", "01-06"), false);
  assert.equal(S.iVindu("12-08", "11-15", "julaften"), false);
  assert.equal(S.iVindu("12-08", "advent", "01-06"), false);
  assert.equal(S.iVindu("i dag", "11-15", "01-06"), false);
  assert.equal(S.iVindu(new Date("i dag"), "11-15", "01-06"), false);
  assert.equal(S.iVindu("12-08", undefined, undefined), false);
});

test("Christmas: all four from 15 November, Julekalenderen leaves after 24 December, the rest stay to 6 January", () => {
  const alle = ["julekalenderen", "pakketyven", "nissen", "nissetrekning"];
  assert.deepEqual(S.synlige(JUL, "11-14"), []);
  assert.deepEqual(S.synlige(JUL, "11-15"), alle);
  assert.deepEqual(S.synlige(JUL, new Date(2026, 11, 8)), alle, "today, 8 December");
  assert.deepEqual(S.synlige(JUL, "12-24"), alle, "Christmas Eve: the last day of the calendar");
  assert.deepEqual(S.synlige(JUL, "12-25"), alle.slice(1));
  assert.deepEqual(S.synlige(JUL, "12-31"), alle.slice(1));
  assert.deepEqual(S.synlige(JUL, new Date(2027, 0, 1)), alle.slice(1), "New Year's Day");
  assert.deepEqual(S.synlige(JUL, "01-06"), alle.slice(1));
  assert.deepEqual(S.synlige(JUL, "01-07"), []);
  assert.deepEqual(S.synlige(JUL, new Date(2027, 1, 10)), []);
  assert.deepEqual(S.synlige(JUL, "07-01"), []);
});

test("fewer than two games left on a day: no row", () => {
  assert.equal(S.MINST, 2);
  const to = { fra: "11-15", til: "01-06", spill: [{ id: "julekalenderen", til: "12-24" }, { id: "nissen" }] };
  assert.deepEqual(S.synlige(to, "12-24"), ["julekalenderen", "nissen"]);
  assert.deepEqual(S.synlige(to, "12-25"), [], "one game is no row");
  // A game that comes in later, with a first day of its own.
  const sent = { fra: "11-15", til: "01-06", spill: [{ id: "a" }, { id: "b", fra: "12-20" }, { id: "c", fra: "12-27", til: "01-02" }] };
  assert.deepEqual(S.synlige(sent, "12-01"), [], "only a");
  assert.deepEqual(S.synlige(sent, "12-20"), ["a", "b"]);
  assert.deepEqual(S.synlige(sent, "12-31"), ["a", "b", "c"]);
  assert.deepEqual(S.synlige(sent, "01-03"), ["a", "b"]);
});

// A stand-in for the page: a season row with its cards, as the build writes them.
function side(rader) {
  const el = (dataset, barn = []) => ({ dataset, hidden: true, querySelectorAll: (sel) => (sel === "li[data-id]" ? barn.filter((b) => b.dataset.id) : []) });
  const alle = rader.map((r) => {
    const kort = r.kort.map((k) => el(k));
    kort.push({ dataset: {}, hidden: false }); // the link to the collection: no game, never touched
    return Object.assign(el({ sesong: r.id, fra: r.fra, til: r.til }, kort), { kort });
  });
  return { rader: alle, querySelectorAll: (sel) => (sel === "[data-sesong]" ? alle : []) };
}

test("the page: the row is shown inside the window and hidden outside it, each card by its own window", () => {
  const doc = side([{ id: "jul", fra: "11-15", til: "01-06", kort: [{ id: "julekalenderen", til: "12-24" }, { id: "pakketyven" }, { id: "nissen" }, { id: "nissetrekning" }] }]);
  const [rad] = doc.rader;
  const skjult = () => rad.kort.map((k) => k.hidden);
  assert.equal(rad.hidden, true, "hidden as the build writes it");
  S.vis("12-08", doc);
  assert.equal(rad.hidden, false);
  assert.deepEqual(skjult(), [false, false, false, false, false]);
  S.vis(new Date(2026, 11, 26), doc);
  assert.equal(rad.hidden, false);
  assert.deepEqual(skjult(), [true, false, false, false, false], "Julekalenderen is gone on 26 December");
  S.vis("02-10", doc);
  assert.equal(rad.hidden, true, "out of season: hidden again");
  S.vis(new Date(2027, 10, 15), doc);
  assert.equal(rad.hidden, false, "and back next November");
  assert.deepEqual(skjult(), [false, false, false, false, false]);
  // An edition with two of the games: after Christmas Eve only one is left, so the row goes.
  const lite = side([{ id: "jul", fra: "11-15", til: "01-06", kort: [{ id: "julekalenderen", til: "12-24" }, { id: "nissen" }] }]);
  S.vis("12-24", lite);
  assert.equal(lite.rader[0].hidden, false);
  S.vis("12-25", lite);
  assert.equal(lite.rader[0].hidden, true);
  // A page without a season row: nothing to do, nothing goes wrong.
  S.vis("12-08", side([]));
});

test("the table (rusj/sesonger.json): reads clean against the real games; Christmas as agreed", () => {
  const sesonger = lesSesonger(TABELL, SPILL);
  const jul = sesonger.find((s) => s.id === "jul");
  assert.ok(jul, "julen mangler");
  assert.deepEqual([jul.fra, jul.til], ["11-15", "01-06"]);
  assert.deepEqual(jul.spill, [{ id: "julekalenderen", til: "12-24" }, { id: "pakketyven" }, { id: "nissen" }, { id: "nissetrekning" }]);
  assert.deepEqual(jul.tittel, { nb: "Jul på rusj", en: "Christmas on rusj", da: "Jul på rusj" });
  assert.deepEqual(jul.samling, { nb: { slug: "juleleker", tekst: "Alle julelekene" } });
  assert.ok(existsSync(join(ROT, "rusj/samlinger/juleleker.json")), "samlingen raden lenker til");
  // No season holds an 18+ game, and no two seasons show at once.
  const atten = new Set(SPILL.filter((g) => g.alder18).map((g) => g.id));
  assert.ok(atten.size > 5, "fant ikke 18+-spillene");
  for (const s of sesonger) for (const x of s.spill) assert.ok(!atten.has(x.id), `${s.id}: ${x.id} er 18+`);
  for (const a of sesonger) for (const b of sesonger) if (a !== b) assert.ok(!S.iVindu(a.fra, b.fra, b.til), `${a.id} og ${b.id} overlapper`);
  // What the page will show on a few days, from the table itself.
  assert.deepEqual(S.synlige(jul, "12-08"), ["julekalenderen", "pakketyven", "nissen", "nissetrekning"]);
  assert.deepEqual(S.synlige(jul, "12-25"), ["pakketyven", "nissen", "nissetrekning"]);
  assert.deepEqual(S.synlige(jul, "01-07"), []);
});

test("the build refuses an 18+ game in a season row – and everything else that would not work", () => {
  const rot = mkdtempSync(join(tmpdir(), "rusj-sesong-"));
  const fil = join(rot, "sesonger.json");
  const spill = [{ id: "nissen" }, { id: "pakketyven" }, { id: "julekalenderen" }, { id: "ringen", alder18: true }, { id: "sauen" }];
  const jul = { id: "jul", fra: "11-15", til: "01-06", ikon: "🎄", tittel: { nb: "Jul på rusj", en: "Christmas on rusj" }, spill: [{ id: "julekalenderen", til: "12-24" }, "pakketyven", "nissen"] };
  const les = (...sesonger) => {
    writeFileSync(fil, JSON.stringify({ sesonger }));
    return lesSesonger(fil, spill);
  };
  try {
    assert.deepEqual(lesSesonger(join(rot, "finnes-ikke.json"), spill), [], "ingen fil: ingen rader");
    assert.deepEqual(les(jul), [{ id: "jul", fra: "11-15", til: "01-06", ikon: "🎄", tittel: { nb: "Jul på rusj", en: "Christmas on rusj" }, spill: [{ id: "julekalenderen", til: "12-24" }, { id: "pakketyven" }, { id: "nissen" }], samling: {} }]);
    // Never an 18+ game: as a name or as an entry with a window.
    assert.throws(() => les({ ...jul, spill: ["nissen", "ringen"] }), /jul: «ringen» er et 18\+-spill og kan aldri stå i en sesongrad/);
    assert.throws(() => les({ ...jul, spill: ["nissen", "pakketyven", { id: "ringen", til: "12-24" }] }), /«ringen» er et 18\+-spill/);
    assert.throws(() => les({ ...jul, spill: ["nissen", "finnesikke"] }), /ukjent spill «finnesikke»/);
    assert.throws(() => les({ ...jul, spill: ["nissen", "nissen"] }), /«nissen» står to ganger/);
    assert.throws(() => les({ ...jul, spill: ["nissen"] }), /"spill" må ha minst 2 spill/);
    // Days that are no days, and a game's window outside its season.
    assert.throws(() => les({ ...jul, fra: "15. november" }), /"fra" må være en dag skrevet "MM-DD"/);
    // A day that is on no calendar is no day (29 February is one).
    for (const galt of ["02-30", "04-31", "06-31", "11-31"]) assert.throws(() => les({ ...jul, fra: galt }), /"fra" må være en dag skrevet "MM-DD"/, galt);
    assert.doesNotThrow(() => les({ ...jul, fra: "02-29", til: "03-10", spill: ["nissen", "pakketyven"] }));
    assert.throws(() => les({ ...jul, til: "13-06" }), /"til" må være en dag/);
    assert.throws(() => les({ ...jul, spill: ["nissen", { id: "pakketyven", til: "24-12" }] }), /«pakketyven»: "til" må være en dag skrevet "MM-DD"/);
    assert.throws(() => les({ ...jul, spill: ["nissen", { id: "pakketyven", til: "02-01" }] }), /«pakketyven»: "til" \(02-01\) er utenfor sesongen \(11-15 til 01-06\)/);
    assert.throws(() => les({ ...jul, spill: ["nissen", { id: "pakketyven", fra: "11-01" }] }), /"fra" \(11-01\) er utenfor sesongen/);
    // Headings: Norwegian always, only editions that exist, one line.
    assert.throws(() => les({ ...jul, tittel: { en: "Christmas on rusj" } }), /mangler "tittel" på nb/);
    assert.throws(() => les({ ...jul, tittel: { nb: "Jul på rusj", sv: "Jul på rusj" } }), /ukjent språk «sv»/);
    assert.throws(() => les({ ...jul, tittel: { nb: "J".repeat(SESONG_TITTEL_MAKS + 1) } }), /tittelen på nb mangler eller er over/);
    assert.throws(() => les({ ...jul, samling: { nb: { slug: "juleleker" } } }), /"samling" på nb må være/);
    assert.throws(() => les({ ...jul, id: "Jul!" }), /mangler "id"/);
    assert.throws(() => les(jul, jul), /jul: står to ganger/);
    // One row at a time: two seasons never share a day.
    const romjul = { ...jul, id: "romjul", fra: "12-27", til: "12-30", spill: ["sauen", "nissen"] };
    assert.throws(() => les(jul, romjul), /romjul: overlapper med sesongen «jul»/);
    assert.throws(() => les(romjul, jul), /jul: overlapper med sesongen «romjul»/);
    const paske = { id: "paske", fra: "03-20", til: "04-10", tittel: { nb: "Påske på rusj" }, spill: ["sauen", "nissen"] };
    assert.deepEqual(les(jul, paske).map((s) => s.id), ["jul", "paske"], "a new season is a new entry – no code");
    writeFileSync(fil, "{ikke json");
    assert.throws(() => lesSesonger(fil, spill), /ugyldig JSON/);
    writeFileSync(fil, JSON.stringify({ sesong: [] }));
    assert.throws(() => lesSesonger(fil, spill), /mangler "sesonger"/);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});

test("an edition shows the games it has, under its own names – and no row with fewer than two, or without a heading", () => {
  const [jul] = lesSesonger(TABELL, SPILL);
  const en = [
    { id: "nissetrekning", navn: "Secret Santa", url: "/en/secret-santa-draw/" },
    { id: "fireren", navn: "Fourby", url: "/en/fourby/" },
    { id: "julekalenderen", navn: "Advent Calendar", url: "/en/advent-calendar/" },
    { id: "nissen", navn: "The Almond", url: "/en/the-almond/" },
  ];
  const rad = sesongRad(jul, en, "en");
  assert.equal(rad.tittel, "Christmas on rusj");
  assert.deepEqual(rad.spill.map((x) => [x.id, x.m.navn, x.til || ""]), [["julekalenderen", "Advent Calendar", "12-24"], ["nissen", "The Almond", ""], ["nissetrekning", "Secret Santa", ""]], "the table's order, the edition's names");
  assert.equal(rad.samling, null, "no collection page in English: no link");
  assert.deepEqual([rad.id, rad.fra, rad.til], ["jul", "11-15", "01-06"]);
  assert.deepEqual(sesongRad(jul, en, "nb").samling, { slug: "juleleker", tekst: "Alle julelekene" });
  // Two of the games: a row. One, or none: no row.
  assert.deepEqual(sesongRad(jul, en.slice(0, 3), "en").spill.map((x) => x.id), ["julekalenderen", "nissetrekning"]);
  assert.equal(sesongRad(jul, en.slice(0, 2), "en"), null, "only Secret Santa");
  assert.equal(sesongRad(jul, [], "da"), null);
  // An edition the season has no heading for (17 May in Danish): no row, whatever games it has.
  assert.equal(sesongRad({ ...jul, tittel: { nb: "Jul på rusj" } }, en, "en"), null);
  // Never an 18+ game, even if the table were to slip one past the reader.
  const medAtten = sesongRad(jul, en.map((m) => (m.id === "nissen" ? { ...m, alder18: true } : m)), "en");
  assert.deepEqual(medAtten.spill.map((x) => x.id), ["julekalenderen", "nissetrekning"]);
  assert.equal(sesongRad(jul, en.slice(0, 3).map((m) => (m.id === "nissetrekning" ? { ...m, alder18: true } : m)), "en"), null);
});
