import type { Metadata } from 'next';
import { MagicLinkConfirm } from './components/MagicLinkConfirm';
import { pickMagicLinkParams } from './magic-link-params';

export const metadata: Metadata = {
  title: 'Sign in | Dilligent',
  robots: { index: false, follow: false },
};

export default async function MagicLinkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = pickMagicLinkParams(await searchParams);

  return (
    <main className="flex min-h-dvh items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md">
        <MagicLinkConfirm params={params} />
      </div>
    </main>
  );
}
