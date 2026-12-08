// Bingoballen on the net: A has a number bingo going on the phone and makes a room; B and C join
// and A starts; a fourth phone is told the match has begun. The room is the caller: A taps for
// every ball, and it rolls in on every phone. Each phone has a card of its own – no phone shows
// another phone's card – and marks its numbers by hand. B marks a row it does not have and taps
// «BINGO!»: every phone is told (over its buttons) it was wrong and how much is missing, and the
// game goes on. B
// closes its tab and comes back to its card with its marks. C looks at the board (the sheet keeps
// up with the next ball). Nobody shouts before two cards have a line: then one of them shouts and
// wins «én rekke» on every phone, the other taps «BINGO!» into a line that has just died (its
// phone says the shout is being sent), and A plays on for two lines before that shout gets there
// (every phone says so). When the line is back the shout goes by itself and still counts: two
// winners of the line, and the game goes on for two lines. Then A ends at «Kåringen». «Ny kamp»
// gives new cards and a new order. Then a room of four where D leaves mid-match and the three
// others play on to the first line.
import { hintRom } from "../nett-hint.mjs";

const nokkel = (sp) => sp; // (everything in the room's state is shared: the marks never get there)
// What this phone has on the screen of the match (null: it is somewhere else).
const lokal = (p) =>
  p.js(`(() => {
    const sp = Rusj.S.spill;
    if (Rusj.S.skjerm !== "n-spill" || !sp || !Rusj.S.gjest) return null;
    const alle = (s) => [...document.querySelectorAll(s)];
    const ruter = alle("#skjerm .bb-brett .bb-rute");
    const knapp = document.querySelector("#bb-bingo");
    const melding = document.querySelector("#bb-nett-melding");
    const brett = document.querySelector("#skjerm .bb-brett");
    // (The dock's own box starts with a see-through edge: what counts is the first thing in it.)
    const dokk = [...document.querySelectorAll("#skjerm .dokk > *")].find((el) => el.getBoundingClientRect().height > 0);
    return {
      sete: Rusj.nett.meg(),
      trukket: sp.trukket,
      celler: Array.from(Rusj.app.kjerne.tallbrett(sp.fro, Rusj.nett.meg())),
      andre: Array.from({ length: sp.antall }, (_, i) => i).filter((i) => i !== Rusj.nett.meg()).map((i) => Array.from(Rusj.app.kjerne.tallbrett(sp.fro, i)).join()),
      merket: Rusj.S.gjest.merket.slice().sort((x, y) => x - y),
      dom: ruter.map((el) => (el.classList.contains("fri") ? 0 : Number(el.textContent))),
      domMerket: ruter.map((el, i) => (el.classList.contains("merket") ? i : -1)).filter((i) => i >= 0),
      brett: alle(".bb-brett").length,
      kanRope: !!knapp && !knapp.disabled,
      trekk: alle('#skjerm [data-h="n-trekk"]').length,
      videre: alle('#skjerm [data-h="n-videre"]').length,
      slutt: alle('#skjerm [data-h="n-slutt"]').length,
      melding: melding ? melding.textContent.trim() : "",
      viktig: !!melding && !!melding.textContent.trim() && melding.getBoundingClientRect().height > 0 && !!melding.closest(".dokk"),
      ball: (document.querySelector("#bb-nett-topp .bb-ball.mellom b") || {}).textContent || "",
      teller: (document.querySelector("#bb-nett-topp .bb-teller b") || {}).textContent || "",
      stempel: alle("#bb-nett-topp .bb-nett-bingo .stempel").length,
      maal: (document.querySelector("#bb-nett-topp .bb-maal b") || {}).textContent || "",
      overDokken: !brett || !dokk || brett.getBoundingClientRect().bottom <= dokk.getBoundingClientRect().top + 1,
    };
  })()`);

