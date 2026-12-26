/* 京东实际请求 Cookie 捕获与双面板同步
 * 只监听指定请求；不记录 Cookie 明文到控制台。
 */
const TARGET = "https://im-x.jd.com/dsp/np";
const ENV_NAME = "WEBJD_COOKIE";
const STORAGE = { config: "config", status: "status", pending: "pendingCookie" };

const logStatus = async (status, detail) => {
  await chrome.storage.local.set({ [STORAGE.status]: { status, detail, time: Date.now() } });
};

function decodePin(value) {
  try { return decodeURIComponent(String(value || "")).trim(); }
  catch { return String(value || "").trim(); }
}
function getUsername(cookie) {
  const fields = {};
  for (const part of String(cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    if (k === "pin" || k === "pt_pin") fields[k] = part.slice(i + 1).trim();
  }
  return decodePin(fields.pin || fields.pt_pin || "");
}
function normalizeUsername(value) {
  return decodePin(value).replace(/^["']|["']$/g, "").trim();
}
function extractUsername(value) { return getUsername(value); }
function required(value, label) {
  const s = String(value || "").trim();
  if (!s || s.startsWith("请填写")) throw new Error("请先配置 " + label);
  return s;
}
function root(value, label) {
  const s = String(value || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(s)) throw new Error(label + "地址格式错误");
  return s;
}
async function request(url, options = {}) {
  const response = await fetch(url, options);
  let body = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) throw new Error(body.error || body.message || ("HTTP " + response.status));
  return body;
}
async function syncDaidai(cookie, username, config) {
  const api = root(config.daidaiUrl, "呆呆面板") .replace(/\/api(?:\/v1)?$/i, "") + "/api/v1";
  const tokenResult = await request(api + "/open-api/token", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      app_key: required(config.daidaiKey, "呆呆 App Key"),
      app_secret: required(config.daidaiSecret, "呆呆 App Secret")
    })
  });
  const token = tokenResult?.data?.access_token;
  if (!token) throw new Error("呆呆面板获取 Access Token 失败");
  const headers = { Accept: "application/json", Authorization: "Bearer " + token };
  const query = new URLSearchParams({ keyword: ENV_NAME, all: "1" });
  const list = await request(api + "/envs?" + query, { headers });
  const records = Array.isArray(list.data) ? list.data.filter(x => x?.name === ENV_NAME) : [];
  const matches = records.filter(x =>
    normalizeUsername(x.remarks) === username ||
    normalizeUsername(extractUsername(x.value)) === username
  ).sort((a, b) => Number(a.id) - Number(b.id));
  if (matches.length) {
    const target = matches[0];
    await request(api + "/envs/" + encodeURIComponent(target.id), {
      method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ value: cookie, remarks: username, enabled: true })
    });
    return "呆呆面板：已更新 " + username + "（ID " + target.id + "）";
  }
  await request(api + "/envs", {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ name: ENV_NAME, value: cookie, remarks: username, enabled: true })
  });
  return "呆呆面板：已新增 " + username;
}
async function syncQinglong(cookie, username, config) {
  const panel = root(config.qinglongUrl, "青龙面板");
  const q = new URLSearchParams({
    client_id: required(config.qinglongId, "青龙 Client ID"),
    client_secret: required(config.qinglongSecret, "青龙 Client Secret")
  });
  const tokenResult = await request(panel + "/open/auth/token?" + q);
  const token = tokenResult?.data?.token;
  if (!token) throw new Error("青龙获取 Token 失败");
  const headers = { Accept: "application/json", Authorization: "Bearer " + token };
  const list = await request(panel + "/open/envs?" + new URLSearchParams({ searchValue: ENV_NAME }), { headers });
  const records = Array.isArray(list.data) ? list.data.filter(x => x?.name === ENV_NAME) : [];
  const matches = records.filter(x =>
    normalizeUsername(x.remarks) === username ||
    normalizeUsername(extractUsername(x.value)) === username
  ).sort((a, b) => Number(a.id) - Number(b.id));
  if (matches.length) {
    const target = matches[0];
    await request(panel + "/open/envs", {
      method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ id: Number(target.id), name: ENV_NAME, value: cookie, remarks: username })
    });
    await request(panel + "/open/envs/enable", {
      method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify([Number(target.id)])
    });
    return "青龙面板：已更新并启用 " + username + "（ID " + target.id + "）";
  }
  await request(panel + "/open/envs", {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify([{ name: ENV_NAME, value: cookie, remarks: username }])
  });
  return "青龙面板：已新增 " + username;
}
async function syncPending() {
  const data = await chrome.storage.local.get([STORAGE.config, STORAGE.pending]);
  const config = data[STORAGE.config] || {};
  const cookie = data[STORAGE.pending]?.cookie;
  if (!cookie) return;
  const username = getUsername(cookie);
  if (!username) {
    await logStatus("读取失败", "目标请求 Cookie 中没有 pin / pt_pin，未执行同步。");
    return;
  }
  await logStatus("同步中", "已捕获目标请求 Cookie（" + cookie.split(";").filter(Boolean).length + " 项），账号：" + username);
  const results = await Promise.allSettled([
    syncDaidai(cookie, username, config),
    syncQinglong(cookie, username, config)
  ]);
  const labels = ["呆呆面板", "青龙面板"];
  const lines = results.map((r, i) => r.status === "fulfilled" ? "✓ " + r.value :
    "✗ " + labels[i] + "：" + (r.reason?.message || String(r.reason)));
  await logStatus(results.every(r => r.status === "fulfilled") ? "同步完成" : "同步未完全成功",
    "京东账号：" + username + "\n" + lines.join("\n"));
}

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    const header = (details.requestHeaders || []).find(h => h.name.toLowerCase() === "cookie");
    if (!header?.value) return;
    // 仅保存内存/本地扩展存储供同步使用，不输出 Cookie 明文。
    chrome.storage.local.set({
      [STORAGE.pending]: { cookie: header.value, capturedAt: Date.now(), requestId: details.requestId }
    }).then(() => {
      void logStatus("已捕获请求 Cookie", "已取得 im-x.jd.com/dsp/np 实际请求头，5 秒后开始同步。");
      setTimeout(() => { void syncPending().catch(async e => {
        await logStatus("同步失败", e?.message || String(e));
      }); }, 5000);
    });
  },
  { urls: [TARGET + "*"] },
  ["requestHeaders", "extraHeaders"]
);

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onInstalled.addListener(() => {
  void logStatus("等待请求", "打开京东页面，等待 im-x.jd.com/dsp/np 请求。");
});
