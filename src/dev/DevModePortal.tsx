// src/dev/DevModePortal.tsx
// The full Lorapok Labs Developer Mode workspace
import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { DevAuthProvider, OfficeGate, useDevAuth } from "./DevAuth";
import AILabsPanel from "./panels/AILabsPanel";
import BlogPanel from "./panels/BlogPanel";
import PlaygroundPanel from "./panels/PlaygroundPanel";
import ProjectsPanel from "./panels/ProjectsPanel";
import PartnersPanel from "./panels/PartnersPanel";
import AdminPanel from "./panels/AdminPanel";
import AnalyticsPanel from "./panels/AnalyticsPanel";
import PromptLibraryPanel from "./panels/PromptLibraryPanel";
import ComparePanel from "./panels/ComparePanel";
import DashboardPanel from "./panels/DashboardPanel";
import ReadmePanel from "./panels/ReadmePanel";
import CommitsPanel from "./panels/CommitsPanel";
import LoLaBoPanel from "./panels/LoLaBoPanel";
import CommerceCatalogPanel from "./panels/CommerceCatalogPanel";
import UserProfilePanel from "./panels/UserProfilePanel";
import { MailboxPanel } from "./panels/MailboxPanel";
import { TeamChatPanel } from "./panels/TeamChatPanel";
import DocumentsPanel from "./panels/DocumentsPanel";
import MicroservicesPanel from "./panels/MicroservicesPanel";
import { getUnreadSummary, type UnreadSummaryResponse } from "../lib/mailboxClient";
import StudioOperationsPanel, { type StudioTool } from "./panels/StudioOperationsPanel";
import { OFFICE_ROLES, PANEL_PERMISSIONS } from "./rbac";
import {
  Hexagon, 
  FileText, 
  Play, 
  Layout, 
  Terminal, 
  FileCode, 
  Zap, 
  Bot, 
  BarChart3,
  Menu,
  X,
  Boxes,
  Users,
  Orbit,
  BadgePercent,
  MessageSquareText,
  Mail,
  Video,
  ListChecks,
  GalleryHorizontalEnd,
  Palette,
  ShieldCheck,
  Handshake,
  ShoppingBag,
  Bell,
  Download,
  Lock,
  Search,
  BookOpen,
  Network
} from "lucide-react";
import "./DevMode.css";


type PanelId = "dashboard" | "profile" | "ai-labs" | "blog" | "playground" | "projects" | "catalog" | "partners" | "readme" | "commits" | "compare" | "prompts" | "admin" | "analytics" | "lolabo" | "documents" | "microservices" | StudioTool;


const devBadgeImage = "/assets/ribo/ribo-focused.webp";

interface NavItem {
  id: PanelId;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  count?: number;
}

const WORKSPACE_ITEMS: NavItem[] = [
  { id: "dashboard", icon: <Orbit size={18} />, label: "Living Studio", badge: "5.0" },
  { id: "content", icon: <FileText size={18} />, label: "Content Desk" },
  { id: "projects", icon: <Boxes size={18} />, label: "Projects" },
  { id: "catalog", icon: <ShoppingBag size={18} />, label: "Commerce Catalog", badge: "12" },
  { id: "partners", icon: <Handshake size={18} />, label: "Partners & Benefits" },
  { id: "team-studio", icon: <Users size={18} />, label: "Team Portfolios" },
  { id: "offers", icon: <BadgePercent size={18} />, label: "Offers" },
  { id: "feedback", icon: <MessageSquareText size={18} />, label: "Feedback" },
];

const TOOL_ITEMS: NavItem[] = [
  { id: "chat", icon: <MessageSquareText size={18} />, label: "Team Chat" },
  { id: "meetings", icon: <Video size={18} />, label: "Meeting Links" },
  { id: "tasks", icon: <ListChecks size={18} />, label: "Task Board" },
  { id: "social", icon: <GalleryHorizontalEnd size={18} />, label: "Social Publisher", badge: "META" },
  { id: "brand", icon: <Palette size={18} />, label: "Brand Gallery" },
];

const SYSTEM_ITEMS: NavItem[] = [
  { id: "ai-labs", icon: <Hexagon size={18} />, label: "AI Laboratory" },
  { id: "microservices", icon: <Network size={18} />, label: "Microservices & DB", badge: "MESH" },
  { id: "prompts", icon: <Terminal size={18} />, label: "Prompt Library" },
  { id: "analytics", icon: <BarChart3 size={18} />, label: "Analytics" },
  { id: "admin", icon: <ShieldCheck size={18} />, label: "Access & Admin" },
  { id: "lolabo", icon: <Bot size={18} />, label: "LoLaBo Agent", badge: "1H" },
];

