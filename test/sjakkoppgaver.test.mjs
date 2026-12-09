// Sjakkhesten, «Dagens sjakkoppgave»: every puzzle in rusj/spill/sjakkhesten/data/oppgaver.json is
// checked with a solver of this test's own (not the generator's, scripts/sjakkoppgaver.mjs): a legal
// position with the right side to move, a forced mate in exactly the stated number of moves, one and
// only one first move that forces it, the phone's answers among the longest defences and legal, the
// player's move the only one that keeps the mate at every step, and mate at the end. The schedule
// (one puzzle per day from 10 December 2026, mate in 1–3 by weekday) is locked for the first days, so
// an edit that moves a published puzzle fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { side } from "./spillside.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const kontekst = { window: {}, performance, console, setTimeout, clearTimeout };
vm.createContext(kontekst);
vm.runInContext(readFileSync(join(ROT, "rusj/spill/sjakkhesten/spill.js"), "utf8"), kontekst);
const { Sjakk, Oppgaver } = kontekst.window.Sjakkhesten;
const FIL = (mappe) => join(ROT, `rusj/spill/sjakkhesten/${mappe}/oppgaver.json`);
const LISTE = JSON.parse(readFileSync(FIL("data"), "utf8")).dagens;
const HELE = "5b1ad432c32d"; // hash of the first SYKLUS entries, see the lock test
const hash = (x) => createHash("sha256").update(String(x)).digest("hex").slice(0, 12);
const dagNr = (tekst) => Math.floor(Date.parse(`${tekst}T00:00:00Z`) / 86400000);
const dagerFra = (start, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));

// ---------- The solver: does the side to move force mate within n moves? ----------
const { gjor, angre, iSjakk, lovlige } = Sjakk;
const harSvar = (pos) => lovlige(pos).length > 0;
let husk = new Map();
function matter(pos, n) {
  if (n < 1) return false;
  const nokkel = `${pos.h1}:${pos.h2}:${n}`;
  if (husk.has(nokkel)) return husk.get(nokkel);
  let svar = false;
  const ms = lovlige(pos);
  // Checking moves first (the last move must be one; the solution often is one too).
  const sjakk = ms.filter((m) => {
    gjor(pos, m);
    const s = iSjakk(pos);
    angre(pos);
    return s;
  });
  for (const m of n === 1 ? sjakk : sjakk.concat(ms.filter((m) => !sjakk.includes(m)))) {
    gjor(pos, m);
    const ok = taper(pos, n);
    angre(pos);
    if (ok) {
      svar = true;
      break;
    }
  }
  husk.set(nokkel, svar);
  return svar;
}
// The attacker just moved, with n moves allowed (this one included): is every defence lost?
function taper(pos, n) {
  if (!harSvar(pos)) return iSjakk(pos);
  if (n === 1) return false;
  for (const d of lovlige(pos)) {
    gjor(pos, d);
    const ok = matter(pos, n - 1);
    angre(pos);
    if (!ok) return false;
  }
  return true;
}
const vinnende = (pos, n) =>
  lovlige(pos).filter((m) => {
    gjor(pos, m);
    const ok = taper(pos, n);
    angre(pos);
    return ok;
  });

