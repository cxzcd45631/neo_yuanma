"""Bundle offline comparison; the renderer never consumes this file."""
import base64
import json
from pathlib import Path

root=Path(__file__).resolve().parent
samples=root/'samples'
stats=json.loads((samples/'results.json').read_text())
for name, data in stats.items():
    for suffix in ['reference','png','layers','png-diff','layers-diff']:
        data[suffix+'URL']='data:image/png;base64,'+base64.b64encode((samples/f'{name}-{suffix}.png').read_bytes()).decode()
html="""<!DOCTYPE html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>NEO · PixiJS 像素对照</title>
<style>
body{max-width:1360px;background:#101516;color:#d9e6e5;margin:2% auto;padding:0 2%;font:16px system-ui}
select,button{color:inherit;background:#26383b;border:1px solid #496469;border-radius:6px;font:inherit;padding:8px;margin:4px}
#stage{position:relative;aspect-ratio:1360/768;background:black;cursor:ew-resize;touch-action:none}
img{width:100%;position:absolute;pointer-events:none}
#divider{position:absolute;top:0;bottom:0;width:2px;background:#79ffcf}
strong{color:#79ffcf}input{width:100%;accent-color:#79ffcf}
</style>
<h2>NEO Scavenger · PixiJS 像素对照</h2>
<select id="scene"><option value="menu">主菜单</option><option value="craft">制作窗口</option></select>
<select id="mode"><option value="layers">原图 + 动态图层</option><option value="png">仅原始 PNG</option></select>
<button id="diff">查看差异</button>
<p id="stats"></p>
<div id="stage"><img id="base"><img id="top"><div id="divider"></div></div>
<input type="range" min="0" max="100" value="50" aria-label="左右对照">
<p id="note"></p>
<small>分辨率 1360 × 768。全屏逐像素比较 RGB。动态图层来自运行时独立精灵，包含文字和面板。该页面显示实测结果，游戏交互未移植。</small>
<script>
const results=DATA;
const $=s=>document.querySelector(s);
let diff=false;
function draw(){
 const d=results[$('#scene').value], key=$('#mode').value, s=d[key];
 $('#stats').innerHTML='<strong>'+s.exactPercent.toFixed(3)+'% 完全相同</strong>　差异 '+s.mismatched.toLocaleString()+' 像素　最大通道差 '+s.maxChannelError+' / 255　原图 '+s.png+' · 动态层 '+s.raster+' · 缺失 '+s.missing;
 $('#base').src=d[key+(diff?'-diff':'')+'URL'];
 $('#top').src=d.referenceURL;
 $('#top').hidden=$('#divider').hidden=$('input').hidden=diff;
 $('#diff').textContent=diff?'左右对照':'查看差异';
 $('#note').textContent=diff?'黑色为完全一致，亮度为 RGB 最大绝对差值的 6 倍，上限 255。':'左侧为 Ruffle，右侧为 PixiJS。拖动分隔线或滑块查看。';
}
function move(){
 const v=$('input').value;
 $('#top').style.clipPath='inset(0 '+(100-v)+'% 0 0)';
 $('#divider').style.left=v+'%';
}
$('#stage').onpointermove=e=>{if(e.buttons){$('input').value=100*e.offsetX/e.currentTarget.clientWidth;move()}};
$('#scene').onchange=$('#mode').onchange=draw;
$('#diff').onclick=()=>{diff=!diff;draw()};
$('input').oninput=move;
draw();move();
</script></html>"""
(root/'comparison.html').write_text(html.replace('DATA',json.dumps(stats)))
