# 確認ページの自動操作：面と型を変えて20倍で燃やし、途中と最後を撮影する
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import sys, asyncio, time
from playwright.async_api import async_playwright
URL = 'file://' + ROOT + '/dist/moetsukiru_check.html'
CASES = [('1-1', 'cross', '1', '2'), ('1-1', 'star', '2', '2'), ('1-4', 'igeta', '1', '2'), ('3-2', 'cross', '1', '2'), ('3-4', 'tri', '1', '1')]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 393, 'height': 851}, device_scale_factor=2.75)
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL)
        for (st, tpl, d, w) in CASES:
            await pg.select_option('#stage', st); await pg.select_option('#tpl', tpl)
            await pg.select_option('#depth', d); await pg.select_option('#width', w)
            await pg.click('[data-speed="20"]')
            await pg.click('#go')
            await pg.wait_for_timeout(2500)
            await pg.screenshot(path=f'out/shots/check_{st}_{tpl}_mid.png')
            for _ in range(60):
                r = await pg.evaluate('window.__check.result')
                if r: break
                await pg.wait_for_timeout(500)
            await pg.screenshot(path=f'out/shots/check_{st}_{tpl}_end.png', full_page=True)
            print(st, tpl, d, w, await pg.text_content('#result'))
        await pg.click('[data-view="base"]'); await pg.screenshot(path='out/shots/check_base.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
