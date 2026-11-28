// Each change affects the preparation directory itself. Never follow a link at its path.
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { join } from 'node:path'

type OriginalAccess = number | 'windows'
export interface PreparationAccess {
  identity: string
  original(): Promise<OriginalAccess | null>
  block(access: OriginalAccess): Promise<void>
  restore(access: OriginalAccess): Promise<void>
  close(): Promise<void>
}

// chmod on Windows cannot block child directory creation. Add one non-inheriting deny bit
// for the worker's user, preserving inherited rules and all unrelated access rights.
const WINDOWS_ACL = `
$ErrorActionPreference = 'Stop'
$path = $env:SESSION_TREE_PREP_PATH
$item = Get-Item -Force -LiteralPath $path
if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'Expected a directory without a reparse point'
}
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$bit = [Security.AccessControl.FileSystemRights]::CreateDirectories
$rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, $bit, 'None', 'None', 'Deny')
$acl = Get-Acl -LiteralPath $path
$denied = $acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]) | Where-Object {
  $_.IdentityReference -eq $sid -and $_.AccessControlType -eq 'Deny' -and
  $_.InheritanceFlags -eq 'None' -and ($_.FileSystemRights -band $bit)
}
switch ($env:SESSION_TREE_PREP_ACTION) {
  'inspect' { if ($denied) { 'blocked' } else { 'open' } }
  'block' { if (!$denied) { $acl.AddAccessRule($rule); Set-Acl -LiteralPath $path -AclObject $acl } }
  'restore' { if ($denied) { [void]$acl.RemoveAccessRule($rule); Set-Acl -LiteralPath $path -AclObject $acl } }
}
`

function windowsAcl(path: string, action: 'inspect' | 'block' | 'restore'): Promise<string> {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((resolve, reject) => {
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_ACL], {
      windowsHide: true, timeout: 10_000,
      env: { ...process.env, SESSION_TREE_PREP_PATH: path, SESSION_TREE_PREP_ACTION: action }
    }, (error, stdout) => error ? reject(error) : resolve(stdout.trim()))
  })
}

export async function openPreparationDirectory(path: string): Promise<PreparationAccess> {
  if (process.platform === 'win32') {
    const stat = await lstat(path, { bigint: true })
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Expected a directory at ${path}`)
    return {
      identity: `${stat.dev}:${stat.ino}`,
      original: async () => (await windowsAcl(path, 'inspect')) === 'blocked' ? null : 'windows',
      block: async () => { await windowsAcl(path, 'block') },
      restore: async (access) => { if (access === 'windows') await windowsAcl(path, 'restore') },
      close: async () => {}
    }
  }

  const dir = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const stat = await dir.stat({ bigint: true })
    const mode = async () => Number((await dir.stat({ bigint: true })).mode & 0o7777n)
    return {
      identity: `${stat.dev}:${stat.ino}`,
      original: async () => {
        const original = await mode()
        return original & 0o222 ? original : null
      },
      block: async (original) => {
        if (typeof original !== 'number' || await mode() !== original) {
          throw new Error(`Permissions changed while protecting ${path}`)
        }
        await dir.chmod(original & ~0o222)
      },
      restore: async (original) => {
        if (typeof original === 'number' && await mode() === (original & ~0o222)) await dir.chmod(original)
      },
      close: () => dir.close()
    }
  } catch (error) {
    await dir.close()
    throw error
  }
}
