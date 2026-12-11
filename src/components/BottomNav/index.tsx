/**
 * BottomNav — global 4-tab persistent navigation bar (120rpx tall).
 * Shown on every primary page (Home / History / Settings / Profile).
 *
 * Navigation behaviour: `Taro.redirectTo` (NOT navigateTo) — this REPLACES
 * the current page in the Taro stack so tapping a tab you're already on
 * is a no-op and users can't deep-nest the same screen repeatedly via
 * the back button.
 *
 * NOTE (Sep 2026, per user direction): The Settings tab NO LONGER shows an
 * unread notification red-dot badge. The badge was removed because the
 * Notification Center was explicitly moved OUT of Settings → accessed only
 * via the Home top-right bell button. Badge JSX and unused Text import have
 * been stripped from this file.
 *
 * Layout: glassmorphic bar (blur) pinned to bottom. Each tab renders an
 * icon wrapped in an "iconPill" — active tab gets purple gradient pill
 * background + tinted SVG strokes.
 */
import React from 'react';
import { View } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';

// Discriminated union of the 4 tab identifiers (used as `active` prop type
// by every page that renders a BottomNav).
export type TabKey = 'home' | 'history' | 'settings' | 'profile';

// Props: active = which tab should render as "selected"; darkMode = recolor
// nav bar background + border.
interface BottomNavProps {
  active: TabKey;
  darkMode?: boolean;
}

// Single source of truth for the 4 nav tabs. If we ever add a 5th tab, just
// append here + add an IconXxx component + case in getIcon.
const navItems: Array<{ key: TabKey; path: string }> = [
  { key: 'home',     path: '/pages/home/index' },     // Dashboard: bell, recent activity, top need
  { key: 'history',  path: '/pages/history/index' },  // Full detection log + select-mode bulk delete
  { key: 'settings', path: '/pages/settings/index' }, // 3 toggles + support links
  { key: 'profile',  path: '/pages/profile/index' },  // Baby name + avatar picker
];

/** IconHome — house shape: roof triangle + body square + door square (CSS-only SVG replacement) */
const IconHome = ({ active }: { active: boolean }) => (
  <View className={classnames(styles.svgWrap, active && styles.active)}>
    <View className={styles.iconHome}>
      <View className={styles.homeRoof}></View>
      <View className={styles.homeBody}>
        <View className={styles.homeDoor}></View>
      </View>
    </View>
  </View>
);

/** IconHistory — clock face: outer circle + hour hand + curved redo arrow (CSS-only SVG replacement) */
const IconHistory = ({ active }: { active: boolean }) => (
  <View className={classnames(styles.svgWrap, active && styles.active)}>
    <View className={styles.iconHistory}>
      <View className={styles.histCircle}></View>
      <View className={styles.histHand}></View>
      <View className={styles.histArrow}></View>
    </View>
  </View>
);

/** IconSettings — gear/cog: outer ring + 6 rectangular teeth (N/S/E/W/NE/SW) + center hole (CSS-only) */
const IconSettings = ({ active }: { active: boolean }) => (
  <View className={classnames(styles.svgWrap, active && styles.active)}>
    <View className={styles.iconSettings}>
      <View className={styles.setCircle}></View>
      <View className={styles.setGear1}></View>
      <View className={styles.setGear2}></View>
      <View className={styles.setGear3}></View>
      <View className={styles.setGear4}></View>
      <View className={styles.setGear5}></View>
      <View className={styles.setGear6}></View>
      <View className={styles.setHole}></View>
    </View>
  </View>
);

/** IconProfile — silhouette: circle head + trapezoid shoulders/body (CSS-only SVG replacement) */
const IconProfile = ({ active }: { active: boolean }) => (
  <View className={classnames(styles.svgWrap, active && styles.active)}>
    <View className={styles.iconProfile}>
      <View className={styles.proHead}></View>
      <View className={styles.proBody}></View>
    </View>
  </View>
);

/** Lookup: switch over TabKey → return the matching IconXxx component. Called inside navItems.map(). */
const getIcon = (key: TabKey, active: boolean) => {
  switch (key) {
    case 'home':     return <IconHome active={active} />;
    case 'history':  return <IconHistory active={active} />;
    case 'settings': return <IconSettings active={active} />;
    case 'profile':  return <IconProfile active={active} />;
  }
};

/**
 * BottomNav root component.
 *
 *  handleTab() — guard against double-redirect: if user taps the tab they're
 *  already on, do nothing. Otherwise call Taro.redirectTo which replaces
 *  the current page in the stack (prevents stacking 20 deep of the same
 *  Home page via back button + repeated taps).
 *
 *  iconRelative wrapper: originally was `position: relative` to anchor the
 *  Settings-tab red notification badge (now removed). Still required for
 *  flex centering of iconPill inside navItem (the SCSS still uses relative
 *  for layout purposes).
 *
 *  iconPill: rounded pill container around each icon. When active = purple
 *  gradient background that makes the selected tab "pop" visually.
 */
const BottomNav: React.FC<BottomNavProps> = ({ active, darkMode }) => {
  const handleTab = (path: string, key: TabKey) => {
    // No-op if user is already on this page (prevents redundant redirects)
    if (key === active) return;
    // redirectTo = REPLACE page in stack (no back-button history between tabs)
    Taro.redirectTo({ url: path });
  };

  return (
    <View className={classnames(styles.navWrap, darkMode && styles.dark)}>
      <View className={classnames(styles.navBar, darkMode && styles.dark)}>
        {navItems.map((item) => {
          const isActive = item.key === active;
          return (
            <View
              key={item.key}
              className={classnames(styles.navItem, isActive && styles.navItemActive)}
              onClick={() => handleTab(item.path, item.key)}
            >
              <View className={styles.iconRelative}>
                <View className={classnames(styles.iconPill, isActive && styles.iconPillActive)}>
                  {getIcon(item.key, isActive)}
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
};

export default BottomNav;
