import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tintHolidayDinosaur } from './holidayDinosaur';

const RED = '#d1313e', CREAM = '#fff6e3', PINE = '#236851', GOLD = '#efa932';

/** A soft tube with a changing radius. The cap folds back towards the tail. */
function cap() {
    const curve = new T.CatmullRomCurve3([
        new T.Vector3(.58, 2.29, 0), new T.Vector3(.53, 2.62, 0),
        new T.Vector3(.34, 2.88, 0), new T.Vector3(.03, 2.86, .02),
        new T.Vector3(-.2, 2.57, .08),
    ]);
    const geometry = new T.TubeGeometry(curve, 14, 1, 20);
    const pos = geometry.getAttribute('position'), v = new T.Vector3();
    for (let i = 0; i < pos.count; i++) {
        const t = geometry.getAttribute('uv').getX(i), center = curve.getPointAt(t);
        v.fromBufferAttribute(pos, i).sub(center).multiplyScalar(.04 + .46 * (1 - t) ** 1.4);
        v.z *= .88;
        v.add(center);
        pos.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    return geometry;
}

/** Merge the trim into the loaded toy before preparing morphs. One mesh per toy,
 * including the scarf, hat and bell. Only the original body has paint weights. */
export function dressChristmasDinosaur(root: T.Group) {
    tintHolidayDinosaur(root, 'christmas-dinosaur');
    const toy = root.getObjectByName('clay-toy');
    if (!(toy instanceof T.Mesh)) throw new Error('缺少圣诞小恐龙的素体');
    const parts: T.BufferGeometry[] = [toy.geometry];
    const add = (shape: T.BufferGeometry, color: string) => {
        const count = shape.getAttribute('position').count, shade = new T.Color(color);
        const colors = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) shade.toArray(colors, i * 3);
        shape.setAttribute('color', new T.BufferAttribute(colors, 3));
        shape.setAttribute('uv', new T.BufferAttribute(new Float32Array(count * 2), 2));
        parts.push(shape);
    };
    const oval = (x: number, y: number, z: number, rx: number, ry: number, rz: number, color: string, tilt = 0) =>
        add(new T.SphereGeometry(1, 10, 6).scale(rx, ry, rz).rotateZ(tilt).translate(x, y, z), color);

    add(cap(), RED);
    add(new T.TorusGeometry(.415, .11, 8, 28).rotateX(Math.PI / 2).scale(1.18, 1, .95).rotateZ(.12).translate(.57, 2.34, 0), CREAM);
    oval(-.2, 2.56, .08, .2, .2, .2, CREAM);
    // Little sprig sewn into the brim.
    oval(.3, 2.43, .45, .135, .057, .047, PINE, -.68);
    oval(.48, 2.46, .47, .135, .057, .047, '#4e9661', .99);
    oval(.35, 2.33, .47, .059, .062, .056, RED);
    oval(.46, 2.35, .5, .065, .063, .06, '#b11e37');

    // Long striped scarf, tied on one side so the little arms stay free.
    add(new T.TorusGeometry(.404, .135, 8, 28).rotateX(Math.PI / 2).scale(1.22, 1, .98).rotateZ(-.31).translate(.23, 1.5, 0), '#b71e36');
    // The stripes follow the same curve as the knit, including its rounded tip.
    const scarfEnd = (piece: T.BufferGeometry, x: number) => {
        piece.scale(1, 1, .55).rotateZ(Math.PI / 2).translate(x, 1.51, .48);
        const pos = piece.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
            const t = Math.max(0, .09 - pos.getX(i));
            pos.setY(i, pos.getY(i) - .47 * t * t + .05 * Math.sin(t * 5));
            pos.setZ(i, pos.getZ(i) + .12 * Math.sin(t * 2));
        }
        piece.computeVertexNormals();
        return piece;
    };
    add(scarfEnd(new T.CapsuleGeometry(.13, 1.04, 3, 10, 12), -.43), RED);
    for (const x of [-.88, -.76]) add(scarfEnd(new T.CylinderGeometry(.136, .136, .054, 20), x), CREAM);
    oval(.09, 1.51, .48, .17, .157, .13, '#c12635');

    // A gold clay sleigh bell hangs below the chin.
    oval(.737, 1.16, .18, .163, .172, .163, GOLD);
    add(new T.TorusGeometry(.157, .017, 5, 16).rotateX(Math.PI / 2).translate(.737, 1.16, .18), '#ffcc5b');
    oval(.839, 1.101, .291, .03, .03, .03, '#7b4528');
    for (const side of [-1, 1]) oval(.737, 1.93, side * .399, .085, .041, .017, '#f39689');

    toy.geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
}
