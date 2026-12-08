// Vinglepetter on the net (test/nett-stem.mjs): three phones choose ☝️ or ✌️ in secret at the same
// time. Nobody's choice can be read on another phone before all have chosen; then every phone
// shows the split and who chose what. B comes back mid-dilemma, one dilemma goes on without C, C
// leaves and the two others play on, ten dilemmas end in the verdict over the group; «Ny kamp»
// lets the next seat lead, and when one of the two leaves, the match is over for the other.
import { stemRom } from "../nett-stem.mjs";

const nokkel = (sp) => [sp.nr, sp.fase, sp.steg, sp.kort, sp.leder, sp.valg, sp.a, sp.b, sp.ute, sp.ferdig, sp.logg];

export default async function (t) {
  let resultater = 0;
  let merket = false;
  await stemRom(t, {
    lagret: "vinglepetter.v1",
    min: 2,
    skjermer: ["n-valg", "n-vist"],
    slutt: "slutt",
    forlat: true,
    // On one phone: «Fest» (the 18+ question first) besides the default packs, ten dilemmas, and
    // a game begun – it must be there, untouched, after the match on the net.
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
    // Tap a half, then «Velg».
    async velg(p, sp, k) {
      const side = "ab"[(p.sete + sp.nr + k.steg) % 2];
      await p.klikk(`#skjerm [data-h="n-merk"][data-v="${side}"]`);
      t.sjekk((await p.js(`Array.from(document.querySelectorAll('#skjerm [data-h="n-merk"][aria-pressed="true"]')).map((x) => x.dataset.v).join()`)) === side, `${p.navn}: trykket merket ikke ${side}`);
      if (!merket) {
        merket = true;
        await p.bilde("merket");
      }
      await p.klikk("#vingle-send");
    },
    valgt: (sp, sete) => sp.valg[sete] != null,
    resultat: (sp) => sp.fase === "vist",
    nokkel,
    // The result: the bar, and one name per choice – the same on every phone.
    async sjekk(inne, sp) {
      if (sp.fase !== "vist" || sp.ferdig) return;
      resultater++;
      const valgt = sp.siste.med.filter((i) => sp.siste.valg[i] != null).length;
      for (const p of inne) {
        await p.ventSkjerm("n-vist");
        t.sjekk(await p.finnes("#skjerm .vingle-stolpe"), `${p.navn}: resultatet har ingen fordeling`);
        t.sjekk((await p.antall("#skjerm .vingle-valgte li")) === valgt, `${p.navn}: resultatet viser ikke ${valgt} navn`);
      }
    },
    async kamp2(inne) {
      for (const p of inne) t.sjekk((await p.spill()).leder === 1, `${p.navn}: B leder ikke første dilemma i kamp 2`);
      t.sjekk(inne.length === 2, "Kamp 2 skulle ha to mobiler");
    },
  });
  t.sjekk(resultater >= 10, `Bare ${resultater} resultater ble vist`);
}
