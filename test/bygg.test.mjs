// The built site as search engines and link previews read it: every page's title, description,
// canonical address and preview tags, the sitemap, robots.txt, the favicon and the structured data.
// Builds into a temporary folder (never dist/web). To check a folder that is already built:
//   RUSJ_WEB=dist/web node --test test/bygg.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lesSeo, merkeI, merkeSynlig, MERKER, TITTEL_MAKS, BESKRIVELSE_GRENSER, DOMENE, OMDOPT, statOpprinnelse, FASTE_STIER } from "../scripts/rusj.mjs";
import { omSpilletHtml, flereTil } from "../scripts/om-spillet.mjs";
import { SPRAK } from "../scripts/sprak.mjs";

const ROT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ferdigBygget = process.env.RUSJ_WEB ? resolve(process.env.RUSJ_WEB) : null;
const midlertidig = ferdigBygget ? null : mkdtempSync(join(tmpdir(), "rusj-bygg-"));
const WEB = ferdigBygget || join(midlertidig, "web");

let sider = []; // { sti, html, tittel, beskrivelse, kanonisk, robots, og: {…}, jsonld: [tekst, …] }
let spillIder = [];
const videresend = new Map(); // old address of a renamed game → its html

const tekst = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
function lesSide(sti, fil) {
  const html = readFileSync(fil, "utf8");
  const hode = html.slice(0, html.indexOf("</head>"));
  const ett = (re) => {
    const alle = [...hode.matchAll(re)].map((m) => tekst(m[1]));
    assert.ok(alle.length <= 1, `${sti}: ${alle.length} treff på ${re}`);
    return alle[0] ?? null;
  };
  const og = {};
  for (const m of hode.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)">/g)) {
    if (m[1] === "og:locale:alternate") continue; // a list by design (one per other edition): test/sprak.test.mjs
    assert.ok(!(m[1] in og), `${sti}: ${m[1]} står to ganger`);
    og[m[1]] = tekst(m[2]);
  }
  return {
    sti,
    html,
    tittel: ett(/<title>([^<]*)<\/title>/g),
    beskrivelse: ett(/<meta name="description" content="([^"]*)">/g),
    kanonisk: ett(/<link rel="canonical" href="([^"]*)">/g),
    robots: ett(/<meta name="robots" content="([^"]*)">/g),
    og,
    jsonld: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]),
  };
}

before(() => {
  if (!ferdigBygget) execFileSync(process.execPath, [join(ROT, "scripts/bygg.mjs"), "--ut", WEB], { cwd: ROT, stdio: "pipe" });
  assert.ok(existsSync(join(WEB, "index.html")), `Fant ikke ${WEB}/index.html`);
  sider = [lesSide("/", join(WEB, "index.html"))];
  for (const mappe of readdirSync(WEB, { withFileTypes: true })) {
    if (!mappe.isDirectory() || SPRAK.includes(mappe.name)) continue; // the other editions: test/sprak.test.mjs
    const fil = join(WEB, mappe.name, "index.html");
    if (!existsSync(fil)) continue;
    // Old addresses of renamed games and alias addresses: small pages that send the visitor on.
    const html = readFileSync(fil, "utf8");
    if (mappe.name in OMDOPT || html.includes('<meta http-equiv="refresh"')) {
      videresend.set(mappe.name, html);
      continue;
    }
    sider.push(lesSide(`/${mappe.name}/`, fil));
    if (existsSync(join(WEB, mappe.name, "data.js")) || mappe.name === "luringen") spillIder.push(mappe.name);
  }
});

after(() => {
  if (midlertidig) rmSync(midlertidig, { recursive: true, force: true });
});

test("the build has the front page, the games and the pages about rusj", () => {
  assert.ok(spillIder.length >= 40, `bare ${spillIder.length} spill i bygget`);
  for (const sti of ["/", "/luringen/", "/om/", "/personvern/", "/merker/"]) assert.ok(sider.some((s) => s.sti === sti), `mangler ${sti}`);
  // Luringen in Danish (test/sprak.test.mjs checks the page): on the Danish front page and in the
  // sitemap, both addresses with each other as hreflang.
  assert.ok(existsSync(join(WEB, "da/snyderen/index.html")), "mangler /da/snyderen/");
  assert.ok(readFileSync(join(WEB, "felles/spilliste.da.js"), "utf8").includes('"url":"/da/snyderen/"'), "Snyderen står ikke i den danske spillista");
  assert.ok(!readFileSync(join(WEB, "felles/spilliste.en.js"), "utf8").includes('"id":"luringen"'), "Luringen står i den engelske spillista");
  const kart = readFileSync(join(WEB, "sitemap.xml"), "utf8");
  for (const sti of ["/luringen/", "/da/snyderen/"]) {
    const url = new RegExp(`<url><loc>https://rusj\\.no${sti}</loc>.*?</url>`).exec(kart);
    assert.ok(url, `${sti} mangler i sitemap.xml`);
    for (const l of ['hreflang="nb" href="https://rusj.no/luringen/"', 'hreflang="da" href="https://rusj.no/da/snyderen/"', 'hreflang="x-default" href="https://rusj.no/luringen/"']) assert.ok(url[0].includes(l), `${sti}: ${l}`);
    // The anonymous counting knows both pages as «luringen» (rusj/kit/stat.js reads <html data-spill>).
    assert.match(readFileSync(join(WEB, sti.slice(1), "index.html"), "utf8"), /^<!doctype html>\n<html lang="(nb|da)" data-spill="luringen">/, `${sti}: <html data-spill>`);
  }
  // + the collection pages (rusj/samlinger/*.json), one page each.
  const samlinger = readdirSync(join(ROT, "rusj/samlinger")).filter((f) => f.endsWith(".json")).length;
  assert.equal(sider.length, spillIder.length + 4 + samlinger, "andre sider enn forsiden, spillene, /om/, /personvern/, /merker/ og samlingene – legg dem til i testen");
});

test("renamed games: the old address sends the visitor on, no script, not indexed, not in the sitemap", () => {
  for (const [gammel, ny] of Object.entries(OMDOPT)) {
    if (!spillIder.includes(ny)) continue;
    const html = videresend.get(gammel);
    assert.ok(html, `mangler /${gammel}/`);
    assert.match(html, new RegExp(`<meta http-equiv="refresh" content="0; url=/${ny}/">`), `/${gammel}/: sender ikke videre`);
    assert.match(html, new RegExp(`<link rel="canonical" href="${DOMENE}/${ny}/">`), `/${gammel}/: canonical`);
    assert.match(html, /<meta name="robots" content="noindex">/, `/${gammel}/: skal ikke indekseres`);
    assert.match(html, new RegExp(`<a href="/${ny}/">`), `/${gammel}/: mangler lenke`);
    assert.ok(!/<script/i.test(html), `/${gammel}/: har script`);
    assert.ok(!readFileSync(join(WEB, "sitemap.xml"), "utf8").includes(`/${gammel}/`), `/${gammel}/ står i sitemap.xml`);
  }
});

test("/admin/ sends the owner on to the statistics Worker: no script, not indexed, in no list", () => {
  const stat = statOpprinnelse();
  assert.ok(FASTE_STIER.includes("admin"), "no alias can take /admin/");
  if (!stat) return assert.ok(!existsSync(join(WEB, "admin")), "no /admin/ while the statistics are off");
  const kart = readFileSync(join(WEB, "sitemap.xml"), "utf8");
  const sw = readFileSync(join(WEB, "sw.js"), "utf8");
  for (const forran of ["", ...SPRAK.map((s) => s + "/")]) {
    const html = readFileSync(join(WEB, forran, "admin/index.html"), "utf8");
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0; url=${stat}/admin">`), `/${forran}admin/: sends on`);
    assert.ok(html.includes(`<a href="${stat}/admin" rel="noreferrer">`), `/${forran}admin/: a link too`);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.ok(!/<script/i.test(html), `/${forran}admin/: has a script`);
    assert.ok(!kart.includes(`/${forran}admin/`), `/${forran}admin/ is in sitemap.xml`);
    assert.ok(!sw.includes(`"/${forran}admin/`), `/${forran}admin/ is in the offline list`);
  }
});

test("/lab/baklengs/ is the owner's hidden microphone test: the games' CSP, not indexed, in no list, sends nothing", () => {
  assert.ok(FASTE_STIER.includes("lab"), "no alias can take /lab/");
  const html = readFileSync(join(WEB, "lab/baklengs/index.html"), "utf8");
  const js = readFileSync(join(WEB, "lab/baklengs/baklengs.js"), "utf8");
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self';/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<script src="\/lab\/baklengs\/baklengs\.js\?v=[\w-]+" defer><\/script>/);
  assert.ok(!/%CSP%|%SKRIPT%/.test(html), "a placeholder is left in the page");
  // The recording lives in the page's memory only: nothing that sends or stores.
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|document\.cookie/.test(js), "the test page sends or stores something");
  assert.ok(!readFileSync(join(WEB, "sitemap.xml"), "utf8").includes("/lab/"), "/lab/ is in sitemap.xml");
  assert.ok(!readFileSync(join(WEB, "sw.js"), "utf8").includes('"/lab/'), "/lab/ is in the offline list");
});

test("Kassetten keeps the recording in memory: its own script never sends or stores anything", () => {
  const js = readFileSync(join(ROT, "rusj/spill/kassetten/spill.js"), "utf8");
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|caches\.|document\.cookie|MediaRecorder|createObjectURL/.test(js), "Kassetten's script sends or stores something");
  assert.match(js, /getUserMedia/);
  // The sound is kept outside the saved state (S), so R.lagre() can never write it.
  assert.ok(!/S\.spill\.[\w.]*=\s*(buf|lyd|ren|raa)\b|sp\.[\w.]*=\s*(buf|lyd\.|ren|raa)\b/.test(js), "a recording is put in the saved state");
  const pv = readFileSync(join(WEB, "personvern/index.html"), "utf8");
  assert.match(pv, /id="pv-mikrofon"/);
});

