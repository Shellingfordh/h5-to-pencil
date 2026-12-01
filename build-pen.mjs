#!/usr/bin/env node
/**
 * Rebuild the live 口语通 H5 as editable Pencil layers (.pen).
 * Layers come from visible DOM boxes, computed paint, and text — not a full-page screenshot.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(`kouyutong-h5-to-pencil

Turn the live 口语通 H5 into an editable Pencil .pen file.
把口语通线上 H5 转成可编辑的 Pencil .pen 文件。

Usage:
  ./run.sh                  Full capture (logged-out, logged-in, admin)
  ./run.sh --primary        Main tabs only: home, study, photo, friends, profile, plans, chat, settings
  ./run.sh --limit 4        Stop after 4 new screens
  ./run.sh --append         Add screens to the existing --out file
  ./run.sh --url <href> --out <file.pen>

Options:
  --url       Page to open. Default: https://kouyutong.shellingfordhams.workers.dev/
  --out       Output .pen. Default: ./artifacts/pencil/kouyutong-full-site.pen
  --limit N   Max screens this run (0 = no limit)
  --primary   Only the named primary pages
  --append    Keep screens already in --out and add this run below them
  PEN_ONLY    When set with --primary, capture just that Chinese label

The .pen file is native Pencil JSON (editable frames and text). Icon pixels are
written next to it in ./assets and referenced as image fills. Open the file in
the Pencil app. This command does not need pen login.
`);
  process.exit(0);
}

function get(name, fallback) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback; }
const URL_BASE = get('--url', 'https://kouyutong.shellingfordhams.workers.dev/');
const limit = Number(get('--limit', '0'));
const outFile = path.resolve(get('--out', 'artifacts/pencil/kouyutong-full-site.pen'));
const assetDir = path.join(path.dirname(outFile), 'assets');
const indexFile = path.join(path.dirname(outFile), 'state-index.json');

const SAFE_FN = /^(tabGo|showView|openSettings|openInterpSite|v21Open(?:Coach|Unit|Asset|DirectChat|Report)|v21Start(?:Practice|Review)|v21FriendQR|v22Open(?:Dialogue|LearningDialogue)|v22Choose|v22OnboardPrev|v22NextDialogue|v24\w*|v23CloseChat|v23ToggleAsset|openFriendSession|openSession|openVocabBook|openLoginGate|gotoLogin|nativePickSheet|conGo|conSubGo|conTools|conBillsUserMenu|conBillsUserClose|lessonTab|openTrainRec|openModelDetail|pickSceneForTrain|openCapDetail|plansPane|billFilter|billMore|opsPage|admPage|devOpenConv|devDetail|devSearch|itpShowQR|itpSearch|itpSwapLang|toggleUpdateLog|toggleLangMore|lgMode|lgDemoToggle|opsSeg|setOpsDays|setOpsScope|setAdmPer|setAdmQty|setAdmScope|profToggle|toggleAux|pickOne|pickAva|vbPick|closeModal|closeSettings|closeSheet|closeSidebar|closeAdminModal)\s*\(/;
const BLOCK = /(删除|移除|退出登录|注销|支付|付款|充值|购买|确认支付|发送|提交|保存|重置|清空|上传|拍照|摄像|录音|麦克风|授权|拨打|呼叫|转账|导出|导入|立即购买|开通会员|封禁)/;

const ADMIN_ROUTES = [
  ['wall', '数据监控大屏'], ['m-providers', '模型接入与协议'], ['m-routing', '模型路由规则配置'],
  ['m-price', '模型计费规则'], ['models', '模型台账'], ['channels', '渠道'], ['routes', '路由策略'],
  ['p-basic', '基础产品配置'], ['p-billing', '计费规则配置'], ['packs', '套餐与兑换'],
  ['lang-tree', '语言树配置'], ['bills', '用户账单管理'], ['ch-bills', '模型账单管理'],
  ['margin', '毛利与对账'], ['stats', '用量统计'], ['alerts', '告警'], ['ai', 'AI 成本'],
  ['raw', '数据明细'], ['pay-info', '支付信息管理'], ['pays', '支付账单管理'],
  ['users', '会员基本信息'], ['workspaces', '工作空间'], ['funnel', '运营分析'],
  ['domains', '入口域名'], ['cloud', '云服务'], ['report-margin', '毛利统计账单'], ['dev', '研发后台']
];

let seq = 0;
function nid() {
  seq += 1;
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let x = seq, s = '';
  do { s = alphabet[x % 52] + s; x = Math.floor(x / 52); } while (x > 0);
  return 'n' + s;
}

await fs.mkdir(assetDir, { recursive: true });
await fs.mkdir(path.dirname(outFile), { recursive: true });

const browser = await chromium.launch({ headless: true });
const shots = new Map();
const states = [];

function withUrl(extra) {
  const u = new URL(URL_BASE);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  return u.toString();
}

async function shotElement(page, attr, hash) {
  if (shots.has(hash)) return shots.get(hash);
  const file = path.join(assetDir, hash + '.png');
  try {
    const loc = page.locator(`[data-pen-shot="${attr}"]`).first();
    await loc.screenshot({ path: file, animations: 'disabled', timeout: 4000 });
    const rel = './assets/' + hash + '.png';
    shots.set(hash, rel);
    return rel;
  } catch {
    shots.set(hash, null);
    return null;
  }
}

async function captureTree(page, meta) {
  const tree = await page.evaluate(() => {
    const root = document.querySelector(window.__penRoot || '#phone-shell') || document.body;
    const rr = root.getBoundingClientRect();
    const skip = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'BR', 'NOSCRIPT', 'TEMPLATE']);
    function colorOf(c) {
      if (!c || c === 'transparent') return null;
      const m = String(c).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
      if (!m) return null;
      const a = m[4] === undefined ? 1 : Number(m[4]);
      if (!(a > 0.03)) return null;
      const h = (n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');
      return '#' + h(m[1]) + h(m[2]) + h(m[3]) + (a >= 0.995 ? '' : h(a * 255));
    }
    function splitComma(s) {
      const out = []; let buf = ''; let d = 0;
      for (const ch of s) {
        if (ch === '(') d++; else if (ch === ')') d = Math.max(0, d - 1);
        if (ch === ',' && d === 0) { out.push(buf.trim()); buf = ''; } else buf += ch;
      }
      if (buf.trim()) out.push(buf.trim());
      return out;
    }
    function parseLinear(bg) {
      if (!bg || !bg.includes('linear-gradient')) return null;
      const i = bg.indexOf('linear-gradient(');
      let d = 0, body = '';
      for (let j = i + 'linear-gradient('.length - 1; j < bg.length; j++) {
        const ch = bg[j];
        if (ch === '(') { d++; if (d > 1) body += ch; }
        else if (ch === ')') { d--; if (d === 0) break; else body += ch; }
        else if (d >= 1) body += ch;
      }
      const parts = splitComma(body);
      if (parts.length < 2) return null;
      let angle = 180, rest = parts;
      if (/deg|to /.test(parts[0]) && !/#|rgb|hsl/.test(parts[0])) {
        const dm = parts[0].match(/([\d.]+)deg/);
        if (dm) angle = Number(dm[1]);
        else if (parts[0].includes('bottom')) angle = 180;
        else if (parts[0].includes('top')) angle = 0;
        else if (parts[0].includes('right')) angle = 90;
        else if (parts[0].includes('left')) angle = 270;
        rest = parts.slice(1);
      }
      const stops = [];
      rest.forEach((p, idx) => {
        const col = (p.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/) || [])[0];
        let hex = colorOf(col || '');
        if (!hex && col && col.startsWith('#')) {
          hex = col.length === 4 ? '#' + [...col.slice(1)].map((c) => c + c).join('') : col;
        }
        if (!hex) return;
        const pm = p.match(/([\d.]+)%\s*$/);
        stops.push({ color: hex, position: pm ? Number(pm[1]) / 100 : idx / Math.max(1, rest.length - 1) });
      });
      if (stops.length < 2) return null;
      return { type: 'gradient', gradientType: 'linear', rotation: (360 - angle) % 360, colors: stops };
    }
    function shadows(s) {
      if (!s || s === 'none') return [];
      const out = [];
      for (const p of splitComma(s)) {
        const col = (p.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/) || [])[0];
        let hex = colorOf(col || '');
        if (!hex && col && col.startsWith('#')) hex = col;
        const nums = p.replace(/rgba?\([^)]+\)/g, '').match(/-?[\d.]+px/g) || [];
        if (!hex || nums.length < 2) continue;
        out.push({ type: 'shadow', shadowType: /inset/.test(p) ? 'inner' : 'outer', offset: { x: parseFloat(nums[0]), y: parseFloat(nums[1]) }, blur: nums[2] ? parseFloat(nums[2]) : 0, color: hex });
      }
      return out.slice(0, 2);
    }
    const nodes = [];
    const mediaEls = [];
    function walk(el) {
      if (!el || el.nodeType !== 1 || skip.has(el.tagName)) return;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || !(Number(st.opacity) > 0.03)) return;
      const r = el.getBoundingClientRect();
      if (r.width < 0.6 || r.height < 0.6) return;
      const x = r.left - rr.left, y = r.top - rr.top;
      if (x + r.width < -1 || y + r.height < -1 || x > rr.width + 1 || y > rr.height + 1) return;
      const tag = el.tagName.toLowerCase();
      const media = tag === 'svg' || tag === 'img' || tag === 'canvas';
      let text = '';
      if (!media && tag !== 'select') {
        if (tag === 'input' || tag === 'textarea') {
          const t = el.getAttribute('type') || 'text';
          if (!/password|file|hidden|checkbox|radio/.test(t)) text = (el.getAttribute('placeholder') || el.value || '').trim();
        } else {
          text = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent || '').join('').replace(/\s+/g, ' ').trim();
        }
      }
      if (text.length > 800) text = text.slice(0, 800);
      const bg = colorOf(st.backgroundColor);
      const grad = parseLinear(st.backgroundImage);
      const bw = parseFloat(st.borderTopWidth) || 0;
      const bc = bw >= 0.5 ? colorOf(st.borderTopColor) : null;
      const blurM = String(st.backdropFilter || st.webkitBackdropFilter || '').match(/blur\(\s*([\d.]+)px/);
      const effects = [];
      if (blurM) effects.push({ type: 'background_blur', radius: Math.min(40, parseFloat(blurM[1]) || 0) });
      for (const sh of shadows(st.boxShadow)) effects.push(sh);
      const paint = !!(bg || grad || bc || effects.length);
      if (paint || text || media) {
        const id = 'm' + nodes.length;
        if (media) { el.setAttribute('data-pen-shot', id); mediaEls.push(id); }
        const radius = [st.borderTopLeftRadius, st.borderTopRightRadius, st.borderBottomRightRadius, st.borderBottomLeftRadius].map((v) => parseFloat(v) || 0);
        nodes.push({
          id, tag, x, y, w: r.width, h: r.height, text, media, paint,
          fill: grad || bg || (tag === 'input' || tag === 'textarea' ? '#FFFFFF' : null),
          radius: radius.every((v) => Math.abs(v - radius[0]) < 0.5) ? radius[0] : radius,
          stroke: bc, strokeW: bc ? bw : 0, effects,
          opacity: Number(st.opacity) < 0.98 ? Number(st.opacity) : 1,
          clip: /hidden|clip/.test(st.overflow + st.overflowX + st.overflowY) || tag === 'button',
          pad: [st.paddingTop, st.paddingRight, st.paddingBottom, st.paddingLeft].map((v) => parseFloat(v) || 0),
          fontSize: parseFloat(st.fontSize) || 14,
          fontWeight: st.fontWeight || '400',
          lineHeight: (() => { const lh = parseFloat(st.lineHeight), fs = parseFloat(st.fontSize) || 14; return lh > 0 ? Math.min(2.6, lh / fs) : 1.25; })(),
          align: st.textAlign === 'center' ? 'center' : (st.textAlign === 'right' || st.textAlign === 'end') ? 'right' : 'left',
          valign: st.alignItems === 'center' && String(st.display).includes('flex') ? 'middle' : 'top',
          textColor: colorOf(st.color) || '#0F172A',
          svg: tag === 'svg' ? el.outerHTML.slice(0, 5000) : '',
          src: tag === 'img' ? (el.currentSrc || el.getAttribute('src') || '') : ''
        });
      }
      if (media) return;
      for (const c of el.children) walk(c);
    }
    walk(root);
    return { width: Math.round(rr.width), height: Math.round(rr.height), nodes: nodes.slice(0, 1800) };
  });
  if (!tree || tree.width < 20) { console.log('  skip empty', meta.id); return; }
  for (const node of tree.nodes.filter((n) => n.media)) {
    const hash = crypto.createHash('sha1').update((node.svg || node.src || node.id) + '|' + Math.round(node.w) + 'x' + Math.round(node.h)).digest('hex').slice(0, 12);
    node.image = await shotElement(page, node.id, hash);
  }
  await page.evaluate(() => document.querySelectorAll('[data-pen-shot]').forEach((el) => el.removeAttribute('data-pen-shot'))).catch(() => {});

  const children = [];
  for (const node of tree.nodes) {
    const hasBox = node.paint || node.media || node.fill || node.image;
    const boxId = nid();
    const box = {
      type: 'frame', id: boxId,
      name: (node.text || node.tag).slice(0, 40),
      x: Math.round(node.x), y: Math.round(node.y),
      width: Math.max(1, Math.round(node.w)), height: Math.max(1, Math.round(node.h)),
      layout: 'none'
    };
    if (node.clip) box.clip = true;
    if (node.image) box.fill = { type: 'image', url: node.image, mode: 'contain' };
    else if (node.fill) box.fill = node.fill;
    const rad = node.radius;
    if (Array.isArray(rad) ? rad.some((v) => v > 0.5) : rad > 0.5) {
      box.cornerRadius = Array.isArray(rad) ? rad.map((v) => Math.round(v)) : Math.round(rad);
    }
    if (node.stroke && node.strokeW > 0) box.stroke = { align: 'inside', thickness: Math.max(1, Math.round(node.strokeW)), fill: node.stroke };
    if (node.effects.length === 1) box.effect = node.effects[0];
    else if (node.effects.length > 1) box.effect = node.effects;
    if (node.opacity < 1) box.opacity = Math.round(node.opacity * 100) / 100;
    let textNode = null;
    if (node.text) {
      const [pt, pr, pb, pl] = node.pad;
      textNode = {
        type: 'text', id: nid(), name: node.text.slice(0, 40),
        x: Math.round(pl), y: Math.round(pt),
        width: Math.max(4, Math.round(node.w - pl - pr)),
        height: Math.max(4, Math.round(node.h - pt - pb)),
        content: node.text, textGrowth: 'fixed-width-height',
        fontFamily: 'PingFang SC', fontSize: Math.round(node.fontSize * 10) / 10,
        fontWeight: String(node.fontWeight), lineHeight: Math.round(node.lineHeight * 100) / 100,
        textAlign: node.align, textAlignVertical: node.valign, fill: node.textColor || '#0F172A'
      };
    }
    if (hasBox) {
      if (textNode) box.children = [textNode];
      children.push(box);
    } else if (textNode) {
      textNode.x = Math.round(node.x + textNode.x);
      textNode.y = Math.round(node.y + textNode.y);
      children.push(textNode);
    }
  }
  const frame = {
    type: 'frame', id: nid(), name: meta.name, context: meta.detail || '',
    x: 0, y: 0, width: tree.width, height: tree.height,
    fill: meta.canvas || '#EEF2F7', clip: true, layout: 'none',
    cornerRadius: meta.radius ?? 48,
    children
  };
  states.push({ frame, meta: { id: meta.id, name: meta.name, group: meta.group, nodes: children.length, width: tree.width, height: tree.height } });
  console.log(`  ${meta.group}  ${meta.name}  ${tree.width}×${tree.height}  ${children.length} layers`);
}

async function fingerprint(page) {
  return page.evaluate(() => {
    const shell = document.querySelector(window.__penRoot || '#phone-shell') || document.body;
    const text = (shell.innerText || '').replace(/\s+/g, ' ').slice(0, 900);
    const views = [...document.querySelectorAll('.view.on, .am-pane.on')].map((e) => e.id || e.getAttribute('data-page') || '').join(',');
    const overlays = ['modal-mask', 'sheet-mask', 'settings-drawer', 'sidebar', 'v22-dialogue-window', 'pg-admin-gate'].filter((id) => {
      const el = document.getElementById(id);
      if (!el) return false;
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && el.getBoundingClientRect().width > 8;
    }).join(',');
    return views + '|' + overlays + '|' + text;
  });
}

async function discover(page) {
  return page.evaluate((payload) => {
    const { reSrc, blockSrc } = payload;
    const re = new RegExp(reSrc);
    const block = new RegExp(blockSrc, 'i');
    const root = document.querySelector(window.__penRoot || '#phone-shell') || document.body;
    const out = [];
    const seen = new Set();
    for (const el of root.querySelectorAll('button,a,[role="button"],[role="tab"],[onclick]')) {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || el.getBoundingClientRect().width < 2) continue;
      const code = el.getAttribute('onclick') || '';
      const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || code).trim().replace(/\s+/g, ' ').slice(0, 40);
      if (block.test(label) || block.test(code)) continue;
      if (!re.test(code)) continue;
      if (seen.has(code)) continue;
      seen.add(code);
      out.push({ code, label });
    }
    return out.slice(0, 40);
  }, { reSrc: SAFE_FN.source, blockSrc: BLOCK.source });
}

async function runCode(page, code) {
  await page.evaluate((src) => {
    const fn = new Function(src);
    return fn();
  }, code);
}

const seenFp = new Set();
const seenCode = new Set();

async function accept(page, meta) {
  const fp = await fingerprint(page);
  if (seenFp.has(fp)) return false;
  seenFp.add(fp);
  if (limit > 0 && states.length >= limit) return false;
  await captureTree(page, meta);
  return true;
}

async function gotoRetry(page, url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      return;
    } catch (e) {
      last = e;
      console.log('  navigation retry', i + 1, String(e).split('\n')[0]);
      await page.waitForTimeout(1500);
    }
  }
  throw last;
}

async function phonePass(logged) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 980 },
    deviceScaleFactor: 1,
    locale: 'zh-CN'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => { window.__penRoot = '#phone-shell'; });
  console.log(logged ? '\nLogged-in phone screens' : '\nLogged-out phone screens');
  await gotoRetry(page, withUrl({ demo: '1' }));
  await page.waitForTimeout(1200);
  if (logged) {
    const ok = await page.evaluate(() => new Promise((resolve) => {
      try { acctTestQuick(); } catch (e) { resolve(false); return; }
      const t = setInterval(() => {
        try { if (typeof isLogged === 'function' && isLogged()) { clearInterval(t); resolve(true); } } catch (e) {}
      }, 200);
      setTimeout(() => { clearInterval(t); resolve(false); }, 8000);
    }));
    console.log('  demo login:', ok);
    await page.waitForTimeout(900);
  }
  const prefix = logged ? '登录后' : '未登录';
  await accept(page, { id: prefix + '-初始', name: `${prefix} / 初始首页`, group: prefix, detail: '打开线上 H5', radius: 48, canvas: '#0B1220' });
  const queue = [];
  for (const n of await discover(page)) queue.push({ code: n.code, label: n.label || n.code.slice(0, 24), depth: 1 });
  console.log(`  queued ${queue.length} entries from the first screen`);
  while (queue.length && (limit === 0 || states.length < limit)) {
    const item = queue.shift();
    if (seenCode.has(prefix + item.code)) continue;
    seenCode.add(prefix + item.code);
    try {
      await runCode(page, item.code);
      await page.waitForTimeout(550);
    } catch (e) {
      console.log('  action failed', item.code, String(e).slice(0, 140));
      continue;
    }
    const added = await accept(page, {
      id: prefix + '-' + item.label,
      name: `${prefix} / ${item.label}`,
      group: prefix,
      detail: item.code,
      radius: 48,
      canvas: '#0B1220'
    });
    if (added) {
      const scrolled = await page.evaluate(() => {
        const root = document.querySelector('#phone-shell');
        if (!root) return false;
        let best = null; let bestDelta = 120;
        for (const el of root.querySelectorAll('*')) {
          const s = getComputedStyle(el);
          if (s.overflowY !== 'auto' && s.overflowY !== 'scroll') continue;
          const delta = el.scrollHeight - el.clientHeight;
          if (delta > bestDelta) { best = el; bestDelta = delta; }
        }
        if (!best) return false;
        best.scrollTop = best.scrollHeight;
        best.setAttribute('data-pen-scrolled', '1');
        return true;
      });
      if (scrolled) {
        await page.waitForTimeout(250);
        await accept(page, {
          id: prefix + '-' + item.label + '-bottom',
          name: `${prefix} / ${item.label} / 下半屏`,
          group: prefix,
          detail: item.code + ' · scroll bottom',
          radius: 48,
          canvas: '#0B1220'
        });
        await page.evaluate(() => {
          const el = document.querySelector('[data-pen-scrolled]');
          if (el) { el.scrollTop = 0; el.removeAttribute('data-pen-scrolled'); }
        });
      }
    }
    if (!added) continue;
    if (item.depth >= 4) continue;
    const next = await discover(page);
    for (const n of next) {
      if (seenCode.has(prefix + n.code)) continue;
      queue.push({ code: n.code, label: n.label || n.code.slice(0, 24), depth: item.depth + 1 });
    }
    if (queue.length > 400) queue.length = 400;
  }
  await context.close();
}

async function adminPass() {
  if (limit > 0 && states.length >= limit) return;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => { window.__penRoot = 'body'; });
  console.log('\nAdmin console');
  await gotoRetry(page, withUrl({ admin: '1', demo: '1' }));
  await page.waitForTimeout(1000);
  await accept(page, { id: 'admin-gate', name: '运营后台 / 管理员登录', group: '运营后台', detail: '?admin=1', radius: 0, canvas: '#F3F5FA' });
  const ok = await page.evaluate(async () => {
    try {
      const j = await acctApi('/acct/login', 'POST', { phone: '123', pass: '123' });
      if (!j || !j.ok) return false;
      AS.token = j.token; AS.me = j.account; asSave();
      const g = document.getElementById('pg-admin-gate'); if (g) g.remove();
      openAdminInline();
      return true;
    } catch (e) { return false; }
  });
  console.log('  admin enter:', ok);
  await page.waitForTimeout(900);
  for (const [route, label] of ADMIN_ROUTES) {
    if (limit > 0 && states.length >= limit) break;
    try {
      await page.evaluate((r) => { conGo(r, true); }, route);
      await page.waitForTimeout(700);
    } catch (e) {
      console.log('  route failed', route, String(e).slice(0, 120));
      continue;
    }
    await page.evaluate(() => { window.__penRoot = '#admin-modal .am-panel, #admin-modal, body'; });
    // pick the first matching root that is visible
    await page.evaluate(() => {
      const list = ['#admin-modal .am-panel', '#admin-modal', 'body'];
      window.__penRoot = list.find((s) => {
        const el = document.querySelector(s);
        if (!el) return false;
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && r.width > 80 && r.height > 80;
      }) || 'body';
    });
    await accept(page, { id: 'admin-' + route, name: `运营后台 / ${label}`, group: '运营后台', detail: `conGo('${route}')`, radius: 0, canvas: '#F3F5FA' });
  }
  await context.close();
}

const PRIMARY = [
  ["tabGo('home')", '首页'],
  ["tabGo('study')", '学习'],
  ["tabGo('photo')", '拍照'],
  ["tabGo('friends')", '好友'],
  ["tabGo('profile')", '我的'],
  ["tabGo('memory')", '学习数据'],
  ["tabGo('plans')", '套餐'],
  ["plansPane('bill')", '账单'],
  ["tabGo('chat')", '会话'],
  ["openSettings()", '设置'],
  ["try{closeSettings()}catch(e){};try{closeSidebar()}catch(e){};openSidebar()", '历史会话'],
  ["closeSidebar();openInterpSite()", '同声传译']
];

async function primaryPass() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 980 }, deviceScaleFactor: 1, locale: 'zh-CN' });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => { window.__penRoot = '#phone-shell'; });
  await gotoRetry(page, withUrl({ demo: '1' }));
  await page.waitForTimeout(1000);
  const ok = await page.evaluate(() => new Promise((resolve) => {
    try { acctTestQuick(); } catch (e) { resolve(false); return; }
    const t = setInterval(() => { try { if (typeof isLogged === 'function' && isLogged()) { clearInterval(t); resolve(true); } } catch (e) {} }, 200);
    setTimeout(() => { clearInterval(t); resolve(false); }, 8000);
  }));
  console.log('  primary login:', ok);
  await page.waitForTimeout(700);
  for (const [code, label] of PRIMARY) {
    if (process.env.PEN_ONLY && label !== process.env.PEN_ONLY) continue;
    try {
      await runCode(page, code);
      await page.waitForTimeout(700);
    } catch (e) {
      console.log('  primary failed', label, String(e).split('\n')[0]);
      continue;
    }
    await accept(page, { id: '主页面-' + label, name: `主页面 / ${label}`, group: '主页面', detail: code, radius: 48, canvas: '#0B1220' });
  }
  await context.close();
}

try {
  if (argv.includes('--primary')) await primaryPass();
  else {
    await phonePass(false);
    await phonePass(true);
    await adminPass();
  }
} finally {
  await browser.close().catch(() => {});
  if (states.length) await writeDocument();
}

async function writeDocument() {

// Lay frames out on one canvas and write the document.
let x = 80, y = 160, rowH = 0;
const rowMax = 3600;
let lastGroup = '';
const children = [{
  type: 'text', id: nid(), name: '标题', x: 80, y: 48,
  content: '口语通 H5 全站原型', fontFamily: 'PingFang SC', fontSize: 40, fontWeight: '700',
  fill: '#0F172A', textGrowth: 'auto'
}];
const index = [];
for (const item of states) {
  if (item.meta.group !== lastGroup) {
    if (x !== 80) { y += rowH + 160; x = 80; rowH = 0; }
    children.push({
      type: 'text', id: nid(), name: item.meta.group, x, y, content: item.meta.group,
      fontFamily: 'PingFang SC', fontSize: 28, fontWeight: '700', fill: '#334155', textGrowth: 'auto'
    });
    y += 56;
    lastGroup = item.meta.group;
  }
  if (x > 80 && x + item.frame.width > rowMax) {
    x = 80; y += rowH + 120; rowH = 0;
  }
  item.frame.x = x; item.frame.y = y;
  children.push({
    type: 'text', id: nid(), name: '标注 ' + item.meta.name,
    x, y: y - 28, content: item.meta.name,
    fontFamily: 'PingFang SC', fontSize: 14, fontWeight: '600', fill: '#64748B', textGrowth: 'auto'
  });
  children.push(item.frame);
  index.push({ name: item.meta.name, group: item.meta.group, layers: item.meta.nodes, width: item.meta.width, height: item.meta.height });
  x += item.frame.width + 100;
  rowH = Math.max(rowH, item.frame.height);
}

let childrenOut = children;
if (argv.includes('--append')) {
  const prev = JSON.parse(await fs.readFile(outFile, 'utf8'));
  const shift = children.reduce((m, n) => Math.max(m, (n.y || 0) + (n.height || 0)), 0) + 180;
  for (const node of prev.children || []) {
    if (typeof node.y === 'number' && node.type !== 'text') node.y += 0;
  }
  const baseY = (prev.children || []).reduce((m, n) => Math.max(m, (n.y || 0) + (n.height || 40)), 80) + 160;
  for (const node of children) node.y = (node.y || 0) + baseY;
  childrenOut = [...(prev.children || []), ...children];
}
const doc = { version: '2.8', children: childrenOut };
await fs.writeFile(outFile, JSON.stringify(doc));
let screensDetail = index;
if (argv.includes('--append')) {
  const prevIndex = JSON.parse(await fs.readFile(indexFile, 'utf8').catch(() => '{"screensDetail":[]}'));
  screensDetail = [...(prevIndex.screensDetail || []), ...index];
}
await fs.writeFile(indexFile, JSON.stringify({ generatedAt: new Date().toISOString(), url: URL_BASE, screens: screensDetail.length, file: outFile, screensDetail }, null, 2));
const stat = await fs.stat(outFile);
console.log(`\nWrote ${outFile} (${Math.round(stat.size / 1024)} KB), ${screensDetail.length} screens`);
}
