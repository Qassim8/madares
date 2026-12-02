import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { ConfigError, loadConfig, type AppConfig } from './config/app-config.js';
import { loadEnvFile } from './config/load-env-file.js';
import { UnsafeDatabaseRoleError } from './database/role-safety.js';

loadEnvFile();

// فحص مبكر: إن نقص متغير يتوقف التطبيق برسالة واضحة قبل بناء أي شيء.
let config: AppConfig;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}

const app = await NestFactory.create(AppModule, { bufferLogs: true });
configureApp(app, config);

// listen يشغّل فحص أدوار الاتصال (onApplicationBootstrap): دور يتجاوز العزل يوقف الإقلاع.
try {
  await app.listen(config.port);
} catch (error) {
  if (error instanceof UnsafeDatabaseRoleError) {
    process.stderr.write(`${error.message}\n`);
    await app.close();
    process.exit(1);
  }
  throw error;
}
