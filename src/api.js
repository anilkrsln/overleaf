// Sunucu istekleri. X-Yerel başlığı sunucudaki CSRF korumasının gerektirdiği başlıktır.
export const api = (url, opts = {}) =>
  fetch(url, { ...opts, headers: { 'X-Yerel': '1', ...(opts.headers || {}) } }).then(async (r) => {
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
    if (!r.ok) throw Object.assign(new Error(j?.error || r.statusText), { status: r.status, data: j });
    return j;
  });

export const jpost = (url, body, method = 'POST') =>
  api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
