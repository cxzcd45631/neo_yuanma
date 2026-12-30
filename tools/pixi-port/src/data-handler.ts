import { isMenuImage, ROOT } from './assets';

export type Vars = Record<string, string>;
export type LoaderErrorEvent = { isError: true; text: string; errorID: number };

type Step = { run: () => void; label: string };

const TABLE_STEPS: { name: string; message: string }[] = [
    { name: 'gamevars', message: '解析 game vars.' },
    { name: 'chargeprofiles', message: '创建 charge profiles.' },
    { name: 'containertypes', message: '解析 container types.' },
    { name: 'itemtypes', message: '解析 item types.' },
    { name: 'treasuretable', message: '解析 treasure types.' },
    { name: 'attackmodes', message: '创建 AttackModes dict。' },
    { name: 'hextypes', message: '解析 hex types.' },
    { name: 'conditions', message: '解析 player conditions.' },
    { name: 'factions', message: '解析 factions.' },
    { name: 'creatures', message: '解析 creatures.' },
    { name: 'creaturesources', message: '创建 creature sources.' },
    { name: 'encounters', message: '解析 encounter.' },
    { name: 'headlines', message: '创建 headlines vector。' },
    { name: 'datafiles', message: '创建 datafiles。' },
    { name: 'camptypes', message: '解析 camp types.' },
    { name: 'battlemoves', message: '解析 battlemoves.' },
    { name: 'maps', message: '创建 maps dict。' },
    { name: 'encountertriggers', message: '解析 enconter_trigger' },
    { name: 'itemprops', message: '创建 item props.' },
    { name: 'ingredients', message: '创建 ingredients.' },
    { name: 'recipes', message: '解析 recipe hints.' },
    { name: 'barterhexes', message: '解析 barter hexes.' },
    { name: 'forbiddenhexes', message: '创建 ForbbidenHexes' },
    { name: 'dmcplaces', message: '创建 DMC places。' },
];

function parseUrlVariables(text: string): Vars {
    const result: Vars = {};
    if (!text) return result;
    for (const pair of text.split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        const rawKey = eq < 0 ? pair : pair.slice(0, eq);
        const rawValue = eq < 0 ? '' : pair.slice(eq + 1);
        const decode = (value: string) => {
            try {
                return decodeURIComponent(value.replace(/\+/g, ' '));
            } catch {
                return value;
            }
        };
        result[decode(rawKey)] = decode(rawValue);
    }
    return result;
}

function parseInt10(value: string | undefined): number {
    const n = Number.parseInt(value ?? '0', 10);
    return Number.isFinite(n) ? n : 0;
}

// DataHandler static state needed by the Preloader and MenuState stages.
// The full game-rule parsers (ParseEncounters, ParseItemTypes, ...) are not
// ported yet; this stage reproduces the load list, order, messages, progress
// formula, XML parsing and table/row extraction, and keeps diagnostics.
export class DataHandler {
    readonly base: string = ROOT;
    bLoadingComplete = false;
    percent = 0;
    stepsLoaded = 0;
    debug = '';
    debugTail = '';
    debugCounter = 0;
    readonly debugLog: string[] = [];

    // MenuState / GUIEscMenu references DataHandler.m_strVersion and GetImage.
    readonly m_strVersion = __CONSTANTS__.version;

    private dictXMLTables = new Map<string, Document>();
    private xmlData: Document | null = null;
    private bSeparateXMLTables = false;
    private bLoadingBaseData = true;
    private currentModName = '0';
    private currentModPath: string;
    private currentModFile = '';
    private currentTable = '';
    private nFPSModifier = 1;
    private nImgBatchSize = 500;
    private aLoadList: Step[] = [];
    private m_bNextStep = false;

    // DataSet-equivalent image bookkeeping (DataSet.as).
    readonly imageMap = new Map<string, HTMLImageElement>();
    nDictIMGLength = 0;
    nDictIMGLoaded = 0;
    private nBatchIMGLoaded = 0;
    private nImgBatchNext = 0;
    private nImgBatchCurrentMax = 0;
    private vImageBatches: string[][] = [];
    readonly imageErrors: string[] = [];

