import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { startOfYear, endOfYear, startOfDay, endOfDay, format } from 'date-fns';
import { get, downloadBlob } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { DateRangePicker, type DateRange } from '../components/ui/date-range-picker';
import { MonthYearPicker } from '../components/ui/month-year-picker';
import { SearchableSelect, type SearchableSelectOption } from '../components/ui/searchable-select';
import { TooltipSimple } from '../components/ui/tooltip';
import { toast } from 'react-toastify';
import { exportToXlsx } from '../utils/excelExport';
import { generateCustomerDuesPdf } from '../utils/customerDuesPdf';
import {
  generateMaterialProductionPdf,
  generateGarmentProductionPdf,
  generateDailySewnOutputPdf,
  exportDailySewnExcel,
  generateCustomersDirectoryPdf,
  generateProductShopDistributionPdf,
  generateChequeLedgerPdf,
  matchProductionStage,
  getProductionStageConfig,
  buildProductionExportFilename,
  buildUnifiedAllStagesRows,
} from '../utils/reportPdf';
import { StageViewToggle, type StageViewMode } from '../components/production/StageViewToggle';
import { getRoleBadgeStyle } from './InvoicesPage';
import { formatQty, formatQty2 } from '../lib/utils';
import { formatColomboDateTime } from '../utils/dateUtils';
import {
  parseSizeStockJson,
  expandSizeRange,
  parseSizeBreakdownJson,
  formatSizeBreakdownCompact,
  sortSizeLabels,
} from '../utils/sizeMatrix';
import { SizeBreakdownBadges } from '../components/production/SizeBreakdownBadges';
import { FinancialAuditModal, type FinancialMetricFocus } from '../components/reports/FinancialAuditModal';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '../components/ui/dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '../components/ui/table';
import { getProductImageUrl } from '../lib/utils';
import { BatchActivityTimeline } from './CuttingListPage';
import { TablePagination } from '../components/common/TablePagination';
import {
  Download,
  Loader2,
  Calculator,
  Search,
  RotateCcw,
  Boxes,
  ShoppingBag,
  Factory,
  Building2,
  FileEdit,
  TrendingUp,
  Receipt,
  Layers,
  Calendar,
  AlertTriangle,
  RefreshCw,
  Printer,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  FileText,
  FileSpreadsheet,
  Scissors,
  Shirt,
  Package,
  Clock,
  CheckCircle2,
  ArrowRight,
  Eye,
  Check,
  X,
  BarChart3,
  Sparkles,
  Droplets,
  PackageCheck,
  User,
  Users,
  Phone,
  MapPin,
  ReceiptText,
  DollarSign,
  Store,
} from 'lucide-react';
import { CustomerPreviewModal } from '../components/customers/CustomerPreviewModal';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  Cell,
  PieChart,
  Pie,
  Legend,
} from 'recharts';

type ModuleKey =
  | 'sales'
  | 'monthly_invoices'
  | 'returns'
  | 'inventory'
  | 'product-shops'
  | 'products'
  | 'materials'
  | 'production'
  | 'suppliers'
  | 'audit'
  | 'cheques'
  | 'expenses'
  | 'customers';

type PresetKey = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'next_year' | 'custom';

interface TabItem {
  key: ModuleKey;
  label: string;
  icon: React.ElementType;
  description: string;
}

const MODULE_TABS: TabItem[] = [
  { key: 'sales', label: 'Sales & Invoices', icon: Receipt, description: 'Revenue, payment splits, discounts, and customer credit accumulation' },
  { key: 'monthly_invoices', label: 'Monthly Invoices', icon: Calendar, description: 'Month-wise invoice report filterable by Month, Year, Town, Customer, and Sales Rep' },
  { key: 'expenses', label: 'Expenses & Operational Outflows', icon: ReceiptText, description: 'Period operational expenses, overheads, category breakdowns, and outflow ledger' },
  { key: 'cheques', label: 'Cheque Ledger', icon: FileText, description: 'Received & realized cheques, upcoming maturities, realization alerts, and bounce rates' },
  { key: 'returns', label: 'Returns & Restock', icon: RotateCcw, description: 'Restocked quantities, refund reasons, cash vs credit adjustments' },
  { key: 'inventory', label: 'Inventory & Valuation', icon: Boxes, description: 'Warehouse stock levels, cost vs retail valuation, low-stock warnings' },
  { key: 'product-shops', label: 'Product Shop Sales', icon: Store, description: 'Product-wise shop/customer quantity distribution, size breakdown, and net sales value' },
  { key: 'products', label: 'Products & SKUs', icon: ShoppingBag, description: 'Fast/slow moving garment SKUs and category sales distribution' },
  { key: 'customers', label: 'Customers & Due Balances', icon: Users, description: 'Live reconciled customer due balances, mobile contacts, addresses, and billing volume' },
  { key: 'materials', label: 'Raw Materials Ledger', icon: Layers, description: 'Fabric rolls/yards, weighted average cost, scrap and waste logs' },
  { key: 'production', label: 'Garment Production', icon: Factory, description: 'Production batches, target vs yield efficiency, material consumption' },
  { key: 'suppliers', label: 'Suppliers & GRN', icon: Building2, description: 'Inward goods received notes, purchase totals, and outstanding debt' },
  { key: 'audit', label: 'Invoice Modifications', icon: FileEdit, description: 'Modified invoice logs, cashier edit frequency, audit trail reconciliations' }
];

