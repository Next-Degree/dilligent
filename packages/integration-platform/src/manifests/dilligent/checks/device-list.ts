import type { InventoryDevice } from '../../../device-inventory-types';
import { TASK_TEMPLATES } from '../../../task-mappings';
import type { CheckContext, IntegrationCheck } from '../../../types';

const PLATFORM_LABELS: Record<InventoryDevice['platform'], string> = {
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
};

const ownerLabel = ({ owner }: InventoryDevice): string =>
  owner.name ? `${owner.name} (${owner.email})` : owner.email;

/**
 * Device List
 *
 * Evidences the device inventory kept by the Dilligent device agent: one
 * passing result per tracked device. It never fails. Task status is decided
 * per integration run and the last run wins, so a failure here would override
 * an org that evidences its devices through Mosyle or a manual upload instead.
 * With no agent devices it records nothing, which leaves the task untouched.
 *
 * Maps to: Device List
 */
export const deviceListCheck: IntegrationCheck = {
  id: 'dilligent-device-list',
  name: 'Device List',
  description:
    'Verify devices are tracked in the Dilligent device inventory by the Dilligent device agent',
  service: 'devices',
  taskMapping: TASK_TEMPLATES.deviceList,
  defaultSeverity: 'medium',

  run: async (ctx: CheckContext) => {
    if (!ctx.devices) {
      // Only hosts without database access omit it. Throwing marks the run as
      // errored rather than failing the task over a gap on our side.
      throw new Error('The device inventory is not available to this check run');
    }

    const now = new Date().toISOString();
    const devices = await ctx.devices.getAgentDevices();

    if (devices.length === 0) {
      ctx.log(
        'No device runs the Dilligent device agent; recording nothing so the Device List task keeps its current status',
      );
      return;
    }

    for (const device of devices) {
      const platform = PLATFORM_LABELS[device.platform];
      const owner = ownerLabel(device);
      ctx.pass({
        title: `Device tracked: ${device.name}`,
        description: `${device.name} (${platform} ${device.osVersion}) is assigned to ${owner} and tracked by the Dilligent device agent.`,
        resourceType: 'device',
        resourceId: device.id,
        evidence: {
          source: 'dilligent-device-agent',
          deviceId: device.id,
          name: device.name,
          hostname: device.hostname,
          platform: device.platform,
          osVersion: device.osVersion,
          serialNumber: device.serialNumber,
          hardwareModel: device.hardwareModel,
          ownerMemberId: device.owner.memberId,
          ownerEmail: device.owner.email,
          ownerName: device.owner.name,
          installedAt: device.installedAt,
          lastCheckIn: device.lastCheckIn,
          checkedAt: now,
        },
      });
    }

    ctx.log(`Device inventory: ${devices.length} device(s) tracked by the Dilligent device agent`);
  },
};
