#  喜马拉雅单独仓库脚本

## 此仓库为单独喜马拉雅仓库脚本与主仓库脚本相同（可能不同？），使用的脚本为whyour大佬改写的带自动提现功能的脚本，并在此基础上进行调整

> 本代码仅限讨论交流，严禁进行商业活动或其他侵害他人利益的行为，严禁对本仓库直接fork运行。个人行为与作者无关，违规行为将对其追究责任。

## 本仓库使用应该进行以下步骤：

### 1. 仓库同步教程[点击查看](backup/reposync.md)

### 2. 抓取相应cookie.

### 3. 配置环境变量

### 4. run it!

## 喜马拉雅极速版环境变量说明

| Secrets              |                             说明                                  | 
| -------------------- | :----------------------------------------------------------:      |
| XMLY_SPEED_COOKIE    |            必须   cookie 多账号换行粘贴                            |
| AUTO_TAKE_OUT        |           非必须  是否自动提现支付宝20，默认不自动                   | 
| XMLY_ANDROID_AGENT   |           非必须  自定义useragent，默认自带agent                    |
| XMLY_ACCUMULATE_TIME |    非必须  自定义是否刷时长，默认1(即刷时长)，反之设置为0             |
| NOTIFY_TIME          | 非必须  自定义通知时间 输入1~24的数字代表相应小时，默认23即23点通知    |
| BARK                 |                       非必须 bark通知                              |
| SCKEY                |                     非必须 server酱通知                            |
| TG_BOT_TOKEN         |                     非必须 tg机器人token                           |
| TG_USER_ID           |                    非必须 tg机器人userId                           |
| DD_BOT_ACCESS_TOKEN  |                    非必须 钉钉机器人token                          |
| DD_BOT_SECRET        |                   非必须 钉钉机器人secret                          |
| PUSH_PLUS_TOKEN      |                    非必须 PushPlus token                          |
| PUSH_PLUS_USER       |                   非必须 PushPlus 群组编码                         |
---

# JDOOOK 二次开发维护说明

JDOOOK 相关的二次开发内容统一维护在本仓库的 `main` 分支，避免修改上游镜像分支。

- 上游源码镜像：`JDOOOK` 分支。该分支只同步 `addasx233/JDOOOK` 上游源代码，不放置本项目补丁。
- 本地修改与工具：`main/tool/`。
- 已验证的面板 `desi` 指定账号适配补丁：`main/tool/patches/account_common-panel-designated-cookie.patch`。
- 备份/恢复工具：`main/tool/backup_restore.sh`，默认备份目录为 `/app/Dumb-Panel/backups/`。
- 修改记录、标记说明和使用方法：见 [tool/README.md](tool/README.md)。

## 修改标记约定

对解密后的上游源文件进行适配时，在改动区域使用明确的开始/结束标记，格式为 `[JDOOOK功能名-开始]` 和 `[JDOOOK功能名-结束]`。补丁文件同时保留在 `main/tool/patches/`，记录具体修改内容，便于上游更新后重新合并。

当前已完成并经实际面板验证的是 `desi` 指定账号适配。**`conc` 多账号并发仍未实现，不应当作为已支持功能使用。**

安全要求：不得将 `_key.py` 中的密钥、Cookie 或其他凭据提交到公开仓库；解密/加密流程必须在本地或受保护的 CI Secret 环境中运行。

## JDOOOK 上游每日同步

GitHub Actions 工作流位于 `.github/workflows/sync-jdoook.yml`：

