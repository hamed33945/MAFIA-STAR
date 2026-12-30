const CACHE_PREFIX = 'mafia-star-';
const IMAGE_CACHE = `${CACHE_PREFIX}images-v2`;
const APP_CACHE = `${CACHE_PREFIX}app-v2`;
const MAX_IMAGE_ENTRIES = 250;

self.addEventListener('install', event => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();

    await Promise.all(
      keys
        .filter(key =>
          key.startsWith(CACHE_PREFIX) &&
          key !== IMAGE_CACHE &&
          key !== APP_CACHE
        )
        .map(key => caches.delete(key))
    );

    await self.clients.claim();
  })());
});

function isImageRequest(request, url) {
  if (request.destination === 'image') return true;

  return /\.(avif|gif|jpe?g|png|svg|webp|ico)(?:$|[?#])/i
    .test(url.pathname + url.search);
}

function isSameOriginStaticAsset(url) {
  return url.origin === self.location.origin &&
    /\.(css|js|mjs|woff2?|ttf|otf)(?:$|[?#])/i
      .test(url.pathname + url.search);
}

async function trimImageCache(cache) {
  const requests = await cache.keys();
  const excess = requests.length - MAX_IMAGE_ENTRIES;

  if (excess > 0) {
    await Promise.all(
      requests.slice(0, excess).map(request =>
        cache.delete(request)
      )
    );
  }
}

async function saveResponse(cache, request, response) {
  if (response && (response.ok || response.type === 'opaque')) {
    try {
      await cache.put(request, response.clone());
      if (cache === await caches.open(IMAGE_CACHE)) {
        await trimImageCache(cache);
      }
    } catch (error) {
      console.warn('MAFIA STAR: cache write skipped', error);
    }
  }
}

async function imageStrategy(request) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request);

  // نمایش فوری تصویر ذخیره‌شده
  if (cached) {
    fetch(request)
      .then(response => saveResponse(cache, request, response))
      .catch(() => {});

    return cached;
  }

  // دریافت و ذخیره تصویر جدید
  try {
    const response = await fetch(request);
    await saveResponse(cache, request, response);
    return response;
  } catch (error) {
    return new Response('', {
      status: 504,
      statusText: 'Image unavailable offline'
    });
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);

  try {
    const response = await fetch(request);

    if (response && response.ok) {
      await cache.put(request, response.clone()).catch(() => {});
    }

    return response;

  } catch (error) {
    const cached = await cache.match(request);

    if (cached) return cached;

    throw error;
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // مدیریت تصاویر
  if (isImageRequest(request, url)) {
    event.respondWith(imageStrategy(request));
    return;
  }

  // درخواست‌های خارجی مثل PocketBase و صدا
  // بدون تغییر از شبکه دریافت می‌شوند.
  if (url.origin !== self.location.origin) return;

  // صفحات HTML
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, APP_CACHE));
    return;
  }

  // فایل‌های اصلی CSS و JavaScript
  if (isSameOriginStaticAsset(url)) {
    event.respondWith(networkFirst(request, APP_CACHE));
  }
});
