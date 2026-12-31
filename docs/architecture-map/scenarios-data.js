// Alma 项目架构与运行流程地图 — 关键场景与演示步骤数据
// 每个步骤字段：
//   nodes: 本步高亮的节点 ID（当前主节点放第一个，聚焦框优先对准它）
//   edges: 本步经过的连线 ID（须存在于 architecture-data.js）
//   kind: sync（同步调用）| async（异步任务/事件）| data（数据流/持久化）| ws（WebSocket 双向流）
//   confidence: fact（代码已确认）| inferred（基于代码依据的推断）
//   branches: 代码中实际存在的分支、回退、重试或错误处理
//   refs: 该步代码定位
window.SCENARIOS_DATA = [
  {
    id: 's1-native-chat',
    title: '场景 1 · 桌面发一条内置 Agent 消息并流式回复',
    shortTitle: '内置 Agent 对话',
    trigger: '用户在 MyGo 桌面输入框敲下「帮我查一下今天的日程」并按 Enter（普通新消息，非编辑/重试）。',
    summary: '演示默认打包架构下最核心的一条链路：MyGo → Go /ws/threads Hub →（Node 唤醒/prepare 或 Go Idle Driver）→ Go Turn Runner 流式调模型与工具 → SQLite 持久化 + WS 增量推送 → 桌面 ThreadLedger 对账上屏。全程解释「为什么有时 Node 根本没参与流式循环」。',
    steps: [
      {
        title: '输入框本地分流与乐观气泡',
        kind: 'sync', confidence: 'fact',
        nodes: ['composer', 'desktop-native'],
        edges: [],
        what: '用户在 Composer 按 Enter，桌面端先做本地判断：如果当前线程正在生成，根据 chat.followUpBehavior（默认 "queue"，快捷键 ⌘↩ 反转）决定是排队（cmpEnqueue）还是发 steer_generation 插入当前流；如果是普通空闲线程，进入 cmpSend。cmpSend 立即在内存生成一个 optimistic- 前缀的 id，构造带 metadata.optimisticId 的本地 user 消息插入列表，同时把 a.generating[threadId] 置为 true。',
        io: '读：draft、工具选择、模型选择（pickModelFor）。写：内存 threadState 乐观行、草稿清空。',
        branches: [
          '如果当前是 Bot Room（群聊机器人房间），不走单人排队逻辑，直接发 generate_response（composer_state.go:1053）。',
          'Quick Chat 窗口默认把后续输入 steer 进正在跑的 turn。'
        ],
        refs: [
          { path: 'desktop-native/internal/app/composer_state.go', line: 1055, label: '生成中 steer vs enqueue 分支' },
          { path: 'desktop-native/internal/app/composer_state.go', line: 1182, label: 'cmpSend 构造乐观行与 payload' }
        ]
      },
      {
        title: '通过 WS /ws/threads 发出 generate_response',
        kind: 'ws', confidence: 'fact',
        nodes: ['desktop-native', 'go-front', 'go-ws-hub'],
        edges: ['e-desk-gofront-ws'],
        what: '桌面 api.Socket 把 {type:"generate_response", data:{threadId, model, userMessage:{role, parts}, userMessageMetadata:{optimisticId, sentAtTimeZone}, tools, enabledMCPServerIds...}} 写到 /ws/threads。若 a.socket 为 nil 会直接返回；若异步写入失败，桌面端会 removeMessages 回滚乐观气泡（打墓碑）、恢复 generating 标志、把文字和附件退回输入框并弹 toast。',
        io: '发送：generate_response 帧（携带 optimisticId 作为全链路幂等键）。',
        branches: [
          '写入失败：撤回乐观气泡并恢复草稿（composer_state.go:1228-1255）。',
          '发送后一直没收到 echo（服务器确认）：watchOptimistic 定时器触发，先 fetchThread 查库，只有原 socket 已断线才用同一个 optimisticId 重发，避免制造重复消息。'
        ],
        refs: [
          { path: 'desktop-native/internal/api/socket.go', line: 184, label: 'Socket.Send' },
          { path: 'desktop-native/internal/app/events.go', line: 797, label: 'confirmOptimistic 与 watchOptimistic 防丢机制' },
          { path: 'server-go/internal/server/server.go', line: 3710, label: 'Go 前门 LookupWS("/ws/threads")' }
        ]
      },
      {
        title: 'Go 前门安全校验并交给 threads 服务',
        kind: 'sync', confidence: 'fact',
        nodes: ['go-front', 'go-ws-hub'],
        edges: [],
        what: 'WS 升级请求先经过 OriginGuard（拒绝网页 Origin 跨站打开本地 socket）和设备吊销检查（admitWS 查 mobile_revoked_devices），随后命中 threads.Group 注册的 /ws/threads Channel。如果是全新启动且 Node 子进程还没运行（Lazy Node 默认开启），Channel 的 Idle 回调发现 LocalOpen()=true，握手由 Go 的 localhub 直接完成（发 generating_snapshot），不会仅因为「打开了一个 WS」就启动 Node！',
        io: '建立/复用 wshub.Client；连接级状态存入 Service.ids / byID。',
        branches: [
          'Origin 不合法或非本机来源 → originguard.Refuse 直接拒绝。',
          '手机设备已被吊销（mobile_revoked_devices）→ 4403 device_revoked 关闭连接。',
          '若 Node 已经启动在桥后面，onOpen 会向 Node 发 {op:"open"} envelope 并阻塞等待 Node 回快照（最多 10s），保证先见快照再见广播。'
        ],
        refs: [
          { path: 'server-go/internal/server/server.go', line: 3797, label: 'admitWS 准入检查' },
          { path: 'server-go/internal/threads/ws.go', line: 371, label: 'onOpen 分支：localhub 或 Node bridge' },
          { path: 'server-go/internal/server/lazy.go', line: 243, label: 'Channel.Idle = th.LocalOpen 本地接待不唤醒 Node' }
        ]
      },
      {
        title: 'Go 去重、Claim 与本地/唤醒分流',
        kind: 'async', confidence: 'fact',
        nodes: ['go-ws-hub', 'go-lazy', 'node-child', 'node-turn-prep'],
        edges: [],
        what: 'dispatch 先按 (threadId, optimisticId) 查重（重复 send 且线程忙则丢弃），再做 claim（占用该 thread 的 generation 槽位，防同一对话并发跑两轮）。接着走 onLocalMessage：如果 Node 当前空闲（未启动），进入 idleSend 尝试由 Go 独立跑完这一轮（Idle Driver）；如果 IdleBuild 发现构建条件不满足，或者客户端已在 bridge 模式，则唤醒 Node 子进程（Child.Demand）并把帧按序转发给 Node 的 /ws/threads。',
        io: '读写：内存 genreg 槽位、claimId、clientState.aq 排队队列；可能触发 nodechild 启动。',
        branches: [
          '重复 optimisticId：Node answerDuplicateSend 查到已有行则只重发一次 message_added 作 ACK，不再跑新 turn。',
          '线程正在生成普通回复：服务端 steerActiveGeneration 会把这条输入折叠（steer）进当前 turn，避免两个流写进同一个气泡。',
          'Idle Driver 默认开启（ALMA_GO_IDLE_TURN != "0"）：若 idleBuild 成功，无需 Node 参与，直接执行下一步（跳到第 6 步分支逻辑）。'
        ],
        refs: [
          { path: 'server-go/internal/threads/ws.go', line: 459, label: 'dispatch：去重、claim、intercept、forward' },
          { path: 'server-go/internal/threads/localhub.go', line: 291, label: 'onLocalMessage / onLocalFrame' },
          { path: 'server-go/internal/threads/idleturn.go', line: 66, label: 'idleSend：Node 空闲时的本地尝试' },
          { path: 'server-go/internal/server/idledrive.go', line: 166, label: 'idleBuild 与交还 Node 的原因判断' }
        ]
      },
      {
        title: '分支 A（常规桥路径）：Node 做 prepareTurn，再把流交回 Go',
        kind: 'async', confidence: 'fact',
        nodes: ['go-front', 'node-child', 'node-turn-prep', 'go-ws-hub', 'go-turn-runner'],
        edges: ['e-gofront-nodeready', 'e-hub-turn-prep', 'e-prep-turn-run'],
        what: '帧经桥 envelope（{type:"__alma_go", op:"message", payload}）到达 Node，handleThreadSyncClientMessage 处理 retry 指向末尾 user 的转换、steer 折叠、解析 model（providerId:modelId），随后因为 ALMA_GO_TURNS=1 且来自 Go 桥 socket，调用 goTurnBridge.begin → Node 的 prepareTurn：写 user 消息行（或复用 Go 已写的行）、收集上下文/记忆/技能/系统提示词、准备压缩参数。prepareTurn 返回 kind:"go" 时，Node 通过桥发 turn_run 消息给 Go。',
        io: '创建/读取：SQLite chat_messages 用户行、chat_threads、providers、settings。发送：桥消息 turn_run。',
        branches: [
          'begin() 返回 kind:"done"（例如图片生成快捷路径已在 Node 内跑完）：直接结束，不再开流。',
          'begin() 返回 kind:"node" 且 adopted:false：回退由 Node 自己跑完整 generateChatResponse（即 Node 版 streamText 循环）。',
          '若返回 adopted:true：Node 已经接管该 turn，Go 不再插手。'
        ],
        refs: [
          { path: 'electron/server.ts', line: 22710, label: 'handleThreadSyncClientMessage 主分支' },
          { path: 'electron/server.ts', line: 21848, label: 'steer 折叠防并发流' },
          { path: 'electron/server.ts', line: 22910, label: 'goTurnBridge.begin 调用与三种 kind 分支' },
          { path: 'electron/go-turn-bridge.ts', line: 1434, label: 'begin() 实现' },
          { path: 'server-go/internal/threads/ws.go', line: 544, label: 'Go onUpstream 收到 turn_run → Turns.Run' }
        ]
      },
      {
        title: '分支 B（Idle Driver）：Go 完全不经 Node 构建 turn_run',
        kind: 'sync', confidence: 'fact',
        nodes: ['go-ws-hub', 'go-turn-runner', 'sqlite-db', 'memory-svc', 'file-memory'],
        edges: ['e-hub-idle-turn', 'e-turn-memory'],
        what: '当 Node 尚未启动且输入满足 Idle Driver 条件（普通 send 或 edit/retry/regenerate，不在 QuickChat/特殊上下文等排除项内），Go 的 idleBuild 直接读 SQLite、扫描 SKILL.md、读 MEMORY.md 等文件，在 Go 内存里拼出完整的 systemPrompt、工具目录（含 NativeTools 配置）和 TurnPrepareResponse，然后调用 RunPrepared(p) 启动 Go Runner，全程没有 Node 进程参与。',
        io: '读：SQLite（历史消息、设置、provider 元数据）、~/.config/alma/*.md、skills 目录。写：用户消息行、is_generating=true。',
        branches: [
          '构建中任何一步检查失败（idleBuild 返回非空 why）→ 丢弃未提交的 prepare 或带着已写用户行（preClaim）唤醒 Node 接管，绝不丢用户输入。',
          '准备期间用户按了 Stop → Guard 拦截第一次 isGenerating 写入，直接结束，不发出模型请求。'
        ],
        refs: [
          { path: 'server-go/internal/server/idledrive.go', line: 51, label: 'idleTurnEnabled 默认开启' },
          { path: 'server-go/internal/server/idledrive.go', line: 166, label: 'idleBuild 主流程' },
          { path: 'server-go/internal/server/idledrive.go', line: 393, label: 'idleRequest 在 Go 内构造 TurnPrepareResponse' },
          { path: 'server-go/internal/turns/runner.go', line: 718, label: 'RunPrepared 直接启动 Go turn' }
        ]
      },
      {
        title: 'Go Turn Runner 启动、读取凭证并调用模型',
        kind: 'async', confidence: 'fact',
        nodes: ['go-turn-runner', 'sqlite-db', 'llm-cloud'],
        edges: ['e-turn-llm'],
        what: 'Runner 为 turn 创建带超时和取消（context.WithCancel）的协程，设置最长 4 小时的硬超时 watchdog（等待用户审批/回答卡片的时间会被 AfterActive 扣除）。模型客户端直接从 SQLite providers 表读取 api_key、base_url、custom_headers 构造，随后发起流式请求（Go ai.StreamText）。',
        io: '读：providers.api_key（不经 Node 传递密钥）。网络：HTTPS SSE 请求。写：内存 parts 缓冲。',
        branches: [
          '凭证缺失/鉴权 401：模型流报错，进入重试/错误收尾判断。',
          '遇到 429、5xx、网络断流等瞬时错误：由重试外壳（retryShell / GenerationRetryBudget）按预算与退避重试；重试前广播 generation_retry 状态。',
          '用户主动 Stop：AbortController / context cancel 触发；取消信号被精确识别为用户停止时不进重试循环，防止“停了又自己跑起来”。'
        ],
        refs: [
          { path: 'server-go/internal/turns/runner.go', line: 452, label: 'dbModelWith 从 SQLite 读 api_key' },
          { path: 'server-go/internal/turns/runner.go', line: 1329, label: '4h maxGenerationTime watchdog' },
          { path: 'electron/server.ts', line: 34625, label: '（Node 回退路径对应逻辑）用户停止不重试判断' }
        ]
      },
      {
        title: '流式分片回推 + 工具调用循环（Native / MCP / Node）',
        kind: 'ws', confidence: 'fact',
        nodes: ['go-turn-runner', 'tool-approval', 'mcp-service', 'node-turn-prep', 'go-ws-hub', 'sqlite-db', 'desktop-ledger'],
        edges: ['e-turn-broadcast', 'e-turn-sqlite', 'e-turn-approval', 'e-turn-mcp', 'e-turn-node-tool'],
        what: '每收到文本/reasoning 增量，Go 累加到当前 assistant 消息并广播 message_delta（或批量 delta），同时按节流间隔把快照写进 SQLite（streamrow.go 原生路径）。模型发起 tool_call 时按顺序分流：① def.MCP → Go execMCP 直调 MCP Server；② def.Native → execNative 在 Go 内执行（Read/Edit/Bash/WebFetch/Browser 等，Bash 前先过 bashGateGo 审批）；③ 其余 → 回调 Node /__alma_go/turn/tool。工具结果作为 tool part 回到模型上下文，继续下一轮 streamText，直到模型不再调工具。',
        io: '读写：chat_messages 的 assistant parts、usage 统计；外部副作用：文件读写、Bash 子进程、MCP 服务、IAB 浏览器。',
        branches: [
          'Bash/危险工具需审批：广播 approval-requested 卡片，桌面或手机弹窗；超时/无活动窗口自动拒绝（denied），结果作为拒绝文本返回给模型。',
          'Native 工具不满足执行条件（如远程工作区未连、personal gate 拦截、未开 Bun）：execNative 返回 handled=false 并记录原因，自动落到 execInNode（若 Node 在休眠则先唤醒，上限 2 分钟）。',
          '运行中收到 steer_generation：steering 内容在下一步边界折叠进上下文，模型接着回答新指令（同气泡或后续部分）。'
        ],
        refs: [
          { path: 'server-go/internal/turns/runner.go', line: 2918, label: 'writeStream 流式快照写行' },
          { path: 'server-go/internal/turns/runner.go', line: 3219, label: 'tool.Execute 三级工具分流' },
          { path: 'server-go/internal/turns/native.go', line: 79, label: 'execNative 各 Native 工具分支' },
          { path: 'server-go/internal/turns/bash_gate.go', line: 356, label: 'bashGateGo 审批超时拒绝' },
          { path: 'server-go/internal/turns/streamrow.go', line: 59, label: 'streamRowInGo 默认开启' }
        ]
      },
      {
        title: 'Finalize 收尾：状态落库、usage 记录与完成广播',
        kind: 'data', confidence: 'fact',
        nodes: ['go-turn-runner', 'sqlite-db', 'go-ws-hub'],
        edges: ['e-turn-sqlite', 'e-turn-broadcast'],
        what: '模型流正常结束后，Go 发 fence 确保此前发给 Node 的消息都已被处理（保证顺序），然后执行收尾：把 reasoning/text part 的 state 从 "streaming" 改为 "done"，对卡在 input-streaming/input-available 的工具 part 做兜底结算（标错而不是空成功），合并 usage/token 速度/耗时元数据写入 assistant 行，触发标题生成、记忆/技能提取等 afterturn 钩子（各钩子有独立 Go/Node 开关），最后广播 message_updated、generation_completed、thread_generating(isGenerating:false)。',
        io: '写：chat_messages 最终 parts/metadata、usage_records（或桥给 Node 写）、chat_threads.is_generating=false。发：完成广播。',
        branches: [
          '若 outcome.finalizeByGo 不满足（特定图片行/特殊配置/ALMA_NODE_TURN_FINALIZE=1）：通过桥调用 Node finalizeTurn 收尾。',
          '异常或中止路径：走错误收尾（errorEndInGo 或 Node finalizeTurnError），区分「用户停止」与「真正错误」，只对后者发 generation_error。',
          'thread_generating:false 若带 reason:"reset" 只是状态重置同步，客户端不会当作「一轮结束」触发完成副作用（postmortem/012 铁律）。'
        ],
        refs: [
          { path: 'server-go/internal/turns/runner.go', line: 1362, label: 'fence 后构造 TurnFinishRequest' },
          { path: 'server-go/internal/turns/finalize.go', line: 53, label: 'finalizeInGo 与收尾工具结算' },
          { path: 'electron/server.ts', line: 31534, label: 'Node 版对应逻辑：settleUnfinishedToolPart 兜底' },
          { path: 'CLAUDE.md', line: 75, label: 'postmortem/012 reason !== reset 规则' }
        ]
      },
      {
        title: '桌面 ThreadLedger 对账上屏，乐观行平滑替换',
        kind: 'ws', confidence: 'fact',
        nodes: ['desktop-ledger', 'desktop-native', 'go-ws-hub', 'go-front'],
        edges: ['e-hub-desk-events', 'e-desk-http-fetch'],
        what: '桌面 api.Socket 收到 message_delta / message_added / message_updated / generation_completed，分发到 handleEvent。writeLive 先 MarkLiveWrite(messageId) 记录活跃写入时间戳，再调 ledger.Merge 合并；服务端的正式 user 行带有相同的 metadata.optimisticId，按 SendKey 替换掉占位气泡，列表行 key 不变所以不会二次播放浮入动画。若中途重新拉取 HTTP 快照（如断线重连、切回线程），applySnapshot 用请求开始前的 requestedAt 走 ReconcileSnapshot：只要某条消息在请求发出后有过活跃写入、或没被打墓碑，就绝不被旧快照删掉。',
        io: '读：WS 帧与 HTTP /api/threads/:id/messages 快照。写：UI threadState.Messages、accs 流式累加器。',
        branches: [
          '若发现快照会非法删掉本地消息（VanishGuard / FindIllegitimatelyLost 检测）：恢复丢失行并上报告警（测试与 PostHog 事件）。',
          'socket 断线重连采用 1s→8s 指数退避（api/socket.go），重连后 refreshAll 拉取活跃线程快照对齐。'
        ],
        refs: [
          { path: 'desktop-native/internal/app/events.go', line: 185, label: 'handleEvent：message_added / updated / delta' },
          { path: 'desktop-native/internal/app/events.go', line: 479, label: 'writeLive 与 SendKey 槽位替换' },
          { path: 'desktop-native/internal/app/app.go', line: 922, label: 'applySnapshot 对账入口' },
          { path: 'desktop-native/internal/ledger/ledger.go', line: 307, label: 'ReconcileSnapshot 墓碑与 requestedAt 判定' },
          { path: 'desktop-native/internal/ledger/ledger.go', line: 65, label: 'SendKey 规则' }
        ]
      }
    ]
  },

  {
    id: 's2-herdr-coding',
    title: '场景 2 · 给 Claude Code / Codex / pi 发任务并看进度',
    shortTitle: 'herdr 外部编码 Agent',
    trigger: '用户在桌面「编码 / herdr」面板选中一个 Claude Code（或 Codex、pi）会话，输入「修复登录页样式」并回车。',
    summary: '关键认知：herdr 管理的编码 Agent 不是跑在 Alma 的 turn loop 里！Alma 只是通过 herdr-core 往它们的终端里「敲字」，再靠读它们落盘的 JSONL 会话文件把对话「还原」出来显示。因此改 Alma 后端不会影响正在跑的编码 Agent。',
    steps: [
      {
        title: '桌面 herdr 面板发送 Prompt',
        kind: 'sync', confidence: 'fact',
        nodes: ['desktop-native'],
        edges: [],
        what: 'herdr 面板的输入框回车触发 hdcPrompt → hdcPromptBy → ChatBackend.Prompt(ctx, paneID, text)。ChatBackend.Prompt 首选调用 RPC("agent.prompt", {target: paneID, text})，POST 到当前 host 的 /api/herdr/rpc（远程 herdr 主机时 URL 是 /api/herdr-remote/<token>/<host>）。桌面端同时在本地状态里标记该 pane 正在提交。',
        io: 'HTTP POST /api/herdr/rpc {method:"agent.prompt", params:{target, text}}。',
        branches: [
          '如果 pane 是 pi 且 herdr 不支持/未走 agent.prompt（pi fallback），ChatBackend.Prompt 会回退到向终端模拟键入文本 + 回车（chat_backend.go:162 注释）。',
          '中断模式（用户点了打断发送）：带 interrupt 标志走终端按键序列而不是普通 prompt。'
        ],
        refs: [
          { path: 'desktop-native/internal/app/hdc_composer.go', line: 340, label: 'hdcPrompt → hdcPromptBy' },
          { path: 'desktop-native/internal/herdr/chat_backend.go', line: 168, label: 'ChatBackend.Prompt：agent.prompt 与回退' },
          { path: 'desktop-native/internal/herdr/chat_backend.go', line: 137, label: 'ChatBackend.RPC HTTP 调用' }
        ]
      },
      {
        title: 'Go herdr 路由接收与 RPC 分发',
        kind: 'sync', confidence: 'fact',
        nodes: ['go-front', 'herdr-svc'],
        edges: [],
        what: '请求到达 23001 Go 前门。默认 ALMA_GO_HERDR=1（G150 起默认），herdr 路由组注册在 Go Registry，且 Node 子进程收到 ALMA_GO_HERDR=1 后根本不挂载 registerHerdrRoutes（Node 收到这类路由会 404 或代理回 Go）。Service.RPC 先检查 phoneMayCall（手机端禁止某些高危 RPC），再进 CallRouter。',
        io: '解析 pane_id（规范化 "herdr:" 前缀）；检查调用来源（桌面 vs 手机）。',
        branches: [
          '若设了 ALMA_GO_HERDR=0：Go 不接管 herdr 路由，整体反代给 Node electron/herdr/index.ts（7800+ 行的 HerdrService）。',
          '手机端调用受限 method（phoneMayCall=false）→ 403 forbidden "not available from the phone"。',
          'RPC 内部报 dial error 且目标是 Node herdr 服务 → 返回 ErrDefer 让代理回退处理。'
        ],
        refs: [
          { path: 'server-go/internal/server/g136_herdrgo.go', line: 3, label: 'G136/G150 herdr 归属说明' },
          { path: 'server-go/internal/herdr/rpc.go', line: 73, label: 'Service.rpc 校验与分发' },
          { path: 'server-go/internal/server/g401_herdrnoroute.go', line: 4, label: 'Node 在 ALMA_GO_HERDR=1 下不挂 herdr 路由' }
        ]
      },
      {
        title: 'CallRouter 判断 pane 归属与特殊 Agent 规则',
        kind: 'sync', confidence: 'fact',
        nodes: ['herdr-svc'],
        edges: [],
        what: 'CallDirect 检查参数：OpenCode 会先看 opencodePrompt 能否特殊处理；若 pane 带远端机器标记则路由到远程 machine；若会话当前处于 sleeping（Alma 为了省资源挂起的会话），SleepCalls 会先唤醒它；检查 workspace 是否有额外工作目录（extra_dirs）并拼进参数。',
        io: '查内存 workspace 目录表、睡眠会话表、远端机器映射。',
        branches: [
          'pane 在另一台机器（remote machine）：转发到那台机器的 herdr-core（machine.exec 或远程 socket），不在本机执行。',
          'OpenCode prompt 已由 opencodePrompt 特判完成 → 直接返回 {typed:true}，不再走通用 agent.prompt。'
        ],
        refs: [
          { path: 'server-go/internal/herdr/callroute.go', line: 154, label: 'CallDirect 路由分支' },
          { path: 'server-go/internal/herdr/callroute.go', line: 208, label: 'agent.prompt 特判入口' }
        ]
      },
      {
        title: '经 Unix Socket JSON-RPC 交给 herdr-core',
        kind: 'async', confidence: 'fact',
        nodes: ['herdr-svc', 'herdr-core-ext'],
        edges: ['e-herdr-core'],
        what: 'CoreSource.agentPrompt 组装 herdr-core 的 JSON-RPC 调用，CoreClient 连接 ~/.local/state/herdr-core/default/default.sock（候选 socket 列表里第一个响应的），发送一行 JSON-RPC 2.0 请求。herdr-core 收到后找到该 pane 对应的 PTY，把文本写入终端并发送回车提交（含必要的 bracketed-paste 转义），同时唤醒/聚焦对应终端。',
        io: '本地 Unix Domain Socket 通信；外部副作用：herdr-core 管理的 PTY 收到按键输入。',
        branches: [
          'agent.prompt 返回不支持（method_not_found，例如 Herdr.app 内非 herdr-core 原生 pane）：降级走 paneSendText / paneSendKeys 模拟终端输入。',
          'herdr-core socket 连接失败或超时 → rpc 返回 5xx/超时错误给桌面，桌面提示发送失败并允许重试。'
        ],
        refs: [
          { path: 'server-go/internal/herdr/corecall2.go', line: 551, label: 'CoreSource.agentPrompt 实现' },
          { path: 'server-go/internal/herdr/coreclient.go', line: 104, label: 'CoreClient 连接与 JSON-RPC 帧' },
          { path: 'server-go/internal/herdr/callroute.go', line: 291, label: 'promptWent：确认文字真的提交进去了' }
        ]
      },
      {
        title: '外部 CLI 真正执行编码任务并写会话 JSONL',
        kind: 'data', confidence: 'fact',
        nodes: ['herdr-core-ext', 'herdr-jsonl'],
        edges: ['e-herdr-core-jsonl'],
        what: 'Claude Code / Codex / pi 在各自的 PTY 里接收用户输入，自行调用模型 API、执行自己的文件/终端工具（它们的权限确认在自己的 TUI 里弹出）。每产生一轮对话或工具结果，CLI 就把 JSON 行追加写到自己的会话文件（如 ~/.claude/projects/<slug>/<uuid>.jsonl、~/.codex/sessions/... 或 pi session 目录）——完全独立于 Alma 的 SQLite。',
        io: '写：外部 Agent 的 JSONL 会话文件、工作区代码文件。终端画面同步变化（屏幕缓冲在 herdr-core）。',
        branches: [
          'CLI 遇到权限确认（如允许运行命令吗？）：TUI 停在提示界面，herdr-core 屏幕内容出现特定特征。',
          '上下文满了 CLI 自动 compact：JSONL 文件里出现 compact 记录，herdrtranscript 有专门处理逻辑。'
        ],
        refs: [
          { path: 'server-go/internal/herdrtranscript/claudesession.go', line: 43, label: 'Claude 配置目录定位' },
          { path: 'server-go/internal/herdrtranscript/parse_claude.go', line: 1, label: 'Claude JSONL 解析' }
        ]
      },
      {
        title: 'Alma 增量 tail JSONL，通过 WS 推给所有订阅端',
        kind: 'ws', confidence: 'fact',
        nodes: ['herdr-svc', 'herdr-jsonl', 'desktop-native'],
        edges: ['e-herdr-jsonl', 'e-desk-herdr-ws'],
        what: '桌面打开某个 pane 的 Chat 视图时订阅 /ws/herdr/chat，Go 为其建立一个 ChatStream：每 350ms tick 一次，检查会话文件的 inode（是否被轮转替换）和 offset，只读新增字节，解析成 ChatItem（text、thinking、tool_use、tool_result、subagent 等），通过 WS 增量推给桌面。同时 /ws/herdr 推送 pane 列表快照和状态变化（working → idle）。',
        io: '读：JSONL 文件尾部字节。推送：/ws/herdr/chat 消息批次与 /ws/herdr 状态事件。',
        branches: [
          '文件被轮转（inode 变化）或截断：ChatStream 重置 offset 从头读取新文件。',
          'pi 会话支持 PiLiveFollow（pi 扩展实时跟随）：可在文件落盘前更快拿到流式内容（chatstream.go:66）。'
        ],
        refs: [
          { path: 'server-go/internal/herdr/chatstream.go', line: 52, label: 'ChatStream 结构与 350ms Tick' },
          { path: 'server-go/internal/server/g136_herdrgo.go', line: 58, label: 'herdrGoSocketPaths（/ws/herdr 三个路径）' },
          { path: 'server-go/internal/herdrtranscript/pilive.go', line: 1, label: 'pi 实时扩展跟随' }
        ]
      },
      {
        title: '权限确认回复与「需要你处理」手机推送',
        kind: 'async', confidence: 'fact',
        nodes: ['herdr-svc', 'mobile-relay-svc', 'mobile-apps', 'im-platforms'],
        edges: ['e-herdr-relay-push'],
        what: 'Alma 的 herdr Runtime 持续监控 pane 屏幕上的权限询问（ParsePermissionPrompt / numberedPrompt），一旦发现需要用户决策，在 /ws/herdr 上推送给桌面（桌面在消息上方画审批按钮条），并通过 OnAgentNeedsYou → mobilepush / mobile-relay 推送提醒到已配对的手机（绕过前台免打扰规则按用户偏好设置）。用户在桌面或手机点选项后，Alma 调 RPC 把对应数字键/回车发回 PTY。编码 Agent 全程不经过内置 Thread 的 chat_messages 表。',
        io: '推：手机推送（经 relay → APNs/FCM）与桌面审批卡。回：按键写回 herdr-core PTY。',
        branches: [
          '用户把该 workspace/tab 设了静音（mutes）：Muted 回调抑制提醒。',
          'AutoFailover 开启且识别到额度耗尽/封禁信号（FailoverSignal）：可自动切换到候选账号或备选 agent 继续任务。'
        ],
        refs: [
          { path: 'server-go/internal/herdr/alert.go', line: 46, label: 'ParsePermissionPrompt 权限提示解析' },
          { path: 'server-go/internal/herdr/runtime.go', line: 1, label: 'OnAgentNeedsYou / Muted / AutoFailover 说明' },
          { path: 'desktop-native/internal/app/hdc_bars.go', line: 399, label: '桌面 hdcPaneSt.readPrompt 屏幕提示识别' }
        ]
      }
    ]
  },

  {
    id: 's3-phone-relay',
    title: '场景 3 · 手机在 4G/外网下给电脑发消息',
    shortTitle: '手机外网 E2E 中继',
    trigger: '你的手机不在家里 Wi-Fi 下（例如 4G/5G），打开 Alma iOS App 给一个正在电脑上的对话发消息。',
    summary: '电脑藏在家里 NAT 后面没有公网 IP，怎么连？答案：电脑上的 Go 后端主动向公网 relay.alma.now 拉一条出站 WSS 长连接。手机把「HTTP/WS 请求」加密成字节块扔给 relay 转发，电脑收到后在自己的本地解密，再假装成本地请求打给 127.0.0.1:23001。',
    steps: [
      {
        title: '配置下发：启动 Relay Runtime 并出站连接公网',
        kind: 'async', confidence: 'fact',
        nodes: ['mobile-relay-svc', 'sqlite-db', 'relay-cloud', 'go-front'],
        edges: ['e-relay-cloud-go'],
        what: '开启 Remote Access 时配置存在 app_settings 的 relay 字段里（含 serverURL，默认 https://relay.alma.now、registrationKey / 配对 code 等）。Go 的 mobilerelay.Runtime 持有实际的出站连接 Client（Run 循环中维护），向 relay.alma.now 发起 WSS 连接并注册自己的 routing token（由配对码经 HKDF 派生，原始配对码不发给中继）。若已开启 Lazy Node，这一步连接本身由 Go 维持，Node 在空闲时不需要为了挂着 relay 而一直醒着。',
        io: '读：SQLite app_settings.relay 配置。网络：出站 WSS 连接到公网 relay。',
        branches: [
          '连接被挤占（同一配对码在别处上线，收到 REPLACED）：进入 onReplaced 状态，停止自动重连直到用户手动 reconnect，防止两台电脑互踢。',
          '连接超时/被拒（refused）：按策略退避重连并记录 Status.Error。'
        ],
        refs: [
          { path: 'server-go/internal/mobilerelay/runtime.go', line: 1, label: 'Runtime：Go 持有 relay 连接，Node 只下发配置' },
          { path: 'server-go/internal/mobilerelay/client.go', line: 475, label: 'connectLocked 与 target URL 校验' },
          { path: 'shared/lib/relayE2E/crypto.ts', line: 81, label: 'deriveRoutingToken 派生路由 ID' }
        ]
      },
      {
        title: '手机侧发起连接与 E2E 握手（防中间人）',
        kind: 'async', confidence: 'fact',
        nodes: ['mobile-apps', 'relay-cloud'],
        edges: ['e-mobile-relay-cloud'],
        what: '手机连上 relay 后，在配对的逻辑通道上发起 __alma_e2e__ 握手：手机生成临时 P-256 密钥对发 hi {epk_i, n_i} → 桌面 Responder 生成自己的临时密钥对 epk_r，计算 ECDH 共享密钥，并把「配对码 code」作为 HKDF 的 salt 混入密钥派生，回 hi {epk_r, n_r, cr}（cr 是密钥确认标签）→ 手机验证 cr，成功后回 ok {ci} 双向确认。',
        io: '交换：临时公钥与非加密确认码（无法推出会话密钥）；产出：双向独立 AES-GCM 密钥（c2s 和 s2c 分离）。',
        branches: [
          '任何人做中间人攻击（分别和手机、电脑建立 ECDH）：由于不知道高熵 256-bit 配对码 code，两边派生出的密钥不同，确认标签 cr/ci 校验失败，立即中止握手。',
          '每次会话都用新的临时密钥对（用完即弃），具备前向保密性（Forward Secrecy）。'
        ],
        refs: [
          { path: 'shared/lib/relayE2E/crypto.ts', line: 8, label: '完整握手时序与安全论证注释' },
          { path: 'server-go/internal/mobilerelay/responder.go', line: 1, label: '桌面端 Responder 角色' },
          { path: 'ios-native/Alma/Relay/RelayCrypto.swift', line: 1, label: '手机端对应握手实现' }
        ]
      },
      {
        title: '手机把内层 HTTP/WS 请求封装成密文帧经 relay 发送',
        kind: 'ws', confidence: 'fact',
        nodes: ['mobile-apps', 'relay-cloud'],
        edges: ['e-mobile-relay-cloud'],
        what: '隧道建立后，手机把「GET /api/threads」「WS /ws/threads」或发消息的帧当作内层协议数据，压缩（gzip，可选）、用 AES-GCM 加密并附带严格递增的帧计数器（防重放），封装进外层 WSS 消息发给 relay。relay（Cloudflare Durable Object，或自托管 Node 版）只做路由转发，看不到明文。',
        io: '内层：普通 Alma HTTP/WS 协议。外层：AEAD 密文帧。',
        branches: [
          '单条 WS 消息大小限制：托管 relay 单帧上限 32MB（超过会被以 1009 关闭整个 agent 连接），因此 tunnelMaxMessage 预留 64KB 余量用于头部和加密开销。',
          '弱网丢连接：手机端支持 ResumeRace（重连续传竞速），在 syncTimeout（20s）内对未确认帧窗口进行重同步。'
        ],
        refs: [
          { path: 'server-go/internal/mobilerelay/responder.go', line: 46, label: 'relayMaxMessage=32MB 限制由来（2026-11-26 事故注释）' },
          { path: 'server-go/internal/mobilerelay/responder.go', line: 54, label: 'syncTimeout 续传窗口' },
          { path: 'shared/lib/relayE2E/crypto.ts', line: 226, label: '单向 AEAD Stream（counter nonce）' }
        ]
      },
      {
        title: '桌面 Responder 解密并把请求「回放」到本机 23001',
        kind: 'sync', confidence: 'fact',
        nodes: ['mobile-relay-svc', 'go-front'],
        edges: ['e-relay-e2e-local'],
        what: '桌面 Responder 校验 AES-GCM tag 和帧序号后解出明文，解析出内层的 method、path、headers 和 body：如果是普通 HTTP 请求，就用 Go http.Client 向 "http://" + r.cfg.LocalAddr + path（即 127.0.0.1:23001）发起真实 HTTP 调用；如果是内层 WebSocket，就向 "ws://" + LocalAddr + path 建立本地 WS 连接。因此「手机从外网发来的请求」和「本机桌面发来的请求」在 Go 前门眼里几乎一样，走同一套 Registry、同一个 /ws/threads 服务！',
        io: '本机回环调用：HTTP/WS 到 LocalAddr（23001）。',
        branches: [
          '若请求带手机身份标记（FromPhone / X 头或隧道上下文），Go 会按手机权限限制部分危险操作（如 herdr phoneMayCall、或工具默认选择器缺省解析 resolveClientToolSelection）。',
          '响应体较大时启用流式响应窗口（ResponseWindowBytes 初始 256KB），按手机 ACK 滑动窗口避免弱网撑爆内存。'
        ],
        refs: [
          { path: 'server-go/internal/mobilerelay/responder.go', line: 464, label: 'http.NewRequest 回放到 LocalAddr' },
          { path: 'server-go/internal/mobilerelay/responder.go', line: 585, label: 'websocket.Dial 回放到 ws://LocalAddr' },
          { path: 'electron/server.ts', line: 22852, label: 'pickerless send：无工具选择器的手机自动套用默认工具' }
        ]
      },
      {
        title: '消息进入标准 Turn 链路（与场景 1 后半段完全一致）',
        kind: 'ws', confidence: 'fact',
        nodes: ['go-front', 'go-ws-hub', 'go-turn-runner', 'node-turn-prep', 'llm-cloud', 'sqlite-db', 'desktop-ledger', 'desktop-native'],
        edges: ['e-hub-turn-prep', 'e-turn-llm', 'e-turn-sqlite', 'e-hub-desk-events'],
        what: '内层 generate_response（手机端不带 tools/enabledMCPServerIds 选择器，服务端根据线程和默认设置补全）进入 Go /ws/threads Hub → Turn Runner → 模型与工具循环 → 写 SQLite。此时电脑屏幕前的桌面 App 如果开着同一个对话，也会同时收到广播（MarkLiveWrite 立即显示你的手机消息，气泡按 activePath 对齐）。',
        io: '同场景 1：写 chat_messages、更新 is_generating、多客户端广播。',
        branches: [
          '若电脑桌面正有同一对话在跑模型：手机发来的新消息按同一套 steer / queue 规则折叠或排队，绝不并发冲突。',
          '断网重连时桌面端与手机端各自用 ThreadLedger 对账，不会互相覆盖对方的消息。'
        ],
        refs: [
          { path: 'server-go/internal/threads/ws.go', line: 393, label: 'onOpen 标记 phone 字段并转发给 Node' },
          { path: 'desktop-native/internal/app/events.go', line: 185, label: '桌面实时收到手机发出的 message_added' }
        ]
      },
      {
        title: '流式结果加密回传手机；App 退后台时走推送唤醒',
        kind: 'async', confidence: 'fact',
        nodes: ['go-turn-runner', 'go-ws-hub', 'mobile-relay-svc', 'go-front', 'relay-cloud', 'mobile-apps'],
        edges: ['e-turn-broadcast', 'e-relay-e2e-local', 'e-relay-cloud-go', 'e-mobile-relay-cloud'],
        what: 'Turn 产出的 message_delta / generation_completed 经 Go Hub 同时发给桌面和内层回放 WS；桌面本地连接直接收，Responder 把发给内层 WS 的帧加密成 s2c AEAD 帧发回 relay 再推给手机。若手机已切后台断开内层隧道，需要提醒用户的重要事件（回复完成、工具审批、herdr 需处理）通过 mobilepush 包往 relay 发 {t:"push"} 帧，由 relay 调用 APNs（iOS）或 FCM（Android）推系统通知。',
        io: '在线：E2E 加密隧道推送。后台：relay → APNs/FCM 推送（token 存 mobile_push_devices 表）。',
        branches: [
          'relay 返回 token 失效/无法投递（HandleResult）：Go 自动从 mobile_push_devices 表删除死 token，避免后续无效发送。',
          '同一手机窗口期内的连续推送会被合并/节流（push.go hold 逻辑），防止刷屏。'
        ],
        refs: [
          { path: 'server-go/internal/mobilepush/push.go', line: 176, label: '构造 {t:"push"} 帧发给 relay' },
          { path: 'server-go/internal/mobilepush/push.go', line: 394, label: 'HandleResult：死 token 清理与 APNs 错误处理' },
          { path: 'server-go/internal/mobilerelay/responder.go', line: 36, label: 'ResponseWindowBytes 滑动窗口' }
        ]
      }
    ]
  },

  {
    id: 's4-cron-automation',
    title: '场景 4 · 定时任务自动触发并推送结果',
    shortTitle: 'Cron 定时自动化',
    trigger: '早上 09:00，Cron 表达式「0 9 * * *」到点触发（或用户在 UI/CLI 手动点 Run now）。',
    summary: '定时任务属于系统后台事件，不需要任何客户端在线触发。Go 进程里的 cron.Service 自己拿定时器到点触发，跑一个 source:"cron" 的内置 Turn，把运行历史写进 JSON 文件（不是 SQLite！），还可以把结果转发到 Telegram/飞书。',
    steps: [
      {
        title: '任务来源与存储：JSON 文件而非数据库表',
        kind: 'data', confidence: 'fact',
        nodes: ['cron-svc', 'fs-json-files'],
        edges: ['e-cron-json'],
        what: 'Go 启动时在 g23_cron.go 中调用 Cron.SelfStart(userConfigDir("cron"), tz)，目录解析为 ~/.config/alma/cron（若设了 ALMA_USER_DATA_DIR 则在其下）。调度器读取 jobs.json 加载启用任务，用 croner 库按 cron 表达式和时区（加载内嵌 tzdata 防 Windows 缺时区库）排好下一次触发时间。',
        io: '读：~/.config/alma/cron/jobs.json、app_settings（时区与 cron 默认超时配置）。',
        branches: [
          '仅当 jobs.json 没有任务且旧 SQLite cron_jobs 表存在时，才执行 migrateJobs() 一次性导入并写入 jobs.json（本机实测 chat_threads.db 已无 cron_jobs 表）。',
          'jobs.json 损坏无法解析：记录错误并从空数组开始（与 Node 原 CronService 容错行为一致）。',
          '改时区或用户改 cron 设置：SelfStart / Update 会重排 cron 定时器。'
        ],
        refs: [
          { path: 'server-go/internal/server/g23_cron.go', line: 42, label: 'SelfStart(userConfigDir("cron"))' },
          { path: 'server-go/internal/server/lazy.go', line: 509, label: 'userConfigDir 路径规则' },
          { path: 'server-go/internal/cron/store.go', line: 18, label: 'jobs.json / runs.json 读写与迁移' },
          { path: 'server-go/cmd/alma-server/main.go', line: 36, label: '_ "time/tzdata" 内嵌时区库防定时任务静默失效' }
        ]
      },
      {
        title: '到期触发与 skipReason 检查',
        kind: 'sync', confidence: 'fact',
        nodes: ['cron-svc'],
        edges: [],
        what: '定时器触发后进入 executeJob → executeJobErr。先查 skipReason(job)：任务是否 enabled、是否仍在运行中（同任务并发保护）、是否处于 snooze 状态等。通过检查后 startRun(jobId) 生成 runId、attemptID，在 runs.json 写入一条运行中记录并执行对应模式。',
        io: '写：runs.json（新增 running 状态 run）。',
        branches: [
          '手动触发 POST /api/cron/jobs/:id/run → routeRun 直接走同一 execute 入口，但检查逻辑与定时 tick 对齐。',
          '同一任务上一轮还没跑完：按 skipReason 跳过或排队（取决于任务配置与 running 检测）。'
        ],
        refs: [
          { path: 'server-go/internal/cron/run.go', line: 36, label: 'skipReason 跳过条件' },
          { path: 'server-go/internal/cron/run.go', line: 68, label: 'executeJobErr' },
          { path: 'server-go/internal/cron/run.go', line: 400, label: 'startRun 创建运行记录' }
        ]
      },
      {
        title: '执行模式选择：isolated 新会话 vs main session 主会话',
        kind: 'async', confidence: 'fact',
        nodes: ['cron-svc', 'node-child', 'go-front', 'go-ws-hub'],
        edges: ['e-cron-hub'],
        what: 'isolated 模式：通过 Go 桥调用 Node 的 thread create（createThread，run.go:151）创建一条独立 chat_threads 记录（标题取任务名），拿到 threadID 后调用 setRunThread 把它记到本次 run 上。main session 模式：找到 personal/主会话 thread（必要时等待主会话可派发窗口 waitForMainDispatch）。',
        io: '创建：chat_threads 行（Go 通过桥调 Node 创建，保证默认 workspace 等元数据与 Node 一致）。写：runs.json 关联 threadId。',
        branches: [
          'createThread 失败（例如 Node 子进程未就绪/桥断开）：本次 attempt 报错，进入失败处理与重试计数（executeIsolated 的 retryCount）。',
          'main session 正忙：waitForMainDispatch 等待分发窗口或按超时策略返回。'
        ],
        refs: [
          { path: 'server-go/internal/cron/run.go', line: 150, label: 'createThread 经桥建会话' },
          { path: 'server-go/internal/cron/run.go', line: 172, label: 'executeIsolated' },
          { path: 'server-go/internal/cron/run.go', line: 265, label: 'executeMainSession' },
          { path: 'server-go/internal/cron/run.go', line: 365, label: 'waitForMainDispatch' }
        ]
      },
      {
        title: '通过内部 WS 客户端发送 source:"cron" 的 generate_response',
        kind: 'ws', confidence: 'fact',
        nodes: ['cron-svc', 'go-ws-hub', 'go-turn-runner'],
        edges: ['e-cron-hub'],
        what: 'cron.Service 在 Go 进程内维护一个连到 /ws/threads 的 WS 客户端（wsConnect）。generate() 组装 userMessage（text part）和 metadata（sentAtTimeZone、cronRunId、cronAttemptId），source 设为 "cron"，发 generate_response。这条帧进入 Go WS Hub，和桌面发来的消息走同一个 Go Turn Runner（同样受 Idle Driver 或 Node prepare 分支影响），只是来源标记为 cron。',
        io: '发送：带 source:"cron" 与 cronRunId 的 WS 帧。触发：一个标准内置 Agent Turn。',
        branches: [
          'wsConnect 失败：立即返回 "WebSocket not connected" 错误，本轮记失败。',
          'cron job 本身设置了特定 model / reasoningEffort / mcpServers / tools：随帧携带覆盖默认值；否则由 pickModel 选默认模型。'
        ],
        refs: [
          { path: 'server-go/internal/cron/run.go', line: 122, label: 'generate 构造并发送 source:"cron" 帧' },
          { path: 'server-go/internal/cron/run.go', line: 553, label: 'handleWsMessage 跟踪活跃任务心跳与完成' }
        ]
      },
      {
        title: '监听完成事件（严格校验身份）与超时/重试',
        kind: 'async', confidence: 'fact',
        nodes: ['cron-svc', 'go-ws-hub', 'go-turn-runner'],
        edges: ['e-cron-hub', 'e-turn-broadcast'],
        what: 'cron.Service 持续读 WS 上的广播：收到 message_delta/message_added/thread_generating(true) 时更新对应 threadID 的 lastActivityAt（用于卡死超时检测）；收到 generation_completed / generation_error 时，先检查 info.settling 和 ownsGeneration(info, data)：必须 source==="cron" 且 cronRunId、attemptID 与本次运行完全一致（恢复的 run 则看 source==="recovery"），确保不会把同线程里用户手动聊的另一轮误当 cron 结果。',
        io: '消费：WS 广播流。更新：内存 active map 的 lastActivityAt 与 settling。',
        branches: [
          '匹配成功（completed）：spawn 异步协程 handleIsolatedJobResponse 读取 assistant 消息正文、recordRun 写成功结果到 runs.json，并从 active 移除。',
          'generation_error 或超时：onGenerationError 按任务超时/重试策略处理，可能发起下一轮 retry attempt（attemptID 递增）。',
          '服务端重启打断任务：启动时 Go 的 startup.RunWith 把卡在 is_generating 的 thread 重置并把上下文写入 .go-startup-reset.json / ResetEnv，恢复逻辑用 source:"recovery" 继续。'
        ],
        refs: [
          { path: 'server-go/internal/cron/run.go', line: 553, label: 'handleWsMessage 与 ownsGeneration 严格归属校验' },
          { path: 'server-go/internal/cron/run.go', line: 608, label: 'ownsGeneration 防串台' },
          { path: 'server-go/internal/server/server.go', line: 2829, label: 'startup.RunWith 启动时卡死会话重置与恢复交接' }
        ]
      },
      {
        title: '结果投递：写历史、IM 推送或跨会话 Post-back',
        kind: 'data', confidence: 'fact',
        nodes: ['cron-svc', 'fs-json-files', 'channel-feishu', 'im-platforms', 'sqlite-db'],
        edges: ['e-cron-json', 'e-feishu-ext'],
        what: '运行结果最终落到 ~/.config/alma/cron/runs.json（runCount、lastRunAt、lastRunResult 等同步回 jobs.json）。如果任务配置了 deliveryPlatform（telegram / discord / weixin / feishu / lark / dingtalk / plugin channel），通过对应渠道发送文本。另一个常见动作是 Post-back：cron 跑在自己的 isolated 线程里，用户希望结果回到原对话 —— 调用 POST /api/cron/post-back {messageId}，Go 读取 run 线程的这条 assistant 消息，插到目标会话里（先查 postedAlready 防重复投递，409 冲突表示可稍后重试）。',
        io: '写：runs.json、jobs.json（运行计数）；目标会话 chat_messages（post-back 时）；外部 IM 消息发送。',
        branches: [
          'IsSilentReply（如模型按约定回了静默标记）：跳过对外投递，不打扰用户。',
          'post-back 返回 409：调用方稍后重试；其他非 2xx 直接报错不盲目重试。'
        ],
        refs: [
          { path: 'server-go/internal/cron/run.go', line: 441, label: 'recordRun 落盘' },
          { path: 'server-go/internal/cron/postback.go', line: 40, label: 'routePostBack 状态码语义（409 可重试）' },
          { path: 'server-go/internal/cron/postback.go', line: 78, label: 'postBack 与 postedAlready 幂等检查' },
          { path: 'server-go/internal/cron/service.go', line: 322, label: 'deliveryPlatform 支持平台列表' }
        ]
      }
    ]
  },

  {
    id: 's5-feishu-bot',
    title: '场景 5 · 飞书机器人收到消息并回复（纯 Go 闭环）',
    shortTitle: '飞书/Lark 外部渠道接入',
    trigger: '同事在飞书里私聊你的 Alma 机器人（或在群里 @ 它），发了一句「帮我总结一下这个 PR」。',
    summary: '这条链路在本机已被实跑进程验证：Go 后端直接 spawn lark-cli 订阅飞书事件、在 Go 里查 channel_mappings 找/建会话、发内部 WS turn、再把模型回复发回飞书 —— 整个机器人生命周期不需要 Node 启动（少数特定原语除外）。',
    steps: [
      {
        title: 'Go 拉起并看护 lark-cli 事件消费者',
        kind: 'async', confidence: 'fact',
        nodes: ['channel-feishu', 'im-platforms'],
        edges: ['e-feishu-ext'],
        what: 'Go 侧 FeishuBridge 启用条件 Enabled()（ALMA_NODE_FEISHU != "1"）满足，且 BotInGo() 为 true 时，bot 生命周期由 Go 的 feishubridge 接管。transport.go 启动 lark-cli 子进程执行 event consume im.message.receive_v1 --as bot --quiet（通过 lark-cli 自带的 event _bus 长连接收飞书开放平台事件），逐行读 stdout 解析 JSON 事件。本机实测进程树：PID 7148（go/alma-server）→ PID 7447（lark-cli event consume）→ PID 7461（lark-cli event _bus）。',
        io: '子进程：lark-cli event consume；网络：lark-cli 与飞书服务器之间的 WebSocket 事件总线。',
        branches: [
          '消费者进程退出：按指数退避重启（首次 5s，最大 60s，consumerRestartFirst/Max）。',
          '健康检查（每 60s 一次）：若 5 分钟没收到任何消息（maxSilence），主动探活/重启消费者防静默断流；每 30 分钟做 idleProbe。',
          '若设了 ALMA_NODE_FEISHU=1 或其他 G20 Node 开关 → Bot 留在 Node（electron/channels/feishu-bot.ts），不走 Go。'
        ],
        refs: [
          { path: 'server-go/internal/feishubridge/transport.go', line: 356, label: 'lark-cli event consume 参数拼接' },
          { path: 'server-go/internal/feishubridge/transport.go', line: 38, label: '健康检查间隔、5 分钟静默与重启退避常量' },
          { path: 'server-go/internal/feishubridge/feishubridge.go', line: 57, label: 'Enabled() 默认 true' },
          { path: 'server-go/internal/feishubridge/owned.go', line: 38, label: 'BotInGo() 完整开关判定' }
        ]
      },
      {
        title: '消息过滤、去重与群聊规则（mention / topic）',
        kind: 'sync', confidence: 'fact',
        nodes: ['channel-feishu'],
        edges: [],
        what: 'transport 收到 im.message.receive_v1 后提取 chat_id、message_id、sender open_id、消息类型与文本（图片/文件/语音先下载到本地，语音可送语音转写）。在私聊直接处理；在群聊（isGroup）检查是否 @ 了机器人、回复的是否是机器人的消息，结合本地 ledger（chatLog 聊天记录缓存）和 group 规则判断要不要理会，并记录 skipped lines 避免重复处理。随后调用 handleMessage → turn(m)。',
        io: '写：本地 ledger 状态 JSON（消息历史与已回复 ID）、下载的附件临时文件。',
        branches: [
          '群里未 @ 机器人且不满足跟进回复条件：忽略（记入 skipped 缓冲，不触发模型）。',
          '同一条 message_id 已处理过（本地 ledger / turn 记录）：去重丢弃。',
          '语音消息转写：本地 Whisper 模型原语在 Node 或外部 whisper API（transport.go 中 whisperURL 等桥调用）。'
        ],
        refs: [
          { path: 'server-go/internal/feishubridge/transport.go', line: 1, label: '包注释：mention 过滤、群历史、skipped lines、附件下载与转写' },
          { path: 'server-go/internal/feishubridge/ledger.go', line: 219, label: 'ledger.add 记录与去重状态' }
        ]
      },
      {
        title: '查 channel_mappings 绑定内部 Thread（不存在则创建）',
        kind: 'data', confidence: 'fact',
        nodes: ['channel-feishu', 'sqlite-db'],
        edges: ['e-feishu-mapping'],
        what: 'bot 用 platform（"feishu" 或 "lark"，取决于品牌）+ external_chat_id + external_user_id（群里会拼入 topic/message 维度，mappingUserID，turn.go:116）查询 SQLite channel_mappings WHERE ... AND is_active = 1。找到则拿到 thread_id；没找到则创建一个新的 chat_thread，并 INSERT 一行 channel_mappings（is_active=1）。重绑/解绑走 is_active=0 软切换而不是删行，保留历史可追溯。',
        io: '读/写：SQLite channel_mappings、chat_threads。',
        branches: [
          '用户发 /reset 或 /new 类斜杠命令：handleCommand 处理（turn.go:428），更新 is_active=0 并新建绑定，让旧会话归档。',
          '映射指向的 thread 已被删除：查询或 turn 启动时发现 thread 不存在，重新创建映射。'
        ],
        refs: [
          { path: 'server-go/internal/feishubridge/mapping.go', line: 46, label: 'activeMapping SQL 查询' },
          { path: 'server-go/internal/feishubridge/mapping.go', line: 92, label: 'INSERT channel_mappings' },
          { path: 'server-go/internal/feishubridge/turn.go', line: 116, label: 'mappingUserID：群/topic 用户维度区分' },
          { path: 'server-go/internal/feishubridge/turn.go', line: 428, label: '斜杠命令处理' }
        ]
      },
      {
        title: '在 Go 内开内部 WS 发送 generate_response',
        kind: 'ws', confidence: 'fact',
        nodes: ['channel-feishu', 'go-ws-hub', 'go-turn-runner'],
        edges: ['e-feishu-hub'],
        what: 'Bot 持有连到本机 /ws/threads 的内部 WS 连接（wsSend），组装 model（来自 bot 默认或 settings 默认模型）、reasoningEffort（channelReasoningEffort 取渠道专属配置）、ephemeralContext（群历史上下文/回复目标）、userMessageMetadata 等，发出 generate_response。之后这条消息就汇入与桌面完全一致的 Go Turn 执行流（模型调用、工具执行、权限判断都在 Go Runner 中进行；若渠道 workspace 配了目录则在该目录上下文跑工具）。',
        io: 'WS 发：generate_response（source 与渠道相关标识）；内部维护 gen 状态（含 typing reaction、定时器）。',
        branches: [
          '目标 thread 当前已经在生成：走标准 steer 折叠或按渠道并发规则处理。',
          '用户在渠道侧发停止命令：映射到停止逻辑，取消正在进行的 turn。'
        ],
        refs: [
          { path: 'server-go/internal/feishubridge/turn.go', line: 159, label: '(*Bot).turn 组装渠道上下文' },
          { path: 'server-go/internal/feishubridge/turn.go', line: 323, label: 'b.wsSend("generate_response", data)' },
          { path: 'server-go/internal/feishubridge/turn.go', line: 336, label: 'startWatchdog：监控长时间无响应' }
        ]
      },
      {
        title: '订阅 /ws/threads 广播：边生成边攒文本与「打字中」反馈',
        kind: 'ws', confidence: 'fact',
        nodes: ['go-turn-runner', 'go-ws-hub', 'channel-feishu'],
        edges: ['e-feishu-hub', 'e-turn-broadcast'],
        what: '飞书 turn 开始时给用户消息加一个「打字中」表情回应（takeTypingReaction）。Bot 的 handleWsMessage 监听 threadID 匹配的 message_delta、message_added、message_updated：addFrameText / handleMessageDelta 把 text 或 output_text 类型的 part 追加到 g.accumulatedText，并支持「提前发送」（earlySentText）机制——如果文本里包含要立即发给用户的通知或已经通过工具发出去的内容，记录下来以便最终回复时扣除重复部分（stripSentPrefix）。同时记录 markDeliveredLocked 防止重复发送。',
        io: '读：WS message_delta / message_added / generation_completed。写：内存 gen.accumulatedText、earlySentText、deliveredMessageID。',
        branches: [
          '模型调用了 send-text / send-photo 等渠道发送工具主动发了消息（回复里只剩 "(sent)" 状态）：deliverFor 里的 sentStatusRe 识别到后不再重复发送文本。',
          '文本以 NO_REPLY / 静默标记结尾（chanops.IsSilentReply）：视为不需要回复，直接吞掉不发给用户。'
        ],
        refs: [
          { path: 'server-go/internal/feishubridge/reply.go', line: 19, label: 'handleWsMessage 事件分发' },
          { path: 'server-go/internal/feishubridge/reply.go', line: 81, label: 'deltaText / addFrameText 只提取文本类 part' },
          { path: 'server-go/internal/feishubridge/reply.go', line: 208, label: 'stripSentPrefix 去重已提前发出的前缀' }
        ]
      },
      {
        title: 'generation_completed 触发 deliverFor，发回飞书',
        kind: 'sync', confidence: 'fact',
        nodes: ['channel-feishu', 'im-platforms', 'sqlite-db'],
        edges: ['e-feishu-ext'],
        what: '收到属于本 turn 的 generation_completed（handleGenerationCompleted 校验 source 与归属，避免别的 turn 触发投递），进入 deliverFor：优先从 DB 读最终 assistant 消息正文（assistantMessage），fallback 到累计文本；扣除 earlySentText、去掉文件路径标记并收集存在的本地文件列表，附上 botBadge（如有），先写一条 chatLog（供后续群上下文用），然后调用 sendMessageWithTopic 通过飞书 API 发送（群聊带上 replyTo 回复原消息）。发完后清除 typing 表情并 cleanupGeneration。',
        io: '写：channel_mappings（若新开了 topic 则 bindOpenedTopic 记录 topic_id）；外部：飞书消息 API + 本地文件上传。',
        branches: [
          'sendMessage 返回明确失败（outcome === "failed"）且是在群里用 replyTo 回复失败：自动重试一次「不带 replyTo」的普通群消息，避免因为原消息被撤回/话题关闭导致回复丢失（reply.go:420 注释）。注意：超时不会盲目重发，因为消息可能已经送达，重发会导致用户收到两条。',
          'generation_error：handleGenerationError 把简洁错误摘要发给用户（summarizeError）而不是沉默。'
        ],
        refs: [
          { path: 'server-go/internal/feishubridge/reply.go', line: 248, label: 'handleGenerationCompleted 完成判定' },
          { path: 'server-go/internal/feishubridge/reply.go', line: 356, label: 'deliverFor 全文清理、附件与投递主逻辑' },
          { path: 'server-go/internal/feishubridge/reply.go', line: 419, label: 'sendMessageWithTopic 与失败降级重试策略' },
          { path: 'server-go/internal/feishubridge/reply.go', line: 465, label: 'handleGenerationError 错误兜底通知' }
        ]
      }
    ]
  }
];
