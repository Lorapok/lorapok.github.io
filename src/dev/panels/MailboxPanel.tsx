import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Bell,
  Camera,
  CheckSquare,
  Clock,
  Download,
  FileText,
  Forward,
  Inbox,
  KeyRound,
  Lock,
  Mail,
  MailOpen,
  Maximize2,
  Minimize2,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Square,
  Star,
  Tag,
  Trash2,
  Unlock,
  UserPlus,
  X,
} from "lucide-react";
import { auth } from "../../lib/firebase";
import {
  decryptMailPayload,
  encryptMailPayload,
  generateMailboxKeyPair,
  sanitizeEmailHtml,
  unlockPrivateKey,
} from "../../lib/mailboxCrypto";
import {
  createMailbox,
  deleteMailboxAdmin,
  deleteMessagePermanently,
  enableMailboxPushNotifications,
  listMailboxAudit,
  listMailboxes,
  listMessages,
  saveDraftMessage,
  sendMailboxMessage,
  updateMailboxAdmin,
  updateMailboxProfile,
  updateMessageFlags,
  uploadMailboxKeys,
} from "../../lib/mailboxClient";
import type {
  DecryptedMailMessage,
  MailAttachmentInput,
  MailboxAuditEntry,
  MailboxFolder,
  MailboxRecord,
  MailThread,
} from "../../types/mailbox";

const FOLDERS: Array<{ id: MailboxFolder; label: string; icon: React.ReactNode }> = [
  { id: "inbox", label: "Inbox", icon: <Inbox size={16} /> },
  { id: "starred", label: "Starred", icon: <Star size={16} /> },
  { id: "snoozed", label: "Snoozed", icon: <Clock size={16} /> },
  { id: "sent", label: "Sent", icon: <Send size={16} /> },
  { id: "drafts", label: "Drafts", icon: <FileText size={16} /> },
  { id: "archive", label: "Archive", icon: <Archive size={16} /> },
  { id: "spam", label: "Spam", icon: <Shield size={16} /> },
  { id: "trash", label: "Trash", icon: <Trash2 size={16} /> },
];

function groupIntoThreads(messages: DecryptedMailMessage[]): MailThread[] {
  const byThread = new Map<string, DecryptedMailMessage[]>();
  for (const msg of messages) {
    const arr = byThread.get(msg.threadId) || [];
    arr.push(msg);
    byThread.set(msg.threadId, arr);
  }

  const threads: MailThread[] = [];
  for (const [threadId, msgs] of byThread.entries()) {
    msgs.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    const latest = msgs[msgs.length - 1];
    const participantsMap = new Map<string, { name: string; address: string; avatarUrl?: string }>();
    for (const m of msgs) {
      participantsMap.set(m.payload.from.address, m.payload.from);
    }
    const labelsSet = new Set<string>();
    msgs.forEach((m) => m.labels.forEach((l) => labelsSet.add(l)));

    const plainText = latest.payload.text || latest.payload.html.replace(/<[^>]+>/g, " ");
    threads.push({
      threadId,
      mailbox: latest.mailbox,
      subject: latest.payload.subject || "(no subject)",
      snippet: plainText.replace(/\s+/g, " ").trim().slice(0, 110),
      participants: Array.from(participantsMap.values()),
      messages: msgs,
      unreadCount: msgs.filter((m) => !m.isRead).length,
      isStarred: msgs.some((m) => m.isStarred),
      hasAttachments: msgs.some((m) => m.hasAttachments || (m.payload.attachments?.length ?? 0) > 0),
      labels: Array.from(labelsSet),
      latestAt: latest.receivedAt,
    });
  }

  return threads.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
}

function AvatarBadge({ name, address, avatarUrl, size = 34 }: { name: string; address: string; avatarUrl?: string; size?: number }) {
  const letter = (name || address || "?").trim().charAt(0).toUpperCase();
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name || address}
        className="lpk-mail-avatar"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div className="lpk-mail-avatar lpk-mail-avatar-fallback" style={{ width: size, height: size }}>
      {letter}
    </div>
  );
}

interface MailboxPanelProps {
  initialFocus?: { mailbox?: string; threadId?: string } | null;
  onUnreadChange?: () => void;
}

