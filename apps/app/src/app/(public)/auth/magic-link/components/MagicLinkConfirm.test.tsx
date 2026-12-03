import { fireEvent, render, screen } from '@testing-library/react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useRouter } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MagicLinkConfirm } from './MagicLinkConfirm';

const PARAMS = {
  token: 'tok_123',
  callbackURL: 'https://app.example.com/invite/inv_1',
  errorCallbackURL: 'https://app.example.com/auth?inviteCode=inv_1',
};

describe('MagicLinkConfirm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not use the token until the user clicks Sign in', () => {
    const navigate = vi.fn();

    render(<MagicLinkConfirm params={PARAMS} navigate={navigate} />);

    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the Dilligent logo, not the upstream brand', () => {
    render(<MagicLinkConfirm params={PARAMS} navigate={vi.fn()} />);

    expect(screen.getByRole('img', { name: 'Dilligent' })).toBeInTheDocument();
    expect(screen.queryByText(/comp ai/i)).toBeNull();
  });

  it('does not render the verify URL into the page', () => {
    const { container } = render(<MagicLinkConfirm params={PARAMS} navigate={vi.fn()} />);

    expect(container.innerHTML).not.toContain('/magic-link/verify');
    expect(container.querySelector('a[href*="token"]')).toBeNull();
  });

  it('navigates to the API verify endpoint when Sign in is clicked', () => {
    const navigate = vi.fn();
    render(<MagicLinkConfirm params={PARAMS} navigate={navigate} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(navigate).toHaveBeenCalledTimes(1);
    const url = new URL(navigate.mock.calls[0]?.[0] ?? '');
    expect(url.pathname).toBe('/api/auth/magic-link/verify');
    expect(url.searchParams.get('token')).toBe('tok_123');
    expect(url.searchParams.get('callbackURL')).toBe(PARAMS.callbackURL);
    expect(url.searchParams.get('errorCallbackURL')).toBe(PARAMS.errorCallbackURL);
  });

  it('shows an error and a way back when the link has no token', () => {
    const push = vi.fn<AppRouterInstance['push']>();
    // Start from the global next/navigation mock and capture push.
    const router = { ...useRouter(), push };
    vi.mocked(useRouter).mockReturnValue(router);
    const navigate = vi.fn();
    render(<MagicLinkConfirm params={{}} navigate={navigate} />);

    expect(screen.getByText('This sign-in link is incomplete')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));

    expect(push).toHaveBeenCalledWith('/auth');
    expect(navigate).not.toHaveBeenCalled();
  });
});
