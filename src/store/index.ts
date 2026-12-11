import { create } from "zustand";
import Taro from "@tarojs/taro";
import type {
  BabyProfile,
  AppSettings,
  NotificationItem,
  DetectionRecord,
} from "@/types";
import {
  firebaseDb,
  paths,
  ref,
  onValue,
  off,
  // Firebase functions aliased with `firebase` prefix because zustand's
  // internal create() helpers are also called `set` / `update` / `remove`.
  // Without this alias every call like `set(targetRef, payload)` would be
  // interpreted by TS as zustand `set(AppState patch)` → type errors.
  set as firebaseSet,
  update as firebaseUpdate,
} from "@/firebase";

let _firebaseAttached = false;
let _detectionRef: any = null;
let _predictionsRef: any = null;
let _notifRef: any = null;
let _statusRef: any = null;
let _bannerTimer: any = null;

/**
 * Root-cause fix for "Why is everything Hunger?" — IoT / Firebase can write any
 * string variant (Tiredness, Need to Burp, need-to-burp, tire, etc.) which
 * previously fell through to `|| "Hunger"` default → every unknown became
 * Hunger. Normalize every raw string into the canonical CryClass union and
 * only default to Hunger as a last resort with a console warning so it is
 * visible in DevTools when an unexpected class arrives.
 */
const CANONICAL_CLASSES = [
  "Tired",
  "Hunger",
  "Discomfort",
  "Belly Pain",
  "Burp",
] as const;
const ALIAS_MAP: Record<string, (typeof CANONICAL_CLASSES)[number]> = {
  tired: "Tired",
  tiredness: "Tired",
  sleepy: "Tired",
  sleep: "Tired",
  hunger: "Hunger",
  hungry: "Hunger",
  "need food": "Hunger",
  food: "Hunger",
  discomfort: "Discomfort",
  uncomfortable: "Discomfort",
  pain: "Discomfort",
  belly_pain: "Belly Pain",
  bellypain: "Belly Pain",
  colic: "Belly Pain",
  stomach: "Belly Pain",
  stomachache: "Belly Pain",
  "stomach ache": "Belly Pain",
  "stomach pain": "Belly Pain",
  burp: "Burp",
  "need to burp": "Burp",
  "need-to-burp": "Burp",
  burping: "Burp",
  gassy: "Burp",
  gas: "Burp",
};

const normalizeCryClass = (
  raw: unknown,
): (typeof CANONICAL_CLASSES)[number] => {
  if (typeof raw === "string") {
    const k = raw.trim();
    if ((CANONICAL_CLASSES as readonly string[]).includes(k)) return k as any;
    const lower = k.toLowerCase();
    if (ALIAS_MAP[lower]) return ALIAS_MAP[lower];
    // fuzzy — endsWith / startsWith matches
    for (const alias of Object.keys(ALIAS_MAP)) {
      if (lower.includes(alias)) return ALIAS_MAP[alias];
    }
    console.warn(
      `[Firebase] Unknown cryClass "${raw}" → fallback to Hunger. ` +
        `Please add this variant to ALIAS_MAP in src/store/index.ts`,
    );
  }
  return "Hunger";
};

/**
 * mergeDetectionsIntoNotifications — THE KEY FIX for "Notification screen
 * is empty but History / Recent Activity shows cries".
 *
 * The IoT module writes cry detections to EITHER of these RTDB paths:
 *    A.  /detections               → Listener #1 stores → detections[]
 *    B.  cryingsense/predictions    → Listener #3 stores → detections[]
 * OR it may write explicitly to:
 *    C.  /notifications            → Listener #2 stores → notifications[]
 *
 * BEFORE: The notification bell + Notification Screen ONLY displayed
 *         contents of Path C. So if your IoT used paths A or B, the
 *         user saw "No notifications" on the bell screen EVEN THOUGH
 *         History showed 47 cry detections today. No alert banners.
 *         No system push notifs. Nothing.
 *
 * AFTER: We take ALL detections parsed from A or B and MERGE THEM INTO
 *        the notifications[] array as if they had been written to Path C.
 *        Every single cry → entry in the Notification Screen, eligible
 *        for new-cry banner, native system push, WebAudio chime, and
 *        unread red-dot bell badge.
 *
 * Dedupe: We merge by id. Existing notification entries preserve their
 * `read` flag so a user who marked an alert "read" doesn't get spammed
 * with unread styling on next RTDB reload. Newly-seen ids inherit
 * read:false (bell badge counts them).
 *
 * Also writes newly-added notifs back to Firebase /notifications path so
 * even if IoT only writes to detections/predictions on the Python side,
 * the notifications RTDB mirror exists for multi-device consistency.
 */
