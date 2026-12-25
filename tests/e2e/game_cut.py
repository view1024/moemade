# 段階1 切る画面の自動操作（実装計画「自動操作のテスト」）
# スワイプの再現（吸着・確定・赤い破線・節で止まる）、1-1の点線の案内、燃やして結果、切り直し、幅360・390・430px の撮影、指への反応時間
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, json, sys
from playwright.async_api import async_playwright
sys.path.insert(0, 'tests/e2e')
from helpers import swipe
URL = 'file://' + ROOT + '/dist/moetsukiru.html?test=1'
OUT = 'out/shots1'
fails = []
def check(cond, msg):
    print(('OK  ' if cond else 'NG  ') + msg)
    if not cond: fails.append(msg)

async def _old_swipe(pg, a_entry, b_snap, steps=12, hold_shot=None):
    a = await pg.evaluate(f'__game.debugPoint("entry",{a_entry})')
    c = await pg.evaluate(f'__game.debugPoint("snap",{b_snap})')
    await pg.mouse.move(a['x'], a['y']); await pg.mouse.down()
    for i in range(1, steps + 1):
        await pg.mouse.move(a['x'] + (c['x'] - a['x']) * i / steps, a['y'] + 48 * i / steps + (c['y'] - a['y']) * i / steps)
        await pg.wait_for_timeout(16)
    await pg.wait_for_timeout(60)
    if hold_shot: await pg.screenshot(path=hold_shot)
    await pg.mouse.up(); await pg.wait_for_timeout(350)

