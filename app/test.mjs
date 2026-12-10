// core.js 回归测试：与 Python 脚本同口径（node test.mjs）
import { readFileSync } from 'node:fs';
import { countWords, precheck, snapHalfDown, parseModelJSON, validateReport, mergeSameBand, detectTaskType, transcriptionMessages, shouldSendDeviceId, dualRail, detectProviderByKey, keyLooksMismatched, buildDraft, draftIsRestorable, buildScoreCurve, renderScoreChart, buildBackup, parseBackup, mergeBackup, BACKUP_SCHEMA, backAction } from './core.js';
import { qrMatrix, _internal } from './qrcode.js';
const { rsEncode, formatInfoBits } = _internal;

let failed = 0;
const ok = (name, cond) => { console.log((cond ? '  ✓ ' : '  ✗ ') + name); if (!cond) failed++; };

console.log('字数统计（对齐 precheck.py 实测值）');
const fx = (f) => readFileSync(new URL('../skill/kaoyan-essay/tests/fixtures/' + f, import.meta.url), 'utf-8');
const vdir = new URL('../docs/validation/2026-10-08/', import.meta.url);
ok('flawed = 135 词', countWords(fx('essay-synthetic-flawed.txt')) === 135);
ok('good = 149 词', countWords(fx('essay-synthetic-good.txt')) === 149);
ok('weak = 83 词', countWords(fx('essay-synthetic-weak.txt')) === 83);
ok("don't / well-known / 84.8% 各算一词", countWords("don't well-known 84.8% a") === 4);

console.log('预检');
const pf = precheck(fx('essay-synthetic-flawed.txt'), 'english-ii', 'large');
ok('段落 3 / blank_line', pf.paragraph_count === 3 && pf.paragraph_basis === 'blank_line');
ok('length_status soft_ok（0.9）', pf.length_status === 'soft_ok');
ok('抓到 the the 重复词', pf.mechanical_flags.some((f) => f.type === 'repeated_word'));
const pw = precheck(fx('essay-synthetic-weak.txt'), 'english-ii', 'large');
ok('weak short_two_thirds', pw.length_status === 'short_two_thirds');

console.log('取整收敛');
ok('8.5 保持 8.5', snapHalfDown(8.5) === 8.5);
ok('8.75 收敛 8.5（尾数从严）', snapHalfDown(8.75) === 8.5);
ok('8.25 收敛 8.0', snapHalfDown(8.25) === 8);

console.log('模型 JSON 容错解析');
const bad = '{"a":[{"x":1}{"x":2}]}';
ok('数组漏逗号自动修复', parseModelJSON(bad).ok === true && parseModelJSON(bad).obj.a.length === 2);
ok('剥围栏', parseModelJSON('```json\n{"a":1}\n```').ok === true);
ok('带前后杂质的 JSON', parseModelJSON('报告如下：\n{"a":1}\n以上。').ok === true);
ok('真坏 JSON 报错', parseModelJSON('not json at all').ok === false);
// 生产事故回归：JSON 后跟含大括号的注释文字（真机阅卷员 B 实际失败模式）
const trailing = '{"a":{"b":1}} 注：以上 JSON 中 {"x":1} 为示例，请忽略。';
ok('JSON 后跟含大括号注释可解析', parseModelJSON(trailing).ok === true && parseModelJSON(trailing).obj.a.b === 1);

console.log('报告校验（用已入库的空跑真实报告回归）');
const rA = JSON.parse(readFileSync(new URL('graderA.json', vdir), 'utf-8'));
const rB = JSON.parse(readFileSync(new URL('graderB.json', vdir), 'utf-8'));
const vA = validateReport(rA, fx('essay-synthetic-flawed.txt'));
ok('graderA 通过', vA.failures.length === 0);
const badMeta = JSON.parse(JSON.stringify(rA)); badMeta.meta.max_score = 20;
ok('英二按20分制被打回', validateReport(badMeta, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('组合非法')));

