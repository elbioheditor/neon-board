import React, { useState, useEffect, useMemo } from 'react';
import {
  Briefcase,
  DollarSign,
  Clock,
  Plus,
  CheckCircle2,
  Edit3,
  RefreshCw,
  TrendingUp,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Check,
  X,
  Link2,
  Unlink,
  ArrowDownCircle,
  User,
  Users,
  Calendar,
  Lock,
} from 'lucide-react';
import {
  ProjectPaymentMethod,
  TaskCard,
  WorkProject,
} from '../types';
import {
  formatDurationHuman,
  formatStopwatch,
  getBrasiliaYearMonth,
  getLiveElapsedSeconds,
} from '../utils/timeUtils';

export const PAYMENT_METHODS_INFO: Record<
  ProjectPaymentMethod,
  {
    id: ProjectPaymentMethod;
    label: string;
    feePercent: number;
  }
> = {
  paypal: {
    id: 'paypal',
    label: 'PayPal',
    feePercent: 6.4,
  },
  wise: {
    id: 'wise',
    label: 'Wise',
    feePercent: 0.33,
  },
};

export function resolveProjectUsdToBrlRate(
  project: WorkProject,
  liveUsdToBrlRate: number = 5.8,
  monthlyRates?: Record<string, number>
): { rate: number; isLocked: boolean } {
  if (
    typeof project.usdToBrlRate === 'number' &&
    Number.isFinite(project.usdToBrlRate) &&
    project.usdToBrlRate > 0
  ) {
    return { rate: project.usdToBrlRate, isLocked: true };
  }
  const ym = getProjectMonthKey(project);
  const currentYm = getBrasiliaYearMonth();
  if (
    (project.status === 'completed' || ym < currentYm) &&
    monthlyRates &&
    typeof monthlyRates[ym] === 'number' &&
    Number.isFinite(monthlyRates[ym]) &&
    monthlyRates[ym] > 0
  ) {
    return { rate: monthlyRates[ym], isLocked: true };
  }
  return {
    rate:
      Number.isFinite(liveUsdToBrlRate) && liveUsdToBrlRate > 0
        ? liveUsdToBrlRate
        : 5.8,
    isLocked: false,
  };
}

export function getProjectPaymentBreakdown(
  project: WorkProject,
  liveUsdToBrlRate: number = 5.8,
  monthlyRates?: Record<string, number>
): {
  method: ProjectPaymentMethod | undefined;
  methodLabel: string;
  feePercent: number;
  effectiveRate: number;
  isRateLocked: boolean;
  grossUsd: number;
  feeUsd: number;
  netUsd: number;
  grossBrl: number;
  feeBrl: number;
  netBrl: number;
} {
  const { rate: effectiveRate, isLocked: isRateLocked } =
    resolveProjectUsdToBrlRate(project, liveUsdToBrlRate, monthlyRates);
  const grossUsd = Math.max(0, Number(project.amountUsd) || 0);
  const method = project.paymentMethod;
  const feePercent = method ? PAYMENT_METHODS_INFO[method].feePercent : 0;
  const methodLabel = method ? PAYMENT_METHODS_INFO[method].label : 'Sem taxa';
  const feeUsd = grossUsd * (feePercent / 100);
  const netUsd = Math.max(0, grossUsd - feeUsd);
  const grossBrl = grossUsd * effectiveRate;
  const feeBrl = feeUsd * effectiveRate;
  const netBrl = netUsd * effectiveRate;
  return {
    method,
    methodLabel,
    feePercent,
    effectiveRate,
    isRateLocked,
    grossUsd,
    feeUsd,
    netUsd,
    grossBrl,
    feeBrl,
    netBrl,
  };
}

