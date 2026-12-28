// 匯出：總表圖片與 PDF、老師個人課表、Excel、日曆、備份
import { DAYS, DEPT_REQ, GRADES, PERIODS, SEMESTERS, TYPES } from './constants.js';
import { el, openDialog, saveFile, toast } from './dom.js';
import { blocksOf, groupLabel, groupsOf, inSemester, layoutColumn, localGroups, parseName, teachersOf } from './model.js';
import { field, select } from './dialogs.js';
import { store } from './store.js';
import { shownColumns, view } from './timetable.js';
import { loadXlsx } from './xlsx.js';

const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const INK = '#1d2733';
const SOFT = '#55616f';

const periodName = () => `${store.year}學年${SEMESTERS[store.semester]}`;
const current = () => store.courses.filter(course => inSemester(course, store.semester));

// ---------- 畫布文字 ----------

function write(ctx, value, x, y, size, { color = INK, weight = 400, align = 'left' } = {}) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
}

function wrap(ctx, value, width, font) {
    ctx.font = font;
    const lines = [];
    let line = '';
    // 括號跟著內容走，英文單字不拆開，真的太長才硬切
    for (const unit of value.match(/[（(〈]*(?:[A-Za-z0-9.&/-]+|[^\sA-Za-z0-9])[）)〉、，]*\s*/gu) || []) {
        if (line && ctx.measureText(line + unit.trimEnd()).width > width) {
            lines.push(line.trimEnd());
            line = '';
        }
        for (const char of unit) {
            if (line && ctx.measureText(line + char).width > width && ctx.measureText(unit).width > width) {
                lines.push(line);
                line = '';
            }
            line += char;
        }
    }
    if (line.trim()) lines.push(line.trimEnd());
    return lines;
}

/** 在框裡置中寫好幾段字，放不下就縮小 */
function writeBox(ctx, items, x, y, width, height, { color = INK, align = 'center' } = {}) {
    for (let scale = 1; ; scale -= 0.08) {
        const rows = items.filter(item => item.text).flatMap(item => {
            const size = item.size * scale;
            return wrap(ctx, item.text, width, `${item.weight || 400} ${size}px ${FONT}`).map(text => ({ text, size, weight: item.weight || 400 }));
        });
        const total = rows.reduce((sum, row) => sum + row.size * 1.28, 0);
        if (total > height && scale > 0.5) continue;
        let top = y + (height - total) / 2;
        for (const row of rows) {
            if (top + row.size > y + height + 2) break;
            write(ctx, row.text, align === 'center' ? x + width / 2 : x, top + row.size * 0.64, row.size, { color, weight: row.weight, align });
            top += row.size * 1.28;
        }
        return;
    }
}

function newCanvas(width, height, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = 'middle';
    return { canvas, ctx };
}

// ---------- 總表 ----------

function fillCourse(ctx, course, x, y, width, height) {
    const names = teachersOf(course);
    const box = () => { ctx.beginPath(); ctx.roundRect(x, y, width, height, 4); };
    if (course.isDeptReq || names.includes(DEPT_REQ)) {
        ctx.fillStyle = '#fff';
        box();
        ctx.fill();
        ctx.strokeStyle = '#ab3f2b';
        ctx.lineWidth = 1.5;
        box();
        ctx.stroke();
        return '#ab3f2b';
    }
    const color = name => store.colors[name] || '#cccccc';
    if (names.length >= 3) {
        ctx.save();
        box();
        ctx.clip();
        const shown = names.slice(0, 5);
        shown.forEach((name, index) => { ctx.fillStyle = color(name); ctx.fillRect(x + width * index / shown.length, y, width / shown.length + 1, height); });
        ctx.fillStyle = 'rgb(255 255 255 / .72)';
        ctx.fillRect(x + 4, y + 4, width - 8, height - 8);
        ctx.restore();
        return INK;
    }
    ctx.fillStyle = color(names[0]);
    box();
    ctx.fill();
    ctx.strokeStyle = names[1] ? color(names[1]) : 'rgb(0 0 0 / .18)';
    ctx.lineWidth = names[1] ? 5 : 1;
    ctx.beginPath();
    ctx.roundRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth, 4);
    ctx.stroke();
    return store.textColors[names[0]] === 'white' ? '#fff' : INK;
}

