/* rusj.no – the season row at the top of the front page («Jul på rusj»): when it shows.
   The build writes the row into the page, hidden, from rusj/sesonger.json (scripts/rusj.mjs), with
   its dates on it: <section data-sesong="jul" data-fra="11-15" data-til="01-06" hidden>, and
   data-fra / data-til on a card with a shorter window of its own. This file shows the row while
   the phone's own date is inside the window. It is loaded by a plain script tag directly after
   the row (not deferred) and needs nothing else: the row is there, nothing below it has been read
   yet, so nothing jumps, in every browser; portal.js asks again when the page comes back another
   day. The rules are pure functions, for the build and the tests too. */
(function (root) {
  "use strict";

  const MINST = 2; // fewer games than this to show: no row

  // A day of the year as a number, month × 100 + day (15 November → 1115): from "11-15", or from a
  // Date (the device's own calendar day). Anything else is NaN, which is in no window.
  function dagTall(d) {
    if (typeof d !== "string") return d && typeof d.getMonth === "function" ? (d.getMonth() + 1) * 100 + d.getDate() : NaN;
    return /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) ? Number(d.slice(0, 2)) * 100 + Number(d.slice(3)) : NaN;
  }

  // Is the day inside the window, both ends included? A window may cross New Year (11-15 to 01-06).
  function iVindu(dag, fra, til) {
    const d = dagTall(dag);
    const f = dagTall(fra);
    const t = dagTall(til);
    if (Number.isNaN(d + f + t)) return false;
    return f <= t ? d >= f && d <= t : d >= f || d <= t;
  }

  // The games of a season to show on a day, in the season's order: none outside its window, a game
  // with fra/til of its own only inside that too, and none at all when fewer than MINST are left.
  // sesong: { fra, til, spill: [{ id, fra?, til? }] }; dag: "MM-DD" or a Date.
  function synlige(sesong, dag) {
    if (!iVindu(dag, sesong.fra, sesong.til)) return [];
    const ut = sesong.spill.filter((s) => iVindu(dag, s.fra || sesong.fra, s.til || sesong.til)).map((s) => s.id);
    return ut.length >= MINST ? ut : [];
  }

  // The page: each season row and each of its cards is shown or hidden for today (hidden is
  // display: none – nothing to see, nothing read aloud, no room taken). dag: another day than
  // today, doc: another document than the page (both for the tests).
  function vis(dag, doc) {
    for (const rad of (doc || root.document).querySelectorAll("[data-sesong]")) {
      const kort = Array.from(rad.querySelectorAll("li[data-id]"));
      const spill = kort.map((li) => ({ id: li.dataset.id, fra: li.dataset.fra, til: li.dataset.til }));
      const ider = synlige({ fra: rad.dataset.fra, til: rad.dataset.til, spill }, dag || new Date());
      for (const li of kort) li.hidden = !ider.includes(li.dataset.id);
      rad.hidden = !ider.length;
    }
  }

  const api = { MINST, dagTall, iVindu, synlige, vis };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.RusjSesong = api;
    vis();
  }
})(typeof self !== "undefined" ? self : this);
