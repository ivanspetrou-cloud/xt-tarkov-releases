// Зеркало данных tarkov.dev для оверлея XT (05.12.2026): если json.tarkov.dev недоступен (сбой или блокировка Cloudflare
// у провайдера), программа берёт последнюю копию отсюда. Раз в 3 часа (.github/workflows/data-mirror.yml) качает те же
// файлы, что программа, сжимает gzip и кладёт в ветку data одним коммитом (история не копится): <режим>/<файл>.json.gz
// и index.json {t, files: {"<режим>/<файл>": {lm, size}}} - lm = Last-Modified у tarkov.dev, чтобы программа показывала
// настоящее время данных. Файл, который не скачался или выглядит сломанным, остаётся прежним (берётся из ветки data).
// node mirror/mirror.mjs <папка>
import fs from 'fs'; import path from 'path'; import zlib from 'zlib';
const OUT = process.argv[2] || 'out', SRC = 'https://json.tarkov.dev/';
const PREV = 'https://raw.githubusercontent.com/' + (process.env.GITHUB_REPOSITORY || 'ivanspetrou-cloud/xt-tarkov-releases') + '/data/';
const MODES = ['regular', 'pve', 'pvp-season'], FILES = ['items', 'items_ru', 'items_en', 'traders', 'traders_ru', 'barters', 'crafts', 'maps'];
// проверка «не сломан ли ответ»: у items тысячи предметов, у словарей тысячи строк, у торговцев - торговцы
const n = x => Array.isArray(x) ? x.length : x && typeof x === 'object' ? Object.keys(x).length : 0;
const ok = (f, d) => d && typeof d === 'object' && (
  f === 'items' ? n(d.items) > 1000 :
  f === 'items_ru' || f === 'items_en' ? n(d) > 1000 :
  f === 'traders' || f === 'traders_ru' ? n(d) > 3 :
  f === 'barters' || f === 'crafts' ? n(d) > 50 :
  f === 'maps' ? n(d.maps) > 5 : false);
// карты: программе из них нужны только отчёты о Гунах и id / normalizedName карт (полный файл - 9 МБ)
const slim = (f, d) => f !== 'maps' ? d : {maps: Object.fromEntries(Object.entries(d.maps || {}).map(([k, m]) => [k, {id: m.id, normalizedName: m.normalizedName}])), goonReports: d.goonReports || []};
let prevIdx = {files: {}};
try { const r = await fetch(PREV + 'index.json', {signal: AbortSignal.timeout(30000)}); if (r.ok) prevIdx = await r.json(); } catch {}
const idx = {t: new Date().toISOString(), src: SRC, files: {}};
let fresh = 0, kept = 0, miss = 0;
for (const m of MODES) for (const f of FILES){
  const key = m + '/' + f, out = path.join(OUT, m, f + '.json.gz');
  fs.mkdirSync(path.dirname(out), {recursive: true});
  try {
    const r = await fetch(SRC + key, {signal: AbortSignal.timeout(120000), headers: {'User-Agent': 'xt-tarkov-overlay-mirror'}});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!ok(f, j.data)) throw new Error('похоже на сломанный ответ');
    const gz = zlib.gzipSync(JSON.stringify({data: slim(f, j.data)}), {level: 9});
    fs.writeFileSync(out, gz);
    idx.files[key] = {lm: r.headers.get('last-modified') || '', size: gz.length};
    fresh++;
  } catch (e){
    console.log(key, 'не скачался:', e.message);
    try {
      const r = await fetch(PREV + key + '.json.gz', {signal: AbortSignal.timeout(60000)});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
      idx.files[key] = prevIdx.files[key] || {lm: '', size: fs.statSync(out).size};
      kept++;
    } catch { miss++; }
  }
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(idx));
fs.writeFileSync(path.join(OUT, 'README.md'), 'Зеркало данных json.tarkov.dev для XT Tarkov Overlay (сжато gzip). Обновляется задачей data-mirror.\n');
console.log(`свежих ${fresh}, прежних ${kept}, нет ${miss}`);
if (!fresh) process.exit(1); // tarkov.dev недоступен целиком - коммит не делаем, ветка остаётся как была
