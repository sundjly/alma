// Alma 项目架构与运行流程地图 — 架构数据
// 来源：基于 commit 6cfdd3ed5（package.json 0.4.3220）的真实代码、配置与本机运行状态核对。
// 分离说明：本文件只放静态数据；渲染与交互逻辑在 app.js。
window.ARCH_DATA = {
  meta: {
    title: 'Alma 项目架构与运行流程地图',
    version: '0.4.3220',
    commit: '6cfdd3ed5',
    inspectedAt: '2026-12-31 10:45 Asia/Kuala_Lumpur',
    liveFacts: [
      '本机 23001 监听者：/Applications/Alma.app/Contents/Resources/alma-server/go/alma-server（PID 7148，--daemon --port 23001）',
      'PID 7148 的子进程：runtime/alma-server lib/server.mjs serve（PID 7158，Node 后端）、lark-cli event consume im.message.receive_v1（PID 7447）、activity-helpers/alma-input-monitor、AlmaComputerUse daemon 等',
      'GET http://127.0.0.1:23001/api/health 返回 { status: "ok", daemon: true, version: "0.4.3220", goVersion: "0.4.3220" }',
      'daemon.log 本次启动记录："Go routes: 1194"、"database migrated in Go (new=false); opened before Node"，以及多次 [GoLazy] Node also needed 按需唤醒',
      'herdr-core serve（PID 3389）正在运行；~/.local/state/herdr-core/default/default.sock 存在',
      'SQLite（chat_threads.db）实测无 cron_jobs 表；Cron 实际读写 ~/.config/alma/cron/jobs.json 与 runs.json'
    ]
  },

  layers: [
    { id: 'client', name: '客户端与入口', hint: 'MyGo 桌面 / 浏览器 WASM / iOS / Android / CLI' },
    { id: 'edge', name: '后端前门与回退', hint: 'Go alma-server 占公开端口，未迁移部分代理给 Node 子进程' },
    { id: 'domain', name: '核心运行域（Go 主导）', hint: '会话 Hub、Turn 流、herdr、Cron、MCP、渠道桥、远端中继' },
    { id: 'support', name: '上下文与扩展能力', hint: 'Provider、Skills、Memory、Browser/IAB、ACP、Activity、分享卡片' },
    { id: 'data', name: '数据与持久化', hint: 'SQLite（Go/Node 双写）、JSON 文件、Markdown 记忆、Agent 会话 JSONL、桌面本地草稿' },
    { id: 'external', name: '外部进程与云服务', hint: '模型厂商、herdr-core / Agent CLI、飞书/Telegram、relay.alma.now、share.alma.now、MCP Server' }
  ],

  nodes: [
    // ---------------- 客户端与入口 ----------------
    {
      id: 'desktop-native', layer: 'client', x: 20, y: 80, w: 270, h: 148,
      title: '桌面原生 App（Go + MyGo）', subtitle: 'desktop-native/ · 0.4.491 起唯一桌面 UI',
      kind: '核心入口', confidence: 'fact',
      summary: 'GPU 绘制的原生桌面客户端（macOS/Windows/Linux）。启动后自己开窗口、装菜单托盘、管理 Sidecar，并通过 HTTP + WebSocket 与后端通信。它自己也承担了一部分后端职责（herdr 画面辅助、本地草稿存储、Z1RunAsNode 兼容旧 Electron 启动参数）。',
      responsibilities: [
        'main.go：单实例锁、旧 Electron 数据迁移、窗口创建、Sidecar 拉起或附着、退出清理',
        'internal/app/：聊天视图、Composer、Settings、Artifacts、herdr 面板、Board/Team 等全部桌面 UI',
        'internal/herdr/：herdr 终端画面、Chat 流、屏幕共享与远端桌面视图',
        'cmd/almapack/：打包各平台安装包、内置 Go alma-server + Node 运行时 + WASM Web UI'
      ],
      objects: ['本地 threadState（内存）', 'local_store JSON（草稿/本地偏好）'],
      refs: [
        { path: 'desktop-native/main.go', line: 26, label: 'main()：启动入口与窗口/Sidecar 编排' },
        { path: 'desktop-native/main.go', line: 127, label: 'sidecar.StartWith(Attach:true) 拉起后端' },
        { path: 'desktop-native/main.go', line: 142, label: 'a.Connect(s.BaseURL) 连接后端' },
        { path: 'desktop-native/internal/app/app.go', line: 305, label: 'app.New() 构造 App 状态' },
        { path: 'desktop-native/internal/app/view.go', line: 109, label: '(*App).View MyGo 根视图' },
        { path: 'desktop-native/internal/app/local_store.go', line: 1, label: 'local_store.go：草稿/本地偏好 JSON 落盘' }
      ],
      children: ['composer', 'desktop-ledger']
    },
    {
      id: 'web-wasm', layer: 'client', x: 20, y: 262, w: 270, h: 108,
      title: '浏览器 Web UI（WASM）', subtitle: 'desktop-native/main_js.go · GOOS=js GOARCH=wasm',
      kind: '客户端入口', confidence: 'fact',
      summary: '浏览器里运行的不是 React，而是同一份 MyGo 桌面代码编译成 WASM（WebGL 绘制）。没有本地后端、Sidecar、托盘或更新器，直接连当前页面所在 origin 的 alma-server。',
      responsibilities: [
        '复用 internal/app 的 UI 与状态逻辑，通过 webBuild / js build tag 切换平台能力',
        'pnpm build:web（almapack -web-only）产出 desktop-native/build/web，打包为 resources/web',
        'API 与 WS 都请求 location.origin（同源）'
      ],
      objects: ['内存态 threadState'],
      refs: [
        { path: 'desktop-native/main_js.go', line: 21, label: 'main()：a.Connect(location.origin)' },
        { path: 'package.json', line: 46, label: '"build:web": "cd desktop-native && go run ./cmd/almapack -web-only build/web"' }
      ]
    },
    {
      id: 'mobile-apps', layer: 'client', x: 20, y: 404, w: 270, h: 118,
      title: 'iOS / Android 原生 App', subtitle: 'ios-native/ (SwiftUI) · android-native/ (Compose)',
      kind: '客户端入口', confidence: 'fact',
      summary: '手机原生客户端，既看内置 Agent 对话（/ws/threads、ThreadLedger），也看 herdr 编码 Agent（/ws/herdr、/ws/herdr/chat）。离开局域网时通过 relay.alma.now 与桌面建立 E2E 加密隧道；同局域网可直连或走 RTC 直连。',
      responsibilities: [
        '与桌面同一套 ThreadLedger 规则（ios-native/Alma/Chat/ThreadLedger.swift 等）',
        'Relay/ 目录实现 E2E 握手、AEAD 加密帧、重连续传、局域网直连与 RTC 直连',
        '支持工具审批、AskUserQuestion、推送通知与 Live Activity'
      ],
      objects: ['ThreadLedger（Swift/Kotlin）', 'E2E 会话密钥'],
      refs: [
        { path: 'ios-native/Alma/Relay/RelayCrypto.swift', line: 1, label: 'iOS E2E 加密实现' },
        { path: 'ios-native/Alma/Relay/RelayTunnel.swift', line: 1, label: 'iOS Relay 隧道' },
        { path: 'ios-native/Alma/Networking/ThreadSocket.swift', line: 1, label: 'iOS /ws/threads 客户端' },
        { path: 'shared/lib/threadStateLedger.ts', line: 1, label: '跨端共享的 Ledger 参考规则' }
      ]
    },
    {
      id: 'cli-client', layer: 'client', x: 20, y: 556, w: 270, h: 108,
      title: 'alma CLI / TUI / 外部脚本', subtitle: '~/.local/bin/alma · bin/tui.mjs · headless cli.ts',
      kind: '客户端入口', confidence: 'fact',
      summary: '命令行入口（resources/cli/alma，桌面启动时由 Fa6InstallCLI 装到 ~/.local/bin/alma）。支持 alma thread send、alma cron、alma memory、alma browser 等子命令，主要通过 HTTP/WS 调用 23001 后端。Skills 也主要靠 Bash 调这个 CLI，而非内置工具。',
      responsibilities: [
        '把脚本、Skill、定时任务和用户终端操作转成对 alma-server 的 API 调用',
        'bin/tui.mjs（Ink 终端 UI）连接正在运行的 server',
        'alma-server 自身的 pair / status / update / chat 等非 serve 子命令'
      ],
      objects: ['CLI 参数与 JSON 输出'],
      refs: [
        { path: 'desktop-native/internal/sidecar/fa6_cli.go', line: 11, label: 'Fa6InstallCLI：安装 alma wrapper' },
        { path: 'electron/headless/cli.ts', line: 1, label: 'alma-server CLI 参数解析（pair/status/chat/update）' },
        { path: 'CLAUDE.md', line: 33, label: '"Core Architecture Principle: Skill-first"' }
      ]
    },

    // ---------------- 后端前门与回退 ----------------
    {
      id: 'go-front', layer: 'edge', x: 350, y: 182, w: 320, h: 150,
      title: 'Go alma-server（公开前门）', subtitle: 'server-go/cmd/alma-server · 默认监听 127.0.0.1:23001',
      kind: '核心入口', confidence: 'fact',
      summary: '打包版桌面、后台 daemon、以及独立运行的 alma-server 真正的网络前门。非 serve 子命令直接 exec 给 Node；serve 模式自己监听 23001，按 router.Registry 与组开关决定「Go 自己处理」还是「反向代理给 Node 子进程」。本机实测 Go 接管 1194 条注册路由。',
      responsibilities: [
        'ServeHTTP：OriginGuard 防网页跨站调用、Idempotency-Key 幂等去重',
        'serve：先处理带 X-Alma-Go-Secret 的内部桥接回调（/__alma_go/...），再分流 WebSocket 与 HTTP',
        'HTTP：Registry.Lookup 命中且组启用 → 交给 Go Handler；未命中或 Handler 返回 httpx.ErrDefer → Proxy 给 Node',
        'WS：特殊路径（terminal、IAB、herdr 等）优先处理，其次 LookupWS，最后代理给 Node /ws/...'
      ],
      objects: ['router.Registry', '组开关（ALMA_GO_ROUTES）', 'OriginGuard / Idempotency 缓存'],
      refs: [
        { path: 'server-go/cmd/alma-server/main.go', line: 323, label: 'main()：serve 与非 serve 分流' },
        { path: 'server-go/cmd/alma-server/main.go', line: 374, label: 'server.New(server.Config{...})' },
        { path: 'server-go/internal/server/server.go', line: 3237, label: '(*Server).ServeHTTP：origin guard + 幂等中间件' },
        { path: 'server-go/internal/server/server.go', line: 3710, label: 'serve()：WS 路由、Registry.Lookup、ErrDefer 回退' },
        { path: 'server-go/internal/router/router.go', line: 177, label: 'Registry.Lookup / LookupWS' },
        { path: 'server-go/internal/router/router.go', line: 245, label: 'ParseGroups(ALMA_GO_ROUTES)，默认 all' }
      ],
      children: ['go-lazy']
    },
    {
      id: 'sidecar-launch', layer: 'edge', x: 350, y: 30, w: 320, h: 126,
      title: 'Sidecar 拉起与附着策略', subtitle: 'desktop-native/internal/sidecar/',
      kind: '进程管理', confidence: 'fact',
      summary: '桌面端决定后端怎么启动。Attach=true 时先探测 23001 健康（含后台 daemon 认领 fa6ClaimInfo、崩溃残留回收 fa6ReapOrphan）；端口被不响应的进程占用则换 23002+；拉起后每 150ms 轮询 /api/health，退出后由 fa6Supervise 监督重启。',
      responsibilities: [
        'resolveBundle：打包包优先启动 go/alma-server（ALMA_GO_SERVER=0 可退回纯 Node）',
        'Resolve：开发目录（非 bundle）直接找到仓库根 bin/server.mjs，用 node 启动 —— 这条路径不会自动经过 Go 前门',
        '默认注入 ALMA_TOOL_APPROVAL=ask（headless 默认是 auto，桌面必须改成 ask 让 UI 弹审批）',
        '把密钥（safe-storage key）通过 EnvLater 注入后端环境'
      ],
      objects: ['sidecar.Server（BaseURL, Port, Owned, Daemon）', 'Launch{Name, Args, Env, GoServer}'],
      refs: [
        { path: 'desktop-native/internal/sidecar/sidecar.go', line: 103, label: 'StartWith：附着/换端口/启动/健康等待' },
        { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 92, label: 'Resolve：ALMA_SERVER_CMD > bundle > bin/server.mjs' },
        { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 124, label: 'resolveBundle：优先 go/alma-server' },
        { path: 'desktop-native/internal/sidecar/sidecar_launch.go', line: 112, label: '开发回退：node <repo>/bin/server.mjs（纯 Node）' },
        { path: 'desktop-native/internal/sidecar/sidecar.go', line: 179, label: 'ALMA_TOOL_APPROVAL=ask 默认值' },
        { path: 'desktop-native/internal/sidecar/daemon_spec.go', line: 1, label: '后台 daemon（launchd/systemd）配置生成' }
      ]
    },
    {
      id: 'node-child', layer: 'edge', x: 350, y: 504, w: 320, h: 145,
      title: 'Node alma-server（子进程与回退后端）', subtitle: 'electron/headless/server-entry.ts → APIServer · 私有随机端口',
      kind: '核心模块', confidence: 'fact',
      summary: '源码在 electron/ 目录下（历史命名），但运行方式是纯 Node（ALMA_HEADLESS=1），esbuild 打包成 bin/server.mjs。打包版里它是 Go 的子进程，监听私有端口，通过 ALMA_STDIN_WATCHDOG=1 在 Go 父进程死亡（stdin 关闭）时自动退出；同时通过带密钥的 /__alma_go/* 与 /ws/threads 桥接与 Go 双向调用。',
      responsibilities: [
        '承接 Go 尚未接管或主动 ErrDefer 的 HTTP 路由与 WebSocket（REST 全量兜底、渠道桥残余部分、部分工具/技能/分析逻辑）',
        'Go 不启动时（如开发态直接跑 bin/server.mjs）独立提供完整服务：Express API、/ws/threads、SQLite、CronService 等',
        'dropStrayGoGates：若没有 ALMA_GO_BRIDGE_SECRET，清掉环境里残留的 ALMA_GO_* 开关，防止误以为自己前面有 Go 而 404',
        '优雅退出：收到 SIGTERM 时并行停止 Computer Use helper 和聊天机器人（4s 预算），hardExit'
      ],
      objects: ['APIServer（electron/server.ts，约 4.76 万行）', 'activeGenerations（兼容路径）', 'GoTurnBridge（go-turn-bridge.ts）'],
      refs: [
        { path: 'electron/headless/server-entry.ts', line: 34, label: 'ALMA_STDIN_WATCHDOG stdin 看门狗' },
        { path: 'electron/headless/server-entry.ts', line: 41, label: 'dropStrayGoGates(process.env)' },
        { path: 'electron/headless/server-entry.ts', line: 67, label: 'serve()：new APIServer(options.port).start()' },
        { path: 'electron/headless/go-gates.ts', line: 12, label: 'dropStrayGoGates 实现' },
        { path: 'electron/server.ts', line: 4362, label: 'export class APIServer' },
        { path: 'electron/server.ts', line: 36920, label: 'APIServer.start()' },
        { path: 'scripts/build-server.ts', line: 31, label: 'esbuild 打包 server-entry.ts → bin/server.mjs' }
      ]
    },
    {
      id: 'go-lazy', layer: 'edge', x: 350, y: 358, w: 320, h: 120,
      title: 'Lazy Node 与按需唤醒（G19 / G23）', subtitle: 'server-go/internal/server/lazy.go + nodechild',
      kind: '运行机制', confidence: 'fact',
      summary: 'Go 前门默认开启 Lazy Node（ALMA_GO_LAZY_NODE=0 关闭）：启动时 Node 子进程不一定立刻拉起，Go 先自己完成 schema 迁移、启动清理、提供 HTTP/WS 服务。只有遇到必须 Node 的事（未迁移路由、未原生化工具、特定桥调用、boot 时需要 Node 的服务）才 Demand 启动 Node；空闲一段时间后 Node 可被 Park 休眠。本机 daemon.log 有真实 [GoLazy] 唤醒记录。',
      responsibilities: [
        'lazyBootNeed：启动时判断哪些状态必须 Node（如遗留启用插件、待恢复 generation、部分渠道/录制器等）',
        'th.LocalHub = s.nodeIdle：Node 未运行时 /ws/threads 由 Go 本地 hub 直接服务，客户端连 WS 不再必然唤醒 Node',
        'nodechild.Supervisor.Need(ctx, reason)：带原因唤醒并等待 /api/health；nodeToolWakeWait 对工具唤醒上限为 2 分钟',
        'Node 起来后通过 Handover 机制把 Go 本地 hub 接管的客户端按序移交到 bridge socket，避免丢广播'
      ],
      objects: ['nodechild.Supervisor（Lazy, Demanded, Ready, Parks）', '唤醒原因统计（node-wakes）'],
      refs: [
        { path: 'server-go/internal/server/lazy.go', line: 37, label: 'G19 设计说明与默认开启条件' },
        { path: 'server-go/internal/server/lazy.go', line: 243, label: 'th.LocalHub = s.nodeIdle 本地 Hub 绑定' },
        { path: 'server-go/internal/nodechild/nodechild.go', line: 220, label: 'Supervisor.Need / WaitReady' },
        { path: 'server-go/internal/nodechild/nodechild.go', line: 397, label: 'runOnce：注入 ALMA_STDIN_WATCHDOG=1 启动 Node' },
        { path: 'server-go/internal/server/server.go', line: 2884, label: 'awaitHandovers：Node 唤醒后的 WS 广播交接' }
      ]
    },

    // ---------------- 核心运行域（Go 主导） ----------------
    {
      id: 'go-ws-hub', layer: 'domain', x: 730, y: 30, w: 340, h: 145,
      title: '/ws/threads Hub 与 Claim 控制器', subtitle: 'server-go/internal/threads/（ws.go, genctl.go, localhub.go）',
      kind: '核心模块', confidence: 'fact',
      summary: '负责所有内置 Agent 会话的实时连接。Node 未运行时 Go 用 localhub 直接接待客户端（发 generating_snapshot、处理无 turn 的停止、尝试 Idle Driver）；Node 在桥后面时，Go 通过一条到 Node /ws/threads 的 bridge socket 复用多个客户端（open/message/close envelope），并对 generate_response / steer_generation / stop_generation 做 claim、去重、steer 折叠与 supersede 控制。',
      responsibilities: [
        '连接握手：onOpen 等待 Node 注册该客户端（最多 10s）后才完成握手，保证生成快照先于后续广播到达',
        'genctl：B26 claimId 占用线程生成权；optimisticId 去重（senddedupe.go）',
        'localhub.onLocalMessage：Node 空闲时拦截本地可处理帧，其他帧缓存进 st.aq 后唤醒/转交 Node（attach）',
        '桥协议：Node → Go turn_run（把流式执行交回 Go Runner）、turn_aborted、row_insert 等；Go → Node turn_call / finish'
      ],
      objects: ['wshub.Channel / wshub.Client', 'clientState（local, attaching, aq 队列）', 'genreg.Registry（运行中 generation 镜像）'],
      refs: [
        { path: 'server-go/internal/threads/ws.go', line: 438, label: 'onMessage / dispatch / forward' },
        { path: 'server-go/internal/threads/ws.go', line: 505, label: 'onUpstream：处理 turn_run 等桥消息' },
        { path: 'server-go/internal/threads/ws.go', line: 812, label: 'Register：r.HandleWS("/ws/threads")' },
        { path: 'server-go/internal/threads/localhub.go', line: 291, label: 'onLocalMessage：Node 空闲时的本地接管与排队' },
        { path: 'server-go/internal/threads/genctl.go', line: 208, label: 'intercept：Go 对 send/steer/stop 的截获逻辑' }
      ]
    },
    {
      id: 'go-turn-runner', layer: 'domain', x: 730, y: 206, w: 340, h: 160,
      title: 'Go Turn Runner（流式推理循环）', subtitle: 'server-go/internal/turns/runner.go · turns/native*.go',
      kind: '核心模块', confidence: 'fact',
      summary: '内置 Agent 一次回复的执行引擎。ALMA_GO_TURNS 默认开启：模型流式调用（ai.StreamText，Go 版 AI SDK）、SSE 分片解析、thinking 签名、工具调用循环、watchdog（4 小时上限）、steering 插入、自动续写、重试退避都在 Go 协程里跑。工具执行按优先级分流：MCP（Go 直连）→ Native（Go 本地工具）→ Node（/turn/tool 回调）。',
      responsibilities: [
        '构造模型客户端：直接从共享 SQLite providers 表读 api_key/base_url（runner.go:452），凭证不经过 Node 下发',
        '工具分发（runner.go:3219 tool.Execute）：def.MCP → execMCP；def.Native 且满足 NativeInputs 条件 → execNative；否则 execInNode',
        'Go Native 工具覆盖广：Read/Write/Edit/Grep/Glob/Bash、Browser*（走 IAB）、WebFetch/WebSearch、Skill、ToolSearch、AskUserQuestion、Task、TaskOutput、run_script（Bun 沙箱）、Presentation* 等',
        '行写入与收尾本地化：streamrow.go（流式快照写库）、rowlocal.go（首行/停止行）、finalize.go（finalizeInGo 默认开）直接写 SQLite 并广播；不满足条件时走桥调用 Node'
      ],
      objects: ['turn 结构（turnId, ctx, cancel, modelOutputs, approvals）', 'UIMessage parts 流式累加器', 'TurnPrepareResponse（含 NativeTools 配置）'],
      refs: [
        { path: 'server-go/internal/turns/runner.go', line: 1, label: '包注释（注意：注释写的“全回 Node”已部分过时，见正文）' },
        { path: 'server-go/internal/turns/runner.go', line: 1321, label: '(*turn).run()：主循环、watchdog、finish 调用' },
        { path: 'server-go/internal/turns/runner.go', line: 452, label: '从 providers 表读取模型凭证' },
        { path: 'server-go/internal/turns/runner.go', line: 3219, label: 'tool.Execute：MCP → Native → Node 三级分流' },
        { path: 'server-go/internal/turns/runner.go', line: 3258, label: 'execInNode：POST /__alma_go/turn/tool' },
        { path: 'server-go/internal/turns/native.go', line: 79, label: 'execNative：Go 原生工具前置条件与 switch' },
        { path: 'server-go/internal/turnprep/native.go', line: 73, label: 'NativeToolsOff：ALMA_GO_NATIVE_TOOLS=0 关闭' },
        { path: 'server-go/internal/turns/finalize.go', line: 53, label: 'finalizeInGo：默认 true' }
      ],
      children: ['tool-approval']
    },
    {
      id: 'node-turn-prep', layer: 'domain', x: 730, y: 398, w: 340, h: 150,
      title: 'Node Turn 准备/工具壳与 Node 原生 Turn', subtitle: 'electron/server.ts prepareTurn · go-turn-bridge.ts',
      kind: '核心模块', confidence: 'fact',
      summary: '虽然流式循环搬到了 Go，Node 仍保留两大角色：① 在转发给 Go 的常规路径上由 goTurnBridge.begin → prepareTurn 做重上下文准备（记忆、技能、系统提示词、压缩、消息树上下文）并把结果以 turn_run 发给 Go；② 承接 Go 不愿/不能本地执行的工具壳（toolShell）、非原生 prepare 分支，以及 ALMA_GO_TURNS=0 或被 Idle/Node 回退时的完整 Node generateChatResponse。',
      responsibilities: [
        'handleThreadSyncClientMessage：steer 折叠（防并发流串气泡）、sendDedupe、模型解析（providerId:modelId）、无工具选择器客户端的默认工具解析',
        'prepareTurn：处理 edit/retry/regenerate 抢占、background-resume 折叠、personal/lead 上下文、写用户消息行（addMessageForTurn）',
        'prepareTurnRequest / streamTurn：构建完整 prompt、工具集、providerOptions，使用 Vercel AI SDK streamText',
        'Go 工具回调入口：/__alma_go/turn/tool（go-turn-bridge.ts 的 toolShell）、/__alma_go/turn/finish 等，带 X-Alma-Go-Secret 校验'
      ],
      objects: ['TurnContext / PreparedTurnRequest（chat-turn-context.ts）', 'BridgedTurn（go-turn-bridge.ts）'],
      refs: [
        { path: 'electron/server.ts', line: 22696, label: 'handleThreadSyncClientMessage：generate_response / steer / stop' },
        { path: 'electron/server.ts', line: 22910, label: 'ALMA_GO_TURNS=1 且来自 Go 桥时调 goTurnBridge.begin' },
        { path: 'electron/go-turn-bridge.ts', line: 1434, label: 'GoTurnBridge.begin：prepareTurn → kind:go/node/done' },
        { path: 'electron/server.ts', line: 28209, label: 'prepareTurn 实现（4.7 万行 server.ts 内）' },
        { path: 'electron/server.ts', line: 29122, label: 'prepareTurnRequestInSession' },
        { path: 'electron/server.ts', line: 32785, label: 'streamTurn（Node 版流式循环）' },
        { path: 'electron/server.ts', line: 31489, label: 'finalizeTurn（Node 版收尾）' }
      ]
    },
    {
      id: 'herdr-svc', layer: 'domain', x: 730, y: 738, w: 340, h: 155,
      title: 'herdr 服务（外部编码 Agent 管理）', subtitle: 'server-go/internal/herdr/ · 默认在 Go（G150）',
      kind: '核心模块', confidence: 'fact',
      summary: '管理 Claude Code、Codex、pi、OpenCode、Grok、agy 等外部编码 CLI 的会话（pane）。与内置 Agent 不同：herdr 会话的正文不在 chat_messages 表里，而是各编码 Agent 自己写的会话 JSONL。Alma 默认在 Go 侧跑 HerdrService：通过 Unix Socket JSON-RPC 与 herdr-core 通信，做 prompt 投递、权限问题识别、睡眠唤醒、账号故障切换、archive，并提供 /ws/herdr、/ws/herdr/chat、/ws/herdr/screen 推送。',
      responsibilities: [
        'HTTP：/api/herdr/rpc、/launch、/task、/answer、/archive、/follow、/handoff 等（G150 起默认 Go 路由）',
        'CallRouter.CallDirect：按 pane 所在位置路由到 herdr-core、Herdr.app 或远程机器；处理 worktree、额外目录、OpenCode 特殊提示投递',
        'agent.prompt 投递：CoreSource.agentPrompt（corecall2.go:551），失败时回退 paneSendText / TUI 输入模拟（pisend.go、promptWent）',
        'ChatStream（/ws/herdr/chat）：350ms tick 增量 tail 编码 Agent 的 JSONL 会话文件并推送结构化消息；识别屏幕权限提示并推手机'
      ],
      objects: ['Pane / Workspace（来自 herdr-core snapshot）', 'pane 外部会话文件（.claude/.codex/pi JSONL）', 'Alma 侧 herdr 归档与 sleep 元数据'],
      refs: [
        { path: 'server-go/internal/server/g136_herdrgo.go', line: 3, label: 'G136 注释：herdr 默认在 Go（G150）' },
        { path: 'server-go/internal/herdr/herdr.go', line: 164, label: 'herdr Service.Register 路由列表' },
        { path: 'server-go/internal/herdr/launch.go', line: 117, label: 'launchRoute：启动 claude/codex/pi 等 agent' },
        { path: 'server-go/internal/herdr/callroute.go', line: 154, label: 'CallDirect：agent.prompt / workspace.create 路由' },
        { path: 'server-go/internal/herdr/corecall2.go', line: 551, label: 'CoreSource.agentPrompt' },
        { path: 'server-go/internal/herdr/coreclient.go', line: 1, label: 'CoreClient：herdr-core Unix Socket JSON-RPC' },
        { path: 'server-go/internal/herdr/chatstream.go', line: 52, label: 'ChatStream：350ms JSONL 增量流' },
        { path: 'server-go/internal/herdrtranscript/claudesession.go', line: 43, label: 'ClaudeConfigDirs（~/.claude 等会话目录）' }
      ]
    },
    {
      id: 'cron-svc', layer: 'domain', x: 350, y: 850, w: 320, h: 140,
      title: 'Cron 定时调度服务', subtitle: 'server-go/internal/cron/ · 默认 Go 接管（Group="cron"）',
      kind: '后台任务', confidence: 'fact',
      summary: '按 cron 表达式、间隔或一次性时间触发任务。默认由 Go 的 cron.Service 调度（croner 定时器），任务与运行历史存 ~/.config/alma/cron/jobs.json 和 runs.json（不在 SQLite！SQLite 的 cron_jobs 只是旧版一次性迁移来源）。支持 isolated（独立新线程）与 main session（投到主会话）两种执行模式，结果可推送到 Telegram/飞书等渠道。',
      responsibilities: [
        '8 条 /api/cron 路由 + POST /api/cron/post-back（把 run 线程里的回复贴回原会话，带去重）',
        'executeIsolated：创建独立 chat_threads 行（经 Node 桥 thread create 或直接 DB），通过 WS 发 generate_response（source:"cron"）并监听 generation_completed/error',
        'handleWsMessage 用 cronRunId + cronAttemptId 匹配本次运行，防止把别的 turn 当成自己的结果',
        'recordRun 把状态写入 runs.json；失败按策略重试或发错误通知'
      ],
      objects: ['Cron Job（jobs.json）', 'Cron Run（runs.json，关联 threadId）'],
      refs: [
        { path: 'server-go/internal/cron/routes.go', line: 25, label: 'cron.Register 9 条路由' },
        { path: 'server-go/internal/cron/store.go', line: 12, label: 'store.go 注释：jobs.json / runs.json 整文件写入' },
        { path: 'server-go/internal/cron/store.go', line: 414, label: 'migrateJobs：仅从旧 SQLite cron_jobs 表迁移一次' },
        { path: 'server-go/internal/cron/run.go', line: 68, label: 'executeJobErr 分发执行模式' },
        { path: 'server-go/internal/cron/run.go', line: 122, label: 'generate：通过 WS 发 source:"cron" 的 generate_response' },
        { path: 'server-go/internal/cron/run.go', line: 172, label: 'executeIsolated 与 retryCount' },
        { path: 'server-go/internal/cron/postback.go', line: 40, label: 'routePostBack：跨会话投递与幂等' },
        { path: 'server-go/internal/server/g23_cron.go', line: 42, label: 'SelfStart(userConfigDir("cron")) → ~/.config/alma/cron' }
      ]
    },
    {
      id: 'mcp-service', layer: 'domain', x: 730, y: 926, w: 340, h: 125,
      title: 'MCP 连接管理（Go 托管）', subtitle: 'server-go/internal/mcpclient · mcpoauth · mcpservers',
      kind: '核心模块', confidence: 'fact',
      summary: 'MCP Server 连接默认在 Go 进程里建立与维护（stdio/SSE/HTTP、OAuth token 刷新），而不是在 Node 里。Node 子进程若收到 MCP 工具调用或状态查询，通过 ALMA_GO_MCP_URL 桥接回 Go（electron/server.ts:3573 mcpClientManager.useGoServer）。Turn 里标记了 def.MCP 的工具由 Go Turn Runner 直接 execMCP 调用。',
      responsibilities: [
        '管理 mcp_servers 表、OAuth token（mcp_oauth_tokens 表）和外部 MCP 子进程生命周期',
        'ALMA_GO_MCP_URL 注入：mcpChildEnv 告知 Node MCP 归属 Go；mcpclient/routes.go 注册 /api/mcp-* 路由',
        'Go 直接执行 MCP 工具：减少一次 Go→Node→MCP 的进程跳转',
        'MCP 资源变化通过 /ws/mcp-resources 推送'
      ],
      objects: ['mcp_servers（SQLite）', 'mcp_oauth_tokens（SQLite）', '外部 MCP Server 进程/连接'],
      refs: [
        { path: 'server-go/internal/server/mcp.go', line: 21, label: 'mcpChildEnv 注释：Node 不再自己连 MCP' },
        { path: 'server-go/internal/server/server.go', line: 2390, label: 'mcpclient.Register / mcpservers.Register' },
        { path: 'electron/server.ts', line: 3573, label: 'mcpClientManager.useGoServer(ALMA_GO_MCP_URL)' },
        { path: 'server-go/internal/turns/mcp.go', line: 73, label: '(*turn).execMCP：Go Turn 内直接调用 MCP' }
      ]
    },
    {
      id: 'channel-feishu', layer: 'domain', x: 20, y: 742, w: 270, h: 148,
      title: 'IM 渠道桥（飞书 / Telegram / 等）', subtitle: 'feishubridge · telegrambridge · discord · weixin · dingtalk',
      kind: '外部接入', confidence: 'fact',
      summary: '把外部聊天软件消息接进 Alma 会话并回发结果。飞书/Lark 与 Telegram 的 bridge「大脑」默认在 Go（feishubridge.Enabled: ALMA_NODE_FEISHU != 1），本机实测 Go 直接拉起了 lark-cli event consume 长进程。外部聊天与内部 thread 的绑定关系存在 SQLite channel_mappings 表。',
      responsibilities: [
        '飞书 transport.go：拉起 lark-cli event consume im.message.receive_v1，崩溃退避重启（5s→60s）、5 分钟静默健康检查',
        'turn.go：按 channel_mappings 找/建 thread，群里做 mention 过滤与历史上下文拼接，经 WS 发 generate_response',
        'reply.go：监听 /ws/threads 的 message_delta / generation_completed，累计文本并去重，deliverFor 把结果发回飞书',
        '注意「部分原语仍在 Node」：本地 Whisper 语音转写、少量线程写入等通过 Go→Node 回调完成'
      ],
      objects: ['channel_mappings（SQLite）', '飞书消息 ID / topic_id', 'ledger（本地状态 JSON）'],
      refs: [
        { path: 'server-go/internal/feishubridge/transport.go', line: 356, label: 'spawn lark-cli event consume im.message.receive_v1' },
        { path: 'server-go/internal/feishubridge/owned.go', line: 38, label: 'BotInGo() 默认条件' },
        { path: 'server-go/internal/feishubridge/mapping.go', line: 46, label: 'activeMapping：读写 channel_mappings' },
        { path: 'server-go/internal/feishubridge/turn.go', line: 159, label: '(*Bot).turn：飞书消息转 Alma turn' },
        { path: 'server-go/internal/feishubridge/turn.go', line: 323, label: 'b.wsSend("generate_response", data)' },
        { path: 'server-go/internal/feishubridge/reply.go', line: 19, label: 'handleWsMessage：消费流式输出' },
        { path: 'server-go/internal/feishubridge/reply.go', line: 356, label: 'deliverFor：deliver 回飞书（去重、文件、topic）' }
      ]
    },
    {
      id: 'mobile-relay-svc', layer: 'domain', x: 350, y: 680, w: 320, h: 140,
      title: 'Remote Access / Mobile Relay 客户端与隧道', subtitle: 'server-go/internal/mobilerelay/ · relaye2e',
      kind: '网络隧道', confidence: 'fact',
      summary: '桌面/服务器端主动出站连接 relay.alma.now（默认 wss），让外网手机无需公网 IP 就能连回本机。Go 侧 Runtime 持有主连接与历史配对码连接（支持多手机或旧配对码过渡）。收到手机帧后，Responder 在桌面侧完成 E2E 解密，然后把「解密后的明文内层 HTTP/WS 请求」回放到本机 127.0.0.1:23001，就像手机坐在本机一样。',
      responsibilities: [
        'mobilerelay.Client：连接管理、心跳、退避重连、Hedged Dial（竞速拨号）',
        'Responder：E2E 握手响应（P-256 ECDH + HKDF(code 作 salt) + AES-256-GCM），防中间人',
        '内层帧回放：解密后的内层 HTTP 请求打到 http://LocalAddr（responder.go:464），WS 拨到 ws://LocalAddr（responder.go:585），因此自然进入 Go 前门',
        '安全限制：单条 relay WS 消息上限 32MB（Cloudflare Durable Object 限制），内层帧预留 64KB 余量'
      ],
      objects: ['配对码（256-bit code）与 retired codes', 'relayConn 会话与 AEAD counter', 'mobile_push_devices（推送 token）'],
      refs: [
        { path: 'server-go/internal/mobilerelay/runtime.go', line: 1, label: 'Runtime：Go 侧持有 relay 连接（Node 只下发配置）' },
        { path: 'server-go/internal/mobilerelay/client.go', line: 475, label: 'connectLocked：出站 WSS 连接 relay' },
        { path: 'server-go/internal/mobilerelay/responder.go', line: 1, label: 'Responder：E2E 隧道响应端' },
        { path: 'server-go/internal/mobilerelay/responder.go', line: 464, label: '解密后回放到 http://<LocalAddr>' },
        { path: 'server-go/internal/mobilerelay/responder.go', line: 585, label: '内层 WebSocket 回放到 ws://<LocalAddr>' },
        { path: 'shared/lib/relayE2E/crypto.ts', line: 1, label: 'E2E 握手协议注释（P-256 / HKDF / AES-GCM）' },
        { path: 'server-go/internal/mobilepush/push.go', line: 176, label: 'push 帧经 relay 发给 APNs/FCM 通道' }
      ]
    },
    {
      id: 'tool-approval', layer: 'domain', x: 730, y: 580, w: 340, h: 125,
      title: '工具审批与 AskUserQuestion 调度', subtitle: 'server-go/internal/toolapproval · userquestion',
      kind: '人机交互', confidence: 'fact',
      summary: '决定 Bash / 写文件 / 电脑操作等危险工具能不能直接跑。桌面启动后端时注入 ALMA_TOOL_APPROVAL=ask（而非 headless 默认 auto）。审批策略支持自动规则、持久授权（tool_approval_grants 表）和弹卡片等用户点击；超时或无活动窗口时按拒绝处理（安全默认）。审批也可跨设备交给手机（/ws/handoff/tool-approvals）。',
      responsibilities: [
        'modeAllows / Decide：根据工具类型、命令分析和历史授权决定 auto-approve / ask / deny',
        'Bash 审批门（turns/bash_gate.go）：广播 approval-requested part，阻塞等待 Decide 结果，超时自动 deny',
        '手机与桌面共用 dispatcher；WS 断连或 turn 取消时清理 pending 请求',
        'AskUserQuestion：Go 原生工具入口连接 userquestion.Dispatcher，把选项卡推给桌面或手机'
      ],
      objects: ['Approval Request / Decision', 'tool_approval_grants（SQLite）', 'userquestion 请求'],
      refs: [
        { path: 'server-go/internal/toolapproval/mode.go', line: 87, label: 'modeAllows 判定授权规则' },
        { path: 'server-go/internal/turns/bash_gate.go', line: 356, label: 'bashGateGo 与超时拒绝文本' },
        { path: 'desktop-native/internal/sidecar/sidecar.go', line: 179, label: '桌面注入 ALMA_TOOL_APPROVAL=ask' },
        { path: 'server-go/internal/mobilerelay/responder.go', line: 53, label: 'HandoffApprovalPath / WS 路径' }
      ]
    },

    // ---------------- 上下文与扩展能力 ----------------
    {
      id: 'providers-models', layer: 'support', x: 1130, y: 336, w: 310, h: 118,
      title: 'Provider 与模型目录', subtitle: 'server-go/internal/providers · modelcaps · Go/Node 共用',
      kind: '支撑服务', confidence: 'fact',
      summary: '管理 OpenAI、Anthropic、Google、DeepSeek、OpenRouter、Azure、Copilot、claude-subscription、ACP 以及 custom OpenAI-compatible 等供应商。模型以 providerId:modelId 引用；api_key 存在 SQLite providers.api_key 列（多 key 以逗号拼接）。Go Turn Runner 直接从该表读 key 建模型客户端。',
      responsibilities: [
        '/api/providers CRUD、拉取/启停模型列表、models.dev 与 AIHubMix 目录预热',
        '模型能力（上下文窗口、视觉、reasoning）缓存于 model_capabilities_cache',
        '代理设置：系统代理经 systemProxy 解析，支持 HTTP/SOCKS'
      ],
      objects: ['providers（SQLite）', 'provider_models_cache / model_capabilities_cache'],
      refs: [
        { path: 'electron/database-schema.ts', line: 757, label: 'providers 表（含 18 种 type 枚举）' },
        { path: 'server-go/internal/providers/service.go', line: 225, label: '多 API key 存储格式' },
        { path: 'server-go/internal/turns/runner.go', line: 452, label: 'Go turn 读取 providers.api_key' }
      ]
    },
    {
      id: 'skills-svc', layer: 'support', x: 1130, y: 188, w: 310, h: 118,
      title: 'Skills 系统（Skill-first 核心）', subtitle: 'server-go/internal/skills + electron/skills + ~/.config/alma/skills',
      kind: '扩展机制', confidence: 'fact',
      summary: '项目的核心架构原则是 Skill-first：不给 Agent 加内置工具，而是让 Skill 通过 SKILL.md 教模型调用 CLI（Bash 执行 alma ... 或外部脚本）。Go 的 skills.Service 负责扫描多个目录（~/.config/alma/skills、~/.claude/skills、~/.codex/skills、~/.agents/skills、项目目录等）并提供 /api/skills 与 turn 内 Skill 工具解析。',
      responsibilities: [
        '多来源扫描与去重（personal、claude-code、codex、agents、marketplace、project）',
        'Skill body 按需读取与索引，避免全量塞进上下文',
        'Turn 中 Skill 工具默认走 Go native（nt.Skills 非空且非远端工作区时）',
        'afterturn 的 Skill 提取建议（从成功对话中沉淀新 Skill）'
      ],
      objects: ['skills 表（SQLite 元数据）', 'SKILL.md 文件'],
      refs: [
        { path: 'server-go/internal/skills/skills.go', line: 468, label: 'scanDir：扫描 5+ 类 skills 根目录' },
        { path: 'server-go/internal/skills/skills.go', line: 98, label: 'skills Register 路由' },
        { path: 'electron/skills/skillsManager.ts', line: 1, label: 'Node 侧 SkillsManager（历史与补充路径）' },
        { path: 'CLAUDE.md', line: 33, label: 'Skill-first 架构原则' }
      ]
    },
    {
      id: 'memory-svc', layer: 'support', x: 1130, y: 30, w: 310, h: 128,
      title: 'Memory 与 Persona（双层记忆）', subtitle: 'persona（文件记忆）+ memories（SQLite + 向量）',
      kind: '上下文能力', confidence: 'fact',
      summary: 'Alma 的“记忆”其实有两套并存：① 文件记忆（~/.config/alma/MEMORY.md、SOUL.md、USER.md、memory/YYYY-MM-DD.md），由 persona 包拼进系统提示词，模型自己也用 Read/Write 改它们；② 结构化/语义记忆（SQLite memories 表 + memory_embeddings sqlite-vec 向量索引），由后台提取、检索与 sleep 整理任务维护。',
      responsibilities: [
        'persona 包：读取 SOUL.md / USER.md / SECURITY.md / MEMORY.md / 日记并注入提示词（bot 可有独立目录）',
        'memories 包：/api/memories CRUD、向量+全文检索（retrieve.go）、记忆提取（extract.go）',
        'sleep 整理：默认在 Go（memories/sleep.go InGo()，ALMA_NODE_GEN_MEMORY=1 可关）',
        'incognito（无痕会话）关闭记忆注入与提取'
      ],
      objects: ['MEMORY.md / memory/*.md', 'memories / memory_archive / memory_sleep_runs（SQLite）', 'memory_embeddings（sqlite-vec）'],
      refs: [
        { path: 'server-go/internal/persona/persona.go', line: 1, label: 'persona 包：读取 USER/SOUL/SECURITY/MEMORY' },
        { path: 'server-go/internal/persona/persona.go', line: 246, label: '读取 SOUL.md 与 MEMORY.md' },
        { path: 'server-go/internal/memories/memories.go', line: 55, label: 'Group="memories"（默认 Go 路由）' },
        { path: 'server-go/internal/memories/sleep.go', line: 56, label: 'memory sleep InGo() 默认 true' },
        { path: 'electron/database-schema.ts', line: 967, label: 'memories 表' }
      ]
    },
    {
      id: 'browser-iab', layer: 'support', x: 1130, y: 484, w: 310, h: 118,
      title: '内置浏览器（IAB）与 Chrome Relay', subtitle: 'iabhost · chromerelay · electron/tools/iabManager',
      kind: '工具执行环境', confidence: 'fact',
      summary: 'Agent 的 Browser* 工具操作内置浏览器或用户的 Chrome（Chrome 扩展中继）。IAB 宿主跑在桌面 MyGo 进程或 Go 后端的浏览器桥中；Go Turn Runner 在拿到 nt.Browser 时通过 IABHost 接口直接驱动 BrowserOpen/Click/Eval 等，不必回 Node。',
      responsibilities: [
        '/ws/iab-host：原生 App 作为浏览器宿主接入（server.go:3695 特判）',
        '/api/iab/* 路由与 Chrome Relay（/ws/chrome-relay 扩展 socket）',
        'browser-use 动作审批与页面 DOM 读取'
      ],
      objects: ['IAB 页面/标签状态', 'IABHost 桥接口'],
      refs: [
        { path: 'server-go/internal/server/server.go', line: 3682, label: 'IAB WS 分支与 host/phone 路由' },
        { path: 'server-go/internal/iabhost/hub.go', line: 31, label: 'iab-host Group' },
        { path: 'server-go/internal/turns/native_browser.go', line: 441, label: 'browserRun：Go 调 IABHost' }
      ]
    },
    {
      id: 'acp-subagents', layer: 'support', x: 1130, y: 632, w: 310, h: 118,
      title: 'ACP 子代理与 Subagent 编排', subtitle: 'acphost · acpsession · turns/native.go (Task)',
      kind: 'Agent 运行时', confidence: 'fact',
      summary: '除了主对话自己的模型+工具循环，Alma 支持通过 ACP（Agent Client Protocol）把任务交给外部 agent 进程（如 claude-code-acp、agy-acp 等），以及 Task / 后台 subagent 派发。provider.type="acp" 时走 ACP 会话；普通模型通过 Task 工具派生子代理。',
      responsibilities: [
        'acphost / acpsession 管理 ACP 子进程启动、JSON-RPC stdio、权限请求与上下文窗口统计',
        'ALMA_GO_ACP_URL 告诉 Node ACP turn 归属 Go（acpenv.go）',
        'Task 工具在 Go native 开启且 Tasks.Ready() 时直接由 Go 派发；subagent 消息用 parent_tool_call_id 关联到父消息'
      ],
      objects: ['ACP session', '子代理消息（chat_messages.parent_tool_call_id）', 'agent_runs / agent_missions'],
      refs: [
        { path: 'server-go/internal/server/acpenv.go', line: 10, label: 'ALMA_GO_ACP_URL 归属开关' },
        { path: 'server-go/internal/acpsession/launch.go', line: 472, label: 'SpawnableCommand 子进程解析' },
        { path: 'server-go/ai/acp/client.go', line: 1, label: 'Go ACP JSON-RPC 客户端' },
        { path: 'server-go/internal/turns/native.go', line: 297, label: 'Task 工具 native 分支' }
      ]
    },
    {
      id: 'activity-recorder', layer: 'support', x: 1130, y: 780, w: 310, h: 118,
      title: 'Activity Recorder（屏幕活动记录）', subtitle: 'server-go/internal/activity + recorder',
      kind: '后台采集', confidence: 'fact',
      summary: '后台采集用户屏幕活动（截图、OCR、前台应用焦点、浏览器 URL/标题、输入事件元数据），整理成 sessions 与摘要供 Agent 检索（alma activity report）。打包桌面且开启 lazy 时默认在 Go 运行（g24_recorder.go recorderInGo）。本机实测有 Go 派生的 alma-input-monitor 与 alma-browser-tab 辅助进程。',
      responsibilities: [
        '定时截屏 + OCR（macOS Vision 等原生 helper），PII 过滤（pii.go）',
        '浏览器前台 tab URL/标题读取（AppleScript helper / Accessibility fallback）',
        '数据写入 SQLite activity_* 表与磁盘截图文件，超期滚动清理（rotator.go）'
      ],
      objects: ['activity_sessions / activity_snapshots / activity_ocr_frames（SQLite）', '截图文件'],
      refs: [
        { path: 'server-go/internal/server/g24_recorder.go', line: 71, label: 'recorderInGo 条件（native bundle + lazyOn）' },
        { path: 'server-go/internal/activity/recorder/browser.go', line: 1, label: 'AppleScript 读取浏览器标签' },
        { path: 'server-go/internal/activity/recorder/recorder.go', line: 1, label: 'recorder 主循环' }
      ]
    },
    {
      id: 'cards-share-client', layer: 'support', x: 1130, y: 928, w: 310, h: 118,
      title: '卡片与公开分享客户端（Cards）', subtitle: 'server-go/internal/cards/ · 上传至 share.alma.now',
      kind: '外部集成', confidence: 'fact',
      summary: 'Alma 的「分享页」不是把聊天直接公开，而是 cards 服务把内容打包成卡片/bundle、生成 OG 封面，上传到独立的 Cloudflare Worker（share.alma.now）或自建的 ALMA_SHARE_SERVER_URL。本地 SQLite 保存分享记录，支持密码、有效期、撤销。',
      responsibilities: [
        'POST /api/cards/share、PATCH/DELETE /api/cards/share 管理远端分享',
        '打包静态 HTML 资源、剥离本地敏感信息（bundle.go 注释）、渲染 OG 封面图',
        '支持用 Alma Account JWT 鉴权（由 share-server 通过 RPC service binding 校验）'
      ],
      objects: ['Card Share 记录', 'asset_manifest / content_hash'],
      refs: [
        { path: 'server-go/internal/cards/routes.go', line: 101, label: 'cards 路由（/api/cards/share 等）' },
        { path: 'server-go/internal/cards/store.go', line: 30, label: 'DefaultShareServerURL = https://share.alma.now' },
        { path: 'server-go/internal/cards/share.go', line: 155, label: 'ALMA_SHARE_SERVER_URL 覆盖逻辑' }
      ]
    },
    {
      id: 'teams-boards', layer: 'support', x: 1130, y: 1076, w: 310, h: 130,
      title: '多 Agent 协作：Bots / Lead / Legion / Board / Team', subtitle: 'bots · lead · legion · board · swarm · teamhost',
      kind: '协作编排', confidence: 'fact',
      summary: '仓库里还存在一整套多 Agent 协作层：Bot Room（多角色房间、各自独立 SOUL/记忆、orchestrator 分配发言权）、Lead（一个会话指挥其他线程）、Legion（带呼号军衔的常驻 agent 名册）、Board（看板式任务卡）、Team Workspace（跨成员共享线程，teamhost 可另开端口）。Go 与 Node 各自承担了其中一部分运行时（go 里有 board/lead/legion/swarm 包，electron 也有同名目录）。',
      responsibilities: [
        'Bot Room：turns/room 触发编排器分配成员 lane（hidden.go 对 UI 隐藏成员内部线程）',
        'Lead：contextFor 给 lead 会话注入专属受限工具与花名册（lead/hook.go 写 hooks）',
        'Board / Legion / Swarm：Go internal/server/g151-g162 系列文件处理默认路由与 tick',
        '注意：这一层模块众多、规则细节庞大，本次地图只画到模块级边界（详情见 docs/board.md、lead.md、legion.md）'
      ],
      objects: ['bots / bot_rooms / bot_room_members / bot_goals（SQLite）', 'agent_missions / agent_runs / agent_handoffs（SQLite）'],
      refs: [
        { path: 'server-go/internal/server/server.go', line: 1933, label: 'Dingtalk 与 bot/room 路由注册相邻区' },
        { path: 'electron/database-schema.ts', line: 1641, label: 'bots 与 bot_rooms 等表定义起点' },
        { path: 'docs/board.md', line: 1, label: 'Board 设计文档' },
        { path: 'docs/lead.md', line: 1, label: 'Lead 设计文档' },
        { path: 'docs/legion.md', line: 1, label: 'Legion 设计文档' }
      ],
      uncertain: [
        'Go 与 Node 在 Board / Lead / Legion / Swarm 各子任务上的运行时切换边界（idle 时 Go、特定 hook 时 Node）未逐条展开核对；需要读对应 g15x/g16x 文件与 contract 测试才能画精确时序。'
      ]
    },

    // ---------------- 数据与持久化 ----------------
    {
      id: 'sqlite-db', layer: 'data', x: 1500, y: 30, w: 290, h: 175,
      title: 'SQLite：chat_threads.db（Go + Node 共享）', subtitle: '<DataDir>/chat_threads.db · WAL 模式 · 核心真相库',
      kind: '数据存储', confidence: 'fact',
      summary: '最主要的持久化存储。Go（ncruces/go-sqlite3 WASM 驱动，注册 sqlite-vec + FTS5）和 Node（better-sqlite3 + Drizzle）同时打开同一个文件。默认启动顺序是 Go 先 schema.Migrate + startup.RunWith 再 openDB（G18b/G18c），Node 后启动时 createTables 幂等空跑。',
      responsibilities: [
        '会话与消息树：chat_threads（metadata 里存 activePath）、chat_messages（parentId/slotId/depth/parentToolCallId）',
        '账号与配置：providers（含 api_key）、app_settings（settings_data JSON 单行 id=default）、secrets（enc:/plain: 前缀加密值）、mcp_servers、mcp_oauth_tokens',
        '记忆与索引：memories、memory_embeddings（vec0）、messages_fts（FTS5）、reference_links、time_clue 系列表',
        '并发保护：WAL + busy_timeout=5000；Go 写事务用 BEGIN IMMEDIATE 避免读锁升级死锁；SQLite OOM（Wasm 512MB 上限）被 recover 成语句级错误而非崩进程（postmortem 506）',
        'DataDir 差异：macOS 桌面默认 ~/Library/Application Support/alma；开发/非桌面 Linux 路径按 electron-shim 或 store.DataDir 规则'
      ],
      objects: ['chat_threads', 'chat_messages', 'app_settings', 'providers', 'secrets', 'channel_mappings', 'memories'],
      refs: [
        { path: 'electron/database-sqlite.ts', line: 411, label: 'dbPath = userData/chat_threads.db；WAL/busy_timeout PRAGMA' },
        { path: 'electron/database-schema.ts', line: 539, label: 'chat_threads 与 chat_messages 表结构' },
        { path: 'server-go/internal/store/store.go', line: 22, label: 'DBFile = chat_threads.db；Open / WAL' },
        { path: 'server-go/internal/store/driver.go', line: 39, label: 'Go SQLite 驱动：sqlite-vec + FTS5 注册' },
        { path: 'server-go/internal/server/server.go', line: 2799, label: 'migrateSchema：Go 先于 Node 迁移' },
        { path: 'server-go/internal/msgtree/msgtree.go', line: 94, label: 'Insert / InsertTx：消息行与 activePath 原子事务' }
      ]
    },
    {
      id: 'fs-json-files', layer: 'data', x: 1500, y: 236, w: 290, h: 135,
      title: '文件系统 JSON / 配置状态', subtitle: '~/.config/alma/cron/*.json · herdr 状态文件 · mcp.json 等',
      kind: '数据存储', confidence: 'fact',
      summary: '并非所有配置都在 SQLite。Cron 的 jobs.json 与 runs.json 在 ~/.config/alma/cron/（本机已核实存在且今天 09:30 有写入）；MCP 常见配置入口 mcp.json、hooks.json、tasks.json 等文件变化也会触发 lazy Node 唤醒检查（g342_nodewakes.go）。飞书 bridge 另有本地状态 ledger JSON。',
      responsibilities: [
        'cron/jobs.json、cron/runs.json：整文件 JSON.stringify 覆盖写（与 Node 原实现保持一致，不用临时文件 rename）',
        '兼容迁移：仅当 jobs.json 无任务且 SQLite 存在旧 cron_jobs 表时迁移一次',
        '外部 CLI 自己的配置目录（~/.claude/settings.json、~/.pi/settings.json 等）由 herdr 读取'
      ],
      objects: ['jobs.json', 'runs.json', 'mcp.json / hooks.json'],
      refs: [
        { path: 'server-go/internal/cron/store.go', line: 18, label: 'jobsFile / runsFile / saveJobs' },
        { path: 'server-go/internal/server/lazy.go', line: 509, label: 'userConfigDir → ~/.config/alma/<name>' },
        { path: 'server-go/internal/server/g342_nodewakes.go', line: 128, label: 'wakeFiles 监控文件清单' }
      ]
    },
    {
      id: 'file-memory', layer: 'data', x: 1500, y: 402, w: 290, h: 125,
      title: 'Markdown 人格与记忆文件', subtitle: '~/.config/alma/SOUL.md · USER.md · MEMORY.md · memory/',
      kind: '数据存储', confidence: 'fact',
      summary: 'Agent 的“自我”与长期偏好直接以纯 Markdown 文件保存在用户配置目录，人和模型都能直接读写，跨会话持续存在。每天还有 memory/YYYY-MM-DD.md 日记文件。',
      responsibilities: [
        'SOUL.md：性格与身份；USER.md：owner 资料；MEMORY.md：精选长期记忆；memory/：每日流水',
        'skills/ 目录：个人技能（~/.config/alma/skills/<name>/SKILL.md）与 skills 扫描联动',
        '由 persona 包在每轮对话开始时读取并填充进系统提示词模板'
      ],
      objects: ['SOUL.md', 'MEMORY.md', 'memory/YYYY-MM-DD.md'],
      refs: [
        { path: 'server-go/internal/persona/persona.go', line: 246, label: 'SOUL.md 路径拼接' },
        { path: 'server-go/internal/persona/persona.go', line: 333, label: 'MEMORY.md 路径拼接' }
      ]
    },
    {
      id: 'herdr-jsonl', layer: 'data', x: 1500, y: 558, w: 290, h: 135,
      title: '外部 Agent 会话文件（JSONL）', subtitle: '~/.claude/... · ~/.codex/... · pi sessions 等',
      kind: '数据存储', confidence: 'fact',
      summary: 'herdr 托管的外部编码 Agent（Claude Code、Codex、pi、agy、OpenCode、Grok 等）各自维护自己的会话历史文件，不写入 Alma 的 chat_messages 表。Alma 通过进程扫描、lsof、herdr-core 元数据找到 session 文件，再由 herdrtranscript 按各 agent 格式解析。',
      responsibilities: [
        'herdrtranscript 下有专门的 parse_claude.go、parse_codex.go、parse_pi.go、agysession.go 等解析器',
        'ChatStream 记录 offset + inode（处理文件轮转/截断）做增量 tail',
        '因此「内置 Thread」和「herdr Pane」是两套生命周期和存储模型，不要在 DB 里找 Claude Code 的正文'
      ],
      objects: ['Claude JSONL 会话', 'Codex rollout / session 文件', 'pi session JSONL'],
      refs: [
        { path: 'server-go/internal/herdrtranscript/parse_claude.go', line: 1, label: 'Claude 会话行解析器' },
        { path: 'server-go/internal/herdrtranscript/parse_codex.go', line: 1, label: 'Codex 会话行解析器' },
        { path: 'server-go/internal/herdrtranscript/parse_pi.go', line: 1, label: 'pi 会话行解析器' },
        { path: 'server-go/internal/herdr/chatstream.go', line: 65, label: 'ChatStream offset / startIno 增量跟踪' }
      ]
    },

    // ---------------- 外部进程与云服务 ----------------
    {
      id: 'llm-cloud', layer: 'external', x: 1850, y: 80, w: 290, h: 120,
      title: 'LLM 提供商云端 API', subtitle: 'OpenAI / Anthropic / Google / DeepSeek / OpenRouter ...',
      kind: '外部服务', confidence: 'fact',
      summary: '模型推理请求由 Go Turn Runner（或回退时的 Node streamText）直接发往对应 provider 的 baseURL（含自定义网关、代理和 API 格式转换）。',
      responsibilities: [
        'SSE 流式响应解析、usage 统计、reasoning/thinking 块处理',
        '限流（429）、5xx、断流触发重试预算或模型 fallback'
      ],
      objects: ['HTTP/SSE 请求流', 'Token Usage'],
      refs: [
        { path: 'server-go/ai/stream_text.go', line: 1, label: 'Go 版 StreamText 实现' },
        { path: 'server-go/internal/turns/fetch.go', line: 1, label: 'Turn fetch 包装（代理、日志、重试判定）' }
      ]
    },
    {
      id: 'herdr-core-ext', layer: 'external', x: 1850, y: 252, w: 290, h: 125,
      title: 'herdr-core + 编码 CLI 进程', subtitle: 'herdr-core serve（本机 PID 3389）+ claude/codex/pi/...',
      kind: '外部进程', confidence: 'fact',
      summary: 'herdr-core 是独立于 Alma 运行的进程托管守护进程（本机已在运行，socket 在 ~/.local/state/herdr-core/default/default.sock），负责维护终端 PTY、窗口/标签布局、机器连接并运行 claude、codex、pi、agy 等编码 CLI。Alma 只是它的客户端（同时兼容 Herdr.app 布局与旧 herdr 后端）。',
      responsibilities: [
        'herdr-core 持有真实 PTY 与终端屏幕缓冲；编码 Agent 在 PTY 中运行并写各自的会话文件',
        'Alma 的 CoreClient 用 JSON-RPC 2.0（hello 后可切二进制帧：FrameData/FrameCredit/FrameClose/FrameResize）与它通信',
        'Alma 关闭不影响 herdr-core 里正在跑的编码任务；重开后可重新 attach 或从 JSONL 恢复'
      ],
      objects: ['herdr-core socket（default.sock）', 'PTY 屏幕与终端 channel', '外部 CLI 进程树'],
      refs: [
        { path: 'server-go/internal/herdr/coreclient.go', line: 26, label: '二进制帧协议（FrameData/FrameCredit 等）' },
        { path: 'server-go/internal/herdr/coreclient.go', line: 121, label: 'socket 候选选择' }
      ]
    },
    {
      id: 'im-platforms', layer: 'external', x: 1850, y: 430, w: 290, h: 120,
      title: '飞书 / Lark、Telegram 等平台', subtitle: 'lark-cli 事件总线 · Bot API · Discord Gateway',
      kind: '外部服务', confidence: 'fact',
      summary: '外部消息收发平台。飞书通过本机 lark-cli（独立二进制，非 Node 库）订阅 im.message.receive_v1 并调 OpenAPI 发消息；Telegram 走 Bot API 长轮询/webhook；Discord 用 discord.js。',
      responsibilities: [
        'lark-cli event _bus 维护长连接事件流（本机 PID 7447/7461 实测存在）',
        '消息 API 发送、topic/thread 回复、表情回应、文件上传下载'
      ],
      objects: ['im.message.receive_v1 事件', 'message_id / chat_id'],
      refs: [
        { path: 'server-go/internal/feishubridge/transport.go', line: 356, label: 'lark-cli event consume 命令行参数' },
        { path: 'server-go/internal/feishubridge/sends.go', line: 27, label: 'b.api 调飞书 OpenAPI' }
      ]
    },
    {
      id: 'relay-cloud', layer: 'external', x: 1850, y: 602, w: 290, h: 120,
      title: 'relay.alma.now 中继服务', subtitle: 'relay-server/ · 基于 alma-relay v1.10.0 · Cloudflare DO',
      kind: '外部服务', confidence: 'fact',
      summary: '位于公网的中继服务，只负责在手机和桌面之间转发加密字节流（WebSocket 房间配对 + 推送转发）。仓库内 relay-server/index.mjs 只是 `import "alma-relay/index.mjs"`，cloudflare/wrangler.jsonc 用于部署到 Cloudflare。',
      responsibilities: [
        '按 routing token（HKDF 从配对码派生，不暴露原始配对码）撮合手机与桌面连接',
        'E2E 模式下无法读取内层 HTTP/WS 内容（密钥由两端 ECDH 临时生成）',
        '承担 APNs/FCM 推送转发（手机后台收通知）'
      ],
      objects: ['Opaque relay frames', 'Push 通知（由 relay 发向 APNs/FCM）'],
      refs: [
        { path: 'relay-server/package.json', line: 15, label: '依赖 alma-relay v1.10.0 tarball' },
        { path: 'relay-server/index.mjs', line: 1, label: 'import "alma-relay/index.mjs"' },
        { path: 'shared/lib/relayE2E/crypto.ts', line: 81, label: 'deriveRoutingToken：HKDF 派生路由令牌' }
      ]
    },
    {
      id: 'share-cloud', layer: 'external', x: 1850, y: 774, w: 290, h: 120,
      title: 'share.alma.now（Worker + R2 + D1）', subtitle: 'share-server/src/worker.mjs · 独立公开分享站点',
      kind: '外部服务', confidence: 'fact',
      summary: '独立的 Cloudflare Worker：元数据存 D1（alma-shares-db 的 shares / rate_limits 表），静态资源与封面存 R2（alma-shares bucket），每小时 cron 清理过期数据。支持密码解锁、有效期和吊销，公开页面不依赖你的电脑在线。',
      responsibilities: [
        'POST /api/v1/shares 创建分享（写 D1 + R2）',
        'GET /<slug> 返回 HTML 外壳，/raw、/asset 返回内容；密码保护页与限速',
        '每小时触发器（wrangler.jsonc crons: ["0 * * * *"]）做过期/清理任务'
      ],
      objects: ['D1 shares 表', 'R2 对象（HTML 与静态资源）'],
      refs: [
        { path: 'share-server/wrangler.jsonc', line: 1, label: 'routes share.alma.now、R2、D1、crons 配置' },
        { path: 'share-server/schema.sql', line: 1, label: 'shares 与 rate_limits 表结构' },
        { path: 'share-server/src/worker.mjs', line: 1360, label: 'POST /api/v1/shares 入口' }
      ]
    },

    // ---------------- 桌面端子节点（展开 desktop-native 可见） ----------------
    {
      id: 'composer', parentId: 'desktop-native', layer: 'client', kind: '子模块 · 输入与发送', confidence: 'fact',
      title: 'Composer 与发送队列', subtitle: 'internal/app/composer_state.go',
      summary: '处理输入、附件、引用、斜杠技能、模型选择。点发送时先乐观插入本地气泡（optimisticId），然后经 WS 发 generate_response（带 optimisticId 到 metadata）。生成中再按 Enter：默认排队（cmpEnqueue），若 followUpBehavior="steer"（或 QuickChat / ⌘↩）则发 steer_generation 插入当前 turn。没有 key（新对话）时先 cmpCreateAndSend 建 thread。',
      objects: ['optimisticId（nextOptimisticID）', '草稿 draft', '待发队列'],
      refs: [
        { path: 'desktop-native/internal/app/composer_state.go', line: 1055, label: '生成中 steer 还是 enqueue 的分支' },
        { path: 'desktop-native/internal/app/composer_state.go', line: 1145, label: 'cmpPayload 构造 generate_response' },
        { path: 'desktop-native/internal/app/composer_state.go', line: 1182, label: 'cmpSend：乐观气泡 + sock.Send + 失败回滚草稿' }
      ]
    },
    {
      id: 'desktop-ledger', parentId: 'desktop-native', layer: 'client', kind: '子模块 · 状态对账', confidence: 'fact',
      title: 'ThreadLedger 对账与 WS 事件循环', subtitle: 'internal/ledger/ledger.go + app/events.go + api/socket.go',
      summary: '防止“流式消息消失/被旧快照覆盖”的核心防线（postmortem/011）。所有 WS 事件走 handleEvent：message_added/updated/delta 调 writeLive → ledger.MarkLiveWrite + Merge；删除走 removeMessages → AddTombstone（墓碑）。HTTP fetchThreadThen 在请求【开始前】记录 requestedAt，回来后 applySnapshot → ReconcileSnapshot：只有「已打墓碑」或「最后活跃写入早于本次请求」的消息才允许被快照移除。',
      objects: ['Ledger（liveWrites, tombstones, pathDropped）', 'SendKey（optimisticId 优先，保证换行不换动画）'],
      refs: [
        { path: 'desktop-native/internal/app/events.go', line: 18, label: 'handleEvent 事件分发（含 thread_generating reason!=reset 判断）' },
        { path: 'desktop-native/internal/app/events.go', line: 479, label: 'writeLive：MarkLiveWrite + ledger.Merge' },
        { path: 'desktop-native/internal/app/app.go', line: 838, label: 'fetchThreadThen：请求前捕获 requestedAt' },
        { path: 'desktop-native/internal/app/app.go', line: 922, label: 'applySnapshot → ReconcileSnapshot' },
        { path: 'desktop-native/internal/ledger/ledger.go', line: 307, label: 'Ledger.ReconcileSnapshot' },
        { path: 'desktop-native/internal/ledger/ledger.go', line: 65, label: 'SendKey：optimisticId 身份一致性（postmortem/364）' }
      ]
    },

    // ---------------- Go 前门子节点（展开 go-front 可见） ----------------
    {
      id: 'go-router-proxy', parentId: 'go-front', layer: 'edge', kind: '子模块 · 路由与代理', confidence: 'fact',
      title: 'Registry 匹配与 Reverse Proxy', subtitle: 'server-go/internal/router + proxy + nodebridge',
      summary: '决定每个请求去哪边。命中 Go 路由后先检查组开关和 goReady（30s 超时），非 lazyIdle 路由还会先确保 Node 已拉起；Handler 执行中若返回 httpx.ErrDefer（例如参数解析不敢保证与 Express 完全一致、或需要 Node 内存态），请求原封不动交给 s.Proxy 转给 Node。WS 未命中也走 s.Proxy（WebSocket 隧道转发）。',
      objects: ['Route{Method, Path, Group, WantBody, Handler}', 'httpx.ErrDefer 哨兵', 'X-Alma-Go-Secret（Go↔Node 内部鉴权）'],
      refs: [
        { path: 'server-go/internal/router/router.go', line: 1, label: '包注释：ErrDefer 语义' },
        { path: 'server-go/internal/server/server.go', line: 3739, label: '未命中路由 → s.Proxy.ServeHTTP' },
        { path: 'server-go/internal/server/server.go', line: 3763, label: 'goReady / lazyRoute 与 503 "Alma server is starting"' },
        { path: 'server-go/internal/server/server.go', line: 3779, label: 'ErrDefer 回退到 Proxy 的位置' }
      ]
    }
  ],

  edges: [
    // 客户端到 Go 前门
    { id: 'e-desk-sidecar', from: 'desktop-native', to: 'sidecar-launch', label: 'Attach 或拉起后端', kind: 'sync' },
    { id: 'e-sidecar-gofront', from: 'sidecar-launch', to: 'go-front', label: '打包版 exec go/alma-server（23001）', kind: 'sync' },
    { id: 'e-sidecar-node', from: 'sidecar-launch', to: 'node-child', label: '开发目录回退：node bin/server.mjs（不经 Go）', kind: 'sync', dashed: true },
    { id: 'e-desk-gofront-http', from: 'desktop-native', to: 'go-front', label: 'REST /api/*（建会话、拉历史窗口、设置、审批）', kind: 'sync' },
    { id: 'e-desk-gofront-ws', from: 'desktop-native', to: 'go-ws-hub', label: 'WS /ws/threads：generate_response / steer / stop；回传事件流', kind: 'ws', bidirectional: true },
    { id: 'e-web-gofront', from: 'web-wasm', to: 'go-front', label: '同源 HTTP + WS（浏览器托管在 alma-server）', kind: 'ws', bidirectional: true },
    { id: 'e-cli-gofront', from: 'cli-client', to: 'go-front', label: 'alma thread send / cron / memory 等 HTTP/WS 调用', kind: 'sync' },

    // 前门内部与 Node 子进程
    { id: 'e-gofront-nodeready', from: 'go-front', to: 'node-child', label: 'Lazy Node：未迁移路由 / ErrDefer / Node 工具时 Demand 唤醒并代理（X-Alma-Go-Secret）', kind: 'async' },
    { id: 'e-gofront-migrate', from: 'go-front', to: 'sqlite-db', label: '启动先迁移 schema（internal/schema）+ startup 清理 + WAL 读写', kind: 'data' },
    { id: 'e-node-sqlite', from: 'node-child', to: 'sqlite-db', label: 'better-sqlite3 + Drizzle 读写（幂等 createTables）', kind: 'data' },

    // WS hub 与 turn 执行
    { id: 'e-hub-turn-prep', from: 'go-ws-hub', to: 'node-turn-prep', label: '常规路径：桥 envelope message → generate_response（B3 begin/prepareTurn）', kind: 'async' },
    { id: 'e-prep-turn-run', from: 'node-turn-prep', to: 'go-turn-runner', label: 'turn_run（prepare 结果：systemPrompt/tools/NativeTools 配置）', kind: 'async' },
    { id: 'e-hub-idle-turn', from: 'go-ws-hub', to: 'go-turn-runner', label: 'Idle Driver：Node 未运行时 Go 本地构建 turn_run（RunPrepared）', kind: 'async' },
    { id: 'e-turn-node-tool', from: 'go-turn-runner', to: 'node-turn-prep', label: '非 Native/MCP 工具回退：/__alma_go/turn/tool 或桥 go_call', kind: 'sync', dashed: true },
    { id: 'e-turn-mcp', from: 'go-turn-runner', to: 'mcp-service', label: 'def.MCP：execMCP 直连 MCP Server', kind: 'sync' },
    { id: 'e-turn-approval', from: 'go-turn-runner', to: 'tool-approval', label: 'Bash/危险工具审批门（approval-requested → Decide）', kind: 'sync' },
    { id: 'e-turn-llm', from: 'go-turn-runner', to: 'llm-cloud', label: 'HTTPS SSE 流式模型调用（读 providers.api_key 鉴权）', kind: 'async', bidirectional: true },
    { id: 'e-turn-sqlite', from: 'go-turn-runner', to: 'sqlite-db', label: '消息行写入/流式更新/finalize（原生路径直写 SQLite + 事务）', kind: 'data' },
    { id: 'e-turn-broadcast', from: 'go-turn-runner', to: 'go-ws-hub', label: 'message_delta / message_added / thread_generating 广播', kind: 'async' },
    { id: 'e-hub-desk-events', from: 'go-ws-hub', to: 'desktop-ledger', label: 'WS 推送 → handleEvent → MarkLiveWrite / Merge', kind: 'ws' },
    { id: 'e-desk-http-fetch', from: 'desktop-native', to: 'go-front', label: 'fetchThreadThen 拉取 activePath 窗口（带请求前 requestedAt 对账）', kind: 'sync', dashed: true },

    // herdr
    { id: 'e-desk-herdr-http', from: 'desktop-native', to: 'herdr-svc', label: 'HTTP /api/herdr/rpc（agent.prompt 等）与 /launch', kind: 'sync' },
    { id: 'e-desk-herdr-ws', from: 'desktop-native', to: 'herdr-svc', label: 'WS /ws/herdr、/ws/herdr/chat、/ws/herdr/screen', kind: 'ws', bidirectional: true },
    { id: 'e-herdr-core', from: 'herdr-svc', to: 'herdr-core-ext', label: 'Unix Socket JSON-RPC（agent.prompt / pane.sendText / attach）', kind: 'async', bidirectional: true },
    { id: 'e-herdr-jsonl', from: 'herdr-svc', to: 'herdr-jsonl', label: '读取并 tail 外部 CLI 会话 JSONL（不经 chat_messages）', kind: 'data' },
    { id: 'e-herdr-core-jsonl', from: 'herdr-core-ext', to: 'herdr-jsonl', label: '编码 Agent CLI 运行并写自己的会话历史', kind: 'data' },

    // cron
    { id: 'e-cron-json', from: 'cron-svc', to: 'fs-json-files', label: '读写 jobs.json / runs.json（非 SQLite）', kind: 'data' },
    { id: 'e-cron-hub', from: 'cron-svc', to: 'go-ws-hub', label: '到期触发：WS 发 source:"cron" generate_response，监听完成事件', kind: 'async' },

    // channels
    { id: 'e-feishu-ext', from: 'channel-feishu', to: 'im-platforms', label: 'lark-cli event consume 收事件 / API 发消息', kind: 'async', bidirectional: true },
    { id: 'e-feishu-mapping', from: 'channel-feishu', to: 'sqlite-db', label: '读写 channel_mappings 绑定 chat ↔ thread', kind: 'data' },
    { id: 'e-feishu-hub', from: 'channel-feishu', to: 'go-ws-hub', label: 'WS generate_response（外部消息触发 turn）并订阅回复', kind: 'ws', bidirectional: true },

    // relay
    { id: 'e-mobile-relay-cloud', from: 'mobile-apps', to: 'relay-cloud', label: '出站 WSS（经公网 relay 配对）', kind: 'ws' },
    { id: 'e-relay-cloud-go', from: 'relay-cloud', to: 'mobile-relay-svc', label: '桌面出站 WSS 长连接（转发加密字节）', kind: 'ws' },
    { id: 'e-relay-e2e-local', from: 'mobile-relay-svc', to: 'go-front', label: 'E2E 解密后回放内层 HTTP/WS 到 127.0.0.1:23001', kind: 'sync' },
    { id: 'e-mobile-lan', from: 'mobile-apps', to: 'go-front', label: '同局域网直连 / LAN direct（不经公网 relay）', kind: 'sync', dashed: true },

    // memory / skills / context
    { id: 'e-turn-memory', from: 'go-turn-runner', to: 'memory-svc', label: '检索注入上下文 + 轮后记忆提取/sleep 整理', kind: 'async' },
    { id: 'e-mem-files', from: 'memory-svc', to: 'file-memory', label: '读写 SOUL/USER/MEMORY.md 与向量记忆表', kind: 'data' },
    { id: 'e-mem-sqlite', from: 'memory-svc', to: 'sqlite-db', label: 'memories 表与 memory_embeddings（vec0）', kind: 'data' },
    { id: 'e-turn-skills', from: 'go-turn-runner', to: 'skills-svc', label: 'Skill 工具解析 SKILL.md → 模型用 Bash 调 CLI', kind: 'sync' },
    { id: 'e-turn-browser', from: 'go-turn-runner', to: 'browser-iab', label: 'Browser* 原生工具 → IABHost / Chrome Relay', kind: 'sync' },
    { id: 'e-turn-acp', from: 'go-turn-runner', to: 'acp-subagents', label: 'provider=acp 或 Task 工具派生子代理', kind: 'async' },
    { id: 'e-acp-llm', from: 'acp-subagents', to: 'llm-cloud', label: '子代理进程各自调用模型', kind: 'async', dashed: true },
    { id: 'e-recorder-sqlite', from: 'activity-recorder', to: 'sqlite-db', label: '写 activity_* 表与 OCR FTS 索引', kind: 'data' },
    { id: 'e-share-upload', from: 'cards-share-client', to: 'share-cloud', label: 'HTTPS POST /api/v1/shares（卡片 HTML + 资源）', kind: 'sync' },
    { id: 'e-herdr-relay-push', from: 'herdr-svc', to: 'mobile-relay-svc', label: 'Agent needs-you 提醒：经 relay 推送手机', kind: 'async' },
    { id: 'e-approval-relay', from: 'tool-approval', to: 'mobile-relay-svc', label: '跨设备审批交接（/ws/handoff/tool-approvals）', kind: 'ws', bidirectional: true }
  ],

  objects: [
    {
      id: 'obj-thread', relatedNodes: ['go-ws-hub', 'go-turn-runner', 'sqlite-db', 'desktop-native'], name: 'Chat Thread（chat_threads）', store: 'SQLite：chat_threads',
      created: 'POST /api/threads（Go threadshttp.create，threadshttp.go:1293）或桌面 cmpCreateAndSend、Cron createThread、飞书渠道映射缺失时创建。',
      fields: 'id、title、model、workspace_id、is_generating、tools、skill_ids、metadata（关键：metadata.activePath 存当前分支的消息 ID 有序数组）。',
      relations: '属于一个 Workspace（可空）；通过 channel_mappings 绑定外部 IM 会话；包含多条 chat_messages。',
      lifecycle: '创建 → 追加消息更新 activePath → 可 fork/branch（parent_thread_id）、archive、进 thread_trash（回收站）或彻底删除。',
      writers: ['Go threadshttp / Go Turn Runner', 'Node databaseService（回退路径或特定桥操作）'],
      refs: [
        { path: 'electron/database-schema.ts', line: 539, label: 'chat_threads schema' },
        { path: 'server-go/internal/threadshttp/threadshttp.go', line: 1293, label: 'create handler' }
      ]
    },
    {
      id: 'obj-message', relatedNodes: ['sqlite-db', 'go-turn-runner', 'desktop-ledger', 'node-turn-prep'], name: 'Chat Message（chat_messages）与消息树', store: 'SQLite：chat_messages + thread.metadata.activePath',
      created: '用户发送时写 role=user 行（Go SaveTurnUser 或 Node addMessageForTurn）；模型回复创建 role=assistant 行并在流式过程中更新 parts。',
      fields: 'id、thread_id、parent_id（树父节点）、slot_id（同一逻辑位置的不同版本共享 slotId）、depth、parent_tool_call_id（子代理消息归属）、message（UIMessage JSON：parts 数组）、metadata（optimisticId、usage、attachments）。',
      relations: '一棵消息树（编辑/重试会在同 slot 生成新版本，截断 activePath 后追加新分支）；桌面端 Ledger 按 SendKey 对齐乐观行与服务端行。',
      lifecycle: '插入（事务更新 activePath）→ 流式 parts 更新 → finalize（state: streaming→done，未结算工具兜底标错）→ 删除/替换（原子事务，禁止先持久化截断再插新行）。',
      writers: ['Go msgtree.Insert / msgtree.InsertTx（单事务写行+改 activePath）', 'Go turns/streamrow.go / rowlocal.go / finalize.go', 'Node databaseService.addMessage / beginReplaceAtSlot（回退路径）'],
      refs: [
        { path: 'electron/database-schema.ts', line: 565, label: 'chat_messages schema' },
        { path: 'server-go/internal/msgtree/msgtree.go', line: 1, label: '消息树原子事务规则注释' },
        { path: 'server-go/internal/threadshttp/turn_user.go', line: 64, label: 'SaveTurnUser（含 replace 分支）' },
        { path: 'CLAUDE.md', line: 46, label: 'Thread Message State 9 条铁律' }
      ]
    },
    {
      id: 'obj-turn', relatedNodes: ['go-ws-hub', 'go-turn-runner', 'node-turn-prep'], name: 'Turn / Generation（运行态，非独立表）', store: '内存：Go genreg.Registry / turns.Runner；DB 镜像：chat_threads.is_generating',
      created: 'WS generate_response 到达，经 claim / prepareTurn 注册 generation 与 AbortController（或 Go turn context）。',
      fields: 'turnId、threadId、model、abortController/cancel、retry 计数、steering 队列、current assistant row id。',
      relations: '绑定一个 Thread；消费一个用户输入并产出一个（或续写多个）assistant message；可能触发 N 次子代理 Task。',
      lifecycle: 'claimed/preparing → running（is_generating=true，广播 thread_generating）→ finalize 完成 / stopped（用户 stop）/ error（进入重试预算或广播 generation_error）→ 释放 registry 槽位（is_generating=false）。',
      writers: ['Go genctl / genreg', 'Go turns.Runner', 'Node activeGenerations（Node 侧镜像/兼容）'],
      refs: [
        { path: 'server-go/internal/threads/genctl.go', line: 105, label: 'Go genreg 注册表' },
        { path: 'server-go/internal/turns/runner.go', line: 733, label: 'Runner.startWith 注册 turn 协程' }
      ]
    },
    {
      id: 'obj-pane', relatedNodes: ['herdr-svc', 'herdr-core-ext', 'herdr-jsonl', 'desktop-native'], name: 'herdr Pane / 外部编码会话', store: 'herdr-core 内存/快照 + 各 Agent JSONL 文件 + Alma 归档元数据（不在 chat_messages）',
      created: '用户在 herdr 面板启动 agent（/api/herdr/launch、tab.create/workspace.create、agent.start），由 herdr-core 创建 PTY 并启动 CLI。',
      fields: 'paneId（核心标识）、workspace_id、cwd、agent 类型（claude/codex/pi/...）、session 文件路径、screen 文本、permission prompt。',
      relations: '属于 herdr-core Workspace；可与 Alma 的 follow/handoff/board 任务关联；一个 pane 对应外部 CLI 的一个或多个 session 文件。',
      lifecycle: 'launch → idle / working / needs-input（权限提示解析）→ sleeping（Alma 主动休眠省资源）/ wake → archived（Alma archive）/ closed。',
      writers: ['herdr-core（真实进程与终端）', 'Go herdr.Service / Runtime（状态、prompt、归档元数据）'],
      refs: [
        { path: 'server-go/internal/herdr/launch.go', line: 117, label: 'launchRoute' },
        { path: 'server-go/internal/herdr/runtime.go', line: 1, label: 'Runtime 状态维护说明' }
      ]
    },
    {
      id: 'obj-cron', relatedNodes: ['cron-svc', 'fs-json-files', 'go-ws-hub'], name: 'Cron Job 与 Cron Run', store: 'JSON 文件：~/.config/alma/cron/jobs.json 和 runs.json（不是 SQLite！）',
      created: 'POST /api/cron/jobs、alma cron add、桌面 Cron 设置页，或 Bot routine。',
      fields: 'id、name、scheduleType（cron/every/once）、schedule、timezone、executionMode（isolated/main）、payload（prompt/model/delivery）、enabled。',
      relations: '每次运行产生一条 run（runId，关联新建的 isolated threadId 或主会话 threadId）；run 的消息 metadata 带 cronRunId / cronAttemptId。',
      lifecycle: 'enabled → 到点触发（skipReason 可跳过）→ 写 runs.json running → WS 驱动 turn → generation_completed 记录结果（可 post-back 到原会话）/ 失败重试或记 error。',
      writers: ['Go cron.Service（默认）', 'Node cronService（仅当 cron group 关闭 ALMA_GO_ROUTES=-cron）'],
      refs: [
        { path: 'server-go/internal/cron/store.go', line: 14, label: 'jobs.json / runs.json 持久化' },
        { path: 'server-go/internal/cron/run.go', line: 441, label: 'recordRun' }
      ]
    },
    {
      id: 'obj-mapping', relatedNodes: ['channel-feishu', 'sqlite-db'], name: 'Channel Mapping（外部聊天 ↔ 内部会话）', store: 'SQLite：channel_mappings',
      created: '外部 IM 首次来信且未找到 active 映射时 INSERT（feishubridge/mapping.go:92）。',
      fields: 'platform（feishu/lark/telegram/...）、external_chat_id、external_user_id、thread_id、is_active。',
      relations: '把一个外部聊天（或群里的用户/topic）映射到一个 chat_threads.id；解除绑定时 UPDATE is_active=0 而不物理删除。',
      lifecycle: 'active（is_active=1）→ 重绑/解绑（is_active=0）→ 新映射建立。',
      writers: ['Go feishubridge / channels / channelcontinue', 'Node 对应渠道 bridge（若启用在 Node）'],
      refs: [
        { path: 'electron/database-schema.ts', line: 948, label: 'channel_mappings 表' },
        { path: 'server-go/internal/feishubridge/mapping.go', line: 46, label: 'activeMapping 查询与 INSERT' }
      ]
    },
    {
      id: 'obj-provider', relatedNodes: ['providers-models', 'go-turn-runner', 'sqlite-db'], name: 'Provider 与 Secret', store: 'SQLite：providers、secrets、app_settings',
      created: '用户在 Settings 添加供应商（Go providers.Service POST/PUT）或写 secrets / mcp.json。',
      fields: 'providers：id、type、api_key（可多 key 逗号分隔）、base_url、models、enabled；secrets：encryptedValue（"enc:"+base64 系统钥匙串加密，或 "plain:" 降级）。',
      relations: 'Thread.model 用 "providerId:modelId" 指向 provider；Turn 运行时只读 provider 行拿凭证。',
      lifecycle: '配置 → 拉取模型列表缓存（provider_models_cache）→ 启用 → 运行时读取 api_key 调外部 API。',
      writers: ['Go providers.Service / settings.Service', 'Node providers 路由（代理回退时）'],
      refs: [
        { path: 'electron/database-schema.ts', line: 757, label: 'providers 表' },
        { path: 'electron/database-schema.ts', line: 1104, label: 'secrets 表（enc:/plain: 格式）' },
        { path: 'server-go/internal/settings/mutate.go', line: 52, label: 'app_settings 单行 JSON 更新' }
      ]
    },
    {
      id: 'obj-relay', relatedNodes: ['mobile-relay-svc', 'relay-cloud', 'mobile-apps', 'go-front'], name: 'Relay 配对与 E2E 会话', store: 'app_settings（relay 配置）+ 内存会话密钥 + mobile_push_devices 表',
      created: '用户在 Remote Access 开启配对（生成 256-bit code）或扫码配对手机；手机发起 __alma_e2e__ 握手。',
      fields: '配对 code、派生 routing token（HKDF）、双方临时 ECDH P-256 公钥（会话结束即弃）、HKDF 派生的双向 AES-GCM key 与递增 counter。',
      relations: '手机端 RelayTunnel ↔ 公网 relay.alma.now ↔ Go mobilerelay.Client / Responder；解密后内层请求与本地直接访问同源。',
      lifecycle: '未配对 → 监听/连接 relay → E2E 握手（hi → hi/cr → ok/ci，失败即中止防 MITM）→ 加密多路复用 → 断线重连（sync 续传窗口，20s 超时）→ revoke（写 mobile_revoked_devices）。',
      writers: ['Go mobilerelay.Runtime / Responder', '手机端 RelayCrypto / RelayTunnel'],
      refs: [
        { path: 'shared/lib/relayE2E/crypto.ts', line: 8, label: '握手时序注释' },
        { path: 'server-go/internal/server/server.go', line: 3850, label: 'mobile_revoked_devices 设备吊销检查' }
      ]
    }
  ],

  docDrift: [
    {
      doc: 'CLAUDE.md「Backend Architecture」「API Endpoints & WebSocket Architecture」',
      code: 'server-go/internal/server/server.go:374-1750（1194 条 Go 路由）、server-go/cmd/alma-server/main.go',
      diff: '文档说后端是 Express API Server（better-sqlite3 + Drizzle）在 23001 提供全部 /api 与 /ws。实际打包运行时是 Go net/http 前门监听 23001（本机实测注册 1194 条 Go 路由，含 /ws/threads），Node Express 只是私有端口子进程承接未迁移部分；Schema 迁移默认也由 Go 先跑。'
    },
    {
      doc: 'CLAUDE.md「The Electron shell is dead code: electron/main.ts, electron/preload.ts...」与 sidecar 包注释',
      code: 'git ls-files electron/main.ts electron/preload.ts → 文件不存在；desktop-native/internal/sidecar/sidecar.go 开头注释仍写 “the Node server the Electron app runs in its main process”',
      diff: 'electron/main.ts 和 electron/preload.ts 已经被删除，CLAUDE.md 仍说它们作为死代码存在；sidecar.go 和 threads/ws.go 开头的包注释也仍写着“turns run wholly in Node / Electron main process”，与当前 Go 默认执行 turn 的实现不符（代码注释滞后于实现）。'
    },
    {
      doc: 'README.md「ios-native / android-native … herdr GUI client」与 CLAUDE.md 架构段',
      code: 'README.md Repository layout 有 server-go 行；CLAUDE.md Core Structure 只写 Desktop=Go+MyGo、Backend=TypeScript on Node',
      diff: 'CLAUDE.md 的 Core Structure 完全没提 server-go（约 4500+ 个非第三方 Go 文件），容易让人以为后端迁移只停留在计划阶段；实际上 Go 已接管路由前门、/ws/threads Hub、Turn 流、herdr、Cron、MCP、飞书桥、Relay 等主干。'
    },
    {
      doc: 'server-go/internal/turns/runner.go:1-8 包注释',
      code: 'server-go/internal/turns/runner.go:3219-3256、native.go:79、finalize.go:53、streamrow.go:59',
      diff: '包注释写 “Node runs the tools (/__alma_go/turn/tool), writes the assistant row (/turn/row)… and finalizes (/turn/finish)”。当前实现里 MCP 工具 Go 直连、Native 工具 Go 本地执行，流式行写入、首行/停止行、finalize 在满足条件时都在 Go 内完成并直写 SQLite，只有未覆盖部分才回调 Node。'
    },
    {
      doc: '常见直觉：Cron 定时任务存在 SQLite 数据库里（旧版曾有 cron_jobs 表）',
      code: 'server-go/internal/cron/store.go:12-19,414-455；server-go/internal/server/lazy.go:509',
      diff: '当前 Cron 读写 ~/.config/alma/cron/jobs.json 与 runs.json；SQLite 里的 cron_jobs 表只用于一次性 migrateJobs() 迁移。本机实测 chat_threads.db 已无 cron_jobs 表，而 ~/.config/alma/cron/ 下两个 JSON 文件今天刚更新。'
    },
    {
      doc: '开发文档说 `cd desktop-native && go run .` 启动的是 alma-server',
      code: 'desktop-native/internal/sidecar/sidecar_launch.go:92-118（Resolve）',
      diff: '`go run .` 的桌面二进制不是 BundleDir 布局，Resolve() 走到第 112 行向上查找 `bin/server.mjs`，直接 `node bin/server.mjs` —— 这是纯 Node 后端（没有 Go 前门、没有 Go turn runner、没有 lazy Node），而且若 23001 已有后台 Go daemon 在跑，桌面会 Attach 到那个 Go daemon 上（本机正是这种 daemon 模式）。'
    }
  ],

  unknowns: [
    {
      title: '纯 Node 开发模式 vs Go 前门模式的实际占比',
      why: '静态代码确认了两条启动路径，但团队成员日常开发时 23001 端口上跑的到底是本机后台 daemon（Go）还是 `pnpm serve`（Node）取决于环境。',
      evidence: '运行 `lsof -nP -iTCP:23001 -sTCP:LISTEN` 看进程路径是 go/alma-server 还是 node/bin/server.mjs；看启动日志有没有 “Go server on http://... Go routes:”。'
    },
    {
      title: '特定 turn 在运行时走了「Go 本地 Native 工具」还是「回退 Node /turn/tool」',
      why: 'execNative 的前置条件非常多（native.go:80-125：插件 hook、personal gate、远端 workspace、Bun 沙箱是否就绪、工具是否被标 Native 等），单看静态代码无法预知每次调用的分支。',
      evidence: '抓后端 stdout 日志中 `[turns]`、`noteNodeWhy` 输出（或 daemon.log 中的 native why 统计），或在 tools 表/运行 trace 里看 tool 执行来源标记。'
    },
    {
      title: 'Idle Driver（Node 完全不启动跑完一轮）的命中比例',
      why: 'idleTurn 默认开启，但 idleBuild（server/idledrive.go:166 起）内部有大量不满足条件就交还 Node（`why != ""`）的检查，比如 QuickChat 特殊上下文、部分 lead、特定技能/记忆条件等。',
      evidence: '查看 daemon.log 中 `[GoLazy] wake` / `idle turn` 的 reason 分布，以及 `GET /api/server/node-wakes` 的统计端点。'
    },
    {
      title: 'IM 渠道里 Telegram / Discord / 微信在 Go 与 Node 间的实际归属（飞书已确认在 Go）',
      why: 'Telegram、Discord、WeChat 都有部分 brain/owned 包在 Go，但不同功能块受 nodeChannel() 和各 G 系列开关约束，本机只验证了飞书 Bot 在 Go 运行。',
      evidence: '查看 daemon.log 中对应渠道的启动日志、ps 查看子进程树，或读 telegrambridge/owned.go、discordbridge 的启动门控与 contract 测试。'
    },
    {
      title: 'Bots / Lead / Legion / Swarm / Board 在 Go 与 Node 间的细粒度运行时分工',
      why: '两套目录都有大量实现，Go 侧 idle 接管与事件 hook 条件分散在 g15x–g16x、lead_*、bot* 等几十个文件中，本次只核到模块级。',
      evidence: '逐个运行域跑 server-go/contract 里对应的 ct_* 契约测试，并检查 settings 开启状态与 Node lazy 唤醒日志。'
    }
  ]
};