/** ratio 是紙張的高÷寬，給了就把每一節拉高到剛好填滿 */
export function drawOverall(ratio = 0, scale = 2) {
    const courses = current().filter(course => !view.teacher || teachersOf(course).includes(view.teacher));
    const TRACK = 82;
    const TIME = 66;
    const MARGIN = 36;
    const TOP = MARGIN + 104;
    let x = MARGIN + TIME;
    const saved = view.day;
    view.day = 0;
    const columns = shownColumns().map(({ day, grade }) => {
        const layout = layoutColumn(courses, store.schedule, day, grade);
        const column = { day, grade, x, width: TRACK * layout.tracks, ...layout };
        x += column.width;
        return column;
    });
    view.day = saved;
    const width = x + MARGIN;
    const ROW = Math.max(84, Math.floor((width * ratio - TOP - MARGIN) / PERIODS.length));
    const bottom = TOP + ROW * PERIODS.length;
    const { canvas, ctx } = newCanvas(width, bottom + MARGIN, scale);

    write(ctx, `東海大學電機系 ${store.year} 學年度${SEMESTERS[store.semester]}課表${view.teacher ? `　${view.teacher}` : ''}`, MARGIN, MARGIN + 14, 28, { weight: 700 });
    PERIODS.forEach((period, index) => {
        const y = TOP + ROW * index;
        ctx.fillStyle = period.id === 'N' ? '#e6ebf0' : index % 2 ? '#f7f9fa' : '#fff';
        ctx.fillRect(MARGIN, y, width - MARGIN * 2, ROW);
        write(ctx, period.label, MARGIN + TIME / 2, y + ROW / 2 - 18, 20, { weight: 700, align: 'center' });
        write(ctx, period.start, MARGIN + TIME / 2, y + ROW / 2 + 6, 13, { color: SOFT, align: 'center' });
        write(ctx, period.end, MARGIN + TIME / 2, y + ROW / 2 + 23, 13, { color: SOFT, align: 'center' });
    });
    const line = (x1, y1, x2, y2, color, size) => { ctx.strokeStyle = color; ctx.lineWidth = size; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    PERIODS.forEach((_, index) => line(MARGIN, TOP + ROW * index, width - MARGIN, TOP + ROW * index, '#d3dae1', 1));

    columns.forEach((column, index) => {
        const newDay = index === 0 || columns[index - 1].day !== column.day;
        line(column.x, TOP - (newDay ? 58 : 28), column.x, bottom, newDay ? '#55616f' : '#d3dae1', newDay ? 1.6 : 1);
        if (newDay) {
            const end = columns.filter(item => item.day === column.day).at(-1);
            write(ctx, `星期${DAYS[column.day - 1]}`, (column.x + end.x + end.width) / 2, TOP - 44, 20, { weight: 700, align: 'center' });
        }
        writeBox(ctx, [{ text: GRADES[column.grade], size: 15 }], column.x, TOP - 28, column.width, 26, { color: SOFT });
        for (const { course, from, to, track, span } of column.blocks) {
            const left = column.x + TRACK * track + 2;
            const y = TOP + ROW * from + 2;
            const boxWidth = TRACK * span - 4;
            const boxHeight = ROW * (to - from + 1) - 4;
            const ink = fillCourse(ctx, course, left, y, boxWidth, boxHeight);
            const { title, room } = parseName(course);
            writeBox(ctx, [{ text: title, size: 16, weight: 700 }, { text: groupLabel(course), size: 13, weight: 700 }, { text: teachersOf(course).join('、'), size: 13 }, { text: room, size: 13, weight: 700 }],
                left + 5, y + 4, boxWidth - 10, boxHeight - 8, { color: ink });
        }
    });
    line(width - MARGIN, TOP - 58, width - MARGIN, bottom, '#55616f', 1.6);
    line(MARGIN, bottom, width - MARGIN, bottom, '#55616f', 1.6);
    line(MARGIN, TOP, width - MARGIN, TOP, '#55616f', 1.6);
    return canvas;
}

// ---------- 老師個人課表 ----------

export function drawTeacher(name) {
    const WIDTH = 1240;
    const HEIGHT = 1754;
    const { canvas, ctx } = newCanvas(WIDTH, HEIGHT, 2);
    const courses = current().filter(course => teachersOf(course).includes(name));
    const events = store.events[name] || [];
    const blocks = courses.flatMap(course => blocksOf(store.schedule, course.id).map(block => ({ ...block, course })));
    const days = [1, 2, 3, 4, 5, 6, 7].filter(day => day <= 5 || blocks.some(block => block.day === day) || events.some(event => Number(event.day) === day));

    write(ctx, `東海大學電機系${store.year}學年度第${store.semester}學期`, WIDTH / 2, 92, 38, { weight: 700, align: 'center' });
    write(ctx, '教師授課時間表', WIDTH / 2, 144, 38, { weight: 700, align: 'center' });
    write(ctx, '單位系所: 電機工程學系', 70, 206, 24, { weight: 700 });
    write(ctx, `教師姓名: ${name}`, 70, 242, 24, { weight: 700 });

    const LEFT = 70;
    const TOP = 272;
    const LABEL = 92;
    const TIME = 96;
    const HEAD = 56;
    const RIGHT = WIDTH - 70;
    const bottom = HEIGHT - 80;
    const row = (bottom - TOP - HEAD) / PERIODS.length;
    const wide = (RIGHT - LEFT - LABEL - TIME) / days.length;
    const start = LEFT + LABEL + TIME;
    ctx.fillStyle = '#e8f0f5';
    ctx.fillRect(LEFT, TOP, RIGHT - LEFT, HEAD);
    ctx.fillStyle = '#f0f0f0';
    const noon = PERIODS.findIndex(period => period.id === 'N');
    ctx.fillRect(LEFT, TOP + HEAD + row * noon, RIGHT - LEFT, row);
    const line = (x1, y1, x2, y2, size, color = '#000') => { ctx.strokeStyle = color; ctx.lineWidth = size; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };

    write(ctx, '節次', LEFT + (LABEL + TIME) / 2, TOP + HEAD / 2, 24, { weight: 700, align: 'center' });
    days.forEach((day, index) => write(ctx, `星期${DAYS[day - 1]}`, start + wide * (index + 0.5), TOP + HEAD / 2, 24, { weight: 700, align: 'center' }));
    PERIODS.forEach((period, index) => {
        const y = TOP + HEAD + row * index;
        write(ctx, period.id === 'N' ? '4.5(B)' : `第${period.label}節`, LEFT + LABEL / 2, y + row / 2, 21, { weight: 700, align: 'center' });
        write(ctx, period.start, LEFT + LABEL + TIME / 2, y + row / 2 - 14, 20, { align: 'center' });
        write(ctx, period.end, LEFT + LABEL + TIME / 2, y + row / 2 + 14, 20, { align: 'center' });
        line(LEFT, y, RIGHT, y, index === 0 ? 2 : 1, index === 0 ? '#000' : '#999');
    });
    [LABEL, LABEL + TIME, ...days.slice(1).map((_, index) => LABEL + TIME + wide * (index + 1))].forEach((offset, index) => line(LEFT + offset, index === 0 ? TOP + HEAD : TOP, LEFT + offset, bottom, index === 1 ? 2 : 1, index === 1 ? '#000' : '#999'));
    [noon, noon + 1].forEach(index => { const y = TOP + HEAD + row * index; line(LEFT, y - 2, RIGHT, y - 2, 1.5); line(LEFT, y + 2, RIGHT, y + 2, 1.5); });
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.strokeRect(LEFT, TOP, RIGHT - LEFT, bottom - TOP);
    ctx.strokeRect(LEFT - 5, TOP - 5, RIGHT - LEFT + 10, bottom - TOP + 10);

    days.forEach((day, column) => PERIODS.forEach((period, index) => {
        const items = [];
        let seminar = false;
        for (const { course } of blocks.filter(block => block.day === day && block.from <= index && block.to >= index)) {
            const { title, room } = parseName(course);
            // 專題、專討開在好幾個年級，個人課表只寫一次
            if (/專討|專題/.test(title)) {
                if (seminar) continue;
                seminar = true;
            }
            items.push({ text: title.replace(/\(校\)/g, ''), size: 22, weight: 700 }, { text: room, size: 19, weight: 700 });
        }
        const x = start + wide * column;
        const y = TOP + HEAD + row * index;
        const own = events.filter(event => Number(event.day) === day && event.period === period.id);
        own.forEach(event => items.push({ text: event.type, size: 21, weight: 700 }, { text: event.location, size: 17 }));
        if (own.length) {
            ctx.setLineDash([6, 4]);
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 7, y + 8, wide - 14, row - 16);
            ctx.setLineDash([]);
        }
        writeBox(ctx, items, x + 10, y + 8, wide - 20, row - 16, { color: '#000' });
    }));
    return canvas;
}

