#!/bin/sh
# JDOOOK account_common.py.bin 备份/恢复工具
# 备份目录固定为 /app/Dumb-Panel/backups
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_DIR=${JDOOOK_DIR:-$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)}
BACKUP_ROOT=${JDOOOK_BACKUP_DIR:-/app/Dumb-Panel/backups}
TARGET="$REPO_DIR/_payload/account_common.py.bin"
ACTION=${1:-}

fail() { echo "错误：$*" >&2; exit 1; }
hash_file() {
    if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
    elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
    else fail "缺少 sha256sum/shasum，无法校验文件"
    fi
}
make_backup() {
    [ -f "$TARGET" ] || fail "目标文件不存在：$TARGET"
    mkdir -p "$BACKUP_ROOT"
    stamp=$(date '+%Y%m%d_%H%M%S')
    dest="$BACKUP_ROOT/JDOOOK_$stamp"
    n=0
    while [ -e "$dest" ]; do n=$((n + 1)); dest="$BACKUP_ROOT/JDOOOK_${stamp}_$n"; done
    mkdir -p "$dest"
    cp -p "$TARGET" "$dest/account_common.py.bin"
    hash_file "$dest/account_common.py.bin" > "$dest/SHA256"
    printf '%s\n' "$TARGET" > "$dest/TARGET_PATH"
    echo "备份完成：$dest"
    echo "SHA256：$(cat "$dest/SHA256")"
}
latest_backup() {
    find "$BACKUP_ROOT" -mindepth 2 -maxdepth 2 -type f -name account_common.py.bin 2>/dev/null |
        sort | tail -n 1
}
restore_file() {
    [ -d "$BACKUP_ROOT" ] || fail "备份目录不存在：$BACKUP_ROOT"
    source_file=$(latest_backup)
    [ -n "$source_file" ] && [ -f "$source_file" ] || fail "没有找到可恢复的备份"
    expected=$(cat "$(dirname "$source_file")/SHA256" 2>/dev/null || true)
    actual=$(hash_file "$source_file")
    [ -n "$expected" ] && [ "$expected" = "$actual" ] || fail "备份 SHA256 校验失败，拒绝恢复"
    [ -f "$TARGET" ] || fail "目标文件不存在：$TARGET"
    echo "恢复前先备份当前文件..."
    make_backup
    tmp="$TARGET.restore.$$"
    cp -p "$source_file" "$tmp"
    [ "$(hash_file "$tmp")" = "$expected" ] || { rm -f "$tmp"; fail "恢复临时文件校验失败"; }
    mv -f "$tmp" "$TARGET"
    echo "恢复完成：$TARGET"
    echo "来源备份：$(dirname "$source_file")"
}
case "$ACTION" in
    backup) mkdir -p "$BACKUP_ROOT"; make_backup ;;
    restore) restore_file ;;
    *)
        echo "用法：$0 {backup|restore}"
        echo "目标：$TARGET"
        echo "备份目录：$BACKUP_ROOT"
        exit 2
        ;;
esac