// ---------- A legal-looking position ----------
function sjekkStilling(fen, i) {
  const pos = Sjakk.lesFen(fen);
  const teller = {};
  for (let s = 0; s < 120; s++) {
    if (s & 0x88) {
      s += 7;
      continue;
    }
    const p = pos.b[s];
    if (!p) continue;
    teller[p] = (teller[p] || 0) + 1;
    if ((p & 7) === Sjakk.BONDE) assert.ok(s >> 4 !== 0 && s >> 4 !== 7, `#${i}: bonde på første eller siste rad`);
  }
  for (const farge of [0, 1]) {
    const o = farge << 3;
    assert.equal(teller[Sjakk.KONGE | o], 1, `#${i}: ikke nøyaktig én konge`);
    assert.ok((teller[Sjakk.BONDE | o] || 0) <= 8, `#${i}: mer enn åtte bønder`);
    const alle = Object.entries(teller).filter(([p]) => Number(p) >> 3 === farge).reduce((t, [, n]) => t + n, 0);
    assert.ok(alle <= 16, `#${i}: mer enn 16 brikker`);
    // Natural: an army on both sides (no lone king against everything).
    assert.ok(alle - 1 >= 4, `#${i}: ${farge ? "svart" : "hvit"} har bare ${alle - 1} brikker utenom kongen`);
  }
  const [k0, k1] = pos.konge;
  assert.ok(Math.max(Math.abs((k0 & 7) - (k1 & 7)), Math.abs((k0 >> 4) - (k1 >> 4))) > 1, `#${i}: kongene står inntil hverandre`);
  // The side that is not to move is not in check.
  assert.ok(!Sjakk.angrepet(pos, pos.konge[pos.side ^ 1], pos.side), `#${i}: siden som ikke er i trekket, står i sjakk`);
  // No castling question: no castling rights, and no king beside a rook on its home squares.
  assert.equal(pos.rokade, 0, `#${i}: rokaderettigheter`);
  assert.ok(!(pos.b[4] === Sjakk.KONGE && (pos.b[0] === Sjakk.TAARN || pos.b[7] === Sjakk.TAARN)), `#${i}: hvit ser ut til å kunne rokere`);
  assert.ok(!(pos.b[116] === (Sjakk.KONGE | 8) && (pos.b[112] === (Sjakk.TAARN | 8) || pos.b[119] === (Sjakk.TAARN | 8))), `#${i}: svart ser ut til å kunne rokere`);
  return pos;
}

test("Dagens sjakkoppgave: one list, the same in every edition, in whole weeks", () => {
  const tekst = readFileSync(FIL("data"), "utf8");
  assert.equal(readFileSync(FIL("data.en"), "utf8"), tekst, "data.en/oppgaver.json er ikke lik data/");
  assert.equal(readFileSync(FIL("data.da"), "utf8"), tekst, "data.da/oppgaver.json er ikke lik data/");
  assert.ok(LISTE.length >= 400, `bare ${LISTE.length} oppgaver`);
  assert.equal(LISTE.length % 7, 0, "lista er ikke hele uker");
  assert.ok(Oppgaver.SYKLUS <= LISTE.length && Oppgaver.SYKLUS % 7 === 0);
  assert.equal(new Set(LISTE.map((x) => x.split(" ")[0])).size, LISTE.length, "samme stilling to ganger");
  assert.equal(Oppgaver.DAG_START, dagNr("2026-12-10"));
});

test("Dagens sjakkoppgave: every puzzle is a forced mate in n with one solution, all the way", () => {
  const t0 = performance.now();
  const antall = [0, 0, 0, 0];
  LISTE.forEach((tekst, i) => {
    husk = new Map();
    const o = Oppgaver.les(tekst);
    assert.ok(o, `#${i}: kan ikke leses: ${tekst}`);
    const pos = sjekkStilling(o.fen, i);
    const n = o.n;
    antall[n]++;
    // The weekday's kind of puzzle (entry i is day DAG_START + i).
    assert.equal(n, Oppgaver.PLAN[(Oppgaver.DAG_START + i + 3) % 7], `#${i}: matt i ${n} på feil ukedag`);
    assert.ok(!matter(pos, n - 1), `#${i}: det finnes en kortere matt enn ${n}`);
    const forste = Array.from(vinnende(pos, n), Sjakk.uci);
    assert.deepEqual(forste, [o.trekk[0]], `#${i}: første trekk er ikke det eneste som setter matt i ${n} (${forste.join(", ")})`);
    // Down the line: the player's move is the only one at every step; the phone's is a longest defence.
    let k = n;
    for (let j = 0; j < o.trekk.length; j++) {
      const m = lovlige(pos).find((x) => Sjakk.uci(x) === o.trekk[j]);
      assert.ok(m, `#${i}: trekk ${j + 1} (${o.trekk[j]}) er ikke lovlig`);
      if (j % 2 === 0 && j > 0) {
        const her = Array.from(vinnende(pos, k), Sjakk.uci);
        assert.deepEqual(her, [o.trekk[j]], `#${i}: trekk ${j + 1} er ikke det eneste (${her.join(", ")})`);
      }
      gjor(pos, m);
      if (j % 2 === 1) {
        k--;
        assert.ok(!matter(pos, k - 1), `#${i}: svaret ${o.trekk[j]} er ikke det lengste forsvaret`);
        assert.ok(matter(pos, k), `#${i}: etter ${o.trekk[j]} er det ikke matt i ${k}`);
      }
    }
    assert.ok(iSjakk(pos) && !harSvar(pos), `#${i}: linja ender ikke i matt`);
  });
  const ms = performance.now() - t0;
  assert.ok(antall[1] && antall[2] && antall[3], `mangler en lengde: ${antall.join(", ")}`);
  assert.ok(ms < 30000, `sjekken tok ${Math.round(ms)} ms`);
});

