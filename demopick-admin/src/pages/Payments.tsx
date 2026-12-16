import { useState, useEffect } from "react";
import AppLayout from "@/components/AppLayout";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  CreditCard,
  QrCode,
  CheckCircle2,
  Clock,
  ArrowDownRight,
  RefreshCw,
  Search,
  ShieldCheck,
  Building2,
  Receipt,
  Printer,
  Check,
  Eye,
  AlertCircle,
  Copy,
  Wallet,
  ArrowUpRight,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  Settings,
  Sliders,
} from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { adminService } from "@/services/admin.service";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface PaymentTransaction {
  id: string;
  orderCode: string;
  customerName: string;
  amount: number;
  bankName: string;
  transferContent: string;
  status: "PENDING" | "CONFIRMED_AUTO" | "CONFIRMED_MANUAL";
  createdAt: string;
}

interface BankStatementLog {
  id: string;
  time: string;
  bankName: string;
  orderCode: string;
  amount: number;
  transferContent: string;
  matchStatus: "MATCHED" | "MANUAL";
}

const initialTransactions: PaymentTransaction[] = [];

const initialBankStatements: BankStatementLog[] = [];

const BANK_OPTIONS = [
  { id: "ICB", name: "VietinBank (Ngân Hàng Công Thương)" },
  { id: "MB", name: "MBBank (Ngân Hàng Quân Đội)" },
  { id: "VCB", name: "Vietcombank (Ngoại Thương Việt Nam)" },
  { id: "TCB", name: "Techcombank (Kỹ Thương Việt Nam)" },
  { id: "ACB", name: "ACB (Á Châu)" },
  { id: "VPB", name: "VPBank (Việt Nam Thịnh Vượng)" },
  { id: "TPB", name: "TPBank (Tiên Phong)" },
  { id: "BIDV", name: "BIDV (Đầu Tư & Phát Triển)" },
];

