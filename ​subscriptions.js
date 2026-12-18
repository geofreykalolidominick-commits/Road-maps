// Sixseven Hub — Auth, Subscriptions, 3-Day Trial & Push-Payment Gate
import { APP_CONFIG, DB_PATHS } from "./config.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export class SubscriptionManager {
  constructor({ auth, db, authFns, dbFns, onStateChange }) {
    this.auth = auth;
    this.db = db;
    this.authFns = authFns;
    this.dbFns = dbFns;
    this.onStateChange = onStateChange;

    this.user = null;
    this.subRecord = null;
    this.trialRecord = null;
    this.activeTier = APP_CONFIG.tiers.STANDARD;
    this.accessSource = "standard"; // "admin" | "paid" | "trial" | "standard"
    this.modalEl = null;
    this.pendingAction = null; // optional callback after unlocking premium
  }

  async init() {
    this.ensureModal();

    this.authFns.onAuthStateChanged(this.auth, async (user) => {
      if (!user) {
        try {
          await this.authFns.signInAnonymously(this.auth);
        } catch (err) {
          console.error("Anonymous auth failed:", err);
          this.emitState();
        }
        return;
      }

      this.user = user;
      await this.refreshAccessState();
    });
  }

  isAdmin(user = this.user) {
    if (!user) return false;
    if (APP_CONFIG.adminUids.includes(user.uid)) return true;
    if (user.email && APP_CONFIG.adminEmails.includes(user.email.toLowerCase())) {
      return true;
    }
    return false;
  }

  async refreshAccessState() {
    const user = this.user;
    if (!user) {
      this.activeTier = APP_CONFIG.tiers.STANDARD;
      this.accessSource = "standard";
      this.emitState();
      return;
    }

    if (this.isAdmin(user)) {
      this.activeTier = APP_CONFIG.tiers.PREMIUM;
      this.accessSource = "admin";
      this.emitState();
      return;
    }

    const now = Date.now();
    let subRecord = null;
    let trialRecord = null;

    try {
      const subSnap = await this.dbFns.get(
        this.dbFns.ref(this.db, `${DB_PATHS.subscribers}/${user.uid}`)
      );
      if (subSnap.exists()) subRecord = subSnap.val();
    } catch (err) {
      console.warn("Could not read subscriber record:", err);
    }

    try {
      const trialSnap = await this.dbFns.get(
        this.dbFns.ref(this.db, `${DB_PATHS.trials}/${user.uid}`)
      );
      if (trialSnap.exists()) trialRecord = trialSnap.val();
    } catch (err) {
      console.warn("Could not read trial record:", err);
    }

    this.subRecord = subRecord;
    this.trialRecord = trialRecord;

    const paidActive = Boolean(
      subRecord &&
        subRecord.active === true &&
        Number(subRecord.expiresAt || 0) > now
    );

    const trialActive = Boolean(
      trialRecord &&
        Number(trialRecord.expiresAt || 0) > now
    );

    if (paidActive) {
      this.activeTier = APP_CONFIG.tiers.PREMIUM;
      this.accessSource = "paid";
    } else if (trialActive) {
      this.activeTier = APP_CONFIG.tiers.PREMIUM;
      this.accessSource = "trial";
    } else {
      this.activeTier = APP_CONFIG.tiers.STANDARD;
      this.accessSource = "standard";
    }

    this.emitState();
  }

  getState() {
    return {
      tier: this.activeTier,
      isPremium: this.activeTier === APP_CONFIG.tiers.PREMIUM,
      source: this.accessSource,
      user: this.user,
      isAnonymous: !this.user || this.user.isAnonymous,
      trialUsed: Boolean(this.trialRecord && this.trialRecord.used),
      subRecord: this.subRecord,
      trialRecord: this.trialRecord
    };
  }

  emitState() {
    if (typeof this.onStateChange === "function") {
      this.onStateChange(this.getState());
    }
  }

  // Only Paediatric inside Deep Revision Mode is gated for Standard users.
  isRevisionSubjectLocked(subjectKey) {
    if (this.activeTier === APP_CONFIG.tiers.PREMIUM) return false;
    const normalized = String(subjectKey || "").toLowerCase();
    return APP_CONFIG.premiumOnlyRevisionSubjects.includes(normalized);
  }

  switchToStandard() {
    this.activeTier = APP_CONFIG.tiers.STANDARD;
    this.emitState();
  }

  async requestPremiumAccess(onUnlocked = null) {
    this.pendingAction = onUnlocked;
    await this.refreshAccessState();

    if (this.activeTier === APP_CONFIG.tiers.PREMIUM) {
      this.finishPremiumUnlock();
      return;
    }

    this.openModal();
  }

  finishPremiumUnlock() {
    this.closeModal();
    this.emitState();
    if (typeof this.pendingAction === "function") {
      const cb = this.pendingAction;
      this.pendingAction = null;
      cb();
    }
  }

  ensureModal() {
    if (document.getElementById("sixsevenSubModal")) {
      this.modalEl = document.getElementById("sixsevenSubModal");
      return;
    }

    const backdrop = document.createElement("div");
    backdrop.id = "sixsevenSubModal";
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="subModalTitle">
        <div class="modal-header">
          <h2 id="subModalTitle">Unlock Premium Mode</h2>
          <button type="button" id="subCloseBtn" aria-label="Close">✕</button>
        </div>

        <p class="status-line" id="subAuthStatus">
          Sign in or create an account so your subscription & 3-day trial stay synced across devices.
        </p>

        <div id="subAuthSection" class="drawer-stack" style="margin-bottom: 14px;">
          <input type="email" id="subEmailInput" placeholder="Email address" class="name-input" autocomplete="email" />
          <input type="password" id="subPasswordInput" placeholder="Password (6+ chars)" class="name-input" autocomplete="current-password" />
          <div class="turns-row">
            <button type="button" class="primary" id="subSignInBtn">Sign In</button>
            <button type="button" id="subSignUpBtn">Sign Up & Link Device</button>
          </div>
        </div>

        <div id="subCheckoutSection" class="hidden" style="border-top: 1px solid var(--border); padding-top: 14px;">
          <div class="card-title">Mobile Money Push Payment (${APP_CONFIG.subscription.currency} ${APP_CONFIG.subscription.amount} / ${APP_CONFIG.subscription.durationDays} days)</div>
          <div class="drawer-stack">
            <select id="subMnoSelect" class="seat-select">
              ${APP_CONFIG.mnoOptions
                .map((m) => `<option value="${m.value}">${m.label}</option>`)
                .join("")}
            </select>
            <input type="tel" id="subPhoneInput" placeholder="2557XXXXXXXX" class="name-input" inputmode="numeric" />
            <div class="turns-row">
              <button type="button" class="success" id="subPushPayBtn">Send Push Payment</button>
              <button type="button" id="subTrialBtn">Start 3-Day Free Trial</button>
            </div>
          </div>
        </div>

        <div class="status-line" id="subFeedbackMsg" style="min-height: 20px;"></div>
      </div>
    `;

    document.body.appendChild(backdrop);
    this.modalEl = backdrop;

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) this.closeModal();
    });
    backdrop.querySelector("#subCloseBtn").addEventListener("click", () => this.closeModal());
    backdrop.querySelector("#subSignInBtn").addEventListener("click", () => this.handleSignIn());
    backdrop.querySelector("#subSignUpBtn").addEventListener("click", () => this.handleSignUp());
    backdrop.querySelector("#subPushPayBtn").addEventListener("click", () => this.handlePushPayment());
    backdrop.querySelector("#subTrialBtn").addEventListener("click", () => this.handleStartTrial());
  }

  openModal() {
    this.syncModalSections();
    this.modalEl.classList.add("open");
  }

  closeModal() {
    if (this.modalEl) this.modalEl.classList.remove("open");
  }

  setFeedback(msg, isError = false) {
    const el = this.modalEl?.querySelector("#subFeedbackMsg");
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? "#fca5a5" : "#86efac";
  }

  syncModalSections() {
    const signedInPermanent = Boolean(this.user && !this.user.isAnonymous);
    const authSec = this.modalEl.querySelector("#subAuthSection");
    const checkoutSec = this.modalEl.querySelector("#subCheckoutSection");
    const statusEl = this.modalEl.querySelector("#subAuthStatus");

    if (signedInPermanent) {
      authSec.classList.add("hidden");
      checkoutSec.classList.remove("hidden");
      statusEl.textContent = `Signed in as ${this.user.email}. Choose push payment or start your 3-day trial.`;
    } else {
      authSec.classList.remove("hidden");
      checkoutSec.classList.add("hidden");
      statusEl.textContent =
        "Sign in or create an account first so your subscription stays intact when you switch devices.";
    }
  }

  async handleSignIn() {
    const email = this.modalEl.querySelector("#subEmailInput").value.trim();
    const password = this.modalEl.querySelector("#subPasswordInput").value;
    if (!email || !password) {
      return this.setFeedback("Enter both email and password.", true);
    }

    try {
      this.setFeedback("Signing in...");
      const cred = await this.authFns.signInWithEmailAndPassword(this.auth, email, password);
      this.user = cred.user;
      await this.refreshAccessState();

      if (this.activeTier === APP_CONFIG.tiers.PREMIUM) {
        this.finishPremiumUnlock();
      } else {
        this.syncModalSections();
        this.setFeedback("Signed in. No active subscription yet — pay or start your 3-day trial.");
      }
    } catch (err) {
      this.setFeedback(err.message || "Sign-in failed.", true);
    }
  }

  async handleSignUp() {
    const email = this.modalEl.querySelector("#subEmailInput").value.trim();
    const password = this.modalEl.querySelector("#subPasswordInput").value;
    if (!email || password.length < 6) {
      return this.setFeedback("Use a valid email and a password of at least 6 characters.", true);
    }

    try {
      this.setFeedback("Creating & linking account...");
      const credential = this.authFns.EmailAuthProvider.credential(email, password);

      let user = this.auth.currentUser;
      if (user && user.isAnonymous) {
        const linked = await this.authFns.linkWithCredential(user, credential);
        user = linked.user;
      } else {
        const created = await this.authFns.createUserWithEmailAndPassword(this.auth, email, password);
        user = created.user;
      }

      this.user = user;
      await this.refreshAccessState();
      this.syncModalSections();
      this.setFeedback("Account linked! Send push payment or start your 3-day trial.");
    } catch (err) {
      this.setFeedback(err.message || "Sign-up failed.", true);
    }
  }

  async handleStartTrial() {
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) {
      return this.setFeedback("Sign up or sign in first to start your trial.", true);
    }

    try {
      const trialRef = this.dbFns.ref(this.db, `${DB_PATHS.trials}/${user.uid}`);
      const existing = await this.dbFns.get(trialRef);
      if (existing.exists() && existing.val()?.used) {
        return this.setFeedback("3-day free trial has already been used on this account.", true);
      }

      const now = Date.now();
      const expiresAt = now + APP_CONFIG.subscription.trialDays * MS_PER_DAY;
      await this.dbFns.set(trialRef, {
        used: true,
        startedAt: now,
        expiresAt,
        email: user.email || ""
      });

      await this.refreshAccessState();
      this.finishPremiumUnlock();
    } catch (err) {
      this.setFeedback(err.message || "Could not activate trial.", true);
    }
  }

  async handlePushPayment() {
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) {
      return this.setFeedback("Sign up or sign in first.", true);
    }

    const phoneNumber = this.modalEl.querySelector("#subPhoneInput").value.trim();
    const mno = this.modalEl.querySelector("#subMnoSelect").value;
    if (!phoneNumber) {
      return this.setFeedback("Enter your mobile money number (e.g., 2557XXXXXXXX).", true);
    }

    if (!APP_CONFIG.billingWorkerUrl) {
      if (APP_CONFIG.fallbackPaymentUrl) {
        window.open(APP_CONFIG.fallbackPaymentUrl, "_blank", "noopener,noreferrer");
        return this.setFeedback("Opened payment link. Refresh status after completing payment.");
      }
      return this.setFeedback("Billing Worker URL is not configured yet in config.js.", true);
    }

    try {
      this.setFeedback("Sending mobile money push prompt...");
      const res = await fetch(`${APP_CONFIG.billingWorkerUrl}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: user.uid,
          email: user.email || "",
          phoneNumber,
          mno
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        return this.setFeedback(data.message || "Push payment failed.", true);
      }

      this.setFeedback("PIN prompt sent! Approve on your phone, then checking status...");

      // Poll briefly for webhook confirmation
      for (let i = 0; i < 6; i += 1) {
        await new Promise((r) => setTimeout(r, 3000));
        await this.refreshAccessState();
        if (this.activeTier === APP_CONFIG.tiers.PREMIUM) {
          this.finishPremiumUnlock();
          return;
        }
      }

      this.setFeedback("Still waiting for confirmation. Tap Premium again once approved.");
    } catch (err) {
      this.setFeedback(err.message || "Network error sending push payment.", true);
    }
  }
}
