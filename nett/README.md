# Spill på nett – rommene for rusj.no

Denne mappa er en liten tjeneste hos Cloudflare som lar to eller flere venner spille samme spill på hver sin mobil, fra hvert sitt sted. Den ene trykker «Spill med en venn på nett» og sender en lenke; den andre åpner lenken og er med.

Kort sagt: **tjenesten sender trekk videre, og glemmer alt etter et døgn.** Den kjenner ikke spillereglene. Mobilene regner ut spillet selv, og alle får de samme trekkene i samme rekkefølge.

Med: Sjakkhesten, Fireren, Terninga (Yatzy), Brikka (Ludo), Admiralen (slagskip), Reversi, Bonden (bondesjakk), Mølla, Såmannen (kalaha), Snekkeren (prikker og bokser), Dam, Stigespillet, Lykkegrisen (10 000), Tavla (backgammon), Hopperen (kinasjakk), Dobbelsekseren (domino), Låsesmeden (knekk koden), Meyer, Elefanten (vendespill), Tidsmaskinen (tidslinje), Tieren (ti svar), Vri åtter, Narren (idiot), Samleren (rummy), Golfballen (kortgolf), Pusen (kortspill for barn), Spionen (finn spionen), Varulven, Nissen (mandelen), Kodeknekkeren (kodeord), Detektiven (20 spørsmål), Tankeleseren (bølgelengde), Dommeren (fyll inn), Brevduen (hvem skrev det?), Skrønemakeren, Hviskeren (bare ett hint), Sauen (tenk som flokken), Flinkisen (kategorier på bokstav), Lurendreieren (løgnerterning), Grådigper (ett kort til?), Hjerteknuseren (hjerter), Makkeren (amerikaner), Fiskeren (kasino), Bedreviteren (festquiz), Edderkoppen (ordjakt på 4 × 4), Skjæra (Kims lek), Bingoballen (tallbingo der rommet trekker ballene), Ballongen (galgen for barn), Pekefingeren (hvem er mest sannsynlig?), Løgnhalsen (to sannheter og en løgn), Vinglepetter (hva vil du helst?), Sladrehanken (jeg har aldri), Kunstneren (tegn og gjett, også Hviskeleken), Bableren (hva sier tullkortet?), Smilefjeset (emoji-gåter), Sfinksen (gåter) og Globetrotteren (gjett landet).

## Hva et rom inneholder – og hva det ikke inneholder

| Lagres (bare mens rommet finnes) | Lagres ikke |
|---|---|
| Hvilket spill, og innstillingene verten valgte | IP-adresse, nettlesertype, språk, hvor folk er |
| Et tilfeldig tall som gjør terningkast og lignende likt på alle mobilene | Noen konto, e-post eller telefonnummer |
| Plassene: et tilfeldig «plassmerke» per mobil (så en mobil som mister nettet, får plassen tilbake) og et kallenavn på høyst 16 tegn hvis man skrev et | Chat (det finnes ingen), og ingen fritekst utenom svarene, påstandene, hintene, de hemmelige ordene og tegningene under |
| Trekkene i rekkefølge – i Brevduen, Skrønemakeren, Hviskeren, Sauen og Flinkisen også de korte svarene spillerne skriver (i Flinkisen ett per kategori, høyst 30 tegn hver), i Løgnhalsen de tre påstandene fortelleren skriver (høyst 60 tegn hver, vaskes med `R.nett.tekst` både når de sendes og når de spilles), i Tankeleseren og Kodeknekkeren hintet (høyst 60 tegn, vaskes på mobilen og vises alltid som ren tekst), og i Ballongen det hemmelige ordet en spiller lager til de andre (2–14 bokstaver, vaskes med `R.nett.tekst` både når det sendes og når det spilles, og bare bokstavene A–Z og Æ, Ø, Å godtas), og i Kunstneren tegningene (strekene, på et rutenett) og det spillerne skriver: et riktig svar (høyst 40 tegn), og i Hviskeleken gjetningene og egne startsetninger (høyst 60 tegn), og i Bableren, Smilefjeset, Sfinksen og Globetrotteren kortet og de riktige svarene (høyst 60 tegn; feil svar blir på mobilen) – vasket med `R.nett.tekst` og vist som ren tekst | Reaksjonene (de seks faste emojiene sendes bare videre) |
| | Skipene i Admiralen: de blir på eierens mobil |

