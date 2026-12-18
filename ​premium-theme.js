// Sixseven Hub — Isolated Glassmorphism Theme Controller
// Only toggles visual classes & mode button states; zero billing or game logic here.

export function applyPremiumTheme(subState, { standardBtn, premiumBtn, badgeEl } = {}) {
  const isPremium = Boolean(subState?.isPremium);
  const source = subState?.source || "standard";

  // Toggle Glassmorphism stylesheet rules defined in premium-glass.css
  document.body.classList.toggle("premium-glass-active", isPremium);

  // Highlight active button inside the 1/3 Standard | 2/3 Premium split row
  if (standardBtn) {
    standardBtn.classList.toggle("active-mode", !isPremium);
    standardBtn.setAttribute("aria-pressed", String(!isPremium));
  }

  if (premiumBtn) {
    premiumBtn.classList.toggle("active-mode", isPremium);
    premiumBtn.setAttribute("aria-pressed", String(isPremium));

    if (source === "admin") {
      premiumBtn.textContent = "Premium (Admin)";
    } else if (source === "trial") {
      premiumBtn.textContent = "Premium (Trial)";
    } else if (source === "paid") {
      premiumBtn.textContent = "Premium ✓";
    } else {
      premiumBtn.textContent = "Premium";
    }
  }

  // Optional status pill inside header or drawer if you add one later
  if (badgeEl) {
    if (!isPremium) {
      badgeEl.textContent = "Standard";
      badgeEl.classList.add("hidden");
    } else {
      badgeEl.textContent =
        source === "admin"
          ? "Admin"
          : source === "trial"
          ? "3-Day Trial"
          : "Premium";
      badgeEl.classList.remove("hidden");
    }
  }
}
