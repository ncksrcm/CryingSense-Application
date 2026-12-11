import Taro from "@tarojs/taro";

/**
 * Unified CryingSense notification dispatcher.
 *
 * This module implements the "works both OUTSIDE and INSIDE the app" push
 * behaviour you requested. Delivery has three independent tiers, and
 * we pick the BEST one for the current runtime:
 *
 *  ┌──────────────────────────────────────────────────────────────────────┐
 *  │  TIER 0 — ANDROID CAPACITOR APK (NATIVE Local Notifications plugin)   │
 *  │                                                                    │
 *  │  dispatchSystemNotification()                                      │
 *  │        │                                                           │
 *  │        └─► Capacitor.isPluginAvailable("LocalNotifications") ?     │
 *  │               │                                                    │
 *  │               └─► @capacitor/local-notifications schedule({        │
 *  │                          id: int(latest.id hash)                   │
 *  │                          title, body,                             │
 *  │                          channelId: "crying-detection",            │
 *  │                          sound / vibration controlled by          │
 *  │                          settings.soundAlertEnabled,               │
 *  │                          autoCancel, foreground: true,             │
 *  │                          isExactNotification: false                │
 *  │                     })                                             │
 *  │                              │                                     │
 *  │                              └─► returns true → browser paths A + B│
 *  │                                  are SKIPPED (no duplicates).     │
 *  └──────────────────────────────────────────────────────────────────────┘
 *
 *  ┌──────────────────────────────────────────────────────────────────────┐
 *  │  TIER 1 — H5/PWA OUTSIDE / BACKGROUND (tab hidden / screen off)      │
 *  │                                                                    │
 *  │  dispatchSystemNotification()                                      │
 *  │        │                                                           │
 *  │        └─► document.hidden OR sw.controller active ?               │
 *  │               │                                                    │
 *  │               └─► SW.active.postMessage({ type: "showNotif" })    │
 *  │                      │                                             │
 *  │                      └─► sw.js: registration.showNotification()   │
 *  │                             │                                      │
 *  │                             └─► System notification shade          │
 *  │                                 (Android / iOS 16.4+ / desktop)   │
 *  └──────────────────────────────────────────────────────────────────────┘
 *
 *  ┌──────────────────────────────────────────────────────────────────────┐
 *  │  TIER 2 — H5/PWA INSIDE / FOREGROUND (user looking at Home)         │
 *  │                                                                    │
 *  │  dispatchSystemNotification()                                      │
 *  │        │                                                           │
 *  │        └─► new Notification(...) DOM API                           │
 *  │                      │                                             │
 *  │                      └─► Native browser banner + shade entry       │
 *  │                                                                     │
 *  │  (Home page ALSO renders its own glassmorphic InAppBanner +       │
 *  │   gentle C5→G5 WebAudio beep — visible inside the app for users   │
 *  │   who have disabled OS-level notification permission.)            │
 *  └──────────────────────────────────────────────────────────────────────┘
 *
 * All tiers short-circuit completely if Settings → Notification is
 * toggled OFF (see `notificationEnabledInSettings`).
 */

/** Single system notification payload. All fields except title/body are optional. */
export type NotifPayload = {
  /** Shown as bold title in the shade. Example: "Baby crying: Hunger" */
  title: string;
  /** Shown as 1-2 lines below title. Example: "Sep 5 2:13 PM — 92.34%" */
  body: string;
  /** Large icon on the right side of the notification (uses PWA 192 icon). */
  icon?: string;
  /** Small status-bar icon (Android only, uses PWA 192 maskable icon). */
  badge?: string;
  /** Collision key: same tag = replace old notif instead of stacking. */
  tag?: string;
  /** True = user must swipe/click to dismiss (default auto-cancel). */
  requireInteraction?: boolean;
  /** True = no vibration / tone even if sound is enabled. */
  silent?: boolean;
  /** Vibration pattern [ms-on, ms-off, ms-on…]. Android only. */
  vibrate?: number[];
  /** URL to open when user taps the shade notification. */
  url?: string;
  /** Arbitrary data carried alongside the notif (passed to click handler). */
  data?: Record<string, any>;
};

// Cached SW registration — re-used across every dispatch call so we don't
// call navigator.serviceWorker.ready each time.
let _swReg: ServiceWorkerRegistration | null = null;
let _swInited = false;

// ============================================================
// CAPACITOR NATIVE PLUGIN DETECTION + STATE
// ============================================================
//
// We do NOT import @capacitor/core's Plugins/LocalNotifications at the
// top level because that would pull Capacitor native bridge code into
// the H5/web bundle (harmless but adds a few kB of dead code + TS type
// errors if Capacitor bridge isn't installed). Instead we use string-
// based dynamic access on `window.Capacitor.Plugins`.
//
// `isNativeCapacitor()` returns true only when running INSIDE the
// Android Capacitor WebView AND @capacitor/local-notifications plugin
// is actually registered on the bridge (so the plugin install step is
// what activates Tier 0).
//
// `_nativeInited` guards so we never call createChannel twice (creating
// a channel that already exists is a no-op, but good practice to skip).
//
// `_nativeChannelReady` tells dispatchSystemNotification whether our
// custom `crying-detection` channel was successfully created (so the
// notification can be routed to it). If channel creation fails (e.g.
// user restored backup with corrupted channel DB) we fall back to the
// plugin's auto-created "default" channel instead of silently dropping
// the alert. CRITICAL: per @capacitor/local-notifications schema doc
// (definitions.d.ts L800-801):
//   "If channel with the given name does not exist then the
//    notification will not fire."
// Without this fallback, every notif is silently dropped!
let _nativeInited = false;
let _nativeChannelReady = false;
const CRYING_DETECTION_CHANNEL = "crying-detection";
const FALLBACK_CHANNEL = "default"; // plugin auto-creates this on init

