export type {
  Project,
  ProjectModuleConfigEntry,
  GlobalModuleConfigEntry,
  GlobalConfig,
  WorkspaceSettings,
  FreewayPriority,
  BatchGroupingDimension,
  AiRunModuleSelection,
} from './types/project.js';
export { BATCH_GROUPING_DIMENSIONS } from './types/project.js';
export type { KeyTier, KeyInfo, KeyInfoMap, KeyInfoPatch } from './types/key-info.js';
export {
  MAX_KEY_NAME_LENGTH,
  parseKeyInfoPatch,
  applyKeyInfo,
  readKeyInfo,
} from './types/key-info.js';
export type { FreewayLeftOutReason, FreewayStatusProvider } from './types/freeway-status.js';
export type {
  StageDetailFieldId,
  StageDetailTranslation,
  StageDetailField,
  StageDetails,
} from './types/stage-details.js';
export {
  STAGE_DETAIL_FIELD_IDS,
  emptyStageDetails,
  isStaleTranslation,
} from './types/stage-details.js';
export type { InstanceKey, ModuleInstance } from './types/module-instances.js';
export {
  MODULE_INSTANCE_SEPARATOR,
  MODULE_INSTANCE_SLUG_PATTERN,
  isValidInstanceSlug,
  buildModuleInstanceId,
  parseModuleInstanceId,
  isModuleInstanceId,
  deriveInstanceCredentialKey,
  instanceKey,
  isKeyOf,
  newVaultKey,
  DEFAULT_INSTANCE_SLUG,
  isDefaultInstanceId,
} from './types/module-instances.js';
export type {
  StringEntry,
  TranslationRecord,
  TranslationVersion,
  OrphanAiDraftRecord,
  SourceReviewFinding,
  SourceReviewFindingType,
  SourceReviewResult,
} from './types/string-entry.js';
export {
  AGENT_MODULE_ID,
  DEFAULT_OVERFLOW_RATIO,
  MAX_PREVIOUS_VERSIONS,
  CLIENT_ENTRY_ID_PREFIX,
  isClientEntryId,
  entryCollection,
} from './types/string-entry.js';
export type { CsvCollection } from './types/string-entry.js';
export {
  ACHIEVEMENT_SOURCE_LABELS,
  isAchievementSourceLabel,
  isAchievementSource,
} from './achievement-sources.js';
export { isExcludedFromAi } from './entry-exclusion.js';
export type {
  ApiKeyPermission,
  ApiKeySummary,
  CreateApiKeyRequest,
  CreateApiKeyResponse,
  ExtendApiKeyRequest,
} from './types/api-keys.js';
export {
  API_KEY_DEFAULT_HOURS,
  API_KEY_MAX_HOURS,
  API_KEY_MIN_HOURS,
  API_KEY_NAME_MAX_LENGTH,
  API_KEY_PERMISSIONS,
  MAX_ACTIVE_API_KEYS,
} from './types/api-keys.js';
export type {
  ConflictDecision,
  RefusalReason,
  SettleConflictsRequest,
  TextAuthor,
  WebConflict,
  WebConnectionInfo,
  WebCopyState,
  WebProblem,
  WebState,
} from './types/web-copies.js';
export type { NarnKey, NarnKeyKind, ParseNarnKeyResult } from './narn-key.js';
export {
  KEY_NAME_PATTERN,
  NARN_KEY_ID_LENGTH,
  NARN_KEY_SECRET_BYTES,
  extractNarnKey,
  formatNarnKey,
  isNarnKeyId,
  parseNarnKey,
  redactNarnKeys,
} from './narn-key.js';
export {
  SOURCE_LABELS,
  SOURCE_DISPLAY_LOCALES,
  getSourceLabel,
  getSourceLabelDef,
  isKnownSourceLabel,
} from './source-labels.js';
export type { SourceLabelDef, SourceDisplayLocale } from './source-labels.js';
export type {
  OrphanEntry,
  OrphanChangeClass,
  OrphanMatchReason,
  OrphanReviewGroup,
  ProposalVerdict,
  PatchFailureReason,
  ProposalReason,
  NumberChange,
  LanguageProposal,
  ProposalAlternative,
  OrphanReviewTarget,
  OrphanReviewPair,
  OrphanReviewCounts,
  OrphanReviewResponse,
  OrphanPairProposal,
  OrphanAcceptDecision,
  OrphanAiDraft,
  OrphanDraftProvenance,
  OrphanDraftsRequest,
  OrphanDraftsResult,
  OrphanAiOptions,
  OrphanAcceptRequest,
  OrphanAcceptResult,
  OrphanBulkAcceptRequest,
  OrphanBulkAcceptResult,
} from './types/orphan.js';
export {
  findNumberTokens,
  findLocalizedNumberTokens,
  slotNumbers,
  parseNumber,
  NUMBER_SLOT,
} from './orphan-patch/index.js';
export type { NumberToken } from './orphan-patch/index.js';
export type { ProjectRole, ProjectAccess, Capability } from './types/access.js';
export { can } from './types/access.js';
export type { Language } from './types/language.js';
export {
  LANGUAGE_REGISTRY,
  PSEUDO_LANGUAGE_CODE,
  PSEUDO_MODULE_ID,
  FREEWAY_MODULE_ID,
} from './types/language.js';
export type {
  TranslationModule,
  TranslationJob,
  TranslationResult,
  TranslationUsage,
  ModuleBatchMode,
  ModuleManifest,
  ModuleCapability,
  CostTier,
  PromptOptions,
  AchievementPromptContext,
  CredentialProvider,
  ConfigSchemaField,
  SourceReviewItem,
  SourceReviewItemResult,
  SourceReviewOptions,
  BatchDispatchOptions,
  CorrectionItem,
} from './types/module.js';
export {
  MissingCredentialError,
  VaultLockedError,
  RateLimitError,
  AuthError,
  AUTH_STATUS_IN_TEXT_RE,
} from './types/errors.js';
export type {
  LQAResult,
  LQAIssue,
  TagNode,
  LQASeverity,
  KnownLQAIssueType,
  LQACheckConfig,
  ProjectLQAConfig,
} from './types/lqa.js';
export {
  AGENT_NOTE,
  AGENT_REPORT,
  LLM_JUDGE_CHECK_ID,
  activeIssues,
  carryIgnored,
  checkableWarnings,
  ignoredIssues,
  isBlockingIssue,
  isOptionalVersion,
  openIssues,
} from './lqa-issues.js';
export type { Glossary, GlossaryTerm, GlossarySummary } from './types/glossary.js';
export type {
  RoutingRule,
  RoutingRuleGroup,
  RoutingDecision,
  ControlledFailureReason,
} from './types/routing.js';
export { CONTROLLED_FAILURE_HINTS, controlledFailureHint } from './types/routing.js';
export type { ModelInfo, ModelBilling, ReasoningEffort } from './types/models.js';
export { REASONING_EFFORTS } from './types/models.js';
export type {
  ProjectTemplate,
  ProjectTemplateConfig,
  TemplateApplyWarning,
} from './types/template.js';
export {
  RunStatusCode,
  runTypeLabel,
  isTranslationRunKind,
  hasRunDetailsKind,
  laterRunToRevertFirst,
  FAILURE_CODES,
  isFailureCode,
  SLOWDOWN_REASONS,
} from './types/runs.js';
export type {
  RunStatus,
  LanguageProgress,
  PendingCorrectionRecord,
  ProviderFailureNotice,
  ProviderFailureRouting,
  SlowdownReason,
  ProviderSlowdown,
  ProviderSlowdownSource,
  FailureCode,
  RunErrorEntry,
  RunUsageEntry,
  RunRequest,
  RunEntryLanguagePair,
  FoundText,
  RunKind,
  RunType,
  JudgeRunSummary,
  SourceReviewRunSummary,
  GlossaryGenRunSummary,
  RelinkRetranslateRunSummary,
  ChatKindLabel,
  ChatRunSummary,
  AgentChange,
  AgentRunSummary,
  JudgeVerdictRecord,
  JudgeLogEntry,
  RunDetailEntry,
  RunDetailRetry,
  RunCharTotals,
  RunDetails,
  RunDetailApproval,
  RunDetailPreviousValue,
} from './types/runs.js';
export { isAlwaysFreeModel } from './free-model.js';
export { TM_MODULE_ID } from './types/tm.js';
export type { TmMatchPolicy, TmFingerprint, TmVariant, TmSegment } from './types/tm.js';
export type {
  AccessKeyNotificationData,
  AgentCopyData,
  AgentSyncData,
  ApiKeyCreatedData,
  CollabDigestData,
  NotificationKind,
  NotificationRecord,
  NotificationSeverity,
  RunNotificationData,
} from './types/notification.js';
export { PROBLEM_NOTIFICATION_KINDS } from './types/notification.js';
export {
  LANGUAGE_COLUMN_ALIASES,
  SOURCE_COLUMN_NAMES,
  NEEDS_TRANSLATION_COLUMN_NAMES,
  CONTEXT_COLUMN_NAMES,
  buildKnownHeadersSet,
  CLIENT_KEY_COLUMN_NAME,
  CLIENT_SCRIPT_SOURCE_LABEL,
  detectCsvCollection,
  csvHasKeyAndSourceColumns,
} from './csv-headers.js';
export {
  parseGameCSV,
  parseGameCSVByLine,
  MAX_CSV_COLUMNS,
  buildCsvColumnMap,
  isCalledId,
  findRawNewlineLanguages,
  serializeGameCSV,
  isRoundTripUnsafe,
} from './game-csv.js';
export type { ParsedGameCSV, FormulaGuardMode } from './game-csv.js';
export {
  FORMULA_TRIGGER,
  escapeFormulaGuard,
  escapeForReimport,
  hasFormulaGuard,
  stripFormulaGuard,
} from './formula-guard.js';