export default async function (t) {
  let sjekketBrett = 0;
  let baller = 0;

  // On every step: a phone shows one card, its own – never another seat's – and the room's state
  // holds no marks.
  async function hemmelig(tlf, sp) {
    if (sp.ferdig) return;
    t.sjekk(!JSON.stringify(sp).includes("merket"), "Rommets tilstand har merker i seg");
    for (const p of tlf) {
      const l = await lokal(p);
      if (!l) continue;
      if (l.brett !== 1) t.feil(`${p.navn} har ${l.brett} brett på skjermen`);
      if (l.dom.join() !== l.celler.join()) t.feil(`${p.navn} viser ikke sitt eget brett`);
      if (l.andre.includes(l.dom.join())) t.feil(`${p.navn} viser brettet til en annen mobil`);
      if (l.domMerket.join() !== l.merket.join()) t.feil(`${p.navn}: merkene på skjermen (${l.domMerket}) er ikke mobilens egne (${l.merket})`);
      if (!l.overDokken) t.feil(`${p.navn}: brettet ligger bak knappene eller beskjeden over dem`);
      sjekketBrett++;
    }
  }

  // One step of a match. plan: { for(tlf, sp, ctx, lokale) → true when a special step was taken,
  // bestem(sp) → what the caller taps after a bingo ("n-videre" | "n-slutt"),
  // holdRop(sp) → true while nobody is to tap «BINGO!» by itself (optional) }
  const lagSteg = (plan) => {
    let sistTrekk = 0;
    return async function steg(tlf, sp, ctx) {
      const a = tlf[0];
      const trukket = new Set(sp.rekke.slice(0, sp.trukket));
      const lokale = new Map();
      for (const p of tlf) lokale.set(p, await lokal(p));
      if ([...lokale.values()].some((l) => !l)) return false;
      // What every phone shows of the room: the count, the last ball – or who has bingo.
      for (const p of tlf) {
        const l = lokale.get(p);
        if (l.trukket !== sp.trukket) return false; // (on its way)
        t.sjekk(l.teller === String(sp.trukket), `${p.navn} viser ${l.teller} baller, ikke ${sp.trukket}`);
        if (sp.fase === "trekk") t.sjekk(l.ball === (sp.trukket ? String(sp.rekke[sp.trukket - 1]) : ""), `${p.navn} viser ball «${l.ball}», ikke ${sp.rekke[sp.trukket - 1]}`);
        else t.sjekk(l.stempel === 1, `${p.navn} viser ikke at noen har bingo`);
        t.sjekk(l.trekk === (p.sete === 0 && sp.fase === "trekk" ? 1 : 0), `${p.navn}: «Trekk ball» er ${l.trekk ? "her" : "borte"} (fase ${sp.fase})`);
        t.sjekk(l.videre + l.slutt === (p.sete === 0 && sp.fase === "bingo" ? 2 : 0), `${p.navn}: knappene etter en bingo stemmer ikke (${l.videre}/${l.slutt}, fase ${sp.fase})`);
      }
      if (await plan.for(tlf, sp, ctx, lokale)) return true;
      // Every phone marks the numbers it has, as players do.
      let merket = false;
      for (const p of tlf) {
        const l = lokale.get(p);
        for (const i of l.celler.map((x, n) => (x && trukket.has(x) && !l.merket.includes(n) ? n : -1)).filter((n) => n >= 0)) {
          await p.klikk(`#skjerm [data-h="merk"][data-v="${i}"]`);
          merket = true;
        }
      }
      if (merket) for (const p of tlf) lokale.set(p, await lokal(p));
      // A card that has the goal: «BINGO!» – and every phone knows who has it.
      for (const p of tlf) {
        if (!lokale.get(p).kanRope || (plan.holdRop && plan.holdRop(sp))) continue;
        t.sjekk(lokale.get(p).viktig, `${p.navn} får ikke vite at brettet har ${sp.maal}`);
        const for_ = sp.vinnere.length;
        await ctx.klar(p);
        await p.klikk("#bb-bingo");
        await p.vent(`Rusj.S.spill.ropt[${p.sete}] === ${sp.ropt[p.sete] + 1}`, 8000);
        const etter = await p.spill();
        t.sjekk(etter.vinnere.length === for_ + 1 && etter.vinnere[for_].sete === p.sete && etter.vinnere[for_].maal === sp.maal && etter.vinnere[for_].ball === sp.trukket, `${p.navn} ropte med ${sp.maal} på brettet, men vant ikke (${JSON.stringify(etter.vinnere)})`);
        t.sjekk(etter.fase === "bingo" && etter.rop.ok, "Trekningen venter ikke etter en bingo");
        if (!for_) await p.bilde("bingo");
        return true;
      }
      if (sp.fase === "bingo") {
        const h = plan.bestem(sp);
        await ctx.klar(a);
        await a.klikk(`#skjerm [data-h="${h}"]`);
        await a.vent(`Rusj.S.spill.steg === ${sp.steg + 1}`, 8000);
        return true;
      }
      // The caller taps for the next ball (the game takes one tap per 0.8 s).
      t.sjekk(sp.trukket < 75, "Trommelen er tom uten at noen har fått bingo");
      await ctx.klar(a);
      const vent = sistTrekk + 850 - Date.now();
      if (vent > 0) await t.sov(vent);
      await a.klikk('#skjerm [data-h="n-trekk"]');
      sistTrekk = Date.now();
      await a.vent(`Rusj.S.spill.trukket === ${sp.trukket + 1}`, 8000);
      baller++;
      return true;
    };
  };

  // ---------- Three phones: a wrong shout, a reload, the board, one line, two lines, «Ny kamp» ----------
  let falsk = false;
  let ryddet = false;
  let bMerket = null; // B's marks when it closes its tab
  let bTilbake = false;
  let tavle = 0; // 0: not yet · 1: C has the sheet open · 2: checked and closed
  let nyttMaal = false;
  let krysset = false; // a shout crossed «Spill videre» and counted all the same
  let froForst = null;
  const { tlf } = await hintRom(t, {
    antall: 3,
    lagret: "bingoballen.v1",
    async offline(a) {
      await a.klikk('[data-h="nytt"]');
      await a.ventSkjerm("oppsett");
      await a.klikk('[data-h="start"]');
      await a.ventSkjerm("kode");
      await a.klikk('[data-h="til-trekk"]');
      await a.ventSkjerm("trekk");
      await a.klikk('[data-h="trekk"]');
      await a.vent("Rusj.S.spill.trukket === 1");
      await a.klikk("#tilbake");
    },
    steg: lagSteg({
      bestem: (sp) => (sp.maal === "rekke" ? "n-videre" : "n-slutt"),
      // (nobody shouts for the line before two cards have it: see below)
      holdRop: (sp) => !krysset && sp.maal === "rekke",
      async for(tlf, sp, ctx, lokale) {
        const [a, b, c] = tlf;
        const lb = lokale.get(b);
        const klare = tlf.filter((p) => lokale.get(p).kanRope);
        if (!krysset && bTilbake && sp.maal === "rekke" && sp.fase === "trekk" && klare.length >= 2) {
          // Two cards have a line. X shouts and wins it. Y taps «BINGO!» too – into a line that has
          // just died – and the caller plays on for two lines before Y's shout gets to the room.
          const y = klare.find((p) => p.sete !== 0);
          const x = klare.find((p) => p !== y);
          const yNavn = await a.js(`Rusj.navn(${y.sete})`);
          await ctx.klar(x);
          await x.klikk("#bb-bingo");
          for (const p of tlf) await p.vent(`Rusj.S.spill.fase === "bingo"`, 8000);
          await y.js(`(() => { window.__ekteSend = WebSocket.prototype.send; window.__slukt = 0; WebSocket.prototype.send = function (m) { window.__ws = this; if (m !== "ping") window.__slukt += 1; }; })()`);
          t.sjekk((await lokal(y)).kanRope, `${y.navn} har også en rekke, men kan ikke rope etter at ${x.navn} ropte`);
          await y.klikk("#bb-bingo");
          await y.vent(`window.__slukt >= 1 && document.querySelector("#bb-bingo").disabled`, 5000).catch(() => t.feil(`${y.navn} sendte ikke ropet, eller knappen er ikke grå mens det er på vei`));
          let ly = await lokal(y);
          t.sjekk(ly.viktig && !ly.kanRope && (!t.norsk || ly.melding === "Sender ropet ditt …"), `${y.navn} får ikke vite at ropet er på vei («${ly.melding}»)`);
          await y.bilde("sender-ropet");
          await ctx.klar(a);
          await a.klikk('#skjerm [data-h="n-videre"]');
          for (const p of tlf) await p.vent(`Rusj.S.spill.steg === 1`, 8000);
          let etter = await a.spill();
          t.sjekk(etter.maal === "to" && etter.fase === "trekk" && etter.vinnere.length === 1 && etter.vinnere[0].sete === x.sete, `Verten kom ikke videre til to rekker (${JSON.stringify(etter.vinnere)})`);
          for (const p of tlf) {
            const l = await lokal(p);
            if (p === y) t.sjekk(l.viktig && (!t.norsk || l.melding === "Sender ropet ditt …"), `${p.navn}: ropet er fortsatt på vei, men skjermen sier «${l.melding}»`);
            else if (!l.kanRope) t.sjekk(l.viktig && (!t.norsk || (l.melding === "Nå spiller dere om to rekker" && l.maal === "to rekker")), `${p.navn} får ikke vite at dere spiller videre om to rekker («${l.melding}», «${l.maal}»)`);
          }
          await (y === b ? c : b).bilde("to-rekker");
          nyttMaal = true;
          // The line is back (close code 1006, as a dead line gives): the phone connects again and
          // sends what it owes by itself. Every phone checks Y's card for the line with the balls
          // drawn then: a second winner of the line, and the game goes on for two lines.
          await y.js(`(() => { WebSocket.prototype.send = window.__ekteSend; const ws = window.__ws; ws.onclose(new CloseEvent("close", { code: 1006 })); ws.close(); })()`);
          for (const p of tlf) await p.vent(`Rusj.S.spill.vinnere.length === 2`, 20000).catch(() => t.feil(`${p.navn}: ropet til ${y.navn} kom aldri fram etter at linja var tilbake`));
          await ctx.likt(a, "et rop som krysset «Spill videre»");
          etter = await a.spill();
          const v = etter.vinnere[1] || {};
          t.sjekk(v.sete === y.sete && v.maal === "rekke" && v.ball === sp.trukket && etter.maal === "to" && etter.fase === "trekk" && etter.steg === 1 && etter.trukket === sp.trukket, `Ropet som krysset «Spill videre», telte ikke for én rekke (${JSON.stringify(etter.vinnere)}, ${etter.maal}, ${etter.fase})`);
          for (const p of tlf) {
            const l = await lokal(p);
            const ventet = p === y ? "Ropet ditt telte: Du hadde også én rekke!" : `${yNavn} hadde også én rekke!`;
            t.sjekk(l.viktig && l.trekk === (p.sete === 0 ? 1 : 0) && !l.stempel && (!t.norsk || l.melding === ventet), `${p.navn} får ikke vite at ropet til ${y.navn} telte («${l.melding}»)`);
          }
          await y.bilde("ropet-telte");
          await a.bilde("ropet-telte-hos-verten");
          krysset = true;
          return true;
        }
        if (froForst == null) {
          froForst = sp.fro;
          t.sjekk(sp.antall === 3 && sp.trukket === 0 && sp.maal === "rekke", `Kampen starter feil (${sp.antall} plasser, ${sp.trukket} baller, ${sp.maal})`);
          for (const p of tlf) t.sjekk(lokale.get(p).merket.join() === "12" && !lokale.get(p).kanRope, `${p.navn} starter ikke med et tomt brett`);
        }
        if (!falsk && sp.trukket === 2) {
          // B marks the whole top row – it cannot have it after two balls – and shouts.
          for (const i of [0, 1, 2, 3, 4]) if (!lb.merket.includes(i)) await b.klikk(`#skjerm [data-h="merk"][data-v="${i}"]`);
          t.sjekk((await lokal(b)).kanRope, "B kan ikke trykke BINGO med en hel rekke merket");
          await ctx.klar(b);
          await b.klikk("#bb-bingo");
          await b.vent("Rusj.S.spill.ropt[1] === 1", 8000);
          await ctx.likt(b, "et feil rop");
          const etter = await a.spill();
          t.sjekk(etter.rop && etter.rop.sete === 1 && etter.rop.ok === false && etter.rop.mangler >= 3 && etter.fase === "trekk" && !etter.vinnere.length, `Et feil rop ble ikke avvist (${JSON.stringify(etter.rop)})`);
          for (const p of tlf) {
            const l = await lokal(p);
            t.sjekk(l.viktig && !!l.melding && l.trekk === (p.sete === 0 ? 1 : 0) && !l.stempel, `${p.navn} får ikke vite at ropet var feil, eller spillet stoppet (${JSON.stringify(l.melding)})`);
            if (t.norsk) t.sjekk(p === b ? /Ikke bingo ennå – du mangler \d tall/.test(l.melding) : /Testspiller B ropte bingo, men mangler \d tall\. Spillet går videre\./.test(l.melding), `${p.navn}: feil tekst om ropet («${l.melding}»)`);
          }
          t.sjekk(!(await lokal(b)).kanRope, "B kan rope en gang til på samme ball");
          await b.bilde("feil-rop");
          await a.bilde("feil-rop-hos-verten");
          falsk = true;
          return true;
        }
        if (falsk && !ryddet) {
          // B takes the marks it should not have off again.
          const trukket = new Set(sp.rekke.slice(0, sp.trukket));
          for (const i of [0, 1, 2, 3, 4]) if (lb.merket.includes(i) && !trukket.has(lb.celler[i])) await b.klikk(`#skjerm [data-h="merk"][data-v="${i}"]`);
          ryddet = true;
          return false;
        }
        if (ryddet && sp.trukket === 3 && sp.rop === null) {
          for (const p of tlf) t.sjekk(!lokale.get(p).viktig, `${p.navn} har fortsatt det feil ropet på skjermen etter neste ball`);
        }
        if (tavle === 0 && sp.trukket === 3) {
          // C looks at the board: the three balls.
          await c.klikk('#skjerm [data-h="n-tavla"]');
          await c.vent(`document.querySelectorAll("#ark:not([hidden]) .bb-tavla .bb-t.pa").length === 3`, 5000).catch(() => t.feil("Tavla hos C viser ikke de tre ballene"));
          await c.bilde("tavla");
          tavle = 1;
          return false;
        }
        if (tavle === 1 && sp.trukket === 4) {
          // … and the sheet kept up with the ball that came while it was open.
          t.sjekk(await c.js(`document.querySelectorAll("#ark:not([hidden]) .bb-tavla .bb-t.pa").length === 4`), "Tavla hos C fikk ikke med seg ballen som kom mens den var åpen");
          await c.klikk('#ark [data-h="lukk-ark"]');
          await c.vent(`!document.querySelector("#ark:not([hidden]) .bb-tavla")`, 5000);
          tavle = 2;
          return false;
        }
        if (!nyttMaal && sp.steg === 1 && sp.fase === "trekk" && sp.lukket[0] === sp.trukket) {
          // A played on (no ball since): every phone says what they play for now (until the next
          // ball). (Not from the last winner: a late shout for the line can stand last in the list.)
          for (const p of tlf) {
            const l = lokale.get(p);
            if (l.kanRope) continue;
            t.sjekk(l.viktig && (!t.norsk || (l.melding === "Nå spiller dere om to rekker" && l.maal === "to rekker")), `${p.navn} får ikke vite at dere spiller videre om to rekker («${l.melding}», «${l.maal}»)`);
          }
          await b.bilde("to-rekker");
          nyttMaal = true;
        }
        if (bMerket && !bTilbake) {
          // B is back on its own card with its marks – and nothing to shout about.
          t.sjekk(lb.merket.join() === bMerket.join() && lb.domMerket.join() === bMerket.join(), `B mistet merkene sine etter gjenoppkobling (${lb.merket} mot ${bMerket})`);
          t.sjekk(!lb.kanRope, "B kan rope bingo etter gjenoppkobling");
          await b.bilde("tilbake");
          bTilbake = true;
        }
        if (!bMerket && tavle === 2 && lb.merket.length >= 3 && sp.fase === "trekk") {
          bMerket = lb.merket; // B closes its tab before the next step
          return true;
        }
        return false;
      },
    }),
    hemmelig,
    nokkel,
    gjenoppkoble: () => !!bMerket,
    async kamp2(tlf) {
      for (const p of tlf) {
        await p.ventSkjerm("n-spill");
        const sp = await p.spill();
        const l = await lokal(p);
        t.sjekk(sp.trukket === 0 && sp.maal === "rekke" && !sp.vinnere.length && sp.fro !== froForst, `${p.navn}: kamp 2 starter ikke på nytt`);
        t.sjekk(l && l.merket.join() === "12" && l.dom.join() === l.celler.join() && l.trekk === (p.sete === 0 ? 1 : 0), `${p.navn}: kamp 2 har ikke et nytt, tomt brett`);
      }
    },
  });
  // (Everyone has left: A is back in the bingo it had going on the phone, one ball drawn.)
  const hjemme = await tlf[0].spill();
  t.sjekk(hjemme && !hjemme.nett && hjemme.trukket === 1 && !!hjemme.kode, "A fikk ikke tilbake bingoen den hadde på mobilen");
  t.sjekk(falsk && ryddet && tavle === 2 && bTilbake && nyttMaal && krysset, `For lite testet: feil rop ${falsk}, tavla ${tavle}, B tilbake ${bTilbake}, nytt mål ${nyttMaal}, rop som krysset ${krysset}`);
  t.sjekk(sjekketBrett > 60 && baller >= 8, `For lite testet: brett sjekket ${sjekketBrett}, baller ${baller}`);

  // ---------- Four phones: D leaves mid-match, the three others play to the first line ----------
  let vinnere = null;
  await hintRom(t, {
    antall: 4,
    merke: "2",
    steg: lagSteg({
      bestem: () => "n-slutt",
      async for(tlf, sp) {
        if (sp.fase === "bingo") vinnere = sp.vinnere;
        return false;
      },
    }),
    hemmelig,
    nokkel,
    forlat: {
      hvem: 3,
      nar: (sp) => sp.trukket >= 4 && sp.fase === "trekk",
      async etter(tlf) {
        const sp = await tlf[0].spill();
        t.sjekk(sp.ute.includes(3) && !sp.ferdig && sp.fase === "trekk" && sp.trukket >= 4, "D er ikke tatt ut av kampen, eller kampen stoppet");
        t.sjekk(await tlf[0].finnes('#skjerm [data-h="n-trekk"]'), "Verten kan ikke trekke videre etter at D gikk");
      },
    },
    async tilSlutt(p) {
      await p.ventSkjerm("slutt", 15000);
    },
  });
  t.sjekk(vinnere && vinnere.length >= 1 && vinnere.every((v) => v.sete !== 3 && v.maal === "rekke"), `Kampen med fire endte uten en vinner blant de tre som ble igjen (${JSON.stringify(vinnere)})`);
}
