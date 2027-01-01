// 排課規則：不碰畫面，方便測試
// schedule 的格式是 { '星期-年級-節次': [課程 id, …] }
import { DAYS, DEPT_REQ, NO_TEACHER, PERIODS, PERIOD_INDEX } from './constants.js';

// ---------- 課程欄位 ----------

/** 課名把屬性、教室、分段都寫在一起，例如「電子學(Ⅰ) (必) [H103](2)」 */
export function parseName(course) {
    let title = course.name || '';
    const room = /\[([^\]]*)\]/.exec(title)?.[1].trim() || '';
    title = title.replace(/\[[^\]]*\]/g, ' ');
    let part = '';
    const suffix = /\s*\((\d+)\)\s*$/.exec(title);
    if (suffix && (course.parentId || !/專討|專題/.test(title))) {
        part = suffix[1];
        title = title.slice(0, suffix.index);
    }
    title = title.replace(/\s*\([必選]\)\s*$/, '').replace(/\s+/g, ' ').trim();
    return { title, room, part };
}

export function composeName({ title, type, room, part }) {
    const mark = { required: ' (必)', elective: ' (選)' }[type] || '';
    return `${title}${mark}${room ? ` [${room}]` : ''}${part ? `(${part})` : ''}`;
}

export const teachersOf = course => (course.teacher || '').split(',').map(name => name.trim()).filter(Boolean);

/** 舊資料把 A、B 班存在 idFilter */
export function groupsOf(course) {
    const legacy = ['A', 'B'].includes(course.idFilter);
    return {
        classFilter: legacy ? course.idFilter : course.classFilter || 'all',
        idFilter: legacy ? 'all' : course.idFilter || 'all',
    };
}

export function groupLabel(course) {
    const { classFilter, idFilter } = groupsOf(course);
    return [classFilter !== 'all' && `${classFilter} 班`, { odd: '單號', even: '雙號' }[idFilter]].filter(Boolean).join('、');
}

export const inSemester = (course, semester) => Number(course.semester || 3) === 3 || Number(course.semester) === Number(semester);

const sameTerm = (a, b) => inSemester(a, b.semester || 3) || Number(b.semester || 3) === 3;

// ---------- 課表格子 ----------

export const slotKey = (day, grade, index) => `${day}-${grade}-${PERIODS[index].id}`;

export function readSlot(key) {
    const [day, grade, period] = key.split('-');
    return { day: Number(day), grade: Number(grade), index: PERIOD_INDEX[period] };
}

export const slotsOf = (schedule, id) => Object.keys(schedule).filter(key => schedule[key].includes(id));

export function addSlots(schedule, id, keys) {
    for (const key of keys) {
        const list = schedule[key] ||= [];
        if (!list.includes(id)) list.push(id);
    }
}

export function removeSlots(schedule, id, keys = Object.keys(schedule)) {
    for (const key of keys) {
        if (!schedule[key]) continue;
        schedule[key] = schedule[key].filter(other => other !== id);
        if (!schedule[key].length) delete schedule[key];
    }
}

/** 一門課在課表上的區塊，連續的節次併成一塊 */
export function blocksOf(schedule, id) {
    const slots = slotsOf(schedule, id).map(readSlot).sort((a, b) => a.day - b.day || a.grade - b.grade || a.index - b.index);
    const blocks = [];
    for (const { day, grade, index } of slots) {
        const last = blocks[blocks.length - 1];
        if (last && last.day === day && last.grade === grade && last.to === index - 1) last.to = index;
        else blocks.push({ day, grade, from: index, to: index });
    }
    return blocks;
}

export const keysOf = ({ day, grade, from, to }) => Array.from({ length: to - from + 1 }, (_, i) => slotKey(day, grade, from + i));

/** 某天某年級那一欄的排版：重疊的課分到不同欄，右邊有空位就佔滿 */
export function layoutColumn(courses, schedule, day, grade) {
    const blocks = courses.flatMap(course => blocksOf(schedule, course.id)
        .filter(block => block.day === day && block.grade === grade)
        .map(block => ({ ...block, course })));
    blocks.sort((a, b) => a.from - b.from || b.to - a.to);
    const ends = [];
    for (const block of blocks) {
        let track = ends.findIndex(end => end < block.from);
        if (track < 0) track = ends.length;
        ends[track] = block.to;
        block.track = track;
    }
    const tracks = Math.max(1, ends.length);
    for (const block of blocks) {
        const right = blocks.filter(other => other.track > block.track && other.from <= block.to && other.to >= block.from).map(other => other.track);
        block.span = Math.min(tracks, ...right) - block.track;
    }
    return { blocks, tracks };
}

