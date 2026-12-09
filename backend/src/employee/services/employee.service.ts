import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PlanLimitsService } from 'src/subscription/services/plan-limits.service';
import { TokenService } from 'src/auth/services/token.service';
import {
  isPrismaCode,
  isUniqueViolation,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import { toUuidOrNull } from 'src/common/utils/uuid';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateEmployeeDto,
  UpdateEmployeeDto,
} from '../dto/create-employee.dto';
import { EmployeeSerializer } from '../serializers/employee.serializer';

/** The wire returns the register ids, so every read includes the link rows. */
const WITH_REGISTERS = {
  cashRegisters: { select: { cashRegisterId: true } },
} as const satisfies Prisma.EmployeeInclude;

/**
 * Employee CRUD and the two auth-facing lookups.
 *
 * Plain Prisma rows everywhere: there is no document method to call, so the
 * password hash is written here (`bcrypt.hash`, cost 10) and the auth module
 * compares the returned plain row's `password` itself. Ownership is part of
 * every `where` clause; a foreign row is a 404, never a 403.
 */
@Injectable()
export class EmployeeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planLimits: PlanLimitsService,
    private readonly tokenService: TokenService,
  ) {}

  async create(ownerId: string, dto: CreateEmployeeDto) {
    await this.planLimits.assertCanCreate(ownerId, 'employees');

    const username = dto.username.toLowerCase();
    const existing = await this.prisma.employee.findUnique({
      where: { username },
      select: { id: true },
    });
    if (existing) throw new ConflictException('employee.username_exists');

    const registerIds = await this.validateRegisters(
      ownerId,
      dto.cashRegisterIds,
    );

    try {
      const data: Prisma.EmployeeUncheckedCreateInput = {
        ownerId,
        username,
        password: await bcrypt.hash(dto.password, 10),
        name: dto.name,
        position: dto.position,
        isActive: true,
      };
      if (registerIds.length > 0) {
        data.cashRegisters = {
          create: registerIds.map((cashRegisterId) => ({ cashRegisterId })),
        };
      }
      const emp = await this.prisma.employee.create({
        data,
        include: WITH_REGISTERS,
      });
      return { employee: EmployeeSerializer.serialize(emp) };
    } catch (err) {
      // The pre-check is a courtesy; the unique index is the authority. Two
      // concurrent creates can both pass it, and one must still see a 409.
      if (isUniqueViolation(err)) {
        throw new ConflictException('employee.username_exists');
      }
      throw err;
    }
  }

  async list(ownerId: string) {
    const items = await this.prisma.employee.findMany({
      where: { ownerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: WITH_REGISTERS,
    });
    return { items: items.map((e) => EmployeeSerializer.serialize(e)) };
  }

  /** The owner-scoped row (with registers) or 404 — used by every write path. */
  async findById(ownerId: string, id: string) {
    const employeeId = toUuidOrNull(id);
    if (!employeeId) throw new NotFoundException('employee.not_found');
    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, ownerId },
      include: WITH_REGISTERS,
    });
    if (!emp) throw new NotFoundException('employee.not_found');
    return emp;
  }

  async get(ownerId: string, id: string) {
    const emp = await this.findById(ownerId, id);
    return { employee: EmployeeSerializer.serialize(emp) };
  }

  async update(ownerId: string, id: string, dto: UpdateEmployeeDto) {
    // Ownership is enforced by the read; `ownerId` is immutable on the row, so
    // the write itself only needs the (unique) id.
    const emp = await this.findById(ownerId, id);

    const data: Prisma.EmployeeUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.position !== undefined) data.position = dto.position;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.password) data.password = await bcrypt.hash(dto.password, 10);
    if (dto.cashRegisterIds !== undefined) {
      const registerIds = await this.validateRegisters(
        ownerId,
        dto.cashRegisterIds,
      );
      // One nested write: delete + create travel together, so the join table is
      // never left half-replaced.
      data.cashRegisters = {
        deleteMany: {},
        create: registerIds.map((cashRegisterId) => ({ cashRegisterId })),
      };
    }

    try {
      const updated = await this.prisma.employee.update({
        where: { id: emp.id },
        data,
        include: WITH_REGISTERS,
      });
      if (dto.isActive === false) {
        await this.tokenService.revokeAllSessions(emp.id);
      } else if (dto.isActive === true) {
        await this.tokenService.clearAccountBlacklist(emp.id);
      }
      return { employee: EmployeeSerializer.serialize(updated) };
    } catch (err) {
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('employee.not_found');
      }
      throw err;
    }
  }

  async remove(ownerId: string, id: string) {
    const emp = await this.findById(ownerId, id);
    const openShift = await this.prisma.shift.findFirst({
      where: { employeeId: emp.id, status: 'open' },
      select: { id: true },
    });
    if (openShift) throw new BadRequestException('employee.has_open_shift');

    // FKs are `SetNull` on shifts/orders, so deleting the row keeps history.
    await this.prisma.employee.deleteMany({ where: { id: emp.id } });
    return { message: 'employee.deleted' };
  }

  /**
   * All-or-nothing register check: one owner-scoped query, and a count
   * mismatch means at least one id is unknown or belongs to another tenant.
   * The caller writes only after this returns.
   */
  private async validateRegisters(ownerId: string, ids?: string[]) {
    if (!ids || ids.length === 0) return [];
    const registers = await this.prisma.cashRegister.findMany({
      where: { id: { in: ids }, ownerId },
      select: { id: true },
    });
    if (registers.length !== ids.length) {
      throw new BadRequestException('employee.invalid_cash_register');
    }
    return registers.map((r) => r.id);
  }

  /** Login lookup: the plain row, password hash included (bcrypt in auth). */
  async findByUsername(username: string) {
    const emp = await this.prisma.employee.findUnique({
      where: { username: username.toLowerCase() },
      include: WITH_REGISTERS,
    });
    return emp;
  }

  /** Refresh/profile lookup by id: the plain row, password hash included. */
  async findByIdAny(id: string) {
    const employeeId = toUuidOrNull(id);
    if (!employeeId) return null;
    const emp = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: WITH_REGISTERS,
    });
    return emp;
  }
}
