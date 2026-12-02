// Compiles every .js file in the built site (default dist/web) without running it, and fails on
// the first syntax error. One broken shared file (felles/rusj.js) would otherwise take down every
// game in every edition. Run after the build:  node scripts/sjekk-syntaks.mjs [folder]
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const ROT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Every .js file under `mappe`, as absolute paths.
function jsFiler(mappe) {
  const ut = [];
  for (const d of readdirSync(mappe, { withFileTypes: true })) {
    const sti = join(mappe, d.name);
    if (d.isDirectory()) ut.push(...jsFiler(sti));
    else if (d.name.endsWith(".js")) ut.push(sti);
  }
  return ut;
}

// The syntax errors in the .js files under `mappe`: [{ fil, feil }]. The site's scripts are all
// classic scripts (no modules), so each is compiled as one.
export function sjekkSyntaks(mappe) {
  const filer = jsFiler(mappe);
  const feil = [];
  for (const fil of filer) {
    try {
      new vm.Script(readFileSync(fil, "utf8"), { filename: fil });
    } catch (e) {
      feil.push({ fil, feil: String((e && e.message) || e) });
    }
  }
  return { antall: filer.length, feil };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const mappe = resolve(ROT, process.argv[2] || "dist/web");
  const { antall, feil } = sjekkSyntaks(mappe);
  if (!antall) {
    console.error(`✗ Fant ingen .js-filer i ${mappe}`);
    process.exit(1);
  }
  for (const f of feil) console.error(`✗ ${f.fil}: ${f.feil}`);
  if (feil.length) process.exit(1);
  console.log(`✓ ${antall} skriptfiler uten syntaksfeil`);
}
