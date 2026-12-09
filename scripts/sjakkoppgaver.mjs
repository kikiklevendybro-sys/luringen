#!/usr/bin/env node
// Makes Sjakkhesten's daily chess puzzles: rusj/spill/sjakkhesten/data/oppgaver.json (and the same
// file in data.en/ and data.da/, since every edition reads its own folder).
//
// Our own puzzles, from our own games: the game's engine plays itself (spill.js, loaded in node:vm,
// so the rules are exactly the ones on the page), with some noise and a few random moves so that
// both sides make mistakes. Every position of every game goes through an exact mate search. A
// position becomes a puzzle when
//   - the side to move has a forced mate in 1, 2 or 3 – and no shorter one,
//   - exactly one first move forces it,
//   - along the line the phone will show (its longest defence, ties broken by a fixed order), the
//     player's move is the only one that keeps the mate at every step,
//   - it looks like a real game: both sides still have an army, the material is not lopsided, no
//     castling question (the rights are dropped, and no king stands beside a rook on its home square).
//
// One entry: "<board> <side> <moves in UCI>", e.g. "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w d1d8".
// The list is the daily schedule: entry i is the puzzle of day i from 10 December 2026 (spill.js,
// DAG_START), and its difficulty follows the weekday (PLAN below: mate in 1 early in the week, mate
// in 3 at the weekend). FROZEN: entries already in the file are kept as they are – a run only
// appends whole weeks at the end. test/sjakkoppgaver.test.mjs checks every puzzle with its own solver.
//
// Usage: node scripts/sjakkoppgaver.mjs [--uker 60] [--partier 3000] [--fra 0] [--arbeidere 10]
// Adding weeks later: raise --uker and play new games (--fra past the games of earlier runs).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cpus } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import vm from "node:vm";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SPILL = join(ROT, "rusj/spill/sjakkhesten");
const MAPPER = ["data", "data.en", "data.da"];

// The weekday plan (0 = Monday): [mate in n, difficulty band within n (0 easier, 1 harder)].
// The mate lengths are Oppgaver.PLAN in spill.js (checked at the start of a run).
const PLAN = [
  [1, 0],
  [1, 1],
  [2, 0],
  [2, 1],
  [2, 2],
  [3, 0],
  [3, 1],
];
const BAND = { 1: 2, 2: 3, 3: 2 }; // bands per mate length
const DAG_START = Math.floor(Date.UTC(2026, 11, 10) / 86400000); // 10 December 2026, a Thursday
const ukedag = (nr) => (nr + 3) % 7;

function lastSjakk() {
  const k = { window: {}, performance, console, setTimeout, clearTimeout };
  vm.createContext(k);
  vm.runInContext(readFileSync(join(SPILL, "spill.js"), "utf8"), k);
  return k.window.Sjakkhesten;
}

const flagg = (navn, standard) => {
  const i = process.argv.indexOf(navn);
  return i > 0 && Number(process.argv[i + 1]) > 0 ? Number(process.argv[i + 1]) : standard;
};

// ---------- The mate search (attacker = the side to move at the root) ----------

