# 修正⑯：育った火は燃え尽きるまで（くすぶり）・内側へ崩れる・ふいごなし・世話のボタンは押しどきだけ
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
        # 1) 育った火は、面が終わっても消えずにくすぶり、放っておくと灰になるまで燃える。崩れは内側へ多く落ちる
        ctx, pg, errs = await page(b)
        await put_hands(pg, '1-2', CROSS, 1, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(1500)
        c = json.loads(await pg.evaluate('JSON.stringify(__game.debugCare())'))
        check(not c['fuigo'] and not c['twigShown'] and not c['tongsShown'], 'ふいごがなく、燃え始めは世話のボタンも出ていない')
        await pg.evaluate('__game.setSpeed(20)')
        async def waiting():
            e = await end(pg); return e if e and e['st'] == 'wait' else None
        e = await until(pg, waiting, 200000)
        check(e and e['smolder'] and e['ended'] == '' and e['live'], f'育った火は面が終わってもくすぶり続ける（{e and (e["smolder"], e["ended"])}）')
        rem0 = e['rem'] if e else 1
        best = None; t = 0; low = rem0
        while t < 400000:
            e = await end(pg)
            if not e: break
            low = min(low, e['rem'])
            if e['fallen']: best = e['fallen']
            if e['st'] == 'clean': break
            await pg.clock.run_for(500); t += 500
        check(low < 0.08, f'放っておくと灰になるまで燃える（面の終わり{rem0:.2f}→{low:.2f}）')
        # 修正⑰：はがれる炭（かけら）は多くが内側へ、大きな塊（くさび・細い柱）は多くが外へ開くように倒れる
        check(best and best['crumbIn'] > best['crumbOut'] and best['crumbIn'] + best['crumbOut'] >= 6, f'かけらは内側へ多く落ちる（内{best and best["crumbIn"]}・外{best and best["crumbOut"]}）')
        nb = best['bigIn'] + best['bigOut'] if best else 0
        check(best and (nb < 4 or best['bigOut'] > best['bigIn']), f'大きな塊は外へ多く倒れる（内{best and best["bigIn"]}・外{best and best["bigOut"]}）')
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        await b.close()
    print('失敗', ng)
    sys.exit(1 if ng else 0)
asyncio.run(main())
