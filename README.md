# dsh-handoff-pack

[![CI](https://github.com/dingchenhui0618-arch/dsh-handoff-pack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dingchenhui0618-arch/dsh-handoff-pack/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

把一次交付打成**可以断网打开的单文件 HTML 交接页**：PRD、真实渲染截图（base64 内联）、设计 token、提交 hash。
每条证据都标来源与时间，**Mock/原型与真实素材分块呈现**，**未确认字段强制红标**。

> 用着还行的话，点个 ⭐ 就够了——插件市场的「搜插件」按 GitHub star 排序，star 是这个插件能被人翻到的唯一杠杆。

## 为什么要有它

收尾交付时，真正发给外部的人不是"状态面板"，是一份**能当附件发出去、对方断网也能打开**的东西。而现在这件事只能手拼：

- 工作台 / 评审类插件在会话里展示卡片和质量报告（生态里的 [`marsken88/dsh-studio`](https://github.com/marsken88/dsh-studio) 是角色化的研发生命周期看板，设计评审闸门拦未评审的开发）——**它们不产出可外发、离线可读、证据分层的静态页**。
- 已有的两个「回执」插件（同作者的 [`dsh-delivery-receipt`](https://github.com/dingchenhui0618-arch/dsh-delivery-receipt)、[`dsh-ship-receipt`](https://github.com/dingchenhui0618-arch/dsh-ship-receipt)）解决的是**工程交付状态**：分支与 commit、测试退出码、产物 sha256、推送前三步检查，按「已验证 / 仅本地 / 未验证」分区。它们不读 PRD、不抽 design token、不把截图内联进页面，也没有「真实渲染 vs 原型稿」这条轴。

这个插件做的是另一件事：**设计 / 产品交接**。它要回答的问题不是"测试过没过"，而是：

> 你发给我的这张图，是真的产品，还是你的概念稿？

那正是设计交付里最容易含混、也最容易让外部读者误读的地方。

## 三条硬规则

每一条证据由**可核对的事实**决定归属，不由措辞的自信程度决定：

| 区 | 判定 |
|---|---|
| **真实素材** | 文件确实读到 + 有 `source` + `at` 能解析到分钟。声明为 `render` 的**还必须有一行能重跑出这张图的 `command`** |
| **Mock / 原型** | 同样是可核对的素材，但声明的就是模拟稿 / 概念稿。**单独一块**，MOCK 标记，虚线卡片，整块带一条「不代表真实产品」的警示 |
| **未确认** | 缺文件、缺来源、缺时间、缺复现命令。**缺哪一条就写在页面上哪一条**，红标，绝不静默丢弃 |

**「真实渲染」必须带复现命令。** 没有命令的截图不算真实渲染——这不是排版偏好，是为了让"真实"不是一句措辞，而是一条读者能自己走一遍的路径。

**未确认字段强制红标。** 交付字段表里，作者没标 `confirmed`、或没有 `source`、或 `at` 解析不到分钟，整行红底 + 红左边线 + 「未确认」红标 + 缺少项写明。

还有一条刻意的诚实：**本页不鉴定像素真伪**。`kind` 是作者的声明，插件能核对的是文件是否存在、字节数、像素尺寸、sha256，以及渲染是否附带可重跑命令。页面上第 4 条规则原样写着这句话——它不会替你担保"这是真的"。

## 安装

```sh
dsh plugin --profile <你的 profile> add dsh-handoff-pack
```

也可以从 GitHub 直装：

```sh
dsh plugin --profile <你的 profile> add github:dingchenhui0618-arch/dsh-handoff-pack
```

装好后重启 DSH，对话视图里出现「交接页」Tab，agent 多一个 `handoff_pack` 工具。

> **一个实测出来的宿主限制**：这个插件向宿主声明了 `webServer` 与 `tools` 两个依赖，而 DSH 的加载器**只认数组形式的 `inject`**（`{ required, optional }` 会被它当成两个服务名，插件停在 "waiting for services: required, optional"），而且用 `ctx.get('webServer')` 软取在这个宿主里拿不到路由服务——实测面板会静默 404。所以纯 headless profile（没有 web 运行时）里这个插件不会激活。取舍写在这里，不藏在代码注释里。

## 写一份 `handoff.json`

放在项目根目录（或用工具的 `manifest` 参数指到别处）：

```json
{
  "title": "咖啡订阅小站 · 首屏交付",
  "subtitle": "首屏与订阅档位，含桌面与手机两版真实渲染",
  "project": "sample-store",
  "prd": "PRD.md",
  "commit": "auto",
  "tokens": ["tokens.css"],
  "evidence": [
    {
      "id": "home-desktop",
      "kind": "render",
      "title": "首屏（桌面 1280）",
      "file": "docs/home-desktop.png",
      "source": "playwright 1.59 / chromium headless",
      "command": "python scripts/shoot.py --file examples/sample-store/index.html --out docs/home-desktop.png --size 1280x800",
      "at": "2026-11-27T10:03:00+08:00",
      "viewport": "1280x800"
    },
    {
      "id": "wireframe",
      "kind": "mock",
      "title": "首屏概念稿（线框）",
      "file": "docs/mock-wireframe.png",
      "source": "手绘线框 HTML，经同一 playwright 截图",
      "at": "2026-11-25T20:11:00+08:00"
    }
  ],
  "fields": [
    {
      "label": "主色",
      "value": "#1f5c4d",
      "source": "tokens.css",
      "at": "2026-11-27T10:00:00+08:00",
      "confirmed": true
    },
    { "label": "品牌字体授权", "value": "待确认", "confirmed": false }
  ]
}
```

| 字段 | 说明 |
|---|---|
| `title` / `subtitle` / `project` | 页头。缺省标题是「未命名交付」 |
| `prd` | Markdown 路径（相对项目根），渲染成页面第一块 |
| `commit` | `"auto"` 取只读 git HEAD；写死 hash 则页头标「manifest 指定，未核验」 |
| `tokens` | CSS / JSON 设计 token 源文件（`.css` 取 `--custom-props`，`.json` 支持 W3C `{$value}` 形状） |
| `evidence[].kind` | `render`（真实渲染）/ `asset`（真实素材）/ `mock`（模拟稿）。别的值一律进未确认 |
| `evidence[].file` | 相对项目根；绝对路径、盘符、UNC、任何 `..` 段一律拒绝 |
| `evidence[].at` | 采集时间，至少要 `YYYY-MM-DDThh:mm` |
| `fields[]` | 交付字段表；`confirmed: true` + `source` + `at` 才不红 |

## 用

**工具**（agent 调用）：

```
handoff_pack(dir: "D:\\Projects\\my-thing")
```

**面板**：对话视图 →「交接页」→ 看四项计数（真实 / Mock / 未确认 / 未确认字段）→「生成交接页」→「打开交接页」。

**独立 CLI**（不装 DSH 也能用，先进 `node scripts/build.mjs`）：

```sh
node scripts/handoff.mjs --dir examples/sample-store
node scripts/handoff.mjs --dir examples/sample-store --out out/handoff.html
```

**HTTP**：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/dsh-handoff-pack/state` | 统计、最近一次、历史、清单路径 |
| GET | `/dsh-handoff-pack/view/<id>` | 交接页（`text/html`） |
| GET | `/dsh-handoff-pack/pack/<id>` | 同一份内容的 `pack.json` |
| POST | `/dsh-handoff-pack/generate` | body 只接受 `{"dir": "..."}`，且必须在 `roots` 白名单内 |

产物落在 `$DSH_HOME/handoff-pack/runs/<id>/`（`index.html` + `pack.json`）。**项目目录不会被写。**

## 页面

![交接页：页头与证据计数](docs/handoff-top.png)

页头给项目、生成时间、提交（短 hash + subject；脏工作区或「manifest 指定」的 hash 都会标注，后者写明**未核验**）、生成器版本；四格计数一眼看出这次交付里有多少真实素材、多少 Mock、多少未确认字段。

![交接页：真实素材块，每张卡带来源、时间、实测与复现命令](docs/handoff-real.png)

真实素材是白卡。每张卡给出：来源、采集时间、文件、实测像素尺寸与字节数、sha256 前 16 位、视口，以及（真实渲染的）复现命令。

![交接页：Mock 独立成块，带 MOCK 标记与警示](docs/handoff-mock.png)

Mock 是沙色整块 + 虚线卡 + MOCK 标记 + 一句「不代表真实产品」——两者之间有一道明确的墙，不会并排混读。

![交接页：未确认红边块与交付字段红标](docs/handoff-unconfirmed.png)

未确认块带红左边线；字段表里未确认的行整行红底，并把「作者未标记为已确认 / 没有来源 / 没有可解析的确认时间」逐条写出来。

页面是**零外链**的：没有 `<script>`、没有 `<link>`、没有网络字体、没有 `@import`，图片全部是 `data:` URI。所以它可以当附件发出去、断网打开、直接归档。构建脚本里有一条探针，渲染结果一旦出现 `<script>` / `<link>` / `@import` 就直接让 build 失败。

## 安全边界

完整版见 [SECURITY.md](SECURITY.md)。要点：

- 只读：不外联、不上传；git 只跑 `rev-parse` / `log` / `status` 四条只读命令（`execFileSync`，不过 shell）。
- **`handoff.json` 里的任何字段都不会被执行**，`command` 只是页面上的一行文字。
- 文本源与 HTML 全部过一遍脱敏（GitHub / OpenAI / Slack / AWS / 私钥块 / 内联 Bearer / 连接串凭据 / 赋值型口令），家目录归一成 `~`；行尾写 `handoff-pack:allow` 可豁免，**豁免行数会印在页面上**。
- 证据文件必须在项目目录内；超过 6 MB 不内联、总内联超 40 MB 后不再内联——两者都会变成「未确认」并写明原因，不是悄悄丢掉。
- HTTP 面比工具窄：请求体只认 `dir` 一个字段，且在 `roots` 白名单内，否则 403 且什么都还没读。

## 它不做什么

- **不鉴定真伪**：`kind` 是声明。把 mock 标成 render，它就会进真实素材块——插件在页面上明说了这一点，它不假装能查像素。
- **不验证命令真的能复现**：只要求命令存在。
- **不替你核实字段**：`confirmed` 是你说的，插件只要求你附来源与时间。
- **不是安全扫描器**：脱敏是正则，降低误发凭据的概率，不等于保证。
- **不联网**：不查远端仓库、不查 CI、不解析 CDN。

## 开发

```sh
node scripts/build.mjs   # 零依赖构建（不需要打包器），产出 lib/
node --test              # 66 个测试
```

`lib/` 是构建产物，改 `src/` 后必须重新 build；CI 会检查 `lib/` 与 `src/` 是否一致。

测试分五组：`model`（分区规则 / 脱敏 / 时间解析）、`tokens`（CSS 与 JSON token 提取）、`render`（零外链、Mock 隔离、红标、转义、Markdown）、`pipeline`（真实临时目录 + 真 git 仓库：路径穿越、超大文件、缺文件、git 失败不抛）、`host`（stub ctx 驱动真实 `apply()`：路由 403、404、卸载后注册全消失、webServer 缺失或注册失败时工具照常可用）。

## 示例交付

`examples/sample-store/` 是一份**真实可复现**的示例：一个咖啡订阅小站的首屏、它的 PRD、它的设计 token，以及用 playwright 真渲染出来的桌面 / 手机截图和一张手绘线框稿。

```sh
node scripts/build.mjs
node scripts/handoff.mjs --dir examples/sample-store
```

这份示例里**故意**留了两处红标（一条缺复现命令的截图、一个未确认字段），用来演示规则是怎么咬人的——不是漏写。

## 本仓库自身状态（诚实披露）

**已验证**（本机 2026-11-27 实测）：

- `node --test` **66 / 66 通过**（`model` / `tokens` / `render` / `pipeline` / `host` 五组）。
- `node scripts/build.mjs` 退出 0；构建里有一条探针，渲染结果一旦出现 `<script>` / `<link>` / `@import` 就直接让 build 失败。
- 示例交付用 CLI 真跑：**真实 3 · Mock / 原型 1 · 未确认 1 · 字段 1/6**，页面 5 张图全部 `data:` 内联，零外链。
- **在真实 DSH 宿主里加载过**：装进一个隔离的临时 profile（独立 `$DSH_HOME`，**没有碰**用户正在用的 desktop profile），宿主把 `handoff_pack` 工具与 `/dsh-handoff-pack` 路由都挂上了；`GET /state` 返回 200，`POST /generate` 返回 200（`{"real":3,"mock":1,"unconfirmed":1,"inlineBytes":1019426}`），`GET /view/<id>` 返回页面、标题正确、5 张图均为 `data:` URI。
- 上面 `docs/handoff-*.png` 是**真实渲染截图**：CLI 生成页面后用 chromium 以 1280 宽、DPR 2 整页渲染再按区块裁切。

**未验证**（写出来而不是糊过去）：

- **面板在真实浏览器里的样子没截到。** 隔离 profile 里没有模型凭据，空会话不渲染 `conversation.view` 的标签栏，所以点不到「交接页」Tab。面板的渲染逻辑用假 React 跑过（空状态文案、四项计数、点击只 POST `{"dir"}`、卸载后 style 与 slot 都撤回），host 半区则如上在真实宿主里跑通。真机面板截图要等一个已登录、有模型的 profile。
- 没在 Linux / macOS 上跑过。CI 配了 ubuntu + windows × node 22/24，**首次推送后以 CI 结果为准**。
- 页面里的提交 hash 是生成那一刻的 HEAD（截图是快照）；仓库后续提交不会回写进已生成的页面。

## 参考与差异

- **工程骨架**照抄同作者的 [`dsh-warden`](https://github.com/dingchenhui0618-arch/dsh-warden)：零依赖构建、`cordis.patch.yml`、host/client 双半区、README 与测试结构。这是明确授权的骨架复用。
- **证据分区的思路**参考了同作者的 [`dsh-delivery-receipt`](https://github.com/dingchenhui0618-arch/dsh-delivery-receipt)（三区：已验证 / 仅本地 / 未验证）。**差异**：那个插件分区依据是「证据强度」且面向工程状态；本插件的分界线是「真实 vs 模拟」，消费场景是发给外部的设计交接页，并且**把截图真的内联进单文件**。
- 方向证据 [`marsken88/dsh-studio`](https://github.com/marsken88/dsh-studio) 只读了它的仓库简介（角色化多智能体研发看板），用来说明生态现状；**没有读它的实现代码，没有 fork，没有搬运**。
- `dsh-ship-receipt` 的「无证据就丢正文」启发了一条实践：本插件对缺失项的处理同样是**不补话**，只写缺什么。

## License

MIT
