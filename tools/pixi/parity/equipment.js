import { equip, ground, freshWorld, removeGear, unloadWeapon, weight, tileLight } from '../exploration';
import { encounter, moves, rangedMode, resolve } from '../combat';
import {
    insertFound,
    equipped,
    flashlightMode,
    minimumLight,
    navigation,
    storeInside,
    tickEquipment,
    units,
} from '../devices';
import { visibility } from '../tracking';

export function checkEquipment(check) {
    const item = (id, n = 1, inside) => ({ id, n, x: 0, y: 0, inside });
    const battery = (id, n) => item(id, 1, [item('10.3', n)]);
    for (const [id, bullet] of [
        ['60.1', '10.0'],
        ['30.0', '10.7'],
        ['60.10', '10.13'],
    ]) {
        const s = freshWorld(),
            gun = item(id),
            ammo = item(bullet),
            floor = ground(s);
        floor.push(gun, ammo);
        const key = 'weapon/' + id;
        check(key + '/load', storeInside(gun, ammo, floor) && equip(s, gun), true);
        if (id === '60.10') {
            check(key + '/unpowered', !!rangedMode(s), false);
            const pack = battery('33.7', 10);
            floor.push(pack);
            check(key + '/battery', storeInside(equipped(s, '手持'), pack, floor), true);
        }
        s.fight = { ...encounter([20, 164]), visible: true, range: 8, choice: '41' };
        check(key + '/ready', moves(s.fight, s).includes('41'), true);
        resolve(s, [], () => 0.99);
        check(
            key + '/spent',
            [!!rangedMode(s), units(equipped(s, '手持')), s.loaded['手持'].some((a) => a.id === bullet)],
            [false, 0, false],
        );
    }
    const found = [];
    insertFound(found, '60.1', 1, () => 0);
    check('weapon/search', found[0].inside[0].id, '10.0');
    const s = freshWorld();
    const gun = item('30.0', 1, [item('10.7', 3)]);
    s.pack.push(gun);
    const before = weight(s);
    equip(s, gun);
    check('weapon/mass', Math.abs(weight(s) - before) < 1e-6, true);
    removeGear(s, '手持', true);
    check('weapon/return', s.pack[0].inside[0].n, 3);
    equip(s, s.pack[0]);
    check('weapon/unload', unloadWeapon(s) && ground(s)[0].n === 3 && !rangedMode(s), true);
    const lamp = item('34.1', 1, [battery('33.1', 1)]);
    const eyes = item('102.3', 1, [battery('33.0', 1)]);
    const ambient = tileLight(s);
    s.pack.push(lamp, eyes);
    equip(s, lamp);
    equip(
        s,
        s.pack.find((a) => a.id === '102.3'),
    );
    check('light/on', [tileLight(s), minimumLight(s, []), visibility(s, [])], [ambient + 0.8, 0.1, 1]);
    tickEquipment(s);
    check(
        'light/off',
        [s.gear['照明'], s.gear['眼部'], minimumLight(s, []), visibility(s, [])],
        ['34.0', '102.0', 0.5, 0.5],
    );
    const phone = item('8.13', 1, [battery('33.5', 5), item('35.6'), item('35.7')]);
    s.pack.push(phone);
    check('apps/phone', [navigation(s), flashlightMode(phone)], [true, '8.19']);
    phone.id = flashlightMode(phone);
    equip(s, phone);
    tickEquipment(s);
    check('apps/empty', [navigation(s), s.gear['照明']], [false, '8.12']);
}
