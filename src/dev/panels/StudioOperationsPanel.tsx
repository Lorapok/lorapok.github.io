import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, deleteDoc } from "../../lib/hostFirestore";
import {
  ArrowRight, BadgePercent, CalendarDays, Check, Circle, Clipboard, Copy, Download,
  FileText, GalleryHorizontalEnd, Hash, Headphones, ListChecks, Mail, MessageSquareText,
  Palette, Plus, Radio, Search, Send, Trash2, Users, Video,
} from "lucide-react";
import { teamMembers } from "../../data/team";
import { generatedVisuals } from "../../data/generatedVisuals";
import { archiveArtwork } from "../../data/mascotGallery";
import { db } from "../../lib/firebase";
import { useDevAuth } from "../DevAuth";
import { ParasitoMeetRoom } from "../components/ParasitoMeetRoom";
import MetaPublisherPanel from "./MetaPublisherPanel";

export type StudioTool =
  | "content" | "team-studio" | "offers" | "feedback" | "mail"
  | "chat" | "meetings" | "tasks" | "social" | "brand";

type ContentItem = { id: string; title: string; universe: "Open Source" | "Business"; status: "Draft" | "Review" | "Ready" };
type Offer = { id: string; title: string; detail: string; active: boolean };
type FeedbackItem = { id: string; author: string; message: string; status: "New" | "Reviewed" | "Archived" };
type Draft = { id: string; recipient: string; subject: string; body: string };
type ChatMessage = { id: string; author: string; body: string; time: string };
type Meeting = { id: string; title: string; date: string; url: string };
type Task = { id: string; title: string; status: "Backlog" | "In progress" | "Done" };

type StudioState = {
  content: ContentItem[];
  offers: Offer[];
  feedback: FeedbackItem[];
  drafts: Draft[];
  chat: ChatMessage[];
  meetings: Meeting[];
  tasks: Task[];
};

const STORAGE_KEY = "lorapok-studio-v5";
const initialState: StudioState = {
  content: [
    { id: "release", title: "Living Universe 5.0 release story", universe: "Open Source", status: "Ready" },
    { id: "cloud", title: "Cloud services capability brief", universe: "Business", status: "Draft" },
    { id: "ribo", title: "Meet Ribo: the studio guide", universe: "Open Source", status: "Draft" },
  ],
  offers: [
    { id: "audit", title: "Open-source architecture audit", detail: "Discovery and evidence review · pricing pending", active: false },
    { id: "studio", title: "Product studio consultation", detail: "Design, engineering and launch planning", active: true },
  ],
  feedback: [
    { id: "f1", author: "Community visitor", message: "The two universes are much easier to understand now.", status: "New" },
    { id: "f2", author: "Project maintainer", message: "Please add a clearer route to contribution guides.", status: "Reviewed" },
    { id: "f3", author: "Potential client", message: "Interested in a technical discovery session.", status: "New" },
  ],
  drafts: [
    { id: "d1", recipient: "", subject: "Partnership inquiry — response draft", body: "Thank you for reaching out to Lorapok Labs…" },
  ],
  chat: [
    { id: "c1", author: "Ribo", body: "Studio is ready. Remember: evidence before assertion.", time: "09:12" },
    { id: "c2", author: "Editorial", body: "Release story is in review.", time: "09:18" },
  ],
  meetings: [],
  tasks: [
    { id: "t1", title: "Review Living Universe release copy", status: "In progress" },
    { id: "t2", title: "Confirm LoraHost pricing source", status: "Backlog" },
    { id: "t3", title: "Verify official founding year", status: "Backlog" },
    { id: "t4", title: "Complete mobile Studio QA", status: "Done" },
  ],
};

const toolMeta: Record<StudioTool, { label: string; eyebrow: string; description: string; icon: typeof FileText; mode: "Connected" | "Local export" }> = {
  content: { label: "Content desk", eyebrow: "Publishing", description: "Plan public stories and business updates in a shared, role-controlled editorial queue.", icon: FileText, mode: "Connected" },
  "team-studio": { label: "Team portfolios", eyebrow: "People", description: "Review the real team directory, specialties and public portfolio paths.", icon: Users, mode: "Connected" },
  offers: { label: "Offers", eyebrow: "Business universe", description: "Draft commercial offers while unresolved pricing stays visibly unpublished.", icon: BadgePercent, mode: "Connected" },
  feedback: { label: "Feedback inbox", eyebrow: "Community signals", description: "Capture and moderate ideas, questions and public product feedback.", icon: MessageSquareText, mode: "Connected" },
  mail: { label: "Mail drafts", eyebrow: "Communications", description: "Prepare shared drafts, then open them in the operator's mail client for final review and sending.", icon: Mail, mode: "Connected" },
  chat: { label: "Team chat", eyebrow: "Collaboration", description: "A live Office room for product, research and editorial coordination.", icon: MessageSquareText, mode: "Connected" },
  meetings: { label: "Parasito", eyebrow: "Teams & Discord Communications", description: "Persistent voice/video channels, scheduled rooms, lobby, screen share, tile view, breakout rooms, polls, reactions, and recording saved to Office DB.", icon: Video, mode: "Connected" },
  tasks: { label: "Task board", eyebrow: "Operations", description: "Move shared launch tasks through a lightweight team workflow.", icon: ListChecks, mode: "Connected" },
  social: { label: "Social Publisher", eyebrow: "Connected channels", description: "Prepare media, publish to Facebook, Instagram and Threads, and operate the protected WhatsApp Business inbox.", icon: GalleryHorizontalEnd, mode: "Connected" },
  brand: { label: "Brand gallery", eyebrow: "Identity system", description: "Explore Ribo moods, sanctuary species, operational characters, authentic mascot references and the approved color language.", icon: Palette, mode: "Connected" },
};

