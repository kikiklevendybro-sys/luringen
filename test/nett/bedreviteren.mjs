// Bedreviteren on the net: A has a quiz saved on the phone and makes a room; B and C join and A
// starts; a fourth phone is told the match has begun. The same question is on every phone; each
// taps its own answer (or «Jeg vet ikke») and no phone shows the right answer, who got it or
// another phone's choice before all three are in; then every phone has the right answer, who got
// it and the fun fact, and only the host has «Neste spørsmål». Once the host shows the answer
// without the last phone. B closes its tab mid-question and comes back; after ten questions every
// phone is on «Kåringen»; «Ny kamp» gives new questions. Then a room with the host's clock: a phone
// that does nothing answers «vet ikke» by itself when its twenty seconds are out; C leaves
// mid-match and A and B play on to the end.
import { hintRom } from "../nett-hint.mjs";

const nokkel = (sp) => [sp.nr, sp.fase, sp.inn, sp.riktige, sp.poeng, sp.treff, sp.ute, sp.steg, sp.ferdig, sp.liste, sp.rekke, sp.utslag];
// The right option's place on the screen, from the question data on the page.
const RIKTIG = `(() => {
  const D = window.RUSJ_DATA;
  const alle = [];
  Object.keys(D).filter((n) => n.startsWith("sporsmal-")).sort().forEach((n) => D[n].forEach((q) => alle.push(q)));
  const sp = Rusj.S.spill;
  return sp.rekke[sp.nr].indexOf(alle[sp.liste[sp.nr]].r);
})()`;
// A is always right; B every other time; C says «vet ikke» on every third and is wrong otherwise.
const svarFor = (sete, nr, riktig) => (sete === 0 ? riktig : sete === 1 ? (nr % 2 ? (riktig + 1) % 4 : riktig) : nr % 3 === 0 ? -1 : (riktig + 2) % 4);

