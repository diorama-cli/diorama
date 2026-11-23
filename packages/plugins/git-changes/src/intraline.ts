/**
 * Character-level diff (git-changes): which characters of a **replaced** line
 * actually changed.
 *
 * A hunk says "these lines went away, these arrived". For a one-line edit that
 * is almost always one line leaving and one line arriving, and the reader is
 * left to compare them by eye — the one word that moved is somewhere in there.
 * This module answers the question the eye is trying to answer: of the old
 * line and the new one, which characters are the same (they sit in the same
 * order in both) and which are not.
 *
 * Three decisions, each of them a real choice:
 *
 * - **The unit is a word, not a character.** Comparing characters gives a
 *   minimal answer that is unreadable (`value` → `values` would mark the
 *   `s`, `getUser` → `getAccount` would mark a scattered handful of
 *   letters). Tokens are runs of letters / digits / underscore, runs of
 *   whitespace, and single punctuation characters — the granularity a reader
 *   thinks in, and the one `git diff --word-diff` uses.
 * - **The common core is a longest common subsequence of tokens**, not a
 *   prefix / suffix trim: a change in the middle of a line leaves the rest
 *   alone, and a moved token does not paint the whole line.
 * - **A line that changed almost everywhere is marked whole.** Scattering
 *   eight marks over a line that has nothing left in common is noise; the row
 *   already says "this line is new", so the answer collapses to the row.
 *
 * Offsets are UTF-16 indices into the line — the same unit a DOM `Range`
 * counts in, which is what the readers slice their highlighted markup with.
 *
 * Pure on purpose: no React, no engine, so `node --test` can pin the rules
 * (docs/m4/spec.md §6.2: a `.tsx` cannot be imported by `node --test`).
 */

/** A stretch of a line, half-open: `[start, end)` in UTF-16 indices. */
export interface InlineSpan {
  /** First character of the stretch. */
  start: number
  /** One past its last character. */
  end: number
}

/** What changed between one old line and the line that replaced it. */
export interface IntralineChange {
  /** Stretches of the **old** line that are gone (empty = a pure insertion). */
  old: InlineSpan[]
  /** Stretches of the **new** line that took their place (empty = a pure deletion). */
  next: InlineSpan[]
}

/** One token of a line: a run of one kind of character. */
export interface InlinePiece {
  /** Letters / digits / underscore, a run of whitespace, or one punctuation character. */
  kind: 'word' | 'space' | 'punct'
  start: number
  end: number
}

/**
 * The tokens of a line. Letters, digits and `_` group into one token (so
 * `getUser` is one word, not six); whitespace groups (so a re-indent is one
 * token, not four); everything else is its own token (so `=>` is two, and
 * `(` never swallows the word after it).
 */
const TOKEN = /([\p{L}\p{N}\p{M}_]+)|(\s+)|([^\s\p{L}\p{N}\p{M}_])/gu

/** Tokens this module will align; past it a line is marked whole (see below). */
const MAX_ALIGN_PIECES = 1500

/** Tokens of a line, in order. */
export function tokenizeInline(text: string): InlinePiece[] {
  const pieces: InlinePiece[] = []
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(text); match !== null; match = TOKEN.exec(text)) {
    const word = match[1]
    const space = match[2]
    pieces.push({
      kind: word !== undefined ? 'word' : space !== undefined ? 'space' : 'punct',
      start: match.index,
      end: match.index + match[0].length,
    })
  }
  return pieces
}

/** The whole line on both sides: what a line with nothing in common is marked as. */
function wholeLine(oldText: string, newText: string): IntralineChange {
  return {
    old: oldText === '' ? [] : [{ start: 0, end: oldText.length }],
    next: newText === '' ? [] : [{ start: 0, end: newText.length }],
  }
}

/** The longest common subsequence of two token lists, as index pairs. */
function alignPieces(a: readonly string[], b: readonly string[]): [number, number][] {
  const rows = a.length
  const columns = b.length
  const width = columns + 1
  // `table[i * width + j]` is the LCS length of `a.slice(i)` and `b.slice(j)`;
  // filling it backwards makes the walk below a plain greedy read.
  const table = new Int32Array((rows + 1) * width)
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] as number) + 1
          : Math.max(table[(i + 1) * width + j] as number, table[i * width + j + 1] as number)
    }
  }
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < rows && j < columns) {
    if (a[i] === b[j]) {
      pairs.push([i, j])
      i += 1
      j += 1
    } else if ((table[(i + 1) * width + j] as number) >= (table[i * width + j + 1] as number)) {
      i += 1
    } else {
      j += 1
    }
  }
  return pairs
}

