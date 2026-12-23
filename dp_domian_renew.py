#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
DigitalPlat 全账户域名自动续期（单文件版）

配置说明（在运行脚本前通过 export 导入即可，无需 .env 文件）：

  export DIGITALPLAT_API_TOKEN="你的_API_Key"
  export DIGITALPLAT_API_BASE="https://domain-api.digitalplat.org/api/v1"
  export DIGITALPLAT_RENEW_BEFORE_DAYS="120"
  export DIGITALPLAT_RENEWAL_TYPE="free"
  export DIGITALPLAT_RENEWAL_YEARS="1"
  export DIGITALPLAT_TIMEOUT="30"
  export DIGITALPLAT_REQUEST_DELAY="0.5"
  export DIGITALPLAT_STATE_FILE="/app/Dumb-Panel/data/digitalplat/domains-state.json"
  export DIGITALPLAT_NOTIFY="1"  # 1=尝试调用青龙 sendNotify.py；0=关闭通知

执行：
  python3 dp_domian_renew.py --dry-run   # 只检查，不实际提交续期
  python3 dp_domian_renew.py             # 正式执行
  python3 dp_domian_renew.py --force     # 忽略续期窗口（仍跳过永久域名）

建议每月运行一次，例如 cron：
  0 9 1 * * . /path/to/digitalplat.env && python3 /path/to/dp_domian_renew.py

说明：
- 使用 DigitalPlat API Key（Bearer Token），不保存网站账号密码。
- 默认读取 API 返回的账户下全部域名。
- 默认到期前 120 天进入续期窗口。
- 状态文件用于避免同一到期日重复提交。
- 尽可能输出注册日期、有效期、剩余天数、预计最早续期日期、状态、注册商、自动续期和 DNS。
- 若运行环境提供青龙 sendNotify.py，则自动发送完整报告；否则保留在任务日志中。
- 最早续期日期按“到期日 - DIGITALPLAT_RENEW_BEFORE_DAYS”估算，并非 API 对开放时间的保证。
- API 路径及请求字段以 DigitalPlat 当前 API 文档和账户权限为准。
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import os
import sys
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

# ========================= 用户配置（支持 export 环境变量覆盖） =========================
API_BASE = os.getenv("DIGITALPLAT_API_BASE", "https://domain-api.digitalplat.org/api/v1").rstrip("/")
API_TOKEN = os.getenv("DIGITALPLAT_API_TOKEN", "").strip()
RENEW_BEFORE_DAYS = int(os.getenv("DIGITALPLAT_RENEW_BEFORE_DAYS", "120"))
RENEWAL_TYPE = os.getenv("DIGITALPLAT_RENEWAL_TYPE", "free").strip()
RENEWAL_YEARS = int(os.getenv("DIGITALPLAT_RENEWAL_YEARS", "1"))
TIMEOUT = int(os.getenv("DIGITALPLAT_TIMEOUT", "30"))
REQUEST_DELAY = float(os.getenv("DIGITALPLAT_REQUEST_DELAY", "0.5"))
STATE_FILE = Path(os.getenv(
    "DIGITALPLAT_STATE_FILE",
    "/app/Dumb-Panel/data/digitalplat/domains-state.json"
))
LOG_LEVEL = os.getenv("DIGITALPLAT_LOG_LEVEL", "INFO").upper()
# ================================================================================

logging.basicConfig(
    level=getattr(logging, LOG_LEVEL, logging.INFO),
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("digitalplat-renew")


def mask_domain(value: str) -> str:
    parts = value.split(".")
    if len(parts) < 2:
        return "***"
    first = parts[0]
    return (first[:1] + "*" * max(3, len(first) - 1)) + "." + ".".join(parts[1:])


def request_json(method: str, path: str, payload: dict[str, Any] | None = None,
                 idempotency_key: str | None = None) -> Any:
    if not API_TOKEN:
        raise RuntimeError("缺少环境变量 DIGITALPLAT_API_TOKEN")
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {API_TOKEN}",
        "Accept": "application/json",
        "User-Agent": "DaidaiPanel-DigitalPlat-Renew/1.1",
    }
    if body is not None:
        headers["Content-Type"] = "application/json"
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    req = Request(API_BASE + path, data=body, headers=headers, method=method)
    try:
        with urlopen(req, timeout=TIMEOUT) as response:
            raw = response.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw else {}
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:1200]
        raise RuntimeError(f"API 请求失败：HTTP {exc.code} {method} {path}: {detail}") from exc
    except URLError as exc:
        raise RuntimeError(f"API 网络错误：{exc.reason}") from exc


