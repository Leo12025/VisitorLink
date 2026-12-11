import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { db } from '../common/db';
import { JwtGuard } from '../common/guards';

/** 预留开放接口：校方系统对接（本期只提供只读契约） */
@Controller('api/v1/open/v1')
@UseGuards(JwtGuard)
export class OpenController {
  @Get('visits')
  async visits(@Req() req: any) {
    return db.query(
      'SELECT i.code, i.visitor_name, i.start_time, i.end_time, i.status, a.created_at, a.result FROM invitation i LEFT JOIN access_log a ON a.invitation_id = i.id WHERE i.tenant_id = :tenantId ORDER BY i.created_at DESC LIMIT 200',
      {}
    );
  }
}
