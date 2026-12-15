import type { ReactNode } from 'react';
import { IconClose } from '../../components/Icons';

interface AdminConfirmModalProps {
  title: string;
  /** Short facts shown above the buttons */
  lines?: ReactNode[];
  confirmLabel: string;
  /** Red destructive button (default) or green primary */
  danger?: boolean;
  busy?: boolean;
  onConfirm(): void;
  onCancel(): void;
  children?: ReactNode;
}

/** Confirmation dialog shared by every destructive admin action */
export function AdminConfirmModal({
  title,
  lines = [],
  confirmLabel,
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
  children,
}: AdminConfirmModalProps) {
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <div className="modal-backdrop" onClick={cancel}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={cancel}>
          <IconClose size={14} />
        </button>
        <div className="modal-head">{title}</div>
        {(lines.length > 0 || children) && (
          <div className="admin-reset-preview">
            {lines.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
            {children}
          </div>
        )}
        <div className="card-actions">
          <button
            className={`btn ${danger ? 'admin-reset-btn' : 'btn-primary'} ${busy ? 'is-loading' : ''}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button className="btn btn-keep" disabled={busy} onClick={onCancel}>
            ОТМЕНА
          </button>
        </div>
      </div>
    </div>
  );
}
