# GitHub Actions Workflows

## Workflow Overview

### Pull Request Checks

| Workflow | Runs on | Purpose |
| --- | --- | --- |
| [Build](workflows/build.yml) | PRs and pushes to `main` or `dev` | Build the packages and apps |
| [API tests](workflows/api-tests.yml) | All PRs | API test suite |
| [Security Regression](workflows/security-regression.yml) | All PRs, pushes to `main` | Security regression tests and workflow policy checks |
| [Security regressions](workflows/security-regressions.yml) | All PRs, pushes to `main` | Authorization regressions, and every migration against an empty database |
| [Semgrep](workflows/semgrep.yml) | PRs and pushes to `main`, weekly | Static analysis |
| [Validate framework seed catalog](workflows/validate-seed.yml) | PRs that change `packages/db/prisma/seed` | Check the seed data |

### Production Deploys

These run on every push to `main`, which means after a PR merges.

| Workflow | Purpose |
| --- | --- |
| [Database Migrations Main](workflows/database-migrations-main.yml) | Apply migrations to the **production** database |
| [Deploy API to Trigger.dev (prod)](workflows/trigger-api-tasks-deploy-main.yml) | Deploy the API's background tasks |
| [Deploy to Trigger.dev (prod)](workflows/trigger-tasks-deploy-main.yml) | Deploy the app's background tasks |
| [Release](workflows/release.yml) | release-please release PR, tags and changelog |

Railway deploys the apps separately. It does not wait for the migration workflow, so check that the migration passed after merging a PR that contains one.

### Staging Deploys

These run on pushes to `dev`: [Database Migrations Dev](workflows/database-migrations-dev.yml), [Deploy API to Trigger.dev (staging)](workflows/trigger-api-tasks-deploy-dev.yml) and [Deploy to Trigger.dev (staging)](workflows/trigger-tasks-deploy-dev.yml).

Old test workflows, including the E2E one, are in `workflows_disabled` and do not run.

## Quick Commands

### Run Tests Locally

```bash
# API tests
cd apps/api && npx jest src/<module> --passWithNoTests

# App tests
cd apps/app
npx vitest run            # Unit tests only
bun run test:all          # All app tests
bun run test:e2e          # E2E tests only
bun run test:e2e:headed   # E2E with browser visible
```

### Debug Failed Tests

Run these from `apps/app`:

```bash
# View test results locally
bun run test:e2e:report

# Debug specific test
bun run test:e2e:debug

# Run specific test file
npx vitest run specific-test.spec.ts
bunx playwright test specific-e2e.spec.ts
```

## Merging to `main`

A PR needs one approval and can only be squash merged.

## Secrets

### Production

Add these to the `dilligent-pickle-prod / production` environment under Settings → Environments. It only accepts runs from `main`.

- `DATABASE_URL_PROD` - Production database connection
- `TRIGGER_ACCESS_TOKEN_API` - Trigger.dev token for the API's tasks
- `TRIGGER_ACCESS_TOKEN_APP` - Trigger.dev token for the app's tasks

**Never add these as repository secrets.** A workflow on any branch can read those. A job that needs a production secret must set `environment: "dilligent-pickle-prod / production"`.

### Staging

- `DATABASE_URL_DEV` - Development database connection, a repository secret

The staging Trigger.dev workflows also expect `TRIGGER_ACCESS_TOKEN_API` and `TRIGGER_ACCESS_TOKEN_APP`, which they can no longer read. Give them their own staging tokens before using `dev` again.

### Optional

- `DISCORD_WEBHOOK_URL` - Release notifications
- `GH_TOKEN` - GitHub PAT for release-please. Falls back to `GITHUB_TOKEN`, but then the release PR gets no CI runs and release notifications don't fire

## Troubleshooting

### Tests Pass Locally but Fail in CI

- Check environment variables
- Verify database migrations are up to date
- Look for timezone-dependent tests
- Check for hardcoded ports/URLs

### Slow Test Runs

- Review parallelization settings
- Check cache hit rates in logs
- Consider splitting large test files
- Use more specific path filters

### Flaky Tests

- Add proper wait conditions
- Avoid time-dependent assertions
- Mock external services
- Use data-testid attributes

## Contributing

When adding new workflows:

1. Follow existing naming patterns
2. Add path filters to avoid unnecessary runs
3. Use caching for dependencies
4. Set appropriate timeouts
5. Pin actions to a full commit SHA
6. Update this README
