import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';
import HeaderCard from '@/components/HeaderCard';
import { useAppStore } from '@/store';

type SectionId =
  | 'audio-privacy'
  | 'data-handling'
  | 'safety-compliance';

interface Subsection {
  title: string;
  body: string;
}

interface Group {
  id: SectionId;
  title: string;
  icon: string;
  iconColor: string;
  iconBg: string;
  subsections: Subsection[];
}

const GROUPS: Group[] = [
  {
    id: 'audio-privacy',
    title: 'Audio Privacy',
    icon: 'privacy',
    iconColor: '#6B5CE7',
    iconBg: 'rgba(107, 92, 231, 0.12)',
    subsections: [
      {
        title: 'Microphone Usage',
        body: `CryingSense uses the IoT device's built-in microphone to detect infant crying in the surrounding environment.

The microphone is only used for the purpose of infant cry detection. It is never used for any other purpose, and is never streamed to or accessed by any third party outside the CryingSense processing pipeline.`,
      },
      {
        title: 'No Audio Recording',
        body: `CryingSense does NOT record, save, or store any infant audio files or raw audio samples.

The audio captured by the IoT device microphone is analyzed in real time by the cry detection system and is discarded immediately after processing. Once a cry category prediction has been produced, the raw audio used to produce that prediction is no longer retained anywhere in the system.`,
      },
      {
        title: 'What Is Actually Stored',
        body: `Only the following cry detection metadata is stored (in Firebase Realtime Database):

• Detected cry category (Hunger, Belly Pain, Need to Burp, Discomfort, Tiredness)
• AI confidence score (percent)
• Date and time of detection (timestamp)
• Cry classification ID used for history listing and notification

No audio waveform, audio file, or raw microphone data is ever stored or persisted.`,
      },
      {
        title: 'Analysis Result Disclaimer',
        body: `The Analysis Result screen explicitly displays the disclaimer:

  "The audio detected is not saved or recorded."

This disclaimer is permanently visible every time the user opens a detection result, so the parent can be confident that the infant's cry is not being recorded.`,
      },
    ],
  },
  {
    id: 'data-handling',
    title: 'Data Handling & Storage',
    icon: 'device',
    iconColor: '#6E7191',
    iconBg: 'rgba(110, 113, 145, 0.14)',
    subsections: [
      {
        title: 'Where Data Is Stored',
        body: `CryingSense uses Google Firebase Realtime Database (Asia-Southeast1 region) and Firebase Cloud Storage for the application's backend.

Project: cryingsense
Region: asia-southeast1

Detection metadata is written to the following paths:
  • /detections — cry detection history
  • /notifications — push notifications feed
  • /device/status — IoT device online/offline
  • /baby/profile — baby profile/settings`,
      },
      {
        title: 'What Cry Detection Metadata Contains',
        body: `Every detection record stored in Firebase contains only classification metadata, never raw audio:

• cryClass (Hunger / Belly Pain / Need to Burp / Discomfort / Tiredness)
• confidence (0-100% prediction confidence)
• timestamp / date / time
• deviceId (the IoT device that produced the detection)
• id (unique database key used for listing and delete operations)`,
      },
      {
        title: 'Data Retention & Deletion',
        body: `Cry detection history and notifications are retained in the database until the user explicitly deletes them from the mobile application.

Deleting from the app:
  • Swipe left on any detection card → Confirm → Delete single
  • Long press → enter multi-select mode → "Select All" (filtered) → trash icon → bulk delete
  • Same swipe/select/delete is available in Notifications.

When you tap Delete, the record is permanently removed from the Firebase database immediately. No copy is kept.`,
      },
      {
        title: 'Third-Party Sharing',
        body: `CryingSense does NOT sell, rent, share, or disclose any user data or detection metadata to any third party.

Google Firebase is used purely as the application's backend infrastructure for database, storage, and authentication. Firebase usage is governed by the Google Cloud Privacy Policy.

No advertising, tracking, or analytics SDKs are embedded in the CryingSense application beyond what Firebase provides.`,
      },
    ],
  },
  {
    id: 'safety-compliance',
    title: 'Safety & Compliance',
    icon: 'warn',
    iconColor: '#6E7191',
    iconBg: 'rgba(110, 113, 145, 0.14)',
    subsections: [
      {
        title: "Children's Privacy",
        body: `CryingSense is designed for use by parents or legal guardians of infants. The application does not knowingly collect personal information directly from children.

The baby profile (name, avatar, birthday, etc.) is entered and managed solely by the parent/guardian and remains stored under the parent/guardian account in Firebase. If you believe data has been collected in error, please contact Cryingsense@gmail.com and we will permanently remove it.`,
      },
      {
        title: 'Security Measures',
        body: `To protect detection and profile data:

• Firebase Realtime Database access is protected by Firebase Security Rules.
• Only the authenticated CryingSense user account can read/write their own detections, notifications, and profile records.
• All connections between the mobile app, IoT device, and Firebase use TLS (HTTPS/WSS) encryption.
• CryingSense server-side systems never have access to raw infant audio because audio is not recorded or sent.`,
      },
      {
        title: 'Not a Medical Device',
        body: `IMPORTANT: CryingSense is NOT a medical device and does NOT provide medical diagnoses, medical advice, or treatment recommendations.

CryingSense is an assistive tool designed to help parents and guardians interpret infant crying sounds. The AI predictions are informational only.

If your infant shows signs of distress, discomfort, fever, unusual lethargy, or any condition you are unsure about — consult a licensed pediatrician or qualified healthcare professional immediately. Always use your own parental judgment.`,
      },
      {
        title: 'Privacy Questions & Contact',
        body: `If you have any privacy, data protection, or security question about CryingSense:

Send an email to:
  Cryingsense@gmail.com

Or contact the development team directly:
  CryingSense Development Team
  Bukidnon State University
  College of Technologies

We respond to privacy inquiries within 3–5 business days.`,
      },
    ],
  },
];

