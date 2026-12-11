/* ==========================================================================
   CryingSense Service Worker (sw.js)
   --------------------------------------------------------------------------
   PURPOSE: Delivers REAL system-level push notifications to the user's phone
   notification shade when the CryingSense PWA / browser tab is:
     • in the background (user switched to another app)
     • screen is off / phone locked
     • installed as an Add-to-Home-Screen PWA and recently used

   HOW IT FITS IN THE PIPELINE:
     1. IoT device writes new cry detection to Firebase RTDB → /notifications
     2. Browser tab (even if hidden, but still alive) has an active Firebase
        onValue listener in src/store (initFirebase) → zustand updates
        notifications[] → Home useEffect sees a new ID not in prevIds.
     3. Home calls dispatchSystemNotification() in src/utils/notifications.ts.
     4. dispatchSystemNotification() sends postMessage to THIS WORKER:
         { type: "showNotif", title, body, icon, badge, tag, vibrate, data }
     5. THIS WORKER calls registration.showNotification(...) → notification
        pops up in the Android / iOS (16.4+) shade regardless of what app
        is currently in the foreground (for as long as the browser keeps
        the worker alive: 30s–5min depending on UA).

   EXTERNAL WEB PUSH (FCM / VAPID — for true server-initiated push even when
   the tab is fully killed):
     If/when you add an FCM/VAPID push backend, this SW already listens on
     `self.addEventListener("push", …)` and renders the standard payload
     shape { title, body, icon, badge, data } to the shade. No SW changes
     needed — just send VAPID-signed push messages from your server.

   TAP BEHAVIOUR:
     User taps the shade notif → `notificationclick` fires → SW calls
     clients.matchAll() + client.focus() / clients.openWindow("/") to
     bring CryingSense back to foreground.

   BUILD NOTE:
     Copied from src/public/sw.js → dist/sw.js (ROOT of dist, NOT inside
     static/) on every build via config/index.ts CopyPlugin. SWs MUST be
     served from the directory root so their scope can be "/".
   ==========================================================================
*/

const CACHE_NAME = "cryingsense-sw-v1";
// Used for deduping push notif tags so multiple back-to-back Firebase
// reconnects don't spam the shade with duplicates.
const NOTIF_TAG_PREFIX = "cryingsense-cry-alert-";

/* ─── install: worker is downloaded & installed for the first time ─── */
self.addEventListener("install", (event) => {
  try {
    // skipWaiting = take over immediately, don't wait for the old SW
    // (or any open tabs) to close. Critical for fast iteration on mobile.
    self.skipWaiting();
  } catch (_) { /* ignore */ }
});

/* ─── activate: newly-installed SW is now the active controller ─── */
self.addEventListener("activate", (event) => {
  try {
    event.waitUntil(Promise.all([
      // clients.claim = take control of ALL open CryingSense tabs RIGHT
      // NOW (so they don't need a reload before the SW starts receiving
      // postMessage / push events).
      self.clients.claim(),
      // Clean up any caches from older SW versions (prevents stale
      // resources from "sticking around" across updates).
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      ),
    ]));
  } catch (_) { /* ignore */ }
});

/* ─── message: HOME PAGE → SW (dispatchSystemNotification path A1) ─── */
/*   Two message types are understood:
 *     - { type: "ping" } → SW replies with { type: "pong", ts } so the
 *       page can verify the SW is alive (debug / install handshake).
 *     - { type: "showNotif", title, body, ... } → render to shade via
 *       registration.showNotification() — this is the OUTSIDE-APP path.
 */
