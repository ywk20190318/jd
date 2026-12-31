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
| TG_BOT_TOKEN         |                    非必须 tg机器人token                           |
| TG_USER_ID           |                    非必须 tg机器人userId                           |
| DD_BOT_ACCESS_TOKEN  |                    非必须 钉钉机器人token                          |
| DD_BOT_SECRET        |                   非必须 钉钉机器人secret                          |
| PUSH_PLUS_TOKEN      |                   非必须 PushPlus token                          |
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

---

## 京东 WEBJD_COOKIE 油猴脚本

将京东网页版当前登录账号的 `WEBJD_COOKIE` 同步到呆呆面板，并可选同步到青龙面板；支持企业微信、Telegram 通知。

- **[点击安装油猴脚本（Tampermonkey）](https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.user.js)**
- **[查看独立使用说明](docs/webjdck-daidai-setup.md)**：安装步骤、面板配置、权限设置、同步规则和故障排查。
- [查看脚本源码](webjdck-daidai_or_qinglong.user.js)

请先安装并启用 Tampermonkey，再打开安装链接。脚本安装后进入京东网页版，使用 Tampermonkey 菜单中的「配置同步面板与通知」填写呆呆面板配置；其他面板和通知按需启用。

**安全提醒：** 不要将京东 Cookie、面板 App Secret、青龙 Client Secret、Telegram Bot Token 或企业微信 Webhook 提交到公开仓库。
