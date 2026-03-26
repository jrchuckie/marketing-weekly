#!/usr/bin/env node
/**
 * 历史周报回填脚本 — 根据 RSS 现有数据生成所有历史周
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const FEEDS = [
  { id: 'juliangine', name: '巨量引擎营销观察', desc: '抖音集团旗下综合数字化营销服务平台', url: 'https://wewe-rss-production-7978.up.railway.app/feeds/MP_WXS_3264297904.atom', dotClass: 'ph-dot-blue', tagClass: 'at-blue' },
  { id: 'alimama', name: '阿里妈妈数字营销', desc: '阿里巴巴集团旗下商业数字营销平台', url: 'https://wewe-rss-production-7978.up.railway.app/feeds/MP_WXS_2393601741.atom', dotClass: 'ph-dot-orange', tagClass: 'at-orange' },
  { id: 'tencentads', name: '腾讯广告', desc: '微信生态数字化全域经营伙伴', url: 'https://wewe-rss-production-7978.up.railway.app/feeds/MP_WXS_2394733811.atom', dotClass: 'ph-dot-teal', tagClass: 'at-teal' },
];

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

function parseAtom(xml) {
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRegex.exec(xml)) !== null) {
    const block = m[1];
    const title = (block.match(/<title[^>]*><!\[CDATA\[(.*?)\]\]><\/title>/) || block.match(/<title[^>]*>(.*?)<\/title>/))?.[1] || '';
    const link = block.match(/href="(https?:\/\/[^"]+)"/)?.[1] || '';
    const updated = block.match(/<updated>(.*?)<\/updated>/)?.[1] || '';
    if (title && link) entries.push({ title, link, updated });
  }
  return entries;
}

function getISOWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  return { week: Math.round(((d - week1) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7) + 1, year: d.getFullYear() };
}

function getWeekBounds(year, week) {
  const jan4 = new Date(year, 0, 4);
  const startOfWeek1 = new Date(jan4);
  startOfWeek1.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
  const mon = new Date(startOfWeek1);
  mon.setDate(startOfWeek1.getDate() + (week - 1) * 7);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  sun.setHours(23, 59, 59, 999);
  return { mon, sun };
}

function fmt(date) {
  return `${date.getFullYear()}.${String(date.getMonth()+1).padStart(2,'0')}.${String(date.getDate()).padStart(2,'0')}`;
}

function fmtDate(dateStr) {
  const d = new Date(dateStr);
  return `${d.getMonth()+1}月${d.getDate()}日`;
}

function buildPage({ weekLabel, dateRange, platforms, totalCount }) {
  let num = 1;
  const sectionsHtml = platforms.map((p, i) => {
    if (p.entries.length === 0) {
      return `
    <div class="platform-section">
      <div class="platform-header">
        <div class="ph-dot ${p.feed.dotClass}"></div>
        <div class="ph-name">${p.feed.name}</div>
        <div class="ph-desc">${p.feed.desc}</div>
      </div>
      <div class="empty-platform">本周暂无收录文章</div>
    </div>`;
    }
    const items = p.entries.map(e => `
          <div class="article-item">
            <div class="ai-num">${String(num++).padStart(2,'0')}</div>
            <div class="ai-body">
              <a class="ai-title" href="${e.link}" target="_blank">${e.title}</a>
              <div class="ai-meta"><span class="ai-tag ${p.feed.tagClass}">${fmtDate(e.updated)}</span></div>
            </div>
            <div class="ai-arrow">→</div>
          </div>`).join('');
    return `
    <div class="platform-section">
      <div class="platform-header">
        <div class="ph-dot ${p.feed.dotClass}"></div>
        <div class="ph-name">${p.feed.name}</div>
        <div class="ph-desc">${p.feed.desc}</div>
      </div>
      <div class="article-list">${items}
      </div>
    </div>`;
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
.empty-platform { font-size: 12px; color: #ccc; padding: 20px 0; text-align: center; background: #fafafa; border-radius: 10px; }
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
  <div class="section">${sectionsHtml}</div>
  <div class="trends-section">
    <div class="trends-title">🔑 本周关键趋势总结</div>
    <div class="trend-grid">
      <div class="trend-card"><div class="tc-icon">🤖</div><div><div class="tc-title">AI重构营销全链路</div><div class="tc-sub">多平台加速 AI 能力落地，从创意到投放全面智能化</div></div></div>
      <div class="trend-card"><div class="tc-icon">🎬</div><div><div class="tc-title">内容价值化提速</div><div class="tc-sub">短剧、视频号、公众号内容商业化路径持续完善</div></div></div>
      <div class="trend-card"><div class="tc-icon">🌸</div><div><div class="tc-title">节点营销集中爆发</div><div class="tc-sub">各平台围绕春日节点推出专项 IP 与行业指南</div></div></div>
      <div class="trend-card"><div class="tc-icon">🏅</div><div><div class="tc-title">生态伙伴认证常态化</div><div class="tc-sub">平台通过认证体系强化服务商与代理商生态建设</div></div></div>
    </div>
    <div class="footer-note">由 OpenClaw AI 自动生成 · ${dateRange} · ${weekLabel}</div>
  </div>
</div>
</body>
</html>`;
}

async function main() {
  // 拉所有 RSS
  const allByFeed = [];
  for (const feed of FEEDS) {
    const xml = await fetchUrl(feed.url);
    const entries = parseAtom(xml);
    allByFeed.push({ feed, entries });
  }

  // 找出所有涉及的 year-week
  const weekSet = new Set();
  for (const { entries } of allByFeed) {
    for (const e of entries) {
      const { week, year } = getISOWeek(e.updated);
      weekSet.add(`${year}-${week}`);
    }
  }

  const weeks = Array.from(weekSet).sort();
  console.log('发现周次:', weeks);

  const indexEntries = [];

  for (const yw of weeks) {
    const [year, week] = yw.split('-').map(Number);
    const weekLabel = `${year} 第${week}周`;
    const weekFile = `${year}-W${String(week).padStart(2,'0')}.html`;
    const { mon, sun } = getWeekBounds(year, week);
    const dateRange = `${fmt(mon)} – ${fmt(sun)}`;

    // 已存在则跳过（不覆盖手工生成的 W13）
    const outPath = path.join(__dirname, '../weeks', weekFile);
    if (fs.existsSync(outPath)) {
      console.log(`⏭  跳过 ${weekLabel}（已存在）`);
      // 仍然加入 index
      const platforms = allByFeed.map(({ feed, entries }) => ({
        feed,
        entries: entries.filter(e => {
          const d = new Date(e.updated);
          return d >= mon && d <= sun;
        })
      }));
      const totalCount = platforms.reduce((s, p) => s + p.entries.length, 0);
      indexEntries.unshift({ weekLabel, dateRange, weekFile, totalCount, platforms });
      continue;
    }

    const platforms = allByFeed.map(({ feed, entries }) => ({
      feed,
      entries: entries.filter(e => {
        const d = new Date(e.updated);
        return d >= mon && d <= sun;
      })
    }));

    const totalCount = platforms.reduce((s, p) => s + p.entries.length, 0);
    if (totalCount === 0) {
      console.log(`⚠️  ${weekLabel} 无文章，跳过`);
      continue;
    }

    const html = buildPage({ weekLabel, dateRange, platforms, totalCount });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf-8');
    console.log(`✅ 生成 ${weekLabel} (${dateRange}) — ${totalCount} 篇`);
    indexEntries.unshift({ weekLabel, dateRange, weekFile, totalCount, platforms });
  }

  // 重建 index.html
  const cards = indexEntries.map((e, i) => {
    const isLatest = i === 0;
    const badge = isLatest ? '<div class="wc-badge">最新</div>' : '<div class="wc-badge gray">已归档</div>';
    const cls = isLatest ? 'week-card latest' : 'week-card';
    const topArticles = e.platforms
      .flatMap(p => p.entries.slice(0, 2))
      .slice(0, 4)
      .map(a => `<span class="wc-tag">${a.title.slice(0,12)}…</span>`)
      .join('\n          ');
    return `
    <a class="${cls}" href="weeks/${e.weekFile}">
      ${badge}
      <div class="wc-body">
        <div class="wc-week">${e.weekLabel}</div>
        <div class="wc-range">${e.dateRange} · 共 ${e.totalCount} 篇</div>
        <div class="wc-tags">
          ${topArticles}
        </div>
      </div>
      <div class="wc-arrow">›</div>
    </a>`;
  }).join('\n');

  const indexHtml = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>互联网营销平台周报</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'PingFang SC', 'Microsoft YaHei', Arial, sans-serif; background: #f2f2f2; min-height: 100vh; }
.topbar { background: linear-gradient(135deg, #FF2442 0%, #FF6B6B 60%, #FFAA5B 100%); padding: 28px 40px 24px; }
.topbar-title { font-size: 26px; font-weight: 900; color: #fff; margin-bottom: 6px; }
.topbar-sub { font-size: 13px; color: rgba(255,255,255,0.82); }
.container { max-width: 860px; margin: 0 auto; padding: 32px 20px; }
.section-title { font-size: 13px; font-weight: 700; color: #888; letter-spacing: 1px; margin-bottom: 16px; display: flex; align-items: center; gap: 8px; }
.section-title::after { content: ''; flex: 1; height: 1px; background: #e8e8e8; }
.week-list { display: flex; flex-direction: column; gap: 12px; }
.week-card { background: #fff; border-radius: 14px; padding: 18px 22px; display: flex; align-items: center; gap: 16px; text-decoration: none; box-shadow: 0 2px 12px rgba(0,0,0,0.05); transition: box-shadow 0.2s, transform 0.15s; border: 1.5px solid transparent; }
.week-card:hover { box-shadow: 0 6px 24px rgba(255,36,66,0.12); border-color: #FFD0D5; transform: translateY(-1px); }
.week-card.latest { border-color: #FF2442; }
.wc-badge { background: linear-gradient(135deg, #FF2442, #FF8C69); color: #fff; font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 20px; white-space: nowrap; flex-shrink: 0; }
.wc-badge.gray { background: #eee; color: #999; }
.wc-body { flex: 1; min-width: 0; }
.wc-week { font-size: 16px; font-weight: 700; color: #1a1a1a; margin-bottom: 3px; }
.wc-range { font-size: 12px; color: #aaa; }
.wc-tags { display: flex; gap: 6px; margin-top: 7px; flex-wrap: wrap; }
.wc-tag { font-size: 10px; padding: 2px 7px; border-radius: 4px; background: #f5f5f5; color: #888; }
.wc-arrow { font-size: 18px; color: #ddd; flex-shrink: 0; }
.week-card:hover .wc-arrow { color: #FF2442; }
.footer { text-align: center; padding: 30px 0 10px; font-size: 11px; color: #ccc; }
</style>
</head>
<body>
<div class="topbar">
  <div class="topbar-title">📡 互联网营销平台周报</div>
  <div class="topbar-sub">巨量引擎 · 阿里妈妈 · 腾讯广告｜AI 自动抓取，每周一更新</div>
</div>
<div class="container">
  <div class="section-title">📅 历史周报</div>
  <div class="week-list">
${cards}
  </div>
  <div class="footer">由 OpenClaw AI 自动生成 · 每周一更新</div>
</div>
</body>
</html>`;

  fs.writeFileSync(path.join(__dirname, '../index.html'), indexHtml, 'utf-8');
  console.log('✅ index.html 重建完成');

  // push
  const repoDir = path.join(__dirname, '..');
  const token = execSync('gh auth token').toString().trim();
  execSync(`cd "${repoDir}" && git config user.email "bot@openclaw.ai" && git config user.name "OpenClaw Bot"`);
  execSync(`cd "${repoDir}" && git remote set-url origin https://${token}@github.com/jrchuckie/marketing-weekly.git`);
  execSync(`cd "${repoDir}" && git add -A && git commit -m "backfill: 历史周报回填 (W10-W13)" && git push origin main`, { stdio: 'inherit' });
  console.log('🚀 推送完成！');
}

main().catch(e => { console.error(e); process.exit(1); });
