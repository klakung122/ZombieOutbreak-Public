// PlayerNameList.jsx (เติมความสามารถกันกดซ้ำ + เปิด/ปิดปุ่มข้าม)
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
    hiddenRoleCodes = [],   // ⬅️ ใหม่: ซ่อนผู้เล่นตาม role_code (เช่น INFECTED_CARRIER)
    excludeIds = [],

    // ⬇️ ใหม่: ปุ่มข้าม (เปิด/ปิดได้)
    allowSkip = false,
    skipLabel = 'ข้าม',
    skipDisabled = false,
    skipPosition = 'bottom',   // 'top' | 'bottom'
    onSkip,                    // ไม่ส่ง = ใช้ onChange(null)
}) {
    const list = React.useMemo(() => {
        return players.filter(p => {
            const alive = (typeof p.is_alive === 'boolean') ? p.is_alive : Number(p.is_alive) === 1
            const isMe = Number(meId) === Number(p.id)
            const roleCode = String(p.role_code || p.code || '').toUpperCase()
            if (hideSelf && isMe) return false
            if (hideDead && !alive) return false
            if (hiddenRoleCodes.length && roleCode && hiddenRoleCodes.includes(roleCode)) return false
            if (excludeIds.length && excludeIds.includes(Number(p.id))) return false
            return true
        })
    }, [players, meId, hideSelf, hideDead, hiddenRoleCodes, excludeIds])

    const handleSelect = (id) => {
        if (!selectable || disabled) return
        if (disabledIds.includes(Number(id))) return
        if (typeof onChange === 'function') onChange(id)
    }

    const handleSkip = () => {
        if (!selectable || disabled || skipDisabled) return
        if (typeof onSkip === 'function') onSkip()
        else if (typeof onChange === 'function') onChange(null) // fallback: ส่ง null ให้ภายนอกตีความเป็น “ข้าม”
    }

    const isSkipSelected =
        allowSkip && selectable && (selectedId === '__SKIP__')
    const isSkipDisabled = disabled || skipDisabled

    const SkipItem = allowSkip ? (
        <div
            key="__skip__"
            className={`player check-role no-select ${isSkipSelected ? 'is-selected' : ''} ${isSkipDisabled ? 'is-disabled' : ''}`}
            onClick={() => !isSkipDisabled && handleSkip()}
            role={selectable ? 'radio' : undefined}
            aria-checked={selectable ? isSkipSelected : undefined}
            tabIndex={selectable && !isSkipDisabled ? 0 : undefined}
            onKeyDown={(e) => {
                if (!selectable || isSkipDisabled) return
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleSkip()
                }
            }}
            style={{
                pointerEvents: isSkipDisabled ? 'none' : 'auto',
                opacity: isSkipDisabled ? .5 : 1,
            }}
        >
            <span>{skipLabel}</span>
        </div>
    ) : null

    return (
        <div className={`players-stack ${className || ''}`}>
            {allowSkip && skipPosition === 'top' && SkipItem}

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

            {allowSkip && skipPosition === 'bottom' && SkipItem}
        </div>
    )
}