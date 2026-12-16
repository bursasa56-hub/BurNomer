import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AdminBroadcastResult,
  BroadcastMediaInfo,
  BroadcastMediaKind,
  BroadcastTemplateInfo,
} from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { IconClose } from '../../components/Icons';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { compressImage } from '../imageCompress';
import { errorText } from './ui';

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

const PHOTO_LIMIT = 1024; // Telegram caption limit when a media is attached

export function AdminBroadcastSection() {
  const { setError } = useStore();
  const [recipients, setRecipients] = useState<number | null>(null);
  const [broadcastText, setBroadcastText] = useState('');
  const [attachButton, setAttachButton] = useState(false);
  const [templates, setTemplates] = useState<BroadcastTemplateInfo[]>([]);
  const [pendingBroadcast, setPendingBroadcast] = useState<
    { text: string; attachButton: boolean; media: BroadcastMediaInfo | null } | null
  >(null);
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<AdminBroadcastResult | null>(null);

  // ---------- media library ----------
  const [media, setMedia] = useState<BroadcastMediaInfo | null>(null);
  const [library, setLibrary] = useState<BroadcastMediaInfo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<BroadcastMediaKind | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<BroadcastMediaInfo | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const requestedThumbsRef = useRef(new Set<number>());
  const thumbsRef = useRef<Record<number, string>>({});
  const mountedRef = useRef(true);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});

  // Auto-broadcast schedule
  const [scheduleText, setScheduleText] = useState('');
  const [scheduleTime, setScheduleTime] = useState('12:00');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState<{ text: string; timeHm: string; enabled: boolean } | null>(null);

  const textLimit = media ? PHOTO_LIMIT : 3500;

  const load = useCallback(async () => {
    try {
      const [stats, t, sch] = await Promise.all([api.adminStats(), api.adminTemplates(), api.adminSchedule()]);
      setRecipients(stats.users);
      setTemplates(t.templates);
      if (sch.schedule) {
        setScheduleText(sch.schedule.text);
        setScheduleTime(sch.schedule.timeHm);
        setScheduleEnabled(sch.schedule.enabled);
        setScheduleSaved(sch.schedule);
      }
    } catch (e) {
      setError(errorText(e, 'Ошибка загрузки'));
    }
    try {
      setLibrary((await api.adminBroadcastMediaList()).media);
    } catch {
      // the library is optional
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const url of Object.values(thumbsRef.current)) URL.revokeObjectURL(url);
    };
  }, []);

  // photo previews of the library (fetched with the session header → object URLs)
  useEffect(() => {
    for (const m of library) {
      if (m.kind !== 'photo' || requestedThumbsRef.current.has(m.id)) continue;
      requestedThumbsRef.current.add(m.id);
      api
        .adminBroadcastMediaThumb(m.id)
        .then((url) => {
          if (!mountedRef.current) {
            URL.revokeObjectURL(url);
            return;
          }
          thumbsRef.current[m.id] = url;
          setThumbs((prev) => ({ ...prev, [m.id]: url }));
        })
        .catch(() => {});
    }
  }, [library]);

  const attach = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file || uploading) return;
    const kind: BroadcastMediaKind = file.type.startsWith('video/') ? 'video' : 'photo';
    setUploading(true);
    setUploadingKind(kind);
    try {
      const dataUrl = kind === 'photo' ? await compressImage(file) : await readAsDataUrl(file);
      const saved = await api.adminBroadcastMediaUpload(kind, dataUrl);
      setMedia(saved);
      setLibrary((prev) => [saved, ...prev]);
      // with media the text is the caption — keep it within the caption limit
      setBroadcastText((t) => (t.length > PHOTO_LIMIT ? t.slice(0, PHOTO_LIMIT) : t));
      haptic('success');
      setError(
        kind === 'photo'
          ? '📷 Фото прикреплено — копия отправлена тебе в личку'
          : '🎬 Видео прикреплено — копия отправлена тебе в личку',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить файл');
    } finally {
      setUploading(false);
      setUploadingKind(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteCandidate) return;
    try {
      await api.adminBroadcastMediaDelete(deleteCandidate.id);
      haptic('light');
      setLibrary((prev) => prev.filter((m) => m.id !== deleteCandidate.id));
      if (media?.id === deleteCandidate.id) setMedia(null);
      setDeleteCandidate(null);
    } catch (e) {
      setError(errorText(e, 'Ошибка удаления'));
    }
  };

  const confirmBroadcast = async () => {
    if (!pendingBroadcast || broadcastBusy) return;
    setBroadcastBusy(true);
    try {
      const res = await api.adminBroadcast(pendingBroadcast.text, pendingBroadcast.attachButton, pendingBroadcast.media?.id);
      haptic('success');
      setBroadcastResult(res);
      setBroadcastText('');
      setMedia(null);
      setPendingBroadcast(null);
      await load();
    } catch (e) {
      setError(errorText(e, 'Ошибка рассылки'));
      setPendingBroadcast(null);
    } finally {
      setBroadcastBusy(false);
    }
  };

  const saveTemplate = async () => {
    const text = broadcastText.trim();
    if (text.length === 0) return;
    try {
      await api.adminCreateTemplate(text, attachButton);
      haptic('light');
      await load();
    } catch (e) {
      setError(errorText(e, 'Ошибка сохранения'));
    }
  };

  const removeTemplate = async (id: number) => {
    try {
      await api.adminDeleteTemplate(id);
      haptic('light');
      await load();
    } catch (e) {
      setError(errorText(e, 'Ошибка удаления'));
    }
  };

  const saveSchedule = async () => {
    if (scheduleBusy) return;
    setScheduleBusy(true);
    try {
      const res = await api.adminSetSchedule(scheduleText, scheduleTime, scheduleEnabled);
      haptic('success');
      if (res.schedule) setScheduleSaved(res.schedule);
    } catch (e) {
      setError(errorText(e, 'Ошибка сохранения'));
    } finally {
      setScheduleBusy(false);
    }
  };

  return (
    <div className="admin-section">
      <div className="screen-title">РАССЫЛКА</div>
      <div className="screen-sub">Сообщения всем игрокам: текст, фото или видео</div>

      <div className="card admin-broadcast">
        <div className="modal-head">РАССЫЛКА ВСЕМ ИГРОКАМ</div>

        {templates.length > 0 && (
          <>
            <div className="admin-tpl-head">ШАБЛОНЫ</div>
            <div className="admin-tpl-list">
              {templates.map((t) => (
                <div className="admin-tpl-row" key={t.id}>
                  <button
                    className="admin-tpl-chip"
                    onClick={() => {
                      setBroadcastText(t.text);
                      setAttachButton(t.attachButton);
                      setBroadcastResult(null);
                    }}
                  >
                    {t.text.length > 42 ? `${t.text.slice(0, 42)}…` : t.text}
                    {t.attachButton && <span className="admin-tpl-btn-flag">кнопка</span>}
                  </button>
                  <button className="admin-promo-del" title="Удалить шаблон" onClick={() => void removeTemplate(t.id)}>
                    <IconClose size={12} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <textarea
          className="admin-broadcast-text"
          placeholder="Текст сообщения для всех игроков…"
          maxLength={textLimit}
          rows={4}
          value={broadcastText}
          onChange={(e) => {
            setBroadcastText(e.target.value);
            setBroadcastResult(null);
          }}
        />

        <div className="admin-media-row">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/mp4"
            hidden
            onChange={(e) => void attach(e.target.files?.[0])}
          />
          {media === null ? (
            <>
              <button
                className="btn btn-keep btn-mini"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                📷 ФОТО
              </button>
              <button
                className="btn btn-keep btn-mini"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                title="MP4, до 16 МБ"
              >
                🎬 ВИДЕО
              </button>
              {uploading && (
                <span className="admin-media-uploading">
                  {uploadingKind === 'video' ? 'Загружаю видео — не закрывай…' : 'Загружаю фото…'}
                </span>
              )}
            </>
          ) : (
            <span className="admin-media-chip">
              {media.kind === 'photo' ? '📷 Фото' : '🎬 Видео'}
              <button className="admin-media-chip-del" title="Открепить" onClick={() => setMedia(null)}>
                <IconClose size={11} />
              </button>
            </span>
          )}
          {media !== null && (
            <span className="admin-media-note">текст станет подписью к медиа — до {PHOTO_LIMIT} символов</span>
          )}
        </div>

        {library.length > 0 && (
          <div className="admin-media-lib">
            <div className="admin-tpl-head">МЕДИАТЕКА ({library.length})</div>
            <div className="admin-media-lib-row">
              {library.map((m) => (
                <span key={m.id} className={`admin-media-lib-item ${media?.id === m.id ? 'attached' : ''}`}>
                  <button
                    className="admin-media-lib-pick"
                    title={m.kind === 'photo' ? 'Прикрепить фото' : 'Прикрепить видео'}
                    onClick={() => {
                      haptic('light');
                      setMedia(m);
                      setBroadcastText((t) => (t.length > PHOTO_LIMIT ? t.slice(0, PHOTO_LIMIT) : t));
                    }}
                  >
                    {m.kind === 'video' ? '🎬' : thumbs[m.id] ? <img src={thumbs[m.id]} alt="" /> : '📷'}
                  </button>
                  <button className="admin-promo-del" title="Удалить" onClick={() => setDeleteCandidate(m)}>
                    <IconClose size={10} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <label className="admin-check">
          <input type="checkbox" checked={attachButton} onChange={(e) => setAttachButton(e.target.checked)} />
          <span>Добавить кнопку «Открыть BurNomer» под постом</span>
        </label>
        <div className="admin-broadcast-meta">
          {broadcastText.length}/{textLimit} · получателей: {recipients ?? '—'}
        </div>
        <div className="admin-broadcast-actions">
          <button
            className={`btn btn-primary ${broadcastBusy ? 'is-loading' : ''}`}
            disabled={broadcastBusy || uploading || (!media && broadcastText.trim().length === 0)}
            onClick={() => {
              haptic('light');
              setPendingBroadcast({ text: broadcastText.trim(), attachButton, media });
            }}
          >
            ОТПРАВИТЬ
          </button>
          <button
            className="btn btn-keep"
            disabled={broadcastBusy || broadcastText.trim().length === 0}
            onClick={() => void saveTemplate()}
          >
            В ШАБЛОНЫ
          </button>
        </div>
        {broadcastResult && (
          <div className="admin-reset-preview">
            <span>
              ✅ Доставлено: <b>{broadcastResult.sent}</b> из {broadcastResult.total}
            </span>
          </div>
        )}
      </div>

      <div className="card admin-schedule">
        <div className="modal-head">АВТОРАССЫЛКА ПО ВРЕМЕНИ (МСК)</div>
        <div className="season-hint">Авторассылка — только текстом, без медиа</div>
        <textarea
          className="admin-broadcast-text"
          placeholder="Текст авторассылки…"
          maxLength={3500}
          rows={3}
          value={scheduleText}
          onChange={(e) => setScheduleText(e.target.value)}
        />
        <div className="detail-row">
          <span>Время (МСК)</span>
          <input
            className="price-input price-input-modal"
            type="time"
            value={scheduleTime}
            onChange={(e) => setScheduleTime(e.target.value)}
          />
        </div>
        <label className="admin-check">
          <input type="checkbox" checked={scheduleEnabled} onChange={(e) => setScheduleEnabled(e.target.checked)} />
          <span>Включить авторассылку (раз в сутки)</span>
        </label>
        <button
          className={`btn btn-primary ${scheduleBusy ? 'is-loading' : ''}`}
          disabled={scheduleBusy || scheduleText.trim().length === 0}
          onClick={() => void saveSchedule()}
        >
          СОХРАНИТЬ
        </button>
        {scheduleSaved && (
          <div className="admin-reset-preview">
            <span>
              {scheduleSaved.enabled ? '✅ Авторассылка включена' : '⚠️ Авторассылка выключена'} ·{' '}
              <b>{scheduleSaved.timeHm} МСК</b>
            </span>
          </div>
        )}
      </div>

      {pendingBroadcast !== null && (
        <AdminConfirmModal
          title="ОТПРАВИТЬ РАССЫЛКУ?"
          confirmLabel="ОТПРАВИТЬ"
          busy={broadcastBusy}
          onConfirm={() => void confirmBroadcast()}
          onCancel={() => setPendingBroadcast(null)}
          lines={[
            <>Получателей: <b>{recipients ?? 0}</b></>,
            <>
              Медиа: <b>{pendingBroadcast.media ? (pendingBroadcast.media.kind === 'photo' ? '📷 фото' : '🎬 видео') : 'нет'}</b>
            </>,
            <>Кнопка мини-аппа: <b>{pendingBroadcast.attachButton ? 'да' : 'нет'}</b></>,
            'Текст:',
          ]}
        >
          <span className="admin-broadcast-preview-text">{pendingBroadcast.text || '(без подписи)'}</span>
        </AdminConfirmModal>
      )}

      {deleteCandidate && (
        <AdminConfirmModal
          title="УДАЛИТЬ МЕДИА?"
          confirmLabel="УДАЛИТЬ"
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteCandidate(null)}
          lines={[
            <>
              {deleteCandidate.kind === 'photo' ? '📷 Фото' : '🎬 Видео'} от{' '}
              <b>{new Date(deleteCandidate.createdAt).toLocaleDateString('ru-RU')}</b>
            </>,
            'Из прошлых рассылок оно больше не прикрепится.',
          ]}
        />
      )}
    </div>
  );
}
