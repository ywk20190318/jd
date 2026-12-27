const fields = ["daidaiUrl","daidaiKey","daidaiSecret","qinglongUrl","qinglongId","qinglongSecret"];
const status = document.getElementById("status");
async function refresh() {
  const data = await chrome.storage.local.get(["config","status"]);
  const c = data.config || {};
  const map = { daidaiUrl:"daidaiUrl", daidaiKey:"daidaiKey", daidaiSecret:"daidaiSecret",
    qinglongUrl:"qinglongUrl", qinglongId:"qinglongId", qinglongSecret:"qinglongSecret" };
  for (const [id,key] of Object.entries(map)) document.getElementById(id).value = c[key] || "";
  const s = data.status;
  status.textContent = s ? s.status + "\n" + s.detail + "\n更新时间：" + new Date(s.time).toLocaleString() :
    "等待捕获 www.jd.com 或 im-x.jd.com 请求。";
}
document.getElementById("save").addEventListener("click", async () => {
  const config = Object.fromEntries(fields.map(id => [id, document.getElementById(id).value.trim()]));
  const origins = [];
  for (const key of ["daidaiUrl","qinglongUrl"]) {
    const raw = config[key];
    if (!raw) continue;
    let u;
    try { u = new URL(raw); } catch { status.textContent = "地址格式错误：" + raw; return; }
    if (!["http:","https:"].includes(u.protocol)) { status.textContent = "面板地址必须使用 http 或 https"; return; }
    origins.push(u.origin + "/*");
  }
  const granted = origins.length ? await chrome.permissions.request({ origins }) : true;
  if (!granted) { status.textContent = "未获得面板站点访问权限，配置未保存。"; return; }
  await chrome.storage.local.set({ config });
  status.textContent = "配置已保存。打开京东页面，等待 www.jd.com 或 im-x.jd.com 请求后自动同步。";
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.status) void refresh();
});
void refresh();