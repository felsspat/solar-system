// The quiz after a guided tour: questions in src/data/quiz.json, shown in the tour's card (src/tours.ts).
import data from './data/quiz.json';
import { el } from './dom';
import { lang, t } from './i18n';

type Text = { de: string; en: string };
export interface Question {
  /** Where the tour tells it (from 1). */
  stop: number;
  q: Text;
  /** The first one is right. */
  a: Text[];
  why: Text;
}
export const QUIZ = data.quiz as Record<string, Question[]>;

const tx = (v: Text) => v[lang];

/** One run through the questions of a tour. */
export class QuizRun {
  readonly questions: Question[];
  /** For each question the order in which its answers are shown. */
  readonly order: number[][];
  /** The answer given to each question; 0 is right. */
  readonly given: number[] = [];
  /** The question shown; the number of questions: the result. */
  index = 0;

  constructor(readonly tour: string, random = Math.random) {
    this.questions = QUIZ[tour];
    this.order = this.questions.map(x => {
      const o = x.a.map((_, k) => k);
      for (let k = o.length - 1; k > 0; k--) {
        const j = Math.floor(random() * (k + 1));
        [o[k], o[j]] = [o[j], o[k]];
      }
      return o;
    });
  }

  get done() { return this.index >= this.questions.length; }
  get answered() { return this.given.length > this.index; }
  get right() { return this.given.filter(g => g === 0).length; }

  /** place: which of the answers as shown; only the first one given counts. */
  answer(place: number): boolean {
    const g = this.done || this.answered ? undefined : this.order[this.index][place];
    if (g === undefined) return false;
    this.given.push(g);
    return true;
  }
  next(): boolean {
    if (!this.answered) return false;
    this.index++;
    return true;
  }
}

/** The best results, kept in the browser only. */
function results(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem('quiz') ?? '{}') ?? {};
  } catch {
    return {};
  }
}
export const best = (tour: string): number | undefined => results()[tour];
export function keepBest(tour: string, right: number) {
  const all = results();
  if (right <= (all[tour] ?? -1)) return;
  try {
    localStorage.setItem('quiz', JSON.stringify({ ...all, [tour]: right }));
  } catch { /* no room or not allowed: then it is not kept */ }
}

export const stars = (right: number, of: number) => {
  const e = el('span', { class: 'stars', role: 'img', 'aria-label': t('quiz.score', { n: right, of }) }, '★'.repeat(right));
  e.append(el('span', { class: 'none' }, '★'.repeat(of - right)));
  return e;
};

export interface QuizActs { answer(place: number): void; next(): void; again(): void; back(): void; stop(n: number): void; end(): void }

/** What the card of the tour shows during the quiz. */
export function quizCard(run: QuizRun, act: QuizActs): { title: string; body: HTMLElement; steps: HTMLElement } {
  const step = (text: string, f: () => void, cls = 'step') => {
    const b = el('button', { class: cls }, text);
    b.addEventListener('click', f);
    return b;
  };
  const of = run.questions.length;
  if (run.done) {
    const n = run.right, body = el('div', { class: 'body quiz' }, el('p', { class: 'result' }, stars(n, of)),
      el('p', {}, `${t('quiz.score', { n, of })} ${t(n === of ? 'quiz.all' : n * 2 > of ? 'quiz.good' : 'quiz.some')}`));
    run.questions.forEach((x, k) => {
      if (!run.given[k]) return;
      const look = el('button', { class: 'link-button' }, t('quiz.look', { n: x.stop }));
      look.addEventListener('click', () => act.stop(x.stop));
      body.append(el('div', { class: 'missed' }, el('div', {}, tx(x.q)), el('b', {}, tx(x.a[0])), look));
    });
    return { title: t('quiz.result'), body, steps: el('div', { class: 'steps' }, step('↻ ' + t('quiz.again'), act.again), step(t('tour.end'), act.end, 'step next')) };
  }
  const x = run.questions[run.index], given = run.given[run.index];
  const body = el('div', { class: 'body quiz' }, ...run.order[run.index].map((a, place) => {
    const cls = !run.answered ? '' : a === 0 ? ' right' : a === given ? ' wrong' : ' other';
    const b = el('button', { class: 'answer' + cls }, el('span', { class: 'mark', 'aria-hidden': 'true' }, cls === ' right' ? '✓' : cls === ' wrong' ? '✗' : String(place + 1)), el('span', {}, tx(x.a[a])));
    b.disabled = run.answered;
    b.addEventListener('click', () => act.answer(place));
    return b;
  }));
  if (run.answered) body.append(el('p', { class: given === 0 ? 'why good' : 'why' }, el('b', {}, t(given === 0 ? 'quiz.right' : 'quiz.wrong')), ' ', tx(x.why)));
  const next = step(t(run.index === of - 1 ? 'quiz.toResult' : 'quiz.next') + ' →', act.next, 'step next');
  next.disabled = !run.answered;
  return { title: tx(x.q), body, steps: el('div', { class: 'steps' }, step('← ' + t('quiz.back'), act.back), next) };
}
