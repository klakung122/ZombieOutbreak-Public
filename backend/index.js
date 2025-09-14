import express from 'express';
import 'dotenv/config';
import pool from './db.js';
import cors from "cors";
import path from 'path';
import http from "http";
import gameRoutes from './routes/games.js';
import { Server as SocketIOServer } from 'socket.io'
import policeRoutes from './routes/police.js';
import doctorRoutes from './routes/doctor.js';
import alphaRoutes from './routes/alpha.js';
import hunterRoutes from './routes/hunter.js';
import inspectorRoutes from './routes/inspector.js';
import voteRoutes from './routes/vote.js';

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;
const ORIGIN = process.env.CORS_ORIGIN || 'https://zombie.watcharakon.info';
const io = new SocketIOServer(server, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    cors: {
        origin: ORIGIN,
        credentials: true,
        methods: ['GET', 'POST'],
    },
})
io.engine.on('connection_error', (err) => {
    console.error('WS conn error:', err.code, err.message, err.context?.headers?.origin)
})

app.set('trust proxy', 1)

app.set('io', io)

app.use(cors({
    origin: ORIGIN,
    credentials: true,
}))

app.use(express.json());

app.use("/api/games", voteRoutes);

app.use("/api/games", inspectorRoutes);

app.use("/api/games", hunterRoutes);

app.use("/api/games", alphaRoutes);

app.use("/api/games", doctorRoutes);

app.use("/api/games", policeRoutes);

app.use("/api/games", gameRoutes);

app.get('/', (req, res) => {
    res.send('✅ Backend is working!');
});

app.get('/api/health', (req, res) => res.json({ ok: true })); // เผื่อสองทาง

server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running at http://localhost:${PORT}`);
});