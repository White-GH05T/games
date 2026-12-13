import { Logger } from '@nestjs/common';
import { createApp } from './app.js';
import { loadConfig } from './config/config.js';

const config = loadConfig();
const app = await createApp(config);
await app.listen(config.port);
new Logger('Bootstrap').log(`API listening on http://localhost:${config.port}/api`);
