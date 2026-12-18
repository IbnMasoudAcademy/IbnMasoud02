#!/usr/bin/env python3
"""
Ibn Masoud Academy (V3.9) — Content Validator, Hybrid Static JSON & Workbook Builder
Reads content/lessons/L*.json, content/trees.json, content/images.json,
validates every item against Technical-Spec-Institute-V3.9.md Section 6,
and writes content/subjects/{subject_id}.json, content/manifest.json, and content/out/workbook.xlsx (no student PII).
"""
import base64
import glob
import hashlib
import json
import os
import sys
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_XLSX = os.path.join(ROOT, 'out', 'workbook.xlsx')
SUBJECTS_DIR = os.path.join(ROOT, 'subjects')

TYPE_EN_TO_AR = {
    'tf': 'صح وخطأ', 'mcq': 'اختيار', 'multi': 'أكمل', 'card': 'بطاقة',
    'cmp': 'مقارنة', 'dia': 'رسم', 'ord': 'ترتيب', 'sc': 'مقالي'
}

DEFAULT_BLUEPRINT = {
    'total': 20, 'minutes': 120,
    'sections': [
        {'key': 'q1', 'title': 'السؤال الأول: صح أو خطأ مع التصويب', 'parts': [{'type': 'tf', 'count': 10, 'marks': 5}]},
        {'key': 'q2', 'title': 'السؤال الثاني: أكمل', 'parts': [{'type': 'multi', 'count': 10, 'marks': 5}]},
        {'key': 'q3', 'title': 'السؤال الثالث', 'parts': [{'type': 'cmp', 'count': 3, 'marks': 3}, {'type': 'dia', 'count': 1, 'marks': 2}]},
        {'key': 'q4', 'title': 'السؤال الرابع: مقالي', 'parts': [{'type': 'sc', 'count': 1, 'marks': 5}]}
    ]
}

SETTINGS = [
    ('course_name', 'أكاديمية ابن مسعود للعلوم الشرعية'),
    ('course_code', 'IMS'),
    ('app_title', 'أكاديمية ابن مسعود'),
    ('teacher_name', 'أستاذ المادة'),
    ('signature', 'إدارة أكاديمية ابن مسعود للعلوم الشرعية'),
    ('app_url', ''),
    ('wa_group_url', ''),
    ('first_seat', '1001'),
    ('pin_length', '4'),
    ('token_days', '30'),
    ('daily_size', '15'),
    ('mastery_goal', '0.8'),
    ('stale_days', '7'),
    ('remind_idle_days', '3'),
    ('poll_seconds', '60'),
    ('exam_grace_sec', '90'),
    ('home_figure', 'peaks'),
    ('mock_blueprint', json.dumps(DEFAULT_BLUEPRINT, ensure_ascii=False)),
    ('guide_student_url', ''),
    ('guide_teacher_url', ''),
    ('guide_supervisor_url', '')
]

SOURCES = [
    ('FM', 'الفقه الميسر في ضوء الكتاب والسنة — مجمع الملك فهد'),
    ('MN', 'اختصار شرح المنة في اعتقاد أهل السنة — د. ياسر برهامي'),
    ('F1', 'موضع امتحانات نهائية متكرر'),
    ('F2', 'مسألة أصولية مركزية في المقرر'),
    ('Y1', 'تطبيقات وتدريبات دورية'),
    ('T', 'إضافة الأستاذ')
]

SEED_CLASSES = [['prep', 'الفرقة التمهيدية', 'نعم']]
SEED_TEACHERS = [
    ['T01', 'د. محمد القاضي', '', '', 'teacher', 'نعم'],
    ['T02', 'د. عمر مصطفى', '', '', 'teacher', 'نعم'],
    ['T03', 'د. هشام فاروق', '', '', 'teacher', 'نعم'],
    ['T04', 'الشيخ عبيد عبدالمنعم', '', '', 'teacher', 'نعم']
]
SEED_SUBJECTS = [
    ['prep_fiqh', 'prep', 'الفقه الميسر', 'علمي', '1 و 2', 'نعم', 15, 0.8, json.dumps(DEFAULT_BLUEPRINT, ensure_ascii=False), 'الفقه'],
    ['prep_aqeedah', 'prep', 'اختصار شرح المنة في العقيدة', 'علمي', '1 و 2', 'نعم', 15, 0.8, json.dumps(DEFAULT_BLUEPRINT, ensure_ascii=False), 'العقيدة'],
    ['prep_qadaya', 'prep', 'قضية السلفية قواعد وأصول', 'علمي', '1 و 2', 'نعم', 15, 0.8, '', 'السلفية'],
    ['prep_tazkiyah', 'prep', 'تزكية النفوس (د. أحمد فريد)', 'علمي', '1', 'نعم', 15, 0.8, '', 'التزكية'],
    ['prep_nawawi', 'prep', 'الأربعون النووية', 'علمي', '2', 'لا', 15, 0.8, '', 'الأربعون'],
    ['prep_tilawah', 'prep', 'تصحيح التلاوة والقرآن', 'تلاوة', '1 و 2', 'نعم', 10, 0.8, '', 'التلاوة']
]
SEED_ASSIGNMENTS = [
    ['T01', 'prep', 'prep_fiqh', 'teacher'],
    ['T02', 'prep', 'prep_aqeedah', 'teacher'],
    ['T01', 'prep', 'prep_qadaya', 'teacher'],
    ['T03', 'prep', 'prep_tazkiyah', 'teacher'],
    ['T03', 'prep', 'prep_nawawi', 'teacher'],
    ['T04', 'prep', 'prep_tilawah', 'teacher']
]


