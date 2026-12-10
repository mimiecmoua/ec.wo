/* =============================================================
   EC.WO — accueil.js
   Propre à la page d'accueil : l'effet de traversée du hublot au
   défilement et la boucle d'animation.
   Utilise view et drawAll(), définis dans terre.js (à charger avant).
   ============================================================= */

document.getElementById('year').textContent = new Date().getFullYear();

const easeInOut = p => p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;   // = power1.inOut

/* =========================================================
   B. L'effet de défilement : on traverse le hublot
      Même principe que GSAP ScrollTrigger (pin + scrub) :
      progression de 0 à 1 selon le défilement dans .intro.
   ========================================================= */
const intro = document.getElementById('intro');
const zoomer = document.getElementById('zoomer');
const sceneEl = document.getElementById('scene');
const hint = document.getElementById('hint');
const manifesto = document.getElementById('manifesto');
const quick = document.getElementById('quick');
const shade = document.getElementById('shade');

function onScroll() {
  const max = intro.offsetHeight - window.innerHeight;
  const p = Math.min(Math.max(window.scrollY / max, 0), 1);
  const e = easeInOut(p);
  zoomer.style.transform = `scale(${1 + e * 6})`;                 // on avance à travers le hublot
  zoomer.style.opacity = p > 0.7 ? Math.max(0, 1 - (p - 0.7) / 0.25) : 1;
  zoomer.style.visibility = p >= 0.96 ? 'hidden' : 'visible';
  sceneEl.style.transform = `scale(${1.12 - 0.12 * e})`;          // l'espace se rapproche aussi
  hint.style.opacity = Math.max(0, 1 - p * 5);
  manifesto.style.opacity = Math.max(0, 1 - p * 3.5);
  quick.style.opacity = Math.max(0, 1 - p * 3);
  quick.style.visibility = p > 0.33 ? 'hidden' : 'visible';
  shade.style.opacity = Math.min(1, Math.max(0, (p - 0.55) / 0.35));
  for (const k in VIEW_INTRO) view[k] = lerp(VIEW_INTRO[k], VIEW_SPACE[k], e);
  if (reduceMotion) drawAll(0);
}


/* =========================================================
   E. Boucle d'animation
   ========================================================= */
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll);
onScroll();

if (reduceMotion) {
  drawAll(0);
} else {
  // Sur mobile, ~30 images/seconde suffisent pour un mouvement aussi lent : moitié moins de calcul.
  const minGap = window.innerWidth < 700 ? 1000 / 30 : 0;
  let lastDraw = 0;
  const frame = now => {
    if (now - lastDraw >= minGap) { drawAll(now / 1000); lastDraw = now; }
    requestAnimationFrame(frame);   // le navigateur met déjà en pause quand l'onglet est caché
  };
  requestAnimationFrame(frame);
}
