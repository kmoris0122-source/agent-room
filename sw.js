// AI 협업방 서비스 워커: 화면 파일만 저장해 두고 저장본을 먼저 보여 준 뒤 뒤에서 새로 받아 둠.
// 화면(index.html)이 바뀌면 열린 앱에 알려 '새 버전' 안내를 띄움. 방 대화·열쇠(서버 요청)는 저장하지 않음.
// 화면을 배포할 때마다 번호를 올려야 켜져 있는 앱도 새 버전을 알아챔
const CACHE = "agent-room-v9";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "av-claude.png", "av-gemini.png", "av-pickle.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
function keyOf(req) {
  const u = new URL(req.url);
  if (req.mode === "navigate" || u.pathname.endsWith("/") || u.pathname.endsWith("/index.html")) return "index.html";
  u.search = ""; return u.href;
}
self.addEventListener("push", e => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || "AI 협업방", { body: d.body || "확인 필요", icon: "icon-192.png", tag: "room-" + (d.seq || "test"), data: d }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const { room, seq } = e.notification.data || {};
  e.waitUntil((async () => {
    const win = (await self.clients.matchAll({ type: "window" })).find(c => !/\/(authorize|pickle)\.html$/.test(new URL(c.url).pathname));
    if (win) { if (room) win.postMessage({ type: "room-open", room, seq }); return win.focus(); }
    return self.clients.openWindow(room ? `./?room=${encodeURIComponent(room)}&seq=${seq}` : "./");
  })());
});
self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin) return;           // 서버(supabase)·글꼴 등은 그대로
  if (/\/(authorize|pickle)\.html$/.test(u.pathname)) return;                 // 허락·연결 화면은 늘 새로
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = keyOf(req), old = await cache.match(key);
    const fresh = fetch(req.mode === "navigate" ? req.url : req, { cache: "no-cache" }).then(async r => {
      if (r && r.ok && r.type !== "opaque") {
        if (key === "index.html" && old) {
          const [a, b] = await Promise.all([old.clone().text(), r.clone().text()]);
          if (a !== b) (await self.clients.matchAll({ type: "window" })).forEach(c => c.postMessage({ type: "room-update" }));
        }
        await cache.put(key, r.clone());
      }
      return r;
    }).catch(() => null);
    if (old) { e.waitUntil(fresh); return old; }
    return (await fresh) || new Response("오프라인이에요", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  })());
});
