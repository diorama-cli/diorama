# 功能清单（v1 范围）

> 记录于 2026-10-18。把已经讨论过的一切整理成一份**可勾选的功能清单**。
> 分三档：**v1 必做**、**定过但不做/deliberately 不做**、**未来**。
> 与 [architecture.md](architecture.md) 的决定、[contract.md](contract.md) 的契约对照看。
>
> **档位标注（2026-10-19，2026-10-20 更新）**：标 ✅ 的已落地；git 只读视图、URL 路由、git 历史视图、
> 图片与 PDF 渲染器见 [实施说明](m4/spec.md)（§1–§6 是第一轮，§7–§11 是第二轮）；
> 文件搜索见 [m6/spec.md](m6/spec.md)；界面图标见 [m7/spec.md](m7/spec.md)；
> Markdown 的大纲 / 公式 / 图表见 [m17/spec.md](m17/spec.md)。其余仍是 v1 目标。
> 契约见 [contract.md](contract.md) **v0.0.13**（变更清单自 §20 起按版本分段：`0.0.3` 是 §20–§22，此后每版一档）。

## 一、CLI

| # | 功能 | 档位 | 说明 |
|---|---|---|---|
| C1 | `diorama [dir]` | ✅ M0→M3 | 短命 CLI：确保 gateway → 挂载 → 打印 URL 并退出；`--foreground` 仍可前台跑（调试/测试）|
| C2 | `diorama ls` | ✅ M3 | 表格 `MOUNT PORT STATUS DIR URL CONFIG`（含 URL）；开着索引页时表格前多一行 `index: <url>`；`--json`；不做 `--watch` |
| C3 | `diorama gateway start / stop / status / restart` | ✅ M3 | 后台进程 + pid 文件 + `gateway.log`；另有 `gateway run` 与 `diorama restart <dir>` |
| C12 | `diorama stop [dir] [--all]` | ✅ v0.6 | 只卸**一个**挂载（无参数 = 当前目录所在的挂载；嵌套取最深的包含者），gateway 与其它挂载照旧；`--all` 卸全部；不匹配 / 未运行 gateway 都是退出码 0；`--json` 给 `{ stopped, target, all }`（contract §7.6） |
| C4 | `--port <n>` | ✅ M0→M2 | 显式冲突报错；**未给时落 `diorama.toml`，再默认随机** |
| C5 | `--host <ip>` | ✅ M0→M2 | 默认 `127.0.0.1`；`diorama.toml` 可设 |
| C9 | `diorama.toml`（`host`/`port`/`plugins`/`ignore`/`[watch]`/`[git]`/`[html]`/`[ui]`/`[gateway]`） | ✅ M2 | 目录 → `$DIORAMA_HOME` 查找；CLI > toml > 默认；写错 fail loud；`--config`、`--all`、`--dump-config`；`[html] scripts` 控制 HTML 预览是否默认执行页面脚本（contract §28）；`[ui] theme` 是页面没人选过主题时的起点（contract §33）；`[gateway] port` 是 gateway 索引页的地址（contract §40），**只从 `$DIORAMA_HOME` 读** |
| C10 | `diorama config`（读写 `diorama.toml`） | ✅ v0.3 | 交互式逐项编辑（回车保留 / `-` 清除 / 预览 + 确认）；`config show [--json]`、`config set --<key> <value>`、`config unset <key>`；**默认写 `$DIORAMA_HOME/diorama.toml`**，`--dir` / `--config` 才写项目文件（contract §4.2）；`--dry-run` / `--yes`；含 `--ui.theme`（三选一菜单，主题 id 靠打字）|
| C11 | `diorama [dir] --json` / `diorama restart <dir> --json` | ✅ v0.3 | 把挂载输出成**一个** JSON 文档（`url` / `root` / `mountId` / `created` + 完整 `mount: MountStatus`），供其它程序直接取 URL；可与 `--foreground` 同用（打印后照常不退出，contract §7.6） |
| C6 | 随机端口自动重试 | ✅ M3 | 随机端口上限 20 次；显式端口冲突直接 `EADDRINUSE`（退出码 1）|
| C7 | realpath 挂载键 + 别名提示 | ✅ M3 | 挂载键 = realpath（同一真实目录幂等）；打印的目录是 realpath 后的 |
| C8 | 单测/集成测试 | ✅ M0→本轮 | `apps/web/tests/`：212 条端到端（真实 CLI/gateway + Chromium）；`pnpm test:unit`：524 条单测 |

## 二、Gateway