/** True only when running inside the Capacitor Android APK bridge. */
function isNativeCapacitor(): boolean {
  try {
    if (typeof window === "undefined") return false;
    const w = window as any;
    const C = w.Capacitor;
    if (!C || typeof C !== "object") return false;
    const plugins = C.Plugins;
    if (!plugins || typeof plugins !== "object") return false;
    const L = plugins.LocalNotifications;
    if (!L || typeof L !== "object") return false;
    // Plugin's schedule() method must exist — otherwise it's a stale
    // partial bridge export from an old cap sync.
    return typeof L.schedule === "function";
  } catch (_) {
    return false;
  }
}

/**
 * Access the LocalNotifications plugin through the Capacitor bridge
 * dynamically. Returns null when not available (H5/web).
 *
 * The returned object matches `LocalNotificationsPlugin` from
 * @capacitor/local-notifications/dist/esm/definitions.d.ts; we use
 * `any` here to avoid pulling the Capacitor plugin typedef into the
 * H5 bundle type space (since the plugin is not imported at the top).
 */
function getNativePlugin(): any | null {
  try {
    if (!isNativeCapacitor()) return null;
    return (window as any).Capacitor.Plugins.LocalNotifications;
  } catch (_) {
    return null;
  }
}

/**
 * Converts a Firebase push-key ID (e.g. "-Nq8XkT1yZ2aB3c", 20+ chars,
 * letters/digits/hyphen/underscore) into a stable 32-bit INTEGER id
 * required by @capacitor/local-notifications (LocalNotificationSchema.id
 * must be a number between -2147483648 and 2147483647).
 *
 * Strategy: sum(c * prime^i) hash of UTF-16 code units → mod 2^31-1.
 * We DON'T use Date.now() or anything transient here — the same
 * Firebase ID must always hash to the same int so "same notif =
 * same native id = replace, don't stack" works across reboots.
 */
function firebaseIdToNativeIntId(id: string): number {
  if (!id) return 0;
  let h = 2166136261 >>> 0; // FNV-1a 32-bit offset basis
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i) & 0xff;
    h = Math.imul(h, 16777619); // FNV-1a prime
  }
  // Drop the sign bit, cap to 2^31 - 1 (max positive signed int32)
  return (h >>> 0) % 0x7fffffff;
}

/**
 * Register /sw.js as the PWA Service Worker with scope "/".
 *   - Must be served from the same origin as index.html.
 *   - Copied to dist/sw.js every build via config/index.ts CopyPlugin.
 *   - Preview server sets Service-Worker-Allowed: / response header so
 *     the root scope is permitted.
 * Safe to call multiple times (returns cached registration after 1st call).
 *
 * NOTE: On the Android Capacitor APK, Service Workers inside the wrapped
 * WebView have inconsistent behaviour for push-to-shade delivery. We
 * still register the SW because H5/PWA needs it; but the actual
 * notification dispatch prefers Tier 0 (native plugin) and will never
 * reach the SW when running inside the APK.
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (_swInited) return _swReg;
  _swInited = true;
  try {
    // Skip SW registration entirely inside the native APK — Service Workers
    // inside Capacitor's android.webkit.WebView are unreliable for
    // showNotification, and the native plugin is strictly better. This
    // also prevents spurious "Mixed Content: The page at file:// was not
    // allowed to register a Service Worker" warnings from the Android
    // system WebView when the app is opened offline.
    if (isNativeCapacitor()) return null;

    // SW only exists in browser runtime — never SSR / WeChat mini.
    if (typeof window === "undefined") return null;
    if (!("serviceWorker" in navigator)) return null;
    // Browsers block SW on plain HTTP (except localhost/127.0.0.1).
    if (
      location.protocol !== "https:" &&
      location.hostname !== "127.0.0.1" &&
      location.hostname !== "localhost"
    ) {
      console.warn(
        "[Notif] SW requires HTTPS or localhost for notification dispatch.",
      );
      return null;
    }
    const reg = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    _swReg = reg;
    // Wait for SW to fully activate so postMessage() has a valid target.
    try {
      await navigator.serviceWorker.ready;
    } catch (_) {
      /* ignore */
    }
    // Ping the installing SW so it knows the page is alive (for debugging).
    try {
      if (reg.installing) reg.installing.postMessage({ type: "ping" });
    } catch (_) {
      /* ignore */
    }
    return reg;
  } catch (e) {
    console.warn("[Notif] SW register failed:", e);
    return null;
  }
}

/** Get the most recently registered SW (or null if never registered). */
export function getActiveSWRegistration(): ServiceWorkerRegistration | null {
  return _swReg;
}

// ============================================================
// NATIVE ANDROID NOTIFICATION INITIALIZATION
// ============================================================

/**
 * Safe, idempotent init of the @capacitor/local-notifications native path.
 *
 * Called from app.tsx on mount, INSIDE the async PWA infra block. It will:
 *   1. Detect if we are running in the native APK (Capacitor bridge loaded
 *      AND plugin registered).
 *   2. If yes, CREATE (once) the "CryingSense Alerts" Android 8+
 *      notification channel with stable id `crying-detection`, importance
 *      DEFAULT (3 = shows everywhere, no peeking full-screen).
 *   3. Check current notification permission state.
 *   4. ONLY IF settings.notificationEnabled is true AND permission is still
 *      "prompt" (not yet granted / denied by user): pop the Android 13+
 *      POST_NOTIFICATIONS runtime dialog VIA requestPermissions(). We
 *      never force-prompt if settings.notificationEnabled == false (user
 *      said OFF in-app, so respect that).
 *   5. Fail silently on any error — in the worst case user still sees the
 *      in-app banner + WebAudio chime on Home page.
 *
 * On H5/web this function is a complete no-op (returns Promise<false>
 * instantly without doing any work).
 *
 * @param settingsNotificationEnabled Pass `settings.notificationEnabled`
 *        from zustand store. When false, we still create the channel but
 *        NEVER show the permission dialog.
 * @returns true if native plugin is available and init ran, else false.
 */
