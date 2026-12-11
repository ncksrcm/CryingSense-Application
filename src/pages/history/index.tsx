import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Input, Button } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';

import BottomNav from '@/components/BottomNav';
import HeaderCard from '@/components/HeaderCard';
import DetectionCard from '@/components/DetectionCard';
import AnalysisResultModal from '@/components/AnalysisResultModal';
import ConfirmModal from '@/components/ConfirmModal';

import { useAppStore } from '@/store';
import type { DetectionRecord, FilterType } from '@/types';

import { ref, onValue } from 'firebase/database';
import { database } from '@/services/firebase';

const FILTERS: FilterType[] = [
  'All',
  'Today',
  'Yesterday',
  'This Week',
];

const CLASS_SEARCH = [
  'Hunger',
  'Tired',
  'Burp',
  'Belly Pain',
  'Discomfort',
] as const;

const formatFirebaseDateTime = (
  dateString: string,
  timeString: string
) => {
  const combined = `${dateString}T${timeString}`;
  const date = new Date(combined);

  if (Number.isNaN(date.getTime())) {
    return {
      timestamp: Date.now(),
      date: dateString || '',
      time: timeString || '',
    };
  }

  return {
    timestamp: date.getTime(),
    date: dateString || '',
    time: date.toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
};

const formatDisplayDate = (dateString: string) => {
  if (!dateString) return '';
  const date = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
};

const formatConfidence = (confidence: number) => {
  const value = Number(confidence);
  return Number.isNaN(value) ? '0.00' : value.toFixed(2);
};

const normalizePredictionClass = (
  prediction: string
): typeof CLASS_SEARCH[number] => {
  const value = prediction.toLowerCase().trim();

  if (value === 'tired' || value === 'tiredness') return 'Tired';
  if (value === 'hunger' || value === 'hungry') return 'Hunger';
  if (value === 'discomfort' || value === 'uncomfortable') return 'Discomfort';
  if (
    value === 'belly pain' ||
    value === 'bellypain' ||
    value === 'belly_pain' ||
  value === 'belly-pain' ||
    value === 'stomach' ||
    value === 'colic'
  ) {
    return 'Belly Pain';
  }
  if (
    value === 'burp' ||
    value === 'need to burp' ||
    value === 'need-to-burp' ||
    value === 'gassy' ||
    value === 'gas'
  ) {
    return 'Burp';
  }
  return 'Discomfort';
};

const HistoryPage: React.FC = () => {
  const {
    settings,
    detections,
    loadFromStorage,
    selectedDetectionIds,
    toggleSelectDetection,
    clearDetectionSelection,
    deleteSelectedDetections,
    selectAllDetections,
    showToast,
  } = useAppStore();

  const darkMode = settings.darkModeEnabled;

  const [activeFilter, setActiveFilter] =
    useState<FilterType>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedDetection, setSelectedDetection] =
    useState<DetectionRecord | null>(null);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] =
    useState(false);

  const [selectMode, setSelectMode] = useState(false);
  const [firebasePredictions, setFirebasePredictions] =
    useState<DetectionRecord[]>([]);

  useEffect(() => {
    loadFromStorage();
  }, [loadFromStorage]);

  useEffect(() => {
    const predictionsRef = ref(database, 'cryingsense/predictions');
    const unsubscribe = onValue(
      predictionsRef,
      (snapshot) => {
        const data = snapshot.val();
        if (!data || typeof data !== 'object') {
          setFirebasePredictions([]);
          return;
        }

        const predictions: DetectionRecord[] = [];
        Object.entries(data).forEach(([firebaseId, value]) => {
          if (!value || typeof value !== 'object') return;
          const predictionData = value as any;
          const dateString = predictionData.date || '';
          const timeString = predictionData.time_detected || '';
          const dateTime = formatFirebaseDateTime(
            dateString,
            timeString
          );
          const cryClass = normalizePredictionClass(
            predictionData.prediction
          );
          const confidence = Number(
            predictionData.confidence ?? 0
          );

          predictions.push({
            id: firebaseId,
            cryClass,
            confidence: Number.isFinite(confidence)
              ? confidence
              : 0,
            timestamp: dateTime.timestamp,
            date: dateTime.date,
            time: dateTime.time,
          });
        });

        setFirebasePredictions(predictions);
      },
      (error) => {
        console.error(
          'Firebase predictions listener error:',
          error
        );
      }
    );

    return () => unsubscribe();
  }, []);

  const sourceDetections = useMemo(() => {
    if (firebasePredictions.length > 0) {
      return firebasePredictions;
    }
    return detections;
  }, [firebasePredictions, detections]);

  const filtered = useMemo(() => {
    const now = new Date();
    return sourceDetections
      .filter((item) => {
        const itemDate = new Date(item.timestamp);
        if (activeFilter === 'All') return true;
        if (activeFilter === 'Today') {
          return (
            itemDate.getFullYear() === now.getFullYear() &&
            itemDate.getMonth() === now.getMonth() &&
            itemDate.getDate() === now.getDate()
          );
        }
        if (activeFilter === 'Yesterday') {
          const yesterday = new Date(now);
          yesterday.setDate(now.getDate() - 1);
          return (
            itemDate.getFullYear() ===
              yesterday.getFullYear() &&
            itemDate.getMonth() === yesterday.getMonth() &&
            itemDate.getDate() === yesterday.getDate()
          );
        }
        if (activeFilter === 'This Week') {
          const startOfWeek = new Date(now);
          const day = startOfWeek.getDay();
          startOfWeek.setDate(startOfWeek.getDate() - day);
          startOfWeek.setHours(0, 0, 0, 0);
          return itemDate >= startOfWeek;
        }
        return true;
      })
      .filter((item) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        return (
          item.cryClass.toLowerCase().includes(q) ||
          formatDisplayDate(item.date)
            .toLowerCase()
            .includes(q) ||
          item.time.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          Number(b.timestamp) - Number(a.timestamp)
      );
  }, [sourceDetections, activeFilter, searchQuery]);

  const visibleIds = filtered.map((f) => f.id);
  const allVisibleSelected =
    visibleIds.length > 0 &&
    visibleIds.every((id) =>
      selectedDetectionIds.includes(id)
    );

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      clearDetectionSelection();
    } else {
      selectAllDetections(visibleIds);
    }
  };

  const openAnalysis = (detection: DetectionRecord) => {
    setSelectedDetection(detection);
    setShowAnalysis(true);
  };

  const handleCardClick = (item: DetectionRecord) => {
    if (selectMode) {
      toggleSelectDetection(item.id);
      return;
    }
    openAnalysis(item);
  };

  const handleCardLongPress = (item: DetectionRecord) => {
    if (!selectMode) setSelectMode(true);
    toggleSelectDetection(item.id);
  };

  const enterSelectMode = () => {
    if (filtered.length === 0) {
      showToast('No records to delete', 'error');
      return;
    }
    setSelectMode(true);
  };

  const exitSelectMode = () => {
    clearDetectionSelection();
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

  const handleBulkDelete = () => {
    if (selectedDetectionIds.length === 0) {
      showToast('Select at least one record first', 'error');
      return;
    }
    setShowDeleteConfirm(true);
  };

  const confirmBulkDelete = () => {
    const count = selectedDetectionIds.length;
    deleteSelectedDetections();
    setShowDeleteConfirm(false);
    setSelectMode(false);
    showToast(
      `${count} detection${count === 1 ? '' : 's'} deleted`
    );
  };

  const extraHeader = (
    <View className={styles.selectActions}>
      {selectMode && (
        <Text
          className={styles.selectActionText}
          onClick={toggleSelectAll}
        >
          {allVisibleSelected ? 'Deselect' : 'Select All'}
        </Text>
      )}
      <View
        className={classnames(
          styles.deleteIconButton,
          selectMode && styles.dibHighlight
        )}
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

  return (
    <View
      className={classnames(
        styles.page,
        darkMode && styles.dark
      )}
    >
      <HeaderCard
        title="History"
        showBack
        darkMode={darkMode}
        extra={extraHeader}
        onBack={handleBack}
      />

      <View className={styles.staticSection}>
        <View
          className={classnames(
            styles.searchBar,
            darkMode && styles.searchDark
          )}
        >
          <View className={styles.searchIconWrap}>
            <View className={styles.searchIcon} />
          </View>
          <Input
            className={styles.searchInput}
            placeholder="Search class or date..."
            placeholderStyle="color: #8E87A5"
            value={searchQuery}
            onInput={(e) =>
              setSearchQuery(e.detail.value)
            }
          />
          {searchQuery && (
            <View
              className={styles.searchClear}
              onClick={() => setSearchQuery('')}
            >
              <Text className={styles.clearX}>×</Text>
            </View>
          )}
        </View>

        <View className={styles.filterRow}>
          {FILTERS.map((f) => (
            <View
              key={f}
              className={classnames(
                styles.filterPill,
                activeFilter === f && styles.filterActive,
                darkMode && styles.pillDark,
                activeFilter === f &&
                  darkMode &&
                  styles.filterActiveDark
              )}
              onClick={() => setActiveFilter(f)}
            >
              <Text
                className={styles.filterText}
                style={{
                  color:
                    activeFilter === f
                      ? '#fff'
                      : darkMode
                      ? '#C8C3DD'
                      : '#5B5476',
                }}
              >
                {f}
              </Text>
            </View>
          ))}
        </View>

        {selectMode && (
          <View className={styles.selectBar}>
            <Text className={styles.selectCount}>
              {selectedDetectionIds.length} selected
            </Text>
            <Button
              className={styles.deleteBtnBar}
              onClick={handleBulkDelete}
            >
              <View className={styles.deleteBarIcon} />
              <Text className={styles.deleteBtnText}>
                Delete Selected
              </Text>
            </Button>
          </View>
        )}
      </View>

      <View className={styles.scrollArea}>
        <ScrollView
          scrollY
          className={styles.scrollInner}
          scrollWithAnimation
          enhanced
          showScrollbar
          lowerThreshold={50}
          upperThreshold={50}
        >
          <View className={styles.resultsPad}>
            {filtered.length === 0 ? (
              <View className={styles.emptyBox}>
                <View className={styles.emptyIcon}>
                  <View className={styles.emptyLines}>
                    <View className={styles.emptyL1} />
                    <View className={styles.emptyL2} />
                    <View className={styles.emptyL3} />
                  </View>
                </View>
                <Text
                  className={styles.emptyTitle}
                  style={{
                    color: darkMode
                      ? '#C8C3DD'
                      : '#2C254A',
                  }}
                >
                  No records found
                </Text>
                <Text
                  className={styles.emptySub}
                  style={{
                    color: darkMode
                      ? '#938EB0'
                      : '#8E87A5',
                  }}
                >
                  Try changing the filter or search term
                </Text>
              </View>
            ) : (
              filtered.map((item) => {
                const selected =
                  selectedDetectionIds.includes(item.id);
                const displayItem = {
                  ...item,
                  date: formatDisplayDate(item.date),
                  confidence: Number(
                    formatConfidence(item.confidence)
                  ),
                };
                return (
                  <View
                    key={item.id}
                    className={styles.cardWrap}
                  >
                    <View
                      className={styles.cardShift}
                      onClick={() => handleCardClick(item)}
                      onLongPress={() =>
                        handleCardLongPress(item)
                      }
                    >
                      <DetectionCard
                        item={displayItem}
                        darkMode={darkMode}
                        selectMode={selectMode}
                        selected={selected}
                        onSelectToggle={() =>
                          toggleSelectDetection(item.id)
                        }
                      />
                    </View>
                  </View>
                );
              })
            )}
          </View>
          <View className={styles.bottomSpacer} />
        </ScrollView>
      </View>

      <BottomNav
        active="history"
        darkMode={darkMode}
      />

      {selectedDetection && (
        <AnalysisResultModal
          visible={showAnalysis}
          cryClass={selectedDetection.cryClass}
          confidence={Number(
            formatConfidence(
              selectedDetection.confidence
            )
          )}
          date={formatDisplayDate(
            selectedDetection.date
          )}
          time={selectedDetection.time}
          darkMode={darkMode}
          onClose={() => {
            setShowAnalysis(false);
            setSelectedDetection(null);
          }}
        />
      )}

      <ConfirmModal
        visible={showDeleteConfirm}
        title="Delete Detections"
        message={`Delete ${selectedDetectionIds.length} selected detection${selectedDetectionIds.length > 1 ? 's' : ''}?`}
        confirmText="Delete"
        cancelText="Cancel"
        confirmColor="#F53F3F"
        darkMode={darkMode}
        onConfirm={confirmBulkDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </View>
  );
};

export default HistoryPage;
