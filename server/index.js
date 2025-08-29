import express from 'express';
import 'dotenv/config';
import pool from './db.js';
import cors from "cors";
import path from 'path';
import http from "http";
import gameRoutes from './routes/games.js';
import { initSocket } from './socket.js';
import policeRoutes from './routes/police.js';
import doctorRoutes from './routes/doctor.js';
import alphaRoutes from './routes/alpha.js';
import hunterRoutes from './routes/hunter.js';
import inspectorRoutes from './routes/inspector.js';
import voteRoutes from './routes/vote.js';

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;
const io = initSocket(server, { cors: { origin: ['http://localhost:5173'], credentials: true } })

app.set('io', io)

app.use(cors({ origin: ['http://localhost:5173'], credentials: true }))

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

server.listen(PORT, () => {
    console.log(`🚀 Server running at http://localhost:${PORT}`);
});