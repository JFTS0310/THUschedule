// 各種視窗：課程、老師、設定、檢查與統計
import { DAYS, DEPT_REQ, EVENT_PLACES, GRADES, NO_TEACHER, PERIODS, PERIOD_INDEX, SEMESTERS, TYPES, YEARS } from './constants.js';
import { confirmDialog, el, fill, icon, openDialog, toast } from './dom.js';
import {
    SPLITS, addSlots, blockText, blocksOf, checkPlacement, clashBetween, commonFree, composeName, gradeStats, groupLabel, groupsOf, inSemester, keysOf,
    listClashes, mergeParts, parseName, periodText, readSlot, removeSlots, slotKey, splitCourse, teacherStats, teachersOf,
} from './model.js';
import { store } from './store.js';
import { view } from './timetable.js';

// ---------- 表單元件 ----------

export const field = (label, control, help) => el('label.field', {}, el('span', {}, label), control, help && el('small', {}, help));
const group = (label, ...controls) => el('div.field', { role: 'group', 'aria-label': label }, el('span', {}, label), el('div.choices', {}, controls));

export function select(options, value, props = {}) {
    const node = el('select', props, options.map(([key, label]) => el('option', { value: key }, label)));
    node.value = String(value);
    return node;
}

let radioId = 0;
function radios(label, options, value) {
    const name = `radio${radioId += 1}`;
    const inputs = options.map(([key]) => el('input', { type: 'radio', name, value: key, checked: String(key) === String(value) }));
    return {
        node: group(label, options.map(([, text], index) => el('label.option', {}, inputs[index], text))),
        get value() { return inputs.find(input => input.checked)?.value; },
        inputs,
    };
}

function checks(label, options, values) {
    const inputs = options.map(([key]) => el('input', { type: 'checkbox', value: key, checked: values.map(String).includes(String(key)) }));
    return {
        node: group(label, options.map(([, text], index) => el('label.option', {}, inputs[index], text))),
        get value() { return inputs.filter(input => input.checked).map(input => input.value); },
    };
}

const gradeOptions = Object.entries(GRADES);
const allTeachers = () => [...new Set([...Object.values(store.categories).flat(), ...store.courses.flatMap(teachersOf)])].filter(name => name !== DEPT_REQ && name !== NO_TEACHER);

/** 老師欄位：可以直接打字，也可以從名單點選，多位用逗號隔開 */
function teacherField(value) {
    const input = el('input', { value, placeholder: '多位老師用逗號隔開', oninput: () => draw() });
    const names = () => input.value.split(/[,，、]/).map(name => name.trim()).filter(Boolean);
    const list = el('div.chips');
    const draw = () => fill(list, allTeachers().map(name => el('button.chip', {
        type: 'button',
        'aria-pressed': String(names().includes(name)),
        onclick: () => {
            input.value = (names().includes(name) ? names().filter(other => other !== name) : [...names(), name]).join(', ');
            draw();
        },
    }, name)));
    draw();
    return { node: el('div', {}, field('老師', input), el('details', {}, el('summary', {}, '從名單選'), list)), get value() { return names().join(', '); } };
}

// ---------- 課程 ----------

export function openCourse(course) {
    return store.editing ? editCourse(course) : showCourse(course);
}

function showCourse(course) {
    const { title, room } = parseName(course);
    const blocks = blocksOf(store.schedule, course.id);
    const fact = (label, value) => value && [el('dt', {}, label), el('dd', {}, value)];
    return openDialog({
        title,
        className: 'small',
        body: el('dl', {},
            fact('老師', teachersOf(course).join('、')),
            fact('時間', blocks.map(blockText).join('、') || '還沒排'),
            fact('年級', [...new Set(blocks.map(block => GRADES[block.grade]))].join('、')),
            fact('教室', room),
            fact('類別', TYPES[course.courseType] !== TYPES.none && TYPES[course.courseType]),
            fact('分組', groupLabel(course)),
            fact('學期', SEMESTERS[course.semester])),
    });
}

