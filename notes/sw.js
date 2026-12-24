// Separate from the public menu. Only the static form is cached here.
const base = self.registration.scope;
const name = 'notes:' + base + ':v1';
const shell = ['./', 'index.html', 'style.css', 'app.js', 'transport.js',
  '../pot.svg', '../onest-latin.woff2', '../onest-cyrillic.woff2'].map(file => new URL(file, base).href);

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(name);
  await cache.addAll(shell.map(url => new Request(url, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key !== name && key.startsWith('notes:' + base + ':')) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const url = event.request.url.split('?')[0];
  if (event.request.method !== 'GET' || !shell.includes(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(name);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(url, response.clone());
      return response;
    } catch (error) {
      const offline = await cache.match(url);
      if (offline) return offline;
      throw error;
    }
  })());
});