test("the privacy page names the new kinds of anonymous counting in every edition", () => {
  if (!statOpprinnelse()) return;
  const sider = { "personvern/index.html": ["Også telles, som summer per dag:", "søkemotor", "mobil, et nettbrett eller en PC", "julekalenderen", "aldri adressen du kom fra"], "en/privacy/index.html": ["Also counted, as daily totals:", "search engine", "never the address you came from"], "da/privatliv/index.html": ["Desuden tælles, som summer pr. dag:", "søgemaskine", "aldrig adressen, du kom fra"] };
  for (const [fil, tekster] of Object.entries(sider)) {
    const html = readFileSync(join(WEB, fil), "utf8").replace(/&#39;/g, "'");
    for (const t of tekster) assert.ok(html.includes(t), `${fil}: ${t}`);
    assert.doesNotMatch(html, /noe om enheten din|anything about your device|noget om din enhed/, `${fil}: the old sentence is gone`);
  }
});

test("the privacy page's «Spill på nett» says what a move can carry in the games where the players write: short answers (several in one move in Flinkisen), claims (Løgnhalsen), a hint or a secret word (Ballongen) – and that the drawings in Kunstneren go through the room and are deleted with it", () => {
  const nb = readFileSync(join(WEB, "personvern/index.html"), "utf8");
  if (!/id="pv-spill-nett"/.test(nb)) return; // (only when the rooms are switched on)
  const sider = {
    "personvern/index.html": ["I spillene der dere skriver selv, kan et trekk også være korte svar, påstander, et hint eller et hemmelig ord som de andre skal gjette (høyst 60 tegn hver) – det havner på mobilene til de andre i rommet, så skriv ikke noe privat. I Kunstneren og Hviskeleken går tegningene dere lager, gjennom rommet til de andre mobilene, og de slettes sammen med rommet, senest et døgn etter siste aktivitet.", "ingen konto, ingen chat og ingen fritekst utenom kallenavnet og de korte svarene, påstandene, hintene og de hemmelige ordene i spillene der dere skriver selv, og vi logger ikke IP-adressen din."],
    "en/privacy/index.html": ["a move can also be short answers, statements, a clue or a secret word for the others to guess (at most 60 characters each) – it ends up on the phones of the others in the room, so don't write anything private. In Doodler and Pass the Picture, the drawings you make go through the room to the other phones, and they are deleted with the room, no later than a day after the last activity.", "no free text apart from the nickname and the short answers, statements, clues and secret words in the games where you write your own, and we don't log your IP address."],
    "da/privatliv/index.html": ["kan et træk også være korte svar, påstande, et hint eller et hemmeligt ord, som de andre skal gætte (højst 60 tegn hver) – det ender på mobilerne hos de andre i rummet, så skriv ikke noget privat. I Kunstneren og Hviskelegen går de tegninger, I laver, gennem rummet til de andre mobiler, og de slettes sammen med rummet, senest et døgn efter sidste aktivitet.", "ingen fritekst ud over kaldenavnet og de korte svar, påstande, hint og hemmelige ord i de spil, hvor I selv skriver, og vi logger ikke din IP-adresse."],
  };
  for (const [fil, tekster] of Object.entries(sider)) {
    const html = tekst(readFileSync(join(WEB, fil), "utf8"));
    for (const t of tekster) assert.ok(html.includes(t), `${fil}: ${t}`);
    assert.doesNotMatch(html, /korte svar eller et hint|de korte svarene og hintene|short answers or a clue|short answers and clues|de korte svar og hint|være et kort svar,|be a short answer,|korte svar, et hint|short answers, a clue/, `${fil}: the old sentence is gone`);
  }
});

test("every page has its own title of a sensible length, search phrase before « | rusj»", () => {
  const sett = new Map();
  for (const s of sider) {
    assert.ok(s.tittel, `${s.sti}: mangler <title>`);
    assert.ok(s.tittel.length >= 25 && s.tittel.length <= TITTEL_MAKS, `${s.sti}: tittelen er ${s.tittel.length} tegn («${s.tittel}»)`);
    assert.ok(s.sti === "/" ? s.tittel.startsWith("rusj – ") : s.tittel.endsWith(" | rusj"), `${s.sti}: «${s.tittel}» slutter ikke på « | rusj»`);
    assert.ok(!sett.has(s.tittel), `${s.sti} og ${sett.get(s.tittel)} har samme tittel`);
    sett.set(s.tittel, s.sti);
  }
});

test("every page has its own description within the length limits", () => {
  const [min, maks] = BESKRIVELSE_GRENSER;
  const sett = new Map();
  for (const s of sider) {
    assert.ok(s.beskrivelse, `${s.sti}: mangler beskrivelse`);
    assert.ok(s.beskrivelse.length >= min && s.beskrivelse.length <= maks, `${s.sti}: beskrivelsen er ${s.beskrivelse.length} tegn (${min}–${maks})`);
    assert.ok(!sett.has(s.beskrivelse), `${s.sti} og ${sett.get(s.beskrivelse)} har samme beskrivelse`);
    sett.set(s.beskrivelse, s.sti);
  }
});

test("every page names its own address, may be indexed, and has complete link-preview tags", () => {
  for (const s of sider) {
    const url = DOMENE + s.sti;
    assert.equal(s.kanonisk, url, `${s.sti}: canonical`);
    assert.equal(s.robots, "max-image-preview:large", `${s.sti}: robots`);
    assert.equal(s.og["og:url"], url, `${s.sti}: og:url`);
    assert.equal(s.og["og:description"], s.beskrivelse, `${s.sti}: og:description følger ikke beskrivelsen`);
    assert.ok(s.og["og:title"] && s.og["og:title"].length >= 5 && s.og["og:title"].length <= 70, `${s.sti}: og:title «${s.og["og:title"]}»`);
    assert.equal(s.og["og:type"], "website", `${s.sti}: og:type`);
    assert.equal(s.og["og:site_name"], "rusj", `${s.sti}: og:site_name`);
    assert.equal(s.og["og:locale"], "nb_NO", `${s.sti}: og:locale`);
    const bilde = s.og["og:image"];
    assert.ok(bilde && bilde.startsWith(DOMENE + "/") && !bilde.includes("?"), `${s.sti}: og:image «${bilde}»`);
    assert.ok(existsSync(join(WEB, bilde.slice(DOMENE.length))), `${s.sti}: delingsbildet ${bilde} finnes ikke i bygget`);
    assert.equal(s.og["og:image:width"], "1200", `${s.sti}: og:image:width`);
    assert.equal(s.og["og:image:height"], "630", `${s.sti}: og:image:height`);
    assert.ok(s.og["og:image:alt"], `${s.sti}: mangler og:image:alt`);
    assert.equal(s.og["twitter:card"], "summary_large_image", `${s.sti}: twitter:card`);
    assert.match(s.html, /<html lang="nb"/, `${s.sti}: lang`);
  }
});

test("link previews of the games say what the game is before the mascot's name; 18+ is marked", () => {
  const seo = lesSeo(ROT);
  for (const id of spillIder) {
    const s = sider.find((x) => x.sti === `/${id}/`);
    const e = seo.spill[id];
    // A new game still being built keeps its SEO text in rusj/spill/<id>/seo.json until it is merged.
    if (!e && existsSync(join(ROT, "rusj/spill", id, "seo.json"))) continue;
    assert.ok(e, `${id}: mangler i rusj/seo.json`);
    assert.equal(s.tittel, `${e.tittel} | rusj`, `${id}: tittelen kommer ikke fra rusj/seo.json`);
    assert.equal(s.beskrivelse, e.beskrivelse, `${id}: beskrivelsen kommer ikke fra rusj/seo.json`);
    assert.ok(s.og["og:title"].startsWith(e.frase), `${id}: og:title «${s.og["og:title"]}» begynner ikke med «${e.frase}»`);
    if (/"suggestedMinAge":18/.test(s.jsonld[0])) assert.ok(s.tittel.includes("(18+)") && s.og["og:title"].includes("(18+)"), `${id}: 18+ står ikke i tittel og og:title`);
  }
});

test("no other company's game brand in titles, descriptions, previews or structured data", () => {
  for (const s of sider) {
    const synlig = { tittel: s.tittel, beskrivelse: s.beskrivelse, "og:title": s.og["og:title"], "og:image:alt": s.og["og:image:alt"], "strukturerte data": s.jsonld.join(" ").replace(/\\u003c/g, "<") };
    for (const [hva, verdi] of Object.entries(synlig)) assert.equal(merkeI(verdi), null, `${s.sti}: «${merkeI(verdi)}» i ${hva}`);
  }
});

// The front page's game list (felles/spilliste*.js): every game of the edition, 18+ ones too.
const spillliste = (fil) => {
  const t = readFileSync(join(WEB, fil), "utf8");
  return JSON.parse(t.slice(t.indexOf("=") + 1, t.indexOf(";\nwindow.RUSJ_TAGGSOK")));
};
// «Alle spill A–Å»: [id, letter, the first of its letter?, href, link name, the tile's markup].
const aaListe = (html) => [...html.matchAll(/<li data-id="([a-z0-9]+)" data-b="([^"]+)"( class="forste")?><a class="spillflis" href="([^"]+)" style="[^"]*" aria-label="([^"]+)">([\s\S]*?)<\/a><\/li>/g)].map((m) => ({ id: m[1], b: m[2], forste: !!m[3], href: m[4], navn: tekst(m[5]), html: m[6] }));

test("the front page: the words people search for – and not «festspill» (an arts festival)", () => {
  const f = sider.find((s) => s.sti === "/");
  assert.match(f.tittel, /^rusj – gratis spill og selskapsleker på norsk$/);
  for (const ord of ["selskapsleker", "quiz", "drikkeleker (18+)", "kabal", "sudoku", "yatzy", "dagens ord", "Ingen app", "ingen konto", "ingen reklame"]) assert.ok(f.beskrivelse.includes(ord), `beskrivelsen mangler «${ord}»`);
  assert.ok(f.beskrivelse.startsWith(`${spillIder.length} gratis spill`), `beskrivelsen teller ikke spillene («${f.beskrivelse.slice(0, 30)}…»)`);
  // «Hva skal vi spille?» with the page's title for search engines in it, and the line under it.
  assert.match(f.html, /<h1 id="spill" tabindex="-1"><span class="vh">rusj – gratis spill og selskapsleker på norsk\. <\/span>Hva skal vi spille\?<\/h1>/);
  assert.match(f.html, new RegExp(`<p class="start-linje"><b>${spillIder.length}</b> gratis spill · ingen konto · ingen reklame</p>`));
  assert.match(f.html, /<p class="slik-slagord">Spill for hele gjengen\. <em>Rett i nettleseren\.<\/em><\/p>/);
  assert.doesNotMatch(f.html, /festspill/i, "ordet «festspill» står fortsatt på forsiden");
  assert.doesNotMatch(readFileSync(join(WEB, "manifest.webmanifest"), "utf8"), /festspill/i, "ordet «festspill» står fortsatt i manifestet");
  assert.match(f.html, /<a href="\/om\/">Om rusj<\/a><a href="\/personvern\/">Personvern<\/a>/, "bunnteksten lenker ikke til /om/ og /personvern/");
  // Every game a visitor may see is linked; a drinking game only behind the 18+ door (portal.js).
  const atten = new Set(spillliste("felles/spilliste.js").filter((g) => g.alder18).map((g) => g.id));
  assert.ok(atten.size >= 1, "fant ingen 18+-spill i spillista");
  for (const id of spillIder) assert.equal(f.html.includes(`href="/${id}/"`), !atten.has(id), atten.has(id) ? `forsiden lenker til 18+-spillet /${id}/ før aldersdøra` : `forsiden lenker ikke til /${id}/`);
});

test("«Alle spill A–Å»: every game as a plain link in every edition, sorted, with its name, what it is and its facts – no 18+ game before the door", () => {
  for (const [sti, liste, lokale, ord] of [
    ["index.html", "felles/spilliste.js", "nb", { tittel: "Alle spill A–Å", hopp: "Hopp til alle spill A–Å", fakta: /(spiller|spillere), (én mobil|hver sin mobil|én eller flere mobiler), \d+( til \d+)? minutter/ }],
    ["en/index.html", "felles/spilliste.en.js", "en-GB", { tittel: "All games A–Z", hopp: "Skip to all games A–Z", fakta: /players?, (one phone|a phone each|one or more phones), \d+( to \d+)? minutes?/ }],
    ["da/index.html", "felles/spilliste.da.js", "da-DK", { tittel: "Alle spil A–Å", hopp: "Spring til alle spil A–Å", fakta: /spillere?, [^,]+, \d+( til \d+)? minutter/ }],
  ]) {
    const html = readFileSync(join(WEB, sti), "utf8");
    const spill = spillliste(liste);
    const vanlige = spill.filter((g) => !g.alder18);
    const aa = aaListe(html);
    assert.deepEqual(aa.map((x) => x.id).sort(), vanlige.map((g) => g.id).sort(), `${sti}: A–Å-lista har ikke de samme spillene som spillista (uten 18+)`);
    const navn = new Map(spill.map((g) => [g.id, g]));
    const sortert = aa.map((x) => navn.get(x.id).navn);
    assert.deepEqual(sortert, sortert.slice().sort((a, b) => a.localeCompare(b, lokale)), `${sti}: A–Å-lista er ikke sortert`);
    let forrige = "";
    for (const x of aa) {
      const g = navn.get(x.id);
      assert.equal(x.href, g.url || `/${g.id}/`, `${sti}: ${x.id} lenker til ${x.href}`);
      assert.ok(x.navn.startsWith(`${g.navn}: ${g.undertittel}. `) && ord.fakta.test(x.navn), `${sti}: lenkenavnet til ${x.id} sier ikke fakta («${x.navn}»)`);
      assert.match(x.html, new RegExp(`<img src="${(g.fig || "").replace(/[?.]/g, "\\$&")}" alt="" loading="lazy" decoding="async">`), `${sti}: ${x.id} mangler figuren som eget bilde (loading=lazy)`);
      assert.match(x.html, new RegExp(`<span class="spillflis-navn">${g.navn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</span>`), `${sti}: ${x.id} viser ikke navnet`);
      // What the game is, right under the mascot's name: «Terninga» alone does not say Yatzy.
      assert.equal(tekst((/<span class="spillflis-sjanger">([^<]*)<\/span>/.exec(x.html) || [])[1] || ""), g.undertittel, `${sti}: ${x.id} viser ikke sjangeren («${g.undertittel}»)`);
      // (the facts of a row are added by portal.js when the list is filtered: the page stays small)
      assert.ok(!x.html.includes("spillflis-fakta"), `${sti}: ${x.id} har fakta skrevet inn i siden`);
      assert.equal(x.forste, x.b !== forrige, `${sti}: ${x.id} skal${x.b !== forrige ? "" : " ikke"} bære bokstaven ${x.b}`);
      forrige = x.b;
      // «Mot mobilen» and «På nett» come from the games (spill.json / rusj/seo.json), never guessed.
      assert.equal(/kan spilles mot mobilen|can be played against the phone|mod mobilen/.test(x.navn), !!g.motMobilen, `${sti}: ${x.id} og «mot mobilen»`);
      assert.equal(x.html.includes('class="nett-merke"'), !!g.nett, `${sti}: ${x.id} og merket «På nett»`);
    }
    // No drinking game in the page before the door: no link, no name, no picture, no structured data.
    const kropp = html.slice(html.indexOf("<body"));
    for (const g of spill.filter((x) => x.alder18)) {
      assert.ok(!kropp.includes(`href="${g.url || `/${g.id}/`}"`) && !kropp.includes(`>${g.navn}<`) && !kropp.includes(g.fig), `${sti}: 18+-spillet ${g.id} står i siden før aldersdøra`);
      assert.ok(!html.includes(`"url":"https://rusj.no${g.url || `/${g.id}/`}"`), `${sti}: 18+-spillet ${g.id} står i de strukturerte dataene`);
    }
    assert.match(html, /<li class="dor-celle" id="dor-celle"><button type="button" class="dor" data-atten>/, `${sti}: døra til drikkespillene mangler`);
    // The heading, and the skip link to it first in the page.
    assert.ok(html.includes(`<h2 id="alle-t" tabindex="-1">${ord.tittel}</h2>`), `${sti}: overskriften «${ord.tittel}» mangler`);
    assert.ok(kropp.startsWith(`<body class="portal forside">\n<a class="hopp" href="#alle">${ord.hopp}</a>`), `${sti}: hopp-lenken står ikke først`);
  }
  // The scripts of the page, in order (stat.js first on every page when anonymous statistics are on).
  const f = sider.find((s) => s.sti === "/");
  const skript = [...f.html.matchAll(/<script defer src="\/felles\/([a-z]+)\.js\?v=[a-z0-9]+"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(skript.filter((s) => s !== "stat"), ["tekst", "spilliste", "daglig", "finner", "sok", "portal"]);
  // The small script that shows the season row: a plain tag directly after the row (not deferred,
  // and not in the head), so the row is decided before anything below it is read – in every browser.
  assert.match(f.html, /<\/section>\n    <script src="\/felles\/sesong\.js\?v=[a-z0-9]+"><\/script>\n/, "sesong.js står ikke rett etter sesongraden");
  assert.equal((f.html.match(/sesong\.js/g) || []).length, 2, "sesong.js: én gang i <head> (hentes tidlig) og én gang etter raden");
  assert.match(f.html.slice(0, f.html.indexOf("<body")), /<link rel="preload" as="script" href="\/felles\/sesong\.js\?v=[a-z0-9]+">/);
  assert.ok(f.html.lastIndexOf("sesong.js") > f.html.indexOf("data-sesong=") && f.html.lastIndexOf("sesong.js") < f.html.indexOf('id="rommene"'), "sesong.js står ikke mellom raden og rommene");
  assert.ok(!f.html.includes('blocking="render"'));
  assert.equal(readFileSync(join(WEB, "felles/sesong.js"), "utf8"), readFileSync(join(ROT, "rusj/portal/sesong.js"), "utf8"));
  assert.equal(readFileSync(join(WEB, "felles/finner.js"), "utf8"), readFileSync(join(ROT, "rusj/portal/finner.js"), "utf8"));
  assert.equal(readFileSync(join(WEB, "felles/sok.js"), "utf8"), readFileSync(join(ROT, "rusj/portal/sok.js"), "utf8"));
  // «Mot mobilen» in rusj/seo.json reaches the list.
  const seo = lesSeo(ROT);
  const liste = spillliste("felles/spilliste.js");
  for (const g of liste) if ((seo.spill[g.id] || {}).motMobilen) assert.ok(g.motMobilen, `${g.id}: motMobilen i rusj/seo.json kom ikke med i spillista`);
});

test("«På nett»: the sentence says it, and the game list carries the field only when spill.json does", async () => {
  const { faktaLest } = await import("../scripts/rusj.mjs");
  const spill = { spillere: [2, 8], minutter: [5, 15], mobiler: "hver", tagger: ["fest"] };
  assert.equal(faktaLest({ ...spill, nett: true }, false), "2 til 8 spillere, hver sin mobil, 5 til 15 minutter, kan spilles på nett");
  assert.equal(faktaLest(spill, false), "2 til 8 spillere, hver sin mobil, 5 til 15 minutter");
  const ekte = new Map(readdirSync(join(ROT, "rusj/spill")).filter((id) => existsSync(join(ROT, "rusj/spill", id, "spill.json"))).map((id) => [id, JSON.parse(readFileSync(join(ROT, "rusj/spill", id, "spill.json"), "utf8"))]));
  for (const g of spillliste("felles/spilliste.js")) if (ekte.has(g.id)) assert.equal(!!g.nett, ekte.get(g.id).nett === true, `${g.id}: «nett» i spillista`);
});

test("the first screen: «Hjelp oss å velge» first, the shortcuts, rooms with their counts («På nett» too), and the mascots that are drawn at once", async () => {
  const F = (await import("node:module")).createRequire(import.meta.url)(join(ROT, "rusj/portal/finner.js"));
  for (const [sti, liste, hurtig, rom] of [
    ["index.html", "felles/spilliste.js", ["Hjelp oss å velge", "Med barna", "Vorspiel", "Alene på bussen", "To stykker", "Stor gjeng", "5 minutter"], ["Dagens", "Fest", "Familie", "Barn", "Alene", "På nett", "Klassikere", "Kort", "Ord og quiz", "Arkade"]],
    ["en/index.html", "felles/spilliste.en.js", ["Help us choose", "With the kids", "Pre-drinks", "Alone on the bus", "Just the two of us", "Big crew", "5 minutes"], ["Daily", "Party", "Family", "Kids", "Solo", "Online", "Classics", "Cards", "Words and quizzes", "Arcade"]],
    ["da/index.html", "felles/spilliste.da.js", ["Hjælp os med at vælge", "Med børnene", "Forfest", "Alene i bussen", "Bare os to", "Stor bande", "5 minutter"], ["Dagens", "Fest", "Familie", "Børn", "Alene", "Online", "Klassikere", "Kort", "Ord og quiz", "Arkade"]],
  ]) {
    const html = readFileSync(join(WEB, sti), "utf8");
    const spill = spillliste(liste).filter((g) => !g.alder18);
    const brikker = [...html.matchAll(/<button type="button" class="brikke hurtig-brikke[^"]*"[^>]*><span aria-hidden="true">[^<]+<\/span> ([^<]+)<\/button>/g)].map((m) => tekst(m[1]));
    assert.deepEqual(brikker, hurtig, `${sti}: snarveiene`);
    // The three questions are one tap from the first screen: their button is the first chip.
    assert.match(html, /<div class="hurtig" role="group" aria-label="[^"]+" id="hurtig">\s*<button type="button" class="brikke hurtig-brikke flere" id="flere" aria-expanded="false" aria-controls="finner">/, `${sti}: «Hjelp oss å velge» står ikke først`);
    const rommene = [...html.matchAll(/<button type="button" class="rom" data-rom="([a-z]+)"[^>]*><span class="rom-navn">([^<]+)<\/span><span class="rom-antall" aria-hidden="true">(\d+)<\/span><span class="rom-gjeng" aria-hidden="true">((?:<svg[\s\S]*?<\/svg>){2})<\/span>/g)];
    assert.deepEqual(rommene.map((m) => tekst(m[2])), rom, `${sti}: rommene`);
    for (const [, id, , n] of rommene) assert.equal(Number(n), spill.filter((g) => F.iRom(g, id)).length, `${sti}: antallet i rommet ${id}`);
    // «På nett» holds the games that can be played online, each on their own phone.
    const nett = rommene.find((m) => m[1] === "nett");
    assert.ok(nett && Number(nett[3]) === spill.filter((g) => g.nett).length && Number(nett[3]) >= 30, `${sti}: rommet «På nett» har ${nett && nett[3]} spill`);
    assert.match(html, /<button type="button" class="rom rom-laast" data-rom="voksen"[^>]*><span class="rom-las" aria-hidden="true">18\+<\/span>/, `${sti}: 18+-døra blant rommene`);
    // Inline only on the first screen (the rooms' and «Mest spilt nå»'s mascots); the rest are pictures.
    const kropp = html.slice(html.indexOf("<body"));
    const inline = (kropp.match(/<svg class="figur /g) || []).length;
    assert.ok(inline >= 20 && inline <= 25, `${sti}: ${inline} figurer tegnet inn i siden (ventet rommene og «Mest spilt nå»)`);
    assert.ok(!kropp.slice(kropp.indexOf('id="alle"')).includes('<svg class="figur '), `${sti}: figurer tegnet inn i A–Å-lista`);
  }
  // Each picture is the mascot alone, a file of its own.
  const fig = readFileSync(join(WEB, "ordugla/figur.svg"), "utf8");
  assert.match(fig, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[-\d. ]+">/);
  assert.doesNotMatch(fig, /<script|<style|<svg class=/);
  assert.notEqual(readFileSync(join(WEB, "en/word-owl/figur.svg"), "utf8"), fig, "Ordugla har engelske ord i den engelske figuren");
});

test("the «arkade» tag: the arcade games carry it, it has a name in every edition, and the Arcade room holds them", async () => {
  const { TAGGER } = await import("../scripts/rusj.mjs");
  assert.equal(TAGGER.arkade, "Arkade");
  const ARKADE = ["blokka", "bobla", "dobleren", "ekornet", "maneten", "murbrekkeren", "planeten", "slangen"];
  const merket = readdirSync(join(ROT, "rusj/spill")).filter((id) => existsSync(join(ROT, "rusj/spill", id, "spill.json")) && JSON.parse(readFileSync(join(ROT, "rusj/spill", id, "spill.json"), "utf8")).tagger.includes("arkade"));
  assert.deepEqual(merket.sort(), ARKADE);
  for (const [fil, ord] of [["rusj/kit/tekst.en.json", "Arcade"], ["rusj/kit/tekst.da.json", "Arkade"]]) assert.equal(JSON.parse(readFileSync(join(ROT, fil), "utf8")).Arkade, ord);
  for (const [sti, liste, navn] of [["index.html", "felles/spilliste.js", "Arkade"], ["en/index.html", "felles/spilliste.en.js", "Arcade"], ["da/index.html", "felles/spilliste.da.js", "Arkade"]]) {
    const html = readFileSync(join(WEB, sti), "utf8");
    assert.match(html, new RegExp(`data-rom="arkade"[^>]*aria-label="${navn}: ${ARKADE.length} [^"]+"><span class="rom-navn">${navn}</span><span class="rom-antall" aria-hidden="true">${ARKADE.length}</span>`), `${sti}: rommet ${navn}`);
    const t = readFileSync(join(WEB, liste), "utf8");
    const taggsok = JSON.parse(t.slice(t.indexOf("window.RUSJ_TAGGSOK=") + "window.RUSJ_TAGGSOK=".length, t.lastIndexOf(";")));
    assert.ok(taggsok.arkade.length >= 3 && taggsok.arkade[0] === navn, `${sti}: søkeordene for arkade`);
  }
});

test("the 404 page is not indexed and has no address of its own", () => {
  const s = lesSide("/404.html", join(WEB, "404.html"));
  assert.equal(s.robots, "noindex");
  assert.equal(s.kanonisk, null, "404-siden har canonical");
  assert.equal(s.og["og:url"], undefined, "404-siden har og:url");
  assert.ok(s.tittel && s.beskrivelse);
});

test("the 404 page speaks every edition's language: the host serves the one file under /en/ and /da/ too", () => {
  const html = readFileSync(join(WEB, "404.html"), "utf8");
  const deler = [...html.matchAll(/<section class="borte-tekst" data-borte="(\w+)" data-tittel="([^"]+)" lang="(\w+)">([\s\S]*?)<\/section>/g)];
  assert.deepEqual(deler.map((m) => m[1]), ["nb", "en", "da"], "404-siden: en del per språk, norsk først");
  const forside = { nb: "/", en: "/en/", da: "/da/" };
  for (const [, sprak, tittel, lang, innhold] of deler) {
    assert.equal(lang, sprak);
    assert.match(tittel, / \| rusj$/);
    assert.match(innhold, /<h1>[^<]+<\/h1>/, `404-siden (${sprak}): mangler overskrift`);
    assert.ok(innhold.includes(`<a class="knapp" href="${forside[sprak]}">`), `404-siden (${sprak}): knappen går ikke til forsiden i utgaven`);
    assert.ok(innhold.includes(`<b lang="${sprak}" aria-current="page">`), `404-siden (${sprak}): språkvalget peker ikke på riktig språk`);
  }
  // The English and Danish parts are not left in Norwegian.
  assert.notEqual(deler[1][4].match(/<h1>([^<]+)</)[1], deler[0][4].match(/<h1>([^<]+)</)[1]);
  assert.notEqual(deler[2][4].match(/<h1>([^<]+)</)[1], deler[0][4].match(/<h1>([^<]+)</)[1]);
  // The script that picks the part for the address: /en/… and /da/…, else Norwegian.
  assert.match(html, /<script defer src="\/felles\/borte\.js\?v=\w+"><\/script>/);
  const kilde = readFileSync(join(WEB, "felles/borte.js"), "utf8");
  const kjor = (sti) => {
    const el = deler.map((m) => ({ sprak: m[1], tittel: m[2], hidden: false, getAttribute(n) { return n === "data-borte" ? this.sprak : n === "data-tittel" ? this.tittel : null; } }));
    const document = { querySelectorAll: () => el, documentElement: { lang: "nb" }, title: "" };
    new Function("document", "location", kilde)(document, { pathname: sti });
    return { synlig: el.filter((e) => !e.hidden).map((e) => e.sprak), lang: document.documentElement.lang, tittel: document.title };
  };
  assert.deepEqual(kjor("/finnes-ikke/"), { synlig: ["nb"], lang: "nb", tittel: deler[0][2] });
  assert.deepEqual(kjor("/en/nope/"), { synlig: ["en"], lang: "en", tittel: deler[1][2] });
  assert.deepEqual(kjor("/da/findes-ikke/"), { synlig: ["da"], lang: "da", tittel: deler[2][2] });
  assert.deepEqual(kjor("/england/"), { synlig: ["nb"], lang: "nb", tittel: deler[0][2] });
});

test("sitemap.xml lists every page once, with the date it last changed; robots.txt points to it", () => {
  const xml = readFileSync(join(WEB, "sitemap.xml"), "utf8");
  // (the same page in the other editions follows as <xhtml:link>s: test/sprak.test.mjs)
  const alle = [...xml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>(?:<xhtml:link [^>]+\/>)*<\/url>/g)].map((m) => ({ loc: m[1], dato: m[2] }));
  assert.equal(alle.length, (xml.match(/<url>/g) || []).length, "en <url> i sitemap.xml mangler <loc> eller <lastmod>");
  const rader = alle.filter((r) => !SPRAK.some((s) => r.loc.startsWith(`${DOMENE}/${s}/`)));
  assert.deepEqual(rader.map((r) => r.loc).sort(), sider.map((s) => DOMENE + s.sti).sort());
  assert.equal(rader[0].loc, DOMENE + "/", "forsiden står ikke først");
  const iMorgen = new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);
  for (const r of rader) {
    assert.match(r.dato, /^20\d\d-\d\d-\d\d$/, `${r.loc}: lastmod «${r.dato}»`);
    assert.ok(!Number.isNaN(Date.parse(r.dato)) && r.dato <= iMorgen, `${r.loc}: lastmod ${r.dato} er ikke en dato til og med i dag`);
  }
  assert.ok(!xml.includes("404"), "404-siden står i sitemap.xml");
  const robots = readFileSync(join(WEB, "robots.txt"), "utf8");
  assert.match(robots, /^User-agent: \*\nAllow: \/\nSitemap: https:\/\/rusj\.no\/sitemap\.xml\n$/);
  assert.doesNotMatch(robots, /Disallow/);
});

test("structured data parses and agrees with the page: the front page lists the games, each game describes itself", () => {
  const graf = (s) => {
    assert.equal(s.jsonld.length, 1, `${s.sti}: ${s.jsonld.length} blokker med strukturerte data`);
    assert.ok(!s.jsonld[0].includes("<"), `${s.sti}: «<» i strukturerte data er ikke skrevet som \\u003c`);
    const j = JSON.parse(s.jsonld[0]);
    assert.equal(j["@context"], "https://schema.org");
    return j["@graph"];
  };
  const forside = graf(sider.find((s) => s.sti === "/"));
  const nettsted = forside.find((n) => n["@type"] === "WebSite");
  assert.equal(nettsted.url, DOMENE + "/");
  assert.equal(nettsted.inLanguage, "nb");
  assert.ok(forside.some((n) => n["@id"] === nettsted.publisher["@id"]), "utgiveren WebSite viser til, mangler");
  // The list says what the page shows: every game but the drinking games (behind the 18+ door).
  const liste = forside.find((n) => n["@type"] === "ItemList");
  const atten = new Set(spillliste("felles/spilliste.js").filter((g) => g.alder18).map((g) => g.id));
  const vanlige = spillIder.filter((id) => !atten.has(id));
  assert.equal(liste.numberOfItems, vanlige.length);
  assert.deepEqual(liste.itemListElement.map((e) => e.url).sort(), vanlige.map((id) => `${DOMENE}/${id}/`).sort());
  assert.deepEqual(liste.itemListElement.map((e) => e.position), liste.itemListElement.map((_, i) => i + 1));

  for (const id of spillIder) {
    const s = sider.find((x) => x.sti === `/${id}/`);
    const g = graf(s);
    const spill = g.find((n) => n["@type"] === "VideoGame" || n["@type"] === "WebApplication");
    assert.ok(spill, `${id}: verken VideoGame eller WebApplication`);
    assert.equal(spill.url, s.kanonisk, `${id}: url`);
    assert.equal(spill.description, s.beskrivelse, `${id}: description følger ikke beskrivelsen`);
    assert.ok(spill.name && spill.alternateName, `${id}: mangler navn`);
    assert.equal(spill.image, s.og["og:image"], `${id}: image følger ikke og:image`);
    assert.equal(spill.isAccessibleForFree, true);
    assert.deepEqual(spill.offers, { "@type": "Offer", price: "0", priceCurrency: "NOK" });
    assert.ok(g.some((n) => n["@id"] === spill.publisher["@id"]), `${id}: utgiveren mangler`);
    if (spill["@type"] === "VideoGame") {
      const { minValue, maxValue } = spill.numberOfPlayers;
      assert.ok(Number.isInteger(minValue) && Number.isInteger(maxValue) && minValue >= 1 && maxValue >= minValue, `${id}: numberOfPlayers`);
      assert.ok(spill.playMode, `${id}: playMode`);
    }
    const sti = g.find((n) => n["@type"] === "BreadcrumbList").itemListElement;
    assert.equal(sti[0].item, DOMENE + "/", `${id}: brødsmulestien begynner ikke på forsiden`);
    assert.equal(sti.at(-1).item, s.kanonisk, `${id}: brødsmulestien ender ikke på siden`);
  }
});

test("the pages about rusj: the delete button and what the privacy page must say; a contact line", () => {
  const pv = sider.find((s) => s.sti === "/personvern/").html;
  assert.match(pv, /<button type="button" class="knapp rod" id="slett-alt">Slett alt rusj har lagret på denne enheten<\/button>/);
  assert.match(pv, /<script defer src="\/felles\/sider\.js\?v=[a-z0-9]+"><\/script>/);
  for (const ord of ["localStorage", "informasjonskapsler", "GitHub Pages", "IP-adressen", "utenfor EU/EØS", "uten nett", "Ingen konto", "sporing", "reklame"]) assert.ok(pv.includes(ord), `personvernsiden mangler «${ord}»`);
  const om = sider.find((s) => s.sti === "/om/").html;
  // The contact line is only printed once the owner has set a real address; never a placeholder.
  if (/Kontakt:/.test(om)) assert.match(om, /Kontakt: <a href="mailto:[^"@]+@[^"]+">/);
  assert.doesNotMatch(om + pv, /hei@rusj\.no/, "plassholder-adressen skal ikke publiseres");
  assert.match(om, /alkoholfritt teller like mye/, "Om-siden mangler avsnittet om måtehold");
  // The script that deletes: the two prefixes, the caches and the service worker.
  const js = readFileSync(join(WEB, "felles/sider.js"), "utf8");
  for (const bit of ['startsWith("rusj.")', 'startsWith("luringen.")', "caches.delete", "unregister()"]) assert.ok(js.includes(bit), `sider.js mangler ${bit}`);
});

test("favicon.ico is an icon file with a PNG inside", () => {
  const ico = readFileSync(join(WEB, "favicon.ico"));
  assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, 1, 0], "ikke et ICO-hode med ett bilde");
  assert.equal(ico.readUInt32LE(18), 22, "bildet begynner ikke rett etter hodet");
  assert.equal(ico.readUInt32LE(14), ico.length - 22, "lengden i hodet stemmer ikke");
  assert.deepEqual([...ico.subarray(22, 30)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "ikke en PNG inni");
});

test("rusj/seo.json is checked when it is read: length, duplicates and brand names stop the build", () => {
  const rot = mkdtempSync(join(tmpdir(), "rusj-seo-"));
  mkdirSync(join(rot, "rusj"));
  const god = { tittel: "Sudoku gratis – dagens sudoku, uten reklame", frase: "Sudoku", beskrivelse: "Gratis sudoku på norsk uten reklame: nye brett i fire nivåer, alltid med bare én løsning. Dagens sudoku for hele landet." };
  const les = (spill) => {
    writeFileSync(join(rot, "rusj/seo.json"), JSON.stringify({ forside: {}, spill }));
    return lesSeo(rot);
  };
  try {
    assert.doesNotThrow(() => les({ a: god }));
    assert.throws(() => les({ a: { ...god, tittel: "x".repeat(TITTEL_MAKS) } }), /tittelen er/);
    assert.throws(() => les({ a: { ...god, beskrivelse: "For kort." } }), /beskrivelsen er/);
    assert.throws(() => les({ a: god, b: { ...god, beskrivelse: god.beskrivelse + " Og litt til." } }), /samme tittel/);
    assert.throws(() => les({ a: god, b: { ...god, tittel: "Sudoku på nett – fire nivåer og dagens brett" } }), /samme beskrivelse/);
    assert.throws(() => les({ a: { ...god, tittel: "Forklar ordet – som Alias, bare gratis" } }), /merkevare/);
    assert.throws(() => les({ a: { ...god, frase: undefined } }), /mangler "frase"/);
    // A brand as a hidden search word is fine: that is the one place it belongs.
    assert.doesNotThrow(() => les({ a: { ...god, sok: ["alias"] } }));
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});

// ---------- «Slik spiller dere …» under every game page (scripts/om-spillet.mjs) ----------

const omBlokk = (html) => {
  const fra = html.indexOf('<section class="om-spillet"');
  return fra < 0 ? null : html.slice(fra, html.indexOf("</section>", fra) + "</section>".length);
};
const synligTekst = (html) => tekst(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const atten = (id) => id !== "luringen" && /"alder18":true/.test(readFileSync(join(WEB, id, "data.js"), "utf8").split("\n")[0]);

test("word-bank games load their own edition's bank (felles/ord.js, ord.en.js, ord.da.js), never another's", () => {
  const ordbank = readdirSync(join(ROT, "rusj/spill"))
    .filter((id) => existsSync(join(ROT, "rusj/spill", id, "spill.json")))
    .map((id) => JSON.parse(readFileSync(join(ROT, "rusj/spill", id, "spill.json"), "utf8")))
    .filter((m) => m.ordbank);
  assert.ok(ordbank.length >= 5);
  const banker = (html) => [...html.matchAll(/src="\/felles\/(ord(?:\.[a-z]+)?\.js)\?/g)].map((m) => m[1]);
  let andre = 0;
  for (const m of ordbank) {
    assert.deepEqual(banker(readFileSync(join(WEB, m.id, "index.html"), "utf8")), ["ord.js"], m.id);
    for (const s of SPRAK) {
      const fil = m.i18n && m.i18n[s] && join(WEB, s, m.i18n[s].slug, "index.html");
      if (!fil || !existsSync(fil)) continue;
      assert.deepEqual(banker(readFileSync(fil, "utf8")), [`ord.${s}.js`], `${s}/${m.i18n[s].slug}`);
      andre++;
    }
  }
  assert.ok(andre >= 2, "ingen ordbankspill publisert i en/da");
  for (const s of SPRAK) {
    const kode = readFileSync(join(WEB, `felles/ord.${s}.js`), "utf8");
    const bank = JSON.parse(kode.slice("window.RUSJ_ORD=".length, -1));
    assert.equal(bank.kategorier.length, 32, s);
    assert.ok(Number.isInteger(bank.hash), s);
  }
});

test("every game page has a readable «Slik spiller dere» block after the app, outside #skjerm", () => {
  for (const id of spillIder.filter((x) => x !== "luringen")) {
    const s = sider.find((x) => x.sti === `/${id}/`);
    const blokk = omBlokk(s.html);
    assert.ok(blokk, `${id}: mangler «Slik spiller dere»-blokken`);
    assert.equal(s.html.split('<section class="om-spillet"').length, 2, `${id}: blokken står mer enn én gang`);
    // After the app's closing tag (never inside #skjerm, which the kit redraws).
    const appSlutt = s.html.indexOf("</main>\n</div>");
    assert.ok(appSlutt > 0 && s.html.indexOf('<section class="om-spillet"') > appSlutt, `${id}: blokken står ikke etter appen`);
    assert.ok(!/hidden|display:\s*none|aria-hidden/.test(blokk), `${id}: blokken er skjult i HTML-en`);
    assert.match(blokk, /<h2 id="om-spillet-tittel">Slik spiller (dere|du) [^<]+<\/h2>/, `${id}: overskriften`);
    assert.ok((blokk.match(/<li><b>/g) || []).length >= 3, `${id}: færre enn tre steg`);
    assert.match(blokk, /<p class="om-ingress">[^<]{20,}<\/p>/, `${id}: mangler ingress`);
    // Only plain text and a few harmless tags: everything from the games is escaped.
    for (const [, tag] of blokk.matchAll(/<\/?([a-z0-9]+)/g)) assert.ok(["section", "p", "h2", "h3", "h4", "ul", "ol", "li", "b", "div", "nav", "a"].includes(tag), `${id}: <${tag}> i blokken`);
    assert.equal(merkeSynlig(synligTekst(blokk)), null, `${id}: «${merkeSynlig(synligTekst(blokk))}» står synlig i blokken`);
    assert.ok(synligTekst(blokk).split(" ").length >= 100, `${id}: blokken har bare ${synligTekst(blokk).split(" ").length} ord`);
  }
});

test("examples: 20–30 real items on ordinary card games, none on 18+ games; 18+ games get the sober box", () => {
  let medEksempler = 0;
  for (const id of spillIder.filter((x) => x !== "luringen")) {
    const blokk = omBlokk(sider.find((x) => x.sti === `/${id}/`).html);
    const eksempler = [...blokk.matchAll(/<ul class="om-eksempler">([\s\S]*?)<\/ul>/g)].reduce((n, m) => n + (m[1].match(/<li>/g) || []).length, 0);
    if (atten(id)) {
      assert.equal(eksempler, 0, `${id}: 18+-spill skal ikke ha eksempler`);
      assert.match(blokk, /Alkoholfritt teller like mye/, `${id}: mangler «Alkoholfritt teller like mye»`);
      assert.match(blokk, /<a href="https:\/\/rusinfo\.no\/" rel="noopener">rusinfo\.no<\/a>/, `${id}: mangler RUSinfo`);
      assert.match(blokk, /Bare for voksne \(18\+\)/, `${id}: sier ikke 18+`);
    } else {
      assert.ok(!/om-vett|rusinfo/.test(blokk), `${id}: drikkeråd i et vanlig spill`);
      if (!eksempler) continue;
      medEksempler++;
      assert.ok(eksempler >= 20 && eksempler <= 30, `${id}: ${eksempler} eksempler`);
      assert.match(blokk, /<p class="om-mer">… og (over )?[\d ]+ til i spillet\.<\/p>/, `${id}: mangler «… og over N til i spillet»`);
    }
  }
  assert.ok(medEksempler >= 15, `bare ${medEksempler} spill har eksempler`);
});

test("the block escapes what it prints, and «over N» is always true", () => {
  const m = { id: "x", navn: "<b>X</b>", spillere: [2, 4], minutter: [5, 10], mobiler: "en" };
  const html = omSpilletHtml(m, { frase: "A & B", regler: { intro: "<script>alert(1)</script>", steg: [["<i>", '"x"'], ["a", "b"], ["c", "d"]], tips: ["<img src=x>"] }, eksempler: { tittel: "<u>", ting: ["<svg onload=x>"], totalt: 5, antall: 1 }, lenker: [["/a/", "<a>"]], prov: [{ href: '/b/"><em>', navn: "<s>", sjanger: "<em>", grunn: "<video>" }] });
  for (const farlig of ["<script", "<b>X", "<i>", "<img", "<svg", "<u>", "<a>", "<s>", "<em>", "<video>"]) assert.ok(!html.includes(farlig), `«${farlig}» kom med uescapet`);
  assert.match(html, /<h3>Prøv også<\/h3>\n {2}<ul class="om-prov"><li><a href="\/b\/&quot;&gt;&lt;em&gt;">&lt;s&gt;<\/a> – &lt;em&gt;<p>&lt;video&gt;<\/p><\/li><\/ul>/);
  assert.ok(!omSpilletHtml(m, { frase: "A", regler: { intro: "x", steg: [], tips: [] }, prov: [] }).includes("om-prov"), "no relatives: no list");
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Slik spiller dere &lt;b&gt;X&lt;\/b&gt;/);
  assert.equal(flereTil(1437), "… og over 1 400 til i spillet.");
  assert.equal(flereTil(470), "… og 470 til i spillet.");
  assert.equal(flereTil(0), "");
});

// ---------- Collection pages (rusj/samlinger/*.json → /<slug>/) ----------

const samlingSlugs = () => readdirSync(join(ROT, "rusj/samlinger")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));

test("collection pages: real pages with games, steps, questions and neighbours; in the sitemap; structured data", () => {
  const slugs = samlingSlugs();
  assert.ok(slugs.length >= 10, `bare ${slugs.length} samlinger`);
  const xml = readFileSync(join(WEB, "sitemap.xml"), "utf8");
  const sw = readFileSync(join(WEB, "sw.js"), "utf8");
  for (const slug of slugs) {
    const s = sider.find((x) => x.sti === `/${slug}/`);
    assert.ok(s, `mangler /${slug}/`);
    assert.ok(xml.includes(`<loc>${DOMENE}/${slug}/</loc>`), `/${slug}/ står ikke i sitemap.xml`);
    assert.ok(sw.includes(`"/${slug}/"`), `/${slug}/ er ikke med for bruk uten nett`);
    const main = s.html.slice(s.html.indexOf('<main class="side">'), s.html.indexOf("</main>"));
    assert.equal((main.match(/<h1[ >]/g) || []).length, 1, `/${slug}/: én h1`);
    assert.match(main, /<h2 id="samling-kvelden">/, `/${slug}/: mangler «Slik legger dere opp kvelden»`);
    assert.match(main, /<dl class="samling-faq">/, `/${slug}/: mangler spørsmål og svar`);
    const naboer = [...main.matchAll(/<nav class="samling-naboer"[\s\S]*?<\/nav>/g)][0][0];
    assert.ok((naboer.match(/<a href="\/[a-z0-9-]+\/">/g) || []).length >= 2, `/${slug}/: for få nabosamlinger`);
    assert.ok(synligTekst(main).split(" ").length >= 250, `/${slug}/: bare ${synligTekst(main).split(" ").length} ord`);
    assert.equal(merkeSynlig(synligTekst(main)), null, `/${slug}/: «${merkeSynlig(synligTekst(main))}» står synlig`);
    assert.ok(!/<script(?! type="application\/ld\+json")/.test(s.html.replace(/<script defer src="\/felles\/stat\.js\?v=[a-z0-9]+"><\/script>/, "")), `/${slug}/: har skript`);
    // Structured data: the page, the list of games (exactly the games on the page) and the path.
    assert.equal(s.jsonld.length, 1);
    const g = JSON.parse(s.jsonld[0])["@graph"];
    assert.ok(g.some((n) => n["@type"] === "CollectionPage" && n.url === s.kanonisk && n.description === s.beskrivelse), `/${slug}/: CollectionPage`);
    const liste = g.find((n) => n["@type"] === "ItemList");
    const lenket = [...new Set([...main.matchAll(/<a href="\/([a-z]+)\/"/g)].map((m) => m[1]).filter((id) => spillIder.includes(id)))];
    assert.deepEqual(liste.itemListElement.map((e) => e.url).sort(), lenket.map((id) => `${DOMENE}/${id}/`).sort(), `/${slug}/: ItemList følger ikke spillene på siden`);
    assert.equal(liste.numberOfItems, liste.itemListElement.length);
    const sti = g.find((n) => n["@type"] === "BreadcrumbList").itemListElement;
    assert.equal(sti[0].item, DOMENE + "/");
    assert.equal(sti.at(-1).item, s.kanonisk);
    // 18+: only the drinking games, no cards, the sober box. Ordinary: never a drinking game, never the hub.
    const harAtten = lenket.some((id) => id !== "luringen" && atten(id));
    if (slug === "drikkeleker") {
      assert.ok(lenket.length >= 3 && lenket.every((id) => atten(id)), "/drikkeleker/: bare 18+-spill");
      // Every 18+ game is on the page, so the list cannot fall behind when a game is added.
      assert.deepEqual([...lenket].sort(), spillIder.filter((id) => atten(id)).sort(), "/drikkeleker/: mangler et 18+-spill");
      assert.ok(!main.includes("samling-kort"), "/drikkeleker/: skal ikke ha spillkort");
      assert.match(main, /Alkoholfritt teller like mye/);
      assert.match(main, /href="https:\/\/rusinfo\.no\/"/);
      assert.match(s.tittel + s.og["og:title"], /18\+[\s\S]*18\+/, "/drikkeleker/: 18+ i tittel og og:title");
    } else {
      assert.ok(!harAtten, `/${slug}/: lenker til et 18+-spill`);
      assert.ok(!main.includes('href="/drikkeleker/"'), `/${slug}/: lenker til drikkelekene`);
      assert.ok(lenket.length >= 4, `/${slug}/: bare ${lenket.length} spill`);
    }
  }
  // The game pages link to the collections they are in.
  const jul = sider.find((x) => x.sti === "/bingoballen/");
  assert.match(omBlokk(jul.html), /<a href="\/julebordleker\/">Julebordleker<\/a>/);
  assert.ok(!sider.some((x) => spillIder.includes(x.sti.slice(1, -1)) && !atten(x.sti.slice(1, -1)) && x.html.includes('href="/drikkeleker/"')), "et vanlig spill lenker til /drikkeleker/");
});

test("collections are checked when they are read: unknown or 18+ games, brands, lengths and neighbours stop the build", async () => {
  const { lesSamlinger } = await import("../scripts/samlinger.mjs");
  const rot = mkdtempSync(join(tmpdir(), "rusj-samling-"));
  mkdirSync(join(rot, "rusj/samlinger"), { recursive: true });
  const ingress = ["Et avsnitt med nok ord til at siden blir en ekte side, skrevet for hånd og på naturlig norsk, med en grunn til å være her og ikke bare en liste.", "Et avsnitt til som forklarer hvordan spillene passer sammen, hvem de passer for, og hva dere trenger for å komme i gang med en gang i kveld, uten å lese en lang bruksanvisning."];
  const god = (x = {}) => ({ tittel: "Spill for testing – en side som bare er her for testen", navn: "Test", h1: "Test", beskrivelse: "En beskrivelse som er lang nok til å være innenfor grensene som bygget bruker for alle sider på rusj, og ikke lenger.", ingress, spill: [["a", "Fordi."], ["b", "Fordi."], ["c", "Fordi."], ["luringen", "Fordi."]], kvelden: [["1", "x"], ["2", "y"], ["3", "z"]], faq: [["?", "!"], ["??", "!!"]], naboer: ["to", "tre"], ...x });
  const skriv = (filer) => {
    rmSync(join(rot, "rusj/samlinger"), { recursive: true, force: true });
    mkdirSync(join(rot, "rusj/samlinger"));
    for (const [navn, innhold] of Object.entries(filer)) writeFileSync(join(rot, "rusj/samlinger", navn + ".json"), JSON.stringify(innhold));
    return lesSamlinger({ rot, spillIder: ["luringen", "a", "b", "c", "x", "y", "z", "w"], atten: ["x", "y", "z", "w"], tittelMaks: TITTEL_MAKS, beskrivelse: BESKRIVELSE_GRENSER, merke: merkeSynlig });
  };
  const tre = (en) => ({ en, to: god({ tittel: "Andre spill for testing – den andre siden i testen", beskrivelse: god().beskrivelse + " To.", naboer: ["en", "tre"] }), tre: god({ tittel: "Tredje spill for testing – den tredje siden i testen", beskrivelse: god().beskrivelse + " Tre.", naboer: ["en", "to"] }) });
  try {
    assert.equal(skriv(tre(god({ naboer: ["to", "tre"] }))).length, 3);
    assert.throws(() => skriv(tre(god({ naboer: ["to", "tre"], spill: [...god().spill, ["finnesikke", "Fordi."]] }))), /finnes ikke/);
    assert.throws(() => skriv(tre(god({ naboer: ["to", "tre"], spill: [...god().spill, ["x", "Fordi."]] }))), /18\+-spill/);
    assert.throws(() => skriv(tre(god({ naboer: ["to", "tre"], ingress: [...ingress, "Nesten som Ring of Fire, bare bedre."] }))), /merkevare/);
    assert.throws(() => skriv(tre(god({ naboer: ["to", "tre"], tittel: "x".repeat(TITTEL_MAKS) }))), /tittelen er/);
    assert.throws(() => skriv(tre(god({ naboer: ["to", "fire"] }))), /«fire» finnes ikke/);
    assert.throws(() => skriv({ ...tre(god({ naboer: ["to", "atten"] })), atten: god({ alder18: true, tittel: "Atten pluss for testing – kun for voksne i testen", beskrivelse: god().beskrivelse + " Atten.", spill: [["x", "Fordi."], ["y", "Fordi."], ["z", "Fordi."], ["w", "Fordi."]], naboer: ["en", "to"] }) }), /kan ikke lenke til 18\+-samlingen «atten»/);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});

// ---------- Alias addresses (`alias` in spill.json): /jeg-har-aldri/ → /sladrehanken/ ----------

test("alias addresses send the visitor on: no script, not indexed, not in the sitemap or the offline list", () => {
  const kart = new Map([["imposter", "luringen"]]);
  for (const id of readdirSync(join(ROT, "rusj/spill"))) {
    const fil = join(ROT, "rusj/spill", id, "spill.json");
    if (existsSync(fil)) for (const a of JSON.parse(readFileSync(fil, "utf8")).alias || []) kart.set(a, id);
  }
  assert.ok(kart.size >= 40, `bare ${kart.size} alias`);
  const xml = readFileSync(join(WEB, "sitemap.xml"), "utf8");
  const sw = readFileSync(join(WEB, "sw.js"), "utf8");
  for (const [a, id] of kart) {
    if (!spillIder.includes(id)) continue;
    const html = videresend.get(a);
    assert.ok(html, `mangler /${a}/`);
    assert.match(html, new RegExp(`<meta http-equiv="refresh" content="0; url=/${id}/">`), `/${a}/: sender ikke videre til /${id}/`);
    assert.match(html, new RegExp(`<link rel="canonical" href="${DOMENE}/${id}/">`), `/${a}/: canonical`);
    assert.match(html, /<meta name="robots" content="noindex">/, `/${a}/: skal ikke indekseres`);
    assert.match(html, new RegExp(`<a href="/${id}/">`), `/${a}/: mangler lenke`);
    assert.ok(!/<script/i.test(html), `/${a}/: har script`);
    assert.ok(!xml.includes(`/${a}/`), `/${a}/ står i sitemap.xml`);
    assert.ok(!sw.includes(`"/${a}/"`), `/${a}/ står i listen for bruk uten nett`);
    assert.equal(merkeSynlig(a.replace(/-/g, " ")), null, `/${a}/ er en annens merkevare`);
  }
  // Never a third party's game name as an address (an address is visible use).
  for (const a of ["alias", "codenames", "wordle", "ring-of-fire", "kahoot", "heads-up", "pictionary", "tabu", "bezzerwizzer", "memory-spill"]) assert.ok(!kart.has(a), `/${a}/ er et alias`);
});

test("an alias that is already taken, malformed or a brand stops the build", async () => {
  const { aliasKart } = await import("../scripts/rusj.mjs");
  const lag = (spill, opptatt = ["om", "julebordleker"]) => aliasKart({ spill, opptatt, merke: merkeSynlig });
  assert.deepEqual([...lag([{ id: "a", alias: ["jeg-har-aldri", "våghalsen"] }, { id: "b" }])], [["jeg-har-aldri", "a"], ["våghalsen", "a"]]);
  assert.throws(() => lag([{ id: "a", alias: ["b"] }, { id: "b" }]), /allerede spillet b/);
  assert.throws(() => lag([{ id: "a", alias: ["julebordleker"] }]), /allerede en side/);
  assert.throws(() => lag([{ id: "a", alias: ["om"] }]), /allerede en side/);
  assert.throws(() => lag([{ id: "a", alias: ["x"] }, { id: "b", alias: ["x"] }]), /brukes også av a/);
  assert.throws(() => lag([{ id: "a", alias: ["Stor Bokstav"] }]), /små bokstaver/);
  assert.throws(() => lag([{ id: "a", alias: ["ring-of-fire"] }]), /merkevare/);
  assert.throws(() => lag([{ id: "a", alias: ["codenames"] }]), /merkevare/);
  assert.throws(() => lag([{ id: "a", alias: "x" }]), /må være en liste/);
});

// ---------- Search words for the front page (`sok` in spill.json) ----------

test("the original party games have their own generic search words, and the words people type find something", () => {
  const liste = readFileSync(join(WEB, "felles/spilliste.js"), "utf8");
  const spill = JSON.parse(liste.slice(liste.indexOf("=") + 1, liste.indexOf(";\nwindow.RUSJ_TAGGSOK")));
  const taggsok = JSON.parse(liste.slice(liste.indexOf("window.RUSJ_TAGGSOK=") + "window.RUSJ_TAGGSOK=".length, liste.lastIndexOf(";")));
  const originale = ["spionen", "sladrehanken", "pekefingeren", "vaghalsen", "vinglepetter", "skravla", "panna", "kodeknekkeren", "bedreviteren", "detektiven", "mimen", "hviskeren", "lognhalsen", "kunstneren", "sauen", "bokstavtrollet", "skjaera"];
  for (const id of originale) {
    const egne = JSON.parse(readFileSync(join(ROT, "rusj/spill", id, "spill.json"), "utf8")).sok || [];
    assert.ok(egne.length >= 5, `${id}: bare ${egne.length} søkeord i spill.json`);
    for (const ord of egne) assert.equal(merkeSynlig(ord), null, `${id}: «${ord}» i "sok" er en annens merkevare – bare allmenne ord her`);
    const g = spill.find((x) => x.id === id);
    if (g) for (const ord of egne) assert.ok(g.sok.includes(ord), `${id}: «${ord}» kom ikke med i spillista`);
  }
  const hoystakk = (g) => [g.navn, g.undertittel, g.kort, ...g.sok, ...g.tagger.flatMap((t) => taggsok[t] || [])].join(" ").toLocaleLowerCase("nb");
  for (const ord of ["imposter", "nødt", "pekeleken", "flasketuten", "bli kjent", "dilemma", "mafia", "huskespill", "vendespill", "jeg har aldri", "kims lek", "alfabetleken", "20 spørsmål", "selskapsleker", "hyttetur", "klassefest"]) assert.ok(spill.some((g) => hoystakk(g).includes(ord)), `søket finner ingenting på «${ord}»`);
});

test("a brand name that helps the search is never written into a page: no `sok` word from MERKER in any built HTML", () => {
  // The brands the search knows: every MERKER name that is a search word of a game (or of a
  // variant inside one) in some edition.
  const ren = (t) => " " + String(t).toLocaleLowerCase("nb").replace(/[^a-zæøå0-9-]+/g, " ") + " ";
  const iSok = new Set();
  for (const fil of ["felles/spilliste.js", ...SPRAK.map((s) => `felles/spilliste.${s}.js`)]) {
    for (const g of spillliste(fil)) for (const ord of [...g.sok, ...(g.varianter || []).flatMap((v) => v.sok || [])]) for (const m of MERKER) if (ren(ord).includes(ren(m))) iSok.add(m);
  }
  for (const m of ["uno", "alias", "codenames", "kahoot", "wordle", "boggle", "farkle", "yahtzee", "candy crush", "flappy bird"]) assert.ok(iSok.has(m), `«${m}» er ikke lenger et søkeord – da beviser testen mindre`);
  // Everyday English that shares its spelling with a brand («just one square», «the phone's memory»,
  // «their own timeline»): allowed in the English edition, nowhere else.
  const HVERDAGSORD = { en: ["just one", "memory", "timeline"] };
  const filer = [];
  const gaa = (mappe) => {
    for (const f of readdirSync(mappe, { withFileTypes: true })) {
      if (f.isDirectory()) gaa(join(mappe, f.name));
      else if (f.name.endsWith(".html")) filer.push(join(mappe, f.name));
    }
  };
  gaa(WEB);
  assert.ok(filer.length > 300, `bare ${filer.length} HTML-filer i bygget`);
  for (const fil of filer) {
    const sti = fil.slice(WEB.length).split("\\").join("/");
    const utgave = SPRAK.find((s) => sti.startsWith(`/${s}/`)) || "nb";
    const tekst_ = ren(readFileSync(fil, "utf8"));
    for (const m of iSok) {
      if ((HVERDAGSORD[utgave] || []).includes(m)) continue;
      assert.ok(!tekst_.includes(ren(m)), `${sti}: merkenavnet «${m}» står i siden (det skal bare finnes som søkeord i spillista)`);
    }
  }
  // The search module itself names games we do not have (rusj/portal/sok.js): a script, never markup.
  assert.match(readFileSync(join(WEB, "felles/sok.js"), "utf8"), /IKKE_ENNA/);
});

// ---------- «Prøv også»: rusj/familier.json ----------

test("«Prøv også»: the groups of games that are alike are sound, and each game page links to its relatives – an 18+ game only from another", async () => {
  const { lesFamilier, provOgsa, PROV_MAKS } = await import("../scripts/rusj.mjs");
  const ekte = readdirSync(join(ROT, "rusj/spill")).filter((id) => existsSync(join(ROT, "rusj/spill", id, "spill.json"))).map((id) => ({ id }));
  const familier = lesFamilier(join(ROT, "rusj/familier.json"), [{ id: "luringen" }, ...ekte]);
  assert.ok(familier.length >= 10, `bare ${familier.length} familier`);
  assert.equal(PROV_MAKS, 4);

  // The rules, with made-up games: never the game itself, never a game the edition lacks, an 18+
  // game only on the page of another 18+ game, the closest group first, at most four.
  const grunn = (x) => ({ nb: x, en: x + " (en)", da: x + " (da)" });
  const F = [
    { id: "a", spill: ["x", "y", "voksen"], grunn: grunn("A") },
    { id: "b", spill: ["z", "x", "y", "v", "w", "u"], grunn: grunn("B") },
  ];
  const liste = ["x", "y", "z", "v", "w", "u"].map((id) => ({ id })).concat({ id: "voksen", alder18: true });
  const ider = (m, l = liste, sprak) => provOgsa(F, m, l, sprak).map((p) => `${p.g.id}:${p.grunn}`);
  assert.deepEqual(ider({ id: "x" }), ["y:A", "z:B", "v:B", "w:B"]);
  assert.deepEqual(ider({ id: "voksen", alder18: true }), ["x:A", "y:A"]);
  assert.deepEqual(ider({ id: "y" }, liste.filter((g) => g.id !== "x"), "en"), ["z:B (en)", "v:B (en)", "w:B (en)", "u:B (en)"]);
  assert.deepEqual(ider({ id: "ukjent" }), []);
  // A file that would not work stops the build.
  const mappe = mkdtempSync(join(tmpdir(), "rusj-familier-"));
  try {
    const les = (familier_) => () => {
      writeFileSync(join(mappe, "familier.json"), JSON.stringify({ familier: familier_ }));
      return lesFamilier(join(mappe, "familier.json"), [{ id: "x" }, { id: "y" }]);
    };
    const ok = { id: "a", spill: ["x", "y"], grunn: grunn("Like spill") };
    assert.doesNotThrow(les([ok]));
    assert.deepEqual(lesFamilier(join(mappe, "finnes-ikke.json"), []), [], "no file: no suggestions");
    assert.throws(les([{ ...ok, spill: ["x"] }]), /minst to ulike spill/);
    assert.throws(les([{ ...ok, spill: ["x", "x"] }]), /minst to ulike spill/);
    assert.throws(les([{ ...ok, spill: ["x", "q"] }]), /ukjent spill «q»/);
    assert.throws(les([ok, ok]), /a står to ganger/);
    assert.throws(les([{ ...ok, id: "Stor Bokstav" }]), /mangler "id"/);
    assert.throws(les([{ ...ok, grunn: { nb: "A", en: "A" } }]), /mangler "grunn" på da/);
    assert.throws(les([{ ...ok, grunn: grunn("x".repeat(80)) }]), /maks 70/);
    assert.throws(les([{ ...ok, grunn: grunn("Som Uno") }]), /«uno» i grunnen er en annens merkevare/);
  } finally {
    rmSync(mappe, { recursive: true, force: true });
  }

  // The built pages, in every edition: the list under «Slik spiller dere» is what the groups say,
  // every link goes to a page that exists, and no ordinary game links to an 18+ game.
  let medListe = 0;
  for (const [liste_, sprak, tittel] of [["felles/spilliste.js", "nb", "Prøv også"], ["felles/spilliste.en.js", "en", "Try these too"], ["felles/spilliste.da.js", "da", "Prøv også"]]) {
    const spill = spillliste(liste_).map((g) => ({ ...g, url: g.url || `/${g.id}/` }));
    for (const g of spill) {
      if (g.id === "luringen") continue; // (its page is not built on the kit: no block under it)
      const html = readFileSync(join(WEB, g.url, "index.html"), "utf8");
      const blokk = (/<h3>([^<]+)<\/h3>\s*<ul class="om-prov">([\s\S]*?)<\/ul>/.exec(html) || []).slice(1);
      const lenker = [...(blokk[1] || "").matchAll(/<li><a href="([^"]+)">([^<]+)<\/a> – ([^<]*)<p>([^<]*)<\/p><\/li>/g)].map((m) => ({ href: m[1], navn: tekst(m[2]), sjanger: tekst(m[3]), grunn: tekst(m[4]) }));
      const ventet = provOgsa(familier, g, spill, sprak).map(({ g: x, grunn: gr }) => ({ href: x.url, navn: x.navn, sjanger: x.undertittel, grunn: gr }));
      assert.deepEqual(lenker, ventet, `${g.url}: «Prøv også»`);
      if (!ventet.length) {
        assert.ok(!html.includes("om-prov"), `${g.url}: en tom «Prøv også»`);
        continue;
      }
      medListe++;
      assert.equal(tekst(blokk[0]), tittel, `${g.url}: overskriften`);
      assert.ok(html.indexOf('class="om-prov"') > html.indexOf('id="om-spillet"') && html.indexOf('class="om-prov"') < html.indexOf('class="om-lenker"'), `${g.url}: lista står ikke i blokken under spillet`);
      for (const l of lenker) {
        assert.ok(existsSync(join(WEB, l.href, "index.html")), `${g.url}: lenker til ${l.href}, som ikke finnes`);
        const mal = spill.find((x) => x.url === l.href);
        assert.ok(mal && mal.id !== g.id && (g.alder18 || !mal.alder18), `${g.url}: foreslår ${l.href}${mal && mal.alder18 ? " (18+)" : ""}`);
      }
    }
  }
  assert.ok(medListe >= 80, `bare ${medListe} spillsider har «Prøv også»`);
  // A few by name (Norwegian): the explain-the-word family, «Jeg har aldri» and its 18+ twin, the two
  // games about the one who does not know (Luringen is Snyderen in Danish, and not in English yet).
  const prov = (sti) => [...((/<ul class="om-prov">([\s\S]*?)<\/ul>/.exec(readFileSync(join(WEB, sti, "index.html"), "utf8")) || [])[1] || "").matchAll(/<a href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(prov("skravla"), ["/hatten/", "/panna/", "/mimen/"]);
  assert.ok(!prov("sladrehanken").includes("/torsten/") && prov("sladrehanken").length === 4, "Sladrehanken lenker til 18+-utgaven");
  assert.equal(prov("torsten")[0], "/sladrehanken/");
  assert.deepEqual(prov("spionen"), ["/luringen/"]);
  assert.deepEqual(prov("da/spionen"), ["/da/snyderen/"]);
  assert.deepEqual(prov("en/spy"), []);
  assert.deepEqual(prov("ringen"), ["/hjulet/", "/sjefen/"]);
});

// ---------- "varianter" in spill.json: well-known games inside a game ----------

test("\"varianter\": checked by the build, in the game list of every edition, and never games of their own", async () => {
  const { sjekkVarianter, varianterI } = await import("../scripts/rusj.mjs");
  const med = (v) => ({ id: "x", varianter: Array.isArray(v) ? v : [v] });
  const ok = { id: "fem", navn: "Fem på rad", undertittel: "På stort brett", sok: ["fem på rad", "connect four"], spillere: [1, 2], minutter: [5, 20], nett: false, i18n: { en: { navn: "Five in a row", sok: ["five in a row", "uno"] } } };
  assert.doesNotThrow(() => sjekkVarianter(med(ok), "x"));
  assert.doesNotThrow(() => sjekkVarianter({ id: "x" }, "x"), "a game without variants");
  assert.throws(() => sjekkVarianter(med([]), "x"), /minst én variant/);
  assert.throws(() => sjekkVarianter({ varianter: "fem" }, "x"), /må være en liste/);
  assert.throws(() => sjekkVarianter(med({ ...ok, id: "Fem På Rad" }), "x"), /små bokstaver a–z, tall og bindestrek/);
  assert.throws(() => sjekkVarianter(med([ok, ok]), "x"), /to varianter heter «fem»/);
  assert.throws(() => sjekkVarianter(med({ ...ok, navn: " " }), "x"), /mangler "navn"/);
  assert.throws(() => sjekkVarianter(med({ ...ok, undertittel: "" }), "x"), /tom "undertittel"/);
  assert.throws(() => sjekkVarianter(med({ ...ok, sok: "fem på rad" }), "x"), /"sok" som en liste/);
  assert.throws(() => sjekkVarianter(med({ ...ok, spillere: [2, 1] }), "x"), /"spillere" må være \[fra, til\]/);
  assert.throws(() => sjekkVarianter(med({ ...ok, minutter: "5" }), "x"), /"minutter" må være \[fra, til\]/);
  assert.throws(() => sjekkVarianter(med({ ...ok, nett: true }), "x"), /"nett" kan bare være false/);
  assert.throws(() => sjekkVarianter(med({ ...ok, i18n: { sv: { navn: "Fem i rad", sok: [] } } }), "x"), /ukjent språk «sv»/);
  assert.throws(() => sjekkVarianter(med({ ...ok, i18n: { da: { sok: [] } } }), "x"), /\(i18n\.da\) mangler "navn"/);
  // A name or a genre is shown on the front page: another company's brand only in "sok".
  assert.throws(() => sjekkVarianter(med({ ...ok, navn: "Connect Four" }), "x"), /«connect four» i "navn" er en annens merkevare/);
  assert.throws(() => sjekkVarianter(med({ ...ok, undertittel: "Som Uno" }), "x"), /«uno» i "undertittel" er en annens merkevare/);
  assert.throws(() => sjekkVarianter(med({ ...ok, i18n: { en: { navn: "Uno", sok: [] } } }), "x"), /\(i18n\.en\): «uno» i "navn"/);
  // As an edition shows them: its own texts, the facts only where the variant has its own.
  assert.deepEqual(varianterI(med(ok), "nb"), [{ id: "fem", navn: "Fem på rad", undertittel: "På stort brett", spillere: [1, 2], minutter: [5, 20], nett: false, sok: ["fem på rad", "connect four"] }]);
  assert.deepEqual(varianterI(med(ok), "en"), [{ id: "fem", navn: "Five in a row", spillere: [1, 2], minutter: [5, 20], nett: false, sok: ["five in a row", "uno"] }]);
  assert.deepEqual(varianterI(med(ok), "da"), [], "no texts in the edition: not shown there");
  assert.deepEqual(varianterI({ id: "x" }, "nb"), []);

  // The real games: five have variants, in every edition, and each answers /<id>/#variant=<id>.
  const HOOK = /^ {4}variant\s*[(:]/m;
  assert.ok(!HOOK.test("    handlinger: {\n      variant(el, e, S) {}\n    }"), "an action called «variant» is not the hook");
  const ekte = readdirSync(join(ROT, "rusj/spill")).filter((id) => existsSync(join(ROT, "rusj/spill", id, "spill.json"))).map((id) => JSON.parse(readFileSync(join(ROT, "rusj/spill", id, "spill.json"), "utf8")));
  const medVarianter = ekte.filter((m) => m.varianter);
  assert.deepEqual(medVarianter.map((m) => m.id).sort(), ["bonden", "kortkongen", "pusen", "samleren", "varulven"]);
  for (const m of medVarianter) {
    assert.match(readFileSync(join(ROT, "rusj/spill", m.id, "spill.js"), "utf8"), HOOK, `${m.id}: spill.js mangler variant(S, id) i Rusj.start`);
    for (const v of m.varianter) assert.deepEqual(Object.keys(v.i18n || {}).sort(), ["da", "en"], `${m.id}: varianten «${v.id}» mangler navn på engelsk eller dansk`);
  }
  for (const [sti, liste, sprak] of [["index.html", "felles/spilliste.js", "nb"], ["en/index.html", "felles/spilliste.en.js", "en"], ["da/index.html", "felles/spilliste.da.js", "da"]]) {
    const spill = spillliste(liste);
    for (const m of medVarianter) {
      const g = spill.find((x) => x.id === m.id);
      assert.deepEqual(g.varianter, varianterI(m, sprak), `${sti}: variantene til ${m.id} i spillista`);
      // The variants' own words are theirs alone: the game's own "sok" does not repeat them, so a
      // search for «freecell» shows the row «FreeCell · i Kortkongen» and not the game as well.
      const egne = (sprak === "nb" ? m.sok : m.i18n[sprak].sok) || [];
      for (const v of g.varianter) for (const ord of v.sok) assert.ok(!egne.includes(ord), `${sti}: ${m.id}: «${ord}» står både i spillets og variantens "sok"`);
    }
    assert.ok(spill.filter((g) => !medVarianter.some((m) => m.id === g.id)).every((g) => !("varianter" in g)), `${sti}: «varianter» på et spill uten`);
    // Not games of their own: not in the page as written (portal.js makes their rows when a search
    // finds them), and not counted.
    const html = readFileSync(join(WEB, sti), "utf8");
    assert.ok(!html.includes("#variant="), `${sti}: en variant er skrevet inn i siden`);
    assert.equal(aaListe(html).length, spill.filter((g) => !g.alder18).length);
  }
  assert.match(sider.find((s) => s.sti === "/").html, new RegExp(`<p class="start-linje"><b>${spillIder.length}</b> gratis spill`));
});

// ---------- "nett" in spill.json: games that can be played online (rusj/kit/nett.js) ----------

test("the games that can be played online are flagged in the game list, and their facts say so", () => {
  const liste = readFileSync(join(WEB, "felles/spilliste.js"), "utf8");
  const spill = JSON.parse(liste.slice(liste.indexOf("=") + 1, liste.indexOf(";\nwindow.RUSJ_TAGGSOK")));
  const paNett = spill.filter((g) => g.nett).map((g) => g.id).sort();
  assert.deepEqual(paNett, ["admiralen", "bableren", "ballongen", "bedreviteren", "bingoballen", "bonden", "brevduen", "brikka", "dam", "detektiven", "dobbelsekseren", "dommeren", "edderkoppen", "elefanten", "fireren", "fiskeren", "flinkisen", "globetrotteren", "golfballen", "gradigper", "hjerteknuseren", "hopperen", "hviskeren", "kodeknekkeren", "kunstneren", "lasesmeden", "lognhalsen", "lurendreieren", "lykkegrisen", "makkeren", "meyer", "molla", "narren", "nissen", "pekefingeren", "pusen", "reversi", "samannen", "samleren", "sauen", "sfinksen", "sjakkhesten", "skjaera", "skronemakeren", "sladrehanken", "smilefjeset", "snekkeren", "spionen", "stigespillet", "tankeleseren", "tavla", "terninga", "tidsmaskinen", "tieren", "varulven", "vinglepetter", "vriatter"]);
  assert.ok(spill.filter((g) => !g.nett).every((g) => !("nett" in g)), "the flag is left out, not false");
  for (const id of spillIder) {
    const html = readFileSync(join(WEB, id, "index.html"), "utf8");
    const fakta = (html.match(/<ul class="om-fakta">([\s\S]*?)<\/ul>/) || [])[1] || "";
    assert.equal(fakta.includes("Også på nett, på hver sin mobil"), paNett.includes(id), `${id}: «Også på nett» i fakta`);
    assert.equal(/felles\/nett\.js\?v=/.test(html), paNett.includes(id), `${id}: nett.js on the page`);
  }
  // The card games against the phone that can also be played online need one phone: "mobiler" is
  // "en" in the game list (the finder), the facts say «1 mobil», and the line «Også på nett» alone
  // says that friends bring a phone each.
  for (const id of ["elefanten", "fiskeren", "golfballen", "hjerteknuseren", "makkeren", "narren", "vriatter"]) {
    assert.equal(spill.find((g) => g.id === id).mobiler, "en", `${id}: "mobiler" i spillista`);
    const fakta = (readFileSync(join(WEB, id, "index.html"), "utf8").match(/<ul class="om-fakta">([\s\S]*?)<\/ul>/) || [])[1] || "";
    assert.ok(fakta.includes("<li>1 mobil</li>") && !fakta.includes("1 eller flere mobiler") && fakta.includes("Også på nett, på hver sin mobil"), `${id}: fakta sier «${fakta.replace(/\s+/g, " ")}»`);
  }
  // «mobiler» says how a game is played without the room – the flag above gives «Også på nett» in
  // the facts. A game that needs one phone offline stays «en» (never «1 eller flere mobiler»,
  // which would say it twice); Bingoballen has cards on every phone offline too.
  const mobiler = (id) => spill.find((g) => g.id === id).mobiler;
  assert.deepEqual(["bedreviteren", "edderkoppen", "skjaera", "bingoballen"].map(mobiler), ["en", "en", "en", "hver"]);
  for (const id of ["bedreviteren", "edderkoppen", "skjaera"]) {
    const fakta = (readFileSync(join(WEB, id, "index.html"), "utf8").match(/<ul class="om-fakta">([\s\S]*?)<\/ul>/) || [])[1] || "";
    assert.ok(fakta.includes("1 mobil") && !fakta.includes("1 eller flere mobiler"), `${id}: fakta om mobiler`);
  }
});

// ---------- "alder" in spill.json: the lowest recommended age (the front-page finder) ----------

test("every game has its age, it reaches the front page's game list, and the build stops without it", async () => {
  const { lesSpill, sjekkAlder } = await import("../scripts/rusj.mjs");
  for (const m of lesSpill(ROT, null)) {
    assert.ok(Number.isInteger(m.alder) && m.alder >= 3 && m.alder <= 18, `${m.id}: "alder" er ${m.alder}`);
    if (m.alder18) assert.equal(m.alder, 18, `${m.id}: et 18+-spill med "alder" ${m.alder}`);
  }
  const liste = readFileSync(join(WEB, "felles/spilliste.js"), "utf8");
  const spill = JSON.parse(liste.slice(liste.indexOf("=") + 1, liste.indexOf(";\nwindow.RUSJ_TAGGSOK")));
  for (const g of spill) assert.ok(Number.isInteger(g.alder), `${g.id}: mangler "alder" i spillista`);
  assert.ok(spill.some((g) => g.id === "luringen" && g.alder === 7), "Luringen mangler alder i spillista");
  // A game without it (or with a wrong one) stops the build, and the message says what to write.
  const rot = mkdtempSync(join(tmpdir(), "rusj-alder-"));
  try {
    mkdirSync(join(rot, "rusj/kit"), { recursive: true });
    mkdirSync(join(rot, "rusj/spill/fireren"), { recursive: true });
    writeFileSync(join(rot, "rusj/kit/gjengen.js"), readFileSync(join(ROT, "rusj/kit/gjengen.js")));
    const ekte = JSON.parse(readFileSync(join(ROT, "rusj/spill/fireren/spill.json"), "utf8"));
    const les = (endre) => () => {
      const m = { ...ekte };
      endre(m);
      writeFileSync(join(rot, "rusj/spill/fireren/spill.json"), JSON.stringify(m));
      return lesSpill(rot, null);
    };
    assert.doesNotThrow(les(() => {}));
    assert.throws(les((m) => delete m.alder), /fireren\/spill\.json: mangler "alder" – den laveste anbefalte alderen \(et helt tall fra 3 til 18; 18 for 18\+-spill\)/);
    assert.throws(les((m) => (m.alder = "7")), /"alder" må være et helt tall fra 3 til 18, ikke "7"/);
    assert.throws(les((m) => (m.alder = 2)), /helt tall fra 3 til 18, ikke 2/);
    assert.throws(les((m) => Object.assign(m, { alder18: true, alder: 12 })), /et 18\+-spill skal ha "alder": 18, ikke 12/);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
  // Luringen's card in scripts/bygg.mjs is held to the same.
  assert.throws(() => sjekkAlder({ id: "luringen" }, "scripts/bygg.mjs (LURINGEN_KORT)"), /LURINGEN_KORT\): mangler "alder"/);
});

// ---------- «Hva skal vi spille?» (the finder) and «Mest spilt nå» on the front page ----------

test("the finder: three questions behind «Hjelp oss å velge», under «Hva skal vi spille?», in every edition", () => {
  for (const [sti, ord] of [
    ["index.html", ["Hvor mange er dere?", "Yngste", "Voksen", "7 år", "Hva har dere lyst på?", "Litt av alt", "Kjapt (&lt;10 min)"]],
    ["en/index.html", ["How many of you are there?", "Youngest", "Adult", "7 years", "What do you fancy?", "A bit of everything", "Quick (&lt;10 min)"]],
    ["da/index.html", ["Hvor mange er I?", "Yngste", "Voksen", "7 år", "Hvad har I lyst til?", "Lidt af hvert", "Hurtigt (&lt;10 min.)"]],
  ]) {
    const html = readFileSync(join(WEB, sti), "utf8");
    const finner = html.slice(html.indexOf('<div class="finner" id="finner"'), html.indexOf('<nav class="rom-nav"'));
    assert.ok(html.indexOf('id="spill"') < html.indexOf('id="finner"') && finner.length > 200, `${sti}: finneren står ikke under overskriften, før rommene`);
    assert.match(finner, /^<div class="finner" id="finner" role="group" aria-label="[^"]+" hidden>/, `${sti}: finneren er ikke skjult til «Hjelp oss å velge» åpner den`);
    for (const o of ord) assert.ok(finner.includes(o), `${sti}: mangler «${o}» i finneren`);
    assert.deepEqual([...finner.matchAll(/data-finn-antall="([^"]+)" aria-pressed="false">([^<]+)</g)].map((m) => m[2]), ["1", "2", "3–4", "5–8", "9+"]);
    assert.deepEqual([...finner.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), [..."3 4 5 6 7 8 9 10 11 12 13 14 15 16 17".split(" "), "voksen"], `${sti}: alderstrinnene (18+ legges til av siden bak 18+-døra)`);
    assert.match(finner, /<option value="voksen" selected>/);
    assert.deepEqual([...finner.matchAll(/data-finn-lyst="([a-z]+)" aria-pressed="(true|false)"/g)].map((m) => m[1] + (m[2] === "true" ? "*" : "")), ["alt*", "tull", "tenke", "ord", "tegne", "kjapt"]);
    assert.match(finner, /<button type="button" class="finner-steg-knapp" data-finn-yngst="-1" aria-label="[^"]+">−<\/button>/);
    // The answers filter the list; the button under them goes there.
    assert.match(finner, /<button type="button" class="knapp-2 liten finner-vis" id="finner-vis"><span id="finner-treff"><\/span>/);
    assert.match(html, /<button type="button" class="brikke hurtig-brikke flere" id="flere" aria-expanded="false" aria-controls="finner">/);
  }
});

test("«Mest spilt nå»: no row with the committed empty list, and the build stops on a broken file", async () => {
  const { lesTopp, toppSpill } = await import("../scripts/rusj.mjs");
  const topp = lesTopp(join(ROT, "rusj/topp.json"));
  for (const sti of ["index.html", "en/index.html", "da/index.html"]) {
    const html = readFileSync(join(WEB, sti), "utf8");
    if (toppSpill(topp, aaListe(html).map((x) => ({ id: x.id }))).length) continue; // the owner has run scripts/topp.mjs
    assert.ok(!html.includes('id="topp5"') && !html.includes("Etter anonym telling"), `${sti}: raden vises uten liste`);
  }
  const rot = mkdtempSync(join(tmpdir(), "rusj-topp-"));
  try {
    const fil = join(rot, "topp.json");
    assert.equal(lesTopp(fil), null, "ingen fil: ingen liste");
    for (const galt of ["{ikke json", JSON.stringify({ spill: "fireren" }), JSON.stringify({ spill: ["<script>"] }), JSON.stringify({ spill: Array(11).fill("a") }), JSON.stringify({ oppdatert: "i går", spill: [] })]) {
      writeFileSync(fil, galt);
      assert.throws(() => lesTopp(fil), /topp\.json: (ugyldig JSON|skal være)/, galt);
    }
    writeFileSync(fil, JSON.stringify({ oppdatert: "2026-11-13", spill: ["a", "b", "a", "c"] }));
    assert.deepEqual(lesTopp(fil), { oppdatert: "2026-11-13", spill: ["a", "b", "c"] });
    // The row: the edition's games in the list's order, never 18+, at most five, none under three.
    const liste = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id, alder18: id === "b" }));
    assert.deepEqual(toppSpill({ spill: ["x", "b", "c", "a", "g", "f", "e", "d"] }, liste).map((m) => m.id), ["c", "a", "g", "f", "e"]);
    assert.deepEqual(toppSpill({ spill: ["b", "c", "a", "x"] }, liste), []);
    assert.deepEqual(toppSpill(null, liste), []);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});

test("«Mest spilt nå»: the build draws the row from the list – numbered, in the edition's words, never 18+", () => {
  const rot = mkdtempSync(join(tmpdir(), "rusj-topp-bygg-"));
  const bygg = (navn, topp, spill = "fireren,bonden,sjakkhesten,dam,ringen,mimen") => {
    const ut = join(rot, navn);
    const args = [join(ROT, "scripts/bygg.mjs"), "--ut", ut, "--spill", spill];
    if (topp !== undefined) {
      writeFileSync(join(rot, navn + ".json"), JSON.stringify(topp));
      args.push("--topp", join(rot, navn + ".json"));
    } else args.push("--topp", join(rot, "finnes-ikke.json"));
    execFileSync(process.execPath, args, { cwd: ROT, stdio: "pipe" });
    return (sti) => readFileSync(join(ut, sti), "utf8");
  };
  const rad = (html) => {
    const fra = html.indexOf('<section class="forside-del topp5" id="topp5"');
    if (fra < 0) return null;
    const del = html.slice(fra, html.indexOf("</section>", fra));
    return {
      ider: [...del.matchAll(/<li class="toppkort" data-id="([a-z]+)"/g)].map((m) => m[1]),
      nr: [...del.matchAll(/<span class="topp-nr" aria-hidden="true">(\d)<\/span>/g)].map((m) => Number(m[1])),
      navn: [...del.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]),
      lenker: [...del.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]),
      del,
      // after the rooms, before the list of every game
      plass: fra > html.indexOf('id="rommene"') && fra < html.indexOf('id="alle"'),
    };
  };
  try {
    // ringen is 18+, reversi is not in this build, «finnesikke» is no game: the five others, in order.
    const les = bygg("med", { oppdatert: "2026-11-13", spill: ["ringen", "fireren", "finnesikke", "bonden", "sjakkhesten", "reversi", "dam", "mimen", "luringen"] });
    const nb = rad(les("index.html"));
    assert.ok(nb, "raden mangler");
    assert.deepEqual(nb.ider, ["fireren", "bonden", "sjakkhesten", "dam", "mimen"]);
    assert.deepEqual(nb.nr, [1, 2, 3, 4, 5]);
    assert.ok(nb.plass, "raden står ikke mellom rommene og lista over alle spill");
    assert.match(nb.del, /<span aria-hidden="true">🔥<\/span> Mest spilt nå<\/h2><span class="del-under">Etter anonym telling<\/span>/);
    assert.ok(nb.navn.length === 5 && nb.navn.every((n, i) => n.startsWith(`Nummer ${i + 1}. `)), nb.navn.join(" | "));
    assert.deepEqual(nb.lenker, ["/fireren/", "/bonden/", "/sjakkhesten/", "/dam/", "/mimen/"]);
    // The mascots of the row are drawn into the page (it is on the first screen of a wide one).
    assert.equal((nb.del.match(/<svg class="figur /g) || []).length, 5);
    const en = rad(les("en/index.html"));
    assert.ok(en && en.ider.length === 5 && en.lenker.every((l) => l.startsWith("/en/")), JSON.stringify(en && en.lenker));
    assert.match(en.del, /Most played now<\/h2>[\s\S]*Based on anonymous counts/);
    assert.ok(en.navn.every((n, i) => n.startsWith(`Number ${i + 1}. `)));
    assert.match(rad(les("da/index.html")).del, /Mest spillet nu[\s\S]*Ud fra anonym optælling/);
    // The finder ranks by the same list (ringen too: it only shows after «Voksen fest (18+)»).
    const liste = les("felles/spilliste.js");
    for (const [id, plass] of [["ringen", 1], ["fireren", 2], ["mimen", 6]]) assert.match(liste, new RegExp(`"id":"${id}"[^}]*"topp":${plass}[,}]`));
    // Only two games of the edition left: no row. No file: no row.
    assert.equal(rad(bygg("to", { oppdatert: "2026-11-13", spill: ["ringen", "fireren", "bonden", "reversi"] })("index.html")), null);
    const uten = bygg("uten", undefined);
    assert.equal(rad(uten("index.html")), null);
    assert.doesNotMatch(uten("felles/spilliste.js"), /"topp":/);
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});

// The season row as the build writes it: null when the page has none.
const sesongRadI = (html, id = "jul") => {
  const fra = html.indexOf(`<section class="forside-del sesong" id="sesong-${id}"`);
  if (fra < 0) return null;
  const del = html.slice(fra, html.indexOf("</section>", fra));
  const kort = [...del.matchAll(/<li data-id="([a-z0-9]+)"((?: data-(?:fra|til)="\d\d-\d\d")*)><a class="spillflis" href="([^"]+)" style="[^"]*" aria-label="([^"]+)">([\s\S]*?)<\/a><\/li>/g)].map((m) => ({ id: m[1], vindu: m[2].trim(), href: m[3], lest: tekst(m[4]), navn: tekst((/<span class="spillflis-navn">([^<]*)<\/span>/.exec(m[5]) || [])[1] || ""), html: m[5] }));
  return {
    del,
    start: del.slice(0, del.indexOf(">") + 1),
    tittel: tekst((/<h2 id="sesong-[a-z0-9-]+-t">(?:<span aria-hidden="true">[^<]*<\/span> )?([^<]+)<\/h2>/.exec(del) || [])[1] || ""),
    kort,
    // every <li> of the row, in order: the games, then (where the edition has one) the collection
    ledd: [...del.matchAll(/<li(?: data-id="([a-z0-9]+)"| class="sesong-alle")/g)].map((m) => m[1] || "*"),
    samling: /<li class="sesong-alle"><a class="spillflis" href="([^"]+)">[\s\S]*?<span class="spillflis-navn">([^<]+)<\/span>/.exec(del),
    // under the heading, the shortcuts and the finder – above the rooms and everything else
    plass: ['id="spill"', 'id="hurtig"', 'id="finner"'].every((x) => html.indexOf(x) > 0 && html.indexOf(x) < fra) && ['<nav class="rom-nav"', 'id="installtips"', 'id="fortsett"', 'id="nytt"', 'id="alle"'].every((x) => html.indexOf(x) > fra),
  };
};

test("the season row: in every edition's front page, hidden, with the edition's own games and names – the collection link last", () => {
  const tabell = JSON.parse(readFileSync(join(ROT, "rusj/sesonger.json"), "utf8")).sesonger.find((x) => x.id === "jul");
  assert.deepEqual(tabell.spill.map((x) => x.id || x), ["julekalenderen", "pakketyven", "nissen", "nissetrekning"]);
  for (const [sti, liste, tittel, navn] of [
    ["index.html", "felles/spilliste.js", "Jul på rusj", ["Julekalenderen", "Pakketyven", "Nissen", "Nissetrekning"]],
    ["en/index.html", "felles/spilliste.en.js", "Christmas on rusj", ["Advent Calendar", "Parcel Pincher", "The Almond", "Secret Santa"]],
    ["da/index.html", "felles/spilliste.da.js", "Jul på rusj", ["Julekalenderen", "Pakketyven", "Nissen", "Nissetrækning"]],
  ]) {
    const html = readFileSync(join(WEB, sti), "utf8");
    const spill = new Map(spillliste(liste).map((g) => [g.id, g]));
    const rad = sesongRadI(html);
    assert.ok(rad, `${sti}: sesongraden mangler`);
    // Hidden as written, with the season's days on it: nothing shows before sesong.js says so.
    assert.equal(rad.start, '<section class="forside-del sesong" id="sesong-jul" data-sesong="jul" data-fra="11-15" data-til="01-06" aria-labelledby="sesong-jul-t" hidden>', sti);
    assert.equal((html.match(/data-sesong="/g) || []).length, 1, `${sti}: én sesong nå`);
    assert.ok(rad.plass, `${sti}: raden står ikke under overskriften og finneren, over rommene`);
    assert.match(rad.del, /<h2 id="sesong-jul-t"><span aria-hidden="true">🎄<\/span> /, sti);
    assert.equal(rad.tittel, tittel, sti);
    // The four games in the table's order, each a link to the edition's own page under its own name.
    assert.deepEqual(rad.kort.map((k) => k.id), ["julekalenderen", "pakketyven", "nissen", "nissetrekning"], sti);
    assert.deepEqual(rad.kort.map((k) => k.navn), navn, sti);
    for (const k of rad.kort) {
      const g = spill.get(k.id);
      assert.ok(g && !g.alder18, `${sti}: ${k.id} er ikke et vanlig spill i utgaven`);
      assert.equal(k.href, g.url || `/${g.id}/`, `${sti}: ${k.id}`);
      assert.ok(k.lest.startsWith(`${g.navn}: ${g.undertittel}. `), `${sti}: ${k.id} leses «${k.lest}»`);
      // The mascot is a lazy picture (the same file as in the list): nothing is fetched for a hidden row.
      assert.ok(k.html.includes(`<img src="${g.fig}" alt="" loading="lazy" decoding="async">`) && !k.html.includes("<svg class=\"figur "), `${sti}: ${k.id} har ikke figuren som lat bildefil`);
    }
    // Julekalenderen leaves after Christmas Eve; the others follow the season.
    assert.deepEqual(rad.kort.map((k) => k.vindu), ['data-til="12-24"', "", "", ""], sti);
    // Last: the link to the edition's collection page. Only Norwegian has collection pages yet.
    if (sti === "index.html") {
      assert.deepEqual(rad.ledd, ["julekalenderen", "pakketyven", "nissen", "nissetrekning", "*"]);
      assert.ok(rad.samling && rad.samling[1] === "/juleleker/" && rad.samling[2] === "Alle julelekene", "lenken til julelekene mangler eller står ikke sist");
      assert.ok(existsSync(join(WEB, "juleleker/index.html")), "/juleleker/ finnes ikke");
    } else {
      assert.deepEqual(rad.ledd, ["julekalenderen", "pakketyven", "nissen", "nissetrekning"], `${sti}: ingen samlingsside i utgaven, ingen lenke`);
      assert.ok(!rad.del.includes("juleleker") && !rad.del.includes("Alle julelekene"), `${sti}: norsk lenke i raden`);
    }
    // No 18+ game anywhere in the row.
    for (const g of spill.values()) if (g.alder18) assert.ok(!rad.del.includes(`href="${g.url || `/${g.id}/`}"`), `${sti}: 18+-spillet ${g.id} står i sesongraden`);
  }
});

test("the season row: an edition with fewer than two of the season's games has no row, and the page no season script", () => {
  const rot = mkdtempSync(join(tmpdir(), "rusj-sesong-bygg-"));
  const bygg = (navn, spill) => {
    const ut = join(rot, navn);
    execFileSync(process.execPath, [join(ROT, "scripts/bygg.mjs"), "--ut", ut, "--spill", spill], { cwd: ROT, stdio: "pipe" });
    return (sti) => readFileSync(join(ut, sti), "utf8");
  };
  try {
    // Two of the four (ringen is 18+ and no season game): a row with those two, in the table's order.
    const to = bygg("to", "nissen,fireren,pakketyven,ringen");
    for (const [sti, forside] of [["index.html", "/"], ["en/index.html", "/en/"], ["da/index.html", "/da/"]]) {
      const rad = sesongRadI(to(sti));
      assert.ok(rad, `${sti}: raden mangler med to av spillene`);
      assert.deepEqual(rad.kort.map((k) => k.id), ["pakketyven", "nissen"], sti);
      assert.ok(rad.kort.every((k) => k.href.startsWith(forside)), `${sti}: ${rad.kort.map((k) => k.href).join(", ")}`);
      assert.match(to(sti), /<\/section>\n    <script src="\/felles\/sesong\.js\?v=[a-z0-9]+"><\/script>/, sti);
    }
    // One of the four: no row in any edition, and nothing to wait for.
    const ett = bygg("ett", "nissen,fireren,bonden");
    for (const sti of ["index.html", "en/index.html", "da/index.html"]) {
      assert.equal(sesongRadI(ett(sti)), null, `${sti}: en rad med ett spill`);
      assert.ok(!ett(sti).includes("data-sesong") && !ett(sti).includes("sesong.js"), `${sti}: sesongskriptet lastes uten rad`);
    }
  } finally {
    rmSync(rot, { recursive: true, force: true });
  }
});
