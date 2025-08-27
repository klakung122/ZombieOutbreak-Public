// PlayerNameList.jsx (เติมความสามารถกันกดซ้ำ)
import React from 'react'

export default function PlayerNameList({
    players = [],
    meId,
    hideSelf = false,
    hideDead = false,
    selectable = false,
    selectedId = null,
    onChange,
    disabled = false,          // ✅ ปิดทั้งลิสต์
    disabledIds = [],          // ✅ ปิดรายคน
    className,
}) {
    const list = React.useMemo(() => {
        return players.filter(p => {
            const alive = (typeof p.is_alive === 'boolean') ? p.is_alive : Number(p.is_alive) === 1
            const isMe = Number(meId) === Number(p.id)
            if (hideSelf && isMe) return false
            if (hideDead && !alive) return false
            return true
        })
    }, [players, meId, hideSelf, hideDead])

    const handleSelect = (id) => {
        if (!selectable || disabled) return
        if (disabledIds.includes(Number(id))) return
        if (typeof onChange === 'function') onChange(id)
    }

    return (
        <div className='players-stack'>
            {list.map(p => {
                const name = p.player_name || p.name || `Player#${p.id}`
                const isSelected = selectable && Number(selectedId) === Number(p.id)
                const isItemDisabled = disabled || disabledIds.includes(Number(p.id))
                return (
                    <div
                        key={p.id}
                        className={`player check-role no-select ${isSelected ? 'is-selected' : ''} ${isItemDisabled ? 'is-disabled' : ''}`}
                        onClick={() => !isItemDisabled && handleSelect(p.id)}
                        role={selectable ? 'radio' : undefined}
                        aria-checked={selectable ? isSelected : undefined}
                        tabIndex={selectable && !isItemDisabled ? 0 : undefined}
                        onKeyDown={(e) => {
                            if (!selectable || isItemDisabled) return
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                handleSelect(p.id)
                            }
                        }}
                        style={{
                            pointerEvents: isItemDisabled ? 'none' : 'auto',
                            opacity: isItemDisabled ? .5 : 1,
                        }}
                    >
                        <span>{name}</span>
                    </div>
                )
            })}
        </div>
    )
}