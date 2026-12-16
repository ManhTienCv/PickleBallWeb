import React, { useState, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { orderService, checkBookingCancellationLock } from '@/services/order.service'
import { notificationService } from '@/services/notification.service'
import { shopService, compressReviewImageToBase64 } from '@/services/shop.service'
import { cartService } from '@/services/cart.service'
import { shippingService, ShippingOrderInfo } from '@/services/shipping.service'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Package,
  QrCode,
  ShoppingBag,
  Edit3,
  Truck,
  CheckCircle2,
  AlertCircle,
  Clock,
  MapPin,
  Phone,
  Star,
  RotateCcw,
  Camera,
  X,
  Check,
  Navigation,
  ExternalLink,
  Receipt,
  Lock,
  Ban,
  CreditCard,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Ticket,
  Sparkles,
} from 'lucide-react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { authHelpers } from '@/stores/useAuthStore'
import { useAuth } from '@/contexts/AuthContext'
import { useAuthModalStore } from '@/stores/useAuthModalStore'
import { safeSetLocalStorage } from '@/lib/utils'
import OrderReceiptModal from '@/components/OrderReceiptModal'
import Barcode from '@/components/Barcode'
import CheckinTicketModal, { CheckinTicketData } from '@/components/CheckinTicketModal'