// ---------- PDF ----------

/** 把畫布包成單頁 PDF，頁面大小單位是公釐 */
export async function canvasToPdf(canvas, pageWidth, pageHeight, margin = 0) {
    const blob = await new Promise(resolve => { canvas.toBlob(resolve, 'image/jpeg', 0.93); });
    const image = new Uint8Array(await blob.arrayBuffer());
    const point = 72 / 25.4;
    const [width, height] = [pageWidth * point, pageHeight * point];
    const ratio = Math.min((width - margin * 2 * point) / canvas.width, (height - margin * 2 * point) / canvas.height);
    const [w, h] = [canvas.width * ratio, canvas.height * ratio];
    const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((width - w) / 2).toFixed(2)} ${((height - h) / 2).toFixed(2)} cm /Im0 Do Q`;
    const encoder = new TextEncoder();
    const pieces = [];
    const offsets = [];
    let size = 0;
    const push = data => { const bytes = typeof data === 'string' ? encoder.encode(data) : data; pieces.push(bytes); size += bytes.length; };
    const object = (number, ...body) => { offsets[number] = size; push(`${number} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
    push('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width.toFixed(2)} ${height.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    object(4, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`, image, '\nendstream');
    object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const xref = size;
    push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map(number => `${String(offsets[number]).padStart(10, '0')} 00000 n \n`).join('')}`);
    push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(pieces, { type: 'application/pdf' });
}

export async function downloadOverall(type) {
    const name = `東海電機課表_${periodName()}${view.teacher ? `_${view.teacher}` : ''}`;
    const canvas = drawOverall(type === 'pdf' ? (297 - 12) / (420 - 12) : 0);
    if (type === 'pdf') saveFile(`${name}.pdf`, await canvasToPdf(canvas, 420, 297, 6));
    else canvas.toBlob(blob => saveFile(`${name}.png`, blob));
    toast('已下載課表');
}

const teachersNow = () => [...new Set(current().flatMap(teachersOf))].filter(name => name !== DEPT_REQ).sort((a, b) => a.localeCompare(b, 'zh-Hant'));

export async function downloadTeacher() {
    const names = teachersNow();
    if (!names.length) { toast('這學期還沒有課程'); return; }
    const picker = select(names.map(name => [name, name]), names.includes(view.teacher) ? view.teacher : names[0]);
    const name = await openDialog({
        title: '下載老師個人課表',
        className: 'small',
        body: field('老師', picker),
        buttons: [{ label: '取消', value: null }, { label: '下載 PDF', kind: 'primary', value: () => picker.value }],
    });
    if (!name) return;
    saveFile(`${name}_${store.year}_${store.semester}學期_課表.pdf`, await canvasToPdf(drawTeacher(name), 210, 297));
    toast(`已下載 ${name} 的課表`);
}

// ---------- Excel ----------

export function excelRows() {
    const rows = [['課程名稱', '授課教師', '節數', '開課學期', '屬性', '限制年級', '課表年級', '時間地點', '老師顏色']];
    for (const semester of [1, 2, 3]) {
        const own = store.courses.filter(course => Number(course.semester) === semester);
        for (const { courses, teachers, blocks, classFilter } of localGroups(own, store.schedule, semester)) {
            const [course] = courses;
            const type = course.courseType === 'none' ? '無' : TYPES[course.courseType];
            const { title } = parseName(course);
            const times = blocks.map(({ day, from, to, room }) => `星期${DAYS[day - 1]}/${PERIODS.slice(from, to + 1).map(period => period.label).join(',')}${room ? `[${room}]` : ''}`);
            rows.push([
                `${type === '無' ? '' : `${type}-`}${title}${classFilter !== 'all' && !title.endsWith(classFilter) ? ` ${classFilter}班` : ''}`,
                teachers.join(', '),
                courses.reduce((sum, part) => sum + part.periods, 0),
                SEMESTERS[semester],
                course.isIndependent ? `獨立${type}` : type,
                [...course.allowedGrades.map(grade => GRADES[grade]), { odd: '單號', even: '雙號' }[groupsOf(course).idFilter]].filter(Boolean).join(', '),
                blocks.length ? GRADES[blocks[0].grade] : '',
                [...new Set(times)].join(' '),
                store.colors[teachers[0]] || '#cccccc',
            ]);
        }
    }
    return rows;
}

export async function downloadExcel() {
    if (!store.courses.length) { toast('這學年還沒有課程'); return; }
    const XLSX = await loadXlsx();
    const sheet = XLSX.utils.aoa_to_sheet(excelRows());
    sheet['!cols'] = [30, 20, 6, 10, 10, 18, 12, 34, 10].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, '課表');
    saveFile(`東海電機排課_${store.year}學年.xlsx`, new Blob([XLSX.write(book, { bookType: 'xlsx', type: 'array' })]));
    toast('已下載 Excel');
}

// ---------- 日曆 ----------

/** startDate 是開學日（YYYY-MM-DD），每門課從開學後第一次上課那天開始，每週重複 */
export function buildIcs(courses, schedule, startDate, weeks) {
    const start = new Date(`${startDate}T00:00:00`);
    const pad = value => String(value).padStart(2, '0');
    const dateText = date => `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
    const last = new Date(start);
    last.setDate(last.getDate() + weeks * 7 - 1);
    const escape = text => text.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
    const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//THU EE//Schedule//ZH-TW', 'CALSCALE:GREGORIAN',
        'BEGIN:VTIMEZONE', 'TZID:Asia/Taipei', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE'];
    for (const course of courses) {
        const { title, room } = parseName(course);
        blocksOf(schedule, course.id).forEach((block, index) => {
            const date = new Date(start);
            date.setDate(date.getDate() + (block.day - (start.getDay() || 7) + 7) % 7);
            const time = text => `${text.replace(':', '')}00`;
            lines.push('BEGIN:VEVENT', `UID:${course.id}-${index}-${dateText(start)}@thuschedule`, `DTSTAMP:${stamp}`,
                `DTSTART;TZID=Asia/Taipei:${dateText(date)}T${time(PERIODS[block.from].start)}`,
                `DTEND;TZID=Asia/Taipei:${dateText(date)}T${time(PERIODS[block.to].end)}`,
                `RRULE:FREQ=WEEKLY;UNTIL=${dateText(last)}T155959Z`,
                `SUMMARY:${escape(title)}`, ...(room ? [`LOCATION:${escape(room)}`] : []),
                `DESCRIPTION:${escape(`${teachersOf(course).join('、')}　${GRADES[block.grade]}${groupLabel(course) ? `　${groupLabel(course)}` : ''}`)}`,
                'END:VEVENT');
        });
    }
    lines.push('END:VCALENDAR');
    return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** 日曆格式規定一行最多 75 個位元組，中文一個字算 3 個 */