test("Dagens sjakkoppgave: the first days are locked (a published puzzle never changes)", () => {
  const forDag = (d) => LISTE[Oppgaver.indeks(dagNr(d), LISTE.length)];
  // The first 30 days, as one hash, and a few on their own.
  assert.equal(hash(dagerFra("2026-12-10", 30).map(forDag).join("\n")), "d96e71e95116", "en av de 30 første oppgavene er endret");
  const LAST = [
    ["2026-12-10", "r1kbR3/5R2/8/p1p5/P7/1B4P1/KP5P/8 w b3e6 c8b8 e8d8"],
    ["2026-12-24", "3kr3/1p1b2b1/1P1Q2n1/2N2q1p/r1P2Pp1/1N4P1/3K3P/1R1B3R w c5b7 d8c8 d6c7"],
    ["2027-01-01", "1k2r3/5pQ1/7p/pP5P/2q5/6P1/2PK1p2/R7 b e8e2 d2c1 c4c2"],
  ];
  for (const [d, o] of LAST) assert.equal(forDag(d), o, `oppgaven for ${d} er endret`);
  // Every served entry (the first SYKLUS), as one hash: the script keeps them, this makes sure.
  assert.equal(hash(LISTE.slice(0, Oppgaver.SYKLUS).join("\n")), HELE, "en av de faste oppgavene er endret");
  // Entries added at the end move no day: the first 1500 days are the same with 70 more.
  const lengre = [...LISTE, ...Array.from({ length: 70 }, (_, k) => `ny-${k}`)];
  for (const d of dagerFra("2026-12-10", 1500)) assert.equal(lengre[Oppgaver.indeks(dagNr(d), lengre.length)], forDag(d), `${d} flyttet seg`);
  // Day i of the list is entry i; the days before the start and after the list go round the
  // first SYKLUS entries, so every weekday keeps its kind of puzzle.
  assert.equal(Oppgaver.indeks(dagNr("2026-12-10"), LISTE.length), 0);
  assert.equal(Oppgaver.indeks(dagNr("2026-12-09"), LISTE.length), Oppgaver.SYKLUS - 1);
  for (const d of dagerFra("2026-11-01", 3 * 365)) {
    const nr = dagNr(d);
    const i = Oppgaver.indeks(nr, LISTE.length);
    assert.ok(i >= 0 && i < LISTE.length, d);
    assert.equal(Oppgaver.les(LISTE[i]).n, Oppgaver.PLAN[(nr + 3) % 7], `${d}: feil slags oppgave for ukedagen`);
  }
});

