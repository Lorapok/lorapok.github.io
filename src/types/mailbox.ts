export type MailboxFolder =
  | "inbox"
  | "starred"
  | "snoozed"
  | "sent"
  | "drafts"
  | "archive"
  | "spam"
  | "trash";

export type MailboxStatus = "active" | "suspended";

export interface EncryptedPrivateKeyBundle {
  algorithm: "PBKDF2-AES-256-GCM";
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64 PKCS8 private key
}

export interface MailboxRecord {
  address: string; // e.g. office@lorapok.tech
  localPart: string;
  domain: string; // lorapok.tech
  displayName: string;
  ownerUid: string;
  ownerEmail: string; // teammate's Google login email
  forwardTo: string; // empty string = no external forwarding (private E2EE only)
  avatarUrl: string; // data URL or HTTPS avatar URL
  signature: string;
  status: MailboxStatus;
  publicKeyJwk: JsonWebKey | null;
  encryptedPrivateKey: EncryptedPrivateKeyBundle | null;
  keyVersion: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EncryptedEnvelope {
  version: 1;
  algorithm: "ECDH-P256-HKDF-AES-256-GCM";
  ephemeralPublicKeyJwk: JsonWebKey;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64 JSON of DecryptedMailPayload
}

export interface MailAttachmentInput {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
}

export interface DecryptedMailPayload {
  subject: string;
  from: { name: string; address: string; avatarUrl?: string };
  to: Array<{ name?: string; address: string }>;
  cc?: Array<{ name?: string; address: string }>;
  bcc?: Array<{ name?: string; address: string }>;
  replyTo?: string;
  text: string;
  html: string;
  attachments?: MailAttachmentInput[];
  sentAt: string;
}

export interface MailMessageEnvelope {
  id: string;
  mailbox: string;
  threadId: string;
  messageIdHeader: string;
  inReplyTo: string | null;
  folder: Exclude<MailboxFolder, "starred">;
  isRead: boolean;
  isStarred: boolean;
  labels: string[];
  snoozedUntil: string | null;
  hasAttachments: boolean;
  senderAddress: string;
  senderAvatarUrl: string;
  e2eeMode: "client-e2ee" | "edge-e2ee";
  envelope: EncryptedEnvelope;
  receivedAt: string;
}

export interface DecryptedMailMessage extends MailMessageEnvelope {
  payload: DecryptedMailPayload;
}

export interface MailThread {
  threadId: string;
  mailbox: string;
  subject: string;
  snippet: string;
  participants: Array<{ name: string; address: string; avatarUrl?: string }>;
  messages: DecryptedMailMessage[];
  unreadCount: number;
  isStarred: boolean;
  hasAttachments: boolean;
  labels: string[];
  latestAt: string;
}

export interface MailboxAuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetMailbox: string;
  details: string;
  createdAt: string;
}
