"""Play a seeded-random new game through Grayling using only real UI inputs."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
from threading import Thread
import traceback

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--seed', type=int, default=20261220)
parser.add_argument('--output', default=str(Path(__file__).with_name('newgame.json')))
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
report = {'seed': args.seed, 'complete': False, 'battles': 0, 'battleRounds': 0,
          'patrolMoves': 0, 'randomEvents': [], 'mainEvents': [], 'moves': 0,
          'searches': 0, 'reloads': 0, 'activities': [], 'attackRounds': 0, 'godMode': True}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *unused):
        pass


source = subprocess.check_output(
    ['node_modules/.bin/esbuild', '--bundle', '--log-level=error'],
    cwd=root, text=True, input="""
    import {initData, choices, match} from './story';
    import {journey, pathToCamp} from './parity/journey';
    import {placeChoices, resolvePlace} from './places';
    import {moves} from './combat';
    import {unconscious} from './medicine';
    import {sites} from './exploration';
    import {friendly} from './actors';
    import {ring, key} from './tracking';
    const ready=initData();
    window.driver = {
        plan: async () => {
            await ready;
            let plan;
            journey((name,a,b) => {
                if (JSON.stringify(a)!==JSON.stringify(b)) throw Error(name);
            }, value => plan=value, 'strong');
            return {actions:plan.actions, targets:plan.targets};
        },
        path: async world => { await ready; return pathToCamp(world); },
        sites: async world => { await ready; return sites(world,()=>0.01).map(a=>({key:a.key,index:a.index})); },
        story: async (save, preferred, main) => {
            await ready;
            const plot=save.world?.plot?.active;
            const options=plot ? placeChoices(save.world,save.event,save.skills) :
                choices(save.event,save.skills,save.visited);
            const candidates=preferred ? [[preferred]] : [];
            const recent=new Set(save.visited.slice(-4));
            const rank=o=>[(o.target===1?(main?1:0):(main?0:1)),(o.target!==save.event?0:1),(!recent.has(o.target)?0:1)];
            for (const option of [...options].sort((a,b)=>JSON.stringify(rank(a)).localeCompare(JSON.stringify(rank(b)))))
                if (!preferred || JSON.stringify(option.requires)!==JSON.stringify([preferred])) candidates.push(option.requires);
            for (const selected of candidates) {
                const path=plot ? resolvePlace(options,selected,()=>save.event===1914?0.5:0) : match(options,selected);
                if (path) return {selected,target:path.target};
            }
            return {selected:[],target:null,available:options.map(o=>({requires:o.requires,target:o.target}))};
        },
        combat: async save => {
            await ready;
            const world=save.world, fight=world.fight;
            return {options:moves(fight,world,save.skills), unconscious:unconscious(world),
                recovering:!!fight.recovering, range:fight.range, choice:fight.choice,
                hp:fight.hp, health:world.health, round:fight.round};
        },
        opportunity: async (world, dogs) => {
            await ready;
            for (const p of ring(world,1)) {
                const looter=world.roamers.find(a=>a.x===p.x && a.y===p.y && !a.peace && !friendly(world,a));
                const dog=dogs && world.dogs.find(a=>a.x===p.x && a.y===p.y);
                if (looter || dog) return p;
            }
            return null;
        },
    };
    """)


def save(page):
    return page.evaluate("JSON.parse(localStorage.getItem('neo.story.v1'))")


def scene(page):
    return page.locator('canvas').get_attribute('data-scene')


def revision(page):
    return page.locator('canvas').get_attribute('data-revision')


def click(page, x, y, wait=True):
    old = revision(page)
    page.mouse.click(x, y)
    if wait:
        page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=old)


def continue_game(page):
    page.wait_for_selector('canvas[data-scene="menu2"]')
    click(page, 740, 51, wait=False)
    page.wait_for_function("document.querySelector('canvas').dataset.scene!=='menu2' || document.querySelector('dialog.ending')?.open")
    report['reloads'] += 1


with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=root.parents[1])) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('NEO_CHROMIUM', '/usr/bin/chromium') or None,
                                 args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(reduced_motion='reduce', viewport={'width':1360, 'height':768})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    url = f'http://127.0.0.1:{server.server_port}/tools/pixi/'
    try:
        page.goto(url + 'package.json')
        page.add_script_tag(content=source)
        plan = page.evaluate('driver.plan')
        page.add_init_script(script=source)
        page.add_init_script(f"""(() => {{
            let state={args.seed}>>>0;
            Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
        }})()""")
        page.goto(url + 'game.html?god=1')
        page.wait_for_selector('canvas[data-scene="menu2"]')
        click(page, 740, 186)
        for x, y in [(120,55), (230,135), (480,55)]:
            click(page, x, y)
        assert set(save(page)['skills']) == {'91.8','91.9','91.3'}
        click(page, 710, 279, wait=False)
        assert '未使用' in page.inner_text('output')
        click(page, 710, 279)
        page.wait_for_selector('canvas[data-scene="cryo"][data-event="2"]')

        opening = [2,12,2117,2115,1]
        main_targets = list(plan['targets'])
        main_index = 0
        main_started = False
        reloaded_selection = False
        searched = False
        searched_tiles = set()
        previous_positions = {}
        weather = set()
        battle_active = False
        battle_round_limit = 0

        def do_story():
            global main_index, reloaded_selection, main_started
            data = save(page)
            event = data['event']
            is_main = main_started or event == 1907 or event in main_targets
            preferred = plan['actions'].get(str(event)) if is_main else None
            choice = page.evaluate('(a)=>driver.story(a[0],a[1],a[2])', [data, preferred, is_main])
            assert choice['target'] is not None, (event, choice)
            if event in opening and event not in report['randomEvents']:
                pass
            elif not is_main and event not in report['randomEvents']:
                report['randomEvents'].append(event)
            if is_main and event not in report['mainEvents']:
                report['mainEvents'].append(event)
            if event == 1907:
                main_started = True
            for key in choice['selected']:
                if event == 2:
                    click(page, 90, 390)
                else:
                    if event == 1908:
                        click(page, 1000, 120, wait=False)
                    else:
                        page.keyboard.press('l')
                    old = revision(page)
                    page.locator(f'dialog.reading button[data-item="{key}"]').click()
                    page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=old)
                assert key in save(page)['selected']
            if event == 1946 and not reloaded_selection:
                snapshot = save(page)
                page.reload()
                continue_game(page)
                assert save(page)['event'] == event and save(page)['selected'] == snapshot['selected']
                reloaded_selection = True
            expected = choice['target']
            old = revision(page)
            page.keyboard.press('Enter')
            page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=old)
            if expected not in (None, 1) and scene(page) != 'menu2':
                actual = save(page)['event']
                assert actual == expected, (event, actual, expected)

        def do_battle():
            global battle_round_limit
            data = save(page)
            info = page.evaluate('driver.combat', data)
            if info['unconscious']:
                old = revision(page)
                page.keyboard.press('Space')
                page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=old)
            else:
                options = info['options']
                if info['recovering']:
                    desired = 'wait'
                elif battle_round_limit > 12:
                    desired = next((x for x in (['33','47','56','86'] if data['world']['fight']['visible'] and info['range'] <= 1 else ['37','31']) if x in options), 'wait')
                elif report['attackRounds'] >= 1 or info['health'] < 70:
                    desired = next((x for x in ['37','31'] if x in options), 'wait')
                elif not data['world']['fight']['visible']:
                    desired = next((x for x in ['34','37','30','28'] if x in options), 'wait')
                elif info['range'] > 1:
                    desired = next((x for x in ['30','28','36'] if x in options), 'wait')
                else:
                    desired = next((x for x in ['33','47','56','86'] if x in options), 'wait')
                if desired != 'wait' and desired in options and info['choice'] != desired:
                    index = options.index(desired)
                    click(page, 97 + 60 * (index % 7), 392 + 60 * (index // 7))
                old = revision(page)
                page.keyboard.press('Enter')
                page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=old)
                if desired in {'33','47','56','86'}:
                    report['attackRounds'] += 1
            report['battleRounds'] += 1
            battle_round_limit += 1
            assert battle_round_limit <= 240, info
            if save(page)['world']['health'] <= 0:
                raise AssertionError(('player died in battle', info))

        def do_search():
            locations = page.evaluate('driver.sites', save(page)['world'])
            if not locations:
                return
            click(page, 30, 400)
            page.wait_for_selector('canvas[data-scene="forest"]')
            locations = page.evaluate('driver.sites', save(page)['world'])
            index = next((i for i,a in enumerate(locations) if a['key']=='Apt01'), 0)
            site = locations[index]['key']
            assert locations, 'no searchable site'
            click(page, 145 + 60 * index, 380)
            click(page, 1150, 435)
            page.wait_for_selector('canvas[data-scene="forestPrep"]')
            click(page, 1150, 435)
            if scene(page) != 'forestResult':
                return
            report['searches'] += 1
            data = save(page)
            report.setdefault('loot', []).append({'tile': [data['world']['x'],data['world']['y']],
                'site': site, 'drops': [[a['id'],a['n']] for a in data['world'].get('foundDetails',[])]})
            click(page, 1150, 495)
            page.wait_for_selector('canvas[data-scene="bag"]')
            data = save(page)
            tile = f"{data['world']['x']},{data['world']['y']}"
            floor = data['world']['ground'].get(tile, [])
            crowbar = next((a for a in floor if a['id']=='46.0'), None)
            if crowbar:
                click(page, 75 + 20*crowbar['x'], 49 + 20*crowbar['y'])
                data = save(page)
                held = next((a for a in data['world']['pack'] if a['id']=='46.0'), None)
                if held:
                    old = revision(page)
                    page.mouse.move(935 + 20*held['x'], 49 + 20*held['y'])
                    page.mouse.down()
                    page.mouse.move(630, 360, steps=4)
                    page.mouse.up()
                    page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=old)
            for unused in range(20):
                data = save(page)
                tile = f"{data['world']['x']},{data['world']['y']}"
                clothing = ('78.','95.','50.','24.0','24.1','102.1','102.2','102.4','102.5','102.6')
                garment = next((a for a in data['world']['ground'].get(tile, []) if a['id'].startswith(clothing)), None)
                if not garment or scene(page) != 'bag':
                    break
                report.setdefault('worn', []).append(garment['id'])
                page.keyboard.down('Shift')
                try:
                    click(page, 75 + 20*garment['x'], 49 + 20*garment['y'])
                finally:
                    page.keyboard.up('Shift')
            if scene(page) == 'bag':
                click(page, 30, 430)

        for step in range(500):
            if step % 25 == 0:
                data = save(page)
                print(json.dumps({'step':step,'scene':scene(page),'event':data.get('event'),
                    'position':[data['world']['x'],data['world']['y']], 'moves':report['moves'],
                    'battles':report['battles'],'rounds':report['battleRounds']}), flush=True)
            current_scene = scene(page)
            data = save(page)
            world = data['world']
            if current_scene == 'menu2':
                if world.get('plot',{}).get('ending'):
                    break
                raise AssertionError(('unexpected main menu', world['health'], data.get('event'), world.get('plot',{}).get('ending')))
            assert world['health'] > 0, ('dead', current_scene, data['event'])
            weather.add(world.get('cloud',0))
            for i, actor in enumerate(world.get('roamers', [])):
                home = actor.get('home') or {}
                uid = actor.get('uid') or f"{actor.get('kind')}:{home.get('x')},{home.get('y')}:{i}"
                position = [actor['x'],actor['y']]
                if uid in previous_positions and previous_positions[uid] != position:
                    report['patrolMoves'] += 1
                previous_positions[uid] = position
                if actor.get('activity') and actor['activity'] not in report['activities']:
                    report['activities'].append(actor['activity'])
            if current_scene == 'cryo':
                do_story()
                continue
            if current_scene == 'battle':
                if not battle_active:
                    battle_active = True
                    battle_round_limit = 0
                    report['battles'] += 1
                do_battle()
                continue
            battle_active = False
            if current_scene == 'map2':
                tile = f"{world['x']},{world['y']}"
                if world['ap'] >= 1 and tile not in searched_tiles and not searched:
                    locations = [a for a in page.evaluate('driver.sites', world)
                        if a['key'].startswith(('Cryo','House','Apt','Garage','Storage','Mobile'))]
                    searched_tiles.add(tile)
                    if locations:
                        searched = True
                        do_search()
                        continue
                if world['ap'] <= 0:
                    click(page, 30, 260)
                    continue
                path = page.evaluate('driver.path', world)
                if not path:
                    raise AssertionError('reached camp without entering Grayling')
                target = None
                if not report['battles']:
                    target = page.evaluate('(a)=>driver.opportunity(a[0],a[1])', [world, report['moves']>20])
                target = target or path[0]
                x = 760 + (2*(target['x']-world['x']) + (target['y']&1) - (world['y']&1))*80
                y = 300 + (target['y']-world['y'])*20
                click(page, x, y)
                report['moves'] += 1
                continue
            if current_scene == 'bag':
                click(page, 30, 430)
                continue
            raise AssertionError(('unexpected scene', current_scene, data.get('event')))
        else:
            raise AssertionError('new game iteration limit')

        page.locator('dialog.ending').wait_for()
        final = save(page)
        assert final['world']['plot']['ending'] == 2198 and final['world']['health'] > 0
        page.locator('dialog.ending button[value=ok]').click()
        page.reload()
        continue_game(page)
        page.locator('dialog.ending').wait_for()
        assert reloaded_selection, 'main-story selection reload was not exercised'
        assert report['battles'] and report['battleRounds'] and report['attackRounds'], report
        assert report['patrolMoves'], report
        assert report['randomEvents'], report
        assert not errors, errors
        report.update(complete=True, ending=2198, health=final['world']['health'],
                      turn=final['world']['turn'], weatherStates=sorted(weather),
                      mainEventCount=len(report['mainEvents']), finalSkills=final['skills'])
    except Exception:
        report['error'] = traceback.format_exc()
        try:
            failed = save(page)
            report['failureState'] = {'scene':scene(page), 'event':failed.get('event'),
                'position':[failed['world']['x'],failed['world']['y']],
                'health':failed['world']['health'], 'ending':failed['world'].get('plot',{}).get('ending'),
                'turn':failed['world']['turn'], 'food':failed['world']['food'],
                'water':failed['world']['water'], 'energy':failed['world']['energy'],
                'core':failed['world']['core'], 'wounds':failed['world'].get('medicalState',{}).get('wounds',[])}
        except Exception:
            pass
        raise
    finally:
        Path(args.output).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps(report, ensure_ascii=False), flush=True)
        browser.close()
        server.shutdown()
