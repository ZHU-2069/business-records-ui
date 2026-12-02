// 业务记录推送接收 + 展示服务（纯 Node，无第三方依赖）
// 路由：
//   POST /push          —— CRM 业务记录推送接收端（multipart/form-data 或 x-www-form-urlencoded）
//   GET  /api/records   —— 记录列表 JSON（倒序，支持 ?q= 关键字过滤 & ?limit=n）
//   GET  /              —— 展示页面 index.html
//   GET  /healthz       —— 健康检查
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'records.json');
const MAX_RECORDS = 5000;

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({ records: [] }));

function loadRecords() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).records || [];
  } catch (e) {
    return [];
  }
}

function saveRecords(records) {
  fs.writeFileSync(DATA_FILE, JSON.stringify({ records }, null, 2));
}

let seq = Date.now();
function nextId() {
  seq += 1;
  return 'R' + seq.toString(36).toUpperCase();
}

// ---------- multipart/form-data 解析（仅文本字段；文件字段只记录元信息） ----------
function parseMultipart(bodyBuf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) return null;
  const boundary = '--' + (m[1] || m[2]).trim();
  const bBoundary = Buffer.from(boundary);
  const fields = {};
  let pos = bodyBuf.indexOf(bBoundary);
  while (pos !== -1) {
    const next = bodyBuf.indexOf(bBoundary, pos + bBoundary.length);
    if (next === -1) break;
    // 每段结构：boundary \r\n headers \r\n\r\n content \r\n
    const segment = bodyBuf.slice(pos + bBoundary.length, next);
    const headEnd = segment.indexOf('\r\n\r\n');
    if (headEnd !== -1) {
      const head = segment.slice(0, headEnd).toString('utf8');
      const content = segment.slice(headEnd + 4);
      const nameMatch = /name="([^"]*)"/i.exec(head);
      if (nameMatch) {
        const name = nameMatch[1];
        // 去掉结尾的 \r\n
        const value = content.slice(0, content.length - 2);
        const isFile = /filename="/i.test(head);
        if (isFile) {
          const fn = /filename="([^"]*)"/i.exec(head);
          fields[name] = '[文件] ' + (fn ? fn[1] : '') + ' (' + value.length + ' bytes)';
        } else {
          fields[name] = value.toString('utf8');
        }
      }
    }
    pos = next;
  }
  return fields;
}

function parseBody(req, raw) {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  if (ct.includes('multipart/form-data')) {
    return parseMultipart(raw, req.headers['content-type']);
  }
  if (ct.includes('application/x-www-form-urlencoded')) {
    const out = {};
    for (const [k, v] of new URLSearchParams(raw.toString('utf8'))) out[k] = v;
    return out;
  }
  // JSON 或纯文本兜底
  const text = raw.toString('utf8');
  try {
    const j = JSON.parse(text);
    return typeof j === 'object' && j !== null ? j : { content: text };
  } catch (e) {
    return { content: text };
  }
}

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    });
    return res.end();
  }

  // 推送接收端
  if (req.method === 'POST' && (route === '/push' || route === '/api/push')) {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      chunks.push(c);
      size += c.length;
      if (size > 10 * 1024 * 1024) req.destroy(); // 上限 10MB
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks);
        const fields = parseBody(req, raw) || {};
        const record = {
          id: nextId(),
          receivedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
          fields,
        };
        const records = loadRecords();
        records.unshift(record);
        if (records.length > MAX_RECORDS) records.length = MAX_RECORDS;
        saveRecords(records);
        console.log('[push] 已接收记录', record.id, JSON.stringify(fields).slice(0, 300));
        send(res, 200, 'success');
      } catch (e) {
        console.error('[push] 解析失败', e);
        send(res, 200, 'fail: ' + e.message);
      }
    });
    return;
  }

  // 记录列表
  if (req.method === 'GET' && (route === '/api/records' || route === '/records')) {
    let records = loadRecords();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    if (q) {
      records = records.filter((r) =>
        JSON.stringify(r.fields).toLowerCase().includes(q) || String(r.id).toLowerCase().includes(q));
    }
    const limit = Math.min(Number(url.searchParams.get('limit') || 200), 1000);
    send(res, 200, JSON.stringify({ total: records.length, records: records.slice(0, limit) }), 'application/json; charset=utf-8');
    return;
  }

  // 展示页面
  if (req.method === 'GET' && (route === '/' || route === '/index.html')) {
    try {
      const html = fs.readFileSync(path.join(__dirname, 'index.html'));
      send(res, 200, html, 'text/html; charset=utf-8');
    } catch (e) {
      send(res, 404, 'index.html missing');
    }
    return;
  }

  if (route === '/healthz') {
    return send(res, 200, 'ok');
  }

  send(res, 404, 'not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('业务记录推送服务已启动，端口', PORT);
});
