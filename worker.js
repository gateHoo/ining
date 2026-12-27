export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. 访问计数器 API
    if (url.pathname === '/api/visits') {
      let count = parseInt(await env.KV.get('visits') || '0', 10);
      count += 1;
      await env.KV.put('visits', String(count));
      return new Response(JSON.stringify({ count }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    // 2. 获取留言 API
    if (url.pathname === '/api/messages' && request.method === 'GET') {
      const raw = await env.KV.get('messages') || '[]';
      return new Response(raw, {
        headers: { 'content-type': 'application/json' }
      });
    }

    // 3. 提交留言 API
    if (url.pathname === '/api/messages' && request.method === 'POST') {
      const body = await request.json();
      const text = (body.text || '').trim().slice(0, 200);
      if (!text) {
        return new Response(JSON.stringify({ error: 'empty' }), {
          status: 400,
          headers: { 'content-type': 'application/json' }
        });
      }
      const list = JSON.parse(await env.KV.get('messages') || '[]');
      list.unshift({ text, time: new Date().toISOString() });
      await env.KV.put('messages', JSON.stringify(list.slice(0, 50)));
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    // 4. 删除留言 API（按 time 精确删除）
    if (url.pathname === '/api/messages' && request.method === 'DELETE') {
      const body = await request.json();
      const targetTime = body.time;
      if (!targetTime) {
        return new Response(JSON.stringify({ error: 'missing time' }), {
          status: 400,
          headers: { 'content-type': 'application/json' }
        });
      }
      let list = JSON.parse(await env.KV.get('messages') || '[]');
      const before = list.length;
      list = list.filter(m => m.time !== targetTime);
      await env.KV.put('messages', JSON.stringify(list));
      return new Response(JSON.stringify({ ok: true, deleted: before - list.length }), {
        headers: { 'content-type': 'application/json' }
      });
    }

    // 5. 默认首页 HTML
    return new Response(`<!DOCTYPE html>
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
    <ul id="list" style="text-align: left; list-style: none; padding: 0;"></ul>
  </div>

  <script>
    fetch('/api/visits').then(r => r.json()).then(d => {
      document.getElementById('visits').textContent = d.count;
    });

    async function loadMsgs() {
      const res = await fetch('/api/messages');
      const list = await res.json();
      document.getElementById('list').innerHTML = list
        .map(m => '<li style="margin:10px 0; border-bottom:1px solid #ddd; padding-bottom:6px; display:flex; justify-content:space-between; align-items:center;">'
          + '<div>'
          + '<div>' + escapeHtml(m.text) + '</div>'
          + '<small style="color:#888;">' + escapeHtml(m.time || '') + '</small>'
          + '</div>'
          + '<button onclick="deleteMsg(\'' + m.time + '\')" style="padding:2px 8px; color:red;">删除</button>'
          + '</li>')
        .join('');
    }

    async function sendMsg() {
      const text = document.getElementById('msg').value;
      if (!text.trim()) return;
      await fetch('/api/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text })
      });
      document.getElementById('msg').value = '';
      loadMsgs();
    }

    async function deleteMsg(time) {
      if (!confirm('确定删除这条留言吗？')) return;
      await fetch('/api/messages', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time })
      });
      loadMsgs();
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c]));
    }

    loadMsgs();
  </script>
</body>
</html>`, {
      headers: { 'content-type': 'text/html; charset=utf-8' }
    });
  }
};
