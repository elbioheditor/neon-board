import React, { useState, useEffect, useMemo, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  Search,
  Plus,
  LayoutGrid,
  Trophy,
  Calendar as CalendarIcon,
  Cloud,
  Trash2,
  X,
  CheckCircle2,
  RotateCcw,
  Zap,
  Timer,
  GripVertical,
  Send,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
  Users,
  LogIn,
  LogOut,
  HelpCircle,
  Settings,
  Briefcase,
} from 'lucide-react';
import {
  NeonStoreState,
  TaskCard,
  ActiveTab,
  LabelColor,
  RecurrenceConfig,
  CustomLabel,
  TagColorItem,
  UserProfile,
  WorkProject,
  ProjectPaymentMethod,
  ThemeColors,
} from './types';
import {
  INITIAL_STATE,
  LABEL_CONFIG,
  DEFAULT_CUSTOM_LABELS,
  DEFAULT_TAG_COLORS,
  DEFAULT_THEME_COLORS,
  DEFAULT_CLIENTS,
  normalizeProjectsWithDefaultClient,
  normalizeClientsList,
  resolveLabelInfo,
  toggleLabelSelection,
  sanitizeCardLabels,
} from './data/initialData';
import { NeonParticles } from './components/NeonParticles';
import { KanbanCard } from './components/KanbanCard';
import { CardModal } from './components/CardModal';
import { MonthlyHistoryView } from './components/MonthlyHistoryView';
import { CalendarView } from './components/CalendarView';
import { ProjectsView, getProjectMonthKey } from './components/ProjectsView';
import {
  ThemeSettingsModal,
  applyThemeColorsToDocument,
} from './components/ThemeSettingsModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { AuthModal } from './components/AuthModal';
import { FriendsModal } from './components/FriendsModal';
import { OnboardingTutorial } from './components/OnboardingTutorial';
import { TimeInput24h } from './components/TimeInput24h';
import {
  DEFAULT_RECURRENCE_CONFIG,
  RecurrenceButton,
  RecurrencePanel,
} from './components/RecurrenceControl';
import {
  getCurrentUser,
  fetchUserProfile,
  signOutUser,
  fetchFriendships,
  fetchUserAndFriendsBoards,
  saveUserBoardToCloud,
  createNewUserBoardState,
  getDidiStarterBoardState,
  getSupabaseAuthClient,
  upsertProfileSafely,
  generateFriendCode,
  UserBoardPayload,
} from './lib/neonAuth';
import backupState from './data/backup_neon_sync_state.json';
import {
  getSavedCloudConfig,
  saveCloudConfig,
  CloudConfig,
} from './lib/cloudSync';
import {
  getYesterdayIsoDate,
  getTodayIsoDate,
  getTomorrowIsoDate,
  getDayAfterTomorrowIsoDate,
  getBrasiliaYearMonth,
  compareCardsByTimeOfDay,
  getLiveElapsedSeconds,
  formatStopwatch,
  resolveSyncedListIdForDate,
  reconcileStateWithBrasiliaTime,
  isYesterdayListTitle,
  isTodayListTitle,
  isTomorrowListTitle,
  isWeekListTitle,
  isFutureListTitle,
  isStandardDateSyncedList,
  getEndOfWeekIsoDate,
  getCurrentTime24h,
  addMinutesToTime24h,
  syncEndTimeWithStart,
  clampEndTime,
  getDayPeriodKey,
  PERIOD_ZONE_STYLES,
  DayPeriodKey,
  buildRecurringTaskCards,
  addDaysToIsoDate,
  getWeekdayFromIsoDate,
  shiftTaskAndGroupToDate,
} from './utils/timeUtils';

export const getUserBoardStorageKey = (userId?: string) =>
  userId ? `neon_board_state_v2_${userId}` : 'neon_board_state_v2_guest';

const LAST_OPEN_HEARTBEAT_KEY = 'neon_last_open_heartbeat_ms';

export function pauseAllRunningTimers(
  cards: TaskCard[],
  stopTimeMs: number
): { cards: TaskCard[]; didPauseAny: boolean } {
  let didPauseAny = false;
  const pausedCards = (cards || []).map((c) => {
    if (c.status !== 'in_progress') return c;
    didPauseAny = true;
    const effectiveStopMs = c.timerStartedAt
      ? Math.max(c.timerStartedAt, Math.min(Date.now(), stopTimeMs))
      : Date.now();
    const delta = c.timerStartedAt
      ? Math.max(0, Math.floor((effectiveStopMs - c.timerStartedAt) / 1000))
      : 0;
    return {
      ...c,
      status: 'paused' as const,
      elapsedSeconds: (c.elapsedSeconds || 0) + delta,
      timerStartedAt: undefined,
    };
  });
  return { cards: pausedCards, didPauseAny };
}

