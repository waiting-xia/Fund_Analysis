# 观澜基金投研智能体：架构、逻辑与面试分析

## 1. 项目定位

观澜（Guanlan）是一套面向中国公募基金研究场景的多源投研智能体。项目将真实公开行情、基金净值与持仓、行业估值、确定性风险指标、金融理论知识库和大模型推理整合为统一研究流程，最终输出带依据的基金分析及“买入 / 持有 / 减仓 / 卖出”研究建议。

项目的核心原则是：

> 确定性代码负责数据采集和指标计算，LLM 负责信息归纳、逻辑解释与建议生成，RAG 负责补充金融理论，模型不直接心算关键金融指标。

系统不会自动执行交易，所有结论都属于研究辅助。

## 2. 系统真实架构

当前项目包含两条执行链。

```mermaid
flowchart TB
    subgraph Web["线上 Web 执行链"]
        UI["React + TypeScript 投研工作台"]
        API["Node.js API / BFF"]
        MCPClient["Node MCP Client"]
        East["东方财富 FastMCP"]
        HiThink["同花顺 Financial API FastMCP"]
        Alipay["支付宝授权接口适配器"]
        RagMCP["金融 RAG FastMCP"]
        LLM["OpenAI 兼容模型服务"]
        SQLite["SQLite RAG 索引"]

        UI --> API
        API --> MCPClient
        MCPClient --> East
        MCPClient --> HiThink
        MCPClient --> Alipay
        MCPClient --> RagMCP
        RagMCP --> SQLite
        API --> LLM
    end

    subgraph Agent["Python Agent 执行链"]
        CLI["Python CLI"]
        Graph["LangGraph StateGraph"]
        Supervisor["Fund Research Supervisor"]
        Parallel["六个 Specialist Agent"]
        Score["确定性五因子评分"]
        Reasoning["LLM 深度推理"]
        Report["结构化研究报告"]

        CLI --> Graph
        Graph --> Supervisor
        Supervisor --> Parallel
        Parallel --> Score
        Score --> Reasoning
        Reasoning --> Report
    end
```

需要明确的是：当前 Web 智能分析由 Node.js 服务直接编排 MCP、RAG 和模型；Python LangGraph 主要通过 CLI 独立运行。生产化时应将两条链路统一为：

```text
React → Node BFF / API Gateway → Python LangGraph Service → MCP / RAG / LLM
```

## 3. 项目结构

```text
funding/
├─ src/fund_agent/
│  ├─ graph.py                   # LangGraph 图拓扑
│  ├─ agents.py                  # Supervisor、专业 Agent 与工具白名单
│  ├─ state.py                   # TypedDict 共享状态
│  ├─ nodes.py                   # Supervisor 节点、汇聚与五因子评分
│  ├─ analytics.py               # 确定性金融计算
│  ├─ providers.py               # 数据源和模型 Provider 抽象
│  ├─ rag.py                     # SQLite 混合检索 RAG
│  ├─ cli.py                     # Agent CLI 入口
│  └─ data/                      # 可复现的离线样例
├─ knowledge/finance-theory/     # 金融理论 Markdown 语料
├─ web/
│  ├─ src/                       # React 前端
│  ├─ server/                    # Node API、MCP Client、模型协议
│  ├─ mcp/                       # Python FastMCP 服务
│  └─ tests/                     # Web 与协议测试
├─ tests/                        # Python Agent、RAG、量化测试
├─ .env.example                  # 全部环境变量模板
├─ start_project.cmd             # Windows 一键启动脚本
└─ pyproject.toml
```

### 3.1 一键启动

在项目根目录双击 `start_project.cmd`，或在 PowerShell 中执行：

```powershell
.\start_project.cmd
```

脚本会依次：

1. 定位 `Python_310` Conda 环境；
2. 检查 Node.js 22.13+ 和 npm；
3. 在缺少 `.env` 时从 `.env.example` 创建配置；
4. 检查并按需安装 Python MCP 与 npm 依赖；
5. 检查 API 端口 `8787` 是否被旧进程占用；
6. 启动 Vite 前端、Node API，并由 Node 按需管理 Python MCP 子进程。

只检查环境、不启动服务：

```powershell
.\start_project.cmd --check
```

脚本不会覆盖已有 `.env`，也不会自动打开浏览器。启动后通常访问 `http://localhost:5173`。

## 4. LangGraph 工作流

共享状态由 `FundAgentState` 定义，保存请求、原始快照、数据质量、RAG 结果、Supervisor 任务计划、六个 Agent 结果、因子信号、模型结论和最终报告。跨 Agent 消息使用两个显式契约：Supervisor 下发 `AgentAssignment`，专业 Agent 返回 `AgentResult`。