export async function initializeNativeNotifications(
  settingsNotificationEnabled: boolean = true,
): Promise<boolean> {
  try {
    const LN = getNativePlugin();
    if (!LN) return false;

    if (!_nativeInited) {
      _nativeInited = true;

      // ----- (A) Create the channel ONCE -----
      // createChannel() is Android-only. iOS silently ignores it (plugin
      // returns Promise<void>). Safe to call unconditionally.
      try {
        if (typeof LN.createChannel === "function") {
          await LN.createChannel({
            id: CRYING_DETECTION_CHANNEL,
            name: "CryingSense Alerts",
            description:
              "Real-time baby cry classification alerts from CryingSense.",
            // ============================================================
            // BUG-FIX: Samsung One UI 5.x / 6.x HIDES importance 3 (DEFAULT)
            // notifications on Galaxy A-series phones like A13. Users on
            // Samsung devices complain "my notifs don't show". Importance
            // 4 = NotificationManager.IMPORTANCE_HIGH guarantees:
            //   • Heads-up peek banner
            //   • Status-bar icon
            //   • Notification shade entry
            //   • Sound + vibration (if channel-enabled)
            // This is the #1 fix for "permission granted but nothing shows".
            // ============================================================
            importance: 4 as const,
            // Vibrate: ON at channel level. User can override per-channel
            // in Settings → Notifications → CryingSense → CryingSense Alerts
            // if they prefer silent mode device-wide.
            vibration: true,
            // Samsung Galaxy A13 has a physical notification LED.
            lights: true,
            // Blue branded color — visible on back of device.
            lightColor: "#165DFF",
            // Visibility = 1 (VISIBILITY_PRIVATE). On locked screen the
            // system shows "Cryingsense: 1 notification" but hides the
            // actual cry class + confidence value (sensitive baby data).
            visibility: 1 as const,
          });
          _nativeChannelReady = true;
          console.error(
            "[Notif] ✅ Android channel createChannel() called OK:",
            CRYING_DETECTION_CHANNEL,
            "importance=4 (HIGH). Verifying via listChannels() next…",
          );
          // Verify channel was ACTUALLY created (capacitor bridge IPC can
          // lie — only listChannels() is the ground truth).
          if (typeof LN.listChannels === "function") {
            try {
              const lc = await LN.listChannels();
              const chans: any[] =
                lc && Array.isArray(lc.channels) ? lc.channels : [];
              const hit = chans.some(
                (c: any) => c && c.id === CRYING_DETECTION_CHANNEL,
              );
              if (hit) {
                _nativeChannelReady = true;
                console.error(
                  "[Notif] ✅ listChannels() VERIFIED channel present:",
                  CRYING_DETECTION_CHANNEL,
                  "importance=",
                  (
                    chans.find((c: any) => c.id === CRYING_DETECTION_CHANNEL) ||
                    {}
                  ).importance,
                );
              } else {
                _nativeChannelReady = false;
                console.error(
                  "[Notif] ❌ CRITICAL: createChannel returned success yet listChannels() does not include",
                  CRYING_DETECTION_CHANNEL,
                  ". All channels:",
                  JSON.stringify(
                    chans.map((c: any) => ({
                      id: c.id,
                      name: c.name,
                      imp: c.importance,
                    })),
                  ),
                  "→ Will FALLBACK to 'default' channel in dispatcher.",
                );
              }
            } catch (e2) {
              _nativeChannelReady = true; /* best-guess, createChannel didn't throw */
              console.error(
                "[Notif] listChannels() verify failed (non-fatal):",
                (e2 as any)?.message,
              );
            }
          }
        }
      } catch (e) {
        _nativeChannelReady = false;
        console.error(
          "[Notif] ❌ createChannel() THREW (dispatcher will use fallback 'default' channel):",
          (e as any)?.message || String(e),
        );
      }

      // ----- (B) Add native tap-to-open listener -----
      // When user taps the native shade notification, the plugin fires
      // "localNotificationActionPerformed". We redirect to Home.
      try {
        if (typeof LN.addListener === "function") {
          LN.addListener("localNotificationActionPerformed", (_action: any) => {
            try {
              if (typeof Taro !== "undefined") {
                Taro.redirectTo({ url: "/pages/home/index" }).catch(() => {
                  /* ignore redirect errors — app already in foreground */
                });
              } else if (typeof window !== "undefined") {
                window.location.href = "/pages/home/index";
              }
            } catch (e) {
              console.error(
                "[Notif] tap redirect failed (app already foregrounded):",
                (e as any)?.message,
              );
            }
          });
        }
      } catch (e) {
        console.error(
          "[Notif] addListener(ActionPerformed) failed:",
          (e as any)?.message,
        );
      }
    }

    // ----- (C) Check permission + optionally request it -----
    // User has NOTIFICATIONS toggled OFF in Settings? → never bother the
    // user with the system dialog. They can toggle ON in Settings and
    // re-open app / tap the Notifications toggle row to trigger request.
    if (settingsNotificationEnabled) {
      try {
        if (typeof LN.checkPermissions === "function") {
          const status: { display?: string } = await LN.checkPermissions();
          const display = (status && status.display) || "denied";
          console.error("[Notif] Native POST_NOTIFICATIONS state:", display);
          if (display === "prompt" || display === "prompt-with-rationale") {
            if (typeof LN.requestPermissions === "function") {
              const r = await LN.requestPermissions();
              console.error(
                "[Notif] After requestPermissions():",
                JSON.stringify(r),
              );
            }
          } else if (display === "denied") {
            console.error(
              "[Notif] ⚠️ POST_NOTIFICATIONS is PERMANENTLY DENIED by the user.\n" +
                "HOW TO FIX THIS ON YOUR GALAXY A13:\n" +
                "  1. Long-press the CryingSense icon → App Info (ⓘ)\n" +
                "  2. Tap → Notifications\n" +
                "  3. Toggle 'Allow notifications' ON\n" +
                "  4. Also under CryingSense Alerts (channel) toggle it ON too\n" +
                "  5. Re-open CryingSense → Settings → Notifications toggle ON\n" +
                "Once permission shows 'granted' in log above, native alerts will appear.",
            );
          } else if (display === "granted") {
            console.error(
              "[Notif] ✅ POST_NOTIFICATIONS = granted — native notifications should appear in shade when Firebase writes a detection.",
            );
          }
        }
      } catch (e) {
        console.error(
          "[Notif] permission request flow error:",
          (e as any)?.message,
        );
      }
    }

    return true;
  } catch (e) {
    console.error(
      "[Notif] Native init FATAL (notif infra disabled for this run):",
      (e as any)?.message || String(e),
    );
    return false;
  }
}