    // Diagnostics for tests / docs; structural only, no rule objects yet.
    readonly tables: Record<
        string,
        { rows: number; columns: number; missing?: boolean; message?: string }
    > = {};
    // Raw XML rows (column name -> text) for stages that need real data. The
    // rule-level Parse* objects are still not ported; these are the rows passed
    // to LoadDataHardcoded's parser callbacks.
    readonly tableRows: Record<string, Record<string, string>[]> = {};
    // UpdateTemplateItems is on the load list, but the rule-level rewrite it
    // performs in DataHandler.as is NOT ported. Keep visited and implemented
    // separate so status cannot be mistaken for a finished feature.
    readonly templateItems = {
        stepVisited: false,
        rulesImplemented: false,
        note: 'UpdateTemplateItems 步骤已访问；模板物品规则改写尚未移植',
    };
    readonly loadLog: { step: string; url?: string; outcome: string }[] = [];

    constructor(private readonly missingImage: HTMLImageElement, private readonly fastTestMode = false) {
        this.currentModPath = this.base;
    }

    initialize(): void {
        this.bLoadingComplete = false;
        this.percent = 0;
        this.stepsLoaded = 0;
        this.debug = '';
        this.debugTail = '';
        this.debugLog.length = 0;
        this.debugCounter = 0;
        this.nDictIMGLength = 0;
        this.nDictIMGLoaded = 0;
        this.nBatchIMGLoaded = 0;
        this.nImgBatchNext = 0;
        this.nImgBatchCurrentMax = 0;
        this.vImageBatches = [];
        this.imageMap.clear();
        this.imageErrors.length = 0;
        for (const key of Object.keys(this.tableRows)) delete this.tableRows[key];
        this.dictXMLTables.clear();
        this.xmlData = null;
        this.bSeparateXMLTables = false;
        this.bLoadingBaseData = true;
        this.currentModName = '0';
        this.currentModPath = this.base;
        this.currentModFile = '';
        this.aLoadList = [];

        // DataHandler.Initialize(): list starts with getmods.php, then the base
        // mod file, then SetupXMLLoadList(true, false, "0", base).
        this.aLoadList.push({
            label: 'LoadData(getmods.php)',
            run: () => this.loadData(this.url('getmods.php'), (data) => this.parseModList(data)),
        });
        this.aLoadList.push({
            label: 'LoadMod(neogame.xml)',
            run: () => this.loadMod(this.url('neogame.xml'), '0'),
        });
        this.setupXMLLoadList(true, false, '0', this.url(''));
        this.m_bNextStep = true;
    }

    private url(relative: string): string {
        return new URL(relative, this.base).href;
    }

    tick(drain = false): void {
        let guard = 0;
        do {
            if (!this.m_bNextStep) return;
            this.m_bNextStep = false;
            if (this.aLoadList.length <= 0) {
                this.bLoadingComplete = true;
                this.percent = 1;
                this.menuMsg('数据加载完毕。');
                this.loadLog.push({ step: 'complete', outcome: '数据加载完毕。' });
                return;
            }
            const current = this.aLoadList[0];
            current.run();
            // Mirrors DataHandler.NextStep: computed after invoking the step, before
            // the current entry is removed from aLoadList.
            const denom = this.stepsLoaded + this.aLoadList.length;
            this.percent = this.stepsLoaded / denom;
            if (this.nDictIMGLength !== 0) {
                this.percent += (1 / denom) * (this.nDictIMGLoaded / this.nDictIMGLength);
            }
            this.aLoadList.shift();
            this.stepsLoaded++;
        } while (drain && guard++ < 256);
    }

    private next(): void {
        this.m_bNextStep = true;
    }

    // DataHandler.MenuMsg: shown on MenuState when present, appended to m_strDebug.
    menuMsg(message: string): void {
        this.debug += '\n' + message;
        this.debugTail = message;
        this.debugLog.push(message);
    }

    private errorEvent(url: string): LoaderErrorEvent {
        return { isError: true, text: `Error #2032: Stream Error. URL: ${url}`, errorID: 2032 };
    }

    private isError(data: Vars | LoaderErrorEvent): data is LoaderErrorEvent {
        return (data as LoaderErrorEvent).isError === true;
    }

    // DataHandler.LoadData + DataLoader.as. The original uses URLRequestMethod.POST;
    // a static HTTP server has no PHP, so the port uses GET (documented).
    private loadData(url: string, callback: (data: Vars | LoaderErrorEvent) => void): void {
        fetch(url, { cache: 'no-store' })
            .then(async (response) => {
                if (!response.ok) {
                    callback(this.errorEvent(url));
                    return;
                }
                const text = await response.text();
                callback(parseUrlVariables(text));
            })
            .catch(() => callback(this.errorEvent(url)));
    }

