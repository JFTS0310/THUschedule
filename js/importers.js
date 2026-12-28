// 匯入：學校課表、Excel、網頁存檔、備份、老師名單、舊版文字檔
import { DAYS, DEPT_CODE, DEPT_REQ, PERIODS, PERIOD_INDEX, SCHOOL_DATA, SEMESTERS } from './constants.js';
import { confirmDialog, el, openDialog, toast } from './dom.js';
import { applySchool, blockText, compareSchool, composeName, fromSchool, localGroups, matchTitle, parseName, parseSchoolTime } from './model.js';
import { store } from './store.js';
import { loadXlsx } from './xlsx.js';

const pickFile = accept => new Promise(resolve => {
    el('input', { type: 'file', accept, onchange: event => resolve(event.target.files[0]) }).click();
});

const semesterName = () => `${store.year}-${store.semester}`;

// ---------- 學校課表 ----------

export async function importSchool() {
    const semester = semesterName();
    toast('讀取學校課表中');
    let data;
    try {
        const response = await fetch(`${SCHOOL_DATA}${store.year}${store.semester}.json`, { cache: 'no-cache' });
        if (response.status === 404) {
            toast(`還沒有 ${semester} 的學校課表。學校公布後會自動更新，請過幾天再試。`, { error: true });
            return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = await response.json();
    } catch (error) {
        toast(`學校課表讀取失敗：${error.message}`, { error: true });
        return;
    }
    const items = data.courses.filter(course => course.dept === DEPT_CODE).map(fromSchool);
    await reviewChanges(items, `學校的 ${semester} 電機系課表`, `學校資料更新於 ${data.updated}`);
}

/** 列出差異，勾選後才套用 */
async function reviewChanges(items, source, note = '', short = '學校') {
    const { changes, extra } = compareSchool(store.courses, store.schedule, store.semester, items);
    const boxes = new Map();
    const row = (change, text, checked = true) => {
        const box = el('input', { type: 'checkbox', checked });
        boxes.set(change, box);
        const { item } = change;
        const label = item.classFilter !== 'all' ? `（${item.classFilter} 班）` : '';
        return el('label.change', {}, box, el('span', {}, el('b', {}, `${item.title}${label}`), `　${item.teachers.join('、')}`, el('small', {}, text)));
    };
    const times = blocks => blocks.map(block => `${blockText(block)}${block.room ? ` ${block.room}` : ''}`).join('、') || '沒有排時間';
    const section = (kind, title, describe, checked) => {
        const list = changes.filter(change => change.kind === kind);
        return list.length > 0 && el('section', {}, el('h3', {}, `${title}（${list.length}）`), list.map(change => row(change, describe(change), checked)));
    };
    const same = changes.filter(change => change.kind === 'same').length;
    const sections = [
        section('time', '時間不同', ({ group, item }) => `現在 ${times(group.blocks)} → ${short} ${times(item.blocks)}`),
        section('room', '教室不同', ({ item }) => `改成 ${times(item.blocks)}`),
        section('new', '這裡還沒有的課', ({ item }) => `${times(item.blocks)}，放在${['', '大一', '大二', '大三', '大四／碩士'][item.grade]}`),
        section('stopped', '學校已停開，勾選會刪除', ({ item }) => `${item.stopped} 停開`, false),
    ];
    const body = el('div.form', {},
        el('p.muted', {}, `${note}${note ? '。' : ''}${same} 門課一樣，不用改。`),
        sections.some(Boolean) ? sections : el('p', {}, '沒有需要更新的地方。'),
        extra.length > 0 && el('details', {}, el('summary', {}, `這裡有、對方沒有的課（${extra.length}），不會更動`),
            el('p.inline-list', {}, extra.map(group => el('span', {}, `${parseName(group.courses[0]).title}　${group.teachers.join('、')}`)))));
    const answer = await openDialog({
        title: `比對${source}`,
        className: 'medium',
        sticky: true,
        body,
        buttons: boxes.size ? [{ label: '取消', value: null }, { label: '套用勾選的項目', kind: 'primary', value: true }] : [{ label: '好', value: null }],
    });
    if (!answer) return;
    const chosen = changes.filter(change => boxes.get(change)?.checked);
    if (!chosen.length) { toast('沒有勾選任何項目'); return; }
    store.edit(() => {
        const next = applySchool(store.courses, store.schedule, store.semester, chosen);
        store.courses = next.courses;
        store.schedule = next.schedule;
        chosen.filter(({ item }) => item.color).forEach(({ item }) => { store.colors[item.teachers[0]] = item.color; });
    });
    toast(`已更新 ${chosen.length} 門課`, { action: '復原', onAction: () => store.undo() });
}

// ---------- Excel ----------

const HEADERS = {
    name: /課程名稱|科目|課名/, teacher: /教師|老師(?!顏色)/, time: /時間|節次|星期/, room: /教室|地點/, credit: /學分|節數/,
    semester: /學期/, type: /屬性|必選修/, color: /顏色/, grade: /^課表年級/, class: /班級|系所|備註|限制|^年級|對象/,
};

/** 把表格的一列轉成和學校課表一樣的格式 */
export function rowsToItems(rows, semester) {
    const headerIndex = rows.findIndex(row => row.some(cell => HEADERS.name.test(cell)) && row.some(cell => HEADERS.teacher.test(cell)));
    if (headerIndex < 0) throw new Error('找不到標題列，要有「課程名稱」「教師」「時間」');
    const headers = rows[headerIndex].map(cell => String(cell ?? '').trim());
    const column = Object.fromEntries(Object.entries(HEADERS).map(([key, pattern]) => [key, headers.findIndex(header => pattern.test(header))]));
    if (column.time < 0) throw new Error('找不到「時間」或「節次」欄');
    const cell = (row, key) => (column[key] < 0 ? '' : String(row[column[key]] ?? '').trim());
    // 「時間地點」同時符合時間和教室，這時教室寫在中括號裡
    const separateRoom = column.room >= 0 && column.room !== column.time;

    return mergeRows(rows.slice(headerIndex + 1).filter(row => cell(row, 'name') && cell(row, 'teacher')).map(row => {
        const raw = cell(row, 'name').replace(/^\d{4}\s*-?\s*/, '');
        const typeText = `${cell(row, 'type')} ${raw}`;
        const type = /必修|\(必\)/.test(typeText) && !/必選修/.test(typeText) ? 'required' : /選修|\(選\)/.test(typeText) ? 'elective' : 'none';
        const digits = text => ['一', '二', '三', '四'].reduce((result, char, index) => result.replaceAll(`大${char}`, index + 1), text);
        const classText = digits(headers.map((header, index) => (HEADERS.class.test(header) ? String(row[index] ?? '') : '')).join(' '));
        const classFilter = /([AB])\s*班/.exec(raw)?.[1] || /電機系\d([AB])/.exec(classText)?.[1] || 'all';
        const grade = /[1-4]/.exec(digits(cell(row, 'grade')))?.[0] || /[1-4]/.exec(classText.split('碩')[0])?.[0] || (/碩/.test(classText) ? 4 : 1);
        const semesterText = cell(row, 'semester');
        const blocks = parseSchoolTime(cell(row, 'time').replace(/星期|週/g, ''), separateRoom ? cell(row, 'room') : '');
        return {
            title: raw.replace(/^(必修|選修)-?/, '').replace(/\s*\([必選]\)/g, '').replace(/\s*[AB]\s*班$/, '').trim(),
            teachers: cell(row, 'teacher').split(/[,，、/]/).map(name => name.trim()).filter(Boolean),
            type,
            independent: /獨立/.test(typeText),
            grade: Number(grade),
            // 自己匯出的檔案才分得出「限制年級」和「排在哪個年級」
            ...(column.grade >= 0 && { allowedGrades: [1, 2, 3, 4].filter(item => classText.includes(item)) }),
            idFilter: /單號/.test(classText) ? 'odd' : /雙號/.test(classText) ? 'even' : 'all',
            classFilter,
            blocks,
            periods: blocks.length ? blocks.reduce((sum, block) => sum + block.to - block.from + 1, 0) : Math.min(PERIODS.length, parseInt(cell(row, 'credit'), 10) || 3),
            semester: /全/.test(semesterText) ? 3 : /下|^2$/.test(semesterText) ? 2 : /上|^1$/.test(semesterText) ? 1 : semester,
            color: /^#[0-9a-f]{6}$/i.test(cell(row, 'color')) ? cell(row, 'color') : '',
            stopped: '',
        };
    }));
}

/** 同一門課分好幾列寫時間，收成一筆 */
function mergeRows(items) {
    const merged = new Map();
    for (const item of items) {
        const key = JSON.stringify([matchTitle(item.title, item.classFilter), item.classFilter, item.idFilter, item.semester, [...item.teachers].sort()]);
        const same = merged.get(key);
        if (!same) {
            merged.set(key, { ...item });
        } else if (item.blocks.length) {
            same.blocks = [...same.blocks, ...item.blocks].sort((a, b) => a.day - b.day || a.from - b.from);
            same.periods += item.periods;
        }
    }
    return [...merged.values()];
}

async function readSheet(file) {
    const XLSX = await loadXlsx();
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, defval: '' });
}

