import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UserModule } from 'src/user/user.module';
import { EmployeeModule } from 'src/employee/employee.module';
import { AuthController } from './auth.controller';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtStrategy } from './strategies/jwt.strategy';
import { OtpService } from './services/otp.service';
import { AuthService } from './services/auth.service';
import { TokenService } from './services/token.service';
import { PasswordService } from './services/password.service';
import { AuthCookieService } from './services/auth-cookie.service';
import { CommonModule } from 'src/common/Common.module';
import { SessionService } from './services/session.service';
import { PushModule } from 'src/push/push.module';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    ConfigModule,
    CommonModule,
    // Logout revokes the session's push devices through DeviceService.
    PushModule,
    forwardRef(() => UserModule),
    forwardRef(() => EmployeeModule),
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          expiresIn: config.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m',
        },
      }),
    }),
  ],
  providers: [
    AuthService,
    JwtStrategy,
    TokenService,
    OtpService,
    PasswordService,
    AuthCookieService,
    SessionService,
  ],
  controllers: [AuthController],
  exports: [OtpService, AuthService, AuthCookieService, TokenService],
})
export class AuthModule {}
