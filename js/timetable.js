// 課表畫面與拖曳排課
import { DAYS, DEPT_REQ, GRADES, PERIODS } from './constants.js';
import { $, confirmDialog, el, fill, toast } from './dom.js';
import { addSlots, checkPlacement, groupLabel, inSemester, keysOf, layoutColumn, parseName, periodText, readSlot, removeSlots, slotKey, slotsOf, teachersOf } from './model.js';
import { store } from './store.js';

export const view = { teacher: '', day: 0, free: null };

let handlers = { onOpen: () => {} };
let columns = [];

const HEAD_ROWS = 2;

/** 老師的顏色：一位用底色，兩位加上第二位的外框，三位以上用條紋 */
export function paint(course) {
    const names = teachersOf(course);
    if (course.isDeptReq || names.includes(DEPT_REQ)) return { background: 'var(--paper)', color: 'var(--brick)', frame: 'var(--brick)' };
    const color = name => store.colors[name] || '#cccccc';
    const ink = store.textColors[names[0]] || 'black';
    if (names.length >= 3) {
        const stops = names.slice(0, 5).map((name, index, list) => `${color(name)} ${index * 100 / list.length}% ${(index + 1) * 100 / list.length}%`);
        return { background: `linear-gradient(90deg, ${stops.join(', ')})`, color: 'black', frame: 'transparent', stripes: true };
    }
    return { background: color(names[0]), color: ink, frame: names[1] ? color(names[1]) : 'transparent', double: names.length === 2 };
}

const visibleCourses = () => store.courses.filter(course => inSemester(course, store.semester) && (!view.teacher || teachersOf(course).includes(view.teacher)));

export function shownColumns() {
    const { sat, sun, wd } = store.settings;
    const days = [1, 2, 3, 4, 5, sat && 6, sun && 7].filter(Boolean);
    return days.filter(day => !view.day || day === view.day)
        .flatMap(day => [1, 2, 3, 4].filter(grade => wd[grade - 1] && (day <= 5 || grade >= 3)).map(grade => ({ day, grade })));
}

export function renderTimetable(root, options = {}) {
    handlers = { ...handlers, ...options };
    const courses = visibleCourses();
    let next = 2;
    columns = shownColumns().map(({ day, grade }) => {
        const column = { day, grade, start: next, ...layoutColumn(courses, store.schedule, day, grade) };
        next += column.tracks;
        return column;
    });

    const nodes = [el('div.corner', { style: { 'grid-row': `1 / ${HEAD_ROWS + 1}` } }, '節')];
    for (const day of new Set(columns.map(column => column.day))) {
        const group = columns.filter(column => column.day === day);
        const last = group[group.length - 1];
        nodes.push(el(group[0] === columns[0] ? 'div.day' : 'div.day.first', { style: { 'grid-column': `${group[0].start} / ${last.start + last.tracks}` } }, `星期${DAYS[day - 1]}`));
    }
    PERIODS.forEach((period, index) => {
        nodes.push(el('div.time', { style: { 'grid-row': index + HEAD_ROWS + 1 }, className: `time${period.id === 'N' ? ' noon' : ''}` },
            el('b', {}, period.label), el('span', {}, period.start), el('span', {}, period.end)));
    });
    for (const [order, column] of columns.entries()) {
        const { day, grade, start, tracks, blocks } = column;
        const first = order > 0 && columns[order - 1].day !== day;
        const span = `${start} / span ${tracks}`;
        nodes.push(el(first ? 'div.grade.first' : 'div.grade', { style: { 'grid-column': span } }, GRADES[grade].split('／').flatMap((text, index) => (index ? ['／', el('wbr'), text] : [text]))));
        PERIODS.forEach((period, index) => {
            const free = view.free && view.free.slots.has(`${day}-${period.id}`) && (!view.free.grades.length || view.free.grades.includes(grade));
            const classes = ['cell', first && 'first', period.id === 'N' && 'noon', free && 'free'].filter(Boolean).join(' ');
            nodes.push(el('div', { className: classes, 'data-key': slotKey(day, grade, index), style: { 'grid-column': span, 'grid-row': index + HEAD_ROWS + 1 } }));
        });
        for (const block of blocks) {
            nodes.push(blockNode(block, `${start + block.track} / span ${block.span}`));
        }
    }
    root.style.gridTemplateColumns = `var(--time) ${columns.map(column => `repeat(${column.tracks}, minmax(var(--track), 1fr))`).join(' ')}`;
    root.style.gridTemplateRows = `auto auto repeat(${PERIODS.length}, minmax(var(--row), 1fr))`;
    fill(root, nodes);
}

