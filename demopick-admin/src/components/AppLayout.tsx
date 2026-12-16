import { ReactNode, useState, useEffect, useRef, useLayoutEffect, UIEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  LayoutDashboard,
  MapPin,
  ShoppingCart,
  Receipt,
  CreditCard,
  Package,
  BarChart3,
  QrCode,
  LogOut,
  UserCheck,
  Globe,
  PanelLeftClose,
  PanelLeft,
  ChevronRight,
  MessageSquare,
  Star,
  Ticket,
  Users,
  Menu,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import CheckInDialog from "@/components/CheckInDialog";
import PickleballLogo from "@/components/PickleballLogo";
import NotificationBell from "@/components/NotificationBell";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";

// Persistent sidebar scroll position across route navigations (AppLayout unmount/remount)
let sharedSidebarScrollTop = 0;
try {
  const saved = sessionStorage.getItem("demopick_admin_sidebar_scroll");
  if (saved) {
    sharedSidebarScrollTop = parseInt(saved, 10) || 0;
  }
} catch {
  // Ignore sessionStorage errors
}

interface MenuItem {
  icon: any;
  label: string;
  path: string;
  roles: string[];
}

interface MenuSection {
  title: string;
  items: MenuItem[];
}

const menuSections: MenuSection[] = [
  {
    title: "QUẢN LÝ CHUNG",
    items: [
      { icon: LayoutDashboard, label: "Tổng quan", path: "/", roles: ["admin", "super_admin"] },
      { icon: MapPin, label: "Sơ đồ & Đặt lịch", path: "/court-map", roles: ["admin", "super_admin", "staff"] },
      { icon: ShoppingCart, label: "Bán hàng Quầy", path: "/pos", roles: ["admin", "super_admin", "staff"] },
      { icon: MessageSquare, label: "Tư Vấn & Live Chat", path: "/chat", roles: ["admin", "super_admin", "staff"] },
    ],
  },
  {
    title: "THƯƠNG MẠI & ĐƠN HÀNG",
    items: [
      { icon: Package, label: "Kho sản phẩm", path: "/inventory", roles: ["admin", "super_admin", "staff"] },
      { icon: Globe, label: "Đơn hàng Online", path: "/orders?tab=online", roles: ["admin", "super_admin"] },
      { icon: Receipt, label: "Đơn hàng tại sân", path: "/orders?tab=pos", roles: ["admin", "super_admin", "staff"] },
      { icon: CreditCard, label: "Quản lý Thanh toán", path: "/payments", roles: ["admin", "super_admin"] },
      { icon: Star, label: "Đánh giá & Phản hồi", path: "/reviews", roles: ["admin", "super_admin", "staff"] },
      { icon: Ticket, label: "Mã Giảm Giá (Voucher)", path: "/vouchers", roles: ["admin", "super_admin"] },
    ],
  },
  {
    title: "BÁO CÁO & HỆ THỐNG",
    items: [
      { icon: BarChart3, label: "Báo cáo & Nhật ký", path: "/reports", roles: ["admin", "super_admin"] },
      { icon: Users, label: "Tài Khoản & Ca Trực", path: "/users", roles: ["admin", "super_admin"] },
    ],
  },
];

interface AppLayoutProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  noScroll?: boolean;
}

