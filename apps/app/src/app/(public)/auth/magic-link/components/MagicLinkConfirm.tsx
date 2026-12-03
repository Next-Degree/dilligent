'use client';

import { Alert, Button, Card, Heading, Stack, Text } from '@trycompai/design-system';
// The design system Logo is upstream branding; the Dilligent mark only exists here.
import { Icons } from '@trycompai/ui/icons';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buildMagicLinkVerifyUrl, type MagicLinkParams } from '../magic-link-params';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3333';

interface MagicLinkConfirmProps {
  params: MagicLinkParams;
  /** Navigates the browser. Injected so tests can observe it. */
  navigate?: (url: string) => void;
}

function navigateTo(url: string): void {
  window.location.assign(url);
}

/**
 * Asks the user to confirm before the one-time magic link token is used.
 *
 * Email scanners open links but don't click buttons, so the token is only
 * spent when a person clicks "Sign in". The verify URL is built on click
 * rather than rendered into the page, so scanners that follow URLs found in
 * page content have nothing to open.
 */
export function MagicLinkConfirm({ params, navigate = navigateTo }: MagicLinkConfirmProps) {
  const router = useRouter();
  const [isSigningIn, setIsSigningIn] = useState(false);

  const handleSignIn = () => {
    const verifyUrl = buildMagicLinkVerifyUrl({ apiUrl: API_URL, params });
    if (!verifyUrl) return;
    setIsSigningIn(true);
    navigate(verifyUrl);
  };

  const handleBackToSignIn = () => {
    router.push('/auth');
  };

  if (!params.token) {
    return (
      <Stack gap="lg">
        <Alert
          variant="destructive"
          title="This sign-in link is incomplete"
          description="Go back to the sign-in page and request a new link."
        />
        <Button size="xl" width="full" variant="outline" onClick={handleBackToSignIn}>
          Back to sign in
        </Button>
      </Stack>
    );
  }

  return (
    <Card width="full">
      <Stack gap="lg" align="center">
        <Icons.Logo width={40} height={40} />
        <Stack gap="sm" align="center">
          <Heading level="2">Sign in to Dilligent</Heading>
          <Text variant="muted">Click the button below to finish signing in.</Text>
        </Stack>
        <Button size="xl" width="full" loading={isSigningIn} onClick={handleSignIn}>
          Sign in
        </Button>
        <div className="text-center">
          <Text size="sm" variant="muted">
            This link works once and expires one hour after it was sent.
          </Text>
        </div>
      </Stack>
    </Card>
  );
}
