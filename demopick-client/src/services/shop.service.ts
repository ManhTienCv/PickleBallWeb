import api, { ApiResponse } from '@/lib/api'
import { DEFAULT_CLIENT_PRODUCTS } from '@/data/mockProducts'

export { DEFAULT_CLIENT_PRODUCTS } from '@/data/mockProducts'

export interface Category {
  id: number
  name: string
  slug: string
  description?: string
  icon?: string
}

export interface Brand {
  id: number
  name: string
  slug: string
  logo_url?: string
}

export interface ProductVariant {
  id: number
  sku: string
  option_name?: string
  option_value?: string
  price: number
  stock_quantity?: number
  stock_qty?: number
  color?: string
  color_name?: string
  color_hex?: string
  weight?: string
  grip_size?: string
  image_url?: string
  thickness?: string
  size?: string
}

export interface TechnicalSpecs {
  material?: string
  thickness?: string
  weight?: string
  usapa_certified?: boolean
  origin?: string
}

export interface ProductReview {
  id: string
  productId: number
  userName: string
  userAvatar?: string
  rating: number
  comment: string
  createdAt: string
  variantPurchased?: string
  isVerifiedPurchase: boolean
  likes: number
  images?: string[]
}

export interface Product {
  id: number
  name: string
  slug: string
  description: string
  short_description?: string
  price: number
  sale_price?: number
  base_price?: number
  image_url: string
  gallery?: string[]
  category?: Category
  brand?: Brand
  variants: ProductVariant[]
  in_stock: boolean
  specs?: TechnicalSpecs
  rating_avg?: number
  reviews_count?: number
  item_type?: 'product' | 'rental' | 'drink_food'
}

export interface ProductQueryParams {
  category_id?: number
  brand_id?: number
  search?: string
  sort?: string
  page?: number
}

const REVIEWS_STORAGE_PREFIX = 'demopick_product_reviews_'

const FALLBACK_CATEGORIES: Category[] = [
  { id: 1, name: 'Vợt Pickleball', slug: 'vot-pickleball' },
  { id: 2, name: 'Bóng Pickleball', slug: 'bong-pickleball' },
  { id: 3, name: 'Phụ kiện & Bao vợt', slug: 'phu-kien-bao-vot' },
  { id: 4, name: 'Quần áo & Trang phục', slug: 'quan-ao-trang-phuc' },
  { id: 5, name: 'Đồ uống & Đồ ăn', slug: 'do-uong-do-an' },
]

const FALLBACK_BRANDS: Brand[] = [
  { id: 1, name: 'JOOLA', slug: 'joola' },
  { id: 2, name: 'Selkirk', slug: 'selkirk' },
  { id: 3, name: 'CRBN', slug: 'crbn' },
  { id: 4, name: 'Franklin', slug: 'franklin' },
  { id: 5, name: 'Six Zero', slug: 'six-zero' },
  { id: 6, name: 'Engage', slug: 'engage' },
  { id: 7, name: 'Gearbox', slug: 'gearbox' },
  { id: 8, name: 'Diadem', slug: 'diadem' },
  { id: 9, name: 'Paddletek', slug: 'paddletek' },
  { id: 10, name: 'ProXR', slug: 'proxr' },
  { id: 11, name: 'Dura', slug: 'dura' },
  { id: 12, name: 'Onix', slug: 'onix' },
  { id: 13, name: 'Babolat', slug: 'babolat' },
  { id: 14, name: 'Wilson', slug: 'wilson' },
  { id: 15, name: 'Pocari', slug: 'pocari' },
  { id: 16, name: 'Revive', slug: 'revive' },
  { id: 17, name: 'Red Bull', slug: 'red-bull' },
  { id: 18, name: 'LaVie', slug: 'lavie' },
  { id: 19, name: 'DEMOPICK', slug: 'demopick' },
]

/**
 * Nén ảnh đánh giá sản phẩm bằng HTML5 Canvas (JPEG, max 800px, mục tiêu <= 40KB)
 * để đảm bảo tương thích băng thông Cloud & cột LONGTEXT trên TiDB Cloud.
 */
