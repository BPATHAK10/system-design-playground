export const REPO = 'JoaoGeraldes/system-design-playground';
export const REPO_URL = `https://github.com/${REPO}`;
const API = `https://api.github.com/repos/${REPO}`;

interface ApiRepo {
  stargazers_count: number;
}

export function toStarCount(repo: ApiRepo): number {
  return repo.stargazers_count;
}

/** 950 → "950", 1234 → "1.2k", 15000 → "15k". */
export function formatCount(count: number): string {
  if (count < 1000) return String(count);
  const thousands = count / 1000;
  const rounded = thousands < 10 ? thousands.toFixed(1) : thousands.toFixed(0);
  return `${rounded.replace(/\.0$/, '')}k`;
}

export async function fetchStarCount(): Promise<number> {
  return toStarCount(await getJson(API));
}

async function getJson(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return response.json();
}
