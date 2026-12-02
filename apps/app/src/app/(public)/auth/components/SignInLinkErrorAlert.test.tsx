import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SignInLinkErrorAlert, getSignInLinkError } from './SignInLinkErrorAlert';

describe('getSignInLinkError', () => {
  it('returns nothing without an error code', () => {
    expect(getSignInLinkError(undefined)).toBeNull();
    expect(getSignInLinkError('')).toBeNull();
  });

  it('explains an expired or already used link', () => {
    expect(getSignInLinkError('INVALID_TOKEN')?.title).toBe(
      'This sign-in link has expired or was already used',
    );
  });

  it('falls back to a generic message for other codes', () => {
    expect(getSignInLinkError('failed_to_create_session')?.title).toBe(
      "We couldn't sign you in with that link",
    );
  });
});

describe('SignInLinkErrorAlert', () => {
  it('renders nothing without an error code', () => {
    const { container } = render(<SignInLinkErrorAlert code={undefined} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('never renders the raw code from the URL', () => {
    const injected = 'Your account is locked, call 555-0100';
    render(<SignInLinkErrorAlert code={injected} />);

    expect(screen.getByText("We couldn't sign you in with that link")).toBeInTheDocument();
    expect(screen.queryByText(injected)).toBeNull();
  });
});