- 上游仓库：[`addasx233/JDOOOK`](https://github.com/addasx233/JDOOOK)
- 上游分支：`main`（上游仓库默认分支）
- 目标分支：本仓库 `JDOOOK`
- 运行方式：工作流文件首次提交/更新到 `main` 时触发一次；之后每天 UTC 00:17 自动执行，也支持 GitHub Actions 页面手动运行。
- 同步策略：强制将目标 `JDOOOK` 分支指向上游 `main`，使其成为上游完整镜像；目标分支上的旧内容和提交历史会被替换。

所有自有补丁、适配工具和说明继续只保存在 `main` 分支。每日同步不会改动 `main` 的项目文件。


### 当前版本审计记录

2026-12-23 已对照 `main` 与 `JDOOOK` 当前镜像，审计报告位于 [tool/analysis/conc-readiness.md](tool/analysis/conc-readiness.md)。上游更新会替换加密载荷，历史 desi 补丁需按当前载荷重新核对；conc 仍未实现，需先解决参数透传和账号/代理/后台任务/互助流程的线程安全审计。


## 京东 WEBJD_COOKIE 油猴脚本：一键安装与使用

标准安装文件使用 `.user.js` 后缀，点击 Raw 地址可直接进入 Tampermonkey 安装确认页。旧 `.js` 地址保留兼容，已安装旧版用户会通过更新元数据迁移到新安装地址。\n\n脚本支持把当前京东网页版的 `WEBJD_COOKIE` 同步到呆呆面板和青龙面板，并可选发送企业微信、Telegram 通知。

### 一键安装

**[点击安装 WEBJD_COOKIE 油猴脚本（Tampermonkey）](https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.user.js)**

1. 先在 Chrome、Edge 或其他兼容浏览器中安装并启用 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/) 扩展。
2. 点击上方「点击安装」链接。Tampermonkey 会打开脚本安装页面，核对脚本名称后点击 **安装**。
3. 安装完成后，打开 [京东网页版](https://www.jd.com/) 并登录需要同步的京东账号。
4. 点击浏览器工具栏的 Tampermonkey 图标，在脚本菜单中选择 **「配置同步面板与通知」**。
5. 按顺序填写配置：**通知 → 呆呆面板 → 青龙面板**。呆呆面板地址、App Key、App Secret 为必填；企业微信、Telegram 和青龙面板按需填写，不使用的项目留空即可。
6. 保存后页面会自动刷新。脚本在京东页面打开后约 5 秒自动同步，也可以从 Tampermonkey 菜单选择 **「立即同步 WEBJD_COOKIE 到呆呆面板」** 手动执行。
7. 配置了通知时，可选择 **「测试企业微信 / Telegram 通知」** 检查通知通道。

### 更新脚本与配置保留

- 脚本地址固定为上方 raw 安装地址；Tampermonkey 检测到更新后可直接更新脚本，无需重新安装。
- 通知、呆呆面板、青龙面板共 9 项配置会保存在 Tampermonkey 独立存储中。**脚本更新不会用新版本默认值覆盖已经保存的配置**。
- 后续需要更换地址、密钥或通知配置时，使用菜单 **「配置同步面板与通知」** 修改并保存，不需要手动编辑脚本源码。
- 首次安装后应立即通过配置菜单填写自己的面板和通知信息。源码中的示例值仅用于首次初始化，不能直接用于真实面板。
- 如果脚本更新后未出现新菜单，可在 Tampermonkey 中检查脚本是否启用，并刷新京东页面。

### 配置及故障排查

详细配置要求、青龙 OpenAPI 权限、网络访问白名单、账号匹配规则和常见问题，参见：

- [WEBJD_COOKIE 油猴脚本配置与修改说明](docs/webjdck-daidai-setup.md)
- [查看脚本源码](webjdck-daidai_or_qinglong.user.js)

**安全提醒：** 不要把京东 Cookie、呆呆 App Secret、青龙 Client Secret、Telegram Bot Token 或企业微信 Webhook 提交到 GitHub，也不要在公开 Issue 或群聊中发送这些凭据。

---

## 京东 WEBJD_COOKIE 油猴脚本配置说明

本仓库的 [webjdck-daidai_or_qinglong.user.js](webjdck-daidai_or_qinglong.user.js) 用于将当前京东网页版 Cookie 同步到呆呆面板。部署时需要填写的配置、网络白名单说明、不要修改的代码区域、配置保存机制及常见问题，请查看：

- [WEBJD_COOKIE 油猴脚本配置与修改说明](docs/webjdck-daidai-setup.md)

日常只需配置面板根地址、App Key 和 App Secret；不要随意改动 Cookie 读取、账号匹配和面板 API 写入逻辑。请勿将真实 App Secret 或京东 Cookie 提交到公开仓库。
