/**
 * SettingsPage — user-controlled toggle switches that gate EVERY other
 * pipeline in the app. This is the ONLY screen where notification + sound
 * + theme decisions are made, so every downstream component (Home banner,
 * System Notification dispatcher, Service Worker sound/vibration, global
 * .dark-mode class) reads from the zustand `settings` slice mutated here.
 *
 * Layout (per user preference):
 *   - Stagnant HeaderCard on top (content scrolls behind)
 *   - Scrollable body with 2 groups: Preferences (3 toggles) + Support/Info (2 links)
 *   - Fixed BottomNav (settings tab highlighted)
 *   - 260rpx .bottomSpacer to clear the 120rpx BottomNav + padding
 */
import React from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';
import BottomNav from '@/components/BottomNav';
import HeaderCard from '@/components/HeaderCard';
import ToggleSwitch from '@/components/ToggleSwitch';
import { useAppStore } from '@/store';
import { requestNotificationPermission } from '@/utils/notifications';

const SettingsPage: React.FC = () => {
  // Pull only the store slices this page needs:
  //   settings = current toggle values
  //   toast = transient feedback after each toggle flip
  //   updateSettings = write toggles to zustand + storage + DOM (dark mode)
  //   showToast = fire 2s success/info toast on user action
  const {
    settings,
    updateSettings,
    showToast,
  } = useAppStore();

  // Shortcut — used by both styles and HeaderCard/BottomNav props.
  const darkMode = settings.darkModeEnabled;

  // Per-user colour palettes for label/subtitle text in light/dark mode.
  const rowStyle = { color: darkMode ? '#F3F0FF' : '#2C254A' };
  const subStyle = { color: darkMode ? '#938EB0' : '#8E87A5' };

  return (
    <View className={classnames(styles.page, darkMode && styles.dark)}>
      {/* Title card always on top, stagnant (position:fixed), content scrolls behind it */}
      <HeaderCard title="Settings" darkMode={darkMode} />

      {/* Scrollable body: Preferences group → Support & Info group → bottom spacer */}
      <ScrollView scrollY className={styles.scrollArea} scrollWithAnimation enhanced showScrollbar lowerThreshold={50} upperThreshold={50}>
        <View className={styles.pad}>
          {/* ═══ Preferences group — 3 toggles that gate the whole app ═══ */}
          <Text className={styles.groupTitle} style={{ color: darkMode ? '#C8C3DD' : '#5B5476' }}>
            Preferences
          </Text>

          <View className={classnames(styles.groupCard, darkMode && styles.cardDark)}>
            {/*
              TOGGLE 1/3 — Notification (MASTER KILL SWITCH).
              When OFF, every downstream path is silenced:
                • Home useEffect → skips InAppNotificationBanner entirely
                • dispatchSystemNotification() → early return, NO system push
                  to the phone notification shade (neither inside nor outside
                  the app — see src/utils/notifications.ts gate at top of function)
                • Bell badge still renders but banner/sound are skipped.
            */}
            <View className={styles.row}>
              {/* Bell icon tile — decorative CSS-only SVG replacement */}
              <View className={styles.rowIcon} style={{ background: 'linear-gradient(135deg, #EDEDF3 0%, #D6D6E0 100%)' }}>
                <View className={styles.icBell}>
                  <View className={styles.icbBody} />
                  <View className={styles.icbClapper} />
                </View>
              </View>
              <View className={styles.rowText}>
                <Text className={styles.rowLabel} style={rowStyle as any}>Notification</Text>
                <Text className={styles.rowSub} style={subStyle as any}>Gets notification once cry is detected</Text>
              </View>
              <ToggleSwitch
                checked={settings.notificationEnabled}
                onChange={(v) => {
                  // updateSettings writes zustand + Taro storage AND flips
                  // .dark-mode DOM class (only for darkMode toggle branch)
                  updateSettings({ notificationEnabled: v });
                  showToast(`Notifications ${v ? 'enabled' : 'disabled'}`);
                  // When user flips Notification ON from the Settings page,
                  // re-trigger the native/browser permission request flow
                  // so a user who previously denied can be re-prompted. On
                  // Android APK this invokes @capacitor/local-notifications
                  // requestPermissions() which opens the Android 13+
                  // POST_NOTIFICATIONS dialog (if not already granted/denied).
                  // On H5/web this invokes Notification.requestPermission().
                  // If the user already granted/denied once, the OS/browser
                  // silently returns the existing state without re-prompting,
                  // so this call is safe and has no user-visible side effect
                  // when permission is already decided.
                  if (v === true) {
                    requestNotificationPermission().catch(() => {});
                  }
                }}
              />
            </View>

            <View className={styles.divider} />

            {/*
              TOGGLE 2/3 — Sound Alert.
              When OFF, suppresses the two audible/physical feedback paths:
                • WebAudio C5→G5 two-tone chime on Home page (master gain set
                  to 0 or entire AudioContext branch skipped)
                • System Notification vibration + sound flags = silent mode
                  (dispatchSystemNotification sets `silent: true`, `vibrate: []`)
              The in-app glass banner and system push VISUAL still show —
              this only affects noise/haptic output.
            */}
            <View className={styles.row}>
              <View className={styles.rowIcon} style={{ background: 'linear-gradient(135deg, #EDEDF3 0%, #D6D6E0 100%)' }}>
                <View className={styles.icSound}>
                  <View className={styles.icsHorn} />
                  <View className={styles.icsWave1} />
                  <View className={styles.icsWave2} />
                </View>
              </View>
              <View className={styles.rowText}>
                <Text className={styles.rowLabel} style={rowStyle as any}>Sound Alert</Text>
                <Text className={styles.rowSub} style={subStyle as any}>Gets alert for cry detection</Text>
              </View>
              <ToggleSwitch
                checked={settings.soundAlertEnabled}
                onChange={(v) => {
                  updateSettings({ soundAlertEnabled: v });
                  showToast(`Sound alert ${v ? 'enabled' : 'disabled'}`);
                }}
              />
            </View>

            <View className={styles.divider} />

            {/*
              TOGGLE 3/3 — Dark Mode.
              On flip, updateSettings also toggles `.dark-mode` class on the
              top-level <page> or document.body. EVERY SCSS module reads from
              `:global(.dark-mode) &` selectors to recolor cards/text/borders.
            */}
            <View className={styles.row}>
              <View className={styles.rowIcon} style={{ background: 'linear-gradient(135deg, #EDEDF3 0%, #D6D6E0 100%)' }}>
                <View className={styles.icDark}>
                  <View className={styles.icdMoon} />
                </View>
              </View>
              <View className={styles.rowText}>
                <Text className={styles.rowLabel} style={rowStyle as any}>Dark Mode</Text>
                <Text className={styles.rowSub} style={subStyle as any}>Use dark theme</Text>
              </View>
              <ToggleSwitch
                checked={settings.darkModeEnabled}
                onChange={(v) => {
                  // updateSettings has a dedicated branch for this toggle —
                  // it applies/removes the .dark-mode class on the DOM root
                  // in addition to writing to zustand/storage.
                  updateSettings({ darkModeEnabled: v });
                  showToast(`Dark mode ${v ? 'enabled' : 'disabled'}`);
                }}
              />
            </View>
          </View>

          {/* ═══ Support & Info group — informational navigation links ═══ */}
          <Text className={classnames(styles.groupTitle, styles.secondGroup)} style={{ color: darkMode ? '#C8C3DD' : '#5B5476' }}>
            Support & Info
          </Text>

          <View className={classnames(styles.groupCard, darkMode && styles.cardDark)}>
            {/* Link 1/2 — Help & Support: onboarding steps, troubleshooting, FAQs */}
            <View
              className={styles.linkRow}
              onClick={() => Taro.navigateTo({ url: '/pages/help/index' })}
            >
              <View className={styles.rowIcon} style={{ background: 'linear-gradient(135deg, #EDEDF3 0%, #D6D6E0 100%)' }}>
                <View className={styles.icHelp}>
                  <View className={styles.ichCircle} />
                  <View className={styles.ichQ}>?</View>
                </View>
              </View>
              <View className={styles.rowText}>
                <Text className={styles.rowLabel} style={rowStyle as any}>Help and Support</Text>
                <Text className={styles.rowSub} style={subStyle as any}>Get started, troubleshooting, FAQs</Text>
              </View>
              <View className={styles.chevron} />
            </View>

            <View className={styles.divider} />

            {/* Link 2/2 — Privacy and Safety: audio recording + data retention policy */}
            <View
              className={styles.linkRow}
              onClick={() => Taro.navigateTo({ url: '/pages/privacy/index' })}
            >
              <View className={styles.rowIcon} style={{ background: 'linear-gradient(135deg, #EDEDF3 0%, #D6D6E0 100%)' }}>
                <View className={styles.icShield}>
                  <View className={styles.icShieldTop} />
                  <View className={styles.icShieldBody} />
                </View>
              </View>
              <View className={styles.rowText}>
                <Text className={styles.rowLabel} style={rowStyle as any}>Privacy and Safety</Text>
                <Text className={styles.rowSub} style={subStyle as any}>Audio privacy and data handling</Text>
              </View>
              <View className={styles.chevron} />
            </View>
          </View>

          {/* Version watermark at bottom of scroll area (above bottomSpacer) */}
          <View className={styles.appInfo}>
            <Text className={styles.version} style={{ color: darkMode ? '#6A6688' : '#B0ACC1' }}>
              CryingSense v2.0.0
            </Text>
          </View>
        </View>
        {/* Required 260rpx dead-zone so last card is not clipped under BottomNav */}
        <View className={styles.bottomSpacer} />
      </ScrollView>

      {/* Fixed bottom nav — Settings tab highlighted, mirrors dark mode state */}
      <BottomNav active="settings" darkMode={darkMode} />
    </View>
  );
};

export default SettingsPage;