function blockNode({ course, day, grade, from, to }, column) {
    const { title, room } = parseName(course);
    const look = paint(course);
    const movable = store.editing && !course.isLocked;
    const label = groupLabel(course);
    const classes = ['block', look.double && 'double', look.stripes && 'stripes', movable && 'movable', to === from && 'single'].filter(Boolean).join(' ');
    const open = () => handlers.onOpen(course);
    return el('div', {
        className: classes,
        tabIndex: 0,
        role: 'button',
        'data-id': course.id,
        'aria-label': `${title}，${course.teacher}，星期${DAYS[day - 1]}${periodText(from, to)}，${GRADES[grade]}`,
        style: { 'grid-column': column, 'grid-row': `${from + HEAD_ROWS + 1} / ${to + HEAD_ROWS + 2}`, background: look.background, color: look.color, '--frame': look.frame },
        onclick: event => { if (!event.target.closest('.remove')) open(); },
        onkeydown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } },
        oncontextmenu: event => { if (store.editing) { event.preventDefault(); open(); } },
        onpointerdown: event => {
            if (!movable || event.target.closest('.remove')) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const size = to - from + 1;
            const grab = Math.max(0, Math.min(size - 1, Math.floor((event.clientY - rect.top) / (rect.height / size))));
            armDrag(event, { course, size, grab, from: keysOf({ day, grade, from, to }) });
        },
    },
    el('strong', {}, title),
    label && el('small', {}, label),
    el('span', {}, teachersOf(course).join('、')),
    room && el('em', {}, room),
    movable && el('button.remove', {
        type: 'button',
        title: '移回左邊的清單',
        'aria-label': `把 ${title} 移回清單`,
        onclick: () => store.edit(() => removeSlots(store.schedule, course.id, keysOf({ day, grade, from, to }))),
    }, '×'));
}

// ---------- 拖曳 ----------

let drag = null;

/** 按下後移動超過 5px 才開始拖，不影響點一下打開課程。觸控裝置改在課程視窗裡選時間 */
export function armDrag(event, info) {
    if (event.button !== 0 || event.pointerType === 'touch' || !store.editing) return;
    const origin = { x: event.clientX, y: event.clientY };
    const source = event.currentTarget;
    const move = moving => {
        if (!drag) {
            if (Math.hypot(moving.clientX - origin.x, moving.clientY - origin.y) < 5) return;
            beginDrag(info, source);
        }
        moveDrag(moving);
    };
    const stop = async ending => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', stop);
        removeEventListener('pointercancel', stop);
        removeEventListener('keydown', cancel);
        if (!drag) return;
        // 放開滑鼠後瀏覽器還會送出 click，要吃掉，不然會打開課程視窗
        addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener('click', swallow, { capture: true }), 50);
        await endDrag(ending.type === 'pointerup' && !ending.canceled);
    };
    const cancel = pressed => { if (pressed.key === 'Escape') stop({ type: 'cancel' }); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('keydown', cancel);
}

const swallow = event => { event.stopPropagation(); event.preventDefault(); };

/** 拖曳時的課表：先把正在拖的那一段拿掉，才不會和自己衝堂 */
function scheduleWithout({ course, from }) {
    const schedule = structuredClone(store.schedule);
    if (from) removeSlots(schedule, course.id, from);
    return schedule;
}

function beginDrag(info, source) {
    getSelection().removeAllRanges();
    drag = { ...info, source, schedule: scheduleWithout(info), target: null };
    document.body.classList.add('dragging');
    source.classList.add('lifted');
    const look = paint(info.course);
    drag.ghost = el('div.ghost', { style: { background: look.background, color: look.color, '--frame': look.frame } }, parseName(info.course).title);
    drag.preview = el('div.preview', { hidden: true });
    document.body.append(drag.ghost);
    $('#timetable').append(drag.preview);

    const allowed = info.course.allowedGrades || [];
    const available = teachersOf(info.course).map(name => store.availability[name] || []).filter(list => list.length);
    document.querySelectorAll('#timetable .cell').forEach(cell => {
        const { day, grade, index } = readSlot(cell.dataset.key);
        const period = `${day}-${PERIODS[index].id}`;
        if (allowed.length && !allowed.includes(grade)) cell.classList.add('out');
        else if (checkPlacement(store.courses, drag.schedule, info.course, [cell.dataset.key]).length) cell.classList.add('busy');
        else if (available.length && available.every(list => list.includes(period))) cell.classList.add('best');
        else cell.classList.add('open');
    });
    scrollStep();
}

