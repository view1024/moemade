# 段階B：世話（小枝・火ばさみ・傾く間）の画面テスト。時計を止めて速く進める
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helpers import put_hands
from playwright.async_api import async_playwright
URL = 'file://' + ROOT + '/dist/moetsukiru.html'
TILT = [{'type': 'swipe', 'cuts': [[2,325,2],[4,326,2],[6,97,2]]}]   # 1-3・標準（器具なし）：47ゲーム秒ごろ傾き、2つ目はやがて外へ崩れる
TS, TD = '1-3', 1
WEAK = [{'type': 'swipe', 'cuts': [[22,314,2]]}]                                                      # 3-1：13ゲーム秒ごろ火が弱る
ok = ng = 0
def check(c, msg):
    global ok, ng
    if c: ok += 1; print('OK ', msg)
    else: ng += 1; print('NG ', msg)
async def care(pg): return json.loads(await pg.evaluate('JSON.stringify(__game.debugCare())'))
async def until(pg, fn, ms, step=250):
    t = 0
    while t < ms:
        v = await fn()
        if v: return v
        await pg.clock.run_for(step); t += step
    return None
async def page(b, w=390, q='?test=1'):
    ctx = await b.new_context(viewport={'width': w, 'height': 800}, device_scale_factor=1)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    await pg.clock.install(time=1_700_000_000_000)
    await pg.goto(URL + q); await pg.clock.pause_at(1_700_000_005_000); await pg.clock.run_for(800)
    return ctx, pg, errs
async def start(pg, sid, hands, depth):
    await put_hands(pg, sid, hands, depth, 10); await pg.clock.run_for(800)
    await pg.click('#fire'); await pg.clock.run_for(1500)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1) 修正⑯：始めは世話のボタンを隠し、速さだけ。ふいごはない
        ctx, pg, errs = await page(b, 360)
        await start(pg, TS, TILT, TD)
        c = await care(pg)
        check(not c['twigShown'] and not c['tongsShown'] and not c['fuigo'], '始めは小枝・火ばさみのボタンが出ておらず、ふいごもない')
        check(c['tongsDisabled'] and not c['tongsGlow'] and c['twigLeft'] == 2 and c['tongsLeft'] == 2, '始めは火ばさみが押せず、小枝2本・火ばさみ2回')
        # 2) 傾くと火ばさみが光り、初めてのときだけ一行の案内
        await pg.evaluate('__game.setSpeed(5)')
        async def tilted():
            c = await care(pg); return c if c['tilting'] else None
        c = await until(pg, tilted, 40000, 500)
        check(c and c['tongsGlow'] and c['tongsShown'] and not c['tongsDisabled'], '崩れる前に傾き、火ばさみのボタンが下から出て光る')
        await pg.clock.run_for(500)
        boxes = await pg.evaluate('["tongs","speedbtn"].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.left,r.right,r.top,r.width,r.height]})')
        row = abs(boxes[0][2] - boxes[1][2]) < 1 and boxes[0][1] <= boxes[1][0] + 0.5 and boxes[1][1] <= 360 and all(x[3] >= 48 and x[4] >= 48 for x in boxes)
        check(row, f'火ばさみと速さは1列で、48px以上、はみ出さない（幅360）{[[round(v) for v in x] for x in boxes]}')
        check(c and '火ばさみ' in c['hint'], f'初めて傾いたとき、一行の案内が出る（{c and c["hint"]}）')
        await pg.evaluate('__game.setSpeed(1)')
        # 3) 火ばさみ：つかんでから内側へ倒す。崩壊に数えず、燃え続ける
        await pg.click('#tongs'); await pg.clock.run_for(150)
        c = await care(pg)
        check(c['tongsAnim'] and c['tongsUsed'] == 0, '押してすぐは、火ばさみが伸びていく途中（まだ倒さない）')
        await pg.clock.run_for(1200)
        c = await care(pg)
        check(c['tongsUsed'] == 1 and c['tongsLeft'] == 1 and c['collapses'] == 0 and c['pile'] > 0, f'つかんだら内側へ倒れ、燃料は中心の熾火の山へ（崩壊{c["collapses"]}）')
        d = json.loads(await pg.evaluate('JSON.stringify(__game.debugBurn())'))
        check(not d['done'], 'その面は続いている（失敗にならない）')
        await pg.clock.run_for(600)
        c = await care(pg)
        check(not c['tongsShown'] or c['tilted'], '倒し終えて傾きがなければ、火ばさみのボタンは引っ込む')
        # 5) 火ばさみを使わずに放っておくと、傾いた壁は外へ崩れて失敗
        await pg.evaluate('__game.setSpeed(5)')
        async def done():
            d = json.loads(await pg.evaluate('JSON.stringify(__game.debugBurn())')); return d if d['done'] or d['collapses'] else None
        d = await until(pg, done, 90000, 500)
        check(d and d['collapses'] >= 1, '放っておいた傾きは外へ崩れる')
        r = await until(pg, lambda: pg.evaluate('document.getElementById("s-result").classList.contains("on")'), 90000, 500)
        txt = await pg.evaluate('document.getElementById("s-result").innerText')
        check(r and '世話' in txt and '小枝0・火ばさみ1' in txt and 'ふいご' not in txt, '結果画面に世話の回数が出る')
        check('火ばさみを使わずに、崩さずに達成する' in txt, '1-3の★2は「火ばさみを使わずに、崩さずに達成する」')
        check('（火ばさみを使わずに）' in txt, '★3の条件に「（火ばさみを使わずに）」')
        check(not errs, f'エラーなし {errs[:2]}')
        # 6) 同じ画面のまま2回目：一行の案内はもう出ない
        await pg.evaluate('history.back()'); await pg.clock.run_for(800)
        await start(pg, TS, TILT, TD)
        await pg.evaluate('__game.setSpeed(5)')
        c = await until(pg, tilted, 40000, 500)
        check(c and c['hint'] == '', '一行の案内は1回だけ')
        await ctx.close()
        # 7) 火が弱ると小枝が光る（3-1・湿った丸太に1本だけ）
        ctx, pg, errs = await page(b)
        await start(pg, '3-1', WEAK, 1)
        async def glow():
            c = await care(pg); return c if c['twigGlow'] else None
        c = await until(pg, glow, 30000, 250)
        check(c and c['weak'] >= 3 and c['twigShown'] and '小枝' in c['hint'], f'火が弱って3ゲーム秒たつと、小枝のボタンが出て光り案内が出る')
        await pg.click('#twigrun'); await pg.clock.run_for(200)
        c = await care(pg)
        check(not c['twigGlow'] and c['twigUsed'] == 1 and c['twigLeft'] == 1 and c['twigAnim'] and c['twigDisabled'], '足すと1本減り、動きの間は押せず光が止まる')
        await pg.clock.run_for(3500)
        c = await care(pg)
        check(not c['twigDisabled'], '3ゲーム秒たつと、また足せる')
        check(not errs, f'エラーなし {errs[:2]}')
        await ctx.close()
        await b.close()
    print('失敗', ng)
    sys.exit(1 if ng else 0)
asyncio.run(main())
