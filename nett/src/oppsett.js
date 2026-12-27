// Configuration for the rusj-nett Worker. No secrets here.
// Change a value, run the tests (`npm test` in this folder), deploy again.

// The only website allowed to open rooms. http://localhost and http://127.0.0.1 are let in only
// when the variable LOKAL is "1" (.dev.vars, for local testing; never in production).
export const OPPRINNELSER = ["https://rusj.no"];

// Room codes: 6 signs from an alphabet without look-alikes (no 0/O, 1/I/L). 31^6 ≈ 887 million.
export const ALFABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const KODE_LENGDE = 6;
export const KODE = new RegExp(`^[${ALFABET}]{${KODE_LENGDE}}$`);

// The games that can be played on the net: [fewest, most] seats.
export const SPILL = {
  sjakkhesten: [2, 2],
  fireren: [2, 2],
  admiralen: [2, 2],
  brikka: [2, 4],
  terninga: [2, 6],
  reversi: [2, 2],
  bonden: [2, 2],
  molla: [2, 2],
  samannen: [2, 2],
  snekkeren: [2, 2],
  dam: [2, 2],
  stigespillet: [2, 4],
  lykkegrisen: [2, 8],
  gradigper: [2, 8],
  tavla: [2, 2],
  hopperen: [2, 6],
  dobbelsekseren: [2, 4],
  lasesmeden: [2, 2],
  meyer: [2, 10],
  elefanten: [2, 4],
  tidsmaskinen: [2, 10],
  tieren: [2, 8],
  vriatter: [2, 4],
  narren: [2, 4],
  samleren: [2, 4],
  golfballen: [2, 8],
  pusen: [2, 4],
  brevduen: [3, 12],
  skronemakeren: [3, 10],
  hviskeren: [3, 10],
  sauen: [3, 12],
  spionen: [3, 12],
  varulven: [4, 12],
  nissen: [3, 12],
  dommeren: [3, 10],
  detektiven: [2, 20],
  tankeleseren: [2, 20],
  kodeknekkeren: [2, 20],
  flinkisen: [2, 10],
  lurendreieren: [2, 8],
  hjerteknuseren: [2, 4],
  makkeren: [2, 4],
  fiskeren: [2, 4],
  bedreviteren: [2, 12],
  edderkoppen: [2, 8],
  skjaera: [2, 8],
  bingoballen: [3, 20],
  ballongen: [2, 6],
  pekefingeren: [3, 20],
  lognhalsen: [3, 20],
  vinglepetter: [2, 20],
  sladrehanken: [2, 20],
  kunstneren: [2, 20],
  bableren: [2, 12],
  smilefjeset: [2, 12],
  sfinksen: [2, 12],
  globetrotteren: [2, 12],
};

// Games that have got more seats, with the cap they had before. A page from before says nothing
// about the seats it can play («maks» in lag/bli, rusj/kit/nett.js); such a page – or one that says
// fewer than the room gives – is an old page: the room it makes gets the old cap, and it never
// sits in a room with more (src/rom.js). Rooms made before rooms knew this keep the old cap too.
export const GAMMEL_MAKS = { golfballen: 4 };

// Games whose cards change between waves, with the oldest wave of cards a page may play online.
// Every phone deals a room's cards itself from its own lists, so a stored old page would show
// other cards with no error. A page says its newest wave («bolge» in lag/bli, its nett.bolge,
// rusj/kit/nett.js); one that leaves it out (a page from before) or says less than this is turned
// away: «lag» with «ukjent», «bli» with «full» – the codes every page shows – after a «feil» with
// kode «gammel», which newer pages show as «Siden er for gammel». A seat taken back with its token
// is never checked. Raise a game's number when a wave REPLACES cards (cards that are only added
// are dealt by the room's wave, oppsett.bolge, and need no raise); publish the pages first.
// Dommeren 3 and the three vote games 2: the pages from 10 Dec 2026 said 2 and 1 but still had the old
// cards of wave 5, so the pages with wave 5 say one more.
export const KORT_BOLGE = { brevduen: 1, dommeren: 3, pekefingeren: 2, vinglepetter: 2, sladrehanken: 2 };

// Games where a player who leaves on purpose is skipped and the others play on (party games with
// many seats). The room then adds a move `{ "$": "borte" }` from that seat to the list, so every
// phone takes the seat out at the same place in the match; when fewer than the game's minimum (and
// never fewer than 2) are left, the match is over as in every other game.
export const FORTSETT = new Set(["hopperen", "dobbelsekseren", "meyer", "elefanten", "tidsmaskinen", "tieren", "vriatter", "narren", "samleren", "golfballen", "pusen", "brevduen", "skronemakeren", "hviskeren", "sauen", "spionen", "varulven", "nissen", "dommeren", "detektiven", "tankeleseren", "kodeknekkeren", "flinkisen", "lurendreieren", "gradigper", "hjerteknuseren", "makkeren", "fiskeren", "bedreviteren", "edderkoppen", "skjaera", "bingoballen", "ballongen", "pekefingeren", "vinglepetter", "sladrehanken", "lognhalsen", "kunstneren", "bableren", "smilefjeset", "sfinksen", "globetrotteren"]);

// Limits per message and per socket.
export const MAKS_BYTES = 2048; // one message from a phone, as UTF-8
export const MAKS_TREKK_BYTES = 1024; // one move, as JSON
export const MAKS_OPPSETT_BYTES = 512; // the host's setup, as JSON
export const FART = { antall: 20, ms: 10000 }; // at most 20 messages per 10 s per socket …
export const FART_STENG = 40; // … and a socket that sends 40 in 10 s is closed

// Limits per room.
export const MAKS_KOBLINGER = 22; // open sockets at the same time (seats + phones on their way in; party games seat up to 20)
export const MAKS_TREKK = 2000; // moves in one match
export const MAKS_NAVN = 16; // characters in a nickname
export const REAKSJONER = 6; // preset emoji, sent as their number 0–5 (the client draws them)

// Deletion: everything goes 24 hours after the last activity (an alarm), at once when everyone
// has left a finished match, and 10 minutes after a code was made if nobody opened the room.
export const LEVETID_MS = 24 * 60 * 60 * 1000;
export const RESERVERT_MS = 10 * 60 * 1000;
