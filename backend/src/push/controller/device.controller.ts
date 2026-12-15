import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { User } from '../../common/decorators/User';
import { ResponseFactory } from '../../common/response/response.factory';
import { DeviceIdParamDto } from '../dto/device-id.param.dto';
import { RegisterDeviceDto } from '../dto/register-device.dto';
import { DeviceService } from '../services/device.service';

/**
 * Push device registration for the authenticated user.
 *
 * `@Roles('user', 'admin')` on every route is what keeps employees out: a
 * Device row is a User FK and an employee JWT carries an Employee id, so there
 * is no owner indirection that could make an employee's token belong to a
 * tenant. The session comes from the access token's `sid`, never from the body.
 */
@Controller('devices')
export class DeviceController {
  constructor(
    private readonly devices: DeviceService,
    private readonly results: ResponseFactory,
  ) {}

  @Post()
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @HttpCode(HttpStatus.CREATED)
  async register(
    @User() { userId, sid }: payloadType,
    @Body() body: RegisterDeviceDto,
  ) {
    const data = await this.devices.register(
      userId,
      body.token,
      body.platform,
      sid,
    );
    return this.results.message(data, 'push.device_registered');
  }

  @Delete(':id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async revoke(
    @User() { userId }: payloadType,
    @Param() param: DeviceIdParamDto,
  ) {
    await this.devices.revoke(param.id, userId);
    return this.results.messageOnly('push.device_revoked');
  }
}
