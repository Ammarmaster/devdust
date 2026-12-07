import readline from 'node:readline';
import { rm, statfs } from 'node:fs/promises';
import { ageInDays } from './format.js';
import { renderFrame, sortTargets } from './ui.js';

const ESC = '\x1b[';

/**
 * Interactive full-screen picker. Resolves with { freed, deleted } when the user quits.
 * @param {object} opts
 * @param {string} opts.root display path
 * @param {(t) => boolean} opts.filter which targets to show
 * @param {number} opts.staleDays threshold for the "o" key
 * @param {(handlers) => Promise<void>} opts.startScan
 */
export function runTui({ root, filter, staleDays, startScan }) {
  const out = process.stdout;
  const input = process.stdin;
  const all = [];
  const state = {
    root,
    list: [],
    cursor: 0,
    offset: 0,
    scanning: true,
    dirs: 0,
    tick: 0,
    sort: 'size',
    mode: 'list',
    pending: [],
    freed: 0,
    deleted: 0,
    staleDays,
    message: '',
  };

  let current = null; // the target under the cursor, kept stable while rows re-sort
  let scheduled = false;
  let closed = false;

  async function refreshDiskSpace() {
    try {
      const { bavail, blocks, bsize } = await statfs(root);
      state.diskSpace = { free: bavail * bsize, total: blocks * bsize };
    } catch {
      state.diskSpace = undefined;
    }
  }

  refreshDiskSpace().then(schedule);

  function refreshList() {
    state.list = sortTargets(all.filter((t) => t.status === 'deleted' || filter(t)), state.sort);
    let idx = current ? state.list.indexOf(current) : -1;
    if (idx === -1) idx = Math.min(state.cursor, state.list.length - 1);
    state.cursor = Math.max(0, idx);
    current = state.list[state.cursor] || null;
    const height = Math.max(1, out.rows - 7);
    if (state.cursor < state.offset) state.offset = state.cursor;
    if (state.cursor >= state.offset + height) state.offset = state.cursor - height + 1;
    state.offset = Math.max(0, Math.min(state.offset, Math.max(0, state.list.length - height)));
  }

  function draw() {
    scheduled = false;
    if (closed) return;
    refreshList();
    const lines = renderFrame(state, out.columns || 80, out.rows || 24);
    out.write(`${ESC}H${lines.map((l) => `${l}${ESC}K`).join('\n')}${ESC}J`);
  }

  function schedule() {
    if (scheduled || closed) return;
    scheduled = true;
    setTimeout(draw, 40);
  }

  function move(delta) {
    if (!state.list.length) return;
    state.cursor = Math.max(0, Math.min(state.list.length - 1, state.cursor + delta));
    current = state.list[state.cursor];
    draw();
  }

  const selectable = () => state.list.filter((t) => t.status === 'ready' || t.status === 'error');

  async function deletePending() {
    state.mode = 'deleting';
    draw();
    for (const t of state.pending) {
      t.status = 'deleting';
      draw();
      try {
        await rm(t.path, { recursive: true, force: true, maxRetries: 3 });
        t.status = 'deleted';
        t.selected = false;
        state.freed += t.bytes || 0;
        state.deleted++;
        await refreshDiskSpace();
      } catch (err) {
        t.status = 'error';
        state.message = `Could not delete ${t.rel}: ${err.code || err.message}`;
      }
      draw();
    }
    state.pending = [];
    state.mode = 'list';
    draw();
  }

  return new Promise((resolve) => {
    const spinner = setInterval(() => {
      state.tick++;
      if (state.scanning) schedule();
    }, 80);

    function quit() {
      closed = true;
      clearInterval(spinner);
      input.off('keypress', onKey);
      out.off('resize', draw);
      if (input.isTTY) input.setRawMode(false);
      input.pause();
      out.write(`${ESC}?25h${ESC}?1049l`);
      resolve({ freed: state.freed, deleted: state.deleted, targets: all });
    }

    function onKey(str, key = {}) {
      if (key.ctrl && key.name === 'c') return quit();
      state.message = '';

      if (state.mode === 'confirm') {
        if (key.name === 'y') deletePending();
        else {
          state.mode = 'list';
          state.pending = [];
          draw();
        }
        return;
      }
      if (state.mode === 'deleting') return;

      switch (key.name || str) {
        case 'q':
        case 'escape':
          return quit();
        case 'up':
        case 'k':
          return move(-1);
        case 'down':
        case 'j':
          return move(1);
        case 'pageup':
          return move(-(out.rows - 7));
        case 'pagedown':
          return move(out.rows - 7);
        case 'home':
        case 'g':
          return move(key.shift ? Infinity : -Infinity);
        case 'end':
          return move(Infinity);
        case 'space':
          if (current && current.status !== 'deleted' && current.status !== 'deleting') current.selected = !current.selected;
          return move(1);
        case 'a': {
          const items = selectable();
          const allOn = items.length > 0 && items.every((t) => t.selected);
          for (const t of items) t.selected = !allOn;
          return draw();
        }
        case 'o': {
          let n = 0;
          for (const t of selectable()) {
            const days = ageInDays(t.mtimeMs);
            if (days != null && days >= state.staleDays) {
              t.selected = true;
              n++;
            }
          }
          state.message = n ? `Selected ${n} folder${n === 1 ? '' : 's'} in projects untouched for ${state.staleDays}+ days` : `No projects untouched for ${state.staleDays}+ days`;
          return draw();
        }
        case 's':
          state.sort = { size: 'age', age: 'path', path: 'size' }[state.sort];
          return draw();
        case 'return':
        case 'enter':
        case 'd': {
          let pending = selectable().filter((t) => t.selected);
          if (!pending.length && current && current.status === 'ready') pending = [current];
          if (!pending.length) {
            state.message = state.scanning ? 'Still measuring sizes, one moment…' : 'Nothing selected';
            return draw();
          }
          state.pending = pending;
          state.mode = 'confirm';
          return draw();
        }
        default:
          return undefined;
      }
    }

    readline.emitKeypressEvents(input);
    if (input.isTTY) input.setRawMode(true);
    input.resume();
    input.on('keypress', onKey);
    out.on('resize', draw);
    out.write(`${ESC}?1049h${ESC}?25l`);
    draw();

    startScan({
      onFound: (t) => {
        all.push(t);
        schedule();
      },
      onSized: schedule,
      onProgress: (n) => {
        state.dirs = n;
        schedule();
      },
    }).then(() => {
      state.scanning = false;
      draw();
    });
  });
}
