import React, { useState } from 'react'
import axios from 'axios'
import { useNavigate } from 'react-router-dom'
import '../styles/Home.css'
import { savePlayerSession } from '../utils/storage'
import Swal from 'sweetalert2'

const API_BASE = import.meta.env.VITE_API_BASE

function Home() {
    const [playerName, setPlayerName] = useState("")
    const [gameMode, setGameMode] = useState("")
    const [infectionMode, setInfectionMode] = useState("zombie-based")
    const navigate = useNavigate()

    const handleSubmit = async (e) => {
        e.preventDefault();

        const missing = [];
        if (!playerName?.trim()) missing.push('ชื่อผู้เล่น');
        if (!gameMode) missing.push('โหมดเกม');
        if (!infectionMode) missing.push('โหมดการติดเชื้อ');

        if (missing.length) {
            await Swal.fire({
                icon: 'warning',
                title: 'กรุณากรอกข้อมูลให้ครบ',
                html: `<div style="text-align:left">${missing.map(m => `• ${m}`).join('<br/>')}</div>`,
                confirmButtonText: 'ตกลง',
            });
            return;
        }

        // ❌ ไม่ต้อง await ตรงนี้
        Swal.fire({
            title: 'กำลังสร้างห้อง...',
            allowOutsideClick: false,
            didOpen: () => Swal.showLoading(),
        });

        try {
            const payload = { playerName: playerName.trim(), gameMode, infectionMode };
            const res = await axios.post(`${API_BASE}/api/games`, payload);

            if (res.data.ok) {
                const { token, playerId, gameId } = res.data;
                savePlayerSession({ token, playerName: playerName.trim(), playerId, gameId, isHost: true });

                // ปิด loading ก่อน
                Swal.close();

                // toast สำเร็จ
                Swal.fire({
                    toast: true,
                    icon: 'success',
                    title: 'สร้างห้องสำเร็จ!',
                    position: 'top',
                    showConfirmButton: false,
                    timer: 1600,
                    timerProgressBar: true,
                });

                navigate(`/${token}`);
            } else {
                Swal.close();
                await Swal.fire({
                    icon: 'error',
                    title: 'สร้างห้องไม่สำเร็จ',
                    text: res.data.error || 'โปรดลองอีกครั้ง',
                });
            }
        } catch (err) {
            console.error(err);
            Swal.close();
            await Swal.fire({
                icon: 'error',
                title: 'เกิดข้อผิดพลาด',
                text: err?.response?.data?.error || 'เกิดข้อผิดพลาดตอนสร้างห้อง',
            });
        }
    };

    return (
        <>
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

            <div className="how">
                <button
                    type="button"
                    className="btn-ghost no-select"
                    onClick={() => navigate('/guide')}
                    aria-label="อ่านวิธีเล่น Zombie Outbreak"
                >
                    <span className="btn-ghost__emoji">📖</span>
                    วิธีเล่น?
                </button>
            </div>
        </>
    )
}

export default Home