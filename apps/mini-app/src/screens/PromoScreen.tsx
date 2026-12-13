import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../state';
import { IconCheck } from '../components/Icons';
import { haptic } from '../telegram';

export function PromoScreen() {
  const { setError, refresh } = useStore();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const redeem = async () => {
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setSuccess(null);
    try {
      const res = await api.redeemPromo(trimmed);
      haptic('success');
      setSuccess(res.message);
      setCode('');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка активации');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <div className="screen-title">ПРОМОКОД</div>
      <div className="screen-sub">Введите промокод и получите награду</div>

      <div className="card promo-card">
        <input
          className="promo-input"
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
          placeholder="XXXXXXXX"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void redeem();
          }}
        />
        <button
          className={`btn btn-primary btn-daily-claim ${busy ? 'is-loading' : ''}`}
          disabled={busy || code.trim().length < 3}
          onClick={() => void redeem()}
        >
          АКТИВИРОВАТЬ
        </button>

        {success && (
          <div className="promo-success">
            <span className="promo-success-icon">
              <IconCheck size={14} />
            </span>
            {success}
          </div>
        )}
      </div>
    </div>
  );
}
