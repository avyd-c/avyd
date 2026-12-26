import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserInfoDto } from '../dto/update-user-info.dto';
import { ListUsersQueryDto } from '../dto/list-users.dto';
import { UserRepository } from './user.repository';
import { FileService } from 'src/upload/file.service';
import { OtpService } from 'src/auth/services/otp.service';
import { MediaService } from 'src/media/services/media.service';
import { UserSerializer } from './user.serializer';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuditService } from 'src/audit/services/audit.service';
import { isUuid, toUuidOrNull } from 'src/common/utils/uuid';
import {
  isUniqueViolation,
  uniqueViolationTargets,
} from 'src/common/prisma/prisma-errors';
import type { User } from 'src/generated/prisma/client';

type UserRow = User & { password?: string | null };

/** True when the value is already a stored Media id, never a legacy path. */
function isMediaId(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && isUuid(value);
}

/** Both recorded forms of one path (Media rows record './uploads/...'). */
function mediaPathVariants(value: string): string[] {
  const bare = value.startsWith('./') ? value.slice(2) : value;
  return [...new Set([value, bare, `./${bare}`])];
}

function makeKeyArray<T>() {
  return <K extends readonly (keyof T)[]>(keys: K) => keys;
}

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    // Kept for ctor compat: file deletion moved to DELETE /media/:id (#137).
    private readonly fileService: FileService,
    private readonly otpService: OtpService,
    // Appended last so the three dependencies above keep their positions.
    // Records one Media row per uploaded logo (slice #117).
    private readonly mediaService: MediaService,
    private readonly prisma: PrismaService,
    // #206: a tenant profile edit appends its audit row in the same
    // transaction. Required, like OrderService: a missing AuditModule must
    // fail at bootstrap instead of committing an edit with no audit row.
    private readonly auditService: AuditService,
  ) {}
  private static readonly ALLOWED_FIELDS = makeKeyArray<UpdateUserInfoDto>()([
    'name',
    'email',
    'phonenumber',
    'province',
    'city',
    'logo',
    'businessType',
    'seatingCapacity',
    'workingHours',
    'workingDays',
    'fullAddress',
    'location',
    'instagramHandle',
    'telegramHandle',
    'menuLanguages',
    'ordering_methods',
    'payment_methods',
    // #215: the pending-order expiry window; zero disables the sweep.
    'pendingOrderTtlMinutes',
    // #309: receipt rates in basis points; one list, so the owner and the
    // admin settings screens write the same two columns.
    'serviceChargeRate',
    'taxRate',
    // #322: loyalty programme settings; the admin DTO inherits the same keys.
    'loyaltyEnabled',
    'loyaltyEarnRate',
    'loyaltyRedemptionValue',
    'loyaltyExpiryDays',
    'businessName',
    'established_date',
    'business_license_number',
    'tax_id',
  ] as const);

  private static pickDefined<T, K extends readonly (keyof T)[]>(
    obj: T,
    keys: K,
  ): Partial<Pick<T, K[number]>> {
    const out = {} as Partial<Pick<T, K[number]>>;
    for (const key of keys) {
      const value = obj[key];
      if (value !== undefined) {
        out[key] = value;
      }
    }
    return out;
  }

  /**
   * Turns a rejected unique-index write into a 409 naming the field that
   * collided. Anything else is returned untouched, so a real outage is never
   * dressed up as a caller mistake. The target is either the column list or
   * the constraint name (`users_email_key`); both contain `email`.
   */
  private contactConflict(err: unknown): unknown {
    if (!isUniqueViolation(err)) return err;
    const collided = uniqueViolationTargets(err);
    const key = collided.includes('email')
      ? 'user.email_already_exists'
      : 'user.phone_already_exists';
    return new ConflictException(key);
  }

  async checkPhone(phone: string) {
    const user = await this.userRepo.findByPhone(phone, true);
    return {
      exists: !!user,
      hasPassword: !!user?.password,
    };
  }

  async create(dto: CreateUserDto): Promise<UserRow> {
    const existing = await this.userRepo.findByPhone(dto.phonenumber);
    if (existing) {
      throw new ConflictException('user.phone_already_exists');
    }

    const user = await this.userRepo.create(dto);
    return user;
  }

  async findById(userId: string, withPassword: boolean = false) {
    return await this.userRepo.findById(userId, withPassword);
  }

  async findByPhone(phone: string, withPassword = false) {
    return await this.userRepo.findByPhone(phone, withPassword);
  }

  async getUser(userId: string) {
    const user = await this.userRepo.findById(userId, true);
    if (!user) throw new NotFoundException('user.user_not_found');
    const [resolved] = await this.withResolvedLogos([user]);
    return { user: UserSerializer.serialize(resolved) };
  }

  async getUsers(query: ListUsersQueryDto) {
    const skip = (query.pageNumber - 1) * query.pageSize;
    const { items, total } = await this.userRepo.getUsers({
      search: query.searchOrDefault,
      role: query.roleOrDefault,
      skip,
      limit: query.pageSize,
    });
    const resolved = await this.withResolvedLogos(items);
    return {
      items: resolved.map((user) => UserSerializer.serialize(user)),
      total,
    };
  }

  async deleteUser(id: string) {
    // Collect owned file paths first: the user delete cascades the Media
    // rows, after which their paths are unreadable. Files are removed
    // best-effort afterwards — an orphan file is safe, a dangling reference
    // is not, and a disk failure must never fail the account delete.
    const uid = toUuidOrNull(id);
    let paths: string[] = [];
    if (uid) {
      try {
        const rows = await this.prisma.media.findMany({
          where: { ownerId: uid },
          select: { path: true },
        });
        paths = rows
          .map((r) => r.path)
          .filter((p): p is string => typeof p === 'string' && p !== '');
      } catch {
        paths = [];
      }
    }
    await this.userRepo.deleteUser(id);
    for (const filePath of paths) {
      try {
        await this.fileService.deleteFile(filePath);
      } catch (err) {
        console.error('delete user file error:', err);
      }
    }
  }

  /**
   * Hashes and stores a new password. The old schema hook hashed on `save()`;
   * with Prisma the write path is explicit, so every caller goes through here
   * and no plaintext password can reach a column.
   */
  async updatePassword(userId: string, password: string): Promise<void> {
    const hash = await bcrypt.hash(password, 10);
    await this.userRepo.updateUser(userId, { password: hash });
  }

  /**
   * Resolves a non-empty incoming logo string to the value to store
   * (Media id hex). Mirrors MenuService.resolveImageToStore: keep-pattern
   * (verbatim id or displayed path) mints nothing, an id attaches the
   * caller's own row (404 otherwise, never 403), a path re-attaches or mints
   * first via mediaService.create (400 on failure). Returns the stored value
   * plus the fresh row id for compensating deletes.
   */
  private async resolveLogoToStore(
    ownerId: string,
    incoming: string,
    opts: { raw?: unknown; resolved?: string } = {},
  ): Promise<{ stored: string; freshMediaId?: string }> {
    const { raw, resolved } = opts;
    if (typeof raw === 'string' && raw !== '' && incoming === raw) {
      return { stored: raw };
    }
    if (
      typeof resolved === 'string' &&
      resolved !== '' &&
      incoming === resolved &&
      !isMediaId(incoming)
    ) {
      const hit = await this.findOwnedMediaByPath(ownerId, incoming);
      return { stored: hit ?? incoming };
    }
    if (isMediaId(incoming)) {
      const media = await this.prisma.media.findUnique({
        where: { id: incoming },
        select: { id: true, ownerId: true },
      });
      if (!media || media.ownerId !== ownerId) {
        throw new NotFoundException('media.media_not_found');
      }
      return { stored: incoming };
    }
    const hit = await this.findOwnedMediaByPath(ownerId, incoming);
    if (hit) return { stored: hit };
    const view = await this.mediaService.create(ownerId, { file: incoming });
    return { stored: view.id, freshMediaId: view.id };
  }

  private async findOwnedMediaByPath(
    ownerId: string,
    logo: string,
  ): Promise<string | null> {
    const hit = await this.prisma.media.findFirst({
      where: { path: { in: mediaPathVariants(logo) }, ownerId },
      select: { id: true },
    });
    return hit?.id ?? null;
  }

  private async compensateFreshMedia(
    freshMediaId: string | undefined,
  ): Promise<void> {
    if (!freshMediaId) return;
    try {
      await this.prisma.media.deleteMany({ where: { id: freshMediaId } });
    } catch (err) {
      console.error('media compensate skipped:', err);
    }
  }

  /** Read-time id -> path for one raw logo value (wire stays paths). */
  private async resolveLogoForRead(logo: unknown): Promise<string> {
    if (typeof logo !== 'string' || logo === '') return '';
    if (!isMediaId(logo)) return logo;
    const media = await this.prisma.media.findUnique({
      where: { id: logo },
      select: { path: true },
    });
    return media?.path ?? '';
  }

  /**
   * Resolves every stored Media id to its path in one query, returning plain
   * copies. Prisma rows are not documents: there is no `toObject()` and no
   * mutation of a cached instance.
   */
  private async withResolvedLogos<T extends { logo: unknown }>(
    users: T[],
  ): Promise<T[]> {
    const ids = [
      ...new Set(
        users
          .map((u) => u.logo)
          .filter((logo): logo is string => isMediaId(logo)),
      ),
    ];
    const paths = new Map<string, string>();
    if (ids.length > 0) {
      const rows = await this.prisma.media.findMany({
        where: { id: { in: ids } },
        select: { id: true, path: true },
      });
      for (const row of rows) paths.set(row.id, row.path);
    }
    return users.map((u) =>
      isMediaId(u.logo) ? { ...u, logo: paths.get(u.logo) ?? '' } : { ...u },
    );
  }

  async updateUserInfo(
    userId: string,
    dto: UpdateUserInfoDto,
    requestId?: string,
  ) {
    const updates = UserService.pickDefined(dto, UserService.ALLOWED_FIELDS);
    // An all-empty body is the caller's own doing, not a missing resource.
    if (Object.keys(updates).length === 0)
      throw new BadRequestException('user.no_items_updated');

    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new NotFoundException('user.user_not_found');
    }

    // #137: logos store Media ids; the file survives replacement (DELETE
    // /media/:id owns it now). Resolve the incoming value pre-write.
    let freshMediaId: string | undefined;
    if (dto.logo === '') {
      // Explicit clear (#597): an empty logo means "remove it", not "leave it".
      updates.logo = null as never;
    } else if (typeof dto.logo === 'string' && dto.logo !== '') {
      const resolved = await this.resolveLogoForRead(user.logo);
      const out = await this.resolveLogoToStore(userId, dto.logo, {
        raw: user.logo,
        resolved,
      });
      updates.logo = out.stored;
      freshMediaId = out.freshMediaId;
    } else if (dto.logo === undefined && user.logo) {
      updates.logo = user.logo;
    }

    const isOtpSend = { email: false, phonenumber: false };

    if (updates.email && updates.email !== user.email) {
      const sent = await this.otpService.sendOtpEmail(updates.email);
      updates.email = undefined;
      // Report the transport's own verdict, not the fact that we tried. Saying
      // `true` after a failed send is what opened an OTP panel the user could
      // never satisfy: the flag drives the panel, and the panel is only
      // answerable if a code was actually delivered.
      isOtpSend.email = sent.success;
    }

    if (updates.phonenumber && updates.phonenumber !== user.phonenumber) {
      const sent = await this.otpService.sendOtpSms(updates.phonenumber);
      updates.phonenumber = undefined;
      isOtpSend.phonenumber = sent.success;
    }

    // Only the fields that actually changed reach the audit row: the email and
    // phone were nulled above when an OTP is still pending, so they are never
    // recorded as written.
    const written = updates as unknown as Record<string, unknown>;
    const changed = Object.keys(written).filter(
      (key) => written[key] !== undefined,
    );
    const snapshot = (source: Record<string, unknown>) =>
      Object.fromEntries(changed.map((key) => [key, source[key] ?? null]));

    try {
      // #206: the profile write and its audit row are one unit. A failed
      // audit rolls the edit back, and the media compensation below still
      // runs for either failure.
      await this.prisma.$transaction(async (tx) => {
        await this.userRepo.updateUser(userId, updates, tx);
        await this.auditService.record(
          {
            actorId: userId,
            ownerId: userId,
            action: 'user.info_updated_successfully',
            targetType: 'user',
            targetId: userId,
            details: {
              before: snapshot(user as unknown as Record<string, unknown>),
              after: snapshot(written),
            },
            ...(requestId ? { requestId } : {}),
          },
          tx,
        );
      });
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw err;
    }

    return { otpSent: isOtpSend };
  }

  async adminUpdateUser(
    userId: string,
    dto: UpdateUserInfoDto & {
      role?: 'user' | 'admin';
      isActive?: boolean;
      currentPlan?: string;
      subscriptionStartDate?: Date;
      subscriptionEndDate?: Date;
    },
  ) {
    const updates = UserService.pickDefined(dto, UserService.ALLOWED_FIELDS);
    // An empty body is the caller's own doing, not a missing resource. The
    // admin-only fields are not in ALLOWED_FIELDS, so they are part of this
    // check too: `{ isActive }` is a real update.
    const hasAdminFields =
      dto.role !== undefined ||
      dto.isActive !== undefined ||
      dto.currentPlan !== undefined ||
      dto.subscriptionStartDate !== undefined ||
      dto.subscriptionEndDate !== undefined;
    if (Object.keys(updates).length === 0 && !hasAdminFields)
      throw new BadRequestException('user.no_items_updated');

    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new NotFoundException('user.user_not_found');
    }

    // #137: same Media-id write path as updateUserInfo; no file deletes.
    let freshMediaId: string | undefined;
    if (dto.logo === '') {
      // Explicit clear (#597): an empty logo means "remove it", not "leave it".
      updates.logo = null as never;
    } else if (typeof dto.logo === 'string' && dto.logo !== '') {
      const resolved = await this.resolveLogoForRead(user.logo);
      const out = await this.resolveLogoToStore(userId, dto.logo, {
        raw: user.logo,
        resolved,
      });
      updates.logo = out.stored;
      freshMediaId = out.freshMediaId;
    } else if (dto.logo === undefined && user.logo) {
      updates.logo = user.logo;
    }

    // Admin-only fields are not part of ALLOWED_FIELDS (which is shared with
    // the user's own edit), so they are copied across by name rather than
    // picked. `undefined` means "not supplied", and stays out of the write.
    if (dto.role !== undefined)
      (updates as Record<string, unknown>).role = dto.role;
    if (dto.isActive !== undefined)
      (updates as Record<string, unknown>).isActive = dto.isActive;
    if (dto.currentPlan !== undefined)
      (updates as Record<string, unknown>).currentPlanId = dto.currentPlan;
    if (dto.subscriptionStartDate !== undefined)
      (updates as Record<string, unknown>).subscriptionStartDate =
        dto.subscriptionStartDate;
    if (dto.subscriptionEndDate !== undefined)
      (updates as Record<string, unknown>).subscriptionEndDate =
        dto.subscriptionEndDate;

    // The admin-only fields are copied first: a toggle body carries only
    // `isActive`, and the user-editable whitelist alone would look empty.
    if (Object.keys(updates).length === 0)
      throw new BadRequestException('user.no_items_updated');

    try {
      await this.userRepo.updateUser(userId, updates);
    } catch (err) {
      await this.compensateFreshMedia(freshMediaId);
      throw this.contactConflict(err);
    }

    const updated = await this.userRepo.findById(userId);
    if (!updated) {
      throw new NotFoundException('user.user_not_found');
    }
    const [resolved] = await this.withResolvedLogos([updated]);
    return { user: UserSerializer.serialize(resolved) };
  }

  async verifyContact({
    userId,
    otp,
    type,
    value,
  }: {
    userId: string;
    type: 'email' | 'phonenumber';
    value: string;
    otp: string;
  }) {
    if (!(await this.otpService.verifyOtp(value, otp))) {
      throw new BadRequestException('user.invalid_or_expired_otp');
    }
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new NotFoundException('user.user_not_found');
    }

    try {
      await this.userRepo.updateUser(userId, { [type]: value });
    } catch (err) {
      // A correct code does not make the address the caller's to take.
      throw this.contactConflict(err);
    }

    const updated = await this.userRepo.findById(userId);
    if (!updated) {
      throw new NotFoundException('user.user_not_found');
    }
    const [resolved] = await this.withResolvedLogos([updated]);
    return { user: UserSerializer.serialize(resolved) };
  }
}