self.addEventListener("message", (event) => {
  try {
    const d = event.data;
    if (!d || typeof d !== "object") return;
    if (d.type === "showNotif") {
      const title = d.title || "CryingSense";
      const body = d.body || "";
      const icon = d.icon || "/static/images/icon-192.png";
      const badge = d.badge || "/static/images/icon-192.png";
      // Prefix + caller tag OR fallback to timestamp-based unique tag so
      // showNotification with renotify=true will replace (not stack).
      const tag = d.tag || (NOTIF_TAG_PREFIX + Date.now());
      const data = d.data || {};
      try {
        // event.waitUntil is mandatory inside SW listeners: tells the
        // browser "don't kill this worker yet, we still have async work
        // to finish" (showNotification is internally async).
        event.waitUntil(
          self.registration.showNotification(title, {
            body,
            icon,
            badge,
            tag,
            renotify: true,         // same tag = update, don't stack
            requireInteraction: !!d.requireInteraction,
            silent: !!d.silent,     // true = no beep / vibrate
            vibrate: d.vibrate || [200, 100, 200],
            data,
          })
        );
      } catch (_) { /* ignore */ }
    } else if (d.type === "ping") {
      // Ping/pong — useful in DevTools to confirm postMessage works.
      try { event.source && event.source.postMessage({ type: "pong", ts: Date.now() }); } catch (_) { /* ignore */ }
    }
  } catch (_) { /* ignore */ }
});

/* ─── notificationclick: USER TAPS THE SHADE NOTIFICATION ─── */
/*   Default behaviour: focus CryingSense tab (if open), else open a new
 *   tab at the URL stored in notification.data.url (falls back to "/").
 */
self.addEventListener("notificationclick", (event) => {
  try {
    // 1. Remove the notif from the shade (it's been consumed by the tap).
    event.notification.close();
    // 2. Where to go when user taps. data.url is set by dispatchSystemNotification
    //    to "/pages/home/index" for cry alerts so user lands on Home with
    //    the new alert already in the banner + recent list.
    const url = (event.notification.data && event.notification.data.url) || "/";
    // 3. Wait until focus / openWindow completes before letting SW die.
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clis) => {
        // 3a. First try to find an already-open CryingSense tab and
        //     bring it to the foreground.
        for (const c of clis) {
          if ("focus" in c) {
            try { c.focus(); return c; } catch (_) { /* tab may be un-focusable */ }
          }
        }
        // 3b. No open tab → open a new one at the URL. On installed-PWA
        //     Android this opens inside the standalone PWA window instead
        //     of a Chrome tab.
        if (self.clients.openWindow) {
          try { return self.clients.openWindow(url); } catch (_) { /* ignore */ }
        }
        return undefined;
      })
    );
  } catch (_) { /* ignore */ }
});

/* ─── push: FCM / VAPID server-initiated web push (KILLED-APP path) ─── */
/*   Used when a backend server (e.g. Firebase Functions watching RTDB
 *   /notifications for new writes) sends a VAPID-signed web push message
 *   through browser push services. Even if the CryingSense tab was fully
 *   closed, Chrome / Safari will wake this SW up briefly just to handle
 *   the push event, render the notification to the shade, then die.
 *
 *   Expected push payload JSON (either via event.data.json() or plaintext):
 *     { title: "Baby crying: Hunger",
 *       body:  "Sep 5 2:13 PM — Confidence 92.34%",
 *       icon:  "/static/images/icon-192.png",
 *       badge: "/static/images/icon-192.png",
 *       tag:   "cryingsense-<firebase_push_id>",
 *       vibrate: [200,100,200],
 *       data:  { url: "/pages/home/index" } }
 */
self.addEventListener("push", (event) => {
  try {
    // Some test pushes from Chrome DevTools have no payload — skip.
    if (!event.data) return;
    let payload;
    try { payload = event.data.json(); } catch (_) {
      // Non-JSON push: treat raw text as body, default title.
      payload = { title: "CryingSense", body: event.data.text() };
    }
    const title = payload.title || "CryingSense";
    const body = payload.body || "";
    const icon = payload.icon || "/static/images/icon-192.png";
    const badge = payload.badge || "/static/images/icon-192.png";
    const data = payload.data || {};
    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon,
        badge,
        tag: payload.tag || (NOTIF_TAG_PREFIX + Date.now()),
        renotify: true,
        requireInteraction: !!payload.requireInteraction,
        silent: !!payload.silent,
        vibrate: payload.vibrate || [200, 100, 200],
        data,
      })
    );
  } catch (_) { /* ignore */ }
});
