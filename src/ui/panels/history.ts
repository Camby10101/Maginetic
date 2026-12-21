// History panel: every undo step, click a step to go back (or forward) to it.
import type { App } from '../../app/app';
import { runCommand } from '../../app/commands';
import type { PanelContent } from '../dock';
import { h } from '../dom';
import { icon } from '../icons';
import { iconButton } from '../widgets';

export class HistoryPanel implements PanelContent {
  el: HTMLDivElement;
  tools: HTMLElement[];
  private queued = false;

  constructor(private app: App) {
    this.el = h('div', { class: 'history-list' });
    this.tools = [
      iconButton('undo', 'Undo', () => void runCommand('edit.undo'), 'Mod+Z'),
      iconButton('redo', 'Redo', () => void runCommand('edit.redo'), 'Mod+Shift+Z'),
    ];
    const q = () => this.queue();
    app.events.on('doc', q);
    app.onDoc('history', q);
    this.render();
  }

  shown() {
    this.render();
  }

  private queue() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  private jump(i: number) {
    const doc = this.app.doc;
    if (!doc) return;
    if (this.app.tool.busy) this.app.tool.cancel();
    doc.history.jumpTo(i);
  }

  render() {
    const doc = this.app.doc;
    if (!doc) {
      this.el.replaceChildren(h('div', { class: 'panel-empty' }, 'No document open'));
      return;
    }
    const hist = doc.history;
    const rows: HTMLElement[] = [];
    if (hist.trimmed) rows.push(h('div', { class: 'history-note' }, `Older steps were dropped (limit ${hist.limit}).`));
    const base = h('div', { class: `history-row base${hist.index === 0 ? ' current' : ''}` }, icon(doc.isNew ? 'new-file' : 'image'), h('span', {}, hist.baseLabel));
    base.addEventListener('click', () => this.jump(0));
    rows.push(base);
    hist.entries.forEach((e, i) => {
      const cls = ['history-row'];
      if (i + 1 === hist.index) cls.push('current');
      if (i + 1 > hist.index) cls.push('undone');
      const r = h('div', { class: cls.join(' ') }, icon(e.icon ?? 'dot'), h('span', {}, e.label));
      r.addEventListener('click', () => this.jump(i + 1));
      rows.push(r);
    });
    this.el.replaceChildren(...rows);
    this.el.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
  }
}
