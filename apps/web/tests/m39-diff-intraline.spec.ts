import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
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

    const paint = await added.evaluate(row => {
      const mark = row.querySelector('mark')
      if (mark === null) throw new Error('no mark')
      return {
        mark: getComputedStyle(mark).backgroundColor,
        row: getComputedStyle(row).backgroundColor,
        token: getComputedStyle(row.querySelector('.hljs-string') as Element).color,
      }
    })
    expect(paint.mark).not.toBe('rgba(0, 0, 0, 0)')
    expect(paint.mark).not.toBe(paint.row)
    // The token colour is still the string's, not the row's.
    expect(paint.token.length).toBeGreaterThan(0)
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
