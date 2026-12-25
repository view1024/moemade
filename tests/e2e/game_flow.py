# 段階4 通しの確認（実装計画 段階4の作業7）
# タイトル → はじめる（初回は1-1へ直接）→ 12面を順にクリア（錠が開くこと）→ 日替わりが開いて遊べる
# 保存：開き直しても星・切り方・設定が残る／壊れた記録は退避して初期状態／保存できない端末では注記／記録を消す
# 設定：開く・戻る操作で閉じる・遊び方4枚・省電力・音量／画像を保存（1080×1350 の PNG をダウンロード）
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, json, sys, base64, io
from playwright.async_api import async_playwright
from PIL import Image
sys.path.insert(0, 'tests/e2e')
from helpers import swipe, put_hands, CROSS
URL = 'file://' + ROOT + '/dist/moetsukiru.html'
OUT = 'out/shots4'
CASES = json.load(open('tests/e2e/clear_cases.json'))
IDS = ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4', '3-1', '3-2', '3-3', '3-4']
fails = []
TOASTS = []
TUT = []
def check(cond, msg):
    print(('OK  ' if cond else 'NG  ') + msg, flush=True)
    if not cond: fails.append(msg)
async def screen(pg): return await pg.evaluate('document.querySelector(".screen.on").id')
ENDINGS = []   # 燃え終わりの演出（修正⑨）：見たもの
async def wait_screen(pg, sid, sec=90):
    for _ in range(sec * 10):
        if await screen(pg) == sid: return True
        # 燃え終わり：熾火になったら「水をかける」
        e = await pg.evaluate('JSON.stringify(__game.debugEnding ? __game.debugEnding() : null)')
        if e != 'null':
            e = json.loads(e)
            if e['st'] == 'wait' and await pg.evaluate('!document.getElementById("waterbtn").hidden'):
                ENDINGS.append('wait'); await pg.evaluate('document.getElementById("waterbtn").click()')
            elif e['st'] == 'water' and (not ENDINGS or ENDINGS[-1] != 'water'): ENDINGS.append('water')
        await pg.wait_for_timeout(100)
    return False
