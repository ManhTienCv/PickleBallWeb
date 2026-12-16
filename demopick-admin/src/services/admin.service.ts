import api, { ApiResponse } from '@/lib/api'
import {
  DEFAULT_ADMIN_PRODUCTS,
  DEFAULT_ADMIN_COURTS,
  DEFAULT_ADMIN_LIVE_COURTS,
} from '@/data/mockAdminData'

export {
  DEFAULT_ADMIN_PRODUCTS,
  DEFAULT_ADMIN_COURTS,
  DEFAULT_ADMIN_LIVE_COURTS,
} from '@/data/mockAdminData'

export interface Court {
  id: number
  code: string
  name: string
  court_number: string
  type: string
  hourly_rate: number
  peak_hourly_rate: number
  status: string
}

export interface TimeSlot {
  id: number
  court_id: number
  date: string
  start_time: string
  end_time: string
  price: number
  is_peak: boolean
  status: 'available' | 'held' | 'booked' | 'locked' | 'in_use'
  held_expires_at: string | null
}

export interface LiveCourtItem {
  id: number
  name: string
  code: string
  surface_type: string
  status: 'available' | 'in_use' | 'ending' | 'booked' | 'maintenance'
  status_label: string
  session_id: number | null
  started_at?: string | null
  start_time?: string | null
  start_time_formatted?: string
  duration_minutes?: number
  elapsed_minutes?: number
  rounded_minutes?: number
  current_price?: number
  hourly_rate: number
  customer_name?: string | null
  customer_phone?: string | null
  expected_duration_minutes?: number | null
  expected_end_time?: string | null
  available_minutes_until_next?: number | null
  next_booking_time?: string | null
  tab_items?: any[]
}

export interface ProductVariant {
  id: number
  sku: string
  color: string
  weight: string
  option_name: string
  option_value: string
  price: number
  stock_quantity: number
}

export interface ProductCategory {
  id?: number
  name?: string
  slug?: string
  description?: string
  image_url?: string | null
}

export interface TechnicalSpecs {
  material?: string
  thickness?: string
  weight?: string
  usapa_certified?: boolean
  origin?: string
}

export interface Product {
  id: number
  name: string
  slug: string
  price: number
  base_price: number
  image_url: string | null
  short_description: string
  description?: string
  in_stock: boolean
  category?: ProductCategory
  brand?: { id?: number; name?: string; slug?: string }
  item_type?: 'product' | 'rental' | 'drink_food'
  variants: ProductVariant[]
  specs?: TechnicalSpecs
}

export interface PosCheckoutPayload {
  customer_name?: string
  customer_phone?: string
  payment_method: 'cash' | 'bank_transfer' | 'vietqr'
  court_id?: number
  notes?: string
  voucher_code?: string
  items: Array<{
    type: 'court' | 'product'
    variant_id?: number
    product_id?: number
    court_id?: number
    name: string
    quantity: number
    price: number
  }>
}

function extractApiError(err: any, fallback: string): string {
  return (
    err?.response?.data?.message ||
    err?.response?.data?.error?.message ||
    err?.message ||
    fallback
  )
}

