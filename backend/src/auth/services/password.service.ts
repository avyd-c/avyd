import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { ForgotPasswordDto, SetPasswordDto } from 'src/auth/dto';
import { UserService } from 'src/user/services/user.service';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';

@Injectable()
export class PasswordService {
  constructor(
    private readonly userService: UserService,
    private readonly OtpService: OtpService,
    private readonly tokenService: TokenService,
  ) {}

  async setPassword(userId: string, SetPasswordDto: SetPasswordDto) {
    const { newPassword, password } = SetPasswordDto;
    const user = await this.userService.findById(userId, true);
    if (!user) throw new NotFoundException('user.user_not_found');
    if (user.password && !password)
      throw new BadRequestException('auth.current_password_required');

    if (password && user.password) {
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch)
        throw new BadRequestException('auth.invalid_current_password');
    }

    await this.userService.updatePassword(userId, newPassword);
    await this.tokenService.revokeAllSessions(userId);

    // The controller renders the message: a first-time set and a change read
    // differently, but the distinction is a transport concern, not a domain one.
    return { hadPassword: Boolean(user.password) };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const isVerify = await this.OtpService.verifyOtp(dto.phonenumber, dto.otp);
    if (!isVerify) throw new UnauthorizedException('auth.invalid_otp');

    const user = await this.userService.findByPhone(dto.phonenumber, true);
    if (!user) throw new NotFoundException('user.user_not_found');
    await this.userService.updatePassword(user.id, dto.password);
    await this.tokenService.revokeAllSessions(user.id);
  }
}
