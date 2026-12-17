export interface NavPoint {
  date: string;
  nav: number;
  dayGrowth: number | null;
}

export interface PerformancePoint {
  date: string;
  value: number;
}

export interface PerformanceSeries {
  name: string;
  role: "fund" | "peer" | "benchmark";
  points: PerformancePoint[];
}

export interface IndustryAllocation {
  name: string;
  weight: number;
  /** 万元，单位无法核实时为空。 */
  marketValue: number | null;
  date: string;
}

export interface Holding {
  code: string;
  name: string;
  weight: string;
  shares?: string;
  marketValue: string;
}

export interface HoldingChange {
  thscode?: string;
  code: string;
  name: string;
  exchange?: string;
  weight: number | null;
  changeType: string;
  changeRatio: number | null;
}

export interface FundMetrics {
  return1m: number | null;
  return3m: number | null;
  return1y: number | null;
  volatility: number | null;
  maxDrawdown: number | null;
}

export interface FundScore {
  total: number | null;
  label: string;
  dataCompleteness: number;
  reasons: string[];
  factors: Array<{
    key: string;
    label: string;
    weight: number;
    score: number | null;
    detail: string;
  }>;
  action: {
    tone: "positive" | "neutral" | "caution" | "danger";
    title: string;
    steps: string[];
  };
}

export interface DragonRow {
  code: string;
  thscode: string;
  name: string;
  days: 1 | 3;
  changePercent: number | null;
  net: number | null;
  label: string | null;
  buyCount: number | null;
  sellCount: number | null;
  themes: string[];
}

export interface DragonBoard {
  tradeDate: string;
  source: string;
  retrievedAt: string;
  org: DragonRow[];
  hot: DragonRow[];
  missing: ("org" | "hot")[];
}

export interface FundRealtime {
  exchangeQuote?: { price: number; changePercent: number | null; timestamp: number | null; source: string };
  code: string;
  officialNav: number;
  accumulatedNav: number | null;
  officialGrowthPercent: number | null;
  officialNavDate: string;
  officialSource: string;
  estimatedNav?: number;
  estimatedGrowthPercent?: number;
  estimateTime?: string;
  estimateSource?: string;
  isIntradayEstimate: boolean;
  retrievedAt: string;
  provider: string;
  notice: string;
}

export interface QuantSummary {
  asOf: string;
  sessions: number;
  r20: number | null;
  r60: number | null;
  drawdown: number | null;
  peakDate: string | null;
  benchmark: string | null;
  excess: number | null;
  fallbackDays: number;
  headline: string;
  review: string;
}

export interface FundData {
  quant: QuantSummary | null;
  stale: boolean;
  fromPage: boolean;
  historySource: string;
  code: string;
  name: string;
  valueKind: "nav" | "money";
  type: string | null;
  company: string | null;
  manager: string | null;
  latest: NavPoint;
  metrics: FundMetrics;
  score: FundScore;
  history: NavPoint[];
  comparisons: PerformanceSeries[];
  holdings: Holding[];
  holdingPeriod: string | null;
  realtime: FundRealtime | null;
  alipay: AlipayFundChannel;
  retrievedAt: string;
  sources: { profile: string; history: string; holdings: string };
}

export interface AssetAllocation {
  date: string;
  stock: number | null;
  bond: number | null;
  cash: number | null;
  netAssets: number | null;
}

export interface FundPortfolioResponse {
  allocations: AssetAllocation[];
  holdingSource: string | null;
  code: string;
  holdings: Holding[];
  holdingPeriod: string | null;
  holdingChanges: HoldingChange[];
  holdingChangeNotice?: string;
  industries: IndustryAllocation[];
  industryPeriod: string | null;
  retrievedAt: string;
  sources: { holdings: string; industries: string; allocations: string | null };
}

export interface AlipayFundChannel {
  provider: string;
  configured: boolean;
  available: boolean;
  message?: string;
  code?: string;
  name?: string;
  type?: string;
  nav?: number | string;
  navDate?: string;
  dailyGrowthPercent?: number | string;
  riskLevel?: string;
  saleStatus?: string;
  feeRate?: number | string;
  retrievedAt?: string;
}

export interface FundSearchItem {
  code: string;
  name: string;
  type: string;
  pinyin?: string;
}

export interface FundSearchResponse {
  query: string;
  funds: FundSearchItem[];
  catalogSize?: number;
  provider: string;
  retrievedAt: string;
}

export interface AIAnalysisResponse {
  createdAt: number;
  asOf: string;
  estimateTime: string | null;
  analysisContractVersion: 2;
  analysis: string;
  model: string;
  code: string;
  recentInformationCount?: number;
  recentInformationAsOf?: string | null;
  knowledgeCount?: number;
  knowledgeSources?: string[];
  actionRecommendation: {
    action: "买入" | "持有" | "减仓" | "卖出";
    confidence: "高" | "中" | "低";
    perspective: "持仓视角" | "未持仓视角";
  };
}

export interface InvestorMemory {
  version: 1;
  riskPreference: "保守" | "稳健" | "进取";
  investmentHorizon: "短线" | "波段" | "中长期";
  executionPreference: "分批交易" | "定投为主" | "一次性交易";
  frequentSectors: Array<{
    name: string;
    count: number;
  }>;
}

export type AIChatRole = "user" | "assistant";

export interface AIChatMessage {
  role: AIChatRole;
  content: string;
}

export interface AIChatResponse {
  chatContractVersion: 1;
  reply: string;
  model: string;
  code: string;
  recentInformationCount?: number;
  recentInformationAsOf?: string | null;
  knowledgeCount?: number;
  knowledgeSources?: string[];
  createdAt: string;
}