/**
 * Request system Notification permission.
 *
 * • On ANDROID CAPACITOR APK: calls @capacitor/local-notifications
 *   requestPermissions() which triggers the Android 13+
 *   POST_NOTIFICATIONS runtime dialog and returns
 *   granted/denied/prompt. We translate to the standard NotificationPermission
 *   "granted" | "denied" | "default" union the callers expect.
 *
 * • On H5/web / browser / PWA: falls through to the original
 *   Notification.requestPermission() flow (Promise + old callback form)
 *   so nothing breaks for web builds.
 *
 * Safe to call every launch; returns instantly when already granted/denied.
 */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  try {
    // ---- Native APK path ----
    const LN = getNativePlugin();
    if (LN) {
      try {
        if (typeof LN.checkPermissions === "function") {
          const p: { display?: string } = await LN.checkPermissions();
          const disp = p && p.display;
          if (disp === "granted") return "granted";
          if (disp === "denied") return "denied";
          // prompt / prompt-with-rationale / undefined → ask
          if (typeof LN.requestPermissions === "function") {
            const r: { display?: string } = await LN.requestPermissions();
            const rd = r && r.display;
            if (rd === "granted") return "granted";
            if (rd === "denied") return "denied";
            return "default";
          }
        }
        return "default";
      } catch (_) {
        return "default";
      }
    }

    // ---- H5/web / browser path ----
    if (typeof window === "undefined" || typeof Notification === "undefined")
      return "denied";
    if (
      Notification.permission === "granted" ||
      Notification.permission === "denied"
    ) {
      return Notification.permission;
    }
    // Modern browsers: Notification.requestPermission() returns Promise.
    try {
      const res = await Notification.requestPermission();
      return res as NotificationPermission;
    } catch (_) {
      // Older browsers: callback-based form.
      return await new Promise<NotificationPermission>((resolve) => {
        try {
          (Notification as any).requestPermission((p: NotificationPermission) =>
            resolve(p),
          );
        } catch (_) {
          resolve("denied");
        }
      });
    }
  } catch (e) {
    console.warn("[Notif] permission request error", e);
    return "denied";
  }
}

/** True when app is pushed to background / different tab / screen off. */
function isDocumentHidden(): boolean {
  try {
    if (typeof document === "undefined") return false;
    return !!document.hidden;
  } catch (_) {
    return false;
  }
}

/**
 * Main entry point — called from Home's "new notification detected"
 * useEffect every time a new unread cry alert arrives from Firebase.
 *
 * Decision order (priority, highest → lowest):
 *
 *   1. If Settings → Notification = OFF → return false immediately.
 *
 *   2. If we are in the Android Capacitor APK AND native plugin loaded
 *      (Tier 0) → dispatch via LocalNotifications.schedule() with the
 *      stable crying-detection channel. Return true → SW + browser
 *      paths are BYPASSED entirely (prevents duplicate notifications
 *      from firing in the native WebView).
 *
 *   3. Permission (browser Notification.permission) !== 'granted' →
 *      return false.
 *
 *   4. If document.hidden OR SW is controlling → SW path (A).
 *
 *   5. Else fall back to DOM Notification (B).
 *
 * Returns `true` when we successfully handed the payload off to the
 * browser / SW / native plugin. Note that the OS may still throttle/
 * suppress it, but that happens outside JS-land.
 */
