import {
  Body,
  Controller,
  Get,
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
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { accessToken, refreshToken, user } =
      await this.authService.loginWithPassword(dto.phonenumber, dto.password);
    this.authCookies.setAuthCookies(res, { accessToken, refreshToken });
    return this.results.message({ user }, 'auth.login_success');
  }

  @Post('employee-login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async employeeLogin(
    @Body() dto: employeeLoginDto,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { accessToken, refreshToken, user } =
      await this.authService.loginEmployee(dto.username, dto.password);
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
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { accessToken, refreshToken, user } =
      await this.authService.loginWithOtp(dto.phonenumber, dto.code);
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
  @UseGuards(JwtAuthGuard, RolesGuard)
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
    // The session to revoke comes from the refresh cookie's session id, so
    // signing out of one device leaves the others alone. Without it only the
    // access token is blacklisted and every refresh session survives.
    const refreshToken = req.cookies?.['refreshToken'];
    this.authCookies.clearAuthCookies(res);
    await this.authService.logout(req.user.userId, accessToken, refreshToken);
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
    const sessions = await this.sessionService.listForUser(req.user.userId);
    return this.results.message(sessions, 'common.operation_successful');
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
