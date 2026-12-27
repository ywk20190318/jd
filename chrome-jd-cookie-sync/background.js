/* 京东 Cookie 捕获与呆呆面板同步
 * API 同步流程以 webjdck-daidai_or_qinglong.js 中已验证的呆呆面板逻辑为准。
 * Chrome cookies API 负责读取目标请求 URL 适用的 Cookie（包含 HttpOnly）。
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
      type: "basic",
      iconUrl: chrome.runtime.getURL("notification.svg"),
      title,
      message: String(message || "").slice(0, 240),
      priority: 1
    });
  } catch (error) {
    console.warn("通知显示失败：", error?.message || String(error));
  }
}

function decodePin(value) {
  const raw = String(value || "").trim();
  try { return decodeURIComponent(raw).trim(); }
  catch { return raw; }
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

function panelApiRoot(config) {
  const raw = String(config.daidaiUrl || "").trim().replace(/\/+$/, "");
  if (!raw) throw new Error("请先配置呆呆面板地址");
  if (!/^https?:\/\//i.test(raw)) throw new Error("呆呆面板网址必须以 http:// 或 https:// 开头");
  return raw.replace(/\/api(?:\/v1)?$/i, "") + "/api/v1";
}

async function panelRequest(method, url, data, token) {
  const headers = { Accept: "application/json" };
  if (data !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  let response;
  let text;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store"
    });
    text = await response.text();
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("请求呆呆面板超时（15 秒）");
    throw new Error("无法连接呆呆面板：" + (error?.message || String(error)));
  } finally {
    clearTimeout(timeoutId);
  }

  let body = {};
  try { body = text ? JSON.parse(text) : {}; }
  catch {
    if (!response.ok) throw new Error("呆呆面板返回非 JSON 响应（HTTP " + response.status + "）：" + text.slice(0, 180));
    throw new Error("呆呆面板返回了无法解析的 JSON 响应");
  }
  if (!response.ok) {
    const detail = body.error || body.message || body.msg || ("HTTP " + response.status);
    throw new Error(String(detail) + "（HTTP " + response.status + "）");
  }
  return body;
}

async function getCookieStoreForTab(tab) {
  if (!tab || typeof tab.id !== "number") {
    throw new Error("无法确定触发同步的京东标签页。请从已登录京东的页面重新触发自动同步。");
  }
  const stores = await chrome.cookies.getAllCookieStores();
  const store = stores.find(item => Array.isArray(item.tabIds) && item.tabIds.includes(tab.id));
  if (!store) {
    throw new Error("找不到当前京东标签页对应的 Cookie Store（" +
      (tab.incognito ? "无痕" : "普通") + "窗口）。请检查扩展的无痕模式权限后重试。");
  }
  // Chrome CookieStore 对象通过 tabIds 关联标签页；无痕属性以触发标签页的 tab.incognito 为准。
  return store;
}

async function readCurrentJDCookie(tab) {
  let cookies;
  let store;
  try {
    store = await getCookieStoreForTab(tab);
    cookies = await chrome.cookies.getAll({ url: COOKIE_SOURCE_URL, storeId: store.id });
  } catch (error) {
    throw new Error("读取 im-x.jd.com 请求 Cookie 失败：" + (error?.message || String(error)) +
      "。请确认扩展已启用 cookies 权限及 im-x.jd.com 主机权限。");
  }

  // 与油猴 GM_cookie.list({url}) 一样，按目标请求 URL 过滤；保留所有匹配项，不按名称去重。
  const items = (cookies || []).filter(item =>
    item && item.name && item.value !== undefined
  );
  if (!items.length) {
    throw new Error("没有读取到适用于 " + COOKIE_SOURCE_URL +
      " 的 Cookie。请先登录京东，再打开 www.jd.com 页面重试。");
  }

  const pinItem = items.find(item => item.name === "pin") ||
    items.find(item => item.name === "pt_pin");
  const username = pinItem ? decodePin(pinItem.value) : "";
  if (!username) {
    throw new Error("已读取目标请求的 " + items.length +
      " 项 Cookie，但没有找到 pin 或 pt_pin，无法识别京东用户名。");
  }

  const value = items.map(item => String(item.name) + "=" + String(item.value)).join("; ") + ";";
  return { username, value, count: items.length, incognito: Boolean(tab.incognito), storeId: store.id };
}

async function getAccessToken(apiRoot, config) {
  await setStatus("正在获取面板令牌", "步骤 2/4：正在请求呆呆面板 /open-api/token…");
  const result = await panelRequest("POST", apiRoot + "/open-api/token", {
    app_key: required(config.daidaiKey, "呆呆面板 App Key").trim(),
    app_secret: required(config.daidaiSecret, "呆呆面板 App Secret").trim()
  });
  const token = result && result.data && result.data.access_token;
  if (!token) throw new Error("获取呆呆面板 Access Token 失败，请检查 App Key / App Secret");
  await setStatus("面板令牌获取成功", "步骤 2/4：Access Token 已获取，准备查询 WEBJD_COOKIE。");
  return token;
}

async function syncToDaidai(current, config) {
  const apiRoot = panelApiRoot(config);
  const token = await getAccessToken(apiRoot, config);
  await setStatus("正在查询面板账号", "步骤 3/4：正在查询呆呆面板中的 WEBJD_COOKIE 环境变量…");
  const query = new URLSearchParams({ keyword: ENV_NAME, all: "1" });
  const listResult = await panelRequest(
    "GET", apiRoot + "/envs?" + query.toString(), undefined, token
  );
  const records = (Array.isArray(listResult.data) ? listResult.data : [])
    .filter(item => item && item.name === ENV_NAME);
  const username = normalizeUsername(current.username);
  const matches = records
    .filter(item => normalizeUsername(item.remarks) === username ||
      normalizeUsername(extractUsername(item.value)) === username)
    .sort((a, b) => Number(a.id) - Number(b.id));

  await setStatus("账号匹配完成", "步骤 3/4：面板中找到 " + records.length + " 条 WEBJD_COOKIE，当前账号匹配到 " + matches.length + " 条。");
  if (matches.length > 0) {
    const target = matches[0];
    await setStatus("正在更新 Cookie", "步骤 4/4：正在覆盖账号 " + current.username + "（环境变量 ID " + target.id + "）…");
    await panelRequest("PUT", apiRoot + "/envs/" + encodeURIComponent(target.id), {
      value: current.value,
      remarks: current.username,
      enabled: true
    }, token);
    return "呆呆面板：已覆盖 " + current.username + "（ID " + target.id + "）";
  }

  await setStatus("正在新增 Cookie", "步骤 4/4：面板中没有该账号，正在新增 " + current.username + "…");
  await panelRequest("POST", apiRoot + "/envs", {
    name: ENV_NAME,
    value: current.value,
    remarks: current.username,
    enabled: true
  }, token);
  return "呆呆面板：已新增 " + current.username;
}

async function syncCookie(manual = false, sourceTab = null) {
  if (syncInProgress) {
    await setStatus("同步进行中", "当前同步尚未完成，请稍后再试。");
    return;
  }
  syncInProgress = true;
  let current;
  try {
    await setStatus("正在读取京东 Cookie", "步骤 1/4：正在定位当前窗口的 Cookie Store，并读取 " + COOKIE_SOURCE_URL + " 适用的 Cookie（包括 HttpOnly）…");
    current = await readCurrentJDCookie(sourceTab);
    await setStatus("京东 Cookie 读取成功", "步骤 1/4：已识别账号 " + current.username + "；读取到 " + current.count + " 项 Cookie；来源窗口：" + (current.incognito ? "无痕" : "普通") + "。");
    const data = await chrome.storage.local.get(STORAGE.config);
    const config = data[STORAGE.config] || {};
    await setStatus("准备上传", "已完成 Cookie 读取，准备向呆呆面板上传。\n账号：" + current.username + "\nCookie 条目：" + current.count + "\n窗口：" + (current.incognito ? "无痕" : "普通"));
    const result = await syncToDaidai(current, config);
    await setStatus("同步完成", "步骤 4/4：上传成功。\n京东账号：" + current.username + "\n窗口：" + (current.incognito ? "无痕" : "普通") + "\n" + result);
    await notify("京东 Cookie 同步完成", "账号：" + current.username + "\n" + result);
  } catch (error) {
    const message = error?.message || String(error);
    await setStatus("同步失败", message);
    await notify("京东 Cookie 同步失败", message);
  } finally {
    // Cookie 只在后台内存中用于本次请求，不写入 chrome.storage。
    if (current) current.value = "";
    syncInProgress = false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "JD_COOKIE_CAPTURE_PAGE_READY" || message?.type === "JD_COOKIE_SYNC_NOW") {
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
  }
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onInstalled.addListener(() => {
  void setStatus("等待京东页面", "保存呆呆面板配置后，打开京东页面；也可以在本设置页点击「立即同步」。");
});
