import React, { useEffect, useRef } from 'react';
import Taro, { useDidShow, useDidHide } from '@tarojs/taro';
import { useAppStore } from '@/store';
import Toast from '@/components/Toast';
import InAppNotificationBanner from '@/components/InAppNotificationBanner';
// Shared helpers: register Service Worker, ask browser for notification
// permission, create Android native notification channel via Capacitor,
// and show system-level notifications (both inside & outside the app).
// Defined in src/utils/notifications.ts.
import {
  registerServiceWorker,
  requestNotificationPermission,
  initializeNativeNotifications,
  dispatchSystemNotification,
  initializePushNotifications,
} from '@/utils/notifications';
import './app.scss';
import type { NotificationItem } from '@/types';

/**
 * Root App wrapper — mounted once by Taro on every launch.
 * Responsibilities:
 *   1. Load saved user state (profile/settings/notifications) from
 *      Taro.setStorageSync so offline / re-opened app is consistent.
 *   2. Attach Firebase Realtime DB listeners (detections, predictions,
 *      notifications, device status) so new cry alerts stream in live.
 *   3. Register the PWA Service Worker + ask once for system
 *      Notification permission so push-to-shade works on mobile.
 *   4. On the ANDROID APK build: create the "CryingSense Alerts" native
 *      notification channel (id: crying-detection, importance 4 HIGH) and
 *      perform the Android 13+ POST_NOTIFICATIONS permission request
 *      flow through @capacitor/local-notifications — ONLY when the user
 *      currently has Settings → Notifications ENABLED (we never badger
 *      them if they explicitly turned it off).
 *   5. GLOBAL NEW-CRY NOTIFICATION HANDLER — mounted here (ROOT) so it
 *      fires REGARDLESS OF WHICH SCREEN IS ACTIVE (History, Settings,
 *      Notification, Profile, Help, Privacy, Home — ALL). Previous
 *      version had this useEffect only in Home which caused:
 *      "user goes to Settings → IoT writes cry detection → no banner,
 *       no shade push, no chime even though bell badge jumped".
 *      → Banner + audio chime now rendered by app.tsx so they overlay
 *        every single page.
 *   6. Render Toast (save/delete confirmations) ONCE globally — used
 *      to be rendered 7 times per page, causing duplicate toasts.
 *   7. On foreground (`useDidShow`) refresh online status so the
 *      "online" dot in Home stays accurate.
 */
