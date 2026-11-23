/**
 * Colour the content readers (git-changes): rows → highlighted HTML.
 *
 * The two readers that show **file content** — the whole file with the change
 * laid into it, and the side-by-side pair — draw one row per element, so a row
 * cannot rely on markup that a neighbouring row opened. The engine therefore
 * answers **one HTML fragment per line** (`Highlighter.lines`, contract.md
 * §5.2), and this module is the mapping from a reader's rows to those lines:
 *
 * - a row that exists in the current file takes the line with its own number;
 * - a **deleted** row does not exist in the file at all (its text is the
 *   diff's copy), so a run of them is highlighted together and split again —
 *   a multi-line string or comment among them stays one construct, which
 *   highlighting each row alone would lose.
 *
 * ## Character-level marks (contract.md §5.2, §52)
 *
 * A replaced line's row tone says "this line changed"; it does not say **where**
 * in the line. When the caller asks for it, the deleted rows of a change are
 * paired with the added rows that replaced them ({@link pairChanges}) and the
 * characters that actually differ are wrapped in `<mark>` — on top of the
 * token colouring, which is why the marks go **into** the engine's fragment
 * rather than around it: `<mark><span class="hljs-keyword">const</span></mark>`
 * keeps both the token colour and the mark, while a mark wrapped outside the
 * fragment would need the caller to know where the tokens are.
 *
 * The fragment's **text** is the line's text (the engine escapes what it
 * highlights), so a span's offsets — UTF-16 indices into the line — land on it
 * one for one, once entities (`&amp;`) are counted as the single character
 * they stand for.
 *
 * Pure on purpose: no React, no engine import. The caller passes the engine
 * (the `code` piece publishes it on the page), so `node --test` can pin the
 * numbering rules with a fake one.
 */
import { intraline as compareLines, pairChanges, type InlineSpan } from './intraline.ts'
import type { FileRow, SplitRow } from './model.ts'

/** What this module needs of an engine: one text → one HTML fragment per line. */
export interface LineHighlighter {
  lines(text: string, path: string): string[]
}

/** Which side of a change a mark sits on. */
export type MarkTone = 'del' | 'add'

/** An entity the engine writes for one character (`&amp;`, `&lt;`, `&#39;`). */
const ENTITY = /^&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/

/**
 * Wrap the spans of `html` in `<mark>`.
 *
 * The walk is over the fragment's **text**, not its markup: tags are copied
 * through untouched, an entity counts as one character (so `&amp;` is not
 * five), and a span boundary therefore lands on the character the offsets
 * name — the same unit a `Range` counts in.
 */
export function markFragment(html: string, spans: readonly InlineSpan[], tone: MarkTone): string {
  if (spans.length === 0) return html
  const open = `<mark class="diorama-diff__mark diorama-diff__mark--${tone}" data-intraline="${tone}">`
  let out = ''
  let cursor = 0
  /** The character index the walk has reached in the fragment's text. */
  let index = 0
  let spanIndex = 0
  let inside = false
  while (cursor < html.length) {
    const char = html[cursor] as string
    if (char === '<') {
      const end = html.indexOf('>', cursor)
      // A malformed fragment: keep the rest verbatim rather than dropping it.
      if (end === -1) {
        out += html.slice(cursor)
        break
      }
      out += html.slice(cursor, end + 1)
      cursor = end + 1
      continue
    }
    let width = 1
    if (char === '&') {
      const entity = ENTITY.exec(html.slice(cursor, cursor + 12))
      if (entity !== null) width = entity[0].length
    }
    const span = spans[spanIndex]
    if (!inside && span !== undefined && index === span.start) {
      out += open
      inside = true
    }
    out += html.slice(cursor, cursor + width)
    index += 1
    cursor += width
    if (inside && span !== undefined && index === span.end) {
      out += '</mark>'
      inside = false
      spanIndex += 1
    }
  }
  if (inside) out += '</mark>'
  return out
}