export function getProjectNetUsd(project: WorkProject): number {
  return getProjectPaymentBreakdown(project, 1).netUsd;
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatBrl(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function getProjectTotalSeconds(
  project: WorkProject,
  allCards: TaskCard[],
  nowMs: number
): number {
  const linkedSeconds = allCards
    .filter((c) => c.projectId === project.id)
    .reduce((acc, c) => acc + getLiveElapsedSeconds(c, nowMs), 0);
  return Math.max(0, (project.manualSeconds || 0) + linkedSeconds);
}

export function getProjectMonthKey(project: WorkProject): string {
  if (project.status === 'completed' && project.completedAt) {
    return project.completedAt.slice(0, 7);
  }
  return (project.createdAt || '').slice(0, 7) || getBrasiliaYearMonth();
}

export function buildCompletedAtForYearMonth(
  yearMonth: string,
  previousIso?: string
): string {
  const [yStr, mStr] = yearMonth.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(y) || isNaN(m) || m < 1 || m > 12) {
    return new Date().toISOString();
  }
  const prevDay = previousIso ? parseInt(previousIso.slice(8, 10), 10) : 15;
  const maxDayInMonth = new Date(y, m, 0).getDate();
  const safeDay = Math.min(
    maxDayInMonth,
    Math.max(1, isNaN(prevDay) ? 15 : prevDay)
  );
  return `${y}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(
    2,
    '0'
  )}T15:00:00.000Z`;
}

export const MONTH_SHORT_NAMES_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export function formatYearMonthPt(yearMonth: string, short = false): string {
  const [yStr, mStr] = yearMonth.split('-');
  const mIdx = (parseInt(mStr, 10) || 1) - 1;
  const list = short ? MONTH_SHORT_NAMES_PT : MONTH_NAMES_PT;
  return `${list[mIdx] || mStr} ${yStr}`;
}

const PROJECT_COLORS = [
  '#a855f7',
  '#06b6d4',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#3b82f6',
  '#f43f5e',
];

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

interface ProjectsViewProps {
  boardId: string;
  boardName: string;
  projects: WorkProject[];
  clients: string[];
  cards: TaskCard[];
  nowMs: number;
  usdToBrlRate: number;
  monthlyUsdToBrlRates?: Record<string, number>;
  onUpdateUsdToBrlRate: (rate: number) => void;
  onAddClient: (clientName: string) => void;
  onDeleteClient: (clientName: string) => void;
  onCreateProject: (data: {
    title: string;
    clientName: string;
    description?: string;
    amountUsd: number;
    paymentMethod?: ProjectPaymentMethod;
    color?: string;
  }) => void;
  onUpdateProject: (updated: WorkProject) => void;
  onMoveProject?: (
    projectId: string,
    directionOrTargetId: 'left' | 'right' | string
  ) => void;
  onCompleteProject: (projectId: string) => void;
  onRestoreProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onAssignCardProject: (cardId: string, projectId: string | undefined) => void;
  onProjectDragStart: (
    e: React.DragEvent<HTMLDivElement>,
    projectId: string
  ) => void;
  onProjectDragEnd: () => void;
  draggedProjectId: string | null;
  readOnly?: boolean;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  boardId,
  boardName,
  projects,
  clients,
  cards,
  nowMs,
  usdToBrlRate,
  monthlyUsdToBrlRates,
  onUpdateUsdToBrlRate,
  onAddClient,
  onDeleteClient,
  onCreateProject,
  onUpdateProject,
  onMoveProject,
  onCompleteProject,
  onRestoreProject,
  onDeleteProject,
  onAssignCardProject,
  onProjectDragStart,
  onProjectDragEnd,
  draggedProjectId,
  readOnly = false,
}) => {
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>(() =>
    getBrasiliaYearMonth()
  );

  // New project form state
  const [newTitle, setNewTitle] = useState('');
  const [newClientName, setNewClientName] = useState<string>(
    () => clients[0] || 'Brody'
  );
  const [newAmountUsd, setNewAmountUsd] = useState('');
  const [newPaymentMethod, setNewPaymentMethod] =
    useState<ProjectPaymentMethod>('wise');
  const [newDescription, setNewDescription] = useState('');
  const [newColor, setNewColor] = useState(PROJECT_COLORS[0]);
  const [isCreating, setIsCreating] = useState(false);

  // Drag-over target card state for reordering projects left/right
  const [dragOverProjectId, setDragOverProjectId] = useState<string | null>(
    null
  );

  // Client manager state
  const [isManagingClients, setIsManagingClients] = useState(false);
  const [newClientInput, setNewClientInput] = useState('');

  // Editing project state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editClientName, setEditClientName] = useState('');
  const [editAmountUsd, setEditAmountUsd] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] =
    useState<ProjectPaymentMethod>('wise');
  const [editDescription, setEditDescription] = useState('');
  const [editColor, setEditColor] = useState(PROJECT_COLORS[0]);

  // Linking existing task popover state
  const [linkingProjectId, setLinkingProjectId] = useState<string | null>(null);

  // Quick inline value ($ USD) editing state
  const [editingValueProjectId, setEditingValueProjectId] = useState<
    string | null
  >(null);
  const [valueInputUsd, setValueInputUsd] = useState('');

  // Quick inline locked USD->BRL exchange rate editing per completed project
  const [editingLockedRateProjectId, setEditingLockedRateProjectId] = useState<
    string | null
  >(null);
  const [lockedRateInput, setLockedRateInput] = useState('');

  const openEditLockedRate = (project: WorkProject, currentRate: number) => {
    if (readOnly) return;
    if (editingLockedRateProjectId === project.id) {
      setEditingLockedRateProjectId(null);
      return;
    }
    setEditingLockedRateProjectId(project.id);
    setLockedRateInput(currentRate.toFixed(2));
  };

  const saveLockedRate = (project: WorkProject) => {
    const parsed = parseFloat(lockedRateInput.replace(',', '.'));
    if (isNaN(parsed) || parsed <= 0) return;
    onUpdateProject({
      ...project,
      usdToBrlRate: Math.round(parsed * 100) / 100,
    });
    setEditingLockedRateProjectId(null);
  };

  const openEditValue = (project: WorkProject) => {
    if (readOnly) return;
    if (editingValueProjectId === project.id) {
      setEditingValueProjectId(null);
      return;
    }
    setEditingValueProjectId(project.id);
    setValueInputUsd(String(project.amountUsd ?? 0));
  };

  const saveQuickValue = (project: WorkProject) => {
    const parsedUsd = parseFloat(valueInputUsd.replace(',', '.'));
    if (isNaN(parsedUsd) || parsedUsd < 0) return;
    onUpdateProject({
      ...project,
      amountUsd: Math.max(0, parsedUsd),
    });
    setEditingValueProjectId(null);
  };

  // Change completion month state (works for completed projects AND active projects concluding into a past/chosen month)
  const [editingMonthProjectId, setEditingMonthProjectId] = useState<
    string | null
  >(null);
  const [monthPickerYear, setMonthPickerYear] = useState<number>(
    () =>
      parseInt(getBrasiliaYearMonth().slice(0, 4), 10) ||
      new Date().getFullYear()
  );
  const [movedMonthNotice, setMovedMonthNotice] = useState<{
    title: string;
    targetYm: string;
  } | null>(null);

  const openMonthPicker = (project: WorkProject) => {
    if (readOnly) return;
    if (editingMonthProjectId === project.id) {
      setEditingMonthProjectId(null);
      return;
    }
    const baseYm =
      project.status === 'completed'
        ? getProjectMonthKey(project)
        : selectedYearMonth;
    const yr = parseInt(baseYm.slice(0, 4), 10) || new Date().getFullYear();
    setMonthPickerYear(yr);
    setEditingMonthProjectId(project.id);
  };

  const handleSelectCompletionMonth = (
    project: WorkProject,
    monthIndex0: number
  ) => {
    const mm = String(monthIndex0 + 1).padStart(2, '0');
    const targetYm = `${monthPickerYear}-${mm}`;
    const nextCompletedAt = buildCompletedAtForYearMonth(
      targetYm,
      project.completedAt
    );
    const lockedRate =
      project.usdToBrlRate && project.usdToBrlRate > 0
        ? project.usdToBrlRate
        : (monthlyUsdToBrlRates && monthlyUsdToBrlRates[targetYm]) ||
          usdToBrlRate;
    onUpdateProject({
      ...project,
      status: 'completed',
      completedAt: nextCompletedAt,
      usdToBrlRate: lockedRate,
    });
    setEditingMonthProjectId(null);
    setMovedMonthNotice({ title: project.title, targetYm });
  };

  // Manual hours addition / correction state
  const [adjustingHoursProjectId, setAdjustingHoursProjectId] = useState<
    string | null
  >(null);
  const [hoursInputH, setHoursInputH] = useState('');
  const [hoursInputM, setHoursInputM] = useState('');

  const openAdjustHours = (project: WorkProject) => {
    if (readOnly) return;
    if (adjustingHoursProjectId === project.id) {
      setAdjustingHoursProjectId(null);
      return;
    }
    setAdjustingHoursProjectId(project.id);
    setHoursInputH('');
    setHoursInputM('');
  };

  const isSubtractingHours =
    hoursInputH.trim().startsWith('-') || hoursInputM.trim().startsWith('-');

  const handleAddManualHours = (project: WorkProject) => {
    const rawH = hoursInputH.trim();
    const rawM = hoursInputM.trim();
    const isNegative = rawH.startsWith('-') || rawM.startsWith('-');
    const absH = Math.abs(parseFloat(rawH.replace(',', '.')) || 0);
    const absM = Math.abs(parseFloat(rawM.replace(',', '.')) || 0);
    const totalSecs = Math.round(absH * 3600 + absM * 60);
    if (totalSecs === 0) return;
    const deltaSecs = isNegative ? -totalSecs : totalSecs;
    onUpdateProject({
      ...project,
      manualSeconds: (project.manualSeconds || 0) + deltaSecs,
    });
    setHoursInputH('');
    setHoursInputM('');
    setAdjustingHoursProjectId(null);
  };

  const handleSetTotalHours = (project: WorkProject) => {
    const h = Math.max(0, parseFloat(hoursInputH.replace(',', '.')) || 0);
    const m = Math.max(0, parseFloat(hoursInputM.replace(',', '.')) || 0);
    const targetSecs = Math.round(h * 3600 + m * 60);
    const linkedSeconds = boardCards
      .filter((c) => c.projectId === project.id)
      .reduce((acc, c) => acc + getLiveElapsedSeconds(c, nowMs), 0);
    onUpdateProject({
      ...project,
      manualSeconds: targetSecs - linkedSeconds,
    });
    setHoursInputH('');
    setHoursInputM('');
    setAdjustingHoursProjectId(null);
  };

  const handleResetManualHours = (project: WorkProject) => {
    onUpdateProject({
      ...project,
      manualSeconds: 0,
    });
    setHoursInputH('');
    setHoursInputM('');
    setAdjustingHoursProjectId(null);
  };

  // Exchange rate live fetch & edit state
  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [isEditingRate, setIsEditingRate] = useState(false);
  const [rateInput, setRateInput] = useState(String(usdToBrlRate || 5.8));

  useEffect(() => {
    setRateInput(String(usdToBrlRate || 5.8));
  }, [usdToBrlRate]);

  const fetchLiveUsdBrlRate = async () => {
    setIsFetchingRate(true);
    try {
      const res = await fetch(
        'https://economia.awesomeapi.com.br/json/last/USD-BRL'
      );
      if (res.ok) {
        const data = await res.json();
        const bid = parseFloat(data?.USDBRL?.bid);
        if (!isNaN(bid) && bid > 1) {
          const rounded = Math.round(bid * 100) / 100;
          onUpdateUsdToBrlRate(rounded);
        }
      }
    } catch {
      // Keep current/fallback rate if offline
    } finally {
      setIsFetchingRate(false);
    }
  };

  useEffect(() => {
    fetchLiveUsdBrlRate();
  }, []);

  const boardProjects = useMemo(
    () => projects.filter((p) => p.boardId === boardId),
    [projects, boardId]
  );

  const boardCards = useMemo(
    () => cards.filter((c) => c.boardId === boardId),
    [cards, boardId]
  );

  const activeProjects = useMemo(
    () =>
      boardProjects
        .filter((p) => p.status === 'active')
        .sort((a, b) => {
          if (a.order !== undefined && b.order !== undefined) {
            return a.order - b.order;
          }
          return 0;
        }),
    [boardProjects]
  );

  const completedProjectsForMonth = useMemo(
    () =>
      boardProjects
        .filter(
          (p) =>
            p.status === 'completed' &&
            getProjectMonthKey(p) === selectedYearMonth
        )
        .sort((a, b) => {
          if (a.order !== undefined && b.order !== undefined) {
            return a.order - b.order;
          }
          return (b.completedAt || '').localeCompare(a.completedAt || '');
        }),
    [boardProjects, selectedYearMonth]
  );

  // Monthly financial & time metrics (Net after PayPal 6.4% or Wise 0.33% fees, plus intact Gross & Locked Historical BRL per project)
  const monthlyMetrics = useMemo(() => {
    // Completed projects in selected month (each project uses its locked usdToBrlRate so past months NEVER shift!)
    const completedBreakdowns = completedProjectsForMonth.map((p) => ({
      project: p,
      breakdown: getProjectPaymentBreakdown(
        p,
        usdToBrlRate,
        monthlyUsdToBrlRates
      ),
      seconds: getProjectTotalSeconds(p, boardCards, nowMs),
    }));

    const completedGrossUsd = completedBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.grossUsd,
      0
    );
    const completedGrossBrl = completedBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.grossBrl,
      0
    );
    const completedUsd = completedBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.netUsd,
      0
    );
    const completedFeeUsd = Math.max(0, completedGrossUsd - completedUsd);
    const completedBrl = completedBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.netBrl,
      0
    );
    const completedSeconds = completedBreakdowns.reduce(
      (acc, item) => acc + item.seconds,
      0
    );

    // Active projects currently in progress
    const activeBreakdowns = activeProjects.map((p) => ({
      project: p,
      breakdown: getProjectPaymentBreakdown(
        p,
        usdToBrlRate,
        monthlyUsdToBrlRates
      ),
      seconds: getProjectTotalSeconds(p, boardCards, nowMs),
    }));

    const activeGrossUsd = activeBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.grossUsd,
      0
    );
    const activeGrossBrl = activeBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.grossBrl,
      0
    );
    const activeUsd = activeBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.netUsd,
      0
    );
    const activeFeeUsd = Math.max(0, activeGrossUsd - activeUsd);
    const activeBrl = activeBreakdowns.reduce(
      (acc, item) => acc + item.breakdown.netBrl,
      0
    );
    const activeSeconds = activeBreakdowns.reduce(
      (acc, item) => acc + item.seconds,
      0
    );

    // Total earned in the month:
    const totalSecondsInMonth = completedSeconds + activeSeconds;
    const totalHoursCompleted = completedSeconds / 3600;
    const totalHoursAll = totalSecondsInMonth / 3600;

    // Average hourly rate ($/h and R$/h) using Net USD & locked BRL:
    let avgHourlyUsd = 0;
    let avgHourlyBrl = 0;
    if (completedUsd > 0 && totalHoursCompleted > 0) {
      avgHourlyUsd = completedUsd / totalHoursCompleted;
      avgHourlyBrl = completedBrl / totalHoursCompleted;
    } else if (totalHoursAll > 0) {
      const itemsWithHours = [
        ...completedBreakdowns,
        ...activeBreakdowns,
      ].filter((item) => item.seconds > 0);
      const projectsWithHoursUsd = itemsWithHours.reduce(
        (acc, item) => acc + item.breakdown.netUsd,
        0
      );
      const projectsWithHoursBrl = itemsWithHours.reduce(
        (acc, item) => acc + item.breakdown.netBrl,
        0
      );
      avgHourlyUsd = projectsWithHoursUsd / totalHoursAll;
      avgHourlyBrl = projectsWithHoursBrl / totalHoursAll;
    }

    const hasLockedRates = completedBreakdowns.some(
      (item) => item.breakdown.isRateLocked
    );

    return {
      completedGrossUsd,
      completedGrossBrl,
      completedFeeUsd,
      completedUsd,
      completedBrl,
      completedSeconds,
      activeGrossUsd,
      activeGrossBrl,
      activeFeeUsd,
      activeUsd,
      activeBrl,
      activeSeconds,
      totalSecondsInMonth,
      avgHourlyUsd,
      avgHourlyBrl,
      hasLockedRates,
    };
  }, [
    completedProjectsForMonth,
    activeProjects,
    boardCards,
    nowMs,
    usdToBrlRate,
    monthlyUsdToBrlRates,
  ]);

  const handlePrevMonth = () => {
    const [y, m] = selectedYearMonth.split('-').map(Number);
    const dt = new Date(y, m - 2, 1);
    setSelectedYearMonth(
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
    );
  };

  const handleNextMonth = () => {
    const [y, m] = selectedYearMonth.split('-').map(Number);
    const dt = new Date(y, m, 1);
    setSelectedYearMonth(
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
    );
  };

  const formattedMonthLabel = useMemo(() => {
    const [y, m] = selectedYearMonth.split('-').map(Number);
    return `${MONTH_NAMES_PT[(m || 1) - 1]} ${y}`;
  }, [selectedYearMonth]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const trimmed = newTitle.trim();
    const trimmedClient = newClientName.trim();
    if (!trimmed || !trimmedClient) return;
    const parsedUsd = parseFloat(newAmountUsd.replace(',', '.')) || 0;
    onCreateProject({
      title: trimmed,
      clientName: trimmedClient,
      description: newDescription.trim() || undefined,
      amountUsd: Math.max(0, parsedUsd),
      paymentMethod: newPaymentMethod,
      color: newColor,
    });
    setNewTitle('');
    setNewAmountUsd('');
    setNewDescription('');
    setIsCreating(false);
  };

  const handleSelectPaymentMethod = (
    project: WorkProject,
    method: ProjectPaymentMethod
  ) => {
    if (readOnly) return;
    onUpdateProject({
      ...project,
      paymentMethod: method,
    });
  };

  const startEditing = (project: WorkProject) => {
    if (readOnly) return;
    setEditingId(project.id);
    setEditTitle(project.title);
    setEditClientName(project.clientName || 'Brody');
    setEditAmountUsd(String(project.amountUsd || 0));
    setEditPaymentMethod(project.paymentMethod || 'wise');
    setEditDescription(project.description || '');
    setEditColor(project.color || PROJECT_COLORS[0]);
  };

  const saveEdit = (project: WorkProject) => {
    const trimmed = editTitle.trim();
    const trimmedClient = editClientName.trim();
    if (!trimmed || !trimmedClient) return;
    const parsedUsd = parseFloat(editAmountUsd.replace(',', '.')) || 0;
    onAddClient(trimmedClient);
    onUpdateProject({
      ...project,
      title: trimmed,
      clientName: trimmedClient,
      description: editDescription.trim() || undefined,
      amountUsd: Math.max(0, parsedUsd),
      paymentMethod: editPaymentMethod,
      color: editColor,
    });
    setEditingId(null);
  };

  return (
    <div className="h-full overflow-y-auto pr-1 pb-24 space-y-5">
      {/* Top Header & Month Selector + USD/BRL Rate */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl border border-purple-500/25 bg-[#0d091a]/80 backdrop-blur-xl shadow-lg">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600/30 to-cyan-500/30 border border-purple-400/40 flex items-center justify-center shadow-[0_0_20px_rgba(168,85,247,0.25)]">
            <Briefcase className="w-5 h-5 text-cyan-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-white tracking-tight">
                Projetos & Ganhos — {boardName}
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                USD $ + BRL R$
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Vincule tarefas aos seus projetos para somar as horas trabalhadas e
              arraste o projeto para baixo ao concluir!
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Live USD -> BRL Exchange Rate Pill */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/40 border border-emerald-500/30 text-xs">
            <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-slate-400 text-[11px]">Cotação USD:</span>
            {isEditingRate ? (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step="0.01"
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                  className="w-16 px-1.5 py-0.5 rounded bg-black/70 border border-emerald-400/50 text-xs font-mono text-emerald-300 focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => {
                    const val = parseFloat(rateInput);
                    if (!isNaN(val) && val > 0) {
                      onUpdateUsdToBrlRate(val);
                    }
                    setIsEditingRate(false);
                  }}
                  className="p-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                >
                  <Check className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditingRate(true)}
                className="font-mono font-bold text-emerald-300 hover:underline"
                title="Clique para ajustar a cotação manualmente"
              >
                R$ {usdToBrlRate.toFixed(2)}
              </button>
            )}
            <button
              type="button"
              onClick={fetchLiveUsdBrlRate}
              disabled={isFetchingRate}
              className="p-1 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/5 transition-colors"
              title="Atualizar cotação do Dólar agora"
            >
              <RefreshCw
                className={`w-3 h-3 ${isFetchingRate ? 'animate-spin text-cyan-400' : ''}`}
              />
            </button>
          </div>

          {/* Month Selector */}
          <div className="flex items-center gap-1.5 bg-black/40 border border-purple-500/25 rounded-xl px-2 py-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-purple-500/20 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-white min-w-[125px] text-center">
              {formattedMonthLabel}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-purple-500/20 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => setIsManagingClients((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  isManagingClients
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                    : 'bg-black/40 border-purple-500/30 text-slate-200 hover:border-cyan-400/50 hover:text-white'
                }`}
                title="Adicionar ou gerenciar clientes"
              >
                <Users className="w-4 h-4 text-cyan-400" />
                <span>Clientes ({clients.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!newClientName && clients.length > 0) {
                    setNewClientName(clients[0]);
                  }
                  setIsCreating((v) => !v);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-cyan-500 hover:from-purple-500 hover:to-cyan-400 text-xs font-bold text-white shadow-[0_0_20px_rgba(168,85,247,0.35)] transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Novo Projeto
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Client Manager Panel */}
      {isManagingClients && !readOnly && (
        <div className="p-4 rounded-2xl border border-cyan-400/40 bg-[#120b24]/95 shadow-lg space-y-3 animate-drawer-open">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              Clientes Cadastrados
            </h3>
            <button
              type="button"
              onClick={() => setIsManagingClients(false)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {clients.map((cl) => (
              <div
                key={cl}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-500/20 border border-purple-400/40 text-xs font-bold text-white"
              >
                <User className="w-3 h-3 text-cyan-300" />
                <span>{cl}</span>
                {clients.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteClient(cl)}
                    className="ml-1 text-slate-400 hover:text-rose-400 text-xs leading-none cursor-pointer"
                    title={`Remover cliente ${cl}`}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = newClientInput.trim();
              if (!trimmed) return;
              onAddClient(trimmed);
              setNewClientName(trimmed);
              setNewClientInput('');
            }}
            className="flex items-center gap-2 max-w-md"
          >
            <input
              type="text"
              placeholder="Nome do novo cliente (ex: Brody, Cliente Y...)"
              value={newClientInput}
              onChange={(e) => setNewClientInput(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded-xl bg-black/60 border border-purple-500/35 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-xs font-bold text-cyan-200 cursor-pointer transition-colors"
            >
              + Adicionar Cliente
            </button>
          </form>
        </div>
      )}

      {/* Financial & Hourly Rate Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Ganhos no Mês (Concluídos - Líquido + Bruto Intacto com Cotação Travada) */}
        <div className="p-4 rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/35 via-[#0d091a]/90 to-[#0d091a]/90 shadow-lg">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/90 flex items-center gap-1">
              Ganhos Líquidos ({formattedMonthLabel})
              {monthlyMetrics.hasLockedRates && (
                <span
                  title="Valores em Reais travados na cotação da época (não mudam com variação do dólar)"
                  className="inline-flex items-center text-cyan-300"
                >
                  <Lock className="w-2.5 h-2.5" />
                </span>
              )}
            </span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-emerald-300 tracking-tight">
            {formatUsd(monthlyMetrics.completedUsd)}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs">
            <span className="font-mono font-bold text-emerald-200/90">
              {formatBrl(monthlyMetrics.completedBrl)}
            </span>
            <span className="text-[10px] text-slate-400">
              {completedProjectsForMonth.length} concluído(s)
            </span>
          </div>
          {monthlyMetrics.completedGrossUsd > 0 && (
            <div className="mt-1 text-[10px] font-mono text-slate-300/90">
              Bruto intacto: {formatUsd(monthlyMetrics.completedGrossUsd)} (
              {formatBrl(monthlyMetrics.completedGrossBrl)})
              {monthlyMetrics.completedFeeUsd > 0
                ? ` • Taxas: -${formatUsd(monthlyMetrics.completedFeeUsd)}`
                : ''}
            </div>
          )}
        </div>

        {/* Card 2: Valor da Hora Média do Usuário */}
        <div className="p-4 rounded-2xl border border-cyan-500/35 bg-gradient-to-br from-cyan-950/35 via-[#0d091a]/90 to-[#0d091a]/90 shadow-lg">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300/90">
              Valor da Hora Média (Líquido)
            </span>
            <TrendingUp className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-cyan-300 tracking-tight">
            {formatUsd(monthlyMetrics.avgHourlyUsd)}
            <span className="text-xs font-normal text-cyan-400/80"> /h</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-xs">
            <span className="font-mono font-bold text-cyan-200/90">
              {formatBrl(monthlyMetrics.avgHourlyBrl)} /h
            </span>
            <span className="text-[10px] text-slate-400">Média por hora</span>
          </div>
        </div>

        {/* Card 3: Em Andamento (Pipeline Ativo) */}
        <div className="p-4 rounded-2xl border border-purple-500/35 bg-gradient-to-br from-purple-950/35 via-[#0d091a]/90 to-[#0d091a]/90 shadow-lg">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300/90">
              Projetos em Andamento
            </span>
            <Briefcase className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-purple-200 tracking-tight">
            {formatUsd(monthlyMetrics.activeUsd)}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs">
            <span className="font-mono font-bold text-purple-300/90">
              {formatBrl(monthlyMetrics.activeBrl)}
            </span>
            <span className="text-[10px] text-slate-400">
              {activeProjects.length} ativo(s)
            </span>
          </div>
          {monthlyMetrics.activeFeeUsd > 0 && (
            <div className="mt-1 text-[10px] font-mono text-slate-400">
              Bruto: {formatUsd(monthlyMetrics.activeGrossUsd)} • Taxas: -
              {formatUsd(monthlyMetrics.activeFeeUsd)}
            </div>
          )}
        </div>

        {/* Card 4: Horas Contabilizadas em Projetos */}
        <div className="p-4 rounded-2xl border border-fuchsia-500/35 bg-gradient-to-br from-fuchsia-950/35 via-[#0d091a]/90 to-[#0d091a]/90 shadow-lg">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-300/90">
              Horas nos Projetos
            </span>
            <Clock className="w-4 h-4 text-fuchsia-400" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-white tracking-tight">
            {formatStopwatch(monthlyMetrics.totalSecondsInMonth)}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs">
            <span className="text-fuchsia-200/90 font-medium">
              Concluídos: {formatDurationHuman(monthlyMetrics.completedSeconds)}
            </span>
            <span className="text-[10px] text-slate-400">
              Ativos: {formatDurationHuman(monthlyMetrics.activeSeconds)}
            </span>
          </div>
        </div>
      </div>

      {/* Create New Project Form */}
      {isCreating && !readOnly && (
        <form
          onSubmit={handleCreateSubmit}
          className="p-5 rounded-2xl border border-cyan-400/40 bg-[#120b24]/95 shadow-[0_0_40px_rgba(6,182,212,0.18)] space-y-4 animate-drawer-open"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              Criar Novo Projeto de Trabalho
            </h3>
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Título do Projeto *
              </label>
              <input
                type="text"
                required
                placeholder="Ex: Edição de Vídeo NFL"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-purple-500/30 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-cyan-300 mb-1">
                Cliente do Projeto * (Obrigatório)
              </label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  placeholder="Selecione abaixo ou digite o cliente..."
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="w-full pl-8 pr-3.5 py-2 rounded-xl bg-black/50 border border-cyan-500/40 text-sm font-semibold text-cyan-200 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
              {clients.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 mt-1.5">
                  <span className="text-[10px] text-slate-400 mr-0.5">
                    Clientes:
                  </span>
                  {clients.map((cl) => {
                    const isSelected =
                      newClientName.trim().toLowerCase() === cl.toLowerCase();
                    return (
                      <button
                        key={cl}
                        type="button"
                        onClick={() => setNewClientName(cl)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-500/30 border-cyan-300 text-white shadow-sm'
                            : 'bg-white/5 border-white/15 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200'
                        }`}
                      >
                        {cl}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-emerald-300 mb-1">
                Valor Bruto do Projeto (USD $) *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-emerald-400">
                  $
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="150.00"
                  value={newAmountUsd}
                  onChange={(e) => setNewAmountUsd(e.target.value)}
                  className="w-full pl-7 pr-3.5 py-2 rounded-xl bg-black/50 border border-emerald-500/35 text-sm font-mono text-emerald-200 placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div className="flex items-center gap-1.5 mt-2">
                <span className="text-[10px] text-slate-400 font-semibold">
                  Pagamento:
                </span>
                <button
                  type="button"
                  onClick={() => setNewPaymentMethod('wise')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                    newPaymentMethod === 'wise'
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-sm'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  🟢 Wise (-0.33%)
                </button>
                <button
                  type="button"
                  onClick={() => setNewPaymentMethod('paypal')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                    newPaymentMethod === 'paypal'
                      ? 'bg-blue-500/25 border-blue-400 text-blue-200 shadow-sm'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  🔵 PayPal (-6.4%)
                </button>
              </div>
              {newAmountUsd && !isNaN(parseFloat(newAmountUsd)) && (
                <div className="text-[10px] text-emerald-400/90 font-mono mt-1.5">
                  {(() => {
                    const gross = Math.max(0, parseFloat(newAmountUsd) || 0);
                    const feePct =
                      PAYMENT_METHODS_INFO[newPaymentMethod].feePercent;
                    const net = gross * (1 - feePct / 100);
                    return `Líquido (${PAYMENT_METHODS_INFO[newPaymentMethod].label} -${feePct}%): ${formatUsd(net)} (≈ ${formatBrl(net * usdToBrlRate)})`;
                  })()}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Descrição (Opcional)
              </label>
              <input
                type="text"
                placeholder="Detalhes, entregáveis, observações do cliente..."
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-purple-500/30 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {PROJECT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewColor(hex)}
                    className={`w-6 h-6 rounded-full border transition-transform ${
                      newColor === hex
                        ? 'scale-115 border-white ring-2 ring-white/40'
                        : 'border-white/20 opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>

              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-xs font-bold text-slate-950 shadow-lg transition-all cursor-pointer"
              >
                Criar Projeto
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Active Projects Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              Projetos Trabalhando Agora ({activeProjects.length})
            </h3>
            <span className="text-[11px] text-slate-400 flex items-center gap-1">
              <ArrowDownCircle className="w-3.5 h-3.5 text-emerald-400" />
              Arraste um projeto para a parte de baixo da tela quando terminar!
            </span>
          </div>
        </div>

        {activeProjects.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-purple-500/30 bg-[#0d091a]/50 text-center space-y-2">
            <Briefcase className="w-8 h-8 text-purple-400/60 mx-auto" />
            <div className="text-sm font-bold text-slate-200">
              Nenhum projeto ativo no momento
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Clique em <strong>Novo Projeto</strong> acima para adicionar um
              projeto com valor em dólares ($), atribuir as horas das suas
              tarefas (ex: &quot;editar&quot;) e acompanhar seu ganho por hora!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {activeProjects.map((project, projIdx) => {
              const linkedCards = boardCards.filter(
                (c) => c.projectId === project.id
              );
              const totalSecs = getProjectTotalSeconds(
                project,
                boardCards,
                nowMs
              );
              const hasRunningTimer = linkedCards.some(
                (c) => c.status === 'in_progress'
              );
              const paymentInfo = getProjectPaymentBreakdown(
                project,
                usdToBrlRate,
                monthlyUsdToBrlRates
              );
              const hoursFloat = totalSecs / 3600;
              const effectiveUsdPerHour =
                hoursFloat > 0 ? paymentInfo.netUsd / hoursFloat : 0;
              const isDragging = draggedProjectId === project.id;
              const isDragTarget =
                dragOverProjectId === project.id &&
                draggedProjectId &&
                draggedProjectId !== project.id;
              const isEditing = editingId === project.id;
              const accentColor = project.color || '#a855f7';

              return (
                <div
                  key={project.id}
                  draggable={
                    !readOnly &&
                    !isEditing &&
                    adjustingHoursProjectId !== project.id &&
                    editingValueProjectId !== project.id &&
                    editingMonthProjectId !== project.id
                  }
                  onDragStart={(e) => onProjectDragStart(e, project.id)}
                  onDragEnd={() => {
                    setDragOverProjectId(null);
                    onProjectDragEnd();
                  }}
                  onDragOver={(e) => {
                    if (draggedProjectId && draggedProjectId !== project.id) {
                      e.preventDefault();
                      if (dragOverProjectId !== project.id) {
                        setDragOverProjectId(project.id);
                      }
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverProjectId === project.id) {
                      setDragOverProjectId(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (
                      draggedProjectId &&
                      draggedProjectId !== project.id &&
                      onMoveProject
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverProjectId(null);
                      onMoveProject(draggedProjectId, project.id);
                      onProjectDragEnd();
                    }
                  }}
                  className={`group relative rounded-2xl border bg-[#0e0a1c]/90 backdrop-blur-xl p-4 neon-card-smooth animate-spring-pop flex flex-col justify-between ${
                    isDragging
                      ? 'opacity-40 scale-95 border-cyan-400'
                      : isDragTarget
                        ? 'border-cyan-300 ring-2 ring-cyan-400/50 scale-[1.01]'
                        : hasRunningTimer
                          ? 'border-cyan-400/80 shadow-[0_0_25px_rgba(6,182,212,0.25)]'
                          : 'border-purple-500/30 hover:border-purple-400/60 hover:-translate-y-0.5 shadow-lg'
                  } ${!readOnly && !isEditing && adjustingHoursProjectId !== project.id && editingValueProjectId !== project.id ? 'cursor-grab active:cursor-grabbing' : ''}`}
                  style={{
                    borderTopWidth: '3px',
                    borderTopColor: accentColor,
                  }}
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg bg-black/60 border border-purple-500/40 text-xs font-bold text-white"
                        placeholder="Título do projeto *"
                      />
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold uppercase text-cyan-300">
                            Cliente *
                          </span>
                          <input
                            type="text"
                            value={editClientName}
                            onChange={(e) => setEditClientName(e.target.value)}
                            className="flex-1 px-2.5 py-1 rounded-lg bg-black/60 border border-cyan-500/40 text-xs font-semibold text-cyan-200"
                            placeholder="Nome do cliente *"
                          />
                        </div>
                        {clients.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {clients.map((cl) => (
                              <button
                                key={cl}
                                type="button"
                                onClick={() => setEditClientName(cl)}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                                  editClientName.trim().toLowerCase() ===
                                  cl.toLowerCase()
                                    ? 'bg-cyan-500/30 border-cyan-300 text-white'
                                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                                }`}
                              >
                                {cl}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-emerald-400">
                          USD $
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          value={editAmountUsd}
                          onChange={(e) => setEditAmountUsd(e.target.value)}
                          className="w-24 px-2.5 py-1 rounded-lg bg-black/60 border border-emerald-500/40 text-xs font-mono text-emerald-300"
                        />
                        <button
                          type="button"
                          onClick={() => setEditPaymentMethod('wise')}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                            editPaymentMethod === 'wise'
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                              : 'bg-white/5 border-white/10 text-slate-400'
                          }`}
                        >
                          🟢 Wise (-0.33%)
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditPaymentMethod('paypal')}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                            editPaymentMethod === 'paypal'
                              ? 'bg-blue-500/25 border-blue-400 text-blue-200'
                              : 'bg-white/5 border-white/10 text-slate-400'
                          }`}
                        >
                          🔵 PayPal (-6.4%)
                        </button>
                      </div>
                      <input
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg bg-black/60 border border-purple-500/30 text-xs text-slate-300"
                        placeholder="Descrição opcional"
                      />
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-1">
                          {PROJECT_COLORS.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setEditColor(hex)}
                              className={`w-4 h-4 rounded-full border ${
                                editColor === hex
                                  ? 'border-white scale-110'
                                  : 'border-transparent opacity-70'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-lg bg-white/5 text-slate-300 text-[11px]"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEdit(project)}
                            className="px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold text-[11px]"
                          >
                            Salvar
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Top Header */}
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {/* Move Left / Right Buttons */}
                              {!readOnly && onMoveProject && activeProjects.length > 1 && (
                                <div className="inline-flex items-center gap-0.5 bg-black/50 border border-white/10 rounded-lg p-0.5 mr-0.5">
                                  <button
                                    type="button"
                                    disabled={projIdx === 0}
                                    onClick={() =>
                                      onMoveProject(project.id, 'left')
                                    }
                                    className={`p-0.5 rounded transition-colors ${
                                      projIdx === 0
                                        ? 'text-slate-600 cursor-not-allowed'
                                        : 'text-slate-300 hover:text-cyan-300 hover:bg-white/10 cursor-pointer'
                                    }`}
                                    title="Mover projeto mais para a esquerda"
                                  >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      projIdx === activeProjects.length - 1
                                    }
                                    onClick={() =>
                                      onMoveProject(project.id, 'right')
                                    }
                                    className={`p-0.5 rounded transition-colors ${
                                      projIdx === activeProjects.length - 1
                                        ? 'text-slate-600 cursor-not-allowed'
                                        : 'text-slate-300 hover:text-cyan-300 hover:bg-white/10 cursor-pointer'
                                    }`}
                                    title="Mover projeto mais para a direita"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: accentColor }}
                              />
                              <h4 className="text-sm font-bold text-white truncate">
                                {project.title}
                              </h4>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-[10px] font-bold text-cyan-300">
                                <User className="w-2.5 h-2.5" />
                                {project.clientName || 'Brody'}
                              </span>
                            </div>

                            {/* 1-Click Payment Method Selector (Wise 0.33% vs PayPal 6.4%) */}
                            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                              <span className="text-[10px] text-slate-400">
                                Pagamento:
                              </span>
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  handleSelectPaymentMethod(project, 'wise')
                                }
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all ${
                                  project.paymentMethod === 'wise'
                                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-sm'
                                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-emerald-200 hover:border-emerald-400/40'
                                } ${readOnly ? '' : 'cursor-pointer'}`}
                                title="Marcar pagamento via Wise (taxa de 0.33%)"
                              >
                                🟢 Wise (-0.33%)
                              </button>
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  handleSelectPaymentMethod(project, 'paypal')
                                }
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all ${
                                  project.paymentMethod === 'paypal'
                                    ? 'bg-blue-500/25 border-blue-400 text-blue-200 shadow-sm'
                                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-blue-200 hover:border-blue-400/40'
                                } ${readOnly ? '' : 'cursor-pointer'}`}
                                title="Marcar pagamento via PayPal (taxa de 6.4%)"
                              >
                                🔵 PayPal (-6.4%)
                              </button>
                            </div>

                            {project.description && (
                              <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                                {project.description}
                              </p>
                            )}
                          </div>

                          {/* Value Badge (Click to edit project value directly!) */}
                          <div className="text-right shrink-0">
                            {editingValueProjectId === project.id && !readOnly ? (
                              <div className="p-2 rounded-xl bg-black/85 border border-emerald-400/60 space-y-1.5 shadow-lg">
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-bold text-emerald-400">
                                    $
                                  </span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={valueInputUsd}
                                    onChange={(e) =>
                                      setValueInputUsd(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        saveQuickValue(project);
                                      } else if (e.key === 'Escape') {
                                        setEditingValueProjectId(null);
                                      }
                                    }}
                                    className="w-20 px-1.5 py-0.5 rounded bg-black border border-emerald-500/50 text-xs font-mono font-bold text-emerald-200 focus:outline-none focus:border-emerald-300"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() => saveQuickValue(project)}
                                    className="p-1 rounded bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                                    title="Salvar novo valor"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingValueProjectId(null)
                                    }
                                    className="p-1 rounded bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                                    title="Cancelar"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                                {!isNaN(
                                  parseFloat(valueInputUsd.replace(',', '.'))
                                ) && (
                                  <div className="text-[9px] font-mono text-emerald-400/90 text-right">
                                    ≈{' '}
                                    {formatBrl(
                                      Math.max(
                                        0,
                                        parseFloat(
                                          valueInputUsd.replace(',', '.')
                                        ) || 0
                                      ) * usdToBrlRate
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => openEditValue(project)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 hover:border-emerald-300 text-xs font-mono font-extrabold text-emerald-300 transition-all ${
                                    readOnly ? '' : 'cursor-pointer'
                                  }`}
                                  title="Clique para mudar o valor ($) deste projeto"
                                >
                                  <span>
                                    {formatUsd(paymentInfo.netUsd)}
                                  </span>
                                  {!readOnly && (
                                    <Edit3 className="w-3 h-3 text-emerald-400/80" />
                                  )}
                                </button>
                                <div className="text-[10px] font-mono text-emerald-400/80 mt-0.5">
                                  {formatBrl(paymentInfo.netBrl)}
                                </div>
                                {paymentInfo.feePercent > 0 && (
                                  <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                                    Bruto: {formatUsd(paymentInfo.grossUsd)} (-
                                    {paymentInfo.feePercent}%)
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Time & Hourly Rate Box */}
                        <div className="mt-3 p-3 rounded-xl bg-black/45 border border-white/10 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                                  Horas Contabilizadas
                                </span>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={() => openAdjustHours(project)}
                                    className="px-1.5 py-0.5 rounded-md bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-[9px] font-bold text-cyan-300 transition-colors cursor-pointer"
                                    title="Adicionar horas manualmente ou corrigir o total de horas do projeto"
                                  >
                                    + Horas / Ajustar
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <Clock
                                  className={`w-3.5 h-3.5 ${
                                    hasRunningTimer
                                      ? 'text-cyan-400 animate-spin'
                                      : 'text-purple-400'
                                  }`}
                                />
                                <span className="text-sm font-mono font-bold text-white">
                                  {formatStopwatch(totalSecs)}
                                </span>
                                {(project.manualSeconds || 0) !== 0 && (
                                  <span className="text-[10px] font-mono text-slate-400">
                                    ({(project.manualSeconds || 0) > 0 ? '+' : '-'}
                                    {formatDurationHuman(
                                      Math.abs(project.manualSeconds || 0)
                                    )}{' '}
                                    manual)
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-right">
                              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                                Valor / Hora no Projeto
                              </span>
                              <span className="text-xs font-mono font-bold text-cyan-300">
                                {effectiveUsdPerHour > 0
                                  ? `${formatUsd(effectiveUsdPerHour)}/h (${formatBrl(effectiveUsdPerHour * paymentInfo.effectiveRate)}/h)`
                                  : '—'}
                              </span>
                            </div>
                          </div>

                          {/* Inline Manual Hours Add / Override Panel */}
                          {adjustingHoursProjectId === project.id &&
                            !readOnly && (
                              <div className="p-2.5 rounded-xl bg-black/75 border border-purple-400/40 space-y-2 animate-drawer-open">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                                    Adicionar ou Corrigir Horas
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAdjustingHoursProjectId(null)
                                    }
                                    className="text-slate-400 hover:text-white"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="flex items-center gap-2">
                                  <div className="flex items-center gap-1 flex-1">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      placeholder="0 (ou -1)"
                                      value={hoursInputH}
                                      onChange={(e) =>
                                        setHoursInputH(e.target.value)
                                      }
                                      className="w-full px-2 py-1 rounded-lg bg-black/80 border border-purple-500/40 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                                    />
                                    <span className="text-[10px] font-bold text-slate-400">
                                      h
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 flex-1">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      placeholder="30 (ou -30)"
                                      value={hoursInputM}
                                      onChange={(e) =>
                                        setHoursInputM(e.target.value)
                                      }
                                      className="w-full px-2 py-1 rounded-lg bg-black/80 border border-purple-500/40 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                                    />
                                    <span className="text-[10px] font-bold text-slate-400">
                                      min
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAddManualHours(project)
                                    }
                                    className={`flex-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold text-white transition-colors cursor-pointer ${
                                      isSubtractingHours
                                        ? 'bg-rose-600/35 hover:bg-rose-600/55 border-rose-400/50 text-rose-100'
                                        : 'bg-purple-600/35 hover:bg-purple-600/55 border-purple-400/50'
                                    }`}
                                    title={
                                      isSubtractingHours
                                        ? 'Subtrai essas horas do tempo atual do projeto'
                                        : 'Soma essas horas ao tempo atual do projeto'
                                    }
                                  >
                                    {isSubtractingHours
                                      ? '- Subtrair Horas'
                                      : '+ Somar Horas'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSetTotalHours(project)}
                                    className="flex-1 px-2.5 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-[10px] font-bold text-cyan-200 transition-colors cursor-pointer"
                                    title="Substitui o tempo total do projeto por exatamente esse valor (corrige erros)"
                                  >
                                    = Definir Total
                                  </button>
                                  {(project.manualSeconds || 0) !== 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleResetManualHours(project)
                                      }
                                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 text-[10px] text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                                      title="Zerar ajuste manual"
                                    >
                                      Zerar Ajuste
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                        </div>

                        {/* Linked Tasks List */}
                        <div className="mt-3 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            <span>
                              Tarefas Vinculadas ({linkedCards.length})
                            </span>
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLinkingProjectId(
                                    linkingProjectId === project.id
                                      ? null
                                      : project.id
                                  )
                                }
                                className="flex items-center gap-1 text-cyan-300 hover:text-cyan-200 cursor-pointer"
                              >
                                <Link2 className="w-3 h-3" />
                                Vincular Tarefa
                              </button>
                            )}
                          </div>

                          {/* Quick task linker dropdown */}
                          {linkingProjectId === project.id && (
                            <div className="p-2 rounded-xl bg-black/80 border border-cyan-500/40 max-h-40 overflow-y-auto space-y-1">
                              {boardCards.filter(
                                (c) => c.projectId !== project.id
                              ).length === 0 ? (
                                <div className="text-[11px] text-slate-400 py-1 text-center">
                                  Todas as tarefas já estão vinculadas.
                                </div>
                              ) : (
                                boardCards
                                  .filter((c) => c.projectId !== project.id)
                                  .slice(0, 20)
                                  .map((c) => (
                                    <button
                                      key={c.id}
                                      type="button"
                                      onClick={() => {
                                        onAssignCardProject(c.id, project.id);
                                        setLinkingProjectId(null);
                                      }}
                                      className="w-full flex items-center justify-between px-2 py-1 rounded-lg hover:bg-cyan-500/20 text-left text-[11px] text-slate-200"
                                    >
                                      <span className="truncate pr-2">
                                        {c.title}
                                      </span>
                                      <span className="font-mono text-[10px] text-cyan-300 shrink-0">
                                        {formatDurationHuman(
                                          getLiveElapsedSeconds(c, nowMs)
                                        )}
                                      </span>
                                    </button>
                                  ))
                              )}
                            </div>
                          )}

                          {linkedCards.length === 0 ? (
                            <div className="text-[11px] text-slate-500 italic py-1">
                              Clique no ícone de projeto ao lado de
                              &quot;INICIAR&quot; na tarefa (ou em Vincular
                              Tarefa) para jogar as horas aqui.
                            </div>
                          ) : (
                            <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                              {linkedCards.map((c) => {
                                const cSecs = getLiveElapsedSeconds(c, nowMs);
                                return (
                                  <div
                                    key={c.id}
                                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-white/5 text-xs"
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                          c.status === 'in_progress'
                                            ? 'bg-cyan-400 animate-ping'
                                            : c.status === 'completed'
                                              ? 'bg-emerald-400'
                                              : 'bg-purple-400'
                                        }`}
                                      />
                                      <span className="truncate text-slate-200 text-[11px]">
                                        {c.title}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span className="font-mono text-[10px] text-cyan-300">
                                        {formatStopwatch(cSecs)}
                                      </span>
                                      {!readOnly && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onAssignCardProject(c.id, undefined)
                                          }
                                          className="text-slate-500 hover:text-rose-400"
                                          title="Desvincular tarefa do projeto"
                                        >
                                          <Unlink className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Card Footer Actions */}
                      {!readOnly && (
                        <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEditing(project)}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 text-[11px] transition-colors cursor-pointer"
                              title="Editar título, valor ou descrição do projeto"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <span className="text-[10px] text-slate-500 hidden sm:inline">
                              • Arraste p/ baixo p/ concluir ou apagar
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openMonthPicker(project)}
                              className={`p-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                                editingMonthProjectId === project.id
                                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                  : 'bg-white/5 hover:bg-cyan-500/15 border-white/15 hover:border-cyan-400/50 text-slate-300 hover:text-cyan-200'
                              }`}
                              title="Concluir este projeto em outro mês (ex: mês passado)"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onCompleteProject(project.id)}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold transition-all cursor-pointer"
                              title="Ou arraste o card para a parte inferior da tela!"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Concluir Projeto
                            </button>
                          </div>
                        </div>
                      )}

                      {editingMonthProjectId === project.id && !readOnly && (
                        <div className="mt-2.5 p-2.5 rounded-xl bg-black/80 border border-cyan-400/45 space-y-2 animate-drawer-open">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              Concluir em qual mês?
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setMonthPickerYear((y) => y - 1)
                                }
                                className="p-0.5 rounded bg-white/5 hover:bg-white/15 text-slate-300 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-xs font-mono font-bold text-white px-1">
                                {monthPickerYear}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setMonthPickerYear((y) => y + 1)
                                }
                                className="p-0.5 rounded bg-white/5 hover:bg-white/15 text-slate-300 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMonthProjectId(null)}
                                className="ml-1 text-slate-400 hover:text-white cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {MONTH_SHORT_NAMES_PT.map((mName, mIdx) => {
                              const candidateYm = `${monthPickerYear}-${String(
                                mIdx + 1
                              ).padStart(2, '0')}`;
                              const isCurrentSel =
                                candidateYm === selectedYearMonth;
                              return (
                                <button
                                  key={candidateYm}
                                  type="button"
                                  onClick={() =>
                                    handleSelectCompletionMonth(project, mIdx)
                                  }
                                  className={`py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                    isCurrentSel
                                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-cyan-500/25 hover:border-cyan-400/60 hover:text-white'
                                  }`}
                                >
                                  {mName}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Completed Projects of the Month Section */}
      <div className="space-y-3 pt-4 border-t border-purple-500/20">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Projetos Concluídos no Mês — {formattedMonthLabel} (
            {completedProjectsForMonth.length})
          </h3>
          <span className="text-xs font-mono text-emerald-300 font-bold">
            Total: {formatUsd(monthlyMetrics.completedUsd)} (
            {formatBrl(monthlyMetrics.completedBrl)})
          </span>
        </div>

        {movedMonthNotice && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-cyan-500/15 border border-cyan-400/45 text-xs text-cyan-200 animate-drawer-open">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span className="truncate">
                <strong>{movedMonthNotice.title}</strong> agora está concluído em{' '}
                <strong>{formatYearMonthPt(movedMonthNotice.targetYm)}</strong>.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {movedMonthNotice.targetYm !== selectedYearMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedYearMonth(movedMonthNotice.targetYm);
                    setMovedMonthNotice(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-300/60 text-[11px] font-bold text-white cursor-pointer"
                >
                  Ver {formatYearMonthPt(movedMonthNotice.targetYm, true)}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMovedMonthNotice(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {completedProjectsForMonth.length === 0 ? (
          <div className="p-5 rounded-2xl border border-white/10 bg-black/25 text-center text-xs text-slate-400">
            Nenhum projeto concluído em {formattedMonthLabel} ainda. Arraste um
            projeto ativo para a parte inferior da tela quando finalizar!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {completedProjectsForMonth.map((project, compIdx) => {
              const totalSecs = getProjectTotalSeconds(
                project,
                boardCards,
                nowMs
              );
              const paymentInfo = getProjectPaymentBreakdown(
                project,
                usdToBrlRate,
                monthlyUsdToBrlRates
              );
              const hoursFloat = totalSecs / 3600;
              const effectiveRateUsd =
                hoursFloat > 0 ? paymentInfo.netUsd / hoursFloat : 0;
              const isDragging = draggedProjectId === project.id;
              const isDragTarget =
                dragOverProjectId === project.id &&
                draggedProjectId &&
                draggedProjectId !== project.id;

              return (
                <div
                  key={project.id}
                  draggable={
                    !readOnly &&
                    adjustingHoursProjectId !== project.id &&
                    editingValueProjectId !== project.id &&
                    editingMonthProjectId !== project.id
                  }
                  onDragStart={(e) => onProjectDragStart(e, project.id)}
                  onDragEnd={() => {
                    setDragOverProjectId(null);
                    onProjectDragEnd();
                  }}
                  onDragOver={(e) => {
                    if (draggedProjectId && draggedProjectId !== project.id) {
                      e.preventDefault();
                      if (dragOverProjectId !== project.id) {
                        setDragOverProjectId(project.id);
                      }
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverProjectId === project.id) {
                      setDragOverProjectId(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (
                      draggedProjectId &&
                      draggedProjectId !== project.id &&
                      onMoveProject
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverProjectId(null);
                      onMoveProject(draggedProjectId, project.id);
                      onProjectDragEnd();
                    }
                  }}
                  className={`p-4 rounded-2xl border border-emerald-500/30 bg-emerald-950/15 flex flex-col justify-between gap-3 transition-all ${
                    isDragging
                      ? 'opacity-40 scale-95 border-rose-400'
                      : isDragTarget
                        ? 'border-cyan-300 ring-2 ring-cyan-400/50 scale-[1.01]'
                        : ''
                  } ${!readOnly && adjustingHoursProjectId !== project.id && editingValueProjectId !== project.id ? 'cursor-grab active:cursor-grabbing' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Move Left / Right Buttons */}
                        {!readOnly &&
                          onMoveProject &&
                          completedProjectsForMonth.length > 1 && (
                            <div className="inline-flex items-center gap-0.5 bg-black/50 border border-white/10 rounded-lg p-0.5 mr-0.5">
                              <button
                                type="button"
                                disabled={compIdx === 0}
                                onClick={() =>
                                  onMoveProject(project.id, 'left')
                                }
                                className={`p-0.5 rounded transition-colors ${
                                  compIdx === 0
                                    ? 'text-slate-600 cursor-not-allowed'
                                    : 'text-slate-300 hover:text-cyan-300 hover:bg-white/10 cursor-pointer'
                                }`}
                                title="Mover projeto mais para a esquerda"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  compIdx ===
                                  completedProjectsForMonth.length - 1
                                }
                                onClick={() =>
                                  onMoveProject(project.id, 'right')
                                }
                                className={`p-0.5 rounded transition-colors ${
                                  compIdx ===
                                  completedProjectsForMonth.length - 1
                                    ? 'text-slate-600 cursor-not-allowed'
                                    : 'text-slate-300 hover:text-cyan-300 hover:bg-white/10 cursor-pointer'
                                }`}
                                title="Mover projeto mais para a direita"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <h4 className="text-sm font-bold text-white">
                          {project.title}
                        </h4>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-[10px] font-bold text-cyan-300">
                          <User className="w-2.5 h-2.5" />
                          {project.clientName || 'Brody'}
                        </span>
                      </div>

                      {/* 1-Click Payment Method Selector (Wise 0.33% vs PayPal 6.4%) */}
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        <span className="text-[10px] text-slate-400">
                          Pagamento:
                        </span>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() =>
                            handleSelectPaymentMethod(project, 'wise')
                          }
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all ${
                            project.paymentMethod === 'wise'
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-sm'
                              : 'bg-white/5 border-white/10 text-slate-400 hover:text-emerald-200 hover:border-emerald-400/40'
                          } ${readOnly ? '' : 'cursor-pointer'}`}
                          title="Marcar pagamento via Wise (taxa de 0.33%)"
                        >
                          🟢 Wise (-0.33%)
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() =>
                            handleSelectPaymentMethod(project, 'paypal')
                          }
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all ${
                            project.paymentMethod === 'paypal'
                              ? 'bg-blue-500/25 border-blue-400 text-blue-200 shadow-sm'
                              : 'bg-white/5 border-white/10 text-slate-400 hover:text-blue-200 hover:border-blue-400/40'
                          } ${readOnly ? '' : 'cursor-pointer'}`}
                          title="Marcar pagamento via PayPal (taxa de 6.4%)"
                        >
                          🔵 PayPal (-6.4%)
                        </button>
                      </div>

                      {project.description && (
                        <p className="text-xs text-slate-400 mt-1">
                          {project.description}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      {editingValueProjectId === project.id && !readOnly ? (
                        <div className="p-2 rounded-xl bg-black/85 border border-emerald-400/60 space-y-1 shadow-lg">
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-emerald-400">
                              $
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={valueInputUsd}
                              onChange={(e) => setValueInputUsd(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  saveQuickValue(project);
                                } else if (e.key === 'Escape') {
                                  setEditingValueProjectId(null);
                                }
                              }}
                              className="w-20 px-1.5 py-0.5 rounded bg-black border border-emerald-500/50 text-xs font-mono font-bold text-emerald-200 focus:outline-none focus:border-emerald-300"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => saveQuickValue(project)}
                              className="p-1 rounded bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                              title="Salvar novo valor"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingValueProjectId(null)}
                              className="p-1 rounded bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                              title="Cancelar"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          {!isNaN(
                            parseFloat(valueInputUsd.replace(',', '.'))
                          ) && (
                            <div className="text-[9px] font-mono text-emerald-400/90 text-right">
                              ≈{' '}
                              {formatBrl(
                                Math.max(
                                  0,
                                  parseFloat(valueInputUsd.replace(',', '.')) ||
                                    0
                                ) * usdToBrlRate
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => openEditValue(project)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 hover:border-emerald-300 text-xs font-mono font-extrabold text-emerald-300 transition-all ${
                              readOnly ? '' : 'cursor-pointer'
                            }`}
                            title="Clique para mudar o valor ($) deste projeto"
                          >
                            <span>{formatUsd(paymentInfo.netUsd)}</span>
                            {!readOnly && (
                              <Edit3 className="w-3 h-3 text-emerald-400/80" />
                            )}
                          </button>
                          <div className="text-[10px] font-mono text-emerald-400/80 mt-0.5">
                            {formatBrl(paymentInfo.netBrl)}
                          </div>
                          {paymentInfo.feePercent > 0 && (
                            <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                              Bruto: {formatUsd(paymentInfo.grossUsd)} (
                              {formatBrl(paymentInfo.grossBrl)}) (-
                              {paymentInfo.feePercent}%)
                            </div>
                          )}
                          {paymentInfo.isRateLocked && (
                            <div className="mt-0.5 flex items-center justify-end">
                              {editingLockedRateProjectId === project.id &&
                              !readOnly ? (
                                <div className="flex items-center gap-1 bg-black/85 border border-cyan-400/50 rounded-lg px-1.5 py-0.5">
                                  <span className="text-[9px] text-cyan-300 font-bold">
                                    R$
                                  </span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0.1"
                                    value={lockedRateInput}
                                    onChange={(e) =>
                                      setLockedRateInput(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        saveLockedRate(project);
                                      } else if (e.key === 'Escape') {
                                        setEditingLockedRateProjectId(null);
                                      }
                                    }}
                                    className="w-12 bg-transparent text-[10px] font-mono text-white focus:outline-none"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() => saveLockedRate(project)}
                                    className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
                                    title="Salvar cotação travada"
                                  >
                                    <Check className="w-2.5 h-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingLockedRateProjectId(null)
                                    }
                                    className="text-slate-400 hover:text-white cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() =>
                                    openEditLockedRate(
                                      project,
                                      paymentInfo.effectiveRate
                                    )
                                  }
                                  className={`inline-flex items-center gap-0.5 text-[9px] font-mono text-cyan-300/85 hover:text-cyan-200 transition-colors ${
                                    readOnly ? '' : 'cursor-pointer'
                                  }`}
                                  title="Cotação do dólar travada neste projeto (meses passados não mudam). Clique para ajustar manualmente se desejar."
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>
                                    USD R$ {paymentInfo.effectiveRate.toFixed(2)}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-black/40 border border-white/5">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-300 font-mono">
                          ⏱ {formatStopwatch(totalSecs)} (
                          {formatDurationHuman(totalSecs)})
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => openAdjustHours(project)}
                            className="px-1.5 py-0.5 rounded bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-[9px] font-bold text-cyan-300 cursor-pointer"
                            title="Adicionar ou corrigir horas deste projeto"
                          >
                            + Horas
                          </button>
                        )}
                      </div>
                      <span className="font-mono text-cyan-300 font-semibold">
                        {effectiveRateUsd > 0
                          ? `${formatUsd(effectiveRateUsd)}/h`
                          : '—'}
                      </span>
                    </div>

                    {adjustingHoursProjectId === project.id && !readOnly && (
                      <div className="p-2.5 rounded-xl bg-black/75 border border-purple-400/40 space-y-2 animate-drawer-open">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                            Adicionar ou Corrigir Horas
                          </span>
                          <button
                            type="button"
                            onClick={() => setAdjustingHoursProjectId(null)}
                            className="text-slate-400 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1 flex-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder="0 (ou -1)"
                              value={hoursInputH}
                              onChange={(e) => setHoursInputH(e.target.value)}
                              className="w-full px-2 py-1 rounded-lg bg-black/80 border border-purple-500/40 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                            />
                            <span className="text-[10px] font-bold text-slate-400">
                              h
                            </span>
                          </div>
                          <div className="flex items-center gap-1 flex-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder="30 (ou -30)"
                              value={hoursInputM}
                              onChange={(e) => setHoursInputM(e.target.value)}
                              className="w-full px-2 py-1 rounded-lg bg-black/80 border border-purple-500/40 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                            />
                            <span className="text-[10px] font-bold text-slate-400">
                              min
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleAddManualHours(project)}
                            className={`flex-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold text-white transition-colors cursor-pointer ${
                              isSubtractingHours
                                ? 'bg-rose-600/35 hover:bg-rose-600/55 border-rose-400/50 text-rose-100'
                                : 'bg-purple-600/35 hover:bg-purple-600/55 border-purple-400/50'
                            }`}
                          >
                            {isSubtractingHours
                              ? '- Subtrair Horas'
                              : '+ Somar Horas'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetTotalHours(project)}
                            className="flex-1 px-2.5 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-[10px] font-bold text-cyan-200 transition-colors cursor-pointer"
                          >
                            = Definir Total
                          </button>
                          {(project.manualSeconds || 0) !== 0 && (
                            <button
                              type="button"
                              onClick={() => handleResetManualHours(project)}
                              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 text-[10px] text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                            >
                              Zerar Ajuste
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {editingMonthProjectId === project.id && !readOnly && (
                    <div className="p-2.5 rounded-xl bg-black/80 border border-cyan-400/45 space-y-2 animate-drawer-open">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          Mudar Mês de Conclusão
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setMonthPickerYear((y) => y - 1)}
                            className="p-0.5 rounded bg-white/5 hover:bg-white/15 text-slate-300 cursor-pointer"
                            title="Ano anterior"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-mono font-bold text-white px-1">
                            {monthPickerYear}
                          </span>
                          <button
                            type="button"
                            onClick={() => setMonthPickerYear((y) => y + 1)}
                            className="p-0.5 rounded bg-white/5 hover:bg-white/15 text-slate-300 cursor-pointer"
                            title="Próximo ano"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMonthProjectId(null)}
                            className="ml-1 text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {MONTH_SHORT_NAMES_PT.map((mName, mIdx) => {
                          const candidateYm = `${monthPickerYear}-${String(
                            mIdx + 1
                          ).padStart(2, '0')}`;
                          const isCurrentProjMonth =
                            candidateYm === getProjectMonthKey(project);
                          return (
                            <button
                              key={candidateYm}
                              type="button"
                              onClick={() =>
                                handleSelectCompletionMonth(project, mIdx)
                              }
                              className={`py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                isCurrentProjMonth
                                  ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-cyan-500/25 hover:border-cyan-400/60 hover:text-white'
                              }`}
                            >
                              {mName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {!readOnly && (
                    <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEditValue(project)}
                          className="flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 font-semibold cursor-pointer"
                          title="Alterar o valor em dólar deste projeto"
                        >
                          <Edit3 className="w-3 h-3" />
                          Mudar Valor ($)
                        </button>
                        <button
                          type="button"
                          onClick={() => openMonthPicker(project)}
                          className={`flex items-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                            editingMonthProjectId === project.id
                              ? 'text-cyan-200 underline'
                              : 'text-cyan-300 hover:text-cyan-200'
                          }`}
                          title="Mudar o mês em que este projeto foi finalizado"
                        >
                          <Calendar className="w-3 h-3" />
                          Mudar Mês
                        </button>
                        <button
                          type="button"
                          onClick={() => onRestoreProject(project.id)}
                          className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Voltar p/ Ativos
                        </button>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        Arraste p/ Lixeira p/ apagar
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
