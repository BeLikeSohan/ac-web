import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AppConfigService } from './config/app-config.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableShutdownHooks();

  const { port, frontendUrl } = app.get(AppConfigService);
  app.enableCors({ origin: frontendUrl });
  await app.listen(port);
}
void bootstrap();
