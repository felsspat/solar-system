// Two bodies side by side in the same scale, in a window of their own (?compare=earth,jupiter).
import { AmbientLight, Color, DirectionalLight, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, RepeatWrapping, RingGeometry, SRGBColorSpace,
  Scene, SphereGeometry, WebGLRenderer } from 'three';
import type { Body, SolarSystem } from './astro/system';
import { el } from './dom';
import { fmt, fmtBig, t } from './i18n';
import { copyLink } from './share';
import { bodyName } from './targets';
import { CENTRE_180, TEXTURE_BASE, loadTexture } from './view/bodies';

const PAIRS = [['earth', 'jupiter'], ['earth', 'moon'], ['earth', 'mars'], ['sun', 'jupiter'], ['moon', 'pluto'], ['ganymede', 'mercury'], ['earth', 'saturn']];
const size = (b: Body) => b.radiusEq ?? b.radius ?? 1;
const mean = (b: Body) => b.radius ?? size(b);
/** With its rings. */
const reach = (b: Body) => Math.max(size(b), b.rings?.outer ?? 0);

/** How the two compare: a heading, then one line each. */
export function compareText(a: Body, b: Body): { title: string; rows: [string, string][] } {
  if (a === b) return { title: t('compare.same'), rows: [] };
  const [big, little] = mean(a) >= mean(b) ? [a, b] : [b, a], r = mean(big) / mean(little);
  const rows: [string, string][] = [[t('compare.width'), t('compare.times', { x: fmtBig(r) })], [t('compare.volume'), t('compare.times', { x: fmtBig(r ** 3) })]];
  if (big.gm && little.gm) rows.push([t('compare.mass'), t('compare.times', { x: fmtBig(big.gm / little.gm) })]);
  return { title: t('compare.to', { big: bodyName(big), little: bodyName(little) }), rows };
}

export class Compare {
  private dialog = el('dialog', { id: 'compare', class: 'window', 'aria-labelledby': 'compare-title' }) as HTMLDialogElement;
  private pair: [Body, Body];
  private renderer: WebGLRenderer | null = null;
  private scene = new Scene();
  private camera = new OrthographicCamera();
  private models: { body: Body; group: Group; stand: Group; label: HTMLElement }[] = [];
  private turn = 0;
  private drag = 0;
  private box = el('div', { class: 'stage' });
  private text = el('div', { class: 'compare-text', 'aria-live': 'polite' });

  /** pause: the main picture rests meanwhile. */
  constructor(private system: SolarSystem, private pause: (on: boolean) => void) {
    this.pair = [system.get('earth')!, system.get('jupiter')!];
    document.body.append(this.dialog);
    this.dialog.addEventListener('click', e => { if (e.target === this.dialog) this.dialog.close(); });
    this.dialog.addEventListener('close', () => this.end());
    const light = new DirectionalLight(0xffffff, 3);
    light.position.set(-2, 1.2, 3);
    this.scene.add(light, new AmbientLight(0xffffff, 0.12));
    this.box.addEventListener('pointermove', e => { if (e.buttons) this.drag += e.movementX * 0.008; });
    window.addEventListener('resize', () => this.layout());
  }

  open(a?: string, b?: string) {
    const find = (id: string | undefined, or: Body) => {
      const x = id ? this.system.get(id) : undefined;
      return x?.radius ? x : or;
    };
    this.pair = [find(a, this.pair[0]), find(b, this.pair[1])];
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
    this.pause(true);
    this.renderer ??= this.start();
    this.build();
  }

