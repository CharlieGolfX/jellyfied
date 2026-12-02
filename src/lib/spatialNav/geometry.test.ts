import { describe, expect, it } from 'vitest';
import { pickNext, type Box } from './geometry';

const box = (left: number, top: number, width = 100, height = 150): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
});

// A home page: a row of cards, and a second row under it.
const row1 = [box(0, 0), box(120, 0), box(240, 0), box(360, 0)];
const row2 = [box(0, 200), box(120, 200), box(240, 200)];
const all = [...row1, ...row2];

describe('pickNext', () => {
  it('moves along a row to the next card, not the one after it', () => {
    expect(pickNext(row1[1], all, 'right')).toBe(2);
    expect(pickNext(row1[1], all, 'left')).toBe(0);
  });

  it('moves to the card straight below or above', () => {
    expect(pickNext(row1[1], all, 'down')).toBe(5);
    expect(pickNext(row2[2], all, 'up')).toBe(2);
  });

  it('prefers what lines up over what is closer at a slant', () => {
    // Far below but in line, against near but off to the side.
    const inLine = box(120, 600);
    const slanted = box(400, 180);
    expect(pickNext(row1[1], [inLine, slanted], 'down')).toBe(0);
  });

  it('goes to the nearest row down even when no card there lines up', () => {
    const wide = box(0, 0, 900, 40); // a toolbar
    const card = box(700, 100);
    const further = box(0, 600);
    expect(pickNext(wide, [card, further], 'down')).toBe(0);
  });

  it('finds nothing past the edge', () => {
    expect(pickNext(row1[3], all, 'right')).toBe(-1);
    expect(pickNext(row1[0], all, 'up')).toBe(-1);
  });

  it('skips what sits inside the current box, such as the buttons on a card', () => {
    const card = box(0, 0);
    const moreButton = box(70, 5, 24, 24);
    const nextCard = box(120, 0);
    expect(pickNext(card, [moreButton, nextCard], 'right')).toBe(1);
  });

  it('ignores boxes with no size', () => {
    expect(pickNext(row1[0], [box(120, 0, 0, 0), row1[2]], 'right')).toBe(1);
  });
});
