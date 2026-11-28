// Orca's native composer prepares a checkout before it consults workspace.create.before.
import { mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { openPreparationDirectory } from './preparation-access.ts'

const STORAGE_KEY = 'st.preparationAccess'
type SavedAccess = { identity: string; original: number | 'windows' }

function readSavedAccess(value: unknown): SavedAccess | null {
  if (value == null) return null
  const saved = value as Partial<SavedAccess>
  const validMode = typeof saved.original === 'number' && Number.isInteger(saved.original) &&
    saved.original >= 0 && saved.original <= 0o7777
  if (typeof saved.identity !== 'string' || (saved.original !== 'windows' && !validMode)) {
    throw new Error('Invalid saved access for .orca-preparing')
  }
  return saved as SavedAccess
}

export function preparationGuard(orca: OrcaWorkerApi, workspaceRoot: string) {
  const path = join(workspaceRoot, '.orca-preparing')
  let saved: SavedAccess | null = null
  let pending = Promise.resolve()
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  // Keep the last saved access in memory so shutdown can restore it without calling the host.
  async function restore() {
    if (!saved) return
    const dir = await openPreparationDirectory(path).catch((error) => {
      if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) return null
      throw error
    })
    if (!dir) return
    try {
      if (dir.identity === saved.identity) await dir.restore(saved.original)
    } finally {
      await dir.close()
    }
  }

  async function containsCheckout() {
    const entries = await readdir(path, { withFileTypes: true })
    return entries.some((entry) => entry.isDirectory())
  }

  async function sync() {
    clearTimeout(retry)
    if (stopped) return
    saved = readSavedAccess(await orca.storage.get(STORAGE_KEY))
    if ((await orca.settings.get('worktrees')) === 'allow') {
      if (saved) {
        await restore()
        await orca.storage.delete(STORAGE_KEY)
        saved = null
      }
      return
    }

    await mkdir(path, { recursive: true })
    const dir = await openPreparationDirectory(path)
    try {
      const original = await dir.original()
      if (original === null) return
      // Orca needs to be able to move or remove checkouts that were already being prepared.
      if (!await containsCheckout()) {
        const record = { identity: dir.identity, original }
        await orca.storage.set(STORAGE_KEY, record)
        saved = record
        await dir.block(original)
        if (!await containsCheckout()) return
        // An add raced with the access change. Let Orca finish before trying again.
        await dir.restore(original)
      }
      if (!stopped) retry = setTimeout(refresh, 2000)
    } finally {
      await dir.close()
    }
  }

  function refresh() {
    const result = pending.then(sync)
    pending = result.catch((error) => orca.log(`Could not update checkout preparation at ${path}: ${error}`))
    return result
  }

  const subscription = orca.settings.onDidChange(({ key }) => {
    if (key === 'worktrees') void refresh()
  })
  return {
    refresh,
    async stop() {
      stopped = true
      subscription.dispose()
      clearTimeout(retry)
      await pending
      await restore()
    }
  }
}
