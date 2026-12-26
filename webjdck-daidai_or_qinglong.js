// ==UserScript==
// @name         京东 WEBJD_COOKIE 双面板自动同步
// @version      1.3.4
// @updateURL    https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.js
// @downloadURL  https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.js
// @namespace    https://github.com/ywk20190318/jd
// @description  打开京东页面 5 秒后读取 Cookie，以 pin/pt_pin 识别账号并同步到呆呆面板和青龙。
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
// 提示： 用户内网ip 提交到上方 connect  *    比如  将* 改为 192.168.1.2（你的 呆呆 或者 青龙 面板内网ip）
// ==/UserScript==

(() => {
  'use strict';

  // ==================== 用户配置区（更新脚本时请保留此区域） ====================
  // 提示： 用户内网ip 提交到上方 第17行  connect  *    比如  将* 改为 192.168.1.2（你的 呆呆 或者 青龙 面板内网ip）
  // 或者到  设置 XHR 安全  域名白名单 里面填上你的内网ip   这两个效果是相同的，但是在脚本里面改的是源域名，手动设置只能临时白名单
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

    // 新版京东可能只提供 pin；优先使用 pin，兼容传统 pt_pin。
    const pinValue = cookieMap.get('pin') || cookieMap.get('pt_pin');
    if (!pinValue) {
      throw new Error('已读取 Cookie，但没有找到 pin 或 pt_pin，无法识别京东用户名。请确认账号已登录，并检查 Tampermonkey 的 Cookie 读取权限。');
    }

    const username = decodePin(pinValue);
    if (!username) throw new Error('读取到的 pin / pt_pin 为空，无法识别京东用户名');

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

  function extractUsername(value) {
    const fields = {};
    for (const part of String(value || '').split(';')) {
      const index = part.indexOf('=');
      if (index < 0) continue;
      const key = part.slice(0, index).trim().toLowerCase();
      if (key === 'pin' || key === 'pt_pin') fields[key] = part.slice(index + 1).trim();
    }
    return decodePin(fields.pin || fields.pt_pin || '');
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
        normalizeUsername(extractUsername(item.value)) === username)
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
        normalizeUsername(extractUsername(item.value)) === username)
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

  let syncInProgress = false;

  async function syncCookie(manual = false, detectedCookie = null) {
    if (syncInProgress) {
      updateFloating('同步进行中', '请等待当前同步完成。');
      return;
    }
    syncInProgress = true;
    let current = detectedCookie;
    try {
      updateFloating('正在读取京东 Cookie', '正在识别 pin / pt_pin…');
      if (!current) current = await readCurrentJDCookie();
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      console.error('[WEBJD_COOKIE 同步] 读取京东 Cookie 失败：', message);
      updateFloating('读取失败', message);
      syncInProgress = false;
      return;
    }

    updateFloating('正在同步：' + current.username, '呆呆面板：同步中…\n青龙面板：同步中…');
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
    const allOk = tasks.every((result) => result.status === 'fulfilled');
    updateFloating(allOk ? '同步完成' : '同步未完全成功',
      '京东账号：' + current.username + '\n' + messages.join('\n'));
    syncInProgress = false;
  }

  // 手动同步入口：登录后也可随时从 Tampermonkey 菜单重新同步。
  GM_registerMenuCommand('立即同步 WEBJD_COOKIE 到呆呆面板 + 青龙', () => syncCookie(true));

  // 用户以后若主动修改脚本顶部变量，可用此菜单将新值重新保存。
  GM_registerMenuCommand('保存脚本顶部配置（覆盖已保存配置）', () => {
    GM_setValue(CONFIG_STORAGE_KEY, SCRIPT_USER_CONFIG);
    alert('脚本顶部的用户配置已保存。页面即将刷新并使用新配置。');
    location.reload();
  });

  // 网页右下角悬浮状态窗：展示自动同步倒计时、账号及两个面板的执行结果。
  let floatingPanel;
  let floatingStatus;
  let floatingDetail;

  function updateFloating(status, detail) {
    if (!floatingPanel) createFloatingPanel();
    floatingStatus.textContent = status || '';
    floatingDetail.textContent = detail || '';
  }

  function createFloatingPanel() {
    if (floatingPanel || !document.body) return;
    const panel = document.createElement('div');
    panel.id = 'webjd-cookie-sync-panel';
    panel.style.cssText = [
      'position:fixed', 'right:18px', 'bottom:18px', 'z-index:2147483647',
      'width:310px', 'max-width:calc(100vw - 36px)', 'box-sizing:border-box',
      'padding:14px', 'border:1px solid rgba(120,130,145,.45)',
      'border-radius:12px', 'background:#fff', 'color:#202124',
      'box-shadow:0 6px 24px rgba(0,0,0,.22)',
      'font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
    ].join(';');
    const heading = document.createElement('div');
    heading.textContent = '京东 Cookie 双面板同步';
    heading.style.cssText = 'font-size:14px;font-weight:700;margin-bottom:7px;';
    const status = document.createElement('div');
    status.style.cssText = 'font-weight:600;margin-bottom:6px;color:#1769aa;';
    const detail = document.createElement('pre');
    detail.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 10px;font:12px/1.55 inherit;color:#444;';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';
    const syncButton = document.createElement('button');
    syncButton.type = 'button';
    syncButton.textContent = '立即同步';
    syncButton.style.cssText = 'border:0;border-radius:7px;padding:6px 12px;background:#1677d2;color:#fff;cursor:pointer;';
    syncButton.addEventListener('click', () => syncCookie(true));
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.textContent = '隐藏';
    closeButton.style.cssText = 'border:0;background:transparent;color:#666;cursor:pointer;padding:6px;';
    closeButton.addEventListener('click', () => { panel.style.display = 'none'; });
    actions.append(syncButton, closeButton);
    panel.append(heading, status, detail, actions);
    document.body.appendChild(panel);
    floatingPanel = panel;
    floatingStatus = status;
    floatingDetail = detail;
  }

  // 页面打开 5 秒后执行一次；悬浮窗显示倒计时和最终结果。
  createFloatingPanel();
  let secondsLeft = 5;
  updateFloating('5 秒后自动同步', '将使用 pin 识别账号，并同步 WEBJD_COOKIE。');
  const countdownTimer = window.setInterval(() => {
    secondsLeft -= 1;
    if (secondsLeft > 0) updateFloating(secondsLeft + ' 秒后自动同步', '将使用 pin 识别账号，并同步 WEBJD_COOKIE。');
    else window.clearInterval(countdownTimer);
  }, 1000);
  window.setTimeout(() => {
    window.clearInterval(countdownTimer);
    log('页面打开 5 秒，开始自动同步。');
    syncCookie(false);
  }, 5000);
})();