export interface RealtimeQuote {
  name: string;
  code: string;
  now: number;
  open: number;
  low: number;
  high: number;
  volume: number;
  amount: number;
  change: number;
  percent: number;
  yesterday: number;
  source?: string;
}

export interface SecurityQuote {
  code: string;
  name: string;
  price: number;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  volume: number | null;
  amount: number | null;
}

export interface SecurityQuotesResponse {
  quotes: SecurityQuote[];
  reference?: { items: Array<{ code: string; changePercent: number }>; url: string; fetchedAt: string } | null;
  retrievedAt?: string;
  source?: string;
  notice?: string;
}

export interface RealtimeMarketResponse {
  closeDate?: string;
  closeSource?: string;
  provider: string;
  session: {
    region: "cn" | "us";
    name: string;
    timeZone: "Asia/Shanghai" | "America/New_York";
    phase: "pre" | "open" | "break" | "closed" | "weekend";
    phaseLabel: string;
    isOpen: boolean;
    localTime: string;
    chinaTime: string;
    newYorkTime: string;
  };
  quotes: RealtimeQuote[];
  retrievedAt: string;
  notice: string;
  totalAmount: number | null;
  capitalFlow: {
    latest: null | {
      time: string;
      mainNet: number;
      smallNet: number;
      mediumNet: number;
      largeNet: number;
      superLargeNet: number;
    };
    points: Array<{ time: string; mainNet: number }>;
    unit: string;
  };
  northbound: {
    available: boolean;
    northbound: null | {
      time: string;
      routeOneNet: number | null;
      routeOneBalance: number | null;
      routeTwoNet: number | null;
      routeTwoBalance: number | null;
      total: number | null;
    };
    unit: string;
    notice: string;
  };
  sectors: Array<{
    code: string;
    name: string;
    netInflow: number | null;
    changePercent: number | null;
  }>;
}

export interface WatchFund {
  code: string;
  name: string;
  type: string;
  date: string;
  nav: number | null;
  dayGrowth: number | null;
  source: string;
}

export interface WatchlistResponse {
  funds: WatchFund[];
  provider: string;
  retrievedAt: string;
}

export interface RiskWorkspaceResponse {
  funds: Array<{
    code: string;
    name: string;
    metrics: FundMetrics;
    score: FundScore;
  }>;
  correlation: {
    labels: string[];
    matrix: Array<Array<number | null>>;
    observationDays: number;
  };
  highCorrelationPairs: Array<{
    leftCode: string;
    rightCode: string;
    leftName: string;
    rightName: string;
    value: number;
  }>;
  retrievedAt: string;
  notice: string;
}

export interface IndustryValuation {
  code: string;
  name: string;
  sourceIndustry: string;
  price: number | null;
  changePercent: number | null;
  turnoverRate: number | null;
  pe: number | null;
  pb: number | null;
  pePercentile: number | null;
  pbPercentile: number | null;
  valuationPercentile: number | null;
  pricePosition1y: number | null;
  return1y: number | null;
}

export interface HoldingValuationSecurity {
  code: string;
  name: string;
  weight: number;
  price: number | null;
  changePercent: number | null;
  pe: number | null;
  peKind: "TTM" | "动态" | null;
  pb: number | null;
}

export interface HoldingsValuation {
  available: boolean;
  pe: number | null;
  pb: number | null;
  peLabel: string;
  coverage: number;
  peCoverage: number;
  pbCoverage: number;
  disclosedWeight: number;
  method: string;
  securities: HoldingValuationSecurity[];
  retrievedAt: string;
  source: string;
  notice: string;
}

export interface ValuationResponse {
  code: string;
  mode: "industry" | "holdings" | "unavailable";
  industries: IndustryValuation[];
  holdingsValuation: HoldingsValuation | null;
  industryDeferred: boolean;
  fundNavContext: {
    position1y: number | null;
    return1y: number | null;
    startDate: string | null;
    endDate: string | null;
  };
  retrievedAt: string;
  source: string;
  notice: string;
}

export interface NewsItem {
  type: "announcement" | "news";
  partialTitle?: boolean;
  category: string;
  title: string;
  summary: string;
  publishedAt: string;
  source: string;
  url: string;
  fundCode: string;
  fundName: string;
  severity: "high" | "medium" | "low";
  relevance: number;
  reason: string;
}

export interface NewsWorkspaceResponse {
  items: NewsItem[];
  mode: string;
  modelConfigured: boolean;
  retrievedAt: string;
  notice: string;
}

export interface GeneratedReport {
  id: string;
  type: "morning" | "evening";
  title: string;
  trigger: "manual" | "schedule";
  generatedAt: string;
  summary: string;
  alerts: string[];
  actions: Array<{ code: string; name: string; signal: string; steps: string[] }>;
  sources: string[];
  notice: string;
}

export interface ReportsResponse {
  schedules: Array<{ type: "morning" | "evening"; label: string; time: string; enabled: boolean }>;
  reports: GeneratedReport[];
  timezone: string;
  serverDate: string;
  retrievedAt: string;
  notice: string;
  report?: GeneratedReport;
}

export interface McpProviderStatus {
  provider: "eastmoney" | "hithink" | "alipay" | "rag" | "pages";
  connected: boolean;
  configured: boolean;
  tools: string[];
  error?: string;
}

export interface McpStatusResponse {
  providers: McpProviderStatus[];
  checkedAt: string;
}
