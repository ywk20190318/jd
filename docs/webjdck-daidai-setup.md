# WEBJD_COOKIE 油猴脚本配置与修改说明

适用脚本：[webjdck-daidai_or_qinglong.user.js](https://github.com/ywk20190318/jd/blob/main/webjdck-daidai_or_qinglong.user.js)（标准安装文件；旧 `.js` 地址保留兼容）  
当前说明对应脚本版本：**1.4.3**  
同步目标：**呆呆面板、青龙面板**，环境变量名称均为 `WEBJD_COOKIE`；可选发送企业微信和 Telegram 通知。

> 本文说明的是用户部署时需要填写的配置，以及哪些代码应保持原样。除非你明确需要改变脚本功能，否则不要修改 Cookie 读取、账号匹配、API 请求和写入逻辑。

## 一、部署前准备\n\n首次安装请使用带 `.user.js` 后缀的 Raw 地址：\n\n`https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.user.js`\n\n先安装并启用 Tampermonkey，再打开该地址，正常情况下会显示脚本安装确认页；点击「安装」即可。若只显示源码，请确认打开的是 `raw.githubusercontent.com` 地址、浏览器已启用 Tampermonkey，且浏览器允许用户脚本扩展运行。

1. 浏览器安装并启用 Tampermonkey（篡改猴），确认脚本已启用。
2. 在京东网页版登录需要同步的账号，脚本匹配页面为 `https://www.jd.com/*`。
3. 在呆呆面板的「系统设置 → Open API」创建应用，记录 App Key 和 App Secret。
4. 给呆呆面板应用配置环境变量读写权限。
5. 如果要同步青龙，在青龙「系统设置 → 应用设置」创建应用，授予环境变量读写权限，取得 Client ID 和 Client Secret（青龙通常要求 `envs` 权限）。
6. 如果要接收通知，准备企业微信机器人 Webhook，或 Telegram Bot Token 与 Chat ID。
7. 确保运行油猴脚本的浏览器设备能够访问已启用的面板及通知服务。

## 二、必须修改的地方

打开脚本，找到顶部的「用户配置区」。呆呆面板三个配置为必填；青龙和通知配置按需填写，不使用的留空即可：

```js
// 一、通知设置（可选）
const QYWX_WEBHOOK = ''; // 企业微信机器人完整 Webhook
const TG_BOT_TOKEN = ''; // Telegram Bot Token
const TG_CHAT_ID = ''; // Telegram Chat ID

// 二、呆呆面板设置（必填）
const DAIDAI_PANEL_URL = 'http://127.0.0.1:5700';
const DAIDAI_APP_KEY = '请填写你的_App_Key';
const DAIDAI_APP_SECRET = '请填写你的_App_Secret';

// 三、青龙面板设置（可选，不要添加 /open）
const QINGLONG_PANEL_URL = '';
const QINGLONG_CLIENT_ID = '';
const QINGLONG_CLIENT_SECRET = '';
```

### 1. DAIDAI_PANEL_URL

填写呆呆面板的访问根地址，示例：

- 面板与浏览器在同一台电脑：`http://127.0.0.1:5700`（前提是面板确实监听该地址和端口）。
- 面板在局域网另一台设备：`http://192.168.1.10:5700`（将示例 IP 换成你的面板实际地址）。
- 使用域名或 HTTPS：填写实际可访问的根地址，例如 `https://panel.example.com`。

**注意：** `127.0.0.1` 指的是运行浏览器的这台设备本身，不是 Docker 容器、服务器或另一台局域网主机。若面板运行在 NAS、软路由或服务器上，通常应填写浏览器能访问到的该设备 IP/域名。只填站点根地址，不要把 `/api` 或 `/api/v1` 拼在末尾；脚本会自动补齐 API 路径。末尾带不带斜杠均可。

### 2. DAIDAI_APP_KEY

填写呆呆面板 Open API 应用生成的 App Key。不要保留示例占位文字。

### 3. DAIDAI_APP_SECRET

填写同一个 Open API 应用对应的 App Secret。不要把 Secret 发给他人，也不要提交到公开仓库、截图或日志中。

### 配置示例

以下仅为格式示例，地址和凭据必须替换为你自己的值：

```js
const DAIDAI_PANEL_URL = 'http://192.168.1.10:5700';
const DAIDAI_APP_KEY = '你的实际_App_Key';
const DAIDAI_APP_SECRET = '你的实际_App_Secret';
```

## 三、按需修改：网络访问白名单

脚本头部有一行：

```js
// @connect      *
```

它声明油猴脚本可通过 `GM_xmlhttpRequest` 连接的主机范围。当前使用 `*` 是宽松配置，便于面板地址可能变化的家庭局域网部署。

- **一般用户不需要修改**，保持 `*` 即可。
- 如果你希望收紧权限，可以将其限制为实际面板主机，例如面板使用 IP 地址时按 Tampermonkey 支持的主机白名单格式填写该 IP；使用域名时填写对应域名。
- 修改白名单后，必须确认它覆盖所有已启用服务的主机，否则可能出现连接被拦截：呆呆面板主机、青龙面板主机；启用企业微信通知时还要允许 `qyapi.weixin.qq.com`，启用 Telegram 时还要允许 `api.telegram.org`。
- 也可以在 Tampermonkey 的脚本设置中管理 XHR 安全/允许连接的域名（具体菜单名称会随版本变化）。不要同时随意改动多处，出现连接问题时先核对实际面板主机与白名单。

`@connect` 控制的是允许连接的主机范围，不是面板 API 路径；不要把 `/api/v1` 写进去。

## 四、哪些地方不用修改（重要）

除非你明确要开发新功能，否则以下内容都保持原样：

| 位置/变量/函数 | 用途 | 是否需要修改 |
| --- | --- | --- |
| `ENV_NAME = 'WEBJD_COOKIE'` | 面板环境变量名称 | 不要改；除非你明确要更换变量名，并同步确认面板任务使用的变量名 |
| `COOKIE_SOURCE_URL` | 京东 Cookie 读取来源 `https://www.jd.com/` | 不要改 |
| `@match https://www.jd.com/*` | 脚本在哪些页面运行 | 不要改，除非你清楚其他页面的 Cookie 作用域和读取行为 |
| `@grant` 权限声明 | 声明脚本使用的 Tampermonkey API | 不要删改；删掉会导致对应 API 不可用 |
| `panelApiRoot()` | 规范化面板地址并拼接 `/api/v1` | 不要手动写死 API 地址 |
| `getAccessToken()` | 使用 App Key/Secret 获取访问令牌 | 不要改请求字段或令牌解析逻辑 |
| `readCurrentJDCookie()` | 读取 Cookie、校验 `thor`、识别账号 | 不要删掉 thor 校验或随意改变 Cookie 过滤规则 |
| `decodePin()`、`extractUsername()`、`normalizeUsername()` | 账号名解码、提取和规范化 | 不要随意修改，避免账号匹配错误 |
| `syncToDaidai()` | 查询、匹配并新增/更新面板变量 | 不要改 API 方法、路径和请求体字段 |
| `CONFIG_STORAGE_KEY`、`loadUserConfig()` | 保存并读取用户配置 | 不要改存储键，否则可能导致已有配置无法按预期读取 |
| 自动同步倒计时及悬浮窗 | 页面打开后提示状态并触发同步 | 不影响面板地址和凭据配置，无需修改 |

脚本 1.4.3 支持**呆呆面板 + 青龙面板双端同步**。顶部配置区和菜单配置顺序统一为：**通知 → 呆呆面板 → 青龙面板**。青龙配置全部留空时跳过青龙；企业微信 Webhook 留空时跳过企业微信；Telegram 的 Bot Token 和 Chat ID 两项都填写才启用 Telegram。

## 五、配置保存机制：修改脚本顶部后为何可能不生效

脚本第一次运行时，会把通知、呆呆面板、青龙面板共 9 项配置保存到 Tampermonkey 独立存储（键名为 `WEBJD_COOKIE_USER_CONFIG_V1`）。配置区和菜单顺序统一固定为 **通知 → 呆呆面板 → 青龙面板**。后续脚本更新会保留已保存的字段和值。后续脚本更新时，优先读取已经保存的配置，以保护用户自己的通知地址、面板地址和密钥。1.4.3 进一步改为按字段是否存在判断：即使用户主动把可选配置清空，空值也会被保留；新版本新增字段才补入默认值，不会用源码中的默认值覆盖已保存字段。

因此：

- **首次安装：** 填好顶部三个变量，或首次点击「立即同步」时按提示填写。
- **已经运行过：** 直接改脚本顶部常量，可能仍然读取旧的已保存配置。
- **需要更换面板地址或凭据：** 使用 Tampermonkey 菜单中的「配置同步面板与通知」，按提示逐项填写；保存后页面会刷新。可选配置允许留空以关闭对应功能。
- **通知测试：** 使用「测试企业微信 / Telegram 通知」菜单，检查已填写的通知通道。
- **脚本更新：** 正常更新不会主动覆盖已经保存的用户配置。

不要为了让新配置生效而随意删除 `loadUserConfig()` 或 `GM_getValue/GM_setValue` 逻辑。

## 六、脚本同步行为与账号匹配规则

1. 打开京东匹配页面后，脚本等待约 5 秒，再尝试自动同步一次。
2. 也可以通过 Tampermonkey 菜单或页面悬浮窗点击「立即同步」。
3. 脚本通过 Tampermonkey 的 `GM_cookie` 读取 `https://www.jd.com/` 对应 Cookie，并额外查询 `thor`。
4. 必须读取到有效 `thor`，并且能够从 `pin`、`pt_pin` 或 `_pst` 中识别用户名，才会继续同步。
5. 面板中只查询名称为 `WEBJD_COOKIE` 的环境变量。脚本按备注用户名或变量值中的 `pin/pt_pin` 匹配当前账号。
6. 呆呆面板：找到匹配记录时更新 Cookie 值并启用它；原有备注会保留，若列表未返回备注字段则停止更新，避免意外清空备注。没有匹配记录时新增变量并以京东用户名作为备注。
7. 青龙面板：使用 OpenAPI 获取 Token，查询 `WEBJD_COOKIE`，按备注用户名或 Cookie 中的 `pin/pt_pin` 匹配；匹配时更新第一条记录并保留原备注，没有匹配时新增变量。
8. 呆呆面板和青龙均按 ID 排序后只处理第一条匹配记录，不会自动清理其他重复变量。
9. 同步完成或失败后，向已配置的企业微信和/或 Telegram 发送结果通知。通知内容只包含京东用户名、目标面板执行结果和错误摘要，不包含 Cookie 明文、App Secret 或 Bot Token。

## 七、常见问题与排查

### 1. 提示无法连接呆呆面板

- 确认 `DAIDAI_PANEL_URL` 是浏览器所在设备可访问的地址。
- 在浏览器地址栏直接打开面板根地址，确认面板服务正在运行。
- 检查 `@connect` 是否允许该面板主机。
- 检查协议、端口、防火墙、反向代理和 HTTPS 证书配置。

### 2. 青龙没有同步成功

- 青龙地址填写面板根地址，例如 `http://192.168.1.20:5700`，不要填写 `/open` 或 API 路径。
- 核对 Client ID、Client Secret 是否来自同一个青龙应用，且应用拥有环境变量读写权限。
- 确认浏览器设备能够访问青龙地址；跨设备部署时不要把 `127.0.0.1` 当作青龙服务器地址。
- 青龙 OpenAPI 需要支持 `/open/auth/token` 和 `/open/envs`；旧版本可能不支持，请升级青龙或检查 OpenAPI 是否可用。

### 3. 企业微信或 Telegram 没有收到通知

- 企业微信填写机器人完整 Webhook URL，不是群聊名称或机器人名称。
- Telegram 必须同时填写 Bot Token 和 Chat ID；机器人需要先加入目标群聊/频道并具备发消息权限。
- 使用「测试企业微信 / Telegram 通知」菜单测试。通知失败不会回滚已经完成的面板同步。

### 4. 提示获取 Access Token 失败

- 核对 App Key 和 App Secret 是否来自同一个应用。
- 检查应用是否启用、是否有环境变量相关 API 权限。
- 不要在公开问题、截图或日志中粘贴密钥。

### 5. 提示没有找到 thor 或无法识别用户名

- 确认当前浏览器中的京东网页版已经登录正确账号。
- 检查 Tampermonkey 是否允许脚本访问 Cookie，浏览器和 Tampermonkey 版本是否支持 `GM_cookie`。
- `document.cookie` 无法读取 HttpOnly Cookie；本脚本依赖 `GM_cookie`，并不会通过打印 Cookie 明文来排查。
- 不要把 Cookie 明文发送给他人。日志只应展示 Cookie 项数量、thor 是否存在和识别出的账号名，不应输出完整 Cookie 值。

### 6. 更新脚本后配置似乎没有变化

使用「配置同步面板与通知」菜单修改并保存。原因是脚本会优先读取 Tampermonkey 已保存的配置，而不是每次都重新采用源码中的默认值。

### 7. 面板中出现重复账号变量

检查面板中该账号是否已有备注或 Cookie 内的 `pin/pt_pin` 可供匹配。当前脚本只更新匹配结果中 ID 最小的一条，不会自动合并或删除历史重复项。请先在面板中人工核对，勿直接批量删除。

## 八、安全注意事项

- App Key、App Secret、青龙 Client Secret、Telegram Bot Token、企业微信 Webhook 和京东 Cookie 都属于敏感凭据，不要提交到公开仓库。
- 不要把包含真实凭据的脚本文件上传到 GitHub；仓库中只能保留占位符。
- 不要在 Issue、群聊或截图中公开完整 Cookie、Access Token、App Secret。
- 若怀疑凭据泄露，应在呆呆面板撤销/轮换对应应用凭据，并重新配置脚本。
- 建议只授予 Open API 应用完成同步所需的最小权限。
- 脚本显示「同步完成」后，仍建议到呆呆面板检查对应账号的 `WEBJD_COOKIE` 是否更新；不要把日志中的账号识别成功等同于面板写入成功。

---

**维护原则：** 日常部署只改用户配置区；青龙、企业微信和 Telegram 按需配置；网络白名单按需收紧；其余 Cookie 读取、账号识别、面板 API 和新增/更新逻辑保持原样。本文对应脚本 1.4.3，后续脚本逻辑变化时应同步复核本文。