IGN = []  # 点火の記録（道具、かかったタップ数）
async def fire(pg, fast=40, good=False):
    await pg.click('#fire'); await pg.wait_for_timeout(250)
    if await pg.evaluate('document.getElementById("modal").classList.contains("on")'): await pg.click('#modal-yes')
    await pg.wait_for_timeout(700)
    # 修正⑥：本番は道具で火を入れるまで時間が進まない。燃やす場所の真ん中をタップして火を入れる
    box = await pg.evaluate('(() => { const r = document.getElementById("burn-area").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()')
    t0 = (await pg.evaluate('JSON.stringify(__game.debugBurn())'))
    # 修正⑦：火口に火がついたら小枝を3本くべる。good=True のときはくべどき（輪に届いた瞬間）だけくべる
    taps = 0; starter = None
    for _ in range(400 if good else 40):
        g = json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))
        if g['phase'] not in ('ignite', 'grow'): break
        if g['phase'] == 'grow' and starter is None: starter = await pg.evaluate('!!document.getElementById("ig-starter")')   # 着火剤のボタンはもう無い
        if g['phase'] == 'grow':
            # 修正⑧：小枝は下の「小枝をくべる」ボタンで。good=True ならボタンが光っている（くべどき）ときだけ
            en = await pg.evaluate('(() => { const b = document.getElementById("twigbtn"); return !b.hidden && !b.disabled; })()')
            if good:
                # くべどきかどうかの確認と押す操作を、ページの中で同じ瞬間に行う（重い計算機で確認から押すまでに窓が閉じないように）
                hit = await pg.evaluate('(() => { const g = __game.debugIgnite(), b = document.getElementById("twigbtn"); if (g.phase === "grow" && !b.hidden && !b.disabled && g.inWindow) { b.click(); return true; } return false; })()')
                if hit: taps += 1; await pg.wait_for_timeout(200)
                else: await pg.wait_for_timeout(30)
            elif en: await pg.click('#twigbtn'); taps += 1; await pg.wait_for_timeout(450)
            else: await pg.wait_for_timeout(50)
            continue
        await pg.mouse.click(box['x'], box['y']); taps += 1; await pg.wait_for_timeout(450)
    await pg.wait_for_timeout(500)
    g = json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))
    IGN.append((g['tool'], taps, g['phase'], json.loads(t0)['t'], g['fed'], g['kindling'], starter))
    # 1-1 のチュートリアル：火が移ったら時間を止めて説明する。「わかった」で進む（鍋を下ろし終えるのを待つ）
    for _ in range(40):
        if json.loads(await pg.evaluate('JSON.stringify(__game.debugIgnite())'))['phase'] == 'run': break
        await pg.wait_for_timeout(100)
    tu = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
    if tu['step'] == 'run':
        ta = await pg.evaluate('__game.debugBurn().t'); await pg.wait_for_timeout(700); tb = await pg.evaluate('__game.debugBurn().t')
        TUT.append(('run', ta == tb))
        await pg.click('#tut-ok'); await pg.wait_for_timeout(200)
    await pg.evaluate(f'__game.setSpeed({fast})')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, has_touch=True, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1200)
        # タイトル
        check(await screen(pg) == 's-title', 'はじめはタイトル')
        t = json.loads(await pg.evaluate('JSON.stringify(__game.debugTitle())'))
        check(t['running'] and t['power'] > 5, f'タイトルで丸太が実際に燃えている（火力 {t["power"]:.0f}）')
        check(await pg.evaluate('document.getElementById("t-note").hidden'), '保存できる端末では注記を出さない')
        # 設定：開く → 遊び方4枚 → 戻る操作で閉じる
        await pg.click('#t-settings'); await pg.wait_for_timeout(250)
        check(json.loads(await pg.evaluate('JSON.stringify(__game.debugSettings())'))['open'], '歯車で設定が開く')
        await pg.click('#set-help'); await pg.wait_for_timeout(150)
        pages = []
        for _ in range(4):
            pages.append(await pg.text_content('#help-pg')); await pg.click('#help-next'); await pg.wait_for_timeout(80)
        check(pages == ['1 / 4', '2 / 4', '3 / 4', '4 / 4'], f'遊び方は4枚 {pages}')
        await pg.go_back(); await pg.wait_for_timeout(250)
        st = json.loads(await pg.evaluate('JSON.stringify(__game.debugSettings())'))
        check(not st['open'] and await screen(pg) == 's-title', '戻る操作で設定が閉じ、タイトルのまま')
        # はじめる：記録がないので1-1の切る画面へ。戻ると面の選択
        await pg.click('#t-start'); await pg.wait_for_timeout(500)
        name = await pg.text_content('#cut-name')
        check(await screen(pg) == 's-cut' and '1-1' in name, f'初めての人は「はじめる」で1-1へ直接（{name}）')
        await pg.go_back(); await pg.wait_for_timeout(400)
        check(await screen(pg) == 's-select', '1-1から戻ると面の選択')
        locked = await pg.evaluate('[...document.querySelectorAll(".card:disabled")].map(e => e.dataset.id)')
        check(locked == IDS[1:], f'はじめは1-1だけ開いている（錠 {len(locked)}面）')
        check(await pg.evaluate('document.getElementById("daily-card").disabled'), '日替わりははじめ錠')
        await pg.screenshot(path=f'{OUT}/flow_select0.png')
        # 12面を順にクリア
        for i, sid in enumerate(IDS):
            await pg.click(f'.card[data-id="{sid}"]'); await pg.wait_for_timeout(300)
            if sid == '1-1':
                g = await pg.evaluate('__game.debugState().guideLines')
                check(g is True, '1-1 初回は点線3本の案内')
                tu = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
                check(tu['step'] == 'cut' and tu['n'] == 1, f'チュートリアル 1/6：点線をなぞる（{tu["text"]}）')
                for k in (0, 8, 16): await swipe(pg, k, 0)
                n = len(json.loads(await pg.evaluate('JSON.stringify(__game.debugState())'))['hands'])
                check(n == 3, f'1-1 点線をなぞって3本（{n}）')
                tu = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
                check(tu['step'] == 'fire', f'チュートリアル 2/6：「火をつける」を押す（{tu["text"]}）')
            else:
                c = CASES[sid]
                await pg.evaluate(f"__game.setState('{sid}', {{ depth: {c['depth']}, width: {c['width']}, hands: [{{ type: 'swipe', cuts: {json.dumps(c['cuts'])} }}] }})")
                await pg.evaluate(f"__game.go('cut', {{ id: '{sid}' }}, true)"); await pg.wait_for_timeout(250)
            await fire(pg, good=(sid == '1-2'))
            if sid == '1-1':
                tool, taps, ph, t0, fed, kd, _st = IGN[-1]
                check(tool == 'flint' and ph in ('pot', 'run') and fed == 3 and t0 == 0, f'1-1 火打ち石で火口に火をつけ、小枝3本で火が移るまで時間が止まっている（{tool}・{taps}回・{ph}・小枝{fed}・t={t0}）')
            if sid == '1-2':
                tool, taps, ph, t0, fed, kd, _st = IGN[-1]
                check(kd == 'good', f'1-2 くべどきに3本くべると「上手」（{kd}）')
            ok = await wait_screen(pg, 's-result')
            v = await pg.text_content('#r-verdict')
            check(ok and v == '達成', f'{sid} をクリア（{v}）')
            if sid == '1-1':
                check(TUT and TUT[0] == ('run', True), f'チュートリアル 5/6：火が移ると時間を止めて速さと世話を説明（{TUT}）')
                await pg.wait_for_timeout(400)
                tu = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
                check(tu['step'] == 'result' and tu['ok'], f'チュートリアル 6/6：結果の見方')
                await pg.click('#tut-ok'); await pg.wait_for_timeout(200)
                tu = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
                check(tu['state'] == 'done' and await pg.evaluate('document.getElementById("tut").hidden'), 'チュートリアルを終えると覚えて、案内を閉じる')
            if sid == '1-2':
                rows = await pg.evaluate('[...document.querySelectorAll("#r-metrics tr")].map(e => e.textContent)')
                check(any('種火' in r and '上手' in r for r in rows), f'結果に「種火 上手に育てた」')
            # 道具が使えるようになった知らせ（★5でマッチ、★14でライター、★26でバーナー）
            await pg.wait_for_timeout(800)
            tst = await pg.evaluate('document.getElementById("gtoast").classList.contains("on") ? document.getElementById("gtoast").textContent : ""')
            sto = json.loads(await pg.evaluate('JSON.stringify(__game.store())'))
            if '使えるようになりました' in tst: TOASTS.append((sid, tst, sto['tool']))
            if sid == '2-3':
                # 画像を保存：共有に対応しない環境ではダウンロード
                async with pg.expect_download() as dl:
                    await pg.click('#r-image')
                d = await dl.value
                path = f'{OUT}/flow_share_{sid}.png'; await d.save_as(path)
                im = Image.open(path)
                check(im.size == (1080, 1350) and d.suggested_filename == 'moetsukiru_2-3.png', f'画像を保存で1080×1350のPNG（{im.size}、{d.suggested_filename}）')
            await pg.click('#res-back'); await pg.wait_for_timeout(350)
            if i + 1 < len(IDS):
                dis = await pg.evaluate(f'document.querySelector(\'.card[data-id="{IDS[i + 1]}"]\').disabled')
                check(not dis, f'{sid} の★1で {IDS[i + 1]} が開く')
        total = await pg.text_content('#sel-total')
        # 1-1 は案内どおりの3本で★2（★3は工夫がいる）、ほかの面は★3の切り方で解くので合計35
        check(total.startswith('★ 35') or total.startswith('★ 36'), f'星の合計（{total.strip()}）')
        names = [n for t in TOASTS for n in t[1][:t[1].index('が使える')].split('・')]
        check(IGN[0][4] == 3 and IGN[4][4] == 4 and IGN[8][4] == 5, f'要る小枝はスギ3本・ナラ4本・湿ったスギ5本（{[x[4] for x in IGN[:12]]}）')
        check('wait' in ENDINGS and 'water' in ENDINGS, f'燃え終わりに熾火→「水をかける」→結果の流れを通る（{ENDINGS[:6]}）')
        check(names == ['マッチ', 'メタルマッチ', 'ライター', 'バーナー'] and TOASTS[-1][2] == 'burner', f'星で道具が使えるようになり、知らせて新しい道具に切り替える（{[(t[0], t[1][:12], t[2]) for t in TOASTS]}）')
        check(all(x[6] is False for x in IGN), f'着火剤はなくした（燃やす画面に出ない：{[x[6] for x in IGN]}）')
        later = [x for x in IGN[1:] if x[2] in ('ignite', 'grow')]
        check(not later, f'どの道具でもタップだけで火が入る（{sorted(set((x[0], x[1]) for x in IGN))}）')
        # 日替わり：開いて、丸太を選び終わるのを待つ
        for _ in range(200):
            if await pg.evaluate('!document.getElementById("daily-card").disabled'): break
            await pg.wait_for_timeout(100)
        dly = json.loads(await pg.evaluate('JSON.stringify(__game.daily())'))
        check(dly['state'] == 'ready', f'12面の★1で日替わりが開き、丸太が選ばれる（{dly}）')
        await pg.screenshot(path=f'{OUT}/flow_select_all.png')
        await pg.click('#daily-card'); await pg.wait_for_timeout(400)
        dn = await pg.text_content('#cut-name')
        check('日替わり' in dn, f'日替わりの切る画面（{dn.strip()}）')
        for k in (0, 6, 12, 18): await swipe(pg, k, 0)
        await fire(pg)
        ok = await wait_screen(pg, 's-result', 120)
        r = json.loads(await pg.evaluate('JSON.stringify(__game.debugResult())'))
        hid = await pg.evaluate('document.getElementById("r-stars").hidden && document.getElementById("r-starlist").hidden && document.getElementById("r-next").hidden')
        check(ok and hid, f'日替わりの結果は★と「次の面へ」を出さない（{r["verdict"]}）')
        await pg.screenshot(path=f'{OUT}/flow_daily_result.png')
        await pg.click('#res-back'); await pg.wait_for_timeout(350)
        db = await pg.text_content('#daily-card .d-b')
        st = json.loads(await pg.evaluate('JSON.stringify(__game.store())'))
        if r['verdict'] == '達成':
            check('今日の自己ベスト' in db and st['daily']['best']['values'], f'日替わりの自己ベストを記録（{db.strip()}）')
        else:
            check('まだ' in db or '今日の' in db, f'日替わりに失敗したときは自己ベストなし（{db.strip()}）')
        # 設定を変える：音量40・省電力
        await pg.click('#sel-settings'); await pg.wait_for_timeout(200)
        await pg.evaluate('const s = document.getElementById("set-vol"); s.value = "40"; s.dispatchEvent(new Event("input")); s.dispatchEvent(new Event("change"))')
        await pg.click('#set-eco'); await pg.wait_for_timeout(100)
        await pg.click('#set-close'); await pg.wait_for_timeout(250)
        check(await screen(pg) == 's-select', '閉じるボタンで設定を閉じても面の選択のまま')
        # 1-3 は切りかけのまま離れる（保存されるか）
        await pg.click('.card[data-id="1-3"]'); await pg.wait_for_timeout(300)
        hands_before = len(json.loads(await pg.evaluate('JSON.stringify(__game.debugState())'))['hands'])
        await pg.go_back(); await pg.wait_for_timeout(300)
        # 開き直す
        await pg.reload(); await pg.wait_for_timeout(1000)
        await pg.click('#t-start'); await pg.wait_for_timeout(500)
        check(await screen(pg) == 's-select', '記録がある人は「はじめる」で面の選択へ')
        total = await pg.text_content('#sel-total')
        check(total.startswith('★ 35') or total.startswith('★ 36'), f'開き直しても星が残る（{total.strip()}）')
        await pg.click('.card[data-id="1-3"]'); await pg.wait_for_timeout(300)
        hands_after = len(json.loads(await pg.evaluate('JSON.stringify(__game.debugState())'))['hands'])
        check(hands_after == hands_before and hands_after > 0, f'開き直しても切り方が残る（{hands_before}→{hands_after}手）')
        st = json.loads(await pg.evaluate('JSON.stringify(__game.store())'))
        check(st['settings']['volume'] == 40 and st['settings']['eco'] is True, f'開き直しても設定が残る（{st["settings"]}）')
        # 省電力で燃やす：粒が半分
        await fire(pg, 1); await pg.wait_for_timeout(2500)
        bd = json.loads(await pg.evaluate('JSON.stringify(__game.debugBurn())'))
        check(bd['particles'] <= 150, f'省電力では粒が150まで（{bd["particles"]}）')
        await pg.go_back(); await pg.wait_for_timeout(300)
        qs = await pg.evaluate('document.getElementById("quitsheet").classList.contains("on")')
        check(qs, '燃やしている最中の戻る操作で「やめる」の3択が出る')
        if qs: await pg.click('#q-select'); await pg.wait_for_timeout(500)
        check(await screen(pg) == 's-select', '「面の選択へ」で面の選択に戻る')
        # 記録を消す
        await pg.evaluate('__game.go("select", {}, true)'); await pg.wait_for_timeout(300)
        await pg.click('#sel-settings'); await pg.wait_for_timeout(200)
        await pg.click('#set-about'); await pg.wait_for_timeout(150)
        await pg.click('#about-reset'); await pg.wait_for_timeout(200)
        await pg.click('#modal-yes'); await pg.wait_for_timeout(1500)
        st = json.loads(await pg.evaluate('JSON.stringify(__game.store())'))
        raw = await pg.evaluate('localStorage.getItem("moetsukiru_v1")')
        check(await screen(pg) == 's-title' and not st['stages'] and raw is None, '記録を消すと保存が消え、タイトルから')
        check(not errs, f'コンソールの誤りなし {errs[:3]}')
        await ctx.close()
        # 起動の速さと、幅360・430pxでのはみ出し
        for W, H in ((360, 740), (430, 900)):
            ctx = await b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=3, has_touch=True)
            pg = await ctx.new_page(); e3 = []
            pg.on('pageerror', lambda e: e3.append(str(e)))
            await pg.goto(URL); await pg.wait_for_timeout(900)
            fcp = await pg.evaluate("(performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || 0")
            check(0 < fcp < 1500, f'{W}px タイトルが出るまで {fcp:.0f}ms（1.5秒以内）')
            await pg.screenshot(path=f'{OUT}/w{W}_title.png')
            await pg.click('#t-start'); await pg.wait_for_timeout(300); await pg.go_back(); await pg.wait_for_timeout(300)
            ov = await pg.evaluate('document.getElementById("s-select").scrollWidth <= document.getElementById("s-select").clientWidth + 1')
            await pg.screenshot(path=f'{OUT}/w{W}_select.png')
            await pg.click('#sel-settings'); await pg.wait_for_timeout(250)
            ov2 = await pg.evaluate('(() => { const e = document.querySelector("#settings .sheet-in"); return e.scrollWidth <= e.clientWidth + 1; })()')
            await pg.screenshot(path=f'{OUT}/w{W}_settings.png')
            check(ov and ov2 and not e3, f'{W}px 面の選択と設定が横にはみ出さない {e3[:2]}')
            await ctx.close()
        # 壊れた記録（読み込む前に壊れた文字列を入れておく）
        ctx = await b.new_context(viewport={'width': 390, 'height': 800})
        await ctx.add_init_script("if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('moetsukiru_v1', '{oops'); }")
        pg = await ctx.new_page()
        await pg.goto(URL); await pg.wait_for_timeout(800)
        bk = await pg.evaluate('localStorage.getItem("moetsukiru_v1_broken")')
        st = json.loads(await pg.evaluate('JSON.stringify(__game.store())'))
        check(bk == '{oops' and await screen(pg) == 's-title' and not st['stages'], '壊れた記録は退避して初期状態で始める')
        await ctx.close()
        # 保存できない端末
        ctx = await b.new_context(viewport={'width': 360, 'height': 740}, device_scale_factor=3)
        await ctx.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } });")
        pg = await ctx.new_page(); errs2 = []
        pg.on('pageerror', lambda e: errs2.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(800)
        note = await pg.evaluate('!document.getElementById("t-note").hidden')
        await pg.screenshot(path=f'{OUT}/flow_nostorage.png')
        await pg.click('#t-start'); await pg.wait_for_timeout(400)
        check(note and await screen(pg) == 's-cut' and not errs2, f'保存できない端末でも遊べて、タイトルに注記 {errs2[:2]}')
        await ctx.close()
        # チュートリアルをとばす・設定からもう一度
        ctx = await b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, has_touch=True)
        pg = await ctx.new_page()
        await pg.goto(URL); await pg.wait_for_timeout(800)
        await pg.click('#t-start'); await pg.wait_for_timeout(500)
        tu = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
        await pg.click('#tut-skip'); await pg.wait_for_timeout(200)
        tu2 = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
        check(tu['step'] == 'cut' and tu2['state'] == 'skipped' and await pg.evaluate('document.getElementById("tut").hidden'), 'チュートリアルをとばすと閉じて覚える')
        for k in (0, 8, 16): await swipe(pg, k, 0)
        check(json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))['step'] is None, 'とばしたあとは案内を出さない')
        await pg.reload(); await pg.wait_for_timeout(800)
        await pg.click('#t-settings'); await pg.wait_for_timeout(250)
        await pg.click('#set-tut'); await pg.wait_for_timeout(900)
        tu3 = json.loads(await pg.evaluate('JSON.stringify(__game.debugTutorial())'))
        check(await screen(pg) == 's-cut' and tu3['step'] in ('cut', 'fire') and tu3['state'] == '', f'設定の「チュートリアルをもう一度」で1-1から案内（{tu3}）')
        await ctx.close()
        await b.close()
    print('失敗', len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
