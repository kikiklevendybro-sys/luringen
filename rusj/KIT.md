# Building a game for rusj.no

rusj.no is a free Norwegian party-game site: a front page plus one static page per game.
No server, no accounts, no tracking, no dependencies. Every game shares one design system and
one runtime ("the kit") so the whole site feels like one product. Read this whole file before
writing code, then study the reference game `rusj/spill/pekefingeren/`.

## Files of a game

```
rusj/spill/<id>/spill.json      facts about the game (required)
rusj/spill/<id>/spill.js        the game (required) — a classic script, one Rusj.start({...}) call
rusj/spill/<id>/spill.css       game-specific styles (optional)
rusj/spill/<id>/data/*.json     content; every file becomes window.RUSJ_DATA.<filename>
test/spill/<id>.e2e.mjs         automated play-through (required)
```

`<id>` must match a mascot in `rusj/kit/gjengen.js` (they already exist for every planned game).

### spill.json

```json
{
  "id": "pekefingeren",
  "navn": "Pekefingeren",
  "undertittel": "Hvem er mest sannsynlig?",      // the well-known genre name people search for
  "beskrivelse": "…",                              // meta description, max ~160 chars, Norwegian
  "kort": "Les utsagnet, tell ned – og alle peker samtidig.",  // one line on the front page card
  "spillere": [3, 20],                             // min and max players
  "minutter": [5, 30],
  "mobiler": "en",                                 // "en" | "hver" | "begge"
  "tagger": ["fest", "familie", "sporsmal"],       // fest familie barn blof ord lag quiz tegning hukommelse sporsmal arkade
  "rekkefolge": 4,                                 // position on the front page (given in your brief)
  "farge": "#ffd23f",                              // optional accent; default = the mascot's colour
  "ordbank": false,                                // true → window.RUSJ_ORD is loaded: the edition's own word bank (data/kategorier, .en, .da)
  "qr": false,                                     // true → window.LuringenQr is loaded (Rusj.kode.qr)
  "terninger": false,                              // true → R.terninger: 3D dice in a tray (see «Dice» below)
  "nett": false                                    // true → R.nett: play with friends on their own phones (see «Playing on the net»)
}
```

## Hard rules

- **Language:** all UI text and content in Norwegian bokmål, natural and warm, short sentences.
  Code, comments and identifiers follow the kit's style (Norwegian identifiers are fine, comments in English).
  Write every UI text as `R.t("…")` from the start (the key is the Norwegian text, so nothing changes
  in Norwegian) – that is what lets the game come to rusj.no/en/ and /da/ later. See rusj/SPRAK.md.
- **No dependencies, no network.** No fetch, no external URLs, no fonts/images from the internet.
  The page has a strict Content Security Policy: no inline `<script>`, no `onclick=` attributes,
  no `eval`/`new Function`. Inline `style="…"` attributes are allowed.
- **Escape everything a player typed** with `Rusj.esc()` before putting it in HTML. Content from your
  own data files must also go through `esc()` unless you deliberately insert markup.
- **Do not edit shared files:** `rusj/kit/*`, `rusj/portal/*`, `scripts/*`, `src/*` (Luringen),
  `test/chrome.mjs`, `test/rusj-e2e.mjs`, other games' folders. If the kit lacks something, build it
  inside your game and mention it in your report. Never run `scripts/lag-bilder.mjs`.
- **No real personal data:** no real people's names in content or tests (use "Testspiller A"…), no
  celebrities or politicians. Fictional characters, animals, things and places are fine.
- **Content safety:** family-friendly by default. A pack may be marked 18+ (party humour, flirting,
  alcohol mentioned) but never explicit sex, drugs, self-harm, hate, bullying of a specific person,
  dangerous dares or anything illegal. Dares must be safe to do in a living room.
- **Storage:** only through the kit (`localStorage` keys start with `rusj.`). No cookies.

## Shared wording (use exactly these, so all games feel like one product)

- Ending a game early: **«Avslutt»**; resuming: **«Fortsett»**. Don't say «forsiden» about the game's own
  start screen (on rusj.no «forsiden» means rusj.no) — say **«Til [spillnavn]»** if you need that link.
- Praise: **«Godt jobba!»**. Winner line: **«X vinner!»**; shared win: «A, B og C vinner!» — list names as
  «A, B og C» (comma-separated, «og» before the last), never «A og B og C».
- **fingrer** (not «fingre»), **Hurtigruta**, **spagetti**, **T-skjorte**, **matpakka**, **sto** (not «stod»),
  **verdensrommet** (not «rommet» for space), «faktabit» (one word), «festpakken» (one word).
- Also: **fram** (not «frem»), **grøt**, **sjiraff**, **disko**, **flygende**, **topphemmelig**, **natta**,
  seconds as **«30 s»**. The final screen of every game is called **«Kåringen»**. The setup screen's main
  button is **«Start»**. Hold-to-reveal instruction: **«Hold fingeren på kortet for å se»**.
