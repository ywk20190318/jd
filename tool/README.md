# JDOOOK 本地修改工具

本目录只保存对上游 JDOOOK 的二次开发材料。**所有适配代码、补丁、备份恢复工具和说明统一放在自有仓库的 `main` 分支**；`JDOOOK` 分支用于镜像上游作者源码，不放本项目的修改。

## 目录

- `patches/account_common-panel-designated-cookie.patch`：已验证的面板 `desi` 指定账号适配补丁。
- `backup_restore.sh`：`account_common.py.bin` 一键备份/恢复脚本。
- 后续解密、合并、重新加密工具也放在本目录；密钥不得提交到公开仓库。

## 已修改内容

### 1. 面板 desi 指定账号适配（已在实际面板验证）

文件：`_payload/account_common.py.bin` 解密后的 `account_common.py`，函数：`ready_accounts()`。

修改位置使用以下注释标识：

- `[JDOOOK面板适配-开始]`
- `[JDOOOK面板适配-结束]`

行为变化：

1. 当 `envParam=JD_COOKIE` 且 `numParam` 有值时，优先使用面板注入的、已经按启用账号序号筛选的 `JD_COOKIE`。
2. 不再在该模式下重新读取数据库中的全部账号，避免指定账号执行时账号错位或多账号运行。
3. 非指定账号模式保留上游原有的账号读取和处理逻辑。

该补丁只涉及 `ready_accounts()` 的上述分支，不修改互助逻辑。实际运行验证已通过。

## 备份与恢复

默认目标文件：

`/app/Dumb-Panel/scripts/addasx233_JDOOOK/_payload/account_common.py.bin`

默认备份目录：

`/app/Dumb-Panel/backups/`

把本目录复制到 JDOOOK 仓库目录下的 `tool/` 后执行：

```sh
chmod +x tool/backup_restore.sh
# 修改前备份
sh tool/backup_restore.sh backup
# 需要恢复时：恢复前会再次自动备份当前文件
sh tool/backup_restore.sh restore
```

也可以通过环境变量覆盖仓库目录或备份目录：

```sh
JDOOOK_DIR=/app/Dumb-Panel/scripts/addasx233_JDOOOK sh tool/backup_restore.sh backup
JDOOOK_BACKUP_DIR=/app/Dumb-Panel/backups sh tool/backup_restore.sh restore
```

脚本会为每次备份创建独立时间戳目录，并校验 SHA256；恢复前自动备份当前版本，校验备份后再替换目标文件。

## 尚未完成的项目

- `conc` 多账号并发尚未实现，也未验证，不应将其视为可用功能。
- 解密/合并/重新加密自动化工具仍需完成安全实现；`_key.py`、密钥和 Cookie 均不得提交到 GitHub。
- 上游同步工作流应放在 `main/.github/workflows/`，只更新自有仓库的 `JDOOOK` 分支，不改动 `main` 现有项目文件。


## 当前上游版本审计（2026-12-23）

当前镜像审计记录见 [analysis/conc-readiness.md](analysis/conc-readiness.md)。本次上游同步后，`_payload/account_common.py.bin` 已变更，历史 desi 补丁不能视为已经自动合入当前载荷。必须先解密当前版本、核对补丁上下文，再重新加密和回归验证。

当前工具状态：
- 备份/恢复：仅支持单文件 `account_common.py.bin`。
- 解密/补丁合并/重新加密：尚无可重复执行的安全工具。
- conc：未实现、未验证；参数透传和线程安全条件尚未满足，不得启用并发。
- 所有新增实现只提交到自有仓库 `main`，不改动 `JDOOOK` 镜像分支。
