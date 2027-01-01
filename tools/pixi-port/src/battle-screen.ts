// GUIBattleScreen.as display model: combat pair descriptors, status split and
// the static field labels used by the original battle panels.
export const BATTLE_SCREEN_NUM_LINES = 5;
export const BATTLE_SCREEN_PANEL_IMAGE = 'GUIBattlePanel_1360.png';
export const BATTLE_SCREEN_PLAYER_FIELDS = '行动:\n\n\n遮挡:\n可见:\n武器:\n';
export const BATTLE_SCREEN_ENEMY_FIELDS = BATTLE_SCREEN_PLAYER_FIELDS;
export const BATTLE_SCREEN_HEX_FIELDS = '距离:\n\n隐蔽:\n地形:\n';
export const BATTLE_SCREEN_VS_TEXT = 'vs.';

// GUIBattleScreen.GetDescriptor
export function coverDescriptor(value: number): string {
    if (value < 0.05) return '无';
    if (value < 0.33) return '低';
    if (value > 0.95) return '完全';
    if (value > 0.66) return '高';
    return '中';
}

// GUIBattleScreen.GetTerrainDescriptor
export function terrainDescriptor(value: number): string {
    if (value > 0.8) return '险恶';
    if (value > 0.4) return '艰难';
    if (value > 0.15) return '不平';
    return '平坦';
}

export type BattleStatusSplit = {
    lines: string[];
    fields: string;
    overflow: string;
};

// GUIBattleScreen.DisplayCombatPair: GetStatus().split("\n"), first NumLines
// lines in txt*Fields2 (prefixed "状态:\n"), remaining lines in txt*Vals3.
export function splitBattleStatus(status: string, maxLines = BATTLE_SCREEN_NUM_LINES): BattleStatusSplit {
    const lines = status.split('\n');
    let fields = '状态:\n';
    let overflow = '';
    for (let i = 0; i < lines.length; i++) {
        if (i + 1 > maxLines) overflow += lines[i] + '\n';
        else fields += lines[i] + '\n';
    }
    return { lines, fields, overflow };
}

export type BattleScreenSideInput = {
    name: string;
    cover: number;
    weapon: string;
    status: string;
    image: string | null;
    targetImage: string | null;
    moveImage: string | null;
    vsVisible: boolean;
};

export type BattleScreenNeighbor = {
    creatureId: number;
    name: string;
    image: string | null;
} | null;

export type BattleScreenInput = {
    range: number | null;
    battleCover: number;
    ground: number;
    themSpotted: boolean | null;
    usSpotted: boolean | null;
    player: BattleScreenSideInput;
    enemy: BattleScreenSideInput;
    prevEnemy: BattleScreenNeighbor;
    nextEnemy: BattleScreenNeighbor;
};

export type BattleScreenSide = {
    name: string;
    cover: number;
    coverDescriptor: string;
    spottedText: string;
    weapon: string;
    status: string;
    statusLines: string[];
    fields: string;
    vals: string;
    fields2: string;
    vals2: string;
    vals3: string;
    vsVisible: boolean;
    vsText: string;
    image: string | null;
    targetImage: string | null;
    moveImage: string | null;
};

export type BattleScreenModel = {
    range: number | null;
    rangeText: string;
    cover: number;
    coverDescriptor: string;
    ground: number;
    groundDescriptor: string;
    player: BattleScreenSide;
    enemy: BattleScreenSide;
    hexFields: string;
    hexVals: string;
    prevEnemy: { visible: boolean; creatureId: number | null; name: string | null; image: string | null };
    nextEnemy: { visible: boolean; creatureId: number | null; name: string | null; image: string | null };
    numLines: number;
};

export function buildBattleScreenModel(input: BattleScreenInput): BattleScreenModel {
    const spotted = input.themSpotted;
    const themVisible = spotted === true;
    const rangeText = themVisible ? (input.range == null ? '?' : String(input.range)) : '?';
    const battleCoverText = coverDescriptor(input.battleCover);
    const groundText = terrainDescriptor(input.ground);
    const playerSpottedText = spotted == null || !spotted ? '?' : input.usSpotted ? '是' : '否';

    const playerSplit = splitBattleStatus(input.player.status);
    const playerCoverText = coverDescriptor(input.player.cover);
    const player: BattleScreenSide = {
        name: input.player.name,
        cover: input.player.cover,
        coverDescriptor: playerCoverText,
        spottedText: playerSpottedText,
        weapon: input.player.weapon,
        status: input.player.status,
        statusLines: playerSplit.lines,
        fields: BATTLE_SCREEN_PLAYER_FIELDS,
        vals: '\n\n\n' + playerCoverText + '\n' + playerSpottedText + '\n' + input.player.weapon,
        fields2: playerSplit.fields,
        vals2: '',
        vals3: playerSplit.overflow,
        vsVisible: input.player.vsVisible,
        vsText: BATTLE_SCREEN_VS_TEXT,
        image: input.player.image,
        targetImage: input.player.vsVisible ? input.player.targetImage : null,
        moveImage: input.player.vsVisible ? input.player.moveImage : null,
    };

    let enemy: BattleScreenSide;
    if (themVisible) {
        const enemySplit = splitBattleStatus(input.enemy.status);
        const enemyCoverText = coverDescriptor(input.enemy.cover);
        enemy = {
            name: input.enemy.name,
            cover: input.enemy.cover,
            coverDescriptor: enemyCoverText,
            spottedText: '是',
            weapon: input.enemy.weapon,
            status: input.enemy.status,
            statusLines: enemySplit.lines,
            fields: BATTLE_SCREEN_ENEMY_FIELDS,
            vals: '\n\n\n' + enemyCoverText + '\n是\n' + input.enemy.weapon,
            fields2: enemySplit.fields,
            vals2: '',
            vals3: enemySplit.overflow,
            vsVisible: input.enemy.vsVisible,
            vsText: BATTLE_SCREEN_VS_TEXT,
            image: input.enemy.image,
            targetImage: input.enemy.vsVisible ? input.enemy.targetImage : null,
            moveImage: input.enemy.vsVisible ? input.enemy.moveImage : null,
        };
    } else {
        enemy = {
            name: '?',
            cover: input.enemy.cover,
            coverDescriptor: '?',
            spottedText: '否',
            weapon: '?',
            status: '?',
            statusLines: ['?'],
            fields: BATTLE_SCREEN_ENEMY_FIELDS,
            vals: '\n\n\n?\n否\n?',
            fields2: '状态: ?\n',
            vals2: '',
            vals3: '',
            vsVisible: false,
            vsText: BATTLE_SCREEN_VS_TEXT,
            image: 'CreUnknown.png',
            targetImage: null,
            moveImage: null,
        };
    }

    return {
        range: themVisible ? input.range : null,
        rangeText,
        cover: input.battleCover,
        coverDescriptor: battleCoverText,
        ground: input.ground,
        groundDescriptor: groundText,
        player,
        enemy,
        hexFields: BATTLE_SCREEN_HEX_FIELDS,
        hexVals: rangeText + '\n\n' + battleCoverText + '\n' + groundText + '\n',
        prevEnemy: input.prevEnemy
            ? { visible: true, creatureId: input.prevEnemy.creatureId, name: input.prevEnemy.name, image: input.prevEnemy.image }
            : { visible: false, creatureId: null, name: null, image: null },
        nextEnemy: input.nextEnemy
            ? { visible: true, creatureId: input.nextEnemy.creatureId, name: input.nextEnemy.name, image: input.nextEnemy.image }
            : { visible: false, creatureId: null, name: null, image: null },
        numLines: BATTLE_SCREEN_NUM_LINES,
    };
}
