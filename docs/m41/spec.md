# 实施说明：挂载后新建的仓库也被发现

> 记录于 2026-12-22。用户报告：「启动的目录下在挂载后子目录新增 git 仓库没有识别到，验证并修复这个问题」。
> 这是**缺陷修复**：契约不升号（§6），没有新服务、没有新座位，`ctx.git` 的方法签名一个都没改。
> 契约正文在 **§3.2 的存在性规则**（仓库可以后来出现）、**§3.5 的 `Mounts.broadcast`**、**§4 的
> 服务端广播**与 `[watch] enabled` 的覆盖范围；变更清单是 **§54**。

## 1. 现象与复现

1. 挂载一个**纯目录**（或一个只有外层仓库的目录）。
2. 在它下面 `mkdir sub && cd sub && git init` 并提交一个文件。
3. 页面上的「变更」「历史」视图仍然不存在（纯目录）或看不到新仓库（外层仓库）。

重新挂载同一个目录就正常了——说明问题在「发现」只在挂载时发生一次。

## 2. 定位

两处都假设仓库集合在挂载时已经固定：

| 位置 | 行为 |
|---|---|
| `kernel/src/server/git.ts` 的 `gitHalf` | `onMount` 时调一次 `openMount`；它不返回仓库时子 fiber 的 `apply` 直接 `return`，**永不**再 provide `ctx.git` |
| `GitService` | `views` / `truncated` 是 `readonly`，构造时定死；`repos()` / `viewOf()` 只读它 |
| `git-changes` 的 `apply` | `hasGit(mount.git)` 只调一次；没有仓库就**不注册**「变更」「历史」两个 `sidebar.views` 条目 |
| 页面侧的 `useChanges` / `HistoryView` | 只监听 `fs.watch`（它只报目录**自身一层**，新建目录里 `git init` 不会产生它关心的路径）与 `onReconnect` |

`FsService.watch` 的「只监听一层」是 §3.1 已定的口径，不适合为此改成报目录事件：所有消费方都依赖它。
直接 `fs.watch(root, { recursive: true })` 也不采用——它会落进 `.git/` 与 `node_modules/`，把每次
文件写入都报上来，而仓库集合只由目录项决定。

## 3. 决定

| 决定 | 取值 | 为什么 |
|---|---|---|
| 谁来看新仓库 | 服务端 `RepositoryWatcher`，按**发现走查的同一批目录**逐个 `fs.watch`（不递归） | 监听集合就是走查本身：深度、`ignore`、剪枝都与发现一致；`.git/` 与 `node_modules/` 不会被递归进去 |
| 什么事件触发重扫 | 目录项改名（`.git` 出现、目录创建/删除/移动），去抖 250ms；普通文件写入不触发 | 仓库集合只由目录项决定；保存文件不该重扫整棵树 |
| 初始无仓库 | 后来发现仓库时**动态 provide** `ctx.git`；仓库集合清空时撤回 | 保持「没有仓库就没有 `git` 服务」的契约，同时让后来的仓库可用 |
| 已有服务 | **同一个实例** `update(views, truncated)` | 已经拿到 `ctx.git` 的插件与页面不必重新发现；`repos()` / `status()` 等自动读新集合 |
| 页面如何知道 | 向该 mount 的页面广播 RPC 事件 `git.repos`，payload `{ repos: GitRepoInfo[] }` | 页面不能轮询；`fs.watch` 看不见新仓库里的文件。初始发现不广播（页面还没连上，之后自己读一次） |
| 广播的入口 | `Mounts.broadcast(mountId, topic, payload)`（§3.5），gateway 与 serve 路径都接上 | 服务插件手里只有 `ctx.diorama.mounts`；通道归 CLI/gateway 所有 |
| 两个 git 视图 | `git-changes` 订阅 `git.repos`：有仓库时注册、最后一个离开时撤掉；`onReconnect` 重读 | 纯目录挂载初始仍是 2 个 tab（`files` / `search`），仓库出现后变成 4 个 |
| `[watch] enabled = false` | 同时关掉仓库监听 | 否则「不监听文件系统」还偷偷监听仓库 |
| 没装 `git` | 监听器不启动（`onMount` 仍只记一条原因） | 否则每次事件都会再 spawn 失败、刷日志 |

## 4. 实现

### 4.1 `packages/kernel/src/server/repos.ts`：`RepositoryWatcher`

- 走查 `directories()`：根 + `maxDepth` 内的目录，按 `ignore` 与 `.git` 剪枝，跳过符号链接。
- `sync()` 为每个目录装一个 `fs.watch(path, { persistent: false })`，目录消失就关掉；新装的
  watcher 之后再排一次扫描，关掉「扫描完到装上 watcher」之间的竞态窗口。