function foldLine(line) {
    const encoder = new TextEncoder();
    let result = '';
    let size = 0;
    for (const char of line) {
        const bytes = encoder.encode(char).length;
        if (size + bytes > 74) {
            result += '\r\n ';
            size = 1;
        }
        result += char;
        size += bytes;
    }
    return result;
}

export async function downloadIcs() {
    const names = teachersNow();
    const picker = select([['', '全部課程'], ...names.map(name => [name, name])], view.teacher);
    const guess = store.semester === 1 ? `${store.year + 1911}-09-08` : `${store.year + 1912}-02-17`;
    const start = el('input', { type: 'date', value: guess, required: true });
    const weeks = el('input', { type: 'number', min: 1, max: 30, value: 16 });
    const answer = await openDialog({
        title: '匯出到日曆',
        className: 'small',
        sticky: true,
        body: el('div.form', {}, field('老師', picker), el('div.pair', {}, field('開學日', start), field('上課週數', weeks)), el('p.muted', {}, '開學日請照學校行事曆改。下載的 .ics 檔可以匯入 Google 日曆或 iPhone 行事曆。')),
        buttons: [{ label: '取消', value: null }, { label: '下載', kind: 'primary', value: () => (start.value && Number(weeks.value) > 0 ? true : undefined) }],
    });
    if (!answer) return;
    const courses = current().filter(course => !picker.value || teachersOf(course).includes(picker.value));
    saveFile(`東海電機課表_${periodName()}${picker.value ? `_${picker.value}` : ''}.ics`, new Blob([buildIcs(courses, store.schedule, start.value, Number(weeks.value))], { type: 'text/calendar' }));
    toast('已下載日曆檔');
}

export function downloadBackup() {
    const name = `東海電機排課_全學年備份_${new Date().toLocaleDateString('sv')}.json`;
    saveFile(name, new Blob([JSON.stringify(store.serialize(), null, 2)], { type: 'application/json' }));
    toast('已下載備份，裡面有所有學年的資料');
}