async def state(pg): return json.loads(await pg.evaluate('JSON.stringify(__game.debugState())'))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for W in (360, 390, 430):
            pg = await b.new_page(viewport={'width': W, 'height': 740 if W == 360 else 800}, device_scale_factor=2.75, has_touch=True)
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL); await pg.wait_for_timeout(200)
            await pg.screenshot(path=f'{OUT}/w{W}_select.png')
            # はみ出し：横スクロールが出ないこと
            sw = await pg.evaluate('document.documentElement.scrollWidth')
            check(sw <= W, f'{W}px 面の選択で横にはみ出さない（{sw}）')

            # ---- 1-1：型はなく、点線3本をなぞる（修正⑥）
            await pg.click('[data-id="1-1"]'); await pg.wait_for_timeout(500)
            await pg.screenshot(path=f'{OUT}/w{W}_11_guide.png')
            check(await pg.evaluate('!document.querySelector("#tpls, #rot")'), f'{W}px 型と「回す」のボタンがない')
            g = await pg.evaluate('__game.debugState().guideLines')
            check(g is True, f'{W}px 1-1 初回は点線の案内を出す（{g}）')
            await swipe(pg, 0, 0)
            s = await state(pg)
            used1 = s['used']
            check(len(s['hands']) == 1 and s['hands'][0]['type'] == 'swipe' and s['hands'][0]['cuts'][0][:2] == [0, 0] and used1 > 10, f'{W}px 1-1 点線をなぞると1本切れる（燃料 {used1:.1f}）')
            await pg.click('#undo'); await pg.wait_for_timeout(150)
            check(len((await state(pg))['hands']) == 0, f'{W}px 1手戻す')
            for k in (0, 8, 16): await swipe(pg, k, 0)
            s = await state(pg)
            check(len(s['hands']) == 3 and s['used'] <= 220, f'{W}px 1-1 点線3本をなぞって3本切れる（燃料 {s["used"]:.1f}/220）')
            await pg.screenshot(path=f'{OUT}/w{W}_11_three.png')
            sw = await pg.evaluate('document.documentElement.scrollWidth')
            check(sw <= W, f'{W}px 切る画面で横にはみ出さない（{sw}）')
            # 下の帯が画面に収まる
            fb = await pg.evaluate('document.getElementById("fire").getBoundingClientRect().bottom')
            vh = await pg.evaluate('innerHeight')
            check(fb <= vh, f'{W}px 「火をつける」が画面に収まる（{fb:.0f}/{vh}）')
            tb = await pg.evaluate('(() => { const a = document.getElementById("toolbtn").getBoundingClientRect(), b = document.getElementById("fire").getBoundingClientRect(); return a.right <= b.left + 1 && a.bottom <= innerHeight; })()')
            check(tb, f'{W}px 道具のボタンが「火をつける」の左に収まる')
            # 断面の図が深さとともに変わる（1-1 は深さを選べないので標準。段階Cで72%）
            cap = await pg.text_content('#side-cap')
            check('72%' in cap, f'{W}px 断面の図「{cap}」')
            # 火をつけて、20倍で結果まで
            await pg.click('#fire'); await pg.wait_for_timeout(300)
            await pg.wait_for_timeout(700); await pg.evaluate('__game.setSpeed(20)')
            for _ in range(80):
                r = await pg.evaluate('JSON.stringify(__game.debugBurn())')
                if json.loads(r)['result']: break
                await pg.wait_for_timeout(250)
            r = json.loads(await pg.evaluate('JSON.stringify(__game.debugBurn())'))
            await pg.wait_for_timeout(700)
            await pg.screenshot(path=f'{OUT}/w{W}_11_result.png')
            check(r['result'] is not None and r['result']['cleared'], f'{W}px 1-1 3本で燃やすと達成（{r["result"]}）')
            await pg.click('#r-fix'); await pg.wait_for_timeout(400)
            on = await pg.evaluate('document.getElementById("s-cut").classList.contains("on")')
            check(on and len((await state(pg))['hands']) == 3, f'{W}px 切り直すで切り込みを残したまま切る画面へ戻る')
            await pg.click('#cut-back'); await pg.wait_for_timeout(300)

            # ---- 1-2：スワイプ（吸着・確定）
            await pg.click('[data-id="1-2"]'); await pg.wait_for_timeout(500)
            await swipe(pg, 18, 0, hold_shot=f'{OUT}/w{W}_12_drag.png')
            s = await state(pg)
            check(len(s['hands']) == 1 and s['hands'][0]['cuts'][0][:2] == [18, 0], f'{W}px 1-2 左の入口から中心へ吸着して確定（{s["hands"][0]["cuts"] if s["hands"] else None}）')
            # 短すぎる切り込みは捨てる：入口のすぐ内側
            a = await pg.evaluate('__game.debugPoint("entry",6)')
            await pg.mouse.move(a['x'], a['y']); await pg.mouse.down(); await pg.mouse.move(a['x'] - 2, a['y'] + 48); await pg.mouse.up(); await pg.wait_for_timeout(200)
            s2 = await state(pg)
            check(len(s2['hands']) in (1, 2), f'{W}px 入口付近で離しても例外にならない')
            # 2本指で取り消し（指を置いたまま2本目）
            n0 = len((await state(pg))['hands'])
            await pg.evaluate('''() => { const el = document.getElementById('cut-area'); const p = __game.debugPoint('entry', 0);
              el.dispatchEvent(new PointerEvent('pointerdown', {pointerId: 11, clientX: p.x, clientY: p.y, bubbles: true}));
              el.dispatchEvent(new PointerEvent('pointermove', {pointerId: 11, clientX: p.x, clientY: p.y + 120, bubbles: true}));
              el.dispatchEvent(new PointerEvent('pointerdown', {pointerId: 12, clientX: p.x + 40, clientY: p.y + 40, bubbles: true}));
              el.dispatchEvent(new PointerEvent('pointerup', {pointerId: 11, clientX: p.x, clientY: p.y + 120, bubbles: true}));
              el.dispatchEvent(new PointerEvent('pointerup', {pointerId: 12, clientX: p.x + 40, clientY: p.y + 40, bubbles: true})); }''')
            await pg.wait_for_timeout(200)
            check(len((await state(pg))['hands']) == n0, f'{W}px 2本指で触れた切り込みは取り消す')
            await pg.click('#cut-back'); await pg.wait_for_timeout(300)

            # ---- 2-3：刃の長さ30（赤い破線、途中まで切る、両側から切る）
            await pg.click('[data-id="2-3"]'); await pg.wait_for_timeout(500)
            await swipe(pg, 0, 13 * 24 + 12, hold_shot=f'{OUT}/w{W}_23_red.png')  # 上の入口から下の外周まで（52マス）
            s = await state(pg)
            c0 = s['hands'][0]['cuts'][0] if s['hands'] else None
            check(c0 is not None and len(c0) == 4 and abs(s['applied'][0]['used'] - 30) < 1e-6, f'{W}px 2-3 刃の長さ30で途中まで切る（{c0}, {s["applied"][0]["used"] if s["applied"] else None}）')
            await swipe(pg, 12, 0)
            s = await state(pg)
            check(len(s['hands']) == 2, f'{W}px 2-3 反対側からも切れる')
            # 細刃
            await pg.click('#width button:nth-child(2)'); await pg.wait_for_timeout(100)
            await swipe(pg, 6, 0)
            s = await state(pg)
            check(s['hands'][-1]['cuts'][0][2] == 1, f'{W}px 2-3 細刃で切ると幅1')
            await pg.click('#depth button:nth-child(3)'); await pg.wait_for_timeout(100)
            await pg.screenshot(path=f'{OUT}/w{W}_23_after.png')
            await pg.click('#cut-back'); await pg.wait_for_timeout(300)

            # ---- 3-2：節で止まる（上の節は (28,15)、上の入口から中心へ）
            await pg.click('[data-id="3-2"]'); await pg.wait_for_timeout(500)
            await swipe(pg, 0, 0, hold_shot=f'{OUT}/w{W}_32_knot.png')
            s = await state(pg)
            check(bool(s['applied']) and s['applied'][0]['knot'] and s['applied'][0]['used'] < 12, f'{W}px 3-2 節で刃が止まる（{s["applied"]}）')
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=f'{OUT}/w{W}_32_after.png')

            # 指への反応（入力から描画まで）
            m = json.loads(await pg.evaluate('JSON.stringify(__game.metrics.samples)'))
            if m:
                m.sort(); p95 = m[int(len(m) * 0.95) - 1] if len(m) > 1 else m[0]
                check(p95 < 100, f'{W}px 指の入力から描画まで 95%点 {p95:.1f}ms（{len(m)}回）')
            check(not errs, f'{W}px コンソールの誤りなし {errs[:3]}')
            await pg.close()
        await b.close()
    print('失敗', len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
