# 燃え終わり〜結果・タイトルの通し（修正⑭・バグ直し）。時計を止めて速く進める
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helpers import put_hands, CROSS
from playwright.async_api import async_playwright
URL = 'file://' + ROOT + '/dist/moetsukiru.html'
ok = ng = 0
def check(c, msg):
    global ok, ng
    if c: ok += 1; print('OK ', msg)
    else: ng += 1; print('NG ', msg)
async def dbg(pg): return json.loads(await pg.evaluate('JSON.stringify(__game.debugEnding())') or 'null')
async def res(pg): return await pg.evaluate('document.getElementById("s-result").classList.contains("on")')
async def scr(pg): return await pg.evaluate('[...document.querySelectorAll(".screen.on")].map(e=>e.id).join(",")')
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
async def burn_to_end(pg, sid, hands, depth=1):
    await put_hands(pg, sid, hands, depth, 10); await pg.clock.run_for(800)
    await pg.click('#fire'); await pg.clock.run_for(1500)
    await pg.evaluate('__game.setSpeed(20)')
    e = await until(pg, lambda: dbg(pg), 180000)
    await pg.evaluate('__game.setSpeed(1)')
    return e
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1) 燃え終わりの演出中に戻る操作 → すぐ結果へ（結果を飛ばさない）
        ctx, pg, errs = await page(b)
        await burn_to_end(pg, '1-2', CROSS); await pg.clock.run_for(2500)
        await pg.evaluate('history.back()'); await pg.clock.run_for(1200)
        check(await res(pg), f'燃え終わりの演出中に戻る操作をすると、結果へ（{await scr(pg)}）')
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        # 2) × → 結果へ
        ctx, pg, errs = await page(b)
        await burn_to_end(pg, '1-2', CROSS); await pg.clock.run_for(2500)
        await pg.click('#quit'); await pg.clock.run_for(1200)
        check(await res(pg), '燃え終わりの演出中に × を押すと、結果へ')
        await ctx.close()
        # 3) 鍋が火のつく前に落ちる → 燃え終わりを飛ばして結果へ
        ctx, pg, errs = await page(b)
        # 段階B：鍋の下は傾いてから15ゲーム秒で崩れるので、火が移らない切り方（2-1・浅く1本）で確かめる
        hands = [{'type': 'swipe', 'cuts': [[13, 137, 1]]}]
        await put_hands(pg, '2-1', hands, 0, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(1500)
        await pg.evaluate('__game.setSpeed(5)')
        r = await until(pg, lambda: res(pg), 30000)
        check(r and await dbg(pg) is None, '火が育たないまま終わった回は、燃え終わりを見せずに結果へ')
        await ctx.close()
        # 4) 鍋は画面の外へ・6秒放っておくと最後まで燃やす → 灰 → 片付け → 結果
        ctx, pg, errs = await page(b)
        await burn_to_end(pg, '1-2', CROSS)
        e = await until(pg, lambda: (lambda: None)() or dbg(pg), 100)
        lifted = await until(pg, lambda: pg.evaluate('(__game.debugEnding()||{}).lift >= 1'), 5000)
        check(lifted, '沸かしたあとの鍋は、持ち上げて画面の外へ運ぶ')
        # 修正⑱：燃え続けている間は速さのボタンが出て、押して5×にできる（勝手に速くならない）
        shown = await until(pg, lambda: pg.evaluate("getComputedStyle(document.getElementById('speedbtn')).display !== 'none'"), 5000)
        await pg.click('#speedbtn'); await pg.clock.run_for(100); await pg.click('#speedbtn'); await pg.clock.run_for(100)
        lbl = (await pg.inner_text('#speed-lbl')).strip()
        check(shown and lbl == '5×', f'燃え終わりでも速さのボタンが出て、5×にできる（{lbl}）')
        seen = set(); t = 0
        while t < 300000:
            d = await dbg(pg)
            if d: seen.add(d['st'])
            if await res(pg): break
            await pg.clock.run_for(500); t += 500
        check({'wait', 'burnout', 'embers', 'clean'} <= seen and await res(pg), f'放っておくと最後まで燃え、灰を片付けてから結果へ（{sorted(seen)}）')
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        # 5) 火を育てる段：下のお知らせは出さず、くべた手応えの一言だけ
        ctx, pg, errs = await page(b, '?test=1&ignite=manual')
        await put_hands(pg, '1-2', CROSS, 1, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(1200)
        box = await pg.evaluate('(()=>{const r=document.getElementById("burn-area").getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()')
        for _ in range(6):
            g = json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))
            if g['phase'] != 'ignite': break
            await pg.mouse.click(box['x'], box['y']); await pg.clock.run_for(400)
        await pg.clock.run_for(1500)
        g = json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))
        check(g['phase'] == 'grow' and not g['hint'], f'火を育てる段は、下のお知らせを出さない（{g["phase"]}・{g["hint"]}）')
        # 修正⑮：くべどきに当たると、文字は出さず、炎が一瞬明るく大きくなる
        async def hitwin():
            return await pg.evaluate('(() => { const g = __game.debugIgnite(), b = document.getElementById("twigbtn"); if (g.phase === "grow" && !b.disabled && g.inWindow) { b.click(); return true; } return false; })()')
        await until(pg, hitwin, 6000, 50)
        async def fl():
            g = json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))
            return g if g['flash'] > 0 else None
        g = await until(pg, fl, 3000, 50) or json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))
        check(g['flash'] > 0 and g['word'] == '' and not g['hint'], f'くべどきに当たると炎が一瞬明るくなり、文字は出ない（flash {g["flash"]:.2f}・{g["word"]!r}）')
        check(await pg.evaluate('!document.getElementById("ig-assist")'), 'おまかせで育てるボタンはない')
        await ctx.close()
        # 6) タイトル：灰になるまで流れて、次の丸太に替わる
        ctx, pg, errs = await page(b, '')
        phases = []; t = 0
        while t < 420000:
            d = json.loads(await pg.evaluate('JSON.stringify(__game.debugTitle())') or 'null')
            if d and (not phases or phases[-1] != d['phase']): phases.append(d['phase'])
            if len(phases) >= 2 and phases[-1] == 'burn' and 'out' in phases: break
            stp = 200 if phases and phases[-1] in ('embers', 'out') else 1000
            await pg.clock.run_for(stp); t += stp
        check(['crumble', 'sink', 'embers', 'out'] == [x for x in phases if x in ('crumble', 'sink', 'embers', 'out')] and phases[-1] == 'burn', f'タイトルのトーチは崩れて灰になり、次の丸太に替わる（{phases}）')
        check(not errs, f'エラーなし {errs[:2]}'); await ctx.close()
        await b.close()
    print('失敗', ng)
    sys.exit(1 if ng else 0)
asyncio.run(main())
