export const ICONS = {
    // Navigation / Sidebar
    DASHBOARD: 'dashboard',
    APPOINTMENTS: 'calendar_month',
    PATIENTS: 'groups',
    INSURANCES: 'monitor_heart',
    RENTALS: 'domain',
    REQUESTS: 'assignment',
    DOCUMENTS: 'folder_open',
    DOCTORS: 'medical_services',
    FINANCES: 'payments',
    REPORTS: 'assessment',
    LOGS: 'history_edu',
    USERS: 'manage_accounts',
    INSTITUTIONS: 'account_balance',
    CONFIG: 'settings',
    PROFILE: 'person',
    SPREADSHEETS: 'table_chart',
    LANGUAGE: 'language',
    LOGOUT: 'logout',
    EXPAND_MORE: 'expand_more',
    EXPAND_LESS: 'expand_less',
    TIME: 'schedule',
    FISCAL: 'receipt_long',
    MESSAGES: 'chat',
    GOOGLE: 'public',
    BOOK: 'menu_book',

    // Stats / Dashboard
    STATS: 'analytics',
    TODAY: 'calendar_today',
    WEEK: 'view_week',
    MONTH: 'date_range',
    GROWTH: 'trending_up',
    NEW: 'auto_awesome',
    FLARE: 'flare',
    CALENDAR_TODAY: 'calendar_today',
    BAR_CHART: 'bar_chart',

    // Actions
    ADD: 'add',
    ADD_CIRCLE: 'add_circle',
    EDIT: 'edit',
    EDIT_NOTE: 'edit_note',
    DELETE: 'delete',
    DELETE_FOREVER: 'delete_forever',
    DELETE_SWEEP: 'delete_sweep',
    SAVE: 'save',
    SEARCH: 'search',
    SEND: 'send',
    SYNC: 'sync',
    PRINT: 'print',
    CLOSE: 'close',
    CANCEL: 'cancel',
    COPY: 'content_copy',
    CHECK: 'check',
    DONE_ALL: 'done_all',
    REJECT: 'block',
    RESTORE: 'restore',
    VIEW_LIST: 'view_list',
    VIEW: 'visibility',
    LINK: 'link',
    OPEN_IN_NEW: 'open_in_new',

    // Status / Medical
    PENDING: 'timer',
    COMPLETED: 'task_alt',
    ARRIVED: 'meeting_room',
    CONFIRMED: 'check_circle',
    VIRTUAL: 'videocam',
    PRESCRIPTION: 'medication',
    HISTORY: 'history',
    LICENSE: 'badge',
    CERTIFICATE: 'verified',
    WARNING: 'warning',
    INFO: 'info',
    NOTES: 'notes',
    CHAT: 'chat',
    NOTIFICATIONS: 'notifications_active',
    SMARTPHONE: 'smartphone',
    PHONE: 'call',
    MAIL: 'mail',
    MAP: 'map',
    ARROW_BACK: 'arrow_back',
    ARROW_FORWARD: 'arrow_forward',
    FIRST_PAGE: 'first_page',
    LAST_PAGE: 'last_page',
    CHEVRON_LEFT: 'chevron_left',
    CHEVRON_RIGHT: 'chevron_right',
    DOWNLOAD: 'file_download',
};

/**
 * Escala única de tamaños de ícono. Cada valor mapea a un token CSS
 * `--icon-size-<size>` en styles/variables.css.
 */
export const ICON_SIZES = ['xs', 'sm', 'md', 'lg', 'xl', 'hero'];

/**
 * Tonos semánticos de ícono. `inherit` toma el color del texto que lo rodea.
 */
export const ICON_TONES = ['inherit', 'muted', 'primary', 'accent', 'success', 'warning', 'danger', 'info'];