| # | 功能 | 档位 | 说明 |
|---|---|---|---|
| G1 | 单进程常驻，多目录挂载 | ✅ M3 | 每目录一个端口；插件图只加载一次（`createPluginHost`）|
| G2 | Unix socket 控制面 | ✅ M3 | `~/.diorama/diorama.sock`，NDJSON；`ping/mount/unmount/list/status/stop/events` |
| G3 | 目录级故障隔离 | ✅ M3 | 每 mount 独立 isolate key + fiber；卸载一个不动其它（e2e `2e`）|
| G4 | 不持久化 | ✅ M3（明确） | gateway 停了挂载清空；`gateway restart` 不保留挂载 |
| G5 | 启动竞态 | **暂缓** | 用户明确先不考虑 |
| G6 | supervisor 自拉起 | **未来** | O6 |
| G7 | degraded 恢复策略 | ✅ M3 | 自动重启一次（2s，新 mountId）+ `diorama restart <dir>`；不阻断请求；页面横幅 |
| G8 | 索引页（`[gateway] port`） | ✅ v0.21 | 一个**跨重启不变**的地址：列出每个挂载的目录与 URL，整张卡片都是 `<a target="_blank">`，点开就是新窗口；每次请求重渲染；`port = 0`（默认）= 不开；端口被占 fail loud；`[gateway] host` 决定绑哪块网卡，`0.0.0.0` 下从别的机器打开时卡片链接跟着 `Host` 头走（contract §7.7、§41）|

## 三、插件内核

| # | 功能 | 档位 | 说明 |
|---|---|---|---|
| K1 | Cordis 插件树（双端） | ✅ M0→M1 | `cordis@4.0.0-rc.11`；`fs` 是真正的 server 半边（`mounts.onMount`）|
| K2 | 客户端 Loader + 模块表 | ✅ M0→M1 | 闭合工厂 + 页面模块表（`react` / `react/jsx-runtime`，contract §8）；外部半边推迟 |
| K3 | 插件 manifest + contract version 检查 | ✅ M0→本轮 | `>=0.6 <0.7` 强制（含 kernel 包自己的 manifest）；`requires` 进 boot 图 |
| K4 | 插件来源：内置 + `~/.diorama/plugins` | **未来（最后一个里程碑）** | `PluginSource` 接口与 `BuiltinSource` 就位；外部目录见 contract §9 |
| K5 | 生命周期：代码全局、数据按目录 | ✅ M3 | `ctx.diorama.mounts` + `onMount`；每 mount 一个 fork 子 ctx（`isolate` + 自有 fiber）|
| K6 | slot 系统 | ✅ M0→M1 | 冲突三类分开（contract §3.3）、`ctx.slots.declare`、`file.renderer` matcher |
| K7 | fail loud + 回退链 | ✅ M0→M1 | 加载/契约/slot/渲染/RPC 五层；渲染器抛错→标记失败→下一个→plaintext |
| K8 | `ctx.fs`（只读） | ✅ M2→M3 | `list`（尊重 ignore）/ `stat` / `readText` / `readBytes` / `watch`（目录、300ms 合并、**mount 内共享**、`maxDirectories` 上限）；`ETOOLARGE` 上限 |
| K20 | `ctx.theme`（client） | ✅ v0.9 | 页面配色：跟随系统 / 锁定 / 主题注册表（§3.10）；纯客户端，不 RPC |
| K21 | `ctx.lsp`（只读） | ✅ | 语言智能：`definition` / `typeDefinition` / `references` / `hover` / `documentSymbol` / `status`；每 mount 一个语言服务器进程（TS / C / C++ / Go），首次用到才起；**只转只读的那一半协议**（rename / applyEdit / executeCommand 永不调用）；缓存写 `/tmp/diorama/.cache/lsp/<normalised project>`，**被浏览的目录一个字节不动**；缺的 TypeScript 服务器连同 `typescript@5` 自动装到缓存目录；行号 1-based、列 0-based UTF-16（转换有单测）；第一次查询等工程加载完（`$/progress` + 两次答案一致）才回答（contract §3.12）|
| K19 | `ctx.search`（只读） | ✅ v0.8 / v0.26 | `search(query, { kind, caseSensitive, wholeWord, regex, scope, maxFiles, maxMatchesPerFile })`；`name`（子序列）/ `content`（逐行报 line/column/length）；上限 200 文件 / 每文件 20 条 / 扫描 2 万文件，超限**截断**并报真实总数；二进制跳过；`EINVAL` / `ENOENT`。**v0.26 性能**：每个 mount 一份已解码文本缓存（32 MiB / 2 万文件，按 mtime + ctime + size 校验）、字面量走 `indexOf`、二进制扩展名不打开、新增 `paths(scope?)` 一次列出全部路径（上限 `SEARCH_MAX_PATHS` = 2 万）——重复查询 200–400 → 140–156 ms（contract §3.9、§49）。**v0.27 可选 ripgrep 引擎**：装了 `@vscode/ripgrep` 时先由它回答「哪些文件命中」（`--files-with-matches`），细节仍由 JavaScript 产出，两条路径结果逐字段相同；引擎只拿显式文件清单、不拿目录，`ignore` 仍是唯一强制点；正则也用它窄化（`--engine auto`，方言差异只会多给文件、不会少给，非法正则仍由 JavaScript 判定 `EINVAL`）；没装 / 命中面过宽 / 缓存已覆盖时静默退回（罕见词首次 165 → 26 ms，正则 176 → 76 ms，contract §3.9、§50）|
| K9 | `ctx.git`（只读） | ✅ | `status` / `diff(scope)` / `log`（v0.5）；`show` / `showCommit` / `blob`、`base: 'index' \| <commit>`（v0.6）；**v0.10：一个挂载里的全部仓库**——`repos()` + 每个方法的可选 `repo`，向下走查 `.git`（`[git] maxDepth` 默认 3、`maxRepos`、`ignore` 剪枝），嵌套仓库不重复出现在外层；上限、错误码（contract §3.2）。**v0.25：`range(from, to, repo?)`**——一段历史（最旧 → 最新，起点是最旧提交的父提交）里每个提交的改动合起来，形状与上限同 `showCommit`（contract §45）；**v0.28：`log()` 去掉 `path`**，不再带 pathspec——pathspec 会打开 git 的历史简化，提交图因此出现悬空的线（contract §48）。**v0.29：仓库可以后来出现**——服务端按发现走查的那批目录监听（不递归；`[watch] enabled=false` 时关掉），挂载后新建/移入的仓库会被发现：初始无仓库时动态 provide、已有服务时更新、清空时撤回，并向该 mount 的页面广播 `git.repos`（contract §3.2、§3.5、§4、§54）|
| K10 | `ctx.slots` | ✅ M0→M1 | |
| K11 | `ctx.commands` | ✅ M2 | 内核内置：命令 id fail loud、快捷键字面冲突抛错、`CommandContext` 内核采集、单一 keydown 分发 |
| K12 | `ctx.diorama.mounts` | ✅ M3 | `onMount` 时机、卸载顺序、`MountInfo` 带 `port`/`url`/`configFile`（契约 §2.5/§3.5）|
| K13 | RPC（client ↔ server） | ✅ M2 | WebSocket 自动代理；**订阅端点 + session**（`fs.watch`、`cancel`、连接关闭即取消）；**断线自动重连**（退避 500ms→10s）、保活帧（`ping`/`pong`）与订阅重放（`watchEndpoint`），重连后 `onReconnect` 让读者重读（contract §4、§26）|
| K14 | `ctx.storage`（`~/.diorama/` 持久化） | 🔲 待定 | 签名未定 |
| K15 | 插件异步任务托管 API | 🔲 待定 | 见 §12 讨论 |
| K16 | 热重载（HMR） | **未来** | 内好用，外部插件不必 |
| K17 | 插件安装/卸载管理（npm） | **未来** | `PluginSource` 预留 |
| K18 | token 认证 / 外部 server 半边显式开启 | **未来** | O3 |

