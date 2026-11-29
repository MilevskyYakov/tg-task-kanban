import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import './style.css';
import './task-priority.css';
import { api, ApiError, imageUpload, json } from './api';
import { ActionRow, AppShell, Avatar, Badge, ChoiceAction, ChoiceRow, CreateScreen, Disclosure, EnvironmentStatus, FieldRow, Icon, SectionHeader, SettingsScreen, Sheet, Skeleton, TaskGlyph, TasksScreen, type IconName } from './app-shell';
import type { Board, Collaboration, Member, Project, PublicationDelivery, Recurrence, Schedule } from './domain';
import { countLabel, initialNavigation, settingsSections, type NavigationState } from './navigation';
import { TaskDetails } from './task-details';
import { DeadlineField } from './deadline-field';
import { PriorityField, PrioritySheet, PriorityTasks } from './task-priority';
import { assessmentText, emptyAssessment, compareTaskPriority, normalizeTaskFilters, taskFiltersForBoard, type Assessment } from './tasks';
import { TaskFilterSheet } from './task-filters';
import { deadlineDraft, deadlinePatch, formatTaskDeadline, isTaskOverdue } from './tasks';
import { activeFilterCount, dateInputToIso, defaultFilters, filterTasks, groupTasksByDeadline, groupTasksByProject, optimisticUpdate, presentCreatedTask, resolveStartupContext, resolveTaskBoard, restoreTaskViewState, serializeTaskViewState, statusDisplayName, taskArchiveRestriction, taskStatusRestriction, validateTaskCreate, type DeadlineGroup, type Task, type TaskFilters, type TaskStatus } from './tasks';
import { TaskKanban } from './task-kanban';
import { FoundationFixture } from './visual-fixture';
import { creationHaptic, readStorage, removeStorage, useTaskKeyboardViewport, writeStorage } from './environment';
import { CreateButton } from './create-feedback';
import { CreateImages, draftImages, saveDraftImages, type DraftImage } from './create-images';
import { isBacklogTask } from './tasks';
import { BulkCreate, type BulkDraft } from './bulk-create';
import { ClaimTask, runClaim } from './claim-task';
import { PairBoard, PairInvite } from './pair-board';
import { boardTypeName } from './domain';
import { BoardEntryAction, EntryGuide, GroupSetup, type EntryPath } from './bot-entry';
import { McpConnections } from './mcp-connections';
import './settings.css';
import { NameSetting, PublicationSetting, useSettingsEdits } from './settings-editor';
import { Landing } from './landing';
import { ChatBoards, ChatInvite } from './chat-boards';
import { BoardDeletionAction, DeletedBoards } from './board-deletion';
import { HqScreen } from './hq/hq-screen';
import { isHqEntry, startParamFrom } from './hq/entry';

