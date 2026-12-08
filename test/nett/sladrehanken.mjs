// Sladrehanken on the net (test/nett-stem.mjs): three phones answer «har» or «har aldri» in secret
// at the same time. Nobody's answer can be read on another phone before all have answered; then
// every phone shows who has done it, and they lose a life. B comes back mid-card, one card goes on
// without C, C leaves and the two others play on: one is alone in having done it and gets the life
// back for the story, the other does not, and the first one out of lives ends the game. «Ny kamp»
// lets the next seat lead, and when one of the two leaves, the match is over for the other.
import { stemRom } from "../nett-stem.mjs";

const nokkel = (sp) => [sp.nr, sp.fase, sp.steg, sp.kort, sp.leder, sp.svar, sp.liv, sp.avslort, sp.borte, sp.historie, sp.siste, sp.slutt, sp.ferdig];

export default async function (t) {
  let resultater = 0;
  let historier = 0;
  let merket = false;
  let ute = false;
  await stemRom(t, {
    lagret: "sladrehanken.v1",
    min: 2,
    skjermer: ["n-svar", "n-fortell", "n-vist"],
    slutt: "slutt",
    forlat: true,
    // On one phone: «Første er ute», «Fest» (the 18+ question first) besides the default packs, and
    // a game begun – it must be there, untouched, after the match on the net.
    async offline(a) {
      await a.klikk('[data-h="nytt"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="regel"][data-v="forste"]');
      await a.klikk('[data-h="pakke"][data-v="fest"]');
      await a.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
      await a.vent(`document.querySelector('[data-h="pakke"][data-v="fest"]').getAttribute("aria-pressed") === "true"`);
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("kort");
      await a.klikk('[data-h="tilbake"]');
    },
    // Tap an answer, then «Send svaret». Cards 1–3: everyone has (never a story while three are
    // in); card 4: only A has; card 5: only B has; from card 6 on both have.
    async velg(p, sp) {
      const har = sp.nr === 4 ? p.sete === 0 : sp.nr === 5 ? p.sete === 1 : true;
      const v = har ? "1" : "0";
      await p.klikk(`#skjerm [data-h="n-merk"][data-v="${v}"]`);
      t.sjekk((await p.js(`Array.from(document.querySelectorAll('#skjerm [data-h="n-merk"][aria-pressed="true"]')).map((x) => x.dataset.v).join()`)) === v, `${p.navn}: trykket merket ikke svaret ${v}`);
      if (!merket) {
        merket = true;
        await p.bilde("merket");
      }
      await p.klikk("#sladre-send");
    },
    valgt: (sp, sete) => sp.svar[sete] != null,
    resultat: (sp) => sp.fase === "vist",
    // The story: the phone that decides has the two buttons – a good story on card 4, not on card 5.
    async gjor(p, sp) {
      if (sp.fase !== "fortell" || !(await p.finnes('#skjerm .knapp[data-h="n-god"][data-v="1"]'))) return false;
      historier++;
      await t.sov(700);
      await p.klikk(`#skjerm [data-h="n-god"][data-v="${sp.nr % 2 ? 0 : 1}"]`);
      return true;
    },
    nokkel,
    // The story is on every phone, with one phone deciding and the storyteller able to pass; the
    // others wait (their way on comes after 20 s); the result names everyone who was asked – the
    // same on every phone.
    async sjekk(inne, sp) {
      if (sp.ferdig) return;
      if (sp.fase === "fortell") {
        let avgjor = 0;
        for (const p of inne) {
          await p.ventSkjerm("n-fortell");
          if (await p.finnes('#skjerm .knapp[data-h="n-god"][data-v="1"]')) avgjor++;
          else if (p.sete === sp.historie.i) t.sjekk((await p.finnes("#skjerm .dokk .nett-vent")) && (await p.finnes('#skjerm .lenke[data-h="n-god"][data-v="0"]')), `${p.navn} kan ikke stå over sin egen historie`);
          else t.sjekk((await p.finnes("#skjerm .dokk .nett-vent")) && !(await p.finnes('#skjerm [data-h="n-god"], #skjerm [data-h="n-uten"]')), `${p.navn} kan avgjøre eller hoppe over historien med en gang`);
        }
        t.sjekk(avgjor === 1, `${avgjor} mobiler avgjør om historien er god, ikke én`);
        await t.sov(600);
        for (const p of inne) await p.bilde(`historie-${sp.nr}`);
        return;
      }
      if (sp.fase !== "vist") return;
      resultater++;
      for (const p of inne) {
        await p.ventSkjerm("n-vist");
        t.sjekk((await p.antall("#skjerm .sladre-svarliste li")) === sp.siste.med.length, `${p.navn}: resultatet viser ikke ${sp.siste.med.length} spillere`);
        t.sjekk((await p.antall("#skjerm .sladre-svarliste li.har")) === sp.siste.har.length, `${p.navn}: resultatet viser ikke ${sp.siste.har.length} som har gjort det`);
        t.sjekk((await p.finnes("#skjerm .sladre-ute")) === sp.siste.ute.length > 0, `${p.navn}: resultatet sier ikke riktig hvem som er ute`);
      }
      if (sp.siste.ute.length && !ute) {
        // The first one out of lives: the game is over, and the leader has «Til kåringen».
        ute = true;
        t.sjekk(sp.slutt === true, "Første er ute, men spillet er ikke over");
        await t.sov(1200);
        for (const p of inne) await p.bilde("ute");
      }
    },
    async kamp2(inne) {
      for (const p of inne) {
        const sp = await p.spill();
        t.sjekk(sp.leder === 1, `${p.navn}: B leder ikke første kort i kamp 2`);
        t.sjekk(sp.liv.join() === "5,5", `${p.navn}: kamp 2 begynner ikke med fem liv hver (${sp.liv.join()})`);
      }
      t.sjekk(inne.length === 2, "Kamp 2 skulle ha to mobiler");
    },
  });
  t.sjekk(resultater >= 6, `Bare ${resultater} resultater ble vist`);
  t.sjekk(historier === 2, `${historier} historier ble avgjort, ikke to`);
  t.sjekk(ute, "Ingen gikk tom for liv");
}