/** 學校系所課程網頁的存檔 */
export function pageToRows(html) {
    const page = new DOMParser().parseFromString(html, 'text/html');
    return [...page.querySelectorAll('table')].map(table => [...table.querySelectorAll('tr')].map(row => [...row.children].map(cell => cell.textContent.replace(/\s+/g, ' ').trim())))
        .find(rows => rows.length > 1 && rows.some(row => row.some(cell => HEADERS.name.test(cell)))) || [];
}

export async function importFile() {
    const file = await pickFile('.xlsx,.xls,.csv,.html,.htm,.json,.txt');
    if (!file) return;
    try {
        if (/\.(xlsx?|csv)$/i.test(file.name)) { await importRows(await readSheet(file), file.name); return; }
        const text = (await file.text()).replace(/^\uFEFF/, '');
        if (/\.html?$/i.test(file.name)) { await importRows(pageToRows(text), file.name); return; }
        if (file.name === 'teachers.txt') { importTeachers(text); return; }
        if (text.trim().startsWith('{') && /"(courses|schedule)_\d+"/.test(text)) { await importBackup(JSON.parse(text)); return; }
        if (/\.json$/i.test(file.name)) { importRooms(JSON.parse(text)); return; }
        await importLegacy(text);
    } catch (error) {
        console.error(error);
        toast(`匯入失敗：${error instanceof SyntaxError ? '檔案內容不完整' : error.message}`, { error: true });
    }
}

