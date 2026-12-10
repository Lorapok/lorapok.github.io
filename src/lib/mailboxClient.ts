import { auth } from "./firebase";
import type {
  EncryptedEnvelope,
  EncryptedPrivateKeyBundle,
  MailboxAuditEntry,
  MailboxFolder,
  MailboxRecord,
  MailMessageEnvelope,
  MailAttachmentInput,
} from "../types/mailbox";

const DEFAULT_MAILBOX_API = "https://lorapok-mailbox.mdshuvo40.workers.dev";

async function usingHostMailbox(): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/session", { credentials: "include" });
    return response.ok;
  } catch {
    return false;
  }
}

export function getMailboxApiBase(): string {
  const configured = import.meta.env.VITE_MAILBOX_API_URL as string | undefined;
  return (configured || DEFAULT_MAILBOX_API).replace(/\/+$/, "");
}

async function authHeaders(): Promise<Record<string, string>> {
  if (await usingHostMailbox()) return { "content-type": "application/json" };
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in to access your encrypted mailbox.");
  const token = await user.getIdToken();
  return {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  };
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const host = await usingHostMailbox();
  const headers = await authHeaders();
  const url = host ? `/api/mail${path.replace(/^\/api/, "")}` : `${getMailboxApiBase()}${path}`;
  const res = await fetch(url, {
    ...init,
    credentials: host ? "include" : init.credentials,
    headers: { ...headers, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Mailbox request failed (${res.status})`);
  }
  return data as T;
}

export async function listMailboxes(): Promise<{
  isSuperAdmin: boolean;
  vapidPublicKey: string | null;
  mailboxes: MailboxRecord[];
}> {
  return apiFetch("/api/mailboxes");
}

export async function createMailbox(input: {
  localPart: string;
  displayName: string;
  ownerEmail: string;
  ownerUid?: string;
  forwardTo?: string;
  avatarUrl?: string;
  signature?: string;
}): Promise<MailboxRecord> {
  const res = await apiFetch<{ mailbox: MailboxRecord }>("/api/mailboxes", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.mailbox;
}

export async function updateMailboxAdmin(
  address: string,
  patch: { ownerEmail?: string; forwardTo?: string; status?: "active" | "suspended"; displayName?: string }
): Promise<MailboxRecord> {
  const res = await apiFetch<{ mailbox: MailboxRecord }>(`/api/mailboxes/${encodeURIComponent(address)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return res.mailbox;
}

export async function deleteMailboxAdmin(address: string): Promise<void> {
  await apiFetch(`/api/mailboxes/${encodeURIComponent(address)}`, { method: "DELETE" });
}

export async function uploadMailboxKeys(
  address: string,
  publicKeyJwk: JsonWebKey,
  encryptedPrivateKey: EncryptedPrivateKeyBundle
): Promise<void> {
  await apiFetch(`/api/mailboxes/${encodeURIComponent(address)}/keys`, {
    method: "PUT",
    body: JSON.stringify({ publicKeyJwk, encryptedPrivateKey }),
  });
}

export async function updateMailboxProfile(
  address: string,
  profile: { avatarUrl?: string; displayName?: string; signature?: string }
): Promise<void> {
  await apiFetch(`/api/mailboxes/${encodeURIComponent(address)}/profile`, {
    method: "PUT",
    body: JSON.stringify(profile),
  });
}

export async function listMessages(mailbox: string, folder: MailboxFolder): Promise<MailMessageEnvelope[]> {
  const res = await apiFetch<{ messages: MailMessageEnvelope[] }>(
    `/api/messages?mailbox=${encodeURIComponent(mailbox)}&folder=${encodeURIComponent(folder)}`
  );
  return res.messages;
}

export async function sendMailboxMessage(input: {
  mailbox: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html: string;
  threadId?: string;
  inReplyTo?: string | null;
  attachments?: MailAttachmentInput[];
  sentEnvelope?: EncryptedEnvelope;
}): Promise<{ messageIdHeader: string; threadId: string }> {
  return apiFetch("/api/messages/send", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateMessageFlags(
  messageId: string,
  patch: {
    isRead?: boolean;
    isStarred?: boolean;
    folder?: Exclude<MailboxFolder, "starred">;
    labels?: string[];
    snoozedUntil?: string | null;
  }
): Promise<void> {
  await apiFetch(`/api/messages/${encodeURIComponent(messageId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export interface UnreadSummaryItem {
  id: string;
  mailbox: string;
  threadId: string;
  senderAddress: string;
  senderAvatarUrl: string;
  receivedAt: string;
}

export interface UnreadSummaryResponse {
  totalUnread: number;
  byMailbox: Record<string, number>;
  recentUnread: UnreadSummaryItem[];
}

export async function getUnreadSummary(): Promise<UnreadSummaryResponse> {
  return apiFetch("/api/unread-summary");
}

export async function saveDraftMessage(input: {
  mailbox: string;
  draftId?: string;
  threadId?: string;
  inReplyTo?: string | null;
  hasAttachments?: boolean;
  draftEnvelope: EncryptedEnvelope;
}): Promise<{ draftId: string; threadId: string }> {
  return apiFetch("/api/messages/draft", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteMessagePermanently(messageId: string): Promise<void> {
  await apiFetch(`/api/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
}

export async function listMailboxAudit(): Promise<MailboxAuditEntry[]> {
  const res = await apiFetch<{ audit: MailboxAuditEntry[] }>("/api/audit");
  return res.audit;
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray.buffer;
}

export async function enableMailboxPushNotifications(
  mailbox: string,
  vapidPublicKey: string | null
): Promise<boolean> {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("Push notifications are not supported in this browser.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was denied.");
  }
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  if (!vapidPublicKey) {
    return true;
  }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
  const subJson = subscription.toJSON();
  await apiFetch("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({
      mailbox,
      endpoint: subJson.endpoint,
      keys: subJson.keys,
    }),
  });
  return true;
}
