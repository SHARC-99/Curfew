// Curfew PWA Service Worker
// Enables Android/Desktop "Install Curfew" prompt & clean offline fallback
// while NEVER caching live API calls or Socket.io traffic.

const CACHE_NAME = 'curfew-shell-v1';
const STATIC_ASSETS = ['/manifest.webmanifest', '/curfew-icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // NEVER intercept API requests, WebSockets, or cross-origin requests
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/')
  ) {
    return;
  }

  // Network-first for navigation (HTML) with friendly offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            `<!doctype html>
            <html lang="en">
              <head>
                <meta charset="utf-8" />
                <meta name="viewport" content="width=device-width,initial-scale=1" />
                <title>curfew · offline</title>
                <style>
                  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F5F4F0;color:#18181B;font-family:system-ui,sans-serif;text-align:center;padding:24px;}
                  .card{background:#fff;border:1px solid #E6E3DA;border-radius:24px;padding:28px 24px;max-width:340px;}
                  button{margin-top:16px;background:#18181B;color:#F5F4F0;border:0;border-radius:999px;padding:12px 24px;font-weight:700;cursor:pointer;}
                </style>
              </head>
              <body>
                <div class="card">
                  <div style="font-size:36px">🌙</div>
                  <h2 style="margin:10px 0 6px">Campus Wi-Fi dropped?</h2>
                  <p style="font-size:13px;color:#6C6B66;margin:0">You're offline right now. Reconnect to jump back into Curfew.</p>
                  <button onclick="location.reload()">Try Again</button>
                </div>
              </body>
            </html>`,
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          )
      )
    );
    return;
  }

  // Stale-while-revalidate for static icons/manifest
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
  }
});
