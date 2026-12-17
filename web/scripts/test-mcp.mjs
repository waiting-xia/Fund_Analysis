import "../server/load-env.mjs";
import { closeMcpConnections, getMcpStatus } from "../server/mcp-client.mjs";

try {
  const status = await getMcpStatus();
  const eastmoney = status.providers.find((item) => item.provider === "eastmoney");
  const hithink = status.providers.find((item) => item.provider === "hithink");
  const alipay = status.providers.find((item) => item.provider === "alipay");
  if (!eastmoney?.connected || !eastmoney.tools.includes("get_stock") || !eastmoney.tools.includes("search_funds")) throw new Error("东方财富 MCP 未正确连接");
  if (hithink?.configured && (!hithink.connected || !hithink.tools.includes("dragon_tiger"))) throw new Error("同花顺 Financial API MCP 未正确连接");
  if (alipay?.configured && (!alipay.connected || !alipay.tools.includes("get_alipay_fund_info"))) throw new Error("蚂蚁财富基金 MCP 未正确连接");
  console.log(JSON.stringify(status, null, 2));
} finally {
  await closeMcpConnections();
}
