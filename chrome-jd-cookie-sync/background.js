/* 京东 Cookie 捕获与呆呆面板 / 青龙面板同步
 * Cookie 只从触发标签页所属 Cookie Store 读取一次（包括 HttpOnly）。
 * 两个面板分别沿用原油猴脚本已验证的 API、认证和环境变量匹配逻辑。
 */
"use strict";

const ENV_NAME = "WEBJD_COOKIE";
const COOKIE_SOURCE_URL = "https://im-x.jd.com/dsp/np?";
const REQUEST_TIMEOUT = 15000;
const STORAGE = { config: "config", status: "status" };
let syncInProgress = false;

async function setStatus(status, detail) {
  await chrome.storage.local.set({
    [STORAGE.status]: { status, detail: String(detail || ""), time: Date.now() }
  });
}
async function notify(title, message) {
  try {
    await chrome.notifications.create({
      type: "basic", iconUrl: chrome.runtime.getURL("notification.svg"),
      title, message: String(message || "").slice(0, 240), priority: 1
    });
  } catch (error) { console.warn("通知显示失败：", error?.message || String(error)); }
}
function decodePin(value) {
  const raw = String(value || "").trim();
  try { return decodeURIComponent(raw).trim(); } catch { return raw; }
}
function normalizeUsername(value) {
  return decodePin(value).replace(/^["']|["']$/g, "").trim();
}
function extractUsername(value) {
  const fields = {};
  for (const part of String(value || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim().toLowerCase();
    if (key === "pin" || key === "pt_pin") fields[key] = part.slice(index + 1).trim();
  }
  return decodePin(fields.pin || fields.pt_pin || "");
}
function required(value, label) {
  const text = String(value || "").trim();
  if (!text || text.startsWith("请填写")) throw new Error("请先配置 " + label);
  return text;
}
function normalizeRoot(value, label, apiSuffix = "") {
  const raw = String(value || "").trim().replace(/\/+$/, "");
  if (!raw || !/^https?:\/\//i.test(raw)) throw new Error(label + "地址未配置或格式错误");
  return raw.replace(/\/api(?:\/v1)?$/i, "") + apiSuffix;
}
async function request(method, url, data, token, label) {
  const headers = { Accept: "application/json" };
  if (data !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  let response, raw;
  try {
    response = await fetch(url, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data),
      signal: controller.signal, credentials: "omit", cache: "no-store"
    });
    raw = await response.text();
  } catch (error) {
    if (error?.name === "AbortError") throw new Error(label + "请求超时（15 秒）");
    throw new Error("无法连接" + label + "：" + (error?.message || String(error)));
  } finally { clearTimeout(timeoutId); }
  const endpoint = (() => {
    try { return method + " " + new URL(url).pathname; }
    catch { return method + " 面板 API"; }
  })();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; }
  catch {
    if (!response.ok) throw new Error(label + " " + endpoint + " 返回非 JSON 响应（HTTP " +
      response.status + "）：" + raw.slice(0, 240));
    throw new Error(label + " " + endpoint + " 返回了无法解析的 JSON 响应");
  }
  if (!response.ok) {
    const detail = body.error || body.message || body.msg || raw.slice(0, 240) || ("HTTP " + response.status);
    throw new Error(label + " " + endpoint + "：" + String(detail) + "（HTTP " + response.status + "）");
  }
  return body;
}
async function readCurrentJDCookie(tab) {
  // Manifest 使用 incognito: "split"。普通与无痕窗口分别运行独立 service worker；
  // Cookies API 未指定 storeId 时，读取当前扩展执行上下文对应的 Cookie Store。
  const extensionIsIncognito = Boolean(chrome.extension.inIncognitoContext);
  if (tab && typeof tab.incognito === "boolean" && tab.incognito !== extensionIsIncognito) {
    throw new Error("标签页所属窗口与扩展执行环境不一致。请在对应窗口中点击扩展图标重新同步。");
  }
  let cookies;
  try {
    cookies = await chrome.cookies.getAll({ url: COOKIE_SOURCE_URL });
  } catch (error) {
    throw new Error("读取当前" + (extensionIsIncognito ? "无痕" : "普通") +
      "窗口的 im-x.jd.com Cookie 失败：" + (error?.message || String(error)) +
      "。请检查扩展是否允许在无痕模式运行，以及 cookies / im-x.jd.com 主机权限。");
  }
  const items = (cookies || []).filter(item => item && item.name && item.value !== undefined);
  if (!items.length) throw new Error("当前" + (extensionIsIncognito ? "无痕" : "普通") +
    "窗口没有读取到适用于 " + COOKIE_SOURCE_URL + " 的 Cookie。请先在这个窗口登录京东。");
  const pinItem = items.find(item => item.name === "pin") || items.find(item => item.name === "pt_pin");
  const username = pinItem ? decodePin(pinItem.value) : "";
  if (!username) throw new Error("已读取 " + items.length + " 项 Cookie，但没有找到 pin 或 pt_pin。");
  const value = items.map(item => String(item.name) + "=" + String(item.value)).join("; ") + ";";
  return { username, value, count: items.length, incognito: extensionIsIncognito };
}

// 呆呆面板：POST /open-api/token；GET /envs；PUT /envs/{id} 或 POST /envs。
async function syncToDaidai(current, config) {
  const root = normalizeRoot(config.daidaiUrl, "呆呆面板", "/api/v1");
  await setStatus("呆呆面板：获取令牌", "正在请求呆呆面板 /open-api/token…");
  const tokenResult = await request("POST", root + "/open-api/token", {
    app_key: required(config.daidaiKey, "呆呆面板 App Key"),
    app_secret: required(config.daidaiSecret, "呆呆面板 App Secret")
  }, null, "呆呆面板");
  const token = tokenResult?.data?.access_token;
  if (!token) throw new Error("呆呆面板 Access Token 获取失败，请检查 App Key / App Secret。");
  await setStatus("呆呆面板：查询账号", "Access Token 已获取，正在查询 WEBJD_COOKIE…");
  const query = new URLSearchParams({ keyword: ENV_NAME, all: "1" });
  const result = await request("GET", root + "/envs?" + query.toString(), undefined, token, "呆呆面板");
  const records = (Array.isArray(result.data) ? result.data : []).filter(x => x?.name === ENV_NAME);
  const username = normalizeUsername(current.username);
  const matches = records.filter(x => normalizeUsername(x.remarks) === username ||
    normalizeUsername(extractUsername(x.value)) === username).sort((a,b) => Number(a.id)-Number(b.id));
  await setStatus("呆呆面板：账号匹配完成", "共找到 " + records.length + " 条 WEBJD_COOKIE，当前账号匹配 " + matches.length + " 条。");
  if (matches.length) {
    const target = matches[0];
    await setStatus("呆呆面板：正在更新", "正在覆盖 " + current.username + "（环境变量 ID " + target.id + "）…");
    await request("PUT", root + "/envs/" + encodeURIComponent(target.id), {
      value: current.value, remarks: current.username, enabled: true
    }, token, "呆呆面板");
    return "已覆盖 " + current.username + "（ID " + target.id + "）";
  }
  await setStatus("呆呆面板：正在新增", "未找到当前账号，正在新增 " + current.username + "…");
  await request("POST", root + "/envs", {
    name: ENV_NAME, value: current.value, remarks: current.username, enabled: true
  }, token, "呆呆面板");
  return "已新增 " + current.username;
}

// 青龙面板：GET /open/auth/token；GET /open/envs；PUT /open/envs + /enable 或 POST /open/envs。
async function syncToQinglong(current, config) {
  const root = normalizeRoot(config.qinglongUrl, "青龙面板");
  const clientId = required(config.qinglongClientId, "青龙 Client ID");
  const clientSecret = required(config.qinglongClientSecret, "青龙 Client Secret");
  await setStatus("青龙面板：获取令牌", "正在请求青龙面板 /open/auth/token…");
  const authQuery = new URLSearchParams({ client_id: clientId, client_secret: clientSecret });
  const auth = await request("GET", root + "/open/auth/token?" + authQuery.toString(), undefined, null, "青龙面板");
  const token = auth?.data?.token;
  if (!token) throw new Error("青龙 Token 获取失败，请检查 Client ID / Client Secret 和应用权限。");
  await setStatus("青龙面板：查询账号", "Token 已获取，正在查询 WEBJD_COOKIE…");
  const query = new URLSearchParams({ searchValue: ENV_NAME });
  const result = await request("GET", root + "/open/envs?" + query.toString(), undefined, token, "青龙面板");
  const records = (Array.isArray(result.data) ? result.data : []).filter(x => x?.name === ENV_NAME);
  const username = normalizeUsername(current.username);
  const matches = records.filter(x => normalizeUsername(x.remarks) === username ||
    normalizeUsername(extractUsername(x.value)) === username).sort((a,b) => Number(a.id)-Number(b.id));
  await setStatus("青龙面板：账号匹配完成", "共找到 " + records.length + " 条 WEBJD_COOKIE，当前账号匹配 " + matches.length + " 条。");
  if (matches.length) {
    const target = matches[0];
    await setStatus("青龙面板：正在更新", "正在覆盖 " + current.username + "（环境变量 ID " + target.id + "）…");
    await request("PUT", root + "/open/envs", {
      id: Number(target.id), name: ENV_NAME, value: current.value, remarks: current.username
    }, token, "青龙面板");
    await setStatus("青龙面板：正在启用", "正在确保账号 " + current.username + " 处于启用状态…");
    await request("PUT", root + "/open/envs/enable", [Number(target.id)], token, "青龙面板");
    return "已覆盖并启用 " + current.username + "（ID " + target.id + "）";
  }
  await setStatus("青龙面板：正在新增", "未找到当前账号，正在新增 " + current.username + "…");
  await request("POST", root + "/open/envs", [{
    name: ENV_NAME, value: current.value, remarks: current.username
  }], token, "青龙面板");
  return "已新增 " + current.username;
}

async function syncCookie(manual = false, sourceTab = null) {
  if (syncInProgress) {
    await setStatus("同步进行中", "当前同步尚未完成，请稍后再试。");
    return;
  }
  syncInProgress = true;
  let current;
  try {
    await setStatus("正在读取京东 Cookie", "步骤 1/3：从当前扩展运行环境读取 " +
      COOKIE_SOURCE_URL + " 适用的 Cookie（包括 HttpOnly）…");
    current = await readCurrentJDCookie(sourceTab);
    await setStatus("京东 Cookie 读取成功", "步骤 1/3：账号 " + current.username + "；Cookie 条目 " +
      current.count + "；来源窗口 " + (current.incognito ? "无痕" : "普通") + "。");
    const data = await chrome.storage.local.get(STORAGE.config);
    const config = data[STORAGE.config] || {};
    const targets = Array.isArray(config.targets) && config.targets.length
      ? config.targets : ["daidai", "qinglong"];
    const results = [];
    for (const target of targets) {
      try {
        if (target === "daidai") {
          const result = await syncToDaidai(current, config);
          results.push({ ok: true, label: "呆呆面板", detail: result });
        } else if (target === "qinglong") {
          const result = await syncToQinglong(current, config);
          results.push({ ok: true, label: "青龙面板", detail: result });
        }
      } catch (error) {
        results.push({ ok: false, label: target === "daidai" ? "呆呆面板" : "青龙面板",
          detail: error?.message || String(error) });
      }
      const lines = results.map(x => (x.ok ? "✓ " : "✗ ") + x.label + "：" + x.detail);
      await setStatus("同步进度：" + results.length + "/" + targets.length,
        "京东账号：" + current.username + "\n" + lines.join("\n") +
        (results.length < targets.length ? "\n下一个目标：" + (targets[results.length] === "daidai" ? "呆呆面板" : "青龙面板") : ""));
    }
    const okCount = results.filter(x => x.ok).length;
    const allOk = okCount === results.length && results.length > 0;
    const summary = "京东账号：" + current.username + "\n" +
      results.map(x => (x.ok ? "✓ " : "✗ ") + x.label + "：" + x.detail).join("\n");
    await setStatus(allOk ? "同步全部完成" : okCount ? "部分面板同步成功" : "同步失败", summary);
    await notify(allOk ? "京东 Cookie 同步完成" : "京东 Cookie 同步结果", summary);
  } catch (error) {
    const message = error?.message || String(error);
    await setStatus("同步失败", message);
    await notify("京东 Cookie 同步失败", message);
  } finally {
    if (current) current.value = "";
    syncInProgress = false;
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "JD_COOKIE_CAPTURE_PAGE_READY" && message?.type !== "JD_COOKIE_SYNC_NOW") return;
  if (message.type === "JD_COOKIE_SYNC_NOW" && Number.isInteger(message.tabId)) {
    chrome.tabs.get(message.tabId, tab => {
      if (chrome.runtime.lastError) {
        void setStatus("读取失败", "无法取得指定京东标签页：" + chrome.runtime.lastError.message);
        return;
      }
      void syncCookie(true, tab);
    });
  } else {
    void syncCookie(false, sender && sender.tab);
  }
  sendResponse?.({ ok: true });
});
chrome.runtime.onInstalled.addListener(() => {
  void setStatus("等待京东页面", "请在设置页配置呆呆面板和/或青龙面板，然后打开已登录京东页面。");
});
