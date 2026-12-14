import {
  blockingReservationStatuses,
  isReservationStatus,
  isValidReservationTransition,
  isValidWaitlistTransition,
  RESERVATION_STATUSES,
  WAITLIST_STATUSES,
} from './reservation-status';

describe('reservation status machine (#278)', () => {
  it('allows the happy path pending → confirmed → seated', () => {
    expect(isValidReservationTransition('pending', 'confirmed')).toBe(true);
    expect(isValidReservationTransition('confirmed', 'seated')).toBe(true);
  });

  it('lets staff cancel or mark a no-show from pending and confirmed', () => {
    for (const from of ['pending', 'confirmed'] as const) {
      expect(isValidReservationTransition(from, 'cancelled')).toBe(true);
      expect(isValidReservationTransition(from, 'no_show')).toBe(true);
    }
  });

  it('treats cancelled and no_show as terminal', () => {
    for (const from of ['cancelled', 'no_show'] as const) {
      for (const to of RESERVATION_STATUSES) {
        expect(isValidReservationTransition(from, to)).toBe(false);
      }
    }
  });

  it('never skips confirmation (pending cannot be seated directly)', () => {
    expect(isValidReservationTransition('pending', 'seated')).toBe(false);
  });

  it('blocks every status except cancelled', () => {
    expect(blockingReservationStatuses()).toEqual([
      'pending',
      'confirmed',
      'seated',
      'no_show',
    ]);
  });

  it('recognises exactly the declared statuses', () => {
    expect(isReservationStatus('pending')).toBe(true);
    expect(isReservationStatus('done')).toBe(false);
    expect(isReservationStatus(undefined)).toBe(false);
  });
});

describe('waitlist status machine (#278)', () => {
  it('moves a waiting guest to seated or cancelled', () => {
    expect(isValidWaitlistTransition('waiting', 'seated')).toBe(true);
    expect(isValidWaitlistTransition('waiting', 'cancelled')).toBe(true);
  });

  it('treats seated and cancelled as terminal', () => {
    for (const from of ['seated', 'cancelled'] as const) {
      for (const to of WAITLIST_STATUSES) {
        expect(isValidWaitlistTransition(from, to)).toBe(false);
      }
    }
  });

  it('rejects a repeated status (a transition must move)', () => {
    expect(isValidWaitlistTransition('waiting', 'waiting')).toBe(false);
  });
});
