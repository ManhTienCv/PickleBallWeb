import api, { ApiResponse } from '@/lib/api'
import { Court, TimeSlot, Hold } from '../types/booking.types'
import { MOCK_COURTS } from '../data/mockBookingData'

function normalizeCourt(raw: any): Court {
  return {
    id: Number(raw.id),
    name: raw.name || `Sân #${raw.id}`,
    court_number: raw.court_number || raw.courtNumber || raw.name,
    type: raw.type || raw.courtType || 'indoor',
    status: raw.status || 'active',
    hourly_rate: Number(raw.hourly_rate ?? raw.hourlyRate ?? raw.basePrice ?? 140000),
    peak_hourly_rate: Number(raw.peak_hourly_rate ?? raw.peakHourlyRate ?? raw.peakPrice ?? 180000),
    description: raw.description,
    image_url: raw.image_url || raw.imageUrl,
  }
}

function normalizeSlot(raw: any): TimeSlot {
  return {
    id: Number(raw.id),
    court_id: Number(raw.court_id ?? raw.courtId ?? 0),
    date: String(raw.date || ''),
    start_time: String(raw.start_time ?? raw.startTime ?? ''),
    end_time: String(raw.end_time ?? raw.endTime ?? ''),
    price: Number(raw.price ?? 140000),
    is_peak: Boolean(raw.is_peak ?? raw.isPeak),
    status: raw.status || 'available',
    is_cut_off: Boolean(raw.is_cut_off ?? raw.is_cutoff ?? raw.isCutoff),
  }
}

function normalizeHold(raw: any): Hold {
  const slotIds: number[] = Array.isArray(raw.slot_ids)
    ? raw.slot_ids.map(Number)
    : Array.isArray(raw.slotIds)
      ? raw.slotIds.map(Number)
      : raw.slot_id || raw.slotId
        ? [Number(raw.slot_id ?? raw.slotId)]
        : []

  const expiresAt =
    raw.expires_at ?? raw.expiresAt ?? new Date(Date.now() + 10 * 60 * 1000).toISOString()
  const expMs = new Date(expiresAt).getTime()
  const secondsRemaining =
    raw.seconds_remaining ??
    raw.secondsRemaining ??
    (isNaN(expMs) ? 600 : Math.max(0, Math.floor((expMs - Date.now()) / 1000)))

  return {
    id: Number(raw.id ?? raw.holdId ?? raw.hold_id),
    slot_ids: slotIds,
    expires_at: expiresAt,
    seconds_remaining: Number(secondsRemaining),
    total_price: Number(raw.total_price ?? raw.totalPrice ?? 0),
  }
}

export const bookingService = {
  async getCourts(): Promise<Court[]> {
    const res = await api.get<ApiResponse<any[]>>('/courts')
    const list = res.data?.data
    if (Array.isArray(list) && list.length > 0) {
      return list.map(normalizeCourt)
    }
    return MOCK_COURTS
  },

  async getSlots(date: string, courtId?: number): Promise<TimeSlot[]> {
    const res = await api.get<ApiResponse<any[]>>('/slots', {
      params: { date, ...(courtId ? { court_id: courtId } : {}) },
    })
    const list = res.data?.data
    if (Array.isArray(list)) {
      return list.map(normalizeSlot)
    }
    return []
  },

  async createHold(slotIds: number[], _currentSlots: TimeSlot[] = []): Promise<Hold> {
    const res = await api.post<ApiResponse<any>>('/booking/hold', { slot_ids: slotIds })
    if (res.data?.data) {
      return normalizeHold(res.data.data)
    }
    throw new Error(res.data?.message || 'Không thể giữ chỗ khung giờ này.')
  },

  async releaseHold(holdId: number): Promise<void> {
    if (!holdId || holdId <= 0) return
    await api.delete(`/booking/hold/${holdId}`)
  },
}

export default bookingService
