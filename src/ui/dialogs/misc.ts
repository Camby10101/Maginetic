// About, Keyboard Shortcuts, Recover Unsaved Work and Uninstall dialogs.
import { closeAll, pendingRecovery, recoverRecord } from '../../app/files';
import { allShortcuts, runCommand } from '../../app/commands';
import { FIXED_KEYS, toolTarget } from '../../app/keymap';
import { keysOf } from '../../app/keys';
import '../../styles/keymap.css';
import { recovery, type RecoveryRecord } from '../../io/autosave';
import { platform } from '../../platform';
import { TOOL_GROUPS } from '../../tools/index';
import { app } from '../../app/app';
import { alertDialog, Dialog } from '../dialog';
import { fmtKey, h } from '../dom';
import { toast } from '../feedback';
import { icon } from '../icons';
import { checkbox } from '../widgets';

export const REPO = 'https://github.com/Camby10101/Maginetic';

export async function aboutDialog() {
  const info = await platform.appInfo();
  const dlg = new Dialog<boolean>('About Maginetic', { icon: 'logo', width: 420, className: 'about-dialog' });
  const link = h('button', { class: 'btn small', type: 'button' }, icon('help'), 'Project page');
  link.addEventListener('click', () => platform.openExternal(REPO));
  dlg.add(
    h(
      'div',
      { class: 'about' },
      h('div', { class: 'about-logo' }, icon('logo-32', 2)),
      h('div', { class: 'about-name' }, 'MAGINETIC'),
      h('div', { class: 'about-tag' }, 'A pixel-friendly photo editor'),
      h('div', { class: 'about-ver' }, `Version ${info.version}${info.electron ? ` · Electron ${info.electron}` : ' · browser build'}`),
      h(
        'div',
        { class: 'about-credits' },
        'Fonts: Silkscreen and Pixelify Sans (SIL Open Font License). ',
        'PSD support: ag-psd (MIT). Zip: fflate (MIT).',
      ),
      link,
    ),
  );
  dlg.button('Close', true, { primary: true });
  await dlg.open();
}

/** The timeline's mouse actions, listed with the animation keys. */
const TIMELINE_KEYS: { label: string; key: string }[] = [
  { label: 'Stop playing', key: 'Esc' },
  { label: 'Select a run of frames', key: 'Shift+click' },
  { label: 'Move a frame', key: 'Drag it' },
  { label: 'Frame duration', key: 'Double-click it' },
  { label: 'Frame and tag menus', key: 'Right-click' },
  { label: 'Select a tag\'s frames', key: 'Click the tag' },
];

/** Animation commands in the order the Animation menu has them. */
const ANIM_ORDER = ['anim.play', 'anim.first', 'anim.prev', 'anim.next', 'anim.last', 'anim.newFrame', 'anim.newEmptyFrame', 'anim.deleteFrame', 'anim.newTag', 'anim.onion', 'anim.exportSheet', 'anim.exportGif'];

/** Keys written in words in places ("Shift+its key"): only the Ctrl in them is spelled for the platform. */
const keyText = (k: string) => (k.includes(' ') ? k.replace(/Mod/g, fmtKey('Mod')) : fmtKey(k));