export const ReportsPage: React.FC = () => {
  const { user } = useAuth();
  const isRep = user?.role === 'REP';
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';

  const [searchParams, setSearchParams] = useSearchParams();

  // Read initial query params from URL (or default)
  const initialSection = (searchParams.get('section') || searchParams.get('module') || 'sales') as ModuleKey;
  const initialPreset = (searchParams.get('preset') || 'monthly') as PresetKey;
  const initialCategoryId = searchParams.get('categoryId') || 'all';
  const initialSubCategoryId = searchParams.get('subCategoryId') || 'all';
  const initialUserId = searchParams.get('userId') || searchParams.get('repUserId') || 'all';
  const initialStart = searchParams.get('startDate') || searchParams.get('from');
  const initialEnd = searchParams.get('endDate') || searchParams.get('to');

  const [activeModule, setActiveModule] = useState<ModuleKey>(() => {
    const valid = MODULE_TABS.some(t => t.key === initialSection);
    return valid ? initialSection : 'sales';
  });
  const [activePreset, setActivePreset] = useState<PresetKey>(() => {
    const validPresets = ['daily', 'weekly', 'monthly', 'yearly', 'next_year', 'custom'];
    return validPresets.includes(initialPreset) ? initialPreset : 'monthly';
  });
  const [customRange, setCustomRange] = useState<DateRange | undefined>(() => {
    if (initialStart) {
      const from = new Date(initialStart);
      const to = initialEnd ? new Date(initialEnd) : from;
      return { from, to };
    }
    return undefined;
  });
  const [showCharts, setShowCharts] = useState<boolean>(true);

  const [reportData, setReportData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingActivePdf, setDownloadingActivePdf] = useState<boolean>(false);
  const [downloadingConsolidatedPdf, setDownloadingConsolidatedPdf] = useState<boolean>(false);
  const [downloadingFinancialAuditPdf, setDownloadingFinancialAuditPdf] = useState<boolean>(false);
  const [downloadingCustomerDuesPdf, setDownloadingCustomerDuesPdf] = useState<boolean>(false);
  const [downloadingCustomersPdf, setDownloadingCustomersPdf] = useState<boolean>(false);
  const [downloadingProductShopsPdf, setDownloadingProductShopsPdf] = useState<boolean>(false);
  const [downloadingMaterialPdf, setDownloadingMaterialPdf] = useState<boolean>(false);
  const [selectedProductShopId, setSelectedProductShopId] = useState<string>(() => searchParams.get('productId') || 'ALL');
  const [collapsedProductIds, setCollapsedProductIds] = useState<Set<number>>(new Set());
  const [searchQuery, setSearchQuery] = useState<string>(() => searchParams.get('search') || '');
  const [selectedSizeFilter, setSelectedSizeFilter] = useState<string>('ALL');
  const [customerDueStatus, setCustomerDueStatus] = useState<'ALL' | 'WITH_DUE' | 'SETTLED'>(() => {
    const ds = (searchParams.get('dueStatus') || '').toUpperCase();
    return ds === 'WITH_DUE' || ds === 'SETTLED' ? ds : 'ALL';
  });
  const [customerTypeFilter, setCustomerTypeFilter] = useState<'ALL' | 'WHOLESALE' | 'RETAIL'>(() => {
    const ct = (searchParams.get('customerType') || '').toUpperCase();
    return ct === 'WHOLESALE' || ct === 'RETAIL' ? ct : 'ALL';
  });
  const [customerSortBy, setCustomerSortBy] = useState<'due_desc' | 'due_asc' | 'name_asc' | 'billed_desc'>(() => {
    const sb = (searchParams.get('sortBy') || '').toLowerCase();
    return sb === 'due_asc' || sb === 'name_asc' || sb === 'billed_desc' ? sb : 'due_desc';
  });
  const [activeChequeTab, setActiveChequeTab] = useState<'PENDING' | 'REALIZED' | 'BOUNCED' | 'ALL'>(() => {
    const t = (searchParams.get('chequeTab') || '').toUpperCase();
    return (t === 'PENDING' || t === 'REALIZED' || t === 'BOUNCED' || t === 'ALL') ? t : 'PENDING';
  });
  const [chequeDescriptionFilter, setChequeDescriptionFilter] = useState<string>(() => {
    return searchParams.get('description') || 'ALL';
  });

  // User / Sales Rep Filter & Staff Directory
  const [selectedUserId, setSelectedUserId] = useState<string>(initialUserId);
  const [staffUsers, setStaffUsers] = useState<Array<{ id: number; name: string; role?: string; email?: string }>>([]);

  // Month-wise Invoice Report Filters (defaulting to current Asia/Colombo month & year)
  const colomboMonthYear = useMemo(() => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date()).split('-');
    return {
      year: Number(parts[0]) || new Date().getFullYear(),
      month: Number(parts[1]) || (new Date().getMonth() + 1),
    };
  }, []);
  const [monthlyMonth, setMonthlyMonth] = useState<number>(colomboMonthYear.month);
  const [monthlyYear, setMonthlyYear] = useState<number>(colomboMonthYear.year);
  const [monthlyTown, setMonthlyTown] = useState<string>('all');
  const [monthlyCustomerId, setMonthlyCustomerId] = useState<string>('all');

  // Expense Primary & Sub-Category Filters & Master Categories
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(initialCategoryId);
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState<string>(initialSubCategoryId);
  const [expenseCategories, setExpenseCategories] = useState<Array<{
    id: number;
    name: string;
    parentId?: number | null;
    subCategories?: Array<{ id: number; name: string }>;
  }>>([]);

  // Quick Customer Profile Preview Modal State
  const [previewCustomer, setPreviewCustomer] = useState<any>(null);
  const [previewCustomerModalOpen, setPreviewCustomerModalOpen] = useState<boolean>(false);

  // Cheque Ledger: Searchable Customer Combobox State
  const [chequeCustomers, setChequeCustomers] = useState<Array<{
    id: number;
    name: string;
    phone?: string | null;
    city?: string | null;
  }>>([]);
  const [selectedChequeCustomerId, setSelectedChequeCustomerId] = useState<string>(() =>
    searchParams.get('section') === 'cheques' ? (searchParams.get('customerId') || '') : ''
  );

  // Fetch Staff / Sales Reps for report filtering
  useEffect(() => {
    get<any[]>('/users')
      .then((data) => setStaffUsers(Array.isArray(data) ? data : []))
      .catch(() => {
        get<any[]>('/sales-persons')
          .then((data) => setStaffUsers(Array.isArray(data) ? data : []))
          .catch(() => {});
      });
  }, []);

  // Fetch Expense Categories for category-wise report filtering
  useEffect(() => {
    get<any[]>('/expenses/categories')
      .then((data) => setExpenseCategories(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  // Fetch Customers list for Cheque Ledger customer-by-customer combobox
  useEffect(() => {
    get<any>('/customers')
      .then((res) => {
        const list = Array.isArray(res) ? res : (res?.customers || res?.data || []);
        setChequeCustomers(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, []);

  const chequeCustomerOptions: SearchableSelectOption[] = useMemo(() => {
    const sorted = [...chequeCustomers].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''))
    );
    return [
      { value: '', label: 'All Customers' },
      ...sorted.map((c) => {
        const town = c.city ? ` • ${c.city}` : '';
        const phone = c.phone ? ` (${c.phone})` : '';
        return {
          value: String(c.id),
          label: `${c.name}${town}${phone}`,
        };
      }),
    ];
  }, [chequeCustomers]);

  const selectedChequeCustomer = useMemo(() => {
    if (!selectedChequeCustomerId) return null;
    if (reportData?.selectedCustomer && String(reportData.selectedCustomer.id) === selectedChequeCustomerId) {
      return reportData.selectedCustomer;
    }
    return chequeCustomers.find((c) => String(c.id) === selectedChequeCustomerId) || null;
  }, [selectedChequeCustomerId, reportData?.selectedCustomer, chequeCustomers]);

  const expensePrimaryCategoryOptions: SearchableSelectOption[] = useMemo(() => [
    { value: 'all', label: 'All Primary Categories' },
    ...expenseCategories
      .filter((c) => !c.parentId)
      .map((c) => ({
        value: String(c.id),
        label: c.name,
      })),
  ], [expenseCategories]);

  const expenseSubCategoryOptions: SearchableSelectOption[] = useMemo(() => {
    if (selectedCategoryId !== 'all') {
      const primary = expenseCategories.find((c) => String(c.id) === selectedCategoryId);
      return [
        { value: 'all', label: 'All Sub-Categories' },
        ...(primary?.subCategories || []).map((s) => ({
          value: String(s.id),
          label: s.name,
        })),
      ];
    }
    const allSubs = expenseCategories.flatMap((c) =>
      (c.subCategories || []).map((s) => ({
        value: String(s.id),
        label: `${c.name} › ${s.name}`,
      }))
    );
    return [
      { value: 'all', label: 'All Sub-Categories' },
      ...allSubs,
    ];
  }, [expenseCategories, selectedCategoryId]);

  // Note: URL query synchronization is handled by the single authoritative useEffect below.

  const userSelectOptions: SearchableSelectOption[] = useMemo(() => [
    { value: 'all', label: 'All Users / Reps' },
    ...staffUsers
      .filter((u) => u.role !== 'SUPER_ADMIN' && !String(u.name || '').toLowerCase().includes('ayesh'))
      .map((u) => ({
        value: String(u.id),
        label: `${u.name} (${u.role || 'STAFF'})`,
      })),
  ], [staffUsers]);

  // ⭐ Interactive Financial Breakdown Audit Modal State
  const [auditModalOpen, setAuditModalOpen] = useState<boolean>(false);
  const [auditFocusMetric, setAuditFocusMetric] = useState<FinancialMetricFocus>('grossRevenue');

  // ⭐ Interactive Production Batch Summary Modal State
  const [selectedProductionBatch, setSelectedProductionBatch] = useState<any | null>(null);
  const [isProductionBatchModalOpen, setIsProductionBatchModalOpen] = useState<boolean>(false);
  const [productionStageFilter, setProductionStageFilter] = useState<string>(() => searchParams.get('stage') || 'ALL STAGES');
  const [productionProductId, setProductionProductId] = useState<string>(() =>
    searchParams.get('section') === 'production' ? (searchParams.get('productId') || 'ALL') : 'ALL'
  );
  const [finishingActionFilter, setFinishingActionFilter] = useState<'ALL' | 'IRON' | 'PACK'>('ALL');
  const [sewnStyleFilter, setSewnStyleFilter] = useState<string>('ALL');
  const [productionViewMode, setProductionViewMode] = useState<StageViewMode>(() =>
    searchParams.get('viewMode') === 'active' ? 'active' : 'all'
  );
  const isFinishingStage = useMemo(() => {
    const norm = String(productionStageFilter || '').toUpperCase().trim();
    return norm === 'FINISHING / PACKING' || norm === 'FINISHING' || norm === 'PACKING';
  }, [productionStageFilter]);
  const isSewnStage = useMemo(() => {
    return String(productionStageFilter || '').toUpperCase().trim() === 'SEWING_SEWN';
  }, [productionStageFilter]);
  const isAllStages = useMemo(() => {
    const norm = String(productionStageFilter || '').toUpperCase().trim();
    return !norm || norm === 'ALL' || norm === 'ALL STAGES';
  }, [productionStageFilter]);

  /**
   * Formats a date string or Date strictly in local YYYY-MM-DD without UTC off-by-one shifting.
   */
  const formatLocalYMD = (dt?: string | Date | null): string => {
    if (!dt) return format(new Date(), 'yyyy-MM-dd');
    const d = typeof dt === 'string' ? new Date(dt) : dt;
    if (isNaN(d.getTime())) return format(new Date(), 'yyyy-MM-dd');
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  };

  // Single authoritative URL query parameter sync across all report modules & filters.
  // Compares serialized strings before calling setSearchParams to prevent redundant history updates or param stripping.
  useEffect(() => {
    const nextParams = new URLSearchParams();
    nextParams.set('section', activeModule);
    nextParams.set('preset', activePreset);
    if (activeModule === 'expenses') {
      if (selectedCategoryId !== 'all') {
        nextParams.set('categoryId', selectedCategoryId);
      }
      if (selectedSubCategoryId !== 'all') {
        nextParams.set('subCategoryId', selectedSubCategoryId);
      }
    }
    if (activeModule === 'production') {
      if (productionStageFilter && productionStageFilter !== 'ALL STAGES') {
        nextParams.set('stage', productionStageFilter);
      }
      if (productionProductId && productionProductId !== 'ALL') {
        nextParams.set('productId', productionProductId);
      }
      if (productionViewMode === 'active') {
        nextParams.set('viewMode', 'active');
      }
    }
    if (activeModule === 'cheques') {
      if (activeChequeTab !== 'PENDING') {
        nextParams.set('chequeTab', activeChequeTab);
      }
      if (chequeDescriptionFilter && chequeDescriptionFilter !== 'ALL') {
        nextParams.set('description', chequeDescriptionFilter);
      }
      if (selectedChequeCustomerId) {
        nextParams.set('customerId', selectedChequeCustomerId);
      }
    }
    if (activeModule === 'product-shops' && selectedProductShopId !== 'ALL') {
      nextParams.set('productId', selectedProductShopId);
    }
    if (activeModule === 'customers') {
      if (customerDueStatus !== 'ALL') {
        nextParams.set('dueStatus', customerDueStatus);
      }
      if (customerTypeFilter !== 'ALL') {
        nextParams.set('customerType', customerTypeFilter);
      }
      if (customerSortBy !== 'due_desc') {
        nextParams.set('sortBy', customerSortBy);
      }
    }
    if (selectedUserId !== 'all') {
      nextParams.set('userId', selectedUserId);
    }
    if (activePreset === 'custom' && customRange?.from) {
      nextParams.set('startDate', format(customRange.from, 'yyyy-MM-dd'));
      if (customRange.to) {
        nextParams.set('endDate', format(customRange.to, 'yyyy-MM-dd'));
      }
    }
    if (searchQuery.trim()) {
      nextParams.set('search', searchQuery.trim());
    }
    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [
    activeModule,
    activePreset,
    selectedCategoryId,
    selectedSubCategoryId,
    selectedUserId,
    customRange,
    productionStageFilter,
    productionProductId,
    productionViewMode,
    activeChequeTab,
    chequeDescriptionFilter,
    selectedChequeCustomerId,
    selectedProductShopId,
    customerDueStatus,
    customerTypeFilter,
    customerSortBy,
    searchQuery,
    searchParams,
    setSearchParams,
  ]);

  const productionStageConfig = useMemo(
    () => getProductionStageConfig(productionStageFilter),
    [productionStageFilter]
  );

  const handleProductionStageChange = (stage: string) => {
    setProductionStageFilter(stage);
    setFinishingActionFilter('ALL');
    setCurrentPage(1);
  };

  const handleProductionViewModeChange = (mode: StageViewMode) => {
    setProductionViewMode(mode);
    setCurrentPage(1);
  };

  const handleOpenAudit = (metric: FinancialMetricFocus) => {
    setAuditFocusMetric(metric);
    setAuditModalOpen(true);
  };

  const visibleTabs = useMemo(() => {
    if (isRep) {
      return MODULE_TABS.filter((t) => t.key === 'sales' || t.key === 'customers');
    }
    return MODULE_TABS;
  }, [isRep]);

  useEffect(() => {
    if (isRep && activeModule !== 'sales' && activeModule !== 'customers') {
      setActiveModule('sales');
    }
  }, [isRep, activeModule]);

  // Table Pagination State (15 rows per page)
  const PAGE_SIZE = 15;
  const [currentPage, setCurrentPage] = useState<number>(1);

  /**
   * Builds query parameters for report filtering.
   * Serializes dates as YYYY-MM-DD in local time to avoid timezone offset shifts across boundaries.
   */
  const buildDateFilterParams = () => {
    const params = new URLSearchParams();
    params.set('preset', activePreset);

    if (selectedUserId !== 'all') {
      params.set('repUserId', selectedUserId);
      params.set('userId', selectedUserId);
    }

    if (activeModule === 'expenses') {
      if (selectedCategoryId !== 'all') {
        params.set('categoryId', selectedCategoryId);
      }
      if (selectedSubCategoryId !== 'all') {
        params.set('subCategoryId', selectedSubCategoryId);
      }
    }
    if (activeModule === 'production') {
      if (productionStageFilter && productionStageFilter !== 'ALL STAGES') {
        params.set('stage', productionStageFilter);
      }
      if (productionProductId && productionProductId !== 'ALL') {
        params.set('productId', productionProductId);
      }
      params.set('viewMode', productionViewMode);
    }
    if (activeModule === 'customers') {
      params.set('dueStatus', customerDueStatus);
      params.set('customerType', customerTypeFilter);
      params.set('sortBy', customerSortBy);
    }
    if (activeModule === 'product-shops') {
      if (selectedProductShopId && selectedProductShopId !== 'ALL') {
        params.set('productId', selectedProductShopId);
      }
      if (selectedSizeFilter && selectedSizeFilter !== 'ALL') {
        params.set('size', selectedSizeFilter);
      }
    }
    if (activeModule === 'monthly_invoices') {
      params.set('month', String(monthlyMonth));
      params.set('year', String(monthlyYear));
      if (monthlyTown && monthlyTown !== 'all') {
        params.set('town', monthlyTown);
      }
      if (monthlyCustomerId && monthlyCustomerId !== 'all') {
        params.set('customerId', monthlyCustomerId);
      }
    }
    if (activeModule === 'cheques' && chequeDescriptionFilter && chequeDescriptionFilter !== 'ALL') {
      params.set('description', chequeDescriptionFilter);
    }
    if (activeModule === 'cheques' && selectedChequeCustomerId) {
      params.set('customerId', selectedChequeCustomerId);
    }

    if (activePreset === 'custom' && customRange?.from) {
      const startStr = format(customRange.from, 'yyyy-MM-dd');
      const endStr = format(customRange.to || customRange.from, 'yyyy-MM-dd');
      params.set('startDate', startStr);
      params.set('endDate', endStr);
      params.set('from', startStr);
      params.set('to', endStr);
    } else if (activePreset === 'yearly') {
      const from = customRange?.from || startOfYear(new Date());
      const to = customRange?.to || endOfYear(new Date());
      const fromStr = format(from, 'yyyy-MM-dd');
      const toStr = format(to, 'yyyy-MM-dd');
      params.set('startDate', fromStr);
      params.set('endDate', toStr);
      params.set('from', fromStr);
      params.set('to', toStr);
    } else if (activePreset === 'next_year') {
      const nextYear = new Date().getFullYear() + 1;
      params.set('startDate', `${nextYear}-01-01`);
      params.set('endDate', `${nextYear}-12-31`);
      params.set('from', `${nextYear}-01-01`);
      params.set('to', `${nextYear}-12-31`);
    }
    return params;
  };

  const fetchReport = async () => {
    try {
      setLoading(true);
      const params = buildDateFilterParams();
      const endpoint =
        activeModule === 'product-shops'
          ? `/reports/product-shops?${params.toString()}`
          : `/reports/${activeModule}/data?${params.toString()}`;
      const res: any = await get(endpoint);
      if (res?.success && res?.data) {
        setReportData(res.data);
      } else {
        setReportData(null);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to fetch report data');
      setReportData(null);
    } finally {
      setLoading(false);
    }
  };

  // Convert customRange to stable timestamps for clean React dependency tracking
  const customFromTime = customRange?.from ? customRange.from.getTime() : null;
  const customToTime = customRange?.to ? customRange.to.getTime() : null;

  // Reset search query when switching domain modules, and fetch report on filter changes
  useEffect(() => {
    setSearchQuery('');
  }, [activeModule]);

  useEffect(() => {
    fetchReport();
    setCurrentPage(1);
  }, [activeModule, activePreset, selectedUserId, selectedCategoryId, selectedSubCategoryId, customFromTime, customToTime, productionStageFilter, productionProductId, productionViewMode, customerDueStatus, customerTypeFilter, customerSortBy, monthlyMonth, monthlyYear, monthlyTown, monthlyCustomerId, selectedProductShopId, chequeDescriptionFilter, selectedChequeCustomerId]);

  /**
   * Defensive Date Range Change Handler for Reports module.
   * Normalizes selected date boundaries to local start-of-day (00:00:00.000)
   * and end-of-day (23:59:59.999), preventing UTC off-by-one shifts.
   */
  const handleRangeChange = (range: DateRange | undefined) => {
    setCurrentPage(1);
    if (!range || (!range.from && !range.to)) {
      setCustomRange(undefined);
      setActivePreset('monthly');
      return;
    }
    if (range.from) {
      const normalizedFrom = startOfDay(range.from);
      const normalizedTo = range.to ? endOfDay(range.to) : undefined;
      setCustomRange({ from: normalizedFrom, to: normalizedTo });
      setActivePreset('custom');
    }
  };

  const handlePresetSelect = (preset: PresetKey) => {
    setActivePreset(preset);
    if (preset === 'yearly') {
      setCustomRange({
        from: startOfYear(new Date()),
        to: endOfYear(new Date()),
      });
    } else if (preset === 'monthly' || preset === 'daily') {
      setCustomRange(undefined);
    }
    setCurrentPage(1);
  };

  const handleTabSelect = (key: ModuleKey) => {
    setActiveModule(key);
    setCurrentPage(1);
    if (key === 'cheques') {
      setActivePreset('yearly');
      setCustomRange({
        from: startOfYear(new Date()),
        to: endOfYear(new Date()),
      });
    }
  };

  const activeTabItem = useMemo(() => {
    return visibleTabs.find((t) => t.key === activeModule) || visibleTabs[0] || MODULE_TABS[0];
  }, [activeModule, visibleTabs]);

  const moduleSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return visibleTabs.map((t) => {
      let emoji = '📊';
      if (t.key === 'expenses') emoji = '💸';
      else if (t.key === 'returns') emoji = '🔄';
      else if (t.key === 'cheques') emoji = '📑';
      else if (t.key === 'inventory') emoji = '📦';
      else if (t.key === 'product-shops') emoji = '🏪';
      else if (t.key === 'products') emoji = '🏷️';
      else if (t.key === 'materials') emoji = '🧵';
      else if (t.key === 'production') emoji = '⚙️';
      else if (t.key === 'suppliers') emoji = '🏢';
      else if (t.key === 'audit') emoji = '📝';
      else if (t.key === 'customers') emoji = '👥';

      const Icon = t.icon;
      return {
        value: t.key,
        label: `${emoji} ${t.label}`,
        icon: <Icon className="size-4 shrink-0 text-slate-500" />,
      };
    });
  }, [visibleTabs]);

  // 1. Tab-Specific Granular PDF Export (Date Filter Bar)
  const handleDownloadActivePdf = async () => {
    try {
      setDownloadingActivePdf(true);
      const params = buildDateFilterParams();
      if (activeModule === 'production') {
        if (productionStageFilter && productionStageFilter !== 'ALL STAGES') {
          params.set('stage', productionStageFilter);
        }
        if (productionProductId && productionProductId !== 'ALL') {
          params.set('productId', productionProductId);
        }
        params.set('viewMode', productionViewMode);
        params.set('mode', productionViewMode === 'active' ? 'current' : 'all');
      }
      if (isSizeFilterSupported && selectedSizeFilter !== 'ALL') {
        params.set('size', selectedSizeFilter);
      }
      if (activeModule === 'cheques' && searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }
      const dateTag = formatLocalYMD(reportData?.dateFilter?.startDate);

      const defaultFilename = `reliance-${activeModule}-report-${dateTag}.pdf`;
      await downloadBlob(`/reports/${activeModule}/pdf?${params.toString()}`, defaultFilename);
      toast.success(`${activeTabItem.label} PDF report exported successfully!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download module PDF report');
    } finally {
      setDownloadingActivePdf(false);
    }
  };

  // 1b. Client-side Customer-Scoped Cheque Ledger Corporate Monochrome PDF Export
  const handleDownloadChequesPdf = async () => {
    try {
      setDownloadingActivePdf(true);
      if (!reportData) return;

      const rawItems =
        activeChequeTab === 'PENDING'
          ? (reportData.pendingCheques || [])
          : activeChequeTab === 'REALIZED'
          ? (reportData.realizedCheques || [])
          : activeChequeTab === 'BOUNCED'
          ? (reportData.bouncedCheques || [])
          : (reportData.tableItems || []);

      const q = searchQuery.trim().toLowerCase();
      const filteredItems = q
        ? rawItems.filter((row: any) =>
            Object.values(row).some((val) => String(val || '').toLowerCase().includes(q))
          )
        : rawItems;

      const filterNotes: string[] = [];
      if (activeChequeTab !== 'ALL') {
        filterNotes.push(activeChequeTab === 'BOUNCED' ? 'RETURNED' : activeChequeTab);
      }
      if (chequeDescriptionFilter && chequeDescriptionFilter !== 'ALL') {
        filterNotes.push(chequeDescriptionFilter === '__EMPTY__' ? 'No Description' : chequeDescriptionFilter);
      }
      if (q) {
        filterNotes.push(`Search: "${searchQuery.trim()}"`);
      }

      await generateChequeLedgerPdf(
        {
          summary: chequeDisplaySummary,
          tableItems: filteredItems,
          dateFilter: reportData.dateFilter,
          selectedCustomer: selectedChequeCustomer,
        },
        {
          dateRangeLabel: formattedSelectedBadge,
          filterNote: filterNotes.length > 0 ? filterNotes.join(' • ') : undefined,
          selectedCustomer: selectedChequeCustomer,
          generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined,
        }
      );

      toast.success(
        selectedChequeCustomer
          ? `Downloaded Cheque Ledger PDF for ${selectedChequeCustomer.name}`
          : 'Cheque Ledger PDF downloaded successfully!'
      );
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate Cheque Ledger PDF');
    } finally {
      setDownloadingActivePdf(false);
    }
  };

  // 2. Full Consolidated Master Report PDF Export (Top Header Action)
  const handleDownloadConsolidatedPdf = async () => {
    try {
      setDownloadingConsolidatedPdf(true);
      const params = buildDateFilterParams();
      const dateTag = formatLocalYMD(reportData?.dateFilter?.startDate);

      const defaultFilename = `reliance-consolidated-master-report-${dateTag}.pdf`;
      await downloadBlob(`/reports/consolidated/pdf?${params.toString()}`, defaultFilename);
      toast.success('Official Consolidated Master Audit PDF exported successfully!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to download consolidated master report');
    } finally {
      setDownloadingConsolidatedPdf(false);
    }
  };

  // 2b. Dedicated Master Financial Audit & Waterfall PDF Export (Sales Module Specific)
  const handleDownloadFinancialAuditPdf = async () => {
    try {
      setDownloadingFinancialAuditPdf(true);
      const params = buildDateFilterParams();
      const dateTag = formatLocalYMD(reportData?.dateFilter?.startDate);

      const defaultFilename = `reliance-master-financial-audit-${dateTag}.pdf`;
      await downloadBlob(`/reports/financial-audit/pdf?${params.toString()}`, defaultFilename);
      toast.success('Master Financial Audit PDF exported successfully!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to download Master Financial Audit PDF');
    } finally {
      setDownloadingFinancialAuditPdf(false);
    }
  };

  // 3. Outstanding Customer Dues PDF Export (Sales Module Specific)
  const handleDownloadCustomerDuesPdf = async () => {
    try {
      setDownloadingCustomerDuesPdf(true);
      const invoices = reportData?.tableItems || [];
      const dateRangeLabel = formattedSelectedBadge;
      await generateCustomerDuesPdf(invoices, {
        dateRangeLabel,
        generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined,
      });
      toast.success('Customer Dues PDF generated and downloaded successfully!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate Customer Dues PDF');
    } finally {
      setDownloadingCustomerDuesPdf(false);
    }
  };

  /**
   * Generates the Corporate Monochrome A4 PDF for the Product Shop Distribution report.
   * Exports 100% of filtered product groups (ignoring UI pagination) with period & product metadata.
   */
  const handleDownloadProductShopsPdf = async () => {
    try {
      setDownloadingProductShopsPdf(true);
      if (!reportData) return;
      if (filteredProductGroups.length === 0) {
        toast.error('No shop distribution records found to export');
        return;
      }
      const isAllProducts = selectedProductShopId === 'ALL';
      const selectedProductName = isAllProducts
        ? 'All Products'
        : (reportData?.productsList || []).find((p: any) => String(p.id) === selectedProductShopId)?.name ||
          reportData?.summary?.selectedProductName ||
          'Selected Product';

      await generateProductShopDistributionPdf(filteredProductGroups, {
        dateRangeLabel: formattedSelectedBadge,
        productName: selectedProductName,
        sizeFilter: selectedSizeFilter,
        generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined,
      });
      toast.success('Product Shop Distribution PDF downloaded successfully!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate Product Shop Distribution PDF');
    } finally {
      setDownloadingProductShopsPdf(false);
    }
  };

  /**
   * Exports Product-Wise Shop Distribution grouped by Product as a native `.xlsx` workbook
   * with Product Subtotal rows, Grand Total row, auto-fit column widths, and string-locked cells.
   */
  const handleExportProductShopsExcel = () => {
    try {
      if (filteredProductGroups.length === 0) {
        toast.error('No shop distribution records found to export');
        return;
      }
      const headers = [
        'Product',
        'Style Code',
        'Shop / Customer',
        'Sale Date',
        'Town',
        'Phone',
        'Invoices',
        'Size Breakdown',
        'Sold Qty',
        'Returned Qty',
        'Net Qty',
        'Share %',
        'Net Value (Rs.)',
      ];

      const rows: any[][] = [];
      let grandSold = 0;
      let grandRet = 0;
      let grandNet = 0;
      let grandVal = 0;

      for (const group of filteredProductGroups) {
        for (const s of group.shops || []) {
          const sold = Number(s.soldQty || 0);
          const ret = Number(s.returnedQty || 0);
          const net = Number(s.netQty || 0);
          const val = Number(s.netValue || 0);
          // Prefer per-date quantity/return breakdown text (string-locked in Excel) with safe fallback
          const saleDateStr =
            String(s.dateBreakdownText || '').trim() ||
            (Array.isArray(s.saleDates) && s.saleDates.length > 0
              ? s.saleDates.join(', ')
              : String(s.saleDateText || s.lastPurchaseDate || '-'));
          grandSold += sold;
          grandRet += ret;
          grandNet += net;
          grandVal += val;

          rows.push([
            String(group.productName || '-'),
            String(group.styleCode || '-'),
            String(s.shopName || 'Walk-in Customer'),
            saleDateStr,
            String(s.town || '-'),
            String(s.phone || '-'),
            String(Array.isArray(s.invoiceNumbers) ? s.invoiceNumbers.join(', ') : ''),
            String(s.sizeBreakdownText || '-'),
            sold,
            ret,
            net,
            `${Number(s.sharePercent || 0).toFixed(1)}%`,
            val,
          ]);
        }

        // Product Subtotal row
        rows.push([
          `Subtotal: ${group.productName}`,
          '',
          `${group.totalShops} ${group.totalShops === 1 ? 'Shop' : 'Shops'}`,
          '',
          '',
          '',
          `${group.totalInvoices} Inv`,
          '',
          Number(group.totalSoldQty || 0),
          Number(group.totalReturnedQty || 0),
          Number(group.totalNetQty || 0),
          '100.0%',
          Number(group.totalNetValue || 0),
        ]);
      }

      const footerRow = [
        `GRAND TOTAL (${filteredProductGroups.length} Products)`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        grandSold,
        grandRet,
        grandNet,
        '100.0%',
        grandVal,
      ];

      const startTag = formatLocalYMD(reportData?.dateFilter?.startDate);
      const endTag = reportData?.dateFilter?.endDate ? formatLocalYMD(reportData.dateFilter.endDate) : startTag;

      exportToXlsx({
        filename: `Product_Shop_Distribution_${startTag}_to_${endTag}.xlsx`,
        sheetName: 'Shop Distribution',
        headers,
        rows,
        footerRow,
        textColumns: [0, 1, 2, 3, 4, 5, 6, 7, 11],
        integerColumns: [8, 9, 10],
        currencyColumns: [12],
        minColWidths: [24, 14, 24, 28, 14, 14, 24, 22, 10, 12, 10, 10, 16],
      });
      toast.success(`Shop Distribution Excel exported (${filteredProductGroups.length} products)!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export Shop Distribution Excel');
    }
  };

  /**
   * 4. Date-Range Invoices Native .xlsx Export (Sales Module Specific)
   * Generates a real .xlsx workbook with content-aware column widths, string-typed
   * phone/invoice cells (preventing 7.71E+08 scientific notation), and currency formatting.
   */
  const handleExportInvoicesExcel = () => {
    try {
      const rawInvoices = (reportData?.tableItems || []).filter((inv: any) =>
        selectedSizeFilter === 'ALL' ? true : rowMatchesSize(inv, selectedSizeFilter)
      );
      const invoices = rawInvoices.filter(
        (inv: any) => !inv.isReturnBill && Number(inv.totalAmount || 0) >= 0
      );
      const returnItems = reportData?.returnItems || [];
      if (!invoices.length && !returnItems.length) {
        toast.error('No invoices found to export for the selected date range');
        return;
      }

      const headers = [
        'Invoice No',
        'Date & Time',
        'Type (Retail / Wholesale)',
        'Customer Name',
        'Customer Phone',
        'Customer Address',
        'Items & Quantities',
        'Sub Total (Rs.)',
        'Discount (Rs. / %)',
        'Returned Amount (Rs.)',
        'Net Total (Rs.)',
        'Paid Amount (Rs.)',
        'Payment Method(s)',
        'Balance Due (Rs.)',
        'Sales Rep',
        'Status',
      ];

      let sumSubTotal = 0;
      let sumDiscount = 0;
      let sumReturns = 0;
      let sumNetTotal = 0;
      let sumPaid = 0;
      let sumDue = 0;

      const dataRows = invoices.map((inv: any) => {
        const isReturnBill = Boolean(inv.isReturnBill || Number(inv.totalAmount || 0) < 0);
        const sub = Number(inv.subtotal || 0);
        const disc = Number(inv.discount || 0);
        const ret = Number(inv.returnedAmount || 0);
        const net = Number(inv.totalAmount || 0);
        const paid = isReturnBill ? 0 : Number(inv.paidAmount || 0);
        const due = isReturnBill ? 0 : Math.max(0, Number(inv.dueAmount || 0));

        sumSubTotal += sub;
        sumDiscount += disc;
        sumReturns += ret;
        sumNetTotal += net;
        sumPaid += paid;
        sumDue += due;

        const dateStr = inv.createdAt ? formatColomboDateTime(inv.createdAt) : '-';

        const invType = inv.orderType || inv.source || 'Retail';
        const custName = inv.customerName || inv.customer?.name || 'Walk-in Customer';
        const custPhone = inv.customerPhone || inv.customer?.phone || '-';
        const custAddr =
          inv.customerAddress ||
          inv.customerCity ||
          (inv.customer?.address ? [inv.customer.address, inv.customer.city].filter(Boolean).join(', ') : '-');
        const itemsQty = inv.itemsDetail || (inv.itemCount ? `${inv.itemCount} item(s)` : '-');
        const discValue: string | number =
          inv.discountType === 'PERCENT' || inv.discountType === 'PERCENTAGE'
            ? `${disc.toFixed(2)} (${inv.discountPercent || ''}%)`
            : disc;
        const payMethods = inv.paymentMethods || inv.paymentMethod || 'CASH';
        const repName = inv.salesRep || inv.user?.name || '-';
        const invStatus = String(inv.status || 'COMPLETED').toUpperCase();

        return [
          String(inv.invoiceNumber || ''),
          String(dateStr),
          String(invType),
          String(custName),
          String(custPhone),
          String(custAddr),
          String(itemsQty),
          sub,
          discValue,
          ret,
          net,
          paid,
          String(payMethods),
          due,
          String(repName),
          String(invStatus),
        ];
      });

      // Bottom Summary / Totals Row reconciled with Sales & Revenue Report summary
      const reconciledNetTotal = reportData?.summary?.netSales ?? sumNetTotal;
      const reconciledPaid = reportData?.summary?.totalPaid ?? sumPaid;
      const reconciledDue = reportData?.summary?.totalDue ?? Math.max(0, Math.round((reconciledNetTotal - reconciledPaid) * 100) / 100);
      const totalsRow = [
        `TOTALS (${invoices.length} Sales Invoices)`,
        '',
        '',
        '',
        '',
        '',
        '',
        sumSubTotal,
        sumDiscount,
        reportData?.summary?.totalReturns ?? sumReturns,
        reconciledNetTotal,
        reconciledPaid,
        '',
        reconciledDue,
        '',
        '',
      ];

      // Append separate Sales Returns & Credit Notes section if returns exist
      const exportRows: any[][] = [...dataRows];
      if (returnItems.length > 0) {
        exportRows.push([]);
        exportRows.push(['SALES RETURNS & CREDIT NOTES (DEDUCTIONS)', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
        exportRows.push(['Return Inv #', 'Date', 'Type', 'Customer Name', 'Customer Phone', '', 'Reason', '', '', 'Return Amount (Rs.)', '', '', '', '', 'Sales Rep', 'Role']);
        for (const ret of returnItems) {
          exportRows.push([
            String(ret.invoiceNumber || ''),
            String(ret.dateYmd || formatLocalYMD(ret.createdAt)),
            ret.type === 'RETURN_BILL' ? 'Return Bill' : 'Item Return',
            String(ret.customerName || 'Walk-in Customer'),
            String(ret.customerPhone || '-'),
            '',
            String(ret.reason || 'Return'),
            0,
            0,
            Number(ret.returnAmount || 0),
            0,
            0,
            '',
            0,
            String(ret.salesRep || '-'),
            String(ret.userRole || 'SYSTEM'),
          ]);
        }
      }

      const startTag = formatLocalYMD(reportData?.dateFilter?.startDate);
      const endTag = reportData?.dateFilter?.endDate
        ? formatLocalYMD(reportData.dateFilter.endDate)
        : startTag;

      exportToXlsx({
        filename: `Invoices_Report_${startTag}_to_${endTag}.xlsx`,
        sheetName: 'Invoices Report',
        headers,
        rows: exportRows,
        footerRow: totalsRow,
        textColumns: [0, 1, 2, 3, 4, 5, 6, 12, 14, 15],
        currencyColumns: [7, 8, 9, 10, 11, 13],
        minColWidths: [16, 22, 22, 24, 18, 26, 28, 16, 18, 18, 16, 16, 18, 16, 18, 14],
      });
      toast.success(`Invoices Excel exported successfully (${invoices.length} invoices)!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export Invoices Excel sheet');
    }
  };

  /**
   * 4b. Month-wise Invoice Report Native .xlsx Export
   * Exports all 11 financial columns with Asia/Colombo date formatting and reconciled totals.
   */
  const handleExportMonthlyInvoicesExcel = () => {
    try {
      const invoices = reportData?.tableItems || [];
      if (!invoices.length) {
        toast.error('No invoices found for the selected month');
        return;
      }

      const headers = [
        'Invoice #',
        'Date',
        'Town',
        'Customer / Shop',
        'Rep / Role',
        'Subtotal (Rs.)',
        'Discount (Rs.)',
        'Returns (Rs.)',
        'Net Amount (Rs.)',
        'Paid Amount (Rs.)',
        'Outstanding Due (Rs.)',
      ];

      let sumSubtotal = 0;
      let sumDiscount = 0;
      let sumReturns = 0;

      const dataRows = invoices.map((inv: any) => {
        const isReturnBill = Boolean(inv.isReturnBill || Number(inv.totalAmount || 0) < 0);
        const sub = Number(inv.subtotal || 0);
        const disc = Number(inv.discount || 0);
        const ret = Number(inv.returnedAmount || 0);
        const net = Number(inv.totalAmount || 0);
        const paid = isReturnBill ? 0 : Number(inv.paidAmount || 0);
        const due = isReturnBill ? 0 : Math.max(0, Number(inv.dueAmount || 0));

        sumSubtotal += sub;
        sumDiscount += disc;
        sumReturns += ret;

        return [
          String(inv.invoiceNumber || ''),
          String(inv.dateYmd || formatLocalYMD(inv.createdAt)),
          String(inv.town || inv.customer?.city || inv.customer?.address || 'Unassigned'),
          String(inv.customerName || 'Walk-in Customer'),
          String(inv.repRoleLabel || `${inv.salesRep || '-'} (${inv.userRole || 'SYSTEM'})`),
          sub,
          disc,
          ret,
          net,
          paid,
          due,
        ];
      });

      const reconciledNet = reportData?.summary?.netSales ?? 0;
      const reconciledPaid = reportData?.summary?.totalPaid ?? 0;
      const reconciledDue = reportData?.summary?.totalDue ?? Math.max(0, reconciledNet - reconciledPaid);

      const totalsRow = [
        `TOTALS (${invoices.length} Invoices)`,
        '',
        '',
        '',
        '',
        sumSubtotal,
        sumDiscount,
        reportData?.summary?.totalReturns ?? sumReturns,
        reconciledNet,
        reconciledPaid,
        reconciledDue,
      ];

      const monthPad = String(monthlyMonth).padStart(2, '0');
      exportToXlsx({
        filename: `Monthly_Invoices_${monthlyYear}-${monthPad}.xlsx`,
        sheetName: `Invoices ${monthlyYear}-${monthPad}`,
        headers,
        rows: dataRows,
        footerRow: totalsRow,
        textColumns: [0, 1, 2, 3, 4],
        currencyColumns: [5, 6, 7, 8, 9, 10],
        minColWidths: [14, 14, 18, 24, 22, 15, 14, 14, 16, 16, 18],
      });
      toast.success(`Monthly Invoices Excel exported (${invoices.length} invoices)!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export Monthly Invoices Excel');
    }
  };

  /**
   * Generates executive Material or Garment Production Audit PDF using jspdf-autotable
   * matching the exact monochrome audit layout and date range filtering.
   */
  const handleDownloadMaterialPdf = async () => {
    try {
      setDownloadingMaterialPdf(true);
      if (!reportData) return;
      if (activeModule === 'production') {
        if (isSewnStage) {
          const startYmd = formatLocalYMD(reportData.dateFilter?.startDate);
          const endYmd = formatLocalYMD(reportData.dateFilter?.endDate);
          const styleLabel =
            sewnStyleFilter === 'ALL'
              ? 'All Styles'
              : sewnStyleOptions.find((o) => o.value === sewnStyleFilter)?.label || 'All Styles';
          await generateDailySewnOutputPdf(
            filteredRows,
            sewnKPIs || {
              totalSewnQty: 0,
              totalEntries: filteredRows.length,
              activeDaysCount: 0,
              uniqueStylesCount: 0,
              uniqueBatchesCount: 0,
            },
            { startDate: startYmd, endDate: endYmd, styleLabel },
            user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined
          );
          toast.success('Daily Sewn Output PDF downloaded successfully!');
          return;
        }
        const selectedProdName =
          productionProductId !== 'ALL'
            ? reportData?.selectedProductName ||
              (reportData?.productsList || []).find((p: any) => String(p.id) === productionProductId)?.name ||
              'Selected Product'
            : 'All Products';
        const prodSlug =
          productionProductId !== 'ALL'
            ? `-${selectedProdName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
            : '';
        const baseDynamicFilename = buildProductionExportFilename(
          productionStageFilter,
          productionViewMode,
          reportData.dateFilter?.startDate,
          reportData.dateFilter?.endDate,
          'pdf'
        );
        const dynamicFilename = prodSlug
          ? baseDynamicFilename.replace(/\.pdf$/i, `${prodSlug}.pdf`)
          : baseDynamicFilename;
        await generateGarmentProductionPdf(
          {
            ...reportData,
            tableItems: filteredRows,
          },
          {
            dateRangeLabel: formattedSelectedBadge,
            generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined,
            stageFilter: productionStageFilter,
            viewMode: productionViewMode,
            productName: selectedProdName,
            filename: dynamicFilename,
          }
        );
        toast.success('Garment Production PDF generated and downloaded successfully!');
      } else {
        await generateMaterialProductionPdf(reportData, {
          dateRangeLabel: formattedSelectedBadge,
          generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : undefined,
        });
        toast.success('Material & Production PDF generated and downloaded successfully!');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate PDF');
    } finally {
      setDownloadingMaterialPdf(false);
    }
  };

  /**
   * Exports raw material inventory, cutting consumption vs remaining balance,
   * unit valuation, and scrap/waste logs as a native `.xlsx` workbook.
   */
  const handleExportMaterialsExcel = () => {
    try {
      const items = reportData?.tableItems || [];
      if (!items.length) {
        toast.error('No material data found to export for the selected date range');
        return;
      }

      const headers = [
        'Material Code',
        'Material Name',
        'Unit of Measure',
        'Current Stock',
        'Period Cut Qty',
        'Remaining Balance',
        'Scrap / Waste Qty',
        'Unit Cost Avg (Rs.)',
        'Stock Valuation (Rs.)',
        'Alert Threshold',
        'Status',
      ];

      let sumStock = 0;
      let sumCut = 0;
      let sumRemaining = 0;
      let sumWaste = 0;
      let sumValuation = 0;

      const rows = items.map((m: any) => {
        const stock = Math.max(0, Number(m.currentStock || 0));
        const cut = Number(m.cutAmount ?? m.periodUsage ?? 0);
        const remaining = Math.max(0, Number(m.remainingAmount ?? m.currentStock ?? 0));
        const waste = Number(m.wasteAmount ?? m.periodScrap ?? 0);
        const unitCost = Number(m.unitCostAverage || 0);
        const val = Math.max(0, Number(m.totalValuation ?? (stock * unitCost)));

        sumStock += stock;
        sumCut += cut;
        sumRemaining += remaining;
        sumWaste += waste;
        sumValuation += val;

        return [
          String(m.code || ''),
          String(m.name || ''),
          String(m.unit || 'METERS'),
          stock,
          cut,
          remaining,
          waste,
          unitCost,
          val,
          Number(m.alertThreshold || 0),
          String(m.status || 'Optimal'),
        ];
      });

      const totalsRow = [
        `TOTALS (${items.length} Materials)`,
        '',
        '',
        sumStock,
        sumCut,
        sumRemaining,
        sumWaste,
        '',
        sumValuation,
        '',
        '',
      ];

      const startTag = formatLocalYMD(reportData?.dateFilter?.startDate);
      const endTag = reportData?.dateFilter?.endDate
        ? formatLocalYMD(reportData.dateFilter.endDate)
        : startTag;

      exportToXlsx({
        filename: `Raw_Materials_Report_${startTag}_to_${endTag}.xlsx`,
        sheetName: 'Raw Materials',
        headers,
        rows,
        footerRow: totalsRow,
        textColumns: [0, 1, 2, 10],
        currencyColumns: [3, 4, 5, 6, 7, 8, 9],
        minColWidths: [16, 26, 16, 16, 16, 18, 16, 18, 20, 16, 14],
      });
      toast.success(`Materials Excel exported successfully (${items.length} materials)!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export Materials Excel sheet');
    }
  };

  const summary = reportData?.summary || {};

  // Recalculate Cheque Ledger KPIs & tab counts live when free-text searchQuery is active
  const chequeDisplaySummary = useMemo(() => {
    if (activeModule !== 'cheques' || !reportData) return summary;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary;

    const allItems: any[] = Array.isArray(reportData.tableItems) ? reportData.tableItems : [];
    const matching = allItems.filter((row: any) =>
      Object.values(row).some((val) => String(val || '').toLowerCase().includes(q))
    );

    let totalPendingAmount = 0;
    let pendingCount = 0;
    let totalRealizedAmount = 0;
    let realizedCount = 0;
    let totalBouncedAmount = 0;
    let bounceCount = 0;
    let overdueCount = 0;
    let overdueAmount = 0;

    for (const item of matching) {
      const amt = Number(item.amount) || 0;
      const st = String(item.status || '').toUpperCase();
      if (st === 'PENDING') {
        pendingCount += 1;
        totalPendingAmount += amt;
        if (item.maturityAlert === 'OVERDUE') {
          overdueCount += 1;
          overdueAmount += amt;
        }
      } else if (st === 'CLEARED') {
        realizedCount += 1;
        totalRealizedAmount += amt;
      } else if (st === 'BOUNCED') {
        bounceCount += 1;
        totalBouncedAmount += amt;
      }
    }

    return {
      ...summary,
      totalChequesCount: matching.length,
      totalPendingAmount: Math.round(totalPendingAmount * 100) / 100,
      pendingCount,
      totalRealizedAmount: Math.round(totalRealizedAmount * 100) / 100,
      realizedCount,
      totalBouncedAmount: Math.round(totalBouncedAmount * 100) / 100,
      bounceCount,
      overdueCount,
      overdueAmount: Math.round(overdueAmount * 100) / 100,
    };
  }, [activeModule, reportData, summary, searchQuery]);

  const chequeDescriptionOptions = useMemo<SearchableSelectOption[]>(() => {
    if (activeModule !== 'cheques') return [];
    const tags: Array<{ label: string; count: number; totalAmount: number }> =
      Array.isArray(reportData?.descriptionTags) ? reportData.descriptionTags : [];
    const emptyCount = Number(reportData?.emptyDescriptionCount || 0);

    const opts: SearchableSelectOption[] = [
      { value: 'ALL', label: `All Descriptions (${summary.totalChequesCount || 0})` },
    ];
    if (emptyCount > 0) {
      opts.push({ value: '__EMPTY__', label: `No Description (${emptyCount})` });
    }
    for (const tag of tags) {
      opts.push({
        value: tag.label,
        label: `${tag.label} (${tag.count})`,
      });
    }
    return opts;
  }, [activeModule, reportData, summary.totalChequesCount]);
  const allRows: any[] = useMemo(() => {
    if (activeModule === 'cheques' && reportData) {
      const rawCheques =
        activeChequeTab === 'PENDING'
          ? (reportData.pendingCheques || [])
          : activeChequeTab === 'REALIZED'
          ? (reportData.realizedCheques || [])
          : activeChequeTab === 'BOUNCED'
          ? (reportData.bouncedCheques || [])
          : (reportData.tableItems || []);
      return [...rawCheques].sort((a: any, b: any) => {
        const tA = a.chequeDate && a.chequeDate !== '-' ? new Date(a.chequeDate).getTime() : Infinity;
        const tB = b.chequeDate && b.chequeDate !== '-' ? new Date(b.chequeDate).getTime() : Infinity;
        const safeA = isNaN(tA) ? Infinity : tA;
        const safeB = isNaN(tB) ? Infinity : tB;
        if (safeA !== safeB) return safeA - safeB;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
      });
    }
    if (activeModule === 'production') {
      if (isSewnStage && Array.isArray(reportData?.sewnLogItems)) {
        return reportData.sewnLogItems;
      }
      if (isFinishingStage && Array.isArray(reportData?.finishingItems)) {
        return reportData.finishingItems;
      }
      if (isAllStages && Array.isArray(reportData?.finishingItems)) {
        return buildUnifiedAllStagesRows(reportData?.tableItems || [], reportData.finishingItems);
      }
      if (reportData?.tableItems) {
        return reportData.tableItems || [];
      }
    }
    return reportData?.tableItems || [];
  }, [reportData, activeModule, activeChequeTab, productionStageFilter, productionViewMode, isFinishingStage, isSewnStage, isAllStages]);

  /**
   * Exports Garment Production Report as a native `.xlsx` workbook using the active stage's
   * dynamic columns and totals summary row (excluding Yield % and Scrap Returned).
   */
  const handleExportProductionExcel = () => {
    try {
      const items = filteredRows || [];
      if (!items.length) {
        toast.error('No production records found to export for the selected date range');
        return;
      }

      if (isSewnStage) {
        const startYmd = formatLocalYMD(reportData?.dateFilter?.startDate);
        const endYmd = formatLocalYMD(reportData?.dateFilter?.endDate);
        const styleLabel =
          sewnStyleFilter === 'ALL'
            ? 'All Styles'
            : sewnStyleOptions.find((o) => o.value === sewnStyleFilter)?.label || 'All Styles';
        exportDailySewnExcel(items, { startDate: startYmd, endDate: endYmd, styleLabel });
        toast.success(`Daily Sewn Output Excel exported (${items.length} entries)!`);
        return;
      }

      if (isFinishingStage) {
        const headers = ['Date', 'Time', 'Garment / Style', 'SKU', 'Action', 'Ironed (Pcs)', 'Packed (Pcs)', 'Total Qty (Pcs)'];
        const rows = items.map((row: any) => [
          String(row.dateDisplay || (row.date ? formatLocalYMD(row.date) : '')),
          String(row.timeDisplay || ''),
          String(row.productName || 'Garment'),
          String(row.sku || ''),
          String(row.actionType || 'IRON').toUpperCase(),
          Number(row.ironedQty || 0),
          Number(row.packedQty || 0),
          Number(row.quantity || 0),
        ]);

        const sumIroned = items.reduce((acc: number, r: any) => acc + Number(r.ironedQty || 0), 0);
        const sumPacked = items.reduce((acc: number, r: any) => acc + Number(r.packedQty || 0), 0);
        const sumTotal = items.reduce((acc: number, r: any) => acc + Number(r.quantity || 0), 0);
        const totalsRow = ['TOTAL', '', `${items.length} Records`, '', '', sumIroned, sumPacked, sumTotal];

        const dynamicExcelFilename = buildProductionExportFilename(
          productionStageFilter,
          productionViewMode,
          reportData?.dateFilter?.startDate,
          reportData?.dateFilter?.endDate,
          'xlsx'
        );

        exportToXlsx({
          filename: dynamicExcelFilename,
          sheetName: 'Finishing & Packing',
          headers,
          rows,
          footerRow: totalsRow,
          textColumns: [0, 1, 2, 3, 4],
          integerColumns: [5, 6, 7],
          minColWidths: [14, 12, 26, 16, 12, 14, 14, 16],
        });
        toast.success('Production Report (Finishing / Packing) exported to Excel!');
        return;
      }

      const cols = productionStageConfig.columns;
      const headers = cols.map((c) => c.header);
      const textColumns: number[] = [];
      const currencyColumns: number[] = [];
      const integerColumns: number[] = [];

      cols.forEach((col, idx) => {
        if (col.isNumeric && col.getNumericValue) {
          const unitStr = String(col.unit || '').toLowerCase();
          if (unitStr.includes('yard') || unitStr.includes('meter')) {
            currencyColumns.push(idx);
          } else {
            integerColumns.push(idx);
          }
        } else {
          textColumns.push(idx);
        }
      });

      const rows = items.map((row: any) =>
        cols.map((col) => {
          if (col.isNumeric && col.getNumericValue) {
            return Number(col.getNumericValue(row) || 0);
          }
          return String(col.getValue(row) ?? '');
        })
      );

      const batchOnlyItems = items.filter((r: any) => r?.rowType !== 'FINISHING');
      const finishingOnlyItems = items.filter((r: any) => r?.rowType === 'FINISHING');
      const finIronSum = finishingOnlyItems.reduce((acc: number, r: any) => acc + Number(r.ironedQty || 0), 0);
      const finPackSum = finishingOnlyItems.reduce((acc: number, r: any) => acc + Number(r.packedQty || 0), 0);

      const totalsRow = cols.map((col, idx) => {
        if (idx === 0) return 'TOTAL';
        if (col.isNumeric && col.getNumericValue) {
          if (isAllStages && col.key === 'finishedQty') {
            return `Ironed: ${finIronSum} | Packed: ${finPackSum}`;
          }
          return batchOnlyItems.reduce((acc: number, r: any) => acc + col.getNumericValue!(r), 0);
        }
        if (col.key === 'status') {
          return finishingOnlyItems.length > 0
            ? `${batchOnlyItems.length} Batches • ${finishingOnlyItems.length} Fin.`
            : `${batchOnlyItems.length} Batches`;
        }
        return '';
      });

      const prodSlug =
        productionProductId !== 'ALL' && reportData?.selectedProductName
          ? `-${String(reportData.selectedProductName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
          : '';
      const baseExcelFilename = buildProductionExportFilename(
        productionStageFilter,
        productionViewMode,
        reportData?.dateFilter?.startDate,
        reportData?.dateFilter?.endDate,
        'xlsx'
      );
      const dynamicExcelFilename = prodSlug
        ? baseExcelFilename.replace(/\.xlsx$/i, `${prodSlug}.xlsx`)
        : baseExcelFilename;

      exportToXlsx({
        filename: dynamicExcelFilename,
        sheetName: productionStageConfig.stageLabel || 'Production',
        headers,
        rows,
        footerRow: totalsRow,
        textColumns,
        currencyColumns,
        integerColumns,
      });
      toast.success(`Production Report (${productionStageConfig.stageLabel}) exported to Excel!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export Production Excel');
    }
  };

  /**
   * Exports the active Cheque Portfolio tab as a native `.xlsx` workbook
   * with string-locked cheque/invoice/phone columns and formatted LKR amounts.
   */
  const handleExportChequesExcel = () => {
    if (!reportData) return;
    const rawItems = activeModule === 'cheques'
      ? (activeChequeTab === 'PENDING'
          ? (reportData.pendingCheques || [])
          : activeChequeTab === 'REALIZED'
          ? (reportData.realizedCheques || [])
          : activeChequeTab === 'BOUNCED'
          ? (reportData.bouncedCheques || [])
          : (reportData.tableItems || []))
      : (reportData.tableItems || []);

    const q = searchQuery.trim().toLowerCase();
    const filteredRaw = q
      ? rawItems.filter((row: any) =>
          Object.values(row).some((val) => String(val || '').toLowerCase().includes(q))
        )
      : rawItems;

    const items = [...filteredRaw].sort((a: any, b: any) => {
      const tA = a.chequeDate && a.chequeDate !== '-' ? new Date(a.chequeDate).getTime() : Infinity;
      const tB = b.chequeDate && b.chequeDate !== '-' ? new Date(b.chequeDate).getTime() : Infinity;
      const safeA = isNaN(tA) ? Infinity : tA;
      const safeB = isNaN(tB) ? Infinity : tB;
      if (safeA !== safeB) return safeA - safeB;
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    });

    if (!items.length) {
      toast.error('No cheque records found to export');
      return;
    }

    const headers = ['Cheque Number', 'Bank', 'Maturity Date', 'Invoice', 'Customer', 'Phone', 'Description', 'Amount (Rs.)', 'Status', 'Maturity Alert', 'Received Date'];
    let sumAmount = 0;

    const rows = items.map((r: any) => {
      const rawStatus = String(r.statusLabel || r.status || '').toUpperCase();
      const isRealized = rawStatus === 'REALIZED' || rawStatus === 'CLEARED' || rawStatus === 'COMPLETE';
      const isReturned = rawStatus === 'BOUNCED' || rawStatus === 'RETURNED';
      const statusDisplay = isRealized ? 'COMPLETE' : isReturned ? 'RETURNED' : (r.statusLabel || r.status || '');
      const rawAlert = String(r.maturityAlert ?? r.alert ?? '').trim().toUpperCase();
      const alertDisplay =
        isRealized || rawAlert === 'N/A' || !rawAlert
          ? ''
          : rawAlert === 'DUE_THIS_WEEK'
          ? 'THIS WEEK'
          : rawAlert.replace(/_/g, ' ');
      const amt = Number(r.amount || 0);
      sumAmount += amt;
      const rcvdYmd = r.receivedDateYmd || (r.receivedDate ? formatLocalYMD(r.receivedDate) : (r.createdAt ? formatLocalYMD(r.createdAt) : ''));

      return [
        String(r.chequeNumber || ''),
        String(r.bankName || ''),
        String(r.chequeDate || ''),
        String(r.invoiceNumber || ''),
        String(r.customerName || ''),
        String(r.customerPhone || ''),
        String(r.chequeDescription || r.description || ''),
        amt,
        String(statusDisplay),
        String(alertDisplay),
        String(rcvdYmd || ''),
      ];
    });

    const footerRow = [
      `TOTAL (${items.length} Cheques)`,
      '',
      '',
      '',
      '',
      '',
      '',
      sumAmount,
      '',
      '',
      '',
    ];

    const custSlug = selectedChequeCustomer?.name
      ? `-${String(selectedChequeCustomer.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)}`
      : '';
    exportToXlsx({
      filename: `reliance-cheque-ledger${custSlug}-${formatLocalYMD(new Date())}.xlsx`,
      sheetName: `Cheques - ${activeChequeTab === 'BOUNCED' ? 'RETURNED' : activeChequeTab}`,
      headers,
      rows,
      footerRow,
      textColumns: [0, 1, 2, 3, 4, 5, 6, 8, 9, 10],
      currencyColumns: [7],
      minColWidths: [18, 22, 16, 16, 24, 16, 26, 18, 14, 20, 16],
    });
    toast.success(
      selectedChequeCustomer
        ? `Exported Cheques Excel for ${selectedChequeCustomer.name}!`
        : 'Cheque ledger exported to Excel successfully!'
    );
  };

  /**
   * Generates the official Corporate A4 Customer Directory & Due Balances PDF
   * using the complete filtered customer list (never truncated by pagination).
   */
  const handleDownloadCustomersDirectoryPdf = async () => {
    try {
      setDownloadingCustomersPdf(true);
      const rowsToExport = filteredRows || [];
      if (!rowsToExport.length) {
        toast.error('No customer records found to export for the selected filters');
        return;
      }

      const filterParts: string[] = [];
      if (customerDueStatus === 'WITH_DUE') filterParts.push('With Due');
      else if (customerDueStatus === 'SETTLED') filterParts.push('Settled');
      else filterParts.push('All');

      if (searchQuery.trim()) filterParts.push(`Search: "${searchQuery.trim()}"`);

      await generateCustomersDirectoryPdf(rowsToExport, {
        filterLabel: filterParts.join(' / '),
        generatedBy: user?.name ? `${user.name} (${user.role || 'Staff'})` : 'System Administrator',
      });
      toast.success(`Customers PDF exported (${rowsToExport.length} accounts)!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate Customers PDF');
    } finally {
      setDownloadingCustomersPdf(false);
    }
  };

  /**
   * Exports the complete filtered Customers & Due Balances ledger as a native .xlsx workbook
   * with explicit content-aware column widths, string-typed phone/NIC cells (preventing 7.71E+08
   * scientific notation), currency number formatting, and a bottom TOTAL summary row.
   */
  const handleExportCustomersExcel = () => {
    try {
      const items = filteredRows || [];
      if (!items.length) {
        toast.error('No customer records found to export');
        return;
      }

      const headers = [
        '#',
        'Customer Name',
        'Mobile Number',
        'Address',
        'City',
        'NIC',
        'Assigned Rep',
        'Credit Limit (Rs.)',
        'Total Bills',
        'Unpaid Bills',
        'Total Billed (Rs.)',
        'Due Balance (Rs.)',
        'Status',
      ];

      let sumCreditLimit = 0;
      let sumTotalBills = 0;
      let sumUnpaidBills = 0;
      let sumTotalBilled = 0;
      let sumDueBalance = 0;

      const dataRows = items.map((c: any, idx: number) => {
        const creditLimit = Number(c.creditLimit || 0);
        const totalBills = Number(c.totalInvoices || 0);
        const unpaidBills = Number(c.unpaidInvoicesCount || 0);
        const totalBilled = Number(c.totalBilled || 0);
        const dueBalance = Number(c.outstandingBalance || 0);
        const status = dueBalance > 0 ? 'DUE' : 'SETTLED';

        sumCreditLimit += creditLimit;
        sumTotalBills += totalBills;
        sumUnpaidBills += unpaidBills;
        sumTotalBilled += totalBilled;
        sumDueBalance += dueBalance;

        return [
          idx + 1,
          String(c.name || ''),
          String(c.phone || '-'),
          String(c.address || '-'),
          String(c.city || '-'),
          String(c.nic || '-'),
          String(c.repName || '-'),
          creditLimit,
          totalBills,
          unpaidBills,
          totalBilled,
          dueBalance,
          status,
        ];
      });

      const totalsRow = [
        '',
        `TOTAL (${items.length} Customers)`,
        '',
        '',
        '',
        '',
        '',
        sumCreditLimit,
        sumTotalBills,
        sumUnpaidBills,
        sumTotalBilled,
        sumDueBalance,
        '',
      ];

      exportToXlsx({
        filename: `reliance-customers-due-report-${formatLocalYMD(new Date())}.xlsx`,
        sheetName: 'Customers & Due',
        headers,
        rows: dataRows,
        footerRow: totalsRow,
        textColumns: [1, 2, 3, 4, 5, 6, 12],
        currencyColumns: [7, 10, 11],
        integerColumns: [0, 8, 9],
        minColWidths: [6, 26, 18, 26, 16, 16, 18, 18, 12, 13, 18, 18, 12],
      });
      toast.success(`Customers Excel exported successfully (${items.length} accounts)!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export Customers Excel sheet');
    }
  };

  /**
   * Exports the active Expenses Ledger as a native `.xlsx` workbook
   * with string-locked codes/dates, currency formatting, and a bottom TOTAL row.
   */
  const handleExportExpensesExcel = () => {
    if (!reportData || !reportData.tableItems) return;
    const items = reportData.tableItems || [];
    if (!items.length) {
      toast.error('No expense records found to export');
      return;
    }

    const headers = ['Expense Code', 'Date', 'Primary Category', 'Sub-Category', 'Description', 'Recorded By', 'Role', 'Amount (Rs.)'];
    let sumAmount = 0;

    const rows = items.map((r: any) => {
      const amt = Number(r.amount || 0);
      sumAmount += amt;
      return [
        String(r.code || ''),
        r.date ? formatLocalYMD(r.date) : '',
        String(r.categoryName || ''),
        String(r.subCategoryName && r.subCategoryName !== '-' ? r.subCategoryName : '-'),
        String(r.description || '-'),
        String(r.createdByName || ''),
        String(r.createdByRole || ''),
        amt,
      ];
    });

    const footerRow = [
      `TOTAL (${items.length} Expenses)`,
      '',
      '',
      '',
      '',
      '',
      '',
      sumAmount,
    ];

    exportToXlsx({
      filename: `expenses-ledger-${formatLocalYMD(new Date())}.xlsx`,
      sheetName: 'Expenses Ledger',
      headers,
      rows,
      footerRow,
      textColumns: [0, 1, 2, 3, 4, 5, 6],
      currencyColumns: [7],
      minColWidths: [16, 14, 22, 22, 32, 20, 14, 18],
    });
    toast.success('Expenses ledger exported to Excel successfully!');
  };

  const sewnStyleOptions = useMemo<SearchableSelectOption[]>(() => {
    const raw = Array.isArray(reportData?.sewnLogItems) ? reportData.sewnLogItems : [];
    const seen = new Map<string, { label: string; skus: Set<string> }>();
    for (const r of raw) {
      if (r.productId) {
        const key = String(r.productId);
        const existing = seen.get(key);
        if (!existing) {
          const skus = new Set<string>();
          if (r.sku) skus.add(String(r.sku));
          seen.set(key, {
            label: r.garmentName || r.productName || `Style #${r.productId}`,
            skus,
          });
        } else if (r.sku) {
          existing.skus.add(String(r.sku));
        }
      }
    }
    const opts: SearchableSelectOption[] = [{ value: 'ALL', label: 'All Styles / Garments' }];
    seen.forEach((info, value) => {
      const skuList = Array.from(info.skus);
      opts.push({
        value,
        label: info.label,
        subLabel: skuList.length > 0 ? `SKU: ${skuList.join(', ')}` : undefined,
        keywords: [info.label, ...skuList],
      });
    });
    return opts;
  }, [reportData?.sewnLogItems]);

  const isSizeFilterSupported = ['inventory', 'product-shops', 'products', 'sales', 'returns', 'production'].includes(activeModule);

  const rowMatchesSize = useCallback((row: any, targetSize: string): boolean => {
    if (!targetSize || targetSize === 'ALL') return true;
    const norm = targetSize.trim().toLowerCase();

    // 1. Inventory / Products: sizeStockJson or expanded size range
    const se = parseSizeStockJson(row?.sizeStockJson);
    if (se.length > 0 && se.some((e) => e.size.toLowerCase() === norm)) return true;
    if (row?.size && expandSizeRange(row.size, row.sizeStep ?? 2).some((s) => s.toLowerCase() === norm)) return true;

    // 2. Products soldSizeBreakdown & Product-Shops sizeBreakdownMap
    if (row?.soldSizeBreakdown && Object.keys(row.soldSizeBreakdown).some((s) => s.toLowerCase() === norm)) return true;
    if (row?.sizeBreakdownMap && Object.keys(row.sizeBreakdownMap).some((s) => s.toLowerCase() === norm)) return true;

    // 3. Sales / Invoices sizesList or itemsDetail
    if (Array.isArray(row?.sizesList) && row.sizesList.some((s: string) => String(s).toLowerCase() === norm)) return true;

    // 4. Production targetProducts sizeBreakdown or variant.size
    const tps = Array.isArray(row?.targetProducts) ? row.targetProducts : [];
    for (const tp of tps) {
      if (tp?.sizeBreakdown && Object.keys(tp.sizeBreakdown).some((s) => s.toLowerCase() === norm)) return true;
    }
    if (row?.variant?.size && expandSizeRange(row.variant.size, row.variant.sizeStep ?? 2).some((s) => s.toLowerCase() === norm)) return true;

    // 5. Fallback: itemsSummary / variant / variantName text match
    const textBlob = `${row?.variant || ''} ${row?.variantName || ''} ${row?.itemsSummary || ''} ${row?.itemsDetail || ''}`.toLowerCase();
    return new RegExp(`(^|[^a-z0-9])${norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(textBlob);
  }, []);

  const sizeFilterOptions = useMemo<SearchableSelectOption[]>(() => {
    if (!isSizeFilterSupported) return [{ value: 'ALL', label: 'All Sizes' }];
    const szSet = new Set<string>();
    for (const row of allRows) {
      const se = parseSizeStockJson(row?.sizeStockJson);
      se.forEach((e) => szSet.add(e.size));
      if (se.length === 0 && row?.size) {
        expandSizeRange(row.size, row.sizeStep ?? 2).forEach((s) => szSet.add(s));
      }
      if (Array.isArray(row?.sizesList)) {
        row.sizesList.forEach((s: string) => szSet.add(String(s)));
      }
      if (row?.soldSizeBreakdown) {
        Object.keys(row.soldSizeBreakdown).forEach((s) => szSet.add(s));
      }
      if (row?.sizeBreakdownMap) {
        Object.keys(row.sizeBreakdownMap).forEach((s) => szSet.add(s));
      }
      if (row?.variant?.size) {
        expandSizeRange(row.variant.size, row.variant.sizeStep ?? 2).forEach((s) => szSet.add(s));
      }
      const tps = Array.isArray(row?.targetProducts) ? row.targetProducts : [];
      tps.forEach((tp: any) => {
        if (tp?.sizeBreakdown) Object.keys(tp.sizeBreakdown).forEach((s) => szSet.add(s));
      });
    }
    const sorted = sortSizeLabels(Array.from(szSet).filter(Boolean));
    return [
      { value: 'ALL', label: 'All Sizes' },
      ...sorted.map((s) => ({ value: s, label: `Size ${s}` })),
    ];
  }, [allRows, isSizeFilterSupported]);

  // Client-side search within table (+ optional IRON/PACK, Sewn Style, or Size filter)
  const filteredRows = useMemo(() => {
    let list = allRows;
    if (isSizeFilterSupported && selectedSizeFilter !== 'ALL') {
      list = list.filter((row) => rowMatchesSize(row, selectedSizeFilter));
    }
    if (activeModule === 'production' && isFinishingStage && finishingActionFilter !== 'ALL') {
      list = list.filter(
        (row) => String(row?.actionType || '').toUpperCase() === finishingActionFilter
      );
    }
    if (activeModule === 'production' && isSewnStage && sewnStyleFilter !== 'ALL') {
      list = list.filter((row) => String(row?.productId || '') === sewnStyleFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((row) =>
        Object.values(row).some((val) => String(val || '').toLowerCase().includes(q))
      );
    }
    // Recompute Day Total & Cumulative Total dynamically when Sewn Stage is filtered
    if (activeModule === 'production' && isSewnStage) {
      const dayTotals = new Map<string, number>();
      for (const r of list) {
        const qty = Number(r.sewnQty ?? r.quantity ?? 0);
        dayTotals.set(r.sewnDate, (dayTotals.get(r.sewnDate) || 0) + qty);
      }
      const dayCum = new Map<string, number>();
      let running = 0;
      for (const d of Array.from(dayTotals.keys()).sort()) {
        running += dayTotals.get(d) || 0;
        dayCum.set(d, running);
      }
      return list.map((r) => ({
        ...r,
        dayTotalQty: dayTotals.get(r.sewnDate) ?? r.dayTotalQty ?? 0,
        cumulativeTotalQty: dayCum.get(r.sewnDate) ?? r.cumulativeTotalQty ?? 0,
      }));
    }
    return list;
  }, [allRows, searchQuery, activeModule, isFinishingStage, finishingActionFilter, isSewnStage, sewnStyleFilter, isSizeFilterSupported, selectedSizeFilter, rowMatchesSize]);

  const sewnKPIs = useMemo(() => {
    if (!isSewnStage) return null;
    const rows = filteredRows;
    const totalSewnQty = rows.reduce((s, r) => s + Number(r.sewnQty ?? r.quantity ?? 0), 0);
    const activeDaysCount = new Set(rows.map((r) => r.sewnDate).filter(Boolean)).size;
    const uniqueStylesCount = new Set(rows.map((r) => r.productId).filter(Boolean)).size;
    const uniqueBatchesCount = new Set(rows.map((r) => r.productionOrderId).filter(Boolean)).size;
    return {
      totalSewnQty,
      totalEntries: rows.length,
      activeDaysCount,
      uniqueStylesCount,
      uniqueBatchesCount,
    };
  }, [isSewnStage, filteredRows]);

  // Client-side Pagination Math
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const paginatedRows = useMemo(() => {
    return filteredRows.slice(startIndex, startIndex + PAGE_SIZE);
  }, [filteredRows, startIndex, PAGE_SIZE]);

  // Product-First Grouped Distribution Ledger filtering & pagination (10 products/page)
  const PRODUCT_GROUPS_PAGE_SIZE = 10;
  const filteredProductGroups = useMemo(() => {
    if (activeModule !== 'product-shops') return [];
    const groups: any[] = Array.isArray(reportData?.productGroups) ? reportData.productGroups : [];
    const q = searchQuery.trim().toLowerCase();
    const normSize = selectedSizeFilter !== 'ALL' ? selectedSizeFilter.trim().toLowerCase() : '';

    return groups
      .map((group) => {
        const groupMatchesQuery =
          !q ||
          [group.productName, group.styleCode, group.category]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q));

        let matchedShops = (group.shops || []).filter((s: any) => {
          if (normSize) {
            const bdKeys = Object.keys(s.sizeBreakdown || {});
            if (!bdKeys.some((k) => k.toLowerCase() === normSize)) return false;
          }
          if (q && !groupMatchesQuery) {
            const hay = [
              s.shopName,
              s.town,
              s.phone,
              ...(Array.isArray(s.invoiceNumbers) ? s.invoiceNumbers : []),
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        if (matchedShops.length === 0) return null;

        const invSet = new Set<number>();
        let soldSum = 0;
        let retSum = 0;
        let netSum = 0;
        let valSum = 0;
        for (const s of matchedShops) {
          if (Array.isArray(s.invoiceIds)) {
            s.invoiceIds.forEach((id: number) => invSet.add(id));
          }
          soldSum += Number(s.soldQty || 0);
          retSum += Number(s.returnedQty || 0);
          netSum += Number(s.netQty || 0);
          valSum += Number(s.netValue || 0);
        }

        const denom = netSum > 0 ? netSum : 0;
        matchedShops = matchedShops.map((s: any) => ({
          ...s,
          sharePercent: denom > 0 ? Math.round((Math.max(0, Number(s.netQty || 0)) / denom) * 1000) / 10 : 0,
        }));

        return {
          ...group,
          totalShops: matchedShops.length,
          totalInvoices: invSet.size > 0 ? invSet.size : group.totalInvoices,
          totalSoldQty: soldSum,
          totalReturnedQty: retSum,
          totalNetQty: netSum,
          totalNetValue: Math.round(valSum * 100) / 100,
          shops: matchedShops,
        };
      })
      .filter(Boolean);
  }, [activeModule, reportData, searchQuery, selectedSizeFilter]);

  const productGroupsTotalPages = Math.max(1, Math.ceil(filteredProductGroups.length / PRODUCT_GROUPS_PAGE_SIZE));
  const productGroupsStartIndex = (currentPage - 1) * PRODUCT_GROUPS_PAGE_SIZE;
  const paginatedProductGroups = useMemo(() => {
    return filteredProductGroups.slice(productGroupsStartIndex, productGroupsStartIndex + PRODUCT_GROUPS_PAGE_SIZE);
  }, [filteredProductGroups, productGroupsStartIndex]);

  const toggleProductGroupCollapse = useCallback((productId: number) => {
    setCollapsedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }, []);

  const areAllProductsCollapsed = useMemo(() => {
    if (filteredProductGroups.length === 0) return false;
    return filteredProductGroups.every((g: any) => collapsedProductIds.has(g.productId));
  }, [filteredProductGroups, collapsedProductIds]);

  const handleToggleAllProductGroups = useCallback(() => {
    if (areAllProductsCollapsed) {
      setCollapsedProductIds(new Set());
    } else {
      setCollapsedProductIds(new Set(filteredProductGroups.map((g: any) => g.productId)));
    }
  }, [areAllProductsCollapsed, filteredProductGroups]);

  /**
   * Dynamic KPI Aggregations for Garment Production Report module.
   * Derives live totals for the 6-stage production funnel directly from `filteredRows`:
   *  1. Total Cut Pieces: Sum of cutQty
   *  2. In Sewing Line (WIP): Sum of (cutQty - sewnQty) for active lines
   *  3. Total Sewn Output: Sum of sewnQty
   *  4. In Wash / Washed: Deduplicated max(sentToWashQty, washedQty) per batch (no double-counting)
   *  5. Ironed & Packed: Aggregate values from finishLogs / completedQty
   *  6. Fully Finished / Synced: Sum of completedQty synced to inventory
   */
  const productionKPIs = useMemo(() => {
    if (activeModule !== 'production') return null;

    const rows = filteredRows;

    if (isFinishingStage) {
      const totalIronedQty = rows.reduce((sum, r) => sum + Number(r.ironedQty || 0), 0);
      const totalPackedQty = rows.reduce((sum, r) => sum + Number(r.packedQty || 0), 0);
      const totalFinishingOutput = totalIronedQty + totalPackedQty;
      return {
        totalBatches: rows.length,
        totalCutPieces: Number(summary.totalCutPieces || 0),
        totalLineIntake: Number(summary.totalLineIntake || 0),
        inSewingWip: Number(summary.inSewingWip || 0),
        washReadyOnLine: Number(summary.washReadyOnLine || 0),
        unsewnOnLine: Number(summary.unsewnOnLine || 0),
        totalSewnOutput: Number(summary.totalSewnOutput || 0),
        totalWashReady: Number(summary.totalWashReady || 0),
        inWashTotal: Number(summary.inWashTotal || 0),
        ironedAndPacked: totalFinishingOutput,
        totalIronedQty,
        totalPackedQty,
        finishingRecordCount: rows.length,
        fullyFinishedSynced: Number(summary.fullyFinishedSynced || 0),
        totalMaterialsCut: Number(summary.totalCutPieces || 0),
        completedQuantity: totalFinishingOutput,
        pendingStockSync: Number(summary.pendingStockSync || 0),
        syncedToInventory: Number(summary.fullyFinishedSynced || 0),
        currentWip: Number(summary.inSewingWip || 0),
      };
    }

    const isSubsetFiltered =
      productionViewMode === 'active' ||
      (productionStageFilter && productionStageFilter !== 'ALL STAGES' && productionStageFilter !== 'ALL') ||
      Boolean(searchQuery.trim());

    const batchRows = rows.filter((r) => r?.rowType !== 'FINISHING');
    const finishingRows = rows.filter((r) => r?.rowType === 'FINISHING');
    const totalBatches = isSubsetFiltered ? batchRows.length : (summary.totalBatches ?? batchRows.length);

    // Compute from batchRows when stage/viewMode/search filtered so KPIs reconcile 1-to-1 with table & totals footer
    const totalCutPieces = (!isSubsetFiltered && summary.totalCutPieces !== undefined)
      ? Number(summary.totalCutPieces)
      : batchRows.reduce((sum, row) => {
          const cut = Number(row.cutQtyYards ?? row.cutQty ?? row.totalCutUnits ?? 0);
          return sum + cut;
        }, 0);

    const inSewingWip = (!isSubsetFiltered && summary.inSewingWip !== undefined)
      ? Number(summary.inSewingWip)
      : batchRows.reduce((sum, row) => {
          if (row.status === 'CANCELLED' || row.status === 'COMPLETED' || row.isStockSynced) return sum;
          if (row.lineWipQty !== undefined) return sum + Number(row.lineWipQty || 0);
          const intake = Number(row.lineIntakeQty ?? row.lineSentQty ?? 0);
          const sewn = Number(row.sewnQty || 0);
          const sentWash = Number(row.sentToWashQty || 0);
          return sum + Math.max(0, Math.max(intake, sewn) - sentWash);
        }, 0);

    const totalLineIntake = (!isSubsetFiltered && summary.totalLineIntake !== undefined)
      ? Number(summary.totalLineIntake)
      : batchRows.reduce((sum, row) => sum + Number(row.lineIntakeQty ?? row.lineSentQty ?? 0), 0);

    const totalSewnOutput = (!isSubsetFiltered && summary.totalSewnOutput !== undefined)
      ? Number(summary.totalSewnOutput)
      : batchRows.reduce((sum, row) => sum + Number(row.sewnQty || 0), 0);

    const totalWashReadyOnLine = batchRows.reduce((sum, row) => {
      const hasLineWip = row.lineWipQty !== undefined
        ? Number(row.lineWipQty || 0) > 0
        : (row.status !== 'CANCELLED' && row.status !== 'COMPLETED' && !row.isStockSynced && Math.max(0, Math.max(Number(row.lineIntakeQty ?? row.lineSentQty ?? 0), Number(row.sewnQty || 0)) - Number(row.sentToWashQty || 0)) > 0);
      if (!hasLineWip) return sum;
      const sewn = Number(row.sewnQty || 0);
      const sentWash = Number(row.sentToWashQty || 0);
      return sum + Number(row.cumulativeWashReadyQty ?? row.washReadyQty ?? Math.max(0, sewn - sentWash));
    }, 0);

    const unsewnOnLine = Math.max(0, inSewingWip - totalWashReadyOnLine);

    const totalWashReady = batchRows.reduce((sum, row) => {
      const sewn = Number(row.sewnQty || 0);
      const sentWash = Number(row.sentToWashQty || 0);
      return sum + Number(row.washReadyQty ?? Math.max(0, sewn - sentWash));
    }, 0);

    const washedTotal = batchRows.reduce((sum, row) => sum + Number(row.washedQty || 0), 0);
    const pendingAtWashTotal = batchRows.reduce((sum, row) => {
      const sentWash = Number(row.sentToWashQty || 0);
      const washed = Number(row.washedQty || 0);
      return sum + Number(row.remainingAtWash ?? row.pendingAtWash ?? Math.max(0, sentWash - washed));
    }, 0);
    const washBatchCount = batchRows.filter(
      (row) =>
        Number(row.remainingAtWash ?? row.pendingAtWash ?? 0) > 0 ||
        Number(row.sentToWashQty || 0) > 0 ||
        Number(row.washedQty || 0) > 0
    ).length;

    const inWashTotal =
      productionViewMode === 'active'
        ? pendingAtWashTotal
        : !isSubsetFiltered && summary.inWashTotal !== undefined
        ? Number(summary.inWashTotal)
        : batchRows.reduce((sum, row) => {
            const sentWash = Number(row.sentToWashQty || 0);
            const washed = Number(row.washedQty || 0);
            return sum + Math.max(sentWash, washed);
          }, 0);

    const allStagesIronedQty = isAllStages
      ? finishingRows.reduce((sum, r) => sum + Number(r.ironedQty || 0), 0)
      : 0;
    const allStagesPackedQty = isAllStages
      ? finishingRows.reduce((sum, r) => sum + Number(r.packedQty || 0), 0)
      : 0;
    const ironedAndPacked = isAllStages
      ? (Array.isArray(reportData?.finishingItems)
          ? allStagesIronedQty + allStagesPackedQty
          : Number(summary.ironedAndPacked ?? summary.completedQuantity ?? 0))
      : !isSubsetFiltered && summary.ironedAndPacked !== undefined
      ? Number(summary.ironedAndPacked)
      : batchRows.reduce((sum, row) => {
          const logged = Array.isArray(row.finishLogs) && row.finishLogs.length > 0
            ? row.finishLogs.reduce((acc: number, f: any) => acc + (Number(f.quantityFinished) || 0), 0)
            : 0;
          const finished = logged > 0
            ? logged
            : (Number(row.completedQty || 0) > 0 ? Number(row.completedQty) : Number(row.washedQty || 0));
          return sum + finished;
        }, 0);

    const fullyFinishedSynced = (!isSubsetFiltered && summary.fullyFinishedSynced !== undefined)
      ? Number(summary.fullyFinishedSynced)
      : batchRows.reduce((sum, row) => {
          const isSynced = Boolean(row.isStockSynced) && row.status !== 'CANCELLED';
          const finished = Number(row.completedQty || 0) > 0 ? Number(row.completedQty) : Number(row.washedQty || 0);
          return isSynced ? sum + finished : sum;
        }, 0);

    // Overall Finished & WIP backwards-compatibility metrics
    const completedQuantity = ironedAndPacked;

    const currentWip = batchRows.reduce((sum, row) => {
      if (row.status !== 'CANCELLED' && row.status !== 'COMPLETED') {
        const cut = Number(row.cutQty > 0 ? row.cutQty : (row.totalCutUnits ?? row.targetQuantity ?? 0));
        const done = Number(row.completedQty || 0) > 0 ? Number(row.completedQty) : Number(row.washedQty || 0);
        return sum + Math.max(0, cut - done);
      }
      return sum;
    }, 0);

    const pendingStockSync = batchRows.reduce((sum, row) => {
      const finished = Number(row.completedQty || 0) > 0 ? Number(row.completedQty) : Number(row.washedQty || 0);
      const isCompleted = row.status !== 'CANCELLED' && (finished > 0 || row.status === 'COMPLETED');
      return (!row.isStockSynced && isCompleted) ? sum + finished : sum;
    }, 0);

    return {
      totalBatches,
      // 6-Stage Funnel Metrics
      totalCutPieces: Math.round(totalCutPieces * 100) / 100,
      totalLineIntake: Math.round(totalLineIntake * 100) / 100,
      inSewingWip: Math.round(inSewingWip * 100) / 100,
      washReadyOnLine: Math.round(totalWashReadyOnLine * 100) / 100,
      unsewnOnLine: Math.round(unsewnOnLine * 100) / 100,
      totalSewnOutput: Math.round(totalSewnOutput * 100) / 100,
      totalWashReady: Math.round(totalWashReady * 100) / 100,
      inWashTotal: Math.round(inWashTotal * 100) / 100,
      pendingAtWashTotal: Math.round(pendingAtWashTotal * 100) / 100,
      washedTotal: Math.round(washedTotal * 100) / 100,
      washBatchCount,
      ironedAndPacked: Math.round(ironedAndPacked * 100) / 100,
      totalIronedQty: isAllStages
        ? (Array.isArray(reportData?.finishingItems) ? allStagesIronedQty : Number(summary.totalIronedQty || 0))
        : 0,
      totalPackedQty: isAllStages
        ? (Array.isArray(reportData?.finishingItems) ? allStagesPackedQty : Number(summary.totalPackedQty || 0))
        : 0,
      fullyFinishedSynced: Math.round(fullyFinishedSynced * 100) / 100,
      // Backwards-compatibility properties
      totalMaterialsCut: Math.round(totalCutPieces * 100) / 100,
      completedQuantity,
      pendingStockSync,
      syncedToInventory: Math.round(fullyFinishedSynced * 100) / 100,
      currentWip: Math.round(inSewingWip * 100) / 100,
    };
  }, [activeModule, filteredRows, summary, productionViewMode, productionStageFilter, searchQuery, isFinishingStage, isAllStages, reportData]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  // Readable active date badge formatter (e.g. Selected: 2026-10-01 to 2026-10-09)
  const formattedSelectedBadge = useMemo(() => {
    if (activePreset === 'custom' && customRange?.from) {
      const s = format(customRange.from, 'yyyy-MM-dd');
      const e = format(customRange.to || customRange.from, 'yyyy-MM-dd');
      return `${s} to ${e}`;
    }
    if (reportData?.dateFilter?.startDate && reportData?.dateFilter?.endDate) {
      const s = format(new Date(reportData.dateFilter.startDate), 'yyyy-MM-dd');
      const e = format(new Date(reportData.dateFilter.endDate), 'yyyy-MM-dd');
      return `${s} to ${e}`;
    }
    return reportData?.dateFilter?.presetLabel || 'Resolving...';
  }, [reportData, activePreset, customRange]);

  // Chart data preparation
  const chartData = useMemo(() => {
    if (!reportData) return [];

    if (activeModule === 'sales') {
      const split = summary.paymentSplit || {};
      return Object.entries(split).map(([method, data]: [string, any]) => ({
        name: method,
        value: data.amount || 0,
        count: data.count || 0,
      }));
    }

    if (activeModule === 'expenses') {
      const isScoped = selectedCategoryId !== 'all';
      const breakdown =
        isScoped && reportData?.summary?.subCategoryBreakdown?.length > 0
          ? reportData.summary.subCategoryBreakdown
          : (reportData?.summary?.categoryBreakdown || reportData?.categoryBreakdown || []);
      return breakdown.slice(0, 10).map((cat: any) => ({
        name: cat.name,
        value: cat.total || 0,
        count: cat.count || 0,
      }));
    }

    if (activeModule === 'returns') {
      const reasons = summary.reasonsBreakdown || {};
      return Object.entries(reasons).map(([reason, data]: [string, any]) => ({
        name: reason,
        value: data.refund || 0,
        count: data.qty || 0,
      }));
    }

    if (activeModule === 'products') {
      return (reportData.tableItems || []).slice(0, 6).map((item: any) => ({
        name: item.productName?.length > 15 ? item.productName.slice(0, 15) + '...' : item.productName,
        value: item.totalRevenue || 0,
        qty: item.soldQty || 0,
      }));
    }

    if (activeModule === 'production') {
      const daily = summary?.dailyTrends;
      if (Array.isArray(daily) && daily.length > 0) {
        return daily.slice(0, 10).map((d: any) => ({
          name: d.date ? d.date.slice(5) : 'Date',
          cutQty: Math.round((d.cutQty || 0) * 100) / 100,
          sewnQty: Math.round((d.sewnQty || 0) * 100) / 100,
          washedQty: Math.round((d.washedQty || 0) * 100) / 100,
          finishedQty: Math.round((d.finishedQty || 0) * 100) / 100,
        })).reverse();
      }

      // Dynamic extraction of stage-specific logs grouped by execution date
      const dateMap: Record<string, { date: string; cutQty: number; sewnQty: number; washedQty: number; finishedQty: number }> = {};
      const getDay = (dateStr: string) => {
        const d = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr.slice(0, 10);
        if (!dateMap[d]) dateMap[d] = { date: d, cutQty: 0, sewnQty: 0, washedQty: 0, finishedQty: 0 };
        return dateMap[d];
      };

      const sourceRows = filteredRows && filteredRows.length > 0 ? filteredRows : (reportData.tableItems || []);
      sourceRows.forEach((row: any) => {
        if (Array.isArray(row.cutLogs) && row.cutLogs.length > 0) {
          row.cutLogs.forEach((cl: any) => {
            if (cl.cutDate) getDay(cl.cutDate).cutQty += Number(cl.quantityCut || 0);
          });
        } else if (row.productionDate) {
          getDay(row.productionDate).cutQty += Number(row.cutQty || row.totalCutUnits || 0);
        }

        if (Array.isArray(row.activityLogs) && row.activityLogs.length > 0) {
          row.activityLogs.forEach((al: any) => {
            if (!al.timestamp) return;
            const act = String(al.action || '').toUpperCase();
            const stg = String(al.stage || '').toUpperCase();
            const q = Number(al.quantity || 0);
            if (act === 'SEWN' || act === 'LOG_SEWN' || stg === 'LINE') {
              getDay(al.timestamp).sewnQty += q;
            } else if (stg === 'WASHING' || act.includes('WASH')) {
              getDay(al.timestamp).washedQty += q;
            } else if (stg === 'COMPLETED' || act === 'FINALIZED') {
              getDay(al.timestamp).finishedQty += q;
            }
          });
        } else {
          if (row.productionDate && Number(row.sewnQty || 0) > 0) getDay(row.productionDate).sewnQty += Number(row.sewnQty);
          if (row.productionDate && Number(row.washedQty || 0) > 0) getDay(row.productionDate).washedQty += Number(row.washedQty);
        }

        if (Array.isArray(row.finishLogs) && row.finishLogs.length > 0) {
          row.finishLogs.forEach((fl: any) => {
            const fDate = fl.finishDate || fl.date;
            if (fDate) getDay(fDate).finishedQty += Number(fl.quantityFinished || fl.quantity || 0);
          });
        } else if (Number(row.completedQty || 0) > 0) {
          const fDate = row.stockSyncedAt || row.productionDate;
          if (fDate) getDay(fDate).finishedQty += Number(row.completedQty);
        }
      });

      const sortedDays = Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));
      if (sortedDays.length > 0) {
        return sortedDays.slice(-10).map((d) => ({
          name: d.date ? d.date.slice(5) : 'Date',
          cutQty: Math.round(d.cutQty * 100) / 100,
          sewnQty: Math.round(d.sewnQty * 100) / 100,
          washedQty: Math.round(d.washedQty * 100) / 100,
          finishedQty: Math.round(d.finishedQty * 100) / 100,
        }));
      }

      return sourceRows.slice(0, 8).map((item: any) => ({
        name: item.productionNo,
        cutQty: Math.round(Number(item.cutQty || item.totalCutUnits || 0) * 100) / 100,
        sewnQty: Math.round(Number(item.sewnQty || 0) * 100) / 100,
        washedQty: Math.round(Number(item.washedQty || 0) * 100) / 100,
        finishedQty: Math.round(Number(item.completedQty || item.totalFinishedUnits || 0) * 100) / 100,
      }));
    }

    if (activeModule === 'suppliers') {
      return (reportData.tableItems || []).slice(0, 6).map((item: any) => ({
        name: item.supplierName?.length > 12 ? item.supplierName.slice(0, 12) + '...' : item.supplierName,
        purchases: item.totalPurchases || 0,
        due: item.outstandingBalance || 0,
      }));
    }

    if (activeModule === 'audit') {
      const cashierMap = summary.cashierEditsBreakdown || {};
      return Object.entries(cashierMap).map(([cashier, count]: [string, any]) => ({
        name: cashier,
        value: count,
      }));
    }

    if (activeModule === 'cheques') {
      return [
        { name: 'Pending', value: chequeDisplaySummary.totalPendingAmount || 0, count: chequeDisplaySummary.pendingCount || 0 },
        { name: 'Realized', value: chequeDisplaySummary.totalRealizedAmount || 0, count: chequeDisplaySummary.realizedCount || 0 },
        { name: 'Returned', value: chequeDisplaySummary.totalBouncedAmount || 0, count: chequeDisplaySummary.bounceCount || 0 },
      ];
    }

    return [];
  }, [reportData, activeModule, summary, chequeDisplaySummary]);

  const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'];

  const formatRs = (val: number) => `Rs. ${(val || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}`;

  return (
    <div className={`space-y-4 sm:space-y-5 w-full pb-12 transition-colors ${dark ? 'text-zinc-100' : 'text-slate-900'}`}>
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-zinc-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-md shadow-blue-500/20 shrink-0">
            <TrendingUp className="size-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {isRep ? 'Wholesale Representative Performance' : 'Reports & Enterprise Analytics'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400">
              {isRep
                ? 'Scoped personal wholesale billing analytics, collections, and daily sales summaries'
                : 'Unified cross-domain intelligence, financial aggregations, and official A4 audit exports'}
            </p>
          </div>
        </div>

        {/* Top Master PDF & Refresh */}
        <div className="flex items-center gap-2 shrink-0">
          <TooltipSimple content="Refresh report ledger" side="bottom">
            <Button
              onClick={fetchReport}
              variant="outline"
              size="sm"
              disabled={loading}
              className="h-9 px-2.5 sm:px-3 rounded-xl border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              title="Refresh report ledger"
              aria-label="Refresh report ledger"
            >
              <RefreshCw className={`size-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </TooltipSimple>

          {!isRep && (
            <TooltipSimple content="Download Official Consolidated Master Audit PDF" side="bottom">
              <Button
                onClick={handleDownloadConsolidatedPdf}
                disabled={downloadingConsolidatedPdf || loading}
                className="h-9 px-2.5 sm:px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-xs font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                title="Download Official Consolidated Master Audit PDF"
                aria-label="Download Official Consolidated Master Audit PDF"
              >
                {downloadingConsolidatedPdf ? (
                  <>
                    <Loader2 className="size-3.5 shrink-0 animate-spin" />
                    <span className="hidden sm:inline">Compiling...</span>
                    <span className="sm:hidden">Compiling...</span>
                  </>
                ) : (
                  <>
                    <Download className="size-3.5 shrink-0" />
                    <span className="hidden sm:inline">Master Audit PDF</span>
                    <span className="sm:hidden">Audit PDF</span>
                  </>
                )}
              </Button>
            </TooltipSimple>
          )}
        </div>
      </div>

      {/* ── Section Domain Selector (Left 1/2) & Action Download Buttons (Right) ── */}
      <div className={`p-3 sm:p-4 rounded-2xl border transition-all ${
        dark ? 'bg-zinc-900/60 border-zinc-800/80' : 'bg-white border-slate-200 shadow-xs'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Left: Domain Searchable Select (takes 1/2 width on desktop) */}
          <div className="w-full md:w-1/2 lg:w-5/12">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block mb-1">
              Select Report Domain / Section
            </label>
            <SearchableSelect
              value={activeModule}
              onValueChange={(val) => handleTabSelect(val as ModuleKey)}
              options={moduleSelectOptions}
              placeholder="Select Report Section..."
              searchPlaceholder="Search domains (Sales, Cheques, Production...)"
              dark={dark}
              className="h-10 rounded-xl text-xs sm:text-sm font-semibold w-full bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 shadow-xs"
            />
          </div>

          {/* Right: Section Actions & Exports (Matching exact height h-10; compact icon buttons on mobile) */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap md:justify-end shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-zinc-800/60 overflow-x-auto scrollbar-hide py-0.5">
            {/* Active Module PDF (Unified Single Production PDF Button for Garment Production, Customers PDF for Customers) */}
            {activeModule === 'product-shops' ? (
              <>
                <TooltipSimple content="Download Product Shop Distribution Corporate A4 PDF" side="top">
                  <Button
                    onClick={handleDownloadProductShopsPdf}
                    disabled={downloadingProductShopsPdf || loading || !reportData || filteredRows.length === 0}
                    variant="outline"
                    className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                    title="Download Shop Sales PDF"
                    aria-label="Download Shop Sales PDF"
                  >
                    {downloadingProductShopsPdf ? (
                      <>
                        <Loader2 className="size-3.5 sm:size-4 animate-spin text-blue-600 shrink-0" />
                        <span>Exporting...</span>
                      </>
                    ) : (
                      <>
                        <FileText className="size-3.5 sm:size-4 text-blue-600 shrink-0" />
                        <span className="hidden sm:inline">Download Shop Sales PDF</span>
                        <span className="sm:hidden">Shop PDF</span>
                      </>
                    )}
                  </Button>
                </TooltipSimple>

                <TooltipSimple content="Export Product Shop Distribution to Excel" side="top">
                  <Button
                    onClick={handleExportProductShopsExcel}
                    disabled={loading || !reportData || filteredRows.length === 0}
                    variant="outline"
                    className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                    title="Export Excel"
                    aria-label="Export Excel"
                  >
                    <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="hidden sm:inline">Export Excel</span>
                    <span className="sm:hidden">Excel</span>
                  </Button>
                </TooltipSimple>
              </>
            ) : activeModule === 'customers' ? (
              <>
                <TooltipSimple content="Download Customers & Due Balances Corporate A4 PDF" side="top">
                  <Button
                    onClick={handleDownloadCustomersDirectoryPdf}
                    disabled={downloadingCustomersPdf || loading || !reportData || filteredRows.length === 0}
                    variant="outline"
                    className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                    title="Download Customers PDF"
                    aria-label="Download Customers PDF"
                  >
                    {downloadingCustomersPdf ? (
                      <>
                        <Loader2 className="size-3.5 sm:size-4 animate-spin text-blue-600 shrink-0" />
                        <span>Exporting...</span>
                      </>
                    ) : (
                      <>
                        <FileText className="size-3.5 sm:size-4 text-blue-600 shrink-0" />
                        <span className="hidden sm:inline">Download Customers PDF</span>
                        <span className="sm:hidden">Cust PDF</span>
                      </>
                    )}
                  </Button>
                </TooltipSimple>

                <TooltipSimple content="Export Customers & Due Balances to Excel" side="top">
                  <Button
                    onClick={handleExportCustomersExcel}
                    disabled={loading || !reportData || filteredRows.length === 0}
                    variant="outline"
                    className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                    title="Export Customers Excel"
                    aria-label="Export Customers Excel"
                  >
                    <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="hidden sm:inline">Export Customers Excel</span>
                    <span className="sm:hidden">Excel</span>
                  </Button>
                </TooltipSimple>
              </>
            ) : (
              <TooltipSimple
                content={activeModule === 'production' ? 'Download Production PDF' : `Download ${activeTabItem.label} PDF`}
                side="top"
              >
                <Button
                  onClick={
                    activeModule === 'production'
                      ? handleDownloadMaterialPdf
                      : activeModule === 'cheques'
                      ? handleDownloadChequesPdf
                      : handleDownloadActivePdf
                  }
                  disabled={(activeModule === 'production' ? downloadingMaterialPdf : downloadingActivePdf) || loading || !reportData}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                  title={activeModule === 'production' ? 'Download Production PDF' : `Download ${activeTabItem.label} PDF`}
                  aria-label={activeModule === 'production' ? 'Download Production PDF' : `Download ${activeTabItem.label} PDF`}
                >
                  {(activeModule === 'production' ? downloadingMaterialPdf : downloadingActivePdf) ? (
                    <>
                      <Loader2 className="size-3.5 sm:size-4 animate-spin text-blue-600 shrink-0" />
                      <span className="hidden sm:inline">Exporting...</span>
                      <span className="sm:hidden">Exporting...</span>
                    </>
                  ) : (
                    <>
                      <Printer className="size-3.5 sm:size-4 text-blue-600 shrink-0" />
                      <span className="hidden sm:inline">
                        {activeModule === 'production'
                          ? 'Download Production PDF'
                          : `Download ${activeTabItem.label.split('&')[0].trim()} PDF`}
                      </span>
                      <span className="sm:hidden">{activeModule === 'sales' ? 'Sales' : activeModule === 'expenses' ? 'Expenses' : activeModule === 'returns' ? 'Returns' : activeModule === 'inventory' ? 'Stock' : activeModule === 'products' ? 'Products' : activeModule === 'materials' ? 'Materials' : activeModule === 'production' ? 'Production PDF' : activeModule === 'suppliers' ? 'Suppliers' : activeModule === 'audit' ? 'Audit' : activeModule === 'cheques' ? 'Cheques' : 'PDF'}</span>
                    </>
                  )}
                </Button>
              </TooltipSimple>
            )}

            {/* Expenses: Export Expenses Excel */}
            {activeModule === 'expenses' && (
              <TooltipSimple content="Export Expenses Ledger to Excel" side="top">
                <Button
                  onClick={handleExportExpensesExcel}
                  disabled={loading || !reportData || (reportData?.tableItems?.length || 0) === 0}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                  title="Export Expenses Excel"
                  aria-label="Export Expenses Excel"
                >
                  <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline">Export Expenses Excel</span>
                  <span className="sm:hidden">Excel</span>
                </Button>
              </TooltipSimple>
            )}

            {/* Sales: Dedicated Financial Audit Action (Duplicate Master Audit PDF removed to eliminate redundancy with top header) */}
            {activeModule === 'sales' && (
              <TooltipSimple content="Financial Audit & Net Profit Analytics" side="top">
                <Button
                  onClick={() => handleOpenAudit('netProfit')}
                  disabled={loading || !reportData}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-bold border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                  title="Financial Audit & Net Profit Analytics"
                  aria-label="Financial Audit & Net Profit Analytics"
                >
                  <Calculator className="size-3.5 sm:size-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="hidden sm:inline">Financial Audit</span>
                  <span className="sm:hidden">Audit</span>
                </Button>
              </TooltipSimple>
            )}

            {/* Sales: Customer Dues PDF */}
            {activeModule === 'sales' && (
              <TooltipSimple content="Download Outstanding Customer Dues PDF" side="top">
                <Button
                  onClick={handleDownloadCustomerDuesPdf}
                  disabled={downloadingCustomerDuesPdf || loading || !reportData}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-300 dark:border-emerald-800/80 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Download Outstanding Customer Dues PDF"
                  aria-label="Download Outstanding Customer Dues PDF"
                >
                  {downloadingCustomerDuesPdf ? (
                    <>
                      <Loader2 className="size-3.5 sm:size-4 animate-spin text-emerald-600 shrink-0" />
                      <span className="hidden sm:inline">Generating...</span>
                      <span className="sm:hidden">Dues...</span>
                    </>
                  ) : (
                    <>
                      <FileText className="size-3.5 sm:size-4 text-emerald-600 shrink-0" />
                      <span className="hidden sm:inline">Customer Dues PDF</span>
                      <span className="sm:hidden">Dues</span>
                    </>
                  )}
                </Button>
              </TooltipSimple>
            )}

            {/* Sales: Export Invoices Excel */}
            {activeModule === 'sales' && (
              <TooltipSimple content="Export Invoices to Excel" side="top">
                <Button
                  onClick={handleExportInvoicesExcel}
                  disabled={loading || !reportData || (reportData?.tableItems?.length || 0) === 0}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                  title="Export Invoices to Excel"
                  aria-label="Export Invoices to Excel"
                >
                  <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline">Export Invoices Excel</span>
                  <span className="sm:hidden">Excel</span>
                </Button>
              </TooltipSimple>
            )}

            {/* Monthly Invoices: Export Excel */}
            {activeModule === 'monthly_invoices' && (
              <TooltipSimple content="Export Monthly Invoices to Excel" side="top">
                <Button
                  onClick={handleExportMonthlyInvoicesExcel}
                  disabled={loading || !reportData || (reportData?.tableItems?.length || 0) === 0}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                  title="Export Monthly Invoices Excel"
                  aria-label="Export Monthly Invoices Excel"
                >
                  <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline">Export Monthly Excel</span>
                  <span className="sm:hidden">Excel</span>
                </Button>
              </TooltipSimple>
            )}

            {/* Raw Materials & Production: Material PDF (Materials only) and Excel Buttons */}
            {(activeModule === 'materials' || activeModule === 'production') && (
              <>
                {activeModule === 'materials' && (
                  <TooltipSimple content="Download Material & Production Audit PDF" side="top">
                    <Button
                      onClick={handleDownloadMaterialPdf}
                      disabled={downloadingMaterialPdf || loading || !reportData}
                      variant="outline"
                      className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-amber-300 dark:border-amber-800/80 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                      title="Download Material & Production Audit PDF"
                      aria-label="Download Material & Production Audit PDF"
                    >
                      {downloadingMaterialPdf ? (
                        <>
                          <Loader2 className="size-3.5 sm:size-4 animate-spin text-amber-600 shrink-0" />
                          <span className="hidden sm:inline">Generating...</span>
                          <span className="sm:hidden">Gen...</span>
                        </>
                      ) : (
                        <>
                          <FileText className="size-3.5 sm:size-4 text-amber-600 shrink-0" />
                          <span className="hidden sm:inline">Material & Production PDF</span>
                          <span className="sm:hidden">Mat PDF</span>
                        </>
                      )}
                    </Button>
                  </TooltipSimple>
                )}

                <TooltipSimple content={activeModule === 'production' ? 'Export Garment Production Report to Excel' : 'Export Raw Material & Cutting ledger to Excel'} side="top">
                  <Button
                    onClick={activeModule === 'production' ? handleExportProductionExcel : handleExportMaterialsExcel}
                    disabled={loading || !reportData || (filteredRows?.length || 0) === 0}
                    variant="outline"
                    className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                    title={activeModule === 'production' ? 'Export Production Excel' : 'Export Material Excel'}
                    aria-label={activeModule === 'production' ? 'Export Production Excel' : 'Export Material Excel'}
                  >
                    <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="hidden sm:inline">{activeModule === 'production' ? 'Export Production Excel' : 'Export Material Excel'}</span>
                    <span className="sm:hidden">{activeModule === 'production' ? 'Prod Excel' : 'Mat Excel'}</span>
                  </Button>
                </TooltipSimple>
              </>
            )}

            {/* Cheques: Excel Export Button */}
            {activeModule === 'cheques' && (
              <TooltipSimple content="Export Cheque Ledger to Excel" side="top">
                <Button
                  onClick={handleExportChequesExcel}
                  disabled={loading || !reportData}
                  variant="outline"
                  className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shadow-xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                  title="Export Cheque Ledger to Excel"
                  aria-label="Export Cheque Ledger to Excel"
                >
                  <FileSpreadsheet className="size-3.5 sm:size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="hidden sm:inline">Export Cheques Excel</span>
                  <span className="sm:hidden">Excel</span>
                </Button>
              </TooltipSimple>
            )}
          </div>
        </div>
      </div>

      {/* ── Period Filter Bar / Customers Filter Strip ── */}
      <div className={`w-full min-w-0 overflow-visible p-3 sm:p-4 rounded-2xl border transition-all ${
        dark ? 'bg-zinc-900/60 border-zinc-800/80' : 'bg-white border-slate-200 shadow-xs'
      }`}>
        {activeModule === 'customers' ? (
          <div className="flex flex-wrap items-center gap-2 w-full min-w-0">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search by customer name, mobile number, address, or city..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-9 h-9 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800"
              />
            </div>

            {/* Due Status Segmented Pills */}
            <div className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${
              dark ? 'bg-zinc-950/80 border-zinc-800/80' : 'bg-slate-100 border-slate-200/80'
            }`}>
              {(
                [
                  { key: 'ALL', label: 'All Customers' },
                  { key: 'WITH_DUE', label: 'With Due' },
                  { key: 'SETTLED', label: 'Settled' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => {
                    setCustomerDueStatus(pill.key);
                    setCurrentPage(1);
                  }}
                  className={`h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg transition-all shrink-0 cursor-pointer ${
                    customerDueStatus === pill.key
                      ? pill.key === 'WITH_DUE'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : pill.key === 'SETTLED'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Account Type Select */}
            <div className="w-full sm:w-36 min-w-0 shrink-0">
              <SearchableSelect
                value={customerTypeFilter}
                onValueChange={(val) => {
                  setCustomerTypeFilter((val as 'ALL' | 'WHOLESALE' | 'RETAIL') || 'ALL');
                  setCurrentPage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Types' },
                  { value: 'WHOLESALE', label: 'Wholesale' },
                  { value: 'RETAIL', label: 'Retail' },
                ]}
                placeholder="All Types"
                searchPlaceholder="Filter type..."
                dark={dark}
                className="h-9 text-xs rounded-xl w-full font-semibold"
              />
            </div>

            {/* Sort Select */}
            <div className="w-full sm:w-44 min-w-0 shrink-0">
              <SearchableSelect
                value={customerSortBy}
                onValueChange={(val) => {
                  setCustomerSortBy((val as 'due_desc' | 'due_asc' | 'name_asc' | 'billed_desc') || 'due_desc');
                  setCurrentPage(1);
                }}
                options={[
                  { value: 'due_desc', label: 'Highest Due First' },
                  { value: 'due_asc', label: 'Lowest Due First' },
                  { value: 'name_asc', label: 'Name (A–Z)' },
                  { value: 'billed_desc', label: 'Total Billed' },
                ]}
                placeholder="Sort By..."
                searchPlaceholder="Sort order..."
                dark={dark}
                className="h-9 text-xs rounded-xl w-full font-semibold"
              />
            </div>
          </div>
        ) : activeModule === 'monthly_invoices' ? (
          <div className="w-full space-y-2">
            <div className="flex flex-wrap items-center gap-2.5 w-full min-w-0">
              <MonthYearPicker
                month={monthlyMonth}
                year={monthlyYear}
                onChange={(m, y) => {
                  setMonthlyMonth(m);
                  setMonthlyYear(y);
                  setCurrentPage(1);
                }}
                dark={dark}
              />

              {/* Town Filter (Sorted ASC) */}
              <div className="w-full sm:w-44 min-w-0 shrink-0">
                <SearchableSelect
                  value={monthlyTown}
                  onValueChange={(val) => {
                    setMonthlyTown(val || 'all');
                    setCurrentPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All Towns' },
                    ...((reportData?.availableTowns || []) as string[]).map((t) => ({
                      value: t,
                      label: t,
                    })),
                  ]}
                  placeholder="All Towns"
                  searchPlaceholder="Search town..."
                  dark={dark}
                  className="h-9 text-xs rounded-xl w-full font-semibold"
                />
              </div>

              {/* Customer Filter (Sorted ASC) */}
              <div className="w-full sm:w-48 min-w-0 shrink-0">
                <SearchableSelect
                  value={monthlyCustomerId}
                  onValueChange={(val) => {
                    setMonthlyCustomerId(val || 'all');
                    setCurrentPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All Customers' },
                    ...((reportData?.availableCustomers || []) as Array<{ id: number; name: string }>).map((c) => ({
                      value: String(c.id),
                      label: c.name,
                    })),
                  ]}
                  placeholder="All Customers"
                  searchPlaceholder="Search customer..."
                  dark={dark}
                  className="h-9 text-xs rounded-xl w-full font-semibold"
                />
              </div>

              {/* Sales Rep Filter (Non-Rep roles) */}
              {!isRep && (
                <div className="w-full sm:w-44 min-w-0 shrink-0">
                  <SearchableSelect
                    value={selectedUserId}
                    onValueChange={(val) => {
                      setSelectedUserId(val || 'all');
                      setCurrentPage(1);
                    }}
                    options={[
                      { value: 'all', label: 'All Sales Reps' },
                      ...staffUsers.map((u) => ({
                        value: String(u.id),
                        label: `${u.name} (${u.role || 'STAFF'})`,
                      })),
                    ]}
                    placeholder="All Sales Reps"
                    searchPlaceholder="Search rep..."
                    dark={dark}
                    className="h-9 text-xs rounded-xl w-full font-semibold"
                  />
                </div>
              )}

              {(monthlyTown !== 'all' || monthlyCustomerId !== 'all' || (!isRep && selectedUserId !== 'all') || monthlyMonth !== colomboMonthYear.month || monthlyYear !== colomboMonthYear.year) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMonthlyMonth(colomboMonthYear.month);
                    setMonthlyYear(colomboMonthYear.year);
                    setMonthlyTown('all');
                    setMonthlyCustomerId('all');
                    if (!isRep) setSelectedUserId('all');
                    setCurrentPage(1);
                  }}
                  className="h-9 text-xs gap-1 rounded-xl text-slate-500 hover:text-rose-600"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Filters
                </Button>
              )}
            </div>

            {/* Active Filter Chips */}
            {(monthlyTown !== 'all' || monthlyCustomerId !== 'all' || (!isRep && selectedUserId !== 'all')) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-zinc-800/80">
                <span className="text-[11px] font-medium text-slate-400 mr-1">Active Filters:</span>
                {monthlyTown !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
                    Town: {monthlyTown}
                    <button type="button" onClick={() => setMonthlyTown('all')} className="hover:text-rose-600 cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {monthlyCustomerId !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                    Customer: {((reportData?.availableCustomers || []) as Array<{ id: number; name: string }>).find((c) => String(c.id) === monthlyCustomerId)?.name || monthlyCustomerId}
                    <button type="button" onClick={() => setMonthlyCustomerId('all')} className="hover:text-rose-600 cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {!isRep && selectedUserId !== 'all' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800">
                    Rep: {staffUsers.find((u) => String(u.id) === selectedUserId)?.name || selectedUserId}
                    <button type="button" onClick={() => setSelectedUserId('all')} className="hover:text-rose-600 cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2.5 w-full min-w-0">
          {/* Left: Presets Segmented Control & Date Selector */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full lg:w-auto lg:flex-1 min-w-0">
            {/* Segmented Preset Control Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-0.5 w-full sm:w-auto shrink-0 max-w-full">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mr-0.5 flex items-center gap-1 shrink-0">
                <Calendar className="size-3.5" />
                <span className="hidden sm:inline">Period:</span>
              </span>

              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-zinc-950/80 rounded-xl border border-slate-200/80 dark:border-zinc-800/80 shrink-0 shadow-2xs">
                <button
                  type="button"
                  onClick={() => handlePresetSelect('daily')}
                  className={`h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg transition-all shrink-0 cursor-pointer ${
                    activePreset === 'daily'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-900/60'
                  }`}
                  title="Period: Today"
                  aria-label="Period: Today"
                >
                  Today
                </button>

                <button
                  type="button"
                  onClick={() => handlePresetSelect('weekly')}
                  className={`h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg transition-all shrink-0 cursor-pointer ${
                    activePreset === 'weekly'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-900/60'
                  }`}
                  title="Period: This Week"
                  aria-label="Period: This Week"
                >
                  <span className="sm:hidden">Week</span>
                  <span className="hidden sm:inline">This Week</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePresetSelect('monthly')}
                  className={`h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg transition-all shrink-0 cursor-pointer ${
                    activePreset === 'monthly'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-900/60'
                  }`}
                  title="Period: This Month"
                  aria-label="Period: This Month"
                >
                  <span className="sm:hidden">Month</span>
                  <span className="hidden sm:inline">This Month</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePresetSelect('yearly')}
                  className={`h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg transition-all shrink-0 cursor-pointer ${
                    activePreset === 'yearly'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-900/60'
                  }`}
                  title="Period: This Year"
                  aria-label="Period: This Year"
                >
                  <span className="sm:hidden">Year</span>
                  <span className="hidden sm:inline">This Year</span>
                </button>

                {/* Next Year Button for Cheques */}
                {activeModule === 'cheques' && (
                  <button
                    type="button"
                    onClick={() => handlePresetSelect('next_year')}
                    className={`h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg transition-all shrink-0 cursor-pointer ${
                      activePreset === 'next_year'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-amber-700 dark:text-amber-400 hover:bg-white/60 dark:hover:bg-zinc-900/60'
                    }`}
                    title="Period: Next Year"
                    aria-label="Period: Next Year"
                  >
                    <span className="sm:hidden">Next Yr</span>
                    <span className="hidden sm:inline">Next Year</span>
                  </button>
                )}
              </div>
            </div>

            <div className="h-5 w-px bg-slate-300 dark:bg-zinc-800 mx-0.5 hidden sm:block shrink-0" />

            {/* Custom Date Range Picker */}
            <div className="w-full sm:w-48 lg:w-52 shrink-0">
              <DateRangePicker
                date={customRange}
                onDateChange={handleRangeChange}
                placeholder="Date Selector..."
                className="h-8 px-2.5 text-xs rounded-lg w-full whitespace-nowrap"
              />
            </div>

            {/* Rep / User Filter Dropdown */}
            {!isRep && (
              <div className="w-full sm:w-36 lg:w-40 min-w-0 shrink-0">
                <SearchableSelect
                  value={selectedUserId}
                  onValueChange={(val) => setSelectedUserId(val)}
                  options={userSelectOptions}
                  placeholder="All Users / Reps"
                  searchPlaceholder="Filter rep / user..."
                  dark={dark}
                  className="h-8 text-xs rounded-lg w-full"
                />
              </div>
            )}

            {/* Cheque Ledger: Searchable Customer Combobox */}
            {activeModule === 'cheques' && (
              <div className="w-full sm:w-64 lg:w-72 min-w-0 shrink-0 flex items-center gap-1">
                <div className="flex-1 min-w-0">
                  <SearchableSelect
                    value={selectedChequeCustomerId}
                    onValueChange={(val) => {
                      setSelectedChequeCustomerId(val || '');
                      setCurrentPage(1);
                    }}
                    options={chequeCustomerOptions}
                    placeholder="All Customers"
                    searchPlaceholder="Search customer name, phone, town..."
                    dark={dark}
                    className="h-8 text-xs rounded-lg w-full"
                  />
                </div>
                {selectedChequeCustomerId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChequeCustomerId('');
                      setCurrentPage(1);
                    }}
                    className="h-8 w-8 rounded-lg border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-400 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800 shrink-0 cursor-pointer transition-colors"
                    title="Clear Customer Filter"
                    aria-label="Clear Customer Filter"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Product-Wise Shop Distribution: Searchable Product Selector */}
            {activeModule === 'product-shops' && (
              <div className="w-full sm:w-64 lg:w-72 min-w-0 shrink-0">
                <SearchableSelect
                  value={selectedProductShopId}
                  onValueChange={(val) => {
                    setSelectedProductShopId(val || 'ALL');
                    setSelectedSizeFilter('ALL');
                    setCurrentPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: 'All Products' },
                    ...((reportData?.productsList || []) as Array<{
                      id: number;
                      name: string;
                      styleCode?: string;
                      skus?: string[];
                      barcodes?: string[];
                      skuText?: string;
                      periodQty?: number;
                    }>).map((p) => ({
                      value: String(p.id),
                      label: `${p.name}${p.periodQty ? ` — ${p.periodQty} pcs` : ''}`,
                      subLabel: p.skuText ? `SKU: ${p.skuText}` : p.styleCode ? `Style: ${p.styleCode}` : undefined,
                      keywords: [p.name, p.styleCode || '', ...(p.skus || []), ...(p.barcodes || [])].filter(Boolean),
                    })),
                  ]}
                  placeholder="Select Product..."
                  searchPlaceholder="Search product name, SKU, or style..."
                  dark={dark}
                  className="h-8 text-xs rounded-lg w-full font-semibold"
                />
              </div>
            )}

            {/* Expense Primary & Sub-Category Cascading Filter Dropdowns */}
            {activeModule === 'expenses' && (
              <>
                <div className="w-full sm:w-36 lg:w-44 min-w-0 shrink-0">
                  <SearchableSelect
                    value={selectedCategoryId}
                    onChange={(val) => {
                      setSelectedCategoryId(val);
                      setSelectedSubCategoryId('all');
                      setCurrentPage(1);
                    }}
                    onValueChange={(val) => {
                      setSelectedCategoryId(val);
                      setSelectedSubCategoryId('all');
                      setCurrentPage(1);
                    }}
                    options={expensePrimaryCategoryOptions}
                    placeholder="All Primary Categories"
                    searchPlaceholder="Filter primary category..."
                    dark={dark}
                    className="h-8 text-xs rounded-lg w-full font-semibold"
                  />
                </div>

                <div className="w-full sm:w-36 lg:w-44 min-w-0 shrink-0">
                  <SearchableSelect
                    value={selectedSubCategoryId}
                    onChange={(val) => {
                      setSelectedSubCategoryId(val);
                      setCurrentPage(1);
                    }}
                    onValueChange={(val) => {
                      setSelectedSubCategoryId(val);
                      setCurrentPage(1);
                    }}
                    options={expenseSubCategoryOptions}
                    placeholder="All Sub-Categories"
                    searchPlaceholder="Filter sub-category..."
                    dark={dark}
                    className="h-8 text-xs rounded-lg w-full font-semibold"
                  />
                </div>
              </>
            )}

            {/* Production Stage / Section Filter Dropdown & Product Selector */}
            {activeModule === 'production' && (
              <>
                <div className="w-full sm:w-48 lg:w-56 min-w-0 shrink-0">
                  <SearchableSelect
                    value={productionStageFilter}
                    onValueChange={handleProductionStageChange}
                    options={[
                      { value: 'ALL STAGES', label: 'All Stages' },
                      { value: 'CUTTING', label: 'Cutting' },
                      { value: 'SEWING LINE', label: 'Sewing Line (All)' },
                      { value: 'SEWING_SEWN', label: 'Sewing Line — Sewn Output' },
                      { value: 'SEWING_WASH_READY', label: 'Sewing Line — Ready for Wash' },
                      { value: 'WASHING', label: 'Washing' },
                      { value: 'FINISHING / PACKING', label: 'Finishing / Packing' },
                      { value: 'IN STOCK / COMPLETED', label: 'In Stock / Completed' },
                    ]}
                    placeholder="All Stages"
                    searchPlaceholder="Filter section / stage..."
                    dark={dark}
                    className="h-8 text-xs rounded-lg w-full font-semibold"
                  />
                </div>

                <div className="w-full sm:w-56 lg:w-64 min-w-0 shrink-0">
                  <SearchableSelect
                    value={productionProductId}
                    onValueChange={(val) => {
                      setProductionProductId(val || 'ALL');
                      setCurrentPage(1);
                    }}
                    options={[
                      { value: 'ALL', label: 'All Products' },
                      ...((reportData?.productsList || []) as Array<{
                        id: number;
                        name: string;
                        styleCode?: string;
                        skus?: string[];
                        barcodes?: string[];
                        skuText?: string;
                        batchCount?: number;
                        totalPieces?: number;
                      }>).map((p) => ({
                        value: String(p.id),
                        label: `${p.name} — ${p.batchCount || 0}b / ${p.totalPieces || 0} pcs`,
                        subLabel: p.skuText
                          ? `SKU: ${p.skuText}`
                          : p.styleCode
                          ? `Style: ${p.styleCode}`
                          : undefined,
                        keywords: [p.name, p.styleCode || '', ...(p.skus || []), ...(p.barcodes || [])].filter(Boolean),
                      })),
                    ]}
                    placeholder="All Products"
                    searchPlaceholder="Search product, SKU, or barcode..."
                    dark={dark}
                    className="h-8 text-xs rounded-lg w-full font-semibold"
                  />
                </div>
              </>
            )}

            {/* Inline Garment / Style Filter when Sewing Line — Sewn Output is selected */}
            {activeModule === 'production' && isSewnStage && (
              <div className="w-full sm:w-48 lg:w-56 min-w-0 shrink-0">
                <SearchableSelect
                  value={sewnStyleFilter}
                  onValueChange={(val) => {
                    setSewnStyleFilter(val);
                    setCurrentPage(1);
                  }}
                  options={sewnStyleOptions}
                  placeholder="All Styles / Garments"
                  searchPlaceholder="Filter style..."
                  dark={dark}
                  className="h-8 text-xs rounded-lg w-full font-semibold"
                />
              </div>
            )}

            {/* Quick Action Filter (All | IRON | PACK) when Finishing / Packing is selected */}
            {activeModule === 'production' && isFinishingStage && (
              <div className={`inline-flex items-center rounded-lg p-0.5 border text-xs ${dark ? 'bg-zinc-900 border-zinc-800' : 'bg-slate-100 border-slate-200'}`}>
                {(['ALL', 'IRON', 'PACK'] as const).map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => {
                      setFinishingActionFilter(act);
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      finishingActionFilter === act
                        ? act === 'IRON'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : act === 'PACK'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {act === 'ALL' ? 'All' : act}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Corner: Stage View Toggle, Selected Badge & Chart Toggle Button */}
          <div className="flex items-center gap-2 flex-wrap justify-between sm:justify-end w-full lg:w-auto shrink-0 max-w-full pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-zinc-800/60">
            {activeModule === 'production' && (
              <StageViewToggle
                value={productionViewMode}
                onChange={handleProductionViewModeChange}
                className="shrink-0 whitespace-nowrap"
              />
            )}
            {activePreset !== 'custom' && (
              <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-zinc-400">
                <Badge variant="outline" className="font-mono text-[11px] font-semibold px-2 py-0.5 border-blue-200 dark:border-blue-900/60 text-blue-600 dark:text-blue-400 bg-blue-50/80 dark:bg-blue-950/40 shadow-2xs whitespace-nowrap">
                  {formattedSelectedBadge}
                </Badge>
              </div>
            )}

            {chartData.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCharts((prev) => !prev)}
                className={`h-8 px-2.5 text-xs rounded-lg gap-1.5 font-semibold transition-all ${
                  showCharts
                    ? 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950/50 dark:border-blue-800 dark:text-blue-300'
                    : 'text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
                title={showCharts ? 'Hide Visual Charts' : 'Show Visual Charts'}
                aria-label={showCharts ? 'Hide Visual Charts' : 'Show Visual Charts'}
              >
                <BarChart3 className="size-3.5" />
                <span>{showCharts ? 'Hide Charts' : 'Show Charts'}</span>
              </Button>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 gap-3">
          <Loader2 className="size-8 animate-spin text-blue-600" />
          <p className="text-sm font-medium text-slate-500 dark:text-zinc-400">Aggregating analytical ledger...</p>
        </div>
      ) : !reportData ? (
        <div className="text-center py-20 border rounded-2xl border-dashed border-slate-300 dark:border-zinc-800">
          <AlertTriangle className="size-10 mx-auto text-amber-500 mb-2 opacity-80" />
          <p className="text-sm font-semibold">No data returned for the selected filter</p>
          <p className="text-xs text-slate-400 mt-1">Try selecting a broader date range or adjusting the filter.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Customer Filter Chip for Cheque Ledger */}
          {activeModule === 'cheques' && selectedChequeCustomer && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-indigo-900 dark:text-indigo-200">
                  Showing Cheques for:{' '}
                  <strong className="font-bold">
                    {selectedChequeCustomer.name}
                    {selectedChequeCustomer.city ? ` • ${selectedChequeCustomer.city}` : ''}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedChequeCustomerId('');
                  setCurrentPage(1);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
              >
                <X className="size-3" />
                <span>Clear</span>
              </button>
            </div>
          )}

          {/* Quick Summary Metric Cards */}
          <div className={`grid ${
            activeModule === 'production'
              ? 'gap-2.5 sm:gap-3.5 md:gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-6'
              : activeModule === 'sales'
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
                : 'gap-2.5 sm:gap-3.5 md:gap-4 grid-cols-2 md:grid-cols-4'
          }`}>
            {activeModule === 'sales' && (() => {
              const totalSalesVal = Number(summary.netSales || 0);
              const costOfSalesVal = Number(summary.costOfSale ?? summary.cogs ?? 0);
              const grossProfitVal = Number(summary.grossProfit ?? (totalSalesVal - costOfSalesVal));
              const totalExpensesVal = Number(summary.totalExpenses || 0);
              const netProfitVal = Number(summary.netProfit ?? (grossProfitVal - totalExpensesVal));
              const isProfitPositive = netProfitVal >= 0;

              return (
                <>
                  {/* 1. NET SALES KPI CARD (Gross Sales - Discounts - Sales Returns) */}
                  <div
                    onClick={() => handleOpenAudit('netSales')}
                    className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer hover:border-emerald-500/50 hover:shadow-md transition-all group/kpi select-none ${
                      dark
                        ? 'bg-zinc-900/70 border-zinc-800/80 hover:bg-zinc-800/80'
                        : 'bg-white border-slate-200 shadow-sm hover:bg-emerald-50/20'
                    }`}
                    title="Click to open Financial Profit Audit"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Net Sales</p>
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 opacity-0 group-hover/kpi:opacity-100 font-bold transition-opacity">
                        Audit ↗
                      </span>
                    </div>
                    <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {formatRs(totalSalesVal)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Gross {formatRs(summary.grossSales ?? summary.grossRevenue ?? 0)} • Returns -{formatRs(summary.totalReturns || 0)}
                    </p>
                  </div>

                  {/* 2. COST OF SALES KPI CARD (Product COGS — Zero GRN Double-Deduction) */}
                  <div
                    onClick={() => handleOpenAudit('costOfGoodsSold')}
                    className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer hover:border-amber-500/50 hover:shadow-md transition-all group/kpi select-none ${
                      dark
                        ? 'bg-zinc-900/70 border-zinc-800/80 hover:bg-zinc-800/80'
                        : 'bg-white border-slate-200 shadow-sm hover:bg-amber-50/20'
                    }`}
                    title="Click to open Financial Profit Audit"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Cost of Sales</p>
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 opacity-0 group-hover/kpi:opacity-100 font-bold transition-opacity">
                        Audit ↗
                      </span>
                    </div>
                    <p className="text-lg md:text-xl font-bold mt-1 text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                      {formatRs(costOfSalesVal)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">Product Cost (COGS)</p>
                  </div>

                  {/* 3. TOTAL EXPENSES KPI CARD */}
                  <div
                    onClick={() => handleOpenAudit('totalExpenses')}
                    className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer hover:border-rose-500/50 hover:shadow-md transition-all group/kpi select-none ${
                      dark
                        ? 'bg-zinc-900/70 border-zinc-800/80 hover:bg-zinc-800/80'
                        : 'bg-white border-slate-200 shadow-sm hover:bg-rose-50/20'
                    }`}
                    title="Click to open Financial Profit Audit"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Expenses</p>
                      <span className="text-[10px] text-rose-600 dark:text-rose-400 opacity-0 group-hover/kpi:opacity-100 font-bold transition-opacity">
                        Audit ↗
                      </span>
                    </div>
                    <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                      {formatRs(totalExpensesVal)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">Recorded Operational Expenses</p>
                  </div>

                  {/* 4. NET PROFIT KPI CARD (Gross Profit - Total Expenses) */}
                  <div
                    onClick={() => handleOpenAudit('netProfit')}
                    className={`p-3.5 sm:p-4 rounded-2xl border cursor-pointer hover:border-indigo-500/50 hover:shadow-md transition-all group/kpi select-none ${
                      dark
                        ? 'bg-zinc-900/70 border-zinc-800/80 hover:bg-zinc-800/80'
                        : 'bg-white border-slate-200 shadow-sm hover:bg-indigo-50/20'
                    }`}
                    title="Click to open Financial Profit Audit"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Net Profit</p>
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 opacity-0 group-hover/kpi:opacity-100 font-bold transition-opacity">
                        Audit ↗
                      </span>
                    </div>
                    <p
                      className={`text-lg md:text-xl font-bold mt-1 font-mono tabular-nums ${
                        isProfitPositive
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatRs(netProfitVal)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">Gross Profit: {formatRs(grossProfitVal)}</p>
                  </div>

                  {/* 5-8. Reconciliation Strip: Gross Sales, Total Returns, Total Paid, Outstanding Due */}
                  <div className={`p-3 sm:p-3.5 rounded-2xl border ${dark ? 'bg-zinc-900/50 border-zinc-800/70' : 'bg-slate-50/80 border-slate-200'}`}>
                    <p className="text-[11px] font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Gross Sales</p>
                    <p className="text-base font-bold mt-0.5 text-slate-800 dark:text-zinc-100 font-mono tabular-nums">
                      {formatRs(summary.grossSales ?? summary.grossRevenue ?? 0)}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{summary.orderCount || 0} Sales Invoices</p>
                  </div>
                  <div className={`p-3 sm:p-3.5 rounded-2xl border ${dark ? 'bg-zinc-900/50 border-zinc-800/70' : 'bg-amber-50/50 border-amber-200/80'}`}>
                    <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Total Returns</p>
                    <p className="text-base font-bold mt-0.5 text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                      -{formatRs(summary.totalReturns || 0)}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{summary.returnCount ?? (reportData?.returnItems?.length || 0)} Return Deductions</p>
                  </div>
                  <div className={`p-3 sm:p-3.5 rounded-2xl border ${dark ? 'bg-zinc-900/50 border-zinc-800/70' : 'bg-blue-50/50 border-blue-200/80'}`}>
                    <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">Total Paid</p>
                    <p className="text-base font-bold mt-0.5 text-blue-600 dark:text-blue-400 font-mono tabular-nums">
                      {formatRs(summary.totalPaid || 0)}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Actual Collected Payments</p>
                  </div>
                  <div className={`p-3 sm:p-3.5 rounded-2xl border ${dark ? 'bg-zinc-900/50 border-zinc-800/70' : 'bg-rose-50/50 border-rose-200/80'}`}>
                    <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider">Outstanding Due</p>
                    <p className="text-base font-bold mt-0.5 text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                      {formatRs(summary.totalDue || 0)}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Open Unpaid Invoice Balances</p>
                  </div>
                </>
              );
            })()}

            {activeModule === 'monthly_invoices' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Net Sales</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">{formatRs(summary.netSales || 0)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{summary.orderCount || 0} Invoices • Disc: {formatRs(summary.totalDiscount || 0)}</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Returns</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400 font-mono tabular-nums">{formatRs(summary.totalReturns || 0)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Return Bills & Deductions</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Paid</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-blue-600 dark:text-blue-400 font-mono tabular-nums">{formatRs(summary.totalPaid || 0)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Cash / Card / Cheque</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Outstanding Due</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400 font-mono tabular-nums">{formatRs(summary.totalDue || 0)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Net Sales - Total Paid</p>
                </div>
              </>
            )}

            {activeModule === 'expenses' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Expenses</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{formatRs(summary.totalExpenses || 0)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Period Outflows</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Transactions</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.transactionCount || 0}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Recorded Vouchers</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Active Categories</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-indigo-600 dark:text-indigo-400">{summary.categoryCount || 0}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Leading: {summary.topCategory || 'N/A'}</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Average Outflow</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">{formatRs(summary.averageExpense || 0)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Per Expense Entry</p>
                </div>
              </>
            )}

            {activeModule === 'returns' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Return Events</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.totalReturnEvents || 0}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Transactions Processed</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Restocked Units</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{summary.totalItemsReturned || 0} Pcs</p>
                  <p className="text-[11px] text-slate-400 mt-1">Returned to Inventory</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Return Value</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{formatRs(summary.totalReturnValue)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Gross Adjustment Value</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Cash vs Credit Split</p>
                  <p className="text-sm md:text-base font-bold mt-1 text-slate-900 dark:text-zinc-100">
                    {formatRs(summary.totalCashRefund)} <span className="text-xs font-normal text-slate-400">Cash</span>
                  </p>
                  <p className="text-[11px] text-blue-500 mt-1">{formatRs(summary.totalCreditAdjustment)} Credit Adjusted</p>
                </div>
              </>
            )}

            {activeModule === 'inventory' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total SKUs / Units</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.totalSkus || 0} SKUs</p>
                  <p className="text-[11px] text-slate-400 mt-1">{summary.totalStockUnits || 0} Total Pieces in Warehouse</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Cost Valuation</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">{formatRs(summary.totalCostValuation)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Invested Garment Capital</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Retail Valuation</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{formatRs(summary.totalRetailValuation)}</p>
                  <p className="text-[11px] text-emerald-500 mt-1">Est. Profit: {formatRs(summary.potentialGrossProfit)}</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Stock Alerts</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{summary.lowStockCount || 0} Low Stock</p>
                  <p className="text-[11px] text-slate-400 mt-1">{summary.outOfStockCount || 0} Out of Stock SKUs</p>
                </div>
              </>
            )}

            {activeModule === 'product-shops' && (() => {
              const shopsSet = new Set<string>();
              let soldSum = 0;
              let retSum = 0;
              let netSum = 0;
              let valSum = 0;
              for (const g of filteredProductGroups) {
                soldSum += Number(g.totalSoldQty || 0);
                retSum += Number(g.totalReturnedQty || 0);
                netSum += Number(g.totalNetQty || 0);
                valSum += Number(g.totalNetValue || 0);
                for (const s of g.shops || []) {
                  shopsSet.add(s.customerId ? `C:${s.customerId}` : `W:${String(s.shopName || '').toLowerCase()}`);
                }
              }

              return (
                <>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">PRODUCTS MOVED</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100 font-mono tabular-nums">{filteredProductGroups.length}</p>
                    <p className="text-[11px] text-slate-400 mt-1 truncate">{summary.selectedProductName || 'All Products'}</p>
                  </div>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">SHOPS SUPPLIED</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-indigo-600 dark:text-indigo-400 font-mono tabular-nums">{shopsSet.size}</p>
                    <p className="text-[11px] text-slate-400 mt-1">Unique Customers / Shops</p>
                  </div>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">NET QTY DISPATCHED</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-blue-600 dark:text-blue-400 font-mono tabular-nums">{netSum.toLocaleString('en-LK')} Pcs</p>
                    <p className="text-[11px] text-slate-400 mt-1">Sold: {soldSum.toLocaleString('en-LK')} • Returned: {retSum.toLocaleString('en-LK')}</p>
                  </div>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">NET SALES VALUE</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">{formatRs(valSum)}</p>
                    <p className="text-[11px] text-slate-400 mt-1">Period Net Revenue</p>
                  </div>
                </>
              );
            })()}

            {activeModule === 'products' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Units Sold</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.totalProductsSold || 0} Pcs</p>
                  <p className="text-[11px] text-slate-400 mt-1">Sales Turnover</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Revenue</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{formatRs(summary.totalRevenue)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">From Product Sales</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Top Velocity Product</p>
                  <p className="text-sm md:text-base font-bold mt-1 text-blue-600 dark:text-blue-400 truncate">{summary.topProduct || 'N/A'}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Highest Sales Volume</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Leading Category</p>
                  <p className="text-sm md:text-base font-bold mt-1 text-purple-600 dark:text-purple-400 truncate">{summary.topCategory || 'N/A'}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Highest Grossing Line</p>
                </div>
              </>
            )}

            {activeModule === 'materials' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Material Types</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.totalMaterials || 0} Fabrics/Items</p>
                  <p className="text-[11px] text-slate-400 mt-1">Recorded in Ledger</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Stock Valuation</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{formatRs(summary.totalValuation)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Weighted Average Cost</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Low Stock Warnings</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{summary.lowStockMaterials || 0} Materials</p>
                  <p className="text-[11px] text-slate-400 mt-1">Below Alert Threshold</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Period Scrap Returned</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">{summary.periodScrapQty || 0} Units</p>
                  <p className="text-[11px] text-slate-400 mt-1">Leftover Recovery</p>
                </div>
              </>
            )}

            {activeModule === 'production' && isSewnStage && sewnKPIs && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Sewn Output</p>
                    <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-purple-600 dark:text-purple-400 font-mono">
                    {formatQty(sewnKPIs.totalSewnQty)} <span className="text-xs font-medium text-slate-500">Pcs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">Daily Sewing Register Total</p>
                </div>

                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Sewn Log Entries</p>
                    <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-indigo-600 dark:text-indigo-400 font-mono">
                    {sewnKPIs.totalEntries} <span className="text-xs font-medium text-slate-500">Logs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">Individual LOG_SEWN Entries</p>
                </div>

                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Active Sewing Days</p>
                    <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400 font-mono">
                    {sewnKPIs.activeDaysCount} <span className="text-xs font-medium text-slate-500">Days</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">Days with Recorded Output</p>
                </div>

                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Unique Styles / Batches</p>
                    <Boxes className="w-3.5 h-3.5 text-amber-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400 font-mono">
                    {sewnKPIs.uniqueStylesCount} <span className="text-xs font-medium text-slate-500">Styles</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">{sewnKPIs.uniqueBatchesCount} Cutting Batches</p>
                </div>
              </>
            )}

            {activeModule === 'production' && !isSewnStage && (
              <>
                {/* Stage 1: Cutting - Total Cut Qty (Yard) */}
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Cut Qty (Yard)</p>
                    <Scissors className="w-3.5 h-3.5 text-amber-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400 font-mono">
                    {formatQty(productionKPIs?.totalCutPieces ?? summary.totalCutQtyYards ?? summary.totalCutPieces ?? summary.totalMaterialsCut ?? 0)} <span className="text-xs font-medium text-slate-500">Yards</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">{productionKPIs?.totalBatches ?? summary.totalBatches ?? 0} Batches Started</p>
                </div>

                {/* Stage 2: Current = In Sewing Line (WIP) | All = Total Line Intake */}
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
                      {productionViewMode === 'active' ? 'In Sewing Line (WIP)' : 'Total Line Intake'}
                    </p>
                    <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-indigo-600 dark:text-indigo-400 font-mono">
                    {formatQty(
                      productionViewMode === 'active'
                        ? (productionKPIs?.inSewingWip ?? summary.inSewingWip ?? 0)
                        : (productionKPIs?.totalLineIntake ?? summary.totalLineIntake ?? 0)
                    )}{' '}
                    <span className="text-xs font-medium text-slate-500">Pcs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {productionViewMode === 'active'
                      ? `Unsewn: ${formatQty(productionKPIs?.unsewnOnLine ?? 0)} • Wash Ready: ${formatQty(productionKPIs?.washReadyOnLine ?? 0)}`
                      : `Live Line WIP: ${formatQty(productionKPIs?.inSewingWip ?? summary.inSewingWip ?? 0)} Pcs`}
                  </p>
                </div>

                {/* Stage 3: Current = Sewn / Wash Ready (On Line) | All = Sewn Output / Wash Ready */}
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
                      {productionViewMode === 'active' ? 'Sewn / Wash Ready (On Line)' : 'Sewn Output / Wash Ready'}
                    </p>
                    <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-purple-600 dark:text-purple-400 font-mono">
                    {formatQty(
                      productionViewMode === 'active'
                        ? (productionKPIs?.washReadyOnLine ?? 0)
                        : productionStageFilter === 'SEWING_WASH_READY'
                        ? (productionKPIs?.totalWashReady ?? 0)
                        : (productionKPIs?.totalSewnOutput ?? summary.totalSewnOutput ?? 0)
                    )}{' '}
                    <span className="text-xs font-medium text-slate-500">Pcs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {productionViewMode === 'active'
                      ? 'Ready for Wash Plant on active line'
                      : productionStageFilter === 'SEWING_WASH_READY'
                      ? 'Sewn & awaiting Wash Plant'
                      : `Sent to Wash: ${formatQty(Math.max(0, (productionKPIs?.totalSewnOutput ?? 0) - (productionKPIs?.totalWashReady ?? 0)))} • Wash Ready: ${formatQty(productionKPIs?.totalWashReady ?? 0)}`}
                  </p>
                </div>

                {/* Stage 4: Washing - Current = Pending at Wash (WIP) | All = In Wash / Washed */}
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
                      {productionViewMode === 'active' ? 'In Wash / Pending (WIP)' : 'In Wash / Washed'}
                    </p>
                    <Droplets className="w-3.5 h-3.5 text-cyan-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-cyan-600 dark:text-cyan-400 font-mono">
                    {formatQty(productionKPIs?.inWashTotal ?? summary.inWashTotal ?? 0)} <span className="text-xs font-medium text-slate-500">Pcs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {productionViewMode === 'active'
                      ? `${productionKPIs?.washBatchCount ?? summary.washBatchCount ?? 0} Batches • ${formatQty(productionKPIs?.washedTotal ?? summary.washedTotal ?? 0)} Washed/Synced • ${formatQty(productionKPIs?.pendingAtWashTotal ?? summary.pendingAtWashTotal ?? 0)} Pending`
                      : 'Wet Processing Pipeline'}
                  </p>
                </div>

                {/* Stage 5: Total Ironed */}
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Ironed</p>
                    <PackageCheck className="w-3.5 h-3.5 text-blue-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-blue-600 dark:text-blue-400 font-mono">
                    {formatQty(productionKPIs?.totalIronedQty ?? summary.totalIronedQty ?? 0)} <span className="text-xs font-medium text-slate-500">Pcs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">Garments pressed &amp; ironed</p>
                </div>

                {/* Stage 6: Total Packed */}
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Packed</p>
                    <Package className="w-3.5 h-3.5 text-emerald-500" />
                  </div>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400 font-mono">
                    {formatQty(productionKPIs?.totalPackedQty ?? summary.totalPackedQty ?? 0)} <span className="text-xs font-medium text-slate-500">Pcs</span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">Final packed output</p>
                </div>
              </>
            )}

            {activeModule === 'suppliers' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Registered Suppliers</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.totalSuppliers || 0} Vendors</p>
                  <p className="text-[11px] text-slate-400 mt-1">Raw Material Shops</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Purchases (GRN)</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{formatRs(summary.totalPurchases)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{summary.grnCount || 0} GRN Vouchers</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Settled Payments</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{formatRs(summary.totalPaid)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Disbursed to Suppliers</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Outstanding Payables</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{formatRs(summary.totalOutstandingPayables)}</p>
                  <p className="text-[11px] text-rose-500 mt-1">Current Supplier Credit Debt</p>
                </div>
              </>
            )}

            {activeModule === 'audit' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Invoices Created</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{summary.totalInvoicesInPeriod || 0}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Original Transactions</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Modified After Issuance</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">{summary.modifiedInvoicesCount || 0}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Revisions Recorded</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Modification Rate</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-blue-600 dark:text-blue-400">{summary.modificationRate || 0}%</p>
                  <p className="text-[11px] text-slate-400 mt-1">Of Total Invoices</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Top Cashier With Edits</p>
                  <p className="text-sm md:text-base font-bold mt-1 text-rose-600 dark:text-rose-400 truncate">{summary.topCashierWithEdits || 'None'}</p>
                  <p className="text-[11px] text-slate-400 mt-1">Audit Reconciliations</p>
                </div>
              </>
            )}

            {activeModule === 'cheques' && (
              <>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Pending Receivables</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">{formatRs(chequeDisplaySummary.totalPendingAmount)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{chequeDisplaySummary.pendingCount || 0} Cheques Awaiting Clearance</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Cleared / Realized</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">{formatRs(chequeDisplaySummary.totalRealizedAmount)}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{chequeDisplaySummary.realizedCount || 0} Cleared Inflow Cheques</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Returned</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{chequeDisplaySummary.bounceCount || 0} Cheques</p>
                  <p className="text-[11px] text-rose-500 mt-1">{formatRs(chequeDisplaySummary.totalBouncedAmount)} Returned Value</p>
                </div>
                <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                  <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Overdue Maturities</p>
                  <p className="text-lg md:text-xl font-bold mt-1 text-purple-600 dark:text-purple-400">{formatRs(chequeDisplaySummary.overdueAmount)}</p>
                  <p className="text-[11px] text-purple-500 mt-1">{chequeDisplaySummary.overdueCount || 0} Overdue Cheques</p>
                </div>
              </>
            )}

            {activeModule === 'customers' && (() => {
              const totalCustomersCount = searchQuery.trim() ? filteredRows.length : (summary.totalCustomers ?? filteredRows.length);
              const wholesaleCount = searchQuery.trim()
                ? filteredRows.filter((r: any) => String(r.type).toUpperCase() === 'WHOLESALE').length
                : (summary.wholesaleCount ?? 0);
              const retailCount = searchQuery.trim()
                ? totalCustomersCount - wholesaleCount
                : (summary.retailCount ?? 0);
              const withDueCount = searchQuery.trim()
                ? filteredRows.filter((r: any) => Number(r.outstandingBalance || 0) > 0).length
                : (summary.customersWithDueCount ?? 0);
              const settledCount = searchQuery.trim()
                ? totalCustomersCount - withDueCount
                : (summary.settledCustomersCount ?? 0);
              const totalDueAmt = searchQuery.trim()
                ? filteredRows.reduce((s: number, r: any) => s + Number(r.outstandingBalance || 0), 0)
                : (summary.totalOutstandingDue ?? 0);
              const totalBilledAmt = searchQuery.trim()
                ? filteredRows.reduce((s: number, r: any) => s + Number(r.totalBilled || 0), 0)
                : (summary.totalBilledVolume ?? 0);

              return (
                <>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Customers</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{totalCustomersCount}</p>
                    <p className="text-[11px] text-slate-400 mt-1">{wholesaleCount} Wholesale • {retailCount} Retail</p>
                  </div>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Customers With Due</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-amber-600 dark:text-amber-400">{withDueCount}</p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">{settledCount} Fully Settled</p>
                  </div>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Due Balance</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-rose-600 dark:text-rose-400">{formatRs(totalDueAmt)}</p>
                    <p className="text-[11px] text-rose-500 mt-1">Reconciled Receivables</p>
                  </div>
                  <div className={`p-3 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <p className="text-xs font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">Total Billed Volume</p>
                    <p className="text-lg md:text-xl font-bold mt-1 text-slate-900 dark:text-zinc-100">{formatRs(totalBilledAmt)}</p>
                    <p className="text-[11px] text-slate-400 mt-1">Active Accounts Ledger</p>
                  </div>
                </>
              );
            })()}
          </div>

          {/* Creative 5-Stage Visual Pipeline Tracker (Product Stage-by-Stage Flow) */}
          {activeModule === 'production' && !isSewnStage && Array.isArray(reportData?.stageJourney) && reportData.stageJourney.length > 0 && (
            <div className={`p-3.5 sm:p-4 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Factory className="size-4 text-indigo-500 shrink-0" />
                  <h3 className="text-xs sm:text-sm font-bold tracking-tight truncate">
                    Stage-Wise Production Journey —{' '}
                    <span className="text-indigo-600 dark:text-indigo-400">
                      {reportData?.selectedProductName || 'All Products'}
                    </span>
                    <span className="ml-1.5 font-normal text-slate-400 text-xs">
                      ({formattedSelectedBadge})
                    </span>
                  </h3>
                </div>
                {productionProductId !== 'ALL' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setProductionProductId('ALL');
                      setCurrentPage(1);
                    }}
                    className="h-7 px-2 text-[11px] text-slate-500 hover:text-rose-600 self-start sm:self-auto"
                  >
                    Clear Product Filter
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {reportData.stageJourney.map((st: any, idx: number) => {
                  const stageTargetMap: Record<string, string> = {
                    CUTTING: 'CUTTING',
                    SEWING: 'SEWING LINE',
                    WASH: 'WASHING',
                    IRONING: 'FINISHING / PACKING',
                    PACKING: 'IN STOCK / COMPLETED',
                  };
                  const targetStageFilter = stageTargetMap[st.stageKey] || 'ALL STAGES';
                  const isSelectedStage =
                    String(productionStageFilter || '').toUpperCase() === targetStageFilter.toUpperCase();
                  const pct = Math.min(100, Math.max(0, Number(st.completionPercent || 0)));

                  const stageIcon =
                    st.stageKey === 'CUTTING' ? (
                      <Scissors className="size-3.5 text-amber-500" />
                    ) : st.stageKey === 'SEWING' ? (
                      <Clock className="size-3.5 text-indigo-500" />
                    ) : st.stageKey === 'WASH' ? (
                      <Droplets className="size-3.5 text-cyan-500" />
                    ) : st.stageKey === 'IRONING' ? (
                      <PackageCheck className="size-3.5 text-blue-500" />
                    ) : (
                      <Package className="size-3.5 text-emerald-500" />
                    );

                  return (
                    <button
                      key={st.stageKey}
                      type="button"
                      onClick={() =>
                        handleProductionStageChange(isSelectedStage ? 'ALL STAGES' : targetStageFilter)
                      }
                      className={`relative text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        isSelectedStage
                          ? 'border-indigo-500 ring-1 ring-indigo-500/40 bg-indigo-50/60 dark:bg-indigo-950/30'
                          : dark
                          ? 'border-zinc-800 bg-zinc-950/50 hover:border-zinc-700'
                          : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200">
                          {stageIcon}
                          <span>{idx + 1}. {st.label}</span>
                        </span>
                        {idx < 4 && (
                          <ArrowRight className="size-3 text-slate-300 dark:text-zinc-600 hidden lg:block shrink-0" />
                        )}
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-base font-bold font-mono text-slate-900 dark:text-zinc-100">
                          {st.unit === 'Yards' ? formatQty(st.outputQty || 0) : Number(st.outputQty || 0).toLocaleString('en-LK')}{' '}
                          <span className="text-[10px] font-medium text-slate-400">{st.unit}</span>
                        </span>
                        <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-zinc-400">
                          {pct.toFixed(0)}%
                        </span>
                      </div>

                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden my-2">
                        <div
                          className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-zinc-400">
                        <span>{st.batchCount || 0} Batches</span>
                        {Number(st.wipQty || 0) > 0 ? (
                          <span className="px-1.5 py-0 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-mono font-semibold border border-amber-200/70 dark:border-amber-900/50">
                            WIP: {Number(st.wipQty).toLocaleString('en-LK')}
                          </span>
                        ) : (
                          <span className="font-mono truncate max-w-[110px]">{st.dateRangeText}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Analytical Charts Block */}
          {showCharts && chartData.length > 0 && (
            <div className={`p-3 sm:p-5 rounded-2xl border ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold tracking-tight">
                    {activeModule === 'sales' && 'Payment Method Breakdown (Rs.)'}
                    {activeModule === 'expenses' && 'Operational Expenses by Category (Rs.)'}
                    {activeModule === 'cheques' && 'Cheque Portfolio Realization Status (Rs.)'}
                    {activeModule === 'returns' && 'Return Reasons Distribution (Refund Rs.)'}
                    {activeModule === 'products' && 'Top Performing SKUs by Revenue (Rs.)'}
                    {activeModule === 'production' && 'Cutting vs Finishing Output Trends (Date / Batch)'}
                    {activeModule === 'suppliers' && 'Supplier Volume & Outstanding Debt'}
                    {activeModule === 'audit' && 'Cashier Revisions Frequency'}
                  </h3>
                  <p className="text-xs text-slate-400">Visual trend distribution for the selected reporting period</p>
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {activeModule === 'returns' ? (
                    <PieChart>
                      <Pie
                        data={chartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        label={({ name, percent }) => `${name} (${((percent || 0) * 100).toFixed(0)}%)`}
                      >
                        {chartData.map((_: unknown, index: number) => (
                          <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip formatter={(val: any) => formatRs(Number(val))} />
                    </PieChart>
                  ) : activeModule === 'production' ? (
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis dataKey="name" stroke={dark ? '#71717a' : '#94a3b8'} fontSize={11} />
                      <YAxis stroke={dark ? '#71717a' : '#94a3b8'} fontSize={11} />
                      <RechartsTooltip />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                      <Bar dataKey="cutQty" name="1. Cut Qty (Yard)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="sewnQty" name="2. Sewn Output" fill="#6366f1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="washedQty" name="3. In Wash / Washed" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="finishedQty" name="4. Finished / Packed" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  ) : activeModule === 'suppliers' ? (
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis dataKey="name" stroke={dark ? '#71717a' : '#94a3b8'} fontSize={11} />
                      <YAxis stroke={dark ? '#71717a' : '#94a3b8'} fontSize={11} />
                      <RechartsTooltip formatter={(val: any) => formatRs(Number(val))} />
                      <Bar dataKey="purchases" name="Total Purchases" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="due" name="Outstanding Debt" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  ) : (
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis dataKey="name" stroke={dark ? '#71717a' : '#94a3b8'} fontSize={11} />
                      <YAxis stroke={dark ? '#71717a' : '#94a3b8'} fontSize={11} />
                      <RechartsTooltip formatter={(val: any) => (activeModule === 'audit' ? `${val} revisions` : formatRs(Number(val)))} />
                      <Bar dataKey="value" name="Value" fill="#3b82f6" radius={[4, 4, 0, 0]}>
                        {chartData.map((_: unknown, index: number) => (
                          <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Interactive Data Preview Table with Stable Explicit Width Allocations & No Text Collapse */}
          <div className={`rounded-2xl border overflow-hidden ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
            {/* Cheque Portfolio Categorized Tabs & Quick Excel Export Bar */}
            {activeModule === 'cheques' && (
              <div className="p-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide max-w-full pb-0.5 sm:pb-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChequeTab('PENDING');
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                      activeChequeTab === 'PENDING'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="hidden sm:inline">Upcoming / Pending</span>
                    <span className="sm:hidden">Pending</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      activeChequeTab === 'PENDING' ? 'bg-amber-600 text-white' : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}>
                      {chequeDisplaySummary.pendingCount || 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveChequeTab('REALIZED');
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                      activeChequeTab === 'REALIZED'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="hidden sm:inline">Cleared / Realized</span>
                    <span className="sm:hidden">Cleared</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      activeChequeTab === 'REALIZED' ? 'bg-emerald-700 text-white' : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}>
                      {chequeDisplaySummary.realizedCount || 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveChequeTab('BOUNCED');
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                      activeChequeTab === 'BOUNCED'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="hidden sm:inline">Returned</span>
                    <span className="sm:hidden">Returned</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      activeChequeTab === 'BOUNCED' ? 'bg-rose-700 text-white' : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}>
                      {chequeDisplaySummary.bounceCount || 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveChequeTab('ALL');
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                      activeChequeTab === 'ALL'
                        ? 'bg-slate-800 dark:bg-zinc-200 text-white dark:text-zinc-900 shadow-xs'
                        : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="hidden sm:inline">All Cheques</span>
                    <span className="sm:hidden">All</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      activeChequeTab === 'ALL' ? 'bg-slate-900 dark:bg-zinc-300 text-white dark:text-zinc-900' : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}>
                      {chequeDisplaySummary.totalChequesCount || 0}
                    </span>
                  </button>
                </div>

                {/* Description / Party Tag Filter (Cheque Ledger) */}
                <div className="w-full sm:w-72">
                  <SearchableSelect
                    value={chequeDescriptionFilter}
                    onValueChange={(val) => {
                      setChequeDescriptionFilter(val || 'ALL');
                      setCurrentPage(1);
                    }}
                    options={chequeDescriptionOptions}
                    placeholder="Filter by Description / Party..."
                    searchPlaceholder="Search SKY LINE, AB IMPORTS, Thread..."
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Unified Single-Row Table Toolbar: Search + Inline Filters + Active Filter Pill + Single Clear + Showing Count */}
            {(() => {
              const trimmedSearch = searchQuery.trim();
              const hasDescFilter = activeModule === 'cheques' && chequeDescriptionFilter !== 'ALL';
              const hasSizeFilter = isSizeFilterSupported && selectedSizeFilter !== 'ALL';
              const hasAnyTableFilter = Boolean(trimmedSearch || hasDescFilter || hasSizeFilter);

              const filterTokens: string[] = [];
              if (hasDescFilter) {
                filterTokens.push(chequeDescriptionFilter === '__EMPTY__' ? 'No Description' : chequeDescriptionFilter);
              }
              if (hasSizeFilter) {
                filterTokens.push(`Size: ${selectedSizeFilter}`);
              }
              if (trimmedSearch) {
                filterTokens.push(`"${trimmedSearch}"`);
              }

              const chequeFilteredAmount =
                activeModule === 'cheques'
                  ? filteredRows.reduce((acc: number, r: any) => acc + (Number(r.amount) || 0), 0)
                  : 0;

              return (
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  {/* Left Group: Search Input + Section Inline Controls + Active Filter Pill & Single Clear */}
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                    <div className="relative w-full sm:w-60 md:w-64 shrink-0">
                      <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <Input
                        placeholder={activeModule === 'product-shops' ? 'Search product, shop name, town, or #INV...' : 'Search records...'}
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setCurrentPage(1);
                        }}
                        className="pl-9 h-9 text-xs dark:bg-zinc-950 dark:border-zinc-800"
                      />
                    </div>

                    {isSizeFilterSupported && sizeFilterOptions.length > 1 && (
                      <div className="w-36 shrink-0">
                        <SearchableSelect
                          options={sizeFilterOptions}
                          value={selectedSizeFilter}
                          onValueChange={(val) => {
                            setSelectedSizeFilter(val || 'ALL');
                            setCurrentPage(1);
                          }}
                          placeholder="All Sizes"
                          searchPlaceholder="Size..."
                        />
                      </div>
                    )}

                    {activeModule === 'product-shops' && filteredProductGroups.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleToggleAllProductGroups}
                        className="h-9 text-xs gap-1.5 rounded-xl shrink-0 cursor-pointer"
                      >
                        {areAllProductsCollapsed ? (
                          <>
                            <ChevronDown className="size-3.5" />
                            <span>Expand All</span>
                          </>
                        ) : (
                          <>
                            <ChevronUp className="size-3.5" />
                            <span>Collapse All</span>
                          </>
                        )}
                      </Button>
                    )}

                    {/* Inline Active Filter Summary Pill + Unified Single Clear Action */}
                    {hasAnyTableFilter && (
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/70 max-w-full truncate">
                          <span className="truncate">
                            Filtered: {filterTokens.join(' + ')}
                            {' • '}
                            {activeModule === 'product-shops'
                              ? `${filteredProductGroups.length} ${filteredProductGroups.length === 1 ? 'Product' : 'Products'}`
                              : activeModule === 'cheques'
                              ? `${filteredRows.length} ${filteredRows.length === 1 ? 'Cheque' : 'Cheques'} • ${formatRs(chequeFilteredAmount)}`
                              : `${filteredRows.length} ${filteredRows.length === 1 ? 'item' : 'items'}`}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            if (activeModule === 'cheques') setChequeDescriptionFilter('ALL');
                            if (isSizeFilterSupported) setSelectedSizeFilter('ALL');
                            setCurrentPage(1);
                          }}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-semibold border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-700 transition-colors cursor-pointer shrink-0"
                          title="Clear active search and table filters"
                        >
                          <X className="size-3.5" />
                          <span>Clear</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right Group: Pagination Item Count */}
                  <div className="shrink-0 flex items-center gap-2 ml-auto text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                    {activeModule === 'product-shops' ? (
                      <>
                        Showing <span className="font-semibold text-slate-700 dark:text-zinc-200">{filteredProductGroups.length > 0 ? productGroupsStartIndex + 1 : 0} – {Math.min(productGroupsStartIndex + PRODUCT_GROUPS_PAGE_SIZE, filteredProductGroups.length)}</span> of {filteredProductGroups.length} products
                      </>
                    ) : (
                      <>
                        Showing <span className="font-semibold text-slate-700 dark:text-zinc-200">{filteredRows.length > 0 ? startIndex + 1 : 0} – {Math.min(startIndex + PAGE_SIZE, filteredRows.length)}</span> of {filteredRows.length} items
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            {activeModule === 'product-shops' ? (
              <div className="p-3 sm:p-4 space-y-4 min-h-[360px]">
                {paginatedProductGroups.length === 0 ? (
                  <div className="py-16 text-center text-slate-400 text-xs">
                    No matching product shop distribution records found for the selected filters.
                  </div>
                ) : (
                  <>
                    {paginatedProductGroups.map((group: any, gIdx: number) => {
                      const rank = productGroupsStartIndex + gIdx + 1;
                      const isCollapsed = collapsedProductIds.has(group.productId);
                      const shops: any[] = group.shops || [];

                      return (
                        <div
                          key={group.productId}
                          className={`rounded-2xl border overflow-hidden transition-all ${
                            dark ? 'border-zinc-800 bg-zinc-900/50' : 'border-slate-200 bg-white shadow-xs'
                          }`}
                        >
                          {/* Clickable Product Group Header Bar */}
                          <button
                            type="button"
                            onClick={() => toggleProductGroupCollapse(group.productId)}
                            className={`w-full px-3.5 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                              dark
                                ? 'bg-zinc-900/90 hover:bg-zinc-800/80 border-b border-zinc-800'
                                : 'bg-slate-50/90 hover:bg-slate-100/80 border-b border-slate-200'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900 shrink-0">
                                #{rank}
                              </span>
                              <span className="font-bold text-sm text-slate-900 dark:text-zinc-100 truncate">
                                {group.productName}
                              </span>
                              {group.styleCode && (
                                <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0 border-slate-300 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 shrink-0">
                                  {group.styleCode}
                                </Badge>
                              )}
                              {group.category && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 shrink-0">
                                  {group.category}
                                </Badge>
                              )}
                            </div>

                            <div className="flex items-center gap-2 flex-wrap shrink-0">
                              <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-900/60">
                                {group.totalShops} {group.totalShops === 1 ? 'Shop' : 'Shops'}
                              </span>
                              <span className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                                Sold: {Number(group.totalSoldQty || 0).toLocaleString('en-LK')}
                              </span>
                              {Number(group.totalReturnedQty || 0) > 0 && (
                                <span className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
                                  Ret: {Number(group.totalReturnedQty).toLocaleString('en-LK')}
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
                                Net: {Number(group.totalNetQty || 0).toLocaleString('en-LK')} Pcs
                              </span>
                              <span className="font-mono font-bold text-xs sm:text-sm text-slate-900 dark:text-zinc-100 ml-1">
                                {formatRs(group.totalNetValue || 0)}
                              </span>
                              {isCollapsed ? (
                                <ChevronDown className="size-4 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronUp className="size-4 text-slate-400 shrink-0" />
                              )}
                            </div>
                          </button>

                          {!isCollapsed && (
                            <>
                              {/* Desktop Nested Shop Distribution Table */}
                              <div className="hidden md:block overflow-x-auto">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead>
                                    <tr className={`border-b text-[11px] uppercase tracking-wider ${
                                      dark ? 'bg-zinc-950/60 border-zinc-800 text-zinc-400' : 'bg-slate-50/60 border-slate-200 text-slate-500'
                                    }`}>
                                      <th className="py-2 px-3 font-semibold text-center w-10">#</th>
                                      <th className="py-2 px-3 font-semibold min-w-[180px]">Shop / Customer</th>
                                      <th className="py-2 px-3 font-semibold min-w-[155px] whitespace-nowrap">Date</th>
                                      <th className="py-2 px-3 font-semibold min-w-[130px]">Invoices</th>
                                      <th className="py-2 px-3 font-semibold min-w-[140px]">Size Breakdown</th>
                                      <th className="py-2 px-3 font-semibold text-center w-20">Sold</th>
                                      <th className="py-2 px-3 font-semibold text-center w-16">Ret</th>
                                      <th className="py-2 px-3 font-semibold text-center w-36">Net Qty &amp; Share</th>
                                      <th className="py-2 px-3 font-semibold text-right w-28">Net Value (Rs.)</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                                    {shops.map((s: any, sIdx: number) => {
                                      const invList: string[] = Array.isArray(s.invoiceNumbers) ? s.invoiceNumbers : [];
                                      const bdEntries = Object.entries(s.sizeBreakdown || {});
                                      const sharePct = Math.min(100, Math.max(0, Number(s.sharePercent || 0)));

                                      return (
                                        <tr
                                          key={`${group.productId}-${s.customerId || s.shopName}-${sIdx}`}
                                          className={dark ? 'hover:bg-zinc-800/30' : 'hover:bg-slate-50/80'}
                                        >
                                          <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                                            {sIdx + 1}
                                          </td>
                                          <td className="py-2.5 px-3">
                                            <div className="font-semibold text-slate-900 dark:text-zinc-100">
                                              {s.shopName}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 dark:text-zinc-400">
                                              {s.town && s.town !== '-' && (
                                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 font-medium">
                                                  <MapPin className="size-2.5 shrink-0" />
                                                  {s.town}
                                                </span>
                                              )}
                                              {s.phone && s.phone !== '-' && (
                                                <span className="font-mono">{s.phone}</span>
                                              )}
                                            </div>
                                          </td>
                                          <td className="py-2.5 px-3 align-top">
                                            {(() => {
                                              const entries: Array<{
                                                date: string;
                                                soldQty: number;
                                                returnedQty: number;
                                                netQty: number;
                                                invoiceNumbers?: string[];
                                              }> = Array.isArray(s.dateEntries) && s.dateEntries.length > 0
                                                ? s.dateEntries
                                                : (Array.isArray(s.saleDates) && s.saleDates.length > 0
                                                    ? s.saleDates
                                                    : s.lastPurchaseDate
                                                    ? [s.lastPurchaseDate]
                                                    : []
                                                  ).map((d: string) => ({
                                                    date: d,
                                                    soldQty: 0,
                                                    returnedQty: 0,
                                                    netQty: 0,
                                                    invoiceNumbers: [],
                                                  }));

                                              if (entries.length === 0) {
                                                return <span className="text-slate-400">-</span>;
                                              }

                                              const hasStructuredCounts = Array.isArray(s.dateEntries) && s.dateEntries.length > 0;

                                              return (
                                                <div className="flex flex-col gap-1 font-mono text-xs text-slate-600 dark:text-zinc-300">
                                                  {entries.map((entry) => {
                                                    const invText =
                                                      Array.isArray(entry.invoiceNumbers) && entry.invoiceNumbers.length > 0
                                                        ? entry.invoiceNumbers.join(', ')
                                                        : '';
                                                    const qtyParts: string[] = [];
                                                    if (entry.soldQty > 0) qtyParts.push(`Sold: ${entry.soldQty} pcs`);
                                                    if (entry.returnedQty > 0) qtyParts.push(`Ret: ${entry.returnedQty} pcs`);
                                                    const titleTip = [invText, qtyParts.join(', ')].filter(Boolean).join(' — ');

                                                    return (
                                                      <div
                                                        key={entry.date}
                                                        title={titleTip || entry.date}
                                                        className="flex items-center gap-1.5 whitespace-nowrap"
                                                      >
                                                        <span>{entry.date}</span>
                                                        {hasStructuredCounts && entry.soldQty > 0 && entry.returnedQty === 0 && (
                                                          <span className="px-1.5 py-0 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
                                                            {entry.soldQty}
                                                          </span>
                                                        )}
                                                        {hasStructuredCounts && entry.soldQty === 0 && entry.returnedQty > 0 && (
                                                          <span className="px-1.5 py-0 rounded text-[10px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                                                            -{entry.returnedQty} Ret
                                                          </span>
                                                        )}
                                                        {hasStructuredCounts && entry.soldQty > 0 && entry.returnedQty > 0 && (
                                                          <>
                                                            <span className="px-1.5 py-0 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
                                                              +{entry.soldQty}
                                                            </span>
                                                            <span className="px-1.5 py-0 rounded text-[10px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                                                              -{entry.returnedQty} Ret
                                                            </span>
                                                          </>
                                                        )}
                                                      </div>
                                                    );
                                                  })}
                                                </div>
                                              );
                                            })()}
                                          </td>
                                          <td className="py-2.5 px-3">
                                            <div className="flex flex-wrap gap-1">
                                              {invList.slice(0, 4).map((inv) => (
                                                <span
                                                  key={inv}
                                                  className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300"
                                                >
                                                  {inv}
                                                </span>
                                              ))}
                                              {invList.length > 4 && (
                                                <span className="text-[10px] font-mono text-slate-400">
                                                  +{invList.length - 4}
                                                </span>
                                              )}
                                            </div>
                                          </td>
                                          <td className="py-2.5 px-3">
                                            {bdEntries.length > 0 ? (
                                              <div className="flex flex-wrap gap-1 max-w-[190px]">
                                                {bdEntries.map(([sz, q]) => (
                                                  <span
                                                    key={sz}
                                                    className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300"
                                                  >
                                                    {sz}:{String(q)}
                                                  </span>
                                                ))}
                                              </div>
                                            ) : (
                                              <span className="text-slate-400">—</span>
                                            )}
                                          </td>
                                          <td className="py-2.5 px-3 text-center font-mono text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                                            {s.soldQty}
                                          </td>
                                          <td className="py-2.5 px-3 text-center font-mono whitespace-nowrap">
                                            {s.returnedQty > 0 ? (
                                              <span className="font-semibold text-amber-600 dark:text-amber-400">
                                                {s.returnedQty}
                                              </span>
                                            ) : (
                                              <span className="text-slate-400">—</span>
                                            )}
                                          </td>
                                          <td className="py-2.5 px-3">
                                            <div className="flex flex-col items-center gap-1">
                                              <div className="flex items-center gap-1.5">
                                                <Badge
                                                  variant="outline"
                                                  className="font-mono font-bold text-[11px] border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                                                >
                                                  {s.netQty}
                                                </Badge>
                                                <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400">
                                                  {sharePct.toFixed(1)}%
                                                </span>
                                              </div>
                                              <div className="w-24 h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                                                <div
                                                  className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                                                  style={{ width: `${sharePct}%` }}
                                                />
                                              </div>
                                            </div>
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                            {formatRs(s.netValue || 0)}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                  <tfoot>
                                    <tr className={`border-t font-bold text-[11px] ${
                                      dark ? 'border-zinc-800 bg-zinc-950/50 text-zinc-200' : 'border-slate-200 bg-slate-50/70 text-slate-800'
                                    }`}>
                                      <td className="py-2 px-3 text-right uppercase tracking-wider" colSpan={5}>
                                        Product Subtotal ({group.totalShops} {group.totalShops === 1 ? 'Shop' : 'Shops'})
                                      </td>
                                      <td className="py-2 px-3 text-center font-mono">
                                        {Number(group.totalSoldQty || 0).toLocaleString('en-LK')}
                                      </td>
                                      <td className="py-2 px-3 text-center font-mono text-amber-600 dark:text-amber-400">
                                        {Number(group.totalReturnedQty || 0) > 0 ? Number(group.totalReturnedQty).toLocaleString('en-LK') : '0'}
                                      </td>
                                      <td className="py-2 px-3 text-center font-mono text-blue-600 dark:text-blue-400">
                                        {Number(group.totalNetQty || 0).toLocaleString('en-LK')} Pcs
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                        {formatRs(group.totalNetValue || 0)}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              </div>

                              {/* Mobile / Tablet Stacked Shop Rows */}
                              <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800/60">
                                {shops.map((s: any, sIdx: number) => {
                                  const invList: string[] = Array.isArray(s.invoiceNumbers) ? s.invoiceNumbers : [];
                                  const bdEntries = Object.entries(s.sizeBreakdown || {});
                                  const sharePct = Math.min(100, Math.max(0, Number(s.sharePercent || 0)));

                                  return (
                                    <div key={`${group.productId}-m-${s.customerId || s.shopName}-${sIdx}`} className="p-3 space-y-2 text-xs">
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                          <span className="font-bold text-slate-900 dark:text-zinc-100 block break-words">
                                            {sIdx + 1}. {s.shopName}
                                          </span>
                                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-slate-500 dark:text-zinc-400">
                                            {Array.isArray(s.dateEntries) && s.dateEntries.length > 0 ? (
                                              s.dateEntries.map((entry: any) => {
                                                const isPureRet = entry.soldQty === 0 && entry.returnedQty > 0;
                                                const isMixed = entry.soldQty > 0 && entry.returnedQty > 0;
                                                const labelText = isMixed
                                                  ? `${entry.date}: +${entry.soldQty} / -${entry.returnedQty} Ret`
                                                  : isPureRet
                                                  ? `${entry.date}: -${entry.returnedQty} Ret`
                                                  : `${entry.date}: ${entry.soldQty}`;
                                                return (
                                                  <span
                                                    key={entry.date}
                                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono font-medium border ${
                                                      isPureRet
                                                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60'
                                                        : isMixed
                                                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/60'
                                                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700'
                                                    }`}
                                                  >
                                                    <Calendar className="size-2.5 shrink-0" />
                                                    {labelText}
                                                  </span>
                                                );
                                              })
                                            ) : ((Array.isArray(s.saleDates) && s.saleDates.length > 0) || s.lastPurchaseDate) ? (
                                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 font-mono font-medium text-slate-700 dark:text-zinc-300">
                                                <Calendar className="size-2.5 shrink-0" />
                                                {Array.isArray(s.saleDates) && s.saleDates.length > 0
                                                  ? s.saleDates.join(', ')
                                                  : s.lastPurchaseDate}
                                              </span>
                                            ) : null}
                                            {s.town && s.town !== '-' && (
                                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 font-medium">
                                                <MapPin className="size-2.5 shrink-0" />
                                                {s.town}
                                              </span>
                                            )}
                                            {s.phone && s.phone !== '-' && <span className="font-mono">{s.phone}</span>}
                                          </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                          <Badge
                                            variant="outline"
                                            className="text-xs px-2 py-0.5 font-mono font-bold border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                                          >
                                            {s.netQty} Pcs ({sharePct.toFixed(1)}%)
                                          </Badge>
                                          <div className="w-24 h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden mt-1 ml-auto">
                                            <div className="h-full rounded-full bg-blue-600" style={{ width: `${sharePct}%` }} />
                                          </div>
                                        </div>
                                      </div>

                                      {bdEntries.length > 0 && (
                                        <div className="flex flex-wrap gap-1">
                                          {bdEntries.map(([sz, q]) => (
                                            <span key={sz} className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                                              {sz}:{String(q)}
                                            </span>
                                          ))}
                                        </div>
                                      )}

                                      <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                                        <div className="flex flex-wrap gap-1">
                                          {invList.slice(0, 3).map((inv) => (
                                            <span key={inv} className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                                              {inv}
                                            </span>
                                          ))}
                                          {invList.length > 3 && <span className="text-[10px] text-slate-400">+{invList.length - 3}</span>}
                                        </div>
                                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                          {formatRs(s.netValue || 0)}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}

                    {/* Shared TablePagination (10 Product Groups per page) */}
                    <div className="pt-2">
                      <TablePagination
                        currentPage={currentPage}
                        totalPages={productGroupsTotalPages}
                        totalCount={filteredProductGroups.length}
                        pageSize={PRODUCT_GROUPS_PAGE_SIZE}
                        onPageChange={setCurrentPage}
                      />
                    </div>
                  </>
                )}
              </div>
            ) : (
              <>

            {/* Mobile / Tablet Responsive Audit Cards View (< 1024px) */}
            <div className="block lg:hidden p-3 sm:p-4 space-y-2.5 min-h-[360px] w-full overflow-x-hidden">
              {paginatedRows.length === 0 ? (
                <div className="py-16 text-center text-slate-400 text-xs">
                  No matching report records found.
                </div>
              ) : (
                paginatedRows.map((row, idx) => {
                  if (activeModule === 'customers') {
                    const dueBal = Number(row.outstandingBalance || 0);
                    const totalBilled = Number(row.totalBilled || 0);
                    const unpaidCount = Number(row.unpaidInvoicesCount || 0);
                    const totalInv = Number(row.totalInvoices || 0);
                    const isWholesale = String(row.type || '').toUpperCase() === 'WHOLESALE';
                    const phoneStr = row.phone && row.phone !== '-' ? String(row.phone) : '';

                    return (
                      <div
                        key={row.id || idx}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2.5 text-xs select-none"
                      >
                        {/* Top Row: Customer Name & Account Type Badge */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-sm text-slate-900 dark:text-zinc-100 break-words leading-snug block">
                              {startIndex + idx + 1}. {row.name}
                            </span>
                            {row.repName && row.repName !== '-' && (
                              <span className="text-[10px] text-slate-400 dark:text-zinc-500 block mt-0.5">
                                Rep: {row.repName}
                              </span>
                            )}
                          </div>
                          <Badge
                            variant="outline"
                            className={`text-[10px] px-2 py-0.5 font-bold uppercase shrink-0 ${
                              isWholesale
                                ? 'border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/30'
                                : 'border-slate-300 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-800/60'
                            }`}
                          >
                            {isWholesale ? 'WHOLESALE' : 'RETAIL'}
                          </Badge>
                        </div>

                        {/* Contact & Location Rows */}
                        <div className="space-y-1 text-[11px] text-slate-600 dark:text-zinc-400">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Phone className="size-3.5 text-blue-500 shrink-0" />
                            {phoneStr ? (
                              <a
                                href={`tel:${phoneStr.replace(/\s+/g, '')}`}
                                className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate"
                              >
                                {phoneStr}
                              </a>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </div>
                          <div className="flex items-start gap-1.5 min-w-0">
                            <MapPin className="size-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span className="break-words leading-snug text-slate-600 dark:text-zinc-300">
                              {row.fullAddress || '-'}
                            </span>
                          </div>
                        </div>

                        {/* Bottom 3-Column Metrics Grid */}
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80 text-[11px]">
                          <div className="flex flex-col">
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500">Bills</span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                              {unpaidCount} Due / {totalInv}
                            </span>
                          </div>
                          <div className="flex flex-col">
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500">Total Billed</span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                              {formatRs(totalBilled)}
                            </span>
                          </div>
                          <div className="flex flex-col text-right">
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500">Due Balance</span>
                            <span className={`font-mono font-bold ${
                              dueBal > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}>
                              {dueBal > 0 ? formatRs(dueBal) : 'Settled'}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (activeModule === 'cheques') {
                    const st = row.statusLabel || row.status || 'PENDING';
                    return (
                      <div
                        key={row.id || `${row.chequeNumber}-${idx}`}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2.5 text-xs select-none"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-bold text-xs text-amber-600 dark:text-amber-400 truncate">
                              #{row.chequeNumber || 'CHQ-N/A'}
                            </span>
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-1.5 py-0 font-semibold ${
                                st === 'REALIZED' || st === 'CLEARED'
                                  ? 'border-emerald-500 text-emerald-600 bg-emerald-500/10'
                                  : st === 'BOUNCED' || st === 'RETURNED'
                                  ? 'border-rose-500 text-rose-600 bg-rose-500/10'
                                  : 'border-amber-500 text-amber-600 bg-amber-500/10'
                              }`}
                            >
                              {st === 'BOUNCED' ? 'RETURNED' : st}
                            </Badge>
                            {row.maturityAlert && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                  row.maturityAlert === 'OVERDUE'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                    : row.maturityAlert === 'DUE_THIS_WEEK'
                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                }`}
                              >
                                {row.maturityAlert === 'OVERDUE' ? 'Overdue' : row.maturityAlert === 'DUE_THIS_WEEK' ? 'Due This Week' : 'Upcoming'}
                              </span>
                            )}
                          </div>
                          <div className="text-right text-[11px] font-mono shrink-0 leading-tight">
                            <div className="flex items-center justify-end gap-1 text-slate-700 dark:text-zinc-200 font-semibold">
                              <Calendar className="size-3 text-amber-500" />
                              <span>{row.chequeDate || '-'}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 dark:text-zinc-500">
                              Rcvd: {row.receivedDateYmd || formatLocalYMD(row.receivedDate || row.createdAt)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm truncate block">
                              {row.customerName || 'General Customer'}
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block truncate">
                              {row.bankName !== '-' ? `${row.bankName} Bank` : 'Cheque'} • Inv {row.invoiceNumber}
                              {row.customerPhone ? ` • ${row.customerPhone}` : ''}
                            </span>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block">Amount</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-zinc-100 text-sm">
                              {formatRs(row.amount)}
                            </span>
                          </div>
                        </div>

                        <div className="pt-1.5 border-t border-slate-100 dark:border-zinc-800/70 text-[11px] text-slate-600 dark:text-zinc-300 break-words">
                          <span className="font-semibold text-slate-400 dark:text-zinc-500 uppercase text-[10px] mr-1.5">Description:</span>
                          {row.chequeDescription || row.description || '—'}
                        </div>
                      </div>
                    );
                  }

                  if (activeModule === 'expenses') {
                    return (
                      <div
                        key={row.id || `${row.code}-${idx}`}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2.5 text-xs select-none"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-mono font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                              {row.code}
                            </span>
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                              {row.categoryName}
                            </Badge>
                            {row.subCategoryName && row.subCategoryName !== '-' && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300">
                                {row.subCategoryName}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-slate-400 font-mono shrink-0">
                            <Calendar className="size-3" />
                            <span>{row.date ? row.date.split('T')[0] : '-'}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-medium text-slate-900 dark:text-zinc-100 text-xs sm:text-sm truncate block">
                              {row.description || '-'}
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block truncate">
                              Recorded by: {row.createdByName} ({row.createdByRole || 'STAFF'})
                            </span>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block">Outflow</span>
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400 text-sm">
                              {formatRs(row.amount)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (activeModule === 'production') {
                    if (isSewnStage) {
                      return (
                        <div
                          key={row.id || `sewn-${idx}`}
                          className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2 text-xs select-none"
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-zinc-800/80">
                            <span className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400">
                              #{row.cuttingNo}
                            </span>
                            <div className="flex items-center gap-1 text-[11px] text-slate-400 font-mono shrink-0">
                              <Calendar className="size-3" />
                              <span>{row.sewnDateTime}</span>
                            </div>
                          </div>
                          <div className="font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm">
                            {row.garmentName || row.productName || '-'}
                            {row.sku && <span className="ml-1.5 text-[10px] font-mono text-slate-400">({row.sku})</span>}
                          </div>
                          <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                            <span>Operator: {row.operatorName || 'Supervisor'}</span>
                            <div className="font-mono flex items-center gap-2">
                              <strong className="text-emerald-600 dark:text-emerald-400">+{formatQty(row.sewnQty ?? row.quantity ?? 0)} Pcs</strong>
                              <span>Day: {formatQty(row.dayTotalQty || 0)}</span>
                              <strong className="text-slate-900 dark:text-white">Cum: {formatQty(row.cumulativeTotalQty || 0)}</strong>
                            </div>
                          </div>
                        </div>
                      );
                    }
                    if (isFinishingStage || row.rowType === 'FINISHING') {
                      const actType = String(row.actionType || 'IRON').toUpperCase();
                      const isPack = actType === 'PACK';
                      return (
                        <div
                          key={row.id || `fin-${idx}`}
                          className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2.5 text-xs select-none"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {row.rowType === 'FINISHING' && (
                                <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                                  FINISHING
                                </span>
                              )}
                              <Badge
                                variant="outline"
                                className={`text-[10px] px-2 py-0.5 font-bold ${
                                  isPack
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                    : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border-blue-300 dark:border-blue-800'
                                }`}
                              >
                                {row.rowType === 'FINISHING' ? `FIN • ${actType}` : actType}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1 text-[11px] text-slate-400 font-mono shrink-0">
                              <Calendar className="size-3" />
                              <span>{row.dateDisplay || String(row.date || '').slice(0, 10)}</span>
                              {row.timeDisplay && <span className="text-slate-500">{row.timeDisplay}</span>}
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 min-w-0">
                            {row.productImage ? (
                              <img
                                src={getProductImageUrl(row.productImage)}
                                alt=""
                                className="size-8 rounded-md object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                              />
                            ) : (
                              <div className="size-8 rounded-md bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-slate-400 shrink-0">
                                <Package className="size-3.5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <span className="font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm truncate block">
                                {row.productName || 'Garment'}
                              </span>
                              {row.sku && (
                                <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono block truncate">
                                  SKU: {row.sku}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-zinc-800/80 text-[11px]">
                            <span className="text-slate-400 dark:text-zinc-500 font-medium">Logged Quantity</span>
                            <span className={`font-mono font-bold text-sm ${isPack ? 'text-emerald-600 dark:text-emerald-400' : 'text-blue-600 dark:text-blue-400'}`}>
                              {formatQty(row.quantity || 0)} Pcs
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const numericCols = productionStageConfig.columns.filter((c) => c.isNumeric);
                    const statusText = productionStageConfig.columns.find((c) => c.key === 'status')?.getValue(row) || row.status || 'CUTTING';
                    const dateCol = productionStageConfig.columns.find((c) => c.key.toLowerCase().includes('date'));
                    const dateText = dateCol ? String(dateCol.getValue(row)) : (row.productionDate ? row.productionDate.split('T')[0] : '-');

                    return (
                      <div
                        key={row.id || `${row.productionNo}-${idx}`}
                        onClick={() => {
                          setSelectedProductionBatch(row);
                          setIsProductionBatchModalOpen(true);
                        }}
                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2.5 text-xs select-none cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-600 hover:bg-slate-50/80 dark:hover:bg-zinc-800/80 hover:shadow-sm transition-all"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-mono font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                              {row.cuttingNo || row.productionNo}
                            </span>
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold border-slate-300 dark:border-zinc-700">
                              {statusText}
                            </Badge>
                            {row.isPartialWashSync && (
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 font-semibold bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                                Partial Sync
                              </Badge>
                            )}
                            {!row.isPartialWashSync && productionViewMode === 'active' && (
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 font-semibold bg-cyan-50 text-cyan-700 border-cyan-300 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800">
                                Live WIP
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-slate-400 font-mono shrink-0">
                            <Calendar className="size-3" />
                            <span>{dateText}</span>
                          </div>
                        </div>

                        <div>
                          <span className="font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm truncate block">
                            {row.productName || 'Garment'}
                          </span>
                          {Array.isArray(row.targetProducts) &&
                            row.targetProducts.some((tp: any) => tp?.sizeBreakdown && Object.keys(tp.sizeBreakdown).length > 0) && (
                              <SizeBreakdownBadges
                                compact
                                sizeBreakdown={row.targetProducts.reduce((acc: Record<string, number>, tp: any) => {
                                  if (tp?.sizeBreakdown && typeof tp.sizeBreakdown === 'object') {
                                    Object.entries(tp.sizeBreakdown).forEach(([sz, q]) => {
                                      acc[sz] = (acc[sz] || 0) + (Number(q) || 0);
                                    });
                                  }
                                  return acc;
                                }, {})}
                              />
                            )}
                          {row.rawMaterialName && row.rawMaterialName !== '-' && (
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block truncate">
                              Fabric: {row.rawMaterialName}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80 text-[11px]">
                          {numericCols.map((col) => (
                            <div key={col.key} className="flex flex-col">
                              <span className="text-[10px] text-slate-400 dark:text-zinc-500 truncate">{col.header}</span>
                              <span className={`font-mono font-bold ${col.key === 'cutQtyYards' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-800 dark:text-zinc-200'}`}>
                                {col.getValue(row)} {col.unit || ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  // Unified card field resolution across all report modules
                  const recordId = row.invoiceNumber || (row.id ? `#${row.id}` : row.batchNumber || row.sku || `REC-${startIndex + idx + 1}`);
                  const recordDate = (row.date || row.createdAt || row.updatedAt || row.orderDate || '')?.split('T')[0] || '-';
                  const customerOrStyle = row.customerName || row.productName || row.materialName || row.supplierName || row.styleName || row.name || 'General Batch';
                  const subLabel = row.channel || row.category || row.variant || row.stage || row.cashier || '';
                  const statusVal = row.paymentMethod || row.status || (row.hasReturn ? 'Return Logged' : undefined);
                  
                  const grossVal = row.subtotal ?? row.totalPurchases ?? row.costValue ?? row.totalAmount ?? 0;
                  const discountVal = row.discount ?? 0;
                  const netVal = row.netTotal ?? row.totalAmount ?? row.totalRefund ?? row.retailValue ?? row.totalPurchases ?? 0;
                  const balanceVal = row.creditDue ?? row.outstandingBalance ?? (row.paidAmount !== undefined ? Math.max(0, netVal - row.paidAmount) : undefined);

                  return (
                    <div
                      key={row.id || `${recordId}-${idx}`}
                      className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 shadow-xs space-y-2.5 text-xs select-none transition-all"
                    >
                      {/* Top Row: Transaction/Batch ID, Status, Date */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                            {recordId}
                          </span>
                          {statusVal && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-semibold border-slate-300 dark:border-zinc-700">
                              {statusVal}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 font-mono shrink-0">
                          <Calendar className="size-3" />
                          <span>{recordDate}</span>
                        </div>
                      </div>

                      {/* Second Row: Customer / Style */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm truncate block">
                            {customerOrStyle}
                          </span>
                          {subLabel && (
                            <span className="text-[10px] text-slate-400 dark:text-zinc-500 block truncate">
                              {subLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Third Row: Financial Breakdown Grid (Gross, Discount, Net, Balance) */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80 text-[11px]">
                        <div className="flex flex-col">
                          <span className="text-[10px] text-slate-400 dark:text-zinc-500">Gross</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">
                            {formatRs(grossVal)}
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[10px] text-slate-400 dark:text-zinc-500">Discount</span>
                          <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                            {discountVal > 0 ? `-${formatRs(discountVal)}` : 'Rs. 0'}
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[10px] text-slate-400 dark:text-zinc-500">Net Total</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {formatRs(netVal)}
                          </span>
                        </div>
                        <div className="flex flex-col sm:text-right">
                          <span className="text-[10px] text-slate-400 dark:text-zinc-500">Balance / Due</span>
                          <span className={`font-mono font-bold ${
                            Number(balanceVal || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'
                          }`}>
                            {balanceVal !== undefined ? (Number(balanceVal) > 0 ? formatRs(balanceVal) : 'Rs. 0') : '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table View (>= 1024px) */}
            <div className="hidden lg:block overflow-x-auto min-h-[360px] max-h-[520px] overflow-y-auto scrollbar-thin">
              <table className="w-full min-w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={`border-b ${dark ? 'bg-zinc-950/80 border-zinc-800 text-zinc-400' : 'bg-slate-100/80 border-slate-200 text-slate-600'}`}>
                    {activeModule === 'sales' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Invoice #</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Date</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[160px]">Customer</th>
                        <th className="py-2.5 px-3 font-semibold w-24 min-w-[80px] text-center">ROLE</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Subtotal</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-24 min-w-[80px]">Discount</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[110px]">Net Total</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Paid</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Due / Debt</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Method</th>
                      </>
                    )}

            {activeModule === 'expenses' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-24 min-w-[90px]">Expense Code</th>
                        <th className="py-2.5 px-3 font-semibold w-24 min-w-[90px]">Date</th>
                        <th className="py-2.5 px-3 font-semibold w-32 min-w-[110px]">Primary Category</th>
                        <th className="py-2.5 px-3 font-semibold w-32 min-w-[110px]">Sub-Category</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Description</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Recorded By</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Amount (Rs.)</th>
                      </>
                    )}

                    {activeModule === 'returns' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Return ID</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Date</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Invoice #</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[140px]">Customer</th>
                        <th className="py-2.5 px-3 font-semibold w-36 min-w-[120px]">Reason</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Returned Items</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-20 min-w-[60px]">Qty</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Total Refund</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[90px]">Cash</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[90px]">Credit</th>
                      </>
                    )}

                    {activeModule === 'inventory' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-32 min-w-[110px]">SKU</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Product Name</th>
                        <th className="py-2.5 px-3 font-semibold w-32 min-w-[110px]">Category</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[90px]">Variant</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-24 min-w-[70px]">In Stock</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Cost Price</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Retail Price</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Cost Val.</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Retail Val.</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28 min-w-[90px]">Status</th>
                      </>
                    )}

            {activeModule === 'products' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-32 min-w-[110px]">SKU</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Product Name</th>
                        <th className="py-2.5 px-3 font-semibold w-32 min-w-[110px]">Category</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[90px]">Variant</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-24 min-w-[70px]">Sold Qty</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Sales Revenue</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28 min-w-[80px]">Current Stock</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-24 min-w-[80px]">Velocity</th>
                      </>
                    )}

                    {activeModule === 'materials' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[90px]">Code</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Material Name</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-20 min-w-[60px]">Unit</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[90px]">Current Stock</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[90px]">Alert Threshold</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Avg Unit Cost</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Total Valuation</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[90px]">Scrap in Period</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-24 min-w-[80px]">Status</th>
                      </>
                    )}

                            {activeModule === 'production' && (
                      <>
                        {productionStageConfig.columns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                              col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                            }`}
                          >
                            {col.header}
                          </th>
                        ))}
                      </>
                    )}

                    {activeModule === 'suppliers' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Supplier Name</th>
                        <th className="py-2.5 px-3 font-semibold w-36 min-w-[120px]">Contact / Phone</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-20 min-w-[60px]">GRNs</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Total Purchases</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Total Paid</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Outstanding Debt</th>
                      </>
                    )}

                    {activeModule === 'audit' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Invoice #</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[140px]">Customer</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Cashier</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Created Date</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Last Modified</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-24 min-w-[80px]">Delta (Min)</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28 min-w-[100px]">Amount</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28 min-w-[90px]">Has Returns</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Notes</th>
                      </>
                    )}

                    {activeModule === 'cheques' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Cheque #</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[140px]">Bank Name</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Maturity Date</th>
                        <th className="py-2.5 px-3 font-semibold w-28 min-w-[100px]">Invoice #</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[160px]">Customer</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32 min-w-[110px]">Amount</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28 min-w-[90px]">Status</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[160px] max-w-[220px]">Description</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28 min-w-[100px]">Maturity Alert</th>
                      </>
                    )}

                    {activeModule === 'customers' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold text-center w-12">#</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[170px]">Customer Name &amp; Type</th>
                        <th className="py-2.5 px-3 font-semibold w-32">Mobile Number</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[180px]">Address / City</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28">Pending Bills</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-32">Total Billed</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-36">Due Balance</th>
                      </>
                    )}

                    {activeModule === 'monthly_invoices' && (
                      <>
                        <th className="py-2.5 px-3 font-semibold w-24">Invoice #</th>
                        <th className="py-2.5 px-3 font-semibold w-24">Date</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[100px]">Town</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[150px]">Customer / Shop</th>
                        <th className="py-2.5 px-3 font-semibold min-w-[110px]">Rep / Role</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-24">Subtotal</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-20">Discount</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-24">Returns</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-24">Net Amount</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-24">Paid Amount</th>
                        <th className="py-2.5 px-3 font-semibold text-right w-28">Outstanding Due</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400">
                        No matching records found.
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((row: any, idx: number) => {
                      const isStripe = idx % 2 === 1;
                      return (
                        <tr
                          key={idx}
                          onClick={() => {
                            if (activeModule === 'production' && !isFinishingStage && row.rowType !== 'FINISHING') {
                              setSelectedProductionBatch(row);
                              setIsProductionBatchModalOpen(true);
                            }
                          }}
                          className={`transition-colors ${
                            activeModule === 'production' && !isFinishingStage && row.rowType !== 'FINISHING'
                              ? 'cursor-pointer hover:bg-slate-100/90 dark:hover:bg-zinc-800/90 group/prod'
                              : 'hover:bg-blue-50/50 dark:hover:bg-zinc-800/50'
                          } ${
                            isStripe ? (dark ? 'bg-zinc-900/30' : 'bg-slate-50/50') : ''
                          }`}
                        >
                          {activeModule === 'monthly_invoices' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                {row.invoiceNumber}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                                {row.dateYmd || formatLocalYMD(row.createdAt)}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                                {row.town || row.customer?.city || row.customer?.address || 'Unassigned'}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-zinc-100">
                                {row.customerName}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                                <span className="text-slate-700 dark:text-zinc-300">{row.salesRep || '-'}</span>{' '}
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${getRoleBadgeStyle(row.userRole)}`}>
                                  {row.userRole || 'SYSTEM'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatRs(row.subtotal)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                                {Number(row.discount || 0) > 0 ? `-${formatRs(row.discount)}` : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                {Number(row.returnedAmount || 0) > 0 ? formatRs(row.returnedAmount) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                {formatRs(row.totalAmount)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                {formatRs(row.paidAmount)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                                {Number(row.dueAmount || 0) > 0 ? formatRs(row.dueAmount) : '-'}
                              </td>
                            </>
                          )}

                          {activeModule === 'sales' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">{row.invoiceNumber}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{row.dateYmd || formatLocalYMD(row.createdAt)}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">
                                <div className="flex items-center gap-1.5">
                                  <span>{row.customerName}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPreviewCustomer(row.customer || { id: row.customerId, name: row.customerName, phone: row.customerPhone });
                                      setPreviewCustomerModalOpen(true);
                                    }}
                                    className="p-0.5 rounded text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
                                    title="Quick Customer Profile Preview"
                                    aria-label={`Preview customer profile for ${row.customerName}`}
                                  >
                                    <User size={12.5} />
                                  </button>
                                </div>
                                {row.customerPhone && row.customerPhone !== '-' && (
                                  <div className="text-[11px] text-slate-500 font-mono">{row.customerPhone}</div>
                                )}
                                {row.customerAddress && row.customerAddress !== '-' && (
                                  <div className="text-[10px] text-slate-400 truncate max-w-[200px]" title={row.customerAddress}>
                                    {row.customerAddress}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-center">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase border ${getRoleBadgeStyle(row.userRole || row.role)}`}>
                                  {row.userRole || row.role || 'SYSTEM'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">{formatRs(row.subtotal)}</td>
                              <td className="py-2.5 px-3 text-right text-slate-400 whitespace-nowrap">{row.discount > 0 ? `-${formatRs(row.discount)}` : '-'}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-zinc-100 whitespace-nowrap">{formatRs(row.totalAmount)}</td>
                              <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{formatRs(row.paidAmount)}</td>
                              <td className="py-2.5 px-3 text-right font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap">{row.dueAmount > 0 ? formatRs(row.dueAmount) : '-'}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <Badge variant="outline" className="text-[10px]">
                                  {row.paymentMethod}
                                </Badge>
                              </td>
                            </>
                          )}

            {activeModule === 'expenses' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">{row.code}</td>
                              <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-zinc-400 whitespace-nowrap">{row.date ? row.date.split('T')[0] : '-'}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <Badge variant="outline" className="text-[10px] bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700">
                                  {row.categoryName}
                                </Badge>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {row.subCategoryName && row.subCategoryName !== '-' ? (
                                  <Badge variant="outline" className="text-[10px] bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800">
                                    {row.subCategoryName}
                                  </Badge>
                                ) : (
                                  <span className="text-slate-400 text-xs">-</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.description || '-'}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                                <span className="font-medium text-slate-700 dark:text-zinc-300">{row.createdByName}</span>
                                <span className="text-[10px] text-slate-400 block">{row.createdByRole || 'STAFF'}</span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold font-mono text-rose-600 dark:text-rose-400 whitespace-nowrap">{formatRs(row.amount)}</td>
                            </>
                          )}

                          {activeModule === 'returns' && (
                            <>
                              <td className="py-2.5 px-3 font-mono text-blue-600 dark:text-blue-400 font-medium whitespace-nowrap">{row.returnId}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{row.returnDate?.split('T')[0]}</td>
                              <td className="py-2.5 px-3 font-mono whitespace-nowrap">{row.invoiceNumber}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.customerName}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <Badge variant="outline" className="text-[10px] bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800">
                                  {row.reason}
                                </Badge>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-400 break-words whitespace-normal">{row.itemsSummary}</td>
                              <td className="py-2.5 px-3 text-center font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{row.itemsCount}</td>
                              <td className="py-2.5 px-3 text-right font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">{formatRs(row.totalRefund)}</td>
                              <td className="py-2.5 px-3 text-right text-slate-500 whitespace-nowrap">{row.cashRefund > 0 ? formatRs(row.cashRefund) : '-'}</td>
                              <td className="py-2.5 px-3 text-right text-blue-500 whitespace-nowrap">{row.creditAdjustment > 0 ? formatRs(row.creditAdjustment) : '-'}</td>
                            </>
                          )}

                          {activeModule === 'inventory' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">{row.sku}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.productName}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{row.categoryName}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div>{row.variant}</div>
                                {(() => {
                                  const se = parseSizeStockJson(row.sizeStockJson);
                                  if (se.length === 0) return null;
                                  return (
                                    <div className="flex flex-wrap gap-0.5 mt-1 max-w-[200px]">
                                      {se.map((e) => (
                                        <span
                                          key={e.size}
                                          className={`px-1 py-0 rounded text-[9px] font-mono border ${
                                            selectedSizeFilter !== 'ALL' && e.size.toLowerCase() === selectedSizeFilter.toLowerCase()
                                              ? 'bg-blue-600 text-white border-blue-600 font-bold'
                                              : e.stock > 0
                                              ? 'bg-emerald-50/70 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/50'
                                              : 'bg-rose-50/70 text-rose-600 border-rose-200/70 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/50'
                                          }`}
                                        >
                                          {e.size}:{e.stock}
                                        </span>
                                      ))}
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                                {(() => {
                                  const se = parseSizeStockJson(row.sizeStockJson);
                                  const matchedEntry = selectedSizeFilter !== 'ALL'
                                    ? se.find((e) => e.size.toLowerCase() === selectedSizeFilter.toLowerCase())
                                    : null;
                                  return matchedEntry ? (
                                    <div className="flex flex-col items-center">
                                      <span className="text-blue-600 dark:text-blue-400 font-mono">{matchedEntry.stock}</span>
                                      <span className="text-[9px] font-normal text-slate-400">Size {matchedEntry.size} (Tot: {row.stock})</span>
                                    </div>
                                  ) : (
                                    row.stock
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">{formatRs(row.costPrice)}</td>
                              <td className="py-2.5 px-3 text-right font-medium text-slate-900 dark:text-zinc-100 whitespace-nowrap">{formatRs(row.retailPrice)}</td>
                              <td className="py-2.5 px-3 text-right text-amber-600 dark:text-amber-400 whitespace-nowrap">{formatRs(row.costValuation)}</td>
                              <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap">{formatRs(row.retailValuation)}</td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${
                                    row.status === 'In Stock'
                                      ? 'text-emerald-600 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20'
                                      : row.status === 'Low Stock'
                                      ? 'text-amber-600 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20'
                                      : 'text-rose-600 border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/20'
                                  }`}
                                >
                                  {row.status}
                                </Badge>
                              </td>
                            </>
                          )}

            {activeModule === 'products' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">{row.sku}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.productName}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{row.categoryName}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div>{row.variantName}</div>
                                {(() => {
                                  const bd = parseSizeBreakdownJson(row.soldSizeBreakdown);
                                  const bdStr = formatSizeBreakdownCompact(bd, true);
                                  const se = parseSizeStockJson(row.sizeStockJson);
                                  return (
                                    <>
                                      {bdStr && (
                                        <div className="text-[9.5px] font-mono text-blue-600 dark:text-blue-400 mt-0.5">
                                          Sold: {bdStr}
                                        </div>
                                      )}
                                      {se.length > 0 && (
                                        <div className="flex flex-wrap gap-0.5 mt-0.5 max-w-[180px]">
                                          {se.map((e) => (
                                            <span key={e.size} className="px-1 py-0 rounded text-[9px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                                              {e.size}:{e.stock}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{row.soldQty}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-zinc-100 whitespace-nowrap">{formatRs(row.totalRevenue)}</td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">{row.currentStock}</td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${
                                    row.velocity === 'Fast'
                                      ? 'text-emerald-600 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20'
                                      : row.velocity === 'Slow'
                                      ? 'text-rose-600 border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/20'
                                      : 'text-blue-600 border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/20'
                                  }`}
                                >
                                  {row.velocity}
                                </Badge>
                              </td>
                            </>
                          )}

                          {activeModule === 'materials' && (
                            <>
                              <td className="py-2.5 px-3 font-mono text-blue-600 dark:text-blue-400 font-medium whitespace-nowrap">{row.code}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.name}</td>
                              <td className="py-2.5 px-3 text-center text-slate-500 uppercase text-[10px] whitespace-nowrap">{row.unit}</td>
                              <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                                <span>{formatQty2(Math.max(0, Number(row.currentStock || 0)), true)}</span>
                                {Number(row.deficitQty || 0) > 0 && (
                                  <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-mono text-[10px] font-bold">
                                    Deficit: -{formatQty2(row.deficitQty, true)}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-400 whitespace-nowrap">{row.alertThreshold}</td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">{formatRs(row.unitCostAverage)}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{formatRs(row.totalValuation)}</td>
                              <td className="py-2.5 px-3 text-right text-rose-500 whitespace-nowrap">{row.periodScrap > 0 ? `${row.periodScrap} ${row.unit}` : '-'}</td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${
                                    row.status === 'Optimal'
                                      ? 'text-emerald-600 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20'
                                      : 'text-rose-600 border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/20'
                                  }`}
                                >
                                  {row.status}
                                </Badge>
                              </td>
                            </>
                          )}

                          {activeModule === 'production' && (
                            <>
                              {productionStageConfig.columns.map((col) => {
                                const val = col.getValue(row);
                                if (col.key === 'cuttingNo') {
                                  if (row.rowType === 'FINISHING') {
                                    return (
                                      <td key={col.key} className="py-2.5 px-3 font-mono whitespace-nowrap">
                                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-semibold text-slate-600 dark:text-zinc-300">
                                          FINISHING
                                        </span>
                                      </td>
                                    );
                                  }
                                  return (
                                    <td key={col.key} className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                      <div className="flex items-center gap-1.5">
                                        <span>{val}</span>
                                        <span className="text-[10px] text-slate-400 opacity-60 group-hover/prod:opacity-100 group-hover/prod:text-blue-600 transition-opacity">↗</span>
                                      </div>
                                    </td>
                                  );
                                }
                                if (col.key === 'dateTime') {
                                  return (
                                    <td key={col.key} className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                                      <div className="flex flex-col leading-tight">
                                        <span className="font-semibold text-slate-800 dark:text-zinc-200">
                                          {row.dateDisplay || (row.date ? String(row.date).slice(0, 10) : '-')}
                                        </span>
                                        {row.timeDisplay && (
                                          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                                            {row.timeDisplay}
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                  );
                                }
                                if (col.key === 'productName') {
                                  return (
                                    <td key={col.key} className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">
                                      <div className="flex items-center gap-2">
                                        {row.productImage ? (
                                          <img
                                            src={getProductImageUrl(row.productImage)}
                                            alt=""
                                            className="size-7 rounded-md object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                                          />
                                        ) : (
                                          <div className="size-7 rounded-md bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-slate-400 shrink-0">
                                            <Package className="size-3.5" />
                                          </div>
                                        )}
                                        <div className="min-w-0">
                                          <span className="font-semibold text-slate-900 dark:text-white block">{row.productName || val}</span>
                                          {(isFinishingStage || row.rowType === 'FINISHING') && row.sku && (
                                            <span className="text-[11px] text-slate-400 dark:text-zinc-500 font-mono block">
                                              SKU: {row.sku}
                                            </span>
                                          )}
                                          {Array.isArray(row.targetProducts) && row.targetProducts.some((tp: any) => tp?.sizeBreakdown && Object.keys(tp.sizeBreakdown).length > 0) && (
                                            <div className="flex flex-wrap gap-1 mt-1">
                                              {Object.entries(
                                                row.targetProducts.reduce((acc: Record<string, number>, tp: any) => {
                                                  if (tp?.sizeBreakdown && typeof tp.sizeBreakdown === 'object') {
                                                    for (const [sz, qty] of Object.entries(tp.sizeBreakdown)) {
                                                      const n = Number(qty || 0);
                                                      if (n > 0) acc[sz] = (acc[sz] || 0) + n;
                                                    }
                                                  }
                                                  return acc;
                                                }, {})
                                              )
                                                .slice(0, 6)
                                                .map(([sz, qty]) => (
                                                  <span
                                                    key={sz}
                                                    className="inline-flex items-center px-1.5 py-0 rounded text-[10px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-zinc-700"
                                                  >
                                                    {sz}:{String(qty)}
                                                  </span>
                                                ))}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    </td>
                                  );
                                }
                                if (col.key === 'actionType') {
                                  const actUpper = String(val || 'IRON').toUpperCase();
                                  const isPack = actUpper === 'PACK';
                                  return (
                                    <td key={col.key} className="py-2.5 px-3 text-center whitespace-nowrap">
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] font-bold ${
                                          isPack
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                            : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border-blue-300 dark:border-blue-800'
                                        }`}
                                      >
                                        {actUpper}
                                      </Badge>
                                    </td>
                                  );
                                }
                                if (col.key === 'status') {
                                  if (row.rowType === 'FINISHING') {
                                    const actUpper = String(row.actionType || 'IRON').toUpperCase();
                                    const isPack = actUpper === 'PACK';
                                    return (
                                      <td key={col.key} className="py-2.5 px-3 text-center whitespace-nowrap">
                                        <Badge
                                          variant="outline"
                                          className={`text-[10px] font-semibold ${
                                            isPack
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                              : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
                                          }`}
                                        >
                                          FIN • {actUpper}
                                        </Badge>
                                      </td>
                                    );
                                  }
                                  return (
                                    <td key={col.key} className="py-2.5 px-3 text-center whitespace-nowrap">
                                      <div className="inline-flex flex-col items-center gap-1">
                                        <Badge
                                          variant="outline"
                                          className={`text-[10px] font-semibold ${
                                            row.status === 'COMPLETED' && row.isStockSynced
                                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                              : row.status === 'FINISHED_PENDING_STOCK' || (!row.isStockSynced && row.completedQty > 0 && !row.isPartialWashSync)
                                              ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border-purple-300 dark:border-purple-800'
                                              : row.status === 'CUTTING'
                                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                                              : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800'
                                          }`}
                                        >
                                          {val}
                                        </Badge>
                                        {row.isPartialWashSync && (
                                          <span className="inline-flex items-center px-1.5 py-0 rounded text-[9px] font-semibold bg-amber-50 text-amber-700 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                                            Partial Sync
                                          </span>
                                        )}
                                        {!row.isPartialWashSync && productionViewMode === 'active' && (
                                          <span className="inline-flex items-center px-1.5 py-0 rounded text-[9px] font-semibold bg-cyan-50 text-cyan-700 border border-cyan-300 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800">
                                            Live WIP
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                  );
                                }
                                const showPriorCut =
                                  col.key === 'cutQtyYards' &&
                                  Number(row.cutQtyYards ?? 0) === 0 &&
                                  Number(row.totalCutQtyYards ?? 0) > 0;
                                const showPriorIntake =
                                  col.key === 'lineIntakeQty' &&
                                  Number(row.lineIntakeQty ?? row.lineSentQty ?? 0) === 0 &&
                                  Number(row.sewnQty ?? 0) > 0 &&
                                  Number(row.totalLineIntakeQty ?? 0) > 0;
                                return (
                                  <td
                                    key={col.key}
                                    className={`py-2.5 px-3 whitespace-nowrap ${
                                      col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                                    } ${col.isNumeric ? 'font-mono font-bold' : 'text-slate-600 dark:text-zinc-300'} ${
                                      col.key === 'cutQtyYards'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : col.key === 'pendingAtWash' && Number(col.getNumericValue?.(row) || 0) > 0
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : ''
                                    }`}
                                  >
                                    {col.key === 'pendingAtWash' && Number(col.getNumericValue?.(row) || 0) > 0 ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                        {val}
                                      </span>
                                    ) : (
                                      <div>{val}</div>
                                    )}
                                    {showPriorCut && (
                                      <div className="text-[10px] font-normal text-slate-400 dark:text-zinc-500">
                                        Prior: {formatQty(Number(row.totalCutQtyYards))} Yd
                                      </div>
                                    )}
                                    {showPriorIntake && (
                                      <div className="text-[10px] font-normal text-slate-400 dark:text-zinc-500">
                                        Prior: {formatQty(Number(row.totalLineIntakeQty))}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                            </>
                          )}

                          {activeModule === 'suppliers' && (
                            <>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.supplierName}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{row.phone}</td>
                              <td className="py-2.5 px-3 text-center font-medium whitespace-nowrap">{row.grnCount}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-zinc-100 whitespace-nowrap">{formatRs(row.totalPurchases)}</td>
                              <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{formatRs(row.totalPaid)}</td>
                              <td className="py-2.5 px-3 text-right font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">{row.outstandingBalance > 0 ? formatRs(row.outstandingBalance) : '-'}</td>
                            </>
                          )}

                          {activeModule === 'audit' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">{row.invoiceNumber}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">{row.customerName}</td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-400 whitespace-nowrap">{row.cashier}</td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{row.dateYmd || formatLocalYMD(row.createdAt)}</td>
                              <td className="py-2.5 px-3 text-amber-600 dark:text-amber-400 whitespace-nowrap">{row.updatedAt?.split('T')[0]}</td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700 dark:text-zinc-300 whitespace-nowrap">+{row.timeDeltaMinutes}m</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-zinc-100 whitespace-nowrap">{formatRs(row.totalAmount)}</td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                {row.hasReturn ? (
                                  <Badge variant="outline" className="text-[10px] text-rose-600 border-rose-300 bg-rose-50 dark:bg-rose-950/20">
                                    Return Logged
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-[10px] text-slate-400">
                                    Standard Edit
                                  </Badge>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-400 break-words whitespace-normal">{row.userNotes}</td>
                            </>
                          )}

                          {activeModule === 'cheques' && (
                            <>
                              <td className="py-2.5 px-3 font-mono font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                #{row.chequeNumber || 'N/A'}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200 break-words whitespace-normal">
                                {row.bankName !== '-' ? row.bankName : '-'}
                              </td>
                              <td className="py-2.5 px-3 font-mono whitespace-nowrap leading-tight">
                                <div className="font-semibold text-slate-800 dark:text-zinc-200">
                                  {row.chequeDate || '-'}
                                </div>
                                <div className="text-[10px] text-slate-400 dark:text-zinc-500">
                                  Rcvd: {row.receivedDateYmd || formatLocalYMD(row.receivedDate || row.createdAt)}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                {row.invoiceNumber || '-'}
                              </td>
                              <td className="py-2.5 px-3 break-words whitespace-normal">
                                <div className="font-medium text-slate-800 dark:text-zinc-200">{row.customerName}</div>
                                {row.customerPhone && <div className="text-[10px] text-slate-400 font-mono">{row.customerPhone}</div>}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                                {formatRs(row.amount)}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-bold uppercase ${
                                    (row.statusLabel || row.status) === 'REALIZED' || (row.statusLabel || row.status) === 'CLEARED' || (row.statusLabel || row.status) === 'COMPLETE'
                                      ? 'text-emerald-600 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20'
                                      : (row.statusLabel || row.status) === 'BOUNCED' || (row.statusLabel || row.status) === 'RETURNED'
                                      ? 'text-rose-600 border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/20'
                                      : 'text-amber-600 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20'
                                  }`}
                                >
                                  {(row.statusLabel || row.status) === 'REALIZED' || (row.statusLabel || row.status) === 'CLEARED' || (row.statusLabel || row.status) === 'COMPLETE'
                                    ? 'COMPLETE'
                                    : (row.statusLabel || row.status) === 'BOUNCED' || (row.statusLabel || row.status) === 'RETURNED'
                                    ? 'RETURNED'
                                    : (row.statusLabel || row.status || 'PENDING')}
                                </Badge>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-300 max-w-[220px] break-words whitespace-normal">
                                {row.chequeDescription || row.description || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                {row.maturityAlert &&
                                row.maturityAlert !== 'N/A' &&
                                (row.statusLabel || row.status) !== 'REALIZED' &&
                                (row.statusLabel || row.status) !== 'CLEARED' &&
                                (row.statusLabel || row.status) !== 'COMPLETE' ? (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                      row.maturityAlert === 'OVERDUE'
                                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                        : row.maturityAlert === 'DUE_THIS_WEEK'
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                        : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                                    }`}
                                  >
                                    {row.maturityAlert === 'OVERDUE' ? 'Overdue' : row.maturityAlert === 'DUE_THIS_WEEK' ? 'Due This Week' : 'Upcoming'}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[10px]">-</span>
                                )}
                              </td>
                            </>
                          )}

                          {activeModule === 'customers' && (() => {
                            const dueBal = Number(row.outstandingBalance || 0);
                            const totalBilled = Number(row.totalBilled || 0);
                            const unpaidCount = Number(row.unpaidInvoicesCount || 0);
                            const totalInv = Number(row.totalInvoices || 0);
                            const isWholesale = String(row.type || '').toUpperCase() === 'WHOLESALE';
                            const phoneStr = row.phone && row.phone !== '-' ? String(row.phone) : '';

                            return (
                              <>
                                <td className="py-2.5 px-3 text-center font-mono text-slate-500 dark:text-zinc-400">
                                  {startIndex + idx + 1}
                                </td>
                                <td className="py-2.5 px-3 break-words whitespace-normal">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                      {row.name}
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className={`text-[9px] px-1.5 py-0 font-bold uppercase ${
                                        isWholesale
                                          ? 'border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/30'
                                          : 'border-slate-300 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-800/60'
                                      }`}
                                    >
                                      {isWholesale ? 'WHOLESALE' : 'RETAIL'}
                                    </Badge>
                                  </div>
                                  {row.repName && row.repName !== '-' && (
                                    <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-0.5">
                                      Rep: {row.repName}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                                  {phoneStr ? (
                                    <a
                                      href={`tel:${phoneStr.replace(/\s+/g, '')}`}
                                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                                    >
                                      {phoneStr}
                                    </a>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-300 break-words whitespace-normal">
                                  {row.fullAddress || '-'}
                                </td>
                                <td className="py-2.5 px-3 text-center font-mono whitespace-nowrap">
                                  {unpaidCount > 0 ? (
                                    <span className="font-bold text-amber-600 dark:text-amber-400">
                                      {unpaidCount} Due
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">0</span>
                                  )}
                                  <span className="text-slate-400 dark:text-zinc-500 text-[10px] ml-1">
                                    / {totalInv}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800 dark:text-zinc-200 whitespace-nowrap">
                                  {formatRs(totalBilled)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                                  {dueBal > 0 ? (
                                    <span className="text-rose-600 dark:text-rose-400">{formatRs(dueBal)}</span>
                                  ) : (
                                    <span className="text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
                                      Settled
                                    </span>
                                  )}
                                </td>
                              </>
                            );
                          })()}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {activeModule === 'monthly_invoices' && filteredRows.length > 0 && (
                  <tfoot>
                    <tr className={`border-t-2 font-bold text-xs ${dark ? 'border-zinc-700 bg-zinc-900/90 text-zinc-100' : 'border-slate-300 bg-slate-50 text-slate-900'}`}>
                      <td className="py-2.5 px-3 uppercase tracking-wider" colSpan={5}>
                        TOTALS ({summary.orderCount ?? filteredRows.length} Invoices)
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        {formatRs(summary.totalSubtotal || 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                        {Number(summary.totalDiscount || 0) > 0 ? `-${formatRs(summary.totalDiscount)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-600 dark:text-amber-400 whitespace-nowrap">
                        {formatRs(summary.totalReturns || 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        {formatRs(summary.netSales || 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {formatRs(summary.totalPaid || 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatRs(summary.totalDue || 0)}
                      </td>
                    </tr>
                  </tfoot>
                )}

                {activeModule === 'sales' && filteredRows.length > 0 && (() => {
                  const sumSub = filteredRows.reduce((s: number, r: any) => s + Number(r.subtotal || 0), 0);
                  const sumDisc = filteredRows.reduce((s: number, r: any) => s + Number(r.discount || 0), 0);
                  const sumNet = filteredRows.reduce((s: number, r: any) => s + Number(r.totalAmount || 0), 0);
                  const sumPaid = filteredRows.reduce((s: number, r: any) => s + Number(r.paidAmount || 0), 0);
                  const sumDue = filteredRows.reduce((s: number, r: any) => s + Number(r.dueAmount || 0), 0);

                  return (
                    <tfoot>
                      <tr className={`border-t-2 font-bold text-xs ${dark ? 'border-zinc-700 bg-zinc-900/90 text-zinc-100' : 'border-slate-300 bg-slate-50 text-slate-900'}`}>
                        <td className="py-2.5 px-3 uppercase tracking-wider" colSpan={4}>
                          TOTAL ({filteredRows.length} Sales Invoices)
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                          {formatRs(sumSub)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                          {sumDisc > 0 ? `-${formatRs(sumDisc)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                          {formatRs(sumNet)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {formatRs(sumPaid)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {formatRs(sumDue)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  );
                })()}

                {activeModule === 'customers' && filteredRows.length > 0 && (() => {
                  const totalFilteredBilled = filteredRows.reduce((s: number, r: any) => s + Number(r.totalBilled || 0), 0);
                  const totalFilteredDue = filteredRows.reduce((s: number, r: any) => s + Number(r.outstandingBalance || 0), 0);
                  const totalDueAccounts = filteredRows.filter((r: any) => Number(r.outstandingBalance || 0) > 0).length;

                  return (
                    <tfoot>
                      <tr className={`border-t-2 font-bold text-xs ${dark ? 'border-zinc-700 bg-zinc-900/90 text-zinc-100' : 'border-slate-300 bg-slate-50 text-slate-900'}`}>
                        <td className="py-2.5 px-3 text-center uppercase tracking-wider" colSpan={4}>
                          TOTAL ({filteredRows.length} Customers • {totalDueAccounts} With Due)
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-amber-600 dark:text-amber-400 whitespace-nowrap">
                          {totalDueAccounts} Due
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                          {formatRs(totalFilteredBilled)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {formatRs(totalFilteredDue)}
                        </td>
                      </tr>
                    </tfoot>
                  );
                })()}
                {activeModule === 'production' && filteredRows.length > 0 && (() => {
                  const batchOnlyRows = filteredRows.filter((r: any) => r?.rowType !== 'FINISHING');
                  const finOnlyRows = filteredRows.filter((r: any) => r?.rowType === 'FINISHING');
                  const finIronSum = finOnlyRows.reduce((acc: number, r: any) => acc + Number(r.ironedQty || 0), 0);
                  const finPackSum = finOnlyRows.reduce((acc: number, r: any) => acc + Number(r.packedQty || 0), 0);

                  return (
                  <tfoot>
                    <tr className={`border-t-2 font-bold text-xs ${dark ? 'border-zinc-700 bg-zinc-900/90 text-zinc-100' : 'border-slate-300 bg-slate-50 text-slate-900'}`}>
                      {productionStageConfig.columns.map((col, idx) => {
                        if (idx === 0) {
                          return (
                            <td key={col.key} className="py-2.5 px-3 font-bold uppercase tracking-wider">
                              Total
                            </td>
                          );
                        }
                        if (col.isNumeric && col.getNumericValue) {
                          if (isAllStages && col.key === 'finishedQty') {
                            return (
                              <td
                                key={col.key}
                                className="py-2.5 px-3 font-mono font-bold whitespace-nowrap text-center"
                              >
                                <div className="flex flex-col items-center leading-tight">
                                  <span className="text-blue-600 dark:text-blue-400">
                                    Ironed: {finIronSum.toLocaleString('en-LK')}
                                  </span>
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    Packed: {finPackSum.toLocaleString('en-LK')}
                                  </span>
                                </div>
                              </td>
                            );
                          }
                          const colSum = batchOnlyRows.reduce((acc: number, r: any) => acc + col.getNumericValue!(r), 0);
                          return (
                            <td
                              key={col.key}
                              className={`py-2.5 px-3 font-mono font-bold whitespace-nowrap ${
                                col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                              }`}
                            >
                              {formatQty(colSum)} {col.unit || ''}
                            </td>
                          );
                        }
                        if (col.key === 'status') {
                          return (
                            <td key={col.key} className="py-2.5 px-3 text-center font-mono whitespace-nowrap">
                              {finOnlyRows.length > 0
                                ? `${batchOnlyRows.length} Batches • ${finOnlyRows.length} Fin.`
                                : `${batchOnlyRows.length} Batches`}
                            </td>
                          );
                        }
                        if (col.key === 'actionType') {
                          return (
                            <td key={col.key} className="py-2.5 px-3 text-center font-mono">
                              {filteredRows.length} Records
                            </td>
                          );
                        }
                        return <td key={col.key} className="py-2.5 px-3" />;
                      })}
                    </tr>
                  </tfoot>
                  );
                })()}
              </table>
            </div>

            {/* Standardized Table Pagination */}
            {filteredRows.length > 0 && (
              <div className="p-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/30">
                <TablePagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  totalCount={filteredRows.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCurrentPage}
                />
              </div>
            )}
              </>
            )}
          </div>

          {/* Separate Sales Returns & Credit Notes (Deductions) Table — Desktop & Mobile */}
          {activeModule === 'sales' && Array.isArray(reportData?.returnItems) && reportData.returnItems.length > 0 && (
            <div className={`mt-4 rounded-2xl border overflow-hidden ${dark ? 'bg-zinc-900/70 border-zinc-800/80' : 'bg-white border-slate-200 shadow-sm'}`}>
              <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${dark ? 'border-zinc-800 bg-amber-950/20' : 'border-amber-200/80 bg-amber-50/60'}`}>
                <div className="flex items-center gap-2 min-w-0">
                  <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-100 truncate">
                    Sales Returns &amp; Credit Notes (Deductions) ({reportData.returnItems.length})
                  </h4>
                </div>
                <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                  Total: -{formatRs(summary.totalReturns || 0)}
                </span>
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className={`border-b ${dark ? 'bg-zinc-950/80 border-zinc-800 text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Inv #</th>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Date</th>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Customer</th>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Processed By</th>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Type</th>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider">Notes</th>
                      <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                    {reportData.returnItems.map((ret: any) => (
                      <tr key={ret.id} className="hover:bg-amber-50/30 dark:hover:bg-zinc-800/40">
                        <td className="py-2.5 px-3 font-mono font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {ret.invoiceNumber}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                          {ret.dateYmd || formatLocalYMD(ret.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-zinc-200">
                          {ret.customerName}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span>{ret.salesRep || '-'}</span>{' '}
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${getRoleBadgeStyle(ret.userRole)}`}>
                            {ret.userRole || 'SYSTEM'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300">
                            {ret.type === 'RETURN_BILL' ? 'Return Bill' : 'Item Return'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 dark:text-zinc-400">
                          {ret.reason || 'Customer Return'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          -{formatRs(ret.returnAmount || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className={`border-t-2 font-bold ${dark ? 'bg-zinc-950/70 border-zinc-700 text-zinc-100' : 'bg-amber-50/40 border-amber-200 text-slate-900'}`}>
                      <td colSpan={6} className="py-2.5 px-3 text-right uppercase tracking-wider text-[11px]">
                        TOTAL ({reportData.returnItems.length} Deductions)
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        -{formatRs(summary.totalReturns || 0)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Mobile Return Deduction Cards */}
              <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800/60">
                {reportData.returnItems.map((ret: any) => (
                  <div key={ret.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-xs text-amber-700 dark:text-amber-400">
                          {ret.invoiceNumber}
                        </span>
                        <span className="mx-1.5 text-slate-300 dark:text-zinc-700">•</span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                          {ret.dateYmd || formatLocalYMD(ret.createdAt)}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-xs text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        -{formatRs(ret.returnAmount || 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-zinc-200 truncate">
                        {ret.customerName}
                      </span>
                      <Badge variant="outline" className="text-[10px] shrink-0 border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300">
                        {ret.type === 'RETURN_BILL' ? 'Return Bill' : 'Item Return'}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                      <span className="truncate">{ret.reason || 'Customer Return'}</span>
                      <span className="shrink-0">
                        {ret.salesRep || '-'}{' '}
                        <span className={`px-1 py-0.5 rounded text-[9px] font-bold uppercase border ${getRoleBadgeStyle(ret.userRole)}`}>
                          {ret.userRole || 'SYSTEM'}
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
                <div className={`px-3.5 py-2.5 flex items-center justify-between text-xs font-bold ${dark ? 'bg-zinc-950/70 text-zinc-100' : 'bg-amber-50/50 text-slate-900'}`}>
                  <span className="uppercase tracking-wider text-[11px]">TOTAL ({reportData.returnItems.length} Deductions)</span>
                  <span className="font-mono text-amber-700 dark:text-amber-400">-{formatRs(summary.totalReturns || 0)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ⭐ FINANCIAL AUDIT BREAKDOWN MODAL */}
      <FinancialAuditModal
        isOpen={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        activeMetric={auditFocusMetric}
        data={{
          grossRevenue: summary.grossSales ?? summary.grossRevenue ?? 0,
          totalDiscount: summary.totalDiscount || 0,
          totalReturns: summary.totalReturns || 0,
          netSales: summary.netSales || 0,
          costOfGoodsSold: summary.costOfSale ?? summary.cogs ?? 0,
          totalCostOfGoodsSold: summary.costOfSale ?? summary.cogs ?? 0,
          grossProfit: summary.grossProfit ?? ((summary.netSales || 0) - (summary.costOfSale ?? summary.cogs ?? 0)),
          grossProfitMargin: summary.grossProfitMargin,
          totalExpenses: summary.totalExpenses ?? 0,
          netProfit: summary.netProfit ?? ((summary.grossProfit ?? ((summary.netSales || 0) - (summary.costOfSale ?? summary.cogs ?? 0))) - (summary.totalExpenses ?? 0)),
          netProfitMargin: summary.netProfitMargin,
          expensesByCategory: summary.expensesByCategory || [],
          totalPaid: summary.totalPaid || 0,
          totalDue: summary.totalDue || 0,
          orderCount: summary.orderCount || 0,
          averageOrderValue: summary.averageOrderValue || 0,
          paymentSplit: summary.paymentSplit || {},
          dateLabel: formattedSelectedBadge,
          totalProductionCost: summary.totalProductionCost || 0,
          totalGrnPurchases: summary.totalGrnPurchases ?? summary.totalGrnExpenses ?? 0,
          totalGrnExpenses: summary.totalGrnExpenses || 0,
          totalGrnLiabilities: summary.totalGrnLiabilities || 0,
        }}
        onSelectMetric={(m) => setAuditFocusMetric(m)}
        onDownloadMasterPdf={handleDownloadFinancialAuditPdf}
        downloadingMasterPdf={downloadingFinancialAuditPdf}
      />

      {/* ⭐ INTERACTIVE PRODUCTION BATCH SUMMARY MODAL */}
      <Dialog open={isProductionBatchModalOpen} onOpenChange={setIsProductionBatchModalOpen}>
        <DialogContent className="w-[95vw] max-w-lg sm:max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden rounded-2xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
          <DialogHeader className="p-4 sm:p-5 pr-12 sm:pr-14 border-b border-slate-100 dark:border-zinc-800 shrink-0 bg-white dark:bg-zinc-950 z-10">
            <div className="flex items-center gap-3">
              <div className="size-12 rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0 flex items-center justify-center">
                {selectedProductionBatch?.productImage ? (
                  <img
                    src={getProductImageUrl(selectedProductionBatch.productImage)}
                    alt={selectedProductionBatch.productName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Package className="size-6 text-slate-400" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                  <span>{selectedProductionBatch?.productName}</span>
                  <Badge variant="outline" className="font-mono text-xs">
                    #{selectedProductionBatch?.productionNo}
                  </Badge>
                  {selectedProductionBatch?.isStockSynced ? (
                    <Badge variant="outline" className="text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800">
                      COMPLETED &amp; IN STOCK
                    </Badge>
                  ) : selectedProductionBatch?.completedQty > 0 ? (
                    <Badge variant="outline" className="text-[10px] font-semibold bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border-purple-300 dark:border-purple-800">
                      AWAITING STOCK SYNC
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-300 dark:border-amber-800">
                      {selectedProductionBatch?.status || 'CUTTING'}
                    </Badge>
                  )}
                </DialogTitle>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Variant: {selectedProductionBatch?.variant || 'Standard'} · Production Date: {selectedProductionBatch?.productionDate ? formatColomboDateTime(selectedProductionBatch.productionDate) : '-'}
                </p>
              </div>
            </div>
          </DialogHeader>

          {selectedProductionBatch && (
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
              {/* Batch Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 text-center">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Planned Target</span>
                  <span className="font-mono font-bold text-slate-700 dark:text-zinc-300 text-sm">
                    {formatQty(selectedProductionBatch.targetQuantity)} Pcs
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-amber-600 block">Cut Qty (Yard)</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400 text-sm">
                    {formatQty(selectedProductionBatch.cutQtyYards ?? selectedProductionBatch.cutQty ?? selectedProductionBatch.totalCutUnits ?? 0)} Yards
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-emerald-600 block">Garments Finished</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                    {formatQty(selectedProductionBatch.finishedQty ?? selectedProductionBatch.washedQty ?? selectedProductionBatch.completedQty ?? 0)} Pcs
                  </span>
                </div>
              </div>

              {/* Second Row Metrics: WIP, Cost, Stock Sync */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 text-center">
                <div>
                  <span className="text-[10px] font-bold text-amber-600 uppercase block">Remaining WIP</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatQty(selectedProductionBatch.wipUnits !== undefined
                      ? selectedProductionBatch.wipUnits
                      : (() => {
                          const intake = Number(selectedProductionBatch.lineIntakeQty ?? selectedProductionBatch.lineSentQty ?? selectedProductionBatch.targetQuantity ?? 0);
                          const finished = Number(selectedProductionBatch.finishedQty ?? selectedProductionBatch.washedQty ?? selectedProductionBatch.completedQty ?? 0);
                          return Math.max(0, intake - finished);
                        })())} Pcs
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Material Cost</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatRs(selectedProductionBatch.materialCost || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-purple-600 uppercase block">Inventory Status</span>
                  <span className={`font-mono font-bold text-xs ${selectedProductionBatch.isStockSynced ? 'text-emerald-600' : 'text-purple-600'}`}>
                    {selectedProductionBatch.isStockSynced ? 'Confirmed in Stock' : 'Pending Sync'}
                  </span>
                </div>
              </div>

              {/* Raw Material Consumption Breakdown Table */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-amber-500" />
                  Raw Material Consumption &amp; Cost Breakdown
                </h4>
                {selectedProductionBatch.materialUsages && selectedProductionBatch.materialUsages.length > 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50 dark:bg-zinc-900 text-[10px] font-bold uppercase">
                          <TableHead>Material</TableHead>
                          <TableHead className="text-right">Issued</TableHead>
                          <TableHead className="text-right">Returned</TableHead>
                          <TableHead className="text-right">Net Consumed</TableHead>
                          <TableHead className="text-right">Unit Cost</TableHead>
                          <TableHead className="text-right">Line Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedProductionBatch.materialUsages.map((u: any) => {
                          const unit = u.rawMaterial?.unit || 'Units';
                          const lineCost = (Number(u.netConsumedQty) || 0) * (Number(u.unitCost) || 0);
                          return (
                            <TableRow key={u.id}>
                              <TableCell className="font-medium text-slate-900 dark:text-white">
                                {u.rawMaterial?.name}
                                {u.rawMaterial?.code && (
                                  <span className="text-[10px] text-slate-400 font-mono block">
                                    {u.rawMaterial.code}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-right font-mono text-slate-700 dark:text-zinc-300">
                                {formatQty(u.issuedQty ?? 0)} {unit}
                              </TableCell>
                              <TableCell className="text-right font-mono text-teal-600 dark:text-teal-400 font-semibold">
                                {formatQty(u.returnedScrap ?? u.returnedQty ?? 0)} {unit}
                              </TableCell>
                              <TableCell className="text-right font-mono font-bold text-slate-900 dark:text-white">
                                {formatQty(u.netConsumedQty ?? 0)} {unit}
                              </TableCell>
                              <TableCell className="text-right font-mono text-slate-500">
                                {formatRs(u.unitCost || 0)}
                              </TableCell>
                              <TableCell className="text-right font-mono font-bold text-slate-900 dark:text-zinc-100">
                                {formatRs(lineCost)}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <p className="text-slate-400 italic py-2">No material usages recorded for this batch.</p>
                )}
              </div>

              {/* Complete BatchActivityTimeline */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  Chronological Batch Lifecycle Timeline
                </h4>
                <div className="bg-slate-50 dark:bg-zinc-900/60 p-3.5 rounded-xl border border-slate-200/80 dark:border-zinc-800">
                  <BatchActivityTimeline order={selectedProductionBatch} />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="p-4 sm:p-5 border-t border-slate-100 dark:border-zinc-800 shrink-0 bg-white dark:bg-zinc-950 z-10 flex-row justify-end">
            <Button
              variant="outline"
              onClick={() => setIsProductionBatchModalOpen(false)}
              className="text-xs rounded-xl"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quick Customer Profile Preview Modal */}
      <CustomerPreviewModal
        open={previewCustomerModalOpen}
        onClose={() => setPreviewCustomerModalOpen(false)}
        customer={previewCustomer}
      />
    </div>
  );
};

export default ReportsPage;
