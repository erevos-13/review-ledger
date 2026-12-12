import { z } from 'zod';

/**
 * Zod schemas for the subset of `gh pr list --json number,author,reviews,comments`
 * that the ledger reads. Unknown fields are kept (loose objects) so real gh output
 * passes through untouched, and every field gh may null out is tolerated.
 */

/** A GitHub actor. `null` when the account was deleted (shown as "ghost" on github.com). */
export const ActorSchema = z
  .looseObject({
    login: z.string().nullish(),
    is_bot: z.boolean().nullish(),
  })
  .nullish();

export const ReviewSchema = z.looseObject({
  author: ActorSchema,
  body: z.string().nullish(),
  state: z.string(),
});

export const CommentSchema = z.looseObject({
  author: ActorSchema,
  body: z.string().nullish(),
});

export const PullRequestSchema = z.looseObject({
  number: z.number().int(),
  author: ActorSchema,
  reviews: z
    .array(ReviewSchema)
    .nullish()
    .transform((v) => v ?? []),
  comments: z
    .array(CommentSchema)
    .nullish()
    .transform((v) => v ?? []),
});

export const PullRequestListSchema = z.array(PullRequestSchema);

export type Actor = z.infer<typeof ActorSchema>;
export type Review = z.infer<typeof ReviewSchema>;
export type Comment = z.infer<typeof CommentSchema>;
export type PullRequest = z.infer<typeof PullRequestSchema>;
/** Input shape accepted by the parser (reviews/comments may be missing or null). */
export type PullRequestInput = z.input<typeof PullRequestSchema>;

export class InputError extends Error {
  override name = 'InputError';
}

/** Validate an already-parsed JSON value as a gh PR list. Throws InputError with a readable message. */
export function parsePullRequests(value: unknown): PullRequest[] {
  const result = PullRequestListSchema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues
      .slice(0, 5)
      .map((i) => `  - ${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`)
      .join('\n');
    throw new InputError(
      `Input is not a gh PR list (expected output of \`gh pr list --json number,author,reviews,comments\`):\n${issues}`,
    );
  }
  return result.data;
}

/** Parse a JSON string as a gh PR list. Throws InputError on bad JSON or bad shape. */
export function parsePullRequestsJson(text: string): PullRequest[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new InputError(`Input is not valid JSON: ${(err as Error).message}`);
  }
  return parsePullRequests(value);
}