async function editCourse(course) {
    const isNew = !course;
    const current = course || { name: '', teacher: view.teacher, periods: 3, allowedGrades: [], courseType: 'elective', isIndependent: false, semester: store.semester };
    const parts = course?.parentId ? store.courses.filter(item => item.parentId === course.parentId) : [];
    const { title, room, part } = parseName(current);
    const { classFilter, idFilter } = groupsOf(current);
    const blocks = course ? blocksOf(store.schedule, course.id) : [];
    const [block] = blocks;

    const name = el('input', { value: title, required: true });
    const place = el('input', { value: room, placeholder: '例如 ST019，沒有就空白' });
    const teacher = teacherField(current.teacher || '');
    const periods = el('input', { type: 'number', min: 1, max: PERIODS.length, value: current.periods, disabled: parts.length > 0 });
    const semester = radios('開課學期', Object.entries(SEMESTERS), current.semester || 3);
    const type = radios('類別', Object.entries(TYPES), current.courseType || 'none');
    const independent = el('input', { type: 'checkbox', checked: Boolean(current.isIndependent) });
    const classes = radios('分班', [['all', '不分'], ['A', 'A 班'], ['B', 'B 班']], classFilter);
    const ids = radios('學號', [['all', '不分'], ['odd', '單號'], ['even', '雙號']], idFilter);
    const grades = checks('限定年級', gradeOptions, current.allowedGrades || []);
    const day = select([[0, '先不排'], ...DAYS.map((text, index) => [index + 1, `星期${text}`])], block?.day || 0, { 'aria-label': '星期' });
    const start = select(PERIODS.map((period, index) => [index, `第 ${period.label} 節開始`]), block?.from ?? 1, { 'aria-label': '開始節次' });
    const grade = select(gradeOptions, block?.grade || current.allowedGrades?.[0] || 1, { 'aria-label': '放在哪個年級' });
    const error = el('p.form-error', { role: 'alert' });
    const independentRow = el('label.option', {}, independent, '獨立必修（同年級這個時段不能有其他課）');
    const syncType = () => { independentRow.hidden = type.value !== 'required'; };
    type.inputs.forEach(input => input.addEventListener('change', syncType));
    syncType();

    const refuse = message => {
        error.textContent = message;
        error.scrollIntoView({ block: 'nearest' });
    };
    const save = () => {
        const size = Number(periods.value);
        const missing = [!name.value.trim() && '課名', !teacher.value && '老師', !(size >= 1 && size <= PERIODS.length) && '節數（1 到 10）'].filter(Boolean);
        if (missing.length) return refuse(`請填${missing.join('、')}`);
        const shared = {
            allowedGrades: grades.value.map(Number),
            courseType: type.value,
            isIndependent: type.value === 'required' && independent.checked,
            semester: Number(semester.value),
            classFilter: classes.value,
            idFilter: ids.value,
        };
        const next = {
            ...current,
            ...shared,
            id: course?.id || String(Date.now()),
            isSplit: parts.length > 0,
            periods: size,
            teacher: teacher.value,
            name: composeName({ title: name.value.trim(), type: type.value, room: place.value.trim(), part }),
        };

        // 時間欄位只處理排在一個時段的課；排在好幾個時段的請直接拖
        const target = Number(day.value) ? { day: Number(day.value), grade: Number(grade.value), from: Number(start.value), to: Number(start.value) + size - 1 } : null;
        const moved = blocks.length > 1 ? false : JSON.stringify(target) !== JSON.stringify(block ? { day: block.day, grade: block.grade, from: block.from, to: block.to } : null);
        if (moved && target) {
            if (target.to >= PERIODS.length) return refuse(`從第 ${PERIODS[target.from].label} 節開始，${size} 節會超出課表`);
            if (shared.allowedGrades.length && !shared.allowedGrades.includes(target.grade)) return refuse(`限定年級沒有勾${GRADES[target.grade]}`);
        }
        const schedule = structuredClone(store.schedule);
        if (moved) {
            removeSlots(schedule, next.id);
            if (target) addSlots(schedule, next.id, keysOf(target));
        } else if (size !== Number(current.periods)) {
            removeSlots(schedule, next.id);
        }
        const others = store.courses.map(item => (item.id === next.id ? next : item));
        const keys = blocksOf(schedule, next.id).flatMap(keysOf);
        const problems = checkPlacement(others, schedule, next, keys);
        if (problems[0]?.hard) return refuse(`不能這樣排：${problems[0].text}`);
        return { next, shared, schedule, problems };
    };

    const actions = !isNew && el('div.form-actions', {},
        parts.length > 1 && el('button', { type: 'button', value: 'merge' }, '合併回一門課'),
        !parts.length && SPLITS[current.periods] && el('button', { type: 'button', value: 'split' }, `拆成 ${SPLITS[current.periods].join('＋')} 節`),
        parts.filter(item => item !== course).map(item => el('button', { type: 'button', value: `part:${item.id}` }, `改第 ${parseName(item).part || '?'} 段`)),
        el('button.danger', { type: 'button', value: 'delete' }, '刪除'));
    const body = el('form.form', { onsubmit: event => event.preventDefault() },
        actions,
        field('課名', name),
        teacher.node,
        el('div.pair', {}, field('教室', place), field('節數', periods, parts.length ? '已拆分的課要先合併才能改節數' : '')),
        blocks.length > 1
            ? el('p.muted', {}, `排在${blocks.map(blockText).join('、')}，要換時間請直接在課表上拖。`)
            : el('div.field', {}, el('span', {}, '排課時間'), el('div.triple', {}, day, start, grade)),
        semester.node, type.node, independentRow, classes.node, ids.node, grades.node, error);

    const result = await new Promise(resolve => {
        const answer = openDialog({
            title: isNew ? '新增課程' : `編輯課程${part ? `（第 ${part} 段）` : ''}`,
            body,
            sticky: true,
            className: 'medium',
            buttons: [{ label: '取消', value: null }, { label: isNew ? '新增' : '儲存', kind: 'primary', value: save }],
        });
        const dialog = body.closest('dialog');
        if (isNew) name.focus();
        if (actions) {
            actions.addEventListener('click', event => {
                if (event.target.value) { resolve({ action: event.target.value }); dialog.close(); }
            });
        }
        answer.then(resolve);
    });
    if (!result) return;
    if (result.action === 'delete') { await deleteCourse(course, parts); return; }
    if (result.action === 'split') { await split(course); return; }
    if (result.action === 'merge') { merge(parts); return; }
    if (result.action?.startsWith('part:')) { await editCourse(store.course(result.action.slice(5))); return; }

    const { next, shared, schedule, problems } = result;
    if (problems.length && !await confirmDialog('這個時間有衝突', `${problems.map(problem => problem.text).join('；')}。還是要儲存嗎？`, '還是要存')) return;
    store.edit(() => {
        store.schedule = schedule;
        if (isNew) store.courses = [...store.courses, next];
        else {
            store.courses = store.courses.map(item => {
                if (item.id === next.id) return next;
                if (!course.parentId || item.parentId !== course.parentId) return item;
                // 分段課共用課名、類別、學期、分班、年級；老師和教室各段自己的
                return { ...item, ...shared, name: composeName({ ...parseName(item), title: parseName(next).title, type: next.courseType }) };
            });
        }
    });
    toast(isNew ? `已新增 ${parseName(next).title}` : '已儲存');
}

