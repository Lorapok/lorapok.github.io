/* eslint-disable react-refresh/only-export-components */
// src/dev/DevAuth.tsx
// Global Context for Lorapok Labs Developer Mode: Auth, API Keys, and Workspace State
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  browserLocalPersistence,
  getMultiFactorResolver,
  onAuthStateChanged,
  multiFactor,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  setPersistence,
  TotpMultiFactorGenerator,
  type MultiFactorError,
  type MultiFactorResolver,
  type TotpSecret,
  type User,
} from "firebase/auth";
import QRCode from "qrcode";
import { auth, googleProvider, isFirebaseConfigured, db } from "../lib/firebase";
import { collection, addDoc, serverTimestamp, setDoc, doc, getDoc, getDocFromServer, onSnapshot, deleteDoc } from "../lib/hostFirestore";
import { AI_PROVIDERS, type AIProviderId } from "./constants/providers";
import {
  hasOfficePermission,
  normalizeOfficeRole,
  type OfficeAccessStatus,
  type OfficePermission,
  type OfficeRole,
} from "./rbac";

export type { AIProviderId };
export type LogCategory = 'auth' | 'ai' | 'nav' | 'config' | 'system' | 'profile';

interface DevContextType {
  user: User | null;
  loading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  secondFactorState: SecondFactorState;
  secondFactorBusy: boolean;
  secondFactorError: string | null;
  secondFactorEnrollment: SecondFactorEnrollment | null;
  beginSecondFactorEnrollment: () => Promise<void>;
  confirmSecondFactorEnrollment: (pin: string) => Promise<void>;
  verifySecondFactorPin: (pin: string) => Promise<void>;
  setupDevicePin: (pin: string, confirmation: string, trustDevice?: boolean) => Promise<void>;
  verifyDevicePin: (pin: string) => Promise<void>;
  changeDevicePin: (currentPin: string, newPin: string, confirmation: string) => Promise<void>;
  lockSession: () => void;
  resetDevicePin: () => Promise<void>;
  restartSecureSignIn: () => Promise<void>;
  cancelSecondFactor: () => void;
  trustedDevices: TrustedDeviceRecord[];
  currentDeviceId: string;
  isCurrentDeviceTrusted: boolean;
  rememberBrowserDays: number;
  setRememberBrowserDays: (days: number) => void;
  trustCurrentDevice: () => Promise<void>;
  revokeTrustedDevice: (deviceId: string) => Promise<void>;
  isAdmin: boolean;
  hasOfficeRoleAccess: boolean;
  canAccessOffice: boolean;
  role: OfficeRole;
  accessStatus: OfficeAccessStatus;
  accessProfile: OfficeAccessProfile | null;
  can: (permission: OfficePermission) => boolean;
  
  // API Key Management
  apiKeys: Record<string, string>;
  setApiKey: (provider: AIProviderId, key: string) => void;
  activeProvider: AIProviderId;
  setActiveProvider: (id: AIProviderId) => void;
  activeModels: Record<string, string>;
  setActiveModel: (provider: AIProviderId, model: string) => void;
  
  // Analytics & Logging
  logEvent: (category: LogCategory, action: string, metadata?: Record<string, unknown>) => Promise<void>;
  logChat: (provider: AIProviderId, model: string, messages: { role: 'user' | 'assistant', content: string }[]) => Promise<void>;
  loginError: string | null;
  signingIn: boolean;
  hostModeEnabled: boolean;
}

type SecondFactorState = "idle" | "checking" | "enroll" | "challenge" | "reauthenticate" | "setup-device-pin" | "device-pin" | "verified";

interface SecondFactorEnrollment {
  qrDataUrl: string;
  secretKey: string;
}

export interface OfficeAccessProfile {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  role: OfficeRole;
  status: OfficeAccessStatus;
  department?: string;
  title?: string;
  lastLogin?: unknown;
}

const DevContext = createContext<DevContextType | undefined>(undefined);

export interface TrustedDeviceRecord {
  deviceId: string;
  label: string;
  userAgent: string;
  trustedAt: string;
  expiresAt: string;
  lastUsedAt: string;
}

const DEVICE_PIN_PREFIX = "lpk_device_pin_v1_";
const DEVICE_PIN_UNLOCKED_KEY = "lpk_device_pin_unlocked_uid";
const DEVICE_PIN_ATTEMPTS_PREFIX = "lpk_device_pin_attempts_";
const DEVICE_ID_KEY = "lpk_office_device_id";
const TRUSTED_DEVICE_PREFIX = "lpk_trusted_device_v1_";
const TRUSTED_UNLOCK_LEASE_PREFIX = "lpk_trusted_unlock_v1_";
const ACCESS_PROFILE_CACHE_PREFIX = "lpk_access_profile_v1_";
const REMEMBER_DAYS_KEY = "lpk_remember_browser_days";

function writeCachedAccessProfile(uid: string, profile: OfficeAccessProfile | null) {
  try {
    if (!profile) {
      localStorage.removeItem(`${ACCESS_PROFILE_CACHE_PREFIX}${uid}`);
      return;
    }
    localStorage.setItem(`${ACCESS_PROFILE_CACHE_PREFIX}${uid}`, JSON.stringify(profile));
  } catch {
    // ignore
  }
}
const AUTH_BROADCAST_CHANNEL = "lorapok-office-auth";
const TRUSTED_DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getStoredRememberDays(): number {
  try {
    const raw = localStorage.getItem(REMEMBER_DAYS_KEY);
    if (raw === "0" || raw === "1" || raw === "7") return Number(raw);
  } catch {
    // ignore
  }
  return 7;
}

function hasValidUnlockLease(uid: string): boolean {
  try {
    const raw = localStorage.getItem(`${TRUSTED_UNLOCK_LEASE_PREFIX}${uid}`);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { uid?: string; expiresAt?: number };
    if (parsed.uid !== uid || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
      localStorage.removeItem(`${TRUSTED_UNLOCK_LEASE_PREFIX}${uid}`);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function writeUnlockLease(uid: string, days: number) {
  try {
    // Even if rememberDays=0 (current browser session), grant a 15-minute cross-tab lease
    // so opening a second tab on the same site works seamlessly without re-entering PIN.
    const ttlMs = days > 0 ? days * 24 * 60 * 60 * 1000 : 15 * 60 * 1000;
    localStorage.setItem(
      `${TRUSTED_UNLOCK_LEASE_PREFIX}${uid}`,
      JSON.stringify({ uid, expiresAt: Date.now() + ttlMs })
    );
  } catch {
    // ignore
  }
}

function clearUnlockLease(uid?: string) {
  try {
    if (uid) {
      localStorage.removeItem(`${TRUSTED_UNLOCK_LEASE_PREFIX}${uid}`);
      return;
    }
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(TRUSTED_UNLOCK_LEASE_PREFIX)) localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

function broadcastAuthSync(type: "unlock" | "lock" | "signout", uid?: string) {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      ch.postMessage({ type, uid });
      ch.close();
    }
  } catch {
    // ignore
  }
}

function getOrCreateLocalDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return "ephemeral-browser";
  }
}

function detectDeviceLabel(): string {
  const ua = navigator.userAgent || "";
  const browser = ua.includes("Edg") ? "Edge" : ua.includes("Firefox") ? "Firefox" : ua.includes("Chrome") ? "Chrome" : ua.includes("Safari") ? "Safari" : "Browser";
  const os = ua.includes("Windows") ? "Windows" : ua.includes("Mac OS") ? "macOS" : ua.includes("Linux") ? "Linux" : ua.includes("Android") ? "Android" : "Device";
  return `${browser} on ${os}`;
}

