/* Ballongen — «Galgen for barn»: hangman without the gallows.
   A basket hangs under a bunch of balloons. Guess the word letter by letter; every wrong letter
   pops a balloon. Find the word before the last balloon pops and the basket sails on – if not, a
   parachute opens and the basket lands softly in the grass. Three ways to play:
   Sammen        – alone or all together, words from the shared word bank (window.RUSJ_ORD).
   Mot hverandre – take turns, one letter each; points for every letter found, a bonus for the word.
   Eget ord      – one player types a secret word on the game's own keyboard, the others guess.
   On the net (R.nett) «Eget ord» is played with a phone each: see «On the net» below. */
(function () {
  "use strict";

  const R = window.Rusj;
  const esc = R.esc;
  const BANK = window.RUSJ_ORD || { kategorier: [] };

  // ---------- Letters ----------

  // The keyboard follows the edition: English has no Æ, Ø, Å (its last row has wider keys instead)
  // – on one phone. On the net the guessers' keys are all 29 on every phone (see tastatur).
  const ENGELSK = R.sprak === "en";
  const ALLE_RADER = ["ABCDEFGH", "IJKLMNOP", "QRSTUVWX", "YZÆØÅ"]; // sprak-ok
  const RADER = ENGELSK ? ["ABCDEFGH", "IJKLMNOP", "QRSTUVWX", "YZ"] : ALLE_RADER;
  const ALFABET = RADER.join("").split("");
  // On the net the RULES know every letter of the three editions, whatever this phone's own keys
  // are: phones on different editions can meet in one room (the address decides the edition, the
  // room code does not), and they must agree on what is a word and what is a guess.
  const ALLE_BOKSTAVER = ALLE_RADER.join("").split("");
  const stor = (t) => String(t == null ? "" : t).toLocaleUpperCase("nb");
  const bokstavene = (ord) => stor(ord).replace(/[^A-ZÆØÅ]/g, "");
  const unike = (ord) => Array.from(new Set(bokstavene(ord).split("")));
  const antallI = (ord, b) => bokstavene(ord).split(b).length - 1;
  // A custom word typed in capitals is shown as «Katt» in lists.
  const pent = (ord) => {
    const t = String(ord);
    return t === stor(t) ? t.charAt(0) + t.slice(1).toLocaleLowerCase("nb") : t;
  };

  // ---------- Words from the shared word bank ----------
  // Only words that work on the board: letters (a space or hyphen between at most three parts),
  // 3–14 letters, no part longer than 13 characters, no abbreviations like USA or SFO.

  const ORD = [];
  const KAT = [];
  const LOVLIG = /^[A-ZÆØÅ]+(?:[ -][A-ZÆØÅ]+){0,2}$/;
  // Too grim for a children's game (death, disease, weapons), per edition's word bank.
  const DYSTERT = new Set(
    {
      nb: ["svartedauden", "pestlege", "blod", "neseblod", "de dødes dag", "udødelighet", "våpen", "krig", "gift", "kiste"], // sprak-ok
      en: ["blood", "hangman", "tomb", "sarcophagus", "evacuee", "ration book", "gunpowder plot"], // sprak-ok
      da: ["blod", "galgespil", "gravkammer", "sarkofag", "kirkegård"], // sprak-ok
    }[R.sprak] || [],
  );
  // Shown names that differ from the shared word bank (it also holds Sahara, Eiffeltårnet …).
  const KATNAVN = { land: R.t("Steder i verden") };
  BANK.kategorier.forEach((k) => {
    let n = 0;
    k.ord.forEach((e) => {
      const o = String(e[0] || "").trim();
      const t = stor(o);
      const lengde = bokstavene(t).length;
      if (!LOVLIG.test(t) || lengde < 3 || lengde > 14 || t.split(" ").some((d) => d.length > 13)) return;
      if (o === t && lengde <= 4) return;
      if (DYSTERT.has(o.toLocaleLowerCase("nb"))) return;
      ORD.push({ k: k.id, o, n: e[1], h: String(e[2] || "").trim() });
      n += 1;
    });
    if (n) KAT.push({ id: k.id, navn: KATNAVN[k.id] || k.navn, ikon: k.ikon });
  });
  const katMedId = (id) => KAT.find((k) => k.id === id);
  const ALLE_KAT = KAT.map((k) => k.id);
  const stokk = R.kortstokk("ord", ORD.length);

  // Hints the writer can give with a custom word.
  const EGNE_KAT = [
    { id: "dyr", navn: R.t("Et dyr"), ikon: "🦊" },
    { id: "mat", navn: R.t("Mat eller drikke"), ikon: "🍕" },
    { id: "ting", navn: R.t("En ting"), ikon: "🧸" },
    { id: "sted", navn: R.t("Et sted"), ikon: "📍" },
    { id: "gjore", navn: R.t("Noe man gjør"), ikon: "🏃" },
    { id: "figur", navn: R.t("En figur fra film eller bok"), ikon: "🦸" },
    { id: "natur", navn: R.t("Natur og vær"), ikon: "🌳" },
    { id: "annet", navn: R.t("Noe helt annet"), ikon: "✨" },
  ];
  const egenKat = (id) => EGNE_KAT.find((k) => k.id === id);

  const MODUSER = [
    { v: "sammen", tittel: R.t("Gjett sammen"), tekst: R.t("Alene eller alle sammen"), ikon: "🎈" },
    { v: "tur", tittel: R.t("Mot hverandre"), tekst: R.t("Én bokstav hver – flest poeng vinner"), ikon: "🏆" },
    { v: "eget", tittel: R.t("Eget ord"), tekst: R.t("Én lager et hemmelig ord, de andre gjetter"), ikon: "✍️" },
  ];
  const NIVAER = [
    { v: 1, navn: R.t("Lett"), n: [1], tekst: R.t("Kjente ord – fint for de minste.") },
    { v: 2, navn: R.t("Middels"), n: [1, 2], tekst: R.t("Lette og litt lurere ord.") },
    { v: 3, navn: R.t("Vanskelig"), n: [2, 3], tekst: R.t("Lengre og lurere ord – for store og små eksperter.") },
  ];
  // A text with one name (or word) in bold: the text is escaped, then {plass} gets the markup.
  const medFet = (tekst, plass, verdi) => esc(tekst).replace(`{${plass}}`, () => `<b>${esc(verdi)}</b>`);
  const niva = (v) => NIVAER.find((x) => x.v === v) || NIVAER[0];
  const BALLONGER = [6, 8, 10];
  const RUNDER = [3, 5, 10];
  const BONUS = 2; // for the one who finds the last letter (Mot hverandre)
  const MAKS_BOKSTAVER = 14;
  const PASSASJERER = ["🐻", "🐰", "🐱", "🐶", "🐼", "🦊", "🐸", "🐧", "🐨", "🐯", "🐵", "🐷", "🐹", "🦁"];
  const STD = { modus: "sammen", niva: 1, kat: null, runder: 5, ballonger: 8, egne: 1 };

  let H; // the actions, so one can call another
  // One-shot effects for the next draw (never replayed by a later redraw or a reload).
  let effekt = { pang: null, blas: null, ny: null, utfall: false };
  let visUtkast = false; // the writer holds the eye to see the secret word

  const pagar = (S) => !!(S.spill && !S.spill.ferdig);

  // ---------- Words and rounds ----------

  function filter(o) {
    const lov = new Set(niva(o.niva).n);
    const kat = o.kat ? new Set(o.kat) : null;
    return (i) => lov.has(ORD[i].n) && (!kat || kat.has(ORD[i].k));
  }
  function tellOrd(o) {
    const f = filter(o);
    let n = 0;
    for (let i = 0; i < ORD.length; i++) if (f(i)) n++;
    return n;
  }

  function lagRunde(sp, w, rng) {
    const tur = sp.modus === "tur" ? (sp.start + sp.nr) % sp.antall : -1;
    return Object.assign(w, {
      gjettet: [], // letters in the order they were tried
      hvem: [], // who tried each letter (Mot hverandre), −1 otherwise
      hint: 0,
      hintB: "", // the letter the last hint showed
      tur,
      utfall: null, // "reddet" | "landet"
      angre: false, // the last letter can still be taken back
      pass: R.velg(PASSASJERER, rng), // (rng: the move's own generator on the net)
    });
  }
  function nyttOrd(sp) {
    const i = stokk.neste(filter(sp));
    const w = ORD[i >= 0 ? i : 0];
    return lagRunde(sp, { o: w.o, k: w.k, h: w.h, egen: false, skriver: -1 });
  }

  // «Angre» only rescues a mis-tap: once per word, within a few seconds of the tap.
  const ANGRE_MS = 3000;
  const kanAngre = (r) => !!(r && r.angre && !r.angreBrukt && r.gjettet.length && Date.now() - (r.angreTid || 0) < ANGRE_MS);
  let angreTimer = null;
  function skjulAngreSnart(S) {
    clearTimeout(angreTimer);
    const fortsatt = R.vakt();
    const r = S.spill && S.spill.r;
    const antall = r ? r.gjettet.length : 0;
    angreTimer = setTimeout(() => {
      const na = S.spill && S.spill.r;
      if (fortsatt() && na === r && na.gjettet.length === antall) R.vis();
    }, ANGRE_MS + 100);
  }
  const feil = (r) => r.gjettet.filter((b) => !antallI(r.o, b)).length;
  const vist = (r, b) => r.gjettet.includes(b) || r.hintB === b;
  const mangler = (r) => unike(r.o).filter((b) => !vist(r, b));

  function sjekkUtfall(sp, r) {
    if (!mangler(r).length) r.utfall = "reddet";
    else if (feil(r) >= sp.ballonger) r.utfall = "landet";
    else r.utfall = null;
  }

  // Hints in order: the category, a word that makes you think of it (word bank), then one letter.
  function hintListe(r) {
    if (r.egen) return [r.k ? "kat" : null, "bokstav"].filter(Boolean);
    return ["kat", r.h ? "tips" : null, "bokstav"].filter(Boolean);
  }
  const hintIgjen = (r) => hintListe(r).length - r.hint;
  function hintMulig(r) {
    if (r.utfall || hintIgjen(r) <= 0) return false;
    return hintListe(r)[r.hint] !== "bokstav" || mangler(r).length > 1;
  }

  // Points in a round (Mot hverandre): one per letter found, the bonus for the last one.
  function rundePoeng(r) {
    const p = {};
    r.gjettet.forEach((b, n) => {
      const i = r.hvem[n];
      const treff = antallI(r.o, b);
      if (treff && i >= 0) p[i] = (p[i] || 0) + treff;
    });
    if (r.utfall === "reddet") {
      const siste = r.hvem[r.hvem.length - 1];
      if (siste >= 0) p[siste] = (p[siste] || 0) + BONUS;
    }
    return p;
  }
  function poengSum(sp) {
    const sum = Array.from({ length: sp.antall }, () => 0);
    sp.logg.forEach((l) => Object.entries(l.pluss || {}).forEach(([i, p]) => (sum[i] += p)));
    if (sp.r) Object.entries(rundePoeng(sp.r)).forEach(([i, p]) => (sum[i] += p));
    return sum;
  }

  function loggRad(sp, r) {
    return {
      o: r.o,
      k: r.k,
      egen: !!r.egen,
      skriver: r.skriver,
      utfall: r.utfall || "landet",
      igjen: Math.max(0, sp.ballonger - feil(r)),
      pluss: sp.modus === "tur" ? rundePoeng(r) : {},
    };
  }

  function katInfo(r) {
    if (!r.k) return null;
    const k = r.egen ? egenKat(r.k) : katMedId(r.k);
    return k ? { ikon: k.ikon, navn: k.navn } : null;
  }

  // ---------- Sounds ----------

  function pang() {
    R.lyd.stoy(0, 0.1, 0.75, 3400, "highpass");
    R.lyd.tone(340, 0, 0.09, "square", 0.12, 90);
    R.vibrer(45);
  }
  function blasOpp() {
    R.lyd.tone(240, 0, 0.32, "sine", 0.16, 640);
  }
  function landing() {
    R.lyd.tone(880, 0, 1.1, "sine", 0.1, 330);
    R.lyd.tone(110, 1.05, 0.3, "sine", 0.25, 70);
    R.lyd.tone(1320, 1.4, 0.3, "sine", 0.1);
  }

  // ---------- The scene: balloons, basket and passenger ----------

  // Ten spots in the bunch; 6, 8 or 10 of them are used. Strings meet in a knot above the basket.
  const POS = { A: [120, 28], B: [88, 38], C: [152, 38], D: [57, 62], E: [183, 62], F: [104, 68], G: [136, 68], H: [75, 90], I: [165, 90], J: [120, 88] };
  const FARGE = { A: "#ff4f8b", B: "#ffd23f", C: "#59b9ff", D: "#3de3b0", E: "#a47bff", F: "#ff8a3d", G: "#9be15d", H: "#c9a2ff", I: "#ff6fb5", J: "#5ad1ff" };
  const OPPSETT = {
    6: ["B", "C", "D", "E", "F", "G"],
    8: ["A", "B", "C", "D", "E", "F", "G", "J"],
    10: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"],
  };
  // Outer and lower balloons pop first, side to side, so the bunch stays balanced.
  const SPREKK = {
    6: ["D", "G", "E", "F", "B", "C"],
    8: ["D", "J", "E", "F", "G", "B", "C", "A"],
    10: ["H", "I", "D", "J", "E", "F", "G", "B", "C", "A"],
  };
  const KNUTE = [120, 124];
  const BLEKK = "#170e2b";
  const SNOR = "#cdbce9";

  function ballong(id, klasse) {
    const [x, y] = POS[id];
    return `<g class="bl-ballong ${klasse || ""}" style="--bf: ${FARGE[id]}">
      <path d="M${x} ${y - 20}C${x + 13} ${y - 20} ${x + 18} ${y - 8} ${x + 17} ${y + 2}C${x + 15} ${y + 13} ${x + 6} ${y + 19} ${x} ${y + 20}C${x - 6} ${y + 19} ${x - 15} ${y + 13} ${x - 17} ${y + 2}C${x - 18} ${y - 8} ${x - 13} ${y - 20} ${x} ${y - 20}Z" fill="${FARGE[id]}" stroke="${BLEKK}" stroke-width="2.6"/>
      <path d="M${x - 3.5} ${y + 25}L${x} ${y + 19}L${x + 3.5} ${y + 25}Z" fill="${FARGE[id]}" stroke="${BLEKK}" stroke-width="2" stroke-linejoin="round"/>
      <ellipse cx="${x - 7}" cy="${y - 8}" rx="3.6" ry="6.5" fill="#fff" opacity=".55" transform="rotate(24 ${x - 7} ${y - 8})"/>
    </g>`;
  }
  function snor(id) {
    const [x, y] = POS[id];
    const [kx, ky] = KNUTE;
    const mx = (x + kx) / 2 + (x < kx ? 6 : x > kx ? -6 : 3);
    const my = (y + 25 + ky) / 2;
    return `<path d="M${x} ${y + 25}Q${mx} ${my} ${kx} ${ky}"/>`;
  }
  function smell(id) {
    const [x, y] = POS[id];
    const str = [0, 45, 90, 135, 180, 225, 270, 315]
      .map((v) => {
        const a = (v * Math.PI) / 180;
        return `M${(x + Math.cos(a) * 15).toFixed(1)} ${(y + Math.sin(a) * 15).toFixed(1)}L${(x + Math.cos(a) * 25).toFixed(1)} ${(y + Math.sin(a) * 25).toFixed(1)}`;
      })
      .join("");
    return `<g class="bl-pang"><path d="${str}" stroke="${FARGE[id]}" stroke-width="3.6" stroke-linecap="round"/><text x="${x}" y="${y + 5}" text-anchor="middle">${esc(R.t("PANG!"))}</text></g>`;
  }

  function scene(sp, r, o = {}) {
    const sett = OPPSETT[sp.ballonger];
    const borte = new Set(SPREKK[sp.ballonger].slice(0, feil(r)));
    const igjen = sett.filter((id) => !borte.has(id)).sort((a, b) => POS[a][1] - POS[b][1]);
    const synk = r.utfall === "landet" ? 16 : Math.round((feil(r) / sp.ballonger) * 12);
    // Mot hverandre: the player whose turn it is rides in the basket (when the word is done: the last one).
    const sist = r.hvem.length ? r.hvem[r.hvem.length - 1] : -1;
    const hvem = sp.modus !== "tur" ? -1 : r.utfall ? sist : r.tur;
    const passasjer = hvem >= 0 ? R.DYR[hvem % 20] : r.pass;
    const [kx, ky] = KNUTE;
    const boble = r.utfall ? `<g class="bl-boble"><rect x="148" y="108" width="56" height="24" rx="12"/><path d="M154 128 L147 139 L162 130Z"/><text x="176" y="125" text-anchor="middle">${esc(r.utfall === "reddet" ? R.t("Hurra!") : R.t("Puh!"))}</text></g>` : "";
    const skjerm =
      r.utfall === "landet"
        ? `<g class="bl-fallskjerm"><path d="M100 146L80 117M140 146L160 117M110 146L100 117M130 146L140 117" stroke="${SNOR}" stroke-width="1.3" fill="none"/>
            <path d="M78 117C78 89 97 74 120 74C143 74 162 89 162 117Q151 109 141 117Q130.5 109 120 117Q109.5 109 99 117Q88.5 109 78 117Z" fill="#ff6fb5" stroke="${BLEKK}" stroke-width="2.6" stroke-linejoin="round"/>
            <path d="M99 117C100 93 108 77 120 74C132 77 140 93 141 117Q130.5 109 120 117Q109.5 109 99 117Z" fill="#fff1dd" stroke="${BLEKK}" stroke-width="2" stroke-linejoin="round"/>
            <ellipse cx="102" cy="88" rx="5" ry="3" fill="#fff" opacity=".45" transform="rotate(-35 102 88)"/></g>`
        : "";
    const klasse = ["bl-scene", r.utfall || "", r.utfall && o.animer ? "animer" : ""].join(" ");
    return `<div class="${klasse}" aria-hidden="true">
      <svg viewBox="14 0 212 210" preserveAspectRatio="xMidYMax meet" focusable="false">
        <g class="bl-himmel">
          <circle cx="22" cy="20" r="1.6"/><circle cx="212" cy="16" r="2"/><circle cx="196" cy="58" r="1.4"/><circle cx="36" cy="96" r="1.4"/><circle cx="226" cy="120" r="1.6"/><circle cx="12" cy="150" r="1.3"/>
          <g class="bl-sky bl-sky1"><ellipse cx="30" cy="58" rx="20" ry="7"/><ellipse cx="40" cy="52" rx="11" ry="8"/></g>
          <g class="bl-sky bl-sky2"><ellipse cx="206" cy="150" rx="22" ry="7"/><ellipse cx="196" cy="144" rx="12" ry="8"/></g>
        </g>
        <path class="bl-bakke" d="M-400 200C-300 186 -120 196 0 199C40 186 84 190 120 193S196 184 240 194C330 204 520 186 640 196V210H-400Z"/>
        <path class="bl-gress" d="M22 192l3-7 2 7M58 188l2-6 3 6M178 188l3-7 2 7M214 191l2-6 3 6M-30 196l2-6 3 6M268 196l3-7 2 7"/>
        <g class="bl-blomst"><circle cx="40" cy="194" r="3"/><circle cx="200" cy="191" r="3"/></g>
        <g transform="translate(0 ${synk})">
          <g class="bl-fly">
            <g class="bl-bunt">
              <g class="bl-snorer" fill="none" stroke="${SNOR}" stroke-width="1.4" stroke-linecap="round" opacity=".8">${igjen.map(snor).join("")}</g>
              ${igjen.map((id) => ballong(id, id === o.blas ? "bl-blas" : "")).join("")}
              ${o.pang ? smell(o.pang) : ""}
            </g>
            ${skjerm}
            <path d="M${kx} ${ky}L100 146M${kx} ${ky}L140 146" fill="none" stroke="${SNOR}" stroke-width="1.7" stroke-linecap="round"/>
            <text class="bl-passasjer" x="120" y="147" text-anchor="middle">${passasjer}</text>
            <path d="M98 150H142L137 176Q120 181 103 176Z" fill="#c98a4b" stroke="${BLEKK}" stroke-width="2.6" stroke-linejoin="round"/>
            <path d="M104 159H136M105 167H135M111 151L109 177M120 151V179M129 151L131 177" fill="none" stroke="#8a5a2b" stroke-width="1.6" stroke-linecap="round"/>
            <rect x="95" y="145" width="50" height="8" rx="4" fill="#a8703a" stroke="${BLEKK}" stroke-width="2.4"/>
            ${boble}
          </g>
        </g>
      </svg>
    </div>`;
  }

  // ---------- Pieces ----------

  // The word as tiles. Words wrap between parts, never inside one.
  function ordRuter(r, o = {}) {
    const deler = stor(r.o).split(" ");
    const lengst = Math.max(6, ...deler.map((d) => d.length));
    const tapt = r.utfall === "landet";
    const beskrivelse = [];
    const html = deler
      .map(
        (del) =>
          `<span class="bl-del">${del
            .split("")
            .map((b) => {
              if (b === "-") {
                beskrivelse.push(R.t("bindestrek"));
                return `<span class="bl-rute tegn">-</span>`;
              }
              const synlig = vist(r, b);
              // (o.apen: the writer's own phone on the net – the letters not found yet are there, muted.)
              beskrivelse.push(synlig || tapt ? b : o.apen ? R.t("{b}, ikke funnet", { b }) : R.t("tom"));
              const ny = synlig && o.ny === b ? " ny" : "";
              if (synlig) return `<span class="bl-rute vist${r.hintB === b ? " hint" : ""}${ny}">${esc(b)}</span>`;
              if (tapt) return `<span class="bl-rute mistet">${esc(b)}</span>`;
              if (o.apen) return `<span class="bl-rute egen">${esc(b)}</span>`;
              return `<span class="bl-rute"></span>`;
            })
            .join("")}</span>`,
      )
      .join("");
    const antall = bokstavene(r.o).length;
    return `<div class="bl-ord" style="--n: ${lengst}" role="img" aria-label="${esc(R.t("Ordet har {n} bokstaver: {ruter}", { n: antall, ruter: beskrivelse.join(", ") }))}">${html}</div>`;
  }

  // av: no key can be tapped now; sendt: the letter of mine that is on its way to the room (the net).
  const EKSTRA_TASTER = ["Æ", "Ø", "Å"]; // sprak-ok
  function tast(b, r, av, sendt) {
    const provd = r.gjettet.includes(b);
    const hint = r.hintB === b;
    const treff = antallI(r.o, b) > 0;
    const underveis = sendt === b && !provd && !hint;
    const klasse = hint ? "hint" : provd ? (treff ? "riktig" : "feil") : underveis ? "sendt" : "";
    const etikett = hint ? R.t("{b}, vist med hint", { b }) : provd ? (treff ? R.t("{b}, finnes i ordet", { b }) : R.t("{b}, finnes ikke", { b })) : underveis ? R.t("{b}, sendes …", { b }) : "";
    // aria-disabled, not disabled: a used key keeps keyboard focus (the handler ignores it).
    // Æ, Ø and Å on an English phone (the net) are Norwegian letters, and say so (screen readers).
    const lang = ENGELSK && EKSTRA_TASTER.includes(b) ? ' lang="nb"' : "";
    return `<button class="bl-tast ${klasse}" data-h="bokstav" data-v="${b}" data-stille${provd || hint || r.utfall || av ? ' aria-disabled="true"' : ""}${etikett ? ` aria-label="${esc(etikett)}"` : ""}${lang}>${b}</button>`;
  }

  // o (the net only): { nett: true, les: the writer's phone – the keys show what the others have
  // tried and none can be tapped; sendes: my move on its way – nothing more can be tapped until it
  // is back }.
  // On the net the keys are all 29 on every phone, whatever its edition: a phone on another edition
  // may be in the room, and its word may have Æ, Ø or Å in it. Always all of them – were they shown
  // only when the word in play has one, the keys themselves would give that away.
  function tastatur(r, o = {}) {
    const av = !!(o.les || o.sendes);
    const sendt = o.sendes && typeof o.sendes.b === "string" ? o.sendes.b : "";
    const alle = !ENGELSK || !!o.nett;
    const rader = (alle ? ALLE_RADER : RADER).map((rad, n) => {
      let html = rad
        .split("")
        .map((b) => tast(b, r, av, sendt))
        .join("");
      if (n === 3) {
        const igjen = hintIgjen(r);
        html += `<button class="bl-tast ${alle ? "vid3" : "vid6"} bl-hintknapp" data-h="hint"${hintMulig(r) && !av ? "" : ' aria-disabled="true"'} aria-label="${esc(igjen > 0 ? R.t("Hint, {n} igjen", { n: igjen }) : R.t("Ingen flere hint"))}"><span aria-hidden="true">💡</span> ${esc(R.t("Hint"))}${igjen > 0 ? `<i aria-hidden="true">${igjen}</i>` : ""}</button>`;
      }
      return `<div class="bl-rad">${html}</div>`;
    });
    return `<div class="bl-tastatur${o.les ? " les" : o.sendes ? " venter" : ""}" role="group" aria-label="${esc(R.t("Bokstaver"))}">${rader.join("")}</div>`;
  }

  // The writer's keyboard: letters, space and delete. All keys are one action ("skriv"), so fast
  // typing is never mistaken for a ghost tap.
  // (av: on the net, while the word is on its way to the room.)
  function skriveTastatur(sp, av) {
    const tekst = sp.utkast || "";
    const fullt = bokstavene(tekst).length >= MAKS_BOKSTAVER;
    const rader = RADER.map((rad, n) => {
      let html = rad
        .split("")
        .map((b) => `<button class="bl-tast" data-h="skriv" data-v="${b}"${fullt || av ? " disabled" : ""}>${b}</button>`)
        .join("");
      if (n === 3) {
        const kanMellomrom = tekst && !tekst.endsWith(" ") && tekst.split(" ").length < 3 && !fullt && !av;
        html += `<button class="bl-tast ${ENGELSK ? "vid4" : "vid"}" data-h="skriv" data-v="mellomrom"${kanMellomrom ? "" : " disabled"}>${esc(R.t("Mellomrom"))}</button>`;
        html += `<button class="bl-tast${ENGELSK ? " vid" : ""}" data-h="skriv" data-v="slett" aria-label="${esc(R.t("Slett siste bokstav"))}"${tekst && !av ? "" : " disabled"}>⌫</button>`;
      }
      return `<div class="bl-rad">${html}</div>`;
    });
    return `<div class="bl-tastatur" role="group" aria-label="${esc(R.t("Bokstaver"))}">${rader.join("")}</div>`;
  }

  function utkastHtml(sp) {
    const tekst = sp.utkast || "";
    if (!tekst) return `<span class="bl-utkast-tom">${esc(R.t("Trykk på bokstavene nedenfor"))}</span>`;
    return tekst
      .split(" ")
      .map((del) => `<span class="bl-del">${del.split("").map((b) => `<span class="bl-prikk">${visUtkast ? esc(b) : "●"}</span>`).join("")}</span>`)
      .join("");
  }
  function tegnUtkast() {
    const el = R.$(".bl-utkast");
    if (el && R.S.spill) el.innerHTML = utkastHtml(R.S.spill);
  }

  // Who is playing right now (Mot hverandre) or who wrote the word (Eget ord).
  function hvemRad(sp, r) {
    if (sp.modus === "tur") {
      const p = poengSum(sp)[r.tur] || 0;
      return `<p class="bl-hvem">${R.avatar(r.tur)}<span>${medFet(R.t("{navn} sin tur"), "navn", R.navn(r.tur))}</span><span class="bl-hvem-poeng">${p} ${esc(R.t("p", { n: p }))}</span></p>`;
    }
    if (paNett(sp) && R.nett.erMeg(r.skriver)) return `<p class="bl-hvem">${R.avatar(r.skriver)}<span>${esc(R.t("De andre gjetter ordet ditt"))}</span></p>`;
    if (sp.modus === "eget" && r.skriver >= 0) return `<p class="bl-hvem">${R.avatar(r.skriver)}<span>${medFet(R.t("Ord fra {navn}"), "navn", R.navn(r.skriver))}</span></p>`;
    return "";
  }

  function hintRad(r) {
    const deler = [];
    const k = katInfo(r);
    const liste = hintListe(r);
    for (let n = 0; n < r.hint; n++) {
      if (liste[n] === "kat" && k) deler.push(`<span class="bl-hintbrikke"><span aria-hidden="true">${k.ikon}</span>${esc(k.navn)}</span>`);
      if (liste[n] === "tips") deler.push(`<span class="bl-hintbrikke tips"><span aria-hidden="true">💭</span>${medFet(R.t("Tenk på: {tips}"), "tips", r.h)}</span>`);
    }
    return deler.length ? `<div class="bl-hintrad" aria-live="polite">${deler.join("")}</div>` : "";
  }

  const TEKST_REDDET = [R.t("Kurven seiler videre!"), R.t("Hurra – kurven er reddet!"), R.t("Høyt over trærne!"), R.t("Rett til værs!"), R.t("Det gikk som en lek!")];
  const TEKST_LANDET = [R.t("Fallskjermen tok kurven – myk landing!"), R.t("Puh! Kurven landet mykt i gresset."), R.t("Ingen fare – kurven har fallskjerm!"), R.t("Myk landing – neste ord klarer dere!")];

  function utfallTekst(sp, r) {
    const liste = r.utfall === "reddet" ? TEKST_REDDET : TEKST_LANDET;
    let tekst = liste[R.hash(r.o + sp.nr) % liste.length];
    if (r.utfall === "reddet") {
      const igjen = sp.ballonger - feil(r);
      tekst += ` ${igjen === sp.ballonger ? R.t("Ikke én eneste ballong sprakk!") : R.t("{ballonger} igjen.", { ballonger: R.flertall(igjen, "ballong", "ballonger") })}`;
    }
    return tekst;
  }

  // ---------- On the net (R.nett, rusj/kit/nett.js) ----------
  // «Eget ord» with a phone each, 2–6. It is the way of playing where a player makes the word, and
  // that is the fun of it; and as round one phone, the others guess it together: anyone who is not
  // the writer may tap a letter, there are no turns. In the order of the seats each player makes a
  // secret word on their own phone – one or two each (the host's «Hvor mange ord?»), with the
  // host's number of balloons. No points, as on one phone: «Kåringen» counts the baskets saved.
  // The moves:
  //   { ord: "RAR BIL", k: "ting", nr }  the word for word number nr, from the one whose turn it is
  //                      to make it (k: the writer's hint, or ""). Cleaned with rensOrd before it
  //                      is sent and again when it is played (a modified phone could send
  //                      anything): R.nett.tekst, then only the letters A–Z and Æ Ø Å;
  //   { b: "A", nr }     a guesser tries a letter of word nr;
  //   { hint: n, nr }    a guesser asks for hint number n of word nr;
  //   { neste: nr }      word nr is done: the next player in the ring goes on (and makes the next).
  // Anything else, or anything the rules don't allow now (nettLes), is ignored the same way on
  // every phone. Chance – the passenger, the letter a hint shows – comes from the move's own
  // generator (okt.rng). No «Angre» on the net: the others have seen the letter.
  // A seat that leaves is never waited for: the words it had left to make go (the one it was about
  // to make too), a word it has given is guessed to the end, and the next one in the ring goes on.
  // Friends level: the secret word is a move in the room's list, so it is in every phone's memory
  // before it is guessed (kept in the room and deleted with it, at the latest after 24 hours). The
  // guessers' screens never have it – not in a tile, a label, a title or an attribute – before it
  // is found or the basket has landed; a modified phone could read the list.
  const paNett = (sp) => !!sp && sp.nett === true && !!R.nett;
  const meg = () => (R.nett ? R.nett.meg() : -1);
  // The next seat still in after seat s (s itself when nobody else is).
  function nesteInne(sp, s) {
    for (let k = 1; k <= sp.antall; k++) {
      const i = (s + k) % sp.antall;
      if (!sp.ute.includes(i)) return i;
    }
    return s;
  }
  // Who makes word number sp.nr (−1: nobody is left to).
  const giver = (sp) => (sp.nr < sp.plan.length ? sp.plan[sp.nr] : -1);
  // Who goes on when the word is done: the next one in the ring after the writer – a guesser, so
  // somebody who is there – and the one who makes the next word when there is one.
  const leder = (sp) => nesteInne(sp, sp.r.skriver);
  const kanGjette = (sp) => paNett(sp) && !sp.ferdig && !!sp.r && !sp.r.utfall && meg() >= 0 && meg() !== sp.r.skriver && !sp.ute.includes(meg());
  // Who makes the word on the «skriv» screen.
  const skriverNa = (sp) => (paNett(sp) ? giver(sp) : sp.nr % sp.antall);

  // A word a player has made, as the rules take it: one line of letters – A–Z and Æ Ø Å, the same
  // on every phone whatever its edition (see ALLE_BOKSTAVER) – in one to three parts with one
  // space between, 2–14 letters, no part longer than 13. null: not a word. R.nett.tekst puts a
  // letter typed in two pieces (A + a ring) together; beyond that nothing is changed to make it
  // fit (no upper-casing, no cutting), so no phone can read it differently from another.
  const EGET_ORD = new RegExp(`^[${ALLE_BOKSTAVER.join("")}]{1,13}(?: [${ALLE_BOKSTAVER.join("")}]{1,13}){0,2}$`);
  function rensOrd(tekst) {
    if (typeof tekst !== "string" || !R.nett) return null;
    const t = R.nett.tekst(tekst, 60);
    if (!EGET_ORD.test(t)) return null;
    const n = t.replace(/ /g, "").length;
    return n >= 2 && n <= MAKS_BOKSTAVER ? t : null;
  }

  // What a move from this seat is right now, by the rules – null when they don't allow it. The one
  // place that decides: before a move is sent, when it is played, and whether a move this phone
  // has on its way still makes sense.
  function nettLes(sp, t, sete) {
    if (!paNett(sp) || sp.ferdig || !t || typeof t !== "object" || !Number.isInteger(sete) || sete < 0 || sete >= sp.antall || sp.ute.includes(sete)) return null;
    const r = sp.r;
    if (typeof t.ord === "string") {
      const ord = rensOrd(t.ord);
      if (r || t.nr !== sp.nr || sete !== giver(sp) || !ord) return null;
      return { type: "ord", ord, k: typeof t.k === "string" && egenKat(t.k) ? t.k : null };
    }
    if (typeof t.b === "string") {
      if (!r || r.utfall || t.nr !== sp.nr || sete === r.skriver || !ALLE_BOKSTAVER.includes(t.b) || vist(r, t.b)) return null;
      return { type: "b", b: t.b };
    }
    if (Number.isInteger(t.hint)) {
      if (!r || r.utfall || t.nr !== sp.nr || sete === r.skriver || t.hint !== r.hint || !hintMulig(r)) return null;
      return { type: "hint" };
    }
    if (Number.isInteger(t.neste)) {
      if (!r || !r.utfall || t.neste !== sp.nr || sete !== leder(sp)) return null;
      return { type: "neste" };
    }
    return null;
  }

  // A move of mine on its way to the room: { t, ved, igjen, tid } – the move, the moves played on
  // this phone when it was last sent, the same number when it was last sent again by itself (−1:
  // never), and when that was. Two guessers may tap at the same moment, and each move asks for the
  // same place in the room's list: the room takes the first and drops the other («utdatert»).
  // NETT.etter then sends mine again if the rules still allow it (the word is not done, nobody
  // tried that letter) – once per move that came in between, never on a timer (the house pattern:
  // Brevduen, Hjerteknuseren). When they don't, it is dropped, and the screen shows why: the key
  // is used, or the word is done.
  let venter = null;
  let antallTrekk = 0; // moves played on this phone in this match
  let tegnes = false; // a live move changed the state: etter() draws
  let tilTopps = false; // … and the word was done by it: the answer is shown from the top
  let feire = false; // the match ended on this phone just now (a replay is silent)
  // How long a move that was sent again by itself is taken to be on its way without the kit
  // saying so (see paVei). Only what this phone shows and lets be tapped – never the match.
  const TREG_MS = 1500;
  let tregTimer = null;
  // My move is on its way: sent, and not back. A move the room dropped for another reason than
  // «utdatert» («fort», its brake on fast messages) is forgotten here – a draw is all the kit does
  // then – so the key is live again and nothing goes by itself later.
  // Once a move has been sent again by itself, the kit cannot tell: the room's «utdatert» for the
  // first one comes after, and clears the kit's mark for the second. So this phone takes it to be
  // on its way – for a short while (TREG_MS). Was it stopped too («fort»: then the kit does
  // nothing at all), no answer ever comes; so after that while it is forgotten, the keys and the
  // button are live again (slippSnart draws), and a tap sends again. Never a dead end – and never
  // a move counted twice: should the first one arrive after all, the room refuses the second (its
  // place in the list is taken), and the rules ignore a letter, a hint or a «next» that is played.
  function paVei(sp) {
    if (!venter || !nettLes(sp, venter.t, meg())) return false;
    if (R.nett.venter() || antallTrekk > venter.ved) return true;
    if (venter.igjen === antallTrekk && performance.now() - venter.tid < TREG_MS) return true;
    venter = null;
    return false;
  }
  // Send a move of mine. false: it did not go (not allowed now, one is on its way, or no line –
  // the kit says that itself).
  function nettSend(sp, t) {
    if (paVei(sp) || !nettLes(sp, t, meg()) || !R.nett.send(t)) return false;
    venter = { t, ved: antallTrekk, igjen: -1, tid: performance.now() };
    return true;
  }
  // A move was sent again by itself: draw once more when the short while is over, if it is still
  // the one this phone waits for (paVei then lets go of it).
  function slippSnart(S) {
    clearTimeout(tregTimer);
    const v = venter;
    tregTimer = setTimeout(() => {
      if (venter === v && R.S === S && paNett(S.spill) && S.skjerm && S.skjerm !== "nett") R.vis();
    }, TREG_MS + 100);
  }
  // After a live move: the screen the state asks for – a new one, or the same one again.
  function nettTegn(S) {
    const sp = S.spill;
    const topp = tilTopps;
    tilTopps = false;
    if (R.S !== S || !S.skjerm || S.skjerm === "nett" || !paNett(sp)) {
      effekt = { pang: null, blas: null, ny: null, utfall: false }; // (nothing is drawn: no effect is kept for later)
      return;
    }
    const mal = NETT.skjerm(S);
    if (S.skjerm !== mal) return R.gaTil(mal);
    R.vis();
    if (topp && typeof window.scrollTo === "function") window.scrollTo(0, 0);
  }

  const NETT = {
    min: 2,
    maks: 6,
    oppsett: (S) => ({ ballonger: S.oppsett.ballonger, egne: S.oppsett.egne }),
    oppsettTekst(o) {
      const x = o || {};
      return R.t("{ballonger} · {ord} hver", { ballonger: R.flertall(BALLONGER.includes(x.ballonger) ? x.ballonger : STD.ballonger, "ballong", "ballonger"), ord: R.flertall(x.egne === 2 ? 2 : 1, "ord", "ord") });
    },
    start(S, okt) {
      const o = okt.oppsett || {};
      const antall = R.klamp(Number(okt.antall) || 2, 2, 6);
      const egne = o.egne === 2 ? 2 : 1;
      const forste = (Math.max(1, Number(okt.kamp) || 1) - 1) % antall; // the first writer: one seat on per match
      const plan = Array.from({ length: antall * egne }, (_, i) => (forste + i) % antall);
      S.spill = {
        modus: "eget",
        nett: true,
        niva: 1,
        kat: null,
        ballonger: BALLONGER.includes(o.ballonger) ? o.ballonger : STD.ballonger,
        antall,
        egne,
        plan, // who makes each word; a seat that leaves is taken out of what is left
        runder: plan.length,
        nr: 0,
        start: 0,
        logg: [],
        r: null,
        ute: [],
        utkast: "", // (the writer's own phone only: what is typed so far, and the hint chosen)
        ekat: "",
        ferdig: false,
      };
      venter = null;
      clearTimeout(tregTimer);
      antallTrekk = 0;
      tegnes = false;
      tilTopps = false;
      feire = false;
      effekt = { pang: null, blas: null, ny: null, utfall: false };
    },
    trekk(S, t, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      // My own move is back (played or not): it is not on its way any more.
      if (venter && sete === meg() && JSON.stringify(t) === JSON.stringify(venter.t)) venter = null;
      const m = nettLes(sp, t, sete);
      if (!m) return;
      const live = !okt.gjenspill;
      const r = sp.r;
      if (m.type === "ord") {
        sp.r = lagRunde(sp, { o: m.ord, k: m.k, h: "", egen: true, skriver: sete }, okt.rng);
        sp.utkast = "";
        sp.ekat = "";
        if (live) {
          R.lyd.pop();
          R.si(sete === meg() ? R.t("Ordet er klart. Nå gjetter de andre!") : R.t("Ordet er klart. Gjett en bokstav!"));
        }
      } else if (m.type === "b") {
        const feilFor = feil(r);
        r.gjettet.push(m.b);
        r.hvem.push(sete);
        const treff = antallI(r.o, m.b);
        sjekkUtfall(sp, r);
        if (live) {
          if (treff) {
            effekt.ny = m.b;
            R.lyd.riktig();
            if (sete === meg()) R.vibrer(20);
            R.si(treff > 1 ? R.t("Riktig! {b} er med {n} ganger.", { b: m.b, n: treff }) : R.t("Riktig! {b} er med.", { b: m.b }));
          } else {
            effekt.pang = SPREKK[sp.ballonger][feilFor];
            pang();
            R.si(R.t("Ingen {b}. {ballonger} igjen.", { b: m.b, ballonger: R.flertall(sp.ballonger - feilFor - 1, "ballong", "ballonger") }));
          }
          if (r.utfall) {
            effekt.utfall = true;
            tilTopps = true;
            if (r.utfall === "reddet") {
              R.lyd.fanfare();
              R.konfetti();
              R.vibrer([30, 40, 60]);
            } else landing();
          }
        }
      } else if (m.type === "hint") {
        const type = hintListe(r)[r.hint];
        if (type === "bokstav") {
          // The letter that shows the most; never the very last one. Which, by the move's own chance.
          const igjen = mangler(r);
          const flest = Math.max(...igjen.map((b) => antallI(r.o, b)));
          r.hintB = R.velg(igjen.filter((b) => antallI(r.o, b) === flest), okt.rng);
        }
        r.hint += 1;
        if (live) {
          const k = katInfo(r);
          if (type === "bokstav") {
            effekt.ny = r.hintB;
            R.si(R.t("Hint: ordet har bokstaven {b}.", { b: r.hintB }));
          } else if (k) R.si(R.t("Hint: {hint}.", { hint: k.navn }));
          R.lyd.pling();
          if (sete === meg()) R.vibrer(15);
        }
      } else {
        sp.logg.push(loggRad(sp, r));
        sp.r = null;
        if (sp.nr + 1 >= sp.plan.length) {
          sp.ferdig = true;
          if (live) feire = true;
        } else sp.nr += 1;
      }
      if (live) tegnes = true;
    },
    // The seat left: the words it had left to make go – the one it was about to make too, so the
    // next one in the ring makes theirs. A word it has given stays and is guessed to the end.
    borte(S, sete, okt) {
      const sp = S.spill;
      antallTrekk += 1;
      if (!paNett(sp) || sp.ferdig || !Number.isInteger(sete) || sete < 0 || sete >= sp.antall || sp.ute.includes(sete)) return;
      sp.ute.push(sete);
      const fra = sp.r ? sp.nr + 1 : sp.nr;
      sp.plan = sp.plan.filter((s, i) => i < fra || s !== sete);
      sp.runder = sp.plan.length;
      // No word left to make, or (the room ends the match before this happens) fewer than two left.
      if ((!sp.r && sp.nr >= sp.plan.length) || sp.antall - sp.ute.length < 2) {
        if (sp.r && sp.r.utfall) sp.logg.push(loggRad(sp, sp.r));
        sp.r = null;
        sp.ferdig = true;
        if (!okt.gjenspill) feire = true;
      }
      if (!okt.gjenspill) tegnes = true;
    },
    skjerm(S) {
      const sp = S.spill;
      if (!sp || sp.ferdig) return "slutt";
      if (sp.r) return "gjett";
      return giver(sp) === meg() ? "skriv" : "gi";
    },
    // The writer while the word is made; every guesser while it is guessed (the writer watches);
    // the one who goes on when it is done.
    tur(S) {
      const sp = S.spill;
      if (!paNett(sp) || sp.ferdig) return null;
      if (!sp.r) return giver(sp);
      if (sp.r.utfall) return leder(sp);
      return kanGjette(sp) ? meg() : null;
    },
    ferdig: (S) => !!S.spill && !!S.spill.ferdig,
    // After every live move, a replay, a move the room dropped as «utdatert», or the line coming
    // back: my move again if another one got its place in the room's list, then the screen.
    etter(S) {
      const sp = S.spill;
      if (!paNett(sp)) return;
      if (venter) {
        if (!nettLes(sp, venter.t, meg())) venter = null; // (played, or it no longer makes sense: the screen shows why)
        else if (antallTrekk > venter.ved) {
          if (R.nett.tilkoblet() && !R.nett.venter() && R.nett.send(venter.t)) {
            venter.ved = venter.igjen = antallTrekk;
            venter.tid = performance.now();
            slippSnart(S);
          }
        } else if (!R.nett.venter() && venter.igjen !== antallTrekk) {
          // Not on its way, and nothing came in between: the line was down. Forgotten – the key is live again.
          venter = null;
          tegnes = true;
        }
      }
      if (tegnes) {
        tegnes = false;
        nettTegn(S);
      }
    },
  };

  // ---------- The game ----------

  R.start({
    id: "ballongen",
    versjon: 1,
    pagar, // a game is running until «Kåringen» (front-page badge, wake lock)
    nett: NETT,

    tilstand: () => ({
      antall: R.klamp(R.felles.navn.filter((n) => String(n || "").trim()).length || 2, 2, 6),
      oppsett: Object.assign({}, STD),
      spill: null,
    }),

    // Repair saved settings and drop a saved game that doesn't fit this version.
    lastet(S) {
      const o = (S.oppsett = Object.assign({}, STD, S.oppsett && typeof S.oppsett === "object" ? S.oppsett : {}));
      if (!MODUSER.some((m) => m.v === o.modus)) o.modus = "sammen";
      if (![1, 2, 3].includes(o.niva)) o.niva = 1;
      if (!BALLONGER.includes(o.ballonger)) o.ballonger = 8;
      if (!RUNDER.includes(o.runder)) o.runder = 5;
      if (![1, 2].includes(o.egne)) o.egne = 1;
      if (o.kat != null) {
        o.kat = Array.isArray(o.kat) ? o.kat.filter((id) => katMedId(id)) : null;
        if (o.kat && (!o.kat.length || o.kat.length === KAT.length)) o.kat = null;
      }
      S.antall = R.klamp(Number(S.antall) || 2, 2, 6);
      const sp = S.spill;
      const godRunde = (r) =>
        r && typeof r.o === "string" && bokstavene(r.o).length >= 2 && Array.isArray(r.gjettet) && Array.isArray(r.hvem) && r.gjettet.length === r.hvem.length && Number.isInteger(r.hint);
      const ok =
        sp &&
        MODUSER.some((m) => m.v === sp.modus) &&
        BALLONGER.includes(sp.ballonger) &&
        Number.isInteger(sp.antall) &&
        sp.antall >= 1 &&
        Number.isInteger(sp.nr) &&
        sp.nr < sp.runder &&
        Array.isArray(sp.logg) &&
        (sp.r === null ? sp.modus === "eget" || (sp.ferdig && sp.logg.length > 0) : godRunde(sp.r));
      if (sp && !ok) S.spill = null;
      if (!S.spill && !["hjem", "oppsett", null, undefined].includes(S.skjerm)) S.skjerm = "hjem";
      if (S.spill && S.skjerm === "gjett" && !S.spill.r) S.skjerm = "gi";
    },

    // (a getter: in a match on the net the tips say how it is played there – no «Angre», what
    // happens when somebody leaves, and that the word a player makes does leave the phone)
    get regler() {
      const paNettNa = !!R.paNett && R.paNett() === true;
      // A word a player made has no clue from the word bank: its hints are the writer's own (if
      // one was chosen) and then a letter. So on the net, and in «Eget ord» on one phone.
      const S = R.S;
      const egetOrd = paNettNa || !!(S && S.spill && S.spill.modus === "eget" && S.skjerm !== "hjem" && S.skjerm !== "oppsett");
      const nettTips = R.t("På nett spiller dere to til seks med hver deres mobil. Dere lager et hemmelig ord etter tur, og de andre gjetter sammen – alle kan trykke på bokstavene.");
      return {
        intro: R.t("Gjett ordet bokstav for bokstav. Hver feil bokstav får en ballong til å sprekke – men ingen fare: kurven har fallskjerm!"),
        steg: [
          [R.t("Trykk på en bokstav"), R.t("Finnes den i ordet, dukker den opp. Hvis ikke, sprekker en ballong.")],
          [
            R.t("Bruk hint"),
            egetOrd
              ? R.t("Står dere fast? Har den som laget ordet, valgt et hint, viser hint-knappen det først. Så viser den en bokstav.")
              : R.t("Står dere fast? Hint-knappen viser kategorien, et tips og til slutt en bokstav."),
          ],
          [R.t("Redd kurven"), R.t("Finn hele ordet før alle ballongene har sprukket. Da seiler kurven videre!")],
        ],
        tips: paNettNa
          ? [
              R.t("Begynn med vokaler – A, E, I og O finnes i nesten alle ord."),
              nettTips,
              R.t("På nett kan en bokstav ikke angres – de andre har allerede sett den."),
              R.t("Går noen midt i kampen, spiller dere andre videre så lenge minst to er igjen. Er dere bare to, er kampen over for begge."),
              R.t("På nett går ordet du lager, gjennom rommet til de andre mobilene. Rommet slettes senest et døgn etter siste aktivitet."),
            ]
          : [
              R.t("Begynn med vokaler – A, E, I og O finnes i nesten alle ord."),
              R.t("Mot hverandre: én bokstav hver. Hver riktig bokstav gir poeng – og den som fullfører ordet, får to ekstra."),
              R.t("Eget ord: den som lager ordet, holder fingeren på øye-knappen 👁 for å se det. De andre ser bort så lenge."),
              R.t("Flere ballonger gjør det lettere. Velg 10 når de minste er med."),
              R.t("Trykket feil? «Angre» under tastaturet tar tilbake bokstaven – rett etterpå, én gang per ord."),
              ...(R.nett ? [nettTips] : []),
            ],
      };
    },

    skjermer: {
      hjem: {
        tilbake: "portal",
        vis: (S) =>
          R.ui.spillhjem({
            slagordHtml: `${esc(R.t("Gjett ordet bokstav for bokstav."))}<br><em>${esc(R.t("Før ballongene sprekker!"))}</em>`,
            knapperHtml: R.ui.startKnapper({
              pagar: pagar(S),
              fortsettTekst: pagar(S) ? R.t("Fortsett · ord {n} av {antall}", { n: S.spill.nr + 1, antall: S.spill.runder }) : "",
              ekstraHtml: (R.nett ? R.nett.knapp() : "") + R.ui.lenke(R.t("Slik spiller du"), "regler"),
            }),
            merker: [
              ["1–6", R.t("spillere")],
              [R.tall(ORD.length), R.t("ord")],
              [String(KAT.length), R.t("kategorier")],
            ],
          }),
      },

      oppsett: {
        tittel: R.t("Nytt spill"),
        tilbake: "hjem",
        vis(S) {
          const o = S.oppsett;
          const n = tellOrd(o);
          const ordValg =
            o.modus === "eget"
              ? `<section class="seksjon">
                  <h2>${esc(R.t("Hvor mange ord?"))}</h2>
                  ${R.ui.seg("egne", [[1, R.t("Ett hver")], [2, R.t("To hver")]], o.egne, { etikett: R.t("Ord per spiller") })}
                  <p class="hjelp">${esc(R.t("Alle bytter på å lage et hemmelig ord. De andre gjetter sammen."))}</p>
                </section>`
              : `<section class="seksjon">
                  <div class="seksjon-hode"><h2>${esc(R.t("Ordene"))}</h2><span class="tall">${esc(R.flertall(n, "ord", "ord"))}</span></div>
                  ${R.ui.seg("niva", NIVAER.map((x) => [x.v, x.navn]), o.niva, { etikett: R.t("Vanskelighet") })}
                  <p class="hjelp">${esc(niva(o.niva).tekst)}</p>
                  <button class="bl-katknapp" data-h="kategorier"><span class="bl-kat-ikoner" aria-hidden="true">${(o.kat || ALLE_KAT)
                    .slice(0, 4)
                    .map((id) => katMedId(id).ikon)
                    .join("")}</span><span class="bl-kat-tekst"><small>${esc(R.t("Kategorier"))}</small><b>${esc(katOppsummering(o))}</b></span><span class="bl-kat-endre">${esc(R.t("Endre"))}</span></button>
                </section>
                <section class="seksjon">
                  <h2>${esc(R.t("Antall ord"))}</h2>
                  ${R.ui.seg("runder", RUNDER.map((x) => [x, R.flertall(x, "ord", "ord")]), o.runder, { etikett: R.t("Antall ord") })}
                </section>`;
          return `
            <h1 id="skjerm-tittel">${esc(R.t("Gjør klart"))}</h1>
            <section class="seksjon">
              <h2>${esc(R.t("Hvordan vil dere spille?"))}</h2>
              ${R.ui.fliser("modus", MODUSER, o.modus)}
            </section>
            ${o.modus === "sammen" ? "" : R.ui.spillere({ min: 2, max: 6, hjelp: o.modus === "tur" ? R.t("Dere bytter på å velge én bokstav hver.") : R.t("Mobilen går rundt – alle lager et ord.") })}
            ${ordValg}
            <section class="seksjon">
              <h2>${esc(R.t("Ballonger"))}</h2>
              ${R.ui.seg("ballonger", BALLONGER.map((x) => [x, `🎈 ${x}`]), o.ballonger, { etikett: R.t("Antall ballonger") })}
              <p class="hjelp">${esc(R.t("Flere ballonger gjør det lettere."))} ${o.ballonger === 10 ? esc(R.t("Perfekt når de minste er med!")) : ""}</p>
            </section>
            ${R.ui.dokk(o.modus !== "eget" && !n ? `<p class="feil">${esc(R.t("Velg minst én kategori for å starte."))}</p>` : "", R.ui.knapp(R.t("Start"), "start", { av: o.modus !== "eget" && !n, ikon: "🎈" }))}`;
        },
      },

      // Eget ord: pass the phone to the one who makes the next word.
      gi: {
        tittel: (S) => R.t("Ord {n} av {antall}", { n: S.spill.nr + 1, antall: S.spill.runder }),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          // On the net: the writer has the «skriv» screen on their own phone; everyone else waits here.
          if (paNett(sp)) {
            const g = giver(sp);
            return `
              ${R.ui.fremdrift(sp.runder, sp.nr)}
              <div class="gi-til">
                <span class="gi-til-avatar">${R.avatar(g, "gigant")}</span>
                <p class="etikett">${esc(R.t("Hemmelig ord"))}</p>
                <h1 id="skjerm-tittel">${esc(R.t("{navn} lager et ord", { navn: R.navn(g) }))}</h1>
                <p class="ingress">${esc(R.t("Dere gjetter så snart ordet er klart."))}</p>
              </div>
              ${R.ui.dokk(R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
          }
          const i = sp.nr % sp.antall;
          return R.ui.giTil({
            i,
            h: "lag-ord",
            tekst: sp.nr === 0 ? R.t("Først ut med et hemmelig ord") : R.t("Neste som lager et ord"),
            knapp: R.t("Jeg er {navn}", { navn: R.navn(i) }),
            prikker: [sp.antall, i],
            advarsel: R.t("De andre ser bort"),
          });
        },
        inn(S) {
          R.holdVaken();
          if (S.spill && !paNett(S.spill)) S.spill.skjerm = "gi";
        },
      },

      // Eget ord: the writer types a secret word on the game's own keyboard (shown as dots).
      skriv: {
        tittel: R.t("Hemmelig ord"),
        tilbake: "gi",
        gjenoppta: "gi", // after a reload the phone goes through «Gi mobilen til …» again
        vis(S) {
          const sp = S.spill;
          const k = egenKat(sp.ekat);
          const antall = bokstavene(sp.utkast || "").length;
          const sendes = paNett(sp) && paVei(sp); // (the net: the word is on its way to the room)
          return `
            <div class="bl-skriv-midt">
              <div class="bl-skriv-hode">
                <p class="bl-skriver">${R.avatar(skriverNa(sp))}<span>${esc(R.navn(skriverNa(sp)))}</span></p>
                <h1 id="skjerm-tittel">${esc(R.t("Lag et hemmelig ord"))}</h1>
                <p class="hjelp">${esc(R.t("Bare du skal se det. Trykk på bokstavene."))}</p>
              </div>
              <div class="bl-hemmelig">
                <div class="bl-utkast" aria-live="off">${utkastHtml(sp)}</div>
                <button class="bl-oye" type="button" aria-pressed="false" aria-label="${esc(R.t("Hold for å se ordet ditt"))}"><span aria-hidden="true">👁</span><small>${esc(R.t("Hold for å se"))}</small></button>
              </div>
              <p class="bl-teller">${esc(antall ? R.t("{bokstaver} · maks {maks}", { bokstaver: R.flertall(antall, "bokstav", "bokstaver"), maks: MAKS_BOKSTAVER }) : R.t("Ett ord – eller opptil tre korte ord"))}</p>
              <div class="bl-velg-hint">${
                k
                  ? `<span class="bl-hintbrikke"><span aria-hidden="true">${k.ikon}</span>${esc(R.t("Hint: {hint}", { hint: k.navn }))}</span>${R.ui.lenke(R.t("Endre"), "velg-hint")}`
                  : R.ui.lenke(R.t("Velg et hint til de andre (valgfritt)"), "velg-hint")
              }</div>
              <p class="feil" id="bl-feil" aria-live="assertive"></p>
            </div>
            ${R.ui.dokk(skriveTastatur(sp, sendes), R.ui.knapp(R.t("Ferdig"), "ferdig", { av: antall < 2 || sendes, ikon: "✓" }))}`;
        },
        etter(S, rot) {
          // Hold the eye to see the word (pointer or Space/Enter); it hides again when let go.
          const oye = rot.querySelector(".bl-oye");
          if (!oye) return;
          const vis = (pa) => {
            if (visUtkast === pa) return;
            visUtkast = pa;
            oye.setAttribute("aria-pressed", String(pa));
            tegnUtkast();
          };
          oye.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            try {
              oye.setPointerCapture(e.pointerId);
            } catch (feil) {
              /* not all pointers can be captured */
            }
            vis(true);
          });
          ["pointerup", "pointercancel", "lostpointercapture", "blur"].forEach((t) => oye.addEventListener(t, () => vis(false)));
          oye.addEventListener("keydown", (e) => {
            if ((e.key === " " || e.key === "Enter") && !e.repeat) {
              e.preventDefault();
              vis(true);
            }
          });
          oye.addEventListener("keyup", (e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              vis(false);
            }
          });
          oye.addEventListener("contextmenu", (e) => e.preventDefault());
        },
        inn(S) {
          visUtkast = false;
          if (!paNett(S.spill)) S.spill.skjerm = "skriv";
        },
        ut() {
          visUtkast = false;
        },
      },

      // The play screen, and the result of the word in place when it is found (or the basket lands).
      gjett: {
        tittel: (S) => R.t("Ord {n} av {antall}", { n: S.spill.nr + 1, antall: S.spill.runder }),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const r = sp.r;
          const fx = effekt; // one-shot animations for this draw only
          effekt = { pang: null, blas: null, ny: null, utfall: false };
          const igjen = sp.ballonger - feil(r);
          const sceneHtml = scene(sp, r, { pang: fx.pang, blas: fx.blas, animer: fx.utfall });
          // On the net: the writer's own phone has the word and watches; a guesser's phone never
          // has more of it than is found. A move of mine on its way locks the keys until it is back.
          const nett = paNett(sp);
          const skriverMeg = nett && R.nett.erMeg(r.skriver);
          const sendes = nett && paVei(sp) ? venter.t : null;
          if (!r.utfall) {
            const forste = sp.nr === 0 && !r.gjettet.length && !r.hint && !(nett && !kanGjette(sp));
            return `
              <h1 class="vh" id="skjerm-tittel">${esc(skriverMeg ? R.t("De andre gjetter ordet ditt") : R.t("Gjett ordet"))}</h1>
              <div class="bl-spill">
                ${hvemRad(sp, r)}
                <div class="bl-midt">
                  ${sceneHtml}
                  <p class="bl-igjen${igjen <= 2 ? " fare" : ""}"><span aria-hidden="true">🎈</span> ${esc(R.t("{ballonger} igjen", { ballonger: R.flertall(igjen, "ballong", "ballonger") }))}</p>
                </div>
                ${hintRad(r)}
                ${ordRuter(r, { ny: fx.ny, apen: skriverMeg })}
                ${forste ? `<p class="bl-start-tips">${esc(R.t("Trykk på en bokstav"))} <span aria-hidden="true">👇</span></p>` : ""}
              </div>
              ${R.ui.dokk(tastatur(r, nett ? { nett: true, les: !kanGjette(sp), sendes } : {}), R.ui.lenkerad(!nett && kanAngre(r) ? R.ui.lenke(R.t("Angre"), "angre") : "", R.ui.lenke(R.t("Avslutt"), "avslutt")))}`;
          }
          // The word is done: the answer, the points and the way on.
          const reddet = r.utfall === "reddet";
          const siste = sp.nr + 1 >= sp.runder;
          const k = katInfo(r);
          let poeng = "";
          if (sp.modus === "tur") {
            const pluss = rundePoeng(r);
            const sum = poengSum(sp);
            const fullforte = reddet ? r.hvem[r.hvem.length - 1] : -1;
            poeng = `<div class="bl-poeng">${fullforte >= 0 ? `<p class="bl-bonus">${medFet(R.t("{navn} fant den siste bokstaven: +{bonus} ekstra!", { bonus: BONUS }), "navn", R.navn(fullforte))}</p>` : ""}
              ${R.ui.poengliste(sum.map((p, i) => ({ i, poeng: p, pluss: pluss[i] })))}</div>`;
          }
          return `
            <div class="bl-svar">
              <div class="stempel-sted"><h1 id="skjerm-tittel" class="stempel ${reddet ? "mynte" : "lampe"}">${esc(reddet ? R.t("Reddet!") : R.t("Myk landing"))}</h1></div>
              ${sceneHtml}
              ${ordRuter(r)}
              ${k ? `<p class="bl-svar-kat"><span aria-hidden="true">${k.ikon}</span> ${esc(k.navn)}${r.egen && r.skriver >= 0 ? ` · ${esc(R.t("fra {navn}", { navn: R.navn(r.skriver) }))}` : ""}</p>` : r.egen && r.skriver >= 0 ? `<p class="bl-svar-kat">${esc(R.t("Ord fra {navn}", { navn: R.navn(r.skriver) }))}</p>` : ""}
              <p class="bl-svar-tekst">${esc(utfallTekst(sp, r))}</p>
            </div>
            ${poeng}
            ${
              nett
                ? // On the net one player goes on – the next one in the ring, who then makes the next word.
                  R.ui.dokk(
                    R.nett.erMeg(leder(sp))
                      ? R.ui.knapp(siste ? R.t("Se resultatet") : R.t("Lag neste ord"), "neste", { ikon: siste ? "🏆" : "✍️", av: !!sendes })
                      : `<p class="hjelp bl-vent-linje">${esc(siste ? R.t("{navn} går videre til resultatet.", { navn: R.navn(leder(sp)) }) : R.t("{navn} lager neste ord.", { navn: R.navn(leder(sp)) }))}</p>`,
                    R.ui.lenkerad(R.ui.lenke(R.t("Avslutt"), "avslutt")),
                  )
                : R.ui.dokk(
                    R.ui.knapp(siste ? R.t("Se resultatet") : sp.modus === "eget" ? R.t("Neste: {navn}", { navn: R.navn((sp.nr + 1) % sp.antall) }) : R.t("Neste ord"), "neste", { ikon: siste ? "🏆" : "🎈" }),
                    R.ui.lenkerad(kanAngre(r) ? R.ui.lenke(R.t("Angre"), "angre") : "", siste ? "" : R.ui.lenke(R.t("Avslutt"), "avslutt")),
                  )
            }`;
        },
        etter(S, rot) {
          rot.classList.toggle("bl-ferdig", !!(S.spill.r && S.spill.r.utfall));
        },
        inn(S) {
          R.holdVaken();
          if (!paNett(S.spill)) S.spill.skjerm = "gjett";
        },
      },

      slutt: {
        tittel: R.t("Kåringen"),
        tilbake: "hjem",
        vis(S) {
          const sp = S.spill;
          const reddet = sp.logg.filter((l) => l.utfall === "reddet").length;
          const totalt = sp.logg.length;
          const ordliste = `<section class="seksjon">
              <h2 class="etikett">${esc(R.t("Ordene"))}</h2>
              <ol class="bl-logg">${sp.logg
                .map((l) => {
                  const k = l.egen ? egenKat(l.k) : katMedId(l.k);
                  return `<li class="${l.utfall}"><span class="bl-logg-merke" aria-hidden="true">${l.utfall === "reddet" ? "🎈" : "🪂"}</span><b>${esc(pent(l.o))}</b><span>${
                    l.egen && l.skriver >= 0 ? esc(R.t("fra {navn}", { navn: R.navn(l.skriver) })) : k ? `${k.ikon} ${esc(k.navn)}` : ""
                  }</span><span class="vh">${esc(l.utfall === "reddet" ? R.t("reddet") : R.t("landet"))}</span></li>`;
                })
                .join("")}</ol>
            </section>`;
          const dokk = paNett(sp)
            ? R.nett.sluttDokk() // (the net: «Ny kamp» and «Forlat»)
            : `${R.ui.flereSpill(sp.modus === "sammen" ? {} : { antall: sp.antall })}
            ${R.ui.dokk(R.ui.knapp(R.t("Spill igjen"), "igjen"), R.ui.lenkerad(R.ui.lenke(R.t("Endre oppsett"), "nytt"), `<a class="lenke" href="${R.forside}">${esc(R.t("Alle spill"))}</a>`))}`;
          if (sp.modus === "tur") {
            const sum = poengSum(sp);
            const maks = Math.max(...sum);
            const vinnere = maks > 0 ? sum.map((p, i) => (p === maks ? i : -1)).filter((i) => i >= 0) : [];
            const rader = sum.map((poeng, i) => ({ i, poeng }));
            const figur =
              vinnere.length === 1
                ? `<span class="bl-vinner">${R.avatar(vinnere[0], "gigant")}<span class="bl-krone" aria-hidden="true">🎈</span></span>`
                : vinnere.length > 1
                  ? `<span class="bl-delt">${vinnere.slice(0, 4).map((i) => R.avatar(i, "stor")).join("")}</span>`
                  : R.figur();
            return `
              <div class="banner aksent">
                ${figur}
                <p class="etikett">${esc(vinnere.length > 1 ? R.t("Delt seier") : vinnere.length ? R.flertall(maks, "poeng", "poeng") : R.t("Ingen poeng"))}</p>
                <h1 id="skjerm-tittel">${esc(vinnere.length ? R.t("{navn} vinner!|{navn} vinner!", { navn: R.ramsOpp(vinnere.map((i) => R.navn(i))), n: vinnere.length }) : R.t("Uavgjort!"))}</h1>
                <p class="ingress">${esc(R.t("{reddet} av {kurver} ble reddet.", { reddet, kurver: R.flertall(totalt, "kurv", "kurver") }))}</p>
              </div>
              ${maks > 0 ? R.ui.pall(rader) : ""}
              ${R.ui.poengliste(rader)}
              ${ordliste}
              ${dokk}`;
          }
          const andel = totalt ? reddet / totalt : 0;
          const [tittel, tekst] =
            totalt && andel === 1
              ? [R.t("Ballongmestere!"), R.t("Hver eneste kurv seilte videre. Godt jobba!")]
              : andel >= 0.6
                ? [R.t("Høyt og trygt!"), R.t("De fleste kurvene seilte videre. Godt jobba!")]
                : andel > 0
                  ? [R.t("Godt jobba!"), R.t("Noen kurver seilte videre, og resten landet mykt.")]
                  : [R.t("Myke landinger"), R.t("Fallskjermen tok hver eneste kurv. Neste gang går det til værs!")];
          return `
            <div class="banner aksent">
              ${R.figur()}
              <p class="etikett">${esc(R.t("{reddet} av {kurver} reddet", { reddet, kurver: R.flertall(totalt, "kurv", "kurver") }))}</p>
              <h1 id="skjerm-tittel">${esc(tittel)}</h1>
              <p class="ingress">${esc(tekst)}</p>
              <p class="bl-stjerner" aria-hidden="true">${sp.logg.map((l) => (l.utfall === "reddet" ? "🎈" : "🪂")).join("")}</p>
            </div>
            ${ordliste}
            ${dokk}`;
        },
        inn(S) {
          const sp = S.spill;
          // On the net the kit counts the match (nothing is saved or counted here), and the sound
          // comes only when the match ended on this phone just now – never after a reload.
          if (paNett(sp)) {
            R.slippVaken();
            if (!feire) return;
            feire = false;
            if (sp.logg.length && sp.logg.filter((l) => l.utfall === "reddet").length / sp.logg.length >= 0.6) {
              R.lyd.fanfare();
              R.konfetti();
            } else R.lyd.pling();
            return;
          }
          const forste = !sp.feiret;
          sp.ferdig = true;
          sp.feiret = true;
          sp.skjerm = "slutt";
          R.slippVaken();
          R.lagre();
          if (!forste) return;
          const reddet = sp.logg.filter((l) => l.utfall === "reddet").length;
          R.statistikk("ferdig", { modus: sp.modus, ord: sp.logg.length, reddet });
          if (sp.modus === "tur") {
            const sum = poengSum(sp);
            R.kveld.registrer(sum.map((poeng, i) => ({ i, poeng })));
            if (Math.max(...sum) > 0) {
              R.lyd.fanfare();
              R.konfetti();
            } else R.lyd.pling();
          } else if (sp.logg.length && reddet / sp.logg.length >= 0.6) {
            R.lyd.fanfare();
            R.konfetti();
          } else R.lyd.pling();
        },
      },
    },

    handlinger: (H = {
      // A running game is only thrown away after the player confirms.
      async nytt(el, e, S) {
        const iGang = pagar(S);
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(iGang)) || !fortsatt()) return;
        if (iGang) {
          S.spill = null;
          R.slippVaken();
        }
        R.gaTil("oppsett");
      },
      fortsett(el, e, S) {
        const sp = S.spill;
        if (!pagar(S)) return;
        R.holdVaken();
        R.gaTil(sp.r ? "gjett" : "gi");
      },
      modus(el, e, S) {
        S.oppsett.modus = el.dataset.v;
        R.vis();
      },
      niva(el, e, S) {
        S.oppsett.niva = Number(el.dataset.v);
        R.vis();
      },
      runder(el, e, S) {
        S.oppsett.runder = Number(el.dataset.v);
        R.vis();
      },
      egne(el, e, S) {
        S.oppsett.egne = Number(el.dataset.v) === 2 ? 2 : 1;
        R.vis();
      },
      ballonger(el, e, S) {
        S.oppsett.ballonger = Number(el.dataset.v);
        R.vis();
      },
      kategorier(el, e, S) {
        R.ark(`
          <h2 id="ark-tittel">${esc(R.t("Kategorier"))}</h2>
          <p class="ingress">${esc(R.t("Ordene trekkes fra kategoriene dere velger."))}</p>
          <div id="bl-kat">${katBrikker(S)}</div>
          <button class="knapp" data-h="lukk-ark">${esc(R.t("Ferdig"))}</button>`);
      },
      kat(el, e, S) {
        const o = S.oppsett;
        const v = el.dataset.v;
        let valgt = o.kat ? o.kat.slice() : ALLE_KAT.slice();
        if (v === "*") valgt = valgt.length === ALLE_KAT.length ? [] : ALLE_KAT.slice();
        else valgt = valgt.includes(v) ? valgt.filter((x) => x !== v) : ALLE_KAT.filter((x) => x === v || valgt.includes(x));
        o.kat = valgt.length === ALLE_KAT.length ? null : valgt;
        const boks = R.$("#bl-kat");
        if (boks) {
          boks.innerHTML = katBrikker(S);
          const ny = boks.querySelector(`[data-v="${CSS.escape(v)}"]`);
          if (ny) ny.focus({ preventScroll: true });
        }
        R.vis();
      },

      async start(el, e, S) {
        const o = S.oppsett;
        if (o.modus !== "eget" && !tellOrd(o)) return;
        const fortsatt = R.vakt();
        if (!(await R.bekreftNytt(pagar(S))) || !fortsatt()) return;
        const antall = o.modus === "sammen" ? 1 : R.klamp(S.antall, 2, 6);
        const sp = {
          modus: o.modus,
          niva: o.niva,
          kat: o.kat ? o.kat.slice() : null,
          ballonger: o.ballonger,
          antall,
          runder: o.modus === "eget" ? antall * o.egne : o.runder,
          nr: 0,
          start: o.modus === "tur" ? R.heltall(0, antall - 1) : 0,
          logg: [],
          r: null,
          utkast: "",
          ekat: "",
          ferdig: false,
        };
        S.spill = sp;
        R.statistikk("start", { modus: sp.modus, ord: sp.runder, ballonger: sp.ballonger });
        R.holdVaken();
        if (sp.modus === "eget") {
          R.gaTil("gi");
          return;
        }
        sp.r = nyttOrd(sp);
        R.gaTil("gjett");
      },
      igjen(el, e, S) {
        S.spill = null;
        H.start(el, e, S);
      },

      // ---------- Guessing ----------

      bokstav(el, e, S) {
        const sp = S.spill;
        const r = sp && sp.r;
        const b = el.dataset.v;
        // (On the net every letter of the three editions is a guess – see ALLE_BOKSTAVER.)
        if (!r || r.utfall || S.skjerm !== "gjett" || !(paNett(sp) ? ALLE_BOKSTAVER : ALFABET).includes(b) || vist(r, b)) return;
        // On the net the letter is a move: it is played when the room sends it back. Until then
        // the key shows that it is on its way.
        if (paNett(sp)) return void (nettSend(sp, { b, nr: sp.nr }) && R.vis());
        const feilFor = feil(r);
        r.gjettet.push(b);
        r.hvem.push(sp.modus === "tur" ? r.tur : -1);
        r.angre = true;
        r.angreTid = Date.now();
        const treff = antallI(r.o, b);
        if (treff) {
          effekt.ny = b;
          R.lyd.riktig();
          R.vibrer(20);
          R.si(treff > 1 ? R.t("Riktig! {b} er med {n} ganger.", { b, n: treff }) : R.t("Riktig! {b} er med.", { b }));
        } else {
          effekt.pang = SPREKK[sp.ballonger][feilFor];
          pang();
          R.si(R.t("Ingen {b}. {ballonger} igjen.", { b, ballonger: R.flertall(sp.ballonger - feilFor - 1, "ballong", "ballonger") }));
        }
        if (sp.modus === "tur") r.tur = (r.tur + 1) % sp.antall;
        sjekkUtfall(sp, r);
        if (r.utfall) {
          effekt.utfall = true;
          if (r.utfall === "reddet") {
            R.lyd.fanfare();
            R.konfetti();
            R.vibrer([30, 40, 60]);
          } else landing();
        }
        R.vis();
        skjulAngreSnart(S);
        if (r.utfall) window.scrollTo(0, 0);
      },

      hint(el, e, S) {
        const sp = S.spill;
        const r = sp && sp.r;
        if (!r || !hintMulig(r)) return; // also when the key is aria-disabled
        if (paNett(sp)) return void (nettSend(sp, { hint: r.hint, nr: sp.nr }) && R.vis());
        const type = hintListe(r)[r.hint];
        if (type === "bokstav") {
          // The letter that shows the most; never the very last one (the word is the players' to find).
          const igjen = mangler(r);
          const flest = Math.max(...igjen.map((b) => antallI(r.o, b)));
          r.hintB = R.velg(igjen.filter((b) => antallI(r.o, b) === flest));
          effekt.ny = r.hintB;
          R.si(R.t("Hint: ordet har bokstaven {b}.", { b: r.hintB }));
        } else if (type === "kat") {
          const k = katInfo(r);
          if (k) R.si(R.t("Hint: {hint}.", { hint: k.navn }));
        } else R.si(R.t("Hint: tenk på {tips}.", { tips: r.h }));
        r.hint += 1;
        R.lyd.pling();
        R.vibrer(15);
        R.vis();
      },

      // Take back the last letter (until the next one is tried).
      angre(el, e, S) {
        const sp = S.spill;
        const r = sp && sp.r;
        if (!kanAngre(r) || paNett(sp)) return; // (no «Angre» on the net: the others have seen it)
        const b = r.gjettet.pop();
        const hvem = r.hvem.pop();
        if (sp.modus === "tur" && hvem >= 0) r.tur = hvem;
        r.utfall = null;
        r.angre = false;
        r.angreBrukt = true;
        if (!antallI(r.o, b)) {
          effekt.blas = SPREKK[sp.ballonger][feil(r)];
          blasOpp();
        } else R.lyd.snu();
        R.stoppKonfetti();
        R.si(R.t("Angret {b}.", { b }));
        R.vis();
      },

      neste(el, e, S) {
        const sp = S.spill;
        const r = sp && sp.r;
        if (!r || !r.utfall) return;
        if (paNett(sp)) return void (nettSend(sp, { neste: sp.nr }) && R.vis());
        sp.logg.push(loggRad(sp, r));
        sp.logg = sp.logg.slice(-40);
        sp.r = null;
        if (sp.nr + 1 >= sp.runder) {
          sp.ferdig = true;
          R.gaTil("slutt");
          return;
        }
        sp.nr += 1;
        if (sp.modus === "eget") {
          sp.utkast = "";
          sp.ekat = "";
          R.gaTil("gi");
          return;
        }
        sp.r = nyttOrd(sp);
        R.gaTil("gjett");
      },

      async avslutt(el, e, S) {
        const sp = S.spill;
        if (!sp) return;
        const ferdige = sp.logg.length + (sp.r && sp.r.utfall ? 1 : 0);
        const fortsatt = R.vakt();
        const ja = await R.bekreft(R.t("Avslutte spillet?"), ferdige ? R.t("Dere ser resultatet så langt.") : R.t("Ingen ord er ferdige ennå."), R.t("Avslutt"), R.t("Spill videre"));
        if (!ja || !fortsatt() || S.spill !== sp) return;
        if (sp.r && sp.r.utfall) sp.logg.push(loggRad(sp, sp.r));
        sp.r = null;
        if (!sp.logg.length) {
          S.spill = null;
          R.slippVaken();
          R.gaTil("hjem");
          return;
        }
        sp.ferdig = true;
        R.gaTil("slutt");
      },

      // ---------- Eget ord ----------

      "lag-ord"(el, e, S) {
        const sp = S.spill;
        if (!sp || sp.r) return;
        R.gaTil("skriv");
      },
      // One key on the writer's keyboard: a letter, "mellomrom" or "slett".
      skriv(el, e, S) {
        const sp = S.spill;
        const v = el.dataset.v;
        if (!sp || S.skjerm !== "skriv" || (paNett(sp) && paVei(sp))) return;
        const tekst = sp.utkast || "";
        if (v === "slett") {
          if (!tekst) return;
          sp.utkast = tekst.slice(0, -1);
        } else if (v === "mellomrom") {
          if (!tekst || tekst.endsWith(" ") || tekst.split(" ").length >= 3 || bokstavene(tekst).length >= MAKS_BOKSTAVER) return;
          sp.utkast = tekst + " ";
        } else {
          const deler = tekst.split(" ");
          if (!ALFABET.includes(v) || bokstavene(tekst).length >= MAKS_BOKSTAVER || deler[deler.length - 1].length >= 13) return;
          sp.utkast = tekst + v;
        }
        R.vis();
      },
      async "velg-hint"(el, e, S) {
        const sp = S.spill;
        if (!sp || (paNett(sp) && paVei(sp))) return;
        const fortsatt = R.vakt();
        const valg = await R.velgIArk(
          R.t("Hva slags ord er det?"),
          [...EGNE_KAT.map((k) => ({ v: k.id, tekst: `${k.ikon} ${k.navn}` })), { v: "-", tekst: R.t("Ingen hint") }],
          R.t("De andre ser dette som det første hintet."),
        );
        if (!fortsatt() || valg == null) return;
        sp.ekat = valg === "-" ? "" : valg;
        R.vis();
      },
      ferdig(el, e, S) {
        const sp = S.spill;
        if (!sp || S.skjerm !== "skriv") return;
        const tekst = (sp.utkast || "").trim();
        const vis = (melding) => {
          const f = R.$("#bl-feil");
          if (f) f.textContent = melding;
          const u = R.$(".bl-hemmelig");
          if (u && !R.rolig()) {
            u.classList.remove("risting");
            void u.offsetWidth;
            u.classList.add("risting");
          }
          R.lyd.feil();
        };
        if (bokstavene(tekst).length < 2) return vis(R.t("Ordet må ha minst to bokstaver."));
        // On the net the word is a move from this phone, cleaned here and again when it is played.
        // The screen stays until the room sends it back.
        if (paNett(sp)) {
          const ord = rensOrd(tekst);
          if (ord && nettSend(sp, { ord, k: egenKat(sp.ekat) ? sp.ekat : "", nr: sp.nr })) R.vis();
          return;
        }
        const skriver = sp.nr % sp.antall;
        sp.r = lagRunde(sp, { o: tekst, k: sp.ekat || null, h: "", egen: true, skriver });
        sp.utkast = "";
        sp.ekat = "";
        R.lyd.pop();
        R.gaTil("gjett");
        R.si(R.t("Ordet er klart. Nå gjetter de andre!"));
      },
    }),
  });

  // ---------- Setup helpers (used above, hoisted) ----------

  function katOppsummering(o) {
    const valgt = o.kat || ALLE_KAT;
    if (valgt.length === ALLE_KAT.length) return R.t("Alle kategorier");
    if (!valgt.length) return R.t("Ingen valgt");
    const navn = valgt.map((id) => katMedId(id).navn);
    return navn.length <= 2 ? navn.join(" · ") : `${navn.slice(0, 2).join(" · ")} + ${navn.length - 2}`;
  }
  function katBrikker(S) {
    const o = S.oppsett;
    const lov = niva(o.niva).n;
    return R.ui.brikker(
      "kat",
      KAT.map((k) => ({ v: k.id, tekst: k.navn, ikon: k.ikon, antall: ORD.filter((w) => w.k === k.id && lov.includes(w.n)).length })),
      o.kat || ALLE_KAT,
      { alle: true, etikett: R.t("Kategorier") },
    );
  }

  // ---------- A real keyboard works too (letters, and Backspace/Enter when making a word) ----------

  document.addEventListener("keydown", (e) => {
    const S = R.S;
    if (!S || !S.spill || e.metaKey || e.ctrlKey || e.altKey || R.arkApent()) return;
    const mal = e.target;
    if (mal && mal.closest && mal.closest("input, textarea")) return;
    const iKnapp = mal && mal.closest && mal.closest("button, a");
    const b = e.key && e.key.length === 1 ? stor(e.key) : "";
    if (S.skjerm === "gjett") {
      // (The keys on the screen decide: Æ, Ø and Å only where this phone has them – always on the net.)
      if (!ALLE_BOKSTAVER.includes(b)) return;
      const knapp = R.$(`.bl-tast[data-h="bokstav"][data-v="${b}"]`);
      if (!knapp || knapp.disabled) return;
      e.preventDefault();
      R.lyd.lasOpp();
      H.bokstav(knapp, e, S);
    } else if (S.skjerm === "skriv") {
      if (ALFABET.includes(b)) {
        e.preventDefault();
        H.skriv({ dataset: { v: b } }, e, S);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        H.skriv({ dataset: { v: "slett" } }, e, S);
      } else if (e.key === " " && !iKnapp) {
        e.preventDefault();
        H.skriv({ dataset: { v: "mellomrom" } }, e, S);
      } else if (e.key === "Enter" && !iKnapp) {
        e.preventDefault();
        H.ferdig(null, e, S);
      }
    }
  });
})();