export const addCourse = () => editCourse(null);

async function deleteCourse(course, parts) {
    const targets = parts.length ? parts : [course];
    const title = parseName(course).title;
    if (!await confirmDialog(`刪除 ${title}？`, parts.length ? `${parts.length} 段會一起刪除。` : '這門課和它的排課時間都會刪除。', '刪除', 'danger')) return;
    store.edit(() => {
        targets.forEach(item => removeSlots(store.schedule, item.id));
        store.courses = store.courses.filter(item => !targets.includes(item));
    });
    toast(`已刪除 ${title}`, { action: '復原', onAction: () => store.undo() });
}

async function split(course) {
    const sizes = SPLITS[course.periods];
    const names = teachersOf(course);
    let teachers = sizes.map(() => course.teacher);
    if (store.settings.enableSplitTeacherSelection !== false && names.length > 1) {
        const pickers = sizes.map((size, index) => checks(`第 ${index + 1} 段（${size} 節）的老師`, names.map(name => [name, name]), names));
        const answer = await openDialog({
            title: `拆分 ${parseName(course).title}`,
            body: el('div.form', {}, pickers.map(picker => picker.node)),
            sticky: true,
            className: 'small',
            buttons: [{ label: '取消', value: null }, { label: '拆分', kind: 'primary', value: () => pickers.map(picker => picker.value.join(', ')) }],
        });
        if (!answer) return;
        teachers = answer;
    }
    store.edit(() => {
        // 原本連在一起排的時間，照順序分給兩段
        const [block] = blocksOf(store.schedule, course.id);
        const parts = splitCourse(course, teachers);
        removeSlots(store.schedule, course.id);
        store.courses = store.courses.flatMap(item => (item.id === course.id ? parts : [item]));
        if (block && block.to - block.from + 1 === Number(course.periods)) {
            let from = block.from;
            for (const piece of parts) {
                addSlots(store.schedule, piece.id, keysOf({ ...block, from, to: from + piece.periods - 1 }));
                from += piece.periods;
            }
        }
    });
    toast(`已拆成 ${sizes.join('＋')} 節`);
}

