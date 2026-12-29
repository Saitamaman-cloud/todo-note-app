const CACHE_NAME = "today-memo-todo-cache-v75";
const APP_FILES = [
  "./",
  "./index.html",
  "./style-v38.css?v=38",
  "./style-v39.css?v=39",
  "./style-v40.css?v=40",
  "./style-v41.css?v=41",
  "./style-v42.css?v=42",
  "./style-v45.css?v=45",
  "./style-v47.css?v=47",
  "./style-v48.css?v=48",
  "./style-v49.css?v=49",
  "./style-v50.css?v=50",
  "./style-v51.css?v=51",
  "./style-v52.css?v=52",
  "./style-v53.css?v=53",
  "./style-v54.css?v=54",
  "./style-v55.css?v=55",
  "./style-v56.css?v=56",
  "./style-v57.css?v=57",
  "./style-v58.css?v=58",
  "./style-v59.css?v=59",
  "./style-v60.css?v=60",
  "./style-v61.css?v=61",
  "./style-v62.css?v=62",
  "./style-v63.css?v=63",
  "./style-v65.css?v=65",
  "./style-v66.css?v=66",
  "./style-v67.css?v=67",
  "./style-v68.css?v=68",
  "./style-v69.css?v=69",
  "./style-v70.css?v=70",
  "./style-v71.css?v=71",
  "./style-v74.css?v=74",
  "./style-v75.css?v=75",
  "./subtask-days-v72.js?v=72",
  "./app-v75.js?v=75",
  "./db-v75.js?v=75",
  "./subtasks-v75.js?v=75",
  "./shared.js?v=32",
  "./shared-bridge.js?v=32",
  "./supabase-config.js?v=32",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

// インストール時に個人機能と共有機能の両方をキャッシュする。
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES))
  );
  self.skipWaiting();
});

// 旧版キャッシュを削除し、共有非対応版が残らないようにする。
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  // Supabase、認証、Realtime、CDN応答はPWAキャッシュへ保存しない。
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request, { cache: "reload" }).catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => (
      cached || fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
    ))
  );
});