const ADVANCED_ITEMS: NavItem[] = [
  { id: "blog", icon: <FileText size={18} />, label: "Blog System" },
  { id: "playground", icon: <Play size={18} />, label: "Playground" },
  { id: "compare", icon: <Layout size={18} />, label: "Model Compare" },
  { id: "readme", icon: <FileCode size={18} />, label: "README Studio" },
  { id: "commits", icon: <Zap size={18} />, label: "Commit Stories" },
];

const PANEL_IDS: PanelId[] = [
  "dashboard", "profile", "ai-labs", "blog", "playground", "projects", "catalog", "readme", "commits",
  "compare", "prompts", "admin", "analytics", "lolabo", "documents", "microservices", "content", "partners", "team-studio", "offers",
  "feedback", "mail", "chat", "meetings", "tasks", "social", "brand",
];

function NavItem({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) {
  return (
    <button className={`dev-sidebar-item ${active ? "active" : ""}`} onClick={onClick}>
      <span className="dev-sidebar-icon" style={{ display: 'flex', alignItems: 'center' }}>{item.icon}</span>
      {item.label}
      {item.badge && (
        <span className="dev-sidebar-new" style={{ 
          background: item.badge === 'AI' ? '#f59e0b' : 'var(--dev-amber)',
          color: item.badge === 'AI' ? '#000' : '#000'
        }}>{item.badge}</span>
      )}
      {item.count !== undefined && <span className="dev-sidebar-count">{item.count}</span>}
    </button>
  );
}

function NavGroup({ label, items, activePanel, onSelect, primary = false }: {
  label: string;
  items: NavItem[];
  activePanel: PanelId;
  onSelect: (id: PanelId) => void;
  primary?: boolean;
}) {
  const containsActive = items.some((item) => item.id === activePanel);
  const [expanded, setExpanded] = useState(() => primary || containsActive || !window.matchMedia("(max-width: 1000px)").matches);

  const isExpanded = expanded || containsActive;

  return (
    <section className={`dev-sidebar-group${isExpanded ? " expanded" : ""}`}>
      <button className="dev-sidebar-section" type="button" aria-expanded={isExpanded} onClick={() => setExpanded((value) => !value)}>
        <span>{label}</span><span aria-hidden="true">{isExpanded ? "−" : "+"}</span>
      </button>
      <div className="dev-sidebar-items" hidden={!isExpanded}>
        {items.map((item) => (
          <NavItem key={item.id} item={item} active={activePanel === item.id} onClick={() => onSelect(item.id)} />
        ))}
      </div>
    </section>
  );
}

const PANEL_STORAGE_PREFIX = "lpk_active_panel_";

function readInitialPanel(uid?: string): PanelId {
  try {
    const param = new URLSearchParams(window.location.search).get("panel");
    if (param && PANEL_IDS.includes(param as PanelId)) return param as PanelId;
    const saved = (uid && localStorage.getItem(`${PANEL_STORAGE_PREFIX}${uid}`)) || localStorage.getItem(`${PANEL_STORAGE_PREFIX}last`);
    if (saved && PANEL_IDS.includes(saved as PanelId)) return saved as PanelId;
  } catch {
    // ignore
  }
  return "dashboard";
}

function DevPortalInner({ onClose }: { onClose: () => void }) {
  const { user, signIn, signOut, lockSession, role, can } = useDevAuth();
  const [activePanel, setActivePanel] = useState<PanelId>(() => readInitialPanel(user?.uid));
  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadSummary, setUnreadSummary] = useState<UnreadSummaryResponse>({ totalUnread: 0, byMailbox: {}, recentUnread: [] });
  const [chatUnread, setChatUnread] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [installPrompt, setInstallPrompt] = useState<Event & { prompt: () => Promise<void> } | null>(null);
  const [mailFocusTarget, setMailFocusTarget] = useState<{ mailbox?: string; threadId?: string } | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const motionMode = localStorage.getItem("lorapok-motion-mode-v2");
    document.documentElement.classList.toggle("lp-motion-force", motionMode === "active");
    document.documentElement.classList.toggle("lp-motion-paused", motionMode === "paused");
  }, []);

  useEffect(() => {
    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as Event & { prompt: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    const prevHref = manifestLink?.getAttribute("href") || "/manifest.json";
    if (manifestLink) manifestLink.setAttribute("href", "/office.webmanifest");
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      if (manifestLink) manifestLink.setAttribute("href", prevHref);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCmdOpen((o) => !o);
        setCmdQuery("");
        return;
      }
      if (event.key === "Escape") {
        setSidebarOpen(false);
        setCmdOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    setTimeout(() => setToastVisible(false), 2400);
  };
  void showToast;

  const switchPanel = (id: string) => {
    const permission = PANEL_PERMISSIONS[id];
    if (PANEL_IDS.includes(id as PanelId) && (!permission || can(permission))) {
      setActivePanel(id as PanelId);
      setSidebarOpen(false);
      try {
        localStorage.setItem(`${PANEL_STORAGE_PREFIX}last`, id);
        if (user?.uid) localStorage.setItem(`${PANEL_STORAGE_PREFIX}${user.uid}`, id);
        const u = new URL(window.location.href);
        u.searchParams.set("panel", id);
        window.history.replaceState({}, "", u.toString());
      } catch {
        // ignore
      }
    } else if (permission) {
      showToast("That workspace is not included in your current role.");
    }
  };

  const activePermission = PANEL_PERMISSIONS[activePanel];
  const permittedPanel: PanelId = activePermission && !can(activePermission) ? "dashboard" : activePanel;

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      && !document.documentElement.classList.contains("lp-motion-force");
    main.scrollTo({ top: 0, left: 0, behavior: reducedMotion ? "auto" : "smooth" });
  }, [permittedPanel]);

  const renderPanel = () => {
    switch (permittedPanel) {
      case "dashboard": return <DashboardPanel onSwitchPanel={switchPanel} />;
      case "profile": return <UserProfilePanel />;
      case "ai-labs": return <AILabsPanel onSwitchPanel={switchPanel} />;
      case "blog": return <BlogPanel />;
      case "playground": return <PlaygroundPanel />;
      case "projects": return <ProjectsPanel />;
      case "catalog": return <CommerceCatalogPanel onOpenSocial={() => switchPanel("social")} />;
      case "partners": return <PartnersPanel />;
      case "compare": return <ComparePanel />;
      case "prompts": return <PromptLibraryPanel onLoadToPlayground={(text) => {
        localStorage.setItem("lpk_playground_prompt", text);
        switchPanel("playground");
      }} />;
      case "readme": return <ReadmePanel />;
      case "commits": return <CommitsPanel />;
      case "admin": return <AdminPanel />;
      case "lolabo": return <LoLaBoPanel />;
      case "documents": return <DocumentsPanel />;
      case "microservices": return <MicroservicesPanel />;
      case "analytics": return <AnalyticsPanel />;
      case "content":
      case "team-studio":
      case "offers":
      case "feedback":
      case "mail": return <MailboxPanel initialFocus={mailFocusTarget} onUnreadChange={refreshUnread} />;
      case "chat": return <TeamChatPanel onUnreadChange={setChatUnread} />;
      case "meetings":
      case "tasks":
      case "social":
      case "brand": return <StudioOperationsPanel tool={permittedPanel} />;
      default: return <DashboardPanel onSwitchPanel={switchPanel} />;
    }
  };

  const allItemsForBreadcrumb: NavItem[] = [
    { id: "mail", icon: <Mail size={18} />, label: "Mailbox" },
    ...WORKSPACE_ITEMS, ...TOOL_ITEMS, ...SYSTEM_ITEMS, ...ADVANCED_ITEMS,
  ];

  const refreshUnread = React.useCallback(() => {
    if (!user) return;
    getUnreadSummary().then(setUnreadSummary).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refreshUnread();
    const timer = setInterval(refreshUnread, 30_000);
    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === "LORAPOK_MAILBOX_FOCUS") {
        refreshUnread();
        switchPanel("mail");
      }
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }
    return () => {
      clearInterval(timer);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, [user, refreshUnread]);

  const dailyOfficeItems: NavItem[] = [
    { id: "dashboard", icon: <Orbit size={18} />, label: "Office Home" },
    {
      id: "mail",
      icon: <Mail size={18} />,
      label: "Mailbox",
      badge: "E2EE",
      count: unreadSummary.totalUnread > 0 ? unreadSummary.totalUnread : undefined,
    },
    {
      id: "chat",
      icon: <MessageSquareText size={18} />,
      label: "Team Chat",
      count: chatUnread > 0 ? chatUnread : undefined,
    },
    { id: "tasks", icon: <ListChecks size={18} />, label: "Task Board" },
    { id: "meetings", icon: <Video size={18} />, label: "Jitsi Meetings" },
    { id: "documents", icon: <BookOpen size={18} />, label: "Office Documents" },
  ];
  const opsItems: NavItem[] = [
    ...WORKSPACE_ITEMS.filter((i) => i.id !== "dashboard"),
    ...TOOL_ITEMS.filter((i) => !["chat", "tasks", "meetings"].includes(i.id)),
  ];
  const visibleDailyItems = dailyOfficeItems.filter((item) => can(PANEL_PERMISSIONS[item.id]));
  const visibleOpsItems = opsItems.filter((item) => can(PANEL_PERMISSIONS[item.id]));
  const allProviders = ["claude", "openai", "gemini", "mistral", "groq", "cohere"];
  const configuredProviders = allProviders.filter(p => sessionStorage.getItem(`lpk_key_${p}`));
  const visibleSystemItems = SYSTEM_ITEMS.filter((item) => can(PANEL_PERMISSIONS[item.id]));
  const visibleAdvancedItems = ADVANCED_ITEMS.filter((item) => can(PANEL_PERMISSIONS[item.id]));

  return (
    <div className="dev-portal">
      {/* Top Nav */}
      <nav className="dev-nav">
        <div className="dev-nav-inner">
          <button className="dev-mobile-menu" onClick={() => setSidebarOpen((open) => !open)} aria-label="Toggle Studio navigation" aria-expanded={sidebarOpen}>
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="dev-nav-logo">
            <img src={devBadgeImage} alt="Lorapok" className="dev-nav-larva" />
            <span className="dev-logo-wordmark">Lorapok <small>Office</small></span>
            <span className="dev-role-pill">{OFFICE_ROLES[role].label}</span>
          </div>

          <div className="dev-breadcrumb">
            <span className="bc-root">LIVING UNIVERSE</span>
            <span className="bc-sep">/</span>
            <span className="bc-active">
              {(() => {
                const item = allItemsForBreadcrumb.find(i => i.id === permittedPanel);
                return item ? item.label.toUpperCase() : "DASHBOARD";
              })()}
            </span>
          </div>

          <div className="dev-nav-right">
            <button
              type="button"
              className="dev-btn dev-btn-ghost dev-btn-sm"
              onClick={() => { setCmdOpen(true); setCmdQuery(""); }}
              title="Quick Jump (Ctrl+K)"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.75rem" }}
            >
              <Search size={13} /> <span>Search</span> <kbd style={{ opacity: 0.65, fontSize: "0.68rem" }}>⌘K</kbd>
            </button>
            {installPrompt && (
              <button
                type="button"
                className="dev-btn dev-btn-primary dev-btn-sm"
                onClick={() => void installPrompt.prompt()}
                style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.74rem" }}
              >
                <Download size={13} /> Install App
              </button>
            )}
            {user && can("collaborate") && (
              <div className="dev-mail-bell-wrap">
                <button
                  type="button"
                  className="dev-mail-bell"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    refreshUnread();
                  }}
                  title="Incoming encrypted mail notifications"
                  aria-label="Incoming mail notifications"
                >
                  <Bell size={16} />
                  {unreadSummary.totalUnread > 0 && (
                    <span className="dev-mail-bell-badge">{unreadSummary.totalUnread > 99 ? "99+" : unreadSummary.totalUnread}</span>
                  )}
                </button>
                {notifOpen && (
                  <div className="dev-mail-popover">
                    <div className="dev-mail-popover-head">
                      <strong>Incoming Mail ({unreadSummary.totalUnread})</strong>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          switchPanel("mail");
                        }}
                      >
                        Open Mailbox
                      </button>
                    </div>
                    {unreadSummary.recentUnread.length === 0 ? (
                      <div className="dev-mail-popover-empty">All caught up — no unread messages.</div>
                    ) : (
                      <div className="dev-mail-popover-list">
                        {unreadSummary.recentUnread.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="dev-mail-popover-item"
                            onClick={() => {
                              setMailFocusTarget({ mailbox: item.mailbox, threadId: item.threadId });
                              setNotifOpen(false);
                              switchPanel("mail");
                            }}
                          >
                            <div className="dev-mail-popover-row">
                              <strong>{item.senderAddress}</strong>
                              <span>{new Date(item.receivedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                            <small>To: {item.mailbox} • Encrypted</small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {configuredProviders.length > 0 && (
              <button className="dev-nav-provider" onClick={() => switchPanel("ai-labs")} style={{ padding: '0 10px', minWidth: 'auto' }}>
                <span className="dev-provider-dot" />
              </button>
            )}
            {user ? (
              <button 
                className="dev-nav-avatar" 
                onClick={() => switchPanel("profile")} 
                title={user.email || "User Profile"}
                style={{ display: "flex", alignItems: "center", justifyContent: "center", color: "var(--dev-green)" }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </button>
            ) : (
              <button className="dev-nav-avatar" onClick={signIn} title="Sign in to access user profile">
                <span style={{ fontSize: "0.75rem" }}>🔑</span>
              </button>
            )}
            {user && (
              <button
                className="dev-btn dev-btn-ghost dev-btn-sm"
                onClick={lockSession}
                title="Lock Office (require PIN)"
                style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.72rem" }}
              >
                <Lock size={13} /> Lock
              </button>
            )}
            {user && (
              <button 
                className="dev-btn dev-btn-ghost dev-btn-sm" 
                onClick={signOut} 
                style={{ fontFamily: "var(--dev-font-mono)", fontSize: "0.72rem", color: "var(--dev-red)" }}
              >
                Sign Out
              </button>
            )}
            <button className="dev-btn dev-btn-ghost dev-btn-sm dev-exit-button" onClick={onClose} title="Back to public site" style={{ fontFamily: "var(--dev-font-mono)", fontSize: "0.72rem" }}>
              ← Public site
            </button>
          </div>
        </div>
      </nav>

      {/* Layout */}
      <div className="dev-layout">
        {/* Sidebar */}
        <button className={`dev-sidebar-backdrop ${sidebarOpen ? "visible" : ""}`} onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />
        <aside className={`dev-sidebar ${sidebarOpen ? "open" : ""}`}>
          <div className="dev-sidebar-intro"><span>Lorapok Labs Office</span><p>Mail, chat, tasks, and operations in one native workspace.</p></div>
          {visibleDailyItems.length > 0 && <NavGroup label="Daily Office" items={visibleDailyItems} activePanel={permittedPanel} onSelect={switchPanel} primary />}
          {visibleOpsItems.length > 0 && <NavGroup label="Operations & Publishing" items={visibleOpsItems} activePanel={permittedPanel} onSelect={switchPanel} />}
          {visibleSystemItems.length > 0 && <NavGroup label="Admin & AI" items={visibleSystemItems} activePanel={permittedPanel} onSelect={switchPanel} />}
          {visibleAdvancedItems.length > 0 && <NavGroup label="Developer Tools" items={visibleAdvancedItems} activePanel={permittedPanel} onSelect={switchPanel} />}

          {/* System Status */}
          <div style={{ marginTop: "auto", paddingTop: "2rem" }}>
            <div className="dev-system-status">
              <div className="status-heading"><span /> Workspace status</div>
              <div>Public catalog · live</div>
              <div>Role · {OFFICE_ROLES[role].label}</div>
              <div>{configuredProviders.length} AI provider{configuredProviders.length !== 1 ? "s" : ""} configured</div>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main ref={mainRef} className="dev-main">
          <div className={`dev-panel active${permittedPanel === "mail" || permittedPanel === "chat" ? " dev-panel--wide" : ""}`}>
            <div className="dev-panel-stage" key={permittedPanel}>
              {renderPanel()}
            </div>
          </div>
        </main>
      </div>

      {cmdOpen && (
        <div className="lpk-mb-modal-backdrop" onClick={() => setCmdOpen(false)}>
          <div className="lpk-cmd-palette" onClick={(e) => e.stopPropagation()}>
            <div className="lpk-cmd-head">
              <Search size={16} />
              <input
                autoFocus
                placeholder="Jump to Mailbox, Team Chat, Tasks, Profile, or Admin..."
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
              />
              <button type="button" onClick={() => setCmdOpen(false)}><X size={15} /></button>
            </div>
            <div className="lpk-cmd-list">
              {[...visibleDailyItems, ...visibleOpsItems, ...visibleSystemItems, ...visibleAdvancedItems, { id: "profile" as PanelId, icon: <Lock size={16} />, label: "User Profile & Trusted Devices" }]
                .filter((item) => item.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()))
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="lpk-cmd-item"
                    onClick={() => {
                      switchPanel(item.id);
                      setCmdOpen(false);
                    }}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      <div className={`dev-toast ${toastVisible ? "show" : ""}`}>{toastMsg}</div>
    </div>
  );
}

interface DevModePortalProps {
  onClose: () => void;
}

export default function DevModePortal({ onClose }: DevModePortalProps) {
  return (
    <DevAuthProvider>
      <OfficeGate>
        <DevPortalInner onClose={onClose} />
      </OfficeGate>
    </DevAuthProvider>
  );
}