console.log('同档合并（对齐 average_reports.py 实测 8.5）');
const m = mergeSameBand(rA, rB);
ok('合并成功且终裁 8.5 第三档', m.ok === true && m.final.final_score === 8.5 && m.final.final_band === 3);
const wA = JSON.parse(readFileSync(new URL('weakA.json', vdir), 'utf-8'));
const wB = JSON.parse(readFileSync(new URL('weakB.json', vdir), 'utf-8'));
ok('档位不一致正确转仲裁', mergeSameBand(wA, wB).reason === 'arbiter');

console.log('题型/科目自动识别');
ok('英二大作文（150词/15分）', detectTaskType('Write an essay based on the chart below. Write your answer in about 150 words on the ANSWER SHEET. (15 points)').task === 'large' && detectTaskType('Write an essay based on the chart below. Write your answer in about 150 words. (15 points)').track === 'english-ii');
ok('英一大作文（160-200词/20分）', detectTaskType('Write an essay of 160-200 words based on the picture below. (20 points)').task === 'large' && detectTaskType('Write an essay of 160-200 words based on the picture below. (20 points)').track === 'english-i');
ok('小作文（约100词/10分）', detectTaskType('Write him an email. Write your answer in about 100 words. (10 points)').task === 'small');
ok('书信关键词兜底', detectTaskType('Suppose you and Jack are going to do a survey. Write him an email to put forward your plan.').task === 'small');
ok('图表关键词兜底→英二', detectTaskType('Write an essay based on the chart below. describe and interpret the chart.').task === 'large' && detectTaskType('Write an essay based on the chart below.').track === 'english-ii');
ok('整页含PartA+B→按大作文并提示', (() => { const d = detectTaskType('Part A ... about 100 words ... (10 points) Part B ... about 150 words ... (15 points)'); return d.task === 'large' && d.evidence[0].includes('点改'); })());
ok('无线索→不乱猜', detectTaskType('hello world').task === null);

console.log('级别中文与反模板（内核 v1.4）');
const zh = JSON.parse(JSON.stringify(rA));
const SEV_ZH = { error: '错误', awkward: '欠佳', style: '润色' };
zh.sentence_edits.forEach((e) => { e.severity = SEV_ZH[e.severity] || e.severity; });
ok('中文级别（错误/欠佳/润色）通过校验', validateReport(zh, fx('essay-synthetic-flawed.txt')).failures.length === 0);
ok('旧英文级别仍兼容', validateReport(rA, fx('essay-synthetic-flawed.txt')).failures.length === 0);
const bl = JSON.parse(JSON.stringify(rA));
bl.reusable = { patterns: ['warm and happy', 'I would appreciate it if you could ...'] };
ok('可复用套话黑名单被打回', validateReport(bl, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('warm and happy')));
const badSev = JSON.parse(JSON.stringify(rA));
badSev.sentence_edits[0].severity = 'typo';
ok('非法 severity 打回', validateReport(badSev, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('severity 非法')));

console.log('转写协议（科目自动识别 + 手写修改痕迹）');
ok('combined 模式带 track_guess/task_guess/evidence/crossed_out 字段', (() => {
  const msg = JSON.stringify(transcriptionMessages([], 'combined'));
  return msg.includes('track_guess') && msg.includes('task_guess') && msg.includes('evidence')
    && msg.includes('crossed_out') && msg.includes('真题') && msg.includes('划掉');
})());
ok('essay 模式带划线/旁注规则', (() => {
  const msg = JSON.stringify(transcriptionMessages([], 'essay'));
  return msg.includes('划掉') && msg.includes('旁注') && msg.includes('保留');
})());

console.log('合并失败按 reason 分流（维度顺序不同不再被误判成"不一致"）');
const shuffled = JSON.parse(JSON.stringify(rA));
shuffled.scores.dimensions.reverse();
ok('维度顺序不同（集合相同）仍可确定性合并', mergeSameBand(rA, shuffled).ok === true);
const diffDims = JSON.parse(JSON.stringify(rA));
diffDims.scores.dimensions[0].name = '完全不同的维度名';
const md = mergeSameBand(rA, diffDims);
ok('维度集合不一致 → dimension_names（应打回重评，不进仲裁）', md.ok === false && md.reason === 'dimension_names');
ok('dimension_names 带差异明细', Array.isArray(md.detail?.only_a) && md.detail.only_a.length === 1);

