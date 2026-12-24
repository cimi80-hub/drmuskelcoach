/* Auf Android steht die Browser-Karte oben, und die Knöpfe „7 Tage testen“ (Kopfzeile, großes Bild) führen in die Browser-Version statt in den Apple App Store. */
(() => {
  if (!/Android/i.test(navigator.userAgent)) return;
  const ziel = document.querySelector('.wahl a[data-wahl="web"]');
  if (!ziel) return;
  ziel.closest('.wahl-karte').parentNode.prepend(ziel.closest('.wahl-karte'));
  document.querySelectorAll('.nav-actions .button,.hero .ctas .button:not(.secondary)').forEach((a) => { a.href = ziel.href; });
})();
