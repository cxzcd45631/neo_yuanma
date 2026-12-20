// Optional data-only packages. Allocate every key before resolving forward references.
type Row=Record<string,string>;
type Tables=Record<string,Row[]>;
type Pack={name:string;tables:Tables};
function idField(name:string){return name==='ingredients'?'nID':name==='battlemoves'?'strID':'id'}
function key(name:string,row:Row){return name==='itemtypes'?row.nGroupID+'.'+row.nSubgroupID:row[idField(name)]}
export function mergePackages(base:Tables,packs:Pack[]){
    const ids=new Map<string,string>(),seen=new Set<string>();
    const next:Record<string,number>={};
    for(const [name,rows] of Object.entries(base))
        next[name]=rows.reduce((n,r)=>Math.max(n,Number(name==='itemtypes'?r.nGroupID:key(name,r))||0),0)+1;
    for(const pack of packs){
        if(!/^\w+$/.test(pack.name)||seen.has(pack.name))throw Error('无效或重复的模组名称');
        seen.add(pack.name);
        const groups=new Map<string,number>();
        for(const [name,rows] of Object.entries(pack.tables)){
            if(!Object.hasOwn(base,name))throw Error('未知模组表 '+name);
            for(const row of rows){
                const local=key(name,row),path=[pack.name,name,local].join(':');
                if(!local||ids.has(path))throw Error('模组编号异常 '+path);
                if(name==='itemtypes'){
                    if(!groups.has(row.nGroupID))groups.set(row.nGroupID,next[name]++);
                    ids.set(path,groups.get(row.nGroupID)+'.'+row.nSubgroupID);
                }else ids.set(path,String(next[name]++));
            }
        }
    }
    for(const pack of packs)for(const [name,rows] of Object.entries(pack.tables))for(const source of rows){
        const id=ids.get([pack.name,name,key(name,source)].join(':'))!;
        const row:Row={};
        for(const [field,value] of Object.entries(source))row[field]=String(value).replace(/@\{([^}]+)\}/g,(_,ref:string)=>{
            const target=ids.get(ref.split(':').length===2?pack.name+':'+ref:ref);
            if(!target)throw Error('未知模组引用 '+ref);
            return target;
        });
        if(name==='itemtypes')[row.nGroupID,row.nSubgroupID]=id.split('.');
        else row[idField(name)]=id;
        base[name].push(row);
    }
}
export async function loadTables(names:string[],table:(name:string)=>Promise<Row[]>){
    const rows=await Promise.all(names.map(table));
    if(new URLSearchParams(location.search).has('mods')){
        const response=await fetch('../../data/mods.json');
        if(!response.ok)throw Error('缺少 data/mods.json');
        mergePackages(Object.fromEntries(names.map((name,i)=>[name,rows[i]])),await response.json());
    }
    return rows;
}
