/**
 * Service Actions
 *
 * Re-export all service action definitions.
 */

export { configActions, getConfigAction, setConfigAction, deleteConfigAction, listConfigsAction } from './config.js';

export {
  capabilitiesActions,
  listCapabilitiesAction,
  getCapabilityAction,
  setCapabilityEnabledAction,
} from './capabilities.js';

export {
  aiToolsActions,
  listAiToolsAction,
  setAiToolEnabledAction,
  getAiToolStatsAction,
} from './ai-tools.js';

export { surfacesActions, listSurfacesAction, getSurfaceAction } from './surfaces.js';

export { experiencesActions, listExperiencesAction, getExperienceAction } from './experiences.js';

export { variantsActions, getActiveVariantAction, setActiveVariantAction } from './variants.js';

export { auditActions, getAuditLogAction } from './audit.js';

export { healthActions, healthCheckAction, getStatusAction } from './health.js';

import { configActions } from './config.js';
import { capabilitiesActions } from './capabilities.js';
import { aiToolsActions } from './ai-tools.js';
import { surfacesActions } from './surfaces.js';
import { experiencesActions } from './experiences.js';
import { variantsActions } from './variants.js';
import { auditActions } from './audit.js';
import { healthActions } from './health.js';

/**
 * All built-in service actions
 */
export const allServiceActions = [
  ...configActions,
  ...capabilitiesActions,
  ...aiToolsActions,
  ...surfacesActions,
  ...experiencesActions,
  ...variantsActions,
  ...auditActions,
  ...healthActions,
];
