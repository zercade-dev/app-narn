import qualityJson from './model-quality-data.json' with { type: 'json' };
import { isValidInstanceSlug, parseModuleInstanceId } from '../types/module-instances.js';

export interface QualityCell {
  score: number | null;
  provisional: boolean;
}

export interface QualityModelRecord {
  cells: Record<string, QualityCell>;
}

export interface QualitySnapshot {
  v: 1;
  reportedAt: string;
  corpusVersion: string;
  judgingVersion: number;
  headline: 'mqm' | 'overall';
  languages: string[];
  providers: Record<string, Record<string, QualityModelRecord>>;
  premiumExcluded: Array<{ provider: string; modelId: string }>;
}

export interface ModelQualityLanguage extends QualityCell {
  language: string;
}

export interface ModelQuality {
  score: number | null;
  languages: ModelQualityLanguage[];
  provisional: boolean;
  reportedAt: string | null;
  judgingVersion: number | null;
  sourceProvider: string | null;
  premiumExcluded: boolean;
}

const snapshot = qualityJson as unknown as QualitySnapshot;
const DIRECT_OPENROUTER_PROVIDERS = new Set(['anthropic', 'openai', 'google', 'deepseek']);

export function getModelQualitySnapshot(): QualitySnapshot {
  return snapshot;
}

function baseProviderId(providerId: string): string | null {
  if (typeof providerId !== 'string' || !providerId) return null;
  const instance = parseModuleInstanceId(providerId);
  if (instance) return isValidInstanceSlug(instance.slug) ? instance.baseModuleId : null;
  return providerId.includes(':') ? null : providerId;
}

function directOpenRouterModel(modelId: string): { provider: string; modelId: string } | null {
  const separator = modelId.indexOf('/');
  if (separator <= 0) return null;
  const provider = modelId.slice(0, separator);
  if (!DIRECT_OPENROUTER_PROVIDERS.has(provider)) return null;
  const routedModelId = modelId.slice(separator + 1);
  const directModelId = routedModelId.endsWith(':free')
    ? routedModelId.slice(0, -':free'.length)
    : routedModelId;
  return directModelId ? { provider, modelId: directModelId } : null;
}

function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function modelRecord(
  qualitySnapshot: QualitySnapshot,
  provider: string,
  modelId: string,
): QualityModelRecord | undefined {
  const models = ownValue(qualitySnapshot.providers, provider);
  return models ? ownValue(models, modelId) : undefined;
}

function roundedMean(scores: readonly number[]): number {
  // Sum the decimal scores as integers so binary float errors cannot move a tie.
  const decimals = scores.map((score) => {
    const [significand, exponent = '0'] = score.toString().split('e');
    const [whole, fraction = ''] = significand.split('.');
    return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
  });
  const places = Math.max(0, ...decimals.map((decimal) => decimal.places));
  const sum = decimals.reduce(
    (total, decimal) => total + decimal.digits * 10n ** BigInt(places - decimal.places),
    0n,
  );
  const divisor = BigInt(scores.length) * 10n ** BigInt(places);
  const quotient = sum / divisor;
  const remainder = sum % divisor;
  return Number(
    sum >= 0n
      ? quotient + (2n * remainder >= divisor ? 1n : 0n)
      : quotient - (-2n * remainder > divisor ? 1n : 0n),
  );
}

export function qualityFor(
  qualitySnapshot: QualitySnapshot,
  providerId: string,
  modelId: string,
  targetLanguages?: readonly string[],
): ModelQuality {
  const provider = baseProviderId(providerId);
  const validModelId = typeof modelId === 'string' && modelId.length > 0;
  const direct = provider === 'openrouter' && validModelId ? directOpenRouterModel(modelId) : null;
  const directRecord = direct
    ? modelRecord(qualitySnapshot, direct.provider, direct.modelId)
    : undefined;
  const requestedRecord =
    provider && validModelId
      ? (modelRecord(qualitySnapshot, provider, modelId) ??
        // The benchmark's DeepL lane used the module's default quality tier.
        // The latency and preference tiers are not equivalent measurements.
        (provider === 'deepl' && modelId === 'quality_optimized'
          ? modelRecord(qualitySnapshot, 'deepl', 'deepl')
          : undefined))
      : undefined;
  // Use one complete provider record so missing languages cannot be filled by another measurement.
  const record = directRecord ?? requestedRecord;
  const sourceProvider =
    directRecord && direct ? direct.provider : requestedRecord ? provider : null;

  const normalizedLanguages = new Set(
    (targetLanguages ?? qualitySnapshot.languages).map((language) => language.trim().toLowerCase()),
  );
  const languages = [...normalizedLanguages].map((language): ModelQualityLanguage => {
    const cell = record ? ownValue(record.cells, language) : undefined;
    return {
      language,
      score: typeof cell?.score === 'number' && Number.isFinite(cell.score) ? cell.score : null,
      provisional: cell?.provisional === true,
    };
  });
  const scores = languages.flatMap(({ score }) => (score === null ? [] : [score]));
  const score = scores.length > 0 ? roundedMean(scores) : null;
  const provisional =
    score !== null && languages.some((cell) => cell.score === null || cell.provisional);

  languages.sort((a, b) => {
    if (a.score === null && b.score !== null) return 1;
    if (a.score !== null && b.score === null) return -1;
    const scoreOrder = a.score !== null && b.score !== null ? a.score - b.score : 0;
    return scoreOrder || (a.language < b.language ? -1 : a.language > b.language ? 1 : 0);
  });

  const premiumExcluded =
    !record &&
    provider !== null &&
    validModelId &&
    qualitySnapshot.premiumExcluded.some(
      (entry) =>
        (entry.provider === provider && entry.modelId === modelId) ||
        (direct !== null && entry.provider === direct.provider && entry.modelId === direct.modelId),
    );

  return {
    score,
    languages,
    provisional,
    reportedAt: record ? qualitySnapshot.reportedAt : null,
    judgingVersion: record ? qualitySnapshot.judgingVersion : null,
    sourceProvider,
    premiumExcluded,
  };
}

export function getModelQuality(
  providerId: string,
  modelId: string,
  targetLanguages?: readonly string[],
): ModelQuality {
  return qualityFor(snapshot, providerId, modelId, targetLanguages);
}