function merge(parts) {
    store.edit(() => {
        const merged = mergeParts(parts);
        parts.forEach(part => removeSlots(store.schedule, part.id));
        store.courses = [...store.courses.filter(item => !parts.includes(item)), merged];
    });
    toast('已合併，請重新排時間', { action: '復原', onAction: () => store.undo() });
}

// ---------- 老師 ----------

export async function openTeacher(name) {
    const color = el('input', { type: 'color', value: store.colors[name] || '#cccccc' });
    const ink = select([['black', '黑字'], ['white', '白字']], store.textColors[name] || 'black');
    const sample = el('div.sample', {}, `${name}　課名範例`);
    const paintSample = () => { sample.style.background = color.value; sample.style.color = ink.value; };
    color.addEventListener('input', paintSample);
    ink.addEventListener('change', paintSample);
    paintSample();

    const chosen = new Set(store.availability[name] || []);
    const available = el('table.avail', {}, el('tr', {}, el('th', {}, '節'), DAYS.map(text => el('th', {}, text))),
        PERIODS.map(period => el('tr', {}, el('th', {}, period.label), DAYS.map((text, index) => {
            const slot = `${index + 1}-${period.id}`;
            return el('td', {}, el('input', {
                type: 'checkbox', checked: chosen.has(slot), 'aria-label': `星期${text}第 ${period.label} 節`,
                onchange: event => (event.target.checked ? chosen.add(slot) : chosen.delete(slot)),
            }));
        }))));

    let events = structuredClone(store.events[name] || []);
    const list = el('div.event-list');
    const kind = select(Object.keys(EVENT_PLACES).map(key => [key, key]), '晤談時間', { 'aria-label': '行程類型' });
    const where = el('input', { value: EVENT_PLACES.晤談時間, 'aria-label': '地點', placeholder: '地點' });
    const day = select(DAYS.map((text, index) => [index + 1, `星期${text}`]), 1, { 'aria-label': '星期' });
    const period = select(PERIODS.map(item => [item.id, `第 ${item.label} 節`]), '1', { 'aria-label': '節次' });
    kind.addEventListener('change', () => { where.value = EVENT_PLACES[kind.value]; });
    const drawEvents = () => {
        events.sort((a, b) => a.day - b.day || PERIOD_INDEX[a.period] - PERIOD_INDEX[b.period]);
        fill(list, events.map(event => el('div', {}, `星期${DAYS[event.day - 1]}${periodText(PERIOD_INDEX[event.period] ?? 0)}　${event.type}　${event.location}`,
            el('button.square.ghost', { type: 'button', 'aria-label': '刪除這個行程', onclick: () => { events = events.filter(other => other !== event); drawEvents(); } }, icon('close')))));
    };
    drawEvents();

    const answer = await openDialog({
        title: name,
        sticky: true,
        className: 'medium',
        body: el('div.form', {},
            el('h3', {}, '顏色'), el('div.triple', {}, color, ink, sample),
            el('h3', {}, '可以排課的時間'), el('p.muted', {}, '有勾的話，拖這位老師的課時會標出這些時段。'), available,
            el('h3', {}, '個人行程'), el('p.muted', {}, '只會出現在老師個人課表 PDF，不會顯示在總表。'), list,
            el('div.event-form', {}, kind, where, day, period, el('button', {
                type: 'button',
                onclick: () => {
                    if (!where.value.trim()) { toast('請填地點'); return; }
                    events.push({ id: String(Date.now()), type: kind.value, location: where.value.trim(), day: Number(day.value), period: period.value });
                    drawEvents();
                },
            }, '加入行程')),
            el('div.form-actions', {}, el('button.danger', { type: 'button', onclick: event => removeTeacher(name, event.target.closest('dialog')) }, '刪除這位老師'))),
        buttons: [{ label: '取消', value: null }, { label: '儲存', kind: 'primary', value: true }],
    });
    if (!answer) return;
    store.edit(() => {
        store.colors[name] = color.value;
        store.textColors[name] = ink.value;
        store.availability[name] = [...chosen];
        store.events[name] = events;
    });
}