type TaskView = 'list' | 'kanban' | 'matrix';
type FilterChoice = 'project';
type CreateChoice = 'board' | 'project' | 'assignee' | 'priority' | 'status';
const statuses = Object.keys(statusDisplayName) as TaskStatus[];
window.Telegram?.WebApp?.ready();
window.Telegram?.WebApp?.expand();
const storedTaskView = restoreTaskViewState(readStorage('tasks.viewState'));
function App() {
  useTaskKeyboardViewport();
  const [state, setState] = useState<'loading' | 'outside' | 'error' | 'ready'>('loading');
  const [boards, setBoards] = useState<Board[]>([]);
  const [pairFlow, setPairFlow] = useState<{board?: Board}>();
  const [pairInvite, setPairInvite] = useState('');
  const [chatFlow, setChatFlow] = useState('');
  const [showDeletedBoards, setShowDeletedBoards] = useState(false);
  const [chatInvite, setChatInvite] = useState('');
  const [canManageChat, setCanManageChat] = useState(false);
  const [deliveries, setDeliveries] = useState<PublicationDelivery[]>([]);
  const [entryPath, setEntryPath] = useState<EntryPath>();
  const [boardLinkError, setBoardLinkError] = useState<'invalid' | 'network'>();
  const [startupRetry, setStartupRetry] = useState(0);
  const [accessLost, setAccessLost] = useState(false);
  const [navigation, setNavigation] = useState<NavigationState>(initialNavigation);
  const [message, setMessage] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [project, setProject] = useState('');
  const [description, setDescription] = useState('');
  const [due, setDue] = useState(() => deadlineDraft());
  const [createStatus, setCreateStatus] = useState<TaskStatus>('todo');
  const [statusChoice, setStatusChoice] = useState<TaskStatus>('todo');
  const [createWaitReason, setCreateWaitReason] = useState('');
  const [createBlockerId, setCreateBlockerId] = useState('');
  const [createWaitCheck, setCreateWaitCheck] = useState('');
  const [createTasks, setCreateTasks] = useState<Task[]>([]);
  const [createBlockerOpen, setCreateBlockerOpen] = useState(false);
  const [blockerKind, setBlockerKind] = useState<'external' | 'task'>('external');
  const [blockerSearch, setBlockerSearch] = useState('');
  const [priority, setPriority] = useState<Task['priority']>('normal');
  const [assessmentDraft, setAssessmentDraft] = useState<Assessment>(emptyAssessment);
  const [recurrenceAssessment, setRecurrenceAssessment] = useState<Assessment>(emptyAssessment);
  const [matrixGroup, setMatrixGroup] = useState<number>();
  const [notifyAssignee, setNotifyAssignee] = useState(false);
  const [openTask, setOpenTask] = useState<Task>();
  const [collaboration, setCollaboration] = useState<Collaboration>();
  const [detailProjects, setDetailProjects] = useState<Project[]>([]);
  const [detailMembers, setDetailMembers] = useState<Member[]>([]);
  const [detailTasks, setDetailTasks] = useState<Task[]>([]);
  const [taskLinkError, setTaskLinkError] = useState<403 | 404>();
  const [showArchive, setShowArchive] = useState(false);
  const [userId, setUserId] = useState('');
  const settingsEdits = useSettingsEdits(userId);
  const [settingsLoadedFor, setSettingsLoadedFor] = useState('');
  const [taskView, setTaskView] = useState<TaskView>(storedTaskView.view);
  const [grouping, setGrouping] = useState(storedTaskView.grouping);
  const [kanbanStatus, setKanbanStatus] = useState(storedTaskView.kanbanStatus);
  const [taskLoadState, setTaskLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [taskReload, setTaskReload] = useState(0);
  const [filters, setFilters] = useState<TaskFilters>(storedTaskView.filters);
  const filterEditVersion = useRef(0);
  const filterLoadVersion = useRef({ boardId: '', version: 0 });
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const [filtersLoadedFor, setFiltersLoadedFor] = useState('');
  const [filterLoadError, setFilterLoadError] = useState(false);
  const [globalBoardId, setGlobalBoardId] = useState(() => readStorage('tasks.globalBoardId') ?? '');
  const [boardOverrideId, setBoardOverrideId] = useState<string>();
  const [recentBoardIds, setRecentBoardIds] = useState<string[]>(() => {
    try { const value = JSON.parse(readStorage('tasks.recentBoardIds') ?? '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, 3) : []; }
    catch { return []; }
  });
  const [boardSearch, setBoardSearch] = useState('');
  const [showBoardSheet, setShowBoardSheet] = useState(false);
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [filterChoice, setFilterChoice] = useState<FilterChoice>();
  const [kanbanStatusTask, setKanbanStatusTask] = useState<Task>();
  const [draggedTask, setDraggedTask] = useState<string>();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [recurrences, setRecurrences] = useState<Recurrence[]>([]);
  const [preview, setPreview] = useState('');
  const [profileName, setProfileName] = useState('Пользователь Telegram');
  const [profileUsername, setProfileUsername] = useState('');
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<Recurrence['frequency']>('daily');
  const [recurrenceProjectId, setRecurrenceProjectId] = useState('');
  const [recurrenceAssigneeId, setRecurrenceAssigneeId] = useState('');

  const [settingsCounts, setSettingsCounts] = useState<{ projects: number; automations: number }>();
  const [createBoardId, setCreateBoardId] = useState('');
  const [createOrigin, setCreateOrigin] = useState<NavigationState>(initialNavigation);
  const [createPending, setCreatePending] = useState(false);
  const [createImages, setCreateImages] = useState<DraftImage[]>([]);
  const [createSaved, setCreateSaved] = useState<{ task: Task & {notificationWarning?: string}; another: boolean }>();
  const [createAnother, setCreateAnother] = useState(false);
  const [createSuccess, setCreateSuccess] = useState<{ id: string; another: boolean }>();
  const [createdResult, setCreatedResult] = useState<{ task: Task; warning?: string }>();
  const [createAnnouncement, setCreateAnnouncement] = useState('');
  const [hapticEnabled, setHapticEnabled] = useState(() => readStorage('tasks.creationHaptic') !== 'off');
  const [backlog, setBacklog] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDraft, setBulkDraft] = useState<BulkDraft>();
  const [claimingTask, setClaimingTask] = useState<Task>();
  const [claimingRow, setClaimingRow] = useState<string>();
  const backlogClaimLock = useRef(false);

  const [createUncertain, setCreateUncertain] = useState(false);
  const [createReset, setCreateReset] = useState(0);
  const [projectCreatePending, setProjectCreatePending] = useState(false);
  const [createChoice, setCreateChoice] = useState<CreateChoice>();
  const boardLoadVersion = useRef(0);
  const projectCreateLock = useRef(false);
  const createLock = useRef(false);
  const createRequest = useRef<{ payload: string; id: string } | undefined>(undefined);
  const createGeneration = useRef(0);
  const confirmedCreates = useRef(new Set<string>());
  const accentedCreates = useRef(new Set<string>());
  const createContext = useRef({ screen: navigation.screen, boardId: createBoardId, accessLost });
  createContext.current = { screen: navigation.screen, boardId: createBoardId, accessLost };
  useEffect(() => () => { ++createGeneration.current; }, []);
  // Track where the task list was scrolled so «Назад к задачам» restores it (issue #122).
  const listScrollY = useRef(storedTaskView.scrollY);
  // Track open generations so a late response cannot overwrite a newer open or a closed card (issue #122).
  const taskScrollSequence = useRef(0);
  const detailContext = useRef('');
  detailContext.current = JSON.stringify([userId, openTask?.board_id, openTask?.id, openTask?.archived_at,
    boards.find((item) => item.id === openTask?.board_id)?.status, navigation.screen, claimingTask?.id, accessLost]);
  const taskScroll = useRef(storedTaskView.scrollY);
  // True while the DOM shows the details card instead of the task list; card scrolling and the
  // scroll clamp after the DOM swap must not overwrite the list snapshot (issue #122).
  const listSnapshotActive = useRef(true);
  listSnapshotActive.current = navigation.screen !== 'tasks' || openTask !== undefined || taskLoadState !== 'ready';

  const selectedTaskBoardId = resolveTaskBoard(globalBoardId, boardOverrideId, boards.map((item) => item.id));
  const board = navigation.screen === 'board'
    ? boards.find((item) => item.id === navigation.boardId)
    : navigation.screen === 'tasks' ? boards.find((item) => item.id === selectedTaskBoardId)
      : (navigation.screen === 'settings-workspace' || navigation.screen === 'settings-automation') && navigation.boardId
        ? boards.find((item) => item.id === navigation.boardId) : undefined;
  const activeBoardId = useRef<string | undefined>(undefined);
  activeBoardId.current = board?.id;
  const navigate = (next: NavigationState) => {
    if (createLock.current || createUncertain) return false;
    if (navigation.screen === 'create' && next.screen !== 'create' && createImages.length && !window.confirm(createSaved
      ? 'Задача создана, но не все изображения сохранены. Выйти? Дозагрузить можно, вернувшись в форму, пока приложение открыто.'
      : 'Изображения ещё не сохранены. Выйти? Черновик останется только до закрытия приложения.')) return false;
    setCreateAnnouncement('');
    ++createGeneration.current;
    setCreateSuccess(undefined);
    if (next.screen === 'create' && navigation.screen !== 'create') {
      setCreateOrigin(navigation.screen === 'board' ? navigation : { screen: 'tasks' });
      if (!createImages.length && !createSaved) {
        setCreateBoardId(board?.status === 'active' ? board.id : '');
        setProject(board ? filters.project : '');
      }
    }
    setOpenTask(undefined); setCollaboration(undefined); setDetailProjects([]); setDetailMembers([]); setDetailTasks([]);
    setMessage(next.screen === 'create' && createSaved ? 'Задача создана. Дозагрузите изображения в эту же задачу.' : ''); setNavigation(next);
    return true;
  };
  const loadBoards = async () => { const data = await api<{boards: Board[]}>('/api/boards'); setBoards(data.boards); return data.boards; };
  const loadBoard = async (id: string, archive = showArchive) => {
    const version = ++boardLoadVersion.current;
    const [taskData, projectData, memberData, publicationData, recurrenceData] = await Promise.all([
      api<{tasks: Task[]}>(`/api/boards/${id}/tasks${archive ? '?archived=true' : ''}`), api<{projects: Project[]}>(`/api/boards/${id}/projects${archive ? '?archived=true' : ''}`), api<{members: Member[]}>(`/api/boards/${id}/members`), boards.find((item) => item.id === id)?.type === 'chat' ? api<{schedules: Schedule[]; deliveries?: PublicationDelivery[]}>(`/api/boards/${id}/publications`) : Promise.resolve({ schedules: [], deliveries: [] }), api<{recurrences: Recurrence[]}>(`/api/boards/${id}/recurrences`)
    ]);
    if (version !== boardLoadVersion.current || activeBoardId.current !== id) return false;
    setTasks(taskData.tasks); setProjects(projectData.projects); setMembers(memberData.members); setSchedules(publicationData.schedules); setRecurrences(recurrenceData.recurrences);
    setDeliveries(publicationData.deliveries ?? []);
    setSettingsLoadedFor(id);
    return true;
  };
  const loadTaskDetails = async (task: Task) => {
    const openedAt = ++taskScrollSequence.current;
    const [nextCollaboration, nextProjects, nextMembers, nextTasks] = await Promise.all([
      api<Collaboration>(`/api/boards/${task.board_id}/tasks/${task.id}/collaboration`),
      api<{projects: Project[]}>(`/api/boards/${task.board_id}/projects?archived=true`),
      api<{members: Member[]}>(`/api/boards/${task.board_id}/members`),
      api<{tasks: Task[]}>(`/api/boards/${task.board_id}/tasks`)
    ]);
    if (openedAt !== taskScrollSequence.current) return;
    // Deep link: no source list to restore, so the list snapshot stays untouched (issue #122).
    listScrollY.current = 0;
    taskScroll.current = 0;
    setOpenTask(task); setCollaboration(nextCollaboration); setDetailProjects(nextProjects.projects); setDetailMembers(nextMembers.members); setDetailTasks(nextTasks.tasks); setMessage('');
  };

  useEffect(() => {
    if (createReset) document.querySelector<HTMLTextAreaElement>('.create-title textarea')?.focus();
  }, [createReset]);

  useEffect(() => {
    if (!createSuccess || navigation.screen !== 'create' || accessLost) return;
    const generation = createGeneration.current;
    const finish = () => {
      if (generation !== createGeneration.current || createContext.current.screen !== 'create' || createContext.current.accessLost) return;
      setCreateSuccess(undefined);
      if (!createSuccess.another) {
        setBoardOverrideId(createBoardId);
        setTaskLoadState('loading');
        setNavigation({ screen: 'tasks' });
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.page-header h1')?.focus({ preventScroll: true }));
      }
    };
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) { finish(); return; }
    const timer = setTimeout(finish, createSuccess.another ? 900 : 300);
    const reduce = () => { if (motion.matches) { clearTimeout(timer); finish(); } };
    motion.addEventListener('change', reduce);
    return () => { clearTimeout(timer); motion.removeEventListener('change', reduce); };
  }, [createSuccess, navigation.screen, createBoardId, accessLost]);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.initData) { setState('outside'); return; }
    setState('loading'); setBoardLinkError(undefined);
    void api('/api/auth/telegram', json('POST', {initData: webApp.initData}))
      .then(async (auth) => {
        setUserId((auth as {userId: string}).userId);
        const telegramUser = webApp.initDataUnsafe?.user;
        if (telegramUser) {
          setProfileName([telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' '));
          setProfileUsername(telegramUser.username ? `@${telegramUser.username}` : '');
        }
        const startup = resolveStartupContext(startParamFrom(location.search, webApp.initDataUnsafe?.start_param));
        let chatEntry: string | undefined;
        if (startup.surface === 'entry') setEntryPath(startup.path);
        if (startup.surface === 'board-link') {
          if (startup.token.startsWith('pair_')) setPairInvite(startup.token);
          else if (startup.token.startsWith('invite_')) setChatInvite(startup.token);
          else {
            try { const board = await api<Board>('/api/board-links/redeem', json('POST', {token: startup.token})); setBoardOverrideId(board.id); if (board.chatEntry) chatEntry = board.chat_root_id; }
            catch (error) { setBoardLinkError(error instanceof ApiError && [400, 403, 404].includes(error.status) ? 'invalid' : 'network'); }
          }
        }
        const available = await loadBoards();
        if (chatEntry) {
          const chatBoards = available.filter(board => board.chat_root_id === chatEntry);
          if (chatBoards.length !== 1) setChatFlow(chatEntry);
          else setBoardOverrideId(chatBoards[0].id);
        }
        if (startup.surface === 'invalid-task') setTaskLinkError(404);
        if (startup.surface === 'task') {
          setBoardOverrideId(startup.boardId);
          try {
            const task = await api<Task>(`/api/boards/${startup.boardId}/tasks/${startup.taskId}`);
            await loadTaskDetails(task);
          } catch (error) {
            if (error instanceof ApiError && (error.status === 403 || error.status === 404)) setTaskLinkError(error.status);
            else throw error;
          }
        }
        setState('ready');
      })
      .catch((error: Error) => { setMessage(error.message); setState('error'); });
  }, [startupRetry]);
  useEffect(() => {
    if (state !== 'ready' || pairFlow) return;
    const currentId = openTask?.board_id ?? (navigation.screen === 'create' ? createBoardId : board?.id);
    if (!currentId || !['pair', 'chat'].includes(boards.find((item) => item.id === currentId)?.type ?? '')) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const current = await api<Board>(`/api/boards/${currentId}`);
        if (cancelled) return;
        setBoards((items) => items.map((item) => item.id === current.id ? current : item));
        setTasks((items) => items.map((item) => item.board_id === current.id ? { ...item, board_status: current.status } : item));
        setOpenTask((item) => item?.board_id === current.id ? { ...item, board_status: current.status } : item);
      } catch (error) {
        if (!cancelled && error instanceof ApiError && [403, 404].includes(error.status)) {
          const available = await api<{boards: Board[]}>('/api/boards').catch(() => undefined);
          if (cancelled) return;
          ++createGeneration.current;
          createContext.current.accessLost = true;
          createLock.current = false;
          setCreatePending(false); setCreateUncertain(false); setCreateSuccess(undefined); setCreatedResult(undefined); setCreateAnnouncement('');
          ++boardLoadVersion.current;
          setBoards((items) => available?.boards ?? items.filter((item) => item.id !== currentId)); setTasks([]); setProjects([]); setMembers([]);
          setSchedules([]); setDeliveries([]); setChatFlow('');
          setOpenTask(undefined); setCollaboration(undefined); setDetailProjects([]); setDetailMembers([]); setDetailTasks([]);
          setBulkOpen(false); setBulkDraft(undefined); setClaimingTask(undefined); setCreateTasks([]); setAccessLost(true);
        }
      }
    };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = setInterval(visible, 5000);
    window.addEventListener('focus', visible); document.addEventListener('visibilitychange', visible);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('focus', visible); document.removeEventListener('visibilitychange', visible); };
  }, [state, board?.id, openTask?.board_id, navigation.screen, createBoardId, pairFlow]);
  useEffect(() => {
    setCanManageChat(false);
    if (state !== 'ready' || !board?.chat_root_id || !['settings-automation', 'settings-workspace'].includes(navigation.screen)) return;
    let cancelled = false;
    void api<{canManage: boolean}>(`/api/boards/${board.id}/chat`).then(value => { if (!cancelled) setCanManageChat(value.canManage); })
      .catch(() => { if (!cancelled) setMessage('Не удалось проверить права управления чатом. Обновите доску.'); });
    return () => { cancelled = true; };
  }, [state, board?.id, board?.chat_root_id, navigation.screen, taskReload]);
  useEffect(() => {
    if (state !== 'ready') return;
    let cancelled = false;
    const failed = (error: Error) => { if (!cancelled) { setMessage(error.message); setTaskLoadState('error'); } };
    if (navigation.screen === 'tasks') {
      setTaskLoadState('loading');
      if (selectedTaskBoardId) void loadBoard(selectedTaskBoardId).then((loaded) => { if (loaded && !cancelled) setTaskLoadState('ready'); }).catch(failed);
      else { ++boardLoadVersion.current; void api<{tasks: Task[]}>('/api/tasks/mine').then((data) => { if (!cancelled && !activeBoardId.current) { setTasks(data.tasks); setProjects([]); setMembers([]); setTaskLoadState('ready'); } }).catch(failed); }
    }
    else if (navigation.screen === 'board') { setTaskLoadState('loading'); void loadBoard(navigation.boardId).then(loaded => { if (loaded && !cancelled) setTaskLoadState('ready'); }).catch(failed); }
    else if ((navigation.screen === 'settings-workspace' || navigation.screen === 'settings-automation') && navigation.boardId) void loadBoard(navigation.boardId).catch((error: Error) => setMessage(error.message));
    return () => { cancelled = true; };
  }, [state, navigation, selectedTaskBoardId, taskReload]);
  useEffect(() => {
    if (navigation.screen !== 'create') return;
    setProjects([]); setMembers([]); setCreateTasks([]);
    if (!createBoardId) return;
    let cancelled = false;
    void Promise.all([
      api<{projects: Project[]}>(`/api/boards/${createBoardId}/projects`),
      api<{members: Member[]}>(`/api/boards/${createBoardId}/members`),
      api<{tasks: Task[]}>(`/api/boards/${createBoardId}/tasks`)
    ]).then(([projectData, memberData, taskData]) => {
      if (!cancelled) { setProjects(projectData.projects); setMembers(memberData.members); setCreateTasks(taskData.tasks); }
    }).catch((error: Error) => { if (!cancelled) setMessage(error.message); });
    return () => { cancelled = true; };
  }, [navigation.screen, createBoardId]);
  useEffect(() => {
    if (navigation.screen !== 'settings' || !boards.length) return;
    let cancelled = false;
    void Promise.all(boards.map(async (item: Board) => {
      const [projectData, recurrenceData] = await Promise.all([
        api<{projects: Project[]}>(`/api/boards/${item.id}/projects`),
        api<{recurrences: Recurrence[]}>(`/api/boards/${item.id}/recurrences`)
      ]);
      return {
        projects: projectData.projects.filter((project: Project) => !project.archived_at).length,
        automations: recurrenceData.recurrences.filter((recurrence: Recurrence) => !recurrence.archived_at && !recurrence.paused_at).length
      };
    })).then((counts) => {
      if (!cancelled) setSettingsCounts(counts.reduce((total: { projects: number; automations: number }, count: { projects: number; automations: number }) => ({ projects: total.projects + count.projects, automations: total.automations + count.automations }), { projects: 0, automations: 0 }));
    }).catch(() => { if (!cancelled) setSettingsCounts(undefined); });
    return () => { cancelled = true; };
  }, [navigation.screen, boards]);

  useEffect(() => {
    // A loading placeholder is shorter than the list and would clamp the saved scroll.
    if (navigation.screen !== 'tasks' || taskLoadState !== 'ready' || openTask) return;
    const frame = requestAnimationFrame(() => window.scrollTo({ top: taskScroll.current }));
    return () => cancelAnimationFrame(frame);
  }, [navigation.screen, taskLoadState, openTask]);
  useEffect(() => {
    if (navigation.screen !== 'tasks') return;
    // Synchronous ref: flips before any scroll event from the DOM swap can fire (issue #122).
    const paused = () => listSnapshotActive.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      if (paused()) return;
      listScrollY.current = window.scrollY;
      taskScroll.current = listScrollY.current;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => writeStorage('tasks.viewState', serializeTaskViewState({ view: taskView, grouping, filters, scrollY: listScrollY.current, kanbanStatus })), 100);
    };
    window.addEventListener('scroll', save, { passive: true });
    // Persist controls even when changing a view or column does not scroll the page.
    writeStorage('tasks.viewState', serializeTaskViewState({ view: taskView, grouping, filters, scrollY: listScrollY.current, kanbanStatus }));
    return () => {
      window.removeEventListener('scroll', save);
      if (timer) clearTimeout(timer);
      // Cleanup runs after the details card replaced the list; never read the card scroll here (issue #122).
      writeStorage('tasks.viewState', serializeTaskViewState({ view: taskView, grouping, filters, scrollY: listScrollY.current, kanbanStatus }));
    };
  }, [navigation.screen, taskView, grouping, filters, kanbanStatus, openTask]);

  useEffect(() => {
    if (!userId || !board || filtersLoadedFor === board.id) return;
    let cancelled = false;
    setFiltersLoadedFor('');
    setFilterLoadError(false);
    if (filterLoadVersion.current.boardId !== board.id) filterLoadVersion.current = { boardId: board.id, version: filterEditVersion.current };
    const editVersion = filterLoadVersion.current.version;
    void api<{filters: Partial<TaskFilters>}>(`/api/boards/${board.id}/task-filters`)
      .then((data) => { if (!cancelled) { if (editVersion === filterEditVersion.current) setFilters(normalizeTaskFilters(data.filters)); setFiltersLoadedFor(board.id); } })
      .catch((error: Error) => { if (!cancelled) { setMessage(error.message); setFilterLoadError(true); } });
    return () => { cancelled = true; };
  }, [userId, board?.id, taskReload]);
  useEffect(() => {
    if (!board || filtersLoadedFor !== board.id || settingsLoadedFor !== board.id || taskLoadState !== 'ready') return;
    setFilters(current => {
      const project = current.project && projects.some(item => item.id === current.project && !item.archived_at) ? current.project : '';
      const assignee = current.assignee && members.some(item => item.id === current.assignee) ? current.assignee : '';
      return project === current.project && assignee === current.assignee ? current : { ...current, project, assignee };
    });
  }, [board?.id, filtersLoadedFor, settingsLoadedFor, taskLoadState, projects, members]);
  useEffect(() => {
    if (!userId || !board || filtersLoadedFor !== board.id || settingsLoadedFor !== board.id || taskLoadState !== 'ready') return;
    const timer = setTimeout(() => { void api(`/api/boards/${board.id}/task-filters`, json('PUT', { filters })).catch((error: Error) => setMessage(error.message)); }, 250);
    return () => clearTimeout(timer);
  }, [filters, filtersLoadedFor, settingsLoadedFor, taskLoadState, userId, board?.id]);

  const action = async (run: () => Promise<unknown>, success: string, reload = true) => {
    try { await run(); if (reload && board) await loadBoard(board.id); setMessage(success); return true; }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Ошибка'); return false; }
  };

  const activate = () => { if (board) navigate({ screen: 'settings-workspace', boardId: board.id }); };
  const addCreateImages = (files: File[]) => {
    if (createLock.current || createUncertain || createSaved || (createSuccess && !createSuccess.another)) return;
    try { const added = draftImages(files); setCreateImages((current) => [...current, ...added]); setMessage(''); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось добавить изображение'); }
  };
  useEffect(() => {
    if (navigation.screen !== 'create') return;
    const paste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData || (event.target instanceof Element && event.target.closest('[role="dialog"]'))) return;
      const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
      if (!images.length) return;
      if (!event.clipboardData.types.some((type) => type.startsWith('text/'))) event.preventDefault();
      addCreateImages(images);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  });
  useEffect(() => {
    if (!createImages.length) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    try { window.Telegram?.WebApp?.enableClosingConfirmation?.(); } catch { /* Older clients keep the inline warning. */ }
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      try { window.Telegram?.WebApp?.disableClosingConfirmation?.(); } catch { /* Optional Telegram support. */ }
    };
  }, [Boolean(createImages.length)]);
  const resetCreateDraft = (another: boolean) => {
    setTitle(''); setDescription(''); if (!another) setProject(''); setAssignee(''); setDue(deadlineDraft()); setPriority('normal'); setAssessmentDraft(emptyAssessment); setNotifyAssignee(false);
    setCreateStatus('todo'); setCreateWaitReason(''); setCreateBlockerId(''); setCreateWaitCheck(''); createRequest.current = undefined;
    setBlockerKind('external'); setBlockerSearch(''); setCreateBlockerOpen(false); setStatusChoice('todo'); setCreateReset((value) => value + 1); setCreateUncertain(false);
    setCreateImages([]); setCreateSaved(undefined);
  };
  const finishWithoutImages = () => {
    if (createLock.current || !createSaved || !window.confirm('Задача и уже загруженные изображения останутся. Незагруженные изображения будут удалены из черновика. Продолжить?')) return;
    ++createGeneration.current;
    setBoardOverrideId(createSaved.task.board_id); setTaskLoadState('loading');
    resetCreateDraft(false); setCreatedResult(undefined); setNavigation({ screen: 'tasks' });
    setMessage('Задача сохранена. Дозагрузка изображений отменена.');
  };
  const create = async (another = false) => {
    if (createLock.current || (createSuccess && !createSuccess.another)) return;
    const validationError = validateTaskCreate(title, createBoardId);
    if (validationError) { setMessage(validationError); return; }
    if (createStatus === 'waiting' && !createBlockerId && !createWaitReason.trim()) { setMessage('Укажите задачу-блокер или внешнюю причину'); return; }
    let saved = createSaved;
    if (saved) another = saved.another;
    createLock.current = true;
    const generation = ++createGeneration.current;
    const current = () => generation === createGeneration.current && createContext.current.screen === 'create' && createContext.current.boardId === createBoardId && !createContext.current.accessLost;
    setCreateAnother(another); setCreateSuccess(undefined); setMessage(''); setCreateAnnouncement('');
    setCreatePending(true);
    try {
      const waitCheckAt = createStatus === 'waiting' && createWaitCheck ? dateInputToIso(createWaitCheck) : null;
      if (createStatus === 'waiting' && createWaitCheck && !waitCheckAt) throw new Error('Проверьте дату проверки');
      const payload = {
        title: title.trim(), description: description.trim() || null, projectId: project || null,
        assigneeUserId: assignee || null, ...deadlinePatch(due), ...assessmentDraft, notifyAssignee, status: createStatus,
        blockerTaskId: createStatus === 'waiting' ? createBlockerId || null : null,
        waitReason: createStatus === 'waiting' && !createBlockerId ? createWaitReason.trim() : null, waitCheckAt
      };
      const serialized = JSON.stringify([createBoardId, payload]);
      if (createRequest.current?.payload !== serialized) createRequest.current = { payload: serialized, id: crypto.randomUUID() };
      const task = saved?.task ?? await api<Task & {notificationWarning?: string}>(`/api/boards/${createBoardId}/tasks`, json('POST', { ...payload, requestId: createRequest.current.id }));
      if (!current()) return;
      if (createImages.length) {
        saved = { task, another }; setCreateSaved(saved); setCreateUncertain(false);
        setMessage('Задача создана. Сохраняем изображения…');
        await saveDraftImages(task.board_id, task.id, createImages, current);
        if (!current()) return;
        setMessage('');
      }
      const receipt = `${task.board_id}:${task.id}`;
      const firstConfirmation = !confirmedCreates.current.has(receipt);
      confirmedCreates.current.add(receipt);
      const presentedTask = presentCreatedTask(task, boards.find((item) => item.id === createBoardId)?.name, projects.find((item) => item.id === project)?.name, members.find((item) => item.id === assignee)?.first_name);
      presentedTask.blocker_title = createTasks.find((item) => item.id === task.blocked_by_task_id)?.title;
      setTasks((current: Task[]) => current.some((item: Task) => item.id === task.id) ? current : [presentedTask, ...current]);
      resetCreateDraft(another);
      setCreateTasks((current) => [presentedTask, ...current]);
      if (firstConfirmation) {
        setCreatedResult({ task: presentedTask, warning: task.notificationWarning });
        setCreateAnnouncement(`Задача создана: ${presentedTask.title}.${task.notificationWarning ? ` ${task.notificationWarning}` : ''}`);
        creationHaptic(hapticEnabled);
        setCreateSuccess({ id: receipt, another });
      } else if (!another) {
        setBoardOverrideId(createBoardId); setTaskLoadState('loading'); setNavigation({ screen: 'tasks' });
      }
    } catch (error) {
      if (!current()) return;
      if (saved) {
        setCreateUncertain(false);
        setMessage(`Задача создана. Не удалось сохранить изображение. ${error instanceof Error ? error.message : 'Ошибка сети.'} Нажмите «Дозагрузить изображения» — новая задача не появится.`);
        return;
      }
      const uncertain = Boolean(createRequest.current) && !(error instanceof ApiError && [400, 401, 403, 404].includes(error.status));
      setCreateUncertain(uncertain);
      setMessage(`${error instanceof Error ? error.message : 'Ошибка'}${uncertain ? '. Повторите отправку, чтобы проверить результат. До подтверждения ввод сохранён и заблокирован.' : ''}`);
    }
    finally { if (current()) { createLock.current = false; setCreatePending(false); } }
  };
  const move = async (task: Task, status: TaskStatus) => {
    if (task.status === status) return;
    const candidateTasks = tasks.filter((item) => item.board_id === task.board_id && item.id !== task.id && item.status !== 'done' && !item.archived_at);
    const blockerAnswer = status === 'waiting'
      ? window.prompt(`Номер задачи-блокера (пусто — внешняя причина)\n${candidateTasks.map((item, index) => `${index + 1}. ${item.title}`).join('\n')}`, '')
      : undefined;
    if (status === 'waiting' && blockerAnswer === null) return;
    const blockerTaskId = blockerAnswer?.trim() ? candidateTasks[Number(blockerAnswer) - 1]?.id : null;
    if (blockerAnswer?.trim() && !blockerTaskId) { setMessage('Выберите номер задачи из списка'); return; }
    const waitReason = status === 'waiting' && !blockerTaskId ? window.prompt('Внешняя причина блокировки')?.trim() : undefined;
    if (status === 'waiting' && !blockerTaskId && !waitReason) return;
    const check = status === 'waiting' ? window.prompt('Дата следующей проверки, YYYY-MM-DD (необязательно)')?.trim() : undefined;
    const waitCheckAt = check ? dateInputToIso(check) : null;
    if (check && !waitCheckAt) { setMessage('Дата проверки: YYYY-MM-DD'); return; }
    const previous = tasks;
    try {
      const update = async (confirmIncompleteChecklist = false) => { await api(`/api/boards/${task.board_id}/tasks/${task.id}`, json('PATCH', { status, blockerTaskId, waitReason, waitCheckAt, expectedVersion: task.version, confirmIncompleteChecklist })); };
      await optimisticUpdate(previous, previous.map((item) => item.id === task.id ? { ...item, status } : item), setTasks, async () => {
        try { await update(); }
        catch (error) {
          if (!(error instanceof ApiError) || error.incompleteChecklist === undefined
            || !window.confirm('В чек-листе остались незавершённые пункты. Всё равно закрыть задачу?')) throw error;
          await update(true);
        }
      });
      if (board) await loadBoard(board.id);
      setMessage(statusDisplayName[status]);
    } catch (error) {
      setMessage(`Статус не изменён: ${error instanceof Error ? error.message : 'Ошибка'}`);
    }
  };
  // Single close path: restores the list snapshot captured at open time (issue #122).
  const closeTaskDetails = () => {
    ++taskScrollSequence.current;
    const restoreTo = listScrollY.current;
    // Commit the list synchronously so the document is tall again before the browser can
    // clamp the scroll position of the short page (issue #122).
    flushSync(() => { setOpenTask(undefined); setCollaboration(undefined); });
    let attempts = 0;
    const restore = () => {
      window.scrollTo({ top: restoreTo });
      if (Math.abs(window.scrollY - restoreTo) <= 1 || ++attempts > 30) return;
      requestAnimationFrame(restore);
    };
    restore();
  };
  const openCollaboration = async (task: Task) => {
    setCreateAnnouncement('');
    // Capture the list position before the DOM switches to the loading/details screen (issue #122).
    listScrollY.current = window.scrollY;
    const openedAt = ++taskScrollSequence.current;
    setOpenTask(task); setCollaboration(undefined); setMessage('');
    try {
      const [nextCollaboration, nextProjects, nextMembers, nextTasks] = await Promise.all([
        api<Collaboration>(`/api/boards/${task.board_id}/tasks/${task.id}/collaboration`),
        api<{projects: Project[]}>(`/api/boards/${task.board_id}/projects?archived=true`),
        api<{members: Member[]}>(`/api/boards/${task.board_id}/members`),
        api<{tasks: Task[]}>(`/api/boards/${task.board_id}/tasks`)
      ]);
      // The user may have closed the card or opened another one while this request was in flight.
      if (openedAt !== taskScrollSequence.current) return;
      taskScroll.current = listScrollY.current;
      setCollaboration(nextCollaboration); setDetailProjects(nextProjects.projects); setDetailMembers(nextMembers.members); setDetailTasks(nextTasks.tasks);
    }
    catch (error) {
      if (openedAt !== taskScrollSequence.current) return;
      closeTaskDetails();
      setMessage(error instanceof Error ? error.message : 'Ошибка');
    }
  };
  const claimFromBacklog = async (task: Task) => {
    if (backlogClaimLock.current || board?.status !== 'active') return;
    backlogClaimLock.current = true;
    setClaimingRow(task.id); setMessage('');
    try {
      const result = await runClaim(() => api<Task>(`/api/boards/${task.board_id}/tasks/${task.id}/claim`, { method: 'POST' }), (status) => status === 409 ? api<Task>(`/api/boards/${task.board_id}/tasks/${task.id}`) : Promise.resolve(null), userId);
      setMessage(result.message);
      if (result.claimed) { const saved = result.task; if (saved) setTasks((current) => current.map((item) => item.id === saved.id ? saved : item)); }
      else if (board) await loadBoard(board.id);
    } finally { backlogClaimLock.current = false; setClaimingRow(undefined); }
  };
  const collaborationAction = async (path: string, options: RequestInit) => {
    if (!openTask) return;
    const generation = taskScrollSequence.current;
    const context = detailContext.current;
    const current = () => generation === taskScrollSequence.current && context === detailContext.current;
    await api(path, options);
    if (!current()) return;
    const next = await api<Collaboration>(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/collaboration`, { signal: options.signal });
    if (!current()) return;
    setCollaboration(next);
    setMessage('Сохранено');
  };
  const addProject = async (event: React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement>) => {
    if (!board) return;
    if (!(event.currentTarget instanceof HTMLFormElement)) { navigate({ screen: 'settings-workspace', boardId: board.id }); return; }
    event.preventDefault();
    if (projectCreateLock.current) return;
    const form = event.currentTarget;
    const name = String(new FormData(form).get('name') ?? '').trim();
    if (!name) return;
    projectCreateLock.current = true;
    setProjectCreatePending(true);
    try {
      if (await action(() => api(`/api/boards/${board.id}/projects`, json('POST', {name})), 'Проект создан')) form.reset();
    } finally {
      projectCreateLock.current = false;
      setProjectCreatePending(false);
    }
  };
  const editProject = async (item: Project) => {
    if (!board) { return; }
    navigate({ screen: 'settings-workspace', boardId: board.id });
  };
  const addRecurrence = async (event: React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement>) => {
    if (!board) return;
    if (!(event.currentTarget instanceof HTMLFormElement)) { navigate({ screen: 'settings-automation', boardId: board.id }); return; }
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const weekdays = String(data.get('weekdays') ?? '').split(',').map(Number).filter((day) => Number.isInteger(day));
    const startDate = String(data.get('startDate'));
    const endDate = String(data.get('endDate'));
    if (!await action(() => api(`/api/boards/${board.id}/recurrences`, json('POST', {
      title: String(data.get('title')), frequency: recurrenceFrequency, localTime: String(data.get('localTime')),
      timezone: String(data.get('timezone')), weekdays: recurrenceFrequency === 'weekdays' || recurrenceFrequency === 'weekly' ? weekdays : undefined,
      dayOfMonth: recurrenceFrequency === 'monthly' ? Number(data.get('dayOfMonth')) : undefined,
      startAt: new Date(`${startDate}T00:00:00`).toISOString(), endAt: endDate ? new Date(`${endDate}T23:59:59`).toISOString() : null,
      projectId: data.get('projectId') || null, assigneeUserId: data.get('assigneeUserId') || null, ...recurrenceAssessment
    })), 'Повтор создан')) return;
    form.reset(); setRecurrenceFrequency('daily'); setRecurrenceProjectId(''); setRecurrenceAssigneeId(''); setRecurrenceAssessment(emptyAssessment);
  };
  const chooseTaskBoard = (boardId: string) => {
    setBacklog(false);
    setBoardOverrideId(undefined);
    setGlobalBoardId(boardId);
    if (boardId !== selectedTaskBoardId) { setFilters(defaultFilters); setFiltersLoadedFor(''); filterLoadVersion.current.boardId = ''; }
    setShowBoardSheet(false);
    setBoardSearch('');
    if (boardId) {
      writeStorage('tasks.globalBoardId', boardId);
      setRecentBoardIds((current) => {
        const next = [boardId, ...current.filter((id) => id !== boardId)].slice(0, 3);
        writeStorage('tasks.recentBoardIds', JSON.stringify(next));
        return next;
      });
    } else removeStorage('tasks.globalBoardId');
  };
  const backlogTasks = tasks.filter((task) => task.board_id === board?.id && isBacklogTask(task) && (!filters.project || task.project_id === filters.project));
  const effectiveFilters = taskFiltersForBoard(filters, board?.id);
  const filteredTasks = !showArchive ? filterTasks(tasks, effectiveFilters, userId) : tasks;
  const filterCount = activeFilterCount(taskView === 'kanban' ? { ...effectiveFilters, status: '' } : effectiveFilters);
  const recentBoards = recentBoardIds.map((id) => boards.find((item) => item.id === id)).filter((item): item is Board => Boolean(item));
  const matchingBoards = boards.filter((item) => item.name.toLocaleLowerCase('ru-RU').includes(boardSearch.trim().toLocaleLowerCase('ru-RU')));
  const setFilter = <K extends keyof TaskFilters>(key: K, value: TaskFilters[K]) => { ++filterEditVersion.current; setFilters((current) => normalizeTaskFilters({ ...current, ...(key === 'scope' ? { assignee: '', unassigned: false } : {}), [key]: value })); };
  const taskCard = (task: Task) => {
    const archiveRestriction = taskArchiveRestriction({ ...task, board_status: board?.status ?? task.board_status }, userId, !task.archived_at);
    return <article
    className={`task ${task.priority === 'urgent' ? 'urgent' : ''} ${task.overdue ? 'overdue' : ''} ${task.wait_check_due ? 'wait-due' : ''} ${!task.assignee_user_id ? 'unassigned' : ''} ${draggedTask === task.id ? 'dragging' : ''}`}
    key={task.id} draggable={Boolean(board && !task.archived_at && !taskStatusRestriction(task))}
    onDragStart={(event) => { setDraggedTask(task.id); event.dataTransfer.setData('text/plain', task.id); }} onDragEnd={() => setDraggedTask(undefined)}>
    <div onClick={() => { if (!board && task.board_id) setNavigation({ screen: 'board', boardId: task.board_id }); }}>
      <span>{task.board_name ?? statusDisplayName[task.status]}</span><strong>{task.title}</strong>
      {task.description && <small>{task.description}</small>}
      <div className="meta">{task.project_name && <small>{task.project_name}</small>}<small>{task.assignee_name ?? 'Без ответственного'}</small>{(task.deadline || task.deadline_date) && <small>{formatTaskDeadline(task)}</small>}<small>{assessmentText(task)}</small></div>
      {task.overdue && <small className="flag">Дедлайн прошёл</small>}{task.wait_check_due && <small className="flag">Пора проверить ожидание</small>}{task.blocker_title ? <small>Блокирует: {task.blocker_title}</small> : task.wait_reason && <small>Внешний блокер: {task.wait_reason}</small>}
    </div>
    {board && <div className="actions"><button onClick={() => openCollaboration(task)}>Открыть</button>{task.archived_at ? <button disabled={Boolean(archiveRestriction)} aria-describedby={archiveRestriction ? `archive-restriction-${task.id}` : undefined} onClick={() => action(() => api(`/api/boards/${task.board_id}/tasks/${task.id}/reopen`, {method: 'POST'}), 'Задача восстановлена')}>Восстановить</button> : <>
      <label className="status-control">Статус<select aria-label={`Статус задачи ${task.title}`} value={task.status} onChange={(event) => void move(task, event.target.value as TaskStatus)}>{statuses.map((status) => <option key={status} value={status}>{statusDisplayName[status]}</option>)}</select></label>
      <button disabled={Boolean(archiveRestriction)} aria-describedby={archiveRestriction ? `archive-restriction-${task.id}` : undefined} onClick={() => action(() => api(`/api/boards/${task.board_id}/tasks/${task.id}`, {method: 'DELETE'}), 'Задача архивирована')}>В архив</button>
    </>}{archiveRestriction && <small id={`archive-restriction-${task.id}`}>{archiveRestriction}</small>}</div>}
  </article>;
  };
  const taskList = () => <div className="task-list">{filteredTasks.map(taskCard)}</div>;
  const initials = (name?: string) => name?.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toLocaleUpperCase('ru-RU') || '—';
  const mainTaskRow = (task: Task) => <article className="main-task-row" data-task-id={task.id} data-priority={task.priority} key={task.id}>
    <input className="task-completion" type="checkbox" checked={task.status === 'done'} disabled={task.status === 'done' || Boolean(taskStatusRestriction(task))} title={taskStatusRestriction(task) ?? undefined} aria-label={`Завершить задачу ${task.title}`} onChange={() => void move(task, 'done')}/>
    <button className="task-summary" onClick={() => void openCollaboration(task)}>
      <strong>{task.title}</strong>
      <div className="task-meta">
        <span>{task.project_name ?? task.board_name ?? 'Без проекта'}</span>
        {(task.deadline || task.deadline_date) && <span className={task.overdue ? 'deadline-overdue' : ''}>{formatTaskDeadline(task)}{task.overdue ? ' · Дедлайн прошёл' : ''}</span>}
        <span className="task-assessment">{assessmentText(task)}</span>
        {task.status === 'waiting' && <Badge tone="blocker">Блокер</Badge>}
        {Boolean(task.checklist_total) && <span>{task.checklist_completed}/{task.checklist_total}</span>}
      </div>
      {task.status === 'waiting' && task.wait_reason && <small className="blocker-reason">{task.wait_reason}</small>}
    </button>
    {task.assignee_name && <Avatar initials={initials(task.assignee_name)} label={`Исполнитель: ${task.assignee_name}`}/>}
  </article>;
  const deadlineGroups = groupTasksByDeadline(filteredTasks);
  const deadlineSections: { id: DeadlineGroup; label: string; icon: IconName }[] = [
    { id: 'overdue', label: 'Просрочено', icon: 'alert' }, { id: 'today', label: 'Сегодня', icon: 'sun' },
    { id: 'upcoming', label: 'Ближайшие', icon: 'clock' }, { id: 'none', label: 'Без срока', icon: 'noDeadline' }
  ];
  const groupedTaskList = () => taskView === 'matrix' || grouping === 'priority' ? <PriorityTasks tasks={filteredTasks} matrix={taskView === 'matrix'} renderTask={mainTaskRow} selected={matrixGroup} onSelect={setMatrixGroup}/> : <div className="grouped-task-list">{grouping === 'deadline'
    ? deadlineSections.map((section) => deadlineGroups[section.id].length > 0 && <section className="task-section" key={section.id}><SectionHeader count={deadlineGroups[section.id].length} tone={section.id}><span className="section-title"><span aria-hidden="true"><Icon name={section.icon}/></span>{section.label}</span></SectionHeader>{deadlineGroups[section.id].map(mainTaskRow)}</section>)
    : groupTasksByProject(filteredTasks).map((group) => <section className="task-section project-section" key={group.id ?? 'none'}><SectionHeader count={group.tasks.length} tone="upcoming">{group.name}</SectionHeader>{group.tasks.map(mainTaskRow)}</section>)
  }</div>;
  const kanbanColumns = Object.fromEntries(statuses.map((status) => [status, filterTasks(tasks, { ...effectiveFilters, status }, userId).sort(compareTaskPriority)])) as Record<TaskStatus, Task[]>;
  const kanbanTaskRow = (task: Task) => <article className={`kanban-task-row status-${task.status}`} data-task-id={task.id} data-priority={task.priority} key={task.id}>
    <button className="task-summary" onClick={() => void openCollaboration(task)}><strong>{task.title}</strong><div className="task-meta"><span>{task.project_name ?? task.board_name ?? 'Без проекта'}</span>{(task.deadline || task.deadline_date) && <span className={task.overdue ? 'deadline-overdue' : ''}>{formatTaskDeadline(task)}{task.overdue ? ' · Дедлайн прошёл' : ''}</span>}<span>{assessmentText(task)}</span>{task.status === 'waiting' && <Badge tone="blocker">Блокер</Badge>}</div></button>
    {task.assignee_name && <Avatar initials={initials(task.assignee_name)} label={`Исполнитель: ${task.assignee_name}`}/>}
    <button className="kanban-status-action" aria-label={`Сменить статус: ${task.title}`} disabled={Boolean(task.archived_at || taskStatusRestriction(task))} title={taskStatusRestriction(task) ?? undefined} onClick={() => setKanbanStatusTask(task)}><span>Сменить статус</span><Icon name="chevron"/></button>
  </article>;
  const mainKanban = <TaskKanban columns={kanbanColumns} status={kanbanStatus} onStatusChange={setKanbanStatus} renderTask={kanbanTaskRow}/>;
  const kanbanStatusSheet = kanbanStatusTask && <Sheet className="task-sheet kanban-status-sheet" title="Статус" onClose={() => setKanbanStatusTask(undefined)}><div className="choice-list" role="radiogroup">{statuses.map((status) => <ChoiceRow key={status} label={statusDisplayName[status]} selected={kanbanStatusTask.status === status} onClick={() => { const task = kanbanStatusTask; setKanbanStatusTask(undefined); void move(task, status); }}/>)}</div><button className="sheet-close secondary" onClick={() => setKanbanStatusTask(undefined)}>Закрыть</button></Sheet>;
  const kanban = () => <div className="kanban" aria-label="Канбан">{statuses.map((status) => <section className="kanban-column" data-status={status} key={status}
    onDragOver={(event) => { const task = tasks.find((item) => item.id === draggedTask); if (task && !taskStatusRestriction(task)) event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); const task = tasks.find((item) => item.id === event.dataTransfer.getData('text/plain')); if (task) void move(task, status); }}>
    <h2>{statusDisplayName[status]} <small>{filteredTasks.filter((task) => task.status === status).length}</small></h2>
    <div className="kanban-tasks">{filteredTasks.filter((task) => task.status === status).map(taskCard)}</div>
  </section>)}</div>;
  const taskControls = board && !showArchive && <><div className="segmented"><button className={filters.scope === 'mine' ? 'active' : ''} onClick={() => setFilter('scope', 'mine')}>Мои</button><button className={filters.scope === 'all' ? 'active' : ''} onClick={() => setFilter('scope', 'all')}>Все</button></div>
    <div className="segmented"><button className={taskView === 'list' ? 'active' : ''} onClick={() => setTaskView('list')}>Список</button><button className={taskView === 'kanban' ? 'active' : ''} onClick={() => setTaskView('kanban')}>Канбан</button></div>
    <input className="search" type="search" value={filters.search} onChange={(event) => setFilter('search', event.target.value)} placeholder="Поиск по названию и описанию"/>
    <button className="secondary" onClick={() => setShowFilterSheet(true)}>Фильтры</button>{filterSheetForBoard()}</>;
  const viewControls = <div className="list-controls">
      <button className={`secondary${taskView === 'matrix' ? ' active' : ''}`} aria-pressed={taskView === 'matrix'} onClick={() => setTaskView('matrix')}>Матрица</button>

      <div className="view-switch" aria-label="Вид задач"><button className={taskView === 'list' ? 'active' : ''} aria-label="Список" aria-pressed={taskView === 'list'} onClick={() => setTaskView('list')}><svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h3v3H5zM11 6h8M5 11h3v3H5zM11 11h8M5 16h3v3H5zM11 16h8"/></svg></button><button className={taskView === 'kanban' ? 'active' : ''} aria-label="Канбан" aria-pressed={taskView === 'kanban'} onClick={() => setTaskView('kanban')}><svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h4v14H5zM10 5h4v14h-4zM15 5h4v14h-4z"/></svg></button></div>
    </div>;
  const closeSearch = () => {
    flushSync(() => { setFilter('search', ''); setSearchExpanded(false); });
    searchTrigger.current?.focus();
  };
  const searchOpen = searchExpanded || Boolean(filters.search);
  const searchControls = <div className={`task-toolbar${searchOpen ? ' search-open' : ''}`}>
      {searchOpen ? <div className="task-search"><Icon name="search"/><input autoFocus={!showFilterSheet} className="search" type="search" value={filters.search} onChange={(event) => setFilter('search', event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closeSearch(); } }} placeholder="Поиск задач" aria-label="Поиск задач"/><button className="icon-button" aria-label="Закрыть поиск и очистить запрос" onClick={closeSearch}><Icon name="close"/></button></div> : <>{viewControls}<button ref={searchTrigger} className="search-trigger icon-button" aria-label="Поиск задач" aria-expanded={false} onClick={() => setSearchExpanded(true)}><Icon name="search"/></button></>}
      <button className="filter-trigger" aria-label="Фильтры" onClick={() => { setFilterChoice(undefined); setShowFilterSheet(true); }}><Icon name="sliders"/>{filterCount > 0 && <span className="filter-count">{filterCount}</span>}</button>
    </div>;
  const scopeTabs = board && !showArchive && <div className="scope-tabs" aria-label="Очередь задач">
    <button aria-pressed={!backlog && filters.scope === 'mine'} onClick={() => { setBacklog(false); setFilter('scope', 'mine'); }}>Мои</button>
    <button aria-pressed={!backlog && filters.scope === 'all'} onClick={() => { setBacklog(false); setFilter('scope', 'all'); }}>Все</button>
    <button aria-pressed={backlog} onClick={() => { setBacklog(true); setShowArchive(false); }}>Бэклог {taskLoadState === 'ready' ? backlogTasks.length : ''}</button>
  </div>;
  const backlogContent = () => <>
    <ActionRow label="Проект" value={projects.find((item) => item.id === filters.project)?.name ?? 'Все проекты'} icon={<Icon name="project"/>} onClick={() => setFilterChoice('project')}/>
    <button className="secondary backlog-paste" disabled={board?.status !== 'active'} onClick={() => { if (!bulkDraft || (bulkDraft.started && bulkDraft.rows?.every((row) => row.task))) setBulkDraft({ boardId: board!.id, boardName: board!.name, projects, project: filters.project, text: '', started: false }); setBulkOpen(true); }}>{bulkDraft && (bulkDraft.text || bulkDraft.rows?.some((row) => !row.task)) ? 'Продолжить список' : 'Вставить список'}</button>
    <h2 className="backlog-heading">На разбор</h2><p className="bulk-context">Без исполнителя · К выполнению</p>
    {taskLoadState === 'loading' ? <Skeleton label="Загрузка общей очереди"/> : taskLoadState === 'error' ? <div className="task-state" role="alert"><p>Нет связи. Очередь не обновилась.</p><button onClick={() => setTaskReload((value) => value + 1)}>Повторить</button></div> : <>
      {!backlogTasks.length && <div className="task-state"><h3>Всё разобрано</h3><p>Здесь появятся новые задачи без исполнителя. Добавьте одну или вставьте готовый список.</p></div>}
      {backlogTasks.map((task) => <article className="backlog-row" data-task-id={task.id} key={task.id}><button className="task-summary" onClick={() => void openCollaboration(task)}><strong>{task.title}</strong><div className="task-meta"><span>{task.project_name ?? task.board_name ?? 'Без проекта'}</span>{(task.deadline || task.deadline_date) && <span className={task.overdue ? 'deadline-overdue' : ''}>{formatTaskDeadline(task)}{task.overdue ? ' · Дедлайн прошёл' : ''}</span>}<span>{assessmentText(task)}</span></div></button><button className="secondary" disabled={board?.status !== 'active' || claimingRow === task.id} onClick={() => void claimFromBacklog(task)}>{claimingRow === task.id ? 'Назначаем…' : 'Взять себе'}</button></article>)}
    </>}
    <p className="bulk-context">Другие статусы — во вкладке «Все».</p>
  </>;
  const taskToolbar = <>{scopeTabs}{!backlog && searchControls}</>;
  const boardSheet = showBoardSheet && <Sheet className="task-sheet board-sheet" title="Выберите доску" onClose={() => setShowBoardSheet(false)}>
    {boards.length > 5 && <input className="sheet-search" type="search" value={boardSearch} onChange={(event) => setBoardSearch(event.target.value)} placeholder="Найти доску" aria-label="Найти доску"/>}
    {!boardSearch && recentBoards.length > 0 && <><h3 className="sheet-label">Недавние</h3><div className="sheet-options">{recentBoards.map((item) => <button key={`recent-${item.id}`} className={item.id === selectedTaskBoardId ? 'selected' : ''} onClick={() => chooseTaskBoard(item.id)}><span>{item.name}</span><small>{boardTypeName(item)}</small></button>)}</div></>}
    <div className="choice-list" role="radiogroup" aria-label="Доски">
      {!boardSearch && <ChoiceRow label="Все доски" detail="Назначенные вам задачи" selected={!selectedTaskBoardId} onClick={() => chooseTaskBoard('')}/>}
      {matchingBoards.map((item) => <ChoiceRow key={item.id} label={item.name} detail={`${boardTypeName(item)}${item.status === 'archived' ? ' · в архиве' : ''}`} selected={item.id === selectedTaskBoardId} onClick={() => chooseTaskBoard(item.id)}/>)}
    </div>
    <button className="secondary" onClick={() => { setShowBoardSheet(false); setPairFlow({}); }}>Создать доску на двоих</button>
    {boards.filter(item => item.chat_root_id === item.id).map(item => <button className="secondary" key={item.id} onClick={() => { setShowBoardSheet(false); setChatFlow(item.id); }}>Доски чата · {item.name}</button>)}
    <button className="sheet-close secondary" onClick={() => setShowBoardSheet(false)}>Закрыть</button>
  </Sheet>;
  function filterSheetForBoard() {
    return showFilterSheet && <TaskFilterSheet filters={effectiveFilters} onChange={value => { ++filterEditVersion.current; setFilters(normalizeTaskFilters(value)); if (!value.search) setSearchExpanded(false); }} boards={boards} board={board} projects={projects} members={members} view={taskView} grouping={grouping} onGrouping={setGrouping}
      onBoard={id => { chooseTaskBoard(id); if (navigation.screen === 'board') navigate({ screen: 'tasks' }); }}
      count={taskView === 'kanban' ? statuses.reduce((total, status) => total + kanbanColumns[status].length, 0) : filteredTasks.length}
      loadState={taskLoadState === 'error' || (board && filterLoadError) ? 'error' : taskLoadState === 'loading' || (board && filtersLoadedFor !== board.id) ? 'loading' : 'ready'} onRetry={() => setTaskReload(value => value + 1)} onClose={() => setShowFilterSheet(false)}/>;
  }
  const filterSheet = filterSheetForBoard();
  const filterChoiceSheet = filterChoice && <Sheet className="task-sheet" title="Проект" onClose={() => setFilterChoice(undefined)}><div className="choice-list" role="radiogroup">{[{ value: '', label: 'Все проекты' }, ...projects.filter(item => !item.archived_at).map(item => ({ value: item.id, label: item.name }))].map(option => <ChoiceRow key={option.value} label={option.label} selected={filters.project === option.value} onClick={() => { setFilter('project', option.value); setFilterChoice(undefined); }}/>)}</div><button className="sheet-close secondary" onClick={() => setFilterChoice(undefined)}>Закрыть</button></Sheet>;
  const createChoiceDefinitions = {
    board: { title: 'Доска', current: createBoardId, options: [{ value: '', label: 'Выберите доску' }, ...boards.filter((item) => item.status === 'active').map((item) => ({ value: item.id, label: item.name }))] },
    project: { title: 'Проект', current: project, options: [{ value: '', label: 'Без проекта' }, ...projects.filter((item) => !item.archived_at).map((item) => ({ value: item.id, label: item.name }))] },
    assignee: { title: 'Исполнитель', current: assignee, options: [{ value: '', label: 'Без ответственного' }, ...members.map((member) => ({ value: member.id, label: member.first_name }))] },
    priority: { title: 'Приоритет', current: priority, options: [{ value: 'normal', label: 'Обычный' }, { value: 'urgent', label: 'Срочный' }] },
    status: { title: 'Статус задачи', current: createStatus, options: statuses.map((value) => ({ value, label: value === 'todo' ? 'К выполнению' : statusDisplayName[value] })) }
  } satisfies Record<CreateChoice, { title: string; current: string; options: { value: string; label: string }[] }>;
  const createChoiceSheet = createChoice && (() => {
    if (createChoice === 'priority') return <PrioritySheet value={assessmentDraft} onApply={setAssessmentDraft} onClose={() => setCreateChoice(undefined)}/>;
    const choice = createChoiceDefinitions[createChoice];
    const choose = (value: string) => {
      if (createChoice === 'board') { setMessage(''); setCreateBoardId(value); setProject(''); setAssignee(''); setNotifyAssignee(false); setCreateBlockerId(''); }
      else if (createChoice === 'project') setProject(value);
      else if (createChoice === 'assignee') { setAssignee(value); if (value !== assignee) setNotifyAssignee(false); }
      else if (createChoice === 'status') { setCreateStatus(value as TaskStatus); if (value === 'waiting') setCreateBlockerOpen(true); }
      else setPriority(value as Task['priority']);
      setCreateChoice(undefined);
    };
    return <Sheet className="task-sheet create-choice-sheet" title={choice.title} onClose={() => setCreateChoice(undefined)}><div className="choice-list" role="radiogroup">{choice.options.map((option) => <ChoiceRow key={option.value} label={option.label} selected={(createChoice === 'status' ? statusChoice : choice.current) === option.value} onClick={() => createChoice === 'status' ? setStatusChoice(option.value as TaskStatus) : choose(option.value)}/>)}</div>{createChoice === 'status' && <><p>Для «Блокера» понадобится причина.</p><button type="button" className="filter-apply" onClick={() => choose(statusChoice)}>Применить</button></>}<button type="button" className="sheet-close secondary" onClick={() => setCreateChoice(undefined)}>Закрыть</button></Sheet>;
  })();

  const resultTask = createdResult && (tasks.find((item) => item.id === createdResult.task.id) ?? createdResult.task);
  let resultReason = '';
  if (resultTask && navigation.screen === 'tasks') {
    if (taskLoadState === 'error') resultReason = 'Список не обновился. Сохранённую задачу можно открыть.';
    else if (taskLoadState === 'ready' && (!board || filtersLoadedFor === board.id)) {
      const outsideBoard = selectedTaskBoardId ? resultTask.board_id !== selectedTaskBoardId : resultTask.assignee_user_id !== userId;
      if (outsideBoard || showArchive || (backlog && !isBacklogTask(resultTask))) resultReason = 'Задача в другом представлении.';
      else if (backlog ? Boolean(filters.project && resultTask.project_id !== filters.project) : !filterTasks([resultTask], taskView === 'kanban' ? { ...effectiveFilters, status: resultTask.status } : effectiveFilters, userId).length) resultReason = 'Задача создана, но скрыта фильтрами';
      else if (!backlog && taskView === 'kanban' && resultTask.status !== kanbanStatus) resultReason = `Задача в другой колонке: «${statusDisplayName[resultTask.status]}».`;
    }
  }
  useEffect(() => {
    if (!createdResult || navigation.screen !== 'tasks' || openTask || taskLoadState !== 'ready' || (board && filtersLoadedFor !== board.id)) return;
    const key = `${createdResult.task.board_id}:${createdResult.task.id}`;
    if (accentedCreates.current.has(key)) return;
    accentedCreates.current.add(key);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (resultReason || motion.matches) return;
    const card = document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(createdResult.task.id)}"]`);
    const accent = card?.animate([{ outline: '3px solid #82B687', outlineOffset: '2px' }, { outline: '3px solid transparent', outlineOffset: '2px' }], { duration: 650, easing: 'ease-out' });
    const reduce = () => { if (motion.matches) accent?.cancel(); };
    motion.addEventListener('change', reduce);
    return () => { accent?.cancel(); motion.removeEventListener('change', reduce); };
  }, [createdResult, navigation.screen, openTask, taskLoadState, board?.id, filtersLoadedFor, resultReason]);
  const dismissResult = () => {
    setCreatedResult(undefined);
    setCreateAnnouncement('');
    document.querySelector<HTMLElement>(navigation.screen === 'create' ? '.create-title textarea' : '.page-header h1')?.focus({ preventScroll: true });
  };
  const createdNotice = createdResult && (!createSuccess || createSuccess.another) && <section className="created-result" aria-label="Результат создания">
    <p><span aria-hidden="true">✓ </span>Задача создана: <strong>{createdResult.task.title}</strong></p>
    {resultReason && <p>{resultReason}</p>}
    {createdResult.warning && <p className="creation-warning">{createdResult.warning}</p>}
    <div className="created-result-actions"><button className="secondary" disabled={createPending || createUncertain} onClick={() => {
      const task = createdResult.task;
      if (!navigate({ screen: 'tasks' })) return;
      setCreatedResult(undefined);
      void openCollaboration(task);
    }}>Открыть</button><button className="icon-button secondary" aria-label="Закрыть подтверждение" onClick={dismissResult}><Icon name="close"/></button></div>
  </section>;

  const pairChanged = (updated?: Board) => {
    if (updated) setBoards((items) => [...items.filter((item) => item.id !== updated.id), updated]);
    else if (pairFlow?.board) setBoards((items) => items.filter((item) => item.id !== pairFlow.board!.id));
    setTasks([]); setOpenTask(undefined); setCollaboration(undefined); setTaskReload((value) => value + 1);
  };
  const openPair = (updated: Board) => {
    pairChanged(updated); setPairFlow(undefined); setPairInvite(''); setBoardOverrideId(updated.id); setNavigation({ screen: 'tasks' }); setFilters({ ...defaultFilters, scope: 'all' });
  };
  if (accessLost) return <main><EnvironmentStatus/><h1>Доступ закрыт</h1><p>Доска удалена или вы больше не участвуете в ней. Задачи и история сохранены.</p><button onClick={() => { setAccessLost(false); setBoardOverrideId(undefined); setNavigation({ screen: 'tasks' }); }}>К моим задачам</button></main>;
  const openChatBoard = async (opened: Board) => {
    await loadBoards(); setChatFlow(''); setChatInvite(''); setShowBoardSheet(false); setBoardOverrideId(opened.id); setTaskReload(value => value + 1); navigate({screen: 'tasks'});
  };
  if (state === 'ready' && chatInvite) return <AppShell message={message} navigation={navigation} navigate={navigate}><ChatInvite token={chatInvite} onJoined={openChatBoard} onClose={() => setChatInvite('')}/></AppShell>;
  if (state === 'ready' && chatFlow) return <AppShell message={message} navigation={navigation} navigate={navigate}><ChatBoards key={chatFlow} boardId={chatFlow} userId={userId} onOpen={openChatBoard} onDeleted={() => { setChatFlow(''); setShowDeletedBoards(true); }} onClose={() => { setChatFlow(''); setTaskReload(value => value + 1); }}/></AppShell>;
  if (state === 'ready' && boardLinkError) return <main><EnvironmentStatus/><section role="alert"><h1>{boardLinkError === 'invalid' ? 'Доска недоступна' : 'Не удалось открыть доску'}</h1><p>{boardLinkError === 'invalid' ? 'Ссылка недействительна или доступ закрыт. Попросите отправителя прислать отдельное приглашение. Если вы уже вступили, попросите владельца проверить ваш доступ.' : 'Не удалось проверить доступ. Повторите вход по этой ссылке или попросите отдельное приглашение.'}</p>{boardLinkError === 'network' && <button onClick={() => setStartupRetry((value) => value + 1)}>Повторить</button>}<button className="secondary" onClick={() => { setBoardLinkError(undefined); setBoardOverrideId(undefined); }}>К моим задачам</button></section></main>;
  if (state === 'ready' && entryPath) return <EntryGuide path={entryPath} onPath={setEntryPath} onClose={() => { setEntryPath(undefined); navigate({ screen: 'tasks' }); }}
    onPersonal={() => { const personal = boards.find((item) => item.type === 'personal'); if (personal) chooseTaskBoard(personal.id); setEntryPath(undefined); navigate({ screen: 'tasks' }); }}
    onPair={() => { setEntryPath(undefined); setPairFlow({}); }}/ >;
  if (state === 'ready' && showDeletedBoards) return <AppShell message={message} navigation={navigation} navigate={navigate}><DeletedBoards
    onChanged={async deleted => { await loadBoards(); setTaskReload(value => value + 1); setMessage(deleted ? 'Доска удалена. Данные сохранены.' : 'Доска восстановлена. Автоматизация и MCP-доступ не включены.'); }}
    onChat={id => { setShowDeletedBoards(false); setChatFlow(id); }} onClose={() => setShowDeletedBoards(false)}/></AppShell>;
  if (state === 'ready' && board?.type === 'chat' && board.status !== 'active' && navigation.screen !== 'settings-workspace' && !openTask && !taskLinkError && !pairInvite && !pairFlow) return <GroupSetup key={board.id} board={board}
    onReady={(updated) => { setBoards((items) => items.map((item) => item.id === updated.id ? { ...item, ...updated } : item)); setBoardOverrideId(updated.id); setNavigation({ screen: 'tasks' }); setTaskReload((value) => value + 1); }}
    onClose={() => { setBoardOverrideId(undefined); navigate(globalBoardId === board.id ? { screen: 'settings-workspace' } : { screen: 'tasks' }); }}/ >;
  if (state === 'ready' && pairInvite) return <PairInvite token={pairInvite} onJoined={openPair} onClose={() => setPairInvite('')}/>;
  if (state === 'ready' && pairFlow) return <PairBoard initialBoard={pairFlow.board} onChanged={pairChanged} onOpen={openPair} onClose={() => { setPairFlow(undefined); setTaskReload((value) => value + 1); }}/ >;
  if (bulkOpen && bulkDraft) return <AppShell message="" navigation={navigation} navigate={navigate} hideNavigation><BulkCreate draft={bulkDraft} onDraft={setBulkDraft}
    onClose={() => { setBulkOpen(false); setBoardOverrideId(bulkDraft.boardId); setBacklog(true); setTaskReload((value) => value + 1); }}
    onCreated={(created, projectId) => { if (activeBoardId.current !== bulkDraft.boardId) return; setTasks((current) => { const ids = new Set(created.map((item) => item.id)); return [...created.map((item) => presentCreatedTask(item, bulkDraft.boardName, bulkDraft.projects.find((project) => project.id === projectId)?.name)), ...current.filter((item) => !ids.has(item.id))]; }); }}/></AppShell>;
  if (claimingTask) return <AppShell message="" navigation={navigation} navigate={navigate} hideNavigation><ClaimTask key={claimingTask.id} task={claimingTask} userId={userId} boardName={boards.find((item) => item.id === claimingTask.board_id)?.name ?? ''}
    onBack={() => { setBoardOverrideId(claimingTask.board_id); setNavigation({ screen: 'tasks' }); setClaimingTask(undefined); setOpenTask(undefined); setCollaboration(undefined); setBacklog(true); }}
    onMine={() => { setBoardOverrideId(claimingTask.board_id); setNavigation({ screen: 'tasks' }); setClaimingTask(undefined); setOpenTask(undefined); setCollaboration(undefined); setBacklog(false); setTaskView('list'); setFilters({ ...defaultFilters, scope: 'mine' }); setTaskReload((value) => value + 1); }}
    onChanged={(changed) => setTasks((current) => changed ? current.map((item) => item.id === changed.id ? changed : item) : current.filter((item) => item.id !== claimingTask.id))}/></AppShell>;
  if (openTask && !collaboration) return <main className="task-details"><EnvironmentStatus/><button className="back" onClick={() => closeTaskDetails()}>← Задачи</button><Skeleton label="Загрузка задачи"/></main>;
  const detailGeneration = taskScrollSequence.current;
  if (openTask && collaboration) return <TaskDetails
    key={`${userId}:${openTask.board_id}:${openTask.id}:${boards.find((item) => item.id === openTask.board_id)?.status}:${Boolean(openTask.archived_at)}`}
    task={openTask} userId={userId} collaboration={collaboration} projects={detailProjects} members={detailMembers}
    readOnly={Boolean(openTask.archived_at) || boards.find((item) => item.id === openTask.board_id)?.status !== 'active'}
    onClaim={boards.find((item) => item.id === openTask.board_id)?.status === 'active' && isBacklogTask(openTask) ? () => setClaimingTask(openTask) : undefined}
    candidateTasks={detailTasks.filter((item) => item.id !== openTask.id && item.status !== 'done' && !item.archived_at)}
    boardName={boards.find((item) => item.id === openTask.board_id)?.name ?? openTask.board_name ?? 'Задача'}
    onBack={() => closeTaskDetails()}
    onConfirmed={(confirmed) => {
      if (detailGeneration !== taskScrollSequence.current) return;
      setTasks((current) => current.map((item) => item.id === confirmed.id ? confirmed : item));
      setOpenTask((current) => current?.id === confirmed.id && current.board_id === confirmed.board_id ? confirmed : current);
    }}
    onSave={async (patch, future, confirmIncompleteChecklist = false, expectedVersion) => {
      const query = future ? '?scope=future' : '';
      const saved = await api<Task & { notificationWarning?: string; seriesUpdateFailed?: boolean }>(`/api/boards/${openTask.board_id}/tasks/${openTask.id}${query}`, json('PATCH', { ...patch, expectedVersion: expectedVersion ?? openTask.version, confirmIncompleteChecklist }));
      // Server-confirmed object becomes the new baseline: no stale local merge, no full
      // board reload per keystroke batch (issue #129).
      const confirmed: Task = { ...saved, checklist_total: openTask.checklist_total, checklist_completed: openTask.checklist_completed };
      if (saved.seriesUpdateFailed) throw new Error('Задачу сохранили, но серию изменить не удалось. Примените к серии ещё раз.');
      if (saved.notificationWarning) setMessage(saved.notificationWarning);
      return confirmed;
    }}
    onArchive={async () => { await api(`/api/boards/${openTask.board_id}/tasks/${openTask.id}`, { method: 'DELETE' }); if (board) await loadBoard(board.id); else setTasks((current) => current.filter((item) => item.id !== openTask.id)); setOpenTask(undefined); setCollaboration(undefined); setMessage('Задача архивирована'); }}
    onChecklistAdd={(text) => collaborationAction(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/checklist`, json('POST', { text }))}
    onChecklistUpdate={(itemId, patch) => collaborationAction(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/checklist/${itemId}`, json('PATCH', patch))}
    onChecklistDelete={(itemId) => collaborationAction(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/checklist/${itemId}`, { method: 'DELETE' })}
    onComment={(body) => collaborationAction(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/comments`, json('POST', { body }))}
    onUrlAttachment={(url) => collaborationAction(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/attachments`, json('POST', { kind: 'url', url }))}
    onFileAttachment={async (file) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try { await collaborationAction(`/api/boards/${openTask.board_id}/tasks/${openTask.id}/attachments/file`, { ...imageUpload(file), signal: controller.signal }); }
      catch (caught) { if (controller.signal.aborted) throw new Error('Загрузка заняла больше 30 секунд.'); throw caught; }
      finally { clearTimeout(timer); }
    }}
  />;
  const previewSchedule = async (schedule: Schedule) => {
    if (!board) return;
    const result = await api<{messages: string[]}>(`/api/boards/${board.id}/publications/${schedule.kind}/preview`, json('POST', schedule));
    setPreview(result.messages.join('\n\n———\n\n'));
  };
  const publicationSettings = board?.type === 'chat' && board.status === 'active' && settingsLoadedFor === board.id && schedules.length ? <Disclosure label="Публикации в чат" icon={<Icon name="send"/>}><div className="publications">{schedules.map((schedule) =>
    <PublicationSetting key={`${userId}:${board.chat_root_id ?? board.id}:${schedule.kind}`} edits={settingsEdits} userId={userId} board={board} schedule={schedule}
      boards={board.chat_root_id ? boards.filter(item => item.chat_root_id === board.chat_root_id) : undefined} readOnly={Boolean(board.chat_root_id) && !canManageChat}
      onConfirmed={(saved) => { if ('kind' in saved && activeBoardId.current === board.id) setSchedules((items) => items.map((item) => item.kind === saved.kind ? saved : item)); }}
      onPreview={(value) => void action(() => previewSchedule(value), 'Предпросмотр готов', false)}/>
  )}{deliveries.map(delivery => <p role="alert" key={delivery.id}>Доставка за {delivery.local_date} не подтверждена. Подтверждено частей: {delivery.sent_parts}{delivery.total_parts !== null ? ` из ${delivery.total_parts}` : ''}. Проверьте сообщения в чате. Автоматического повтора не будет.</p>)}{preview && <pre>{preview}</pre>}</div></Disclosure> : null;

  const frequencyOptions = [{ value: 'daily', label: 'Ежедневно' }, { value: 'weekdays', label: 'По будням' }, { value: 'weekly', label: 'Еженедельно' }, { value: 'monthly', label: 'Ежемесячно' }];
  const projectOptions = [{ value: '', label: 'Без проекта' }, ...projects.filter((item) => !item.archived_at).map((item) => ({ value: item.id, label: item.name }))];
  const assigneeOptions = [{ value: '', label: 'Без ответственного' }, ...members.map((member) => ({ value: member.id, label: member.first_name }))];
  const priorityOptions = [{ value: 'normal', label: 'Обычный' }, { value: 'urgent', label: 'Срочный' }];
  const boardOptions = [{ value: '', label: 'Все доски' }, ...boards.map((item) => ({ value: item.id, label: item.name }))];

  const settingsBoardList = (screen: 'settings-workspace' | 'settings-automation') => <div className="settings-list">{boards.map((item) => <button className="settings-list-row" key={item.id} onClick={() => navigate({ screen, boardId: item.id })}><span><strong>{item.name}</strong><small>{boardTypeName(item)}{item.status === 'frozen' ? ' · заморожена' : item.status === 'archived' ? ' · в архиве' : ''}</small></span><Icon name="chevron"/></button>)}{screen === 'settings-workspace' && <button className="secondary" onClick={() => setPairFlow({})}>Создать доску на двоих</button>}</div>;
  const settingsRoot = <SettingsScreen subtitle="Управление пространством и приложением">
    <p className="settings-label">Разделы</p>
    <div className="settings-root">{settingsSections.map((section) => <button className="settings-card" data-tone={section.id} key={section.id} onClick={() => navigate({ screen: `settings-${section.id}` } as NavigationState)}>
      <span className="settings-card-icon" aria-hidden="true">{section.id === 'account' ? initials(profileName) : <Icon name={section.id}/>}</span>
      <span className="settings-card-copy"><strong>{section.title}</strong><small>{section.description}</small><span>{section.id === 'workspace' ? `${countLabel(boards.length, 'доска', 'доски', 'досок')}${settingsCounts ? ` · ${countLabel(settingsCounts.projects, 'проект', 'проекта', 'проектов')}` : ''}` : section.id === 'automation' ? settingsCounts ? `${countLabel(settingsCounts.automations, 'активный сценарий', 'активных сценария', 'активных сценариев')}` : 'Сценарии по доскам' : profileName}</span></span>
      <Icon name="chevron"/>
    </button>)}</div>
    <div className="settings-footer"><img className="brand-wordmark" src="/brand/tasca-ru-green.svg" alt="Таска"/><p>Создано kAIros</p>Версия 0.1 · <button className="link" onClick={() => setEntryPath('help')}>Помощь</button></div>
  </SettingsScreen>;
  const workspaceSettings = <SettingsScreen title={board?.name ?? 'Рабочее пространство'} subtitle={board ? 'Доска, проекты и участники' : 'Доски, проекты и участники'} icon="workspace" onBack={() => navigate({ screen: 'settings' })}>
    {!board && <button className="secondary" onClick={() => setShowDeletedBoards(true)}>Удалённые доски</button>}
    {board?.type === 'pair' && <ActionRow label="Доступ" value={board.status === 'archived' ? 'Доска в архиве' : 'Доска на двоих'} onClick={() => setPairFlow({ board })}/>}
    {board?.chat_root_id && <ActionRow label="Доски этого чата" value="Общие участники и направления" onClick={() => setChatFlow(board.chat_root_id!)}/>}
    {board && ['pair', 'chat'].includes(board.type) && ['active', 'archived'].includes(board.status) && <BoardEntryAction key={board.id} boardId={board.id}/>}
    {!board ? settingsBoardList('settings-workspace') : <fieldset className="settings-groups readonly-fields" disabled={board.status === 'archived' || board.status === 'frozen'}>
      <section className="settings-group" data-tone="board"><h2><Icon name="board"/>Доска</h2>{(board.role === 'owner' || board.role === 'admin') ? <NameSetting key={`${userId}:${board.id}`} edits={settingsEdits} userId={userId} board={board}
        onConfirmed={(saved) => { if ('id' in saved) setBoards((items) => items.map((item) => item.id === saved.id ? { ...item, ...saved } : item)); }}/> : <p>{board.name}</p>}<small>{board.type === 'chat' ? 'Права администратора Telegram проверяются при изменении чат-доски.' : board.type === 'pair' ? 'Приглашениями и архивом управляет владелец.' : 'Личное рабочее пространство.'}</small></section>
      <section className="settings-group" data-tone="project"><h2><Icon name="project"/>Проекты</h2>{settingsLoadedFor === board.id && projects.filter((item) => !item.archived_at).map((item) => <NameSetting key={`${userId}:${board.id}:${item.id}`} edits={settingsEdits} userId={userId} board={board} project={item}
        onConfirmed={(saved) => { if ('id' in saved && activeBoardId.current === board.id) setProjects((items) => items.map((value) => value.id === saved.id ? saved : value)); }}><button className="secondary" type="button" onClick={() => void action(() => api(`/api/boards/${board.id}/projects/${item.id}`, json('PATCH', {archived: true})), 'Проект архивирован')}>В архив</button></NameSetting>)}<form className="settings-form inline-form" onSubmit={(event) => void addProject(event)}><input aria-label="Название нового проекта" name="name" placeholder="Новый проект" maxLength={120} required/><button disabled={projectCreatePending}>{projectCreatePending ? 'Добавляем…' : 'Добавить'}</button></form></section>
      <section className="settings-group" data-tone="assignee"><h2><Icon name="assignee"/>Участники</h2><div className="member-list">{members.map((member) => <div key={member.id}><Avatar initials={initials(member.first_name)} label={member.first_name}/><span><strong>{member.first_name}</strong><small>{member.username ? `@${member.username}` : 'Telegram'}</small></span></div>)}</div></section>
    </fieldset>}
    {board && board.type !== 'personal' && <BoardDeletionAction key={`deletion:${board.id}`} boardId={board.id} onChanged={async deleted => {
      await loadBoards(); setBoardOverrideId(undefined); setTasks([]); setProjects([]); setMembers([]);
      setNavigation({screen: 'settings-workspace'}); setTaskReload(value => value + 1); setMessage(deleted ? 'Доска удалена. Данные сохранены.' : 'Доска восстановлена. Автоматизация и MCP-доступ не включены.');
    }}/>}
  </SettingsScreen>;
  const automationSettings = <SettingsScreen title={board?.name ?? 'Автоматизация'} subtitle={board ? 'Повторения, публикации и уведомления' : 'Выберите доску для настройки'} icon="automation" onBack={() => navigate({ screen: 'settings' })}>
    {!board ? settingsBoardList('settings-automation') : <fieldset className="settings-groups readonly-fields" disabled={board.status !== 'active'}>
      <section className="settings-group"><h2><Icon name="automation"/>Повторения</h2><form className="settings-form" onSubmit={(event) => void addRecurrence(event)}>
        <label>Название задачи<input name="title" maxLength={200} required/></label><ChoiceAction label="Период" value={recurrenceFrequency} options={frequencyOptions} icon={<Icon name="automation"/>} onChange={(value) => setRecurrenceFrequency(value as Recurrence['frequency'])}/>
        <div className="settings-field-grid">{(recurrenceFrequency === 'weekdays' || recurrenceFrequency === 'weekly') && <label>Дни недели (0–6)<input name="weekdays" defaultValue={recurrenceFrequency === 'weekdays' ? '1,2,3,4,5' : String(new Date().getDay())} pattern="[0-6](,[0-6])*" required/></label>}{recurrenceFrequency === 'monthly' && <label>День месяца<input name="dayOfMonth" type="number" min="1" max="31" defaultValue={new Date().getDate()} required/></label>}
        <label>Время<input name="localTime" type="time" defaultValue="09:00" required/></label></div><label>Часовой пояс<input name="timezone" defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} required/></label><div className="settings-field-grid"><label>Дата начала<input name="startDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label><label>Дата окончания<input name="endDate" type="date"/></label></div>
        <ChoiceAction label="Проект" name="projectId" value={recurrenceProjectId} options={projectOptions} icon={<Icon name="project"/>} onChange={setRecurrenceProjectId}/><ChoiceAction label="Исполнитель" name="assigneeUserId" value={recurrenceAssigneeId} options={assigneeOptions} icon={<Icon name="assignee"/>} onChange={setRecurrenceAssigneeId}/><PriorityField value={recurrenceAssessment} onChange={setRecurrenceAssessment}/><button>Добавить повтор</button>
      </form>{recurrences.filter((item) => !item.archived_at).map((item) => <div className="automation-row" key={item.id}><span><strong>{item.title}</strong><small>{item.frequency} · {item.local_time}</small></span><button className="secondary" onClick={() => void action(() => api(`/api/boards/${board.id}/recurrences/${item.id}`, json('PATCH', {paused: !item.paused_at})), item.paused_at ? 'Повтор включён' : 'Повтор приостановлен')}>{item.paused_at ? 'Включить' : 'Пауза'}</button></div>)}</section>
      {publicationSettings}<section className="settings-group"><h2><Icon name="alert"/>Уведомления</h2><p>Уведомление исполнителю выбирается при назначении задачи. Новых глобальных типов уведомлений пока нет.</p></section>
    </fieldset>}
  </SettingsScreen>;
  const accountSettings = <SettingsScreen title="Аккаунт" subtitle="Профиль и личные параметры" icon="assignee" onBack={() => navigate({ screen: 'settings' })}><div className="settings-groups"><section className="settings-group account-profile"><Avatar initials={initials(profileName)} label={profileName}/><span><strong>{profileName}</strong>{profileUsername && <small>{profileUsername}</small>}</span></section><section className="settings-group"><h2><Icon name="sliders"/>Личные параметры</h2><div className="settings-form"><ChoiceAction label="Группировка задач" value={grouping} options={[{ value: 'deadline', label: 'По срокам' }, { value: 'project', label: 'По проектам' }]} icon={<Icon name="sliders"/>} onChange={(value) => setGrouping(value as typeof grouping)}/><ChoiceAction label="Обычная доска" value={globalBoardId} options={boardOptions} icon={<Icon name="board"/>} onChange={chooseTaskBoard}/>
    <label className="checkbox"><input type="checkbox" checked={hapticEnabled} onChange={(event) => {
      const enabled = event.target.checked;
      setHapticEnabled(enabled);
      setMessage(writeStorage('tasks.creationHaptic', enabled ? 'on' : 'off') ? '' : 'Настройка действует до закрытия приложения: не удалось сохранить на устройстве.');
    }}/>Виброотклик при создании задачи</label><small>Мягкий однократный отклик, если его поддерживает Telegram на устройстве.</small>
  </div></section><ActionRow label="Подключения" value="Доступ к задачам из AI-клиентов" icon={<Icon name="external"/>} onClick={()=>navigate({screen:'settings-connections'})}/></div></SettingsScreen>;

  if (state === 'outside') return <Landing/>;
  if (state === 'error') return <main><EnvironmentStatus/><section role="alert"><h1>Не удалось войти</h1><p>{message || 'Закройте приложение и откройте его снова через бота.'}</p></section></main>;
  if (state === 'loading') return <main><EnvironmentStatus/><Skeleton label="Загрузка приложения"/></main>;
  if (taskLinkError) return <main><EnvironmentStatus/><section role="alert"><p className="eyebrow">ОШИБКА {taskLinkError}</p><h1>{taskLinkError === 403 ? 'Нет доступа к задаче' : 'Задача не найдена'}</h1><p>{taskLinkError === 403 ? 'У вас нет доступа к доске этой задачи.' : 'Ссылка повреждена или задача больше недоступна.'}</p><button onClick={() => { setTaskLinkError(undefined); setBoardOverrideId(undefined); }}>К задачам</button></section></main>;
  if (navigation.screen === 'settings') return <AppShell message={message} navigation={navigation} navigate={navigate}>{settingsRoot}</AppShell>;
  if (navigation.screen === 'settings-workspace') return <AppShell message={message} navigation={navigation} navigate={navigate}>{workspaceSettings}</AppShell>;
  if (navigation.screen === 'settings-automation') return <AppShell message={message} navigation={navigation} navigate={navigate}>{automationSettings}</AppShell>;
  if (navigation.screen === 'settings-account') return <AppShell message={message} navigation={navigation} navigate={navigate}>{accountSettings}</AppShell>;
  if (navigation.screen === 'settings-connections') return <McpConnections navigate={navigate}/>;
  if (navigation.screen === 'tasks') return <AppShell message={message} announcement={createAnnouncement} navigation={navigation} navigate={navigate}><TasksScreen boardName={board?.name ?? 'Все доски'} onSelectBoard={() => setShowBoardSheet(true)}>
    {createdNotice}
    {board?.type === 'pair' && <><ActionRow label="Доступ" value={board.status === 'archived' ? 'Доска в архиве' : 'Доска на двоих'} onClick={() => setPairFlow({ board })}/>{board.status === 'archived' && <p className="notice">Доска в архиве. Задачи и история доступны только для чтения.</p>}</>}
    {taskToolbar}{backlog && board ? backlogContent() : <>{taskLoadState === 'loading' ? <Skeleton label="Загрузка задач"/> : taskLoadState === 'error' ? <div className="task-state" role="alert"><p>Не удалось загрузить задачи.</p><button onClick={() => setTaskReload((value) => value + 1)}>Повторить</button></div> : taskView === 'kanban' ? mainKanban : groupedTaskList()}{taskLoadState === 'ready' && taskView === 'list' && !filteredTasks.length && (board?.status === 'active' && !tasks.length ? <section className="task-state"><h2>Начните с первой задачи.</h2><p>Добавьте задачу или вставьте список. Исполнителя можно выбрать позже.</p><button onClick={() => navigate({ screen: 'create' })}>Добавить задачу</button><button className="secondary" onClick={() => { setBulkDraft({ boardId: board.id, boardName: board.name, projects, project: '', text: '', started: false }); setBulkOpen(true); }}>Вставить список</button></section> : <p className="task-state">{tasks.length ? 'Задач по этим условиям нет.' : 'Назначенных задач пока нет.'}</p>)}</>}{boardOverrideId && <p className="context-note">Открыта доска по ссылке; ваш обычный выбор не изменён.</p>}{boardSheet}{filterSheet}{filterChoiceSheet}{kanbanStatusSheet}</TasksScreen></AppShell>;
  if (navigation.screen === 'create') return <AppShell message="" announcement={createAnnouncement} navigation={navigation} navigate={navigate} hideNavigation><CreateScreen boardName={boards.find((item) => item.id === createBoardId)?.name ?? 'Все доски'} onClose={() => navigate(createOrigin)} onSelectBoard={() => { if (!createLock.current && !createUncertain && !createSaved && !(createSuccess && !createSuccess.another)) setCreateChoice('board'); }}>
    {message && <p className="app-message create-message" role="status">{message}</p>}
    {createdNotice}
    <form onSubmit={(event) => { event.preventDefault(); void create(); }}><fieldset className="create-screen-form" disabled={createPending || createUncertain || Boolean(createSaved) || Boolean(createSuccess && !createSuccess.another)}>
      <div className="create-writing"><label className="create-title"><span>Что нужно сделать?</span><textarea autoFocus value={title} onChange={(event) => { setTitle(event.target.value); if (createSuccess?.another) setCreateSuccess(undefined); }} maxLength={200} rows={2} required placeholder="Название задачи"/></label><label className="create-description">Описание<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} placeholder="Детали, ссылки, ожидаемый результат"/></label>
        <CreateImages images={createImages} onAdd={addCreateImages} onRemove={(id) => setCreateImages((images) => images.filter((image) => image.id !== id))} locked={createPending || createUncertain || Boolean(createSaved)}/>
      </div>
      <div className="create-fields">
        <ActionRow label="Проект" value={projects.find((item) => item.id === project)?.name ?? 'Без проекта'} icon={<Icon name="project"/>} disabled={!createBoardId} onClick={() => setCreateChoice('project')}/>
        <ActionRow label="Исполнитель" value={members.find((item) => item.id === assignee)?.first_name ?? 'Без ответственного'} icon={<Icon name="assignee"/>} disabled={!createBoardId} onClick={() => setCreateChoice('assignee')}/>
        <DeadlineField value={due} onChange={setDue} disabled={createPending}/>
        <ActionRow label="Статус" value={createStatus === 'todo' ? 'К выполнению' : statusDisplayName[createStatus]} icon={<Icon name="tasks"/>} disabled={createPending} onClick={() => { setStatusChoice(createStatus); setCreateChoice('status'); }}/>
        {createStatus === 'waiting' && <ActionRow label="Причина блокера" value={createTasks.find((item) => item.id === createBlockerId)?.title ?? (createWaitReason || 'Укажите причину')} onClick={() => setCreateBlockerOpen(true)}/>}
        <ActionRow label="Доска" value={boards.find((item) => item.id === createBoardId)?.name ?? 'Выберите доску'} icon={<Icon name="board"/>} onClick={() => setCreateChoice('board')}/>
      </div>
      <Disclosure key={createReset} label="Дополнительно" icon={<Icon name="sliders"/>}><div className="create-additional-fields"><ActionRow label="Приоритет" value={assessmentText(assessmentDraft)} onClick={() => setCreateChoice('priority')}/><label className="checkbox"><input type="checkbox" checked={notifyAssignee} disabled={!assignee} onChange={(event) => setNotifyAssignee(event.target.checked)}/> Уведомить исполнителя</label></div></Disclosure>
      <p className="create-additional-hint">Приоритет и уведомление исполнителя</p>
    </fieldset><div className={`create-action${createSaved ? ' create-recovery-action' : ''}`}>{createSaved ? <>
      <button type="submit" disabled={createPending}>{createPending ? 'Сохраняем изображения…' : 'Дозагрузить изображения'}</button>
      <button type="button" className="secondary" disabled={createPending} onClick={finishWithoutImages}>Оставить задачу без дозагрузки</button>
    </> : <><CreateButton label="Создать задачу" pending={createPending && !createAnother} success={Boolean(createSuccess && !createSuccess.another)} disabled={createPending || !title.trim() || !createBoardId || Boolean(createSuccess && !createSuccess.another)}/><CreateButton label="Создать и добавить ещё" pending={createPending && createAnother} success={Boolean(createSuccess?.another)} type="button" className="secondary" disabled={createPending || !title.trim() || !createBoardId || Boolean(createSuccess && !createSuccess.another)} onClick={() => void create(true)}/></>}</div></form>
    {createChoiceSheet}
    {createBlockerOpen && <Sheet className="task-sheet create-blocker-sheet" title="Причина блокера" onClose={() => setCreateBlockerOpen(false)}>
      <p>{title}</p><div className="choice-list" role="radiogroup" aria-label="Тип блокера">
        <ChoiceRow label="Внешняя причина" selected={blockerKind === 'external'} onClick={() => { setBlockerKind('external'); setCreateBlockerId(''); }}/>
        <ChoiceRow label="Другая задача" selected={blockerKind === 'task'} onClick={() => { setBlockerKind('task'); setCreateWaitReason(''); }}/>
      </div>
      {blockerKind === 'external' ? <label>Что мешает начать?<textarea aria-label="Внешняя причина" value={createWaitReason} maxLength={1000} onChange={(event) => setCreateWaitReason(event.target.value)}/></label> : <>
        <input type="search" aria-label="Найти задачу-блокер" placeholder="Найти задачу" value={blockerSearch} onChange={(event) => setBlockerSearch(event.target.value)}/>
        <div className="choice-list" role="radiogroup" aria-label="Задача-блокер">{createTasks.filter((item) => item.status !== 'done' && !item.archived_at && item.title.toLocaleLowerCase('ru').includes(blockerSearch.toLocaleLowerCase('ru'))).map((item) => <ChoiceRow key={item.id} label={item.title} selected={createBlockerId === item.id} onClick={() => setCreateBlockerId(item.id)}/>)}</div>
        {!createTasks.some((item) => item.status !== 'done' && !item.archived_at) && <p>Доступных задач-блокеров нет. Укажите внешнюю причину.</p>}
      </>}
      <label>Дата проверки<input type="date" value={createWaitCheck} onChange={(event) => setCreateWaitCheck(event.target.value)}/></label>
      <small>Причина будет видна участникам доски.</small>
      <button type="button" className="filter-apply" disabled={!createBlockerId && !createWaitReason.trim()} onClick={() => setCreateBlockerOpen(false)}>Подтвердить блокер</button>
      <button type="button" className="sheet-close secondary" onClick={() => setCreateBlockerOpen(false)}>Назад</button>
    </Sheet>}
  </CreateScreen></AppShell>;
  if (board) return <AppShell message={message} navigation={navigation} navigate={navigate}><button className="back" onClick={() => navigate({ screen: 'tasks' })}>← Задачи</button><header><p className="eyebrow">{board.type === 'chat' ? 'ЧАТ-ДОСКА' : 'ЛИЧНАЯ ДОСКА'}</p><h1>{board.name}</h1></header>{publicationSettings}{board.status === 'frozen' ? <p className="notice">Бот больше не в чате. Данные сохранены, действия заморожены.</p> : board.status === 'draft' ? <section><p>Завершите настройку, чтобы команда начала работу.</p><button onClick={activate}>Активировать</button></section> : <><section className="recurrences"><div className="project-row"><strong>Повторы</strong><button className="secondary" onClick={addRecurrence}>Добавить повтор</button></div>{recurrences.map((item) => <article className="recurrence" key={item.id}><span>{item.frequency} · {item.local_time} · {item.timezone}</span><strong>{item.title}</strong>{item.next_occurrence_at && <small>Следующий: {new Date(item.next_occurrence_at).toLocaleString('ru-RU')}</small>}<div className="actions">{!item.archived_at && <button onClick={() => action(() => api(`/api/boards/${board.id}/recurrences/${item.id}`, json('PATCH', {paused: !item.paused_at})), item.paused_at ? 'Повтор продолжен' : 'Повтор на паузе')}>{item.paused_at ? 'Продолжить' : 'Пауза'}</button>}<button onClick={() => action(() => api(`/api/boards/${board.id}/recurrences/${item.id}`, json('PATCH', {archived: true})), 'Повтор архивирован')}>В архив</button></div></article>)}</section><div className="project-row"><div>{projects.map((item) => <span key={item.id}><button className="link" onClick={() => item.archived_at ? action(() => api(`/api/boards/${board.id}/projects/${item.id}`, json('PATCH', {archived: false})), 'Проект восстановлен') : editProject(item)}>{item.name}{item.archived_at ? ' · восстановить' : ''}</button>{!item.archived_at && <button className="link" onClick={() => action(() => api(`/api/boards/${board.id}/projects/${item.id}`, json('PATCH', {archived: true})), 'Проект архивирован')}>×</button>}</span>)}</div><button className="secondary" onClick={addProject}>+ Проект</button></div><button className="secondary" onClick={() => { const next = !showArchive; setShowArchive(next); void loadBoard(board.id, next); }}>{showArchive ? 'Только активные' : 'Показать архив'}</button>{taskControls}{taskView === 'kanban' && !showArchive ? kanban() : taskList()}{!filteredTasks.length && <p>{filters.search ? 'Ничего не найдено.' : 'Задач в этом срезе пока нет.'}</p>}</>}{board.type === 'chat' && board.status !== 'frozen' && <button className="secondary" onClick={() => action(async () => { const result = await api<{url: string}>(`/api/boards/${board.id}/invites`, {method: 'POST'}); await navigator.clipboard.writeText(result.url); }, 'Ссылка скопирована', false)}>Скопировать приглашение</button>}</AppShell>;
  const boardList = <div className="board-list">{boards.map((item) => <button className="board" key={item.id} onClick={() => { setMessage(''); setNavigation({ screen: 'board', boardId: item.id }); }}><span>{item.type === 'chat' ? 'ЧАТ' : 'ЛИЧНАЯ'}{item.status === 'frozen' ? ' · ЗАМОРОЖЕНА' : ''}</span><strong>{item.name}</strong><small>{item.type === 'chat' ? 'Командное пространство' : 'Только ваши задачи'}</small></button>)}</div>;
  return <AppShell message={message} navigation={navigation} navigate={navigate}><SettingsScreen>{boardList}</SettingsScreen></AppShell>;
}
const fixture = new URLSearchParams(location.search).get('fixture');
createRoot(document.getElementById('root')!).render(<React.StrictMode>{fixture === 'foundation' ? <FoundationFixture/> : isHqEntry(location.pathname, startParamFrom(location.search, window.Telegram?.WebApp?.initDataUnsafe?.start_param)) ? <HqScreen/> : <App/>}</React.StrictMode>);
