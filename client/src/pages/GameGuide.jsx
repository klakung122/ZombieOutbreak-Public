import React from 'react'
import '../styles/GameGuide.css'

function GameGuide() {
    return (
        <main className="zg-guide" role="main">
            <div className="zg-bg" aria-hidden />

            <header className="zg-hero">
                <h1 className="zg-title">
                    Zombie Outbreak
                    <span className="zg-sub">Inspector Edition + Madman</span>
                </h1>
                <p className="zg-desc">
                    เกมสังคมหลอกลวง (Social Deduction) ที่ผสมสืบสวน ปั่น และลุ้นสุดใจ
                    — อ่านจบ เล่นได้เลย!
                </p>
                <nav className="zg-toc" aria-label="Table of contents">
                    <a href="#goal">เป้าหมาย</a>
                    <a href="#setup">การเตรียมผู้เล่น</a>
                    <a href="#night">ช่วงกลางคืน</a>
                    <a href="#day">ช่วงกลางวัน</a>
                    <a href="#win">เงื่อนไขชนะ</a>
                    <a href="#examples">ตัวอย่างเซ็ตอัพ</a>
                    <a href="#why">จุดเด่น</a>
                </nav>
            </header>

            <section id="goal" className="zg-card">
                <h2 className="zg-h2">🎯 เป้าหมายของเกม</h2>
                <ul className="zg-goals">
                    <li><span className="pill human">Human</span> กำจัด Zombie ให้หมด</li>
                    <li><span className="pill zombie">Zombie</span> ทำให้จำนวน Zombie ≥ Human</li>
                    <li><span className="pill madman">Madman</span> ทำให้ตนเองถูกโหวตออกในกลางวัน</li>
                </ul>
            </section>

            <section id="setup" className="zg-card">
                <h2 className="zg-h2">👥 การเตรียมผู้เล่น</h2>
                <ul className="zg-list">
                    <li>เหมาะกับผู้เล่น 6–9 คน (7–10 คนจะสนุกสุด)</li>
                    <li>แจกบทบาทให้แต่ละคนแบบลับ ห้ามเปิดเผยจนกว่าจะตาย</li>
                </ul>
            </section>

            <section id="night" className="zg-card">
                <h2 className="zg-h2">🌙 ช่วงกลางคืน (Night Phase)</h2>
                <p className="zg-note">ทุกคนต้องหลับตา/ปิดหน้าจอ ระบบจะเรียกบทบาทตามลำดับ</p>

                <ol className="zg-steps">
                    <li>
                        <div className="zg-step">
                            <div className="zg-step-title">
                                <span className="pill zombie">Alpha Zombie</span> เลือกกัด 1 คน
                            </div>
                            <ul className="zg-bullets">
                                <li>ถ้าเป้าเป็น <span className="pill doctor">Doctor</span> → กัดไม่ติด</li>
                                <li>ถ้าเป็นคนอื่น → ติดเชื้อ (อัตราตามโหมดการติดเชื้อ)</li>
                            </ul>
                        </div>
                    </li>
                    <li>
                        <div className="zg-step">
                            <div className="zg-step-title">
                                <span className="pill doctor">Doctor</span> เลือกป้องกัน 1 คน
                            </div>
                            <p className="zg-muted">หมายเหตุ: ห้ามป้องกันคนเดิม 2 คืนติด</p>
                        </div>
                    </li>
                    <li>
                        <div className="zg-step">
                            <div className="zg-step-title">
                                <span className="pill police">Police</span> เลือกกัก 1 คน
                            </div>
                            <p className="zg-muted">ผู้ถูกกักจะถูกปิดสกิลในรอบถัดไป (ห้ามซ้ำเป้า 2 คืนติด)</p>
                        </div>
                    </li>
                    <li>
                        <div className="zg-step">
                            <div className="zg-step-title">
                                <span className="pill hunter">Hunter</span> (ครั้งเดียวทั้งเกม) เลือกยิง 1 คน</div>
                            <p className="zg-muted">มั่นใจค่อยยิง เพราะหมดกระสุนแล้วหมดสิทธิ์</p>
                        </div>
                    </li>
                    <li>
                        <div className="zg-step">
                            <div className="zg-step-title">
                                <span className="pill inspector">Inspector</span> เลือกตรวจ 1 คน
                            </div>
                            <ul className="zg-bullets">
                                <li>รู้ผลแบบ <strong>Zombie / Human</strong></li>
                                <li>ถ้าเป็น <span className="pill carrier">Carrier</span> จะขึ้นว่า Human (ตรวจไม่เจอ)</li>
                            </ul>
                        </div>
                    </li>
                </ol>

                <div className="zg-alert">
                    เช้าแล้ว! ระบบประกาศเฉพาะว่า “เมื่อคืนมีการติดเชื้อ” หรือ “ไม่มีใครติดเชื้อ”
                    <strong> แต่ไม่บอกว่าใคร</strong>
                </div>
            </section>

            <section id="day" className="zg-card">
                <h2 className="zg-h2">☀️ ช่วงกลางวัน (Day Phase)</h2>
                <ul className="zg-list">
                    <li>เปิดตา เริ่มพูดคุย โต้เถียง หาหลักฐาน</li>
                    <li>
                        เมื่อครบเวลา → ทุกคนโหวตออก 1 คน และเปิดเผยบทบาททันที
                        <ul className="zg-sublist">
                            <li>ถ้าเป็น <span className="pill madman">Madman</span> → เกมจบทันที (Madman ชนะ)</li>
                            <li>ถ้าเป็น <span className="pill zombie">Zombie</span> → ฝั่ง Human เข้าใกล้ชัยชนะ</li>
                        </ul>
                    </li>
                </ul>
            </section>

            <section id="win" className="zg-card">
                <h2 className="zg-h2">🏁 เงื่อนไขการจบเกม</h2>
                <div className="zg-wingrid">
                    <div className="zg-win">
                        <div className="zg-win-title">Human ชนะ</div>
                        <div className="zg-win-body">เมื่อ <strong>Zombie หมด</strong></div>
                    </div>
                    <div className="zg-win">
                        <div className="zg-win-title">Zombie ชนะ</div>
                        <div className="zg-win-body">เมื่อ <strong>Zombie ≥ Human</strong></div>
                    </div>
                    <div className="zg-win">
                        <div className="zg-win-title">Madman ชนะ</div>
                        <div className="zg-win-body">เมื่อ <strong>ถูกโหวตออกในกลางวัน</strong></div>
                    </div>
                </div>
            </section>

            <section id="examples" className="zg-card">
                <h2 className="zg-h2">📊 ตัวอย่าง Role Setup</h2>
                <div className="zg-roleset">
                    <div className="zg-roleset-item">
                        <div className="zg-roleset-size">6 คน</div>
                        <div className="zg-roleset-roles">
                            <span className="pill zombie">Alpha</span>
                            <span className="pill doctor">Doctor</span>
                            <span className="pill police">Police</span>
                            <span className="pill human">Human × 3</span>
                        </div>
                    </div>
                    <div className="zg-roleset-item">
                        <div className="zg-roleset-size">7 คน</div>
                        <div className="zg-roleset-roles">
                            <span className="pill zombie">Alpha</span>
                            <span className="pill doctor">Doctor</span>
                            <span className="pill police">Police</span>
                            <span className="pill hunter">Hunter</span>
                            <span className="pill human">Human × 3</span>
                        </div>
                    </div>
                    <div className="zg-roleset-item">
                        <div className="zg-roleset-size">8 คน</div>
                        <div className="zg-roleset-roles">
                            <span className="pill zombie">Alpha</span>
                            <span className="pill carrier">Carrier</span>
                            <span className="pill doctor">Doctor</span>
                            <span className="pill police">Police</span>
                            <span className="pill inspector">Inspector</span>
                            <span className="pill human">Human × 3</span>
                        </div>
                    </div>
                    <div className="zg-roleset-item">
                        <div className="zg-roleset-size">9 คน</div>
                        <div className="zg-roleset-roles">
                            <span className="pill zombie">Alpha</span>
                            <span className="pill carrier">Carrier</span>
                            <span className="pill doctor">Doctor</span>
                            <span className="pill police">Police</span>
                            <span className="pill hunter">Hunter</span>
                            <span className="pill inspector">Inspector</span>
                            <span className="pill human">Human × 3</span>
                        </div>
                    </div>
                    <div className="zg-roleset-item">
                        <div className="zg-roleset-size">10+ คน</div>
                        <div className="zg-roleset-roles">
                            <span className="pill madman">Madman</span>
                            <span className="pill human">เพิ่มเติมตามสมดุล</span>
                        </div>
                    </div>
                </div>
            </section>

            <section id="why" className="zg-card">
                <h2 className="zg-h2">✨ ทำไมเกมนี้ถึงมัน</h2>
                <ul className="zg-list">
                    <li>มีสกิลหลากหลาย: สืบสวน (Inspector), ป้องกัน (Doctor/Police), เสี่ยงเดา (Hunter)</li>
                    <li>มี <span className="pill carrier">Carrier</span> และ <span className="pill madman">Madman</span> ทำให้เดายากและปั่นสุด</li>
                    <li>เล่นได้ทั้งวงเล็กและใหญ่ ดราม่าแน่นอน</li>
                </ul>
            </section>

            <footer className="zg-footer">
                <a className="zg-cta" href="/" title="สร้างห้องใหม่">เริ่มเล่นเลย → สร้างห้อง</a>
            </footer>
        </main>
    )
}

export default GameGuide