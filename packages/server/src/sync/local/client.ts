import type { WebProblem } from '@zercade-dev/narn-shared';
import { readAnswer, readKeyInfo, type WebAnswer } from './answer.js';
import {
  SYNC_PATH,
  type ExchangeRequest,
  type KeyInfo,
  type ToolAnswer,
  type ToolRequest,
} from '../protocol.js';

/** A big project takes a while the first time, */
const TIMEOUT_MS = 120_000;
/** but not a look at the key. */
const INFO_TIMEOUT_MS = 10_000;

const MESSAGES: Record<WebProblem, string> = {
  offline: "The web version can't be reached.",
  blocked:
    'Something in front of the web version refused the request, for example a protection against bots.',
  outdated:
    "The web version answered something this NARN doesn't understand. One of the two is too old.",
  'not-connected':
    'This NARN is not connected to the web version. The person can do that under "Connect an agent".',
  'key-refused': 'The web version refused the NARN API key.',
  'project-not-found':
    "The web version doesn't have this project any more, or the key doesn't open it.",
  'too-many-requests': 'Too many requests with this NARN API key.',
  failed: 'Something went wrong in the web version.',
};

export const messageOf = (problem: WebProblem): string => MESSAGES[problem];

/** Whether it makes sense to try again without anybody doing something about it. */
export const mayPass = (problem: WebProblem): boolean =>
  ['offline', 'blocked', 'too-many-requests', 'failed'].includes(problem);

/** Its message is for agents. The app shows its own words for the `problem`. */
export class WebError extends Error {
  /** For the answer to the browser: this NARN is fine, the other one isn't. */
  readonly statusCode = 502;

  constructor(
    readonly problem: WebProblem,
    message = MESSAGES[problem],
    /** When it makes sense to try again, if the web version said so. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

const isWebProblem = (code: unknown): code is WebProblem =>
  typeof code === 'string' && Object.hasOwn(MESSAGES, code);

/** Turns an answer that isn't a success into an error. */
function errorOf(response: Response, json: unknown): WebError {
  const { error, message } = (json ?? {}) as { error?: unknown; message?: unknown };
  if (isWebProblem(error)) {
    const seconds = Number(response.headers.get('retry-after'));
    if (error === 'too-many-requests' && seconds > 0) {
      return new WebError(error, `${MESSAGES[error]} Wait ${seconds} seconds.`, seconds * 1_000);
    }
    return new WebError(error, typeof message === 'string' ? message : undefined);
  }
  if (error === 'bad-request') return new WebError('outdated');
  if (response.status >= 500) return new WebError('failed');
  return new WebError(json === undefined ? 'blocked' : 'outdated');
}

/** Talks to the web version with the person's NARN API key. */
export class WebClient {
  constructor(private readonly connection: { address: string; key: string }) {}

  async readInfo(): Promise<KeyInfo> {
    const info = readKeyInfo(await this.ask('', undefined, INFO_TIMEOUT_MS));
    if (!info) throw new WebError('outdated');
    return info;
  }

  async exchange(webId: string, request: ExchangeRequest): Promise<WebAnswer> {
    const answer = readAnswer(await this.ask(`${project(webId)}/exchange`, request));
    if (!answer) throw new WebError('outdated');
    return answer;
  }

  runTool(webId: string, tool: string, call: ToolRequest): Promise<ToolAnswer> {
    return this.ask(`${project(webId)}/tools/${tool}`, call);
  }

  importFile(webId: string, file: Uint8Array): Promise<ToolAnswer> {
    return this.ask(`${project(webId)}/import`, file);
  }

  createProject(args: ToolRequest['args']): Promise<ToolAnswer> {
    return this.ask('/tools/create_project', { args, own: [], read: [], news: [] });
  }

  private async ask<T>(path: string, body?: object, timeoutMs = TIMEOUT_MS): Promise<T> {
    const { address, key } = this.connection;
    const isFile = body instanceof Uint8Array;
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${address}${SYNC_PATH}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'NARN',
          Authorization: `Bearer ${key}`,
          ...(body && { 'Content-Type': isFile ? 'text/csv' : 'application/json' }),
        },
        body: isFile ? (body as Uint8Array<ArrayBuffer>) : body && JSON.stringify(body),
        // The key is for this address only.
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch {
      throw new WebError('offline');
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      // Not from NARN, but from something in front of it.
    }
    if (!response.ok || json === undefined) throw errorOf(response, json);
    return json as T;
  }
}

const project = (webId: string) => `/projects/${encodeURIComponent(webId)}`;
