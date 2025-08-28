import React, { useState } from 'react'
import axios from 'axios'
import { useNavigate } from 'react-router-dom'
import '../styles/Home.css'
import { savePlayerSession } from '../utils/storage'

const API_BASE = import.meta.env.VITE_API_BASE

function Home() {
    const [playerName, setPlayerName] = useState("")
    const [gameMode, setGameMode] = useState("")
    const [infectionMode, setInfectionMode] = useState("zombie-based")
    const navigate = useNavigate()

    const handleSubmit = async (e) => {
        e.preventDefault();

        // ✅ ตรวจว่ากรอกครบหรือยัง
        if (!playerName?.trim() || !gameMode || !infectionMode) {
            alert("กรุณากรอกข้อมูลให้ครบ");
            return;
        }

        try {
            const payload = { playerName, gameMode, infectionMode };
            const res = await axios.post(`${API_BASE}/api/games`, payload);

            if (res.data.ok) {
                const { token, playerId, gameId } = res.data;
                savePlayerSession({ token, playerName, playerId, gameId, isHost: true });
                navigate(`/${token}`);
            } else {
                alert("Error: " + res.data.error);
            }
        } catch (err) {
            console.error(err);
            alert("เกิดข้อผิดพลาดตอนสร้างห้อง");
        }
    };

    return (
        <form className='add' onSubmit={handleSubmit}>
            <input
                type="text"
                className='input'
                placeholder="ชื่อผู้เล่น"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
            />

            <div className="game-mode-wrap">
                <label htmlFor="gameMode">โหมดเกม</label>
                <select
                    id="gameMode"
                    className="game-mode-select"
                    value={gameMode}
                    onChange={(e) => setGameMode(e.target.value)}
                >
                    <option value="" disabled>-- เลือกโหมด --</option>
                    <option value="classic">Classic — มาตรฐานสมดุล</option>
                    <option value="hardcore">Hardcore — โดนกัดแล้วตายทันที</option>
                </select>
            </div>

            <div className="checkbox-con">
                <label className="checkbox-item">
                    <input
                        type="radio"
                        name="infection"
                        value="zombie-based"
                        checked={infectionMode === "zombie-based"}
                        onChange={(e) => setInfectionMode(e.target.value)}
                    />
                    <span>โอกาสติดเชื้อตามจำนวนซอมบี้</span>
                </label>
                <label className="checkbox-item">
                    <input
                        type="radio"
                        name="infection"
                        value="100"
                        checked={infectionMode === "100"}
                        onChange={(e) => setInfectionMode(e.target.value)}
                    />
                    <span>ติดเชื้อ 100%</span>
                </label>
            </div>

            <div className="btn-con">
                <button type="submit" className='btn-add no-select'>สร้างห้อง</button>
            </div>
        </form>
    )
}

export default Home