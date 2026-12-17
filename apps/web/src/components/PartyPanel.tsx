"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@ssa/ui";
import type { PartyClientEvent, PartyMessageDTO, PartyServerEvent, PartyStateDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { PartyIcon, CloseIcon } from "./icons";

const REACTIONS = ["❤️", "😂", "🔥", "😮", "😢", "👏", "🎉", "💀", "👀", "💯"];
const MAX_MESSAGES = 200;
const MAX_CHAT = 300;

export interface HostSyncSignal {
  positionSec: number;
  isPlaying: boolean;
  nonce: number;
}

export interface PartyPanelProps {
  party: PartyStateDTO;
  profileId: string;
  hostSync: HostSyncSignal | null;
  onState: (state: PartyStateDTO) => void;
  onRemoteSync: (positionSec: number, isPlaying: boolean) => void;
  onReaction: (emoji: string, displayName: string) => void;
  onLeave: () => void;
}

type ConnectionState = "connecting" | "live" | "reconnecting" | "closed";

export function PartyPanel({ party, profileId, hostSync, onState, onRemoteSync, onReaction, onLeave }: PartyPanelProps) {
  const toast = useToast();
  const [state, setState] = useState<PartyStateDTO>(party);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [messages, setMessages] = useState<PartyMessageDTO[]>(party.messages);
  const [draft, setDraft] = useState("");
  const [errorLine, setErrorLine] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ending, setEnding] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const attemptsRef = useRef(0);
  const reconnectRef = useRef<number | null>(null);
  const closedByUsRef = useRef(false);
  const onStateRef = useRef(onState);
  const onRemoteSyncRef = useRef(onRemoteSync);
  const onReactionRef = useRef(onReaction);
  onStateRef.current = onState;
  onRemoteSyncRef.current = onRemoteSync;
  onReactionRef.current = onReaction;

  const isHost = state.hostProfileId === profileId;
  const memberNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const member of state.members) names.set(member.profileId, member.displayName);
    return names;
  }, [state.members]);

  const appendMessage = useCallback((message: PartyMessageDTO) => {
    setMessages((current) => {
      if (current.some((entry) => entry.id === message.id)) return current;
      return [...current, message].slice(-MAX_MESSAGES);
    });
  }, []);

  const send = useCallback((event: PartyClientEvent): boolean => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }, []);

  const connect = useCallback(() => {
    if (closedByUsRef.current) return;
    setConnection((current) => (current === "live" ? current : attemptsRef.current > 0 ? "reconnecting" : "connecting"));
    let socket: WebSocket;
    try {
      socket = new WebSocket(api.partySocketUrl(state.code, profileId));
    } catch {
      setConnection("reconnecting");
      reconnectRef.current = window.setTimeout(connect, 2000);
      return;
    }
    socketRef.current = socket;

    socket.onopen = () => {
      attemptsRef.current = 0;
      setConnection("live");
      setErrorLine(null);
      send({ type: "resync" });
    };

    socket.onmessage = (event) => {
      let payload: PartyServerEvent;
      try {
        payload = JSON.parse(String(event.data)) as PartyServerEvent;
      } catch {
        return;
      }
      switch (payload.type) {
        case "state": {
          setState(payload.state);
          setMessages(payload.state.messages.slice(-MAX_MESSAGES));
          onStateRef.current(payload.state);
          return;
        }
        case "sync": {
          if (payload.by === profileId) return;
          setState((current) => ({ ...current, positionSec: payload.positionSec, isPlaying: payload.isPlaying }));
          onRemoteSyncRef.current(payload.positionSec, payload.isPlaying);
          return;
        }
        case "chat": {
          appendMessage(payload.message);
          return;
        }
        case "reaction": {
          onReactionRef.current(payload.emoji, payload.displayName);
          const line: PartyMessageDTO = {
            id: `reaction-${payload.at}-${Math.random().toString(36).slice(2, 8)}`,
            profileId: null,
            displayName: payload.displayName,
            body: payload.emoji,
            kind: "reaction",
            createdAt: new Date(payload.at || Date.now()).toISOString()
          };
          appendMessage(line);
          return;
        }
        case "system": {
          const line: PartyMessageDTO = {
            id: `system-${payload.at}-${Math.random().toString(36).slice(2, 8)}`,
            profileId: null,
            displayName: "SSA",
            body: payload.body,
            kind: "system",
            createdAt: new Date(payload.at || Date.now()).toISOString()
          };
          appendMessage(line);
          return;
        }
        case "error": {
          setErrorLine(payload.message);
          toast.error(payload.message);
          return;
        }
        default:
          return;
      }
    };

    socket.onclose = (event) => {
      if (socketRef.current === socket) socketRef.current = null;
      if (closedByUsRef.current) {
        setConnection("closed");
        return;
      }
      const fatal = event.code === 4401 || event.code === 4403 || event.code === 4404;
      if (fatal) {
        closedByUsRef.current = true;
        setConnection("closed");
        setErrorLine(event.reason || "This party is no longer available.");
        return;
      }
      attemptsRef.current += 1;
      setConnection("reconnecting");
      const delay = Math.min(8000, 800 * attemptsRef.current);
      reconnectRef.current = window.setTimeout(connect, delay);
    };

    socket.onerror = () => {
      // onclose handles the reconnect.
    };
  }, [appendMessage, profileId, send, state.code, toast]);

  useEffect(() => {
    closedByUsRef.current = false;
    attemptsRef.current = 0;
    connect();
    return () => {
      closedByUsRef.current = true;
      if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        socket.onclose = null;
        socket.onmessage = null;
        socket.onerror = null;
        try {
          socket.close(1000, "leaving");
        } catch {
          // already closed
        }
      }
    };
    // Reconnect only when the party code or the active profile changes.
  }, [connect]);

  // Host playback -> WS sync.
  useEffect(() => {
    if (!hostSync) return;
    send({ type: "sync", positionSec: hostSync.positionSec, isPlaying: hostSync.isPlaying });
  }, [hostSync, send]);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  const submitChat = (event: React.FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    if (body.length > MAX_CHAT) {
      toast.error(`Keep messages under ${MAX_CHAT} characters`);
      return;
    }
    if (!send({ type: "chat", body })) {
      toast.error("Chat is reconnecting — try again in a second");
      return;
    }
    setDraft("");
  };

  const react = (emoji: string) => {
    if (!send({ type: "reaction", emoji })) {
      toast.error("Chat is reconnecting — try again in a second");
    }
  };

  const copyInvite = async () => {
    const url = `${window.location.origin}/watch-party?code=${state.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy the invite link");
    }
  };

  const endParty = async () => {
    setEnding(true);
    try {
      await api.endParty(state.code, profileId);
      closedByUsRef.current = true;
      toast.toast("Watch party ended");
      onLeave();
    } catch (cause) {
      toast.error((cause as Error).message || "Could not end the party");
    } finally {
      setEnding(false);
    }
  };

  return (
    <aside className="ssa-party" aria-label="Watch party">
      <div className="ssa-party__head">
        <div className="ssa-party__head-row">
          <h3>
            <PartyIcon size={18} /> Watch party
          </h3>
          <div className="ssa-inline" style={{ gap: 4 }}>
            <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => void copyInvite()}>
              {copied ? "Copied!" : "Copy invite"}
            </button>
            {isHost ? (
              <button type="button" className="ssa-iconbtn" aria-label="End party" title="End party" onClick={() => void endParty()} disabled={ending}>
                <CloseIcon size={16} />
              </button>
            ) : (
              <button type="button" className="ssa-iconbtn" aria-label="Leave party panel" title="Leave" onClick={onLeave}>
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        </div>
        <div className="ssa-party__head-row">
          <span className="ssa-party__code" aria-label={`Room code ${state.code}`}>
            {state.code}
          </span>
          <span className="ssa-party__status">
            <span className={`ssa-party__dot ${connection === "live" ? "is-live" : ""}`} aria-hidden="true" />
            {connection === "live" ? "Live" : connection === "connecting" ? "Connecting…" : connection === "reconnecting" ? "Reconnecting…" : "Disconnected"}
            {" · "}
            {state.members.length} watching
          </span>
        </div>
        <div className="ssa-party__members">
          {state.members.map((member) => (
            <span key={member.id} className={`ssa-party__member ${member.role === "host" ? "is-host" : ""}`} title={member.role === "host" ? "Host controls playback" : "Guest"}>
              {member.displayName}
              {member.role === "host" ? " · host" : ""}
            </span>
          ))}
        </div>
        {errorLine ? <p className="ssa-error-text" role="status">{errorLine}</p> : null}
        {!isHost ? <p className="ssa-hint">The host controls play, pause and seek. You can chat and react.</p> : null}
      </div>

      <div className="ssa-party__messages" ref={listRef} aria-live="polite" aria-label="Party chat">
        {messages.length === 0 ? <p className="ssa-hint">No messages yet. Say hi.</p> : null}
        {messages.map((message) => {
          if (message.kind === "system") {
            return (
              <div key={message.id} className="ssa-party__msg ssa-party__msg--system">
                {message.body}
              </div>
            );
          }
          if (message.kind === "reaction") {
            const name = message.displayName;
            return (
              <div key={message.id} className="ssa-party__msg ssa-party__msg--system">
                {name} reacted {message.body}
              </div>
            );
          }
          return (
            <div key={message.id} className="ssa-party__msg">
              <strong>{memberNames.get(message.profileId ?? "") ?? message.displayName}</strong>
              {message.body}
            </div>
          );
        })}
      </div>

      <div className="ssa-party__reactions" role="group" aria-label="Send a reaction">
        {REACTIONS.map((emoji) => (
          <button key={emoji} type="button" className="ssa-party__reaction" aria-label={`React with ${emoji}`} onClick={() => react(emoji)}>
            {emoji}
          </button>
        ))}
      </div>

      <form className="ssa-party__form" onSubmit={submitChat}>
        <label className="ssa-sr-only" htmlFor="party-chat-input">
          Message the party
        </label>
        <input
          id="party-chat-input"
          className="ssa-input"
          placeholder="Say something…"
          value={draft}
          maxLength={MAX_CHAT}
          autoComplete="off"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="ssa-btn ssa-btn--primary ssa-btn--sm" disabled={draft.trim().length === 0}>
          Send
        </button>
      </form>
    </aside>
  );
}
