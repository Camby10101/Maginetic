// Bug hunt, files and workflow: number fields step from what was typed, and give it to the value before a press
// elsewhere acts. The field runs here in a small stand-in for the browser.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NumberField } from '../../src/ui/widgets';

/** Just enough of a browser for a number field: an input that takes and loses focus, and a window that hears presses. */
class FakeNode extends EventTarget {}
class FakeInput extends FakeNode {
  value = '';
  className = '';
  type = '';
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  setAttribute() {}
  select() {}
  closest() {
    return null;
  }
  contains(n: unknown) {
    return n === this;
  }
  focus() {
    page.activeElement = this;
    this.dispatchEvent(new Event('focus'));
  }
  blur() {
    if (page.activeElement !== this) return;
    page.activeElement = null;
    this.dispatchEvent(new Event('blur'));
  }
}
const page = { activeElement: null as FakeInput | null, createElement: () => new FakeInput() };
const win = new EventTarget();

beforeAll(() => {
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', win);
  vi.stubGlobal('Node', FakeNode);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const key = (el: EventTarget, k: string, shiftKey = false) => el.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: k, shiftKey }));
const wheel = (el: EventTarget, deltaY: number) => el.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaY, shiftKey: false }));

/** A press on `target` somewhere on the page, as the window hears it before the target does. */
function press(target: unknown) {
  const e = new Event('pointerdown', { cancelable: true });
  Object.defineProperty(e, 'target', { value: target });
  win.dispatchEvent(e);
}

/** A focused field holding `value`, and the changes it reports. */
function field(value: number, o: { min?: number; max?: number; step?: number } = {}) {
  const changes: number[] = [];
  const f = new NumberField({ min: o.min ?? 0, max: o.max ?? 100, step: o.step, value, onChange: (v) => changes.push(v) });
  const el = f.el as unknown as FakeInput;
  el.focus();
  return { f, el, changes };
}

describe('number fields', () => {
  it('step from what was typed with the arrow keys (20 then Up is 21)', () => {
    const { f, el, changes } = field(6);
    el.value = '20';
    key(el, 'ArrowUp');
    expect(f.value).toBe(21);
    expect(el.value).toBe('21');
    el.value = '10*2';
    key(el, 'ArrowDown', true);
    expect(f.value).toBe(10);
    // one change each, with no step to the typed number on the way
    expect(changes).toEqual([21, 10]);
  });

  it('step from the value when nothing was typed, or the text is no number', () => {
    const { f, el } = field(6);
    key(el, 'ArrowUp');
    expect(f.value).toBe(7);
    el.value = 'abc';
    key(el, 'ArrowUp');
    expect(f.value).toBe(8);
    expect(el.value).toBe('8');
  });

  it('round what was typed as the field shows it before stepping, and keep to the range', () => {
    const whole = field(6);
    whole.el.value = '100/3';
    key(whole.el, 'ArrowUp');
    expect(whole.f.value).toBe(34);
    whole.el.value = '500';
    key(whole.el, 'ArrowUp');
    expect(whole.f.value).toBe(100);
    const halves = field(1, { step: 0.5 });
    halves.el.value = '2.26';
    key(halves.el, 'ArrowDown');
    expect(halves.f.value).toBe(1.8);
  });

  it('take the wheel from what was typed too', () => {
    const { f, el } = field(6);
    el.value = '7';
    wheel(el, -100);
    expect(f.value).toBe(8);
  });

  it('give what was typed to the value before a press elsewhere acts on it', () => {
    const { f, el, changes } = field(6);
    el.value = '50';
    // a control that acts on the press itself, as graphs, scrub labels and layer rows do
    let seen = -1;
    const control = () => (seen = f.value);
    win.addEventListener('pointerdown', control);
    press({});
    win.removeEventListener('pointerdown', control);
    expect(page.activeElement).toBe(null);
    expect(changes).toEqual([50]);
    expect(seen).toBe(50);
  });

  it('stay in the field on a press on itself', () => {
    const { el, changes } = field(6);
    el.value = '9';
    press(el);
    expect(page.activeElement).toBe(el);
    expect(changes).toEqual([]);
    el.blur();
    expect(changes).toEqual([9]);
  });
});
