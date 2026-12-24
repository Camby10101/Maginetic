// The toolbox: one button per tool group (with a flyout for grouped tools) and the colour chips.
import type { App } from '../app/app';
import { chipMenu } from '../app/colorcodes';
import { toolTarget } from '../app/keymap';
import { keysOf } from '../app/keys';
import { toHex } from '../core/color';
import { TOOLBOX, type ToolGroup } from '../tools/index';
import { pickColor } from './colorpicker';
import { h } from './dom';
import { icon } from './icons';
import { contextMenu, openMenu, type MenuItem } from './menu';

export class Toolbox {
  el: HTMLDivElement;
  private buttons = new Map<string, HTMLButtonElement>();
  private fgChip: HTMLDivElement;
  private bgChip: HTMLDivElement;

  constructor(private app: App) {
    this.el = h('div', { class: 'toolbox' });
    for (const g of TOOLBOX) {
      if (!g) {
        this.el.appendChild(h('div', { class: 'tb-sep' }));
        continue;
      }
      const b = h('button', { class: 'tool-btn', type: 'button', tabIndex: -1 });
      this.wire(b, g);
      this.buttons.set(g.id, b);
      this.el.appendChild(b);
    }
    this.fgChip = h('div', { class: 'chip fg', dataset: { tip: 'Foreground color', tipSub: 'Click to pick a color · right-click to copy or paste a hex code' } });
    this.bgChip = h('div', { class: 'chip bg', dataset: { tip: 'Background color', tipSub: 'Click to pick a color · right-click to copy or paste a hex code' } });
    const swap = h('button', { class: 'swap', type: 'button', tabIndex: -1, dataset: { tip: 'Swap colors', tipCmd: 'color.swap' } }, icon('swap'));
    const reset = h('button', { class: 'reset', type: 'button', tabIndex: -1, dataset: { tip: 'Default colors', tipCmd: 'color.reset' } }, icon('reset'));
    swap.addEventListener('click', () => app.swapColors());
    reset.addEventListener('click', () => app.resetColors());
    this.fgChip.addEventListener('click', async () => {
      const c = await pickColor(app.fg, 'Foreground Color');
      if (c) app.setFg(c);
    });
    this.bgChip.addEventListener('click', async () => {
      const c = await pickColor(app.bg, 'Background Color');
      if (c) app.setBg(c);
    });
    // right-click: copy or paste the colour as a hex code
    this.fgChip.addEventListener('contextmenu', (e) => contextMenu(e, chipMenu('fg')));
    this.bgChip.addEventListener('contextmenu', (e) => contextMenu(e, chipMenu('bg')));
    this.el.appendChild(h('div', { class: 'color-chips' }, this.bgChip, this.fgChip, swap, reset));

    app.events.on('tool', () => this.render());
    app.events.on('colors', () => this.renderColors());
    this.render();
    this.renderColors();
    new ResizeObserver(() => this.fit()).observe(this.el);
  }

  /** Keeps every tool visible in short windows: tighter buttons first, then two columns. */
  private fit() {
    const el = this.el;
    if (!el.clientHeight) return;
    const over = () => el.scrollHeight > el.clientHeight + 1;
    el.classList.remove('compact', 'two-col');
    if (!over()) return;
    el.classList.add('compact');
    if (over()) el.classList.replace('compact', 'two-col');
  }

  private wire(b: HTMLButtonElement, g: ToolGroup) {
    let holdTimer: number | undefined;
    let opened = false;
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      opened = false;
      if (g.tools.length > 1) {
        holdTimer = window.setTimeout(() => {
          opened = true;
          this.flyout(b, g);
        }, 380);
      }
    });
    const cancelHold = () => window.clearTimeout(holdTimer);
    b.addEventListener('pointerup', cancelHold);
    b.addEventListener('pointerleave', cancelHold);
    b.addEventListener('click', () => {
      if (opened) return;
      this.app.setTool(this.app.groupTool[g.id] ?? g.tools[0]);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (g.tools.length > 1) this.flyout(b, g);
    });
  }

  private flyout(b: HTMLElement, g: ToolGroup) {
    const r = b.getBoundingClientRect();
    const items: MenuItem[] = g.tools.map((id) => {
      const t = this.app.tools.get(id)!;
      return {
        label: t.name,
        icon: t.icon,
        key: keysOf(toolTarget(id))[0],
        checked: () => this.app.tool.id === id,
        action: () => this.app.setTool(id),
      };
    });
    openMenu(items, r.right + 2, r.top, { owner: b, minWidth: 200 });
  }

  private render() {
    const cur = this.app.tool;
    for (const g of TOOLBOX) {
      if (!g) continue;
      const b = this.buttons.get(g.id)!;
      const id = cur.group === g.id ? cur.id : this.app.groupTool[g.id] ?? g.tools[0];
      const t = this.app.tools.get(id);
      if (!t) continue;
      const kids: Node[] = [icon(t.icon)];
      if (g.tools.length > 1) kids.push(h('span', { class: 'flyout-mark' }));
      b.replaceChildren(...kids);
      b.classList.toggle('active', cur.group === g.id);
      b.dataset.tip = t.name;
      // the tool's shortcut when the tip shows (Edit › Keyboard Shortcuts can change it)
      b.dataset.tipCmd = toolTarget(t.id);
      if (g.tools.length > 1) b.dataset.tipSub = 'Hold or right-click for more tools';
      else delete b.dataset.tipSub;
    }
  }

  private renderColors() {
    this.fgChip.style.background = toHex(this.app.fg);
    this.bgChip.style.background = toHex(this.app.bg);
  }
}
