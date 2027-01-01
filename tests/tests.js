import {
    applySchool, blocksOf, checkPlacement, commonFree, compareSchool, composeName, fromSchool, gradeOfClass, gradeStats, layoutColumn, listClashes, matchTitle, mergeParts,
    parseName, parseSchoolTime, slotsOf, splitCourse, teacherStats,
} from '../js/model.js';
import { cleanSchedule } from '../js/store.js';
import { buildIcs } from '../js/exporters.js';
import { pageToRows, parseLegacy, parseTeachers, rowsToItems } from '../js/importers.js';

const results = [];

async function test(name, run) {
    try {
        await run();
        results.push({ name });
    } catch (error) {
        results.push({ name, error });
    }
}

function same(actual, expected, label = '') {
    const [a, b] = [actual, expected].map(value => JSON.stringify(value));
    if (a !== b) throw new Error(`${label}\n得到 ${a}\n應為 ${b}`);
}

const make = (id, extra = {}) => ({ id, name: `${id} (選)`, teacher: '甲', periods: 2, allowedGrades: [], courseType: 'elective', isIndependent: false, semester: 1, classFilter: 'all', idFilter: 'all', ...extra });

await test('課名拆成名稱、教室、分段', () => {
    same(parseName({ name: '微積分甲〈二〉 [SS108] (必)(2)', parentId: 'x' }), { title: '微積分甲〈二〉', room: 'SS108', part: '2' });
    same(parseName({ name: '電子學(Ⅰ) (2)', parentId: 'x' }), { title: '電子學(Ⅰ)', room: '', part: '2' });
    same(parseName({ name: '電工實驗（Ⅰ） (必) [ST122]' }), { title: '電工實驗（Ⅰ）', room: 'ST122', part: '' });
    same(parseName({ name: '專題討論(1) (必)' }), { title: '專題討論(1)', room: '', part: '' });
    same(parseName({ name: '英文(校)(1)', parentId: 'x' }), { title: '英文(校)', room: '', part: '1' });
    same(composeName({ title: '電子學', type: 'required', room: 'H103', part: 2 }), '電子學 (必) [H103](2)');
});

await test('獨立必修：同年級不能重疊，A、B 班可以', () => {
    const required = make('必', { isIndependent: true, teacher: '乙' });
    const schedule = { '1-2-3': ['必'] };
    same(checkPlacement([required], schedule, make('選'), ['1-2-3']).map(item => item.hard), [true]);
    same(checkPlacement([required], schedule, make('選'), ['1-3-3']), []);
    same(checkPlacement([required], schedule, make('選', { semester: 2 }), ['1-2-3']), []);
    same(checkPlacement([{ ...required, classFilter: 'A' }], schedule, make('選', { classFilter: 'B' }), ['1-2-3']), []);
    same(checkPlacement([{ ...required, idFilter: 'A' }], schedule, make('選', { idFilter: 'B' }), ['1-2-3']), []);
});

await test('同一位老師、同一間教室跨年級也抓得到', () => {
    const other = make('甲課', { name: '甲課 (選) [ST020]' });
    const schedule = { '2-1-5': ['甲課'] };
    same(checkPlacement([other], schedule, make('新課'), ['2-4-5']).map(item => [item.kind, item.hard]), [['老師', false]]);
    same(checkPlacement([other], schedule, make('新課', { teacher: '丙', name: '新課 [ST020]' }), ['2-4-5']).map(item => item.kind), ['教室']);
    same(checkPlacement([{ ...other, name: '甲課 [ST]' }], schedule, make('新課', { teacher: '丙', name: '新課 [ST]' }), ['2-4-5']), []);
    same(checkPlacement([other], schedule, make('合班', { name: '甲課 (選)' }), ['2-4-5']), []);
});

await test('衝堂清單一組只列一次', () => {
    const courses = [make('A'), make('B')];
    const clashes = listClashes(courses, { '1-1-1': ['A'], '1-1-2': ['A'], '1-3-1': ['B'], '1-3-2': ['B'] }, 1);
    same(clashes.map(({ kind, day, periods }) => [kind, day, periods]), [['老師', 1, [0, 1]]]);
    same(listClashes(courses, { '1-1-1': ['A'], '1-3-1': ['B'] }, 2), []);
});

