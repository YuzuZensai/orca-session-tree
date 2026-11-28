# Session Tree + No Worktree Mode

Chats with or without a worktree, and every agent session open in [Orca](https://github.com/stablyai/orca), in one tree by project, in the right sidebar.
On top: what is working, what waits for you and what finished while you were away.
Below: your projects, their worktrees and the sessions in each.
Start a chat from the `+` beside a project, with or without a worktree.

![Session Tree: the project tree, the Recent list and the new chat menu](assets/screenshot-dark.png)

## What it shows

- **Now.** Agents that are working, need approval or wait for your answer, newest first.
- **Unread.** Agents that finished in a workspace you have not opened since, with the start of their last answer. ✓ marks it read. Opening the session does too.
- **Projects.** Each project's sessions in the main checkout, then each worktree with its own sessions. Folder groups and plain folders are listed too.
  - Sessions quiet for a day fold under *Older*.
  - Projects quiet for a day start folded.
  - Projects with nothing open sit under *Other projects*.
- **Recent.** Switch to a flat list of every open session, newest first, under *Today*, *Yesterday* and *Earlier*. Each row shows its project and branch, or the folder it runs in.

Native Orca chats are included: the panel lists what Orca's own sidebar lists.

## Starting a chat

`+` beside a project opens a small menu:

- **Open as Chat or CLI.** A native chat, or the agent in a terminal tab.
- **Without a worktree.** In the project's main checkout, a folder project's folder, or a folder group's latest workspace.
- **In a new worktree.** Type a task name, which becomes the branch, and pick the agent.

The agent you pick last is remembered. **New chat here, no worktree** (`Mod+Alt+N`) starts one in the current project with that agent.

## No Worktree Mode

Worktrees stay available. Use them where you want them, skip them where you don't:

| Setting (Settings → Plugins → Session Tree) | New worktrees | **Ban or allow new worktrees in this project** |
| --- | --- | --- |
| **On** (default) | refused in every project | allows them in the open project |
| **Off** | allowed | bans them in the open project |

For a chat in your existing checkout, use Session Tree’s `+` beside the project or press `Mod+Alt+N`. Both launch the agent directly in that checkout. Where worktrees are blocked, the panel hides the new-worktree option and the worker refuses a pending request even if the menu was opened when worktrees were allowed. Folder workspaces always pass.

Orca’s native New Workspace composer can prepare a linked checkout before it asks any plugin about creation. While No Worktree Mode is on, Session Tree blocks new subdirectories in the default local preparation folder, `~/orca/workspaces/.orca-preparing` (under your user profile on Windows). This applies to every project sharing that folder. Projects you allow can still create normal worktrees. Custom workspace roots and preparation on other hosts are outside this guard.

On Linux and macOS the worker saves the directory’s permissions and clears its write bits. On Windows it uses Windows PowerShell to add a directory-only access rule that denies your account permission to create subdirectories. If Orca already prepared a checkout, closing the composer can leave it in Git until Orca cleans it up. The worker waits for existing checkouts to leave the directory, then applies protection automatically, including after a restart. Protection stays in place across Orca restarts and worker reloads. The worker saves the original access in `.session-tree-preparation-access.json` under the workspace root so a reinstalled copy can restore it. Turn the mode off, or run **Turn off No Worktree Mode and restore checkout preparation**, to restore access before disabling or uninstalling the plugin.

## Right-click

| On | Menu |
| --- | --- |
| A session | Open · Mark as read / unread · Close tab (terminal agents) · Remove workspace… / Delete worktree… |
| A worktree | Open · Delete worktree… |
| A project | New chat… · Hide project in Orca |

Removal always asks first.

- **Delete worktree** runs Orca's own `worktree rm` without `--force`. Orca deletes the folder, keeps the branch, and refuses if there are uncommitted changes.
- **Remove workspace** makes Orca forget a workspace that is not a worktree. Its files stay.
- A project's main checkout, and any other workspace Orca opened on it, are never offered for removal.

Orca's plugin API has no way to put a workspace to sleep, so the menu does not offer it.

![The right-click menu, the delete confirmation and the Recent list in Japanese](assets/screenshot-menu.png)

## Languages

The panel follows Orca's language: English, Русский, Deutsch, Español, Français, Português, Türkçe, 日本語, 한국어, 简体中文 and 繁體中文.
Terms come from Orca's own translations where it has them.
Languages other than English and Russian were translated with AI help, so corrections are welcome.

## Install

From Orca: **Settings → Plugins**, search for *Session Tree*.

From a terminal:

```sh
orca plugin install rmrfmybrain/orca-session-tree
```

Needs Orca 1.4.274 or newer. Then open the **Session Tree** panel in the right sidebar.

## How it works, and what it can touch

Session Tree is a `trusted-worker` plugin: its worker runs in a separate Node.js process with your user's access.
Orca shows what it asks for before you approve it:

- read projects, workspaces and agent status;
- open and hide workspaces and projects;
- its own storage and settings.

Orca's plugin API does not list native chats yet, so the worker reads sessions through **Orca's own CLI**: the `orca` binary shipped inside the running Orca app, never one found on `PATH`. It is run with fixed arguments and no shell:

| When | Command |
| --- | --- |
| Panel open, every 15 s and on Orca's change events | `orca worktree ps --json` |
| Once per panel load | `orca agent installed --json` |
| You start a chat | `orca agent launch …` or `orca worktree create …` |
| You mark read or unread | `orca worktree set --read` / `--unread` |
| You close a tab | `orca terminal close --tab` |
| You confirm a removal | `orca worktree rm` |

Everything a command gets from the panel is validated first: workspace selectors, terminal ids, agent ids against the installed ones, and worktree names.

Nothing leaves your machine: no network requests, no telemetry.
The plugin stores its preferences and the information needed to restore access to the local preparation directory:

- which folds are open;
- the view;
- the last agent;
- Chat or CLI;
- No Worktree Mode, and the projects you banned or allowed with the command.

**Platforms.** The original panel was tested on macOS. The preparation guard has been exercised against Orca 1.4.279 on Linux. To check the guard on your machine, run `node --test tests/preparation.test.mjs` with Node.js 24 and Git.
On Linux the worker resolves `bin/orca-ide` from the packaged Orca resources, including installations that use system Electron. Windows uses `resources\bin\orca.exe`.
Reports are welcome.

## Development

```sh
orca plugin types .      # generate typings into types/
orca plugin test .       # unit tests (view, model, worker against a fake Orca CLI)
orca plugin validate .
orca plugin install .    # load the working copy into your Orca
```

- `src/model.ts` turns `orca worktree ps` into sessions and targets.
- `src/view.ts` renders the panel as an HTML string.
- `src/frame.ts` wires it to the page.
- `src/worker.ts` runs the actions.
- Strings live in `src/i18n.ts`.

The screenshots are rendered from `view.ts` and `style.ts` on invented projects.

## Credits

Started from [SimplyCreateCode/projects-sessions-sidebar](https://github.com/SimplyCreateCode/projects-sessions-sidebar). The tree layout follows the Tree card style proposed for Orca's own sidebar.

## License

[MIT](LICENSE)
