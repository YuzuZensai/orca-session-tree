import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, lstat, mkdir, mkdtemp, readdir, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { preparationGuard } from '../src/preparation.ts'

function host(mode) {
  const storage = new Map()
  let listener
  return {
    settings: {
      get: async () => mode,
      set(value) { mode = value; listener?.({ key: 'worktrees' }) },
      onDidChange(fn) { listener = fn; return { dispose() { listener = undefined } } }
    },
    storage: {
      get: async key => storage.get(key) ?? null,
      set: async (key, value) => storage.set(key, value),
      delete: async key => storage.delete(key)
    },
    log: message => console.error(message)
  }
}

test('No Worktree Mode controls Orca-style Git preparations without blocking regular worktrees', async t => {
  const root = await mkdtemp(join(tmpdir(), 'session-tree guard '))
  const repo = join(root, 'repo')
  const workspace = join(root, 'workspaces')
  const preparing = join(workspace, '.orca-preparing')
  const target = join(preparing, '1234-af9253ae-b766-4b96-a72e-a9716a854e48')
  await mkdir(repo)
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init', '-q')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'Initial', '--allow-empty')
  const prepare = () => git('worktree', 'add', '--detach', '--no-checkout', '--lock', '--reason', 'orca-create-preparation:v1:1234:test', target, 'HEAD')
  const orca = host('allow')
  const guard = preparationGuard(orca, workspace)
  t.after(async () => { await guard.stop(); await rm(root, { recursive: true, force: true }) })

  await guard.refresh()
  await assert.rejects(lstat(workspace), { code: 'ENOENT' })

  await mkdir(preparing, { recursive: true })
  if (process.platform !== 'win32') await chmod(preparing, 0o750)
  const initialMode = (await lstat(preparing)).mode
  prepare()
  orca.settings.set('block')
  await guard.refresh()
  // Existing checkouts can be finalized and removed before the worker takes the directory.
  git('worktree', 'unlock', target)
  git('worktree', 'remove', target)
  // No second settings change or panel activity is needed to guard the now-empty directory.
  const deadline = Date.now() + 30_000
  while (true) {
    const probe = join(preparing, 'probe')
    try {
      await mkdir(probe)
    } catch (error) {
      assert.ok(['EACCES', 'EPERM'].includes(error.code), String(error))
      break
    }
    await rmdir(probe)
    assert.ok(Date.now() < deadline, 'Automatic protection after cleanup timed out')
    await delay(100)
  }
  assert.throws(prepare)
  assert.deepEqual(await readdir(preparing), [])
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1)
  git('worktree', 'add', '--detach', join(workspace, 'allowed'), 'HEAD')

  orca.settings.set('allow')
  await guard.refresh()
  assert.equal((await lstat(preparing)).mode, initialMode)
  prepare()
  git('worktree', 'unlock', target)
  git('worktree', 'remove', target)
  orca.settings.set('block')
  await guard.refresh()
  await guard.stop()
  // Orca can start preparing before the replacement worker is ready.
  assert.throws(prepare)
  assert.deepEqual(await readdir(preparing), [])

  const freshInstall = host('allow')
  const next = preparationGuard(freshInstall, workspace)
  try {
    await next.refresh()
    assert.equal((await lstat(preparing)).mode, initialMode)
    prepare()
  } finally {
    await next.stop()
  }
})

test('a restarted worker restores recorded access after a missed shutdown', async t => {
  const root = await mkdtemp(join(tmpdir(), 'session-tree restart '))
  const dir = join(root, '.orca-preparing')
  const orca = host('block')
  const first = preparationGuard(orca, root)
  await first.refresh()
  const restarted = preparationGuard(orca, root)
  t.after(async () => {
    await restarted.stop()
    await first.stop()
    await rm(root, { recursive: true, force: true })
  })
  await restarted.refresh()
  await assert.rejects(mkdir(join(dir, 'child')))
  orca.settings.set('allow')
  await restarted.refresh()
  await mkdir(join(dir, 'child'))
  await rmdir(join(dir, 'child'))
})
