// Names and dots on a 2D canvas over the 3D view. Items come with a priority; one that would overlap a more important
// one is left out, so the screen stays readable at every zoom.
import type { Target } from '../targets';

export interface LabelItem {
  x: number;
  y: number;
  text: string;
  color: string;
  priority: number;
  target?: Target;
  /** Draw a dot (the thing is smaller than a few pixels). */
  dot: boolean;
  /** Radius of the visible disk in px (label goes beside it). */
  disk: number;
  focus?: boolean;
}

interface Drawn {
  item: LabelItem;
  box: [number, number, number, number];
}

export class Labels {
  private ctx: CanvasRenderingContext2D;
  private drawn: Drawn[] = [];
  private width = 0;
  private height = 0;
  private ratio = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(w: number, h: number, ratio: number) {
    this.width = w;
    this.height = h;
    this.ratio = ratio;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  draw(items: LabelItem[], showNames: boolean) {
    const g = this.ctx;
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    g.font = '13px system-ui, sans-serif';
    g.textBaseline = 'middle';
    items.sort((a, b) => b.priority - a.priority);
    this.drawn = [];
    const boxes: [number, number, number, number][] = [];
    const overlaps = (b: [number, number, number, number]) =>
      boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    for (const it of items) {
      if (it.x < -50 || it.y < -50 || it.x > this.width + 50 || it.y > this.height + 50) continue;
      const off = Math.max(6, it.disk + 4);
      const w = g.measureText(it.text).width;
      const dotBox: [number, number, number, number] = [it.x - 3, it.y - 3, it.x + 3, it.y + 3];
      // Right of the dot, else left, above or below.
      const places: [number, number, CanvasTextAlign][] = [[off, 0, 'left'], [-off, 0, 'right'], [4, -14, 'left'], [4, 14, 'left']];
      let place: [number, number, CanvasTextAlign] | null = null;
      let box: [number, number, number, number] = [0, 0, 0, 0];
      for (const pl of places) {
        const x0 = pl[2] === 'left' ? it.x + pl[0] - 2 : it.x + pl[0] - w - 2;
        const b: [number, number, number, number] = [x0, it.y + pl[1] - 9, x0 + w + 4, it.y + pl[1] + 9];
        if (it.focus || !overlaps(b)) { place = pl; box = b; break; }
      }
      if (!place || (!it.focus && overlaps(dotBox))) {
        // No room for the name: a dot alone still shows where the thing is.
        if (it.dot && !overlaps(dotBox) && it.priority > 0) {
          this.dot(it);
          boxes.push(dotBox);
          this.drawn.push({ item: it, box: dotBox });
        }
        continue;
      }
      if (it.dot) this.dot(it);
      if (it.focus && it.disk < 40) {
        g.strokeStyle = 'rgba(255,255,255,0.8)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(it.x, it.y, Math.max(9, it.disk + 5), 0, Math.PI * 2);
        g.stroke();
      }
      if (showNames || it.focus) {
        g.textAlign = place[2];
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fillText(it.text, it.x + place[0] + 1, it.y + place[1] + 1);
        g.fillStyle = it.color;
        g.fillText(it.text, it.x + place[0], it.y + place[1]);
        g.textAlign = 'left';
        boxes.push(box);
      }
      boxes.push(dotBox);
      this.drawn.push({ item: it, box: showNames || it.focus ? [Math.min(box[0], dotBox[0]), Math.min(box[1], dotBox[1]), Math.max(box[2], dotBox[2]), Math.max(box[3], dotBox[3])] : dotBox });
    }
  }

  /** Something else to draw on the same canvas, under the names of the next picture. */
  paint(draw: (g: CanvasRenderingContext2D) => void) {
    draw(this.ctx);
  }

  private dot(it: LabelItem) {
    const g = this.ctx;
    g.fillStyle = it.color;
    g.beginPath();
    g.arc(it.x, it.y, 2.5, 0, Math.PI * 2);
    g.fill();
  }

  /** The label, dot or disk under a screen point (the nearest); slack: px beside it that still count (a finger needs more). */
  pick(x: number, y: number, slack = 4): Target | null {
    let best: { d: number; t: Target } | null = null;
    for (const d of this.drawn) {
      if (!d.item.target) continue;
      const [x0, y0, x1, y1] = d.box;
      const inBox = x >= x0 - slack && x <= x1 + slack && y >= y0 - slack && y <= y1 + slack;
      const dist = Math.hypot(x - d.item.x, y - d.item.y);
      const inDisk = dist <= d.item.disk + slack;
      if (!inBox && !inDisk) continue;
      // Distance from the name or dot itself, so a finger on a name gets that one and not a neighbour's dot.
      const away = inDisk ? dist - d.item.disk : Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
      const near = Math.max(0, away) + dist * 0.01;
      if (!best || near < best.d) best = { d: near, t: d.item.target };
    }
    return best?.t ?? null;
  }
}
