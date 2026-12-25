# 段階C：調理器具（スキレット・ダッチオーブン）・お題を満たしたら下ろす・初めての一行・標準の深さ
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from helpers import put_hands
from playwright.async_api import async_playwright
URL = 'file://' + ROOT + '/dist/moetsukiru.html'
STURDY = [{'type': 'swipe', 'cuts': [[0, 0, 2], [12, 0, 2]]}]
ok = ng = 0
def check(c, msg):
    global ok, ng
    if c: ok += 1; print('OK ', msg)
    else: ng += 1; print('NG ', msg)
async def cookd(pg): return json.loads(await pg.evaluate('JSON.stringify(__game.debugCook())'))
async def until(pg, fn, ms, step=250):
    t = 0
    while t < ms:
        v = await fn()
        if v: return v
        await pg.clock.run_for(step); t += step
    return None
async def page(b):
    ctx = await b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=1)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    await pg.clock.install(time=1_700_000_000_000)
    await pg.goto(URL + '?test=1'); await pg.clock.pause_at(1_700_000_005_000); await pg.clock.run_for(800)
    return ctx, pg, errs
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx, pg, errs = await page(b)
        # 1) 焼く面：お題にスキレット、初めての一行（1回だけ）、標準の深さは72%
        await pg.evaluate("__game.go('cut', { id: '2-2' }, true)"); await pg.clock.run_for(600)
        goal = await pg.evaluate('document.getElementById("cut-goal").innerText')
        hint = await pg.evaluate('(() => { const e = document.getElementById("cookhint"); return e.hidden ? "" : e.textContent; })()')
        cap = await pg.evaluate('document.getElementById("side-cap").textContent')
        check('スキレット' in goal, f'焼く面のお題にスキレット（{goal[:24]}）')
        check('スキレット' in hint, '器具が初めて出る面で一行の案内')
        check('72%' in cap and '28%' in cap, f'標準の深さは溝72%・台座28%（{cap}）')
        await pg.evaluate("__game.go('cut', { id: '1-1' }, true)"); await pg.clock.run_for(400)
        await pg.evaluate("__game.go('cut', { id: '2-2' }, true)"); await pg.clock.run_for(600)
        hint = await pg.evaluate('(() => { const e = document.getElementById("cookhint"); return e.hidden ? "" : e.textContent; })()')
        check(hint == '', '一行の案内は1回だけ')
        # 2) 燃やす画面：スキレット（半径21。修正⑱で実物の比率に）が載る
        await put_hands(pg, '2-2', STURDY, 1, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(2500)
        c = await cookd(pg)
        check(c['cook'] == 'skillet' and c['viewCook'] == 'skillet' and c['potRad'] == 21 and c['potOn'], f'焼く面はスキレット（半径{c["potRad"]}）')
        check(not errs, f'エラーなし {errs[:2]}')
        await ctx.close()
        # 3) 崩さずに：ダッチオーブン。お題を満たしたら下ろして運び去り、そのあとも火は燃え続ける
        ctx, pg, errs = await page(b)
        await pg.evaluate("__game.go('cut', { id: '1-4' }, true)"); await pg.clock.run_for(600)
        goal = await pg.evaluate('document.getElementById("cut-goal").innerText')
        check('ダッチオーブン' in goal and '60分' in goal, f'崩さずにの面はダッチオーブン・60分（{goal[:30]}）')
        await put_hands(pg, '1-4', STURDY, 0, 10); await pg.clock.run_for(800)
        await pg.click('#fire'); await pg.clock.run_for(2500)
        c = await cookd(pg)
        check(c['cook'] == 'dutch' and c['potRad'] == 20, f'ダッチオーブン（半径{c["potRad"]}）が載る')
        await pg.evaluate('__game.setSpeed(5)')
        async def sig():
            c = await cookd(pg); return c if c['sig'] > 0.5 else None
        c = await until(pg, sig, 40000, 500)
        check(c is not None, '火力が下限以上になると、ダッチオーブンの合図（湯気・ふた）')
        async def lifted():
            c = await cookd(pg); return c if c['lifted'] else None
        c = await until(pg, lifted, 120000, 250)
        check(c and not c['potOn'] and 'ダッチオーブンを下ろした' in c['badge'], f'お題を満たしたら下ろす（{c and c["badge"]}）')
        await pg.evaluate('__game.setSpeed(1)'); await pg.clock.run_for(1600)
        c = await cookd(pg)
        d = json.loads(await pg.evaluate('JSON.stringify(__game.debugBurn())'))
        check(c['lift'] >= 1 and not d['done'], '持ち上げて画面の外へ運び、火は燃え続ける')
        check(not errs, f'エラーなし {errs[:2]}')
        await ctx.close()
        await b.close()
    print('失敗', ng)
    sys.exit(1 if ng else 0)
asyncio.run(main())