async function removeTeacher(name, dialog) {
    const own = store.courses.filter(course => teachersOf(course).includes(name));
    const alone = own.filter(course => teachersOf(course).length === 1);
    const effects = [alone.length && `刪除 ${alone.length} 門只有這位老師的課`, own.length > alone.length && `從 ${own.length - alone.length} 門合開的課移除名字`].filter(Boolean);
    const message = `${effects.length ? `會${effects.join('，並')}。` : '這學年沒有這位老師的課。'}顏色和可排時間也會刪除，其他學年的課不受影響。`;
    if (!await confirmDialog(`刪除 ${name}？`, message, '刪除', 'danger')) return;
    dialog.close();
    store.edit(() => {
        alone.forEach(course => removeSlots(store.schedule, course.id));
        store.courses = store.courses.filter(course => !alone.includes(course))
            .map(course => (own.includes(course) ? { ...course, teacher: teachersOf(course).filter(other => other !== name).join(', ') } : course));
        [store.colors, store.textColors, store.availability, store.events].forEach(map => delete map[name]);
    });
    toast(`已刪除 ${name}`, { action: '復原', onAction: () => store.undo() });
}

// ---------- 檢查與統計 ----------

export function openCheck() {
    const { courses, schedule, semester } = store;
    const clashes = listClashes(courses, schedule, semester);
    const waiting = courses.filter(course => inSemester(course, semester))
        .map(course => ({ course, left: course.periods - blocksOf(schedule, course.id).reduce((sum, block) => sum + block.to - block.from + 1, 0) })).filter(({ left }) => left > 0);
    const grades = gradeStats(courses, schedule, semester);
    const link = course => el('button.link', { type: 'button', onclick: event => { event.target.closest('dialog').close(); openCourse(course); } }, parseName(course).title);
    openDialog({
        title: `${store.year} 學年${SEMESTERS[semester]}`,
        className: 'medium',
        body: el('div.form', {},
            el('h3', {}, clashes.length ? `衝堂 ${clashes.length} 組` : '沒有衝堂'),
            clashes.length > 0 && el('table.data', {}, el('tr', {}, ['時間', '原因', '課程'].map(text => el('th', {}, text))), clashes.map(({ a, b, kind, day, periods }) => el('tr', {},
                el('td', {}, `星期${DAYS[day - 1]}${periodText(periods[0], periods[periods.length - 1])}`),
                el('td', {}, kind === '老師' ? `${teachersOf(a).filter(name => teachersOf(b).includes(name)).join('、')}同時有兩門課` : kind === '教室' ? `${parseName(a).room} 重複` : kind),
                el('td', {}, link(a), '、', link(b))))),
            waiting.length > 0 && [el('h3', {}, `還沒排完 ${waiting.length} 門`),
                el('p.inline-list', {}, waiting.map(({ course, left }) => el('span', {}, link(course), ` ${left} 節`)))],
            el('h3', {}, '各年級節數'),
            el('table.data', {}, el('tr', {}, ['年級', '必修', '選修', '合計'].map(text => el('th', {}, text))), Object.entries(grades).map(([grade, { required, elective }]) => el('tr', {},
                el('td', {}, GRADES[grade]), el('td', {}, required), el('td', {}, elective), el('td', {}, el('b', {}, required + elective))))),
            el('p.muted', {}, '同一個時段有好幾門課只算一節，其中有必修就算必修。'),
            el('h3', {}, '老師節數'),
            el('div.teacher-hours', {}, teacherStats(courses, schedule, semester).map(({ name, total, placed }) => el('span', {}, el('i.dot', { style: { background: store.colors[name] || '#ccc' } }), name, el('b', {}, total), placed < total && el('small', {}, `已排 ${placed}`))))),
    });
}

