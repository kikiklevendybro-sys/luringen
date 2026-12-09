/* Terninga — Yatzy with Scandinavian rules, plus the six-dice variant («maxi»).
   Five (or six) 3D dice, three rolls, tap a die to hold it. The score pad shows what every open box
   would give; one tap scores, and «Angre» takes it back until the next roll. Pass the phone round
   the table. The rules are pure functions (window.RusjTerninga) so test/terninga.test.mjs can check
   every box in Node without a browser. */
(function () {
  "use strict";

  // ---------- Rules (pure: no DOM, no kit) ----------

  // Every text goes through Rusj.t (rusj/SPRAK.md): the key is the Norwegian text. The unit tests
  // load this file without the kit, and then the Norwegian text is used as it is.
  const Rusj = window.Rusj && typeof window.Rusj.t === "function" ? window.Rusj : { t: (k) => k };
  const OVER = ["enere", "toere", "treere", "firere", "femmere", "seksere"];
  const KAT = {
    enere: { navn: Rusj.t("Enere"), regel: Rusj.t("Summen av alle enere.") },
    toere: { navn: Rusj.t("Toere"), regel: Rusj.t("Summen av alle toere.") },
    treere: { navn: Rusj.t("Treere"), regel: Rusj.t("Summen av alle treere.") },
    firere: { navn: Rusj.t("Firere"), regel: Rusj.t("Summen av alle firere.") },
    femmere: { navn: Rusj.t("Femmere"), regel: Rusj.t("Summen av alle femmere.") },
    seksere: { navn: Rusj.t("Seksere"), regel: Rusj.t("Summen av alle seksere.") },
    par1: { navn: Rusj.t("Ett par"), regel: Rusj.t("To like. Det høyeste paret teller.") },
    par2: { navn: Rusj.t("To par"), regel: Rusj.t("To ulike par.") },
    par3: { navn: Rusj.t("Tre par"), regel: Rusj.t("Tre ulike par.") },
    like3: { navn: Rusj.t("Tre like"), regel: Rusj.t("Summen av tre like.") },
    like4: { navn: Rusj.t("Fire like"), regel: Rusj.t("Summen av fire like.") },
    like5: { navn: Rusj.t("Fem like"), regel: Rusj.t("Summen av fem like.") },
    liten: { navn: Rusj.t("Liten straight"), kort: Rusj.t("Liten str."), regel: Rusj.t("1-2-3-4-5 gir 15.") },
    stor: { navn: Rusj.t("Stor straight"), kort: Rusj.t("Stor str."), regel: Rusj.t("2-3-4-5-6 gir 20.") },
    full: { navn: Rusj.t("Full straight"), kort: Rusj.t("Full str."), regel: Rusj.t("1-2-3-4-5-6 gir 21.") },
    hus: { navn: Rusj.t("Hus"), regel: Rusj.t("Tre like og to like av et annet tall. Summen av dem.") },
    villa: { navn: Rusj.t("Villa"), regel: Rusj.t("To ganger tre like. Summen av alle.") },
    taarn: { navn: Rusj.t("Tårn"), regel: Rusj.t("Fire like og to like av et annet tall. Summen av alle.") },
    sjanse: { navn: Rusj.t("Sjanse"), regel: Rusj.t("Summen av alle terningene.") },
    yatzy: { navn: Rusj.t("Yatzy"), regel: Rusj.t("Fem like gir 50.") },
  };
  const VARIANTER = {
    vanlig: {
      id: "vanlig",
      navn: Rusj.t("Yatzy"),
      terninger: 5,
      grense: 63,
      bonus: 50,
      yatzy: 50,
      spar: false,
      over: OVER,
      under: ["par1", "par2", "like3", "like4", "liten", "stor", "hus", "sjanse", "yatzy"],
    },
    maxi: {
      id: "maxi",
      navn: Rusj.t("Yatzy med seks terninger"),
      terninger: 6,
      grense: 84,
      bonus: 100,
      yatzy: 100,
      spar: true, // rolls you don't use are saved for later turns
      over: OVER,
      under: ["par1", "par2", "par3", "like3", "like4", "like5", "liten", "stor", "full", "hus", "villa", "taarn", "sjanse", "yatzy"],
    },
  };
  for (const v of Object.values(VARIANTER)) v.alle = v.over.concat(v.under);
  const KAST_PER_TUR = 3;

  function tell(terninger) {
    const c = [0, 0, 0, 0, 0, 0, 0];
    for (const v of terninger) c[v] += 1;
    return c;
  }

  // The best score `a` dice of one number and `b` dice of another number can give.
  function toSorter(c, a, b) {
    let beste = 0;
    for (let x = 1; x <= 6; x++) {
      if (c[x] < a) continue;
      for (let y = 1; y <= 6; y++) if (y !== x && c[y] >= b) beste = Math.max(beste, a * x + b * y);
    }
    return beste;
  }

  // What box `kat` gives for these dice (Scandinavian rules: pairs must be different numbers,
  // a full house is three of one number and two of another, «Yatzy» is all dice equal).
  function poeng(kat, terninger) {
    const t = terninger || [];
    const c = tell(t);
    const sum = t.reduce((s, v) => s + v, 0);
    const over = OVER.indexOf(kat);
    if (over >= 0) return c[over + 1] * (over + 1);
    const par = [6, 5, 4, 3, 2, 1].filter((v) => c[v] >= 2);
    const like = (n) => {
      for (let v = 6; v >= 1; v--) if (c[v] >= n) return v * n;
      return 0;
    };
    const har = (...tall) => tall.every((v) => c[v] >= 1);
    switch (kat) {
      case "par1":
        return par.length >= 1 ? par[0] * 2 : 0;
      case "par2":
        return par.length >= 2 ? (par[0] + par[1]) * 2 : 0;
      case "par3":
        return par.length >= 3 ? (par[0] + par[1] + par[2]) * 2 : 0;
      case "like3":
        return like(3);
      case "like4":
        return like(4);
      case "like5":
        return like(5);
      case "liten":
        return har(1, 2, 3, 4, 5) ? 15 : 0;
      case "stor":
        return har(2, 3, 4, 5, 6) ? 20 : 0;
      case "full":
        return har(1, 2, 3, 4, 5, 6) ? 21 : 0;
      case "hus":
        return toSorter(c, 3, 2);
      case "villa":
        return toSorter(c, 3, 3);
      case "taarn":
        return toSorter(c, 4, 2);
      case "sjanse":
        return sum;
      case "yatzy":
        return t.length >= 5 && c.some((n) => n === t.length) ? (t.length >= 6 ? 100 : 50) : 0;
      default:
        return 0;
    }
  }

  // Sums of one player's pad. kort = { enere: 3, … } (only filled boxes).
  function summer(variant, kort) {
    const V = VARIANTER[variant];
    const over = V.over.reduce((s, k) => s + (kort[k] || 0), 0);
    const bonus = over >= V.grense ? V.bonus : 0;
    const under = V.under.reduce((s, k) => s + (kort[k] || 0), 0);
    const overFull = V.over.every((k) => kort[k] != null);
    return { over, bonus, under, total: over + bonus + under, overFull, bonusTapt: overFull && !bonus };
  }

  const fullt = (variant, kort) => VARIANTER[variant].alle.every((k) => kort[k] != null);

  // How many rolls are left this turn (the six-dice variant adds the rolls saved from earlier turns).
  const kastIgjen = (variant, kast, spart) => Math.max(0, KAST_PER_TUR - kast) + (VARIANTER[variant].spar ? spart || 0 : 0);
  // Rolls saved when a box is filled after `kast` rolls (Maxi only).
  const sparesVed = (variant, kast) => (VARIANTER[variant].spar ? Math.max(0, KAST_PER_TUR - kast) : 0);

  // ---------- The phone as a player (pure) ----------
  // Lett keeps the most common number and grabs the biggest score (now and then a box it should
  // have saved). Middels values a box by its score minus what that box is usually worth, with an
  // eye on the bonus, and holds the dice that give the best expected value after the next roll.
  // Vanskelig does the same with a better value and looks two rolls ahead (exact expectimax over
  // the dice multisets; with six dice one roll ahead), memoised so a decision takes a few ms.

  const NIVAER = ["lett", "middels", "vanskelig"];
  // What a box is typically worth when it is filled in a good game (its "cost" when used).
  const VERDI = {
    vanlig: { par1: 9, par2: 15, like3: 12, like4: 9, liten: 8, stor: 9, hus: 14, sjanse: 22, yatzy: 14 },
    maxi: { par1: 10, par2: 17, par3: 17, like3: 13, like4: 10, like5: 6, liten: 9, stor: 10, full: 8, hus: 15, villa: 10, taarn: 10, sjanse: 25, yatzy: 12 },
  };
  const sortert = (t) => t.slice().sort((a, b) => a - b);

  // How good it is to put these dice in box kat now (higher is better).
  function feltVerdi(variant, kat, terninger, kort, nivaa) {
    const V = VARIANTER[variant];
    const p = poeng(kat, terninger);
    const over = OVER.indexOf(kat);
    if (over >= 0) {
      const flate = over + 1;
      const maal = V.terninger === 6 ? 4 : 3;
      const s = summer(variant, kort);
      const apen = !s.bonus && !s.bonusTapt;
      // Above or below "par" for the bonus; the bonus matters less when it is out of reach.
      const avvik = p - maal * flate;
      const vekt = !apen ? 0 : nivaa === "vanskelig" ? 0.9 : 0.6;
      return p + vekt * avvik - (nivaa === "vanskelig" ? 0.6 * flate * (maal - 1) : 0.4 * flate * maal);
    }
    const vanlig = VERDI[variant][kat] || 0;
    return p - (nivaa === "vanskelig" ? 0.9 : 0.7) * vanlig;
  }

  const apneFelt = (variant, kort) => VARIANTER[variant].alle.filter((k) => kort[k] == null);

  // The box to fill with these dice.
  function velgFelt(variant, terninger, kort, nivaa, tilfeldig) {
    const rng = tilfeldig || Math.random;
    const apne = apneFelt(variant, kort);
    if (!apne.length) return null;
    if (nivaa === "lett") {
      const med = apne.filter((k) => poeng(k, terninger) > 0);
      if (!med.length || rng() < 0.12) return apne[Math.floor(rng() * apne.length)];
      return med.reduce((a, b) => (poeng(b, terninger) > poeng(a, terninger) ? b : a));
    }
    let best = apne[0];
    let bestV = -Infinity;
    for (const k of apne) {
      const v = feltVerdi(variant, k, terninger, kort, nivaa);
      if (v > bestV) {
        bestV = v;
        best = k;
      }
    }
    return best;
  }

  // Every multiset of k dice with its probability, as [counts per face 1–6, p].
  const UTFALL = [];
  (function () {
    const fak = [1, 1, 2, 6, 24, 120, 720];
    for (let k = 0; k <= 6; k++) {
      const liste = [];
      const c = [0, 0, 0, 0, 0, 0, 0];
      (function rek(flate, igjen) {
        if (flate === 6) {
          c[6] = igjen;
          let p = fak[k] / Math.pow(6, k);
          for (let f = 1; f <= 6; f++) p /= fak[c[f]];
          liste.push([c.slice(1), p]);
          return;
        }
        for (let n = 0; n <= igjen; n++) {
          c[flate] = n;
          rek(flate + 1, igjen - n);
        }
      })(1, k);
      UTFALL.push(liste);
    }
  })();

  // All different "keep" choices for these dice: [kept dice sorted, how many to reroll].
  function holdValg(terninger) {
    const c = tell(terninger);
    const ut = [];
    (function rek(flate, holdt) {
      if (flate === 7) {
        ut.push(holdt.slice());
        return;
      }
      for (let n = 0; n <= c[flate]; n++) {
        for (let j = 0; j < n; j++) holdt.push(flate);
        rek(flate + 1, holdt);
        for (let j = 0; j < n; j++) holdt.pop();
      }
    })(1, []);
    return ut;
  }

  // The keep that gives the best expected value with `kast` rolls left (Middels/Vanskelig).
  function besteHold(variant, terninger, kort, nivaa, kast) {
    const n = terninger.length;
    const apne = apneFelt(variant, kort);
    const memo = new Map();
    const v0 = (t) => {
      const nokkel = "0:" + t.join("");
      if (memo.has(nokkel)) return memo.get(nokkel);
      let best = -Infinity;
      for (const k of apne) best = Math.max(best, feltVerdi(variant, k, t, kort, nivaa));
      memo.set(nokkel, best);
      return best;
    };
    // Value of standing on sorted dice t with r rolls left.
    const verdi = (t, r) => {
      if (r <= 0) return v0(t);
      const nokkel = r + ":" + t.join("");
      if (memo.has(nokkel)) return memo.get(nokkel);
      let best = v0(t);
      for (const holdt of holdValg(t)) best = Math.max(best, forventet(holdt, r));
      memo.set(nokkel, best);
      return best;
    };
    const forventet = (holdt, r) => {
      const k = n - holdt.length;
      if (!k) return -Infinity; // keeping everything is "stop", covered by v0
      const nokkel = "h" + r + ":" + holdt.join(""); // many dice share the same keep: compute once
      if (memo.has(nokkel)) return memo.get(nokkel);
      let sum = 0;
      for (const [cnt, p] of UTFALL[k]) {
        const t = holdt.slice();
        for (let f = 0; f < 6; f++) for (let j = 0; j < cnt[f]; j++) t.push(f + 1);
        sum += p * verdi(sortert(t), r - 1);
      }
      memo.set(nokkel, sum);
      return sum;
    };
    const dybde = nivaa === "vanskelig" ? Math.min(kast, n === 6 ? 1 : 2) : 1;
    const t0 = sortert(terninger);
    let best = null;
    let bestV = v0(t0) + (nivaa === "vanskelig" ? 0.01 : 0.5); // stopping early needs a reason
    let kandidater = holdValg(t0);
    for (const holdt of kandidater) {
      const v = forventet(holdt, dybde);
      if (v > bestV) {
        bestV = v;
        best = holdt;
      }
    }
    return best; // null = score now
  }

  // The phone's decision after a roll: { hold: [true/false per die] } or { felt: kat }.
  function robotValg(variant, terninger, kort, kastIgjenNa, nivaa, tilfeldig) {
    const rng = tilfeldig || Math.random;
    const felt = () => ({ felt: velgFelt(variant, terninger, kort, nivaa, rng) });
    if (kastIgjenNa <= 0) return felt();
    let holdtVerdier;
    if (nivaa === "lett") {
      const c = tell(terninger);
      if (["yatzy", "stor", "liten", "full", "hus"].some((k) => VARIANTER[variant].alle.includes(k) && kort[k] == null && poeng(k, terninger) > 0)) return felt();
      let flate = 6;
      for (let f = 6; f >= 1; f--) if (c[f] > c[flate]) flate = f;
      if (rng() < 0.15) flate = 1 + Math.floor(rng() * 6);
      holdtVerdier = Array(c[flate]).fill(flate);
    } else {
      holdtVerdier = besteHold(variant, terninger, kort, nivaa, Math.min(kastIgjenNa, KAST_PER_TUR));
      if (!holdtVerdier) return felt();
    }
    // Turn the kept values into flags on the dice as they lie.
    const igjenAa = holdtVerdier.slice();
    const hold = terninger.map((v) => {
      const j = igjenAa.indexOf(v);
      if (j < 0) return false;
      igjenAa.splice(j, 1);
      return true;
    });
    if (hold.every(Boolean)) return felt();
    return { hold };
  }

  // ---------- «Dagens Yatzy»: the day's dice (pure) ----------
  // One player, ordinary Yatzy, and every throw of the day comes from the date alone: throw r
  // (1–3) of turn t (0–14: the boxes filled so far) lands the same five numbers on every phone, and
  // a die thrown in place i shows the i-th of them, whatever was held. So the dice are the same for
  // everyone, and what to hold and where to score is still the player's own game.
  // FROZEN: a change here changes days already played (test/terninga-dagens.test.mjs locks them).
  const DAG_VARIANT = "vanlig";
  function fnv(tekst) {
    let h = 0x811c9dc5;
    for (let i = 0; i < tekst.length; i++) {
      h ^= tekst.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
  function mulberry(fro) {
    let a = fro >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // dato "2026-12-10", tur 0–14, kast 1–3 → the five numbers of that throw, place by place.
  function dagKast(dato, tur, kast) {
    const tilf = mulberry(fnv(`terninga:dag:${dato}:${tur}:${kast}`));
    return Array.from({ length: VARIANTER[DAG_VARIANT].terninger }, () => 1 + Math.floor(tilf() * 6));
  }

  const Regler = { OVER, KAT, VARIANTER, KAST_PER_TUR, NIVAER, tell, poeng, summer, fullt, kastIgjen, sparesVed, velgFelt, robotValg, besteHold, DAG_VARIANT, dagKast };
  window.RusjTerninga = Regler;

  const R = window.Rusj;
  if (!R || typeof R.start !== "function") return; // loaded by the unit tests

  // ---------- The game ----------

  const esc = R.esc;
  const pagar = (S) => !!(S.spill && !S.spill.ferdig);
  const VAR = (sp) => VARIANTER[sp.variant];
  const tilfeldig = () => R.nyttFro() / 4294967296;
  const nyTerning = () => 1 + Math.floor(tilfeldig() * 6);
  const nyVri = () => Math.round(Math.random() * 36 - 18); // only looks: how twisted a die lands
  const katNavn = (k, sp) => (k === "yatzy" && sp && sp.variant === "maxi" ? R.t("Yatzy (seks like)") : KAT[k].navn);

  // The phone players (as in Brikka). Seats 0…mennesker−1 are people, the rest are the phone.
  const ROBOTER = [R.t("Robo"), R.t("Bipp"), R.t("Bopp")];
  const NIVANAVN = { lett: R.t("Lett"), middels: R.t("Middels"), vanskelig: R.t("Vanskelig") };
  const erRobot = (sp, i) => i >= (sp.mennesker == null ? sp.antall : sp.mennesker);
  const navnFor = (sp, i) => (erRobot(sp, i) ? ROBOTER[i - sp.mennesker] || ROBOTER[0] : R.navn(i));
  const terningEtikett = (i, v, holdt) => (holdt ? R.t("Terning {n} viser {v}, holdt", { n: i + 1, v }) : R.t("Terning {n} viser {v}", { n: i + 1, v }));
  const avatarFor = (sp, i, storrelse) =>
    erRobot(sp, i) ? `<span class="avatar tg-robot ${storrelse || ""}" style="--pf: var(--p${(i % 20) + 1})" aria-hidden="true">🤖</span>` : R.avatar(i, storrelse);
  const folkIndekser = (sp) => Array.from({ length: sp.antall }, (_, i) => i).filter((i) => !erRobot(sp, i));
  // On the net (R.nett, rusj/kit/nett.js): player i is the room's seat i, each on their own phone.
  // Only the phone whose turn it is rolls (with the dice it holds) and fills a box; the rest watch.
  const paNett = (sp) => !!sp && !!sp.nett && !!R.nett;
  const minTur = (sp) => paNett(sp) && R.nett.erMeg(sp.tur);
  const andresTur = (sp) => paNett(sp) && !R.nett.erMeg(sp.tur);

  let H; // the actions
  let robotTrykk = false; // true while the phone presses its own buttons
  let hoppAnim = false; // «Hopp over animasjonen»: the rest of this phone turn without waiting
  let robotId = null; // the next step of the phone's turn
  let ruller = false; // dice in the air
  let laas = false; // a box was just filled; wait for the next turn to be drawn

  function nyttSpill(S) {
    byttSpor(S, false); // today's Yatzy, if any, waits in its own slot
    const variant = VARIANTER[S.oppsett.variant] ? S.oppsett.variant : "vanlig";
    const n = VARIANTER[variant].terninger;
    const folk = R.klamp(Number(S.antall) || 1, 1, 6);
    const roboter = R.klamp(Number(S.oppsett.roboter) || 0, 0, Math.min(3, 6 - folk));
    const antall = folk + roboter;
    S.spill = {
      variant,
      antall,
      mennesker: folk,
      nivaa: NIVAER.includes(S.oppsett.nivaa) ? S.oppsett.nivaa : "middels",
      kort: Array.from({ length: antall }, () => ({})),
      spart: Array.from({ length: antall }, () => 0),
      tur: 0,
      terninger: Array.from({ length: n }, nyTerning),
      vri: Array.from({ length: n }, nyVri),
      holdt: Array.from({ length: n }, () => false),
      kast: 0,
      angre: null,
      ferdig: false,
      yatzyer: 0,
    };
    ruller = false;
    laas = false;
    R.statistikk("start", { variant, spillere: folk, roboter });
  }

  // ---------- «Dagens Yatzy» and the ordinary game side by side ----------
  // S.spill is the game on screen; S.parkert the other one (as in Slangen and Bobla). Today's Yatzy
  // has `dagens` (the date) and `dagNr`; it is one player, ordinary Yatzy, and its dice come from
  // dagKast(sp.dagens, …) – the day it was started, never the clock, so a game started before
  // midnight keeps its own day's dice and is logged on that day. One counted game a day: once it is
  // done, the home screen shows the result and «Del» instead of a new try.

  const erDag = (sp) => !!(sp && sp.dagens);
  function deler(S) {
    let fri = null;
    let dag = null;
    for (const sp of [S.spill, S.parkert])
      if (sp) {
        if (erDag(sp)) dag = dag || sp;
        else fri = fri || sp;
      }
    return { fri, dag };
  }
  // Puts the ordinary game (dag false) or today's Yatzy (dag true) on screen; the other one waits.
  function byttSpor(S, dag) {
    const d = deler(S);
    S.spill = dag ? d.dag : d.fri;
    S.parkert = dag ? d.fri : d.dag;
  }
  const dagensSpill = (S) => {
    const sp = deler(S).dag;
    return sp && sp.dagens === R.dag().tekst ? sp : null;
  };
  const friPagar = (S) => {
    const sp = deler(S).fri;
    return !!(sp && !sp.ferdig);
  };
  const fylteFelt = (sp) => Object.keys(sp.kort[0]).length;
  const dagStartet = (sp) => !!(sp && !sp.ferdig && (sp.kast > 0 || fylteFelt(sp) > 0));
  const tomLogg = () => ({ dager: {}, rekke: 0, beste: 0, sistNr: 0, rekord: 0 });
  // Days in a row with today's Yatzy played to a full pad; a day skipped (or ended early) starts it over.
  const dagRekke = (S) => (S.daglig.sistNr >= R.dag().nr - 1 ? S.daglig.rekke || 0 : 0);
  let nyttDagsresultat = false; // the day's result was just made: celebrate when it shows

  // Today's Yatzy, new: always one player and ordinary Yatzy, whatever the setup says.
  function nyDag(S) {
    const d = R.dag();
    byttSpor(S, true);
    const n = VARIANTER[DAG_VARIANT].terninger;
    S.spill = {
      variant: DAG_VARIANT,
      antall: 1,
      mennesker: 1,
      nivaa: "middels",
      kort: [{}],
      spart: [0],
      tur: 0,
      terninger: Array.from({ length: n }, nyTerning), // only looks until the first throw
      vri: Array.from({ length: n }, nyVri),
      holdt: Array.from({ length: n }, () => false),
      kast: 0,
      angre: null,
      ferdig: false,
      yatzyer: 0,
      dagens: d.tekst,
      dagNr: d.nr,
    };
    ruller = false;
    laas = false;
    R.statistikk("start", { variant: DAG_VARIANT, spillere: 1, roboter: 0, dagens: true });
  }

  // Today's Yatzy: the game under way (or a new one) – or the day's result once it is done.
  function apneDagens(S) {
    const d = R.dag();
    if (S.daglig.dager[d.tekst]) return "dagens";
    const sp = dagensSpill(S);
    byttSpor(S, true);
    if (!sp || sp.ferdig) nyDag(S);
    return "spill";
  }

  // The day's game is over (a full pad, or «Avslutt» with the points so far): the log, the streak,
  // the daily best and the front page. The ordinary records are never touched.
  function ferdigDag(S, sp) {
    if (!sp || !erDag(sp) || sp.ferdig) return;
    const d = S.daglig;
    const sum = summer(sp.variant, sp.kort[0]);
    const full = fullt(sp.variant, sp.kort[0]);
    sp.ferdig = true;
    sp.angre = null;
    const res = { poeng: sum.total, teller: false };
    if (!d.dager[sp.dagens]) {
      // «0 after a loss»: a pad not filled ends the streak; a full one adds to it.
      d.rekke = full ? (d.sistNr === sp.dagNr - 1 ? d.rekke : 0) + 1 : 0;
      d.sistNr = Math.max(d.sistNr || 0, sp.dagNr);
      d.beste = Math.max(d.beste || 0, d.rekke);
      const gml = d.rekord || 0;
      d.dager[sp.dagens] = { poeng: sum.total, bonus: !!sum.bonus, yatzy: (sp.kort[0].yatzy || 0) > 0, full };
      if (full) d.rekord = Math.max(gml, sum.total);
      const dager = Object.keys(d.dager).sort();
      for (const k of dager.slice(0, Math.max(0, dager.length - 400))) delete d.dager[k];
      Object.assign(res, { teller: true, gml, nyRekord: full && gml > 0 && sum.total > gml });
      nyttDagsresultat = true;
      if (sp.dagens === R.dag().tekst) R.dagligFerdig({ vunnet: full, rekke: d.rekke, res: resTekst(d.dager[sp.dagens]) });
    }
    sp.resultat = res;
    R.statistikk("ferdig", { variant: sp.variant, spillere: 1, roboter: 0, poeng: sum.total, yatzy: sp.yatzyer || 0, komplett: full, dagens: true });
  }

  // The front page shows how far today's game has come until it is done (rusj/DAGLIG.md).
  function meldIGang(S) {
    const sp = dagensSpill(S);
    if (!sp || sp.ferdig || !fylteFelt(sp) || S.daglig.dager[sp.dagens]) return;
    const poeng = totalFor(sp, 0);
    R.dagligIGang({ tekst: R.flertall(poeng, "poeng", "poeng") });
  }

  // Throws every die that is not held (the first throw of a turn throws all) and returns their
  // places. Today's Yatzy takes the day's numbers; every other game real random ones.
  function rull(sp) {
    if (sp.kast === 0) sp.holdt = sp.holdt.map(() => false);
    const dag = erDag(sp) ? dagKast(sp.dagens, fylteFelt(sp), sp.kast + 1) : null;
    const indekser = [];
    sp.terninger.forEach((v, i) => {
      if (sp.holdt[i]) return;
      indekser.push(i);
      sp.terninger[i] = dag ? dag[i] : nyTerning();
      sp.vri[i] = nyVri();
    });
    if (!indekser.length) return indekser;
    // A saved roll is used once the three rolls of the turn are gone (six-dice variant).
    if (sp.kast >= KAST_PER_TUR) sp.spart[sp.tur] = Math.max(0, (sp.spart[sp.tur] || 0) - 1);
    sp.kast += 1;
    sp.angre = null; // undo is possible until the next roll
    return indekser;
  }

  const totalFor = (sp, i) => summer(sp.variant, sp.kort[i]).total;
  const alleFulle = (sp) => sp.kort.every((k) => fullt(sp.variant, k));
  const runde = (sp) => Math.min(VAR(sp).alle.length, 1 + Math.min(...sp.kort.map((k) => Object.keys(k).length)));
  const igjen = (sp) => kastIgjen(sp.variant, sp.kast, sp.spart[sp.tur]);

  // ---------- Dice ----------
  // The dice are real 3D cubes in a tray, thrown with a simulated physics throw (R.terninger in
  // rusj/kit/terninger.js). This game decides the values; the kit lands the dice on them.

  // A flat die face (score pad, rules, setup tiles).
  const PUNKT = {
    1: [[50, 50]],
    2: [[71, 29], [29, 71]],
    3: [[71, 29], [50, 50], [29, 71]],
    4: [[29, 29], [71, 29], [29, 71], [71, 71]],
    5: [[29, 29], [71, 29], [50, 50], [29, 71], [71, 71]],
    6: [[29, 27], [71, 27], [29, 50], [71, 50], [29, 73], [71, 73]],
  };
  const ansikt = (n, klasse) =>
    `<svg class="${klasse || "tg-ansikt"}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect x="7" y="7" width="86" height="86" rx="22" fill="#fffaf2" stroke="#170e2b" stroke-width="8"/>${PUNKT[n]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${n === 1 ? 13 : 9.5}" fill="${n === 1 ? "#e3364f" : "#170e2b"}"/>`)
      .join("")}</svg>`;

  const BRETT = "tg-brett";
  function brettHtml(sp, ferdig) {
    return R.terninger.html({
      id: BRETT,
      klasse: "tg-brett" + (ferdig ? " ferdig" : ""),
      verdier: sp.terninger,
      holdt: sp.terninger.map((_, i) => !!sp.holdt[i] && sp.kast > 0),
      vri: sp.vri,
      etikett: terningEtikett,
      navn: R.t("Terningene"),
      hint: hintTekst(sp),
      hintId: "tg-hint",
      klar: sp.kast === 0 && !ferdig,
    });
  }

  // A fling on the tray: the same as «Kast», in that direction and with that speed.
  let sveipKast = null;
  function sveipet(vei) {
    const S = R.S;
    const sp = S && S.spill;
    if (!pagar(S) || ruller || laas || alleFulle(sp) || erRobot(sp, sp.tur) || andresTur(sp) || R.arkApent()) return;
    if (igjen(sp) <= 0) {
      R.toast(R.t("Ingen kast igjen – velg et felt"));
      return;
    }
    sveipKast = vei;
    H.kast(null, null, S).catch((feil) => console.error(feil));
  }

  // ---------- Score pad ----------

  function feltHtml(sp, kat, iOver) {
    const kort = sp.kort[sp.tur];
    const fylt = kort[kat] != null;
    const navn = katNavn(kat, sp);
    const mulig = !fylt && sp.kast > 0 ? poeng(kat, sp.terninger) : null;
    let klasse = "tg-felt";
    let verdi = "";
    let etikett;
    if (fylt) {
      klasse += " fylt" + (kort[kat] === 0 ? " null" : "");
      verdi = kort[kat] === 0 ? "–" : String(kort[kat]);
      etikett = kort[kat] === 0 ? R.t("{felt}: strøket", { felt: navn }) : R.t("{felt}: {n} poeng", { felt: navn, n: kort[kat] });
    } else if (mulig != null) {
      klasse += " mulig" + (mulig === 0 ? " null" : "");
      verdi = String(mulig);
      etikett = mulig === 0 ? R.t("{felt}: gir 0 – trykk for å stryke", { felt: navn }) : R.t("{felt}: gir {n} poeng", { felt: navn, n: mulig });
    } else {
      klasse += " apen";
      etikett = R.t("{felt}: ledig", { felt: navn });
    }
    const topp = iOver ? ansikt(OVER.indexOf(kat) + 1, "tg-felt-ikon") : `<span class="tg-felt-navn">${esc(KAT[kat].kort && sp.variant === "maxi" ? KAT[kat].kort : navn)}</span>`;
    return `<button class="${klasse}" data-h="sett" data-v="${kat}" data-stille aria-label="${esc(etikett)}"${fylt || andresTur(sp) ? ' aria-disabled="true"' : ""}>${topp}<span class="tg-verdi">${esc(verdi)}</span></button>`;
  }

  function blokkHtml(sp) {
    const V = VAR(sp);
    const sum = summer(sp.variant, sp.kort[sp.tur]);
    const andel = Math.min(1, sum.over / V.grense);
    const bonusTekst = sum.bonus ? `+${sum.bonus}` : sum.bonusTapt ? R.t("Ingen bonus") : `${sum.over}/${V.grense}`;
    return `<section class="tg-blokk${sp.variant === "maxi" ? " maxi" : ""}" aria-label="${esc(R.t("Blokka til {navn}", { navn: navnFor(sp, sp.tur) }))}">
      <div class="tg-over">${V.over.map((k) => feltHtml(sp, k, true)).join("")}</div>
      <div class="tg-bonus${sum.bonus ? " fatt" : ""}${sum.bonusTapt ? " tapt" : ""}">
        <span class="tg-bonus-navn">${esc(R.t("Bonus {n}", { n: V.bonus }))}</span>
        <span class="tg-bonus-spor" aria-hidden="true"><i style="width: ${Math.round(andel * 100)}%"></i></span>
        <b>${esc(bonusTekst)}</b>
      </div>
      <div class="tg-under">${V.under.map((k) => feltHtml(sp, k, false)).join("")}</div>
    </section>`;
  }

  // The whole pad for everyone (sheet and end screen).
  function tabellHtml(sp, o = {}) {
    const V = VAR(sp);
    const n = sp.antall;
    const summene = sp.kort.map((k) => summer(sp.variant, k));
    const celle = (i, k) => {
      const v = sp.kort[i][k];
      return `<td class="${i === sp.tur && !o.slutt ? "na" : ""}">${v == null ? "" : v === 0 ? "–" : v}</td>`;
    };
    const rad = (navn, celler, klasse) => `<tr class="${klasse || ""}"><th scope="row">${navn}</th>${celler}</tr>`;
    const alle = (fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
    const rader = [
      ...V.over.map((k) => rad(`${ansikt(OVER.indexOf(k) + 1, "tg-tabell-ikon")}${esc(katNavn(k, sp))}`, alle((i) => celle(i, k)))),
      rad(esc(R.t("Sum")), alle((i) => `<td class="${i === sp.tur && !o.slutt ? "na" : ""}">${summene[i].over}</td>`), "sum"),
      rad(esc(R.t("Bonus")), alle((i) => `<td class="${i === sp.tur && !o.slutt ? "na" : ""}">${summene[i].bonus ? summene[i].bonus : summene[i].bonusTapt ? "–" : ""}</td>`), "sum"),
      ...V.under.map((k) => rad(esc(katNavn(k, sp)), alle((i) => celle(i, k)))),
      rad(esc(R.t("Totalt")), alle((i) => `<td class="${i === sp.tur && !o.slutt ? "na" : ""}">${summene[i].total}</td>`), "total"),
    ];
    return `<div class="tg-tabell-ramme"><table class="tg-tabell${n > 3 ? " mange" : ""}${n === 1 ? " en" : ""}">
      <thead><tr><th scope="col"><span class="vh">${esc(R.t("Felt"))}</span></th>${alle(
        (i) => `<th scope="col" class="${i === sp.tur && !o.slutt ? "na" : ""}">${avatarFor(sp, i)}<span class="tg-tabell-navn">${esc(navnFor(sp, i))}</span></th>`,
      )}</tr></thead>
      <tbody>${rader.join("")}</tbody>
    </table></div>`;
  }

  // Everyone's total as small chips (the current player first in colour).
  function stillingHtml(sp) {
    if (sp.antall < 2) return "";
    return `<ul class="tg-stilling" aria-label="${esc(R.t("Stillingen"))}">${sp.kort
      .map(
        (_, i) =>
          `<li class="${i === sp.tur ? "na" : ""}" style="--pf: var(--p${(i % 20) + 1})"><span class="vh">${esc(navnFor(sp, i))}: </span>${avatarFor(sp, i)}<b>${totalFor(sp, i)}</b></li>`,
      )
      .join("")}</ul>`;
  }

  function hintTekst(sp) {
    if (alleFulle(sp)) return R.t("Blokka er full!");
    const rest = igjen(sp);
    const spart = VAR(sp).spar ? sp.spart[sp.tur] || 0 : 0;
    if (sp.kast === 0) {
      if (spart) return R.t("Du har tre kast – og {kast} i tillegg.", { kast: R.flertall(spart, "spart kast", "sparte kast") });
      if (erDag(sp) && !fylteFelt(sp)) return R.t("Alle får de samme terningene i dag. Tre kast per runde.");
      return sp.antall > 1 ? R.t("Tre kast. Lykke til!") : R.t("Du har tre kast denne runden.");
    }
    if (erRobot(sp, sp.tur) || andresTur(sp)) return rest > 0 ? R.t("{navn} velger hvilke terninger som skal holdes …", { navn: navnFor(sp, sp.tur) }) : R.t("{navn} velger et felt …", { navn: navnFor(sp, sp.tur) });
    if (rest > 0) return R.t("Trykk på terningene du vil holde");
    return R.t("Velg et felt på blokka");
  }

  function kastKnapp(sp) {
    if (alleFulle(sp)) return erDag(sp) ? R.ui.knapp(R.t("Se resultatet"), "kaaring", { variant: "stor", ikon: "📅" }) : R.ui.knapp(R.t("Se kåringen"), "kaaring", { variant: "stor", ikon: "🏆" });
    if (andresTur(sp)) return R.ui.knapp(R.t("{navn} spiller …", { navn: navnFor(sp, sp.tur) }), "kast", { variant: "stor", av: true, ikon: "🎲" });
    const rest = igjen(sp);
    const spart = VAR(sp).spar ? sp.spart[sp.tur] || 0 : 0;
    const vanlige = Math.max(0, KAST_PER_TUR - sp.kast);
    const prikker = `<span class="tg-prikker" aria-hidden="true">${[0, 1, 2].map((n) => `<i class="${n < vanlige ? "pa" : ""}"></i>`).join("")}${spart ? `<b>+${spart}</b>` : ""}</span>`;
    if (rest <= 0) return R.ui.knapp(R.t("Velg et felt"), "kast", { variant: "stor", av: true, tekstHtml: `${esc(R.t("Velg et felt"))} ${prikker}` });
    const tekst = sp.kast === 0 ? R.t("Kast terningene") : R.t("Kast igjen");
    const etikett = R.t("{tekst} – {kast} igjen", { tekst, kast: R.flertall(rest, "kast", "kast") }) + (vanlige === 0 ? " " + R.t("(sparte kast)") : "");
    return R.ui.knapp(tekst, "kast", { variant: "stor", id: "tg-kast", etikett, tekstHtml: `<span>${esc(tekst)}</span>${prikker}` });
  }

  function angreLenke(sp) {
    if (!sp.angre) return "";
    const a = sp.angre;
    const felt = katNavn(a.kat, sp);
    const etikett = sp.antall > 1 ? R.t("Angre {felt} for {navn}", { felt, navn: navnFor(sp, a.tur) }) : R.t("Angre {felt}", { felt });
    return `<button class="lenke" data-h="angre" id="tg-angre" aria-label="${esc(etikett)}">↶ ${esc(R.t("Angre {felt}", { felt }))}</button>`;
  }

  // ---------- Celebrations ----------

  function stempel(tekst, klasse) {
    const brett = R.$("#tg-brett");
    if (!brett) return;
    const gml = R.$(".tg-stempel", brett);
    if (gml) gml.remove();
    const lang = tekst.length > 9 ? " lang" : "";
    brett.insertAdjacentHTML("beforeend", `<span class="tg-stempel ${klasse || ""}${lang}" aria-hidden="true"><span class="stempel ${klasse === "liten" ? "mynte" : "aksent"}">${esc(tekst)}</span></span>`);
  }

  function feirKast(sp) {
    const t = sp.terninger;
    const kort = sp.kort[sp.tur];
    if (poeng("yatzy", t)) {
      sp.yatzyer = (sp.yatzyer || 0) + 1;
      stempel(sp.variant === "maxi" ? R.t("Seks like!") : R.t("Yatzy!"));
      R.lyd.fanfare();
      R.konfetti();
      R.vibrer([60, 40, 60, 40, 160]);
      R.si(sp.variant === "maxi" ? R.t("Seks like – Yatzy!") : R.t("Yatzy!"));
      return;
    }
    const fine = [
      ["full", R.t("Full straight!")],
      ["stor", R.t("Stor straight!")],
      ["liten", R.t("Liten straight!")],
      ["taarn", R.t("Tårn!")],
      ["villa", R.t("Villa!")],
      ["hus", R.t("Hus!")],
    ];
    for (const [k, tekst] of fine) {
      if (VAR(sp).alle.includes(k) && kort[k] == null && poeng(k, t)) {
        stempel(tekst, "liten");
        R.lyd.riktig();
        return;
      }
    }
  }

  // ---------- Records ----------

  // Only a full pad can set a record (ending early never does).
  function lagreRekord(S) {
    const sp = S.spill;
    const komplett = alleFulle(sp);
    const rader = folkIndekser(sp).map((i) => ({ i, poeng: summer(sp.variant, sp.kort[i]).total }));
    const best = rader.reduce((a, b) => (b.poeng > a.poeng ? b : a), rader[0]);
    const gml = (S.rekord || {})[sp.variant] || null;
    sp.resultat = { gml: gml ? gml.poeng : null, ny: komplett && (!gml || best.poeng > gml.poeng), best: best.poeng, komplett };
    if (sp.resultat.ny) {
      S.rekord = Object.assign({}, S.rekord, { [sp.variant]: { poeng: best.poeng, navn: R.navn(best.i).slice(0, 16) } });
    }
    // Beat the phone: a full pad, and more points than every robot.
    const roboter = Array.from({ length: sp.antall }, (_, i) => i).filter((i) => erRobot(sp, i));
    if (komplett && roboter.length && roboter.every((i) => summer(sp.variant, sp.kort[i]).total < best.poeng)) R.merke("klassiker-terninga");
    if (rader.length > 1 && !paNett(sp)) R.kveld.registrer(rader); // the phone never takes a place in «Kveldens gjeng»
    R.statistikk("ferdig", { variant: sp.variant, spillere: rader.length, roboter: sp.antall - rader.length, poeng: best.poeng, yatzy: sp.yatzyer || 0, komplett });
  }

  // ---------- Rules sheet extra: what every box gives ----------

  const regelListe = (V) =>
    `<h3>${esc(V.id === "maxi" ? R.t("Hva feltene gir med seks terninger") : R.t("Hva feltene gir"))}</h3><ul class="tg-regelliste">
      <li><b>${esc(R.t("Enere–seksere"))}</b><span>${esc(R.t("Summen av terningene med det tallet. {grense} eller mer til sammen gir {bonus} i bonus.", { grense: V.grense, bonus: V.bonus }))}</span></li>
      ${V.under
        .map((k) => `<li><b>${esc(katNavn(k, { variant: V.id }))}</b><span>${esc(k === "yatzy" ? (V.id === "maxi" ? R.t("Seks like gir 100.") : R.t("Fem like gir 50.")) : KAT[k].regel)}</span></li>`)
        .join("")}
    </ul>
    ${V.spar ? `<p class="hjelp">${esc(R.t("Kast du ikke bruker, spares til senere turer."))}</p>` : ""}`;
  // The rules sheet explains the variant on the screen (the kit reads ekstraHtml when it opens).
  const REGLER = {
    intro: R.t("Kast terningene opptil tre ganger og fyll ut blokka. Flest poeng vinner."),
    steg: [
      [R.t("Kast og hold"), R.t("Du har tre kast hver tur. Trykk på terningene du vil beholde, og kast resten på nytt.")],
      [R.t("Velg et felt"), R.t("Blokka viser hva hvert ledig felt gir. Trykk på ett – du må fylle et felt hver tur, også om det gir 0.")],
      [R.t("Flest poeng vinner"), R.t("Når blokka er full, er spillet over. 63 poeng eller mer på enere–seksere gir 50 i bonus (med seks terninger: 84 gir 100).")],
    ],
    tips: [
      R.t("I vanlig Yatzy gir tre av hver på enere–seksere akkurat 63 – og bonusen. Med seks terninger trengs fire av hver (84)."),
      R.t("To par må være to ulike tall. Hus er tre like og to like av et annet tall."),
      R.t("Trykket på feil felt? «Angre» tar det tilbake, helt til neste kast."),
      R.t("Med seks terninger er det 20 felt – og kast du ikke bruker, sparer du til senere."),
      R.t("Dagens Yatzy: én blokk om dagen for deg alene, med de samme terningene for alle. Du får ett forsøk – del resultatet og se hvem som får flest poeng."),
    ],
    ekstraHtml: regelListe(VARIANTER.vanlig),
  };
  const visRegelvariant = (variant) => {
    REGLER.ekstraHtml = regelListe(VARIANTER[variant] || VARIANTER.vanlig);
  };

  // ---------- The phone's turn ----------
  // One step at a time from the saved state (so a reload simply carries on): roll, show which dice it
  // keeps, roll again or fill a box. Never while a sheet is open; «Hopp over animasjonen» skips the waits.

  function motMobilenHtml(S) {
    const folk = R.klamp(Number(S.antall) || 1, 1, 6);
    const maks = Math.min(3, 6 - folk);
    const r = Math.min(S.oppsett.roboter, maks);
    return `<section class="seksjon">
      <div class="seksjon-hode"><h2>${esc(R.t("Mot mobilen"))}</h2><span class="tall">${esc(r ? R.t("{spillere} i alt", { spillere: R.flertall(folk + r, "spiller", "spillere") }) : R.t("Av"))}</span></div>
      ${R.ui.seg("roboter", [[0, R.t("Ingen")], [1, "1"], [2, "2"], [3, "3"]], r, { etikett: R.t("Hvor mange spillere mobilen er"), av: (v) => Number(v) > maks })}
      ${r ? R.ui.seg("nivaa", NIVAER.map((n) => [n, NIVANAVN[n]]), S.oppsett.nivaa, { etikett: R.t("Hvor flink mobilen er") }) : ""}
      <p class="hjelp">${esc(r ? R.t("Mobilen spiller som {navn} 🤖 – {hvordan}.", { navn: R.ramsOpp(ROBOTER.slice(0, r)), hvordan: { lett: R.t("beholder det opplagte og bommer av og til"), middels: R.t("spiller fornuftig og passer på bonusen"), vanskelig: R.t("regner på hvert kast") }[S.oppsett.nivaa] }) : R.t("Legg til en motspiller som mobilen styrer."))}</p>
    </section>`;
  }

  // The kit's podium and scoreboard draw an animal for every row: the phone gets its robot instead.
  function robotAvatarer(sp, html) {
    for (let i = sp.mennesker; i < sp.antall; i++) {
      html = html.split(R.avatar(i, "stor")).join(avatarFor(sp, i, "stor")).split(R.avatar(i)).join(avatarFor(sp, i));
    }
    return html;
  }

  function stoppRobot() {
    clearTimeout(robotId);
    robotId = null;
  }

  // Press one of the game's own buttons as the phone.
  async function trykk(navn, el) {
    robotTrykk = true;
    try {
      await H[navn](el, null, R.S);
    } finally {
      robotTrykk = false;
    }
  }

  function driv() {
    stoppRobot();
    const S = R.S;
    const sp = S && S.spill;
    if (!sp || sp.ferdig || S.skjerm !== "spill" || !erRobot(sp, sp.tur) || alleFulle(sp)) return;
    if (ruller || laas) return; // the step that runs now calls driv() when it is done
    if (R.arkApent()) {
      robotId = setTimeout(driv, 400);
      return;
    }
    const pause = (ms) => (R.rolig() || hoppAnim ? 120 : ms);
    if (sp.kast === 0) {
      // Give a person a moment to take back the last box before the phone rolls.
      robotId = setTimeout(() => trykk("kast"), pause(sp.angre ? 1600 : 900));
      return;
    }
    const valg = robotValg(sp.variant, sp.terninger, sp.kort[sp.tur], igjen(sp), sp.nivaa, tilfeldig);
    if (valg.felt) {
      robotId = setTimeout(() => {
        const el = R.$(`#skjerm [data-h="sett"][data-v="${valg.felt}"]`);
        if (el) trykk("sett", el);
      }, pause(900));
      return;
    }
    // Show the dice it keeps one by one, then roll.
    const endringer = valg.hold.map((h, i) => (h !== !!sp.holdt[i] ? i : -1)).filter((i) => i >= 0);
    let n = 0;
    const neste = () => {
      robotId = null;
      if (R.S.skjerm !== "spill" || R.S.spill !== sp) return;
      if (n < endringer.length) {
        const i = endringer[n++];
        const el = R.$(`#skjerm [data-h="hold"][data-v="${i}"]`);
        if (el) {
          robotTrykk = true;
          H.hold(el, null, R.S);
          robotTrykk = false;
        }
        robotId = setTimeout(neste, pause(380));
        return;
      }
      robotId = setTimeout(() => trykk("kast"), pause(650));
    };
    robotId = setTimeout(neste, pause(700));
  }

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // Moves, from the seat whose turn it is: { kast: [0, 1, …] } rolls every die not marked 1 (the
  // dice it holds); the numbers come from the room's seed and the move's place, so every phone gets
  // the same throw. { sett: "hus" } fills that box. The state changes at once; the throw on the
  // tray is only a picture of it.
  function nettKast(S, maske, okt) {
    const sp = S.spill;
    if (igjen(sp) <= 0) return;
    const holdt = sp.terninger.map((_, i) => sp.kast > 0 && Array.isArray(maske) && maske[i] === 1);
    const indekser = holdt.map((h, i) => (h ? -1 : i)).filter((i) => i >= 0);
    if (!indekser.length) return;
    sp.holdt = holdt;
    for (const i of indekser) {
      sp.terninger[i] = 1 + Math.floor(okt.rng() * 6);
      sp.vri[i] = Math.round(okt.rng() * 36 - 18);
    }
    if (sp.kast >= KAST_PER_TUR) sp.spart[sp.tur] = Math.max(0, (sp.spart[sp.tur] || 0) - 1);
    sp.kast += 1;
    sp.angre = null;
    if (!okt.gjenspill) visNettKast(S, indekser);
  }

  async function visNettKast(S, indekser) {
    const sp = S.spill;
    if (S.skjerm !== "spill" || !R.$(`#${BRETT}`)) return R.vis();
    ruller = true;
    // The dice the player kept go to the rail first (the other phones never saw them being held).
    sp.holdt.forEach((h, i) => {
      try {
        R.terninger.hold(BRETT, i, h, { etikett: terningEtikett, verdi: sp.terninger[i], rolig: true });
      } catch (e) {
        /* a die that is not on the tray: the redraw puts it right */
      }
    });
    const brett = R.$("#tg-brett");
    if (brett) brett.dataset.ruller = "1";
    R.$$('#skjerm .dokk button, #skjerm [data-h="sett"]').forEach((b) => (b.disabled = true));
    const hint = R.$("#tg-hint");
    if (hint) hint.textContent = R.t("Terningene ruller …");
    const vei = sveipKast;
    sveipKast = null;
    const fortsatt = R.vakt();
    try {
      await R.terninger.kast(BRETT, { verdier: sp.terninger, indekser, retning: vei && vei.retning, styrke: vei && vei.styrke });
    } catch (e) {
      /* the tray went away: the state is right anyway */
    }
    ruller = false;
    if (!fortsatt() || R.S.spill !== sp) return;
    R.vis();
    const kastet = R.ramsOpp(sp.terninger.map(String));
    R.si(minTur(sp) ? R.t("Du kastet {terninger}.", { terninger: kastet }) : R.t("{navn} kastet {terninger}.", { navn: navnFor(sp, sp.tur), terninger: kastet }));
    feirKast(sp);
  }

  function nettSett(S, kat, okt) {
    const sp = S.spill;
    const V = VAR(sp);
    const kort = sp.kort[sp.tur];
    if (sp.kast === 0 || !V.alle.includes(kat) || kort[kat] != null) return;
    const verdi = poeng(kat, sp.terninger);
    const forBonus = summer(sp.variant, kort).bonus;
    const hvem = navnFor(sp, sp.tur);
    kort[kat] = verdi;
    sp.spart[sp.tur] = (sp.spart[sp.tur] || 0) + sparesVed(sp.variant, sp.kast);
    const fikkBonus = !forBonus && summer(sp.variant, kort).bonus;
    if (!alleFulle(sp)) {
      sp.tur = (sp.tur + 1) % sp.antall;
      sp.kast = 0;
      sp.holdt = sp.holdt.map(() => false);
    }
    if (okt.gjenspill) return;
    const navn = katNavn(kat, sp);
    let melding;
    if (fikkBonus) {
      R.lyd.fanfare();
      melding = R.t("Bonus! +{n} til {navn}", { n: V.bonus, navn: hvem });
    } else if (verdi > 0) {
      R.lyd.riktig();
      melding = R.t("+{n} på {felt} til {navn}", { n: verdi, felt: navn, navn: hvem });
    } else {
      R.lyd.tone(330, 0, 0.12, "triangle", 0.09, 220);
      melding = R.t("{felt} er strøket", { felt: navn });
    }
    if (S.skjerm !== "spill") return;
    R.vis();
    R.toast(melding);
    if (alleFulle(sp)) {
      R.si(R.t("Blokka er full. Trykk på «Se kåringen»."));
      R.lyd.pling();
    } else {
      const hode = R.$(".tg-hode");
      if (hode) hode.classList.add("ny");
      R.lyd.pop();
      R.si(R.t("{navn} sin tur.", { navn: navnFor(sp, sp.tur) }));
    }
  }

  const NETT = {
    min: 2,
    maks: 6,
    oppsett: (S) => ({ variant: VARIANTER[S.oppsett.variant] ? S.oppsett.variant : "vanlig" }),
    oppsettTekst: (o) => (o && o.variant === "maxi" ? `${R.t("Seks terninger")} · ${R.t("20 felt · spar kast du ikke bruker")}` : `${R.t("Yatzy")} · ${R.t("5 terninger · 15 felt")}`),
    start(S, okt) {
      const o = okt.oppsett || {};
      const variant = VARIANTER[o.variant] ? o.variant : "vanlig";
      const n = VARIANTER[variant].terninger;
      const antall = R.klamp(okt.antall, 2, 6);
      const rng = R.rng(okt.fro >>> 0);
      S.spill = {
        nett: true,
        variant,
        antall,
        mennesker: antall,
        nivaa: "middels",
        kort: Array.from({ length: antall }, () => ({})),
        spart: Array.from({ length: antall }, () => 0),
        // The host opens the first match, the next seat the second, and so on.
        tur: (okt.kamp - 1) % antall,
        terninger: Array.from({ length: n }, () => 1 + Math.floor(rng() * 6)),
        vri: Array.from({ length: n }, () => 0),
        holdt: Array.from({ length: n }, () => false),
        kast: 0,
        angre: null,
        ferdig: false,
        yatzyer: 0,
      };
      ruller = false;
      laas = false;
      sveipKast = null;
      stoppRobot();
    },
    trekk(S, t, sete, okt) {
      const sp = S.spill;
      if (!paNett(sp) || sp.ferdig || alleFulle(sp) || !t || typeof t !== "object" || sete !== sp.tur) return;
      if (Array.isArray(t.kast)) return nettKast(S, t.kast, okt);
      if (typeof t.sett === "string") return nettSett(S, t.sett, okt);
    },
    skjerm: (S) => (S.spill && S.spill.ferdig ? "slutt" : "spill"),
    tur: (S) => (S.spill && !S.spill.ferdig && !alleFulle(S.spill) ? S.spill.tur : null),
    ferdig: (S) => !!S.spill && (S.spill.ferdig || alleFulle(S.spill)),
  };

  // ---------- «Dagens Yatzy»: dates, the countdown, sharing ----------

  const NAVN = () => (window.RUSJ_SPILL && window.RUSJ_SPILL.navn) || "Terninga";
  const ADRESSE = (document.querySelector('link[rel="canonical"]') || { href: "https://rusj.no/terninga/" }).href;
  // On the front page (at most 14 characters): «243 poeng».
  const resTekst = (e) => R.flertall(e.poeng, "poeng", "poeng");
  // Dates in the edition's own words, from the date text alone. Word lists, not Intl: browsers and
  // Node versions write the same date differently («9. desember» or «9 desember»).
  const UKEDAG = [R.t("søndag"), R.t("mandag"), R.t("tirsdag"), R.t("onsdag"), R.t("torsdag"), R.t("fredag"), R.t("lørdag")];
  const MANED = [R.t("januar"), R.t("februar"), R.t("mars"), R.t("april"), R.t("mai"), R.t("juni"), R.t("juli"), R.t("august"), R.t("september"), R.t("oktober"), R.t("november"), R.t("desember")];
  const maned = (tekst) => MANED[Number(tekst.slice(5, 7)) - 1];
  const ukedagNavn = (tekst) => UKEDAG[new Date(Date.UTC(Number(tekst.slice(0, 4)), Number(tekst.slice(5, 7)) - 1, Number(tekst.slice(8, 10)))).getUTCDay()];
  const langDato = (tekst) => `${ukedagNavn(tekst)} ${R.t("{dag}. {maned}", { dag: Number(tekst.slice(8, 10)), maned: maned(tekst) })}`; // «onsdag 9. desember»
  const ukedag = (tekst) => {
    const d = ukedagNavn(tekst);
    return d.charAt(0).toLocaleUpperCase(R.lokale) + d.slice(1);
  };
  const kortDato = (tekst) => R.t("{dag}.{mnd}", { dag: Number(tekst.slice(8, 10)), mnd: Number(tekst.slice(5, 7)) });
  // The day as a little calendar page (the button on home, the head of today's game).
  const kalender = (tekst) => `<span class="tg-kal" aria-hidden="true"><small>${esc(maned(tekst).slice(0, 3))}</small><b>${Number(tekst.slice(8, 10))}</b></span>`;

  // Seconds to the next day's dice (midnight in the edition's time zone; 23 or 25 hours twice a year).
  function sekunderTilNy() {
    const na = Date.now();
    const tid = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: R.tidssone, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(na))
      .forEach((p) => (tid[p.type] = Number(p.value)));
    let igjen = 86400 - ((tid.hour % 24) * 3600 + tid.minute * 60 + tid.second);
    const dag = R.dag(new Date(na)).nr;
    if (R.dag(new Date(na + igjen * 1000)).nr === dag) igjen += 3600;
    else if (igjen > 3600 && R.dag(new Date(na + (igjen - 3600) * 1000)).nr !== dag) igjen -= 3600;
    return Math.max(1, igjen);
  }
  const klokkeTekst = (s) => `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const nedtellingHtml = () => `<p class="tg-nedtelling">${esc(R.t("Nye terninger om"))} <b>${klokkeTekst(sekunderTilNy())}</b></p>`;
  let nedtellingId = null;
  function startNedtelling() {
    clearInterval(nedtellingId);
    const dag = R.dag().nr;
    nedtellingId = setInterval(() => {
      const el = R.$(".tg-nedtelling b");
      if (!el) return clearInterval(nedtellingId);
      if (R.dag().nr !== dag) {
        clearInterval(nedtellingId);
        return R.vis(); // a new day: home offers the new dice, the result screen says they are ready
      }
      el.textContent = klokkeTekst(sekunderTilNy());
    }, 1000);
    R.vedForlat(() => clearInterval(nedtellingId));
  }

  // The share: the date, the points, the bonus and a Yatzy (if any) – never a die, never a name.
  function dagDeling(S, dato) {
    const e = S.daglig.dager[dato];
    if (!e) return null;
    const rekke = dato === R.dag().tekst ? dagRekke(S) : 0;
    const biter = [R.flertall(e.poeng, "poeng", "poeng")];
    if (e.bonus) biter.push(R.t("+{n} i bonus", { n: VARIANTER[DAG_VARIANT].bonus }));
    if (e.yatzy) biter.push(R.t("Yatzy!"));
    if (!e.full) biter.push(R.t("avsluttet tidlig"));
    const dager = rekke > 1 ? R.t("{n} dager på rad", { n: rekke }) : "";
    const hode = `🎲 ${NAVN()} · ${R.t("Dagens Yatzy")} ${kortDato(dato)} · ${biter.join(" · ")}${dager ? ` · 🔥 ${dager}` : ""}`;
    const tekst = `${hode}${/[.!?]$/.test(hode) ? "" : "."} ${R.t("Klarer du flere poeng med de samme terningene?")}`;
    const linjer = biter.slice();
    if (dager) linjer.push(`🔥 ${dager}`);
    return { tittel: R.t("{navn} – dagens Yatzy", { navn: NAVN() }), tekst, url: ADRESSE + "#utfordring", kort: { tittel: R.t("Dagens Yatzy {dato}", { dato: kortDato(dato) }), linjer } };
  }

  // ---------- Start ----------

  // A saved game (ordinary or today's): true if it can be shown; small things are put right.
  function gyldigSpill(sp) {
    if (!sp || typeof sp !== "object") return false;
    const V = VARIANTER[sp.variant];
    const ok =
      V &&
      Number.isInteger(sp.antall) && sp.antall >= 1 && sp.antall <= 6 &&
      Array.isArray(sp.kort) && sp.kort.length === sp.antall && sp.kort.every((k) => k && typeof k === "object") &&
      Array.isArray(sp.terninger) && sp.terninger.length === V.terninger && sp.terninger.every((v) => Number.isInteger(v) && v >= 1 && v <= 6) &&
      Array.isArray(sp.holdt) && sp.holdt.length === V.terninger &&
      Number.isInteger(sp.tur) && sp.tur >= 0 && sp.tur < sp.antall &&
      Number.isInteger(sp.kast) && sp.kast >= 0;
    if (!ok) return false;
    if (sp.dagens != null) {
      // Today's Yatzy: one player, ordinary Yatzy, a date and its day number.
      if (typeof sp.dagens !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(sp.dagens) || !Number.isInteger(sp.dagNr) || sp.variant !== DAG_VARIANT || sp.antall !== 1 || sp.nett) return false;
      sp.mennesker = 1;
      if (sp.kast > KAST_PER_TUR) sp.kast = KAST_PER_TUR;
    }
    if (!Array.isArray(sp.vri) || sp.vri.length !== V.terninger) sp.vri = sp.terninger.map(() => 0);
    if (!Array.isArray(sp.spart) || sp.spart.length !== sp.antall) sp.spart = sp.kort.map(() => 0);
    for (const k of sp.kort) for (const kat of Object.keys(k)) if (!V.alle.includes(kat) || typeof k[kat] !== "number") delete k[kat];
    if (sp.angre && !(V.alle.includes(sp.angre.kat) && sp.angre.tur < sp.antall)) sp.angre = null;
    if (!(Number.isInteger(sp.mennesker) && sp.mennesker >= 1 && sp.mennesker <= sp.antall)) sp.mennesker = sp.antall;
    if (!NIVAER.includes(sp.nivaa)) sp.nivaa = "middels";
    return true;
  }

  R.start({
    id: "terninga",
    versjon: 1,
    // In progress: the ordinary game, or today's Yatzy once it has a throw.
    pagar: (S) => friPagar(S) || dagStartet(dagensSpill(S)),
    nett: NETT,

    tilstand: () => ({
      antall: Math.max(1, Math.min(6, R.felles.navn.filter((n) => String(n || "").trim()).length || 2)),
      oppsett: { variant: "vanlig", roboter: 0, nivaa: "middels" },
      rekord: {},
      spill: null,
      parkert: null, // the other game while one is on screen (ordinary or today's Yatzy)
      daglig: tomLogg(), // today's Yatzy: { dager: { "2026-12-10": { poeng, bonus, yatzy, full } }, rekke, beste, sistNr, rekord }
    }),

    lastet(S) {
      S.oppsett = Object.assign({ variant: "vanlig", roboter: 0, nivaa: "middels" }, S.oppsett || {});
      if (!VARIANTER[S.oppsett.variant]) S.oppsett.variant = "vanlig";
      S.oppsett.roboter = R.klamp(Number(S.oppsett.roboter) || 0, 0, 3);
      if (!NIVAER.includes(S.oppsett.nivaa)) S.oppsett.nivaa = "middels";
      if (!S.rekord || typeof S.rekord !== "object") S.rekord = {};
      S.antall = R.klamp(Number(S.antall) || 2, 1, 6);
      // The log of today's Yatzy (a save from before it has none).
      const d = S.daglig;
      if (!d || typeof d !== "object" || !d.dager || typeof d.dager !== "object" || Array.isArray(d.dager)) S.daglig = tomLogg();
      else {
        const tall = (v) => Math.max(0, Math.floor(Number(v) || 0));
        let best = 0;
        for (const k of Object.keys(d.dager)) {
          const e = d.dager[k];
          if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !e || typeof e !== "object" || !(Number.isInteger(e.poeng) && e.poeng >= 0)) delete d.dager[k];
          else {
            e.bonus = !!e.bonus;
            e.yatzy = !!e.yatzy;
            e.full = e.full !== false;
            if (e.full) best = Math.max(best, e.poeng);
          }
        }
        d.rekke = tall(d.rekke);
        d.beste = Math.max(d.rekke, tall(d.beste));
        d.sistNr = tall(d.sistNr);
        d.rekord = Math.max(best, tall(d.rekord));
      }
      const idag = R.dag().tekst;
      const paSkjerm = S.spill;
      for (const k of ["spill", "parkert"]) {
        if (S[k] && !gyldigSpill(S[k])) S[k] = null;
        // Only today's Yatzy is kept (an earlier day's result is in the log already).
        if (S[k] && erDag(S[k]) && S[k].dagens !== idag) S[k] = null;
      }
      // At most one game of each kind; the one on screen first.
      if (S.spill && S.parkert && erDag(S.spill) === erDag(S.parkert)) S.parkert = null;
      if (!S.spill) {
        const { fri, dag } = deler(S);
        byttSpor(S, !fri && !!dag);
      }
      const sp = S.spill;
      if (["spill", "slutt"].includes(S.skjerm) && (!sp || sp !== paSkjerm)) S.skjerm = "hjem"; // the game on screen is gone
      if (S.skjerm === "spill" && erDag(sp) && sp.ferdig) S.skjerm = S.daglig.dager[idag] ? "dagens" : "hjem";
      if (S.skjerm === "slutt" && !(sp && sp.ferdig && !erDag(sp))) S.skjerm = sp && !sp.ferdig ? "spill" : "hjem";
      if (S.skjerm === "dagens" && !S.daglig.dager[idag]) S.skjerm = "hjem";
      // The front page reads the daily from the kit's own key: say it again on every load.
      const lost = S.daglig.dager[idag];
      if (lost) R.dagligFerdig({ vunnet: lost.full, rekke: S.daglig.rekke, res: resTekst(lost) });
    },

    // rusj.no/terninga/#dagens (the front page's «Dagens») opens today's Yatzy – or its result.
    vedHash(S, hash) {
      if (hash !== "dagens") return null;
      return apneDagens(S);
    },

    regler: REGLER,

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis(S) {
          const sp = deler(S).fri;
          const pa = friPagar(S);
          visRegelvariant(pa ? sp.variant : S.oppsett.variant);
          const rek = ["vanlig", "maxi"].filter((v) => S.rekord[v]);
          const fortsettTekst = pa ? (alleFulle(sp) ? R.t("Fortsett · se kåringen") : R.t("Fortsett · runde {n} av {alle}", { n: runde(sp), alle: VAR(sp).alle.length })) : "";
          const nett = R.nett ? R.nett.knapp() : "";
          const regler = R.ui.lenke(R.t("Slik spiller du"), "regler");
          const ekstra = nett + regler;
          const d = R.dag();
          const lost = S.daglig.dager[d.tekst];
          const r = dagRekke(S);
          let knapper;
          if (!lost) {
            // Today's Yatzy is the big button until it is played (a running game keeps «Fortsett» on top).
            const dag = dagensSpill(S);
            const startet = dagStartet(dag);
            const poeng = startet ? totalFor(dag, 0) : 0;
            const under = startet
              ? R.t("Runde {n} av {alle} · {poeng}", { n: runde(dag), alle: VAR(dag).alle.length, poeng: R.flertall(poeng, "poeng", "poeng") })
              : `${ukedag(d.tekst)} · ${r > 0 ? `🔥 ${R.t("{dager} på rad", { dager: R.flertall(r, "dag", "dager") })}` : R.t("ett forsøk")}`;
            const dagKnapp = (pa ? R.ui.knapp2 : R.ui.knapp)("", "dagens", {
              variant: pa ? "" : "stor",
              tekstHtml: `${kalender(d.tekst)}<span class="tg-dagknapp"><b>${esc(startet ? R.t("Fortsett dagens Yatzy") : R.t("Dagens Yatzy"))}</b><small>${esc(under)}</small></span>`,
            });
            knapper = pa ? R.ui.startKnapper({ pagar: true, fortsettTekst, ekstraHtml: dagKnapp + ekstra }) : dagKnapp + R.ui.knapp2(R.t("Nytt spill"), "nytt") + ekstra;
          } else {
            // Done today: the result, «Del» and the time to the next dice – no new try.
            const res = [R.flertall(lost.poeng, "poeng", "poeng"), lost.bonus ? R.t("bonus") : "", lost.yatzy ? R.t("Yatzy!") : ""].filter(Boolean).join(" · ");
            knapper =
              R.ui.startKnapper({ pagar: pa, fortsettTekst, ekstraHtml: nett }) +
              `<div class="tg-dagferdig"><p class="tg-daglinje">✓ ${esc(R.t("Dagens Yatzy: {res}", { res }))}${r > 1 ? ` · 🔥 ${esc(R.t("{n} dager på rad", { n: r }))}` : ""}</p>` +
              R.ui.lenkerad(R.ui.lenke(R.t("Se resultatet"), "dagens"), R.ui.lenke(R.t("Del"), "del-dag")) +
              nedtellingHtml() +
              `</div>` +
              regler;
          }
          return (
            R.ui.spillhjem({
              slagordHtml: `${esc(R.t("Fem terninger. Tre kast."))}<br><em>${esc(R.t("Jakten på Yatzy!"))}</em>`,
              knapperHtml: knapper,
              merker: [],
            }) +
            (rek.length
              ? `<section class="tg-rekorder" aria-label="${esc(R.t("Rekorder på denne mobilen"))}"><p class="etikett">${esc(R.t("Rekorder på denne mobilen"))}</p><ul>${rek
                  .map((v) => `<li><span aria-hidden="true">🏆</span> <b>${esc(VARIANTER[v].navn)}:</b> ${S.rekord[v].poeng} ${esc(R.t("poeng"))} · ${esc(S.rekord[v].navn)}</li>`)
                  .join("")}</ul></section>`
              : "") +
            R.ui.merker([
              ["1–6", R.t("spillere")],
              ["15", R.t("felt")],
              ["0", R.t("reklame")],
            ])
          );
        },
        inn(S) {
          if (S.daglig.dager[R.dag().tekst]) startNedtelling();
        },
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        etter: (S) => visRegelvariant(S.oppsett.variant),
        vis: (S) => `
          <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
          <section class="seksjon">
            <h2>${esc(R.t("Hvilken Yatzy?"))}</h2>
            ${R.ui.fliser(
              "variant",
              [
                { v: "vanlig", tittel: R.t("Yatzy"), tekst: R.t("5 terninger · 15 felt"), ikon: `<span class="tg-flis-terninger">${ansikt(5)}${ansikt(3)}</span>` },
                { v: "maxi", tittel: R.t("Seks terninger"), tekst: R.t("20 felt · spar kast du ikke bruker"), ikon: `<span class="tg-flis-terninger">${ansikt(6)}${ansikt(6)}${ansikt(6)}</span>` },
              ],
              S.oppsett.variant,
            )}
          </section>
          ${R.ui.spillere({
            min: 1,
            max: 6,
            tittel: R.t("Hvem spiller?"),
            hjelp: (S.antall || 1) > 1 ? R.t("Send mobilen videre etter hver tur.") : R.t("Alene? Jakt på din egen rekord – eller spill mot mobilen."),
          })}
          ${motMobilenHtml(S)}
          ${R.ui.dokk(R.ui.knapp(R.t("Start"), "start", { variant: "stor", ikon: "🎲" }))}`,
      },

      spill: {
        tittel: (S) => (alleFulle(S.spill) ? R.t("Blokka er full") : R.t("Runde {n} av {alle}", { n: runde(S.spill), alle: VAR(S.spill).alle.length })),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          visRegelvariant(sp.variant);
          const total = totalFor(sp, sp.tur);
          const ferdig = alleFulle(sp);
          // Today's Yatzy: the day's calendar page and its name instead of a player.
          const dag = erDag(sp);
          return `
            <div class="tg-hode${dag ? " dag" : ""}">
              ${dag ? kalender(sp.dagens) : avatarFor(sp, sp.tur, "mid")}
              <div class="tg-hvem">
                <p class="etikett">${esc(ferdig ? R.t("Spillet er ferdig") : dag ? R.t("Samme terninger for alle") : erRobot(sp, sp.tur) ? R.t("Mobilen · {niva}", { niva: NIVANAVN[sp.nivaa] }) : andresTur(sp) ? R.t("Spiller nå") : sp.antall > 1 ? R.t("Din tur") : R.t("Ditt kast"))}</p>
                <h1 id="skjerm-tittel">${esc(dag ? R.t("Dagens Yatzy") : navnFor(sp, sp.tur))}</h1>
              </div>
              <p class="tg-total"><b>${total}</b><small>${esc(R.t("poeng"))}</small></p>
            </div>
            ${stillingHtml(sp)}
            ${brettHtml(sp, ferdig)}
            ${blokkHtml(sp)}
            ${
              !ferdig && erRobot(sp, sp.tur)
                ? R.ui.dokk(
                    R.ui.knapp(R.t("{navn} spiller …", { navn: navnFor(sp, sp.tur) }), "kast", { variant: "stor", av: true, ikon: "🤖" }),
                    R.ui.lenkerad(angreLenke(sp), hoppAnim ? "" : R.ui.lenke(R.t("Hopp over animasjonen"), "hopp-anim"), R.ui.lenke(R.t("Blokka"), "blokka"), R.ui.lenke(R.t("Avslutt"), "avslutt")),
                  )
                : R.ui.dokk(kastKnapp(sp), R.ui.lenkerad(angreLenke(sp), R.ui.lenke(R.t("Blokka"), "blokka"), ferdig ? "" : R.ui.lenke(R.t("Avslutt"), "avslutt")))
            }`;
        },
        etter: () => R.terninger.koble(BRETT, { vedSveip: sveipet }),
        inn(S) {
          if (!S.spill) return R.gaTil("hjem");
          if (erDag(S.spill) && S.spill.ferdig) return R.gaTil(S.daglig.dager[S.spill.dagens] && S.spill.dagens === R.dag().tekst ? "dagens" : "hjem");
          ruller = false;
          laas = false;
          R.holdVaken();
          R.vedForlat(stoppRobot);
          driv();
        },
      },

      slutt: {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        gjenoppta: "hjem",
        vis(S) {
          const sp = S.spill;
          const rader = sp.kort.map((k, i) => ({ i, poeng: summer(sp.variant, k).total, ...(erRobot(sp, i) ? { navn: navnFor(sp, i) } : {}) }));
          const best = Math.max(...rader.map((r) => r.poeng));
          const vinnere = rader.filter((r) => r.poeng === best);
          const res = sp.resultat || {};
          const dokk = paNett(sp) ? R.nett.sluttDokk() : R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "endre"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`));
          const blokk = `<section class="seksjon"><h2>${esc(R.t("Blokka"))}</h2>${tabellHtml(sp, { slutt: true })}</section>`;
          if (sp.antall === 1) {
            const tittel = res.ny && res.gml != null ? R.t("Ny rekord!") : best >= 250 ? R.t("Råsterkt!") : best >= 200 ? R.t("Godt jobba!") : R.t("Godt kjempa!");
            const under = !res.komplett
              ? R.t("Blokka ble ikke full denne gangen. Fyll den helt for å sette rekord!")
              : res.ny && res.gml != null
                ? R.t("Forrige rekord var {n} poeng.", { n: res.gml })
                : res.gml == null
                  ? R.t("Første runde på denne mobilen – nå har du en rekord å slå!")
                  : R.t("Rekorden din er {n} poeng.", { n: res.gml });
            return `
              <div class="banner aksent">
                ${R.figur()}
                <h1 id="skjerm-tittel">${esc(tittel)}</h1>
                <p class="tg-sluttpoeng"><b>${best}</b> ${esc(R.t("poeng"))}</p>
                <p class="ingress">${esc(under)}</p>
              </div>
              ${blokk}
              ${R.ui.flereSpill({ antall: 1 })}
              ${dokk}`;
          }
          return `
            <div class="banner aksent">
              ${vinnere.length === 1 ? `<span class="tg-vinner">${avatarFor(sp, vinnere[0].i, "gigant")}<span class="tg-krone" aria-hidden="true">👑</span></span>` : R.figur()}
              <h1 id="skjerm-tittel">${esc(R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(vinnere.map((r) => navnFor(sp, r.i))), n: vinnere.length }))}</h1>
              <p class="ingress">${esc(vinnere.length > 1 ? R.t("Likt med {n} poeng hver.", { n: best }) : erRobot(sp, vinnere[0].i) ? R.t("{n} poeng – mobilen vant denne gangen. Revansj?", { n: best }) : res.ny && res.gml != null ? R.t("{n} poeng – ny rekord på denne mobilen!", { n: best }) : R.t("{n} poeng", { n: best }))}</p>
            </div>
            ${robotAvatarer(sp, R.ui.pall(rader) + R.ui.poengliste(rader))}
            ${blokk}
            ${paNett(sp) ? "" : R.ui.flereSpill({ antall: sp.antall })}
            ${dokk}`;
        },
        inn(S) {
          const sp = S.spill;
          if (!sp) return;
          const best = Math.max(...sp.kort.map((k) => summer(sp.variant, k).total));
          const res = sp.resultat || {};
          const folkBest = Math.max(...folkIndekser(sp).map((i) => totalFor(sp, i)));
          const mobilenVant = folkBest < best; // the phone won: warm words, no fanfare
          // On the net: the fanfare on the winners' phones, warm notes on the others.
          const tapte = paNett(sp) ? totalFor(sp, R.nett.meg()) < best : mobilenVant;
          if (!tapte && (sp.antall > 1 || (res.ny && res.gml != null) || best >= 200)) {
            R.lyd.fanfare();
            R.vibrer([40, 60, 120]);
            R.konfetti();
          } else {
            R.lyd.riktig();
            setTimeout(() => R.lyd.pling(), 260);
          }
        },
      },

      // The day's result, from the log: the same after a reload or #dagens. The pad is shown while
      // the day's game is still on this phone.
      dagens: {
        tittel: R.t("Dagens Yatzy"),
        tilbake: "hjem",
        vis(S) {
          const d = R.dag();
          const e = S.daglig.dager[d.tekst];
          const alle = `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`;
          if (!e)
            return `
            <h1 id="skjerm-tittel">${esc(R.t("Dagens Yatzy"))}</h1>
            <p class="ingress">${esc(R.t("Nye terninger er klare!"))}</p>
            ${R.ui.dokk(R.ui.knapp(R.t("Dagens Yatzy"), "dagens"), R.ui.lenkerad(R.ui.lenke(R.t("Til Terninga"), "tilbake"), alle))}`;
          const sp = dagensSpill(S);
          const res = sp && sp.ferdig && sp.resultat && sp.resultat.teller ? sp.resultat : null;
          const rekke = dagRekke(S);
          const tittel = !e.full ? R.t("Godt forsøk!") : res && res.nyRekord ? R.t("Ny rekord på dagens Yatzy!") : e.poeng >= 250 ? R.t("Råsterkt!") : e.poeng >= 200 ? R.t("Godt jobba!") : R.t("Godt kjempa!");
          const linjer = [R.t("Alle i hele landet får de samme terningene i dag.")];
          if (res && res.nyRekord) linjer.push(R.t("Forrige rekord på dagens Yatzy: {n}.", { n: res.gml }));
          else if (e.full && S.daglig.rekord > e.poeng) linjer.push(R.t("Din rekord på dagens Yatzy: {n}.", { n: S.daglig.rekord }));
          if (!e.full) linjer.push(R.t("Blokka ble ikke full i dag."));
          const merke = (pa, tekst) => `<li class="${pa ? "pa" : ""}"><span aria-hidden="true">${pa ? "✓" : "–"}</span> ${esc(tekst)}</li>`;
          const blokk = sp && sp.ferdig ? `<section class="seksjon"><h2>${esc(R.t("Blokka"))}</h2>${tabellHtml(sp, { slutt: true })}</section>` : "";
          return `
            ${R.ui.banner({ etikett: `${R.t("Dagens Yatzy")} · ${langDato(d.tekst)}`, tittel, tekst: linjer.join(" "), klasse: "aksent", stemning: e.full && e.poeng >= 200 ? "jubel" : "" })}
            <p class="tg-sluttpoeng"><b>${e.poeng}</b> ${esc(R.t("poeng"))}</p>
            <ul class="tg-dagmerker" aria-label="${esc(R.t("Dagens Yatzy"))}">
              ${merke(e.bonus, R.t("Bonus"))}
              ${merke(e.yatzy, R.t("Yatzy"))}
            </ul>
            <div class="tg-dagboks">
              ${rekke ? `<p class="tg-dagrekke"><span aria-hidden="true">🔥</span> ${esc(R.t("{dager} på rad", { dager: R.flertall(rekke, "dag", "dager") }))}</p>` : ""}
              ${nedtellingHtml()}
            </div>
            ${blokk}
            ${R.ui.flereSpill({ antall: 1 })}
            ${R.ui.dokk(R.ui.knapp(R.t("Del resultatet"), "del-dag"), R.ui.lenkerad(R.ui.lenke(R.t("Til Terninga"), "tilbake"), alle))}`;
        },
        inn(S) {
          startNedtelling();
          if (!nyttDagsresultat) return;
          nyttDagsresultat = false;
          const e = S.daglig.dager[R.dag().tekst];
          // Celebrate in proportion: fanfare for a good full pad, a gentle note otherwise.
          if (e && e.full && e.poeng >= 200) {
            R.lyd.fanfare();
            R.vibrer([40, 60, 120]);
            R.konfetti();
          } else {
            R.lyd.riktig();
            setTimeout(() => R.lyd.pling(), 260);
          }
          const fortsatt = R.vakt();
          setTimeout(() => fortsatt() && R.visInstallTips(), 2400);
        },
      },
    },

    handlinger: (H = {
      async nytt(el, e, S) {
        byttSpor(S, false); // a new game replaces only the ordinary one (today's Yatzy waits beside it)
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        S.spill = null;
        R.gaTil("oppsett");
      },
      endre: () => R.gaTil("oppsett"),
      fortsett(el, e, S) {
        byttSpor(S, false);
        if (pagar(S)) R.gaTil("spill");
      },
      // Today's Yatzy: the game under way, a new one, or the day's result.
      dagens: (el, e, S) => R.gaTil(apneDagens(S)),
      "del-dag"(el, e, S) {
        const d = dagDeling(S, R.dag().tekst);
        if (d) R.del(d.tittel, d.tekst, d.url, { kort: d.kort });
      },
      variant(el, e, S) {
        S.oppsett.variant = VARIANTER[el.dataset.v] ? el.dataset.v : "vanlig";
        R.vis();
      },
      start(el, e, S) {
        nyttSpill(S);
        R.gaTil("spill");
      },
      igjen(el, e, S) {
        S.oppsett.variant = S.spill ? S.spill.variant : S.oppsett.variant;
        S.antall = S.spill ? S.spill.antall : S.antall;
        nyttSpill(S);
        R.gaTil("spill");
      },

      roboter(el, e, S) {
        S.oppsett.roboter = R.klamp(Number(el.dataset.v) || 0, 0, 3);
        R.vis();
      },
      nivaa(el, e, S) {
        S.oppsett.nivaa = NIVAER.includes(el.dataset.v) ? el.dataset.v : "middels";
        R.vis();
      },
      "hopp-anim"(el, e, S) {
        if (!S.spill || !erRobot(S.spill, S.spill.tur)) return;
        hoppAnim = true;
        const lenke = el.closest(".lenkerad") ? el : null;
        if (lenke) lenke.remove();
        driv(); // the next step at once
      },

      hold(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || ruller || laas) return;
        if (erRobot(sp, sp.tur) && !robotTrykk) return;
        if (andresTur(sp)) return;
        const i = Number(el.dataset.v);
        if (!(i >= 0 && i < sp.terninger.length)) return;
        if (sp.kast === 0) {
          R.toast(R.t("Kast terningene først"));
          return;
        }
        if (igjen(sp) <= 0) {
          R.toast(R.t("Ingen kast igjen – velg et felt"));
          return;
        }
        sp.holdt[i] = !sp.holdt[i];
        if (sp.holdt[i]) R.lyd.pop();
        else R.lyd.tone(420, 0, 0.08, "sine", 0.16, 300);
        R.vibrer(8);
        // Changed in place (no redraw), so quick taps on several dice and then «Kast» all count:
        // the die hops to the rail (or back to the felt).
        R.terninger.hold(BRETT, i, sp.holdt[i], { etikett: terningEtikett, verdi: sp.terninger[i], rolig: hoppAnim });
        const hint = R.$("#tg-hint");
        if (hint) hint.textContent = sp.holdt.every(Boolean) ? R.t("Alle er holdt – velg et felt, eller slipp en terning") : hintTekst(sp);
        R.lagre();
      },

      async kast(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || ruller || laas || alleFulle(sp)) return;
        if (erRobot(sp, sp.tur) && !robotTrykk) return;
        if (paNett(sp)) {
          // The room rolls: the dice this phone holds go with the move, the numbers come back.
          if (andresTur(sp) || igjen(sp) <= 0 || R.nett.venter()) return;
          const maske = sp.kast === 0 ? sp.terninger.map(() => 0) : sp.holdt.map((h) => (h ? 1 : 0));
          if (sp.kast > 0 && maske.every(Boolean)) return R.toast(R.t("Alle terningene er holdt – slipp én, eller velg et felt"));
          R.nett.send({ kast: maske });
          return;
        }
        const vei = sveipKast; // a fling on the tray says where and how hard
        sveipKast = null;
        if (igjen(sp) <= 0) return;
        const indekser = rull(sp);
        if (!indekser.length) {
          R.toast(R.t("Alle terningene er holdt – slipp én, eller velg et felt"));
          return;
        }
        R.lagre(); // the result is saved before the dice land: a reload shows where they ended up
        ruller = true;
        const brett = R.$("#tg-brett");
        if (brett) brett.dataset.ruller = "1"; // gone with the next redraw, when the dice have landed
        R.$$('#skjerm .dokk button, #skjerm [data-h="sett"]').forEach((b) => (b.disabled = true));
        const hint = R.$("#tg-hint");
        if (hint) hint.textContent = R.t("Terningene ruller …");
        const angre = R.$("#tg-angre");
        if (angre) angre.remove();
        const fortsatt = R.vakt();
        await R.terninger.kast(BRETT, { verdier: sp.terninger, indekser, retning: vei && vei.retning, styrke: vei && vei.styrke, rolig: hoppAnim });
        ruller = false;
        if (!fortsatt()) return;
        R.vis();
        const kastet = R.ramsOpp(sp.terninger.map(String));
        R.si(erRobot(sp, sp.tur) ? R.t("{navn} kastet {terninger}.", { navn: navnFor(sp, sp.tur), terninger: kastet }) : R.t("Du kastet {terninger}.", { terninger: kastet }));
        if (!hoppAnim) feirKast(sp);
        R.lagre();
        driv();
      },

      async sett(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || ruller || laas) return;
        const kat = el.dataset.v;
        const V = VAR(sp);
        const kort = sp.kort[sp.tur];
        if (!V.alle.includes(kat) || kort[kat] != null) return;
        const robot = erRobot(sp, sp.tur);
        if (robot && !robotTrykk) return;
        if (andresTur(sp)) return;
        if (paNett(sp) && sp.kast > 0) return void R.nett.send({ sett: kat });
        if (sp.kast === 0) {
          R.toast(R.t("Kast terningene først"));
          el.classList.remove("risting");
          void el.offsetWidth;
          el.classList.add("risting");
          return;
        }
        const verdi = poeng(kat, sp.terninger);
        const forBonus = summer(sp.variant, kort).bonus;
        sp.angre = {
          tur: sp.tur,
          kat,
          terninger: sp.terninger.slice(),
          vri: sp.vri.slice(),
          holdt: sp.holdt.slice(),
          kast: sp.kast,
          spart: sp.spart[sp.tur] || 0,
        };
        kort[kat] = verdi;
        sp.spart[sp.tur] = (sp.spart[sp.tur] || 0) + sparesVed(sp.variant, sp.kast);
        const fikkBonus = !forBonus && summer(sp.variant, kort).bonus;
        const navn = katNavn(kat, sp);

        // The box gets its number at once; the next turn is drawn a moment later.
        el.className = "tg-felt fylt ny" + (verdi === 0 ? " null" : ""); // class names // sprak-ok
        const vEl = el.querySelector(".tg-verdi");
        if (vEl) vEl.textContent = verdi === 0 ? "–" : String(verdi);
        R.$$('#skjerm .dokk button, #skjerm [data-h="sett"], #skjerm [data-h="hold"]').forEach((b) => (b.disabled = true));
        const hvem = navnFor(sp, sp.tur);
        let melding;
        if (fikkBonus) {
          R.lyd.fanfare();
          melding = R.t("Bonus! +{n} til {navn}", { n: V.bonus, navn: hvem });
          R.vibrer([30, 40, 90]);
        } else if (verdi > 0) {
          R.lyd.riktig();
          melding = sp.antall > 1 ? R.t("+{n} på {felt} til {navn}", { n: verdi, felt: navn, navn: hvem }) : R.t("+{n} på {felt}", { n: verdi, felt: navn });
          R.vibrer(20);
        } else {
          R.lyd.tone(330, 0, 0.12, "triangle", 0.09, 220);
          melding = R.t("{felt} er strøket", { felt: navn });
          R.vibrer(10);
        }
        R.si(verdi > 0 ? R.t("{n} poeng på {felt}.", { n: verdi, felt: navn }) : R.t("{felt} er strøket.", { felt: navn }));

        if (robot) sp.angre = null; // only a person's own box can be taken back
        // Next turn (saved now, so a reload lands on the right player).
        if (!alleFulle(sp)) {
          sp.tur = (sp.tur + 1) % sp.antall;
          sp.kast = 0;
          sp.holdt = sp.holdt.map(() => false);
        }
        R.lagre();
        if (erDag(sp)) meldIGang(S);
        laas = true;
        const fortsatt = R.vakt();
        await R.vent(R.rolig() || hoppAnim ? 250 : 750);
        laas = false;
        if (!fortsatt()) return;
        if (!erRobot(sp, sp.tur)) hoppAnim = false; // a person's turn: the phone shows its moves again next time
        R.vis();
        R.toast(melding); // after the redraw, so it sits above the new action area
        if (alleFulle(sp)) {
          R.si(erDag(sp) ? R.t("Blokka er full. Trykk på «Se resultatet».") : R.t("Blokka er full. Trykk på «Se kåringen»."));
          R.lyd.pling();
        } else if (sp.antall > 1) {
          const hode = R.$(".tg-hode");
          if (hode) hode.classList.add("ny");
          R.lyd.pop();
          R.si(R.t("{navn} sin tur.", { navn: navnFor(sp, sp.tur) }));
        }
        driv();
      },

      // Take back the last box: the same player gets the same dice and rolls back.
      angre(el, e, S) {
        const sp = S.spill;
        const a = sp && sp.angre;
        if (!a || ruller || laas || sp.ferdig) return;
        delete sp.kort[a.tur][a.kat];
        sp.tur = a.tur;
        sp.terninger = a.terninger;
        sp.vri = a.vri;
        sp.holdt = a.holdt;
        sp.kast = a.kast;
        sp.spart[a.tur] = a.spart;
        sp.angre = null;
        stoppRobot();
        R.lyd.snu();
        R.toast(R.t("Angret – {felt} er ledig igjen", { felt: katNavn(a.kat, sp) }));
        R.vis();
        R.si(R.t("Angret. {navn} velger på nytt.", { navn: navnFor(sp, sp.tur) }));
      },

      blokka(el, e, S) {
        const sp = S.spill;
        if (!sp) return;
        R.ark(`
          <h2 id="ark-tittel">${esc(R.t("Blokka"))}</h2>
          ${tabellHtml(sp)}
          ${VAR(sp).spar && sp.spart.some((n) => n) ? `<p class="hjelp">${esc(R.t("Sparte kast: {liste}", { liste: sp.spart.map((n, i) => `${navnFor(sp, i)} ${n}`).join(" · ") }))}</p>` : ""}
          <button class="knapp" data-h="lukk-ark">${esc(R.t("Spill videre"))}</button>`);
      },

      kaaring(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || !alleFulle(sp) || laas) return;
        if (erDag(sp)) {
          ferdigDag(S, sp);
          return R.gaTil("dagens");
        }
        if (!paNett(sp)) lagreRekord(S);
        sp.ferdig = true;
        sp.angre = null;
        R.gaTil("slutt");
      },

      async avslutt(el, e, S) {
        const sp = S.spill;
        if (!pagar(S) || ruller || laas) return;
        const fortsatt = R.vakt();
        const tom = sp.kort.every((k) => !Object.keys(k).length);
        if (erDag(sp)) {
          // Today's Yatzy: nothing scored yet → it simply waits (the same dice come back); with
          // points, «Avslutt» makes them the day's one result.
          if (tom) {
            byttSpor(S, false);
            return R.gaTil("hjem");
          }
          if (!(await R.bekreft(R.t("Avslutte dagens Yatzy?"), R.t("Poengene så langt blir dagens resultat – du får bare ett forsøk."), R.t("Avslutt"), R.t("Spill videre"))) || !fortsatt() || !pagar(S)) return;
          ferdigDag(S, sp);
          return R.gaTil("dagens");
        }
        if (tom) {
          if (!(await R.bekreft(R.t("Avslutte spillet?"), sp.antall > 1 ? R.t("Ingen har fått poeng ennå. Dere kan alltid starte et nytt.") : R.t("Du har ikke fått poeng ennå. Du kan alltid starte et nytt."), R.t("Avslutt"), R.t("Spill videre"))) || !fortsatt()) return;
          S.spill = null;
          R.gaTil("hjem");
          return;
        }
        if (!(await R.bekreft(R.t("Avslutte spillet?"), R.t("Dere går rett til kåringen med poengene så langt."), R.t("Avslutt"), R.t("Spill videre"))) || !fortsatt() || !pagar(S)) return;
        lagreRekord(S);
        sp.ferdig = true;
        sp.angre = null;
        R.gaTil("slutt");
      },
    }),
  });

  // For the tests (node:vm): the slots, today's Yatzy and its share.
  Regler.spill = { deler, byttSpor, nyDag, apneDagens, rull, ferdigDag, dagDeling };
})();
