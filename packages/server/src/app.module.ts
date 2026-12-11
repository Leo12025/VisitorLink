import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { TenantMiddleware } from './common/tenant.middleware';
import { AuthController } from './modules/auth.controller';
import { PlatformController } from './modules/platform.controller';
import { InvitationController } from './modules/invitation.controller';
import { ApprovalController } from './modules/approval.controller';
import { PassController } from './modules/pass.controller';
import { AdminController } from './modules/admin.controller';
import { OpenController } from './modules/open.controller';

@Module({
  controllers: [AuthController, PlatformController, InvitationController, ApprovalController, PassController, AdminController, OpenController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
