# 試算のCSVから、★3が全体の約2.5%（1-1は約4.5%）になる基準を選ぶ
import csv, sys, json
d, sj = sys.argv[1], sys.argv[2]
ST = {s['id']: s for s in json.load(open(sj))}
out = {}
for sid, st in ST.items():
    rows = list(csv.DictReader(open(f'{d}/{sid}.csv')))
    n = len(rows); k = list(st['star3'].keys())[0]
    low = k in ('boilWithin', 'smoke', 'leftover')
    ms = sorted(float(r['metric']) for r in rows if r['cleared'] == 'true' and r['metric'])
    if not low: ms = ms[::-1]
    target = 0.045 if sid == '1-1' else 0.025
    idx = min(len(ms) - 1, max(0, int(round(target * n)) - 1))
    v = ms[idx]
    step = 0.5 if k in ('boilWithin', 'keep', 'band') else 0.01 if k == 'leftover' else 0.05
    import math
    th = math.floor(v / step + 1e-9) * step if not low else math.ceil(v / step - 1e-9) * step
    th = round(th, 2)
    r3 = sum(1 for x in ms if (x <= th if low else x >= th)) / n
    out[sid] = (k, th, r3, len(ms) / n)
    print(sid, k, '旧', st['star3'][k], '新', th, f'★3={r3*100:.1f}% ★1={len(ms)/n*100:.0f}%')
json.dump({s: [v[0], v[1]] for s, v in out.items()}, open('/tmp/newth.json', 'w'))
