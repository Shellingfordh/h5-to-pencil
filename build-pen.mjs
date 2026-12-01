#!/usr/bin/env node
/**
 * Capture a live web page as editable Pencil layers (.pen).
 * Layers come from visible boxes, computed paint, and text, not a full-page screenshot.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
function get(name, fallback) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback; }

if (argv.includes('--help') || argv.includes('-h') || !get('--url')) {
  console.log(`h5-to-pencil

Read a live page and write an editable Pencil .pen file.
打开一个网页，写成可编辑的 Pencil .pen 文件。

Usage:
  ./run.sh --url https://example.com
  ./run.sh --url https://example.com --root "#app" --viewport 390x844
  ./run.sh --url https://example.com --limit 4
  ./run.sh --url https://example.com --actions ./actions.json --append

Options:
  --url         Page to open. Required.
  --out         Output .pen. Default: artifacts/pencil/site.pen
  --root        CSS selector of the frame to capture. Default: body
  --viewport    WidthxHeight. Default: 1280x800
  --limit N     Max screens (0 = no limit). Default: 30
  --max-depth N How many clicks deep to follow. Default: 3
  --actions     JSON file of extra steps: [{ "code": "...", "label": "..." }]
  --append      Add this run under screens already in --out

The tool skips controls whose label looks destructive (delete, pay, submit, upload, logout).
Icon pixels are saved beside the .pen file. Open the .pen file in the Pencil app.
`);
  process.exit(argv.includes('--help') || argv.includes('-h') ? 0 : 1);
}

const URL_BASE = get('--url');
const limit = Number(get('--limit', '30'));
const maxDepth = Math.max(1, Number(get('--max-depth', '3')));
const rootSelector = get('--root', 'body');
const viewportSpec = get('--viewport', '1280x800');
const actionsFile = get('--actions', '');
const outFile = path.resolve(get('--out', 'artifacts/pencil/site.pen'));
const assetDir = path.join(path.dirname(outFile), 'assets');
const indexFile = path.join(path.dirname(outFile), 'state-index.json');
const BLOCK = /(delete|remove|logout|sign out|log out|pay|purchase|buy|checkout|submit|send|upload|reset|destroy|unsubscribe|password|密码|删除|移除|支付|付款|购买|提交|发送|上传|退出|注销)/i;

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
    const root = document.querySelector(window.__penRoot || 'body') || document.body;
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
        fontFamily: 'Inter', fontSize: Math.round(node.fontSize * 10) / 10,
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
  return page.evaluate((sel) => {
    const root = document.querySelector(sel) || document.body;
    const visible = (el) => {
      if (!el) return false;
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && el.getBoundingClientRect().width > 8;
    };
    const text = (root.innerText || '').replace(/\s+/g, ' ').slice(0, 900);
    const dialogs = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].filter(visible).map((el) => el.id || el.getAttribute('aria-label') || el.tagName).join(',');
    return location.pathname + location.hash + '|' + dialogs + '|' + text;
  }, rootSelector);
}

async function discover(page) {
  return page.evaluate((payload) => {
    const { sel, blockSrc } = payload;
    const block = new RegExp(blockSrc, 'i');
    const root = document.querySelector(sel) || document.body;
    const out = [];
    const seen = new Set();
    let n = 0;
    for (const el of root.querySelectorAll('button,a,[role="button"],[role="tab"]')) {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 48);
      const href = el.getAttribute('href') || '';
      const code = el.getAttribute('onclick') || '';
      if (block.test(label) || block.test(code) || block.test(href)) continue;
      if (el.tagName === 'A' && href && !href.startsWith('#') && !href.startsWith('/') && !href.startsWith(location.origin)) continue;
      if (el.tagName === 'A' && /^(mailto:|tel:|javascript:)/i.test(href)) continue;
      const key = (code || href || label) + '|' + Math.round(r.x) + ',' + Math.round(r.y);
      if (!label || seen.has(key)) continue;
      seen.add(key);
      const id = 'penact' + (++n);
      el.setAttribute('data-pen-act', id);
      out.push({ selector: '[data-pen-act="' + id + '"]', label });
    }
    return out.slice(0, 30);
  }, { sel: rootSelector, blockSrc: BLOCK.source });
}

async function runCode(page, code) {
  await page.evaluate((src) => {
    const fn = new Function(src);
    return fn();
  }, code);
}

const seenFp = new Set();
const seenKey = new Set();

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

function screenMeta(label, detail) {
  let host = 'page';
  try { host = new URL(URL_BASE).host; } catch {}
  return { id: label, name: label, group: host, detail, radius: 0, canvas: '#F4F6F8' };
}

async function crawl() {
  const [vw, vh] = viewportSpec.split('x').map((n) => Number(n));
  if (!vw || !vh) throw new Error('--viewport must look like 1280x800');
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript((sel) => { window.__penRoot = sel; }, rootSelector);
  console.log(`Opening ${URL_BASE}`);
  await gotoRetry(page, URL_BASE);
  await page.waitForTimeout(800);
  if (actionsFile) {
    const actions = JSON.parse(await fs.readFile(path.resolve(actionsFile), 'utf8'));
    for (const step of actions) {
      if (limit > 0 && states.length >= limit) break;
      try {
        await runCode(page, step.code);
        await page.waitForTimeout(500);
        await accept(page, screenMeta(step.label || 'action', step.code));
      } catch (e) {
        console.log('  action failed', step.label || step.code, String(e).split('\n')[0]);
      }
    }
  }
  await accept(page, screenMeta('Start', URL_BASE));
  const queue = [];
  for (const item of await discover(page)) queue.push({ ...item, depth: 1 });
  console.log(`  queued ${queue.length} controls`);
  while (queue.length && (limit === 0 || states.length < limit)) {
    const item = queue.shift();
    const key = item.selector + '|' + item.label;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    try {
      await page.locator(item.selector).first().click({ timeout: 4000 });
      await page.waitForTimeout(450);
    } catch (e) {
      console.log('  click failed', item.label, String(e).split('\n')[0]);
      continue;
    }
    const added = await accept(page, screenMeta(item.label, item.label));
    if (!added) continue;
    if (item.depth >= maxDepth) continue;
    for (const next of await discover(page)) {
      if (seenKey.has(next.selector + '|' + next.label)) continue;
      queue.push({ ...next, depth: item.depth + 1 });
    }
    if (queue.length > 300) queue.length = 300;
  }
  await context.close();
}

try {
  await crawl();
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
  content: 'H5 screens', fontFamily: 'Inter', fontSize: 40, fontWeight: '700',
  fill: '#0F172A', textGrowth: 'auto'
}];
const index = [];
for (const item of states) {
  if (item.meta.group !== lastGroup) {
    if (x !== 80) { y += rowH + 160; x = 80; rowH = 0; }
    children.push({
      type: 'text', id: nid(), name: item.meta.group, x, y, content: item.meta.group,
      fontFamily: 'Inter', fontSize: 28, fontWeight: '700', fill: '#334155', textGrowth: 'auto'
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
    fontFamily: 'Inter', fontSize: 14, fontWeight: '600', fill: '#64748B', textGrowth: 'auto'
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
