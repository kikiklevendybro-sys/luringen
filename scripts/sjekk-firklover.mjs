#!/usr/bin/env node
// Firkløveren: checks the daily clovers the way the game reads them.
//
//   node scripts/sjekk-firklover.mjs                         every edition (data/, data.en/, data.da/)
//   node scripts/sjekk-firklover.mjs --sprak en              one edition
//   node scripts/sjekk-firklover.mjs --sprak en --ny a.json [--ny b.json]
//        new puzzles, checked as if appended to the edition's list (in the order given)
//   --stille                                                 errors only, no warnings
//
// A file given with --ny holds a list; each entry is a clover as in klovere.json (four { t, o }
// groups) or { "k": <clover>, "n": ["", "", "note", "note"] }. A note explains a wordplay group:
// for «Skjuler et dyr» / «Hides an animal» / «Begynner med et tall» … it lists the four hidden
// parts in the order of the words («mus, sau, ku, rev»), and the checker finds each part where
// the theme says (anywhere / at the start / at the end).
//
// Errors (✗, exit code 1):
//   - the game's own check (window.Firklover.sjekkKlover in spill.js): four groups of four, a theme
//     of at most 40 characters, words without spaces of at most 12 characters, sixteen different
//     words after the game's normalising (case and accents);
//   - only the fields t and o; four different themes; the theme starts with a capital or a digit;
//     the edition's own quote marks («…» nb, ‘…’ en, »…« da);
//   - solvable: the four groups, guessed as the game grades them (vurder/status), win with no
//     mistakes;
//   - letter puzzles that can be checked by machine: a palindrome group, «Skjuler «x»», «Begynner
//     med «x»», «Ender på «x»», anagrams, «Hidden in ‘x’», hidden parts from a note. A word in
//     ANOTHER group that fits the same letter rule is an error too (two answers);
//   - the same four words as another group anywhere in the edition, the same clover twice, and
//     for new clovers: three or more words shared with another group (a near duplicate).
// Warnings (⚠, look at them): a word that the edition already files under one of the other themes
// of the same clover; «Ord foran «-x»» / «Before ‘x’» where a word of another group also makes a
// known word (dictionary: the edition's clovers and word bank, for English also
// /usr/share/dict/words); a word used in many clovers; a theme used many times.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SPILL = join(ROT, "rusj/spill/firklover");
const MAPPE = { nb: "data", en: "data.en", da: "data.da" };
const BANK = { nb: "data/kategorier", en: "data/kategorier.en", da: "data/kategorier.da" };
// The clovers written before this checker existed: their old red herrings are warnings, not errors.
const GAMLE = { nb: 126, en: 100, da: 100 };

// ---------- Arguments ----------
const arg = process.argv.slice(2);
const verdier = (navn) => arg.flatMap((a, i) => (a === navn && arg[i + 1] ? [arg[i + 1]] : []));
const sprakene = verdier("--sprak").length ? verdier("--sprak") : ["nb", "en", "da"];
const nyeFiler = verdier("--ny");
const stille = arg.includes("--stille");
if (nyeFiler.length && sprakene.length !== 1) {
  console.error("--ny needs exactly one --sprak");
  process.exit(2);
}

// ---------- The game's engine ----------
const kontekst = { window: {}, console };
vm.createContext(kontekst);
vm.runInContext(readFileSync(join(SPILL, "spill.js"), "utf8"), kontekst);
const M = kontekst.window.Firklover;
const norm = (o) => M.normaliser(o);

