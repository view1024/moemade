# Node と Chrome で同じ燃え方になるか（要約値が一致するか）を確かめる
import os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # リポジトリの最上位
import asyncio, json, subprocess
from playwright.async_api import async_playwright
CASES = [['1-1','cross',0,1,2,240],['2-1','star',3,2,1,240],['3-2','tri',5,0,2,240],['3-3','igeta',2,1,2,240],['3-4','cross',7,1,3,240]]
async def main():
    node = json.loads(subprocess.check_output(['node', 'tools/hashcases.js']).decode())
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.goto('file://' + ROOT + '/dist/moetsukiru_check.html')
        ch = [await pg.evaluate(f'window.__check.hashRun({json.dumps(c[0])},{json.dumps(c[1])},{c[2]},{c[3]},{c[4]},{c[5]})') for c in CASES]
        await b.close()
    for c, a, z in zip(CASES, node, ch): print(c[0], c[1], a, z, '一致' if a == z else '不一致')
    # 段階5：ゲーム本体の ?hash=1 でも同じ5例がすべて一致と出る（iPhone で見ていただく画面）
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.goto('file://' + ROOT + '/dist/moetsukiru.html?hash=1')
        await pg.wait_for_selector('#hashcheck[data-done]', timeout=120000)
        done = await pg.evaluate('document.getElementById("hashcheck").dataset.done'); txt = await pg.inner_text('#hashcheck')
        await b.close()
    print('ゲームの ?hash=1：', done, txt.replace(chr(10), ' ')[:120])
    print('すべて一致' if node == ch and done == 'ok' else '不一致あり')
asyncio.run(main())
