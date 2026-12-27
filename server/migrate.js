import './config.js';
import { connect, migrate, close, dbKind } from './db.js';
await connect();
await migrate();
console.log(`Schema ready (${dbKind}).`);
await close();
