import React, { useEffect, useState } from 'react'
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { ShoppingCart, Package, LogOut, User as UserIcon, Home, ShoppingBag, CalendarDays, Heart, Menu, X } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useAuthModalStore } from '@/stores/useAuthModalStore'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { cartService, Cart } from '@/services/cart.service'
import { wishlistService } from '@/services/wishlist.service'
import { motion } from 'framer-motion'
import ThemeToggle from '@/components/ThemeToggle'
import PickleballLogo from '@/components/PickleballLogo'
import CustomerChatWidget from '@/components/CustomerChatWidget'
import Footer from '@/components/Footer'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const navItems = [
  { label: 'Trang chủ', path: '/', icon: Home },
  { label: 'Sản phẩm', path: '/products', icon: ShoppingBag },
  { label: 'Đặt sân', path: '/booking', icon: CalendarDays },
]

export default function CustomerLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { isAuthenticated, user, logout } = useAuth()
  const openLogin = useAuthModalStore((s) => s.openLogin)
  const queryClient = useQueryClient()

  // Always scroll to top of page on route change or navbar link click
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [location.pathname])

  const scrollToTop = () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }

  const { data: cart } = useQuery({
    queryKey: ['cart'],
    queryFn: cartService.getCart,
    initialData: () => cartService.getLocalCart(),
  })

  useEffect(() => {
    const handleCartUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<Cart>
      const freshCart = customEvent.detail || cartService.getLocalCart()
      queryClient.setQueryData(['cart'], freshCart)
    }
    const handleStorage = () => {
      const freshCart = cartService.getLocalCart()
      queryClient.setQueryData(['cart'], freshCart)
    }
    window.addEventListener('cart-updated', handleCartUpdated)
    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener('cart-updated', handleCartUpdated)
      window.removeEventListener('storage', handleStorage)
    }
  }, [queryClient])

  const cartCount = cart?.items?.reduce((acc, item) => acc + item.quantity, 0) || 0

  const [wishlistCount, setWishlistCount] = useState<number>(() => wishlistService.getLocalWishlistIds().length)

  useEffect(() => {
    wishlistService.getWishlist().then((res) => {
      setWishlistCount(res.count)
    })

    const handleWishlistUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<{ count: number; ids: number[] }>
      if (customEvent.detail?.count !== undefined) {
        setWishlistCount(customEvent.detail.count)
      } else {
        setWishlistCount(wishlistService.getLocalWishlistIds().length)
      }
    }

    window.addEventListener('wishlist-updated', handleWishlistUpdated)
    return () => {
      window.removeEventListener('wishlist-updated', handleWishlistUpdated)
    }
  }, [])

  const [hoveredDropdownItem, setHoveredDropdownItem] = useState<string | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    setMobileMenuOpen(false)
  }, [location.pathname])

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans transition-colors duration-300">
      {/* Full-width Sticky Header (Khung che phủ toàn trang tràn viền, nâng kích thước +15%) */}
      <header className="sticky top-0 z-50 w-full bg-card/90 dark:bg-card/85 backdrop-blur-md border-b border-border shadow-sm dark:shadow-black/30 transition-all">
        <div className="container mx-auto max-w-7xl h-16 sm:h-[84px] flex items-center justify-between px-3.5 sm:px-7 lg:px-9">
          {/* Left Group: Mobile Hamburger + Logo + Navigation side-by-side */}
          <div className="flex items-center gap-2.5 sm:gap-7 lg:gap-10">
            {/* Hamburger Mobile Menu Trigger (< 768px) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
              className="md:hidden p-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-foreground transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            {/* European Styled Logo - Pick (Solid, no bounce) */}
            <Link to="/" onClick={scrollToTop} className="flex items-center gap-2 sm:gap-3 shrink-0 group select-none cursor-pointer">
              <div
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/25 border border-emerald-500/30 flex items-center justify-center shadow-md shadow-emerald-500/10"
              >
                <PickleballLogo size={26} />
              </div>
              <div className="flex items-baseline">
                <span className="font-bold text-xl sm:text-[32px] text-foreground tracking-tight font-sans">Pick</span>
              </div>
            </Link>

            {/* Navigation (Sliding Capsule Pill Glides Ultra-Smoothly On Click) */}
            <nav className="hidden md:flex items-center gap-1.5 sm:gap-2 relative">
              {navItems.map((item) => {
                const isActive = location.pathname === item.path
                const Icon = item.icon

                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={scrollToTop}
                    className="relative flex items-center gap-2.5 px-4 py-2 sm:px-4.5 sm:py-2.5 rounded-xl text-[15px] font-semibold transition-colors duration-200 hover:bg-muted/70 border border-transparent box-border"
                  >
                    {isActive && (
                      <motion.div
                        layoutId="navbar-active-sliding-pill"
                        transition={{
                          type: 'spring',
                          stiffness: 200,
                          damping: 24,
                          mass: 0.9,
                        }}
                        className="absolute inset-0 bg-primary/15 dark:bg-primary/25 border border-primary/30 dark:border-primary/40 rounded-xl shadow-sm"
                      />
                    )}
                    <Icon
                      className={`w-[18px] h-[18px] z-10 transition-colors duration-200 ${
                        isActive ? 'text-primary dark:text-emerald-400' : 'text-muted-foreground'
                      }`}
                    />
                    <span
                      className={`z-10 transition-colors duration-200 ${
                        isActive
                          ? 'text-primary dark:text-emerald-400 font-semibold'
                          : 'text-muted-foreground font-medium hover:text-foreground'
                      }`}
                    >
                      {item.label}
                    </span>
                  </Link>
                )
              })}
            </nav>
          </div>

          {/* Right Group: Theme Toggle, Cart & Login Actions */}
          <div className="flex items-center gap-1.5 sm:gap-4 shrink-0">
            {/* Dark/Light Theme Toggle */}
            <ThemeToggle className="p-2 sm:p-3" />

            {/* Wishlist Button */}
            <Link
              to="/wishlist"
              onClick={(e) => {
                scrollToTop()
                if (!isAuthenticated) {
                  e.preventDefault()
                  toast.info('Vui lòng đăng nhập để xem danh sách yêu thích.')
                  openLogin()
                }
              }}
              aria-label="Danh sách yêu thích"
              className="relative p-2 sm:p-3 rounded-full text-foreground hover:bg-muted transition-colors hidden sm:block border border-transparent hover:border-border cursor-pointer select-none"
            >
              <Heart className="w-[22px] h-[22px] text-muted-foreground hover:text-red-500 transition-colors" />
              {wishlistCount > 0 && (
                <span
                  className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1 bg-red-500 text-white text-xs font-black rounded-full flex items-center justify-center shadow-md ring-2 ring-white dark:ring-slate-900 pointer-events-none"
                >
                  {wishlistCount > 99 ? '99+' : wishlistCount}
                </span>
              )}
            </Link>

            {/* Cart Button (Solid, no bounce) */}
            <Link
              to="/cart"
              onClick={(e) => {
                scrollToTop()
                if (!isAuthenticated) {
                  e.preventDefault()
                  toast.info('Vui lòng đăng nhập để xem giỏ hàng.')
                  openLogin()
                }
              }}
              aria-label="Giỏ hàng"
              className="relative p-2 sm:p-3 rounded-full text-foreground hover:bg-muted transition-colors block border border-transparent hover:border-border cursor-pointer select-none"
            >
              <ShoppingCart className="w-[22px] h-[22px] text-muted-foreground hover:text-foreground transition-colors" />
              {cartCount > 0 && (
                <span
                  className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1 bg-red-600 text-white text-xs font-black rounded-full flex items-center justify-center shadow-md ring-2 ring-white dark:ring-slate-900 pointer-events-none"
                >
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              )}
            </Link>

            {isAuthenticated ? (
              <DropdownMenu 
                modal={false}
                onOpenChange={(open) => {
                  if (!open) setHoveredDropdownItem(null)
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-3 px-4 py-2 rounded-full hover:bg-muted transition-colors border border-border shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer select-none"
                  >
                    <div className="w-9 h-9 bg-[#27c372]/20 text-[#16a34a] dark:text-emerald-400 rounded-full flex items-center justify-center font-bold text-sm">
                      {user?.name?.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-[15px] font-semibold text-foreground hidden sm:block">
                      {user?.name}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 rounded-2xl p-2 shadow-xl border-border bg-card text-card-foreground">
                  <DropdownMenuLabel className="font-bold text-foreground px-3 py-2">
                    {user?.name}
                    <div className="text-xs font-normal text-muted-foreground">{user?.email}</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => navigate('/orders')}
                    onMouseEnter={() => setHoveredDropdownItem('orders')}
                    onMouseLeave={() => setHoveredDropdownItem(null)}
                    className="gap-2 rounded-xl cursor-pointer font-medium text-foreground hover:bg-transparent focus:bg-transparent relative z-0"
                  >
                    {hoveredDropdownItem === 'orders' && (
                      <motion.div
                        layoutId="customer-dropdown-capsule"
                        className="absolute inset-0 bg-muted rounded-xl -z-10"
                        transition={{ type: 'spring', stiffness: 250, damping: 25 }}
                      />
                    )}
                    <Package className="h-4 w-4 text-muted-foreground relative z-10" />
                    <span className="relative z-10">Lịch sử đơn hàng</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => navigate('/profile')}
                    onMouseEnter={() => setHoveredDropdownItem('profile')}
                    onMouseLeave={() => setHoveredDropdownItem(null)}
                    className="gap-2 rounded-xl cursor-pointer font-medium text-foreground hover:bg-transparent focus:bg-transparent relative z-0"
                  >
                    {hoveredDropdownItem === 'profile' && (
                      <motion.div
                        layoutId="customer-dropdown-capsule"
                        className="absolute inset-0 bg-muted rounded-xl -z-10"
                        transition={{ type: 'spring', stiffness: 250, damping: 25 }}
                      />
                    )}
                    <UserIcon className="h-4 w-4 text-muted-foreground relative z-10" />
                    <span className="relative z-10">Hồ sơ cá nhân</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={logout}
                    onMouseEnter={() => setHoveredDropdownItem('logout')}
                    onMouseLeave={() => setHoveredDropdownItem(null)}
                    className="gap-2 text-destructive rounded-xl cursor-pointer font-medium hover:bg-transparent focus:bg-transparent hover:text-destructive relative z-0"
                  >
                    {hoveredDropdownItem === 'logout' && (
                      <motion.div
                        layoutId="customer-dropdown-capsule"
                        className="absolute inset-0 bg-destructive/10 rounded-xl -z-10"
                        transition={{ type: 'spring', stiffness: 250, damping: 25 }}
                      />
                    )}
                    <LogOut className="h-4 w-4 relative z-10" />
                    <span className="relative z-10">Đăng xuất</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <motion.div whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }}>
                <button
                  onClick={openLogin}
                  className="px-4 sm:px-7 py-2 sm:py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full text-xs sm:text-[15px] font-bold whitespace-nowrap shrink-0 shadow-md shadow-emerald-600/25 transition-all block cursor-pointer"
                >
                  Đăng Nhập
                </button>
              </motion.div>
            )}
          </div>
        </div>

        {/* Mobile Hamburger Drawer (< 768px) */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-border bg-card px-4 py-4 shadow-xl space-y-2 animate-in slide-in-from-top-2 duration-150">
            <nav className="flex flex-col gap-1">
              {navItems.map((item) => {
                const isActive = location.pathname === item.path
                const Icon = item.icon
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => {
                      scrollToTop()
                      setMobileMenuOpen(false)
                    }}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                )
              })}

              <Link
                to="/wishlist"
                onClick={(e) => {
                  scrollToTop()
                  setMobileMenuOpen(false)
                  if (!isAuthenticated) {
                    e.preventDefault()
                    toast.info('Vui lòng đăng nhập để xem danh sách yêu thích.')
                    openLogin()
                  }
                }}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold text-foreground hover:bg-muted transition-colors"
              >
                <span className="flex items-center gap-3">
                  <Heart className="w-4 h-4 shrink-0 text-rose-500" />
                  <span>Sản phẩm yêu thích</span>
                </span>
                {wishlistCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-rose-500 text-white">
                    {wishlistCount}
                  </span>
                )}
              </Link>

              {isAuthenticated ? (
                <>
                  <Link
                    to="/orders"
                    onClick={() => {
                      scrollToTop()
                      setMobileMenuOpen(false)
                    }}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-foreground hover:bg-muted transition-colors"
                  >
                    <Package className="w-4 h-4 shrink-0" />
                    <span>Lịch sử đơn hàng</span>
                  </Link>
                  <Link
                    to="/profile"
                    onClick={() => {
                      scrollToTop()
                      setMobileMenuOpen(false)
                    }}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-foreground hover:bg-muted transition-colors"
                  >
                    <UserIcon className="w-4 h-4 shrink-0" />
                    <span>Hồ sơ cá nhân</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false)
                      logout()
                    }}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-destructive hover:bg-destructive/10 transition-colors text-left cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>Đăng xuất</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false)
                    openLogin()
                  }}
                  className="mt-1 w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-sm cursor-pointer"
                >
                  Đăng Nhập / Đăng Ký
                </button>
              )}
            </nav>
          </div>
        )}
      </header>

      {/* Page Content */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* Professional Comprehensive Footer */}
      <Footer />

      {/* Floating 2-way Live Chat Widget */}
      <CustomerChatWidget />
    </div>
  )
}
