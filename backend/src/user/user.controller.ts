import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { UserService } from './services/user.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CustomFastifyRequest } from 'src/common/types/custom-request.interface';
import { UpdateUserInfoDto } from './dto/update-user-info.dto';
import { UploadService } from 'src/upload/upload.service';
import { verifyEmailDto } from './dto/verify-email.dto';
import { verifyPhonenumberDto } from './dto/verify-phonenumber.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CreateUserDto } from './dto/create-user.dto';
import { UploadForm } from 'src/upload/decorators/upload-form.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';

@Controller('user')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly uploadService: UploadService,
    private readonly results: ResponseFactory,
  ) {}

  // The reference for the rest of this controller: the global `ThrottlerSkipGuard`
  // reads a `'throttle'` metadata key that `@nestjs/throttler` v6 never writes,
  // so `@Throttle` alone enforces nothing and `ThrottlerGuard` is what applies
  // the limit.
  @Post('check-phone')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 3 } })
  async checkPhone(@Body() dto: CreateUserDto) {
    return this.results.data(
      await this.userService.checkPhone(dto.phonenumber),
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/me')
  async getMe(@Req() req: CustomFastifyRequest) {
    const userId = req.user.userId;
    const data = await this.userService.getUser(userId);
    return this.results.message(data, 'user.info_sent_successfully');
  }

  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @UploadForm('./uploads/logos')
  async updateProfile(
    @Body() dto: UpdateUserInfoDto,
    @User() { userId }: payloadType,
    @Req() req: CustomFastifyRequest,
  ) {
    const data = await this.userService.updateUserInfo(userId, dto, req.id);
    return this.results.message(data, 'user.info_updated_successfully');
  }

  @Post('/verify-email')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async verifyEmail(
    @Req() req: CustomFastifyRequest,
    @Body() dto: verifyEmailDto,
  ) {
    const userId = req.user.userId;

    const data = await this.userService.verifyContact({
      userId,
      type: 'email',
      otp: dto.otp,
      value: dto.email,
    });
    return this.results.message(data, 'user.email_changed_successfully');
  }

  @Post('/verify-phonenumber')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async verifyPhonenumber(
    @Req() req: CustomFastifyRequest,
    @Body() dto: verifyPhonenumberDto,
  ) {
    const userId = req.user.userId;

    const data = await this.userService.verifyContact({
      userId,
      type: 'phonenumber',
      otp: dto.otp,
      value: dto.phonenumber,
    });
    return this.results.message(data, 'user.phone_changed_successfully');
  }
}
