# 京东 Cookie 双面板同步扩展

一个扩展完成京东 Cookie 到呆呆面板、青龙面板的同步。可选择只同步一个面板，或两个面板同时同步。

## 功能
- 使用 Chrome Cookies API 读取 `https://im-x.jd.com/dsp/np?` 实际请求适用的 Cookie，包含 HttpOnly。
- 采用 Manifest V3 的 incognito split 模式，普通与无痕窗口各自运行独立 service worker；Cookies API 从当前扩展上下文读取对应窗口的 Cookie Store。无痕模式需在扩展管理页手动允许。
- 以 `pin` / `pt_pin` 识别账号，Cookie 只读取一次。
- 分别保留原油猴脚本中的呆呆面板与青龙面板 API、认证、账号匹配和新增/更新逻辑。
- 进度弹窗和设置页实时显示 Cookie 读取、面板令牌、查询、匹配、更新/新增及各面板结果。
- Cookie 明文不会写入扩展存储、状态栏或通知。

## 配置
打开扩展设置，勾选目标面板并填写相应参数：
- 呆呆面板：根地址、Open API App Key、App Secret。
- 青龙面板：根地址、应用 Client ID、Client Secret。

只选中的面板会执行；同时选择两个时按顺序分别同步。一个面板失败不会阻止另一个面板继续执行。

## 使用
1. 在 Chrome 打开 `chrome://extensions`，启用开发者模式并加载本目录。
2. 如需无痕使用，在扩展详情中打开“允许在无痕模式下运行”。
3. 打开设置填写面板参数并保存。
4. 在已登录京东的页面等待约 5 秒自动同步，或点击扩展图标查看进度并手动同步。

## 安全
面板 API 密钥仅保存在本机 Chrome 扩展存储中。请使用权限最小化的面板 API 应用，不要分享密钥。
