import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function batch(parent: T.Group, ownedGeometry: boolean) {
  const groups = new Map<T.Material, Map<number, T.Mesh[]>>();
  for (const object of parent.children) {
    if (!(object instanceof T.Mesh) || Array.isArray(object.material)) continue;
    const material: T.Material = object.material;
    const flags = Number(object.castShadow) | Number(object.receiveShadow) << 1;
    let pairs = groups.get(material);
    if (!pairs) { pairs = new Map(); groups.set(material, pairs); }
    let meshes = pairs.get(flags);
    if (!meshes) { meshes = []; pairs.set(flags, meshes); }
    meshes.push(object);
  }
  for (const [material, pairs] of groups) for (const [flags, meshes] of pairs) {
    if (meshes.length < 2) continue;
    const geometry = meshes.map(mesh => {
      mesh.updateMatrix();
      const source: T.BufferGeometry = mesh.geometry;
      return (source.index ? source.toNonIndexed() : source.clone()).applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(geometry);
    geometry.forEach(g => g.dispose());
    if (!merged) throw new Error('Statische Render-Geometrien konnten nicht zusammengeführt werden.');
    parent.remove(...meshes);
    if (ownedGeometry) for (const mesh of meshes) mesh.geometry.dispose();
    const mesh = new T.Mesh(merged, material);
    mesh.castShadow = !!(flags & 1); mesh.receiveShadow = !!(flags & 2);
    parent.add(mesh);
  }
}
