import React from 'react';
import { View, Text } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';

interface ToastProps {
  message: string;
  visible: boolean;
  type?: 'success' | 'error' | 'info';
}

const Toast: React.FC<ToastProps> = ({ message, visible, type = 'success' }) => {
  if (!visible) return null;

  const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'i';

  return (
    <View className={styles.toastWrap}>
      <View className={classnames(styles.toast, styles[type])}>
        <View className={styles.icon}>{icon}</View>
        <Text className={styles.text}>{message}</Text>
      </View>
    </View>
  );
};

export default Toast;
