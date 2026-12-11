import React from 'react';
import { View, Text } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';
import { CLASS_LABELS } from '@/data';

interface FrequencyItem {
  label: string;
  count: number;
}

interface GraphModalProps {
  visible: boolean;
  data: FrequencyItem[];
  darkMode?: boolean;
  onClose: () => void;
}

const GraphModal: React.FC<GraphModalProps> = ({ visible, data, darkMode, onClose }) => {
  if (!visible) return null;
  const maxCount = Math.max(...data.map((d) => d.count), 1);

  return (
    <View className={styles.mask} onClick={onClose}>
      <View className={styles.modalWrap} onClick={(e) => e.stopPropagation()}>
        <View className={classnames(styles.modal, darkMode && styles.dark)}>
          <View className={styles.header}>
            <Text className={styles.title}>Detection Frequency</Text>
            <View className={styles.closeBtn} onClick={onClose}>
              <Text className={styles.closeX}>×</Text>
            </View>
          </View>
          <View className={styles.chartArea}>
            {data.map((item) => {
              const meta = CLASS_LABELS[item.label] || { color: '#999', bgColor: '#eee' };
              const h = (item.count / maxCount) * 280;
              return (
                <View key={item.label} className={styles.barColumn}>
                  <View className={styles.barLabelTop} style={{ color: meta.color }}>
                    {item.count}
                  </View>
                  <View className={styles.barTrack}>
                    <View
                      className={styles.barFill}
                      style={{
                        height: `${h}rpx`,
                        background: `linear-gradient(180deg, ${meta.color} 0%, ${meta.color}AA 100%)`,
                      }}
                    />
                  </View>
                  <View className={styles.barLabelBottom} style={{ color: darkMode ? '#C9CDD4' : '#4E5969' }}>
                    {item.label}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

export default GraphModal;