console.log('报告校验补齐（与 validate_report.py 同口径）');
const noSum = JSON.parse(JSON.stringify(rA));
noSum.consistency.dimension_sum = 99;
ok('consistency.dimension_sum 不符被打回', validateReport(noSum, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('dimension_sum')));
const noField = JSON.parse(JSON.stringify(rA));
delete noField.improved_version;
ok('缺必填字段 improved_version 被打回', validateReport(noField, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('improved_version')));
const noEdits = JSON.parse(JSON.stringify(rA));
delete noEdits.sentence_edits;
ok('缺必填字段 sentence_edits 被打回', validateReport(noEdits, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('sentence_edits')));
const boolWc = JSON.parse(JSON.stringify(rA));
boolWc.meta.word_count_reported = true;
ok('word_count_reported 非整数被打回', validateReport(boolWc, fx('essay-synthetic-flawed.txt')).failures.some((f) => f.includes('word_count_reported')));

console.log('预检计数与 Python 同口径');
const manyLower = 'this is a test. another line here. third one. fourth. fifth. sixth.';
const ml = precheck(manyLower, 'english-ii', 'large').mechanical_flags.find((f) => f.type === 'lowercase_sentence_start');
ok('句首小写计数不被 3 条截断', !!ml && ml.count === 6);

console.log('设备指纹只发往内置算力通道');
ok('invite 预设才带设备头', shouldSendDeviceId({ preset: 'invite' }) === true);
ok('自带 Key 的供应商不带设备头', shouldSendDeviceId({ preset: 'deepseek' }) === false);
ok('无 preset 不带设备头', shouldSendDeviceId({}) === false);
ok('undefined 不带设备头', shouldSendDeviceId(undefined) === false);

console.log('双评汇聚尺（报告头签名元素）');
{
  const same = dualRail({ decision: 'same_band', final_score: 8.5, band_gap: 0 }, 15, { score: 8.5 }, { score: 8.5 });
  ok('同档：A/B/终裁 三行刻度比例一致（刻点垂直对齐）', (same.match(/--ratio:0\.5667/g) || []).length === 6);
  ok('同档：机制文案为脚本确定性合并', same.includes('同档 · 脚本确定性合并'));
  ok('同档：含 A/B/终裁 三行，终裁行带 dr-final', same.includes('阅卷员 A') && same.includes('阅卷员 B') && same.includes('dr-final'));
  ok('入场延迟错开（A 0ms / B 110ms / 终裁 220ms）', same.includes('--d:0ms') && same.includes('--d:110ms') && same.includes('--d:220ms'));

  const pick = dualRail({ decision: 'pick_b', final_score: 13, band_gap: 1 }, 15, { score: 10 }, { score: 13 });
  ok('差一档：机制文案标出采 B', pick.includes('差 1 档 · 第三方仲裁采 B'));
  ok('差一档：A 与 B 刻度分离', pick.includes('--ratio:0.6667') && pick.includes('--ratio:0.8667'));
  const pickA = dualRail({ decision: 'pick_a', final_score: 10, band_gap: 1 }, 15, { score: 10 }, { score: 13 });
  ok('差一档采 A 文案正确', pickA.includes('第三方仲裁采 A'));

  const over = dualRail({ decision: 'same_band', final_score: 20 }, 15, { score: 20 }, { score: 20 });
  ok('超出满分时比例夹到 1', over.includes('--ratio:1.0000'));
  const empty = dualRail({ decision: 'same_band' }, 15, undefined, undefined);
  ok('缺初评数据时显示 ? 且不崩', empty.includes('>?'));
  ok('缺初评数据时比例退化为 0', empty.includes('--ratio:0.0000'));
}