def unwrap_list(data: Any) -> list[dict[str, Any]]:
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    if isinstance(data, dict):
        for key in ("data", "domains", "items", "results"):
            value = data.get(key)
            if isinstance(value, list):
                return [x for x in value if isinstance(x, dict)]
            if isinstance(value, dict):
                try:
                    return unwrap_list(value)
                except RuntimeError:
                    pass
    raise RuntimeError("无法识别域名列表响应结构；为避免误续期，已停止。")


def domain_name(item: dict[str, Any]) -> str:
    for key in ("domain", "name", "domain_name", "fqdn"):
        value = item.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip().lower()
    return ""


def expiry_date(item: dict[str, Any]) -> dt.datetime | None:
    for key in (
        "expiry_date", "expires_at", "expiryDate", "expiresAt",
        "expiration_date", "expirationDate", "expire_at",
        "expire_date", "expires", "expiration", "expiry",
    ):
        value = item.get(key)
        if value in (None, ""):
            continue
        try:
            if isinstance(value, (int, float)):
                stamp = value / 1000 if value > 10_000_000_000 else value
                return dt.datetime.fromtimestamp(stamp, tz=dt.timezone.utc)
            parsed = dt.datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            return parsed.astimezone(dt.timezone.utc)
        except (ValueError, OverflowError, OSError):
            continue
    return None


def is_permanent(item: dict[str, Any]) -> bool:
    values = [str(item.get(k, "")).strip().lower()
              for k in ("lifecycle_type", "domain_type", "renewal_type", "status")]
    return any("permanent" in v or "永久" in v for v in values)


def unwrap_domain(data: Any) -> dict[str, Any]:
    for _ in range(4):
        if not isinstance(data, dict):
            break
        if data.get("success") is False or data.get("status") == "error":
            raise RuntimeError(str(data.get("error") or data.get("message") or data))
        nested = data.get("data")
        if isinstance(nested, (dict, list)):
            data = nested
            continue
        nested = data.get("domain")
        if isinstance(nested, dict):
            data = nested
            continue
        break
    if not isinstance(data, dict):
        raise RuntimeError("域名详情响应不是对象，已停止。")
    return data


def can_renew(item: dict[str, Any]) -> bool:
    for key in ("can_free_renew", "can_renew", "renewable", "is_renewable",
                "canRenew", "canFreeRenew"):
        if key in item and item[key] is not None:
            value = item[key]
            if isinstance(value, str):
                return value.strip().lower() in ("1", "true", "yes", "y")
            return bool(value)
    return True


def load_state() -> dict[str, Any]:
    try:
        value = json.loads(STATE_FILE.read_text("utf-8"))
        return value if isinstance(value, dict) else {}
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return {}


def save_state(state: dict[str, Any]) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)



def first_value(item: dict[str, Any], keys: tuple[str, ...]) -> Any:
    """按常见 API 字段别名提取第一个非空值。"""
    for key in keys:
        value = item.get(key)
        if value not in (None, ""):
            return value
    return None


def date_value(item: dict[str, Any], keys: tuple[str, ...]) -> dt.datetime | None:
    value = first_value(item, keys)
    if value is None:
        return None
    try:
        if isinstance(value, (int, float)):
            stamp = value / 1000 if value > 10_000_000_000 else value
            return dt.datetime.fromtimestamp(stamp, tz=dt.timezone.utc)
        parsed = dt.datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except (ValueError, TypeError, OverflowError, OSError):
        return None


REGISTERED_KEYS = (
    "registration_date", "registered_at", "registered_on", "created_at",
    "create_time", "created", "registrationDate", "registeredAt",
    "creation_date", "creationDate", "purchase_date", "purchased_at",
)
EXPIRY_KEYS = (
    "expiry_date", "expires_at", "expiryDate", "expiresAt",
    "expiration_date", "expirationDate", "expire_at",
    "expire_date", "expires", "expiration", "expiry",
)


