import React, { useEffect, useState } from 'react';
import { View, Text, Image, ScrollView, Button, Input } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';
import BottomNav from '@/components/BottomNav';
import HeaderCard from '@/components/HeaderCard';
import ConfirmModal from '@/components/ConfirmModal';
import Toast from '@/components/Toast';
import { useAppStore } from '@/store';
import { AVATAR_OPTIONS } from '@/data';

const MAX_NAME_LEN = 50;

const ProfilePage: React.FC = () => {
  const {
    babyProfile,
    settings,
    loadFromStorage,
    setOnline,
    updateBabyProfile,
    showToast,
  } = useAppStore();

  const darkMode = settings.darkModeEnabled;

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(babyProfile.name);
  const [draftAvatar, setDraftAvatar] = useState({ id: babyProfile.avatarId, url: babyProfile.avatar });
  const [showConfirm, setShowConfirm] = useState(false);
  const [showLenError, setShowLenError] = useState(false);

  useEffect(() => {
    loadFromStorage();
    try {
      Taro.getNetworkType({
        success: (res) => setOnline(res.networkType !== 'none'),
      });
    } catch (e) {
      console.error('[Profile] network error', e);
    }
  }, []);

  const startEdit = () => {
    setDraftName(babyProfile.name);
    setDraftAvatar({ id: babyProfile.avatarId, url: babyProfile.avatar });
    setEditing(true);
  };

  const handleNameInput = (v: string) => {
    setDraftName(v);
    if (v.length > MAX_NAME_LEN) {
      setShowLenError(true);
      setTimeout(() => setShowLenError(false), 2500);
    }
  };

  const pickAvatar = (id: number, url: string) => {
    setDraftAvatar({ id, url });
  };

  const onSaveClick = () => {
    if (draftName.length > MAX_NAME_LEN) {
      showToast('Name exceeds 50 characters', 'error');
      setShowLenError(true);
      setTimeout(() => setShowLenError(false), 2500);
      return;
    }
    if (draftName.trim().length === 0) {
      showToast('Name cannot be empty', 'error');
      return;
    }
    setShowConfirm(true);
  };

  const confirmSave = () => {
    updateBabyProfile({
      name: draftName.trim(),
      avatar: draftAvatar.url,
      avatarId: draftAvatar.id,
    });
    setShowConfirm(false);
    setEditing(false);
    showToast('Profile updated successfully');
  };

  const sectionTitleColor = darkMode ? '#F3F0FF' : '#2C254A';
  const cardSubColor = darkMode ? '#938EB0' : '#8E87A5';

  return (
    <View className={classnames(styles.page, darkMode && styles.dark)}>
      <HeaderCard
        title="Baby's Profile"
        darkMode={darkMode}
        showBack={editing}
        onBack={() => setEditing(false)}
      />

      <ScrollView scrollY className={styles.scrollArea} scrollWithAnimation enhanced showScrollbar lowerThreshold={50} upperThreshold={50}>
        <View className={styles.pad}>
          {!editing ? (
            <>
              {/* Baby profile display */}
              <View className={styles.profileCard}>
                <View className={styles.avatarWrap}>
                  <Image
                    className={styles.bigAvatar}
                    src={babyProfile.avatar}
                    mode="aspectFill"
                  />
                </View>
                <Text className={styles.babyName} style={{ color: sectionTitleColor }}>
                  {babyProfile.name}
                </Text>
                {/*
                  USER REQUEST (Sep 6): "CryingSense Bukidnon State University"
                  line is REMOVED from its original location under the baby name.
                  Its replacement ("CryingSense • Bukidnon State University")
                  now lives BELOW the "Edit Baby's Profile" button, horizontally
                  CENTERED in the screen, above the BottomNav bar — rendered in
                  a new .schoolFooter block inside ScrollView content after pad.
                */}
                <Button className={styles.editBtn} onClick={startEdit}>
                  <View className={styles.editIcon} />
                  <Text className={styles.editText}>Edit Baby's Profile</Text>
                </Button>

                {/* NEW centered school-credit footer block.
                   position: relative (absolute would clip under BottomNav) —
                   pushed to middle of screen's lower half by flex-gutter spacer
                   siblings in .profileCard. */}
                <View className={styles.schoolFooter}>
                  <Text className={styles.schoolFooterText} style={{ color: darkMode ? '#938EB0' : '#8E87A5' }}>
                    CryingSense • Bukidnon State University
                  </Text>
                </View>
              </View>
            </>
          ) : (
            /* Edit mode */
            <View className={classnames(styles.editCard, darkMode && styles.cardDark)}>
              <View className={styles.editAvatarWrap}>
                <Image
                  className={styles.editAvatar}
                  src={draftAvatar.url}
                  mode="aspectFill"
                />
              </View>

              <View className={styles.nameEditSection}>
                <Text className={styles.sectionLabel} style={{ color: cardSubColor }}>Baby's Name</Text>
                <View className={classnames(styles.nameInput, darkMode && styles.nameInputDark)}>
                  <Input
                    className={styles.inputText}
                    value={draftName}
                    maxlength={MAX_NAME_LEN + 10}
                    onInput={(e) => handleNameInput(e.detail.value)}
                    placeholder="Enter baby's name"
                    placeholderStyle="color: #86909C"
                  />
                </View>
                <Text className={styles.charCount} style={{ color: darkMode ? '#86909C' : '#86909C' }}>
                  {draftName.length} / {MAX_NAME_LEN}
                </Text>
              </View>

              <View className={styles.avatarSection}>
                <Text className={styles.sectionLabel} style={{ color: cardSubColor }}>Select Avatar</Text>
                <View className={styles.avatarGrid}>
                  {AVATAR_OPTIONS.map((a) => {
                    const selected = draftAvatar.id === a.id;
                    return (
                      <View
                        key={a.id}
                        className={classnames(styles.avatarOption, selected && styles.avatarSelected)}
                        onClick={() => pickAvatar(a.id, a.url)}
                      >
                        <Image className={styles.avatarOptImg} src={a.url} mode="aspectFill" />
                        {selected && <View className={styles.avatarCheck}>✓</View>}
                      </View>
                    );
                  })}
                </View>
              </View>

              <Button className={styles.saveBtn} onClick={onSaveClick}>
                Save Changes
              </Button>
            </View>
          )}
        </View>
        <View className={styles.bottomSpacer} />
      </ScrollView>

      {!editing && <BottomNav active="profile" darkMode={darkMode} />}

      <ConfirmModal
        visible={showConfirm}
        title="Save Changes"
        message="Are you sure you want to update the baby's profile?"
        confirmText="Save"
        cancelText="Cancel"
        confirmColor="#165DFF"
        darkMode={darkMode}
        onConfirm={confirmSave}
        onCancel={() => setShowConfirm(false)}
      />

      <Toast visible={showLenError} message="Name must not exceed 50 characters" type="error" />
    </View>
  );
};

export default ProfilePage;
