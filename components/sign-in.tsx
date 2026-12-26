'use client';
import { useState, type FormEvent } from 'react';
import { authRequest } from '@/components/catalog-provider';

const googleResults: Record<string, string> = {
  pending: 'Заявка отправлена. Войти можно будет, когда владелец её примет.',
  blocked: 'Владелец закрыл доступ.',
  closed: 'Регистрация закрыта.',
  failed: 'Не удалось войти через Google. Попробуй ещё раз.',
};
export function SignIn({ google, registration, result }: { google: boolean; registration: boolean; result: string }) {
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState(googleResults[result] || '');
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      await authRequest({ action: registering ? 'register' : 'login', email, password });
      if (!registering) { window.location.reload(); return; }
      setRegistering(false); setPassword('');
      setMessage('Если этой почты ещё нет в списке, заявка отправлена. Войти можно будет, когда владелец её примет.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Не удалось выполнить операцию'); }
    setBusy(false);
  }
  return <main className="course-manager sign-in">
    <form className="manager-form" onSubmit={submit}>
      <h1>{registering ? 'Заявка на регистрацию' : 'Вход в DevLibrary'}</h1>
      {message && <p className="manager-success" role="status">{message}</p>}
      {error && <p className="storage-warning" role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <label>Почта<input type="email" required maxLength={254} autoComplete="username" value={email} onChange={event => setEmail(event.target.value)}/></label>
        <label>Пароль<input type="password" required minLength={registering ? 10 : undefined} maxLength={200} autoComplete={registering ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)}/>{registering && <small>Не меньше 10 символов</small>}</label>
        <div className="manager-actions">
          <button className="primary-button" type="submit">{registering ? 'Отправить заявку' : 'Войти'}</button>
          {google && <a className="secondary-button" href="/api/auth/google">Войти через Google</a>}
        </div>
      </fieldset>
      {(registration || registering) && <button className="text-button" type="button" disabled={busy} onClick={() => { setRegistering(!registering); setError(''); setMessage(''); }}>{registering ? 'У меня уже есть доступ' : 'Зарегистрироваться'}</button>}
    </form>
  </main>;
}