    // DataHandler.LoadMod / ParseMod / ErrorMod.
    private loadMod(url: string, modName: string): void {
        if (this.currentModName !== modName) {
            this.bLoadingBaseData = false;
        }
        this.currentModName = modName;
        this.currentModPath = url.substring(0, url.lastIndexOf('/') + 1);
        this.currentModFile = url.substring(url.lastIndexOf('/') + 1, url.length - 4);
        if (this.currentModFile === 'neogame') {
            this.bSeparateXMLTables = false;
        }
        this.menuMsg('加载mod数据文件...' + url);
        fetch(url, { cache: 'no-store' })
            .then(async (response) => {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                const text = await response.text();
                this.parseMod(text, url);
            })
            .catch(() => this.errorMod(url));
    }

    private parseMod(text: string, url: string): void {
        this.menuMsg('加载mod数据文件...完成');
        this.menuMsg('解析mod数据文件...');
        try {
            const doc = new DOMParser().parseFromString(text, 'application/xml');
            if (doc.getElementsByTagName('parsererror').length > 0) {
                throw new TypeError('TypeError: Error #1088: XML 解析错误。');
            }
            if (this.bSeparateXMLTables) {
                this.dictXMLTables.set(this.currentModFile, doc);
            } else {
                this.xmlData = doc;
            }
        } catch (err) {
            this.menuMsg(err instanceof Error ? err.message : String(err));
            this.loadLog.push({ step: 'ParseMod', url, outcome: 'parse error (stalled)' });
            return;
        }
        this.loadLog.push({ step: 'ParseMod', url, outcome: 'ok' });
        this.next();
    }

    private errorMod(url: string): void {
        const event = this.errorEvent(url);
        this.menuMsg(event.text + '\n');
        if (event.errorID === 2032) this.menuMsg('找不到文件。');
        if (this.currentModFile === 'neogame') {
            this.menuMsg('\n尝试分离数据表...');
            this.setupSeparateXMLLoadList(this.currentModName);
            this.next();
            this.loadLog.push({ step: 'LoadMod', url, outcome: 'fallback to separate XML tables' });
        } else if (this.bSeparateXMLTables) {
            if (!this.bLoadingBaseData) {
                this.next();
                this.loadLog.push({ step: 'LoadMod', url, outcome: 'mod file missing, continue' });
            } else {
                this.loadLog.push({ step: 'LoadMod', url, outcome: 'missing base table (stalled)' });
            }
        } else {
            this.loadLog.push({ step: 'LoadMod', url, outcome: 'missing (stalled)' });
        }
    }

    // DataHandler.ErrorLoadingMessage, used by LoadData callbacks (getmods / getimages).
    private errorLoadingMessage(event: LoaderErrorEvent, source: string): void {
        this.menuMsg(event.text + '\n');
        if (event.errorID === 2032) this.menuMsg('找不到文件。');
        if (this.currentModFile === 'neogame') {
            this.menuMsg('\n尝试寻找分散的数据文件...');
            this.setupSeparateXMLLoadList(this.currentModName);
            this.next();
            this.loadLog.push({ step: source, outcome: 'error, fallback to separate XML' });
        } else if (this.bSeparateXMLTables && !this.bLoadingBaseData) {
            this.next();
            this.loadLog.push({ step: source, outcome: 'error, mod continues' });
        } else {
            this.loadLog.push({ step: source, outcome: 'error (stalled)' });
        }
    }

    // DataHandler.SetupXMLLoadList(param1=true, param2=false, id, url).
    private setupXMLLoadList(includeHardcoded: boolean, _embeddedImages: boolean, id: string, urlPrefix: string): void {
        // The remote PHP table branch (includeHardcoded=false) is not used by the
        // offline SWF baseline and is left unimplemented.
        if (!includeHardcoded) {
            this.menuMsg('远程 PHP 数据表加载未实现: ' + id);
            return;
        }
        this.aLoadList.push({
            label: 'LoadData(getimages.php)',
            run: () => this.loadData(this.url('getimages.php'), (data) => this.parseImageList(data)),
        });
        this.aLoadList.push({
            label: 'DataSet.LoadImages',
            run: () => this.loadImagesStep(this.base + 'img/'),
        });
        for (const table of TABLE_STEPS) {
            this.aLoadList.push({
                label: 'LoadDataHardcoded(' + table.name + ')',
                run: () => this.loadDataHardcoded(table.name, table.message),
            });
        }
        this.aLoadList.push({ label: 'UpdateTemplateItems', run: () => this.updateTemplateItems() });
    }