- 回调只看 `rename`：`.git` 直接重扫；否则 `stat` 子项——是目录（或已不存在）就重扫，普通文件忽略。
- `start()` 立刻跑一次（挂载与启动之间可能又变了），`close()` 关掉全部 watcher 与定时器。

### 4.2 `packages/kernel/src/server/git.ts`

- `GitService` 的 `views` / `truncated` 改为私有可变字段 + getter；新增 `update(views, truncated)`
  （空集合抛 `ENOTREPO`——服务失去全部仓库时由拥有者撤回它）。
- 抽出 `discoverMount(info)`（原 `openMount` 的发现部分）；`openMount` 仍同步语义不变。
- `gitHalf` 在 `onMount` 里：先 `reconcile()` 发现一次并（如有）provide；之后启动
  `RepositoryWatcher`，`onChange` 再 `reconcile()`：
  - 无服务 → `inner.provide('git', service)`（保存返回的 disposer）；
  - 有服务且仓库集合（路径 + `truncated`）变了 → `service.update(...)`；
  - 清空 → 调 disposer 撤回服务；
  - 每次集合变化广播 `git.repos`（**首次发现不广播**）；
  - 无仓库的原因只打印一次，不每次重扫都打印。
- `onMount` 返回 disposer：`close()` watcher、撤回服务、置 `closed` 防止卸载后还 provide/广播。
- `watch.enabled = false` 时不建 watcher（仍做一次初始发现）。
- watcher 的 `onError` 遇到 `GitProcessError`（`ENOENT`，没有 `git` 可执行文件）就关掉 watcher。

### 4.3 广播接线

- `packages/kernel/src/server/plugins.ts`：`Mounts` 接口加 `broadcast`；`createMounts` 接收广播函数；
  `createPluginHost` / `bootPlugins` 增加可选 `broadcast` 参数（缺省 no-op，测试不受影响）。
- `packages/cli/src/gateway.ts`：`createPluginHost` 的 `broadcast` 转给 `mounts.broadcast(mountId, …)`。
- `packages/cli/src/run.ts`（前台 `serve` 路径）：`bootPlugins` 的 `broadcast` 转给 `mountServer.channel.broadcast`
  （server 在 tree 之后创建，所以闭包按事件查）。

### 4.4 `packages/plugins/git-changes/src/index.tsx`

- `apply`：不再一次性 `hasGit(...).then(provideEntry)`；改为维护 `disposeViews`——
  `git.repos` 广播与 `onReconnect` 触发 `hasGit` 复查，有仓库就注册两个 `sidebar.views`、
  没有就撤掉；`ctx.effect` 在卸载时清理订阅与条目。
- `useChanges`：额外订阅 `git.repos`（重扫 watch 目录并排一次 `status()`）。
- `HistoryView`：订阅 `git.repos` 与 `onReconnect` 调 `history.reload()`；`reload` 用 `useCallback` 稳定。

## 5. 坑

1. **首次发现不能广播**：页面还没连上，而且 `onMount` 阶段通道可能还不存在。用 `settled` 标记——
   第一次 `reconcile` 只记录集合、不广播；之后的变化才广播。
2. **动态 provide 的 disposer 要留着**：`inner.provide('git', …)` 返回 disposer；仓库清空时要调它
   撤回服务（否则服务还在、`repos()` 却为空，违反「没有仓库就没有 `git`」）。
3. **卸载后回调还在跑**：`RepositoryWatcher` 的 `onChange` 是异步的，`onMount` disposer 置 `closed`
   之后 `reconcile` 的每个 `await` 后都要检查，不能再 provide/广播。
4. **`watch.enabled` 缺省值**：测试里手写的 `MountInfo` 可能没有 `watch` 字段（`openMount` 只读
   `config?.git`），所以判断要写 `info.config?.watch?.enabled === false`。
5. **没有 git 二进制**：`onMount` 的 `openMount` 仍会抛/记一条原因；监听器若启动，每次事件都会再
   失败一次。`onError` 里遇到 `GitProcessError`（`ENOENT`）就 `close()` 掉 watcher。
6. **`GitService.update` 不接受空集合**：空集合意味着服务该消失；构造器本来也拒绝空集合。

## 6. 验证

1. `pnpm build`。
2. `pnpm test:unit`：新增 `repos.test.ts` 6 条（`RepositoryWatcher`：新仓库、嵌套仓库、忽略目录、
   `maxDepth`、关闭；`GitService.update`）与 `fork.test.ts` 2 条（`gitHalf` 动态 provide/更新 + 广播）。
3. `pnpm -r --no-sort run typecheck`。
4. `pnpm --filter diorama-web exec playwright test`：新增 `m14-repos.spec.ts` 两条（纯目录挂载后新建
   仓库，两个 git 视图出现；已有挂载再加入一个仓库，分组与历史 picker 更新）。