function lagLoser(Sjakk) {
  const { pseudo, gjor, angre, angrepet } = Sjakk;
  const harLovlig = (pos) => {
    const ps = pseudo(pos, [], false);
    const side = pos.side;
    for (let i = 0; i < ps.length; i++) {
      gjor(pos, ps[i]);
      const ok = !angrepet(pos, pos.konge[side], side ^ 1);
      angre(pos);
      if (ok) return true;
    }
    return false;
  };
  // Legal moves, the ones that give check first.
  const ordnet = (pos) => {
    const ps = pseudo(pos, [], false);
    const side = pos.side;
    const sjakk = [], andre = [];
    for (let i = 0; i < ps.length; i++) {
      gjor(pos, ps[i]);
      if (!angrepet(pos, pos.konge[side], side ^ 1)) (angrepet(pos, pos.konge[side ^ 1], side) ? sjakk : andre).push(ps[i]);
      angre(pos);
    }
    return sjakk.concat(andre);
  };
  const tt = new Map();
  // Side to move forces mate within n moves?
  function vinner(pos, n) {
    if (n <= 0) return false;
    const side = pos.side;
    if (n === 1) {
      const ps = pseudo(pos, [], false);
      for (let i = 0; i < ps.length; i++) {
        gjor(pos, ps[i]);
        const ok = !angrepet(pos, pos.konge[side], side ^ 1) && angrepet(pos, pos.konge[side ^ 1], side) && !harLovlig(pos);
        angre(pos);
        if (ok) return true;
      }
      return false;
    }
    const nokkel = pos.h1 + ":" + pos.h2 + ":" + n;
    const kjent = tt.get(nokkel);
    if (kjent !== undefined) return kjent;
    let svar = false;
    for (const m of ordnet(pos)) {
      gjor(pos, m);
      const ok = taper(pos, n);
      angre(pos);
      if (ok) {
        svar = true;
        break;
      }
    }
    if (tt.size > 2e6) tt.clear();
    tt.set(nokkel, svar);
    return svar;
  }
  // The attacker just moved (with n moves allowed, this one included): is every defence lost?
  function taper(pos, n) {
    if (n === 1) return Sjakk.iSjakk(pos) && !harLovlig(pos);
    const ds = Sjakk.lovlige(pos);
    if (!ds.length) return Sjakk.iSjakk(pos);
    for (const d of ds) {
      gjor(pos, d);
      const ok = vinner(pos, n - 1);
      angre(pos);
      if (!ok) return false;
    }
    return true;
  }
  // The shortest forced mate (1–maks), or 0.
  const korteste = (pos, maks) => {
    for (let n = 1; n <= maks; n++) if (vinner(pos, n)) return n;
    return 0;
  };
  // Every first move that forces mate within n.
  const losninger = (pos, n) =>
    Sjakk.lovlige(pos).filter((m) => {
      gjor(pos, m);
      const ok = taper(pos, n);
      angre(pos);
      return ok;
    });
  return { vinner, taper, korteste, losninger, nullstill: () => tt.clear() };
}

// A position that looks like a game: an army on both sides (no lone king, no lone queen), enough
// on the board, and the side to move not more than a rook and a bit ahead.
function naturlig(mat, a) {
  const { m, n } = mat;
  return n[0] + n[1] >= 10 && n[a] >= 4 && n[a ^ 1] >= 4 && m[a] - m[a ^ 1] <= 8;
}
// From here on no position of the game can pass (pieces only ever go).
const forTynt = (mat) => mat.n[0] < 4 || mat.n[1] < 4 || mat.n[0] + mat.n[1] < 10;

// ---------- One position: a puzzle, or null ----------

const VERDI = [0, 1, 3, 3, 5, 9, 0];
function materiale(Sjakk, pos) {
  const m = [0, 0], n = [0, 0], bonder = [0, 0];
  for (let s = 0; s < 120; s++) {
    if (s & 0x88) {
      s += 7;
      continue;
    }
    const p = pos.b[s];
    if (!p || (p & 7) === Sjakk.KONGE) continue;
    m[p >> 3] += VERDI[p & 7];
    n[p >> 3]++;
    if ((p & 7) === Sjakk.BONDE) bonder[p >> 3]++;
  }
  return { m, n, bonder };
}

// Would a player expect castling here? (A king and a rook on their home squares.)
function rokadeSpor(pos) {
  const b = pos.b;
  return (b[4] === 6 && (b[0] === 4 || b[7] === 4)) || (b[116] === 14 && (b[112] === 12 || b[119] === 12));
}

