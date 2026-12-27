// 在京东页面打开后等待 5 秒，通知扩展后台按目标接口 URL 读取 Cookie。
// 不读取 document.cookie，不接触 Cookie 明文。
window.setTimeout(() => {
  chrome.runtime.sendMessage({ type: "JD_COOKIE_CAPTURE_PAGE_READY" }).catch(() => {});
}, 5000);