  private start() {
    const r = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: navigator.userAgent.includes('Headless') });
    r.outputColorSpace = SRGBColorSpace;
    r.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.box.append(r.domElement);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = performance.now();
    const loop = () => {
      if (this.renderer !== r) return;
      const now = performance.now();
      this.turn += (still ? 0 : Math.min(0.1, (now - last) / 1000) * 0.12) + this.drag;
      this.drag = 0;
      last = now;
      for (const m of this.models) m.group.rotation.y = this.turn;
      r.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return r;
  }

  private end() {
    this.clear();
    this.renderer?.domElement.remove();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.pause(false);
  }

  private clear() {
    for (const { stand, label } of this.models) {
      stand.removeFromParent();
      label.remove();
      stand.traverse(o => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        const mat = m.material as MeshStandardMaterial;
        mat.map?.dispose();
        mat.alphaMap?.dispose();
        mat.dispose();
      });
    }
    this.models = [];
  }

  private render() {
    const close = el('button', { class: 'close', 'aria-label': t('about.close') }, '×');
    close.addEventListener('click', () => this.dialog.close());
    const groups: [string, (b: Body) => boolean][] = [['compare.planets', b => b.kind === 'planet' || b.kind === 'star'], ['tree.dwarfs', b => b.kind === 'dwarf'],
      ['compare.moons', b => b.kind === 'moon' && size(b) > 100], ['compare.small', b => ['asteroid', 'trojan', 'centaur', 'tno'].includes(b.kind)]];
    const select = (k: 0 | 1) => {
      const s = el('select', { 'aria-label': t(k ? 'compare.second' : 'compare.first') }) as HTMLSelectElement;
      for (const [title, fits] of groups) {
        const list = this.system.bodies.filter(b => b.radius && !b.lagrange && fits(b));
        if (title !== 'compare.planets') list.sort((x, y) => size(y) - size(x));
        s.append(el('optgroup', { label: t(title) }, ...list.map(b => el('option', { value: b.id }, bodyName(b)))));
      }
      s.value = this.pair[k].id;
      s.addEventListener('change', () => {
        this.pair[k] = this.system.get(s.value)!;
        this.build();
      });
      return s;
    };
    const chips = PAIRS.filter(p => p.every(id => this.system.get(id))).map(([a, b]) => {
      const c = el('button', { class: 'chip' }, `${bodyName(this.system.get(a)!)} · ${bodyName(this.system.get(b)!)}`);
      c.addEventListener('click', () => this.open(a, b));
      return c;
    });
    const link = el('button', { class: 'chip' }, '🔗 ' + t('compare.share'));
    link.addEventListener('click', () => void copyLink(`${location.origin}${location.pathname}?compare=${this.pair.map(b => b.id).join()}`));
    this.dialog.replaceChildren(close, el('h2', { id: 'compare-title', tabindex: '-1', autofocus: '' }, t('compare.title')),
      el('div', { class: 'picks' }, select(0), el('span', { 'aria-hidden': 'true' }, '↔'), select(1)), this.box, this.text, el('div', { class: 'chips' }, ...chips, link));
  }

  private build() {
    this.clear();
    const { title, rows } = compareText(...this.pair);
    this.text.replaceChildren(el('h3', {}, title), el('table', { class: 'facts' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))));
    for (const body of this.pair) this.models.push(this.model(body));
    this.layout();
  }

  private model(body: Body) {
    const group = new Group(), stand = new Group(), r = size(body), renderer = this.renderer!;
    const there = () => this.models.some(q => q.group === group);
    const m = body.kind === 'star' ? new MeshBasicMaterial({ color: 0xffd27a }) : new MeshStandardMaterial({ color: body.texture ? 0xffffff : 0x9a958c, roughness: 1, metalness: 0 });
    const ball = new Mesh(new SphereGeometry(1, 128, 64), m);
    ball.scale.set(r, body.radiusPolar ?? r, r);
    group.add(ball);
    const map = body.texture === 'venus' ? 'venus-atmosphere' : body.texture;
    let best = 0;
    if (map) ['-small', ''].forEach((s, level) => loadTexture(`${TEXTURE_BASE}${map}${s}.jpg`, renderer, x => {
      if (!there() || best > level) return x.dispose();
      best = level + 1;
      if (CENTRE_180.has(map)) {
        x.wrapS = RepeatWrapping;
        x.offset.x = 0.5;
      }
      m.map?.dispose();
      m.map = x;
      m.color = new Color(0xffffff);
      m.needsUpdate = true;
    }, 2048));
    if (body.id === 'earth') {
      const air = new MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1 }), clouds = new Mesh(new SphereGeometry(r * 1.004, 96, 48), air);
      clouds.visible = false;
      group.add(clouds);
      loadTexture(`${TEXTURE_BASE}earth-clouds-small.jpg`, renderer, x => {
        if (!there()) return x.dispose();
        x.colorSpace = '';
        air.alphaMap = x;
        air.needsUpdate = clouds.visible = true;
      });
    }
    if (body.rings) {
      const { inner, outer, texture } = body.rings, geo = new RingGeometry(inner, outer, 192, 1), pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let k = 0; k < pos.count; k++) uv.setXY(k, (Math.hypot(pos.getX(k), pos.getY(k)) - inner) / (outer - inner), 0.5);
      const ice = new MeshBasicMaterial({ side: DoubleSide, transparent: true, depthWrite: false, color: new Color(0.75, 0.72, 0.68) });
      const ring = new Mesh(geo, ice);
      ring.visible = false;
      ring.rotation.x = -Math.PI / 2;
      group.add(ring);
      loadTexture(`${TEXTURE_BASE}${texture}.png`, renderer, x => {
        if (!there()) return x.dispose();
        ice.map = x;
        ice.needsUpdate = ring.visible = true;
      });
    }
    // Leaning a little towards us, so that a globe looks like one and rings show.
    stand.rotation.set(0.35, 0, -0.12);
    stand.add(group);
    this.scene.add(stand);
    const label = el('div', { class: 'name' }, el('b', {}, bodyName(body)), el('span', {}, `${fmt(2 * mean(body), 4)} km`));
    this.box.append(label);
    return { body, group, stand, label };
  }

  /** Both as large as they fit: side by side, on upright screens one above the other. */
  private layout() {
    if (!this.renderer || this.models.length < 2) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    const [a, b] = this.models.map(m => reach(m.body)), up = h > w * 1.1, room = 54; // px for the names
    const km = up ? Math.max((2 * Math.max(a, b)) / (w * 0.94), (2 * (a + b)) / (h - 2 * room - 24)) // per pixel
      : Math.max((2.12 * (a + b)) / (w * 0.94), (2 * Math.max(...this.models.map(m => size(m.body)))) / (h - room - 24));
    Object.assign(this.camera, { left: (-w / 2) * km, right: (w / 2) * km, top: (h / 2) * km, bottom: (-h / 2) * km, near: -1e7, far: 1e7 });
    this.camera.updateProjectionMatrix();
    // Rings seen at a slant: less high than wide.
    const low = this.models.map(m => Math.max(size(m.body), 0.45 * reach(m.body)));
    this.models.forEach(({ body, stand, label }, k) => {
      // Places in pixels from the top left corner.
      const px = [a, b][k] / km, half = (1.06 * (a + b)) / km;
      const x = up ? w / 2 : w / 2 + (k ? half - px : px - half);
      const y = up ? (h - (2 * (a + b)) / km - 2 * room) / 2 + (k ? (2 * a) / km + room + px : px) : (h - room) / 2;
      stand.position.set((x - w / 2) * km, (h / 2 - y) * km, 0);
      label.style.left = `${Math.min(w - 60, Math.max(60, x))}px`;
      label.style.top = `${y + Math.max(low[k] / km, 4) + 4}px`;
      // So small that it is easily missed: an arrow points at it.
      label.classList.toggle('tiny', size(body) / km < 5);
    });
  }
}
