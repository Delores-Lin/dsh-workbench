// dsh-workbench host entry: two independent modules, one bundle.
//  - session-tasks: task_* tools, Sideagent UI feed, permission gate/audit
//  - codex-paste-fold: paste-to-attachment, long-message fold, rewind withdraw, progress view
import { apply as applySessionTasks } from './modules/session-tasks/index.js';
import { apply as applyCodexPasteFold } from './modules/codex-paste-fold/index.js';

export const name = 'dsh-workbench';
export const inject = [
  'tools', 'sessionController', 'workspaceController', 'workspaceRegistry',
  'goals', 'permissionPresets', 'modelController', 'sessionProjections',
  'sessionQuery', 'fileUploads',
];

export function apply(ctx) {
  applySessionTasks(ctx);
  applyCodexPasteFold(ctx);
}
