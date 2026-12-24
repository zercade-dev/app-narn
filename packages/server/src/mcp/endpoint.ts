import express from 'express';
import type { Application, NextFunction, Request, Response } from 'express';
import { createMcpHandler, type AuthInfo } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { getCsrfTrustedOrigin } from '../config/env.js';
import { isTrustedOrigin } from '../middleware/csrf-guard.js';
import { rateLimiter } from '../middleware/rate-limiter.js';
import { logger } from '../modules/M15-console-logger.js';
import { runWithTenant } from '../storage/pg/tenant-context.js';
import { getApiKeyStore } from '../storage/registry.js';
import type { AgentContext } from './agent.js';
import { mountFileLinks } from './files.js';
import { buildMcpServer } from './server.js';
import { SignInError, signInAgent } from './sign-in.js';

/** Also with two slashes: an address from a browser ends with one, and programs put "/mcp" behind it. */
const PATH = /^\/+mcp\/?$/i;
const MINUTE = 60_000;
/** A few hundred long texts in several languages stay well below this. */
const MAX_BODY = 1024 * 1024;
/**
 * A named field takes a hundred times longer to check than a cell in a row, so
 * thousands of them would keep the server busy. No tool needs more than a few
 * hundred.
 */
const MAX_FIELDS = 2_000;

const USE_A_KEY =
  'This server uses API keys instead of a sign-in page. Create one in NARN under "Connect an agent" and send it as "Authorization: Bearer <key>".';

const INVALID_REQUEST = -32600;
const PARSE_ERROR = -32700;
const INTERNAL_ERROR = -32603;

type AgentRequest = Request & { auth?: AuthInfo };

function refuse(res: Response, status: number, code: number, message: string): void {
  res.status(status).json({ jsonrpc: '2.0', id: null, error: { code, message } });
}

function agentOf(auth: AuthInfo | undefined): AgentContext {
  return auth!.extra!.agent as AgentContext;
}

/**
 * The address people open NARN at: the configured one, else the one this
 * request came in at. The host guard has already checked that name.
 */
function originOf(req: Request): string {
  const configured = getCsrfTrustedOrigin()?.split(',')[0]?.trim();
  return configured || `${req.protocol}://${req.headers.host}`;
}

/** Counts the named fields of a message. An object counts as one more. */
function hasTooManyFields(message: unknown): boolean {
  const open = [message];
  let count = 0;
  while (open.length > 0) {
    const next = open.pop() ?? {};
    const values: unknown[] = Array.isArray(next) ? next : Object.values(next);
    if (values !== next) count += 1 + values.length;
    if (count > MAX_FIELDS) return true;
    // `null` is an empty cell of a row, and no object.
    for (const value of values) if (value !== null && typeof value === 'object') open.push(value);
  }
  return false;
}

/** Only browsers send an Origin. Without the check any web page could try a local server. */
function checkOrigin(req: Request, res: Response, next: NextFunction): void {
  const { origin } = req.headers;
  if (origin === undefined || isTrustedOrigin(origin)) next();
  else refuse(res, 403, INVALID_REQUEST, 'Requests from this web page are not allowed');
}

async function signIn(req: AgentRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { agent: signedIn, lastUsedAt } = await signInAgent(req.headers.authorization);
    const agent: AgentContext = { ...signedIn, origin: originOf(req) };
    // The key itself stays out of the context the tools can reach.
    req.auth = {
      token: '',
      clientId: agent.keyId,
      scopes: [...agent.permissions],
      expiresAt: Math.floor(agent.keyEndsAt.getTime() / 1000),
      extra: { agent },
    };
    // No session id goes along, so nothing below can open the person's vault.
    runWithTenant({ userId: agent.userId }, () => {
      if (!lastUsedAt || Date.now() - lastUsedAt.getTime() > MINUTE) {
        getApiKeyStore()
          .touch(agent.keyId)
          .catch((err: unknown) => logger.warn('mcp:touch-failed', { error: String(err) }));
      }
      next();
    });
  } catch (err) {
    if (!(err instanceof SignInError)) throw err;
    res
      .status(401)
      .set(
        'WWW-Authenticate',
        `Bearer error="invalid_token", error_description="${err.message.replaceAll('"', "'")}"`,
      )
      .json({ error: 'invalid_token', error_description: err.message });
  }
}

/**
 * Express recognises an error handler by its four parameters. Without one of
 * its own the endpoint would answer with the app's error pages, which an MCP
 * client can't read.
 */
function answerError(
  err: Error & { status?: number },
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
  } else if (err.status === 413) {
    refuse(res, 413, INVALID_REQUEST, 'Too much for one call. Send fewer rows at a time.');
  } else if (err.status === 415) {
    refuse(res, 415, INVALID_REQUEST, 'Send the request as it is, not packed');
  } else if (err.status !== undefined && err.status < 500) {
    refuse(res, err.status, PARSE_ERROR, 'The request is not valid JSON');
  } else {
    logger.error('mcp:request-failed', { name: err.name, message: err.message });
    refuse(res, 500, INTERNAL_ERROR, 'Something went wrong in NARN');
  }
}

/**
 * The endpoint for agents and the links for their files. Mount both before the
 * cookie identity and the CSRF guard: a request here is only ever as good as the
 * key or the link it carries.
 */
export function mountMcp(app: Application): void {
  const onerror = (err: Error) => logger.warn('mcp:protocol-error', { message: err.message });
  const serve = toNodeHandler(
    createMcpHandler(({ authInfo }) => buildMcpServer(agentOf(authInfo)), {
      onerror,
      // Nothing is ever published, so an open stream would only hold a socket.
      maxSubscriptions: 0,
    }),
    { onerror, maxRequestBodySize: MAX_BODY },
  );

  // Clients without a key look for a sign-in page and then try to register.
  // Answering plainly gives them something readable to show.
  app.get(/^(\/mcp)?\/\.well-known\/(oauth-|openid-configuration)/, (_req, res) => {
    res.status(404).json({ error: 'not_found', error_description: USE_A_KEY });
  });
  app.post('/register', (_req, res) => {
    res.status(400).json({ error: 'invalid_request', error_description: USE_A_KEY });
  });

  const perAddress = rateLimiter({ maxRequests: 1200, windowMs: MINUTE });
  mountFileLinks(app, perAddress, checkOrigin);
  app.all(
    PATH,
    perAddress,
    checkOrigin,
    signIn,
    rateLimiter({ maxRequests: 240, windowMs: MINUTE }),
    // Whatever type a request names: one this parser leaves alone would be read
    // further down, past the checks that follow.
    express.json({ type: () => true, limit: MAX_BODY, inflate: false }),
    async (req: AgentRequest, res: Response) => {
      // One array could carry a hundred calls past the limit above.
      if (Array.isArray(req.body)) {
        refuse(res, 400, INVALID_REQUEST, 'Send one request at a time');
      } else if (hasTooManyFields(req.body)) {
        refuse(res, 413, INVALID_REQUEST, 'Too many fields for one call');
      } else {
        await serve(req, res, req.body);
      }
    },
    answerError,
  );
}
