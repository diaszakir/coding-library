import { LibraryError } from '@/lib/local-library.mjs';
import { checkLocalRequest, localJson } from '@/lib/local-request';
import { authEnabled, login, members, register, requireAccount, sessionCookie, setMemberStatus, setRegistration } from '@/lib/auth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
function failure(error: unknown) { return error instanceof LibraryError ? Response.json({ error: error.message }, { status: error.status }) : Response.json({ error: 'Не удалось выполнить операцию' }, { status: 400 }); }
function checkEnabled() { if (!authEnabled()) throw new LibraryError('Авторизация выключена', 404); }
export async function GET(request: Request) {
  try { checkLocalRequest(request); checkEnabled(); requireAccount(request, true); return Response.json(members(), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    checkLocalRequest(request, true); checkEnabled(); const input = await localJson(request);
    switch (input.action) {
      case 'login': return Response.json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie(request, await login(input.email, input.password)) } });
      case 'logout': return Response.json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie(request, '') } });
      case 'register': await register(input.email, input.password); return Response.json({ ok: true });
      case 'set-status': requireAccount(request, true); setMemberStatus(input.id, input.status); return Response.json(members());
      case 'set-registration': requireAccount(request, true); setRegistration(input.open); return Response.json(members());
      default: throw new LibraryError('Неизвестная операция');
    }
  } catch (error) { return failure(error); }
}
