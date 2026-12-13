/**
 * Print-job domain module. Routes should call these functions instead of
 * updating `prisma.printJob` directly, so state rules, credit handling and
 * notifications stay in one place.
 *
 *  - status.ts   status constants (JOB_STATUS, PRICE_STATUS)
 *  - rules.ts    which state each action requires (pure, unit-tested)
 *  - schemas.ts  Zod schemas for request bodies
 *  - service.ts  the actions themselves (DB + side effects)
 */
export * from './status';
export * from './rules';
export * from './schemas';
export * as printJobs from './service';
