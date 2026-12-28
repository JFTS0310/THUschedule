// 排課資料。鍵名和舊版、schedule_data.json 完全相同，所以新舊資料可以互通
import { DEFAULT_DEPT_REQ, DEPT_REQ, PERIOD_INDEX, SOFT_COLORS } from './constants.js';
import { teachersOf } from './model.js';

const TEACHER_KEYS = ['teacherColors', 'teacherTextColors', 'teacherAvailability', 'teacherEvents', 'teacherCategories'];
const SHARED_KEY = new RegExp(`^(courses|schedule|${TEACHER_KEYS.join('|')})_`);
const DEFAULT_SETTINGS = { sat: false, sun: false, wd: [true, true, true, true], we: [true, true, true, true], currentSemester: 1, enableSplitTeacherSelection: true, enableNas: true };
const HISTORY = 50;

const isMap = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function read(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

class Store extends EventTarget {
    constructor() {
        super();
        this.db = {};
        for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (SHARED_KEY.test(key)) this.db[key] = read(key);
        }
        this.settings = { ...DEFAULT_SETTINGS, ...(isMap(read('settings')) ? read('settings') : {}) };
        this.collapsed = new Set(read('collapsedTeachers') || []);
        this.year = Number(read('lastActiveYear')) || null;
        this.meta = read('syncMeta') || { base: 0, dirty: false };
        this.editing = false;
        this.open();
    }

    get hasData() { return Object.keys(this.db).some(key => key.startsWith('courses_') && this.db[key]?.length); }
    get semester() { return Number(this.settings.currentSemester) || 1; }
    get courses() { return this.db[`courses_${this.year}`]; }
    set courses(value) { this.db[`courses_${this.year}`] = value; }
    get schedule() { return this.db[`schedule_${this.year}`]; }
    set schedule(value) { this.db[`schedule_${this.year}`] = value; }
    get colors() { return this.db.teacherColors_global; }
    get textColors() { return this.db.teacherTextColors_global; }
    get availability() { return this.db.teacherAvailability_global; }
    get events() { return this.db.teacherEvents_global; }
    get categories() { return this.db.teacherCategories_global; }
    set categories(value) { this.db.teacherCategories_global = value; }
    get deptReq() { return read('deptReqData') || DEFAULT_DEPT_REQ; }
    set deptReq(value) { if (value) write('deptReqData', value); else localStorage.removeItem('deptReqData'); }

    course(id) { return this.courses.find(course => course.id === id); }

    /** 整理目前學年的資料，並重新開始記錄復原步驟 */
    open(year = this.year) {
        const years = Object.keys(this.db).filter(key => /^courses_\d+$/.test(key) && this.db[key]?.length).map(key => Number(key.slice(8)));
        this.year = year || Math.max(114, ...years);
        this.courses = Array.isArray(this.courses) ? this.courses.map(cleanCourse) : [];
        this.schedule = cleanSchedule(this.schedule, new Set(this.courses.map(course => course.id)));
        for (const name of TEACHER_KEYS) {
            // 早期版本每個學年各存一份，補進共用的那份
            const merged = {};
            Object.keys(this.db).filter(key => key.startsWith(`${name}_`) && key !== `${name}_global` && isMap(this.db[key]))
                .forEach(key => Object.assign(merged, name === 'teacherCategories' ? {} : this.db[key]));
            this.db[`${name}_global`] = { ...merged, ...(isMap(this.db[`${name}_global`]) ? this.db[`${name}_global`] : {}) };
        }
        this.history = [this.#snapshot()];
        this.position = 0;
    }

    #snapshot() {
        return JSON.stringify([this.courses, this.schedule, ...TEACHER_KEYS.map(name => this.db[`${name}_global`])]);
    }

    #recall(step) {
        this.position += step;
        const [courses, schedule, ...teachers] = JSON.parse(this.history[this.position]);
        this.courses = courses;
        this.schedule = schedule;
        TEACHER_KEYS.forEach((name, index) => { this.db[`${name}_global`] = teachers[index]; });
        this.#commit();
    }

    get canUndo() { return this.editing && this.position > 0; }
    get canRedo() { return this.editing && this.position < this.history.length - 1; }
    undo() { if (this.canUndo) this.#recall(-1); }
    redo() { if (this.canRedo) this.#recall(1); }

    /** 改資料一律走這裡：change 裡直接改 store，結束後存檔、記錄復原步驟 */
    edit(change) {
        if (!this.editing) return;
        change();
        for (const name of new Set(this.courses.flatMap(teachersOf))) {
            if (name !== DEPT_REQ && !this.colors[name]) this.colors[name] = SOFT_COLORS[Object.keys(this.colors).length % SOFT_COLORS.length];
        }
        const snapshot = this.#snapshot();
        if (snapshot === this.history[this.position]) return;
        this.history = [...this.history.slice(0, this.position + 1), snapshot].slice(-HISTORY);
        this.position = this.history.length - 1;
        this.#commit();
    }

    #commit() {
        this.meta.dirty = true;
        this.persist();
        this.dispatchEvent(new Event('change'));
    }

    persist() {
        Object.entries(this.db).forEach(([key, value]) => write(key, value));
        write('syncMeta', this.meta);
        this.persistView();
    }

    /** 學年、學期、顯示欄位是每台裝置自己的，不算修改資料 */
    persistView() {
        write('settings', this.settings);
        write('collapsedTeachers', [...this.collapsed]);
        write('lastActiveYear', this.year);
    }

    setView(changes) {
        Object.assign(this.settings, changes);
        this.persistView();
        this.dispatchEvent(new Event('view'));
    }

    setYear(year) {
        this.open(year);
        this.persistView();
        this.dispatchEvent(new Event('view'));
    }

    /** 整包資料，給 NAS 同步和備份檔用 */
    serialize() {
        return { settings: this.settings, collapsedTeachers: [...this.collapsed], lastActiveYear: this.year, ...this.db };
    }

    /** 換成另一包資料（NAS、公布的課表、備份檔） */
    load(data, { base = this.meta.base, dirty = false } = {}) {
        const first = !this.hasData;
        Object.keys(this.db).forEach(key => localStorage.removeItem(key));
        this.db = Object.fromEntries(Object.entries(data).filter(([key]) => SHARED_KEY.test(key)));
        if (first) {
            this.settings = { ...DEFAULT_SETTINGS, ...(isMap(data.settings) ? data.settings : {}) };
            this.collapsed = new Set();
        }
        this.meta = { base, dirty };
        this.open(first ? Number(data.lastActiveYear) || null : this.year);
        this.persist();
        this.dispatchEvent(new Event('change'));
    }

    /** 和另一包資料的課程、排課是不是一樣 */
    sameAs(data) {
        const pick = source => {
            const years = Object.keys(source).filter(key => /^courses_\d+$/.test(key)).map(key => key.slice(8)).sort();
            return JSON.stringify(years.map(year => {
                const courses = (source[`courses_${year}`] || []).map(cleanCourse);
                const schedule = cleanSchedule(source[`schedule_${year}`], new Set(courses.map(course => course.id)));
                return courses.length ? [year, courses.map(course => JSON.stringify(Object.entries(course).sort())).sort(), Object.keys(schedule).sort().map(key => [key, [...schedule[key]].sort()])] : null;
            }).filter(Boolean));
        };
        return pick(this.db) === pick(data);
    }
}

function cleanCourse(course) {
    return { ...course, id: String(course.id), periods: Number(course.periods) || 1, semester: Number(course.semester) || 3, allowedGrades: Array.isArray(course.allowedGrades) ? course.allowedGrades : [] };
}

/** 去掉已經不存在的課、空的格子，4.5 節改成 N */
export function cleanSchedule(schedule, ids) {
    const clean = {};
    if (!isMap(schedule)) return clean;
    for (const [key, list] of Object.entries(schedule)) {
        const [day, grade, raw] = key.split('-');
        const period = raw === '4.5' ? 'N' : raw;
        if (!(period in PERIOD_INDEX) || !Array.isArray(list)) continue;
        const alive = list.map(String).filter(id => ids.has(id));
        if (!alive.length) continue;
        const target = `${day}-${grade}-${period}`;
        clean[target] = [...new Set([...(clean[target] || []), ...alive])];
    }
    return clean;
}

export const store = new Store();