- Saying no is always fine: never shame a player for skipping (no booing, no «feig» for children).
- The confirm sheet for «Avslutt» has the buttons «Avslutt» and **«Spill videre»**. The computer
  opponent is **«mobilen»** («Du mot mobilen»). The setup screen is titled **«Gjør klart»**. Level names
  are lower case mid-sentence («rekord på middels»); plural **«seirer»**. Solo puzzles may give their
  result screen its own title (e.g. «Ordugla nr. 12») instead of «Kåringen».
- **ferje** (not «ferge»). Teams are always called **«Lag Rosa», «Lag Gul», «Lag Blå», «Lag Grønn»**
  (capital L, also mid-sentence), as `R.ui.lagmerke` and `R.ui.poengliste` write them.
- Numbers with nouns: `R.flertall(n, "sekund", "sekunder")` → «1 sekund» / «2 sekunder» (never «1 sekunder»);
  name lists: `R.ramsOpp(["A", "B", "C"])` → «A, B og C» (escape the result before inserting it in HTML).
- Don't use «de/dem/deres» about one person; rewrite with «man/en/seg» or rephrase.
- Pack names, icons and descriptions: Familie 🏡 «For alle aldre» · Barn 🧸 «For de minste» ·
  Venner 😎 «Hverdagsgøy» · Mat 🍕 · Reise ✈️ · Skole og jobb 💼 · Pinlig 🙈 · Kaos 🌪️ ·
  Fest 🎉 «Litt mer på kanten (18+)» (off by default when children may be playing).

## Shared screen patterns

- **Home screen:** use `R.ui.startKnapper({ pagar, fortsettTekst })`. While a game is running,
  «Fortsett …» is the big main button and «Nytt spill» is secondary; the «nytt» handler must call
  `await R.bekreftNytt(pagar)` before throwing a running game away (`R.bekreftNytt(pagar, true)` when one
  person plays alone — then the sheet says «du»; one-player games get that automatically).
- **Modes:** a choice of mode is the FIRST section of the setup screen, as big tiles (`R.ui.fliser`),
  and is never asked twice. Exception: a game with exactly two modes and no other settings may show
  the two modes as the two main buttons on the home screen.
