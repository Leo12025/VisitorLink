import { CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    return next.handle().pipe(
      map((data) => ({ code: 0, message: 'ok', data, traceId: ctx.switchToHttp().getRequest().traceId || '' })),
    );
  }
}

export function bizError(message: string, code = 40001): never {
  throw new HttpException({ code, message, data: null }, HttpStatus.BAD_REQUEST);
}
