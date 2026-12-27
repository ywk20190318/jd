const fields = ["daidaiUrl", "daidaiKey", "daidaiSecret"];
const status = document.getElementById("status");

async function refresh() {
  const data = await chrome.storage.local.get(["config", "status"]);
  const config = data.config || {};
  for (const id of fields) {
    const input = document.getElementById(id);
    if (input) input.value = config[id] || "";
  }
  const current = data.status;
  status.textContent = current
    ? current.status + "\n" + current.detail + "\n更新时间：" + new Date(current.time).toLocaleString()
    : "等待配置呆呆面板并读取京东 Cookie。";
}

document.getElementById("save").addEventListener("click", async () => {
  const config = Object.fromEntries(fields.map(id => [id, document.getElementById(id).value.trim()]));
  if (!config.daidaiUrl) {
    status.textContent = "请填写呆呆面板地址。";
    return;
  }
  let url;
  try { url = new URL(config.daidaiUrl); }
  catch { status.textContent = "呆呆面板地址格式错误。"; return; }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname) {
    status.textContent = "呆呆面板地址必须使用有效的 http 或 https 地址。";
    return;
  }
  if (!config.daidaiKey || !config.daidaiSecret) {
    status.textContent = "请填写呆呆面板 App Key 和 App Secret。";
    return;
  }
  await chrome.storage.local.set({ config });
  status.textContent = "呆呆面板配置已保存。";
});

document.getElementById("openJd").addEventListener("click", async () => {
  await chrome.tabs.create({ url: "https://www.jd.com/" });
  status.textContent = "已打开京东页面，页面加载后约 5 秒自动读取并同步 Cookie。";
});

document.getElementById("syncNow").addEventListener("click", async () => {
  const data = await chrome.storage.local.get("config");
  if (!data.config?.daidaiUrl || !data.config?.daidaiKey || !data.config?.daidaiSecret) {
    status.textContent = "请先填写并保存呆呆面板地址、App Key 和 App Secret。";
    return;
  }
  status.textContent = "正在查找当前窗口中已登录的京东标签页…";
  try {
    const tabs = await chrome.tabs.query({ url: ["https://*.jd.com/*"] });
    const incognitoContext = Boolean(chrome.extension.inIncognitoContext);
    const candidates = tabs.filter(tab => Boolean(tab.incognito) === incognitoContext)
      .sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) ||
        Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0));
    if (!candidates.length) {
      status.textContent = incognitoContext
        ? "当前无痕窗口没有已打开的京东页面。请先在此无痕窗口登录京东并打开京东页面。"
        : "当前普通窗口没有已打开的京东页面。请先登录京东并打开京东页面。";
      return;
    }
    status.textContent = "已找到京东标签页，正在读取对应窗口的 Cookie…";
    await chrome.runtime.sendMessage({ type: "JD_COOKIE_SYNC_NOW", tabId: candidates[0].id });
  } catch (error) {
    status.textContent = "无法启动同步：" + (error?.message || String(error));
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.status) void refresh();
});
void refresh();
