// diff-speed: a faster drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff 1.0.0 on every input, computed faster:
//  - lines are cut with indexOf (no split + re-join) and interned to small
//    integers, so the search compares ints, never strings;
//  - Myers's greedy search runs on Int32Arrays with the exact rule the
//    reference states (furthest into the old text, deletion on a tie, no
//    edge-diagonal pruning), storing one V row per depth so the script is
//    recovered by backtracking instead of by linked path objects;
//  - the patch is built from separate pieces joined once, never one
//    concatenated string per line.
//
// Lines. A text is cut after every "\n" (the only separator; a "\r" is part
// of its line), and a last line with no "\n" is a line too. Two lines are
// equal only when they are the same code units, newline or its absence
// included. The edit script: the common prefix is kept, then the common
// suffix of the lines left; between them Myers's greedy search from the
// first lines, keeping on each diagonal the path reaching furthest into the
// old text and, when a deletion and an insertion reach the same point, the
// deletion's, never moving past either text's end, pruning no edge
// diagonal, and following every run of lines equal in both as far as it
// goes; the first path to reach both ends is the script. The patch: a line
// makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I, then each
// hunk's line @ os ol ns nl and one line per line it covers, = kept,
// - deleted, + inserted; each run of changes lists its deletions before
// its insertions and shows up to 3 kept lines before and after it, and two
// runs at most 6 kept lines apart share a hunk. A line that ends its text
// with no newline is written with one and followed by a line %. Identical
// texts are the first line alone.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const i = text.indexOf('\n', start);
    if (i === -1) {
      if (start < text.length) lines.push(text.slice(start));
      return lines;
    }
    lines.push(text.slice(start, i + 1));
    start = i + 1;
  }
}

/**
 * The runs of the edit script of the middle slices (old lines a[0..N), new
 * lines b[0..M)), as [{ kind, count }] in order, kind 0 kept, 1 deleted,
 * 2 inserted. The forward pass is Myers's greedy search exactly as the
 * reference states it; the script is recovered by backtracking through the
 * stored V row of every depth.
 */
