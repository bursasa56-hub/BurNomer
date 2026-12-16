import { useEffect, useRef, useState } from 'react';
import type { SupportMessageInfo, SupportThreadInfo } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { useInnerBack } from '../../navigation';
import { ChatLog } from '../../components/ChatLog';
import { IconArrowLeft } from '../../components/Icons';
import { haptic } from '../../telegram';
import { errorText } from './ui';

function formatWhen(ms: number): string {
  return new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Owner's support inbox: one row per player conversation → the conversation
 *  itself with a reply box. Both poll while the section is open */
export function AdminSupportScreen() {
  const { setError } = useStore();
  const [inbox, setInbox] = useState<{ threads: SupportThreadInfo[]; unread: number } | null>(null);
  const [threadUserId, setThreadUserId] = useState<number | null>(null);
  const [messages, setMessages] = useState<SupportMessageInfo[] | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const names = useRef(new Map<number, string>());

  // Telegram BackButton inside a conversation → back to the inbox
  useInnerBack(threadUserId !== null, () => setThreadUserId(null));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await api.adminSupportThreads();
        if (!alive) return;
        setInbox(res);
        for (const t of res.threads) names.current.set(t.userId, t.username ? `@${t.username}` : `Игрок ${t.userId}`);
      } catch {
        // keep the previous list
      }
    };
    void load();
    const t = setInterval(() => void load(), 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (threadUserId === null) {
      setMessages(null);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const res = await api.adminSupportThread(threadUserId);
        if (alive) setMessages(res.messages);
      } catch (e) {
        if (alive) setError(errorText(e, 'Не удалось загрузить обращение'));
      }
    };
    void load();
    void api.adminSupportRead(threadUserId).catch(() => {});
    const t = setInterval(() => void load(), 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [threadUserId, setError]);

  const send = async () => {
    const trimmed = reply.trim();
    if (threadUserId === null || !trimmed || sending) return;
    setSending(true);
    try {
      await api.adminSupportReply(threadUserId, trimmed);
      setReply('');
      haptic('success');
      const res = await api.adminSupportThread(threadUserId);
      setMessages(res.messages);
    } catch (e) {
      setError(errorText(e, 'Не удалось отправить'));
    } finally {
      setSending(false);
    }
  };

  if (threadUserId !== null) {
    return (
      <div className="screen support-screen">
        <div className="chat-thread-head">
          <button className="section-back" onClick={() => setThreadUserId(null)}>
            <IconArrowLeft size={16} />
            К обращениям
          </button>
          <div className="chat-thread-name">{names.current.get(threadUserId) ?? `Игрок ${threadUserId}`}</div>
        </div>
        <ChatLog messages={messages} own="admin" emptyText="Нет сообщений" />
        <div className="chat-input-row">
          <input
            className="chat-input"
            value={reply}
            maxLength={2000}
            placeholder="Ответ игроку…"
            disabled={sending}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button
            className={`btn btn-primary btn-mini ${sending ? 'is-loading' : ''}`}
            disabled={sending || reply.trim().length === 0}
            onClick={() => void send()}
          >
            ОТПРАВИТЬ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-section">
      <div className="screen-title">ПОДДЕРЖКА</div>
      <div className="screen-sub">
        {inbox ? (inbox.unread > 0 ? `Непрочитанных: ${inbox.unread}` : 'Непрочитанных нет') : 'Загрузка…'}
      </div>

      {inbox === null ? (
        <div className="empty-note">Загрузка…</div>
      ) : inbox.threads.length === 0 ? (
        <div className="empty-note">Обращений пока нет</div>
      ) : (
        <div className="card support-inbox">
          {inbox.threads.map((t) => (
            <button
              key={t.userId}
              className={`inbox-row ${t.unread > 0 ? 'unread' : ''}`}
              onClick={() => {
                haptic('light');
                setThreadUserId(t.userId);
              }}
            >
              <img
                className="lb-avatar"
                src={`/api/avatar/${t.userId}`}
                alt=""
                onError={(ev) => {
                  ev.currentTarget.style.display = 'none';
                }}
              />
              <span className="inbox-text">
                <b>{t.username ? `@${t.username}` : `Игрок ${t.userId}`}</b>
                <span>
                  {t.last.sender === 'admin' ? 'Вы: ' : ''}
                  {t.last.text ?? '📷 Фото'}
                </span>
              </span>
              <span className="inbox-meta">
                <span className="inbox-time">{formatWhen(t.last.createdAt)}</span>
                {t.unread > 0 && <span className="menu-badge">{t.unread}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
