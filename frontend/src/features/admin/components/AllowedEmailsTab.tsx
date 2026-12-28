import { Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ALLOWED_DOMAIN_AT } from '@/shared/lib/config';
import { Button, ConfirmModal, Input } from '@/shared/ui';
import { formatAdminError } from '../api';
import { useAllowedEmails, useCreateAllowedEmail, useDeleteAllowedEmail } from '../hooks';

export interface AllowedEmailsTabProps {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('uk-UA');
}

export function AllowedEmailsTab({ onNotify }: AllowedEmailsTabProps) {
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const listQuery = useAllowedEmails(true);
  const createMut = useCreateAllowedEmail();
  const deleteMut = useDeleteAllowedEmail();

  const items = listQuery.data ?? [];

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await createMut.mutateAsync({ email: email.trim(), note: note.trim() });
      setEmail('');
      setNote('');
      onNotify('success', `Email «${created.email}» додано до whitelist.`);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteMut.mutateAsync(pendingDelete);
      onNotify('success', `Email «${pendingDelete}» видалено.`);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setPendingDelete(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <div className="flex flex-col gap-1 pb-0.5">
        <h2 className="m-0 font-sans text-[13px] font-semibold tracking-[-0.01em] text-text-main">
          Whitelist зовнішніх пошт{' '}
          <span className="font-mono text-xs font-normal text-text-dim tabular-nums">
            ({items.length})
          </span>
        </h2>
        <p className="m-0 font-sans text-xs text-text-muted">
          Дозволяє вхід запрошеним викладачам поза доменом{' '}
          <code className="font-mono">{ALLOWED_DOMAIN_AT}</code>.
        </p>
      </div>

      <form
        className="flex flex-col gap-2.5 rounded-[10px] border border-border-glass bg-bg-surface p-3.5 sm:flex-row sm:items-end"
        onSubmit={handleAdd}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1 font-sans text-xs font-medium text-text-muted">
          <label htmlFor="whitelist-email">Email *</label>
          <Input
            id="whitelist-email"
            mono
            type="email"
            required
            placeholder="guest.teacher@gmail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 font-sans text-xs font-medium text-text-muted">
          <label htmlFor="whitelist-note">Примітка</label>
          <Input
            id="whitelist-note"
            placeholder="Запрошений викладач EBD"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" disabled={createMut.isPending} className="shrink-0">
          <Plus size={13} strokeWidth={2} />
          <span>Додати</span>
        </Button>
      </form>

      <div className="max-h-[calc(100vh-380px)] min-h-[180px] overflow-auto rounded-[10px] border border-border-glass bg-bg-surface">
        <table className="w-full min-w-[520px] border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-bg-panel-solid">
            <tr className="h-8 border-b border-border-glass bg-bg-panel-solid font-sans text-[11px] font-medium tracking-[0.02em] text-text-dim uppercase">
              <th className="px-3">Email</th>
              <th className="px-3">Примітка</th>
              <th className="px-3">Додано</th>
              <th className="px-3 text-right">Дії</th>
            </tr>
          </thead>
          <tbody>
            {listQuery.isLoading ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center font-sans text-xs text-text-dim">
                  Завантаження...
                </td>
              </tr>
            ) : listQuery.isError ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-3 py-6 text-center font-sans text-xs text-[var(--status-danger-fg)]"
                >
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <span>Не вдалося завантажити whitelist.</span>
                    <Button variant="outline" size="sm" onClick={() => void listQuery.refetch()}>
                      Спробувати ще раз
                    </Button>
                  </div>
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center font-sans text-xs text-text-dim">
                  Whitelist порожній — доступ лише для {ALLOWED_DOMAIN_AT}.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr
                  key={item.email}
                  className="h-9 border-b border-border-subtle text-xs transition-colors last:border-b-0 hover:bg-bg-surface-hover"
                >
                  <td className="px-3 font-mono text-text-main">{item.email}</td>
                  <td className="px-3 font-sans text-text-muted">{item.note || '—'}</td>
                  <td className="px-3 font-mono text-[11px] text-text-dim tabular-nums">
                    {formatDate(item.created_at)}
                  </td>
                  <td className="px-3 text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 hover:text-[var(--status-danger-fg)]"
                      title="Видалити з whitelist"
                      aria-label="Видалити з whitelist"
                      onClick={() => setPendingDelete(item.email)}
                    >
                      <Trash2 size={13} strokeWidth={1.75} />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Видалити з whitelist?"
        description={
          pendingDelete
            ? `Email «${pendingDelete}» більше не зможе увійти на платформу (якщо не ${ALLOWED_DOMAIN_AT}).`
            : ''
        }
        confirmLabel="Видалити"
        pending={deleteMut.isPending}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