// ---------- Language rules ----------
const TALL = {
  nb: "null en ett to tre fire fem seks sju syv åtte ni ti elleve tolv tretten fjorten femten seksten sytten atten nitten tjue tretti førti femti seksti sytti åtti nitti hundre tusen",
  en: "zero nought one two three four five six seven eight nine ten eleven twelve thirteen fifteen twenty thirty forty fifty sixty hundred thousand",
  da: "nul en et to tre fire fem seks syv otte ni ti elleve tolv tretten fjorten femten seksten sytten atten nitten tyve tredive fyrre halvtreds tres halvfjerds firs halvfems hundrede tusind",
};
const Q = { nb: ["«", "»"], en: ["‘", "’"], da: ["»", "«"] };
// The quoted part of a theme in the edition's marks, without a leading/trailing hyphen.
function sitat(t, sprak) {
  const [a, b] = Q[sprak];
  const i = t.indexOf(a);
  const j = t.indexOf(b, i + 1);
  return i >= 0 && j > i ? t.slice(i + 1, j).replace(/^-|-$/g, "") : null;
}
// What kind of letter rule a theme states. Returns { type, x } or null.
function regel(t, sprak) {
  const x = sitat(t, sprak);
  const lav = t.toLowerCase();
  const tests = {
    nb: [
      ["foran", /^ord foran «/], ["etter", /^ord etter «/], ["skjulerLit", /^skjuler «/], ["starterLit", /^begynner med «/],
      ["enderLit", /^ender på «/], ["rim", /^rimer på «/], ["anagram", /^anagram(mer)? (av|for|til) «/],
      ["palindrom", /^(leses likt begge veier|palindrom(er)?)$/], ["gjemtI", /^gjemt i «/],
      ["skjulerKat", /^skjuler (et|en|ei) /], ["starterKat", /^begynner med (et|en|ei) /], ["enderKat", /^ender på (et|en|ei) /],
    ],
    en: [
      ["foran", /^before ‘/], ["etter", /^after ‘/], ["skjulerLit", /^hides ‘/], ["starterLit", /^starts with ‘/],
      ["enderLit", /^ends with ‘/], ["rim", /^rhymes with ‘/], ["anagram", /^anagrams? of ‘/], ["palindrom", /^palindromes?$/],
      ["gjemtI", /^hidden in ‘/], ["skjulerKat", /^hides (a|an) /], ["starterKat", /^starts with (a|an) /], ["enderKat", /^ends with (a|an) /],
    ],
    da: [
      ["foran", /^ord foran »/], ["etter", /^ord efter »/], ["skjulerLit", /^skjuler »/], ["starterLit", /^begynder med »/],
      ["enderLit", /^ender på »/], ["rim", /^rimer på »/], ["anagram", /^anagrammer (af|for|til) »/], ["palindrom", /^palindromer$/],
      ["gjemtI", /^gemt i »/], ["skjulerKat", /^skjuler (et|en) /], ["starterKat", /^begynder med (et|en) /], ["enderKat", /^ender på (et|en) /],
    ],
  }[sprak];
  for (const [type, re] of tests) if (re.test(lav)) return { type, x: x && norm(x) };
  return null;
}
const sortert = (s) => [...s].sort().join("");
const erPalindrom = (o) => o.length > 1 && o === [...o].reverse().join("");
const passer = { skjulerLit: (o, x) => o.includes(x) && o !== x, starterLit: (o, x) => o.startsWith(x) && o !== x, enderLit: (o, x) => o.endsWith(x) && o !== x };

// ---------- Dictionary for the compound warnings ----------
function ordbok(sprak, alleKlovere) {
  const sett = new Set();
  const legg = (o) => o && sett.add(norm(o));
  const mappe = join(ROT, BANK[sprak]);
  if (existsSync(mappe))
    for (const f of readdirSync(mappe).filter((f) => f.endsWith(".json"))) {
      const d = JSON.parse(readFileSync(join(mappe, f), "utf8"));
      for (const e of d.ord || []) [e.o, e.h, e.l].forEach((s) => String(s || "").split(/[\s,–-]+/).forEach(legg));
    }
  for (const k of alleKlovere) for (const g of k) g.o.forEach(legg);
  if (sprak === "en" && existsSync("/usr/share/dict/words"))
    for (const o of readFileSync("/usr/share/dict/words", "utf8").split("\n")) if (o && o === o.toLowerCase()) sett.add(o);
  return sett;
}

// ---------- One edition ----------
let feilTotalt = 0;
let varslerTotalt = 0;

