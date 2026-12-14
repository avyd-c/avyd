import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateTableDto } from './create-table.dto';
import { UpdateTableDto } from './update-table.dto';
import { ListTablesDto } from './list-tables.dto';
import { CreateFloorSectionDto } from './create-floor-section.dto';
import { UpdateFloorSectionDto } from './update-floor-section.dto';

async function validateDto<T extends object>(
  dtoClass: new () => T,
  body: Record<string, unknown>,
) {
  return validate(plainToInstance(dtoClass, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
}

const tableId = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';
const sectionId = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5c';

describe('CreateTableDto (#277)', () => {
  it('accepts a label and a positive capacity', async () => {
    expect(
      await validateDto(CreateTableDto, { label: 'T-4', capacity: 4 }),
    ).toHaveLength(0);
  });

  it('coerces a multipart/query capacity string to a number', async () => {
    const dto = plainToInstance(CreateTableDto, {
      label: 'T-4',
      capacity: '12',
    });

    expect(dto.capacity).toBe(12);
    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
  });

  it.each([0, -3, 1.5, 'abc'])(
    'rejects capacity %p with its own key',
    async (capacity) => {
      const errors = await validateDto(CreateTableDto, {
        label: 'T-4',
        capacity,
      });

      expect(errors).toHaveLength(1);
      expect(errors[0].property).toBe('capacity');
      expect(Object.values(errors[0].constraints ?? {})).toContain(
        'table.capacity_invalid',
      );
    },
  );

  it('rejects a blank label with its own key', async () => {
    const errors = await validateDto(CreateTableDto, {
      label: '   ',
      capacity: 4,
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('label');
    expect(Object.values(errors[0].constraints ?? {})).toContain(
      'table.label_required',
    );
  });

  it('rejects a malformed floor section id', async () => {
    const errors = await validateDto(CreateTableDto, {
      label: 'T-4',
      capacity: 4,
      floorSectionId: 'not-a-uuid',
    });

    expect(errors.some((error) => error.property === 'floorSectionId')).toBe(
      true,
    );
  });

  it('rejects an undeclared field (strict global pipe)', async () => {
    const errors = await validateDto(CreateTableDto, {
      label: 'T-4',
      capacity: 4,
      userId: tableId,
    });

    expect(errors.some((error) => error.property === 'userId')).toBe(true);
  });
});

describe('UpdateTableDto (#277)', () => {
  it('accepts a partial change with the target id', async () => {
    expect(
      await validateDto(UpdateTableDto, { id: tableId, capacity: 6 }),
    ).toHaveLength(0);
  });

  it('accepts null to ungroup a table', async () => {
    expect(
      await validateDto(UpdateTableDto, { id: tableId, floorSectionId: null }),
    ).toHaveLength(0);
  });

  it('rejects an empty label when it is sent', async () => {
    const errors = await validateDto(UpdateTableDto, {
      id: tableId,
      label: '',
    });

    expect(errors.some((error) => error.property === 'label')).toBe(true);
  });

  it('rejects a malformed target id', async () => {
    const errors = await validateDto(UpdateTableDto, { id: 'nope' });

    expect(errors.some((error) => error.property === 'id')).toBe(true);
  });
});

describe('ListTablesDto (#277)', () => {
  it('reads the boolean filter from its query string', () => {
    expect(plainToInstance(ListTablesDto, { isActive: 'true' }).isActive).toBe(
      true,
    );
    expect(plainToInstance(ListTablesDto, { isActive: 'false' }).isActive).toBe(
      false,
    );
    expect(plainToInstance(ListTablesDto, {}).isActive).toBeUndefined();
  });

  it('rejects a filter that is neither true nor false', async () => {
    const errors = await validateDto(ListTablesDto, { isActive: 'yes' });

    expect(errors.some((error) => error.property === 'isActive')).toBe(true);
  });

  it('rejects a malformed floor section filter', async () => {
    const errors = await validateDto(ListTablesDto, {
      floorSectionId: 'not-a-uuid',
    });

    expect(errors.some((error) => error.property === 'floorSectionId')).toBe(
      true,
    );
  });

  it('keeps the shared paging bounds', async () => {
    const errors = await validateDto(ListTablesDto, { limit: 101 });

    expect(errors.some((error) => error.property === 'limit')).toBe(true);
  });
});

describe('floor-section DTOs (#277)', () => {
  it('accepts a name and coerces the display order', async () => {
    const dto = plainToInstance(CreateFloorSectionDto, {
      name: 'تراس',
      sortOrder: '3',
    });

    expect(dto.sortOrder).toBe(3);
    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
  });

  it('rejects a blank name with its own key', async () => {
    const errors = await validateDto(CreateFloorSectionDto, { name: '  ' });

    expect(errors).toHaveLength(1);
    expect(Object.values(errors[0].constraints ?? {})).toContain(
      'table.floor_section_name_required',
    );
  });

  it('rejects a negative display order', async () => {
    const errors = await validateDto(CreateFloorSectionDto, {
      name: 'تراس',
      sortOrder: -1,
    });

    expect(errors.some((error) => error.property === 'sortOrder')).toBe(true);
  });

  it('rejects an empty name on update when it is sent', async () => {
    const errors = await validateDto(UpdateFloorSectionDto, {
      id: sectionId,
      name: '',
    });

    expect(errors.some((error) => error.property === 'name')).toBe(true);
  });
});

describe('optional fields reject null (#277 review)', () => {
  it('rejects a null isActive on create and update instead of skipping it', async () => {
    const created = await validateDto(CreateTableDto, {
      label: 'T-4',
      capacity: 4,
      isActive: null,
    });
    const updated = await validateDto(UpdateTableDto, {
      id: tableId,
      isActive: null,
    });

    for (const errors of [created, updated]) {
      expect(errors.some((error) => error.property === 'isActive')).toBe(true);
    }
  });

  it('still accepts false, which is a value and not a blank', async () => {
    expect(
      await validateDto(CreateTableDto, {
        label: 'T-4',
        capacity: 4,
        isActive: false,
      }),
    ).toHaveLength(0);
  });

  it('rejects a null sortOrder on both floor-section DTOs', async () => {
    const created = await validateDto(CreateFloorSectionDto, {
      name: 'تراس',
      sortOrder: null,
    });
    const updated = await validateDto(UpdateFloorSectionDto, {
      id: sectionId,
      sortOrder: null,
    });

    for (const errors of [created, updated]) {
      expect(errors.some((error) => error.property === 'sortOrder')).toBe(true);
    }
  });

  it('still accepts zero, which is a valid display order', async () => {
    expect(
      await validateDto(CreateFloorSectionDto, {
        name: 'تراس',
        sortOrder: 0,
      }),
    ).toHaveLength(0);
  });
});
