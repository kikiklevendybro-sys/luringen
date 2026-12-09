// Older phones: Safari before 16.4 (an iPhone on iOS 15, or one not updated past 16.3) cannot even
// load a script with a regex lookbehind – the whole file fails, the game on one phone with it. The
// same goes for the /v flag (Safari 17). Named groups are kept out too, so no regex needs more than
// the plain features every phone has. Checked over every script the pages load: the kit, the
// portal, the games (rusj/) and Luringen (src/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROT = join(import.meta.dirname, "..");

function skript(mappe) {
  const ut = [];
  for (const x of readdirSync(mappe, { withFileTypes: true })) {
    const sti = join(mappe, x.name);
    if (x.isDirectory()) ut.push(...skript(sti));
    else if (x.name.endsWith(".js")) ut.push(sti);
  }
  return ut;
}

// A regex literal where an expression may start: «/…/flags» after an operator, an arrow, a bracket or a keyword
// (a path in a comment, «/en/advent-calendar/», has no flags: only dgimsuyv count).
const LITERAL = /(?:^|[(,=:[!&|?{};>+\-*%~^]|\b(?:return|typeof|case|in|of|void|await|yield|else|do))\s*\/((?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+)\/([\w$]*)/gm;
// new RegExp(…, "…v…")
const KONSTRUKTOR = /\bRegExp\([^;]*?,\s*(["'`])[a-z]*v[a-z]*\1\s*\)/g;

// What in this source would stop an older phone, line by line.
function finn(kilde) {
  const funn = [];
  const linje = (i) => kilde.slice(0, i).split("\n").length;
  for (const m of kilde.matchAll(/\(\?<[=!]/g)) funn.push([linje(m.index), "lookbehind"]);
  for (const m of kilde.matchAll(/\(\?<[A-Za-z_$]|\\k<[A-Za-z_$]/g)) funn.push([linje(m.index), "named group"]);
  for (const m of kilde.matchAll(LITERAL)) if (/^[dgimsuyv]*v[dgimsuyv]*$/.test(m[2])) funn.push([linje(m.index), "flag v"]);
  for (const m of kilde.matchAll(KONSTRUKTOR)) funn.push([linje(m.index), "flag v"]);
  return funn;
}

test("the check finds what it is for – and not division or text", () => {
  assert.deepEqual(finn('const x = s.replace(/(?<![a-z])b/g, "");'), [[1, "lookbehind"]]);
  assert.deepEqual(finn("const x =\n  /(?<=a)b/;"), [[2, "lookbehind"]]);
  assert.deepEqual(finn('new RegExp("(?<=a)b")'), [[1, "lookbehind"]]);
  assert.deepEqual(finn("const m = /(?<aar>\\d{4})/.exec(s);"), [[1, "named group"]]);
  assert.deepEqual(finn("if (/[\\p{L}--[a-z]]/v.test(s)) {}"), [[1, "flag v"]]);
  assert.deepEqual(finn("return /a/gv;"), [[1, "flag v"]]);
  assert.deepEqual(finn('const r = new RegExp(kilde, "gv");'), [[1, "flag v"]]);
  assert.deepEqual(finn("xs.some((s) => /a/v.test(s));"), [[1, "flag v"]]);
  assert.deepEqual(finn("xs.some(s=>/a/v.test(s));"), [[1, "flag v"]]);
  assert.deepEqual(finn("const ok = await /a/v.test(s);"), [[1, "flag v"]]);
  assert.deepEqual(finn("const a = b / c / v;"), [], "division");
  assert.deepEqual(finn("// rusj.no/julekalenderen/#luke-7, /en/advent-calendar/#door-7."), [], "a path in a comment");
  assert.deepEqual(finn('const t = s.replace(/[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]|[\\uD800-\\uDFFF]/g, (m) => (m.length === 2 ? m : ""));'), []);
  assert.deepEqual(finn("const a = /(?:x)(?=y)(?!z)/giu;"), [], "lookahead and plain groups are fine");
});

test("no script a page loads has a regex lookbehind, a named group or the /v flag (older Safari cannot load it)", () => {
  const filer = [...skript(join(ROT, "rusj")), ...skript(join(ROT, "src"))];
  assert.ok(filer.length > 100, `${filer.length} scripts`);
  assert.ok(filer.some((f) => f.endsWith(join("kit", "rusj.js"))) && filer.some((f) => f.endsWith(join("lognhalsen", "spill.js"))));
  const funn = filer.flatMap((f) => finn(readFileSync(f, "utf8")).map(([n, hva]) => `${relative(ROT, f)}:${n} ${hva}`));
  assert.deepEqual(funn, []);
});
