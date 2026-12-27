// Globetrotteren on the net: the common course in test/nett-svar.mjs, ten flags.
import { forstTilSvaret } from "../nett-svar.mjs";

export default (t) =>
  forstTilSvaret(t, {
    id: "globetrotteren",
    venterom: /10 land · 45 s per land · flagg/,
    hint: ".gt-netthint",
    async offline(a) {
      await a.klikk('[data-h="oppsett"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="modus"][data-v="flagg"]');
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("spill");
      await a.klikk("#tilbake");
    },
  });