// ---------- 衝堂 ----------

/** 比對課名用：去掉（校）、空白，全形轉半形，Ⅰ 變成 I */
export function matchTitle(title, classFilter = 'all') {
    let text = title.normalize('NFKC').replace(/[〈《「【<]/g, '(').replace(/[〉》」】>]/g, ')')
        .replace(/\(校\)/g, '').replace(/必修-?|選修-?/g, '').replace(/[\s-]/g, '').toUpperCase();
    if (classFilter !== 'all' && text.endsWith(classFilter)) text = text.slice(0, -1);
    return text;
}

const sameTitle = (a, b) => matchTitle(parseName(a).title) === matchTitle(parseName(b).title);
const isRealRoom = room => /\d/.test(room);

function studentsSplit(a, b) {
    const [x, y] = [groupsOf(a), groupsOf(b)];
    const differ = key => x[key] !== 'all' && y[key] !== 'all' && x[key] !== y[key];
    return differ('classFilter') || differ('idFilter');
}

/**
 * 兩門課排在同一時間會有什麼問題。
 * hard 不能放；其他的是提醒，可以照樣放。
 */
export function clashBetween(a, b, sameGrade) {
    if (a.id === b.id || !sameTerm(a, b)) return null;
    if (a.parentId && a.parentId === b.parentId) return { hard: true, kind: '重疊', text: '同一門課的兩段不能排在同一時間' };
    if (sameGrade && (a.isIndependent || b.isIndependent) && !studentsSplit(a, b)) {
        return { hard: true, kind: '必修', text: `${parseName(b).title}和這門課不能同時（獨立必修）` };
    }
    // 同名又同老師，當作併班上課
    const shared = teachersOf(a).filter(name => teachersOf(b).includes(name) && name !== DEPT_REQ && name !== NO_TEACHER);
    const merged = shared.length && sameTitle(a, b) && !studentsSplit(a, b);
    if (merged) return null;
    if (shared.length) return { hard: false, kind: '老師', text: `${shared.join('、')}這時要上${parseName(b).title}` };
    const room = parseName(a).room;
    if (isRealRoom(room) && room === parseName(b).room) return { hard: false, kind: '教室', text: `${room} 這時有${parseName(b).title}` };
    return null;
}

/** 把 course 放到 keys 會遇到的問題，同樣的只列一次，嚴重的在前面 */
export function checkPlacement(courses, schedule, course, keys) {
    const byId = new Map(courses.map(item => [item.id, item]));
    const found = new Map();
    for (const key of keys) {
        const { day, grade, index } = readSlot(key);
        for (const other of [1, 2, 3, 4]) {
            for (const id of schedule[slotKey(day, other, index)] || []) {
                const clash = byId.has(id) && clashBetween(course, byId.get(id), other === grade);
                if (clash) found.set(clash.text, clash);
            }
        }
    }
    return [...found.values()].sort((a, b) => b.hard - a.hard);
}

/** 整張課表的衝堂清單 */
export function listClashes(courses, schedule, semester) {
    const visible = new Map(courses.filter(course => inSemester(course, semester)).map(course => [course.id, course]));
    const byTime = new Map();
    for (const [key, ids] of Object.entries(schedule)) {
        const { day, grade, index } = readSlot(key);
        const time = `${day}-${index}`;
        if (!byTime.has(time)) byTime.set(time, []);
        ids.filter(id => visible.has(id)).forEach(id => byTime.get(time).push({ course: visible.get(id), day, grade, index }));
    }
    const found = new Map();
    for (const items of byTime.values()) {
        items.forEach((a, i) => items.slice(i + 1).forEach(b => {
            const clash = clashBetween(a.course, b.course, a.grade === b.grade);
            if (!clash) return;
            const id = [a.course.id, b.course.id].sort().join('|');
            if (!found.has(id)) found.set(id, { a: a.course, b: b.course, kind: clash.kind, day: a.day, periods: [] });
            const entry = found.get(id);
            if (entry.day === a.day) entry.periods.push(a.index);
        }));
    }
    return [...found.values()].map(entry => ({ ...entry, periods: [...new Set(entry.periods)].sort((x, y) => x - y) }))
        .sort((x, y) => x.day - y.day || x.periods[0] - y.periods[0]);
}

