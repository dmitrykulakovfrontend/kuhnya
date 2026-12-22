// GitHub Pages shares one origin across projects. Limit both URLs and caches
// to this site's directory, including when a new release replaces an old one.
const base = self.registration.scope;
const prefix = 'kitchen:' + base + ':';
const version = new URL(self.location.href).searchParams.get('v');
const name = prefix + version;
const here = path => new URL(path, base).href;
const shell = ['', 'index.html', 'pot.svg', 'kitchen.css', 'kitchen.js',
  'onest-cyrillic.woff2', 'onest-latin.woff2'];

self.addEventListener('install', event => event.waitUntil((async () => {
  const menuURL = here('menu.json');
  const response = await fetch(menuURL + '?v=' + encodeURIComponent(version), { cache: 'no-store' });
  if (!response.ok) throw new Error('Меню недоступно');
  const menu = await response.clone().json();
  if (menu.updatedAt !== version) throw new Error('Версия меню изменилась');
  const photos = menu.days.flatMap(day => day.meals.map(meal => meal.photo));
  const files = shell.concat(photos.filter((file, i) =>
    /^photos\/[a-z0-9-]+\.webp$/.test(file) && photos.indexOf(file) === i));
  const cache = await caches.open(name);
  // Ask the server to revalidate unchanged photos rather than downloading them all again.
  await cache.addAll(files.map(path => new Request(here(path), { cache: 'no-cache' })));
  await cache.put(menuURL, response);
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== name);
  await Promise.all(old.map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(base)) return;
  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch (error) {
      const cache = await caches.open(name);
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      throw error;
    }
  })());
});
