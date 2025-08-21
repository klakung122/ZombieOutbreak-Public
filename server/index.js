import express from 'express';
import dotenv from 'dotenv';
import pool from './db.js';
import cors from "cors";
import path from 'path';
import http from "http";
import gameRoutes from './routes/games.js';
import { Server } from 'socket.io'

dotenv.config();

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;
const io = new Server(server, {
    cors: { origin: '*' }
})

app.use(cors());
app.use(express.json());

app.set('io', io)

app.use("/api/games", gameRoutes);

app.get('/', (req, res) => {
    res.send('✅ Backend is working!');
});

server.listen(PORT, () => {
    console.log(`🚀 Server running at http://localhost:${PORT}`);
});