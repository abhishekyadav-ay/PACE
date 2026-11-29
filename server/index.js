'use strict';
const path = require('path');
const { open } = require('./db');
const { createApp } = require('./app');

const file = process.env.PACE_DB || path.join(__dirname, '..', 'data', 'pace.db');
const port = Number(process.env.PORT) || 3000;
const db = open(file);
const app = createApp(db, { secureCookie: process.env.PACE_SECURE_COOKIE === '1' });
if (process.env.PACE_TRUST_PROXY === '1') app.set('trust proxy', 1);

const server = app.listen(port, () => console.log(`Pace running on http://localhost:${port}  (db: ${file})`));
const stop = () => { server.close(() => { db.close(); process.exit(0); }); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
