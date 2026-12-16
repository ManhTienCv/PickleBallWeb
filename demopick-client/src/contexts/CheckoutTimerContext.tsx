import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'

interface CheckoutTimerContextType {
  secondsLeft: number
  formattedTime: string
  isActive: boolean
  isExpired: boolean
  startTimer: () => void
  resetTimer: () => void
  extendTimer: () => void
}

const TOTAL_SECONDS = 10 * 60 // 10 minutes = 600s (synchronized with Backend Hold TTL)
const STORAGE_KEY = 'pickleball_checkout_expires_at'

function getHoldExpiryMs(): number | null {
  try {
    const raw = localStorage.getItem('demopick_current_hold')
    if (!raw) return null
    const hold = JSON.parse(raw)
    const expStr = hold?.expires_at || hold?.expiresAt
    if (!expStr) return null
    const ms = new Date(expStr).getTime()
    return isNaN(ms) ? null : ms
  } catch {
    return null
  }
}

const getInitialTimerState = () => {
  try {
    const now = Date.now()
    const holdExpMs = getHoldExpiryMs()
    if (holdExpMs !== null) {
      localStorage.setItem(STORAGE_KEY, String(holdExpMs))
      const diff = Math.floor((holdExpMs - now) / 1000)
      return diff > 0
        ? { seconds: diff, active: true, expired: false }
        : { seconds: 0, active: false, expired: true }
    }

    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const expiresAt = parseInt(stored, 10)
      if (!isNaN(expiresAt)) {
        const diff = Math.floor((expiresAt - now) / 1000)
        if (diff > 0) {
          return { seconds: diff, active: true, expired: false }
        } else {
          return { seconds: 0, active: false, expired: true }
        }
      }
    }
  } catch {}
  return { seconds: TOTAL_SECONDS, active: false, expired: false }
}

const CheckoutTimerContext = createContext<CheckoutTimerContextType | undefined>(undefined)

export const CheckoutTimerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initial] = useState(getInitialTimerState)
  const [secondsLeft, setSecondsLeft] = useState<number>(initial.seconds)
  const [isActive, setIsActive] = useState<boolean>(initial.active)
  const [isExpired, setIsExpired] = useState<boolean>(initial.expired)

  const startTimer = useCallback(() => {
    try {
      const now = Date.now()
      const holdExpMs = getHoldExpiryMs()
      if (holdExpMs !== null) {
        localStorage.setItem(STORAGE_KEY, String(holdExpMs))
        const diff = Math.floor((holdExpMs - now) / 1000)
        if (diff > 0) {
          setSecondsLeft(diff)
          setIsActive(true)
          setIsExpired(false)
        } else {
          setSecondsLeft(0)
          setIsActive(false)
          setIsExpired(true)
        }
        return
      }

      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        const expiresAt = parseInt(stored, 10)
        if (!isNaN(expiresAt)) {
          const diff = Math.floor((expiresAt - now) / 1000)
          if (diff > 0) {
            setSecondsLeft(diff)
            setIsActive(true)
            setIsExpired(false)
            return
          }
        }
      }

      // Create new 10-minute session (for shop-only cart without court hold)
      const newExpiresAt = now + TOTAL_SECONDS * 1000
      localStorage.setItem(STORAGE_KEY, newExpiresAt.toString())
      setSecondsLeft(TOTAL_SECONDS)
      setIsActive(true)
      setIsExpired(false)
    } catch {
      setIsActive(true)
    }
  }, [])

  const resetTimer = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem('checkout_timer_expiry')
    } catch {}
    setSecondsLeft(TOTAL_SECONDS)
    setIsActive(false)
    setIsExpired(false)
  }, [])

  const extendTimer = useCallback(() => {
    try {
      // Do not allow fake local extension if tied to an expired backend court Hold
      const holdExpMs = getHoldExpiryMs()
      if (holdExpMs !== null && holdExpMs <= Date.now()) {
        setSecondsLeft(0)
        setIsActive(false)
        setIsExpired(true)
        return
      }
      const newExpiresAt = Date.now() + TOTAL_SECONDS * 1000
      localStorage.setItem(STORAGE_KEY, newExpiresAt.toString())
      setSecondsLeft(TOTAL_SECONDS)
      setIsActive(true)
      setIsExpired(false)
    } catch {
      setSecondsLeft(TOTAL_SECONDS)
      setIsActive(true)
      setIsExpired(false)
    }
  }, [])

  useEffect(() => {
    if (!isActive) return

    const tick = () => {
      try {
        const holdExpMs = getHoldExpiryMs()
        const stored = holdExpMs !== null ? String(holdExpMs) : localStorage.getItem(STORAGE_KEY)
        if (!stored) {
          setIsActive(false)
          return
        }
        const expiresAt = parseInt(stored, 10)
        const now = Date.now()
        const diff = Math.max(0, Math.floor((expiresAt - now) / 1000))
        setSecondsLeft(diff)
        if (diff <= 0) {
          setIsActive(false)
          setIsExpired(true)
          localStorage.removeItem(STORAGE_KEY)
        }
      } catch {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            setIsActive(false)
            setIsExpired(true)
            return 0
          }
          return prev - 1
        })
      }
    }

    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [isActive])

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === 'demopick_current_hold') {
        const holdExpMs = getHoldExpiryMs()
        const rawExp = holdExpMs !== null ? String(holdExpMs) : localStorage.getItem(STORAGE_KEY)
        if (!rawExp) {
          resetTimer()
        } else {
          const expiresAt = parseInt(rawExp, 10)
          const diff = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
          if (diff > 0) {
            setSecondsLeft(diff)
            setIsActive(true)
            setIsExpired(false)
          } else {
            setSecondsLeft(0)
            setIsActive(false)
            setIsExpired(true)
          }
        }
      }
    }

    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [resetTimer])

  const minutes = Math.floor(secondsLeft / 60)
  const seconds = secondsLeft % 60
  const formattedTime = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`

  return (
    <CheckoutTimerContext.Provider
      value={{
        secondsLeft,
        formattedTime,
        isActive,
        isExpired,
        startTimer,
        resetTimer,
        extendTimer,
      }}
    >
      {children}
    </CheckoutTimerContext.Provider>
  )
}

export const useCheckoutTimer = () => {
  const context = useContext(CheckoutTimerContext)
  if (!context) {
    throw new Error('useCheckoutTimer must be used within a CheckoutTimerProvider')
  }
  return context
}
