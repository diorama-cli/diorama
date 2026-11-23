import { strict as assert } from 'node:assert'
import test from 'node:test'
import { intraline, pairChanges, tokenizeInline } from '../src/intraline.ts'

/** The text a span covers, so a failure reads as text rather than as offsets. */
const slice = (text: string, span: { start: number; end: number }): string => text.slice(span.start, span.end)

test('tokenizeInline: words, whitespace and punctuation', () => {
  const pieces = tokenizeInline('const  a = get_user(1)')
  assert.deepEqual(
    pieces.map(piece => piece.kind),
    ['word', 'space', 'word', 'space', 'punct', 'space', 'word', 'punct', 'word', 'punct'],
  )
  // A word is a run, not a character: `get_user` is one token, `const` is one.
  assert.deepEqual(pieces.filter(piece => piece.kind === 'word').map(piece => 'const  a = get_user(1)'.slice(piece.start, piece.end)), ['const', 'a', 'get_user', '1'])
  // Non-ASCII letters are words too (a Chinese identifier is one token).
  assert.equal(tokenizeInline('中文 ok')[0]?.kind, 'word')
})

test('intraline: an unchanged line marks nothing', () => {
  assert.deepEqual(intraline('const a = 1', 'const a = 1'), { old: [], next: [] })
})

test('intraline: one replaced word marks that word on both sides', () => {
  const before = 'const total = count + 1'
  const after = 'const total = amount + 1'
  const change = intraline(before, after)
  assert.deepEqual(change.old.map(span => slice(before, span)), ['count'])
  assert.deepEqual(change.next.map(span => slice(after, span)), ['amount'])
})

test('intraline: a change in the middle keeps the head and the tail out of the marks', () => {
  const before = 'if (ready) { run(1) } else { stop() }'
  const after = 'if (ready) { run(2) } else { stop() }'
  const change = intraline(before, after)
  assert.deepEqual(change.old.map(span => slice(before, span)), ['1'])
  assert.deepEqual(change.next.map(span => slice(after, span)), ['2'])
})

test('intraline: a pure insertion marks only the new side', () => {
  const before = 'const a = 1'
  const after = 'const a = 1 + 2'
  const change = intraline(before, after)
  assert.deepEqual(change.old, [])
  assert.deepEqual(change.next.map(span => slice(after, span)), [' + 2'])
})

test('intraline: a pure deletion marks only the old side', () => {
  const before = 'const a = 1 + 2'
  const after = 'const a = 1'
  const change = intraline(before, after)
  assert.deepEqual(change.old.map(span => slice(before, span)), [' + 2'])
  assert.deepEqual(change.next, [])
})

test('intraline: a line with nothing left in common is marked whole', () => {
  const before = 'return null'
  const after = 'throw new Error(\'nope\')'
  const change = intraline(before, after)
  assert.deepEqual(change.old, [{ start: 0, end: before.length }])
  assert.deepEqual(change.next, [{ start: 0, end: after.length }])
})

test('intraline: adjacent changed tokens come back as one span', () => {
  const before = 'let a = one + two'
  const after = 'let a = three'
  const change = intraline(before, after)
  // `one + two` is one run of changed tokens, not three marks with gaps.
  assert.deepEqual(change.old.map(span => slice(before, span)), ['one + two'])
  assert.deepEqual(change.next.map(span => slice(after, span)), ['three'])
})

test('intraline: a re-indented line marks the whitespace, not the code', () => {
  const before = '    return value'
  const after = '  return value'
  const change = intraline(before, after)
  assert.deepEqual(change.old.map(span => slice(before, span)), ['    '])
  assert.deepEqual(change.next.map(span => slice(after, span)), ['  '])
})

test('pairChanges: pairs the two runs by position, up to the shorter one', () => {
  const pairs = pairChanges(['a = 1', 'b = 2'], ['a = 2', 'b = 3', 'c = 4'])
  assert.equal(pairs.length, 2)
  assert.deepEqual(pairs[0]?.next.map(span => span.start), [4])
  // The third new row has no old row to be compared with: it is an addition.
  assert.deepEqual(pairChanges(['a'], []), [])
})
