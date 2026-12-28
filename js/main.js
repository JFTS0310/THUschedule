import { DAYS, DEPT_REQ, SEMESTERS, YEARS } from './constants.js';
import { $, confirmDialog, el, fill, icon, openDialog, toast } from './dom.js';
import { addCourse, openCheck, openCopy, openCourse, openFree, openSettings, openTeacher, field, select } from './dialogs.js';
import { downloadBackup, downloadExcel, downloadIcs, downloadOverall, downloadTeacher } from './exporters.js';
import { importFile, importSchool, loadTeacherList } from './importers.js';
import { inSemester, listClashes, teachersOf } from './model.js';
import { renderSidebar } from './sidebar.js';
import { store } from './store.js';
import { connect, discardLocal, queueSave, sync, unlock } from './sync.js';
import { renderTimetable, view } from './timetable.js';

const narrow = matchMedia('(max-width: 860px)');

// ---------- 畫面 ----------

function render() {
    document.body.classList.toggle('editing', store.editing);
    renderBar();
    renderDays();
    renderTimetable($('#timetable'), { onOpen: openCourse });
    if (store.editing) renderSidebar({ onAdd: addCourse, onOpen: openCourse, onTeacher: openTeacher });
    renderNotice();
}

function renderBar() {
    const semester = [1, 2].map(value => el('button', {
        type: 'button',
        'aria-pressed': String(store.semester === value),
        onclick: () => { view.free = null; store.setView({ currentSemester: value }); },
    }, SEMESTERS[value]));
    const names = [...new Set(store.courses.filter(course => inSemester(course, store.semester)).flatMap(teachersOf))]
        .filter(name => name !== DEPT_REQ).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    if (view.teacher && !names.includes(view.teacher)) view.teacher = '';
    fill($('#period'),
        select(YEARS.map(year => [year, `${year} 學年`]), store.year, { 'aria-label': '學年', onchange: event => { view.free = null; store.setYear(Number(event.target.value)); } }),
        el('div.segments', { role: 'group', 'aria-label': '學期' }, semester),
        select([['', '全部老師'], ...names.map(name => [name, name])], view.teacher, { 'aria-label': '只看某位老師', onchange: event => { view.teacher = event.target.value; render(); } }));

    const clashes = store.editing ? listClashes(store.courses, store.schedule, store.semester).length : 0;
    fill($('#tools'),
        store.editing && [
            el('button.square', { type: 'button', title: '復原（Ctrl+Z）', 'aria-label': '復原', disabled: !store.canUndo, onclick: () => store.undo() }, icon('undo')),
            el('button.square', { type: 'button', title: '重做（Ctrl+Y）', 'aria-label': '重做', disabled: !store.canRedo, onclick: () => store.redo() }, icon('redo')),
        ],
        el('button', { type: 'button', className: clashes ? 'alert' : '', onclick: openCheck }, clashes ? `衝堂 ${clashes}` : narrow.matches ? '檢查' : '檢查與統計'),
        el('button', { type: 'button', popoverTargetElement: $('#download-menu') }, '下載'),
        store.editing && el('button', { type: 'button', popoverTargetElement: $('#import-menu') }, '匯入'),
        el('button', { type: 'button', popoverTargetElement: $('#more-menu'), className: 'square', 'aria-label': '更多功能' }, icon('more')),
        el('button', { type: 'button', className: store.editing ? '' : 'primary', onclick: toggleEditing }, store.editing ? '結束編輯' : '編輯'));
}

/** 手機一次看一天，四個年級的字才看得清楚 */
function renderDays() {
    const { sat, sun } = store.settings;
    const days = [1, 2, 3, 4, 5, sat && 6, sun && 7].filter(Boolean);
    if (narrow.matches && !days.includes(view.day)) view.day = days.includes(new Date().getDay()) ? new Date().getDay() : 1;
    if (!narrow.matches) view.day = 0;
    fill($('#days'), days.map(day => el('button', {
        type: 'button', 'aria-pressed': String(view.day === day), onclick: () => { view.day = day; render(); },
    }, DAYS[day - 1])));
}

function renderNotice() {
    const box = $('#notice');
    const free = view.free;
    box.hidden = !free && !(sync.mode === 'static' && store.meta.dirty);
    if (free) {
        fill(box, el('span', {}, free.slots.size ? `藍色格子是共同空堂，共 ${free.slots.size} 個時段` : '沒有大家都有空的時段'),
            el('button', { type: 'button', onclick: () => { view.free = null; render(); } }, '清除標示'));
    } else if (!box.hidden) {
        fill(box, el('span', {}, '這台裝置有自己的修改，別人看不到。要公布請用「下載」裡的備份檔更新網站。'),
            el('button', { type: 'button', onclick: revert }, '改回公布的課表'));
    }
}