async function importRows(rows, name) {
    const items = rowsToItems(rows, store.semester);
    if (!items.length) throw new Error('裡面沒有課程');
    const mode = await openDialog({
        title: `匯入 ${name}`,
        className: 'small',
        sticky: true,
        body: el('p', {}, `讀到 ${items.length} 門課。要和現在的課表比對，還是清空 ${store.year} 學年重新建立？`),
        buttons: [{ label: '取消', value: null }, { label: '清空再匯入', value: 'replace', kind: 'danger' }, { label: '比對後更新', value: 'compare', kind: 'primary' }],
    });
    if (mode === 'compare') {
        const here = items.filter(item => [3, store.semester].includes(item.semester));
        if (!here.length) throw new Error(`裡面沒有${SEMESTERS[store.semester]}的課，請先切換學期`);
        await reviewChanges(here, name, here.length < items.length ? `只比對${SEMESTERS[store.semester]}的 ${here.length} 門課` : '', '檔案');
    }
    if (mode === 'replace') {
        store.edit(() => {
            const keep = store.courses.filter(course => course.isDeptReq);
            const ids = new Set(keep.map(course => course.id));
            const schedule = Object.fromEntries(Object.entries(store.schedule).map(([key, list]) => [key, list.filter(id => ids.has(id))]).filter(([, list]) => list.length));
            const next = applySchool(keep, schedule, store.semester, items.map(item => ({ kind: 'new', item })));
            store.courses = next.courses;
            store.schedule = next.schedule;
            items.filter(item => item.color).forEach(item => { store.colors[item.teachers[0]] = item.color; });
        });
        toast(`已匯入 ${items.length} 門課，校必修保留`, { action: '復原', onAction: () => store.undo() });
    }
}

/** { 任意鍵: { course_name, classroom } }，只更新教室 */
function importRooms(data) {
    const rooms = new Map(Object.values(data).filter(item => item?.course_name && item.classroom).map(item => [matchTitle(item.course_name), item.classroom]));
    if (!rooms.size) throw new Error('看不出這是什麼檔案');
    let count = 0;
    store.edit(() => {
        store.courses = store.courses.map(course => {
            const parsed = parseName(course);
            const room = rooms.get(matchTitle(parsed.title));
            if (!room || room === parsed.room) return course;
            count += 1;
            return { ...course, name: composeName({ ...parsed, type: course.courseType, room }) };
        });
    });
    toast(`已更新 ${count} 筆教室`);
}

// ---------- 備份與名單 ----------

