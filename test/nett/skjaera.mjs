// Skjæra on the net: A has a level going on the phone and makes a room; B and C join and A starts;
// a fourth phone is told the match has begun. The same board is on every phone; each looks, is
// robbed and guesses by itself, and no phone shows the answer, the points or a mark for another
// phone's guess before everyone has guessed. On the first board C lets its seconds run out; on
// the second the host shows the answer while the last phone's guesses are on their way (into a
// line that has just died): they do not count, and that phone is told so; on the third B closes its tab while
// it guesses and comes back to the robbed board (not to a new look). A and B share the lead, so a
// harder tie-break board follows that C only watches. «Ny kamp» gives new boards. Then a room with
// the host's own level: B reloads between its two guesses and keeps the first, C leaves mid-match,
// and A and B play on to the end.
import { hintRom } from "../nett-hint.mjs";

const nokkel = (sp) => [sp.nr, sp.fase, sp.runde, sp.omkamp, sp.ko, sp.inn, sp.poeng, sp.rundePoeng, sp.ute, sp.steg, sp.ferdig, sp.b.niva, sp.b.brett, sp.b.stjalet, sp.b.plass, sp.b.valg];
const tatt = (sp) => sp.b.stjalet.map((p) => sp.b.brett[p]);
const bom = (sp) => sp.b.valg.filter((x) => !tatt(sp).includes(x));
// What this phone has on the board on the table (null: it is somewhere else).
const lokal = (p, nr) =>
  p.js(`(() => {
    const sp = Rusj.S.spill;
    if (Rusj.S.skjerm !== "brett" || !sp || sp.nr !== ${nr}) return null;
    const q = (s) => document.querySelectorAll("#skjerm " + s).length;
    return {
      fase: sp.b.fase,
      gjett: sp.b.gjett.slice(),
      klar: q('[data-h="klar"]') > 0,
      valg: q(".skj-valg:not([disabled])"),
      merket: q(".skj-valg.rett, .skj-valg.feil"),
      luker: q(".skj-luke.rett, .skj-luke.feil"),
      hull: q(".skj-rute.tom"),
      fasit: q(".skj-svar, .skj-tok, .skj-ting.var-tatt") + [...document.querySelectorAll("#skjerm .skj-poengrad em")].filter((el) => el.textContent.trim().startsWith("+")).length,
      ting: [...document.querySelectorAll("#skjerm .skj-brett [data-ting]")].map((el) => Number(el.dataset.ting)),
    };
  })()`);