const CLOUD_FIELDS: Partial<Record<StudioTool, keyof StudioState>> = {
  content: "content", offers: "offers", feedback: "feedback", mail: "drafts",
  chat: "chat", meetings: "meetings", tasks: "tasks",
};

function createId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}`;
}

function readState(): StudioState {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return initialState;
    const parsed = { ...initialState, ...JSON.parse(stored) } as StudioState;
    parsed.content = parsed.content.map((item) => ({ ...item, status: (item.status as string) === "Published" ? "Ready" : item.status }));
    parsed.drafts = parsed.drafts.map((item) => ({ ...item, recipient: item.recipient || "" }));
    return parsed;
  } catch {
    return initialState;
  }
}

export default function StudioOperationsPanel({ tool }: { tool: StudioTool }) {
  const [state, setState] = useState<StudioState>(readState);
  const [syncState, setSyncState] = useState<"loading" | "synced" | "saving" | "error">(CLOUD_FIELDS[tool] ? "loading" : "synced");
  const [syncMessage, setSyncMessage] = useState("");
  const { user } = useDevAuth();
  const meta = toolMeta[tool];
  const Icon = meta.icon;
  const field = CLOUD_FIELDS[tool];

  useEffect(() => {
    if (!field) return;
    const reference = doc(db, "office_modules", tool);
    return onSnapshot(reference, (snapshot) => {
      if (snapshot.exists()) {
        const items = snapshot.data().items;
        if (Array.isArray(items)) setState((current) => ({ ...current, [field]: items }));
      }
      setSyncState("synced");
      setSyncMessage("");
    }, (reason) => {
      setSyncState("error");
      setSyncMessage(reason.message || "The shared workspace could not be synchronized.");
    });
  }, [field, tool]);

  const update = (next: StudioState) => {
    const previous = state;
    setState(next);
    if (!field) return;
    setSyncState("saving");
    setSyncMessage("");
    void setDoc(doc(db, "office_modules", tool), {
      items: next[field],
      updatedAt: serverTimestamp(),
      updatedBy: user?.uid || "unknown",
      updatedByEmail: user?.email || "unknown",
    }, { merge: true }).then(() => setSyncState("synced")).catch((reason: unknown) => {
      setState(previous);
      setSyncState("error");
      setSyncMessage(reason instanceof Error ? reason.message : "The change could not be saved.");
    });
  };

  return (
    <div className="studio-tool-page">
      <header className="studio-tool-header">
        <div className="studio-tool-icon"><Icon size={24} /></div>
        <div>
          <span className="studio-overline">{meta.eyebrow}</span>
          <h1>{meta.label}</h1>
          <p>{meta.description}</p>
        </div>
        <span className={`studio-mode-badge ${meta.mode === "Connected" ? "connected" : "demo"}`}>{meta.mode}</span>
      </header>
      <div className={`studio-tool-notice${syncState === "error" ? " is-error" : ""}`} role="status"><Circle size={8} fill="currentColor" />{
        field
          ? syncState === "loading" ? "Connecting to the shared Office workspace…"
            : syncState === "saving" ? "Saving this change for every authorized teammate…"
              : syncState === "error" ? syncMessage
                : "Live sync is active. Changes are stored in the role-controlled Office workspace."
          : tool === "social" ? "Publishing is protected by Lorapok Office access control; Facebook, Instagram and Threads tokens stay encrypted, while WhatsApp credentials remain server-side only."
            : "This connected library uses the approved assets shipped with the live Lorapok site."
      }</div>
      {tool === "content" && <ContentDesk state={state} update={update} />}
      {tool === "team-studio" && <TeamStudio />}
      {tool === "offers" && <OffersDesk state={state} update={update} />}
      {tool === "feedback" && <FeedbackDesk state={state} update={update} />}
      {tool === "mail" && <MailDesk state={state} update={update} />}
      {tool === "chat" && <ChatDesk state={state} update={update} author={user?.displayName || user?.email?.split("@")[0] || "Teammate"} />}
      {tool === "meetings" && (
        <MeetingDesk
          state={state}
          update={update}
          displayName={user?.displayName || user?.email?.split("@")[0] || "Lorapok Teammate"}
          email={user?.email || undefined}
          avatarUrl={user?.photoURL || undefined}
        />
      )}
      {tool === "tasks" && <TaskDesk state={state} update={update} />}
      {tool === "social" && <MetaPublisherPanel />}
      {tool === "brand" && <BrandGallery />}
    </div>
  );
}

function ContentDesk({ state, update }: { state: StudioState; update: (next: StudioState) => void }) {
  const [title, setTitle] = useState("");
  const [universe, setUniverse] = useState<ContentItem["universe"]>("Open Source");
  const add = () => {
    if (!title.trim()) return;
    update({ ...state, content: [{ id: createId("content"), title: title.trim(), universe, status: "Draft" }, ...state.content] });
    setTitle("");
  };
  return <div className="studio-workspace-grid">
    <section className="studio-workspace-card studio-form-card">
      <span className="studio-overline">New story</span><h2>Create a draft</h2>
      <label>Working title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What are we publishing?" /></label>
      <label>Universe<select value={universe} onChange={(event) => setUniverse(event.target.value as ContentItem["universe"])}><option>Open Source</option><option>Business</option></select></label>
      <button className="studio-primary-button" onClick={add}><Plus size={16} /> Add draft</button>
    </section>
    <section className="studio-workspace-card studio-list-card">
      <div className="workspace-card-heading"><div><span className="studio-overline">Queue</span><h2>Editorial pipeline</h2></div><strong>{state.content.length}</strong></div>
      {state.content.map((item) => <article className="studio-row" key={item.id}>
        <div><span className="studio-row-tag">{item.universe}</span><h3>{item.title}</h3></div>
        <div className="studio-row-actions"><select className={`studio-status-button ${item.status.toLowerCase()}`} aria-label={`Status for ${item.title}`} value={item.status} onChange={(event) => update({ ...state, content: state.content.map((entry) => entry.id === item.id ? { ...entry, status: event.target.value as ContentItem["status"] } : entry) })}><option>Draft</option><option>Review</option><option>Ready</option></select><button type="button" className="studio-icon-button" onClick={() => update({ ...state, content: state.content.filter((entry) => entry.id !== item.id) })} aria-label={`Delete ${item.title}`}><Trash2 size={14} /></button></div>
      </article>)}
    </section>
  </div>;
}

function TeamStudio() {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => teamMembers.filter((member) => `${member.name} ${member.role} ${member.department}`.toLowerCase().includes(query.toLowerCase())), [query]);
  return <section className="studio-workspace-card">
    <div className="workspace-card-heading"><div><span className="studio-overline">Connected directory</span><h2>{visible.length} portfolio profiles</h2></div><label className="studio-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people or roles" /></label></div>
    <div className="studio-team-grid">{visible.map((member) => <article key={member.id} className="studio-person-card">
      <img src={member.avatar} alt="" /><div><span>{member.department}</span><h3>{member.name}</h3><p>{member.role}</p><small>{member.location}</small></div>
      {member.social.portfolio && <a href={member.social.portfolio} target="_blank" rel="noreferrer">Portfolio <ArrowRight size={14} /></a>}
    </article>)}</div>
  </section>;
}

function OffersDesk({ state, update }: { state: StudioState; update: (next: StudioState) => void }) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const add = () => {
    if (!title.trim()) return;
    update({ ...state, offers: [{ id: createId("offer"), title: title.trim(), detail: detail.trim() || "Details pending review", active: false }, ...state.offers] });
    setTitle(""); setDetail("");
  };
  return <div className="studio-workspace-grid">
    <section className="studio-workspace-card studio-form-card"><span className="studio-overline">Offer builder</span><h2>Draft an offer</h2>
      <label>Offer name<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Service or campaign" /></label>
      <label>Public detail<textarea value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="Scope, audience or verified price" /></label>
      <button className="studio-primary-button" onClick={add}><Plus size={16} /> Save offer</button>
    </section>
    <section className="studio-workspace-card studio-list-card"><span className="studio-overline">Business universe</span><h2>Offer status</h2>
      {state.offers.map((offer) => <article className="studio-offer-card" key={offer.id}><div><span>{offer.active ? "Ready for review" : "Private draft"}</span><h3>{offer.title}</h3><p>{offer.detail}</p></div><div className="studio-row-actions"><button onClick={() => update({ ...state, offers: state.offers.map((item) => item.id === offer.id ? { ...item, active: !item.active } : item) })}>{offer.active ? "Return to draft" : "Mark reviewed"}</button><button type="button" className="studio-icon-button" onClick={() => update({ ...state, offers: state.offers.filter((entry) => entry.id !== offer.id) })} aria-label={`Delete ${offer.title}`}><Trash2 size={14} /></button></div></article>)}
    </section>
  </div>;
}

function FeedbackDesk({ state, update }: { state: StudioState; update: (next: StudioState) => void }) {
  const [author, setAuthor] = useState("");
  const [message, setMessage] = useState("");
  const add = () => {
    if (!message.trim()) return;
    update({ ...state, feedback: [{ id: createId("feedback"), author: author.trim() || "Local tester", message: message.trim(), status: "New" }, ...state.feedback] });
    setAuthor(""); setMessage("");
  };
  return <div className="studio-workspace-grid"><section className="studio-workspace-card studio-form-card"><span className="studio-overline">Office intake</span><h2>Add feedback</h2><label>Name<input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Optional" /></label><label>Feedback<textarea value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Capture a product or community signal" /></label><button className="studio-primary-button" onClick={add}><Plus size={16} /> Add to inbox</button></section><section className="studio-workspace-card"><div className="workspace-card-heading"><div><span className="studio-overline">Moderation queue</span><h2>Community feedback</h2></div><strong>{state.feedback.filter((item) => item.status === "New").length} new</strong></div>
    <div className="studio-feedback-list">{state.feedback.map((item) => <article key={item.id}><div className="feedback-avatar">{item.author[0]}</div><div><span>{item.author}</span><p>{item.message}</p></div><div className="studio-row-actions"><select value={item.status} onChange={(event) => update({ ...state, feedback: state.feedback.map((entry) => entry.id === item.id ? { ...entry, status: event.target.value as FeedbackItem["status"] } : entry) })}><option>New</option><option>Reviewed</option><option>Archived</option></select><button type="button" className="studio-icon-button" onClick={() => update({ ...state, feedback: state.feedback.filter((entry) => entry.id !== item.id) })} aria-label={`Delete feedback from ${item.author}`}><Trash2 size={14} /></button></div></article>)}</div>
  </section></div>;
}

function MailDesk({ state, update }: { state: StudioState; update: (next: StudioState) => void }) {
  const [recipient, setRecipient] = useState(""); const [subject, setSubject] = useState(""); const [body, setBody] = useState("");
  const save = () => { if (!subject.trim()) return; update({ ...state, drafts: [{ id: createId("draft"), recipient: recipient.trim(), subject: subject.trim(), body: body.trim() }, ...state.drafts] }); setRecipient(""); setSubject(""); setBody(""); };
  const openDraft = (draft: Draft) => {
    const href = `mailto:${encodeURIComponent(draft.recipient || "")}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
    window.open(href, "_self", "noopener,noreferrer");
  };
  return <div className="studio-workspace-grid"><section className="studio-workspace-card studio-form-card"><span className="studio-overline">Shared composer</span><h2>Prepare a response</h2>
    <label>Recipient<input type="email" value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="Optional until final review" /></label><label>Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} /></label><label>Message<textarea rows={8} value={body} onChange={(event) => setBody(event.target.value)} /></label><button className="studio-primary-button" onClick={save}><Clipboard size={16} /> Save shared draft</button><small className="studio-safety-copy">Final sending happens in your mail client so no message is sent without operator review.</small>
  </section><section className="studio-workspace-card studio-list-card"><span className="studio-overline">Shared Office drafts</span><h2>Drafts</h2>{state.drafts.map((draft) => <article className="studio-draft" key={draft.id}><Mail size={17} /><div><h3>{draft.subject}</h3><span>{draft.recipient || "Recipient not assigned"}</span><p>{draft.body || "Empty draft"}</p></div><div className="studio-row-actions"><button type="button" onClick={() => openDraft(draft)}>Open mail client</button><button type="button" className="studio-icon-button" onClick={() => update({ ...state, drafts: state.drafts.filter((entry) => entry.id !== draft.id) })} aria-label={`Delete ${draft.subject}`}><Trash2 size={14} /></button></div></article>)}</section></div>;
}

