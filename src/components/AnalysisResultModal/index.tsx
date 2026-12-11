import React, { useState } from 'react';
import { View, Text, Button, Image } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';
import type { CryClass } from '@/types';
import { CLASS_LABELS } from '@/data';

interface AnalysisResultModalProps {
  visible: boolean;
  cryClass: CryClass;
  confidence: number;
  date: string;
  time: string;
  darkMode?: boolean;
  onClose: () => void;
}

// Same 4-digit 00.00% formatter used on DetectionCards — pad leading zero,
// accept both decimals (<1) and percentages, output as NN.NN%
const formatConfidence = (val: number | undefined | string) => {
  const n = Number(val || 0);
  if (isNaN(n)) return '00.00%';
  const pct = n <= 1 ? n * 100 : n;
  const s = pct.toFixed(2);
  const [intPart, decPart] = s.split('.');
  return `${intPart.padStart(2, '0')}.${decPart}%`;
};

// Progress bar width from normalized 0-100 value (for display in bar)
const barPct = (val: number | undefined | string) => {
  const n = Number(val || 0);
  if (isNaN(n)) return 0;
  return Math.max(0, Math.min(100, n <= 1 ? n * 100 : n));
};

const AnalysisResultModal: React.FC<AnalysisResultModalProps> = ({
  visible,
  cryClass,
  confidence,
  date,
  time,
  darkMode,
  onClose,
}) => {
  if (!visible) return null;
  const meta = CLASS_LABELS[cryClass] || CLASS_LABELS['Discomfort'];
  // Guard against missing/failed class PNG — never show broken-image
  const [iconFailed, setIconFailed] = useState(false);

  return (
    <View className={styles.mask}>
      <View className={styles.modalWrap}>
        <View className={classnames(styles.modal, darkMode && styles.dark)}>
          <Text className={styles.title}>Analysis Result</Text>
          <View className={styles.classBadge} style={{ background: meta.bgColor }}>
            <Text className={styles.classLabel} style={{ color: meta.color }}>
              {cryClass}
            </Text>
          </View>
          <View className={styles.classIconHero} style={{ background: meta.bgColor }}>
            {meta.iconSrc && !iconFailed ? (
              <Image
                className={styles.classIconHeroImg}
                src={meta.iconSrc}
                mode="aspectFit"
                onError={() => setIconFailed(true)}
              />
            ) : (
              // Safe fallback: rounded accent pill "C" so modal still has hero
              <View className={styles.fallbackHeroIcon}>
                <Text className={styles.fallbackHeroLetter} style={{ color: meta.color }}>C</Text>
              </View>
            )}
          </View>
          <Text className={styles.message} style={{ color: darkMode ? '#C9CDD4' : '#4E5969' }}>
            {meta.message}
          </Text>
          <View className={styles.confSection}>
            <View className={styles.confLabelRow}>
              <Text className={styles.confLabel} style={{ color: darkMode ? '#C9CDD4' : '#4E5969' }}>
                Confidence Level
              </Text>
              <Text className={styles.confValue} style={{ color: meta.color }}>
                {formatConfidence(confidence)}
              </Text>
            </View>
            <View className={styles.confBarBg}>
              <View
                className={styles.confBarFill}
                style={{
                  width: `${barPct(confidence)}%`,
                  background: `linear-gradient(90deg, ${meta.color} 0%, ${meta.color}CC 100%)`,
                }}
              />
            </View>
          </View>
          <View className={styles.dateRow}>
            <Text className={styles.dateText} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
              {date} · {time}
            </Text>
          </View>
          <View className={styles.disclaimerBox}>
            <Text className={styles.disclaimerText} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
              The audio detected is not saved or recorded.
            </Text>
          </View>
          <Button className={styles.doneBtn} onClick={onClose}>
            Done
          </Button>
        </View>
      </View>
    </View>
  );
};

export default AnalysisResultModal;