export default function Payments() {
  const [search, setSearch] = useState("");
  const [vietQrSetting, setVietQrSetting] = useState({
    bankId: "ICB",
    bankName: "VietinBank (Ngân Hàng Công Thương)",
    accountNo: "102888888888",
    accountName: "NGUYEN MANH TIEN",
    enabled: true,
  });
  const [isEditingSettings, setIsEditingSettings] = useState(false);
  const [editForm, setEditForm] = useState({
    bankId: "ICB",
    bankName: "VietinBank (Ngân Hàng Công Thương)",
    accountNo: "102888888888",
    accountName: "NGUYEN MANH TIEN",
    enabled: true,
  });
  const [isSavingSetting, setIsSavingSetting] = useState(false);

  // Tải cấu hình VietQR, giao dịch và các đơn VietQR chờ đối soát từ TiDB Cloud
  const reloadTransactionsFromDb = async () => {
    try {
      const [txs, allOrders] = await Promise.all([
        adminService.getPaymentTransactions(),
        adminService.getAdminOrders().catch(() => []),
      ]);

      const mappedTxs: PaymentTransaction[] = (txs || []).map((t: any) => ({
        id: t.id ? String(t.id) : (t.transactionId || "TX-" + Date.now()),
        orderCode: t.orderCode || t.order_code || "",
        customerName: t.accountName || t.account_name || "Khách Hàng Online",
        amount: Number(t.amount) || 0,
        bankName: t.bankName || t.bank_name || "VietinBank",
        transferContent: t.transferContent || t.transfer_content || t.orderCode || "",
        status: String(t.status || "").toUpperCase() === "COMPLETED" ? "CONFIRMED_AUTO" : "PENDING",
        createdAt: t.createdAt ? new Date(t.createdAt).toLocaleString("vi-VN") : new Date().toLocaleString("vi-VN"),
      }));

      const seenCodes = new Set(mappedTxs.map((m) => m.orderCode).filter(Boolean));
      const pendingOrderTxs: PaymentTransaction[] = (allOrders || [])
        .filter((o: any) => {
          const code = o.orderCode || o.order_code;
          if (!code || seenCodes.has(code)) return false;
          const st = String(o.status || "").toLowerCase();
          if (st === "cancelled" || st === "refunded") return false;
          const pm = String(o.paymentMethod || o.payment_method || "").toLowerCase();
          return pm === "vietqr" || pm === "bank_transfer";
        })
        .map((o: any) => {
          const code = o.orderCode || o.order_code;
          const paid = String(o.paymentStatus || o.payment_status || "").toLowerCase() === "paid";
          return {
            id: `ORD-TX-${o.id || code}`,
            orderCode: code,
            customerName: o.customerName || o.customer_name || "Khách Hàng VietQR",
            amount: Number(o.totalAmount ?? o.total_amount ?? 0),
            bankName: vietQrSetting.bankName || "VietinBank",
            transferContent: code,
            status: paid ? "CONFIRMED_MANUAL" : "PENDING",
            createdAt: o.createdAt ? new Date(o.createdAt).toLocaleString("vi-VN") : new Date().toLocaleString("vi-VN"),
          };
        });

      setTransactions([...pendingOrderTxs, ...mappedTxs]);
    } catch (err) {
      console.warn("Lỗi tải danh sách giao dịch đối soát:", err);
    }
  };

  useEffect(() => {
    adminService.getVietQrSetting().then((s) => {
      if (s) {
        setVietQrSetting(s);
        setEditForm(s);
      }
    });
    reloadTransactionsFromDb();
  }, []);

  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() => {
    const saved = localStorage.getItem("demopick_payment_transactions");
    if (saved) {
      try {
        const parsed: PaymentTransaction[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((t) => !t.orderCode?.startsWith("DP-"));
        }
      } catch { }
    }
    return [];
  });

  const [bankStatements, setBankStatements] = useState<BankStatementLog[]>(() => {
    const saved = localStorage.getItem("demopick_bank_statements");
    if (saved) {
      try {
        const parsed: BankStatementLog[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((b) => !b.orderCode?.startsWith("DP-"));
        }
      } catch { }
    }
    return [];
  });

  const [selectedTxDetail, setSelectedTxDetail] = useState<PaymentTransaction | null>(null);

  // Phân trang danh sách giao dịch
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  // Phân trang nhật ký biến động số dư ngân hàng
  const [statementPage, setStatementPage] = useState(1);
  const statementsPerPage = 4;

  // Reset trang về 1 khi tìm kiếm
  useEffect(() => {
    setCurrentPage(1);
  }, [search]);

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem("demopick_payment_transactions", JSON.stringify(transactions));
    localStorage.setItem("demopick_bank_statements", JSON.stringify(bankStatements));
  }, [transactions, bankStatements]);

  const filteredTxs = transactions.filter(
    (tx) =>
      tx.orderCode.toLowerCase().includes(search.toLowerCase()) ||
      tx.customerName.toLowerCase().includes(search.toLowerCase()) ||
      tx.transferContent.toLowerCase().includes(search.toLowerCase())
  );

  const totalPages = Math.ceil(filteredTxs.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedTxs = filteredTxs.slice(startIndex, startIndex + itemsPerPage);

  const totalStatementPages = Math.ceil(bankStatements.length / statementsPerPage) || 1;
  const paginatedStatements = bankStatements.slice(
    (statementPage - 1) * statementsPerPage,
    statementPage * statementsPerPage
  );

  // Lưu cấu hình cổng thanh toán VietQR Napas 24/7
  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSavingSetting(true);
    try {
      const selectedBank = BANK_OPTIONS.find((b) => b.id === editForm.bankId);
      const updated = {
        ...editForm,
        bankName: selectedBank ? selectedBank.name : editForm.bankName,
      };
      await adminService.updateVietQrSetting(updated);
      setVietQrSetting(updated);
      setIsEditingSettings(false);
      toast.success("Cập nhật cấu hình cổng thanh toán VietQR thành công!");
    } catch (err: any) {
      toast.error(err.message || "Không thể lưu cấu hình VietQR");
    } finally {
      setIsSavingSetting(false);
    }
  };

  // Xác nhận đã nhận tiền (Duyệt thu tiền thủ công lưu trực tiếp lên TiDB Cloud)
  const handleConfirmPayment = async (tx: PaymentTransaction) => {
    try {
      await adminService.confirmOrderPayment(tx.orderCode);
      const nowTimeStr = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
      const nowDateStr = new Date().toLocaleDateString("vi-VN");

      setTransactions((prev) =>
        prev.map((t) => (t.orderCode === tx.orderCode ? { ...t, status: "CONFIRMED_MANUAL" } : t))
      );

      const newStatement: BankStatementLog = {
        id: "BS-" + Math.floor(1000 + Math.random() * 9000),
        time: `${nowDateStr} ${nowTimeStr}`,
        bankName: tx.bankName,
        orderCode: tx.orderCode,
        amount: tx.amount,
        transferContent: tx.transferContent,
        matchStatus: "MANUAL",
      };
      setBankStatements([newStatement, ...bankStatements]);

      toast.success(
        `Đã đối soát & xác nhận thanh toán đơn #${tx.orderCode} (${new Intl.NumberFormat("vi-VN").format(tx.amount)}đ) lên TiDB Cloud!`
      );
      reloadTransactionsFromDb();
    } catch (err: any) {
      toast.error(err?.message || `Không thể xác nhận thanh toán đơn #${tx.orderCode}.`);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`Đã sao chép ${label}: ${text}`);
  };

  // Tính toán số liệu thống kê
  const totalPaidTransactions = transactions.filter((t) => t.status !== "PENDING");
  const totalPaidAmount = totalPaidTransactions.reduce((sum, t) => sum + t.amount, 0);
  const pendingCount = transactions.filter((t) => t.status === "PENDING").length;

  return (
    <AppLayout
      title="Cổng Thanh Toán & Đối Soát Ngân Hàng"
    >
      <div className="space-y-6 font-sans">
        {/* METRICS ROW */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-4 bg-white border-slate-200 shadow-sm flex items-center gap-3 rounded-2xl">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-[11px] text-slate-500 font-medium uppercase">Đã Khớp Lệnh Tự Động</p>
              <p className="text-xl font-bold text-emerald-600">
                {totalPaidTransactions.length} Giao dịch
              </p>
            </div>
          </Card>

          <Card className="p-4 bg-white border-slate-200 shadow-sm flex items-center gap-3 rounded-2xl">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <Clock className="h-6 w-6" />
            </div>
            <div>
              <p className="text-[11px] text-slate-500 font-medium uppercase">Chờ Khách Chuyển Khoản</p>
              <p className="text-xl font-bold text-amber-600">
                {pendingCount} Giao dịch
              </p>
            </div>
          </Card>

          <Card className="p-4 bg-white border-slate-200 shadow-sm flex items-center gap-3 rounded-2xl">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <TrendingUp className="h-6 w-6" />
            </div>
            <div>
              <p className="text-[11px] text-slate-500 font-medium uppercase">Tổng Tiền Thu Qua Ngân Hàng</p>
              <p className="text-xl font-bold text-slate-900">
                {new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(totalPaidAmount)}
              </p>
            </div>
          </Card>
        </div>

        {/* SEARCH & TRANSACTIONS TABLE */}
        <Card className="bg-white border-slate-200 shadow-sm rounded-3xl overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-emerald-600" />
                <span>Danh Sách Giao Dịch Chuyển Khoản & Đối Soát</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Danh sách các lệnh chuyển khoản ngân hàng và trạng thái xác nhận từ hệ thống
              </p>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Tìm theo mã đơn DP-1002, tên khách..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10 text-xs h-10 rounded-xl border-slate-200 bg-[#FAF8F5]/70"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200/80">
                <tr>
                  <th className="py-3.5 px-4 whitespace-nowrap">MÃ GD</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">MÃ ĐƠN HÀNG</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">KHÁCH HÀNG</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">KÊNH NGÂN HÀNG</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">NỘI DUNG CK</th>
                  <th className="py-3.5 px-4 text-right whitespace-nowrap">SỐ TIỀN</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap">TRẠNG THÁI</th>
                  <th className="py-3.5 px-4 text-right whitespace-nowrap">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTxs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-10 text-slate-400">
                      Không tìm thấy giao dịch nào.
                    </td>
                  </tr>
                ) : (
                  paginatedTxs.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-400 whitespace-nowrap">{tx.id}</td>

                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 text-sm whitespace-nowrap">
                        {tx.orderCode}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{tx.customerName}</div>
                        <div className="text-[11px] text-slate-400 font-normal">{tx.createdAt}</div>
                      </td>

                      <td className="py-3.5 px-4 font-medium text-slate-700 whitespace-nowrap">{tx.bankName}</td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <code className="bg-[#FAF8F5] text-amber-950 px-2.5 py-1 rounded-lg font-mono font-bold text-xs border border-amber-200/80 inline-block">
                          {tx.transferContent}
                        </code>
                      </td>

                      <td className="py-3.5 px-4 font-bold text-emerald-700 text-right text-sm whitespace-nowrap">
                        {new Intl.NumberFormat("vi-VN").format(tx.amount)} đ
                      </td>

                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {tx.status === "CONFIRMED_AUTO" ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>Đã Khớp Lệnh</span>
                          </span>
                        ) : tx.status === "CONFIRMED_MANUAL" ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                            <CheckCircle2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                            <span>Duyệt Thủ Công</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-300 animate-pulse">
                            <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                            <span>Chờ Chuyển Tiền</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {tx.status === "PENDING" ? (
                          <Button
                            size="sm"
                            onClick={() => handleConfirmPayment(tx)}
                            className="h-8 px-3 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-sm gap-1 whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Xác Nhận</span>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedTxDetail(tx)}
                            className="h-8 px-2.5 text-xs font-medium text-slate-700 border-slate-300 hover:bg-slate-50 rounded-xl gap-1 whitespace-nowrap"
                          >
                            <Eye className="h-3.5 w-3.5 text-slate-500" />
                            <span>Chi Tiết</span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* THANH PHÂN TRANG DANH SÁCH GIAO DỊCH */}
          {filteredTxs.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
              <div className="text-xs text-slate-500 font-medium">
                Hiển thị <span className="font-bold text-slate-800">{startIndex + 1}</span> -{" "}
                <span className="font-bold text-slate-800">{Math.min(startIndex + itemsPerPage, filteredTxs.length)}</span> trên tổng số{" "}
                <span className="font-bold text-emerald-700">{filteredTxs.length}</span> giao dịch
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="h-8 px-2.5 text-xs font-semibold text-slate-700 border-slate-200 hover:bg-white disabled:opacity-40 rounded-lg gap-1"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">Trước</span>
                </Button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`h-8 min-w-8 px-2.5 text-xs font-bold rounded-lg transition-all ${
                        currentPage === pageNum
                          ? "bg-emerald-600 text-white shadow-sm"
                          : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="h-8 px-2.5 text-xs font-semibold text-slate-700 border-slate-200 hover:bg-white disabled:opacity-40 rounded-lg gap-1"
                >
                  <span className="hidden sm:inline">Sau</span>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* 🟢 KHUNG THÔNG TIN NGÂN HÀNG & NHẬT KÝ ĐỐI SOÁT */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* CỘT TRÁI (5 COLS): THÔNG TIN TÀI KHOẢN NGÂN HÀNG CLB & CÀI ĐẶT VIETQR */}
          <Card className="lg:col-span-5 p-5 bg-white border-slate-200 shadow-sm rounded-3xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Tài Khoản Ngân Hàng Nhận Tiền</h3>
                  <p className="text-[11px] text-slate-500">Tài khoản thụ hưởng cổng VietQR Napas 24/7</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={vietQrSetting.enabled ? "bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px]" : "bg-rose-100 text-rose-800 border-rose-200 text-[10px]"}>
                  {vietQrSetting.enabled ? "VietQR Đang Bật" : "VietQR Đang Tắt"}
                </Badge>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditForm(vietQrSetting);
                    setIsEditingSettings(true);
                  }}
                  className="h-8 px-2.5 rounded-xl text-xs font-semibold gap-1.5 border-slate-200 hover:bg-slate-50 text-slate-700"
                >
                  <Settings className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Cài Đặt</span>
                </Button>
              </div>
            </div>

            <div className="p-4 bg-gradient-to-br from-emerald-800 via-emerald-900 to-slate-900 text-white rounded-2xl shadow-md space-y-3 relative overflow-hidden">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold tracking-wider text-emerald-300 uppercase">{vietQrSetting.bankName}</span>
                <span className="text-[10px] bg-white/10 px-2 py-0.5 rounded-full font-mono">VietQR 24/7</span>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] text-slate-300 block">Số tài khoản:</span>
                <div className="flex items-center justify-between">
                  <strong className="text-xl font-mono tracking-widest text-emerald-400">
                    {vietQrSetting.accountNo}
                  </strong>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(vietQrSetting.accountNo, "Số tài khoản")}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
                    title="Sao chép STK"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-end text-xs pt-1 border-t border-white/10">
                <div>
                  <span className="text-[10px] text-slate-300 block">Chủ tài khoản:</span>
                  <strong className="font-bold text-slate-100 uppercase">{vietQrSetting.accountName}</strong>
                </div>
                <span className="text-[10px] text-emerald-300 font-semibold">{vietQrSetting.bankId}</span>
              </div>
            </div>

            <div className="p-3 bg-[#FAF8F5] rounded-2xl border border-slate-200/80 text-xs space-y-1.5 text-slate-600">
              <strong className="text-slate-900 font-bold block">💡 Hướng dẫn thu ngân / nhân viên quầy:</strong>
              <p className="text-[11px] leading-relaxed">
                Khách chuyển khoản đúng cú pháp <code className="font-bold text-amber-900 bg-amber-100 px-1 py-0.5 rounded">ORD-[MÃ ĐƠN]</code> hoặc <code className="font-bold text-amber-900 bg-amber-100 px-1 py-0.5 rounded">DP-[MÃ ĐƠN]</code> hệ thống sẽ tự khớp lệnh trong 3 - 5 giây. Nếu khách chuyển sai cú pháp hoặc tiền về chậm, thu ngân có thể bấm nút <strong>"Xác Nhận Đã Nhận Tiền"</strong> ở bảng trên để duyệt đơn.
              </p>
            </div>
          </Card>

          {/* CỘT PHẢI (7 COLS): NHẬT KÝ ĐỐI SOÁT BIẾN ĐỘNG SỐ DƯ (THAY THẾ RAW JSON) */}
          <Card className="lg:col-span-7 p-5 bg-white border-slate-200 shadow-sm rounded-3xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <Receipt className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Nhật Ký Biến Động Số Dư & Đối Soát</h3>
                  <p className="text-[11px] text-slate-500">Lịch sử tiền về tài khoản ngân hàng khớp với đơn hàng</p>
                </div>
              </div>
              <Badge variant="outline" className="text-slate-600 text-[10px]">
                {bankStatements.length} Bản ghi
              </Badge>
            </div>

            <div className="space-y-2.5 min-h-[290px]">
              {paginatedStatements.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-[#FAF8F5] hover:bg-slate-50 rounded-2xl border border-slate-200/90 text-xs space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      <span className="font-mono text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md text-[10px]">
                        {item.id}
                      </span>
                      <span className="text-slate-800">{item.bankName}</span>
                    </div>
                    <strong className="text-emerald-700 font-extrabold text-sm">
                      +{new Intl.NumberFormat("vi-VN").format(item.amount)} đ
                    </strong>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <div>
                      Nội dung: <code className="text-slate-900 font-mono font-bold">{item.transferContent}</code>
                    </div>
                    <Badge className={item.matchStatus === "MATCHED" ? "bg-emerald-600 text-[10px]" : "bg-blue-600 text-[10px]"}>
                      {item.matchStatus === "MATCHED" ? "Khớp Tự Động" : "Thu Ngân Duyệt"}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-200/60">
                    <span>Thời gian nhận: {item.time}</span>
                    <span>Khớp đơn: <strong className="font-mono text-slate-800 font-bold">#{item.orderCode}</strong></span>
                  </div>
                </div>
              ))}
            </div>

            {/* Mini pagination for Bank Statements */}
            {totalStatementPages > 1 && (
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                <span className="text-[11px] text-slate-400 font-medium">
                  Trang {statementPage} / {totalStatementPages} (Tổng {bankStatements.length} bản ghi)
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setStatementPage((p) => Math.max(1, p - 1))}
                    disabled={statementPage <= 1}
                    className="h-7 w-7 p-0 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 border-slate-200"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setStatementPage((p) => Math.min(totalStatementPages, p + 1))}
                    disabled={statementPage >= totalStatementPages}
                    className="h-7 w-7 p-0 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 border-slate-200"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* DIALOG XEM CHI TIẾT GIAO DỊCH */}
      <Dialog open={!!selectedTxDetail} onOpenChange={() => setSelectedTxDetail(null)}>
        <DialogContent className="max-w-md bg-white rounded-3xl p-6 border border-slate-200 font-sans shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="w-5 h-5 text-emerald-600" />
              Chi Tiết Giao Dịch #{selectedTxDetail?.id}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 font-normal">
              Thông tin chi tiết chuyển khoản của đơn hàng #{selectedTxDetail?.orderCode}
            </DialogDescription>
          </DialogHeader>

          {selectedTxDetail && (
            <div className="space-y-3 pt-2 text-xs">
              <div className="p-3.5 bg-[#FAF8F5] rounded-2xl border border-slate-200/80 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Mã đơn hàng:</span>
                  <strong className="font-mono font-bold text-slate-900">{selectedTxDetail.orderCode}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Khách hàng:</span>
                  <strong className="text-slate-900">{selectedTxDetail.customerName}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Kênh thanh toán:</span>
                  <strong className="text-slate-900">{selectedTxDetail.bankName}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Số tiền:</span>
                  <strong className="text-emerald-700 font-extrabold text-sm">
                    {new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(selectedTxDetail.amount)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Thời gian tạo lệnh:</span>
                  <span>{selectedTxDetail.createdAt}</span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-slate-200/60">
                  <span className="text-slate-500">Trạng thái:</span>
                  <Badge className="bg-emerald-600 font-bold">
                    {selectedTxDetail.status === "CONFIRMED_AUTO" ? "Đã Khớp Lệnh Tự Động" : "Đã Xác Nhận"}
                  </Badge>
                </div>
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedTxDetail(null)}
                  className="w-full h-10 rounded-xl text-xs font-semibold"
                >
                  Đóng
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* DIALOG CÀI ĐẶT CỔNG THANH TOÁN VIETQR NAPAS 24/7 */}
      <Dialog open={isEditingSettings} onOpenChange={setIsEditingSettings}>
        <DialogContent className="max-w-lg bg-white rounded-3xl p-6 border border-slate-200 font-sans shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-600" />
              Cài Đặt Cổng Thanh Toán VietQR Napas 24/7
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 font-normal">
              Cấu hình tài khoản ngân hàng thụ hưởng nhận tiền chuyển khoản tự động từ khách hàng
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSettings} className="space-y-4 pt-2">
            {/* Toggle Bật/Tắt Cổng VietQR */}
            <div className="flex items-center justify-between p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
              <div className="space-y-0.5">
                <Label htmlFor="toggle-vietqr" className="text-xs font-bold text-slate-900 cursor-pointer">
                  Kích Hoạt Thanh Toán VietQR
                </Label>
                <p className="text-[11px] text-slate-500">
                  Cho phép khách hàng lựa chọn chuyển khoản quét mã VietQR khi checkout
                </p>
              </div>
              <Switch
                id="toggle-vietqr"
                checked={editForm.enabled}
                onCheckedChange={(checked) => setEditForm((prev) => ({ ...prev, enabled: checked }))}
              />
            </div>

            {/* Chọn Ngân Hàng */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">
                1. Ngân hàng thụ hưởng <span className="text-rose-500">*</span>
              </Label>
              <select
                value={editForm.bankId}
                onChange={(e) => {
                  const bId = e.target.value;
                  const bObj = BANK_OPTIONS.find((b) => b.id === bId);
                  setEditForm((prev) => ({
                    ...prev,
                    bankId: bId,
                    bankName: bObj ? bObj.name : prev.bankName,
                  }));
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {BANK_OPTIONS.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.name} ({bank.id})
                  </option>
                ))}
              </select>
            </div>

            {/* Số Tài Khoản */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">
                2. Số tài khoản ngân hàng <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={editForm.accountNo}
                onChange={(e) => setEditForm((prev) => ({ ...prev, accountNo: e.target.value }))}
                placeholder="Ví dụ: 102888888888"
                className="h-10 text-xs font-mono font-bold rounded-xl border-slate-200"
                required
              />
            </div>

            {/* Tên Chủ Tài Khoản */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">
                3. Tên chủ tài khoản (Viết in hoa không dấu) <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={editForm.accountName}
                onChange={(e) => setEditForm((prev) => ({ ...prev, accountName: e.target.value.toUpperCase() }))}
                placeholder="Ví dụ: NGUYEN MANH TIEN"
                className="h-10 text-xs font-bold uppercase rounded-xl border-slate-200"
                required
              />
            </div>

            {/* Preview Mã QR Test */}
            <div className="p-3 bg-emerald-50/50 rounded-2xl border border-emerald-200/80 flex items-center gap-3">
              <div className="w-16 h-16 bg-white p-1 rounded-xl border border-emerald-300 shrink-0">
                <img
                  src={`https://img.vietqr.io/image/${editForm.bankId}-${editForm.accountNo}-compact2.png?amount=100000&addInfo=TEST-PICKLE&accountName=${encodeURIComponent(editForm.accountName)}`}
                  alt="QR Preview"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="text-[11px] text-slate-600">
                <strong className="text-emerald-800 block font-bold">Xem trước mã QR động VietQR:</strong>
                <p>Khách hàng quét mã này sẽ tự động điền STK, tên chủ tài khoản và số tiền.</p>
              </div>
            </div>

            <DialogFooter className="pt-2 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsEditingSettings(false)}
                className="h-10 rounded-xl text-xs font-semibold px-4"
              >
                Hủy bỏ
              </Button>
              <Button
                type="submit"
                disabled={isSavingSetting}
                className="h-10 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white px-5 gap-2"
              >
                {isSavingSetting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Lưu Cấu Hình</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
