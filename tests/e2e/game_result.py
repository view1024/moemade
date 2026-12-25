# 段階3 結果画面・12面の自動操作（実装計画 段階3「自動操作のテスト」）
# 失敗の理由ごとに理由とヒントが出るか、巻き戻し、カルテ、自己ベスト、前回の線、この切り方を直す、次の面へ、12面の一覧、風の目印、幅360・390・430px
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, json, sys
from playwright.async_api import async_playwright
sys.path.insert(0, 'tests/e2e')
from helpers import put_hands, CROSS, STAR
URL = 'file://' + ROOT + '/dist/moetsukiru.html?test=1'
OUT = 'out/shots3'
CASES = json.load(open('tests/e2e/reason_cases.json'))
fails = []
def check(cond, msg):
    print(('OK  ' if cond else 'NG  ') + msg)
    if not cond: fails.append(msg)

async def screen(pg): return await pg.evaluate('document.querySelector(".screen.on").id')
async def res(pg): return json.loads(await pg.evaluate('JSON.stringify(__game.debugResult())'))
async def wait_result(pg, timeout=60):
    for _ in range(timeout * 10):
        if await screen(pg) == 's-result': await pg.wait_for_timeout(250); return True
        await pg.wait_for_timeout(100)
    return False
async def fire(pg, fast=20):
    await pg.click('#fire'); await pg.wait_for_timeout(250)
    if await pg.evaluate('document.getElementById("modal").classList.contains("on")'): await pg.click('#modal-yes')
    await pg.wait_for_timeout(700)
    await pg.evaluate(f'__game.setSpeed({fast})')
