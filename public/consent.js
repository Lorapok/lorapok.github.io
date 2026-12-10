/**
 * Lorapok Labs — process consent banner (analytics + Google AdSense).
 * Fail closed: adsense.js waits for lp:consent-marketing before loading tags.
 */
(function () {
  const STORAGE_KEY = "lp-process-consent";
  const VERSION = "2026-11-18";
  const BANNER_ID = "lp-consent-banner";
  const PREFERENCES_ID = "lp-consent-preferences";
  const GTM_ID = "GTM-MK42N9WX";
  const GTM_LOADED_KEY = "__lpGoogleTagManagerLoaded";
  const ADSENSE_CLIENT = "ca-pub-3756651399602872";
  const ADSENSE_LOADED_KEY = "__lpAdsenseScriptLoaded";
  const MARKETING_HOSTS = new Set(["lorapok.tech", "www.lorapok.tech"]);
  let previousFocus = null;
  let restorePreferencesFocus = false;

  function isProductionMarketingHost() {
    return MARKETING_HOSTS.has(String(window.location.hostname || "").toLowerCase());
  }

  function isOfficePerimeter() {
    const path = String(window.location.pathname || "");
    return path === "/office" || path.startsWith("/office/");
  }

  function readStored() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== VERSION) return null;
      if (parsed.marketing !== true && parsed.marketing !== false) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function writeStored(marketing) {
    const payload = {
      version: VERSION,
      marketing: Boolean(marketing),
      decidedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* private mode */
    }
    return payload;
  }

  function loadGoogleTagManager() {
    if (!isProductionMarketingHost()) return;
    if (window[GTM_LOADED_KEY]) return;
    window[GTM_LOADED_KEY] = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://lorapok.tech/metrics/gtm.js?id=${GTM_ID}`;
    document.head.appendChild(script);
  }

  function loadAdsense() {
    if (!isProductionMarketingHost()) return;
    if (window[ADSENSE_LOADED_KEY]) return;
    window[ADSENSE_LOADED_KEY] = true;
    const script = document.createElement("script");
    script.async = true;
    script.crossOrigin = "anonymous";
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
    document.head.appendChild(script);
  }

  function allowMarketing() {
    if (!isProductionMarketingHost()) {
      document.dispatchEvent(
        new CustomEvent("lp:consent-marketing-skipped", {
          detail: { version: VERSION, reason: "non-production-host" },
        }),
      );
      return;
    }
    loadGoogleTagManager();
    loadAdsense();
    document.dispatchEvent(new CustomEvent("lp:consent-marketing", { detail: { version: VERSION } }));
  }

  function revokeMarketing() {
    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        analytics_storage: "denied",
      });
    }
    if (typeof window.fbq === "function") window.fbq("consent", "revoke");
    document.dispatchEvent(new CustomEvent("lp:consent-withdrawn", { detail: { version: VERSION } }));
  }

  function hideBanner() {
    const node = document.getElementById(BANNER_ID);
    if (node?.contains(document.activeElement)) restorePreferencesFocus = true;
    if (node) node.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
  }

  function decide(allow) {
    const wasAllowed = readStored()?.marketing === true;
    const stored = writeStored(allow);
    window.__LP_PROCESS_CONSENT__ = stored;
    hideBanner();
    restoreChoiceButton();
    if (allow) {
      allowMarketing();
    } else if (wasAllowed) {
      revokeMarketing();
      // Reload to remove already-executed marketing runtimes from memory. Stored
      // consent remains denied, so the next page load stays essential-only.
      window.setTimeout(() => window.location.reload(), 50);
    }
  }

  function renderPreferencesButton() {
    const existing = document.getElementById(PREFERENCES_ID);
    if (existing) return existing;
    const button = document.createElement("button");
    button.id = PREFERENCES_ID;
    button.className = "lp-consent-preferences";
    button.type = "button";
    button.textContent = "Privacy choices";
    button.setAttribute("aria-controls", BANNER_ID);
    button.setAttribute("aria-expanded", "false");
    button.addEventListener("click", () => renderBanner(true));
    document.body.appendChild(button);
    return button;
  }

  function restoreChoiceButton() {
    const button = renderPreferencesButton();
    button.hidden = false;
    button.setAttribute("aria-expanded", "false");
    if (restorePreferencesFocus) button.focus();
    restorePreferencesFocus = false;
  }

  function renderBanner(openedByVisitor = false) {
    if (document.getElementById(BANNER_ID)) return;
    previousFocus = openedByVisitor ? document.activeElement : null;
    restorePreferencesFocus = openedByVisitor;
    const preferencesButton = document.getElementById(PREFERENCES_ID);
    if (preferencesButton) {
      preferencesButton.hidden = true;
      preferencesButton.setAttribute("aria-expanded", "true");
    }
    const stored = readStored();
    const bar = document.createElement("section");
    bar.id = BANNER_ID;
    bar.className = "lp-consent-banner";
    bar.setAttribute("aria-labelledby", "lp-consent-title");
    bar.innerHTML = `
      <div class="lp-consent-banner-inner">
        <div class="lp-consent-intro">
          <h2 id="lp-consent-title">Your cookie choices</h2>
          <p class="lp-consent-copy">Essential storage keeps the site working. With your permission, we also use Google and Meta tags for advertising and measurement. You can browse without allowing optional tags and change your choice anytime. <a href="/privacy/">Privacy policy</a></p>
        </div>
        <div class="lp-consent-actions">
          <button type="button" class="lp-consent-btn" data-consent="accept">Accept all</button>
          <button type="button" class="lp-consent-btn" data-consent="decline">Essential only</button>
          <button type="button" class="lp-consent-btn lp-consent-btn--secondary" data-consent="customize" aria-expanded="false" aria-controls="lp-consent-settings">Customize</button>
        </div>
        <div id="lp-consent-settings" class="lp-consent-settings" hidden>
          <p><strong>Essential storage is always on.</strong> It remembers this choice and supports basic site functions.</p>
          <label><input type="checkbox" data-consent="optional"> <strong>Advertising and measurement</strong></label>
          <p>Enables optional Google Tag Manager, Google AdSense and campaign measurement tags together.</p>
          <button type="button" class="lp-consent-btn" data-consent="save">Save choices</button>
        </div>
        ${stored ? '<button type="button" class="lp-consent-btn lp-consent-btn--secondary" data-consent="close">Keep current choice</button>' : ''}
      </div>`;
    document.body.appendChild(bar);

    const customize = bar.querySelector('[data-consent="customize"]');
    const settings = bar.querySelector("#lp-consent-settings");
    const optional = bar.querySelector('[data-consent="optional"]');
    optional.checked = stored?.marketing === true;
    const showSettings = (open) => {
      settings.hidden = !open;
      customize.setAttribute("aria-expanded", String(open));
      if (open) optional.focus();
      else customize.focus();
    };
    const close = () => {
      hideBanner();
      restoreChoiceButton();
    };

    bar.querySelector('[data-consent="accept"]').addEventListener("click", () => decide(true));
    bar.querySelector('[data-consent="decline"]').addEventListener("click", () => decide(false));
    bar.querySelector('[data-consent="save"]').addEventListener("click", () => decide(optional.checked));
    customize.addEventListener("click", () => showSettings(settings.hidden));
    bar.querySelector('[data-consent="close"]')?.addEventListener("click", close);
    bar.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (!settings.hidden) {
        event.preventDefault();
        showSettings(false);
      } else if (stored) {
        event.preventDefault();
        close();
      }
    });
    if (openedByVisitor) customize.focus();
  }

  window.LP_PROCESS_CONSENT = {
    version: VERSION,
    get: readStored,
    isProductionMarketingHost,
    allowMarketing,
    showChoices: renderBanner,
    withdraw: () => decide(false),
  };

  function boot() {
    if (isOfficePerimeter()) {
      window.__LP_PROCESS_CONSENT__ = readStored();
      return;
    }
    const stored = readStored();
    window.__LP_PROCESS_CONSENT__ = stored;
    if (stored?.marketing === true) {
      allowMarketing();
      renderPreferencesButton();
      return;
    }
    if (stored?.marketing === false) {
      renderPreferencesButton();
      return;
    }
    renderBanner();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
