import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { ConfigError, loadConfig, type AppConfig } from './config/app-config.js';
import { loadEnvFile } from './config/load-env-file.js';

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
await app.listen(config.port);