await test('重疊的課分欄，沒重疊的佔滿', () => {
    const courses = [make('A'), make('B'), make('C')];
    const { blocks, tracks } = layoutColumn(courses, { '1-1-1': ['A', 'B'], '1-1-2': ['A'], '1-1-5': ['C'] }, 1, 1);
    same(tracks, 2);
    same(blocks.map(block => [block.course.id, block.track, block.span]), [['A', 0, 1], ['B', 1, 1], ['C', 0, 2]]);
});

await test('中午那節算連續', () => {
    same(blocksOf({ '1-1-4': ['A'], '1-1-N': ['A'], '1-1-5': ['A'], '1-1-8': ['A'] }, 'A').map(({ from, to }) => [from, to]), [[3, 5], [8, 8]]);
});

await test('統計與空堂', () => {
    const courses = [make('必', { courseType: 'required', periods: 2 }), make('選', { teacher: '甲, 乙', periods: 3 })];
    const schedule = { '1-1-1': ['必', '選'], '1-1-2': ['必'], '1-2-3': ['選'] };
    same(gradeStats(courses, schedule, 1)[1], { required: 2, elective: 0 });
    same(gradeStats(courses, schedule, 1)[2], { required: 0, elective: 1 });
    same(teacherStats(courses, schedule, 1), [{ name: '甲', total: 5, placed: 4 }, { name: '乙', total: 3, placed: 2 }]);
    const free = commonFree(courses, schedule, 1, [2], ['乙']);
    same(['1-1', '1-2', '1-3'].map(slot => free.has(slot)), [false, true, false]);
});

await test('拆分再合併會變回原本的課', () => {
    const course = make('X', { name: '電子學 (必) [H103]', courseType: 'required', periods: 3, classFilter: 'A' });
    const parts = splitCourse(course, ['甲', '乙'], 1000);
    same(parts.map(part => [part.id, part.name, part.periods, part.teacher, part.parentId, part.classFilter]), [
        ['1000', '電子學 (必) [H103](1)', 1, '甲', 'X', 'A'], ['1001', '電子學 (必) [H103](2)', 2, '乙', 'X', 'A']]);
    const merged = mergeParts(parts);
    same([merged.id, merged.name, merged.periods, merged.teacher, merged.isSplit, 'parentId' in merged], ['X', course.name, 3, '甲, 乙', false, false]);
});

await test('學校的時間與班級寫法', () => {
    same(parseSchoolTime('四/1,2,五/6,7[HT007]').map(block => [block.day, block.from, block.to, block.room]), [[4, 0, 1, 'HT007'], [5, 6, 7, 'HT007']]);
    same(parseSchoolTime('五/3[H103] 二/6,7[H104]').map(block => [block.day, block.from, block.to, block.room]), [[2, 6, 7, 'H104'], [5, 2, 2, 'H103']]);
    same(parseSchoolTime('三/B,5,6[ST021]').map(block => [block.from, block.to]), [[4, 6]]);
    same(parseSchoolTime('五/3,4,B').map(block => [block.from, block.to]), [[2, 4]]);
    same(parseSchoolTime('二/10,11,12[M146]'), []);
    same(parseSchoolTime('一/3,4 三/3,4', 'H1').map(block => block.room), ['H1', 'H1']);
    same(['電機系1A', '電機系2-4', '電機系3,4', '電機系4,碩1,2', '電機碩1', '電機系3,電機碩1'].map(gradeOfClass), [1, 2, 3, 4, 4, 3]);
});

await test('比對課名', () => {
    same(matchTitle('電子學（Ⅰ）'), matchTitle('電子學(I)'));
    same(matchTitle('微積分甲〈一〉'), matchTitle('微積分甲(一)'));
    same(matchTitle('程式設計B', 'B'), '程式設計');
});