```mermaid
flowchart LR
    A["请求校验"] --> B{"是否有效"}
    B -- 否 --> Z["失败报告"]
    B -- 是 --> C["数据采集"]
    C --> D{"采集是否成功"}
    D -- 否 --> Z
    D -- 是 --> E["数据质量检查"]
    E --> F["金融理论检索"]
    F --> S["Supervisor Plan"]
    S -->|"Send"| G1["Market Agent"]
    S -->|"Send"| G2["Fund Agent"]
    S -->|"Send"| G3["News Agent"]
    S -->|"Send"| G4["Valuation Agent"]
    S -->|"Send"| G5["Risk Agent"]
    S -->|"Send"| G6["Flow & Holdings Agent"]
    G1 --> M["Supervisor Merge"]
    G2 --> M
    G3 --> M
    G4 --> M
    G5 --> M
    G6 --> M
    M --> H["五因子评分"]
    H --> I["Supervisor 决策推理"]
    I --> J["结构化报告"]
```

### 4.1 Conditional Edge

请求校验或数据采集失败时，工作流直接进入报告节点，不继续调用 RAG 和模型，避免无效计算和模型费用。

### 4.2 Fan-out / Fan-in

RAG 检索完成后，Supervisor 根据基金代码创建六个 `AgentAssignment`。条件路由返回六个 LangGraph `Send`，将统一数据快照、数据质量和 RAG 上下文分别发送给专业 Agent。每个 Agent 拥有独立 System Prompt、输入域和工具白名单，模型仅解释白名单工具生成的确定性证据。

并行分支统一返回 `AgentResult`，其中包含任务 ID、Agent 名称、执行状态、置信度、工具调用、结构化输出、推理摘要和告警。`agent_results` 字段使用 `Annotated[list[AgentResult], operator.add]` Reducer 汇聚，全部分支结束后由 `supervisor_merge` 校验完整性，并映射到原有分析字段供五因子引擎使用。

```text
AgentAssignment
  task_id + agent + objective + input_domains + allowed_tools
        ↓
Specialist Agent（独立 Prompt + Tool ACL）
        ↓
AgentResult
  status + confidence + tool_calls + output + reasoning + warnings
```

这种实现不是把六个普通函数改名为 Agent：六个 Agent 会分别进行一次受约束的专业推理，且越权工具调用会被拒绝；某个模型复核失败时保留确定性工具结果并将该 Agent 标记为 `degraded`。

### 4.3 Checkpointer

本地默认使用 `InMemorySaver`。生产环境应使用 PostgreSQL 或 SQLite Checkpointer，并以用户会话 ID 或研究任务 ID 作为 `thread_id`，支持服务重启后的状态恢复。

## 5. 确定性五因子评分

Python Agent 中的五因子采用等权聚合，每个因子权重为 20%。

### 5.1 市场因子

```text
market = clamp(50 + index_change × 8 + (advancers - decliners) / 80)
```

综合指数涨跌与市场宽度。

### 5.2 估值因子

```text
valuation = 100 - PE历史分位
```

估值分位越低，估值分数越高。

### 5.3 动量因子

```text
momentum = clamp(50 + return_20d × 250 + return_60d × 120)
```

同时衡量短期和中期趋势。

### 5.4 风险因子

```text
risk = clamp(100 - |max_drawdown| × 220 - annualized_volatility × 120)
```

波动率和最大回撤越大，风险得分越低。

### 5.5 质量与资金因子

```text
quality_flow =
    clamp(
        55
        + manager_tenure_years × 4
        - tracking_error × 300
        + share_change_20d × 100
    )
```

综合基金经理任期、跟踪误差和基金份额变化。

### 5.6 数据质量门控

五因子总分是五项得分的算术平均。若数据质量低于 0.7，系统会将最终标签改为“数据不足，暂不形成强信号”，避免缺失数据下生成过强建议。

当前 Web 页面还存在一套以近 1 月、近 3 月、近 1 年、波动率和回撤为输入的展示评分。两套因子语义尚未统一，是项目的主要技术债。生产版应将因子定义做成统一、可版本化、可回测的服务。

## 6. 确定性金融计算

项目使用代码计算：

- 日收益率
- 年化收益率
- 年化波动率
- 下行波动率
- 最大回撤
- Sharpe、Sortino、Calmar
- 基金与基准相关性
- 多基金收益相关性矩阵
- 两期公开持仓权重变化

最大回撤计算逻辑为：

