# DSH Workbench — details

`dsh-workbench` merges two originally separate DSH plugins into one bundle:

1. **session-tasks** — host tools (`task_create/send/list/read/cancel/rename/archive/pin/goal/model/permission/export`), the Sideagent session-panel activity (`id=sideagents`, order 210), the owner→child relation store, and the permission gate/audit.
2. **codex-paste-fold** — client UX: long paste → `.txt` attachment, folding long user messages, native-rewind withdraw, collapsed running-progress rows; one host route `POST /api/codex-paste-fold/rewind`.

## Files

- Host entry: `index.js` → imports and calls `modules/session-tasks/index.js` and `modules/codex-paste-fold/index.js`.
- Client entry: `client.js` (one `window.__ModuleLoader__.load` id `dsh-workbench`; both original factory bodies run; their `inject` arrays are unioned).
- Manifest: `package.json` with `dsh.bundle.patch` and `dsh.client.inject` (union of both modules' client service ordering).
- Patch: `cordis.patch.yml` inserts the bundle row `dsh-workbench`.
- Locale metadata: `locale/*.json`; icon: `icon.svg`.

## Permissions

- `task_permission set` rejects self changes; only the owner of a Sideagent may change its preset; the preauthorized Watch Keeper entry may bootstrap itself to `danger-full-access`; every attempt is audited.
- A Sideagent's `task_send` only reaches its owner keeper; a Sideagent cannot create top-level sessions.
- The Sideagent data lives under `~/.dsh/session-tasks/` (relationships, audit, preauthorized keeper list).

## Paths

`DEFAULT_CWD` in `modules/session-tasks/index.js` defaults to a local workspace path;
adjust it for another machine. Sideagent relation/permission files resolve from the user's home directory.
