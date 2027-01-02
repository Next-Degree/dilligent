import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@db';
import {
  CheckDefinitionSchema,
  SyncDefinitionSchema,
} from '@trycompai/integration-platform';

export function parseDynamicDefinition({
  definition,
  kind,
}: {
  definition: unknown;
  kind: 'check' | 'sync';
}): Prisma.InputJsonValue {
  const schema =
    kind === 'check' ? CheckDefinitionSchema : SyncDefinitionSchema;
  const result = schema.safeParse(definition);
  if (!result.success) {
    throw new BadRequestException({
      message: `Invalid ${kind} definition`,
      errors: result.error.issues.map(({ path, message }) => ({
        path: path.join('.'),
        message,
      })),
    });
  }
  return result.data as unknown as Prisma.InputJsonValue;
}

export function parseManifestUpdate(body: Record<string, unknown>) {
  if ('checks' in body) {
    throw new BadRequestException('Use the check endpoints to update checks');
  }
  const data = { ...body };
  for (const field of ['syncDefinition', 'deviceSyncDefinition']) {
    if (data[field] != null) {
      data[field] = parseDynamicDefinition({
        definition: data[field],
        kind: 'sync',
      });
    }
  }
  return data;
}
