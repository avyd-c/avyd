import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import {
  ForgotPasswordDto,
  loginDto,
  employeeLoginDto,
  loginOrRegisterRequestDto,
  SetPasswordDto,
  verifyOtpDto,
} from './dto';
import { DeviceInfoDto } from './dto/device-info.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CustomFastifyRequest } from 'src/common/types/custom-request.interface';
import { OtpService } from './services/otp.service';
import { AuthService } from './services/auth.service';
import { PasswordService } from './services/password.service';
import { AuthCookieService } from './services/auth-cookie.service';
import { ResponseFactory } from 'src/common/response/response.factory';
import { SessionService } from './services/session.service';
import type { DeviceInfo } from './services/token.service';

/**
 * Longest `User-Agent` kept on a session record. The header is
 * client-controlled and only ever displayed, so it is truncated rather than
 * trusted at any length.
 */
const USER_AGENT_MAX_LENGTH = 512;

/** The device identity a login forwards from the body and the request header. */
function deviceInfo(dto: DeviceInfoDto, req: FastifyRequest): DeviceInfo {
  const userAgent = req.headers['user-agent'];
  return {
    deviceId: dto.deviceId,
    deviceName: dto.deviceName,
    userAgent: userAgent?.slice(0, USER_AGENT_MAX_LENGTH),
  };
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookies: AuthCookieService,
    private readonly otpService: OtpService,
    private readonly passwordService: PasswordService,
    private readonly results: ResponseFactory,
    private readonly sessionService: SessionService,
  ) {}

  @Post('login-with-password')
  @UseGuards(ThrottlerGuard)
  async loginWithPassword(
    @Body() dto: loginDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { accessToken, refreshToken, user } =
      await this.authService.loginWithPassword(
        dto.phonenumber,
        dto.password,
        deviceInfo(dto, req),
      );
    this.authCookies.setAuthCookies(res, { accessToken, refreshToken });
    return this.results.message({ user }, 'auth.login_success');
  }

  @Post('employee-login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async employeeLogin(
    @Body() dto: employeeLoginDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { accessToken, refreshToken, user } =
      await this.authService.loginEmployee(
        dto.username,
        dto.password,
        deviceInfo(dto, req),
      );
    this.authCookies.setAuthCookies(res, { accessToken, refreshToken });
    return this.results.message({ user }, 'auth.login_success');
  }

  @Post('send-otp')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 180000, limit: 6 } })
  async sendOtp(@Body() dto: loginOrRegisterRequestDto) {
    const result = await this.otpService.sendOtpSms(dto.phonenumber);
    // Answering "sent successfully" after a failed send is the worst possible
    // outcome here: the user waits for a code that will never arrive, and this
    // route is throttled to 6 per 3 minutes, so a retry loop is not available
    // to them either. Adapters report failure instead of throwing, so this has
    // to be read.
    if (!result.success) {
      throw new ServiceUnavailableException('auth.otp_send_failed');
    }
    return this.results.messageOnly('auth.otp_send');
  }

  @Post('login-with-otp')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 180000, limit: 6 } })
  async loginWithOtp(
    @Body() dto: verifyOtpDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { accessToken, refreshToken, user } =
      await this.authService.loginWithOtp(
        dto.phonenumber,
        dto.code,
        deviceInfo(dto, req),
      );
    this.authCookies.setAuthCookies(res, { accessToken, refreshToken });

    return this.results.message({ user }, 'auth.login_success');
  }

  @Post('refresh')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async refreshToken(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const refreshToken = (req.cookies as Record<string, string | undefined>)?.[
      'refreshToken'
    ];

    if (!refreshToken)
      throw new UnauthorizedException('auth.refresh_token_not_found');

    const result = await this.authService.refreshToken(refreshToken);

    this.authCookies.setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });
    return this.results.messageOnly('common.operation_successful');
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('me')
  async getMe(@Req() req: CustomFastifyRequest) {
    const data = await this.authService.getProfile(req.user.userId);
    return this.results.message(data, 'user.info_sent_successfully');
  }

  @Post('/set-password')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async setPassword(
    @Req() req: CustomFastifyRequest,
    @Body() dto: SetPasswordDto,
  ) {
    const userId = req.user.userId;
    const { hadPassword } = await this.passwordService.setPassword(userId, dto);
    return this.results.messageOnly(
      hadPassword ? 'auth.password_updated' : 'auth.password_set',
    );
  }

  @Post('/forgot-password')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 180000, limit: 6 } })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.passwordService.forgotPassword(dto);
    return this.results.messageOnly('auth.password_updated');
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Post('logout')
  async logout(
    @Req() req: CustomFastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const accessToken =
      req.headers.authorization?.replace('Bearer ', '') ||
      req.cookies?.['accessToken'] ||
      '';
    // The session to revoke comes from the refresh cookie's session id, or
    // from the access token's `sid` when no refresh cookie was sent, so
    // signing out of one device leaves the others alone. Without either only
    // the access token is blacklisted and every refresh session survives.
    const refreshToken = req.cookies?.['refreshToken'];
    this.authCookies.clearAuthCookies(res);
    await this.authService.logout(
      req.user.userId,
      accessToken,
      refreshToken,
      req.user.sid,
    );
    return this.results.messageOnly('auth.logout');
  }

  /**
   * The caller's live sessions. Identity comes from the verified token only:
   * the request body and query are never consulted, so nothing can be listed
   * by asking for someone else's.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('sessions')
  async getSessions(@Req() req: CustomFastifyRequest) {
    const sessions = await this.sessionService.listForUser(
      req.user.userId,
      // The access token's session id marks exactly one row as `current`; a
      // legacy token carries none and marks no row.
      req.user.sid,
    );
    return this.results.message(sessions, 'common.operation_successful');
  }

  /**
   * Revokes one session of the caller. Ownership is the service's job: a
   * session that is not the caller's is reported as absent (404), never as
   * forbidden, so ids cannot be probed.
   *
   * Only when the revoked session is the one making this request are the auth
   * cookies cleared and the presented access token blacklisted (for the
   * configured access-token lifetime, like logout). The account-wide key is
   * never written, so every other device stays signed in.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Delete('sessions/:id')
  async revokeSession(
    @Req() req: CustomFastifyRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const accessToken =
      req.headers.authorization?.replace('Bearer ', '') ||
      req.cookies?.['accessToken'] ||
      '';
    const isCurrent = id === req.user.sid;
    await this.authService.revokeSession(
      req.user.userId,
      id,
      accessToken,
      isCurrent,
    );
    if (isCurrent) this.authCookies.clearAuthCookies(res);
    return this.results.messageOnly('auth.session_revoked');
  }

  /**
   * Signs the caller out everywhere. The caller's own session is among those
   * revoked and both tokens are httpOnly, so this route — like
   * `POST /auth/logout` — clears the cookies itself.
   *
   * Cookies are cleared first, as on `POST /auth/logout`, so a failure in the
   * revocation below still leaves this browser signed out. The live sessions
   * are listed before the index is cleared — the fingerprint store has no
   * enumeration of its own, so these ids are what sign-out-everywhere deletes —
   * then every session record is revoked and every session fingerprint dies.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Post('logout-all')
  async logoutAll(
    @Req() req: CustomFastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const userId = req.user.userId;
    const accessToken =
      req.headers.authorization?.replace('Bearer ', '') ||
      req.cookies?.['accessToken'] ||
      '';

    this.authCookies.clearAuthCookies(res);
    const sessions = await this.sessionService.listForUser(userId);
    const revokedCount = await this.sessionService.revokeAll(userId);
    await this.authService.logoutAll(
      userId,
      accessToken,
      sessions.map((session) => session.id),
    );

    return this.results.message({ revokedCount }, 'auth.logout_all_success');
  }
}