function normalizeAdminProduct(p: any): Product {
  const cat =
    p.category ||
    (p.categoryId === 1
      ? { id: 1, name: 'Vợt Pickleball', slug: 'vot-pickleball' }
      : p.categoryId === 2
        ? { id: 2, name: 'Bóng Pickleball', slug: 'bong-pickleball' }
        : p.categoryId === 3
          ? { id: 3, name: 'Phụ kiện & Bao vợt', slug: 'phu-kien-bao-vot' }
          : p.categoryId === 4
            ? { id: 4, name: 'Quần áo & Trang phục', slug: 'quan-ao-trang-phuc' }
            : p.categoryId === 5
              ? { id: 5, name: 'Đồ uống & Đồ ăn', slug: 'do-uong-do-an' }
              : p.categoryId === 6
                ? { id: 6, name: 'Thiết bị & Dịch vụ cho thuê', slug: 'thiet-bi-dich-vu-cho-thue' }
                : undefined)

  const slug = (p.slug || '').toLowerCase()
  const catSlug = (cat?.slug || '').toLowerCase()
  const catName = (cat?.name || '').toLowerCase()

  const isDrink =
    p.item_type === 'drink_food' ||
    p.itemType === 'drink_food' ||
    p.categoryId === 5 ||
    cat?.id === 5 ||
    catSlug.includes('do-uong') ||
    catName.includes('đồ uống') ||
    catName.includes('đồ ăn') ||
    slug.includes('pocari') ||
    slug.includes('revive') ||
    slug.includes('lavie') ||
    slug.includes('red-bull') ||
    slug.includes('dua') ||
    slug.includes('tra-chanh') ||
    slug.includes('coffee') ||
    slug.includes('granola') ||
    slug.includes('snickers') ||
    slug.includes('banana') ||
    slug.includes('dole')

  const isRental =
    p.item_type === 'rental' ||
    p.itemType === 'rental' ||
    p.categoryId === 6 ||
    cat?.id === 6 ||
    catSlug.includes('thue') ||
    catName.includes('thuê') ||
    slug.includes('thue-')

  const itemType: 'product' | 'rental' | 'drink_food' = isDrink
    ? 'drink_food'
    : isRental
      ? 'rental'
      : 'product'

  let imageUrl = p.image_url || p.imageUrl
  if (!imageUrl && p.images) {
    try {
      const parsed = typeof p.images === 'string' ? JSON.parse(p.images) : p.images
      if (Array.isArray(parsed) && parsed.length > 0) imageUrl = parsed[0]
    } catch {}
  }

  if (
    imageUrl === '/images/pickleball_carbon_technology.png' &&
    String(p.name || '').toLowerCase().includes('vợt')
  ) {
    imageUrl = '/images/pickleball_paddles_collection.jpg'
  }

  const price = Number(p.price ?? p.base_price ?? p.basePrice ?? 0)

  const variants: ProductVariant[] =
    Array.isArray(p.variants) && p.variants.length > 0
      ? p.variants.map((v: any) => ({
          id: Number(v.id || p.id * 100 + 1),
          sku: v.sku || `SKU-${p.id}`,
          color: v.color || '',
          weight: v.weight || '',
          option_name: v.option_name || v.optionName || 'Quy cách',
          option_value: v.option_value || v.optionValue || 'Tiêu chuẩn',
          price: Number(v.price ?? v.priceOverride ?? price),
          stock_quantity: Number(v.stock_quantity ?? v.stockQty ?? 0),
        }))
      : [
          {
            id: Number(p.id) * 100 + 1,
            sku: `SKU-${p.id}`,
            color: '',
            weight: '',
            option_name: 'Quy cách',
            option_value: 'Tiêu chuẩn',
            price,
            stock_quantity: 0,
          },
        ]

  const totalStock = variants.reduce((sum, v) => sum + (v.stock_quantity || 0), 0)
  const isActive = !p.status || String(p.status).toLowerCase() === 'active'

  return {
    ...p,
    id: Number(p.id),
    category: cat,
    brand: p.brand,
    item_type: itemType,
    image_url:
      imageUrl ||
      (isDrink ? '/images/pocari_sweat_500ml.jpg' : '/images/pickleball_paddle_joola.jpg'),
    price,
    base_price: price,
    short_description: p.short_description || p.shortDescription || '',
    description: p.description || p.short_description || p.shortDescription || '',
    in_stock: isActive && totalStock > 0,
    variants,
  }
}

