import { getManifest, runAllChecks } from '@trycompai/integration-platform';
import { db } from '@db';
import { logger, tags, task } from '@trigger.dev/sdk';
import { isCheckDisabledForTask } from '../../integration-platform/utils/disabled-task-checks';
import {
  getAccessToken,
  requestValidCredentials,
  type IntegrationCredentialValues,
} from './ensure-valid-credentials';
import {
  runChecksOnServer,
  type RunAllChecksResult,
} from './run-checks-on-server';
import { isActiveDynamicProvider, shouldRunOnServer } from './dynamic-provider';
import { createDirectoryProvider } from '../../integration-platform/utils/directory-provider';
import { createTrainingProvider } from '../../integration-platform/utils/training-provider';
import { decideRunStatus } from '../../integration-platform/utils/task-check-evaluation';

/** Result of running one connection's checks for one task. */
export type TaskCheckRunResult =
  | {
      success: true;
      taskId: string;
      taskTitle: string;
      checksRun: number;
      totalPassing: number;
      totalFindings: number;
      /** Runs stored by this worker, so its parent can tell them from old ones. */
      checkRunIds: string[];
    }
  | { success: false; taskId?: string; error: string };

/**
 * Worker that runs ONE connection's checks for a single task and stores them.
 *
 * It does not set the task's status: several connections can feed the same
 * task, and their workers run in parallel, so each would overwrite the others.
 * Its per-org parent (run-org-integration-checks) sets the status once, after
 * all of them finish, and sends the bundled failure email.
 */
