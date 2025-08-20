import React from 'react'
import '../styles/Player.css'

function Player() {
    return (
        <div className='add'>
            <button type="button" className='btn-player already'>P1</button>
            <button type="button" className='btn-player'>P2</button>
            <button type="button" className='btn-player'>P3</button>

            <div className="btn-con">
                <button type="submit" className='btn-start'>เริ่มเกม</button>
            </div>
        </div>
    )
}

export default Player