import { describe, expect, it } from 'vitest';
import {
  ruleViolation, ruleWhere, creditsForPrice, acceptWindowExpired, shouldDeductAdminCredits,
  JOB_STATUS, PRICE_STATUS, ACCEPT_TIMEOUT_MS,
} from '@/lib/print-jobs';

const job = (status: string, priceStatus: string = PRICE_STATUS.UNPAID) => ({ status, priceStatus });

describe('ruleViolation', () => {
  it('allows price decision only when quoted', () => {
    expect(ruleViolation('decidePrice', job('pending', 'quoted'))).toBeNull();
    expect(ruleViolation('decidePrice', job('pending', 'validated'))).toMatch(/cotizado/);
  });

  it('allows paying only when the price is validated', () => {
    expect(ruleViolation('payWithCredits', job('pending', 'validated'))).toBeNull();
    expect(ruleViolation('payWithCredits', job('pending', 'confirmed'))).not.toBeNull();
    expect(ruleViolation('uploadPaymentProof', job('pending', 'quoted'))).not.toBeNull();
  });

  it('follows the maker flow accept → start → complete', () => {
    expect(ruleViolation('accept', job(JOB_STATUS.ASSIGNED))).toBeNull();
    expect(ruleViolation('accept', job(JOB_STATUS.CORRECTION_REQUESTED))).toBeNull();
    expect(ruleViolation('accept', job(JOB_STATUS.PRINTING))).not.toBeNull();
    expect(ruleViolation('start', job(JOB_STATUS.ACCEPTED))).toBeNull();
    expect(ruleViolation('start', job(JOB_STATUS.ASSIGNED))).not.toBeNull();
    expect(ruleViolation('complete', job(JOB_STATUS.PRINTING))).toBeNull();
    expect(ruleViolation('complete', job(JOB_STATUS.ACCEPTED))).not.toBeNull();
  });

  it('only lets customers act on needs_revision jobs for corrections', () => {
    expect(ruleViolation('requestCorrection', job(JOB_STATUS.NEEDS_REVISION))).toBeNull();
    expect(ruleViolation('resubmit', job(JOB_STATUS.COMPLETED))).not.toBeNull();
  });
});

describe('ruleWhere', () => {
  it('builds the conditional where used for atomic transitions', () => {
    expect(ruleWhere('start')).toEqual({ status: { in: ['accepted'] } });
    expect(ruleWhere('payWithCredits')).toEqual({ priceStatus: { in: ['validated'] } });
  });
});

describe('creditsForPrice', () => {
  it('rounds up at RD$15 per credit', () => {
    expect(creditsForPrice(15)).toBe(1);
    expect(creditsForPrice(16)).toBe(2);
    expect(creditsForPrice(1500)).toBe(100);
  });
});

describe('acceptWindowExpired', () => {
  const now = Date.now();
  it('expires assigned jobs after the timeout', () => {
    expect(acceptWindowExpired({ status: 'assigned', assignedAt: new Date(now - ACCEPT_TIMEOUT_MS - 1) }, now)).toBe(true);
    expect(acceptWindowExpired({ status: 'assigned', assignedAt: new Date(now - 1000) }, now)).toBe(false);
  });
  it('never expires correction_requested jobs', () => {
    expect(acceptWindowExpired({ status: 'correction_requested', assignedAt: new Date(0) }, now)).toBe(false);
  });
});

describe('shouldDeductAdminCredits', () => {
  it('deducts the first time a cost is set', () => {
    expect(shouldDeductAdminCredits({ currentCost: 0, newCost: 50, alreadyDeducted: false })).toBe(true);
  });
  it('does not deduct when only changing an existing cost', () => {
    expect(shouldDeductAdminCredits({ currentCost: 30, newCost: 50, alreadyDeducted: false })).toBe(false);
  });
  it('deducts on explicit request', () => {
    expect(shouldDeductAdminCredits({ deductCredits: true, currentCost: 50, newCost: 50, alreadyDeducted: false })).toBe(true);
  });
  it('never deducts twice or zero', () => {
    expect(shouldDeductAdminCredits({ deductCredits: true, currentCost: 50, newCost: 50, alreadyDeducted: true })).toBe(false);
    expect(shouldDeductAdminCredits({ deductCredits: true, currentCost: 0, newCost: 0, alreadyDeducted: false })).toBe(false);
  });
});
