const CACHE_NAME = "finledger-pwa-v3";
const APP_ROUTES = [
  "./",
  "./index.txt",
  "./login",
  "./login.txt",
  "./overview",
  "./overview.txt",
  "./reports",
  "./reports.txt",
  "./expenses",
  "./expenses.txt",
  "./savings",
  "./savings.txt",
  "./investments",
  "./investments.txt",
  "./goals",
  "./goals.txt",
  "./sync",
  "./sync.txt",
  "./settings",
  "./settings.txt",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ROUTES).catch(() => null))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
  );
});

function normalizeHtmlRouteUrl(url) {
  const clean = new URL(url.href);
  clean.search = "";
  if (clean.pathname.endsWith("/index.txt")) {
    clean.pathname = clean.pathname.slice(0, -9);
  } else if (clean.pathname.endsWith(".txt")) {
    clean.pathname = clean.pathname.slice(0, -4);
  }
  return clean.href;
}

async function cleanResponse(res) {
  if (!res || !res.redirected) return res;
  const body = await res.arrayBuffer();
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNavigate = req.mode === "navigate";
  const isRscTxt = url.pathname.endsWith(".txt");
  const isImmutableAsset = url.pathname.includes("/_next/static/");

  if (isNavigate) {
    const htmlUrl = isRscTxt ? normalizeHtmlRouteUrl(url) : url.origin + url.pathname;
    event.respondWith(
      fetch(htmlUrl)
        .then(cleanResponse)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(htmlUrl, clone));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(htmlUrl, { ignoreSearch: true })
            .then((hit) => hit || caches.match("./login") || caches.match("./"))
        )
    );
    return;
  }

  if (isRscTxt) {
    const cacheKey = url.origin + url.pathname;
    event.respondWith(
      fetch(req)
        .then(cleanResponse)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone));
          }
          return res;
        })
        .catch(() => caches.match(cacheKey, { ignoreSearch: true }))
    );
    return;
  }

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    })
  );
});
