// Are the films in src/data/videos.json (list by hand) still there?   node scripts/check-videos.mjs
// Asks YouTube once for each; says which are gone, and which end within the next 60 days (ARTE takes its films down on a fixed day).
import fs from 'node:fs';

const videos = JSON.parse(fs.readFileSync(new URL('../src/data/videos.json', import.meta.url), 'utf8'));
const soon = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
let gone = 0;
for (const [lang, list] of Object.entries(videos)) for (const v of list) {
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${v.id}`).catch(() => null);
  const there = r?.ok ? await r.json() : null;
  if (!there) {
    gone++;
    console.log(`GONE ${lang} ${v.id} ${v.title} (${r?.status ?? 'no answer'})`);
  } else if (!/arte|pbs|terra x|zdf|tagesschau|quarks|swr|die maus|bbc|nasa/i.test(there.author_name)) console.log(`OTHER CHANNEL ${v.id}: ${there.author_name}`);
  if (v.until && v.until <= soon) console.log(`until ${v.until}: ${v.id} ${v.title}`);
  await new Promise(f => setTimeout(f, 300));
}
console.log(`${gone} gone of ${Object.values(videos).flat().length}`);
process.exit(gone ? 1 : 0);
