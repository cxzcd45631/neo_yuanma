// Coordinates are logical stage pixels. The bitmap matrix already includes the camera.
function flattenFrame(frame) {
  const rows = frame.elements.slice();
  for (const map of frame.maps || []) {
    for (const c of map.cells) {
      rows.push({...c, camera:map.camera, order:'格'+c.index,
        type:'Hex '+c.name+' ['+c.col+', '+c.row+']',
        screen:[...map.screen.slice(0,4), c.screenX, c.screenY]});
    }
  }
  return rows;
}
function info(e) {
  const t=e.text, b=e.button;
  if(t) return [t.value,t.font,t.size+'px','#'+(t.color&0xffffff).toString(16).padStart(6,'0'),t.align].join(' · ');
  if(b) return [b.tip, ['普通','悬停','按下'][b.status], b.on?'已选':'',b.active?'':'停用',
    b.mask?'像素阈值 '+b.threshold:'矩形', b.width+'×'+b.height].filter(Boolean).join(' · ');
  return e.terrain===undefined?'':'地形 '+e.terrain+' · 图集 '+e.srcX+', '+e.srcY;
}
function position(e) {
  return e.screen || (e.camera===0 ? e.matrix || [1,0,0,1,e.x,e.y] : null);
}
function origin(e) {
  const m=position(e);
  return m ? m.slice(4).map(n=>+n.toFixed(2)).join(', ') : '局部 '+e.x+', '+e.y;
}
function clipCamera(ctx,c) {
  if(!c) return;
  ctx.setTransform(...c.screen);
  ctx.beginPath();
  ctx.rect(0,0,c.width,c.height);
  ctx.clip();
}
function drawBox(ctx,frame,e,hit=false) {
  const target=hit?e.button:e;
  if(!target || !position(target)) return;
  const cam=frame.cameras?.[e.camera];
  if(cam && !cam.visible) return;
  ctx.save();
  clipCamera(ctx,cam);
  ctx.setTransform(...position(target));
  ctx.strokeStyle=hit?'#ffac42':e.terrain!==undefined?'#7bcaff':'#32ffcd';
  if(hit) ctx.setLineDash([4,3]);
  ctx.strokeRect(.5,.5,target.width-1,target.height-1);
  ctx.restore();
}
function containsPoint(frame,e,x,y) {
  function inside(m,w,h) {
    if(!m) return false;
    const pt=new DOMMatrix(m).inverse().transformPoint({x,y});
    return pt.x>=0 && pt.x<w && pt.y>=0 && pt.y<h;
  }
  const c=frame.cameras?.[e.camera];
  return (!c || c.visible && inside(c.screen,c.width,c.height)) &&
    inside(position(e),e.width,e.height);
}
