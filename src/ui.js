import { formatAge, formatBytes, ageInDays } from './format.js';

const useColor = process.env.NO_COLOR == null && process.env.TERM !== 'dumb';
const wrap = (open, close) => (s) => (useColor ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));

export const c = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  inverse: wrap(7, 27),
  strike: wrap(9, 29),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  magenta: wrap(35, 39),
  cyan: wrap(36, 39),
  gray: wrap(90, 39),
};

const TYPE_COLOR = {
  node: c.green,
  flutter: c.cyan,
  gradle: c.blue,
  maven: c.red,
  rust: c.yellow,
  python: c.blue,
  dotnet: c.magenta,
  cocoapods: c.red,
  swift: c.yellow,
  elixir: c.magenta,
  zig: c.yellow,
  haskell: c.magenta,
};

export const colorType = (type) => (TYPE_COLOR[type] || ((s) => s))(type);

export function colorSize(bytes, text = formatBytes(bytes)) {
  if (bytes == null) return c.gray(text);
  if (bytes >= 1024 ** 3) return c.red(c.bold(text));
  if (bytes >= 100 * 1024 ** 2) return c.yellow(text);
  return text;
}

const pad = (s, n) => (s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
const padStart = (s, n) => (s.length >= n ? s.slice(0, n) : ' '.repeat(n - s.length) + s);
const truncLeft = (s, n) => (s.length <= n ? s : n <= 1 ? '…' : `…${s.slice(s.length - n + 1)}`);

export function sortTargets(targets, sort) {
  const list = [...targets];
  if (sort === 'age') list.sort((a, b) => (a.mtimeMs ?? Infinity) - (b.mtimeMs ?? Infinity));
  else if (sort === 'path') list.sort((a, b) => a.rel.localeCompare(b.rel));
  else list.sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1));
  return list;
}

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/**
 * Pure: turns UI state into the lines of one frame.
 * @returns {string[]}
 */
export function renderFrame(state, cols, rows) {
  const { list, cursor, offset, now = Date.now() } = state;
  const lines = [];
  const live = list.filter((t) => t.status !== 'deleted');
  const total = live.reduce((s, t) => s + (t.bytes || 0), 0);
  const selected = live.filter((t) => t.selected);
  const selBytes = selected.reduce((s, t) => s + (t.bytes || 0), 0);

  const status = state.scanning
    ? c.cyan(`${SPINNER[state.tick % SPINNER.length]} scanning ${state.dirs.toLocaleString()} folders`)
    : c.green(`✓ scanned ${state.dirs.toLocaleString()} folders`);
  lines.push(` ${c.inverse(c.bold(' devdust '))} ${c.dim(truncLeft(state.root, Math.max(10, cols - 48)))}   ${status}`);
  lines.push(
    ` ${c.bold(String(live.length))} folders · ${colorSize(total)} reclaimable` +
      (selected.length ? ` · ${c.bold(`${selected.length} selected (${formatBytes(selBytes)})`)}` : '') +
      (state.diskSpace ? ` · ${formatBytes(state.diskSpace.free)} free of ${formatBytes(state.diskSpace.total)}` : '') +
      (state.freed ? ` · ${c.green(c.bold(`freed ${formatBytes(state.freed)}`))}` : ''),
  );
  lines.push('');

  const pathWidth = Math.max(10, cols - 34);
  const sortMark = (k) => (state.sort === k ? '▾' : ' ');
  lines.push(c.dim(`      ${padStart(`SIZE${sortMark('size')}`, 9)}  ${padStart(`AGE${sortMark('age')}`, 6)}  ${pad('TYPE', 9)} PATH${sortMark('path')}`));

  const listHeight = Math.max(1, rows - lines.length - 2);
  if (list.length === 0) {
    lines.push(c.dim(state.scanning ? '   looking for node_modules, target, build, .venv …' : '   Nothing to clean here. Your disk is spotless ✨'));
  }
  for (let i = offset; i < Math.min(list.length, offset + listHeight); i++) {
    const t = list[i];
    const active = i === cursor;
    const arrow = active ? c.cyan('❯') : ' ';
    const box = t.status === 'deleted' ? c.green('✓') : t.selected ? c.green('●') : c.gray('○');
    let size;
    if (t.status === 'deleted') size = c.green(padStart('freed', 9));
    else if (t.status === 'deleting') size = c.yellow(padStart('deleting', 9));
    else if (t.status === 'error') size = c.red(padStart('error', 9));
    else size = colorSize(t.bytes, padStart(formatBytes(t.bytes), 9));
    const days = ageInDays(t.mtimeMs, now);
    const ageText = padStart(formatAge(days), 6);
    const age = days != null && days >= state.staleDays ? c.yellow(ageText) : c.dim(ageText);
    const type = colorType(t.type) + ' '.repeat(Math.max(0, 9 - t.type.length));
    const rel = truncLeft(t.rel || '.', pathWidth);
    const slash = rel.lastIndexOf('/');
    let shownPath = slash === -1 ? c.bold(rel) : c.dim(rel.slice(0, slash + 1)) + c.bold(rel.slice(slash + 1));
    if (t.status === 'deleted') shownPath = c.dim(c.strike(rel));
    lines.push(` ${arrow} ${box}  ${size}  ${age}  ${type} ${shownPath}`);
  }

  while (lines.length < rows - 2) lines.push('');
  const more = list.length > listHeight ? c.dim(`  ${offset + 1}-${Math.min(list.length, offset + listHeight)} of ${list.length}`) : '';
  lines.push(state.message ? ` ${state.message}` : more);

  if (state.mode === 'confirm') {
    lines.push(c.yellow(c.bold(` Delete ${state.pending.length} folder${state.pending.length === 1 ? '' : 's'} (${formatBytes(state.pending.reduce((s, t) => s + (t.bytes || 0), 0))})? `)) + c.bold('[y/N]'));
  } else if (state.mode === 'deleting') {
    lines.push(c.yellow(' Deleting… ') + c.dim('(they come back with your next install or build)'));
  } else {
    const k = (key, label) => `${c.bold(key)} ${c.dim(label)}`;
    lines.push(` ${[k('↑↓', 'move'), k('space', 'select'), k('a', 'all'), k('o', `older than ${state.staleDays}d`), k('s', 'sort'), k('enter', 'delete'), k('q', 'quit')].join(c.dim('  ·  '))}`);
  }
  return lines.slice(0, rows);
}
