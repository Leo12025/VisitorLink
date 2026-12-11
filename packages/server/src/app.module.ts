import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { TenantMiddleware } from './common/tenant.middleware';
import { AuthController } from './modules/auth.controller';
import { PlatformController } from './modules/platform.controller';
import { PlatformAuthController } from './modules/platform-auth.controller';
import { InvitationController } from './modules/invitation.controller';
import { ApprovalController } from './modules/approval.controller';
import { PassController } from './modules/pass.controller';
import { AdminController } from './modules/admin.controller';
import { OpenController } from './modules/open.controller';
import { PublicController } from './modules/public.controller';
import { CallbackController } from './modules/callback.controller';

@Module({
  controllers: [AuthController, PlatformController, PlatformAuthController, InvitationController, ApprovalController, PassController, AdminController, OpenController, PublicController, CallbackController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
