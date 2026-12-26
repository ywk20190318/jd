// ==UserScript==
// @name         京东 WEBJD_COOKIE 自动同步到呆呆面板
// @namespace    https://github.com/ywk20190318/jd
// @version      1.0.0
// @description  读取当前京东页面可用的全部 Cookie（包含 thor 等字段），同步到呆呆面板 WEBJD_COOKIE；同用户名覆盖，不存在则新增。
// @author       ywk20190318
// @match        https://jd.com/*
// @match        https://*.jd.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_cookie
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      *
// ==/UserScript==

(() => {
  'use strict';

  // ==================== 用户配置区：请修改以下三个变量 ====================

  // 呆呆面板网址，只填站点根地址，不要在末尾添加 /api 或 /api/v1。
  // 示例：http://192.168.1.10:5700
  const DAIDAI_PANEL_URL = 'http://127.0.0.1:5700';

  // 呆呆面板「系统设置 -> Open API」中创建应用后获得的 App Key。
  const DAIDAI_APP_KEY = '请填写你的_App_Key';

  // 对应应用的 App Secret。建议该应用仅授予 envs（环境变量）权限。
  const DAIDAI_APP_SECRET = '请填写你的_App_Secret';

  // =======================================================================

  const ENV_NAME = 'WEBJD_COOKIE';
  const REQUEST_TIMEOUT = 15000;

  const log = (...args) => console.log('[WEBJD_COOKIE 同步]', ...args);

  function panelApiRoot() {
    const raw = String(DAIDAI_PANEL_URL || '').trim().replace(/\/+$/, '');
    if (!raw) throw new Error('请先配置 DAIDAI_PANEL_URL');
    if (!/^https?:\/\//i.test(raw)) {
      throw new Error('呆呆面板网址必须以 http:// 或 https:// 开头');
    }
    return raw.replace(/\/api(?:\/v1)?$/i, '') + '/api/v1';
  }

  function gmRequest(method, url, data, token) {
    return new Promise((resolve, reject) => {
      const headers = { Accept: 'application/json' };
      if (data !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = 'Bearer ' + token;

      GM_xmlhttpRequest({
        method,
        url,
        headers,
        data: data === undefined ? undefined : JSON.stringify(data),
        timeout: REQUEST_TIMEOUT,
        onload(response) {
          let body = {};
          try {
            body = response.responseText ? JSON.parse(response.responseText) : {};
          } catch (_) {
            reject(new Error('面板返回了无法解析的响应（HTTP ' + response.status + '）'));
            return;
          }
          if (response.status < 200 || response.status >= 300) {
            reject(new Error(body.error || body.message || ('HTTP ' + response.status)));
            return;
          }
          resolve(body);
        },
        onerror() {
          reject(new Error('无法连接呆呆面板，请检查网址、网络和面板是否运行'));
        },
        ontimeout() {
          reject(new Error('请求呆呆面板超时'));
        },
      });
    });
  }

  // 兼容 GM_cookie.list 的 Promise 和 callback 两种调用形式。
  function listJDCookies() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };
      const callback = (cookies) => finish(resolve, Array.isArray(cookies) ? cookies : []);
      try {
        const result = GM_cookie.list({ url: COOKIE_URL }, callback);
        if (result && typeof result.then === 'function') {
          result.then((cookies) => callback(cookies)).catch((error) => finish(reject, error));
        } else if (Array.isArray(result)) {
          callback(result);
        }
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function decodePin(value) {
    const raw = String(value || '').trim();
    try {
      return decodeURIComponent(raw).trim();
    } catch (_) {
      return raw;
    }
  }

  function cookieFromDocument() {
    const map = {};
    for (const part of String(document.cookie || '').split(';')) {
      const index = part.indexOf('=');
      if (index < 0) continue;
      map[part.slice(0, index).trim()] = part.slice(index + 1).trim();
    }
    return map;
  }

  async function readCurrentJDCookie() {
    // 使用当前京东页面 URL 查询浏览器实际会发送给该页面的 Cookie。
    // GM_cookie 可以读取 HttpOnly Cookie；document.cookie 仅作为补充。
    let cookies = [];
    try {
      cookies = await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          fn(value);
        };
        const callback = (items) => finish(resolve, Array.isArray(items) ? items : []);
        try {
          const result = GM_cookie.list({ url: location.href }, callback);
          if (result && typeof result.then === 'function') {
            result.then((items) => callback(items)).catch((error) => finish(reject, error));
          } else if (Array.isArray(result)) {
            callback(result);
          }
        } catch (error) {
          finish(reject, error);
        }
      });
    } catch (error) {
      log('GM_cookie 读取失败，将尝试读取当前页面可见 Cookie：', error.message || error);
    }

    // 以 Cookie 名称去重，GM_cookie 返回值优先；再补入 document.cookie 可见字段。
    const cookieMap = new Map();
    for (const item of cookies) {
      if (item && item.name && item.value !== undefined) {
        cookieMap.set(String(item.name), String(item.value));
      }
    }
    for (const part of String(document.cookie || '').split(';')) {
      const index = part.indexOf('=');
      if (index < 0) continue;
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (name && !cookieMap.has(name)) cookieMap.set(name, value);
    }

    const ptPin = cookieMap.get('pt_pin');
    if (!ptPin) {
      throw new Error('已读取 Cookie，但没有找到 pt_pin，无法可靠识别京东用户名。请确认京东账号已登录，并授予 Tampermonkey 读取 Cookie 的权限。');
    }

    const username = decodePin(ptPin);
    if (!username) throw new Error('读取到的 pt_pin 为空，无法识别京东用户名');

    // 保留当前页面可用的全部京东 Cookie，不再只拼接 pt_key / pt_pin。
    // 例如 thor、thor.*、pt_key、pt_pin 及其他 Cookie 均会一并写入。
    const value = Array.from(cookieMap, ([name, cookieValue]) => name + '=' + cookieValue).join('; ') + ';';
    if (!value || !cookieMap.has('thor')) {
      log('提醒：当前页面 Cookie 列表中未发现 thor；仍将同步本次实际读取到的全部 Cookie。');
    }
    log('已读取 ' + cookieMap.size + ' 项 Cookie，识别用户名：' + username);

    return { username, value };
  }

  async function getAccessToken(apiRoot) {
    if (!DAIDAI_APP_KEY || DAIDAI_APP_KEY.startsWith('请填写') ||
        !DAIDAI_APP_SECRET || DAIDAI_APP_SECRET.startsWith('请填写')) {
      throw new Error('请先在脚本顶部填写 DAIDAI_APP_KEY 和 DAIDAI_APP_SECRET');
    }

    const result = await gmRequest('POST', apiRoot + '/open-api/token', {
      app_key: DAIDAI_APP_KEY.trim(),
      app_secret: DAIDAI_APP_SECRET.trim(),
    });
    const token = result && result.data && result.data.access_token;
    if (!token) throw new Error('获取呆呆面板 Access Token 失败，请检查 App Key / App Secret');
    return token;
  }

  function extractPin(value) {
    const match = String(value || '').match(/(?:^|;)\s*pt_pin=([^;]+)/i);
    return match ? decodePin(match[1]) : '';
  }

  function normalizeUsername(value) {
    return decodePin(value).replace(/^["']|["']$/g, '').trim();
  }

  async function syncCookie(manual = false) {
    try {
      const current = await readCurrentJDCookie();
      const apiRoot = panelApiRoot();
      const token = await getAccessToken(apiRoot);

      // keyword 是模糊搜索，因此必须再按 name 精确过滤，避免误操作其他变量。
      const query = new URLSearchParams({ keyword: ENV_NAME, all: '1' });
      const listResult = await gmRequest('GET', apiRoot + '/envs?' + query.toString(), undefined, token);
      const records = (Array.isArray(listResult.data) ? listResult.data : [])
        .filter((item) => item && item.name === ENV_NAME);

      const username = normalizeUsername(current.username);
      const matches = records
        .filter((item) => normalizeUsername(item.remarks) === username ||
          normalizeUsername(extractPin(item.value)) === username)
        .sort((a, b) => Number(a.id) - Number(b.id));

      if (matches.length > 0) {
        // 不检查 Cookie 是否过期，也不因记录当前处于禁用状态而跳过。
        // 更新命中的第一条记录并启用它；不会删除或改动其他用户名的记录。
        const target = matches[0];
        await gmRequest('PUT', apiRoot + '/envs/' + encodeURIComponent(target.id), {
          value: current.value,
          remarks: current.username,
          enabled: true,
        }, token);
        log('已覆盖同用户名记录：' + current.username + '（记录 ID：' + target.id + '）');
        if (matches.length > 1) {
          log('提示：发现 ' + matches.length + ' 条同用户名记录，本次仅更新 ID 最小的一条，其余记录未改动。');
        }
      } else {
        await gmRequest('POST', apiRoot + '/envs', {
          name: ENV_NAME,
          value: current.value,
          remarks: current.username,
          enabled: true,
        }, token);
        log('已新增 WEBJD_COOKIE：' + current.username);
      }

      if (manual) {
        alert('WEBJD_COOKIE 同步成功\n京东用户名：' + current.username);
      }
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      console.error('[WEBJD_COOKIE 同步] 失败：', message);
      if (manual) alert('WEBJD_COOKIE 同步失败：\n' + message);
    }
  }

  // 自动同步：打开任意京东页面且已登录时执行一次。
  // 同时提供菜单命令，方便登录/刷新 Cookie 后手动再次同步。
  GM_registerMenuCommand('立即同步 WEBJD_COOKIE 到呆呆面板', () => syncCookie(true));

  if (location.hostname === 'jd.com' || location.hostname.endsWith('.jd.com')) {
    window.setTimeout(() => syncCookie(false), 1200);
  }
})();