function getLocalTrustedDevice(uid: string): TrustedDeviceRecord | null {
  try {
    const raw = localStorage.getItem(`${TRUSTED_DEVICE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TrustedDeviceRecord;
    if (!parsed?.deviceId || !parsed?.expiresAt || Date.parse(parsed.expiresAt) <= Date.now()) {
      localStorage.removeItem(`${TRUSTED_DEVICE_PREFIX}${uid}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function currentEpochMs() {
  return Date.now();
}

interface DevicePinEnvelope {
  version: 1;
  salt: string;
  iv: string;
  ciphertext: string;
}

function bytesToBase64(bytes: Uint8Array) {
  let value = "";
  bytes.forEach((byte) => { value += String.fromCharCode(byte); });
  return btoa(value);
}

function base64ToBytes(value: string) {
  const decoded = atob(value);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

async function deriveDevicePinKey(pin: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: 310_000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function createDevicePinEnvelope(uid: string, pin: string): Promise<DevicePinEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveDevicePinKey(pin, salt);
  const plaintext = new TextEncoder().encode(`lorapok-office:${uid}:trusted-device`);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return {
    version: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

async function openDevicePinEnvelope(uid: string, pin: string, envelope: DevicePinEnvelope) {
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const key = await deriveDevicePinKey(pin, salt);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    base64ToBytes(envelope.ciphertext),
  );
  return new TextDecoder().decode(plaintext) === `lorapok-office:${uid}:trusted-device`;
}

function getDevicePinEnvelope(uid: string): DevicePinEnvelope | null {
  try {
    const value = localStorage.getItem(`${DEVICE_PIN_PREFIX}${uid}`);
    if (!value) return null;
    const parsed = JSON.parse(value) as DevicePinEnvelope;
    return parsed.version === 1 && parsed.salt && parsed.iv && parsed.ciphertext ? parsed : null;
  } catch {
    return null;
  }
}

function authError(error: unknown) {
  const record = error && typeof error === "object" ? error as { code?: string; message?: string } : {};
  return { code: record.code || "auth/unknown", message: record.message || "Authentication could not be completed." };
}

function describeSignInFailure(error: unknown) {
  if (error instanceof Error && error.message && !error.message.startsWith("auth/")) {
    return error.message;
  }
  return authErrorMessage(error);
}

function authErrorMessage(error: unknown) {
  const { code } = authError(error);
  const host = typeof window === "undefined" ? "this host" : window.location.hostname;
  const messages: Record<string, string> = {
    "auth/unauthorized-domain": `Google sign-in is not authorized for ${host}. This host must be added to Firebase Authentication authorized domains.`,
    "auth/operation-not-allowed": "Google sign-in is not enabled for this Firebase project.",
    "auth/network-request-failed": "The authentication service could not be reached. Check the connection and try again.",
    "auth/popup-closed-by-user": "The Google sign-in window was closed before authentication finished.",
    "auth/cancelled-popup-request": "A newer Google sign-in attempt replaced the previous one. Please try once more.",
    "auth/web-storage-unsupported": "This browser is blocking the storage required to keep the Office session secure.",
    "auth/user-disabled": "This Google identity is disabled for the authentication project.",
    "auth/invalid-verification-code": "That six-digit authenticator PIN is invalid. Wait for a fresh code and try again.",
    "auth/code-expired": "That authenticator PIN has expired. Enter the newest code from your authenticator app.",
    "auth/invalid-multi-factor-session": "The secure sign-in window expired. Start the Google sign-in again.",
    "auth/multi-factor-info-not-found": "This authenticator is no longer enrolled. Start a new secure sign-in.",
    "auth/requires-recent-login": "For security, sign in with Google again before changing the authenticator.",
    "auth/unverified-email": "A verified Google email is required before an authenticator can be enrolled.",
    "auth/admin-restricted-operation": "Authenticator PIN sign-in is not enabled for this Firebase project yet.",
    "auth/operation-not-supported-in-this-environment": "This browser cannot complete the secure authenticator flow.",
  };
  return messages[code] || "Secure sign-in could not be completed. Please try again.";
}

function hasSecondFactorClaim(user: User) {
  return user.getIdTokenResult().then((token) => {
    const firebase = token.claims.firebase as { sign_in_second_factor?: string } | undefined;
    return Boolean(firebase?.sign_in_second_factor);
  }).catch(() => false);
}

function hostSecondFactorState(row: Record<string, string | boolean>, status: OfficeAccessStatus): SecondFactorState {
  if (status === "active" && row.totpEnrolled && row.totpVerified) return "verified";
  if (status === "active" && row.totpEnrolled) return "challenge";
  if (status === "active") return "enroll";
  return "idle";
}

export function DevAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const hostModeRef = useRef(false);
  const [hostModeEnabled, setHostModeEnabled] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [accessLoading, setAccessLoading] = useState(isFirebaseConfigured);
  const [accessProfile, setAccessProfile] = useState<OfficeAccessProfile | null>(null);
  const [secondFactorState, setSecondFactorState] = useState<SecondFactorState>(isFirebaseConfigured ? "checking" : "idle");
  const [secondFactorBusy, setSecondFactorBusy] = useState(false);
  const [secondFactorError, setSecondFactorError] = useState<string | null>(null);
  const [secondFactorResolver, setSecondFactorResolver] = useState<MultiFactorResolver | null>(null);
  const [secondFactorSecret, setSecondFactorSecret] = useState<TotpSecret | null>(null);
  const [secondFactorEnrollment, setSecondFactorEnrollment] = useState<SecondFactorEnrollment | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [currentDeviceId] = useState<string>(() => getOrCreateLocalDeviceId());
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceRecord[]>([]);
  const [isCurrentDeviceTrusted, setIsCurrentDeviceTrusted] = useState<boolean>(false);
  const [rememberBrowserDays, setRememberBrowserDaysState] = useState<number>(() => getStoredRememberDays());
  const [activeProvider, setActiveProvider] = useState<AIProviderId>(() => {
    return (localStorage.getItem("lpk_active_provider") as AIProviderId) || "claude";
  });
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(() => {
    const saved: Record<string, string> = {};
    AI_PROVIDERS.forEach(p => {
      const storageKey = `lpk_key_${p.id}`;
      localStorage.removeItem(storageKey);
      saved[p.id] = sessionStorage.getItem(storageKey) || "";
    });
    return saved;
  });
  const [activeModels, setActiveModels] = useState<Record<string, string>>(() => {
    const saved: Record<string, string> = {};
    AI_PROVIDERS.forEach(p => {
      saved[p.id] = localStorage.getItem(`lpk_model_${p.id}`) || p.availableModels[0];
    });
    return saved;
  });

  const applyHostSessionRow = useCallback((row: Record<string, string | boolean> | null | undefined) => {
    if (!row) {
      setUser(null);
      setAccessProfile(null);
      setAccessLoading(false);
      setSecondFactorState("idle");
      setLoading(false);
      return;
    }
    const uid = String(row.id);
    setUser({
      uid,
      email: String(row.email || ""),
      displayName: String(row.displayName || ""),
      photoURL: String(row.photoURL || ""),
      getIdToken: async () => "session",
    } as User);
    const status = (["pending", "active", "suspended"] as const).includes(row.status as "pending")
      ? (row.status as OfficeAccessStatus)
      : "pending";
    setAccessProfile({
      uid,
      email: String(row.email || ""),
      displayName: String(row.displayName || ""),
      photoURL: String(row.photoURL || ""),
      role: normalizeOfficeRole(row.role),
      status,
      department: typeof row.department === "string" ? row.department : undefined,
      title: typeof row.title === "string" ? row.title : undefined,
      lastLogin: row.lastLogin,
    });
    setAccessLoading(false);
    setSecondFactorState(hostSecondFactorState(row, status));
    setLoading(false);
  }, []);

  const refreshHostSession = useCallback(async () => {
    const response = await fetch("/api/auth/session", { credentials: "include" });
    if (!response.ok) return;
    const data = (await response.json()) as { mode?: string; user?: Record<string, string | boolean> | null };
    if (data.mode !== "chemicloud") return;
    applyHostSessionRow(data.user ?? null);
  }, [applyHostSessionRow]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { mode?: string; user?: Record<string, string | boolean> | null } | null) => {
        if (cancelled) return;
        if (!data || data.mode !== "chemicloud") {
          setLoading(isFirebaseConfigured);
          setSessionChecked(true);
          return;
        }
        hostModeRef.current = true;
        setHostModeEnabled(true);
        applyHostSessionRow(data.user ?? null);
        setSessionChecked(true);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(isFirebaseConfigured);
          setSessionChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applyHostSessionRow]);

  useEffect(() => {
    if (!hostModeEnabled || accessProfile?.status !== "pending" || !user) return;
    const timer = window.setInterval(() => {
      void refreshHostSession();
    }, 12000);
    return () => window.clearInterval(timer);
  }, [hostModeEnabled, accessProfile?.status, user, refreshHostSession]);

  // Provision the signed-in identity, then subscribe to its server-controlled access record.
  useEffect(() => {
    if (!isFirebaseConfigured || !user) {
      return;
    }

    let disposed = false;
    let unsubscribe = () => undefined;
    const userRef = doc(db, "users", user.uid);

    const provisionAndSubscribe = async () => {
      setAccessProfile(null);
      setAccessLoading(true);
      writeCachedAccessProfile(user.uid, null);
      const timeoutId = window.setTimeout(() => {
        if (!disposed) setAccessLoading(false);
      }, 3500);
      try {
        const email = (user.email || "").trim().toLowerCase();
        const current = await getDocFromServer(userRef);
        let initialAccess: Pick<OfficeAccessProfile, "role" | "status"> | null = null;
        let shouldAcceptInvitation = false;

        if (!current.exists()) {
          const invitation = email ? await getDoc(doc(db, "office_invites", email)) : null;
          const inviteData = invitation?.exists() ? invitation.data() : null;
          shouldAcceptInvitation = inviteData?.status === "invited";
          initialAccess = inviteData?.status === "invited"
              ? { role: normalizeOfficeRole(inviteData.role), status: "active" }
              : { role: "viewer", status: "pending" };
        }

        await setDoc(userRef, {
          uid: user.uid,
          email,
          displayName: user.displayName || email.split("@")[0] || "Office user",
          photoURL: user.photoURL || "",
          lastLogin: serverTimestamp(),
          ...(initialAccess || {}),
        }, { merge: true });

        if (shouldAcceptInvitation) {
          await setDoc(doc(db, "office_invites", email), {
            status: "accepted",
            acceptedAt: serverTimestamp(),
            acceptedUid: user.uid,
          }, { merge: true }).catch(() => undefined);
        }

        if (disposed) return;
        unsubscribe = onSnapshot(userRef, { includeMetadataChanges: true }, (snapshot) => {
          if (disposed) return;
          const data = snapshot.data();
          if (!data || snapshot.metadata.fromCache) {
            setAccessProfile(null);
            setAccessLoading(false);
            return;
          }
          const profile: OfficeAccessProfile = {
            uid: user.uid,
            email,
            displayName: data.displayName,
            photoURL: data.photoURL,
            role: normalizeOfficeRole(data.role),
            status: (["pending", "active", "suspended"] as const).includes(data.status) ? data.status : "pending",
            department: data.department,
            title: data.title,
            lastLogin: data.lastLogin,
          };
          setAccessProfile(profile);
          writeCachedAccessProfile(user.uid, profile);
          setAccessLoading(false);

          if (data.activeProvider) {
            setActiveProvider(data.activeProvider as AIProviderId);
            localStorage.setItem("lpk_active_provider", data.activeProvider);
          }
          if (data.activeModels) {
            setActiveModels(prev => {
              const newModels = { ...prev, ...data.activeModels };
              Object.entries(newModels).forEach(([k, v]) => {
                if (typeof v === "string") localStorage.setItem(`lpk_model_${k}`, v);
              });
              return newModels;
            });
          }
        }, () => {
          if (disposed) return;
          setAccessProfile(null);
          setAccessLoading(false);
        });
      } catch (err) {
        if (disposed) return;
        console.error("Failed to initialize Office access:", err);
        setAccessProfile(null);
        setAccessLoading(false);
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    void provisionAndSubscribe();
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [user]);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let unsub = () => {};
    let cancelled = false;

    const initAuth = async () => {
      if (!sessionChecked || hostModeRef.current) return;
      void setPersistence(auth, browserLocalPersistence).catch(() => {});

      // Handle OAuth redirect flows in parallel so initial auth state is never delayed
      void getRedirectResult(auth).catch((error: unknown) => {
        if (cancelled) return;
        const err = authError(error);
        if (err.code === "auth/multi-factor-auth-required") {
          const resolver = getMultiFactorResolver(auth, error as MultiFactorError);
          const totpHint = resolver.hints.find((hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID);
          if (totpHint) {
            setSecondFactorResolver(resolver);
            setSecondFactorState("challenge");
          } else {
            setLoginError("This account uses an unsupported second factor. Contact an Office owner.");
          }
        } else if (err.code !== "auth/no-current-user") {
          setLoginError(authErrorMessage(error));
        }
      });

      if (cancelled) return;

      unsub = onAuthStateChanged(auth, async (u) => {
        setUser(u);
        setTrustedDevices([]);
        setIsCurrentDeviceTrusted(false);
        setLoading(false);
        if (!u) {
          setAccessProfile(null);
          setAccessLoading(false);
          setSecondFactorState((current) => current === "challenge" ? current : "idle");
          return;
        }

        const leaseValid = hasValidUnlockLease(u.uid);
        const hasDevicePin = Boolean(getDevicePinEnvelope(u.uid));

        // Browser storage records local unlock state, never Firebase MFA proof.
        setSecondFactorState("checking");
        const verifiedByFirebase = await hasSecondFactorClaim(u);
        if (cancelled || auth.currentUser?.uid !== u.uid) return;
        if (multiFactor(u).enrolledFactors.length === 0) {
          setSecondFactorState("enroll");
          return;
        }
        if (!verifiedByFirebase) {
          setSecondFactorState("reauthenticate");
          return;
        }

        // Fast-path: if this browser already holds a valid unlock lease, unlock immediately without flashing a spinner
        if (leaseValid) {
          sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, u.uid);
          sessionStorage.setItem("lpk_mfa_verified_uid", u.uid);
          setSecondFactorError(null);
          setSecondFactorState("verified");
          return;
        }

        setSecondFactorError(null);
        const deviceUnlocked = sessionStorage.getItem(DEVICE_PIN_UNLOCKED_KEY) === u.uid;
        if (deviceUnlocked) {
          sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, u.uid);
          sessionStorage.setItem("lpk_mfa_verified_uid", u.uid);
          writeUnlockLease(u.uid, getStoredRememberDays());
          setSecondFactorState("verified");
        } else {
          setSecondFactorState(hasDevicePin ? "device-pin" : "setup-device-pin");
        }
      });
    };

    void initAuth();
    return () => {
      cancelled = true;
      unsub();
    };
  }, [sessionChecked]);

  useEffect(() => {
    if (!user) return;
    const handleSync = async (type: string, syncUid?: string) => {
      if (syncUid && syncUid !== user.uid) return;
      if (type === "unlock" && hasValidUnlockLease(user.uid)) {
        if (!await hasSecondFactorClaim(user)) {
          setSecondFactorState("reauthenticate");
          return;
        }
        sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, user.uid);
        sessionStorage.setItem("lpk_mfa_verified_uid", user.uid);
        setSecondFactorState("verified");
      } else if (type === "lock" || type === "signout") {
        sessionStorage.removeItem(DEVICE_PIN_UNLOCKED_KEY);
        const hasDevicePin = Boolean(getDevicePinEnvelope(user.uid));
        setSecondFactorState(hasDevicePin ? "device-pin" : "setup-device-pin");
      }
    };
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
        channel.onmessage = (ev) => handleSync(ev.data?.type, ev.data?.uid);
      }
    } catch {
      // ignore
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === `${TRUSTED_UNLOCK_LEASE_PREFIX}${user.uid}`) {
        handleSync(ev.newValue ? "unlock" : "lock", user.uid);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      channel?.close();
      window.removeEventListener("storage", onStorage);
    };
  }, [user]);

  const setRememberBrowserDays = (days: number) => {
    setRememberBrowserDaysState(days);
    try {
      localStorage.setItem(REMEMBER_DAYS_KEY, String(days));
    } catch {
      // ignore
    }
    if (user && secondFactorState === "verified") {
      writeUnlockLease(user.uid, days);
    }
  };


  const completeHostGoogleSignIn = useCallback(async (idToken: string) => {
    const session = await fetch("/api/auth/google/token", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credential: idToken }),
    });
    const body = (await session.json()) as { error?: string; user?: Record<string, string | boolean> };
    if (!session.ok) {
      throw new Error(typeof body.error === "string" ? body.error : "Sign-in failed");
    }
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
    if (body.user) {
      applyHostSessionRow(body.user);
    } else {
      await refreshHostSession();
    }
    setLoginError(null);
  }, [applyHostSessionRow, refreshHostSession]);

  const handleFirebaseMfaRequired = useCallback((error: unknown) => {
    const err = authError(error);
    if (err.code !== "auth/multi-factor-auth-required") {
      return false;
    }
    const resolver = getMultiFactorResolver(auth, error as MultiFactorError);
    const totpHint = resolver.hints.find((hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!totpHint) {
      setLoginError("This Google account uses an unsupported second factor. Use a standard TOTP factor or another account.");
      return true;
    }
    setSecondFactorResolver(resolver);
    setSecondFactorState("challenge");
    setSigningIn(false);
    return true;
  }, []);

  const runHostGoogleSignIn = async () => {
    if (!isFirebaseConfigured) {
      setLoginError("Firebase web config is required for Google sign-in on lorapok.tech.");
      return;
    }
    setLoginError(null);
    setSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const idToken = await result.user.getIdToken();
      await completeHostGoogleSignIn(idToken);
    } catch (error: unknown) {
      const err = authError(error);
      if (handleFirebaseMfaRequired(error)) {
        return;
      }
      if (err.code === "auth/popup-blocked") {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError: unknown) {
          if (!handleFirebaseMfaRequired(redirectError)) {
            setLoginError(describeSignInFailure(redirectError));
          }
        }
      } else if (err.code === "auth/popup-closed-by-user") {
        setLoginError(null);
      } else {
        setLoginError(describeSignInFailure(error));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignIn = async () => {
    if (hostModeRef.current) {
      await runHostGoogleSignIn();
      return;
    }
    if (!isFirebaseConfigured) {
      setLoginError("Firebase is not configured. Missing environment variables.");
      return;
    }
    setLoginError(null);
    setSecondFactorError(null);
    setSigningIn(true);
    
    try {
      // Try Popup first
      await signInWithPopup(auth, googleProvider);
    } catch (error: unknown) {
      const err = authError(error);
      console.warn("Auth Attempt Failed:", err.code);
      if (err.code === "auth/multi-factor-auth-required") {
        const resolver = getMultiFactorResolver(auth, error as MultiFactorError);
        const totpHint = resolver.hints.find((hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID);
        if (!totpHint) {
          setLoginError("This account uses an unsupported second factor. Contact an Office owner.");
        } else {
          setSecondFactorResolver(resolver);
          setSecondFactorState("challenge");
        }
      } else if (err.code === "auth/popup-blocked") {
        try {
          await signInWithRedirect(auth, googleProvider);
        } catch (redirectError: unknown) {
          setLoginError(authErrorMessage(redirectError));
        }
      } else {
        setLoginError(authErrorMessage(error));
      }
    } finally {
      setSigningIn(false);
    }
  };

  // Handle Redirect Result (Fallback)
  useEffect(() => {
    if (!isFirebaseConfigured || !sessionChecked) return;
    void getRedirectResult(auth)
      .then(async (result) => {
        if (!result?.user) return;
        if (hostModeRef.current) {
          const idToken = await result.user.getIdToken();
          await completeHostGoogleSignIn(idToken);
          return;
        }
      })
      .catch((error: unknown) => {
        if (handleFirebaseMfaRequired(error)) {
          return;
        }
        const err = authError(error);
        if (err.code !== "auth/web-storage-unsupported" && err.code !== "auth/no-current-user") {
          setLoginError(describeSignInFailure(error));
        }
      });
  }, [sessionChecked, completeHostGoogleSignIn, handleFirebaseMfaRequired]);

  const beginSecondFactorEnrollment = async () => {
    if (!user) return;
    if (hostModeRef.current) {
      setSecondFactorBusy(true);
      setSecondFactorError(null);
      try {
        const response = await fetch("/api/auth/totp/begin", { method: "POST", credentials: "include" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not start authenticator enrollment");
        const qrDataUrl = await QRCode.toDataURL(data.otpauth, { errorCorrectionLevel: "M", margin: 1, width: 256, color: { dark: "#09271d", light: "#effff8" } });
        setSecondFactorEnrollment({ qrDataUrl, secretKey: data.secretKey });
      } catch (error) {
        setSecondFactorError(error instanceof Error ? error.message : "Could not start authenticator enrollment");
      } finally {
        setSecondFactorBusy(false);
      }
      return;
    }
    setSecondFactorBusy(true);
    setSecondFactorError(null);
    try {
      const session = await multiFactor(user).getSession();
      const secret = await TotpMultiFactorGenerator.generateSecret(session);
      const uri = secret.generateQrCodeUrl(user.email || user.uid, "Lorapok Labs Office");
      const qrDataUrl = await QRCode.toDataURL(uri, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 256,
        color: { dark: "#09271d", light: "#effff8" },
      });
      setSecondFactorSecret(secret);
      setSecondFactorEnrollment({ qrDataUrl, secretKey: secret.secretKey });
    } catch (error) {
      setSecondFactorError(authErrorMessage(error));
    } finally {
      setSecondFactorBusy(false);
    }
  };

  const confirmSecondFactorEnrollment = async (pin: string) => {
    if (hostModeRef.current) {
      if (!/^\d{6}$/.test(pin)) {
        setSecondFactorError("Enter the current six-digit PIN from your authenticator app.");
        return;
      }
      setSecondFactorBusy(true);
      setSecondFactorError(null);
      try {
        const response = await fetch("/api/auth/totp/confirm", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: pin }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "That authenticator code is not valid");
        setSecondFactorEnrollment(null);
        await refreshHostSession();
        setSecondFactorState("verified");
      } catch (error) {
        setSecondFactorError(error instanceof Error ? error.message : "That authenticator code is not valid");
      } finally {
        setSecondFactorBusy(false);
      }
      return;
    }
    if (!user || !secondFactorSecret || !/^\d{6}$/.test(pin)) {
      setSecondFactorError("Enter the current six-digit PIN from your authenticator app.");
      return;
    }
    setSecondFactorBusy(true);
    setSecondFactorError(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForEnrollment(secondFactorSecret, pin);
      await multiFactor(user).enroll(assertion, "Lorapok Office authenticator");
      setSecondFactorSecret(null);
      setSecondFactorEnrollment(null);
      sessionStorage.removeItem("lpk_mfa_verified_uid");
      setSecondFactorState("reauthenticate");
      await logEvent("auth", "totp_enrolled", { factor: "totp" });
    } catch (error) {
      setSecondFactorError(authErrorMessage(error));
    } finally {
      setSecondFactorBusy(false);
    }
  };

  const verifySecondFactorPin = async (pin: string) => {
    if (!/^\d{6}$/.test(pin)) {
      setSecondFactorError("Enter the current six-digit PIN from your authenticator app.");
      return;
    }
    if (secondFactorResolver) {
      const hint = secondFactorResolver.hints.find((item) => item.factorId === TotpMultiFactorGenerator.FACTOR_ID);
      if (!hint) {
        setSecondFactorError("No compatible authenticator is enrolled for this account.");
        return;
      }
      setSecondFactorBusy(true);
      setSecondFactorError(null);
      try {
        const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, pin);
        const credential = await secondFactorResolver.resolveSignIn(assertion);
        setSecondFactorResolver(null);
        if (hostModeRef.current) {
          const idToken = await credential.user.getIdToken();
          await completeHostGoogleSignIn(idToken);
          return;
        }
        sessionStorage.setItem("lpk_mfa_verified_uid", credential.user.uid);
        writeUnlockLease(credential.user.uid, rememberBrowserDays);
        if (getDevicePinEnvelope(credential.user.uid)) {
          sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, credential.user.uid);
          setSecondFactorState("verified");
        } else {
          setSecondFactorState("setup-device-pin");
        }
        setIsCurrentDeviceTrusted(Boolean(getLocalTrustedDevice(credential.user.uid)));
      } catch (error) {
        setSecondFactorError(authErrorMessage(error));
      } finally {
        setSecondFactorBusy(false);
      }
      return;
    }
    if (hostModeRef.current) {
      setSecondFactorBusy(true);
      setSecondFactorError(null);
      try {
        const response = await fetch("/api/auth/totp/verify", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: pin }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "That authenticator code is not valid");
        await refreshHostSession();
        setSecondFactorState("verified");
      } catch (error) {
        setSecondFactorError(error instanceof Error ? error.message : "That authenticator code is not valid");
      } finally {
        setSecondFactorBusy(false);
      }
      return;
    }
    if (!secondFactorResolver) {
      setSecondFactorError("Start Google sign-in again before entering an authenticator code.");
    }
  };

  useEffect(() => {
    if (!isFirebaseConfigured || !user) {
      return;
    }
    const localTrusted = getLocalTrustedDevice(user.uid);
    const unsub = onSnapshot(
      collection(db, `users/${user.uid}/trusted_devices`),
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => ({ ...(d.data() as Omit<TrustedDeviceRecord, "deviceId">), deviceId: d.id }))
          .filter((d) => !d.expiresAt || Date.parse(d.expiresAt) > Date.now());
        setTrustedDevices(list);
        const remoteMatch = list.some((d) => d.deviceId === currentDeviceId);
        if (localTrusted && !remoteMatch) {
          localStorage.removeItem(`${TRUSTED_DEVICE_PREFIX}${user.uid}`);
          setIsCurrentDeviceTrusted(false);
        } else if (remoteMatch) {
          setIsCurrentDeviceTrusted(true);
        }
      },
      () => {
        setTrustedDevices([]);
        setIsCurrentDeviceTrusted(false);
      }
    );
    return unsub;
  }, [user, currentDeviceId]);

  const trustCurrentDevice = async () => {
    if (!user) return;
    const now = new Date();
    const record: TrustedDeviceRecord = {
      deviceId: currentDeviceId,
      label: detectDeviceLabel(),
      userAgent: navigator.userAgent.slice(0, 200),
      trustedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + TRUSTED_DEVICE_TTL_MS).toISOString(),
      lastUsedAt: now.toISOString(),
    };
    localStorage.setItem(`${TRUSTED_DEVICE_PREFIX}${user.uid}`, JSON.stringify(record));
    setIsCurrentDeviceTrusted(true);
    try {
      await setDoc(doc(db, `users/${user.uid}/trusted_devices`, currentDeviceId), record, { merge: true });
      await logEvent("auth", "trusted_device_added", { deviceId: currentDeviceId, label: record.label });
    } catch {
      // Local trust still active
    }
  };

  const revokeTrustedDevice = async (deviceId: string) => {
    if (!user) return;
    if (deviceId === currentDeviceId) {
      localStorage.removeItem(`${TRUSTED_DEVICE_PREFIX}${user.uid}`);
      sessionStorage.removeItem(DEVICE_PIN_UNLOCKED_KEY);
      setIsCurrentDeviceTrusted(false);
    }
    try {
      await deleteDoc(doc(db, `users/${user.uid}/trusted_devices`, deviceId));
      await logEvent("auth", "trusted_device_revoked", { deviceId });
    } catch {
      // Ignore offline
    }
  };

  const setupDevicePin = async (pin: string, confirmation: string, trustDevice = true) => {
    if (!user || !/^\d{6}$/.test(pin)) {
      setSecondFactorError("Choose a six-digit device PIN.");
      return;
    }
    if (pin !== confirmation) {
      setSecondFactorError("The two device PIN entries do not match.");
      return;
    }
    setSecondFactorBusy(true);
    setSecondFactorError(null);
    try {
      if (hostModeRef.current) {
        const envelope = await createDevicePinEnvelope(user.uid, pin);
        localStorage.setItem(`${DEVICE_PIN_PREFIX}${user.uid}`, JSON.stringify(envelope));
        localStorage.removeItem(`${DEVICE_PIN_ATTEMPTS_PREFIX}${user.uid}`);
        sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, user.uid);
        writeUnlockLease(user.uid, rememberBrowserDays);
        if (trustDevice) {
          await trustCurrentDevice();
        }
        setSecondFactorState("verified");
        return;
      }
      if (!await hasSecondFactorClaim(user)) {
        setSecondFactorState("reauthenticate");
        return;
      }
      const envelope = await createDevicePinEnvelope(user.uid, pin);
      localStorage.setItem(`${DEVICE_PIN_PREFIX}${user.uid}`, JSON.stringify(envelope));
      localStorage.removeItem(`${DEVICE_PIN_ATTEMPTS_PREFIX}${user.uid}`);
      sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, user.uid);
      sessionStorage.setItem("lpk_mfa_verified_uid", user.uid);
      writeUnlockLease(user.uid, rememberBrowserDays);
      broadcastAuthSync("unlock", user.uid);
      if (trustDevice) {
        await trustCurrentDevice();
      }
      setSecondFactorState("verified");
      await logEvent("auth", "device_pin_created", { protection: "pbkdf2-aes-gcm", trustedDevice: trustDevice });
    } catch {
      setSecondFactorError("This browser could not create the encrypted device PIN. Update the browser and try again.");
    } finally {
      setSecondFactorBusy(false);
    }
  };

  const verifyDevicePin = async (pin: string) => {
    if (!user || !/^\d{6}$/.test(pin)) {
      setSecondFactorError("Enter your six-digit device PIN.");
      return;
    }
    const attemptKey = `${DEVICE_PIN_ATTEMPTS_PREFIX}${user.uid}`;
    const attemptState = (() => {
      try { return JSON.parse(localStorage.getItem(attemptKey) || "{}") as { count?: number; blockedUntil?: number }; }
      catch { return {}; }
    })();
    const now = currentEpochMs();
    if ((attemptState.blockedUntil || 0) > now) {
      const minutes = Math.max(1, Math.ceil(((attemptState.blockedUntil || 0) - now) / 60_000));
      setSecondFactorError(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or use the authenticator.`);
      return;
    }
    const envelope = getDevicePinEnvelope(user.uid);
    if (!envelope) {
      setSecondFactorState("setup-device-pin");
      return;
    }
    setSecondFactorBusy(true);
    setSecondFactorError(null);
    try {
      if (hostModeRef.current) {
        const valid = await openDevicePinEnvelope(user.uid, pin, envelope);
        if (!valid) throw new Error("invalid-pin");
        localStorage.removeItem(attemptKey);
        sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, user.uid);
        writeUnlockLease(user.uid, rememberBrowserDays);
        setSecondFactorState("verified");
        return;
      }
      if (!await hasSecondFactorClaim(user)) {
        setSecondFactorState("reauthenticate");
        return;
      }
      const valid = await openDevicePinEnvelope(user.uid, pin, envelope);
      if (!valid) throw new Error("invalid-pin");
      localStorage.removeItem(attemptKey);
      sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, user.uid);
      sessionStorage.setItem("lpk_mfa_verified_uid", user.uid);
      writeUnlockLease(user.uid, rememberBrowserDays);
      broadcastAuthSync("unlock", user.uid);
      if (getLocalTrustedDevice(user.uid)) {
        setDoc(
          doc(db, `users/${user.uid}/trusted_devices`, currentDeviceId),
          { lastUsedAt: new Date().toISOString() },
          { merge: true }
        ).catch(() => {});
      }
      setSecondFactorState("verified");
      await logEvent("auth", "device_pin_unlocked", { localOnly: true });
    } catch {
      const count = (attemptState.count || 0) + 1;
      const blockedUntil = count >= 5 ? currentEpochMs() + 5 * 60_000 : 0;
      localStorage.setItem(attemptKey, JSON.stringify({ count: count >= 5 ? 0 : count, blockedUntil }));
      setSecondFactorError(blockedUntil
        ? "Too many attempts. Device PIN is locked for five minutes; the authenticator remains available."
        : `Incorrect device PIN. ${5 - count} attempt${5 - count === 1 ? "" : "s"} remain before a short lock.`);
    } finally {
      setSecondFactorBusy(false);
    }
  };

  const changeDevicePin = async (currentPin: string, newPin: string, confirmation: string) => {
    if (!user) throw new Error("Not signed in.");
    if (!/^\d{6}$/.test(newPin)) throw new Error("New PIN must be exactly 6 digits.");
    if (newPin !== confirmation) throw new Error("New PIN and confirmation do not match.");
    const existing = getDevicePinEnvelope(user.uid);
    if (existing) {
      const ok = await openDevicePinEnvelope(user.uid, currentPin, existing);
      if (!ok) throw new Error("Current PIN is incorrect.");
    }
    const envelope = await createDevicePinEnvelope(user.uid, newPin);
    localStorage.setItem(`${DEVICE_PIN_PREFIX}${user.uid}`, JSON.stringify(envelope));
    localStorage.removeItem(`${DEVICE_PIN_ATTEMPTS_PREFIX}${user.uid}`);
    sessionStorage.setItem(DEVICE_PIN_UNLOCKED_KEY, user.uid);
    await logEvent("auth", "device_pin_changed", { localOnly: true });
  };

  const lockSession = () => {
    if (!user) return;
    sessionStorage.removeItem(DEVICE_PIN_UNLOCKED_KEY);
    clearUnlockLease(user.uid);
    broadcastAuthSync("lock", user.uid);
    setSecondFactorError(null);
    const hasDevicePin = Boolean(getDevicePinEnvelope(user.uid));
    setSecondFactorState(hasDevicePin ? "device-pin" : "setup-device-pin");
    logEvent("auth", "session_locked", { trustedDevice: isCurrentDeviceTrusted });
  };

  const resetDevicePin = async () => {
    if (user) {
      localStorage.removeItem(`${DEVICE_PIN_PREFIX}${user.uid}`);
      localStorage.removeItem(`${DEVICE_PIN_ATTEMPTS_PREFIX}${user.uid}`);
    }
    sessionStorage.removeItem(DEVICE_PIN_UNLOCKED_KEY);
    setSecondFactorError(null);
    await restartSecureSignIn();
  };

  const restartSecureSignIn = async () => {
    setSecondFactorBusy(true);
    setSecondFactorError(null);
    if (hostModeRef.current) {
      setSecondFactorState("challenge");
      setSecondFactorBusy(false);
      return;
    }
    try {
      sessionStorage.removeItem("lpk_mfa_verified_uid");
      if (auth.currentUser) await signOut(auth);
    } finally {
      setSecondFactorBusy(false);
    }
    await handleSignIn();
  };

  const cancelSecondFactor = () => {
    setSecondFactorResolver(null);
    setSecondFactorSecret(null);
    setSecondFactorEnrollment(null);
    setSecondFactorError(null);
    setSecondFactorState(user ? "enroll" : "idle");
  };

  const handleSignOut = async () => {
    if (hostModeRef.current) {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
      setUser(null);
      setAccessProfile(null);
      setSecondFactorState("idle");
      return;
    }
    if (!isFirebaseConfigured) return;
    
    // Clear session credentials and persisted non-secret preferences.
    const keysToClear = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('lpk_key_') || key.startsWith('lpk_model_') || key === 'lpk_active_provider')) {
        keysToClear.push(key);
      }
    }
    keysToClear.forEach(k => localStorage.removeItem(k));
    AI_PROVIDERS.forEach((provider) => sessionStorage.removeItem(`lpk_key_${provider.id}`));
    sessionStorage.removeItem("lpk_mfa_verified_uid");
    sessionStorage.removeItem(DEVICE_PIN_UNLOCKED_KEY);
    clearUnlockLease(user?.uid);
    broadcastAuthSync("signout", user?.uid);

    // Reset local state to defaults
    const emptyKeys: Record<string, string> = {};
    const defaultModels: Record<string, string> = {};
    AI_PROVIDERS.forEach(p => {
      emptyKeys[p.id] = "";
      defaultModels[p.id] = p.availableModels[0];
    });
    setApiKeys(emptyKeys);
    setActiveModels(defaultModels);
    setActiveProvider("claude");
    setSecondFactorState("idle");
    setSecondFactorResolver(null);
    setSecondFactorSecret(null);
    setSecondFactorEnrollment(null);
    setSecondFactorError(null);

    await signOut(auth);
    logEvent("auth", "logout");
  };

  const updateApiKey = (provider: AIProviderId, key: string) => {
    const storageKey = `lpk_key_${provider}`;
    if (key) sessionStorage.setItem(storageKey, key);
    else sessionStorage.removeItem(storageKey);
    setApiKeys(prev => ({ ...prev, [provider]: key }));
    logEvent("config", "key_updated", { provider, hasKey: !!key });
  };

  const updateActiveProvider = (id: AIProviderId) => {
    localStorage.setItem("lpk_active_provider", id);
    setActiveProvider(id);
    logEvent("config", "provider_switched", { provider: id });
    
    if (user && isFirebaseConfigured) {
      setDoc(doc(db, "users", user.uid), {
        activeProvider: id
      }, { merge: true }).catch(console.error);
    }
  };

  const updateActiveModel = (provider: AIProviderId, model: string) => {
    localStorage.setItem(`lpk_model_${provider}`, model);
    setActiveModels(prev => ({ ...prev, [provider]: model }));
    logEvent("config", "model_switched", { provider, model });

    if (user && isFirebaseConfigured) {
      setDoc(doc(db, "users", user.uid), {
        activeModels: { [provider]: model }
      }, { merge: true }).catch(console.error);
    }
  };

  const logEvent = async (category: LogCategory, action: string, metadata: Record<string, unknown> = {}) => {
    if (!isFirebaseConfigured || !user) return;
    try {
      // Use a timeout for analytics so they don't block anything
      await addDoc(collection(db, "analytics"), {
        category,
        action,
        metadata,
        uid: user.uid,
        email: user.email,
        isAnonymous: false,
        timestamp: serverTimestamp(),
        platform: navigator.platform,
        userAgent: navigator.userAgent
      });
    } catch {
      // Analytics should NEVER cause a visible console error for the user
    }
  };

  const logChat = async (provider: AIProviderId, model: string, messages: { role: 'user' | 'assistant', content: string }[]) => {
    if (!isFirebaseConfigured || !user) return;
    try {
      await addDoc(collection(db, `users/${user.uid}/chats`), {
        provider,
        model,
        messages,
        timestamp: serverTimestamp(),
        email: user.email
      });
      // Also log as a general event
      logEvent('ai', 'chat_saved', { provider, model });
    } catch {
      // Silent fail
    }
  };

  const role = accessProfile?.role || "viewer";
  const accessStatus = accessProfile?.status || "pending";
  const hasOfficeRoleAccess = Boolean(!accessLoading && user && accessProfile?.uid === user.uid && accessStatus === "active" && hasOfficePermission(role, "view_office"));
  const canAccessOffice = hasOfficeRoleAccess && secondFactorState === "verified";
  const can = (permission: OfficePermission) => canAccessOffice && hasOfficePermission(role, permission);
  const isAdmin = can("manage_users");

  return (
    <DevContext.Provider
      value={{ 
        user, loading: loading || signingIn || accessLoading, signIn: handleSignIn, signOut: handleSignOut, isAdmin,
        secondFactorState, secondFactorBusy, secondFactorError, secondFactorEnrollment,
        beginSecondFactorEnrollment, confirmSecondFactorEnrollment, verifySecondFactorPin,
        setupDevicePin, verifyDevicePin, changeDevicePin, lockSession, resetDevicePin, restartSecureSignIn, cancelSecondFactor,
        trustedDevices, currentDeviceId, isCurrentDeviceTrusted, rememberBrowserDays, setRememberBrowserDays, trustCurrentDevice, revokeTrustedDevice,
        hasOfficeRoleAccess, canAccessOffice, role, accessStatus, accessProfile, can,
        apiKeys, setApiKey: updateApiKey,
        activeProvider, setActiveProvider: updateActiveProvider,
        activeModels, setActiveModel: updateActiveModel,
        logEvent, logChat,
        loginError, signingIn, hostModeEnabled,
      }}
    >
      {children}
      {loginError && !(hostModeEnabled && !user) && (
        <div style={{
          position: "fixed", bottom: "2rem", right: "2rem", zIndex: 9999,
          background: "rgba(220, 38, 38, 0.95)", color: "#fff", padding: "1.25rem",
          borderRadius: "16px", border: "1px solid rgba(255,255,255,0.2)",
          boxShadow: "0 10px 30px rgba(0,0,0,0.5)", backdropFilter: "blur(20px)",
          maxWidth: "350px", fontSize: "0.85rem", animation: "dev-slide-up 0.3s cubic-bezier(0.16, 1, 0.3, 1)"
        }}>
          <div style={{ fontWeight: 700, marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <span style={{ fontSize: "1.2rem" }}>⚠</span> Authentication Failed
          </div>
          <div style={{ opacity: 0.9, lineHeight: 1.5, marginBottom: "1rem", fontFamily: "var(--dev-font-mono)", fontSize: "0.75rem" }}>
            {loginError}
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button 
              onClick={async () => {
                setLoginError(null);
                setSigningIn(true);
                try {
                  if (hostModeRef.current) await runHostGoogleSignIn();
                  else await signInWithRedirect(auth, googleProvider);
                } catch (error: unknown) { setLoginError(authErrorMessage(error)); setSigningIn(false); }
              }}
              style={{ background: "#fff", border: "none", color: "#000", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: 700, cursor: "pointer" }}
            >
              Try Redirect Flow
            </button>
            <button 
              onClick={() => setLoginError(null)}
              style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer" }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </DevContext.Provider>
  );
}

export function useDevAuth() {
  const context = useContext(DevContext);
  if (context === undefined) {
    throw new Error("useDevAuth must be used within a DevAuthProvider");
  }
  return context;
}

function LarvaeAuthTransition({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <div className={`dev-auth-transition${compact ? " is-compact" : ""}`} role="status" aria-live="polite">
      <div className="dev-auth-orbit" aria-hidden="true">
        <span className="dev-auth-orbit__ring ring-one" />
        <span className="dev-auth-orbit__ring ring-two" />
        <span className="dev-auth-orbit__signal signal-one" />
        <span className="dev-auth-orbit__signal signal-two" />
        <img className="dev-auth-orbit__larva larva-core" src="/assets/ribo/generated/20261117/vault-guardian.webp" alt="" />
        <img className="dev-auth-orbit__larva larva-scout" src="/assets/ribo/species/neon-scout.webp" alt="" />
        <img className="dev-auth-orbit__larva larva-worker" src="/assets/ribo/species/robo-worker.webp" alt="" />
      </div>
      <div className="dev-auth-transition__copy">
        <strong>{message}</strong>
        <span><i /> Identity <i /> Role <i /> Authenticator</span>
      </div>
    </div>
  );
}

function AuthenticatorCodeForm({ busy, error, label, onSubmit }: {
  busy: boolean;
  error: string | null;
  label: string;
  onSubmit: (pin: string) => Promise<void>;
}) {
  const [pin, setPin] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit(pin);
  };
  return (
    <form className="dev-auth-pin" onSubmit={submit}>
      <label htmlFor="office-authenticator-pin">{label}</label>
      <input
        id="office-authenticator-pin"
        value={pin}
        onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        placeholder="000 000"
        aria-describedby={error ? "office-authenticator-error" : undefined}
        autoFocus
      />
      {error && <p id="office-authenticator-error" className="dev-auth-error" role="alert">{error}</p>}
      <button className="dev-btn dev-btn-primary dev-auth-signin" type="submit" disabled={busy || pin.length !== 6}>
        {busy ? "Verifying authenticator…" : "Verify authenticator code"}
      </button>
    </form>
  );
}

function DevicePinForm({ busy, error, setup = false, onSubmit }: {
  busy: boolean;
  error: string | null;
  setup?: boolean;
  onSubmit: (pin: string, confirmation: string, trustDevice?: boolean) => Promise<void>;
}) {
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [trustDevice, setTrustDevice] = useState(true);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit(pin, setup ? confirmation : pin, trustDevice);
  };
  return (
    <form className="dev-auth-pin dev-auth-device-pin" onSubmit={submit}>
      <label htmlFor="office-device-pin">{setup ? "Choose a six-digit device PIN" : "Device PIN"}</label>
      <input
        id="office-device-pin"
        type="password"
        value={pin}
        onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
        inputMode="numeric"
        autoComplete={setup ? "new-password" : "current-password"}
        pattern="[0-9]{6}"
        maxLength={6}
        placeholder="••••••"
        aria-describedby={error ? "office-device-pin-error" : undefined}
        autoFocus
      />
      {setup && (
        <>
          <label htmlFor="office-device-pin-confirm">Confirm device PIN</label>
          <input
            id="office-device-pin-confirm"
            type="password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="new-password"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="••••••"
          />
          <label className="dev-auth-trust-check" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.82rem", marginTop: 4, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={trustDevice}
              onChange={(e) => setTrustDevice(e.target.checked)}
              style={{ width: "auto" }}
            />
            <span>Trust this device for 30 days (PIN required, skip TOTP)</span>
          </label>
        </>
      )}
      {error && <p id="office-device-pin-error" className="dev-auth-error" role="alert">{error}</p>}
      <button className="dev-btn dev-btn-primary dev-auth-signin" type="submit" disabled={busy || pin.length !== 6 || (setup && confirmation.length !== 6)}>
        {busy ? "Securing this device…" : setup ? "Create secure device PIN" : "Unlock Office"}
      </button>
    </form>
  );
}

export function AdminGate({ children }: { children: ReactNode }) {
  const { loading, can } = useDevAuth();

  if (loading) return <LarvaeAuthTransition message="Checking owner permissions" compact />;

  if (!can("manage_users")) {
    return (
      <div className="dev-auth-gate compact">
        <div className="dev-auth-gate-inner">
          <div className="dev-auth-badge">Restricted workspace</div>
          <h2 className="dev-auth-title"><span>Owner</span> permission required</h2>
          <p className="dev-auth-sub">Your account can use its assigned Office tools, but it cannot manage teammate roles or access states.</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function OfficeGate({ children }: { children: ReactNode }) {
  const {
    user, loading, signIn, signOut: leaveOffice, hasOfficeRoleAccess, canAccessOffice, accessStatus,
    secondFactorState, secondFactorBusy, secondFactorError, secondFactorEnrollment,
    beginSecondFactorEnrollment, confirmSecondFactorEnrollment, verifySecondFactorPin,
    setupDevicePin, verifyDevicePin, resetDevicePin, restartSecureSignIn, cancelSecondFactor,
    loginError, signingIn, hostModeEnabled,
  } = useDevAuth();

  useLayoutEffect(() => {
    if (loading || user) return;
    const tick = () => {
      const shell = document.querySelector(".dev-auth-signin-shell");
      if (!shell) return;
      const shellStyle = getComputedStyle(shell);
      const aside = document.querySelector(".dev-auth-signin-aside");
      const googleBtn = document.querySelector(".dev-auth-google-btn");
      const consent = document.querySelector(".lp-consent-banner");
      const consentStyle = consent ? getComputedStyle(consent) : null;
      const payload = {
        hypothesisId: "H5",
        location: "DevAuth.tsx:OfficeGate-layout",
        message: "Office sign-in layout probe",
        data: {
          viewportW: window.innerWidth,
          shellW: shell.clientWidth,
          gridColumns: shellStyle.gridTemplateColumns,
          asideDisplay: aside ? getComputedStyle(aside).display : null,
          googleBtnH: googleBtn?.clientHeight ?? null,
          fontFamily: shellStyle.fontFamily.slice(0, 80),
          consentDisplay: consentStyle?.display ?? "missing",
          hostModeEnabled,
        },
        timestamp: Date.now(),
        sessionId: "6e5cc2",
        runId: "office-ui",
      };
      // #region agent log
      fetch("http://127.0.0.1:7313/ingest/b9f2d574-a007-4f7d-a28f-7d069797fa21", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "6e5cc2" },
        body: JSON.stringify(payload),
      }).catch(() => {});
      // #endregion
    };
    const id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [loading, user, hostModeEnabled]);

  if (loading || (user && secondFactorState === "checking")) {
    return <LarvaeAuthTransition message="Waking the secure Office" />;
  }

  if (user && secondFactorState === "device-pin") {
    return (
      <div className="dev-auth-gate dev-auth-gate--secure">
        <div className="dev-auth-gate-inner">
          <LarvaeAuthTransition message="Trusted browser recognized" compact />
          <div className="dev-auth-badge">Quick unlock · this device only</div>
          <h2 className="dev-auth-title"><span>Enter</span> your device PIN</h2>
          <p className="dev-auth-sub">Your Google and authenticator session is still trusted. Use the local six-digit PIN to unlock this browser without opening the authenticator app again.</p>
          <DevicePinForm busy={secondFactorBusy} error={secondFactorError} onSubmit={(pin) => verifyDevicePin(pin)} />
          <button className="dev-auth-text-button" type="button" disabled={secondFactorBusy} onClick={() => void resetDevicePin()}>Forgot PIN? Verify with authenticator</button>
          <p className="dev-auth-security-note">The PIN is encrypted for this browser and is never uploaded to Lorapok or Firebase.</p>
        </div>
      </div>
    );
  }

  if (user && secondFactorState === "setup-device-pin") {
    return (
      <div className="dev-auth-gate dev-auth-gate--secure">
        <div className="dev-auth-gate-inner">
          <LarvaeAuthTransition message="Preparing quick unlock" compact />
          <div className="dev-auth-badge">One-time setup · trusted device</div>
          <h2 className="dev-auth-title"><span>Create</span> your device PIN</h2>
          <p className="dev-auth-sub">Choose a six-digit PIN for this browser. Future visits use this quick unlock while your Firebase authenticator remains the recovery and new-device security factor.</p>
          <DevicePinForm busy={secondFactorBusy} error={secondFactorError} setup onSubmit={setupDevicePin} />
          <button className="dev-auth-text-button" type="button" onClick={leaveOffice}>Not a trusted device? Sign out</button>
          <p className="dev-auth-security-note">Protected with PBKDF2 and AES-GCM. Five incorrect attempts trigger a temporary lock.</p>
        </div>
      </div>
    );
  }

  if (secondFactorState === "challenge") {
    const googleMfaStep = !user;
    return (
      <div className="dev-auth-gate dev-auth-gate--secure dev-auth-gate--signin">
        <div className="dev-auth-signin-shell dev-auth-signin-shell--single">
          <div className="dev-auth-gate-inner dev-auth-gate-inner--signin dev-auth-signin-card">
            <LarvaeAuthTransition message={googleMfaStep ? "Google account protected" : "Session protected"} compact />
            <div className="dev-auth-badge">{googleMfaStep ? "Google · two-step verification" : "Office · authenticator"}</div>
            <h2 className="dev-auth-title"><span>{googleMfaStep ? "Confirm" : "Enter"}</span> your authenticator</h2>
            <p className="dev-auth-sub">
              {googleMfaStep
                ? "Your Google identity uses two-step verification. Enter the current TOTP code to finish linking this browser to your ChemiCloud Office session."
                : "Enter the rotating six-digit code from the authenticator enrolled for this Office identity."}
            </p>
            <AuthenticatorCodeForm busy={secondFactorBusy} error={secondFactorError} label="Six-digit authenticator code" onSubmit={verifySecondFactorPin} />
            <button className="dev-auth-text-button" type="button" onClick={cancelSecondFactor}>Use another Google account</button>
          </div>
        </div>
      </div>
    );
  }

  if (user && !hasOfficeRoleAccess) {
    const statusMessage = accessStatus === "suspended"
      ? "This Office account is suspended. Contact an owner if access should be restored."
      : "Your Google identity is recorded as pending. An Office owner must approve it or send an invitation before workspace access is granted.";
    return (
      <div className="dev-auth-gate dev-auth-gate--signin dev-auth-gate--pending">
        <div className="dev-auth-signin-shell dev-auth-signin-shell--single">
          <div className="dev-auth-gate-inner dev-auth-gate-inner--signin">
            <LarvaeAuthTransition message="Identity received" compact />
            <div className="dev-auth-badge">Lorapok Labs Office</div>
            <h2 className="dev-auth-title"><span>{accessStatus === "suspended" ? "Access" : "Approval"}</span> pending</h2>
            <p className="dev-auth-sub">{statusMessage}</p>
            <div className="dev-auth-origin">Signed in as {user.email}</div>
            <div className="dev-access-state">
              <strong>{accessStatus === "suspended" ? "Access suspended" : "Request recorded · waiting for role"}</strong>
              {accessStatus === "pending" && (
                <div className="dev-access-progress" aria-label="Office access request progress">
                  <span className="is-complete"><i>1</i> Google identity received</span>
                  <span className="is-current"><i>2</i> Administrator assigns role</span>
                  <span><i>3</i> Authenticator enrollment unlocks</span>
                </div>
              )}
              <p className="dev-access-live-note">This page checks for approval every few seconds — no refresh needed.</p>
              <button className="dev-btn dev-btn-ghost dev-btn-sm" type="button" onClick={() => void leaveOffice()}>Use another account</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (user && hasOfficeRoleAccess && secondFactorState === "enroll") {
    return (
      <div className="dev-auth-gate dev-auth-gate--enroll">
        <div className="dev-auth-gate-inner dev-auth-gate-inner--wide">
          <div className="dev-auth-badge">Access approved · required protection</div>
          <h2 className="dev-auth-title"><span>Enroll</span> your authenticator</h2>
          <p className="dev-auth-sub">An administrator approved this identity and role. Complete the one-time authenticator setup to enter Lorapok Labs Office.</p>
          {!secondFactorEnrollment ? (
            <div className="dev-auth-enroll-intro">
              <LarvaeAuthTransition message="Preparing a private authenticator" compact />
              {secondFactorError && <p className="dev-auth-error" role="alert">{secondFactorError}</p>}
              <button className="dev-btn dev-btn-primary dev-auth-signin" type="button" disabled={secondFactorBusy} onClick={() => void beginSecondFactorEnrollment()}>
                {secondFactorBusy ? "Creating secure setup…" : "Create authenticator setup"}
              </button>
              <button className="dev-auth-text-button" type="button" onClick={leaveOffice}>Use another Google account</button>
            </div>
          ) : (
            <div className="dev-auth-enrollment">
              <div className="dev-auth-qr">
                <img src={secondFactorEnrollment.qrDataUrl} alt="Authenticator enrollment QR code" />
                <span>Scan with Google Authenticator, 1Password, Authy, or another TOTP app.</span>
              </div>
              <div className="dev-auth-enrollment__form">
                <div className="dev-auth-secret">
                  <span>Manual setup key</span>
                  <code>{secondFactorEnrollment.secretKey}</code>
                </div>
                <AuthenticatorCodeForm busy={secondFactorBusy} error={secondFactorError} label="Confirm the current six-digit authenticator code" onSubmit={confirmSecondFactorEnrollment} />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!hostModeEnabled && user && hasOfficeRoleAccess && secondFactorState === "reauthenticate") {
    return (
      <div className="dev-auth-gate dev-auth-gate--secure">
        <div className="dev-auth-gate-inner">
          <LarvaeAuthTransition message="Authenticator linked" compact />
          <div className="dev-auth-badge">Final security check</div>
          <h2 className="dev-auth-title"><span>Protection</span> is ready</h2>
          <p className="dev-auth-sub">Sign in once more so Firebase can challenge the newly enrolled authenticator before opening the Office.</p>
          {secondFactorError && <p className="dev-auth-error" role="alert">{secondFactorError}</p>}
          <button className="dev-btn dev-btn-primary dev-auth-signin" type="button" disabled={secondFactorBusy} onClick={() => void restartSecureSignIn()}>
            {secondFactorBusy ? "Securing session…" : "Continue secure sign-in"}
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className={`dev-auth-gate dev-auth-gate--signin${signingIn ? " is-signing-in" : ""}`}>
        <div className="dev-auth-signin-shell">
          <aside className="dev-auth-signin-aside">
            <div className="dev-auth-signin-aside__glow" />
            <img className="dev-auth-signin-aside__mark" src="/favicon.svg" alt="" width={72} height={72} />
            <p className="dev-auth-signin-aside__eyebrow">Lorapok Labs Office</p>
            <h2 className="dev-auth-signin-aside__title">Operations control plane</h2>
            <p className="dev-auth-signin-aside__lede">A single perimeter for catalog, editorial, analytics, LoLaBo, mailboxes, and teammate access — hosted on ChemiCloud with server-side sessions.</p>
            <ul className="dev-auth-signin-aside__signals">
              <li>Google identity verified by Firebase, then bound to a PHP session</li>
              <li>Least-privilege roles enforced before any module loads</li>
              <li>Office authenticator (TOTP) required for active roles</li>
              <li>Optional six-digit device PIN encrypted in this browser only</li>
            </ul>
            <div className="dev-auth-trust-strip" aria-label="Security guarantees">
              <div><strong>Session</strong><span>HttpOnly cookie · ChemiCloud</span></div>
              <div><strong>Content API</strong><span>MySQL-backed public data</span></div>
              <div><strong>Super Admin</strong><span>Protected primary operator</span></div>
            </div>
          </aside>
          <div className="dev-auth-gate-inner dev-auth-gate-inner--signin dev-auth-signin-card">
            <div className="dev-auth-badge">Secure perimeter · lorapok.tech</div>
            <h2 className="dev-auth-title"><span>Sign in</span> to Office</h2>
            <p className="dev-auth-sub">
              Use your Google account to authenticate. Invited teammates activate immediately; other identities remain pending until an administrator assigns a role. The protected Super Admin account is always provisioned as active.
            </p>
            <div className="dev-auth-origin">{hostModeEnabled ? "ChemiCloud host mode" : "Firebase mode"} · Google + server session</div>
            <div className="dev-auth-steps dev-auth-steps--compact" aria-label="Office login instructions">
              <div><b>1</b><span><strong>Google identity</strong><small>Select the account that should own this Office profile.</small></span></div>
              <div><b>2</b><span><strong>Role activation</strong><small>Super Admin and invited roles become active; others wait for approval.</small></span></div>
              <div><b>3</b><span><strong>Office authenticator</strong><small>Enroll TOTP once per identity, then unlock modules.</small></span></div>
            </div>
            <div className="dev-auth-module-grid" aria-label="Modules gated behind Office access">
              <span>Projects</span><span>Editorial</span><span>RBAC</span><span>LoLaBo</span><span>Mailbox</span><span>Analytics</span>
            </div>
            {loginError && <p className="dev-auth-error" role="alert">{loginError}</p>}
            <button
              type="button"
              className="dev-auth-google-btn"
              disabled={signingIn || (hostModeEnabled && !isFirebaseConfigured)}
              onClick={() => void signIn()}
              aria-label="Continue with Google"
            >
              <span className="dev-auth-google-btn__icon" aria-hidden="true">
                <svg viewBox="0 0 48 48" width="22" height="22" focusable="false">
                  <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303C33.827 32.248 29.273 36 24 36c-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C33.64 6.053 29.082 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
                  <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C33.64 6.053 29.082 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
                  <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.248 0-9.806-3.743-11.283-8.847l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
                  <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
                </svg>
              </span>
              <span className="dev-auth-google-btn__text">
                {signingIn ? "Opening secure Google sign-in…" : "Continue with Google"}
              </span>
            </button>
            <p className="dev-auth-approval-note">Catalog, blog, admin tools, and mailboxes stay hidden until your role is active and your Office authenticator is verified.</p>
            <p className="dev-auth-signin-footer">
              <a href="/">← Return to Lorapok Labs</a>
              <span>Firebase Identity for Google · ChemiCloud PHP session · no passwords stored in the browser bundle</span>
            </p>
          </div>
        </div>
        {signingIn && (
          <div className="dev-auth-signin-busy" role="status" aria-live="polite">
            <span className="dev-auth-spinner" aria-hidden="true" />
            Completing Google sign-in…
          </div>
        )}
      </div>
    );
  }

  if (!hostModeEnabled && user && hasOfficeRoleAccess && secondFactorState === "idle") {
    return (
      <div className="dev-auth-gate dev-auth-gate--secure">
        <div className="dev-auth-gate-inner">
          <div className="dev-auth-badge">Session ready</div>
          <h2 className="dev-auth-title"><span>Verify</span> to continue</h2>
          <p className="dev-auth-sub">Your Google session is active. Complete your quick security check to open Lorapok Labs Office.</p>
          <button className="dev-btn dev-btn-primary dev-auth-signin" type="button" disabled={secondFactorBusy} onClick={() => void restartSecureSignIn()}>
            {secondFactorBusy ? "Securing session…" : "Continue to Office"}
          </button>
        </div>
      </div>
    );
  }

  if (!canAccessOffice) return <LarvaeAuthTransition message="Completing secure sign-in" />;

  return <>{children}</>;
}

