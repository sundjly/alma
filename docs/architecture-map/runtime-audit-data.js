// Alma 项目架构地图 — 「运行实证」专项数据（原 5 项「未确认项」的核实结论）
// 分离说明：本文件只放数据（结论、统计数字、矩阵、流程节点、代码引用），不含任何渲染逻辑。
// 渲染逻辑在 audit-view.js；引用审计规则与原图一致（path + line + label，全部经过真实行内容校验）。
//
// 数据三来源（2026-12-31 17:48–18:30 Asia/Kuala_Lumpur 采集）：
// A. 生产运行态实测：本机正在运行的官方 daemon（0.4.3226，PID 72204，监听 23001）+ 8 天 daemon.log（2026-12-23 11:54 至 12-31 18:2x，30.3MB）+ 只读查询 SQLite（chat_threads.db）。
// B. 隔离沙箱对照实验：在 /tmp 临时 HOME + 临时 DB + 独立端口（24101–24211）启动当前仓库源码编译的 alma-server（GOPROXY=off go build）+ 仓库已构建 bin/server.mjs，使用内置确定性 mock LLM 精确触发指定工具，用「Bash 内 echo PARENT=$(ps -o comm= -p $PPID)」自报父进程方式铁证命令执行者，用 /api/server/node-wakes 与 [GoIdle] 日志统计唤醒。实验全程不碰 23001 与生产数据，跑完即销毁沙箱。
// C. 当前仓库源码逐行核对（commit 6cfdd3ed5，Go 二进制 0.4.3226 行为经沙箱实测一致）。