async def open_with(pg, sid, depth, cuts):
    await pg.evaluate(f"__game.setState('{sid}', {{ depth: {depth}, hands: [{{ type: 'swipe', cuts: {json.dumps(cuts)} }}] }})")
    await pg.evaluate(f"__game.go('cut', {{ id: '{sid}' }})"); await pg.wait_for_timeout(300)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for W in (360, 390, 430):
            ctx = await b.new_context(viewport={'width': W, 'height': 740 if W == 360 else 800}, device_scale_factor=2.75, has_touch=True)
            pg = await ctx.new_page()
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL); await pg.wait_for_timeout(400)
            # 12面の一覧（章ごと）
            n = await pg.evaluate('document.querySelectorAll(".card").length')
            h = await pg.evaluate('[...document.querySelectorAll(".chap h3")].map(e => e.firstChild.textContent)')
            check(n == 12 and len(h) == 3, f'{W}px 一覧に12面と3つの章見出し（{n}面、{h}）')
            # 達成：1-1 十字（指でなぞった4本）
            await put_hands(pg, '1-1', CROSS, None, 300)
            await fire(pg)
            check(await wait_result(pg), f'{W}px 1-1 燃え終わると結果画面に移る')
            r = await res(pg)
            check(r['verdict'] == '達成' and r['best'], f'{W}px 1-1 達成と自己ベストの「更新」（{r}）')
            check(r['snaps'] > 10, f'{W}px 巻き戻しの記録がある（{r["snaps"]}秒）')
            check(await pg.evaluate('document.getElementById("r-reason").hidden'), f'{W}px 達成のときは理由の札を出さない')
            ov = await pg.evaluate('document.getElementById("s-result").scrollWidth <= document.getElementById("s-result").clientWidth + 1')
            check(ov, f'{W}px 結果画面が横にはみ出さない')
            # 巻き戻し：つまみを最初へ
            await pg.evaluate('const s = document.getElementById("r-slider"); s.value = "1"; s.dispatchEvent(new Event("input"))')
            t = await pg.text_content('#r-time')
            check(t == '0:01', f'{W}px つまみで時刻が変わる（{t}）')
            # カルテの印を押すと、その時刻へ飛ぶ（達成の★）
            await pg.evaluate("document.getElementById(\"r-chart\").scrollIntoView({block: \"center\"})"); await pg.wait_for_timeout(200)
            box = await pg.evaluate('(() => { const r = document.getElementById("r-chart").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()')
            # 印の位置は今回の終わり近く。左端から右へ順に押してみて、時刻がつまみに入るかを見る
            await pg.mouse.click(box['x'] + box['w'] * 0.5, box['y'] + 30)
            v = int(await pg.evaluate('document.getElementById("r-slider").value'))
            check(v > 1, f'{W}px カルテを押すと、つまみがその時刻へ動く（{v}）')
            await pg.screenshot(path=f'{OUT}/w{W}_res_clear.png')
            # この切り方を直す → 切る画面（切り込みは残る）、前回の形を薄く
            await pg.click('#r-fix'); await pg.wait_for_timeout(400)
            st = json.loads(await pg.evaluate('JSON.stringify(__game.debugState())'))
            check(await screen(pg) == 's-cut' and len(st['hands']) == 4 and st['ghost'], f'{W}px 「この切り方を直す」で切り込みを残したまま切る画面へ')
            await pg.click('#undo'); await pg.wait_for_timeout(200)
            note2 = await pg.evaluate('!document.getElementById("ghostnote").hidden')
            check(note2, f'{W}px 前回と違う形にすると、前回の切り込みを点線で出す')
            await put_hands(pg, '1-1', STAR, None, 300)
            await fire(pg)
            await wait_result(pg)
            prev = await pg.evaluate('getComputedStyle(document.getElementById("r-legend-prev")).display != "none"')
            check(prev, f'{W}px 2回目は前回の線を出す')
            # 次の面へ
            await pg.click('#r-next'); await pg.wait_for_timeout(600)
            name = await pg.text_content('#cut-name')
            check(await screen(pg) == 's-cut' and '1-2' in name, f'{W}px 「次の面へ」で次の面の切る画面へ（{name}）')
            await pg.go_back(); await pg.wait_for_timeout(400)
            stars = await pg.text_content('.card[data-id="1-1"] .c-st')
            check(await screen(pg) == 's-select' and stars.count('★') >= 1, f'{W}px 戻ると一覧で、星が付いている（{stars}）')
            # 失敗の理由ごと（幅390のときだけ全件。ほかの幅は2件）
            items = list(CASES.items()) if W == 390 else list(CASES.items())[2:4]
            for reason, c in items:
                await open_with(pg, c['stage'], c['depth'], c['cuts'])
                await fire(pg, 40)
                ok = await wait_result(pg, 90)
                r = await res(pg)
                check(ok and r['verdict'] == '失敗' and r['reason'] == c['reasonName'] and r['hint'] == c['hint'], f'{W}px {c["stage"]} 理由「{reason}」とヒントが出る（{r["reason"]} / {r["hint"][:18]}…）')
                if reason in ('崩壊', '鍋が落ちた', '酸欠', '煙が多すぎる'):
                    check(r['mark'] is not None, f'{W}px {reason}のとき断面に場所の印（{r["mark"]}）')
                if W == 390: await pg.screenshot(path=f'{OUT}/w{W}_fail_{c["stage"]}_{reason}.png')
                nx = await pg.evaluate('document.getElementById("r-next").hidden')
                check(nx, f'{W}px 失敗のときは「次の面へ」を出さない')
                await pg.click('#res-back'); await pg.wait_for_timeout(400)
                check(await screen(pg) == 's-select', f'{W}px 左上の矢印で一覧へ')
            # 12面すべて切る画面が開く。風の目印は 3-4 だけ
            bad = []
            for sid in ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4', '3-1', '3-2', '3-3', '3-4']:
                await pg.click(f'[data-id="{sid}"]'); await pg.wait_for_timeout(250)
                wind = await pg.evaluate('!document.getElementById("cut-wind").hidden')
                if await screen(pg) != 's-cut' or wind != (sid == '3-4'): bad.append(sid)
                await pg.click('#cut-back'); await pg.wait_for_timeout(250)
            check(not bad, f'{W}px 12面の切る画面が開き、風の目印は3-4だけ {bad}')
            check(not errs, f'{W}px コンソールの誤りなし {errs[:3]}')
            await ctx.close()
        await b.close()
    print('失敗', len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
