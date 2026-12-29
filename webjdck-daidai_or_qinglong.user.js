// ==UserScript==
// @name         京东 WEBJD_COOKIE 呆呆面板自动同步
// @version      1.4.6
// @updateURL    https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.user.js
// @downloadURL  https://raw.githubusercontent.com/ywk20190318/jd/main/webjdck-daidai_or_qinglong.user.js
// @namespace    https://github.com/ywk20190318/jd
// @description  读取京东网页版 Cookie，同步到呆呆面板和青龙，并支持企业微信/Telegram 通知。
// @author       ywk20190318
// @match        https://www.jd.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_cookie
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      api.telegram.org
// @connect      192.168.1.5
// 提示：自己的呆呆面板域名/IP 请修改第18行 @connect；例如将 192.168.1.5 改为你的面板域名或内网 IP。
// ==/UserScript==

(() => {
  'use strict';

  // ==================== 用户配置区（更新脚本时请保留此区域） ====================
  // 提示：自己的呆呆面板域名/IP 请修改脚本头部第18行 @connect；例如将 192.168.1.5 改为你的面板域名或内网 IP。
  // 也可以在 Tampermonkey「设置 → XHR 安全 → 域名白名单」中添加自己的面板域名/IP。
  // USER-CONFIG-START：配置顺序固定为「通知 → 呆呆面板 → 青龙面板」。首次运行会保存全部字段；后续更新优先读取 Tampermonkey 存储，不会用新版默认值覆盖已保存配置。

  // ==================== 一、通知设置（放在最前面，可选） ====================
  // 企业微信机器人完整 Webhook 地址；留空表示不启用。
  const QYWX_WEBHOOK = '';
  // Telegram Bot Token 与 Chat ID；两项均填写才启用。
  const TG_BOT_TOKEN = '';
  const TG_CHAT_ID = '';

  // ==================== 二、呆呆面板设置（必填） ====================
  // 呆呆面板网址，只填站点根地址，不要在末尾添加 /api 或 /api/v1。
  // 示例：http://192.168.1.10:5700
  const DAIDAI_PANEL_URL = 'http://127.0.0.1:5700';
  // 呆呆面板「系统设置 -> Open API」中创建应用后获得的 App Key。
  const DAIDAI_APP_KEY = '请填写你的_App_Key';
  // 对应应用的 App Secret。建议该应用仅授予 envs（环境变量）权限。
  const DAIDAI_APP_SECRET = '请填写你的_App_Secret';

  // ==================== 三、青龙面板设置（可选） ====================
  // 青龙面板根地址，例如 http://192.168.1.20:5700；不需要添加 /open。
  const QINGLONG_PANEL_URL = '';
  // 青龙「系统设置 -> 应用设置」创建应用后获得，应用需有环境变量读写权限。
  const QINGLONG_CLIENT_ID = '';
  const QINGLONG_CLIENT_SECRET = '';

  // USER-CONFIG-END：用户配置区结束。
  // =======================================================================

  // 配置持久化（1.4.2）：通知、呆呆面板、青龙面板共 9 个字段统一保存到 Tampermonkey 独立存储。
  // 后续脚本更新即使替换了源码，也优先读取已保存配置；新版本新增字段才补默认值，旧字段（包括用户主动清空的可选字段）均不被覆盖。
  const CONFIG_STORAGE_KEY = 'WEBJD_COOKIE_USER_CONFIG_V1';
  const SCRIPT_USER_CONFIG = Object.freeze({
    DAIDAI_PANEL_URL, DAIDAI_APP_KEY, DAIDAI_APP_SECRET,
    QINGLONG_PANEL_URL, QINGLONG_CLIENT_ID, QINGLONG_CLIENT_SECRET,
    QYWX_WEBHOOK, TG_BOT_TOKEN, TG_CHAT_ID,
  });
  function loadUserConfig() {
    const saved = GM_getValue(CONFIG_STORAGE_KEY, null);
    if (saved && typeof saved === 'object') {
      // 仅读取当前版本支持的配置字段，兼容旧版本已保存的三项呆呆面板配置。
      // 按字段是否存在判断，不用 ||：用户主动清空可选项时也必须保留空值。
      // 新版本新增字段时自动补默认值；旧版本已保存的字段不会被源码默认值覆盖。
      const config = Object.assign({}, SCRIPT_USER_CONFIG);
      for (const key of Object.keys(SCRIPT_USER_CONFIG)) {
        if (Object.prototype.hasOwnProperty.call(saved, key)) config[key] = saved[key];
      }
      return config;
    }
    GM_setValue(CONFIG_STORAGE_KEY, SCRIPT_USER_CONFIG);
    return Object.assign({}, SCRIPT_USER_CONFIG);
  }
  const USER_CONFIG = loadUserConfig();

  // 与参考脚本一致：首次手动同步时询问配置，并保存到 Tampermonkey 存储。
  // 自动同步不会弹窗；未完成配置时会提示用户手动点击同步。
  function isConfigPlaceholder(value) {
    const text = String(value || '').trim();
    return !text || text.startsWith('请填写') || text === 'http://127.0.0.1:5700';
  }

  function ensureDaidaiConfig(manual) {
    const fields = [
      ['DAIDAI_PANEL_URL', '呆呆面板地址（例如 https://192.168.1.10:5700）'],
      ['DAIDAI_APP_KEY', '呆呆面板 App Key'],
      ['DAIDAI_APP_SECRET', '呆呆面板 App Secret'],
    ];
    for (const [key, label] of fields) {
      if (!isConfigPlaceholder(USER_CONFIG[key])) continue;
      if (!manual) return false;
      const entered = prompt(label, String(USER_CONFIG[key] || '').trim());
      if (entered === null || !entered.trim()) {
        alert('配置未完成，已取消同步。');
        return false;
      }
      USER_CONFIG[key] = entered.trim();
    }
    GM_setValue(CONFIG_STORAGE_KEY, Object.assign({}, USER_CONFIG));
    return true;
  }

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

  // 从京东网页读取 Cookie，并额外确认 thor。
  // 不能只依赖 im-x.jd.com 的 URL 过滤：部分 thor Cookie 可能是 www.jd.com 的 host-only Cookie。
  const COOKIE_SOURCE_URL = 'https://www.jd.com/';

  function listCookies(details, label) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => finish(reject, new Error(label + '读取超时')), 10000);
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        fn(value);
      };
      const callback = (items, error) => {
        if (error) {
          finish(reject, new Error(String(error)));
          return;
        }
        finish(resolve, Array.isArray(items) ? items : []);
      };
      try {
        const result = GM_cookie.list(details, callback);
        if (result && typeof result.then === 'function') {
          result.then((items) => callback(items, null)).catch((error) => finish(reject, error));
        } else if (Array.isArray(result)) {
          callback(result, null);
        }
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  async function readCurrentJDCookie() {
    let baseCookies;
    let thorCookies;
    try {
      [baseCookies, thorCookies] = await Promise.all([
        listCookies({ url: COOKIE_SOURCE_URL }, '京东网页 Cookie '),
        listCookies({ url: COOKIE_SOURCE_URL, name: 'thor' }, 'thor Cookie '),
      ]);
    } catch (error) {
      throw new Error('读取京东 Cookie 失败：' + (error.message || error) +
        '。请检查 Tampermonkey 版本及“允许脚本访问 Cookie”权限。');
    }

    // 合并两次查询结果，只去掉完全相同的 Cookie 条目。
    // 不按 name 去重，避免误删不同 Domain / Path 下的同名 Cookie。
    const seen = new Set();
    const cookieItems = baseCookies.concat(thorCookies).filter((item) => {
      if (!item || !item.name || item.value === undefined) return false;
      const identity = [item.name, item.value, item.domain || '', item.path || ''].join('\\u0000');
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });

    if (!cookieItems.length) {
      throw new Error('没有读取到京东网页 Cookie。请确认京东已登录，并检查 Tampermonkey Cookie 权限。');
    }

    const thorItem = cookieItems.find((item) => item.name === 'thor' && item.value);
    if (!thorItem) {
      throw new Error('已读取 ' + cookieItems.length +
        ' 项 Cookie，但没有找到有效的 thor。请确认网页版京东已登录，且 Cookie 读取权限已开启。');
    }

    const pinItem = cookieItems.find((item) => item.name === 'pin' && item.value) ||
      cookieItems.find((item) => item.name === 'pt_pin' && item.value) ||
      cookieItems.find((item) => item.name === '_pst' && item.value);
    if (!pinItem) {
      throw new Error('已读取 ' + cookieItems.length +
        ' 项 Cookie，且已找到 thor，但没有找到 pin / pt_pin / _pst，无法识别京东用户名。');
    }

    const username = decodePin(pinItem.value);
    if (!username) throw new Error('读取到的 pin / pt_pin / _pst 为空，无法识别京东用户名');

    const value = cookieItems
      .map((item) => String(item.name) + '=' + String(item.value))
      .join('; ') + ';';
    const httpOnlyCount = cookieItems.filter((item) => item.httpOnly === true).length;

    log('Cookie 来源：' + COOKIE_SOURCE_URL);
    log('已读取 ' + cookieItems.length + ' 项 Cookie；thor：存在；HttpOnly：' +
      httpOnlyCount + ' 项；识别用户名：' + username);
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
    const envData = listResult && listResult.data;
    const envRows = Array.isArray(envData) ? envData :
      (envData && Array.isArray(envData.list) ? envData.list :
        (envData && Array.isArray(envData.items) ? envData.items : null));
    if (!envRows) throw new Error('呆呆面板环境变量列表响应格式异常，已停止写入，避免误新增重复变量。');
    const records = envRows.filter((item) => item && item.name === ENV_NAME);
    const username = normalizeUsername(current.username);
    const matches = records
      .filter((item) => normalizeUsername(item.remarks) === username ||
        normalizeUsername(extractUsername(item.value)) === username)
      .sort((a, b) => Number(a.id) - Number(b.id));

    if (matches.length > 0) {
      const target = matches[0];
      current.panelRemarks = current.panelRemarks || {};
      current.panelRemarks.daidai = String(target.remarks || '').trim();
      // 更新前必须从面板列表中取得原备注；缺失时停止更新，避免 PUT 意外清空备注。
      if (!Object.prototype.hasOwnProperty.call(target, 'remarks')) {
        throw new Error('目标环境变量未返回原备注字段，已停止更新，避免修改或清空用户备注。');
      }
      const updateBody = {
        name: ENV_NAME,
        value: current.value,
        remarks: target.remarks,
        enabled: true,
      };
      if (target.group !== undefined) updateBody.group = target.group;
      await gmRequest('PUT', apiRoot + '/envs/' + encodeURIComponent(target.id), updateBody, token);
      return '呆呆面板：已覆盖 ' + current.username + '（ID ' + target.id + '）';
    }

    await gmRequest('POST', apiRoot + '/envs', {
      name: ENV_NAME,
      value: current.value,
      remarks: current.username,
      enabled: true,
    }, token);
    current.panelRemarks = current.panelRemarks || {};
    current.panelRemarks.daidai = current.username;
    return '呆呆面板：已新增 ' + current.username;
  }

  function qinglongApiRoot() {
    const raw = String(USER_CONFIG.QINGLONG_PANEL_URL || '').trim().replace(/\/+$/, '');
    if (!raw) throw new Error('未配置青龙面板，已跳过青龙同步');
    if (!/^https?:\/\//i.test(raw)) throw new Error('青龙面板地址必须以 http:// 或 https:// 开头');
    return raw.replace(/\/open$/i, '') + '/open';
  }

  function checkQinglongResponse(body, action) {
    if (!body || (body.code !== undefined && body.code !== 0 && body.code !== 200)) {
      throw new Error('青龙' + action + '失败：' + ((body && (body.message || body.msg)) || '接口返回异常'));
    }
    return body.data;
  }

  async function getQinglongToken(apiRoot) {
    const id = requireConfigured(USER_CONFIG.QINGLONG_CLIENT_ID, '青龙 Client ID');
    const secret = requireConfigured(USER_CONFIG.QINGLONG_CLIENT_SECRET, '青龙 Client Secret');
    const query = new URLSearchParams({ client_id: id, client_secret: secret });
    const body = await gmRequest('GET', apiRoot + '/auth/token?' + query.toString());
    const data = checkQinglongResponse(body, '获取 Token');
    const token = data && (data.token || data.access_token);
    if (!token) throw new Error('青龙未返回有效 Token，请检查应用凭据及权限');
    return token;
  }

  async function syncToQinglong(current) {
    const apiRoot = qinglongApiRoot();
    const token = await getQinglongToken(apiRoot);
    const query = new URLSearchParams({ searchValue: ENV_NAME });
    const body = await gmRequest('GET', apiRoot + '/envs?' + query.toString(), undefined, token);
    const data = checkQinglongResponse(body, '读取环境变量');
    const rows = Array.isArray(data) ? data : (data && Array.isArray(data.list) ? data.list : null);
    if (!rows) throw new Error('青龙环境变量列表格式异常，已停止写入');
    const username = normalizeUsername(current.username);
    const matches = rows.filter((item) => item && item.name === ENV_NAME &&
      (normalizeUsername(item.remarks) === username ||
       normalizeUsername(extractUsername(item.value)) === username))
      .sort((a, b) => Number(a.id) - Number(b.id));
    if (matches.length) {
      const target = matches[0];
      current.panelRemarks = current.panelRemarks || {};
      current.panelRemarks.qinglong = String(target.remarks || '').trim();
      const update = { id: target.id, name: ENV_NAME, value: current.value };
      if (Object.prototype.hasOwnProperty.call(target, 'remarks')) update.remarks = target.remarks;
      const result = await gmRequest('PUT', apiRoot + '/envs', update, token);
      checkQinglongResponse(result, '更新环境变量');
      return '青龙：已更新 ' + current.username + '（ID ' + target.id + '）';
    }
    const result = await gmRequest('POST', apiRoot + '/envs', [{
      name: ENV_NAME, value: current.value, remarks: current.username,
    }], token);
    checkQinglongResponse(result, '新增环境变量');
    current.panelRemarks = current.panelRemarks || {};
    current.panelRemarks.qinglong = current.username;
    return '青龙：已新增 ' + current.username;
  }

  function notifyRequest(method, url, data, label) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method, url, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        data: JSON.stringify(data), timeout: REQUEST_TIMEOUT,
        onload(response) {
          let body = {};
          try { body = response.responseText ? JSON.parse(response.responseText) : {}; }
          catch (_) { reject(new Error(label + '响应格式异常')); return; }
          if (response.status < 200 || response.status >= 300) {
            reject(new Error(label + '发送失败（HTTP ' + response.status + '）')); return;
          }
          resolve(body);
        },
        onerror() { reject(new Error(label + '网络连接失败')); },
        ontimeout() { reject(new Error(label + '请求超时')); },
      });
    });
  }

  async function sendNotifications(title, content) {
    const tasks = [];
    const webhook = String(USER_CONFIG.QYWX_WEBHOOK || '').trim();
    if (webhook) {
      tasks.push((async () => {
        const result = await notifyRequest('POST', webhook, {
          msgtype: 'text', text: { content: title + '\n' + content },
        }, '企业微信');
        if (result.errcode !== undefined && result.errcode !== 0) {
          throw new Error('企业微信发送失败（错误码 ' + result.errcode + '）');
        }
        return '企业微信：已发送';
      })());
    }
    const botToken = String(USER_CONFIG.TG_BOT_TOKEN || '').trim();
    const chatId = String(USER_CONFIG.TG_CHAT_ID || '').trim();
    if (botToken && chatId) {
      tasks.push((async () => {
        const result = await notifyRequest('POST',
          'https://api.telegram.org/bot' + botToken + '/sendMessage',
          { chat_id: chatId, text: title + '\n' + content, disable_web_page_preview: true },
          'Telegram');
        if (!result.ok) throw new Error('Telegram 发送失败：' + (result.description || '接口拒绝请求'));
        return 'Telegram：已发送';
      })());
    }
    if (!tasks.length) return [];
    const results = await Promise.allSettled(tasks);
    return results.map((item) => item.status === 'fulfilled' ? item.value :
      ('通知失败：' + (item.reason && item.reason.message ? item.reason.message : '未知错误')));
  }

  async function testNotifications() {
    const results = await sendNotifications('WEBJD_COOKIE 通知测试', '通知通道配置测试成功。');
    if (!results.length) {
      alert('尚未配置企业微信 Webhook 或 Telegram Bot Token + Chat ID。');
      return;
    }
    alert(results.join('\n'));
  }

  let syncInProgress = false;

  async function syncCookie(manual = false, detectedCookie = null) {
    if (syncInProgress) {
      updateFloating('同步进行中', '请等待当前同步完成。');
      return;
    }
    syncInProgress = true;
    if (!ensureDaidaiConfig(manual)) {
      updateFloating('尚未配置呆呆面板', '请点击“立即同步”，按提示填写面板地址、App Key 和 App Secret。');
      syncInProgress = false;
      return;
    }
    let current = detectedCookie;
    try {
      updateFloating('正在读取京东 Cookie', '正在识别 pin / pt_pin…');
      if (!current) current = await readCurrentJDCookie();
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      console.error('[WEBJD_COOKIE 同步] 读取京东 Cookie 失败：', message);
      updateFloating('读取失败', message);
      const notifyResult = await sendNotifications('京东 Cookie 读取失败', message);
      notifyResult.forEach((item) => log(item));
      syncInProgress = false;
      return;
    }

    updateFloating('正在同步：' + current.username, '呆呆面板：同步中…');
    try {
      const messages = [];
      try { messages.push(await syncToDaidai(current)); }
      catch (error) { messages.push('呆呆面板失败：' + (error.message || error)); }
      if (String(USER_CONFIG.QINGLONG_PANEL_URL || '').trim()) {
        try { messages.push(await syncToQinglong(current)); }
        catch (error) { messages.push('青龙失败：' + (error.message || error)); }
      }
      const failed = messages.some((item) => /失败/.test(item));
      const summary = messages.join('\n');
      // 通知恢复原始版本：直接使用读取到的京东 pin，不读取、不依赖面板备注。
      // 面板备注字段缺失或为空时，不影响 Telegram 通知。
      const notificationContent = '京东账号：' + current.username;
      log(summary);
      updateFloating(failed ? '同步部分失败' : '同步完成', notificationContent + '\n' + summary);
      const notifyResult = await sendNotifications(failed ? '京东 Cookie 同步异常' : '京东 Cookie 同步成功',
        notificationContent + '\n' + summary);
      notifyResult.forEach((item) => log(item));
    } catch (error) {
      const reason = error && error.message ? error.message : String(error);
      console.error('[WEBJD_COOKIE 同步] 同步失败：', reason);
      updateFloating('同步失败', '京东账号：' + current.username + '\n✗ ' + reason);
      const notifyResult = await sendNotifications('京东 Cookie 同步失败',
        '京东账号：' + current.username + '\n失败原因：' + reason);
      notifyResult.forEach((item) => log(item));
    }
    syncInProgress = false;
  }

  // 独立更新 Telegram Token：无需进入脚本存储页，也不会改动其他面板配置。
  GM_registerMenuCommand('单独更新 Telegram Bot Token', () => {
    const token = prompt('请输入 BotFather 最新生成的 Telegram Bot Token（留空或取消均不修改）：', '');
    if (token === null || !token.trim()) {
      alert('未修改 Telegram Bot Token。');
      return;
    }
    const updated = Object.assign({}, USER_CONFIG, { TG_BOT_TOKEN: token.trim() });
    GM_setValue(CONFIG_STORAGE_KEY, updated);
    alert('Telegram Bot Token 已保存，请刷新页面后测试通知。');
    location.reload();
  });

  // 手动同步入口：登录后也可随时从 Tampermonkey 菜单重新同步。
  GM_registerMenuCommand('立即同步 WEBJD_COOKIE 到呆呆面板', () => syncCookie(true));

  // 统一配置入口：顺序固定为通知 -> 呆呆面板 -> 青龙面板；所有字段保存到同一个持久化配置对象，脚本更新不会重置。
  GM_registerMenuCommand('配置同步面板与通知', () => {
    // 菜单配置顺序：通知 -> 呆呆面板 -> 青龙面板。
    const fields = [
      ['QYWX_WEBHOOK', '一、企业微信机器人 Webhook（可留空关闭）', USER_CONFIG.QYWX_WEBHOOK],
      ['TG_BOT_TOKEN', 'Telegram Bot Token（可留空关闭）', USER_CONFIG.TG_BOT_TOKEN],
      ['TG_CHAT_ID', 'Telegram Chat ID（可留空关闭）', USER_CONFIG.TG_CHAT_ID],
      ['DAIDAI_PANEL_URL', '二、呆呆面板地址（必填）', USER_CONFIG.DAIDAI_PANEL_URL],
      ['DAIDAI_APP_KEY', '呆呆面板 App Key（必填）', USER_CONFIG.DAIDAI_APP_KEY],
      ['DAIDAI_APP_SECRET', '呆呆面板 App Secret（必填）', USER_CONFIG.DAIDAI_APP_SECRET],
      ['QINGLONG_PANEL_URL', '三、青龙面板地址（可留空关闭）', USER_CONFIG.QINGLONG_PANEL_URL],
      ['QINGLONG_CLIENT_ID', '青龙 Client ID（可留空关闭）', USER_CONFIG.QINGLONG_CLIENT_ID],
      ['QINGLONG_CLIENT_SECRET', '青龙 Client Secret（可留空关闭）', USER_CONFIG.QINGLONG_CLIENT_SECRET],
    ];
    const updated = Object.assign({}, USER_CONFIG);
    for (const [key, label, current] of fields) {
      const value = prompt(label, current || '');
      if (value === null) { alert('配置未修改。'); return; }
      if (['DAIDAI_PANEL_URL','DAIDAI_APP_KEY','DAIDAI_APP_SECRET'].includes(key) && !value.trim()) {
        alert(label + '不能为空，配置未保存。'); return;
      }
      updated[key] = value.trim();
    }
    GM_setValue(CONFIG_STORAGE_KEY, updated);
    alert('配置已保存，刷新页面后生效。');
    location.reload();
  });

  GM_registerMenuCommand('测试企业微信 / Telegram 通知', () => testNotifications());

  // 网页右下角悬浮状态窗：展示自动同步倒计时、账号及呆呆面板执行结果。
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
    heading.textContent = '京东 Cookie 呆呆面板同步';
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
  updateFloating('5 秒后自动同步', '将读取当前京东 Cookie，并同步到已启用的面板。');
  const countdownTimer = window.setInterval(() => {
    secondsLeft -= 1;
    if (secondsLeft > 0) updateFloating(secondsLeft + ' 秒后自动同步', '将同步 WEBJD_COOKIE 到已启用的面板。');
    else window.clearInterval(countdownTimer);
  }, 1000);
  window.setTimeout(() => {
    window.clearInterval(countdownTimer);
    log('页面打开 5 秒，开始自动同步。');
    syncCookie(false);
  }, 5000);
})();
