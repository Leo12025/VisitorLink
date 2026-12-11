import { CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';

const FIELD_ALIASES: Record<string, string> = {
  visitor_name: 'visitorName',
  visitor_phone: 'visitorPhone',
  visitor_id: 'visitorId',
  guardian_name: 'guardianName',
  guardian_phone: 'guardianPhone',
  guardian_relation: 'guardianRelation',
  guardian_status: 'guardianStatus',
  guardian_id: 'guardianId',
  area_id: 'areaId',
  scene_id: 'sceneId',
  invitation_id: 'invitationId',
  person_id: 'personId',
  code_type: 'codeType',
  channel_type: 'channelType',
  external_id: 'externalId',
  start_time: 'startTime',
  end_time: 'endTime',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  need_approval: 'needApproval',
  is_special: 'isSpecial',
  is_minor: 'isMinor',
  approval_enabled: 'approvalEnabled',
  self_register_enabled: 'selfRegisterEnabled',
  self_register_need_approval: 'selfRegisterNeedApproval',
  dedicated_scan_count: 'dedicatedScanCount',
};

function withFieldAliases(value: any): any {
  if (Array.isArray(value)) return value.map(withFieldAliases);
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const result: any = { ...value };
  for (const [snake, camel] of Object.entries(FIELD_ALIASES)) {
    if (Object.prototype.hasOwnProperty.call(value, snake) && result[camel] === undefined) {
      result[camel] = value[snake];
    }
  }
  return result;
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    return next.handle().pipe(
      map((data) => ({ code: 0, message: 'ok', data: withFieldAliases(data), traceId: ctx.switchToHttp().getRequest().traceId || '' })),
    );
  }
}

export function bizError(message: string, code = 40001): never {
  throw new HttpException({ code, message, data: null }, HttpStatus.BAD_REQUEST);
}
