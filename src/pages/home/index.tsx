import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, Image, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';
import BottomNav from '@/components/BottomNav';
import DetectionCard from '@/components/DetectionCard';
import AnalysisResultModal from '@/components/AnalysisResultModal';
import GraphModal from '@/components/GraphModal';
import { useAppStore } from '@/store';
import type { CryClass } from '@/types';
import { CLASS_LABELS } from '@/data';

const HOME_LOGO_SRC = require('@/assets/images/logo.png') as string;

/**
 * HomePage — the main landing screen after splash.
 *
 * Layout (top → bottom, non-scrollable header + scrollable cards):
 *   1. [FIXED / stagnant] InAppNotificationBanner — floats over top when a
 *      new cry alert arrives (inside app only; outside app uses system
 *      shade notifications instead).
 *   2. [FIXED / stagnant] Top arched logo card (logo left, bell right).
 *   3. [FIXED / stagnant] Frozen header — Hello card + Today's Insights
 *      (Recording / Top Need cards) + "Recent Activity / See all" row.
 *   4. [SCROLLABLE] Detection cards for today (max 10 shown → See all
 *      button jumps to History for full list).
 */
const HomePage: React.FC = () => {
  // ----- Zustand store slice (subscribe only to what we render) -----
  const {
    babyProfile,       // baby name + avatar shown in Hello card
    settings,          // notificationEnabled / soundAlertEnabled / darkMode
    notifications,     // incoming cry alerts (bell badge + banner)
    detections,        // all detections from Firebase RTDB /predictions
    setOnline,         // update online/offline dot state
    loadFromStorage,   // hydrate store from Taro.setStorageSync on mount
    initFirebase,      // ensure RTDB listeners are attached (defensive:
                       // initFirebase has singleton guard so repeat calls
                       // are true no-ops)
    selectedAnalysis,  // GLOBAL (was local useState before Sep 25 fix):
    showAnalysis,      //   analysis result modal currently opened for item
    openAnalysis,      //   — called when user taps a DetectionCard
    closeAnalysis,     //   — called when user clicks X / backdrop / done
  } = useAppStore();

  const darkMode = settings.darkModeEnabled;

  // ----- Modal UI state -----
  // GraphModal — 5-column bar graph, opens when user taps the Top Need card.
  const [showGraph, setShowGraph] = useState(false);

  /* =====================================================================
     Mount-time effect (runs once).
     1. Hydrate cached profile/settings/notifs/detections from storage so
        Home renders data immediately even if Firebase / internet is slow.
     2. Ensure Firebase RTDB listeners are attached (initFirebase() has
        singleton guard — 2nd invocation becomes a no-op).
     3. Check network type (Taro API) so the "online" dot reflects reality.
     ===================================================================== */
  useEffect(() => {
    loadFromStorage();
    initFirebase();
    try {
      Taro.getNetworkType({
        success: (res) => {
          setOnline(res.networkType !== 'none');
        },
      });
    } catch (e) {
      console.error('[Home] network error', e);
    }
  }, [loadFromStorage, initFirebase, setOnline]);

  /* =====================================================================
     DERIVED DATA (useMemo — only re-compute when deps change, not on
     every re-render of unrelated state like bannerVisible / showAnalysis)
     NOTE: New cry notification effect (banner + push + audio chime) has
     MOVED TO app.tsx (root-level, always mounted) so it fires on EVERY
     screen — not only Home.
     ===================================================================== */

  // All detections whose timestamp falls on today (local midnight boundary
  // via Date.toDateString()). Powers "Recording" count, "Top Need", and
  // the Insights bar-chart graph.
  const todayDetections = useMemo(() => {
    const today = new Date().toDateString();
    return detections.filter((d) => new Date(d.timestamp).toDateString() === today);
  }, [detections]);

  // "Top Need" — class with highest count today (defaults to "Hunger" = 0
  // if no detections today). Shown in the right insight card of Today's
  // Insights row, coloured by the class's canonical brand colour.
  const topNeed = useMemo(() => {
    const counts: Record<string, number> = {};
    todayDetections.forEach((d) => {
      counts[d.cryClass] = (counts[d.cryClass] || 0) + 1;
    });
    let top: { label: string; count: number } = { label: 'Hunger', count: 0 };
    Object.entries(counts).forEach(([k, v]) => {
      if (v > top.count) top = { label: k, count: v };
    });
    return top;
  }, [todayDetections]);

  // 5-column array for the Insights bar chart: Hunger, Tired, Discomfort,
  // Belly Pain, Burp. Opening the bar chart modal renders stacked rects.
  const graphData = useMemo(() => {
    const classes: CryClass[] = ['Hunger', 'Tired', 'Discomfort', 'Belly Pain', 'Burp'];
    const counts: Record<string, number> = {};
    todayDetections.forEach((d) => {
      counts[d.cryClass] = (counts[d.cryClass] || 0) + 1;
    });
    return classes.map((c) => ({ label: c, count: counts[c] || 0 }));
  }, [todayDetections]);

  // Red unread count on the top-right bell icon (badge shows N or "99+").
  const unreadCount = notifications.filter((n) => !n.read).length;

  // First 10 most-recent detections rendered as DetectionCard tiles in
  // the scrollable lower section. "See all" redirects to /pages/history.
  const recent = detections.slice(0, 10);

  /* =====================================================================
     EVENT HANDLERS (user actions)
     ===================================================================== */

  // User taps a DetectionCard → open AnalysisResultModal with that
  // detection's cry class, confidence, date and time.
  // NOTE: Sep 25 fix — now uses the GLOBAL zustand action (was Home-local
  // setSelectedDetection/setShowAnalysis before). This lets banner clicks
  // and FCM push taps also open the same modal from anywhere in the app.

  // User closes AnalysisResultModal (✕ button / backdrop click / done).
  // Uses zustand closeAnalysis action instead of old local useState setter.

  // User taps the top-right BELL ICON → open Notification Center page
  // where every cry alert is listed with read/delete/mark-all-read actions.
  const goNotifications = () => {
    Taro.navigateTo({ url: '/pages/notification/index' });
  };

  // Colour metadata for the top-need class (icon src, brand colour,
  // light background tint). Falls back to Hunger config when count=0.
  const topMeta = CLASS_LABELS[topNeed.label] || CLASS_LABELS['Hunger'];

  /* =====================================================================
     RENDER TREE
     ===================================================================== */
  return (
    <View className={classnames(styles.page, darkMode && styles.dark)}>

      {/* Top arched logo header (sticky, not scrollable) */}
      <View className={styles.topLogoWrap}>
        <View className={styles.topLogoCard}>
          <View className={styles.logoArea}>
            <View className={styles.logoCircle}>
              <Image
                className={styles.logoCircleImg}
                src={HOME_LOGO_SRC}
                mode="aspectFit"
              />
            </View>
            <View className={styles.logoTexts}>
              <Text className={styles.brandText}>CryingSense</Text>
            </View>
          </View>
          {/* Bell + unread red badge. Opens Notification Center. */}
          <View className={styles.bellArea} onClick={goNotifications}>
            <View className={styles.bellIcon}>
              <View className={styles.bellBody} />
              <View className={styles.bellClapper} />
            </View>
            {unreadCount > 0 && (
              <View className={styles.bellBadge}>
                <Text className={styles.badgeNum}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
              </View>
            )}
          </View>
        </View>
      </View>

      {/* Frozen header section — hello card + insights + recent title row */}
      <View className={styles.frozenHeader}>
        {/* Hello baby card — "Hello, Baby Alex!" with avatar, no subtitle. */}
        <View className={classnames(styles.helloCard, darkMode && styles.cardDark)}>
          <Image
            className={styles.helloAvatar}
            src={babyProfile.avatar}
            mode="aspectFill"
          />
          <View className={styles.helloInfo}>
            <View className={styles.helloLine}>
              <Text className={styles.helloGreet} style={{ color: darkMode ? '#C8C3DD' : '#5B5476' }}>
                Hello,&nbsp;
              </Text>
              <Text className={styles.helloName} style={{ color: darkMode ? '#F3F0FF' : '#2C254A' }}>
                {babyProfile.name}!
              </Text>
            </View>
          </View>
        </View>

        {/* Today's Insights section title */}
        <View className={styles.sectionHead}>
          <Text className={styles.sectionTitle} style={{ color: darkMode ? '#F3F0FF' : '#2C254A' }}>
            Today's Insights
          </Text>
        </View>

        <View className={styles.insightsRow}>
          {/* Recording Card — count of detections today. */}
          <View className={classnames(styles.insightCard, darkMode && styles.cardDark)}>
            <View className={styles.insightRow}>
              <View className={styles.insightIconBg} style={{ background: 'rgba(107, 92, 231, 0.12)' }}>
                <View className={styles.recIcon}>
                  <View className={styles.recDot} />
                </View>
              </View>
              <Text className={styles.insightLabel} style={{ color: darkMode ? '#F3F0FF' : '#2C254A' }}>
                Recording
              </Text>
            </View>
            <View className={styles.insightResultRow}>
              <Text className={styles.insightCount}>{todayDetections.length}</Text>
            </View>
            <Text className={styles.insightSub} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
              Total detections today
            </Text>
          </View>

          {/* Top Need card — most frequent cry class today. TAPPABLE →
              opens 5-column GraphModal with per-class counts. */}
          <View
            className={classnames(styles.insightCard, darkMode && styles.cardDark)}
            onClick={() => setShowGraph(true)}
          >
            <View className={styles.insightRow}>
              <View className={styles.insightIconBg} style={{ background: topMeta.bgColor }}>
                {topMeta.iconSrc ? (
                  <Image
                    className={styles.topIconImg}
                    src={topMeta.iconSrc}
                    mode="aspectFit"
                  />
                ) : (
                  <View className={styles.topIcon}>
                    <View className={styles.trophyCup} style={{ borderBottomColor: topMeta.color }} />
                    <View className={styles.trophyBase} style={{ background: topMeta.color }} />
                  </View>
                )}
              </View>
              <Text className={styles.insightLabel} style={{ color: darkMode ? '#F3F0FF' : '#2C254A' }}>
                Top Need
              </Text>
            </View>
            <View className={styles.insightResultRow}>
              <Text className={styles.topClassLabel} style={{ color: topMeta.color }}>
                {topNeed.count > 0 ? topNeed.label : '—'}
              </Text>
            </View>
            <Text className={styles.insightSub} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
              Most frequent today
            </Text>
          </View>
        </View>

        {/* Recent activity title row (frozen, not inside a card) with
            "See all" link that jumps to the full History page. */}
        <View className={styles.sectionHeadRow}>
          <Text className={styles.sectionTitle} style={{ color: darkMode ? '#F3F0FF' : '#2C254A' }}>
            Recent Activity
          </Text>
          <View
            className={styles.seeAll}
            onClick={() => Taro.redirectTo({ url: '/pages/history/index' })}
          >
            <Text className={styles.seeAllText}>See all</Text>
            <View className={styles.seeArrow} />
          </View>
        </View>
      </View>

      {/* Detection cards only — scrollable all the way to screen bottom.
          No card wrapper (user wanted the tiles flush, not grouped). */}
      <ScrollView scrollY className={styles.detectionsScroll} scrollWithAnimation enhanced showScrollbar lowerThreshold={50} upperThreshold={50}>
        <View className={styles.detectionsPad}>
          {recent.length === 0 ? (
            // Zero-state when no detections have been made yet today.
            <View className={styles.emptyBox}>
              <Text className={styles.emptyText} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
                No detections yet
              </Text>
            </View>
          ) : (
            recent.map((item) => (
              <DetectionCard
                key={item.id}
                item={item}
                darkMode={darkMode}
                read
                onClick={() => openAnalysis(item)}
              />
            ))
          )}
        </View>
        {/* 260rpx bottomSpacer ensures the very last detection card clears
            the 120rpx bottom nav bar (per project memory spacing rules). */}
        <View className={styles.bottomSpacer} />
      </ScrollView>

      {/* Bottom 4-tab navigation: home / history / settings / profile. */}
      <BottomNav active="home" darkMode={darkMode} />

      {/* Analysis Result Modal — class-specific card with colour, image,
          time, plus care suggestions for that class. Only rendered when a
          detection is selected to avoid mounting heavy content every time.

          Sep 25 fix: state moved from Home-local useState → GLOBAL zustand
          `selectedAnalysis` / `showAnalysis`. Any caller (detection card
          tap, banner click, FCM push tap, notification list row tap) can
          open it now, not just detection cards. */}
      {selectedAnalysis && (
        <AnalysisResultModal
          visible={showAnalysis}
          cryClass={selectedAnalysis.cryClass}
          confidence={selectedAnalysis.confidence}
          date={selectedAnalysis.date}
          time={selectedAnalysis.time}
          darkMode={darkMode}
          onClose={closeAnalysis}
        />
      )}

      {/* 5-column Insights bar chart modal. */}
      <GraphModal
        visible={showGraph}
        data={graphData}
        darkMode={darkMode}
        onClose={() => setShowGraph(false)}
      />
    </View>
  );
};

export default HomePage;