export const runTaskIntegrationChecks = task({
  id: 'run-task-integration-checks',
  maxDuration: 1000 * 60 * 15, // 15 minutes per task
  run: async (payload: {
    taskId: string;
    taskTitle: string;
    connectionId: string;
    providerSlug: string;
    organizationId: string;
    checkIds: string[];
  }): Promise<TaskCheckRunResult> => {
    const {
      taskId,
      taskTitle,
      connectionId,
      providerSlug,
      organizationId,
      checkIds,
    } = payload;

    await tags.add([`org:${organizationId}`]);

    logger.info(`Running integration checks for task "${taskTitle}"`, {
      taskId,
      connectionId,
      provider: providerSlug,
      checkCount: checkIds.length,
    });

    const manifest = getManifest(providerSlug);

    // Dynamic (DB-backed) providers have no manifest in the Trigger.dev runtime,
    // so run their checks ON OUR SERVER (like AWS), where the dynamic-manifest
    // loader has populated the registry. Static providers keep running here.
    const isDynamic = manifest
      ? false
      : await isActiveDynamicProvider(providerSlug);
    const runOnServer = shouldRunOnServer({
      providerSlug,
      hasManifest: !!manifest,
      isActiveDynamic: isDynamic,
    });

    // Only a truly unknown provider (no manifest AND not delegated) is a dead
    // end; dynamic providers are delegated below instead of failing here.
    if (!manifest && !runOnServer) {
      logger.error(`Manifest not found for provider: ${providerSlug}`);
      return { success: false, error: `Manifest not found: ${providerSlug}` };
    }

    // Get connection
    const connection = await db.integrationConnection.findUnique({
      where: { id: connectionId },
    });

    if (!connection || connection.status !== 'active') {
      logger.error(`Connection not found or inactive: ${connectionId}`);
      return { success: false, error: 'Connection not found or inactive' };
    }

    const apiUrl = process.env.BASE_URL || 'http://localhost:3333';

    // Server-delegated checks (AWS + dynamic providers) decrypt credentials and
    // run ON OUR SERVER, so the Trigger-side credential/session preflight is
    // skipped for them — running it would add redundant failure points (a
    // transient preflight error would falsely fail a run that
    // `runChecksOnServer` could have completed). The `&& manifest` is a no-op at
    // runtime (a non-delegated provider always has a manifest by here) that lets
    // TypeScript narrow `manifest` for the in-process branch below.
    let credentials: IntegrationCredentialValues = {};
    let handleTokenRefresh: (() => Promise<string | null>) | undefined;

    if (!runOnServer && manifest) {
      logger.info('Ensuring valid credentials (refreshing if needed)...');
      const credentialsResult = await requestValidCredentials({
        apiUrl,
        connectionId,
        organizationId,
      });

      if (!credentialsResult.success || !credentialsResult.credentials) {
        const errorMessage =
          credentialsResult.error || 'Failed to validate credentials';
        logger.error(errorMessage);

        // If unauthorized, mark connection as error
        if (credentialsResult.status === 401) {
          await db.integrationConnection.update({
            where: { id: connectionId },
            data: {
              status: 'error',
              errorMessage,
            },
          });
        }

        return { success: false, error: errorMessage };
      }
      credentials = credentialsResult.credentials;
      logger.info('Credentials validated successfully');

      handleTokenRefresh = async (): Promise<string | null> => {
        logger.info('Force refreshing OAuth credentials after provider 401...');
        const refreshResult = await requestValidCredentials({
          apiUrl,
          connectionId,
          organizationId,
          forceRefresh: true,
        });

        if (!refreshResult.success || !refreshResult.credentials) {
          logger.error(refreshResult.error || 'Forced token refresh failed');
          return null;
        }

        credentials = refreshResult.credentials;
        return getAccessToken(credentials) ?? null;
      };

      // Validate credentials based on auth type
      if (manifest.auth.type === 'oauth2' && !getAccessToken(credentials)) {
        logger.error(
          `No OAuth access token found for connection: ${connectionId}`,
        );
        return {
          success: false,
          error: 'No OAuth access token found. Please reconnect.',
        };
      }

      if (
        manifest.auth.type === 'custom' &&
        Object.keys(credentials).length === 0
      ) {
        logger.error(
          `No credentials found for custom integration: ${connectionId}`,
        );
        return {
          success: false,
          error: 'No credentials found for custom integration',
        };
      }
    }

    const variables =
      (connection.variables as Record<
        string,
        string | number | boolean | string[] | undefined
      >) || {};

    // Defensive per-task disable filter: the orchestrator already removes
    // disabled checks, but a user may disconnect a check between batching and
    // execution. Re-resolve the disabled set from the just-fetched connection
    // metadata and skip anything that's now disabled. The rest of the flow
    // (lastSyncAt update, task status evaluation, return payload) runs as
    // before — just over the filtered list instead of the original one.
    const effectiveCheckIds = checkIds.filter(
      (id) => !isCheckDisabledForTask(connection.metadata, taskId, id),
    );
    if (effectiveCheckIds.length < checkIds.length) {
      logger.info(
        `Skipping ${
          checkIds.length - effectiveCheckIds.length
        } disabled check(s) for task ${taskId}`,
      );
    }

    // Track overall results across all checks for this task
    let totalFindings = 0;
    let totalPassing = 0;
    const checkRunIds: string[] = [];
    let hasExecutionErrors = false;
    // Run only the checks that apply to this task
    try {
      for (const checkId of effectiveCheckIds) {
        // Server-delegated providers (AWS + dynamic) run ON OUR SERVER so their
        // checks egress our VPC / resolve their DB-backed manifest there.
        // Static providers keep executing here in the Trigger.dev runtime,
        // unchanged. The result shape is identical either way, so all the
        // persistence / status / email logic below is shared.
        let result: RunAllChecksResult;
        try {
          if (runOnServer) {
            result = await runChecksOnServer({
              apiUrl,
              connectionId,
              organizationId,
              checkId,
            });
          } else if (manifest) {
            result = await runAllChecks({
              manifest,
              accessToken: getAccessToken(credentials),
              credentials,
              variables,
              connectionId,
              organizationId,
              checkId, // Run specific check
              onTokenRefresh:
                manifest.auth.type === 'oauth2'
                  ? handleTokenRefresh
                  : undefined,
              directory: createDirectoryProvider({ organizationId }),
              training: createTrainingProvider({ organizationId }),
              logger: {
                info: (msg, data) => logger.info(msg, data),
                warn: (msg, data) => logger.warn(msg, data),
                error: (msg, data) => logger.error(msg, data),
              },
            });
          } else {
            // Unreachable: guarded at the top (no manifest ⇒ runOnServer). Kept
            // so the type checker knows `result` is always assigned.
            throw new Error(`Manifest not found: ${providerSlug}`);
          }
        } catch (error) {
          // Only the server-run path is degraded here. In-process providers run
          // via runAllChecks, which catches per-check failures and returns
          // status:'error' rather than throwing — so a throw on the in-process
          // branch is unexpected and must NOT be silently downgraded. Re-throw
          // it to preserve the pre-change behavior (it propagates to the outer
          // catch and fails the task).
          if (!runOnServer) throw error;

          // Server-run threw, and only on a transport blip (network/non-2xx) —
          // per-check execution errors come back inside the result, not thrown.
          // Record THIS check as errored and keep going so one blip doesn't abort
          // its sibling checks (multiple checks share a task) or skip the
          // lastSyncAt/status updates, mirroring runAllChecks' per-check
          // resilience. hasExecutionErrors keeps integrationLastRunAt unwritten,
          // so the next orchestrator tick retries. `manifest` is undefined for
          // dynamic providers, so resolve the check name defensively.
          const message =
            error instanceof Error ? error.message : String(error);
          const checkDef = manifest?.checks?.find((c) => c.id === checkId);
          // A transport blip is indeterminate, not a finding: it gates
          // integrationLastRunAt (retry next tick) but must not fail the task.
          hasExecutionErrors = true;
          await db.integrationCheckRun.create({
            data: {
              connectionId,
              taskId,
              checkId,
              checkName: checkDef?.name ?? checkId,
              // A transport blip (Trigger→server) is an execution error, so
              // route it through the SAME shared rule as every other run: dynamic
              // → 'inconclusive' (hidden + self-heal queue, so a network hiccup
              // never shows the customer a red), static/AWS → 'failed'.
              status: decideRunStatus({
                resultStatus: 'error',
                isDynamic,
              }),
              startedAt: new Date(),
              completedAt: new Date(),
              durationMs: 0,
              totalChecked: 0,
              passedCount: 0,
              failedCount: 0,
              errorMessage: message,
            },
          });
          logger.error(
            `Server-run failed for check ${checkId} on task ${taskId}: ${message}`,
          );
          continue;
        }

        const checkResult = result.results[0];
        if (!checkResult) continue;

        totalFindings += checkResult.result.findings.length;
        totalPassing += checkResult.result.passingResults.length;
        if (checkResult.status === 'error') {
          hasExecutionErrors = true;
        }

        // Per-check run status (shared rule). For DYNAMIC integrations a check
        // that failed for an our-side/transient reason (or threw) is recorded as
        // 'inconclusive' — the self-heal agent's queue. Static/AWS keep the
        // base success/failed mapping.
        const runStatus = decideRunStatus({
          resultStatus: checkResult.status,
          isDynamic,
        });

        // Store check run
        const checkRun = await db.integrationCheckRun.create({
          data: {
            connectionId,
            taskId,
            checkId: checkResult.checkId,
            checkName: checkResult.checkName,
            status: runStatus,
            startedAt: new Date(),
            completedAt: new Date(),
            durationMs: checkResult.durationMs,
            totalChecked:
              checkResult.result.summary?.totalChecked ||
              checkResult.result.passingResults.length +
                checkResult.result.findings.length,
            passedCount: checkResult.result.passingResults.length,
            // A held (inconclusive) run has no CONFIRMED failures — its findings
            // are our-side/transient, not real fails — so failedCount is 0. The
            // raw findings still persist as results for the agent to diagnose.
            failedCount:
              runStatus === 'inconclusive'
                ? 0
                : checkResult.result.findings.length,
            errorMessage: checkResult.error,
            logs: JSON.parse(JSON.stringify(checkResult.result.logs)),
          },
        });

        checkRunIds.push(checkRun.id);

        // Store individual results
        const resultsToStore = [
          ...checkResult.result.passingResults.map((r) => ({
            checkRunId: checkRun.id,
            passed: true,
            resourceType: r.resourceType,
            resourceId: r.resourceId,
            title: r.title,
            description: r.description,
            evidence: r.evidence
              ? JSON.parse(JSON.stringify(r.evidence))
              : undefined,
          })),
          ...checkResult.result.findings.map((f) => ({
            checkRunId: checkRun.id,
            passed: false,
            resourceType: f.resourceType,
            resourceId: f.resourceId,
            title: f.title,
            description: f.description,
            severity: f.severity,
            remediation: f.remediation,
            evidence: f.evidence
              ? JSON.parse(JSON.stringify(f.evidence))
              : undefined,
          })),
        ];

        if (resultsToStore.length > 0) {
          await db.integrationCheckResult.createMany({ data: resultsToStore });
        }

        logger.info(`Completed check ${checkId} for task ${taskId}`, {
          passed: checkResult.result.passingResults.length,
          findings: checkResult.result.findings.length,
        });
      }

      // Update connection's lastSyncAt
      await db.integrationConnection.update({
        where: { id: connectionId },
        data: { lastSyncAt: new Date() },
      });

      // Record a successful run on the task so the orchestrator's schedule
      // filter (`isDueToday`) can skip it on the next tick. "Successful" here
      // means every check executed — including checks that legitimately found
      // violations (`status: 'failed'`). We skip the write only when a check
      // couldn't execute (`status: 'error'`, e.g. transient provider error),
      // so the next orchestrator tick retries instead of waiting a full period.
      if (!hasExecutionErrors) {
        await db.task.update({
          where: { id: taskId },
          data: { integrationLastRunAt: new Date() },
        });
      }

      return {
        success: true,
        taskId,
        taskTitle,
        checksRun: effectiveCheckIds.length,
        totalPassing,
        totalFindings,
        checkRunIds,
      };
    } catch (error) {
      logger.error(`Failed to run checks for task ${taskId}`, {
        error: error instanceof Error ? error.message : String(error),
      });

      return {
        success: false,
        taskId,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
