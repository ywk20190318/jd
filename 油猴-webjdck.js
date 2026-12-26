// ==UserScript==
// @name         京东 WEBJD_COOKIE 双面板自动同步
// @namespace    https://github.com/ywk20190318/jd
// @version      1.3.1
// @description  在 www.jd.com 登录后自动读取当前页面适用的京东 Cookie，统一同步到呆呆面板和青龙的 WEBJD_COOKIE。
// @author       ywk20190318
// @match        https://www.jd.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_cookie
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      *
// ==/UserScript==

(() => {
  'use strict';

  // ==================== 用户配置区（更新脚本时请保留此区域） ====================
  // USER-CONFIG-START：以下变量由用户自行填写；后续版本更新不得覆盖此区域。

  // 呆呆面板网址，只填站点根地址，不要在末尾添加 /api 或 /api/v1。
  // 示例：http://192.168.1.10:5700
  const DAIDAI_PANEL_URL = 'http://127.0.0.1:5700';

  // 呆呆面板「系统设置 -> Open API」中创建应用后获得的 App Key。
  const DAIDAI_APP_KEY = '请填写你的_App_Key';

  // 对应应用的 App Secret。建议该应用仅授予 envs（环境变量）权限。
  const DAIDAI_APP_SECRET = '请填写你的_App_Secret';

  // 青龙面板配置：系统设置 -> 应用设置 -> 添加应用，授予「环境变量」权限。
  // 示例：http://192.168.1.20:5700
  const QINGLONG_PANEL_URL = 'http://127.0.0.1:5700';
  const QINGLONG_CLIENT_ID = '请填写青龙_Client_ID';
  const QINGLONG_CLIENT_SECRET = '请填写青龙_Client_Secret';

  // USER-CONFIG-END：用户配置区结束。
  // =======================================================================

  // 首次运行时把上面的用户变量保存到 Tampermonkey 独立存储。
  // 后续脚本更新即使替换了代码，也优先读取已保存配置，避免覆盖用户填写的地址和密钥。
  const CONFIG_STORAGE_KEY = 'WEBJD_COOKIE_USER_CONFIG_V1';
  const SCRIPT_USER_CONFIG = Object.freeze({
    DAIDAI_PANEL_URL,
    DAIDAI_APP_KEY,
    DAIDAI_APP_SECRET,
    QINGLONG_PANEL_URL,
    QINGLONG_CLIENT_ID,
    QINGLONG_CLIENT_SECRET,
  });
  function loadUserConfig() {
    const saved = GM_getValue(CONFIG_STORAGE_KEY, null);
    if (saved && typeof saved === 'object') {
      return Object.assign({}, SCRIPT_USER_CONFIG, saved);
    }
    GM_setValue(CONFIG_STORAGE_KEY, SCRIPT_USER_CONFIG);
    return Object.assign({}, SCRIPT_USER_CONFIG);
  }
  const USER_CONFIG = loadUserConfig();

  const ENV_NAME = 'WEBJD_COOKIE';
  const REQUEST_TIMEOUT = 15000;

  const log = (...args) => console.log('[WEBJD_COOKIE 同步]', ...args);

  function panelApiRoot() {
    const raw = String(USER_CONFIG.DAIDAI_PANEL_URL || '').trim().replace(/\/+$/, '');
    if (!raw) throw new Error('请先配置 USER_CONFIG.DAIDAI_PANEL_URL');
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
    if (!USER_CONFIG.DAIDAI_APP_KEY || USER_CONFIG.DAIDAI_APP_KEY.startsWith('请填写') ||
        !USER_CONFIG.DAIDAI_APP_SECRET || USER_CONFIG.DAIDAI_APP_SECRET.startsWith('请填写')) {
      throw new Error('请先在脚本顶部填写 USER_CONFIG.DAIDAI_APP_KEY 和 USER_CONFIG.DAIDAI_APP_SECRET');
    }

    const result = await gmRequest('POST', apiRoot + '/open-api/token', {
      app_key: USER_CONFIG.DAIDAI_APP_KEY.trim(),
      app_secret: USER_CONFIG.DAIDAI_APP_SECRET.trim(),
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

  function panelRoot(url, label) {
    let raw = String(url || '').trim();
    while (raw.endsWith('/')) raw = raw.slice(0, -1);
    if (!raw.startsWith('http://') && !raw.startsWith('https://')) {
      throw new Error(label + '地址未配置或格式错误');
    }
    return raw;
  }

  function requireConfigured(value, label) {
    const text = String(value || '').trim();
    if (!text || text.startsWith('请填写')) throw new Error('请先配置' + label);
    return text;
  }

  async function syncToDaidai(current) {
    const apiRoot = panelApiRoot();
    const token = await getAccessToken(apiRoot);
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
      const target = matches[0];
      await gmRequest('PUT', apiRoot + '/envs/' + encodeURIComponent(target.id), {
        value: current.value,
        remarks: current.username,
        enabled: true,
      }, token);
      return '呆呆面板：已覆盖 ' + current.username + '（ID ' + target.id + '）';
    }

    await gmRequest('POST', apiRoot + '/envs', {
      name: ENV_NAME,
      value: current.value,
      remarks: current.username,
      enabled: true,
    }, token);
    return '呆呆面板：已新增 ' + current.username;
  }

  async function getQinglongToken(root) {
    const clientId = requireConfigured(USER_CONFIG.QINGLONG_CLIENT_ID, '青龙 Client ID');
    const clientSecret = requireConfigured(USER_CONFIG.QINGLONG_CLIENT_SECRET, '青龙 Client Secret');
    const query = new URLSearchParams({ client_id: clientId, client_secret: clientSecret });
    const result = await gmRequest('GET', root + '/open/auth/token?' + query.toString());
    const token = result && result.data && result.data.token;
    if (!token) throw new Error('获取青龙 Token 失败，请检查 Client ID / Client Secret 和应用权限');
    return token;
  }

  async function syncToQinglong(current) {
    const root = panelRoot(USER_CONFIG.QINGLONG_PANEL_URL, '青龙面板');
    const token = await getQinglongToken(root);
    const query = new URLSearchParams({ searchValue: ENV_NAME });
    const listResult = await gmRequest('GET', root + '/open/envs?' + query.toString(), undefined, token);
    const records = (Array.isArray(listResult.data) ? listResult.data : [])
      .filter((item) => item && item.name === ENV_NAME);
    const username = normalizeUsername(current.username);
    const matches = records
      .filter((item) => normalizeUsername(item.remarks) === username ||
        normalizeUsername(extractPin(item.value)) === username)
      .sort((a, b) => Number(a.id) - Number(b.id));

    if (matches.length > 0) {
      const target = matches[0];
      await gmRequest('PUT', root + '/open/envs', {
        id: Number(target.id),
        name: ENV_NAME,
        value: current.value,
        remarks: current.username,
      }, token);
      // 若原变量处于禁用状态，也一并启用，确保新 Cookie 可被任务读取。
      await gmRequest('PUT', root + '/open/envs/enable', [Number(target.id)], token);
      return '青龙面板：已覆盖并启用 ' + current.username + '（ID ' + target.id + '）';
    }

    await gmRequest('POST', root + '/open/envs', [{
      name: ENV_NAME,
      value: current.value,
      remarks: current.username,
    }], token);
    return '青龙面板：已新增 ' + current.username;
  }

  async function syncCookie(manual = false, detectedCookie = null) {
    let current = detectedCookie;
    try {
      if (!current) current = await readCurrentJDCookie();
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      console.error('[WEBJD_COOKIE 同步] 读取京东 Cookie 失败：', message);
      if (manual) alert('读取京东 Cookie 失败：' + String.fromCharCode(10) + message);
      return;
    }

    // 两个面板独立执行：任一面板失败都不会阻止另一个面板同步。
    const tasks = await Promise.allSettled([
      syncToDaidai(current),
      syncToQinglong(current),
    ]);
    const labels = ['呆呆面板', '青龙面板'];
    const messages = tasks.map((result, index) => {
      if (result.status === 'fulfilled') {
        log(result.value);
        return '✓ ' + result.value;
      }
      const reason = result.reason && result.reason.message ? result.reason.message : String(result.reason);
      console.error('[WEBJD_COOKIE 同步] ' + labels[index] + '失败：', reason);
      return '✗ ' + labels[index] + '：' + reason;
    });

    if (manual) {
      const nl = String.fromCharCode(10);
      alert('WEBJD_COOKIE 双面板同步结果' + nl + '京东用户名：' + current.username + nl + nl + messages.join(nl));
    }
  }

  // 手动同步入口：登录后也可随时从 Tampermonkey 菜单重新同步。
  GM_registerMenuCommand('立即同步 WEBJD_COOKIE 到呆呆面板 + 青龙', () => syncCookie(true));

  // 用户以后若主动修改脚本顶部变量，可用此菜单将新值重新保存。
  GM_registerMenuCommand('保存脚本顶部配置（覆盖已保存配置）', () => {
    GM_setValue(CONFIG_STORAGE_KEY, SCRIPT_USER_CONFIG);
    alert('脚本顶部的用户配置已保存。页面即将刷新并使用新配置。');
    location.reload();
  });

  // 仅在 www.jd.com 页面运行。无痕窗口需先在浏览器扩展设置中允许 Tampermonkey。
  // 轮询等待用户完成登录，首次检测到 pt_pin 后自动同步一次，避免未登录时过早执行。
  let autoSyncStarted = false;
  const loginPoll = window.setInterval(async () => {
    if (autoSyncStarted) {
      window.clearInterval(loginPoll);
      return;
    }
    try {
      const current = await readCurrentJDCookie();
      if (!current || !current.username || !current.value) return;
      autoSyncStarted = true;
      window.clearInterval(loginPoll);
      log('检测到京东已登录，开始自动同步。');
      await syncCookie(false, current);
    } catch (_) {
      // 未登录或 Cookie 尚未生成时继续等待，不弹出错误提示。
    }
  }, 2000);
})();
