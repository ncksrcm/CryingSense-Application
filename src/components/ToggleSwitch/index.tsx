import React from 'react';
import { View } from '@tarojs/components';
import styles from './index.module.scss';
import classnames from 'classnames';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (val: boolean) => void;
  disabled?: boolean;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, disabled }) => {
  return (
    <View
      className={classnames(
        styles.wrap,
        checked && styles.on,
        disabled && styles.disabled,
      )}
      onClick={() => !disabled && onChange(!checked)}
    >
      <View className={classnames(styles.thumb, checked && styles.thumbOn)} />
    </View>
  );
};

export default ToggleSwitch;
