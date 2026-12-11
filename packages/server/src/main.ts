import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { config } from './config';
import { ResponseInterceptor } from './common/response';
import { getPassStore } from './common/pass-store';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: '*' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: false, transform: true }));
  app.useGlobalInterceptors(new ResponseInterceptor());
  await getPassStore();
  await app.listen(config.port);
  new Logger('bootstrap').log(`访客通 API 已启动: http://localhost:${config.port}`);
}
bootstrap();
