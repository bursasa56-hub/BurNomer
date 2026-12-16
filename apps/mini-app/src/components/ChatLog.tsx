import { useEffect, useRef, useState } from 'react';
import type { SupportMessageInfo } from '@burnomer/shared';
import { api } from '../api';

interface ChatLogProps {
  /** null = still loading */
  messages: SupportMessageInfo[] | null;
  /** Whose bubbles sit on the right */
  own: SupportMessageInfo['sender'];
  emptyText: string;
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/** Message list of a support conversation: bubbles, photos (fetched with the
 *  session header → object URLs), tap-to-enlarge, keeps scrolled to the bottom */
export function ChatLog({ messages, own, emptyText }: ChatLogProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const urlsRef = useRef<Record<number, string>>({});
  const requestedRef = useRef(new Set<number>());
  const mountedRef = useRef(true);
  /** Id of the newest message seen so far — to spot a freshly sent own message */
  const lastSeenRef = useRef(0);
  /** Next arriving list opens at the bottom, however long it is */
  const firstLoadRef = useRef(true);
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [viewPhoto, setViewPhoto] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    for (const m of messages ?? []) {
      if (!m.hasPhoto || requestedRef.current.has(m.id)) continue;
      requestedRef.current.add(m.id);
      api
        .supportPhotoUrl(m.id)
        .then((url) => {
          if (!mountedRef.current) {
            // the screen is gone — nobody would revoke this URL
            URL.revokeObjectURL(url);
            return;
          }
          urlsRef.current[m.id] = url;
          setUrls((prev) => ({ ...prev, [m.id]: url }));
        })
        .catch(() => {});
    }
  }, [messages]);

  // object URLs live as long as the document — free them on unmount
  useEffect(
    () => () => {
      for (const url of Object.values(urlsRef.current)) URL.revokeObjectURL(url);
    },
    [],
  );

  // A freshly loaded conversation opens at the bottom; afterwards the list
  // follows new messages only when the player is at (or near) the bottom or
  // when their own message just went out — never yank someone reading older ones
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (messages === null) {
      firstLoadRef.current = true;
      return;
    }
    const newest = messages[messages.length - 1];
    const ownJustArrived = newest !== undefined && newest.sender === own && newest.id > lastSeenRef.current;
    if (newest !== undefined) lastSeenRef.current = newest.id;
    const firstLoad = firstLoadRef.current;
    firstLoadRef.current = false;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (firstLoad || nearBottom || ownJustArrived) el.scrollTop = el.scrollHeight;
  }, [messages, urls, own]);

  return (
    <>
      <div className="chat-list" ref={listRef}>
        {messages === null ? (
          <div className="empty-note">Загрузка…</div>
        ) : messages.length === 0 ? (
          <div className="empty-note chat-empty">{emptyText}</div>
        ) : (
          messages.map((m) => {
            const src = urls[m.id];
            return (
              <div className={`chat-msg ${m.sender === own ? 'mine' : 'theirs'}`} key={m.id}>
                {src && (
                  <img className="chat-photo" src={src} alt="" onClick={() => setViewPhoto(src)} />
                )}
                {m.text && <span className="chat-bubble">{m.text}</span>}
                <span className="chat-time">{formatTime(m.createdAt)}</span>
              </div>
            );
          })
        )}
      </div>
      {viewPhoto && (
        <div className="modal-backdrop chat-photo-view" onClick={() => setViewPhoto(null)}>
          <img src={viewPhoto} alt="" />
        </div>
      )}
    </>
  );
}