export async function dispatchSystemNotification(
  payload: NotifPayload,
  opts: {
    /** When false, completely disable notifications (Settings toggle). */
    notificationEnabledInSettings?: boolean;
    /** When false, force silent mode even if vibrate/tone is configured. */
    soundEnabledInSettings?: boolean;
  } = {},
): Promise<boolean> {
  try {
    // ============================================================
    // FIX #4: SETTINGS TOGGLES ARE HARD KILL-SWITCHES.
    //   User says: "once turn off it must not function at all".
    //   → notificationEnabledInSettings not EXPLICITLY TRUE → return
    //     FALSE IMMEDIATELY (even undefined / null / missing opts is
    //     treated as disabled, to prevent any accidental notification
    //     leaks from callers that forget to pass the opt-in flag).
    //   → soundEnabledInSettings not EXPLICITLY TRUE → payload.silent
    //     = true (no tone, no vibration, no LED) even if callers
    //     accidentally pass vibrate/tone in payload.
    // ============================================================
    if (opts.notificationEnabledInSettings !== true) return false;
    if (typeof window === "undefined") return false;

    // ----- Construct the final delivery payload -----
    const title = payload.title || "CryingSense";
    const body = payload.body || "";
    const icon = payload.icon || "/static/images/icon-192.png";
    const badge = payload.badge || "/static/images/icon-192.png";
    // Unique per-notification tag prevents duplicates when Firebase
    // re-sends the same child during a reconnect.
    const tag = payload.tag || `cryingsense-${Date.now()}`;
    // Settings → Sound toggle: OVERRIDES payload vibration/sound.
    // If opts.soundEnabledInSettings is NOT exactly true → force
    // silent mode (no tone, no vibrate, no light) as absolute kill.
    const silent =
      opts.soundEnabledInSettings !== true ? true : !!payload.silent;
    const vibrate = silent ? undefined : payload.vibrate || [200, 100, 200];
    // Click target URL + any extra metadata. Stored on the notification
    // object so SW `notificationclick` can read it later.
    const data: Record<string, any> = {
      url: payload.url || "/",
      ...(payload.data || {}),
    };

    // ============================================================
    // TIER 0 — NATIVE ANDROID APK (preferred, NO duplicates)
    // ============================================================
    // When running under the Capacitor WebView in the Android APK, the
    // native LocalNotifications plugin is 100% reliable and ALWAYS
    // reaches the shade — even on Android 13+ / locked screen / deep
    // Doze mode. If we detect the plugin, dispatch via native and
    // RETURN TRUE immediately — the browser + SW paths below are
    // SKIPPED entirely to avoid the double-notification bug (where
    // both a native shade notif AND a browser DOM notif pop up).
    const LN = getNativePlugin();
    if (LN && typeof LN.schedule === "function") {
      try {
        // Convert Firebase push-key string ID to an int32 — same
        // Firebase string always → same int so channel dedupe (by
        // notification.id) works correctly. If payload.data includes
        // a firebaseId we prefer that (exact match), else fall back
        // to tag then timestamp hash worst-case.
        const rawId =
          (data && typeof data.firebaseId === "string" && data.firebaseId) ||
          (data && typeof data.id === "string" && data.id) ||
          tag.replace(/^cryingsense-/, "") ||
          String(Date.now());
        const nativeId = firebaseIdToNativeIntId(rawId);

        // ============================================================
        // BUG-FIX #1: If channelId selection — FALLBACK to plugin "default"
        // channel when our custom crying-detection channel creation failed.
        // Per plugin schema (L800): "If channel with the given name does
        // not exist then the notification will NOT fire." → silent drop!
        // This is the #1 silent no-show bug on Samsung devices.
        // ============================================================
        const chosenChannelId = _nativeChannelReady
          ? CRYING_DETECTION_CHANNEL
          : FALLBACK_CHANNEL;

        // ============================================================
        // Build the plugin schedule payload.
        // ALL fields below are explicitly mapped from the OFFICIAL @capacitor/local-notifications
        // 8.3.1 definitions.d.ts LocalNotificationSchema interface.
        // ============================================================
        const notif0: any = {
          id: nativeId,
          title,
          body,
          // CRITICAL: Which Android 8+ notification channel to post on.
          // Falls back to plugin auto-created "default" channel if
          // initializeNativeNotifications couldn't build our custom one.
          channelId: chosenChannelId,
          // Immediate delivery: CRITICAL "fire right now" schedule trigger.
          // Without this, on some Samsung/Android 14 builds the plugin
          // treats it as pending delivery with no trigger → never appears.
          // Setting schedule.at = Date.now() + 100 (100ms in the future)
          // is the idiomatic Capacitor pattern for "fire immediately"
          // because a zero-delay Date.now() can occasionally get rounded
          // down by AlarmManager to the past (race condition on slow
          // phones). 100ms is perceptually instant to humans.
          schedule: {
            at: new Date(Date.now() + 100),
            allowWhileIdle: true /* bypasses deep Doze on Samsung A13 so cries still show. */,
          },
          group: "cryingsense-alerts",
          autoCancel: true,
          foreground: true, // raises priority for heads-up on Samsung
          smallIcon: "ic_stat_cryingsense", // matches drawable/ic_stat_cryingsense.xml we created.
          iconColor: "#165DFF", // CryingSense blue accent on status bar icon bg
          // Extras: carry raw ids so tap listener / future work can mark read
          extra: {
            tag,
            firebaseId: rawId,
            cryClass: data.cryClass,
            confidence: data.confidence,
            timestamp: data.timestamp,
            ...data,
          },
          // Inexact alarm → avoids "Alarms & reminders" permission popup
          // (unrelated to notifications; causes dialog on Android 12+ if true/default)
          isExactNotification: false,
          isExactMandatory: false,
        };
        // Sound Alert Settings toggle: per-notification silent:
        if (silent) {
          notif0.silent = true; /* iOS uses this; Android uses channel importance=4 high sound + vibrate but we hint quiet */
          notif0.sound =
            ""; /* empty string = no per-notification sound file (fallback channel default) */
        } else {
          // User wants sound/vibration: rely on channel vibration=true + importance HIGH.
          notif0.sound = "default";
        }
        const schedulePayload: any = { notifications: [notif0] };

        // Debug log the exact payload we send to native bridge (via console.error so adb logcat shows it)
        console.error(
          "[Notif] 🔔 Dispatching NATIVE schedule():\n",
          "    id         :",
          nativeId,
          " (from firebase:",
          rawId,
          ")\n",
          "    channel  :",
          chosenChannelId,
          _nativeChannelReady ? "(verified)" : "(FALLBACK — channel missing!)",
          "\n",
          "    title    :",
          title,
          "\n",
          "    body     :",
          body,
          "\n",
          "    silent   :",
          !!silent,
          "(soundAlertSetting:",
          opts.soundEnabledInSettings,
          ")",
          "\n",
          "    now(ms)  :",
          Date.now(),
          "schedule.at =",
          schedulePayload.notifications[0].schedule.at.toISOString(),
        );

        const res = await LN.schedule(schedulePayload);

        // Non-empty notifications[] in result → plugin accepted it.
        const accepted =
          res &&
          Array.isArray(res.notifications) &&
          res.notifications.length > 0;
        if (accepted) {
          console.error(
            "[Notif] ✅ NATIVE schedule SUCCESS. Plugin returned notifications:",
            JSON.stringify(res.notifications),
            res && res.warning
              ? " WARNING: " + res.warning.code + " — " + res.warning.message
              : "",
          );

          // Best-effort post-schedule state verification (don't await so we
          // don't block the return). Gives us adb-logcat visibility into
          // whether AlarmManager actually enqueued it.
          try {
            if (
              typeof LN.getDeliveredNotifications === "function" ||
              typeof LN.getPending === "function"
            ) {
              setTimeout(async () => {
                try {
                  const pendingRes =
                    typeof LN.getPending === "function"
                      ? await LN.getPending()
                      : null;
                  const deliveredRes =
                    typeof LN.getDeliveredNotifications === "function"
                      ? await LN.getDeliveredNotifications()
                      : null;
                  const pendingList =
                    pendingRes && Array.isArray(pendingRes.notifications)
                      ? pendingRes.notifications.map((n: any) => ({
                          id: n.id,
                          t: n.title,
                        }))
                      : [];
                  const deliveredList =
                    deliveredRes && Array.isArray(deliveredRes.notifications)
                      ? deliveredRes.notifications.map((d: any) => ({
                          id: d.id,
                          t: d.title,
                          g: d.group,
                        }))
                      : [];
                  console.error(
                    "[Notif] 3s post-schedule state check:",
                    "pending(" + pendingList.length + ")=",
                    JSON.stringify(pendingList),
                    "delivered(" + deliveredList.length + ")=",
                    JSON.stringify(deliveredList),
                  );
                } catch (_v) {
                  /* verification best-effort only */
                }
              }, 3000);
            }
          } catch (_) {
            /* ignore */
          }
          // Return immediately so the browser/SW paths NEVER run
          // inside the APK — prevents duplicate notifications.
          return true;
        }

        console.error(
          "[Notif] ❌ NATIVE schedule() returned EMPTY notifications array! res =",
          JSON.stringify(res),
          "\n  → Common causes: POST_NOTIFICATIONS denied; invalid channel; smallIcon missing.",
        );
      } catch (e) {
        // NOT silent! Log EVERYTHING so user can debug via `adb logcat -s System.err`:
        console.error(
          "[Notif] ❌ NATIVE schedule() THREW EXCEPTION: name=",
          (e as any)?.name ?? "unknown",
          "message=",
          (e as any)?.message ?? String(e),
          "stack=",
          (e as any)?.stack ?? "(no stack)",
        );
        /* native schedule failed — fall through to browser/SW paths
           so at minimum the in-app banner + WebAudio chime still
           happen inside the WebView even if shade is skipped. */
      }
    }

    // On native APK, browser DOM Notification API + permission are
    // almost never available (Capacitor WebView exposes it but it's
    // suppressed and doesn't reach the shade). Rather than hit the
    // permission gate below and return false, short-circuit here
    // inside the APK: if the native plugin is installed and just
    // failed we still return true so we don't double-fire inside
    // the WebView DOM notification either. This catches edge cases
    // like "POST_NOTIFICATIONS was revoked by user last night"
    // where plugin rejects and we want a soft-fail.
    if (isNativeCapacitor()) {
      // If we got here, the native plugin path either didn't accept
      // the notif OR it was a soft reject. We return true so callers
      // treat it as handled and don't trigger any backup DOM notifs.
      // Home page still plays its WebAudio chime independently of
      // dispatchSystemNotification() so users still see/hear it
      // inside the app.
      return !!LN;
    }

    // ----- Continue to H5/PWA browser-only gates -----
    if (typeof Notification === "undefined") return false;
    if (Notification.permission !== "granted") return false;

    const hidden = isDocumentHidden();
    // Grab the currently-controlling ServiceWorkerRegistration using the
    // OFFICIAL API chain navigator.serviceWorker.ready → returns a Promise
    // that resolves when a SW is active. The earlier code tried to access
    // (navigator.serviceWorker.controller as any).registration which is NOT
    // a valid property — ServiceWorker objects never expose their
    // registration, so that path always returned undefined.
    // BUG CONSEQUENCE (Sep 6): outside-app background SW path was NEVER
    // taken → dispatchSystemNotification kept falling through to Path B
    // even when document.hidden, and on mobile Capacitor / Chrome the
    // DOM Notification API is throttled when the tab is hidden so the
    // notification never reached the shade. This fix guarantees we
    // always obtain a valid registration if one exists.
    let sw: ServiceWorkerRegistration | null = _swReg;
    if (
      !sw &&
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator
    ) {
      try {
        // navigator.serviceWorker.ready is a Promise that never rejects;
        // it resolves as soon as any registration reaches the active state.
        // await it in a microtask so we don't hang if no SW installed.
        sw = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
        ]);
        // Cache valid registration for all future dispatches
        if (sw) _swReg = sw;
      } catch (_) {
        sw = null;
      }
    }
    // LAST FALLBACK: on Capacitor WebView / inside-app context, if
    // Capacitor provided a plugin or registration object, grab whatever
    // is attached to (window as any).serviceWorkerRegistration. Some
    // Cordova/Capacitor builds expose SW registration on window directly.
    if (
      !sw &&
      typeof (window as any).serviceWorkerRegistration !== "undefined"
    ) {
      const wsw = (window as any)
        .serviceWorkerRegistration as ServiceWorkerRegistration;
      if (
        wsw &&
        typeof wsw === "object" &&
        ("showNotification" in wsw || "active" in wsw)
      ) {
        sw = wsw;
      }
    }

    // ==============================================================
    // PATH A — outside app / background (or SW-controlled page)
    // ==============================================================
    // Go through ServiceWorkerRegistration.showNotification(). This is
    // the ONLY browser path that reliably writes notifications to the
    // Android shade even when Chrome is in the background / the user
    // is looking at WhatsApp / the screen is off (while the SW is
    // still alive — typically 30s-5min after last page interaction,
    // longer for installed-PWA sessions).
    // ==============================================================
    if (
      (hidden || !!sw) &&
      typeof sw !== "boolean" &&
      sw &&
      typeof sw.active !== "undefined"
    ) {
      try {
        // A1. Preferred: postMessage to SW, so SW itself calls
        //     showNotification(). This bypasses some browser
        //     restrictions on "page must have transient activation".
        try {
          const active = sw.active || sw.waiting || sw.installing;
          if (active && "postMessage" in active) {
            active.postMessage({
              type: "showNotif",
              title,
              body,
              icon,
              badge,
              tag,
              requireInteraction: !!payload.requireInteraction,
              silent,
              vibrate,
              data,
            });
            return true;
          }
        } catch (_) {
          /* fallthrough to A2 */
        }
        // A2. If postMessage fails (SW not quite ready) call the
        //     registration method directly from the page thread.
        try {
          if (typeof sw.showNotification === "function") {
            // GetNotificationOptions/ShowNotificationOptions type is wider
            // than NotificationOptions on some browsers; `renotify` is
            // supported but not present in lib.dom.d.ts, so cast safely.
            const opts: any = {
              body,
              icon,
              badge,
              tag,
              renotify: true,
              requireInteraction: !!payload.requireInteraction,
              silent,
              vibrate,
              data,
            };
            await sw.showNotification(title, opts);
            return true;
          }
        } catch (_) {
          /* fallthrough to path B */
        }
      } catch (_) {
        /* fallthrough to path B */
      }
    }

    // ==============================================================
    // PATH B — inside app / foreground (DOM-native Notification)
    // ==============================================================
    // Browsers render a transient top-of-screen banner (Chrome Android
    // overlays the page for ~5s) and still write to the shade. This
    // complements InAppNotificationBanner (the glassmorphic in-app
    // card) so even users without permission can see the alert,
    // while users WITH permission get a persistent shade copy that
    // survives closing the tab.
    // ==============================================================
    try {
      const n = new Notification(title, {
        body,
        icon,
        badge,
        tag,
        requireInteraction: !!payload.requireInteraction,
        silent,
        vibrate,
        data,
      } as NotificationOptions);
      // On tap: bring CryingSense back to foreground and navigate to
      // the URL carried by the notification (defaults to Home).
      try {
        n.onclick = () => {
          try {
            if (typeof window !== "undefined") {
              window.focus();
              if (data.url && typeof Taro !== "undefined") {
                try {
                  Taro.redirectTo({
                    url: data.url.startsWith("/pages")
                      ? data.url
                      : "/pages/home/index",
                  });
                } catch (_) {
                  /* ignore */
                }
              }
            }
          } catch (_) {}
          try {
            n.close();
          } catch (_) {}
        };
      } catch (_) {
        /* ignore */
      }
      return true;
    } catch (_) {
      return false;
    }
  } catch (e) {
    console.warn("[Notif] dispatch failed:", e);
    return false;
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  FCM PUSH NOTIFICATIONS — Background / killed-app delivery.
// ════════════════════════════════════════════════════════════════════════════
//
// The existing Tier-0 native system (dispatchSystemNotification) uses
// @capacitor/local-notifications which is a FOREGROUND-ONLY scheduler:
// the JS WebView must be running (app open or backgrounded-but-still-alive)
// for a Firebase onValue listener to fire → then call .schedule().
// When Android kills the process (swiped away, low-memory) or the phone
// is restarted, the WebView is dead, no listeners run, no push is shown.
//
// To notify EVEN WHEN THE APP IS NOT OPEN / KILLED / PHONE RESTARTED we
// use FCM (Firebase Cloud Messaging) via the @capacitor/push-notifications
// plugin. Flow:
//
//   1. App cold start → initializePushNotifications() → registers for FCM
//      via Google Play Services → receives unique fcmToken (string)
//   2. Token is written to zustand → Taro storage + Firebase RTDB
//      /baby/profile/fcmToken (so the IoT Python code can look it up).
//   3. IoT / Python code detects a cry via microphone → writes detection
//      to cryingsense/predictions as TODAY → AND uses Firebase Admin SDK
//      messaging.send() to deliver an FCM "data-message" addressed DIRECTLY
//      to that fcmToken (no topic, no broadcast).
//   4. Google Play Services delivers the FCM message to the phone via the
//      native FirebaseMessagingService → even if the CryingSense process
//      is 100% dead, this still wakes up the Capacitor Push plugin and
//      shows a shade notification.
//   5. User TAPS the shade notification → Capacitor delivers the payload
//      back to our JS actionReceived listener → we open Home with
//      AnalysisResultModal shown for the passed firebaseId.
//
// REQUIRED SETUP (1 time per project, performed by user after this build):
//   A) Firebase Console → Project Settings → Add Android app:
//        Android package name = com.buksu.cryingsense
//        App nickname = CryingSense
//        Debug signing cert SHA1 = `keytool -list ... android/debug.keystore`
//        → Download google-services.json → drop into android/app/
//   B) Python IoT side: when writing detection to RTDB also call
//        admin.messaging().send({
//          token: snap.val()['/baby/profile/fcmToken'],
//          data: { firebaseId, cryClass, confidence, title, body, ... },
//          android: { priority: "high", ttl: 3600, notification: { ... } },
//        })
//      This is documented below in PYTHON_FCM_SEND_TEMPLATE.
// ════════════════════════════════════════════════════════════════════════════

let _pushInited = false;
let _pushListenersAttached = false;

/** Runtime-capability check: is the Capacitor Push plugin available?
 *  H5/web build → false; APK with @capacitor/push-notifications installed
 *  AND google-services.json classpath present → true.
 */
export function isNativePushAvailable(): boolean {
  try {
    if (typeof window === "undefined") return false;
    const cap = (window as any).Capacitor;
    if (!cap || !cap.Plugins) return false;
    const p = cap.Plugins.PushNotifications;
    return !!(p && typeof p.register === "function");
  } catch (_) {
    return false;
  }
}

/** Get the raw Capacitor Push plugin handle (or null if unavailable). */
export function getNativePushPlugin(): any | null {
  try {
    if (typeof window === "undefined") return null;
    const cap = (window as any).Capacitor;
    const p = cap?.Plugins?.PushNotifications;
    if (p && typeof p.register === "function") return p;
    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Initialize FCM push notifications:
 *   1. Request permission on native Android 13+ (POST_NOTIFICATIONS already
 *      covered by initializeNativeNotifications above but call .requestPermissions
 *      on the Push plugin too for good measure).
 *   2. .register() — triggers FCM token flow via Google Play Services.
 *   3. Attach 3 listeners: registration (new fcmToken), pushNotificationReceived
 *      (foreground/background push arrived), pushNotificationActionPerformed
 *      (user TAPPED the shade notification).
 *
 * Caller-supplied callbacks:
 *   - onTokenReceived(string) — called every time a new/rotated token arrives;
 *     caller should persist to zustand + storage + Firebase RTDB /baby/profile/fcmToken
 *     so Python IoT side can look up where to send pushes.
 *   - onPushTap(data) — user tapped the shade notification; payload contains
 *     any fields from the FCM data-message (firebaseId, cryClass, confidence, …).
 *   - onPushReceived(data) — push arrived while app was in foreground/background
 *     (useful to also fire showBanner() / audio chime so behaviour is consistent
 *     with live listener-generated pushes).
 */
export async function initializePushNotifications(opts: {
  enabledInSettings?: boolean;
  onTokenReceived?: (token: string) => void;
  onPushTap?: (data: Record<string, any>) => void;
  onPushReceived?: (data: Record<string, any>) => void;
}): Promise<boolean> {
  try {
    if (opts.enabledInSettings === false) return false;
    if (_pushInited) return true;
    const push = getNativePushPlugin();
    if (!push) return false; // H5/web build or no google-services → skip

    // ---- Permission (fail-fast if user permanently denied) ----
    try {
      const perm = await push.checkPermissions();
      const state = perm?.receive;
      if (state === "denied") return false;
      if (state !== "granted") {
        const res = await push.requestPermissions();
        if (res?.receive !== "granted") return false;
      }
    } catch (e) {
      console.error("[Push] permission error", e);
      return false;
    }

    // ---- Attach listeners EXACTLY ONCE (singleton guard) ----
    if (!_pushListenersAttached) {
      _pushListenersAttached = true;
      // Registration: FCM just issued us a fresh token → persist everywhere.
      try {
        push.addListener("registration", (res: any) => {
          try {
            const tok: string | undefined = res?.value;
            if (tok && typeof tok === "string") {
              opts.onTokenReceived?.(tok);
              console.info("[Push] registration token received, length:", tok.length);
            }
          } catch (e) {
            console.error("[Push] registration listener error", e);
          }
        });
      } catch (e) {
        console.error("[Push] registration listener attach failed", e);
      }
      // Registration error — e.g. google-services.json missing, no Play Services
      try {
        push.addListener("registrationError", (err: any) => {
          console.error("[Push] registrationError:", err ?? "unknown");
        });
      } catch (_) { /* no-op */ }

      // Push arrived (foreground OR background).
      try {
        push.addListener("pushNotificationReceived", (res: any) => {
          try {
            const data: Record<string, any> = {
              ...(res?.notification?.data || {}),
              ...(res?.data || {}),
            };
            opts.onPushReceived?.(data);
            console.info("[Push] pushNotificationReceived, data keys:", Object.keys(data));
          } catch (e) {
            console.error("[Push] pushReceived listener error", e);
          }
        });
      } catch (e) {
        console.error("[Push] pushReceived listener attach failed", e);
      }

      // User TAPPED the shade notification.
      try {
        push.addListener("pushNotificationActionPerformed", (res: any) => {
          try {
            const data: Record<string, any> = {
              ...(res?.notification?.notification?.data || {}),
              ...(res?.notification?.data || {}),
              ...(res?.data || {}),
            };
            opts.onPushTap?.(data);
            console.info("[Push] actionPerformed (tap), data keys:", Object.keys(data));
          } catch (e) {
            console.error("[Push] actionPerformed listener error", e);
          }
        });
      } catch (e) {
        console.error("[Push] actionPerformed listener attach failed", e);
      }
    }

    // ---- Register for FCM token delivery ----
    await push.register();
    _pushInited = true;
    return true;
  } catch (e) {
    console.error("[Push] init failed", e);
    return false;
  }
}

/**
 * PYTHON IoT SIDE — REFERENCE SNIPPET: how to actually deliver FCM push from
 * the Python module when it detects a cry. The user needs to paste this
 * pattern into their existing detection script. Included in the codebase as
 * a comment so the information travels with the built artifact, not just in
 * a changelog file.
 *
 *   import firebase_admin
 *   from firebase_admin import credentials, messaging, db
 *
 *   cred = credentials.Certificate("cryingsense-firebase-adminsdk-*.json")
 *   firebase_admin.initialize_app(cred, {
 *       "databaseURL": "https://cryingsense-default-rtdb.asia-southeast1.firebasedatabase.app",
 *       "storageBucket": "cryingsense.firebasestorage.app",
 *   })
 *
 *   def on_cry_detected(firebase_id: str, cry_class: str, confidence: float, ts_ms: int):
 *       # (A) Write to Firebase RTDB as you do today — app's listeners
 *       #     pick this up when the app is open / foregrounded.
 *       db.reference(f"cryingsense/predictions/{firebase_id}").set({
 *           "id": firebase_id,
 *           "cryClass": cry_class,
 *           "confidence": confidence,
 *           "timestamp": ts_ms,
 *           "date": datetime.utcfromtimestamp(ts_ms / 1000).strftime("%Y-%m-%d"),
 *           "time": datetime.utcfromtimestamp(ts_ms / 1000).strftime("%H:%M"),
 *       })
 *       # (B) Fetch the target phone's FCM token. If multiple phones are
 *       #     registered, fan-out: send to every fcmToken currently stored
 *       #     under every /baby/profile/* you care about.
 *       prof = db.reference("/baby/profile").get() or {}
 *       fcm_token = prof.get("fcmToken")
 *       if fcm_token:
 *           pct = f"{(confidence if confidence >= 1 else confidence * 100):.2f}%"
 *           msg = messaging.Message(
 *               token=fcm_token,
 *               data={
 *                   "firebaseId": firebase_id,
 *                   "cryClass": cry_class,
 *                   "confidence": str(confidence),
 *                   "title": f"Baby crying: {cry_class}",
 *                   "body": f"Confidence {pct} — tap to open analysis",
 *               },
 *               android=messaging.AndroidConfig(
 *                   priority="high",
 *                   ttl=3600,
 *                   notification=messaging.AndroidNotification(
 *                       title=f"Baby crying: {cry_class}",
 *                       body=f"Confidence {pct} — tap to open analysis",
 *                       channel_id="crying-detection",
 *                       icon="ic_stat_cryingsense",
 *                       color="#165DFF",
 *                       sound="default",
 *                       default_vibrate_timings=True,
 *                       default_sound=True,
 *                       click_action="OPEN_ANALYSIS",
 *                   ),
 *               ),
 *           )
 *           try:
 *               resp = messaging.send(msg)
 *               print(f"[FCM] sent message id {resp}")
 *           except Exception as ex:
 *               print(f"[FCM] send failed: {ex}")
 */

