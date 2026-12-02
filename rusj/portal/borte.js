/* rusj.no – the 404 page. The host serves this one file for every missing address in every
   edition, so the page carries all three languages (scripts/rusj.mjs) and this script shows the one
   the address belongs to: /en/… English, /da/… Danish, everything else Norwegian. Without script
   all three are shown, Norwegian first. */
(function () {
  "use strict";
  var m = /^\/(en|da)(\/|$)/.exec(location.pathname);
  var sprak = m ? m[1] : "nb";
  var deler = document.querySelectorAll("[data-borte]");
  var valgt = null;
  for (var i = 0; i < deler.length; i++) if (deler[i].getAttribute("data-borte") === sprak) valgt = deler[i];
  if (!valgt) return;
  for (var j = 0; j < deler.length; j++) deler[j].hidden = deler[j] !== valgt;
  document.documentElement.lang = sprak;
  var tittel = valgt.getAttribute("data-tittel");
  if (tittel) document.title = tittel;
})();
