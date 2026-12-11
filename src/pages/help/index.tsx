import React, { useState } from 'react';
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import styles from './index.module.scss';
import classnames from 'classnames';
import HeaderCard from '@/components/HeaderCard';
import { useAppStore } from '@/store';

type SectionId =
  | 'getting-started'
  | 'device-setup'
  | 'cry-detection'
  | 'troubleshoot'
  | 'faq'
  | 'contact';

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
    id: 'getting-started',
    title: 'Getting Started',
    icon: 'book',
    iconColor: '#6B5CE7',
    iconBg: 'rgba(107, 92, 231, 0.12)',
    subsections: [
      {
        title: 'What is CryingSense?',
        body: "CryingSense is an AI-based infant cry recognition system designed to analyze infant crying sounds and provide an estimated interpretation of the baby's possible needs.",
      },
      {
        title: 'How CryingSense Works',
        body: 'Infant Cry → IoT Microphone → Audio Processing → AI Cry Recognition → Detected Cry Category → Mobile App Notification',
      },
      {
        title: 'How to Use the App',
        body: `How to Use CryingSense
This can be a step-by-step guide:

Step 1: Connect the IoT Device
Make sure the device is powered on and properly connected.

Step 2: Configure the Device
Enter the required Wi-Fi/network configuration.

Step 3: Start Monitoring
Place the device in an appropriate location near the infant.

Step 4: Wait for Detection
The system analyzes detected crying sounds.

Step 5: View the Result
The detected cry category and confidence level are displayed in the app.

Step 6: Check Recent Activity
Previously detected events can be viewed in the Recent Activity/History section.`,
      },
    ],
  },
  {
    id: 'device-setup',
    title: 'Device Setup',
    icon: 'device',
    iconColor: '#6E7191',
    iconBg: 'rgba(110, 113, 145, 0.14)',
    subsections: [
      {
        title: 'Connect IoT Device',
        body: `Connecting the IoT Device

1. Turn on the IoT device.
2. Make sure the microphone is connected.
3. Connect the device to the required network.`,
      },
      {
        title: 'Wi-Fi Connection',
        body: `Connect Your Phone to Wi-Fi

1. Open your phone's Wi-Fi Settings.
2. Select the Wi-Fi network.
3. Enter the Wi-Fi password.
4. Make sure your phone shows Connected.
5. Return to the CryingSense app.`,
      },
      {
        title: 'Microphone Setup',
        body: `Microphone Setup

1. Make sure the microphone is securely connected.
2. Keep the microphone unobstructed.
3. Place it within an appropriate distance from the infant.
4. Avoid placing it directly beside loud sources.`,
      },
    ],
  },
  {
    id: 'cry-detection',
    title: 'Understanding Cry Detection',
    icon: 'cry',
    iconColor: '#6E7191',
    iconBg: 'rgba(110, 113, 145, 0.14)',
    subsections: [
      {
        title: 'Hunger',
        body: 'The system identifies audio patterns that may be associated with an infant crying due to hunger.',
      },
      {
        title: 'Belly Pain',
        body: 'The detected crying pattern may be associated with possible abdominal discomfort.',
      },
      {
        title: 'Need to Burp',
        body: 'The crying pattern may indicate possible discomfort related to needing to burp.',
      },
      {
        title: 'Discomfort',
        body: 'The crying may be associated with general discomfort.',
      },
      {
        title: 'Tiredness',
        body: 'The detected crying pattern may be associated with tiredness or the need for sleep.',
      },
      {
        title: 'Important Disclaimer',
        body: 'CryingSense provides AI-based predictions based on audio patterns. Results are not a medical diagnosis and should not replace professional medical advice or parental judgment.',
      },
    ],
  },
  {
    id: 'troubleshoot',
    title: 'Troubleshooting',
    icon: 'warn',
    iconColor: '#6E7191',
    iconBg: 'rgba(110, 113, 145, 0.14)',
    subsections: [
      {
        title: 'Device Not Connected',
        body: `Possible causes:
• Device is powered off.
• Wi-Fi/network is unavailable.
• Incorrect configuration.
• Device is too far from the network.

Try this:
1. Check the device power.
2. Check your Wi-Fi connection.
3. Verify the configuration.
4. Restart the IoT device.`,
      },
      {
        title: 'No Cry Detected',
        body: `Try this:
1. Make sure the IoT device is connected.
2. Check the microphone connection.
3. Make sure the microphone is not blocked.
4. Make sure the infant's crying is within the microphone's range.`,
      },
      {
        title: 'Incorrect Detection',
        body: 'CryingSense uses an AI model to classify crying sounds. Because infant cries can vary between individuals and environmental conditions can affect audio, the system may occasionally produce an incorrect prediction.',
      },
      {
        title: 'App Not Updating',
        body: `Try:
1. Check your internet connection.
2. Check the IoT device connection.
3. Refresh/reopen the app.
4. Restart the device if necessary.`,
      },
    ],
  },
  {
    id: 'faq',
    title: 'Frequently Asked Questions',
    icon: 'faq',
    iconColor: '#6B5CE7',
    iconBg: 'rgba(107, 92, 231, 0.12)',
    subsections: [
      {
        title: 'General FAQ',
        body: `What is CryingSense?
CryingSense is an AI-based system that detects and classifies infant crying into five possible categories using an IoT device and mobile application.

What types of crying can CryingSense recognize?
CryingSense recognizes five categories: Hunger, Belly Pain, Need to Burp, Discomfort, Tiredness.

Does CryingSense record or save the baby's crying?
CryingSense only detects and analyzes the infant's cry. The audio is not recorded or saved.

Does CryingSense provide a medical diagnosis?
CryingSense provides an AI-based prediction and should not be considered a medical diagnosis.

Why can the AI prediction sometimes be wrong?
The result may be affected by background noise, audio quality, microphone distance, or differences in infant crying.

Does the system work without the IoT device?
The IoT device is responsible for detecting the infant's cry and send the detection to the mobile app.

What should I do if the device disconnects?
Make sure your phone is connected to the correct Wi-Fi network and check that the IoT device is powered on. For more help, go to Device Troubleshooting.

Who should I contact if I encounter a problem?
If the problem continues, go to Contact Support to reach the CryingSense Development Team.

What does the confidence percentage mean?
It shows how confident the AI is in its detected cry category. A higher percentage means higher confidence, but it does not guarantee that the result is correct.`,
      },
    ],
  },
  {
    id: 'contact',
    title: 'Contact Support',
    icon: 'contact',
    iconColor: '#6E7191',
    iconBg: 'rgba(110, 113, 145, 0.14)',
    subsections: [
      {
        title: 'Need More Help?',
        body: `If you continue experiencing problems with CryingSense, please contact the development team for assistance.

Development Team
CryingSense Development Team
Bukidnon State University
College of Technologies

Support Email:
Cryingsense@gmail.com`,
      },
    ],
  },
];