console.log('Key 识别（贴 Key 自动认供应商）');
{
  ok('OpenRouter 前缀认出', detectProviderByKey('sk-or-v1-abc123') === 'openrouter');
  ok('Anthropic 前缀认出', detectProviderByKey('sk-ant-api03-xyz') === 'anthropic');
  ok('Gemini 前缀认出', detectProviderByKey('AIzaSyABC') === 'gemini');
  ok('OpenAI proj 前缀认出', detectProviderByKey('sk-proj-' + 'a'.repeat(24)) === 'openai');
  ok('智谱 id.secret 格式认出', detectProviderByKey('0123456789abcdef.0123456789abcdef') === 'glm');
  ok('火山 UUID 认出', detectProviderByKey('123e4567-e89b-12d3-a456-426614174000') === 'ark');
  ok('国内通用 sk- 不乱猜（宁可不猜也不猜错）', detectProviderByKey('sk-' + 'a'.repeat(32)) === null);
  ok('空 Key 不猜', detectProviderByKey('') === null);
  ok('Key 与所选供应商不符时能提示', keyLooksMismatched('deepseek', 'sk-ant-api03-xyz') !== null);
  ok('Key 与所选供应商相符时不误报', keyLooksMismatched('deepseek', 'sk-' + 'a'.repeat(32)) === null);
  ok('没设格式规则的供应商不误报', keyLooksMismatched('qwen', 'sk-随便什么') === null);
  ok('空 Key 不提示', keyLooksMismatched('deepseek', '') === null);
}

console.log('草稿（页面被重载不丢作文）');
{
  const d = buildDraft({ essay: 'My essay.', prompt: 'Write about the chart.', track: 'english-ii', task: 'large' });
  ok('草稿带时间戳', typeof d.ts === 'number' && d.ts > 0);
  ok('草稿存下作文与题面', d.essay === 'My essay.' && d.prompt === 'Write about the chart.');
  ok('草稿存下科目与题型', d.track === 'english-ii' && d.task === 'large');
  ok('新草稿可恢复', draftIsRestorable(d, 0) === true);
  ok('比上次批改更早的草稿不恢复', draftIsRestorable({ ...d, ts: 100 }, 200) === false);
  ok('比上次批改更晚的草稿才恢复', draftIsRestorable({ ...d, ts: 300 }, 200) === true);
  ok('空作文空题面不恢复', draftIsRestorable(buildDraft({ essay: '   ', prompt: '' }), 0) === false);
  ok('没有草稿不恢复', draftIsRestorable(null, 0) === false);
  ok('损坏的草稿不恢复', draftIsRestorable('x', 0) === false);
  ok('undefined 不炸', draftIsRestorable(undefined, 0) === false);
}

console.log('历史成绩曲线（得分率折线 + 统计）');
{
  const mk = (id, track, task, score) => ({ id, track, task, facts: { word_count: 150 }, final: { final_score: score, final_band: 3 } });
  const h = [mk(3000, 'english-ii', 'large', 9), mk(2000, 'english-ii', 'large', 12), mk(1000, 'english-ii', 'large', 11)];
  const c = buildScoreCurve(h);
  ok('按时间正序（曲线左边是早期）', c.points[0].id === 1000 && c.points[2].id === 3000);
  ok('得分率按该题型满分折算（12/15=80%）', Math.round(c.points[1].rate * 100) === 80);
  ok('统计出批改次数', c.stats.count === 3);
  ok('平均得分率算对', Math.round(c.stats.avgRate * 100) === 71);
  ok('最高分识别正确', c.stats.best.id === 2000);
  ok('最低分识别正确', c.stats.worst.id === 3000);
  ok('不足 4 条不给趋势结论', c.stats.trendLabel.includes('样本太少'));
  ok('按科目题型分组小计', c.groups.length === 1 && c.groups[0].count === 3);

  const mixed = buildScoreCurve([mk(1, 'english-ii', 'large', 12), mk(2, 'english-i', 'large', 16)]);
  ok('不同满分制折算到同一把尺子（12/15 与 16/20 都是 80%）',
    Math.round(mixed.points[0].rate * 100) === 80 && Math.round(mixed.points[1].rate * 100) === 80);
  ok('混合题型分两组', mixed.groups.length === 2);

  const up = buildScoreCurve([1, 2, 3, 4].map((i) => mk(i * 1000, 'english-ii', 'large', 6 + i * 2)));
  ok('4 条以上能判趋势', up.stats.trend > 0.02 && up.stats.trendLabel === '最近在进步');
  const down = buildScoreCurve([1, 2, 3, 4].map((i) => mk(i * 1000, 'english-ii', 'large', 14 - i * 2)));
  ok('分数下滑能判出来', down.stats.trend < -0.02 && down.stats.trendLabel === '最近有回落');

  ok('空历史不炸', buildScoreCurve([]).points.length === 0 && buildScoreCurve([]).stats === null);
  ok('脏数据被过滤掉', buildScoreCurve([{ id: 1, track: 'x', task: 'y', final: { final_score: 5 } }]).points.length === 0);
  ok('undefined 不炸', buildScoreCurve(undefined).points.length === 0);
}

