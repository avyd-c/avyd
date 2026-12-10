import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UserService } from 'src/user/services/user.service';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';
import { UserSerializer } from 'src/user/services/user.serializer';
import { EmployeeService } from 'src/employee/services/employee.service';
import { EmployeeSerializer } from 'src/employee/serializers/employee.serializer';
import type { User } from 'src/generated/prisma/client';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly otpService: OtpService,
    private readonly tokenService: TokenService,
    private readonly employeeService: EmployeeService,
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
   * An employee's access is the tenant's access: a suspended or missing owner
   * closes every employee, not just employees whose own `isActive` flag was
   * flipped. A failed lookup fails closed instead of granting access.
   */
  private async assertOwnerActive(ownerId: string) {
    const owner = await this.userService.findById(ownerId).catch(() => null);
    if (!owner || owner.isActive === false)
      throw new UnauthorizedException('auth.account_disabled');
  }

  async loginWithPassword(phonenumber: string, password: string) {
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
      await this.tokenService.generateTokens(this.userSubject(user));

    return {
      user: UserSerializer.serialize(user),
      accessToken,
      refreshToken,
    };
  }

  async loginEmployee(username: string, password: string) {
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
      await this.tokenService.generateTokens({
        id: String(emp.id),
        ownerId: String(emp.ownerId),
        role: 'employee',
        username: emp.username,
      });

    return {
      user: EmployeeSerializer.serialize(emp),
      accessToken,
      refreshToken,
    };
  }

  async loginWithOtp(phone: string, otp: string) {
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
      await this.tokenService.generateTokens(this.userSubject(user));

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
    const { userId, sessionId } = verified;

    const user = await this.userService.findById(userId).catch(() => null);
    if (user) {
      if (user.isActive === false)
        throw new UnauthorizedException('auth.account_disabled');
      return await this.tokenService.generateTokens(
        this.userSubject(user),
        sessionId,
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
      {
        id: String(employee.id),
        ownerId: String(employee.ownerId),
        role: 'employee',
        username: employee.username,
      },
      sessionId,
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
   * id, so other devices survive; without it only the access token dies and
   * every refresh session is left alone.
   */
  async logout(userId: string, accessToken?: string, refreshToken?: string) {
    const sessionId = refreshToken
      ? this.tokenService.extractSessionId(refreshToken)
      : null;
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
    await this.tokenService.invalidateAllTokens(
      userId,
      accessToken,
      sessionIds,
    );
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
