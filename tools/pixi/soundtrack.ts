// The numbers are the exported sound IDs, not playlist positions.
const wild=['3_cueExploreTrack1','2_cueExploreTrack2','7_cueExploreTrack3','6_cueExploreTrack4',
    '4_cueExploreTrack5','9_cueExploreTrack7','8_cueExploreTrack8'];
const city=['11_cueDMCTrack1','10_cueDMCTrack3','12_cueDMCTrack4','13_cueDMCTrack5'];
export type Region='wild'|'city'|'ending'|'death'|'off';
export function selectMusic(region:Region,roll=Math.random) {
    if (region==='off') return '';
    if(region==='ending') return '153_cueEnding01';
    if (region==='death') return '154_cueGameOver';
    if (region==='wild' && roll()<0.65) return '5_loopMapWild01';
    const pool=region==='city'?city:wild;
    return pool[Math.floor(roll()*pool.length)];
}
export function soundtrack() {
    let region:Region='off', volume=0, next=0, fadeAt=Infinity, started=0;
    let clip:HTMLAudioElement|undefined;
    let timer=0;
    function stop() {
        if (clip) {clip.pause();clip=undefined;}
        clearInterval(timer);
    }
    function tick() {
        const now=performance.now()/1000;
        if (!clip && now>=next) {
            const name=selectMusic(region);
            if (!name) return;
            const current=clip=new Audio('../../assets/sounds/'+name+'_'+name.split('_')[1]+'.mp3');
            current.loop=name.startsWith('5_');
            started=now;
            fadeAt=current.loop?now+60+Math.random()*120:Infinity;
            current.volume=current.loop?0:volume;
            current.play().catch(()=>{
                if (clip!==current) return;
                stop();
                region='off';
            });
        }
        if (!clip) return;
        const left=Math.min(fadeAt-now,clip.loop?Infinity:(clip.duration||Infinity)-clip.currentTime);
        if (clip.ended || left<=0) {
            clip.pause();clip=undefined;
            if (region==='death'||region==='ending') stop();
            else next=now+300+Math.random()*300;
            return;
        }
        clip.volume=volume*Math.min(1,clip.loop?(now-started)/10:1,left/10);
    }
    return (target:Region,level:number)=>{
        volume=level;
        if (!level) target='off';
        if (region===target) {if (clip) tick();return;}
        stop();
        region=target;next=0;
        if (target==='off') return;
        timer=window.setInterval(tick,250);
        tick();
    };
}
