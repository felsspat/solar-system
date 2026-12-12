// The licence pages public/de/lizenz/ and public/en/license/, from src/data/sources.json and the texts in locales/.
//   node scripts/build-license.mjs      (after every change of the sources; tests/pages.test.ts notices when it was forgotten)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = p => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BASE = 'https://felsspat.github.io/solar-system/';
export const PATHS = { de: 'de/lizenz/', en: 'en/license/' };
const URLS = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  CC0: 'https://creativecommons.org/publicdomain/zero/1.0/', MIT: 'https://opensource.org/license/mit', 'BSD-3-Clause': 'https://opensource.org/license/bsd-3-clause' };
const TEXTS = {
  de: { title: 'Lizenzen: Sonnensystem in 3D', desc: 'Unter welchen Lizenzen Quelltext, Karten, Sternkatalog und andere Daten des Sonnensystems in 3D stehen.', h1: 'Lizenzen', other: 'English', back: 'Über diese Seite', open: 'Sonnensystem öffnen',
    own: 'Der Quelltext', ownText: 'Der Quelltext dieser Seite steht unter der MIT-Lizenz (© 2026 felsspat): Du darfst ihn benutzen, verändern und weitergeben, wenn der Lizenztext dabeibleibt.', ownLink: 'Lizenztext', code: 'Quelltext auf GitHub',
    rest: 'Karten, Daten und Software von anderen', restText: 'Sie stehen nicht unter der MIT-Lizenz, sondern unter ihren eigenen. Wer sie weiterverwendet, muss diese beachten. Die Karten wurden verkleinert, der Sternkatalog gekürzt und ergänzt; unser Sternkatalog (stars.json) steht deshalb ebenfalls unter CC BY-SA 4.0.', credits: 'Ausführliche Angaben und vollständige Lizenztexte', thanks: 'Keine der genannten Stellen ist an dieser Seite beteiligt oder empfiehlt sie.' },
  en: { title: 'Licences: solar system in 3D', desc: 'The licences of the source code, maps, star catalogue and other data of the solar system in 3D.', h1: 'Licences', other: 'Deutsch', back: 'About this site', open: 'Open the solar system',
    own: 'The source code', ownText: 'The source code of this site is under the MIT licence (© 2026 felsspat): you may use, change and share it as long as the licence text stays with it.', ownLink: 'Licence text', code: 'Source code on GitHub',
    rest: 'Maps, data and software by others', restText: 'These are not under the MIT licence but under their own. Whoever uses them again has to respect those. The maps were made smaller, the star catalogue shortened and added to; our star catalogue (stars.json) is therefore under CC BY-SA 4.0 as well.', credits: 'Details and complete licence texts', thanks: 'None of those named here takes part in this site or endorses it.' },
};

export function licensePage(l) {
  const x = TEXTS[l], o = l === 'de' ? 'en' : 'de', sources = read('src/data/sources.json'), words = read(`locales/${l}.json`);
  const license = k => (URLS[k] ? `<a href="${URLS[k]}">${esc(k)}</a>` : esc(words[`license.${k}`] ?? k));
  const groups = sources.groups.map(g => `  <h3>${esc(g.title[l])}</h3>
  <table>
${g.items.map(i => `    <tr><td>${esc(i.what[l])}<br /><a href="${esc(i.url)}">${esc(i.by)}</a></td><td>${license(i.license)}</td></tr>`).join('\n')}
  </table>`).join('\n');
  return `<!doctype html>
<html lang="${l}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(x.title)}</title>
  <meta name="description" content="${esc(x.desc)}" />
  <link rel="canonical" href="${BASE}${PATHS[l]}" />
  <link rel="alternate" hreflang="de" href="${BASE}${PATHS.de}" />
  <link rel="alternate" hreflang="en" href="${BASE}${PATHS.en}" />
  <link rel="icon" href="../../icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="../../pages.css" />
</head>
<body>
<main>
  <p class="lang"><a href="../../${PATHS[o]}" hreflang="${o}" lang="${o}">${x.other}</a></p>
  <h1>${x.h1}</h1>
  <p><a href="../../?lang=${l}">${x.open}</a> · <a href="../">${x.back}</a></p>
  <h2>${x.own}</h2>
  <p>${esc(x.ownText)}</p>
  <p><a href="https://github.com/felsspat/solar-system/blob/main/LICENSE">${x.ownLink}</a> · <a href="https://github.com/felsspat/solar-system">${x.code}</a></p>
  <h2>${x.rest}</h2>
  <p>${esc(x.restText)} <a href="https://github.com/felsspat/solar-system/blob/main/CREDITS.md">${x.credits}</a>.</p>
${groups}
  <p>${esc(x.thanks)}</p>
</main>
</body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const l of ['de', 'en']) {
    const dir = new URL(`../public/${PATHS[l]}`, import.meta.url);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(new URL('index.html', dir), licensePage(l));
  }
}