export async function openFree() {
    const grades = checks('年級', gradeOptions, view.free?.grades || []);
    const teachers = checks('老師', allTeachers().map(name => [name, name]), view.free?.teachers || []);
    const error = el('p.form-error', { role: 'alert' });
    const answer = await openDialog({
        title: '找共同空堂',
        className: 'medium',
        body: el('div.form', {}, el('p.muted', {}, '勾選的年級和老師都沒課的時段，會在課表上標出來。'), grades.node, teachers.node, error),
        buttons: [{ label: '取消', value: null }, {
            label: '標出空堂', kind: 'primary',
            value: () => {
                if (grades.value.length || teachers.value.length) return true;
                error.textContent = '至少選一個年級或老師';
                return undefined;
            },
        }],
    });
    if (!answer) return;
    const pickedGrades = grades.value.map(Number);
    const slots = commonFree(store.courses, store.schedule, store.semester, pickedGrades, teachers.value);
    view.free = { slots, grades: pickedGrades, teachers: teachers.value };
    store.dispatchEvent(new Event('view'));
}

// ---------- 設定 ----------

export function openSettings({ onReconnect, onTheme }) {
    const { settings } = store;
    const toggle = (label, checked, change) => el('label.option', {}, el('input', { type: 'checkbox', checked, onchange: event => change(event.target.checked) }), label);
    const close = event => event.target.closest('dialog').close();
    openDialog({
        title: '設定',
        className: 'small',
        body: el('div.form', {},
            el('h3', {}, '顯示'),
            group('年級', [1, 2, 3, 4].map(grade => toggle(GRADES[grade], settings.wd[grade - 1], on => store.setView({ wd: settings.wd.map((old, index) => (index === grade - 1 ? on : old)) })))),
            group('週末', toggle('星期六', settings.sat, on => store.setView({ sat: on })), toggle('星期日', settings.sun, on => store.setView({ sun: on }))),
            toggle('深色模式', document.documentElement.dataset.theme === 'dark', onTheme),
            store.editing && [
                el('h3', {}, '編輯'),
                toggle('拆分課程時分別指定老師', settings.enableSplitTeacherSelection !== false, on => store.setView({ enableSplitTeacherSelection: on })),
                toggle('和 NAS 同步', settings.enableNas !== false, on => { store.setView({ enableNas: on }); onReconnect(); }),
                el('div.form-actions', {},
                    el('button', { type: 'button', onclick: event => { close(event); openDeptReq(); } }, '校必修時間'),
                    el('button.danger', { type: 'button', onclick: async event => { close(event); await clearYear(); } }, '清除課表')),
            ]),
    });
}

