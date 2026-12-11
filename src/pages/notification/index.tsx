import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Button } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';
import HeaderCard from '@/components/HeaderCard';
import DetectionCard from '@/components/DetectionCard';
import AnalysisResultModal from '@/components/AnalysisResultModal';
import ConfirmModal from '@/components/ConfirmModal';
import { useAppStore } from '@/store';
import type { NotificationItem, DetectionRecord } from '@/types';

const NotificationPage: React.FC = () => {
  const {
    settings,
    notifications,
    selectedNotificationIds,
    loadFromStorage,
    markNotificationRead,
    deleteSelectedNotifications,
    toggleSelectNotification,
    clearNotificationSelection,
    markAllNotificationsRead,
    selectAllNotifications,
    showToast,
    initFirebase,  // Ensure Firebase RTDB listeners are attached even if
                   // user navigates directly to /notification without going
                   // through Home / app.tsx effect first.
  } = useAppStore();

  const darkMode = settings.darkModeEnabled;

  const [selectMode, setSelectMode] = useState(false);
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  const [selectedDetection, setSelectedDetection] = useState<DetectionRecord | null>(null);
  const [showAnalysis, setShowAnalysis] = useState(false);

  useEffect(() => {
    // 1) Load any cached notifications from Taro.localStorage FIRST so the
    //    list renders immediately even if Firebase / network is slow.
    loadFromStorage();
    // 2) Ensure Firebase RTDB listeners are attached. initFirebase() has
    //    the _firebaseAttached singleton guard so calling it here is safe
    //    even if app.tsx already called it (it becomes a true no-op).
    //    Without this, deep-linking to /notification on cold start showed
    //    "No notifications" until user navigated back to Home first.
    initFirebase();
  }, [loadFromStorage, initFirebase]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const allSelected =
    notifications.length > 0 &&
    notifications.every((n) => selectedNotificationIds.includes(n.id));

  const exitSelectMode = () => {
    clearNotificationSelection();
    setSelectMode(false);
  };

  const handleBack = () => {
    if (selectMode) {
      exitSelectMode();
      return;
    }
    try {
      const pages = Taro.getCurrentPages();
      if (pages && pages.length > 1) {
        Taro.navigateBack();
        return;
      }
    } catch (e) {
      // ignore; fall through to redirect
    }
    Taro.redirectTo({ url: '/pages/home/index' });
  };

  const enterSelectMode = () => {
    if (notifications.length === 0) {
      showToast('No notifications to delete', 'error');
      return;
    }
    setSelectMode(true);
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      clearNotificationSelection();
      return;
    }
    selectAllNotifications();
  };

  const extraHeader = (
    <View className={styles.selectActions}>
      {selectMode ? (
        <Text className={styles.selectActionText} onClick={toggleSelectAll}>
          {allSelected ? 'Deselect' : 'Select All'}
        </Text>
      ) : (
        unreadCount > 0 ? (
          <View className={styles.readAllBtn} onClick={() => { markAllNotificationsRead(); showToast('Marked all as read'); }}>
            <Text className={styles.readAllText}>Mark all read</Text>
          </View>
        ) : null
      )}
      <View
        className={classnames(styles.deleteIconButton, selectMode && styles.dibHighlight)}
        onClick={() => {
          if (selectMode) {
            handleBulkDelete();
          } else {
            enterSelectMode();
          }
        }}
      >
        <View className={styles.dibLid} />
        <View className={styles.dibCan} />
      </View>
    </View>
  );

  const handleCardClick = (item: NotificationItem) => {
    if (selectMode) {
      toggleSelectNotification(item.id);
      return;
    }
    markNotificationRead(item.id);
    setSelectedDetection(item);
    setShowAnalysis(true);
  };

  const handleCardLongPress = (item: NotificationItem) => {
    if (!selectMode) setSelectMode(true);
    toggleSelectNotification(item.id);
  };

  const handleBulkDelete = () => {
    if (selectedNotificationIds.length === 0) {
      showToast('Select at least one notification first', 'error');
      return;
    }
    setShowBulkConfirm(true);
  };

  const confirmBulkDelete = () => {
    const count = selectedNotificationIds.length;
    deleteSelectedNotifications();
    setShowBulkConfirm(false);
    setSelectMode(false);
    showToast(`${count} notification${count === 1 ? '' : 's'} deleted`);
  };

  return (
    <View className={classnames(styles.page, darkMode && styles.dark)}>
      <HeaderCard
        title="Notification"
        showBack
        darkMode={darkMode}
        extra={extraHeader}
        onBack={handleBack}
      />

      {selectMode && (
        <View className={styles.selectBar}>
          <Text className={styles.selectCount}>{selectedNotificationIds.length} selected</Text>
          <Button className={styles.deleteBtn} onClick={handleBulkDelete}>
            <View className={styles.deleteIcon} />
            <Text className={styles.deleteBtnText}>Delete Selected</Text>
          </Button>
        </View>
      )}

      <ScrollView scrollY className={styles.scrollArea} scrollWithAnimation enhanced showScrollbar lowerThreshold={50} upperThreshold={50}>
        <View className={styles.pad}>
          {notifications.length === 0 ? (
            <View className={styles.emptyBox}>
              <View className={styles.emptyBell}>
                <View className={styles.ebBody} />
                <View className={styles.ebClapper} />
                <View className={styles.ebSlash} />
              </View>
              <Text className={styles.emptyTitle} style={{ color: darkMode ? '#C9CDD4' : '#1D2129' }}>
                No notifications
              </Text>
              <Text className={styles.emptySub} style={{ color: darkMode ? '#86909C' : '#86909C' }}>
                Your baby is doing well!
              </Text>
            </View>
          ) : (
            notifications.map((item) => {
              const selected = selectedNotificationIds.includes(item.id);
              return (
                <View key={item.id} className={styles.cardWrap}>
                  <View
                    className={styles.cardShift}
                    onClick={() => handleCardClick(item)}
                    onLongPress={() => handleCardLongPress(item)}
                  >
                    <DetectionCard
                      item={item}
                      darkMode={darkMode}
                      read={item.read}
                      selectMode={selectMode}
                      selected={selected}
                      onSelectToggle={() => toggleSelectNotification(item.id)}
                    />
                  </View>
                </View>
              );
            })
          )}
        </View>
        <View className={styles.bottomSpacer} />
      </ScrollView>

      {selectedDetection && (
        <AnalysisResultModal
          visible={showAnalysis}
          cryClass={selectedDetection.cryClass}
          confidence={selectedDetection.confidence}
          date={selectedDetection.date}
          time={selectedDetection.time}
          darkMode={darkMode}
          onClose={() => { setShowAnalysis(false); setSelectedDetection(null); }}
        />
      )}

      <ConfirmModal
        visible={showBulkConfirm}
        title="Delete Notifications"
        message={`Delete ${selectedNotificationIds.length} selected notification${selectedNotificationIds.length > 1 ? 's' : ''}?`}
        confirmText="Delete"
        cancelText="Cancel"
        confirmColor="#F53F3F"
        darkMode={darkMode}
        onConfirm={confirmBulkDelete}
        onCancel={() => setShowBulkConfirm(false)}
      />
    </View>
  );
};

export default NotificationPage;