function App(props: { children: React.ReactNode }) {
  const {
    loadFromStorage,
    setOnline,
    settings,
    notifications,
    initFirebase,
    detachFirebase,
    toast,
    showBanner,
    hideBanner,
    bannerItem,
    bannerVisible,
    markNotificationRead,
    updateBabyProfile,
    openAnalysis,
    openAnalysisById,
  } = useAppStore();
  const darkMode = settings.darkModeEnabled;

  // ──────────────────────────────────────────────────────────────────
  // GLOBAL NEW CRY NOTIFICATION — fires on EVERY screen (not only Home)
  //   Uses the SAME exact logic the Home page had before, but lives in
  //   ROOT (always mounted). Baseline capture uses the same `_captured`
  //   singleton flag so first detection after cold start isn't absorbed
  //   into the baseline.
  // ──────────────────────────────────────────────────────────────────
  const prevNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const prevIds = prevNotifIdsRef.current;
      const currentIds = new Set(notifications.map((n) => n.id));

      // SINGLETON BASELINE CAPTURE: runs EXACTLY ONCE per app cold-start
      // (prevents the earlier "first detection on cold start = no banner
      // / no push" bug where prevIds.size === 0 → re-captured every time
      // it was empty, including the first time notifications loaded).
      if (!(prevNotifIdsRef as any)._captured) {
        (prevNotifIdsRef as any)._captured = true;
        prevNotifIdsRef.current = currentIds;
        if (currentIds.size === 0) {
          return;
        }
        // If currentIds already has data here, that means Firebase
        // listeners or mergeDetectionsIntoNotifications() fired BEFORE
        // this effect ran → fall through so any truly NEW IDs (not in
        // prevIds — which is empty → all "new") get correctly
        // processed. This is intentionally not an early return.
      }

      // Find all truly NEW unread alerts = ids NOT captured in last
      // snapshot + read flag is still false.
      // notifications[] is pre-sorted newest-first (by store listeners).
      const newlyAdded = notifications.filter(
        (n) => !prevIds.has(n.id) && !n.read,
      );

      // ─────────────────────────────────────────────────────────────
      // FIX #4: Settings toggles HARD KILL-SWITCHES.
      //   If notificationEnabled = OFF → zero delivery:
      //     NO system push  (dispatchSystemNotification short-circuits)
      //     NO in-app banner (we skip showBanner here)
      //     NO audio chime  (we check soundAlertEnabled)
      //   If notificationEnabled is ON but soundAlertEnabled = OFF:
      //     → system/APK notifications forced silent + no WebAudio.
      // ─────────────────────────────────────────────────────────────
      if (newlyAdded.length > 0 && settings.notificationEnabled) {
        const latest: NotificationItem = newlyAdded[0];

        // (A) SYSTEM LEVEL PUSH (Android native shade / PWA browser / SW)
        //     — respects sound toggle (passed through opts).
        (async () => {
          try {
            const conf = typeof latest.confidence === 'number'
              ? (latest.confidence >= 1 ? latest.confidence.toFixed(2) : (latest.confidence * 100).toFixed(2))
              : '80.00';
            await dispatchSystemNotification(
              {
                title: `Baby crying: ${latest.cryClass}`,
                body: `${latest.date} ${latest.time} — Confidence ${conf}%`,
                tag: `cryingsense-${latest.id}`,
                url: '/pages/home/index',
                icon: '/static/images/icon-192.png',
                badge: '/static/images/icon-192.png',
                requireInteraction: false,
                data: {
                  firebaseId: latest.id,
                  cryClass: latest.cryClass,
                  confidence: conf,
                  timestamp: latest.timestamp,
                },
              },
              {
                notificationEnabledInSettings: settings.notificationEnabled,
                soundEnabledInSettings: settings.soundAlertEnabled,
              },
            );
          } catch (_) { /* best-effort only */ }
        })();

        // (B) IN-APP GLASSMORPHIC BANNER (renders OVER EVERY PAGE
        //     because InAppNotificationBanner is rendered in app.tsx
        //     ROOT). Global showBanner() action manages timers / dedupe.
        showBanner(latest);

        // (C) SOFT WEB AUDIO CHIME — C5 then G5 sine tones, gentle
        //     (-23 dBFS so never startling baby if near). 100% OFF
        //     when soundAlertEnabled toggle is OFF.
        try {
          if (settings.soundAlertEnabled && typeof Audio !== 'undefined' && typeof window !== 'undefined') {
            const C = 523.25, G = 783.99;
            try {
              const w = (window as any).webkitAudioContext
                ? new (window as any).webkitAudioContext()
                : new (window as any).AudioContext();
              const gain = w.createGain();
              gain.gain.value = 0.07;
              gain.connect(w.destination);
              const playTone = (hz: number, at: number, dur: number) => {
                const o = w.createOscillator();
                o.type = 'sine';
                o.frequency.value = hz;
                const g = w.createGain();
                g.gain.setValueAtTime(0, w.currentTime + at);
                g.gain.linearRampToValueAtTime(0.09, w.currentTime + at + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, w.currentTime + at + dur);
                o.connect(g);
                g.connect(gain);
                o.start(w.currentTime + at);
                o.stop(w.currentTime + at + dur + 0.02);
              };
              playTone(C, 0.0, 0.18);
              playTone(G, 0.2, 0.22);
            } catch (_) { /* audio unsupported, ignore */ }
          }
        } catch (_) { /* ignore */ }
      }

      // Snapshot baseline for NEXT render. MUST run even if no new notifs
      // so toggling settings → off doesn't cause "missed" notifs when
      // user re-enables.
      prevNotifIdsRef.current = currentIds;
    } catch (e) {
      console.warn('[App] global notification effect error', e);
    }
  }, [
    notifications,
    settings.notificationEnabled,
    settings.soundAlertEnabled,
    showBanner,
  ]);

  // Runs ONCE when the app mounts (initial page load, splash → home).
  useEffect(() => {
    // Step 1: Hydrate zustand store from offline storage (profile,
    // settings, cached notifications, cached detections).
    loadFromStorage();
    // Step 2: Wire Firebase RTDB listeners — every new child written
    // to /detections, /notifications, cryingsense/predictions or
    // /device/status updates the zustand store automatically, which
    // in turn re-renders Home / History / Notification Center.
    initFirebase();
    // Step 3: Apply dark mode class to the <page> element immediately
    // so user-preferred theme renders on first paint (no flash of
    // light mode).
    if (settings.darkModeEnabled && typeof document !== 'undefined') {
      try {
        const page = document.querySelector('page') || document.body;
        page.classList.add('dark-mode');
      } catch (e) {}
    }

    // Step 4: Push infra — run async, NEVER block the first paint.
    // If any step fails we silently ignore (the user still gets
    // in-app banners / audio beeps, we just can't write to the
    // system notification shade).
    (async () => {
      try {
        if (typeof window !== 'undefined') {
          // 4a. CAPACITOR ANDROID APK: create channel + ask for
          //     POST_NOTIFICATIONS permission when Notifications are
          //     currently ON in Settings. H5/web: instant no-op (returns
          //     false). Placed BEFORE registerServiceWorker so native
          //     users never hit file:// serviceWorker warnings.
          await initializeNativeNotifications(settings.notificationEnabled);

          // 4b. Register /sw.js (copied to dist/ root on every build
          // via config/index.ts CopyPlugin). This worker stays alive
          // for ~30s-5min after the tab is hidden and lets us call
          // registration.showNotification() even when the user has
          // left CryingSense to check another app / locked the
          // screen. Inside the native APK this is a no-op (skipped
          // by isNativeCapacitor() guard inside the function).
          await registerServiceWorker();

          // 4c. Ask browser / native permission exactly once. If user
          // already clicked "Allow/Deny" this returns immediately and
          // never re-prompts. On native APK: translates to
          // LocalNotifications.requestPermissions() which triggers the
          // Android 13 POST_NOTIFICATIONS dialog.
          if (settings.notificationEnabled) {
            await requestNotificationPermission();
          }

          // 4d. FCM BACKGROUND / KILLED-APP PUSH NOTIFICATIONS.
          //     Registers this device with Google Play Services → FCM,
          //     receives a per-device fcmToken, and persists it into
          //     /baby/profile/fcmToken (via updateBabyProfile which
          //     writes to zustand + Taro storage + Firebase RTDB).
          //     The IoT / Python detection side can then send an FCM
          //     "data-message" straight to this token — the phone
          //     wakes up, displays a system shade notification, and
          //     tapping it opens the analysis result modal on Home.
          //     Falls back silently if the native plugin isn't
          //     available (e.g., H5 builds, google-services.json
          //     missing) — all 4 existing paths still work unchanged.
          await initializePushNotifications({
            enabledInSettings: settings.notificationEnabled,
            onTokenReceived: (tok: string) => {
              try {
                updateBabyProfile({ fcmToken: tok } as any);
              } catch (_) { /* best-effort */ }
            },
            onPushTap: (data: Record<string, any>) => {
              try {
                if (data && typeof data.firebaseId === 'string') {
                  openAnalysisById(data.firebaseId);
                }
              } catch (_) { /* ignore */ }
              try {
                Taro.redirectTo({ url: '/pages/home/index' });
              } catch (_) { /* already on Home */ }
            },
            onPushReceived: (data: Record<string, any>) => {
              try {
                // Sound chime — consistent with in-app detection path
                if (
                  settings.soundAlertEnabled &&
                  typeof Audio !== 'undefined' &&
                  typeof window !== 'undefined'
                ) {
                  const C = 523.25, G = 783.99;
                  try {
                    const w = (window as any).webkitAudioContext
                      ? new (window as any).webkitAudioContext()
                      : new (window as any).AudioContext();
                    const gain = w.createGain();
                    gain.gain.value = 0.07;
                    gain.connect(w.destination);
                    const playTone = (hz: number, at: number, dur: number) => {
                      const o = w.createOscillator();
                      o.type = 'sine';
                      o.frequency.value = hz;
                      o.connect(gain);
                      o.start(at);
                      o.stop(at + dur);
                    };
                    const now = w.currentTime;
                    playTone(C, now + 0.00, 0.22);
                    playTone(G, now + 0.18, 0.28);
                  } catch (_) { /* ignore chime */ }
                }
                // Show in-app banner for this push if we can resolve
                // the referenced firebaseId to a notification/detection
                // record (so users get the same glassmorphic UX as
                // in-app detections even for FCM-delivered pushes).
                if (data && typeof data.firebaseId === 'string') {
                  try {
                    const s = useAppStore.getState();
                    const all = [
                      ...s.notifications,
                      ...s.detections,
                    ];
                    const m = all.find((x: any) => x.id === data.firebaseId);
                    if (m) showBanner(m as any);
                  } catch (_) { /* ignore */ }
                }
              } catch (_) { /* best-effort overall */ }
            },
          });
        }
      } catch (_) { /* ignore: notif infra best-effort only */ }
    })();

    // Cleanup when App unmounts (rare on H5/PWA, but good hygiene):
    // detach all Firebase onValue listeners so we don't leak sockets.
    return () => {
      try { detachFirebase(); } catch (_) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // useDidShow = Taro's equivalent of `visibilitychange` → visible,
  // or Capacitor's `resume` lifecycle event. Every time user comes
  // back to CryingSense we refresh the device's online status.
  //
  // FIX (Sep 25): REMOVED the stale `loadFromStorage()` call from this
  // callback. This was the #1 cause of "phone restart → date changed,
  // records duplicated, I see records not from Firebase" bug — when
  // the user resumed the app after 2h, this call ran storage.getSync
  // on NOTIFICATIONS/DETECTIONS keys which had a 2-hour-old snapshot
  // and OVERWROTE the live values that Firebase listeners had just
  // freshly populated with ground-truth RTDB data.
  // With `loadFromStorage` removed here, on resume only the online
  // dot status refreshes, while the already-attached Firebase RTDB
  // listeners are the single source of truth.
  useDidShow(() => {
    try {
      Taro.getNetworkType?.({
        success: (res: any) => {
          setOnline(res.networkType !== 'none');
        },
      });
    } catch (e) {
      console.error('[App] network check error', e);
    }
  });

  // useDidHide = app sent to background. We don't do anything here
  // (the SW keeps notifications alive without JS running in page).
  useDidHide(() => {});

  // ──────────────────────────────────────────────────────────────────
  // GLOBAL RENDERING (ROOT overlay — sits on TOP of EVERY page):
  //   1. InAppNotificationBanner — cry alert glassmorphic slide-down
  //   2. Toast — save / delete / save-profile / confirm messages
  // Before this fix: each page rendered its OWN Toast and only Home
  // rendered the banner. Now: 1 instance globally, every screen gets
  // both overlays (no duplicates).
  // ──────────────────────────────────────────────────────────────────
  return (
    <>
      {props.children}
      <InAppNotificationBanner
        item={bannerItem}
        visible={bannerVisible}
        darkMode={darkMode}
        onClick={() => {
          if (!bannerItem) return;
          try { markNotificationRead(bannerItem.id); } catch (_) { /* ignore */ }
          hideBanner();
          openAnalysis(bannerItem);
          try {
            Taro.redirectTo({ url: '/pages/home/index' });
          } catch (_) { /* ignore — already on Home */ }
        }}
        onClose={() => {
          // User clicked × — just close banner, still counts as unread
          // so it appears in the Notification bell list.
          hideBanner();
        }}
      />
      <Toast
        visible={!!toast?.visible}
        message={toast?.message || ''}
        type={(toast?.type as any) ?? 'success'}
      />
    </>
  );
}

export default App;
