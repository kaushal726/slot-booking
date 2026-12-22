import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

/** Sent as `{ error, code?, field? }`. Messages never name a specific record. */
export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code?: string;
  readonly field?: string;

  constructor(status: ContentfulStatusCode, message: string, code?: string, field?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export const MESSAGES = {
  badInput: "Please check the details and try again.",
  signIn: "Please sign in to continue.",
  forbidden: "You don't have access to this.",
  notFound: "We couldn't find what you were looking for.",
  stale: "This was changed by someone else. Refresh and try again.",
  server: "Something went wrong. Please try again.",
  tooMany: "Too many attempts. Please wait a few minutes and try again.",
  planEnded: "The plan has ended. Renew it to continue.",
} as const;

export const badInput = (message: string = MESSAGES.badInput, field?: string) => new ApiError(400, message, "bad_input", field);
export const notFound = () => new ApiError(404, MESSAGES.notFound, "not_found");
export const forbidden = () => new ApiError(403, MESSAGES.forbidden, "forbidden");
/** One Gmail, one account. The database enforces it; this turns its refusal into an answer, and passes anything else on. */
export const gmailTaken = (error: unknown) =>
  String(error).includes("UNIQUE constraint failed: shop_members") ? new ApiError(409, "This Gmail is already used in an account. Use another one.", "duplicate", "ownerEmail") : error;
export const stale = () => new ApiError(409, MESSAGES.stale, "stale");

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const isCustom = issue?.code === "custom";
  throw badInput(isCustom ? issue.message : MESSAGES.badInput, issue?.path.join(".") || undefined);
}

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badInput();
  }
  return parse(schema, body);
}

export const readQuery = <T extends z.ZodType>(c: Context, schema: T): z.output<T> => parse(schema, c.req.query());