export const MailboxPanel: React.FC<MailboxPanelProps> = ({ initialFocus, onUnreadChange }) => {
  const currentEmail = (auth.currentUser?.email || "").toLowerCase();
  const [mailboxes, setMailboxes] = useState<MailboxRecord[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<string>(initialFocus?.mailbox || "");
  const [folder, setFolder] = useState<MailboxFolder>("inbox");
  const [viewMode, setViewMode] = useState<"mail" | "settings" | "admin">("mail");
  const [fullscreen, setFullscreen] = useState(false);
  const [readerMode, setReaderMode] = useState<"html" | "text">("html");
  const [quickReplyText, setQuickReplyText] = useState("");
  const [quickReplyBusy, setQuickReplyBusy] = useState(false);
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Session-only unlocked private keys (never persisted)
  const unlockedKeysRef = useRef<Map<string, CryptoKey>>(new Map());
  const [unlockedAddresses, setUnlockedAddresses] = useState<Set<string>>(new Set());
  const [passphraseInput, setPassphraseInput] = useState("");
  const [passphraseConfirm, setPassphraseConfirm] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);

  const messageKey = selectedAddress + ':' + folder;
  const [mailData, setMailData] = useState<{ key: string; messages: DecryptedMailMessage[] }>({ key: '', messages: [] });
  const messages = useMemo(() => mailData.key === messageKey ? mailData.messages : [], [mailData, messageKey]);
  const requestSerial = useRef(0);
  const setMessages = useCallback((value: DecryptedMailMessage[] | ((items: DecryptedMailMessage[]) => DecryptedMailMessage[])) => {
    setMailData((previous) => ({ key: messageKey, messages: typeof value === 'function' ? value(previous.key === messageKey ? previous.messages : []) : value }));
  }, [messageKey]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(initialFocus?.threadId || null);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [filterChip, setFilterChip] = useState<"all" | "unread" | "starred" | "attachments">("all");
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Compose & Reply state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeBcc, setComposeBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeAttachments, setComposeAttachments] = useState<MailAttachmentInput[]>([]);
  const [composeThreadId, setComposeThreadId] = useState<string | undefined>(undefined);
  const [composeInReplyTo, setComposeInReplyTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Profile / Push state
  const [profileDraft, setProfileDraft] = useState<{ address: string; name?: string; avatar?: string; signature?: string }>({ address: '' });
  const [pushEnabled, setPushEnabled] = useState(
    typeof Notification !== "undefined" && Notification.permission === "granted"
  );

  // Super Admin state
  const [newLocalPart, setNewLocalPart] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newOwnerEmail, setNewOwnerEmail] = useState("");
  const [newForwardTo, setNewForwardTo] = useState("");
  const [auditEntries, setAuditEntries] = useState<MailboxAuditEntry[]>([]);

  const selectedMailbox = useMemo(
    () => mailboxes.find((m) => m.address === selectedAddress) || null,
    [mailboxes, selectedAddress]
  );

  const isUnlocked = selectedMailbox ? unlockedAddresses.has(selectedMailbox.address) : false;
  const draft: Partial<typeof profileDraft> = profileDraft.address === selectedAddress ? profileDraft : {};
  const profileName = draft.name ?? selectedMailbox?.displayName ?? '';
  const profileAvatar = draft.avatar ?? selectedMailbox?.avatarUrl ?? '';
  const profileSignature = draft.signature ?? selectedMailbox?.signature ?? '';
  const setProfileField = (field: 'name' | 'avatar' | 'signature', value: string) => setProfileDraft((previous) => ({ ...(previous.address === selectedAddress ? previous : {}), address: selectedAddress, [field]: value }));
  const setProfileName = (value: string) => setProfileField('name', value);
  const setProfileAvatar = (value: string) => setProfileField('avatar', value);
  const setProfileSignature = (value: string) => setProfileField('signature', value);
  const isLoading = loading || (isUnlocked && viewMode === 'mail' && mailData.key !== messageKey);

  const loadMailboxes = useCallback(() => listMailboxes().then((res) => {
      setMailboxes(res.mailboxes);
      setIsSuperAdmin(res.isSuperAdmin);
      setVapidPublicKey(res.vapidPublicKey);
      setSelectedAddress((current) => res.mailboxes.some((mailbox) => mailbox.address === current) ? current : res.mailboxes[0]?.address || '');
      if (res.isSuperAdmin) {
        listMailboxAudit().then(setAuditEntries).catch(() => {});
      }
    }).catch((err: unknown) => {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to load mailboxes." });
    }).finally(() => {
      setLoading(false);
    }), []);

  useEffect(() => {
    loadMailboxes();
  }, [loadMailboxes]);

  const loadAndDecryptMessages = useCallback(() => {
    if (!selectedMailbox) return;
    const requestId = ++requestSerial.current;
    const privKey = unlockedKeysRef.current.get(selectedMailbox.address);
    if (!privKey) {
      return;
    }
    setLoading(true);
    return listMessages(selectedMailbox.address, folder).then(async (envelopes) => {
      const decrypted: DecryptedMailMessage[] = [];
      for (const env of envelopes) {
        try {
          const payload = await decryptMailPayload(env.envelope, privKey);
          decrypted.push({ ...env, payload });
        } catch {
          decrypted.push({
            ...env,
            payload: {
              subject: "[Unable to decrypt with current key]",
              from: { name: env.senderAddress, address: env.senderAddress, avatarUrl: env.senderAvatarUrl },
              to: [{ address: env.mailbox }],
              text: "This message was encrypted with a different key version.",
              html: "",
              sentAt: env.receivedAt,
            },
          });
        }
      }
      return decrypted;
    }).then((decrypted) => {
      if (requestId === requestSerial.current) setMessages(decrypted);
    }).catch((err: unknown) => {
      if (requestId === requestSerial.current) { setMessages([]); setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to load messages." }); }
    }).finally(() => {
      if (requestId === requestSerial.current) setLoading(false);
    });
  }, [selectedMailbox, folder, setMessages]);

  useEffect(() => {
    if (isUnlocked && viewMode === "mail") {
      void loadAndDecryptMessages();
    }
    return () => { requestSerial.current += 1; };
  }, [isUnlocked, viewMode, folder, selectedAddress, loadAndDecryptMessages]);

  const [previousFocus, setPreviousFocus] = useState(initialFocus);
  if (initialFocus !== previousFocus) {
    setPreviousFocus(initialFocus);
    if (initialFocus?.mailbox) setSelectedAddress(initialFocus.mailbox);
    if (initialFocus?.threadId) setSelectedThreadId(initialFocus.threadId);
    if (initialFocus) setViewMode('mail');
  }

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const inInput = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if (ev.key === "Escape" && composeOpen) {
        setComposeOpen(false);
        return;
      }
      if (inInput || !isUnlocked || viewMode !== "mail") return;
      if (ev.key === "c") {
        ev.preventDefault();
        setComposeOpen(true);
      } else if (ev.key === "/") {
        ev.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [composeOpen, isUnlocked, viewMode]);

  const handleSaveDraft = useCallback(async (silent = false) => {
    if (!selectedMailbox?.publicKeyJwk) return;
    if (!composeTo && !composeSubject && !composeBody) return;
    try {
      const draftEnvelope = await encryptMailPayload(
        {
          subject: composeSubject || "(draft)",
          from: {
            name: selectedMailbox.displayName || selectedMailbox.localPart,
            address: selectedMailbox.address,
            avatarUrl: selectedMailbox.avatarUrl,
          },
          to: composeTo.split(",").map((s) => s.trim()).filter(Boolean).map((address) => ({ address })),
          text: composeBody,
          html: composeBody.replace(/\n/g, "<br/>"),
          attachments: composeAttachments,
          sentAt: new Date().toISOString(),
        },
        selectedMailbox.publicKeyJwk
      );
      const res = await saveDraftMessage({
        mailbox: selectedMailbox.address,
        draftId,
        threadId: composeThreadId,
        inReplyTo: composeInReplyTo,
        hasAttachments: composeAttachments.length > 0,
        draftEnvelope,
      });
      setDraftId(res.draftId);
      if (!silent) setStatusMsg({ type: "ok", text: "Encrypted draft saved." });
    } catch {
      if (!silent) setStatusMsg({ type: "err", text: "Failed to save draft." });
    }
  }, [selectedMailbox, composeTo, composeSubject, composeBody, composeAttachments, draftId, composeThreadId, composeInReplyTo]);

  useEffect(() => {
    if (!composeOpen || !selectedMailbox?.publicKeyJwk) return;
    if (!composeTo && !composeSubject && !composeBody) return;
    const timer = setTimeout(() => {
      void handleSaveDraft(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, [composeOpen, composeTo, composeSubject, composeBody, selectedMailbox, handleSaveDraft]);

  const handleSetupKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMailbox) return;
    if (passphraseInput.length < 10) {
      setStatusMsg({ type: "err", text: "Passphrase must be at least 10 characters." });
      return;
    }
    if (passphraseInput !== passphraseConfirm) {
      setStatusMsg({ type: "err", text: "Passphrases do not match." });
      return;
    }
    setKeyBusy(true);
    setStatusMsg(null);
    try {
      const { publicKeyJwk, encryptedPrivateKey, privateKey } = await generateMailboxKeyPair(passphraseInput);
      await uploadMailboxKeys(selectedMailbox.address, publicKeyJwk, encryptedPrivateKey);
      unlockedKeysRef.current.set(selectedMailbox.address, privateKey);
      setUnlockedAddresses(new Set(unlockedKeysRef.current.keys()));
      setPassphraseInput("");
      setPassphraseConfirm("");
      setStatusMsg({ type: "ok", text: `E2EE keys initialized for ${selectedMailbox.address}.` });
      await loadMailboxes();
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to initialize keys." });
    } finally {
      setKeyBusy(false);
    }
  };

  const handleUnlockKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMailbox?.encryptedPrivateKey) return;
    setKeyBusy(true);
    setStatusMsg(null);
    try {
      const priv = await unlockPrivateKey(selectedMailbox.encryptedPrivateKey, passphraseInput);
      unlockedKeysRef.current.set(selectedMailbox.address, priv);
      setUnlockedAddresses(new Set(unlockedKeysRef.current.keys()));
      setPassphraseInput("");
      setStatusMsg(null);
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Wrong passphrase." });
    } finally {
      setKeyBusy(false);
    }
  };

  const threads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const all = groupIntoThreads(messages);
    return all.filter((t) => {
      if (filterChip === "unread" && t.unreadCount === 0) return false;
      if (filterChip === "starred" && !t.isStarred) return false;
      if (filterChip === "attachments" && !t.hasAttachments) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.snippet.toLowerCase().includes(q) ||
        t.participants.some(
          (p) => p.address.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
        )
      );
    });
  }, [messages, searchQuery, filterChip]);

  const activeThread = useMemo(
    () => threads.find((t) => t.threadId === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const openThread = async (thread: MailThread) => {
    setSelectedThreadId(thread.threadId);
    const unread = thread.messages.filter((m) => !m.isRead);
    if (unread.length > 0) {
      await Promise.all(unread.map((m) => updateMessageFlags(m.id, { isRead: true })));
      setMessages((prev) =>
        prev.map((m) => (m.threadId === thread.threadId ? { ...m, isRead: true } : m))
      );
    }
  };

  const handleAttachmentFiles = async (files: FileList | null) => {
    if (!files) return;
    const added: MailAttachmentInput[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 5 * 1024 * 1024) {
        setStatusMsg({ type: "err", text: `${file.name} exceeds 5 MB limit.` });
        continue;
      }
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
      added.push({
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        size: file.size,
        contentBase64: btoa(bin),
      });
    }
    setComposeAttachments((prev) => [...prev, ...added]);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMailbox) return;
    const to = composeTo.split(",").map((s) => s.trim()).filter(Boolean);
    const cc = composeCc.split(",").map((s) => s.trim()).filter(Boolean);
    const bcc = composeBcc.split(",").map((s) => s.trim()).filter(Boolean);
    if (to.length === 0) {
      setStatusMsg({ type: "err", text: "Enter at least one recipient." });
      return;
    }

    setSending(true);
    setStatusMsg(null);
    try {
      const signatureHtml = selectedMailbox.signature
        ? `<br/><br/><div style="border-top:1px solid #334155;padding-top:10px;display:flex;align-items:center;gap:10px;">${
            selectedMailbox.avatarUrl
              ? `<img src="${selectedMailbox.avatarUrl}" alt="" width="36" height="36" style="border-radius:50%;object-fit:cover;" />`
              : ""
          }<div>${selectedMailbox.signature.replace(/\n/g, "<br/>")}</div></div>`
        : "";
      const htmlBody = `<div style="font-family:sans-serif;line-height:1.5;">${composeBody.replace(/\n/g, "<br/>")}${signatureHtml}</div>`;
      const textBody = selectedMailbox.signature
        ? `${composeBody}\n\n--\n${selectedMailbox.signature}`
        : composeBody;

      let sentEnvelope;
      if (selectedMailbox.publicKeyJwk) {
        sentEnvelope = await encryptMailPayload(
          {
            subject: composeSubject || "(no subject)",
            from: {
              name: selectedMailbox.displayName || selectedMailbox.localPart,
              address: selectedMailbox.address,
              avatarUrl: selectedMailbox.avatarUrl,
            },
            to: to.map((address) => ({ address })),
            cc: cc.map((address) => ({ address })),
            text: textBody,
            html: htmlBody,
            attachments: composeAttachments,
            sentAt: new Date().toISOString(),
          },
          selectedMailbox.publicKeyJwk
        );
      }

      await sendMailboxMessage({
        mailbox: selectedMailbox.address,
        to,
        cc,
        bcc,
        subject: composeSubject || "(no subject)",
        text: textBody,
        html: htmlBody,
        threadId: composeThreadId,
        inReplyTo: composeInReplyTo,
        attachments: composeAttachments,
        sentEnvelope,
      });

      setComposeOpen(false);
      setComposeTo("");
      setComposeCc("");
      setComposeBcc("");
      setComposeSubject("");
      setComposeBody("");
      setComposeAttachments([]);
      setComposeThreadId(undefined);
      setComposeInReplyTo(null);
      setDraftId(undefined);
      setStatusMsg({ type: "ok", text: "Message sent and encrypted copy saved to Sent." });
      if (folder === "sent") loadAndDecryptMessages();
      onUnreadChange?.();
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to send email." });
    } finally {
      setSending(false);
    }
  };

  const openReply = (msg: DecryptedMailMessage, mode: "reply" | "replyAll" | "forward") => {
    setComposeOpen(true);
    if (mode === "forward") {
      setComposeTo("");
      setComposeSubject(`Fwd: ${msg.payload.subject}`);
      setComposeBody(`\n\n---------- Forwarded message ---------\nFrom: ${msg.payload.from.address}\n\n${msg.payload.text}`);
      setComposeThreadId(undefined);
      setComposeInReplyTo(null);
    } else {
      setComposeTo(msg.payload.from.address);
      if (mode === "replyAll" && msg.payload.cc?.length) {
        setShowCcBcc(true);
        setComposeCc(msg.payload.cc.map((c) => c.address).join(", "));
      }
      setComposeSubject(msg.payload.subject.startsWith("Re:") ? msg.payload.subject : `Re: ${msg.payload.subject}`);
      setComposeBody(`\n\nOn ${new Date(msg.receivedAt).toLocaleString()}, ${msg.payload.from.address} wrote:\n> ${msg.payload.text.replace(/\n/g, "\n> ")}`);
      setComposeThreadId(msg.threadId);
      setComposeInReplyTo(msg.messageIdHeader);
    }
  };

  const handleQuickReply = async (thread: MailThread) => {
    if (!selectedMailbox || !quickReplyText.trim()) return;
    const latest = thread.messages[thread.messages.length - 1];
    const replyToAddr =
      latest.payload.from.address.toLowerCase() === selectedMailbox.address.toLowerCase()
        ? (latest.payload.to[0]?.address || "")
        : latest.payload.from.address;
    if (!replyToAddr) return;
    setQuickReplyBusy(true);
    try {
      const subject = thread.subject.startsWith("Re:") ? thread.subject : `Re: ${thread.subject}`;
      const textBody = selectedMailbox.signature
        ? `${quickReplyText}\n\n--\n${selectedMailbox.signature}`
        : quickReplyText;
      const htmlBody = `<div style="font-family:sans-serif;line-height:1.5;">${textBody.replace(/\n/g, "<br/>")}</div>`;
      const sentEnvelope = selectedMailbox.publicKeyJwk
        ? await encryptMailPayload(
            {
              subject,
              from: {
                name: selectedMailbox.displayName || selectedMailbox.localPart,
                address: selectedMailbox.address,
                avatarUrl: selectedMailbox.avatarUrl,
              },
              to: [{ address: replyToAddr }],
              text: textBody,
              html: htmlBody,
              sentAt: new Date().toISOString(),
            },
            selectedMailbox.publicKeyJwk
          )
        : undefined;
      await sendMailboxMessage({
        mailbox: selectedMailbox.address,
        to: [replyToAddr],
        subject,
        text: textBody,
        html: htmlBody,
        threadId: thread.threadId,
        inReplyTo: latest.messageIdHeader,
        sentEnvelope,
      });
      setQuickReplyText("");
      setStatusMsg({ type: "ok", text: `Reply sent to ${replyToAddr}.` });
      loadAndDecryptMessages();
      onUnreadChange?.();
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to send reply." });
    } finally {
      setQuickReplyBusy(false);
    }
  };

  const handleBulkAction = async (patch: { folder?: Exclude<MailboxFolder, "starred">; isRead?: boolean }) => {
    if (selectedMessageIds.size === 0) return;
    await Promise.all(Array.from(selectedMessageIds).map((id) => updateMessageFlags(id, patch)));
    setSelectedMessageIds(new Set());
    loadAndDecryptMessages();
    onUnreadChange?.();
  };

  const handleAvatarUpload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200 * 1024) {
      setStatusMsg({ type: "err", text: "Profile picture must be under 200 KB." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setProfileAvatar(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMailbox) return;
    try {
      await updateMailboxProfile(selectedMailbox.address, {
        displayName: profileName,
        avatarUrl: profileAvatar,
        signature: profileSignature,
      });
      setStatusMsg({ type: "ok", text: "Mailbox profile & avatar updated." });
      loadMailboxes();
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to save profile." });
    }
  };

  const handleEnablePush = async () => {
    if (!selectedMailbox) return;
    try {
      await enableMailboxPushNotifications(selectedMailbox.address, vapidPublicKey);
      setPushEnabled(true);
      setStatusMsg({ type: "ok", text: "Push notifications enabled for this browser." });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to enable push." });
    }
  };

  const handleCreateMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    try {
      const created = await createMailbox({
        localPart: newLocalPart,
        displayName: newDisplayName || newLocalPart,
        ownerEmail: newOwnerEmail || currentEmail,
        forwardTo: newForwardTo.trim(), // empty = private E2EE only
      });
      setNewLocalPart("");
      setNewDisplayName("");
      setNewOwnerEmail("");
      setNewForwardTo("");
      setStatusMsg({ type: "ok", text: `Created ${created.address} for ${created.ownerEmail}.` });
      await loadMailboxes();
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to create mailbox." });
    }
  };

  return (
    <div className={`lpk-mailbox-shell${fullscreen ? " is-fullscreen" : ""}`}>
      <div className="lpk-mailbox-header lpk-mailbox-header--compact">
        {viewMode === "mail" && isUnlocked ? (
          <div className="lpk-mb-top-search">
            <Search size={15} />
            <input
              ref={searchInputRef}
              placeholder="Search mail (press / to focus)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search">
                <X size={14} />
              </button>
            )}
          </div>
        ) : (
          <div className="lpk-mailbox-title">
            <ShieldCheck size={18} style={{ color: "var(--dev-green)" }} />
            <span>{selectedMailbox?.address || "E2EE Webmail"}</span>
          </div>
        )}
        <div className="lpk-mailbox-header-actions">
          {mailboxes.length > 0 && (
            <select
              className="lpk-mailbox-select"
              value={selectedAddress}
              onChange={(e) => {
                setSelectedAddress(e.target.value);
                setSelectedThreadId(null);
              }}
            >
              {mailboxes.map((mb) => (
                <option key={mb.address} value={mb.address}>
                  {mb.address}
                </option>
              ))}
            </select>
          )}
          <button className="lpk-mb-btn" onClick={() => setViewMode("mail")} data-active={viewMode === "mail"}>
            <Mail size={15} /> Inbox
          </button>
          <button className="lpk-mb-btn" onClick={() => setViewMode("settings")} data-active={viewMode === "settings"}>
            <Settings size={15} /> Profile &amp; Push
          </button>
          {isSuperAdmin && (
            <button className="lpk-mb-btn lpk-mb-btn-admin" onClick={() => setViewMode("admin")} data-active={viewMode === "admin"}>
              <UserPlus size={15} /> Admin
            </button>
          )}
          <button
            className="lpk-mb-btn"
            onClick={() => setFullscreen((f) => !f)}
            title={fullscreen ? "Exit Fullscreen" : "Expand Fullscreen"}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className={`lpk-mailbox-banner ${statusMsg.type === "err" ? "is-error" : "is-ok"}`}>
          <span>{statusMsg.text}</span>
          <button onClick={() => setStatusMsg(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      {viewMode === "admin" && isSuperAdmin ? (
        <div className="lpk-mailbox-admin">
          <form className="lpk-mb-card" onSubmit={handleCreateMailbox}>
            <h3>Create Teammate @lorapok.tech Mailbox (Super Admin Only: {currentEmail})</h3>
            <div className="lpk-mb-grid">
              <label>
                <span>Mailbox Username</span>
                <div className="lpk-mb-domain-input">
                  <input
                    required
                    placeholder="e.g. office or alice"
                    value={newLocalPart}
                    onChange={(e) => setNewLocalPart(e.target.value)}
                  />
                  <span>@lorapok.tech</span>
                </div>
              </label>
              <label>
                <span>Display Name</span>
                <input
                  placeholder="e.g. Lorapok Office"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                />
              </label>
              <label>
                <span>Assign to Teammate (Google Email)</span>
                <input
                  type="email"
                  required
                  placeholder="teammate@gmail.com"
                  value={newOwnerEmail}
                  onChange={(e) => setNewOwnerEmail(e.target.value)}
                />
              </label>
              <label>
                <span>Forward to Personal Gmail (Optional — leave empty for private E2EE only)</span>
                <input
                  type="email"
                  placeholder="Empty = no external forwarding"
                  value={newForwardTo}
                  onChange={(e) => setNewForwardTo(e.target.value)}
                />
              </label>
            </div>
            <button type="submit" className="lpk-mb-primary">
              <Plus size={16} /> Provision Mailbox
            </button>
          </form>

          <div className="lpk-mb-card">
            <h3>Provisioned Mailboxes ({mailboxes.length})</h3>
            <div className="lpk-mb-table-wrap">
              <table className="lpk-mb-table">
                <thead>
                  <tr>
                    <th>Address</th>
                    <th>Assigned Teammate</th>
                    <th>Forwarding</th>
                    <th>E2EE Key</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {mailboxes.map((mb) => (
                    <tr key={mb.address}>
                      <td>
                        <div className="lpk-mb-user-cell">
                          <AvatarBadge name={mb.displayName} address={mb.address} avatarUrl={mb.avatarUrl} size={26} />
                          <span>{mb.address}</span>
                        </div>
                      </td>
                      <td>{mb.ownerEmail}</td>
                      <td>{mb.forwardTo ? mb.forwardTo : <em>Empty (Private E2EE)</em>}</td>
                      <td>{mb.publicKeyJwk ? <span className="lpk-pill-ok">Active v{mb.keyVersion}</span> : <span className="lpk-pill-warn">Pending setup</span>}</td>
                      <td>{mb.status}</td>
                      <td className="lpk-mb-actions-cell">
                        <button
                          type="button"
                          className="lpk-mb-btn-sm"
                          onClick={async () => {
                            const nextFwd = window.prompt("Forwarding email (leave empty for none):", mb.forwardTo);
                            if (nextFwd === null) return;
                            await updateMailboxAdmin(mb.address, { forwardTo: nextFwd.trim() });
                            loadMailboxes();
                          }}
                        >
                          Edit Forward
                        </button>
                        <button
                          type="button"
                          className="lpk-mb-btn-sm"
                          onClick={async () => {
                            await updateMailboxAdmin(mb.address, {
                              status: mb.status === "active" ? "suspended" : "active",
                            });
                            loadMailboxes();
                          }}
                        >
                          {mb.status === "active" ? "Suspend" : "Activate"}
                        </button>
                        <button
                          type="button"
                          className="lpk-mb-btn-sm is-danger"
                          onClick={async () => {
                            if (!window.confirm(`Delete ${mb.address} and all encrypted messages?`)) return;
                            await deleteMailboxAdmin(mb.address);
                            loadMailboxes();
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {auditEntries.length > 0 && (
            <div className="lpk-mb-card">
              <h3>Security Audit Log</h3>
              <ul className="lpk-mb-audit-list">
                {auditEntries.slice(0, 15).map((a) => (
                  <li key={a.id}>
                    <strong>{a.action}</strong> — {a.targetMailbox} by {a.actorEmail} ({a.details}) •{" "}
                    <small>{new Date(a.createdAt).toLocaleString()}</small>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : !selectedMailbox ? (
        <div className="lpk-mb-empty">
          <Lock size={36} />
          <h3>No @lorapok.tech mailbox assigned</h3>
          <p>
            {isSuperAdmin
              ? "Open the Super Admin tab above to provision your first @lorapok.tech mailbox."
              : "Ask Super Admin (mdshuvo40@gmail.com) to provision an @lorapok.tech mailbox for your account."}
          </p>
        </div>
      ) : !selectedMailbox.publicKeyJwk || !selectedMailbox.encryptedPrivateKey ? (
        <form className="lpk-mb-key-gate" onSubmit={handleSetupKeys}>
          <KeyRound size={34} />
          <h3>Initialize Zero-Knowledge E2EE Keys for {selectedMailbox.address}</h3>
          <p>
            Your browser generates an ECDH P-256 keypair locally. Your private key is encrypted with your
            passphrase (PBKDF2 600k + AES-256-GCM) and never leaves your device unencrypted.
          </p>
          <input
            type="password"
            required
            minLength={10}
            placeholder="Create E2EE passphrase (min 10 chars)"
            value={passphraseInput}
            onChange={(e) => setPassphraseInput(e.target.value)}
          />
          <input
            type="password"
            required
            minLength={10}
            placeholder="Confirm E2EE passphrase"
            value={passphraseConfirm}
            onChange={(e) => setPassphraseConfirm(e.target.value)}
          />
          <button type="submit" className="lpk-mb-primary" disabled={keyBusy}>
            <Lock size={16} /> {keyBusy ? "Generating Keys..." : "Generate & Lock Keys"}
          </button>
        </form>
      ) : !isUnlocked ? (
        <form className="lpk-mb-key-gate" onSubmit={handleUnlockKeys}>
          <Lock size={34} />
          <h3>Unlock {selectedMailbox.address}</h3>
          <p>Enter your E2EE mailbox passphrase to decrypt your inbox locally in memory.</p>
          <input
            type="password"
            required
            placeholder="Enter mailbox passphrase"
            value={passphraseInput}
            onChange={(e) => setPassphraseInput(e.target.value)}
          />
          <button type="submit" className="lpk-mb-primary" disabled={keyBusy}>
            <Unlock size={16} /> {keyBusy ? "Decrypting Key..." : "Unlock Mailbox"}
          </button>
        </form>
      ) : viewMode === "settings" ? (
        <div className="lpk-mailbox-admin">
          <form className="lpk-mb-card" onSubmit={handleSaveProfile}>
            <h3>Profile Picture, Display Name & Email Signature</h3>
            <div className="lpk-mb-profile-row">
              <AvatarBadge
                name={profileName || selectedMailbox.localPart}
                address={selectedMailbox.address}
                avatarUrl={profileAvatar}
                size={64}
              />
              <div>
                <label className="lpk-mb-btn">
                  <Camera size={15} /> Upload Profile Picture
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                  />
                </label>
                <small style={{ display: "block", marginTop: 6, opacity: 0.75 }}>
                  PNG/JPG/WebP under 200 KB. Shown in internal threads and email signatures.
                </small>
              </div>
            </div>
            <div className="lpk-mb-grid" style={{ marginTop: 14 }}>
              <label>
                <span>Display Name</span>
                <input value={profileName} onChange={(e) => setProfileName(e.target.value)} />
              </label>
              <label>
                <span>Avatar Image URL (optional)</span>
                <input
                  placeholder="https://... or uploaded image"
                  value={profileAvatar}
                  onChange={(e) => setProfileAvatar(e.target.value)}
                />
              </label>
            </div>
            <label style={{ display: "block", marginTop: 12 }}>
              <span>Email Signature</span>
              <textarea
                rows={4}
                value={profileSignature}
                onChange={(e) => setProfileSignature(e.target.value)}
                placeholder="Best regards,&#10;Maizied — Lorapok Labs"
              />
            </label>
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button type="submit" className="lpk-mb-primary">Save Profile</button>
              <button type="button" className="lpk-mb-btn" onClick={handleEnablePush}>
                <Bell size={15} /> {pushEnabled ? "Push Notifications Active" : "Enable Push Notifications"}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="lpk-mailbox-workspace">
          <aside className="lpk-mailbox-sidebar">
            <button
              className="lpk-mb-compose-btn"
              onClick={() => {
                setComposeThreadId(undefined);
                setComposeInReplyTo(null);
                setComposeTo("");
                setComposeSubject("");
                setComposeBody("");
                setComposeAttachments([]);
                setComposeOpen(true);
              }}
            >
              <Plus size={16} /> Compose
            </button>
            <div className="lpk-mb-folder-list">
              {FOLDERS.map((f) => (
                <button
                  key={f.id}
                  className={`lpk-mb-folder ${folder === f.id ? "is-active" : ""}`}
                  onClick={() => {
                    setFolder(f.id);
                    setSelectedThreadId(null);
                  }}
                >
                  {f.icon}
                  <span>{f.label}</span>
                </button>
              ))}
            </div>
            <div className="lpk-mb-e2ee-badge">
              <ShieldCheck size={14} />
              <span>E2EE Unlocked</span>
            </div>
          </aside>

          <section className="lpk-mailbox-list-pane">
            <div className="lpk-mb-toolbar">
              <div className="lpk-mb-search">
                <Search size={15} />
                <input
                  placeholder="Search encrypted mail..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <button className="lpk-mb-btn-sm" onClick={loadAndDecryptMessages} title="Refresh">
                <RefreshCw size={14} />
              </button>
            </div>
            <div className="lpk-mb-chips">
              {(["all", "unread", "starred", "attachments"] as const).map((c) => (
                <button
                  key={c}
                  className={`lpk-mb-chip ${filterChip === c ? "is-active" : ""}`}
                  onClick={() => setFilterChip(c)}
                >
                  {c}
                </button>
              ))}
              {selectedMessageIds.size > 0 && (
                <>
                  <button className="lpk-mb-chip" onClick={() => handleBulkAction({ isRead: true })}>
                    <MailOpen size={12} /> Read
                  </button>
                  <button className="lpk-mb-chip" onClick={() => handleBulkAction({ folder: "archive" })}>
                    <Archive size={12} /> Archive
                  </button>
                  <button className="lpk-mb-chip" onClick={() => handleBulkAction({ folder: "trash" })}>
                    <Trash2 size={12} /> Trash
                  </button>
                </>
              )}
            </div>

            {isLoading ? (
              <div className="lpk-mb-list-empty">Decrypting messages...</div>
            ) : threads.length === 0 ? (
              <div className="lpk-mb-list-empty">No messages in {folder}.</div>
            ) : (
              <div className="lpk-mb-threads">
                {threads.map((t) => {
                  const latest = t.messages[t.messages.length - 1];
                  const checked = selectedMessageIds.has(latest.id);
                  return (
                    <div
                      key={t.threadId}
                      className={`lpk-mb-thread-row ${t.unreadCount > 0 ? "is-unread" : ""} ${
                        selectedThreadId === t.threadId ? "is-selected" : ""
                      }`}
                      onClick={() => openThread(t)}
                    >
                      <button
                        type="button"
                        className="lpk-mb-icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedMessageIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(latest.id)) next.delete(latest.id);
                            else next.add(latest.id);
                            return next;
                          });
                        }}
                      >
                        {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                      </button>
                      <button
                        type="button"
                        className="lpk-mb-icon-btn"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await updateMessageFlags(latest.id, { isStarred: !t.isStarred });
                          loadAndDecryptMessages();
                        }}
                      >
                        <Star size={15} fill={t.isStarred ? "#facc15" : "none"} color={t.isStarred ? "#facc15" : "currentColor"} />
                      </button>
                      <AvatarBadge
                        name={latest.payload.from.name}
                        address={latest.payload.from.address}
                        avatarUrl={latest.payload.from.avatarUrl || latest.senderAvatarUrl}
                        size={30}
                      />
                      <div className="lpk-mb-thread-meta">
                        <div className="lpk-mb-thread-top">
                          <strong>{latest.payload.from.name || latest.payload.from.address}</strong>
                          <span>{new Date(t.latestAt).toLocaleDateString()}</span>
                        </div>
                        <div className="lpk-mb-thread-subj">
                          {t.subject} {t.messages.length > 1 && <small>({t.messages.length})</small>}
                        </div>
                        <div className="lpk-mb-thread-snip">{t.snippet}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lpk-mailbox-reader-pane">
            {!activeThread ? (
              <div className="lpk-mb-list-empty">Select a conversation to read</div>
            ) : (
              <div className="lpk-mb-reader">
                <div className="lpk-mb-reader-head">
                  <h3>{activeThread.subject}</h3>
                  <div className="lpk-mb-reader-actions">
                    <button
                      className="lpk-mb-btn-sm"
                      onClick={() => setReaderMode((m) => (m === "html" ? "text" : "html"))}
                    >
                      {readerMode === "html" ? "Plain Text" : "Rich HTML"}
                    </button>
                    <button
                      className="lpk-mb-btn-sm"
                      onClick={async () => {
                        await Promise.all(
                          activeThread.messages.map((m) => updateMessageFlags(m.id, { folder: "archive" }))
                        );
                        setSelectedThreadId(null);
                        loadAndDecryptMessages();
                        onUnreadChange?.();
                      }}
                    >
                      <Archive size={14} /> Archive
                    </button>
                    <button
                      className="lpk-mb-btn-sm"
                      onClick={async () => {
                        await Promise.all(
                          activeThread.messages.map((m) => updateMessageFlags(m.id, { folder: "spam" }))
                        );
                        setSelectedThreadId(null);
                        loadAndDecryptMessages();
                        onUnreadChange?.();
                      }}
                    >
                      <Tag size={14} /> Spam
                    </button>
                    <button
                      className="lpk-mb-btn-sm is-danger"
                      onClick={async () => {
                        if (folder === "trash" || folder === "drafts") {
                          await Promise.all(activeThread.messages.map((m) => deleteMessagePermanently(m.id)));
                        } else {
                          await Promise.all(
                            activeThread.messages.map((m) => updateMessageFlags(m.id, { folder: "trash" }))
                          );
                        }
                        setSelectedThreadId(null);
                        loadAndDecryptMessages();
                        onUnreadChange?.();
                      }}
                    >
                      <Trash2 size={14} /> {folder === "trash" || folder === "drafts" ? "Delete Forever" : "Trash"}
                    </button>
                  </div>
                </div>

                {activeThread.messages.map((msg) => (
                  <article key={msg.id} className="lpk-mb-msg-card">
                    <div className="lpk-mb-msg-header">
                      <div className="lpk-mb-user-cell">
                        <AvatarBadge
                          name={msg.payload.from.name}
                          address={msg.payload.from.address}
                          avatarUrl={msg.payload.from.avatarUrl || msg.senderAvatarUrl}
                          size={36}
                        />
                        <div>
                          <strong>{msg.payload.from.name || msg.payload.from.address}</strong>
                          <div className="lpk-mb-msg-sub">
                            &lt;{msg.payload.from.address}&gt; • {new Date(msg.receivedAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <div className="lpk-mb-msg-tools">
                        <span className="lpk-pill-ok"><Lock size={11} /> {msg.e2eeMode}</span>
                        <button className="lpk-mb-btn-sm" onClick={() => openReply(msg, "reply")}>
                          <Reply size={14} /> Reply
                        </button>
                        <button className="lpk-mb-btn-sm" onClick={() => openReply(msg, "replyAll")}>
                          <ReplyAll size={14} /> All
                        </button>
                        <button className="lpk-mb-btn-sm" onClick={() => openReply(msg, "forward")}>
                          <Forward size={14} /> Forward
                        </button>
                      </div>
                    </div>

                    {readerMode === "html" && msg.payload.html ? (
                      <iframe
                        title={`Email ${msg.id}`}
                        className="lpk-mb-html-frame"
                        sandbox=""
                        srcDoc={sanitizeEmailHtml(msg.payload.html)}
                      />
                    ) : (
                      <pre className="lpk-mb-plain-body">{msg.payload.text || msg.payload.html.replace(/<[^>]+>/g, " ")}</pre>
                    )}

                    {(msg.payload.attachments?.length ?? 0) > 0 && (
                      <div className="lpk-mb-attachments">
                        {msg.payload.attachments!.map((att, idx) => (
                          <a
                            key={`${att.filename}-${idx}`}
                            href={`data:${att.contentType};base64,${att.contentBase64}`}
                            download={att.filename}
                            className="lpk-mb-att-pill"
                          >
                            <Download size={13} /> {att.filename} ({Math.ceil(att.size / 1024)} KB)
                          </a>
                        ))}
                      </div>
                    )}
                  </article>
                ))}

                <div className="lpk-mb-quick-reply">
                  <textarea
                    rows={3}
                    placeholder="Write a quick reply..."
                    value={quickReplyText}
                    onChange={(e) => setQuickReplyText(e.target.value)}
                  />
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="lpk-mb-primary"
                      disabled={quickReplyBusy || !quickReplyText.trim()}
                      onClick={() => void handleQuickReply(activeThread)}
                    >
                      <Send size={14} /> {quickReplyBusy ? "Sending..." : "Quick Reply"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {composeOpen && selectedMailbox && (
        <div className="lpk-mb-modal-backdrop">
          <form className="lpk-mb-compose-modal" onSubmit={handleSend}>
            <div className="lpk-mb-compose-head">
              <strong>New Encrypted Message ({selectedMailbox.address})</strong>
              <button type="button" onClick={() => setComposeOpen(false)}><X size={16} /></button>
            </div>
            <div className="lpk-mb-compose-fields">
              <div className="lpk-mb-field-row">
                <input
                  required
                  placeholder="To (comma-separated emails)"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                />
                <button type="button" className="lpk-mb-btn-sm" onClick={() => setShowCcBcc((v) => !v)}>
                  CC/BCC
                </button>
              </div>
              {showCcBcc && (
                <>
                  <input
                    placeholder="CC"
                    value={composeCc}
                    onChange={(e) => setComposeCc(e.target.value)}
                  />
                  <input
                    placeholder="BCC"
                    value={composeBcc}
                    onChange={(e) => setComposeBcc(e.target.value)}
                  />
                </>
              )}
              <input
                placeholder="Subject"
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
              />
              <textarea
                rows={10}
                placeholder="Write your message..."
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
              />
              {composeAttachments.length > 0 && (
                <div className="lpk-mb-attachments">
                  {composeAttachments.map((a, i) => (
                    <span key={i} className="lpk-mb-att-pill">
                      {a.filename}{" "}
                      <button
                        type="button"
                        onClick={() => setComposeAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="lpk-mb-compose-foot">
              <div style={{ display: "flex", gap: 8 }}>
                <label className="lpk-mb-btn-sm">
                  <Paperclip size={14} /> Attach
                  <input type="file" multiple hidden onChange={(e) => handleAttachmentFiles(e.target.files)} />
                </label>
                <button type="button" className="lpk-mb-btn-sm" onClick={() => void handleSaveDraft(false)}>
                  <FileText size={14} /> Save Draft
                </button>
              </div>
              <button type="submit" className="lpk-mb-primary" disabled={sending}>
                <Send size={15} /> {sending ? "Sending..." : "Send"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
