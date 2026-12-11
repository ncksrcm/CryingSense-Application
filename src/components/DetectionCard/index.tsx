import React, { useState } from 'react';
import { View, Text, Image } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';
import type { DetectionRecord } from '@/types';
import { CLASS_LABELS } from '@/data';

interface DetectionCardProps {
  item: DetectionRecord;
  darkMode?: boolean;
  read?: boolean;
  selected?: boolean;
  selectMode?: boolean;
  showSwipe?: boolean;
  onSwipeDelete?: () => void;
  onClick?: () => void;
  onLongPress?: () => void;
  onSelectToggle?: () => void;
}

const formatConfidence = (val: number | undefined | string) => {
  const n = Number(val || 0);
  if (isNaN(n)) return '00.00%';
  const pct = n <= 1 ? n * 100 : n;
  const s = pct.toFixed(2);
  const [intPart, decPart] = s.split('.');
  return `${intPart.padStart(2, '0')}.${decPart}%`;
};

const DetectionCard: React.FC<DetectionCardProps> = ({
  item,
  darkMode,
  read = true,
  selected,
  selectMode,
  onClick,
  onLongPress,
  onSelectToggle,
  showSwipe,
  onSwipeDelete,
}) => {
  const meta = CLASS_LABELS[item.cryClass] || CLASS_LABELS['Discomfort'];
  // Fail-safe: if PNG fails to load (empty Firebase / webpack resolve path issue /
  // wrong extension), render CSS wave fallback so NEVER shows broken-img icon.
  const [iconFailed, setIconFailed] = useState(false);

  return (
    <View
      className={classnames(
        styles.wrapper,
        darkMode && styles.dark,
        !read && styles.unread,
        showSwipe && styles.swipeWrap,
      )}
      onClick={onClick}
      onLongPress={onLongPress}
    >
      {showSwipe && (
        <View className={styles.deleteBtn} onClick={onSwipeDelete}>
          <Text className={styles.deleteText}>Delete</Text>
        </View>
      )}
      <View className={styles.card}>
        {selectMode && (
          <View
            className={classnames(styles.checkBox, selected && styles.checked)}
            onClick={(e) => { e.stopPropagation(); onSelectToggle?.(); }}
          >
            {selected && <View className={styles.checkMark} />}
          </View>
        )}
        <View
          className={styles.iconBg}
          style={{ background: darkMode ? meta.bgColor : meta.bgColor }}
        >
          {meta.iconSrc && !iconFailed ? (
            <Image
              className={styles.classIconImg}
              src={meta.iconSrc}
              mode="aspectFit"
              onError={() => setIconFailed(true)}
            />
          ) : (
            <View className={styles.classIcon} style={{ color: meta.color }}>
              <View className={styles.iconWave}>
                <View className={styles.wave1}></View>
                <View className={styles.wave2}></View>
                <View className={styles.wave3}></View>
              </View>
            </View>
          )}
        </View>
        <View className={styles.content}>
          <View className={styles.mainRow}>
            <View className={styles.leftInfo}>
              <View className={styles.topRow}>
                <Text className={styles.className} style={{ color: darkMode ? '#F3F0FF' : '#2C254A' }}>
                  {item.cryClass}
                </Text>
                {!read && <View className={styles.unreadDot} />}
              </View>
              <Text className={styles.metaText} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
                {item.date} · {item.time}
              </Text>
            </View>
            <View className={styles.confRight}>
              <View className={styles.confPill} style={{ background: meta.bgColor }}>
                <Text className={styles.confText} style={{ color: meta.color }}>
                  {formatConfidence(item.confidence)}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

export default DetectionCard;
