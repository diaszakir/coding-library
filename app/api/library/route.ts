import { createLibraryStore, LibraryError, contentHash } from '@/lib/local-library.mjs';
import { checkLocalRequest, localJson } from '@/lib/local-request';
import { requireAccount } from '@/lib/auth';
import { zip } from '@/lib/zip';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Folder browsing and import read the server's disk, so other devices on the network may not use them.
const serverFolders = new Set(['folders', 'preview', 'import']);
// These answers contain server paths or the whole library.
const ownerReads = new Set(['backup', 'folders', 'note']);
function onlyThisComputer(loopback: boolean, action: unknown) { if (!loopback && serverFolders.has(action as string)) throw new LibraryError('Импорт папок доступен только на компьютере с сервером', 403); }
function failure(error: unknown) { return Response.json({ error: error instanceof Error ? error.message : 'Не удалось выполнить операцию' }, { status: error instanceof LibraryError ? error.status : 400 }); }
export async function GET(request: Request) {
  try {
    const loopback = checkLocalRequest(request);
    const url = new URL(request.url); const action = url.searchParams.get('action');
    const account = requireAccount(request, ownerReads.has(action as string)); const store = createLibraryStore();
    onlyThisComputer(loopback, action);
    if (action === 'backup') return new Response(zip(store.backup()), { headers: { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store' } });
    let result;
    if (action === 'folders') result = store.folders(url.searchParams.get('path'));
    else if (action === 'note') { const note = store.note(url.searchParams.get('id'),url.searchParams.get('language')); result = { ...note, hash: contentHash(note.text) }; }
    else if (action === 'lesson') result = store.lesson(url.searchParams.get('id'));
    else if (action === 'search') result = store.search(url.searchParams.get('q') || '');
    else {
      const catalog = store.catalog();
      result = !account || account.owner ? catalog : { ...catalog, courses: catalog.courses.map((course: object) => ({ ...course, importedFrom: undefined })), storage: { root: '', inbox: '' }, trash: [] };
    }
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const loopback = checkLocalRequest(request,true); requireAccount(request, true); const input = await localJson(request); onlyThisComputer(loopback, input.action); const store = createLibraryStore();
    let result;
    switch (input.action) {
      case 'preview': result = store.preview(input.path); break;
      case 'import': result = store.importCourse(input); break;
      case 'create': result = store.createCourse(input); break;
      case 'add-note': result = store.addNote(input.id,input.note); break;
      case 'update': result = store.updateCourse(input.id,input); break;
      case 'delete': result = store.deleteCourse(input.id); break;
      case 'restore': result = store.restoreCourse(input.id); break;
      case 'refresh': result = store.refreshCourse(input.id); break;
      case 'save-note': result = store.saveNote(input.id,input.language,input.text,input.hash); break;
      default: throw new LibraryError('Неизвестная операция');
    }
    return Response.json(result);
  } catch (error) { return failure(error); }
}