def md5_short(text):
    digest = hashlib.md5(text.encode('utf-8')).digest()
    return base64.urlsafe_b64encode(digest).decode('ascii').rstrip('=')[:12]


def validate_item(it, lesson_n, trees, images, seen_ids):
    errs = []
    iid = str(it.get('id', '')).strip()
    if not iid:
        errs.append('missing id')
    elif iid in seen_ids:
        errs.append(f'duplicate id {iid}')
    seen_ids.add(iid)

    t = it.get('t')
    if t not in TYPE_EN_TO_AR:
        errs.append(f'{iid}: invalid type {t}')
    if not str(it.get('q', '')).strip():
        errs.append(f'{iid}: empty q')
    if it.get('l') != lesson_n:
        errs.append(f'{iid}: lesson mismatch {it.get("l")} != {lesson_n}')

    if t == 'tf':
        if not isinstance(it.get('a'), bool):
            errs.append(f'{iid}: tf.a must be bool')
        elif it['a'] is False:
            if not str(it.get('c', '')).strip():
                errs.append(f'{iid}: tf false missing correction c')
            if not isinstance(it.get('d'), list) or len(it['d']) < 2:
                errs.append(f'{iid}: tf false needs >=2 wrong corrections d')
    elif t == 'mcq':
        if not str(it.get('a', '')).strip() or not isinstance(it.get('d'), list) or len(it['d']) < 2:
            errs.append(f'{iid}: mcq needs a and >=2 d')
    elif t == 'multi':
        if not isinstance(it.get('a'), list) or len(it['a']) < 1 or not isinstance(it.get('d'), list) or len(it['d']) < 1:
            errs.append(f'{iid}: multi needs >=1 a and >=1 d')
    elif t == 'card':
        if not str(it.get('a', '')).strip():
            errs.append(f'{iid}: card missing a')
    elif t == 'cmp':
        if not isinstance(it.get('h'), list) or len(it['h']) != 2 or not isinstance(it.get('rows'), list) or len(it['rows']) < 1:
            errs.append(f'{iid}: cmp needs h[2] and rows>=1')
    elif t == 'dia':
        if it.get('img') not in images:
            errs.append(f'{iid}: dia img {it.get("img")} not in images.json')
        if not isinstance(it.get('spots'), list) or len(it['spots']) < 2 or not it.get('name'):
            errs.append(f'{iid}: dia needs spots and name')
    elif t == 'ord':
        if not isinstance(it.get('a'), list) or len(it['a']) < 2:
            errs.append(f'{iid}: ord needs >=2 steps')
    elif t == 'sc':
        if not isinstance(it.get('pts'), list) or len(it['pts']) < 2:
            errs.append(f'{iid}: sc needs >=2 pts')
        if it.get('tree') not in trees:
            errs.append(f'{iid}: sc tree {it.get("tree")} not in trees.json')
    return errs


def item_to_row(it, subj_id):
    t = it['t']
    ans = corr = wrong = ''
    exp = it.get('e') or it.get('note') or ''
    data = {}
    if t == 'tf':
        ans = 'صح' if it['a'] else 'خطأ'
        if not it['a']:
            corr = it['c']
            wrong = ' | '.join(it['d'])
    elif t == 'mcq':
        ans = it['a']
        wrong = ' | '.join(it['d'])
        if it.get('img'):
            data['img'] = it['img']
    elif t == 'multi':
        ans = ' | '.join(it['a'])
        wrong = ' | '.join(it['d'])
    elif t == 'card':
        ans = it['a']
        data['k'] = it.get('k', 'فكرة')
        if it.get('flow'):
            data['flow'] = it['flow']
    elif t == 'cmp':
        data = {'h': it['h'], 'rows': it['rows']}
    elif t == 'dia':
        data = {k: it[k] for k in ('img', 'spots', 'name', 'name_d', 'use', 'extra', 'printed') if k in it}
    elif t == 'ord':
        ans = ' | '.join(it['a'])
    elif t == 'sc':
        ans = ' | '.join(it['pts'])
        data = {'tree': it['tree']}

    return [
        it['id'], it['l'], TYPE_EN_TO_AR[t], it['q'], ans, corr, wrong, exp,
        ' '.join(it.get('s', [])), 'نعم' if it.get('trap') else '', 'نعم',
        json.dumps(data, ensure_ascii=False) if data else '', 'البنك', '', subj_id
    ]