// ---------- 統計與空堂 ----------

/** 各年級的必修、選修節數。同一格有好幾門課只算一節，有必修就算必修 */
export function gradeStats(courses, schedule, semester) {
    const byId = new Map(courses.filter(course => inSemester(course, semester)).map(course => [course.id, course]));
    const stats = { 1: { required: 0, elective: 0 }, 2: { required: 0, elective: 0 }, 3: { required: 0, elective: 0 }, 4: { required: 0, elective: 0 } };
    for (const [key, ids] of Object.entries(schedule)) {
        const types = ids.map(id => byId.get(id)?.courseType);
        const type = ['required', 'elective'].find(name => types.includes(name));
        if (type) stats[readSlot(key).grade][type] += 1;
    }
    return stats;
}

/** 每位老師這學期的節數：應排、已排 */
export function teacherStats(courses, schedule, semester) {
    const stats = new Map();
    for (const course of courses.filter(item => inSemester(item, semester))) {
        for (const name of teachersOf(course)) {
            if (name === DEPT_REQ) continue;
            const entry = stats.get(name) || { name, total: 0, placed: 0 };
            entry.total += Number(course.periods) || 0;
            entry.placed += slotsOf(schedule, course.id).length;
            stats.set(name, entry);
        }
    }
    return [...stats.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh-Hant'));
}

/** 這些年級和老師都有空的時段，回傳 Set('星期-節次') */
export function commonFree(courses, schedule, semester, grades, teachers) {
    const byId = new Map(courses.filter(course => inSemester(course, semester)).map(course => [course.id, course]));
    const free = new Set([1, 2, 3, 4, 5, 6, 7].flatMap(day => PERIODS.map(period => `${day}-${period.id}`)));
    for (const [key, ids] of Object.entries(schedule)) {
        const { day, grade, index } = readSlot(key);
        const busy = ids.some(id => byId.has(id) && (grades.includes(grade) || teachersOf(byId.get(id)).some(name => teachers.includes(name))));
        if (busy) free.delete(`${day}-${PERIODS[index].id}`);
    }
    return free;
}

// ---------- 拆分與合併 ----------

export const SPLITS = { 2: [1, 1], 3: [1, 2], 4: [2, 2] };

export function splitCourse(course, teachers, now = Date.now()) {
    const { title, room } = parseName(course);
    return SPLITS[course.periods].map((periods, index) => ({
        ...course,
        id: String(now + index),
        parentId: course.id,
        isSplit: true,
        periods,
        teacher: teachers[index] || NO_TEACHER,
        name: composeName({ title, type: course.courseType, room, part: index + 1 }),
    }));
}

export function mergeParts(parts) {
    const [first] = parts;
    const { title, room } = parseName(first);
    const { parentId, ...rest } = first;
    return {
        ...rest,
        id: parentId,
        isSplit: false,
        periods: parts.reduce((sum, part) => sum + Number(part.periods), 0),
        teacher: [...new Set(parts.flatMap(teachersOf))].join(', ') || NO_TEACHER,
        name: composeName({ title, type: first.courseType, room: room || parts.map(part => parseName(part).room).find(Boolean) }),
    };
}

// ---------- 和學校的課表比對 ----------

/** 「四/1,2,五/6,7[HT007] 三/B,5[ST021]」→ 連續的區塊，節次用本系統的編號 */
export function parseSchoolTime(text, fallbackRoom = '') {
    const blocks = [];
    let waiting = [];
    const source = (text || '').normalize('NFKC').replace(/、/g, ',').toUpperCase();
    for (const match of source.matchAll(/([一二三四五六日])\s*[/-]?\s*((?:4\.5|1[0-3]|[1-9ABN])(?:\s*,\s*(?:4\.5|1[0-3]|[1-9ABN]))*,?)\s*(?:\[([^\]]*)\])?/g)) {
        const day = DAYS.indexOf(match[1]) + 1;
        const indexes = match[2].split(',').map(period => PERIOD_INDEX[{ B: 'N', 4.5: 'N' }[period.trim()] || period.trim()])
            .filter(index => index !== undefined).sort((a, b) => a - b);
        const added = [];
        for (const index of indexes) {
            const last = added[added.length - 1];
            if (last && last.to === index - 1) last.to = index;
            else added.push({ day, from: index, to: index, room: match[3] || '' });
        }
        blocks.push(...added);
        waiting.push(...added);
        if (match[3]) waiting.forEach(block => { block.room ||= match[3].trim(); });
        if (match[3] || !match[2].endsWith(',')) waiting = [];
    }
    blocks.forEach(block => { block.room ||= fallbackRoom; });
    return blocks.sort((a, b) => a.day - b.day || a.from - b.from);
}