const PrivacyPage: React.FC = () => {
  const { settings, loadFromStorage } = useAppStore();
  const darkMode = settings.darkModeEnabled;

  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    'audio-privacy': true,
  });

  useEffect(() => { loadFromStorage(); }, []);

  const toggle = (k: string) => {
    setExpanded((p) => ({ ...p, [k]: !p[k] }));
  };

  const handleBack = () => {
    try {
      const pages = Taro.getCurrentPages();
      if (pages && pages.length > 1) {
        Taro.navigateBack();
        return;
      }
    } catch (e) {
      // ignore; fall through to redirect below
    }
    Taro.redirectTo({ url: '/pages/settings/index' });
  };

  const titleColor = darkMode ? '#F3F0FF' : '#2C254A';
  const subColor = darkMode ? '#C8C3DD' : '#5B5476';
  const tertColor = darkMode ? '#938EB0' : '#8E87A5';

  const renderBody = (text: string) => {
    const lines = text.split('\n');
    return lines.map((l, i) => {
      const t = l.trim();
      const isNum = /^\d+\./.test(t);
      const isBullet = t.startsWith('•') || t.startsWith('-') || t.startsWith('*');
      const isSubHeader =
        i > 0 &&
        t.length < 70 &&
        t.length > 3 &&
        /^[A-Z]/.test(t) &&
        !isNum && !isBullet &&
        !t.includes('. ') &&
        lines[i - 1].trim() === '';
      return (
        <Text
          key={i}
          className={classnames(
            styles.contentLine,
            isNum && styles.numLine,
            isBullet && styles.bulletLine,
            isSubHeader && styles.subHeaderLine,
          )}
          style={{
            color: isSubHeader ? titleColor : subColor,
          }}
        >
          {l}
        </Text>
      );
    });
  };

  return (
    <View className={classnames(styles.page, darkMode && styles.dark)}>
      <View className={styles.headerWrap}>
        <HeaderCard
          title="Privacy & Safety"
          showBack
          darkMode={darkMode}
          onBack={handleBack}
        />
      </View>

      <ScrollView scrollY className={styles.scrollArea} scrollWithAnimation enhanced showScrollbar lowerThreshold={50} upperThreshold={50}>
        <View className={styles.pad}>
          {GROUPS.map((group) => {
            const isOpen = !!expanded[group.id];
            return (
              <View key={group.id} className={styles.section}>
                <View
                  className={classnames(styles.groupHeader, darkMode && styles.groupDark)}
                  onClick={() => toggle(group.id)}
                >
                  <View className={styles.groupIconArea} style={{ background: group.iconBg }}>
                    <GroupIcon name={group.icon} color={group.iconColor} />
                  </View>
                  <Text className={styles.groupTitle} style={{ color: titleColor }}>
                    {group.title}
                  </Text>
                  <View className={classnames(styles.chev, isOpen && styles.chevOpen)} />
                </View>

                {isOpen && (
                  <View className={styles.groupBody}>
                    {group.subsections.map((sub, idx) => (
                      <View key={`${group.id}-${idx}`} className={styles.subSection}>
                        <View className={classnames(styles.subHeader, darkMode && styles.cardDark)}>
                          <Text className={styles.subTitle} style={{ color: titleColor }}>
                            {sub.title}
                          </Text>
                        </View>
                        <View className={classnames(styles.subBody, darkMode && styles.childBodyDark)}>
                          {renderBody(sub.body)}
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}

          <View className={styles.footer}>
            <Text className={styles.footerText} style={{ color: tertColor }}>
              Last updated · CryingSense · Bukidnon State University
            </Text>
          </View>
        </View>
        <View className={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
};

const GroupIcon: React.FC<{ name: string; color: string }> = ({ name, color }) => {
  switch (name) {
    case 'privacy':
      return (
        <View className={styles.svgPrivacy}>
          <View className={styles.spLockTop} style={{ borderColor: color }} />
          <View className={styles.spLockBody} style={{ background: color }} />
        </View>
      );
    case 'device':
      return (
        <View className={styles.svgDevice}>
          <View className={styles.sdBox} style={{ borderColor: color }} />
          <View className={styles.sdAnt} style={{ borderColor: color }} />
        </View>
      );
    case 'warn':
      return (
        <View className={styles.svgWarn}>
          <View className={styles.swTri} style={{ borderBottomColor: color }} />
          <View className={styles.swBang}>!</View>
        </View>
      );
    default:
      return null;
  }
};

export default PrivacyPage;
