import { useCallback, useEffect, useState } from 'react';
import { formatMoney, type AdminBroadcastResult, type BroadcastTemplateInfo } from '@burnomer/shared';
import { api } from '../../api';
import { useStore } from '../../state';
import { IconClose } from '../../components/Icons';
import { haptic } from '../../telegram';
import { AdminConfirmModal } from './AdminConfirmModal';
import { errorText } from './ui';

export function AdminBroadcastSection() {
  const { setError } = useStore();
  const [recipients, setRecipients] = useState<number | null>(null);
  const [broadcastText, setBroadcastText] = useState('');
  const [attachButton, setAttachButton] = useState(false);
  const [templates, setTemplates] = useState<BroadcastTemplateInfo[]>([]);
  const [pendingBroadcast, setPendingBroadcast] = useState<{ text: string; attachButton: boolean } | null>(null);
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<AdminBroadcastResult | null>(null);

  // Auto-broadcast schedule
  const [scheduleText, setScheduleText] = useState('');
  const [scheduleTime, setScheduleTime] = useState('12:00');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState<{ text: string; timeHm: string; enabled: boolean } | null>(null);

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
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  const confirmBroadcast = async () => {
    if (!pendingBroadcast || broadcastBusy) return;
    setBroadcastBusy(true);
    try {
      const res = await api.adminBroadcast(pendingBroadcast.text, pendingBroadcast.attachButton);
      haptic('success');
      setBroadcastResult(res);
      setBroadcastText('');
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
      <div className="screen-sub">Сообщения всем игрокам, шаблоны и авторассылка</div>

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
          maxLength={3500}
          rows={4}
          value={broadcastText}
          onChange={(e) => {
            setBroadcastText(e.target.value);
            setBroadcastResult(null);
          }}
        />
        <label className="admin-check">
          <input type="checkbox" checked={attachButton} onChange={(e) => setAttachButton(e.target.checked)} />
          <span>Добавить кнопку «Открыть BurNomer» под постом</span>
        </label>
        <div className="admin-broadcast-meta">
          {broadcastText.length}/3500 · получателей: {recipients ?? '—'}
        </div>
        <div className="admin-broadcast-actions">
          <button
            className={`btn btn-primary ${broadcastBusy ? 'is-loading' : ''}`}
            disabled={broadcastBusy || broadcastText.trim().length === 0}
            onClick={() => {
              haptic('light');
              setPendingBroadcast({ text: broadcastText.trim(), attachButton });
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
            <>Кнопка мини-аппа: <b>{pendingBroadcast.attachButton ? 'да' : 'нет'}</b></>,
            'Текст:',
          ]}
        >
          <span className="admin-broadcast-preview-text">{pendingBroadcast.text}</span>
        </AdminConfirmModal>
      )}
    </div>
  );
}