export { PROJECT_ICONS, DEFAULT_PROJECT_ICON } from './types/project.js';
export type {
  JudgeItem,
  JudgeIssue,
  JudgeIssueType,
  JudgeChecks,
  JudgeVerdict,
  JudgeWarning,
  JudgeWarningAnswer,
} from './types/judge.js';
export {
  JUDGE_SYSTEM_PROMPT,
  buildJudgePrompt,
  parseJudgeResponse,
  suggestionDropsFormatting,
} from './ai-sdk-provider/judge.js';
export {
  SOURCE_REVIEW_SYSTEM_PROMPT,
  buildSourceReviewPrompt,
  parseSourceReviewResponse,
  enabledChecks,
} from './ai-sdk-provider/source-review.js';
export type { SourceReviewChecks } from './ai-sdk-provider/source-review.js';
export {
  GLOSSARY_SUGGEST_SYSTEM_PROMPT,
  buildGlossarySuggestPrompt,
  parseGlossarySuggestResponse,
  createGlossarySuggestionMerger,
} from './ai-sdk-provider/glossary-suggest.js';
export type {
  GlossarySuggestItem,
  GlossarySuggestOptions,
  GlossarySuggestion,
  GlossarySuggestResult,
} from './types/glossary-suggest.js';
export type {
  EntryContext,
  EntryContextField,
  EntryContextOptions,
  EntryContextRecord,
  EntryContextSource,
} from './types/entry-context.js';
export { collectEntryContext } from './ai-sdk-provider/entry-context.js';
export { chunkArray } from './chunk.js';
export { batchGroupKey, groupByKey, packGroups, groupAndPack } from './batching/group-and-pack.js';
export type { GroupableEntry } from './batching/group-and-pack.js';
export { resolveBatchGrouping } from './batching/resolve-grouping.js';
export type { ResolvedBatchGrouping } from './batching/resolve-grouping.js';
export { toErrorMessage } from './error-utils.js';
export { acquireRateLimit, reportRateLimitHit, resetRateLimiters } from './rate-limiter.js';
export { acquireConcurrencySlot, resetConcurrencyLimiters } from './concurrency-limiter.js';
export { LANG_NAMES } from './lang.js';
export {
  LENGTH_LIMITS,
  TOO_LONG_ISSUE_TYPE,
  getLengthLimit,
  utf8ByteLength,
  exceedsLengthLimit,
  hasTooLongIssue,
} from './length-limits.js';
export type { LengthLimit } from './length-limits.js';
export {
  resolveAchievementMaxBytes,
  DEFAULT_ACHIEVEMENT_NAME_MAX_BYTES,
  DEFAULT_ACHIEVEMENT_DESCRIPTION_MAX_BYTES,
} from './achievement-budget.js';
export { maskSecret } from './mask.js';
export {
  escapeRegExp,
  buildTermBoundaryRegex,
  termBoundaryPattern,
  buildInflectedTermRegex,
  glossaryScanText,
  termMatchesText,
} from './term-match.js';
export { debug } from './debug.js';
export { tokenize, computeSimilarityOrder } from './similarity/index.js';
export { isComplete, projectTargetLanguages } from './glossary-completeness.js';

