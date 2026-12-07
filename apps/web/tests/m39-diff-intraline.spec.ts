import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { fixture, startDiorama } from './support.ts'

/**
 * Character-level marks in the diff readers (contract.md §5.2, §52).
 *
 * A row's tone says "this line changed"; it does not say **where** in the line.
 * Every reader therefore pairs a deleted row with the added row that replaced
 * it and marks the characters that actually differ. The marks are drawn on top
 * of the token colouring, so a string keeps its colour and the changed part of
 * it gets the mark's background.
 */

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd },
  )
}

/** Open one file's diff in the changes view, and return its reader. */
async function openDiff(page: Page, url: string, path: string) {
  await page.goto(url)
  await page.getByTestId('sidebar-switcher').locator('[data-view="changes"]').click()
  await page.getByTestId('git-changes').locator('[data-path="' + path + '"]').click()
  const diff = page.getByTestId('tabs-content').filter({ visible: true }).getByTestId('git-diff')
  await expect(diff).toBeVisible()
  return diff
}

/** One commit holding `files`, then the working tree as `after`. */
function repository(files: Record<string, string>, after: Record<string, string>) {
  const repo = fixture()
  for (const [path, text] of Object.entries(files)) writeFileSync(join(repo.root, path), text)
  git(repo.root, 'init', '-q', '-b', 'main')
  git(repo.root, 'add', '-A')
  git(repo.root, 'commit', '-q', '-m', 'first')
  for (const [path, text] of Object.entries(after)) writeFileSync(join(repo.root, path), text)
  return repo
}

/**
 * The mark's paint, read where it is drawn.
 *
 * A mark is **only** a background: `.diorama-diff__mark { color: inherit }`
 * exists so the characters keep whatever colour the token gave them. That rule
 * is also the thing that tells a styled mark from an **unstyled** one — a
 * `<mark>` with no rule of its own falls back to the browser's UA default,
 * which is a saturated yellow background with black text. Asserting only "the
 * mark's background differs from the row's" passes that: yellow differs from
 * everything. So the two facts pinned here are the ones the stylesheet is
 * responsible for — the text colour is **inherited** (never the UA's black)
 * and the background is a **tint**, not a spotlight.
 */
