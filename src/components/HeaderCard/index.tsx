import React from 'react';
import { View, Text } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';

interface HeaderCardProps {
  title: string;
  showBack?: boolean;
  onBack?: () => void;
  darkMode?: boolean;
  extra?: React.ReactNode;
}

const HeaderCard: React.FC<HeaderCardProps> = ({ title, showBack, onBack, darkMode, extra }) => {
  return (
    <View className={classnames(styles.headerWrapper, darkMode && styles.dark)}>
      <View className={styles.headerCard}>
        {showBack && (
          <View className={styles.backBtn} onClick={onBack}>
            <View className={styles.backIcon}>
              <View className={styles.backArrow}></View>
            </View>
          </View>
        )}
        <Text className={styles.title}>{title}</Text>
        {extra && <View className={styles.extra}>{extra}</View>}
      </View>
    </View>
  );
};

export default HeaderCard;