/** Help › Keyboard Shortcuts: the shortcuts as they are now (Edit › Keyboard Shortcuts changes them). */
export async function shortcutsDialog() {
  const dlg = new Dialog<boolean>('Keyboard Shortcuts', { icon: 'keyboard', width: 640, className: 'shortcuts-dialog' });
  const search = h('input', { class: 'input wide', type: 'text', placeholder: 'Search shortcuts…', spellcheck: false });
  const list = h('div', { class: 'shortcut-list' });
  // tools that share a shortcut go on one line ("Brush / Pencil / Spray  B"), in toolbox order
  const toolKeys = new Map<string, string[]>();
  for (const g of TOOL_GROUPS) {
    for (const id of g.tools) for (const k of keysOf(toolTarget(id))) toolKeys.set(k, [...(toolKeys.get(k) ?? []), app.tools.get(id)?.name ?? id]);
  }
  const tools = [...toolKeys].map(([key, names]) => ({ label: names.join(' / '), keys: [key] }));
  const cmds = allShortcuts().sort((a, b) => a.label.localeCompare(b.label));
  const rank = (id: string) => (ANIM_ORDER.includes(id) ? ANIM_ORDER.indexOf(id) : ANIM_ORDER.length);
  const anim = cmds
    .filter((m) => m.id.startsWith('anim.'))
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map((m) => (m.id === 'anim.play' ? { ...m, label: 'Play / stop' } : m));
  // the colours' and the brush's keys are listed with the keys that work on the canvas
  const onCanvas = (id: string) => id.startsWith('color.') || id.startsWith('brush.');
  const one = (x: { label: string; key: string }) => ({ label: x.label, keys: [x.key] });
  const sections: [string, { label: string; keys: string[] }[]][] = [
    ['Tools', tools],
    ['Animation', [...anim, ...TIMELINE_KEYS.map(one)]],
    ['Commands', cmds.filter((m) => !m.id.startsWith('anim.') && !onCanvas(m.id))],
    ['Canvas & painting', [...cmds.filter((m) => onCanvas(m.id)), ...FIXED_KEYS.filter((f) => !TIMELINE_KEYS.some((t) => t.label === f.label)).map(one)]],
  ];
  const render = () => {
    const q = search.value.trim().toLowerCase();
    const out: HTMLElement[] = [];
    for (const [title, items] of sections) {
      const hits = items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.keys.some((k) => k.toLowerCase().includes(q) || keyText(k).toLowerCase().includes(q)));
      if (!hits.length) continue;
      out.push(h('div', { class: 'form-section' }, title));
      for (const i of hits) {
        out.push(h('div', { class: 'shortcut-row' }, h('span', {}, i.label), h('span', { class: 'kbd-set' }, ...i.keys.map((k) => h('span', { class: 'kbd' }, keyText(k))))));
      }
    }
    if (!out.length) out.push(h('div', { class: 'panel-empty' }, 'No matching shortcuts'));
    list.replaceChildren(...out);
  };
  search.addEventListener('input', render);
  dlg.add(search, list);
  // the editor opens once this list has closed
  dlg.button('Change Shortcuts…', false, { left: true, onClick: () => void setTimeout(() => void runCommand('edit.keyboardShortcuts'), 0) });
  dlg.button('Close', true, { primary: true });
  render();
  await dlg.open();
}

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} hours ago`;
  return new Date(t).toLocaleString();
};

/** Offers to restore autosaved documents (after a crash or a forced quit). */
export async function recoveryDialog(records?: RecoveryRecord[]) {
  let list = records ?? (await pendingRecovery());
  if (!list.length) {
    await alertDialog('Recover Unsaved Work', 'There is no unsaved work to recover.');
    return;
  }
  const dlg = new Dialog<boolean>('Recover Unsaved Work', { icon: 'history', width: 480 });
  const box = h('div', { class: 'recovery-list' });
  const render = () => {
    if (!list.length) {
      dlg.close(true);
      return;
    }
    box.replaceChildren(
      ...list.map((r) => {
        const open = h('button', { class: 'btn small primary', type: 'button' }, 'Recover');
        const drop = h('button', { class: 'btn small', type: 'button' }, 'Discard');
        open.addEventListener('click', async () => {
          await recoverRecord(r);
          list = list.filter((x) => x !== r);
          render();
        });
        drop.addEventListener('click', async () => {
          await recovery.remove(r.id);
          list = list.filter((x) => x !== r);
          render();
        });
        return h(
          'div',
          { class: 'recovery-item' },
          icon('image'),
          h('div', { class: 'ri-text' }, h('div', { class: 'ri-name' }, r.name), h('div', { class: 'ri-meta' }, `${r.width} × ${r.height} · saved ${ago(r.time)}`)),
          drop,
          open,
        );
      }),
    );
  };
  dlg.add(h('div', { class: 'message' }, 'Maginetic closed before these documents were saved. Recover them now?'), box);
  dlg.button('Discard All', null, {
    left: true,
    danger: true,
    onClick: () => {
      void recovery.clear();
      list = [];
      return true;
    },
  });
  dlg.button('Later', false);
  dlg.button('Recover All', true, {
    primary: true,
    onClick: () => {
      const all = [...list];
      list = [];
      void (async () => {
        for (const r of all) await recoverRecord(r);
      })();
      return true;
    },
  });
  render();
  await dlg.open();
}

export async function uninstallDialog() {
  const info = await platform.appInfo();
  if (!info.installed) {
    await alertDialog(
      'Uninstall Maginetic',
      info.platform === 'browser'
        ? 'This is the browser version of Maginetic. There is nothing installed to remove.'
        : 'This copy of Maginetic was not installed with the setup program (it is a development or portable build), so there is nothing to uninstall. Delete its folder to remove it.',
    );
    return;
  }
  let removeData = false;
  const dlg = new Dialog<boolean>('Uninstall Maginetic', { icon: 'trash', width: 440 });
  dlg.add(
    h('div', { class: 'message' }, 'This removes Maginetic from this computer: the program, its shortcuts and its file associations. Your images and documents are not touched.'),
    checkbox('Also delete my settings, swatches and recovery data', false, (v) => (removeData = v)).el,
  );
  dlg.button('Cancel', false);
  dlg.button('Uninstall…', true, { primary: true, danger: true });
  if (!(await dlg.open())) return;
  // make sure nothing unsaved is lost
  if (!(await closeAll())) return;
  const r = await platform.uninstall(removeData);
  if (!r.ok) toast(`Could not start the uninstaller: ${r.reason ?? 'unknown error'}`, 'error', 6000);
}
