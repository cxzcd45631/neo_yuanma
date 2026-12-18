"""Check the embedded glyphs used by the Chinese skill selection screen."""
import struct
import sys
import zlib
from pathlib import Path


def check(path):
    swf = path.read_bytes()
    if swf[:3] != b'CWS':
        raise ValueError('Expected a zlib-compressed SWF')
    body = zlib.decompress(swf[8:])
    pos = (5 + (body[0] >> 3) * 4 + 7) // 8 + 4  # RECT, frame rate and count
    pending = {'pixelmid', 'pixelsupertiny'}
    required = set('你可以选择的人物天赋已选缺陷使用剩余这里可以选择更多的天赋，但是你要选择更多的缺陷.')
    while pos < len(body) and pending:
        header, = struct.unpack_from('<H', body, pos)
        pos += 2
        length = header & 63
        if length == 63:
            length, = struct.unpack_from('<I', body, pos)
            pos += 4
        start = pos
        pos += length
        if header >> 6 != 75:  # DefineFont3
            continue
        tag = memoryview(body)[start:pos]
        end = 5 + tag[4]
        name = bytes(tag[5:end]).rstrip(b'\0').decode().lower()
        if name not in pending:
            continue
        count, = struct.unpack_from('<H', tag, end)
        base = end + 2
        fmt = 'I' if tag[2] & 8 else 'H'
        offsets = struct.unpack_from(f'<{count + 1}{fmt}', tag, base)
        codes = struct.unpack_from(f'<{count}H', tag, base + offsets[-1])
        # A blank SHAPE contains only the bit widths and end record.
        present = {chr(c) for i, c in enumerate(codes) if offsets[i+1] - offsets[i] > 2}
        missing = required - present
        if missing:
            raise ValueError(f"{name} 缺字 {''.join(sorted(missing))}")
        print(f'{name} ({count}) OK')
        pending.remove(name)
    if pending:
        raise ValueError(f'缺少字体 {pending}')


if __name__ == '__main__':
    check(Path(sys.argv[1] if len(sys.argv) > 1 else 'NEOScavenger.swf'))
