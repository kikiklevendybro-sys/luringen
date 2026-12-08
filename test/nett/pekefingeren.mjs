// Pekefingeren on the net (test/nett-stem.mjs): three phones point in secret at the same time.
// Nobody's finger can be read on another phone before all have pointed; then every phone shows who
// got how many fingers and from whom. B comes back mid-card, one card goes on without C, the
// leader goes round, ten cards end in «Kåringen»; «Ny kamp» lets the next seat lead, and when one
// of the three leaves, the match is over for all (the game needs three).
import { stemRom } from "../nett-stem.mjs";

const nokkel = (sp) => [sp.nr, sp.fase, sp.steg, sp.kort, sp.leder, sp.pek, sp.poeng, sp.ute, sp.ferdig, sp.siste && [sp.siste.vinnere, sp.siste.fingre, sp.siste.pek]];

export default async function (t) {
  let resultater = 0;
  let delt = 0;
  await stemRom(t, {
    lagret: "pekefingeren.v1",
    min: 3,
    skjermer: ["n-pek", "n-vist"],
    slutt: "slutt",
    // On one phone: «Fest» (the 18+ question first) besides the default packs, ten cards, and a
    // game begun – it must be there, untouched, after the match on the net.
    async offline(a) {
      await a.klikk('[data-h="nytt"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="pakke"][data-v="fest"]');
      await a.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
      await a.vent(`document.querySelector('[data-h="pakke"][data-v="fest"]').getAttribute("aria-pressed") === "true"`);
      await a.klikk('[data-h="lengde"][data-v="10"]');
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("kort");
      await a.klikk('[data-h="tilbake"]');
    },
    // Tap a seat (oneself too, now and then), then «Pek».
    async velg(p, sp, k) {
      const valg = await p.js(`Array.from(document.querySelectorAll('#skjerm [data-h="n-merk"]')).map((x) => Number(x.dataset.v))`);
      const mot = valg[(p.sete + sp.nr + k.steg) % valg.length];
      await p.klikk(`#skjerm [data-h="n-merk"][data-v="${mot}"]`);
      t.sjekk((await p.js(`document.querySelectorAll('#skjerm [data-h="n-merk"][aria-pressed="true"]').length`)) === 1, `${p.navn}: trykket merket ikke én spiller`);
      await p.klikk("#peke-send");
    },
    valgt: (sp, sete) => sp.pek[sete] != null,
    resultat: (sp) => sp.fase === "vist",
    nokkel,
    // The result: one row per player who got a finger, the same on every phone.
    async sjekk(inne, sp) {
      if (sp.fase !== "vist" || sp.ferdig) return;
      resultater++;
      if (sp.siste.vinnere.length > 1) delt++;
      const rader = sp.siste.fingre.filter((n) => n > 0).length;
      for (const p of inne) {
        await p.ventSkjerm("n-vist");
        t.sjekk((await p.antall("#skjerm .peke-fingre li")) === rader, `${p.navn}: resultatet viser ikke ${rader} rader med fingrer`);
        t.sjekk((await p.antall("#skjerm .peke-kaaret-figurer .avatar")) === sp.siste.vinnere.length, `${p.navn}: feil antall vinnere i rampelyset`);
      }
    },
    async kamp2(inne) {
      for (const p of inne) t.sjekk((await p.spill()).leder === 1, `${p.navn}: B leder ikke første kort i kamp 2`);
    },
  });
  t.sjekk(resultater >= 10, `Bare ${resultater} resultater ble vist`);
}
