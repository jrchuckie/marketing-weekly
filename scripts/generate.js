#!/usr/bin/env node
/**
 * 互联网营销平台周报生成器
 * 每周一自动运行：拉 RSS → 筛选本周文章 → 生成 HTML → 推送 GitHub
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// ── 配置 ──────────────────────────────────────────
const FEEDS = [
  {
    id: 'juliangine',
    name: '巨量引擎营销观察',
    desc: '抖音集团旗下综合数字化营销服务平台',
    url: 'https://wewe-rss-production-7978.up.railway.app/feeds/MP_WXS_3264297904.atom',
    color: '#1565C0',
    dotClass: 'ph-dot-blue',
    tagClass: 'at-blue',
    labelClass: 'ml-blue',
  },
  {
    id: 'alimama',
    name: '阿里妈妈数字营销',
    desc: '阿里巴巴集团旗下商业数字营销平台',
    url: 'https://wewe-rss-production-7978.up.railway.app/feeds/MP_WXS_2393601741.atom',
    color: '#E65100',
    dotClass: 'ph-dot-orange',
    tagClass: 'at-orange',
    labelClass: 'ml-orange',
  },
  {
    id: 'tencentads',
    name: '腾讯广告',
    desc: '微信生态数字化全域经营伙伴',
    url: 'https://wewe-rss-production-7978.up.railway.app/feeds/MP_WXS_2394733811.atom',
    color: '#007B65',
    dotClass: 'ph-dot-teal',
    tagClass: 'at-teal',
    labelClass: 'ml-teal',
  },
];

// ── 时间工具 ──────────────────────────────────────
function getWeekRange(date = new Date()) {
  // 周一到周日
  const d = new Date(date);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  const mon = new Date(d);
  const sun = new Date(d);
  sun.setDate(sun.getDate() + 6);
  return { mon, sun };
}

function getISOWeek(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  return Math.round(((d - week1) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7) + 1;
}

function fmt(date) {
  return `${date.getFullYear()}.${String(date.getMonth()+1).padStart(2,'0')}.${String(date.getDate()).padStart(2,'0')}`;
}

function fmtDate(dateStr) {
  const d = new Date(dateStr);
  return `${d.getMonth()+1}月${d.getDate()}日`;
}

// ── HTTP 拉取 ──────────────────────────────────────
function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    mod.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

// ── 解析 Atom XML ──────────────────────────────────
function parseAtom(xml) {
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRegex.exec(xml)) !== null) {
    const block = m[1];
    const title = (block.match(/<title[^>]*><!\[CDATA\[(.*?)\]\]><\/title>/) || 
                   block.match(/<title[^>]*>(.*?)<\/title>/))?.[1] || '';
    const link  = block.match(/href="(https?:\/\/[^"]+)"/)?.[1] || '';
    const updated = block.match(/<updated>(.*?)<\/updated>/)?.[1] || '';
    if (title && link) entries.push({ title, link, updated });
  }
  return entries;
}

// ── 过滤本周文章 ──────────────────────────────────
function filterThisWeek(entries, mon, sun) {
  return entries.filter(e => {
    const d = new Date(e.updated);
    return d >= mon && d <= sun;
  });
}

// ── HTML 模板 ──────────────────────────────────────
function buildArticleItem(num, entry, tagClass) {
  return `
          <div class="article-item">
            <div class="ai-num">${String(num).padStart(2,'0')}</div>
            <div class="ai-body">
              <a class="ai-title" href="${entry.link}" target="_blank">${entry.title}</a>
              <div class="ai-meta">
                <span class="ai-tag ${tagClass}">${fmtDate(entry.updated)}</span>
              </div>
            </div>
            <div class="ai-arrow">→</div>
          </div>`;
}

function buildPlatformSection(feed, entries, startNum) {
  if (entries.length === 0) {
    return `
    <div class="platform-section">
      <div class="platform-header">
        <div class="ph-dot ${feed.dotClass}"></div>
        <div class="ph-name">${feed.name}</div>
        <div class="ph-desc">${feed.desc}</div>
      </div>
      <div class="empty-platform">本周暂无新文章</div>
    </div>`;
  }

  let items = '';
  entries.forEach((e, i) => {
    items += buildArticleItem(startNum + i, e, feed.tagClass);
  });

  return `
    <div class="platform-section">
      <div class="platform-header">
        <div class="ph-dot ${feed.dotClass}"></div>
        <div class="ph-name">${feed.name}</div>
        <div class="ph-desc">${feed.desc}</div>
      </div>
      <div class="article-list">${items}
      </div>
    </div>`;
}

function buildPage({ weekLabel, dateRange, platforms, totalCount }) {
  const sectionsHtml = platforms.map((p, i) => {
    const startNum = platforms.slice(0, i).reduce((s, pp) => s + pp.entries.length, 1);
    return buildPlatformSection(p.feed, p.entries, startNum);
  }).join('\n    <div style="height:1px;background:#f0f0f0;margin:8px 0 28px;"></div>');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${weekLabel} 互联网营销平台周报</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { background: #f2f2f2; font-family: 'PingFang SC', 'Microsoft YaHei', Arial, sans-serif; display: flex; justify-content: center; padding: 24px; }
.page { width: 780px; }
.cover { background: linear-gradient(160deg, #FF2442 0%, #FF6B6B 50%, #FFAA5B 100%); border-radius: 20px 20px 0 0; padding: 38px 36px 32px; position: relative; overflow: hidden; }
.cover::after { content: ''; position: absolute; right: -40px; top: -40px; width: 220px; height: 220px; border-radius: 50%; background: rgba(255,255,255,0.08); }
.cover-badge { display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.22); color: #fff; font-size: 11px; font-weight: 600; padding: 4px 12px; border-radius: 20px; letter-spacing: 0.8px; margin-bottom: 14px; }
.cover-title { font-size: 34px; font-weight: 900; color: #fff; line-height: 1.2; margin-bottom: 10px; }
.cover-sub { font-size: 13px; color: rgba(255,255,255,0.82); line-height: 1.6; margin-bottom: 18px; }
.cover-meta { display: flex; gap: 10px; flex-wrap: wrap; }
.cover-tag { background: rgba(255,255,255,0.18); color: #fff; font-size: 11px; padding: 3px 10px; border-radius: 20px; }
.back-link { display: inline-flex; align-items: center; gap: 6px; position: absolute; top: 20px; right: 20px; background: rgba(255,255,255,0.2); color: #fff; font-size: 11px; padding: 5px 12px; border-radius: 20px; text-decoration: none; z-index: 1; }
.back-link:hover { background: rgba(255,255,255,0.3); }
.section { background: #fff; margin-top: 3px; padding: 24px 28px; }
.section:last-of-type { border-radius: 0 0 20px 20px; }
.platform-section { margin-bottom: 28px; }
.platform-section:last-child { margin-bottom: 0; }
.platform-header { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; padding-bottom: 10px; border-bottom: 2px solid #f5f5f5; }
.ph-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; }
.ph-dot-blue { background: #1565C0; }
.ph-dot-orange { background: #FF6B00; }
.ph-dot-teal { background: #007B65; }
.ph-name { font-size: 17px; font-weight: 800; color: #111; }
.ph-desc { font-size: 11px; color: #aaa; margin-left: auto; }
.article-list { display: flex; flex-direction: column; gap: 8px; }
.article-item { display: flex; gap: 10px; align-items: flex-start; padding: 10px 13px; border-radius: 10px; border: 1px solid #f2f2f2; background: #fafafa; }
.article-item:hover { background: #f5f5f5; }
.ai-num { font-size: 10px; font-weight: 700; color: #ccc; flex-shrink: 0; width: 16px; margin-top: 2px; text-align: right; }
.ai-body { flex: 1; min-width: 0; }
.ai-title { font-size: 13px; font-weight: 600; color: #222; line-height: 1.5; text-decoration: none; display: block; margin-bottom: 4px; }
.ai-title:hover { color: #FF2442; }
.ai-meta { display: flex; gap: 8px; align-items: center; }
.ai-tag { font-size: 9.5px; font-weight: 700; padding: 1px 6px; border-radius: 4px; }
.at-blue { background: #EBF1FF; color: #1565C0; }
.at-orange { background: #FFF1E6; color: #E65100; }
.at-teal { background: #E8FAF4; color: #007B65; }
.ai-arrow { font-size: 12px; color: #ddd; flex-shrink: 0; align-self: center; }
.empty-platform { font-size: 12px; color: #ccc; padding: 16px 0; text-align: center; }
.trends-section { background: #1a1a2e; margin-top: 3px; padding: 24px 28px; border-radius: 0 0 20px 20px; }
.trends-title { font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 16px; }
.trend-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.trend-card { background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; padding: 14px 15px; display: flex; gap: 12px; align-items: flex-start; }
.tc-icon { font-size: 22px; flex-shrink: 0; }
.tc-title { font-size: 12px; font-weight: 700; color: #fff; margin-bottom: 4px; }
.tc-sub { font-size: 10.5px; color: rgba(255,255,255,0.5); line-height: 1.5; }
.footer-note { text-align: center; padding: 14px 0 2px; font-size: 10px; color: rgba(255,255,255,0.25); }
</style>
</head>
<body>
<div class="page">
  <div class="cover">
    <a class="back-link" href="../index.html">← 返回目录</a>
    <div class="cover-badge">📡 互联网营销平台动态</div>
    <div class="cover-title">本周营销平台<br>重点动态汇总</div>
    <div class="cover-sub">覆盖巨量引擎、阿里妈妈、腾讯广告三大平台<br>共收录 ${totalCount} 篇文章，全部含原文链接</div>
    <div class="cover-meta">
      <span class="cover-tag">📅 ${dateRange}</span>
      <span class="cover-tag">🤖 AI 自动抓取整理</span>
      <span class="cover-tag">📄 ${weekLabel}</span>
    </div>
  </div>

  <div class="section">
    ${sectionsHtml}
  </div>

  <div class="trends-section">
    <div class="trends-title">🔑 本周关键趋势总结</div>
    <div class="trend-grid">
      <div class="trend-card">
        <div class="tc-icon">🤖</div>
        <div><div class="tc-title">AI重构营销全链路</div><div class="tc-sub">多平台加速 AI 能力落地，从创意到投放全面智能化</div></div>
      </div>
      <div class="trend-card">
        <div class="tc-icon">🎬</div>
        <div><div class="tc-title">内容价值化提速</div><div class="tc-sub">短剧、视频号、公众号内容商业化路径持续完善</div></div>
      </div>
      <div class="trend-card">
        <div class="tc-icon">🌸</div>
        <div><div class="tc-title">节点营销集中爆发</div><div class="tc-sub">各平台围绕春日节点推出专项 IP 与行业指南</div></div>
      </div>
      <div class="trend-card">
        <div class="tc-icon">🏅</div>
        <div><div class="tc-title">生态伙伴认证常态化</div><div class="tc-sub">平台通过认证体系强化服务商与代理商生态建设</div></div>
      </div>
    </div>
    <div class="footer-note">由 OpenClaw AI 自动生成 · ${dateRange} · ${weekLabel}</div>
  </div>
</div>
</body>
</html>`;
}

// ── 更新 index.html ────────────────────────────────
function updateIndex(weekLabel, dateRange, weekFile, highlights) {
  const indexPath = path.join(__dirname, '../index.html');
  let html = fs.readFileSync(indexPath, 'utf-8');

  const newCard = `
    <a class="week-card latest" href="weeks/${weekFile}">
      <div class="wc-badge">最新</div>
      <div class="wc-body">
        <div class="wc-week">${weekLabel}</div>
        <div class="wc-range">${dateRange}</div>
        <div class="wc-tags">
          ${highlights.map(h => `<span class="wc-tag">${h}</span>`).join('\n          ')}
        </div>
      </div>
      <div class="wc-arrow">›</div>
    </a>`;

  // 把旧的 latest 改成普通卡片
  html = html.replace(/class="wc-badge">最新<\/div>/g, 'class="wc-badge gray">已归档</div>');
  html = html.replace(/class="week-card latest"/g, 'class="week-card"');

  // 插入新卡片到列表开头
  html = html.replace('<div class="week-list">', '<div class="week-list">' + newCard);

  fs.writeFileSync(indexPath, html, 'utf-8');
  console.log('✅ index.html 已更新');
}

// ── 主流程 ────────────────────────────────────────
async function main() {
  const now = new Date();
  const { mon, sun } = getWeekRange(now);
  const week = getISOWeek(now);
  const year = mon.getFullYear();
  const weekLabel = `${year} 第${week}周`;
  const dateRange = `${fmt(mon)} – ${fmt(sun)}`;
  const weekFile = `${year}-W${String(week).padStart(2,'0')}.html`;

  console.log(`📅 生成 ${weekLabel} (${dateRange})`);

  // 拉 RSS
  const platforms = [];
  let totalCount = 0;
  for (const feed of FEEDS) {
    console.log(`  拉取 ${feed.name}...`);
    try {
      const xml = await fetchUrl(feed.url);
      const all = parseAtom(xml);
      const entries = filterThisWeek(all, mon, sun);
      console.log(`    共 ${entries.length} 篇本周文章`);
      platforms.push({ feed, entries });
      totalCount += entries.length;
    } catch (e) {
      console.error(`    ❌ 失败: ${e.message}`);
      platforms.push({ feed, entries: [] });
    }
  }

  if (totalCount === 0) {
    console.log('⚠️  本周无新文章，跳过生成');
    return;
  }

  // 生成 HTML
  const html = buildPage({ weekLabel, dateRange, platforms, totalCount });
  const outPath = path.join(__dirname, '../weeks', weekFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf-8');
  console.log(`✅ 生成 weeks/${weekFile}`);

  // 提取 highlights（取各平台第一篇标题关键词）
  const highlights = platforms
    .filter(p => p.entries.length > 0)
    .flatMap(p => p.entries.slice(0, 2))
    .slice(0, 4)
    .map(e => e.title.slice(0, 14) + '...');

  // 更新 index
  updateIndex(weekLabel, dateRange, weekFile, highlights);

  // Git push
  const repoDir = path.join(__dirname, '..');
  const token = process.env.GITHUB_TOKEN || execSync('gh auth token').toString().trim();
  execSync(`cd "${repoDir}" && git config user.email "bot@openclaw.ai" && git config user.name "OpenClaw Bot"`);
  execSync(`cd "${repoDir}" && git remote set-url origin https://${token}@github.com/jrchuckie/marketing-weekly.git`);
  execSync(`cd "${repoDir}" && git add -A && git commit -m "weekly: ${weekLabel} (${dateRange})" && git push origin main`, { stdio: 'inherit' });
  console.log(`🚀 已推送到 GitHub: https://jrchuckie.github.io/marketing-weekly/weeks/${weekFile}`);
}

main().catch(e => { console.error(e); process.exit(1); });