def display_value(value: Any) -> str:
    if value is None or value == "":
        return "API 未提供"
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def domain_report(item: dict[str, Any], domain: str, today: dt.date) -> tuple[str, dt.datetime | None]:
    registered = date_value(item, REGISTERED_KEYS)
    expiry = date_value(item, EXPIRY_KEYS)
    earliest = (expiry.date() - dt.timedelta(days=RENEW_BEFORE_DAYS)) if expiry else None
    days_left = (expiry.date() - today).days if expiry else None

    status = first_value(item, ("status", "state", "domain_status"))
    registrar = first_value(item, ("registrar", "registrar_name", "provider", "sponsor"))
    auto_renew = first_value(item, ("auto_renew", "autoRenew", "renewal_enabled", "renewalEnabled"))
    domain_type = first_value(item, ("domain_type", "lifecycle_type", "type"))
    can_renew_value = first_value(item, (
        "can_free_renew", "can_renew", "renewable", "is_renewable",
        "canRenew", "canFreeRenew",
    ))
    nameservers = first_value(item, ("nameservers", "name_servers", "nameServers", "ns"))
    created_by = first_value(item, ("created_by", "owner", "account", "user"))

    lines = [
        f"域名：{domain}",
        f"注册日期：{registered.date().isoformat() if registered else 'API 未提供'}",
        f"当前有效期至：{expiry.date().isoformat() if expiry else 'API 未提供'}",
        f"距离到期：{days_left} 天" if days_left is not None else "距离到期：未知",
        f"按提前 {RENEW_BEFORE_DAYS} 天规则计算的最早续期日期：{earliest.isoformat() if earliest else '无法计算（缺少到期日）'}",
        f"域名状态：{display_value(status)}",
        f"域名类型：{display_value(domain_type)}",
        f"注册商/服务商：{display_value(registrar)}",
        f"自动续期：{display_value(auto_renew)}",
        f"API 可续期标记：{display_value(can_renew_value)}",
        f"账户/所有者：{display_value(created_by)}",
        f"DNS：{display_value(nameservers)}",
    ]
    return "\n".join(lines), expiry


def send_notification(title: str, content: str) -> None:
    """尽可能调用青龙常见 sendNotify；不可用时保留完整控制台日志。"""
    if os.getenv("DIGITALPLAT_NOTIFY", "1").strip().lower() in ("0", "false", "no", "off"):
        log.info("通知已按 DIGITALPLAT_NOTIFY 设置关闭")
        return
    try:
        import sendNotify  # type: ignore
        sender = getattr(sendNotify, "send", None)
        if callable(sender):
            sender(title, content)
            log.info("已调用 sendNotify 发送通知")
            return
    except Exception as exc:
        log.warning("调用 sendNotify 失败：%s", exc)
    log.info("未检测到可用的 sendNotify.py；详细报告已输出到任务日志")

