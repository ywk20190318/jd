# Chrome 扩展：京东实际请求 Cookie 双面板同步

## 功能
- 使用 Chrome `webRequest.onBeforeSendHeaders` 监听 `https://im-x.jd.com/dsp/np`。
- 从浏览器实际请求头读取 `Cookie`，不是通过 `document.cookie` 或 Cookie 存储 API 拼装。
- 用 `pin` / `pt_pin` 识别账号。
- 延迟 5 秒后将完整 Cookie 同步到呆呆面板和青龙的 `WEBJD_COOKIE`。
- 仅更新同一账号记录；找不到时新增。青龙已有记录会重新启用。

## 安装
1. 下载本目录全部文件，放在同一个文件夹。
2. Chrome 打开 `chrome://extensions/`。
3. 开启「开发者模式」→「加载已解压的扩展程序」→ 选择本目录。
4. 点击扩展图标进入设置，填写呆呆面板和青龙的地址、API 凭据并保存授权。
5. 登录京东并正常浏览，等待浏览器发出目标请求；扩展捕获后延迟 5 秒自动同步。

## 权限说明
- `webRequest`：观察指定请求的请求头，不阻断、不修改请求。
- `https://im-x.jd.com/*`：只对目标京东请求域名启用监听。
- 面板站点权限：保存设置时按用户填写的面板 Origin 动态申请。
- `storage`：在本机保存配置、捕获到的 Cookie 和同步状态。

## 注意
- Chrome 扩展的 webRequest 监听只能捕获实际发生的请求。若京东页面没有发出 `/dsp/np` 请求，就不会有 Cookie 可同步。
- 完整 Cookie 是登录凭据。不要公开分享扩展存储、调试日志或 Cookie。
- 此目录扩展独立工作，不需要继续运行旧油猴脚本的 Cookie 同步功能；避免两套程序重复写入。


## 完整 ZIP 安装包（GitHub Releases）

仓库通过 GitHub Actions 自动打包此目录，并发布为 Release 附件：
- 文件名：`chrome-jd-cookie-sync-v1.0.0.zip`
- 解压后，在 Chrome 的 `chrome://extensions/` 开启开发者模式，选择「加载已解压的扩展程序」并选中解压目录。
- Release 页面： https://github.com/ywk20190318/jd/releases
