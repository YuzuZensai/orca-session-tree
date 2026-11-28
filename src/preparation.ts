// Orca's native composer prepares a checkout before it consults workspace.create.before.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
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
  const receipt = join(workspaceRoot, '.session-tree-preparation-access.json')
  let pending = Promise.resolve()
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  // Orca removes plugin storage on uninstall. Keep the original access with the workspace root.
  async function readReceipt(): Promise<SavedAccess | null> {
    try {
      return readSavedAccess(JSON.parse(await readFile(receipt, 'utf8')))
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return null
      throw error
    }
  }

  async function saveReceipt(record: SavedAccess) {
    const temp = receipt + '.' + randomUUID()
    await writeFile(temp, JSON.stringify(record), { flag: 'wx', mode: 0o600 })
    try {
      await rename(temp, receipt)
    } finally {
      await rm(temp, { force: true })
    }
  }

  async function restore(saved: SavedAccess) {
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
    const onDisk = await readReceipt()
    const saved = onDisk ?? readSavedAccess(await orca.storage.get(STORAGE_KEY))
    if ((await orca.settings.get('worktrees')) === 'allow') {
      if (saved) {
        await restore(saved)
        await orca.storage.delete(STORAGE_KEY)
        if (onDisk) await rm(receipt, { force: true })
      }
      return
    }

    await mkdir(path, { recursive: true })
    const dir = await openPreparationDirectory(path)
    try {
      const original = await dir.original()
      if (original === null) {
        // Migrate an already-protected 1.1.1 directory before Orca can remove its old storage.
        if (!onDisk && saved?.identity === dir.identity) await saveReceipt(saved)
        return
      }
      // Orca needs to be able to move or remove checkouts that were already being prepared.
      if (!await containsCheckout()) {
        const record = { identity: dir.identity, original }
        await saveReceipt(record)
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
      // Orca also stops workers on reload and app exit. Only an explicit mode change releases access.
      await pending
    }
  }
}