export const adminService = {
  getCourts: async (): Promise<Court[]> => {
    try {
      const res = await api.get<ApiResponse<any[]>>('/admin/courts')
      if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
        return res.data.data
      }
    } catch {
      try {
        const pubRes = await api.get<ApiResponse<any[]>>('/courts')
        if (Array.isArray(pubRes.data?.data) && pubRes.data.data.length > 0) {
          return pubRes.data.data
        }
      } catch {}
    }
    return DEFAULT_ADMIN_COURTS
  },

  getSlots: async (date: string): Promise<TimeSlot[]> => {
    const res = await api.get<ApiResponse<any[]>>('/slots', { params: { date } })
    if (Array.isArray(res.data?.data)) {
      return res.data.data.map((s: any) => ({
        id: Number(s.id),
        court_id: Number(s.court_id ?? s.courtId ?? 0),
        date: String(s.date || date),
        start_time: String(s.start_time ?? s.startTime ?? ''),
        end_time: String(s.end_time ?? s.endTime ?? ''),
        price: Number(s.price ?? 140000),
        is_peak: Boolean(s.is_peak ?? s.isPeak),
        status: s.status || 'available',
        held_expires_at: s.held_expires_at ?? s.heldExpiresAt ?? null,
      }))
    }
    return []
  },

  getProducts: async (): Promise<Product[]> => {
    try {
      const res = await api.get<ApiResponse<any[]>>('/admin/products')
      if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
        return res.data.data.map(normalizeAdminProduct)
      }
    } catch {
      try {
        const pubRes = await api.get<ApiResponse<any[]>>('/products')
        if (Array.isArray(pubRes.data?.data) && pubRes.data.data.length > 0) {
          return pubRes.data.data.map(normalizeAdminProduct)
        }
      } catch {}
    }
    return DEFAULT_ADMIN_PRODUCTS
  },

  posCheckout: async (
    payload: PosCheckoutPayload
  ): Promise<{ order_code: string; total_amount: number; payment_status: string }> => {
    try {
      const res = await api.post<ApiResponse<any>>('/admin/pos/checkout', payload)
      const data = res.data?.data || res.data
      return {
        order_code: data.order_code || data.orderCode,
        total_amount: Number(data.total_amount ?? data.totalAmount ?? 0),
        payment_status: data.payment_status || 'paid',
      }
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể thanh toán hóa đơn POS trên máy chủ.'))
    }
  },

  verifyCheckIn: async (code: string): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>('/admin/checkin/scan', { code })
      return res.data?.data || res.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Mã vé check-in không hợp lệ hoặc đã được sử dụng.'))
    }
  },

  scanCheckIn: async (qrToken: string): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>('/admin/checkin/scan', { qr_token: qrToken })
      return res.data?.data || res.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Mã vé check-in không hợp lệ hoặc đã được sử dụng.'))
    }
  },

  createProduct: async (payload: Record<string, any>): Promise<Product> => {
    try {
      const res = await api.post<ApiResponse<any>>('/admin/products', payload)
      return normalizeAdminProduct(res.data.data)
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể thêm sản phẩm mới vào cơ sở dữ liệu.'))
    }
  },

  updateProduct: async (id: number, payload: Record<string, any>): Promise<Product> => {
    try {
      const res = await api.put<ApiResponse<any>>(`/admin/products/${id}`, payload)
      return normalizeAdminProduct(res.data.data)
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể cập nhật thông tin sản phẩm.'))
    }
  },

  deleteProduct: async (id: number): Promise<void> => {
    try {
      await api.delete(`/admin/products/${id}`)
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể xóa sản phẩm khỏi kho.'))
    }
  },

  adjustStock: async (
    id: number,
    changeQty: number,
    type: 'in' | 'out' | 'adjust',
    notes?: string,
    variantId?: number
  ): Promise<Product> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/products/${id}/stock`, {
        change_qty: changeQty,
        type,
        notes,
        variant_id: variantId,
      })
      return normalizeAdminProduct(res.data.data)
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể điều chỉnh tồn kho trên cơ sở dữ liệu.'))
    }
  },

  toggleCourtLock: async (
    courtId: number,
    status: 'active' | 'maintenance'
  ): Promise<{ id: number; status: string; name?: string }> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/courts/${courtId}/lock`, { status })
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể cập nhật trạng thái khóa/bảo trì sân.'))
    }
  },

  getAdminOrders: async (): Promise<any[]> => {
    const res = await api.get<ApiResponse<any[]>>('/admin/orders')
    return Array.isArray(res.data?.data) ? res.data.data : []
  },

  updateOrderStatus: async (orderId: number | string, status: string): Promise<any> => {
    try {
      const res = await api.put<ApiResponse<any>>(`/admin/orders/${orderId}/status`, { status })
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể cập nhật trạng thái đơn hàng.'))
    }
  },

  confirmOrderPayment: async (orderCode: string): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/orders/${orderCode}/confirm-payment`)
      return res.data?.data || res.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể xác nhận thanh toán đơn hàng trên máy chủ.'))
    }
  },

  cancelOrder: async (orderCode: string, reason?: string): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/orders/${orderCode}/cancel`, { reason })
      return res.data?.data || res.data
    } catch (err: any) {
      const fallbackRes = await api.post<ApiResponse<any>>(`/orders/${orderCode}/cancel`, { reason })
      return fallbackRes.data?.data || fallbackRes.data
    }
  },

  confirmRefund: async (
    orderCode: string,
    params?: { refund_trans_id?: string; refund_note?: string }
  ): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/orders/${orderCode}/refund`, params || {})
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Lỗi khi xác nhận hoàn tiền.'))
    }
  },

  getRevenueReport: async (): Promise<any> => {
    const res = await api.get<ApiResponse<any>>('/admin/reports/revenue')
    return res.data.data
  },

  getLiveCourtStatus: async (): Promise<LiveCourtItem[]> => {
    try {
      const res = await api.get<ApiResponse<LiveCourtItem[]>>('/admin/courts/live-status')
      if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
        return res.data.data
      }
    } catch {}
    return DEFAULT_ADMIN_LIVE_COURTS
  },

  getUsers: async (): Promise<any[]> => {
    const res = await api.get<ApiResponse<any[]>>('/admin/users')
    return Array.isArray(res.data?.data) ? res.data.data : []
  },

  startCourtSession: async (
    courtId: number,
    data: {
      customer_name?: string
      customer_phone?: string
      duration_minutes?: number
      hourly_rate?: number
      booking_id?: number
      notes?: string
    }
  ): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/courts/${courtId}/start-session`, data)
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể bắt đầu phiên chơi trên sân này.'))
    }
  },

  extendCourtSession: async (courtId: number, addMinutes: number): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/courts/${courtId}/extend-session`, {
        add_minutes: addMinutes,
      })
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể gia hạn giờ chơi trên máy chủ.'))
    }
  },

  saveCourtTabItems: async (courtId: number, items: any[]): Promise<any> => {
    try {
      const res = await api.post<ApiResponse<any>>(`/admin/courts/${courtId}/tab-items`, { items })
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể lưu danh sách món gọi thêm cho sân.'))
    }
  },

  stopCourtSession: async (
    courtId: number,
    sessionData?: {
      court_name?: string
      duration_minutes?: number
      exact_minutes?: number
      total_price?: number
      time_range?: string
    }
  ): Promise<{
    session: any
    court_name: string
    duration_minutes: number
    exact_minutes: number
    total_price: number
    formatted_price: string
    time_range: string
    tab_items?: any[]
  }> => {
    try {
      const res = await api.post<ApiResponse<any>>(
        `/admin/courts/${courtId}/stop-session`,
        sessionData || {}
      )
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể chốt phiên chơi sân trên máy chủ.'))
    }
  },

  getVietQrSetting: async (): Promise<{
    bankId: string
    bankName: string
    accountNo: string
    accountName: string
    enabled: boolean
  }> => {
    try {
      const res = await api.get<ApiResponse<any>>('/admin/settings/vietqr')
      const d = res.data.data
      return {
        bankId: d?.bankId || d?.bank_id || 'ICB',
        bankName: d?.bankName || d?.bank_name || 'VietinBank (Ngân Hàng Công Thương)',
        accountNo: d?.accountNo || d?.account_no || '102888888888',
        accountName: d?.accountName || d?.account_name || 'NGUYEN MANH TIEN',
        enabled: d?.enabled ?? d?.is_enabled ?? true,
      }
    } catch {
      return {
        bankId: 'ICB',
        bankName: 'VietinBank (Ngân Hàng Công Thương)',
        accountNo: '102888888888',
        accountName: 'NGUYEN MANH TIEN',
        enabled: true,
      }
    }
  },

  updateVietQrSetting: async (setting: {
    bankId: string
    bankName: string
    accountNo: string
    accountName: string
    enabled: boolean
  }): Promise<any> => {
    try {
      const res = await api.put<ApiResponse<any>>('/admin/settings/vietqr', setting)
      localStorage.setItem('demopick_vietqr_setting', JSON.stringify(setting))
      return res.data.data
    } catch (err: any) {
      throw new Error(extractApiError(err, 'Không thể lưu cấu hình VietQR lên máy chủ.'))
    }
  },

  getPaymentTransactions: async (): Promise<any[]> => {
    try {
      const res = await api.get<ApiResponse<any[]>>('/admin/payments/transactions')
      return res.data.data || []
    } catch {
      return []
    }
  },
}
