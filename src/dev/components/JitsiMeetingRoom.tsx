import { useEffect, useRef, useState } from "react";
import {
  Captions, Check, Copy, ExternalLink, Film, Hand, LayoutGrid, Lock,
  MessageSquare, Mic, MicOff, MonitorUp, PhoneOff, Radio, Shield,
  Sparkles, Users, Video, VideoOff, VolumeX, Waves,
} from "lucide-react";

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (
      domain: string,
      options: Record<string, unknown>,
    ) => JitsiExternalApiInstance;
  }
}

interface JitsiExternalApiInstance {
  executeCommand: (command: string, ...args: unknown[]) => void;
  addListener: (event: string, listener: (payload: Record<string, unknown>) => void) => void;
  dispose: () => void;
  getNumberOfParticipants?: () => number;
}

export interface JitsiMeetingRoomProps {
  roomName: string;
  title: string;
  domain: string;
  displayName: string;
  email?: string;
  avatarUrl?: string;
  jwt?: string;
  onLeave: () => void;
}

const loadedScripts = new Map<string, Promise<void>>();

function loadExternalApi(domain: string): Promise<void> {
  if (window.JitsiMeetExternalAPI) return Promise.resolve();
  const cleanDomain = domain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const src = `https://${cleanDomain}/external_api.js`;
  const existing = loadedScripts.get(src);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Unable to load Jitsi External API from ${src}`));
    document.head.appendChild(script);
  });
  loadedScripts.set(src, promise);
  return promise;
}

export function JitsiMeetingRoom({
  roomName,
  title,
  domain,
  displayName,
  email,
  avatarUrl,
  jwt,
  onLeave,
}: JitsiMeetingRoomProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<JitsiExternalApiInstance | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [audioMuted, setAudioMuted] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [tileView, setTileView] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [lobbyEnabled, setLobbyEnabled] = useState(false);
  const [noiseSuppressed, setNoiseSuppressed] = useState(true);
  const [recording, setRecording] = useState(false);
  const [participants, setParticipants] = useState(1);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [passInput, setPassInput] = useState("");
  const [copied, setCopied] = useState(false);

  const cleanDomain = domain.replace(/^https?:\/\//, "").replace(/\/+$/, "") || "meet.jit.si";
  const directUrl = `https://${cleanDomain}/${encodeURIComponent(roomName)}`;

  useEffect(() => {
    let disposed = false;
    setStatus("loading");
    setErrorMsg("");

    loadExternalApi(cleanDomain)
      .then(() => {
        if (disposed || !containerRef.current || !window.JitsiMeetExternalAPI) return;
        containerRef.current.innerHTML = "";

        const api = new window.JitsiMeetExternalAPI(cleanDomain, {
          roomName,
          parentNode: containerRef.current,
          width: "100%",
          height: "100%",
          ...(jwt ? { jwt } : {}),
          userInfo: {
            displayName,
            ...(email ? { email } : {}),
          },
          configOverwrite: {
            prejoinPageEnabled: true,
            startWithAudioMuted: false,
            startWithVideoMuted: false,
            enableLobbyChat: true,
            enableWelcomePage: false,
            disableDeepLinking: true,
            enableNoiseSuppression: true,
            breakoutRooms: { hideAddRoomButton: false, hideAutoAssignButton: false },
            toolbarButtons: [
              "microphone", "camera", "desktop", "fullscreen", "fodeviceselection",
              "hangup", "profile", "chat", "recording", "livestreaming", "etherpad",
              "sharedvideo", "settings", "raisehand", "videoquality", "filmstrip",
              "feedback", "stats", "shortcuts", "tileview", "select-background",
              "download", "help", "mute-everyone", "mute-video-everyone", "security",
              "closedcaptions", "participants-pane", "whiteboard", "polls", "reactions",
            ],
          },
          interfaceConfigOverwrite: {
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
            APP_NAME: "Lorapok Office Meet",
            NATIVE_APP_NAME: "Lorapok Office",
            PROVIDER_NAME: "Lorapok Labs",
          },
        });

        apiRef.current = api;
        setStatus("ready");
        if (avatarUrl) api.executeCommand("avatarUrl", avatarUrl);

        const syncCount = () => {
          if (typeof api.getNumberOfParticipants === "function") {
            setParticipants(Math.max(1, api.getNumberOfParticipants()));
          }
        };

        api.addListener("videoConferenceJoined", syncCount);
        api.addListener("participantJoined", syncCount);
        api.addListener("participantLeft", syncCount);
        api.addListener("audioMuteStatusChanged", (p) => setAudioMuted(Boolean(p.muted)));
        api.addListener("videoMuteStatusChanged", (p) => setVideoMuted(Boolean(p.muted)));
        api.addListener("screenSharingStatusChanged", (p) => setSharing(Boolean(p.on)));
        api.addListener("tileViewChanged", (p) => setTileView(Boolean(p.enabled)));
        api.addListener("raiseHandUpdated", (p) => setHandRaised(Boolean(p.handRaised)));
        api.addListener("recordingStatusChanged", (p) => setRecording(Boolean(p.on)));
        api.addListener("readyToClose", () => onLeave());
      })
      .catch((err) => {
        if (!disposed) {
          setStatus("error");
          setErrorMsg(err instanceof Error ? err.message : "Failed to initialize Jitsi room.");
        }
      });

    return () => {
      disposed = true;
      try {
        apiRef.current?.dispose();
      } catch {
        // ignore
      }
      apiRef.current = null;
    };
  }, [cleanDomain, roomName, displayName, email, avatarUrl, jwt, onLeave]);

  useEffect(() => {
    if (status !== "ready") return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const cmd = (name: string, ...args: unknown[]) => {
    try {
      apiRef.current?.executeCommand(name, ...args);
    } catch {
      // ignore
    }
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <div className="dev-card" style={{ padding: "1rem", display: "grid", gap: "0.85rem" }}>
      {/* Room Header & Live Telemetry */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <div>
          <div className="dev-kicker" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Radio size={13} /> IN-APP JITSI CONFERENCE · {cleanDomain.toUpperCase()}
          </div>
          <h3 style={{ margin: "0.25rem 0 0", fontSize: "1.1rem" }}>{title}</h3>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
          <span className="dev-pill"><Users size={13} /> {participants} online</span>
          <span className="dev-pill">{formatDuration(elapsedSec)}</span>
          {recording && <span className="dev-pill" style={{ background: "rgba(239,68,68,0.18)", color: "#fca5a5" }}>● REC</span>}
          <button
            type="button"
            className="dev-btn dev-btn-ghost dev-btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(directUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy invite"}
          </button>
          <a className="dev-btn dev-btn-ghost dev-btn-sm" href={directUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Pop out
          </a>
          <button type="button" className="dev-btn dev-btn-sm" style={{ background: "#dc2626", color: "#fff" }} onClick={() => { cmd("hangup"); onLeave(); }}>
            <PhoneOff size={13} /> Leave
          </button>
        </div>
      </div>

      {/* Jitsi IFrame Controls (External API) */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", padding: "0.6rem", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleAudio")}>
          {audioMuted ? <MicOff size={14} /> : <Mic size={14} />} {audioMuted ? "Unmute" : "Mute"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleVideo")}>
          {videoMuted ? <VideoOff size={14} /> : <Video size={14} />} {videoMuted ? "Start Cam" : "Stop Cam"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleShareScreen")}>
          <MonitorUp size={14} /> {sharing ? "Stop Share" : "Share Screen"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleTileView")}>
          <LayoutGrid size={14} /> {tileView ? "Speaker View" : "Tile View"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleRaiseHand")}>
          <Hand size={14} /> {handRaised ? "Lower Hand" : "Raise Hand"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleChat")}>
          <MessageSquare size={14} /> Chat
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleParticipantsPane", true)}>
          <Users size={14} /> People
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleFilmStrip")}>
          <Film size={14} /> Filmstrip
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleVirtualBackgroundDialog")}>
          <Sparkles size={14} /> Background
        </button>
        <button
          type="button"
          className="dev-btn dev-btn-ghost dev-btn-sm"
          onClick={() => {
            const next = !noiseSuppressed;
            setNoiseSuppressed(next);
            cmd("setNoiseSuppressionEnabled", { enabled: next });
          }}
        >
          <Waves size={14} /> {noiseSuppressed ? "Noise Suppr: On" : "Noise Suppr: Off"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("toggleSubtitles")}>
          <Captions size={14} /> Subtitles
        </button>
        <button
          type="button"
          className="dev-btn dev-btn-ghost dev-btn-sm"
          onClick={() => {
            const next = !lobbyEnabled;
            setLobbyEnabled(next);
            cmd("toggleLobby", next);
          }}
        >
          <Shield size={14} /> {lobbyEnabled ? "Lobby: On" : "Lobby: Off"}
        </button>
        <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => cmd("muteEveryone", "audio")}>
          <VolumeX size={14} /> Mute All
        </button>
        <button
          type="button"
          className="dev-btn dev-btn-ghost dev-btn-sm"
          onClick={() => {
            if (recording) cmd("stopRecording", "file");
            else cmd("startRecording", { mode: "file" });
          }}
        >
          <Radio size={14} /> {recording ? "Stop Rec" : "Record (Jibri)"}
        </button>
        <form
          style={{ display: "inline-flex", gap: 4, alignItems: "center", marginLeft: "auto" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!passInput.trim()) return;
            cmd("password", passInput.trim());
            setPassInput("");
          }}
        >
          <input
            type="password"
            value={passInput}
            onChange={(e) => setPassInput(e.target.value)}
            placeholder="Set room passcode"
            style={{ width: 140, padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
          />
          <button type="submit" className="dev-btn dev-btn-ghost dev-btn-sm" title="Lock room with passcode">
            <Lock size={13} /> Lock
          </button>
        </form>
      </div>

      {/* Embedded Jitsi Conference Stage */}
      {status === "error" ? (
        <div className="office-projects__notice" role="alert">
          <strong>Unable to embed Jitsi from {cleanDomain}:</strong> {errorMsg}.{" "}
          <a href={directUrl} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
            Open {roomName} in a new tab
          </a>{" "}
          or switch Jitsi host domain to <code>meet.jit.si</code>.
        </div>
      ) : (
        <div
          ref={containerRef}
          style={{
            width: "100%",
            height: "min(68vh, 660px)",
            minHeight: 440,
            borderRadius: 12,
            overflow: "hidden",
            background: "#07090d",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
        />
      )}
    </div>
  );
}