- **Giving points:** every tap that gives or takes points must be undoable («Angre») until the next action.
- **End screen:** winner banner (+ `R.ui.pall` and `R.ui.poengliste` when there are points), then
  `R.ui.flereSpill({ antall })` ("Spill noe annet med samme gjeng"; with `antall: 1` "Flere spill du kan spille
  alene" — don't pass your own `tittel`). Dock: «Spill igjen» (same setup) as the
  main button; links «Endre oppsett» and «Alle spill» (`<a class="lenke" href="${R.forside}">${R.esc(R.t("Alle spill"))}</a>`).
- **Celebrate in proportion:** fanfare + confetti for a real win or a great result; a gentle sound and
  warm words for a weak solo result.
- **Ending early:** the link is always just «Avslutt» (a `R.bekreft` sheet explains what happens).
- **In progress:** pass `pagar: (S) => …` to `Rusj.start` (true while a game is running, false on the end
  screen). The front page's «Fortsett» badge and the kit's screen wake lock use it.
- **After every `await`** in an action, check `R.vakt()` (and `if (!(await R.nedtelling(…))) return;`).
- The kit ignores ghost taps (a real tap within 350 ms after a screen change, or after a redraw when
  it's a different action in the same spot) — games don't need their own guard for that. On-screen keyboards: give
  every key the same `data-h` (e.g. `data-h="tast" data-v="a"`), or fast typing after a redraw is dropped.
- **Short screens:** what the screen is about must be visible above the dock at 375×560; shrink
  boards, clocks and mascots under `@media (max-height: 700px)`.
- **Landscape phones:** a phone on its side (844×390, 780×360) gets two columns from the kit — content
  on the left, the dock as a column on the right. Nothing may hide behind the dock there either; see
  «Landscape phones» below and test with `--bredde 844 --hoyde 390`.

## Newer kit features (use them)

- `R.dag()` → `{ tekst, nr }`: today in Oslo time, the same on every phone (daily puzzles).
- `R.statistikk("start" | "ferdig" | …, { tall/ja-nei/korte id-er })`: anonymous usage events —
  never names or typed text. Call "start" when a game/round starts and "ferdig" when it ends.
  A match of several rounds (a party game) counts "ferdig" when its FIRST round is over, once per
  started game (keep a flag in the saved game, so a reload or «Fortsett» never counts it again):
  `R.statistikk("ferdig", { … }, { underveis: true })` — counted, and nothing else happens. At the
  real end of the match it calls `R.statistikk("slutt", { … })`, which is never sent and only does
  what "ferdig" otherwise does at the end (the coffee sheet's counter). So «ferdig» in the numbers
  means «played a round to its end», not «sat through the whole evening». (Panna, Spionen and
  Kassetten do this; the other party games still count "ferdig" at the end of the match.)
- `R.kveld.registrer(rader)`: on every end screen with scores (same rows as `R.ui.poengliste`) →
  «Kveldens gjeng», the evening's scoreboard across all games on the front page.
- spill.json: `"alder18": true` (the kit shows an 18+ gate first), `"sok": ["…"]` (extra words for the
  front-page search: Norwegian genre names, common names of the genre).
- spill.json: `"alias": ["jeg-har-aldri"]` — extra addresses (`rusj.no/jeg-har-aldri`) that send on to the
  game. Lower case, digits and hyphens; never another company's game name. The build stops when an alias
  is already a game, a collection (`rusj/samlinger/`), a page or another alias.
- spill.json: `"varianter"` — well-known games inside your game (Edderkoppkabal in Kortkongen, «Fem på
  rad» in Bonden). Each is an entry of its own in the front-page search («FreeCell · i Kortkongen») and
  a link under your game's row in a room; never counted as a game. The words people type for it go in
  its own `sok`, not in the game's.
  ```json
  "varianter": [
    { "id": "fem", "navn": "Fem på rad", "undertittel": "Kryss og bolle på stort brett", "sok": ["fem på rad", "gomoku"],
      "i18n": { "en": { "navn": "Five in a row", "undertittel": "…", "sok": ["five in a row"] }, "da": { … } } }
  ]
  ```
  `spillere`, `minutter` and `"nett": false` only where the variant differs from the game. No brand in
  `navn` or `undertittel`. The row opens `/<id>/#variant=<variant id>`, so the game needs the two hooks
  below (the build stops without `variant`):
  - `variant(S, id)` in `Rusj.start`: choose the variant in your setup and return the screen to show
    (your normal setup or start screen), or `null` for an id you do not have – or when that variant is
    already on the table, so the visit goes on as usual.
  - A game in progress is never thrown away unasked: when one is on, the kit first shows the usual
    «Starte et nytt spill?» over the screen the visit starts on, and calls `variant` only after «Start
    nytt». It asks when `pagar(S)` is true; say it more exactly with `variantSpor(S, id)` – return
    `false` when nothing would be replaced (the same variant is on the table already, or every variant
    keeps its own game, as in Kortkongen), or `{ solo: true }` for the wording to one person.
  The same link works while the page is open (`hashchange`). Check it in your e2e scenario with
  `test/spill/variantlenke.mjs`.
- **«Slik spiller dere …» under the page:** the build runs your `spill.js` once in Node, takes the
  `regler` you pass to `Rusj.start` (intro, steg, tips) and prints them as readable text below the app,
  plus 20–30 examples from your data when `scripts/om-spillet.mjs` (`EKSEMPLER`) has an entry for the
  game. So keep `regler` plain text that does not depend on the browser at load time. The kit shows the
  block on the home screen and the age gate only; nothing to do in the game.
- `R.visInstallTips()`: the kit shows the "install as app" tip itself after a finished game.
- `R.dagligFerdig({ vunnet, rekke })`: daily puzzles call it when today's puzzle is done — the front page
  then shows «✓ i dag» and the streak on the game's card.
- **Mascot moods:** `R.ui.figur(id?, { stemning: "jubel" | "lei" })` — «jubel» hops and sparkles (a win, a
  great result), «lei» droops, tilts and loses colour (a loss, a weak result). No face is redrawn: the
  classes `jubel` / `lei` work on any `.figur-ramme`, so `R.figur(null, "jubel")` in an existing banner is
  enough. With reduced motion the pose stays and nothing moves.
  `R.ui.banner({ tittel | tittelHtml, etikett, tekst | tekstHtml, klasse, stemning })` is the result banner
  (`.banner` with mascot, label, `<h1>` and one line): the mascot celebrates unless you pass
  `stemning: "lei"` or `""` — celebrate in proportion.
- **Results on short screens:** `.banner` gets a smaller mascot at ≤ 700 px height (and in landscape), so
  the podium or the score shows at first view; `R.ui.pall` centres itself when only two have points;
  sheets (`R.ark`, rules, confirm) fade at the top edge while their content scrolls. Nothing to do in the game.
- `R.kutt(tekst, n)`: the first n characters and never half of one (an emoji is one character) — use it
  instead of `slice` on text a player typed. The kit cuts player names with it.
- `R.kveld.registrer`: a game where nobody scored still counts for the evening, but gives nobody points.
- **Safety net:** if a saved game can't be drawn at all (also not the home screen), the kit drops that
  game's saved state and starts fresh with a toast. Still validate in `lastet(S)` — and bump `versjon`
  when the shape of `S` changes.

## Dice: `R.terninger` (rusj/kit/terninger.js + .css)

Loaded only when spill.json has `"terninger": true`. A wooden tray with felt, seen from above with a
mild perspective; real 3D dice (pips on all six faces, opposite faces sum to 7) that are thrown with a
simulated physics throw, and a rail under the felt for held dice. Terninga is the reference; Meyer,
Brikka, Stigespillet, Verktøykassa, Tavla and Lykkegrisen show the other ways to use it.

```js
// in vis(S): the tray's markup (fills the height your CSS gives it; min. ~126 px)
R.terninger.html({ id: "mitt-brett", verdier: [3, 5], holdt: [false, true],   // holdt: on the rail
  etikett: (i, v, holdt) => R.t("Terning {n} viser {v}", { n: i + 1, v }),   // each die is a button
  navn: R.t("Terningene"), hint: "…", hintId: "…", klar: true,               // klar: before the first throw
  handling: "hold", hold: true, vri: [12, -8], klasse: "" })                 // hold: false → no rail
// in etter(S, rot): measures the tray, lays out the dice, a fling on the tray calls vedSveip
R.terninger.koble("mitt-brett", { vedSveip: ({ retning, styrke }) => { /* = your throw button */ } });
// the game decides the values first; resolves when every die lies still
await R.terninger.kast("mitt-brett", { verdier, indekser: [0, 1], retning, styrke, rolig });
R.terninger.hold("mitt-brett", i, true, { etikett, verdi });  // to the rail / back (your rules decide)
```

- Your rules stay yours: pick the values (`R.nyttFro`), save them, then call `kast`. The throw is
  simulated first (fixed 120 Hz), then played back; the dice are relabelled so they land on your values.
  `retning`/`styrke` come from `vedSveip`; without them the throw is random (the button).
- A die tap is a normal `data-h` action (default `hold`), so your own handler decides and then calls
  `hold`. Keyboard and screen readers get real buttons with your `etikett` and `aria-pressed`.
- Reduced motion (`R.rolig()`) or `rolig: true`: no flight, the dice fade in where they land.
- Sounds (`R.lyd.stoy/tone`, as hard as each impact) and a light `R.vibrer` come with the throw.
- Look: override `--trn-filt`, `--trn-tre`, `--trn-flate`, `--trn-oye`, `--trn-en` on `.trn-brett`;
  `--trn-kant` is the wooden rim (10 px; Terninga uses 7 px on the smallest phones). Per die (with
  `klasser`): also `--trn-glans`, `--trn-oye-glans`, `--trn-kjerne` (Tavla's dark dice).
- More `html` options: `plass` (felt width in dice: 2.15 is a small box for one die, 7.5 small dice
  under Meyer's cup), `hoyde` (felt height in dice without a rail: 1.5 is a lane along Tavla's bar),
  `flate: false` (no wood or felt: dice on your own board), `knapper: false` (dice nobody taps; the
  tray is one picture labelled `navn`), `sveip: false` (taps go through to what lies under),
  `klasser`/`merker` (per die: a class, a small badge such as «×2»), `av` and `dataV` (per die:
  disabled, and what your action gets as `data-v`), `forKast: [i]` (the dice you are about to
  throw keep showing their old faces if you redraw the screen before `kast`).
- More `kast` options: `omrade: [w, h]` (thrown in a smaller space in the middle, e.g. under a cup),
  `lyd: false`. While dice fly, the tray has `data-kaster` (tests wait for it to go).
- `R.terninger.statisk(verdier, { s, vri })`: dice lying still, for a card (Meyer's peek card);
  `R.terninger.dobling(verdi, { s })`: backgammon's doubling cube with its value on top.
- `R.terninger.fysikk` is the pure physics (also `window.RusjTerninger` in Node: test/terninger.test.mjs).
  test/terninger-spill.test.mjs proves that the games' rules give exactly what they gave before.

## Playing on the net: `R.nett` (rusj/kit/nett.js + .css)

Loaded only when spill.json has `"nett": true` and the build has `NETT_ADRESSE`: two or more friends
play on their own phones from different places, through a room on the rooms Worker (`nett/`). The kit
does the rest – the button (`R.nett.knapp()` in the home screen's buttons), creating and joining a room
(`#nett=<kode>` links, nickname, waiting room, invite sheet with QR), whose turn it is in the title bar,
reconnecting, reactions, leaving and «Ny kamp». The game gives a `nett` block to `Rusj.start` (its
online rules: start, trekk, skjerm, tur, ferdig) and, in its own input handlers, calls
`R.nett.send(trekk)` instead of playing the move – the move is played when the room sends it back, on
every phone in the same order. Rules that use chance take it from `okt.rng` (seed + the move's place).
A match on the net runs in a separate state that is never saved, so the game on the phone is untouched.
The protocol, the API and the rules for hidden information: nett/KLIENT.md. Fireren is the simplest
example; Admiralen shows hidden information; Brikka and Terninga dice.

**«Førstemann til svaret» (`R.nettSvar`, rusj/kit/nettsvar.js + .css):** for games where a card has one
short answer. Everyone sees the same card on their own phone and types the answer; the first right one
gets 5 points, then 4, 3 and 2. Set `"nett": true` and `"nettsvar": true` in spill.json, describe the
card (how to pick, check, draw and judge it) and spread the result into `Rusj.start`; the module has the
screens, the clock, the hint, resending and the results. The card travels in the move, so its lists may
grow or change freely (no waves). Used by Bableren, Smilefjeset, Sfinksen and Globetrotteren. An answer
with more than one good wording takes `x`, the other answers that count (Sfinksen's data). Browser
test: `test/nett-svar.mjs`.

**Cards that grow, on the net.** Every phone deals a room's cards itself, from its own lists and the
room's seed. A phone that opens a stored old page (the service worker shows it at once) has shorter
lists and would deal other cards, with no error. So a game whose online deck grows keeps a list of
its sizes after each wave of new cards, deals online only from the cards of the room's wave
(`oppsett.bolge`, none = the first wave), and puts the wave it hosts with in `oppsett`. Its `nett`
block says the newest wave the page has (`bolge`): the kit shows «Siden er for gammel» on a page that
gets a room from a later wave. Pages from before this guard (December 2026) have no such check, so a
game keeps hosting with its old wave (`NETT_BOLGE`) until the rooms Worker turns those pages away.
Brevduen and Dommeren show how.

## Other languages (rusj/SPRAK.md)

rusj.no has an English edition under `/en/` and a Danish one under `/da/`, built from the same code.
A game joins an edition when its texts are wrapped in `R.t("…")` (literal keys only), its tables
`tekst.en.json` / `tekst.da.json` and `i18n` in spill.json are complete and `node scripts/sprak.mjs`
is happy. The kit gives `R.sprak`, `R.forside` (link to the front page with it, never `href="/"`),
`R.tidssone` (never hard-code `"Europe/Oslo"`), and keeps saved games, decks and join codes apart per
edition by itself. The recipe, the glossary («Get ready», «Quit», «Gør klar», «Afslut» …) and the
culture rules are in rusj/SPRAK.md.

## Accessibility the kit does for you (and how not to undo it)

- **Secret card (`R.ui.mappe`):** a finger holds it, as before. A keyboard, a screen reader's
  double tap, a switch or voice control shows it with **one press** and hides it with the next (no
  timing); Escape, leaving it with Tab, or a press elsewhere also hide it. The back is
  `aria-hidden` and never part of the button's name: while it shows, its text is a line in `#si`
  (only the player's own screen reader reads it) and that line is removed when it hides.
  `hemmelig.sett` is called on hide either way. Rules: never put the secret in `etikettAria`;
  if the back's text reads badly (icons, stars), return `si: "plain sentence"` from
  `hemmelig.innhold` next to `html`. Don't build your own peek button — use the card.
- **One voice (`R.si`):** `#si` is the only polite live region. `R.si(tekst)` queues a line (two
  calls in a row are both spoken). Status lines inside the screen (`aria-live="polite"`,
  `role="status"`, `<output>`, or mark one with `data-si`) are switched off by the kit and read out
  through `#si` **when their text changes** — a redraw no longer makes them silent or double. Don't
  call `R.si` with the same text as your status line; do call it for news that has no line on screen.
  Toasts are read out too, and stay 2.2–8 s depending on length.
- **Focus survives redraws:** after `R.vis`, the countdown, a closed sheet or any change of
  `#skjerm`, focus goes back to the same control, else to the element with `data-fokus` (mark the
  natural next control, e.g. the cell just played), else to one of the same kind, else to the h1.
- **Dock:** `--dokk-h` + `scroll-padding-bottom` keep the focused control clear of the dock.
- **Focus ring:** two tones (accent ring + ink band). On a light board of your own set
  `--fokus: var(--blekk); --fokus-2: transparent;` — the kit also swaps the ring to ink/cream by
  itself where the accent would be under 3:1.
- **Contrast:** `--tekst-3`, `--rosa`, `--mynte`, `--lampe` are for the dark page only. On paper use
  `--blekk`, `--blekk-2`, `--rosa-dyp`, `--rod-dyp`, `#0f6e54` (green), `#1f66a8` (blue); on tinted or
  lit surfaces use `--tekst-2`. Stamps on paper switch to the deep colours by themselves.
- Sheets and the countdown make `.app` inert. A failed save gives one calm toast. An exception after
  the first screen gives a sheet with «Prøv videre» / «Start spillet på nytt».
- Check it: `node test/rusj-e2e.mjs … --a11y build/a11y-navn id` then
  `node test/a11y/sammendrag.mjs build/a11y-navn` (findings and key numbers; never fails a run).

## Landscape phones

On a phone on its side — `@media (orientation: landscape) and (max-height: 500px)`, e.g. 844×390 and
780×360 — the kit lays every screen out by itself and writes how on `<html data-liggende="…">`
(`R.liggende()` returns the same value, `""` in portrait):

| Value | When | Layout |
|---|---|---|
| `side` | the screen has a dock made of the kit's own buttons, links and rows (`.knapp`, `.knapp-2`, `.lenke`, `.lenkerad`, `.knapprad`, lines of text) | content in a left column; the dock is a column on the right: fixed, centred, clear of the notch, scrolls by itself if it must |
| `bunn` | the dock has the game's own things in it (a toolbar, a keyboard, more than 8 buttons), or there are several docks | one centred column as in portrait; the dock stays at the bottom, slimmer |
| `hjem` | the home screen (`R.ui.spillhjem`, no dock) | mascot on the left; name, slogan and buttons on the right |
| `uten` | no dock | one centred column as in portrait |
| (none) | portrait, or a screen the game lays out itself | nothing but the slimmer top bar |

Everywhere in landscape the top bar is slimmer and screens fade in without the slide; on the kit's own
layouts headings, hold-cards (`.mappe`: mascot beside the finger), big cards and piles, timers, avatars,
banners and the podium are sized to fit 390 and 360 px of height, and sheets are wider and lower.

- **The side layout** gives the content about 500×330 px. It scrolls with the page; the dock does not.
  The screen is still a flex column, so let the main thing take the height (`flex: 1`) instead of a fixed
  height, and never rely on `dokk.offsetHeight` being room taken *under* the content — if you size a board
  in JS, ask `R.liggende() === "side"`.
- **Your own landscape layout** for a screen: write it in your `spill.css` under the same media query and
  take the dock out of the kit's hands — in your grid, `.skjerm-spill > .dokk { position: static; margin: 0;
  padding: 0; background: none; }`. The kit sees that the dock is no longer its own sticky one and leaves
  that whole screen alone (also the width of `.app`, which is yours to set).
  Or say it in code, on a screen (`skjermer.spill.liggende`) or for the whole game (`R.start({ liggende })`;
  the screen's value wins): `false` = hands off; `true` = the side column also for docks with your own
  buttons in them (up to 8 — look at them at 844×390 first); `"side"` / `"bunn"` forces one of the two.
- **Adjusting the kit's layout:** the kit's landscape rules are no more specific than the portrait rules
  they adjust (`html[data-liggende]` sits inside `:where()`), so whatever your CSS overrides in portrait it
  overrides there too. To change something only in one layout, write
  `html[data-liggende="side"] .mitt-brett { … }` under the media query.
- **Tests:** «is it behind the dock?» must compare rectangles — in the side layout the dock is *beside*
  the content, so `el.bottom <= dokk.top` is wrong there. Use `await t.friForDokk(".mitt-brett")`.

## The kit in one page (`window.Rusj`, here `R`)

```js
const R = window.Rusj;
const D = window.RUSJ_DATA;          // your data/*.json, by file name
let H;                               // keep the actions in a variable so one can call another
R.start({
  id: "pekefingeren",
  versjon: 1,                        // bump if you change the saved state shape
  tilstand: () => ({ antall: 4, oppsett: {...}, spill: null }),   // default saved state
  lastet(S) { /* validate/migrate restored state; set S.spill = null if it doesn't fit */ },
  regler: { intro, steg: [[tittel, tekst], ...], tips: [...] },     // "?" button + rules sheet
  hemmelig: { innhold(S, id) { return { html, klasse } }, sett(S, id) {} },  // hold-to-reveal cards
  vedHash(S, hash) { return "skjermnavn" | null },                    // join links  …/<id>/#CODE
  variant(S, id) { return "oppsett" | null },                         // …/<id>/#variant=<id> (spill.json "varianter")
  variantSpor(S, id) { return false | true | { solo: true } },        // ask before a game in progress is replaced?
  vedSpillere(S) {},                 // after a player is added/removed in R.ui.spillere()
  felt: { navn(S, el, e) {} },       // <input data-felt="navn"> → called on every input
  skjema: { navn(S, form, e) {} },   // <form data-skjema="navn"> → called on submit
  skjermer: {
    hjem: { tilbake: "portal", vis: (S) => html },
    oppsett: { tittel: "Nytt spill", tilbake: "hjem", vis, etter(S, rot) {}, inn(S) {}, ut(S) {} },
    ...
  },
  handlinger: (H = { navn(el, e, S) {} }),   // <button data-h="navn" data-v="…">
});
```

- `S` is the whole saved state; it is written to localStorage after every screen change and every
  `R.vis()`. Keep it JSON-only. The state of the screen you are on is restored after a reload (if
  less than 3 hours old), so `vis(S)` must work from `S` alone.
- Screen options: `vis(S)` returns HTML (required); `tittel` (string or fn) is shown in the top bar;
  `tilbake` = "portal" | screen name | `async (S) => name | null` (null = stay);
  `inn(S)` runs once each time the screen is entered (also after a reload) — start timers here;
  `etter(S, rot)` runs after every render (bind canvas etc.); `ut(S)` when leaving;
  `gjenoppta: false` (never resume this screen) or `"hjem"` (always resume to that screen instead —
  use this for screens that show a secret).
- `R.gaTil("skjerm")` navigates (stops timers, closes sheets, focuses the h1, saves).
  `R.vis()` redraws the current screen in place (keeps scroll and focus) — call it after changing `S`.
- Every screen needs exactly one `<h1>` (it may be visually hidden with class `vh`).
- Built-in actions you can use in markup: `tilbake`, `lyd`, `regler`, `lukk-ark`,
  `spiller-legg-til`, `spiller-fjern`, `timer-veksle` (data-v = timer id), `timer-pluss` (data-v = id).

### Building blocks (return HTML strings; text params are escaped, `…Html` params are not)

| Helper | Use |
|---|---|
| `R.ui.spillhjem({ slagordHtml, knapperHtml, merker: [["3–20","spillere"]] })` | standard game home (mascot, name, genre label) |
| `R.ui.knapp(tekst, h, { v, variant, ikon, av, id })` | main 3D button; variants `rosa mynte lampe lilla himmel rod papir liten stor` |
| `R.ui.knapp2(tekst, h, o)` / `R.ui.lenke(tekst, h, o)` | secondary button / text link |
| `R.ui.dokk(...html)` | sticky action area under the thumb — the main action of a screen goes here |
| `R.ui.lenkerad(...html)` | row of text links |
| `R.ui.seg(h, [[v, tekst]], aktiv)` | segmented choice |
| `R.ui.teller(h, verdi, min, max, { enhet })` | − / + stepper (data-v "-1"/"1") |
| `R.ui.fliser(h, [{ v, tittel, tekst, ikon }], aktiv \| [aktive])` | big choice tiles |
| `R.ui.brikker(h, [{ v, tekst, ikon, antall }], valgt[], { alle: true })` | multi-select chips |
| `R.ui.bryter(h, pa, tittel, tekst)` | on/off switch |
| `R.ui.spillere({ min, max, tittel, hjelp })` | player names editor; count lives in `S.antall`; names are shared by all games (`R.navn(i)`) |
| `R.ui.velgere(h, [indekser], valgt, { av })` | pick a player (avatar + name) |
| `R.ui.giTil({ i, h, tekst, knapp, prikker: [antall, na] })` | "Gi mobilen til …" screen for pass-the-phone |
| `R.ui.fremdrift(antall, na)` | progress dots |
| `R.ui.mappe({ id, etikett, tekst })` | hold-to-reveal secret card; back filled by `hemmelig.innhold` |
| `data-hemmelig` on an element | marks a private screen (a hand passed around): no sticker toast while it is shown |
| `R.ui.storkort({ tekst \| tekstHtml, etikett, nr, fot, klasse, sveip, kompakt })` | big paper card for decks; `sveip: "handling"` makes it swipeable |
| `R.ui.timer({ id, sekunder, stor, kontrollHtml })` + `new R.Timer({ id, sekunder, vedSlutt, vedTikk }).start()` | countdown ring |
| `R.ui.poengliste([{ i \| lag \| navn, poeng, pluss }])`, `R.ui.pall(rader)` | scoreboard, podium |
| `R.ui.lagmerke(i)` | team badge (`R.LAG` = Rosa, Gul, Blå, Grønn) |
| `R.figur(id?)` | a mascot (default: this game's) in a `.figur-ramme` |
| `R.ui.figur(id?, { stemning })` | the mascot with a mood: `"jubel"` (a win) or `"lei"` (a loss) |
| `R.ui.banner({ tittel, etikett, tekst, klasse, stemning })` | result banner: mascot (celebrating by default), label, `<h1>`, one line |
| `R.avatar(i, "mid" \| "stor" \| "gigant")` | player avatar |

Other helpers: `R.esc`, `R.navn(i)`, `R.rng(seed)`, `R.nyttFro()`, `R.stokk(liste, rng)`,
`R.velg(liste)`, `R.heltall(a, b)`, `R.hash(tekst)`, `R.normaliser(tekst)` (compare typed answers),
`R.kortstokk(navn, antall).neste(filter)` (deck that doesn't repeat cards across sessions),
`R.kode.lag(verdier, bredder, salt)` / `R.kode.les(tekst, bredder, salt)` / `R.kode.formater` /
`R.kode.lenke(kode)` / `R.kode.qr(tekst)` (join codes for "each on their own phone"),
`R.lyd.{klikk pop snu sveip tikk takk pek riktig feil pling trommevirvel fanfare buu latter alarm bom hjerteslag}`,
`R.vibrer(ms)`, `R.holdVaken()` / `R.slippVaken()` (keep the screen on during play),
`R.konfetti()`, `R.toast(tekst)`, `R.si(tekst)` (screen-reader announcement),
`await R.bekreft(tittel, tekst, ja, nei)`, `await R.velgIArk(tittel, [{ v, tekst }])`, `R.ark(html)`,
`await R.nedtelling(["3","2","1","KJØR!"])`, `await R.kastKort(-1)` (fly the big card out),
`R.del(tittel, tekst, url, { kort })` (share sheet; without one it copies text + link), `R.kopier(tekst)`, `R.vedForlat(fn)` (cleanup on leave).

**Share cards and challenge links (the «Stafettpinnen», see KONSEPT.md):**
- `R.del(tittel, tekst, url, { kort: { tittel, linjer } })`: on a phone that can share files
  (`navigator.canShare({ files })`), the share carries a 1080×1350 PNG of the result – night background,
  paper card, the game's mascot, `linjer[0]` big («4/6»), the other lines smaller (up to 8 in all), the
  rusj logo and «rusj.no/<id>» – and the text with the link. Elsewhere the text share as before. The card
  is drawn once per result (a second tap reuses it); if the browser stops counting the tap while it
  draws, a sheet «Bildet er klart» asks for one more tap. `R.delKort({ tittel, linjer, id, url, tekst })`
  is the same as a single call. **Only results on the card**: never the answer, never text a player
  typed (first names at most). Ordugla and Bedreviteren pass `kort`; the other daily games share text only
  until they add it to their `R.del` call.
- Daily puzzles append **`#utfordring`** to the shared address (`…/ordugla/#utfordring`). Opened with it,
  the kit cleans the address and `R.ui.spillhjem` shows «Noen utfordret deg på dagens oppgave – klarer du
  det bedre?» above the buttons, once (gone after leaving home or reloading). Never put scores or names
  in the address. Nothing to do in the game beyond the URL.

CSS: use the kit classes (`.seksjon`, `.seksjon-hode`, `.ingress`, `.etikett`, `.hjelp`, `.boks`,
`.papirboks`, `.stabel`, `.rad`, `.banner`, `.stempel`, `.risting`, `.kort-ord`, `.knapprad`…) and
tokens (`--aksent`, `--aksent-dyp`, `--natt*`, `--papir`, `--blekk`, `--rosa`, `--mynte`, `--lampe`,
`--lilla`, `--himmel`, `--rod`, `--oransje`, `--tekst*`, `--r-stor/mid/liten`, `--font-display`).
Put anything new in your `spill.css`, prefixed so it can't clash (e.g. `.vingle-…`).

## Quality bar ("state of the art")

1. **Instantly playable.** From the home screen to the first fun moment in under 20 seconds.
   Good defaults everywhere; setup is one short screen; never more than one decision per screen
   while playing. The big main action is always in the dock under the thumb.
2. **Obvious at a glance.** A person who has never played understands what to do from the
   screen alone. Use the rules sheet (3 steps + tips) for the details, not walls of text in the game.
3. **Feels alive.** Sounds and haptics on key moments, a countdown before the action, a satisfying
   reveal, confetti + fanfare for winners, playful copy in Norwegian. Respect reduced motion (the kit does).
4. **Party-proof.** Survives a reload mid-game (state in `S`), "Fortsett" on the home screen,
   back button never loses the game, no dead ends, works offline, works with 2 and 20 players
   where the rules allow, long names don't break the layout, nothing overflows at 320 px width.
5. **Fair and private.** Secret information is only shown behind a deliberate action (hold-to-reveal
   or a "Jeg er X" gate) and hidden again. Randomness is real (`R.nyttFro`, `R.stokk`).
6. **Accessible.** Real buttons, labels on icon buttons, `aria-pressed` on toggles, readable contrast,
   nothing that only works with a swipe or tilt (always a button alternative).
7. **Plenty of content.** The amounts in your brief are minimums. Every item is good — no filler, no
   repeats, correct Norwegian spelling, varied and genuinely funny/interesting.

## Build, test, look

Use your own output folders so parallel work doesn't collide (replace `navn` with your agent name):

```bash
node scripts/bygg.mjs --ut build/web-navn --spill id1,id2
node test/rusj-e2e.mjs --web build/web-navn --bilder build/e2e-navn id1 id2
```

The e2e runner loads each game on a 390×844 phone, checks the basics (h1, rules, no errors, no
sideways scrolling, buttons have labels) and runs `test/spill/<id>.e2e.mjs`, which must play a full
game: setup → play several rounds → result, including edge cases (reload mid-game, back + continue).
See `test/spill/pekefingeren.e2e.mjs` and the helper list in `test/chrome.mjs`
(`t.start({ navn })`, `t.klikk`, `t.trykk`, `t.hold`, `t.sveip`, `t.skrivInn`, `t.vent`, `t.tekst`,
`t.antall`, `t.finnes`, `t.tilstand()`, `t.bilde(navn, helside)`, `t.sjekk(ok, melding)`, `t.lastSide`,
`t.friForDokk(sel)` — is the element clear of the dock, in portrait and on a landscape phone).
Run it on a phone on its side too: `--bredde 844 --hoyde 390` (and `--bredde 320 --hoyde 568` for the smallest).

**Look at every screenshot** (open the PNGs) and fix anything that looks unpolished, cramped,
misaligned, confusing or ugly. Iterate until it is genuinely great. Then run the tests again.
