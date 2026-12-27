const fieldIds = ["daidaiUrl","daidaiKey","daidaiSecret","qinglongUrl","qinglongClientId","qinglongClientSecret"];
const statusEl = document.getElementById("status");
async function refresh() {
  const data = await chrome.storage.local.get(["config","status"]);
  const config = data.config || {};
  for (const id of fieldIds) document.getElementById(id).value = config[id] || "";
  const targets = Array.isArray(config.targets) ? config.targets : ["daidai","qinglong"];
  document.getElementById("targetDaidai").checked = targets.includes("daidai");
  document.getElementById("targetQinglong").checked = targets.includes("qinglong");
  const s = data.status;
  statusEl.textContent = s ? s.status + "\n" + s.detail + "\n更新时间：" + new Date(s.time).toLocaleString()
    : "等待配置面板并读取京东 Cookie。";
}
document.getElementById("save").addEventListener("click", async () => {
  const targets = [];
  if (document.getElementById("targetDaidai").checked) targets.push("daidai");
  if (document.getElementById("targetQinglong").checked) targets.push("qinglong");
  if (!targets.length) { statusEl.textContent = "请至少选择一个同步目标。"; return; }
  const config = Object.fromEntries(fieldIds.map(id => [id, document.getElementById(id).value.trim()]));
  config.targets = targets;
  if (targets.includes("daidai")) {
    try {
      const u = new URL(config.daidaiUrl);
      if (!["http:","https:"].includes(u.protocol) || !u.hostname) throw new Error();
    } catch { statusEl.textContent = "请填写有效的呆呆面板 http/https 地址。"; return; }
    if (!config.daidaiKey || !config.daidaiSecret) { statusEl.textContent = "请填写呆呆面板 App Key 和 App Secret。"; return; }
  }
  if (targets.includes("qinglong")) {
    try {
      const u = new URL(config.qinglongUrl);
      if (!["http:","https:"].includes(u.protocol) || !u.hostname) throw new Error();
    } catch { statusEl.textContent = "请填写有效的青龙面板 http/https 地址。"; return; }
    if (!config.qinglongClientId || !config.qinglongClientSecret) { statusEl.textContent = "请填写青龙 Client ID 和 Client Secret。"; return; }
  }
  await chrome.storage.local.set({config});
  statusEl.textContent = "配置已保存。同步目标：" + targets.map(x => x === "daidai" ? "呆呆面板" : "青龙面板").join(" + ");
});
document.getElementById("openJd").addEventListener("click", async () => {
  await chrome.tabs.create({url:"https://www.jd.com/"});
  statusEl.textContent = "已打开京东页面，加载后约 5 秒自动读取 Cookie 并同步到所选面板。";
});
document.getElementById("syncNow").addEventListener("click", async () => {
  const data = await chrome.storage.local.get("config");
  if (!data.config?.targets?.length) { statusEl.textContent = "请先选择同步目标并保存配置。"; return; }
  statusEl.textContent = "正在查找当前窗口中已登录的京东标签页…";
  try {
    const tabs = await chrome.tabs.query({url:["https://*.jd.com/*"]});
    const incognitoContext = Boolean(chrome.extension.inIncognitoContext);
    const candidates = tabs.filter(tab => Boolean(tab.incognito) === incognitoContext)
      .sort((a,b) => Number(Boolean(b.active))-Number(Boolean(a.active)) || Number(b.lastAccessed||0)-Number(a.lastAccessed||0));
    if (!candidates.length) {
      statusEl.textContent = incognitoContext ? "当前无痕窗口没有京东页面，请先在此窗口登录京东。"
        : "当前普通窗口没有京东页面，请先登录京东。";
      return;
    }
    statusEl.textContent = "已找到京东标签页，正在读取对应窗口 Cookie…";
    await chrome.runtime.sendMessage({type:"JD_COOKIE_SYNC_NOW",tabId:candidates[0].id});
  } catch (error) { statusEl.textContent = "无法启动同步：" + (error?.message || String(error)); }
});
chrome.storage.onChanged.addListener((changes,area) => {
  if (area === "local" && changes.status) void refresh();
});
void refresh();
