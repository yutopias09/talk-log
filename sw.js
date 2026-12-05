// オフラインでも開けるようにするための仕組み（Service Worker）。
// ・アプリ本体：ネットから最新を取る。ただし電波が悪くて1.5秒以上かかるときは、保存しておいたものをすぐ出す
//   （その間もネットからの取得は続け、届いたら保存し直すので、次に開いたときは最新になる）
// ・フォント：一度取ったら保存したものを使う（中身が変わらないので、毎回ネットを待たない）
// ・アイコンなど：保存したものをすぐ出して、裏で新しいものに入れ替える
const CACHE = "talklog-v1";
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icon-192.png", "./apple-touch-icon.png"];
const NETWORK_WAIT_MS = 1500;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .catch(() => {}),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function save(req, res) {
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
  }
  return res;
}

function fromCache(req) {
  return caches
    .match(req)
    .then((hit) => hit || (req.mode === "navigate" ? caches.match("./index.html") : undefined));
}

// アプリ本体：ネット優先。遅いときと、つながらないときは保存したもの
function networkFirst(event, req) {
  // ブラウザに残っている古いコピーではなく、毎回サーバーに「変わった？」と確認する（変わっていなければ一瞬で返ってくる）
  const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => save(req, res));
  event.waitUntil(net.catch(() => {}));
  return new Promise((resolve) => {
    let done = false;
    const finish = (res) => {
      if (!done && res) {
        done = true;
        resolve(res);
      }
    };
    const timer = setTimeout(() => {
      fromCache(req).then(finish);
    }, NETWORK_WAIT_MS);
    net
      .then((res) => {
        clearTimeout(timer);
        finish(res);
      })
      .catch(() => {
        clearTimeout(timer);
        fromCache(req).then((hit) => finish(hit || Response.error()));
      });
  });
}

// フォント：保存したものがあればそれを使う
function cacheFirst(req) {
  return caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res)));
}

// アイコンなど：保存したものをすぐ出し、裏で入れ替える
function staleWhileRevalidate(event, req) {
  const net = fetch(req).then((res) => save(req, res));
  event.waitUntil(net.catch(() => {}));
  return caches.match(req).then((hit) => hit || net.catch(() => Response.error()));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !isFont) return;
  if (isFont) {
    event.respondWith(cacheFirst(req));
  } else if (req.mode === "navigate" || /\.html?$/.test(url.pathname) || url.pathname.endsWith("/")) {
    event.respondWith(networkFirst(event, req));
  } else {
    event.respondWith(staleWhileRevalidate(event, req));
  }
});
