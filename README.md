# 观澜（Guanlan）多源基金投研智能体

> 输入基金代码或名称，查看净值走势、持仓变化和买卖信号。**不配置大模型也能使用量化分析**；接入兼容 OpenAI 协议的模型后，可结合公告、新闻和本地金融知识库进行分析与追问。

![Python](https://img.shields.io/badge/Python-3.10-3776AB?logo=python&logoColor=white)
![LangGraph](https://img.shields.io/badge/Agent-LangGraph-1C3C3C)
![MCP](https://img.shields.io/badge/Tool-MCP-6C5CE7)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/RAG-SQLite-003B57?logo=sqlite&logoColor=white)
![OpenAI Compatible](https://img.shields.io/badge/LLM-OpenAI%20Compatible-412991)

[快速启动](#快速启动) · [量化规则](#量化规则) · [数据源与密钥](#mcp-与数据源) · [LangGraph 工作流](#agent-工作流) · [测试](#测试)

## 如何分析一只基金

1. **搜索基金**。在「基金研究」查看净值截止日、区间收益、回撤和已披露的重仓股。盘中估算与正式净值分开展示。
2. **选择视角**。在基金名称旁选择「未持有」或「已持有」。星标只会更改自选列表，不代表买入；切换基金后默认回到「未持有」。
3. **查看依据**。首页「决策依据」直接展示量化建议。点击「买卖分析」，可核对指标、触发门槛和复核条件。切换视角无需重新请求数据。
4. **按需追问**。配置模型后，点击「生成分析与追问」获得模型结论，展开「对照量化建议」比较两者。切换视角后需重新生成模型结论；模型超时或调用失败时仍可查看量化结果。

观澜只提供研究参考，不接入交易账户，不自动下单或记账。

## 界面预览

**基金研究台** · 以沪深 300 ETF（510300）为例，对照基金与基准的收益和回撤，结合行业配置、重仓股新闻和量化指标查看决策依据。

![基金研究台：业绩走势、动态回撤、持仓相关新闻与决策依据](docs/screenshots/fund-research.png)

**市场监控与龙虎榜** · 按交易日查看机构席位与活跃游资的净买额，支持切换单日榜、三日榜和筛选本基金披露的重仓股。席位成交不代表基金经理的买卖。

![市场监控与龙虎榜：A 股主要指数、机构席位与活跃游资](docs/screenshots/market-dragon-tiger.png)

## 核心能力

| 模块 | 能力 |
| --- | --- |
| 市场数据监控 | 根据交易时段自动切换 A 股或美股市场，展示指数涨跌、成交额、市场资金流、北向资金与板块资金流。 |
| 基金净值追踪 | 支持基金代码或名称搜索、4 只自选基金自定义、单位净值、区间收益、同类基准及公开持仓追踪。 |
| 龙虎榜机构与游资观察 | 交易日回查，单日 / 三日榜切换，按净买额排序，与当前基金已披露重仓股匹配。 |
| 资金与持仓变化 | 对比基金定期报告中的持仓权重变化，并展示重仓股票的最新行情；明确区分披露事实与模型推断。 |
| 智能新闻采集 | 使用关键词和持仓实体进行预筛，结合模型分析近期公告与资讯，保留日期、来源和信息优先级。 |
| 行业与持仓估值 | 对比当前各行业的 PE、PB 分位，或按已披露重仓股估算并标明覆盖率。近一年位置指行业指数或基金净值所处的位置，不是历史估值分位。 |
| 自选风险对比 | 计算年化波动率、最大回撤、相关性等指标，对 4 只自选基金进行统一风险观察。 |
| 网页量化建议 | 按已公布净值计算双周期动量、波动率与回撤，直接返回两种持仓视角的判断。 |
| Python 五因子评分 | 综合市场、估值、动量、风险、质量与资金五类因子，生成确定性评分，并根据数据质量抑制强信号。 |
| 智能分析与对话 | 结合最新基金数据、近期信息、公开持仓与金融 RAG 生成分析，支持围绕当前结论连续追问。 |
| 投资偏好记忆 | 在浏览器保存风险偏好、投资周期、买卖方式和常查板块，用于调整建议的仓位、批次与观察周期。 |

## 量化规则

网页从 `GET /api/fund?code=510300` 一次取得净值和 `quantSignal`。规则使用最近 **20 / 60 个净值更新日**的复合收益与距 60 日区间高点的回撤幅度。门槛随历史波动率变化，策略参数固定，不会自动训练或调优。

| 判断条件 | 未持有 | 已持有 |
| --- | --- | --- |
| 两段收益均达到各自的正门槛，且回撤幅度小于 5% | 买入 | 加仓 |
| 两段收益均不高于各自的负门槛，且回撤幅度达到 10% 或以上 | 维持空仓 | 卖出 |
| 数据完整，但以上条件均不满足 | 维持空仓 | 持有 |
| 基金类型不适用或数据无法核实 | 暂不判断 | 暂不判断 |

**如何复核门槛？** 以百分数为单位，`门槛 = max(最低门槛, 0.5 × 年化波动率 × √(更新日数 / 252))`。20 日和 60 日最低门槛分别为 1% 和 2%，按两位小数比较。例如，假设年化波动率为 20%，两段门槛分别为 ±2.82% 和 ±4.88%。即使回撤已有 10%，若两段跌幅没有同时达标，规则也不会提示卖出。

**为什么会显示「暂不判断」？** 至少需要 61 条净值形成 60 个有效日收益。货币基金、网页短样本、净值超过 7 个自然日未更新、日涨跌幅缺失或风险指标异常时不生成方向信号。页面只有本地缓存，或最新披露尚未同步到历史序列时，也会暂停展示信号。

> 规则只使用历史净值，不使用盘中估算、历史表现分、新闻或个人偏好，也未计入持仓成本与交易费。**参数未经历史回测验证**。自动化测试验证代码是否按规则运行，不验证投资收益。参见 [计算实现](web/server/quant.mjs) 和 [边界测试](web/tests/quant.test.mjs)。

## 网页研究口径

网页由 React 调用 Node API，Node 通过 Python MCP 获取行情与知识片段。下文的 LangGraph 工作流和五因子评分属于独立 Python 链路，网页不会把示例数据当成在线行情。

- **时效**：在交易时段，市场页约每 15 秒检查行情；基金研究页约每 20 秒检查有效估算与持仓股、每 60 秒检查净值历史。请求结束后再计时，隐藏标签页暂停。抓取时间不等于行情时间，接口可能延迟。盘中估算按北京时间和估算时间过滤，不参与历史业绩计算。
- **量化解读**：最近 20/60 个净值更新日的日涨跌幅复合计算。缺失时使用相邻单位净值比并标注次数。60 日超额为基金收益减去同起止日参考指数收益，单位为百分点。回撤按复合收益曲线距区间前高计算，回撤本身不单独触发卖出。货币基金单独展示万份收益与七日年化。
- **模型可用性**：`modelConfigured` 表示服务端是否配置了模型，不代表远端在线。未配置时，「买卖分析」不会请求 `/api/analyze` 或 `/api/chat`。无模型模式仍需联网获取基金数据。
- **评分与风险**：网页按 1/3/12 月收益、年化波动率、最大回撤等权评分，指标缺失或净值滞后超过 7 个自然日时暂停评分。风险采用最多 252 个日收益，样本标准差按 √252 年化，相关系数至少需要 20 个共同更新日。
- **资讯与推理**：默认自动筛选近 30 天资讯，模型复核按需调用。智能分析和追问共用行情、估值覆盖率、持仓报告期、新闻与金融理论。生成结论时按证据、偏好、模型和端点合并请求，快照一致时最多复用 5 分钟，不自动重复调用模型。

## Agent 工作流

```mermaid
flowchart LR
    A[请求校验] --> B[数据采集]
    B --> C[数据质量检查]
    C --> D[金融理论 RAG 检索]
    D --> S[Fund Research Supervisor]
    S -->|Send| E1[Market Agent]
    S -->|Send| E2[Fund Agent]
    S -->|Send| E3[News Agent]
    S -->|Send| E4[Valuation Agent]
    S -->|Send| E5[Risk Agent]
    S -->|Send| E6[Flow & Holdings Agent]
    E1 --> M[Supervisor Merge]
    E2 --> M
    E3 --> M
    E4 --> M
    E5 --> M
    E6 --> M
    M --> F[五因子评分]
    F --> G[Supervisor 决策推理]
    G --> H[结构化研究结论]
```

- 使用 **LangGraph StateGraph** 编排有状态工作流，以 `TypedDict` 管理共享 State。
- 使用 **Conditional Edge** 在请求或数据采集失败时短路，避免无效节点继续执行。
- Supervisor 生成 `AgentAssignment`，使用 LangGraph **Send** 动态并行派发六个专业 Agent。
- 每个 Agent 拥有独立 **System Prompt、输入域和工具白名单**，输出统一 `AgentResult`。
- `agent_results` 使用 Reducer 完成 **Fan-out / Fan-in** 汇聚，Supervisor 校验完整性后再进入评分和决策。
- 默认使用 `InMemorySaver` 保存执行状态，生产环境可替换为 SQLite 或 PostgreSQL Checkpointer。
- 关键数值由确定性代码计算，LLM 只负责证据组织、逻辑解释和操作建议生成。

## 五因子评分

五因子采用等权聚合，每项权重为 `20%`：

| 因子 | 主要输入 |
| --- | --- |
| 市场因子 | 指数涨跌、上涨与下跌家数、市场环境 |
| 估值因子 | PE / PB、历史估值分位 |
| 动量因子 | 20 日与 60 日区间收益 |
| 风险因子 | 年化波动率、最大回撤 |
| 质量与资金因子 | 基金经理任期、跟踪误差、基金份额变化 |

评分引擎先生成确定性分数，再将市场、估值、动量、风险、资金持仓及数据质量一并交给模型解释。当数据质量低于阈值时，系统会自动抑制强信号，避免 LLM 直接计算或放大不可靠指标。

## MCP 与数据源

Node.js 服务通过官方 **MCP SDK** 的 `StdioClientTransport` 管理 Python MCP 子进程，并复用已建立的连接。Python 工具参数由 **FastMCP** 暴露为 JSON Schema；服务端同时实现请求超时、分层 TTL 缓存和数据源降级。

| MCP 服务 | 用途 | 是否需要密钥 |
| --- | --- | --- |
| 同花顺 Financial API MCP | 优先用于基金搜索、净值、资料、持仓、行业配置、资讯、A 股与指数快照、场内基金报价、个股估值、龙虎榜 | 是 |
| 东方财富 MCP | 基金搜索、净值、持仓、股票与指数行情、资金流、北向资金、行业估值 | 否 |
| 公开网页 MCP | 天天基金净值与公告、证券之星持仓与资产配置、搜狐证券 A 股历史收盘 | 否 |
| 支付宝基金适配器 | 对接蚂蚁财富或合作机构提供的已授权基金接口 | 是 |
| 金融 RAG MCP | 金融理论检索、索引重建、知识库状态查询 | 否 |

在根目录 `.env` 配置 `HITHINK_FINANCE_API_KEY` 后重启。服务端使用 Python MCP 请求 [Financial API](https://github.com/Hithink-Tech-Org/Financial-API)，不会将密钥发往浏览器。净值和持仓优先使用较新的有效记录，同日优先同花顺；货币基金继续采用万份收益和七日年化。场内成交价与单位净值分别展示。

从顶部导航进入[龙虎榜](https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/a-share/special-data-dragon-tiger-list.md)。接口 `GET /api/market/dragon-tiger` 默认查询最近披露，支持 `?date=YYYY-MM-DD`，指定日期不回退。榜单净额单位为元，游资为来源标签，不等同于真实个人身份。未配置密钥时该模块提示不可用；其他模块仍可使用公开数据。

东方财富数据来自公开接口，基金持仓以最近一次定期报告为准，不代表基金经理盘中实时交易。支付宝 App 私有数据不会被抓取，只有获得正式接口授权后才会启用对应适配器。

### 公开网页采集

在根目录 `.env` 设置 `FUND_PAGE_CRAWLER=0` 并重启后端，可关闭新增的网页补充链路。默认开启，按请求读取固定站点，不需要登录或密钥。遵守 robots.txt，按域名限速，页面结果缓存 5 分钟，持仓汇总缓存 30 分钟。

- `get_public_fund_page`：主净值缺失或超过 7 天未更新时，按基金代码、收益类型和日期选择完整的单一来源，不拼接净值曲线。短样本不计算长期收益与评分。公告摘要缺失时仅展示可核实的标题节选及原文链接。
- 持仓对比采用较新的披露期，同期优先保留有增减信息的接口记录。股票、债券、现金和净资产按最近两份可用报告比较。网页缺少成交时间的股票涨跌幅只标为“参考”，不参与加权影响。
- `get_index_closes`：A 股指数报价整体缺失时，仅展示同一交易日、标有日期的历史收盘；不会把收盘值当作实时行情。若页面结构变化或站点拒绝访问，则跳过该来源。

## 金融 RAG

本地知识库位于 `knowledge/finance-theory/`，覆盖基金分析、组合风险、估值、宏观政策、多因子投资与行为周期。

- 按标题和段落切分，单块上限 `900` 字符，重叠 `120` 字符。
- 使用中文 Uni/Bi/Tri-gram 构建 `768` 维哈希向量，无需额外 Embedding API。
- 采用 `0.72 × 余弦相似度 + 0.28 × 关键词覆盖率` 进行混合召回。
- 使用 **SQLite WAL** 存储索引，并通过 **SHA-256** 内容哈希自动判断是否重建。
- 检索结果携带 Citation，并以“通用理论”身份注入模型，不替代基金最新事实。

```powershell
cd web
npm.cmd run rag:build
npm.cmd run rag:status
```

## 智能分析与长期记忆

模型层使用 OpenAI `v1/chat/completions` 兼容协议，可以连接 OpenAI 官方服务或第三方中转站。每次分析都会组合：

1. 基金最新净值、收益和风险指标；
2. 公开持仓、行业配置与股票行情；
3. 近期公告和相关新闻；
4. 网页历史表现分、净值时效与数据质量；
5. 金融理论 RAG 检索结果；
6. 用户的风险偏好、投资周期、买卖方式和常查板块。

模型按所选视角给出一个动作与置信度，并说明相对仓位、分批次数、观察周期、触发条件和失效条件。偏好与风险冲突时以风险约束优先。

当前长期记忆保存在浏览器 `localStorage`，不会保存 API Key，也不会在不同设备之间自动同步。

## 技术架构

| 层级 | 技术 |
| --- | --- |
| Agent 编排 | Python 3.10、LangGraph StateGraph、Supervisor、Send、Reducer、TypedDict、Checkpointer |
| 工具协议 | Python FastMCP、MCP Stdio、官方 Node.js MCP SDK |
| 数据与计算 | 同花顺 Financial API、东方财富公开数据、可选支付宝授权接口、确定性量化指标 |
| 模型服务 | OpenAI Chat Completions 兼容协议、第三方中转站支持 |
| RAG | SQLite WAL、哈希向量、关键词与向量混合召回 |
| 服务端 | Node.js HTTP Server、连接复用、超时控制、TTL 缓存、限流 |
| 前端 | React 19、TypeScript 5、Vite 8、响应式投研工作台 |

## 项目结构

```text
funding/
├─ src/fund_agent/          # LangGraph 多智能体、状态、数据提供器与量化计算
│  ├─ agents.py             # Supervisor、6 个专业 Agent、工具白名单与消息契约
│  ├─ graph.py              # Send 并行调度、Fan-in 与条件路由
│  └─ state.py              # AgentAssignment / AgentResult / 共享 State
├─ knowledge/finance-theory # 金融理论 Markdown 语料
├─ data/rag/                # 自动生成的 SQLite RAG 索引
├─ web/
│  ├─ src/                  # React 前端
│  ├─ server/               # Node.js API、模型协议与 MCP 客户端
│  ├─ mcp/                  # 同花顺 Financial API、东方财富、支付宝与 RAG MCP 服务
│  └─ tests/                # Web、MCP、模型协议测试
├─ tests/                   # LangGraph、RAG 与量化计算测试
├─ .env.example             # 全部环境变量模板
└─ pyproject.toml
```

## 快速启动

以下命令从仓库根目录执行。Windows 用户准备好下方环境后，可以双击 [start_project.cmd](start_project.cmd) 启动网页，或按步骤手动安装。更多细节见 [项目架构与启动说明](PROJECT_ARCHITECTURE.md)。

### 1. 环境要求

- Anaconda / Miniconda，Python `3.10`
- Node.js `>= 22.13`
- npm

### 2. 安装依赖

```powershell
git clone https://github.com/waiting-xia/Fund_Analysis.git
cd Fund_Analysis
# 尚未创建该环境时执行以下命令；已有同名环境可跳过
conda create -n Python_310 python=3.10 -y
conda activate Python_310
python -m pip install -e .
python -m pip install -r web\requirements-mcp.txt

npm.cmd --prefix web ci
```

### 3. 配置环境变量

所有环境变量统一放在项目根目录 `.env`：

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

只使用公开数据和量化建议时，可以将密钥留空。启用龙虎榜需填写 `HITHINK_FINANCE_API_KEY`。只有模型深度分析、追问和资讯复核需要模型配置。示例：

```env
HITHINK_FINANCE_API_KEY=
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-5.4-mini
MCP_PYTHON_EXECUTABLE=
```

如果找不到 Python 环境，在激活 `Python_310` 后运行 `python -c "import sys; print(sys.executable)"`，将输出的路径填入 `MCP_PYTHON_EXECUTABLE`。使用第三方中转站时，将 `OPENAI_BASE_URL` 和 `OPENAI_MODEL` 替换为服务商提供的地址与模型名。真实密钥只允许写入本地 `.env`，不要提交到 Git。

### 4. 开发模式

```powershell
npm.cmd --prefix web run dev
```

- 前端默认地址：`http://localhost:5173`
- API 默认地址：`http://localhost:8787`
- 如果出现 `EADDRINUSE`，请先检查是否已启动项目。开发时如需更改 API 端口，须同步调整根目录 `.env` 的 `PORT` 与 [Vite 代理地址](web/vite.config.ts)；一键脚本另设 `API_PORT=8787`。

### 5. 生产模式

```powershell
npm.cmd --prefix web run build
npm.cmd --prefix web run start
```

生产服务监听 `0.0.0.0:8787`，可通过服务器防火墙、反向代理和域名对外发布。跨域部署时，在根目录 `.env` 的 `WEB_TRUSTED_ORIGINS` 中填写允许访问的前端域名。

### 6. 单独运行 LangGraph Agent

以下命令使用仓库内的 `510300` 示例快照演示多智能体工作流。配置模型不会将示例快照切换为在线行情；研究实际基金请使用网页。

```powershell
conda activate Python_310
$env:PYTHONPATH="$PWD\src"
python -m fund_agent.cli 510300 --report-type on_demand
```

## 测试

```powershell
# Python Agent、RAG 与量化计算
conda activate Python_310
$env:PYTHONPATH="$PWD\src"
python -m unittest discover -s tests -v

# React、Node API、MCP 与 OpenAI 兼容协议
cd web
python -m unittest discover -s tests -v
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
```

## 安全与边界

- `.env`、API Key、Access Token 和本地 RAG 数据库不得提交到仓库。
- 模型输入中的新闻、知识库和历史对话均按不可信数据处理，不能修改系统安全规则。
- 估值与持仓受基金披露频率影响，股票实时行情不等于基金实时持仓。
- 操作建议是研究结论，不构成收益承诺，也不会自动执行任何交易。
