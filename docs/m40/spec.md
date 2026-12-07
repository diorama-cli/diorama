# 实施说明：字符级 diff 的黄底黑字

> 记录于 2026-12-01。用户报告：「这个字符级 diff 有点亮瞎眼」，附一张变更视图的截图。
> 契约不升号（§6）：没有新服务、没有新座位、没有新 token、没有新 RPC——**一行 CSS 都没改**。
> 这一档是一个**验证缺口**的修复：能力本身是对的，错的是「它长什么样」没有被测住。

## 1. 现象

m39 给三档 diff 读法加了字符级标记（`<mark data-intraline="del|add">`），
设计里它只是**行底色的一层加深**（`--dio-diff-mark-add-bg` / `--dio-diff-mark-del-bg`），
文字色跟着 token 走（`.diorama-diff__mark { color: inherit }`）。

用户看到的是**纯黄底 + 黑字**（`#ffff00`），一块块盖在 diff 上。这个颜色不在任何 token 表里。

## 2. 定位

把截图逐像素归类（量化到 16 色，再按行做游程）之后，黄色只出现在两处：

- 变更视图的左栏，以及右侧文件预览里——都是 `<mark>` 的位置；
- 更关键的是：**这两个位置在深色页面上同时出现了「黄底」与「黑字」**。

`#ffff00` 是浏览器对 `<mark>` 的 **UA 默认样式**（`background-color: yellow; color: black`）。
也就是说：页面上的 `<mark>` **没有拿到项目自己的规则**，退回浏览器默认值。

根因不在代码，在**跑的是哪个壳**：

| | 时间 | `diorama-diff__mark` 规则 |
|---|---|---|
| `packages/cli/web/assets/index-C7me6mKO.css`（正在被服务的） | 11-14 | **没有** |
| `apps/web/dist/assets/index-DLEXzG0F.css`（`pnpm build` 产出的） | 11-29 | 有 |

`assetsRoot()`（`packages/cli/src/run.ts`）**优先** `packages/cli/web/`，那是
`node scripts/assemble-package.mjs` 从 `apps/web/dist` 拷过去的发布产物。
m39 改了 `ui/src/styles.css`、跑了 `pnpm build`，但**没有重新组装壳**，于是：

- 插件 JS 走 `/plugins/<id>/?h=<hash>`——是新的，标记照常渲染；
- 页面 CSS 走组装壳——是旧的，`.diorama-diff__mark` 两条规则不存在。

这正是 AGENTS.md §5 表里那条已知坑（「改了 `ui/src/styles.css` 后样式没变」）的又一次现形。

## 3. 为什么 e2e 没抓住

m39 的那条 e2e（`apps/web/tests/m39-diff-intraline.spec.ts`）对样式的断言只有两句：

```ts
expect(paint.mark).not.toBe('rgba(0, 0, 0, 0)')  // 不是透明
expect(paint.mark).not.toBe(paint.row)           // 与行底色不同
```

**黄底两条都满足**：黄色不是透明，也当然不等于行的绿色/红色。断言量的是「有没有第二种颜色」，
而缺陷恰恰是「第二种颜色是错的」。`textContent` 类的断言更是完全看不见这个差别。

## 4. 决定

| 决定 | 取值 | 为什么 |
|---|---|---|
| 修 CSS 吗 | **不修** | 规则本身是对的；缺的是它没进壳。改 token 会掩盖真问题 |
| 修壳吗 | **修**（重新组装） | `node scripts/assemble-package.mjs`，这是发布链路的正常一步 |
| 补什么测试 | 把「标记长什么样」**量住** | 只补文档不够：同样的坑下次还会踩 |

新增的 `markPaint()` 断言三件样式表负责的事：

1. `mark.color === parent.color` —— 文字色是**继承**来的，不是 UA 的黑。
   `color: inherit` 是 `.diorama-diff__mark` 存在的理由，也是「规则有没有加载」的判据。
2. `mark.background` 不是透明。
3. **与行底色的对比度 < 3** —— 标记是**底色的一层加深**，不是聚光灯。
   黄底与行底色的对比度远超 3，这一条直接把 UA 默认值挡在门外。

三条都在**行内读法**与**整文件读法**上各断言一次：行内那档是读者进入变更视图看到的第一屏，
也是截图里出问题的那一档。

## 5. 验证

1. `pnpm test:unit`：543 条全绿（本档不动单测）。
2. `pnpm -r --no-sort run typecheck` 全绿。
3. `pnpm build` + `node scripts/assemble-package.mjs` 之后
   `playwright test m39-diff-intraline`：3 条全绿。
4. 手工：`diorama-beta .` → 变更 → 打开一个改了一两个词的文件，三档读法下标记都是
   行底色的加深版，暗色主题下也不是黑字。

## 6. 踩到的坑

1. **「样式没生效」要先问「跑的是哪个壳」**。`assetsRoot()` 优先发布产物
   `packages/cli/web/`，`pnpm build` 只刷 `apps/web/dist`。改了 CSS 之后
   **两个都要动**（`pnpm build` + `node scripts/assemble-package.mjs`），否则
   testid 齐全、文本断言全绿、只有样式是旧的。本档就是这条的第二次现形。
2. **「不是默认值」的断言要写默认值是什么**。`not.toBe(transparent)` +
   `not.toBe(row)` 看起来是两条，实际是「存在第三种颜色」这一条——任何颜色都能通过。
   要挡住 UA 默认值，就得量**它的性质**（继承、对比度），而不是「它不是某两个值」。
3. **`<mark>` 的 UA 默认值特别毒**：`background: yellow; color: black` 是高饱和、高对比的，
   在暗色主题上比项目自己的任何配色都显眼——于是「样式丢了」表现得不像样式丢了，
   像一个新设计。

## 7. 判据（写进 AGENTS.md）

- 改了 `ui/src/styles.css`：`pnpm build` **之后**还要 `node scripts/assemble-package.mjs`，
  再刷新页面。只跑前者，浏览器拿到的仍是旧 CSS。
- 给 `<mark>` / 任何带 UA 默认样式的元素写样式时，e2e 要断言**继承与对比度**，
  不要只断言「与邻居不同」。
