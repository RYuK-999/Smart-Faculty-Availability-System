/**
 * Firebase Configuration & Firestore Setup
 * ---------------------------------------
 * This file initializes Firebase and exposes:
 * - Firestore database (for faculty data)
 * - Firebase Auth (for admin login) - use firebase.auth()
 */

// Your web app's Firebase configuration
// Get this from: Firebase Console -> Project Settings -> General -> Your apps
const firebaseConfig = {
  apiKey: "AIzaSyDfV1wvjD4hFMAZADpElmcSnERIVuHnJPg",
  authDomain: "smart-faculty-dashboard.firebaseapp.com",
  projectId: "smart-faculty-dashboard",
  storageBucket: "smart-faculty-dashboard.firebasestorage.app",
  messagingSenderId: "1024221350578",
  appId: "1:1024221350578:web:2af09e73c0391e498717ab",
  measurementId: "G-7FWDZ2740E"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Get Firestore database reference
// Firestore stores data in collections (like folders) and documents (like files)
const db = firebase.firestore();

/**
 * Get reference to the "faculty" collection
 * Collection structure: faculty/{documentId}
 * Each document has: name, room, status, lastUpdated
 */
const facultyCollection = db.collection("faculty");