export default async function (t) {
  let skjult = 0;
  let fasit = 0;

  // While they look and guess: no phone has the answer, the points of the board, or more marks
  // than its own guesses; and once it is robbed, what it has not found is not on its board.
  async function hemmelig(tlf, sp) {
    if (sp.fase !== "brett") return;
    for (const p of tlf) {
      const d = await lokal(p, sp.nr);
      if (!d || d.fase === "svar" || (await p.js(`Rusj.S.spill.fase !== "brett" || Rusj.S.spill.nr !== ${sp.nr}`))) continue;
      if (d.fasit) t.feil(`${p.navn} har svaret eller poengene på skjermen før alle har gjettet`);
      if (d.merket > d.gjett.length || d.luker > d.gjett.length) t.feil(`${p.navn} viser flere gjett enn sine egne (${d.merket}/${d.luker} mot ${d.gjett.length})`);
      if (d.fase === "finn" || d.fase === "levert") {
        const skjulte = tatt(sp).filter((x) => !d.gjett.includes(x));
        if (skjulte.some((x) => d.ting.includes(x))) t.feil(`${p.navn} har noe skjæra tok liggende på brettet`);
        if (d.hull !== skjulte.length) t.feil(`${p.navn}: ${d.hull} tomme plasser, ventet ${skjulte.length}`);
      }
      skjult++;
    }
  }

  // One step of a match. plan: { gjett(sete, sp, l) → the things that phone guesses, in order (null:
  // not now), selv(sete, sp) → it is left to its own seconds, for(tlf, sp, ctx, lokale) → true when a
  // special step was taken }
  const lagSteg = (plan) =>
    async function steg(tlf, sp, ctx) {
      const pa = (s) => tlf.find((p) => p.sete === s);
      if (sp.fase === "svar") {
        // The answer is out on every phone; only the leader has the way on.
        const leder = pa(await tlf[0].js("Rusj.app.nett.tur(Rusj.S)"));
        if (!leder) return false;
        await leder.vent(`document.querySelector('#skjerm [data-h="n-neste"]')`, 15000);
        if (fasit++ < 2 || sp.omkamp) {
          for (const p of tlf) {
            await p.vent(`document.querySelector("#skjerm .skj-svar") && document.querySelectorAll("#skjerm .skj-rute.tom").length === 0`, 15000).catch(() => t.feil(`${p.navn} fikk ikke svaret`));
            if (p !== leder) t.sjekk(!(await p.finnes('#skjerm [data-h="n-neste"]')), `${p.navn} kan gå videre uten å lede`);
            const pluss = await p.js(`[...document.querySelectorAll("#skjerm .skj-poengrad em")].map((el) => el.textContent.trim())`);
            const venter = tlf.filter((q) => sp.ko.includes(q.sete) && sp.inn[q.sete] != null).map((q) => `+${sp.rundePoeng[q.sete]}`);
            t.sjekk(JSON.stringify(pluss) === JSON.stringify(venter), `${p.navn}: poengraden viser ${JSON.stringify(pluss)}, ventet ${JSON.stringify(venter)}`);
            await p.bilde(sp.omkamp ? "omkamp-fasit" : "fasit");
          }
        }
        await ctx.klar(leder);
        await leder.klikk('#skjerm [data-h="n-neste"]');
        await leder.vent(`Rusj.S.spill.steg === ${sp.steg + 1}`, 8000);
        return true;
      }
      const lokale = new Map();
      for (const p of tlf) lokale.set(p, await lokal(p, sp.nr));
      // Everyone gets going with «Jeg er klar!» (the plan may leave a phone to its own seconds).
      let klare = 0;
      for (const p of tlf) {
        const l = lokale.get(p);
        if (!l || l.fase !== "se" || !l.klar || (plan.selv && plan.selv(p.sete, sp))) continue;
        await p.klikk('#skjerm [data-h="klar"]');
        klare++;
      }
      if (klare) return true;
      if (plan.for && (await plan.for(tlf, sp, ctx, lokale))) return true;
      for (const p of tlf) {
        const l = lokale.get(p);
        if (!sp.ko.includes(p.sete) || sp.inn[p.sete] != null || !l || l.fase !== "finn" || !l.valg) continue;
        const mine = plan.gjett(p.sete, sp, l);
        if (!mine) continue;
        const x = mine[l.gjett.length];
        const siste = l.gjett.length + 1 >= sp.b.stjalet.length;
        if (siste) await ctx.klar(p);
        await p.klikk(`#skjerm .skj-valg[data-v="${x}"]`);
        await p.vent(`Rusj.S.spill.nr !== ${sp.nr} || Rusj.S.spill.fase !== "brett" || Rusj.S.spill.b.gjett.length > ${l.gjett.length}`, 8000);
        if (siste) await p.vent(`Rusj.S.spill.nr !== ${sp.nr} || Rusj.S.spill.fase !== "brett" || Rusj.S.spill.inn[${p.sete}] != null`, 8000);
        else await t.sov(p.sete === 0 ? 800 : 250); // (a thing that was found flies home before the next tap counts)
        return true;
      }
      return false;
    };

  // ---------- Three phones: the clock, the host's «Vis svaret nå», a reload, a tie-break that C watches ----------
  let klokkeGikk = false;
  let vist = false;
  let koblNa = false;
  let sjekketB = false;
  let saaPa = false;
  let forste = null;
  await hintRom(t, {
    antall: 3,
    lagret: "skjaera.v1",
    async offline(a) {
      await a.klikk('[data-h="alene"]');
      await a.ventSkjerm("nivaer");
      await a.klikk('#skjerm .dokk [data-h="niva"]');
      await a.ventSkjerm("brett");
      await a.klikk("#tilbake");
    },
    steg: lagSteg({
      // A finds everything. B too – but only one of the two on the tie-break board (and on the
      // third board it waits to be reloaded first). C is wrong, and never guesses on the second board.
      gjett(sete, sp) {
        if (sete === 0) return tatt(sp);
        if (sete === 1) return sp.nr === 2 && !sjekketB ? null : sp.omkamp ? [tatt(sp)[0], bom(sp)[0]] : tatt(sp);
        return sp.nr === 1 ? null : bom(sp);
      },
      // On the first board C taps nothing: its seconds run out and the magpie comes by itself.
      selv: (sete, sp) => sete === 2 && sp.nr === 0,
      async for(tlf, sp, ctx, lokale) {
        const [a, b, c] = tlf;
        forste = forste || JSON.stringify(sp.b.brett);
        if (sp.nr === 0 && !klokkeGikk && lokale.get(c) && lokale.get(c).fase === "finn") klokkeGikk = true;
        if (sp.nr === 1 && !vist && sp.inn[0] != null && sp.inn[1] != null && lokale.get(c) && lokale.get(c).fase === "finn") {
          // The host shows the answer without the last phone (only the host has the link) – whose
          // guesses are on their way just then, into a line that has died. They do not count, and
          // that phone is told they came too late (it found everything, and gets no points).
          await a.vent(`document.querySelector('#skjerm [data-h="n-vis"]')`, 8000);
          t.sjekk(!(await b.finnes('#skjerm [data-h="n-vis"]')), "B har «Vis svaret nå»");
          await a.bilde("venter-paa-en");
          await c.js(`(() => { window.__ekteSend = WebSocket.prototype.send; window.__slukt = 0; WebSocket.prototype.send = function (m) { window.__ws = this; if (m !== "ping") window.__slukt += 1; }; })()`);
          for (const [k, x] of tatt(sp).entries()) {
            await c.klikk(`#skjerm .skj-valg[data-v="${x}"]`);
            await c.vent(`Rusj.S.spill.b.gjett.length > ${k}`, 8000);
            await t.sov(300);
          }
          await c.vent(`window.__slukt >= 1 && Rusj.S.spill.b.fase === "levert"`, 8000).catch(() => t.feil("C sendte ikke gjettene sine"));
          await ctx.klar(a);
          await a.klikk('#skjerm [data-h="n-vis"]');
          for (const p of tlf) await p.vent(`Rusj.S.spill.fase === "svar"`, 8000);
          const etter = await a.spill();
          t.sjekk(etter.inn[2] == null && etter.poeng[2] === 0, "Den som ikke rakk å gjette, fikk et svar likevel");
          await c.vent(`document.querySelector("#skjerm .skj-svar")`, 8000).catch(() => t.feil("C fikk ikke svaret da verten viste det"));
          const sagt = await c.js(`(document.querySelector("#skjerm .skj-svar .skj-pluss") || {}).textContent || ""`);
          t.sjekk(!(await c.finnes("#skjerm .skj-valg:not([disabled])")) && !!sagt && !/\d/.test(sagt), `C kan fortsatt gjette, fikk poeng, eller får ikke vite at gjettene kom for sent («${sagt}»)`);
          if (t.norsk) t.sjekk(sagt === "Svaret ditt kom for sent", `C: «${sagt}»`);
          for (const p of [a, b]) t.sjekk(/\d/.test(await p.js(`(document.querySelector("#skjerm .skj-svar .skj-pluss") || {}).textContent || ""`)), `${p.navn} ser ikke poengene sine`);
          await c.bilde("for-sent");
          // The line is back: nothing more is sent for the board that is closed.
          await c.js(`(() => { WebSocket.prototype.send = window.__ekteSend; const ws = window.__ws; ws.onclose(new CloseEvent("close", { code: 1006 })); ws.close(); })()`);
          await c.vent("Rusj.nett.tilkoblet()", 20000).catch(() => t.feil("C kom ikke på nett igjen"));
          await t.sov(600);
          t.sjekk((await a.spill()).inn[2] == null && (await a.spill()).fase === "svar", "Gjettene som kom for sent, ble sendt likevel");
          vist = true;
          return true;
        }
        if (sp.nr === 2 && !koblNa && sp.inn[0] != null && sp.inn[1] == null && lokale.get(b) && lokale.get(b).fase === "finn") {
          koblNa = true; // B closes its tab and comes back before the next step
          return true;
        }
        if (koblNa && !sjekketB && sp.nr === 2) {
          // B is back on the robbed board: the options, the empty place – and no new seconds to look.
          await b.ventSkjerm("brett");
          const l = await lokal(b, 2);
          t.sjekk(l && l.fase === "finn" && l.valg === sp.b.valg.length && l.hull === 1 && !l.klar, `B fikk se brettet på nytt etter gjenoppkobling (${JSON.stringify(l)})`);
          t.sjekk(!(await b.finnes("#skjerm .skj-tid")), "B har klokka for å se på nytt");
          sjekketB = true;
          return true;
        }
        if (sp.omkamp && !saaPa && lokale.get(c) && lokale.get(c).fase === "levert") {
          // The tie-break is between A and B: C has the robbed board and nothing to tap.
          t.sjekk(JSON.stringify(sp.ko) === "[0,1]", `Omkampen er mellom ${JSON.stringify(sp.ko)}`);
          t.sjekk((await c.finnes("#skjerm .skj-nett-venter")) && !(await c.finnes("#skjerm .skj-valg")), "C kan gjette i en omkamp den ikke er med i");
          await c.bilde("ser-paa-omkampen");
          saaPa = true;
          return true;
        }
        return false;
      },
    }),
    hemmelig,
    nokkel,
    gjenoppkoble: () => koblNa,
    async kamp2(tlf) {
      for (const p of tlf) {
        const sp = await p.spill();
        t.sjekk(sp.nr === 0 && sp.omkamp === 0 && sp.poeng.every((x) => x === 0), `${p.navn}: kamp 2 starter ikke på nytt`);
        t.sjekk(JSON.stringify(sp.b.brett) !== forste, `${p.navn}: kamp 2 har det samme brettet`);
        await p.ventSkjerm("brett");
      }
    },
  });
  t.sjekk(klokkeGikk, "Klokka til C gikk aldri ut av seg selv");
  t.sjekk(vist && sjekketB && saaPa, `For lite testet: vist uten å vente ${vist}, B tilbake ${sjekketB}, C så på omkampen ${saaPa}`);
  t.sjekk(skjult > 20 && fasit >= 4, `For lite testet: skjult sjekket ${skjult}, fasit ${fasit}`);

  // ---------- The host's own level; B reloads between two guesses; C leaves ----------
  let kobl2 = false;
  let sjekket2 = false;
  let gaaNa = false;
  await hintRom(t, {
    antall: 3,
    merke: "2",
    async forbered(a) {
      await a.js(
        `localStorage.setItem(${JSON.stringify(t.nokkel("skjaera.v1"))}, JSON.stringify({ antall: 3, oppsett: { niva: "middels", runder: 3, sammen: "rop", alene: "nivaer", jul: true }, stjerner: [], langt: { rekord: 0, spilt: 0 }, spill: null }))`,
      );
      await a.lastSide(a.side, "document.querySelector('#skjerm h1')");
    },
    steg: lagSteg({
      // A finds everything. B misses the second thing on the board with two – after A, and with a
      // reload between its two guesses. C finds the first board's and is gone before it guesses again.
      gjett(sete, sp, l) {
        if (sete === 0 || sp.nr !== 1) return tatt(sp);
        if (sete === 2) return null;
        return sp.inn[0] == null || (l.gjett.length === 1 && !sjekket2) ? null : [tatt(sp)[0], bom(sp)[0]];
      },
      async for(tlf, sp, ctx, lokale) {
        const b = tlf[1];
        if (sp.nr === 0 && sp.inn.every((x) => x == null) && !sjekket2) {
          const sesong = await tlf[0].js(`(() => { const [, m, d] = Rusj.dag().tekst.split("-").map(Number); return m === 11 || m === 12 || (m === 1 && d <= 6); })()`);
          t.sjekk(sp.start === 3 && sp.b.niva === 3 && sp.jul === sesong, `Rommet har ikke vertens oppsett (start ${sp.start}, jul ${sp.jul}, sesong ${sesong})`);
        }
        if (sp.nr === 1 && !kobl2 && sp.inn[0] != null && lokale.get(b) && lokale.get(b).gjett.length === 1) {
          t.sjekk(sp.b.stjalet.length === 2, "Brett 2 på middels skal ha to ting å finne");
          kobl2 = true; // B closes its tab with one guess used
          return true;
        }
        if (kobl2 && !sjekket2) {
          // B is back with its first guess in place and one guess left.
          await b.ventSkjerm("brett");
          const l = await lokal(b, 1);
          t.sjekk(l && l.fase === "finn" && l.gjett.length === 1 && l.gjett[0] === tatt(sp)[0] && l.luker === 1 && l.hull === 1 && l.merket === 1, `B mistet gjettet sitt etter gjenoppkobling (${JSON.stringify(l)})`);
          sjekket2 = true;
          gaaNa = true; // C leaves before the next step
          return true;
        }
        return false;
      },
    }),
    hemmelig,
    nokkel,
    gjenoppkoble: () => kobl2,
    forlat: {
      hvem: 2,
      nar: () => gaaNa,
      async etter(tlf) {
        const sp = await tlf[0].spill();
        t.sjekk(sp.ute.includes(2) && !sp.ferdig && sp.nr === 1 && sp.fase === "brett", "C er ikke tatt ut av kampen, eller kampen stoppet");
      },
    },
  });
  t.sjekk(sjekket2, "B ble aldri lastet på nytt mellom to gjett");
}
