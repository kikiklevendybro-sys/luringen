// Bedreviteren on the net: A has a quiz saved on the phone and makes a room; B and C join and A
// starts; a fourth phone is told the match has begun. The same question is on every phone; each
// taps its own answer (or «Jeg vet ikke») and no phone shows the right answer, who got it or
// another phone's choice before all three are in; then every phone has the right answer, who got
// it and the fun fact, and only the host has «Neste spørsmål». Once the host shows the answer
// while the last phone's answer is on its way (into a line that has just died): it does not count,
// and that phone is told it came too late. B closes its tab mid-question and comes back; after ten
// questions every phone is on «Kåringen»; «Ny kamp» gives new questions. Then a room with the
// host's clock: a phone that does nothing answers «vet ikke» by itself when its twenty seconds are
// out; B's line goes and it sleeps through «Neste spørsmål» – back on the line its clock for the
// new question runs, and answers for it when it is out; C leaves mid-match; B answers with a dead
// line and reloads after its clock ran out – its answer goes, not «vet ikke»; A and B play on to
// the end.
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
  let forSent = false; // an answer that crossed «Vis svaret nå» was told so
  let sovet = false; // a phone slept through «Neste spørsmål» and got its clock
  let lastet = false; // an answer given with a dead line went after a reload

  // The line of this phone dies quietly: what it sends from now on goes nowhere (what the others
  // send still comes in).
  const dodLinje = (p) => p.js(`(() => { window.__ekteSend = WebSocket.prototype.send; window.__slukt = 0; WebSocket.prototype.send = function (m) { window.__ws = this; if (m !== "ping") window.__slukt += 1; }; })()`);
  // … and the phone notices (close code 1006, as a dead line gives) and connects again.
  const linjeTilbake = (p) => p.js(`(() => { WebSocket.prototype.send = window.__ekteSend; const ws = window.__ws; ws.onclose(new CloseEvent("close", { code: 1006 })); ws.close(); })()`);
  const valgSel = (v) => (v < 0 ? '#skjerm .dokk [data-h="n-svar"][data-v="-1"]' : `#skjerm .bw-valgliste [data-h="n-svar"][data-v="${v}"]`);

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
          // The host shows the answer without the last phone (only the host has the link) – whose
          // answer is on its way just then, into a line that has died. The answer does not count,
          // and that phone is told it came too late (the others see nothing of it).
          const a = pa(0);
          const sist = mangler[0];
          await a.vent(`document.querySelector('#skjerm [data-h="n-vis"]')`, 8000);
          t.sjekk(!(await pa(1).finnes('#skjerm [data-h="n-vis"]')), "B har «Vis svaret nå»");
          await a.bilde("venter-paa-en");
          await dodLinje(sist);
          await sist.klikk(valgSel(await sist.js(RIKTIG)));
          await sist.vent(`window.__slukt >= 1 && document.querySelector("#skjerm .bw-laast")`, 5000).catch(() => t.feil(`${sist.navn} sendte ikke svaret sitt`));
          await ctx.klar(a);
          await a.klikk('#skjerm [data-h="n-vis"]');
          for (const p of tlf) await p.vent(`Rusj.S.spill.fase === "svar"`, 8000);
          t.sjekk((await a.spill()).inn[sist.sete] == null, "Den som ikke rakk å svare, fikk et svar likevel");
          await sist.vent(`document.querySelector("#skjerm .bw-dom.sent")`, 5000).catch(() => t.feil(`${sist.navn} får ikke vite at svaret kom for sent`));
          const dom = await sist.js(`(document.querySelector("#skjerm .bw-dom") || {}).innerText || ""`);
          if (t.norsk) t.sjekk(/Svaret ditt kom for sent/.test(dom) && /Spiller 1 viste fasiten før det kom fram\./.test(dom) && !/Ingen poeng/.test(dom), `${sist.navn}: «${dom.replace(/\s+/g, " ")}»`);
          for (const p of tlf) if (p !== sist) t.sjekk(!(await p.finnes("#skjerm .bw-dom.sent")), `${p.navn} får også «for sent»`);
          await sist.bilde("for-sent");
          // The line is back: nothing more is sent for the question that is closed.
          await linjeTilbake(sist);
          await sist.vent("Rusj.nett.tilkoblet()", 20000).catch(() => t.feil(`${sist.navn} kom ikke på nett igjen`));
          await t.sov(600);
          t.sjekk((await a.spill()).inn[sist.sete] == null && (await a.spill()).fase === "svar" && (await sist.finnes("#skjerm .bw-dom.sent")), "Svaret som kom for sent, ble sendt likevel – eller beskjeden ble borte");
          forSent = true;
          vist = true;
          return true;
        }
        if (valg.klokke && tidUte && !sovet && mangler.length === tlf.length && tlf.length === 3) {
          // B answers, and then its line goes for good (no new one to be had): it sleeps through
          // the others' answers, the reveal and «Neste spørsmål».
          const [a, b, c] = [pa(0), pa(1), pa(2)];
          await b.js(`(() => { window.__ekteSend = WebSocket.prototype.send; WebSocket.prototype.send = function (m) { window.__ws = this; return window.__ekteSend.call(this, m); }; })()`);
          await ctx.klar(b);
          await b.klikk(valgSel(await b.js(RIKTIG)));
          await a.vent(`Rusj.S.spill.inn[1] != null`, 8000);
          await b.js(`(() => {
            window.__EkteWS = window.WebSocket;
            window.__EkteWS.prototype.send = window.__ekteSend;
            window.WebSocket = function () { throw new Error("ingen linje"); };
            const ws = window.__ws;
            ws.onclose(new CloseEvent("close", { code: 1006 }));
            ws.close();
          })()`);
          for (const p of [a, c]) {
            await ctx.klar(p);
            await p.klikk(valgSel(await p.js(RIKTIG)));
            await a.vent(`Rusj.S.spill.inn[${p.sete}] != null || Rusj.S.spill.fase === "svar"`, 8000);
          }
          await a.vent(`document.querySelector('#skjerm [data-h="n-neste"]')`, 8000);
          await ctx.klar(a);
          await a.klikk('#skjerm [data-h="n-neste"]');
          for (const p of [a, c]) await p.vent(`Rusj.S.spill.nr === ${sp.nr + 1} && Rusj.S.spill.fase === "sporsmal"`, 8000);
          t.sjekk((await b.spill()).nr === sp.nr && !(await b.js("Rusj.nett.tilkoblet()")), "B fikk med seg neste spørsmål uten linje");
          // The line is back. The kit replays what B missed and redraws the question screen that
          // was there: the new question's clock must run on it – nobody enters a screen here.
          await b.js(`(() => { window.WebSocket = window.__EkteWS; window.dispatchEvent(new Event("online")); })()`);
          await b.vent(`Rusj.nett.tilkoblet() && Rusj.S.spill.nr === ${sp.nr + 1} && Rusj.S.spill.fase === "sporsmal"`, 20000).catch(() => t.feil("B kom ikke tilbake til det nye spørsmålet"));
          await b.vent(`document.querySelector("#skjerm #bw-klokke") && Rusj.timer("bw-klokke") && Rusj.timer("bw-klokke").kjorer`, 3000).catch(() => t.feil("Klokka hos B står stille etter at linja kom tilbake"));
          const tid1 = Number(await b.js(`document.querySelector("#bw-klokke .bw-tid").textContent`));
          await t.sov(2200);
          const tid2 = Number(await b.js(`(document.querySelector("#bw-klokke .bw-tid") || {}).textContent`));
          t.sjekk(tid1 > 14 && tid1 <= 20 && tid2 < tid1, `Klokka hos B teller ikke ned etter at linja kom tilbake (${tid1} → ${tid2})`);
          await b.bilde("klokke-etter-linjebrudd");
          // A and C answer; B taps nothing: its own clock answers «vet ikke» when it is out.
          for (const p of [a, c]) {
            if (!(await p.finnes(valgSel(0)))) continue; // (its clock ran out meanwhile)
            await ctx.klar(p);
            await p.klikk(valgSel(await p.js(RIKTIG)));
          }
          await a.vent(`Rusj.S.spill.fase === "svar"`, 30000).catch(() => t.feil("B sin klokke svarte aldri for den"));
          const etter = await a.spill();
          t.sjekk(etter.nr === sp.nr + 1 && etter.inn[1] === -1, `B sin klokke skulle svare «vet ikke» (${JSON.stringify(etter.inn)})`);
          await ctx.likt(a, "at B sov seg gjennom «Neste spørsmål»");
          sovet = true;
          return true;
        }
        if (valg.klokke && sovet && !lastet && mangler.length === tlf.length && tlf.length === 2) {
          // B taps its answer with a dead line, and loads the page again when its twenty seconds
          // are long out: it is that answer that goes to the room, not «vet ikke» from the clock.
          const [a, b] = [pa(0), pa(1)];
          const v = await b.js(RIKTIG);
          await dodLinje(b);
          await b.klikk(valgSel(v));
          await b.vent(`window.__slukt >= 1 && document.querySelector("#skjerm .bw-laast")`, 5000).catch(() => t.feil("B sendte ikke svaret sitt"));
          t.sjekk((await b.js("Rusj.nett.hemmelig().v")) === v && (await a.spill()).inn[1] == null, "Svaret B skylder, ligger ikke på mobilen (eller kom fram gjennom en død linje)");
          await b.js(`Rusj.nett.hemmelig(Object.assign({}, Rusj.nett.hemmelig(), { slutt: Date.now() - 5000 }))`);
          // (the tab is closed and the game opened again, as t.gjenoppkoble does it)
          await b.js("location.href = 'about:blank'");
          await t.sov(1200);
          await b.lastSide(b.side, "document.querySelector('#skjerm h1')");
          await b.vent("window.Rusj && Rusj.nett && Rusj.nett.aktiv()", 15000);
          await a.vent(`Rusj.S.spill.inn[1] != null || Rusj.S.spill.nr !== ${sp.nr}`, 10000).catch(() => t.feil("Svaret til B kom aldri fram etter omlastingen"));
          const etter = await a.spill();
          t.sjekk(etter.nr === sp.nr && etter.inn[1] === v, `B sitt svar etter omlasting skulle være ${v}, ble ${JSON.stringify(etter.inn)}`);
          t.sjekk(await b.finnes("#skjerm .bw-laast"), "B blir spurt på nytt etter omlasting");
          await b.bilde("svar-etter-omlasting");
          lastet = true;
          return true;
        }
        const p = mangler[0];
        await p.ventSkjerm("sporsmal");
        const v = svarFor(p.sete, sp.nr, await p.js(RIKTIG));
        const sel = valgSel(v);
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
  t.sjekk(vist && forSent && skjult > 20 && fasit >= 2, `For lite testet: vist uten å vente ${vist}, for sent ${forSent}, skjult sjekket ${skjult}, fasit ${fasit}`);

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
  t.sjekk(tidUte && sovet && lastet, `For lite testet med klokke: tiden ute ${tidUte}, sov gjennom neste ${sovet}, svar etter omlasting ${lastet}`);
}
