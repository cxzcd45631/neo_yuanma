"""Generate a self-contained browser report on stdout."""
import base64
import json
from pathlib import Path

root = Path(__file__).resolve().parent
samples = {}
for name, label in json.loads((root / 'scenes.json').read_text()).items():
    data = json.loads((root / (name + ".json")).read_text())
    data["note"] = "正常操作"
    if name in ("search", "chosen", "lootprep", "loot"):
        data["note"] = "临时调试版定位可搜索的平原"
    if name == "battle":
        data["note"] = "调试移动至 NPC 所在地块后触发战斗"
    if name in ("restaurant", "diner"):
        data["note"] = "调试触发事件 143 后的剧情"
    if name.startswith("forest"):
        data["note"] = "调试移动至树林后搜索"
    if name.startswith("urban"):
        data["note"] = "调试移动至城市废墟后搜索"
    data["png"] = base64.b64encode((root / (name + ".png")).read_bytes()).decode()
    samples[label] = data
print("""<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>NEO · 绘制坐标核对</title>
<style>
body{max-width:1360px;margin:2% auto;padding:0 2%;background:#11191c;color:#dae6e6;font:16px system-ui}
button,input{font:inherit;padding:7px 13px;background:#253337;color:inherit;border:1px solid #405153;border-radius:6px;margin:3px}
button{cursor:pointer}button.active,tr:hover{background:#166457}
canvas{width:100%;display:block;margin:14px 0;cursor:crosshair}
table{width:100%;text-align:left;font:14px monospace}td,th{padding:6px;overflow-wrap:anywhere}td:last-child{max-width:420px}tr{background:#1c262b;cursor:pointer}
#detail{color:#56efcf;min-height:1.6em}small{color:#a6b8bc}
</style><h2>NEO Scavenger · 绘制坐标核对</h2>
<nav></nav><p id="source"></p><canvas width="1360" height="768"></canvas>
<div id="detail"></div><input placeholder="筛选文件、文字、地形"><span id="summary"></span>
<p><small>点击画面按绘制矩形筛选，表格可定位单项。绿色为帧范围，蓝色为地块，橙色虚线为按钮范围。实际命中还受透明度、遮挡和游戏状态影响。</small></p>
<table><thead><tr><th>顺序</th><th>文件 / 类型</th><th>相机</th><th>X, Y</th><th>帧宽 × 高</th><th>文字、交互或地形</th></tr></thead><tbody></tbody></table>
<script>const samples = """,json.dumps(samples,ensure_ascii=False).replace("<", r"\u003c"),";")
print((root.parent/'geometry.js').read_text())
print("""
const get=s=>document.querySelector(s), canvas=get('canvas'), ctx=canvas.getContext('2d');
const img=new Image(), input=get('input');
let rows=[],frame;
function paint(items){
  ctx.drawImage(img,0,0);
  for(const e of items){
    drawBox(ctx,frame,e);
    drawBox(ctx,frame,e,true);
  }
}
function show(items){
  paint(items);
  get('#summary').textContent='显示 '+items.length+' / '+rows.length+' 条';
  get('#detail').textContent=items.length===1?label(items[0]):'点击图片或表格检查位置';
  get('tbody').replaceChildren();
  for(const e of items){
    const tr=get('tbody').insertRow();
    for(const val of [e.order,e.image||e.type,e.camera,origin(e),e.width+' × '+e.height,info(e)])
      tr.insertCell().textContent=val;
    tr.onclick=()=>{paint([e]);get('#detail').textContent=label(e);canvas.scrollIntoView({block:'center'})};
  }
}
function label(e){return (e.image||e.type)+' · 相机 '+e.camera+' · ('+origin(e)+') · '+e.width+' × '+e.height+' · '+info(e)}
function filter(){show(rows.filter(e=>label(e).toLowerCase().includes(input.value.toLowerCase())))}
input.oninput=filter;
canvas.onclick=ev=>{
  const x=ev.offsetX*1360/canvas.clientWidth,y=ev.offsetY*768/canvas.clientHeight;
  input.value='';
  show(rows.filter(e=>containsPoint(frame,e,x,y)).reverse());
};
for(const [title,s] of Object.entries(samples)){
  const button=document.createElement('button');
  get('nav').append(button);
  button.textContent=title;
  button.onclick=()=>{
    document.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===button));
    frame=s;
    rows=flattenFrame(s);
    get('#source').textContent=s.note+' · '+s.elements.length+' 次精灵绘制 · '+(rows.length-s.elements.length)+' 个地块';
    input.value=title==='技能选择'||title==='已选医疗'?'ItmSkill':'';
    img.onload=filter;
    img.src='data:image/png;base64,'+s.png;
  };
}
get('button').click();
</script></html>""")
