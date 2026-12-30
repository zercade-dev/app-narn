import express from 'express';
import type { Application, NextFunction, Request, Response } from 'express';
import { createMcpHandler, type AuthInfo } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { API_KEY_PERMISSIONS } from '@zercade-dev/narn-shared';
import { getCsrfTrustedOrigin } from '../config/env.js';
import { getIdentityProvider } from '../identity/registry.js';
import { isTrustedOrigin } from '../middleware/csrf-guard.js';
import { logger } from '../modules/M15-console-logger.js';
import { runWithTenant } from '../storage/pg/tenant-context.js';
import type { AgentContext } from './agent.js';
import { mountFileLinks } from './files.js';
import { buildMcpServer } from './server.js';

/** Also with two slashes: an address from a browser ends with one, and programs put "/mcp" behind it. */
const PATH = /^\/+mcp\/?$/i;
/** A few hundred long texts in several languages stay well below this. */
const MAX_BODY = 1024 * 1024;

const INVALID_REQUEST = -32600;
const PARSE_ERROR = -32700;
const INTERNAL_ERROR = -32603;

type AgentRequest = Request & { auth?: AuthInfo };
type Caller = Omit<AgentContext, 'origin'>;

/** The agent on this computer. It may do whatever the person can do in the app. */
async function localAgent(req: Request, res: Response): Promise<Caller> {
  const identity = await getIdentityProvider().resolve(req, res);
  return {
    userId: identity!.userId,
    id: 'local',
    permissions: new Set(API_KEY_PERMISSIONS),
    projectIds: null,
  };
}

function refuse(res: Response, status: number, code: number, message: string): void {
  res.status(status).json({ jsonrpc: '2.0', id: null, error: { code, message } });
}

/**
 * The address people open NARN at: the configured one, else the one this
 * request came in at. The host guard has already checked that name.
 */
function originOf(req: Request): string {
  const configured = getCsrfTrustedOrigin()?.split(',')[0]?.trim();
  return configured || `${req.protocol}://${req.headers.host}`;
}

/** Only browsers send an Origin. Without the check any web page could change projects. */
function checkOrigin(req: Request, res: Response, next: NextFunction): void {
  const { origin } = req.headers;
  if (origin === undefined || isTrustedOrigin(origin)) next();
  else refuse(res, 403, INVALID_REQUEST, 'Requests from this web page are not allowed');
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
  } else if (err.status !== undefined && err.status < 500) {
    refuse(res, err.status, PARSE_ERROR, 'The request is not valid JSON');
  } else {
    logger.error('mcp:request-failed', { name: err.name, message: err.message });
    refuse(res, 500, INTERNAL_ERROR, 'Something went wrong in NARN');
  }
}

/**
 * The endpoint for agents on this computer and the links for their files. It asks
 * for no key, like the rest of a local NARN, so it must never be mounted in the
 * web version. Mount it before the CSRF guard, because agents send no Origin.
 */
export function mountMcp(app: Application, callerOf = localAgent): void {
  const onerror = (err: Error) => logger.warn('mcp:protocol-error', { message: err.message });
  const serve = toNodeHandler(
    createMcpHandler(({ authInfo }) => buildMcpServer(authInfo!.extra!.agent as AgentContext), {
      onerror,
      // Nothing is ever published, so an open stream would only hold a socket.
      maxSubscriptions: 0,
    }),
    { onerror, maxRequestBodySize: MAX_BODY },
  );

  mountFileLinks(app, checkOrigin);
  app.all(
    PATH,
    checkOrigin,
    express.json({ limit: MAX_BODY }),
    async (req: AgentRequest, res: Response) => {
      const agent: AgentContext = { ...(await callerOf(req, res)), origin: originOf(req) };
      req.auth = {
        token: '',
        clientId: agent.id,
        scopes: [...agent.permissions],
        extra: { agent },
      };
      // No session id goes along, so nothing below can open the person's vault.
      await runWithTenant({ userId: agent.userId }, () => serve(req, res, req.body));
    },
    answerError,
  );
}
