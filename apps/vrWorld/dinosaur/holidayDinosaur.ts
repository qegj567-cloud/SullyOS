import * as T from 'three';
import { defaultDinoPaint } from '../../../utils/vrWorld/dinosaurCatalog';

/** Tint only the newly loaded GLB template. The regular toy keeps its own colors. */
export function tintHolidayDinosaur(root: T.Group, species: 'halloween-dinosaur' | 'christmas-dinosaur') {
    const from = defaultDinoPaint('tyrannosaurus'), to = defaultDinoPaint(species);
    const rgb = (color: string) => new T.Vector3().fromArray(new T.Color(color).toArray());
    const delta = rgb(to.body).sub(rgb(from.body)), accentDelta = rgb(to.accent).sub(rgb(from.accent));
    const belly = rgb(to.accent).sub(rgb(to.body)), color = new T.Vector3();
    root.traverse(object => {
        if (!(object instanceof T.Mesh)) return;
        const colors = object.geometry.getAttribute('color'), uv = object.geometry.getAttribute('uv');
        const position = object.geometry.getAttribute('position');
        for (let i = 0; i < colors.count; i++) {
            const weight = uv.getX(i);
            // The original cream belly is blended into the body. Preserve zero-weight eyes.
            const accent = weight > 0 ? 1 - weight : uv.getY(i);
            color.fromBufferAttribute(colors, i).addScaledVector(delta, weight).addScaledVector(accentDelta, accent);
            if (weight > 0) {
                // Give the Christmas toy a soft blue bib and let the detail color follow it.
                const bib = species === 'christmas-dinosaur'
                    ? T.MathUtils.smoothstep(accent, .11, .48) * (1 - T.MathUtils.smoothstep(Math.abs(position.getZ(i)), .29, .39))
                    : accent;
                color.addScaledVector(belly, bib - accent);
                uv.setXY(i, 1 - bib, bib);
            }
            color.clampScalar(0, 1);
            colors.setXYZ(i, color.x, color.y, color.z);
        }
        colors.needsUpdate = true;
        uv.needsUpdate = true;
    });
}
