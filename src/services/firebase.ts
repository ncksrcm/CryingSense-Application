import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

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

const app = initializeApp(firebaseConfig);

export const database = getDatabase(app);
