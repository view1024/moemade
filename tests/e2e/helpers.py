# 自動操作テストの共通の手（修正⑥：型がなくなったので、切り込みは指でなぞるか、手の記録を直接入れる）
# 切り込みの記録は [入口の向き(0〜23), 行き先の吸着点(0=中心), 幅]
def radial(entries, w=2):
    return [{'type': 'swipe', 'cuts': [[k, 0, w]]} for k in entries]
CROSS = radial([0, 6, 12, 18])
TRI = radial([0, 8, 16])
STAR = radial([0, 3, 6, 9, 12, 15, 18, 21])
PATTERNS = {'cross': CROSS, 'tri': TRI, 'star': STAR, 'none': []}

async def put_hands(pg, sid, hands, depth=None, wait=450):
    """面の選択から sid の切る画面へ、指定の切り込みを入れた状態で入る"""
    v = {'hands': hands}
    if depth is not None: v['depth'] = depth
    await pg.evaluate('([id, v]) => __game.setState(id, v)', [sid, v])
    # 切る画面にいるときは履歴を積まずに入れ替える（戻る操作の行き先を変えないため）
    await pg.evaluate('id => __game.go("cut", {id}, document.getElementById("s-cut").classList.contains("on"))', sid); await pg.wait_for_timeout(wait)

async def swipe(pg, a_entry, b_snap, steps=12, hold_shot=None):
    a = await pg.evaluate(f'__game.debugPoint("entry",{a_entry})')
    c = await pg.evaluate(f'__game.debugPoint("snap",{b_snap})')
    await pg.mouse.move(a['x'], a['y']); await pg.mouse.down()
    for i in range(1, steps + 1):
        await pg.mouse.move(a['x'] + (c['x'] - a['x']) * i / steps, a['y'] + 48 * i / steps + (c['y'] - a['y']) * i / steps)
        await pg.wait_for_timeout(16)
    await pg.wait_for_timeout(60)
    if hold_shot: await pg.screenshot(path=hold_shot)
    await pg.mouse.up(); await pg.wait_for_timeout(350)
