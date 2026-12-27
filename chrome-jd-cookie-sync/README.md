# Chrome 扩展：京东实际请求 Cookie 双面板同步

## 功能
- 使用 Chrome `webRequest.onBeforeSendHeaders` 同时监听 `https://www.jd.com/*` 和 `https://im-x.jd.com/*`。
- 从浏览器实际请求头读取 `Cookie`，不是通过 `document.cookie` 或 Cookie 存储 API 拼装。
- 只处理请求头中包含 `pin` 或 `pt_pin` 的请求，并用它识别账号。
- 连续请求合并：最近一次有效捕获后等待 5 秒，再同步完整请求 Cookie。
- 捕获时弹出 Chrome 通知；同步完成后再次通知，分别显示呆呆面板和青龙的结果。
- 状态页显示请求来源、Cookie 条目数和账号，不显示 Cookie 明文。
- 将 Cookie 同步到呆呆面板和青龙的 `WEBJD_COOKIE`；仅更新同一账号记录，找不到时新增。

## 安装
1. 下载 Release 中的 ZIP 并解压。
2. Chrome 打开 `chrome://extensions/`。
3. 开启「开发者模式」→「加载已解压的扩展程序」→ 选择解压后的目录。
4. 点击扩展图标进入设置，填写呆呆面板和青龙的地址、API 凭据并保存。保存时不再弹出站点授权窗口。
5. 登录京东并正常浏览。扩展捕获到任一目标域名的有效请求后，等待 5 秒自动同步。

## 权限说明
- `webRequest`：观察指定京东请求的请求头，不阻断、不修改请求。
- `notifications`：显示 Cookie 捕获和同步结果通知。
- `http://*/*`、`https://*/*`：允许访问用户配置的呆呆面板和青龙面板地址，无需在保存配置时再逐个申请站点权限。
- `storage`：在本机保存配置、捕获到的 Cookie 和同步状态。

## 安全与权限提示
- 为实现保存后直接可用，扩展声明了 HTTP/HTTPS 广泛站点访问权限。Chrome 可能在安装或更新扩展时显示一次权限确认；这是浏览器的安装级权限提示，不能由扩展静默绕过。保存配置时不会再弹出站点授权窗口。
- 扩展只向配置的呆呆面板和青龙地址发送同步请求。
- 完整 Cookie 是登录凭据。不要公开分享扩展存储、调试日志或 Cookie；通知不会显示 Cookie 明文。

## 注意
- 扩展只能捕获实际发生的请求。如果页面没有向这两个域名发出带有 `pin` / `pt_pin` 的请求，就不会触发同步。
- 本扩展独立工作，不需要继续运行旧油猴脚本的 Cookie 同步功能，避免两套程序重复写入。

## Release
- 版本：`1.0.2`
- 文件名：`chrome-jd-cookie-sync-v1.0.2.zip`
- Release 页面：https://github.com/ywk20190318/jd/releases
