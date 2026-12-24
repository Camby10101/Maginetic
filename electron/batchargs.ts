// Command-line batch mode, like Aseprite's `aseprite -b`: `Maginetic.exe --batch <file> [options]` opens the file in a
// hidden window, writes what the options ask for and quits. This reads the command line into the job the window runs.
// Pure: no Electron, so it can be tested.

/** How a sprite sheet lays out its frames: in a row, a column, rows or columns of a grid, or packed close together. */
export type SheetType = 'horizontal' | 'vertical' | 'rows' | 'columns' | 'packed';

/** What a batch run does. Paths are absolute (resolved against the folder the command ran in). */
export interface BatchJob {
  input: string;
  /** Saves (or exports) the document here; the format comes from the extension. {frame}, {tag} and {layer} split it. */
  saveAs: string | null;
  /** A sprite sheet PNG, and its JSON data (Aseprite's hash format) when `data` is given. */
  sheet: string | null;
  data: string | null;
  sheetType: SheetType;
  scale: number;
  splitLayers: boolean;
  splitTags: boolean;
  /** Only this tag's frames. */
  tag: string | null;
  /** Only this layer. */
  layer: string | null;
  ignoreEmpty: boolean;
  listTags: boolean;
  listLayers: boolean;
}

/** The command line read: not a batch run, a batch run asking for help, one with a mistake, or a job. */
export type BatchArgs = { batch: false } | { batch: true; help: true } | { batch: true; error: string } | { batch: true; job: BatchJob };

/** The formats --save-as writes, by extension. */
export const SAVE_FORMATS = ['png', 'gif', 'apng', 'qoi', 'svg', 'mgn', 'aseprite', 'psd'] as const;

const SHEET_TYPES: SheetType[] = ['horizontal', 'vertical', 'rows', 'columns', 'packed'];

export const BATCH_USAGE = `Usage: Maginetic --batch <file> [options]

Opens <file> without showing a window, writes what the options ask for, and quits.

Options:
  --save-as <out>         Save or export: png, gif, apng, qoi, svg, mgn, aseprite or psd (from the extension).
                          {frame}, {tag} and {layer} in the name write a file per frame, tag or layer,
                          for example --save-as {tag}_{frame}.png
  --sheet <out.png>       Export a sprite sheet.
  --data <out.json>       With --sheet: the sheet's frames and tags as JSON (Aseprite's format).
  --sheet-type <type>     horizontal, vertical, rows, columns or packed (default horizontal).
  --scale <n>             Make the output n times larger (1 to 10).
  --split-layers          A file (or sheet) per layer, as if {layer} were in the name.
  --split-tags            A file (or sheet) per tag, as if {tag} were in the name.
  --tag <name>            Only that tag's frames.
  --layer <name>          Only that layer.
  --ignore-empty          Leave out empty frames.
  --list-tags             Print the tags' names.
  --list-layers           Print the layers' names, top first.
  --help                  Show this.

Paths are relative to the current folder. The exit code is 0 when everything was written.`;

/** True when the command line asks for a batch run (--batch or -b). */
export const isBatch = (argv: string[]) => argv.some((a) => a === '--batch' || a === '-b');

const extOf = (p: string) => {
  const m = /\.([^.\\/]+)$/.exec(p);
  return m ? m[1].toLowerCase() : '';
};

/**
 * Reads a batch run's command line (the process's argv): the options after --batch or -b, the first plain one being
 * the file to open. `resolve` makes a path absolute.
 */
export function parseBatchArgs(argv: string[], resolve: (p: string) => string = (p) => p): BatchArgs {
  const at = argv.findIndex((a) => a === '--batch' || a === '-b');
  if (at < 0) return { batch: false };
  const job: BatchJob = {
    input: '',
    saveAs: null,
    sheet: null,
    data: null,
    sheetType: 'horizontal',
    scale: 1,
    splitLayers: false,
    splitTags: false,
    tag: null,
    layer: null,
    ignoreEmpty: false,
    listTags: false,
    listLayers: false,
  };
  const args = argv.slice(at + 1);
  const fail = (error: string): BatchArgs => ({ batch: true, error });
  for (let k = 0; k < args.length; k++) {
    let arg = args[k];
    if (!arg) continue;
    if (!arg.startsWith('-') || arg === '-') {
      if (job.input) return fail(`Only one file can be opened: "${job.input}" and "${arg}" were both given.`);
      job.input = resolve(arg);
      continue;
    }
    // --option=value works as well as --option value
    let inline: string | null = null;
    const eq = arg.indexOf('=');
    if (arg.startsWith('--') && eq > 0) {
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    const value = (): string | null => {
      if (inline !== null) return inline || null;
      const v = args[k + 1];
      if (v === undefined || (v.startsWith('-') && v !== '-')) return null;
      k++;
      return v;
    };
    switch (arg) {
      case '--help':
      case '-h':
        return { batch: true, help: true };
      case '--batch':
      case '-b':
        continue;
      case '--split-layers':
        job.splitLayers = true;
        continue;
      case '--split-tags':
        job.splitTags = true;
        continue;
      case '--ignore-empty':
        job.ignoreEmpty = true;
        continue;
      case '--list-tags':
        job.listTags = true;
        continue;
      case '--list-layers':
        job.listLayers = true;
        continue;
    }
    const v = value();
    if (!['--save-as', '--sheet', '--data', '--sheet-type', '--scale', '--tag', '--layer'].includes(arg)) return fail(`Unknown option ${arg}.`);
    if (v === null) return fail(`${arg} needs a value.`);
    if (arg === '--save-as') {
      if (!(SAVE_FORMATS as readonly string[]).includes(extOf(v))) return fail(`--save-as can't write "${v}": give a name ending in .${SAVE_FORMATS.join(', .')}.`);
      job.saveAs = resolve(v);
    } else if (arg === '--sheet') {
      if (extOf(v) !== 'png') return fail(`--sheet writes a PNG: give a name ending in .png, not "${v}".`);
      job.sheet = resolve(v);
    } else if (arg === '--data') {
      if (extOf(v) !== 'json') return fail(`--data writes JSON: give a name ending in .json, not "${v}".`);
      job.data = resolve(v);
    } else if (arg === '--sheet-type') {
      const t = v.toLowerCase() as SheetType;
      if (!SHEET_TYPES.includes(t)) return fail(`--sheet-type is one of ${SHEET_TYPES.join(', ')}, not "${v}".`);
      job.sheetType = t;
    } else if (arg === '--scale') {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 10) return fail(`--scale takes a whole number from 1 to 10, not "${v}".`);
      job.scale = n;
    } else if (arg === '--tag') job.tag = v;
    else job.layer = v;
  }
  if (!job.input) return fail('No file to open: give one after --batch.');
  if (job.data && !job.sheet) return fail('--data goes with --sheet.');
  if (!job.saveAs && !job.sheet && !job.listTags && !job.listLayers) return fail('Nothing to do: give --save-as, --sheet, --list-tags or --list-layers.');
  return { batch: true, job };
}