Dette er sant fordi tjenesten er bygd slik:

- Rommet lagrer bare de feltene over (`src/rom.js`). Testene i `test/personvern.test.mjs` sjekker selve koden: den leser bare to felt i forespørselen (`Origin` og `Upgrade`), aldri IP-adresse eller nettlesernavn, og skriver ingen logger.
- Rommene lages alltid i **EU** hos Cloudflare (`jurisdiction("eu")`). Cloudflare skriver rommets tilfeldige ID i sine faktureringslogger, også utenfor EU; ID-en sier ingenting om hvem som spiller.
- Alt slettes **24 timer etter siste aktivitet** (et trekk, eller at noen kommer inn), og med én gang når alle har gått fra en ferdig kamp. En kode ingen åpnet, slettes etter 10 minutter.
- Bare nettsiden https://rusj.no får lage og åpne rom.

Én ærlig ting: når mobilen kobler til, ser Cloudflare IP-adressen i det øyeblikket (slik alle nettsteder gjør for å kunne svare). Vi lagrer den ikke, og loggene for tjenesten er slått av.

## Grenser

| Grense | Verdi |
|---|---|
| Én melding fra en mobil | høyst 2 KB (et trekk høyst 1 KB) |
| Meldinger per mobil | høyst 20 per 10 sekunder; over 40 stenges forbindelsen |
| Plasser | Sjakk, Fireren, Admiralen, Reversi, Bonden, Mølla, Såmannen, Snekkeren, Dam, Tavla og Låsesmeden 2 · Ludo, Stigespillet, Domino, Vendespill og sju av kortspillene 2–4 · Yatzy, Kinasjakk og Ballongen 2–6 · Lykkegrisen, Tieren, Lurendreieren, Grådigper, Golfballen, Edderkoppen og Skjæra 2–8 · Meyer, Tidsmaskinen og Flinkisen 2–10 · Skrønemakeren, Hviskeren og Dommeren 3–10 · Bedreviteren, Bableren, Smilefjeset, Sfinksen og Globetrotteren 2–12 · Spionen, Nissen, Brevduen og Sauen 3–12 · Varulven 4–12 · Kodeknekkeren, Detektiven, Tankeleseren, Vinglepetter, Sladrehanken og Kunstneren 2–20 · Bingoballen, Pekefingeren og Løgnhalsen 3–20 |
| Mobiler koblet til samme rom | høyst 22 |
| Trekk i én kamp | høyst 2000 |
| Kallenavn | høyst 16 tegn, bare tekst |
| Nye rom (hele tjenesten) | høyst 120 i minuttet per Cloudflare-senter |

Et fullt rom sier nei til nye mobiler. Når kampen er i gang, kommer bare de som allerede har en plass, inn igjen.

## Slik settes det i drift

Det trengs ingen ny konto, ingen database og ingen hemmelig nøkkel. Samme Cloudflare-konto og API-nøkkel som for tellingen (`statistikk/`) holder; nøkkelen trenger *Workers Scripts: Edit* (Durable Objects er en del av Workers).

**Kommandoer i Terminal, i mappa `~/dev/luringen/nett`:**

```bash
set -a; . ../.env; set +a                 # henter CLOUDFLARE_API_TOKEN og CLOUDFLARE_ACCOUNT_ID
W="npx --yes wrangler@4.160.0"

npm test                                   # testene, uten nett
$W deploy                                  # lager tjenesten og rom-klassen (migrasjon v1)

curl https://rusj-nett.kikiklevendybro.workers.dev/      # «rusj-nett: ok»
```

`deploy` lager alt i `wrangler.toml` første gang: tjenesten, Durable Object-klassen `Rom` (lagret i SQLite, som er med i gratisplanen) og bremsen på nye rom. Det er ingen egen kommando for databasen.

**Slå på knappen på rusj.no:** adressen står allerede i `NETT_ADRESSE` øverst i `scripts/rusj.mjs`. Publiser tjenesten **før** nettsiden. Så lenge tjenesten ikke svarer, sier knappen bare vennlig at den ikke fikk kontakt.

## Slå alt av igjen

