import { loadConfig } from './config.js';
import { createGameServer } from './server.js';

const config = loadConfig();
const server = createGameServer(config);
await server.listen(config.port);
console.log(`Game server listening on ws://localhost:${config.port}`);
