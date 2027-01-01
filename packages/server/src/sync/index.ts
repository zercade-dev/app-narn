/**
 * What a cloud composition root needs to answer the sync (`local/` here is the other
 * side of it). It checks who asks and what they may do, and stores texts and runs tools
 * with the same code as the agents of the local version.
 */
export { getCsrfTrustedOrigin } from '../config/env.js';
export { globalGlossaryIds } from '../data/global-glossaries/index.js';
export { sendJsonArray } from '../http/index.js';
export type { AgentContext } from '../mcp/agent.js';
export { knowledgeOf, learn, type Digests } from '../mcp/knowledge.js';
export { writableLanguages } from '../mcp/languages.js';
export { isStorable } from '../mcp/rows.js';
export { addNote, storeTexts, textChecks, type TextToStore } from '../mcp/save-texts.js';
export { isByPerson } from '../mcp/string-columns.js';
export { assertMayUse, explain, projectScope, runHeavy, type ProjectScope } from '../mcp/tool.js';
export { createProject } from '../mcp/tools/create-project.js';
export { importStrings, showImport } from '../mcp/tools/import-strings.js';
export { WEB_TOOLS } from '../mcp/tools/index.js';
export { assertProjectAccess } from '../middleware/authz.js';
export { resolveRoutingRules } from '../modules/M9/resolve-routing.js';
export { translationEngine } from '../modules/M9-translation-engine.js';
export { resolveRecordManualEdits } from '../routes/strings.js';
export { AGENT_RUN_IDLE_MS } from '../services/agent-runs.js';
export { STRINGS_DIGEST } from '../storage/pg-string-store.js';
export { ForbiddenError, ProjectNotFoundError } from '../types/errors.js';
export { readableProject } from '../utils/readable-project.js';
export { takeTurns } from '../utils/take-turns.js';
export * from './protocol.js';
// The shared package isn't resolvable from there.
export {
  AGENT_MODULE_ID,
  FREEWAY_MODULE_ID,
  PSEUDO_MODULE_ID,
  can,
  projectTargetLanguages,
  type AgentCopyData,
  type AgentSyncData,
  type Project,
  type ProjectAccess,
  type RefusalReason,
  type RunStatus,
  type StringEntry,
  type TextAuthor,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