```text
drawdown(t) = NAV(t) / historical_peak(t) - 1
max_drawdown = min(drawdown)
```

持仓变化仅比较最近两个公开报告期。新增、退出或权重变化超过 0.25 个百分点时才形成变化记录，并明确标记为“已披露”。基金份额增加只能用于判断净申购方向，不能推断基金经理具体买入了哪只股票。

## 7. MCP 工具层

### 7.1 工具划分

| MCP Provider | 主要职责 | 密钥 |
| --- | --- | --- |
| 东方财富 | 基金搜索、净值、持仓、股票与指数行情、资金流、行业估值 | 不需要 |
| 同花顺 Financial API | 基金资料、净值、持仓、行业、资讯、行情、估值及龙虎榜 | 需要 |
| 支付宝基金适配器 | 对接机构正式授权接口 | 需要 |
| 金融 RAG | 知识检索、索引重建、状态查询 | 不需要 |

### 7.2 进程与连接复用

Node.js 通过官方 MCP SDK 的 `StdioClientTransport` 启动 Python 服务。连接以 Provider 为 Key 缓存在 `Map` 中，缓存对象是正在建立连接的 Promise。因此多个并发请求首次访问同一 Provider 时只会创建一个 Python 进程。

Python FastMCP 根据函数签名和类型注解生成工具参数 Schema，Node 通过 `client.callTool()` 发起标准 MCP 调用。

### 7.3 重试与降级

- 东方财富 JSON 请求默认最多重试三次。
- 基金全量目录在 Python MCP 进程内缓存六小时。
- 批量基金接口缺少数据时，降级到单基金页面。
- 行业估值超时后保留持仓穿透估值。
- 新闻模型复核失败后保留关键词分级。
- 支付宝或 同花顺 Financial API 未配置时跳过，不影响主链路。
- RAG 失败后仍允许基于事实和量化指标分析。

## 8. 数据与估值逻辑

### 8.1 基金净值

系统严格区分：

- 基金公司已经确认的正式净值；
- 根据历史持仓和盘中行情计算的估算净值。

估算净值不会覆盖正式净值，并在响应中携带估算时间、来源和风险提示。

### 8.2 持仓估值

基金重仓股票的 PE/PB 按公开持仓权重进行调和聚合：

```text
aggregated_PE = covered_weight / Σ(weight_i / PE_i)
```

响应同时返回 PE/PB 覆盖权重，避免把少量可映射股票的估值误认为基金全部资产估值。

### 8.3 组合风险

四只基金按共同净值日期计算日收益相关性，重合样本少于 20 个交易日则不返回相关系数。绝对相关性大于等于 0.75 的基金组合会被标记为高相关组合。

### 8.4 市场时段

服务端分别使用 `Asia/Shanghai` 和 `America/New_York` 时区判断 A 股与美股时段，纽约时区自动处理夏令时。当前仅判断周末和常规时间，尚未接入交易所节假日日历。

## 9. 智能新闻

新闻采用“规则预筛 + 可选 LLM 复核”的混合方案：

1. 基金名称和前两大持仓作为搜索关键词；
2. 汇总最近 180 天基金公告和相关新闻；
3. 使用高、中风险关键词给出初始严重等级；
4. 模型只根据标题和摘要输出严格 JSON；
5. 模型失败或 JSON 解析失败时回退规则结果。

这种设计避免把模型作为唯一判断链路。新闻标题和摘要只用于排序，不能代替原文核验。

## 10. RAG 知识库

### 10.1 分块

- 支持 Markdown 和 TXT；
- 按标题、段落和中文句子边界切分；
- 单块上限 900 字符；
- 相邻块重叠 120 字符。

### 10.2 特征与向量

系统提取英文、数字、完整中文连续文本以及中文 Uni/Bi/Tri-gram，再使用 BLAKE2b Feature Hashing 映射到 768 维归一化向量。该方案完全本地运行，不依赖外部 Embedding API。

### 10.3 混合召回

```text
score = 0.72 × cosine_similarity + 0.28 × keyword_coverage
```

结果携带：

- 文档标题；
- 章节；
- 分类和标签；
- 相关度；
- Citation；
- `general_theory` 类型标记。

### 10.4 索引

索引存储于 SQLite，开启 WAL。系统对知识语料计算 SHA-256 Corpus Hash，检索时发现语料变化会自动重建。

### 10.5 当前限制

- 哈希向量不是真正的语义 Embedding；
- 存在特征碰撞；
- 查询需要遍历所有 Chunk；
- 尚无最低相关度阈值；
- 没有 Reranker；
- 语料扩大后同步重建会增加首请求延迟。

