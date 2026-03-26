#!/usr/bin/env node
/**
 * 互联网营销平台周报生成器 v2
 * 每周一自动运行：拉 RSS → 分类 → Key Highlights → 生成 HTML → 推送 GitHub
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

// ── 文章分类规则 ──────────────────────────────────
const CATEGORIES = [
  {
    id: 'product',
    label: '产品&IP上新',
    icon: '🚀',
    color: '#6C3AE0',
    bg: '#F3EEFF',
    keywords: ['发布', '上线', '推出', '升级', '焕新', '新功能', '新版本', 'IP', '春日', '节点', '大赛', '峰会', '大会', '发布会', '活动', '赛事'],
  },
  {
    id: 'guide',
    label: '行业营销指南',
    icon: '📖',
    color: '#0070C0',
    bg: '#EBF5FF',
    keywords: ['指南', '攻略', '方法论', '策略', '如何', '怎么', '洞察', '趋势', '分析', '报告', '白皮书', '研究'],
  },
  {
    id: 'case',
    label: '客户案例',
    icon: '🏆',
    color: '#C47A00',
    bg: '#FFF8E6',
    keywords: ['案例', '实战', '如何做', '品牌', '×', 'x', '联名', '合作', '拆解', '复盘', '增长', 'GMV', '爆款'],
  },
  {
    id: 'ecosystem',
    label: '渠道&生态',
    icon: '🤝',
    color: '#007B65',
    bg: '#E8FAF4',
    keywords: ['认证', '服务商', '代理', '生态', '伙伴', '合作', '渠道', 'MCN', '星级', '资质', '合规', '私享会', '峰会'],
  },
  {
    id: 'incentive',
    label: '激励&政策',
    icon: '🎁',
    color: '#C0392B',
    bg: '#FDECEA',
    keywords: ['激励', '补贴', '奖励', '政策', '福利', '扶持', '返点', '流量包', '红包', '权益', '专项'],
  },
];

function classifyArticle(title) {
  for (const cat of CATEGORIES) {
    if (cat.keywords.some(kw => title.includes(kw))) {
      return cat;
    }
  }
  // 默认归到行业营销指南
  return CATEGORIES[1];
}

// ── 时间工具 ──────────────────────────────────────
function getWeekRange(date = new Date()) {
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
    mod.get(url, { timeout: 15000 }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    }).on('error', reject).on('timeout', () => reject(new Error('timeout')));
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

function filterThisWeek(entries, mon, sun) {
  return entries.filter(e => {
    const d = new Date(e.updated);
    return d >= mon && d <= new Date(sun.getTime() + 86400000);
  });
}

// ── HTML 构建 ──────────────────────────────────────
function buildPage({ weekLabel, dateRange, platforms, totalCount, allArticles }) {

  // Key Highlights：每个平台最新1篇，最多3篇
  const highlights = platforms
    .filter(p => p.entries.length > 0)
    .map(p => ({ entry: p.entries[0], feed: p.feed }))
    .slice(0, 3);

  // 按分类汇总所有文章
  const catMap = {};
  for (const cat of CATEGORIES) catMap[cat.id] = { cat, articles: [] };
  for (const { entry, feed } of allArticles) {
    const cat = classifyArticle(entry.title);
    catMap[cat.id].articles.push({ entry, feed });
  }
  const activeCats = CATEGORIES.filter(c => catMap[c.id].articles.length > 0);

  // ── Key Highlights HTML
  const highlightsHtml = highlights.map(({ entry, feed }) => `
        <a class="hl-card" href="${entry.link}" target="_blank">
          <div class="hl-platform" style="color:${feed.color}">${feed.name}</div>
          <div class="hl-title">${entry.title}</div>
          <div class="hl-meta">${fmtDate(entry.updated)} · 点击阅读原文 →</div>
        </a>`).join('');

  // ── 分类区块 HTML
  const catSectionsHtml = activeCats.map(cat => {
    const items = catMap[cat.id].articles.map(({ entry, feed }, i) => `
            <a class="art-item" href="${entry.link}" target="_blank">
              <div class="art-num" style="color:${cat.color}">${String(i+1).padStart(2,'0')}</div>
              <div class="art-body">
                <div class="art-title">${entry.title}</div>
                <div class="art-meta">
                  <span class="art-platform" style="color:${feed.color};background:${feed.color}18">${feed.name}</span>
                  <span class="art-date">${fmtDate(entry.updated)}</span>
                </div>
              </div>
              <div class="art-arrow">→</div>
            </a>`).join('');

    return `
      <div class="cat-section">
        <div class="cat-header" style="border-left-color:${cat.color}">
          <span class="cat-icon">${cat.icon}</span>
          <span class="cat-label" style="color:${cat.color}">${cat.label}</span>
          <span class="cat-count">${catMap[cat.id].articles.length} 篇</span>
        </div>
        <div class="art-list">${items}
        </div>
      </div>`;
  }).join('\n');

  // ── 平台汇总
  const platformSummaryHtml = platforms.map(p => `
        <div class="ps-item">
          <div class="ps-dot" style="background:${p.feed.color}"></div>
          <div class="ps-name">${p.feed.name}</div>
          <div class="ps-count">${p.entries.length} 篇</div>
        </div>`).join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${weekLabel} 互联网营销平台周报</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { background: #f0f0f0; font-family: 'PingFang SC', 'Microsoft YaHei', Arial, sans-serif; display: flex; justify-content: center; padding: 24px 16px; }
.page { width: 800px; }

/* ── 封面 */
.cover { background: linear-gradient(150deg, #FF2442 0%, #FF6B35 60%, #FFAA5B 100%); border-radius: 20px 20px 0 0; padding: 40px 36px 32px; position: relative; overflow: hidden; }
.cover::before { content: ''; position: absolute; right: -60px; top: -60px; width: 280px; height: 280px; border-radius: 50%; background: rgba(255,255,255,0.07); }
.cover::after { content: ''; position: absolute; right: 60px; bottom: -40px; width: 160px; height: 160px; border-radius: 50%; background: rgba(255,255,255,0.05); }
.back-link { position: absolute; top: 20px; right: 20px; background: rgba(255,255,255,0.2); color: #fff; font-size: 11px; padding: 5px 13px; border-radius: 20px; text-decoration: none; z-index: 1; }
.cover-badge { display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.22); color: #fff; font-size: 11px; font-weight: 600; padding: 4px 12px; border-radius: 20px; letter-spacing: 0.8px; margin-bottom: 14px; }
.cover-title { font-size: 36px; font-weight: 900; color: #fff; line-height: 1.2; margin-bottom: 10px; }
.cover-sub { font-size: 13px; color: rgba(255,255,255,0.82); margin-bottom: 20px; line-height: 1.6; }
.cover-meta { display: flex; gap: 8px; flex-wrap: wrap; }
.cover-tag { background: rgba(255,255,255,0.18); color: #fff; font-size: 11px; padding: 3px 10px; border-radius: 20px; }

/* ── 平台汇总条 */
.platform-bar { background: #fff; padding: 14px 28px; display: flex; gap: 24px; align-items: center; border-top: 3px solid #FF2442; }
.pb-label { font-size: 11px; color: #aaa; font-weight: 600; letter-spacing: 0.5px; flex-shrink: 0; }
.ps-item { display: flex; align-items: center; gap: 6px; }
.ps-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.ps-name { font-size: 12px; color: #444; font-weight: 600; }
.ps-count { font-size: 11px; color: #aaa; margin-left: 2px; }

/* ── Key Highlights */
.section { background: #fff; margin-top: 3px; padding: 24px 28px; }
.section-title { font-size: 13px; font-weight: 800; color: #111; letter-spacing: 0.3px; margin-bottom: 14px; display: flex; align-items: center; gap: 8px; }
.section-title::after { content: ''; flex: 1; height: 1px; background: #f0f0f0; }
.hl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
.hl-card { background: #fafafa; border: 1px solid #eee; border-radius: 12px; padding: 14px 16px; text-decoration: none; display: block; transition: box-shadow 0.15s; }
.hl-card:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.08); border-color: #ddd; }
.hl-platform { font-size: 10.5px; font-weight: 700; margin-bottom: 6px; letter-spacing: 0.3px; }
.hl-title { font-size: 13px; font-weight: 600; color: #222; line-height: 1.5; margin-bottom: 8px; }
.hl-meta { font-size: 10.5px; color: #bbb; }

/* ── 分类区块 */
.cat-section { margin-bottom: 24px; }
.cat-section:last-child { margin-bottom: 0; }
.cat-header { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; padding-left: 10px; border-left: 3px solid; }
.cat-icon { font-size: 14px; }
.cat-label { font-size: 13px; font-weight: 800; }
.cat-count { font-size: 10px; color: #bbb; margin-left: auto; background: #f5f5f5; padding: 2px 8px; border-radius: 10px; }
.art-list { display: flex; flex-direction: column; gap: 6px; }
.art-item { display: flex; gap: 10px; align-items: flex-start; padding: 10px 13px; border-radius: 10px; border: 1px solid #f2f2f2; background: #fafafa; text-decoration: none; }
.art-item:hover { background: #f5f5f5; border-color: #e8e8e8; }
.art-num { font-size: 10px; font-weight: 700; flex-shrink: 0; width: 18px; margin-top: 2px; text-align: right; }
.art-body { flex: 1; min-width: 0; }
.art-title { font-size: 13px; font-weight: 600; color: #222; line-height: 1.5; margin-bottom: 5px; }
.art-meta { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.art-platform { font-size: 9.5px; font-weight: 700; padding: 1px 7px; border-radius: 4px; }
.art-date { font-size: 10px; color: #bbb; }
.art-arrow { font-size: 12px; color: #ddd; flex-shrink: 0; align-self: center; }

/* ── 趋势总结 */
.trends-section { background: #1a1a2e; margin-top: 3px; padding: 24px 28px; border-radius: 0 0 20px 20px; }
.trends-title { font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 16px; }
.trend-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.trend-card { background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 14px 15px; display: flex; gap: 12px; }
.tc-icon { font-size: 20px; flex-shrink: 0; }
.tc-title { font-size: 12px; font-weight: 700; color: #fff; margin-bottom: 4px; }
.tc-sub { font-size: 10.5px; color: rgba(255,255,255,0.45); line-height: 1.5; }
.footer-note { text-align: center; padding: 14px 0 2px; font-size: 10px; color: rgba(255,255,255,0.2); }
</style>
</head>
<body>
<div class="page">

  <!-- 封面 -->
  <div class="cover">
    <a class="back-link" href="../index.html">← 返回目录</a>
    <div class="cover-badge">📡 互联网营销平台动态</div>
    <div class="cover-title">本周营销平台<br>重点动态汇总</div>
    <div class="cover-sub">覆盖巨量引擎、阿里妈妈、腾讯广告三大平台<br>共收录 ${totalCount} 篇文章，按主题分类，全部含原文链接</div>
    <div class="cover-meta">
      <span class="cover-tag">📅 ${dateRange}</span>
      <span class="cover-tag">🤖 AI 自动抓取整理</span>
      <span class="cover-tag">📄 ${weekLabel}</span>
    </div>
  </div>

  <!-- 平台汇总条 -->
  <div class="platform-bar">
    <div class="pb-label">本周来源</div>
    ${platformSummaryHtml}
  </div>

  <!-- Key Highlights -->
  <div class="section">
    <div class="section-title">⭐ Key Highlights</div>
    <div class="hl-grid">
      ${highlightsHtml}
    </div>
  </div>

  <!-- 分类文章 -->
  <div class="section" style="margin-top:3px;">
    <div class="section-title">📂 按主题分类</div>
    ${catSectionsHtml}
  </div>

  <!-- 趋势总结 -->
  <div class="trends-section">
    <div class="trends-title">🔑 本周关键趋势</div>
    <div class="trend-grid">
      <div class="trend-card"><div class="tc-icon">🤖</div><div><div class="tc-title">AI 重构营销全链路</div><div class="tc-sub">多平台加速 AI 能力落地，从创意到投放全面智能化</div></div></div>
      <div class="trend-card"><div class="tc-icon">🎬</div><div><div class="tc-title">内容价值化提速</div><div class="tc-sub">短剧、视频号、公众号内容商业化路径持续完善</div></div></div>
      <div class="trend-card"><div class="tc-icon">🌸</div><div><div class="tc-title">节点营销集中爆发</div><div class="tc-sub">各平台围绕季节节点推出专项 IP 与行业指南</div></div></div>
      <div class="trend-card"><div class="tc-icon">🏅</div><div><div class="tc-title">生态认证常态化</div><div class="tc-sub">平台强化服务商认证体系，推动渠道生态建设</div></div></div>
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
  html = html.replace(/class="wc-badge">最新<\/div>/g, 'class="wc-badge gray">已归档</div>');
  html = html.replace(/class="week-card latest"/g, 'class="week-card"');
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

  const platforms = [];
  const allArticles = [];
  let totalCount = 0;

  for (const feed of FEEDS) {
    console.log(`  拉取 ${feed.name}...`);
    try {
      const xml = await fetchUrl(feed.url);
      const all = parseAtom(xml);
      const entries = filterThisWeek(all, mon, sun);
      console.log(`    共 ${entries.length} 篇本周文章`);
      platforms.push({ feed, entries });
      entries.forEach(entry => allArticles.push({ entry, feed }));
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

  const html = buildPage({ weekLabel, dateRange, platforms, totalCount, allArticles });
  const outDir = path.join(__dirname, '../weeks');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, weekFile);

  // 覆盖或新建
  fs.writeFileSync(outPath, html, 'utf-8');
  console.log(`✅ 生成 weeks/${weekFile}`);

  const highlights = platforms
    .filter(p => p.entries.length > 0)
    .flatMap(p => p.entries.slice(0, 2))
    .slice(0, 4)
    .map(e => e.title.slice(0, 12) + '...');

  updateIndex(weekLabel, dateRange, weekFile, highlights);

  // Git push
  const repoDir = path.join(__dirname, '..');
  try {
    const token = execSync('gh auth token 2>/dev/null || echo ""').toString().trim();
    if (token) {
      execSync(`cd "${repoDir}" && git config user.email "bot@openclaw.ai" && git config user.name "OpenClaw Bot"`);
      execSync(`cd "${repoDir}" && git remote set-url origin https://${token}@github.com/jrchuckie/marketing-weekly.git`);
    }
    execSync(`cd "${repoDir}" && git add -A && git commit -m "weekly: ${weekLabel} (${dateRange})" && git push origin main`, { stdio: 'inherit' });
    console.log(`🚀 已推送到 GitHub: https://jrchuckie.github.io/marketing-weekly/weeks/${weekFile}`);
  } catch(e) {
    console.error('⚠️  Git push 失败:', e.message);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