/** 「電機系2-4」排在大二、「電機系4,碩1,2」排在大四；只開給碩士班的也放大四那欄 */
export function gradeOfClass(name) {
    const grade = /^[^碩博]*?([1-4])/.exec(name || '');
    return grade ? Number(grade[1]) : 4;
}

/** 學校兩個系統的字不一樣，「温」統一成「溫」，才不會變成兩位老師 */
const teacherName = name => name.trim().replaceAll('温', '溫');

export function fromSchool(item) {
    const classFilter = /\d([AB])$/.exec(item.class || '')?.[1] || 'all';
    const undergraduate = !/^[^\d]*碩/.test(item.class || '');
    return {
        title: item.name,
        teachers: (item.teacher || '').split('/').map(teacherName).filter(Boolean),
        type: item.req === 1 ? 'required' : 'elective',
        independent: item.req === 1 && classFilter === 'all' && undergraduate,
        grade: gradeOfClass(item.class),
        classFilter,
        blocks: parseSchoolTime(item.time),
        code: item.id,
        stopped: item.stop || '',
    };
}

const blockTimes = blocks => blocks.flatMap(({ day, from, to }) => Array.from({ length: to - from + 1 }, (_, i) => `${day}-${from + i}`)).sort().join();

/** 同一門課可能拆成好幾筆，用「課名＋班別＋老師」收成一組 */
export function localGroups(courses, schedule, semester) {
    const groups = [];
    for (const course of courses) {
        if (course.isDeptReq || teachersOf(course).includes(DEPT_REQ) || !inSemester(course, semester)) continue;
        const { classFilter } = groupsOf(course);
        const title = matchTitle(parseName(course).title, classFilter);
        const teachers = teachersOf(course);
        const group = groups.find(item => item.title === title && item.classFilter === classFilter
            && (item.parentId && item.parentId === course.parentId || item.teachers.some(name => teachers.includes(name))));
        if (group) {
            group.courses.push(course);
            group.teachers = [...new Set([...group.teachers, ...teachers])];
        } else {
            groups.push({ title, classFilter, teachers, parentId: course.parentId, courses: [course] });
        }
    }
    groups.forEach(group => { group.blocks = group.courses.flatMap(course => blocksOf(schedule, course.id).map(block => ({ ...block, id: course.id, room: parseName(course).room }))); });
    return groups;
}

/**
 * 列出和學校課表的差異。
 * kind：new 本機沒有、time 時間不同、room 教室不同、stopped 已停開、same 一樣
 * extra 是本機有、學校沒有的
 */
export function compareSchool(courses, schedule, semester, items) {
    const groups = localGroups(courses, schedule, semester);
    const used = new Set();
    const matched = new Map();
    const rules = [
        (group, title, item) => group.title === title && group.classFilter === item.classFilter,
        (group, title, item) => group.title === title && [group.classFilter, item.classFilter].includes('all'),
        (group, title) => Math.min(group.title.length, title.length) >= 4 && (group.title.startsWith(title) || title.startsWith(group.title)),
    ];
    for (const rule of rules) {
        for (const item of items) {
            if (matched.has(item)) continue;
            const group = groups.find(candidate => !used.has(candidate) && item.teachers.some(name => candidate.teachers.includes(name))
                && rule(candidate, matchTitle(item.title, item.classFilter), item));
            if (!group) continue;
            matched.set(item, group);
            used.add(group);
        }
    }
    const changes = items.map(item => {
        const group = matched.get(item);
        if (item.stopped) return { kind: group ? 'stopped' : 'same', item, group };
        if (!group) return { kind: item.blocks.length ? 'new' : 'same', item };
        if (!item.blocks.length) return { kind: 'same', item, group };
        if (blockTimes(item.blocks) !== blockTimes(group.blocks)) return { kind: 'time', item, group };
        const moved = group.blocks.some(block => roomAt(item.blocks, block) && roomAt(item.blocks, block) !== block.room);
        return { kind: moved ? 'room' : 'same', item, group };
    });
    return { changes, extra: groups.filter(group => !used.has(group)) };
}

