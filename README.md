# Smart Faculty Availability System

An IoT Smart Campus dashboard that displays faculty availability based on door lock status. Designed for future integration with ESP32 + magnetic reed switch sensors.

**Door Locked** → Not Available | **Door Unlocked** → Available

---

## Project Structure

```
smart-faculty-dashboard/
├── index.html      # Main dashboard (public view + admin controls when logged in)
├── login.html      # Admin login (Firebase Email/Password auth)
├── style.css       # Glassmorphism styles & animations
├── script.js       # Dashboard logic, search, auth, real-time updates
├── firebase.js     # Firebase initialization, Firestore & Auth
└── README.md       # This file
```

---

## 1. How to Connect Firebase

### Step 1: Create a Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click **"Add project"** and follow the wizard
3. Enable **Google Analytics** (optional, can skip)

### Step 2: Add a Web App

1. In your project, click the **Web icon** `</>`
2. Register app with nickname e.g. `smart-faculty-dashboard`
3. Copy the `firebaseConfig` object

### Step 4: Enable Email/Password Authentication (Admin Login)

1. In Firebase Console, go to **Build → Authentication**
2. Click **"Get started"**
3. Open **Sign-in method** tab → Enable **Email/Password**
4. Create an admin user: **Users** tab → **Add user** (email + password)

### Step 3: Update firebase.js

1. Open `firebase.js`
2. Replace the placeholder values with your Firebase config:

```javascript
const firebaseConfig = {
    apiKey: "YOUR_API_KEY",           // ← Paste your values
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
};
```

---

## 2. How to Run the Website (VS Code Live Server)

1. Install **Live Server** extension in VS Code:
   - Press `Ctrl+Shift+X` to open Extensions
   - Search for **"Live Server"**
   - Install by Ritwick Dey

2. Open the project folder in VS Code

3. Right-click `index.html` → **"Open with Live Server"**

4. The dashboard will open in your browser (typically `http://127.0.0.1:5500`)

---

## 3. How to Create the Firestore Database

### Step 1: Enable Firestore

1. In Firebase Console, go to **Build → Firestore Database**
2. Click **"Create database"**
3. Start in **Production mode** (we'll add rules next)
4. Choose a region close to you

### Step 2: Set Firestore Security Rules

Go to **Firestore → Rules** and use:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /faculty/{docId} {
      allow read, write: if true;  // For development/demo only
      // For production, use: allow read: if true; allow write: if request.auth != null;
    }
  }
}
```

> ⚠️ The rule above allows anyone to read/write. For a real project, restrict writes with authentication.

### Step 3: Add Faculty Documents

1. Go to **Firestore → Data**
2. Click **"Start collection"**
3. Collection ID: `faculty`
4. Add documents with these fields:

| Field       | Type   | Example          |
|------------|--------|------------------|
| name       | string | Dr Sharma        |
| room       | string | C301             |
| status     | string | available        |
| lastUpdated| string | 10:45 AM         |

**Status values:** `available` or `not_available`

#### Sample Documents (add 10 faculty):

| name      | room | status       | lastUpdated |
|-----------|------|--------------|-------------|
| Dr Sharma | C301 | available    | 10:45 AM    |
| Dr Mehta  | C305 | not_available| 11:02 AM    |
| Dr Patel  | C302 | available    | 9:30 AM     |
| Dr Singh  | C303 | not_available| 10:15 AM    |
| Dr Gupta  | C304 | available    | 11:00 AM    |
| Dr Kumar  | C306 | not_available| 9:45 AM     |
| Dr Reddy  | C307 | available    | 10:20 AM    |
| Dr Nair   | C308 | available    | 10:55 AM    |
| Dr Iyer   | C309 | not_available| 11:10 AM    |
| Dr Joshi  | C310 | available    | 9:00 AM     |

---

## 4. Admin Login & Simulation

- **Students** see the dashboard (statistics + faculty cards) only. No simulation controls.
- **Admins** log in via `login.html` to see the **Admin Control Panel** with simulation buttons.

### How to Simulate Status Updates (Admin only)

1. Go to `login.html` and sign in with your admin email/password
2. You’ll be redirected to `index.html` with the simulation panel visible
3. Click any faculty button (e.g. **"Dr Sharma: Set Not Available"**)
2. The status will update in Firestore
3. The dashboard updates **instantly** via `onSnapshot`

This simulates what will happen when the ESP32 sends updates:
- Door **unlocked** → status = `available`
- Door **locked** → status = `not_available`

---

## Future: ESP32 Integration

Your ESP32 with a magnetic reed switch will:

1. Detect door open/closed (reed switch)
2. Map: **Door closed** → locked → `not_available`  
   **Door open** → unlocked → `available`
3. Send updates to Firestore using the Firebase REST API or Arduino Firebase library

Example Firebase REST API call:
```
PATCH https://firestore.googleapis.com/v1/projects/YOUR_PROJECT_ID/databases/(default)/documents/faculty/DOC_ID
```

---

## Tech Stack

- **Frontend:** HTML, TailwindCSS (CDN), Vanilla JavaScript
- **Backend:** Firebase Firestore (real-time), Firebase Auth (admin login)
- **No Node.js or custom server needed**

---

## Troubleshooting

| Problem              | Solution                                                                 |
|----------------------|--------------------------------------------------------------------------|
| "Failed to load"     | Check Firebase config in `firebase.js` and Firestore rules              |
| No data showing      | Ensure collection is named `faculty` and documents have correct fields  |
| CORS errors          | Use Live Server (not `file://`) – Firestore needs HTTP/HTTPS            |
| Login fails          | Enable Email/Password in Authentication → Sign-in method, create a user |