生产版可升级为 BM25 + Embedding + Reranker，并增加离线检索评测集。

## 11. AI 分析调用链

```text
POST /api/analyze
  → Origin 校验
  → IP 频率限制
  → 基金代码与用户记忆校验
  → 并行获取基金数据和公开持仓
  → 并行获取近期信息和 RAG
  → 构造 researchContext
  → 调用 OpenAI 兼容模型
  → 解析动作与置信度
  → 返回结构化分析结果
```

模型输出前两行必须是：

```text
操作建议：买入/持有/减仓/卖出
建议置信度：高/中/低
```

服务端再次通过正则解析。如果模型输出“谨慎关注”等模糊动作，响应会被拒绝。其余执行建议目前仍为自由文本，后续应升级为完整 JSON Schema 和 Pydantic 校验。

## 12. 多轮对话与记忆

### 12.1 对话

对话接口限制：

- 最多 12 条消息；
- 单条最多 1600 字符；
- 总计最多 12000 字符；
- 最后一条必须为用户消息。

每次追问都会重新获取当前基金数据、近期新闻和 RAG，而不是只依赖历史消息。

### 12.2 用户记忆

浏览器保存：

- 风险偏好；
- 投资周期；
- 买卖方式；
- 经常查询的板块及次数。

服务端对记忆做白名单、长度和范围校验。记忆只用于调整分析周期、分批方式和风险表述，不能替代正式风险测评。

当前记忆保存在 `localStorage`，不支持跨设备同步。生产版应使用 `user_id + PostgreSQL` 保存，并提供记忆查看、修改和删除能力。

## 13. 缓存与性能

| 数据 | TTL |
| --- | ---: |
| 股票行情 | 5～15 秒 |
| 基金实时信息 | 15 秒 |
| 基金搜索、四基金看板 | 60 秒 |
| 基金基础数据、组合风险 | 5 分钟 |
| 近期资讯 | 10 分钟 |
| 估值、AI 分析 | 15 分钟 |
| 新闻工作区 | 20 分钟 |
| 基金持仓 | 30 分钟 |
| 全量基金目录 | 6 小时 |

Node 缓存会保存正在执行的 Promise，使同一时刻访问相同资源的多个请求复用一次上游调用，缓解缓存击穿。

当前缓存和限流均为进程内 `Map`，存在重启丢失、多实例不共享和容量无上限的问题。生产版应迁移到 Redis，并增加 LRU、分布式锁和滑动窗口限流。

## 14. 前端逻辑

React 页面按研究任务加载数据：

1. 先读本地自选代码及当前基金缓存，再校验净值、请求行情与资讯。净值型基金补充持仓、报价、估值；授权渠道只在配置后请求。
2. 切到自选时读取四只基金的净值、风险与相关性；基金对比弹窗按所选代码加载指标。市场与龙虎榜独立加载，龙虎榜还会读取当前基金披露的持仓。
3. `usePolling` 在页面隐藏时暂停定时更新，切换资源或停用模块时取消请求。行情与分析数据按代码隔离。
4. 星标只改变自选列表。用户切换基金后默认未持有，手动选择的 `isHeld` 随分析和追问传入，并参与缓存键计算。切换视角或修改偏好后重新生成结论；不记录交易、金额或份额。

## 15. 安全边界

项目已实现：

- API Key 仅保存在服务端 `.env`；
- 模型状态接口不会返回密钥；
- AI 接口可信 Origin 校验；
- AI、Chat、行情分别限流；
- 禁止危险代理 Header 和 CRLF Header；
- 基金代码、对话和用户记忆输入校验；
- RAG、新闻和历史消息按不可信数据处理；
- 静态文件路径穿越检查；
- 模型结论不会自动触发交易。

仍需补充：

- 用户鉴权和权限模型；
- Redis 分布式限流；
-可信代理配置；
- Trace ID、审计日志和 OpenTelemetry；
- Prompt Injection 红队测试；
- 商业数据源和 SLA。

## 16. 测试体系

当前共有 29 项自动化测试：

- Python：8 项；
- Web / Node：21 项。

覆盖 LangGraph 成功与失败流程、量化指标、持仓变化、RAG 自动重建、OpenAI 兼容协议、模型密钥隔离、Origin 校验、MCP 连接、对话限制、记忆校验、模型动作解析、市场时段切换和 React 生产构建。

待增加：

- Playwright E2E；
- 数据源 Contract Test；
- LangGraph + 真实 MCP 集成测试；
- 因子历史回测；
- LLM 建议质量评测；
- 高并发与缓存击穿测试；
- 交易所节假日日历测试。