const roomAt = (blocks, { day, from }) => blocks.find(block => block.day === day && block.from <= from && block.to >= from)?.room || '';

const rename = (course, room) => ({ ...course, name: composeName({ ...parseName(course), type: course.courseType, room: room || parseName(course).room }) });

/** 套用選到的差異，回傳新的 { courses, schedule }，不改原本的 */
export function applySchool(courses, schedule, semester, changes, now = Date.now()) {
    let nextCourses = [...courses];
    const nextSchedule = structuredClone(schedule);
    const replace = course => { nextCourses = nextCourses.map(other => (other.id === course.id ? course : other)); };

    changes.forEach(({ kind, item, group }, order) => {
        if (kind === 'stopped') {
            const gone = new Set(group.courses.map(course => course.id));
            gone.forEach(id => removeSlots(nextSchedule, id));
            nextCourses = nextCourses.filter(course => !gone.has(course.id));
            return;
        }
        if (kind === 'room') {
            for (const course of group.courses) {
                const [block] = blocksOf(schedule, course.id);
                if (block) replace(rename(course, roomAt(item.blocks, block)));
            }
            return;
        }
        const lengths = list => list.map(size => size).sort().join();
        const canMove = kind === 'time' && group.courses.length === item.blocks.length
            && lengths(group.courses.map(course => Number(course.periods))) === lengths(item.blocks.map(block => block.to - block.from + 1));
        const grade = group?.blocks[0]?.grade || group?.courses[0].allowedGrades?.[0] || item.grade;

        if (canMove) {
            const left = [...group.courses];
            for (const block of item.blocks) {
                const fits = left.filter(course => Number(course.periods) === block.to - block.from + 1);
                const course = fits.find(candidate => blocksOf(schedule, candidate.id).some(old => old.day === block.day)) || fits[0];
                left.splice(left.indexOf(course), 1);
                removeSlots(nextSchedule, course.id);
                addSlots(nextSchedule, course.id, keysOf({ ...block, grade }));
                replace(rename(course, block.room));
            }
            return;
        }

        const id = `${now}_${order}`;
        const template = group ? group.courses[0] : {
            allowedGrades: item.allowedGrades || [item.grade],
            courseType: item.type,
            isIndependent: item.independent,
            semester: item.semester || Number(semester),
            idFilter: item.idFilter || 'all',
            classFilter: item.classFilter,
        };
        if (group) {
            const gone = new Set(group.courses.map(course => course.id));
            gone.forEach(old => removeSlots(nextSchedule, old));
            nextCourses = nextCourses.filter(course => !gone.has(course.id));
        }
        const { parentId, ...base } = template;
        const split = item.blocks.length > 1;
        const title = group ? parseName(template).title : item.title;
        const parts = item.blocks.length ? item.blocks : [{ from: 0, to: (item.periods || 3) - 1, room: '', unplaced: true }];
        parts.forEach((block, index) => {
            const course = {
                ...base,
                id: split ? `${id}_${index}` : id,
                ...(split && { parentId: id }),
                isSplit: split,
                name: composeName({ title, type: template.courseType, room: block.room, part: split ? index + 1 : '' }),
                teacher: group ? group.teachers.join(', ') : item.teachers.join(', ') || NO_TEACHER,
                periods: block.to - block.from + 1,
            };
            nextCourses.push(course);
            if (!block.unplaced) addSlots(nextSchedule, course.id, keysOf({ ...block, grade }));
        });
    });
    return { courses: nextCourses, schedule: nextSchedule };
}

// ---------- 顯示用文字 ----------

export function periodText(from, to = from) {
    return from === to ? `第 ${PERIODS[from].label} 節` : `第 ${PERIODS[from].label}～${PERIODS[to].label} 節`;
}

export const blockText = ({ day, from, to }) => `週${DAYS[day - 1]}${periodText(from, to)}`;
