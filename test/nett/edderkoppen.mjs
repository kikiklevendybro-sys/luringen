// Edderkoppen on the net: A has a free game going on the phone and makes a room; B and C join and
// A starts; a fourth phone is told the match has begun. Every phone has the same grid and its own
// clock; each taps its own words (no phone shows another phone's words while they hunt). B closes
// its tab mid-hunt and comes back with its words and the same end time. A and B stop their clocks,
// C's time runs out by itself (its end time is moved close): one move each, and when the last one
// is in every phone shows «Kåringen» – the word all three found is struck out. «Ny kamp» gives a
// fresh go. Then a room where all words count: C leaves mid-hunt, A and B deliver and are compared
// without it. Then one where C never delivers: A, whose own time is out, shows «Kåringen» without it.
import { hintRom, synligTekst } from "../nett-hint.mjs";

const nokkel = (sp) => [sp.r, sp.stryk, sp.inn, sp.ute, sp.ferdig];

export default async function (t) {
  const STOR = (o) => o.toLocaleUpperCase(t.sprak === "nb" ? "nb" : t.sprak);
  // Tap the cells of a word one by one, then «Send».
  const finn = async (p, ord) => {
    const r = (await p.spill()).r;
    const sti = await p.js(`Rusj.app._motor.finnSti(${JSON.stringify(Array.from(r))}, ${JSON.stringify(ord)})`);
    for (const c of sti) await p.js(`document.querySelector('.ed-celle[data-i="${c}"]').click()`);
    await t.sov(80);
    await p.klikk('.ed-knapper [data-h="send"]');
    await t.sov(200);
  };
  // What the phone keeps for itself: the places of its words and when its three minutes end.
  const mitt = (p) => p.js(`Rusj.nett.hemmelig() || null`);
  const stopp = async (p, ctx) => {
    await ctx.klar(p);
    await p.klikk('#skjerm [data-h="stopp"]');
    await p.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
    await p.vent(`Rusj.S.spill.inn[${p.sete}] != null`, 8000);
    await p.ventSkjerm((await p.spill()).ferdig ? "kaaring" : "n-venter");
  };
  // This phone's three minutes are (almost) out: the end time in its own store is moved, the tab
  // is closed and the game opened again – as when a phone is picked up late.
  const snartUte = async (p, ms) => {
    await p.js(`(() => { const x = Rusj.nett.hemmelig(); Rusj.nett.hemmelig({ ...x, slutt: Date.now() + ${ms} }); })()`);
    await p.js("location.href = 'about:blank'");
    await t.sov(500);
    await p.lastSide(p.side, "document.querySelector('#skjerm h1')");
    await p.vent("window.Rusj && Rusj.nett && Rusj.nett.aktiv()", 15000);
  };
  // Three words of the grid, longest first: everyone finds the first, B alone the second, C alone
  // the third. None of them is a part of another («designe» in «designer»): the checks below look
  // for each word on the other phones' screens.
  const ordFor = async (p) => {
    const svar = await p.js("Rusj.app._svar(Rusj.S.spill.r)");
    const lange = svar.slice().sort((x, y) => Array.from(y).length - Array.from(x).length);
    const valgt = [];
    for (const o of lange) {
      if (valgt.length < 3 && !valgt.some((v) => v.includes(o) || o.includes(v))) valgt.push(o);
    }
    return { svar, felles: valgt[0], b: valgt[1], c: valgt[2] };
  };
  // The word stands on the screen as a word of its own.
  const harOrd = (tekst, o) => new RegExp(`(^|[^\\p{L}])${STOR(o)}($|[^\\p{L}])`, "u").test(tekst);
  const poeng = (p, ord) => p.js(`Rusj.app._motor.poeng(${JSON.stringify(ord)})`);
  const summer = (p) => p.js(`[...document.querySelectorAll("#skjerm .poengliste .sum")].map((el) => Number(el.textContent))`);

  let unike = {}; // seat → the words only that phone has found
  let skjult = 0;
  // While they hunt (and wait): no phone shows a word that only another phone has found.
  async function hemmelig(tlf, sp) {
    if (sp.ferdig) return;
    for (const p of tlf) {
      const tekst = await synligTekst(p);
      for (const [sete, ord] of Object.entries(unike)) {
        if (Number(sete) === p.sete) continue;
        for (const o of ord) if (harOrd(tekst, o)) t.feil(`${p.navn} viser «${o}», som bare plass ${sete} har funnet`);
        skjult++;
      }
    }
  }
  // The scenario as a list of steps: hintRom runs one per turn of its loop.
  const kjor = (plan) => {
    let pos = 0;
    return async (tlf, sp, ctx) => {
      if (pos >= plan.length) return false;
      await plan[pos++](tlf, sp, ctx);
      return true;
    };
  };

  // ---------- Three phones: all deliver, the shared word is struck out ----------
  let koblNa = false;
  let ord = null;
  let lagret = null;
  let fristB = 0;
  const LAGRET = t.nokkel("edderkoppen.v1");
  const utenTid = (x) => JSON.stringify({ ...JSON.parse(x), _tid: 0 });
  const { tlf: forste } = await hintRom(t, {
    antall: 3,
    slutt: "kaaring",
    // A free game with one word, left on the home screen: it must be untouched by the match.
    async forbered(a) {
      await a.klikk('[data-h="fri"]');
      await a.ventSkjerm("brett");
      const r = await a.js("Rusj.S.fri.r");
      const svar = await a.js(`Rusj.app._svar(${JSON.stringify(r)})`);
      const sti = await a.js(`Rusj.app._motor.finnSti(${JSON.stringify(Array.from(r))}, ${JSON.stringify(svar[0])})`);
      for (const c of sti) await a.js(`document.querySelector('.ed-celle[data-i="${c}"]').click()`);
      await a.klikk('.ed-knapper [data-h="send"]');
      await a.klikk("#tilbake");
      await a.ventSkjerm("hjem");
      lagret = await a.js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
      t.sjekk(!!lagret && JSON.parse(lagret).fri && JSON.parse(lagret).fri.funnet.length === 1, "Det frie spillet ble ikke lagret før nettkampen");
    },
    steg: kjor([
      async (tlf) => {
        for (const p of tlf) {
          await p.ventSkjerm("brett");
          t.sjekk((await p.js("document.querySelectorAll('.ed-rute .ed-celle:not([disabled])').length")) === 16, `${p.navn} har ikke rutenettet`);
        }
        ord = await ordFor(tlf[0]);
        await finn(tlf[0], ord.felles);
        t.sjekk(((await mitt(tlf[0])) || {}).f.length === 1, "A fikk ikke ordet sitt");
      },
      async (tlf) => {
        await finn(tlf[1], ord.felles);
        await finn(tlf[1], ord.b);
        unike = { 1: [ord.b] };
        const x = await mitt(tlf[1]);
        t.sjekk(x && x.f.length === 2, "B fikk ikke de to ordene sine");
        fristB = x.slutt;
        koblNa = true; // B closes its tab and comes back before the next step
      },
      async (tlf) => {
        // B is back on the board with its two words and the same end time (no new minutes).
        const b = tlf[1];
        await b.ventSkjerm("brett");
        const x = await mitt(b);
        t.sjekk(x && x.f.length === 2 && x.slutt === fristB, `B mistet ordene eller fikk ny tid etter gjenoppkobling (${JSON.stringify(x)})`);
        t.sjekk((await b.js("document.querySelectorAll('.ed-rute .ed-celle:not([disabled])').length")) === 16, "B kan ikke spille videre etter gjenoppkobling");
        await finn(tlf[2], ord.felles);
        await finn(tlf[2], ord.c);
        unike = { 1: [ord.b], 2: [ord.c] };
      },
      async (tlf, sp, ctx) => {
        await stopp(tlf[0], ctx);
        await tlf[0].bilde("venter");
        t.sjekk(await tlf[1].js("Rusj.S.skjerm === 'brett'"), "B ble tatt ut av jakten da A leverte");
      },
      async (tlf, sp, ctx) => {
        await stopp(tlf[1], ctx);
        t.sjekk(!(await tlf[1].finnes('#skjerm [data-h="n-lukk"]')), "B kan vise kåringen før tiden dens er ute");
      },
      async (tlf) => {
        // C's three minutes run out by themselves: its words go – once – and the match is over.
        const c = tlf[2];
        await snartUte(c, 3000);
        await c.vent("Rusj.S.spill.ferdig", 15000);
        for (const p of tlf) await p.ventSkjerm("kaaring");
        const sp = await tlf[0].spill();
        t.sjekk(sp.inn.map((l) => l.length).join() === "1,2,2", `Ordene kom ikke fram: ${JSON.stringify(sp.inn)}`);
        const venter = [await poeng(c, ord.b), await poeng(c, ord.c), 0].sort((x, y) => y - x);
        for (const p of tlf) {
          t.sjekk(JSON.stringify(await summer(p)) === JSON.stringify(venter), `${p.navn}: poengene på kåringen er ${JSON.stringify(await summer(p))}, ventet ${JSON.stringify(venter)}`);
          t.sjekk((await p.js(`document.querySelectorAll("#skjerm .ed-ordliste li.ut").length`)) === 3, `${p.navn}: det felles ordet er ikke strøket hos alle tre`);
        }
      },
    ]),
    hemmelig,
    nokkel,
    gjenoppkoble: () => koblNa,
    async kamp2(tlf) {
      for (const p of tlf) {
        const sp = await p.spill();
        await p.ventSkjerm("brett");
        const x = await mitt(p);
        t.sjekk(sp.inn.every((l) => l == null) && x && x.f.length === 0, `${p.navn}: kamp 2 starter ikke med blanke ark`);
      }
    },
  });
  t.sjekk(skjult > 8, `Skjulte ord ble sjekket bare ${skjult} ganger`);
  const etter = await forste[0].js(`localStorage.getItem(${JSON.stringify(LAGRET)})`);
  t.sjekk(utenTid(etter) === utenTid(lagret), "Det frie spillet A hadde lagret, ble endret av nettkampen");

  // ---------- All words count; C leaves mid-hunt ----------
  let gaaNa = false;
  unike = {};
  await hintRom(t, {
    antall: 3,
    merke: "2",
    slutt: "kaaring",
    async forbered(a) {
      await a.js(`localStorage.setItem(${JSON.stringify(LAGRET)}, JSON.stringify({ modus: "dag", antall: 2, oppsett: { stryk: false } }))`);
      await a.lastSide(a.side, "document.querySelector('#skjerm h1')");
    },
    steg: kjor([
      async (tlf) => {
        ord = await ordFor(tlf[0]);
        t.sjekk((await tlf[0].spill()).stryk === false, "Rommet har ikke vertens «alle ord teller»");
        await finn(tlf[0], ord.felles);
      },
      async (tlf) => {
        await finn(tlf[1], ord.felles);
        await finn(tlf[2], ord.c);
      },
      async (tlf, sp, ctx) => {
        await stopp(tlf[0], ctx);
        gaaNa = true; // C leaves before the next step
      },
      async (tlf, sp, ctx) => {
        t.sjekk(tlf.length === 2, "C er fortsatt med");
        await stopp(tlf[1], ctx);
        for (const p of tlf) await p.ventSkjerm("kaaring");
        const en = await poeng(tlf[0], ord.felles);
        for (const p of tlf) {
          t.sjekk(JSON.stringify(await summer(p)) === JSON.stringify([en, en]), `${p.navn}: begge skal ha poeng for samme ord når alle ord teller (${JSON.stringify(await summer(p))})`);
          t.sjekk(!(await p.finnes("#skjerm .ed-ordliste li.ut")), `${p.navn}: et ord er strøket selv om alle ord teller`);
        }
      },
    ]),
    hemmelig,
    nokkel,
    forlat: {
      hvem: 2,
      nar: () => gaaNa,
      async etter(tlf) {
        const sp = await tlf[0].spill();
        t.sjekk(sp.ute.includes(2) && sp.inn[2] == null && !sp.ferdig, "C er ikke tatt ut av kampen");
      },
    },
  });

  // ---------- C never delivers: A shows «Kåringen» without it ----------
  await hintRom(t, {
    antall: 3,
    merke: "3",
    slutt: "kaaring",
    steg: kjor([
      async (tlf) => {
        ord = await ordFor(tlf[0]);
        await finn(tlf[0], ord.felles);
      },
      async (tlf) => {
        await finn(tlf[1], ord.b);
        await finn(tlf[2], ord.c);
      },
      async (tlf, sp, ctx) => {
        await stopp(tlf[0], ctx);
        t.sjekk(!(await tlf[0].finnes('#skjerm [data-h="n-lukk"]')), "A kan vise kåringen før tiden dens er ute");
      },
      async (tlf, sp, ctx) => {
        await stopp(tlf[1], ctx);
      },
      async (tlf, sp, ctx) => {
        // A's own three minutes are well out: the button comes. It says who has not delivered and
        // asks once more; «Vent» sends nothing, «Vis kåringen» shows «Kåringen» without C – and
        // «Kåringen» says so on every phone.
        const a = tlf[0];
        await snartUte(a, -6000);
        await a.ventSkjerm("n-venter");
        await a.vent(`document.querySelector('#skjerm [data-h="n-lukk"]')`, 8000);
        await a.bilde("kan-lukke");
        await a.klikk('#skjerm [data-h="n-lukk"]');
        await a.vent(`!document.querySelector("#ark").hidden && document.querySelector('#ark [data-h="ark-svar"][data-v="ja"]')`, 3000);
        const spurt = await a.js(`document.querySelector("#ark-innhold").innerText`);
        t.sjekk(spurt.includes("Testspiller C") && !spurt.includes("Testspiller B"), `Spørsmålet sier ikke hvem som ikke har levert («${spurt.replace(/\s+/g, " ")}»)`);
        if (t.norsk) t.sjekk(/Testspiller C har ikke levert ennå og får ingen poeng hvis du ikke venter\./.test(spurt), `Feil tekst i spørsmålet («${spurt.replace(/\s+/g, " ")}»)`);
        await a.bilde("lukke-sporsmal");
        await a.klikk('#ark [data-h="ark-svar"][data-v="nei"]');
        await t.sov(500);
        const ventet = await tlf[1].spill();
        t.sjekk(!ventet.ferdig && ventet.inn[2] == null && (await a.js("Rusj.S.skjerm")) === "n-venter", "«Vent» viste kåringen likevel");
        await ctx.klar(a);
        await a.klikk('#skjerm [data-h="n-lukk"]');
        await a.vent(`!document.querySelector("#ark").hidden && document.querySelector('#ark [data-h="ark-svar"][data-v="ja"]')`, 3000);
        await a.klikk('#ark [data-h="ark-svar"][data-v="ja"]');
        for (const p of tlf) await p.ventSkjerm("kaaring");
        const etterpa = await tlf[2].spill();
        t.sjekk(etterpa.ferdig && etterpa.inn[2].length === 0, "C ble ikke stående uten ord");
        for (const p of tlf) {
          const linje = await p.js(`(document.querySelector("#skjerm .ed-lukket") || {}).innerText || ""`);
          const vert = await p.js("Rusj.navn(0)"); // (the host typed no nickname)
          t.sjekk(linje.startsWith(vert) && linje.includes("Testspiller C") && !linje.includes("Testspiller B"), `${p.navn}: kåringen sier ikke hvem som viste den uten hvem («${linje}»)`);
          if (t.norsk) t.sjekk(linje === `${vert} viste kåringen før Testspiller C hadde levert.`, `${p.navn}: feil tekst («${linje}»)`);
        }
        await tlf[2].bilde("lukket-uten-meg");
      },
    ]),
    hemmelig,
    nokkel,
  });
}