    // DataHandler.SetupSeparateXMLLoadList: splices the 24 XML files at the
    // front of the current load list, in the same fixed order.
    private setupSeparateXMLLoadList(modName: string): void {
        this.bSeparateXMLTables = true;
        TABLE_STEPS.forEach((table, index) => {
            this.aLoadList.splice(index, 0, {
                label: 'LoadMod(data/' + table.name + '.xml)',
                run: () => this.loadMod(this.url('data/' + table.name + '.xml'), modName),
            });
        });
    }

    // DataHandler.ParseModList.
    private parseModList(data: Vars | LoaderErrorEvent): void {
        if (this.isError(data)) {
            this.errorLoadingMessage(data, 'ParseModList');
            return;
        }
        this.menuMsg('解析mod列表.');
        const nRows = parseInt10(data['nRows']);
        this.debugCounter = nRows;
        for (let i = 0; i < nRows; i++) {
            let modURL: string | undefined = data['strModURL' + i];
            let modName: string | undefined = data['strModName' + i];
            if (modURL == null) {
                this.menuMsg('MOD URL在getmods.php: strModUrl中不存在' + i + '\n');
                return;
            }
            modURL = modURL.replace(/\n/gi, '').replace(/\r/gi, '');
            if (modName == null) {
                this.menuMsg('MOD NAME在getmods.php: strModName中不存在' + i + '\n');
                return;
            }
            modName = modName.replace(/\n/gi, '').replace(/\r/gi, '');
            // Mod DataSets are out of scope for stage 1; make that explicit
            // instead of pretending the mod was loaded.
            this.menuMsg('MOD 加载尚未移植，已跳过: ' + modName);
        }
        this.loadLog.push({ step: 'ParseModList', outcome: 'ok', url: this.url('getmods.php') });
        this.next();
    }

    // DataHandler.ParseImageList.
    private parseImageList(data: Vars | LoaderErrorEvent): void {
        if (this.isError(data)) {
            this.errorLoadingMessage(data, 'ParseImageList');
            return;
        }
        this.menuMsg('解析图片列表...');
        const nRows = parseInt10(data['nRows']);
        this.debugCounter = nRows;
        this.nDictIMGLength = 0;
        this.nDictIMGLoaded = 0;
        this.nImgBatchNext = 0;
        this.nImgBatchCurrentMax = 0;
        this.nBatchIMGLoaded = 0;
        this.vImageBatches = [];
        let batch: string[] = [];
        for (let i = 0; i < nRows; i++) {
            const raw = data['strImageURL' + i] ?? '';
            const name = raw.replace(/\n/gi, '').replace(/\r/gi, '').replace(/ /gi, '');
            this.nDictIMGLength++;
            batch.push(name);
            if (batch.length > this.nImgBatchSize || i === nRows - 1) {
                this.vImageBatches.push(batch.slice());
                batch = [];
            }
        }
        this.menuMsg('加载图片...');
        this.loadLog.push({ step: 'ParseImageList', outcome: 'ok, ' + nRows + ' images in ' + this.vImageBatches.length + ' batches' });
        this.next();
    }

    // DataSet.LoadImages / DataHandler.StoreImages. Batches of 500 are kept, but
    // within a batch the port caps concurrent requests at 16 (browser socket
    // limits) instead of firing 500 Loader requests at once.
    private loadImagesStep(urlPrefix: string): void {
        if (this.nImgBatchNext >= this.vImageBatches.length) {
            this.storeImage(null, '');
            return;
        }
        const batch = this.vImageBatches[this.nImgBatchNext];
        this.nImgBatchCurrentMax = batch.length;
        this.nImgBatchNext++;
        let cursor = 0;
        const worker = async (): Promise<void> => {
            while (cursor < batch.length) {
                const name = batch[cursor++];
                const fullUrl = urlPrefix + name;
                const image = await this.fetchAndDecode(name, fullUrl).catch(() => null);
                this.storeImage(image, fullUrl);
            }
        };
        const workers = Math.min(16, batch.length);
        for (let i = 0; i < workers; i++) void worker();
    }

