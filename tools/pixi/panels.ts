// Generated bitmaps whose names are lost when AS3 copies or scales pixels.
type Load = (name:string)=>Promise<HTMLImageElement>;
const panels:Record<string,string> = {
    '450x590':'x2_GUICraftCapBG.png','694x230':'x2_GUIYieldCapBG.png',
    '60x80':'x2_ItmScavengeForest01.png','60x60':'x2_ItmScavengeOffice02.png',
    '60x40':'x2_ItmScavengeGrass01.png'
};
const grids=new Set(['80x120','200x200','480x240','440x240','400x580','660x220','120x520','680x520']);
export async function panel(ctx:CanvasRenderingContext2D, scene:string, x:number, load:Load,terrain?:number) {
    const {width:w,height:h}=ctx.canvas;
    const key=w+'x'+h;
    ctx.imageSmoothingEnabled=false;
    if (key==='1297x625') {
        // GUIValues.ScaleBitmapData clips a uniformly scaled image to the requested height.
        const bg=await load('GUIBG.png');
        ctx.drawImage(bg,0,0,w,bg.height*w/bg.width);
    } else if(grids.has(key) || (((scene==='bag' && x===925) || (scene==='vehicle' && x===500)) && w%20===0 && h%20===0)) {
        ctx.drawImage(await load('GUIGrid.png'),0,0,w/2,h/2,0,0,w,h);
    } else if (panels[key]) {
        ctx.drawImage(await load(panels[key]),0,0,w,h);
    } else if (key==='520x360') {
        const image=['intro','cryo'].includes(scene)?'EncCryoFacility':
            ['restaurant','diner'].includes(scene)?'EncZomZoms':'EncTutScav02';
        ctx.drawImage(await load(image+'.png'),0,0,w,h);
    } else if (key==='200x152') {
        // Encounter illustrations are enlarged tiles from the terrain atlas.
        const tile=terrain??(scene.startsWith('forest')?4:scene==='urban'?11:3);
        ctx.drawImage(await load('HexSheetSummerMorning.png'),tile%13*100,Math.floor(tile/13)*(terrain===undefined?76:152),100,76,0,0,w,h);
    } else if (key==='200x154') {
        const names=x<100?['Person.png','CreItmHospitalGown.png']:['CreUnknown.png'];
        for (const name of names) ctx.drawImage(await load(name),0,0,w,h);
    } else if (key==='59x22'||key==='59x10'||key==='480x426') {
        ctx.fillStyle='#333';ctx.fillRect(0,0,w,h);
    } else if (h===8) {
        ctx.fillStyle=w>32?'#88fd01':w>17?'#f6d000':'#d80001';ctx.fillRect(0,0,w,h);
    } else if (key==='68x76') {
        ctx.strokeStyle='#888';ctx.strokeRect(.5,.5,w-1,h-1);
    } else if (key==='9x9') {
        ctx.fillStyle='#9acd48';ctx.fillRect(2,1,5,7);
    } else if (key==='484x564' || w<=2) {
        return false; // Hit masks, wound composites and empty placeholders.
    } else throw Error('Unknown generated layer '+key);
    return true;
}