export function App() {
  // Capture the last heartbeat from the previous session BEFORE starting the new heartbeat ticker
  const lastSessionEndMsRef = useRef<number>((() => {
    try {
      const saved = Number(localStorage.getItem(LAST_OPEN_HEARTBEAT_KEY));
      return saved > 0 ? saved : Date.now();
    } catch {
      return Date.now();
    }
  })());

  const [state, setState] = useState<NeonStoreState>(() => {
    return reconcileStateWithBrasiliaTime(INITIAL_STATE);
  });

  // Global 1-second ticker for live stopwatches, Brasília date rollover & active session heartbeat
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const currentBrasiliaIso = useMemo(() => getTodayIsoDate(), [nowMs]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_OPEN_HEARTBEAT_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    const interval = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      try {
        localStorage.setItem(LAST_OPEN_HEARTBEAT_KEY, String(now));
      } catch {
        // ignore
      }
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Automatically roll tasks forward at 00:00 Brasília time (Tomorrow -> Today, overdue Today -> Yesterday)
  useEffect(() => {
    setState((prev) => {
      const reconciled = reconcileStateWithBrasiliaTime(prev);
      if (reconciled !== prev) {
        try {
          localStorage.setItem(getUserBoardStorageKey(currentUserProfile?.id), JSON.stringify(reconciled));
        } catch {
          // ignore
        }
      }
      return reconciled;
    });
  }, [currentBrasiliaIso]);

  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [tabSlideDir, setTabSlideDir] = useState<'right' | 'left'>('right');

  const handleTabChange = (nextTab: ActiveTab) => {
    const tabOrder: Record<ActiveTab, number> = {
      projects: 0,
      board: 1,
      calendar: 2,
      history: 3,
    };
    if (nextTab !== activeTab) {
      setTabSlideDir(tabOrder[nextTab] >= tabOrder[activeTab] ? 'right' : 'left');
      setActiveTab(nextTab);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyInProgress, setOnlyInProgress] = useState(false);
  const [particlesEnabled, setParticlesEnabled] = useState(true);

  // Modals & UI states
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [showYesterday, setShowYesterday] = useState(false);
  const [isClosingYesterday, setIsClosingYesterday] = useState(false);

  const handleOpenYesterday = () => {
    setIsClosingYesterday(false);
    setShowYesterday(true);
  };

  const handleCloseYesterday = () => {
    if (isClosingYesterday) return;
    setIsClosingYesterday(true);
    window.setTimeout(() => {
      setShowYesterday(false);
      setIsClosingYesterday(false);
    }, 330);
  };

  // Apply dynamic theme colors (primary, secondary, background) to document
  useEffect(() => {
    applyThemeColorsToDocument(state.themeColors || DEFAULT_THEME_COLORS);
  }, [state.themeColors]);

  // Adding card inline per column
  const [addingToListId, setAddingToListId] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardStart, setNewCardStart] = useState('09:00');
  const [newCardEnd, setNewCardEnd] = useState('10:00');
  const [newCardDate, setNewCardDate] = useState(() => getTodayIsoDate());
  const [newCardLabels, setNewCardLabels] = useState<string[]>(['lbl-blue']);
  const [newCardTag, setNewCardTag] = useState('');
  const [newCardTagColor, setNewCardTagColor] = useState('#a855f7');
  const [showInlineAddTagColor, setShowInlineAddTagColor] = useState(false);
  const [inlineTagColorHex, setInlineTagColorHex] = useState('#ec4899');
  const [showInlineAddLabel, setShowInlineAddLabel] = useState(false);
  const [inlineNewLabelName, setInlineNewLabelName] = useState('');
  const [inlineNewLabelColor, setInlineNewLabelColor] = useState('#3b82f6');
  const [newCardRecurrence, setNewCardRecurrence] = useState<RecurrenceConfig>(
    DEFAULT_RECURRENCE_CONFIG
  );

  // Adding new list or board
  const [isAddingList, setIsAddingList] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [isAddingBoard, setIsAddingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');

  // Editing list title
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editingListTitle, setEditingListTitle] = useState('');

  // Drag & Drop state (Cards, Lists & Projects)
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [draggedProjectId, setDraggedProjectId] = useState<string | null>(null);
  const [draggedListId, setDraggedListId] = useState<string | null>(null);
  const [dragOverListId, setDragOverListId] = useState<string | null>(null);
  const [dragOverBoardId, setDragOverBoardId] = useState<string | null>(null);
  const [hoverSwitchingBoardId, setHoverSwitchingBoardId] = useState<
    string | null
  >(null);
  const boardHoverTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [dragOverBottomAction, setDragOverBottomAction] = useState<
    'complete' | 'delete' | null
  >(null);

  // Cross-board transfer animation & slot-in highlight state
  const [transferAnim, setTransferAnim] = useState<{
    itemTitle: string;
    itemType: 'card' | 'list';
    targetBoardName: string;
    targetOwner: string;
  } | null>(null);
  const [recentlyTransferredIds, setRecentlyTransferredIds] = useState<
    string[]
  >([]);

  // Toast notification when a task is completed
  const [recentCompletedToast, setRecentCompletedToast] = useState<{
    cardId: string;
    title: string;
    trackedTime: string;
  } | null>(null);

  // Cloud Sync state
  const [cloudConfig, setCloudConfig] = useState<CloudConfig>(() =>
    getSavedCloudConfig()
  );
  // User Authentication & Friends state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSyncingUserData, setIsSyncingUserData] = useState(false);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const syncStatus = currentUserProfile ? 'connected' : 'disconnected';
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isFriendsModalOpen, setIsFriendsModalOpen] = useState(false);
  const [pendingFriendCount, setPendingFriendCount] = useState(0);
  const [isTutorialCompleted, setIsTutorialCompleted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('neon_tutorial_completed_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(() => {
    try {
      return !localStorage.getItem('neon_tutorial_completed_v1');
    } catch {
      return false;
    }
  });
  const [tutorialStepIndex, setTutorialStepIndex] = useState(0);

  const notifyTutorialAction = (expectedStepId: number) => {
    if (!isTutorialOpen) return;
    // Step IDs are 1-indexed (1 to 16), so stepIndex is expectedStepId - 1
    if (tutorialStepIndex === expectedStepId - 1) {
      try {
        confetti({
          particleCount: 45,
          spread: 60,
          origin: { y: 0.15 },
          colors: ['#22d3ee', '#d946ef', '#10b981'],
        });
      } catch {}
      setTutorialStepIndex((prev) => Math.min(prev + 1, 15));
    }
  };

  const loadFriendsAndSyncBoards = async (profile: UserProfile, isNewSignup: boolean = false) => {
    try {
      const fList = await fetchFriendships(profile.id);
      const pending = fList.filter((f) => f.status === 'pending' && f.friendId === profile.id);
      setPendingFriendCount(pending.length);

      const acceptedIds = fList
        .filter((f) => f.status === 'accepted')
        .map((f) => (f.userId === profile.id ? f.friendId : f.userId));

      const { ownerBoard, friendsBoards } = await fetchUserAndFriendsBoards(profile.id, acceptedIds);

      if (ownerBoard) {
        // User already has their cloud board in Supabase! Restore it.
        setState((prev) => {
          // Strictly isolate user's own board(s).
          // Friends' boards (like Didi's) MUST NOT be in myBoards unless they come via friendsBoards!
          const rawMyBoards = ownerBoard.boards && ownerBoard.boards.length > 0 ? ownerBoard.boards : [ownerBoard.board];
          let myBoards = rawMyBoards.filter((b) => {
            const ownerLower = (b.owner || '').toLowerCase();
            const userLower = profile.username.toLowerCase();
            return ownerLower === userLower || (userLower.includes('elbioh') && ownerLower.includes('elbioh')) || (userLower.includes('didi') && ownerLower.includes('didi'));
          });
          if (myBoards.length === 0) {
            myBoards = [{
              ...ownerBoard.board,
              name: `${profile.username}'s Board`,
              owner: profile.username,
            }];
          }

          const myBoardIds = new Set(myBoards.map((b) => b.id));
          const myLists = ownerBoard.lists.filter((l) => myBoardIds.has(l.boardId) || !l.boardId);
          const rawMyCards = ownerBoard.cards.filter((c) => myBoardIds.has(c.boardId) || !c.boardId);
          // Always pause any timer that was running when the app was previously closed
          const { cards: myCards, didPauseAny } = pauseAllRunningTimers(
            rawMyCards,
            lastSessionEndMsRef.current
          );
          const rawMyProjects = (ownerBoard.projects || prev.projects || []).filter(
            (p) => myBoardIds.has(p.boardId) || !p.boardId
          );
          const { projects: myProjects, didBackfill } =
            normalizeProjectsWithDefaultClient(rawMyProjects);
          const myClients = normalizeClientsList(
            ownerBoard.clients || prev.clients,
            myProjects
          );

          // ONLY include friendsBoards if they were returned by fetchUserAndFriendsBoards (i.e. accepted friends)
          const allBoards = [...myBoards, ...friendsBoards.map((fb) => fb.board)];
          const allLists = [...myLists, ...friendsBoards.flatMap((fb) => fb.lists)];
          const allCards = [...myCards, ...friendsBoards.flatMap((fb) => fb.cards)];
          const allProjects = [
            ...myProjects,
            ...friendsBoards.flatMap(
              (fb) => normalizeProjectsWithDefaultClient(fb.projects).projects
            ),
          ];

          const validActiveBoardId = allBoards.some((b) => b.id === prev.activeBoardId)
            ? prev.activeBoardId
            : myBoards[0].id;

          const nextState = {
            ...prev,
            boards: allBoards,
            lists: allLists,
            cards: allCards,
            projects: allProjects,
            clients: myClients,
            themeColors: ownerBoard.themeColors || prev.themeColors || DEFAULT_THEME_COLORS,
            customLabels: ownerBoard.customLabels || prev.customLabels,
            tagColors: ownerBoard.tagColors || prev.tagColors,
            activeBoardId: validActiveBoardId,
          };

          try {
            localStorage.setItem(getUserBoardStorageKey(profile.id), JSON.stringify(nextState));
          } catch (e) {
            console.error('Failed to update local storage', e);
          }

          // If rawMyBoards contained other people's boards, existing projects needed 'Brody' backfill, or running timers were paused from previous close, persist to cloud!
          if (
            rawMyBoards.length !== myBoards.length ||
            didBackfill ||
            didPauseAny ||
            !ownerBoard.clients
          ) {
            saveUserBoardToCloud(profile.id, {
              board: myBoards[0],
              boards: myBoards,
              lists: myLists,
              cards: myCards,
              projects: myProjects,
              clients: myClients,
              themeColors: nextState.themeColors,
              customLabels: nextState.customLabels,
              tagColors: nextState.tagColors,
            });
          }

          return nextState;
        });
      } else {
        const isElbioh = profile.username.toLowerCase().includes('elbioh');
        const isDidi = profile.username.toLowerCase().includes('didi');
        const hasExistingCards = state.cards.length > 0;

        if (isElbioh) {
          // Elbioh's account: save ALL current local state (boards, cards, routines, history) to his Supabase account!
          const sourceState = hasExistingCards ? state : (backupState as any);
          const elbiohBoard = sourceState.boards?.find((b: any) => b.owner?.toLowerCase().includes('elbioh')) || {
            id: 'elbioh-board',
            name: `${profile.username}'s Board`,
            owner: profile.username,
            subtitle: 'Rotina Diária, Edição & Prospecção',
            accentFrom: '#c026d3',
            accentTo: '#3b82f6',
          };
          const elbiohLists = (sourceState.lists || []).filter((l: any) => l.boardId === elbiohBoard.id || l.boardId === 'elbioh-board');
          const elbiohCards = (sourceState.cards || []).filter((c: any) => c.boardId === elbiohBoard.id || c.boardId === 'elbioh-board');

          const payload: UserBoardPayload = {
            board: { ...elbiohBoard, name: `${profile.username}'s Board`, owner: profile.username },
            boards: [{ ...elbiohBoard, name: `${profile.username}'s Board`, owner: profile.username }],
            lists: elbiohLists.length > 0 ? elbiohLists : (sourceState.lists || []).filter((l: any) => l.boardId !== 'didi-board'),
            cards: elbiohCards.length > 0 ? elbiohCards : (sourceState.cards || []).filter((c: any) => c.boardId !== 'didi-board'),
            customLabels: sourceState.customLabels || state.customLabels,
            tagColors: sourceState.tagColors || state.tagColors,
          };
          await saveUserBoardToCloud(profile.id, payload);
          setState((prev) => ({
            ...prev,
            boards: payload.boards || [payload.board],
            lists: payload.lists,
            cards: payload.cards,
            customLabels: payload.customLabels,
            tagColors: payload.tagColors,
            activeBoardId: payload.board.id,
          }));
        } else if (isDidi) {
          // Didi's account: load preserved Didi board and tasks from backup!
          const didiPayload = getDidiStarterBoardState(profile.username);
          await saveUserBoardToCloud(profile.id, didiPayload);
          setState((prev) => ({
            ...prev,
            boards: didiPayload.boards || [didiPayload.board],
            lists: didiPayload.lists,
            cards: didiPayload.cards,
            customLabels: didiPayload.customLabels,
            tagColors: didiPayload.tagColors,
            activeBoardId: didiPayload.board.id,
          }));
        } else {
          // New user: Create fresh personalized board with the 3 welcome tasks!
          const freshPayload = createNewUserBoardState(profile.username);
          await saveUserBoardToCloud(profile.id, freshPayload);
          setState((prev) => ({
            ...prev,
            boards: [freshPayload.board],
            lists: freshPayload.lists,
            cards: freshPayload.cards,
            customLabels: freshPayload.customLabels,
            tagColors: freshPayload.tagColors,
            activeBoardId: freshPayload.board.id,
          }));
        }
      }
    } catch (err) {
      console.error('Failed to load friends boards:', err);
    }
  };

  useEffect(() => {
    getCurrentUser()
      .then(async (user) => {
        if (user) {
          let profile = await fetchUserProfile(user.id);
          if (!profile) {
            const rawUsername =
              user.user_metadata?.username ||
              user.email?.split('@')[0] ||
              'Elbioh';
            profile = {
              id: user.id,
              username: rawUsername,
              friendCode: generateFriendCode(rawUsername),
              avatarColor: user.user_metadata?.avatar_color || '#a855f7',
              createdAt: new Date().toISOString(),
            };
            const client = getSupabaseAuthClient();
            await upsertProfileSafely(client, {
              id: profile.id,
              username: profile.username,
              friendCode: profile.friendCode,
              avatarColor: profile.avatarColor,
              email: user.email,
            });
          }
          if (profile) {
            setCurrentUserProfile(profile);
            await loadFriendsAndSyncBoards(profile);
          }
        }
      })
      .catch((e) => console.error(e))
      .finally(() => setIsCheckingAuth(false));
  }, []);

  const handleSignOut = async () => {
    await signOutUser();
    setCurrentUserProfile(null);
    setPendingFriendCount(0);
    const cleanGuest = createNewUserBoardState('Convidado');
    setState((prev) => ({
      ...prev,
      boards: [cleanGuest.board],
      lists: cleanGuest.lists,
      cards: cleanGuest.cards,
      activeBoardId: cleanGuest.board.id,
    }));
    try {
      localStorage.removeItem('neon_board_state_v1');
      localStorage.removeItem(getUserBoardStorageKey('guest'));
    } catch {}
  };

  const handleSwitchToFriendBoard = (friendName: string) => {
    const target = state.boards.find(
      (b) => b.owner.toLowerCase() === friendName.toLowerCase() || b.name.toLowerCase().includes(friendName.toLowerCase())
    );
    if (target) {
      handleSelectBoard(target.id);
    }
  };

  const handleInlineStartChange = (val: string) => {
    setNewCardStart(val);
    setNewCardEnd((prevEnd) => syncEndTimeWithStart(val, prevEnd));
  };

  const handleInlineEndChange = (val: string) => {
    setNewCardEnd(clampEndTime(newCardStart, val));
  };

  // Persist to localStorage & push to cloud if enabled
  const updateState = (updater: (prev: NeonStoreState) => NeonStoreState) => {
    setState((prev) => {
      const updated = updater(prev);
      const normalizedProjects = normalizeProjectsWithDefaultClient(
        updated.projects !== undefined ? updated.projects : (prev.projects ?? [])
      ).projects;
      const normalizedClients = normalizeClientsList(
        updated.clients !== undefined
          ? updated.clients
          : (prev.clients ?? DEFAULT_CLIENTS),
        normalizedProjects
      );
      const withDefaults: NeonStoreState = {
        ...updated,
        projects: normalizedProjects,
        clients: normalizedClients,
        themeColors:
          updated.themeColors !== undefined
            ? updated.themeColors
            : (prev.themeColors ?? DEFAULT_THEME_COLORS),
        customLabels:
          updated.customLabels !== undefined
            ? updated.customLabels
            : (prev.customLabels ?? DEFAULT_CUSTOM_LABELS),
        tagColors:
          updated.tagColors !== undefined
            ? updated.tagColors
            : (prev.tagColors ?? DEFAULT_TAG_COLORS),
        cards: (updated.cards || []).map((c: TaskCard) => ({
          ...c,
          labels: sanitizeCardLabels(c.labels, updated.customLabels),
        })),
      };
      const reconciled = reconcileStateWithBrasiliaTime(withDefaults);
      const next = {
        ...reconciled,
        lastUpdated: new Date().toISOString(),
      };
      try {
        localStorage.setItem(getUserBoardStorageKey(currentUserProfile?.id), JSON.stringify(next));
        localStorage.setItem('neon_has_user_edits_v1', 'true');
      } catch (e) {
        console.error('Failed to save to localStorage', e);
      }
      if (currentUserProfile) {
        const userLower = currentUserProfile.username.toLowerCase();
        const myBoards = next.boards.filter((b) => {
          const ownerLower = (b.owner || '').toLowerCase();
          return ownerLower === userLower || (userLower.includes('elbioh') && ownerLower.includes('elbioh')) || (userLower.includes('didi') && ownerLower.includes('didi'));
        });
        const primaryBoard = myBoards[0] || next.boards[0];
        if (primaryBoard) {
          const myBoardIds = new Set(myBoards.map((b) => b.id));
          saveUserBoardToCloud(currentUserProfile.id, {
            board: primaryBoard,
            boards: myBoards,
            lists: next.lists.filter((l) => myBoardIds.has(l.boardId)),
            cards: next.cards.filter((c) => myBoardIds.has(c.boardId)),
            projects: (next.projects || []).filter((p) => myBoardIds.has(p.boardId)),
            clients: next.clients,
            themeColors: next.themeColors,
            customLabels: next.customLabels,
            tagColors: next.tagColors,
          });
        }
      }
      return next;
    });
  };

  // Automatically pause all running stopwatches whenever the user closes the app
  const latestStateRef = useRef(state);
  latestStateRef.current = state;
  const latestProfileRef = useRef(currentUserProfile);
  latestProfileRef.current = currentUserProfile;

  useEffect(() => {
    const handleStopTimersOnAppClose = () => {
      const currentState = latestStateRef.current;
      const profile = latestProfileRef.current;
      const stopNow = Date.now();
      try {
        localStorage.setItem(LAST_OPEN_HEARTBEAT_KEY, String(stopNow));
      } catch {
        // ignore
      }
      const { cards: pausedCards, didPauseAny } = pauseAllRunningTimers(
        currentState.cards,
        stopNow
      );
      if (!didPauseAny) return;

      const nextState: NeonStoreState = {
        ...currentState,
        cards: pausedCards,
        lastUpdated: new Date(stopNow).toISOString(),
      };
      try {
        localStorage.setItem(
          getUserBoardStorageKey(profile?.id),
          JSON.stringify(nextState)
        );
      } catch {
        // ignore
      }
      if (profile) {
        const userLower = profile.username.toLowerCase();
        const myBoards = nextState.boards.filter((b) => {
          const ownerLower = (b.owner || '').toLowerCase();
          return (
            ownerLower === userLower ||
            (userLower.includes('elbioh') && ownerLower.includes('elbioh')) ||
            (userLower.includes('didi') && ownerLower.includes('didi'))
          );
        });
        const primaryBoard = myBoards[0] || nextState.boards[0];
        if (primaryBoard) {
          const myBoardIds = new Set(myBoards.map((b) => b.id));
          saveUserBoardToCloud(profile.id, {
            board: primaryBoard,
            boards: myBoards,
            lists: nextState.lists.filter((l) => myBoardIds.has(l.boardId)),
            cards: nextState.cards.filter((c) => myBoardIds.has(c.boardId)),
            projects: (nextState.projects || []).filter((p) =>
              myBoardIds.has(p.boardId)
            ),
            clients: nextState.clients,
            themeColors: nextState.themeColors,
            customLabels: nextState.customLabels,
            tagColors: nextState.tagColors,
          });
        }
      }
    };

    window.addEventListener('beforeunload', handleStopTimersOnAppClose);
    window.addEventListener('pagehide', handleStopTimersOnAppClose);
    return () => {
      window.removeEventListener('beforeunload', handleStopTimersOnAppClose);
      window.removeEventListener('pagehide', handleStopTimersOnAppClose);
    };
  }, []);

  const activeBoard = useMemo(
    () =>
      state.boards.find((b) => b.id === state.activeBoardId) || state.boards[0],
    [state.boards, state.activeBoardId]
  );

  const boardLists = useMemo(
    () =>
      state.lists
        .filter((l) => l.boardId === activeBoard.id)
        .sort((a, b) => a.order - b.order),
    [state.lists, activeBoard.id]
  );

  // Active cards on the current board (status !== 'completed')
  const activeBoardCards = useMemo(() => {
    return state.cards.filter((c) => {
      if (c.boardId !== activeBoard.id) return false;
      if (c.status === 'completed') return false;
      if (onlyInProgress && c.status !== 'in_progress') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = c.title.toLowerCase().includes(q);
        const matchDesc = c.description.toLowerCase().includes(q);
        const matchTag = (c.categoryTag || '').toLowerCase().includes(q);
        if (!matchTitle && !matchDesc && !matchTag) return false;
      }
      return true;
    });
  }, [state.cards, activeBoard.id, onlyInProgress, searchQuery]);

  // All completed cards (for Dale view)
  const completedCards = useMemo(
    () => state.cards.filter((c) => c.status === 'completed'),
    [state.cards]
  );

  // Current month completed count for badge (in Brasília time)
  const currentMonthCompletedCount = useMemo(() => {
    const nowYm = getBrasiliaYearMonth();
    return completedCards.filter((c) => {
      if (c.boardId !== activeBoard.id) return false;
      if ((c.completedAt || c.createdAt).slice(0, 7) !== nowYm) return false;
      // If it's a part-based routine task ('days_count' or 'specific_days'), require all parts to be completed
      if (
        (c.recurrence?.mode === 'days_count' || c.recurrence?.mode === 'specific_days') &&
        c.recurrence.groupId &&
        state.cards.length > 0
      ) {
        const groupCards = state.cards.filter(
          (item) => item.recurrence?.groupId === c.recurrence?.groupId
        );
        if (groupCards.length > 0 && !groupCards.every((item) => item.status === 'completed')) {
          return false;
        }
      }
      return true;
    }).length;
  }, [completedCards, activeBoard.id, currentBrasiliaIso, state.cards]);

  const selectedCard = useMemo(
    () => state.cards.find((c) => c.id === selectedCardId) || null,
    [state.cards, selectedCardId]
  );

  // Handlers
  const handleSelectBoard = (boardId: string) => {
    setState((prev) => {
      const next = { ...prev, activeBoardId: boardId };
      try {
        localStorage.setItem(getUserBoardStorageKey(currentUserProfile?.id), JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleAddBoard = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newBoardName.trim();
    if (!trimmed) return;
    const ts = Date.now();
    const newId = 'board-' + ts;
    const isDidi = trimmed.toLowerCase().includes('didi');
    updateState((prev) => ({
      ...prev,
      activeBoardId: newId,
      boards: [
        ...prev.boards,
        {
          id: newId,
          name: trimmed,
          owner: isDidi ? 'Didi' : 'Elbioh',
          subtitle: 'Board Sincronizado',
          accentFrom: '#a855f7',
          accentTo: '#06b6d4',
        },
      ],
      lists: [
        ...prev.lists,
        { id: `${newId}-yesterday`, boardId: newId, title: 'Late', order: 0 },
        { id: `${newId}-today`, boardId: newId, title: 'Today', order: 1 },
        { id: `${newId}-tomorrow`, boardId: newId, title: 'Tomorrow', order: 2 },
        { id: `${newId}-week`, boardId: newId, title: 'This Week', order: 3 },
      ],
    }));
    setNewBoardName('');
    setIsAddingBoard(false);
  };

  const handleDeleteBoard = (e: React.MouseEvent, boardId: string) => {
    e.stopPropagation();
    if (boardId === 'elbioh-board' || boardId === 'didi-board') return;
    if (state.boards.length <= 1) return;
    updateState((prev) => {
      const remaining = prev.boards.filter((b) => b.id !== boardId);
      return {
        ...prev,
        activeBoardId:
          prev.activeBoardId === boardId
            ? remaining[0].id
            : prev.activeBoardId,
        boards: remaining,
        lists: prev.lists.filter((l) => l.boardId !== boardId),
        cards: prev.cards.filter((c) => c.boardId !== boardId),
      };
    });
  };

  const fireNeonConfetti = () => {
    try {
      confetti({
        particleCount: 55,
        spread: 65,
        origin: { y: 0.75 },
        colors: ['#d946ef', '#a855f7', '#06b6d4', '#22d3ee', '#10b981'],
      });
    } catch {
      // ignore
    }
  };

  /**
   * Starts, pauses, or resumes the stopwatch on a task card.
   */
  const handleToggleTimer = (e: React.MouseEvent | null, cardId: string) => {
    if (e) e.stopPropagation();
    const currentNow = Date.now();
    setNowMs(currentNow);

    updateState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => {
        if (c.id !== cardId) return c;

        if (c.status === 'in_progress') {
          const delta = c.timerStartedAt
            ? Math.max(0, Math.floor((currentNow - c.timerStartedAt) / 1000))
            : 0;
          return {
            ...c,
            status: 'paused',
            elapsedSeconds: (c.elapsedSeconds || 0) + delta,
            timerStartedAt: undefined,
          };
        } else {
          notifyTutorialAction(4);
          return {
            ...c,
            status: 'in_progress',
            timerStartedAt: currentNow,
          };
        }
      }),
    }));
  };

  const handleResetTimer = (cardId: string) => {
    updateState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) =>
        c.id === cardId
          ? {
              ...c,
              status: 'todo',
              elapsedSeconds: 0,
              timerStartedAt: undefined,
            }
          : c
      ),
    }));
  };

  const handleAdjustCardTimer = (
    cardId: string,
    mode: 'add' | 'set',
    secondsValue: number
  ) => {
    const currentNow = Date.now();
    setNowMs(currentNow);
    updateState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => {
        if (c.id !== cardId) return c;
        const currentElapsed = getLiveElapsedSeconds(c, currentNow);
        const nextElapsed =
          mode === 'add'
            ? Math.max(0, currentElapsed + secondsValue)
            : Math.max(0, secondsValue);

        let nextStatus = c.status;
        if (c.status === 'todo' && nextElapsed > 0) {
          nextStatus = 'paused';
        } else if (c.status === 'paused' && nextElapsed === 0) {
          nextStatus = 'todo';
        }

        return {
          ...c,
          status: nextStatus,
          elapsedSeconds: nextElapsed,
          timerStartedAt: c.status === 'in_progress' ? currentNow : undefined,
        };
      }),
    }));
  };

  const handleCompleteCard = (e: React.MouseEvent | null, cardId: string) => {
    if (e) e.stopPropagation();
    const target = state.cards.find((c) => c.id === cardId);
    if (!target) return;
    const originList = state.lists.find((l) => l.id === target.listId);
    const currentNow = Date.now();
    const finalElapsed = getLiveElapsedSeconds(target, currentNow);

    fireNeonConfetti();
    notifyTutorialAction(8);

    updateState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) =>
        c.id === cardId
          ? {
              ...c,
              status: 'completed',
              elapsedSeconds: finalElapsed,
              timerStartedAt: undefined,
              completedAt: new Date().toISOString(),
              completedFromListTitle: originList?.title || 'Today',
            }
          : c
      ),
    }));

    setRecentCompletedToast({
      cardId: target.id,
      title: target.title,
      trackedTime: formatStopwatch(finalElapsed),
    });
    setTimeout(() => {
      setRecentCompletedToast((prev) =>
        prev?.cardId === cardId ? null : prev
      );
    }, 5500);
  };

  const handleRestoreCard = (cardId: string) => {
    updateState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) =>
        c.id === cardId
          ? {
              ...c,
              status: c.elapsedSeconds && c.elapsedSeconds > 0 ? 'paused' : 'todo',
              timerStartedAt: undefined,
              completedAt: undefined,
            }
          : c
      ),
    }));
    setRecentCompletedToast(null);
  };

  const handleUpdateCard = (updated: TaskCard) => {
    updateState((prev) => {
      const existing = prev.cards.find((c) => c.id === updated.id);
      if (
        existing &&
        updated.scheduledDate &&
        updated.scheduledDate !== existing.scheduledDate
      ) {
        const shifted = shiftTaskAndGroupToDate(
          prev.cards,
          prev.lists,
          updated.id,
          updated.scheduledDate,
          updated.listId
        );
        return {
          ...prev,
          cards: shifted.map((c) =>
            c.id === updated.id
              ? {
                  ...updated,
                  scheduledDate: c.scheduledDate,
                  listId: c.listId,
                }
              : c
          ),
        };
      }
      return {
        ...prev,
        cards: prev.cards.map((c) => (c.id === updated.id ? updated : c)),
      };
    });
  };

  const handleAssignCardProject = (
    cardId: string,
    projectId: string | undefined
  ) => {
    updateState((prev) => {
      const target = prev.cards.find((c) => c.id === cardId);
      if (!target) return prev;
      const groupId = target.recurrence?.groupId;
      return {
        ...prev,
        cards: prev.cards.map((c) => {
          if (c.id === cardId || (groupId && c.recurrence?.groupId === groupId)) {
            return {
              ...c,
              projectId,
            };
          }
          return c;
        }),
      };
    });
  };

  const handleAddClient = (clientName: string) => {
    const trimmed = clientName.trim();
    if (!trimmed) return;
    updateState((prev) => {
      const current = prev.clients || DEFAULT_CLIENTS;
      if (
        current.some((c) => c.toLowerCase() === trimmed.toLowerCase())
      ) {
        return prev;
      }
      return {
        ...prev,
        clients: [...current, trimmed],
      };
    });
  };

  const handleDeleteClient = (clientName: string) => {
    updateState((prev) => ({
      ...prev,
      clients: (prev.clients || DEFAULT_CLIENTS).filter(
        (c) => c !== clientName
      ),
    }));
  };

  const handleCreateProject = (data: {
    title: string;
    clientName: string;
    description?: string;
    amountUsd: number;
    paymentMethod?: ProjectPaymentMethod;
    color?: string;
  }) => {
    const cleanClient = data.clientName.trim() || 'Brody';
    const newProj: WorkProject = {
      id: `proj-${Date.now()}`,
      boardId: activeBoard.id,
      title: data.title,
      clientName: cleanClient,
      description: data.description,
      amountUsd: data.amountUsd,
      paymentMethod: data.paymentMethod || 'wise',
      color: data.color || '#a855f7',
      status: 'active',
      order: 0,
      manualSeconds: 0,
      createdAt: new Date().toISOString(),
    };
    updateState((prev) => {
      const currentClients = prev.clients || DEFAULT_CLIENTS;
      const nextClients = currentClients.some(
        (c) => c.toLowerCase() === cleanClient.toLowerCase()
      )
        ? currentClients
        : [...currentClients, cleanClient];
      const existingProjs = (prev.projects || []).map((p, idx) =>
        p.boardId === activeBoard.id && p.status === 'active'
          ? { ...p, order: (p.order ?? idx) + 1 }
          : p
      );
      return {
        ...prev,
        clients: nextClients,
        projects: [newProj, ...existingProjs],
      };
    });
  };

  const handleMoveProject = (
    projectId: string,
    directionOrTargetId: 'left' | 'right' | string
  ) => {
    updateState((prev) => {
      const allProjs = [...(prev.projects || [])];
      const target = allProjs.find((p) => p.id === projectId);
      if (!target) return prev;
      const targetYm = getProjectMonthKey(target);
      const isPeer = (p: WorkProject) =>
        p.boardId === target.boardId &&
        p.status === target.status &&
        (target.status === 'active' || getProjectMonthKey(p) === targetYm);

      const peers = allProjs
        .filter(isPeer)
        .sort((a, b) => {
          if (a.order !== undefined && b.order !== undefined) {
            return a.order - b.order;
          }
          if (target.status === 'completed') {
            return (b.completedAt || '').localeCompare(a.completedAt || '');
          }
          return 0;
        });

      const fromIdx = peers.findIndex((p) => p.id === projectId);
      if (fromIdx === -1) return prev;
      let toIdx = fromIdx;
      if (directionOrTargetId === 'left') {
        toIdx = Math.max(0, fromIdx - 1);
      } else if (directionOrTargetId === 'right') {
        toIdx = Math.min(peers.length - 1, fromIdx + 1);
      } else {
        const foundIdx = peers.findIndex((p) => p.id === directionOrTargetId);
        if (foundIdx !== -1) toIdx = foundIdx;
      }
      if (fromIdx === toIdx) return prev;

      const reorderedPeers = [...peers];
      const [moved] = reorderedPeers.splice(fromIdx, 1);
      reorderedPeers.splice(toIdx, 0, moved);

      const orderedPeersList = reorderedPeers.map((p, idx) => ({
        ...p,
        order: idx,
      }));
      const peerIdSet = new Set(orderedPeersList.map((p) => p.id));
      let peerCursor = 0;
      const nextProjects = allProjs.map((p) =>
        peerIdSet.has(p.id) ? orderedPeersList[peerCursor++] : p
      );

      return {
        ...prev,
        projects: nextProjects,
      };
    });
  };

  const handleUpdateProject = (updated: WorkProject) => {
    updateState((prev) => ({
      ...prev,
      projects: (prev.projects || []).map((p) =>
        p.id === updated.id ? updated : p
      ),
    }));
  };

  const handleCompleteProject = (projectId: string) => {
    fireNeonConfetti();
    const currentYm = getBrasiliaYearMonth();
    updateState((prev) => {
      const currentRate =
        prev.themeColors?.usdToBrlRate ||
        DEFAULT_THEME_COLORS.usdToBrlRate ||
        5.8;
      return {
        ...prev,
        themeColors: {
          ...(prev.themeColors || DEFAULT_THEME_COLORS),
          monthlyUsdToBrlRates: {
            ...(prev.themeColors?.monthlyUsdToBrlRates || {}),
            [currentYm]: currentRate,
          },
        },
        projects: (prev.projects || []).map((p) =>
          p.id === projectId
            ? {
                ...p,
                status: 'completed',
                completedAt: new Date().toISOString(),
                usdToBrlRate:
                  p.usdToBrlRate && p.usdToBrlRate > 0
                    ? p.usdToBrlRate
                    : currentRate,
              }
            : p
        ),
      };
    });
  };

  const handleRestoreProject = (projectId: string) => {
    const currentYm = getBrasiliaYearMonth();
    updateState((prev) => ({
      ...prev,
      projects: (prev.projects || []).map((p) => {
        if (p.id !== projectId) return p;
        const createdYm = (p.createdAt || '').slice(0, 7) || currentYm;
        return {
          ...p,
          status: 'active',
          completedAt: undefined,
          // Active projects in current/future months follow the live rate again; past months keep their locked rate
          usdToBrlRate: createdYm >= currentYm ? undefined : p.usdToBrlRate,
        };
      }),
    }));
  };

  const handleDeleteProject = (projectId: string) => {
    updateState((prev) => ({
      ...prev,
      projects: (prev.projects || []).filter((p) => p.id !== projectId),
      cards: prev.cards.map((c) =>
        c.projectId === projectId ? { ...c, projectId: undefined } : c
      ),
    }));
  };

  const handleUpdateThemeColors = (nextTheme: ThemeColors) => {
    applyThemeColorsToDocument(nextTheme);
    updateState((prev) => ({
      ...prev,
      themeColors: {
        ...(prev.themeColors || DEFAULT_THEME_COLORS),
        ...nextTheme,
        monthlyUsdToBrlRates:
          nextTheme.monthlyUsdToBrlRates ??
          prev.themeColors?.monthlyUsdToBrlRates,
      },
    }));
  };

  const handleUpdateUsdToBrlRate = (rate: number) => {
    const currentYm = getBrasiliaYearMonth();
    updateState((prev) => {
      const prevRate =
        prev.themeColors?.usdToBrlRate ||
        DEFAULT_THEME_COLORS.usdToBrlRate ||
        5.8;
      const existingMonthly = prev.themeColors?.monthlyUsdToBrlRates || {};
      const nextMonthly: Record<string, number> = {
        ...existingMonthly,
        [currentYm]: rate,
      };
      // Freeze the previous exchange rate on all completed or past-month projects that don't have a locked rate yet,
      // ensuring historical months' BRL values NEVER change when the dollar fluctuates!
      const frozenProjects = (prev.projects || []).map((p) => {
        if (p.usdToBrlRate && p.usdToBrlRate > 0) return p;
        const pYm = getProjectMonthKey(p);
        if (p.status === 'completed' || pYm < currentYm) {
          const historicalRate =
            existingMonthly[pYm] && existingMonthly[pYm] > 0
              ? existingMonthly[pYm]
              : prevRate;
          if (!nextMonthly[pYm]) {
            nextMonthly[pYm] = historicalRate;
          }
          return {
            ...p,
            usdToBrlRate: historicalRate,
          };
        }
        return p;
      });
      return {
        ...prev,
        projects: frozenProjects,
        themeColors: {
          ...(prev.themeColors || DEFAULT_THEME_COLORS),
          usdToBrlRate: rate,
          monthlyUsdToBrlRates: nextMonthly,
        },
      };
    });
  };

  const handleDeleteCard = (cardId: string) => {
    updateState((prev) => {
      const targetCard = prev.cards.find((c) => c.id === cardId);
      const groupId = targetCard?.recurrence?.groupId;
      const cardsToRemove = groupId
        ? prev.cards.filter((c) => c.recurrence?.groupId === groupId)
        : targetCard
          ? [targetCard]
          : [];

      // Preserve any tracked stopwatch seconds on linked projects before deleting card(s)
      let updatedProjects = prev.projects || [];
      cardsToRemove.forEach((rem) => {
        const secs = getLiveElapsedSeconds(rem, Date.now());
        if (rem.projectId && secs > 0) {
          updatedProjects = updatedProjects.map((p) =>
            p.id === rem.projectId
              ? { ...p, manualSeconds: (p.manualSeconds || 0) + secs }
              : p
          );
        }
      });

      if (groupId) {
        notifyTutorialAction(12);
        return {
          ...prev,
          projects: updatedProjects,
          cards: prev.cards.filter((c) => c.recurrence?.groupId !== groupId),
        };
      }
      if (activeTab === 'history') {
        notifyTutorialAction(15);
      }
      return {
        ...prev,
        projects: updatedProjects,
        cards: prev.cards.filter((c) => c.id !== cardId),
      };
    });
    setSelectedCardId(null);
  };

  const handleCancelAddCardInline = () => {
    setAddingToListId(null);
    setNewCardTitle('');
    setNewCardTag('');
    setNewCardStart('09:00');
    setNewCardEnd('10:00');
    setNewCardLabels(['lbl-blue']);
    setNewCardTagColor('#a855f7');
    setShowInlineAddTagColor(false);
    setShowInlineAddLabel(false);
    setNewCardRecurrence(DEFAULT_RECURRENCE_CONFIG);
  };

  const handleOpenAddInline = (listId: string, listTitle: string) => {
    setAddingToListId(listId);
    setNewCardTitle('');
    setNewCardTag('');
    setNewCardStart('09:00');
    setNewCardEnd('10:00');
    setNewCardLabels(['lbl-blue']);
    setNewCardTagColor('#a855f7');
    setShowInlineAddTagColor(false);
    setShowInlineAddLabel(false);
    setNewCardRecurrence(DEFAULT_RECURRENCE_CONFIG);
    if (isYesterdayListTitle(listTitle)) {
      setNewCardDate(getYesterdayIsoDate());
    } else if (isTodayListTitle(listTitle)) {
      setNewCardDate(getTodayIsoDate());
    } else if (isTomorrowListTitle(listTitle)) {
      setNewCardDate(getTomorrowIsoDate());
    } else {
      setNewCardDate(getDayAfterTomorrowIsoDate());
    }
  };

  const handleAddCardInline = (e: React.FormEvent, defaultListId: string) => {
    e.preventDefault();
    if (!newCardTitle.trim()) return;

    const defaultList = boardLists.find((l) => l.id === defaultListId);
    const isCustomList = Boolean(
      defaultList && !isStandardDateSyncedList(defaultList.title)
    );

    const newCards = buildRecurringTaskCards({
      title: newCardTitle.trim(),
      boardId: activeBoard.id,
      defaultListId,
      isCustomList,
      boardLists,
      baseScheduledDate: newCardDate || getTodayIsoDate(),
      startTime: newCardStart || undefined,
      endTime: newCardEnd || undefined,
      label: newCardLabels,
      categoryTag: newCardTag.trim() || undefined,
      tagColor: newCardTagColor || undefined,
      assignee: currentUserProfile?.username || activeBoard.owner || 'Eu',
      baseOrder: activeBoardCards.length,
      recurrence: newCardRecurrence,
    });

    updateState((prev) => ({
      ...prev,
      cards: [...prev.cards, ...newCards],
    }));

    handleCancelAddCardInline();

    if (newCardRecurrence.enabled) {
      notifyTutorialAction(9);
    } else {
      notifyTutorialAction(2);
    }
  };

  const handleAddCardFromCalendar = (
    title: string,
    scheduledDate: string,
    startTime: string,
    endTime: string,
    labels: string[],
    categoryTag: string,
    tagColor?: string,
    recurrence?: RecurrenceConfig
  ) => {
    const syncedListId = resolveSyncedListIdForDate(scheduledDate, boardLists);
    if (!syncedListId) return;

    const newCards = buildRecurringTaskCards({
      title,
      boardId: activeBoard.id,
      defaultListId: syncedListId,
      isCustomList: false,
      boardLists,
      baseScheduledDate: scheduledDate,
      startTime,
      endTime,
      label: labels,
      categoryTag: categoryTag.trim() || undefined,
      tagColor: tagColor || undefined,
      assignee: currentUserProfile?.username || activeBoard.owner || 'Eu',
      baseOrder: activeBoardCards.length,
      recurrence,
    });

    updateState((prev) => ({
      ...prev,
      cards: [...newCards, ...prev.cards],
    }));
  };

  const handleAddTagColor = (hex: string, name?: string) => {
    const newColor: TagColorItem = {
      id: `tc-${Date.now()}`,
      name: name || 'Personalizada',
      hex,
    };
    updateState((prev) => ({
      ...prev,
      tagColors: [newColor, ...(prev.tagColors || DEFAULT_TAG_COLORS)],
    }));
  };

  const handleDeleteTagColor = (colorId: string) => {
    const target = (state.tagColors || DEFAULT_TAG_COLORS).find((c) => c.id === colorId);
    updateState((prev) => ({
      ...prev,
      tagColors: (prev.tagColors || DEFAULT_TAG_COLORS).filter(
        (c) => c.id !== colorId
      ),
    }));
    if (target && newCardTagColor === target.hex) {
      const remaining = (state.tagColors || DEFAULT_TAG_COLORS).filter((c) => c.id !== colorId);
      setNewCardTagColor(remaining[0]?.hex || '#a855f7');
    }
  };

  const handleResetTagColors = () => {
    updateState((prev) => ({
      ...prev,
      tagColors: DEFAULT_TAG_COLORS,
    }));
    setNewCardTagColor(DEFAULT_TAG_COLORS[0]?.hex || '#a855f7');
  };

  const handleCreateLabel = (name: string, color: string) => {
    const newLbl: CustomLabel = {
      id: `lbl-${Date.now()}`,
      name,
      color,
    };
    updateState((prev) => ({
      ...prev,
      customLabels: [...(prev.customLabels || DEFAULT_CUSTOM_LABELS), newLbl],
    }));
  };

  const handleDeleteLabel = (labelId: string) => {
    setNewCardLabels((prev) => prev.filter((id) => id !== labelId));
    updateState((prev) => ({
      ...prev,
      customLabels: (prev.customLabels || DEFAULT_CUSTOM_LABELS).filter(
        (l) => l.id !== labelId
      ),
      cards: prev.cards.map((c) => ({
        ...c,
        labels: c.labels.filter((lbl) => lbl !== labelId),
      })),
    }));
  };

  const handleResetCustomLabels = () => {
    updateState((prev) => ({
      ...prev,
      customLabels: DEFAULT_CUSTOM_LABELS,
    }));
  };

  const handleAddDayToTask = (cardId: string) => {
    const target = state.cards.find((c) => c.id === cardId);
    if (!target) return;

    const bLists = state.lists.filter((l) => l.boardId === target.boardId);
    const existingGroupId = target.recurrence?.groupId;

    let nextDate: string;
    let groupId: string;
    let updatedCards = [...state.cards];

    if (existingGroupId) {
      groupId = existingGroupId;
      const groupCards = updatedCards.filter(
        (c) => c.recurrence?.groupId === groupId
      );
      const maxDate = groupCards.reduce((acc, c) => {
        const d = c.scheduledDate || getTodayIsoDate();
        return d > acc ? d : acc;
      }, '0000-00-00');
      nextDate = addDaysToIsoDate(
        maxDate === '0000-00-00'
          ? target.scheduledDate || getTodayIsoDate()
          : maxDate,
        1
      );
      const newDaysCount = groupCards.length + 1;
      updatedCards = updatedCards.map((c) =>
        c.recurrence?.groupId === groupId && c.recurrence.mode === 'days_count'
          ? {
              ...c,
              recurrence: {
                ...c.recurrence,
                daysCount: newDaysCount,
              },
            }
          : c
      );
    } else {
      groupId = `group-${Date.now()}`;
      nextDate = addDaysToIsoDate(target.scheduledDate || getTodayIsoDate(), 1);
      updatedCards = updatedCards.map((c) =>
        c.id === target.id
          ? {
              ...c,
              recurrence: {
                mode: 'days_count',
                daysCount: 2,
                groupId,
              },
            }
          : c
      );
    }

    const targetListId =
      resolveSyncedListIdForDate(nextDate, bLists) || target.listId;

    const newCard: TaskCard = {
      id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      boardId: target.boardId,
      listId: targetListId,
      title: target.title,
      description: target.description,
      status: 'todo',
      startTime: target.startTime,
      endTime: target.endTime,
      scheduledDate: nextDate,
      elapsedSeconds: 0,
      labels: [...target.labels],
      categoryTag: target.categoryTag,
      tagColor: target.tagColor,
      checklist: target.checklist.map((item) => ({
        ...item,
        completed: false,
      })),
      assignee: target.assignee,
      createdAt: new Date().toISOString(),
      recurrence: {
        mode: target.recurrence?.mode || 'days_count',
        daysCount: target.recurrence?.daysCount
          ? target.recurrence.daysCount + 1
          : 2,
        weekdays: target.recurrence?.weekdays
          ? [...target.recurrence.weekdays]
          : undefined,
        specificDays: target.recurrence?.specificDays
          ? [...target.recurrence.specificDays]
          : undefined,
        groupId,
      },
      order: updatedCards.length,
    };

    updatedCards.push(newCard);

    updateState((prev) => ({
      ...prev,
      cards: updatedCards,
    }));
  };

  const handleUpdateRecurrenceGroup = (
    cardId: string,
    payload: {
      mode: 'weekdays' | 'specific_days' | 'days_count';
      weekdays?: number[];
      specificDays?: number[];
      daysCount?: number;
    }
  ) => {
    updateState((prev) => {
      const targetCard = prev.cards.find((c) => c.id === cardId);
      if (!targetCard) return prev;

      const boardLists = prev.lists.filter((l) => l.boardId === targetCard.boardId);
      const groupId = targetCard.recurrence?.groupId || `group-${Date.now()}`;
      const baseDate = targetCard.scheduledDate || getTodayIsoDate();
      const [y, m, d] = baseDate.split('-').map(Number);
      const baseYear = y || new Date().getFullYear();
      const baseMonth = m || new Date().getMonth() + 1;
      const baseDay = d || 1;
      const totalDaysInMonth = new Date(baseYear, baseMonth, 0).getDate();

      let nextCards = [...prev.cards];

      if (payload.mode === 'weekdays') {
        const selectedWeekdays =
          payload.weekdays && payload.weekdays.length > 0
            ? [...payload.weekdays].sort((a, b) => a - b)
            : [getWeekdayFromIsoDate(baseDate)];

        // Remove only cards of this groupId that are >= baseDate (dali para frente)
        nextCards = nextCards.filter(
          (c) =>
            c.recurrence?.groupId !== groupId ||
            (c.scheduledDate && c.scheduledDate < baseDate)
        );

        // Generate matching weekdays from baseDay to totalDaysInMonth
        const newGroupCards: TaskCard[] = [];
        let usedTargetId = false;

        for (let dayNum = baseDay; dayNum <= totalDaysInMonth; dayNum++) {
          const dateIso = `${baseYear}-${String(baseMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
          const wDay = getWeekdayFromIsoDate(dateIso);
          if (selectedWeekdays.includes(wDay)) {
            const isOriginalDate = dateIso === baseDate;
            const cardIdToUse =
              isOriginalDate || (!usedTargetId && dayNum >= baseDay)
                ? targetCard.id
                : `card-${Date.now()}-w${dayNum}-${Math.random().toString(36).slice(2, 5)}`;
            if (cardIdToUse === targetCard.id) {
              usedTargetId = true;
            }
            const listId = resolveSyncedListIdForDate(dateIso, boardLists) || targetCard.listId;

            newGroupCards.push({
              ...targetCard,
              id: cardIdToUse,
              scheduledDate: dateIso,
              listId,
              status: isOriginalDate ? targetCard.status : 'todo',
              recurrence: {
                mode: 'weekdays',
                weekdays: selectedWeekdays,
                groupId,
              },
            });
          }
        }

        if (newGroupCards.length === 0) {
          newGroupCards.push({
            ...targetCard,
            recurrence: {
              mode: 'weekdays',
              weekdays: selectedWeekdays,
              groupId,
            },
          });
        }

        nextCards.push(...newGroupCards);
      } else if (payload.mode === 'specific_days') {
        const sortedDays = (
          payload.specificDays && payload.specificDays.length > 0
            ? payload.specificDays
            : [baseDay]
        )
          .filter((dayNum) => dayNum >= 1 && dayNum <= totalDaysInMonth)
          .sort((a, b) => a - b);

        const totalParts = sortedDays.length;

        const existingGroupCards = nextCards.filter(
          (c) => c.recurrence?.groupId === groupId
        );

        nextCards = nextCards.filter((c) => c.recurrence?.groupId !== groupId);

        const newGroupCards: TaskCard[] = [];
        sortedDays.forEach((dayNum, idx) => {
          const partIndex = idx + 1;
          const dateIso = `${baseYear}-${String(baseMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
          const existing = existingGroupCards.find((c) => c.scheduledDate === dateIso);
          const listId = resolveSyncedListIdForDate(dateIso, boardLists) || targetCard.listId;

          if (existing) {
            newGroupCards.push({
              ...existing,
              recurrence: {
                mode: 'specific_days',
                specificDays: sortedDays,
                daysCount: totalParts,
                dayIndex: partIndex,
                groupId,
              },
            });
          } else {
            const cardIdToUse =
              idx === 0
                ? targetCard.id
                : `card-${Date.now()}-spec${dayNum}-${Math.random().toString(36).slice(2, 5)}`;
            newGroupCards.push({
              ...targetCard,
              id: cardIdToUse,
              scheduledDate: dateIso,
              listId,
              status: 'todo',
              recurrence: {
                mode: 'specific_days',
                specificDays: sortedDays,
                daysCount: totalParts,
                dayIndex: partIndex,
                groupId,
              },
            });
          }
        });

        nextCards.push(...newGroupCards);
      } else if (payload.mode === 'days_count') {
        const count = Math.max(1, payload.daysCount || 2);
        const existingGroupCards = nextCards
          .filter((c) => c.recurrence?.groupId === groupId)
          .sort((a, b) => (a.scheduledDate || '').localeCompare(b.scheduledDate || ''));

        const startDate =
          existingGroupCards.length > 0 && existingGroupCards[0].scheduledDate
            ? existingGroupCards[0].scheduledDate
            : baseDate;

        nextCards = nextCards.filter((c) => c.recurrence?.groupId !== groupId);

        const newGroupCards: TaskCard[] = [];
        for (let i = 0; i < count; i++) {
          const partIndex = i + 1;
          const dateIso = addDaysToIsoDate(startDate, i);
          const existing = existingGroupCards.find((c) => c.scheduledDate === dateIso);
          const listId = resolveSyncedListIdForDate(dateIso, boardLists) || targetCard.listId;

          if (existing) {
            newGroupCards.push({
              ...existing,
              scheduledDate: dateIso,
              listId,
              recurrence: {
                mode: 'days_count',
                daysCount: count,
                dayIndex: partIndex,
                groupId,
              },
            });
          } else {
            const cardIdToUse =
              i === 0
                ? targetCard.id
                : `card-${Date.now()}-day${i}-${Math.random().toString(36).slice(2, 5)}`;
            newGroupCards.push({
              ...targetCard,
              id: cardIdToUse,
              scheduledDate: dateIso,
              listId,
              status: 'todo',
              recurrence: {
                mode: 'days_count',
                daysCount: count,
                dayIndex: partIndex,
                groupId,
              },
            });
          }
        }

        nextCards.push(...newGroupCards);
      }

      return {
        ...prev,
        cards: nextCards,
      };
    });
  };

  const handleDeleteRecurringGroup = (groupId: string) => {
    updateState((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.recurrence?.groupId !== groupId),
    }));
    setSelectedCardId(null);
  };

  const handleMoveCardToDate = (cardId: string, targetIsoDate: string) => {
    updateState((prev) => ({
      ...prev,
      cards: shiftTaskAndGroupToDate(
        prev.cards,
        prev.lists,
        cardId,
        targetIsoDate
      ),
    }));
  };

  const handleAddList = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListTitle.trim()) return;
    const newList = {
      id: 'list-' + Date.now(),
      boardId: activeBoard.id,
      title: newListTitle.trim(),
      order: boardLists.length,
    };
    updateState((prev) => ({
      ...prev,
      lists: [...prev.lists, newList],
    }));
    setNewListTitle('');
    setIsAddingList(false);
  };

  const handleDeleteList = (listId: string) => {
    if (boardLists.length <= 1) return;
    updateState((prev) => ({
      ...prev,
      lists: prev.lists.filter((l) => l.id !== listId),
      cards: prev.cards.filter((c) => c.listId !== listId),
    }));
  };

  const handleSaveListTitle = (listId: string) => {
    if (editingListTitle.trim()) {
      updateState((prev) => ({
        ...prev,
        lists: prev.lists.map((l) =>
          l.id === listId ? { ...l, title: editingListTitle.trim() } : l
        ),
      }));
    }
    setEditingListId(null);
  };

  // Drag & Drop handlers (Cards, Lists and Projects)
  const handleCardDragStart = (e: React.DragEvent, cardId: string) => {
    setDraggedCardId(cardId);
    setDraggedProjectId(null);
    setDraggedListId(null);
    e.dataTransfer.setData('text/plain', `card:${cardId}`);
  };

  const handleProjectDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    projectId: string
  ) => {
    setDraggedProjectId(projectId);
    setDraggedCardId(null);
    setDraggedListId(null);
    e.dataTransfer.setData('text/plain', `project:${projectId}`);
  };

  const handleListDragStart = (e: React.DragEvent, listId: string) => {
    if (draggedCardId || draggedProjectId) return;
    setDraggedListId(listId);
    e.dataTransfer.setData('text/plain', `list:${listId}`);
  };

  const handleClearDragState = () => {
    if (boardHoverTimerRef.current) {
      clearTimeout(boardHoverTimerRef.current);
      boardHoverTimerRef.current = null;
    }
    setHoverSwitchingBoardId(null);
    setDraggedCardId(null);
    setDraggedProjectId(null);
    setDraggedListId(null);
    setDragOverListId(null);
    setDragOverBoardId(null);
    setDragOverBottomAction(null);
  };

  useEffect(() => {
    const handleGlobalDragEnd = () => {
      handleClearDragState();
    };
    window.addEventListener('dragend', handleGlobalDragEnd);
    window.addEventListener('drop', handleGlobalDragEnd);
    return () => {
      window.removeEventListener('dragend', handleGlobalDragEnd);
      window.removeEventListener('drop', handleGlobalDragEnd);
    };
  }, []);

  const handleDropCompleteCard = (e: React.DragEvent) => {
    e.preventDefault();
    const rawData = e.dataTransfer.getData('text/plain') || '';
    const activeProjectId =
      draggedProjectId ||
      (rawData.startsWith('project:') ? rawData.replace('project:', '') : '');
    const activeCardId =
      draggedCardId ||
      (rawData.startsWith('card:') ? rawData.replace('card:', '') : '');
    handleClearDragState();
    if (activeProjectId) {
      handleCompleteProject(activeProjectId);
      return;
    }
    if (!activeCardId) return;
    handleCompleteCard(null, activeCardId);
  };

  const handleDropDeleteCard = (e: React.DragEvent) => {
    e.preventDefault();
    const rawData = e.dataTransfer.getData('text/plain') || '';
    const activeProjectId =
      draggedProjectId ||
      (rawData.startsWith('project:') ? rawData.replace('project:', '') : '');
    const activeCardId =
      draggedCardId ||
      (rawData.startsWith('card:') ? rawData.replace('card:', '') : '');
    handleClearDragState();
    if (activeProjectId) {
      handleDeleteProject(activeProjectId);
      return;
    }
    if (!activeCardId) return;
    handleDeleteCard(activeCardId);
  };

  const handleDragOverList = (e: React.DragEvent, listId: string) => {
    e.preventDefault();
    if (dragOverListId !== listId) {
      setDragOverListId(listId);
    }
  };

  const handleDropOnList = (e: React.DragEvent, targetListId: string) => {
    e.preventDefault();
    const rawData = e.dataTransfer.getData('text/plain') || '';
    const activeCardId =
      draggedCardId ||
      (rawData.startsWith('card:') ? rawData.replace('card:', '') : '');
    const activeListId =
      draggedListId ||
      (rawData.startsWith('list:') ? rawData.replace('list:', '') : '');

    handleClearDragState();

    // Reordering a list within the same board
    if (activeListId) {
      if (activeListId === targetListId) return;
      updateState((prev) => {
        const currentLists = prev.lists
          .filter((l) => l.boardId === activeBoard.id)
          .sort((a, b) => a.order - b.order);
        const fromIdx = currentLists.findIndex((l) => l.id === activeListId);
        const toIdx = currentLists.findIndex((l) => l.id === targetListId);
        if (fromIdx === -1 || toIdx === -1) return prev;

        const reordered = [...currentLists];
        const [moved] = reordered.splice(fromIdx, 1);
        reordered.splice(toIdx, 0, moved);

        const orderMap = new Map(reordered.map((l, idx) => [l.id, idx]));
        return {
          ...prev,
          lists: prev.lists.map((l) =>
            orderMap.has(l.id) ? { ...l, order: orderMap.get(l.id)! } : l
          ),
        };
      });
      return;
    }

    if (!activeCardId) return;

    const targetList = state.lists.find((l) => l.id === targetListId);
    const targetTitle = targetList?.title || '';

    updateState((prev) => {
      const draggedCard = prev.cards.find((c) => c.id === activeCardId);
      if (!draggedCard) return prev;

      const targetCards = prev.cards.filter(
        (c) => c.listId === targetListId && c.status !== 'completed'
      );

      let nextDate = draggedCard.scheduledDate || getTodayIsoDate();
      if (isYesterdayListTitle(targetTitle)) {
        nextDate = getYesterdayIsoDate();
      } else if (isTodayListTitle(targetTitle)) {
        nextDate = getTodayIsoDate();
      } else if (isTomorrowListTitle(targetTitle)) {
        nextDate = getTomorrowIsoDate();
        notifyTutorialAction(6);
      } else if (isWeekListTitle(targetTitle)) {
        if (nextDate <= getTomorrowIsoDate()) {
          nextDate = getDayAfterTomorrowIsoDate();
        }
      } else if (isFutureListTitle(targetTitle)) {
        const endOfWeek = getEndOfWeekIsoDate();
        if (nextDate <= endOfWeek) {
          nextDate = addDaysToIsoDate(endOfWeek, 1);
        }
      }

      // Shift the card AND all subsequent uncompleted days of its multi-day block together!
      const shiftedCards = shiftTaskAndGroupToDate(
        prev.cards,
        prev.lists,
        activeCardId,
        nextDate,
        targetListId
      );

      return {
        ...prev,
        cards: shiftedCards.map((c) =>
          c.id === activeCardId
            ? {
                ...c,
                boardId: targetList ? targetList.boardId : c.boardId,
                order: targetCards.length,
              }
            : c
        ),
      };
    });
  };

  /**
   * Transfers a dragged Card OR an entire dragged List to another Board
   * with a portal animation and a slotting-in arrival animation on the target board.
   */
  const handleDropOnBoard = (e: React.DragEvent, targetBoardId: string) => {
    e.preventDefault();
    const rawData = e.dataTransfer.getData('text/plain') || '';
    const activeCardId =
      draggedCardId ||
      (rawData.startsWith('card:') ? rawData.replace('card:', '') : '');
    const activeListId =
      draggedListId ||
      (rawData.startsWith('list:') ? rawData.replace('list:', '') : '');

    handleClearDragState();

    if (targetBoardId === activeBoard.id) return;
    const targetBoard = state.boards.find((b) => b.id === targetBoardId);
    if (!targetBoard) return;

    // 1. Transferring a single Card to the other Board
    if (activeCardId) {
      const card = state.cards.find((c) => c.id === activeCardId);
      if (!card) return;
      const sourceList = state.lists.find((l) => l.id === card.listId);

      setTransferAnim({
        itemTitle: card.title,
        itemType: 'card',
        targetBoardName: targetBoard.name,
        targetOwner: targetBoard.owner,
      });

      setTimeout(() => {
        updateState((prev) => {
          const targetBoardLists = prev.lists
            .filter((l) => l.boardId === targetBoard.id)
            .sort((a, b) => a.order - b.order);

          const matchingByName = targetBoardLists.find(
            (l) =>
              l.title.trim().toLowerCase() ===
              (sourceList?.title || '').trim().toLowerCase()
          );

          const destListId =
            matchingByName?.id ||
            resolveSyncedListIdForDate(
              card.scheduledDate || getTodayIsoDate(),
              targetBoardLists
            ) ||
            targetBoardLists[0]?.id;

          return {
            ...prev,
            activeBoardId: targetBoard.id,
            cards: prev.cards.map((c) =>
              c.id === card.id
                ? {
                    ...c,
                    boardId: targetBoard.id,
                    listId: destListId || c.listId,
                  }
                : c
            ),
          };
        });

        setRecentlyTransferredIds([card.id]);
        setTimeout(() => setTransferAnim(null), 220);
        setTimeout(() => setRecentlyTransferredIds([]), 1500);
      }, 420);
      return;
    }

    // 2. Transferring an entire List (Column) to the other Board
    if (activeListId) {
      const sourceList = state.lists.find((l) => l.id === activeListId);
      if (!sourceList) return;

      setTransferAnim({
        itemTitle: `Lista "${sourceList.title}"`,
        itemType: 'list',
        targetBoardName: targetBoard.name,
        targetOwner: targetBoard.owner,
      });

      setTimeout(() => {
        let transferredHighlightIds: string[] = [];

        updateState((prev) => {
          const targetBoardLists = prev.lists
            .filter((l) => l.boardId === targetBoard.id)
            .sort((a, b) => a.order - b.order);
          const sourceBoardLists = prev.lists.filter(
            (l) => l.boardId === sourceList.boardId
          );

          const matchingTargetList = targetBoardLists.find(
            (l) =>
              l.title.trim().toLowerCase() ===
              sourceList.title.trim().toLowerCase()
          );

          const isDefaultListName = isStandardDateSyncedList(sourceList.title);

          const listActiveCards = prev.cards.filter(
            (c) => c.listId === sourceList.id && c.status !== 'completed'
          );
          const cardIds = listActiveCards.map((c) => c.id);

          // If target board already has a standard column with the same name (e.g. Today -> Today),
          // transfer all cards into that matching column so we don't duplicate "Today"
          if (matchingTargetList && isDefaultListName) {
            transferredHighlightIds = [matchingTargetList.id, ...cardIds];
            return {
              ...prev,
              activeBoardId: targetBoard.id,
              cards: prev.cards.map((c) =>
                cardIds.includes(c.id)
                  ? {
                      ...c,
                      boardId: targetBoard.id,
                      listId: matchingTargetList.id,
                    }
                  : c
              ),
            };
          }

          // Otherwise, move the entire column itself to the target board
          transferredHighlightIds = [sourceList.id, ...cardIds];
          const updatedLists = prev.lists.map((l) =>
            l.id === sourceList.id
              ? {
                  ...l,
                  boardId: targetBoard.id,
                  order: targetBoardLists.length,
                }
              : l
          );

          // Ensure source board keeps at least 1 default column if moving its last column
          if (sourceBoardLists.length <= 1) {
            updatedLists.push({
              id: 'list-' + Date.now(),
              boardId: sourceList.boardId,
              title: 'Today',
              order: 0,
            });
          }

          return {
            ...prev,
            activeBoardId: targetBoard.id,
            lists: updatedLists,
            cards: prev.cards.map((c) =>
              c.listId === sourceList.id && c.status !== 'completed'
                ? {
                    ...c,
                    boardId: targetBoard.id,
                  }
                : c
            ),
          };
        });

        setRecentlyTransferredIds(transferredHighlightIds);
        setTimeout(() => setTransferAnim(null), 220);
        setTimeout(() => setRecentlyTransferredIds([]), 1500);
      }, 420);
    }
  };

  const runningCards = useMemo(
    () =>
      state.cards.filter(
        (c) => c.boardId === activeBoard.id && c.status === 'in_progress'
      ),
    [state.cards, activeBoard.id]
  );

  /**
   * Groups sorted cards of a column into contiguous period segments
   * ('morning' = Blue, 'afternoon' = Yellowish, 'night' = Dark Blue)
   * so the list background changes color edge-to-edge according to the hours of the day.
   */
  const groupCardsByPeriodSegments = (sortedCards: TaskCard[]) => {
    const segments: { period: DayPeriodKey; items: TaskCard[] }[] = [];
    sortedCards.forEach((card) => {
      const p = getDayPeriodKey(card.startTime);
      const last = segments[segments.length - 1];
      if (last && last.period === p) {
        last.items.push(card);
      } else {
        segments.push({ period: p, items: [card] });
      }
    });
    return segments;
  };

  const isDraggingAnything = Boolean(draggedCardId || draggedListId);
  const isDidiUser = Boolean(currentUserProfile?.username?.toLowerCase().includes('didi'));
  const appBrandName = isDidiUser ? 'SHADOWJOKER' : (window.neonDesktop?.brandName || 'NEON');
  const appVersion = window.neonDesktop?.version || '1.5.10';

  if (isCheckingAuth || isSyncingUserData) {
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center bg-[#07050d] text-white select-none">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-fuchsia-500 via-purple-600 to-cyan-400 p-[2px] shadow-2xl shadow-cyan-500/30 animate-pulse mb-4">
          <div className="w-full h-full bg-[#090612] rounded-[14px] flex items-center justify-center">
            <Zap className="w-6 h-6 text-cyan-300 fill-cyan-300/40" />
          </div>
        </div>
        <h1 className="text-xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-fuchsia-400 via-purple-300 to-cyan-300 tracking-wider">
          {isSyncingUserData ? 'Carregando seu Workspace...' : appBrandName}
        </h1>
        <span className="text-xs text-slate-400 mt-2 font-mono">
          {isSyncingUserData
            ? 'Isolando dados e sincronizando seu board privado...'
            : 'Carregando ambiente seguro...'}
        </span>
      </div>
    );
  }

  if (!currentUserProfile) {
    return (
      <div className="neon-app-shell relative w-screen h-screen flex flex-col items-center justify-center bg-[#07050d] text-slate-100 overflow-hidden select-none">
        <NeonParticles
          enabled={true}
          primaryColor={state.themeColors?.primaryColor}
          secondaryColor={state.themeColors?.secondaryColor}
        />
        <AuthModal
          isOpen={true}
          isMandatory={true}
          onClose={() => {}}
          onAuthSuccess={async (profile, isNewSignup) => {
            setIsSyncingUserData(true);
            // 1. Instantly wipe memory of any previous board so no old card flashes for even 1ms
            const cleanTemplate = profile.username.toLowerCase().includes('didi')
              ? getDidiStarterBoardState(profile.username)
              : createNewUserBoardState(profile.username);
            setState((prev) => ({
              ...prev,
              boards: cleanTemplate.boards || [cleanTemplate.board],
              lists: cleanTemplate.lists,
              cards: cleanTemplate.cards,
              customLabels: cleanTemplate.customLabels || prev.customLabels,
              tagColors: cleanTemplate.tagColors || prev.tagColors,
              activeBoardId: cleanTemplate.board.id,
            }));
            try {
              if (isNewSignup) {
                localStorage.removeItem('neon_tutorial_completed_v1');
                setIsTutorialCompleted(false);
                setIsTutorialOpen(true);
                setTutorialStepIndex(0);
              }
              // 2. Fetch or create cloud board from user_boards in Supabase
              await loadFriendsAndSyncBoards(profile, isNewSignup);
              setCurrentUserProfile(profile);
            } finally {
              setIsSyncingUserData(false);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="neon-app-shell relative w-screen h-screen flex flex-col bg-[#07050d] text-slate-100 overflow-hidden select-none">
      {/* Floating Theme-Colored Particles (Neon FX toggle) */}
      <NeonParticles
        enabled={particlesEnabled}
        primaryColor={state.themeColors?.primaryColor}
        secondaryColor={state.themeColors?.secondaryColor}
      />

      {/* TOP HEADER / DRAGGABLE TITLEBAR */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 bg-[#090612]/95 border-b border-purple-500/25 backdrop-blur-xl app-drag-region pr-36">
        {/* Left: Brand (NEON on Elbioh's PC / SHADOWJOKER on Brother's PC) + Board Switcher Tabs */}
        <div className="flex items-center gap-5 app-no-drag">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-fuchsia-500 via-purple-600 to-cyan-400 p-[1.5px] shadow-lg shadow-fuchsia-500/25">
              <div className="w-full h-full bg-[#090612] rounded-[10px] flex items-center justify-center">
                <Zap className="w-4 h-4 text-cyan-300 fill-cyan-300/30" />
              </div>
            </div>
            <span className="text-lg font-extrabold font-display tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-fuchsia-400 via-purple-300 to-cyan-300">
              {appBrandName}
            </span>
          </div>

          {/* Board Selector: Elbioh's Board, Didi's Board, and custom boards (Drag & Drop a Card or List here!) */}
          <div className="flex items-center gap-1.5 bg-[#120b24] p-1 rounded-xl border border-purple-500/30">
            {state.boards.map((b) => {
              const isSelected = b.id === activeBoard.id;
              const isDropTarget =
                isDraggingAnything &&
                b.id !== activeBoard.id &&
                dragOverBoardId === b.id;
              const isCustomBoard = b.id !== 'elbioh-board' && b.id !== 'didi-board';

              return (
                <div key={b.id} className="relative group/board flex items-center">
                  <button
                    type="button"
                    onClick={() => handleSelectBoard(b.id)}
                    onDragOver={(e) => {
                      if (b.id !== activeBoard.id) {
                        e.preventDefault();
                        if (dragOverBoardId !== b.id) {
                          setDragOverBoardId(b.id);
                        }
                        if (hoverSwitchingBoardId !== b.id) {
                          if (boardHoverTimerRef.current) {
                            clearTimeout(boardHoverTimerRef.current);
                          }
                          setHoverSwitchingBoardId(b.id);
                          boardHoverTimerRef.current = setTimeout(() => {
                            handleSelectBoard(b.id);
                            setHoverSwitchingBoardId(null);
                            setDragOverBoardId(null);
                          }, 500);
                        }
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverBoardId === b.id) setDragOverBoardId(null);
                      if (hoverSwitchingBoardId === b.id) {
                        if (boardHoverTimerRef.current) {
                          clearTimeout(boardHoverTimerRef.current);
                          boardHoverTimerRef.current = null;
                        }
                        setHoverSwitchingBoardId(null);
                      }
                    }}
                    onDrop={(e) => {
                      if (boardHoverTimerRef.current) {
                        clearTimeout(boardHoverTimerRef.current);
                        boardHoverTimerRef.current = null;
                      }
                      setHoverSwitchingBoardId(null);
                      handleDropOnBoard(e, b.id);
                    }}
                    className={`apple-bounce flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      hoverSwitchingBoardId === b.id
                        ? 'bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-purple-600 text-white ring-2 ring-cyan-300 scale-105 shadow-xl shadow-cyan-400/60 animate-pulse'
                        : isDropTarget
                        ? 'bg-gradient-to-r from-cyan-400 to-fuchsia-500 text-white ring-2 ring-cyan-300 scale-105 shadow-lg shadow-cyan-400/50'
                        : isSelected
                        ? b.owner === 'Elbioh'
                          ? 'bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white shadow-md shadow-fuchsia-500/30'
                          : 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white shadow-md shadow-cyan-500/30'
                        : isDraggingAnything
                        ? 'text-cyan-200 bg-cyan-500/15 border border-dashed border-cyan-400/60 animate-pulse'
                        : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full text-[9px] flex items-center justify-center font-extrabold ${
                        b.owner === 'Elbioh'
                          ? 'bg-fuchsia-400/30 text-fuchsia-200'
                          : 'bg-cyan-400/30 text-cyan-200'
                      }`}
                    >
                      {b.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span>{b.name}</span>
                  </button>
                  {isCustomBoard && state.boards.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => handleDeleteBoard(e, b.id)}
                      title="Excluir este Board"
                      className="opacity-0 group-hover/board:opacity-100 -ml-1.5 mr-0.5 p-0.5 rounded-full bg-rose-500/20 text-rose-300 hover:bg-rose-500 hover:text-white transition-all cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Add New Board inline button/form */}
            {isAddingBoard ? (
              <div className="flex items-center gap-1 pl-1 pr-1">
                <input
                  type="text"
                  autoFocus
                  value={newBoardName}
                  onChange={(e) => setNewBoardName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddBoard();
                    if (e.key === 'Escape') {
                      setIsAddingBoard(false);
                      setNewBoardName('');
                    }
                  }}
                  placeholder="Nome do Board..."
                  className="w-28 bg-[#0b0716] border border-cyan-400/60 rounded-lg px-2 py-1 text-xs text-white placeholder-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddBoard}
                  className="px-2 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#090514] text-[10px] font-extrabold cursor-pointer"
                >
                  Criar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingBoard(false);
                    setNewBoardName('');
                  }}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingBoard(true)}
                title="Criar novo Board compartilhado"
                className="flex items-center justify-center w-7 h-7 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-cyan-500/15 border border-transparent hover:border-cyan-500/30 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Center: Search + Active Stopwatch Filter */}
        <div className="flex items-center gap-2.5 flex-1 max-w-md app-no-drag">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Buscar em ${activeBoard.name}...`}
              className="w-full bg-[#130d26]/90 border border-purple-500/30 focus:border-cyan-400 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlyInProgress(!onlyInProgress)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
              onlyInProgress
                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 shadow-md shadow-cyan-500/20'
                : 'bg-[#130d26]/80 border-purple-500/25 text-slate-300 hover:text-white'
            }`}
          >
            <Timer
              className={`w-3.5 h-3.5 text-cyan-400 ${
                runningCards.length > 0 ? 'animate-spin' : ''
              }`}
            />
            <span>Cronometrando ({runningCards.length})</span>
          </button>
        </div>

        {/* Right Controls: Neon FX, Friends, User Auth & Sync */}
        <div className="flex items-center gap-2 app-no-drag">
          <button
            type="button"
            onClick={() => setParticlesEnabled(!particlesEnabled)}
            title="Alternar partículas Neon de fundo"
            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              particlesEnabled
                ? 'bg-purple-500/20 border-purple-400/40 text-purple-200'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            ✨ Neon FX
          </button>

          {/* Permanent Tutorial / Help Button (? icon only, no text; glow only when tutorial is pending) */}
          <button
            type="button"
            onClick={() => {
              setTutorialStepIndex(0);
              setIsTutorialOpen(true);
            }}
            title="Ajuda & Tutorial Interativo (?)"
            className={`p-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center ${
              !isTutorialCompleted
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300 tutorial-glow-btn shadow-lg shadow-cyan-500/25'
                : 'bg-white/5 hover:bg-cyan-500/15 border-white/10 hover:border-cyan-400/40 text-slate-400 hover:text-cyan-300'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          {/* Amigos Button (when logged in) */}
          {currentUserProfile && (
            <button
              type="button"
              onClick={() => setIsFriendsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500/20 to-purple-600/20 hover:from-cyan-500/35 hover:to-purple-600/35 border border-cyan-400/40 text-cyan-200 transition-all cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Amigos</span>
              {pendingFriendCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center animate-pulse">
                  {pendingFriendCount}
                </span>
              )}
            </button>
          )}

          {/* User Profile Pill or Login Button */}
          {currentUserProfile ? (
            <button
              type="button"
              onClick={handleSignOut}
              title={`Conectado como ${currentUserProfile.username} (${currentUserProfile.friendCode}). Clique para Sair.`}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-purple-500/15 hover:bg-rose-500/20 border border-purple-400/30 hover:border-rose-400/40 text-purple-200 hover:text-rose-200 text-xs font-bold transition-all cursor-pointer group/user"
            >
              <div
                className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] text-white font-extrabold shadow-sm"
                style={{ backgroundColor: currentUserProfile.avatarColor || '#a855f7' }}
              >
                {currentUserProfile.username.slice(0, 2).toUpperCase()}
              </div>
              <span className="max-w-[80px] truncate">{currentUserProfile.username}</span>
              <LogOut className="w-3 h-3 opacity-0 group-hover/user:opacity-100 transition-opacity" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-fuchsia-600 to-cyan-500 text-white shadow-md shadow-cyan-500/25 hover:opacity-95 transition-all cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Entrar</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCloudModalOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-purple-600/30 to-cyan-500/30 hover:from-purple-600/45 hover:to-cyan-500/45 border border-cyan-400/40 text-cyan-200 transition-all cursor-pointer"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                syncStatus === 'connected'
                  ? 'bg-emerald-400 shadow-sm shadow-emerald-400'
                  : 'bg-cyan-400'
              }`}
            />
            <Cloud className="w-3.5 h-3.5" />
            <span>Sync</span>
          </button>

          <div className="flex items-center gap-1.5">
            <span
              title={`Versão instalada: v${appVersion}`}
              className="px-2 py-1 rounded-lg bg-[#130d26]/90 border border-purple-500/30 text-[10px] font-mono font-bold text-purple-300/90 tracking-tight"
            >
              v{appVersion}
            </span>
            <button
              type="button"
              onClick={() => setIsThemeModalOpen(true)}
              title="Configurações de Cores & Personalização"
              className="p-1.5 rounded-lg bg-[#130d26]/90 hover:bg-purple-500/25 border border-purple-500/35 hover:border-cyan-400/60 text-purple-200 hover:text-cyan-300 transition-all cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* FULL-WIDTH BOTTOM DROP ZONES WHEN DRAGGING A TASK OR PROJECT: COMPLETE ZONE (LEFT/MAIN) + TRASH ZONE (RIGHT) */}
      {(draggedCardId || draggedProjectId) && (
        <div className="fixed bottom-0 left-0 right-0 z-50 h-24 flex items-stretch select-none animate-bottom-dock-up">
          {/* Green Complete Zone (Occupies the main bottom area) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (dragOverBottomAction !== 'complete') {
                setDragOverBottomAction('complete');
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) {
                return;
              }
              if (dragOverBottomAction === 'complete') {
                setDragOverBottomAction(null);
              }
            }}
            onDrop={handleDropCompleteCard}
            className={`flex-1 flex items-center justify-center gap-3.5 px-8 border-t-2 backdrop-blur-2xl cursor-pointer transition-[box-shadow,background-color,border-color,transform] duration-300 ease-out ${
              dragOverBottomAction === 'complete'
                ? 'bg-gradient-to-t from-emerald-500/95 via-emerald-500/80 to-emerald-400/50 border-emerald-200 text-slate-950 shadow-[0_-18px_55px_rgba(16,185,129,0.85)]'
                : 'bg-gradient-to-t from-emerald-950/95 via-emerald-900/80 to-emerald-800/45 border-emerald-400/70 text-emerald-100 hover:from-emerald-900/95 shadow-none'
            }`}
          >
            <CheckCircle2
              className={`w-7 h-7 flex-shrink-0 transition-transform duration-300 pointer-events-none ${
                dragOverBottomAction === 'complete'
                  ? 'text-slate-950 scale-125'
                  : 'text-emerald-400 animate-pulse'
              }`}
            />
            <div className="pointer-events-none">
              <p
                className={`text-sm font-extrabold uppercase tracking-wider ${
                  dragOverBottomAction === 'complete'
                    ? 'text-slate-950'
                    : 'text-emerald-100'
                }`}
              >
                {draggedProjectId
                  ? 'Solte aqui para Concluir Projeto'
                  : 'Solte aqui para Finalizar Tarefa'}
              </p>
              <p
                className={`text-xs ${
                  dragOverBottomAction === 'complete'
                    ? 'text-slate-900 font-bold'
                    : 'text-emerald-300/85'
                }`}
              >
                {draggedProjectId
                  ? 'Concluir projeto com confete e contabilizar ganhos e horas no fim do mês'
                  : 'Concluir com confete e salvar tempo cronometrado no Dale'}
              </p>
            </div>
          </div>

          {/* Red Trash Delete Zone (Occupies the bottom-right area) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (dragOverBottomAction !== 'delete') {
                setDragOverBottomAction('delete');
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) {
                return;
              }
              if (dragOverBottomAction === 'delete') {
                setDragOverBottomAction(null);
              }
            }}
            onDrop={handleDropDeleteCard}
            className={`w-72 sm:w-80 flex-shrink-0 flex items-center justify-center gap-3 px-6 border-t-2 border-l-2 backdrop-blur-2xl cursor-pointer transition-[box-shadow,background-color,border-color,transform] duration-300 ease-out ${
              dragOverBottomAction === 'delete'
                ? 'bg-gradient-to-t from-rose-500/95 via-rose-500/80 to-rose-400/50 border-rose-200 text-white shadow-[0_-18px_55px_rgba(244,63,94,0.85)]'
                : 'bg-gradient-to-t from-rose-950/95 via-rose-900/80 to-rose-800/45 border-rose-500/70 text-rose-100 hover:from-rose-900/95 shadow-none'
            }`}
          >
            <Trash2
              className={`w-6 h-6 flex-shrink-0 transition-transform duration-300 pointer-events-none ${
                dragOverBottomAction === 'delete'
                  ? 'text-white scale-125'
                  : 'text-rose-400'
              }`}
            />
            <div className="pointer-events-none">
              <p className="text-sm font-extrabold uppercase tracking-wider text-white">
                Lixeira
              </p>
              <p
                className={`text-xs ${
                  dragOverBottomAction === 'delete'
                    ? 'text-rose-100 font-bold'
                    : 'text-rose-300/85'
                }`}
              >
                {draggedProjectId ? 'Excluir projeto' : 'Jogar tarefa fora'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ANIMATED CROSS-BOARD TRANSFER OVERLAY */}
      {transferAnim && (
        <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center bg-black/45 backdrop-blur-sm">
          <div className="animate-fly-portal flex items-center gap-4 px-6 py-4 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-purple-600 to-cyan-500 text-white shadow-2xl shadow-cyan-400/50 border border-white/40">
            <Send className="w-6 h-6 text-cyan-200 animate-bounce" />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-cyan-100">
                Transferindo {transferAnim.itemType === 'list' ? 'Lista' : 'Tarefa'}...
              </p>
              <p className="text-base font-extrabold font-display">
                {transferAnim.itemTitle} ➔ {transferAnim.targetBoardName}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE CONTENT */}
      <main className="relative z-10 flex-1 overflow-hidden">
        <div
          key={activeTab}
          className={`w-full h-full ${
            tabSlideDir === 'right'
              ? 'animate-slide-in-right'
              : 'animate-slide-in-left'
          }`}
        >
          {activeTab === 'projects' && (
            <div
              key={activeBoard.id}
              className="w-full h-full px-6 pt-5 animate-board-switch"
            >
              <ProjectsView
                boardId={activeBoard.id}
                boardName={activeBoard.name}
                projects={state.projects || []}
                clients={state.clients || DEFAULT_CLIENTS}
                cards={state.cards}
                nowMs={nowMs}
                usdToBrlRate={
                  state.themeColors?.usdToBrlRate ||
                  DEFAULT_THEME_COLORS.usdToBrlRate ||
                  5.8
                }
                monthlyUsdToBrlRates={state.themeColors?.monthlyUsdToBrlRates}
                onUpdateUsdToBrlRate={handleUpdateUsdToBrlRate}
                onAddClient={handleAddClient}
                onDeleteClient={handleDeleteClient}
                onCreateProject={handleCreateProject}
                onUpdateProject={handleUpdateProject}
                onCompleteProject={handleCompleteProject}
                onRestoreProject={handleRestoreProject}
                onDeleteProject={handleDeleteProject}
                onMoveProject={handleMoveProject}
                onAssignCardProject={handleAssignCardProject}
                onProjectDragStart={handleProjectDragStart}
                onProjectDragEnd={handleClearDragState}
                draggedProjectId={draggedProjectId}
              />
            </div>
          )}

          {activeTab === 'board' && (
            <div
              key={activeBoard.id}
              className="h-full overflow-x-auto overflow-y-hidden px-6 pt-5 pb-24 flex items-start gap-5"
            >
              {boardLists.map((list, colIdx) => {
              const listCards = activeBoardCards
                .filter((c) => c.listId === list.id)
                .sort(compareCardsByTimeOfDay);

              const periodSegments = groupCardsByPeriodSegments(listCards);
              const isDragTarget = dragOverListId === list.id;
              const isListRecentlyTransferred = recentlyTransferredIds.includes(
                list.id
              );
              const isTodayColumn = isTodayListTitle(list.title);
              const isYesterdayColumn = isYesterdayListTitle(list.title);

              // Hidden side toggle button for "Late" (Overdue tasks) so "Today" is visually first
              if (isYesterdayColumn && !showYesterday && !isClosingYesterday) {
                const hasOverdue = listCards.length > 0;
                return (
                  <button
                    key={`${list.id}-pill`}
                    type="button"
                    onClick={handleOpenYesterday}
                    onDragOver={(e) => handleDragOverList(e, list.id)}
                    onDragLeave={() => setDragOverListId(null)}
                    onDrop={(e) => handleDropOnList(e, list.id)}
                    title={
                      hasOverdue
                        ? `Mostrar Late (${listCards.length} tarefas atrasadas)`
                        : 'Mostrar aba Late (tarefas atrasadas)'
                    }
                    className={`w-11 flex-shrink-0 py-4 px-1.5 rounded-2xl border backdrop-blur-xl flex flex-col items-center justify-between gap-3.5 transition-all cursor-pointer shadow-xl group animate-late-pill-in ${
                      isDragTarget
                        ? 'bg-cyan-950/60 border-cyan-400 ring-2 ring-cyan-400/30 scale-105'
                        : hasOverdue
                        ? 'bg-gradient-to-b from-rose-950/80 via-[#160a1d]/95 to-purple-950/80 border-rose-500/50 hover:border-rose-400 shadow-rose-950/50'
                        : 'bg-[#0d091a]/90 border-purple-500/25 hover:border-purple-400/50 hover:bg-[#140e28]'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center border transition-transform duration-300 group-hover:-translate-x-0.5 ${
                        hasOverdue
                          ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                          : 'bg-purple-500/15 border-purple-500/30 text-slate-300 group-hover:text-cyan-300'
                      }`}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold border ${
                        hasOverdue
                          ? 'bg-rose-500 text-white border-rose-300 shadow-md shadow-rose-500/40 animate-pulse'
                          : 'bg-purple-500/20 text-slate-300 border-purple-500/30'
                      }`}
                    >
                      {listCards.length}
                    </span>

                    <div className="py-1 flex flex-col items-center justify-center leading-[1.15]">
                      {list.title
                        .toUpperCase()
                        .split('')
                        .map((char, cIdx) => (
                          <span
                            key={cIdx}
                            className={`text-[10px] font-extrabold font-display ${
                              hasOverdue
                                ? 'text-rose-300'
                                : 'text-slate-400 group-hover:text-white'
                            }`}
                          >
                            {char === ' ' ? '\u00A0' : char}
                          </span>
                        ))}
                    </div>

                    {hasOverdue && (
                      <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                    )}
                  </button>
                );
              }

              return (
                <div
                  key={list.id}
                  className={
                    isYesterdayColumn
                      ? isClosingYesterday
                        ? 'animate-late-close-wrapper overflow-hidden flex-shrink-0 max-h-full flex justify-end'
                        : 'animate-late-open-wrapper overflow-hidden flex-shrink-0 max-h-full flex justify-end'
                      : 'flex-shrink-0 max-h-full flex'
                  }
                >
                  <div
                    style={
                      isYesterdayColumn
                        ? undefined
                        : { animationDelay: `${colIdx * 45}ms` }
                    }
                    draggable={editingListId !== list.id && !addingToListId}
                    onDragStart={(e) => handleListDragStart(e, list.id)}
                    onDragEnd={handleClearDragState}
                    onDragOver={(e) => handleDragOverList(e, list.id)}
                    onDragLeave={() => setDragOverListId(null)}
                    onDrop={(e) => handleDropOnList(e, list.id)}
                    className={`w-[335px] flex-shrink-0 max-h-full flex flex-col rounded-2xl bg-[#0d091a]/95 backdrop-blur-xl border overflow-hidden transition-all shadow-2xl ${
                      isYesterdayColumn
                        ? isClosingYesterday
                          ? 'animate-late-close-inner pointer-events-none'
                          : 'animate-late-open-inner'
                        : 'animate-board-column'
                    } ${
                      isDragTarget
                        ? 'border-cyan-400 ring-2 ring-cyan-400/30'
                        : isYesterdayColumn && listCards.length > 0
                        ? 'border-rose-500/40'
                        : 'border-purple-500/25'
                    } ${
                      isListRecentlyTransferred && !isYesterdayColumn
                        ? 'animate-slot-in'
                        : ''
                    }`}
                  >
                  {/* Top Neon Strip on Each List */}
                  <div
                    className={`h-1 w-full flex-shrink-0 ${
                      isYesterdayColumn && listCards.length > 0
                        ? 'bg-gradient-to-r from-rose-500 via-pink-500 to-purple-500'
                        : 'bg-gradient-to-r from-fuchsia-500/80 via-purple-500/80 to-cyan-400/80'
                    }`}
                  />

                  {/* Column Header (Draggable Grip + Title + Count + Hide/Delete) */}
                  <div className="flex items-center justify-between px-3.5 py-3 bg-[#0d091a] border-b border-white/10 flex-shrink-0 cursor-grab active:cursor-grabbing">
                    {editingListId === list.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={editingListTitle}
                        onChange={(e) => setEditingListTitle(e.target.value)}
                        onBlur={() => handleSaveListTitle(list.id)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' && handleSaveListTitle(list.id)
                        }
                        className="bg-[#181130] text-sm font-bold text-white px-2 py-0.5 rounded border border-cyan-400 focus:outline-none"
                      />
                    ) : (
                      <div
                        onClick={() => {
                          setEditingListId(list.id);
                          setEditingListTitle(list.title);
                        }}
                        className="flex items-center gap-2 cursor-pointer"
                        title="Clique para renomear ou arraste a lista para outro Board"
                      >
                        <GripVertical className="w-3.5 h-3.5 text-slate-500 hover:text-cyan-300 transition-colors" />
                        <h3 className="text-sm font-bold font-display text-white tracking-wide">
                          {list.title}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            isYesterdayColumn && listCards.length > 0
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : 'bg-purple-500/20 text-cyan-300 border-purple-500/30'
                          }`}
                        >
                          {listCards.length}
                        </span>
                        {isYesterdayColumn && listCards.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/35">
                            Atrasadas
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1">
                      {isYesterdayColumn ? (
                        <button
                          type="button"
                          onClick={handleCloseYesterday}
                          title="Esconder lista Late na lateral"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-all hover:translate-x-0.5 cursor-pointer"
                        >
                          <ChevronLeft className="w-3 h-3" />
                          <span>Esconder</span>
                        </button>
                      ) : (
                        boardLists.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteList(list.id)}
                            title="Excluir lista"
                            className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Cards Container: FULL-BLEED Time-of-Day Colored Background Zones (edge-to-edge, no rounded box gaps) */}
                  <div className="flex-1 overflow-y-auto flex flex-col p-0">
                    {periodSegments.map((seg, segIdx) => {
                      const zoneStyle = PERIOD_ZONE_STYLES[seg.period];
                      const isLastSegment =
                        segIdx === periodSegments.length - 1 &&
                        addingToListId !== list.id;

                      return (
                        <div
                          key={`${seg.period}-${segIdx}`}
                          className={`w-full px-3.5 py-3 space-y-2.5 transition-colors ${
                            zoneStyle.listZoneClass
                          } ${isLastSegment ? 'flex-1' : ''}`}
                        >
                          {seg.items.map((card) => (
                            <KanbanCard
                              key={card.id}
                              card={card}
                              nowMs={nowMs}
                              isTodayList={isTodayColumn}
                              isRecentlyTransferred={recentlyTransferredIds.includes(
                                card.id
                              )}
                              customLabels={state.customLabels}
                              projects={state.projects || []}
                              onOpenModal={(c) => setSelectedCardId(c.id)}
                              onToggleTimer={handleToggleTimer}
                              onResetTimer={handleResetTimer}
                              onAdjustTimer={handleAdjustCardTimer}
                              onAssignProject={handleAssignCardProject}
                              onCompleteCard={handleCompleteCard}
                              onDragStart={handleCardDragStart}
                              onDragEnd={handleClearDragState}
                            />
                          ))}
                        </div>
                      );
                    })}

                    {listCards.length === 0 && addingToListId !== list.id && (
                      <div className="p-3.5">
                        <div className="py-6 px-3 text-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500">
                          Nenhuma tarefa ativa em <strong>{list.title}</strong>.
                        </div>
                      </div>
                    )}

                    {/* Inline Add Card Form */}
                    {addingToListId === list.id && (
                      <div className="p-2.5 bg-[#0d091a] border-t border-white/10 flex-shrink-0 animate-drawer-open">
                        <form
                          onSubmit={(e) => handleAddCardInline(e, list.id)}
                          className="p-3.5 rounded-2xl bg-[#0b0717] border-2 border-cyan-400 space-y-3 shadow-2xl shadow-cyan-950/60 min-w-0"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={newCardTitle}
                            onChange={(e) => setNewCardTitle(e.target.value)}
                            placeholder="O que você vai fazer?"
                            className="w-full bg-[#070412] border-2 border-cyan-400 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-300 shadow-sm"
                          />

                          {/* 24h Schedule Hours Row with Auto-Synced End Time + 1-Click Exact Current Time */}
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <TimeInput24h
                                value={newCardStart}
                                onChange={handleInlineStartChange}
                              />
                              <span className="text-xs font-semibold text-slate-400 px-0.5">
                                até
                              </span>
                              <TimeInput24h
                                value={newCardEnd}
                                onChange={handleInlineEndChange}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const exactNow = getCurrentTime24h();
                                setNewCardStart(exactNow);
                                setNewCardEnd(addMinutesToTime24h(exactNow, 60));
                              }}
                              title="Definir início com o horário exato atual"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-400/45 text-[10px] font-extrabold text-cyan-200 hover:text-white transition-all cursor-pointer"
                            >
                              <Zap className="w-3 h-3 text-cyan-300" />
                              <span>Agora</span>
                            </button>
                          </div>

                          {/* Date + Category Tag Row */}
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="date"
                              value={newCardDate}
                              onChange={(e) => setNewCardDate(e.target.value)}
                              className="bg-[#070412] border border-purple-900/60 rounded-xl px-2.5 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-purple-500"
                              title="Dia da tarefa (Sincroniza com o Calendário)"
                            />
                            <input
                              type="text"
                              value={newCardTag}
                              onChange={(e) =>
                                setNewCardTag(e.target.value.toUpperCase())
                              }
                              placeholder="TAG (EX: EDIÇÃO)"
                              style={{
                                color: newCardTagColor,
                                borderColor: `${newCardTagColor}70`,
                              }}
                              className="bg-[#070412] border border-purple-900/60 rounded-xl px-2.5 py-1.5 text-[11px] font-bold uppercase focus:outline-none focus:border-purple-500"
                            />
                          </div>

                          {/* Cores da Tag coladas logo abaixo no lado direito (sob a Tag) */}
                          <div className="grid grid-cols-2 gap-2">
                            <div />
                            <div className="flex items-center justify-end gap-1 flex-wrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setShowInlineAddTagColor(!showInlineAddTagColor)
                                }
                                className="text-[9px] text-cyan-300 hover:text-white font-bold flex items-center gap-0.5 cursor-pointer px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 flex-shrink-0"
                                title="Adicionar nova cor de tag"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>Cor</span>
                              </button>

                              {(state.tagColors || DEFAULT_TAG_COLORS).map(
                                (tc) => (
                                  <div
                                    key={tc.id}
                                    className="relative group/tagcol flex-shrink-0"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => setNewCardTagColor(tc.hex)}
                                      className={`w-3.5 h-3.5 rounded-full cursor-pointer transition-all ${
                                        newCardTagColor === tc.hex
                                          ? 'ring-2 ring-white scale-125 shadow-md shadow-white/30'
                                          : 'opacity-50 hover:opacity-100 hover:scale-110'
                                      }`}
                                      style={{ backgroundColor: tc.hex }}
                                      title={tc.name}
                                    />
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteTagColor(tc.id);
                                      }}
                                      title={`Remover cor ${tc.name}`}
                                      className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center opacity-0 group-hover/tagcol:opacity-100 transition-all cursor-pointer shadow-sm z-10"
                                    >
                                      ×
                                    </button>
                                  </div>
                                )
                              )}
                              {(state.tagColors || DEFAULT_TAG_COLORS).length < DEFAULT_TAG_COLORS.length && (
                                <button
                                  type="button"
                                  onClick={handleResetTagColors}
                                  className="text-[9px] text-slate-500 hover:text-cyan-300 transition-colors underline cursor-pointer ml-auto"
                                  title="Restaurar paleta padrão de cores"
                                >
                                  Restaurar
                                </button>
                              )}
                            </div>
                          </div>

                          {showInlineAddTagColor && (
                            <div className="flex items-center justify-end gap-1.5 p-1 bg-[#0b0717] rounded-lg border border-cyan-400/30">
                              <input
                                type="color"
                                value={inlineTagColorHex}
                                onChange={(e) =>
                                  setInlineTagColorHex(e.target.value)
                                }
                                className="w-5 h-5 rounded border-0 cursor-pointer bg-transparent"
                              />
                              <input
                                type="text"
                                value={inlineTagColorHex}
                                onChange={(e) =>
                                  setInlineTagColorHex(e.target.value)
                                }
                                className="w-16 bg-black/40 text-[10px] font-mono px-1.5 py-0.5 rounded text-white border border-white/20"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  handleAddTagColor(inlineTagColorHex);
                                  setNewCardTagColor(inlineTagColorHex);
                                  setShowInlineAddTagColor(false);
                                }}
                                className="px-2 py-0.5 text-[9px] font-bold bg-cyan-500/30 text-cyan-200 rounded border border-cyan-400/40 cursor-pointer"
                              >
                                Salvar
                              </button>
                            </div>
                          )}

                          {/* Priority Labels Row */}
                          <div className="space-y-1 pt-0.5">
                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                              <span className="font-semibold">Labels:</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setShowInlineAddLabel(!showInlineAddLabel)
                                }
                                className="text-[9px] text-cyan-300 hover:text-white font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>Nova Label</span>
                              </button>
                            </div>

                            {showInlineAddLabel && (
                              <div className="flex items-center gap-1.5 p-1.5 bg-[#070412] rounded-lg border border-purple-400/30">
                                <input
                                  type="text"
                                  placeholder="Nome"
                                  value={inlineNewLabelName}
                                  onChange={(e) =>
                                    setInlineNewLabelName(e.target.value)
                                  }
                                  className="flex-1 min-w-0 bg-black/40 text-[10px] px-1.5 py-0.5 rounded text-white border border-white/20"
                                />
                                <input
                                  type="color"
                                  value={inlineNewLabelColor}
                                  onChange={(e) =>
                                    setInlineNewLabelColor(e.target.value)
                                  }
                                  className="w-5 h-5 rounded border-0 cursor-pointer bg-transparent"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!inlineNewLabelName.trim()) return;
                                    handleCreateLabel(
                                      inlineNewLabelName.trim(),
                                      inlineNewLabelColor
                                    );
                                    setInlineNewLabelName('');
                                    setShowInlineAddLabel(false);
                                  }}
                                  className="px-2 py-0.5 text-[9px] font-bold bg-purple-500/30 text-purple-200 rounded border border-purple-400/40 cursor-pointer"
                                >
                                  Salvar
                                </button>
                              </div>
                            )}

                            <div className="flex flex-wrap gap-1">
                              {(state.customLabels || DEFAULT_CUSTOM_LABELS).map(
                                (lbl) => {
                                  const isSelected = sanitizeCardLabels(
                                    newCardLabels,
                                    state.customLabels
                                  ).includes(lbl.id);
                                  return (
                                    <div
                                      key={lbl.id}
                                      className="relative group/lbl"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setNewCardLabels((prev) =>
                                            toggleLabelSelection(
                                              prev,
                                              lbl.id,
                                              state.customLabels
                                            )
                                          );
                                        }}
                                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer border ${
                                          isSelected
                                            ? 'text-white border-white/40 shadow-sm'
                                            : 'text-slate-400 border-transparent hover:text-white bg-white/5'
                                        }`}
                                        style={
                                          isSelected
                                            ? {
                                                backgroundColor: `${lbl.color}40`,
                                                borderColor: lbl.color,
                                              }
                                            : undefined
                                        }
                                      >
                                        <span
                                          className="w-1.5 h-1.5 rounded-full"
                                          style={{
                                            backgroundColor: lbl.color,
                                          }}
                                        />
                                        <span>{lbl.name}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteLabel(lbl.id);
                                        }}
                                        title={`Remover etiqueta "${lbl.name}"`}
                                        className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center opacity-0 group-hover/lbl:opacity-100 transition-all cursor-pointer shadow-sm z-10"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  );
                                }
                              )}
                              {(state.customLabels || DEFAULT_CUSTOM_LABELS).length < DEFAULT_CUSTOM_LABELS.length && (
                                <button
                                  type="button"
                                  onClick={handleResetCustomLabels}
                                  className="text-[9px] text-slate-500 hover:text-cyan-300 transition-colors underline cursor-pointer self-center"
                                  title="Restaurar etiquetas padrão"
                                >
                                  Restaurar
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Recurrence Button Row */}
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <RecurrenceButton
                              config={newCardRecurrence}
                              onChange={setNewCardRecurrence}
                              compact
                            />
                          </div>

                          {/* Action Buttons: Cancelar (Wine/Red) + Adicionar (Fuchsia-Cyan) */}
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleCancelAddCardInline}
                              className="px-5 py-2 rounded-xl text-xs font-bold bg-[#380e25] hover:bg-[#501334] border border-rose-500/40 text-[#f472b6] hover:text-white cursor-pointer transition-all"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              className="px-6 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-fuchsia-500 to-cyan-400 text-white shadow-[0_0_18px_rgba(6,182,212,0.55)] hover:opacity-95 cursor-pointer transition-all"
                            >
                              Adicionar
                            </button>
                          </div>

                          {/* Recurrence Options Panel (when Rotina is toggled) */}
                          <RecurrencePanel
                            config={newCardRecurrence}
                            onChange={setNewCardRecurrence}
                          />
                        </form>
                      </div>
                    )}
                  </div>

                  {/* Column Footer: "+ Add a card" */}
                  {addingToListId !== list.id && (
                    <div className="p-2.5 bg-[#0d091a] border-t border-white/10 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenAddInline(list.id, list.title)}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-purple-500/15 transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4 text-cyan-400" />
                        <span>Add a card</span>
                      </button>
                    </div>
                  )}
                  </div>
                </div>
              );
            })}

            {/* "+ Add another list" button */}
            <div className="w-[300px] flex-shrink-0">
              {isAddingList ? (
                <form
                  onSubmit={handleAddList}
                  className="p-3.5 rounded-2xl bg-[#110b22]/95 border border-cyan-400/40 space-y-2.5 shadow-xl animate-drawer-open"
                >
                  <input
                    type="text"
                    autoFocus
                    value={newListTitle}
                    onChange={(e) => setNewListTitle(e.target.value)}
                    placeholder="Nome da nova lista..."
                    className="w-full bg-[#090612] border border-purple-500/30 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddingList(false)}
                      className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-gradient-to-r from-purple-600 to-cyan-500 text-white cursor-pointer"
                    >
                      Criar Lista
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddingList(true)}
                  className="w-full flex items-center gap-2 px-4 py-3 rounded-2xl bg-purple-950/35 hover:bg-purple-900/45 border border-purple-500/30 hover:border-cyan-400/50 text-xs font-bold text-purple-200 hover:text-white backdrop-blur-md transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-cyan-400" />
                  <span>Add another list</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'calendar' && (
          <div key={activeBoard.id} className="w-full h-full animate-board-switch">
            <CalendarView
              board={activeBoard}
              lists={boardLists}
              cards={activeBoardCards}
              nowMs={nowMs}
              customLabels={state.customLabels}
              tagColors={state.tagColors}
              onOpenModal={(c) => {
                setSelectedCardId(c.id);
                notifyTutorialAction(11);
              }}
              onToggleTimer={handleToggleTimer}
              onResetTimer={handleResetTimer}
              onCompleteCard={handleCompleteCard}
              onAddCardForDate={handleAddCardFromCalendar}
              onAddTagColor={handleAddTagColor}
              onDeleteTagColor={handleDeleteTagColor}
              onDeleteLabel={handleDeleteLabel}
              onResetTagColors={handleResetTagColors}
              onResetCustomLabels={handleResetCustomLabels}
              onCardDragStart={handleCardDragStart}
              onCardDragEnd={handleClearDragState}
              onMoveCardToDate={handleMoveCardToDate}
            />
          </div>
        )}

        {activeTab === 'history' && (
          <div key={activeBoard.id} className="w-full h-full animate-board-switch">
            <MonthlyHistoryView
              boards={state.boards}
              activeBoardId={activeBoard.id}
              completedCards={completedCards}
              allCards={state.cards}
              projects={state.projects || []}
              nowMs={nowMs}
              usdToBrlRate={
                state.themeColors?.usdToBrlRate ||
                DEFAULT_THEME_COLORS.usdToBrlRate ||
                5.8
              }
              monthlyUsdToBrlRates={state.themeColors?.monthlyUsdToBrlRates}
              onRestoreCard={handleRestoreCard}
              onDeleteCard={handleDeleteCard}
              onUpdateProject={handleUpdateProject}
              onRestoreProject={handleRestoreProject}
              onDeleteProject={handleDeleteProject}
            />
          </div>
        )}
        </div>
      </main>

      {/* FLOATING COMPLETION TOAST */}
      {recentCompletedToast && (
        <div className="fixed bottom-20 right-6 z-40 flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#140d29]/95 border border-cyan-400/60 shadow-2xl shadow-cyan-500/20 backdrop-blur-xl animate-bounce">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
          <div className="text-xs">
            <p className="font-bold text-white">
              Tarefa Finalizada! (⏱ {recentCompletedToast.trackedTime})
            </p>
            <p className="text-slate-300 line-clamp-1">
              "{recentCompletedToast.title}" foi salva no Dale.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleRestoreCard(recentCompletedToast.cardId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-cyan-300 text-xs font-bold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Desfazer
          </button>
        </div>
      )}

      {/* SINGLE-LINE FLOATING BOTTOM NAVIGATION DOCK (Projetos | Board | Calendário | Dale) */}
      <nav className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-nowrap items-center gap-1.5 p-1.5 rounded-2xl bg-[#0d081a]/95 border border-purple-500/40 shadow-2xl shadow-purple-950/80 backdrop-blur-2xl whitespace-nowrap">
        <button
          type="button"
          onClick={() => handleTabChange('projects')}
          className={`dock-btn flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'projects'
              ? 'bg-gradient-to-r from-fuchsia-600 via-purple-600 to-cyan-500 text-white shadow-lg shadow-purple-500/30'
              : 'text-slate-300 hover:text-white hover:bg-white/5'
          }`}
        >
          <Briefcase className="w-4 h-4 flex-shrink-0" />
          <span>Projetos</span>
          {(state.projects || []).filter(
            (p) => p.boardId === activeBoard.id && p.status === 'active'
          ).length > 0 && (
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                activeTab === 'projects'
                  ? 'bg-black/25 text-white'
                  : 'bg-purple-500/20 text-cyan-300'
              }`}
            >
              {
                (state.projects || []).filter(
                  (p) => p.boardId === activeBoard.id && p.status === 'active'
                ).length
              }
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('board')}
          className={`dock-btn flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'board'
              ? 'bg-gradient-to-r from-fuchsia-600 via-purple-600 to-cyan-500 text-white shadow-lg shadow-purple-500/30'
              : 'text-slate-300 hover:text-white hover:bg-white/5'
          }`}
        >
          <LayoutGrid className="w-4 h-4 flex-shrink-0" />
          <span>Board</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('calendar')}
          className={`dock-btn flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'calendar'
              ? 'bg-gradient-to-r from-purple-600 via-fuchsia-500 to-pink-500 text-white shadow-lg shadow-pink-500/30'
              : 'text-slate-300 hover:text-white hover:bg-white/5'
          }`}
        >
          <CalendarIcon className="w-4 h-4 flex-shrink-0" />
          <span>Calendário</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('history')}
          className={`dock-btn flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'history'
              ? 'bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 shadow-lg shadow-cyan-500/30'
              : 'text-slate-300 hover:text-white hover:bg-white/5'
          }`}
        >
          <Trophy className="w-4 h-4 flex-shrink-0" />
          <span>Dale</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              activeTab === 'history'
                ? 'bg-black/25 text-white'
                : 'bg-cyan-500/20 text-cyan-300'
            }`}
          >
            {currentMonthCompletedCount}
          </span>
        </button>
      </nav>

      {/* CARD DETAILS MODAL */}
      {selectedCard && (
        <CardModal
          card={selectedCard}
          nowMs={nowMs}
          lists={boardLists}
          projects={(state.projects || []).filter(
            (p) => p.boardId === activeBoard.id
          )}
          customLabels={state.customLabels}
          tagColors={state.tagColors}
          onClose={() => setSelectedCardId(null)}
          onUpdateCard={handleUpdateCard}
          onAssignProject={handleAssignCardProject}
          onToggleTimer={handleToggleTimer}
          onResetTimer={handleResetTimer}
          onCompleteCard={(id) => handleCompleteCard(null, id)}
          onDeleteCard={handleDeleteCard}
          onDeleteRecurringGroup={handleDeleteRecurringGroup}
          onCreateLabel={handleCreateLabel}
          onDeleteLabel={handleDeleteLabel}
          onAddTagColor={handleAddTagColor}
          onDeleteTagColor={handleDeleteTagColor}
          onResetTagColors={handleResetTagColors}
          onResetCustomLabels={handleResetCustomLabels}
          onAddDayToTask={handleAddDayToTask}
          onUpdateRecurrenceGroup={handleUpdateRecurrenceGroup}
        />
      )}

      {/* THEME & COLOR CUSTOMIZATION SETTINGS MODAL */}
      {isThemeModalOpen && (
        <ThemeSettingsModal
          themeColors={state.themeColors || DEFAULT_THEME_COLORS}
          onUpdateThemeColors={handleUpdateThemeColors}
          onClose={() => setIsThemeModalOpen(false)}
        />
      )}

      {/* CLOUD SYNC & BACKUP MODAL */}
      {isCloudModalOpen && (
        <CloudSyncModal
          config={cloudConfig}
          syncStatus={syncStatus}
          state={state}
          onSaveConfig={(cfg) => {
            saveCloudConfig(cfg);
            setCloudConfig(cfg);
          }}
          onImportState={(imported) => {
            updateState(() => imported);
          }}
          onForceSync={() => {
            if (currentUserProfile) {
              const userLower = currentUserProfile.username.toLowerCase();
              const myBoards = state.boards.filter((b) => {
                const ownerLower = (b.owner || '').toLowerCase();
                return ownerLower === userLower || (userLower.includes('elbioh') && ownerLower.includes('elbioh')) || (userLower.includes('didi') && ownerLower.includes('didi'));
              });
              const primaryBoard = myBoards[0] || state.boards[0];
              if (primaryBoard) {
                const myBoardIds = new Set(myBoards.map((b) => b.id));
                saveUserBoardToCloud(currentUserProfile.id, {
                  board: primaryBoard,
                  boards: myBoards,
                  lists: state.lists.filter((l) => myBoardIds.has(l.boardId)),
                  cards: state.cards.filter((c) => myBoardIds.has(c.boardId)),
                  projects: (state.projects || []).filter((p) =>
                    myBoardIds.has(p.boardId)
                  ),
                  clients: state.clients,
                  themeColors: state.themeColors,
                  customLabels: state.customLabels,
                  tagColors: state.tagColors,
                });
              }
            }
          }}
          onClose={() => setIsCloudModalOpen(false)}
        />
      )}

      {/* AUTH MODAL */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthSuccess={async (profile) => {
          setIsSyncingUserData(true);
          const cleanTemplate = profile.username.toLowerCase().includes('didi')
            ? getDidiStarterBoardState(profile.username)
            : createNewUserBoardState(profile.username);
          setState((prev) => ({
            ...prev,
            boards: cleanTemplate.boards || [cleanTemplate.board],
            lists: cleanTemplate.lists,
            cards: cleanTemplate.cards,
            customLabels: cleanTemplate.customLabels || prev.customLabels,
            tagColors: cleanTemplate.tagColors || prev.tagColors,
            activeBoardId: cleanTemplate.board.id,
          }));
          try {
            await loadFriendsAndSyncBoards(profile);
            setCurrentUserProfile(profile);
            if (!localStorage.getItem('neon_tutorial_completed_v1')) {
              setIsTutorialOpen(true);
            }
          } finally {
            setIsSyncingUserData(false);
          }
        }}
      />

      {/* FRIENDS & SHARED BOARDS MODAL */}
      {currentUserProfile && (
        <FriendsModal
          isOpen={isFriendsModalOpen}
          onClose={() => {
            setIsFriendsModalOpen(false);
            if (currentUserProfile) loadFriendsAndSyncBoards(currentUserProfile);
          }}
          currentUser={currentUserProfile}
          onSwitchToFriendBoard={handleSwitchToFriendBoard}
        />
      )}

      {/* INTERACTIVE ONBOARDING TUTORIAL (16 Steps: Board -> Calendar -> Dale) */}
      <OnboardingTutorial
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
        onTabChange={(tab) => setActiveTab(tab)}
        currentTab={activeTab}
        stepIndex={tutorialStepIndex}
        onStepIndexChange={setTutorialStepIndex}
        isDraggingCard={Boolean(draggedCardId)}
        onTutorialComplete={() => setIsTutorialCompleted(true)}
      />
    </div>
  );
}
export default App;