export async function compressReviewImageToBase64(
  file: File,
  maxDimension = 800,
  maxBytes = 40 * 1024
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh'))
    reader.readAsDataURL(file)
  })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Định dạng hình ảnh không hợp lệ'))
    el.src = rawDataUrl
  })

  const estimateBytes = (b64: string) => {
    const commaIdx = b64.indexOf(',')
    const payload = commaIdx >= 0 ? b64.slice(commaIdx + 1) : b64
    return Math.ceil((payload.length * 3) / 4)
  }

  const scales = [1, 0.8, 0.65, 0.5]
  const qualities = [0.7, 0.55, 0.42, 0.3]
  let bestResult = rawDataUrl

  for (const scale of scales) {
    const limit = Math.round(maxDimension * scale)
    let width = img.width
    let height = img.height
    if (width > limit || height > limit) {
      if (width >= height) {
        height = Math.max(1, Math.round((height * limit) / width))
        width = limit
      } else {
        width = Math.max(1, Math.round((width * limit) / height))
        height = limit
      }
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return rawDataUrl
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    for (const q of qualities) {
      const candidate = canvas.toDataURL('image/jpeg', q)
      bestResult = candidate
      if (estimateBytes(candidate) <= maxBytes) {
        return candidate
      }
    }
  }

  return bestResult
}

function parseImagesField(rawImages: any): string[] {
  if (!rawImages) return []
  if (Array.isArray(rawImages)) {
    return rawImages.map(String).filter(Boolean)
  }
  if (typeof rawImages === 'string') {
    const trimmed = rawImages.trim()
    if (!trimmed) return []
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.map(String).filter(Boolean)
      }
    } catch {
      // Handle Java List.toString() fallback format like "[data:image/jpeg;base64,...]"
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        const inner = trimmed.slice(1, -1).trim()
        if (!inner) return []
        if (inner.startsWith('data:image/')) {
          return inner
            .split(/,\s*(?=data:image\/)/)
            .map((s) => s.trim())
            .filter(Boolean)
        }
        return inner
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      }
      if (trimmed.startsWith('/') || trimmed.startsWith('http') || trimmed.startsWith('data:image/')) {
        return [trimmed]
      }
    }
  }
  return []
}

