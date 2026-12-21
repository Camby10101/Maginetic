// Dock panel groups: tabbed, collapsible panels whose state is remembered.
import { saveSettings, settings } from '../app/settings';
import { h } from './dom';
import { icon } from './icons';

export interface PanelContent {
  el: HTMLElement;
  /** Buttons shown at the right of the panel header while this tab is active. */
  tools?: HTMLElement[];
  /** Called when the panel becomes visible (tab selected or group expanded). */
  shown?(): void;
}

export interface PanelDef {
  id: string;
  title: string;
  create: () => PanelContent;
}

const visible = new Set<string>();

/** True when a panel is on screen (heavy panels skip work while hidden). */
export const panelVisible = (id: string) => visible.has(id);

export class PanelGroup {
  el: HTMLDivElement;
  private head: HTMLDivElement;
  private body: HTMLDivElement;
  private toolsBox: HTMLDivElement;
  private tabs = new Map<string, HTMLDivElement>();
  private contents = new Map<string, PanelContent>();
  private current: string;
  private collapseBtn: HTMLButtonElement;

  constructor(private id: string, private defs: PanelDef[], o: { grow?: boolean; height?: number } = {}) {
    this.head = h('div', { class: 'panel-head' });
    this.body = h('div', { class: 'panel-body' });
    if (o.height) this.body.style.height = `${o.height}px`;
    this.toolsBox = h('div', { class: 'panel-tools' });
    this.collapseBtn = h('button', { class: 'icon-btn', type: 'button', tabIndex: -1, dataset: { tip: 'Collapse' } }, icon('chevron-down'));
    this.collapseBtn.addEventListener('click', () => this.setCollapsed(!this.collapsed));
    for (const d of defs) {
      const t = h('div', { class: 'panel-tab' }, d.title);
      t.addEventListener('click', () => {
        if (this.collapsed) this.setCollapsed(false);
        this.select(d.id);
      });
      this.tabs.set(d.id, t);
      this.head.appendChild(t);
    }
    this.head.append(this.toolsBox);
    this.head.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      this.setCollapsed(!this.collapsed);
    });
    this.el = h('div', { class: `panel${o.grow ? ' grow' : ''}` }, this.head, this.body);
    const saved = settings.panelTabs[id];
    this.current = defs.some((d) => d.id === saved) ? saved : defs[0].id;
    this.select(this.current);
    this.applyCollapsed();
  }

  get collapsed() {
    return !!settings.collapsed[this.id];
  }

  has(id: string) {
    return this.tabs.has(id);
  }

  /** Brings a panel into view: expands the group and selects its tab. */
  show(id: string) {
    if (!this.tabs.has(id)) return;
    if (this.collapsed) this.setCollapsed(false);
    this.select(id);
  }

  /** Back to the default tab, expanded. */
  reset() {
    settings.collapsed[this.id] = false;
    this.applyCollapsed();
    this.select(this.defs[0].id);
  }

  setCollapsed(v: boolean) {
    settings.collapsed[this.id] = v;
    saveSettings();
    this.applyCollapsed();
    if (!v) this.contents.get(this.current)?.shown?.();
  }

  private applyCollapsed() {
    const c = this.collapsed;
    this.el.classList.toggle('collapsed', c);
    this.collapseBtn.replaceChildren(icon(c ? 'chevron-left' : 'chevron-down'));
    this.collapseBtn.dataset.tip = c ? 'Expand' : 'Collapse';
    this.updateVisible();
  }

  select(id: string) {
    this.current = id;
    settings.panelTabs[this.id] = id;
    saveSettings();
    for (const [tid, t] of this.tabs) t.classList.toggle('active', tid === id);
    let content = this.contents.get(id);
    if (!content) {
      content = this.defs.find((d) => d.id === id)!.create();
      this.contents.set(id, content);
    }
    this.body.replaceChildren(content.el);
    this.toolsBox.replaceChildren(...(content.tools ?? []), this.collapseBtn);
    this.updateVisible();
    if (!this.collapsed) content.shown?.();
  }

  private updateVisible() {
    for (const d of this.defs) visible.delete(d.id);
    if (!this.collapsed) visible.add(this.current);
  }
}
