// Pages about what people search for (eclipse of 2027, where the ISS is, where Voyager 1 is) → de/<name>/index.html, en/<name>/index.html.
// Vite builds them beside the app (vite.config.ts); src/topic.ts fills in the live values.
//   node scripts/build-topics.mjs      (after every change here; a test notices)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), SITE = 'https://felsspat.github.io/solar-system/';

/**
 * The eclipse of 2 August 2027 at some places, times in UTC; computed with src/astro/eclipses.ts (tests/pages.test.ts compares).
 * name de, name en, latitude, longitude, hours ahead of UTC, start, middle, end, share of the Sun's disk covered (%), total for seconds.
 */
export const PLACES = [
  ['Berlin', 'Berlin', 52.52, 13.405, 2, '08:18', '09:14', '10:12', 34, 0],
  ['Hamburg', 'Hamburg', 53.55, 9.99, 2, '08:17', '09:11', '10:07', 32, 0],
  ['Frankfurt am Main', 'Frankfurt', 50.11, 8.68, 2, '08:09', '09:09', '10:11', 45, 0],
  ['München', 'Munich', 48.137, 11.575, 2, '08:09', '09:12', '10:17', 50, 0],
  ['Wien', 'Vienna', 48.21, 16.37, 2, '08:15', '09:18', '10:23', 47, 0],
  ['Zürich', 'Zurich', 47.377, 8.54, 2, '08:05', '09:08', '10:15', 55, 0],
  ['London', 'London', 51.507, -0.128, 1, '08:04', '09:01', '10:00', 42, 0],
  ['Paris', 'Paris', 48.857, 2.352, 2, '08:01', '09:02', '10:05', 51, 0],
  ['Rom', 'Rome', 41.9, 12.5, 2, '08:03', '09:13', '10:27', 74, 0],
  ['Madrid', 'Madrid', 40.417, -3.704, 2, '07:46', '08:52', '10:03', 86, 0],
  ['Málaga', 'Málaga', 36.72, -4.42, 2, '07:43', '08:50', '10:03', 100, 100],
  ['Cádiz', 'Cádiz', 36.53, -6.29, 2, '07:41', '08:48', '10:00', 100, 167],
  ['Luxor', 'Luxor', 25.69, 32.64, 3, '08:41', '10:06', '11:27', 100, 385],
];
const at = (utc, zone) => {
  const [h, m] = utc.split(':').map(Number);
  return `${String(h + zone).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};
const lasts = s => {
  const tens = Math.floor(s / 10);
  return `total, ${Math.floor(tens / 6)} min ${(tens % 6) * 10} s`;
};
const table = (l, heads) => `<div class="wide"><table class="places">
    <tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr>
${PLACES.map(([de, en, lat, lon, zone, a, b, c, share, total]) => `    <tr><th><a href="../../?lang=${l}&amp;sky=${lat},${lon},50&amp;look=sun&amp;date=2027-08-02T${b}">${l === 'de' ? de : en}</a></th><td>${at(a, zone)}</td><td>${at(b, zone)}</td><td>${at(c, zone)}</td><td>${total ? lasts(total) : `${share} %`}</td></tr>`).join('\n')}
  </table></div>`;

/** Values the page fills in; what stands there before is for readers without scripts. */
const live = (l, rows) => `<table class="live">
${rows.map(([key, name]) => `    <tr><th>${name}</th><td data-live="${key}">…</td></tr>`).join('\n')}
  </table>
  <noscript><p>${l === 'de' ? 'Die aktuellen Werte rechnet dein Browser aus, dafür muss JavaScript eingeschaltet sein.' : 'Your browser computes the current values; JavaScript has to be switched on for that.'}</p></noscript>`;

export const TOPICS = [
  {
    id: 'eclipse', picture: 'eclipse.jpg', dir: { de: 'sonnenfinsternis-2027', en: 'solar-eclipse-2027' },
    de: {
      title: 'Sonnenfinsternis am 2. August 2027: Uhrzeiten und wo man sie sieht',
      description: 'Totale Sonnenfinsternis am 2. August 2027: Uhrzeiten für Berlin, Hamburg, München, Wien, Zürich und mehr, wo sie total ist und wie sie an deinem Ort aussieht, in 3D.',
      alt: 'Der Schatten des Mondes auf der Erde bei der Sonnenfinsternis am 2. August 2027',
      link: 'Sonnenfinsternis 2. August 2027',
      body: l => `<p>Am Montag, dem 2. August 2027, zieht der Schatten des Mondes über Südspanien, Nordafrika und die Arabische Halbinsel. In Ägypten bleibt die Sonne mehr als sechs Minuten ganz bedeckt, so lange wie bei keiner anderen Finsternis bis 2114. In Deutschland, Österreich und der Schweiz ist sie am Vormittag teilweise bedeckt.</p>
  <p><a class="go" href="../../?lang=de&amp;event=solar-10075&amp;from=space">Den Schatten in 3D ansehen</a></p>
  {picture}
  <h2>Uhrzeiten</h2>
  <p>Angegeben ist die Ortszeit (Sommerzeit). Ein Klick auf den Ort zeigt den Himmel dort.</p>
  ${table(l, ['Ort', 'Beginn', 'Mitte', 'Ende', 'bedeckt'])}
  <p class="small">Selbst gerechnet, auf etwa 2 Minuten genau; die Dauer der Totalität auf etwa 20 Sekunden. Bedeckt: Anteil der Sonnenscheibe.</p>
  <h2>Wo ist sie total?</h2>
  <p>Nur in einem rund 250 km breiten Streifen: von der Straße von Gibraltar (Cádiz, Málaga, Tanger) über den Norden Algeriens, Tunesien, Libyen und Ägypten (Luxor) nach Saudi-Arabien (Dschidda, Mekka), Jemen und Somalia. Außerhalb dieses Streifens bleibt immer ein Teil der Sonne sichtbar.</p>
  <h2>An deinem Ort</h2>
  <p>In der 3D-Ansicht findest du unter „Ereignisse“ alle Sonnen- und Mondfinsternisse von 1980 bis 2050. Trägst du deinen Ort ein, siehst du, wie weit die Sonne bei dir bedeckt ist.</p>
  <h2>Achtung, Augen schützen</h2>
  <p>Nie ohne Sonnenfinsternisbrille in die Sonne sehen, auch dann nicht, wenn nur noch eine schmale Sichel übrig ist. Nur während der totalen Phase, wenn die Sonne ganz bedeckt ist, geht es ohne. In Deutschland, Österreich und der Schweiz gibt es diese Phase nicht: Dort braucht man die Brille die ganze Zeit.</p>`,
    },
    en: {
      title: 'Solar eclipse of 2 August 2027: times and where to see it',
      description: 'Total solar eclipse of 2 August 2027: times for London, Madrid, Paris, Rome, Luxor and more, where it is total and what it looks like from your place, in 3D.',
      alt: 'The Moon’s shadow on the Earth in the solar eclipse of 2 August 2027',
      link: 'Solar eclipse of 2 August 2027',
      body: l => `<p>On Monday, 2 August 2027, the Moon’s shadow crosses southern Spain, North Africa and the Arabian Peninsula. In Egypt the Sun stays completely covered for more than six minutes, longer than in any other eclipse until 2114. In most of Europe it is partly covered in the morning.</p>
  <p><a class="go" href="../../?lang=en&amp;event=solar-10075&amp;from=space">See the shadow in 3D</a></p>
  {picture}
  <h2>Times</h2>
  <p>In local time (summer time). Click a place to see the sky there.</p>
  ${table(l, ['Place', 'Start', 'Middle', 'End', 'covered'])}
  <p class="small">Our own computation, good to about 2 minutes; the length of totality to about 20 seconds. Covered: share of the Sun’s disk.</p>
  <h2>Where is it total?</h2>
  <p>Only in a strip about 250 km wide: from the Strait of Gibraltar (Cádiz, Málaga, Tangier) across northern Algeria, Tunisia, Libya and Egypt (Luxor) to Saudi Arabia (Jeddah, Mecca), Yemen and Somalia. Outside this strip a part of the Sun always stays visible.</p>
  <h2>At your place</h2>
  <p>In the 3D view you find all solar and lunar eclipses from 1980 to 2050 under “Events”. Enter your place to see how much of the Sun is covered there.</p>
  <h2>Protect your eyes</h2>
  <p>Never look at the Sun without eclipse glasses, not even when only a thin crescent is left. Only during totality, when the Sun is completely covered, can you do without. Outside the strip there is no such phase: there you need the glasses all the time.</p>`,
    },
  },
  {
    id: 'iss', picture: 'iss.jpg', dir: { de: 'iss', en: 'iss' },
    de: {
      title: 'Wo ist die ISS gerade? Live in 3D, mit den nächsten Überflügen',
      description: 'Wo ist die Internationale Raumstation jetzt, und wann ist sie an deinem Ort am Himmel zu sehen? Live-Position, Höhe, Geschwindigkeit und die Überflüge der nächsten 7 Tage.',
      alt: 'Die Internationale Raumstation als 3D-Modell über der Erde',
      link: 'Wo ist die ISS gerade?',
      body: l => `<p>Die Internationale Raumstation umkreist die Erde in gut anderthalb Stunden, etwa 420 km hoch. Nach der Sonne, dem Mond und der Venus ist sie oft das Hellste am Himmel.</p>
  <h2>Jetzt gerade</h2>
  ${live(l, [['place', 'Sie steht über'], ['height', 'Höhe'], ['speed', 'Geschwindigkeit'], ['light', 'Licht'], ['age', 'Bahndaten vom']])}
  <p><a class="go" href="../../?lang=de#body=sat-25544">Live in 3D ansehen</a></p>
  {picture}
  <h2>Wann sehe ich die ISS?</h2>
  <p>Man sieht sie ohne Fernrohr: ein heller Punkt, der in wenigen Minuten ruhig über den Himmel zieht, ohne zu blinken. Sichtbar ist sie nur, wenn es bei dir dunkel ist und sie selbst noch in der Sonne fliegt, also am Abend oder am frühen Morgen.</p>
  <div id="passes"></div>
  <h2>Gut zu wissen</h2>
  <ul>
    <li>Blinkt der Punkt oder hat er farbige Lichter, ist es ein Flugzeug.</li>
    <li>Wird die ISS mitten am Himmel plötzlich dunkel, ist sie in den Schatten der Erde geflogen.</li>
    <li>Nördlich von etwa 70° Breite kommt sie nie über den Horizont.</li>
  </ul>`,
    },
    en: {
      title: 'Where is the ISS now? Live in 3D, with the next passes',
      description: 'Where is the International Space Station right now, and when can you see it from your place? Live position, height, speed and the passes of the next 7 days.',
      alt: 'The International Space Station as a 3D model above the Earth',
      link: 'Where is the ISS now?',
      body: l => `<p>The International Space Station circles the Earth in a little over an hour and a half, about 420 km up. After the Sun, the Moon and Venus it is often the brightest thing in the sky.</p>
  <h2>Right now</h2>
  ${live(l, [['place', 'It is above'], ['height', 'Height'], ['speed', 'Speed'], ['light', 'Light'], ['age', 'Orbit data of']])}
  <p><a class="go" href="../../?lang=en#body=sat-25544">See it live in 3D</a></p>
  {picture}
  <h2>When can I see the ISS?</h2>
  <p>You can see it without a telescope: a bright point that crosses the sky calmly in a few minutes, without blinking. It is visible only when it is dark at your place and the station itself is still in sunlight, so in the evening or early in the morning.</p>
  <div id="passes"></div>
  <h2>Good to know</h2>
  <ul>
    <li>If the point blinks or has coloured lights, it is an aeroplane.</li>
    <li>If the ISS suddenly goes dark in the middle of the sky, it has flown into the Earth’s shadow.</li>
    <li>North of about 70° latitude it never rises above the horizon.</li>
  </ul>`,
    },
  },
  {
    id: 'voyager', picture: 'voyager.jpg', dir: { de: 'voyager-1', en: 'voyager-1' },
    de: {
      title: 'Wo ist Voyager 1 gerade? Entfernung live',
      description: 'Wie weit ist Voyager 1 heute von der Erde und der Sonne entfernt, wie schnell fliegt sie, und wie lange braucht ihr Funksignal? Live gerechnet, mit 3D-Ansicht.',
      alt: 'Die Raumsonde Voyager 1 als 3D-Modell',
      link: 'Wo ist Voyager 1 gerade?',
      body: l => `<p>Voyager 1 ist das am weitesten entfernte Ding, das Menschen je gebaut haben. Die Sonde startete am 5. September 1977, flog 1979 an Jupiter und 1980 an Saturn vorbei und ist seit 2012 im Raum zwischen den Sternen unterwegs.</p>
  <h2>Jetzt gerade</h2>
  ${live(l, [['earth', 'Von der Erde'], ['sun', 'Von der Sonne'], ['signal', 'Ein Funksignal braucht'], ['speed', 'Geschwindigkeit (zur Sonne)'], ['since', 'Unterwegs seit']])}
  <p><a class="go" href="../../?lang=de#body=sc-31">In 3D ansehen</a> <a class="go second" href="../../?lang=de&amp;tour=voyager">Mit Voyager auf Tour</a></p>
  {picture}
  <h2>Warum kommt sie der Erde manchmal näher?</h2>
  <p>Die Erde läuft schneller um die Sonne, als Voyager davonfliegt. Einige Monate im Jahr bewegen wir uns der Sonde hinterher, dann schrumpft ihr Abstand zur Erde. Der Abstand zur Sonne wächst immer.</p>
  <h2>Wohin fliegt sie?</h2>
  <p>Richtung Sternbild Schlangenträger. In etwa 40.000 Jahren zieht sie in rund 1,6 Lichtjahren Abstand an einem kleinen Stern namens Gliese 445 vorbei.</p>`,
    },
    en: {
      title: 'Where is Voyager 1 now? Distance live',
      description: 'How far is Voyager 1 from the Earth and the Sun today, how fast does it fly, and how long does its radio signal take? Computed live, with a 3D view.',
      alt: 'The space probe Voyager 1 as a 3D model',
      link: 'Where is Voyager 1 now?',
      body: l => `<p>Voyager 1 is the most distant thing people have ever built. The probe was launched on 5 September 1977, passed Jupiter in 1979 and Saturn in 1980, and has been in the space between the stars since 2012.</p>
  <h2>Right now</h2>
  ${live(l, [['earth', 'From the Earth'], ['sun', 'From the Sun'], ['signal', 'A radio signal takes'], ['speed', 'Speed (relative to the Sun)'], ['since', 'On its way for']])}
  <p><a class="go" href="../../?lang=en#body=sc-31">See it in 3D</a> <a class="go second" href="../../?lang=en&amp;tour=voyager">On tour with Voyager</a></p>
  {picture}
  <h2>Why does it sometimes come closer to the Earth?</h2>
  <p>The Earth moves around the Sun faster than Voyager flies away. For some months every year we move after the probe, and its distance from the Earth shrinks. Its distance from the Sun always grows.</p>
  <h2>Where is it going?</h2>
  <p>Towards the constellation Ophiuchus. In about 40,000 years it will pass a small star called Gliese 445 at a distance of about 1.6 light years.</p>`,
    },
  },
];

/** The page as it has to be in de/ or en/. */
export function topicPage(topic, l) {
  const x = topic[l], url = k => `${SITE}${k}/${topic.dir[k]}/`, other = l === 'de' ? 'en' : 'de';
  const picture = `<img src="/pictures/${topic.picture}" width="1200" height="630" alt="${x.alt}" />`;
  const more = TOPICS.filter(y => y !== topic).map(y => `<a href="../${y.dir[l]}/">${y[l].link}</a>`).join(' ');
  return `<!doctype html>
<!-- Made by scripts/build-topics.mjs: change it there. -->
<html lang="${l}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${x.title}</title>
  <meta name="description" content="${x.description}" />
  <link rel="canonical" href="${url(l)}" />
  <link rel="alternate" hreflang="de" href="${url('de')}" />
  <link rel="alternate" hreflang="en" href="${url('en')}" />
  <link rel="alternate" hreflang="x-default" href="${url('en')}" />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${x.title}" />
  <meta property="og:description" content="${x.description}" />
  <meta property="og:url" content="${url(l)}" />
  <meta property="og:image" content="${SITE}pictures/${topic.picture}" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="stylesheet" href="/pages.css" />
</head>
<body data-topic="${topic.id}">
<main>
  <p class="lang"><a href="../../${other}/${topic.dir[other]}/" hreflang="${other}" lang="${other}">${other === 'de' ? 'Deutsch' : 'English'}</a></p>
  <h1>${x.title.split(/: |\? /)[0]}${x.title.includes('? ') ? '?' : ''}</h1>
  ${x.body(l).replace('{picture}', picture)}
${topic.id === 'eclipse' ? '' : '  <div id="films"></div>\n'}  <h2>${l === 'de' ? 'Mehr' : 'More'}</h2>
  <p class="list">${more} <a href="../">${l === 'de' ? 'Was die Seite alles zeigt' : 'All that this site shows'}</a></p>
  <p class="small">${l === 'de' ? `Ohne Cookies, ohne Tracking, ohne Werbung${topic.id === 'eclipse' ? '' : ' (Ausnahme: YouTube-Videos, erst nach deiner Zustimmung)'}. Bahndaten: NASA/JPL und CelesTrak.` : `No cookies, no tracking, no advertising${topic.id === 'eclipse' ? '' : ' (exception: YouTube videos, only after you agree)'}. Orbit data: NASA/JPL and CelesTrak.`}</p>
</main>${topic.id === 'eclipse' ? '' : '\n<script type="module" src="/src/topic.ts"></script>'}
</body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const topic of TOPICS) for (const l of ['de', 'en']) {
    const dir = path.join(ROOT, l, topic.dir[l]);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), topicPage(topic, l));
  }
  console.log(`${TOPICS.length * 2} pages`);
}