const AppLayout = ({ children, title, subtitle, headerRight, noScroll = false }: AppLayoutProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname, location.search]);

  // Restore sidebar scroll position synchronously before paint on route change
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    if (sharedSidebarScrollTop > 0) {
      nav.scrollTop = sharedSidebarScrollTop;
    } else {
      // Fallback: If no saved scroll, ensure active menu item is visible
      const activeEl = nav.querySelector<HTMLElement>("[data-active='true']");
      if (activeEl) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }

    // Secondary sync in rAF to guarantee DOM layout has fully calculated
    const rafId = requestAnimationFrame(() => {
      if (navRef.current && sharedSidebarScrollTop > 0) {
        navRef.current.scrollTop = sharedSidebarScrollTop;
      }
    });

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [location.pathname, location.search]);

  const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, []);

  const handleNavScroll = (e: UIEvent<HTMLElement>) => {
    const st = e.currentTarget.scrollTop;
    sharedSidebarScrollTop = st;
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }
    scrollTimeoutRef.current = setTimeout(() => {
      try {
        sessionStorage.setItem("demopick_admin_sidebar_scroll", String(st));
      } catch {
        // Ignore storage errors
      }
    }, 150);
  };

  const handleNavClick = () => {
    if (navRef.current) {
      const st = navRef.current.scrollTop;
      sharedSidebarScrollTop = st;
      try {
        sessionStorage.setItem("demopick_admin_sidebar_scroll", String(st));
      } catch {
        // Ignore storage errors
      }
    }
  };

  // Sidebar Collapse state with LocalStorage persistence
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("demopick_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setIsCollapsed((prev) => {
      const nextState = !prev;
      try {
        localStorage.setItem("demopick_sidebar_collapsed", String(nextState));
      } catch { }
      return nextState;
    });
  };

  const userRoles = user?.roles || [];
  const isStaffOnly = userRoles.includes("staff") && !userRoles.includes("super_admin") && !userRoles.includes("admin");

  const visibleSections = menuSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) =>
        item.roles.some((role) => userRoles.includes(role) || userRoles.includes("super_admin"))
      ),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden font-sans relative">
      {/* Mobile Sidebar Backdrop (< 768px) */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 md:hidden"
        />
      )}

      {/* Mobile Slide-Over Sidebar Drawer (< 768px) */}
      {mobileSidebarOpen && (
        <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-[#FAF8F5] text-slate-800 flex flex-col border-r border-slate-200 shadow-2xl md:hidden animate-in slide-in-from-left duration-200">
          <div className="h-16 border-b border-slate-200/80 flex items-center justify-between px-4 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shadow-sm shrink-0 p-1">
                <PickleballLogo size={24} />
              </div>
              <h1 className="font-bold text-slate-900 text-base tracking-tight truncate">PickleBall Admin</h1>
            </div>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Đóng menu"
              className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-3">
            {visibleSections.map((section) => (
              <div key={section.title} className="space-y-1">
                <div className="px-3.5 pt-2 pb-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">
                  {section.title}
                </div>
                <div className="space-y-1">
                  {section.items.map((item) => {
                    const fullPath = location.pathname + location.search;
                    let isActive = fullPath === item.path || (location.pathname === item.path && !item.path.includes("?"));
                    if (!isActive && location.pathname === "/orders" && !location.search) {
                      if (isStaffOnly && item.path === "/orders?tab=pos") isActive = true;
                      else if (!isStaffOnly && item.path === "/orders?tab=online") isActive = true;
                    }
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        onClick={() => setMobileSidebarOpen(false)}
                        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors ${
                          isActive
                            ? "bg-emerald-600 text-white font-semibold shadow-sm"
                            : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 font-medium"
                        }`}
                      >
                        <item.icon className={`w-4 h-4 shrink-0 ${isActive ? "text-white" : "text-emerald-600"}`} />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="border-t border-slate-200/80 p-3 space-y-2.5">
            <Button
              onClick={() => {
                setMobileSidebarOpen(false);
                setCheckInOpen(true);
              }}
              className="w-full gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl shadow-sm h-9 text-xs"
            >
              <QrCode className="w-4 h-4 text-white" />
              <span>Quét mã Check-in</span>
            </Button>

            <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-full flex items-center justify-center font-bold text-xs shrink-0">
                  {user?.name?.charAt(0).toUpperCase() || "P"}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{user?.name || "Quản trị viên"}</p>
                  <p className="text-[10px] text-slate-500 truncate">{isStaffOnly ? "Nhân viên Lễ tân" : "Chủ sân (Admin)"}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                className="p-2 rounded-xl text-red-600 hover:bg-red-50 transition-colors shrink-0"
                title="Đăng xuất"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Desktop Sidebar - Collapsible Executive Style (Hidden on Mobile < 768px) */}
      <aside
        className={`hidden md:flex bg-[#FAF8F5] text-slate-800 flex-col shrink-0 border-r border-slate-200/90 shadow-sm relative transition-all duration-300 ease-in-out ${isCollapsed ? "w-20" : "w-64"
          }`}
      >
        {/* Header / Brand + Collapse Toggle (Exact 64px h-16 height matching Top Bar) */}
        <div
          className={`h-16 border-b border-slate-200/80 flex items-center shrink-0 transition-all ${isCollapsed ? "justify-center px-2" : "justify-between px-4"
            }`}
        >
          {!isCollapsed ? (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shadow-sm shrink-0 p-1 overflow-hidden">
                  <PickleballLogo size={24} />
                </div>
                <div className="truncate">
                  <h1 className="font-bold text-slate-900 text-base tracking-tight">PickleBall</h1>
                </div>
              </div>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={toggleSidebar}
                    className="w-9 h-9 rounded-xl bg-white hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200 hover:border-emerald-300 flex items-center justify-center transition-colors shadow-sm shrink-0"
                    aria-label="Thu gọn thanh bên"
                  >
                    <PanelLeftClose className="w-4.5 h-4.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" className="font-semibold text-xs">
                  Thu gọn thanh bên
                </TooltipContent>
              </Tooltip>
            </>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={toggleSidebar}
                  className="w-9 h-9 rounded-xl bg-white hover:bg-emerald-50 text-emerald-600 border border-slate-200 hover:border-emerald-300 flex items-center justify-center transition-colors shadow-sm"
                  aria-label="Mở thanh bên"
                >
                  <PanelLeft className="w-5 h-5 text-emerald-600" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="font-semibold text-xs">
                Mở thanh bên
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* Navigation Menu List */}
        <nav
          ref={navRef}
          onScroll={handleNavScroll}
          className={`flex-1 overflow-y-auto ${isCollapsed ? "p-2 space-y-2" : "p-3 space-y-3"}`}
        >
          {visibleSections.map((section, sectionIdx) => (
            <div key={section.title} className="space-y-1">
              {!isCollapsed ? (
                <div className="px-3.5 pt-2 pb-1 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 select-none">
                  {section.title}
                </div>
              ) : (
                sectionIdx > 0 && <div className="my-2 border-t border-slate-200/80 mx-2" />
              )}

              <div className="space-y-1">
                {section.items.map((item) => {
                  const fullPath = location.pathname + location.search;
                  let isActive = fullPath === item.path || (location.pathname === item.path && !item.path.includes("?"));
                  if (!isActive && location.pathname === "/orders" && !location.search) {
                    if (isStaffOnly && item.path === "/orders?tab=pos") isActive = true;
                    else if (!isStaffOnly && item.path === "/orders?tab=online") isActive = true;
                  }

                  if (isCollapsed) {
                    return (
                      <Tooltip key={item.path}>
                        <TooltipTrigger asChild>
                          <Link
                            to={item.path}
                            onClick={handleNavClick}
                            data-active={isActive ? "true" : undefined}
                            className={`relative w-10 h-10 mx-auto rounded-xl flex items-center justify-center transition-colors duration-200 select-none ${isActive
                              ? "text-white font-semibold"
                              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                              }`}
                          >
                            {isActive && (
                              <motion.div
                                layoutId="admin-sidebar-active-pill"
                                transition={{ type: "spring", stiffness: 450, damping: 35, mass: 0.8 }}
                                className="absolute inset-0 bg-emerald-600 rounded-xl shadow-md shadow-emerald-600/25 z-0"
                              />
                            )}
                            <item.icon className={`w-5 h-5 relative z-10 transition-colors duration-200 ${isActive ? "text-white" : "text-emerald-600"}`} />
                          </Link>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="font-semibold text-xs">
                          {item.label}
                        </TooltipContent>
                      </Tooltip>
                    );
                  }

                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={handleNavClick}
                      data-active={isActive ? "true" : undefined}
                      className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors duration-200 select-none ${isActive
                        ? "text-white font-semibold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 font-medium"
                        }`}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="admin-sidebar-active-pill"
                          transition={{ type: "spring", stiffness: 450, damping: 35, mass: 0.8 }}
                          className="absolute inset-0 bg-emerald-600 rounded-xl shadow-sm shadow-emerald-600/20 z-0"
                        />
                      )}
                      <item.icon className={`w-4 h-4 shrink-0 relative z-10 transition-colors duration-200 ${isActive ? "text-white" : "text-emerald-600"}`} />
                      <span className="truncate relative z-10">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Actions: QR Scan & Avatar Dropdown */}
        <div className={`border-t border-slate-200/80 ${isCollapsed ? "p-2 space-y-2.5" : "p-3 space-y-2.5"}`}>
          {/* Symmetrical QR Scan Button */}
          {isCollapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => setCheckInOpen(true)}
                  className="w-10 h-10 mx-auto bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl flex items-center justify-center transition-colors shadow-sm"
                >
                  <QrCode className="w-5 h-5 text-emerald-600" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="font-semibold text-xs">
                Quét mã Check-in
              </TooltipContent>
            </Tooltip>
          ) : (
            <Button
              onClick={() => setCheckInOpen(true)}
              className="w-full gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl shadow-sm h-9 text-xs"
            >
              <QrCode className="w-4 h-4 text-white" />
              <span>Quét mã Check-in</span>
            </Button>
          )}

          {/* User Profile Avatar with Dropdown Menu */}
          <div className="pt-1.5 border-t border-slate-200/60 flex justify-center">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                {isCollapsed ? (
                  <button
                    className="w-10 h-10 mx-auto bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300 rounded-full flex items-center justify-center font-bold text-xs cursor-pointer transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    title="Tùy chọn tài khoản"
                  >
                    {user?.name?.charAt(0).toUpperCase() || "P"}
                  </button>
                ) : (
                  <button className="w-full flex items-center justify-between p-1.5 rounded-xl hover:bg-slate-200/60 transition-colors text-left group focus:outline-none focus:ring-2 focus:ring-emerald-400">
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      <div className="w-8 h-8 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-full flex items-center justify-center font-bold text-xs shrink-0">
                        {user?.name?.charAt(0).toUpperCase() || "P"}
                      </div>
                      <div className="truncate">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {user?.name || "Quản trị viên"}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {isStaffOnly ? "Nhân viên Lễ tân" : "Chủ sân (Admin)"}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 shrink-0" />
                  </button>
                )}
              </DropdownMenuTrigger>

              <DropdownMenuContent side="right" align="end" className="w-56 p-1.5 shadow-xl border-slate-200 bg-white">
                <DropdownMenuLabel className="p-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-emerald-100 text-emerald-800 rounded-full flex items-center justify-center font-bold text-xs">
                      {user?.name?.charAt(0).toUpperCase() || "P"}
                    </div>
                    <div className="truncate">
                      <p className="text-xs font-bold text-slate-900 truncate">{user?.name || "Tài khoản"}</p>
                      <p className="text-[10px] text-slate-500 truncate">{user?.email}</p>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer gap-2 text-xs font-medium py-2 text-red-600 focus:bg-red-50 focus:text-red-700"
                >
                  <LogOut className="w-3.5 h-3.5 text-red-600" />
                  <span>Đăng xuất</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Top Bar */}
        <header className="min-h-16 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-6 shrink-0 shadow-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Mở menu điều hướng"
              className="md:hidden w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-bold text-slate-900 truncate">{title}</h2>
              {subtitle && <p className="text-[11px] sm:text-xs text-slate-500 truncate">{subtitle}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <NotificationBell />
            {headerRight}
          </div>
        </header>

        {/* Page Content */}
        <main className={`flex-1 ${noScroll ? "overflow-y-auto lg:overflow-hidden p-2.5 sm:p-3.5" : "overflow-y-auto p-3.5 sm:p-6"} bg-slate-50 flex flex-col min-h-0`}>
          {children}
        </main>

        <CheckInDialog open={checkInOpen} onOpenChange={setCheckInOpen} />
      </div>
    </div>
  );
};

export default AppLayout;