## 四、内置插件

| # | 插件 | 档位 | 说明 |
|---|---|---|---|
| P1 | `layout` | ✅ M0 | 左右分栏（`layout.overlay` 给命令面：palette 与 help；v0.7 起是 list 座位）|
| P2 | `file-tree` | ✅ M0 | 左侧导航；目录点击=导航，文件点击=打开 |
| P3 | `tabs` | ✅ M2 | 多 tab：每文件一个 tab、keyed 座位、关闭回退、每 tab 独立滚动；**不提供编辑** |
| P4 | `renderer-registry` | ✅ M0→M1 | matcher 三档（ext → mime → probe）+ 兜底 + 失败回退（contract §5.1）|
| P5 | `markdown` | ✅ M1 | `.md` → HTML（marked + DOMPurify 消毒）；**v0.23：围栏代码块按语言上色**（引擎取自页面全局，见 U27、contract §43）；**链接留在页面内**（本站文件开 tab、`#fragment` 滚动、外部链接开新标签页、越界链接不动作；标题带 `id` 供锚点落点）——见 [m12/spec.md](m12/spec.md)。**v0.12：公式、图表与文档内大纲**（`$…$` / `$$…$$` → KaTeX，```mermaid 围栏 → Mermaid，两者**按需加载**、挂载后渲染、失败留源码；文章旁边一栏目录，属于这一篇、点一行滚过去）——见 [m17/spec.md](m17/spec.md) |
| P6 | `code` | ✅ M1 | highlight.js 按语言注册；`.md` 不在其中（归 markdown），`.html` / `.htm` 也不在其中（归 html）。**v0.14 起它也是页面上唯一的引擎来源**：boot 时把「路径 → 语言」「文本 → 每行 HTML」发布到页面全局，diff 的整文件 / 双栏读法用它上色（contract §30）|
| P7 | `plaintext` | ✅ M0 | 兜底渲染器 |
| P8 | `palette` | ✅ M2 | 插件，`layout.overlay` 条目，`mod+k`；只列可执行命令 |
| P18 | `help`（快捷键说明） | ✅ v0.7 | 插件，第二个 `layout.overlay` 条目（`order: 200`），`?`（`shift+?`）开/关；列出**全部**绑定，当前不可用的**灰显**；`Esc` 关闭。与 palette 互斥（开一个关另一个）|
| P20 | `theme`（主题命令） | ✅ v0.9 | 内核服务 `ctx.theme`（§3.10）+ 只注册命令的 piece：`theme.cycle`（`mod+alt+t`）、跟随系统 / 亮色 / 暗色，**每个第三方主题一条 `theme.use:<id>`**；偏好存 `localStorage`、hash 可分享，页面壳首帧前防白闪 |
| P15 | `fs`（server 半边） | ✅ M1 | 内核自带；`--plugins` 不影响服务端 |
| P10 | `image` 渲染器 | ✅ 本轮 | `mime: ['image/*']`；先 `stat`、超 32 MiB 不请求；bytes → Blob URL → 原生 `<img>`（SVG 也走 `<img>`，不内联 DOM）|
| P11 | `pdf` 渲染器 | ✅ 本轮 | `ext: ['pdf']`；bytes → Blob URL → `<iframe>`（浏览器 viewers），另给 blob 链接；不引 PDF 引擎 |
| P17 | `html` 渲染器 | ✅ | `ext: ['html', 'htm']` 的唯一 owner；**样式阶段**：页面 CSS（内联 / `style=` / 外链）与外部图片放行，脚本不跑；**脚本阶段**：逐文件确认后 `allow-scripts`（无 `allow-same-origin`）执行页面脚本；另有源码视图。切换在渲染器头部（contract §5.1）。**`[html] scripts = true` 让含脚本的页面打开即进脚本阶段**（默认 `false`，仍逐文件确认；contract §4.1、§28）|
| P12 | `git-changes`（变更视图 + diff 座位） | ✅ | 左栏「变更」（`sidebar.views` 的 `changes` 视图，`order: 20`）；该 tab 以 `view: 'diff'` 渲染 unified diff；**v0.6：由 `fs.watch` 驱动重算**（不再 5 秒轮询）；**v0.10：按仓库分组、组头可折叠**（多仓库挂载）；一个仓库都没有时两个 git 视图都不出现；**还没 commit 过的仓库照常出现**（变更全是新增、历史为空，契约 §38）。**v0.10：diff 三种读法**（「改动」= 着色的 unified diff；「整个文件」= 单栏，把改动放进文件自己的行号里；「新旧对照」= 双栏，左旧右新、删除在左、新增在右；长段未改动行都折成可展开的横带；偏好存 `localStorage`、对工作区 tab 与提交座位同时生效）+ 头部 ‹ › 与 ↑/↓ 在变更块之间循环跳转、`+a −r` 计数。**v0.29：两个 git 视图随仓库动态出现/消失**——订阅 `git.repos` 广播，出现仓库时注册「变更」「历史」、最后一个仓库离开时撤掉；断线重连后重读（contract §3.2、§4、§54）|
| P16 | `git-changes`（历史视图 + 提交座位） | ✅ 本轮 | 左栏「历史」（`history`，`order: 30`）：提交列表（每页 50，上限 500），**v0.10 起按仓库分组、组头可折叠**，**v0.19 起改为顶部下拉切换仓库（一次只画一个仓库，契约 §37）**；**提交树（契约 §46）**：每行左侧画彩色的点与连线（`log()` 的 `parents` 驱动，6 色按道循环，跨道父子是曲线）；点提交写 `#history=<sha>`，右侧 `seats.git-commit` 显示**标题行**（正文展开/收起）、作者、文件清单与「改动 / 提交时的内容」；**打开文件（含再点当前文件）或切走侧栏视图即回到 tab 列表**，`#history` 随之清掉。**v0.25：选多个提交来对比**——标准列表选择（单击选一行 / **Shift 选整段** / **⌘ 或 Ctrl 加减一行**，没有要先打开的开关），被选中的提交里最旧与最新是两个端，右侧画这一段的**全部改动**（`ctx.git.range`，起点是最旧提交的父提交，所以每个被选中的提交都在），值写进 `#history=<oldest>,…,<newest>`、刷新后仍在（契约 §45）|
| P13 | `search-view`（文件搜索） | ✅ v0.8 | 左栏「搜索」视图（`order: 40`）：**按内容**（字面量 / 正则、大小写、全字）与**按文件名**（子序列，VS Code 的 `Ctrl+P` 口径）两种模式；结果按文件折叠，点一条打开文件并**跳到那一行**。另注册 `mod+p` 快速打开覆盖层（`layout.overlay`，`order: 300`），**v0.26 起一次 `search.paths()` 取全部路径**（原来逐目录 `fs.list`）。服务是内核的 `ctx.search`（§3.9），只走 `ctx.fs`，因此 `ignore` 对树与搜索一致。**v0.28 起 name 匹配取最优对齐**：打全名的文件排在只是以同样字符收尾的文件之前（`tripo_texture.go` 不再输给 `dto_texture.go`），高亮也覆盖整条查询（§52）|
| P14 | `jupyter` / `.ipynb` | **未来** | 第二轮明确不做（只要文本，但渲染形式未定）|
| P9 | `i18n` | 🔲 待定 | 界面语言未做（主题已独立成 P20 / U12）|
| P21 | `status-bar`（状态栏） | ✅ v0.22 | 客户端 piece：填 `layout.status`（`order: 100`），无自己的服务、无键位；读 `mountCtx` 与 `ctx.tabs`，文件数字走 `ctx.fs`（`stat` + 有上限的 `readText`），跟随 watch 与 `onReconnect` 重读 |
| P22 | `lsp-nav`（定义跳转） | ✅ | 客户端 piece：只往页面全局写一句「这一页有手势」（`__diorama_lsp_nav__`），手势本身在 `diorama-ui`（两个半边不能互相 import）。`code` 渲染器在有人发布手势面时接上三件事：**⌘/Ctrl+点击**转到定义**或使用处**（同时问定义与引用、排除点击处：点使用处直接跳声明，点声明列出所有使用处；开 tab 并闪目标行，与搜索命中同一个 reveal store）、**右键菜单**（转到定义 / 查找引用）、**按住 ⌘/Ctrl 时指针下的标识符画下划线、光标变小手**（松手即撤）、**悬停卡片**（答案按 **Markdown 渲染**——围栏代码块上色、文档注释成段，用的是 `markdown` piece 发布的那一份渲染器）。**v2：diff 的三档读法也接了**——手势靠行上的 `data-new-line`（当前文件的行号）定位，删除行与双栏左栏没有它，所以那两处不跳；行内读法的格子带 git 的 `+`/`-` 前缀，列号减 1。没有这个 piece 时渲染器画的东西与之前逐字节相同，diff 也不会多读一次文件（contract §3.12、§45）|
| P19 | 图标（文件类型 + 功能按钮） | ✅ v0.8 | 按钮 = Tabler 描边（语义名），文件/文件夹 = Material Icon Theme 彩色（精选 ~195 glyph + 其映射表）；插画由 shell 经 `diorama-ui/icons` 装到页面全局，半边只带读法（[m7/spec.md](m7/spec.md)）|