// AI SDK provider exports
export type {
  EndpointType,
  ProviderType,
  AISDKModuleConfig,
  ModuleFactoryConfig,
} from './ai-sdk-provider/types.js';
export type { OllamaFootprint } from './ai-sdk-provider/reasoning-resolvers.js';
export { IncompleteEntryError } from './ai-sdk-provider/types.js';
export {
  createAISDKModule,
  createProviderModule,
  createDefaultModuleLogger,
  splitAndRetry,
  cancelledResult,
  resolveBatchSize,
  toAuthError,
  providerStatusOf,
  quotesAnswer,
  toRateLimitError,
  rethrowIfAuthOrRateLimit,
  throwIfAllChunksFailed,
  decodeLeakedHtmlEntities,
  AUTH_401_MESSAGE_RE,
  RATE_LIMIT_MESSAGE_RE,
  unwrapRetryError,
  charCounts,
  runJudgeFeature,
  runSourceReviewFeature,
  attachUsageToFirst,
  validateBaseURL,
  coerceBoolean,
  coerceBooleanDefaultTrue,
  LOOPBACK_HOSTS,
  buildBatchPrompt,
  buildCorrectionBatchPrompt,
  parseCorrectionBatchResponse,
  parseBatchResponse,
  parseIndexedTranslationResponse,
  filterGlossaryForSource,
  buildMixedTargetBatchPrompt,
  parseMixedTargetBatchResponse,
  groupJobsByEntry,
  buildProviderOptions,
  REQUEST_WITHHELD_MESSAGE,
  runCountingProviderCalls,
  runMeasuredProviderCall,
  classifyStrainStatus,
  classifyStrainRejection,
  runWithStrainSink,
  withProviderCallTag,
  reportProviderResponse,
  reportProviderRejection,
  createModelForProvider,
  credentialKeyForProvider,
  defaultModelForProvider,
  deriveCostTierFromModel,
  OPENAI_COST_PATTERNS,
  ANTHROPIC_COST_PATTERNS,
  GOOGLE_COST_PATTERNS,
  DEEPSEEK_COST_PATTERNS,
  PROVIDER_COST_PATTERNS,
  GENERIC_API_KEY,
  resolveAnthropicModels,
  resolveOpenAIModels,
  resolveGoogleModels,
  resolveDeepSeekModels,
  resolveGenericModels,
  resolveOpenRouterModels,
  resolveGroqModels,
  inspectOllamaFootprint,
  isOllamaBaseURL,
  unloadOllamaModel,
  resolveEndpointType,
  unloadLMStudioModel,
  unloadLocalModel,
  ensurePricingFeed,
  lookupBilling,
  renderGlossary,
  renderContext,
  needsEscapeRule,
  buildCategoryPrompt,
  parseCategoryResponse,
  generateCategorySuggestions,
  CATEGORY_CHUNK_SIZE,
  isTransientError,
  isAbortLikeError,
  PAYLOAD_TOO_LARGE_MESSAGE_RE,
  transientRetryDelayMs,
  sleep,
  retryOnceOnTransient,
  combineAbortSignals,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  GLOSSARY_SUGGEST_CHUNK_SIZE,
  RequestTimeoutError,
  resolveUseStructuredOutput,
  streamChatText,
  MIXED_PARSE_FAILURE_MESSAGE,
  PARSE_FAILURE_MESSAGE,
  isParseFailureMessage,
} from './ai-sdk-provider/index.js';
export type { ChatTurn, StreamChatTextDeps } from './ai-sdk-provider/index.js';
export type { ProviderCallTag, StrainEvent, StrainSink } from './ai-sdk-provider/index.js';
export type {
  CategoryEntryInput,
  CategorySuggestion,
  CategorySuggestionEntry,
  GenerateCategorySuggestionsOptions,
  GenerateCategorySuggestionsResult,
} from './ai-sdk-provider/index.js';
export type { CharCounts } from './ai-sdk-provider/index.js';
export type {
  FeatureGenerateResult,
  FeatureTransport,
  JudgeFeatureDeps,
  SourceReviewFeatureDeps,
  SplitAndRetry,
} from './ai-sdk-provider/index.js';
export { MASK_TOKEN_SOURCE } from './masking/tokens.js';
export {
  RUNTIME_PLACEHOLDER_SOURCE,
  extractRuntimePlaceholders,
  isPrintfPlaceholder,
} from './runtime-placeholders.js';
export {
  CORE_SYSTEM_PROMPT,
  BATCH_SYSTEM_PROMPT,
  ESCAPE_SEQUENCE_RULE,
  REFERENCE_CONTEXT_RULE,
  ACHIEVEMENT_CONTEXT_RULE,
  MASK_TOKEN_RULE,
  needsMaskRule,
  languageLabel,
  renderTargetLanguagesLine,
  GLOSSARY_SEMANTICS_RULE,
  NAME_TERM_RULE,
  renderLengthLimitRule,
  effectivePromptOptions,
} from './ai-sdk-provider/prompt-builder.js';