function editRuns(a, N, b, M) {
  if (N === 0 && M === 0) return [];
  // Padded copies of the slices, with a sentinel past each end (-1 and -2,
  // never a real line id, which is >= 0): a snake that reaches either end
  // meets a sentinel that matches nothing, so the snake loop needs no
  // bounds check of its own.
  const ap = new Int32Array(N + 1);
  ap.set(a);
  ap[N] = -1;
  const bp = new Int32Array(M + 1);
  bp.set(b);
  bp[M] = -2;
  // V is one flat Int32Array holding every depth's V row in triangular
  // order: row d starts at tri(d) = d * (d + 1) / 2 and holds d + 1 entries,
  // entry j the old lines consumed on diagonal k = 2j - d after the depth-d
  // step and its snake, or -1 when no path reaches that diagonal. Sized
  // up front for the largest search this input can need (tri(N + M) would
  // be far too big, so it grows by doubling past this when it must).
  let cap = 1 << 24;
  let V = new Int32Array(cap);
  const tri = (d) => (d * (d + 1)) >> 1;
  const ensure = (need) => {
    if (need <= cap) return;
    do cap <<= 1; while (cap < need);
    const nv = new Int32Array(cap);
    nv.set(V.subarray(0, need));
    V = nv;
  };
  let x = 0;
  let y = 0;
  while (ap[x] === bp[y]) { x++; y++; }
  V[0] = x;
  if (x === N && y === M) return [];
  // The solution, when found, is always on diagonal N - M: only that
  // diagonal can have x === N and y === M together.
  const kSol = N - M;
  const Mp1 = M + 1;
  let D = -1;
  let base = 0; // tri(d - 1) of the row being read, updated per depth
  outer: for (let d = 1; d <= N + M; d++) {
    const basePrev = base;
    base = tri(d);
    ensure(base + d + 1);
    const Vv = V; // the flat array, stable for this depth's whole row
    const jSol = (kSol + d) >> 1; // index of kSol in row d, when it is one
    const hasSol = jSol >= 0 && jSol <= d && ((kSol + d) & 1) === 0;
    let prevX = -1; // prev[j - 1], the deletion candidate of the next j
    for (let j = 0, k = -d; j < d; j++, k += 2) {
      const xi = Vv[basePrev + j]; // furthest old count on k + 1
      const xd = prevX;
      prevX = xi;
      // A stored count never passes its text's end, so the deletion
      // candidate is usable unless it already consumed every old line,
      // and the insertion candidate unless it already consumed every new
      // line (its y after the step would be M + 1). The value stored is
      // the further of the two candidates: when both reach the same point
      // the value is one and the same, so which step the path took is a
      // question for the backtrack, not for this row.
      const del = xd >= 0 && xd !== N ? xd + 1 : -1;
      const ins = xi >= 0 && xi - k !== Mp1 ? xi : -1;
      let xx = del >= ins ? del : ins;
      if (xx < 0) { Vv[base + j] = -1; continue; }
      let yy = xx - k;
      while (ap[xx] === bp[yy]) { xx++; yy++; }
      Vv[base + j] = xx;
    }
    // j = d (k = d): no insertion candidate, only the deletion from prev[d - 1].
    {
      const xd = prevX;
      if (xd >= 0 && xd !== N) {
        let xx = xd + 1;
        let yy = xx - d;
        while (ap[xx] === bp[yy]) { xx++; yy++; }
        Vv[base + d] = xx;
      } else Vv[base + d] = -1;
    }
    // The solution, when found at this depth, is always on diagonal N - M:
    // only that diagonal can have x === N and y === M together.
    if (hasSol && Vv[base + jSol] === N) { D = d; break outer; }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Backtrack from (N, M), re-deciding each depth's step from the stored
  // rows with the same rule the forward pass used, so the recovered script
  // is the forward pass's own first path to both ends.
  const segs = []; // segments in reverse order: { kind, count }
  let cx = N;
  let cy = M;
  for (let d = D; d >= 1; d--) {
    const k = cx - cy;
    const j = (k + d) / 2;
    const basePrev = tri(d - 1);
    const xd = j > 0 ? V[basePrev + j - 1] : -1;
    const xi = j < d ? V[basePrev + j] : -1;
    const canRemove = xd >= 0 && xd !== N;
    const canAdd = xi >= 0 && xi - k !== M + 1;
    let isDel;
    let xe;
    let ye;
    if (canRemove && (!canAdd || xd + 1 >= xi)) { isDel = true; xe = xd + 1; ye = xe - k; }
    else if (canAdd) { isDel = false; xe = xi; ye = xe - k; }
    else throw new Error('makefun-diff: backtrack found no step');
    const keep = cx - xe;
    if (keep > 0) segs.push({ kind: KEEP, count: keep });
    segs.push({ kind: isDel ? DELETE : INSERT, count: 1 });
    if (isDel) { cx = xd; cy = xd - (k - 1); }
    else { cx = xi; cy = xi - (k + 1); }
  }
  if (cx > 0) segs.push({ kind: KEEP, count: cx });
  const runs = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === s.kind) last.count += s.count;
    else runs.push({ kind: s.kind, count: s.count });
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new, as makefun-diff 1.0.0 returns it. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // Intern every distinct line to one id, so the search compares ints.
  const ids = new Map();
  const ai = new Int32Array(n);
  const bi = new Int32Array(m);
  let next = 0;
  for (let i = 0; i < n; i++) {
    let id = ids.get(a[i]);
    if (id === undefined) { id = next++; ids.set(a[i], id); }
    ai[i] = id;
  }
  for (let j = 0; j < m; j++) {
    let id = ids.get(b[j]);
    if (id === undefined) { id = next++; ids.set(b[j], id); }
    bi[j] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(ai.subarray(prefix, prefix + N), N, bi.subarray(prefix, prefix + M), M));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const line = a[at];
        if (line.endsWith('\n')) { out.push('=', line); }
        else { out.push('=', line, '\n%\n'); }
      }
      for (let i = 0; i < c.dels; i++) {
        const line = a[c.o + i];
        if (line.endsWith('\n')) { out.push('-', line); }
        else { out.push('-', line, '\n%\n'); }
      }
      for (let i = 0; i < c.ins; i++) {
        const line = b[c.p + i];
        if (line.endsWith('\n')) { out.push('+', line); }
        else { out.push('+', line, '\n%\n'); }
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const line = a[at];
      if (line.endsWith('\n')) { out.push('=', line); }
      else { out.push('=', line, '\n%\n'); }
    }
  }
  return out.join('');
}