export default async function (t) {
  let skjult = 0;
  let vist = false;
  let tidUte = false;
  let fasit = 0;

  const lagSteg = (valg = {}) =>
    async function steg(tlf, sp, ctx) {
      const pa = (s) => tlf.find((p) => p.sete === s);
      if (sp.fase === "sporsmal") {
        const mangler = tlf.filter((p) => sp.inn[p.sete] == null);
        if (!mangler.length) return false;
        if (valg.klokke && !tidUte) {
          // Nobody taps: every phone's own clock runs out and it answers «vet ikke» by itself.
          for (const p of tlf) t.sjekk(await p.finnes("#skjerm #bw-klokke"), `${p.navn} har ingen klokke`);
          await tlf[0].bilde("klokka-gaar");
          await tlf[0].vent(`Rusj.S.spill.fase === "svar"`, 30000);
          const etter = await tlf[0].spill();
          t.sjekk(
            tlf.every((p) => etter.inn[p.sete] === -1),
            `Klokka gikk ut, men svarene ble ${JSON.stringify(etter.inn)}`,
          );
          tidUte = true;
          return true;
        }
        if (!vist && !valg.klokke && sp.nr === 1 && mangler.length === 1 && mangler[0].sete !== 0) {
          // The host shows the answer without the last phone (only the host has the link).
          const a = pa(0);
          await a.vent(`document.querySelector('#skjerm [data-h="n-vis"]')`, 8000);
          t.sjekk(!(await pa(1).finnes('#skjerm [data-h="n-vis"]')), "B har «Vis svaret nå»");
          await a.bilde("venter-paa-en");
          await ctx.klar(a);
          await a.klikk('#skjerm [data-h="n-vis"]');
          await a.vent(`Rusj.S.spill.fase === "svar"`, 8000);
          t.sjekk((await a.spill()).inn[mangler[0].sete] == null, "Den som ikke svarte, fikk et svar likevel");
          vist = true;
          return true;
        }
        const p = mangler[0];
        await p.ventSkjerm("sporsmal");
        const v = svarFor(p.sete, sp.nr, await p.js(RIKTIG));
        const sel = v < 0 ? '#skjerm .dokk [data-h="n-svar"][data-v="-1"]' : `#skjerm .bw-valgliste [data-h="n-svar"][data-v="${v}"]`;
        if (!(await p.finnes(sel))) return false; // (its clock ran out meanwhile)
        await ctx.klar(p);
        await p.klikk(sel);
        await p.vent(`Rusj.S.spill.inn[${p.sete}] != null || Rusj.S.spill.fase !== "sporsmal" || Rusj.S.spill.nr !== ${sp.nr}`, 8000);
        return true;
      }
      // The answer is shown: every phone has it, and who got it; the leader goes on.
      const leder = pa(await tlf[0].js("Rusj.app.nett.tur(Rusj.S)"));
      if (!leder) return false;
      await leder.vent(`document.querySelector('#skjerm [data-h="n-neste"]')`, 8000);
      if (fasit++ < 2) {
        for (const p of tlf) {
          await p.vent(`document.querySelector("#skjerm .bw-valg.riktig") && document.querySelector("#skjerm .bw-fakta") && document.querySelector("#skjerm .bw-hvem-rett")`, 8000).catch(() => t.feil(`${p.navn} fikk ikke fasiten`));
          if (p !== leder) t.sjekk(!(await p.finnes('#skjerm [data-h="n-neste"]')), `${p.navn} kan gå videre uten å lede`);
          await p.bilde("fasit");
        }
      }
      await ctx.klar(leder);
      await leder.klikk('#skjerm [data-h="n-neste"]');
      await leder.vent(`Rusj.S.spill.steg === ${sp.steg + 1}`, 8000);
      return true;
    };

  // Before the reveal: no phone has the right answer, who got it, or another choice than its own.
  async function hemmelig(tlf, sp) {
    if (sp.fase !== "sporsmal") return;
    for (const p of tlf) {
      const d = await p.js(`(() => {
        const sp = Rusj.S.spill;
        if (Rusj.S.skjerm !== "sporsmal" || sp.nr !== ${sp.nr} || sp.fase !== "sporsmal") return null;
        const valg = [...document.querySelectorAll("#skjerm .bw-valg")];
        return {
          last: valg.map((el, i) => (el.classList.contains("last") ? i : -1)).filter((i) => i >= 0),
          fasit: !!document.querySelector("#skjerm .bw-valg.riktig, #skjerm .bw-valg.feil, #skjerm .bw-fakta, #skjerm .bw-hvem-rett, #skjerm .bw-dom"),
        };
      })()`);
      if (!d) continue;
      if (d.fasit) t.feil(`${p.navn} har fasiten på skjermen før alle har svart`);
      if (d.last.some((i) => i !== sp.inn[p.sete])) t.feil(`${p.navn} har et annet svar enn sitt eget markert før fasiten`);
      skjult++;
    }
  }

  let forste = null;
  await hintRom(t, {
    antall: 3,
    lagret: "bedreviteren.v1",
    async offline(a) {
      await a.klikk('[data-h="nytt"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("sporsmal");
      await a.klikk("#tilbake");
    },
    steg: async (tlf, sp, ctx) => {
      forste = forste || sp.liste;
      return lagSteg()(tlf, sp, ctx);
    },
    hemmelig,
    nokkel,
    gjenoppkoble: (sp) => sp.nr >= 3 && sp.fase === "sporsmal" && sp.inn[1] != null && sp.inn[2] == null,
    async kamp2(tlf) {
      for (const p of tlf) {
        const sp = await p.spill();
        t.sjekk(sp.nr === 0 && sp.poeng.every((x) => x === 0) && sp.liste.length === 10, `${p.navn}: kamp 2 starter ikke på nytt`);
        t.sjekk(JSON.stringify(sp.liste) !== JSON.stringify(forste), `${p.navn}: kamp 2 har de samme spørsmålene`);
      }
    },
  });
  t.sjekk(vist && skjult > 20 && fasit >= 2, `For lite testet: vist uten å vente ${vist}, skjult sjekket ${skjult}, fasit ${fasit}`);

  await hintRom(t, {
    antall: 3,
    merke: "2",
    async forbered(a) {
      await a.js(
        `localStorage.setItem(${JSON.stringify(t.nokkel("bedreviteren.v1"))}, JSON.stringify({ antall: 3, oppsett: { modus: "spillere", lag: 2, kategorier: ["natur", "mat"], niva: "1", lengde: 10, klokke: true }, spill: null }))`,
      );
      await a.lastSide(a.side, "document.querySelector('#skjerm h1')");
    },
    steg: lagSteg({ klokke: true }),
    hemmelig,
    nokkel,
    forlat: {
      hvem: 2,
      nar: (sp) => sp.nr >= 2 && sp.fase === "sporsmal" && sp.inn[0] != null && sp.inn[2] == null,
      async etter(tlf) {
        const sp = await tlf[0].spill();
        t.sjekk(sp.ute.includes(2) && sp.inn[2] == null && sp.klokke === true, "C er ikke tatt ut av kampen");
      },
    },
  });
  t.sjekk(tidUte, "Klokka gikk aldri ut på nett");
}
