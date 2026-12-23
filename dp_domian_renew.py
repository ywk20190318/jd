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

    log.info("获取 DigitalPlat 账户域名列表……")
    domains = unwrap_list(request_json("GET", "/domains"))
    if not domains:
        log.warning("API 返回 0 个域名，请确认 Token 权限及账户内容。")
        return 0

    today = dt.datetime.now(dt.timezone.utc).date()
    state = load_state()
    submitted = skipped = failed = 0

    for item in domains:
        domain = domain_name(item)
        if not domain:
            log.warning("发现缺少域名字段的记录，跳过：%s",
                        json.dumps(item, ensure_ascii=False)[:300])
            skipped += 1
            continue

        safe = mask_domain(domain)
        if is_permanent(item):
            log.info("[%s] 永久域名，跳过", safe)
            skipped += 1
            continue

        expiry = expiry_date(item)
        if expiry is None:
            try:
                detail = unwrap_domain(request_json("GET", "/domains/" + quote(domain, safe="")))
                item = {**item, **detail}
                expiry = expiry_date(item)
            except Exception as exc:
                log.error("[%s] 无法读取到期时间，安全起见不续期：%s", safe, exc)
                failed += 1
                continue

        if expiry is None:
            log.error("[%s] API 未返回可识别的到期时间，安全起见不续期", safe)
            failed += 1
            continue

        days_left = (expiry.date() - today).days
        log.info("[%s] 到期日=%s，剩余=%s 天", safe, expiry.date(), days_left)
        if not can_renew(item):
            log.info("[%s] API 标记为不可续期，跳过", safe)
            skipped += 1
            continue
        if not args.force and days_left > RENEW_BEFORE_DAYS:
            log.info("[%s] 尚未进入 %s 天续期窗口，跳过", safe, RENEW_BEFORE_DAYS)
            skipped += 1
            continue

        previous = state.get(domain, {})
        if (previous.get("result") == "submitted"
                and str(previous.get("expiry_before", "")).startswith(str(expiry.date()))):
            log.warning("[%s] 同一到期日已有续期提交记录，为防止重复提交而跳过", safe)
            skipped += 1
            continue

        idem_key = str(uuid.uuid4())
        if args.dry_run:
            log.info("[DRY-RUN] [%s] 将提交续期：type=%s years=%s",
                     safe, RENEWAL_TYPE, RENEWAL_YEARS)
            skipped += 1
            continue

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
            log.info("[%s] 续期请求已接受：%s",
                     safe, json.dumps(result, ensure_ascii=False)[:500])
            state[domain] = {
                "last_attempt": dt.datetime.now(dt.timezone.utc).isoformat(),
                "expiry_before": expiry.isoformat(),
                "idempotency_key": idem_key,
                "result": "submitted",
            }
            submitted += 1
        except Exception as exc:
            log.error("[%s] 续期失败：%s", safe, exc)
            failed += 1
        time.sleep(REQUEST_DELAY)

    if not args.dry_run:
        save_state(state)
    log.info("执行结束：域名=%d，提交=%d，跳过=%d，失败=%d",
             len(domains), submitted, skipped, failed)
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