async function clearYear() {
    const title = `${store.year} 學年${SEMESTERS[store.semester]}`;
    const answer = await openDialog({
        title: '清除課表',
        className: 'small',
        body: el('p', {}, `要清掉 ${title} 的什麼？清掉後可以按「復原」還原。`),
        buttons: [{ label: '取消', value: null }, { label: '只清排課時間', value: 'slots', kind: 'danger' }, { label: '課程也刪除', value: 'all', kind: 'danger' }],
    });
    if (!answer) return;
    // 全學年的課兩個學期共用，清單學期時不動
    const targets = store.courses.filter(course => Number(course.semester) === store.semester);
    store.edit(() => {
        targets.forEach(course => removeSlots(store.schedule, course.id));
        if (answer === 'all') store.courses = store.courses.filter(course => !targets.includes(course));
    });
    toast(`已清除 ${targets.length} 門課的${answer === 'all' ? '資料' : '時間'}，全學年的課沒有動`, { action: '復原', onAction: () => store.undo() });
}

export function openDeptReq() {
    const rows = structuredClone(store.deptReq);
    const loaded = () => store.courses.some(course => course.isDeptReq);
    const table = el('div.dept-list');
    const draw = () => fill(table, rows.map((row, index) => {
        const periods = el('input', { value: row.periods.map(id => (id === 'N' ? 'B' : id)).join(','), 'aria-label': '節次', onchange: event => { row.periods = event.target.value.split(/[,，、]/).map(id => id.trim().toUpperCase()).map(id => (id === 'B' ? 'N' : id)).filter(id => id in PERIOD_INDEX); draw(); } });
        return el('div', {},
            el('input', { value: row.name, 'aria-label': '課名', onchange: event => { row.name = event.target.value.trim(); } }),
            select(gradeOptions, row.grade, { 'aria-label': '年級', onchange: event => { row.grade = Number(event.target.value); } }),
            el('span.days', {}, DAYS.slice(0, 5).map((text, day) => el('button.chip', {
                type: 'button', 'aria-pressed': String(row.days.includes(day + 1)), 'aria-label': `星期${text}`,
                onclick: () => { row.days = row.days.includes(day + 1) ? row.days.filter(item => item !== day + 1) : [...row.days, day + 1].sort(); draw(); },
            }, text))),
            periods,
            select(Object.entries(SEMESTERS), row.sem, { 'aria-label': '學期', onchange: event => { row.sem = Number(event.target.value); } }),
            el('button.square.ghost', { type: 'button', 'aria-label': `刪除 ${row.name}`, onclick: () => { rows.splice(index, 1); draw(); } }, icon('close')));
    }));
    draw();
    const valid = () => rows.filter(row => row.name && row.days.length && row.periods.length);
    openDialog({
        title: '校必修時間',
        className: 'wide',
        sticky: true,
        body: el('div.form', {},
            el('p.muted', {}, '英文、國文、體育這些全校統一時間的課。放進課表後，同年級這些時段不能再排其他課。'),
            table,
            el('div.form-actions', {},
                el('button', { type: 'button', onclick: () => { rows.push({ name: '', grade: 1, days: [], periods: [], sem: 3 }); draw(); } }, icon('plus'), '新增一列'),
                el('button', { type: 'button', onclick: () => { store.deptReq = null; rows.splice(0, rows.length, ...structuredClone(store.deptReq)); draw(); } }, '恢復預設'))),
        buttons: [
            loaded() && { label: '從課表移除校必修', value: 'remove', kind: 'danger' },
            { label: '只儲存時間', value: 'save' },
            { label: loaded() ? '重新放進課表' : '放進課表', value: 'load', kind: 'primary' },
        ].filter(Boolean),
    }).then(answer => {
        if (!answer) return;
        if (answer !== 'remove') store.deptReq = valid();
        if (answer === 'save') { toast('已儲存校必修時間'); return; }
        let pushed = 0;
        store.edit(() => {
            store.courses.filter(course => course.isDeptReq).forEach(course => removeSlots(store.schedule, course.id));
            store.courses = store.courses.filter(course => !course.isDeptReq);
            if (answer === 'load') pushed = loadDeptReq(valid());
        });
        toast(answer === 'remove' ? '已移除校必修' : `已放進課表${pushed ? `，${pushed} 門撞到的課移回清單` : ''}`, { action: '復原', onAction: () => store.undo() });
    });
}

