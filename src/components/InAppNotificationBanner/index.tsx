import React, { useState } from 'react';
import { View, Text, Image } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';
import type { NotificationItem } from '@/types';
import { CLASS_LABELS } from '@/data';

interface InAppNotificationBannerProps {
  item: NotificationItem | null;
  visible: boolean;
  darkMode?: boolean;
  onClick: () => void;
  onClose: () => void;
}

const InAppNotificationBanner: React.FC<InAppNotificationBannerProps> = ({
  item,
  visible,
  darkMode,
  onClick,
  onClose,
}) => {
  if (!visible || !item) return null;
  const meta = CLASS_LABELS[item.cryClass] || CLASS_LABELS['Discomfort'];
  const [iconFailed, setIconFailed] = useState(false);

  return (
    <View className={styles.bannerWrap} onClick={onClick}>
      <View className={classnames(styles.banner, darkMode && styles.dark)}>
        <View className={styles.indicator} style={{ background: meta.color }} />
        <View className={styles.iconArea} style={{ background: meta.bgColor }}>
          {meta.iconSrc && !iconFailed ? (
            <Image
              className={styles.bannerClassIconImg}
              src={meta.iconSrc}
              mode="aspectFit"
              onError={() => setIconFailed(true)}
            />
          ) : (
            <View className={styles.miniWave} style={{ color: meta.color }}>
              <View className={styles.mw1} />
              <View className={styles.mw2} />
              <View className={styles.mw3} />
            </View>
          )}
        </View>
        <View className={styles.textArea}>
          <Text className={styles.ntfTitle} style={{ color: darkMode ? '#fff' : '#1D2129' }}>
            New Cry Detected
          </Text>
          <Text className={styles.ntfSub} style={{ color: darkMode ? '#C9CDD4' : '#4E5969' }}>
            {meta.message}
          </Text>
        </View>
        <View className={styles.closeBtn} onClick={(e) => { e.stopPropagation(); onClose(); }}>
          <Text className={styles.closeX}>×</Text>
        </View>
      </View>
    </View>
  );
};

export default InAppNotificationBanner;
