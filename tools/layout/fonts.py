"""Restore the original DefineFont3 outlines, with separate ids for this game."""
from pathlib import Path
import struct
import sys
import zlib

def parts(path):
    raw = Path(path).read_bytes()
    assert raw[:3] == b'CWS'
    body = zlib.decompress(raw[8:])
    pos = (5 + (body[0] >> 3)*4 + 7)//8 + 4
    yield None, body[:pos]
    while pos < len(body):
        header, = struct.unpack_from('<H', body, pos)
        pos += 2
        size = header & 63
        if size == 63:
            size, = struct.unpack_from('<I', body, pos)
            pos += 4
        yield header >> 6, body[pos:pos+size]
        pos += size


classes = {b'pixelmid': b'Preloader_PixelMid', b'pixeltiny': b'Preloader_PixelTiny',
           b'pixelsupertiny': b'Preloader_PixelSuperTiny', b'system': b'org.flixel.FlxGame_junk'}
original, debug, output = sys.argv[1:]
tags = parts(debug)
body = bytearray(next(tags)[1])
symbols = bytearray()
font_tags = bytearray()
for kind, tag in parts(original):
    if kind != 75:
        continue
    name = tag[5:5+tag[4]].rstrip(b'\0').lower()
    ident = struct.pack('<H', 60000 + len(classes))
    symbols.extend(ident + classes.pop(name) + b'\0')
    font_tags.extend(struct.pack('<HI', 75 << 6 | 63, len(tag)) + ident + tag[2:])
assert not classes
for kind, tag in tags:
    if kind == 76 and symbols:
        body.extend(font_tags)
        count, = struct.unpack_from('<H', tag)
        tag = struct.pack('<H', count+4) + tag[2:] + symbols
        symbols.clear()
    size = len(tag)
    body.extend(struct.pack('<H', kind << 6 | min(size, 63)))
    if size >= 63:
        body.extend(struct.pack('<I', size))
    body.extend(tag)
assert not symbols
Path(output).write_bytes(b'CWS' + Path(debug).read_bytes()[3:4] +
                         struct.pack('<I', len(body)+8) + zlib.compress(body, 1))