window.RUNTIME_AUDIT = {
  meta: {
    collectedAt: '2026-12-31 18:30 Asia/Kuala_Lumpur',
    prodDaemonVersion: '0.4.3226',
    prodPid: 72204,
    prodNodePid: 72210,
    prodLarkCliPid: 72416,
    prodBootAt: '2026-12-31 17:43:05',
    logWindowDays: 8,
    logBoots: 80,
    codeGoFiles: 2137,
    codeGoLines: 676717,
    codeNodeFiles: 1733,
    codeNodeLines: 464172,
    note: '「未确认项」已全部完成运行时核实：其中 4 条原报告问题 + 1 条原页面补充项（纯 Node 开发态 vs Go 前门占比）。结论分为「本机实测结论」「跨环境通用规则」与「仅特定条件下未实测的边角」三类，并在每处标明证据等级。'
  },

  // 顶部 KPI 卡片（全部为可直接复核的实测数字）
  kpis: [
    { value: '1194', unit: '条路由', label: 'Go 前门实际接管', sub: '本机启动日志 Go routes: 1194', tone: 'go', refIdx: { topic: 'mode', idx: 0 } },
    { value: '275', unit: '个 turn', label: '生产 8 天在 Go 流式执行', sub: 'daemon.log 去重统计（streams in Go / finished）', tone: 'go', refIdx: { topic: 'tools', idx: 0 } },
    { value: '1', unit: '次', label: '生产 /turn/tool 回退次数', sub: '8 天 30.3MB 日志全量扫描（另有 /turn/bash 14,193 次，仅做流式/审批转发）', tone: 'go', refIdx: { topic: 'tools', idx: 1 } },
    { value: '0', unit: '次', label: '生产 Idle Driver 纯冷启动接管', sub: 'Node-less turn（零插件冷启动路径）本机 8 天命中 0 次，80/80 次启动插件即唤醒 Node', tone: 'warn', refIdx: { topic: 'idle', idx: 0 } },
    { value: '80/80', unit: '次启动', label: '插件导致 Node 开机即起', sub: '原因全部为 boot: plugins enabled (hooks, tools)', tone: 'warn', refIdx: { topic: 'idle', idx: 2 } },
    { value: '6/6', unit: '场景', label: '无插件时纯 Go 跑完一轮', sub: '沙箱实测纯文本 + Read + Bash + Write + Grep 全部 0 次唤醒 Node', tone: 'go', refIdx: { topic: 'idle', idx: 3 } }
  ],

  // 全局代码体量概览（横向堆叠条形图）
  codeScale: {
    unit: '万行（非测试源码）',
    rows: [
      { name: 'Go 后端（server-go 非第三方、非 contract）', files: 2137, lines: 676717, wan: 67.7, color: 'var(--chart-go, #2f81f7)' },
      { name: 'Node 后端（electron/ 后端 TS，已不含 Electron 壳 UI）', files: 1733, lines: 464172, wan: 46.4, color: 'var(--chart-node, #3fb950)' }
    ],
    goPkgs: [
      { name: 'herdr', lines: 82395, files: 210 },
      { name: 'turns（Turn 循环与 Native 工具）', lines: 57464, files: 174 },
      { name: 'server（HTTP/WS 组装与门控）', lines: 43890, files: 233 },
      { name: 'herdrtranscript', lines: 26282, files: 66 },
      { name: 'threadshttp', lines: 23102, files: 85 },
      { name: 'workspaces', lines: 14853, files: 46 },
      { name: 'activity', lines: 14054, files: 42 },
      { name: 'telegrambridge', lines: 13334, files: 33 },
      { name: 'providers', lines: 11872, files: 40 },
      { name: 'bots', lines: 10065, files: 14 },
      { name: 'board', lines: 9496, files: 15 }
    ]
  },

  // 沙箱实验原始汇总（6 组对照，全部真实跑通 generation_completed）
  experiments: [
    {
      id: 'exp-none',
      name: 'E1 · 零插件 + Lazy Node 默认',
      env: '启动前无插件目录文件；ALMA_GO_LAZY_NODE=1（默认）',
      bootNode: 'Node 未启动（[GoLazy] Node not started: serving in Go alone）',
      bootWakes: 0,
      goIdleTurns: '6/6（纯文本 1 + 5 次工具 turn 均 Node-less）',
      nodeToolHttp: '0 次 /turn/tool',
      tools: {
        plain: { where: 'Go', wakesDelta: 0, evidence: '[GoIdle] Node-less turn；完成且无唤醒' },
        Read: { where: 'Go', wakesDelta: 0, evidence: '输出 MARKER_CONTENT_778899；父进程无 node' },
        Bash: { where: 'Go', wakesDelta: 0, evidence: 'echo 自报父进程 = /tmp/.../bin/alma-server（Go）' },
        Write: { where: 'Go', wakesDelta: 0, evidence: 'created-by-tool.txt 成功落盘 20 字节' },
        Grep: { where: 'Go', wakesDelta: 0, evidence: 'engine=ripgrep 找到文件，0 次唤醒 Node' },
        run_script: { where: '回退 Node（因缺 Bun）', wakesDelta: 1, evidence: '沙箱未指定 Bun 路径 → Bun runtime not found，唤醒 Node 1 次并走 /turn/tool' },
        pluginTool: { where: '不适用', wakesDelta: 0, evidence: '该组未装插件' }
      }
    },
    {
      id: 'exp-msghook',
      name: 'E2 · 预置纯消息 hook 插件（近似 prompt-enhancer）',
      env: '插件注册 chat.message.willSend（onStartup 激活）；ALMA_GO_LAZY_NODE=1',
      bootNode: '开机即唤醒 Node：wake boot: plugins enabled (not reported)',
      bootWakes: 1,
      goIdleTurns: '入口改由 Awake Driver / Node prepare（不再走纯 Idle 冷启动）',
      nodeToolHttp: '1 次 /turn/tool（仅 run_script 缺 Bun 那一次）',
      tools: {
        plain: { where: 'Go 流式 / 入口准备交 Node', wakesDelta: 0, evidence: 'Node 已被插件唤醒，不新增唤醒；内置工具 native 标签保留' },
        Read: { where: 'Go', wakesDelta: 0, evidence: '正确读出 MARKER_CONTENT_778899，无 /turn/tool 请求' },
        Bash: { where: 'Go', wakesDelta: 0, evidence: 'echo 自报父进程 = .../bin/alma-server（Go 本地执行）' },
        Write: { where: 'Go', wakesDelta: 0, evidence: '文件成功写入，无 /turn/tool 请求' },
        Grep: { where: 'Go', wakesDelta: 0, evidence: 'ripgrep 返回结果，无 /turn/tool 请求' },
        run_script: { where: '回退 Node（因缺 Bun）', wakesDelta: 0, evidence: 'Node 已被插件拉起，HTTP 日志出现 1 次 /turn/tool（Bun not found）' },
        pluginTool: { where: '不适用', wakesDelta: 0, evidence: '该插件未提供工具' }
      }
    },
    {
      id: 'exp-msgtool',
      name: 'E3 · 预置消息 hook + 插件工具（近似 nowledge-mem）',
      env: '插件含 tools:register（注册 echo 工具）+ chat.message.willSend',
      bootNode: '开机即唤醒 Node：wake boot: plugins enabled (not reported)',
      bootWakes: 1,
      goIdleTurns: '由 Awake Driver / Node prepare 接管入口',
      nodeToolHttp: '2 次 /turn/tool（1 次插件工具 echo + 1 次 run_script 缺 Bun）',
      tools: {
        plain: { where: 'Go 流式 / 入口准备交 Node', wakesDelta: 0, evidence: '内置工具仍打 native 标签' },
        Read: { where: 'Go', wakesDelta: 0, evidence: 'Go 本地读取，无 /turn/tool' },
        Bash: { where: 'Go', wakesDelta: 0, evidence: '自报父进程 = .../bin/alma-server（Go）' },
        Write: { where: 'Go', wakesDelta: 0, evidence: 'Go 本地写入，无 /turn/tool' },
        Grep: { where: 'Go', wakesDelta: 0, evidence: '无 /turn/tool 请求' },
        run_script: { where: '回退 Node（因缺 Bun）', wakesDelta: 0, evidence: 'HTTP 1 次 /turn/tool，Bun runtime not found' },
        pluginTool: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: '插件工具 plugin--iso-msgtool--echo 走 /turn/tool，返回 {"echoed":"hi"}' }
      }
    },
    {
      id: 'exp-toolhook',
      name: 'E4 · 预置工具 hook（tool.willExecute）插件',
      env: '插件注册 tool.willExecute hook（会改写/拦截任意工具入参）',
      bootNode: '开机即唤醒 Node：wake boot: plugins enabled (not reported)',
      bootWakes: 1,
      goIdleTurns: '入口交 Node（plugins may take part）',
      nodeToolHttp: '6 次 /turn/tool（6 个工具调用全部在 Node 执行）',
      tools: {
        plain: { where: 'Node 处理工具包装（turn 循环视 provider 定）', wakesDelta: 0, evidence: 'goTurnToolsAllowed 返回 false，Native 标签不给' },
        Read: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: 'HTTP /turn/tool 第 1 次' },
        Bash: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: 'echo 自报父进程变为 .../fnm/.../bin/node（Node 子进程）' },
        Write: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: 'HTTP /turn/tool' },
        Grep: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: 'HTTP /turn/tool' },
        run_script: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: 'HTTP /turn/tool，未进 Go 沙箱' },
        pluginTool: { where: 'Node（/turn/tool）', wakesDelta: 0, evidence: 'HTTP /turn/tool，返回 {"echoed":"hi"}' }
      }
    },
    {
      id: 'exp-bun',
      name: 'E5 · 零插件 + 指定真实 Bun（ALMA_TEST_BUN_PATH）',
      env: 'E1 基础上指定官方 App 内置 bun 二进制路径（模拟正式 App 打包态）',
      bootNode: 'Node 全程未启动（[GoLazy] Node not started）',
      bootWakes: 0,
      goIdleTurns: '6/6 全部 Node-less',
      nodeToolHttp: '0 次 /turn/tool（连 run_script 也没回退）',
      tools: {
        plain: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        Read: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        Bash: { where: 'Go', wakesDelta: 0, evidence: '父进程 = alma-server（Go）' },
        Write: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        Grep: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        run_script: { where: 'Go（Bun 沙箱）', wakesDelta: 0, evidence: '真实启动 Bun v1.3.14 在 Go 侧沙箱执行，返回 stdout/stderr 给模型，Node 保持未启动（测试脚本含 return 语句语法错，Bun 真实报 SyntaxError 证明进程真跑了）' },
        pluginTool: { where: '不适用', wakesDelta: 0, evidence: '—' }
      }
    },
    {
      id: 'exp-eager',
      name: 'E6 · 零插件 + ALMA_GO_LAZY_NODE=0（Node 提前常驻）',
      env: 'ALMA_GO_LAZY_NODE=0，Node 在启动阶段先拉起（Node server started pid ...）',
      bootNode: 'Node 启动阶段拉起，但 Go 的 Awake Driver（G236）照样接管 plain 消息',
      bootWakes: 0,
      goIdleTurns: '6/6 走 idleRun 组装 Node-less turn（awakeStarted 分支，不经 Node prepare）',
      nodeToolHttp: '0 次 /turn/tool',
      tools: {
        plain: { where: 'Go', wakesDelta: 0, evidence: 'Node 已起但未参与 prepare，turn 由 Go 直接组装运行' },
        Read: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        Bash: { where: 'Go', wakesDelta: 0, evidence: '父进程 = alma-server（Go）' },
        Write: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        Grep: { where: 'Go', wakesDelta: 0, evidence: '0 唤醒完成' },
        run_script: { where: 'Node（缺 Bun 回退，Node 已在跑无需新唤醒）', wakesDelta: 0, evidence: '日志出现 1 次 /__alma_go/turn/tool' },
        pluginTool: { where: '不适用', wakesDelta: 0, evidence: '—' }
      }
    }
  ],

  topics: [
    // =========================================================================
    // 专题 1（原 unknowns[0]）：纯 Node 开发态 vs Go 前门模式占比
    // =========================================================================
    {
      id: 'mode',
      shortTitle: '纯 Node vs Go 前门占比',
      badge: '本机已实测',
      badgeType: 'fact',
      title: '纯 Node 开发模式 vs Go 前门模式的实际占比',
      verdict: '本机当前 23001 端口 100% 由 Go 前门占用，没有任何纯 Node 后端实例在监听。通用规则上：官方 App 与后台 daemon 默认走 Go 前门；只有「仓库内直接 node bin/server.mjs / pnpm serve」或「dev 桌面 go run . 在本地找到 bin/server.mjs」时才默认走纯 Node。',
      verdictConfidence: 'fact',
      why: '原报告只从静态代码看到了两条启动分支，无法确定用户日常机器上 23001 端口跑的是哪一种，以及 go run . 开发时到底会不会走 Go 前门。通过 lsof 端口监听核查 + 进程树 + sidecar_launch.go 的 Resolve() 逐行核对，这两条边界已完全明确。',
      // 图 1：启动路径判定树（SVG）
      diagram: {
        type: 'flow',
        title: '图 1 · 后端启动归属决策树（谁监听 23001？）',
        subtitle: '点击节点可在下方查看对应源码定位；绿 = Go 前门，橙 = 纯 Node 直跑',
        width: 1060, height: 430,
        nodes: [
          { id: 'm-start', x: 390, y: 16, w: 280, h: 46, label: '如何启动 Alma 后端？', sub: '入口选择', kind: 'decision' },
          { id: 'm-app', x: 30, y: 118, w: 300, h: 62, label: '官方 App / 后台 daemon / pnpm dev', sub: 'desktop-native sidecar.Resolve()', kind: 'normal', ref: { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 92, label: 'Resolve()：启动后端优先级判定' } },
          { id: 'm-pnpm', x: 380, y: 118, w: 300, h: 62, label: '仓库执行 pnpm serve', sub: 'package.json "serve": "node bin/server.mjs"', kind: 'warn', ref: { path: 'package.json', line: 23, label: '"serve": "node bin/server.mjs"（纯 Node，不经 Go）' } },
          { id: 'm-alma', x: 730, y: 118, w: 300, h: 62, label: '直接运行安装包 go/alma-server', sub: 'serve --daemon --port 23001', kind: 'go', ref: { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 150, label: 'bundle (Go)：goServer=true 直接运行 go/alma-server' } },
          { id: 'm-env', x: 30, y: 244, w: 300, h: 64, label: '设了 ALMA_SERVER_CMD 或 ALMA_GO_SERVER=0？', sub: '环境变量覆盖（line 93 / line 145）', kind: 'decision', ref: { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 93, label: 'ALMA_SERVER_CMD 优先直接执行自定义命令' } },
          { id: 'm-bundle', x: 380, y: 244, w: 300, h: 64, label: '能否找到 bundle 与 go/alma-server？', sub: 'resolveBundle(dir) → GoServerPath(dir)', kind: 'decision', ref: { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 144, label: 'goServer := GoServerPath(dir)，goOff := ALMA_GO_SERVER==0' } },
          { id: 'm-dev', x: 730, y: 244, w: 300, h: 64, label: '仓库内 go run .（非 bundle 开发态）', sub: '向上查找 <repo>/bin/server.mjs', kind: 'warn', ref: { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 114, label: '找到 bin/server.mjs → node 直接启动（纯 Node）' } },
          { id: 'm-out-go', x: 60, y: 362, w: 430, h: 52, label: 'Go 前门监听公开端口（23001）', sub: '接管 1194 路由 + Go Hub；未迁移部分反代给私有端口 Node 子进程', kind: 'go' },
          { id: 'm-out-node', x: 570, y: 362, w: 430, h: 52, label: '纯 Node 监听端口（无 Go 前门）', sub: '除非本机 23001 已有 daemon 被 Attach 附着，否则路由全在 Node', kind: 'warn' }
        ],
        edges: [
          { from: 'm-start', to: 'm-app', label: '默认桌面' },
          { from: 'm-start', to: 'm-pnpm', label: '脚本起服务' },
          { from: 'm-start', to: 'm-alma', label: 'CLI/daemon' },
          { from: 'm-app', to: 'm-env', label: '' },
          { from: 'm-env', to: 'm-bundle', label: '未设覆盖' },
          { from: 'm-env', to: 'm-out-node', label: '设了 → 用指定命令', curve: true },
          { from: 'm-bundle', to: 'm-out-go', label: '找得到且未关 Go' },
          { from: 'm-bundle', to: 'm-dev', label: '仓库开发无 bundle' },
          { from: 'm-pnpm', to: 'm-out-node', label: '' },
          { from: 'm-alma', to: 'm-out-go', label: '默认 Go' },
          { from: 'm-dev', to: 'm-out-node', label: '直接 node' }
        ]
      },
      // 图 2：本机真实进程树（SVG 横向树）
      processTree: {
        title: '图 2 · 本机 17:43 实时进程树（lsof + ps 实测，不是示意图）',
        root: { label: 'Go alma-server（PID 72204，官方 App 后台 daemon，0.4.3226）', sub: '监听 127.0.0.1:23001（公开）与 *:23019；启动 1 秒内拉起下列全部子进程', tone: 'go' },
        children: [
          { label: 'Node 后端子进程（PID 72210）', sub: 'runtime/alma-server …/lib/server.mjs serve · 监听私有端口 127.0.0.1:50838', tone: 'node', note: '被 Go 反代未迁移路由与部分 /ws/threads；因为插件在 Go 看来参与 turn，启动后 1 秒就被拉起' },
          { label: 'lark-cli 事件监听（PID 72416 → _bus 72484）', sub: 'lark-cli --profile alma-lark event consume im.message.receive_v1 --as bot --quiet', tone: 'go', note: '由 Go 的 feishubridge 直接 exec.Command 拉起（PPID=72204），证明飞书传输层在 Go' },
          { label: 'Activity / Computer Use / MCP 子进程', sub: 'alma-input-monitor（72208）、alma-browser-tab（72816）、AlmaComputerUse daemon（72445）、alma-computer-use-mcp（72433）', tone: 'go', note: '全部由 Go daemon（PPID=72204）直接管理' }
        ],
        external: [
          { label: 'herdr-core serve（PID 3389）', sub: '独立守护进程（PPID=1，2026-12-21 起常驻），socket 在 ~/.local/state/herdr-core/...，Go 通过 RPC 调用', tone: 'ext' }
        ]
      },
      table: {
        title: '表 1 · 各启动方式下「Go 前门 vs 纯 Node」对照表',
        headers: ['启动方式', '默认监听者', 'Go 前门路由', 'Node 子进程角色', '本机是否实测命中'],
        rows: [
          ['官方 Alma.app 正常启动 / 开机自启 daemon', 'Go go/alma-server', '1194 条（日志实测）', '子进程，按需反代与桥接', '是（当前 23001 就是它）'],
          ['alma-server serve --daemon（官方包内二进制）', 'Go go/alma-server', '1194 条', '子进程（本例 1 秒内即被插件拉起）', '是（PID 72204 命令行即 --daemon）'],
          ['pnpm serve（node bin/server.mjs）', '纯 Node', '0 条（不启动 Go 进程）', '它本身就是 Node 主进程', '本机当前未运行（lsof 核实）'],
          ['pnpm dev（cd desktop-native && go run .）', '通常纯 Node（见下方注意）', '取决于 23001 是否已被占用', '若 23001 已有 daemon：客户端直接附着（Attach）到 Go daemon', '需注意：sidecar.Resolve 在仓库里优先命中 bin/server.mjs'],
          ['ALMA_GO_SERVER=0 打包态启动', '纯 Node', '0 条', '纯 Node 主进程', '开关存在（sidecar_launch.go:145-146），本机未启用'],
          ['ALMA_SERVER_CMD="..." 自定义命令', '由该命令决定', '由该命令决定', '由该命令决定', '本机环境变量未设置（ps eww 核实）']
        ]
      },
      caveats: [
        '开发态高频踩坑点：在仓库里执行 `pnpm dev`（`go run .`）时，因为仓库根存在 `bin/server.mjs`，sidecar.Resolve() 在非 bundle 分支会直接返回 `node bin/server.mjs`（line 114），默认不走 Go 前门——但如果 23001 已经被后台 daemon 占用且健康，桌面 StartWith 的 Attach 逻辑会直接附着到已有的 Go daemon。所以「开发时后端是不是 Go」取决于当时 23001 是谁在听，一行 `lsof -nP -iTCP:23001 -sTCP:LISTEN` 即可确认。',
        '全局范围声明：只能实测「本机这台机器」，无法替其他开发者机器统计占比；上面的判定树是所有环境通用的确定规则。'
      ],
      refs: [
        { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 93, label: 'Resolve()：ALMA_SERVER_CMD 最优先' },
        { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 114, label: '开发目录回退 node bin/server.mjs（纯 Node）' },
        { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 150, label: '打包 bundle 优先启动 go/alma-server' },
        { path: 'package.json', line: 18, label: '"dev": "cd desktop-native && go run ."' },
        { path: 'package.json', line: 23, label: '"serve": "node bin/server.mjs"' },
        { path: 'server-go/internal/server/noderoutes.go', line: 49, label: 'var nodeRoutesJSON []byte（嵌入 noderoutes.json 静态路由表）' }
      ]
    },

    // =========================================================================
    // 专题 2（原 unknowns[1]）：单次工具调用到底在 Go 本地还是回退 Node
    // =========================================================================
    {
      id: 'tools',
      shortTitle: '工具在 Go 还是 Node',
      badge: '生产+实验双实证',
      badgeType: 'fact',
      title: '单次工具调用到底在 Go 本地跑了还是回退到了 Node',
      verdict: '在本机当前插件配置下，内置工具（Read/Bash/Write/Grep 等）几乎全部在 Go 本地执行：8 天里 275 个 turn 在 Go 流式运行，模型工具回退接口 /turn/tool 只被调用了 1 次。真正会把内置工具踢回 Node 的不是「装插件」，而是「插件注册了工具 hook（tool.willExecute / didExecute / onError）或 hooks.json 工具钩子」——你本机的两个插件都只挂了消息 hook，没挂工具 hook。',
      verdictConfidence: 'fact',
      why: '原报告担心 execNative 前置条件多（插件 hook、personal gate、远端 workspace、Bun 沙箱等），静态代码看不出每次调用走哪条分支，并以为 noteNodeWhy 只是打日志。实际核对代码与实测发现：noteNodeWhy 的文本不会直接写进 daemon.log，而是拼进「唤醒 Node 的 wake reason」（takeNodeWhy）；Node 醒着时不产生 wake 日志，所以要看工具去向必须结合 HTTP 内部桥接计数、沙箱隔离对照实验和工具输出特征，不能光靠 grep noteNodeWhy。',
      // 图 1：单次工具调用的三级分流泳道图（SVG）
      diagram: {
        type: 'flow',
        title: '图 1 · 单次工具调用的三级分流判定链（runner.go → execNative → execInNode）',
        subtitle: '对应 server-go/internal/turns/runner.go 的 tool.Execute 闭包（每执行一次工具走一次这张图）',
        width: 1080, height: 480,
        nodes: [
          { id: 't-in', x: 390, y: 14, w: 300, h: 46, label: '模型发起一次工具调用', sub: 'tool.Execute(input, opts) 被触发', kind: 'normal' },
          { id: 't-mcp', x: 40, y: 108, w: 300, h: 66, label: '① def.MCP != nil（是 MCP 工具）？', sub: '尝试 execMCP 直连', kind: 'decision', ref: { path: 'server-go/internal/turns/runner.go', line: 3227, label: 'if def.MCP != nil { if out, handled, err := t.execMCP(...) }' } },
          { id: 't-mcp-go', x: 40, y: 214, w: 300, h: 56, label: 'MCP 直连成功 → Go 内直接执行', sub: 't.callMCPTool 连接 MCP Server（不经 Node）', kind: 'go', ref: { path: 'server-go/internal/turns/mcp.go', line: 107, label: 't.callMCPTool(...)：Go 直连 MCP 工具' } },
          { id: 't-tag', x: 390, y: 108, w: 300, h: 66, label: '② def.Native == nil（未打 native 标签）？', sub: 'noteNodeWhy("not tagged native")', kind: 'warn', ref: { path: 'server-go/internal/turns/runner.go', line: 3234, label: 'def.Native == nil → noteNodeWhy("not tagged native")' } },
          { id: 't-pgate', x: 740, y: 108, w: 300, h: 66, label: '③ personalKeepsInNode 为真？', sub: '仅 Personal 主线程/后台 turn 的 Task 与部分 run_script', kind: 'decision', ref: { path: 'server-go/internal/turns/personalgate.go', line: 106, label: 'personalKeepsInNode() 判定' } },
          { id: 't-exec', x: 390, y: 214, w: 300, h: 56, label: '进入 execNative(def, input, opts)', sub: '逐项检查 native.go 的就绪与分支门控', kind: 'normal', ref: { path: 'server-go/internal/turns/native.go', line: 80, label: 'execNative：NativeTools 配置与门控入口' } },
          { id: 't-exec-ok', x: 40, y: 340, w: 300, h: 62, label: 'handled = true：Go 本地执行完成', sub: 'Read/Write/Edit/Grep/Glob/Bash 子进程/Widget 等', kind: 'go' },
          { id: 't-fb', x: 390, y: 340, w: 300, h: 62, label: 'handled = false 或执行中 fallbackBecause', sub: 'noteNodeWhy 记录首个原因（first note wins）', kind: 'warn', ref: { path: 'server-go/internal/turns/g415_nodewhy.go', line: 50, label: 'noteNodeWhy：按 toolCallID 记录回退原因' } },
          { id: 't-node', x: 740, y: 340, w: 300, h: 62, label: 'execInNode → POST /__alma_go/turn/tool', sub: '若 Node 未起且属 Node-less turn，先 Demand 唤醒 Node（带 why）', kind: 'node', ref: { path: 'server-go/internal/turns/localbridge.go', line: 262, label: 'localBridge.TurnTool：在 Node tool shell 上执行' } }
        ],
        edges: [
          { from: 't-in', to: 't-mcp', label: '' },
          { from: 't-mcp', to: 't-mcp-go', label: 'MCP 且直连允许' },
          { from: 't-mcp', to: 't-tag', label: '非 MCP 或直连不可用' },
          { from: 't-tag', to: 't-pgate', label: '已打标签' },
          { from: 't-pgate', to: 't-exec', label: '否（普通会话）' },
          { from: 't-pgate', to: 't-node', label: '是 → personal gate' },
          { from: 't-tag', to: 't-node', label: '未打标签 → 直回 Node', curve: true },
          { from: 't-exec', to: 't-exec-ok', label: '通过所有 native 检查' },
          { from: 't-exec', to: 't-fb', label: '未就绪/需 Node 能力' },
          { from: 't-fb', to: 't-node', label: '' },
          { from: 't-node', to: 't-exec-ok', label: '返回结果给 turn（虚线回流）', dashed: true }
        ]
      },

      // 图 2：生产 8 天日志硬指标条形图 + 本机历史工具白名单统计
      bars: {
        title: '图 2 · 本机生产环境 8 天实测（daemon.log 30.3MB 全量扫描）',
        subtitle: '为什么 275 个 Go turn 却几乎零 /turn/tool？因为 99.88% 的历史工具调用都在 Native 白名单内，且你的插件只挂了消息 hook、没挂工具 hook',
        items: [
          { label: 'Bash 相关内部桥接 /turn/bash（gate/stream/part/end，不执行 shell）', value: 14193, max: 15000, display: '14,193 次', color: '#3fb950', explain: '命令在 Go 本地跑，Node 只负责把 stdout/stderr 流转发给 UI、或在 Go 的 bashGate 未接管时做审批（go-turn-bridge.ts:1911 只处理这 4 个 op）' },
          { label: '真正在 Node 里执行工具的 /turn/tool 回退', value: 1, max: 15000, display: '仅 1 次', color: '#f0883e', explain: 'Go↔Node 的 nodebridge.TurnTool 底层走 HTTP POST /__alma_go/turn/tool，Node 的全局请求日志中间件（server.ts:6176）对每一条都会打印，无过滤' },
          { label: '后台子任务 /turn/task 调用', value: 7, max: 15000, display: '7 次', color: '#a371f7', explain: 'Task 子代理任务记录操作（7 次），同样远少于本地工具次数' },
          { label: '工具结果压缩回退 /turn/compact', value: 8, max: 15000, display: '8 次', color: '#a371f7', explain: '上下文超限压缩回 Node 的次数' },
          { label: '在 Go 中完成流式运行的 turn（去重 turnID）', value: 275, max: 300, display: '275 个 turn', color: '#58a6ff', explain: '占 8 天 Go 日志中 turn 的绝大多数；251 个完整结算在 Go（turn end settled in Go）' },
          { label: 'Node 子进程承担的飞书 API 操作回调 /__alma_go/feishu', value: 34, max: 300, display: '34 次', color: '#d29922', explain: '这是 feishu.Service.op（消息卡片/群信息查询等）回调 Node，不是工具执行' }
        ],
        toolStats: {
          title: '本机 SQLite 全库 16,503 个工具调用 part 的「能力白名单覆盖」统计（注意：白名单覆盖 ≠ 每次实际在 Go，实际去向还取决于工具 hook 与门控）',
          total: 16503,
          inNativeWhitelist: 16484,
          outsideWhitelist: 19,
          top: [
            { name: 'Bash', count: 13865 },
            { name: 'Read', count: 1121 },
            { name: 'Edit', count: 398 },
            { name: 'Write', count: 379 },
            { name: 'Skill', count: 183 },
            { name: 'BashOutput', count: 176 },
            { name: 'ChromeRelay* / Browser* / 其他', count: 381 }
          ]
        }
      },

      // 图 3：本机插件为何「入口在 Node、工具却在 Go」证据链流程图
      pluginChain: {
        title: '图 3 · 为什么你本机「turn 入口在 Node 准备，但工具却在 Go 执行」？（关键：两种 hook 门控不是同一套！）',
        subtitle: '这解释了 daemon.log 里看似矛盾的两行：[GoTurn] entry stays in Node (plugins may take part)（265 次）与 /turn/tool 只有 1 次',
        steps: [
          { stage: '① 插件实况', box: 'nowledge-mem（已启用，挂 chat.message.willSend / didReceive + 13 个插件工具）\nprompt-enhancer（已启用，挂 chat.message.willSend + 1 个命令）\n→ 两者都没有注册 tool.willExecute / didExecute / onError！', tone: 'info', refs: [
            { path: 'server-go/internal/plugins/pluginset.go', line: 155, label: '非 dormant 插件令 out.Hooks = true（有 tools.register 同时令 Tools = true）' }
          ] },
          { stage: '② Go 门控读取 go-plugin-live.json', box: '本机 ~/Library/Application Support/alma/go-plugin-live.json 记录：\n· nowledge-mem live = ["events.on", "tools.register"]\n· prompt-enhancer live = ["events.on"]\ndormantEntry 判定二者均非 dormant → set.Hooks = true', tone: 'warn', refs: [
            { path: 'server-go/internal/plugins/live.go', line: 216, label: 'dormantEntry：依据 Node 上次上报的 live 活动判断插件是否休眠' }
          ] },
          { stage: '③ 影响 A：Node 开机必醒 + turn 入口交 Node', box: '· pluginsIdle = false（NodeFree 要求 !Hooks）→ boot: plugins enabled 唤醒 Node（8 天 80/80 次启动全中）\n· entryClaimWhy 命中 case *in.plugins → 返回 "plugins may take part"\n→ 用户消息行与 prepareTurn（组装 system prompt / 上下文 / 消息 hook 执行）在 Node 做', tone: 'warn', refs: [
            { path: 'server-go/internal/threads/entry.go', line: 258, label: 'entryClaimWhy：case *in.plugins → return "plugins may take part"' },
            { path: 'server-go/internal/plugins/pluginset.go', line: 64, label: 'NodeFree()：Known && !Hooks 才不要求 Node 参与' }
          ] },
          { stage: '④ 影响 B：但工具 native 标签照样打上！', box: 'Node prepareTurn 调 host.nativeTools → goTurnToolsAllowed：\n· pluginToolHooks() 只查 tool.willExecute / tool.didExecute / tool.onError 三个 hook\n· 你本机这两个 hook 列表均为空（无人监听）→ pluginToolHooks() = false\n· getPersonalAgent().gatesInGoTurns = true（personal/goBridge.ts:75）→ goTurnToolsAllowed 直接 return true！\n→ Bash/Read/Edit/Write/Grep 等全部带上 native: { kind, safetyMode } 标签发给 Go', tone: 'go', refs: [
            { path: 'electron/tools/toolHooks.ts', line: 526, label: 'pluginToolHooks()：只检查 3 个工具级 hook（不含 chat.message.*）' },
            { path: 'electron/tools/toolHooks.ts', line: 540, label: 'goTurnToolsAllowed()：gatesInGoTurns && !pluginToolHooks() 即放行' },
            { path: 'electron/go-turn-bridge.ts', line: 1216, label: 'toolSchemas()：t[NATIVE_TOOL] 存在且 allowed → 写入 entry.native' }
          ] },
          { stage: '⑤ 结果：turn 流与内置工具都在 Go 跑', box: 'Go 的 turns.runner 负责模型流式请求与循环，内置工具在 Go 本地执行；\n只有插件自己的工具（如 plugin--nowledge-mem--...）或个别不满足 native 条件的调用才回 /turn/tool 去 Node。', tone: 'go', refs: [
            { path: 'server-go/internal/turns/runner.go', line: 3237, label: 'else if out, handled, err := t.execNative(...); handled { return out, err }（直接在 Go 内执行）' }
          ] }
        ]
      },

      // 图 4：插件配置 × 工具归属矩阵热力表（含实验编号映射）
      matrix: {
        title: '表 1 · 插件 / Hook 类型 × 内置工具去向对照矩阵（6 组隔离沙箱实测验证）',
        subtitle: '沙箱实验使用真实编译的 alma-server + 真实 Node server.mjs + 内置 mock LLM，Bash 用 echo 自报父进程 PID 的程序名（alma-server = Go 本地执行，node = Node 子进程执行）',
        headers: ['工具类型', 'E1 零插件\n(Lazy)', 'E2 纯消息 hook 插件\n(预置启动)', 'E3 消息 hook+插件工具\n(类 nowledge-mem)', 'E4 工具 hook 插件\n(tool.willExecute)', 'E5 零插件+真实 Bun\n(模拟正式包)', 'E6 零插件\n(LAZY_NODE=0)'],
        rows: [
          ['内置工具 Read（读文件）', { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }, { v: 'Node /turn/tool', sub: '被工具 hook 推回', tone: 'warn' }, { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }],
          ['内置工具 Bash（执行 shell）', { v: 'Go 本地', sub: '父进程=alma-server', tone: 'go' }, { v: 'Go 本地', sub: '父进程=alma-server', tone: 'go' }, { v: 'Go 本地', sub: '父进程=alma-server', tone: 'go' }, { v: 'Node /turn/tool', sub: '父进程=node（被工具 hook 推回！）', tone: 'warn' }, { v: 'Go 本地', sub: '父进程=alma-server', tone: 'go' }, { v: 'Go 本地', sub: '父进程=alma-server', tone: 'go' }],
          ['内置工具 Write / Edit', { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }, { v: 'Node /turn/tool', sub: '被工具 hook 推回', tone: 'warn' }, { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }],
          ['内置工具 Grep / Glob', { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }, { v: 'Node /turn/tool', sub: '被工具 hook 推回', tone: 'warn' }, { v: 'Go 本地', tone: 'go' }, { v: 'Go 本地', tone: 'go' }],
          ['run_script（Bun 沙箱）', { v: '回退 Node', sub: '缺 Bun（Bun not found）', tone: 'warn' }, { v: '回退 Node', sub: '缺 Bun', tone: 'warn' }, { v: '回退 Node', sub: '缺 Bun', tone: 'warn' }, { v: 'Node /turn/tool', sub: '工具 hook 拦截在更前层', tone: 'node' }, { v: 'Go Bun 沙箱', sub: 'Bun 真实运行，0 唤醒', tone: 'go' }, { v: '回退 Node', sub: '缺 Bun（Node 已在跑）', tone: 'warn' }],
          ['插件自己的工具（echo 等）', { v: '— 无插件', tone: 'dim' }, { v: '— 该插件无工具', tone: 'dim' }, { v: 'Node /turn/tool', sub: '返回 {"echoed":"hi"}', tone: 'node' }, { v: 'Node /turn/tool', sub: '返回 {"echoed":"hi"}', tone: 'node' }, { v: '— 无插件', tone: 'dim' }, { v: '— 无插件', tone: 'dim' }],
          ['MCP 工具（有 MCP meta）', { v: 'Go 直连（MCPDirect）', tone: 'go' }, { v: 'Go 直连（无工具 hook 时）', tone: 'go' }, { v: 'Go 直连（不受消息 hook 影响）', tone: 'go' }, { v: '回 Node 包壳执行', sub: 'mcpDirectAllowed=false', tone: 'warn' }, { v: 'Go 直连', tone: 'go' }, { v: 'Go 直连', tone: 'go' }]
        ]
      },
      caveats: [
        '什么情况下你本机的内置工具也会回 Node？实测与代码确认有这几类：① 装了带 tool.willExecute / didExecute / onError 的工具 hook 插件，或在 ~/.config/alma/hooks.json 里配置了同名工具钩子（本机当前没有 hooks.json）；② Personal 主线程 / 后台 turn 中的 Task（personalKeepsInNode 只保留 Task 与部分未就绪的 run_script，Read/Bash 仍放行）；③ 单次调用自身的 native 前置条件不满足：如远端 SSH workspace 的相对路径 Read、带密文/代理引用的输入（input secret or surrogate）、EditHashline 在开启 hashline 但配置未就绪、Bash 需要 Node 侧审批而当前 Node-less（localbash.go 对 gate 返回 ErrNodeLess 后 fallback）、或执行期工具内部 fallbackBecause（如 Grep 的 rg 失败回退、图片视觉门控后特殊分支等）。',
        'run_script 的沙箱注意点：本机 run_script 找 Bun 的顺序是「安装包内置 resources/bun/bun → 仓库 vendor/bun/<平台>/bun → ALMA_TEST_BUN_PATH 环境变量」，不会去找 ~/.bun/bin/bun。源码仓库 dev 模式下如果没跑过 pnpm download-bun，vendor/bun 不存在，run_script 就会回退 Node 并报 Bun runtime not found（实验 E1 已复现，E5 指定真实 Bun 后立即在 Go 侧跑通）。',
        '2026-12-31 白天历史实测旁证：你的生产 DB 里大量 Bash 输出包含「[Blocked: coding work goes to herdr]」这类 personal/coding gate 文案（在 Node 侧 personal gate 或 Go 的 personalPreGate 拦截，属于「被拦截未执行」，不算 /turn/tool 执行），且 Go 侧 personalPreGate 在 runner.go:3220 先执行。'
      ],
      refs: [
        { path: 'server-go/internal/turns/runner.go', line: 3219, label: 'tool.Execute = func(...)：MCP → Native/personal → execInNode 三级顺序' },
        { path: 'server-go/internal/turns/runner.go', line: 3234, label: 'def.Native == nil → noteNodeWhy("not tagged native")' },
        { path: 'server-go/internal/turns/native.go', line: 80, label: 'execNative：NativeTools 配置门控与 kind 分发' },
        { path: 'server-go/internal/turns/g415_nodewhy.go', line: 50, label: 'noteNodeWhy：LoadOrStore 记录首个回退原因（供唤醒 reason 使用）' },
        { path: 'server-go/internal/turns/localbridge.go', line: 263, label: 'takeNodeWhy 拼入 nodeShell 唤醒原因（"go turn tool X (原因)"）' },
        { path: 'electron/server.ts', line: 19976, label: 'Node host.nativeTools：准备 turn 时构建 NativeTools 配置块' },
        { path: 'electron/server.ts', line: 6176, label: 'Node HTTP 请求日志中间件：打印全部请求路径（/turn/tool 计数依据）' },
        { path: 'electron/go-turn-bridge.ts', line: 1914, label: 'Node /turn/bash 仅处理 gate/stream/end/part（命令本身在 Go 执行）' },
        { path: 'server-go/internal/turns/localbash.go', line: 26, label: 'Node-less turn 的 localBridge.TurnBash：gate 交 Node，stream/part 本地广播' },
        { path: 'electron/tools/toolHooks.ts', line: 517, label: 'mcpDirectAllowed：有工具 hook 时 MCP 也不直连' },
        { path: 'server-go/internal/server/turnprompt_frame.go', line: 418, label: 'Go 本地组装的 turnNativeInputs 门控：TouchesTurn(model) 时不建 NativeTools' }
      ]
    },

    // =========================================================================
    // 专题 3（原 unknowns[2]）：Idle Driver 实际命中率
    // =========================================================================
    {
      id: 'idle',
      shortTitle: 'Idle Driver 命中率',
      badge: '本机0%·无插件100%',
      badgeType: 'warn',
      title: 'Idle Driver（完全不唤醒 Node 跑完一轮）的实际命中率',
      verdict: '在你本机当前配置下，「零唤醒纯冷启动 Idle Driver」命中率实测为 0%——因为插件（nowledge-mem + prompt-enhancer）让 Node 在每次启动后 1 秒内就被唤醒，整个进程生命周期内再没有过 Node idle 状态。但「Node 醒着时不经 Node prepare 直接由 Go 跑一轮」的 Awake Driver（G236）与「Idle Driver 的组装器 idleRun」在无插件沙箱实测中 6/6（100%）命中。',
      verdictConfidence: 'fact',
      why: '原报告把「Idle Driver」简单等同于「发送时不唤醒 Node」，但源码里其实叠了三层容易混淆的机制：① Node 未启动时的纯 Idle Driver（要求 local() 为 true，即 nodeIdle && !upEver）；② Node 已启动时，Go 仍然用同一个 idleBuild 组装器直接构建 Node-less turn 的 Awake Driver（G236/G326，awaketurn.go:166 awakeStarted 允许普通 plain 消息、重试、编辑、cron、bot-room 等跳过 local() 限制）；③ 交还给 Node prepareTurn 后，再由 Node 把流式 turn_run 交给 Go runner（这是本机 275 个 Go turn 的主要路径）。',
      // 图 1：三路径分流泳道图（SVG）
      diagram: {
        type: 'flow',
        title: '图 1 · 一条 generate_response 消息的三条真实执行路径',
        subtitle: '先分清「入口 prepare 谁做」和「turn 流式循环谁跑」，它们可以不同！',
        width: 1080, height: 470,
        nodes: [
          { id: 'i-start', x: 380, y: 12, w: 320, h: 46, label: '客户端发来 generate_response', sub: '/ws/threads WebSocket 帧', kind: 'normal' },
          { id: 'i-q1', x: 380, y: 92, w: 320, h: 62, label: 'Go 本地 Hub 是否接管该连接？', sub: 's.local()：nodeIdle（Lazy 且未 Demand）&& !upEver && TurnBeginInGo', kind: 'decision', ref: { path: 'server-go/internal/threads/localhub.go', line: 60, label: 'local()：LocalHub && !upEver && TurnBeginInGo' } },
          { id: 'i-q2', x: 40, y: 212, w: 310, h: 68, label: 'Path A · 纯 Idle Driver\nentryClaimWhy 与 idleBuild 全部通过', sub: 'user 行写入在 Go + idleBuild 组装 turn_run 在 Go\n全程 0 次唤醒 Node', kind: 'go', ref: { path: 'server-go/internal/threads/idleturn.go', line: 67, label: 'idleSend：local() && UserSave 等前置门控' } },
          { id: 'i-q3', x: 385, y: 212, w: 310, h: 68, label: 'Path B · Awake Driver（G236/G326）\nNode 虽醒着，但 awakeStarted(plain/retry/cron) 且入口可入 Go', sub: 'genctl.go:732 允许 !local() 时凭 awakeStarted 进入 idleRun\n同样走 idleBuild 组装 Node-less turn（但仍可能碰工具回退）', kind: 'go', ref: { path: 'server-go/internal/threads/genctl.go', line: 732, label: 'if !s.local() && !awakeStarted(frame) → 不走 idleRun' } },
          { id: 'i-node', x: 730, y: 212, w: 310, h: 68, label: 'Path C · 交回 Node prepareTurn', sub: '打印 [GoIdle] send ...: Node prepares it (<why>)\n若纯 Idle 场景还会 s.Demand("go-started send ...") 唤醒 Node', kind: 'node', ref: { path: 'server-go/internal/threads/idleturn.go', line: 129, label: 'toNode：打印 Node prepares it (<why>) 并转交' } },
          { id: 'i-prep-go', x: 40, y: 356, w: 310, h: 60, label: 'Go runner 直接流式跑 turn', sub: '不经过 Node 的 prepareTurn，不建 Node turn 上下文', kind: 'go' },
          { id: 'i-cls', x: 385, y: 356, w: 310, h: 60, label: 'Node prepareTurn 完成后分类（classifyPrepared）', sub: '满足条件 → 发 turn_run 给 Go runner；不满足 → 留在 Node 跑', kind: 'node', ref: { path: 'electron/server.ts', line: 19835, label: 'classifyPrepared: async (turn, prepared) => {...}' } },
          { id: 'i-note', x: 730, y: 356, w: 310, h: 60, label: '本机实测：267 个不同 turn 打印「streams in Go」\n但入口几乎全部来自 Node prepares it (entry)', sub: '生产 8 天：[GoTurn] entry stays in Node (plugins may take part) 共 265 次；\nNode-less turn 日志 0 次（因为 Node 自开机起从未 idle）', kind: 'warn' }
        ],
        edges: [
          { from: 'i-start', to: 'i-q1', label: '' },
          { from: 'i-q1', to: 'i-q2', label: '是，本地 Hub 接待', sub: '' },
          { from: 'i-q1', to: 'i-q3', label: '否，桥接 Hub 且 plain/retry 允许' },
          { from: 'i-q1', to: 'i-node', label: '否，且非 awakeStarted' },
          { from: 'i-q2', to: 'i-prep-go', label: 'idleRun 成功' },
          { from: 'i-q3', to: 'i-prep-go', label: 'idleRun 成功（Node-less turn）' },
          { from: 'i-q3', to: 'i-node', label: 'idleBuild 返回 why ≠ ""（givenBack）', curve: true },
          { from: 'i-q2', to: 'i-node', label: 'idleBuild 返回 why（hooks/字段等）' },
          { from: 'i-node', to: 'i-cls', label: '' },
          { from: 'i-cls', to: 'i-note', label: '大部分 Go turn 的真实路径', dashed: true }
        ]
      },

      // 图 2：命中率对比条形图（本机生产 vs 各沙箱场景）
      bars: {
        title: '图 2 · 「Idle Driver / Go 直接驱动」命中率对比：本机生产 vs 6 组隔离实验',
        subtitle: '看清楚：命中率 0% 不是代码坏了，而是本机插件让 Node 从第 1 秒起就处于唤醒状态，纯 Idle 的前提（nodeIdle）根本不成立',
        items: [
          { label: '本机生产 · 纯冷启动 Idle Driver（Node 全程未醒）', value: 0, max: 100, display: '0%（0 次）', color: '#f85149', explain: 'daemon.log 8 天内 `Node-less turn` 日志 0 条，因为每次启动 Node 都在 1 秒内被插件唤醒' },
          { label: '本机生产 · 启动时被插件唤醒 Node 的比例', value: 100, max: 100, display: '100%（80/80 次）', color: '#d29922', explain: '8 天内 80 次 Go server 启动，80 次原因均为 `boot: plugins enabled (hooks, tools)`' },
          { label: '本机生产 · 交回 Node 后被 Node 准备好再交 Go 流式的 turn（2xxx 行 [turns] go turn）', value: 92, max: 100, display: '~91%（251 完整结算 / 275 启动）', color: '#58a6ff', explain: '275 次 `go turn ... provider options worked out in Go`，251 次 `turn end settled in Go`；说明虽然入口在 Node，但绝大部分 turn 的执行循环在 Go' },
          { label: '沙箱 E1 · 零插件 + Lazy（6 次发送中纯 Go Node-less 完成的比例）', value: 83, max: 100, display: '5/6 = 83%（若排除缺 Bun 则 5/5 = 100%）', color: '#3fb950', explain: '纯文本/Read/Bash/Write/Grep 共 5 次全部 0 唤醒 Node 完成；第 6 次 run_script 因沙箱无 Bun 才唤醒 Node' },
          { label: '沙箱 E5 · 零插件 + 真实 Bun 就绪（6 次发送中纯 Go 完成比例）', value: 100, max: 100, display: '6/6 = 100%（含 run_script）', color: '#3fb950', explain: '连 Bun 沙箱 run_script 也在 Go 里直接跑，Node 进程从头到尾没启动' },
          { label: '沙箱 E2 / E3 / E4 · 启动前预置任何活跃插件后', value: 0, max: 100, display: '冷启动 Idle 均 0%（开机即醒 Node）', color: '#d29922', explain: '三组在启动阶段都出现 `wake boot: plugins enabled (not reported)`；内置工具随后在 Go 本地跑（E2/E3）' }
        ]
      },

      // 图 3：idleBuild 完整交还原因漏斗图（代码精确核对）
      funnel: {
        title: '图 3 · idleBuild（server/idledrive.go:166）与 entryClaimWhy 的完整「交还 Node」条件漏斗',
        subtitle: '只要任何一关返回非空 why，本次发送就交给 Node（打印 Node prepares it (<why>) 并触发 Demand 唤醒）',
        stages: [
          { label: '入口关卡：Go 本地 Hub 是否接管连接', detail: 'local() = LocalHub && !upEver && TurnBeginInGo；桥接连接则由 awakeStarted（plain/retry/edit/cron/bot-room 等）决定是否试 idleRun', ref: { path: 'server-go/internal/threads/localhub.go', line: 60, label: 'local()' } },
          { label: '第一关：开关与 Go 侧基础服务', detail: 'ALMA_GO_IDLE_TURN=0、turnprep 未开、无 turn_tools 帧、无 analyses、titles/runner 为空、localBridge 未启用（ALMA_NODE_GEN_LOCAL_BRIDGE=1）→ 交还', ref: { path: 'server-go/internal/server/idledrive.go', line: 168, label: 'idleBuild 开关与服务检查 switch' } },
          { label: '第二关：hooks.json 文件钩子（注意不是插件！）', detail: 's.hooksHasAny(turnHookNames...)：只要 ~/.config/alma/hooks.json 存在且注册了 8 个 turn/tool hook 中任意一个（chat.message.willSend、chat.params.transform、tool.willExecute 等）→ "hooks.json turn hooks"。本机实测该文件不存在，此关通过。', ref: { path: 'server-go/internal/server/idledrive.go', line: 182, label: 'hooksHasAny(turnHookNames...) → hooks.json turn hooks' } },
          { label: '第三关：帧字段（idleFrameWhy）', detail: 'noTools=true、ephemeralModel=true、readOnly=true（侧边提问只读 turn，工具必须 Node 门控）、非字符串 ephemeralContext、source 不在 IdleSource 白名单 → "the send has <字段>"', ref: { path: 'server-go/internal/server/idledrive.go', line: 60, label: 'idleNodeFields = [noTools, ephemeralModel, readOnly]' } },
          { label: '第四关：Lead / QuickChat / 工作区 / 模型格式', detail: '① Lead 线程（读 leads.json 的 active===true）需 Go leads 接管（ALMA_NODE_IDLE_LEAD 不能为 1 且有 roster）；② QuickChat 且未预传 Hummingbird 上下文且 quickChatInjectScreenContext≠false（macOS 需 Node 探测焦点窗口）；③ 远端工作区 / 自动 worktree 未开；④ model 不是 "provider:model" 格式。', ref: { path: 'server-go/internal/server/idledrive.go', line: 188, label: 'leadThread 与 QuickChat / Workspace 检查' } },
          { label: '第五关：entryClaimWhy（即使前四关全过，插件门控也在这卡！）', detail: 'entryClaimWhy 检查顺序：decision 非 turn（fold 到当前流）→ 无 userMessage（且非 retry 等）→ source 受限 → QuickChat → ephemeral → message metadata → 模型无 provider → provider 不存在/类型不支持 → 最后还有 *in.plugins == true（plugins.TouchesTurn 为真）→ "plugins may take part"。本机生产 265 次入口交还几乎全部卡在这一关！', ref: { path: 'server-go/internal/threads/entry.go', line: 258, label: 'entryClaimWhy 的 *in.plugins → "plugins may take part"' } }
        ]
      },
      caveats: [
        '极易误解的日志命名：日志里打印 `[GoIdle] ... Node-less turn <uuid>` 不仅出现在「Node 进程没启动」时，也出现在「Node 已启动但 Go 的 Awake Driver（G236）直接用 idleRun 组装 turn」时（如实验 E6 `ALMA_GO_LAZY_NODE=0` Node 已起，6 次仍打印 Node-less turn）。所以判断「Node 有没有被这次 turn 唤醒」唯一可靠的标准是 `/api/server/node-wakes` 的 seq 增量或 `[GoLazy] wake ...` 行，而不是 `Node-less turn` 这四个字！',
        '`/api/server/node-wakes` 的真实行为：它是内存里的 ring buffer，最多只保留当前这次 server run 的最近 64 次唤醒（g342_nodewakes.go wakeRingMax = 64），重启即清空、run id 变化。当前本机刚重启过（17:43），返回 seq=1（只有 boot: plugins enabled 那 1 次）——所以单看此刻 node-wakes=1 会严重低估，必须结合完整 daemon.log 的 8 天 80 次启动统计看。',
        'Turn 流与 prepare 分离的意义：本机虽然每次发送入口交还给了 Node（plugins may take part），但 Node 的 `classifyPrepared` 大多把 `turn_run` 交回 Go runner 流式执行（8 天 275 次），并且工具也在 Go 本地跑。因此「Idle Driver 命中率 0%」不等于「Node 参与很重」——Node 主要做了消息 hook（如 prompt-enhancer 增强提示词、nowledge-mem 注入记忆）与 prepare 组装，这恰恰是你装的插件想要的效果。'
      ],
      refs: [
        { path: 'server-go/internal/threads/idleturn.go', line: 67, label: 'idleSend 入口门控：s.local() 等条件' },
        { path: 'server-go/internal/threads/localhub.go', line: 60, label: 'local() 定义：LocalHub && !upEver && TurnBeginInGo' },
        { path: 'server-go/internal/server/lazy.go', line: 95, label: 'nodeIdle() = s.lazy() && s.Child.Idle()' },
        { path: 'server-go/internal/server/lazy.go', line: 243, label: 'LocalHub = s.nodeIdle（Go 本地 Hub 挂载条件）' },
        { path: 'server-go/internal/threads/awaketurn.go', line: 166, label: 'awaketurn.go awakeStarted：G236 Node 醒着时也尝试 Node-less turn' },
        { path: 'server-go/internal/threads/genctl.go', line: 732, label: 'idleClaimed 对 !s.local() 的连接按 awakeStarted 放行' },
        { path: 'server-go/internal/server/idledrive.go', line: 182, label: 'hooks.json 存在 turn hook 时交还 Node' },
        { path: 'server-go/internal/threads/idleturn.go', line: 129, label: 'toNode 打印 Node prepares it (<why>)' },
        { path: 'server-go/internal/threads/genctl.go', line: 770, label: '纯 idle 下交还 Node 时 s.Demand("go-started send ...") 触发唤醒' },
        { path: 'server-go/internal/server/g342_nodewakes.go', line: 102, label: '/api/server/node-wakes 路由注册（wakeRing 内存环形缓冲）' },
        { path: 'server-go/internal/server/g22_plugins.go', line: 63, label: 'pluginsIdleWhy：!set.NodeFree() → "plugin hooks"' }
      ]
    },

    // =========================================================================
    // 专题 4（原 unknowns[3]）：其他 IM 渠道归属
    // =========================================================================
    {
      id: 'channels',
      shortTitle: 'IM 渠道归属',
      badge: '7个渠道已核实',
      badgeType: 'fact',
      title: 'IM 渠道归属（飞书 / Telegram / Discord / 微信 及钉钉、Raft）',
      verdict: '所有 IM 渠道默认都是「Go 主导」，但每个渠道在「传输层（连接/收发消息）」「大脑与生命周期（Bot 启停、prompt 组装入口）」「特殊能力回退」三层上归属不同，不能一句话说「都在 Go」。本机当前只有飞书（lark）真正启用并运行（lark-cli 由 Go 直接拉起），Telegram 配置 enabled=false，Discord / 微信 settings_data 里根本没有对应配置段（未配置、未运行）。',
      verdictConfidence: 'fact',
      why: '原报告只确认了飞书在 Go 跑，不清楚 TG / Discord / 微信到底是整体在 Node 还是 Go，以及 Go 和 Node 各自保留哪一部分。通过逐包读取 owned.go / transport.go / g20.go 等门控与 settings 配置、channel_mappings 表、进程树交叉核对，7 个渠道的三层归属已完整梳理。',
      // 三层归属图例与热力矩阵表
      matrix: {
        title: '表 1 · 全渠道「三层归属」全景矩阵（默认开关下；代码逐行核实）',
        subtitle: '三层定义：① 传输层 = 谁维持连接/轮询 webhook/调平台 API 收发消息；② 大脑层 = 谁接收入站消息、映射 thread、发起 turn 并组装 prompt；③ 回退 = 什么情况下还会用到 Node',
        headers: ['渠道', '① 传输层（连接与收发）', '② 大脑层与生命周期', '③ 仍回 Node 的部分（回退条件）', '本机当前实测状态'],
        rows: [
          [
            '飞书 / Lark\n（feishu + lark 共用桥）',
            { v: 'Go 直接拉起 lark-cli', sub: 'feishubridge/transport.go exec.Command `lark-cli event consume`，发消息也直接调 lark-cli API', tone: 'go' },
            { v: 'Go（feishubridge Bot）', sub: '门控 nodeChannel(FEISHU)；入站、消息映射、发起 /ws/threads turn 在 Go', tone: 'go' },
            '仅少数 goBridgeCall 回退：模型选择器（picker）、Node 的插件 provider 存在时、媒体特殊处理等；日志中 /__alma_go/feishu 回调 34 次属 feishu.Service 的查询操作',
            { v: '已启用且运行中', sub: 'lark.enabled=true，PID 72416 lark-cli 是 Go 子进程；channel_mappings 表当前 0 行（按需建）', tone: 'go' }
          ],
          [
            'Telegram\n（G13c + G39）',
            { v: 'Go（若 BotInGo 成立）', sub: 'telegrambridge/owned.go 直接 getUpdates 轮询（StartOwned），发文本 sendsInGo 在 Go', tone: 'go' },
            { v: 'Go 大脑 + Go 生命周期', sub: 'settings.telegram.enabled 时 Go 启动 owned bot；settings.telegram 门控 Enabled()（ALMA_NODE_TELEGRAM≠1）', tone: 'go' },
            'headless TelegramBot 回退：群消息（isGroup 且未开 Go group 处理）、媒体下载/上传、依赖 Node TelegramBot 内存状态的回调；另有 nodeChannel(TELEGRAM) 总开关',
            { v: '未启用（配置关闭）', sub: 'settings.telegram = {enabled:false, botToken:"", allowedUserIds:[]}；无 telegram 进程', tone: 'dim' }
          ],
          [
            'Discord\n（G20 + G21b）',
            { v: 'Go（discord.Owned gateway）', sub: 'BotInGo 成立时 discord.Owned 直接连 Discord Gateway，无需 Node 的 discord.js Bot', tone: 'go' },
            { v: 'Go 完整 Bot 生命周期', sub: 'discordbridge/owned.go G21b「the whole Discord bot runs in Go」：initialize/restart/health check 全在 Go', tone: 'go' },
            'G21c 三类回退（通过 setGoDiscordFallback 找 Node 的 headless DiscordBridge）：模型菜单组件渲染、语音/媒体回复、fallback 图片',
            { v: '未配置、未运行', sub: 'settings_data 无 discord 键；channel_mappings 无 discord 记录', tone: 'dim' }
          ],
          [
            '微信（个人微信 WeChat）\n（weixinbridge + weixinbot）',
            { v: 'Go（iLink 长轮询 + CDN）', sub: 'weixinbot 传输层在 Go（BotInGo），deliver / send-text / turn-input 都在 Go 回答', tone: 'go' },
            { v: 'Go（Owned 生命周期 G45）', sub: 'ALMA_GO_WEIXIN_OWNED=1（除非 ALMA_NODE_WX_BOT=1）：启停、设置热重启、扫码确认后启动都在 Go', tone: 'go' },
            '① 插件 provider 存在时的 /model 模型选择；② QR 登录扫码接口本身走 Node（internal/weixin）；③ Go 无法完全复刻的 settings 读取走 RT /__alma_go/weixin-rt',
            { v: '未配置、未运行', sub: 'settings_data 无 weixin 键（weixin.enabled 不为真，Boot 直接 return）', tone: 'dim' }
          ],
          [
            '钉钉（DingTalk）\n（G960，alma-releases#960）',
            { v: 'Go 独占（Go\'s alone）', sub: 'server-go/internal/dingtalk 实现 Stream 长连接与 OpenAPI 发消息', tone: 'go' },
            { v: 'Go 独占', sub: 'server.go:269 注释明写 `Dingtalk // the DingTalk robot ...: Go\'s alone`，Go 启动时直接 New', tone: 'go' },
            'Node 侧没有 DingTalk Bot 本体（Go 反代兜底里没有它的初始化逻辑）',
            { v: '未启用', sub: '无对应启用配置，未起连接', tone: 'dim' }
          ],
          [
            'Raft\n（raft.build 外部 Agent，G284）',
            { v: 'Go（raftbridge）', sub: '直接调 Raft Agent API / SDK 协议与 inbox 流', tone: 'go' },
            { v: 'Go（除非 ALMA_NODE_RAFT_BOT=1）', sub: 'Config.Owned 开启时 Node 不建 RaftBridge，Go 按 settings.raft.enabled 启停', tone: 'go' },
            '开关 ALMA_NODE_RAFT_BOT=1 交回 Node 旧实现',
            { v: '未启用', sub: 'settings_data 无 raft 段', tone: 'dim' }
          ]
        ]
      },

      // 图 1：IM 渠道通用三层门控泳道图（SVG）
      diagram: {
        type: 'flow',
        title: '图 1 · IM 消息从平台到模型的流向与回退节点（以 TG / Discord / 微信 / 飞书通用模型为例）',
        subtitle: '绿线 = 默认在 Go 内完成的链路；橙线 = 触发特定回退条件时才绕去 Node 的分支',
        width: 1080, height: 440,
        nodes: [
          { id: 'c-ext', x: 30, y: 170, w: 210, h: 74, label: '外部 IM 平台', sub: '飞书事件总线 / TG getUpdates\nDiscord Gateway / 微信 iLink', kind: 'ext' },
          { id: 'c-trans', x: 290, y: 170, w: 230, h: 74, label: '① 传输层（Transport）', sub: '飞书: lark-cli 子进程（Go 管）\nTG/Discord/微信: Go owned bot', kind: 'go', ref: { path: 'server-go/internal/weixinbridge/transport.go', line: 45, label: 'transport BotInGo()' } },
          { id: 'c-brain', x: 570, y: 170, w: 230, h: 74, label: '② 大脑层（Brain / Bridge）', sub: 'feishubridge / telegrambridge\n/ discordbridge / weixinbridge', kind: 'go', ref: { path: 'server-go/internal/feishubridge/g20.go', line: 28, label: 'nodeChannel() 频道级总开关' } },
          { id: 'c-turn', x: 860, y: 170, w: 200, h: 74, label: '内置 Thread turn', sub: '通过 /ws/threads 发送\n带 source（feishu/telegram 等）', kind: 'go' },
          { id: 'c-nodefb', x: 290, y: 316, w: 510, h: 74, label: 'Node 回退点（headless Bot / goBridgeCall / nodeChannel）', sub: '群规则与群资料、部分媒体收发、模型菜单组件、QR 登录、插件 provider 列表、\n或 ALMA_NODE_CHANNEL_<渠道>=1 / ALMA_NODE_GEN_OWNER=1 / ALMA_NODE_GEN_REGISTRY=1', kind: 'warn' },
          { id: 'c-sessions', x: 570, y: 46, w: 230, h: 62, label: '存储层（SQLite + JSON）', sub: 'channel_mappings（映射）\nchat_threads / chat_messages', kind: 'data', ref: { path: 'server-go/internal/server/weixin.go', line: 44, label: 'weixinBotInGo() 门控（含 !nodeChannel）' } }
        ],
        edges: [
          { from: 'c-ext', to: 'c-trans', label: '入站事件' },
          { from: 'c-trans', to: 'c-brain', label: 'Go 内部投递' },
          { from: 'c-brain', to: 'c-turn', label: '发起 turn（WS）' },
          { from: 'c-turn', to: 'c-brain', label: '流式完成事件', dashed: true, curve: true },
          { from: 'c-brain', to: 'c-trans', label: '回复文本/媒体', dashed: true, curve: true },
          { from: 'c-trans', to: 'c-ext', label: '出站 API', dashed: true, curve: true },
          { from: 'c-brain', to: 'c-nodefb', label: '命中回退条件（橙线）', dashed: true },
          { from: 'c-nodefb', to: 'c-trans', label: 'Node 补齐后交回 Go 收发', dashed: true, curve: true },
          { from: 'c-brain', to: 'c-sessions', label: '读写映射与消息树', dashed: true }
        ]
      },

      // 渠道总开关对比表（kill switches）
      killSwitches: {
        title: '表 2 · 各渠道的一键退回 Node 开关（验证时可用于对照，但改开关前请理解语义）',
        headers: ['渠道', '整个 Bot 留在 Node 的总开关', '传输层留在 Node', '大脑相关留在 Node', 'nodeChannel() 共享总开关（三选一命中即真）'],
        rows: [
          ['飞书/Lark', 'ALMA_NODE_FEISHU=1 或 ALMA_NODE_FS_*', '（lark-cli 由 Node FeishuBot 拉起）', 'ALMA_NODE_FS_THREADS=1 / ALMA_NODE_FS_LOG=1', 'ALMA_NODE_CHANNEL_FEISHU=1 / ALMA_NODE_GEN_OWNER=1 / ALMA_NODE_GEN_REGISTRY=1'],
          ['Telegram', 'ALMA_NODE_TELEGRAM=1 或 ALMA_NODE_TG_BOT=1', '（Bot 在 Node 则轮询也在 Node）', 'ALMA_NODE_TG_* 系列（Picker/Send/Threads/Signals 等十余个）', 'ALMA_NODE_CHANNEL_TELEGRAM=1 / ALMA_NODE_GEN_OWNER=1 / ALMA_NODE_GEN_REGISTRY=1'],
          ['Discord', 'ALMA_NODE_DISCORD=1 或 ALMA_NODE_DC_GATEWAY=1', 'ALMA_NODE_DC_GATEWAY=1', 'ALMA_NODE_DC_THREADS=1 / LOG=1 / SIGNALS=1 / MEDIA=1 等', 'ALMA_NODE_CHANNEL_DISCORD=1 / ALMA_NODE_GEN_OWNER=1 / ALMA_NODE_GEN_REGISTRY=1'],
          ['微信', 'ALMA_NODE_WEIXIN=1 或 ALMA_NODE_WX_BOT=1', 'ALMA_NODE_CHANNEL_WEIXIN=1', 'ALMA_NODE_WX_THREADS=1 / ALMA_NODE_WX_MODEL=1', 'ALMA_NODE_CHANNEL_WEIXIN=1 / ALMA_NODE_GEN_OWNER=1 / ALMA_NODE_GEN_REGISTRY=1']
        ]
      },
      caveats: [
        '代码里的「微信」指的是个人微信（weixin / weixinbot，走 iLink 协议 + 扫码登录），不是企业微信；飞书（feishu）和 Lark（lark）在 Alma 里共用同一套 feishubridge 桥（按 brand 区分域名与 lark-cli profile），所以进程名看到的是 `lark-cli --profile alma-lark`，尽管底层代码包名叫 feishubridge。',
        '本机 channel_mappings 表实测 0 行，而 bots.channel_config 也未配置外部聊天绑定——说明目前没有任何 IM 聊天被绑定到特定 bot（你的 Lark bot 私聊走的是普通 thread 映射或临时映射逻辑），不存在「某个 TG/Discord 聊天被路由给特殊 bot」的隐藏分流。'
      ],
      refs: [
        { path: 'server-go/internal/feishubridge/transport.go', line: 357, label: '飞书 transport：exec.Command 拉起 lark-cli（Go 直接持有子进程）' },
        { path: 'server-go/internal/feishubridge/g20.go', line: 28, label: 'feishubridge nodeChannel()：ALMA_NODE_CHANNEL_FEISHU / GEN_OWNER / GEN_REGISTRY' },
        { path: 'server-go/internal/server/feishu.go', line: 40, label: 'feishuBotInGo()：G21a 整个飞书 Bot 在 Go 的门控' },
        { path: 'server-go/internal/telegrambridge/owned.go', line: 38, label: 'Telegram BotInGo()：Enabled && !nodeChannel && !EnvNodeBot && 13 个子开关全过' },
        { path: 'server-go/internal/telegrambridge/owned.go', line: 1, label: 'telegrambridge/owned.go：G39 Go 拥有 Telegram Bot，轮询 getUpdates' },
        { path: 'server-go/internal/server/telegram.go', line: 42, label: 'telegramBotInGo(r) 决定给 Node 传 ALMA_GO_TELEGRAM_BOT 环境变量' },
        { path: 'server-go/internal/telegrambridge/turninput.go', line: 29, label: 'Telegram nodeChannel() 三个环境变量判定' },
        { path: 'server-go/internal/discordbridge/owned.go', line: 42, label: 'Discord BotInGo()：G21b 整个 Discord Bot 在 Go 的条件（含 EnvNodeGateway）' },
        { path: 'server-go/internal/server/discord.go', line: 37, label: 'discordBotInGo(r)：Enabled && discordbridge.BotInGo()' },
        { path: 'server-go/internal/discordbridge/g20.go', line: 33, label: 'Discord nodeChannel()：ALMA_NODE_CHANNEL_DISCORD 等' },
        { path: 'server-go/internal/server/weixin.go', line: 43, label: 'weixinBotInGo()：微信传输层在 Go 的条件' },
        { path: 'server-go/internal/server/weixin.go', line: 49, label: 'weixinOwned()：G45 微信生命周期在 Go（ALMA_NODE_WX_BOT=1 关闭）' },
        { path: 'server-go/internal/weixinbridge/owned.go', line: 32, label: 'weixinbridge Owned() = cfg.Owned && cfg.BotInGo' },
        { path: 'server-go/internal/server/server.go', line: 269, label: 'Dingtalk 字段注释：the DingTalk robot: Go\'s alone' },
        { path: 'server-go/internal/server/server.go', line: 1925, label: 's.Dingtalk = dingtalk.New(...)，WSURL 指向 Go 公开端口 /ws/threads' },
        { path: 'server-go/internal/server/server.go', line: 2163, label: 's.Raft = raftbridge.New(...)（G284，Raft 默认在 Go）' }
      ]
    },

    // =========================================================================
    // 专题 5（原 unknowns[4]）：Bots / Lead / Legion / Swarm / Board 分工
    // =========================================================================
    {
      id: 'domains',
      shortTitle: 'Bots 等五域分工',
      badge: '五域已核实',
      badgeType: 'fact',
      title: 'Bots / Lead / Legion / Swarm / Board 在 Go 与 Node 间的细粒度分工',
      verdict: '这五个域不是同一种东西，必须分成两个家族看：① Bots 家族（Bots / Rooms / Goals）跑的是 Alma 自己的内置 Agent turn（Go 负责全部 30+ 条 HTTP 路由与编排，通过 Threads.StartTurn 发 generate_response 或 personal.Agent.Dispatch 起后台 run，不依赖 herdr）；② herdr 四兄弟（Lead / Legion / Swarm / Board）本质都是「herdr 外部编码 Agent 会话的编排壳」，在 Go herdr 运行时（herdrRT/herdrSvc）可用时四个服务全部在 Go 实例化（G158/G159/G160/G162），Node 不再创建对应 Service。它们唯一共享的外部大脑是模型 API，共享的执行载体分别是「内置 Thread」或「herdr-core + Claude/Codex/pi」。',
      verdictConfidence: 'fact',
      why: '原报告只核到 Go 和 electron/ 下都有同名目录，没有分清「路由谁应答」「业务状态谁存」「实际干活的 turn/Agent 在哪跑」这三层，也没注意到四个 herdr 系服务都强绑定 `s.herdrRT != nil && s.herdrSvc != nil`。本次把五域的 HTTP 路由注册（1194 条实测清单）、Host 接口实现、存储文件位置与本机真实文件/DB 数据全部对齐了。',
      // 家族架构对比图（SVG 双泳道/双分支图）
      diagram: {
        type: 'flow',
        title: '图 1 · 五域分工全景架构图：两大执行家族（Go 主导服务，Node 只留少量准备/桥接残片）',
        subtitle: '上方家族 = 内置 Agent 会话体系；下方家族 = herdr 外部编码 Agent 体系（基于 herdr-core socket）',
        width: 1080, height: 540,
        nodes: [
          // 家族一
          { id: 'd-bots-ui', x: 30, y: 46, w: 190, h: 58, label: 'Bots UI / alma CLI', sub: '/api/bots*（30 条实测）\n/api/rooms* /api/groups*', kind: 'normal' },
          { id: 'd-bots-svc', x: 270, y: 40, w: 250, h: 70, label: 'Bots Orchestrator（全在 Go）', sub: 'server-go/internal/bots\n12 个表：bots / bot_rooms / bot_goals…\nRoom 并发 lane、@提及、Goal 黑板', kind: 'go', ref: { path: 'server-go/internal/server/bots.go', line: 115, label: 'bots.Register(s.Registry, RoutesDeps{...})：30 条路由全在 Go' } },
          { id: 'd-bots-t1', x: 580, y: 14, w: 240, h: 62, label: '路径 A：Room / DM 直接 turn', sub: 'serverBotHost.StartBotTurn\n→ Threads.StartTurn(generate_response)\n带 source="bot-room" 等', kind: 'go', ref: { path: 'server-go/internal/server/bots.go', line: 1098, label: 'StartBotTurn → h.s.Threads.StartTurn 发内置 turn' } },
          { id: 'd-bots-t2', x: 580, y: 96, w: 240, h: 62, label: '路径 B：后台派遣 Dispatch', sub: 'askBotDispatch → personal.Agent.Dispatch\n→ 创建子 thread 并发任务（持久化 runs）', kind: 'go', ref: { path: 'server-go/internal/server/bots.go', line: 444, label: 'askBotDispatch → personal.Agent.Dispatch' } },
          { id: 'd-bots-run', x: 870, y: 46, w: 190, h: 70, label: '内置 Agent Turn 引擎', sub: '复用场景 1 的 turn 分工\n（模型流 + Native 工具 + Bash）\nBot 写代码也鼓励调 alma herdr', kind: 'go' },

          // 家族二（herdr 四兄弟）
          { id: 'd-lead', x: 30, y: 250, w: 200, h: 62, label: 'Lead（G159）', sub: '18 条 Go 路由\n领导会话、子代理名册、5s watch', kind: 'go', ref: { path: 'server-go/internal/server/g159_leadgo.go', line: 50, label: 'leadGoRegister：herdr 在 Go 时建 Go LeadService' } },
          { id: 'd-legion', x: 290, y: 218, w: 210, h: 58, label: 'Legion（G160）', sub: '40 条 Go 路由 · 小队/战役/军衔\n依赖 Lead（s.leads != nil）', kind: 'go', ref: { path: 'server-go/internal/server/g160_legiongo.go', line: 39, label: 'legionGoRegister：要求 s.leads != nil 且 herdr 在 Go' } },
          { id: 'd-swarm', x: 290, y: 292, w: 210, h: 58, label: 'Swarm（G158）', sub: '文件在 <DataDir>/swarms/\n多 pane 协作与门铃', kind: 'go', ref: { path: 'server-go/internal/server/g158_swarmgo.go', line: 33, label: 'swarmGoRegister：herdr 在 Go 时建 Go SwarmService' } },
          { id: 'd-board', x: 290, y: 366, w: 210, h: 58, label: 'Board（G162）', sub: '33 条 Go 路由 · 看板卡片自动推进\nNameCard 直接调模型 API', kind: 'go', ref: { path: 'server-go/internal/server/g162_boardgo.go', line: 49, label: 'boardGoRegister：herdr 在 Go 时建 Go BoardService' } },
          { id: 'd-herdr-rt', x: 560, y: 272, w: 230, h: 104, label: 'Go herdr Runtime + Service\n（G136，herdrRT / herdrSvc）', sub: '130 条 /api/herdr 路由在 Go\n通过 unix socket 调 herdr-core\n管理 pane / chat / JSONL transcript', kind: 'go' },
          { id: 'd-core', x: 860, y: 272, w: 200, h: 104, label: '外部进程与 CLI', sub: 'herdr-core serve（独立进程）\n↔ Claude Code / Codex / pi\n会话正文在各 CLI 的 JSONL 文件', kind: 'ext' },

          // 共享支撑与 Node 残片
          { id: 'd-llm', x: 30, y: 464, w: 330, h: 56, label: '模型直调（不经 Thread turn）', sub: 'Legion 的战术规划 AskLLM / Board 的卡片起名 NameCard：\nGo 里直接 toolgen + providers.Streamer 调模型 API', kind: 'go', ref: { path: 'server-go/internal/server/g162_boardgo.go', line: 62, label: 'board NameCard 直接用 s.herdrAsk(gen, ...) 调模型' } },
          { id: 'd-node-left', x: 560, y: 456, w: 500, h: 64, label: 'Node 仍保留的残片（什么时候会碰到）', sub: '① 若 herdr 被关（ALMA_GO_HERDR=0）或 ALMA_NODE_LEADS/SWARMS/LEGION/BOARDS=1 → 四个服务回落 Node；\n② Lead 的 prepareTurn 上下文/工具/Bash 门控在 Node 侧通过 /__alma_go/lead-node 反向查 Go；③ Legion 操作含 Alma 子代理时由 Go host 代理。', kind: 'warn', ref: { path: 'server-go/internal/server/g159_leadgo.go', line: 155, label: 'leadNodeOp：Node 反向请求 Go LeadService（/__alma_go/lead-node）' } }
        ],
        edges: [
          { from: 'd-bots-ui', to: 'd-bots-svc', label: 'HTTP' },
          { from: 'd-bots-svc', to: 'd-bots-t1', label: '房间内发消息/私聊' },
          { from: 'd-bots-svc', to: 'd-bots-t2', label: '咨询/Goal 后台任务' },
          { from: 'd-bots-t1', to: 'd-bots-run', label: '同一内置 turn 引擎' },
          { from: 'd-bots-t2', to: 'd-bots-run', label: '子 thread 跑 turn' },
          { from: 'd-lead', to: 'd-herdr-rt', label: '' },
          { from: 'd-legion', to: 'd-lead', label: '依赖（层级关系）' },
          { from: 'd-legion', to: 'd-herdr-rt', label: '' },
          { from: 'd-swarm', to: 'd-herdr-rt', label: 'Start / Call / Join' },
          { from: 'd-board', to: 'd-herdr-rt', label: '卡片 In progress → 开 herdr chat' },
          { from: 'd-herdr-rt', to: 'd-core', label: 'unix socket RPC' },
          { from: 'd-llm', to: 'd-board', label: '卡片命名', dashed: true, curve: true }
        ]
      },

      // 五域细粒度对比表
      table: {
        title: '表 1 · 五个域 × 服务归属 / 执行载体 / 存储位置 / Node 交互点 / 本机真实数据',
        headers: ['域', '业务服务本体在谁那里', '实际干活的执行载体（谁在思考/写代码）', '持久化位置（实测核对）', '与 Node 的剩余交互', '本机当前真实数据'],
        rows: [
          ['Bots\n（含 Bot Rooms / Goals）', { v: '100% 在 Go', sub: '30 条 /api/bots 路由全在 Go；bots.Register；Orchestrator 在 Go', tone: 'go' }, 'Alma 内置 Agent（内置 thread turn + personal.Agent 后台 run），不是独立进程 Bot；编码工作可再调 herdr', 'SQLite（chat_threads.db）：bots、bot_rooms、bot_room_members、bot_group_memberships、bot_goals、bot_goal_tasks + 各 bot 自己目录的 SOUL.md / MEMORY.md', '后台 run 若走 Node prepare 则由 Node 建上下文；Go personal.Agent 在 Go 管理编排与门控', 'bots 表 6 个（alma 主代理、PM、Developer、Researcher、Evaluator、lark-mention）；bot_goals 0 条；agent_missions 19 条（16 completed / 2 failed / 1 running，harness 任务）'],
          ['Lead', { v: 'Go（herdr 在 Go 时）', sub: 'G159 leadGoRegister；18 条路由；Node 只保留 15 条同名路由供回落，但请求先到 Go Registry', tone: 'go' }, '双形态：① herdr lead（指挥 Claude/Codex/pi pane）；② Alma lead thread（指挥子内置 thread）', '<DataDir>/leads/leads.json（即 ~/Library/Application Support/alma/leads/leads.json）。注意：早期写 ~/.config/alma/leads/leads.json 的文件已被 adoptConfigStore 合并并改名为 .moved！', '① Node prepareTurn 中的 lead 上下文与工具门控通过 /__alma_go/lead-node 反向查 Go；② Go 无法自己起的汇报 turn 调 /__alma_go/lead-host', 'DataDir leads.json 中 1 个 lead（「AWS SSO 免浏览器登录…」），active=false，handoffs 有历史记录；~/.config/alma/leads/ 下只剩 leads.json.moved（历史迁移证据）'],
          ['Legion', { v: 'Go（Lead 在 Go 且 herdr 在 Go 时）', sub: 'G160 legionGoRegister；40 条 Go 路由；强依赖 s.leads != nil', tone: 'go' }, '由指挥官（Lead 对话）发起战役：成员可以是 herdr Agent（Claude/Codex 等），战术规划与汇报文本用 Go 直连模型 API（AskLLM）', '<DataDir>/legion/legion.json（units / squads / ops 结构）', 'host.SendAlma / LeadSpawn 等对 Alma 子代理的操作由 Go leadHost 实现；Node 只保留路由表供开关关闭时回落', '<DataDir>/legion/legion.json 存在（今天 16:18 刚写过）：squads=1 个默认小队，units=0、ops=0（无进行中的战役）'],
          ['Swarm', { v: 'Go（herdr 在 Go 时）', sub: 'G158 swarmGoRegister；走内部 /api/swarm* 路由与 WS 广播 swarm_changed', tone: 'go' }, 'herdr-core 管理的多个外部编码 Agent pane（claude / codex / pi / codebuddy），在各自 git worktree / 分支干活', '<DataDir>/swarms/ 目录（每个 swarm 一组文件）+ git worktree 分支', '几乎无（门铃、状态轮询全在 Go herdr Runtime 上做，不再像旧 Node SwarmService 那样拖住 Node）', '<DataDir>/swarms/ 目录不存在（本机从未创建过 swarm）'],
          ['Board', { v: 'Go（herdr 在 Go 时）', sub: 'G162 boardGoRegister；33 条 /api/boards 路由（比 Node 静态表的 20 条多出附件/卡片运行等新路由）', tone: 'go' }, '每张卡片 In progress 时启动一个 herdr chat（外部编码 Agent）干活，Go 监听进度推到 Review，To do 列由 autopilot 推进；卡片起名直接调模型 API', '<DataDir>/boards.json（注意：本机该文件尚未生成）+ 卡片附件文件', '若卡片关联 Alma 内部 thread 则通过 threadshttp 桥；Go 侧自己监听 herdr 状态，不让 Node 保持唤醒', 'DataDir 下 boards.json 不存在（本机未建看板）；team_channels / team_membership 表均为 0 行']
        ]
      },

      // 关系依赖图（SVG 简图：依赖链 + 开关）
      matrix: {
        title: '表 2 · 开关与降级链：谁依赖谁（一条链断掉，后面全部退回 Node）',
        headers: ['依赖层级', '前置条件（代码 if 判断）', '关闭/未满足时的后果（Kill Switch）', 'Go 告知 Node 不要重复实例化的环境变量'],
        rows: [
          ['底座：herdr', 'herdrRT != nil && herdrSvc != nil（herdr 路由组与 herdr 服务在 Go 启用，ALMA_GO_HERDR 默认开）', 'ALMA_GO_HERDR=0 或 herdr 组被 ALMA_GO_ROUTES 关掉 → 下方 Swarm / Lead / Board / Legion 四个全都不在 Go 注册', 'ALMA_GO_HERDR=1（传给 Node）'],
          ['第一层：Lead & Swarm & Board', 's.herdrRT != nil && s.herdrSvc != nil && 各自 Node 开关未设 "1"', 'ALMA_NODE_LEADS=1 / ALMA_NODE_SWARMS=1 / ALMA_NODE_BOARDS=1 → 单独把对应域退回 Node（electron/ 里的旧 Service）', 'ALMA_GO_LEADS=1 / ALMA_GO_SWARMS=1 / ALMA_GO_BOARDS=1'],
          ['第二层：Legion', '在第一层基础上额外要求 s.leads != nil（Legion 建立在 Lead 之上）', 'ALMA_NODE_LEGION=1，或者 Lead 退回了 Node（导致 s.leads==nil），Legion 也会跟着退回 Node', 'ALMA_GO_LEGION=1'],
          ['独立域：Bots', '不依赖 herdr，bots 路由组默认开启（registry group "bots"）', '可通过 ALMA_GO_ROUTES 排除 bots 组；Bots 的 HTTP 服务退回后，Bots 的 turn 依然只是普通 thread turn', '无独立 ALMA_GO_BOTS（由 routes 组控制）']
        ]
      },
      caveats: [
        '路由优先级与「路由数重叠」的误读：Node 的 noderoutes.json 里还留着 /api/lead（15 条）、/api/legion（38 条）、/api/boards（20 条）的记录——那是 Node 全量静态路由表，不代表这些请求会发给 Node。Go 前门先查自己的 Registry.Lookup（server.go 的 serve 流程），命中即由 Go 处理，所以 Go 启动日志里那 1194 条里的 18 条 lead、40 条 legion、33 条 boards、30 条 bots 才是真正应答者。',
        '本机确实有 herdr 编码 Agent 在跑：herdr-core serve（PID 3389）自 12-21 起常驻，daemon.log 里 /api/herdr 相关接口大量被调用（Go 接管 130 条 herdr 路由），说明「外部编码 Agent 干活 + Go herdr Runtime 管会话」是你这台机器的高频真实用法；只是 Lead/Legion/Board 的高级编排功能你目前用得较少（Legion 只有空小队、Lead 非活跃、Board/Swarm 未建）。'
      ],
      refs: [
        { path: 'server-go/internal/server/bots.go', line: 115, label: 'initBots 调用 bots.Register 注册全部 /api/bots 路由' },
        { path: 'server-go/internal/server/bots.go', line: 1098, label: 'StartBotTurn：组装 generate_response 帧调 Threads.StartTurn（内置 turn）' },
        { path: 'server-go/internal/server/bots.go', line: 444, label: 'askBotDispatch → personal.Agent.Dispatch（后台派遣 run）' },
        { path: 'server-go/internal/personal/turns.go', line: 1030, label: 'dispatchLocked：CreateThread 创建独立子线程运行后台任务' },
        { path: 'server-go/internal/server/g159_leadgo.go', line: 51, label: 'leadGoRegister 前置判断：s.herdrRT != nil && s.herdrSvc != nil && ALMA_NODE_LEADS!=1' },
        { path: 'server-go/internal/server/g159_leadgo.go', line: 56, label: 'lead.New 在 Go 实例化，adoptConfigStore 负责旧路径迁移合并' },
        { path: 'server-go/internal/server/g159_userdata.go', line: 45, label: 'adoptConfigStore：将 ~/.config/alma 下的旧 store 合并进 userDataDir 并改名 .moved' },
        { path: 'server-go/internal/server/g159_userdata.go', line: 22, label: 'userDataDir：默认 <DataDir>/<name>（ALMA_USER_DATA_DIR 可覆盖）' },
        { path: 'server-go/internal/server/g159_leadgo.go', line: 155, label: 'leadNodeOp：处理 Node 经 /__alma_go/lead-node 发来的反向查询' },
        { path: 'server-go/internal/server/g160_legiongo.go', line: 39, label: 'legionGoRegister 前置判断：s.leads != nil 且 herdr 在 Go' },
        { path: 'server-go/internal/server/g160_legiongo.go', line: 52, label: 'Legion AskLLM：Go 内直接调 toolgen + 模型流（不经 thread）' },
        { path: 'server-go/internal/server/g158_swarmgo.go', line: 34, label: 'swarmGoRegister：herdr 在 Go 时挂载 Swarm 服务' },
        { path: 'server-go/internal/server/g162_boardgo.go', line: 50, label: 'boardGoRegister：herdr 在 Go 时挂载 Board 服务' },
        { path: 'server-go/internal/server/g162_boardgo.go', line: 64, label: 'Board 存储文件 filepath.Join(dir, "boards.json")' }
      ]
    }
  ]
};
