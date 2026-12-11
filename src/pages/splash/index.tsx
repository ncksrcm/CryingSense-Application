import React, { useEffect, useState } from 'react';
import { View, Image } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import { useAppStore } from '@/store';

const LOGO_SRC = require('@/assets/images/logo.png') as string;

const SplashPage: React.FC = () => {
  const { settings } = useAppStore();
  const darkMode = settings.darkModeEnabled;

  // USER REQUEST (Sep 6): logo only SHRINKS at center, NO diagonal travel to
  // top-left corner. 2-phase machine instead of 3: show (full) → shrink (smaller)
  // → fade out → redirect to home. The "move" phase class is kept in SCSS for
  // backward-compat but is no longer triggered from the state machine.
  const [phase, setPhase] = useState<'show' | 'shrink'>('show');
  const [fadeOut, setFadeOut] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setPhase('shrink'), 2000);    // t=2s   → start shrinking
    const t2 = setTimeout(() => setFadeOut(true), 4400);      // t=4.4s → whole screen fades
    const t3 = setTimeout(() => {                             // t=5.1s → navigate home
      Taro.redirectTo({ url: '/pages/home/index' });
    }, 5100);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, []);

  const wrapClass = [
    styles.logoWrap,
    phase === 'shrink' && styles.logoShrink,
    // "move" class intentionally NOT applied — logo stays centered at all times
    fadeOut && styles.logoFadeOut,
  ].filter(Boolean).join(' ');

  return (
    <View className={`${styles.splash}${darkMode ? ` ${styles.dark}` : ''}`}>
      <View className={styles.bgCircle1} />
      <View className={styles.bgCircle2} />
      <View className={styles.bgCircle3} />
      <View className={wrapClass}>
        <View className={styles.logoCard}>
          {!logoFailed ? (
            <Image
              className={styles.logoImg}
              src={LOGO_SRC}
              mode="aspectFit"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <View className={styles.logoIcon}>
              <View className={styles.babyIcon}>
                <View className={styles.babyHead} />
                <View className={styles.babyBody} />
              </View>
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

export default SplashPage;