## 17. 当前主要技术债

1. Web 在线链路未真正进入 LangGraph。
2. Python Agent 与 Web 存在两套五因子定义。
3. Checkpointer、缓存和限流均为内存实现。
4. 公开接口缺少商业 SLA，返回结构可能变化。
5. RAG 是轻量哈希检索，不是完整语义检索。
6. 模型输出只对动作和置信度进行了结构化校验。
7. 用户记忆仅存于本地浏览器。

## 18. 生产化演进

```mermaid
flowchart LR
    UI["React"] --> Gateway["API Gateway / Node BFF"]
    Gateway --> Agent["Python LangGraph Service"]
    Agent --> Tools["MCP Tool Router"]
    Agent --> Checkpoint["PostgreSQL Checkpointer"]
    Agent --> Redis["Redis Cache / Rate Limit"]
    Tools --> Data["授权数据源"]
    Tools --> RAG["Embedding + BM25 + Reranker"]
    Agent --> Model["OpenAI 兼容模型"]
    Agent --> Trace["OpenTelemetry / Evaluation"]
```

优先级建议：

1. 统一线上 LangGraph 调用链；
2. 合并两套因子引擎并做历史回测；
3. 使用 PostgreSQL 持久化状态与用户记忆；
4. 使用 Redis 管理缓存、锁和限流；
5. 将模型输出升级为完整 JSON Schema；
6. 建立真实数据 Contract Test 和模型 Evaluation；
7. 接入日志、指标和全链路 Trace。

## 19. 面试讲述模板

> 我开发了观澜多源基金投研多智能体，用于解决基金数据分散、模型容易幻觉以及研究建议缺少依据的问题。Agent Core 使用 LangGraph StateGraph 构建 Supervisor 架构，由 Supervisor 生成结构化 `AgentAssignment`，通过 `Send` 并行调度 Market、Fund、News、Valuation、Risk、Flow & Holdings 六个专业 Agent；每个 Agent 配置独立 Prompt、输入域和工具白名单，并通过 Reducer 汇聚 `AgentResult`，完成完整性校验后进入确定性五因子评分和 Supervisor 决策节点。
>
> 工具层使用 Python FastMCP 封装东方财富、同花顺 Financial API、授权基金接口和本地金融 RAG，Node.js 通过官方 MCP SDK 管理 Python 子进程与连接复用，并实现超时、重试、Promise 请求合并、分层 TTL 缓存和数据源降级。关键金融指标全部由确定性代码计算，LLM 只负责解释和建议生成。
>
> RAG 使用 SQLite WAL、900 字符分块、768 维哈希向量和关键词覆盖率混合召回，并保留 Citation。模型必须输出买入、持有、减仓或卖出，并说明相对仓位、分批方式、观察周期和失效条件。系统还支持多轮投研对话和用户投资偏好记忆。
>
> 当前最大的技术债是 Web 在线链路和 LangGraph 尚未完全统一。下一步会把 LangGraph 部署为独立 Agent Service，接入 PostgreSQL Checkpointer、Redis 和统一因子服务，并使用模型评测集和全链路 Trace 完成生产化。

## 20. 高频面试追问

### 为什么不让 LLM 直接计算五因子？

LLM 对时间序列、浮点数和统计口径不稳定。确定性代码可以复算、回测和审计，LLM 更适合解释因果关系和组织研究结论。

### 为什么使用 MCP？

MCP 将工具名称、描述、参数 Schema 和返回结果标准化，使 Node、Python、数据源和模型解耦。新增 Provider 时无需重写整个模型调用链。

### 为什么选择 LangGraph？

流程包含校验、采集、RAG、Supervisor 动态任务拆分、六 Agent 并行执行、结果汇聚、评分、决策和报告。LangGraph 提供 `Send` 动态调度、Reducer、条件边和 Checkpoint，比普通顺序 Prompt Chain 更适合实现可恢复、可审计的多智能体协作。

### 如何降低幻觉？

关键数值由代码计算；上下文区分事实、计算、理论和推断；新闻带日期来源；RAG 带 Citation；模型输出经过枚举解析；缺失数据禁止推测。

### 数据源失败怎么办？

使用超时、重试、缓存、Promise 请求合并和分层降级。生产环境还应加入熔断、健康评分和多数据源交叉校验。

### 当前是否达到生产级？

当前属于工程化程度较高的 MVP。距离生产级仍需统一线上 Agent 链路、持久化状态、分布式缓存、用户鉴权、商业数据源、可观测性和系统化模型评测。
