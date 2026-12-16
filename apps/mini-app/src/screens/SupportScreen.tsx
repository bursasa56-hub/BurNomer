import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportMessageInfo } from '@burnomer/shared';
import { api } from '../api';
import { useStore } from '../state';
import { ChatLog } from '../components/ChatLog';
import { IconClose, IconPlus } from '../components/Icons';
import { haptic } from '../telegram';
import { compressImage } from './imageCompress';

const POLL_MS = 4000;

/** Player → support chat: text + optional photo; the owner's answers arrive
 *  here (polled) and as a DM from the bot */
export function SupportScreen() {
  const { setError } = useStore();
  const [messages, setMessages] = useState<SupportMessageInfo[] | null>(null);
  const [text, setText] = useState('');
  /** JPEG data URL of the attached screenshot */
  const [photo, setPhoto] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastReadRef = useRef(0);

  /** `quiet` = background poll: keep the list, no toast on a hiccup */
  const load = useCallback(
    async (quiet: boolean) => {
      try {
        const res = await api.supportThread();
        setMessages(res.messages);
        const newestAdmin = res.messages.reduce((max, m) => (m.sender === 'admin' ? Math.max(max, m.id) : max), 0);
        if (newestAdmin > lastReadRef.current) {
          lastReadRef.current = newestAdmin;
          void api.supportRead().catch(() => {});
        }
      } catch (e) {
        if (quiet) return;
        setError(e instanceof Error ? e.message : 'Не удалось загрузить переписку');
        setMessages([]);
      }
    },
    [setError],
  );

  useEffect(() => {
    void load(false);
    const t = setInterval(() => void load(true), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const pickPhoto = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    try {
      setPhoto(await compressImage(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать фото');
    }
  };

  const send = async () => {
    const trimmed = text.trim();
    if ((!trimmed && !photo) || sending) return;
    setSending(true);
    try {
      await api.supportSend(trimmed, photo);
      setText('');
      setPhoto(null);
      haptic('success');
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отправить');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="screen support-screen">
      <div className="screen-title">ПОДДЕРЖКА</div>
      <div className="screen-sub">Опиши проблему — можно со скриншотом. Ответ придёт сюда и в личку бота</div>

      <ChatLog messages={messages} own="player" emptyText="Напиши, что случилось" />

      {photo && (
        <div className="chat-attach-preview">
          <img src={photo} alt="" />
          <button className="modal-close" onClick={() => setPhoto(null)}>
            <IconClose size={14} />
          </button>
        </div>
      )}

      <div className="chat-input-row">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => void pickPhoto(e.target.files?.[0])}
        />
        <button
          className="chat-attach-btn"
          title="Прикрепить фото"
          aria-label="Прикрепить фото"
          disabled={sending}
          onClick={() => fileRef.current?.click()}
        >
          <IconPlus size={18} />
        </button>
        <input
          className="chat-input"
          value={text}
          maxLength={2000}
          placeholder="Опиши проблему…"
          disabled={sending}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          className={`btn btn-primary btn-mini ${sending ? 'is-loading' : ''}`}
          disabled={sending || (!text.trim() && !photo)}
          onClick={() => void send()}
        >
          ОТПРАВИТЬ
        </button>
      </div>
    </div>
  );
}
