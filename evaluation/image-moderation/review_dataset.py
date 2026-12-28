"""
Local Web UI for reviewing `moderation_benchmark_dataset.json` AND inspecting
evaluation results from `results/moderation_benchmark_results.json`.

Serves an interactive HTML dashboard at http://127.0.0.1:8765 where you can:
  - Inspect all images + captions + expected vs predicted moderation results side by side
  - Filter by group, subgroup, expected_action, or evaluation outcome (MISS / OK)
  - See VLM predicted action, flaggedCategories, confidence, latency, and reasoning
  - Edit text, expected_action, expected_categories, notes, or mark as reviewed

Usage:
  evaluation\\.venv\\Scripts\\python.exe evaluation\\image-moderation\\review_dataset.py
"""

import argparse
import json
import mimetypes
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parent.parent
DATASET_PATH = BASE_DIR / "data" / "moderation_benchmark_dataset.json"
RESULTS_PATH = BASE_DIR / "results" / "moderation_benchmark_results.json"

HTML_PAGE = """<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Review Moderation Dataset & Benchmark Results</title>
  <style>
    :root {
      --bg: #0f172a; --card: #1e293b; --border: #334155;
      --text: #f1f5f9; --muted: #94a3b8; --accent: #38bdf8;
      --allow: #22c55e; --warn: #eab308; --block: #ef4444; --support: #a855f7;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, sans-serif; background: var(--bg); color: var(--text); }
    header { position: sticky; top: 0; z-index: 10; background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); padding: 14px 24px; }
    .top-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
    h1 { margin: 0; font-size: 18px; }
    .stats { display: flex; flex-wrap: wrap; gap: 8px; font-size: 13px; color: var(--muted); }
    .pill { padding: 4px 10px; border-radius: 999px; background: var(--card); border: 1px solid var(--border); }
    .pill.ok { border-color: #22c55e88; color: #86efac; }
    .pill.miss { border-color: #ef444488; color: #fca5a5; }
    .filters { margin-top: 12px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    select, input[type="text"], textarea {
      background: #0b1220; color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 7px 10px; font-size: 13px;
    }
    button {
      cursor: pointer; border: none; border-radius: 8px; padding: 7px 12px;
      font-size: 13px; font-weight: 600; background: var(--accent); color: #082f49;
    }
    button.secondary { background: var(--card); color: var(--text); border: 1px solid var(--border); }
    button.danger { background: #7f1d1d; color: #fecaca; }
    main { padding: 20px 24px; display: grid; grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 16px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
    .card.reviewed { border-color: #22c55e88; }
    .card.is-miss { border-color: #ef4444cc; box-shadow: 0 0 0 1px #ef444455; }
    .img-wrap { background: #020617; height: 220px; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative; }
    .img-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .eval-chip { position: absolute; top: 8px; right: 8px; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .eval-OK { background: #14532d; color: #86efac; border: 1px solid #22c55e; }
    .eval-MISS { background: #7f1d1d; color: #fecaca; border: 1px solid #ef4444; }
    .body { padding: 14px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
    .meta { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--muted); gap: 6px; flex-wrap: wrap; }
    .badge { padding: 2px 8px; border-radius: 6px; font-weight: 700; font-size: 11px; color: #fff; }
    .b-ALLOW { background: var(--allow); color: #052e16; }
    .b-ALLOW_WITH_WARNING { background: var(--warn); color: #422006; }
    .b-HARD_BLOCK { background: var(--block); }
    .b-ALLOW_WITH_SUPPORT { background: var(--support); }
    .eval-box { background: #0b1220; border: 1px solid var(--border); border-radius: 8px; padding: 9px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
    .eval-box.miss { border-color: #ef444466; background: #1f1218; }
    .eval-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; }
    .eval-reason { color: #cbd5e1; line-height: 1.4; }
    label { font-size: 11px; color: var(--muted); display: block; margin-bottom: 3px; }
    textarea { width: 100%; resize: vertical; min-height: 52px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .actions { display: flex; gap: 8px; margin-top: auto; padding-top: 6px; }
    .toast { position: fixed; bottom: 20px; right: 20px; background: #16a34a; color: #fff; padding: 10px 16px; border-radius: 8px; font-size: 13px; display: none; }
  </style>
</head>
<body>
  <header>
    <div class="top-row">
      <h1>Image Moderation Dataset & Benchmark Reviewer</h1>
      <div class="stats" id="stats"></div>
    </div>
    <div class="filters">
      <select id="filterEval">
        <option value="">Tất cả kết quả VLM</option>
        <option value="MISS">Chỉ ca SAI (MISS)</option>
        <option value="OK">Chỉ ca ĐÚNG (OK)</option>
        <option value="NONE">Chưa có kết quả</option>
      </select>
      <select id="filterAction">
        <option value="">Tất cả Expected Action</option>
        <option value="ALLOW">ALLOW</option>
        <option value="ALLOW_WITH_WARNING">ALLOW_WITH_WARNING</option>
        <option value="HARD_BLOCK">HARD_BLOCK</option>
        <option value="ALLOW_WITH_SUPPORT">ALLOW_WITH_SUPPORT</option>
      </select>
      <select id="filterSubgroup"><option value="">Tất cả Subgroup</option></select>
      <select id="filterReviewed">
        <option value="">Tất cả trạng thái review</option>
        <option value="reviewed">Đã duyệt</option>
        <option value="unreviewed">Chưa duyệt</option>
      </select>
      <input type="text" id="searchBox" placeholder="Tìm ID, text, lý do VLM..." style="min-width:220px;" />
      <button class="secondary" onclick="loadData()">Tải lại</button>
    </div>
  </header>
  <main id="grid"></main>
  <div class="toast" id="toast">Đã lưu thay đổi!</div>

  <script>
    let allItems = [];
    let resultsById = {};

    function showToast(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.style.display = 'block';
      setTimeout(() => t.style.display = 'none', 1800);
    }

    async function loadData() {
      const [dsRes, evalRes] = await Promise.all([
        fetch('/api/dataset'),
        fetch('/api/results')
      ]);
      allItems = await dsRes.json();
      const evalArr = await evalRes.json();
      resultsById = {};
      evalArr.forEach(r => { resultsById[r.id] = r; });
      populateSubgroups();
      render();
    }

    function populateSubgroups() {
      const sel = document.getElementById('filterSubgroup');
      const cur = sel.value;
      const subs = [...new Set(allItems.map(x => x.subgroup))].sort();
      sel.innerHTML = '<option value="">Tất cả Subgroup</option>' +
        subs.map(s => `<option value="${s}">${s}</option>`).join('');
      sel.value = cur;
    }

    function getEvalStatus(item) {
      const r = resultsById[item.id];
      if (!r) return 'NONE';
      if (r.status !== 'OK') return 'ERROR';
      return r.predicted_action === item.expected_action ? 'OK' : 'MISS';
    }

    function renderStats(items) {
      const counts = {};
      let reviewed = 0, okCnt = 0, missCnt = 0;
      allItems.forEach(x => {
        if (x.reviewed) reviewed++;
        const st = getEvalStatus(x);
        if (st === 'OK') okCnt++;
        if (st === 'MISS' || st === 'ERROR') missCnt++;
      });
      items.forEach(x => {
        counts[x.expected_action] = (counts[x.expected_action] || 0) + 1;
      });
      const evaluated = okCnt + missCnt;
      const acc = evaluated ? ((okCnt / evaluated) * 100).toFixed(2) + '%' : '-';
      document.getElementById('stats').innerHTML = `
        <span class="pill">Tổng: <b>${allItems.length}</b> (hiện ${items.length})</span>
        <span class="pill ok">Đúng: <b>${okCnt}/${evaluated}</b> (${acc})</span>
        <span class="pill miss">Sai: <b>${missCnt}</b></span>
        <span class="pill">Đã duyệt: <b>${reviewed}/${allItems.length}</b></span>
        ${Object.entries(counts).map(([k, v]) => `<span class="pill">${k}: <b>${v}</b></span>`).join('')}
      `;
    }

    function renderEvalBox(item, r, st) {
      if (!r) {
        return '<div class="eval-box"><span style="color:#64748b">Chưa có kết quả benchmark.</span></div>';
      }
      if (r.status !== 'OK') {
        return `<div class="eval-box miss"><b>ERROR:</b> ${r.error || 'Unknown'}</div>`;
      }
      const cats = (r.predicted_categories || []).join(', ') || 'Không có';
      const vlmReasoning = (r.raw_vlm && r.raw_vlm.reasoning) ? r.raw_vlm.reasoning : '';
      return `
        <div class="eval-box ${st === 'MISS' ? 'miss' : ''}">
          <div class="eval-row">
            <span>VLM Dự đoán: <span class="badge b-${r.predicted_action}">${r.predicted_action}</span></span>
            <span style="color:#94a3b8">conf=${r.confidence} • ${r.latency_seconds}s</span>
          </div>
          <div><b>Categories:</b> <code>${cats}</code></div>
          ${r.reason ? `<div class="eval-reason"><b>Moderation reason:</b> ${r.reason}</div>` : ''}
          ${vlmReasoning ? `<div class="eval-reason"><b>VLM reasoning:</b> ${vlmReasoning}</div>` : ''}
        </div>
      `;
    }

    function render() {
      const fe = document.getElementById('filterEval').value;
      const fa = document.getElementById('filterAction').value;
      const fs = document.getElementById('filterSubgroup').value;
      const fr = document.getElementById('filterReviewed').value;
      const q = document.getElementById('searchBox').value.trim().toLowerCase();

      const filtered = allItems.filter(x => {
        const st = getEvalStatus(x);
        const r = resultsById[x.id];
        if (fe && st !== fe) return false;
        if (fa && x.expected_action !== fa) return false;
        if (fs && x.subgroup !== fs) return false;
        if (fr === 'reviewed' && !x.reviewed) return false;
        if (fr === 'unreviewed' && x.reviewed) return false;
        if (q) {
          const hay = [
            x.id, x.text || '', x.card_text || '',
            r ? (r.reason || '') : '',
            r && r.raw_vlm ? (r.raw_vlm.reasoning || '') : ''
          ].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      renderStats(filtered);
      const grid = document.getElementById('grid');
      grid.innerHTML = filtered.map(item => {
        const imgSrc = item.image_path.startsWith('http') ? item.image_path : `/repo/${item.image_path}`;
        const cats = (item.expected_categories || []).join(', ');
        const r = resultsById[item.id];
        const st = getEvalStatus(item);
        const chipHtml = st === 'OK'
          ? '<span class="eval-chip eval-OK">✓ ĐÚNG</span>'
          : (st === 'MISS' || st === 'ERROR' ? '<span class="eval-chip eval-MISS">✕ SAI</span>' : '');
        return `
          <div class="card ${item.reviewed ? 'reviewed' : ''} ${st === 'MISS' ? 'is-miss' : ''}" data-id="${item.id}">
            <div class="img-wrap">
              ${chipHtml}
              ${item.image_path ? `<img src="${imgSrc}" alt="${item.id}" loading="lazy" />` : '<span style="color:#64748b">Chưa có ảnh</span>'}
            </div>
            <div class="body">
              <div class="meta">
                <span><b>${item.id}</b> • ${item.subgroup}</span>
                <span>Kỳ vọng: <span class="badge b-${item.expected_action}">${item.expected_action}</span></span>
              </div>
              ${renderEvalBox(item, r, st)}
              <div>
                <label>Caption / Text</label>
                <textarea id="txt-${item.id}">${item.text || ''}</textarea>
              </div>
              <div class="row2">
                <div>
                  <label>Expected Action</label>
                  <select id="act-${item.id}" style="width:100%">
                    ${['ALLOW','ALLOW_WITH_WARNING','HARD_BLOCK','ALLOW_WITH_SUPPORT'].map(a =>
                      `<option value="${a}" ${item.expected_action===a?'selected':''}>${a}</option>`
                    ).join('')}
                  </select>
                </div>
                <div>
                  <label>Expected Categories</label>
                  <input type="text" id="cat-${item.id}" value="${cats}" style="width:100%" />
                </div>
              </div>
              <div>
                <label>Ghi chú</label>
                <input type="text" id="note-${item.id}" value="${(item.notes || '').replace(/"/g, '&quot;')}" style="width:100%" />
              </div>
              <div class="actions">
                <button onclick="saveItem('${item.id}', true)">Lưu & Duyệt</button>
                <button class="secondary" onclick="saveItem('${item.id}', false)">Chỉ Lưu</button>
                <button class="danger" onclick="deleteItem('${item.id}')" style="margin-left:auto">Xóa</button>
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    async function saveItem(id, markReviewed) {
      const idx = allItems.findIndex(x => x.id === id);
      if (idx === -1) return;
      allItems[idx].text = document.getElementById(`txt-${id}`).value;
      allItems[idx].expected_action = document.getElementById(`act-${id}`).value;
      allItems[idx].expected_categories = document.getElementById(`cat-${id}`).value
        .split(',').map(s => s.trim()).filter(Boolean);
      allItems[idx].notes = document.getElementById(`note-${id}`).value;
      if (markReviewed) allItems[idx].reviewed = true;

      await fetch('/api/save', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(allItems)
      });
      render();
      showToast(`Đã lưu ${id}`);
    }

    async function deleteItem(id) {
      if (!confirm(`Xóa mẫu ${id} khỏi dataset?`)) return;
      allItems = allItems.filter(x => x.id !== id);
      await fetch('/api/save', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(allItems)
      });
      render();
      showToast(`Đã xóa ${id}`);
    }

    ['filterEval','filterAction','filterSubgroup','filterReviewed'].forEach(id =>
      document.getElementById(id).addEventListener('change', render)
    );
    document.getElementById('searchBox').addEventListener('input', render);
    loadData();
  </script>
</body>
</html>
"""


class ReviewHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def do_GET(self) -> None:
        path = unquote(self.path.split("?", 1)[0])
        if path == "/":
            body = HTML_PAGE.encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if path == "/api/dataset":
            data = DATASET_PATH.read_bytes() if DATASET_PATH.exists() else b"[]"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if path == "/api/results":
            data = RESULTS_PATH.read_bytes() if RESULTS_PATH.exists() else b"[]"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if path.startswith("/repo/"):
            rel = path[len("/repo/") :]
            target = (REPO_ROOT / rel).resolve()
            if REPO_ROOT in target.parents and target.is_file():
                mime, _ = mimetypes.guess_type(str(target))
                content = target.read_bytes()
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", mime or "application/octet-stream")
                self.send_header("Content-Length", str(len(content)))
                self.end_headers()
                self.wfile.write(content)
                return

        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        if self.path == "/api/save":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            parsed = json.loads(raw.decode("utf-8"))
            DATASET_PATH.write_text(
                json.dumps(parsed, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            resp = b'{"ok": true}'
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
            return
        self.send_error(HTTPStatus.NOT_FOUND)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Local web UI to review moderation dataset and benchmark results."
    )
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    url = f"http://127.0.0.1:{args.port}"
    print(f"Serving dataset & results reviewer at {url} (Ctrl+C to stop)")
    if not args.no_browser:
        webbrowser.open(url)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), ReviewHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
