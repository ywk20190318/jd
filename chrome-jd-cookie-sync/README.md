# Chrome 扩展：京东 Cookie 双面板同步

## 工作方式
- 点击设置页「打开京东并检测 Cookie」，扩展打开 `https://www.jd.com/`。
- 京东页面加载后等待 5 秒，内容脚本通知扩展后台开始读取。
- 后台调用 `chrome.cookies.getAll({url: "https://im-x.jd.com/dsp/np?"})`，按目标请求 URL 的 Cookie 作用域筛选，可读取 HttpOnly Cookie。
- 这与仓库油猴脚本的 `GM_cookie.list({ url: COOKIE_SOURCE_URL })` 读取方式一致；不再依赖 `webRequest` 捕获某个实际请求头。
- 使用 `pin` / `pt_pin` 识别账号，然后并行同步呆呆面板和青龙。
- 捕获和同步结果通过 Chrome 通知显示；Cookie 明文不显示在通知或状态页。

## 安装
1. 下载 Release ZIP 并解压。
2. Chrome 打开 `chrome://extensions/`，开启开发者模式，加载解压目录。
3. 在扩展设置中填写呆呆面板和青龙 API 配置并保存。
4. 点击「打开京东并检测 Cookie」，确认京东已登录。扩展等待 5 秒后读取并同步。

## 权限
- `cookies`：读取适用于京东目标接口 URL 的 Cookie，包括 HttpOnly Cookie。
- `https://im-x.jd.com/*`：允许查询该目标域名的 Cookie。
- `https://www.jd.com/*`：在京东页面加载后触发读取流程。
- `http://*/*`、`https://*/*`：允许访问用户配置的呆呆面板和青龙面板地址。
- `storage`、`notifications)：保存配置/状态并显示通知。

Chrome 可能在安装或更新扩展时提示权限确认；保存配置时不会再单独申请站点权限。

## 安全
完整 Cookie 是登录凭据。扩展只向用户配置的呆呆面板和青龙地址发送 Cookie，不在界面或通知中显示 Cookie 明文。请勿分享扩展存储或调试数据。

## Release
- 版本：`1.0.3`
- 文件名：`chrome-jd-cookie-sync-v1.0.3.zip`
- Release：https://github.com/ywk20190318/jd/releases
