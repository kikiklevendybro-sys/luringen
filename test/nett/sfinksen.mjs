// Sfinksen on the net: the common course in test/nett-svar.mjs, ten riddles.
import { forstTilSvaret } from "../nett-svar.mjs";

export default (t) =>
  forstTilSvaret(t, {
    id: "sfinksen",
    venterom: /10 gåter · 60 s per gåte/,
    hint: ".sx-hint",
    async offline(a) {
      await a.klikk('[data-h="nytt"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("kort");
      await a.klikk("#tilbake");
    },
  });