function normalizeProduct(raw: any): Product {
  const basePrice = Number(raw.price ?? raw.basePrice ?? raw.base_price ?? 0)
  const parsedGallery = parseImagesField(raw.images)
  let imageUrl = raw.image_url || raw.imageUrl || parsedGallery[0] || '/images/pickleball_paddle_joola.jpg'

  const isPaddleName = String(raw.name || '').toLowerCase().includes('vợt')
  if (imageUrl === '/images/pickleball_carbon_technology.png' && isPaddleName) {
    imageUrl = '/images/pickleball_paddles_collection.jpg'
  }

  const rawVariants: any[] = Array.isArray(raw.variants) ? raw.variants : []
  const variants: ProductVariant[] = rawVariants.map((v: any, idx: number) => {
    const stock = Number(v.stock_quantity ?? v.stockQty ?? v.stock_qty ?? 0)
    const vPrice = Number(v.priceOverride ?? v.price ?? basePrice)
    return {
      id: Number(v.id || idx + 1),
      sku: v.sku || `SKU-${raw.id}-${idx + 1}`,
      option_name: v.option_name || 'Quy cách',
      option_value: v.option_value || v.color || v.weight || 'Tiêu chuẩn',
      price: vPrice > 0 ? vPrice : basePrice,
      stock_quantity: stock,
      stock_qty: stock,
      color: v.color,
      weight: v.weight,
      grip_size: v.gripSize || v.grip_size,
      thickness: v.thickness,
      size: v.size,
    }
  })

  let specs: TechnicalSpecs | undefined = raw.specs
  if (!specs && raw.specifications) {
    if (typeof raw.specifications === 'string') {
      try {
        specs = JSON.parse(raw.specifications)
      } catch {}
    } else if (typeof raw.specifications === 'object') {
      specs = raw.specifications
    }
  }

  const mockMatch = DEFAULT_CLIENT_PRODUCTS.find((m) => m.slug === raw.slug || m.id === Number(raw.id))
  if (!specs && mockMatch?.specs) {
    specs = mockMatch.specs
  }

  const totalVariantStock = variants.reduce((sum, v) => sum + (v.stock_quantity ?? 0), 0)
  const isActive = !raw.status || String(raw.status).toLowerCase() === 'active'
  const inStock = isActive && (variants.length > 0 ? totalVariantStock > 0 : Boolean(raw.in_stock ?? true))

  const category: Category | undefined = raw.category
    ? {
        id: Number(raw.category.id),
        name: raw.category.name,
        slug: raw.category.slug || '',
      }
    : mockMatch?.category || FALLBACK_CATEGORIES.find((c) => c.id === Number(raw.categoryId ?? raw.category_id))

  const brand: Brand | undefined = raw.brand
    ? {
        id: Number(raw.brand.id),
        name: raw.brand.name,
        slug: raw.brand.slug || '',
      }
    : mockMatch?.brand || FALLBACK_BRANDS.find((b) => b.id === Number(raw.brandId ?? raw.brand_id))

  return {
    id: Number(raw.id),
    name: raw.name || 'Sản phẩm Pickleball',
    slug: raw.slug || `product-${raw.id}`,
    description: raw.description || mockMatch?.description || '',
    short_description: raw.short_description || raw.shortDescription || mockMatch?.short_description,
    price: basePrice,
    sale_price: raw.sale_price || mockMatch?.sale_price,
    base_price: basePrice,
    image_url: imageUrl,
    gallery: parsedGallery.length > 0 ? parsedGallery : [imageUrl],
    category,
    brand,
    variants,
    in_stock: inStock,
    specs,
    item_type: raw.item_type || raw.itemType || mockMatch?.item_type || 'product',
  }
}

function normalizeReview(r: any, fallbackProductId: number): ProductReview {
  return {
    id: String(r.id),
    productId: Number(r.product_id ?? r.productId ?? fallbackProductId),
    userName: r.user_name || r.userName || 'Khách hàng DemoPick',
    userAvatar:
      r.user_avatar ||
      r.userAvatar ||
      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100',
    rating: Number(r.rating) || 5,
    comment: r.comment || '',
    createdAt: r.created_at || r.createdAt || new Date().toLocaleDateString('vi-VN'),
    variantPurchased: r.variant_purchased || r.variantPurchased,
    isVerifiedPurchase: Boolean(r.is_verified_purchase ?? r.isVerifiedPurchase ?? true),
    likes: Number(r.likes) || 0,
    images: parseImagesField(r.images),
  }
}