function loadDeptReq(rows) {
    const pushed = new Set();
    rows.forEach((row, order) => {
        const course = {
            id: `dept_req_${order}_${Date.now()}`, name: composeName({ title: `${row.name}(校)`, type: 'required' }), teacher: DEPT_REQ, periods: row.days.length * row.periods.length,
            isSplit: false, allowedGrades: [row.grade], courseType: 'required', isIndependent: true, isDeptReq: true, isLocked: false, semester: row.sem, idFilter: 'all', classFilter: 'all',
        };
        const keys = row.days.flatMap(day => row.periods.map(id => slotKey(day, row.grade, PERIOD_INDEX[id])));
        for (const key of keys) {
            for (const id of [...(store.schedule[key] || [])]) {
                const other = store.course(id);
                if (other && clashBetween(course, other, readSlot(key).grade === row.grade)?.hard) {
                    removeSlots(store.schedule, id);
                    pushed.add(id);
                }
            }
        }
        store.courses = [...store.courses, course];
        addSlots(store.schedule, course.id, keys);
    });
    return pushed.size;
}

// ---------- 複製其他學年 ----------

export async function openCopy() {
    const years = YEARS.filter(year => store.db[`courses_${year}`]?.length);
    if (!years.length) { toast('還沒有任何學年有課程'); return; }
    const year = select(years.map(item => [item, `${item} 學年`]), years.includes(store.year - 1) ? store.year - 1 : years[0]);
    const semester = select(Object.entries(SEMESTERS).slice(0, 2), store.semester);
    const target = `${store.year} 學年${SEMESTERS[store.semester]}`;
    const keepTime = el('input', { type: 'checkbox', checked: true });
    const answer = await openDialog({
        title: '從其他學期複製',
        className: 'small',
        sticky: true,
        body: el('div.form', {}, el('div.pair', {}, field('來源學年', year), field('來源學期', semester)),
            el('label.option', {}, keepTime, '連排課時間一起複製'),
            el('p.muted', {}, `會加到 ${target}，不會動到已經有的課。撞到獨立必修的課只複製課程，不排時間。`)),
        buttons: [{ label: '取消', value: null }, { label: '複製', kind: 'primary', value: true }],
    });
    if (!answer) return;
    if (Number(year.value) === store.year && Number(semester.value) === store.semester) { toast('來源和目前的學期一樣，沒有複製'); return; }
    const source = store.db[`courses_${year.value}`];
    const schedule = store.db[`schedule_${year.value}`] || {};
    const sameYear = Number(year.value) === store.year;
    const hasDeptReq = store.courses.some(course => course.isDeptReq);
    const picked = source.filter(course => inSemester(course, semester.value) && !(sameYear && Number(course.semester) === 3) && !(hasDeptReq && course.isDeptReq));
    const stamp = Date.now();
    const newId = new Map(picked.flatMap(course => [course.id, course.parentId]).filter(Boolean).map((id, index) => [id, `${stamp}_${index}`]));
    let unplaced = 0;
    store.edit(() => {
        for (const course of picked) {
            const copy = { ...course, id: newId.get(course.id), semester: Number(course.semester) === 3 ? 3 : store.semester };
            if (course.parentId) copy.parentId = newId.get(course.parentId);
            store.courses = [...store.courses, copy];
            const keys = keepTime.checked ? Object.keys(schedule).filter(key => schedule[key].includes(course.id) && readSlot(key).index !== undefined) : [];
            if (!keys.length) continue;
            if (checkPlacement(store.courses, store.schedule, copy, keys)[0]?.hard) unplaced += 1;
            else addSlots(store.schedule, copy.id, keys);
        }
    });
    toast(`已複製 ${picked.length} 門課${unplaced ? `，其中 ${unplaced} 門撞到必修，還沒排時間` : ''}`, { action: '復原', onAction: () => store.undo() });
}