## 五、UI 交互

| # | 功能 | 档位 | 说明 |
|---|---|---|---|
| U1 | 左侧栏 + 右侧多 tab | ✅ M0→本轮 | 左栏是 `sidebar.views`（文件树 / 变更 / 历史 / 搜索，VS Code 式切换）；每个 tab 一个内容座位（隐藏不卸载）；**v0.11 起左栏宽度可拖**（U16）；**v0.13 起可收起**（U20）|
| U15 | 文件类型图标 / 功能按钮图标 | ✅ v0.8 | 树、tab 条、搜索结果、变更列表的文件行带彩色类型图标（目录随展开态换画）；切换器、tab 关闭、搜索开关、刷新等按钮用同族描边图标；换掉文字的按钮都补 `aria-label`（[m7/spec.md](m7/spec.md)）|
| U2 | 文件变化自动刷新（watch） | ✅ M2 | 内容与树；`view.toggleAutoRefresh` 可关 |
| U3 | 快捷键 | ✅ M2 | 全局唯一绑定 + `when`；`mod` = ⌘/Ctrl；v0.6 加 `mod+alt+1/2/3` 切侧栏视图；v0.7 加 `?` 开快捷键说明；v0.8 加 `mod+alt+4`（搜索视图）、`mod+p`（快速打开）、`mod+shift+f`（搜索视图）；v0.9 加 `mod+alt+t`（主题循环）；**v0.16 起 tab 条对齐 IDE**：`mod+w` 关、`mod+shift+[ / ]` 循环、`mod+1..9` 按序号跳，中键关闭 tab（与浏览器撞了也不让步——键位是肌肉记忆里的那个，§3.7、§31） |
| U22 | 按住修饰键显示快捷键（cmux 式） | ✅ v0.15，v0.16 收紧 | 按住 ⌘ / Ctrl **或** Option / Alt，**关键**快捷键以浮层标签显示：tab 条右上角 `⌘<n>`、侧栏切换器图标旁 `⌘⌥<n>`；关闭 / 收起这类辅助键不显示（归 `?` 速查表）。浮层 `position: absolute` **不参与布局**——出现与消失不改变任何控件的大小与位置；松手消失，窗口失焦也清。状态在页面全局 `__diorama_keys__`，文本来自注册表快照的 `label`（`formatKeys` 是唯一翻译表）；芯片 `aria-hidden`，无障碍名不变（contract §3.7、§5.2、§31）|
| U4 | command palette | ✅ M2 | 只列可执行命令（不灰显），`Esc` 关、`Enter` 跑；**v0.17 起有快捷键的行右侧显示它**（多个键并列，与页面芯片、速查表同读一份 `formatKeys`；没有绑定的行不占位，contract §3.7、§31）|
| U14 | 搜索结果的落点（跳到那一行） | ✅ v0.8 | 点搜索结果打开文件并滚到该行、画出高亮带（`diorama-ui` 的 reveal store，页面全局）；`code` 与 `plaintext` 都实现了，Markdown 等不跳（其渲染不保行号）|
| U13 | 快捷键说明（速查表） | ✅ v0.7 | `?` 开/关，`Esc` 关；全部绑定都在（不可用的灰显）；与 palette 同一时刻只开一个 |
| U16 | 可拖动的窗格 | ✅ v0.11 | 左栏与提交座位的文件清单各有一条可拖的边（`diorama-ui` 的 `Splitter`）：指针拖动、← → / Shift / Home / End 可调，160–720px，宽度记在 `localStorage`；拖动期间只写 CSS 变量，松手才进 React state（contract §5.2、docs/m15/spec.md） |
| U20 | 侧栏收起（只剩切换器） | ✅ v0.13 | 切换器脚下有「收起 / 展开」按钮（`aria-expanded` / `aria-controls`），`mod+b` 同一条命令；**点当前显示中的那个图标也收起**（activity bar 手势，别的图标切视图）；收起后只剩 36px 的一竖条，视图面板**隐藏不卸载**（滚动、展开、选择都留着），没有可拖的边；收起是**偏好**（`localStorage`），与「选了哪个视图」正交，折叠状态下点图标会先展开（contract §5.2、§3.7、§29；docs/m18/spec.md）|
| U17 | 长名字看得全（横向滚动） | ✅ v0.11 | 列表窗格的行按内容长、名字不收缩不省略，横向滚那一栏：文件树、变更、历史、搜索、提交座位文件清单；**新窗格照此办理**（contract §5.2） |
| U5 | 工具栏 | 部分 ✅ v0.17 | **页面级**工具栏仍不做（只读语境下没有「要对文件做的事」，开关型交互归命令与渲染器头部，O8）；**视图自己的工具栏**做了：文件视图顶部一条，一颗「定位到正在浏览的文件」按钮（沿路展开目录、滚到那一行、淡出高亮），同一动作也是命令 `tree.revealActive`（`mod+shift+l`、palette）；工具栏画在视图组件里，不用座位，别的视图不受影响（contract §5.2、§3.4、§3.7、§35；docs/m24/spec.md）|
| U6 | 渲染模式切换 | 部分 ✅ | `html` 在自己的头部给了「预览 / 源码」两个按钮，`git-changes` 的 diff 给了「改动 / 整个文件 / 新旧对照」三个（O8：开关归渲染器，不开工具栏；后两档带语法高亮，U21）；`md` 的源码/预览仍未定 |
| U18 | Markdown 大纲（文档内目录） | ✅ v0.12 | 文章**旁边一栏目录**，贴着 tab 的**右缘**，在这篇文章自己的 tab 里（**不是**左栏视图：一个文件的标题不是关于挂载的事实）。标题按层级缩进、从 1 起不跳级，点一行滚到这一篇的那一节，当前小节按滚动位置标记；**少于两条标题不画**；sticky 跟滚时有自己的底色（一列，不是浮层）；**宽度可拖**（140–420px、缺省 220px、记住选择，与左栏同一个 `Splitter` 原语）（contract §5.1、§5.2、§27）|
| U19 | 公式（KaTeX）与图表（Mermaid） | ✅ v0.12 | `$…$` / `$$…$$` 与 ```mermaid 围栏；两个库**按需加载**（文档里没有就一个字节都不下），从插件自己的包 `/plugins/markdown/vendor/` 取，挂载后在消毒过的 DOM 上渲染；渲染失败留源码、不弹窗；Mermaid 跟随页面配色重画（contract §5.1、§27）|
| U7 | 图片缩放 / 适配窗口 | 🔲 待定 | O8 |
| U8 | diff 并排 / 行内切换 | ✅ | **并排已做**（v0.10）：三档读法「改动（行内）/ 整个文件（单栏）/ 新旧对照（双栏）」+ 变更块间导航（contract §23）；**v0.24 修**：双栏的每一格是一整行，缩进与行内连续空格按文件原样保留，长行在自己那一栏里横向滚（contract §5.2、§44；docs/m32/spec.md）；**v0.25 修**：超长行的横划落在**整侧**——触控板横扫 / Shift+滚轮滑的是指针所在那一侧，行号与中缝不动；整侧共用一个偏移（`transform`），栏内**没有任何滚动条**（contract §5.2、§51；docs/m37/spec.md）；**v0.26**：被换掉的那一行标出**真正不同的字符**（词粒度、按位置配对；见 U29）|
| U27 | Markdown 里的代码片段语法高亮 | ✅ v0.23 | 围栏代码块按 info string（```ts / ```js …）上色，用的是**页面上同一个引擎**（`code` 发布到 `__diorama_highlight__` 的那份，与 diff 读法同源），颜色只有 `--dio-syn-*` 六个 token；未注册的语言、没有 info string、或者页面没有 `code` piece 时退回转义文本（不猜语言、不报错）；内联 `code` 不上色（contract §5.1、§30、§43；docs/m31/spec.md）|
| U28 | 定义跳转（⌘/Ctrl+点击、引用、悬停） | ✅ | 源码渲染器里：**⌘/Ctrl+点击**一个标识符就打开声明所在的文件并闪那一行；右键菜单给「转到定义 / 查找引用」；指针在标识符上停 350ms 出悬浮卡片。**源码浏览与 diff 的三档读法都支持**（diff 里只对当前文件存在的行生效，删除行与双栏左栏不跳）；**没有语言服务器时什么都不发生**（不弹错、不灰按钮）；第一次查询要等语言服务器把工程加载完（实测 2.5s，之后 6ms）（contract §3.12、§45）|
| U21 | diff 的语法高亮（单栏 / 双栏） | ✅ v0.14 | 「整个文件」与「新旧对照」两档按文件语言上色（关键字 / 字符串 / 注释 / 数字 / 函数名 / 内建），与 `code` 渲染器同一套 token 与同一张语言表；行内那档是 git 自己的文本，**不**上色；没有引擎时退回纯文本（contract §5.2、§30；docs/m19/spec.md）|
| U29 | diff 的字符级标记（哪儿变了） | ✅ v0.26 | 三档读法都在被替换的行上标出**真正不同的字符**：按位置配对删除行与新增行（与双栏的配对同一条规则），取两串**词**的最长公共子序列（字母 / 数字 / 下划线一段、空白一段、符号各自一段），没配上的连成区间画 `<mark>`；标记是**背景**、盖在 token 色下面，所以字符串里的改动既有标记底色又有字符串色；公共部分比改动还少、或行太长（压缩过的文件）时**整行都标**；只有一侧的行（纯删除 / 纯插入）不标——整行标一遍只是把行色调再说一次。行内那档不上 token 色，只多标记，git 的 `+` / `-` 前缀画在标记外面（contract §5.2、§5.3、§53；docs/m39/spec.md）。标记**只有底色**，文字色跟着 token 走（`color: inherit`）——样式表没加载时 `<mark>` 会退回浏览器默认的**黄底黑字**，所以 e2e 量的是「文字色继承自父元素」+「与行底色的对比度 < 3」，不是「与行底色不同」（docs/m40/spec.md）|
| U9 | 状态栏 | ✅ v0.22 | 页面底部一条：左边是**实例**（挂载的**完整根目录路径**——窄了只有父路径出省略号、目录名不缩不淡、`mountId`、页面地址），中间是**当前文件**（路径、大小、行数、最后修改时间；diff tab 另有「差异」标记），右边是标签页数量。座位 `layout.status`（单，`layout` 声明与绘制）由 `status-bar` piece 填充；**去掉那个 piece 就没有栏**（座位空着不画，框架几何不变）；读不到文件时省掉那几格、不在栏里报错；行数超过 2 MiB 不数（contract §5.4、§42；docs/m30/spec.md）|
| U10 | 多 tab 状态持久化（刷新后恢复整组 tab） | 🔲 待定 | O5；刷新只恢复**活动文件**（URL）与 hash 里的视图（`#diff`、`#history=<sha>`）|
| U11 | URL 路由（可直接分享某个文件） | ✅ 本轮 | `/~/<RelPath>`（path 形态，`/~/` 为保留前缀）；`ctx.router` 内核内置；刷新恢复单 tab（contract §3.8）|
| U24 | 定位到正在浏览的文件（文件视图工具栏） | ✅ v0.17 | 文件视图顶部有工具栏，一颗按钮把**活动 tab 的文件**在树里找出来：展开沿路每一级目录（已开的不重复、也不收起别的）、按需把分页的目录长到落点、把那一行滚到面板中间并给一段会淡出的高亮带；**不是导航**——不打开、不切 tab、不改选中、不动 URL；没有 tab 时按钮禁用、命令不可执行（contract §35、§5.2、§3.4、§3.7；docs/m24/spec.md）|
| U25 | 文件的原件链接与三个动作 | ✅ v0.18 | 文件行右键 →（**下载** / **复制链接** / **独立浏览器窗口打开**），三个动作都指向同一个 URL **`/~raw~/<path>`**（原件字节，不经过 diorama 页面）：默认 `inline` 且按文件类型返回真实 `content-type`（**源码 / 配置 / 点文件都算文本**，浏览器显示而不是下载；文本类带 `charset=utf-8`，中文不乱码），只有 `?download=1` 才是 `attachment`；复制出来的链接就是这个文件地址，「独立窗口」实际是浏览器的新标签页（`_blank`，不强制 popup），显示或下载的也是这个文件。同一件事另有三条命令（`file.download` / `file.copyLink` / `file.openInWindow`，无键位，作用于活动 tab 的文件）。右键不改导航状态；目录行保留浏览器原生菜单（contract §4、§3.1、§3.7、§5.2、§36；docs/m25/spec.md） |
| U23 | 网页标题是目录名 | ✅ v0.6 | 页面壳的 `<title>` 写的是**这个挂载的目录名**（`basename(root)`，与 `diorama ls` 的 `DIR` 列同一个名字），同时开着几个挂载时标签条分得出谁是谁；由 `serveShell` 写进文档（壳是静态 HTML、root 只有服务端有），文档到的时候就对，页面不参与；`/` 没有名字时保留壳自己的标题，不随路由变（contract §34） |
| U26 | 行号与跳转到行（`path:42` / `:42`） | ✅ v0.19 | `code` 与 `plaintext` **一行一个元素**，行号是每行的第一格，**默认显示**（渲染器头部一颗开关按钮、命令 `view.toggleLineNumbers`、偏好存 `localStorage`）；`mod+p` 的文件名后可接 `:42` / `:42-60`（**最后一个冒号**后面是行号才切分），打开即滚到该行并**闪一下**；palette 里以 `:` 开头就是 go to line（列一行「跳转到第 N 行」，落点是活动 tab），`shift+;` 直接打开 palette 并预填 `:`；超出末尾夹到末行；**圈选多行是整块**（原生高亮透明，按选区覆盖的行自己画：从首个选中字符实测起画、够到行尾的延伸到行尾，相邻行接在一起而**行号格不着色**，从行中间起拖的选区不回缩到行首，文字仍可复制）；Markdown / 图片 / PDF 不参与（其渲染不保行号）（contract §3.9、§3.7、§39；docs/m27/spec.md）|
| U12 | 深色/浅色主题 | ✅ v0.9 | 默认跟随系统（`prefers-color-scheme` 实时跟随）；`light` / `dark` 锁定；第三方主题经 `ctx.theme.register` 以 token 覆盖加入（contract §3.10、§5.3）；**每个目录可以在 `diorama.toml` 的 `[ui] theme` 里给一个起点**（读者一选就以读者的为准，contract §33）；`ctx.storage` 服务端同步仍留给 K14 |

