export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' }
      });

    const safeJsonParse = (str, fallback) => {
      try { return JSON.parse(str); } catch { return fallback; }
    };

    // ---------- 1. 访问计数 ----------
    // KV 非原子，高并发下可能丢计数；如需精确请换 Durable Object。
    if (url.pathname === '/api/visits' && request.method === 'GET') {
      const raw = await env.KV.get('visits');
      let count = parseInt(raw || '0', 10);
      if (Number.isNaN(count)) count = 0;
      count += 1;
      try {
        await env.KV.put('visits', String(count));
      } catch {
        return json({ error: 'storage failed' }, 500);
      }
      return json({ count });
    }

    // ---------- 2. 获取留言 ----------
    if (url.pathname === '/api/messages' && request.method === 'GET') {
      const raw = await env.KV.get('messages');
      const list = safeJsonParse(raw || '[]', []);
      return json(Array.isArray(list) ? list : []);
    }

    // ---------- 3. 提交留言 ----------
    if (url.pathname === '/api/messages' && request.method === 'POST') {
      let body;
      try { body = await request.json(); }
      catch { return json({ error: 'invalid json' }, 400); }

      const rawText = typeof body?.text === 'string' ? body.text : '';
      const text = Array.from(rawText.trim()).slice(0, 200).join('');
      if (!text) return json({ error: 'empty' }, 400);

      const raw = await env.KV.get('messages');
      let list = safeJsonParse(raw || '[]', []);
      if (!Array.isArray(list)) list = [];

      const maxId = list.reduce((m, x) => Math.max(m, Number(x?.id) || 0), 0);
      const id = Math.max(maxId + 1, Date.now());
      list.unshift({ id, text, time: new Date().toISOString() });
      const trimmed = list.slice(0, 50);

      try {
        await env.KV.put('messages', JSON.stringify(trimmed));
      } catch {
        return json({ error: 'storage failed' }, 500);
      }
      return json({ ok: true, id });
    }

    // ---------- 4. 删除留言（按 id，无鉴权，谁都能删） ----------
    if (url.pathname === '/api/messages' && request.method === 'DELETE') {
      let body;
      try { body = await request.json(); }
      catch { return json({ error: 'invalid json' }, 400); }

      const targetId = body?.id;
      if (targetId === undefined || targetId === null) {
        return json({ error: 'missing id' }, 400);
      }

      const raw = await env.KV.get('messages');
      let list = safeJsonParse(raw || '[]', []);
      if (!Array.isArray(list)) list = [];

      const before = list.length;
      list = list.filter(m => String(m?.id) !== String(targetId));
      try {
        await env.KV.put('messages', JSON.stringify(list));
      } catch {
        return json({ error: 'storage failed' }, 500);
      }
      return json({ ok: true, deleted: before - list.length });
    }

    // ---------- 5. 首页 ----------
    if (url.pathname === '/' && request.method === 'GET') {
      return new Response(HTML, {
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    }

    // ---------- 6. 其他路径 404 ----------
    return new Response('Not Found', { status: 404 });
  }
};

const HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>ining.net</title>
</head>
<body style="text-align: center; background-color: #f5f5f5;">
  <h1>欢迎来到我的主页</h1>
  <h1>欢迎来到123123</h1>
  < img src="/cat.png" style="width: 90%; max-width: 500px; margin-top: 20px;">
  < img src="/cat2.png" style="width: 90%; max-width: 500px; margin-top: 20px;">

  <div style="margin-top: 20px;">
    <p>访问次数: <span id="visits">加载中...</span></p >
  </div>

  <div style="margin-top: 20px; max-width: 500px; margin: 0 auto;">
    <h3>留言板</h3>
    <textarea id="msg" placeholder="写点什么..." style="width: 90%; height: 60px;"></textarea><br>
    <button onclick="sendMsg()" style="margin-top: 8px; padding: 6px 16px;">提交</button>
    <p id="err" style="color:red;font-size:13px;min-height:1em;"></p >
    <ul id="list" style="text-align: left; list-style: none; padding: 0;"></ul>
  </div>

  <script>
    const errEl = document.getElementById('err');
    const showErr = (msg) => { errEl.textContent = msg || ''; };

    fetch('/api/visits')
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(d => { document.getElementById('visits').textContent = d.count; })
      .catch(() => { document.getElementById('visits').textContent = '加载失败'; });

    async function loadMsgs() {
      try {
        const res = await fetch('/api/messages');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const list = await res.json();
        const ul = document.getElementById('list');
        ul.innerHTML = '';
        (Array.isArray(list) ? list : []).forEach(m => {
          const li = document.createElement('li');
          li.style.cssText = 'margin:10px 0;border-bottom:1px solid #ddd;padding-bottom:6px;display:flex;justify-content:space-between;align-items:center;';

          const div = document.createElement('div');
          const textDiv = document.createElement('div');
          textDiv.textContent = m.text;
          const small = document.createElement('small');
          small.style.color = '#888';
          small.textContent = m.time || '';
          div.appendChild(textDiv);
          div.appendChild(small);

          const btn = document.createElement('button');
          btn.textContent = '删除';
          btn.style.cssText = 'padding:2px 8px;color:red;';
          btn.onclick = () => deleteMsg(m.id);

          li.appendChild(div);
          li.appendChild(btn);
          ul.appendChild(li);
        });
      } catch (e) {
        showErr('留言加载失败');
      }
    }

    async function sendMsg() {
      const text = document.getElementById('msg').value;
      if (!text.trim()) return;
      showErr('');
      try {
        const res = await fetch('/api/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text })
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || ('HTTP ' + res.status));
        }
        document.getElementById('msg').value = '';
        await loadMsgs();
      } catch (e) {
        showErr('提交失败: ' + e.message);
      }
    }

    async function deleteMsg(id) {
      if (!confirm('确定删除这条留言吗？')) return;
      showErr('');
      try {
        const res = await fetch('/api/messages', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        await loadMsgs();
      } catch (e) {
        showErr('删除失败: ' + e.message);
      }
    }

    loadMsgs();
  </script>
</body>
</html>`;