// ---------- The puzzle in the game: one counted try, the log, the streak, midnight, the share ----------
// The page runs in node:vm (test/spillside.mjs) with a fixed date and a clock the test moves (the
// phone's answer comes 0.8 s after a right move).
import { klokke } from "./spillside.mjs";
const j = (x) => JSON.parse(JSON.stringify(x));
const forDato = (d) => LISTE[Oppgaver.indeks(dagNr(d), LISTE.length)];
function sjakkside(dag, lager = new Map()) {
  const tid = klokke();
  const stat = [];
  // (The screens' inn() puts the pieces' drawings in the page, which is not here: left out.)
  const s = side("sjakkhesten", lager, { dag, klokke: tid, utenInn: ["hjem", "oppgave", "dagens"], vindu: { RusjStat: { hendelse: (n) => stat.push(n), daglig: (antall) => stat.push(`daglig:${antall}`) } } });
  const G = s.window.Sjakkhesten.dagens;
  const S2 = s.window.Sjakkhesten.Sjakk;
  // A move on the puzzle board, as a tap would make it.
  const trekk = (uci) => G.oppgaveTrekk(s.S, S2.fraUci(G.oppgaveParti(s.S), uci), false);
  const apne = () => s.R.gaTil(s.def.vedHash(s.S, "dagens"));
  return { ...s, tid, stat, G, trekk, apne };
}
// Plays today's puzzle: every move right, or the first wrong one (any other legal move) at move «feilVed».
async function spillDagens(p, feilVed = -1) {
  p.apne();
  const o = Oppgaver.les(p.S.oppgave.kode);
  for (let i = 0; i < o.trekk.length; i += 2) {
    if (i / 2 === feilVed) {
      const q = p.G.oppgaveParti(p.S);
      const annen = Array.from(q.lovlige, Sjakk.uci).find((u) => u !== o.trekk[i]);
      p.trekk(annen);
      return annen;
    }
    p.trekk(o.trekk[i]);
    await p.tid.fram(1000);
  }
  return null;
}

test("Dagens sjakkoppgave: right moves, the phone's answers, mate – one counted try, then the result", async () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const p = sjakkside("2026-12-10", lager);
  const { S, def, R } = p;
  assert.equal(def.vedHash(S, "dagens"), "oppgave");
  R.gaTil("oppgave");
  assert.equal(S.oppgave.kode, LISTE[0]);
  const o = Oppgaver.les(LISTE[0]);
  assert.equal(o.n, 2, "torsdag 10. desember er matt i 2");
  assert.match(def.skjermer.oppgave.vis(S), /Hvit trekker – matt i 2/);
  // The first move: right. The phone answers after a moment, and not before.
  p.trekk(o.trekk[0]);
  assert.deepEqual(Array.from(S.oppgave.trekk), [o.trekk[0]]);
  assert.ok(p.sagt.includes("Riktig!"));
  await p.tid.fram(300);
  assert.equal(S.oppgave.trekk.length, 1);
  await p.tid.fram(700);
  assert.deepEqual(j(S.oppgave.trekk), j(o.trekk.slice(0, 2)));
  assert.equal(JSON.parse(lager.get("rusj.daglig")).sjakkhesten.pagar.tekst, "✓");
  // The mate.
  p.trekk(o.trekk[2]);
  assert.equal(S.oppgave.ferdig, true);
  assert.equal(S.oppgave.lost, true);
  assert.deepEqual(j(S.daglig.dager), { "2026-12-10": { n: 2, riktige: 2, lost: true } });
  assert.equal(S.daglig.rekke, 1);
  const forside = JSON.parse(lager.get("rusj.daglig")).sjakkhesten;
  assert.deepEqual({ nr: forside.nr, vunnet: forside.vunnet, rekke: forside.rekke, res: forside.res }, { nr: R.dag().nr, vunnet: true, rekke: 1, res: "✓✓" });
  assert.deepEqual(p.stat, ["start", "daglig:1", "ferdig"]);
  assert.match(def.skjermer.oppgave.vis(S), /data-h="resultat"/);
  def.handlinger.resultat(null, null, S);
  assert.equal(S.skjerm, "dagens");
  const res = def.skjermer.dagens.vis(S);
  assert.match(res, /Løst!/);
  assert.match(res, /data-h="del-dag"/);
  // Another open the same day: the result, never a new try – also after a reload.
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  const igjen = sjakkside("2026-12-10", lager);
  assert.equal(igjen.def.vedHash(igjen.S, "dagens"), "dagens");
  assert.equal(igjen.S.oppgave.ferdig, true);
  assert.deepEqual(j(igjen.S.daglig.dager), j(S.daglig.dager));
  assert.deepEqual(igjen.stat, []);
});