1. Tøm `NETT_ADRESSE` i `scripts/rusj.mjs` og publiser rusj.no. Da forsvinner knappen, og ingenting sendes.
2. Slett tjenesten og alle rom (med samme `set -a; . ../.env` først):
   ```bash
   npx --yes wrangler@4.160.0 delete rusj-nett
   ```

## For den som vedlikeholder

| Fil | Hva |
|---|---|
| `src/index.js` | Tjenesten: `POST /rom` (ny kode), `GET /rom/<kode>` (inn i rommet) og `GET /` |
| `src/rom.js` | Rommet (én Durable Object per kode): plasser, trekk, ny kamp, sletting |
| `src/protokoll.js` | Lesing av meldinger, kallenavn, grensene for oppsett og trekk |
| `src/oppsett.js` | Alle grensene og spillene |
| `KLIENT.md` | Avtalen med nettsiden (på engelsk) |
| `../rusj/kit/nett.js` | Mobilsiden av det hele (`R.nett`) |

- Nytt spill på nett: legg det i `SPILL` i `src/oppsett.js` (minst og flest plasser), kjør testene, publiser tjenesten, og gi spillet `"nett": true` i `spill.json` (se `KLIENT.md`).
- Golfballen fra 2–4 til 2–8 plasser, og et spill som får flere plasser senere: en mobil kan ha den gamle siden lagret (service workeren viser den lagrede siden ved første besøk). En slik side ville spilt et spill for fire uten å si fra på plass 1–4, og krasjet på plass 5–8. Derfor står det gamle taket i `GAMMEL_MAKS` i `src/oppsett.js` (Golfballen 4). Nye sider sier i `lag` og `bli` hvor mange plasser de kan spille (`maks`, fra `rusj/kit/nett.js`). En side som ikke sier det, eller sier færre enn rommet gir, regnes som gammel. Rommet den lager, får det gamle taket, og et rom med flere plasser svarer den «Rommet er fullt», så den aldri sitter der. Rom som ble laget før vernet, beholder også det gamle taket. Taket endres aldri etter at rommet er laget, og alle mobiler får det i `rom` (`maks`). Med vernet trengs ikke ventetiden på 1–2 uker mellom nettsiden og tjenesten. Forutsetningen er at nettsiden som sender `maks`, er publisert først. Går tjenesten ut før, får Golfballen-rommene bare fire plasser til nettsiden er ute. Får et spill flere plasser senere: legg det gamle taket i `GAMMEL_MAKS` i samme endring.
- Kort som byttes ut (desember 2026, bølge 5 i runde 6): hver mobil deler ut rommets kort selv fra sine egne lister. En lagret gammel side ville vist gammel tekst på et kort som er byttet ut, uten feilmelding. Derfor står den eldste tillatte kortbølgen per spill i `KORT_BOLGE` i `src/oppsett.js` (Brevduen 1, Dommeren 2, Pekefingeren 1, Vinglepetter 1, Sladrehanken 1). Nye sider sier sin bølge i `lag` og `bli` (`bolge`). En side som ikke sier det, eller sier en eldre, får ikke lage eller bli med i rom for disse spillene: nyere sider viser «Siden er for gammel», eldre viser «Fant ikke rommet» eller «Rommet er fullt». Å ta tilbake egen plass med token sjekkes aldri. Nettsiden som sender `bolge`, må publiseres først. Går tjenesten ut før, stenges alle rom i disse fem spillene til nettsiden er ute. Byttes kort ut i en senere bølge: hev tallet i `KORT_BOLGE` og publiser tjenesten etter nettsiden.
- Testene: `npm test` i denne mappa (Node 24, ingen pakker). Cloudflare-delene (lagring, alarm, WebSocket) er etterlignet i `test/falsk.mjs`; selve rom-koden er den ekte.
- Lokalt: lag `.dev.vars` med `LOKAL="1"` og kjør `npx wrangler@4.160.0 dev --port 8799`. Det virker uten innlogging. `LOKAL="1"` slipper inn `http://localhost` og lar rommene ligge uten EU-merke (den lokale simulatoren kjenner ikke jurisdiksjoner); den skal aldri settes i drift. `node test/nett-e2e.mjs` i rotmappa bruker dette til å spille de fem spillene på to «mobiler».
- Endrer du lagringsformen i et rom: øk `v` i `rom.js`. Rommene lever uansett bare ett døgn.
