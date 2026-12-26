import { isIP } from 'node:net';
import { LibraryError } from './local-library.mjs';
import { publicUrl } from './auth.ts';

export function checkLocalRequest(request: Request, mutation = false) {
  const host = request.headers.get('host') || '';
  const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
  const address = host.replace(/:\d+$/, '');
  const octets = address.split('.').map(Number);
  const privateAddress = isIP(address) === 4 && (octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168));
  if (!loopback && host !== publicUrl()?.host && !(process.env.DEVLIBRARY_ALLOW_NETWORK === 'true' && privateAddress)) throw new LibraryError('Доступ разрешён только с этого компьютера', 403);
  const origin = request.headers.get('origin');
  if ((mutation && !origin) || (origin && origin !== `http://${host}` && origin !== `https://${host}`)) throw new LibraryError('Запрос должен быть отправлен из локальной библиотеки', 403);
  if (mutation && !request.headers.get('content-type')?.startsWith('application/json')) throw new Error('Ожидается JSON');
  return loopback;
}
export async function localJson(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Пустой запрос');
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 3_000_000) { await reader.cancel(); throw new Error('Запрос превышает 3 МБ'); }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
