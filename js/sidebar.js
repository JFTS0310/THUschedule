// 編輯模式左邊的課程清單
import { SEMESTERS } from './constants.js';
import { $, el, fill, icon } from './dom.js';
import { groupLabel, inSemester, matchTitle, parseName, teachersOf } from './model.js';
import { store } from './store.js';
import { armDrag, placedCount } from './timetable.js';

const filter = { text: '', waiting: false };

export function renderSidebar({ onAdd, onOpen, onTeacher }) {
    const root = $('#sidebar');
    const list = el('div.course-list');
    const draw = () => fill(list, groups(onOpen, onTeacher));
    const waiting = store.courses.filter(course => inSemester(course, store.semester) && placedCount(course) < course.periods).length;
    const scroll = $('.course-list', root)?.scrollTop || 0;
    fill(root,
        el('div.side-head', {},
            el('h2', {}, '課程'),
            el('button.primary', { type: 'button', onclick: onAdd }, icon('plus'), '新增課程')),
        el('div.search', {}, icon('search'), el('input', {
            type: 'search', value: filter.text, placeholder: '課名或老師', 'aria-label': '搜尋課程',
            oninput: event => { filter.text = event.target.value; draw(); },
        })),
        el('label.option', {}, el('input', { type: 'checkbox', checked: filter.waiting, onchange: event => { filter.waiting = event.target.checked; draw(); } }),
            waiting ? `只看還沒排的（${waiting}）` : '只看還沒排的'),
        list);
    draw();
    list.scrollTop = scroll;
}

function groups(onOpen, onTeacher) {
    const word = matchTitle(filter.text);
    const byTeacher = new Map();
    for (const course of store.courses) {
        if (!inSemester(course, store.semester)) continue;
        if (filter.waiting && placedCount(course) >= course.periods) continue;
        if (word && !matchTitle(`${course.name}${course.teacher}`).includes(word)) continue;
        for (const name of teachersOf(course).length ? teachersOf(course) : ['未指定']) {
            if (!byTeacher.has(name)) byTeacher.set(name, []);
            byTeacher.get(name).push(course);
        }
    }
    if (!byTeacher.size) {
        return el('p.empty', {}, store.courses.length ? '沒有符合的課程。' : `${store.year} 學年還沒有課程。可以新增課程、從學校課表匯入，或複製其他學年。`);
    }
    const known = Object.values(store.categories).flat();
    const order = name => (known.includes(name) ? known.indexOf(name) : name === '校必修' ? 998 : 500);
    return [...byTeacher].sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b, 'zh-Hant')).map(([name, courses]) => teacherGroup(name, courses, onOpen, onTeacher));
}

function teacherGroup(name, courses, onOpen, onTeacher) {
    const open = Boolean(filter.text || filter.waiting) || !store.collapsed.has(name);
    const left = courses.reduce((sum, course) => sum + Math.max(0, course.periods - placedCount(course)), 0);
    const shown = new Set();
    const cards = courses.map(course => {
        const parent = course.parentId || course.id;
        if (shown.has(parent)) return null;
        shown.add(parent);
        return card(courses.filter(item => (item.parentId || item.id) === parent), onOpen);
    });
    return el('details.teacher', {
        open,
        ontoggle: event => {
            if (event.target.open === !store.collapsed.has(name) || filter.text || filter.waiting) return;
            if (event.target.open) store.collapsed.delete(name);
            else store.collapsed.add(name);
            store.persistView();
        },
    },
    el('summary', {},
        el('i.dot', { style: { background: store.colors[name] || '#ccc' } }),
        el('b', {}, name),
        el('span', {}, left ? `還有 ${left} 節` : '排完了'),
        name !== '校必修' && el('button.link', { type: 'button', onclick: event => { event.preventDefault(); onTeacher(name); } }, '設定')),
    cards);
}

function card(parts, onOpen) {
    const [course] = parts;
    const { title } = parseName(course);
    const notes = [groupLabel(course), Number(course.semester) === 3 && SEMESTERS[3]].filter(Boolean);
    return el('div.card', {},
        el('button.name', { type: 'button', onclick: () => onOpen(course) }, title),
        notes.length > 0 && el('span.muted', {}, notes.join('、')),
        el('div.pieces', {}, parts.map(part => {
            const left = part.periods - placedCount(part);
            const { room } = parseName(part);
            const text = [left > 0 ? `${left} 節` : '已排', room].filter(Boolean).join('　');
            return el(left > 0 ? 'div.piece' : 'div.piece.done', {
                title: left > 0 ? '拖到課表上，或點一下選時間' : '',
                onclick: () => onOpen(part),
                onpointerdown: event => left > 0 && !part.isLocked && armDrag(event, { course: part, size: left, grab: 0 }),
            }, text);
        })));
}