async function revert() {
    if (!await confirmDialog('改回公布的課表？', '這台裝置上的修改會消失，而且不能復原。', '改回公布的課表', 'danger')) return;
    try {
        await discardLocal();
        toast('已改回公布的課表');
    } catch (error) {
        toast(`讀取失敗：${error.message}`, { error: true });
    }
}

function menu(id, items) {
    fill($(id), items.filter(Boolean).map(item => (item === '-' ? el('hr') : el('button', {
        type: 'button', onclick: () => { $(id).hidePopover(); item[1](); },
    }, item[0]))));
}

function bindMenus() {
    $('#download-menu').addEventListener('beforetoggle', () => menu('#download-menu', [
        ['總表 PDF', () => downloadOverall('pdf')], ['總表圖片', () => downloadOverall('png')], ['老師個人課表 PDF', downloadTeacher], '-',
        ['Excel', () => downloadExcel().catch(error => toast(error.message, { error: true }))], ['日曆檔（.ics）', downloadIcs], store.editing && ['系統備份（.json）', downloadBackup],
    ]));
    $('#import-menu').addEventListener('beforetoggle', () => menu('#import-menu', [
        ['從學校課表更新', importSchool], ['從其他學期複製', openCopy], ['從檔案匯入', importFile],
    ]));
    $('#more-menu').addEventListener('beforetoggle', () => menu('#more-menu', [
        ['找共同空堂', openFree], ['設定', () => openSettings({ onReconnect: connect, onTheme: setTheme })],
    ]));
    // 選單對齊按鈕，靠右邊界時往左移
    document.querySelectorAll('.menu').forEach(node => node.addEventListener('toggle', event => {
        if (event.newState !== 'open') return;
        const button = [...document.querySelectorAll('#tools button')].find(item => item.popoverTargetElement === node);
        const rect = button.getBoundingClientRect();
        node.style.top = `${rect.bottom + 4}px`;
        node.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - node.offsetWidth - 8))}px`;
    }));
}

// ---------- 編輯模式 ----------

async function toggleEditing() {
    if (store.editing) {
        store.editing = false;
        sync.key = '';
        sessionStorage.removeItem('editKey');
        render();
        return;
    }
    const input = el('input', { type: 'password', autocomplete: 'current-password' });
    const error = el('p.form-error', { role: 'alert' });
    const check = async () => {
        try {
            if (await unlock(input.value)) return true;
            error.textContent = '密碼不對';
            input.select();
        } catch (problem) {
            error.textContent = problem.message;
        }
        return undefined;
    };
    const answer = openDialog({
        title: '編輯課表',
        className: 'small',
        body: el('form.form', { onsubmit: event => { event.preventDefault(); input.closest('dialog').querySelector('footer .primary').click(); } }, field('編輯密碼', input), error),
        buttons: [{ label: '取消', value: null }, { label: '開始編輯', kind: 'primary', value: check }],
    });
    input.focus();
    if (await answer) startEditing();
}

function startEditing() {
    sessionStorage.setItem('editKey', sync.key);
    localStorage.setItem('savedAppMode', 'edit');
    store.editing = true;
    render();
    queueSave();
}

function setTheme(dark) {
    localStorage.setItem('darkMode', String(dark));
    applyTheme();
}

function applyTheme() {
    const saved = localStorage.getItem('darkMode');
    const dark = saved === null ? matchMedia('(prefers-color-scheme: dark)').matches : ['true', '1', '"true"'].includes(saved);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

// ---------- 啟動 ----------

sync.onStatus = (text, tone = '') => {
    const node = $('#status');
    node.textContent = text;
    node.className = tone;
};
sync.onRemoteUpdate = () => toast('課表有新版本，已經更新');
sync.onConflict = remote => openDialog({
    title: '課表有兩個版本',
    className: 'small',
    sticky: true,
    body: el('p', {}, `${sync.mode === 'nas' ? 'NAS 上' : '公布'}的課表在 ${remote.last_updated_datetime || '之後'} 更新過，這台裝置也有還沒存的修改。要用哪一份？另一份會被換掉。`),
    buttons: [{ label: '用這台裝置的', value: 'mine' }, { label: sync.mode === 'nas' ? '用 NAS 上的' : '用公布的', value: 'remote', kind: 'primary' }],
}).then(answer => answer || 'remote');

async function start() {
    applyTheme();
    bindMenus();
    store.addEventListener('change', () => { render(); queueSave(); });
    store.addEventListener('view', render);
    narrow.addEventListener('change', render);
    addEventListener('keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.target.matches('input, textarea') || $('dialog[open]')) return;
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) { event.preventDefault(); store.undo(); }
        if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); store.redo(); }
    });
    addEventListener('beforeunload', event => {
        if (sync.mode === 'nas' && store.editing && store.meta.dirty) event.preventDefault();
    });
    if (store.hasData) render();
    await connect();
    await loadTeacherList();
    // 同一個分頁重新整理不用再輸入密碼
    const key = sessionStorage.getItem('editKey');
    if (key !== null && await unlock(key).catch(() => false)) startEditing();
    else render();
}

start();
