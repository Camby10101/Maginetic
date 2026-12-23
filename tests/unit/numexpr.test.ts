import { describe, expect, it } from 'vitest';
import { readNumber } from '../../src/core/numexpr';

const read = (text: string, current = 10, negatives = false) => readNumber(text, { current, negatives });

describe('maths in number fields', () => {
  it('reads plain numbers, with a comma or a point for decimals', () => {
    expect(read('42')).toBe(42);
    expect(read(' 7.5 ')).toBe(7.5);
    expect(read('7,5')).toBe(7.5);
    expect(read('.25')).toBe(0.25);
    expect(read('3.')).toBe(3);
  });

  it('works out sums with the usual order', () => {
    expect(read('32*2')).toBe(64);
    expect(read('100/3')).toBeCloseTo(33.3333, 4);
    expect(read('(8+8)*2')).toBe(32);
    expect(read('8+8*2')).toBe(24);
    expect(read('2*(3+(4-1))/3')).toBe(4);
    expect(read('10 - 2 - 3')).toBe(5);
    expect(read('64/4/2')).toBe(8);
    expect(read('3×4')).toBe(12);
    expect(read('9÷3')).toBe(3);
  });

  it('changes the current value when the text starts with an operator', () => {
    expect(read('+8', 32)).toBe(40);
    expect(read('-8', 32)).toBe(24);
    expect(read('*2', 32)).toBe(64);
    expect(read('/4', 32)).toBe(8);
    // the rest follows the usual order: 32 - (8 * 2)
    expect(read('-8*2', 32)).toBe(16);
    expect(read('+(1+1)*3', 32)).toBe(38);
    expect(read('−8', 32)).toBe(24); // a typographic minus
  });

  it('reads "-8" as a negative number in fields that take one, where "+-8" takes 8 away', () => {
    expect(read('-8', 32, true)).toBe(-8);
    expect(read('+-8', 32, true)).toBe(24);
    expect(read('+8', 32, true)).toBe(40);
    expect(read('-8*2', 32, true)).toBe(-16);
    expect(read('2*-3', 0, true)).toBe(-6);
  });

  it('allows a unit after a number', () => {
    expect(read('32px')).toBe(32);
    expect(read('50 %')).toBe(50);
    expect(read('45°')).toBe(45);
    expect(read('16px*2')).toBe(32);
  });

  it('refuses anything else', () => {
    for (const bad of ['', '   ', 'abc', 'px', '8+', '*', '+', '(8+8', '8+8)', '()', '2(3)', '8 8', '1.2.3', '1e3', '0x10', '8/0', '8/(4-4)', 'alert(1)', '2**3', '#ff'])
      expect(read(bad), bad).toBeNull();
    expect(read('('.repeat(80) + '1' + ')'.repeat(80))).toBeNull();
    expect(read('1+'.repeat(150) + '1')).toBeNull();
  });
});
