import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UserService } from 'src/user/services/user.service';
import { DeviceService } from 'src/push/services/device.service';
import { OtpService } from './otp.service';
import { TokenService, type DeviceInfo } from './token.service';
import { UserSerializer } from 'src/user/services/user.serializer';
import { EmployeeService } from 'src/employee/services/employee.service';
import { EmployeeSerializer } from 'src/employee/serializers/employee.serializer';
import { normalizeEmployeeCapabilities } from 'src/employee/employee-capabilities';
import { SessionService } from './session.service';
import type { User } from 'src/generated/prisma/client';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userService: UserService,
    private readonly otpService: OtpService,
    private readonly tokenService: TokenService,
    private readonly employeeService: EmployeeService,
    private readonly sessionService: SessionService,
    private readonly deviceService: DeviceService,
  ) {}

  /** The user subject is its own tenant; an employee belongs to an owner. */
  private userSubject(user: User) {
    return {
      id: user.id,
      ownerId: user.id,
      role: user.role,
      phonenumber: user.phonenumber,
    };
  }

  /**
   * An employee subject carries the capability claim read from the row
   * (#257). It is rebuilt on every login/refresh from the database, so a
   * token's own claim is never trusted as the source of the next token.
   */
  private employeeSubject(employee: {
    id: string;
    ownerId: string;
    username: string;
    permissions?: string[];
  }) {
    return {
      id: String(employee.id),
      ownerId: String(employee.ownerId),
      role: 'employee' as const,
      username: employee.username,
      capabilities: normalizeEmployeeCapabilities(employee.permissions),
    };
  }

  /**
   * An employee's access is the tenant's access: a suspended or missing owner
   * closes every employee, not just employees whose own `isActive` flag was
   * flipped. A failed lookup fails closed instead of granting access.
   */
  private async assertOwnerActive(ownerId: string) {
    const owner = await this.userService.findById(ownerId).catch(() => null);
    if (!owner || owner.isActive === false)
      throw new UnauthorizedException('auth.account_disabled');
  }

  async loginWithPassword(
    phonenumber: string,
    password: string,
    device: DeviceInfo = {},
  ) {
    const user = await this.userService.findByPhone(phonenumber, true);
    if (!user) throw new NotFoundException('user.user_not_found');

    const passwordMatch = user.password
      ? await bcrypt.compare(password, user.password)
      : false;
    if (!passwordMatch)
      throw new UnauthorizedException('auth.invalid_password');

    if (user.isActive === false)
      throw new UnauthorizedException('auth.account_disabled');

    const { accessToken, refreshToken } =
      await this.tokenService.generateTokens(
        this.userSubject(user),
        undefined,
        device,
      );

    return {
      user: UserSerializer.serialize(user),
      accessToken,
      refreshToken,
    };
  }

  async loginEmployee(
    username: string,
    password: string,
    device: DeviceInfo = {},
  ) {
    const emp = await this.employeeService.findByUsername(username);
    if (!emp) throw new NotFoundException('employee.not_found');

    const passwordMatch = emp.password
      ? await bcrypt.compare(password, emp.password)
      : false;
    if (!passwordMatch)
      throw new UnauthorizedException('auth.invalid_password');

    if (emp.isActive === false)
      throw new UnauthorizedException('auth.account_disabled');
    await this.assertOwnerActive(String(emp.ownerId));

    const { accessToken, refreshToken } =
      await this.tokenService.generateTokens(
        this.employeeSubject(emp),
        undefined,
        device,
      );

    return {
      user: EmployeeSerializer.serialize(emp),
      accessToken,
      refreshToken,
    };
  }

  async loginWithOtp(phone: string, otp: string, device: DeviceInfo = {}) {
    const isValid = await this.otpService.verifyOtp(phone, otp);
    if (!isValid) throw new UnauthorizedException('auth.invalid_otp');

    let user: User | null = await this.userService.findByPhone(phone);

    if (user && user.isActive === false)
      throw new UnauthorizedException('auth.account_disabled');

    if (!user) {
      user = await this.userService.create({
        phonenumber: phone,
      });
    }
    const { accessToken, refreshToken } =
      await this.tokenService.generateTokens(
        this.userSubject(user),
        undefined,
        device,
      );

    return {
      user: UserSerializer.serialize(user),
      accessToken,
      refreshToken,
    };
  }

  async refreshToken(refreshToken: string) {
    const verified = await this.tokenService.verifyRefreshToken(refreshToken);
    if (!verified) {
      throw new UnauthorizedException('auth.invalid_refresh_token');
    }
    const { userId, sessionId, deviceId } = verified;

    const user = await this.userService.findById(userId).catch(() => null);
    if (user) {
      if (user.isActive === false)
        throw new UnauthorizedException('auth.account_disabled');
      return await this.tokenService.generateTokens(
        this.userSubject(user),
        sessionId,
        { deviceId },
      );
    }

    const employee = await this.employeeService.findByIdAny(userId);
    if (!employee) {
      throw new UnauthorizedException('user.user_not_found');
    }
    if (employee.isActive === false)
      throw new UnauthorizedException('auth.account_disabled');
    await this.assertOwnerActive(String(employee.ownerId));
    return await this.tokenService.generateTokens(
      this.employeeSubject(employee),
      sessionId,
      { deviceId },
    );
  }

  async getProfile(userId: string) {
    const user = await this.userService.findById(userId).catch(() => null);
    if (user) {
      return await this.userService.getUser(userId);
    }
    const emp = await this.employeeService.findByIdAny(userId);
    if (emp) {
      return { user: EmployeeSerializer.serialize(emp) };
    }
    throw new NotFoundException('user.user_not_found');
  }

  /**
   * Signs one session out. The session comes from the refresh cookie's session
   * id, or from the access token's `sid` when no refresh cookie was sent, so
   * other devices survive; without either only the access token dies and every
   * refresh session is left alone.
   *
   * Revoking the session's push devices is best effort: a stale device row is
   * revoked by the next register or logout, while a failed token invalidation
   * would leave the session alive. A device error is logged and never blocks
   * the sign-out.
   */
  async logout(
    userId: string,
    accessToken?: string,
    refreshToken?: string,
    accessSessionId?: string,
  ) {
    const sessionId =
      (refreshToken
        ? this.tokenService.extractSessionId(refreshToken)
        : null) ??
      accessSessionId ??
      null;
    if (sessionId) await this.revokeDevicesOfSession(userId, sessionId);
    await this.tokenService.invalidateTokens(
      userId,
      accessToken,
      sessionId ?? undefined,
    );
  }

  /** Signs the user out of every session in `sessionIds`. */
  async logoutAll(
    userId: string,
    accessToken?: string,
    sessionIds: string[] = [],
  ) {
    // Every device of the account stops receiving notifications, matching the
    // every-session token invalidation that follows. Best effort for the same
    // reason as logout.
    try {
      await this.deviceService.revokeAll(userId);
    } catch (err) {
      this.logger.warn(
        `Push device revocation failed on logout-all: ${String(err)}`,
      );
    }
    await this.tokenService.invalidateAllTokens(
      userId,
      accessToken,
      sessionIds,
    );
  }

  /**
   * Revokes one session of the caller. The session record is checked first:
   * a foreign or unknown id is a 404 and its fingerprints are never touched.
   * Only the caller's own session may blacklist the presented access token;
   * the account-wide key is never written, so every other device survives.
   */
  async revokeSession(
    userId: string,
    sessionId: string,
    accessToken?: string,
    isCurrent = false,
  ) {
    await this.sessionService.revokeSession(userId, sessionId);
    // The session is proven the caller's: its devices go with it, before the
    // session tokens are invalidated, and a device failure never leaves the
    // session alive.
    await this.revokeDevicesOfSession(userId, sessionId);
    await this.tokenService.invalidateSession(
      userId,
      sessionId,
      accessToken,
      isCurrent,
    );
  }

  /**
   * Best-effort device revocation shared by logout and revoke-session. The
   * caller has already decided the session is being closed; a push failure
   * only leaves a row the next register or logout revokes.
   */
  private async revokeDevicesOfSession(
    userId: string,
    sessionId: string,
  ): Promise<void> {
    try {
      await this.deviceService.revokeBySession(userId, sessionId);
    } catch (err) {
      this.logger.warn(`Push device revocation failed: ${String(err)}`);
    }
  }

  /** Revokes every live session of an account and returns how many were live. */
  async revokeAllSessions(userId: string) {
    return await this.tokenService.revokeAllSessions(userId);
  }

  /** Clears the account-wide access blacklist so a re-enabled account can log in. */
  async clearAccountBlacklist(userId: string) {
    await this.tokenService.clearAccountBlacklist(userId);
  }

  /** Suspends the owner's whole tenant, employees included. */
  async suspendTenant(ownerId: string) {
    await this.tokenService.suspendTenant(ownerId);
  }

  /** Lifts a tenant suspension after the owner is re-enabled. */
  async restoreTenant(ownerId: string) {
    await this.tokenService.restoreTenant(ownerId);
  }
}
