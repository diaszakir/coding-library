'use client';
import { useEffect, useState } from 'react';
import { authRequest } from '@/components/catalog-provider';
import type { Member } from '@/lib/auth';

type Members = { registration: boolean; users: Member[] };
const statuses = { pending: 'Ждёт решения', active: 'Есть доступ', blocked: 'Доступ закрыт' };
const order = { pending: 0, active: 1, blocked: 2 };
export function MembersPanel() {
  const [data, setData] = useState<Members | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    fetch('/api/auth', { cache: 'no-store' }).then(async response => {
      const payload = await response.json() as Members & { error?: string };
      if (!response.ok) throw new Error(payload.error);
      if (active) setData(payload);
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, []);
  async function send(input: object) {
    setBusy(true); setError('');
    try { setData(await authRequest<Members>(input)); } catch (error) { setError(error instanceof Error ? error.message : 'Не удалось выполнить операцию'); }
    finally { setBusy(false); }
  }
  return <section className="manager-trash members"><h2>Пользователи <span>{data?.users.length}</span></h2>
    <p>Пользователи читают курсы и ведут собственный прогресс. Менять курсы можешь только ты.</p>
    {error && <p className="storage-warning" role="alert">{error}</p>}
    {data && <label><input type="checkbox" checked={data.registration} disabled={busy} onChange={event => void send({ action: 'set-registration', open: event.target.checked })}/>Принимать новые заявки</label>}
    {data && [...data.users].sort((a, b) => order[a.status] - order[b.status]).map(user => <div key={user.id}>
      <span>{user.email}<small>{statuses[user.status]} · {user.verified ? 'почта подтверждена Google' : 'почта не подтверждена'}</small></span>
      <span className="manager-actions">
        {user.status !== 'active' && <button className="secondary-button" disabled={busy} aria-label={`Принять ${user.email}`} onClick={() => void send({ action: 'set-status', id: user.id, status: 'active' })}>Принять</button>}
        {user.status !== 'blocked' && <button className="text-button danger" disabled={busy} aria-label={`${user.status === 'pending' ? 'Отклонить' : 'Закрыть доступ'}: ${user.email}`} onClick={() => void send({ action: 'set-status', id: user.id, status: 'blocked' })}>{user.status === 'pending' ? 'Отклонить' : 'Закрыть доступ'}</button>}
      </span>
    </div>)}
  </section>;
}
