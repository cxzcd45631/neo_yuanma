import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export default async function* reporter(source) {
    const file = process.env.PIXI_V2_EVENTS_FILE;
    if (file) mkdirSync(dirname(file), { recursive: true });
    for await (const event of source) {
        const data = event.data ?? {};
        if (event.type === 'test:pass' || event.type === 'test:fail') {
            if (data.details?.type === 'suite') continue;
            const entry = {
                type: event.type,
                name: data.name,
                file: data.file ?? null,
                nesting: data.nesting ?? 0,
                skip: !!data.skip,
                todo: !!data.todo,
                durationMs: data.details?.duration_ms ?? null,
                error: data.details?.error ? String(data.details.error).slice(0, 800) : null,
            };
            if (file) appendFileSync(file, JSON.stringify(entry) + '\n');
            if (event.type === 'test:pass') {
                yield `✔ ${data.name}${entry.skip ? ' (skipped)' : ''}${entry.todo ? ' (todo)' : ''}\n`;
            } else {
                const firstLine = String(data.details?.error ?? '').split(/\r?\n/)[0];
                yield `✖ ${data.name}${firstLine ? ': ' + firstLine : ''}\n`;
            }
        }
    }
}