const HelpPage: React.FC = () => {
  const { settings } = useAppStore();
  const darkMode = settings.darkModeEnabled;

  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    'getting-started': true,
  });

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
      const isStep = /^Step \d+:/.test(t);
      const isNum = /^\d+\./.test(t);
      const isBullet = t.startsWith('•') || t.startsWith('-') || t.startsWith('*');
      const isSubHeader =
        i > 0 &&
        t.length < 70 &&
        t.length > 3 &&
        /^[A-Z]/.test(t) &&
        !isStep && !isNum && !isBullet &&
        !t.includes('. ') &&
        lines[i - 1].trim() === '';
      return (
        <Text
          key={i}
          className={classnames(
            styles.contentLine,
            isStep && styles.stepLine,
            isNum && styles.numLine,
            isBullet && styles.bulletLine,
            isSubHeader && styles.subHeaderLine,
          )}
          style={{
            color: isStep ? titleColor : isSubHeader ? titleColor : subColor,
          }}
        >
          {l}
        </Text>
      );
    });
  };

  return (
    <View className={classnames(styles.page, darkMode && styles.dark)}>
      {/* Title card always on top (stagnant, not scrollable) */}
      <View className={styles.headerWrap}>
        <HeaderCard
          title="Help & Support"
          showBack
          darkMode={darkMode}
          onBack={handleBack}
        />
      </View>

      {/* Scrollable content area */}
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
                    {group.subsections.length === 0 && group.id !== 'faq' && group.id !== 'contact' ? null : null}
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
              CryingSense · Bukidnon State University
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
    case 'book':
      return (
        <View className={styles.svgBook}>
          <View className={styles.svgBook1} style={{ borderColor: color }} />
          <View className={styles.svgBook2} style={{ borderColor: color }} />
        </View>
      );
    case 'device':
      return (
        <View className={styles.svgDevice}>
          <View className={styles.sdBox} style={{ borderColor: color }} />
          <View className={styles.sdAnt} style={{ borderColor: color }} />
        </View>
      );
    case 'cry':
      return (
        <View className={styles.svgCry}>
          <View className={styles.scW1} style={{ background: color }} />
          <View className={styles.scW2} style={{ background: color }} />
          <View className={styles.scW3} style={{ background: color }} />
        </View>
      );
    case 'warn':
      return (
        <View className={styles.svgWarn}>
          <View className={styles.swTri} style={{ borderBottomColor: color }} />
          <View className={styles.swBang}>!</View>
        </View>
      );
    case 'faq':
      return (
        <View className={styles.svgFaq}>
          <View className={styles.sfCirc} style={{ borderColor: color }} />
          <View className={styles.sfQ} style={{ color }}>?</View>
        </View>
      );
    case 'contact':
      return (
        <View className={styles.svgContact}>
          <View className={styles.scAt} style={{ borderColor: color }} />
        </View>
      );
    case 'privacy':
      return (
        <View className={styles.svgPrivacy}>
          <View className={styles.spLockTop} style={{ borderColor: color }} />
          <View className={styles.spLockBody} style={{ background: color }} />
        </View>
      );
    default:
      return null;
  }
};

export default HelpPage;
