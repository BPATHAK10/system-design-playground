import { fetchStarCount, formatCount } from './github.ts';
import { playScene } from './scene.ts';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
playScene(
  document.querySelector<HTMLCanvasElement>('#scene')!,
  document.querySelector<HTMLElement>('#scene-caption')!,
  { still },
);

// Extra: if GitHub is unreachable or rate-limits the visitor, the star
// count beside the credit simply stays hidden.
async function showStars() {
  const count = await fetchStarCount();
  const stat = document.querySelector<HTMLElement>('[data-stat="stars"]');
  if (!stat) return;
  stat.querySelector('.repo-stat-count')!.textContent = formatCount(count);
  stat.title = `${count.toLocaleString()} stars on GitHub`;
  stat.hidden = false;
}
showStars().catch(() => {});
