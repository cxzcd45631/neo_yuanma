import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const dataDir = fileURLToPath(new URL('../../../../data/', import.meta.url));

function decodeXml(value) {
    return value
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
        .replace(/&amp;/g, '&');
}

export function readXmlTables() {
    const tables = {};
    for (const name of readdirSync(dataDir).filter((n) => n.endsWith('.xml'))) {
        const xml = readFileSync(resolve(dataDir, name), 'utf8');
        for (const tableMatch of xml.matchAll(/<table name="([^"]+)">([\s\S]*?)<\/table>/g)) {
            const tableName = tableMatch[1];
            const row = {};
            for (const colMatch of tableMatch[2].matchAll(/<column name="([^"]+)"(?:\s*\/>|>([\s\S]*?)<\/column>)/g)) {
                row[colMatch[1]] = colMatch[2] == null ? '' : decodeXml(colMatch[2]);
            }
            if (!tables[tableName]) tables[tableName] = [];
            tables[tableName].push(row);
        }
    }
    return tables;
}

export function fakeDataHandler(tables = readXmlTables()) {
    return { tableRows: tables };
}
