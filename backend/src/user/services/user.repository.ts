import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto } from '../dto/create-user.dto';

/**
 * Password hashes are never part of a normal read. The old schema used
 * `select: false`; the Prisma equivalent is `omit`, kept in one place so a new
 * query cannot forget it.
 */
const WITHOUT_PASSWORD = { password: true } satisfies Prisma.UserOmit;

const LIST_ORDER: Prisma.UserOrderByWithRelationInput[] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateUserDto) {
    return this.prisma.user.create({
      data: { phonenumber: dto.phonenumber },
    });
  }

  async findByPhone(phonenumber: string, withPassword = false) {
    return this.prisma.user.findUnique({
      where: { phonenumber },
      ...(withPassword ? {} : { omit: WITHOUT_PASSWORD }),
    });
  }

  async findById(id: string, withPassword = false) {
    const userId = toUuidOrNull(id);
    if (!userId) return null;
    return this.prisma.user.findUnique({
      where: { id: userId },
      ...(withPassword ? {} : { omit: WITHOUT_PASSWORD }),
    });
  }

  /**
   * `currentPlan` is the admin DTO's name for the relation; the scalar column
   * is `currentPlanId`. Everything else is a column of the same name.
   */
  /**
   * `tx` joins the write to the caller's transaction (#206): the profile edit
   * and its audit row commit or roll back together.
   */
  async updateUser(
    id: string,
    dto: Record<string, unknown>,
    tx?: Prisma.TransactionClient,
  ) {
    const userId = toUuidOrNull(id);
    if (!userId) return null;

    const { currentPlan, ...rest } = dto;
    // The old schema lowercased emails; PostgreSQL's unique index is
    // case-sensitive, so the write path must keep doing it.
    if (typeof rest.email === 'string') rest.email = rest.email.toLowerCase();
    const data = {
      ...rest,
      ...(currentPlan !== undefined ? { currentPlanId: currentPlan } : {}),
    } as Prisma.UserUncheckedUpdateInput;

    const db: Pick<Prisma.TransactionClient, 'user'> = tx ?? this.prisma;
    return db.user.update({ where: { id: userId }, data });
  }

  async getUsers({
    search = '',
    role = 'all',
    skip = 0,
    limit = 10,
  }: {
    search?: string;
    role?: 'user' | 'admin' | 'all';
    skip?: number;
    limit?: number;
  }) {
    const take = Math.max(1, Math.min(100, limit));
    const where: Prisma.UserWhereInput = {};

    if (role !== 'all') where.role = role;

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phonenumber: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: LIST_ORDER,
        omit: WITHOUT_PASSWORD,
      }),
      this.prisma.user.count({ where }),
    ]);

    return { items, total };
  }

  /** `deleteMany` preserves the old "missing id is a no-op" behaviour. */
  async deleteUser(id: string) {
    const userId = toUuidOrNull(id);
    if (!userId) return;
    await this.prisma.user.deleteMany({ where: { id: userId } });
  }
}
