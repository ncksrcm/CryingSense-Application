export type CryClass = 'Tired' | 'Hunger' | 'Discomfort' | 'Belly Pain' | 'Burp';

export interface DetectionRecord {
  id: string;
  cryClass: CryClass;
  confidence: number;
  timestamp: number;
  date: string;
  time: string;
  isNew?: boolean;
}

export interface NotificationItem extends DetectionRecord {
  read: boolean;
}

export interface BabyProfile {
  name: string;
  avatar: string;
  avatarId: number;
  // FCM registration token issued by Google Play Services on this device.
  // Populated by initializePushNotifications() on app mount if the user has
  // the APK installed with google-services.json available. The IoT / Python
  // side can read this value from /baby/profile/fcmToken via Firebase RTDB
  // and address FCM pushes directly to this phone when a cry is detected.
  fcmToken?: string;
}

export interface AppSettings {
  notificationEnabled: boolean;
  soundAlertEnabled: boolean;
  darkModeEnabled: boolean;
}

export type FilterType = 'All' | 'Today' | 'Yesterday' | 'This Week';