test("Dagens sjakkoppgave: a wrong move ends the try and shows the right one; giving up counts as not solved", async () => {
  const p = sjakkside("2026-12-12");
  const o = Oppgaver.les(forDato("2026-12-12"));
  assert.equal(o.n, 3, "lørdag er matt i 3");
  p.apne();
  p.trekk(o.trekk[0]);
  await p.tid.fram(1000);
  const feil = await (async () => {
    const q = p.G.oppgaveParti(p.S);
    const annen = Array.from(q.lovlige, Sjakk.uci).find((u) => u !== o.trekk[2]);
    p.trekk(annen);
    return annen;
  })();
  const { S, def } = p;
  assert.equal(S.oppgave.feil, feil);
  assert.equal(S.oppgave.ferdig, true);
  assert.equal(S.oppgave.lost, false);
  assert.deepEqual(j(S.oppgave.trekk), j(o.trekk.slice(0, 2)), "det feile trekket blir ikke spilt");
  assert.deepEqual(j(S.daglig.dager["2026-12-12"]), { n: 3, riktige: 1, lost: false });
  assert.ok(p.sagt.some((x) => x.startsWith("Ikke det beste trekket. Riktig var ")));
  const vis = def.skjermer.oppgave.vis(S);
  assert.match(vis, /Ikke det beste trekket/);
  assert.match(vis, /sh-rute[^"]*\bfeil\b/);
  assert.match(vis, /sh-rute[^"]*\bhint\b/);
  // No more moves on the board, and «Dagens» shows the result.
  p.trekk(o.trekk[2]);
  assert.equal(S.oppgave.trekk.length, 2);
  assert.equal(def.vedHash(S, "dagens"), "dagens");
  assert.equal(JSON.parse(p.lager.get("rusj.daglig")).sjakkhesten.res, "✓✗");
  // Giving up (another day): the solution, counted as not solved.
  const g = sjakkside("2026-12-14");
  g.apne();
  await g.def.handlinger["oppgave-slutt"](null, null, g.S);
  assert.deepEqual(j(g.S.daglig.dager["2026-12-14"]), { n: 1, riktige: 0, lost: false });
  assert.equal(g.S.oppgave.feil, null);
  assert.equal(g.def.vedHash(g.S, "dagens"), "dagens");
});

test("Dagens sjakkoppgave: the streak counts puzzles solved day after day; a miss or a skipped day ends it", async () => {
  const lager = new Map();
  const dag = async (d, feilVed = -1) => {
    const p = sjakkside(d, lager);
    await spillDagens(p, feilVed);
    return p.S.daglig;
  };
  assert.equal((await dag("2026-12-10")).rekke, 1);
  assert.equal((await dag("2026-12-11")).rekke, 2);
  assert.equal((await dag("2026-12-12", 0)).rekke, 0);
  assert.equal((await dag("2026-12-13")).rekke, 1);
  const d = await dag("2026-12-15");
  assert.equal(d.rekke, 1, "en hoppet dag nullstiller rekka");
  assert.equal(d.beste, 2);
  assert.deepEqual(Object.keys(d.dager), ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-15"]);
});

test("Dagens sjakkoppgave: a try begun before midnight counts for its own day; yesterday's unfinished try is dropped", async () => {
  const lager = new Map();
  const p = sjakkside("2026-12-10", lager);
  const o = Oppgaver.les(LISTE[0]);
  p.apne();
  p.trekk(o.trekk[0]);
  // Midnight while the phone thinks.
  const ekte = p.R.dag;
  p.R.dag = (dato) => ekte(dato || new Date("2026-12-11T12:00:00Z"));
  await p.tid.fram(1000);
  p.trekk(o.trekk[2]);
  assert.deepEqual(Object.keys(p.S.daglig.dager), ["2026-12-10"]);
  assert.equal(JSON.parse(lager.get("rusj.daglig") || "{}").sjakkhesten?.res, undefined, "forsida skal ikke få gårsdagens oppgave som dagens");
  assert.equal(p.G.visResultat(p.S).dato, "2026-12-10");
  assert.match(p.def.skjermer.dagens.vis(p.S), /En ny oppgave er klar!/);
  // «Dagens» now opens the new day's puzzle.
  p.def.handlinger.dagens(null, null, p.S);
  assert.equal(p.S.skjerm, "oppgave");
  assert.equal(p.S.oppgave.dato, "2026-12-11");
  assert.equal(p.S.oppgave.kode, LISTE[1]);
  // A try left half-way is gone the next day (on load); the log stays.
  p.trekk(Oppgaver.les(LISTE[1]).trekk[0]);
  const neste = sjakkside("2026-12-12", lager);
  assert.equal(neste.S.oppgave, null);
  assert.equal(neste.S.skjerm, "hjem");
  assert.deepEqual(Object.keys(neste.S.daglig.dager), ["2026-12-10"]);
});

test("Dagens sjakkoppgave: the share holds the result only – never the position or the moves", async () => {
  const lager = new Map();
  lager.set("rusj.felles", JSON.stringify({ lyd: false, navn: ["Testnavn"] }));
  const forste = sjakkside("2026-12-10", lager);
  assert.equal(forste.G.dagDeling(forste.S, "2026-12-10"), null);
  await spillDagens(forste);
  const p = sjakkside("2026-12-11", lager);
  await spillDagens(p);
  const d = p.G.dagDeling(p.S, "2026-12-11");
  assert.equal(d.tekst, "♞ Sjakkhesten · Dagens sjakkoppgave 11.12 · Matt i 2 · ✓✓ løst · 🔥 2 dager på rad. Klarer du den?");
  assert.equal(d.url, "https://rusj.no/sjakkhesten/#utfordring");
  assert.deepEqual(j(d.kort), { tittel: "Dagens sjakkoppgave 11.12", linjer: ["✓✓", "Matt i 2 · Løst!", "🔥 2 dager på rad"] });
  const q = sjakkside("2026-12-12", lager);
  await spillDagens(q, 1);
  const t = q.G.dagDeling(q.S, "2026-12-12");
  assert.equal(t.tekst, "♞ Sjakkhesten · Dagens sjakkoppgave 12.12 · Matt i 3 · ✓✗ 1 av 3 trekk riktig. Klarer du den?");
  // Nothing of the puzzle itself: no board, no move in any notation, no name.
  for (const [dato, del] of [["2026-12-11", d], ["2026-12-12", t]]) {
    const o = Oppgaver.les(forDato(dato));
    const alt = JSON.stringify(del);
    const parti = Sjakk.lastParti(o.fen, o.trekk);
    assert.ok(!alt.includes(o.fen.split(" ")[0]), "stillingen er med i delingen");
    for (const x of [...o.trekk, ...parti.san]) assert.ok(!alt.includes(x), `trekket ${x} er med i delingen`);
    assert.ok(!alt.includes("Testnavn"));
  }
});

test("Dagens sjakkoppgave: the game in progress waits untouched; a bad save is cleaned on load", async () => {
  const lager = new Map();
  const spill = { id: 7, modus: "mobil", niva: 2, meg: 0, trekk: ["e2e4", "e7e5"], klokke: null, snu: true, snudd: false, resultat: null, ferdig: false };
  lager.set("rusj.sjakkhesten.v1", JSON.stringify({ skjerm: "spill", spill }));
  const p = sjakkside("2026-12-10", lager);
  assert.equal(p.def.pagar(p.S), true);
  const hjem = p.def.skjermer.hjem.vis(p.S);
  assert.match(hjem, /data-h="fortsett"/);
  assert.match(hjem, /data-h="dagens"/);
  await spillDagens(p);
  assert.deepEqual(j(p.S.spill), spill);
  assert.equal(p.def.pagar(p.S), true);
  assert.match(p.def.skjermer.hjem.vis(p.S), /sh-daglinje/);
  // A save with a broken log and a try that does not fit its puzzle.
  const rot = new Map();
  rot.set("rusj.sjakkhesten.v1", JSON.stringify({ skjerm: "oppgave", oppgave: { dato: "2026-12-10", nr: dagNr("2026-12-10"), kode: LISTE[0], trekk: ["a2a3"] }, daglig: { dager: { "2026-12-08": { n: 2, riktige: 9, lost: false }, x: 1, "2026-12-07": { n: 7 } }, rekke: -3, beste: "x" } }));
  const r = sjakkside("2026-12-10", rot);
  assert.equal(r.S.oppgave, null);
  assert.equal(r.S.skjerm, "hjem");
  assert.deepEqual(j(r.S.daglig), { dager: { "2026-12-08": { n: 2, riktige: 1, lost: false } }, rekke: 0, beste: 0, sistNr: 0 });
});