function ChatDesk({ state, update, author }: { state: StudioState; update: (next: StudioState) => void; author: string }) {
  const [message, setMessage] = useState("");
  const send = () => { if (!message.trim()) return; const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); update({ ...state, chat: [...state.chat, { id: createId("chat"), author, body: message.trim(), time }] }); setMessage(""); };
  return <section className="studio-workspace-card studio-chat-shell"><div className="workspace-card-heading"><div><span className="studio-overline">Studio room</span><h2># living-universe</h2></div><span className="studio-online"><i /> Live Office room</span></div>
    <div className="studio-chat-log">{state.chat.map((item) => <article key={item.id}><div className="feedback-avatar">{item.author[0]}</div><div><span>{item.author}<small>{item.time}</small></span><p>{item.body}</p></div></article>)}</div>
    <div className="studio-compose-row"><input value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => event.key === "Enter" && send()} placeholder="Write to the Office room" /><button onClick={send} aria-label="Send message"><Send size={17} /></button></div>
  </section>;
}

type ParasitoChannel = {
  id: string;
  name: string;
  type: "voice-channel" | "meeting";
  topic: string;
  roomName: string;
};

const DEFAULT_PARASITO_CHANNELS: ParasitoChannel[] = [
  { id: "ch-general-huddle", name: "general-huddle", type: "voice-channel", topic: "Drop-in voice & screen share lounge", roomName: "parasito-general-huddle" },
  { id: "ch-eng-standup", name: "engineering-standup", type: "meeting", topic: "Daily architecture & sprint sync", roomName: "parasito-eng-standup" },
  { id: "ch-design-critique", name: "design-critique", type: "meeting", topic: "Biological UI & product review", roomName: "parasito-design-critique" },
  { id: "ch-release-war-room", name: "release-war-room", type: "meeting", topic: "Production deployments & incident bridge", roomName: "parasito-release-war-room" },
];