for (const sprak of sprakene) {
  const fil = join(SPILL, MAPPE[sprak], "klovere.json");
  const gamle = JSON.parse(readFileSync(fil, "utf8")).dagens;
  const liste = gamle.map((k, i) => ({ k, n: [], hvor: `nr. ${i + 1}`, ny: i >= GAMLE[sprak] }));
  for (const f of nyeFiler) {
    const innhold = JSON.parse(readFileSync(f, "utf8"));
    const rader = Array.isArray(innhold) ? innhold : innhold.dagens;
    rader.forEach((r, i) => {
      const k = Array.isArray(r) ? r : r.k;
      liste.push({ k, n: (r && r.n) || [], hvor: `${f.split("/").pop()} #${i + 1} (nr. ${liste.length + 1})`, ny: true });
    });
  }
  const feil = [];
  const varsler = [];
  const F = (p, m) => (p.ny ? feil : varsler).push(`${p.hvor}: ${m}`);
  const FF = (p, m) => feil.push(`${p.hvor}: ${m}`); // an error for old and new clovers alike
  const V = (p, m) => p.ny && varsler.push(`${p.hvor}: ${m}`);

  // Which themes each word is filed under in the whole edition (for the second-answer warning).
  const temaerFor = new Map();
  for (const { k } of liste)
    if (Array.isArray(k))
      for (const g of k) if (g && Array.isArray(g.o)) for (const o of g.o) {
        const n = norm(o);
        if (!temaerFor.has(n)) temaerFor.set(n, new Set());
        temaerFor.get(n).add(String(g.t).toLowerCase());
      }
  const bok = ordbok(sprak, liste.map((p) => p.k).filter((k) => Array.isArray(k) && k.every((g) => g && Array.isArray(g.o))));

  const grupper = []; // { ord: Set, nokkel, t, p }
  const kloverNokler = new Map();
  const ordBruk = new Map();
  const temaBruk = new Map();

  for (const p of liste) {
    const k = p.k;
    const motor = M.sjekkKlover(k);
    if (motor.length) {
      motor.forEach((m) => FF(p, m));
      continue;
    }
    // Only t and o, four themes, capitals and quote marks.
    k.forEach((g) => {
      const felt = Object.keys(g).sort().join(",");
      if (felt !== "o,t") FF(p, `«${g.t}»: unknown fields (${felt})`);
      if (!/^[\p{Lu}0-9]/u.test(g.t)) F(p, `«${g.t}» must start with a capital`);
      if (sprak === "en" && /[«»"]/.test(g.t)) F(p, `«${g.t}»: use ‘…’ in English`);
      if (sprak === "nb" && /[‘’"]/.test(g.t)) F(p, `«${g.t}»: use «…» in Norwegian`);
      if (sprak === "da" && (/[‘’"]/.test(g.t) || /«[^»]*»/.test(g.t))) F(p, `«${g.t}»: use »…« in Danish`);
    });
    if (new Set(k.map((g) => g.t.toLowerCase())).size !== 4) FF(p, "two groups have the same theme");

    // Solvable the way the game grades: each group as one guess is that group, and the four win.
    const losning = [0, 1, 2, 3].map((g) => [0, 1, 2, 3].map((i) => g * 4 + i));
    losning.forEach((gjett, g) => {
      const v = M.vurder(gjett);
      if (v.gruppe !== g) FF(p, `group ${g + 1} is not graded as one group`);
    });
    const st = M.status(losning);
    if (!st.vunnet || st.feil) FF(p, "the four groups do not win the game");

    // Letter rules that can be checked by machine.
    const alleOrd = k.map((g) => g.o.map(norm));
    k.forEach((g, gi) => {
      const r = regel(g.t, sprak);
      const ord = alleOrd[gi];
      const andre = alleOrd.filter((_, j) => j !== gi).flat();
      const notat = String(p.n[gi] || "").trim();
      const deler = notat ? notat.split(/\s*[,;]\s*/).map(norm) : [];
      if (!r) return;
      if (r.type === "palindrom") {
        ord.forEach((o) => !erPalindrom(o) && F(p, `«${o}» is not a palindrome («${g.t}»)`));
        andre.forEach((o) => erPalindrom(o) && F(p, `«${o}» in another group is a palindrome too («${g.t}»)`));
      }
      if (passer[r.type] && r.x) {
        ord.forEach((o) => !passer[r.type](o, r.x) && F(p, `«${o}» does not fit «${g.t}»`));
        andre.forEach((o) => passer[r.type](o, r.x) && F(p, `«${o}» in another group also fits «${g.t}»`));
      }
      if (r.type === "anagram" && r.x) {
        ord.forEach((o) => (sortert(o) !== sortert(r.x) || o === r.x) && F(p, `«${o}» is not an anagram of «${r.x}»`));
        andre.forEach((o) => sortert(o) === sortert(r.x) && F(p, `«${o}» in another group is an anagram of «${r.x}» too`));
      }
      if (r.type === "gjemtI" && r.x) {
        ord.forEach((o) => !r.x.includes(o) && F(p, `«${o}» is not hidden in «${r.x}»`));
        andre.forEach((o) => o.length > 2 && r.x.includes(o) && F(p, `«${o}» in another group is hidden in «${r.x}» too`));
      }
      if (r.type === "rim" && r.x) ord.forEach((o) => o === r.x && F(p, `«${o}» is the rhyme word itself`));
      if (["skjulerKat", "starterKat", "enderKat"].includes(r.type)) {
        const lit = norm(g.t.split(" ").pop());
        const sjekk = { skjulerKat: "skjulerLit", starterKat: "starterLit", enderKat: "enderLit" }[r.type];
        if (deler.length === 4) {
          deler.forEach((d, i) => !passer[sjekk](ord[i], d) && F(p, `«${ord[i]}» does not hold «${d}» where «${g.t}» says`));
          if (r.type === "skjulerKat" && sprak === "nb" && /tall$/.test(g.t)) deler.forEach((d) => !TALL.nb.split(" ").includes(d) && F(p, `«${d}» is not a number word`));
          if (r.type === "skjulerKat" && sprak === "da" && /tal$/.test(g.t)) deler.forEach((d) => !TALL.da.split(" ").includes(d) && F(p, `«${d}» is not a number word`));
          if (r.type === "skjulerKat" && sprak === "en" && /number$/.test(g.t)) deler.forEach((d) => !TALL.en.split(" ").includes(d) && F(p, `«${d}» is not a number word`));
          andre.forEach((o) => deler.some((d) => d.length > 2 && passer[sjekk](o, d)) && V(p, `«${o}» in another group also holds one of «${notat}» («${g.t}»)`));
        } else if (ord.every((o) => passer[sjekk](o, lit))) {
          andre.forEach((o) => passer[sjekk](o, lit) && F(p, `«${o}» in another group also fits «${g.t}»`));
        } else if (p.ny && notat === "" && nyeFiler.length) {
          feil.push(`${p.hvor}: «${g.t}» needs a note with the four hidden parts`);
        }
        // Numbers are a closed list: a number in a word of another group is a second answer.
        const tallListe = TALL[sprak].split(" ");
        const tallTema = { nb: /tall$/, en: /number$/, da: /tal$/ }[sprak].test(g.t);
        if (tallTema) andre.forEach((o) => tallListe.some((d) => d.length > 2 && passer[sjekk](o, d)) && V(p, `«${o}» in another group also holds a number («${g.t}»)`));
      }
      // Compounds: a word of another group that also makes a known word with the keyword.
      if ((r.type === "foran" || r.type === "etter") && r.x) {
        const lag = (o) => (r.type === "foran" ? [o + r.x, o + "e" + r.x, o + "s" + r.x] : [r.x + o, r.x + "e" + o, r.x + "s" + o]);
        andre.forEach((o) => {
          const treff = lag(o).find((s) => bok.has(s));
          if (treff) V(p, `«${o}» in another group also makes «${treff}» («${g.t}»)`);
        });
        ord.forEach((o) => o === r.x && F(p, `«${o}» is the keyword itself`));
      }
    });

    // A word the edition already files under one of this clover's other themes.
    k.forEach((g, gi) =>
      g.o.forEach((o) => {
        const har = temaerFor.get(norm(o)) || new Set();
        k.forEach((h, hi) => hi !== gi && har.has(h.t.toLowerCase()) && V(p, `«${o}» (${g.t}) is filed under «${h.t}» elsewhere`));
      }),
    );

    // Duplicates and near duplicates across the edition.
    const kn = k.map((g) => g.o.map(norm).sort().join(",")).sort().join("|");
    if (kloverNokler.has(kn)) FF(p, `the same clover as ${kloverNokler.get(kn)}`);
    kloverNokler.set(kn, p.hvor);
    for (const g of k) {
      const ord = new Set(g.o.map(norm));
      const nokkel = [...ord].sort().join(",");
      for (const h of grupper) {
        if (h.nokkel === nokkel) {
          (p.ny || h.p.ny ? feil : varsler).push(`${p.hvor}: «${g.t}» has the same four words as «${h.t}» in ${h.p.hvor}`);
          continue;
        }
        const felles = [...ord].filter((o) => h.ord.has(o)).length;
        if (felles >= 3 && p.ny) feil.push(`${p.hvor}: «${g.t}» shares ${felles} words with «${h.t}» in ${h.p.hvor} (near duplicate)`);
      }
      grupper.push({ ord, nokkel, t: g.t, p });
      for (const o of ord) ordBruk.set(o, (ordBruk.get(o) || 0) + 1);
      const t = g.t.toLowerCase();
      temaBruk.set(t, [...(temaBruk.get(t) || []), p]);
    }
  }
  // Variety: words and themes used very often.
  for (const [o, n] of ordBruk) if (n > 4) varsler.push(`«${o}» is used in ${n} groups`);
  for (const [t, ps] of temaBruk) if (ps.length > 3 && ps.some((p) => p.ny)) varsler.push(`the theme «${t}» is used ${ps.length} times`);

  const nyeAntall = liste.filter((p) => p.ny).length;
  console.log(`\n${sprak}: ${liste.length} clovers (${nyeAntall} checked as new) – ${feil.length} errors, ${varsler.length} warnings`);
  for (const m of feil) console.log(`  ✗ ${m}`);
  if (!stille) for (const m of varsler) console.log(`  ⚠ ${m}`);
  feilTotalt += feil.length;
  varslerTotalt += varsler.length;
}
console.log(`\n${feilTotalt ? "✗" : "✓"} ${feilTotalt} errors, ${varslerTotalt} warnings`);
process.exit(feilTotalt ? 1 : 0);