def main() -> int:
    parser = argparse.ArgumentParser(description="DigitalPlat 全账户域名自动续期")
    parser.add_argument("--dry-run", action="store_true", help="只检查，不实际续期")
    parser.add_argument("--force", action="store_true", help="忽略续期窗口；仍跳过永久域名")
    args = parser.parse_args()

    if not API_TOKEN:
        log.error("请先 export DIGITALPLAT_API_TOKEN='你的_API_Key'")
        return 2
    if RENEW_BEFORE_DAYS < 0 or RENEWAL_YEARS < 1:
        log.error("续期提前天数必须 >= 0，续期年数必须 >= 1")
        return 2

    now = dt.datetime.now(dt.timezone.utc)
    today = now.date()
    log.info("=" * 68)
    log.info("DigitalPlat 域名续期检查开始：%s UTC", now.strftime("%Y-%m-%d %H:%M:%S"))
    log.info("续期规则：到期前 %s 天；类型=%s；年限=%s", RENEW_BEFORE_DAYS, RENEWAL_TYPE, RENEWAL_YEARS)
    log.info("获取账户全部域名……")
    domains = unwrap_list(request_json("GET", "/domains"))
    if not domains:
        log.warning("API 返回 0 个域名，请确认 Token 权限及账户内容。")
        send_notification("DigitalPlat 域名检查", "API 返回 0 个域名，请检查 API Key 权限。")
        return 0

    state = load_state()
    submitted = skipped = failed = 0
    report_lines = [
        "DigitalPlat 域名续期报告",
        f"检查时间（UTC）：{now.strftime('%Y-%m-%d %H:%M:%S')}",
        f"账户域名数量：{len(domains)}",
        f"续期规则：到期前 {RENEW_BEFORE_DAYS} 天；类型={RENEWAL_TYPE}；年限={RENEWAL_YEARS}",
        "",
    ]

    for index, original in enumerate(domains, 1):
        item = dict(original)
        domain = domain_name(item)
        if not domain:
            log.warning("[%d/%d] 记录缺少域名字段，无法识别，跳过", index, len(domains))
            skipped += 1
            continue

        # 尽量补齐注册日期、到期日、状态、DNS 等详情字段。
        try:
            detail = unwrap_domain(request_json("GET", "/domains/" + quote(domain, safe="")))
            item = {**item, **detail}
        except Exception as exc:
            log.warning("[%s] 获取详情失败，继续使用列表数据：%s", mask_domain(domain), exc)

        safe = mask_domain(domain)
        domain_lines, expiry = domain_report(item, domain, today)
        log.info("-" * 68)
        log.info("域名详情 [%d/%d]\n%s", index, len(domains), domain_lines)
        report_lines.extend([f"[{index}] {domain}", domain_lines, ""])

        if is_permanent(item):
            log.info("[%s] 永久域名，无需续期", safe)
            report_lines.append("续期处理：永久域名，跳过")
            report_lines.append("")
            skipped += 1
            continue

        if expiry is None:
            log.error("[%s] 缺少有效期字段，无法判断续期时间，安全起见跳过", safe)
            report_lines.extend(["续期处理：失败/跳过（API 未返回可识别的到期时间）", ""])
            failed += 1
            continue

        days_left = (expiry.date() - today).days
        earliest = expiry.date() - dt.timedelta(days=RENEW_BEFORE_DAYS)
        if not can_renew(item):
            log.info("[%s] API 标记为不可续期，跳过", safe)
            report_lines.extend(["续期处理：API 标记为不可续期", ""])
            skipped += 1
            continue

        if not args.force and today < earliest:
            log.info("[%s] 尚未到最早续期日期 %s（还需等待 %s 天）",
                     safe, earliest, (earliest - today).days)
            report_lines.extend([
                f"续期处理：尚未开放；预计最早可续期日期 {earliest.isoformat()}",
                "",
            ])
            skipped += 1
            continue

        previous = state.get(domain, {})
        if (previous.get("result") == "submitted"
                and str(previous.get("expiry_before", "")).startswith(str(expiry.date()))):
            log.warning("[%s] 同一到期日已有续期提交记录，防止重复提交而跳过", safe)
            report_lines.extend(["续期处理：已有本到期周期提交记录，跳过重复提交", ""])
            skipped += 1
            continue

        if args.dry_run:
            log.info("[DRY-RUN] [%s] 已进入续期窗口，计划提交续期", safe)
            report_lines.extend([
                f"续期处理：模拟模式，符合续期条件；计划续期 {RENEWAL_YEARS} 年",
                "",
            ])
            skipped += 1
            continue

        idem_key = str(uuid.uuid4())
        payload = {"renewal_type": RENEWAL_TYPE, "years": RENEWAL_YEARS}
        try:
            try:
                result = request_json(
                    "POST", "/domains/" + quote(domain, safe="") + "/renew",
                    payload=payload, idempotency_key=idem_key,
                )
            except RuntimeError as exc:
                domain_id = next((item.get(k) for k in
                                  ("id", "domain_id", "registered_domain_id")
                                  if item.get(k) not in (None, "")), None)
                if "registered_domain_not_found" not in str(exc) or not domain_id:
                    raise
                log.warning("[%s] 域名标识未匹配，尝试使用 domain_id=%s", safe, domain_id)
                result = request_json(
                    "POST", "/domains/" + quote(str(domain_id), safe="") + "/renew",
                    payload=payload, idempotency_key=idem_key,
                )
            result_text = json.dumps(result, ensure_ascii=False)
            log.info("[%s] 续期请求已接受：%s", safe, result_text[:1000])
            report_lines.extend([
                f"续期处理：已提交续期请求（{RENEWAL_YEARS} 年，{RENEWAL_TYPE}）",
                f"API 返回：{result_text[:1000]}",
                "",
            ])
            state[domain] = {
                "last_attempt": dt.datetime.now(dt.timezone.utc).isoformat(),
                "expiry_before": expiry.isoformat(),
                "idempotency_key": idem_key,
                "result": "submitted",
                "api_response": result,
            }
            submitted += 1
        except Exception as exc:
            log.error("[%s] 续期失败：%s", safe, exc)
            report_lines.extend([f"续期处理：失败 - {exc}", ""])
            failed += 1
        time.sleep(REQUEST_DELAY)

    if not args.dry_run:
        save_state(state)

    summary = (
        f"检查域名：{len(domains)}\n"
        f"续期提交：{submitted}\n"
        f"跳过/无需处理：{skipped}\n"
        f"失败：{failed}\n"
        f"模式：{'模拟检查' if args.dry_run else '正式执行'}"
    )
    log.info("=" * 68)
    log.info("执行汇总\n%s", summary)
    report_lines.extend(["执行汇总", summary])
    send_notification(
        "DigitalPlat 域名续期报告",
        "\n".join(report_lines),
    )
    return 1 if failed else 0

if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        log.error("用户中断")
        sys.exit(130)
    except Exception as exc:
        log.exception("程序异常：%s", exc)
        sys.exit(1)
