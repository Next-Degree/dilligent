import { Alert } from '@trycompai/design-system';

interface SignInLinkError {
  title: string;
  description: string;
}

const INVALID_TOKEN_ERROR: SignInLinkError = {
  title: 'This sign-in link has expired or was already used',
  description: 'Enter your email below to get a new link.',
};

const GENERIC_ERROR: SignInLinkError = {
  title: "We couldn't sign you in with that link",
  description: 'Enter your email below to get a new link.',
};

/**
 * Maps the `error` code better-auth adds to the sign-in page URL to fixed
 * copy. The raw code is never rendered, since anyone can put text in the URL.
 */
export function getSignInLinkError(code: string | undefined): SignInLinkError | null {
  if (!code) return null;
  if (code === 'INVALID_TOKEN') return INVALID_TOKEN_ERROR;
  return GENERIC_ERROR;
}

export function SignInLinkErrorAlert({ code }: { code: string | undefined }) {
  const error = getSignInLinkError(code);
  if (!error) return null;

  return <Alert variant="destructive" title={error.title} description={error.description} />;
}
