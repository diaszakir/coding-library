import { cookies } from 'next/headers';
import Library from '@/components/library';
import { CatalogProvider } from '@/components/catalog-provider';
import { SignIn } from '@/components/sign-in';
import { accountFor, authEnabled, googleEnabled, registrationOpen, SESSION_COOKIE } from '@/lib/auth';
export default async function Home({ searchParams }: { searchParams: Promise<{ signin?: string | string[] }> }) {
  // Reading cookies first keeps the page dynamic, so settings come from the running server, not the build.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const account = authEnabled() ? accountFor(token) : null;
  if (authEnabled() && !account) return <SignIn google={googleEnabled()} registration={registrationOpen()} result={String((await searchParams).signin || '')} />;
  return <CatalogProvider account={account}><Library /></CatalogProvider>;
}