    private async fetchAndDecode(name: string, url: string): Promise<HTMLImageElement> {
        if (this.fastTestMode && !isMenuImage(name)) return true as unknown as HTMLImageElement;
        if (isMenuImage(name)) {
            const img = new Image();
            await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error('image failed: ' + url));
                img.src = url;
            });
            return img;
        }
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const bitmap = await createImageBitmap(await response.blob());
        bitmap.close();
        // Return a truthy stand-in; only the presence is needed for non-menu images.
        return true as unknown as HTMLImageElement;
    }

    private storeImage(image: HTMLImageElement | null, url: string): void {
        if (url !== '') {
            const name = url.substring(url.lastIndexOf('/') + 1);
            if (image == null) {
                this.imageMap.delete(name);
                this.imageErrors.push(name);
            } else if (isMenuImage(name)) {
                this.imageMap.set(name, image);
            }
        }
        this.debugCounter = this.nDictIMGLoaded;
        const batchDone = this.nBatchIMGLoaded;
        this.nDictIMGLoaded++;
        this.nBatchIMGLoaded++;
        if (this.nBatchIMGLoaded >= this.nImgBatchCurrentMax && this.nDictIMGLoaded < this.nDictIMGLength) {
            this.nBatchIMGLoaded = 0;
            this.aLoadList.unshift({
                label: 'DataSet.LoadImages',
                run: () => this.loadImagesStep(this.base + 'img/'),
            });
            this.next();
        } else if (this.nDictIMGLoaded >= this.nDictIMGLength) {
            this.next();
        }
        void batchDone;
    }

    // DataHandler.LoadDataHardcoded operating on dictXMLTables (bSeparateXMLTables
    // path), plus table row extraction. The rule-level Parse* functions are not
    // ported in stage 1: rows/columns are extracted and counted, then logged.
    private loadDataHardcoded(table: string, message: string): void {
        this.currentTable = table;
        const doc = this.dictXMLTables.get(table) ?? null;
        if (doc == null) {
            this.menuMsg(table + ' 数据未找到，继续....');
            this.tables[table] = { rows: 0, columns: 0, missing: true };
            this.tableRows[table] = [];
            this.loadLog.push({ step: 'LoadDataHardcoded(' + table + ')', outcome: 'missing, continue' });
            this.next();
            return;
        }
        const vars: Vars = {};
        const rows: Record<string, string>[] = [];
        let rowIndex = 0;
        let columns = 0;
        // E4X xmlData.database.table: only direct <table> children of <database>
        // (the pma:structure_schemas / ns0:table schema element is NOT a row).
        const databases = Array.from(doc.documentElement?.children ?? []).filter((el) => el.localName === 'database');
        for (const db of databases) {
            for (const node of Array.from(db.children)) {
                if (node.localName !== 'table' || node.getAttribute('name') !== table) continue;
                const row: Record<string, string> = {};
                for (const column of Array.from(node.children)) {
                    if (column.localName !== 'column') continue;
                    columns++;
                    const columnName = column.getAttribute('name') ?? '';
                    const value = this.cleanMasterString(column.textContent ?? '');
                    row[columnName] = value;
                    const key = this.cleanMasterString(columnName + rowIndex);
                    vars[key] = value;
                }
                rows.push(row);
                rowIndex++;
                vars.nRows = String(rowIndex);
            }
        }
        this.tableRows[table] = rows;
        this.dictXMLTables.delete(table);
        this.menuMsg(message);
        const nRows = parseInt10(vars.nRows);
        this.debugCounter = nRows;
        this.tables[table] = { rows: nRows, columns };
        this.loadLog.push({ step: 'LoadDataHardcoded(' + table + ')', outcome: nRows + ' rows' });
        this.next();
    }

    private updateTemplateItems(): void {
        this.menuMsg('更新 template-based items.');
        // ParseItemTypes' template update in DataHandler.UpdateTemplateItems is
        // not ported; only the load step/message is preserved.
        this.templateItems.stepVisited = true;
        this.loadLog.push({
            step: 'UpdateTemplateItems',
            outcome: 'step visited; rule rewrite not implemented',
        });
        this.next();
    }

    private cleanMasterString(value: string): string {
        return ('_' + value).substring(1);
    }

    // DataHandler.GetImage for menu construction. Missing entries trigger the
    // same error message and fall back to DataHandler_MissingImg.png.
    getImage(name: string, prefix = ''): { image: HTMLImageElement; name: string; missing: boolean } {
        const key = prefix + name;
        const image = this.imageMap.get(key);
        if (image) return { image, name: key, missing: false };
        this.menuMsg('错误: Unable to retrieve image: ' + key);
        return { image: this.missingImage, name: key, missing: true };
    }

    get nStepsRemaining(): number {
        return this.aLoadList.length;
    }
}