export default function OrdersPage() {
  const navigate = useNavigate()
  const { user } = useAuth()

  useEffect(() => {
    if (!authHelpers.isAuthenticated()) {
      navigate('/', { replace: true })
      useAuthModalStore.getState().openLogin()
      toast.info('Vui lòng đăng nhập để xem và quản lý đơn hàng của bạn.')
    }
  }, [navigate])

  const { data: apiOrders = [], isLoading, refetch } = useQuery({
    queryKey: ['orders', user?.id || user?.email],
    queryFn: orderService.getOrders,
  })

  const isOrderLockedForCancel = (status: string) => {
    const s = (status || '').toLowerCase()
    return s === 'shipping' || s === 'delivering' || s === 'delivered' || s === 'shipped'
  }

  const handleCancelOrder = async (orderCode: string) => {
    const targetOrder = orders.find((o) => o.order_code === orderCode || o.code === orderCode)
    const isBooking = targetOrder ? isBookingOrder(targetOrder) : false

    let reason: string | null = null

    if (isBooking && targetOrder) {
      const cancelCheck = checkBookingCancellationLock(targetOrder)
      if (cancelCheck.isLocked) {
        toast.error(cancelCheck.reason || 'Vé sân đã quá hạn hoặc cận giờ thi đấu. Không thể hủy vé theo quy định.')
        return
      }

      const formattedRefund = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
        targetOrder.total_amount * (cancelCheck.refundPercentage / 100)
      )

      const confirmMsg = cancelCheck.refundPercentage === 100
        ? `XÁC NHẬN HỦY VÉ ĐẶT SÂN #${orderCode}\n\n• Quy định hủy: Trước giờ chơi ≥ 2 tiếng\n• Mức hoàn tiền: 100% (${formattedRefund})\n• Phương thức: Hoàn tiền về ví MoMo / TK ngân hàng\n\nBạn có chắc chắn muốn hủy vé đặt sân này không?`
        : `XÁC NHẬN HỦY VÉ ĐẶT SÂN #${orderCode}\n\n• Quy định hủy: Trước giờ chơi từ 1 - 2 tiếng\n• Mức hoàn tiền: 50% (${formattedRefund})\n• Phí hủy ca muộn: 50% (${formattedRefund})\n\nBạn có chắc chắn muốn hủy vé đặt sân này không?`

      if (!window.confirm(confirmMsg)) return
      reason = `Khách hàng hủy vé sân (Mức hoàn tiền ${cancelCheck.refundPercentage}%)`
    } else {
      reason = window.prompt('Vui lòng nhập lý do hủy đơn hàng (tùy chọn):', 'Thay đổi kế hoạch mua sắm')
      if (reason === null) return
    }

    try {
      toast.info(`Đang gửi yêu cầu hủy đơn hàng #${orderCode}...`)
      const res = await orderService.cancelOrder(orderCode, reason)
      const isRefundPending = res.action === 'refund_pending' || res.data?.status === 'refund_pending'
      const newStatus = isRefundPending ? 'refund_pending' : 'cancelled'

      if (isRefundPending) {
        toast.success(`Đơn hàng #${orderCode} đã chuyển sang trạng thái CHỜ HOÀN TIỀN. Quản trị viên sẽ kiểm tra và hoàn tiền về tài khoản sớm nhất cho bạn.`, {
          duration: 6000,
        })
      } else {
        toast.success(isBooking ? `Đã hủy vé sân #${orderCode} thành công!` : `Đã hủy thành công đơn hàng COD #${orderCode}! Số lượng tồn kho đã được hoàn lại.`)
      }

      setOrders((prev) =>
        prev.map((o) => (o.order_code === orderCode ? { ...o, status: newStatus } : o))
      )
      try {
        const savedAdmin = localStorage.getItem('demopick_orders_admin')
        if (savedAdmin) {
          const list = JSON.parse(savedAdmin)
          const adminStatus = isRefundPending ? 'REFUND_PENDING' : 'CANCELLED'
          const updated = list.map((o: any) => (o.code === orderCode ? { ...o, status: adminStatus } : o))
          localStorage.setItem('demopick_orders_admin', JSON.stringify(updated))
          window.dispatchEvent(new Event('storage'))
        }
      } catch { }
      refetch()
    } catch (err: any) {
      toast.error(err.message || 'Lỗi khi hủy đơn hàng.')
    }
  }

  const [orders, setOrders] = useState<any[]>([])
  const [activeTab, setActiveTab] = useState<'pending' | 'unpaid' | 'shipped' | 'completed' | 'returned' | 'cancelled' | 'booking' | 'cancelled_booking'>('pending')
  const [currentPage, setCurrentPage] = useState(1)
  const ORDERS_PER_PAGE = 5

  const handleTabChange = (tab: typeof activeTab) => {
    setActiveTab(tab)
    setCurrentPage(1)
  }

  const [editingOrder, setEditingOrder] = useState<any | null>(null)
  const [editAddress, setEditAddress] = useState('')
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editNote, setEditNote] = useState('')

  // Live Tracking Modal on Client
  const [clientTrackingInfo, setClientTrackingInfo] = useState<ShippingOrderInfo | null>(null)

  // Order Review System States
  const [reviewedOrders, setReviewedOrders] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('demopick_reviewed_orders')
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  const [reviewingOrder, setReviewingOrder] = useState<any | null>(null)
  const [orderRating, setOrderRating] = useState(5)
  const [orderHoverRating, setOrderHoverRating] = useState(0)
  const [orderComment, setOrderComment] = useState('')
  const [orderImages, setOrderImages] = useState<string[]>([])
  const orderFileInputRef = useRef<HTMLInputElement>(null)

  // Return & Refund Modal States
  const [returningOrder, setReturningOrder] = useState<any | null>(null)
  const [returnReason, setReturnReason] = useState('Sản phẩm bị lỗi kỹ thuật, hỏng hóc hoặc móp méo')
  const [returnNote, setReturnNote] = useState('')
  const [returnBankName, setReturnBankName] = useState('')
  const [returnAccountNumber, setReturnAccountNumber] = useState('')
  const [returnAccountHolder, setReturnAccountHolder] = useState('')
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false)

  const handleOpenReturnModal = (order: any) => {
    setReturningOrder(order)
    setReturnReason('Sản phẩm bị lỗi kỹ thuật, hỏng hóc hoặc móp méo')
    setReturnNote('')
    setReturnBankName('')
    setReturnAccountNumber('')
    setReturnAccountHolder(order.customer_name || 'Khách hàng')
  }

  // Order Receipt Modal
  const [selectedReceiptOrder, setSelectedReceiptOrder] = useState<any | null>(null)
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false)

  // Self-Service Check-in Ticket Modal
  const [selectedCheckinTicket, setSelectedCheckinTicket] = useState<CheckinTicketData | null>(null)

  // Status Category Helpers
  const isReturnedStatus = (status?: string) => {
    const s = (status || '').toLowerCase().trim()
    return [
      'returned',
      'return_pending',
      'hoàn_hàng',
      'hoàn hàng',
      'chờ_hoàn_hàng',
      'chờ hoàn hàng',
      'trả_hàng',
      'trả hàng',
      'yêu_cầu_hoàn_hàng',
      'yêu cầu hoàn hàng',
    ].includes(s)
  }

  const isCancelledStatus = (status?: string) => {
    if (isReturnedStatus(status)) return false
    const s = (status || '').toLowerCase().trim()
    return [
      'cancelled',
      'canceled',
      'đã_hủy',
      'đã hủy',
      'hủy',
      'refund_pending',
      'refunded',
      'chờ_hoàn_tiền',
      'chờ hoàn tiền',
      'đã_hoàn_tiền',
      'đã hoàn tiền',
    ].includes(s)
  }

  const isUnpaidOrder = (order: any) => {
    if (!order) return false
    if (isCancelledStatus(order.status)) return false
    const s = (order.status || '').toLowerCase().trim()
    const ps = (order.payment_status || order.paymentStatus || '').toLowerCase().trim()
    const pm = (order.payment_method || order.paymentMethod || '').toLowerCase().trim()

    // COD is cash on delivery, not waiting for payment gateway
    if (pm === 'cod' || pm === 'tiền mặt') return false

    // Explicit unpaid/chờ thanh toán
    if (s === 'chờ_thanh_toán' || s === 'chờ thanh toán') return true
    if (ps === 'unpaid' && (s === 'pending' || s === 'chờ_thanh_toán' || s === 'chờ thanh toán')) return true

    return false
  }

  const isPendingStatus = (status?: string) => {
    const s = (status || '').toLowerCase().trim()
    return [
      'pending',
      'confirmed',
      'paid',
      'processing',
      'đã_thanh_toán',
      'đã thanh toán',
      'cho_dong_goi',
      'chờ đóng gói',
      'chờ duyệt',
      'đang xử lý',
    ].includes(s)
  }

  const isPendingPackageOrder = (order: any) => {
    if (!order) return false
    if (isCancelledStatus(order.status)) return false
    if (isUnpaidOrder(order)) return false
    return isPendingStatus(order.status)
  }

  const isShippedStatus = (status?: string) => {
    const s = (status || '').toLowerCase().trim()
    return [
      'shipped',
      'shipping',
      'delivering',
      'đang_giao',
      'đang giao',
      'đang giao hàng',
    ].includes(s)
  }

  const isCompletedStatus = (status?: string) => {
    if (isReturnedStatus(status)) return false
    const s = (status || '').toLowerCase().trim()
    return [
      'completed',
      'delivered',
      'hoàn_tất',
      'hoàn tất',
      'đã_giao',
      'đã giao',
      'đã nhận',
      'đã nhận hàng',
      'thành công',
    ].includes(s)
  }

  const isBookingOrder = (order: any) =>
    order?.order_type === 'booking' ||
    order?.type === 'Đặt Sân' ||
    order?.type === 'Đặt Sân & Thiết Bị' ||
    order?.type === 'booking' ||
    order?.items?.some((i: any) =>
      i.item_type === 'booking' ||
      i.item_type === 'booking_slot' ||
      (i.name && i.name.toLowerCase().includes('thuê ca sân')) ||
      (i.item_name && i.item_name.toLowerCase().includes('thuê ca sân'))
    ) ||
    Boolean(order?.court_name && order.court_name.length > 0) ||
    Boolean(order?.play_time && order.play_time.length > 0) ||
    Boolean(order?.booking_date && order.booking_date.length > 0) ||
    Boolean(order?.slot_ids && order.slot_ids.length > 0) ||
    Boolean(order?.slot_id)

  const getDisplayPlayTime = (order: any): string => {
    // 1. If order already has play_time and it's not a legacy hardcoded fallback
    let pt = order?.play_time
    if (pt && typeof pt === 'string' && pt.trim().length > 0 && !pt.includes('08:00 - 10:00')) {
      if (pt.includes('15/08/2026')) {
        const createdDate = order.created_at ? new Date(order.created_at) : new Date()
        const dStr = createdDate.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
        pt = pt.replace('15/08/2026', dStr)
      }
      return pt
    }

    // 2. Extract from order.items (handles both real API and synced orders)
    const items = order?.items || []
    const bookingItems = items.filter((it: any) =>
      it.item_type === 'booking' ||
      it.item_type === 'booking_slot' ||
      (it.item_name && (it.item_name.includes('Thuê ca sân') || it.item_name.toLowerCase().includes('ca sân') || it.item_name.toLowerCase().includes('sân'))) ||
      (it.name && (it.name.includes('Thuê ca sân') || it.name.toLowerCase().includes('ca sân') || it.name.toLowerCase().includes('sân')))
    )

    if (bookingItems.length > 0) {
      const timeSet = new Set<string>()
      let detectedDate = ''

      bookingItems.forEach((it: any) => {
        const text = (it.item_name || it.name || '')
        const matches = text.match(/\b\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\b/g)
        if (matches) {
          matches.forEach((m: string) => timeSet.add(m.trim()))
        }
        const dMatch = text.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/)
        if (dMatch && !detectedDate) {
          detectedDate = dMatch[0]
        }
      })

      if (timeSet.size > 0) {
        const timeArray = Array.from(timeSet).sort()
        if (!detectedDate) {
          const createdDate = order?.created_at ? new Date(order.created_at) : new Date()
          detectedDate = createdDate.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
        }

        // Merge continuous consecutive time ranges, e.g. 20:00 - 21:00 and 21:00 - 22:00 -> 20:00 - 22:00
        if (timeArray.length > 1) {
          const firstStart = timeArray[0].split('-')[0].trim()
          let canMerge = true
          for (let i = 0; i < timeArray.length - 1; i++) {
            const endCurrent = timeArray[i].split('-')[1].trim()
            const startNext = timeArray[i + 1].split('-')[0].trim()
            if (endCurrent !== startNext) {
              canMerge = false
              break
            }
          }
          if (canMerge) {
            const lastEnd = timeArray[timeArray.length - 1].split('-')[1].trim()
            return `${firstStart} - ${lastEnd} (${detectedDate})`
          }
        }

        return `${timeArray.join(', ')} (${detectedDate})`
      }
    }

    const createdDate = order?.created_at ? new Date(order.created_at) : new Date()
    const dStr = createdDate.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
    return `Khung giờ thi đấu (${dStr})`
  }

  const formatItemDisplayName = (item: any, index: number, order?: any): string => {
    const rawName = item.item_name || item.name || ''
    if (!rawName.includes('Thuê ca sân') && !rawName.toLowerCase().includes('ca sân')) {
      return rawName
    }

    // Clean up "(Ca #1 - 20:00 - 21:00, 21:00 - 22:00 (12/10/2026))"
    const caMatch = rawName.match(/\(Ca #(\d+)\s*-\s*([^)]+)\)/)
    if (caMatch) {
      const caNum = parseInt(caMatch[1], 10)
      const timesAndDate = caMatch[2]
      const dateMatch = timesAndDate.match(/\(([^)]+)\)/)
      const datePart = dateMatch ? ` (${dateMatch[1]})` : ''
      const timesStr = timesAndDate.replace(/\([^)]+\)/g, '').trim()
      const timeSlots = timesStr.split(',').map((s: string) => s.trim()).filter(Boolean)

      if (timeSlots.length > 1) {
        const slotIdx = (caNum > 0 && caNum <= timeSlots.length) ? caNum - 1 : index % timeSlots.length
        const chosenSlot = timeSlots[slotIdx] || timeSlots[0]
        const courtPart = rawName.split('(')[0].trim()
        return `${courtPart} (${chosenSlot}${datePart})`
      }
    }

    return rawName
  }

  const isPaidStatus = (order: any) => {
    const s = (order?.status || '').toLowerCase().trim()
    const ps = (order?.payment_status || order?.paymentStatus || '').toLowerCase().trim()
    return (
      ps === 'paid' ||
      ps === 'completed' ||
      ps === 'đã thanh toán' ||
      ps === 'đã_thanh_toán' ||
      s === 'paid' ||
      s === 'confirmed' ||
      s === 'đã_thanh_toán' ||
      s === 'đã thanh toán' ||
      s === 'completed' ||
      s === 'hoàn tất' ||
      s === 'hoàn_tất' ||
      s === 'shipped' ||
      s === 'đang giao' ||
      s === 'delivered' ||
      s === 'đã giao'
    )
  }

  const handleOpenCheckinTicket = (order: any) => {
    const numericCode = (order.order_code || order.code || '').replace(/\D/g, '') || '90218'
    const ticketCode = order.qr_checkin_code || `PK-${numericCode.slice(-5)}-VIP`
    const courtName =
      order.court_name ||
      order.items?.find((i: any) => i.item_type === 'booking_slot' || i.itemType === 'booking_slot' || i.name?.includes('Sân') || i.item_name?.includes('Sân'))?.name ||
      'Sân Pickleball Tiêu Chuẩn'

    setSelectedCheckinTicket({
      orderCode: order.order_code || order.code || '',
      ticketCode,
      courtName,
      playTime: getDisplayPlayTime(order),
      customerName: order.customer_name || 'Khách hàng',
      customerPhone: order.shipping_phone || order.customer_phone || '',
      customerEmail: order.customer_email || '',
      totalAmount: order.total_amount,
      isPaid: isPaidStatus(order),
      isCancelled: isCancelledStatus(order.status),
    })
  }

  const handleCancelAllUnpaidOrders = async () => {
    const unpaidList = orders.filter((o) => !isBookingOrder(o) && isUnpaidOrder(o))
    if (unpaidList.length === 0) {
      toast.info('Không có đơn hàng nào đang chờ thanh toán.')
      return
    }
    if (!window.confirm(`Bạn có chắc chắn muốn hủy tất cả ${unpaidList.length} đơn hàng chưa hoàn tất thanh toán MoMo này không?`)) {
      return
    }

    let successCount = 0
    toast.info(`Đang tiến hành hủy ${unpaidList.length} đơn hàng chưa thanh toán...`)
    for (const ord of unpaidList) {
      try {
        await orderService.cancelOrder(ord.order_code, 'Hủy đơn hàng chưa hoàn tất thanh toán MoMo')
        successCount++
      } catch (e) {
        console.error('Error cancelling order', ord.order_code, e)
      }
    }

    setOrders((prev) =>
      prev.map((o) => (isUnpaidOrder(o) ? { ...o, status: 'cancelled' } : o))
    )
    toast.success(`Đã hủy thành công ${successCount} đơn hàng chưa thanh toán! Đã chuyển sang tab 'Đã hủy'.`)
    setActiveTab('cancelled')
    refetch()
  }

  // Initial orders list containing simulated completed order & separated booking tickets
  const loadOrdersData = () => {
    const list: any[] = []
    const seenCodes = new Set<string>()

    const currentUser = authHelpers.getUser()
    if (!currentUser && !authHelpers.isAuthenticated()) {
      setOrders([])
      return
    }

    const isCurrentUsersOrder = (o: any) => {
      if (!currentUser) return false
      const idMatch = currentUser.id && (o.user_id === currentUser.id || o.userId === currentUser.id)
      const emailMatch = currentUser.email && (
        (o.customer_email && o.customer_email.toLowerCase() === currentUser.email.toLowerCase()) ||
        (o.customerEmail && o.customerEmail.toLowerCase() === currentUser.email.toLowerCase()) ||
        (o.email && o.email.toLowerCase() === currentUser.email.toLowerCase())
      )
      const phoneMatch = currentUser.phone && (
        o.customer_phone === currentUser.phone ||
        o.customerPhone === currentUser.phone ||
        o.shipping_phone === currentUser.phone ||
        o.shippingPhone === currentUser.phone
      )
      return idMatch || emailMatch || phoneMatch
    }

    // 1. Nạp từ localStorage của Khách hàng (demopick_orders_client) - Ưu tiên hàng đầu
    try {
      const savedClient = localStorage.getItem('demopick_orders_client') || localStorage.getItem('demopick_client_orders')
      if (savedClient) {
        const clientOrders = JSON.parse(savedClient)
        if (Array.isArray(clientOrders)) {
          clientOrders.forEach((co: any) => {
            const code = co.order_code || co.code
            if (!code || seenCodes.has(code)) return
            if (!isCurrentUsersOrder(co)) return
            seenCodes.add(code)

            const isBooking =
              co.order_type === 'booking' ||
              co.type === 'booking' ||
              Boolean(co.court_name && co.court_name.length > 0) ||
              co.items?.some((it: any) => it.item_type === 'booking' || it.item_name?.toLowerCase().includes('sân'))

            const items = (co.items || []).map((it: any, idx: number) => {
              const qty = Math.max(1, Number(it.quantity || it.qty || 1))
              const price = Math.max(0, Number(it.price || it.unit_price || 0))
              const sub = it.subtotal != null && !isNaN(Number(it.subtotal))
                ? Number(it.subtotal)
                : price * qty
              return {
                id: it.id || idx + 1,
                item_type: it.item_type || (isBooking ? 'booking' : 'product'),
                item_name: it.item_name || it.name || 'Sản phẩm Pickleball',
                quantity: qty,
                price: price,
                subtotal: sub,
              }
            })

            list.push({
              id: co.id || code,
              order_code: code,
              order_type: isBooking ? 'booking' : 'product',
              created_at: co.created_at || co.createdAt || new Date().toISOString(),
              status: (co.status || 'pending').toLowerCase(),
              payment_status: (co.payment_status || co.paymentStatus || 'unpaid').toLowerCase(),
              payment_method: co.payment_method || co.paymentMethod || 'momo',
              total_amount: Number(co.total_amount || co.totalAmount || 0),
              shipping_address: co.shipping_address || co.shippingAddress || 'Số 10 Đường Pickleball, Q. Cầu Giấy, Hà Nội',
              shipping_carrier: co.shipping_carrier || co.shippingCarrier || 'GHN Express',
              tracking_number: co.tracking_code || co.tracking_number || co.trackingNumber || co.ghn_order_code,
              customer_name: co.customer_name || co.customerName || co.shippingName || currentUser?.name || 'Khách hàng',
              customer_phone: co.customer_phone || co.customerPhone || co.shippingPhone || currentUser?.phone || '',
              court_name: co.court_name,
              court_address: co.court_address,
              play_time: co.play_time,
              qr_checkin_code: co.qr_checkin_code,
              items,
              return_reason: co.return_reason || co.returnReason,
              return_note: co.return_note || co.returnNote,
              return_bank_info: co.return_bank_info || co.returnBankInfo,
              return_requested_at: co.return_requested_at || co.returnRequestedAt,
            })
          })
        }
      }
    } catch (err) {
      console.error('Failed to parse client orders in Orders.tsx:', err)
    }

    // 2. Nạp từ localStorage (demopick_orders_admin) - Bổ sung nếu có
    try {
      const savedAdmin = localStorage.getItem('demopick_orders_admin')
      if (savedAdmin) {
        const adminOrders = JSON.parse(savedAdmin)
        if (Array.isArray(adminOrders)) {
          adminOrders.forEach((o: any) => {
            const code = o.code || o.orderCode || o.order_code
            if (!code || seenCodes.has(code)) return
            if (!isCurrentUsersOrder(o)) return
            seenCodes.add(code)

            const isBooking =
              o.type === 'Đặt Sân Online' ||
              o.type === 'booking' ||
              o.items?.some((it: any) => it.item_type === 'booking')

            const items = (o.items || []).map((it: any, idx: number) => {
              const qty = Math.max(1, Number(it.qty || it.quantity || 1))
              const price = Math.max(0, Number(it.price || it.unit_price || 0))
              const sub = it.subtotal != null && !isNaN(Number(it.subtotal))
                ? Number(it.subtotal)
                : price * qty
              return {
                id: it.id || idx + 1,
                item_type: isBooking ? 'booking' : 'product',
                item_name: it.name || it.item_name || 'Thiết bị Pickleball',
                quantity: qty,
                price: price,
                subtotal: sub,
              }
            })

            list.push({
              id: code,
              order_code: code,
              order_type: isBooking ? 'booking' : 'product',
              created_at: o.createdAt || new Date().toISOString(),
              status: (o.status || 'pending').toLowerCase(),
              payment_status: (o.paymentStatus || o.payment_status || 'unpaid').toLowerCase(),
              payment_method:
                o.paymentMethod === 'COD' || o.paymentMethod === 'Tiền mặt' || o.payment_method === 'cod'
                  ? 'cod'
                  : o.paymentMethod === 'MoMo' || o.paymentMethod === 'Cổng Online' || o.paymentMethod === 'VietQR' || o.payment_method === 'momo'
                    ? 'momo'
                    : 'bank_transfer',
              total_amount: o.totalAmount || o.grandTotal || o.total_amount || 0,
              shipping_address: o.shippingAddress || o.shipping_address || 'Số 10 Đường Pickleball, Q. Cầu Giấy, Hà Nội',
              shipping_carrier: o.shippingCarrier || o.shipping_carrier || 'GHN Express',
              tracking_number: o.trackingNumber || o.tracking_number,
              customer_name: o.customerName || o.customer_name || currentUser?.name || 'Khách hàng',
              customer_phone: o.customerPhone || o.customer_phone || currentUser?.phone || '',
              items,
            })
          })
        }
      }
    } catch (err) {
      console.error('Failed to parse admin orders in client:', err)
    }

    // 3. Hợp nhất từ API backend (apiOrders)
    if (Array.isArray(apiOrders)) {
      apiOrders.forEach((ao: any) => {
        const code = ao.order_code || ao.code
        if (!code) return
        if (seenCodes.has(code)) {
          const existing = list.find((item) => item.order_code === code)
          if (existing) {
            existing.status = (ao.status || existing.status).toLowerCase()
            existing.payment_status = (ao.payment_status || existing.payment_status).toLowerCase()
            if (ao.tracking_code || ao.tracking_number) {
              existing.tracking_number = ao.tracking_code || ao.tracking_number
            }
          }
        } else {
          seenCodes.add(code)
          const isBooking =
            ao.order_type === 'booking' ||
            ao.type === 'booking' ||
            Boolean(ao.court_name && ao.court_name.length > 0) ||
            ao.items?.some((it: any) => it.item_type === 'booking' || it.item_name?.toLowerCase().includes('sân'))

          const items = (ao.items || []).map((it: any, idx: number) => {
            const qty = Math.max(1, Number(it.quantity || it.qty || 1))
            const price = Math.max(0, Number(it.price || it.unit_price || 0))
            const sub = it.subtotal != null && !isNaN(Number(it.subtotal))
              ? Number(it.subtotal)
              : price * qty
            return {
              id: it.id || idx + 1,
              item_type: it.item_type || (isBooking ? 'booking' : 'product'),
              item_name: it.item_name || it.name || 'Sản phẩm Pickleball',
              quantity: qty,
              price: price,
              subtotal: sub,
            }
          })

          list.push({
            id: ao.id || code,
            order_code: code,
            order_type: isBooking ? 'booking' : 'product',
            created_at: ao.created_at || ao.createdAt || new Date().toISOString(),
            status: (ao.status || 'pending').toLowerCase(),
            payment_status: (ao.payment_status || ao.paymentStatus || 'unpaid').toLowerCase(),
            payment_method: ao.payment_method || ao.paymentMethod || 'momo',
            total_amount: Number(ao.total_amount || ao.totalAmount || 0),
            shipping_address: ao.shipping_address || ao.shippingAddress || 'Số 10 Đường Pickleball, Q. Cầu Giấy, Hà Nội',
            shipping_carrier: ao.shipping_carrier || ao.shippingCarrier || 'GHN Express',
            tracking_number: ao.tracking_code || ao.tracking_number || ao.trackingNumber || ao.ghn_order_code,
            customer_name: ao.customer_name || ao.customerName || ao.shippingName || 'Khách hàng',
            customer_phone: ao.customer_phone || ao.customerPhone || ao.shippingPhone || '',
            court_name: ao.court_name,
            court_address: ao.court_address,
            play_time: ao.play_time,
            qr_checkin_code: ao.qr_checkin_code,
            items,
            return_reason: ao.return_reason || ao.returnReason,
            return_note: ao.return_note || ao.returnNote,
            return_bank_info: ao.return_bank_info || ao.returnBankInfo,
            return_requested_at: ao.return_requested_at || ao.returnRequestedAt,
          })
        }
      })
    }

    setOrders(list)
  }

  useEffect(() => {
    loadOrdersData()
    const handleStorageChange = () => {
      loadOrdersData()
    }
    window.addEventListener('storage', handleStorageChange)
    return () => window.removeEventListener('storage', handleStorageChange)
  }, [apiOrders, user?.id, user?.email])

  const filteredOrders = orders.filter((order) => {
    const isBooking = isBookingOrder(order)
    if (activeTab === 'booking') return isBooking && !isCancelledStatus(order.status)
    if (activeTab === 'cancelled_booking') return isBooking && isCancelledStatus(order.status)
    if (isBooking) return false

    if (activeTab === 'unpaid') return isUnpaidOrder(order)
    if (activeTab === 'pending') return isPendingPackageOrder(order)
    if (activeTab === 'shipped') return isShippedStatus(order.status) && !isCancelledStatus(order.status) && !isReturnedStatus(order.status)
    if (activeTab === 'completed') return isCompletedStatus(order.status) && !isCancelledStatus(order.status) && !isReturnedStatus(order.status)
    if (activeTab === 'returned') return isReturnedStatus(order.status)
    if (activeTab === 'cancelled') return isCancelledStatus(order.status) && !isReturnedStatus(order.status)
    return true
  })

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE))
  const paginatedOrders = filteredOrders.slice(
    (currentPage - 1) * ORDERS_PER_PAGE,
    currentPage * ORDERS_PER_PAGE
  )

  const getPageNumbers = () => {
    const pages: (number | string)[] = []
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else {
      if (currentPage <= 4) {
        pages.push(1, 2, 3, 4, 5, '...', totalPages)
      } else if (currentPage >= totalPages - 3) {
        pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages)
      } else {
        pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages)
      }
    }
    return pages
  }

  const openEditModal = (order: any) => {
    setEditingOrder(order)
    setEditAddress(order.shipping_address || 'Số 10 Đường Pickleball, Q. Cầu Giấy, Hà Nội')
    setEditName(order.customer_name || user?.name || 'Khách hàng')
    setEditPhone(order.customer_phone || user?.phone || '')
    setEditNote(order.note || '')
  }

  const handleOpenClientTracking = (order: any) => {
    const key = order.tracking_number || order.order_code
    let info = shippingService.getShippingInfo(key)
    if (!info) {
      const itemsText = order.items?.map((i: any) => `${i.quantity}x ${i.item_name}`).join(', ') || 'Thiết bị Pickleball'
      info = shippingService.createShippingOrder({
        orderCode: order.order_code,
        carrier: order.shipping_carrier || 'GHN',
        receiverName: order.customer_name || user?.name || 'Khách hàng',
        receiverAddress: order.shipping_address || 'Số 25 Phố Lý Thường Kiệt, Q. Hoàn Kiếm, Hà Nội',
        receiverPhone: order.customer_phone || user?.phone || '',
        itemsSummary: itemsText,
      })
      if (order.status === 'completed') {
        info = shippingService.setTrackingStage(info.trackingNumber, 5)
      } else if (order.status === 'shipped') {
        info = shippingService.setTrackingStage(info.trackingNumber, 4)
      }
    }
    setClientTrackingInfo(info)
  }

  const handleSaveAddress = () => {
    if (!editingOrder) return
    if (!editAddress.trim() || !editName.trim() || !editPhone.trim()) {
      toast.error('Vui lòng điền đầy đủ tên, số điện thoại và địa chỉ giao hàng')
      return
    }

    setOrders((prev) =>
      prev.map((o) =>
        o.id === editingOrder.id
          ? {
            ...o,
            shipping_address: editAddress,
            customer_name: editName,
            customer_phone: editPhone,
            note: editNote,
          }
          : o
      )
    )

    notificationService.sendAddressUpdatedNotice({
      orderCode: editingOrder.order_code,
      customerName: editName,
      customerPhone: editPhone,
      shippingAddress: editAddress,
      totalAmount: editingOrder.total_amount,
    })

    setEditingOrder(null)
  }

  const handleOpenReviewModal = (order: any) => {
    setReviewingOrder(order)
    setOrderRating(5)
    setOrderHoverRating(0)
    setOrderComment('')
    setOrderImages([])
  }

  const handleOrderImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    if (orderImages.length + files.length > 3) {
      toast.error('Bạn chỉ có thể đính kèm tối đa 3 ảnh')
      return
    }

    const selectedFiles = Array.from(files)
    if (orderFileInputRef.current) {
      orderFileInputRef.current.value = ''
    }

    try {
      const compressedList = await Promise.all(
        selectedFiles.map((file) => compressReviewImageToBase64(file, 800, 40 * 1024))
      )
      setOrderImages((prev) => [...prev, ...compressedList].slice(0, 3))
    } catch {
      toast.error('Không thể xử lý hình ảnh đính kèm. Vui lòng chọn ảnh JPEG/PNG hợp lệ.')
    }
  }

  const handleRemoveOrderImage = (indexToRemove: number) => {
    setOrderImages(orderImages.filter((_, idx) => idx !== indexToRemove))
  }

  const handleSubmitOrderReview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!orderComment.trim()) {
      toast.error('Vui lòng nhập nhận xét đánh giá sản phẩm')
      return
    }

    if (reviewingOrder) {
      try {
        for (const item of reviewingOrder.items || []) {
          if (item.item_type !== 'booking') {
            const targetProductId = Number(item.product_id || item.id || 1)
            await shopService.addReview(targetProductId, {
              productId: targetProductId,
              userName: reviewingOrder.customer_name || 'Khách hàng DemoPick',
              rating: orderRating,
              comment: orderComment.trim(),
              variantPurchased: item.item_name,
              isVerifiedPurchase: true,
              images: orderImages.length > 0 ? orderImages : undefined,
            })
          }
        }

        const updatedReviewed = { ...reviewedOrders, [reviewingOrder.order_code]: true }
        setReviewedOrders(updatedReviewed)
        safeSetLocalStorage('demopick_reviewed_orders', JSON.stringify(updatedReviewed))

        toast.success(`Đã gửi đánh giá kèm hình ảnh cho đơn hàng #${reviewingOrder.order_code}!`)
        setReviewingOrder(null)
      } catch (err: any) {
        toast.error(err?.response?.data?.message || 'Gửi đánh giá thất bại. Vui lòng thử lại.')
      }
    }
  }

  const handleSubmitReturnOrder = async () => {
    if (!returningOrder) return
    if (!returnNote.trim()) {
      toast.error('Vui lòng nhập mô tả chi tiết lý do muốn trả hàng')
      return
    }

    setIsSubmittingReturn(true)
    try {
      const orderCode = returningOrder.order_code
      const bankInfoStr = returnBankName.trim() && returnAccountNumber.trim()
        ? `${returnBankName.trim()} - STK: ${returnAccountNumber.trim()} (${returnAccountHolder.trim() || 'Chủ TK'})`
        : 'Theo phương thức thanh toán ban đầu'

      // 1. Cập nhật state local
      setOrders((prev) =>
        prev.map((o) =>
          o.order_code === orderCode
            ? {
                ...o,
                status: 'returned',
                return_reason: returnReason,
                return_note: returnNote.trim(),
                return_bank_info: bankInfoStr,
                return_requested_at: new Date().toISOString(),
              }
            : o
        )
      )

      // 2. Cập nhật localStorage client
      try {
        const savedClient = localStorage.getItem('demopick_orders_client') || localStorage.getItem('demopick_client_orders')
        if (savedClient) {
          const list = JSON.parse(savedClient)
          const updated = list.map((o: any) =>
            (o.order_code || o.code) === orderCode
              ? {
                  ...o,
                  status: 'returned',
                  return_reason: returnReason,
                  return_note: returnNote.trim(),
                  return_bank_info: bankInfoStr,
                  return_requested_at: new Date().toISOString(),
                }
              : o
          )
          safeSetLocalStorage('demopick_orders_client', JSON.stringify(updated))
          safeSetLocalStorage('demopick_client_orders', JSON.stringify(updated))
        }
      } catch {}

      // 3. Đồng bộ sang demopick_orders_admin để Admin thấy ngay lập tức ở tab Hoàn hàng (RETURNED)
      try {
        const savedAdmin = localStorage.getItem('demopick_orders_admin')
        if (savedAdmin) {
          const adminList = JSON.parse(savedAdmin)
          const updatedAdmin = adminList.map((o: any) =>
            (o.code || o.orderCode || o.order_code) === orderCode
              ? {
                  ...o,
                  status: 'RETURNED',
                  editNote: `[YÊU CẦU HOÀN HÀNG] Lý do: ${returnReason} | Ghi chú: ${returnNote.trim()} | Hoàn tiền về: ${bankInfoStr}`,
                  returnReason: returnReason,
                  returnNote: returnNote.trim(),
                  returnBankInfo: bankInfoStr,
                }
              : o
          )
          safeSetLocalStorage('demopick_orders_admin', JSON.stringify(updatedAdmin))
          window.dispatchEvent(new Event('storage'))
        }
      } catch {}

      toast.success(`Đã gửi yêu cầu trả hàng cho đơn #${orderCode}! Đơn hàng đã chuyển sang tab 'Trả hàng / Hoàn hàng'.`, {
        duration: 5000,
      })
      setReturningOrder(null)
      setActiveTab('returned')
      setCurrentPage(1)
    } catch (err: any) {
      toast.error(err.message || 'Có lỗi xảy ra khi gửi yêu cầu trả hàng.')
    } finally {
      setIsSubmittingReturn(false)
    }
  }

  const handleReorder = async (order: any) => {
    if (isBookingOrder(order)) {
      toast.error('Vé đặt sân đã hủy không thể đặt lại.')
      return
    }
    try {
      for (const item of order.items || []) {
        if (item.item_type !== 'booking') {
          await cartService.addToCart(item.id || 1, item.quantity || 1)
        }
      }
      toast.success(`Đã thêm lại các sản phẩm trong đơn #${order.order_code} vào giỏ hàng!`)
      navigate('/cart')
    } catch {
      navigate('/products')
    }
  }

  const getStatusBadge = (status: string, isBooking?: boolean, carrier?: string, order?: any) => {
    if (isBooking) {
      if (isCancelledStatus(status)) {
        return (
          <Badge variant="destructive" className="font-bold gap-1 px-3 py-1 shadow-xs">
            <Ban className="w-3.5 h-3.5" /> Vé Sân Đã Hủy
          </Badge>
        )
      }
      return (
        <Badge className="bg-emerald-600 font-bold text-white gap-1 px-3 py-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> Đã Xác Nhận Lịch Sân
        </Badge>
      )
    }

    if (order && isUnpaidOrder(order)) {
      return (
        <Badge className="bg-pink-600 hover:bg-pink-700 font-bold text-white gap-1 px-3 py-1 shadow-xs animate-pulse">
          <CreditCard className="w-3.5 h-3.5" /> Chờ Thanh Toán (MoMo)
        </Badge>
      )
    }

    if (isReturnedStatus(status)) {
      return (
        <Badge className="bg-purple-600 font-bold text-white gap-1 px-3 py-1 shadow-xs">
          <RotateCcw className="w-3.5 h-3.5" /> Yêu Cầu Trả Hàng / Hoàn Tiền
        </Badge>
      )
    }

    if (isCompletedStatus(status)) {
      return (
        <Badge className="bg-emerald-600 font-bold text-white gap-1 px-3 py-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> Đã Giao Thành Công
        </Badge>
      )
    }

    if (isShippedStatus(status)) {
      return (
        <Badge className="bg-blue-600 text-white font-bold gap-1.5 px-3 py-1">
          <Truck className="w-3.5 h-3.5" /> Đang Giao ({carrier || 'GHN'} Express)
        </Badge>
      )
    }

    if (isCancelledStatus(status)) {
      const s = (status || '').toLowerCase()
      if (s === 'refund_pending' || s.includes('chờ_hoàn_tiền') || s.includes('chờ hoàn tiền')) {
        return (
          <Badge className="bg-amber-500 font-bold text-white gap-1 px-3 py-1 shadow-xs animate-pulse">
            <Clock className="w-3.5 h-3.5" /> Chờ Hoàn Tiền (Admin Đang Xử Lý)
          </Badge>
        )
      }
      if (s === 'refunded' || s.includes('đã_hoàn_tiền') || s.includes('đã hoàn tiền')) {
        return (
          <Badge className="bg-blue-600 font-bold text-white gap-1 px-3 py-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Đã Hoàn Tiền
          </Badge>
        )
      }
      return <Badge variant="destructive" className="font-bold">Đã Hủy</Badge>
    }

    const s = (status || '').toLowerCase()
    if (s === 'confirmed' || s === 'paid' || s.includes('đã_thanh_toán') || s.includes('đã thanh toán')) {
      return (
        <Badge className="bg-emerald-500 font-bold text-white gap-1 px-3 py-1">
          <CheckCircle2 className="w-3.5 h-3.5" /> Đã Thanh Toán & Đang Đóng Gói
        </Badge>
      )
    }

    return (
      <Badge variant="outline" className="text-amber-700 bg-amber-50 border-amber-300 font-bold gap-1 px-3 py-1">
        <Clock className="w-3.5 h-3.5" /> Chờ Duyệt & Đóng Gói
      </Badge>
    )
  }

  if (isLoading) {
    return (
      <div className="container mx-auto py-12 px-4 max-w-4xl">
        <div className="h-64 bg-slate-100 rounded-2xl animate-pulse" />
      </div>
    )
  }

  const unpaidCount = orders.filter((o) => !isBookingOrder(o) && isUnpaidOrder(o)).length
  const pendingCount = orders.filter((o) => !isBookingOrder(o) && isPendingPackageOrder(o)).length
  const shippedCount = orders.filter((o) => !isBookingOrder(o) && isShippedStatus(o.status) && !isCancelledStatus(o.status) && !isReturnedStatus(o.status)).length
  const completedCount = orders.filter((o) => !isBookingOrder(o) && isCompletedStatus(o.status) && !isCancelledStatus(o.status) && !isReturnedStatus(o.status)).length
  const returnedCount = orders.filter((o) => !isBookingOrder(o) && isReturnedStatus(o.status)).length
  const cancelledCount = orders.filter((o) => !isBookingOrder(o) && isCancelledStatus(o.status) && !isReturnedStatus(o.status)).length
  const bookingCount = orders.filter((o) => isBookingOrder(o) && !isCancelledStatus(o.status)).length
  const cancelledBookingCount = orders.filter((o) => isBookingOrder(o) && isCancelledStatus(o.status)).length

  return (
    <div className="container mx-auto py-8 px-4 sm:px-6 max-w-4xl font-sans">
      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 mb-6 flex items-center gap-3">
        <Package className="h-7 w-7 text-[#27c372]" />
        <span>Lịch Sử Đơn Hàng & Hành Trình Giao Hàng</span>
      </h1>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 mb-6 bg-white dark:bg-card p-2 rounded-2xl border border-slate-200 dark:border-border shadow-sm">
        {[
          { id: 'pending', label: 'Chờ đóng gói', count: pendingCount },
          { id: 'unpaid', label: 'Chờ thanh toán', count: unpaidCount },
          { id: 'shipped', label: 'Đang giao hàng', count: shippedCount },
          { id: 'completed', label: 'Đã nhận hàng', count: completedCount },
          { id: 'returned', label: 'Trả hàng / Hoàn hàng', count: returnedCount },
          { id: 'cancelled', label: 'Đã hủy', count: cancelledCount },
          { id: 'booking', label: 'Vé đặt sân', count: bookingCount },
          { id: 'cancelled_booking', label: 'Vé đã hủy', count: cancelledBookingCount },
        ].map((tabItem) => (
          <button
            key={tabItem.id}
            onClick={() => handleTabChange(tabItem.id as any)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors duration-150 cursor-pointer border ${activeTab === tabItem.id
                ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm shadow-emerald-600/20'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border-transparent'
              }`}
          >
            {tabItem.label} ({tabItem.count})
          </button>
        ))}
      </div>

      {/* Unpaid orders notice banner */}
      {activeTab === 'unpaid' && unpaidCount > 0 && (
        <div className="mb-6 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3 text-amber-900 dark:text-amber-200 shadow-sm animate-in fade-in duration-300">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0" />
            <div className="text-xs">
              <span className="font-bold">Bạn có {unpaidCount} đơn hàng chưa hoàn tất thanh toán MoMo.</span>
              <p className="text-amber-700 dark:text-amber-300 mt-0.5">
                Bạn có thể bấm &quot;Thanh toán MoMo ngay&quot; trên từng đơn để thanh toán qua cổng giả lập, hoặc hủy đơn nếu không còn nhu cầu mua.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={handleCancelAllUnpaidOrders}
            className="text-xs font-bold text-rose-600 border-rose-300 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/30 rounded-xl cursor-pointer"
          >
            Hủy tất cả đơn chưa thanh toán
          </Button>
        </div>
      )}

      {filteredOrders.length === 0 ? (
        <div className="container mx-auto py-16 px-4 text-center max-w-md bg-white dark:bg-card rounded-3xl border border-slate-200 dark:border-border p-8 shadow-sm">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 mx-auto mb-4">
            <Package className="h-10 w-10" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Không Tìm Thấy Đơn Hàng Nào</h2>
          <p className="text-slate-500 dark:text-slate-400 mt-2 text-xs font-normal">
            {activeTab === 'completed'
              ? 'Chưa có đơn hàng sản phẩm nào hoàn thành giao tận nơi.'
              : activeTab === 'unpaid'
                ? 'Không có đơn hàng nào đang chờ thanh toán.'
                : activeTab === 'returned'
                  ? 'Bạn chưa có đơn hàng nào đang yêu cầu trả hàng hoặc hoàn tiền.'
                  : activeTab === 'cancelled'
                    ? 'Bạn không có đơn hàng nào đã hủy hoặc hoàn tiền.'
                    : activeTab === 'booking'
                      ? 'Bạn chưa có vé đặt sân Pickleball nào.'
                      : activeTab === 'cancelled_booking'
                        ? 'Bạn không có vé đặt sân nào đã hủy.'
                        : 'Bạn chưa có đơn hàng nào ở mục này.'}
          </p>
          <Button
            onClick={() => {
              if (activeTab === 'cancelled_booking') {
                handleTabChange('booking')
              } else if (activeTab === 'booking') {
                navigate('/booking')
              } else {
                navigate('/products')
              }
            }}
            className="mt-6 gap-2 bg-[#27c372] text-white font-bold rounded-xl text-xs cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>
              {activeTab === 'cancelled_booking'
                ? 'Xem vé đặt sân'
                : activeTab === 'booking'
                  ? 'Đặt sân Pickleball ngay'
                  : 'Khám phá Cửa hàng ngay'}
            </span>
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {paginatedOrders.map((order: any) => {
            const isBooking = isBookingOrder(order)
            const bookingCancelCheck = isBooking
              ? checkBookingCancellationLock(order)
              : { isLocked: false, canCancel: true, refundPercentage: 100, reason: '' }
            const isPending = isPendingStatus(order.status)
            const isShipped = isShippedStatus(order.status)
            const isCompleted = isCompletedStatus(order.status) && !isBooking
            const isReturned = isReturnedStatus(order.status) && !isBooking
            const isOrderPaid = isPaidStatus(order)

            return (
              <Card key={order.id} className="p-6 border-slate-200 dark:border-border space-y-4 shadow-sm hover:shadow-md transition-all rounded-3xl bg-white dark:bg-card">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-border pb-4">
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">Mã đơn hàng:</span>
                    <div className="font-mono font-bold text-slate-900 dark:text-slate-100 text-base">#{order.order_code}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    {getStatusBadge(order.status, isBooking, order.shipping_carrier, order)}
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {new Date(order.created_at).toLocaleString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>

                {/* Items List */}
                <div className="space-y-2">
                  {order.items?.map((item: any, idx: number) => (
                    <div key={item.id} className="flex justify-between items-center text-sm py-1.5 border-b border-slate-50 dark:border-border/50 last:border-0">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px] font-bold border-border">
                          {item.item_type === 'booking' ? 'Thuê Sân' : 'Thiết bị'}
                        </Badge>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {formatItemDisplayName(item, idx, order)}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 text-xs font-medium">x{item.quantity}</span>
                      </div>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(item.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* COURT BOOKING TICKET */}
                {isBooking ? (
                  <div className={`p-4 rounded-2xl border space-y-3 text-xs ${
                    isCancelledStatus(order.status)
                      ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/60 text-rose-950 dark:text-rose-200'
                      : 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200/90 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                  }`}>
                    <div className="flex items-center justify-between border-b border-emerald-200/80 dark:border-emerald-800 pb-2">
                      <div className="flex items-center gap-1.5 font-bold text-sm">
                        {isCancelledStatus(order.status) ? (
                          <Ban className="w-4 h-4 text-rose-600" />
                        ) : (
                          <MapPin className="w-4 h-4 text-[#27c372]" />
                        )}
                        <span className={isCancelledStatus(order.status) ? 'text-rose-900 dark:text-rose-300' : 'text-emerald-900 dark:text-emerald-300'}>
                          Thông tin vị trí & Lịch thi đấu tại sân
                        </span>
                      </div>
                      <Badge className={isCancelledStatus(order.status) ? 'bg-rose-600 text-white font-bold text-[10px]' : 'bg-emerald-600 text-white font-bold text-[10px]'}>
                        {isCancelledStatus(order.status) ? 'Vé đã hủy' : 'Xác nhận trực tiếp'}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className={isCancelledStatus(order.status) ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>Cụm sân thi đấu: </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">{order.court_address || 'Số 188 Nguyễn Văn Cừ, Q. Long Biên, Hà Nội'}</span>
                      </div>
                      <div>
                        <span className={isCancelledStatus(order.status) ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>Khung giờ đặt: </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">{getDisplayPlayTime(order)}</span>
                      </div>
                    </div>

                    {/* Visual Barcode & QR Check-in Box */}
                    {isCancelledStatus(order.status) ? (
                      <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-card p-3 rounded-xl border border-rose-200 dark:border-rose-900 shadow-inner">
                        <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                          <Ban className="h-5 w-5 text-rose-500 shrink-0" />
                          <div>
                            <div>Vé đặt sân đã hủy:</div>
                            <div className="text-[11px] text-slate-400 font-normal">Mã QR & mã vạch này không còn hiệu lực check-in tại sân</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="font-mono font-bold text-sm text-rose-500 bg-rose-50 dark:bg-rose-950/60 px-3 py-1 rounded-lg border border-rose-200 dark:border-rose-800 line-through">
                            {order.qr_checkin_code || 'PK-90218-VIP'}
                          </code>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenCheckinTicket(order)}
                            className="h-7 px-2.5 border-rose-200 text-rose-700 hover:bg-rose-50 rounded-lg text-xs font-semibold gap-1"
                          >
                            <Ticket className="w-3 h-3" />
                            <span>Xem vé</span>
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-card p-3.5 rounded-2xl border-2 border-emerald-500/30 dark:border-emerald-800 shadow-xs hover:border-emerald-500 transition-all">
                        {/* QR Thumbnail & Code Info */}
                        <div className="flex items-center gap-3">
                          <div
                            className="p-1 bg-white rounded-xl border border-emerald-200 dark:border-emerald-800 shadow-2xs shrink-0 cursor-pointer hover:scale-105 transition-transform"
                            onClick={() => handleOpenCheckinTicket(order)}
                            title="Bấm để phóng to vé check-in"
                          >
                            <img
                              src={`https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent('PICKLEBALL-CHECKIN:' + (order.qr_checkin_code || 'PK-90218-VIP'))}`}
                              alt="QR Check-in"
                              className="w-12 h-12 object-contain rounded-lg"
                            />
                          </div>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge className="bg-emerald-600 text-white font-extrabold text-[10px] px-2 py-0">
                                <Sparkles className="w-2.5 h-2.5 mr-0.5" /> VÉ CHECK-IN TỰ PHỤC VỤ
                              </Badge>
                              <span className="text-[10px] text-slate-400 font-mono">ZXing QR & Code-128</span>
                            </div>
                            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                              Mã vé: <code className="font-mono font-black text-sm text-[#27c372]">{order.qr_checkin_code || 'PK-90218-VIP'}</code>
                            </div>
                            <div className="text-[11px] text-slate-400 font-normal">
                              Quét QR tại máy tự động hoặc đưa mã vạch cho Lễ tân
                            </div>
                          </div>
                        </div>

                        {/* Barcode Strip & Action Button */}
                        <div className="flex items-center justify-between sm:justify-end gap-2.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-border">
                          <div className="bg-white p-1 rounded-xl border border-slate-200 shadow-2xs hidden md:block shrink-0">
                            <Barcode
                              value={order.qr_checkin_code || 'PK-90218-VIP'}
                              format="CODE128"
                              width={1.2}
                              height={26}
                              fontSize={10}
                              className="max-h-8"
                            />
                          </div>
                          <Button
                            size="sm"
                            onClick={() => handleOpenCheckinTicket(order)}
                            className="h-8.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs gap-1.5 shadow-sm whitespace-nowrap cursor-pointer shrink-0"
                          >
                            <Ticket className="w-3.5 h-3.5" />
                            <span>Mở Vé Check-in</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  /* PRODUCT ORDER: SHIPPING & RECEIVER DETAILS */
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-200/80 dark:border-border space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100 text-sm">
                        <Truck className="w-4 h-4 text-[#27c372]" /> Thông tin vận chuyển & Nhận hàng
                      </div>
                      <div className="flex items-center gap-2">
                        {(isShipped || isCompleted) && (
                          <Button
                            size="sm"
                            onClick={() => handleOpenClientTracking(order)}
                            className="h-7 px-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs gap-1 shadow-sm"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Tra Cứu Hành Trình</span>
                          </Button>
                        )}
                        {isPending && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditModal(order)}
                            className="rounded-xl font-bold text-[#27c372] border-[#27c372]/40 hover:bg-[#27c372]/10 h-7 gap-1 text-xs"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Sửa Địa Chỉ</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Người nhận: </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {order.customer_name || user?.name || 'Khách hàng'} {order.customer_phone ? `(${order.customer_phone})` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Bên Vận Chuyển: </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {order.shipping_carrier || 'GHN'} Express {order.tracking_number && `(#${order.tracking_number})`}
                        </span>
                      </div>
                    </div>

                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Địa chỉ nhận hàng: </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{order.shipping_address}</span>
                    </div>

                    {/* Shipping status banner */}
                    {isPending && (
                      <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-900 dark:text-amber-200 text-[11px] flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <strong>Đơn hàng đang chờ xử lý:</strong> Nhân viên kho đang chuẩn bị và đóng gói sản phẩm. Đơn vị vận chuyển sẽ tiếp nhận kiện hàng sớm.
                        </div>
                      </div>
                    )}

                    {isShipped && (
                      <div className="mt-2 p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-blue-900 dark:text-blue-200 text-[11px] flex items-start gap-2">
                        <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                        <div>
                          <strong>Đang vận chuyển:</strong> Đơn hàng #{order.order_code} đã được giao cho Shipper {order.shipping_carrier || 'GHN'}. Bấm nút <strong>"Tra Cứu Hành Trình"</strong> ở trên để theo dõi vị trí kiện hàng.
                        </div>
                      </div>
                    )}

                    {isCompleted && (
                      <div className="mt-2 p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-900 dark:text-emerald-200 text-[11px] flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div>
                          <strong>Đã nhận hàng thành công:</strong> Kiện hàng #{order.order_code} đã được giao đến tay bạn. Bạn có thể bấm <strong>"Đánh giá sản phẩm"</strong> hoặc yêu cầu <strong>"Trả hàng / Hoàn tiền"</strong> (nếu có lỗi) trong vòng 7 ngày!
                        </div>
                      </div>
                    )}

                    {isReturned && (
                      <div className="mt-2 p-3.5 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 rounded-2xl text-purple-900 dark:text-purple-200 text-xs space-y-1.5">
                        <div className="font-bold flex items-center gap-1.5 text-purple-800 dark:text-purple-300">
                          <RotateCcw className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                          <span>Thông tin yêu cầu Trả hàng & Hoàn tiền</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">Lý do hoàn hàng: </span>
                            <span className="font-semibold text-purple-700 dark:text-purple-300">{order.return_reason || 'Sản phẩm không phù hợp / Lỗi kỹ thuật'}</span>
                          </div>
                          {order.return_bank_info && (
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">TK nhận hoàn tiền: </span>
                              <span className="font-mono font-semibold">{order.return_bank_info}</span>
                            </div>
                          )}
                          {order.return_note && (
                            <div className="sm:col-span-2">
                              <span className="text-slate-500 dark:text-slate-400">Ghi chú của bạn: </span>
                              <span className="italic">{order.return_note}</span>
                            </div>
                          )}
                        </div>
                        <div className="text-[11px] text-purple-600 dark:text-purple-400 font-medium pt-1 border-t border-purple-200/60 dark:border-purple-800/60">
                          ℹ️ Hệ thống đã chuyển yêu cầu đến bộ phận kho vận DemoPick. Nhân viên sẽ liên hệ và hướng dẫn gửi hàng hoàn về kho trong 24 giờ làm việc.
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Footer Actions & Total */}
                <div className="flex flex-wrap justify-between items-center pt-2 border-t border-slate-100 dark:border-border gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Thanh toán:{' '}
                      <strong className="text-slate-800 dark:text-slate-200 font-bold">
                        {order.payment_method === 'cod' || order.payment_method === 'cash'
                          ? 'Thu tiền khi nhận (COD GHN)'
                          : order.payment_method === 'momo'
                            ? 'Cổng MoMo / VietQR Hosted'
                            : 'Cổng Trực Tuyến'}
                      </strong>
                    </span>

                    {isOrderPaid ? (
                      <Badge className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 text-[11px] font-bold py-0.5 px-2 rounded-lg ml-1">
                        ✓ Đã thanh toán trực tuyến
                      </Badge>
                    ) : (
                      isPending && (order.payment_method === 'momo' || order.payment_method === 'bank_transfer') && (
                        <Button
                          size="sm"
                          onClick={async () => {
                            try {
                              toast.info('Đang kết nối sang Cổng thanh toán bảo mật...')
                              const res = await orderService.createOrder({
                                shippingName: order.customer_name || user?.name || 'Khách hàng',
                                shippingPhone: order.customer_phone || user?.phone || '',
                                shippingAddress: order.shipping_address || 'Hà Nội',
                                paymentMethod: 'momo',
                                redirectUrl: `${window.location.origin}/payment/momo/callback`,
                                items: order.items?.map((it: any) => ({
                                  id: it.id,
                                  name: it.item_name,
                                  quantity: it.quantity,
                                  price: it.subtotal / (it.quantity || 1),
                                })) || [{ id: 1, name: 'Đơn hàng Pickleball', quantity: 1, price: order.total_amount }],
                              })
                              let targetPayUrl = res.payUrl || `/payment/momo/gateway?orderId=${order.order_code}&amount=${order.total_amount}`
                              if (targetPayUrl.includes('/payment/momo/gateway')) {
                                const qIdx = targetPayUrl.indexOf('?')
                                targetPayUrl = `/payment/momo/gateway${qIdx !== -1 ? targetPayUrl.substring(qIdx) : `?orderId=${order.order_code}&amount=${order.total_amount}`}`
                              }
                              if (targetPayUrl.startsWith('http://') || targetPayUrl.startsWith('https://')) {
                                window.location.href = targetPayUrl
                              } else {
                                navigate(targetPayUrl)
                              }
                            } catch {
                              toast.error('Không thể mở cổng thanh toán. Vui lòng thử lại sau.')
                            }
                          }}
                          className="h-7 px-2.5 text-xs bg-pink-600 hover:bg-pink-700 text-white font-bold rounded-xl gap-1 shadow-sm cursor-pointer ml-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Thanh toán ngay</span>
                        </Button>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-3 ml-auto">
                    {isCompleted && (
                      <div className="flex items-center gap-2">
                        {reviewedOrders[order.order_code] ? (
                          <Badge className="bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 text-xs font-bold gap-1 py-1.5 px-3 rounded-xl">
                            <Check className="w-3.5 h-3.5" /> Đã Đánh Giá 5★
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenReviewModal(order)}
                            className="h-8 text-xs font-bold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            <span>Đánh giá 5★</span>
                          </Button>
                        )}

                        {/* Yêu cầu Trả hàng / Hoàn tiền cho đơn đã giao thành công */}
                        {!isBooking && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenReturnModal(order)}
                            className="h-8 text-xs font-bold text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                            title="Yêu cầu Trả hàng / Hoàn tiền nếu sản phẩm bị lỗi hoặc giao sai"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                            <span>Trả hàng / Hoàn tiền</span>
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReorder(order)}
                          className="h-8 text-xs font-bold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-border hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                          <span>Mua lại</span>
                        </Button>
                      </div>
                    )}

                    {/* Return in progress notice */}
                    {isReturned && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-purple-50 dark:bg-purple-950/40 border border-purple-300 dark:border-purple-700/60 text-purple-800 dark:text-purple-300 px-3 py-1.5 rounded-xl text-xs font-semibold">
                          <Clock className="w-3.5 h-3.5 text-purple-600 animate-spin" />
                          <span>Đang chờ Admin/Thủ kho tiếp nhận & kiểm tra</span>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReorder(order)}
                          className="h-8 text-xs font-bold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-border hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                          <span>Mua lại đơn này</span>
                        </Button>
                      </div>
                    )}

                    {/* Cancellation Lock & Cancel Button */}
                    {order.status === 'refund_pending' && (
                      <div className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 px-3 py-1.5 rounded-xl text-xs font-semibold">
                        <Clock className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                        <span>Đang chờ Admin đối soát & hoàn tiền về tài khoản</span>
                      </div>
                    )}

                    {order.status === 'refunded' && (
                      <div className="flex items-center gap-1.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300 px-3 py-1.5 rounded-xl text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                        <span>Đã hoàn tiền thành công</span>
                      </div>
                    )}

                    {/* Reorder button ONLY for cancelled shop product orders (cancelled tickets cannot be reordered) */}
                    {isCancelledStatus(order.status) && !isBooking && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleReorder(order)}
                        className="h-8 text-xs font-bold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-border hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                        <span>Mua lại đơn này</span>
                      </Button>
                    )}

                    {/* Notice for cancelled court booking tickets */}
                    {isCancelledStatus(order.status) && isBooking && (
                      <span className="text-xs text-rose-500 dark:text-rose-400 font-semibold italic flex items-center gap-1">
                        <Ban className="w-3.5 h-3.5 shrink-0" />
                        <span>Vé đã hủy — Không thể đặt lại vé</span>
                      </span>
                    )}

                    {/* MoMo payment button for unpaid orders */}
                    {isUnpaidOrder(order) && (
                      <Button
                        size="sm"
                        onClick={() => navigate(`/payment/momo/gateway?orderId=${order.order_code}&amount=${order.total_amount}`)}
                        className="h-8 text-xs font-bold bg-[#ae2070] hover:bg-[#92185c] text-white gap-1.5 rounded-xl shadow-sm cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Thanh toán MoMo ngay</span>
                      </Button>
                    )}

                    {!isCompleted && !isCancelledStatus(order.status) && (
                      isOrderLockedForCancel(order.status) ? (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="inline-block">
                                <Button
                                  disabled
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs font-bold opacity-60 cursor-not-allowed border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20 text-rose-400 gap-1.5 rounded-xl"
                                >
                                  <Lock className="w-3.5 h-3.5 text-rose-400" />
                                  <span>Hủy Đơn</span>
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="bg-slate-900 text-white text-xs font-semibold max-w-xs p-2">
                              🔒 Đơn hàng đã bàn giao cho GHN Express vận chuyển, không thể hủy để bảo vệ quy trình đóng gói.
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : isBooking && bookingCancelCheck.isLocked ? (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="inline-block">
                                <Button
                                  disabled
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs font-bold opacity-70 cursor-not-allowed border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 text-rose-500 gap-1.5 rounded-xl"
                                >
                                  <Lock className="w-3.5 h-3.5 text-rose-500" />
                                  <span>Quá Hạn Hủy Vé</span>
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="bg-slate-900 text-white text-xs font-semibold max-w-xs p-2.5">
                              {bookingCancelCheck.reason}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleCancelOrder(order.order_code)}
                          className="h-8 text-xs font-bold text-rose-600 dark:text-rose-400 border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span>{isBooking ? 'Hủy Vé Sân' : 'Hủy Đơn'}</span>
                        </Button>
                      )
                    )}

                    {isBooking && !isCancelledStatus(order.status) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenCheckinTicket(order)}
                        className="h-8 text-xs font-bold text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                      >
                        <Ticket className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Vé Check-in</span>
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedReceiptOrder(order)
                        setIsReceiptModalOpen(true)
                      }}
                      className="h-8 text-xs font-bold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-border hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:border-emerald-800 gap-1.5 rounded-xl shadow-sm cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Xem Biên Nhận</span>
                    </Button>

                    <div className="text-right">
                      <span className="text-xs text-slate-400 mr-1.5">Tổng tiền:</span>
                      <span className="text-base font-black text-[#27c372]">
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(order.total_amount)}
                      </span>
                    </div>
                  </div>
                </div>
              </Card>
            )
          })}

          {/* Pagination Controls (5 items per page) */}
          {filteredOrders.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 pb-4 border-t border-slate-200 dark:border-border mt-6">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Hiển thị <span className="font-bold text-slate-800 dark:text-slate-200">{(currentPage - 1) * ORDERS_PER_PAGE + 1}</span> - <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * ORDERS_PER_PAGE, filteredOrders.length)}</span> trên tổng số <span className="font-bold text-[#27c372]">{filteredOrders.length}</span> đơn hàng (Tối đa 5 đơn/trang)
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => {
                    setCurrentPage((p) => Math.max(1, p - 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  className="h-8 px-2.5 rounded-xl text-xs font-bold gap-1 border-slate-200 dark:border-border hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Trước</span>
                </Button>

                {getPageNumbers().map((pageItem, idx) => {
                  if (pageItem === '...') {
                    return (
                      <span key={`dots-${idx}`} className="px-1 text-slate-400 text-xs font-bold select-none">
                        ...
                      </span>
                    )
                  }
                  const page = Number(pageItem)
                  return (
                    <button
                      key={page}
                      onClick={() => {
                        setCurrentPage(page)
                        window.scrollTo({ top: 0, behavior: 'smooth' })
                      }}
                      className={`h-8 w-8 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                        currentPage === page
                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                          : 'border-slate-200 dark:border-border text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {page}
                    </button>
                  )
                })}

                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => {
                    setCurrentPage((p) => Math.min(totalPages, p + 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  className="h-8 px-2.5 rounded-xl text-xs font-bold gap-1 border-slate-200 dark:border-border hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <span>Sau</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CLIENT LIVE TRACKING TIMELINE MODAL */}
      <Dialog open={!!clientTrackingInfo} onOpenChange={() => setClientTrackingInfo(null)}>
        <DialogContent className="sm:max-w-lg bg-white dark:bg-card rounded-3xl p-6 font-sans shadow-2xl border border-slate-200 dark:border-border max-h-[90vh] overflow-y-auto text-card-foreground">
          {clientTrackingInfo && (
            <div className="space-y-4">
              <DialogHeader className="space-y-1">
                <div className="flex items-center justify-between">
                  <Badge className="bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold px-3 py-1">
                    {clientTrackingInfo.carrier} Express
                  </Badge>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono font-bold">
                    #{clientTrackingInfo.trackingNumber}
                  </span>
                </div>
                <DialogTitle className="text-lg font-black text-slate-900 dark:text-slate-100">
                  Theo Dõi Hành Trình Đơn Hàng
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
                  Đơn hàng #{clientTrackingInfo.orderCode} • Người nhận: {clientTrackingInfo.receiverName}
                </DialogDescription>
              </DialogHeader>

              {/* Shipper Contact Card */}
              <div className="p-3.5 bg-gradient-to-r from-slate-900 to-slate-800 dark:from-slate-950 dark:to-slate-900 text-white rounded-2xl space-y-2 shadow-md border border-slate-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center font-bold text-slate-900 text-sm">
                      {clientTrackingInfo.shipperName.charAt(0)}
                    </div>
                    <div>
                      <div className="font-bold text-sm">{clientTrackingInfo.shipperName}</div>
                      <div className="text-[11px] text-slate-300">Shipper phụ trách giao đơn</div>
                    </div>
                  </div>
                  <a
                    href={`tel:${clientTrackingInfo.shipperPhone}`}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Gọi Tài Xế</span>
                  </a>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-700/80 text-[11px] text-slate-300">
                  <div>SĐT: <b className="text-white">{clientTrackingInfo.shipperPhone}</b></div>
                  <div>Biển số: <b className="text-white">{clientTrackingInfo.shipperPlate}</b></div>
                </div>
              </div>

              {/* Timeline List */}
              <div className="space-y-3 pt-2">
                <Label className="font-bold text-slate-800 dark:text-slate-200 text-xs">Chi tiết tiến trình bưu phẩm:</Label>
                <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-700">
                  {clientTrackingInfo.timeline.map((event, idx) => {
                    const isLatest = idx === 0
                    return (
                      <div key={idx} className="relative space-y-1">
                        <div
                          className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center ${isLatest
                              ? 'bg-emerald-600 border-white dark:border-card ring-4 ring-emerald-100 dark:ring-emerald-950'
                              : 'bg-slate-300 dark:bg-slate-600 border-white dark:border-card'
                            }`}
                        >
                          {isLatest && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className={`text-xs font-bold ${isLatest ? 'text-emerald-700 dark:text-emerald-400 font-black' : 'text-slate-800 dark:text-slate-200'}`}>
                            {event.title}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">{event.time}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">{event.description}</p>
                        <div className="text-[10px] text-slate-400 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{event.location}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <DialogFooter className="pt-3 border-t border-border">
                <Button
                  variant="outline"
                  onClick={() => setClientTrackingInfo(null)}
                  className="w-full rounded-xl font-bold border-slate-300 dark:border-border text-xs"
                >
                  Đóng
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Address Modal */}
      <Dialog open={!!editingOrder} onOpenChange={() => setEditingOrder(null)}>
        <DialogContent className="max-w-md sm:rounded-3xl p-6 bg-white dark:bg-card border border-slate-200 dark:border-border shadow-2xl text-card-foreground">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-[#27c372]" />
              <span>Sửa Thông Tin Giao Hàng Đơn #{editingOrder?.order_code}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              Cập nhật tên, SĐT hoặc địa chỉ người nhận trước khi hệ thống duyệt chuyển đơn đi.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="space-y-1.5">
              <Label className="font-bold text-slate-700 dark:text-slate-300 text-xs">Họ và tên người nhận</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Nhập tên người nhận..."
                className="h-10 text-xs font-medium rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="font-bold text-slate-700 dark:text-slate-300 text-xs">Số điện thoại liên hệ</Label>
              <Input
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="Nhập số điện thoại..."
                className="h-10 text-xs font-medium rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="font-bold text-slate-700 dark:text-slate-300 text-xs">Địa chỉ nhận hàng đầy đủ</Label>
              <Input
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                placeholder="Số nhà, tên đường, phường/xã, quận/huyện..."
                className="h-10 text-xs font-medium rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="font-bold text-slate-700 dark:text-slate-300 text-xs">Ghi chú cho tài xế giao hàng</Label>
              <Input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Giao giờ hành chính, gọi trước 5 phút..."
                className="h-10 text-xs font-medium rounded-xl"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setEditingOrder(null)} className="rounded-xl font-bold text-xs border-border">
              Hủy bỏ
            </Button>
            <Button onClick={handleSaveAddress} className="bg-[#27c372] hover:bg-[#22c55e] text-white font-bold rounded-xl text-xs">
              Lưu Địa Chỉ Mới
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Review Modal Dialog for Completed Orders */}
      <Dialog open={!!reviewingOrder} onOpenChange={() => setReviewingOrder(null)}>
        <DialogContent className="max-w-md sm:rounded-3xl p-6 bg-white dark:bg-card border border-slate-200 dark:border-border shadow-2xl text-card-foreground">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
              <span>Đánh Giá Đơn Hàng #{reviewingOrder?.order_code}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              Chia sẻ cảm nhận về thiết bị sau khi nhận hàng để giúp cộng đồng người chơi
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitOrderReview} className="space-y-4 py-2 text-xs">
            <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200/80 dark:border-border space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">Sản phẩm đánh giá:</div>
              {reviewingOrder?.items?.map((item: any, idx: number) => (
                <div key={item.id} className="font-bold text-slate-900 dark:text-slate-100 text-xs flex justify-between">
                  <span>{formatItemDisplayName(item, idx, reviewingOrder)}</span>
                  <span className="text-slate-500 dark:text-slate-400 font-medium">x{item.quantity}</span>
                </div>
              ))}
            </div>

            {/* Interactive Stars */}
            <div className="space-y-1">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">Chất lượng sản phẩm:</Label>
              <div className="flex items-center gap-1 text-amber-400 cursor-pointer pt-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    type="button"
                    key={star}
                    onMouseEnter={() => setOrderHoverRating(star)}
                    onMouseLeave={() => setOrderHoverRating(0)}
                    onClick={() => setOrderRating(star)}
                    className="p-1 hover:scale-110 transition-transform"
                  >
                    <Star
                      className={`w-6 h-6 ${(orderHoverRating || orderRating) >= star
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300 dark:text-slate-600'
                        }`}
                    />
                  </button>
                ))}
                <span className="text-xs text-slate-600 dark:text-slate-400 font-bold ml-2">
                  {orderRating === 5
                    ? '⭐ Rất Hài Lòng (5/5)'
                    : orderRating === 4
                      ? '⭐ Tốt (4/5)'
                      : orderRating === 3
                        ? '⭐ Bình Thường (3/5)'
                        : '⭐ Chưa Hài Lòng'}
                </span>
              </div>
            </div>

            {/* Comment */}
            <div className="space-y-1">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">Nhận xét chi tiết:</Label>
              <Textarea
                placeholder="Cảm giác cầm nắm, bề mặt vợt, độ nảy bóng, thời gian giao hàng..."
                value={orderComment}
                onChange={(e) => setOrderComment(e.target.value)}
                rows={3}
                className="text-xs rounded-xl font-medium"
                required
              />
            </div>

            {/* Real photo attachments */}
            <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-border">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Hình ảnh mở hộp / thực tế (Tối đa 3 ảnh):</span>
                </Label>
                <span className="text-[11px] text-slate-400">{orderImages.length}/3 ảnh</span>
              </div>

              <input
                type="file"
                ref={orderFileInputRef}
                onChange={handleOrderImageUpload}
                accept="image/*"
                multiple
                className="hidden"
              />

              <div className="flex flex-wrap items-center gap-2.5">
                {orderImages.map((imgSrc, idx) => (
                  <div key={idx} className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-border group">
                    <img src={imgSrc} alt={`Order upload ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleRemoveOrderImage(idx)}
                      className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full p-0.5 hover:bg-red-600 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                {orderImages.length < 3 && (
                  <button
                    type="button"
                    onClick={() => orderFileInputRef.current?.click()}
                    className="w-14 h-14 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 bg-slate-50 dark:bg-slate-900 hover:bg-emerald-50/50 flex flex-col items-center justify-center text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-all text-[9px] font-bold gap-0.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Thêm ảnh</span>
                  </button>
                )}
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100 dark:border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setReviewingOrder(null)} className="rounded-xl text-xs font-bold border-border">
                Hủy Bỏ
              </Button>
              <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs">
                Gửi Đánh Giá Ngay
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* RETURN & REFUND MODAL */}
      <Dialog open={!!returningOrder} onOpenChange={(open) => !open && setReturningOrder(null)}>
        <DialogContent className="max-w-lg sm:rounded-3xl p-6 bg-white dark:bg-card border border-slate-200 dark:border-border shadow-2xl text-card-foreground">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-purple-600" />
              <span>Yêu Cầu Trả Hàng & Hoàn Tiền #{returningOrder?.order_code}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              Hỗ trợ trả hàng trong vòng 7 ngày kể từ khi nhận. Vui lòng cung cấp lý do và thông tin nhận hoàn tiền.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="space-y-1.5">
              <Label className="font-bold text-slate-700 dark:text-slate-300 text-xs">
                1. Lý do muốn trả hàng <span className="text-rose-500">*</span>
              </Label>
              <select
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-card text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
              >
                <option value="Sản phẩm bị lỗi kỹ thuật, hỏng hóc hoặc móp méo">Sản phẩm bị lỗi kỹ thuật, hỏng hóc hoặc móp méo</option>
                <option value="Giao sai mẫu mã, phân loại hoặc kích thước">Giao sai mẫu mã, phân loại hoặc kích thước</option>
                <option value="Sản phẩm thực tế khác xa mô tả / thiếu phụ kiện kèm theo">Sản phẩm thực tế khác xa mô tả / thiếu phụ kiện kèm theo</option>
                <option value="Hàng bị bể vỡ do quá trình vận chuyển">Hàng bị bể vỡ do quá trình vận chuyển</option>
                <option value="Đổi ý, không còn nhu cầu sử dụng (hàng nguyên seal)">Đổi ý, không còn nhu cầu sử dụng (hàng nguyên seal)</option>
                <option value="Khác (vui lòng ghi chú chi tiết)">Khác (vui lòng ghi chú chi tiết)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="font-bold text-slate-700 dark:text-slate-300 text-xs">
                2. Mô tả chi tiết lý do & tình trạng hàng <span className="text-rose-500">*</span>
              </Label>
              <Textarea
                rows={3}
                value={returnNote}
                onChange={(e) => setReturnNote(e.target.value)}
                placeholder="Mô tả chi tiết tình trạng sản phẩm hoặc vấn đề bạn gặp phải..."
                className="text-xs rounded-xl focus-visible:ring-purple-500"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-purple-50/60 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/60 space-y-3">
              <div className="font-bold text-purple-900 dark:text-purple-200 flex items-center justify-between">
                <span>3. Thông tin nhận tiền hoàn</span>
                <span className="font-black text-purple-700 dark:text-purple-300 text-sm">
                  {returningOrder?.total_amount ? Number(returningOrder.total_amount).toLocaleString('vi-VN') + ' đ' : ''}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-[11px] text-slate-600 dark:text-slate-400">Tên Ngân hàng / Ví</Label>
                  <Input
                    placeholder="VD: Vietcombank, MB Bank, MoMo..."
                    value={returnBankName}
                    onChange={(e) => setReturnBankName(e.target.value)}
                    className="h-9 text-xs rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-slate-600 dark:text-slate-400">Số tài khoản / SĐT Ví</Label>
                  <Input
                    placeholder="VD: 1029384855"
                    value={returnAccountNumber}
                    onChange={(e) => setReturnAccountNumber(e.target.value)}
                    className="h-9 text-xs rounded-lg font-mono font-bold"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] text-slate-600 dark:text-slate-400">Tên chủ tài khoản (viết hoa không dấu)</Label>
                  <Input
                    placeholder="VD: NGUYEN VAN A"
                    value={returnAccountHolder}
                    onChange={(e) => setReturnAccountHolder(e.target.value)}
                    className="h-9 text-xs rounded-lg uppercase"
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100 dark:border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReturningOrder(null)}
              disabled={isSubmittingReturn}
              className="rounded-xl text-xs font-bold border-border"
            >
              Hủy Bỏ
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSubmitReturnOrder}
              disabled={isSubmittingReturn}
              className="bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl text-xs gap-1.5 shadow-sm"
            >
              {isSubmittingReturn ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>Xác Nhận Gửi Yêu Cầu Hoàn Hàng</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ORDER RECEIPT MODAL */}
      <OrderReceiptModal
        open={isReceiptModalOpen}
        onOpenChange={setIsReceiptModalOpen}
        order={selectedReceiptOrder}
      />

      {/* SELF-SERVICE CHECK-IN TICKET MODAL */}
      <CheckinTicketModal
        isOpen={Boolean(selectedCheckinTicket)}
        onClose={() => setSelectedCheckinTicket(null)}
        ticket={selectedCheckinTicket}
      />
    </div>
  )
}