## 六、明确不做（v1 及以后）

| 功能 | 原因 |
|---|---|
| 编辑 / 保存 / 重命名 / 删除 | 定位是只读查看器 |
| git 写操作（commit / stage / checkout） | 同上 |
| 固定 URL 入口 | 你明确不要 |
| 用户自定义快捷键 | v1 不做 |
| 多挂载同页展示 | 一端口一目录 |

## 七、尚未讨论过的功能（需要你决定要不要）

这些是我认为「一个文件查看器通常会想要、但你没提过」的，列出来供你取舍：

1. ~~**全文搜索（命令面板附带文件搜索）**~~ —— **v0.8 已做**：不是塞进命令面板，而是独立的「搜索」视图 + `mod+p` 快速打开（见 P13 / K19 / U14）。不做索引：每次查询现场走目录（上限见 contract §3.9）；**v0.26 加了已解码文本缓存**，重复查询不再重读磁盘（§49）；**v0.27 可选 ripgrep 引擎**只做「哪些文件命中」的窄化，细节与语义不变（§50）。
2. **主题 / 外观配置** —— 至少要不要支持跟随系统深色模式。（**两轮都明确不做**；等 `ctx.storage` 定签名）
3. **URL 可分享** —— `#/path/to/file`，打开链接直达某文件。
4. **多 tab 记忆** —— 刷新后恢复上次打开的 tab。（**待定**：现在只恢复活动文件与 hash 里的视图）
5. **隐藏文件与 `.gitignore`** —— 文件树默认是否隐藏 `.git`、`node_modules`。（**已定**：默认隐藏这两项，可用 `ignore` 覆盖；`.gitignore` 不读）
6. **大文件/大目录策略** —— 目录上万文件时树怎么加载；文件超大时是否截断。（**M2 已做**：每目录 500 条分页 +「加载更多」）
7. **二进制文件处理** —— 不认识的文件显示大小/类型信息，还是“不支持”。
8. **键盘可达性** —— 文件树能否全键盘导航。
9. **语言 / 本地化** —— UI 是否只做中文，还是中英双语。
10. **`diorama.toml`** —— 名字定过配置文件名，但配置项一个都没定。（**M2 已定**：见 contract §4.1）
