// Independent headless Edge/CDP reader for public Xiaohongshu pages.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const EDGE = process.env.XHS_EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
export class XhsAccessError extends Error {}
function httpJson(port, urlPath, method = 'GET', timeout = 2500) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, timeout }, res => {
      let b = ''; res.on('data', d => b += d); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('HTTP ' + res.statusCode + ' non-JSON response')); } });
    });
    req.on('timeout', () => req.destroy(new Error('local HTTP timeout'))); req.on('error', reject); req.end();
  });
}
function pageSnapshot() {
  const clean = s => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\r/g, '').trim();
  const num = t => { const x = clean(t).replace(/,/g, ''); if (!x || x === '赞' || x === '回复') return 0; return /^\d+$/.test(x) ? Number(x) : x; };
  const noteMap = window.__INITIAL_STATE__ && window.__INITIAL_STATE__.note && window.__INITIAL_STATE__.note.noteDetailMap;
  const rawNote = noteMap ? Object.values(noteMap).map(x => x && x.note).find(n => n && n.noteId) : null;
  let note = null;
  if (rawNote) {
    note = {
      noteId: rawNote.noteId, title: clean(rawNote.title), desc: clean(rawNote.desc), type: rawNote.type,
      time: rawNote.time, lastUpdateTime: rawNote.lastUpdateTime, ipLocation: rawNote.ipLocation || null,
      user: { userId: rawNote.user && rawNote.user.userId, nickname: rawNote.user && rawNote.user.nickname },
      interactInfo: rawNote.interactInfo || {},
      tagList: (rawNote.tagList || []).map(t => t.name).filter(Boolean),
      images: (rawNote.imageList || []).map(im => {
        const info = (im.infoList || []).find(x => x.imageScene === 'WB_DFT') || (im.infoList || [])[0] || {};
        return { width: im.width, height: im.height, livePhoto: !!im.livePhoto, url: im.urlDefault || info.url || im.urlPre || im.url || '' };
      }).filter(x => x.url),
      video: null
    };
    const v = rawNote.video || {};
    if (v.media || v.capa) {
      const streams = [];
      const all = (v.media && v.media.stream) || {};
      for (const [group, arr] of Object.entries(all)) { if (Array.isArray(arr)) for (const s of arr) { if (s && s.masterUrl) streams.push({ group, format: s.format || '', videoCodec: s.videoCodec || group, audioCodec: s.audioCodec || '', width: s.width || 0, height: s.height || 0, size: s.size || 0, duration: s.duration || s.videoDuration || 0, quality: s.qualityType || '', url: s.masterUrl, backupUrls: Array.isArray(s.backupUrls) ? s.backupUrls : [] }); } }
      note.video = { duration: v.duration || (v.capa && v.capa.duration) || null, streams };
    }
  }
  const txt = el => clean(el && el.innerText);
  function extractComment(el, sub) {
    if (!el) return null;
    const inner = el.querySelector(':scope > .comment-inner-container') || el;
    const right = inner.querySelector(':scope > .right') || inner;
    const nameEl = right.querySelector(':scope > .author-wrapper .author .name');
    const author = clean(nameEl && nameEl.textContent);
    const isAuthor = !!(right.querySelector(':scope > .author-wrapper .xhs-tag-author'));
    const content = right.querySelector(':scope > .content');
    let text = txt(content);
    const imgEls = content ? Array.from(content.querySelectorAll('img')).filter(im => !im.classList.contains('note-content-emoji')) : [];
    if (!text && imgEls.length) text = '[图片/表情留言，未作图像识别]';
    const dateEl = right.querySelector(':scope > .info .date');
    let time = '', location = '';
    if (dateEl) {
      const loc = dateEl.querySelector('.location'); location = txt(loc);
      time = clean(Array.from(dateEl.children).filter(c => !c.classList.contains('location')).map(c => txt(c)).join(' '));
      if (!time) { time = txt(dateEl); if (location && time.endsWith(location)) time = time.slice(0, -location.length).trim(); }
    }
    return { id: clean(el.id).replace(/^comment-/, ''), author: author || '（未显示昵称）', isAuthor, text, time, location, likes: num(right.querySelector('.interactions .like .count') && txt(right.querySelector('.interactions .like .count'))) || 0, replyCount: num(right.querySelector('.interactions .reply .count') && txt(right.querySelector('.interactions .reply .count'))) || 0, isReply: !!sub, hasCommentImage: imgEls.length > 0 };
  }
  const cc = document.querySelector('.comments-container');
  const parents = cc ? Array.from(cc.querySelectorAll('.parent-comment')).map((p, i) => {
    const main = extractComment(p.querySelector(':scope > .comment-item'), false); if (!main) return null;
    main.floor = i + 1;
    main.replies = Array.from(p.querySelectorAll(':scope > .reply-container .comment-item-sub')).map(r => extractComment(r, true)).filter(Boolean);
    return main;
  }).filter(Boolean) : [];
  const topCount = parents.length, replyCount = parents.reduce((a, p) => a + p.replies.length, 0);
  const cText = txt(cc), bodyText = document.body ? document.body.innerText : '';
  const advMatch = cText.match(/共\s*([0-9,]+)\s*条评论/);
  let advertised = advMatch ? Number(advMatch[1].replace(/,/g, '')) : null;
  if (advertised == null && rawNote && rawNote.interactInfo) { const n = Number(String(rawNote.interactInfo.commentCount || '').replace(/,/g, '')); if (Number.isFinite(n)) advertised = n; }
  const buttons = cc ? Array.from(cc.querySelectorAll('.show-more')).filter(b => b.offsetParent !== null && /展开|条回复|更多回复/.test(txt(b))) : [];
  return {
    href: location.href, title: document.title, ready: document.readyState, hasNote: !!document.querySelector('.note-container'), titleText: txt(document.querySelector('#detail-title')), descText: document.querySelector('#detail-desc') ? clean(document.querySelector('#detail-desc').innerText) : '', note,
    comments: { present: !!cc, advertised, total: topCount + replyCount, topCount, replyCount, parents, showMore: buttons.map(txt), endMarker: /-\s*THE END\s*-/i.test(cText), loginWallText: /登录查看全部评论\s*内容|登录后查看全部评论/.test(cText), noComments: /暂无评论|还没有评论|快来评论吧/.test(cText), notFoundText: /当前笔记暂时无法浏览|你访问的页面不见了|页面不见了/.test(bodyText), verifyText: /安全验证|请完成验证|滑块验证|扫码验证|手机号登录/.test(bodyText) }
  };
}
function clickShowMore() { const cc = document.querySelector('.comments-container'); if (!cc) return 0; const bs = Array.from(cc.querySelectorAll('.show-more')).filter(b => b.offsetParent !== null && /展开|条回复|更多回复/.test((b.innerText || '').trim())); bs.forEach(b => b.click()); return bs.length; }
function scrollComments() { let moved = false; const cands = [document.querySelector('.note-scroller'), document.querySelector('.comments-container'), document.querySelector('.comments-el'), document.scrollingElement]; for (const el of cands) { if (!el) continue; try { const before = el.scrollTop; el.scrollTop = el.scrollHeight; if (el.scrollTop !== before) moved = true; } catch (e) {} } try { window.scrollTo(0, document.body.scrollHeight); } catch (e) {} return moved; }
function moreButtonRect() { const cc = document.querySelector('.comments-container'); if (!cc) return null; const b = Array.from(cc.querySelectorAll('.show-more')).find(x => x.offsetParent !== null && /展开|条回复|更多回复/.test((x.innerText || '').trim())); if (!b) return null; b.scrollIntoView({ block: 'center', inline: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: (b.innerText || '').trim() }; }
async function connectWs(url) {
  const ws = new WebSocket(url);
  await Promise.race([new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); }), sleep(6000).then(() => { throw new Error('CDP WebSocket open timeout'); })]);
  let seq = 0; const pending = new Map(); const commentResponses = [];
  ws.addEventListener('message', ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer); m.error ? p.reject(new Error(JSON.stringify(m.error).slice(0, 300))) : p.resolve(m.result); return; }
    if (m.method === 'Network.responseReceived') {
      const u = m.params.response.url;
      if (/\/api\/sns\/web\/v2\/comment\/page/.test(u)) { commentResponses.push({ requestId: m.params.requestId, status: m.params.response.status }); if (process.env.XHS_DEBUG) console.error('[xhs-net]', m.params.response.status, u.split('?')[0].slice(-60)); }
    } else if (process.env.XHS_DEBUG && m.method === 'Network.loadingFailed' && m.params.errorText && /ERR_CONNECTION_REFUSED|ERR_FAILED/.test(m.params.errorText)) { console.error('[xhs-net-fail]', m.params.errorText.slice(0, 60)); }
  });
  const send = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) reject(new Error('CDP timeout: ' + method)); }, timeoutMs); pending.set(id, { resolve, reject, timer }); try { ws.send(JSON.stringify({ id, method, params })); } catch (e) { clearTimeout(timer); pending.delete(id); reject(e); } });
  async function responseSummary() { const out = []; for (const item of commentResponses.slice(-6)) { try { const r = await send('Network.getResponseBody', { requestId: item.requestId }, 5000); const txt = r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body; const j = JSON.parse(txt); const d = j.data || {}; out.push({ status: item.status, success: j.success, code: j.code, msg: String(j.msg || '').slice(0, 80), comments: (d.comments || []).length, hasMore: d.has_more, subCount: (d.comments || []).reduce((n, x) => n + ((x.sub_comments || []).length), 0), subTotal: (d.comments || []).reduce((n, x) => n + (x.sub_comment_count || 0), 0) }); } catch (e) { out.push({ err: String(e.message || e).slice(0, 100) }); } } return out; }
  return { ws, send, responseSummary };
}
export async function readNotePage(url, { onProgress = () => {}, maxCommentsRounds = 10 } = {}) {
  if (!fs.existsSync(EDGE)) throw new XhsAccessError('找不到本机 Microsoft Edge，无法读取需要渲染的页面。');
  const base = path.join(ROOT, 'state', 'browser-runs'); await fsp.mkdir(base, { recursive: true });
  const profile = await fsp.mkdtemp(path.join(base, 'run-'));
  let child = null, client = null, stderrTail = '';
  try {
    const headed = process.env.XHS_HEADED === '1'; const args = ['--user-data-dir=' + profile, ...(headed ? ['--window-position=-32000,-32000'] : ['--headless=new']), '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--remote-allow-origins=*', '--no-sandbox', '--mute-audio', '--window-size=1440,1100', 'about:blank'];
    child = spawn(EDGE, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    child.stderr.on('data', d => { stderrTail = (stderrTail + d.toString()).slice(-4000); });
    const portFile = path.join(profile, 'DevToolsActivePort'); let tries = 0; while (!fs.existsSync(portFile) && tries++ < 100) await sleep(150);
    if (!fs.existsSync(portFile)) throw new Error('浏览器没有写出调试端口，无法开始读取。');
    const port = Number(fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0]); let version = null, lastErr = null;
    for (let k = 0; k < 30 && !version; k++) { try { version = await httpJson(port, '/json/version'); } catch (e) { lastErr = e; await sleep(350); } }
    if (!version) throw new Error('浏览器调试端口未就绪：' + String(lastErr && lastErr.message || lastErr));
    const target = await httpJson(port, '/json/new?about:blank', 'PUT', 8000); client = await connectWs(target.webSocketDebuggerUrl);
    const send = client.send; const evaluate = async fn => { const r = await send('Runtime.evaluate', { expression: '(' + fn.toString() + ')()', returnByValue: true, awaitPromise: true }, 20000); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text || '页面脚本异常').slice(0, 300)); return r.result && r.result.value; };
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
    await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0', acceptLanguage: 'zh-CN,zh;q=0.9' });
    onProgress('browser', '正在用本机浏览器打开小红书笔记');
    const nav = await send('Page.navigate', { url }, 20000); if (nav && nav.errorText) throw new XhsAccessError('浏览器无法打开该链接：' + nav.errorText);
    let snap = null, ready = false;
    for (let i = 0; i < 70; i++) {
      await sleep(500);
      try { snap = await evaluate(pageSnapshot); } catch (e) { continue; }
      if (!snap) continue;
      if (snap.href.includes('/404') || snap.comments.notFoundText || /页面不见了|你访问的页面不见了/.test(snap.title)) throw new XhsAccessError('小红书返回笔记暂不可浏览或页面不存在；链接可能失效、缺少有效分享令牌或笔记受限。请从 App 分享面板重新复制完整链接。');
      if (snap.hasNote && snap.titleText) { ready = true; break; }
    }
    if (!ready) throw new XhsAccessError('等待小红书笔记正文超时；可能需要登录、验证，或链接不是公开笔记。');
    onProgress('comments', '已读取正文，正在加载并展开评论区');
    await sleep(3500);
    let lastSig = '', stable = 0;
    for (let round = 0; round < maxCommentsRounds; round++) {
      snap = await evaluate(pageSnapshot); const cm = snap.comments; const adv = cm.advertised;
      if (cm.total > 0 && cm.showMore.length === 0 && (adv == null || cm.total >= adv)) break;
      if (cm.total === 0 && (cm.noComments || cm.endMarker) && round >= 2) break;
      let clicked = 0;
      if (headed) { try { clicked = await evaluate(clickShowMore); } catch (e) {} if (clicked) await sleep(1200); } else {
      for (let k = 0; k < 1; k++) { let rect = null; try { rect = await evaluate(moreButtonRect); } catch (e) {} if (!rect || typeof rect.x !== 'number') break; await sleep(160); for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 }, 5000); clicked++; await sleep(650); } }
      if (process.env.XHS_DEBUG) console.error('[xhs-debug]', 'round', round, 'before', JSON.stringify({ total: cm.total, showMore: cm.showMore }), 'clicked', clicked);
      if (clicked) await sleep(1800); else await sleep(900);
      try { await evaluate(scrollComments); } catch (e) {}
      await sleep(800);
      try { snap = await evaluate(pageSnapshot); } catch (e) { continue; }
      const c2 = snap.comments; const sig = c2.total + '|' + c2.showMore.join(','); if (sig === lastSig) stable++; else stable = 0; lastSig = sig; if (process.env.XHS_DEBUG) console.error('[xhs-debug]', 'after', JSON.stringify({ total: c2.total, showMore: c2.showMore, stable }));
      if (stable >= 1) break;
    }
    snap = await evaluate(pageSnapshot); snap.browser = { engine: 'Microsoft Edge headless (CDP)', version: version.Browser || '' }; snap.comments.collectedAt = new Date().toISOString(); return snap;
  } catch (e) {
    if (e instanceof XhsAccessError) throw e;
    const tail = stderrTail.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter(l => /DevTools listening|ERROR:/.test(l)).slice(-2).join(' ').slice(0, 240);
    throw new XhsAccessError('浏览器读取页面失败：' + String(e && e.message || e).slice(0, 240) + (tail ? '（' + tail + '）' : ''));
  } finally {
    try { client && client.ws.close(); } catch (e) {}
    try { if (child && child.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) {}
    await sleep(350); for (let k = 0; k < 4; k++) { try { await fsp.rm(profile, { recursive: true, force: true }); break; } catch (e) { await sleep(350); } }
  }
}
