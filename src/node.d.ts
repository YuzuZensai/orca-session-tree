// The Node built-ins the worker uses; the plugin typings carry no Node types.
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: readonly string[],
    options: { timeout?: number; maxBuffer?: number; windowsHide?: boolean; env?: Record<string, string | undefined> },
    callback: (error: Error | null, stdout: string) => void
  ): unknown
}
declare const process: { execPath: string; platform: string; argv: string[]; env: Record<string, string | undefined> }

declare module 'node:fs' {
  export const constants: { O_RDONLY: number; O_DIRECTORY: number; O_NOFOLLOW: number }
}
declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function writeFile(path: string, text: string, options: { flag: 'wx'; mode: number }): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function mkdtemp(prefix: string): Promise<string>
  export function rm(path: string, options: { recursive?: boolean; force: boolean }): Promise<void>
  export function mkdir(path: string, options: { recursive: true }): Promise<string | undefined>
  export function lstat(path: string, options: { bigint: true }): Promise<{ dev: bigint; ino: bigint; isDirectory(): boolean; isSymbolicLink(): boolean }>
  export function readdir(path: string, options: { withFileTypes: true }): Promise<{ isDirectory(): boolean }[]>
  export function open(path: string, flags: number): Promise<{
    fd: number
    stat(options: { bigint: true }): Promise<{ dev: bigint; ino: bigint; mode: bigint }>
    chmod(mode: number): Promise<void>
    close(): Promise<void>
  }>
}
declare module 'node:path' {
  export function join(...parts: string[]): string
}
declare module 'node:os' {
  export function tmpdir(): string
  export function homedir(): string
}

declare module 'node:crypto' {
  export function randomUUID(): string
}
