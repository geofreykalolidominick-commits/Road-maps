// Sixseven Hub — Shared Configuration (Public Client Constants Only)
// Keep all payment gateway secrets & Firebase Admin credentials inside your Cloudflare Worker.

export const APP_CONFIG = {
  appName: "Sixseven Hub",
  tiers: {
    STANDARD: "standard",
    PREMIUM: "premium"
  },
  subscription: {
    currency: "TZS",
    amount: 900, // Display/target price; note Malipopay MNO collections enforce a TZS 1,000 live minimum
    durationDays: 30,
    trialDays: 3
  },
  // Restrict ONLY paediatric inside Deep Revision Mode for Standard users;
  // all other subjects remain available in Standard Mode.
  premiumOnlyRevisionSubjects: ["paediatric"],

  // Set this to your deployed Cloudflare Worker base URL when ready
  // e.g. "https://sixseven-billing.<your-subdomain>.workers.dev"
  billingWorkerUrl: "",

  // Optional fallback reusable link (e.g., AzamPay Lipia Link / Malipopay link) if worker checkout isn't active
  fallbackPaymentUrl: "",

  // Personal Admin accounts (bypass payment & unlock Premium Mode immediately)
  adminEmails: [],
  adminUids: [],

  // Supported Tanzanian MNO labels for push-payment UI
  mnoOptions: [
    { value: "Mpesa", label: "Vodacom M-Pesa" },
    { value: "Airtel", label: "Airtel Money" },
    { value: "Tigo", label: "Mixx by YAS (Tigo Pesa)" },
    { value: "Halopesa", label: "HaloPesa" },
    { value: "Azampesa", label: "AzamPesa" }
  ]
};

// Replace with your Firebase Web SDK v11.6.0 config object
export const FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

export const DB_PATHS = {
  subscribers: "subscribers",
  trials: "trials"
};