export const shopService = {
  async getCategories(): Promise<Category[]> {
    try {
      const res = await api.get<ApiResponse<any[]>>('/categories')
      if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
        return res.data.data.map((c: any) => ({
          id: Number(c.id),
          name: c.name,
          slug: c.slug,
          description: c.description,
        }))
      }
    } catch {
      // Fallback to default categories if unreachable
    }
    return FALLBACK_CATEGORIES
  },

  async getBrands(): Promise<Brand[]> {
    try {
      const res = await api.get<ApiResponse<any[]>>('/brands')
      if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
        return res.data.data.map((b: any) => ({
          id: Number(b.id),
          name: b.name,
          slug: b.slug,
          logo_url: b.logo_url || b.logoUrl,
        }))
      }
    } catch {
      // Fallback to default brands if unreachable
    }
    return FALLBACK_BRANDS
  },

  async getProducts(params?: ProductQueryParams): Promise<{ items: Product[]; meta?: ApiResponse['meta'] }> {
    let items: Product[] = []
    try {
      const res = await api.get<ApiResponse<any[]>>('/products', {
        params: params?.category_id ? { categoryId: params.category_id } : undefined,
      })
      if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
        items = res.data.data.map(normalizeProduct)
      }
    } catch (err) {
      console.warn('API /products unreachable after retry, using static catalog fallback:', err)
      items = DEFAULT_CLIENT_PRODUCTS
    }

    if (items.length === 0) {
      items = DEFAULT_CLIENT_PRODUCTS
    }

    if (params?.category_id) {
      items = items.filter((p) => p.category?.id === params.category_id)
    }
    if (params?.brand_id) {
      items = items.filter((p) => p.brand?.id === params.brand_id)
    }
    if (params?.search) {
      const q = params.search.toLowerCase()
      items = items.filter(
        (p) => p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q)
      )
    }

    return {
      items,
      meta: {
        total: items.length,
        current_page: 1,
        last_page: 1,
        per_page: items.length || 20,
      },
    }
  },

  async getProductBySlug(slug: string): Promise<Product> {
    try {
      const res = await api.get<ApiResponse<any>>(`/products/${slug}`)
      if (res.data?.data) {
        return normalizeProduct(res.data.data)
      }
    } catch (err) {
      console.warn(`API /products/${slug} error, checking fallback catalog:`, err)
    }

    const found = DEFAULT_CLIENT_PRODUCTS.find((p) => p.slug === slug || String(p.id) === slug)
    if (found) return found
    throw new Error('Không tìm thấy sản phẩm')
  },

  async getProductReviews(productId: number): Promise<ProductReview[]> {
    try {
      const response = await api.get<ApiResponse<{ reviews: any[]; average_rating: number; total_reviews: number }>>(
        `/products/${productId}/reviews`
      )
      const data = response.data?.data
      if (data && Array.isArray(data.reviews)) {
        const mapped = data.reviews.map((r: any) => normalizeReview(r, productId))
        localStorage.setItem(`${REVIEWS_STORAGE_PREFIX}${productId}`, JSON.stringify(mapped))
        return mapped
      }
    } catch (err) {
      console.warn('Backend reviews API offline, using cached fallback:', err)
    }

    const key = `${REVIEWS_STORAGE_PREFIX}${productId}`
    const raw = localStorage.getItem(key)
    if (raw) {
      try {
        return JSON.parse(raw)
      } catch {}
    }
    return []
  },

  async addReview(
    productId: number,
    review: Omit<ProductReview, 'id' | 'createdAt' | 'likes'>
  ): Promise<ProductReview> {
    const response = await api.post<ApiResponse<any>>(`/products/${productId}/reviews`, {
      rating: review.rating,
      comment: review.comment,
      user_name: review.userName,
      variant_purchased: review.variantPurchased,
      images: review.images,
    })
    const r = response.data?.data
    if (r) {
      const newRev = normalizeReview(r, productId)
      if ((!newRev.images || newRev.images.length === 0) && review.images?.length) {
        newRev.images = review.images
      }
      const cachedRaw = localStorage.getItem(`${REVIEWS_STORAGE_PREFIX}${productId}`)
      const existing: ProductReview[] = cachedRaw ? JSON.parse(cachedRaw) : []
      localStorage.setItem(`${REVIEWS_STORAGE_PREFIX}${productId}`, JSON.stringify([newRev, ...existing]))
      return newRev
    }
    throw new Error('Không thể lưu đánh giá lên máy chủ.')
  },

  async likeReview(productId: number, reviewId: string): Promise<void> {
    try {
      const numericId = parseInt(reviewId.replace(/\D/g, ''), 10)
      if (numericId && !isNaN(numericId)) {
        await api.post(`/reviews/${numericId}/like`)
      }
    } catch (err) {
      console.warn('Failed to like review on backend:', err)
    }

    const key = `${REVIEWS_STORAGE_PREFIX}${productId}`
    const raw = localStorage.getItem(key)
    if (raw) {
      try {
        const reviews: ProductReview[] = JSON.parse(raw)
        const updated = reviews.map((r) => (r.id === reviewId ? { ...r, likes: r.likes + 1 } : r))
        localStorage.setItem(key, JSON.stringify(updated))
      } catch {}
    }
  },
}