const saved = await (await fetch('../schedule_data.json')).json();
const courses = saved.courses_115;
const schedule = cleanSchedule(saved.schedule_115, new Set(courses.map(course => course.id)));

await test('現有資料：清掉壞掉的格子，課都還在', () => {
    const before = new Set(Object.values(saved.schedule_115).flat().filter(id => courses.some(course => course.id === id)));
    same(new Set(Object.values(schedule).flat()).size, before.size);
    const old = cleanSchedule(saved.schedule_114, new Set(saved.courses_114.map(course => course.id)));
    same(Object.keys(old).every(key => /^[1-7]-[1-4]-([1-9]|N)$/.test(key)), true);
    same(cleanSchedule({ '1-1-4.5': ['a'], '2-1-': ['a'], '1-1-2': ['gone'] }, new Set(['a'])), { '1-1-N': ['a'] });
});

await test('現有資料：課名拆開再組回去，內容不變', () => {
    for (const course of [...courses, ...saved.courses_114]) {
        const parsed = parseName(course);
        const again = parseName({ ...course, name: composeName({ ...parsed, type: course.courseType }) });
        same(again, parsed, course.name);
    }
});

// 115-1 學校課表的幾筆，涵蓋一樣、換時間、換教室、新課、停開、A/B 班
const SCHOOL = [
    { id: '1099', name: '電子學（Ⅰ）', req: 1, credit: 3, time: '五/3[H103] 二/6,7[H104]', teacher: '田青禾', dept: '360', class: '電機系2' },
    { id: '1100', name: '電工實驗（Ⅰ）', req: 1, credit: 1, time: '一/2,3,4[ST122]', teacher: '田青禾', dept: '360', class: '電機系2A' },
    { id: '1101', name: '電工實驗（Ⅰ）', req: 1, credit: 1, time: '一/7,8,9[ST122]', teacher: '田青禾', dept: '360', class: '電機系2B' },
    { id: '1119', name: '機率與統計', req: 3, credit: 3, time: '三/6,7,8[C104]', teacher: '梁新潁', dept: '360', class: '電機系3,4' },
    { id: '1128', name: '類比積體電路設計導論', req: 3, credit: 3, time: '二/5,6,7[AG204]', teacher: '林儒政', dept: '360', class: '電機系3,4' },
    { id: '1116', name: '智慧物聯網軟硬體整合實作', req: 3, credit: 3, time: '二/6,7,8[ST020]', teacher: '苗新元', dept: '360', class: '電機系3,4', stop: '2026-07-09' },
];

await test('和學校課表比對、套用後就沒有差異', () => {
    const required = { teacher: '田青禾', courseType: 'required', allowedGrades: [2] };
    const courses = [
        make('e1', { ...required, name: '電子學(Ⅰ) (必)', periods: 1, isIndependent: true }),
        make('e2', { ...required, name: '電子學(Ⅰ) (2)', periods: 2, isIndependent: true }),
        make('labA', { ...required, name: '電工實驗（Ⅰ） (必) [ST122]', periods: 3, classFilter: 'A' }),
        make('labB', { ...required, name: '電工實驗（Ⅰ） (必) [ST122]', periods: 3, classFilter: 'B' }),
        make('prob', { name: '機率與統計 (選)', teacher: '梁新潁', periods: 3, allowedGrades: [3] }),
        make('iot', { name: '智慧物聯網軟硬體整合實作 (選) [ST]', teacher: '苗新元', periods: 3, allowedGrades: [3] }),
    ];
    const schedule = {
        '5-2-3': ['e1'], '2-2-6': ['e2'], '2-2-7': ['e2'], '1-2-2': ['labA'], '1-2-3': ['labA'], '1-2-4': ['labA'], '1-2-6': ['labB'], '1-2-7': ['labB'], '1-2-8': ['labB'],
        '3-3-6': ['prob'], '3-3-7': ['prob'], '3-3-8': ['prob'], '2-3-6': ['iot'], '2-3-7': ['iot'], '2-3-8': ['iot'],
    };
    const items = SCHOOL.map(fromSchool);
    const { changes } = compareSchool(courses, schedule, 1, items);
    same(changes.map(change => change.kind), ['room', 'same', 'time', 'room', 'new', 'stopped']);
    same(changes[2].group.courses.length, 1);
    const next = applySchool(courses, schedule, 1, changes.filter(change => change.kind !== 'same'), 5000);
    const after = compareSchool(next.courses, next.schedule, 1, items);
    same(after.changes.map(change => change.kind), ['same', 'same', 'same', 'same', 'same', 'same']);
    same(next.courses.length, courses.length);
    const lab = next.courses.find(course => course.name.includes('電工實驗') && course.classFilter === 'B');
    same(slotsOf(next.schedule, lab.id).sort(), ['1-2-7', '1-2-8', '1-2-9']);
    same(courses.some(course => course.name.includes('AG204')), false, '不能改到原本的資料');
});