function analyser(Sjakk, L, fenTekst) {
  const pos = Sjakk.lesFen(fenTekst);
  const d = L.korteste(pos, 3);
  if (!d) return null;
  const forste = L.losninger(pos, d);
  if (forste.length !== 1) return null;
  const linje = [forste[0]];
  const side = pos.side;
  // Features for the difficulty (taken along the line).
  const tall = { stille: 0, offer: 0, slag: 0, forsvar: 0, sjakkValg: 0 };
  const merk = (m) => {
    const slatt = pos.b[Sjakk.til(m)];
    const brikke = pos.b[Sjakk.fra(m)] & 7;
    Sjakk.gjor(pos, m);
    const sjakk = Sjakk.iSjakk(pos);
    // A sacrifice: the defender may take the piece, and it is worth more than what it took.
    const tas = Sjakk.lovlige(pos).some((x) => Sjakk.til(x) === Sjakk.til(m));
    Sjakk.angre(pos);
    if (!sjakk && !slatt) tall.stille++;
    if (slatt) tall.slag++;
    if (tas && brikke !== Sjakk.KONGE && VERDI[brikke] > VERDI[slatt & 7]) tall.offer++;
    return { sjakk, slatt: !!slatt, brikke };
  };
  // Checking moves on offer at the start (decoys that do not mate).
  for (const m of Sjakk.lovlige(pos)) {
    Sjakk.gjor(pos, m);
    if (Sjakk.iSjakk(pos)) tall.sjakkValg++;
    Sjakk.angre(pos);
  }
  const nokkel = merk(forste[0]);
  Sjakk.gjor(pos, forste[0]);
  let k = d;
  while (k > 1) {
    // The defender: the longest defences (the attacker then needs all k − 1 moves) ...
    const ds = Sjakk.lovlige(pos);
    tall.forsvar = Math.max(tall.forsvar, ds.length);
    const lengste = ds.filter((x) => {
      Sjakk.gjor(pos, x);
      const kort = L.vinner(pos, k - 2);
      Sjakk.angre(pos);
      return !kort;
    });
    // ... in a fixed order: the biggest capture first, then the move's UCI text ...
    lengste.sort((a, b) => VERDI[pos.b[Sjakk.til(b)] & 7] - VERDI[pos.b[Sjakk.til(a)] & 7] || (Sjakk.uci(a) < Sjakk.uci(b) ? -1 : 1));
    // ... and the first one after which the player again has exactly one move that keeps the mate.
    let valgt = null;
    for (const x of lengste) {
      Sjakk.gjor(pos, x);
      const neste = L.losninger(pos, k - 1);
      Sjakk.angre(pos);
      if (neste.length === 1) {
        valgt = [x, neste[0]];
        break;
      }
    }
    if (!valgt) return null;
    Sjakk.gjor(pos, valgt[0]);
    merk(valgt[1]);
    Sjakk.gjor(pos, valgt[1]);
    linje.push(...valgt);
    k--;
  }
  return { d, linje: linje.map(Sjakk.uci), nokkel, tall };
}

// ---------- A worker: plays games and returns the puzzles in them ----------

