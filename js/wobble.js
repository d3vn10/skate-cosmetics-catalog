// Small "nothing is perfectly straight" motion. Every few seconds one visible element from WOBBLE_TARGETS
// gets a short tilt-and-settle. Timing comes from the --wobble-min / --wobble-max theme variables (ms).
// Respects prefers-reduced-motion.
const WOBBLE_TARGETS = '.script-title, .cat-tab, .group-tab, .home-tile, .find-ico, .mark, .key, .rip-card.small, .season-num, .cat-badge, .rarity-badge';

export function startWobble(root = document) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const css = getComputedStyle(document.documentElement);
  const min = parseFloat(css.getPropertyValue('--wobble-min')) || 2500;
  const max = parseFloat(css.getPropertyValue('--wobble-max')) || 6000;
  let timer;
  const tick = () => {
    const vis = [...root.querySelectorAll(WOBBLE_TARGETS)].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width && r.bottom > 0 && r.top < innerHeight;
    });
    const el = vis[Math.floor(Math.random() * vis.length)];
    if (el && !document.hidden) {
      el.style.setProperty('--wob', `${(Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3)}deg`);
      el.classList.remove('wobble');
      void el.offsetWidth; // restart the animation
      el.classList.add('wobble');
      el.addEventListener('animationend', () => el.classList.remove('wobble'), { once: true });
    }
    timer = setTimeout(tick, min + Math.random() * (max - min));
  };
  timer = setTimeout(tick, 1200);
  return () => clearTimeout(timer);
}
