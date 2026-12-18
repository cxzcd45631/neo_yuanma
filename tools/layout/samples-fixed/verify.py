"""Check the recorded 1360x768 Ruffle session against repository textures."""
import json
from pathlib import Path
from PIL import Image, ImageChops

root = Path(__file__).resolve().parent
textures = root.parents[2] / "img"


def verify(scene, select, count):
    screen = Image.open(root / (scene + ".png")).convert("RGB")
    rows = json.loads((root / (scene + ".json")).read_text())["elements"]
    matches = {}
    for row in rows:
        name = row["image"]
        if not name or not select(name):
            continue
        x, y = row["x"], row["y"]
        assert row["camera"] == 0 and not row["matrix"]
        texture = Image.open(textures / name).convert("RGBA")
        assert texture.size == (row["width"], row["height"])
        mask = texture.getchannel("A").point(lambda v: 255 if v == 255 else 0)
        # Skill headings cross the first row of icons. Ignore their text rectangles.
        for later in rows[row["order"] + 1:]:
            if later["type"].endswith("::FlxText") and later["camera"] == 0:
                a, b = later["x"] - x, later["y"] - y
                mask.paste(0, (a, b, a + later["width"], b + later["height"]))
        crop = screen.crop((x, y, x + texture.width, y + texture.height))
        delta = ImageChops.difference(crop, texture.convert("RGB"))
        assert mask.getbbox() and not Image.composite(delta, Image.new("RGB", texture.size), mask).getbbox(), (scene, name)
        matches[name, x, y] = row
    assert len(matches) == count, (scene, len(matches))
    print(scene, len(rows), "draws,", count, "checked")
    return matches


verify("settings", lambda n: n.startswith("x2_btn_"), 19)
medical = "x2_ItmSkillMed.png"
skills = verify("skills", lambda n: n.startswith(("x2_ItmSkill", "x2_ItmFlaw")), 22)
assert (medical, 189, 35) in skills
assert (medical, 872, 32) in verify("picked", lambda n: n == medical, 1)
verify("intro", {medical, "x2_ItmEncWindow.png", "x2_btn_confirm.png"}.__contains__, 3)
verify("world", {"btn_main_scavenge.png", "btn_main_hexmap_on.png", "btn_inv_menu_items.png"}.__contains__, 3)
verify("inventory", lambda n: n == "x2_btn_inv_backpack.png", 1)

# Cross-check screen-space capture as well as the original local-coordinate samples.
def frame(name):
    return json.loads((root / (name + ".json")).read_text())


def screen_check(name, images):
    data = frame(name)
    screen = Image.open(root / (name + ".png")).convert("RGB")
    found = set()
    for e in data["elements"]:
        if e["image"] not in images:
            continue
        sprite = Image.open(textures / e["image"]).convert("RGBA")
        a, b, c, d, x, y = e["screen"]
        assert (a, b, c, d) == (1, 0, 0, 1)
        crop = screen.crop((x, y, x + sprite.width, y + sprite.height))
        pixels = [(u[:3], v) for u,v in zip(sprite.get_flattened_data(),crop.get_flattened_data()) if u[3]==255]
        assert pixels and all(u == v for u,v in pixels), (name, e["image"])
        found.add(e["image"])
    assert found == set(images), (name, found)
    print(name, len(found), "screen positions verified")


screen_check("map2", ["x2_btn_font_up.png", "x2_btn_up_off.png"])
screen_check("battle", ["x2_ItmEnc" + action + ".png" for action in ("FleeBlind","TakeCover","Spy","Time")])
screen_check("restaurant", ["x2_btn_confirm_on.png"])
screen_check("craft", ["x2_btn_craft_next.png", "x2_btn_craft_recipes.png"])
screen_check("camp", ["btn_inv_menu_camp_on.png"])
screen_check("pause", ["x2_btn_esc_resume.png"])
screen_check("search", ["x2_ItmScavengeGrass01.png"])
assert any("角斗场" in e.get("text",{}).get("value","") for e in frame("restaurant")["elements"])
for scene, status in [("hover",1), ("press",2)]:
    assert any(e.get("button",{}).get("status")==status for e in frame(scene)["elements"])
assert any(e.get("button",{}).get("mask") for e in frame("bag")["elements"])


def check_tiles(scene):
    layer, = frame(scene)["maps"]
    atlas = Image.open(textures / layer.get("image", "HexSheetSummerMorning.png")).convert("RGBA")
    shot = Image.open(root / (scene + ".png")).convert("RGB")
    assert layer["cells"]
    for tile in layer["cells"]:
        x,y,u,v = (tile[k] for k in ("screenX","screenY","srcX","srcY"))
        w,h = tile["width"],tile["height"]
        source = atlas.crop((u,v,u+w,v+h))
        # Compare the recorded position with four one-pixel shifts. Characters,
        # adjacent hexes, icons and weather can all obscure part of a tile.
        scores = []
        for dx,dy in [(0,0),(-1,0),(1,0),(0,-1),(0,1)]:
            cut = shot.crop((x+dx,y+dy,x+dx+w,y+dy+h))
            scores.append(sum(a[:3]==b and a[3]==255 for a,b in zip(
                source.get_flattened_data(), cut.get_flattened_data())))
        assert scores[0] > max(scores[1:]), (scene,tile["index"],scores)
    print(scene,len(layer["cells"]),"tile positions verified")


check_tiles("map2")
check_tiles("atlas")
verify("urban", lambda n: "ItmScavenge" in n, 5)
screen_check("urbanPick", ["x2_ItmScavengeOffice02.png"])
screen_check("forest", ["x2_ItmScavengeForest01.png"])
screen_check("forestPick", ["x2_ItmScavengeForest01.png"])