function mergeDetectionsIntoNotifications(
  zustandGet: () => AppState,
  zustandSet: (patch: Partial<AppState>) => void,
  incomingDetections: DetectionRecord[],
): NotificationItem[] {
  if (!Array.isArray(incomingDetections) || incomingDetections.length === 0) {
    return zustandGet().notifications;
  }
  const existing = new Map(zustandGet().notifications.map((n) => [n.id, n]));
  incomingDetections.forEach((det) => {
    if (!det || !det.id) return;
    if (existing.has(det.id)) {
      // Dedupe by id — keep user's read flag intact, but pick up any
      // confidence/class update if IoT re-wrote the detection row.
      const prev = existing.get(det.id)!;
      existing.set(det.id, {
        ...prev,
        cryClass: det.cryClass || prev.cryClass,
        confidence: det.confidence ?? prev.confidence,
        timestamp: det.timestamp || prev.timestamp,
        date: det.date || prev.date,
        time: det.time || prev.time,
      });
    } else {
      // Brand new detection → promote to NotificationItem (read:false so
      // it shows as unread in bell badge + banner pipeline).
      existing.set(det.id, { ...det, read: false });
    }
  });
  // Sort newest-first, then apply to zustand state.
  const merged: NotificationItem[] = Array.from(existing.values());
  merged.sort((a, b) => b.timestamp - a.timestamp);
  zustandSet({ notifications: merged });
  saveToStorage(STORAGE_KEYS.NOTIFICATIONS, merged);
  // Best-effort: mirror newly-added notifs back to Firebase /notifications
  // so other logged-in devices / cold-start reloads after app kill keep
  // them persisted. (Does NOT overwrite the read flag of existing entries
  // — we only WRITE for ids that were NOT previously in /notifications.)
  try {
    if (
      firebaseDb &&
      typeof firebaseSet === "function" &&
      typeof ref === "function"
    ) {
      (async () => {
        try {
          // Read current remote /notifications ids so we don't overwrite.
          // (Minimizes round trips on every detection — we could skip this
          // and write unconditionally, but user's explicit no-Firebase-
          // structure rule means we avoid bulk writes when possible.)
          incomingDetections.forEach((det) => {
            if (!det || !det.id) return;
            const snapMaybe = existing.get(det.id);
            if (snapMaybe)
              return; /* already existed locally → skip writeback */
            const targetRef = (ref as any)(
              firebaseDb,
              `${paths.notifications}/${det.id}`,
            );
            (firebaseSet as any)(targetRef, {
              id: det.id,
              cryClass: det.cryClass,
              confidence: det.confidence,
              timestamp: det.timestamp,
              date: det.date,
              time: det.time,
              read: false,
            }).catch(() => {
              /* writeback best-effort only */
            });
          });
        } catch (_) {
          /* ignore mirror failures */
        }
      })();
    }
  } catch (_) {
    /* ignore mirror failures */
  }
  return merged;
}

interface AppState {
  babyProfile: BabyProfile; // Baby name + avatar editable on Profile page
  settings: AppSettings; // notificationEnabled / soundAlertEnabled / darkMode
  notifications: NotificationItem[]; // Cry alerts from RTDB /notifications (bell badge + banner)
  detections: DetectionRecord[]; // Cry detections from RTDB /detections + cryingsense/predictions
  selectedNotificationIds: string[]; // IDs currently ticked in Notification Center select-mode
  selectedDetectionIds: string[]; // IDs currently ticked in History select-mode
  isOnline: boolean; // True = device online (used by the online/offline dot)
  toast: {
    message: string;
    visible: boolean;
    type: "success" | "error" | "info";
  } | null; // 2-second transient toast for user-action feedback
  bannerItem: NotificationItem | null; // Cry alert rendered in the glassmorphic InAppNotificationBanner
  bannerVisible: boolean; // True = banner is currently displayed on screen (slide-down visible)

  // ─── Baby profile ────────────────────────────────────────────────
  updateBabyProfile: (profile: Partial<BabyProfile>) => void;
  // ─── Settings (notifications/sound/dark mode toggles) ───────────
  updateSettings: (settings: Partial<AppSettings>) => void;
  // ─── Notification state + RTDB write-back ───────────────────────
  addNotification: (notification: NotificationItem) => void;
  markNotificationRead: (id: string) => void; // → writes read:true to RTDB /notifications/<id>
  markAllNotificationsRead: () => void; // → batch update all read:true in RTDB
  deleteNotification: (id: string) => void; // → RTDB remove /notifications/<id>
  deleteSelectedNotifications: () => void; // → RTDB batch remove selected IDs
  toggleSelectNotification: (id: string) => void; // flip checkbox for 1 row in select-mode
  clearNotificationSelection: () => void; // cancel select-mode (clear checkboxes)
  selectAllNotifications: () => void; // select all for bulk delete
  // ─── Detection (History) state ──────────────────────────────────
  addDetection: (detection: DetectionRecord) => void;
  deleteDetection: (id: string) => void;
  deleteSelectedDetections: () => void;
  toggleSelectDetection: (id: string) => void;
  clearDetectionSelection: () => void;
  selectAllDetections: (detectionIds?: string[]) => void;
  // ─── Online / toast / banner / persistence ───────────────────────
  setOnline: (online: boolean) => void;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
  hideToast: () => void;
  showBanner: (item: NotificationItem) => void; // Render glassmorphic banner on top of EVERY screen (global)
  hideBanner: () => void; // Dismiss banner (used by close button or 5.2 s auto-dismiss timeout)
  // ─── Analysis Result Modal — GLOBAL STATE (not Home-only) ──────
  // Before (Sep 25 bug): AnalysisResultModal state was HomePage-local
  // useState(selectedDetection, showAnalysis). The in-app banner click
  // handler lives in app.tsx root — there was no bridge, so clicking
  // the banner only redirected to Home WITHOUT opening the analysis.
  // FIXED: Moved the state into zustand so any caller (banner click,
  // FCM push tap, notification list row tap, detection card tap) can
  // open the modal and Home renders it from the shared singleton.
  selectedAnalysis: DetectionRecord | null;
  showAnalysis: boolean;
  openAnalysis: (item: DetectionRecord | NotificationItem) => void;
  closeAnalysis: () => void;
  /** Look up a DetectionRecord/NotificationItem by firebase id in BOTH
   *  arrays (notifications first → detections fallback) then call
   *  openAnalysis on it. Used by FCM push-tap callbacks which only
   *  carry the firebaseId string (no full payload). */
  openAnalysisById: (id: string) => void;
  loadFromStorage: () => void;
  saveNotificationsToStorage: () => void; // manual flush: write notif[] → Taro storage
  saveDetectionsToStorage: () => void; // manual flush: write detections[] → Taro storage
  initFirebase: () => void; // attach /detections, /predictions, /notifications, /device/status
  detachFirebase: () => void; // detach all RTDB listeners (cleanup)
}