async function importBackup(data) {
    const years = Object.keys(data).filter(key => /^courses_\d+$/.test(key) && data[key]?.length).map(key => `${key.slice(8)} 學年 ${data[key].length} 筆`);
    if (!await confirmDialog('還原備份？', `備份裡有${years.join('、') || '空的資料'}。現在所有學年的資料都會被換掉，而且不能復原，建議先下載一份備份。`, '還原', 'danger')) return;
    store.load(data, { dirty: true });
    toast('已還原備份');
}

export function parseTeachers(text) {
    const categories = {};
    let category = '未分類';
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/).map(item => item.trim()).filter(Boolean)) {
        const title = /^[[【](.*?)[\]】]$/.exec(line);
        if (title) category = title[1].trim();
        else (categories[category] ??= []).includes(line) || categories[category].push(line);
    }
    return categories;
}

function importTeachers(text) {
    const categories = parseTeachers(text);
    store.edit(() => { store.categories = categories; });
    toast(`已更新老師名單，共 ${Object.values(categories).flat().length} 位`);
}

/** 網站資料夾裡的 teachers.txt 有更新時才套用，不會蓋掉在畫面上匯入的名單 */
export async function loadTeacherList() {
    const response = await fetch('teachers.txt', { cache: 'no-cache' }).catch(() => null);
    if (!response?.ok) return;
    const text = await response.text();
    if (text === localStorage.getItem('teachersTxt')) return;
    const categories = parseTeachers(text);
    if (!Object.keys(categories).length) return;
    localStorage.setItem('teachersTxt', text);
    store.categories = categories;
    store.persist();
}

// ---------- 舊版文字檔 ----------

/** 舊格式：課名|老師|年級 星期一/3,4;…|年級|類別|獨立必修|學期，後面接 [TEACHER_META] */
export function parseLegacy(text) {
    const result = { courses: [], schedule: {}, colors: {}, textColors: {}, availability: {} };
    let mode = 'courses';
    let serial = Date.now();
    for (const line of text.trim().replace(/^\{|\}$/g, '').split('\n').map(item => item.trim()).filter(Boolean)) {
        if (/^\[(COLORS|TEACHER_META)\]$/.test(line)) { mode = 'teachers'; continue; }
        const cells = line.split('|').map(cell => cell.trim());
        if (cells.length < 2) continue;
        if (mode === 'teachers') {
            const [name, color, slots, ink] = cells;
            result.colors[name] = color;
            if (slots) result.availability[name] = slots.split(';');
            if (ink) result.textColors[name] = ink;
            continue;
        }
        const [name, teacher, time = '', grades = '', type = 'none', independent = '0', semester = '3'] = cells;
        const segments = time.split(';').map(item => /^(\d+)\s+星期([一二三四五六日])\/(.+)$/.exec(item.trim())).filter(Boolean)
            .map(([, grade, day, periods]) => periods.split(',').map(period => period.trim()).map(period => (period === '4.5' ? 'N' : period)).filter(period => period in PERIOD_INDEX)
                .map(period => `${DAYS.indexOf(day) + 1}-${grade}-${period}`));
        const required = teacher === DEPT_REQ;
        const base = {
            name, teacher, allowedGrades: grades ? grades.split(';').map(Number) : [], courseType: type || 'none',
            isIndependent: required || independent === '1', semester: required ? 3 : Number(semester) || 3, ...(required && { isDeptReq: true, isLocked: true }),
        };
        const pieces = required ? [segments.flat()] : segments.length ? segments : [[]];
        const parentId = pieces.length > 1 ? String(serial += 1) : null;
        pieces.forEach((keys, index) => {
            const id = String(serial += 1);
            result.courses.push({ ...base, id, isSplit: Boolean(parentId), ...(parentId && { parentId, name: `${name}(${index + 1})` }), periods: keys.length || 3 });
            keys.forEach(key => (result.schedule[key] ??= []).push(id));
        });
    }
    return result;
}

async function importLegacy(text) {
    const data = parseLegacy(text);
    if (!data.courses.length) throw new Error('看不出這是什麼檔案');
    if (!await confirmDialog('匯入舊版課表？', `讀到 ${data.courses.length} 筆課程，會換掉 ${store.year} 學年現在的 ${localGroups(store.courses, store.schedule, store.semester).length} 門課。`, '匯入', 'danger')) return;
    store.edit(() => {
        store.courses = data.courses;
        store.schedule = data.schedule;
        Object.assign(store.colors, data.colors);
        Object.assign(store.textColors, data.textColors);
        Object.assign(store.availability, data.availability);
    });
    toast('已匯入舊版課表', { action: '復原', onAction: () => store.undo() });
}
