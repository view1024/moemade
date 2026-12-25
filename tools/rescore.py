# 試算のCSVを、いまの★3の基準と型の有無で数え直す（計算は基準によらないので、燃やし直す必要はない）
# 使い方：python3 tools/rescore.py out/autosim_full /tmp/stages.json
import csv, sys, json
d, sj = sys.argv[1], sys.argv[2]
ST = {s['id']: s for s in json.load(open(sj))}
EXEMPT = {'1-1'}; MINV = {'3-3': 2, '1-2': 2}
best_keys = {}; ok_all = {1: True, 2: True, 4: True}
for sid, st in ST.items():
    rows = list(csv.DictReader(open(f'{d}/{sid}.csv')))
    for r in rows: r['key'] = ','.join([r['key']] + (r.get(None) or []))  # 鍵にはカンマが入るので、あふれた列をつなぎ直す
    if not st.get('templates'): rows = [r for r in rows if not r['src'].startswith('型')]
    n = len(rows); s3k = list(st['star3'].keys())[0]; th = st['star3'][s3k]
    low = s3k in ('boilWithin', 'smoke', 'leftover')
    def m(r): return float(r['metric']) if r['metric'] else None
    def s1(r): return r['cleared'] == 'true'
    def s2(r): return s1(r) and (st['star2'] == 'noFuigo' or int(r['collapses']) == 0)
    def s3(r): return s1(r) and m(r) is not None and (m(r) <= th if low else m(r) >= th)
    def score(r): return (s1(r) + s2(r) + s3(r)) * 1e6 + ((-m(r) if low else m(r)) if s1(r) else 0)
    rows.sort(key=score, reverse=True)
    r1 = sum(map(s1, rows)) / n; r3 = sum(map(s3, rows)) / n
    var = len({(r['cuts'], r['depth']) for r in rows[:10]})
    tpl3 = any(s3(r) for r in rows if r['src'].startswith('型'))
    c1 = sid in EXEMPT or (r1 >= 0.10 and 0.01 <= r3 <= 0.05)
    c2 = sid in EXEMPT or var >= MINV.get(sid, 3)
    c4 = sid.startswith('1-') or not tpl3
    ok_all[1] &= c1; ok_all[2] &= c2; ok_all[4] &= c4
    best_keys[rows[0]['key']] = best_keys.get(rows[0]['key'], 0) + 1
    print(f"{sid} n={n} ★1={r1*100:.0f}% ★3={r3*100:.1f}% 基準={th} 上位の種類={var} 型で★3={'あり' if tpl3 else 'なし'} 最良={rows[0]['src']}/{rows[0]['metric']} {'' if c1 and c2 and c4 else '←未達'}")
print('条件1', '合格' if ok_all[1] else '不合格', '条件2', '合格' if ok_all[2] else '不合格', '条件3', '合格' if max(best_keys.values()) <= 2 else '不合格', '条件4', '合格' if ok_all[4] else '不合格')