console.log('成绩曲线 SVG');
{
  const c = buildScoreCurve([
    { id: 1, track: 'english-ii', task: 'large', final: { final_score: 9 } },
    { id: 2, track: 'english-ii', task: 'large', final: { final_score: 12 } },
  ]);
  const { svg, empty } = renderScoreChart(c);
  ok('不是空图', !empty && svg.startsWith('<svg'));
  ok('有折线', svg.includes('<polyline'));
  ok('每个点一个可点的方块', (svg.match(/class="dg-point"/g) || []).length === 2);
  ok('纵轴标了百分比', svg.includes('%'));
  ok('最后一个点用强调色', svg.includes('var(--accent)'));
  ok('点带 aria-label（无障碍）', svg.includes('aria-label'));
  ok('空数据返回空图', renderScoreChart(buildScoreCurve([])).empty === true);
  const one = renderScoreChart(buildScoreCurve([{ id: 9, track: 'english-ii', task: 'large', final: { final_score: 9 } }]));
  ok('只有一条记录也能画（一个点）', !one.empty && (one.svg.match(/class="dg-point"/g) || []).length === 1);
}

console.log('QR 码编码（分享卡片要本地生成二维码，不能走第三方接口）');
{
  const fx = JSON.parse(readFileSync(new URL('./fixtures/qr-cases.json', import.meta.url), 'utf-8'));
  ok('回归 fixture 存在', Array.isArray(fx) && fx.length >= 6, `${fx && fx.length} 条`);
  let same = 0;
  for (const c of fx) {
    const m = qrMatrix(c.text);
    if (!m) { ok(`fixture ${c.text.slice(0, 24)} 可生成`, false); continue; }
    const rows = m.modules.map((r) => r.map((v) => (v ? '#' : '.')).join(''));
    const eq = m.size === c.size && m.mask === c.mask && rows.every((r, i) => r === c.rows[i]);
    if (eq) same++; else ok(`fixture ${c.text.slice(0, 24)} 未漂移`, false, `尺寸 ${m.size}/${c.size} 掩码 ${m.mask}/${c.mask}`);
  }
  ok(`全部 ${fx.length} 条 fixture 未漂移`, same === fx.length, `一致 ${same}/${fx.length}`);
}
{
  // 独立锚点 1：ISO/IEC 18004 的里德-所罗门标准测试向量
  const rs = rsEncode([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10);
  ok('里德-所罗门与 ISO 标准向量一致',
    rs.join(',') === [196, 35, 39, 119, 235, 215, 231, 226, 93, 23].join(','), rs.join(' '));

  // 独立锚点 2：已发表的格式信息常量（纠错等级 M + 掩码 0 → 101010000010010）
  const fmt = formatInfoBits(0).slice().reverse().join('');
  ok('格式信息与已发表常量一致（M + mask0）', fmt === '101010000010010', fmt);

  // 独立锚点 3：自洽——格式信息能解回自己的掩码与纠错等级 M
  // 注意位序：解掩码后 data 占据第 10-14 位，data = (纠错等级<<3) | 掩码
  const m = qrMatrix('https://duograder.pages.dev/app/');
  const bits = [];
  for (let i = 0; i <= 5; i++) bits.push(m.modules[i][8] ? 1 : 0);
  bits.push(m.modules[7][8] ? 1 : 0);
  bits.push(m.modules[8][8] ? 1 : 0);
  bits.push(m.modules[8][7] ? 1 : 0);
  for (let i = 9; i < 15; i++) bits.push(m.modules[8][14 - i] ? 1 : 0);
  let v = 0; for (let i = 0; i < 15; i++) v |= bits[i] << i;
  v ^= 0x5412;
  const data = (v >>> 10) & 0b11111;
  ok('格式信息解出纠错等级为 M', ((data >>> 3) & 3) === 0, `解出 ${(data >>> 3) & 3}`);
  ok('格式信息解出的掩码与实际用的一致', (data & 7) === m.mask, `解出 ${data & 7}，实际 ${m.mask}`);

  ok('空内容返回 null', qrMatrix('') === null);
  ok('超长内容返回 null（超过版本 6 容量）', qrMatrix('a'.repeat(200)) === null);
  ok('短内容用小版本（21×21 = 版本 1）', qrMatrix('https://a.cn').size === 21);
}

console.log('历史备份：导出 / 导入');
{
  const sample = [
    { id: 1700000000002, ts: '12-01 10:00', track: 'english-ii', task: 'large', essay: 'E2', prompt: 'P2', facts: { word_count: 150 }, final: { final_score: 8.5 }, junk: 'should-drop' },
    { id: 1700000000001, ts: '11-30 09:00', track: 'english-i', task: 'small', essay: 'E1', prompt: 'P1', facts: { word_count: 101 }, final: { final_score: 7 } },
  ];
  const bk = buildBackup(sample, { exportedAt: '2026-12-10T00:00:00.000Z', appVersion: 'test' });
  ok('备份带 schema / 条数 / 导出时间', bk.schema === BACKUP_SCHEMA && bk.count === 2 && bk.exported_at === '2026-12-10T00:00:00.000Z');
  ok('备份剔除无关字段（junk 不进去）', !('junk' in bk.entries[0]) && bk.entries[0].essay === 'E2');
  const rt = parseBackup(JSON.stringify(bk));
  ok('导出再导入可完整还原', rt.ok === true && rt.entries.length === 2 && rt.entries[0].final.final_score === 8.5 && rt.entries[1].track === 'english-i');
  ok('坏 JSON 被拒', parseBackup('{oops').ok === false);
  ok('错的 schema 被拒', parseBackup(JSON.stringify({ schema: 'other/v1', entries: [] })).ok === false);
  ok('entries 不是数组被拒', parseBackup(JSON.stringify({ schema: BACKUP_SCHEMA, entries: {} })).ok === false);
  const partial = parseBackup(JSON.stringify({ schema: BACKUP_SCHEMA, entries: [{ id: 1, track: 'english-ii', task: 'large' }, { id: 2, track: 'english-ii', task: 'large', final: {} }] }));
  ok('缺 final 的记录被跳过而不是整包失败', partial.ok === true && partial.entries.length === 1 && partial.skipped === 1);
  const mg = mergeBackup([{ id: 1700000000002 }], rt.entries);
  ok('已存在的 id 不重复导入', mg.added === 1 && mg.skipped === 1 && mg.add[0].id === 1700000000001);
  const dup = mergeBackup([], [rt.entries[0], rt.entries[0]]);
  ok('同一批里的重复 id 只导入一次', dup.added === 1 && dup.skipped === 1);
}
console.log('安卓返回键层级（先关浮层，最后才退出）');
{
  ok('报告回看优先关闭', backAction({ reviewing: true, drawer: true }) === 'review');
  ok('分享卡优先于设置与抽屉', backAction({ share: true, settings: true, drawer: true }) === 'share');
  ok('裁剪弹窗可被返回键关闭', backAction({ crop: true, drawer: true }) === 'crop');
  ok('登录弹窗可被返回键关闭', backAction({ login: true, drawer: true }) === 'login');
  ok('设置弹窗可被返回键关闭', backAction({ settings: true, drawer: true }) === 'settings');
  ok('抽屉可被返回键关闭', backAction({ drawer: true }) === 'drawer');
  ok('没有浮层才退出 App', backAction({}) === 'exit');
  ok('undefined 也不崩', backAction(undefined) === 'exit');
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