function moveDrag(event) {
    drag.x = event.clientX;
    drag.y = event.clientY;
    const [x, y] = [Math.min(event.clientX + 10, innerWidth - drag.ghost.offsetWidth - 4), Math.min(event.clientY + 10, innerHeight - drag.ghost.offsetHeight - 4)];
    drag.ghost.style.translate = `${x}px ${y}px`;
    aim();
}

function aim() {
    const stack = document.elementsFromPoint(drag.x, drag.y);
    drag.home = Boolean(drag.from) && stack.some(node => node.id === 'sidebar');
    const cell = stack.find(node => node.classList?.contains('cell'));
    if (!cell) {
        drag.target = null;
        drag.preview.hidden = true;
        hint(drag.home ? '放開就移回清單' : '');
        return;
    }
    const { day, grade, index } = readSlot(cell.dataset.key);
    const from = Math.max(0, Math.min(PERIODS.length - drag.size, index - drag.grab));
    const block = { day, grade, from, to: from + drag.size - 1 };
    const same = drag.target;
    if (same && same.day === day && same.grade === grade && same.from === from) return;

    const allowed = drag.course.allowedGrades || [];
    const problems = allowed.length && !allowed.includes(grade)
        ? [{ hard: true, text: `這門課只開給${allowed.map(item => GRADES[item]).join('、')}` }]
        : checkPlacement(store.courses, drag.schedule, drag.course, keysOf(block));
    drag.target = { ...block, problems };
    const column = columns.find(item => item.day === day && item.grade === grade);
    drag.preview.hidden = false;
    drag.preview.className = `preview${problems[0]?.hard ? ' bad' : problems.length ? ' warn' : ''}`;
    drag.preview.style.gridColumn = `${column.start} / span ${column.tracks}`;
    drag.preview.style.gridRow = `${from + HEAD_ROWS + 1} / ${from + drag.size + HEAD_ROWS + 1}`;
    hint(`星期${DAYS[day - 1]} ${periodText(block.from, block.to)}，${GRADES[grade]}`, problems);
}

function hint(text, problems = []) {
    const box = $('#hint');
    box.hidden = !text;
    box.className = problems[0]?.hard ? 'bad' : problems.length ? 'warn' : '';
    fill(box, el('b', {}, text), problems.length > 0 && el('span', {}, `${problems[0].hard ? '不能放：' : '注意：'}${problems.map(problem => problem.text).join('；')}`));
}

/** 拖到課表邊緣時自動捲動 */
function scrollStep() {
    if (!drag) return;
    const board = $('#board');
    const rect = board.getBoundingClientRect();
    const push = (position, low, high) => (position > low && position < low + 40 ? -12 : position < high && position > high - 40 ? 12 : 0);
    if (drag.x > rect.left && drag.x < rect.right && drag.y > rect.top && drag.y < rect.bottom) {
        const [x, y] = [push(drag.x, rect.left, rect.right), push(drag.y, rect.top, rect.bottom)];
        if (x || y) {
            board.scrollBy(x, y);
            aim();
        }
    }
    requestAnimationFrame(scrollStep);
}

async function endDrag(drop) {
    const { course, from, target, home, source, ghost, preview } = drag;
    drag = null;
    document.body.classList.remove('dragging');
    source.classList.remove('lifted');
    ghost.remove();
    preview.remove();
    hint('');
    document.querySelectorAll('#timetable .cell').forEach(cell => cell.classList.remove('out', 'busy', 'best', 'open'));
    if (!drop) return;
    if (home) {
        store.edit(() => removeSlots(store.schedule, course.id, from));
        return;
    }
    if (target) await place(course, from, target, target.problems);
}

/** 真的放上去；只是提醒的問題會先問，不能放的直接說原因 */
export async function place(course, from, block, problems = checkPlacement(store.courses, scheduleWithout({ course, from }), course, keysOf(block))) {
    if (problems[0]?.hard) {
        toast(`沒有移動：${problems[0].text}`, { error: true });
        return false;
    }
    const title = parseName(course).title;
    if (problems.length && !await confirmDialog('這個時間有衝突', `${problems.map(problem => problem.text).join('；')}。還是要把${title}排在這裡嗎？`, '還是要排')) return false;
    store.edit(() => {
        removeSlots(store.schedule, course.id, from || []);
        addSlots(store.schedule, course.id, keysOf(block));
    });
    return true;
}

export const placedCount = course => slotsOf(store.schedule, course.id).length;