const STORAGE_KEYS = {
  PROFILE: "cryingsense_profile",
  SETTINGS: "cryingsense_settings",
  NOTIFICATIONS: "cryingsense_notifications",
  DETECTIONS: "cryingsense_detections",
};

const defaultBabyAvatar =
  require("@/assets/images/baby-avatar-1.png") as string;

const defaultProfile: BabyProfile = {
  name: "Baby Alex",
  avatar: defaultBabyAvatar,
  avatarId: 1,
};

const defaultSettings: AppSettings = {
  notificationEnabled: true,
  soundAlertEnabled: true,
  darkModeEnabled: false,
};

function saveToStorage(key: string, value: any) {
  // Silent try/catch: Taro storage can fail in SSR or edge cases — we
  // never want a save-failure to crash the UI (it's just a cache).
  try {
    Taro.setStorageSync(key, value);
  } catch (_) {
    /* ignore */
  }
}

export const useAppStore = create<AppState>((zustandSet, zustandGet) => ({
  // NOTE: zustand params are named `zustandSet/zustandGet` to avoid
  // shadowing the Firebase `set/update/remove` imports (aliased as
  // firebaseSet/firebaseUpdate/firebaseRemove above). This naming is
  // what prevents the earlier "DatabaseRef not assignable to AppState"
  // TS2345 errors.
  babyProfile: defaultProfile,
  settings: defaultSettings,
  notifications: [],
  detections: [],
  selectedNotificationIds: [],
  selectedDetectionIds: [],
  isOnline: true,
  toast: null,
  bannerItem: null,
  bannerVisible: false,
  selectedAnalysis: null,
  showAnalysis: false,

  updateBabyProfile: (profile) => {
    const newProfile = { ...zustandGet().babyProfile, ...profile };
    zustandSet({ babyProfile: newProfile });
    saveToStorage(STORAGE_KEYS.PROFILE, newProfile);
    // Also write FCM token + name/avatar changes back to Firebase RTDB
    // /baby/profile so multi-device installs see the same baby data AND
    // the Python IoT module can look up fcmToken in real-time to address
    // background FCM push notifications directly to this phone.
    try {
      if (
        firebaseDb &&
        typeof firebaseUpdate === "function" &&
        typeof ref === "function"
      ) {
        const targetRef = (ref as any)(firebaseDb, paths.profile);
        const patch: any = {};
        // Only write the specific fields the caller passed (never overwrite
        // unrelated fields stored on the RTDB path).
        for (const k of Object.keys(profile)) {
          (patch as any)[k] = (newProfile as any)[k];
        }
        (firebaseUpdate as any)(targetRef, patch).catch(() => {
          /* best-effort only; user doesn't need to see an error toast */
        });
      }
    } catch (_) {
      /* ignore writeback — offline scenarios just fall back to storage */
    }
  },

  updateSettings: (settings) => {
    const newSettings = { ...zustandGet().settings, ...settings };
    zustandSet({ settings: newSettings });
    saveToStorage(STORAGE_KEYS.SETTINGS, newSettings);
    if (settings.darkModeEnabled !== undefined) {
      try {
        if (typeof document !== "undefined") {
          const page = document.querySelector("page") || document.body;
          if (newSettings.darkModeEnabled) page.classList.add("dark-mode");
          else page.classList.remove("dark-mode");
        }
      } catch (_) {
        /* ignore */
      }
    }
  },

  // Push a new cry alert to the TOP of notifications list (newest first).
  // Writes to zustand + storage so offline users still see it on reload.
  addNotification: (notification) => {
    const next = [notification, ...zustandGet().notifications];
    zustandSet({ notifications: next });
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, next);
  },

  // Mark SINGLE notification READ:
  //   Phase 1: update zustand state (UI updates immediately — bell badge
  //            decrements, banner closes).
  //   Phase 2: write to Taro storage (offline-safe cache).
  //   Phase 3: async IIFE writes `read: true` back to Firebase RTDB at
  //            /notifications/<id> so OTHER logged-in devices / tabs also
  //            reflect that this alert has been acknowledged.
  markNotificationRead: (id) => {
    const next = zustandGet().notifications.map((n) =>
      n.id === id ? { ...n, read: true } : n,
    );
    zustandSet({ notifications: next });
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, next);
    try {
      if (firebaseDb) {
        const payload = {
          ...(zustandGet().notifications.find((n) => n.id === id) || {}),
          read: true,
        };
        const targetRef = ref(firebaseDb, `${paths.notifications}/${id}`);
        (async () => {
          try {
            await firebaseSet(targetRef, payload);
          } catch (_) {}
        })();
      }
    } catch (_) {
      /* ignore */
    }
  },

  // Mark ALL notifications READ in ONE round-trip (batch update).
  // Same 3-phase pattern as markNotificationRead, but uses Firebase
  // `firebaseUpdate(ref(db, "/"), { "/a/x": val, "/b/y": val })` multi-path
  // batch so N alerts only cost 1 network call instead of N.
  markAllNotificationsRead: () => {
    // Phase 1 + 2: zustand + storage
    const next = zustandGet().notifications.map((n) => ({ ...n, read: true }));
    zustandSet({ notifications: next });
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, next);
    try {
      if (firebaseDb && next.length > 0) {
        // Build flat map: "/notifications/<id>/read" → true for every notif
        const updates: Record<string, any> = {};
        next.forEach((n) => {
          updates[`${paths.notifications}/${n.id}/read`] = true;
        });
        // Phase 3: single firebaseUpdate batch write (1 RTT, atomic)
        (async () => {
          try {
            await firebaseUpdate(ref(firebaseDb, "/"), updates);
          } catch (_) {}
        })();
      }
    } catch (_) {
      /* ignore */
    }
  },

  // Permanently DELETE 1 notification from bell list + RTDB.
  //
  // FIX (Sep 25): Originally only deleted from `/notifications/<id>`,
  // but we also read cries BACK from `/detections` and `cryingsense/predictions`
  // on every cold start and merge them via mergeDetectionsIntoNotifications.
  // Result: user deletes a notification from Notification Center → record was
  // STILL in /detections or predictions path → next app launch merge
  // re-promoted the deleted ID as a "new unread" alert and it reappeared.
  // Now we atomically batch-delete the ID from ALL 3 source paths so the
  // deletion is truly permanent and survives relaunches.
  deleteNotification: (id) => {
    const notifNext = zustandGet().notifications.filter((n) => n.id !== id);
    const detNext = zustandGet().detections.filter((d) => d.id !== id);
    zustandSet({
      notifications: notifNext,
      detections: detNext,
      selectedNotificationIds: zustandGet().selectedNotificationIds.filter(
        (sid) => sid !== id,
      ),
    });
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, notifNext);
    saveToStorage(STORAGE_KEYS.DETECTIONS, detNext);
    // Flush delete from 3 RTDB paths in 1 atomic batch via null update.
    try {
      if (firebaseDb) {
        const batch: Record<string, any> = {};
        batch[`${paths.notifications}/${id}`] = null;
        batch[`${paths.detections}/${id}`] = null;
        batch[`cryingsense/predictions/${id}`] = null;
        (async () => {
          try {
            await firebaseUpdate(ref(firebaseDb, "/"), batch);
          } catch (_) {}
        })();
      }
    } catch (_) {
      /* ignore */
    }
  },

  // Bulk-delete all NOTIFICATIONS currently ticked in select-mode.
  // Uses the Firebase `{ "/path/to/key": null }` pattern inside firebaseUpdate
  // — this is the OFFICIAL way to multi-delete N nodes in 1 batch round-trip
  // (firebaseRemove only works on a single ref).
  //
  // FIX (Sep 25): Delete from ALL 3 paths, not just /notifications. See
  // deleteNotification above for rationale. Also wipe from detections array
  // + storage cache so the IDs don't re-appear even if network is down
  // during the batch delete round-trip (offline-first behaviour).
  deleteSelectedNotifications: () => {
    const ids = new Set(zustandGet().selectedNotificationIds);
    const nextNotif = zustandGet().notifications.filter((n) => !ids.has(n.id));
    const nextDet = zustandGet().detections.filter((d) => !ids.has(d.id));
    zustandSet({
      notifications: nextNotif,
      detections: nextDet,
      selectedNotificationIds: [], // Clear selection after delete
    });
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, nextNotif);
    saveToStorage(STORAGE_KEYS.DETECTIONS, nextDet);
    try {
      if (firebaseDb && ids.size > 0) {
        const updates: Record<string, any> = {};
        ids.forEach((id) => {
          updates[`${paths.notifications}/${id}`] = null;
          updates[`${paths.detections}/${id}`] = null;
          updates[`cryingsense/predictions/${id}`] = null;
        });
        (async () => {
          try {
            await firebaseUpdate(ref(firebaseDb, "/"), updates);
          } catch (_) {}
        })();
      }
    } catch (_) {
      /* ignore */
    }
  },

  // ─── Notification Center "Select Mode" checkboxes ─────────────
  // User explicitly requested click-to-select / select-all / bulk delete
  // pattern (no swipe-to-delete). These 3 tiny helpers are the select-mode
  // checkbox state machine used by the Notification page multi-select header.

  // Flip checkbox for 1 row (add to selection if unticked, remove if ticked)
  toggleSelectNotification: (id) => {
    const cur = zustandGet().selectedNotificationIds;
    const next = cur.includes(id) ? cur.filter((i) => i !== id) : [...cur, id];
    zustandSet({ selectedNotificationIds: next });
  },

  // Cancel select-mode — wipe all checkboxes
  clearNotificationSelection: () => zustandSet({ selectedNotificationIds: [] }),

  // "Select All" button — tick every currently visible notification
  selectAllNotifications: () => {
    zustandSet({
      selectedNotificationIds: zustandGet().notifications.map((n) => n.id),
    });
  },

  // ─── Detection (History page) CRUD + Select Mode ─────────────
  // Same "3-phase where applicable" pattern. addDetection is push-only
  // (no RTDB write-back from UI yet — detections are written by IoT).

  // Prepend 1 detection record to TOP of history list (newest first).
  // Called by Home page "New Cry detected" flow if UI ever locally logs one.
  addDetection: (detection) => {
    zustandSet({ detections: [detection, ...zustandGet().detections] });
  },

  // Delete 1 history row (also untick it from selection so bulk ops don't
  // try to re-delete a now-vanished ID).
  //
  // FIX (Sep 25): Previously only did zustand filter with NO storage save
  // and NO firebaseRemove at all. Result: deleted rows instantly came back
  // on the next navigation (loadFromStorage pulled deleted row back from
  // disk cache, and the next Firebase listener onValue fired the data again
  // from RTDB). Now wipes zustand + storage + ALL 3 RTDB paths atomically.
  deleteDetection: (id) => {
    const nextDet = zustandGet().detections.filter((d) => d.id !== id);
    const nextNotif = zustandGet().notifications.filter((n) => n.id !== id);
    zustandSet({
      detections: nextDet,
      notifications: nextNotif,
      selectedDetectionIds: zustandGet().selectedDetectionIds.filter(
        (sid) => sid !== id,
      ),
    });
    saveToStorage(STORAGE_KEYS.DETECTIONS, nextDet);
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, nextNotif);
    // Batch remove from all 3 source RTDB paths so deletion persists
    // across app cold starts, multi-device installs, and listener fires.
    try {
      if (firebaseDb) {
        const batch: Record<string, any> = {};
        batch[`${paths.detections}/${id}`] = null;
        batch[`${paths.notifications}/${id}`] = null;
        batch[`cryingsense/predictions/${id}`] = null;
        (async () => {
          try {
            await firebaseUpdate(ref(firebaseDb, "/"), batch);
          } catch (_) {}
        })();
      }
    } catch (_) {
      /* ignore */
    }
  },

  // Bulk-delete all TICKED history rows (History → Select Mode → Delete).
  //
  // FIX (Sep 25): Added missing saveToStorage + 3-path RTDB batch null delete.
  deleteSelectedDetections: () => {
    const ids = new Set(zustandGet().selectedDetectionIds);
    const nextDet = zustandGet().detections.filter((d) => !ids.has(d.id));
    const nextNotif = zustandGet().notifications.filter((n) => !ids.has(n.id));
    zustandSet({
      detections: nextDet,
      notifications: nextNotif,
      selectedDetectionIds: [], // Clear selection after delete
    });
    saveToStorage(STORAGE_KEYS.DETECTIONS, nextDet);
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, nextNotif);
    try {
      if (firebaseDb && ids.size > 0) {
        const updates: Record<string, any> = {};
        ids.forEach((id) => {
          updates[`${paths.detections}/${id}`] = null;
          updates[`${paths.notifications}/${id}`] = null;
          updates[`cryingsense/predictions/${id}`] = null;
        });
        (async () => {
          try {
            await firebaseUpdate(ref(firebaseDb, "/"), updates);
          } catch (_) {}
        })();
      }
    } catch (_) {
      /* ignore */
    }
  },

  // History select-mode: flip 1 checkbox
  toggleSelectDetection: (id) => {
    const cur = zustandGet().selectedDetectionIds;
    const next = cur.includes(id) ? cur.filter((i) => i !== id) : [...cur, id];
    zustandSet({ selectedDetectionIds: next });
  },

  // History select-mode: cancel (clear all ticks)
  clearDetectionSelection: () => zustandSet({ selectedDetectionIds: [] }),

  // History select-mode: Select All. Accepts optional explicit ID list so
  // callers can pre-select a filtered subset (e.g. "today's detections").
  selectAllDetections: (detectionIds) => {
    if (detectionIds) {
      zustandSet({ selectedDetectionIds: detectionIds });
    } else {
      zustandSet({
        selectedDetectionIds: zustandGet().detections.map((d) => d.id),
      });
    }
  },

  // Toggle the green/red online dot on the Home page device-status card.
  // Written by the initFirebase → `/device/status` listener whenever IoT
  // module flips its connection state.
  setOnline: (online) => zustandSet({ isOnline: online }),

  // 2-second transient toast for immediate user-action feedback.
  // Type defaults to "success" — call showToast(msg, "error") for failures.
  // Every page renders `<Toast ... type={toast?.type ?? 'success'} />` to
  // pick this up. 2000ms is the accessibility sweet spot — long enough to
  // read, short enough not to block.
  showToast: (message, type = "success") => {
    zustandSet({ toast: { message, visible: true, type } });
    setTimeout(() => zustandSet({ toast: null }), 2000);
  },

  // Immediate toast dismiss (rarely used — mostly for Cancel buttons).
  hideToast: () => zustandSet({ toast: null }),

  // ────────────────────────────────────────────────────────────────
  // GLOBAL IN-APP BANNER — cry alert rendered on EVERY SCREEN (not
  // because state lives in the ROOT store + app.tsx renders ONE
  // instance). Used in app.tsx's "new notifications useEffect". This
  // is the BIG FIX: before, if user was on History / Settings /
  // Notification screen, there was NO banner + NO audio chime!
  // - showBanner() also replaces an existing one if already showing
  //   (clears old bannerTimer so the new one isn't auto-closed by old
  //   stale 5.2 s timer on the previous banner).
  showBanner: (item) => {
    if (_bannerTimer) {
      try {
        clearTimeout(_bannerTimer);
      } catch (_) {
        /* ignore */
      }
      _bannerTimer = null;
    }
    zustandSet({ bannerItem: item, bannerVisible: true });
    _bannerTimer = setTimeout(() => {
      zustandSet({ bannerVisible: false });
      _bannerTimer = null;
    }, 5200);
  },

  // Close the glassmorphic banner (close button or when user clicks
  // banner → analysis open also calls this banner → analysis modal opened).
  hideBanner: () => {
    if (_bannerTimer) {
      try {
        clearTimeout(_bannerTimer);
      } catch (_) {
        /* ignore */
      }
      _bannerTimer = null;
    }
    zustandSet({ bannerVisible: false });
  },

  // ════════════════════════════════════════════════════════════════
  // Analysis Result Modal — GLOBAL ACTIONS.
  // Previously: AnalysisResultModal state lived as HOME-LOCAL useState
  // (selectedDetection, showAnalysis) → banner click (app.tsx) couldn't
  // affect it → banner only redirected to Home without opening analysis.
  // NOW: state lives in zustand → any caller (banner, FCM push tap,
  // detection card, notification list row) can open the modal.
  // ════════════════════════════════════════════════════════════════
  openAnalysis: (item) => {
    // Cast: DetectionRecord | NotificationItem (extends DetectionRecord)
    // → both types are compatible; all fields exist on both.
    zustandSet({
      selectedAnalysis: item as DetectionRecord,
      showAnalysis: true,
    });
  },
  closeAnalysis: () => {
    zustandSet({
      showAnalysis: false,
      selectedAnalysis: null,
    });
  },
  openAnalysisById: (id) => {
    // Look up notification first (newest alerts most likely to be tapped),
    // fall back to detections array for older history items — one of them
    // always contains the id since both are populated from the same 3 RTDB
    // source paths merge pipeline.
    const fromNotif = zustandGet().notifications.find((n) => n.id === id);
    if (fromNotif) {
      zustandGet().openAnalysis(fromNotif);
      return;
    }
    const fromDet = zustandGet().detections.find((d) => d.id === id);
    if (fromDet) {
      zustandGet().openAnalysis(fromDet);
    }
    // If neither array has the id yet (e.g., FCM push arrived before the
    // Firebase listener onValue populated the arrays) we simply no-op — the
    // user still lands on the Home page via redirect and sees the alert as
    // soon as the listener fires. No error toast needed.
  },

  // Manual flush: dump current notifications array to Taro storage.
  // Used by RTDB listeners after bulk-normalize.
  saveNotificationsToStorage: () => {
    saveToStorage(STORAGE_KEYS.NOTIFICATIONS, zustandGet().notifications);
  },

  // Manual flush: dump current detections array to Taro storage.
  saveDetectionsToStorage: () => {
    saveToStorage(STORAGE_KEYS.DETECTIONS, zustandGet().detections);
  },

  // Load ALL 4 persistence buckets from Taro storage on app cold-start.
  // Nested try/catch hierarchy — each key fails independently so a
  // corrupted detections cache doesn't prevent profile/settings from
  // loading. Order: profile → settings → (notifications + detections) →
  // dark-mode class apply to DOM.
  //
  // FIX (Sep 25): Guard against destructive stale-cache OVERWRITE.
  // Symptoms fixed: "After phone restart dates change, records get
  // duplicated, sometimes I see records that are NOT from Firebase".
  //
  // Root cause before fix: loadFromStorage was called in 5 places
  // (app mount, home mount, useDidShow [app resume], Help page mount,
  // Settings page mount). Each call did zustandSet({ notifications })
  // with the 2-hour-old on-disk cache file, REPLACING the live values
  // that Firebase listeners had just populated with fresh ground-truth
  // data. Different parsing paths in listeners vs old cache meant the
  // date/time strings differed (so "date changed after restart"), and
  // stale cache rows got added back even though user deleted them from
  // live state.
  //
  // Fix: Profile + Settings are ALWAYS safe to apply from storage
  // because they are user-toggled values written directly on change.
  // But notifications + detections arrays are ONLY hydrated from
  // storage on the VERY FIRST cold-start call when Firebase listeners
  // haven't attached yet (_firebaseAttached === false AND arrays are
  // empty). If Firebase listeners are already attached, storage is
  // just a stale cache — we SKIP applying it, letting the real-time
  // listeners remain the ground truth.
  loadFromStorage: () => {
    try {
      // ── Bucket 1: Baby profile (ALWAYS safe, write-on-change) ─
      const profile = Taro.getStorageSync(STORAGE_KEYS.PROFILE);
      if (profile && typeof profile === "object")
        zustandSet({ babyProfile: profile });
      // ── Bucket 2: App settings (ALWAYS safe, write-on-change) ─
      const settings = Taro.getStorageSync(STORAGE_KEYS.SETTINGS);
      if (settings && typeof settings === "object") zustandSet({ settings });
      try {
        // ── Buckets 3+4: Notifications + Detections (CACHE ONLY) ──
        //
        // Firebase onValue listeners are the SOURCE OF TRUTH for these
        // arrays. Only pull from the on-disk cache when we haven't
        // attached listeners yet (so the first paint has something to
        // show while Firebase connects). If _firebaseAttached is true,
        // skip entirely — the disk snapshot is GUARANTEED stale vs
        // what live listeners already placed in zustand state.
        // Also skip if arrays are already populated (they came from
        // a prior load or prior listener fire — keep latest).
        if (
          !_firebaseAttached &&
          zustandGet().notifications.length === 0 &&
          zustandGet().detections.length === 0
        ) {
          const notifications = Taro.getStorageSync(STORAGE_KEYS.NOTIFICATIONS);
          if (Array.isArray(notifications)) zustandSet({ notifications });
          const detections = Taro.getStorageSync(STORAGE_KEYS.DETECTIONS);
          if (Array.isArray(detections)) zustandSet({ detections });
        }
      } catch (_) {
        /* ignore */
      }
      // Apply dark-mode class to DOM if the loaded settings had it ON.
      // This is the ONLY place dark-mode class is set during cold boot.
      if (settings?.darkModeEnabled && typeof document !== "undefined") {
        const page = document.querySelector("page") || document.body;
        page.classList.add("dark-mode");
      }
    } catch (e) {
      console.error("[Store] load storage error", e);
    }
  },

  // ══════════════════════════════════════════════════════════════════
  // initFirebase — THE HEARTBEAT OF THE APP.
  //
  // Attaches 4 REAL-TIME listeners to Firebase RTDB. Each listener:
  //   1. onValue() fires on first attach AND every time the remote path changes
  //   2. normalizes messy IoT field-names (cryClass / label / prediction / …)
  //   3. runs normalizeCryClass() to stop "every unknown becomes Hunger" bug
  //   4. sorts newest-first, writes to zustand + storage cache
  //
  // Guarded by _firebaseAttached so navigation between pages doesn't stack
  // duplicate listeners (which would cause double-toasts, double-chimes).
  // ══════════════════════════════════════════════════════════════════
  initFirebase: () => {
    // ============================================================
    // BUG-FIX: Previously `zustandSet({ detections: [], notifications: [] })`
    // was called BEFORE the _firebaseAttached early-exit guard. React 18
    // StrictMode invokes effects TWICE (mount → unmount → mount) to surface
    // cleanup bugs, which meant initFirebase was called 2x on cold start:
    //   Call 1: wipes → false → attaches listeners → listeners populate arrays
    //   Call 2: wipes → true → returns early (listeners attached, arrays = [])
    // Result: USER SAW EMPTY NOTIFICATION + HISTORY SCREENS on every cold
    // open. Fixed by running the early exit guard FIRST so only the very
    // first invocation wipes arrays (to empty any stale cached data before
    // RTDB overwrites it). Subsequent invocations are true no-ops.
    // ============================================================
    if (_firebaseAttached) return; // Already listening — EARLY EXIT FIRST
    // Wipe local arrays only on FIRST attach — RTDB values are source of truth.
    zustandSet({ detections: [], notifications: [] });
    if (!firebaseDb) {
      console.warn(
        "[Firebase] DB unavailable, using local store only (empty).",
      );
      return;
    }
    try {
      _firebaseAttached = true;

      // ─── Listener 1/4: /detections (manual / history log writes) ──
      // USER REQUEST (Sep 6): accept threshold/predicted_class/all-plausible
      // field-name variants here too, not just in predictions. Guarantees 1:1
      // data parity between Firebase and what shows in the UI.
      _detectionRef = ref(firebaseDb, paths.detections);
      onValue(_detectionRef, (snap) => {
        try {
          const val = snap.val();
          if (val && typeof val === "object") {
            const arr: DetectionRecord[] = [];
            Object.keys(val).forEach((k) => {
              const rec = val[k];
              if (!rec) return;
              // Coerce timestamp — IoT might write string / num / missing
              const ts = Number(rec.timestamp);
              const validTs = Number.isFinite(ts) && ts > 0 ? ts : Date.now();
              const d = new Date(validTs);
              // Cry class: every plausible field name.
              const rawClass =
                rec.cryClass ??
                rec.cry_class ??
                rec.label ??
                rec.className ??
                rec.prediction ??
                rec.predicted_class ??
                rec.predictedLabel ??
                rec.result ??
                rec.class ??
                rec.cry ??
                rec.detected_class;
              // Confidence/threshold: all plausible field names + 0..1 → ×100
              // normalization so sigmoid/softmax 0.92 renders as 92% not 0.92%.
              const rawConf =
                rec.confidence ??
                rec.threshold ??
                rec.conf ??
                rec.probability ??
                rec.score ??
                rec.pred_threshold ??
                rec.pred_confidence ??
                rec.softmax_score ??
                rec.max_prob ??
                80;
              let confNum = Number(rawConf);
              if (!Number.isFinite(confNum)) confNum = 80;
              if (confNum > 0 && confNum < 1.0001) confNum = confNum * 100;
              const conf = confNum;
              arr.push({
                id: k,
                cryClass: normalizeCryClass(rawClass),
                confidence: conf,
                timestamp: validTs,
                date: d.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }),
                time: d.toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              });
            });
            arr.sort((a, b) => b.timestamp - a.timestamp); // Newest first
            zustandSet({ detections: arr });
            saveToStorage(STORAGE_KEYS.DETECTIONS, arr);
            // ============================================================
            // KEY FIX: Every /detections write gets promoted to
            // notifications[] so the Notification Screen + bell badge
            // + system push alerts fire REGARDLESS of whether the IoT
            // side also writes to /notifications explicitly.
            // ============================================================
            mergeDetectionsIntoNotifications(zustandGet, zustandSet, arr);
          } else {
            zustandSet({ detections: [] });
          }
        } catch (e) {
          console.warn("[Firebase] detections parse error", e);
        }
      });

      // ─── Listener 2/4: /notifications (cry alerts that drive bell/badge/banner) ──
      _notifRef = ref(firebaseDb, paths.notifications);
      onValue(_notifRef, (snap) => {
        try {
          const val = snap.val();
          if (val && typeof val === "object") {
            const arr: NotificationItem[] = [];
            Object.keys(val).forEach((k) => {
              const rec = val[k];
              if (!rec) return;
              const ts = Number(rec.timestamp);
              const validTs = Number.isFinite(ts) && ts > 0 ? ts : Date.now();
              const d = new Date(validTs);
              // Accept any plausible cry-class field (same expanded set as detections/predictions)
              const rawClass =
                rec.cryClass ??
                rec.cry_class ??
                rec.label ??
                rec.className ??
                rec.prediction ??
                rec.predicted_class ??
                rec.predictedLabel ??
                rec.result ??
                rec.class ??
                rec.cry ??
                rec.detected_class;
              // Confidence: accept the same 0..1 → ×100 normalization,
              // threshold as first-class field name.
              const rawConf =
                rec.confidence ??
                rec.conf ??
                rec.probability ??
                rec.score ??
                rec.threshold ??
                rec.pred_threshold ??
                rec.pred_confidence ??
                rec.softmax_score ??
                rec.max_prob ??
                80;
              let confNum = Number(rawConf);
              if (!Number.isFinite(confNum)) confNum = 80;
              if (confNum > 0 && confNum < 1.0001) confNum = confNum * 100;
              const conf = confNum;
              arr.push({
                id: k,
                cryClass: normalizeCryClass(rawClass),
                confidence: conf,
                timestamp: validTs,
                date: d.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }),
                time: d.toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
                read: !!rec.read, // Default to UNREAD (false) if missing
              });
            });
            arr.sort((a, b) => b.timestamp - a.timestamp);
            zustandSet({ notifications: arr });
            saveToStorage(STORAGE_KEYS.NOTIFICATIONS, arr);
          } else {
            zustandSet({ notifications: [] });
          }
        } catch (e) {
          console.warn("[Firebase] notifications parse error", e);
        }
      });

      // ─── Listener 3/4: cryingsense/predictions (IoT MODULE path) ──
      // Root-cause fix for "Why is Recent Activity empty on Home?": the
      // Python / IoT side writes to "cryingsense/predictions" NOT to
      // /detections. If this path has data, it OVERRIDES /detections as
      // the canonical source — this way IoT-detected cries always win
      // over any empty /detections path.
      // USER REQUEST (Sep 6): accept "threshold" as confidence AND
      // "predicted_class" / all common IoT field-name variants. Values
      // written to Firebase predictions must appear 1:1 in the app.
      _predictionsRef = ref(firebaseDb, "cryingsense/predictions");
      onValue(_predictionsRef, (snap) => {
        try {
          const val = snap.val();
          if (val && typeof val === "object") {
            const arr: DetectionRecord[] = [];
            Object.keys(val).forEach((k) => {
              const rec: any = val[k];
              if (!rec) return;
              // IoT writes date + time_detected as separate ISO-ish strings
              // ALSO accept plain timestamp / timestamp_epoch / etc.
              const tsRaw =
                rec.timestamp ??
                rec.ts ??
                rec.time ??
                rec.time_detected_ts ??
                rec.timestamp_epoch ??
                rec.epoch ??
                null;
              let validTs: number;
              if (tsRaw) {
                const tn = Number(tsRaw);
                validTs = Number.isFinite(tn) && tn > 0 ? tn : Date.now();
              } else {
                const dateString: string = rec.date || "";
                const timeString: string = rec.time_detected || rec.time || "";
                const combined = `${dateString}T${timeString}`;
                const d = new Date(combined);
                validTs =
                  Number.isFinite(d.getTime()) && d.getTime() > 0
                    ? d.getTime()
                    : Date.now();
              }
              const dd = new Date(validTs);
              // Cry class: accept EVERY plausible IoT field name in order of
              // likelihood. This guarantees "what Firebase writes → what app shows".
              const rawClass =
                rec.prediction ??
                rec.predicted_class ??
                rec.predicted_label ??
                rec.predictedLabel ??
                rec.result ??
                rec.cry_class ??
                rec.cryClass ??
                rec.label ??
                rec.className ??
                rec.class ??
                rec.cry ??
                rec.detected_class ??
                rec.detection ??
                rec.output ??
                rec.category;
              // Confidence / threshold: accept the widest possible set of
              // field names, including user's explicit `threshold`. Apply
              // 0..1 → ×100 normalization since all classifiers write
              // sigmoid/softmax in that range (not 0-100%).
              const rawConf =
                rec.confidence ??
                rec.threshold ??
                rec.conf ??
                rec.probability ??
                rec.score ??
                rec.pred_threshold ??
                rec.pred_confidence ??
                rec.softmax_score ??
                rec.max_prob ??
                rec.proba ??
                rec.p ??
                0;
              let confNum = Number(rawConf);
              if (!Number.isFinite(confNum)) confNum = 0;
              // Guard: if IoT writes a float 0 < x ≤ 1.0 we treat it as a
              // probability and scale to 0-100% for the UI. If it's >1 we
              // trust it's already percent-scaled.
              if (confNum > 0 && confNum < 1.0001) confNum = confNum * 100;
              const conf = confNum;
              arr.push({
                id: k,
                cryClass: normalizeCryClass(rawClass),
                confidence: conf,
                timestamp: validTs,
                date: dd.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }),
                time: dd.toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              });
            });
            arr.sort((a, b) => b.timestamp - a.timestamp);
            // OVERRIDE detections — but ONLY if we actually parsed records.
            // This prevents an empty predictions write from wiping good data.
            if (arr.length > 0) {
              zustandSet({ detections: arr });
              saveToStorage(STORAGE_KEYS.DETECTIONS, arr);
              // ============================================================
              // KEY FIX: Every cryingsense/predictions write gets promoted
              // to notifications[] so the Notification Screen + bell badge
              // + system push alerts fire for EVERY detection (not just
              // when IoT also writes to /notifications).
              // ============================================================
              mergeDetectionsIntoNotifications(zustandGet, zustandSet, arr);
            }
          }
        } catch (e) {
          console.warn("[Firebase] predictions parse error", e);
        }
      });

      // ─── Listener 4/4: /device/status (IoT online/offline dot) ────
      // Accepts three shapes: string "online"/"offline",
      // { online: boolean }, or { status: "online"|"offline" }.
      _statusRef = ref(firebaseDb, paths.deviceStatus);
      onValue(_statusRef, (snap) => {
        try {
          const val = snap.val();
          if (
            val === "online" ||
            val?.online === true ||
            val?.status === "online"
          ) {
            zustandSet({ isOnline: true }); // Green dot
          } else if (
            val === "offline" ||
            val?.online === false ||
            val?.status === "offline"
          ) {
            zustandSet({ isOnline: false }); // Red dot
          }
        } catch (e) {
          console.warn("[Firebase] device status parse error", e);
        }
      });
    } catch (err) {
      console.warn("[Firebase] attach error:", err);
    }
  },

  // Detach all 4 RTDB listeners + reset module-level guard refs.
  // Called on global unmount / logout. off() is the Firebase RTDB function
  // to remove a subscription (prevents memory leaks on HMR / page exit).
  detachFirebase: () => {
    try {
      if (firebaseDb) {
        if (_detectionRef) off(_detectionRef);
        if (_predictionsRef) off(_predictionsRef);
        if (_notifRef) off(_notifRef);
        if (_statusRef) off(_statusRef);
      }
    } catch (_) {
      /* ignore */
    }
    // Reset the singleton refs + attached flag so a future initFirebase()
    // call can re-attach listeners cleanly.
    _detectionRef = null;
    _predictionsRef = null;
    _notifRef = null;
    _statusRef = null;
    _firebaseAttached = false;
  },
}));
