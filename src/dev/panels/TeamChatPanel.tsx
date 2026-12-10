import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellOff,
  Check,
  CheckCheck,
  Code2,
  Hash,
  Image as ImageIcon,
  Info,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  limitToLast,
  onSnapshot,
  or,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from "../../lib/hostFirestore";
import { db } from "../../lib/firebase";
import { useDevAuth } from "../DevAuth";

interface PresenceUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  state: "online" | "away" | "offline";
  lastSeenMs: number;
}

interface ChatRoom {
  id: string;
  type: "channel" | "dm";
  name: string;
  memberUids: string[];
  memberProfiles?: Record<string, { name: string; email: string; photoURL?: string }>;
  lastMessageText: string;
  lastMessageSender: string;
  lastMessageAtMs: number;
  unreadBy?: Record<string, number>;
  typingBy?: Record<string, { name: string; atMs: number }>;
  mutedBy?: string[];
}

interface ChatAttachment {
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

interface ChatMsg {
  id: string;
  senderUid: string;
  senderName: string;
  senderEmail: string;
  senderPhoto: string;
  text: string;
  kind: "text" | "code" | "meeting";
  attachment?: ChatAttachment | null;
  replyTo?: { id: string; senderName: string; text: string } | null;
  reactions?: Record<string, string[]>;
  readBy?: string[];
  pinned?: boolean;
  edited?: boolean;
  createdAtMs: number;
}

const QUICK_EMOJIS = ["👍", "❤️", "🔥", "😂", "🚀", "👀"];

function formatClock(ms: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatDayLabel(ms: number) {
  const d = new Date(ms);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const yest = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function Avatar({
  name,
  photoURL,
  size = 38,
  online,
  halo = false,
}: {
  name: string;
  photoURL?: string;
  size?: number;
  online?: boolean;
  halo?: boolean;
}) {
  return (
    <div className={`lpk-chat-avatar-wrap${halo ? " has-halo" : ""}`} style={{ width: size, height: size }}>
      {photoURL ? (
        <img src={photoURL} alt={name} className="lpk-chat-avatar" style={{ width: size, height: size }} />
      ) : (
        <div className="lpk-chat-avatar lpk-chat-avatar-fallback" style={{ width: size, height: size }}>
          {(name || "?").trim().charAt(0).toUpperCase()}
        </div>
      )}
      {online !== undefined && <span className={`lpk-chat-presence-dot ${online ? "is-online" : ""}`} />}
    </div>
  );
}

export const TeamChatPanel: React.FC<{ onUnreadChange?: (count: number) => void }> = ({ onUnreadChange }) => {
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { user, accessProfile } = useDevAuth();
  const myUid = user?.uid || "";
  const myName = accessProfile?.displayName || user?.displayName || user?.email?.split("@")[0] || "Member";
  const myEmail = user?.email || "";
  const myPhoto = user?.photoURL || "";

  const [presenceMap, setPresenceMap] = useState<Map<string, PresenceUser>>(new Map());
  const [directoryUsers, setDirectoryUsers] = useState<PresenceUser[]>([]);
  const [dmSearch, setDmSearch] = useState("");
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string>("general");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [roomSearch, setRoomSearch] = useState("");
  const [roomFilter, setRoomFilter] = useState<"all" | "unread" | "dm" | "channel">("all");
  const [inChatSearch, setInChatSearch] = useState("");
  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [showInfoDrawer, setShowInfoDrawer] = useState(() => window.innerWidth >= 1220);

  const [draftText, setDraftText] = useState("");
  const [composerKind, setComposerKind] = useState<"text" | "code">("text");
  const [replyTarget, setReplyTarget] = useState<ChatMsg | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMsg | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<ChatAttachment | null>(null);
  const [showEmojiBar, setShowEmojiBar] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const [newChatModal, setNewChatModal] = useState<"dm" | "channel" | null>(null);
  const [newChannelName, setNewChannelName] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Publish & maintain own live presence
  useEffect(() => {
    if (!myUid) return;
    const updatePresence = (state: "online" | "away" | "offline") => {
      setDoc(
        doc(db, "chat_presence", myUid),
        {
          uid: myUid,
          displayName: myName,
          email: myEmail,
          photoURL: myPhoto,
          state,
          lastSeenMs: Date.now(),
        },
        { merge: true }
      ).catch(() => {});
    };
    updatePresence("online");
    const hb = setInterval(() => updatePresence(document.hidden ? "away" : "online"), 25_000);
    const onVis = () => updatePresence(document.hidden ? "away" : "online");
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(hb);
      document.removeEventListener("visibilitychange", onVis);
      updatePresence("offline");
    };
  }, [myUid, myName, myEmail, myPhoto]);

  // Subscribe to teammate presence directory & full active Office directory
  useEffect(() => {
    if (!myUid) return;
    const unsubPresence = onSnapshot(collection(db, "chat_presence"), (snap) => {
      const next = new Map<string, PresenceUser>();
      snap.docs.forEach((d) => {
        next.set(d.id, d.data() as PresenceUser);
      });
      setPresenceMap(next);
    }, () => {});

    const isMainAdmin = myEmail.toLowerCase() === "mdshuvo40@gmail.com";
    const usersQuery = isMainAdmin
      ? collection(db, "users")
      : query(collection(db, "users"), where("email", "!=", "mdshuvo40@gmail.com"));

    const unsubUsers = onSnapshot(usersQuery, (snap) => {
      const list: PresenceUser[] = [];
      snap.docs.forEach((d) => {
        const data = d.data();
        const email = String(data.email || "").toLowerCase();
        if (data.status !== "active") return;
        if (!isMainAdmin && (email === "mdshuvo40@gmail.com" || data.role === "super-admin")) return;
        list.push({
          uid: d.id,
          displayName: String(data.displayName || email.split("@")[0] || "Teammate"),
          email: String(data.email || ""),
          photoURL: String(data.photoURL || ""),
          state: "offline",
          lastSeenMs: 0,
        });
      });
      setDirectoryUsers(list);
    }, () => {});

    return () => {
      unsubPresence();
      unsubUsers();
    };
  }, [myUid, myEmail]);

  // Subscribe to rooms & ensure #general exists
  useEffect(() => {
    if (!myUid) return;
    const visibleRooms = query(collection(db, "chat_rooms"), or(
      where("type", "==", "channel"),
      where("memberUids", "array-contains", myUid),
    ));
    return onSnapshot(visibleRooms, (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatRoom, "id">) }))
        .filter((r) => r.type === "channel" || (r.memberUids || []).includes(myUid))
        .sort((a, b) => (b.lastMessageAtMs || 0) - (a.lastMessageAtMs || 0));

      if (!snap.docs.some((d) => d.id === "general")) {
        setDoc(
          doc(db, "chat_rooms", "general"),
          {
            type: "channel",
            name: "general",
            memberUids: [myUid],
            lastMessageText: "Welcome to Lorapok Labs Office Chat.",
            lastMessageSender: "System",
            lastMessageAtMs: Date.now(),
            unreadBy: {},
            typingBy: {},
          },
          { merge: true }
        ).catch(() => {});
      }

      setRooms(list);
      const totalUnread = list.reduce((sum, r) => sum + (r.unreadBy?.[myUid] || 0), 0);
      onUnreadChange?.(totalUnread);
    });
  }, [myUid, onUnreadChange]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) || rooms[0] || null,
    [rooms, activeRoomId]
  );
  const roomId = activeRoom?.id;
  const myUnreadCount = activeRoom?.unreadBy?.[myUid] || 0;

  // Subscribe to messages in active room & clear unread counter
  useEffect(() => {
    if (!myUid || !roomId) return;
    if (myUnreadCount > 0) {
      updateDoc(doc(db, "chat_rooms", roomId), {
        [`unreadBy.${myUid}`]: 0,
      }).catch(() => {});
    }
  }, [myUid, roomId, myUnreadCount]);

  useEffect(() => {
    if (!myUid || !roomId) return;
    const q = query(
      collection(db, `chat_rooms/${roomId}/messages`),
      orderBy("createdAtMs", "asc"),
      limitToLast(150)
    );
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMsg, "id">) }));
      setMessages(list);
      list
        .filter((m) => m.senderUid !== myUid && !(m.readBy || []).includes(myUid))
        .slice(-10)
        .forEach((m) => {
          updateDoc(doc(db, `chat_rooms/${roomId}/messages`, m.id), {
            readBy: arrayUnion(myUid),
          }).catch(() => {});
        });
    });
  }, [myUid, roomId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeRoom?.id]);

  const getRoomDisplay = useCallback(
    (room: ChatRoom) => {
      if (room.type === "channel") {
        return {
          title: `# ${room.name}`,
          subtitle: "Team Channel",
          photoURL: "",
          online: undefined as boolean | undefined,
        };
      }
      const otherUid = (room.memberUids || []).find((id) => id !== myUid) || myUid;
      const pres = presenceMap.get(otherUid);
      const prof = room.memberProfiles?.[otherUid];
      const online = pres ? pres.state === "online" && clockMs - pres.lastSeenMs < 90_000 : false;
      return {
        title: pres?.displayName || prof?.name || prof?.email || "Direct Message",
        subtitle: pres?.email || prof?.email || "Teammate",
        photoURL: pres?.photoURL || prof?.photoURL || "",
        online,
      };
    },
    [myUid, presenceMap, clockMs]
  );

  const broadcastTyping = () => {
    if (!myUid || !activeRoom) return;
    updateDoc(doc(db, "chat_rooms", activeRoom.id), {
      [`typingBy.${myUid}`]: { name: myName, atMs: Date.now() },
    }).catch(() => {});
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!myUid || !activeRoom) return;
    const text = draftText.trim();
    if (!text && !pendingAttachment) return;

    if (editingMsg) {
      await updateDoc(doc(db, `chat_rooms/${activeRoom.id}/messages`, editingMsg.id), {
        text,
        edited: true,
      });
      setEditingMsg(null);
      setDraftText("");
      return;
    }

    const now = Date.now();
    await addDoc(collection(db, `chat_rooms/${activeRoom.id}/messages`), {
      senderUid: myUid,
      senderName: myName,
      senderEmail: myEmail,
      senderPhoto: myPhoto,
      text,
      kind: composerKind,
      attachment: pendingAttachment || null,
      replyTo: replyTarget
        ? { id: replyTarget.id, senderName: replyTarget.senderName, text: replyTarget.text.slice(0, 120) }
        : null,
      reactions: {},
      readBy: [myUid],
      pinned: false,
      createdAtMs: now,
    });

    const unreadUpdates: Record<string, unknown> = {
      lastMessageText: text || `[Attachment: ${pendingAttachment?.name}]`,
      lastMessageSender: myName,
      lastMessageAtMs: now,
      [`typingBy.${myUid}`]: { name: myName, atMs: 0 },
    };
    (activeRoom.memberUids || [])
      .filter((uid) => uid !== myUid)
      .forEach((uid) => {
        unreadUpdates[`unreadBy.${uid}`] = (activeRoom.unreadBy?.[uid] || 0) + 1;
      });
    await updateDoc(doc(db, "chat_rooms", activeRoom.id), unreadUpdates).catch(() => {});

    setDraftText("");
    setComposerKind("text");
    setReplyTarget(null);
    setPendingAttachment(null);
  };

  const handleToggleReaction = async (msg: ChatMsg, emoji: string) => {
    if (!myUid || !activeRoom) return;
    const existing = msg.reactions?.[emoji] || [];
    const next = existing.includes(myUid) ? existing.filter((id) => id !== myUid) : [...existing, myUid];
    await updateDoc(doc(db, `chat_rooms/${activeRoom.id}/messages`, msg.id), {
      [`reactions.${emoji}`]: next,
    });
  };

  const handleTogglePin = async (msg: ChatMsg) => {
    if (!myUid || !activeRoom) return;
    await updateDoc(doc(db, `chat_rooms/${activeRoom.id}/messages`, msg.id), {
      pinned: !msg.pinned,
    }).catch(() => {});
  };

  const handleToggleMute = async () => {
    if (!myUid || !activeRoom) return;
    const muted = activeRoom.mutedBy || [];
    const next = muted.includes(myUid) ? muted.filter((u) => u !== myUid) : [...muted, myUid];
    await updateDoc(doc(db, "chat_rooms", activeRoom.id), { mutedBy: next }).catch(() => {});
  };

  const handleStartDm = async (target: PresenceUser) => {
    if (!myUid) return;
    const pair = [myUid, target.uid].sort();
    const roomId = `dm_${pair[0]}_${pair[1]}`;
    await setDoc(
      doc(db, "chat_rooms", roomId),
      {
        type: "dm",
        name: target.displayName || target.email,
        memberUids: pair,
        memberProfiles: {
          [myUid]: { name: myName, email: myEmail, photoURL: myPhoto },
          [target.uid]: { name: target.displayName, email: target.email, photoURL: target.photoURL },
        },
        lastMessageAtMs: clockMs,
      },
      { merge: true }
    );
    setActiveRoomId(roomId);
    setNewChatModal(null);
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myUid || !newChannelName.trim()) return;
    const slug = newChannelName.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    if (!slug) return;
    await setDoc(doc(db, "chat_rooms", slug), {
      type: "channel",
      name: slug,
      memberUids: [myUid],
      lastMessageText: `Channel #${slug} created by ${myName}`,
      lastMessageSender: myName,
      lastMessageAtMs: Date.now(),
      unreadBy: {},
      typingBy: {},
    });
    setActiveRoomId(slug);
    setNewChannelName("");
    setNewChatModal(null);
  };

  const handleStartMeetingCall = async (audioOnly = false) => {
    if (!myUid || !activeRoom) return;
    const parasitoHost = (() => {
      try { return localStorage.getItem("lpk_parasito_domain") || "meet.jit.si"; } catch { return "meet.jit.si"; }
    })();
    const meetingUrl = `https://${parasitoHost}/parasito-${activeRoom.id}-${Date.now().toString(36)}${audioOnly ? "#config.startWithVideoMuted=true" : ""}`;
    await addDoc(collection(db, `chat_rooms/${activeRoom.id}/messages`), {
      senderUid: myUid,
      senderName: myName,
      senderEmail: myEmail,
      senderPhoto: myPhoto,
      text: meetingUrl,
      kind: "meeting",
      readBy: [myUid],
      createdAtMs: Date.now(),
    });
    window.open(meetingUrl, "_blank", "noopener,noreferrer");
  };

  const handleAttachmentPick = (file: File | undefined) => {
    if (!file || file.size > 400 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingAttachment({ name: file.name, type: file.type, size: file.size, dataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    return rooms.filter((r) => {
      const unread = r.unreadBy?.[myUid] || 0;
      if (roomFilter === "unread" && unread === 0) return false;
      if ((roomFilter === "dm" || roomFilter === "channel") && r.type !== roomFilter) return false;
      if (!q) return true;
      const disp = getRoomDisplay(r);
      return disp.title.toLowerCase().includes(q) || (r.lastMessageText || "").toLowerCase().includes(q);
    });
  }, [rooms, roomFilter, roomSearch, myUid, getRoomDisplay]);

  const visibleMessages = useMemo(() => {
    const q = inChatSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => m.text.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q));
  }, [messages, inChatSearch]);

  const sharedMedia = useMemo(
    () => messages.filter((m) => m.attachment?.type.startsWith("image/")).slice(-6).reverse(),
    [messages]
  );

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.pinned).slice(-4).reverse(),
    [messages]
  );

  const activeTypers = useMemo(() => {
    if (!activeRoom?.typingBy) return [];
    const cutoff = clockMs - 6000;
    return Object.entries(activeRoom.typingBy)
      .filter(([uid, info]) => uid !== myUid && info.atMs > cutoff)
      .map(([, info]) => info.name);
  }, [activeRoom, myUid, clockMs]);

  const activeDisp = activeRoom ? getRoomDisplay(activeRoom) : null;
  const teammates = useMemo(() => {
    const isMainAdmin = myEmail.toLowerCase() === "mdshuvo40@gmail.com";
    const merged = new Map<string, PresenceUser>();
    directoryUsers.forEach((u) => {
      if (u.uid !== myUid) merged.set(u.uid, u);
    });
    presenceMap.forEach((p, uid) => {
      if (uid === myUid) return;
      if (!isMainAdmin && p.email?.toLowerCase() === "mdshuvo40@gmail.com") return;
      const base = merged.get(uid);
      merged.set(uid, base ? { ...base, ...p } : p);
    });
    return Array.from(merged.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [directoryUsers, presenceMap, myUid, myEmail]);

  const filteredDmTeammates = useMemo(() => {
    const q = dmSearch.trim().toLowerCase();
    if (!q) return teammates;
    return teammates.filter((t) => `${t.displayName} ${t.email}`.toLowerCase().includes(q));
  }, [teammates, dmSearch]);
  const isMuted = Boolean(activeRoom?.mutedBy?.includes(myUid));

  return (
    <div className={`lpk-chat-shell${showInfoDrawer ? " has-drawer" : ""}`}>
      {/* Left Conversation Rail */}
      <aside className="lpk-chat-sidebar">
        <div className="lpk-chat-side-head">
          <div>
            <h3>Office Chat</h3>
            <span>{teammates.filter((t) => t.state === "online" && clockMs - t.lastSeenMs < 90_000).length + 1} online</span>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="lpk-chat-pill-action" onClick={() => setNewChatModal("dm")} title="New Direct Message">
              <MessageSquarePlus size={14} /> DM
            </button>
            <button type="button" className="lpk-chat-pill-action" onClick={() => setNewChatModal("channel")} title="New Channel">
              <Hash size={14} /> Group
            </button>
          </div>
        </div>

        <div className="lpk-chat-search-pill">
          <Search size={14} />
          <input placeholder="Search teammates or threads..." value={roomSearch} onChange={(e) => setRoomSearch(e.target.value)} />
        </div>

        <div className="lpk-chat-tabs">
          {(["all", "unread", "dm", "channel"] as const).map((f) => (
            <button key={f} className={`lpk-chat-tab ${roomFilter === f ? "is-active" : ""}`} onClick={() => setRoomFilter(f)}>
              {f === "dm" ? "DMs" : f === "channel" ? "Channels" : f === "unread" ? "Unread" : "All"}
            </button>
          ))}
        </div>

        <div className="lpk-chat-room-list">
          {filteredRooms.map((r) => {
            const disp = getRoomDisplay(r);
            const unread = r.unreadBy?.[myUid] || 0;
            const roomTyping = Object.entries(r.typingBy || {}).some(
              ([uid, info]) => uid !== myUid && info.atMs > clockMs - 6000
            );
            return (
              <button
                key={r.id}
                type="button"
                className={`lpk-chat-room-item ${activeRoom?.id === r.id ? "is-active" : ""}`}
                onClick={() => setActiveRoomId(r.id)}
              >
                {r.type === "channel" ? (
                  <div className="lpk-chat-channel-icon"><Hash size={17} /></div>
                ) : (
                  <Avatar name={disp.title} photoURL={disp.photoURL} size={40} online={disp.online} halo={activeRoom?.id === r.id} />
                )}
                <div className="lpk-chat-room-meta">
                  <div className="lpk-chat-room-top">
                    <strong>{disp.title}</strong>
                    <span>{formatClock(r.lastMessageAtMs)}</span>
                  </div>
                  <div className="lpk-chat-room-sub">
                    {roomTyping ? (
                      <span className="lpk-chat-typing-label">typing...</span>
                    ) : (
                      <span>{r.lastMessageText || "No messages yet"}</span>
                    )}
                    {unread > 0 && <span className="lpk-chat-unread-pill">{unread}</span>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Center Chat Canvas */}
      <section className="lpk-chat-main">
        {activeRoom && activeDisp ? (
          <>
            <header className="lpk-chat-header">
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {activeRoom.type === "channel" ? (
                  <div className="lpk-chat-channel-icon"><Hash size={19} /></div>
                ) : (
                  <Avatar name={activeDisp.title} photoURL={activeDisp.photoURL} size={42} online={activeDisp.online} halo />
                )}
                <div>
                  <strong style={{ fontSize: "0.98rem" }}>{activeDisp.title}</strong>
                  <div className="lpk-chat-status-line">
                    {activeTypers.length > 0
                      ? `${activeTypers.join(", ")} typing...`
                      : activeRoom.type === "dm"
                        ? `${activeDisp.online ? "Online" : "Offline"} • ${activeDisp.subtitle}`
                        : `${teammates.length + 1} team members`}
                  </div>
                </div>
              </div>
              <div className="lpk-chat-header-tools">
                {showInChatSearch && (
                  <input
                    className="lpk-chat-inline-search"
                    placeholder="Find in thread..."
                    value={inChatSearch}
                    onChange={(e) => setInChatSearch(e.target.value)}
                    autoFocus
                  />
                )}
                <button type="button" className="lpk-chat-circle-btn" onClick={() => setShowInChatSearch((v) => !v)} title="Search in thread">
                  <Search size={16} />
                </button>
                <button type="button" className="lpk-chat-circle-btn" onClick={() => void handleStartMeetingCall(true)} title="Audio Call">
                  <Phone size={16} />
                </button>
                <button type="button" className="lpk-chat-circle-btn" onClick={() => void handleStartMeetingCall(false)} title="Video Call">
                  <Video size={16} />
                </button>
                <button
                  type="button"
                  className={`lpk-chat-circle-btn ${showInfoDrawer ? "is-active" : ""}`}
                  onClick={() => setShowInfoDrawer((v) => !v)}
                  title="Thread Info"
                >
                  <Info size={16} />
                </button>
              </div>
            </header>

            <div className="lpk-chat-messages">
              {visibleMessages.map((msg, idx) => {
                const mine = msg.senderUid === myUid;
                const prev = visibleMessages[idx - 1];
                const showDay = !prev || formatDayLabel(prev.createdAtMs) !== formatDayLabel(msg.createdAtMs);
                const sameSenderAsPrev = Boolean(prev && !showDay && prev.senderUid === msg.senderUid);
                const seenCount = (msg.readBy || []).filter((id) => id !== myUid).length;

                return (
                  <React.Fragment key={msg.id}>
                    {showDay && <div className="lpk-chat-day-divider"><span>{formatDayLabel(msg.createdAtMs)}</span></div>}
                    <div className={`lpk-chat-bubble-row ${mine ? "is-mine" : ""} ${sameSenderAsPrev ? "is-grouped" : ""}`}>
                      {!mine && (
                        sameSenderAsPrev ? <div style={{ width: 32, flexShrink: 0 }} /> : <Avatar name={msg.senderName} photoURL={msg.senderPhoto} size={32} />
                      )}
                      <div className={`lpk-chat-bubble ${mine ? "is-mine" : ""}`}>
                        {!mine && !sameSenderAsPrev && (
                          <div className="lpk-chat-sender">
                            {msg.senderName} {msg.replyTo && <span style={{ color: "var(--dev-muted2)", fontWeight: 400 }}>replied</span>}
                          </div>
                        )}
                        {msg.replyTo && (
                          <div className="lpk-chat-reply-quote">
                            <strong>{msg.replyTo.senderName}</strong>
                            <span>{msg.replyTo.text}</span>
                          </div>
                        )}
                        {msg.kind === "meeting" ? (
                          <a href={msg.text} target="_blank" rel="noreferrer" className="lpk-chat-meeting-card">
                            <Video size={16} /> Join Lorapok Call
                          </a>
                        ) : msg.kind === "code" ? (
                          <pre className="lpk-chat-code-block">{msg.text}</pre>
                        ) : (
                          msg.text && <div className="lpk-chat-text">{msg.text}</div>
                        )}

                        {msg.attachment && (
                          <div style={{ marginTop: 8 }}>
                            {msg.attachment.type.startsWith("image/") ? (
                              <img
                                src={msg.attachment.dataUrl}
                                alt={msg.attachment.name}
                                className="lpk-chat-img-preview"
                                onClick={() => setLightboxImage(msg.attachment!.dataUrl)}
                              />
                            ) : (
                              <a href={msg.attachment.dataUrl} download={msg.attachment.name} className="lpk-mb-att-pill">
                                <Paperclip size={13} /> {msg.attachment.name}
                              </a>
                            )}
                          </div>
                        )}

                        <div className="lpk-chat-bubble-meta">
                          {msg.pinned && <Pin size={11} style={{ color: "var(--dev-amber)" }} />}
                          {msg.edited && <span>edited</span>}
                          <span>{formatClock(msg.createdAtMs)}</span>
                          {mine && (seenCount > 0 ? <CheckCheck size={14} style={{ color: "var(--dev-cyan)" }} /> : <Check size={14} />)}
                        </div>

                        {msg.reactions && Object.values(msg.reactions).some((arr) => arr.length > 0) && (
                          <div className="lpk-chat-reactions">
                            {Object.entries(msg.reactions)
                              .filter(([, users]) => users.length > 0)
                              .map(([emoji, users]) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  className={`lpk-chat-reaction-pill ${users.includes(myUid) ? "is-mine" : ""}`}
                                  onClick={() => void handleToggleReaction(msg, emoji)}
                                >
                                  {emoji} {users.length}
                                </button>
                              ))}
                          </div>
                        )}

                        <div className="lpk-chat-hover-actions">
                          {QUICK_EMOJIS.slice(0, 4).map((em) => (
                            <button key={em} type="button" onClick={() => void handleToggleReaction(msg, em)}>{em}</button>
                          ))}
                          <button type="button" onClick={() => setReplyTarget(msg)} title="Reply"><Reply size={12} /></button>
                          <button type="button" onClick={() => void handleTogglePin(msg)} title={msg.pinned ? "Unpin" : "Pin"}><Pin size={12} /></button>
                          {mine && (
                            <>
                              <button
                                type="button"
                                title="Edit"
                                onClick={() => {
                                  setEditingMsg(msg);
                                  setDraftText(msg.text);
                                }}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                title="Delete"
                                onClick={() => void deleteDoc(doc(db, `chat_rooms/${activeRoom.id}/messages`, msg.id))}
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Floating Glassmorphic Pill Composer */}
            <form className="lpk-chat-composer-wrap" onSubmit={handleSend}>
              {(replyTarget || editingMsg || pendingAttachment) && (
                <div className="lpk-chat-composer-banner">
                  <span>
                    {editingMsg
                      ? "Editing message"
                      : replyTarget
                        ? `Replying to ${replyTarget.senderName}: ${replyTarget.text.slice(0, 65)}`
                        : `Attachment: ${pendingAttachment?.name}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTarget(null);
                      setEditingMsg(null);
                      setPendingAttachment(null);
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              {showEmojiBar && (
                <div className="lpk-chat-emoji-bar">
                  {["👍", "❤️", "🔥", "😂", "🚀", "👀", "✅", "🎉"].map((em) => (
                    <button key={em} type="button" onClick={() => setDraftText((t) => t + em)}>{em}</button>
                  ))}
                </div>
              )}
              <div className="lpk-chat-composer-pill">
                <button type="button" className="lpk-mb-icon-btn" onClick={() => setShowEmojiBar((v) => !v)} title="Emoji">
                  <Smile size={18} />
                </button>
                <label className="lpk-mb-icon-btn" title="Attach image or file (max 400KB)">
                  <ImageIcon size={18} />
                  <input type="file" hidden onChange={(e) => handleAttachmentPick(e.target.files?.[0])} />
                </label>
                <button
                  type="button"
                  className="lpk-mb-icon-btn"
                  style={{ color: composerKind === "code" ? "var(--dev-green)" : undefined }}
                  onClick={() => setComposerKind((k) => (k === "code" ? "text" : "code"))}
                  title="Code snippet"
                >
                  <Code2 size={18} />
                </button>
                <textarea
                  rows={1}
                  placeholder={`Message ${activeDisp.title}...`}
                  value={draftText}
                  onChange={(e) => {
                    setDraftText(e.target.value);
                    broadcastTyping();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                />
                <button type="submit" className="lpk-chat-send-fab" disabled={!draftText.trim() && !pendingAttachment} aria-label="Send message">
                  <Send size={16} />
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="lpk-mb-list-empty">Select a conversation or start a new DM</div>
        )}
      </section>

      {/* Right Collapsible Thread Info Drawer */}
      {showInfoDrawer && activeRoom && activeDisp && (
        <aside className="lpk-chat-drawer">
          <div className="lpk-chat-drawer-head">
            <strong>Thread Info</strong>
            <button type="button" className="lpk-mb-icon-btn" onClick={() => setShowInfoDrawer(false)}><X size={15} /></button>
          </div>
          <div className="lpk-chat-drawer-profile">
            {activeRoom.type === "channel" ? (
              <div className="lpk-chat-channel-icon" style={{ width: 64, height: 64, borderRadius: "50%" }}><Hash size={26} /></div>
            ) : (
              <Avatar name={activeDisp.title} photoURL={activeDisp.photoURL} size={72} online={activeDisp.online} halo />
            )}
            <strong>{activeDisp.title}</strong>
            <span>{activeDisp.subtitle}</span>
            <div className="lpk-chat-drawer-actions">
              <button type="button" onClick={() => void handleStartMeetingCall(true)}>
                <Phone size={15} />
                <small>Audio</small>
              </button>
              <button type="button" onClick={() => void handleStartMeetingCall(false)}>
                <Video size={15} />
                <small>Video</small>
              </button>
              <button type="button" onClick={() => void handleToggleMute()}>
                <BellOff size={15} style={{ color: isMuted ? "var(--dev-amber)" : undefined }} />
                <small>{isMuted ? "Muted" : "Mute"}</small>
              </button>
            </div>
          </div>

          <div className="lpk-chat-drawer-section">
            <h4>Shared Media</h4>
            {sharedMedia.length === 0 ? (
              <p className="lpk-chat-drawer-empty">No images shared in this thread yet.</p>
            ) : (
              <div className="lpk-chat-media-grid">
                {sharedMedia.map((m) => (
                  <img
                    key={m.id}
                    src={m.attachment!.dataUrl}
                    alt={m.attachment!.name}
                    onClick={() => setLightboxImage(m.attachment!.dataUrl)}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="lpk-chat-drawer-section">
            <h4>Pinned Messages</h4>
            {pinnedMessages.length === 0 ? (
              <p className="lpk-chat-drawer-empty">Hover any message and click Pin to save it here.</p>
            ) : (
              <div className="lpk-chat-pinned-list">
                {pinnedMessages.map((p) => (
                  <div key={p.id} className="lpk-chat-pinned-card">
                    <div>
                      <strong><Pin size={11} /> {p.senderName}</strong>
                      <span>{formatClock(p.createdAtMs)}</span>
                    </div>
                    <p>{p.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}

      {lightboxImage && (
        <div className="lpk-mb-modal-backdrop" onClick={() => setLightboxImage(null)}>
          <img src={lightboxImage} alt="Preview" style={{ maxWidth: "90vw", maxHeight: "88vh", borderRadius: 12 }} />
        </div>
      )}

      {newChatModal && (
        <div className="lpk-mb-modal-backdrop" onClick={() => setNewChatModal(null)}>
          <div className="lpk-mb-compose-modal" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="lpk-mb-compose-head">
              <strong>{newChatModal === "dm" ? "Start Direct Message" : "Create Team Channel"}</strong>
              <button type="button" onClick={() => setNewChatModal(null)}><X size={16} /></button>
            </div>
            {newChatModal === "dm" ? (
              <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8, maxHeight: 380, overflowY: "auto" }}>
                <input
                  placeholder="Search teammate by name or email..."
                  value={dmSearch}
                  onChange={(e) => setDmSearch(e.target.value)}
                  style={{ background: "var(--dev-bg)", color: "#fff", border: "1px solid var(--dev-border)", borderRadius: 8, padding: "8px 10px", fontSize: "0.84rem" }}
                />
                {filteredDmTeammates.length === 0 ? (
                  <div style={{ color: "var(--dev-muted2)", fontSize: "0.85rem", display: "flex", alignItems: "center", gap: 8 }}>
                    <Users size={16} /> No matching active teammates found.
                  </div>
                ) : (
                  filteredDmTeammates.map((t) => (
                    <button key={t.uid} type="button" className="lpk-chat-room-item" onClick={() => void handleStartDm(t)}>
                      <Avatar name={t.displayName} photoURL={t.photoURL} size={36} online={t.state === "online" && clockMs - t.lastSeenMs < 90_000} />
                      <div style={{ textAlign: "left" }}>
                        <strong style={{ display: "block", fontSize: "0.86rem" }}>{t.displayName}</strong>
                        <small style={{ color: "var(--dev-muted2)" }}>{t.email}</small>
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <form onSubmit={handleCreateChannel} style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <input
                  required
                  placeholder="Channel name (e.g. engineering, releases)"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  style={{ background: "var(--dev-bg)", color: "#fff", border: "1px solid var(--dev-border)", borderRadius: 8, padding: "9px 11px" }}
                />
                <button type="submit" className="lpk-mb-primary">Create Channel</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
