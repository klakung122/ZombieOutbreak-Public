import React from 'react'
import '../styles/Home.css'

function Home() {
    return (
        <>
            <form className='add'>
                <input type="text" />

                <div className="btn-con">
                    <button type="button" className='btn-add'>เพิ่มผู้เล่น</button>
                    <button type="button" className='btn-delete'>ลบผู้เล่น</button>
                </div>

                <div className="btn-con">
                    <button type="submit" className='btn-start'>เริ่ม</button>
                </div>
            </form>
        </>
    )
}

export default Home