import csv, glob, sys, os, statistics as stt
d = sys.argv[1]
for f in sorted(glob.glob(os.path.join(d, '*.csv'))):
    sid = os.path.basename(f)[:-4]
    rows = list(csv.DictReader(open(f)))
    cl = [r for r in rows if r['cleared'] == 'true']
    def m(r): return float(r['metric']) if r['metric'] not in ('', 'inf', 'Infinity') else None
    tpl = [r for r in cl if r['src'].startswith('型')]
    non = [r for r in cl if not r['src'].startswith('型')]
    ms = sorted([m(r) for r in cl if m(r) is not None])
    better_low = sid in ('1-1','1-2','2-1','3-1','2-4','1-4','3-3')
    def best(lst):
        v=[m(r) for r in lst if m(r) is not None]
        if not v: return None
        return min(v) if better_low else max(v)
    q = lambda p: ms[int(p*(len(ms)-1))] if ms else None
    print(f"{sid}: n={len(rows)} cleared={len(cl)} bestTpl={best(tpl)} bestNon={best(non)} quantiles(0,10,50,90,100)={[round(q(p),2) if q(p) is not None else None for p in (0,.1,.5,.9,1)]}")
    top = rows[:8]
    print('   top:', ' | '.join(f"{r['src']} {r['class']} n{r['cuts']} d{r['depth']} w{r['width']} m{r['metric']}" for r in top))
