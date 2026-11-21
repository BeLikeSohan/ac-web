const PG_UNIQUE_VIOLATION = '23505';

/** True for a Postgres unique-constraint violation (drizzle may wrap it in `cause`). */
export function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | undefined)?.code;
  return (
    code(err) === PG_UNIQUE_VIOLATION ||
    code((err as { cause?: unknown } | undefined)?.cause) ===
      PG_UNIQUE_VIOLATION
  );
}
