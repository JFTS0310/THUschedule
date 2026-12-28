// N 是中午那一節，學校課表寫成 B，舊資料也有寫成 4.5 的
export const PERIODS = [
    { id: '1', label: '1', start: '08:10', end: '09:00' },
    { id: '2', label: '2', start: '09:10', end: '10:00' },
    { id: '3', label: '3', start: '10:20', end: '11:10' },
    { id: '4', label: '4', start: '11:20', end: '12:10' },
    { id: 'N', label: 'B', start: '12:10', end: '13:00' },
    { id: '5', label: '5', start: '13:10', end: '14:00' },
    { id: '6', label: '6', start: '14:10', end: '15:00' },
    { id: '7', label: '7', start: '15:20', end: '16:10' },
    { id: '8', label: '8', start: '16:20', end: '17:10' },
    { id: '9', label: '9', start: '17:20', end: '18:10' },
];
export const PERIOD_INDEX = Object.fromEntries(PERIODS.map((period, index) => [period.id, index]));

export const DAYS = ['一', '二', '三', '四', '五', '六', '日'];
export const GRADES = { 1: '大一', 2: '大二', 3: '大三', 4: '大四／碩士' };
export const SEMESTERS = { 1: '上學期', 2: '下學期', 3: '全學年' };
export const TYPES = { required: '必修', elective: '選修', none: '不標示' };
export const YEARS = [114, 115, 116, 117, 118, 119, 120];

export const DEPT_REQ = '校必修';
export const NO_TEACHER = '未指定';

export const SOFT_COLORS = ['#FFB3BA', '#BAE1FF', '#FFFFBA', '#BAE1BA', '#FFD7BA', '#E1BAFF', '#BAE1E1', '#FFE1BA', '#FFB3D9', '#B3E5FF', '#C8E6C9', '#FFE0B2', '#F8BBD0', '#D1C4E9', '#B2DFDB'];

export const DEFAULT_DEPT_REQ = [
    ...[1, 2, 3, 4, 5].map(day => ({ name: '勞作', grade: 1, days: [day], periods: ['5'], sem: 3 })),
    { name: '英文', grade: 1, days: [1, 3], periods: ['3', '4'], sem: 3 },
    { name: '英文', grade: 2, days: [5], periods: ['1', '2'], sem: 2 },
    { name: '國文', grade: 1, days: [5], periods: ['8', '9'], sem: 3 },
    { name: '體育', grade: 1, days: [3], periods: ['1', '2'], sem: 3 },
    { name: '體育', grade: 2, days: [4], periods: ['5', '6'], sem: 3 },
];

export const EVENT_PLACES = { 晤談時間: '教師辦公室', 產學會議: '線上/系辦會議室', 研究生會議: '系辦會議室', 其他: '' };

// 電機系在學校系統的代碼，課程資料由 THUwU_EE 每天更新
export const DEPT_CODE = '360';
export const SCHOOL_DATA = 'https://jfts0310.github.io/THUwU_EE/course-data/';

// GitHub Pages 上按「編輯」用的密碼，只是避免誤按，看原始碼就看得到。NAS 的密碼在 config.php
export const EDIT_PASSWORD = '33900';
