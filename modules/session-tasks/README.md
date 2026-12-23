# dsh-session-tasks

会话任务管理插件：让当前 DSH 会话创建并管理**侧边栏可见的顶层会话**。Host 侧只包官方 Host 服务（`sessionController`、`workspaceController` / `workspaceRegistry`、`goals`、`permissionPresets`、`modelController`、`fileUploads`、`sessionProjections`、`sessionQuery`）；另带一个小型 Sideagent 关系存储和客户端 UI，没有后台循环。

## 工具

| 工具 | 说明 |
|---|---|
| `task_create` | 新建顶层会话（挂到指定工作区的 workspaceId）+ 标题 + 可选首条 prompt/files/goal/rounds |
| `task_send` | 给已有会话发消息；`mode: queue`（默认）或 `steer`；可带 files |
| `task_list` | 列出会话（标题、id、cwd、running、archived、pinned 等）；默认只看 D:\workspace，可 `all` / `includeArchived` |
| `task_read` | 读会话末尾 N 条 user/assistant 文本 + running 状态 + cursor；支持 `sinceSeq` |
| `task_cancel` | 中断当前运行中的 turn（同 Stop 按钮） |
| `task_rename` | 用官方 `sessionController.rename` 改用户标题 |
| `task_archive` | 归档 / 取消归档；活跃会话要显式 `stopActivity: true` |
| `task_pin` | 置顶 / 取消置顶 |
| `task_goal` | get / set / pause / resume / complete / clear 会话的持久 goal |
| `task_model` | get / list / set（provider、model、reasoningEffort） |
| `task_permission` | get / set 权限预设，只接受官方 catalog 里的名字 |
| `task_export` | 导出 md（官方 `formatSessionMarkdown`）/ json（SessionLogSnapshot）/ jsonl（官方 `serializeSessionLog`）到 D:\workspace 下 |

## 使用示例

```
task_create { title: "[挖洞-06] app_unpacking_tool", prompt: "<任务书正文>", goal: "<同一目标>", rounds: 40 }
task_list { includeArchived: true }
task_read { sessionId: "session-...", limit: 20 }
task_send { sessionId: "session-...", text: "补充：先检查 zip entry 路径规范化", mode: "steer" }
task_archive { sessionId: "session-...", archived: true }
task_export { sessionId: "session-...", format: "md" }
```

## 约定 / 边界

- 默认工作目录 `D:\workspace`（必须已是登记过的工作区）。可用 `cwd` 指定其它已登记工作区。只有经 `workspaceId` 创建才会挂在侧边栏的工作区下。
- 文件附件必须是绝对路径、普通文件；经 `fileUploads.uploadStream` 取得 per-session receipt 后放进 prompt。
- `task_export` 的 `outPath` 必须在 `D:\workspace` 内；默认写到 `D:\workspace\bug-hunting\exports\<title>-<id8>.<fmt>`。
- 不做：分享、删除、fork、全部归档、monitor/CoT 检测、自动归档、收藏、导入导出 zip、rewind、文件夹/颜色。
- 卸载/禁用插件只移除工具；它创建的会话是普通顶层会话，不归插件 fiber 所有（走 `sessionController.create`，与 GUI 新建一致）。

## Sideagent 栏（客户端 UI）

`task_create` 成功后，Host 会记录一条 `ownerSessionId → childSessionId` 的 sideagent 边（`~/.dsh/session-tasks/sideagents.json`）。
`client.js` 在 **Session 面板**的 activity 区注册一个独立的 **Sideagent** 栏（`id=sideagents`，`order=210`，紧跟内置 Subagents 之后）：

- 列表对应当前会话通过 `task_create` 开出的顶层会话（递归包含它们再开出的 sideagents；archived 的子会话会被过滤掉）。
- 行与内置 subagent 活动行同样有 status/time/悬停 details；点一行调 `uiWorkspace.openSession(childSessionId)` 打开该会话。
- 数据来自 `GET /api/session-tasks/sideagents`（owner-only，客户端每 2.5s 刷新一次，也订阅 session list 变化）。
- 历史关系已从会话日志里的 `task_create` 工具结果回填（14 条）。`[挖洞-01..05]` 没有对应的 `task_create` 记录，无法回填。
- 机制只记录 **由本插件 `task_create` 开启的顶层会话**；内置 `subagent` 子会话仍由 DSH 的 Subagents 栏显示。

## Sideagent 权限门禁（2026-12-23）

- `task_permission set`：session **不能改自己**；只有目标 Sideagent 的 **owner keeper** 能改它（`sideagents.json` 的 owner→child 边）。唯一例外：`~/.dsh/session-tasks/preauthorized-keepers.json` 的 Watch Keeper bootstrap 可把自己设成 `danger-full-access`。
- 被拒绝/允许的每次 set 都 append `~/.dsh/session-tasks/permission-audit.jsonl`（actor / target / preset / previous / reason / time）。
- Sideagent 的 `task_send` **只能发给 owner keeper**；它不能 `task_create` 新的顶层会话。这些是插件硬拦截，不只 prompt。
