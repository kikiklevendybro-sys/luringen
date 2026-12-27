// Bableren on the net: the common course in test/nett-svar.mjs, with the adult pack chosen on A's phone
// (it must never be in the room) and five cards of 45 s.
import { forstTilSvaret } from "../nett-svar.mjs";

export default (t) =>
  forstTilSvaret(t, {
    id: "bableren",
    venterom: /5 kort · 45 s per kort · Stigende · uten 18\+-pakken/,
    hint: ".bab-hint",
    avskrift: (k) => k.b,
    start: (sp) => t.sjekk(!sp.pakker.includes("voksen"), "18+-pakken er med i rommet"),
    async offline(a) {
      await a.klikk('[data-h="nytt"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="runder"][data-v="-1"]');
      await a.klikk('[data-h="tid"][data-v="60"]');
      await a.klikk('[data-h="pakke"][data-v="voksen"]');
      await a.klikk('#ark [data-h="ark-svar"][data-v="ja"]', 300);
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("gi");
      await a.klikk("#tilbake");
    },
  });
