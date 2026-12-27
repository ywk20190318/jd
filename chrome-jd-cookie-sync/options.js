const fields = ["daidaiUrl","daidaiKey","daidaiSecret","qinglongUrl","qinglongId","qinglongSecret"];
const status = document.getElementById("status");
async function refresh() {
  const data = await chrome.storage.local.get(["config","status"]);
  const c = data.config || {};
  for (const id of fields) document.getElementById(id).value = c[id] || "";
  const s = data.status;
  status.textContent = s ? s.status + "\n" + s.detail + "\n更新时间：" + new Date(s.time).toLocaleString() :
    "等待打开京东页面并读取 im-x.jd.com 接口适用的 Cookie。";
}
document.getElementById("save").addEventListener("click", async () => {
  const config = Object.fromEntries(fields.map(id => [id, document.getElementById(id).value.trim()]));
  for (const key of ["daidaiUrl","qinglongUrl"]) {
    const raw = config[key];
    if (!raw) continue;
    let u;
    try { u = new URL(raw); } catch { status.textContent = "地址格式错误：" + raw; return; }
    if (!["http:","https:"].includes(u.protocol) || !u.hostname) {
      status.textContent = "面板地址必须使用有效的 http 或 https 地址"; return;
    }
  }
  await chrome.storage.local.set({ config });
  status.textContent = "配置已保存。无需额外站点授权，打开京东页面即可自动捕获并同步。";
});
document.getElementById("openJd").addEventListener("click", async () => {
  await chrome.tabs.create({ url: "https://www.jd.com/" });
  status.textContent = "已打开京东页面，等待 5 秒读取适用于 im-x.jd.com/dsp/np 的 Cookie。";
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.status) void refresh();
});
void refresh();