/** Highlighted HTML for every row of a whole-file body (`undefined` = draw plain). */
export function colorFileRows(
  rows: readonly FileRow[],
  fileHtml: readonly string[],
  highlight: LineHighlighter,
  path: string,
  intraline = false,
): (string | undefined)[] {
  const out: (string | undefined)[] = []
  /** Marks for an **added** row, by the row index the outer walk will reach. */
  const addedMarks = new Map<number, readonly InlineSpan[]>()
  let index = 0
  while (index < rows.length) {
    const row = rows[index] as FileRow
    if (row.number !== undefined) {
      const html = fileHtml[row.number - 1]
      const spans = addedMarks.get(index)
      out.push(spans === undefined || html === undefined ? html : markFragment(html, spans, 'add'))
      index += 1
      continue
    }
    // A run of deleted rows: highlight the run as one text, then split it.
    const run: FileRow[] = []
    while (index < rows.length) {
      const next = rows[index] as FileRow
      if (next.number !== undefined) break
      run.push(next)
      index += 1
    }
    const html = highlight.lines(run.map(item => item.text).join('\n'), path)
    // The added rows that replaced this run, position by position: the pair is
    // what a character-level mark needs, and only the caller knows to ask. The
    // added side is recorded here (its rows are drawn later, from the file) and
    // the deleted side is marked on the fragment this run just produced.
    const replaced = intraline ? addedRun(rows, index) : []
    const marks = intraline ? pairChanges(run.map(item => item.text), replaced.map(item => item.text)) : []
    replaced.forEach((_row, offset) => {
      const pair = marks[offset]
      if (pair !== undefined && pair.next.length > 0) addedMarks.set(index + offset, pair.next)
    })
    for (let offset = 0; offset < run.length; offset++) {
      const fragment = html[offset]
      const pair = marks[offset]
      out.push(fragment === undefined || pair === undefined || pair.old.length === 0 ? fragment : markFragment(fragment, pair.old, 'del'))
    }
  }
  return out
}

/** The added rows that immediately follow row `index` (the run they replaced). */
function addedRun(rows: readonly FileRow[], index: number): FileRow[] {
  const run: FileRow[] = []
  for (let cursor = index; cursor < rows.length; cursor++) {
    const row = rows[cursor] as FileRow
    if (row.tone !== 'add') break
    run.push(row)
  }
  return run
}

/** One row of the side-by-side reader, coloured: the old side and the new one. */
export interface SplitCellHtml {
  /** The left (old file) cell's HTML; `undefined` = draw plain. */
  old: string | undefined
  /** The right (new file) cell's HTML; `undefined` = draw plain. */
  next: string | undefined
}

/** The fragment of one file line (1-based number); `undefined` outside the file. */
function lineHtml(fileHtml: readonly string[], number: number | undefined): string | undefined {
  return number === undefined ? undefined : fileHtml[number - 1]
}

/**
 * Highlighted HTML for every row of a side-by-side body.
 *
 * Both columns come from the **same** file read (contract.md §23): an
 * unchanged row is the same text on either side, so the right column's line
 * serves both. Only the deleted cells are missing from that file, and those
 * are highlighted in runs the way {@link colorFileRows} does it.
 *
 * The side-by-side rows are **already paired** (a row holds the old line and
 * the new one), so a character-level mark needs no second pairing step: a row
 * that has both cells is one replacement, and the marks go on each side of it.
 */
export function colorSplitRows(
  rows: readonly SplitRow[],
  fileHtml: readonly string[],
  highlight: LineHighlighter,
  path: string,
  intraline = false,
): SplitCellHtml[] {
  const out: SplitCellHtml[] = []
  let index = 0
  while (index < rows.length) {
    const row = rows[index] as SplitRow
    if (row.old?.tone !== 'del') {
      // Unchanged or added: the text is in the current file, at the new number,
      // and an unchanged row is the *same* line on both sides.
      const html = row.next === undefined ? undefined : lineHtml(fileHtml, row.next.number)
      // A pure insertion has no left cell at all: nothing to colour there.
      out.push({ old: row.old === undefined ? undefined : html, next: html })
      index += 1
      continue
    }
    // A run of deletions: the left column is not in the file at all (the diff's
    // copy is the only one), so the run is highlighted as one text — a
    // multi-line string or comment among them stays one construct.
    const run: SplitRow[] = []
    while (index < rows.length) {
      const next = rows[index] as SplitRow
      if (next.old?.tone !== 'del') break
      run.push(next)
      index += 1
    }
    const deleted = highlight.lines(run.map(item => item.old?.text ?? '').join('\n'), path)
    // A row of this reader **is** a pair (the old line and the new one): the
    // pairing is already done, so a row with no new cell is a lone deletion and
    // has nothing to be compared with.
    const marks = intraline
      ? run.map(item => (item.next === undefined ? undefined : compareLines(item.old?.text ?? '', item.next.text)))
      : []
    run.forEach((item, offset) => {
      // The row may still carry an insertion on the right (git pairs a
      // replacement's deletions with its insertions, contract.md §23): that
      // cell is a line of the current file, so it has its own fragment.
      const html = item.next === undefined ? undefined : lineHtml(fileHtml, item.next.number)
      const pair = marks[offset]
      const old = deleted[offset]
      out.push({
        old: old === undefined || pair === undefined || pair.old.length === 0 ? old : markFragment(old, pair.old, 'del'),
        next: html === undefined || pair === undefined || pair.next.length === 0 ? html : markFragment(html, pair.next, 'add'),
      })
    })
  }
  return out
}
