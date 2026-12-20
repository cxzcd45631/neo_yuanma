"""Play the opening with real pointer events and a disposable Chromium profile."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def ready(scene):
    page.wait_for_selector(f'canvas[data-scene="{scene}"]')
    print(scene, flush=True)

def saved():
    return page.evaluate("JSON.parse(localStorage.getItem('neo.story.v1'))")

def click(x,y,scene=None,drag=None):
    old=page.locator('canvas').get_attribute('data-revision')
    page.mouse.move(x,y)
    page.mouse.down()
    if drag:
        page.mouse.move(*drag,steps=4)
    page.mouse.up()
    if scene:
        page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r",arg=old)
        ready(scene)

def story(target):
    click(1160,435,'map2' if target==1 else 'cryo')
    if target!=1:
        assert saved()['event']==target

root=Path(__file__).resolve().parents[2]
with ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root))) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(reduced_motion='reduce',viewport={'width':1360,'height':768})
    # Deterministic randomness so wandering looters cannot derail scripted scenarios.
    page.add_init_script('Math.random = () => 0.5')
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:print(m.text,flush=True) if m.type=='error' else None)
    page.route('**/samples*/**',lambda route:route.abort())
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html')
    ready('menu2')
    if os.getenv("NEO_CHECK_SYSTEMS"):
        # Load a pre-recipe save, split stacks both ways and restore the independent slot.
        page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
            scene:'bag',event:2115,skills:['91.1'],visited:[2],selected:[],
            world:{plot:{},ground:{'20,164':[{id:'86.6',n:5,x:0,y:0}]}}}))""")
        click(740,51,'bag')
        page.keyboard.down('Control')
        click(74,49,'bag')
        assert saved()['world']['pack'][0]['n']==1
        page.keyboard.down('Shift')
        click(74,49,'bag')
        page.keyboard.up('Shift')
        page.keyboard.up('Control')
        assert saved()['world']['pack'][0]['n']==3
        assert '25' in saved()['world']['knownRecipes']
        click(30,12,'pause')
        page.keyboard.down('Shift')
        click(740,185,'menu2')
        page.keyboard.up('Shift')
        page.evaluate("localStorage.removeItem('neo.story.v1')")
        page.reload()
        ready('menu2')
        page.keyboard.down('Shift')
        click(740,51,'bag')
        page.keyboard.up('Shift')
        click(935,49,'bag')
        assert saved()['world']['ground']['20,164'][0]['n']==5
        assert page.evaluate("JSON.parse(localStorage.getItem('neo.story.v1.manual')).world.pack[0].n")==3
        page.reload()
        ready('menu2')
        page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
            scene:'battle',event:2115,skills:[],visited:[2],selected:[],
            world:{gear:{手持:'28.0'},condition:{手持:1},
              loaded:{手持:[{id:'10.4',n:1,x:0,y:0},{id:'10.5',n:1,x:1,y:0}]},
              fight:{origin:[19,163],kind:1,hp:60,range:5,round:1,visible:true,choice:'41'}}}))""")
        click(740,51,'battle')
        page.keyboard.press('m')
        page.wait_for_function("JSON.parse(localStorage.getItem('neo.story.v1')).world.fight.shotId===24")
        assert saved()['world']['fight']['choice']==''
        assert not errors,errors
        browser.close()
        raise SystemExit(0)
    click(740,50)
    assert '尚无存档' in page.inner_text('output')
    click(686,385,'options')
    click(864,98,'options')
    assert page.evaluate("JSON.parse(localStorage.getItem('neo.options.v1')).levels[0]")==90
    click(686,385,'menu2')
    click(740,186,'new2')
    # A transparent corner of the medical icon must not consume a click.
    click(189,35)
    assert not saved()['skills']
    page.mouse.move(230,55)
    assert '医务' in page.inner_text('aside')
    click(230,55,'new2',drag=(935,52))
    assert saved()['skills']==['91.1']
    click(934,52,'new2')
    assert not saved()['skills']
    click(710,350,'new2')
    assert len(saved()['skills'])==len(set(saved()['skills']))
    page.keyboard.press('Escape')
    ready('pause')
    click(740,183,'menu2')
    click(740,183)
    page.locator('dialog button[value=ok]').click()
    ready('new2')
    click(120,55,'new2')
    click(352,375)
    assert '冲突' in page.inner_text('output')
    for x in [230,355,480]:
        click(x,55,'new2')
    click(710,279)
    assert '不足' in page.inner_text('output')
    for _ in range(3):
        click(930,52,'new2')
    assert saved()['skills']==['91.3']
    click(710,279)
    assert '未使用' in page.inner_text('output')
    click(710,279,'cryo')
    click(1160,435)
    assert '请选择' in page.inner_text('output')
    click(90,390,'cryo')
    assert saved()['selected']==['90.1']
    for event in (12,2117,2115,1):
        story(event)
    click(30,400,'forest')
    click(145,380,'forest')
    click(1150,435,'forestPrep')
    click(1150,435,'forestResult')
    click(1150,495,'bag')
    assert saved()['world']['ap']==4
    w=saved()['world']
    assert w['searched']
    assert w['found']==[[a['id'],a['n']] for a in w['foundDetails']]
    # Exercise inventory and recipes independently of the random opening loot.
    page.evaluate("""() => {
        const data=JSON.parse(localStorage.getItem('neo.story.v1'));
        data.world.ground['20,164']=['86.6','86.1','4.2','13.0'].map((id,i) =>
            ({id,n:[5,3,2,1][i],x:0,y:i*5}));
        localStorage.setItem('neo.story.v1',JSON.stringify(data));
    }""")
    page.reload()
    ready('menu2')
    click(740,51,'bag')
    click(74,49,'bag',drag=(935,49))
    assert saved()['world']['pack'][0]['n']==5
    click(935,49,'bag')
    assert not saved()['world']['pack']
    click(74,49,'bag')
    def take(item):
        a=next(a for a in saved()['world']['ground']['20,164'] if a['id']==item)
        click(75+20*a['x'],49+20*a['y'],'bag')
    take('86.1')
    take('4.2')
    cloth=next(a for a in saved()['world']['pack'] if a['id']=='4.2')
    page.keyboard.down('Shift')
    click(935+20*cloth['x'],49+20*cloth['y'],'bag')
    page.keyboard.up('Shift')
    assert saved()['world']['wounds'][0]['dressed']
    click(30,590,'craft')
    for x,name in [(195,'病服'),(255,'护身符'),(295,'医院腕带')]:
        page.mouse.move(x,49)
        assert name in page.inner_text('aside')
    click(140,16,'craft')
    click(96,52,'craft')
    click(1230,282,'craft')
    assert saved()['world']['ap']==3.99
    assert any(a['id']=='86.2' for a in saved()['world']['ground']['20,164'])
    click(1230,282)
    assert '材料不足' in page.inner_text('output')
    click(98,82,'craft')
    click(1230,282,'craft')
    assert any(a['id']=='18.0' for a in saved()['world']['ground']['20,164'])
    click(30,430,'map2')
    click(840,280,'map2')
    assert saved()['world']['y']==163
    click(30,260,'map2')
    assert saved()['world']['turn']==2
    before=saved()['world']['energy']
    initial_core=saved()["world"]["core"]
    click(30,280,'camp')
    click(30,280,'camp')
    w=saved()['world']
    tile=w['camps']['20,163']
    quality=1+tile['sites'][tile['selected']]['base'][0]
    if 90.1<=initial_core<96.1 or 100<=initial_core<102: quality-=0.35
    if 102<=initial_core<106: quality-=0.75
    # Use the initial thermal state before the new hour of exposure.
    assert abs(w['energy']-(100-(100-before)*(1-quality/7)))<1e-6
    click(30,300,'camp')
    assert saved()['world']['turn']==4
    click(30,430,'map2')
    for y,name in [(630,'bag'),(670,'body'),(710,'camp'),(750,'vehicle'),(550,'traits'),(590,'craft'),(470,'minimap'),(430,'map2'),(630,'bag'),(630,'map2')]:
        click(30,y,name)
    page.keyboard.press('x')
    ready('craft')
    click(30,12,'pause')
    click(740,185,'menu2')
    page.reload()
    ready('menu2')
    click(740,51,'craft')
    assert saved()['world']['y']==163 and saved()['world']['pack']
    assert saved()['skills']==['91.3']
    page.keyboard.press('Escape')
    ready('map2')
    # A second build exercises a skill-based story branch and returning from it.
    page.keyboard.press('Escape')
    ready('pause')
    click(740,185,'menu2')
    click(740,185)
    page.locator('dialog button[value=ok]').click()
    ready('new2')
    click(230,55,'new2')
    click(710,279)
    click(710,279,'cryo')
    click(172,384,'cryo')
    story(7)
    click(100,425,'cryo')
    story(20)
    story(16)
    page.reload()
    ready('menu2')
    page.evaluate("localStorage.setItem('neo.story.v1',JSON.stringify({scene:'map2',skills:[],event:2115,visited:[2,12,2117],selected:[]}))")
    click(740,51,'map2')
    click(680,320,'battle')
    def move(x,scene='battle'):
        click(x,390,'battle')
        click(1150,435,scene)
    move(90,'map2')
    click(680,320,'battle')
    # Fix the combat rolls for a repeatable charge, block and four punches.
    page.evaluate('Math.random = () => 0.49')
    move(210)
    move(90)
    assert saved()['world']['fight']['range']==1
    move(150)
    for i in range(3):
        move(90,'cryo' if i==2 else 'battle')
    assert saved()['event']==67
    story(1)
    assert saved()['world']['defeated']==['19,165']
    assert any(a['id']=='16.1' for a in saved()['world']['ground']['19,165'])
    page.reload()
    ready('menu2')


    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({scene:'map2',skills:[],event:2115,visited:[2],selected:[],world:{x:19,y:163,searchLocations:{'19,163':['103.0']},ground:{'19,163':[{id:'34.1',x:0,y:0,n:1,inside:[{id:'33.1',n:1,x:0,y:0,inside:[{id:'10.3',x:0,y:0,n:10}]}]}]},pack:[{id:'100.0',n:1,x:0,y:0},{id:'86.2',n:1,x:4,y:0},{id:'21.0',n:1,x:7,y:0}]}}))""")
    click(740,51,'map2')
    click(30,400,'forest')
    click(145,380,'forest')
    click(1150,435,'forestPrep')
    click(145,370,'forestPrep')
    assert '34.1' in saved()['world']['tools']
    click(1150,435,'forestResult')
    click(1150,495,'bag')
    click(1075,49,'bag',drag=(630,360))
    assert saved()['world']['gear']['手持']=='21.0'
    click(30,590,'craft')
    click(140,16,'craft')
    click(110,252,'craft')
    click(1230,282,'craft')
    click(30,630,'bag')
    a=next(a for a in saved()['world']['ground']['19,163'] if a['id']=='100.2')
    page.keyboard.down('Shift')
    click(75+20*a['x'],49+20*a['y'],'bag')
    page.keyboard.up('Shift')
    assert saved()['world']['gear']['颈部']=='100.2'
    click(1020,493,'bag')
    assert '颈部' not in saved()['world']['gear']
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({scene:'bag',skills:[],event:2115,visited:[2],selected:[],world:{pack:[{id:'5.3',x:0,y:0,n:1},{id:'86.8',n:4,x:2,y:0}],ground:{'20,164':[{id:'78.7',x:0,y:0,n:1},{id:'78.2',x:5,y:0,n:1},{id:'21.0',x:12,y:0,n:2}]}}}))""")
    click(740,51,'bag')
    def shiftclick(x,y):
        page.keyboard.down('Shift')
        click(x,y,'bag')
        page.keyboard.up('Shift')
    click(975,49,'bag',drag=(935,49))
    shiftclick(935,49)
    assert saved()['world']['pack'][0]['inside'][0]['n']==4
    click(1060,60,'bag')
    shiftclick(75,49)
    shiftclick(175,49)
    shiftclick(315,49)
    w=saved()['world']
    assert w['gear']['护甲']=='78.2' and w['gear']['外套']=='78.7'
    assert w['ground']['20,164'][0]['n']==1
    click(850,120,'bag')
    assert not saved()['world']['pack']
    page.reload()
    ready('menu2')
    click(740,51,'bag')
    a=next(a for a in saved()['world']['ground']['20,164'] if a['id']=='5.5')
    shiftclick(75+a['x']*20,49+a['y']*20)
    assert saved()['world']['pack'][0]['inside'][0]['n']==4
    click(30,430,'map2')
    click(680,320,'battle')
    # Roll above the arm/head thresholds (0.1) and within chest coverage (0.25).
    page.evaluate('Math.random = () => 0.2')
    move(210)
    move(90)
    w=saved()['world']
    assert abs(w['condition']['手持']-.6)<1e-6 and w['condition']['护甲']<1
    page.reload()
    ready('menu2')
    w['fight']=None
    w['gear']['手持']='16.1'
    w['x'],w['y']=20,164
    page.evaluate('''w=>localStorage.setItem('neo.story.v1',JSON.stringify({scene:'map2',skills:[],event:2115,visited:[2],selected:[],world:w}))''',w)
    click(740,51,'map2')
    click(840,280)
    assert '负重过高' in page.inner_text('output')
    # Old saves acquire the clock and thermal state. Light a fire using two inventories.
    page.reload()
    ready('menu2')
    w=dict(front=78,ground={'20,164':[dict(id='13.2',n=1,x=0,y=0)]},
           pack=[dict(id='13.0',n=2,x=0,y=0),dict(id='39.0',n=1,x=0,y=8)])
    page.evaluate("""w=>localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'map2',skills:[],event:2115,visited:[2],selected:[],world:w}))""",w)
    click(740,51,'map2')
    click(30,700,'camp')
    page.keyboard.down('Shift')
    click(555,472,'camp')
    page.keyboard.up('Shift')
    w=saved()['world']
    assert w['fires']=={'20,164':1/12} and w['ap']==4.9 and w['pack'][0]['n']==2
    assert not w['ground']['20,164']
    click(699,450,'camp')
    assert saved()['world']['fires']['20,164']==2.5
    click(30,430,'map2')
    page.reload()
    ready('menu2')
    click(740,51,'map2')
    click(30,260,'map2')
    w=saved()['world']
    assert w['fires']['20,164']==1.5 and w['core']==98.6
    w.update(turn=16,cloud=2,front=25,fires={'19,165':1})
    page.reload()
    ready('menu2')
    page.evaluate("""w=>localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'map2',skills:[],event:2115,visited:[2],selected:[],world:w}))""",w)
    click(740,51,'map2')
    click(30,260,'cryo')
    assert saved()['event']==23
    story(1)
    w=saved()['world']
    assert w['plot']['markers']['57,191']=='微光'
    assert w['turn']==17 and w['core']<96.1 and not w['fires']
    # Migrate a bleeding pre-medical save, then treat infection on the body panel.
    page.reload()
    ready('menu2')
    w=dict(bleeding=1,bandaged=False,core=98.6,front=84,cloud=0)
    page.evaluate("""w=>localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'body',skills:[],event:2115,visited:[2,12],selected:[],world:w}))""",w)
    click(740,51,'body')
    click(30,430,'map2')
    for _ in range(3):
        click(30,260,'map2')
    w=saved()['world']
    assert w['blood']<100 and 0 < w['wounds'][0]['cut'] < 0.1
    w['wounds'][0]['infection']=0.2
    w['pack']=[dict(id=id,n=1,x=i*4,y=0) for i,id in enumerate(['4.2','55.3','55.4'])]
    page.reload()
    ready('menu2')
    page.evaluate("""w=>localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'body',skills:[],event:2115,visited:[2,12],selected:[],world:w}))""",w)
    click(740,51,'body')
    click(1180,146,'body')
    assert saved()['world']['wounds'][0]['dressed']
    click(1180,146,'body')
    click(1180,174,'body')
    w=saved()['world']
    assert not w['pack'] and w['antibiotic']==12 and w['analgesic']==4
    page.reload()
    ready('menu2')
    click(740,51,'body')
    click(30,700,'camp')
    for _ in range(3):
        click(30,300,'camp')
    w=saved()['world']
    assert w['wounds'][0]['dressed'] and w['wounds'][0]['cut']<0.08 and w['analgesic']==1 and w['antibiotic']==9
    # Cook one serving per click, including materials split across two inventories.
    page.reload()
    ready('menu2')
    w=dict(front=78,food=30,water=30,pack=[dict(id='55.2',n=1,x=0,y=0)],
        ground={'20,164':[dict(id='98.2',n=2,x=0,y=0),dict(id='101.6',n=1,x=5,y=0)]})
    def camp_save(w):
        page.evaluate("""w=>localStorage.setItem('neo.story.v1',JSON.stringify({
            scene:'camp',skills:[],event:2115,visited:[2],selected:[],world:w}))""",w)
        click(740,51,'camp')
    camp_save(w)
    click(750,254)
    assert '生火' in page.inner_text('output')
    click(980,254,'camp')
    w=saved()['world']
    assert not w['pack'] and w['ap']==4.9
    w['pack']=[dict(id='32.0',n=1,x=0,y=0),dict(id='13.0',n=1,x=0,y=6)]
    w['fires']={'20,164':3}
    page.reload()
    ready('menu2')
    camp_save(w)
    click(560,254,'camp')
    click(750,254,'camp')
    w=saved()['world']
    assert w['ap']==4.3 and len(w['pack'])==2
    floor=w['ground']['20,164']
    assert {a['id']:a['n'] for a in floor}=={'101.13':1,'98.1':2}
    def eat_floor(a):
        page.keyboard.down('Shift')
        click(75+20*a['x'],49+20*a['y'],'camp')
        page.keyboard.up('Shift')
    for a in floor:
        for _ in range(a['n']): eat_floor(a)
    w=saved()['world']
    assert abs(w['food']-30-4800/168)<1e-6 and abs(w['water']-30-1400/72)<1e-6 and not w['enteritis']
    w['ground']['20,164']=[dict(id='101.6',condition=.05,n=1,x=0,y=0)]
    page.reload()
    ready('menu2')
    camp_save(w)
    click(30,300,'camp')
    a=saved()['world']['ground']['20,164'][0]
    assert a['id']=='101.8'
    eat_floor(a)
    w=saved()['world']
    assert w['poison']==24 and w['enteritis']==48
    click(30,300,'camp')
    w=saved()['world']
    assert w['poison']==23 and w['enteritis']==47 and w['health']==100
    # Use the map buttons and persist a scouted ambush across a reload.
    def load_map(w):
        page.reload()
        ready('menu2')
        page.evaluate("""w=>localStorage.setItem('neo.story.v1',JSON.stringify({
            scene:'map2',skills:[],event:2115,visited:[2],selected:[],world:w}))""",w)
        click(740,51,'map2')
    load_map({})
    click(30,340,'map2')
    assert saved()['world']['hiding'] and saved()['world']['ap']==4
    click(30,380,'map2')
    assert saved()['world']['aiming'] and saved()['world']['ap']==4
    click(680,320,'map2')
    assert saved()['world']['inspected']=='19,165' and saved()['world']['ap']==3
    page.reload()
    ready('menu2')
    click(740,51,'map2')
    click(680,320,'battle')
    f=saved()['world']['fight']
    assert f['opening'] and f['visible'] and f['range']==1
    click(90,390,'battle')
    click(1150,435,'battle')
    hp=saved()['world']['fight']['hp']
    click(390,390,'battle')
    click(1150,435,'map2')
    assert next(d for d in saved()['world']['dogs'] if d['home']=='19,165')['hp']==hp<60
    load_map({})
    click(30,360,'map2')
    click(30,320,'map2')
    click(840,280,'map2')
    w=saved()['world']
    assert not w['running'] and not w['reserve'] and w['scents']['20,163']['strength']==6 and abs(w['energy']-(90-8*(4-w['ap'])*100/288))<1e-7
    w.update(turn=5,dogs=[dict(x=20,y=164,home='19,165',memory=0,hp=45)])
    load_map(w)
    page.evaluate('Math.random = () => 0.5')
    click(30,260,'battle')
    assert saved()['world']['fight']['hp']==45 and saved()['world']['fight']['range']==1
    # A looter met on its tile fights with its own attack mode and leaves a human corpse.
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'battle',skills:[],event:2115,visited:[2],selected:[],
        world:{x:19,y:165,plot:{done:[12]},spawned:['19,165'],defeated:['20,164'],hiding:false,running:false,
            roamers:[{x:19,y:165,kind:2,home:{x:19,y:165},activity:'跟踪',hp:1}],
            fight:{origin:[20,164],home:'19,165',kind:2,hp:1,range:1,round:1,visible:true,cover:false,opening:true,ambush:true,choice:'',last:''}}}))""")
    click(740,51,'battle')
    page.evaluate('Math.random = () => 0.49')
    click(90,390,'battle')
    click(1150,435,'map2')
    w=saved()['world']
    assert w['fight'] is None and w['roamers']==[] and '19,165' in w['defeated']
    assert any(a['id']=='16.2' for a in w['ground']['19,165'])
    assert w['message'].startswith('掠夺者倒下了')
    assert not errors,errors
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html')
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({scene:'bag',skills:[],event:2115,visited:[2],selected:[],world:{pack:[{id:'34.0',x:0,y:0,n:1},{id:'33.1',x:6,y:0,n:1},{id:'10.3',x:8,y:0,n:2}]}}))""")
    click(740,51,'bag')
    click(1095,49,'bag',drag=(1055,49))
    click(1055,49,'bag',drag=(935,49))
    assert saved()['world']['pack'][0]['inside'][0]['inside'][0]['n']==2
    shiftclick(935,49)
    click(1190,206,'bag')
    assert saved()['world']['pack'][0]['id']=='34.1'
    shiftclick(935,49)
    click(1060,60,'bag')
    click(1190,206,'bag')
    assert saved()['world']['pack'][0]['id']=='34.0'
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html')
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({scene:'bag',skills:[],event:2115,visited:[2],selected:[],world:{pack:[{id:'30.0',x:0,y:0,n:1},{id:'10.7',x:6,y:0,n:3},{id:'34.1',x:0,y:4,n:1,inside:[{id:'33.1',x:0,y:0,n:1,inside:[{id:'10.3',x:0,y:0,n:4}]}]}]}}))""")
    click(740,51,'bag')
    shiftclick(935,49)
    click(1055,49,'bag',drag=(1020,316))
    click(935,129,'bag',drag=(665,310))
    w=saved()['world']
    assert w['loaded']['手持'][0]['n']==3 and w['gear']['照明']=='34.1'
    page.reload()
    ready('menu2')
    click(740,51,'bag')
    def ground_rounds(world):
        return sum(a['n'] for a in world['ground']['20,164'] if a['id']=='10.7')
    before_unload=ground_rounds(saved()['world'])
    click(1190,288,'bag')
    w=saved()['world']
    assert not w['loaded']['手持'] and ground_rounds(w)==before_unload+3
    assert w['loaded']['照明'][0]['inside'][0]['n']==4
    assert not errors,errors
    # Encounter 238 is available only after returning to the cryo tile.
    page.evaluate("""localStorage.setItem('neo.story.v1', JSON.stringify({
        scene:'map2',skills:[],event:2115,visited:[2],selected:[],
        world:{x:20,y:163,ground:{'20,164':[]}}
    }))""")
    page.reload()
    ready('menu2')
    click(740,51,'map2')
    click(680,320,'map2')
    assert saved()['world']['returnedToCryo']
    click(30,700,'camp')
    click(1050,125)
    page.locator('dialog button[value=ok]').click()
    page.wait_for_function("JSON.parse(localStorage.getItem('neo.story.v1')).world.labDiscovered")
    page.locator('dialog button[value=ok]').click()
    lab_tile=saved()['world']['camps']['20,164']
    room=lab_tile['sites'][lab_tile['selected']]
    assert room['id']==8 and sorted(a['id'] for a in room['items'])==['26.2','26.3']
    assert not errors,errors
    # A fur coat prevents cold from waking the player before the manual wake test.
    # Same camp type, independent inventories. Reload before withdrawing.
    def load_camp():
        page.reload()
        ready('menu2')
        click(740,51,'camp')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'camp',skills:[],event:2115,visited:[2],selected:[],
        world:{front:78,energy:25,cloud:0,gear:{上衣:'78.4',外套:'78.0',背包:'5.5'},
            camps:{'20,164':{selected:0,sites:[1,1].map(id=>({id,base:[-0.15,0,0,0,0],items:[]}))}},
            ground:{'20,164':[{id:'14.0',n:1,x:0,y:0}]}}
    }))""")
    load_camp()
    click(1050,21,'camp')
    click(75,49,'camp')
    assert saved()['world']['camps']['20,164']['sites'][0]['items'][0]['id']=='14.0'
    click(1260,130,'camp')
    assert saved()['world']['camps']['20,164']['selected']==1
    load_camp()
    click(1260,130,'camp')
    click(1050,21,'camp')
    click(498,112,'camp')
    assert saved()['world']['ground']['20,164'][0]['id']=='14.0'
    click(1050,21,'camp')
    click(1030,364,'camp')
    page.wait_for_function("JSON.parse(localStorage.getItem('neo.story.v1')).world.turn >= 3")
    page.wait_for_timeout(350)
    click(1030,364,'camp')
    stopped=saved()['world']
    assert stopped['energy']>25 and '主动醒来' in stopped['message'],stopped['message']
    page.wait_for_timeout(1500)
    assert saved()['world']['turn']==stopped['turn']
    assert not errors,errors
    # Two identical houses must remain independently selectable across reloads.
    def reload_game(scene):
        page.reload()
        ready('menu2')
        click(740,51,scene)
    page.evaluate("""localStorage.setItem('neo.story.v1', JSON.stringify({
        scene:'map2',skills:[],event:2115,visited:[2],selected:[],
        world:{searchLocations:{'20,164':['103.0','103.0']},ground:{'20,164':[]}}
    }))""")
    reload_game('map2')
    click(30,400,'forest')
    click(205,380,'forest')
    assert saved()['world']['siteIndex']==1
    click(1150,435,'forestPrep')
    reload_game('forestPrep')
    click(1150,435,'forestResult')
    first=saved()['world']
    assert first['searchLocations']['20,164']==['103.0'] and first['ap']==4
    page.evaluate('''() => {
        const data = JSON.parse(localStorage.getItem('neo.story.v1'));
        data.savedAt -= 3600000;
        data.world.searchRewardClock -= 3600000;
        localStorage.setItem('neo.story.v1', JSON.stringify(data));
    }''')
    reload_game('forestResult')
    assert page.evaluate("Date.now()") - saved()['world']['searchRewardClock'] < 240000
    assert saved()['world']['ground']==first['ground']
    click(1150,435,'map2')
    click(30,400,'forest')
    click(145,380,'forest')
    click(1150,435,'forestPrep')
    click(1150,435,'forestResult')
    click(1150,435,'map2')
    reload_game('map2')
    depleted=saved()['world']
    assert depleted['searchLocations']['20,164']==[] and depleted['ap']==3
    click(30,400)
    page.wait_for_function("document.querySelector('output').innerText.includes('暂时没有')")
    assert saved()['world']['ground']==depleted['ground']
    assert not errors,errors
    original = saved()
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html?craftLab=1')
    ready('craft')
    click(410,554,'craft')
    page.once('dialog',lambda d:d.accept('90'))
    click(280,596,'craft')
    click(106,52,'craft')
    click(550,518,'craft')
    click(1230,282,'craft')
    def lab():
        return page.evaluate("JSON.parse(localStorage.getItem('neo.craft.lab.v1')).world")
    def count(code):
        return sum(a['n'] for a in lab()['ground']['20,164'] if a['id']==code)
    assert count('60.10')==1 and lab()['ap']==9
    tools=count('46.0')
    page.once('dialog',lambda d:d.accept('46.0'))
    click(550,470,'craft')
    assert count('46.0')==tools+1 and saved()==original
    click(400,596,'craft')
    page.once('dialog',lambda d:d.accept('79'))
    click(280,596,'craft')
    click(106,52,'craft')
    click(550,518,'craft')
    def battery():
        return next(a for a in lab()['ground']['20,164'] if a['id']=='19.4')['inside'][0]
    assert battery()['inside'][0]['n']==1
    click(1230,282,'craft')
    assert not battery()['inside'] and count('98.11')==1 and saved()==original
    assert not errors,errors
    # Equip a cart, move cargo outside a backpack's grid, reload and detach.
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html')
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'vehicle',skills:[],event:2115,visited:[2],selected:[],world:{
        ground:{'20,164':[{id:'3.0',x:0,y:0,n:1},{id:'4.2',x:0,y:20,n:1}]}}}))""")
    click(740,51,'vehicle')
    click(75,49,'vehicle')
    assert saved()['world']['gear']['载具']=='3.0'
    click(75,449,'vehicle',drag=(730,380))
    assert saved()['world']['loaded']['载具'][0]['x']==11
    page.reload()
    ready('menu2')
    click(740,51,'vehicle')
    click(905,190,'vehicle')
    cart=saved()['world']['ground']['20,164'][0]
    assert cart['id']=='3.0' and cart['inside'][0]['id']=='4.2'
    # Story-only talents survive reload without changing the new character roster.
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'traits',skills:['91.10','91.17','91.6','96.1'],event:2115,visited:[2],selected:[]}))""")
    click(740,51,'traits')
    data=saved()
    assert data['world']['reserve']==3 and data['world']['plot']['flags']['364']==-1
    page.reload()
    ready('menu2')
    data['scene']='battle'
    data['world']['gear']['载具']='3.0'
    data['world']['loaded']['载具']=[dict(id='4.2',n=1,x=0,y=0)]
    data['world']['fight']=dict(origin=[20,164],hp=60,range=3,round=1,visible=False,cover=False,choice='',last='')
    page.evaluate("data=>localStorage.setItem('neo.story.v1',JSON.stringify(data))",data)
    click(740,51,'battle')
    click(330,390,'battle')
    assert saved()['world']['fight']['choice']=='102'
    click(1150,435,'battle')
    w=saved()['world']
    assert '载具' not in w['gear'] and next(a for a in w['ground']['20,164'] if a['id']=='3.0')['inside'][0]['id']=='4.2'
    assert w['fight']['round']==2 and not errors,errors
    assert not errors,errors
    # Walk into Zom Zom's, leave, reload the token, then choose the queue.
    load_map(dict(x=20,y=149,spawned=['20,148']))
    click(680,280,'cryo')
    assert saved()['event']==135
    click(97,392,'cryo')
    assert saved()['selected']==['90.10']
    page.reload()
    ready('menu2')
    click(740,51,'cryo')
    story(138)
    story(134)
    story(1)
    assert saved()['world']['plot']['entrances']['20,148']==['26.7']
    page.reload()
    ready('menu2')
    click(740,51,'map2')
    click(555,587,'cryo')
    assert saved()['event']==135
    click(157,392,'cryo')
    story(136)
    click(157,392,'cryo')
    story(141)
    assert saved()['world']['plot']['flags']['130']==-1
    assert not errors,errors
    # A scripted character remains visible after leaving the event and reloading.
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({scene:'cryo',skills:[],event:1581,
        visited:[2],selected:[],world:{x:30,y:100,turn:8,plot:{active:true,characters:[
        {x:30,y:102,source:23,creature:19,event:1581,name:'圣父多洛雷斯',image:'CreHuman.png'}]}}}))""")
    click(740,51,'cryo')
    story(1)
    assert saved()['world']['plot']['characters'][0]['creature']==19
    page.reload()
    ready('menu2')
    click(740,51,'map2')
    page.mouse.move(760,340)
    assert '剧情人物' in page.inner_text('aside')
    # Downtown hub buttons launch the original city encounters; the gate exits.
    for event,y in [(814,135),(842,181)]:
        load_map(dict(x=57,y=191,plot=dict(done=[12,13],randomReady=True,randomSites={},terrainOverrides={})))
        click(1100,y,'cryo')
        assert saved()['event']==event
    load_map(dict(x=57,y=191,plot=dict(done=[12,13],randomReady=True,randomSites={},terrainOverrides={})))
    click(1100,225,'cryo')
    assert saved()['event']==1123
    before_exit=page.locator('canvas').get_attribute('data-revision')
    click(1160,435)
    page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r",arg=before_exit)
    ready('cryo')
    # The destination (56,193) is a new hex type, so the teleport also queues
    # the first-visit Sprawl encounter 2251 before returning to the map.
    assert saved()['event']==2251
    assert saved()['world']['x']==56 and saved()['world']['y']==193
    # New wrist equipment slot accepts the Detroit pass bracelet.
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html')
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({scene:'bag',skills:[],event:2115,visited:[2],selected:[],world:{x:20,y:164,plot:{randomReady:true,randomSites:{},terrainOverrides:{}},ground:{'20,164':[{id:'89.1',x:0,y:0,n:1}]}}}))""")
    click(740,51,'bag')
    shiftclick(75,49)
    assert saved()['world']['gear']['左手腕']=='89.1'
    assert not errors,errors
    page.reload()
    ready('menu2')
    # Exercise the ending through its real predecessor and resume the completed save.
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'cryo',event:2080,skills:[],visited:[2],selected:[],world:{turn:19,plot:{active:true,money:51}}}))""")
    click(740,51,'cryo')
    click(1160,435,'menu2')
    page.locator('dialog.ending').wait_for()
    assert saved()['world']['plot']['ending']==2198
    assert '51.00' in page.locator('dialog.ending').inner_text()
    recap = page.locator('dialog.ending').inner_text()
    assert '第 2 天' in recap and '生存 18 小时' in recap
    for width, height in [(390, 844), (640, 360), (1360, 768)]:
        page.set_viewport_size(dict(width=width, height=height))
        assert page.locator('dialog.ending').evaluate("""d => {
            const r = d.querySelector('button').getBoundingClientRect();
            return d.scrollHeight <= d.clientHeight + 1 && r.bottom <= innerHeight &&
                r.right <= innerWidth && r.top >= 0 && r.left >= 0;
        }""")
    page.locator('dialog button[value=ok]').click()
    click(740,51)
    page.locator('dialog.ending').wait_for()
    page.locator('dialog button[value=ok]').click()
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'bag',event:2115,skills:['91.0'],visited:[2],selected:[],
        world:{pack:[{id:'8.3',x:0,y:0,n:1,inside:[{id:'10.3',x:0,y:0,n:120}]}]}}))""")
    click(740,51,'bag')
    page.keyboard.down('Shift')
    click(940,55,'bag')
    page.keyboard.up('Shift')
    click(1180,300,'bag')
    assert saved()['world']['pack'][0]['id']=='8.6'
    assert not errors,errors
    # Select the other member of the same group, then reload the round.
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'battle',skills:[],event:2115,visited:[2],selected:[],
        world:{plot:{done:[12]},roamers:['a','b'].map(uid=>({
            uid,x:20,y:164,kind:2,creature:2,hostile:true,home:{x:20,y:164},hp:12,activity:'交战'})),
            fight:{origin:[19,163],home:'20,164',kind:2,uid:'a',hp:12,range:1,round:1,visible:true,cover:false,choice:'',last:''}}}))""")
    click(740,51,'battle')
    click(600,558,'battle')
    assert saved()['world']['fight']['uid']=='b'
    page.reload()
    ready('menu2')
    click(740,51,'battle')
    assert saved()['world']['fight']['others'][0]['uid']=='a'
    assert not errors,errors
    # Neutral looter agrees to talk, entering the first eligible NPC encounter.
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'battle',skills:[],event:2115,visited:[2],selected:[],
        world:{x:19,y:165,plot:{done:[12]},spawned:['19,165'],
            roamers:[{x:19,y:165,kind:2,home:{x:19,y:165},activity:'观察',hp:60}],
            fight:{origin:[20,164],home:'19,165',kind:2,hp:60,range:1,round:1,visible:true,cover:false,choice:'',last:''}}}))""")
    click(740,51,'battle')
    page.evaluate('Math.random = () => 0.9')
    click(150,450,'battle')
    assert saved()['world']['fight']['choice']=='23'
    click(1150,435,'cryo')
    assert saved()['event']==1328 and saved()['world']['roamers'][0]['peace']
    page.reload()
    ready('menu2')
    click(740,51,'cryo')
    assert saved()['event']==1328 and saved()['world']['plot']['active']
    assert not errors,errors
    # Sell a cloth, buy it back, and verify stock and cash survive a reload.
    page.reload()
    ready('menu2')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'bag',skills:[],event:2115,visited:[2],selected:[],
        world:{x:57,y:194,plot:{money:10},shops:{1:{day:0,items:[]}},
            pack:[{id:'4.2',n:2,x:0,y:0}]}}))""")
    click(740,51,'bag')
    click(1000,167,'bag')
    click(645,618,'bag')
    w=saved()['world']
    assert w['plot']['money']==11 and w['pack'][0]['n']==1 and w['shops']['1']['items'][0]['n']==1
    page.reload()
    ready('menu2')
    click(740,51,'bag')
    click(130,167,'bag')
    click(645,618,'bag')
    w=saved()['world']
    assert w['plot']['money']==10 and w['pack'][0]['n']==2 and not w['shops']['1']['items']
    click(1240,36,'bag')
    assert not errors,errors
    # Visit each XML store through the encounter action, then return to the story.
    for event,action_id,target,x,y,shop in [(65,'90.12',2262,57,194,'1'),(1227,'90.68',1241,58,192,'2'),(1500,'90.68',1518,26,104,'3')]:
        page.reload()
        ready('menu2')
        page.evaluate("""a=>localStorage.setItem('neo.story.v1',JSON.stringify({
            scene:'cryo',skills:[],event:a[0],visited:[2],selected:[a[1]],
            world:{x:a[2],y:a[3],plot:{money:250,active:true}}}))""",[event,action_id,x,y])
        click(740,51,'cryo')
        page.keyboard.press('Enter')
        page.wait_for_function("n=>document.querySelector('canvas').dataset.event==n",arg=target)
        assert saved()['world']['shops'][shop]['items']
        click(1240,36,'cryo')
        assert saved()['event']==target and not errors,errors
    browser.close()
    server.shutdown()