function rngFra(fro) {
  return () => {
    fro = (fro + 0x6d2b79f5) | 0;
    let t = Math.imul(fro ^ (fro >>> 15), 1 | fro);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function arbeider({ fra, steg, til }) {
  const { Sjakk, Motor } = lastSjakk();
  const L = lagLoser(Sjakk);
  for (let g = fra; g < til; g += steg) {
    const r = rngFra(0x5eed + g * 7919);
    Motor.nullstill(); // every game the same on every run, whichever worker plays it
    L.nullstill();
    const p = Sjakk.nyttParti();
    const apning = 2 + Math.floor(r() * 7);
    const stil = [0, 1].map(() => ({ dybde: r() < 0.5 ? 2 : 3, stoy: 15 + Math.floor(r() * 70), tabbe: 0.01 + r() * 0.05 }));
    const funn = [];
    const sett = new Set();
    while (!Sjakk.status(p).slutt && p.trekk.length < 220) {
      const mat = materiale(Sjakk, p.pos);
      if (forTynt(mat)) break;
      if (p.trekk.length >= 14 && naturlig(mat, p.pos.side)) {
        const pos = Sjakk.kopi(p.pos);
        if (L.korteste(pos, 3)) {
          // The position as a puzzle: no castling rights, no en passant, the clocks from zero.
          const brett = Sjakk.fen(p.pos).split(" ")[0];
          const fen = `${brett} ${p.pos.side ? "b" : "w"} - - 0 1`;
          const ren = Sjakk.lesFen(fen);
          if (!sett.has(brett) && !rokadeSpor(ren)) {
            sett.add(brett);
            const a = analyser(Sjakk, L, fen);
            if (a) funn.push({ g, ply: p.trekk.length, brett, side: p.pos.side ? "b" : "w", ...a, mat });
          }
        }
      }
      let m;
      if (p.trekk.length < apning) m = p.lovlige[Math.floor(r() * p.lovlige.length)];
      else {
        const s = stil[p.pos.side];
        m = r() < s.tabbe ? p.lovlige[Math.floor(r() * p.lovlige.length)] : Motor.velg(p, { dybde: s.dybde, qsok: true, stoy: s.stoy, fullVindu: true, tilfeldig: r }).trekk;
      }
      Sjakk.spill(p, m);
    }
    parentPort.postMessage({ g, funn });
  }
  parentPort.postMessage({ ferdig: true });
}

// ---------- Choosing and ordering ----------

// Difficulty within a mate length: quiet and sacrificing moves are harder, so are many checks
// to choose from and many defences to see through.
function vansker(o) {
  const t = o.tall;
  return t.stille * 6 + t.offer * 4 + (o.nokkel.sjakk ? 0 : 5) + (o.nokkel.slatt ? 0 : 2) + Math.min(t.sjakkValg, 8) * 0.5 + Math.min(t.forsvar, 30) * 0.1 + (o.nokkel.brikke === 5 ? 0 : 1);
}

function velgOgOrdne(kandidater, gamle, uker) {
  const brukt = new Set(gamle.map((x) => x.split(" ")[0]));
  const r = rngFra(20261210);
  const stokk = (liste) => {
    for (let i = liste.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [liste[i], liste[j]] = [liste[j], liste[i]];
    }
    return liste;
  };
  // A stable order first (game, then ply), so the same games give the same list.
  kandidater.sort((a, b) => a.g - b.g || a.ply - b.ply);
  const per = { 1: [], 2: [], 3: [] };
  for (const o of kandidater) if (naturlig(o.mat, o.side === "w" ? 0 : 1) && !brukt.has(o.brett)) per[o.d].push(o);
  // How many of each length the new days need.
  const dager = [];
  for (let i = gamle.length; i < uker * 7; i++) dager.push(PLAN[ukedag(DAG_START + i)]);
  const trengs = { 1: 0, 2: 0, 3: 0 };
  for (const [d] of dager) trengs[d]++;
  // At most one puzzle per game; the scarce lengths choose first (mate in 3, then 2, then 1).
  const spill = new Set();
  const valgt = {};
  for (const d of [3, 2, 1]) {
    valgt[d] = [];
    for (const o of stokk(per[d].slice())) {
      if (valgt[d].length >= trengs[d]) break;
      if (spill.has(o.g)) continue;
      spill.add(o.g);
      valgt[d].push(o);
    }
  }
  // Within a length: easiest first, cut into the weekday bands, each band in a scrambled order.
  const band = {};
  for (const d of [1, 2, 3]) {
    const liste = valgt[d].map((o) => ({ o, v: vansker(o) })).sort((a, b) => a.v - b.v || a.o.g - b.o.g || a.o.ply - b.o.ply);
    const antall = dager.filter((x) => x[0] === d).reduce((t, x) => ((t[x[1]] = (t[x[1]] || 0) + 1), t), {});
    band[d] = [];
    let fra = 0;
    for (let b = 0; b < BAND[d]; b++) {
      band[d].push(stokk(liste.slice(fra, fra + (antall[b] || 0)).map((x) => x.o)));
      fra += antall[b] || 0;
    }
  }
  const ny = [];
  const mangler = [];
  dager.forEach(([d, b], i) => {
    const o = band[d][b].shift();
    if (!o) mangler.push(gamle.length + i);
    else ny.push(`${o.brett} ${o.side} ${o.linje.join(" ")}`);
  });
  return { ny, mangler, per: { 1: per[1].length, 2: per[2].length, 3: per[3].length } };
}

// ---------- Main ----------

async function hoved() {
  const t0 = Date.now();
  const uker = flagg("--uker", 60);
  const partier = flagg("--partier", 3000);
  const forste = flagg("--fra", 0); // the first game's number: give a new range when adding weeks later
  const arbeidere = flagg("--arbeidere", Math.max(1, Math.min(10, cpus().length - 1)));
  const { Oppgaver } = lastSjakk();
  if (DAG_START !== Oppgaver.DAG_START || PLAN.some(([n], i) => n !== Oppgaver.PLAN[i])) throw new Error("PLAN eller DAG_START er ikke lik den i spill.js (Oppgaver)");
  const fil = join(SPILL, "data/oppgaver.json");
  const gamle = existsSync(fil) ? JSON.parse(readFileSync(fil, "utf8")).dagens : [];
  const dump = process.argv.indexOf("--kandidater"); // only write the candidates to a file (for a look)
  if (gamle.length >= uker * 7 && dump < 0) {
    console.log(`Allerede ${gamle.length} oppgaver (${uker} uker). Ingenting å gjøre.`);
    return;
  }
  // Puzzles already in the list are skipped by their board (the list is kept as it is).
  const kandidater = [];
  let ferdige = 0;
  await Promise.all(
    Array.from({ length: arbeidere }, (_, w) =>
      new Promise((ok, feil) => {
        const wk = new Worker(fileURLToPath(import.meta.url), { workerData: { fra: forste + w, steg: arbeidere, til: forste + partier } });
        wk.on("message", (msg) => {
          if (msg.ferdig) return;
          kandidater.push(...msg.funn);
          if (++ferdige % 500 === 0) process.stdout.write(`  ${ferdige}/${partier} partier, ${kandidater.length} kandidater, ${Math.round((Date.now() - t0) / 1000)} s\n`);
        });
        wk.on("error", feil);
        wk.on("exit", (kode) => (kode ? feil(new Error(`arbeider ${w} stoppet med ${kode}`)) : ok()));
      }),
    ),
  );
  if (dump > 0) {
    writeFileSync(process.argv[dump + 1], JSON.stringify(kandidater));
    console.log(`${kandidater.length} kandidater skrevet til ${process.argv[dump + 1]} (${Math.round((Date.now() - t0) / 1000)} s)`);
    return;
  }
  const { ny, mangler, per } = velgOgOrdne(kandidater, gamle, uker);
  console.log(`Kandidater: ${kandidater.length} (naturlige og nye: matt i 1: ${per[1]}, matt i 2: ${per[2]}, matt i 3: ${per[3]})`);
  if (mangler.length) {
    console.error(`For få oppgaver: ${mangler.length} dager mangler (første: dag ${mangler[0]}). Kjør med flere --partier.`);
    process.exit(1);
  }
  const alle = gamle.concat(ny);
  const tekst = `{\n  "dagens": [\n${alle.map((x) => `    ${JSON.stringify(x)}`).join(",\n")}\n  ]\n}\n`;
  for (const m of MAPPER) {
    mkdirSync(join(SPILL, m), { recursive: true });
    writeFileSync(join(SPILL, m, "oppgaver.json"), tekst);
  }
  const lengde = [0, 0, 0, 0];
  for (const x of alle) lengde[(x.split(" ").length - 1) / 2]++;
  console.log(`Skrev ${alle.length} oppgaver (${ny.length} nye): matt i 1: ${lengde[1]}, i 2: ${lengde[2]}, i 3: ${lengde[3]}. Tid: ${Math.round((Date.now() - t0) / 1000)} s`);
}

if (isMainThread) hoved();
else arbeider(workerData);
