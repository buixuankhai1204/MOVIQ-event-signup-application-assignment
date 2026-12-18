import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import {
  DuplicateEmailError,
  NotFoundError,
  UnavailableError,
  ValidationError,
} from "../domain/errors.js";
import type { Event } from "../domain/event.js";
import type { EventPage } from "../usecase/getEvent.js";
import type { SeatUpdate } from "../usecase/ports.js";
import type { SignUpResult } from "../usecase/signUp.js";

export const HEARTBEAT_MS = 25_000;
export const BODY_LIMIT = "16kb";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AppDeps {
  adminToken: string;
  corsOrigin: string;
  heartbeatMs?: number;
  log?: (line: string) => void;
  createEvent(input: { title: unknown; startsAt: unknown; capacity: unknown }): Promise<Event>;
  searchEvents(input: Record<string, unknown>): Promise<unknown>;
  getEvent(eventId: string): Promise<EventPage>;
  listAttendees(
    eventId: string,
    input: { status?: unknown; limit?: unknown; cursor?: unknown },
  ): Promise<unknown>;
  signUp(eventId: string, input: { name: unknown; email: unknown }): Promise<SignUpResult>;
  cancelSignUp(eventId: string, attendeeId: string, email: string): Promise<{ promoted: string | null }>;
  streamUpdates(eventId: string, onMessage: (update: SeatUpdate) => void): Promise<() => Promise<void>>;
}

type Handler = (req: Request, res: Response) => Promise<void>;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

export function tokenMatches(expected: string, provided: unknown): boolean {
  if (expected.length === 0 || typeof provided !== "string") return false;
  return timingSafeEqual(digest(expected), digest(provided));
}

function queryObject(req: Request): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(req.query)) {
    out[key] = Array.isArray(value) ? value[0] : value;
  }
  return out;
}

function bodyObject(req: Request): Record<string, unknown> {
  const body: unknown = req.body;
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function eventId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || !UUID.test(id)) throw new NotFoundError("event");
  return id;
}

function eventJson(event: Event) {
  return {
    id: event.id,
    title: event.title,
    startsAt: event.startsAt.toISOString(),
    capacity: event.capacity,
    seatsLeft: event.capacity,
    waitlistLength: 0,
  };
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  const log = deps.log ?? ((line: string) => { process.stdout.write(`${line}\n`); });
  const heartbeatMs = deps.heartbeatMs ?? HEARTBEAT_MS;
  app.disable("x-powered-by");

  app.use((req, res, next) => {
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    res.on("finish", () => {
      log(`${requestId} ${req.method} ${req.path} ${String(res.statusCode)}`);
    });
    next();
  });

  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", deps.corsOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: BODY_LIMIT }));

  const route = (handler: Handler) => (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };

  app.post(
    "/api/events",
    route(async (req, res) => {
      if (!tokenMatches(deps.adminToken, req.get("X-Admin-Token"))) {
        res.status(401).json({ error: "unauthorized", requestId: res.locals.requestId as string });
        return;
      }
      const body = bodyObject(req);
      const event = await deps.createEvent({
        title: body.title,
        startsAt: body.starts_at ?? body.startsAt,
        capacity: body.capacity,
      });
      res.status(201).json(eventJson(event));
    }),
  );

  app.get(
    "/api/events",
    route(async (req, res) => {
      res.json(await deps.searchEvents(queryObject(req)));
    }),
  );

  app.get(
    "/api/events/:id",
    route(async (req, res) => {
      res.json(await deps.getEvent(eventId(req)));
    }),
  );

  app.get(
    "/api/events/:id/attendees",
    route(async (req, res) => {
      res.json(await deps.listAttendees(eventId(req), queryObject(req)));
    }),
  );

  app.post(
    "/api/events/:id/signups",
    route(async (req, res) => {
      const body = bodyObject(req);
      const result = await deps.signUp(eventId(req), { name: body.name, email: body.email });
      res.status(201).json(result);
    }),
  );

  app.post(
    "/api/events/:id/signups/:attendeeId/cancel",
    route(async (req, res) => {
      const id = eventId(req);
      const attendeeId = req.params.attendeeId;
      const email = bodyObject(req).email;
      if (typeof attendeeId !== "string" || !UUID.test(attendeeId)) throw new NotFoundError("signup");
      if (typeof email !== "string" || email.length === 0 || email.length > 254) {
        throw new ValidationError({ email: "email must be a valid address" });
      }
      res.json(await deps.cancelSignUp(id, attendeeId, email));
    }),
  );

  app.get(
    "/api/events/:id/stream",
    route(async (req, res) => {
      const id = eventId(req);
      const state: {
        closed: boolean;
        heartbeat?: NodeJS.Timeout;
        unsubscribe?: () => Promise<void>;
      } = { closed: false };
      const cleanup = () => {
        state.closed = true;
        if (state.heartbeat) clearInterval(state.heartbeat);
        if (state.unsubscribe) void state.unsubscribe().catch(() => undefined);
      };
      res.on("close", cleanup);

      const stop = await deps.streamUpdates(id, (update) => {
        if (state.closed) return;
        res.write(`event: seats\ndata: ${JSON.stringify({
          eventId: update.eventId,
          confirmed: update.confirmed,
          seatsLeft: update.seatsLeft,
          waitlistLength: update.waitlistLength,
        })}\n\n`);
      });
      state.unsubscribe = stop;
      if (state.closed) {
        cleanup();
        return;
      }
      res.status(200).set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
      res.write(": connected\n\n");
      state.heartbeat = setInterval(() => {
        res.write(": heartbeat\n\n");
      }, heartbeatMs);
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: "not found", requestId: res.locals.requestId as string });
  });

  // Express identifies error handlers by their four-argument signature
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const requestId = res.locals.requestId as string;
    let status = 500;
    let body: Record<string, unknown> = { error: "internal error" };
    if (err instanceof ValidationError) {
      status = 400;
      body = { error: "validation failed", fields: err.fields };
    } else if (err instanceof NotFoundError) {
      status = 404;
      body = { error: "not found" };
    } else if (err instanceof DuplicateEmailError) {
      status = 409;
      body = { error: "email already signed up for this event" };
    } else if (err instanceof UnavailableError) {
      status = 503;
      body = { error: "service temporarily unavailable" };
    } else if (typeof err === "object" && err !== null && "type" in err) {
      const type = (err).type;
      if (type === "entity.too.large") {
        status = 413;
        body = { error: "payload too large" };
      } else if (type === "entity.parse.failed") {
        status = 400;
        body = { error: "invalid JSON" };
      }
    }
    if (status === 500) {
      log(`${requestId} error ${err instanceof Error ? err.name : "unknown"}`);
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status).json({ ...body, requestId });
  });

  return app;
}
