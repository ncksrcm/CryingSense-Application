import React from 'react';
import { View, Text, Button } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';

interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmColor?: string;
  darkMode?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const ConfirmModal: React.FC<ConfirmModalProps> = ({
  visible,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  confirmColor = '#165DFF',
  darkMode,
  onConfirm,
  onCancel,
}) => {
  if (!visible) return null;

  return (
    <View className={styles.mask}>
      <View className={styles.modalWrap}>
        <View className={classnames(styles.modal, darkMode && styles.dark)}>
          <Text className={styles.title} style={{ color: darkMode ? '#fff' : '#1D2129' }}>
            {title}
          </Text>
          <Text className={styles.message} style={{ color: darkMode ? '#C9CDD4' : '#4E5969' }}>
            {message}
          </Text>
          <View className={styles.btnRow}>
            <Button
              className={classnames(styles.btn, styles.cancelBtn, darkMode && styles.btnDark)}
              onClick={onCancel}
            >
              {cancelText}
            </Button>
            <Button
              className={styles.btn}
              style={{ background: confirmColor }}
              onClick={onConfirm}
            >
              {confirmText}
            </Button>
          </View>
        </View>
      </View>
    </View>
  );
};

export default ConfirmModal;