function MeetingDesk({
  state,
  update,
  displayName,
  email,
  avatarUrl,
}: {
  state: StudioState;
  update: (next: StudioState) => void;
  displayName: string;
  email?: string;
  avatarUrl?: string;
}) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [channelMode, setChannelMode] = useState<"meeting" | "voice-channel">("meeting");
  const [channels, setChannels] = useState<ParasitoChannel[]>(DEFAULT_PARASITO_CHANNELS);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelTopic, setNewChannelTopic] = useState("");
  const [parasitoDomain, setParasitoDomain] = useState<string>(() => {
    try {
      return localStorage.getItem("lpk_parasito_domain") || "meet.jit.si";
    } catch {
      return "meet.jit.si";
    }
  });
  const [activeMeeting, setActiveMeeting] = useState<{ roomName: string; title: string; channelType: "voice-channel" | "meeting" } | null>(null);

  useEffect(() => {
    const q = query(collection(db, "parasito_channels"), orderBy("name"));
    return onSnapshot(q, (snap) => {
      if (!snap.empty) {
        setChannels(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParasitoChannel, "id">) })));
      }
    }, () => {});
  }, []);

  const saveDomain = (next: string) => {
    const clean = next.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "") || "meet.jit.si";
    setParasitoDomain(clean);
    try {
      localStorage.setItem("lpk_parasito_domain", clean);
    } catch {
      // ignore
    }
  };

  const extractRoomName = (url: string) => {
    try {
      return decodeURIComponent(new URL(url).pathname.replace(/^\/+/, "")) || `parasito-room-${Array.from(url).reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 0).toString(36)}`;
    } catch {
      return `parasito-room-${Array.from(url).reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 0).toString(36)}`;
    }
  };

  const joinRoom = (roomName: string, roomTitle: string, channelType: "voice-channel" | "meeting") => {
    setDoc(doc(db, "parasito_meetings", roomName), {
      roomName,
      title: roomTitle,
      channelType,
      domain: parasitoDomain,
      hostEmail: email || "teammate",
      hostName: displayName,
      status: "live",
      updatedAt: serverTimestamp(),
    }, { merge: true }).catch(() => {});
    setActiveMeeting({ roomName, title: roomTitle, channelType });
  };

  const create = (joinNow = false) => {
    const cleanTitle = title.trim() || "Parasito Office Standup";
    const slug = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "standup";
    const roomName = `parasito-${slug}-${Date.now().toString(36)}`;
    const url = `https://${parasitoDomain}/${roomName}`;
    update({
      ...state,
      meetings: [{ id: createId("meeting"), title: cleanTitle, date: date || "Instant room", url }, ...state.meetings],
    });
    setTitle("");
    setDate("");
    if (joinNow) {
      joinRoom(roomName, cleanTitle, channelMode);
    }
  };

  const createChannel = () => {
    const clean = newChannelName.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/(^-|-$)/g, "");
    if (!clean) return;
    const id = `ch-${clean}`;
    const nextChannel: ParasitoChannel = {
      id,
      name: clean,
      type: channelMode,
      topic: newChannelTopic.trim() || "Persistent Parasito team channel",
      roomName: `parasito-${clean}`,
    };
    setChannels((prev) => [nextChannel, ...prev.filter((c) => c.id !== id)]);
    setDoc(doc(db, "parasito_channels", id), { ...nextChannel, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
    setNewChannelName("");
    setNewChannelTopic("");
  };

  if (activeMeeting) {
    return (
      <ParasitoMeetRoom
        roomName={activeMeeting.roomName}
        title={activeMeeting.title}
        channelType={activeMeeting.channelType}
        domain={parasitoDomain}
        displayName={displayName}
        email={email}
        avatarUrl={avatarUrl}
        onLeave={() => {
          setDoc(doc(db, "parasito_meetings", activeMeeting.roomName), {
            status: "ended",
            endedAt: serverTimestamp(),
          }, { merge: true }).catch(() => {});
          setActiveMeeting(null);
        }}
      />
    );
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {/* Discord-style Persistent Voice & Video Channels */}
      <section className="studio-workspace-card">
        <div className="workspace-card-heading">
          <div>
            <span className="studio-overline">Parasito Voice &amp; Video Channels</span>
            <h2>Always-on Team Channels</h2>
          </div>
          <span className="dev-pill"><Radio size={12} /> {channels.length} channels</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
          {channels.map((ch) => (
            <div key={ch.id} className="dev-card" style={{ padding: "0.9rem", display: "grid", gap: "0.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.92rem" }}>
                  {ch.type === "voice-channel" ? <Headphones size={15} /> : <Hash size={15} />}
                  {ch.name}
                </strong>
                <span className="dev-pill" style={{ fontSize: "0.66rem" }}>{ch.type === "voice-channel" ? "VOICE" : "VIDEO"}</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.78rem", opacity: 0.78 }}>{ch.topic}</p>
              <div style={{ display: "flex", gap: "0.45rem", marginTop: 4 }}>
                <button
                  type="button"
                  className="dev-btn dev-btn-primary dev-btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => joinRoom(ch.roomName, `#${ch.name}`, ch.type)}
                >
                  <Video size={13} /> Join Channel
                </button>
                {!DEFAULT_PARASITO_CHANNELS.some((d) => d.id === ch.id) && (
                  <button
                    type="button"
                    className="studio-icon-button"
                    aria-label={`Delete ${ch.name}`}
                    onClick={() => {
                      setChannels((prev) => prev.filter((c) => c.id !== ch.id));
                      deleteDoc(doc(db, "parasito_channels", ch.id)).catch(() => {});
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", paddingTop: "0.75rem", borderTop: "1px solid var(--dev-border)" }}>
          <input
            value={newChannelName}
            onChange={(e) => setNewChannelName(e.target.value)}
            placeholder="New channel name (e.g. backend-sync)"
            style={{ flex: "1 1 180px", padding: "0.55rem 0.75rem", borderRadius: 10, border: "1px solid var(--dev-border)", background: "rgba(0,0,0,0.2)", color: "#fff", fontSize: "0.8rem" }}
          />
          <input
            value={newChannelTopic}
            onChange={(e) => setNewChannelTopic(e.target.value)}
            placeholder="Channel topic (optional)"
            style={{ flex: "1 1 200px", padding: "0.55rem 0.75rem", borderRadius: 10, border: "1px solid var(--dev-border)", background: "rgba(0,0,0,0.2)", color: "#fff", fontSize: "0.8rem" }}
          />
          <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={createChannel}>
            <Plus size={14} /> Add Channel
          </button>
        </div>
      </section>

      {/* Teams-style Instant & Scheduled Meetings */}
      <div className="studio-workspace-grid">
        <section className="studio-workspace-card studio-form-card">
          <span className="studio-overline">Parasito SFU · In-App Conference</span>
          <h2>Start or schedule a meeting</h2>
          <label>
            Parasito Media Node
            <select value={parasitoDomain === "meet.lorapok.tech" || parasitoDomain === "meet.jit.si" ? parasitoDomain : "custom"} onChange={(e) => {
              if (e.target.value !== "custom") saveDomain(e.target.value);
            }}>
              <option value="meet.jit.si">meet.jit.si (Managed Cloud Node)</option>
              <option value="meet.lorapok.tech">meet.lorapok.tech (Self-Hosted Parasito SFU)</option>
            </select>
          </label>
          <label>
            Room Mode
            <select value={channelMode} onChange={(e) => setChannelMode(e.target.value as "meeting" | "voice-channel")}>
              <option value="meeting">Video Conference (Teams-style)</option>
              <option value="voice-channel">Voice Huddle (Discord-style)</option>
            </select>
          </label>
          <label>
            Meeting title
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Architecture & Release Sync" />
          </label>
          <label>
            Date and time (optional)
            <input type="datetime-local" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <button type="button" className="studio-primary-button" onClick={() => create(true)}>
              <Video size={16} /> Start Parasito Call
            </button>
            <button type="button" className="dev-btn dev-btn-ghost" onClick={() => create(false)}>
              <Plus size={16} /> Save Room Link
            </button>
          </div>
          <small className="studio-safety-copy">
            Full Teams &amp; Discord features: Lobby, Passcode Lock, Tile View, Screen Share, Virtual Background, Noise Suppression, Polls, Reactions, Breakout Rooms, and Cloud Recording. Saved in Office DB.
          </small>
        </section>

        <section className="studio-workspace-card studio-list-card">
          <span className="studio-overline">Saved rooms ({state.meetings.length})</span>
          <h2>Meeting rooms</h2>
          {state.meetings.length === 0 && <EmptyState text="No meeting rooms created yet. Start a Parasito call or join a channel above." />}
          {state.meetings.map((meeting) => (
            <article className="studio-meeting" key={meeting.id}>
              <CalendarDays size={18} />
              <div>
                <h3>{meeting.title}</h3>
                <p>{meeting.date}</p>
              </div>
              <div className="studio-row-actions">
                <button
                  type="button"
                  className="dev-btn dev-btn-primary dev-btn-sm"
                  onClick={() => joinRoom(extractRoomName(meeting.url), meeting.title, "meeting")}
                >
                  Join in Office
                </button>
                <a href={meeting.url} target="_blank" rel="noreferrer">Pop out</a>
                <button type="button" onClick={() => navigator.clipboard.writeText(meeting.url)}><Copy size={15} /> Copy</button>
                <button type="button" className="studio-icon-button" onClick={() => update({ ...state, meetings: state.meetings.filter((entry) => entry.id !== meeting.id) })} aria-label={`Delete ${meeting.title}`}>
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}

function TaskDesk({ state, update }: { state: StudioState; update: (next: StudioState) => void }) {
  const [title, setTitle] = useState("");
  const add = () => { if (!title.trim()) return; update({ ...state, tasks: [...state.tasks, { id: createId("task"), title: title.trim(), status: "Backlog" }] }); setTitle(""); };
  const next: Record<Task["status"], Task["status"]> = { Backlog: "In progress", "In progress": "Done", Done: "Backlog" };
  return <section className="studio-workspace-card"><div className="studio-compose-row task-compose"><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Add an operational task" /><button onClick={add}><Plus size={17} /></button></div>
    <div className="studio-task-columns">{(["Backlog", "In progress", "Done"] as Task["status"][]).map((status) => <div key={status}><div className="task-column-title"><span>{status}</span><strong>{state.tasks.filter((item) => item.status === status).length}</strong></div>{state.tasks.filter((item) => item.status === status).map((task) => <div className="studio-task-item" key={task.id}><button onClick={() => update({ ...state, tasks: state.tasks.map((item) => item.id === task.id ? { ...item, status: next[item.status] } : item) })}><span className="task-check">{status === "Done" && <Check size={12} />}</span>{task.title}<ArrowRight size={13} /></button><button type="button" className="studio-icon-button" onClick={() => update({ ...state, tasks: state.tasks.filter((entry) => entry.id !== task.id) })} aria-label={`Delete ${task.title}`}><Trash2 size={13} /></button></div>)}</div>)}</div>
  </section>;
}

function BrandGallery() {
  const moods = [
    { id: "curious", label: "Curious", description: "Discovery and open questions" },
    { id: "focused", label: "Focused", description: "Engineering and deep work" },
    { id: "celebrating", label: "Celebrating", description: "Releases and community wins" },
    { id: "thinking", label: "Thinking", description: "Research and reflection" },
    { id: "presenting", label: "Presenting", description: "Demos and product stories" },
    { id: "exploring", label: "Exploring", description: "Discovery and active investigation" },
  ];
  const species = [
    { id: "vaultie", label: "Vaultie", description: "Scavenger and code keeper", signal: "Charcoal · cyan" },
    { id: "apex-sovereign", label: "Instar-6 Apex", description: "Sovereign release guardian", signal: "Gold · amber" },
    { id: "neon-scout", label: "Neon Scout", description: "Low-latency explorer", signal: "Lime · cyan" },
    { id: "deep-diver", label: "Deep Diver", description: "AI research navigator", signal: "Violet · indigo" },
    { id: "robo-worker", label: "Robo-Worker", description: "Resilient infrastructure scaler", signal: "Titanium · mint" },
  ];
  const roles = [
    { id: "bio-researcher", label: "Bio-Researcher", description: "LoLaBo and research surfaces" },
    { id: "release-publisher", label: "Release Publisher", description: "Editorial and launch surfaces" },
    { id: "network-guardian", label: "Network Guardian", description: "Access, RBAC and security" },
    { id: "systems-engineer", label: "Systems Engineer", description: "Projects and deployment" },
    { id: "community-host", label: "Community Host", description: "Team, feedback and welcome" },
  ];
  const referenceCollection = [
    { id: "labs-research-director", family: "Labs", label: "Research Director", description: "Biology and AI research" },
    { id: "labs-open-source-builder", family: "Labs", label: "Open Source Builder", description: "Engineering and modular systems" },
    { id: "labs-community-orchestrator", family: "Labs", label: "Community Orchestrator", description: "Collaboration and connected signals" },
    { id: "automate-care-coordinator", family: "Automate", label: "Care Coordinator", description: "Safe clinical workflows" },
    { id: "automate-recovery-guide", family: "Automate", label: "Recovery Guide", description: "Responsible recovery states" },
    { id: "lorahost-cloud-navigator", family: "LoraHost", label: "Cloud Navigator", description: "Hosting and global delivery" },
    { id: "lorahost-server-guardian", family: "LoraHost", label: "Server Guardian", description: "Infrastructure protection" },
    { id: "lolabo-research-engine", family: "LoLaBo", label: "Research Engine", description: "Evidence and citation synthesis" },
    { id: "system-guide", family: "System", label: "System Guide", description: "Assistant and product navigation" },
    { id: "release-conductor", family: "Labs", label: "Release Conductor", description: "Publishing and launches" },
  ];
  const innerPageRoles = [
    { id: "ecosystem-cartographer", family: "Labs", label: "Ecosystem Cartographer", description: "Projects and product discovery" },
    { id: "formation-commander", family: "Loragent", label: "Formation Commander", description: "Agent orchestration and skills" },
    { id: "collective-facilitator", family: "Labs", label: "Collective Facilitator", description: "About and team surfaces" },
    { id: "release-historian", family: "Labs", label: "Release Historian", description: "Changelog and milestones" },
    { id: "documentation-librarian", family: "LoLaBo", label: "Documentation Librarian", description: "Research and technical documentation" },
    { id: "communications-concierge", family: "Labs", label: "Communications Concierge", description: "Contact and support routing" },
  ];
  const brandAssets = [
    { id: "labs-lockup", family: "Labs", label: "Master lockup", path: "/assets/brand-library/labs/master-lockup.svg", type: "SVG", use: "Headers and documentation" },
    { id: "labs-glass", family: "Labs", label: "Sensory glass icon", path: "/assets/brand-library/labs/sensory-glass.webp", type: "WebP", use: "App and product surfaces" },
    { id: "labs-og", family: "Labs", label: "Open Graph card", path: "/assets/brand-library/labs/opengraph.webp", type: "WebP", use: "Social and link previews" },
    { id: "host-lockup", family: "LoraHost", label: "Master lockup", path: "/assets/brand-library/lorahost/master-lockup.svg", type: "SVG", use: "Hosting product headers" },
    { id: "host-glass", family: "LoraHost", label: "Sensory glass icon", path: "/assets/brand-library/lorahost/sensory-glass.webp", type: "WebP", use: "Hosting app surfaces" },
    { id: "host-launch", family: "LoraHost", label: "Launch campaign card", path: "/assets/brand-library/lorahost/launch-card.webp", type: "WebP", use: "Campaign reference" },
    { id: "automate-lockup", family: "Automate", label: "Horizontal lockup", path: "/assets/brand-library/automate/lockup.svg", type: "SVG", use: "Automation product headers" },
    { id: "automate-mark", family: "Automate", label: "Product mark", path: "/assets/brand-library/automate/mark.svg", type: "SVG", use: "Compact automation UI" },
    { id: "automate-success", family: "Automate", label: "Success state", path: "/assets/brand-library/automate/mascot-success.webp", type: "WebP", use: "Completed workflows" },
    { id: "automate-recovery", family: "Automate", label: "Recovery state", path: "/assets/brand-library/automate/mascot-recovery.webp", type: "WebP", use: "Recovery workflows" },
    { id: "ecosystem-strip", family: "Ecosystem", label: "Co-branded strip", path: "/assets/brand-library/ecosystem/co-branded-strip.webp", type: "WebP", use: "Labs and LoraHost bridges" },
    { id: "scene-agents", family: "Scenes", label: "Agent command deck", path: generatedVisuals.agentCommandDeck.path, type: "WebP", use: "Agents catalog hero" },
    { id: "scene-lolabo", family: "Scenes", label: "LoLaBo living archive", path: generatedVisuals.lolaboLivingArchive.path, type: "WebP", use: "Research journal hero" },
    { id: "scene-collective", family: "Scenes", label: "Collective studio", path: generatedVisuals.collectiveStudio.path, type: "WebP", use: "Team and collective storytelling" },
    ...archiveArtwork.map((artwork) => ({ id: `archive-${artwork.id}`, family: "Archive", label: artwork.title, path: artwork.path, type: "WebP", use: artwork.era })),
  ];
  const [activeMood, setActiveMood] = useState(() => localStorage.getItem("lorapok-ribo-mood") || "curious");
  const [assetFamily, setAssetFamily] = useState("All");
  const [copiedAsset, setCopiedAsset] = useState("");
  const visibleBrandAssets = brandAssets.filter((asset) => assetFamily === "All" || asset.family === assetFamily);
  const copyAssetPath = async (path: string) => {
    await navigator.clipboard.writeText(path);
    setCopiedAsset(path);
    window.setTimeout(() => setCopiedAsset(""), 1600);
  };
  useEffect(() => {
    localStorage.setItem("lorapok-ribo-mood", activeMood);
    document.documentElement.dataset.riboMood = activeMood;
  }, [activeMood]);
  return <><section className="studio-brand-tokens"><div><span>Forest</span><strong>#061C17</strong></div><div><span>Mint signal</span><strong>#67F5BB</strong></div><div><span>Lavender mind</span><strong>#D4CCFF</strong></div><div><span>Solar note</span><strong>#EBFA87</strong></div></section>
    <section className="studio-workspace-card"><div className="workspace-card-heading"><div><span className="studio-overline">Ribo moods</span><h2>One guide, many signals</h2></div><Palette size={22} /></div><div className="studio-ribo-gallery">{moods.map((mood) => <button type="button" aria-pressed={activeMood === mood.id} className={activeMood === mood.id ? "active" : ""} onClick={() => setActiveMood(mood.id)} key={mood.id}><img className="mini-ribo" src={`/assets/ribo/ribo-${mood.id}.webp`} alt={`${mood.label} Ribo pose`} /><h3>{mood.label}</h3><p>{mood.description}</p></button>)}</div></section>
    <section className="studio-workspace-card studio-brand-library"><div className="workspace-card-heading"><div><span className="studio-overline">Larva sanctuary</span><h2>Five restored species</h2></div><span className="studio-library-count">05 species</span></div><div className="studio-character-gallery">{species.map((item) => <article key={item.id}><span className="studio-character-signal">{item.signal}</span><img className="mini-ribo" src={`/assets/ribo/species/${item.id}.webp`} alt={`${item.label} 3D larva species`} loading="lazy" /><h3>{item.label}</h3><p>{item.description}</p></article>)}</div></section>
    <section className="studio-workspace-card studio-brand-library"><div className="workspace-card-heading"><div><span className="studio-overline">Operational character set</span><h2>Ribo at work</h2></div><span className="studio-library-count">05 roles</span></div><div className="studio-character-gallery studio-role-gallery">{roles.map((item) => <article key={item.id}><img className="mini-ribo" src={`/assets/ribo/roles/${item.id}.webp`} alt={`${item.label} Ribo character`} loading="lazy" /><h3>{item.label}</h3><p>{item.description}</p></article>)}</div></section>
    <section className="studio-workspace-card studio-brand-library"><div className="workspace-card-heading"><div><span className="studio-overline">Authentic reference expansion</span><h2>Product worlds, one mascot family</h2></div><span className="studio-library-count">10 new roles</span></div><div className="studio-character-gallery studio-reference-gallery">{referenceCollection.map((item) => <article key={item.id} data-family={item.family}><span className="studio-character-signal">{item.family}</span><img className="mini-ribo" src={`/assets/ribo/collections/${item.id}.webp`} alt={`${item.label} ${item.family} mascot`} loading="lazy" /><h3>{item.label}</h3><p>{item.description}</p></article>)}</div></section>
    <section className="studio-workspace-card studio-brand-library"><div className="workspace-card-heading"><div><span className="studio-overline">Inner-page companions</span><h2>Context-aware guides</h2></div><span className="studio-library-count">06 roles</span></div><div className="studio-character-gallery studio-reference-gallery">{innerPageRoles.map((item) => <article key={item.id} data-family={item.family}><span className="studio-character-signal">{item.family}</span><img className="mini-ribo" src={`/assets/ribo/inner-pages/${item.id}.webp`} alt={`${item.label} ${item.family} mascot`} loading="lazy" /><h3>{item.label}</h3><p>{item.description}</p></article>)}</div></section>
    <section className="studio-workspace-card studio-brand-library studio-asset-library"><div className="workspace-card-heading"><div><span className="studio-overline">Approved source library</span><h2>Browse, select and reuse</h2></div><span className="studio-library-count">{brandAssets.length.toString().padStart(2, "0")} assets</span></div>
      <div className="studio-asset-filters" role="group" aria-label="Filter brand assets">{["All", "Labs", "LoraHost", "Automate", "Ecosystem", "Scenes", "Archive"].map((family) => <button type="button" key={family} className={assetFamily === family ? "active" : ""} aria-pressed={assetFamily === family} onClick={() => setAssetFamily(family)}>{family}</button>)}</div>
      <div className="studio-asset-grid">{visibleBrandAssets.map((asset) => <article key={asset.id} data-family={asset.family}><div className="studio-asset-preview"><img src={asset.path} alt={`${asset.family} ${asset.label}`} loading="lazy" /></div><span>{asset.family} · {asset.type}</span><h3>{asset.label}</h3><p>{asset.use}</p><div className="studio-asset-actions"><button type="button" onClick={() => copyAssetPath(asset.path)}>{copiedAsset === asset.path ? <Check size={13} /> : <Copy size={13} />}{copiedAsset === asset.path ? "Copied" : "Copy path"}</button><a href={asset.path} download><Download size={13} /> Download</a></div></article>)}</div>
    </section>
  </>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="studio-empty"><Circle size={10} /> {text}</div>;
}