await test('學校的「温」當成「溫」，同一位老師不會重複新增', () => {
    const item = fromSchool({ id: '5751', name: '通信技術', req: 3, time: '五/3,4,B', teacher: '温志宏', dept: '360', class: '電機系4,碩1,2' });
    same([item.teachers, item.grade], [['溫志宏'], 4]);
    const course = make('W', { name: '通信技術 (選)', teacher: '溫志宏', periods: 3 });
    same(compareSchool([course], { '5-4-3': ['W'], '5-4-4': ['W'], '5-4-N': ['W'] }, 1, [item]).changes[0].kind, 'same');
});

await test('時間段數變了會重建，屬性保留', () => {
    const course = make('Q', { name: '測試課 (必)', courseType: 'required', isIndependent: true, periods: 3, allowedGrades: [2], classFilter: 'A', idFilter: 'odd' });
    const item = { ...fromSchool({ id: '1', name: '測試課', req: 1, time: '一/1,二/3,4[H1]', teacher: '甲', class: '電機系2A' }) };
    const { changes } = compareSchool([course], { '1-2-1': ['Q'], '1-2-2': ['Q'], '1-2-3': ['Q'] }, 1, [item]);
    same(changes[0].kind, 'time');
    const next = applySchool([course], { '1-2-1': ['Q'], '1-2-2': ['Q'], '1-2-3': ['Q'] }, 1, changes, 7);
    same(next.courses.map(part => [part.name, part.periods, part.classFilter, part.idFilter, part.isIndependent, part.isSplit]), [
        ['測試課 (必) [H1](1)', 1, 'A', 'odd', true, true], ['測試課 (必) [H1](2)', 2, 'A', 'odd', true, true]]);
    same(next.courses[0].parentId === next.courses[1].parentId, true);
    same(Object.keys(next.schedule).sort(), ['1-2-1', '2-2-3', '2-2-4']);
});

await test('Excel 表格：自己匯出的格式', () => {
    const [item, seminar] = rowsToItems([
        ['課程名稱', '授課教師', '學分', '開課學期', '屬性', '限制年級', '時間地點', '老師顏色'],
        ['必修-電工實驗（Ⅰ） B班', '田青禾', 3, '上學期', '必修', '大二', '星期一/6,7,8[ST122]', '#b6d7a8'],
        ['選修-專題', '甲, 乙', 2, '全學年', '選修', '大四／碩士', '', ''],
    ], 1);
    same([item.title, item.teachers, item.type, item.grade, item.classFilter, item.semester, item.color], ['電工實驗（Ⅰ）', ['田青禾'], 'required', 2, 'B', 1, '#b6d7a8']);
    same(item.blocks, [{ day: 1, from: 6, to: 8, room: 'ST122' }]);
    same([seminar.teachers, seminar.grade, seminar.semester, seminar.periods, seminar.blocks], [['甲', '乙'], 4, 3, 2, []]);
});

