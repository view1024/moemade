# 修正⑮：溝へ落ちる削りくず・水をかける間だけのバケツ・燃え終わりの札・宙に残る外周の縁
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, sys, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helpers import put_hands, CROSS
from playwright.async_api import async_playwright
URL = 'file://' + ROOT + '/dist/moetsukiru.html'
ok = ng = 0
def check(c, msg):
    global ok, ng
    if c: ok += 1; print('OK ', msg)
    else: ng += 1; print('NG ', msg)
async def until(pg, fn, ms, step=250):
    t = 0
    while t < ms:
        v = await fn()
        if v: return v
        await pg.clock.run_for(step); t += step
    return None
async def page(b, q='?test=1&ending=1'):
    ctx = await b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=1)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    await pg.clock.install(time=1_700_000_000_000)
    await pg.goto(URL + q); await pg.clock.pause_at(1_700_000_005_000); await pg.clock.run_for(800)
    return ctx, pg, errs
async def end(pg): return json.loads(await pg.evaluate('JSON.stringify(__game.debugEnding())') or 'null')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1) 切る画面：溝の上に削りくずが残らない（あとから切った溝の上の分も落ちる）
        ctx, pg, errs = await page(b, '?test=1')
        await pg.evaluate("__game.go('cut', { id: '1-3' }, true)"); await pg.clock.run_for(600)
        box = await pg.evaluate('(() => { const r = document.getElementById("cut-cv").getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height}; })()')
        cx, cy, R = box['x'] + box['w'] / 2, box['y'] + box['h'] / 2, box['w'] * 0.45
        for ang in [0, 90, 45, 135, 200]:
            a = math.radians(ang); x0, y0 = cx + math.cos(a) * R * 1.05, cy + math.sin(a) * R * 1.05
            await pg.mouse.move(x0, y0); await pg.mouse.down()
            for k in range(1, 21): await pg.mouse.move(x0 + (cx - x0) * k / 20, y0 + (cy - y0) * k / 20); await pg.clock.run_for(30)
            await pg.mouse.up(); await pg.clock.run_for(1200)
        d = json.loads(await pg.evaluate('JSON.stringify(__game.debugDust())'))
        for _ in range(6):   # 沈む途中のものがあれば、落ちきるのを待つ（負荷が高いと描画の回数が減って遅れる）
            if d['sinking'] == 0: break
            await pg.clock.run_for(500); d = json.loads(await pg.evaluate('JSON.stringify(__game.debugDust())'))
        check(d['dust'] > 20 and d['over'] == 0 and d['sinking'] == 0, f'溝の上に削りくずが残らない（木口に{d["dust"]}粒・溝の上{d["over"]}）')
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        # 2) 燃え終わり：水をかけるボタンの上に札は出ない。バケツは水をかける間だけ。かけたあとは小さく「タップで結果へ」だけ
        ctx, pg, errs = await page(b)
        await put_hands(pg, '1-2', CROSS, 1, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(1500)
        await pg.evaluate('__game.setSpeed(20)')
        async def waiting():
            e = await end(pg); return e if e and e['st'] == 'wait' and e['waterShown'] else None
        e = await until(pg, waiting, 200000)
        await pg.evaluate('__game.setSpeed(1)'); await pg.clock.run_for(600)
        e = await end(pg)
        check(e and e['waterShown'] and e['hintText'] == '', f'水をかけるボタンの上に札は出ない（{e and e["hintText"]!r}）')
        await pg.click('#waterbtn'); await pg.clock.run_for(500)
        e = await end(pg)
        check(e and e['st'] == 'water', '水をかけ始める（バケツは描かない）')
        check(e and e['tap'] == 'タップで結果へ', f'かけたあとは小さく「タップで結果へ」だけ（{e and e["tap"]!r}）')
        await pg.clock.run_for(4000)
        e = await end(pg)
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        # 3) 最後まで燃やして片付けると、宙に浮いた外周の縁は残らない
        ctx, pg, errs = await page(b)
        await put_hands(pg, '1-2', CROSS, 1, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(1500)
        await pg.evaluate('__game.setSpeed(20)')
        e = await until(pg, waiting, 200000)
        await pg.evaluate('__game.setSpeed(5)')   # 修正⑱：燃え尽きるまでも選んだ速さのまま。5×で見届ける
        seen_tap = False; rim = None; t = 0
        while t < 300000:
            e = await end(pg)
            if not e: break
            if e['st'] in ('burnout', 'embers', 'clean') and e['tap'] == 'タップで結果へ' and e['hintText'] == 'タップで結果へ': seen_tap = True
            if e['st'] == 'clean': rim = e['rimLeft']
            await pg.clock.run_for(500); t += 500
        check(seen_tap, '最後まで燃やす間も説明は出さず、小さく「タップで結果へ」だけ')
        check(rim == 0, f'片付けたあと、宙に残る外周の縁はない（残り{rim}マス）')
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        await b.close()
    print('失敗', ng)
    sys.exit(1 if ng else 0)
asyncio.run(main())
