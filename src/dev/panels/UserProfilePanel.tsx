import { useState, useEffect, type FormEvent } from "react";
import {
  CheckCircle2,
  KeyRound,
  Laptop,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useDevAuth } from "../DevAuth";
import { AI_PROVIDERS } from "../constants/providers";
import { OFFICE_ROLES } from "../rbac";
import { db } from "../../lib/firebase";
import {
  collection,
  addDoc,
  serverTimestamp,
  query,
  orderBy,
  onSnapshot,
  deleteDoc,
  doc,
  setDoc,
  getDoc,
} from "../../lib/hostFirestore";

interface StoredData {
  id: string;
  key: string;
  value: string;
  createdAt: unknown;
}

interface ProfileMeta {
  displayName: string;
  title: string;
  timezone: string;
  bio: string;
}

export default function UserProfilePanel() {
  const {
    user,
    role,
    accessStatus,
    apiKeys,
    setApiKey,
    trustedDevices,
    currentDeviceId,
    isCurrentDeviceTrusted,
    rememberBrowserDays,
    setRememberBrowserDays,
    trustCurrentDevice,
    revokeTrustedDevice,
    changeDevicePin,
    lockSession,
    logEvent,
  } = useDevAuth();

  const [meta, setMeta] = useState<ProfileMeta>({
    displayName: user?.displayName || "",
    title: "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    bio: "",
  });
  const [savingMeta, setSavingMeta] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Masked PIN change state (always type="password", never shown)
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);

  // Cloud storage key-value state
  const [dataKey, setDataKey] = useState("");
  const [dataValue, setDataValue] = useState("");
  const [userDataList, setUserDataList] = useState<StoredData[]>([]);
  const [savingData, setSavingData] = useState(false);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, `users/${user.uid}/data`, "profile_meta"))
      .then((snap) => {
        if (snap.exists()) {
          const d = snap.data() as Partial<ProfileMeta>;
          setMeta((prev) => ({
            displayName: d.displayName ?? prev.displayName ?? user.displayName ?? "",
            title: d.title ?? "",
            timezone: d.timezone ?? prev.timezone,
            bio: d.bio ?? "",
          }));
        }
      })
      .catch(() => {});

    const q = query(collection(db, `users/${user.uid}/data`), orderBy("createdAt", "desc"));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        setUserDataList(
          snapshot.docs
            .filter((d) => d.id !== "profile_meta")
            .map((d) => ({ id: d.id, ...d.data() } as StoredData))
        );
      },
      (err) => {
        console.warn("Firestore access restricted:", err.message);
      }
    );
    return () => unsub();
  }, [user]);

  const handleSaveProfileMeta = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingMeta(true);
    setProfileStatus(null);
    try {
      await setDoc(
        doc(db, `users/${user.uid}/data`, "profile_meta"),
        { ...meta, updatedAt: serverTimestamp() },
        { merge: true }
      );
      await logEvent("profile", "profile_updated", { hasTitle: Boolean(meta.title) });
      setProfileStatus({ type: "ok", text: "Profile details saved." });
    } catch {
      setProfileStatus({ type: "err", text: "Could not save profile details." });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleChangePin = async (e: FormEvent) => {
    e.preventDefault();
    setPinBusy(true);
    setProfileStatus(null);
    try {
      await changeDevicePin(currentPin, newPin, confirmPin);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setProfileStatus({ type: "ok", text: "Device PIN updated. Your PIN remains masked and encrypted locally." });
    } catch (err) {
      setProfileStatus({ type: "err", text: err instanceof Error ? err.message : "Failed to update PIN." });
    } finally {
      setPinBusy(false);
    }
  };

  const handleSaveData = async () => {
    if (!user || !dataKey.trim() || !dataValue.trim()) return;
    setSavingData(true);
    try {
      await addDoc(collection(db, `users/${user.uid}/data`), {
        key: dataKey.trim(),
        value: dataValue.trim(),
        createdAt: serverTimestamp(),
      });
      setDataKey("");
      setDataValue("");
    } catch {
      setProfileStatus({ type: "err", text: "Error saving cloud entry." });
    } finally {
      setSavingData(false);
    }
  };

  const handleDeleteData = async (id: string) => {
    if (!user) return;
    if (window.confirm("Delete this entry?")) {
      await deleteDoc(doc(db, `users/${user.uid}/data`, id));
    }
  };

  if (!user) {
    return (
      <div className="dev-panel-content">
        <div className="dev-empty-state">
          <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>🔒</div>
          <p>Please log in via the Lorapok dev menu to access your profile.</p>
        </div>
      </div>
    );
  }

  const displayName = meta.displayName || user.displayName || user.email?.split("@")[0] || "Member";

  return (
    <div className="dev-panel-content">
      <div className="dev-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div className="dev-panel-title">User <span>Profile &amp; Security</span></div>
          <div className="dev-panel-sub">Manage your identity, trusted devices, mandatory device PIN, and session-only provider keys.</div>
        </div>
        <button className="dev-btn dev-btn-ghost" type="button" onClick={lockSession} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Lock size={15} /> Lock Office (Require PIN)
        </button>
      </div>

      {profileStatus && (
        <div
          className="dev-msg"
          style={{
            marginBottom: "1rem",
            borderColor: profileStatus.type === "ok" ? "rgba(16,185,129,0.4)" : "rgba(239,68,68,0.4)",
            color: profileStatus.type === "ok" ? "#6ee7b7" : "#fca5a5",
          }}
        >
          {profileStatus.text}
        </div>
      )}

      {/* Identity Overview Hero */}
      <div className="dev-card" style={{ marginBottom: "1.25rem", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={displayName}
              style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover", border: "2px solid rgba(129,140,248,0.5)" }}
            />
          ) : (
            <div style={{ width: 64, height: 64, borderRadius: "50%", background: "linear-gradient(135deg,#6366f1,#ec4899)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.5rem", fontWeight: 700, color: "#fff" }}>
              {displayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: "1.15rem", color: "var(--dev-fg)" }}>{displayName}</strong>
              <span className="dev-badge dev-badge-green">{OFFICE_ROLES[role].label}</span>
              <span className="dev-badge dev-badge-muted">{accessStatus}</span>
            </div>
            <div style={{ fontSize: "0.85rem", color: "var(--dev-muted2)", marginTop: 2 }}>{user.email}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--dev-muted)", fontFamily: "var(--dev-font-mono)", marginTop: 2 }}>UID: {user.uid}</div>
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <span className="dev-badge dev-badge-green" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <ShieldCheck size={13} /> TOTP MFA Enrolled
          </span>
          <span className={`dev-badge ${isCurrentDeviceTrusted ? "dev-badge-green" : "dev-badge-muted"}`} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Laptop size={13} /> {isCurrentDeviceTrusted ? "Trusted Device (PIN Only)" : "Untrusted Browser"}
          </span>
        </div>
      </div>

      <div className="dev-g2">
        {/* Profile Details */}
        <form className="dev-card" onSubmit={handleSaveProfileMeta}>
          <div className="dev-stitle"><UserCheck size={15} /> Profile Identity</div>
          <p className="dev-auth-sub" style={{ marginBottom: "1rem" }}>Keep your Office display name, role title, and timezone up to date.</p>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>Display Name</label>
            <input className="dev-form-input" value={meta.displayName} onChange={(e) => setMeta({ ...meta, displayName: e.target.value })} placeholder="Your full name" />
          </div>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>Title / Role</label>
            <input className="dev-form-input" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="e.g. Founder & Lead Architect" />
          </div>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>Timezone</label>
            <input className="dev-form-input" value={meta.timezone} onChange={(e) => setMeta({ ...meta, timezone: e.target.value })} />
          </div>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>Bio</label>
            <textarea className="dev-form-textarea" rows={3} value={meta.bio} onChange={(e) => setMeta({ ...meta, bio: e.target.value })} placeholder="Short workspace bio..." />
          </div>
          <button type="submit" className="dev-btn dev-btn-primary" disabled={savingMeta}>
            {savingMeta ? "Saving..." : "Save Profile"}
          </button>
        </form>

        {/* Mandatory Masked Device PIN */}
        <form className="dev-card" onSubmit={handleChangePin}>
          <div className="dev-stitle"><KeyRound size={15} /> Mandatory Device PIN (Masked)</div>
          <p className="dev-auth-sub" style={{ marginBottom: "1rem" }}>
            Your 6-digit PIN is encrypted locally with PBKDF2 + AES-GCM and always masked as <code>••••••</code>. Trusted devices skip TOTP but always require this PIN.
          </p>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>Current 6-Digit PIN</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoComplete="current-password"
              className="dev-form-input"
              placeholder="••••••"
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>New 6-Digit PIN</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              autoComplete="new-password"
              className="dev-form-input"
              placeholder="••••••"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>
          <div className="dev-form-group">
            <label style={{ fontSize: "0.75rem", color: "var(--dev-muted2)", display: "block", marginBottom: 4 }}>Confirm New PIN</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              autoComplete="new-password"
              className="dev-form-input"
              placeholder="••••••"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </div>
          <button type="submit" className="dev-btn dev-btn-primary" disabled={pinBusy || newPin.length !== 6 || confirmPin.length !== 6}>
            {pinBusy ? "Updating PIN..." : "Update Device PIN"}
          </button>
        </form>

        {/* Trusted Devices Management */}
        <div className="dev-card" style={{ gridColumn: "1 / -1" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: "0.75rem" }}>
            <div className="dev-stitle" style={{ marginBottom: 0 }}><Laptop size={15} /> Trusted Admin Devices (30-Day TOTP Skip)</div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.78rem", color: "var(--dev-muted2)" }}>
                <span>Remember unlock:</span>
                <select
                  className="dev-form-input"
                  style={{ width: "auto", padding: "4px 8px", fontSize: "0.78rem" }}
                  value={rememberBrowserDays}
                  onChange={(e) => setRememberBrowserDays(Number(e.target.value))}
                >
                  <option value={7}>7 days (all tabs)</option>
                  <option value={1}>24 hours (all tabs)</option>
                  <option value={0}>This session only (cross-tab)</option>
                </select>
              </label>
              {!isCurrentDeviceTrusted && (
                <button type="button" className="dev-btn dev-btn-primary dev-btn-sm" onClick={() => void trustCurrentDevice()}>
                  <CheckCircle2 size={14} /> Trust This Device
                </button>
              )}
            </div>
          </div>
          <p className="dev-auth-sub" style={{ marginBottom: "1rem" }}>
            Trusted devices retain your Google + MFA identity across sessions so you don&apos;t need TOTP every time—only your masked 6-digit PIN is required. Revoking a device forces full TOTP re-verification.
          </p>
          {trustedDevices.length === 0 ? (
            <div className="dev-empty-state" style={{ padding: "1rem", minHeight: "auto" }}>
              No trusted devices registered yet. Click &ldquo;Trust This Device&rdquo; above.
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "0.75rem" }}>
              {trustedDevices.map((d) => {
                const isThis = d.deviceId === currentDeviceId;
                return (
                  <div key={d.deviceId} className="dev-msg" style={{ display: "flex", flexDirection: "column", gap: 6, padding: "0.9rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <strong style={{ color: "var(--dev-fg)", fontSize: "0.9rem" }}>{d.label}</strong>
                      {isThis && <span className="dev-badge dev-badge-green" style={{ fontSize: "0.65rem" }}>This Device</span>}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "var(--dev-muted2)" }}>
                      Trusted: {new Date(d.trustedAt).toLocaleDateString()} • Expires: {new Date(d.expiresAt).toLocaleDateString()}
                    </div>
                    <div style={{ fontSize: "0.72rem", color: "var(--dev-muted)" }}>
                      Last unlocked: {new Date(d.lastUsedAt).toLocaleString()}
                    </div>
                    <button
                      type="button"
                      className="dev-btn dev-btn-ghost dev-btn-sm"
                      style={{ alignSelf: "flex-start", color: "var(--dev-red)", marginTop: 4 }}
                      onClick={() => void revokeTrustedDevice(d.deviceId)}
                    >
                      <Trash2 size={13} /> Revoke Trust
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* API Keys Section */}
        <div className="dev-card">
          <div className="dev-stitle"><Sparkles size={15} /> Session-Only AI Provider Keys</div>
          <p className="dev-auth-sub" style={{ marginBottom: "1rem" }}>Keys remain only in this browser tab session and are never synced to Firebase.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.75rem" }}>
            {AI_PROVIDERS.map((p) => {
              const hasKey = !!apiKeys[p.id];
              return (
                <div key={p.id} className="dev-msg" style={{ display: "flex", flexDirection: "column", gap: "0.4rem", padding: "0.75rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: p.color }} />
                      <strong style={{ color: "var(--dev-fg)", fontSize: "0.85rem" }}>{p.label}</strong>
                    </div>
                    {hasKey ? <span className="dev-badge dev-badge-green" style={{ fontSize: "0.6rem" }}>Configured</span> : <span className="dev-badge dev-badge-muted" style={{ fontSize: "0.6rem" }}>Not Set</span>}
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <input
                      className="dev-form-input"
                      type="password"
                      placeholder={hasKey ? "••••••••••••" : `Enter ${p.label} key & press Enter...`}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.currentTarget.value) {
                          setApiKey(p.id, e.currentTarget.value);
                          e.currentTarget.value = "";
                        }
                      }}
                      style={{ flex: 1, padding: "0.4rem 0.6rem", fontSize: "0.75rem" }}
                    />
                    {hasKey && (
                      <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setApiKey(p.id, "")} style={{ color: "var(--dev-red)", padding: "0 0.5rem" }}>
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Cloud Storage Data */}
        <div className="dev-card">
          <div className="dev-stitle"><span className="dev-stitle-dot" />Personal Cloud Workspace Notes</div>
          <p className="dev-auth-sub" style={{ marginBottom: "1rem" }}>Save non-sensitive preferences or JSON snippets. Never store credentials here.</p>
          <div className="dev-form-group">
            <input className="dev-form-input" placeholder="Key (e.g. settings_theme)" value={dataKey} onChange={(e) => setDataKey(e.target.value)} />
          </div>
          <div className="dev-form-group">
            <textarea className="dev-form-textarea" placeholder="Value..." value={dataValue} onChange={(e) => setDataValue(e.target.value)} style={{ height: "72px" }} />
          </div>
          <button type="button" className="dev-btn dev-btn-primary" onClick={handleSaveData} disabled={savingData || !dataKey || !dataValue}>
            {savingData ? "Saving..." : "Save Entry"}
          </button>
          <div style={{ marginTop: "1.25rem" }}>
            {userDataList.length === 0 ? (
              <div className="dev-empty-state" style={{ padding: "0.85rem", minHeight: "auto" }}>No entries saved.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {userDataList.map((item) => (
                  <div key={item.id} className="dev-msg" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <strong style={{ color: "var(--dev-fg)" }}>{item.key}:</strong>{" "}
                      <span style={{ color: "var(--dev-muted2)" }}>{item.value.length > 50 ? item.value.substring(0, 50) + "..." : item.value}</span>
                    </div>
                    <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" style={{ color: "var(--dev-red)", padding: "0 0.5rem" }} onClick={() => handleDeleteData(item.id)}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
