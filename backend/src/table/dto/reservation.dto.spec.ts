import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { ValidationError } from 'class-validator';
import { CreateReservationDto } from './create-reservation.dto';
import { UpdateReservationDto } from './update-reservation.dto';
import { ListReservationsDto } from './list-reservations.dto';
import { CreateWaitlistEntryDto } from './create-waitlist-entry.dto';
import { UpdateWaitlistEntryDto } from './update-waitlist-entry.dto';
import { ListWaitlistEntriesDto } from './list-waitlist-entries.dto';

async function validateDto<T extends object>(
  dtoClass: new () => T,
  body: Record<string, unknown>,
): Promise<ValidationError[]> {
  return validate(plainToInstance(dtoClass, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
}

/** Every constraint message recorded for one property. */
function messagesFor(errors: ValidationError[], property: string): unknown[] {
  const error = errors.find((item) => item.property === property);
  return Object.values(error?.constraints ?? {});
}

const reservationId = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';
const tableId = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5c';

function booking(overrides: Record<string, unknown> = {}) {
  return {
    tableId,
    customerName: 'سارا',
    startsAt: '2026-12-20T18:00:00.000Z',
    endsAt: '2026-12-20T19:30:00.000Z',
    partySize: 4,
    ...overrides,
  };
}

describe('CreateReservationDto (#278)', () => {
  it('accepts a table, a customer and a positive window', async () => {
    expect(await validateDto(CreateReservationDto, booking())).toHaveLength(0);
  });

  it('coerces a multipart/query party size string to a number', async () => {
    const dto = plainToInstance(
      CreateReservationDto,
      booking({ partySize: '6' }),
    );

    expect(dto.partySize).toBe(6);
    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
  });

  it('rejects an end that is not strictly after the start', async () => {
    for (const endsAt of [
      '2026-12-20T18:00:00.000Z',
      '2026-12-20T17:00:00.000Z',
    ]) {
      const errors = await validateDto(
        CreateReservationDto,
        booking({ endsAt }),
      );

      expect(messagesFor(errors, 'endsAt')).toContain(
        'table.reservation_time_invalid',
      );
    }
  });

  it('rejects an unparseable date with the same key', async () => {
    const errors = await validateDto(
      CreateReservationDto,
      booking({ startsAt: 'not-a-date' }),
    );

    expect(messagesFor(errors, 'startsAt')).toContain(
      'table.reservation_time_invalid',
    );
  });

  it.each([0, -1, 1.5, 'abc'])(
    'rejects party size %p with its own key',
    async (partySize) => {
      const errors = await validateDto(
        CreateReservationDto,
        booking({ partySize }),
      );

      expect(messagesFor(errors, 'partySize')).toContain(
        'table.reservation_party_size_invalid',
      );
    },
  );

  it('rejects a blank customer name with its own key', async () => {
    const errors = await validateDto(
      CreateReservationDto,
      booking({ customerName: '   ' }),
    );

    expect(errors).toHaveLength(1);
    expect(Object.values(errors[0].constraints ?? {})).toContain(
      'table.customer_name_required',
    );
  });

  it('rejects a malformed table id', async () => {
    const errors = await validateDto(
      CreateReservationDto,
      booking({ tableId: 'x' }),
    );

    expect(errors.some((error) => error.property === 'tableId')).toBe(true);
  });

  it('rejects an undeclared field (strict global pipe)', async () => {
    const errors = await validateDto(
      CreateReservationDto,
      booking({ userId: tableId }),
    );

    expect(errors.some((error) => error.property === 'userId')).toBe(true);
  });
});

describe('UpdateReservationDto (#278)', () => {
  it('accepts a partial change with the target id', async () => {
    expect(
      await validateDto(UpdateReservationDto, {
        id: reservationId,
        notes: 'کنار پنجره',
      }),
    ).toHaveLength(0);
  });

  it('accepts a lone end without comparing it to an absent start', async () => {
    // The service merges the window with the stored row; the DTO cannot.
    expect(
      await validateDto(UpdateReservationDto, {
        id: reservationId,
        endsAt: '2026-12-20T21:00:00.000Z',
      }),
    ).toHaveLength(0);
  });

  it('rejects both bounds in the wrong order', async () => {
    const errors = await validateDto(UpdateReservationDto, {
      id: reservationId,
      startsAt: '2026-12-20T21:00:00.000Z',
      endsAt: '2026-12-20T20:00:00.000Z',
    });

    expect(messagesFor(errors, 'endsAt')).toContain(
      'table.reservation_time_invalid',
    );
  });

  it('rejects an unknown status', async () => {
    const errors = await validateDto(UpdateReservationDto, {
      id: reservationId,
      status: 'done',
    });

    expect(errors.some((error) => error.property === 'status')).toBe(true);
  });

  it('rejects an explicit null instead of treating it as absent', async () => {
    const errors = await validateDto(UpdateReservationDto, {
      id: reservationId,
      notes: null,
    });

    expect(errors.some((error) => error.property === 'notes')).toBe(true);
  });

  it('rejects a malformed target id', async () => {
    const errors = await validateDto(UpdateReservationDto, { id: 'nope' });

    expect(errors.some((error) => error.property === 'id')).toBe(true);
  });
});

describe('reservation and waitlist list DTOs (#278)', () => {
  it('accepts a known status filter on both lists', async () => {
    expect(
      await validateDto(ListReservationsDto, { status: 'confirmed' }),
    ).toHaveLength(0);
    expect(
      await validateDto(ListWaitlistEntriesDto, { status: 'waiting' }),
    ).toHaveLength(0);
  });

  it('rejects an unknown status filter on both lists', async () => {
    const reservationErrors = await validateDto(ListReservationsDto, {
      status: 'done',
    });
    const waitlistErrors = await validateDto(ListWaitlistEntriesDto, {
      status: 'done',
    });

    expect(reservationErrors.some((error) => error.property === 'status')).toBe(
      true,
    );
    expect(waitlistErrors.some((error) => error.property === 'status')).toBe(
      true,
    );
  });

  it('keeps the shared paging bounds', async () => {
    const errors = await validateDto(ListReservationsDto, { limit: 101 });

    expect(errors.some((error) => error.property === 'limit')).toBe(true);
  });
});

describe('waitlist DTOs (#278)', () => {
  it('accepts a party and rejects a non-positive size', async () => {
    expect(
      await validateDto(CreateWaitlistEntryDto, {
        customerName: 'علی',
        partySize: 2,
      }),
    ).toHaveLength(0);

    const errors = await validateDto(CreateWaitlistEntryDto, {
      customerName: 'علی',
      partySize: 0,
    });
    expect(errors.some((error) => error.property === 'partySize')).toBe(true);
  });

  it('rejects a blank customer name with its own key', async () => {
    const errors = await validateDto(CreateWaitlistEntryDto, {
      customerName: '  ',
      partySize: 2,
    });

    expect(Object.values(errors[0].constraints ?? {})).toContain(
      'table.customer_name_required',
    );
  });

  it('accepts a known waitlist status on update and rejects an unknown one', async () => {
    expect(
      await validateDto(UpdateWaitlistEntryDto, {
        id: reservationId,
        status: 'seated',
      }),
    ).toHaveLength(0);

    const errors = await validateDto(UpdateWaitlistEntryDto, {
      id: reservationId,
      status: 'done',
    });
    expect(errors.some((error) => error.property === 'status')).toBe(true);
  });
});
