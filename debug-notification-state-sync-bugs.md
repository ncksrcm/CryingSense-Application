# Debug Session: notification-state-sync-bugs  [OPEN]

**Created:** 2026-09-25
**User Symptoms Reported:**
1. **DELETE NOT PERSISTENT**: Deleted detections appear successful (toast says "Deleted") but after closing/reopening the app, deleted records reappear.
2. **FETCHING / DATE MUTATION**: After phone restart, data re-fetches from Firebase AND (a) dates change, (b) records get duplicated (sometimes >2 copies).
3. **NO BACKGROUND PUSH**: Cry detections only notify when the app is open/foreground. Must push to Samsung shade EVEN IF app is closed/killed/not-running.
4. **INCONSISTENT RECORDS**: Notification center sometimes shows records NOT coming from Firebase RTDB. (stale in-memory vs real source-of-truth).
5. **[NEW FEATURE REQUEST]**: Tapping an in-app notification modal (banner) → open AnalysisResultModal for that cry directly.

**Hypotheses (H1-H5 falsifiable):**
- H1: Delete action only removes from zustand in-memory `notifications[]` and/or localStorage, but NEVER calls `firebaseRemove()` on RTDB paths → RTDB still has record, next app-start `onValue()` fires and re-populates → deleted records reappear.
- H2: Cold-start listener callbacks (especially `/predictions` + `/detections` + merge helper) run twice under React18 StrictMode; or `mergeDetectionsIntoNotifications` lacks deep-equality dedupe (only dedupes by id across existing map but date gets regenerated inside callback via `new Date(ts).toLocaleDateString()` differently on each mount causing "date changed" symptom).
- H3: App uses ONLY reactive foreground listeners (`onValue` + `dispatchSystemNotification()` in Capacitor WebView) and has NO Firebase Cloud Messaging / native AlarmManager / WorkManager background wakeup. When app is killed by OS, listeners are gone → no push arrives on new cry.
- H4: Records NOT from Firebase = zustand state `notifications[]` has stale data from `loadFromStorage()` merged BEFORE Firebase listeners populate with RTDB ground-truth; merge logic concatenates storage+RTDB without id-de-dupe or does not REPLACE storage snapshot with fresh Firebase truth on every listener fire.
- H5: In-app banner onClick = `markNotificationRead + hideBanner + Taro.redirectTo(/pages/home/index)` only; does NOT emit a global event or set `selectedDetection` to show AnalysisResultModal (that state currently lives as HomePage-local `useState`, not in global zustand → no way to open from app.tsx banner click).

**Evidence Gates (per TRAE-debugger):**
- [ ] Step 2: Instrumentation logs (NO logic change) injected into: store delete actions, cold-start loadFromStorage + initFirebase guards, merge helper, banner click, Firebase listener onValue snapshots.
- [ ] Step 3: Debug Server running, user reproduces 4 scenarios on Galaxy A13 → collect logs.
- [ ] Step 4: Determine hypothesis H1/H2/H3/H4/H5 TRUE/FALSE by log evidence.
- [ ] Step 5: Minimal scoped fix per confirmed root cause(s).
- [ ] Step 6: Post-fix logs comparison.
- [ ] Step 7: User confirm via AskUserQuestion A/B/C/D.
- [ ] Step 8: (if A) Cleanup instrumentation + debug md + stop Debug Server.

**Files in scope (static read first, no edits yet):**
- src/store/index.ts (deleteNotification / deleteDetection / loadFromStorage / initFirebase order / mergeDetectionsIntoNotifications)
- src/utils/notifications.ts (Tier 0 native LN schedule.at; is there any alarm/workmanager/fcm here?)
- src/app.tsx (global banner onClick; cold-start effects order)
- src/pages/home/index.tsx (AnalysisResultModal local state — can banner click set this?)
- AndroidManifest.xml (merged) — RECEIVE_BOOT_COMPLETED, SCHEDULE_EXACT_ALARM present?

**Debug Server Log Path:** `trae-debug-log-notification-state-sync-bugs.ndjson`
**Env File:** `.dbg/notification-state-sync-bugs.env`
