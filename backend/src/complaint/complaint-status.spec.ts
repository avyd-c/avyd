import { isValidComplaintTransition } from './complaint-status';

describe('isValidComplaintTransition', () => {
  it('advances a new complaint to in_review', () => {
    expect(isValidComplaintTransition('new', 'in_review')).toBe(true);
  });

  it('resolves an in_review complaint as resolved or rejected', () => {
    expect(isValidComplaintTransition('in_review', 'resolved')).toBe(true);
    expect(isValidComplaintTransition('in_review', 'rejected')).toBe(true);
  });

  it('rejects skipping the review step (new -> resolved)', () => {
    expect(isValidComplaintTransition('new', 'resolved')).toBe(false);
    expect(isValidComplaintTransition('new', 'rejected')).toBe(false);
  });

  it('rejects reopening a resolved complaint', () => {
    expect(isValidComplaintTransition('resolved', 'in_review')).toBe(false);
    expect(isValidComplaintTransition('resolved', 'new')).toBe(false);
  });

  it('rejects reopening a rejected complaint', () => {
    expect(isValidComplaintTransition('rejected', 'in_review')).toBe(false);
    expect(isValidComplaintTransition('rejected', 'new')).toBe(false);
  });

  it('rejects backwards and sideways moves', () => {
    expect(isValidComplaintTransition('in_review', 'new')).toBe(false);
    expect(isValidComplaintTransition('in_review', 'in_review')).toBe(false);
    expect(isValidComplaintTransition('resolved', 'rejected')).toBe(false);
  });

  it('rejects unknown statuses instead of throwing', () => {
    expect(isValidComplaintTransition('new', 'archived')).toBe(false);
    expect(isValidComplaintTransition('archived', 'new')).toBe(false);
  });
});