async function markPaint(row: Locator) {
  return await row.evaluate(node => {
    const mark = node.querySelector('mark')
    if (mark === null) throw new Error('no mark in this row')
    const markStyle = getComputedStyle(mark)
    const parent = mark.parentElement as Element
    const rowStyle = getComputedStyle(node)
    const parse = (value: string): number[] => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    const luminance = (value: string): number => {
      const [r = 0, g = 0, b = 0] = parse(value).map(channel => {
        const c = channel / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return ((hi as number) + 0.05) / ((lo as number) + 0.05)
    }
    return {
      /** The mark's own background. */
      background: markStyle.backgroundColor,
      /** What it inherits from (the row, or the token span inside it). */
      parentColor: getComputedStyle(parent).color,
      /** The mark's text colour — must be the parent's, not the UA's black. */
      color: markStyle.color,
      /** How far the mark's background sits from the row's: a tint, not a spotlight. */
      contrast: contrast(markStyle.backgroundColor, rowStyle.backgroundColor),
    }
  })
}

const BEFORE = ['const total = count + 1', 'const other = 0', ''].join('\n')
const AFTER = ['const total = amount + 1', 'const other = 0', ''].join('\n')

test('diff: the inline reader marks the characters that changed, not the whole line', async ({ page }) => {
  const repo = repository({ 'src/count.js': BEFORE }, { 'src/count.js': AFTER })
  const server = await startDiorama(repo.root)
  try {
    const diff = await openDiff(page, server.url, 'src/count.js')
    await expect(diff).toHaveAttribute('data-mode', 'inline')
    const inline = diff.getByTestId('git-diff-text')

    // One word changed: exactly that word is marked on each side.
    await expect(inline.locator('[data-tone="del"] mark[data-intraline="del"]')).toHaveText('count')
    await expect(inline.locator('[data-tone="add"] mark[data-intraline="add"]')).toHaveText('amount')

    // git's `-` / `+` prefix is drawn outside the mark: a mark starts at the
    // line's first character, not at the diff marker.
    const code = inline.locator('[data-tone="del"] .diorama-diff__code')
    await expect(code).toHaveText('-const total = count + 1')
    await expect(code.locator('.diorama-diff__prefix')).toHaveText('-')
    await expect(code.locator('.diorama-diff__mark')).toHaveText('count')

    // The unchanged line carries no mark at all.
    await expect(inline.locator('[data-tone="context"] mark')).toHaveCount(0)

    // The mark is a **tint of its own row** in this reader too, not the
    // browser's default `<mark>`: the inline reader draws git's text, so the
    // row is the only colour the characters have and the mark must not take
    // it away. (This is the reader a reader of the changes view sees first,
    // and the one a stale page shell gets wrong — a yellow box with black
    // letters, docs/m40/spec.md.)
    for (const tone of ['del', 'add']) {
      const paint = await markPaint(inline.locator('[data-tone="' + tone + '"]'))
      expect(paint.background).not.toBe('rgba(0, 0, 0, 0)')
      expect(paint.contrast).toBeLessThan(3)
      expect(paint.color).toBe(paint.parentColor)
    }
  } finally {
    await server.stop()
    repo.dispose()
  }
})

test('diff: the whole-file reader marks the change on top of the token colour', async ({ page }) => {
  const before = ['const message = "hello"', 'const other = 0', ''].join('\n')
  const after = ['const message = "hello world"', 'const other = 0', ''].join('\n')
  const repo = repository({ 'src/hello.js': before }, { 'src/hello.js': after })
  const server = await startDiorama(repo.root)
  try {
    const diff = await openDiff(page, server.url, 'src/hello.js')
    await diff.getByTestId('git-diff-mode-file').click()
    const whole = diff.getByTestId('git-diff-text')
    await expect(whole).toHaveAttribute('data-mode', 'file')

    // Only what was added inside the string is marked...
    const added = whole.locator('[data-tone="add"]')
    await expect(added.locator('mark[data-intraline="add"]')).toHaveText(' world')
    // ...and it is marked **inside** the string's token span, so both are in
    // force: the token keeps its colour and the mark adds a background.
    await expect(added.locator('.hljs-string mark[data-intraline="add"]')).toHaveCount(1)

    const paint = await markPaint(added)
    // The mark is drawn, and drawn as a **tint** of the row it sits in.
    expect(paint.background).not.toBe('rgba(0, 0, 0, 0)')
    expect(paint.contrast).toBeLessThan(3)
    // ...and it did **not** fall back to the browser's own `<mark>` (a
    // saturated yellow with black text): the characters keep the string's
    // colour, which is what `color: inherit` is there for.
    expect(paint.color).toBe(paint.parentColor)
    expect(paint.background).not.toBe('rgb(255, 255, 0)')
  } finally {
    await server.stop()
    repo.dispose()
  }
})

test('diff: the side-by-side reader marks both sides of a paired row', async ({ page }) => {
  const repo = repository({ 'src/count.js': BEFORE }, { 'src/count.js': AFTER })
  const server = await startDiorama(repo.root)
  try {
    const diff = await openDiff(page, server.url, 'src/count.js')
    await diff.getByTestId('git-diff-mode-split').click()
    const split = diff.getByTestId('git-diff-text')
    await expect(split).toHaveAttribute('data-mode', 'split')

    const row = split.locator('.diorama-diff__split-row').filter({ hasText: 'amount' })
    await expect(row).toHaveCount(1)
    await expect(row.locator('[data-tone="del"] mark[data-intraline="del"]')).toHaveText('count')
    await expect(row.locator('[data-tone="add"] mark[data-intraline="add"]')).toHaveText('amount')

    // A row with nothing in common is marked whole — the row's tone, spelled
    // out — while an unchanged row stays unmarked.
    const unchanged = split.locator('.diorama-diff__split-row').filter({ hasText: 'const other' })
    await expect(unchanged.locator('mark')).toHaveCount(0)
  } finally {
    await server.stop()
    repo.dispose()
  }
})
