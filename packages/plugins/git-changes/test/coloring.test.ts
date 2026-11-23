import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colorFileRows, colorSplitRows, markFragment, type LineHighlighter } from '../src/coloring.ts'
import { buildFileRows, buildSplitRows } from '../src/model.ts'

/**
 * Colouring a reader's rows (contract.md §5.2): the two content readers draw
 * one row per element, so each row needs a fragment of its own.
 *
 * A fake engine stands in for highlight.js: it answers `<n:text>` per line, so
 * the tests are about **which text went where**, not about token colours.
 *
 * The second half is about the **character-level marks** (`intraline`): a
 * replaced line says which characters differ, and the marks have to walk into
 * the engine's markup (a mark sits *inside* a token span, not around it).
 */
const fake: LineHighlighter = {
  lines(text: string): string[] {
    const lines = text.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return lines.map((line, index) => `<${index + 1}:${line}>`)
  },
}

/** The file's own lines, as the engine would answer them (1-based → `<n:line>`). */
function fileHtml(text: string): string[] {
  return fake.lines(text)
}

/** An engine that escapes like highlight.js does, so entities are in the markup. */
const escaping: LineHighlighter = {
  lines(text: string): string[] {
    const lines = text.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return lines.map(line => '<span>' + line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span>')
  },
}

test('colorFileRows: an unchanged row takes the file line with its own number', () => {
  const file = 'one\ntwo\nthree\n'
  const diff = '@@ -2,1 +2,1 @@\n-two\n+TWO\n'
  const rows = buildFileRows(file, diff)
  const html = colorFileRows(rows, fileHtml(file), fake, 'a.js')
  assert.equal(html.length, rows.length)
  // "one" is file line 1, "three" is file line 3.
  assert.equal(html[0], '<1:one>')
  assert.equal(html[3], '<3:three>')
})

test('colorFileRows: a deleted row is highlighted with its neighbours', () => {
  const file = 'one\nthree\n'
  const diff = '@@ -2,1 +1,1 @@\n-two\n+TWO\n'
  const rows = buildFileRows(file, diff)
  const html = colorFileRows(rows, fileHtml(file), fake, 'a.js')
  // The deleted row is not in the file: its text comes from the diff.
  const deleted = rows.findIndex(row => row.tone === 'del')
  assert.ok(deleted >= 0)
  assert.equal(html[deleted], '<1:two>')
})

test('colorFileRows: a run of deletions stays one text for the engine', () => {
  const file = 'head\ntail\n'
  const diff = '@@ -1,2 +1,1 @@\n-one\n-two\n+ONE\n'
  const rows = buildFileRows(file, diff)
  const seen: string[] = []
  const recording: LineHighlighter = {
    lines(text: string, path: string): string[] {
      seen.push(text)
      return fake.lines(text, path)
    },
  }
  colorFileRows(rows, fileHtml(file), recording, 'a.js')
  // The two deletions are one call, in order (a multi-line string among them
  // would otherwise be highlighted line by line).
  assert.ok(seen.includes('one\ntwo'))
})

test('colorSplitRows: both sides of an unchanged row share the file line', () => {
  const file = 'one\ntwo\n'
  const diff = '@@ -2,1 +2,1 @@\n-two\n+TWO\n'
  const rows = buildSplitRows(file, diff)
  const cells = colorSplitRows(rows, fileHtml(file), fake, 'a.js')
  assert.equal(cells.length, rows.length)
  const unchanged = rows.findIndex(row => row.change === 0)
  assert.ok(unchanged >= 0)
  assert.equal(cells[unchanged]?.old, '<1:one>')
  assert.equal(cells[unchanged]?.next, '<1:one>')
})

test('colorSplitRows: a deletion is on the left only, an insertion on the right only', () => {
  const file = 'one\nTWO\n'
  const diff = '@@ -2,1 +2,1 @@\n-two\n+TWO\n'
  const rows = buildSplitRows(file, diff)
  const cells = colorSplitRows(rows, fileHtml(file), fake, 'a.js')
  const changed = rows.findIndex(row => row.change !== 0)
  assert.ok(changed >= 0)
  assert.equal(cells[changed]?.old, '<1:two>')
  assert.equal(cells[changed]?.next, '<2:TWO>')
})

test('colorSplitRows: an insertion-only change has nothing on the left', () => {
  const file = 'one\ntwo\n'
  const diff = '@@ -1,0 +2,1 @@\n+two\n'
  const rows = buildSplitRows(file, diff)
  const cells = colorSplitRows(rows, fileHtml(file), fake, 'a.js')
  const changed = rows.findIndex(row => row.change !== 0)
  assert.ok(changed >= 0)
  assert.equal(cells[changed]?.old, undefined)
  assert.equal(cells[changed]?.next, '<2:two>')
})

test('markFragment: wraps the named characters, tags and all', () => {
  const html = '<span class="hljs-keyword">const</span> total = 1'
  const marked = markFragment(html, [{ start: 6, end: 11 }], 'add')
  assert.equal(
    marked,
    '<span class="hljs-keyword">const</span> <mark class="diorama-diff__mark diorama-diff__mark--add" data-intraline="add">total</mark> = 1',
  )
  // The markup is still balanced and still carries the token colour.
  assert.match(marked, /<span class="hljs-keyword">const<\/span>/)
})

test('markFragment: an entity counts as one character, not as its bytes', () => {
  // `&amp;` is one character in the line, so offsets past it are text offsets.
  const html = 'a &amp; b'
  const marked = markFragment(html, [{ start: 2, end: 7 }], 'del')
  assert.equal(marked, 'a <mark class="diorama-diff__mark diorama-diff__mark--del" data-intraline="del">&amp; b</mark>')
})

test('markFragment: two spans, and a span that ends at the line end', () => {
  const marked = markFragment('abcdef', [{ start: 0, end: 1 }, { start: 4, end: 6 }], 'del')
  assert.equal(marked.match(/<mark /g)?.length, 2)
  assert.match(marked, /^<mark[^>]*>a<\/mark>bcd<mark[^>]*>ef<\/mark>$/)
})

test('colorFileRows: the deleted row is marked where it differs from the added one', () => {
  const rows = buildFileRows('one\nconst total = amount + 1\n', '@@ -2,1 +2,1 @@\n-const total = count + 1\n+const total = amount + 1\n')
  const html = colorFileRows(rows, escaping.lines('one\nconst total = amount + 1'), escaping, 'a.js', true)
  // The deleted row is the diff's copy, the added one is the file's own line.
  assert.match(html[1] as string, /<mark[^>]*data-intraline="del"[^>]*>count<\/mark>/)
  assert.match(html[2] as string, /<mark[^>]*data-intraline="add"[^>]*>amount<\/mark>/)
  // An unchanged row is left exactly as the engine drew it.
  assert.equal(html[0], '<span>one</span>')
})

test('colorFileRows: without the flag nothing is marked', () => {
  const rows = buildFileRows('one\nconst a = 2\n', '@@ -2,1 +2,1 @@\n-const a = 1\n+const a = 2\n')
  const html = colorFileRows(rows, escaping.lines('one\nconst a = 2'), escaping, 'a.js')
  assert.equal(html.join('').includes('<mark'), false)
})

test('colorSplitRows: a paired row is marked on both sides', () => {
  const rows = buildSplitRows('one\nreturn result\n', '@@ -2,1 +2,1 @@\n-return value\n+return result\n')
  const cells = colorSplitRows(rows, escaping.lines('one\nreturn result'), escaping, 'a.js', true)
  const changed = rows.findIndex(row => row.change !== 0)
  assert.match(cells[changed]?.old as string, /<mark[^>]*data-intraline="del"[^>]*>value<\/mark>/)
  assert.match(cells[changed]?.next as string, /<mark[^>]*data-intraline="add"[^>]*>result<\/mark>/)
})

test('colorSplitRows: a row with only one side marks nothing on the empty side', () => {
  const rows = buildSplitRows('one\ntwo\n', '@@ -1,0 +2,1 @@\n+two\n')
  const cells = colorSplitRows(rows, escaping.lines('one\ntwo'), escaping, 'a.js', true)
  const changed = rows.findIndex(row => row.change !== 0)
  // A lone insertion has no old cell at all, and its text is not marked.
  assert.equal(cells[changed]?.old, undefined)
  assert.equal(cells[changed]?.next?.includes('<mark'), false)
})
