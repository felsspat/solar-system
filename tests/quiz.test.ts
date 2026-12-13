import { describe, expect, it } from 'vitest';
import tours from '../src/data/tours.json';
import { QUIZ, QuizRun } from '../src/quiz';

describe('Quiz after a tour', () => {
  it('every tour has five questions, in both languages, each told at a stop that exists', () => {
    expect(Object.keys(QUIZ).sort()).toEqual(tours.tours.map(x => x.id).sort());
    for (const tour of tours.tours) {
      expect(QUIZ[tour.id].length, tour.id).toBe(5);
      for (const x of QUIZ[tour.id]) {
        const where = `${tour.id}: ${x.q.en}`;
        expect(x.stop >= 1 && x.stop <= tour.stops.length, where).toBe(true);
        expect(x.a.length, where).toBe(3);
        for (const v of [x.q, x.why, ...x.a]) expect(v.de && v.en, where).toBeTruthy();
        for (const l of ['de', 'en'] as const) expect(new Set(x.a.map(v => v[l])).size, where).toBe(3);
      }
    }
  });
  it('the right answer is not always at the same place', () => {
    const places = new Set<number>();
    for (let k = 0; k < 50; k++) for (const o of new QuizRun('voyager').order) {
      expect([...o].sort()).toEqual([0, 1, 2]);
      places.add(o.indexOf(0));
    }
    expect(places.size).toBe(3);
  });
  it('counts the first answer only, and goes on only after one', () => {
    const run = new QuizRun('voyager');
    expect(run.next()).toBe(false);
    expect(run.answer(7)).toBe(false);
    expect(run.answer(run.order[0].indexOf(1))).toBe(true);
    expect(run.answer(run.order[0].indexOf(0))).toBe(false);
    expect(run.right).toBe(0);
    while (!run.done) {
      run.answer(run.order[run.index].indexOf(0));
      run.next();
    }
    expect(run.right).toBe(4);
    expect(run.answer(0)).toBe(false);
  });
});