export type {
  FreewayWindowKind,
  FreeTierLimit,
  FreeTierModel,
  FreeTierProvider,
  FreeTierSnapshot,
} from './freeway/free-tier-snapshot.js';
export {
  getFreeTierSnapshot,
  freeTierProvider,
  freeTierModel,
  hasSharedPool,
  tierOfKey,
  freewayMayUse,
} from './freeway/free-tier-snapshot.js';
export type {
  QualityCell,
  QualityModelRecord,
  QualitySnapshot,
  ModelQualityLanguage,
  ModelQuality,
} from './freeway/model-quality-snapshot.js';
export {
  getModelQualitySnapshot,
  qualityFor,
  getModelQuality,
} from './freeway/model-quality-snapshot.js';
export { windowStart, nextReset } from './freeway/windows.js';

export type { PoolableEntry, LogPoolOptions, LogPoolDropCounts } from './logging/entry-pools.js';
export { LogEntryPools, isPriorityLevel } from './logging/entry-pools.js';
export { TenantEntryPools, type TenantPoolOptions } from './logging/tenant-entry-pools.js';

export {
  CHAT_STREAM_ERROR_MARKER,
  CHAT_STREAM_ERROR_FALLBACK,
  splitChatStreamError,
} from './chat-stream-error.js';
export { normalizeCosmetic, classifyChange } from './orphan-patch/index.js';
export {
  NATIVE_DIGIT_SYSTEMS,
  numberSpellings,
  spellingStyles,
  pluralCategory,
} from './orphan-patch/index.js';
export type { SpellingStyle } from './orphan-patch/index.js';
export { proposePatch } from './orphan-patch/index.js';
export type { PatchInput, PatchOutcome } from './orphan-patch/index.js';
export { editRatio } from './orphan-patch/index.js';