def style_sheet(ws, headers):
    ws.sheet_view.rightToLeft = True
    ws.freeze_panes = 'A2'
    ws.append(headers)
    hfont = Font(name='Arial', size=11, bold=True, color='FFFFFF')
    hfill = PatternFill(start_color='0F5132', end_color='0F5132', fill_type='solid')
    for cell in ws[1]:
        cell.font = hfont
        cell.fill = hfill
        cell.alignment = Alignment(horizontal='right', vertical='center', wrap_text=True)


def main():
    trees = json.load(open(os.path.join(ROOT, 'trees.json'), encoding='utf-8'))
    images = json.load(open(os.path.join(ROOT, 'images.json'), encoding='utf-8'))
    lesson_files = sorted(glob.glob(os.path.join(ROOT, 'lessons', 'L*.json')))
    if not lesson_files:
        print('ERROR: No lesson files found!', file=sys.stderr)
        sys.exit(1)

    lessons = []
    all_items = []
    seen_ids = set()
    all_errs = []
    for lf in lesson_files:
        doc = json.load(open(lf, encoding='utf-8'))
        ln = doc['n']
        lessons.append((ln, doc['name'], doc['subj'], doc.get('unlocked', True)))
        for it in doc['items']:
            all_errs.extend(validate_item(it, ln, trees, images, seen_ids))
            all_items.append((it, doc['subj']))

    if all_errs:
        print(f'VALIDATION FAILED ({len(all_errs)} errors):', file=sys.stderr)
        for e in all_errs[:30]:
            print('  -', e, file=sys.stderr)
        sys.exit(1)

    os.makedirs(SUBJECTS_DIR, exist_ok=True)
    src_map = dict(SOURCES)
    manifest = {}
    for subj_id in sorted({s for _, _, s, _ in lessons}):
        sub_lessons = [{'n': n, 'name': name, 'subj': s} for n, name, s, _ in sorted(lessons) if s == subj_id]
        sub_items = [it for it, s in all_items if s == subj_id]
        sub_trees = {tid: tobj for tid, tobj in trees.items() if tobj.get('subj') == subj_id}
        used_imgs = {it['img'] for it in sub_items if it.get('img') in images}
        sub_imgs = {ik: images[ik] for ik in used_imgs}
        payload = {
            'v': 1, 'subjectId': subj_id, 'lessons': sub_lessons,
            'src': src_map, 'trees': sub_trees, 'items': sub_items, 'images': sub_imgs
        }
        jtxt = json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
        ver = md5_short(jtxt)
        with open(os.path.join(SUBJECTS_DIR, f'{subj_id}.json'), 'w', encoding='utf-8') as f:
            f.write(jtxt)
        manifest[subj_id] = {'v': ver, 'lessons': len(sub_lessons), 'count': len(sub_items), 'url': f'content/subjects/{subj_id}.json'}

    with open(os.path.join(ROOT, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    wb = openpyxl.Workbook()
    wb.remove(wb.active)

    for name, head, rows, hide in [
        ('الإعدادات', ['key', 'value'], SETTINGS, False),
        ('الفرق', ['class_id', 'الاسم', 'مفعّل'], SEED_CLASSES, False),
        ('المعلمون', ['teacher_id', 'الاسم', 'الهاتف', 'الرقم السري', 'الدور', 'مفعّل'], SEED_TEACHERS, False),
        ('المواد', ['subject_id', 'الفرقة', 'الاسم', 'النوع', 'الفصل الدراسي', 'مفعّل', 'حجم المراجعة', 'هدف الإتقان', 'خطة التجريبي (JSON)', 'الاسم المختصر'], SEED_SUBJECTS, False),
        ('إسناد المعلمين', ['teacher_id', 'class_id', 'subject_id', 'الدور'], SEED_ASSIGNMENTS, False),
        ('الدروس', ['الرقم', 'الاسم', 'المادة', 'مفتوح'], [[n, nm, s, 'نعم' if u else 'لا'] for n, nm, s, u in sorted(lessons)], False),
        ('المصادر', ['الرمز', 'الاسم'], SOURCES, False),
        ('المشجرات', ['المعرف', 'العنوان', 'الشجرة (JSON)', 'المادة', 'الدرس'], [
            [tid, tobj.get('t', tid), json.dumps({k: v for k, v in tobj.items() if k not in ('subj', 'l')}, ensure_ascii=False), tobj.get('subj', ''), tobj.get('l', '')]
            for tid, tobj in trees.items()
        ], False),
        ('الأسئلة', ['المعرف', 'الدرس', 'النوع', 'السؤال', 'الإجابة', 'التصويب', 'بدائل خاطئة', 'الشرح', 'المصدر', 'فخ', 'مفعّل', 'بيانات', 'أضافه', 'تاريخ الإضافة', 'المادة'], [item_to_row(it, s) for it, s in all_items], False),
        ('الصور', ['المفتاح', 'العرض', 'الارتفاع', 'الجزء 1', 'الجزء 2'], [[ik, im['w'], im['h'], im['src'][:30000], im['src'][30000:60000]] for ik, im in images.items()], True),
    ]:
        ws = wb.create_sheet(name)
        style_sheet(ws, head)
        if hide:
            ws.sheet_state = 'hidden'
        for r in rows:
            ws.append(list(r))

    for sname, shead in [
        ('الطلاب', ['رقم الجلوس', 'الاسم', 'الرقم السري', 'مفعّل', 'آخر دخول', 'مرات الدخول', 'رقم الهاتف', 'تاريخ الإضافة', 'أضيف من', 'آخر اطلاع على الرسائل', 'آخر اطلاع على الإشعارات', 'الفرقة']),
        ('الحضور', ['رقم الجلوس', 'الاسم', 'عدد مرات الحضور', 'نسبة الحضور']),
        ('جلسات الحضور', ['session_id', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'أرقام الحاضرين', 'عدد الحاضرين', 'ملاحظة', 'تقييمات التلاوة (JSON)', 'أرقام المعتذرين']),
        ('السجل', ['الوقت', 'رقم الجلوس', 'الاسم', 'السؤال', 'الدرس', 'النوع', 'النتيجة (0-1)', 'الوضع']),
        ('الحالة', ['رقم الجلوس', 'الاسم', 'آخر مزامنة', 'أسئلة شوهدت', 'أسئلة متقنة', 'نسبة الإتقان'] + [f'الدرس {i}' for i in range(1, len(lessons) + 1)] + ['أيام المذاكرة', 'أيام متتالية', 'بيانات التقدم']),
        ('الامتحانات التجريبية', ['الوقت', 'رقم الجلوس', 'الاسم', 'المعرف', 'الدرجة', 'q1', 'q2', 'q3', 'q4', 'الدقائق']),
        ('الامتحانات المؤقتة', ['المعرف', 'العنوان', 'الأسئلة', 'المدة (دقيقة)', 'متاح حتى', 'موعد الإغلاق (ms)', 'عرض التصحيح', 'مفعّل', 'أنشئ في', 'الفرقة', 'المادة', 'أنشأه']),
        ('نتائج الامتحانات', ['الامتحان', 'العنوان', 'رقم الجلوس', 'الاسم', 'بدأ', 'سلّم', 'الدرجة', 'من', 'النسبة', 'الدقائق', 'الحالة', 'تفاصيل الأسئلة', 'الإجابات', 'تجربة الأستاذ']),
        ('الرسائل', ['المعرف', 'الوقت', 'من', 'إلى', 'النوع', 'النص', 'رد على', 'قرأه الأستاذ', 'محذوف', 'الفرقة', 'المادة', 'المعلم', 'معرف العميل', 'مرفق']),
        ('الدرجات اليدوية', ['المعرف', 'التاريخ', 'الفرقة', 'المادة', 'المعلم', 'النوع', 'العنوان', 'الدرجة العظمى', 'الدرجات (JSON)', 'ملاحظة']),
        ('المرفقات', ['المعرف', 'الوقت', 'النوع', 'الفرقة', 'المادة', 'رقم الجلوس', 'المرجع', 'المعلم', 'معرف_درايف', 'التسمية', 'محذوف']),
        ('المتابعة', ['رقم الجلوس', 'الاسم', 'الحالة', 'مرات الدخول', 'آخر دخول', 'نسبة الحضور'])
    ]:
        ws = wb.create_sheet(sname)
        style_sheet(ws, shead)

    os.makedirs(os.path.dirname(OUT_XLSX), exist_ok=True)
    wb.save(OUT_XLSX)
    print(f'SUCCESS: Built {OUT_XLSX} + manifest.json ({len(lessons)} lessons, {len(all_items)} items).')


if __name__ == '__main__':
    main()
