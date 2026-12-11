import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.buksu.cryingsense',
  appName: 'Cryingsense',
  webDir: 'www',
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_cryingsense',
      iconColor: '#165DFF',
      sound: 'default',
    },
  },
};

export default config;
