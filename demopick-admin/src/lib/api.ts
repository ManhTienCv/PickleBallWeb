import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios'
import { toast } from 'sonner'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1'
const COLD_START_TOAST_ID = 'admin-cold-start'
const COLD_START_DELAY_MS = 4000

let activeColdStartRequests = 0
let coldStartToastVisible = false

function attachColdStartTracker(config: InternalAxiosRequestConfig) {
  const anyConfig = config as any
  if (anyConfig.__coldStartTracked) return
  anyConfig.__coldStartTracked = true
  activeColdStartRequests += 1

  anyConfig.__coldStartTimer = setTimeout(() => {
    if (activeColdStartRequests > 0 && !coldStartToastVisible) {
      coldStartToastVisible = true
      toast.loading(
        'Máy chủ Cloud đang khởi động sau thời gian nghỉ (30–60 giây), vui lòng đợi trong giây lát...',
        { id: COLD_START_TOAST_ID, duration: 65000 }
      )
    }
  }, COLD_START_DELAY_MS)
}

function detachColdStartTracker(config?: InternalAxiosRequestConfig) {
  if (!config) return
  const anyConfig = config as any
  if (anyConfig.__coldStartTimer) {
    clearTimeout(anyConfig.__coldStartTimer)
    anyConfig.__coldStartTimer = null
  }
  if (anyConfig.__coldStartTracked) {
    anyConfig.__coldStartTracked = false
    activeColdStartRequests = Math.max(0, activeColdStartRequests - 1)
    if (activeColdStartRequests === 0 && coldStartToastVisible) {
      coldStartToastVisible = false
      toast.dismiss(COLD_START_TOAST_ID)
    }
  }
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 65000,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
  withCredentials: true,
})

// Request interceptor: attach Bearer token from admin token storage + cold-start tracker
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = localStorage.getItem('demopick_admin_token')
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`
    }

    const url = config.url || ''
    if (!url.includes('/chat/stream')) {
      attachColdStartTracker(config)
    }

    return config
  },
  (error) => Promise.reject(error)
)

// Response interceptor: dismiss cold-start toast, retry transient GET once, handle 401 ONLY
api.interceptors.response.use(
  (response) => {
    detachColdStartTracker(response.config)
    return response
  },
  async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { __retryCount?: number }) | undefined
    detachColdStartTracker(config)

    const method = (config?.method || '').toLowerCase()
    const status = error.response?.status
    const isTransient =
      !error.response ||
      error.code === 'ECONNABORTED' ||
      error.message?.toLowerCase().includes('timeout') ||
      (typeof status === 'number' && status >= 502 && status <= 504)

    if (config && method === 'get' && isTransient && (config.__retryCount || 0) < 1) {
      config.__retryCount = (config.__retryCount || 0) + 1
      await new Promise((resolve) => setTimeout(resolve, 1500))
      return api.request(config)
    }

    if (status === 401) {
      localStorage.removeItem('demopick_admin_token')
      localStorage.removeItem('demopick_admin_user')
      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  }
)

export default api

export interface ApiResponse<T = unknown> {
  data: T
  error: null | { message: string; details?: unknown }
  message: string
  meta?: {
    current_page?: number
    last_page?: number
    per_page?: number
    total?: number
  }
}
