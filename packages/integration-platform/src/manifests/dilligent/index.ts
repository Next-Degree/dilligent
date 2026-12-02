/**
 * Dilligent Integration Manifest
 *
 * A built-in integration whose checks evidence Dilligent's own records rather
 * than a third-party API. It holds no credentials: the host that runs the
 * checks supplies the data through `CheckContext.training` and
 * `CheckContext.devices`. Connecting it is
 * the organization's opt-in to having those checks drive their mapped tasks.
 */

import type { IntegrationManifest } from '../../types';
import { deviceListCheck, securityAwarenessTrainingCheck } from './checks';

export const dilligentManifest: IntegrationManifest = {
  id: 'dilligent',
  name: 'Dilligent',
  description:
    'Evidence security awareness training completion from the Dilligent employee portal and the device inventory kept by the Dilligent device agent.',
  category: 'HR & People',
  logoUrl: '/apple-touch-icon.png',
  isActive: true,

  auth: {
    type: 'none',
    config: {
      setupInstructions: `No credentials are needed: the checks read training completions that employees record in the Dilligent employee portal, and the devices the Dilligent device agent tracks.

Connecting turns the checks on. They run daily and set the Security Awareness Training task to done when every person required to take the training has finished it within the last year. People who joined in the last 30 days pass while they are still inside their onboarding window.

They also evidence the Device List task with every device running the Dilligent device agent. When no device runs the agent, that check records nothing and leaves the task as it is, so another integration such as Mosyle can still evidence it.`,
    },
  },

  capabilities: ['checks'],
  supportsMultipleConnections: false,

  services: [
    {
      id: 'people',
      name: 'People',
      description: 'Security awareness training completion across your people',
      enabledByDefault: true,
      implemented: true,
    },
    {
      id: 'devices',
      name: 'Devices',
      description: 'Device inventory tracked by the Dilligent device agent',
      enabledByDefault: true,
      implemented: true,
    },
  ],

  checks: [securityAwarenessTrainingCheck, deviceListCheck],
};

export default dilligentManifest;
