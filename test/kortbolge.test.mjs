// The vote games say the newest wave of cards their page has (nett.bolge); the rooms Worker turns
// away pages that say less (nett/src/oppsett.js, KORT_BOLGE). A page must never say less than the
// Worker asks for, or no one could play it online.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { KORT_BOLGE } from "../nett/src/oppsett.js";

const rot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the vote games' pages say the wave of cards the rooms Worker asks for", () => {
  for (const spill of ["pekefingeren", "vinglepetter", "sladrehanken"]) {
    const kode = readFileSync(join(rot, "rusj/spill", spill, "spill.js"), "utf8");
    const treff = [...kode.matchAll(/^\s*bolge: (\d+),/gm)];
    assert.equal(treff.length, 1, `${spill}: one bolge in its nett setup`);
    assert.equal(Number(treff[0][1]), KORT_BOLGE[spill], `${spill}: page and rooms Worker agree`);
  }
});