/**
 * Merge the pieces nobody matched into spans. `matched` is parallel to
 * `pieces`; the spans come out in the **line's** coordinates, because a piece
 * already knows where it sits in the line.
 */
function spansOf(pieces: readonly InlinePiece[], matched: readonly boolean[]): InlineSpan[] {
  const spans: InlineSpan[] = []
  let open: InlineSpan | undefined
  pieces.forEach((piece, index) => {
    if (matched[index] === true) {
      if (open !== undefined) {
        spans.push(open)
        open = undefined
      }
      return
    }
    if (open === undefined) open = { start: piece.start, end: piece.end }
    else open.end = piece.end
  })
  if (open !== undefined) spans.push(open)
  return spans
}

/**
 * Which characters of `oldText` were replaced by which characters of
 * `newText`.
 *
 * An identical pair has nothing to mark (both lists empty). A line that only
 * grew or only shrank marks the side that is there. A line whose common core
 * is smaller than what changed — or one too long to align (a minified file) —
 * is marked whole, which is the row's own tone and reads better than confetti.
 */
export function intraline(oldText: string, newText: string): IntralineChange {
  if (oldText === newText) return { old: [], next: [] }
  const a = tokenizeInline(oldText)
  const b = tokenizeInline(newText)
  // The head and the tail of a line are almost always identical (indentation,
  // the closing `);`): trimming them first keeps the alignment table small and
  // stops a one-word edit from being reported as a one-token-shifted line.
  let head = 0
  while (head < a.length && head < b.length && oldText.slice(a[head]!.start, a[head]!.end) === newText.slice(b[head]!.start, b[head]!.end)) head += 1
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    oldText.slice(a[a.length - 1 - tail]!.start, a[a.length - 1 - tail]!.end) === newText.slice(b[b.length - 1 - tail]!.start, b[b.length - 1 - tail]!.end)
  ) {
    tail += 1
  }
  const middleA = a.slice(head, a.length - tail)
  const middleB = b.slice(head, b.length - tail)
  if (middleA.length > MAX_ALIGN_PIECES || middleB.length > MAX_ALIGN_PIECES) return wholeLine(oldText, newText)
  if (middleA.length === 0 || middleB.length === 0) {
    // Nothing in common beyond the head and the tail: one side is pure
    // insertion or pure deletion.
    return {
      old: spansOf(middleA, middleA.map(() => false)),
      next: spansOf(middleB, middleB.map(() => false)),
    }
  }
  const pairs = alignPieces(
    middleA.map(piece => oldText.slice(piece.start, piece.end)),
    middleB.map(piece => newText.slice(piece.start, piece.end)),
  )
  const matchedA = middleA.map(() => false)
  const matchedB = middleB.map(() => false)
  for (const [i, j] of pairs) {
    matchedA[i] = true
    matchedB[j] = true
  }
  const common = head + tail + pairs.length
  const changed = middleA.length - pairs.length + (middleB.length - pairs.length)
  // A line with nothing left in common is a new line, not a patchwork: the
  // row's own tone says so, and eight marks on one line say it worse.
  if (common === 0 || changed > common) return wholeLine(oldText, newText)
  return { old: spansOf(middleA, matchedA), next: spansOf(middleB, matchedB) }
}

/**
 * The rows of a reader paired up for the character-level marks: a run of
 * deleted lines against the run of added lines that replaced it, position by
 * position (the same pairing the side-by-side reader draws, contract.md §23).
 *
 * `old` and `next` are the two runs' texts; the answer is parallel to the
 * shorter list — the rows beyond it have nothing to be compared with (git
 * prints a pure deletion or a pure addition as an unpaired row, and marking
 * the whole of it would only repeat the row's tone).
 */
export function pairChanges(
  old: readonly string[],
  next: readonly string[],
): IntralineChange[] {
  const count = Math.min(old.length, next.length)
  const out: IntralineChange[] = []
  for (let index = 0; index < count; index++) out.push(intraline(old[index] as string, next[index] as string))
  return out
}
