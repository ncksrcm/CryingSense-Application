import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  getDatabase,
  type Database,
  ref,
  onValue,
  off,
  push,
  set,
  update,
  remove,
} from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyCRfvcz3QIVC_4e69zYZUq2dLf7bYuCKQk",
  authDomain: "cryingsense.firebaseapp.com",
  databaseURL:
    "https://cryingsense-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "cryingsense",
  storageBucket: "cryingsense.firebasestorage.app",
  messagingSenderId: "297101442271",
  appId: "1:297101442271:web:d41a05aaa0760dfae33d6a",
  measurementId: "G-N7GMPF40E1",
};

let app: FirebaseApp | null = null;
let db: Database | null = null;

try {
  app = initializeApp(firebaseConfig);
  db = getDatabase(app);
} catch (err) {
  console.warn("[Firebase] init failed:", err);
}

export const firebaseApp = app;
export const firebaseDb = db;

export { ref, onValue, off, push, set, update, remove };

export const paths = {
  detections: "/detections",
  notifications: "/notifications",
  deviceStatus: "/device/status",
  profile: "/baby/profile",
};
