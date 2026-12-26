import crypto from 'node:crypto';
import { LibraryError } from '@/lib/local-library.mjs';
import { checkLocalRequest } from '@/lib/local-request';
import { authEnabled, cookie, cookieValue, googleEmail, googleEnabled, requestOrigin, sessionCookie, signInWithGoogle } from '@/lib/auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const STATE_COOKIE = 'devlibrary_oauth_state';
const PATH = '/api/auth/google';
function redirect(location: string, cookies: string[]) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 302, headers });
}
// One address both starts the sign-in and receives Google's answer.
export async function GET(request: Request) {
  try {
    checkLocalRequest(request);
    if (!authEnabled() || !googleEnabled()) throw new LibraryError('Вход через Google не настроен', 404);
    const params = new URL(request.url).searchParams;
    const redirectUri = `${requestOrigin(request)}${PATH}`;
    if (!params.has('state')) {
      const state = crypto.randomBytes(32).toString('hex');
      const query = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', state, prompt: 'select_account' });
      return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${query}`, [cookie(request, STATE_COOKIE, state, 600, PATH)]);
    }
    const clearState = cookie(request, STATE_COOKIE, '', 0, PATH);
    try {
      const code = params.get('code');
      if (!code || params.get('state') !== cookieValue(request, STATE_COOKIE)) return redirect('/?signin=failed', [clearState]);
      const result = signInWithGoogle(await googleEmail(code, redirectUri));
      return 'token' in result ? redirect('/', [clearState, sessionCookie(request, result.token)]) : redirect(`/?signin=${result.reason}`, [clearState]);
    } catch (error) { console.error('Google sign-in failed:', error); return redirect('/?signin=failed', [clearState]); }
  } catch (error) { return error instanceof LibraryError ? Response.json({ error: error.message }, { status: error.status }) : Response.json({ error: 'Не удалось войти' }, { status: 500 }); }
}
