import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  MAGIC_LINK_PAGE_CSP,
  renderIncompleteLinkPage,
  renderMagicLinkConfirmPage,
} from './magic-link-confirm-page';
import { getAppUrl, pickMagicLinkParams } from './magic-link-confirm-url';
import { Public } from './public.decorator';

/**
 * The page magic link emails point at (see magic-link-confirm-url.ts).
 *
 * A browser page, not an API resource: it is excluded from OpenAPI and MCP,
 * needs no auth (the recipient isn't signed in yet) and has no permission to
 * check. Opening it never uses the token; only the user's form submit does.
 * Throttling is skipped because email scanners open it too, and behind a
 * proxy every visitor can share one IP.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller({ path: 'auth/magic-link', version: '1' })
export class MagicLinkConfirmController {
  @Get()
  show(@Req() req: Request, @Res() res: Response): void {
    const params = pickMagicLinkParams(req.query);
    const html = params.token
      ? renderMagicLinkConfirmPage(params)
      : renderIncompleteLinkPage({ signInUrl: `${getAppUrl()}/auth` });

    res
      .status(200)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': MAGIC_LINK_PAGE_CSP,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
      })
      .send(html);
  }
}