await test('Excel：分兩列寫的課收成一筆，限制年級和課表年級分開', () => {
    const items = rowsToItems([
        ['課程名稱', '授課教師', '學分', '開課學期', '屬性', '限制年級', '課表年級', '時間地點', '老師顏色'],
        ['必修-電子學(Ⅰ)', '田青禾', 2, '上學期', '獨立必修', '大二', '大二', '星期二/6,7[H104]', ''],
        ['必修-電子學(Ⅰ)', '田青禾', 1, '上學期', '獨立必修', '大二', '大二', '星期一/B[H103]', ''],
        ['選修-專題 A班', '甲', 1, '下學期', '選修', '大三, 大四／碩士, 單號', '大四／碩士', '星期一/1', ''],
        ['選修-不限年級', '乙', 1, '上學期', '選修', '', '大三', '星期一/1', ''],
    ], 1);
    same(items.length, 3);
    same([items[0].independent, items[0].periods, items[0].blocks.map(block => [block.day, block.from, block.to, block.room])], [true, 3, [[1, 4, 4, 'H103'], [2, 6, 7, 'H104']]]);
    same([items[1].grade, items[1].allowedGrades, items[1].idFilter, items[1].classFilter], [4, [3, 4], 'odd', 'A']);
    same([items[2].grade, items[2].allowedGrades], [3, []]);
});

await test('學校網頁存檔', () => {
    const rows = pageToRows(`<table><tr><th>選課代碼</th><th>課程名稱</th><th>學分</th><th>時間地點</th><th>授課教師</th><th>班級</th></tr>
        <tr><td>1104</td><td>必修-電路學（Ⅰ）</td><td>3-0</td><td>星期三/2,3,4[H104]</td><td>苗新元</td><td>電機系2</td></tr></table>`);
    const [item] = rowsToItems(rows, 1);
    same([item.title, item.type, item.grade, item.blocks], ['電路學（Ⅰ）', 'required', 2, [{ day: 3, from: 1, to: 3, room: 'H104' }]]);
});

await test('老師名單與舊版文字檔', () => {
    same(parseTeachers('\uFEFF[通訊]\r\n甲\r\n乙\r\n\r\n【IC】\r\n丙\r\n'), { 通訊: ['甲', '乙'], IC: ['丙'] });
    const old = parseLegacy('{\n電子學|甲|2 星期二/6,7;2 星期五/3|2|required|1|1\n英文|校必修|1 星期一/3,4.5|1|required\n[TEACHER_META]\n甲|#ff0000|1-1;1-2|white\n}');
    same(old.courses.map(course => [course.name, course.periods, course.semester, Boolean(course.parentId), Boolean(course.isDeptReq)]), [['電子學(1)', 2, 1, true, false], ['電子學(2)', 1, 1, true, false], ['英文', 2, 3, false, true]]);
    same(Object.keys(old.schedule).sort(), ['1-1-3', '1-1-N', '2-2-6', '2-2-7', '5-2-3']);
    same([old.colors, old.textColors, old.availability], [{ 甲: '#ff0000' }, { 甲: 'white' }, { 甲: ['1-1', '1-2'] }]);
});

await test('日曆檔：連堂一個事件、開學前的星期往後推', () => {
    const text = buildIcs([make('A', { name: '電子學 (必) [H103]' })], { '1-1-2': ['A'], '1-1-3': ['A'], '4-1-1': ['A'] }, '2026-09-09', 16);
    same(text.match(/BEGIN:VEVENT/g).length, 2);
    same(text.includes('DTSTART;TZID=Asia/Taipei:20260914T091000\r\nDTEND;TZID=Asia/Taipei:20260914T111000'), true, '週三開學，週一的課從下週開始');
    same(text.includes('DTSTART;TZID=Asia/Taipei:20260910T081000'), true);
    same(text.includes('UNTIL=20261229T155959Z'), true);
    same(text.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75 && !line.includes('\n')), true);
});

const failed = results.filter(result => result.error);
document.querySelector('#summary').textContent = failed.length ? `${failed.length} 項沒過` : `${results.length} 項全部通過`;
for (const { name, error } of results) {
    const item = document.createElement('li');
    item.textContent = error ? `${name}：${error.message}` : name;
    if (error) item.className = 'bad';
    document.querySelector('#list').append(item);
}
window.testResult = { total: results.length, failed: failed.map(({ name, error }) => `${name}：${error.message}`) };
