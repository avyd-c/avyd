import {
  activeOrderStatuses,
  allowedNext,
  isFinalStatus,
  isOrderPaymentMethodAllowed,
  isOrderStatus,
  isValidTransition,
  ORDER_PAYMENT_METHODS,
  ORDER_SOURCES,
  ORDER_STATUSES,
  resolveOrderTypes,
} from './order-status';

describe('order status machine', () => {
  it('advances through the happy path step by step', () => {
    const path = [
      ['pending', 'confirmed'],
      ['confirmed', 'preparing'],
      ['preparing', 'ready'],
      ['ready', 'served'],
      ['served', 'completed'],
    ] as const;
    for (const [from, to] of path) {
      expect(isValidTransition(from, to)).toBe(true);
    }
  });

  it('rejects jumps over intermediate states', () => {
    expect(isValidTransition('pending', 'preparing')).toBe(false);
    expect(isValidTransition('pending', 'ready')).toBe(false);
    expect(isValidTransition('confirmed', 'ready')).toBe(false);
    expect(isValidTransition('preparing', 'served')).toBe(false);
  });

  it('rejects leaving terminal states', () => {
    for (const status of ORDER_STATUSES) {
      expect(isValidTransition('completed', status)).toBe(false);
      expect(isValidTransition('cancelled', status)).toBe(false);
    }
  });

  it('lets the owner cancel from any non-final status', () => {
    for (const s of [
      'pending',
      'confirmed',
      'preparing',
      'ready',
      'served',
    ] as const) {
      expect(allowedNext(s, 'owner')).toContain('cancelled');
    }
    expect(allowedNext('completed', 'owner')).toEqual([]);
    expect(allowedNext('cancelled', 'owner')).toEqual([]);
  });

  it('lets the customer cancel only from pending/confirmed', () => {
    expect(allowedNext('pending', 'customer')).toEqual(['cancelled']);
    expect(allowedNext('confirmed', 'customer')).toEqual(['cancelled']);
    expect(allowedNext('preparing', 'customer')).toEqual([]);
    expect(allowedNext('ready', 'customer')).toEqual([]);
    expect(allowedNext('served', 'customer')).toEqual([]);
  });

  it('marks completed and cancelled as final', () => {
    expect(isFinalStatus('completed')).toBe(true);
    expect(isFinalStatus('cancelled')).toBe(true);
    expect(isFinalStatus('served')).toBe(false);
    expect(isFinalStatus('pending')).toBe(false);
  });

  it('derives the open statuses as the exact complement of final', () => {
    // Table occupancy reads this list: a status that is final must never keep
    // a table occupied, and a non-final one must never release it.
    expect(activeOrderStatuses()).toEqual([
      'pending',
      'confirmed',
      'preparing',
      'ready',
      'served',
    ]);
    for (const status of ORDER_STATUSES) {
      expect(activeOrderStatuses().includes(status)).toBe(
        !isFinalStatus(status),
      );
    }
  });

  it('guards unknown status strings', () => {
    expect(isOrderStatus('pending')).toBe(true);
    expect(isOrderStatus('shipped')).toBe(false);
    expect(isOrderStatus(undefined)).toBe(false);
  });

  it('locks the cashier wire vocabularies (#143)', () => {
    expect([...ORDER_PAYMENT_METHODS]).toEqual(['cash', 'card', 'credit']);
    expect((ORDER_PAYMENT_METHODS as readonly string[]).includes('bar')).toBe(
      false,
    );
    expect((ORDER_SOURCES as readonly string[]).includes('pos')).toBe(true);
  });
});

describe('business order settings (#205)', () => {
  it('narrows the order types to the configured methods', () => {
    expect(resolveOrderTypes(['dine_in', 'qr'])).toEqual(['dine_in']);
    expect(resolveOrderTypes(['delivery', 'takeaway'])).toEqual([
      'takeaway',
      'delivery',
    ]);
  });

  it('accepts every order type when none is configured', () => {
    expect(resolveOrderTypes([])).toEqual(['dine_in', 'takeaway', 'delivery']);
    expect(resolveOrderTypes(['qr', 'online'])).toEqual([
      'dine_in',
      'takeaway',
      'delivery',
    ]);
  });

  it('accepts every payment method when none is configured', () => {
    for (const method of ['cash', 'card', 'credit']) {
      expect(isOrderPaymentMethodAllowed(method, [])).toBe(true);
    }
  });

  it('keeps credit allowed but drops unconfigured cash/card', () => {
    expect(isOrderPaymentMethodAllowed('cash', ['card'])).toBe(false);
    expect(isOrderPaymentMethodAllowed('card', ['card'])).toBe(true);
    expect(isOrderPaymentMethodAllowed('credit', ['card'])).toBe(true);
  });
});
